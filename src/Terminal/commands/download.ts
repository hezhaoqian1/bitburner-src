import { Terminal } from "../../Terminal";
import { GetServer } from "../../Server/AllServers";
import { BaseServer } from "../../Server/BaseServer";
import { DarknetServer } from "../../Server/DarknetServer";
import { SpecialServers } from "../../Server/data/SpecialServers";
import JSZip from "jszip";
import { root } from "../../Paths/Directory";
import { hasScriptExtension } from "../../Paths/ScriptFilePath";
import { hasTextExtension } from "../../Paths/TextFilePath";
import { getGlobbedFileMap } from "../../Paths/GlobbedFiles";
import { downloadContentAsFile } from "../../utils/FileUtils";

function getDarknetDownloadError(server: BaseServer, targetHostname = server.hostname): string | null {
  if (!(server instanceof DarknetServer) || targetHostname === SpecialServers.DarkWeb) {
    return null;
  }
  if (!server.hasAdminRights) {
    return `You do not have admin rights on Darknet server '${targetHostname}'. Authenticate with it first.`;
  }
  if (!(server.maxRam > 0)) {
    return `Cannot download files from frozen or offline Darknet server '${targetHostname}'.`;
  }
  return null;
}

// Basic globbing implementation only supporting * and ?. Can be broken out somewhere else later.
export function exportScripts(pattern: string, server: BaseServer, currDir = root): void {
  const accessError = getDarknetDownloadError(server);
  if (accessError) {
    throw new Error(accessError);
  }

  const targetHostname = server.hostname;
  const zip = new JSZip();

  for (const [name, file] of getGlobbedFileMap(pattern, server, currDir)) {
    zip.file(name, new Blob([file.content], { type: "text/plain" }));
  }

  // Return an error if no files matched, rather than an empty zip folder
  if (Object.keys(zip.files).length == 0) throw new Error(`No files match the pattern ${pattern}`);
  const filename = `bitburner${
    hasScriptExtension(pattern) ? "Scripts" : hasTextExtension(pattern) ? "Texts" : "Files"
  }.zip`;
  zip
    .generateAsync({ type: "blob" })
    .then((content: Blob) => {
      if (server.hostname !== targetHostname || GetServer(targetHostname) !== server) {
        Terminal.error(`Cannot export scripts: server '${targetHostname}' is no longer active.`);
        return;
      }
      const postZipError = getDarknetDownloadError(server, targetHostname);
      if (postZipError) {
        Terminal.error(postZipError);
        return;
      }
      downloadContentAsFile(content, filename);
    })
    .catch((error) => {
      console.error(error);
      Terminal.error(`Cannot compress scripts with pattern ${pattern} on ${targetHostname}. Error: ${error}`);
    });
}

export function download(args: (string | number | boolean)[], server: BaseServer): undefined {
  if (args.length !== 1) {
    return Terminal.error("Incorrect usage of download command. Usage: download [script/text file]");
  }
  const accessError = getDarknetDownloadError(server);
  if (accessError) {
    return Terminal.error(accessError);
  }
  const pattern = String(args[0]);
  // If the path contains a * or ?, treat as glob
  if (pattern.includes("*") || pattern.includes("?")) {
    try {
      exportScripts(pattern, server, Terminal.currDir);
      return;
    } catch (error) {
      console.error(error);
      Terminal.error(`Cannot export scripts with pattern ${pattern} on ${server.hostname}. Error: ${error}`);
      return;
    }
  }
  const path = Terminal.getFilepath(pattern);
  if (!path) return Terminal.error(`Could not resolve path ${pattern}`);
  if (!hasScriptExtension(path) && !hasTextExtension(path)) {
    return Terminal.error("Can only download script and text files");
  }
  const file = server.getContentFile(path);
  if (!file) return Terminal.error(`File not found: ${path}`);
  downloadContentAsFile(file.content, file.filename);
}
