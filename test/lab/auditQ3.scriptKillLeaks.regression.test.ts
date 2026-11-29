import { AugmentationName } from "@enums";
import { Player } from "@player";
import { applyAugmentation, installAugmentations } from "../../src/Augmentation/AugmentationHelpers";
import { staneksGift } from "../../src/CotMG/Helper";
import { killAllScripts, killServerScripts, killWorkerScript } from "../../src/Netscript/killWorkerScript";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { ScriptDeath } from "../../src/Netscript/ScriptDeath";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { config } from "../../src/NetscriptJSEvaluator";
import * as NetscriptWorker from "../../src/NetscriptWorker";
import { calculateCurrentShareBonus, ShareBonusTime } from "../../src/NetworkShare/Share";
import type { ScriptFilePath } from "../../src/Paths/ScriptFilePath";
import * as SaveObject from "../../src/SaveObject";
import type { ScriptModule } from "../../src/Script/LoadedModule";
import { GetServer, GetServerOrThrow } from "../../src/Server/AllServers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { isPositiveInteger, type SaveData } from "../../src/types";
import {
  fixDoImportIssue,
  getWorkerScriptAndNS,
  initGameEnvironment,
  setupBasicTestingEnvironment,
} from "../jest/Utilities";

fixDoImportIssue();

type SettlementOutcome =
  | { settled: true; status: "resolved"; value: unknown }
  | { settled: true; status: "rejected"; reason: unknown }
  | { settled: false };

async function observeSettlement(promise: Promise<unknown>): Promise<SettlementOutcome> {
  let state: SettlementOutcome = { settled: false };
  promise.then(
    (value) => {
      state = { settled: true, status: "resolved", value };
    },
    (reason: unknown) => {
      state = { settled: true, status: "rejected", reason };
    },
  );
  for (let i = 0; i < 6; i++) {
    await Promise.resolve();
  }
  return state;
}

function createDeferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
} {
  let resolveFn: ((value: T) => void) | undefined;
  let rejectFn: ((reason?: unknown) => void) | undefined;
  const promise = new Promise<T>((resolve, reject) => {
    resolveFn = resolve;
    rejectFn = reject;
  });
  if (!resolveFn || !rejectFn) {
    throw new Error("Deferred executor did not run synchronously");
  }
  return { promise, resolve: resolveFn, reject: rejectFn };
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

function createRegisteredWorker(hostname: string = SpecialServers.Home, threads = 1) {
  if (!isPositiveInteger(threads)) {
    throw new Error(`Expected positive integer threads, got ${threads}`);
  }
  const { ws, ns } = getWorkerScriptAndNS(hostname);
  ws.scriptRef.threads = threads;
  GetServer(hostname)?.runScript(ws.scriptRef);
  workerScripts.set(ws.pid, ws);
  return { ws, ns };
}

function writeResetCallbackScript(filename: string): ScriptFilePath {
  const path = filename as ScriptFilePath;
  const home = Player.getHomeComputer();
  home.maxRam = 1024;
  home.writeToScriptFile(path, "export async function main() {}");
  return path;
}

describe("Audit Wave Q3 — Script Force-Kill Leaks (dynamicImport, Singularity save/export & reset timers, share/asleep/netscriptDelay, Stanek bonus charging)", () => {
  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    setupBasicTestingEnvironment();
    NetscriptWorker.prestigeWorkerScripts();
    workerScripts.clear();
    cancelAllPendingSpawns();
    staneksGift.clear();
    staneksGift.isBonusCharging = false;
    staneksGift.storedCycles = 0;
  });

  afterEach(async () => {
    NetscriptWorker.prestigeWorkerScripts();
    workerScripts.clear();
    cancelAllPendingSpawns();
    staneksGift.clear();
    staneksGift.isBonusCharging = false;
    staneksGift.storedCycles = 0;
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
    await Promise.resolve();
    await Promise.resolve();
  });

  describe("Bug 1 — ns.dynamicImport(), ns.singularity.getSaveData(), and ns.singularity.exportGame() force-kill cancellation", () => {
    test("killing a worker awaiting ns.dynamicImport() rejects immediately with ScriptDeath, skips post-await work, and isolates surviving waiters", async () => {
      const home = Player.getHomeComputer();
      const targetPath = "dynamic-target-q3.js" as ScriptFilePath;
      home.writeToScriptFile(targetPath, "export const answer = 42;");

      const deferred = createDeferred<ScriptModule>();
      jest.spyOn(config, "doImport").mockImplementation(() => deferred.promise);

      const { ws: wsA, ns: nsA } = createRegisteredWorker(SpecialServers.Home);
      const { ws: wsB, ns: nsB } = createRegisteredWorker(SpecialServers.Home);

      let postAwaitRanA = false;
      const pA = nsA.dynamicImport(targetPath).then((mod: unknown) => {
        postAwaitRanA = true;
        return mod;
      });
      const pB = nsB.dynamicImport(targetPath);

      killWorkerScript(wsA);
      const outcomeA = await observeSettlement(pA);
      expect(outcomeA.settled).toBe(true);
      if (outcomeA.settled && outcomeA.status === "rejected") {
        expect(outcomeA.reason).toBeInstanceOf(ScriptDeath);
      } else {
        throw new Error(`dynamicImport: expected ScriptDeath rejection, got ${JSON.stringify(outcomeA)}`);
      }
      expect(wsA.activeTimers?.size ?? 0).toBe(0);
      expect(postAwaitRanA).toBe(false);

      // Surviving worker B remains pending until compilation resolves
      expect((await observeSettlement(pB)).settled).toBe(false);

      const loadedModule: ScriptModule = {
        main: () => Promise.resolve(),
      };
      deferred.resolve(loadedModule);

      const outcomeB = await observeSettlement(pB);
      expect(outcomeB).toStrictEqual({ settled: true, status: "resolved", value: loadedModule });
      expect(wsB.activeTimers?.size ?? 0).toBe(0);
      expect(postAwaitRanA).toBe(false);

      killWorkerScript(wsB);
    });

    test("killing a worker awaiting ns.singularity.getSaveData() rejects immediately with ScriptDeath and isolates surviving waiters", async () => {
      const deferred = createDeferred<SaveData>();
      const getSaveDataSpy = jest.spyOn(SaveObject, "getSaveData").mockImplementation(() => deferred.promise);

      const { ws: wsA, ns: nsA } = createRegisteredWorker(SpecialServers.Home);
      const { ws: wsB, ns: nsB } = createRegisteredWorker(SpecialServers.Home);

      let postAwaitRanA = false;
      const pA = nsA.singularity.getSaveData().then((bytes) => {
        postAwaitRanA = true;
        return bytes;
      });
      const pB = nsB.singularity.getSaveData();

      killWorkerScript(wsA);
      const outcomeA = await observeSettlement(pA);
      expect(outcomeA.settled).toBe(true);
      if (outcomeA.settled && outcomeA.status === "rejected") {
        expect(outcomeA.reason).toBeInstanceOf(ScriptDeath);
      } else {
        throw new Error(`getSaveData: expected ScriptDeath rejection, got ${JSON.stringify(outcomeA)}`);
      }
      expect(wsA.activeTimers?.size ?? 0).toBe(0);
      expect(postAwaitRanA).toBe(false);

      // Surviving worker B stays pending until SaveObject.getSaveData resolves
      expect((await observeSettlement(pB)).settled).toBe(false);

      deferred.resolve("YWJj");
      const outcomeB = await observeSettlement(pB);
      expect(outcomeB).toStrictEqual({
        settled: true,
        status: "resolved",
        value: new TextEncoder().encode("YWJj"),
      });
      expect(wsB.activeTimers?.size ?? 0).toBe(0);
      expect(postAwaitRanA).toBe(false);
      expect(getSaveDataSpy).toHaveBeenCalledTimes(2);

      killWorkerScript(wsB);
    });

    test("killing a worker awaiting ns.singularity.exportGame() rejects immediately with ScriptDeath and isolates surviving waiters", async () => {
      const deferred = createVoidDeferred();
      const exportGameSpy = jest.spyOn(SaveObject, "exportGame").mockImplementation(() => deferred.promise);

      const { ws: wsA, ns: nsA } = createRegisteredWorker(SpecialServers.Home);
      const { ws: wsB, ns: nsB } = createRegisteredWorker(SpecialServers.Home);

      let postAwaitRanA = false;
      const pA = nsA.singularity.exportGame().then(() => {
        postAwaitRanA = true;
      });
      const pB = nsB.singularity.exportGame();

      killWorkerScript(wsA);
      const outcomeA = await observeSettlement(pA);
      expect(outcomeA.settled).toBe(true);
      if (outcomeA.settled && outcomeA.status === "rejected") {
        expect(outcomeA.reason).toBeInstanceOf(ScriptDeath);
      } else {
        throw new Error(`exportGame: expected ScriptDeath rejection, got ${JSON.stringify(outcomeA)}`);
      }
      expect(wsA.activeTimers?.size ?? 0).toBe(0);
      expect(postAwaitRanA).toBe(false);

      expect((await observeSettlement(pB)).settled).toBe(false);

      deferred.resolve();
      const outcomeB = await observeSettlement(pB);
      expect(outcomeB).toStrictEqual({ settled: true, status: "resolved", value: undefined });
      expect(wsB.activeTimers?.size ?? 0).toBe(0);
      expect(postAwaitRanA).toBe(false);
      expect(exportGameSpy).toHaveBeenCalledTimes(2);

      killWorkerScript(wsB);
    });

    test("calling dynamicImport, getSaveData, or exportGame inside ns.atExit rejects cleanly with ScriptDeath without leaking timers", async () => {
      const home = Player.getHomeComputer();
      const targetPath = "dynamic-exit-q3.js" as ScriptFilePath;
      home.writeToScriptFile(targetPath, "export const v = 1;");

      const doImportSpy = jest
        .spyOn(config, "doImport")
        .mockImplementation(() => createDeferred<ScriptModule>().promise);
      const getSaveDataSpy = jest
        .spyOn(SaveObject, "getSaveData")
        .mockImplementation(() => createDeferred<SaveData>().promise);
      const exportGameSpy = jest.spyOn(SaveObject, "exportGame").mockImplementation(() => createVoidDeferred().promise);

      const { ws, ns } = createRegisteredWorker(SpecialServers.Home);
      let importPromise: Promise<unknown> | null = null;
      let savePromise: Promise<unknown> | null = null;
      let exportPromise: Promise<unknown> | null = null;
      let timersInsideAtExit = -1;

      ns.atExit(() => {
        importPromise = ns.dynamicImport(targetPath);
        importPromise.catch(() => undefined);
        savePromise = ns.singularity.getSaveData();
        savePromise.catch(() => undefined);
        exportPromise = ns.singularity.exportGame();
        exportPromise.catch(() => undefined);
        timersInsideAtExit = ws.activeTimers?.size ?? 0;
      });

      killWorkerScript(ws);
      expect(timersInsideAtExit).toBe(0);
      expect(ws.activeTimers?.size ?? 0).toBe(0);
      expect(doImportSpy).not.toHaveBeenCalled();
      expect(getSaveDataSpy).not.toHaveBeenCalled();
      expect(exportGameSpy).not.toHaveBeenCalled();

      if (!importPromise || !savePromise || !exportPromise) {
        throw new Error("Expected atExit to invoke all three async APIs");
      }
      for (const [label, promise] of [
        ["dynamicImport", importPromise],
        ["getSaveData", savePromise],
        ["exportGame", exportPromise],
      ] as const) {
        const outcome = await observeSettlement(promise);
        expect(outcome.settled).toBe(true);
        if (outcome.settled && outcome.status === "rejected") {
          expect(outcome.reason).toBeInstanceOf(ScriptDeath);
        } else {
          throw new Error(`${label} in atExit: expected ScriptDeath, got ${JSON.stringify(outcome)}`);
        }
      }
    });
  });

  describe("Bug 2 — Pending runAfterReset(cbScript) timers in Singularity resets are tracked and cancellable", () => {
    test("softReset, installAugmentations, b1tflum3, and destroyW0r1dD43m0n register pending cbScript timers cancelled by killAllScripts()", () => {
      jest.useFakeTimers();

      const cases: Array<{
        name: string;
        trigger: (cbScript: ScriptFilePath) => void;
      }> = [
        {
          name: "softReset",
          trigger: (cbScript) => {
            const { ns } = createRegisteredWorker(SpecialServers.Home);
            ns.singularity.softReset(cbScript);
          },
        },
        {
          name: "installAugmentations",
          trigger: (cbScript) => {
            Player.queueAugmentation(AugmentationName.Targeting1);
            const { ns } = createRegisteredWorker(SpecialServers.Home);
            ns.singularity.installAugmentations(cbScript);
          },
        },
        {
          name: "b1tflum3",
          trigger: (cbScript) => {
            const { ns } = createRegisteredWorker(SpecialServers.Home);
            ns.singularity.b1tflum3(1, cbScript);
          },
        },
        {
          name: "destroyW0r1dD43m0n",
          trigger: (cbScript) => {
            Player.queueAugmentation(AugmentationName.TheRedPill);
            installAugmentations();
            Player.gainHackingExp(1e100);
            GetServerOrThrow(SpecialServers.WorldDaemon).hasAdminRights = true;
            const { ns } = createRegisteredWorker(SpecialServers.Home);
            ns.singularity.destroyW0r1dD43m0n(1, cbScript);
          },
        },
      ];

      for (const resetCase of cases) {
        setupBasicTestingEnvironment();
        const cbScript = writeResetCallbackScript(`cb-${resetCase.name}.js`);
        const startSpy = jest.spyOn(NetscriptWorker, "startWorkerScript").mockReturnValue(1);

        // 1. Trigger reset and cancel within 500ms via killAllScripts() -> ghost script MUST NOT launch
        resetCase.trigger(cbScript);
        jest.advanceTimersByTime(100);
        killAllScripts();
        jest.advanceTimersByTime(1000);
        expect(startSpy).not.toHaveBeenCalled();

        // 2. Normal uncancelled reset still launches cbScript after 500ms
        setupBasicTestingEnvironment();
        const cbScriptNormal = writeResetCallbackScript(`cb-normal-${resetCase.name}.js`);
        startSpy.mockClear();
        resetCase.trigger(cbScriptNormal);
        jest.advanceTimersByTime(499);
        expect(startSpy).not.toHaveBeenCalled();
        jest.advanceTimersByTime(1);
        expect(startSpy).toHaveBeenCalledTimes(1);
        expect(startSpy.mock.calls[0]?.[0].filename).toBe(cbScriptNormal);

        startSpy.mockRestore();
      }
    });

    test("chained reset, killServerScripts(home), and cancelAllPendingSpawns() cancel pending runAfterReset timers", () => {
      jest.useFakeTimers();
      const startSpy = jest.spyOn(NetscriptWorker, "startWorkerScript").mockReturnValue(1);

      // 1. Chained softReset within 500ms cancels the first cbScript so only the second launches
      const firstCb = writeResetCallbackScript("first-cb.js");
      const secondCb = writeResetCallbackScript("second-cb.js");
      createRegisteredWorker(SpecialServers.Home).ns.singularity.softReset(firstCb);
      jest.advanceTimersByTime(100);
      createRegisteredWorker(SpecialServers.Home).ns.singularity.softReset(secondCb);
      jest.advanceTimersByTime(500);
      expect(startSpy).toHaveBeenCalledTimes(1);
      expect(startSpy.mock.calls[0]?.[0].filename).toBe(secondCb);

      // 2. killServerScripts(home) cancels pending home cbScript
      startSpy.mockClear();
      const serverKillCb = writeResetCallbackScript("server-kill-cb.js");
      createRegisteredWorker(SpecialServers.Home).ns.singularity.softReset(serverKillCb);
      killServerScripts(Player.getHomeComputer(), "Script killed.");
      jest.advanceTimersByTime(1000);
      expect(startSpy).not.toHaveBeenCalled();

      // 3. cancelAllPendingSpawns() (invoked by loadGame) cancels pending cbScript
      startSpy.mockClear();
      const loadGameCb = writeResetCallbackScript("load-game-cb.js");
      createRegisteredWorker(SpecialServers.Home).ns.singularity.softReset(loadGameCb);
      cancelAllPendingSpawns();
      jest.advanceTimersByTime(1000);
      expect(startSpy).not.toHaveBeenCalled();
    });
  });

  describe("Bug 3 — ns.share() synchronous release on kill & ws.exiting guards in netscriptDelay / ns.asleep / ns.share", () => {
    test("killing a worker mid-ns.share() releases shareThreads synchronously without double-decrementing or affecting surviving workers", async () => {
      jest.useFakeTimers();

      expect(calculateCurrentShareBonus()).toBe(1);

      const { ws: wsA, ns: nsA } = createRegisteredWorker(SpecialServers.Home, 10);
      const { ws: wsB, ns: nsB } = createRegisteredWorker(SpecialServers.Home, 10);

      let powerObservedInAtExit = -1;
      nsA.atExit(() => {
        powerObservedInAtExit = nsA.getSharePower();
      });

      const pA = nsA.share();
      pA.catch(() => undefined);
      const singleWorkerPower = calculateCurrentShareBonus();
      expect(singleWorkerPower).toBeGreaterThan(1);

      const pB = nsB.share();
      pB.catch(() => undefined);
      const twoWorkerPower = calculateCurrentShareBonus();
      expect(twoWorkerPower).toBeGreaterThan(singleWorkerPower);

      // Kill Worker A and inspect synchronously BEFORE awaiting any microtasks
      killWorkerScript(wsA);
      expect(powerObservedInAtExit).toBeCloseTo(singleWorkerPower, 10);
      expect(calculateCurrentShareBonus()).toBeCloseTo(singleWorkerPower, 10);
      expect(wsA.activeTimers?.size ?? 0).toBe(0);

      // Draining microtasks (including .finally) must NOT double-release or corrupt Worker B's share power
      const outcomeA = await observeSettlement(pA);
      expect(outcomeA.settled).toBe(true);
      if (outcomeA.settled && outcomeA.status === "rejected") {
        expect(outcomeA.reason).toBeInstanceOf(ScriptDeath);
      } else {
        throw new Error(`ns.share: expected ScriptDeath, got ${JSON.stringify(outcomeA)}`);
      }
      expect(calculateCurrentShareBonus()).toBeCloseTo(singleWorkerPower, 10);

      // Worker B completes normally after ShareBonusTime and cleans up both shareThreads and activeTimers
      jest.advanceTimersByTime(ShareBonusTime);
      const outcomeB = await observeSettlement(pB);
      expect(outcomeB).toStrictEqual({ settled: true, status: "resolved", value: undefined });
      expect(wsB.activeTimers?.size ?? 0).toBe(0);
      expect(calculateCurrentShareBonus()).toBe(1);

      killWorkerScript(wsB);
    });

    test.each([
      {
        name: "ns.sleep",
        invoke: (ns: ReturnType<typeof getWorkerScriptAndNS>["ns"]) => ns.sleep(5000),
      },
      {
        name: "ns.asleep",
        invoke: (ns: ReturnType<typeof getWorkerScriptAndNS>["ns"]) => ns.asleep(5000),
      },
      {
        name: "ns.share",
        invoke: (ns: ReturnType<typeof getWorkerScriptAndNS>["ns"]) => ns.share(),
      },
    ])(
      "calling $name inside ns.atExit rejects cleanly with ScriptDeath, schedules 0 timers, leaves runningFn empty, and allows subsequent atExit callbacks without CONCURRENCY error",
      async ({ name, invoke }) => {
        jest.useFakeTimers();

        const { ws, ns } = createRegisteredWorker(SpecialServers.Home, 10);
        let returnedPromise: Promise<unknown> | null = null;
        let runningFnDuringExit = "UNSET";
        let delayDuringExit: number | null = -1;
        let delayCancelDuringExit: (() => void) | null = () => undefined;
        let activeTimerCountDuringExit = -1;
        let jestTimerCountDuringExit = -1;
        let sharePowerDuringExit = -1;
        let secondCallbackRan = false;
        let secondCallbackHostname = "";
        let secondCallbackError: unknown = null;

        ns.atExit(() => {
          returnedPromise = invoke(ns);
          returnedPromise.catch(() => undefined);
          runningFnDuringExit = ws.runningFn;
          delayDuringExit = ws.delay;
          delayCancelDuringExit = ws.delayCancel;
          activeTimerCountDuringExit = ws.activeTimers?.size ?? 0;
          jestTimerCountDuringExit = jest.getTimerCount();
          sharePowerDuringExit = calculateCurrentShareBonus();
        }, "first");

        ns.atExit(() => {
          try {
            secondCallbackHostname = ns.getHostname();
            ns.print("second-atExit-ok");
            secondCallbackRan = true;
          } catch (err: unknown) {
            secondCallbackError = err;
          }
        }, "second");

        killWorkerScript(ws);

        expect(runningFnDuringExit).toBe("");
        expect(delayDuringExit).toBeNull();
        expect(delayCancelDuringExit).toBeNull();
        expect(activeTimerCountDuringExit).toBe(0);
        expect(jestTimerCountDuringExit).toBe(0);
        expect(sharePowerDuringExit).toBe(1);

        expect(secondCallbackError).toBeNull();
        expect(secondCallbackRan).toBe(true);
        expect(secondCallbackHostname).toBe(SpecialServers.Home);

        const logText = ws.scriptRef.logs.map((entry) => String(entry)).join("\n");
        expect(logText).toContain("second-atExit-ok");
        expect(logText).not.toContain("CONCURRENCY");

        if (!returnedPromise) {
          throw new Error(`${name}: expected atExit to capture returned promise`);
        }
        const outcome = await observeSettlement(returnedPromise);
        expect(outcome.settled).toBe(true);
        if (outcome.settled && outcome.status === "rejected") {
          expect(outcome.reason).toBeInstanceOf(ScriptDeath);
        } else {
          throw new Error(`${name} in atExit: expected ScriptDeath, got ${JSON.stringify(outcome)}`);
        }

        expect(jest.getTimerCount()).toBe(0);
        expect(ws.runningFn).toBe("");
        expect(calculateCurrentShareBonus()).toBe(1);
      },
    );
  });

  describe("Bug 4 — ns.stanek.chargeFragment() does not leak isBonusCharging or drain 5x bonus cycles on force-kill", () => {
    function setupStanekWithFragment() {
      applyAugmentation({ name: AugmentationName.StaneksGift1, level: 1 });
      staneksGift.clear();
      const { ws, ns } = createRegisteredWorker(SpecialServers.Home, 4);
      expect(ns.stanek.placeFragment(0, 0, 0, 0)).toBe(true);
      killWorkerScript(ws);
    }

    test("force-killing a script before chargeFragment completes does not set isBonusCharging or drain 5x storedCycles", async () => {
      jest.useFakeTimers();
      setupStanekWithFragment();

      staneksGift.storedCycles = 100;
      staneksGift.isBonusCharging = false;

      const { ws, ns } = createRegisteredWorker(SpecialServers.Home, 4);
      const chargePromise = ns.stanek.chargeFragment(0, 0);
      chargePromise.catch(() => undefined);

      // Must NOT set isBonusCharging prematurely before the charge completes
      expect(staneksGift.isBonusCharging).toBe(false);

      // Even if a game tick runs while chargeFragment is in-flight before kill, 0 bonus cycles are drained
      jest.advanceTimersByTime(50);
      staneksGift.process(1);
      expect(staneksGift.storedCycles).toBe(100);

      killWorkerScript(ws);
      const outcome = await observeSettlement(chargePromise);
      expect(outcome.settled).toBe(true);
      if (outcome.settled && outcome.status === "rejected") {
        expect(outcome.reason).toBeInstanceOf(ScriptDeath);
      } else {
        throw new Error(`chargeFragment: expected ScriptDeath, got ${JSON.stringify(outcome)}`);
      }

      expect(staneksGift.isBonusCharging).toBe(false);
      staneksGift.process(1);
      expect(staneksGift.storedCycles).toBe(100);

      const frag = staneksGift.findFragment(0, 0);
      expect(frag?.numCharge).toBe(0);
    });

    test("completing bonus charges (including concurrent charges where another worker is force-killed) still set isBonusCharging and consume 5 cycles", async () => {
      jest.useFakeTimers();
      setupStanekWithFragment();

      staneksGift.storedCycles = 100;
      staneksGift.isBonusCharging = false;

      const { ws: wsKilled, ns: nsKilled } = createRegisteredWorker(SpecialServers.Home, 4);
      const { ws: wsSurvivor, ns: nsSurvivor } = createRegisteredWorker(SpecialServers.Home, 4);

      const pKilled = nsKilled.stanek.chargeFragment(0, 0);
      pKilled.catch(() => undefined);
      const pSurvivor = nsSurvivor.stanek.chargeFragment(0, 0);
      pSurvivor.catch(() => undefined);

      // Kill wsKilled mid-charge; wsSurvivor completes at 200ms
      jest.advanceTimersByTime(50);
      killWorkerScript(wsKilled);
      const killedOutcome = await observeSettlement(pKilled);
      expect(killedOutcome.settled).toBe(true);
      if (killedOutcome.settled && killedOutcome.status === "rejected") {
        expect(killedOutcome.reason).toBeInstanceOf(ScriptDeath);
      } else {
        throw new Error(`wsKilled chargeFragment: expected ScriptDeath, got ${JSON.stringify(killedOutcome)}`);
      }
      expect(staneksGift.isBonusCharging).toBe(false);

      jest.advanceTimersByTime(150);
      const survivorOutcome = await observeSettlement(pSurvivor);
      expect(survivorOutcome).toStrictEqual({ settled: true, status: "resolved", value: undefined });
      expect(staneksGift.isBonusCharging).toBe(true);

      const frag = staneksGift.findFragment(0, 0);
      expect(frag?.numCharge).toBeGreaterThan(0);

      // Killing a third worker that started AFTER survivor completed must NOT wipe survivor's pending isBonusCharging
      const { ws: wsLateKilled, ns: nsLateKilled } = createRegisteredWorker(SpecialServers.Home, 4);
      const pLateKilled = nsLateKilled.stanek.chargeFragment(0, 0);
      pLateKilled.catch(() => undefined);
      killWorkerScript(wsLateKilled);
      const lateOutcome = await observeSettlement(pLateKilled);
      expect(lateOutcome.settled).toBe(true);
      if (lateOutcome.settled && lateOutcome.status === "rejected") {
        expect(lateOutcome.reason).toBeInstanceOf(ScriptDeath);
      } else {
        throw new Error(`wsLateKilled chargeFragment: expected ScriptDeath, got ${JSON.stringify(lateOutcome)}`);
      }
      expect(staneksGift.isBonusCharging).toBe(true);

      // Next process tick consumes 5 bonus cycles (100 + 1 - 5 = 96) and resets isBonusCharging
      staneksGift.process(1);
      expect(staneksGift.storedCycles).toBe(96);
      expect(staneksGift.isBonusCharging).toBe(false);

      killWorkerScript(wsSurvivor);
    });

    test("non-bonus chargeFragment does not set isBonusCharging, and calling chargeFragment inside atExit during bonus rejects cleanly without leaking bonus cycles", async () => {
      jest.useFakeTimers();
      setupStanekWithFragment();

      // 1. Non-bonus charge (storedCycles = 0, takes 1000ms)
      staneksGift.storedCycles = 0;
      staneksGift.isBonusCharging = false;
      const { ws: wsNormal, ns: nsNormal } = createRegisteredWorker(SpecialServers.Home, 4);
      const pNormal = nsNormal.stanek.chargeFragment(0, 0);
      jest.advanceTimersByTime(999);
      expect((await observeSettlement(pNormal)).settled).toBe(false);
      jest.advanceTimersByTime(1);
      expect(await observeSettlement(pNormal)).toStrictEqual({ settled: true, status: "resolved", value: undefined });
      expect(staneksGift.isBonusCharging).toBe(false);
      killWorkerScript(wsNormal);

      // 2. chargeFragment inside ns.atExit during bonus time
      staneksGift.storedCycles = 50;
      staneksGift.isBonusCharging = false;
      const { ws: wsExit, ns: nsExit } = createRegisteredWorker(SpecialServers.Home, 4);
      let exitPromise: Promise<unknown> | null = null;
      let secondRan = false;

      nsExit.atExit(() => {
        exitPromise = nsExit.stanek.chargeFragment(0, 0);
        exitPromise.catch(() => undefined);
      }, "charge");
      nsExit.atExit(() => {
        nsExit.print("stanek-atExit-ok");
        secondRan = true;
      }, "after");

      killWorkerScript(wsExit);
      expect(secondRan).toBe(true);
      expect(staneksGift.isBonusCharging).toBe(false);
      staneksGift.process(1);
      expect(staneksGift.storedCycles).toBe(50);

      if (!exitPromise) {
        throw new Error("Expected atExit to invoke chargeFragment");
      }
      const exitOutcome = await observeSettlement(exitPromise);
      expect(exitOutcome.settled).toBe(true);
      if (exitOutcome.settled && exitOutcome.status === "rejected") {
        expect(exitOutcome.reason).toBeInstanceOf(ScriptDeath);
      } else {
        throw new Error(`chargeFragment in atExit: expected ScriptDeath, got ${JSON.stringify(exitOutcome)}`);
      }
    });
  });
});
