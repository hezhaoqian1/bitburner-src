import { Terminal } from "../../Terminal";
import { type TerminalAction, Cancellation } from "../TerminalAction";
import { BaseServer } from "../../Server/BaseServer";
import { GetServer } from "../../Server/AllServers";
import { DarknetServer } from "../../Server/DarknetServer";
import { SpecialServers } from "../../Server/data/SpecialServers";
import { hasScriptExtension } from "../../Paths/ScriptFilePath";
import { hasTextExtension } from "../../Paths/TextFilePath";

function getDarknetWgetError(server: BaseServer): string | null {
  if (server instanceof DarknetServer && server.hostname !== SpecialServers.DarkWeb) {
    if (!(server.maxRam > 0)) {
      return `wget failed: Darknet server '${server.hostname}' is frozen or offline.`;
    }
    if (!server.hasAdminRights) {
      return `wget failed: Darknet server '${server.hostname}' requires authentication first.`;
    }
  }
  return null;
}

function getLiveWgetServerError(server: BaseServer, expectedHostname: string): string | null {
  if (server.hostname !== expectedHostname) {
    return `wget failed: Target server '${expectedHostname}' is no longer active.`;
  }
  const liveServer = GetServer(expectedHostname);
  if (liveServer !== server) {
    return `wget failed: Target server '${expectedHostname}' is no longer active.`;
  }
  return getDarknetWgetError(liveServer);
}

function formatWgetError(reason: unknown): string {
  if (reason === null || reason === undefined) {
    return String(reason);
  }
  if (typeof reason === "object") {
    try {
      // Check the comment in wget of src\NetscriptFunctions.ts to see why we use Object.getOwnPropertyNames.
      const serialized = JSON.stringify(reason, Object.getOwnPropertyNames(reason));
      if (typeof serialized === "string") {
        return serialized;
      }
    } catch {
      // Fall through for circular structures, BigInt fields, or throwing property traps.
    }
  }
  if (typeof reason === "symbol") {
    return reason.toString();
  }
  try {
    return String(reason);
  } catch {
    try {
      return Object.prototype.toString.call(reason);
    } catch {
      return `[unprintable ${typeof reason}]`;
    }
  }
}

export function wget(args: (string | number | boolean)[], server: BaseServer): undefined | TerminalAction {
  if (args.length !== 2 || typeof args[0] !== "string" || typeof args[1] !== "string") {
    Terminal.error("Incorrect usage of wget command. Usage: wget [url] [target file]");
    return;
  }

  const target = Terminal.getFilepath(args[1]);
  if (!target || (!hasScriptExtension(target) && !hasTextExtension(target))) {
    Terminal.error(`wget failed: Invalid target file. Target file must be a script file or a text file.`);
    return;
  }

  const targetHostname = server.hostname;
  const initialDarknetError = getDarknetWgetError(server);
  if (initialDarknetError !== null) {
    Terminal.error(initialDarknetError);
    return;
  }
  const initialLiveError = getLiveWgetServerError(server, targetHostname);
  if (initialLiveError !== null) {
    Terminal.error(initialLiveError);
    return;
  }

  const abort = new AbortController();
  let cancelled = false;
  let rejectOnCancel: ((reason: unknown) => void) | null = null;
  const cancel = () => {
    if (cancelled) return;
    cancelled = true;
    try {
      abort.abort("Request cancelled");
    } finally {
      const rejectFn = rejectOnCancel;
      rejectOnCancel = null;
      rejectFn?.(new Cancellation("wget"));
    }
  };

  const url = args[0];
  const p = (async () => {
    try {
      const response = await new Promise<Response>((resolve, reject) => {
        rejectOnCancel = reject;
        Promise.resolve(fetch(url, { signal: abort.signal })).then(resolve, reject);
      });
      if (cancelled) {
        throw new Cancellation("wget");
      }
      if (response.status !== 200) {
        Terminal.error(`wget failed. HTTP code: ${response.status}.`);
        return;
      }

      const postFetchError = getLiveWgetServerError(server, targetHostname);
      if (postFetchError !== null) {
        Terminal.error(postFetchError);
        return;
      }

      const content = await new Promise<string>((resolve, reject) => {
        rejectOnCancel = reject;
        Promise.resolve(response.text()).then(resolve, reject);
      });
      if (cancelled) {
        throw new Cancellation("wget");
      }

      const postTextError = getLiveWgetServerError(server, targetHostname);
      if (postTextError !== null) {
        Terminal.error(postTextError);
        return;
      }

      const writeResult = server.writeToContentFile(target, content);
      if (writeResult.overwritten) {
        Terminal.print(`wget successfully retrieved content and overwrote ${target}`);
      } else {
        Terminal.print(`wget successfully retrieved content to new file ${target}`);
      }
    } catch (reason) {
      if (reason instanceof Cancellation) {
        throw reason;
      }
      Terminal.error(`wget failed: ${formatWgetError(reason)}`);
      if (cancelled) {
        // We need to propagate a Cancellation error to abort any chained
        // commands higher up.
        throw new Cancellation("wget");
      }
    } finally {
      rejectOnCancel = null;
    }
  })();

  let state = 0;
  return {
    cancel: cancel,
    finished: p,
    getProgressText: () => {
      const spinChar = "\\|/-"[state];
      state = (state + 1) % 4;
      return `[${spinChar.repeat(50)}]`;
    },
  };
}
