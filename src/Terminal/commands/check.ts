import { Terminal } from "../../Terminal";
import { BaseServer } from "../../Server/BaseServer";
import type { RunningScript } from "../../Script/RunningScript";
import { findRunningScripts } from "../../Script/ScriptHelpers";
import { hasScriptExtension, validScriptExtensions } from "../../Paths/ScriptFilePath";

export function check(args: (string | number | boolean)[], server: BaseServer): undefined {
  if (args.length < 1 || typeof args[0] === "boolean") {
    Terminal.error(`Incorrect number of arguments. Usage: check [script] [arg1] [arg2]...`);
    return;
  }

  const scriptName = Terminal.getFilepath(args[0] + "");
  if (!scriptName) return Terminal.error(`Invalid filename: ${args[0]}`);

  // Can only tail script files
  if (!hasScriptExtension(scriptName)) {
    return Terminal.error(`check: File extension must be one of ${validScriptExtensions.join(", ")}`);
  }

  // Check that the script is running on this machine
  const runningScripts = findRunningScripts(scriptName, args.slice(1), server);
  if (runningScripts === null) {
    const matchingInstances: RunningScript[] = [];
    for (const byPid of server.runningScriptMap.values()) {
      for (const rs of byPid.values()) {
        if (rs.filename === scriptName) {
          matchingInstances.push(rs);
        }
      }
    }
    if (matchingInstances.length > 0) {
      const preview = matchingInstances
        .slice(0, 3)
        .map((rs) => `PID ${rs.pid} (args: ${rs.args.length > 0 ? rs.args.join(" ") : "none"})`)
        .join(", ");
      const overflowSuffix = matchingInstances.length > 3 ? ` (+${matchingInstances.length - 3} more)` : "";
      Terminal.error(
        `No script named ${scriptName} is running on the server with args ${JSON.stringify(
          args.slice(1),
        )}. Running instances of '${scriptName}': ${preview}${overflowSuffix}. Use 'check ${scriptName} <args>', 'tail <pid>', or 'ps'.`,
      );
      return;
    }
    Terminal.error(`No script named ${scriptName} is running on the server`);
    return;
  }
  const next = runningScripts.values().next();
  if (!next.done) {
    next.value.displayLog();
  }
}
