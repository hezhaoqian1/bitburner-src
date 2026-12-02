import fs from "node:fs";
import path from "node:path";

import { Player } from "@player";
import { BitNodeMultipliers, replaceCurrentNodeMults } from "../../src/BitNode/BitNodeMultipliers";
import { Companies } from "../../src/Company/Companies";
import { CONSTANTS } from "../../src/Constants";
import { staneksGift } from "../../src/CotMG/Helper";
import { DarknetState } from "../../src/DarkNet/models/DarknetState";
import * as db from "../../src/db";
import { Engine } from "../../src/engine";
import * as Exploits from "../../src/Exploits/loops";
import { Factions } from "../../src/Faction/Factions";
import { resetGoPromises } from "../../src/Go/boardAnalysis/goAI";
import { Go } from "../../src/Go/Go";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import type { ScriptFilePath } from "../../src/Paths/ScriptFilePath";
import * as SaveObject from "../../src/SaveObject";
import { RunningScript } from "../../src/Script/RunningScript";
import { GetAllServers, GetServerOrThrow } from "../../src/Server/AllServers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Server } from "../../src/Server/Server";
import { getWeakenEffect } from "../../src/Server/ServerHelpers";
import { Settings } from "../../src/Settings/Settings";
import type { PositiveInteger } from "../../src/types";
import { AlertEvents } from "../../src/ui/React/AlertManager";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import { UIEventEmitter, UIEventType } from "../../src/ui/UIEventEmitter";
import * as UncaughtPromiseHandler from "../../src/UncaughtPromiseHandler";
import * as FileUtils from "../../src/utils/FileUtils";
import * as ExceptionAlert from "../../src/utils/helpers/exceptionAlert";
import { scriptKey } from "../../src/utils/helpers/scriptKey";
import { decodeSaveData, encodeJsonSaveString } from "../../src/utils/SaveDataUtils";
import * as V2Modal from "../../src/utils/V2Modal";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

const SAVE_FILES_DIR = path.resolve(__dirname, "../jest/save-files");
const ONE_HOUR_MS = 3_600_000;
const ONE_HOUR_SEC = 3_600;
const IDLE_SCRIPT = `export async function main() { await new Promise(() => {}); }`;

const ALL_REAL_SAVE_FIXTURES = [
  "malformed-hostname.gz",
  "v2.8.1.gz",
  "v2.8.1_500int.gz",
  "v2.8.1_500int_override_1000int.gz",
  "v2.8.1_500int_override_100int.gz",
  "v2.8.1_SF1.1_SF10.3.gz",
  "v3.0.0_int_migration_bug.gz",
  "v3.0.1.gz",
] as const;

interface RawFixtureMetadata {
  versionSave: string;
  lastUpdate: number;
  money: number;
  hackingMoneyA: number;
  playtimeSinceLastAug: number;
  totalPlaytime: number;
  playtimeSinceLastBitnode: number;
  scriptProdSinceLastAug: number;
}

interface RawSaveEnvelope {
  ctor: string;
  data: Record<string, unknown>;
}

function readFixtureBytes(fixtureName: string): Uint8Array<ArrayBuffer> {
  const buf = fs.readFileSync(path.join(SAVE_FILES_DIR, fixtureName));
  return new Uint8Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
}

async function peekFixtureMetadata(rawBytes: Uint8Array<ArrayBuffer>): Promise<RawFixtureMetadata> {
  const jsonStr = await decodeSaveData(rawBytes);
  const outer = JSON.parse(jsonStr) as RawSaveEnvelope;
  const data = outer.data;
  const playerEnvelope = JSON.parse(String(data.PlayerSave)) as RawSaveEnvelope;
  const p = playerEnvelope.data;
  const moneySourceA = p.moneySourceA as RawSaveEnvelope | undefined;
  const rawHackingA = moneySourceA?.data?.hacking;

  return {
    versionSave: String(data.VersionSave ?? ""),
    lastUpdate: typeof p.lastUpdate === "number" ? p.lastUpdate : 0,
    money: typeof p.money === "number" ? p.money : 0,
    hackingMoneyA: typeof rawHackingA === "number" ? rawHackingA : 0,
    playtimeSinceLastAug: typeof p.playtimeSinceLastAug === "number" ? p.playtimeSinceLastAug : 0,
    totalPlaytime: typeof p.totalPlaytime === "number" ? p.totalPlaytime : 0,
    playtimeSinceLastBitnode: typeof p.playtimeSinceLastBitnode === "number" ? p.playtimeSinceLastBitnode : 0,
    scriptProdSinceLastAug: typeof p.scriptProdSinceLastAug === "number" ? p.scriptProdSinceLastAug : 0,
  };
}

function assertAllNumbersFiniteNonNegative(record: Record<string, number>, label: string): void {
  for (const [key, value] of Object.entries(record)) {
    expect({ label, key, finite: Number.isFinite(value), nonNegative: value >= 0 }).toEqual({
      label,
      key,
      finite: true,
      nonNegative: true,
    });
  }
}

function assertPlayerAndSubsystemsHealthy(label: string): void {
  expect(Number.isFinite(Player.money) && Player.money >= 0).toBe(true);
  expect(Number.isFinite(Player.hp.current) && Player.hp.current >= 0).toBe(true);
  expect(Number.isFinite(Player.hp.max) && Player.hp.max > 0).toBe(true);
  expect(Number.isFinite(Player.totalPlaytime) && Player.totalPlaytime >= 0).toBe(true);
  expect(Number.isFinite(Player.playtimeSinceLastAug) && Player.playtimeSinceLastAug >= 0).toBe(true);
  expect(Number.isFinite(Player.playtimeSinceLastBitnode) && Player.playtimeSinceLastBitnode >= 0).toBe(true);
  expect(Number.isFinite(Player.scriptProdSinceLastAug) && Player.scriptProdSinceLastAug >= 0).toBe(true);
  expect(Number.isFinite(Player.lastUpdate) && Player.lastUpdate >= 0).toBe(true);

  assertAllNumbersFiniteNonNegative(Player.skills as unknown as Record<string, number>, `${label}.skills`);
  assertAllNumbersFiniteNonNegative(Player.exp as unknown as Record<string, number>, `${label}.exp`);
  assertAllNumbersFiniteNonNegative(Player.mults as unknown as Record<string, number>, `${label}.mults`);

  for (const faction of Object.values(Factions)) {
    expect(Number.isFinite(faction.playerReputation)).toBe(true);
    expect(faction.playerReputation).toBeGreaterThanOrEqual(0);
    expect(Number.isFinite(faction.favor)).toBe(true);
  }
  for (const company of Object.values(Companies)) {
    expect(Number.isFinite(company.playerReputation)).toBe(true);
    expect(company.playerReputation).toBeGreaterThanOrEqual(0);
    expect(Number.isFinite(company.favor)).toBe(true);
  }

  expect(Number.isFinite(Go.storedCycles) && Go.storedCycles >= 0).toBe(true);
  expect(Number.isFinite(staneksGift.storedCycles) && staneksGift.storedCycles >= 0).toBe(true);
  expect(Number.isFinite(DarknetState.storedCycles) && DarknetState.storedCycles >= 0).toBe(true);

  for (const sleeve of Player.sleeves) {
    expect(Number.isFinite(sleeve.storedCycles) && sleeve.storedCycles >= 0).toBe(true);
    assertAllNumbersFiniteNonNegative(sleeve.skills as unknown as Record<string, number>, `${label}.sleeve.skills`);
    assertAllNumbersFiniteNonNegative(sleeve.exp as unknown as Record<string, number>, `${label}.sleeve.exp`);
  }
  if (Player.corporation) {
    expect(Number.isFinite(Player.corporation.storedCycles) && Player.corporation.storedCycles >= 0).toBe(true);
    expect(Number.isFinite(Player.corporation.funds)).toBe(true);
  }
  if (Player.bladeburner) {
    expect(Number.isFinite(Player.bladeburner.storedCycles) && Player.bladeburner.storedCycles >= 0).toBe(true);
    expect(Number.isFinite(Player.bladeburner.rank) && Player.bladeburner.rank >= 0).toBe(true);
  }
}

function getAllRestoredRunningScripts(): RunningScript[] {
  const restored: RunningScript[] = [];
  for (const server of GetAllServers(true)) {
    for (const pidMap of server.runningScriptMap.values()) {
      for (const rs of pidMap.values()) {
        restored.push(rs);
      }
    }
  }
  return restored;
}

describe("Wave Q16-E: End-to-End Real Legacy Save Import & Offline Catch-Up Verification (All 8 .gz Fixtures)", () => {
  let savedSettings: typeof Settings | null = null;
  let savedLastUpdate = 0;
  let savedIsRunning = false;
  let exceptionAlertSpy: jest.SpyInstance;

  beforeAll(() => {
    savedSettings = structuredClone(Settings);
    initGameEnvironment();
    jest.useRealTimers();
  });

  beforeEach(() => {
    savedLastUpdate = Engine._lastUpdate;
    savedIsRunning = Engine.isRunning;
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    Settings.SuppressLoadPopups = true;
    Settings.SuppressSavedGameToast = true;
    Settings.SuppressErrorModals = true;
    replaceCurrentNodeMults(new BitNodeMultipliers());
    setupBasicTestingEnvironment();
    prestigeWorkerScripts();
    workerScripts.clear();
    cancelAllPendingSpawns();
    Go.prestigeSourceFile();
    staneksGift.prestigeSourceFile();

    jest.spyOn(db, "load").mockImplementation(() => Promise.resolve(undefined));
    jest.spyOn(db, "save").mockImplementation(() => Promise.resolve());
    jest.spyOn(Engine, "start").mockImplementation(() => {
      // Prevent live 200ms loop startup and suppress the synchronous post-load 250ms alert timer
      // without mutating Settings.SuppressLoadPopups visible to callers after Engine.load resolves.
      const previousSuppressLoadPopups = Settings.SuppressLoadPopups;
      Settings.SuppressLoadPopups = true;
      queueMicrotask(() => {
        Settings.SuppressLoadPopups = previousSuppressLoadPopups;
      });
    });
    jest.spyOn(Exploits, "startExploits").mockImplementation(() => {});
    jest.spyOn(UncaughtPromiseHandler, "setupUncaughtPromiseHandler").mockImplementation(() => {});
    jest.spyOn(FileUtils, "downloadContentAsFile").mockImplementation(() => {});
    jest.spyOn(AlertEvents, "emit").mockImplementation(() => {});
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    jest.spyOn(SnackbarEvents, "emit").mockImplementation(() => {});
    jest.spyOn(V2Modal, "openV2Modal").mockImplementation(() => {});
    exceptionAlertSpy = jest.spyOn(ExceptionAlert, "exceptionAlert").mockImplementation(() => {});
    jest.spyOn(console, "error").mockImplementation(() => {});
    jest.spyOn(console, "warn").mockImplementation(() => {});
    jest.spyOn(console, "info").mockImplementation(() => {});
  });

  afterEach(() => {
    // Drain any remaining MainUILoaded subscriber cleanly before killing worker scripts.
    UIEventEmitter.emit(UIEventType.MainUILoaded);
    prestigeWorkerScripts();
    workerScripts.clear();
    cancelAllPendingSpawns();
    Go.prestigeSourceFile();
    staneksGift.prestigeSourceFile();
    resetGoPromises();
    Engine._lastUpdate = savedLastUpdate;
    Engine.isRunning = savedIsRunning;
    replaceCurrentNodeMults(new BitNodeMultipliers());
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    jest.restoreAllMocks();
  });

  test("Test 1: All 8 real .gz fixtures survive Engine.load + 1h offline catch-up + MainUILoaded + resave/reload round-trip cleanly", async () => {
    // Ensure our fixture list covers 100% of .gz files in test/jest/save-files/.
    const discoveredFixtures = fs
      .readdirSync(SAVE_FILES_DIR)
      .filter((name) => name.endsWith(".gz"))
      .sort();
    expect(discoveredFixtures).toEqual([...ALL_REAL_SAVE_FIXTURES].sort());

    const dateGetTimeSpy = jest.spyOn(Date.prototype, "getTime");
    const dateNowSpy = jest.spyOn(Date, "now");

    for (const fixtureName of ALL_REAL_SAVE_FIXTURES) {
      const rawBytes = readFixtureBytes(fixtureName);
      const meta = await peekFixtureMetadata(rawBytes);
      const targetNow = meta.lastUpdate + ONE_HOUR_MS;

      dateGetTimeSpy.mockReturnValue(targetNow);
      dateNowSpy.mockReturnValue(targetNow);
      exceptionAlertSpy.mockClear();

      prestigeWorkerScripts();
      workerScripts.clear();
      cancelAllPendingSpawns();

      await Engine.load(rawBytes);
      UIEventEmitter.emit(UIEventType.MainUILoaded);

      expect(exceptionAlertSpy).not.toHaveBeenCalled();
      assertPlayerAndSubsystemsHealthy(`${fixtureName}:post-offline`);

      // Exact 1h (3,600,000 ms) playtime advancement
      expect(Player.playtimeSinceLastAug - meta.playtimeSinceLastAug).toBe(ONE_HOUR_MS);
      expect(Player.totalPlaytime - meta.totalPlaytime).toBe(ONE_HOUR_MS);
      expect(Player.playtimeSinceLastBitnode - meta.playtimeSinceLastBitnode).toBe(ONE_HOUR_MS);
      expect(Player.lastUpdate).toBe(targetNow);

      // Exact offline hacking income formula & never deducting money
      const expectedOfflineHacking =
        meta.hackingMoneyA > 0 && meta.playtimeSinceLastAug > 0
          ? (meta.hackingMoneyA / meta.playtimeSinceLastAug) * ONE_HOUR_MS * CONSTANTS.OfflineHackingIncome
          : 0;
      const actualHackingDelta = Player.moneySourceA.hacking - meta.hackingMoneyA;
      expect(actualHackingDelta).toBeCloseTo(expectedOfflineHacking, 6);
      expect(Player.money).toBeGreaterThanOrEqual(meta.money);

      // Restored running scripts: finite non-negative offline stats + exact ms-normalized income parity
      const restoredScripts = getAllRestoredRunningScripts();
      for (const rs of restoredScripts) {
        expect(Number.isFinite(rs.offlineRunningTime) && rs.offlineRunningTime >= ONE_HOUR_SEC).toBe(true);
        expect(Number.isFinite(rs.offlineMoneyMade) && rs.offlineMoneyMade >= 0).toBe(true);
        expect(Number.isFinite(rs.offlineExpGained) && rs.offlineExpGained >= 0).toBe(true);
        if (rs.onlineMoneyMade > 0 && meta.playtimeSinceLastAug > 0) {
          const expectedScriptOfflineMoney =
            (rs.onlineMoneyMade / meta.playtimeSinceLastAug) * ONE_HOUR_MS * CONSTANTS.OfflineHackingIncome;
          expect(rs.offlineMoneyMade).toBeCloseTo(expectedScriptOfflineMoney, 6);
        }
      }

      // Snapshot migrated state before stopping live workers & round-tripping save/load
      const postOfflineMoney = Player.money;
      const postOfflinePlaytime = Player.playtimeSinceLastAug;
      const postOfflineAugCount = Player.augmentations.length;
      const postOfflineFactionReps = Object.fromEntries(
        Object.entries(Factions).map(([name, f]) => [name, f.playerReputation]),
      );

      const resaved = await SaveObject.getSaveData(false);
      prestigeWorkerScripts();
      workerScripts.clear();
      cancelAllPendingSpawns();

      expect(await SaveObject.loadGame(resaved)).toBe(true);
      expect(exceptionAlertSpy).not.toHaveBeenCalled();
      assertPlayerAndSubsystemsHealthy(`${fixtureName}:post-roundtrip`);

      expect(Player.money).toBe(postOfflineMoney);
      expect(Player.playtimeSinceLastAug).toBe(postOfflinePlaytime);
      expect(Player.augmentations.length).toBe(postOfflineAugCount);
      for (const [name, expectedRep] of Object.entries(postOfflineFactionReps)) {
        expect(Factions[name as keyof typeof Factions].playerReputation).toBe(expectedRep);
      }
    }
  });

  test("Test 2: Real v3.0.1.gz & v2.8.1_SF1.1_SF10.3.gz 1h offline script production has 1:1 Engine parity and single-multiplied offline weaken()", async () => {
    const targetFixtures = ["v3.0.1.gz", "v2.8.1_SF1.1_SF10.3.gz"] as const;
    const dateGetTimeSpy = jest.spyOn(Date.prototype, "getTime");
    const dateNowSpy = jest.spyOn(Date, "now");

    for (const fixtureName of targetFixtures) {
      const rawBytes = readFixtureBytes(fixtureName);
      const meta = await peekFixtureMetadata(rawBytes);

      // Load the real fixture, inject a realistic saved RunningScript + hacking baseline, and re-encode authentic save bytes.
      expect(await SaveObject.loadGame(rawBytes)).toBe(true);
      const home = GetServerOrThrow(SpecialServers.Home);
      if (home.maxRam < 64) {
        home.maxRam = 64;
      }
      const scriptPath = "offline-parity-worker.js" as ScriptFilePath;
      home.writeToScriptFile(scriptPath, IDLE_SCRIPT);
      const script = home.scripts.get(scriptPath);
      if (!script) {
        throw new Error(`Expected ${scriptPath} on home`);
      }

      const n00dles = GetServerOrThrow("n00dles");
      if (!(n00dles instanceof Server)) {
        throw new Error("Expected n00dles to be a normal Server");
      }
      const initialN00dlesDifficulty = 90;
      n00dles.hackDifficulty = initialN00dlesDifficulty;

      const scriptOnlineMoney = 3_600_000;
      const rs = new RunningScript(script, 2, []);
      rs.threads = 10 as PositiveInteger;
      rs.onlineRunningTime = ONE_HOUR_SEC;
      rs.onlineMoneyMade = scriptOnlineMoney;
      rs.onlineExpGained = 7_200;
      rs.offlineRunningTime = 0;
      rs.offlineMoneyMade = 0;
      rs.offlineExpGained = 0;
      rs.recordWeaken("n00dles", 100);

      // Place rs into home.runningScriptMap so SaveObject.getSaveData serializes it into AllServersSave naturally.
      home.runningScriptMap.set(scriptKey(rs.filename, rs.args), new Map([[1, rs]]));

      // Make our script the sole hacking income source so Engine.load and scriptCalculateOfflineProduction must agree 1:1.
      Player.moneySourceA.hacking = scriptOnlineMoney;
      Player.scriptProdSinceLastAug = 0;
      Player.lastUpdate = meta.lastUpdate;
      const baselinePlaytimeSinceLastAug = Player.playtimeSinceLastAug;
      const homeCpuCores = home.cpuCores;

      const encodedRealFixtureWithScript = await SaveObject.getSaveData(false);
      const resavedJson = await decodeSaveData(encodedRealFixtureWithScript);
      const resavedOuter = JSON.parse(resavedJson) as RawSaveEnvelope;
      // Preserve the original fixture's VersionSave so migration still runs end-to-end.
      resavedOuter.data.VersionSave = meta.versionSave;
      const authenticPayload = await encodeJsonSaveString(JSON.stringify(resavedOuter));

      // Run full Engine.load + MainUILoaded for exact 1 hour offline
      const targetNow = meta.lastUpdate + ONE_HOUR_MS;
      dateGetTimeSpy.mockReturnValue(targetNow);
      dateNowSpy.mockReturnValue(targetNow);
      exceptionAlertSpy.mockClear();

      prestigeWorkerScripts();
      workerScripts.clear();
      cancelAllPendingSpawns();

      await Engine.load(authenticPayload);
      UIEventEmitter.emit(UIEventType.MainUILoaded);

      expect(exceptionAlertSpy).not.toHaveBeenCalled();

      const expectedOfflineIncome =
        (scriptOnlineMoney / baselinePlaytimeSinceLastAug) * ONE_HOUR_MS * CONSTANTS.OfflineHackingIncome;
      const engineHackingDelta = Player.moneySourceA.hacking - scriptOnlineMoney;

      // Exact 1:1 parity between Engine.load offline hacking income and Player.scriptProdSinceLastAug (NOT 1/1,000th!)
      expect(engineHackingDelta).toBeCloseTo(expectedOfflineIncome, 6);
      expect(Player.scriptProdSinceLastAug).toBeCloseTo(engineHackingDelta, 6);
      expect(Player.scriptProdSinceLastAug / engineHackingDelta).toBeCloseTo(1, 10);

      // Restored script stats
      const restored = getAllRestoredRunningScripts().find((s) => s.filename === scriptPath);
      expect(restored).toBeDefined();
      expect(restored?.offlineRunningTime).toBe(ONE_HOUR_SEC);
      expect(restored?.offlineMoneyMade).toBeCloseTo(engineHackingDelta, 6);

      // Single-multiplied offline weaken(): timesWeakened = round((0.5 * 100 / 3600) * 3600) = 50 (NOT 50 * 10 threads!)
      const expectedTimesWeakened = 50;
      const expectedSingleWeaken = getWeakenEffect(expectedTimesWeakened, homeCpuCores);
      const n00dlesAfter = GetServerOrThrow("n00dles") as Server;
      expect(n00dlesAfter.hackDifficulty).toBeCloseTo(
        Math.max(n00dlesAfter.minDifficulty, initialN00dlesDifficulty - expectedSingleWeaken),
        8,
      );
      // Confirm it did NOT apply threads^2 weaken (which would subtract 10x as much!)
      const buggyThreadsSquaredWeaken = getWeakenEffect(expectedTimesWeakened * 10, homeCpuCores);
      expect(n00dlesAfter.hackDifficulty).toBeGreaterThan(initialN00dlesDifficulty - buggyThreadsSquaredWeaken + 1);

      prestigeWorkerScripts();
      workerScripts.clear();
      cancelAllPendingSpawns();
    }
  });

  test("Test 3: Real v3.0.1.gz 0-cycle reload (Date === origLastUpdate) adds 0 playtime, deducts 0 money, burns 0 bonus cycles, and has 0% serialization drift", async () => {
    const rawBytes = readFixtureBytes("v3.0.1.gz");
    const meta = await peekFixtureMetadata(rawBytes);

    // Pin clock strictly to fixture's exact lastUpdate (0ms / 0 cycles offline)
    jest.spyOn(Date.prototype, "getTime").mockReturnValue(meta.lastUpdate);
    jest.spyOn(Date, "now").mockReturnValue(meta.lastUpdate);

    // First capture exact post-loadGame baseline values (before Engine.load offline processing)
    expect(await SaveObject.loadGame(rawBytes)).toBe(true);
    const baselineMoney = Player.money;
    const baselineHackingA = Player.moneySourceA.hacking;
    const baselinePlaytimeAug = Player.playtimeSinceLastAug;
    const baselinePlaytimeTotal = Player.totalPlaytime;
    const baselinePlaytimeBn = Player.playtimeSinceLastBitnode;
    const baselineStanekCycles = staneksGift.storedCycles;
    const baselineGoCycles = Go.storedCycles;
    const baselineDarknetCycles = DarknetState.storedCycles;
    const baselineSleeveCycles = Player.sleeves.map((s) => s.storedCycles);
    const baselineCorpCycles = Player.corporation?.storedCycles ?? 0;
    const baselineBbCycles = Player.bladeburner?.storedCycles ?? 0;

    // Now execute full Engine.load at Date === origLastUpdate (0 cycles offline)
    await Engine.load(rawBytes);
    UIEventEmitter.emit(UIEventType.MainUILoaded);

    expect(exceptionAlertSpy).not.toHaveBeenCalled();
    expect(Player.playtimeSinceLastAug).toBe(baselinePlaytimeAug);
    expect(Player.totalPlaytime).toBe(baselinePlaytimeTotal);
    expect(Player.playtimeSinceLastBitnode).toBe(baselinePlaytimeBn);
    expect(Player.money).toBe(baselineMoney);
    expect(Player.moneySourceA.hacking).toBe(baselineHackingA);
    expect(staneksGift.storedCycles).toBe(baselineStanekCycles);
    expect(Go.storedCycles).toBe(baselineGoCycles);
    expect(DarknetState.storedCycles).toBe(baselineDarknetCycles);
    expect(Player.sleeves.map((s) => s.storedCycles)).toEqual(baselineSleeveCycles);
    expect(Player.corporation?.storedCycles ?? 0).toBe(baselineCorpCycles);
    expect(Player.bladeburner?.storedCycles ?? 0).toBe(baselineBbCycles);

    // 0% serialization drift across a subsequent 0-cycle Engine.load reload:
    // - All 14 non-AllServersSave keys are 100% byte-identical
    // - Every non-DarknetServer entry in AllServersSave (all Server & HacknetServer entries) is 100% byte-identical
    //   (DarknetServer topology intentionally re-balances via Math.random() on load when idempotentDarknetLoadPreserveTopology is default-OFF).
    const afterFirstEngineLoadBytes = await SaveObject.getSaveData(false);
    const afterFirstOuter = JSON.parse(await decodeSaveData(afterFirstEngineLoadBytes)) as RawSaveEnvelope;

    await Engine.load(afterFirstEngineLoadBytes);
    UIEventEmitter.emit(UIEventType.MainUILoaded);
    const afterSecondOuter = JSON.parse(await decodeSaveData(await SaveObject.getSaveData(false))) as RawSaveEnvelope;

    const allTopKeys = Object.keys(afterFirstOuter.data).sort();
    expect(Object.keys(afterSecondOuter.data).sort()).toEqual(allTopKeys);
    for (const key of allTopKeys) {
      if (key === "AllServersSave") {
        continue;
      }
      expect(afterSecondOuter.data[key]).toBe(afterFirstOuter.data[key]);
    }

    const firstServers = JSON.parse(String(afterFirstOuter.data.AllServersSave)) as Record<string, RawSaveEnvelope>;
    const secondServers = JSON.parse(String(afterSecondOuter.data.AllServersSave)) as Record<string, RawSaveEnvelope>;
    const nonDarknetHostsFirst = Object.entries(firstServers)
      .filter(([, env]) => env.ctor !== "DarknetServer")
      .map(([host]) => host)
      .sort();
    const nonDarknetHostsSecond = Object.entries(secondServers)
      .filter(([, env]) => env.ctor !== "DarknetServer")
      .map(([host]) => host)
      .sort();
    expect(nonDarknetHostsSecond).toEqual(nonDarknetHostsFirst);
    expect(nonDarknetHostsFirst.length).toBeGreaterThan(50);
    for (const host of nonDarknetHostsFirst) {
      expect(JSON.stringify(secondServers[host])).toBe(JSON.stringify(firstServers[host]));
    }
  });
});
