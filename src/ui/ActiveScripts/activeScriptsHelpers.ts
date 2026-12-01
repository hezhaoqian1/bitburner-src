import type { ScriptArg } from "@nsdefs";
import type { BaseServer } from "../../Server/BaseServer";
import { DarknetServer } from "../../Server/DarknetServer";
import { SpecialServers } from "../../Server/data/SpecialServers";

export interface ActiveFleetSummary {
  activeScriptCount: number;
  activeServerCount: number;
  usedRam: number;
  totalRam: number;
}

/** Case-insensitive match against a script's arguments with zero allocation on single-token hits. */
export function matchesScriptArgs(args: readonly ScriptArg[], lowerFilter: string): boolean {
  if (lowerFilter === "") {
    return true;
  }
  for (let i = 0; i < args.length; i++) {
    if (String(args[i]).toLowerCase().includes(lowerFilter)) {
      return true;
    }
  }
  if (args.length > 1 && lowerFilter.includes(" ")) {
    let joined = String(args[0]);
    for (let i = 1; i < args.length; i++) {
      joined += " " + String(args[i]);
    }
    return joined.toLowerCase().includes(lowerFilter);
  }
  return false;
}

/** Counts live running script instances on a server across all (filename, args) keys. */
export function countServerRunningScripts(server: BaseServer): number {
  let count = 0;
  for (const byPid of server.runningScriptMap.values()) {
    count += byPid.size;
  }
  return count;
}

/** Computes fleet-wide active script/server counts and usable rooted RAM usage. */
export function computeActiveFleetSummary(
  servers: Iterable<BaseServer>,
  activeScriptCount: number,
): ActiveFleetSummary {
  let activeServerCount = 0;
  let usedRam = 0;
  let totalRam = 0;
  for (const server of servers) {
    const hasRunning = server.runningScriptMap.size > 0;
    if (hasRunning) {
      activeServerCount++;
    }
    const isReachable =
      server.purchasedByPlayer ||
      server.serversOnNetwork.length > 0 ||
      (server instanceof DarknetServer && server.hostname !== SpecialServers.DarkWeb);
    if (((server.hasAdminRights && isReachable) || hasRunning) && Number.isFinite(server.maxRam) && server.maxRam > 0) {
      totalRam += server.maxRam;
      if (Number.isFinite(server.ramUsed) && server.ramUsed > 0) {
        usedRam += server.ramUsed;
      }
    }
  }
  return {
    activeScriptCount: Number.isFinite(activeScriptCount) && activeScriptCount > 0 ? activeScriptCount : 0,
    activeServerCount,
    usedRam,
    totalRam,
  };
}
