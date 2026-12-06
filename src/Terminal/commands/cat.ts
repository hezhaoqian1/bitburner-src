import { Player } from "@player";
import { Terminal } from "../../Terminal";
import { BaseServer } from "../../Server/BaseServer";
import { DarknetServer } from "../../Server/DarknetServer";
import { SpecialServers } from "../../Server/data/SpecialServers";
import { showMessage } from "../../Message/MessageHelpers";
import { showLiterature } from "../../Literature/LiteratureHelpers";
import { dialogBoxCreate } from "../../ui/React/DialogBox";
import { hasScriptExtension } from "../../Paths/ScriptFilePath";
import { hasTextExtension } from "../../Paths/TextFilePath";
import { isMember } from "../../utils/EnumHelper";

export function cat(args: (string | number | boolean)[], server: BaseServer): undefined {
  if (args.length !== 1 || typeof args[0] === "boolean") {
    return Terminal.error("Incorrect usage of cat command. Usage: cat [file]");
  }

  if (server instanceof DarknetServer && server.hostname !== SpecialServers.DarkWeb) {
    if (!server.hasAdminRights) {
      return Terminal.error(
        `You do not have admin rights on Darknet server '${server.hostname}'. Authenticate with it first.`,
      );
    }
    if (!(server.maxRam > 0)) {
      return Terminal.error(`Cannot read files on frozen or offline Darknet server '${server.hostname}'.`);
    }
  }

  const relative_filename = args[0] + "";
  const path = Terminal.getFilepath(relative_filename);
  if (!path) return Terminal.error(`Invalid filename: ${relative_filename}`);

  if (hasScriptExtension(path) || hasTextExtension(path)) {
    const file = server.getContentFile(path);
    if (!file) {
      const home = Player.getHomeComputer();
      if (server.hostname !== SpecialServers.Home && home.getContentFile(path) !== null) {
        return Terminal.error(`No file at path ${path}. It exists on 'home' — run 'home' first, then 'cat ${path}'.`);
      }
      return Terminal.error(`No file at path ${path} on '${server.hostname}'. Run 'ls' to check files here.`);
    }
    dialogBoxCreate(`${file.filename}\n\n${file.content}`);
    return;
  }
  if (!path.endsWith(".msg") && !path.endsWith(".lit")) {
    return Terminal.error(
      "Invalid file extension. Filename must end with .msg, .lit, a script extension (.js, .jsx, .ts, .tsx) or a text extension (.txt, .json, .css)",
    );
  }

  // Message
  if (isMember("MessageFilename", path)) {
    if (server.messages.includes(path)) {
      showMessage(path);
      return;
    }
  }
  if (isMember("LiteratureName", path)) {
    if (server.messages.includes(path)) {
      showLiterature(path);
      return;
    }
  }
  const home = Player.getHomeComputer();
  if (
    server.hostname !== SpecialServers.Home &&
    (isMember("MessageFilename", path) || isMember("LiteratureName", path)) &&
    home.messages.includes(path)
  ) {
    Terminal.error(`No file at path ${path}. It exists on 'home' — run 'home' first, then 'cat ${path}'.`);
    return;
  }
  Terminal.error(`No file at path ${path} on '${server.hostname}'. Run 'ls' to check files here.`);
}
