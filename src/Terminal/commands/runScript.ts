import { Terminal } from "../../Terminal";
import { Player } from "@player";
import { BaseServer } from "../../Server/BaseServer";
import { DarknetServer } from "../../Server/DarknetServer";
import { SpecialServers } from "../../Server/data/SpecialServers";
import { LogBoxEvents } from "../../ui/React/LogBoxManager";
import { createRunningScriptInstance, startWorkerScript } from "../../NetscriptWorker";
import libarg from "arg";
import { ScriptArg } from "@nsdefs";
import { isPositiveInteger } from "../../types";
import { ScriptFilePath, isLegacyScript } from "../../Paths/ScriptFilePath";
import { sendDeprecationNotice } from "./common/deprecation";
import { roundToTwo } from "../../utils/helpers/roundToTwo";
import { RamCostConstants } from "../../Netscript/RamCostGenerator";
import { formatRam } from "../../ui/formatNumber";
import { pluralize } from "../../utils/I18nUtils";

export function runScript(
  scriptPath: ScriptFilePath,
  commandArgs: (string | number | boolean)[],
  server: BaseServer,
): void {
  if (isLegacyScript(scriptPath)) {
    sendDeprecationNotice();
    return;
  }
  const runArgs = { "--tail": Boolean, "-t": Number, "--ram-override": Number, "--temporary": Boolean };
  let flags: {
    _: ScriptArg[];
    "--tail": boolean;
    "-t": string;
    "--ram-override": string;
    "--temporary": boolean;
  };
  try {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-assignment
    flags = libarg(runArgs, {
      permissive: true,
      argv: commandArgs,
    });
  } catch (error) {
    Terminal.error(`Invalid arguments. ${error}.`);
    return;
  }
  const tailFlag = flags["--tail"] === true;
  const numThreads = parseFloat(flags["-t"] ?? 1);
  const ramOverride = flags["--ram-override"] != null ? roundToTwo(parseFloat(flags["--ram-override"])) : undefined;
  if (!isPositiveInteger(numThreads)) {
    return Terminal.error("Invalid number of threads specified. Number of threads must be an integer greater than 0");
  }
  if (ramOverride != null && (!Number.isFinite(ramOverride) || ramOverride < RamCostConstants.Base)) {
    Terminal.error(`Invalid ram override specified. Ram override must be a number at least ${RamCostConstants.Base}`);
    return;
  }
  const tempFlag = flags["--temporary"] === true;

  // Todo: Switch out arg for something with typescript support
  const args = flags._;

  const result = createRunningScriptInstance(
    server,
    scriptPath,
    { threads: numThreads, temporary: tempFlag, ramOverride, preventDuplicates: false },
    args,
  );
  if (!result.success) {
    let hint = "";
    if (server instanceof DarknetServer && server.hostname !== SpecialServers.DarkWeb) {
      if (!server.hasAdminRights) {
        hint = ` Authenticate with Darknet server '${server.hostname}' first to gain admin rights.`;
      } else if (!(server.maxRam > 0)) {
        hint = ` Darknet server '${server.hostname}' is frozen or offline.`;
      }
    }
    if (!hint) {
      if (!server.scripts.has(scriptPath)) {
        const home = Player.getHomeComputer();
        if (server.hostname !== SpecialServers.Home && home.scripts.has(scriptPath)) {
          const canDirectConnectFromHome =
            server.purchasedByPlayer || server.backdoorInstalled || home.serversOnNetwork.includes(server.hostname);
          hint = canDirectConnectFromHome
            ? ` It exists on 'home' — copy it first with 'home; scp ${scriptPath} ${server.hostname}; connect ${server.hostname}'.`
            : ` It exists on 'home' — copy it from 'home' with 'scp ${scriptPath} ${server.hostname}', then reconnect to '${server.hostname}'.`;
        } else {
          hint = ` Run 'ls' to check files on '${server.hostname}'.`;
        }
      } else if (!server.hasAdminRights) {
        hint =
          server instanceof DarknetServer
            ? ` Authenticate with Darknet server '${server.hostname}' first to gain admin rights.`
            : ` Run 'run NUKE.exe' on '${server.hostname}' first (after opening enough ports) to gain root access.`;
      } else if (result.message.startsWith("Cannot run ")) {
        const safeMaxRam = Number.isFinite(server.maxRam) && server.maxRam > 0 ? server.maxRam : 0;
        const safeRamUsed = Number.isFinite(server.ramUsed) && server.ramUsed > 0 ? server.ramUsed : 0;
        const availableRam = Math.max(0, safeMaxRam - safeRamUsed);
        hint = ` Available RAM on '${server.hostname}': ${formatRam(availableRam)} / ${formatRam(safeMaxRam)}.`;
      }
    }
    Terminal.error(`${result.message}${hint}`);
    return;
  }

  // Able to run script
  const runningScript = result.runningScript;
  runningScript.threads = numThreads;

  const success = startWorkerScript(runningScript, server);
  if (!success) {
    Terminal.error(`Failed to start script`);
    return;
  }

  Terminal.print(
    `Running script with ${pluralize(numThreads, "thread")}, pid ${runningScript.pid} and args: ${JSON.stringify(
      args,
    )}.`,
  );
  if (tailFlag) {
    LogBoxEvents.emit(runningScript);
  }
  return;
}
