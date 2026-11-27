import { NetscriptFunctions } from "../../src/NetscriptFunctions";
import { NetscriptPorts, PortHandle, type PortNumber } from "../../src/NetscriptPort";
import { recentScripts } from "../../src/Netscript/RecentScripts";
import { ScriptDeath } from "../../src/Netscript/ScriptDeath";
import { WorkerScript } from "../../src/Netscript/WorkerScript";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import {
  killAllScripts,
  killServerScripts,
  killWorkerScript,
  killWorkerScriptByPid,
} from "../../src/Netscript/killWorkerScript";
import { loadAllRunningScripts, prestigeWorkerScripts, startWorkerScript } from "../../src/NetscriptWorker";
import type { ScriptFilePath } from "../../src/Paths/ScriptFilePath";
import { RunningScript } from "../../src/Script/RunningScript";
import { AddToAllServers, DeleteServer, GetServerOrThrow } from "../../src/Server/AllServers";
import type { BaseServer } from "../../src/Server/BaseServer";
import { Server } from "../../src/Server/Server";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Settings } from "../../src/Settings/Settings";
import type { PositiveInteger } from "../../src/types";
import { Reviver } from "../../src/utils/GenericReviver";
import { roundToTwo } from "../../src/utils/helpers/roundToTwo";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { UIEventEmitter, UIEventType } from "../../src/ui/UIEventEmitter";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

const SLEEPING_SCRIPT = `export async function main(ns) { await ns.asleep(60000); }`;

function writeScriptOnServer(server: BaseServer, filename: string, code: string = SLEEPING_SCRIPT): ScriptFilePath {
  const path = filename as ScriptFilePath;
  server.writeToScriptFile(path, code);
  return path;
}

function launchTestScript(
  server: BaseServer,
  filename: string,
  ramUsage = 2,
  threads = 1,
  args: (string | number | boolean)[] = [],
): { rs: RunningScript; ws: WorkerScript } {
  const path = writeScriptOnServer(server, filename);
  const script = server.scripts.get(path);
  if (!script) {
    throw new Error(`Script ${filename} missing on ${server.hostname}`);
  }
  const rs = new RunningScript(script, ramUsage, args);
  rs.threads = threads as PositiveInteger;
  const pid = startWorkerScript(rs, server);
  if (pid <= 0) {
    throw new Error(`Failed to start ${filename} on ${server.hostname}`);
  }
  const ws = workerScripts.get(pid);
  if (!ws) {
    throw new Error(`WorkerScript PID ${pid} missing from workerScripts`);
  }
  return { rs, ws };
}

describe("PR #4A Netscript Worker Lifecycle, Cleanup & RunningScript Regression Suite", () => {
  const originalSetTimeout = globalThis.setTimeout.bind(globalThis);
  const trackedTimers = new Set<ReturnType<typeof setTimeout>>();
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
    setupBasicTestingEnvironment();
    const home = GetServerOrThrow(SpecialServers.Home);
    home.maxRam = 1024;
    jest.spyOn(globalThis, "setTimeout").mockImplementation((...args: Parameters<typeof setTimeout>) => {
      const id = originalSetTimeout(...args);
      trackedTimers.add(id);
      return id;
    });
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
  });

  afterEach(() => {
    prestigeWorkerScripts();
    recentScripts.length = 0;
    for (const id of trackedTimers) {
      clearTimeout(id);
    }
    trackedTimers.clear();
    jest.restoreAllMocks();
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
  });

  describe("1. Deleted-Server Forced-Kill Leak & Recreated-Hostname RAM Isolation", () => {
    test("killing a WorkerScript after its host server is deleted cleans workerScripts and pending delay", () => {
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        const ephemeral = new Server({
          hostname: "ephemeral-cloud",
          maxRam: 32,
          purchasedByPlayer: true,
          adminRights: true,
        });
        AddToAllServers(ephemeral);

        const { ws } = launchTestScript(ephemeral, "worker.js", 4, 1);
        expect(workerScripts.has(ws.pid)).toBe(true);

        // Attach a live pending delay + reject callback to verify full teardown
        let rejectReason: unknown = null;
        ws.delay = Number(setTimeout(() => {}, 60_000));
        ws.delayReject = (reason?: ScriptDeath): void => {
          rejectReason = reason;
        };

        DeleteServer("ephemeral-cloud");
        killWorkerScript(ws);

        expect(workerScripts.has(ws.pid)).toBe(false);
        expect(ws.stopFlag).toBe(true);
        expect(ws.delay).toBeNull();
        expect(ws.delayReject).toBeUndefined();
        expect(rejectReason).toBeInstanceOf(ScriptDeath);
        expect(errSpy).toHaveBeenCalled();
      } finally {
        errSpy.mockRestore();
      }
    });

    test("killing a stale WorkerScript after server delete-and-recreate does NOT corrupt new server ramUsed", () => {
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        const oldSrv = new Server({
          hostname: "reused-host",
          maxRam: 32,
          purchasedByPlayer: true,
          adminRights: true,
        });
        AddToAllServers(oldSrv);
        const { ws: staleWs } = launchTestScript(oldSrv, "stale.js", 4, 1);
        expect(oldSrv.ramUsed).toBe(4);

        // Delete old server and create a brand-new server with the exact same hostname
        DeleteServer("reused-host");
        const newSrv = new Server({
          hostname: "reused-host",
          maxRam: 32,
          purchasedByPlayer: true,
          adminRights: true,
        });
        AddToAllServers(newSrv);

        const { ws: liveWs } = launchTestScript(newSrv, "live.js", 2, 1);
        expect(newSrv.ramUsed).toBe(2);

        // Killing staleWs must NOT subtract 4 GB from newSrv (removedFromServer === false guard)
        killWorkerScript(staleWs);

        expect(staleWs.stopFlag).toBe(true);
        expect(workerScripts.has(staleWs.pid)).toBe(false);
        expect(workerScripts.has(liveWs.pid)).toBe(true);
        expect(liveWs.stopFlag).toBe(false);
        expect(newSrv.ramUsed).toBe(2);
      } finally {
        errSpy.mockRestore();
      }
    });
  });

  describe("2. Mutual-Kill & atExit Re-Entrancy Safety", () => {
    test("mutual kill in atExit lets outer cb1 complete, runs cb2, and tears down both scripts cleanly", () => {
      const home = GetServerOrThrow(SpecialServers.Home);
      const { ws: wsA } = launchTestScript(home, "mutualA.js", 2, 1);
      const { ws: wsB } = launchTestScript(home, "mutualB.js", 2, 1);
      if (!wsA.vars || !wsB.vars) {
        throw new Error("Expected NS vars on both scripts");
      }

      const trace: string[] = [];
      let stopFlagInsideA = true;

      wsA.vars.atExit(() => {
        trace.push("A.cb1.start");
        killWorkerScriptByPid(wsB.pid, wsA);
        stopFlagInsideA = wsA.stopFlag;
        trace.push("A.cb1.afterKillB");
      }, "cb1");
      wsA.vars.atExit(() => {
        trace.push("A.cb2");
      }, "cb2");

      wsB.vars.atExit(() => {
        trace.push("B.cb");
        // Mutual kill back at A while A is already inside atExit (wsA.exiting === true)
        killWorkerScriptByPid(wsA.pid, wsB);
      }, "cbB");

      expect(killWorkerScriptByPid(wsA.pid)).toBe(true);

      expect(trace).toStrictEqual(["A.cb1.start", "B.cb", "A.cb1.afterKillB", "A.cb2"]);
      expect(stopFlagInsideA).toBe(false);
      expect(wsA.stopFlag).toBe(true);
      expect(wsB.stopFlag).toBe(true);
      expect(workerScripts.size).toBe(0);
      expect(home.ramUsed).toBe(0);
    });

    test("ns.atExit called inside an atExit callback is ignored while exiting === true", () => {
      const home = GetServerOrThrow(SpecialServers.Home);
      const { ws } = launchTestScript(home, "reentrant.js", 2, 1);
      if (!ws.vars) throw new Error("Expected NS vars");
      const ns = ws.vars;

      let nestedRan = false;
      ns.atExit(() => {
        expect(ws.exiting).toBe(true);
        ns.atExit(() => {
          nestedRan = true;
        }, "nested");
      }, "outer");

      killWorkerScript(ws);

      expect(nestedRan).toBe(false);
      expect(ws.atExit).toBeNull();
      expect(ws.stopFlag).toBe(true);
      expect(workerScripts.has(ws.pid)).toBe(false);
      expect(home.ramUsed).toBe(0);
    });

    test("throwing atExit callback still runs subsequent callbacks and guarantees full teardown", () => {
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        const home = GetServerOrThrow(SpecialServers.Home);
        const { ws } = launchTestScript(home, "throwingExit.js", 2, 1);
        if (!ws.vars) throw new Error("Expected NS vars");

        let cb2Ran = false;
        ws.vars.atExit(() => {
          throw new Error("boom-in-atExit");
        }, "cb1");
        ws.vars.atExit(() => {
          cb2Ran = true;
        }, "cb2");

        expect(() => killWorkerScript(ws)).not.toThrow();

        expect(cb2Ran).toBe(true);
        expect(ws.stopFlag).toBe(true);
        expect(workerScripts.has(ws.pid)).toBe(false);
        expect(home.ramUsed).toBe(0);
      } finally {
        errSpy.mockRestore();
      }
    });
  });

  describe("3. atExit Respawn Fork-Bomb Hard Invariants (killAllScripts, killServerScripts, prestigeWorkerScripts)", () => {
    function spawnForkBomb(server: BaseServer, counter: { spawns: number }): void {
      const { ws } = launchTestScript(server, "bomb.js", 2, 1, [counter.spawns]);
      if (!ws.vars) throw new Error("Expected NS vars");
      ws.vars.atExit(() => {
        counter.spawns++;
        spawnForkBomb(server, counter);
      }, "respawn");
    }

    test("killAllScripts terminates an infinite atExit fork-bomb with workerScripts.size === 0 and ramUsed === 0", () => {
      const home = GetServerOrThrow(SpecialServers.Home);
      const counter = { spawns: 0 };
      spawnForkBomb(home, counter);

      killAllScripts();

      expect(counter.spawns).toBeGreaterThanOrEqual(10);
      expect(workerScripts.size).toBe(0);
      expect(home.ramUsed).toBe(0);
      expect(home.runningScriptMap.size).toBe(0);
    });

    test("killServerScripts terminates an infinite atExit fork-bomb on the target server", () => {
      const home = GetServerOrThrow(SpecialServers.Home);
      const counter = { spawns: 0 };
      spawnForkBomb(home, counter);

      killServerScripts(home, "Server wipe");

      expect(counter.spawns).toBeGreaterThanOrEqual(10);
      expect(workerScripts.size).toBe(0);
      expect(home.ramUsed).toBe(0);
      expect(home.runningScriptMap.size).toBe(0);
    });

    test("prestigeWorkerScripts terminates an infinite atExit fork-bomb and clears NetscriptPorts", () => {
      const home = GetServerOrThrow(SpecialServers.Home);
      const port = new PortHandle(1 as PortNumber);
      port.write("prestige-test-payload");
      expect(NetscriptPorts.size).toBeGreaterThan(0);

      const counter = { spawns: 0 };
      spawnForkBomb(home, counter);

      prestigeWorkerScripts();

      expect(counter.spawns).toBeGreaterThanOrEqual(10);
      expect(workerScripts.size).toBe(0);
      expect(home.ramUsed).toBe(0);
      expect(home.runningScriptMap.size).toBe(0);
      expect(NetscriptPorts.size).toBe(0);
    });
  });

  describe("4. RAM Accounting Parity, Constructor-Throw Rollback & loadAllRunningScripts Isolation", () => {
    test("WorkerScript constructor throw inside startWorkerScript leaks zero RAM and leaves pid === -1", () => {
      const home = GetServerOrThrow(SpecialServers.Home);
      const ghostRs = new RunningScript();
      ghostRs.filename = "does-not-exist.js" as ScriptFilePath;
      ghostRs.server = SpecialServers.Home;
      ghostRs.ramUsage = 4;
      ghostRs.threads = 2 as PositiveInteger;
      expect(ghostRs.pid).toBe(-1);

      expect(() => startWorkerScript(ghostRs, home)).toThrow(/invalid script filename/i);

      expect(home.ramUsed).toBe(0);
      expect(workerScripts.size).toBe(0);
      expect(ghostRs.pid).toBe(-1);

      // Direct WorkerScript construction with invalid PID / missing server also leaves pid === -1
      expect(() => new WorkerScript(ghostRs, Number.NaN, NetscriptFunctions)).toThrow(/Invalid PID/i);
      expect(ghostRs.pid).toBe(-1);
    });

    test("repeated fractional RAM start + kill cycles maintain exact 0 GB ramUsed with zero drift", () => {
      const home = GetServerOrThrow(SpecialServers.Home);

      for (let i = 0; i < 50; i++) {
        const a = launchTestScript(home, "fracA.js", 1.75, 3, [i]); // 5.25 GB
        const b = launchTestScript(home, "fracB.js", 1.605, 3, [i]); // IEEE-754: 1.605 * 3 = 4.8149999999999995 -> roundToTwo = 4.81 GB
        expect(home.ramUsed).toBe(10.06);

        killWorkerScript(a.ws);
        expect(home.ramUsed).toBe(4.81);

        killWorkerScript(b.ws);
        expect(home.ramUsed).toBe(0);
      }
      expect(workerScripts.size).toBe(0);
    });

    test("loadAllRunningScripts isolates broken savedScripts entries and still launches subsequent valid scripts", () => {
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        const home = GetServerOrThrow(SpecialServers.Home);
        const validPath = writeScriptOnServer(home, "survivor.js");
        const validScript = home.scripts.get(validPath);
        if (!validScript) throw new Error("Expected survivor.js on home");

        const brokenRs = new RunningScript();
        brokenRs.filename = "missing-script.js" as ScriptFilePath;
        brokenRs.server = SpecialServers.Home;
        brokenRs.ramUsage = 8;

        const validRs = new RunningScript(validScript, 2, []);
        home.savedScripts = [brokenRs, validRs];

        loadAllRunningScripts();
        UIEventEmitter.emit(UIEventType.MainUILoaded);

        expect(validRs.pid).toBeGreaterThan(0);
        expect(workerScripts.has(validRs.pid)).toBe(true);
        expect(workerScripts.size).toBe(1);
        expect(home.ramUsed).toBe(2);
        expect(brokenRs.pid).toBe(-1);
        expect(errSpy).toHaveBeenCalled();
      } finally {
        errSpy.mockRestore();
      }
    });
  });

  describe("5. RunningScript.jsonReviver Legacy Save Safety & RunningScript.log Capacity", () => {
    test("RunningScript.jsonReviver safely handles null, missing, primitive, array, and NaN/Infinity dataMap", () => {
      const malformedCases: readonly Record<string, unknown>[] = [
        { filename: "a.js", args: [], server: "home", dataMap: null },
        { filename: "a.js", args: [], server: "home" },
        { filename: "a.js", args: [], server: "home", dataMap: 42 },
        { filename: "a.js", args: [], server: "home", dataMap: [] },
      ];

      for (const data of malformedCases) {
        const json = JSON.stringify({ ctor: "RunningScript", data });
        let revived: unknown;
        expect(() => {
          revived = JSON.parse(json, Reviver);
        }).not.toThrow();
        expect(revived).toBeInstanceOf(RunningScript);
        if (revived instanceof RunningScript) {
          expect(revived.dataMap).toBeInstanceOf(Map);
          expect(revived.dataMap.size).toBe(0);
        }
      }

      // Mixed dataMap retains ONLY valid 4-finite-number tuples
      const mixedRevived = RunningScript.jsonReviver({
        ctor: "RunningScript",
        data: {
          filename: "mixed.js",
          args: [],
          server: "home",
          dataMap: {
            n00dles: [100, 2, 3, 4],
            hasNaN: [Number.NaN, 1, 2, 3],
            hasInf: [Infinity, 1, 2, 3],
            shortArr: [1, 2],
            notArr: "bad",
          },
        },
      });
      expect(mixedRevived.dataMap).toBeInstanceOf(Map);
      expect(mixedRevived.dataMap.size).toBe(1);
      expect(mixedRevived.dataMap.get("n00dles")).toStrictEqual([100, 2, 3, 4]);
    });

    test("RunningScript.log enforces exact MaxLogCapacity, dynamic shrink, 0 cap, and NaN/undefined fallback", () => {
      Settings.TimestampsFormat = "";
      const rs = new RunningScript();

      // Exact capacity (zero off-by-one +1)
      Settings.MaxLogCapacity = 5;
      for (let i = 0; i < 20; i++) {
        rs.log(`msg-${i}`);
      }
      expect(rs.logs).toStrictEqual(["msg-15", "msg-16", "msg-17", "msg-18", "msg-19"]);

      // Dynamic shrink from 50 -> 5 on next log
      rs.clearLog();
      Settings.MaxLogCapacity = 50;
      for (let i = 0; i < 50; i++) {
        rs.log(`line-${i}`);
      }
      expect(rs.logs).toHaveLength(50);

      Settings.MaxLogCapacity = 5;
      rs.log("after-shrink");
      expect(rs.logs).toHaveLength(5);
      expect(rs.logs[rs.logs.length - 1]).toBe("after-shrink");

      // MaxLogCapacity = 0 and negative clears logs cleanly
      Settings.MaxLogCapacity = 0;
      rs.log("dropped");
      expect(rs.logs).toHaveLength(0);

      Settings.MaxLogCapacity = -10;
      rs.log("dropped-neg");
      expect(rs.logs).toHaveLength(0);

      // Corrupted undefined / NaN MaxLogCapacity falls back cleanly to 50 (no unbounded growth)
      (Settings as { MaxLogCapacity: number }).MaxLogCapacity = undefined as unknown as number;
      for (let i = 0; i < 120; i++) {
        rs.log(`undef-${i}`);
      }
      expect(rs.logs).toHaveLength(50);

      rs.clearLog();
      Settings.MaxLogCapacity = Number.NaN;
      for (let i = 0; i < 120; i++) {
        rs.log(`nan-${i}`);
      }
      expect(rs.logs).toHaveLength(50);
    });
  });

  describe("6. Long-Run Spawn/Kill RAM-Drift & Memory-Leak Soak (DEC-011)", () => {
    test("5,000 fractional-RAM spawn/kill cycles across multiple servers + deleted hosts maintain exact RAM parity and bounded state", async () => {
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        const home = GetServerOrThrow(SpecialServers.Home);
        home.maxRam = 4096;
        const cloud1 = new Server({
          hostname: "soak-cloud-1",
          maxRam: 4096,
          purchasedByPlayer: true,
          adminRights: true,
        });
        const cloud2 = new Server({
          hostname: "soak-cloud-2",
          maxRam: 4096,
          purchasedByPlayer: true,
          adminRights: true,
        });
        AddToAllServers(cloud1);
        AddToAllServers(cloud2);
        const persistentServers: readonly BaseServer[] = [home, cloud1, cloud2];

        // Pre-write script files once per persistent server so compile() hits cached modules
        const ramConfigs: readonly { file: string; ram: number; threads: number }[] = [
          { file: "soak_a.js", ram: 1.75, threads: 3 }, // 5.25 GB
          { file: "soak_b.js", ram: 1.605, threads: 3 }, // roundToTwo(4.815) = 4.82 GB
          { file: "soak_c.js", ram: 2.35, threads: 2 }, // 4.70 GB
          { file: "soak_d.js", ram: 1.6, threads: 1 }, // 1.60 GB
        ];
        for (const srv of persistentServers) {
          for (const cfg of ramConfigs) {
            writeScriptOnServer(srv, cfg.file);
          }
        }

        const totalBatches = 50;
        const spawnsPerBatch = 100; // 50 * 100 = 5,000 spawn/kill cycles
        const warmupBatch = 5;
        let totalCycles = 0;
        let atExitRuns = 0;
        let deletedHostKills = 0;
        let heapAfterWarmup = 0;

        const startMs = performance.now();

        for (let batch = 1; batch <= totalBatches; batch++) {
          const active: WorkerScript[] = [];
          const expectedRamByServer = new Map<BaseServer, number>([
            [home, 0],
            [cloud1, 0],
            [cloud2, 0],
          ]);

          for (let i = 0; i < spawnsPerBatch; i++) {
            const portNum = ((i % 4) + 1) as PortNumber;
            const port = new PortHandle(portNum);

            // Every 25th spawn runs on an ephemeral server that gets deleted before kill
            if (i % 25 === 24) {
              const ephHost = `soak-eph-${batch}-${i}`;
              const ephSrv = new Server({
                hostname: ephHost,
                maxRam: 64,
                purchasedByPlayer: true,
                adminRights: true,
              });
              AddToAllServers(ephSrv);
              const { ws } = launchTestScript(ephSrv, "soak_eph.js", 1.75, 2, [batch, i]);
              port.write(i);
              ws.vars?.atExit(() => {
                atExitRuns++;
                port.clear();
              }, "soak");
              DeleteServer(ephHost);
              killWorkerScript(ws);
              deletedHostKills++;
              totalCycles++;
              continue;
            }

            const srv = persistentServers[i % persistentServers.length];
            const cfg = ramConfigs[i % ramConfigs.length];
            const script = srv.scripts.get(cfg.file as ScriptFilePath);
            if (!script) throw new Error(`Missing ${cfg.file} on ${srv.hostname}`);

            const rs = new RunningScript(script, cfg.ram, [batch, i]);
            rs.threads = cfg.threads as PositiveInteger;
            const pid = startWorkerScript(rs, srv);
            expect(pid).toBeGreaterThan(0);
            const ws = workerScripts.get(pid);
            if (!ws) throw new Error(`Missing WorkerScript for pid ${pid}`);

            port.write(batch * 1000 + i);
            ws.vars?.atExit(() => {
              atExitRuns++;
              port.read();
            }, "soak");

            const prevRam = expectedRamByServer.get(srv) ?? 0;
            expectedRamByServer.set(srv, roundToTwo(prevRam + roundToTwo(cfg.ram * cfg.threads)));
            active.push(ws);
            totalCycles++;
          }

          // Mid-batch exact RAM accounting invariant across all 3 servers
          for (const srv of persistentServers) {
            expect(srv.ramUsed).toBe(expectedRamByServer.get(srv));
          }

          // Kill all active batch scripts and clear all ports
          for (const ws of active) {
            killWorkerScript(ws);
          }
          for (let p = 1; p <= 4; p++) {
            new PortHandle(p as PortNumber).clear();
          }

          // Post-batch hard invariants
          for (const srv of persistentServers) {
            expect(srv.ramUsed).toBe(0);
            expect(srv.runningScriptMap.size).toBe(0);
          }
          expect(workerScripts.size).toBe(0);
          expect(recentScripts.length).toBeLessThanOrEqual(Settings.MaxRecentScriptsCapacity);
          expect(NetscriptPorts.size).toBe(0);

          // Drain microtasks & timers so settled promises can be reclaimed cleanly
          await new Promise<void>((resolve) => {
            originalSetTimeout(resolve, 0);
          });

          if (batch === warmupBatch) {
            heapAfterWarmup = process.memoryUsage().heapUsed;
          }
        }

        const elapsedMs = performance.now() - startMs;
        const heapAfterSoak = process.memoryUsage().heapUsed;
        const heapDeltaMb = (heapAfterSoak - heapAfterWarmup) / (1024 * 1024);

        expect(totalCycles).toBe(5000);
        expect(atExitRuns).toBe(5000);
        expect(deletedHostKills).toBe(200);
        expect(workerScripts.size).toBe(0);
        expect(recentScripts.length).toBeLessThanOrEqual(Settings.MaxRecentScriptsCapacity);
        expect(NetscriptPorts.size).toBe(0);
        for (const srv of persistentServers) {
          expect(srv.ramUsed).toBe(0);
          expect(srv.runningScriptMap.size).toBe(0);
        }
        // Guard against runaway heap retention (un-GC'd transient headroom stays well under 150 MB)
        expect(heapDeltaMb).toBeLessThan(150);

        if (process.env.RUN_SOAK === "1") {
          process.stdout.write(
            `\nSOAK_TELEMETRY: cycles=${totalCycles}, deletedHostKills=${deletedHostKills}, atExitRuns=${atExitRuns}, ` +
              `elapsedMs=${elapsedMs.toFixed(1)}, cyclesPerSec=${((totalCycles / elapsedMs) * 1000).toFixed(0)}, ` +
              `warmupHeapMB=${(heapAfterWarmup / (1024 * 1024)).toFixed(2)}, ` +
              `postSoakHeapMB=${(heapAfterSoak / (1024 * 1024)).toFixed(2)}, ` +
              `heapDeltaMB=${heapDeltaMb.toFixed(2)}\n`,
          );
        }
      } finally {
        errSpy.mockRestore();
      }
    }, 60_000);
  });
});
