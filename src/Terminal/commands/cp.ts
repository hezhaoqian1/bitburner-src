import { Terminal } from "../../Terminal";
import { Player } from "@player";
import { BaseServer } from "../../Server/BaseServer";
import { DarknetServer } from "../../Server/DarknetServer";
import { SpecialServers } from "../../Server/data/SpecialServers";
import { combinePath, getFilenameOnly } from "../../Paths/FilePath";
import { hasTextExtension } from "../../Paths/TextFilePath";
import { hasScriptExtension } from "../../Paths/ScriptFilePath";

export function cp(args: (string | number | boolean)[], server: BaseServer): undefined {
  if (args.length !== 2 || typeof args[0] === "boolean" || typeof args[1] === "boolean") {
    return Terminal.error("Incorrect usage of cp command. Usage: cp [source filename] [destination]");
  }
  if (server instanceof DarknetServer && server.hostname !== SpecialServers.DarkWeb) {
    if (!(server.maxRam > 0)) {
      return Terminal.error(`cp failed: Darknet server '${server.hostname}' is frozen or offline.`);
    }
    if (!server.hasAdminRights) {
      return Terminal.error(`cp failed: Darknet server '${server.hostname}' requires authentication first.`);
    }
  }
  // Find the source file
  const sourceFilePath = Terminal.getFilepath(String(args[0]));
  if (!sourceFilePath) return Terminal.error(`Invalid source filename ${args[0]}`);
  if (!hasTextExtension(sourceFilePath) && !hasScriptExtension(sourceFilePath)) {
    return Terminal.error("cp: Can only be performed on script and text files");
  }
  const source = server.getContentFile(sourceFilePath);
  if (!source) {
    const homeHint =
      server.hostname !== SpecialServers.Home && Player.getHomeComputer().getContentFile(sourceFilePath) !== null
        ? ` It exists on 'home' — run 'home' first, then 'cp ${sourceFilePath} ${String(args[1])}'.`
        : ` Run 'ls' to check files on '${server.hostname}'.`;
    return Terminal.error(`File not found: ${sourceFilePath}.${homeHint}`);
  }

  // Determine the destination file path.
  const destinationInput = String(args[1]);
  // First treat the input as a file path. If that fails, try treating it as a directory and reusing source filename.
  let destFilePath = Terminal.getFilepath(destinationInput);
  if (!destFilePath) {
    const destDirectory = Terminal.getDirectory(destinationInput);
    if (destDirectory === null)
      return Terminal.error(`Could not resolve ${destinationInput} as a FilePath or Directory`);
    destFilePath = combinePath(destDirectory, getFilenameOnly(sourceFilePath));
  }
  if (!hasTextExtension(destFilePath) && !hasScriptExtension(destFilePath)) {
    return Terminal.error(`cp: Can only copy to script and text files (${destFilePath} is invalid destination)`);
  }

  if (sourceFilePath === destFilePath) {
    Terminal.print(`No changes made: '${sourceFilePath}' and destination '${destFilePath}' are the same file.`);
    return;
  }

  const result = server.writeToContentFile(destFilePath, source.content);
  Terminal.print(`File ${sourceFilePath} copied to ${destFilePath}`);
  if (result.overwritten) Terminal.warn(`${destFilePath} was overwritten.`);
}
