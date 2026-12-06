import { Terminal } from "../../Terminal";
import { BaseServer } from "../../Server/BaseServer";
import type { RunningScript } from "../../Script/RunningScript";
import { formatRam } from "../../ui/formatNumber";

export function top(args: (string | number | boolean)[], server: BaseServer): undefined {
  if (args.length !== 0) {
    const targetHint = args.length === 1 && typeof args[0] === "string" ? args[0] : "<hostname>";
    Terminal.error(
      `Incorrect usage of top command. Usage: top. 'top' takes no arguments and inspects your currently connected server ('${server.hostname}'). First run 'connect ${targetHint}', then run 'top'.`,
    );
    return;
  }

  const runningScripts: RunningScript[] = [];
  for (const byPid of server.runningScriptMap.values()) {
    for (const script of byPid.values()) {
      runningScripts.push(script);
    }
  }

  if (runningScripts.length === 0) {
    Terminal.print(`No scripts are currently running on '${server.hostname}'.`);
    return;
  }

  // Headers
  const scriptWidth = 40;
  const pidWidth = 10;
  const threadsWidth = 16;

  const scriptTxt = "Script";
  const pidTxt = "PID";
  const threadsTxt = "Threads";
  const ramTxt = "RAM Usage";

  const spacesAfterScriptTxt = " ".repeat(scriptWidth - scriptTxt.length);
  const spacesAfterPidTxt = " ".repeat(pidWidth - pidTxt.length);
  const spacesAfterThreadsTxt = " ".repeat(threadsWidth - threadsTxt.length);

  const headers = `${scriptTxt}${spacesAfterScriptTxt}${pidTxt}${spacesAfterPidTxt}${threadsTxt}${spacesAfterThreadsTxt}${ramTxt}`;

  Terminal.print(headers);

  // Iterate through scripts on current server
  for (const script of runningScripts) {
    // Calculate name padding (always keep at least 1 space separator)
    const numSpacesScript = Math.max(1, scriptWidth - script.filename.length);
    const spacesScript = " ".repeat(numSpacesScript);

    // Calculate PID padding
    const numSpacesPid = Math.max(1, pidWidth - (script.pid + "").length);
    const spacesPid = " ".repeat(numSpacesPid);

    // Calculate thread padding
    const numSpacesThread = Math.max(1, threadsWidth - (script.threads + "").length);
    const spacesThread = " ".repeat(numSpacesThread);

    // Calculate and transform RAM usage
    const ramUsage = formatRam(script.ramUsage * script.threads);

    const entry = [script.filename, spacesScript, script.pid, spacesPid, script.threads, spacesThread, ramUsage].join(
      "",
    );
    Terminal.print(entry);
  }
}
