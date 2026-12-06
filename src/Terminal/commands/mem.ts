import { Player } from "@player";
import { Terminal } from "../../Terminal";
import { formatRam } from "../../ui/formatNumber";
import { Settings } from "../../Settings/Settings";
import { BaseServer } from "../../Server/BaseServer";
import { DarknetServer } from "../../Server/DarknetServer";
import { SpecialServers } from "../../Server/data/SpecialServers";
import { hasScriptExtension, validScriptExtensions } from "../../Paths/ScriptFilePath";

export function mem(args: (string | number | boolean)[], server: BaseServer): undefined {
  try {
    const usageError = "Incorrect usage of mem command. Usage: mem [scriptname] [-t threads]";
    let scriptName: string | null = null;
    let threadRaw: string | number | boolean | undefined;
    let seenThreadFlag = false;

    for (let i = 0; i < args.length; i++) {
      const arg = args[i];
      if (arg === "-t" || arg === "--threads") {
        if (seenThreadFlag || i + 1 >= args.length) {
          Terminal.error(usageError);
          return;
        }
        seenThreadFlag = true;
        threadRaw = args[++i];
        continue;
      }
      if (typeof arg === "string" && arg.startsWith("-")) {
        Terminal.error(usageError);
        return;
      }
      if (typeof arg === "boolean" || scriptName !== null) {
        Terminal.error(usageError);
        return;
      }
      scriptName = String(arg);
    }

    if (scriptName === null) {
      Terminal.error(usageError);
      return;
    }

    let numThreads = 1;
    if (seenThreadFlag) {
      if (typeof threadRaw === "boolean" || threadRaw === undefined) {
        Terminal.error(
          "Invalid number of threads specified. Number of threads must be a positive integer (at least 1).",
        );
        return;
      }
      const rawThreadsStr = String(threadRaw);
      const parsedThreads = Number(rawThreadsStr);
      if (!/^\d+$/.test(rawThreadsStr) || !Number.isSafeInteger(parsedThreads) || parsedThreads < 1) {
        Terminal.error(
          "Invalid number of threads specified. Number of threads must be a positive integer (at least 1).",
        );
        return;
      }
      numThreads = parsedThreads;
    }

    if (server instanceof DarknetServer && server.hostname !== SpecialServers.DarkWeb) {
      if (!server.hasAdminRights) {
        Terminal.error(
          `You do not have admin rights on Darknet server '${server.hostname}'. Authenticate with it first.`,
        );
        return;
      }
      if (!(server.maxRam > 0)) {
        Terminal.error(`Cannot inspect scripts on frozen or offline Darknet server '${server.hostname}'.`);
        return;
      }
    }

    const path = Terminal.getFilepath(scriptName);
    if (!path) {
      Terminal.error(`Invalid filename: ${scriptName}`);
      return;
    }
    if (!hasScriptExtension(path)) {
      Terminal.error(
        `mem failed. No such script exists! '${path}' does not have a valid script extension (${validScriptExtensions.join(
          ", ",
        )}). Run 'ls' to check scripts here.`,
      );
      return;
    }

    const script = server.scripts.get(path);
    if (!script) {
      const home = Player.getHomeComputer();
      if (server.hostname !== SpecialServers.Home && home.scripts.has(path)) {
        Terminal.error(
          `mem failed. No such script exists! It exists on 'home' — run 'home' first, then 'mem ${path}'.`,
        );
        return;
      }
      Terminal.error(`mem failed. No such script exists! Run 'ls' to check files on '${server.hostname}'.`);
      return;
    }

    const singleRamUsage = script.getRamUsage(server.scripts);
    if (!singleRamUsage || !Number.isFinite(singleRamUsage)) {
      return Terminal.error(`Could not calculate ram usage for ${scriptName}`);
    }

    const ramUsage = singleRamUsage * numThreads;
    if (!Number.isFinite(ramUsage)) {
      return Terminal.error(`Could not calculate ram usage for ${scriptName} with ${numThreads} thread(s)`);
    }

    Terminal.print(`This script requires ${formatRam(ramUsage)} of RAM to run for ${numThreads} thread(s)`);

    const verboseEntries = [...script.ramUsageEntries].sort((a, b) => b.cost - a.cost);
    const padding = Settings.UseIEC60027_2 ? 9 : 8;
    for (const entry of verboseEntries) {
      Terminal.print(`${formatRam(entry.cost * numThreads).padStart(padding)} | ${entry.name} (${entry.type})`);
    }

    if (ramUsage > 0 && verboseEntries.length === 0) {
      // Let's warn the user that he might need to save his script again to generate the detailed entries
      Terminal.warn("You might have to open & save this script to see the detailed RAM usage information.");
    }
  } catch (error) {
    console.error(error);
    Terminal.error(String(error));
  }
}
