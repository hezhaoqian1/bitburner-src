import { Terminal } from "../../Terminal";
import { BaseServer } from "../../Server/BaseServer";
import { matchScriptPathUnanchored } from "../../utils/helpers/scriptKey";
import libarg from "arg";

export function ps(args: (string | number | boolean)[], server: BaseServer): undefined {
  let flags: {
    "--grep"?: string;
    _: string[];
  };
  try {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-assignment
    flags = libarg(
      {
        "--grep": String,
        "-g": "--grep",
      },
      { argv: args.map((arg) => String(arg)) },
    );
  } catch (e) {
    // catch passing only -g / --grep with no string to use as the search
    Terminal.error("Incorrect usage of ps command. Usage: ps [-g, --grep pattern]");
    return;
  }
  const positional = flags._;
  if (positional.length > 0) {
    Terminal.error(
      `Incorrect usage of ps command. Unexpected argument(s): ${positional.join(
        " ",
      )}. Usage: ps [-g, --grep pattern]. Tip: use 'ps -g ${positional[0]}' to filter by script name.`,
    );
    return;
  }
  const rawPattern = flags["--grep"];
  const hasGrep = rawPattern !== undefined && rawPattern.length > 0;
  const pattern = hasGrep ? rawPattern : ".*";
  let re: RegExp;
  try {
    re = matchScriptPathUnanchored(pattern);
  } catch (e) {
    Terminal.error(`Invalid regular expression '${pattern}': ${e instanceof Error ? e.message : String(e)}`);
    return;
  }
  let printedCount = 0;
  for (const [k, byPid] of server.runningScriptMap) {
    if (!re.test(k)) continue;
    for (const rsObj of byPid.values()) {
      const res = `(PID - ${rsObj.pid}) ${rsObj.filename} ${rsObj.args.join(" ")}`;
      Terminal.print(res);
      printedCount++;
    }
  }
  if (printedCount === 0) {
    if (hasGrep) {
      Terminal.print(`No running scripts on '${server.hostname}' matched '${rawPattern}'.`);
    } else {
      Terminal.print(`No scripts are currently running on '${server.hostname}'.`);
    }
  }
}
