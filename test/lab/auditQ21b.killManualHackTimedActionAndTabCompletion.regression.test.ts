import type { ScriptArg } from "@nsdefs";
import { Player } from "@player";
import { generateNextPid } from "../../src/Netscript/Pid";
import { MAX_TIMEOUT_MS, cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { WorkerScript } from "../../src/Netscript/WorkerScript";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { NetscriptFunctions } from "../../src/NetscriptFunctions";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { root } from "../../src/Paths/Directory";
import { resolveScriptFilePath, type ScriptFilePath } from "../../src/Paths/ScriptFilePath";
import { LoadedModule, type ScriptURL } from "../../src/Script/LoadedModule";
import { RunningScript } from "../../src/Script/RunningScript";
import { AddToAllServers, GetServer } from "../../src/Server/AllServers";
import type { BaseServer } from "../../src/Server/BaseServer";
import { Server } from "../../src/Server/Server";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Terminal } from "../../src/Terminal";
import { Terminal as TerminalClass } from "../../src/Terminal/Terminal";
import { Cancellation } from "../../src/Terminal/TerminalAction";
import { kill as killCommand } from "../../src/Terminal/commands/kill";
import { getTabCompletionPossibilities } from "../../src/Terminal/getTabCompletionPossibilities";
import { Page, Router, setRouter, type IRouter } from "../../src/ui/Router";
import { scriptKey } from "../../src/utils/helpers/scriptKey";
import { fixDoImportIssue, getNS, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

const DO_NOT_FAKE_EXCEPT_DATE_AND_TIMEOUT = [
  "hrtime",
  "nextTick",
  "performance",
  "queueMicrotask",
  "requestAnimationFrame",
  "cancelAnimationFrame",
  "requestIdleCallback",
  "cancelIdleCallback",
  "setImmediate",
  "clearImmediate",
  "setInterval",
  "clearInterval",
] as const;

function registerTrackedWorker(server: BaseServer, scriptPath: ScriptFilePath, args: ScriptArg[] = []): WorkerScript {
  const script = server.scripts.get(scriptPath);
  if (!script) {
    throw new Error(`Script ${scriptPath} not found on ${server.hostname}`);
  }
  const rs = new RunningScript(script, 1.6, args);
  const pid = generateNextPid();
  rs.pid = pid;
  const ws = new WorkerScript(rs, pid, NetscriptFunctions);
  workerScripts.set(pid, ws);
  const key = scriptKey(rs.filename, rs.args);
  let byPid = server.runningScriptMap.get(key);
  if (!byPid) {
    byPid = new Map<number, RunningScript>();
    server.runningScriptMap.set(key, byPid);
  }
  byPid.set(pid, rs);
  server.updateRamUsed(server.ramUsed + rs.ramUsage * rs.threads);
  return ws;
}

describe("Wave Q21-B: Snapshot Kill/ScriptKill, manualHack BitVerse Routing, Safe timedAction & Script Tab Completion", () => {
  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    prestigeWorkerScripts();
    cancelAllPendingSpawns();
    setupBasicTestingEnvironment();
    Terminal.clear();
  });

  afterEach(() => {
    prestigeWorkerScripts();
    cancelAllPendingSpawns();
    jest.clearAllTimers();
    jest.useRealTimers();
    Player.currentServer = SpecialServers.Home;
    Terminal.clear();
    jest.restoreAllMocks();
  });

  test("Q21-B1: ns.kill, ns.scriptKill, and Terminal kill snapshot PIDs so replacement scripts spawned in atExit survive", () => {
    const home = Player.getHomeComputer();
    home.maxRam = 1024;
    const workerPath = resolveScriptFilePath("worker.js");
    if (!workerPath) {
      throw new Error("Failed to resolve worker.js path");
    }
    home.writeToScriptFile(workerPath, "export async function main() {}");
    const ns = getNS(SpecialServers.Home);

    // 1. ns.kill(filename, host, ...args) must not kill replacement spawned by atExit
    const w1 = registerTrackedWorker(home, workerPath, ["argA"]);
    const killReplacements: WorkerScript[] = [];
    w1.vars?.atExit(() => {
      killReplacements.push(registerTrackedWorker(home, workerPath, ["argA"]));
    }, "respawn");
    expect(ns.kill("worker.js", SpecialServers.Home, "argA")).toBe(true);
    expect(workerScripts.has(w1.pid)).toBe(false);
    expect(killReplacements).toHaveLength(1);
    expect(workerScripts.has(killReplacements[0].pid)).toBe(true);

    // Clean up before next subcase
    prestigeWorkerScripts();

    // 2. ns.scriptKill(filename, host) must not kill same-args or different-args replacements spawned by atExit
    const w2 = registerTrackedWorker(home, workerPath, ["argA"]);
    const scriptKillReplacements: WorkerScript[] = [];
    w2.vars?.atExit(() => {
      scriptKillReplacements.push(registerTrackedWorker(home, workerPath, ["argA"]));
      scriptKillReplacements.push(registerTrackedWorker(home, workerPath, ["argB"]));
    }, "respawn");
    expect(ns.scriptKill("worker.js", SpecialServers.Home)).toBe(true);
    expect(workerScripts.has(w2.pid)).toBe(false);
    expect(scriptKillReplacements).toHaveLength(2);
    expect(workerScripts.has(scriptKillReplacements[0].pid)).toBe(true);
    expect(workerScripts.has(scriptKillReplacements[1].pid)).toBe(true);

    // Clean up before next subcase
    prestigeWorkerScripts();

    // 3. Terminal `kill worker.js argA` must not kill replacement spawned by atExit
    const w3 = registerTrackedWorker(home, workerPath, ["argA"]);
    const termReplacements: WorkerScript[] = [];
    w3.vars?.atExit(() => {
      termReplacements.push(registerTrackedWorker(home, workerPath, ["argA"]));
    }, "respawn");
    killCommand(["worker.js", "argA"], home);
    expect(workerScripts.has(w3.pid)).toBe(false);
    expect(termReplacements).toHaveLength(1);
    expect(workerScripts.has(termReplacements[0].pid)).toBe(true);
  });

  test("Q21-B2: ns.singularity.manualHack routes to Page.BitVerse on w0r1d_d43m0n while non-manual ns.hack does not", async () => {
    jest.useFakeTimers({ doNotFake: [...DO_NOT_FAKE_EXCEPT_DATE_AND_TIMEOUT] });
    Player.sourceFiles.set(4, 3);
    Player.skills.hacking = 10_000;

    const existingWd = GetServer(SpecialServers.WorldDaemon);
    let wd: Server;
    if (existingWd instanceof Server) {
      wd = existingWd;
    } else {
      wd = new Server({
        hostname: SpecialServers.WorldDaemon,
        adminRights: true,
        requiredHackingSkill: 1,
        hackDifficulty: 1,
      });
      AddToAllServers(wd);
    }
    if (!wd.serversOnNetwork.includes(SpecialServers.Home)) {
      wd.serversOnNetwork.push(SpecialServers.Home);
    }
    const home = Player.getHomeComputer();
    if (!home.serversOnNetwork.includes(SpecialServers.WorldDaemon)) {
      home.serversOnNetwork.push(SpecialServers.WorldDaemon);
    }
    wd.hasAdminRights = true;
    wd.requiredHackingSkill = 1;
    wd.hackDifficulty = 1;
    wd.backdoorInstalled = false;
    Player.currentServer = SpecialServers.WorldDaemon;

    const prevRouter = Router;
    const toPageSpy = jest.fn();
    const mockRouter: IRouter = {
      page: () => Page.Terminal,
      allowRouting: jest.fn(),
      hidingMessages: () => true,
      toPage: toPageSpy as unknown as IRouter["toPage"],
      back: jest.fn(),
    };
    setRouter(mockRouter);

    try {
      jest.spyOn(Math, "random").mockReturnValue(0);
      const ns = getNS(SpecialServers.Home);

      // Non-manual ns.hack on w0r1d_d43m0n must NOT backdoor or route to BitVerse
      const nonManualPromise = ns.hack(SpecialServers.WorldDaemon);
      jest.runAllTimers();
      await nonManualPromise;
      expect(wd.backdoorInstalled).toBe(false);
      expect(toPageSpy).toHaveBeenCalledTimes(0);

      // Manual ns.singularity.manualHack on w0r1d_d43m0n MUST backdoor and route to BitVerse
      const manualPromise = ns.singularity.manualHack();
      jest.runAllTimers();
      await manualPromise;
      expect(wd.backdoorInstalled).toBe(true);
      expect(toPageSpy).toHaveBeenCalledWith(Page.BitVerse, { flume: false, quick: false });
    } finally {
      setRouter(prevRouter);
    }
  });

  test("Q21-B3: Terminal.timedAction avoids 32-bit timeout overflow via scheduleSafeTimeout while preserving non-finite clamping", async () => {
    jest.useFakeTimers();
    const term = new TerminalClass();
    term.outputHistory.length = 0;

    // 1. Duration > 2^31 - 1 ms (2,500,000s = 2,500,000,000ms) must NOT wrap/fire instantaneously in 1ms
    const onDoneLong = jest.fn();
    const longAction = term.timedAction(2_500_000, "long-hack", onDoneLong);

    jest.advanceTimersByTime(1000);
    await Promise.resolve();
    expect(onDoneLong).toHaveBeenCalledTimes(0);

    // Finish chunk 1 (MAX_TIMEOUT_MS): still waiting on chunk 2 (352,516,353ms)
    jest.advanceTimersByTime(MAX_TIMEOUT_MS - 1000);
    await Promise.resolve();
    expect(onDoneLong).toHaveBeenCalledTimes(0);

    // Finish chunk 2: resolves and fires onDone once
    jest.advanceTimersByTime(2_500_000_000 - MAX_TIMEOUT_MS);
    await expect(longAction.finished).resolves.toBeUndefined();
    expect(onDoneLong).toHaveBeenCalledTimes(1);

    // 2. Cancelling a > 32-bit timedAction clears the pending timer and never fires onDone
    const onDoneCancel = jest.fn();
    const cancelAction = term.timedAction(2_500_000, "cancel-hack", onDoneCancel);
    expect(jest.getTimerCount()).toBe(1);
    cancelAction.cancel();
    expect(jest.getTimerCount()).toBe(0);
    await expect(cancelAction.finished).rejects.toThrow(Cancellation);
    jest.advanceTimersByTime(3_000_000_000);
    expect(onDoneCancel).toHaveBeenCalledTimes(0);

    // 3. terminalWaveA contract: +Infinity still clamps to 0ms and resolves cleanly
    const onDoneInf = jest.fn();
    const infAction = term.timedAction(Number.POSITIVE_INFINITY, "inf-hack", onDoneInf);
    expect(jest.getTimerCount()).toBe(1);
    jest.advanceTimersByTime(0);
    await expect(infAction.finished).resolves.toBeUndefined();
    expect(onDoneInf).toHaveBeenCalledTimes(1);
  });

  test("Q21-B4: getTabCompletionPossibilities completes script arguments for tail, kill, check, run, and direct shorthand", async () => {
    const home = Player.getHomeComputer();
    const scriptPath = resolveScriptFilePath("myscript.js");
    if (!scriptPath) {
      throw new Error("Failed to resolve myscript.js path");
    }
    home.writeToScriptFile(scriptPath, "export async function main() {}");
    const script = home.scripts.get(scriptPath);
    if (!script) {
      throw new Error("Expected myscript.js on home");
    }
    const autocomplete = jest.fn(() => ["alpha", "beta"]);
    script.mod = new LoadedModule("" as ScriptURL, Promise.resolve({ autocomplete }));

    for (const cmd of ["tail", "kill", "check", "run"]) {
      const options = await getTabCompletionPossibilities(`${cmd} myscript.js `, root);
      expect(options).toEqual(["alpha", "beta"]);
    }

    // Direct shorthand without "run" prefix continues to work
    const shorthandOptions = await getTabCompletionPossibilities("myscript.js ", root);
    expect(shorthandOptions).toEqual(["alpha", "beta"]);
  });
});
