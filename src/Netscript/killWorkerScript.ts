/**
 * Stops an actively-running script (represented by a WorkerScript object)
 * and removes it from the global pool of active scripts.
 */
import { ScriptDeath } from "./ScriptDeath";
import { cancelAllPendingSpawns, cancelPendingSpawnsForServer } from "./SafeTimeout";
import { WorkerScript } from "./WorkerScript";
import { workerScripts } from "./WorkerScripts";

import { GetAllServers, GetServer } from "../Server/AllServers";
import { AddRecentScript } from "./RecentScripts";
import { handleUnknownError } from "../utils/ErrorHandler";
import { roundToTwo } from "../utils/helpers/roundToTwo";
import { BaseServer } from "../Server/BaseServer";
import { scriptKey } from "../utils/helpers/scriptKey";
import { cleanupDarknetPidState } from "../DarkNet/api/DarknetStateApi";

export function killWorkerScript(ws: WorkerScript): void {
  stopAndCleanUpWorkerScript(ws);
}

export function killWorkerScriptByPid(pid: number, killer?: WorkerScript): boolean {
  const ws = workerScripts.get(pid);
  if (ws instanceof WorkerScript) {
    ws.log("", () => (killer ? `Script killed by script ${killer.name} with PID ${killer.pid}` : "Script killed."));
    stopAndCleanUpWorkerScript(ws);
    return true;
  }

  return false;
}

const MAX_KILL_PASSES = 10;

export interface KillServerScriptsOptions {
  excludePid?: number;
  cancelPendingSpawns?: boolean;
}

export const killAllScripts = (): void => {
  for (let pass = 0; pass < MAX_KILL_PASSES; ++pass) {
    let killedAny = false;
    for (const server of GetAllServers(true)) {
      if (killServerScriptsPass(server, "Script killed.") > 0) {
        killedAny = true;
      }
    }
    // Also drain any active/orphaned WorkerScripts (e.g., on deleted servers or spawned by atExit)
    for (const ws of Array.from(workerScripts.values())) {
      ws.log("", () => "Script killed.");
      stopAndCleanUpWorkerScript(ws);
      killedAny = true;
    }
    if (!killedAny || workerScripts.size === 0) {
      break;
    }
  }

  // Hard invariant: force-stop any scripts still alive after bounded graceful passes (e.g., atExit fork-bomb)
  for (const ws of Array.from(workerScripts.values())) {
    ws.log("", () => "Script killed.");
    forceStopWorkerScript(ws);
  }

  // Cancel any pending delayed ns.spawn() callbacks so no ghost script launches afterward
  cancelAllPendingSpawns();
};

export const killServerScripts = (server: BaseServer, message: string, options?: KillServerScriptsOptions): number => {
  const excludePid = options?.excludePid;
  const cancelPendingSpawns = options?.cancelPendingSpawns ?? true;
  let scriptsKilled = 0;

  for (let pass = 0; pass < MAX_KILL_PASSES; ++pass) {
    const passKilled = killServerScriptsPass(server, message, excludePid);
    scriptsKilled += passKilled;
    if (passKilled === 0) {
      break;
    }
  }

  // Hard invariant: force-stop any remaining scripts on this server after bounded graceful passes
  for (const pid of snapshotServerPids(server)) {
    if (excludePid !== undefined && pid === excludePid) continue;
    const ws = workerScripts.get(pid);
    if (ws) {
      ws.log("", () => message);
      forceStopWorkerScript(ws);
      ++scriptsKilled;
    }
  }

  // Cancel any pending delayed ns.spawn() callbacks targeting this server
  if (cancelPendingSpawns) {
    cancelPendingSpawnsForServer(server.hostname);
  }

  return scriptsKilled;
};

function snapshotServerPids(server: BaseServer): number[] {
  const pids: number[] = [];
  for (const byPid of server.runningScriptMap.values()) {
    for (const runningScript of byPid.values()) {
      pids.push(runningScript.pid);
    }
  }
  return pids;
}

function killServerScriptsPass(server: BaseServer, message: string, excludePid?: number): number {
  let passKilled = 0;
  for (const pid of snapshotServerPids(server)) {
    if (excludePid !== undefined && pid === excludePid) continue;
    if (killWorkerScriptWithMessage(pid, message)) {
      ++passKilled;
    }
  }
  return passKilled;
}

function killWorkerScriptWithMessage(pid: number, message: string): boolean {
  const ws = workerScripts.get(pid);
  if (ws && !ws.stopFlag && !ws.exiting) {
    ws.log("", () => message);
    stopAndCleanUpWorkerScript(ws);
    return true;
  }
  return false;
}

function clearWorkerDelay(ws: WorkerScript): void {
  const delayCancel = ws.delayCancel;
  ws.delayCancel = null;
  delayCancel?.();
  if (ws.delay !== null && ws.delay !== undefined) {
    window.clearTimeout(ws.delay);
    ws.delay = null;
  }
  const delayReject = ws.delayReject;
  ws.delayReject = undefined;
  ws.runningFn = "";
  delayReject?.(new ScriptDeath(ws));
}

function clearWorkerTimers(ws: WorkerScript): void {
  const timers = ws.activeTimers;
  if (!timers || timers.size === 0) return;
  const cancels = Array.from(timers);
  timers.clear();
  for (const cancel of cancels) {
    cancel();
  }
}

export function forceStopWorkerScript(ws: WorkerScript): void {
  if (ws.stopFlag) return;
  clearWorkerDelay(ws);
  clearWorkerTimers(ws);
  ws.exiting = true;
  ws.atExit = null;
  ws.stopFlag = true;
  removeWorkerScript(ws);
}

function stopAndCleanUpWorkerScript(ws: WorkerScript): void {
  // Only clean up once.
  // Important: Only this function (and forceStopWorkerScript) can set stopFlag!
  if (ws.stopFlag) return;

  // Clean up any ongoing netscriptDelay and concurrent ns.asleep timers
  clearWorkerDelay(ws);
  clearWorkerTimers(ws);

  // Re-entrancy guard: if we are already executing atExit callbacks for this script,
  // the outer invocation's finally block will finalize stopFlag and removeWorkerScript.
  if (ws.exiting) {
    return;
  }

  ws.exiting = true;
  const atExit = ws.atExit;
  // Calling ns.exit inside ns.atExit can lead to recursion
  // so the map must be cleared before looping
  ws.atExit = null;

  try {
    if (atExit) {
      for (const [id, callback] of atExit) {
        if (ws.stopFlag) {
          // Script was force-stopped mid-loop; do not run remaining callbacks.
          break;
        }
        try {
          callback();
        } catch (e: unknown) {
          handleUnknownError(e, ws, `Error running atExit function with id ${id}.\n\n`);
        }
      }
    }
  } finally {
    // Clean up any unawaited netscriptDelay / ns.asleep timers started during atExit callbacks and guarantee teardown.
    clearWorkerDelay(ws);
    clearWorkerTimers(ws);
    if (!ws.stopFlag) {
      ws.stopFlag = true;
      removeWorkerScript(ws);
    }
  }
}

/**
 * Helper function that removes the script being killed from the global pool.
 * Also handles other cleanup-time operations
 *
 * @param {WorkerScript} - Identifier for WorkerScript. Either the object itself, or
 *                                  its index in the global workerScripts array
 */
function removeWorkerScript(workerScript: WorkerScript): void {
  const ip = workerScript.hostname;
  const rs = workerScript.scriptRef;

  // Always delete from the global active pool even if the host server no longer exists
  // (e.g., deleted purchased, hacknet, or darknet server).
  workerScripts.delete(workerScript.pid);
  cleanupDarknetPidState(workerScript.pid);

  // Get the server on which the script runs
  const server = GetServer(ip);
  if (server == null) {
    console.error(`Could not find server on which this script is running: ${ip}`);
    if (rs.temporary === false) {
      AddRecentScript(workerScript);
    }
    return;
  }

  // Delete the RunningScript object from that server
  const key = scriptKey(rs.filename, rs.args);
  const byPid = server.runningScriptMap.get(key);
  let removedFromServer = false;
  if (!byPid) {
    console.error(`Couldn't find runningScriptMap for key ${key}`);
  } else {
    removedFromServer = byPid.delete(workerScript.pid);
    if (byPid.size === 0) {
      server.runningScriptMap.delete(key);
    }
  }

  // Only update server RAM if this PID was actually tracked on this server instance
  // (prevents a stale kill from corrupting a deleted-and-recreated server with the same hostname).
  if (removedFromServer) {
    const scriptRam = roundToTwo(rs.ramUsage * rs.threads);
    if (Number.isFinite(scriptRam) && scriptRam >= 0) {
      server.updateRamUsed(roundToTwo(server.ramUsed - scriptRam));
    }
  }

  if (rs.temporary === false) {
    AddRecentScript(workerScript);
  }
}
