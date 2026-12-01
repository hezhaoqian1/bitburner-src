import { Terminal } from "../../Terminal";
import { BaseServer } from "../../Server/BaseServer";
import { killServerScripts } from "../../Netscript/killWorkerScript";

export function killall(_args: (string | number | boolean)[], server: BaseServer): undefined {
  Terminal.print("Killing all running scripts");
  killServerScripts(server, "Script killed.");
}
