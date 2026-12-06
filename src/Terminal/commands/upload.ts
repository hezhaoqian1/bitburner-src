import { Terminal } from "../../Terminal";
import { Cancellation, type TerminalAction } from "../TerminalAction";
import type { BaseServer } from "../../Server/BaseServer";
import { GetServer } from "../../Server/AllServers";
import { DarknetServer } from "../../Server/DarknetServer";
import { SpecialServers } from "../../Server/data/SpecialServers";
import { combinePath, isFilePath } from "../../Paths/FilePath";
import { hasTextExtension, validTextExtensions } from "../../Paths/TextFilePath";
import { hasScriptExtension, validScriptExtensions } from "../../Paths/ScriptFilePath";
import { PromptDismissEvent, PromptEvent } from "../../ui/React/PromptManager";
import type { ContentFilePath } from "../../Paths/ContentFile";
import { type Directory, invalidCharacters } from "../../Paths/Directory";
import { pluralize } from "../../utils/I18nUtils";

function getDarknetUploadError(server: BaseServer): string | null {
  if (server instanceof DarknetServer && server.hostname !== SpecialServers.DarkWeb) {
    if (!(server.maxRam > 0)) {
      return `upload failed: Darknet server '${server.hostname}' is frozen or offline.`;
    }
    if (!server.hasAdminRights) {
      return `upload failed: Darknet server '${server.hostname}' requires authentication first.`;
    }
  }
  return null;
}

function getLiveUploadServerError(server: BaseServer, expectedHostname: string): string | null {
  if (server.hostname !== expectedHostname || GetServer(expectedHostname) !== server) {
    return `upload failed: Target server '${expectedHostname}' is no longer active.`;
  }
  return getDarknetUploadError(server);
}

interface UploadCancelController {
  readonly isCancelled: boolean;
  setActiveAbort: (onAbort: (() => void) | null) => void;
  throwIfCancelled: () => void;
  markSettled: () => void;
  cancel: () => void;
}

function createUploadCancelController(): UploadCancelController {
  let cancelled = false;
  let settled = false;
  let activeAbort: (() => void) | null = null;

  return {
    get isCancelled(): boolean {
      return cancelled;
    },
    setActiveAbort(onAbort: (() => void) | null): void {
      activeAbort = onAbort;
      if (cancelled && activeAbort !== null) {
        const abort = activeAbort;
        activeAbort = null;
        abort();
      }
    },
    throwIfCancelled(): void {
      if (cancelled) {
        throw new Cancellation("upload");
      }
    },
    markSettled(): void {
      settled = true;
      activeAbort = null;
    },
    cancel(): void {
      if (cancelled || settled) {
        return;
      }
      cancelled = true;
      const abort = activeAbort;
      activeAbort = null;
      abort?.();
    },
  };
}

function raceWithCancel<T>(promise: Promise<T>, controller: UploadCancelController): Promise<T> {
  return new Promise((resolve, reject) => {
    if (controller.isCancelled) {
      reject(new Cancellation("upload"));
      return;
    }
    let done = false;
    controller.setActiveAbort(() => {
      if (done) {
        return;
      }
      done = true;
      reject(new Cancellation("upload"));
    });
    promise.then(
      (value) => {
        if (done) {
          return;
        }
        done = true;
        controller.setActiveAbort(null);
        if (controller.isCancelled) {
          reject(new Cancellation("upload"));
          return;
        }
        resolve(value);
      },
      (error: unknown) => {
        if (done) {
          return;
        }
        done = true;
        controller.setActiveAbort(null);
        reject(error);
      },
    );
  });
}

function pickDirectory(controller: UploadCancelController): Promise<FileList | null> {
  return new Promise((resolve, reject) => {
    if (controller.isCancelled) {
      reject(new Cancellation("upload"));
      return;
    }
    const input = document.createElement("input");
    input.type = "file";
    input.webkitdirectory = true;
    let done = false;
    const cleanup = (): void => {
      input.onchange = null;
      input.oncancel = null;
      controller.setActiveAbort(null);
    };
    input.onchange = () => {
      if (done || controller.isCancelled) {
        return;
      }
      done = true;
      cleanup();
      resolve(input.files);
    };
    input.oncancel = () => {
      if (done || controller.isCancelled) {
        return;
      }
      done = true;
      cleanup();
      resolve(null);
    };
    controller.setActiveAbort(() => {
      if (done) {
        return;
      }
      done = true;
      cleanup();
      reject(new Cancellation("upload"));
    });
    try {
      input.click();
    } catch (error) {
      if (!done) {
        done = true;
        cleanup();
        reject(error);
      }
    }
  });
}

function askConfirm(txt: string, controller: UploadCancelController): Promise<boolean> {
  return new Promise((resolve, reject) => {
    if (controller.isCancelled) {
      reject(new Cancellation("upload"));
      return;
    }
    const dismissToken = Symbol("upload-confirm");
    let done = false;
    controller.setActiveAbort(() => {
      if (done) {
        return;
      }
      done = true;
      PromptDismissEvent.emit(dismissToken);
      reject(new Cancellation("upload"));
    });
    PromptEvent.emit({
      txt,
      dismissToken,
      resolve: (value: string | boolean) => {
        if (done) {
          return;
        }
        done = true;
        controller.setActiveAbort(null);
        if (controller.isCancelled) {
          reject(new Cancellation("upload"));
          return;
        }
        if (typeof value === "string") {
          reject(new Error("PromptEvent got a string, expected boolean"));
        } else {
          resolve(value);
        }
      },
    });
  });
}

async function uploadAsync(
  destination: Directory,
  destForPrint: string,
  server: BaseServer,
  targetHostname: string,
  controller: UploadCancelController,
) {
  try {
    const files = await pickDirectory(controller);
    controller.throwIfCancelled();
    if (files === null || files.length === 0) {
      return;
    }
    const postPickError = getLiveUploadServerError(server, targetHostname);
    if (postPickError !== null) {
      Terminal.error(postPickError);
      return;
    }
    const withPath: (
      | { badPath: string }
      | { overwrite: ContentFilePath; file: File }
      | { create: ContentFilePath; file: File }
    )[] = [...files].map((f) => {
      const { webkitRelativePath } = f;
      /*
       If the player has a directory /home/alice/foo/bar on her computer
       and wants to upload the contents of the directory
       and if the directory hierarchy looks like this:
       /home/alice/foo/bar
       ├── hello
       │   └── world.js
       └── more
           └── files.txt
        `webkitRelativePath` for world.js will be "bar/hello/world.js"
        `path` will be "hello/world.js"
        `webkitRelativePath` for files.txt will "bar/more/files.txt"
        `path` will be "more/files.txt"
       */
      const path = webkitRelativePath.substring(1 + webkitRelativePath.indexOf("/"));
      if (!isFilePath(path)) {
        return { badPath: path };
      }
      const destFilePath = combinePath(destination, path);
      let fileExists: boolean;
      if (hasTextExtension(destFilePath)) {
        fileExists = server.textFiles.has(destFilePath);
      } else if (hasScriptExtension(destFilePath)) {
        fileExists = server.scripts.has(destFilePath);
      } else {
        return { badPath: path };
      }
      if (fileExists) {
        return {
          overwrite: destFilePath,
          file: f,
        };
      }
      return {
        create: destFilePath,
        file: f,
      };
    });
    const overwrite = withPath.filter((item) => "overwrite" in item);
    const skipped = withPath.filter((item) => "badPath" in item);
    const create = withPath.filter((item) => "create" in item);
    const lines = [`Upload files to ${destForPrint}?`];
    if (overwrite.length !== 0) {
      lines.push(
        "",
        `${pluralize(overwrite.length, "file")} will be overwritten:`,
        ...overwrite.map(({ overwrite }) => overwrite),
      );
    }
    if (skipped.length !== 0) {
      const extensions = [...validScriptExtensions, ...validTextExtensions];
      lines.push(
        "",
        `Characters ${invalidCharacters
          .filter((v) => v !== "/")
          .join(" ")} and whitespace are not allowed in file paths.`,
        `Only file extensions ${extensions.join(", ")} are allowed.`,
        "A file name must have at least one character before the extension.",
        "",
        `${pluralize(skipped.length, "file")} will be skipped due to prohibited file paths:`,
        ...skipped.map(({ badPath }) => badPath),
      );
    }
    if (create.length !== 0) {
      lines.push("", `${pluralize(create.length, "new file")} will be created:`, ...create.map(({ create }) => create));
    }
    if (!(await askConfirm(lines.join("\n"), controller))) {
      return;
    }
    controller.throwIfCancelled();
    const postConfirmError = getLiveUploadServerError(server, targetHostname);
    if (postConfirmError !== null) {
      Terminal.error(postConfirmError);
      return;
    }
    for (const item of [...overwrite, ...create]) {
      controller.throwIfCancelled();
      const destFilePath = "create" in item ? item.create : item.overwrite;
      let text: string | undefined = undefined;
      try {
        text = await raceWithCancel(item.file.text(), controller);
      } catch (error) {
        if (error instanceof Cancellation) {
          throw error;
        }
        console.error(error);
        Terminal.error(`Failed to upload ${destFilePath}. Error: ${error}`);
        continue;
      }
      controller.throwIfCancelled();
      const preWriteError = getLiveUploadServerError(server, targetHostname);
      if (preWriteError !== null) {
        Terminal.error(preWriteError);
        return;
      }
      server.writeToContentFile(destFilePath, text);
    }
    controller.throwIfCancelled();
    Terminal.print(`Successfully uploaded files to ${destForPrint}`);
  } finally {
    controller.markSettled();
  }
}

export function upload(args: (string | number | boolean)[], server: BaseServer): undefined | TerminalAction {
  if (args.length !== 1) {
    return Terminal.error("Incorrect usage of upload command. Usage: upload [dir]");
  }
  const destinationInput = String(args[0]);
  const destination = Terminal.getDirectory(destinationInput);
  if (destination === null) {
    return Terminal.error(`Could not resolve ${destinationInput} as a Directory`);
  }
  const targetHostname = server.hostname;
  const initialDarknetError = getDarknetUploadError(server);
  if (initialDarknetError !== null) {
    return Terminal.error(initialDarknetError);
  }
  const initialLiveError = getLiveUploadServerError(server, targetHostname);
  if (initialLiveError !== null) {
    return Terminal.error(initialLiveError);
  }
  const destForPrint = destination === "" ? "/" : destination;
  const controller = createUploadCancelController();
  return {
    cancel: () => controller.cancel(),
    finished: uploadAsync(destination, destForPrint, server, targetHostname, controller),
    getProgressText: () => `Uploading files to ${destForPrint}`,
  };
}
