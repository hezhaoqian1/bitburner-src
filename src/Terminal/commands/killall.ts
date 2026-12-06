import { Terminal } from "../../Terminal";
import { BaseServer } from "../../Server/BaseServer";
import { killServerScripts } from "../../Netscript/killWorkerScript";

export function killall(args: (string | number | boolean)[], server: BaseServer): undefined {
  if (args.length !== 0) {
    Terminal.error(
      "Incorrect usage of killall command. Usage: killall. 'killall' takes no arguments and stops all running scripts on this server — to stop one script, use 'kill <script>' or 'kill <pid>'.",
    );
    return;
  }
  let hasRunningScripts = false;
  for (const byPid of server.runningScriptMap.values()) {
    if (byPid.size > 0) {
      hasRunningScripts = true;
      break;
    }
  }
  if (!hasRunningScripts) {
    Terminal.print(`No scripts are currently running on '${server.hostname}'.`);
  } else {
    Terminal.print("Killing all running scripts");
  }
  killServerScripts(server, "Script killed.");
}
