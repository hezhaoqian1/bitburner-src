import { NetscriptFunctions, type NSFull } from "../../src/NetscriptFunctions";
import { NetscriptPorts, PortHandle, type PortNumber } from "../../src/NetscriptPort";
import { recentScripts } from "../../src/Netscript/RecentScripts";
import * as SafeTimeout from "../../src/Netscript/SafeTimeout";
import {
  FOREVER_TIMEOUT_MS,
  MAX_TIMEOUT_MS,
  cancelAllPendingSpawns,
  scheduleSafeTimeout,
} from "../../src/Netscript/SafeTimeout";
import { ScriptDeath } from "../../src/Netscript/ScriptDeath";
import { WorkerScript } from "../../src/Netscript/WorkerScript";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import {
  forceStopWorkerScript,
  killAllScripts,
  killServerScripts,
  killWorkerScript,
} from "../../src/Netscript/killWorkerScript";
import { prestigeWorkerScripts, startWorkerScript } from "../../src/NetscriptWorker";
import type { ScriptFilePath } from "../../src/Paths/ScriptFilePath";
import { RunningScript } from "../../src/Script/RunningScript";
import { AddToAllServers, DeleteServer, GetServerOrThrow } from "../../src/Server/AllServers";
import type { BaseServer } from "../../src/Server/BaseServer";
import { Server } from "../../src/Server/Server";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Settings } from "../../src/Settings/Settings";
import type { PositiveInteger } from "../../src/types";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

// Idling script that never schedules its own timers so fake-timer assertions remain exact.
const IDLE_SCRIPT = `export async function main() { await new Promise(() => {}); }`;

function asPortNumber(n: number): PortNumber {
  return n as PortNumber;
}

function writeScriptOnServer(server: BaseServer, filename: string, code: string = IDLE_SCRIPT): ScriptFilePath {
  const path = filename as ScriptFilePath;
  server.writeToScriptFile(path, code);
  return path;
}

function launchWorker(
  server: BaseServer,
  filename: string,
  ramUsage = 8,
  threads = 1,
): { rs: RunningScript; ws: WorkerScript; ns: NSFull } {
  const path = writeScriptOnServer(server, filename);
  const script = server.scripts.get(path);
  if (!script) {
    throw new Error(`Script ${filename} missing on ${server.hostname}`);
  }
  const rs = new RunningScript(script, ramUsage, []);
  rs.threads = threads as PositiveInteger;
  const pid = startWorkerScript(rs, server);
  if (pid <= 0) {
    throw new Error(`Failed to start ${filename} on ${server.hostname}`);
  }
  const ws = workerScripts.get(pid);
  if (!ws) {
    throw new Error(`WorkerScript PID ${pid} missing from workerScripts`);
  }
  const ns = ws.vars ?? NetscriptFunctions(ws);
  return { rs, ws, ns };
}

function createPurchasedServer(hostname: string, maxRam = 64): Server {
  const server = new Server({
    hostname,
    maxRam,
    purchasedByPlayer: true,
    adminRights: true,
  });
  AddToAllServers(server);
  return server;
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

/**
 * FixJSDOMEnvironment.ts overrides globalThis.structuredClone with lodash.cloneDeep,
 * which silently accepts Functions, Promises, and Symbols instead of throwing DataCloneError
 * as native browser/Node structuredClone does. This helper restores spec-faithful rejection
 * of unserializable values for NetscriptPort tests without altering FixJSDOMEnvironment.ts.
 */
function assertStructuredCloneable(value: unknown, seen = new WeakSet<object>()): void {
  if (typeof value === "function" || typeof value === "symbol") {
    const err = new Error(`${typeof value} could not be cloned.`);
    err.name = "DataCloneError";
    throw err;
  }
  if (typeof value !== "object" || value === null) {
    return;
  }
  if (value instanceof Promise) {
    const err = new Error("#<Promise> could not be cloned.");
    err.name = "DataCloneError";
    throw err;
  }
  if (seen.has(value)) {
    return;
  }
  seen.add(value);
  if (Array.isArray(value)) {
    for (const item of value) {
      assertStructuredCloneable(item, seen);
    }
    return;
  }
  if (value instanceof Map) {
    for (const [k, v] of value) {
      assertStructuredCloneable(k, seen);
      assertStructuredCloneable(v, seen);
    }
    return;
  }
  if (value instanceof Set) {
    for (const v of value) {
      assertStructuredCloneable(v, seen);
    }
    return;
  }
  for (const sym of Object.getOwnPropertySymbols(value)) {
    assertStructuredCloneable(sym, seen);
  }
  for (const val of Object.values(value)) {
    assertStructuredCloneable(val, seen);
  }
}

describe("PR #4B SafeTimeout, Async Worker Timers, Delayed Spawn & NetscriptPort Regression Suite", () => {
  let savedSettings: typeof Settings | null = null;

  beforeAll(() => {
    savedSettings = structuredClone(Settings);
    initGameEnvironment();
    jest.useRealTimers();
  });

  beforeEach(() => {
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    prestigeWorkerScripts();
    cancelAllPendingSpawns();
    NetscriptPorts.clear();
    setupBasicTestingEnvironment();
    const home = GetServerOrThrow(SpecialServers.Home);
    home.maxRam = 1024;
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
  });

  afterEach(() => {
    prestigeWorkerScripts();
    cancelAllPendingSpawns();
    NetscriptPorts.clear();
    recentScripts.length = 0;
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
  });

  describe("1. SafeTimeout 32-bit Overflow & Forever-Cap Immunity", () => {
    test("MAX_TIMEOUT_MS + 5000 does not fire early via 32-bit wrap and fires cleanly after remaining 5000ms", () => {
      jest.useFakeTimers();
      try {
        const cb = jest.fn();
        const idChanges: (number | null)[] = [];
        const handle = scheduleSafeTimeout(cb, MAX_TIMEOUT_MS + 5000, (id) => {
          idChanges.push(id);
        });

        expect(handle.getTimeoutId()).not.toBeNull();
        expect(jest.getTimerCount()).toBe(1);
        expect(idChanges.length).toBe(1);
        expect(idChanges[0]).not.toBeNull();

        // Must NOT wrap around and fire early (e.g. at 1ms or 5000ms)
        jest.advanceTimersByTime(10_000);
        expect(cb).not.toHaveBeenCalled();
        expect(handle.getTimeoutId()).not.toBeNull();

        // Advance through the exact first chunk (MAX_TIMEOUT_MS total elapsed)
        jest.advanceTimersByTime(MAX_TIMEOUT_MS - 10_000);
        expect(cb).not.toHaveBeenCalled();
        expect(handle.getTimeoutId()).not.toBeNull();
        expect(jest.getTimerCount()).toBe(1);

        // 1ms before completion: still unfired
        jest.advanceTimersByTime(4999);
        expect(cb).not.toHaveBeenCalled();

        // Final 1ms triggers the callback exactly once and clears timeout ID
        jest.advanceTimersByTime(1);
        expect(cb).toHaveBeenCalledTimes(1);
        expect(handle.getTimeoutId()).toBeNull();
        expect(jest.getTimerCount()).toBe(0);
        expect(idChanges[idChanges.length - 1]).toBeNull();
      } finally {
        jest.useRealTimers();
      }
    });

    test("cancel() mid-chunk stops multi-chunk timeout permanently and is idempotent", () => {
      jest.useFakeTimers();
      try {
        const cb = jest.fn();
        const idChanges: (number | null)[] = [];
        const handle = scheduleSafeTimeout(cb, MAX_TIMEOUT_MS * 2 + 1234, (id) => {
          idChanges.push(id);
        });

        // Advance into the middle of the second chunk
        jest.advanceTimersByTime(MAX_TIMEOUT_MS + 500);
        expect(cb).not.toHaveBeenCalled();
        expect(handle.getTimeoutId()).not.toBeNull();
        expect(jest.getTimerCount()).toBe(1);

        // Cancel mid-chunk; calling cancel() twice must be a safe no-op
        handle.cancel();
        handle.cancel();

        expect(handle.getTimeoutId()).toBeNull();
        expect(jest.getTimerCount()).toBe(0);
        expect(idChanges[idChanges.length - 1]).toBeNull();

        jest.advanceTimersByTime(MAX_TIMEOUT_MS * 5);
        jest.runAllTimers();
        expect(cb).not.toHaveBeenCalled();
      } finally {
        jest.useRealTimers();
      }
    });

    test("delays >= FOREVER_TIMEOUT_MS (MAX_SAFE_INTEGER, 1e18, MAX_VALUE, Infinity) return O(1) cancelable never-firing handles", () => {
      jest.useFakeTimers();
      try {
        const foreverDelays = [FOREVER_TIMEOUT_MS, Number.MAX_SAFE_INTEGER, 1e18, Number.MAX_VALUE, Infinity];
        for (const delay of foreverDelays) {
          const cb = jest.fn();
          const onIdChange = jest.fn();
          const handle = scheduleSafeTimeout(cb, delay, onIdChange);

          expect(handle.getTimeoutId()).toBeNull();
          expect(jest.getTimerCount()).toBe(0);
          expect(onIdChange).not.toHaveBeenCalled();

          // Must finish immediately without infinite timer churn or OOM
          jest.runAllTimers();
          expect(cb).not.toHaveBeenCalled();

          expect(() => {
            handle.cancel();
            handle.cancel();
          }).not.toThrow();
          expect(handle.getTimeoutId()).toBeNull();
        }
      } finally {
        jest.useRealTimers();
      }
    });

    test("multi-chunk delay strictly below FOREVER_TIMEOUT_MS still completes normally", () => {
      jest.useFakeTimers();
      try {
        const cb = jest.fn();
        const delay = MAX_TIMEOUT_MS * 3 + 7;
        expect(delay).toBeLessThan(FOREVER_TIMEOUT_MS);

        const handle = scheduleSafeTimeout(cb, delay);
        expect(handle.getTimeoutId()).not.toBeNull();

        jest.advanceTimersByTime(MAX_TIMEOUT_MS * 3 + 6);
        expect(cb).not.toHaveBeenCalled();

        jest.advanceTimersByTime(1);
        expect(cb).toHaveBeenCalledTimes(1);
        expect(handle.getTimeoutId()).toBeNull();
      } finally {
        jest.useRealTimers();
      }
    });

    test("NaN, 0, -100, and -Infinity clamp safely to 0ms and fire exactly once", () => {
      jest.useFakeTimers();
      try {
        for (const delay of [Number.NaN, 0, -100, -Infinity]) {
          const cb = jest.fn();
          const handle = scheduleSafeTimeout(cb, delay);

          expect(handle.getTimeoutId()).not.toBeNull();
          expect(cb).not.toHaveBeenCalled();

          jest.advanceTimersByTime(0);
          expect(cb).toHaveBeenCalledTimes(1);
          expect(handle.getTimeoutId()).toBeNull();

          jest.advanceTimersByTime(10_000);
          expect(cb).toHaveBeenCalledTimes(1);
        }
      } finally {
        jest.useRealTimers();
      }
    });
  });

  describe("2. ns.asleep Concurrent Timers, ns.sleep (netscriptDelay) & Kill Cleanup", () => {
    test("3 concurrent ns.asleep promises work alongside ns.sleep and all reject with ScriptDeath on killWorkerScript with zero leftover timers", async () => {
      jest.useFakeTimers();
      try {
        const home = GetServerOrThrow(SpecialServers.Home);
        const { ws, ns } = launchWorker(home, "asleep-concurrent.js", 8);

        // Start a blocking ns.sleep first, then 3 concurrent ns.asleep timers while sleep is active
        const sleepPromise = ns.sleep(120_000);
        const asleep1 = ns.asleep(60_000);
        const asleep2 = ns.asleep(90_000);
        const asleep3 = ns.asleep(120_000);

        expect(ws.stopFlag).toBe(false);
        expect(ws.runningFn).toBe("sleep");
        expect(ws.delay).not.toBeNull();
        expect(ws.activeTimers?.size).toBe(3);
        expect(jest.getTimerCount()).toBe(4);

        const clearTimeoutSpy = jest.spyOn(window, "clearTimeout");

        killWorkerScript(ws);

        expect(ws.stopFlag).toBe(true);
        expect(ws.activeTimers?.size ?? 0).toBe(0);
        expect(ws.delay).toBeNull();
        expect(ws.delayCancel).toBeNull();
        expect(ws.delayReject).toBeUndefined();
        expect(ws.runningFn).toBe("");
        expect(clearTimeoutSpy).toHaveBeenCalledTimes(4);
        expect(jest.getTimerCount()).toBe(0);

        await Promise.all([
          expect(sleepPromise).rejects.toBeInstanceOf(ScriptDeath),
          expect(asleep1).rejects.toBeInstanceOf(ScriptDeath),
          expect(asleep2).rejects.toBeInstanceOf(ScriptDeath),
          expect(asleep3).rejects.toBeInstanceOf(ScriptDeath),
        ]);

        // Advancing timers past all original deadlines fires zero leftover callbacks
        jest.advanceTimersByTime(200_000);
        jest.runAllTimers();
        expect(jest.getTimerCount()).toBe(0);
      } finally {
        jest.useRealTimers();
      }
    });

    test("normal completion of concurrent ns.asleep calls removes each entry from ws.activeTimers", async () => {
      jest.useFakeTimers();
      try {
        const home = GetServerOrThrow(SpecialServers.Home);
        const { ws, ns } = launchWorker(home, "asleep-resolve.js", 8);

        const p1 = ns.asleep(1000);
        const p2 = ns.asleep(2500);
        expect(ws.activeTimers?.size).toBe(2);

        jest.advanceTimersByTime(1000);
        await expect(p1).resolves.toBe(true);
        expect(ws.activeTimers?.size).toBe(1);

        jest.advanceTimersByTime(1500);
        await expect(p2).resolves.toBe(true);
        expect(ws.activeTimers?.size).toBe(0);
        expect(jest.getTimerCount()).toBe(0);
      } finally {
        jest.useRealTimers();
      }
    });

    test("ns.asleep with MAX_TIMEOUT_MS + 5000 and Infinity rejects cleanly on kill and forceStopWorkerScript without timer leaks", async () => {
      jest.useFakeTimers();
      try {
        const home = GetServerOrThrow(SpecialServers.Home);
        const { ws, ns } = launchWorker(home, "asleep-large.js", 8);

        const pChunked = ns.asleep(MAX_TIMEOUT_MS + 5000);
        const pForever = ns.asleep(Infinity);

        expect(ws.activeTimers?.size).toBe(2);
        // Infinity creates 0 underlying timers; chunked creates 1
        expect(jest.getTimerCount()).toBe(1);

        let settled = false;
        void pChunked.then(
          () => {
            settled = true;
          },
          () => {},
        );
        void pForever.then(
          () => {
            settled = true;
          },
          () => {},
        );

        jest.advanceTimersByTime(10_000);
        await flushMicrotasks();
        expect(settled).toBe(false);

        forceStopWorkerScript(ws);

        expect(ws.activeTimers?.size ?? 0).toBe(0);
        expect(jest.getTimerCount()).toBe(0);
        await Promise.all([
          expect(pChunked).rejects.toBeInstanceOf(ScriptDeath),
          expect(pForever).rejects.toBeInstanceOf(ScriptDeath),
        ]);
      } finally {
        jest.useRealTimers();
      }
    });

    test("ns.sleep (netscriptDelay) with delay > MAX_TIMEOUT_MS tracks chunk transition and cancels cleanly mid-second-chunk on kill", async () => {
      jest.useFakeTimers();
      try {
        const home = GetServerOrThrow(SpecialServers.Home);
        const { ws, ns } = launchWorker(home, "sleep-chunked-kill.js", 8);

        let resolved = false;
        const sleepPromise = ns.sleep(MAX_TIMEOUT_MS + 5000);
        void sleepPromise.then(
          () => {
            resolved = true;
          },
          () => {},
        );

        expect(ws.delay).not.toBeNull();
        expect(ws.delayCancel).not.toBeNull();
        expect(ws.delayReject).toBeDefined();
        expect(ws.runningFn).toBe("sleep");
        expect(jest.getTimerCount()).toBe(1);

        // Advance through entire first chunk: promise must still be pending, second chunk scheduled
        jest.advanceTimersByTime(MAX_TIMEOUT_MS);
        await flushMicrotasks();
        expect(resolved).toBe(false);
        expect(ws.delay).not.toBeNull();
        expect(jest.getTimerCount()).toBe(1);

        // Kill during second chunk
        killWorkerScript(ws);

        expect(ws.delay).toBeNull();
        expect(ws.delayCancel).toBeNull();
        expect(ws.delayReject).toBeUndefined();
        expect(ws.runningFn).toBe("");
        expect(jest.getTimerCount()).toBe(0);

        await expect(sleepPromise).rejects.toBeInstanceOf(ScriptDeath);

        jest.advanceTimersByTime(10_000);
        expect(resolved).toBe(false);
      } finally {
        jest.useRealTimers();
      }
    });

    test("ns.sleep (netscriptDelay) with delay = MAX_TIMEOUT_MS + 5000 resolves cleanly after full duration", async () => {
      jest.useFakeTimers();
      try {
        const home = GetServerOrThrow(SpecialServers.Home);
        const { ws, ns } = launchWorker(home, "sleep-chunked-ok.js", 8);

        let resolved = false;
        const sleepPromise = ns.sleep(MAX_TIMEOUT_MS + 5000);
        void sleepPromise.then(() => {
          resolved = true;
        });

        jest.advanceTimersByTime(MAX_TIMEOUT_MS + 4999);
        await flushMicrotasks();
        expect(resolved).toBe(false);

        jest.advanceTimersByTime(1);
        await expect(sleepPromise).resolves.toBe(true);
        expect(ws.delay).toBeNull();
        expect(ws.delayCancel).toBeNull();
        expect(ws.delayReject).toBeUndefined();
        expect(ws.runningFn).toBe("");
        expect(jest.getTimerCount()).toBe(0);
      } finally {
        jest.useRealTimers();
      }
    });

    test("ns.sleep (netscriptDelay) with delay = Infinity and MAX_SAFE_INTEGER schedules zero timers and cancels cleanly on kill", async () => {
      jest.useFakeTimers();
      try {
        const home = GetServerOrThrow(SpecialServers.Home);
        for (const [idx, delay] of [Infinity, Number.MAX_SAFE_INTEGER].entries()) {
          const { ws, ns } = launchWorker(home, `sleep-forever-${idx}.js`, 8);

          let resolved = false;
          const sleepPromise = ns.sleep(delay);
          void sleepPromise.then(
            () => {
              resolved = true;
            },
            () => {},
          );

          expect(ws.delay).toBeNull();
          expect(ws.delayCancel).not.toBeNull();
          expect(ws.delayReject).toBeDefined();
          expect(jest.getTimerCount()).toBe(0);

          // Must finish immediately without resolving
          jest.runAllTimers();
          await flushMicrotasks();
          expect(resolved).toBe(false);

          killWorkerScript(ws);

          expect(ws.delay).toBeNull();
          expect(ws.delayCancel).toBeNull();
          expect(ws.delayReject).toBeUndefined();
          expect(ws.runningFn).toBe("");
          await expect(sleepPromise).rejects.toBeInstanceOf(ScriptDeath);
        }
      } finally {
        jest.useRealTimers();
      }
    });
  });

  describe("3. ns.spawn Delayed Timer Cleanup (Normal, Prestige, KillAll, KillServer, Forever-Cap & Deleted Server)", () => {
    test("ns.spawn with spawnDelay = 5000 kills caller immediately and launches child cleanly after 5000ms", () => {
      jest.useFakeTimers();
      try {
        const home = GetServerOrThrow(SpecialServers.Home);
        const childPath = writeScriptOnServer(home, "child.js");
        const { ws, ns } = launchWorker(home, "parent.js", 8);
        const callerPid = ws.pid;

        expect(() => ns.spawn("child.js", { spawnDelay: 5000 }, "hello", 42)).toThrow(ScriptDeath);

        // Caller is immediately dead; child has not spawned yet
        expect(ws.stopFlag).toBe(true);
        expect(workerScripts.has(callerPid)).toBe(false);
        expect(workerScripts.size).toBe(0);
        expect(home.ramUsed).toBe(0);
        expect(home.isRunning(childPath)).toBe(false);
        expect(jest.getTimerCount()).toBe(1);

        // 1ms before delay expires: still no child
        jest.advanceTimersByTime(4999);
        expect(workerScripts.size).toBe(0);
        expect(home.isRunning(childPath)).toBe(false);

        // Exact 5000ms: child launches with args and parent PID
        jest.advanceTimersByTime(1);
        expect(jest.getTimerCount()).toBe(0);
        expect(workerScripts.size).toBe(1);
        expect(home.isRunning(childPath)).toBe(true);
        const [childWs] = Array.from(workerScripts.values());
        expect(childWs.name).toBe(childPath);
        expect(childWs.scriptRef.args).toEqual(["hello", 42]);
        expect(childWs.scriptRef.parent).toBe(callerPid);
        expect(home.ramUsed).toBeGreaterThan(0);
      } finally {
        jest.useRealTimers();
      }
    });

    test("ns.spawn with spawnDelay = 5000 cancelled by prestigeWorkerScripts() launches zero ghost scripts", () => {
      jest.useFakeTimers();
      try {
        const home = GetServerOrThrow(SpecialServers.Home);
        writeScriptOnServer(home, "child.js");
        const { ns } = launchWorker(home, "parent.js", 8);

        expect(() => ns.spawn("child.js", { spawnDelay: 5000 })).toThrow(ScriptDeath);
        expect(jest.getTimerCount()).toBe(1);

        jest.advanceTimersByTime(2000);
        prestigeWorkerScripts();

        expect(jest.getTimerCount()).toBe(0);
        jest.advanceTimersByTime(10_000);
        jest.runAllTimers();

        expect(workerScripts.size).toBe(0);
        expect(home.runningScriptMap.size).toBe(0);
        expect(home.ramUsed).toBe(0);
      } finally {
        jest.useRealTimers();
      }
    });

    test("ns.spawn with spawnDelay = 5000 across multiple servers cancelled by killAllScripts() launches zero ghost scripts", () => {
      jest.useFakeTimers();
      try {
        const home = GetServerOrThrow(SpecialServers.Home);
        const cloud = createPurchasedServer("cloud-killall", 64);
        writeScriptOnServer(home, "child.js");
        writeScriptOnServer(cloud, "child.js");

        const { ns: homeNs } = launchWorker(home, "parent.js", 8);
        const { ns: cloudNs } = launchWorker(cloud, "parent.js", 8);

        expect(() => homeNs.spawn("child.js", { spawnDelay: 5000 })).toThrow(ScriptDeath);
        expect(() => cloudNs.spawn("child.js", { spawnDelay: 5000 })).toThrow(ScriptDeath);
        expect(jest.getTimerCount()).toBe(2);

        killAllScripts();
        expect(jest.getTimerCount()).toBe(0);

        jest.advanceTimersByTime(10_000);
        jest.runAllTimers();

        expect(workerScripts.size).toBe(0);
        expect(home.ramUsed).toBe(0);
        expect(cloud.ramUsed).toBe(0);
      } finally {
        jest.useRealTimers();
      }
    });

    test("killServerScripts(serverA, 'wipe') cancels pending spawn only for serverA and preserves serverB's pending spawn", () => {
      jest.useFakeTimers();
      try {
        const cloudA = createPurchasedServer("cloud-a", 64);
        const cloudB = createPurchasedServer("cloud-b", 64);
        const childPathA = writeScriptOnServer(cloudA, "child.js");
        const childPathB = writeScriptOnServer(cloudB, "child.js");

        const { ns: nsA } = launchWorker(cloudA, "parent.js", 8);
        const { ns: nsB } = launchWorker(cloudB, "parent.js", 8);

        expect(() => nsA.spawn("child.js", { spawnDelay: 5000 })).toThrow(ScriptDeath);
        expect(() => nsB.spawn("child.js", { spawnDelay: 5000 })).toThrow(ScriptDeath);
        expect(jest.getTimerCount()).toBe(2);

        killServerScripts(cloudA, "wipe");
        expect(jest.getTimerCount()).toBe(1);

        jest.advanceTimersByTime(5000);

        // Zero ghost script on cloudA; cloudB spawns cleanly
        expect(cloudA.isRunning(childPathA)).toBe(false);
        expect(cloudA.runningScriptMap.size).toBe(0);
        expect(cloudA.ramUsed).toBe(0);

        expect(cloudB.isRunning(childPathB)).toBe(true);
        expect(workerScripts.size).toBe(1);
        expect(cloudB.ramUsed).toBeGreaterThan(0);
      } finally {
        jest.useRealTimers();
      }
    });

    test("ns.spawn with spawnDelay = Infinity or MAX_SAFE_INTEGER never registers in pending-spawn map and runAllTimers finishes instantly", () => {
      jest.useFakeTimers();
      try {
        const home = GetServerOrThrow(SpecialServers.Home);
        writeScriptOnServer(home, "child.js");
        const regSpy = jest.spyOn(SafeTimeout, "registerPendingSpawn");

        // Control assertion: prove the spy intercepts real finite delayed spawns
        const { ns: finiteNs } = launchWorker(home, "parent-finite.js", 8);
        expect(() => finiteNs.spawn("child.js", { spawnDelay: 5000 })).toThrow(ScriptDeath);
        expect(regSpy).toHaveBeenCalledTimes(1);
        killAllScripts();
        regSpy.mockClear();

        // Forever delays must NEVER register closures in pendingSpawnCancels or schedule timers
        for (const [idx, delay] of [Infinity, Number.MAX_SAFE_INTEGER, FOREVER_TIMEOUT_MS].entries()) {
          const { ns } = launchWorker(home, `parent-forever-${idx}.js`, 8);
          expect(() => ns.spawn("child.js", { spawnDelay: delay })).toThrow(ScriptDeath);
          expect(regSpy).not.toHaveBeenCalled();
          expect(jest.getTimerCount()).toBe(0);

          jest.runAllTimers();
          expect(workerScripts.size).toBe(0);
        }
      } finally {
        jest.useRealTimers();
      }
    });

    test("ns.spawn with spawnDelay = MAX_TIMEOUT_MS + 5000 avoids 32-bit early launch and cancels cleanly on killAllScripts", () => {
      jest.useFakeTimers();
      try {
        const home = GetServerOrThrow(SpecialServers.Home);
        writeScriptOnServer(home, "child.js");
        const { ns } = launchWorker(home, "parent-overflow.js", 8);

        expect(() => ns.spawn("child.js", { spawnDelay: MAX_TIMEOUT_MS + 5000 })).toThrow(ScriptDeath);
        expect(jest.getTimerCount()).toBe(1);

        jest.advanceTimersByTime(10_000);
        expect(workerScripts.size).toBe(0);

        jest.advanceTimersByTime(MAX_TIMEOUT_MS - 10_000);
        expect(workerScripts.size).toBe(0);
        expect(jest.getTimerCount()).toBe(1);

        killAllScripts();
        expect(jest.getTimerCount()).toBe(0);
        jest.advanceTimersByTime(10_000);
        expect(workerScripts.size).toBe(0);
      } finally {
        jest.useRealTimers();
      }
    });

    test("ns.spawn when host server is deleted before timer fires exits cleanly with zero uncaught exceptions", () => {
      jest.useFakeTimers();
      try {
        const ephemeral = createPurchasedServer("ephemeral-spawn", 64);
        writeScriptOnServer(ephemeral, "child.js");
        const { ws, ns } = launchWorker(ephemeral, "parent.js", 8);

        expect(() => ns.spawn("child.js", { spawnDelay: 5000 })).toThrow(ScriptDeath);
        expect(jest.getTimerCount()).toBe(1);

        // Delete the server before the spawn timer fires
        DeleteServer("ephemeral-spawn");

        expect(() => {
          jest.advanceTimersByTime(6000);
        }).not.toThrow();

        expect(workerScripts.size).toBe(0);
        expect(jest.getTimerCount()).toBe(0);
        const logLines = ws.scriptRef.logs.map((entry) => String(entry));
        expect(logLines.some((line) => line.includes("no longer exists"))).toBe(true);
      } finally {
        jest.useRealTimers();
      }
    });
  });

  describe("4. NetscriptPort Hardening, Capacity Edge Cases & Zero Empty-Port Leaks", () => {
    beforeEach(() => {
      const baseClone = globalThis.structuredClone as <T>(value: T) => T;
      jest.spyOn(globalThis, "structuredClone").mockImplementation(<T>(value: T): T => {
        assertStructuredCloneable(value);
        return baseClone(value);
      });
    });

    test("writing unserializable values (Function, Promise, Symbol, nested) via write/tryWrite throws without leaking empty ports", () => {
      const unserializableValues: unknown[] = [
        () => 123,
        Promise.resolve("async"),
        Symbol("port-sym"),
        { nestedFn: () => "bad" },
        { nestedSym: Symbol("inner") },
      ];

      let portIdx = 1;
      for (const badVal of unserializableValues) {
        const writePort = asPortNumber(portIdx++);
        const writeHandle = new PortHandle(writePort);
        expect(() => writeHandle.write(badVal)).toThrow(/unserializable/i);
        expect(NetscriptPorts.has(writePort)).toBe(false);

        const tryWritePort = asPortNumber(portIdx++);
        const tryHandle = new PortHandle(tryWritePort);
        expect(() => tryHandle.tryWrite(badVal)).toThrow(/unserializable/i);
        expect(NetscriptPorts.has(tryWritePort)).toBe(false);
      }

      // Also verify through real NSProxy (ns.port.write / ns.port.tryWrite)
      const home = GetServerOrThrow(SpecialServers.Home);
      const { ns } = launchWorker(home, "port-proxy.js", 8);
      const nsPortNum = asPortNumber(99);
      expect(() => {
        ns.port.write(nsPortNum, () => {});
      }).toThrow(/unserializable/i);
      expect(NetscriptPorts.has(nsPortNum)).toBe(false);
      expect(() => ns.port.tryWrite(nsPortNum, Symbol("ns-sym"))).toThrow(/unserializable/i);
      expect(NetscriptPorts.has(nsPortNum)).toBe(false);

      expect(NetscriptPorts.size).toBe(0);
    });

    test("unserializable write/tryWrite on an existing port leaves queued data and pending nextWrite() waiter undisturbed", async () => {
      const dataPort = asPortNumber(10);
      const dataHandle = new PortHandle(dataPort);
      expect(dataHandle.write("initial")).toBeNull();

      const waiterPort = asPortNumber(11);
      const waiterHandle = new PortHandle(waiterPort);
      let waiterResolved = false;
      const waiterPromise = waiterHandle.nextWrite().then(() => {
        waiterResolved = true;
      });

      const badValues: unknown[] = [() => {}, Promise.resolve(42), Symbol("bad")];
      for (const bad of badValues) {
        expect(() => dataHandle.write(bad)).toThrow(/unserializable/i);
        expect(() => dataHandle.tryWrite(bad)).toThrow(/unserializable/i);
        expect(() => waiterHandle.write(bad)).toThrow(/unserializable/i);
        expect(() => waiterHandle.tryWrite(bad)).toThrow(/unserializable/i);
      }

      await flushMicrotasks();

      // Existing queued data on port 10 is intact
      expect(dataHandle.peek()).toBe("initial");
      expect(NetscriptPorts.get(dataPort)?.data).toEqual(["initial"]);

      // Pending waiter on port 11 was NOT resolved or dropped
      expect(waiterResolved).toBe(false);
      expect(waiterHandle.isEmpty()).toBe(true);
      expect(NetscriptPorts.get(waiterPort)?.resolver).not.toBeNull();

      // A subsequent valid write resolves the waiter cleanly and draining removes both ports
      expect(waiterHandle.write("valid-payload")).toBeNull();
      await waiterPromise;
      expect(waiterResolved).toBe(true);
      expect(waiterHandle.read()).toBe("valid-payload");
      expect(dataHandle.read()).toBe("initial");
      expect(NetscriptPorts.has(dataPort)).toBe(false);
      expect(NetscriptPorts.has(waiterPort)).toBe(false);
      expect(NetscriptPorts.size).toBe(0);
    });

    test("Settings.MaxPortCapacity <= 0 (0 and -5): tryWrite returns false without leak, isFull is true, write resolves waiter and cleans empty port", async () => {
      for (const cap of [0, -5]) {
        Settings.MaxPortCapacity = cap;

        // Unused port invariants
        const unusedNum = asPortNumber(20);
        const unused = new PortHandle(unusedNum);
        expect(unused.isFull()).toBe(true);
        expect(unused.tryWrite("payload")).toBe(false);
        expect(NetscriptPorts.has(unusedNum)).toBe(false);
        expect(unused.write("payload")).toBe("payload");
        expect(NetscriptPorts.has(unusedNum)).toBe(false);
        expect(() => unused.write(() => {})).toThrow(/unserializable/i);
        expect(NetscriptPorts.has(unusedNum)).toBe(false);

        // Existing port with ONLY a nextWrite() waiter: write() resolves waiter and cleans up empty port
        const waiterOnlyNum = asPortNumber(21);
        const waiterOnly = new PortHandle(waiterOnlyNum);
        let waiterOnlyResolved = false;
        const waiterOnlyPromise = waiterOnly.nextWrite().then(() => {
          waiterOnlyResolved = true;
        });
        expect(NetscriptPorts.has(waiterOnlyNum)).toBe(true);

        expect(waiterOnly.write("wake")).toBe("wake");
        await waiterOnlyPromise;
        expect(waiterOnlyResolved).toBe(true);
        expect(waiterOnly.isEmpty()).toBe(true);
        expect(NetscriptPorts.has(waiterOnlyNum)).toBe(false);

        // Existing port populated while cap > 0, then lowered to <= 0 with active waiter
        Settings.MaxPortCapacity = 50;
        const populatedNum = asPortNumber(22);
        const populated = new PortHandle(populatedNum);
        populated.write("first");
        populated.write("second");

        Settings.MaxPortCapacity = cap;
        expect(populated.isFull()).toBe(true);
        expect(populated.tryWrite("third")).toBe(false);
        expect(populated.peek()).toBe("first");

        let populatedResolved = false;
        const populatedWaiter = populated.nextWrite().then(() => {
          populatedResolved = true;
        });
        expect(populated.write("third")).toBe("first");
        await populatedWaiter;
        expect(populatedResolved).toBe(true);
        expect(populated.isEmpty()).toBe(true);
        expect(NetscriptPorts.has(populatedNum)).toBe(false);
      }

      expect(NetscriptPorts.size).toBe(0);
    });

    test("Settings.MaxPortCapacity = NaN and undefined fall back safely to default capacity 50", () => {
      const fallbackValues: unknown[] = [Number.NaN, undefined];
      for (const [idx, rawCap] of fallbackValues.entries()) {
        Settings.MaxPortCapacity = rawCap as number;
        const portNum = asPortNumber(30 + idx);
        const handle = new PortHandle(portNum);

        for (let i = 0; i < 50; ++i) {
          expect(handle.isFull()).toBe(false);
          expect(handle.tryWrite(i)).toBe(true);
        }
        expect(handle.isFull()).toBe(true);
        expect(handle.tryWrite(50)).toBe(false);

        // write() overflows oldest (0) and retains exact length 50
        expect(handle.write(50)).toBe(0);
        expect(NetscriptPorts.get(portNum)?.data.length).toBe(50);
        expect(handle.peek()).toBe(1);

        handle.clear();
        expect(NetscriptPorts.has(portNum)).toBe(false);
      }
      expect(NetscriptPorts.size).toBe(0);
    });

    test("Settings.MaxPortCapacity = Infinity allows unbounded writes and fractional capacity floors cleanly", () => {
      Settings.MaxPortCapacity = Infinity;
      const infPort = asPortNumber(40);
      const infHandle = new PortHandle(infPort);

      for (let i = 0; i < 100; ++i) {
        expect(infHandle.isFull()).toBe(false);
        expect(infHandle.tryWrite(i)).toBe(true);
      }
      expect(infHandle.isFull()).toBe(false);
      expect(infHandle.write(100)).toBeNull();
      for (let i = 0; i <= 100; ++i) {
        expect(infHandle.read()).toBe(i);
      }
      expect(infHandle.read()).toBe("NULL PORT DATA");
      expect(NetscriptPorts.has(infPort)).toBe(false);

      // Fractional capacity floors to integer (2.9 -> 2)
      Settings.MaxPortCapacity = 2.9;
      const fracPort = asPortNumber(41);
      const fracHandle = new PortHandle(fracPort);
      expect(fracHandle.tryWrite("a")).toBe(true);
      expect(fracHandle.tryWrite("b")).toBe(true);
      expect(fracHandle.isFull()).toBe(true);
      expect(fracHandle.tryWrite("c")).toBe(false);
      fracHandle.clear();
      expect(NetscriptPorts.has(fracPort)).toBe(false);
    });

    test("dynamic capacity shrink (50 -> 3) trims excess items cleanly on next write()", () => {
      Settings.MaxPortCapacity = 50;
      const portNum = asPortNumber(50);
      const handle = new PortHandle(portNum);

      for (let i = 0; i < 10; ++i) {
        expect(handle.write(i)).toBeNull();
      }
      expect(NetscriptPorts.get(portNum)?.data.length).toBe(10);

      // Shrink capacity dynamically to 3
      Settings.MaxPortCapacity = 3;
      expect(handle.isFull()).toBe(true);
      expect(handle.tryWrite(10)).toBe(false);

      // Next write shifts oldest (0) and trims remaining queue down to the 3 newest items [8, 9, 10]
      expect(handle.write(10)).toBe(0);
      expect(NetscriptPorts.get(portNum)?.data).toEqual([8, 9, 10]);

      expect(handle.read()).toBe(8);
      expect(handle.read()).toBe(9);
      expect(handle.read()).toBe(10);
      expect(handle.read()).toBe("NULL PORT DATA");
      expect(NetscriptPorts.has(portNum)).toBe(false);
    });

    test("high-throughput 2,000-cycle write/read/tryWrite/peek/clear burst leaves NetscriptPorts.size === 0 and preserves clone isolation", async () => {
      Settings.MaxPortCapacity = 5;
      const numPorts = 20;
      const handles = Array.from({ length: numPorts }, (_, i) => new PortHandle(asPortNumber(i + 1)));

      // Verify structured-clone isolation on object payloads
      const mutable = { step: 0, nested: { tag: "orig" } };
      handles[0].write(mutable);
      mutable.nested.tag = "mutated-after-write";
      const peeked = handles[0].peek() as { step: number; nested: { tag: string } };
      expect(peeked.nested.tag).toBe("orig");
      peeked.nested.tag = "mutated-after-peek";
      const readBack = handles[0].read() as { step: number; nested: { tag: string } };
      expect(readBack.nested.tag).toBe("orig");
      expect(NetscriptPorts.size).toBe(0);

      let waiterResolvedCount = 0;
      for (let cycle = 0; cycle < 2000; ++cycle) {
        const handle = handles[cycle % numPorts];
        const mode = cycle % 5;

        if (mode === 0) {
          // Fill and drain
          expect(handle.tryWrite({ cycle })).toBe(true);
          const item = handle.read() as { cycle: number };
          expect(item.cycle).toBe(cycle);
        } else if (mode === 1) {
          // Overflow writes capped at 5, then clear
          for (let k = 0; k < 7; ++k) {
            handle.write(`c${cycle}-${k}`);
          }
          expect(handle.isFull()).toBe(true);
          expect(handle.tryWrite("blocked")).toBe(false);
          handle.clear();
          expect(handle.isEmpty()).toBe(true);
        } else if (mode === 2) {
          // Write + peek + read
          handle.write(cycle);
          expect(handle.peek()).toBe(cycle);
          expect(handle.read()).toBe(cycle);
        } else if (mode === 3) {
          // nextWrite() resolved by tryWrite() then drained
          const p = handle.nextWrite().then(() => {
            waiterResolvedCount++;
          });
          expect(handle.tryWrite(`w-${cycle}`)).toBe(true);
          await p;
          expect(handle.read()).toBe(`w-${cycle}`);
        } else {
          // Burst tryWrite up to cap, then read all back in exact FIFO order
          for (let k = 0; k < 5; ++k) {
            expect(handle.tryWrite(k)).toBe(true);
          }
          expect(handle.tryWrite(99)).toBe(false);
          for (let k = 0; k < 5; ++k) {
            expect(handle.read()).toBe(k);
          }
          expect(handle.read()).toBe("NULL PORT DATA");
        }
      }

      // Final hygiene verification: zero ports retained after full burst
      expect(waiterResolvedCount).toBe(400);
      expect(NetscriptPorts.size).toBe(0);
    });
  });
});
