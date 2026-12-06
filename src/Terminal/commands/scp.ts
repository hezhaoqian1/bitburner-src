import { Terminal } from "../../Terminal";
import { Player } from "@player";
import { BaseServer } from "../../Server/BaseServer";
import { DarknetServer } from "../../Server/DarknetServer";
import { GetReachableServer } from "../../Server/AllServers";
import { SpecialServers } from "../../Server/data/SpecialServers";
import { hasScriptExtension } from "../../Paths/ScriptFilePath";
import { hasTextExtension } from "../../Paths/TextFilePath";
import { isMember } from "../../utils/EnumHelper";
import { LiteratureName } from "@enums";
import { ContentFile } from "../../Paths/ContentFile";

export function scp(args: (string | number | boolean)[], server: BaseServer): undefined {
  if (args.length < 2 || args.some((arg) => typeof arg === "boolean")) {
    return Terminal.error("Incorrect usage of scp command. Usage: scp [source filename] [destination hostname]");
  }

  // Validate destination server (without mutating caller args)
  const destHostname = String(args[args.length - 1]);
  const destServer = GetReachableServer(destHostname);
  if (!destServer) {
    return Terminal.error(
      `Invalid destination server: ${destHostname}. Run 'scan' or 'scan-analyze 3' to verify the exact hostname.`,
    );
  }
  if (server instanceof DarknetServer && server.hostname !== SpecialServers.DarkWeb) {
    if (!(server.maxRam > 0)) {
      return Terminal.error(`scp failed: Darknet server '${server.hostname}' is frozen or offline.`);
    }
    if (!server.hasAdminRights) {
      return Terminal.error(`scp failed: Darknet server '${server.hostname}' requires authentication first.`);
    }
  }
  if (destServer instanceof DarknetServer && destServer.hostname !== SpecialServers.DarkWeb) {
    if (!(destServer.maxRam > 0)) {
      return Terminal.error(`scp failed: Darknet server '${destServer.hostname}' is frozen or offline.`);
    }
    if (!destServer.hasAdminRights) {
      return Terminal.error(`scp failed: Darknet server '${destServer.hostname}' requires authentication first.`);
    }
  }
  if (destServer === server) {
    return Terminal.error(
      `Cannot scp files from '${server.hostname}' to itself. Specify a different destination hostname (use 'cp' to copy within the same server).`,
    );
  }

  // Validate filepaths
  const filenames = args.slice(0, -1).map(String);
  const files: (LiteratureName | ContentFile)[] = [];

  // File validation loop, handle all errors before copying any files
  for (const filename of filenames) {
    const path = Terminal.getFilepath(filename);
    if (!path) return Terminal.error(`Invalid file path: ${filename}`);
    // Validate .lit files
    if (path.endsWith(".lit")) {
      if (!isMember("LiteratureName", path) || !server.messages.includes(path)) {
        let homeHint = ` Run 'ls' to check files on '${server.hostname}'.`;
        if (
          server.hostname !== SpecialServers.Home &&
          Player.getHomeComputer().messages.includes(path as LiteratureName)
        ) {
          homeHint =
            destServer.hostname === SpecialServers.Home
              ? ` It already exists on 'home'.`
              : ` It exists on 'home' — run 'home' first, then 'scp ${path} ${destHostname}'.`;
        }
        return Terminal.error(`scp failed: ${path} does not exist on server ${server.hostname}.${homeHint}`);
      }
      files.push(path);
      continue;
    }
    // Error for invalid filetype
    if (!hasScriptExtension(path) && !hasTextExtension(path)) {
      return Terminal.error(
        `scp failed: ${path} has invalid extension. scp only works for scripts (.js, .jsx, .ts, .tsx), text files (.txt, .json, .css), and literature files (.lit)`,
      );
    }
    const sourceContentFile = server.getContentFile(path);
    if (!sourceContentFile) {
      let homeHint = ` Run 'ls' to check files on '${server.hostname}'.`;
      if (server.hostname !== SpecialServers.Home && Player.getHomeComputer().getContentFile(path)) {
        homeHint =
          destServer.hostname === SpecialServers.Home
            ? ` It already exists on 'home'.`
            : ` It exists on 'home' — run 'home' first, then 'scp ${path} ${destHostname}'.`;
      }
      return Terminal.error(`scp failed: ${path} does not exist on server ${server.hostname}.${homeHint}`);
    }
    files.push(sourceContentFile);
  }

  // Actually copy the files (no more errors possible)
  for (const file of files) {
    // Lit files, entire "file" is just the name
    if (isMember("LiteratureName", file)) {
      if (destServer.messages.includes(file)) {
        Terminal.print(`${file} was already on ${destHostname}, file skipped`);
        continue;
      }
      destServer.messages.push(file);
      Terminal.print(`${file} copied to ${destHostname}`);
      continue;
    }

    // Content files (script and txt)
    const { filename, content } = file;
    const { overwritten } = destServer.writeToContentFile(filename, content);
    if (overwritten) Terminal.warn(`${filename} already existed on ${destHostname} and was overwritten`);
    else Terminal.print(`${filename} copied to ${destHostname}`);
  }
}
