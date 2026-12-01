import React from "react";
import ReactDOM from "react-dom";
import { act, Simulate } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { Player } from "@player";
import { BitNodeMultipliers, replaceCurrentNodeMults } from "../../src/BitNode/BitNodeMultipliers";
import { HacknetServer } from "../../src/Hacknet/HacknetServer";
import { killWorkerScript } from "../../src/Netscript/killWorkerScript";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { ScriptDeath } from "../../src/Netscript/ScriptDeath";
import { WorkerScript } from "../../src/Netscript/WorkerScript";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { NetscriptFunctions, type NSFull } from "../../src/NetscriptFunctions";
import { prestigeWorkerScripts, startWorkerScript } from "../../src/NetscriptWorker";
import { calculateCurrentShareBonus, ShareBonusTime } from "../../src/NetworkShare/Share";
import type { ScriptFilePath } from "../../src/Paths/ScriptFilePath";
import * as SaveObject from "../../src/SaveObject";
import { RunningScript } from "../../src/Script/RunningScript";
import { AddToAllServers, GetServer, GetServerOrThrow } from "../../src/Server/AllServers";
import type { BaseServer } from "../../src/Server/BaseServer";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { DarknetServer } from "../../src/Server/DarknetServer";
import { Server } from "../../src/Server/Server";
import { Settings } from "../../src/Settings/Settings";
import { killall as terminalKillall } from "../../src/Terminal/commands/killall";
import { TTheme } from "../../src/Themes/ui/Theme";
import type { PositiveInteger } from "../../src/types";
import { GameRoot } from "../../src/ui/GameRoot";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { pendingRouterActions, Router, setRouter, type IRouter } from "../../src/ui/Router";
import * as ExceptionAlert from "../../src/utils/helpers/exceptionAlert";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

const IDLE_SCRIPT = `export async function main() { await new Promise(() => {}); }`;

function withTheme(node: React.ReactElement): React.ReactElement {
  return React.createElement(TTheme, null, node);
}

function createVoidDeferred(): {
  promise: Promise<void>;
  resolve: () => void;
  reject: (reason?: unknown) => void;
} {
  let resolveFn: (() => void) | undefined;
  let rejectFn: ((reason?: unknown) => void) | undefined;
  const promise = new Promise<void>((resolve, reject) => {
    resolveFn = resolve;
    rejectFn = reject;
  });
  if (!resolveFn || !rejectFn) {
    throw new Error("Deferred executor did not run synchronously");
  }
  return { promise, resolve: resolveFn, reject: rejectFn };
}

function writeScript(server: BaseServer, filename: string, code: string = IDLE_SCRIPT): ScriptFilePath {
  const path = filename as ScriptFilePath;
  server.writeToScriptFile(path, code);
  return path;
}

function launchWorker(
  server: BaseServer,
  filename: string,
  ramUsage = 8,
  threads = 1,
  args: (string | number | boolean)[] = [],
): { rs: RunningScript; ws: WorkerScript; ns: NSFull } {
  const path = writeScript(server, filename);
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
  const ns = ws.vars ?? NetscriptFunctions(ws);
  return { rs, ws, ns };
}

const MAX_BOMB_SPAWNS = 25;

function spawnAtExitForkBomb(server: BaseServer, counter: { spawns: number }): void {
  const { ns } = launchWorker(server, "fork-bomb.js", 2, 1, [counter.spawns]);
  ns.atExit(() => {
    if (counter.spawns >= MAX_BOMB_SPAWNS) return;
    counter.spawns += 1;
    spawnAtExitForkBomb(server, counter);
  }, "respawn");
}

function createPurchasedServer(hostname: string, maxRam = 64): Server {
  const server = new Server({
    hostname,
    maxRam,
    purchasedByPlayer: true,
    adminRights: true,
  });
  AddToAllServers(server);
  const home = GetServerOrThrow(SpecialServers.Home);
  home.serversOnNetwork.push(hostname);
  server.serversOnNetwork.push(home.hostname);
  return server;
}

function triggerGameRootKillAllScripts(host: HTMLDivElement): void {
  const openModalBtn = host.querySelector('button[aria-label="kill all scripts"]');
  if (!(openModalBtn instanceof HTMLElement)) {
    throw new Error("Expected CharacterOverview kill-all-scripts IconButton in GameRoot");
  }
  act(() => {
    Simulate.click(openModalBtn);
  });

  const confirmBtn = Array.from(document.body.querySelectorAll("button")).find(
    (btn) => btn.textContent?.trim() === "KILL",
  );
  if (!(confirmBtn instanceof HTMLElement)) {
    throw new Error("Expected KILL confirmation button inside KillScriptsModal");
  }
  act(() => {
    Simulate.click(confirmBtn);
  });
}

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 6; i++) {
    await Promise.resolve();
  }
}

describe("Wave Q15-1: Script Force-Kill & Delayed ns.spawn Leak Cleanup (C3-1, C3-2)", () => {
  let host: HTMLDivElement;
  let savedSettings: typeof Settings | null = null;
  let savedRouter: IRouter;

  beforeAll(() => {
    savedSettings = structuredClone(Settings);
    initGameEnvironment();
    if (typeof window.matchMedia !== "function") {
      Object.defineProperty(window, "matchMedia", {
        writable: true,
        value: () => ({
          matches: false,
          media: "",
          onchange: null,
          addListener: () => {},
          removeListener: () => {},
          addEventListener: () => {},
          removeEventListener: () => {},
          dispatchEvent: () => false,
        }),
      });
    }
    if (typeof window.scrollTo !== "function") {
      Object.defineProperty(window, "scrollTo", {
        writable: true,
        value: () => {},
      });
    }
  });

  beforeEach(() => {
    savedRouter = Router;
    pendingRouterActions.length = 0;
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    Settings.SuppressLoadPopups = true;
    replaceCurrentNodeMults(new BitNodeMultipliers());
    setupBasicTestingEnvironment();
    prestigeWorkerScripts();
    workerScripts.clear();
    cancelAllPendingSpawns();
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    jest.spyOn(window, "scrollTo").mockImplementation(() => {});

    const home = GetServerOrThrow(SpecialServers.Home);
    home.maxRam = 1024;
    const n00dles = GetServerOrThrow("n00dles");
    n00dles.hasAdminRights = true;
    n00dles.maxRam = 64;

    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    prestigeWorkerScripts();
    workerScripts.clear();
    cancelAllPendingSpawns();
    setRouter(savedRouter);
    pendingRouterActions.length = 0;
    replaceCurrentNodeMults(new BitNodeMultipliers());
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test("C3-1a: GameRoot killAllScripts terminates live WorkerScripts, timers, shareThreads, pending spawns, and residual RAM before async saveGame", async () => {
    jest.useFakeTimers();

    const saveDeferred = createVoidDeferred();
    const saveGameSpy = jest.spyOn(SaveObject, "saveGame").mockReturnValue(saveDeferred.promise);
    jest.spyOn(ExceptionAlert, "exceptionAlert").mockImplementation(() => {});

    const home = GetServerOrThrow(SpecialServers.Home);
    const n00dles = GetServerOrThrow("n00dles");
    const ghostPath = writeScript(home, "ghost-gameroot.js");
    const repopPath = writeScript(home, "repop-during-save.js");

    // 1. Live worker with ns.asleep timer + custom activeTimer cancel spy
    const { ws: wsActive, ns: nsActive } = launchWorker(home, "active-worker.js", 8, 1);
    let asleepRejection: unknown = null;
    void nsActive.asleep(5000).catch((err: unknown) => {
      asleepRejection = err;
    });
    const timerCancelSpy = jest.fn();
    if (!wsActive.activeTimers) {
      throw new Error("Expected activeTimers set on live WorkerScript");
    }
    wsActive.activeTimers.add(timerCancelSpy);

    // Simulate a live callback trying to repopulate runningScriptMap during async saveGame()
    const repopTimerId = window.setTimeout(() => {
      if (!wsActive.stopFlag) {
        nsActive.exec(repopPath, SpecialServers.Home);
      }
    }, 100);
    wsActive.activeTimers.add(() => window.clearTimeout(repopTimerId));

    // 2. Live worker contributing to global shareThreads
    const { ws: wsShare, ns: nsShare } = launchWorker(home, "share-worker.js", 4, 4);
    let shareRejection: unknown = null;
    void nsShare.share().catch((err: unknown) => {
      shareRejection = err;
    });
    expect(calculateCurrentShareBonus()).toBeGreaterThan(1);

    // 3. Pending delayed ns.spawn timer on home
    const { ns: nsSpawner } = launchWorker(home, "spawner.js", 8, 1);
    expect(() => nsSpawner.spawn(ghostPath, { spawnDelay: 5000 })).toThrow(ScriptDeath);

    // 4. Residual orphaned runningScriptMap entry with leaked ramUsed (no WorkerScript in workerScripts)
    const orphanScriptPath = writeScript(n00dles, "orphan.js");
    const orphanScript = n00dles.scripts.get(orphanScriptPath);
    if (!orphanScript) throw new Error("Expected orphan script on n00dles");
    const orphanRs = new RunningScript(orphanScript, 4, []);
    n00dles.runScript(orphanRs);
    n00dles.updateRamUsed(4);
    expect(n00dles.runningScriptMap.size).toBe(1);
    expect(n00dles.ramUsed).toBe(4);

    // Mount GameRoot and trigger the CharacterOverview "Kill all running scripts" flow
    act(() => {
      ReactDOM.render(withTheme(React.createElement(GameRoot)), host);
    });
    triggerGameRootKillAllScripts(host);

    await flushMicrotasks();

    expect(saveGameSpy).toHaveBeenCalledTimes(1);
    expect(workerScripts.size).toBe(0);
    expect(wsActive.stopFlag).toBe(true);
    expect(wsShare.stopFlag).toBe(true);
    expect(timerCancelSpy).toHaveBeenCalledTimes(1);
    expect(wsActive.activeTimers?.size ?? 0).toBe(0);
    expect(asleepRejection).toBeInstanceOf(ScriptDeath);
    expect(shareRejection).toBeInstanceOf(ScriptDeath);
    expect(calculateCurrentShareBonus()).toBe(1);
    expect(home.runningScriptMap.size).toBe(0);
    expect(home.ramUsed).toBe(0);
    expect(n00dles.runningScriptMap.size).toBe(0);
    expect(n00dles.ramUsed).toBe(0);

    // Advance timers while saveGame() is still pending -> zero ghost spawns and zero repopulation
    act(() => {
      jest.advanceTimersByTime(ShareBonusTime + 5000);
    });
    expect(workerScripts.size).toBe(0);
    expect(home.isRunning(ghostPath)).toBe(false);
    expect(home.isRunning(repopPath)).toBe(false);
    expect(home.runningScriptMap.size).toBe(0);
    expect(home.ramUsed).toBe(0);
  });

  test("C3-1b: GameRoot killAllScripts leaves zero zombies, stops atExit fork-bombs, and frees RAM even when saveGame rejects", async () => {
    const saveError = new Error("Simulated IndexedDB failure");
    jest.spyOn(SaveObject, "saveGame").mockRejectedValue(saveError);
    const exceptionAlertSpy = jest.spyOn(ExceptionAlert, "exceptionAlert").mockImplementation(() => {});

    const home = GetServerOrThrow(SpecialServers.Home);
    const { ws } = launchWorker(home, "survivor.js", 16, 1);
    const forkCounter = { spawns: 0 };
    spawnAtExitForkBomb(home, forkCounter);
    expect(home.ramUsed).toBeGreaterThanOrEqual(18);

    act(() => {
      ReactDOM.render(withTheme(React.createElement(GameRoot)), host);
    });
    triggerGameRootKillAllScripts(host);

    await flushMicrotasks();

    expect(exceptionAlertSpy).toHaveBeenCalledWith(saveError);
    // killAllScripts runs 10 passes x 2 graceful drains (server pass + workerScripts drain) before forceStopWorkerScript
    expect(forkCounter.spawns).toBe(20);
    expect(forkCounter.spawns).toBeLessThan(MAX_BOMB_SPAWNS);
    expect(workerScripts.size).toBe(0);
    expect(ws.stopFlag).toBe(true);
    expect(home.runningScriptMap.size).toBe(0);
    expect(home.ramUsed).toBe(0);

    // Calling killWorkerScript on the already-killed worker is an idempotent no-op (no leaked RAM or console error)
    const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    killWorkerScript(ws);
    expect(errSpy).not.toHaveBeenCalled();
    expect(home.ramUsed).toBe(0);
  });

  test("C3-1c: GameRoot killAllScripts preserves DarknetServer.blockedRam, clamps frozen DarknetServer RAM to 0, and recalculates HacknetServer hashRate", async () => {
    const saveDeferred = createVoidDeferred();
    jest.spyOn(SaveObject, "saveGame").mockReturnValue(saveDeferred.promise);
    jest.spyOn(ExceptionAlert, "exceptionAlert").mockImplementation(() => {});

    // 1. Online idle DarknetServer with blockedRam = 16 must keep ramUsed === 16
    const idleDnet = new DarknetServer();
    idleDnet.hostname = "dnet-idle-blocked";
    idleDnet.hasAdminRights = true;
    idleDnet.maxRam = 64;
    idleDnet.blockedRam = 16;
    idleDnet.updateRamUsed(16);
    AddToAllServers(idleDnet);

    // 2. Online DarknetServer with blockedRam = 16 + active worker (8 GB) + orphaned RunningScript (4 GB)
    const busyDnet = new DarknetServer();
    busyDnet.hostname = "dnet-busy-blocked";
    busyDnet.hasAdminRights = true;
    busyDnet.maxRam = 64;
    busyDnet.blockedRam = 16;
    busyDnet.updateRamUsed(16);
    AddToAllServers(busyDnet);
    const { ws: dnetWs } = launchWorker(busyDnet, "dnet-worker.js", 8, 1);
    const dnetOrphanPath = writeScript(busyDnet, "dnet-orphan.js");
    const dnetOrphanScript = busyDnet.scripts.get(dnetOrphanPath);
    if (!dnetOrphanScript) throw new Error("Expected dnet orphan script");
    busyDnet.runScript(new RunningScript(dnetOrphanScript, 4, []));
    busyDnet.updateRamUsed(28);
    expect(busyDnet.ramUsed).toBe(28);

    // 3. Frozen DarknetServer (maxRam = 0, blockedRam = 16, stale ramUsed = 12) must clamp to 0
    const frozenDnet = new DarknetServer();
    frozenDnet.hostname = "dnet-frozen-blocked";
    frozenDnet.hasAdminRights = true;
    frozenDnet.maxRam = 0;
    frozenDnet.blockedRam = 16;
    frozenDnet.ramUsed = 12;
    AddToAllServers(frozenDnet);

    // 4. HacknetServer with orphaned script consuming 8 GB -> must reset ramUsed to 0 and restore idle hashRate
    const hacknet = new HacknetServer({ hostname: "hacknet-server-0", adminRights: true });
    hacknet.maxRam = 16;
    hacknet.level = 10;
    hacknet.cores = 2;
    hacknet.updateRamUsed(0);
    const idleHashRate = hacknet.hashRate;
    expect(idleHashRate).toBeGreaterThan(0);
    AddToAllServers(hacknet);

    const hnOrphanPath = writeScript(hacknet, "hn-orphan.js");
    const hnOrphanScript = hacknet.scripts.get(hnOrphanPath);
    if (!hnOrphanScript) throw new Error("Expected hacknet orphan script");
    hacknet.runScript(new RunningScript(hnOrphanScript, 8, []));
    hacknet.updateRamUsed(8);
    expect(hacknet.ramUsed).toBe(8);
    expect(hacknet.hashRate).toBeLessThan(idleHashRate);

    act(() => {
      ReactDOM.render(withTheme(React.createElement(GameRoot)), host);
    });
    triggerGameRootKillAllScripts(host);
    await flushMicrotasks();

    expect(workerScripts.size).toBe(0);
    expect(dnetWs.stopFlag).toBe(true);
    expect(idleDnet.ramUsed).toBe(16);
    expect(busyDnet.runningScriptMap.size).toBe(0);
    expect(busyDnet.ramUsed).toBe(16);
    expect(frozenDnet.ramUsed).toBe(0);
    expect(hacknet.runningScriptMap.size).toBe(0);
    expect(hacknet.ramUsed).toBe(0);
    expect(hacknet.hashRate).toBeCloseTo(idleHashRate, 10);
  });

  test("C3-2a: Terminal killall cancels pending delayed ns.spawn timers on target server and terminates atExit fork-bombs", () => {
    jest.useFakeTimers();

    const home = GetServerOrThrow(SpecialServers.Home);
    const cloud = createPurchasedServer("cloud-term-keep", 64);
    const ghostPath = writeScript(home, "ghost-term.js");
    const keepPath = writeScript(cloud, "keep-term.js");

    const { ns: homeSpawner } = launchWorker(home, "spawner-home.js", 8, 1);
    expect(() => homeSpawner.spawn(ghostPath, { spawnDelay: 5000 })).toThrow(ScriptDeath);

    const { ns: cloudSpawner } = launchWorker(cloud, "spawner-cloud.js", 8, 1);
    expect(() => cloudSpawner.spawn(keepPath, { spawnDelay: 5000 })).toThrow(ScriptDeath);

    const forkCounter = { spawns: 0 };
    spawnAtExitForkBomb(home, forkCounter);

    terminalKillall([], home);

    expect(forkCounter.spawns).toBe(10);
    expect(home.runningScriptMap.size).toBe(0);
    expect(home.ramUsed).toBe(0);
    expect(workerScripts.size).toBe(0);

    jest.advanceTimersByTime(10_000);

    expect(home.isRunning(ghostPath)).toBe(false);
    expect(home.runningScriptMap.size).toBe(0);
    expect(home.ramUsed).toBe(0);

    // Pending spawn on unrelated server is preserved
    expect(cloud.isRunning(keepPath)).toBe(true);
    expect(workerScripts.size).toBe(1);
  });

  test("C3-2b: ns.killall cancels pending delayed ns.spawn timers, stops atExit fork-bombs, respects safetyGuard, and returns accurate boolean", () => {
    jest.useFakeTimers();

    const home = GetServerOrThrow(SpecialServers.Home);
    const cloudTarget = createPurchasedServer("cloud-ns-killall", 64);
    const cloudKeep = createPurchasedServer("cloud-ns-keep", 64);

    const ghostTargetPath = writeScript(cloudTarget, "ghost-target.js");
    const keepPath = writeScript(cloudKeep, "keep-other.js");
    const ghostSelfPrePath = writeScript(home, "ghost-self-pre.js");
    const ghostSelfAtExitPath = writeScript(home, "ghost-self-atexit.js");
    const ghostNoSafePath = writeScript(home, "ghost-nosafe.js");

    // 1. ns.killall(otherHost, true) kills fork-bomb & cancels target server pending spawn, preserving caller & other servers
    const { ws: callerWs, ns: callerNs } = launchWorker(home, "caller.js", 8, 1);
    const { ns: targetSpawner } = launchWorker(cloudTarget, "target-spawner.js", 8, 1);
    expect(() => targetSpawner.spawn(ghostTargetPath, { spawnDelay: 5000 })).toThrow(ScriptDeath);
    const { ns: keepSpawner } = launchWorker(cloudKeep, "keep-spawner.js", 8, 1);
    expect(() => keepSpawner.spawn(keepPath, { spawnDelay: 5000 })).toThrow(ScriptDeath);

    const targetBomb = { spawns: 0 };
    spawnAtExitForkBomb(cloudTarget, targetBomb);

    expect(callerNs.killall(cloudTarget.hostname, true)).toBe(true);
    expect(targetBomb.spawns).toBe(10);
    expect(cloudTarget.runningScriptMap.size).toBe(0);
    expect(cloudTarget.ramUsed).toBe(0);
    expect(callerWs.stopFlag).toBe(false);
    expect(callerNs.killall(cloudTarget.hostname, true)).toBe(false);

    // 2. ns.killall(selfHost, true) preserves caller, stops fork-bomb & cancels pre-existing and atExit delayed spawns on selfHost
    const { ns: preSelfSpawner } = launchWorker(home, "pre-self-spawner.js", 8, 1);
    expect(() => preSelfSpawner.spawn(ghostSelfPrePath, { spawnDelay: 5000 })).toThrow(ScriptDeath);

    const { ws: victimWs, ns: victimNs } = launchWorker(home, "victim-spawn-atexit.js", 8, 1);
    victimNs.atExit(() => {
      try {
        victimNs.spawn(ghostSelfAtExitPath, { spawnDelay: 5000 });
      } catch (e) {
        if (!(e instanceof ScriptDeath)) throw e;
      }
    }, "spawn-on-exit");

    const selfBomb = { spawns: 0 };
    spawnAtExitForkBomb(home, selfBomb);

    expect(callerNs.killall(SpecialServers.Home, true)).toBe(true);
    expect(selfBomb.spawns).toBe(10);
    expect(victimWs.stopFlag).toBe(true);
    expect(callerWs.stopFlag).toBe(false);
    expect(workerScripts.has(callerWs.pid)).toBe(true);
    expect(workerScripts.size).toBe(1);
    expect(home.ramUsed).toBe(8);
    // Second call with only caller running must return false
    expect(callerNs.killall(SpecialServers.Home, true)).toBe(false);

    // Verify killer log message preserved on killed worker
    expect(
      victimWs.scriptRef.logs.some(
        (line) =>
          typeof line === "string" &&
          line.includes(`Script killed by script ${callerWs.name} with PID ${callerWs.pid}`),
      ),
    ).toBe(true);

    jest.advanceTimersByTime(10_000);
    expect(cloudTarget.isRunning(ghostTargetPath)).toBe(false);
    expect(home.isRunning(ghostSelfPrePath)).toBe(false);
    expect(home.isRunning(ghostSelfAtExitPath)).toBe(false);
    expect(cloudKeep.isRunning(keepPath)).toBe(true);

    // 3. ns.killall(selfHost, false) kills caller itself AND cancels pending spawns on selfHost
    const { ns: noSafeSpawner } = launchWorker(home, "nosafe-spawner.js", 8, 1);
    expect(() => noSafeSpawner.spawn(ghostNoSafePath, { spawnDelay: 5000 })).toThrow(ScriptDeath);

    expect(callerNs.killall(SpecialServers.Home, false)).toBe(true);
    expect(callerWs.stopFlag).toBe(true);
    expect(home.runningScriptMap.size).toBe(0);
    expect(home.ramUsed).toBe(0);

    jest.advanceTimersByTime(10_000);
    expect(home.isRunning(ghostNoSafePath)).toBe(false);
    expect(home.runningScriptMap.size).toBe(0);

    // 4. Re-entrant ns.killall(selfHost, false) inside atExit must not spin 10 passes logging duplicates
    const { ws: reentrantWs, ns: reentrantNs } = launchWorker(home, "reentrant-atexit.js", 8, 1);
    reentrantNs.atExit(() => {
      reentrantNs.killall(SpecialServers.Home, false);
    }, "reentrant-killall");
    killWorkerScript(reentrantWs);
    expect(reentrantWs.stopFlag).toBe(true);
    expect(home.runningScriptMap.size).toBe(0);
    expect(home.ramUsed).toBe(0);
    const killLogLines = reentrantWs.scriptRef.logs.filter(
      (line) => typeof line === "string" && line.includes("Script killed by script"),
    );
    expect(killLogLines.length).toBeLessThanOrEqual(1);
  });

  test("C3-2c: ns.cloud.deleteServer cancels pending delayed ns.spawn timers so re-purchasing same hostname launches zero ghost scripts", () => {
    jest.useFakeTimers();

    Player.money = 1e12;
    const home = GetServerOrThrow(SpecialServers.Home);
    const { ns: homeNs } = launchWorker(home, "cloud-manager.js", 8, 1);

    const reuseName = homeNs.cloud.purchaseServer("cloud-reuse", 64);
    const keepName = homeNs.cloud.purchaseServer("cloud-keep", 64);
    expect(reuseName).toBe("cloud-reuse");
    expect(keepName).toBe("cloud-keep");

    const oldReuseServer = GetServerOrThrow(reuseName);
    const keepServer = GetServerOrThrow(keepName);
    const ghostPath = writeScript(oldReuseServer, "ghost-cloud.js");
    const keepPath = writeScript(keepServer, "keep-cloud.js");

    // Schedule delayed ns.spawn on both cloud servers (spawners exit immediately -> runningScriptMap.size === 0)
    const { ns: reuseSpawner } = launchWorker(oldReuseServer, "spawner.js", 8, 1);
    expect(() => reuseSpawner.spawn(ghostPath, { spawnDelay: 5000 })).toThrow(ScriptDeath);
    expect(oldReuseServer.runningScriptMap.size).toBe(0);

    const { ns: keepSpawner } = launchWorker(keepServer, "spawner.js", 8, 1);
    expect(() => keepSpawner.spawn(keepPath, { spawnDelay: 5000 })).toThrow(ScriptDeath);

    // Delete cloud-reuse and immediately re-purchase a fresh server with the exact same hostname
    expect(homeNs.cloud.deleteServer(reuseName)).toBe(true);
    expect(GetServer(reuseName)).toBeNull();

    const repurchasedName = homeNs.cloud.purchaseServer(reuseName, 64);
    expect(repurchasedName).toBe(reuseName);
    const newReuseServer = GetServerOrThrow(reuseName);
    writeScript(newReuseServer, "ghost-cloud.js");

    jest.advanceTimersByTime(10_000);

    // Re-purchased cloud-reuse MUST NOT launch the deleted server's ghost spawn; cloud-keep still spawns cleanly
    expect(newReuseServer.isRunning(ghostPath)).toBe(false);
    expect(newReuseServer.runningScriptMap.size).toBe(0);
    expect(newReuseServer.ramUsed).toBe(0);

    expect(keepServer.isRunning(keepPath)).toBe(true);
    expect(keepServer.ramUsed).toBeGreaterThan(0);
  });
});
