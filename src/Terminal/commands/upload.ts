import { Terminal } from "../../Terminal";
import type { TerminalAction } from "../TerminalAction";
import type { BaseServer } from "../../Server/BaseServer";
import { GetServer } from "../../Server/AllServers";
import { DarknetServer } from "../../Server/DarknetServer";
import { SpecialServers } from "../../Server/data/SpecialServers";
import { combinePath, isFilePath } from "../../Paths/FilePath";
import { hasTextExtension, validTextExtensions } from "../../Paths/TextFilePath";
import { hasScriptExtension, validScriptExtensions } from "../../Paths/ScriptFilePath";
import { PromptEvent } from "../../ui/React/PromptManager";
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

function pickDirectory(): Promise<FileList | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.webkitdirectory = true;
    input.onchange = () => {
      resolve(input.files);
    };
    input.oncancel = () => {
      resolve(null);
    };
    input.click();
  });
}

function askConfirm(txt: string): Promise<boolean> {
  return new Promise((resolve, reject) => {
    PromptEvent.emit({
      txt,
      resolve: (value: string | boolean) => {
        if (typeof value === "string") {
          reject(new Error("PromptEvent got a string, expected boolean"));
        } else {
          resolve(value);
        }
      },
    });
  });
}

async function uploadAsync(destination: Directory, destForPrint: string, server: BaseServer, targetHostname: string) {
  const files = await pickDirectory();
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
  if (!(await askConfirm(lines.join("\n")))) {
    return;
  }
  const postConfirmError = getLiveUploadServerError(server, targetHostname);
  if (postConfirmError !== null) {
    Terminal.error(postConfirmError);
    return;
  }
  for (const item of [...overwrite, ...create]) {
    const destFilePath = "create" in item ? item.create : item.overwrite;
    let text: string | undefined = undefined;
    try {
      text = await item.file.text();
    } catch (error) {
      console.error(error);
      Terminal.error(`Failed to upload ${destFilePath}. Error: ${error}`);
      continue;
    }
    const preWriteError = getLiveUploadServerError(server, targetHostname);
    if (preWriteError !== null) {
      Terminal.error(preWriteError);
      return;
    }
    server.writeToContentFile(destFilePath, text);
  }
  Terminal.print(`Successfully uploaded files to ${destForPrint}`);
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
  return {
    cancel: () => {}, // Upload ignores cancellation
    finished: uploadAsync(destination, destForPrint, server, targetHostname),
    getProgressText: () => `Uploading files to ${destForPrint}`,
  };
}
