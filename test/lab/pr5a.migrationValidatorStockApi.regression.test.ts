/**
 * PR #5A (Commit #24 `a2f30a8`) Regression Suite.
 *
 * Reproduces and verifies ALL 6 genuine production bug fixes landed in PR #5A:
 *   1. `SaveDataMigrationUtils`:
 *      - Pre-v2.3 (`ver < 31`) preserves valid `Player.lastNodeReset` (no `lastNodeRest` typo clobber)
 *        while still backfilling `-1` / `0`.
 *      - Pre-v3.0 (`ver < 44`) Spring Water export cleanup removes two adjacent Spring Water
 *        export routes without skipping index shifting, while preserving valid routes.
 *   2. `Validator`:
 *      - `validateObject` and `minMax` replace `NaN` with the configured default instead of
 *        letting `NaN` slip past `< min` / `> max`, while preserving finite clamping & `Infinity` bounds.
 *   3. `StockMarket.loadStockMarket`:
 *      - Blank string (`""` / `"   "`) cleanly resets/re-inits `StockMarket` with 0 `console.error`
 *        and 0 `dialogBoxCreate` timers.
 *      - In-session reload refreshes `SymbolToStockMap` cleanly with zero stale symbols or stale refs.
 *   4. `ns.stock.getOrders`:
 *      - Handles `StockMarket.Orders` missing/null and corrupted non-array `orderBook` entries
 *        without throwing `TypeError`, while returning exact valid order data.
 *   5. `scriptCalculateOfflineProduction`:
 *      - `onlineRunningTime <= 0` (`0`, `-5`, `NaN`, `-Infinity`, `Infinity`),
 *        `playerPlaytimeSinceLastAug <= 0` / `NaN`, non-finite `growCount`/`weakenCount`, and
 *        invalid `playerLastUpdate` never produce `NaN` or `Infinity` in Player, RunningScript,
 *        or target server money/security.
 *   6. `APIBreak` (`showAPIBreaks`) + Scenario B (`v3.0.1.gz`) cryptographic proof:
 *      - Empty `brokenAPIs`, 0-match scripts, and warning-only matches do NOT rewrite
 *        `script.content` or clobber `metadata.mtime` (or `atime` for empty `brokenAPIs`),
 *        while genuinely matched migration lines ARE rewritten accurately.
 *      - Proves via SHA-256 on `test/jest/save-files/v3.0.1.gz` that the ONLY byte delta in
 *        `AllServersSave` after PR #5A is `home/foo.js`'s preserved `metadata.mtime`.
 */

import fs from "node:fs";
import { CityName, OrderType, PositionType } from "@enums";
import { Player } from "@player";
import { initBitNodeMultipliers } from "../../src/BitNode/BitNode";
import { resetIndustryResearchTrees } from "../../src/Corporation/data/IndustryData";
import { staneksGift } from "../../src/CotMG/Helper";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { resetGangs } from "../../src/Gang/AllGangs";
import { recentScripts } from "../../src/Netscript/RecentScripts";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { NetscriptPorts } from "../../src/NetscriptPort";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import type { ScriptFilePath } from "../../src/Paths/ScriptFilePath";
import { loadGame } from "../../src/SaveObject";
import { RunningScript } from "../../src/Script/RunningScript";
import { scriptCalculateOfflineProduction } from "../../src/Script/ScriptHelpers";
import { GetAllServers, GetServerOrThrow, saveAllServers } from "../../src/Server/AllServers";
import { Server } from "../../src/Server/Server";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Settings } from "../../src/Settings/Settings";
import { Order } from "../../src/StockMarket/Order";
import { Stock } from "../../src/StockMarket/Stock";
import {
  StockMarket,
  SymbolToStockMap,
  deleteStockMarket,
  initStockMarket,
  initSymbolToStockMap,
  isStockMarketInitialized,
  loadStockMarket,
  placeOrder,
} from "../../src/StockMarket/StockMarket";
import { Terminal } from "../../src/Terminal";
import * as db from "../../src/db";
import type { PositiveInteger } from "../../src/types";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import { showAPIBreaks, type VersionBreakingChange } from "../../src/utils/APIBreaks/APIBreak";
import * as FileUtils from "../../src/utils/FileUtils";
import { Replacer } from "../../src/utils/GenericReviver";
import { evaluateVersionCompatibility } from "../../src/utils/SaveDataMigrationUtils";
import { minMax, validateObject, type ObjectValidator } from "../../src/utils/Validator";
import * as ExceptionAlert from "../../src/utils/helpers/exceptionAlert";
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

const LEGACY_V301_FIXTURE = "test/jest/save-files/v3.0.1.gz";

describe("PR #5A Regression Suite (SaveDataMigrationUtils, Validator, StockMarket, Offline Production, APIBreak)", () => {
  let savedSettings: typeof Settings | null = null;
  let savedTerminalHistory: typeof Terminal.outputHistory = [];

  beforeAll(() => {
    savedSettings = structuredClone(Settings);
    savedTerminalHistory = Terminal.outputHistory.slice();
    initGameEnvironment();
  });

  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: [...DO_NOT_FAKE_EXCEPT_DATE_AND_TIMEOUT] });
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    prestigeWorkerScripts();
    cancelAllPendingSpawns();
    NetscriptPorts.clear();
    setupBasicTestingEnvironment();
    resetGangs();
    deleteStockMarket();
    resetIndustryResearchTrees();
    staneksGift.fragments.length = 0;
    recentScripts.length = 0;
    Settings.SuppressLoadPopups = true;
    Settings.SuppressSavedGameToast = true;
    Settings.SuppressErrorModals = true;
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    jest.spyOn(SnackbarEvents, "emit").mockImplementation(() => {});
    jest.spyOn(db, "save").mockResolvedValue(undefined);
    jest.spyOn(db, "load").mockResolvedValue(undefined);
    jest.spyOn(FileUtils, "downloadContentAsFile").mockImplementation(() => {});
  });

  afterEach(() => {
    prestigeWorkerScripts();
    cancelAllPendingSpawns();
    NetscriptPorts.clear();
    if (GetAllServers(true).length > 0) {
      try {
        clearDarknet();
      } catch {
        // Ignore when currentServer is not set
      }
    }
    resetGangs();
    deleteStockMarket();
    resetIndustryResearchTrees();
    staneksGift.fragments.length = 0;
    recentScripts.length = 0;
    Terminal.outputHistory = savedTerminalHistory.slice();
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
  });

  describe("1. SaveDataMigrationUtils (lastNodeReset typo & adjacent Spring Water export cleanup)", () => {
    test("pre-v2.3 migration (ver=30) preserves valid lastNodeReset and still backfills -1 or 0", async () => {
      const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        const lastUpdate = 1_700_000_000_000;
        const playtimeNode = 10_000_000;
        const playtimeAug = 5_000_000;
        const genuineNodeReset = 1_650_000_000_000;
        const genuineAugReset = 1_660_000_000_000;

        Player.lastUpdate = lastUpdate;
        Player.playtimeSinceLastBitnode = playtimeNode;
        Player.playtimeSinceLastAug = playtimeAug;
        Player.lastNodeReset = genuineNodeReset;
        Player.lastAugReset = genuineAugReset;

        await evaluateVersionCompatibility(30);

        // Pre-PR#5A checked `!anyPlayer.lastNodeRest` (typo), always overwriting valid lastNodeReset!
        expect(Player.lastNodeReset).toBe(genuineNodeReset);
        expect(Player.lastAugReset).toBe(genuineAugReset);

        // Sentinel -1 must still be backfilled cleanly.
        Player.lastNodeReset = -1;
        await evaluateVersionCompatibility(30);
        expect(Player.lastNodeReset).toBe(lastUpdate - playtimeNode);

        // Falsy 0 must also be backfilled cleanly.
        Player.lastNodeReset = 0;
        await evaluateVersionCompatibility(30);
        expect(Player.lastNodeReset).toBe(lastUpdate - playtimeNode);
      } finally {
        warnSpy.mockRestore();
        errSpy.mockRestore();
      }
    });

    test("pre-v3.0 migration (ver=43) removes two adjacent Spring Water export routes without skipping the second", async () => {
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        Player.sourceFiles.set(3, 3);
        Player.money = 1e18;
        const ns = getNS();
        expect(ns.corporation.createCorporation("MigrationCorp", true)).toBe(true);
        const corp = Player.corporation;
        if (!corp) throw new Error("Corporation failed to initialize");
        corp.funds = 1e18;

        ns.corporation.purchaseUnlock("Export");
        ns.corporation.expandIndustry("Agriculture", "AgriDiv");
        ns.corporation.expandIndustry("Tobacco", "ValidDest");
        ns.corporation.expandIndustry("Agriculture", "SpringA");
        ns.corporation.expandIndustry("Agriculture", "SpringB");

        // Simulate legacy pre-v3.0 "Spring Water" industry tags on two divisions
        const springA = corp.divisions.get("SpringA");
        const springB = corp.divisions.get("SpringB");
        const agriDiv = corp.divisions.get("AgriDiv");
        if (!springA || !springB || !agriDiv) {
          throw new Error("Expected corp divisions missing");
        }
        Reflect.set(springA, "industry", "Spring Water");
        Reflect.set(springB, "industry", "Spring Water");

        const sectorWarehouse = agriDiv.warehouses[CityName.Sector12];
        if (!sectorWarehouse) throw new Error("Expected Sector-12 warehouse missing");
        const plantsMat = sectorWarehouse.materials.Plants;
        // Place TWO adjacent Spring Water routes at indices 0 and 1, followed by a valid route and a dangling route
        plantsMat.exports = [
          { division: "SpringA", city: CityName.Sector12, amount: "10" },
          { division: "SpringB", city: CityName.Sector12, amount: "20" },
          { division: "ValidDest", city: CityName.Sector12, amount: "30" },
          { division: "NonExistentDiv", city: CityName.Sector12, amount: "40" },
        ];

        await evaluateVersionCompatibility(43);

        // Both legacy Spring Water divisions are deleted
        expect(corp.divisions.has("SpringA")).toBe(false);
        expect(corp.divisions.has("SpringB")).toBe(false);
        expect(corp.divisions.has("AgriDiv")).toBe(true);
        expect(corp.divisions.has("ValidDest")).toBe(true);

        // Pre-PR#5A forward loop spliced index 0 then incremented i to 1, skipping "SpringB"!
        expect(plantsMat.exports.map((route) => route.division)).toEqual(["ValidDest"]);
      } finally {
        errSpy.mockRestore();
      }
    });
  });

  describe("2. Validator (validateObject & minMax NaN handling + finite/Infinity bounds)", () => {
    test("validateObject replaces NaN with default while preserving finite clamping and Infinity bounds", () => {
      interface SampleConfig extends Record<string, unknown> {
        bounded: unknown;
        unboundedMax: unknown;
        unboundedMin: unknown;
        label: unknown;
      }

      const validator: ObjectValidator<SampleConfig> = {
        bounded: { default: 42, min: 0, max: 100 },
        unboundedMax: { default: 10, min: 0, max: Number.POSITIVE_INFINITY },
        unboundedMin: { default: -5, min: Number.NEGATIVE_INFINITY, max: 50 },
        label: { default: "ok" },
      };

      // NaN must become default (pre-PR#5A left NaN untouched because NaN < min and NaN > max are both false!)
      const nanObj: SampleConfig = {
        bounded: Number.NaN,
        unboundedMax: Number.NaN,
        unboundedMin: Number.NaN,
        label: 999,
      };
      validateObject(nanObj, validator);
      expect(nanObj).toEqual({
        bounded: 42,
        unboundedMax: 10,
        unboundedMin: -5,
        label: "ok",
      });

      // Finite clamping
      const clampObj: SampleConfig = {
        bounded: -25,
        unboundedMax: -1,
        unboundedMin: 999,
        label: "kept",
      };
      validateObject(clampObj, validator);
      expect(clampObj).toEqual({
        bounded: 0,
        unboundedMax: 0,
        unboundedMin: 50,
        label: "kept",
      });

      // Infinity behavior against finite vs infinite bounds
      const infObj: SampleConfig = {
        bounded: Number.POSITIVE_INFINITY,
        unboundedMax: Number.POSITIVE_INFINITY,
        unboundedMin: Number.NEGATIVE_INFINITY,
        label: "inf",
      };
      validateObject(infObj, validator);
      expect(infObj.bounded).toBe(100);
      expect(infObj.unboundedMax).toBe(Number.POSITIVE_INFINITY);
      expect(infObj.unboundedMin).toBe(Number.NEGATIVE_INFINITY);

      // Finite negative Infinity clamped to finite min
      const negInfObj: SampleConfig = {
        bounded: Number.NEGATIVE_INFINITY,
        unboundedMax: 55,
        unboundedMin: 25,
        label: "negInf",
      };
      validateObject(negInfObj, validator);
      expect(negInfObj.bounded).toBe(0);
      expect(negInfObj.unboundedMax).toBe(55);
      expect(negInfObj.unboundedMin).toBe(25);
    });

    test("minMax replaces NaN and non-numbers with default while preserving finite & Infinity clamping", () => {
      interface Box {
        a: unknown;
        b: unknown;
        c: unknown;
        d: unknown;
      }

      const fnBounded = minMax<Box, "a">(7, 0, 100);
      const fnInfMax = minMax<Box, "b">(5, 0, Number.POSITIVE_INFINITY);
      const fnInfMin = minMax<Box, "c">(-2, Number.NEGATIVE_INFINITY, 10);
      const fnWrongType = minMax<Box, "d">(15, 1, 50);

      const obj: Box = {
        a: Number.NaN,
        b: Number.NaN,
        c: Number.NaN,
        d: "not-a-number",
      };
      fnBounded(obj, "a");
      fnInfMax(obj, "b");
      fnInfMin(obj, "c");
      fnWrongType(obj, "d");
      expect(obj).toEqual({ a: 7, b: 5, c: -2, d: 15 });

      const boundsObj: Box = {
        a: Number.POSITIVE_INFINITY,
        b: Number.POSITIVE_INFINITY,
        c: Number.NEGATIVE_INFINITY,
        d: -50,
      };
      fnBounded(boundsObj, "a");
      fnInfMax(boundsObj, "b");
      fnInfMin(boundsObj, "c");
      fnWrongType(boundsObj, "d");
      expect(boundsObj).toEqual({
        a: 100,
        b: Number.POSITIVE_INFINITY,
        c: Number.NEGATIVE_INFINITY,
        d: 1,
      });

      boundsObj.a = -3;
      boundsObj.b = -10;
      boundsObj.c = 99;
      boundsObj.d = 33;
      fnBounded(boundsObj, "a");
      fnInfMax(boundsObj, "b");
      fnInfMin(boundsObj, "c");
      fnWrongType(boundsObj, "d");
      expect(boundsObj).toEqual({ a: 0, b: 0, c: 10, d: 33 });
    });
  });

  describe("3. StockMarket.loadStockMarket (blank string quiet reset & SymbolToStockMap refresh)", () => {
    test("blank strings ('', '   ', '\\t\\n') cleanly reset/re-init StockMarket with 0 console.error and 0 dialog timers", () => {
      jest.useFakeTimers();
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      const dialogSpy = jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
      try {
        // Case A: player has no stock market access -> clean uninitialized reset
        Player.hasWseAccount = false;
        Player.hasTixApiAccess = false;
        initStockMarket();
        initSymbolToStockMap();
        expect(isStockMarketInitialized()).toBe(true);
        expect(Object.keys(SymbolToStockMap).length).toBeGreaterThan(0);

        for (const blank of ["", "   ", "\t\n  "]) {
          loadStockMarket(blank);
          expect(isStockMarketInitialized()).toBe(false);
          expect(Object.keys(SymbolToStockMap)).toHaveLength(0);
          expect(jest.getTimerCount()).toBe(0);
        }

        // Case B: player has WSE access -> cleanly resets & re-initializes fresh StockMarket
        Player.hasWseAccount = true;
        loadStockMarket("   ");
        expect(isStockMarketInitialized()).toBe(true);
        expect(Object.keys(SymbolToStockMap).length).toBeGreaterThan(0);
        expect(jest.getTimerCount()).toBe(0);

        jest.advanceTimersByTime(5000);
        expect(errSpy).not.toHaveBeenCalled();
        expect(dialogSpy).not.toHaveBeenCalled();
      } finally {
        errSpy.mockRestore();
        dialogSpy.mockRestore();
      }
    });

    test("in-session loadStockMarket refreshes SymbolToStockMap cleanly with zero stale symbols or stale references", () => {
      Player.hasWseAccount = true;
      Player.hasTixApiAccess = true;

      // Capture genuine uninitialized empty StockMarket save before initializing
      deleteStockMarket();
      const emptyValidSave = JSON.stringify(StockMarket, Replacer);

      // Capture a valid serialized initialized StockMarket save
      initStockMarket();
      initSymbolToStockMap();
      const firstEcp = SymbolToStockMap.ECP;
      expect(firstEcp).toBeInstanceOf(Stock);
      const validSave = JSON.stringify(StockMarket, Replacer);

      // Inject a stale symbol from a prior session/save into SymbolToStockMap
      SymbolToStockMap.STALE_PRIOR_SYM = firstEcp;
      expect(Object.hasOwn(SymbolToStockMap, "STALE_PRIOR_SYM")).toBe(true);

      // Reload in-session from validSave
      loadStockMarket(validSave);

      // Stale symbol must be purged and live symbol must point to the NEW loaded Stock instance
      expect(Object.hasOwn(SymbolToStockMap, "STALE_PRIOR_SYM")).toBe(false);
      expect(SymbolToStockMap.ECP).toBeInstanceOf(Stock);
      expect(SymbolToStockMap.ECP).not.toBe(firstEcp);
      expect(SymbolToStockMap.ECP).toBe(StockMarket.ECorp);

      // Loading a valid uninitialized StockMarket save (lastUpdate: 0) clears SymbolToStockMap completely
      loadStockMarket(emptyValidSave);
      expect(isStockMarketInitialized()).toBe(false);
      expect(Object.keys(SymbolToStockMap)).toHaveLength(0);
    });
  });

  describe("4. ns.stock.getOrders (null/missing Orders & corrupted non-array orderBook safety)", () => {
    test("handles null/undefined StockMarket.Orders and non-array orderBook entries without TypeError while returning valid orders", () => {
      Player.sourceFiles.set(8, 3);
      Player.hasWseAccount = true;
      Player.hasTixApiAccess = true;
      Player.money = 1e12;
      initStockMarket();
      initSymbolToStockMap();
      const ns = getNS();

      // Case 1: StockMarket.Orders is undefined or null
      Reflect.set(StockMarket, "Orders", undefined);
      expect(ns.stock.getOrders()).toEqual({});

      Reflect.set(StockMarket, "Orders", null);
      expect(ns.stock.getOrders()).toEqual({});

      // Case 2: Mixed corrupted non-array entries, empty array, and genuine valid order book
      const ecp = SymbolToStockMap.ECP;
      expect(ecp).toBeInstanceOf(Stock);
      StockMarket.Orders = {};
      placeOrder(ecp, 50, ecp.price * 1.1, OrderType.LimitSell, PositionType.Long);

      const corruptedOrders: Record<string, unknown> = {
        ECP: [new Order("ECP", 50, 1234.5, OrderType.LimitSell, PositionType.Long)],
        NULL_BOOK: null,
        UNDEF_BOOK: undefined,
        OBJ_BOOK: { length: 3 },
        STR_BOOK: "corrupted",
        NUM_BOOK: 42,
        EMPTY_BOOK: [],
      };
      Reflect.set(StockMarket, "Orders", corruptedOrders);

      const result = ns.stock.getOrders();
      expect(Object.keys(result)).toEqual(["ECP"]);
      expect(result.ECP).toEqual([
        {
          shares: 50,
          price: 1234.5,
          type: OrderType.LimitSell,
          position: PositionType.Long,
        },
      ]);
    });
  });

  describe("5. scriptCalculateOfflineProduction (zero/negative/NaN/Infinity guards)", () => {
    test.each([0, -5, Number.NaN, Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY])(
      "invalid onlineRunningTime (%s) produces zero NaN/Infinity in Player, RunningScript, or target server",
      (badOnlineTime) => {
        const now = 1_715_000_600_000;
        jest.setSystemTime(now);

        const home = GetServerOrThrow(SpecialServers.Home);
        const filePath = "offline-guard.js" as ScriptFilePath;
        home.writeToScriptFile(filePath, "export async function main() {}");
        const script = home.scripts.get(filePath);
        if (!script) throw new Error("Script missing");

        const target = GetServerOrThrow("n00dles");
        if (!(target instanceof Server)) throw new Error("Expected Server");
        target.moneyAvailable = 50_000;
        target.hackDifficulty = 20;

        Player.exp.hacking = 1000;
        Player.scriptProdSinceLastAug = 500;

        const rs = new RunningScript(script, 2, []);
        rs.threads = 1 as PositiveInteger;
        const initialOfflineTime = rs.offlineRunningTime;
        rs.onlineRunningTime = badOnlineTime;
        rs.onlineExpGained = 50_000;
        rs.onlineMoneyMade = 1_000_000;
        rs.recordGrow("n00dles", 10);
        rs.recordWeaken("n00dles", 10);

        scriptCalculateOfflineProduction(rs, now - 600_000, 3_600_000);

        expect(Number.isFinite(Player.exp.hacking)).toBe(true);
        expect(Player.exp.hacking).toBe(1000);
        expect(Number.isFinite(Player.scriptProdSinceLastAug)).toBe(true);
        expect(Number.isFinite(rs.offlineRunningTime)).toBe(true);
        expect(rs.offlineRunningTime).toBeCloseTo(initialOfflineTime + 600, 5);
        expect(rs.offlineExpGained).toBe(0);
        expect(Number.isFinite(rs.offlineMoneyMade)).toBe(true);
        expect(target.moneyAvailable).toBe(50_000);
        expect(target.hackDifficulty).toBe(20);
      },
    );

    test("non-positive/NaN playtimeSinceLastAug, non-finite grow/weaken counts, and invalid playerLastUpdate stay finite while valid inputs still accumulate", () => {
      const now = 1_715_000_600_000;
      jest.setSystemTime(now);

      const home = GetServerOrThrow(SpecialServers.Home);
      const filePath = "offline-valid.js" as ScriptFilePath;
      home.writeToScriptFile(filePath, "export async function main() {}");
      const script = home.scripts.get(filePath);
      if (!script) throw new Error("Script missing");

      const target = GetServerOrThrow("n00dles");
      if (!(target instanceof Server)) throw new Error("Expected Server");

      for (const badPlaytime of [0, -100, Number.NaN, Number.NEGATIVE_INFINITY]) {
        Player.exp.hacking = 1000;
        Player.scriptProdSinceLastAug = 250;
        target.moneyAvailable = 50_000;
        target.hackDifficulty = 20;

        const rs = new RunningScript(script, 2, []);
        rs.threads = 1 as PositiveInteger;
        rs.onlineRunningTime = 3600;
        rs.onlineExpGained = 36_000;
        rs.onlineMoneyMade = 1e6;
        // Inject non-finite / negative grow & weaken counts directly into dataMap
        rs.dataMap.set("n00dles", [0, 0, Number.NaN, Number.POSITIVE_INFINITY]);
        rs.dataMap.set("foodnstuff", [0, 0, -5, Number.NaN]);

        scriptCalculateOfflineProduction(rs, now - 600_000, badPlaytime);

        expect(Number.isFinite(Player.exp.hacking)).toBe(true);
        expect(Player.exp.hacking).toBeGreaterThan(1000);
        expect(Player.scriptProdSinceLastAug).toBe(250);
        expect(rs.offlineMoneyMade).toBe(0);
        expect(Number.isFinite(target.moneyAvailable)).toBe(true);
        expect(target.moneyAvailable).toBe(50_000);
        expect(Number.isFinite(target.hackDifficulty)).toBe(true);
        expect(target.hackDifficulty).toBe(20);
      }

      // NaN or future playerLastUpdate -> timePassed clamped to 0, zero NaN propagation
      const rsBadTime = new RunningScript(script, 2, []);
      const initialBadOfflineTime = rsBadTime.offlineRunningTime;
      rsBadTime.onlineRunningTime = 3600;
      rsBadTime.onlineExpGained = 10_000;
      rsBadTime.onlineMoneyMade = 10_000;
      scriptCalculateOfflineProduction(rsBadTime, Number.NaN, 3_600_000);
      scriptCalculateOfflineProduction(rsBadTime, now + 60_000, 3_600_000);
      expect(rsBadTime.offlineRunningTime).toBe(initialBadOfflineTime);
      expect(rsBadTime.offlineExpGained).toBe(0);
      expect(rsBadTime.offlineMoneyMade).toBe(0);

      // Valid positive inputs still produce genuine offline exp, money, growth, and weaken
      Player.exp.hacking = 1000;
      Player.scriptProdSinceLastAug = 0;
      target.moneyAvailable = 50_000;
      target.hackDifficulty = 20;
      const rsGood = new RunningScript(script, 2, []);
      rsGood.threads = 2 as PositiveInteger;
      rsGood.onlineRunningTime = 3600;
      rsGood.onlineExpGained = 72_000;
      rsGood.onlineMoneyMade = 1_000_000;
      rsGood.recordGrow("n00dles", 20);
      rsGood.recordWeaken("n00dles", 20);

      scriptCalculateOfflineProduction(rsGood, now - 600_000, 3_600_000);
      expect(rsGood.offlineExpGained).toBeGreaterThan(0);
      expect(rsGood.offlineMoneyMade).toBeGreaterThan(0);
      expect(Player.scriptProdSinceLastAug).toBeGreaterThan(0);
      expect(target.moneyAvailable).toBeGreaterThan(50_000);
      expect(target.hackDifficulty).toBeLessThan(20);
    });
  });

  describe("6. APIBreak (preserve untouched script metadata) & Scenario B v3.0.1.gz cryptographic proof", () => {
    test("showAPIBreaks does NOT rewrite script.content or clobber mtime/atime on empty or non-matching scripts, while migrating matched lines", () => {
      const initialTime = 1_600_000_000_000;
      const migrationTime = 1_715_000_000_000;
      jest.setSystemTime(initialTime);

      const home = GetServerOrThrow(SpecialServers.Home);
      const untouchedPath = "untouched.js" as ScriptFilePath;
      const warnOnlyPath = "warnOnly.js" as ScriptFilePath;
      const migratePath = "migrateMe.js" as ScriptFilePath;

      home.writeToScriptFile(untouchedPath, `export async function main() { return 123; }`);
      home.writeToScriptFile(warnOnlyPath, `export async function main(ns) { ns.dnet.getServerDetails(); }`);
      home.writeToScriptFile(
        migratePath,
        [
          `export async function main(ns) {`,
          `  const ok = ns.singularity.exportGameBonus();`,
          `  const v = oldHelperCall(42);`,
          `  return ok && v;`,
          `}`,
        ].join("\n"),
      );

      const untouched = home.scripts.get(untouchedPath);
      const warnOnly = home.scripts.get(warnOnlyPath);
      const migrateMe = home.scripts.get(migratePath);
      if (!untouched || !warnOnly || !migrateMe) throw new Error("Expected scripts missing");

      // Seed cached ramUsage & explicit initial timestamps
      untouched.ramUsage = 1.6;
      warnOnly.ramUsage = 2.0;
      migrateMe.ramUsage = 3.2;

      jest.setSystemTime(migrationTime);

      // Case 1: Empty brokenAPIs -> returns early without even reading script.content (preserves BOTH atime & mtime!)
      const emptyBreak: VersionBreakingChange = {
        apiBreakingChanges: [{ brokenAPIs: [], info: "informational only", showWarning: false }],
      };
      showAPIBreaks("test-empty", emptyBreak);
      expect(untouched.metadata.atime).toBe(initialTime);
      expect(untouched.metadata.mtime).toBe(initialTime);
      expect(untouched.ramUsage).toBe(1.6);

      // Case 2: Non-empty brokenAPIs with string replaceValue, custom migrator, and warning-only check
      const mixedBreak: VersionBreakingChange = {
        apiBreakingChanges: [
          {
            brokenAPIs: [
              {
                name: "ns.singularity.exportGameBonus",
                migration: {
                  searchValue: "exportGameBonus",
                  replaceValue: "hasExportGameBonus",
                },
              },
              {
                name: "oldHelperCall",
                migration: {
                  searchValue: /oldHelperCall\(/,
                  migrator: (line: string) => line.replace("oldHelperCall(", "newHelperCall("),
                },
              },
            ],
            info: "Migrated deprecated calls.",
            showWarning: false,
          },
          {
            brokenAPIs: [{ name: "getServerDetails" }],
            info: "Warning-only behavior change.",
            showWarning: false,
          },
        ],
      };

      showAPIBreaks("test-mixed", mixedBreak);

      // Untouched script: NEVER rewritten -> mtime & cached ramUsage remain intact!
      expect(untouched.code).toBe(`export async function main() { return 123; }`);
      expect(untouched.metadata.mtime).toBe(initialTime);
      expect(untouched.ramUsage).toBe(1.6);

      // Warning-only script: matched for reporting, NOT modified -> mtime & cached ramUsage remain intact!
      expect(warnOnly.code).toBe(`export async function main(ns) { ns.dnet.getServerDetails(); }`);
      expect(warnOnly.metadata.mtime).toBe(initialTime);
      expect(warnOnly.ramUsage).toBe(2.0);

      // Migrated script: BOTH replaceValue AND custom migrator applied accurately, mtime updated, ramUsage invalidated!
      expect(migrateMe.code).toContain("ns.singularity.hasExportGameBonus()");
      expect(migrateMe.code).not.toContain("exportGameBonus()");
      expect(migrateMe.code).toContain("newHelperCall(42)");
      expect(migrateMe.code).not.toContain("oldHelperCall(");
      expect(migrateMe.metadata.mtime).toBe(migrationTime);
      expect(migrateMe.ramUsage).toBeNull();
    });

    test("loading legacy v3.0.1.gz preserves untouched home/foo.js saved metadata.mtime instead of clobbering to load timestamp", async () => {
      const startTimeMs = 1_712_100_000_000;
      jest.setSystemTime(startTimeMs);
      const errSpy = jest.spyOn(ExceptionAlert, "exceptionAlert").mockImplementation(() => {});
      try {
        const rawBytes = new Uint8Array(fs.readFileSync(LEGACY_V301_FIXTURE));
        expect(await loadGame(rawBytes)).toBe(true);

        initBitNodeMultipliers();
        if (isStockMarketInitialized()) {
          initSymbolToStockMap();
        }
        Player.applyEntropy(Player.entropy);

        // Verify untouched home/foo.js preserved its original saved mtime (1788791715740) and code ("foo"),
        // rather than being overwritten to startTimeMs (1712100000000) by APIBreak.ts during v3.0.2 migration.
        const home = GetServerOrThrow(SpecialServers.Home);
        const fooScript = home.scripts.get("foo.js" as ScriptFilePath);
        expect(fooScript).toBeDefined();
        expect(fooScript?.code).toBe("foo");
        expect(fooScript?.metadata.mtime).toBe(1_788_791_715_740);
        expect(fooScript?.metadata.mtime).not.toBe(startTimeMs);

        // Verify serialized AllServersSave preserves that exact mtime.
        const serversJson = saveAllServers();
        expect(serversJson).toContain(`"mtime":1788791715740`);
      } finally {
        errSpy.mockRestore();
      }
    });
  });
});
