import { Terminal } from "../../Terminal";
import { Player } from "@player";
import { BaseServer } from "../../Server/BaseServer";
import { DarknetServer } from "../../Server/DarknetServer";
import { SpecialServers } from "../../Server/data/SpecialServers";
import { combinePath, getFilenameOnly } from "../../Paths/FilePath";
import { hasScriptExtension } from "../../Paths/ScriptFilePath";
import { hasTextExtension } from "../../Paths/TextFilePath";

export function mv(args: (string | number | boolean)[], server: BaseServer): undefined {
  if (args.length !== 2 || typeof args[0] === "boolean" || typeof args[1] === "boolean") {
    Terminal.error(`Incorrect number of arguments. Usage: mv [src] [dest]`);
    return;
  }
  if (server instanceof DarknetServer && server.hostname !== SpecialServers.DarkWeb) {
    if (!(server.maxRam > 0)) {
      return Terminal.error(`mv failed: Darknet server '${server.hostname}' is frozen or offline.`);
    }
    if (!server.hasAdminRights) {
      return Terminal.error(`mv failed: Darknet server '${server.hostname}' requires authentication first.`);
    }
  }
  const [source, destination] = args.map((arg) => arg + "");

  const sourcePath = Terminal.getFilepath(source);
  if (!sourcePath) return Terminal.error(`Invalid source filename: ${source}`);
  const destinationPath = Terminal.getFilepath(destination);
  if (!destinationPath) {
    const destDir = Terminal.getDirectory(destination);
    if (destDir !== null) {
      const suggestedDest = combinePath(destDir, getFilenameOnly(sourcePath));
      return Terminal.error(
        `Invalid destination filename: ${destination}. Note: 'mv' requires a full destination filename with extension, e.g. 'mv ${sourcePath} ${suggestedDest}'.`,
      );
    }
    return Terminal.error(`Invalid destination filename: ${destination}`);
  }

  if (
    (!hasScriptExtension(sourcePath) && !hasTextExtension(sourcePath)) ||
    (!hasScriptExtension(destinationPath) && !hasTextExtension(destinationPath))
  ) {
    return Terminal.error(`'mv' can only be used on scripts (.js, .jsx, .ts, .tsx) and text files (.txt, .json, .css)`);
  }

  // Allow content to be moved between scripts and textfiles, no need to limit this.
  const sourceContentFile = server.getContentFile(sourcePath);
  if (!sourceContentFile) {
    const homeHint =
      server.hostname !== SpecialServers.Home && Player.getHomeComputer().getContentFile(sourcePath) !== null
        ? ` It exists on 'home' — run 'home' first, then 'mv ${sourcePath} ${destinationPath}'.`
        : ` Run 'ls' to check files on '${server.hostname}'.`;
    return Terminal.error(`Source file ${sourcePath} does not exist.${homeHint}`);
  }

  if (sourcePath === destinationPath) {
    Terminal.print(`No changes made: '${sourcePath}' is already at '${destinationPath}'.`);
    return;
  }

  if (!sourceContentFile.deleteFromServer(server)) {
    return Terminal.error(
      `Could not remove source file ${sourcePath} from existing location. If ${sourcePath} is a script, make sure that it is NOT running before trying to use 'mv' on it.`,
    );
  }
  Terminal.print(`Moved ${sourcePath} to ${destinationPath}`);
  const { overwritten } = server.writeToContentFile(destinationPath, sourceContentFile.content);
  if (overwritten) Terminal.warn(`${destinationPath} was overwritten.`);
}
