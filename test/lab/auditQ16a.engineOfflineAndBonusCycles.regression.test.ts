import { AugmentationName, FactionName, GoColor, GoOpponent } from "@enums";
import { Player } from "@player";
import { BitNodeMultipliers, replaceCurrentNodeMults } from "../../src/BitNode/BitNodeMultipliers";
import { CONSTANTS } from "../../src/Constants";
import { staneksGift } from "../../src/CotMG/Helper";
import { StaneksGiftEvents } from "../../src/CotMG/StaneksGiftEvents";
import { Engine } from "../../src/engine";
import * as Exploits from "../../src/Exploits/loops";
import * as FactionHelpers from "../../src/Faction/FactionHelpers";
import { Factions } from "../../src/Faction/Factions";
import { getMove, resetGoPromises } from "../../src/Go/boardAnalysis/goAI";
import { getNewBoardState } from "../../src/Go/boardState/boardState";
import { Go } from "../../src/Go/Go";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { PlayerOwnedAugmentation } from "../../src/Augmentation/PlayerOwnedAugmentation";
import * as SaveObject from "../../src/SaveObject";
import { Settings } from "../../src/Settings/Settings";
import { AlertEvents } from "../../src/ui/React/AlertManager";
import * as DialogBox from "../../src/ui/React/DialogBox";
import * as UncaughtPromiseHandler from "../../src/UncaughtPromiseHandler";
import { fixDoImportIssue, getNS, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

async function flushFakeTimersUntilSettled<T>(promise: Promise<T>): Promise<T> {
  let settled = false;
  let result!: T;
  let error: unknown;
  let rejected = false;
  promise.then(
    (value) => {
      settled = true;
      result = value;
    },
    (err: unknown) => {
      settled = true;
      rejected = true;
      error = err;
    },
  );
  for (let i = 0; i < 60 && !settled; i++) {
    for (let m = 0; m < 4; m++) {
      await Promise.resolve();
    }
    if (settled) break;
    jest.advanceTimersByTime(250);
  }
  if (!settled) {
    throw new Error("Promise did not settle after advancing fake timers");
  }
  if (rejected) {
    throw error;
  }
  return result;
}

describe("Wave Q16-A: Engine Offline Progress, Go Bonus Cycles, and Stanek's Gift Process Hardening (Q16-1..3)", () => {
  let savedSettings: typeof Settings | null = null;
  let savedLastUpdate = 0;
  let savedIsRunning = false;

  beforeAll(() => {
    savedSettings = structuredClone(Settings);
    initGameEnvironment();
  });

  beforeEach(() => {
    savedLastUpdate = Engine._lastUpdate;
    savedIsRunning = Engine.isRunning;
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    Settings.SuppressLoadPopups = true;
    replaceCurrentNodeMults(new BitNodeMultipliers());
    setupBasicTestingEnvironment();
    prestigeWorkerScripts();
    workerScripts.clear();
    cancelAllPendingSpawns();
    Go.prestigeSourceFile();
    staneksGift.prestigeSourceFile();
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    Engine._lastUpdate = savedLastUpdate;
    Engine.isRunning = savedIsRunning;
    prestigeWorkerScripts();
    workerScripts.clear();
    cancelAllPendingSpawns();
    Go.prestigeSourceFile();
    staneksGift.prestigeSourceFile();
    resetGoPromises();
    replaceCurrentNodeMults(new BitNodeMultipliers());
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    jest.restoreAllMocks();
  });

  function stubEngineLoadSideEffects(): void {
    jest.spyOn(SaveObject, "loadGame").mockResolvedValue(true);
    jest.spyOn(Player, "applyEntropy").mockImplementation(() => {});
    jest.spyOn(Engine, "start").mockImplementation(() => {});
    jest.spyOn(Exploits, "startExploits").mockImplementation(() => {});
    jest.spyOn(UncaughtPromiseHandler, "setupUncaughtPromiseHandler").mockImplementation(() => {});
  }

  test("Q16-1a: Engine.load guards non-finite Player.lastUpdate against NaN/Infinity playtime corruption while preserving valid offline time", async () => {
    const now = 1_750_000_000_000;
    jest.useFakeTimers();
    jest.setSystemTime(now);
    stubEngineLoadSideEffects();

    for (const badLastUpdate of [Number.NaN, Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY]) {
      Player.totalPlaytime = 50_000;
      Player.playtimeSinceLastAug = 10_000;
      Player.playtimeSinceLastBitnode = 25_000;
      Player.lastUpdate = badLastUpdate;

      await Engine.load("{}");

      expect(Number.isFinite(Player.totalPlaytime)).toBe(true);
      expect(Player.totalPlaytime).toBe(50_000);
      expect(Player.playtimeSinceLastAug).toBe(10_000);
      expect(Player.playtimeSinceLastBitnode).toBe(25_000);
      expect(Player.lastUpdate).toBe(now);
    }

    // Normal positive offline duration still adds exact offline cycles * MilliPerCycle
    Player.totalPlaytime = 50_000;
    Player.playtimeSinceLastAug = 10_000;
    Player.playtimeSinceLastBitnode = 25_000;
    Player.lastUpdate = now - 10_000;

    await Engine.load("{}");

    expect(Player.totalPlaytime).toBe(60_000);
    expect(Player.playtimeSinceLastAug).toBe(20_000);
    expect(Player.playtimeSinceLastBitnode).toBe(35_000);
  });

  test("Q16-1b: Engine.load clamps negative offlineHackingIncome to 0 so Player.money is never deducted on load", async () => {
    const now = 1_750_000_000_000;
    jest.useFakeTimers();
    jest.setSystemTime(now);
    stubEngineLoadSideEffects();

    // Negative hacking money source must NOT deduct money on offline reload
    Player.money = 1_000_000;
    Player.moneySourceA.hacking = -500_000;
    Player.playtimeSinceLastAug = 10_000;
    Player.lastUpdate = now - 20_000;

    await Engine.load("{}");

    expect(Player.money).toBe(1_000_000);

    // Positive hacking money source still earns expected positive offline income
    Player.money = 1_000_000;
    Player.moneySourceA.hacking = 100_000;
    Player.playtimeSinceLastAug = 10_000;
    Player.lastUpdate = now - 10_000;

    await Engine.load("{}");

    const expectedGain = (100_000 / 10_000) * 10_000 * CONSTANTS.OfflineHackingIncome;
    expect(Player.money).toBeCloseTo(1_000_000 + expectedGain, 6);
  });

  test("Q16-1c: Engine.load saturates overflowing offline faction rep at Number.MAX_VALUE (surviving save/load) and heals non-finite rep", async () => {
    const now = 1_750_000_000_000;
    jest.useFakeTimers();
    jest.setSystemTime(now);

    const loadGameSpy = jest.spyOn(SaveObject, "loadGame").mockResolvedValue(true);
    jest.spyOn(Player, "applyEntropy").mockImplementation(() => {});
    jest.spyOn(Engine, "start").mockImplementation(() => {});
    jest.spyOn(Exploits, "startExploits").mockImplementation(() => {});
    jest.spyOn(UncaughtPromiseHandler, "setupUncaughtPromiseHandler").mockImplementation(() => {});
    const alertSpy = jest.spyOn(AlertEvents, "emit").mockImplementation(() => {});

    const faction = Factions[FactionName.Sector12];
    FactionHelpers.joinFaction(faction);
    faction.playerReputation = 500;
    faction.setFavor(1000);
    Player.currentWork = null;
    Player.bitNodeN = 1;
    Player.skills.hacking = 1e20;
    Player.mults.faction_rep = 1e308;
    Player.lastUpdate = now - 10_000;
    Settings.SuppressLoadPopups = false;

    await Engine.load("{}");
    jest.advanceTimersByTime(300);

    expect(Number.isFinite(faction.playerReputation)).toBe(true);
    expect(faction.playerReputation).toBe(Number.MAX_VALUE);
    expect(alertSpy).toHaveBeenCalledTimes(1);

    // Round-trip through real getSaveData() + loadGame(): must preserve Number.MAX_VALUE, NOT wipe to 0
    loadGameSpy.mockRestore();
    jest.useRealTimers();
    Settings.SuppressLoadPopups = true;
    const saved = await SaveObject.getSaveData(true);
    faction.playerReputation = 0;
    const loaded = await SaveObject.loadGame(saved);
    expect(loaded).toBe(true);
    expect(Factions[FactionName.Sector12].playerReputation).toBe(Number.MAX_VALUE);

    // Non-finite pre-existing faction.playerReputation heals to 0 before normal positive gain
    jest.useFakeTimers();
    jest.setSystemTime(now);
    jest.spyOn(SaveObject, "loadGame").mockResolvedValue(true);
    Player.mults.faction_rep = 1;
    Player.skills.hacking = 100;
    Factions[FactionName.Sector12].setFavor(0);
    Factions[FactionName.Sector12].playerReputation = Number.NaN;
    Player.lastUpdate = now - 2_000; // 10 offline cycles

    await Engine.load("{}");

    expect(Number.isFinite(Factions[FactionName.Sector12].playerReputation)).toBe(true);
    expect(Factions[FactionName.Sector12].playerReputation).toBeGreaterThan(0);
    expect(Factions[FactionName.Sector12].playerReputation).toBeLessThan(Number.MAX_VALUE);
  });

  test("Q16-1d: Engine.start recovers cleanly from non-finite Engine._lastUpdate and resumes normal ticking", () => {
    const t0 = 1_750_000_000_000;
    jest.useFakeTimers({ now: t0 });

    const updateSpy = jest.spyOn(Engine, "updateGame");

    for (const badLastUpdate of [Number.NaN, Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY]) {
      jest.clearAllTimers();
      jest.setSystemTime(t0);
      updateSpy.mockClear();
      Engine._lastUpdate = badLastUpdate;
      Player.lastUpdate = badLastUpdate;

      Engine.start();

      expect(updateSpy).not.toHaveBeenCalled();
      expect(Engine._lastUpdate).toBe(t0);
      expect(Player.lastUpdate).toBe(t0);
      expect(jest.getTimerCount()).toBe(1);

      // Next scheduled tick advances normally by 1 cycle
      jest.advanceTimersByTime(CONSTANTS.MilliPerCycle);
      expect(updateSpy).toHaveBeenCalledTimes(1);
      expect(updateSpy).toHaveBeenLastCalledWith(1);
      expect(Engine._lastUpdate).toBe(t0 + CONSTANTS.MilliPerCycle);
      expect(Player.lastUpdate).toBe(t0 + CONSTANTS.MilliPerCycle);
    }
  });

  test("Q16-2: Go.storeCycles guards non-finite/negative inputs & caps at MAX_SAFE_INTEGER, and waitCycle never underflows storedCycles below 0", async () => {
    jest.useFakeTimers();

    // 1. storeCycles guards without previousGame (no-op) and with previousGame
    Go.previousGame = null;
    Go.storedCycles = 0;
    Go.storeCycles(50);
    expect(Go.storedCycles).toBe(0);

    Go.previousGame = getNewBoardState(5);
    Go.storedCycles = 20;
    for (const badCycles of [Number.NaN, -50, 0, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      Go.storeCycles(badCycles);
      expect(Go.storedCycles).toBe(20);
    }

    // Heals corrupted storedCycles and caps at MAX_SAFE_INTEGER
    Go.storedCycles = Number.NaN;
    Go.storeCycles(0);
    expect(Go.storedCycles).toBe(0);

    Go.storedCycles = -15;
    Go.storeCycles(10);
    expect(Go.storedCycles).toBe(10);

    Go.storedCycles = Number.MAX_SAFE_INTEGER - 5;
    Go.storeCycles(100);
    expect(Go.storedCycles).toBe(Number.MAX_SAFE_INTEGER);

    // 2. waitCycle (via getMove) with odd Go.storedCycles === 1 clamps to 0 (never -1)
    const ns = getNS();
    Go.currentGame = getNewBoardState(5);
    Go.storedCycles = 1;

    const movePromiseOdd = getMove(Go.currentGame, GoColor.white, GoOpponent.Netburners, true, 12345);
    // First waitCycle ran synchronously before awaiting sleep(40)
    expect(Go.storedCycles).toBe(0);
    expect(ns.go.getGameState().bonusCycles).toBe(0);

    await flushFakeTimersUntilSettled(movePromiseOdd);
    expect(Go.storedCycles).toBe(0);
    expect(ns.go.getGameState().bonusCycles).toBe(0);

    // waitCycle heals non-finite / negative storedCycles cleanly
    Go.storedCycles = Number.NaN;
    const movePromiseNaN = getMove(Go.currentGame, GoColor.white, GoOpponent.Netburners, true, 12345);
    expect(Go.storedCycles).toBe(0);
    await flushFakeTimersUntilSettled(movePromiseNaN);
    expect(Go.storedCycles).toBe(0);

    // Normal even/larger storedCycles still consumes 2 cycles per waitCycle
    Go.storedCycles = 5;
    const movePromiseNormal = getMove(Go.currentGame, GoColor.white, GoOpponent.Netburners, true, 12345);
    expect(Go.storedCycles).toBe(3);
    await flushFakeTimersUntilSettled(movePromiseNormal);
    expect(Go.storedCycles).toBeGreaterThanOrEqual(0);
  });

  test("Q16-3: StaneksGift.process(0) preserves bonus cycles while flushing justCharged & events, and guards non-finite/negative numCycles", () => {
    Player.augmentations.push(new PlayerOwnedAugmentation(AugmentationName.StaneksGift1));
    const entropySpy = jest.spyOn(Player, "applyEntropy").mockImplementation(() => {});
    const emitSpy = jest.spyOn(StaneksGiftEvents, "emit").mockImplementation(() => {});

    // 1. process(0) must NOT burn accumulated bonus cycles (normal or bonusCharging), while flushing justCharged & emitting
    staneksGift.storedCycles = 50;
    staneksGift.isBonusCharging = false;
    staneksGift.justCharged = true;
    staneksGift.process(0);
    expect(staneksGift.storedCycles).toBe(50);
    expect(staneksGift.justCharged).toBe(false);
    expect(entropySpy).toHaveBeenCalledTimes(1);
    expect(emitSpy).toHaveBeenCalledTimes(1);

    staneksGift.storedCycles = 50;
    staneksGift.isBonusCharging = true;
    staneksGift.process(0);
    expect(staneksGift.storedCycles).toBe(50);

    // 2. Non-finite and negative numCycles must NOT corrupt or drain storedCycles
    for (const badCycles of [Number.NaN, -50, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      staneksGift.storedCycles = 50;
      staneksGift.isBonusCharging = false;
      staneksGift.process(badCycles);
      expect(staneksGift.storedCycles).toBe(50);
    }

    // 3. Corrupted pre-existing storedCycles heals to 0 cleanly
    for (const corruptStored of [Number.NaN, -10, Number.POSITIVE_INFINITY]) {
      staneksGift.storedCycles = corruptStored;
      staneksGift.isBonusCharging = false;
      staneksGift.process(0);
      expect(staneksGift.storedCycles).toBe(0);
    }

    // 4. Overflow cap at Number.MAX_SAFE_INTEGER before subtracting usedCycles
    staneksGift.storedCycles = Number.MAX_SAFE_INTEGER - 5;
    staneksGift.isBonusCharging = false;
    staneksGift.process(100);
    expect(staneksGift.storedCycles).toBe(Number.MAX_SAFE_INTEGER - 1);

    // 5. Normal positive processing remains exact
    staneksGift.storedCycles = 10;
    staneksGift.isBonusCharging = false;
    staneksGift.process(1);
    expect(staneksGift.storedCycles).toBe(10);

    staneksGift.storedCycles = 10;
    staneksGift.isBonusCharging = true;
    staneksGift.process(1);
    expect(staneksGift.storedCycles).toBe(6);
    expect(staneksGift.isBonusCharging).toBe(false);

    staneksGift.storedCycles = 10;
    staneksGift.isBonusCharging = false;
    staneksGift.process(100);
    expect(staneksGift.storedCycles).toBe(109);
  });
});
