import { ScriptDeath } from "./ScriptDeath";
import type { WorkerScript } from "./WorkerScript";

/**
 * Wraps a shared/global Promise so that force-killing `ws` immediately rejects
 * the returned promise with `ScriptDeath(ws)` and removes the cancel hook on settle,
 * matching `NetscriptPort.nextWrite` and `ns.prompt` force-kill semantics (PR #5C).
 */
export function cancellableWorkerPromise<T>(ws: WorkerScript | undefined, source: Promise<T>): Promise<T> {
  if (!ws) {
    return source;
  }
  if (ws.stopFlag || ws.exiting) {
    return Promise.reject(new ScriptDeath(ws));
  }
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const cancelOnKill = (): void => {
      if (settled) return;
      settled = true;
      ws.activeTimers?.delete(cancelOnKill);
      reject(new ScriptDeath(ws));
    };
    if (!ws.activeTimers) {
      ws.activeTimers = new Set();
    }
    ws.activeTimers.add(cancelOnKill);
    source.then(
      (value) => {
        if (settled) return;
        settled = true;
        ws.activeTimers?.delete(cancelOnKill);
        resolve(value);
      },
      (err: unknown) => {
        if (settled) return;
        settled = true;
        ws.activeTimers?.delete(cancelOnKill);
        reject(err);
      },
    );
  });
}
