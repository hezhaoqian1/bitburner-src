/**
 * Save Migration Bug #1.2 Regression Suite: `ver < 44` Spring Water deletion & refund.
 *
 * Reproduces and verifies all defects in the `ver < 44` corporation migration block of
 * `src/utils/SaveDataMigrationUtils.ts`:
 *   1. `corporation.numberOfOfficesAndWarehouses` leak when Spring Water divisions are deleted
 *      (causing permanent valuation inflation until a full reload).
 *   2. Fractional (`1.5`, `2.5`), `Infinity`, or huge (`>= 2**32` / `20000`) `warehouse.level`
 *      crashing `upgradeWarehouseCost(1, warehouse.level - 1)` with `RangeError: Invalid array length`
 *      or overflowing to `Infinity`.
 *   3. Corrupt / non-finite (`NaN`, `Infinity`, `-Infinity`, negative `marketPrice`, sum overflow)
 *      intermediate refund terms or corrupt `corporation.funds` silently dropping the entire refund
 *      via `Corporation.gainFunds()` or leaving `corporation.funds` non-finite.
 *   4. Nullish / missing container fields (`corporation.divisions`, `corporation.upgrades`,
 *      `corporation.unlocks`, `division.offices`, `division.warehouses`, `warehouse.materials`,
 *      `material.exports`, or null entries) crashing the `ver < 44` migration with `TypeError`.
 *   5. End-to-end `loadGame()` migration of a pre-v3 (`ver = 43`) gzipped save with Spring Water
 *      divisions, verifying exact refund, export cleanup, and zero `numberOfOfficesAndWarehouses` leak.
 */

import fs from "node:fs";
import zlib from "node:zlib";
import { CityName } from "@enums";
import { Player } from "@player";
import * as CorporationActions from "../../src/Corporation/Actions";
import { upgradeWarehouseCost } from "../../src/Corporation/Actions";
import { Corporation } from "../../src/Corporation/Corporation";
import { officeInitialCost, officeInitialSize, warehouseInitialCost } from "../../src/Corporation/data/Constants";
import { resetIndustryResearchTrees } from "../../src/Corporation/data/IndustryData";
import { calculateOfficeSizeUpgradeCost, calculateUpgradeCost } from "../../src/Corporation/helpers";
import { staneksGift } from "../../src/CotMG/Helper";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { resetGangs } from "../../src/Gang/AllGangs";
import { recentScripts } from "../../src/Netscript/RecentScripts";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { NetscriptPorts } from "../../src/NetscriptPort";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { loadGame } from "../../src/SaveObject";
import { GetAllServers } from "../../src/Server/AllServers";
import { Settings } from "../../src/Settings/Settings";
import { deleteStockMarket } from "../../src/StockMarket/StockMarket";
import { Terminal } from "../../src/Terminal";
import * as db from "../../src/db";
import type { PositiveInteger } from "../../src/types";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import * as FileUtils from "../../src/utils/FileUtils";
import { Replacer, Reviver } from "../../src/utils/GenericReviver";
import { evaluateVersionCompatibility } from "../../src/utils/SaveDataMigrationUtils";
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

const V281_SAVE_FIXTURE = "test/jest/save-files/v2.8.1.gz";

function asRecord(target: object): Record<string, unknown> {
  return target as unknown as Record<string, unknown>;
}

function resetCorporationForTest(): void {
  Player.corporation = null;
  resetIndustryResearchTrees();
}

function createCorpForTest(initialFunds = 1e18): Corporation {
  resetCorporationForTest();
  Player.sourceFiles.set(3, 3);
  Player.money = 1e18;
  const ns = getNS();
  expect(ns.corporation.createCorporation("SpringWaterMigrationCorp", true)).toBe(true);
  const corp = Player.corporation;
  if (!corp) {
    throw new Error("Corporation failed to initialize");
  }
  corp.funds = initialFunds;
  return corp;
}

describe("Save Migration Bug #1.2: ver < 44 Spring Water deletion, office/warehouse count leak, warehouse.level crash & non-finite refund guard", () => {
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
    jest.spyOn(db, "load").mockResolvedValue(new Uint8Array([1]));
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

  test("1. valid Spring Water migration preserves exact refund, decrements numberOfOfficesAndWarehouses, and matches reloaded valuation", async () => {
    const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const corp = createCorpForTest(1e18);
    const ns = getNS();

    // Non-Spring Water division: 2 offices + 2 warehouses = 4
    ns.corporation.expandIndustry("Agriculture", "AgriDiv");
    ns.corporation.expandCity("AgriDiv", CityName.Aevum);
    ns.corporation.purchaseWarehouse("AgriDiv", CityName.Aevum);

    // SpringA: 3 offices + 2 warehouses = 5 (intentionally omit Volhaven warehouse)
    ns.corporation.expandIndustry("Agriculture", "SpringA");
    ns.corporation.expandCity("SpringA", CityName.Aevum);
    ns.corporation.expandCity("SpringA", CityName.Volhaven);
    ns.corporation.purchaseWarehouse("SpringA", CityName.Aevum);
    ns.corporation.upgradeOfficeSize("SpringA", CityName.Sector12, 6); // size 3 -> 9
    ns.corporation.upgradeOfficeSize("SpringA", CityName.Aevum, 3); // size 3 -> 6
    ns.corporation.upgradeWarehouse("SpringA", CityName.Sector12, 3); // level 1 -> 4
    ns.corporation.upgradeWarehouse("SpringA", CityName.Aevum, 1); // level 1 -> 2

    // SpringB: 1 office + 1 warehouse = 2 (no upgrades)
    ns.corporation.expandIndustry("Agriculture", "SpringB");

    const springA = corp.divisions.get("SpringA");
    const springB = corp.divisions.get("SpringB");
    if (!springA || !springB) {
      throw new Error("Expected Spring Water divisions missing");
    }
    Reflect.set(springA, "industry", "Spring Water");
    Reflect.set(springB, "industry", "Spring Water");

    const s12Warehouse = springA.warehouses[CityName.Sector12];
    const aevumWarehouse = springA.warehouses[CityName.Aevum];
    if (!s12Warehouse || !aevumWarehouse) {
      throw new Error("Expected SpringA warehouses missing");
    }
    s12Warehouse.materials.Plants.stored = 120;
    s12Warehouse.materials.Plants.marketPrice = 1500;
    s12Warehouse.materials.Hardware.stored = 40;
    s12Warehouse.materials.Hardware.marketPrice = 2500;
    aevumWarehouse.materials.Water.stored = 75;
    aevumWarehouse.materials.Water.marketPrice = 400;

    // Also include legacy DreamSense upgrade and VeChain unlock
    asRecord(corp.upgrades).DreamSense = { level: 2, value: 1 };
    (corp.unlocks as Set<string>).add("VeChain");

    expect(corp.numberOfOfficesAndWarehouses).toBe(11);

    const fundsBeforeMigration = 500e9;
    corp.funds = fundsBeforeMigration;

    const expectedDreamSenseRefund = calculateUpgradeCost(4e9, 1.1, 0, 2 as PositiveInteger);
    const expectedSpringARefund =
      10e9 +
      2 * officeInitialCost +
      calculateOfficeSizeUpgradeCost(officeInitialSize, 6 as PositiveInteger) +
      calculateOfficeSizeUpgradeCost(officeInitialSize, 3 as PositiveInteger) +
      warehouseInitialCost +
      upgradeWarehouseCost(1, 3) +
      upgradeWarehouseCost(1, 1) +
      120 * 1500 +
      40 * 2500 +
      75 * 400;
    const expectedSpringBRefund = 10e9;
    const expectedVeChainRefund = 10e9;
    const expectedFundsAfter =
      fundsBeforeMigration +
      expectedDreamSenseRefund +
      expectedSpringARefund +
      expectedSpringBRefund +
      expectedVeChainRefund;

    await evaluateVersionCompatibility(43);

    expect(corp.divisions.has("SpringA")).toBe(false);
    expect(corp.divisions.has("SpringB")).toBe(false);
    expect(corp.divisions.has("AgriDiv")).toBe(true);
    expect("DreamSense" in corp.upgrades).toBe(false);
    expect((corp.unlocks as Set<string>).has("VeChain")).toBe(false);
    expect(corp.funds).toBe(expectedFundsAfter);

    // Must decrement by SpringA (5) + SpringB (2) = 7 -> remaining 4 for AgriDiv
    expect(corp.numberOfOfficesAndWarehouses).toBe(4);

    // Valuation and count must match a freshly serialized + revived Corporation
    const revived: unknown = JSON.parse(JSON.stringify(corp, Replacer), Reviver);
    expect(revived).toBeInstanceOf(Corporation);
    if (revived instanceof Corporation) {
      expect(revived.numberOfOfficesAndWarehouses).toBe(4);
      expect(corp.numberOfOfficesAndWarehouses).toBe(revived.numberOfOfficesAndWarehouses);
      expect(corp.determineCycleValuation()).toBe(revived.determineCycleValuation());
    }

    expect(errSpy).not.toHaveBeenCalled();
  });

  test("2a. fractional warehouse.level (2.5 and 1.5) does not throw RangeError and refunds full integer upgrades", async () => {
    const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const corp = createCorpForTest(1e18);
    const ns = getNS();

    ns.corporation.expandIndustry("Agriculture", "AgriKeep");
    ns.corporation.expandIndustry("Agriculture", "SpringFrac");
    ns.corporation.expandCity("SpringFrac", CityName.Aevum);
    ns.corporation.purchaseWarehouse("SpringFrac", CityName.Aevum);

    const springDiv = corp.divisions.get("SpringFrac");
    if (!springDiv) {
      throw new Error("Expected SpringFrac division missing");
    }
    Reflect.set(springDiv, "industry", "Spring Water");

    const s12Wh = springDiv.warehouses[CityName.Sector12];
    const aevumWh = springDiv.warehouses[CityName.Aevum];
    if (!s12Wh || !aevumWh) {
      throw new Error("Expected SpringFrac warehouses missing");
    }
    // Fractional levels previously threw RangeError: Invalid array length in Array(level - 1)
    s12Wh.level = 2.5;
    aevumWh.level = 1.5;

    const fundsBefore = 250e9;
    corp.funds = fundsBefore;

    await evaluateVersionCompatibility(43);

    // Base 10e9 + Aevum office (4e9) + Aevum warehouse (5e9) + floor(2.5)-1 = 1 upgrade on S12 + 0 on Aevum
    const expectedRefund = 10e9 + officeInitialCost + warehouseInitialCost + upgradeWarehouseCost(1, 1);
    expect(corp.divisions.has("SpringFrac")).toBe(false);
    expect(corp.numberOfOfficesAndWarehouses).toBe(2);
    expect(corp.funds).toBe(fundsBefore + expectedRefund);
    expect(errSpy).not.toHaveBeenCalled();
  });

  test("2b. negative, zero, NaN, Infinity, and huge warehouse.level values never throw RangeError/OOM or drop valid refunds", async () => {
    const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const corp = createCorpForTest(1e18);
    const ns = getNS();

    ns.corporation.expandIndustry("Agriculture", "AgriKeep");
    ns.corporation.expandIndustry("Agriculture", "SpringBadLevels");
    const extraCities = [
      CityName.Aevum,
      CityName.Chongqing,
      CityName.Ishima,
      CityName.NewTokyo,
      CityName.Volhaven,
    ] as const;
    for (const city of extraCities) {
      ns.corporation.expandCity("SpringBadLevels", city);
      ns.corporation.purchaseWarehouse("SpringBadLevels", city);
    }

    const springDiv = corp.divisions.get("SpringBadLevels");
    if (!springDiv) {
      throw new Error("Expected SpringBadLevels division missing");
    }
    Reflect.set(springDiv, "industry", "Spring Water");

    const s12Wh = springDiv.warehouses[CityName.Sector12];
    const aevumWh = springDiv.warehouses[CityName.Aevum];
    const chongqingWh = springDiv.warehouses[CityName.Chongqing];
    const ishimaWh = springDiv.warehouses[CityName.Ishima];
    const newTokyoWh = springDiv.warehouses[CityName.NewTokyo];
    const volhavenWh = springDiv.warehouses[CityName.Volhaven];
    if (!s12Wh || !aevumWh || !chongqingWh || !ishimaWh || !newTokyoWh || !volhavenWh) {
      throw new Error("Expected all 6 city warehouses on SpringBadLevels");
    }

    s12Wh.level = Number.POSITIVE_INFINITY; // Previously threw RangeError
    aevumWh.level = 5_000_000_000; // > 2**32: previously threw RangeError
    chongqingWh.level = 20_000; // Previously returned Infinity, dropping entire refund
    ishimaWh.level = Number.NaN;
    newTokyoWh.level = -7.5;
    volhavenWh.level = 3; // Valid integer level -> must still be refunded!

    volhavenWh.materials.Water.stored = 50;
    volhavenWh.materials.Water.marketPrice = 200;

    const fundsBefore = 300e9;
    corp.funds = fundsBefore;

    await evaluateVersionCompatibility(43);

    const expectedRefund =
      10e9 + 5 * officeInitialCost + 5 * warehouseInitialCost + upgradeWarehouseCost(1, 2) + 50 * 200;

    expect(corp.divisions.has("SpringBadLevels")).toBe(false);
    expect(corp.numberOfOfficesAndWarehouses).toBe(2);
    expect(Number.isFinite(corp.funds)).toBe(true);
    expect(corp.funds).toBe(fundsBefore + expectedRefund);
    expect(errSpy).not.toHaveBeenCalled();
  });

  test("3a. corrupt material stored/marketPrice (NaN, Infinity, overflow, negative price) does not drop valid refund or deduct funds", async () => {
    const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const corp = createCorpForTest(1e18);
    const ns = getNS();

    ns.corporation.expandIndustry("Agriculture", "SpringCorruptMats");
    ns.corporation.upgradeOfficeSize("SpringCorruptMats", CityName.Sector12, 3); // size 3 -> 6
    ns.corporation.upgradeWarehouse("SpringCorruptMats", CityName.Sector12, 2); // level 1 -> 3

    const springDiv = corp.divisions.get("SpringCorruptMats");
    if (!springDiv) {
      throw new Error("Expected SpringCorruptMats division missing");
    }
    Reflect.set(springDiv, "industry", "Spring Water");

    const wh = springDiv.warehouses[CityName.Sector12];
    if (!wh) {
      throw new Error("Expected Sector-12 warehouse missing");
    }

    // Valid material
    wh.materials.Water.stored = 25;
    wh.materials.Water.marketPrice = 400; // +10_000

    // Corrupt materials that previously poisoned refund to NaN / Infinity or subtracted funds
    wh.materials.Plants.stored = Number.NaN; // NaN <= 0 is false!
    wh.materials.Plants.marketPrice = 500;
    wh.materials.Food.stored = 10;
    wh.materials.Food.marketPrice = Number.NaN;
    wh.materials.Hardware.stored = Number.POSITIVE_INFINITY;
    wh.materials.Hardware.marketPrice = 100;
    wh.materials.Robots.stored = 10;
    wh.materials.Robots.marketPrice = Number.POSITIVE_INFINITY;
    wh.materials["AI Cores"].stored = 1e200;
    wh.materials["AI Cores"].marketPrice = 1e200; // Product overflows to Infinity
    wh.materials.Chemicals.stored = 1000;
    wh.materials.Chemicals.marketPrice = -1e9; // Negative marketPrice must not reduce refund

    const fundsBefore = 120e9;
    corp.funds = fundsBefore;

    await evaluateVersionCompatibility(43);

    const expectedRefund =
      10e9 +
      calculateOfficeSizeUpgradeCost(officeInitialSize, 3 as PositiveInteger) +
      upgradeWarehouseCost(1, 2) +
      25 * 400;

    expect(corp.divisions.has("SpringCorruptMats")).toBe(false);
    expect(Number.isFinite(corp.funds)).toBe(true);
    expect(corp.funds).toBe(fundsBefore + expectedRefund);
    expect(corp.numberOfOfficesAndWarehouses).toBe(0);
    expect(errSpy).not.toHaveBeenCalled();
  });

  test("3b. huge/non-finite office.size, summing overflow, non-finite corp.funds, and corrupt DreamSense never drop refunds or leave non-finite funds", async () => {
    const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});

    // Part 1: non-finite Infinity/NaN office.size + corrupt DreamSense alongside valid upgrades never drop valid refunds
    const corp = createCorpForTest(1e18);
    const ns = getNS();
    ns.corporation.expandIndustry("Agriculture", "SpringBadOffices");
    ns.corporation.expandCity("SpringBadOffices", CityName.Volhaven);
    ns.corporation.expandCity("SpringBadOffices", CityName.Ishima);
    ns.corporation.upgradeOfficeSize("SpringBadOffices", CityName.Ishima, 3);

    const springDiv = corp.divisions.get("SpringBadOffices");
    if (!springDiv) {
      throw new Error("Expected SpringBadOffices division missing");
    }
    Reflect.set(springDiv, "industry", "Spring Water");

    const s12Office = springDiv.offices[CityName.Sector12];
    const volhavenOffice = springDiv.offices[CityName.Volhaven];
    if (!s12Office || !volhavenOffice) {
      throw new Error("Expected offices missing");
    }
    s12Office.size = Number.POSITIVE_INFINITY;
    volhavenOffice.size = Number.NaN;

    asRecord(corp.upgrades).DreamSense = { level: -5, value: 1 };

    const fundsBefore = 200e9;
    corp.funds = fundsBefore;

    await evaluateVersionCompatibility(43);

    const expectedRefund =
      10e9 + 2 * officeInitialCost + calculateOfficeSizeUpgradeCost(officeInitialSize, 3 as PositiveInteger);

    expect(corp.divisions.has("SpringBadOffices")).toBe(false);
    expect("DreamSense" in corp.upgrades).toBe(false);
    expect(corp.funds).toBe(fundsBefore + expectedRefund);
    expect(corp.numberOfOfficesAndWarehouses).toBe(0);
    expect(errSpy).not.toHaveBeenCalled();

    // Part 1b: huge finite office.size overflowing calculateOfficeSizeUpgradeCost to +Infinity saturates to Number.MAX_VALUE
    corp.funds = 1e18;
    ns.corporation.expandIndustry("Agriculture", "SpringHugeFiniteOffice");
    ns.corporation.expandCity("SpringHugeFiniteOffice", CityName.Aevum);
    const hugeOfficeDiv = corp.divisions.get("SpringHugeFiniteOffice");
    if (!hugeOfficeDiv) {
      throw new Error("Expected SpringHugeFiniteOffice division missing");
    }
    Reflect.set(hugeOfficeDiv, "industry", "Spring Water");
    const aevumOffice = hugeOfficeDiv.offices[CityName.Aevum];
    if (!aevumOffice) {
      throw new Error("Expected Aevum office missing");
    }
    aevumOffice.size = 100_000;
    corp.funds = 200e9;
    corp.totalAssets = 200e9;

    await evaluateVersionCompatibility(43);

    expect(corp.divisions.has("SpringHugeFiniteOffice")).toBe(false);
    expect(corp.funds).toBe(Number.MAX_VALUE);
    expect(Number.isFinite(corp.totalAssets)).toBe(true);
    expect(corp.numberOfOfficesAndWarehouses).toBe(0);
    expect(errSpy).not.toHaveBeenCalled();

    // Part 2: two individually finite materials summing to Infinity + corp.funds near MAX_VALUE
    ns.corporation.expandIndustry("Agriculture", "SpringOverflow");
    const overflowDiv = corp.divisions.get("SpringOverflow");
    if (!overflowDiv) {
      throw new Error("Expected SpringOverflow division missing");
    }
    Reflect.set(overflowDiv, "industry", "Spring Water");
    const overflowWh = overflowDiv.warehouses[CityName.Sector12];
    if (!overflowWh) {
      throw new Error("Expected overflow warehouse missing");
    }
    overflowWh.materials.Water.stored = 1e154;
    overflowWh.materials.Water.marketPrice = 1e154; // 1e308 (finite)
    overflowWh.materials.Plants.stored = 1e154;
    overflowWh.materials.Plants.marketPrice = 1e154; // +1e308 overflows refund to Infinity

    corp.funds = 1.5e308;
    corp.totalAssets = 1.5e308;

    await evaluateVersionCompatibility(43);

    expect(corp.divisions.has("SpringOverflow")).toBe(false);
    expect(Number.isFinite(corp.funds)).toBe(true);
    expect(Number.isFinite(corp.totalAssets)).toBe(true);
    expect(corp.funds).toBeGreaterThanOrEqual(1.5e308);
    expect(errSpy).not.toHaveBeenCalled();

    // Part 3: pre-existing NaN / Infinity corp.funds recovers to finite refund
    for (const corruptFunds of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      corp.funds = 1e18;
      ns.corporation.expandIndustry("Agriculture", "SpringRecoverFunds");
      const recoverDiv = corp.divisions.get("SpringRecoverFunds");
      if (!recoverDiv) {
        throw new Error("Expected SpringRecoverFunds division missing");
      }
      Reflect.set(recoverDiv, "industry", "Spring Water");
      corp.funds = corruptFunds;
      corp.totalAssets = corruptFunds;

      await evaluateVersionCompatibility(43);

      expect(corp.divisions.has("SpringRecoverFunds")).toBe(false);
      expect(Number.isFinite(corp.funds)).toBe(true);
      expect(corp.funds).toBe(10e9);
      expect(Number.isFinite(corp.totalAssets)).toBe(true);
      expect(errSpy).not.toHaveBeenCalled();
    }
  });

  test("4. nullish/missing divisions, offices, warehouses, materials, exports, upgrades, and unlocks never crash ver < 44", async () => {
    const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const corp = createCorpForTest(1e18);
    const ns = getNS();

    ns.corporation.purchaseUnlock("Export");
    ns.corporation.expandIndustry("Agriculture", "AgriNormal");
    ns.corporation.expandIndustry("Tobacco", "ValidDest");
    ns.corporation.expandIndustry("Agriculture", "SpringNullContainers");
    ns.corporation.expandIndustry("Agriculture", "SpringNullEntries");
    ns.corporation.expandIndustry("Agriculture", "AgriNullContainers");

    const agriNormal = corp.divisions.get("AgriNormal");
    const springNullContainers = corp.divisions.get("SpringNullContainers");
    const springNullEntries = corp.divisions.get("SpringNullEntries");
    const agriNullContainers = corp.divisions.get("AgriNullContainers");
    if (!agriNormal || !springNullContainers || !springNullEntries || !agriNullContainers) {
      throw new Error("Expected test divisions missing");
    }

    Reflect.set(springNullContainers, "industry", "Spring Water");
    Reflect.set(springNullContainers, "offices", null);
    Reflect.set(springNullContainers, "warehouses", undefined);

    Reflect.set(springNullEntries, "industry", "Spring Water");
    Reflect.set(springNullEntries, "offices", { [CityName.Sector12]: null, [CityName.Aevum]: undefined });
    Reflect.set(springNullEntries, "warehouses", {
      [CityName.Sector12]: null,
      [CityName.Aevum]: { city: CityName.Aevum, level: 1, materials: null },
    });

    Reflect.set(agriNullContainers, "warehouses", null);

    const agriWh = agriNormal.warehouses[CityName.Sector12];
    if (!agriWh) {
      throw new Error("Expected AgriNormal Sector-12 warehouse missing");
    }
    Reflect.set(agriWh.materials.Food, "exports", null);
    Reflect.set(agriWh.materials.Plants, "exports", [
      null,
      { division: "SpringNullContainers", city: CityName.Sector12, amount: "10" },
      { division: "ValidDest", city: CityName.Sector12, amount: "20" },
      { division: "SpringNullEntries", city: CityName.Sector12, amount: "30" },
    ]);

    // Corrupt numberOfOfficesAndWarehouses to NaN to verify recovery to remaining valid count
    corp.numberOfOfficesAndWarehouses = Number.NaN;
    const fundsBefore = 50e9;
    corp.funds = fundsBefore;

    await evaluateVersionCompatibility(43);

    expect(corp.divisions.has("SpringNullContainers")).toBe(false);
    expect(corp.divisions.has("SpringNullEntries")).toBe(false);
    expect(corp.divisions.has("AgriNormal")).toBe(true);
    expect(corp.divisions.has("ValidDest")).toBe(true);
    expect(corp.divisions.has("AgriNullContainers")).toBe(true);
    // SpringNullContainers (10e9) + SpringNullEntries (10e9 + Aevum warehouse initial cost 5e9)
    expect(corp.funds).toBe(fundsBefore + 10e9 + 10e9 + warehouseInitialCost);
    expect(agriWh.materials.Plants.exports.map((route) => route.division)).toEqual(["ValidDest"]);
    // Remaining valid offices+warehouses: AgriNormal (2) + ValidDest (2) + AgriNullContainers (1 office, null warehouses) = 5
    expect(corp.numberOfOfficesAndWarehouses).toBe(5);

    // Also verify completely null top-level corporation containers do not throw
    Reflect.set(corp, "upgrades", null);
    Reflect.set(corp, "divisions", null);
    Reflect.set(corp, "unlocks", null);
    await expect(evaluateVersionCompatibility(43)).resolves.toBeUndefined();
    expect(errSpy).not.toHaveBeenCalled();
  });

  test("4b. underflow clamp on numberOfOfficesAndWarehouses, valid negative funds preservation, and non-number corrupt fields", async () => {
    const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const corp = createCorpForTest(1e18);
    const ns = getNS();

    ns.corporation.expandIndustry("Agriculture", "SpringEdge");
    ns.corporation.expandCity("SpringEdge", CityName.Aevum);
    ns.corporation.purchaseWarehouse("SpringEdge", CityName.Aevum);

    const springDiv = corp.divisions.get("SpringEdge");
    if (!springDiv) {
      throw new Error("Expected SpringEdge division missing");
    }
    Reflect.set(springDiv, "industry", "Spring Water");

    const s12Office = springDiv.offices[CityName.Sector12];
    const s12Wh = springDiv.warehouses[CityName.Sector12];
    if (!s12Office || !s12Wh) {
      throw new Error("Expected Sector-12 office/warehouse missing");
    }
    // Non-number string values in corrupted saves must not trigger Array("2.5" - 1) RangeError
    Reflect.set(s12Wh, "level", "2.5");
    Reflect.set(s12Office, "size", "12");
    Reflect.set(s12Wh.materials.Water, "stored", "100");
    Reflect.set(s12Wh.materials.Water, "marketPrice", "50");

    // Deliberately under-count numberOfOfficesAndWarehouses (1 < 4 removed) -> must clamp at 0, never negative
    corp.numberOfOfficesAndWarehouses = 1;
    // Valid finite negative funds must be preserved (not reset to 0)
    corp.funds = -50e9;

    await evaluateVersionCompatibility(43);

    expect(corp.divisions.has("SpringEdge")).toBe(false);
    expect(corp.numberOfOfficesAndWarehouses).toBe(0);
    expect(corp.funds).toBe(-50e9 + 10e9 + officeInitialCost + warehouseInitialCost);
    expect(errSpy).not.toHaveBeenCalled();
  });

  test("5. end-to-end loadGame() of pre-v3 (ver=43) gzipped save with Spring Water division refunds cleanly with zero office/warehouse leak", async () => {
    const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const rawJson = zlib.gunzipSync(fs.readFileSync(V281_SAVE_FIXTURE)).toString("utf8");
    const outerSave = JSON.parse(rawJson) as { data: { PlayerSave: string; VersionSave: number } };
    const playerSave = JSON.parse(outerSave.data.PlayerSave) as {
      data: {
        corporation: {
          ctor: string;
          data: {
            funds: number;
            divisions: { ctor: string; data: [string, { ctor: string; data: Record<string, unknown> }][] };
          };
        };
      };
    };

    const corpData = playerSave.data.corporation.data;
    const agriEntry = corpData.divisions.data[0];
    if (!agriEntry) {
      throw new Error("Expected Agriculture division in v2.8.1.gz fixture");
    }

    // Clone Agriculture division structure to create a realistic pre-v3 Spring Water division.
    // Pre-v3 saves stored the industry under `type` (renamed to `industry` in Division.jsonReviver).
    const springClone = structuredClone(agriEntry[1]);
    springClone.data.name = "OldSpringWater";
    springClone.data.type = "Spring Water";
    springClone.data.industry = "Spring Water";
    const springOffices = springClone.data.offices as Record<string, { ctor: string; data: Record<string, unknown> }>;
    const springWarehouses = springClone.data.warehouses as Record<
      string,
      { ctor: string; data: Record<string, unknown> }
    >;

    const s12Office = springOffices[CityName.Sector12];
    const s12Warehouse = springWarehouses[CityName.Sector12];
    if (!s12Office || !s12Warehouse) {
      throw new Error("Expected Sector-12 office & warehouse in cloned division");
    }
    // Add Aevum office & warehouse with fractional warehouse level + stored material
    const aevumOffice = structuredClone(s12Office);
    aevumOffice.data.city = CityName.Aevum;
    aevumOffice.data.size = 6;
    springOffices[CityName.Aevum] = aevumOffice;

    const aevumWarehouse = structuredClone(s12Warehouse);
    aevumWarehouse.data.city = CityName.Aevum;
    aevumWarehouse.data.level = 2.5;
    springWarehouses[CityName.Aevum] = aevumWarehouse;

    // Add export route from Agriculture -> OldSpringWater
    const agriWarehouses = agriEntry[1].data.warehouses as Record<
      string,
      { ctor: string; data: { materials: Record<string, { ctor: string; data: Record<string, unknown> }> } }
    >;
    const agriS12Warehouse = agriWarehouses[CityName.Sector12];
    if (!agriS12Warehouse) {
      throw new Error("Expected Agriculture Sector-12 warehouse");
    }
    agriS12Warehouse.data.materials.Plants.data.exports = [
      { division: "OldSpringWater", city: CityName.Sector12, amount: "10" },
    ];

    corpData.divisions.data.push(["OldSpringWater", springClone]);

    outerSave.data.PlayerSave = JSON.stringify(playerSave);
    const mutatedGz = new Uint8Array(zlib.gzipSync(Buffer.from(JSON.stringify(outerSave), "utf8")));

    jest.spyOn(db, "load").mockResolvedValue(structuredClone(mutatedGz));
    await loadGame(mutatedGz);

    const corp = Player.corporation;
    if (!corp) {
      throw new Error("Corporation missing after loadGame");
    }

    expect(corp.divisions.has("OldSpringWater")).toBe(false);
    expect(corp.divisions.has("Agriculture")).toBe(true);
    // Agriculture has 1 office + 1 warehouse = 2; OldSpringWater's 2 offices + 2 warehouses must NOT leak!
    expect(corp.numberOfOfficesAndWarehouses).toBe(2);

    // Base v2.8.1.gz migrated funds = 110e9 (106e9 + 4e9 DreamSense), plus OldSpringWater refund
    const expectedSpringRefund =
      10e9 +
      officeInitialCost +
      calculateOfficeSizeUpgradeCost(officeInitialSize, 3 as PositiveInteger) +
      warehouseInitialCost +
      upgradeWarehouseCost(1, 1);
    expect(corp.funds).toBe(110e9 + expectedSpringRefund);

    const migratedAgri = corp.divisions.get("Agriculture");
    const migratedAgriWh = migratedAgri?.warehouses[CityName.Sector12];
    expect(migratedAgriWh?.materials.Plants.exports).toEqual([]);
    expect(errSpy).not.toHaveBeenCalled();
  });

  test("6. numberOfOfficesAndWarehouses reconciles accurately across null-slot loadGame(), stale under-counts, and null divisions", async () => {
    const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});

    // Part A: loadGame() where Corporation.jsonReviver over-counts a null office slot on a deleted Spring Water division
    const rawJson = zlib.gunzipSync(fs.readFileSync(V281_SAVE_FIXTURE)).toString("utf8");
    const outerSave = JSON.parse(rawJson) as { data: { PlayerSave: string; VersionSave: number } };
    const playerSave = JSON.parse(outerSave.data.PlayerSave) as {
      data: {
        corporation: {
          ctor: string;
          data: {
            divisions: { ctor: string; data: [string, { ctor: string; data: Record<string, unknown> }][] };
          };
        };
      };
    };
    const corpData = playerSave.data.corporation.data;
    const agriEntry = corpData.divisions.data[0];
    if (!agriEntry) {
      throw new Error("Expected Agriculture division in v2.8.1.gz fixture");
    }
    const springClone = structuredClone(agriEntry[1]);
    springClone.data.name = "NullSlotSpring";
    springClone.data.type = "Spring Water";
    springClone.data.industry = "Spring Water";
    const springOffices = springClone.data.offices as Record<string, unknown>;
    springOffices[CityName.Aevum] = null;
    corpData.divisions.data.push(["NullSlotSpring", springClone]);

    outerSave.data.PlayerSave = JSON.stringify(playerSave);
    const mutatedGz = new Uint8Array(zlib.gzipSync(Buffer.from(JSON.stringify(outerSave), "utf8")));
    jest.spyOn(db, "load").mockResolvedValue(structuredClone(mutatedGz));
    await loadGame(mutatedGz);

    expect(Player.corporation?.divisions.has("NullSlotSpring")).toBe(false);
    // Remaining Agriculture has 1 office + 1 warehouse = 2; the null office slot on deleted Spring Water must NOT leak +1
    expect(Player.corporation?.numberOfOfficesAndWarehouses).toBe(2);

    // Part B: stale under-counted numberOfOfficesAndWarehouses alongside remaining AgriKeep must NOT wipe AgriKeep's count to 0
    const corp = createCorpForTest(1e18);
    const ns = getNS();
    ns.corporation.expandIndustry("Agriculture", "AgriKeep");
    ns.corporation.expandCity("AgriKeep", CityName.Aevum);
    ns.corporation.purchaseWarehouse("AgriKeep", CityName.Aevum); // 4 offices+warehouses
    ns.corporation.expandIndustry("Agriculture", "SpringRemove");
    ns.corporation.expandCity("SpringRemove", CityName.Aevum);
    ns.corporation.purchaseWarehouse("SpringRemove", CityName.Aevum); // 4 offices+warehouses
    const springRemove = corp.divisions.get("SpringRemove");
    if (!springRemove) {
      throw new Error("Expected SpringRemove division missing");
    }
    Reflect.set(springRemove, "industry", "Spring Water");
    corp.numberOfOfficesAndWarehouses = 1; // Stale under-count (< 4 removed)

    await evaluateVersionCompatibility(43);

    expect(corp.divisions.has("SpringRemove")).toBe(false);
    expect(corp.numberOfOfficesAndWarehouses).toBe(4);

    // Part C: null divisions with NaN numberOfOfficesAndWarehouses must recover to 0 (finite)
    Reflect.set(corp, "divisions", null);
    corp.numberOfOfficesAndWarehouses = Number.NaN;
    await evaluateVersionCompatibility(43);
    expect(corp.numberOfOfficesAndWarehouses).toBe(0);
    expect(errSpy).not.toHaveBeenCalled();
  });

  test("7. IEEE-754 MAX_VALUE rounding does not drop refunds and addFiniteRefund clamping is order-independent", async () => {
    const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});

    // Part A: corp.funds = 1.5 * 2^971 with single finite MAX_VALUE refund causes Number.MAX_VALUE - corp.funds to round up by 0.5 ULP
    const corpA = createCorpForTest(1e18);
    const nsA = getNS();
    nsA.corporation.expandIndustry("Agriculture", "SpringUlp");
    const divA = corpA.divisions.get("SpringUlp");
    if (!divA) {
      throw new Error("Expected SpringUlp division missing");
    }
    Reflect.set(divA, "industry", "Spring Water");
    const whA = divA.warehouses[CityName.Sector12];
    if (!whA) {
      throw new Error("Expected SpringUlp Sector-12 warehouse missing");
    }
    whA.materials.Water.stored = Number.MAX_VALUE;
    whA.materials.Water.marketPrice = 1;

    const trickyFunds = 1.5 * Math.pow(2, 971);
    corpA.funds = trickyFunds;
    corpA.totalAssets = 0;

    await evaluateVersionCompatibility(43);

    expect(corpA.divisions.has("SpringUlp")).toBe(false);
    expect(corpA.funds).toBe(Number.MAX_VALUE);
    expect(Number.isFinite(corpA.totalAssets)).toBe(true);
    expect(corpA.totalAssets).toBeGreaterThan(0);

    // Part B: order-independent finite overflow clamping (Water=1e308, Plants=1.5e308 vs reversed)
    const runOrder = async (waterVal: number, plantsVal: number): Promise<number> => {
      const corp = createCorpForTest(1e18);
      const ns = getNS();
      ns.corporation.expandIndustry("Agriculture", "SpringOrder");
      const div = corp.divisions.get("SpringOrder");
      if (!div) {
        throw new Error("Expected SpringOrder division missing");
      }
      Reflect.set(div, "industry", "Spring Water");
      const wh = div.warehouses[CityName.Sector12];
      if (!wh) {
        throw new Error("Expected SpringOrder Sector-12 warehouse missing");
      }
      wh.materials.Water.stored = waterVal;
      wh.materials.Water.marketPrice = 1;
      wh.materials.Plants.stored = plantsVal;
      wh.materials.Plants.marketPrice = 1;
      corp.funds = 0;
      corp.totalAssets = 0;
      await evaluateVersionCompatibility(43);
      return corp.funds;
    };

    const order1 = await runOrder(1e308, 1.5e308);
    const order2 = await runOrder(1.5e308, 1e308);
    expect(order1).toBe(Number.MAX_VALUE);
    expect(order2).toBe(Number.MAX_VALUE);
    expect(errSpy).not.toHaveBeenCalled();
  });

  test("8. exact warehouse.level geometric-sum overflow boundary (10144 vs 10145/10184) avoids wasted allocations and handles fractional office.size", async () => {
    const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const uwcSpy = jest.spyOn(CorporationActions, "upgradeWarehouseCost");
    const corp = createCorpForTest(1e18);
    const ns = getNS();

    ns.corporation.expandIndustry("Agriculture", "SpringBoundary");
    ns.corporation.expandCity("SpringBoundary", CityName.Aevum);
    ns.corporation.purchaseWarehouse("SpringBoundary", CityName.Aevum);
    ns.corporation.expandCity("SpringBoundary", CityName.Volhaven);
    ns.corporation.purchaseWarehouse("SpringBoundary", CityName.Volhaven);
    ns.corporation.expandCity("SpringBoundary", CityName.Ishima);
    ns.corporation.purchaseWarehouse("SpringBoundary", CityName.Ishima);

    const div = corp.divisions.get("SpringBoundary");
    if (!div) {
      throw new Error("Expected SpringBoundary division missing");
    }
    Reflect.set(div, "industry", "Spring Water");

    const s12Wh = div.warehouses[CityName.Sector12];
    const aevumWh = div.warehouses[CityName.Aevum];
    const volhavenWh = div.warehouses[CityName.Volhaven];
    const ishimaWh = div.warehouses[CityName.Ishima];
    const s12Off = div.offices[CityName.Sector12];
    const aevumOff = div.offices[CityName.Aevum];
    if (!s12Wh || !aevumWh || !volhavenWh || !ishimaWh || !s12Off || !aevumOff) {
      throw new Error("Expected warehouses and offices missing");
    }

    // 10145 and 10184 have finite last terms but infinite geometric sums -> must be rejected in O(1) without calling upgradeWarehouseCost
    s12Wh.level = 10145;
    aevumWh.level = 10184;
    // 10144 is the exact largest finite level
    volhavenWh.level = 10144;
    // Normal integer level
    ishimaWh.level = 2;

    // Boundary / fractional office sizes
    s12Off.size = officeInitialSize + 2 * Number.EPSILON;
    aevumOff.size = 4.5;

    const fundsBefore = 0;
    corp.funds = fundsBefore;
    corp.totalAssets = 0;

    await evaluateVersionCompatibility(43);

    expect(corp.divisions.has("SpringBoundary")).toBe(false);
    expect(uwcSpy).toHaveBeenCalledTimes(2);
    expect(uwcSpy).toHaveBeenNthCalledWith(1, 1, 10143);
    expect(uwcSpy).toHaveBeenNthCalledWith(2, 1, 1);

    const expectedMaxLevelRefund = upgradeWarehouseCost(1, 10143);
    expect(Number.isFinite(corp.funds)).toBe(true);
    expect(corp.funds).toBe(expectedMaxLevelRefund);
    expect(errSpy).not.toHaveBeenCalled();
  });

  test("9. rejects array containers, falls back on empty city string, handles raw pre-v3 type field, and cleans mismatched-key exports in both map orders", async () => {
    const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const corp = createCorpForTest(1e18);
    const ns = getNS();

    ns.corporation.purchaseUnlock("Export");
    ns.corporation.expandIndustry("Agriculture", "AgriBefore");
    ns.corporation.expandIndustry("Tobacco", "TobaccoKeep");
    ns.corporation.expandIndustry("Agriculture", "SpringArray");
    ns.corporation.expandIndustry("Agriculture", "SpringEmptyCity");
    ns.corporation.expandIndustry("Agriculture", "SpringMismatchTemp");
    ns.corporation.expandIndustry("Agriculture", "AgriAfter");

    const agriBefore = corp.divisions.get("AgriBefore");
    const springArray = corp.divisions.get("SpringArray");
    const springEmptyCity = corp.divisions.get("SpringEmptyCity");
    const springMismatch = corp.divisions.get("SpringMismatchTemp");
    const agriAfter = corp.divisions.get("AgriAfter");
    if (!agriBefore || !springArray || !springEmptyCity || !springMismatch || !agriAfter) {
      throw new Error("Expected test divisions missing");
    }

    // Part A: array containers on offices/warehouses must be rejected as non-records
    Reflect.set(springArray, "industry", "Spring Water");
    Reflect.set(springArray, "offices", [{ size: 6 }]);
    Reflect.set(springArray, "warehouses", [{ level: 3 }]);

    // Part B: empty string city on Sector-12 must fall back to cityKey ("Sector-12") so initial costs are NOT double-refunded
    Reflect.set(springEmptyCity, "industry", "Spring Water");
    const emptyS12Office = springEmptyCity.offices[CityName.Sector12];
    const emptyS12Wh = springEmptyCity.warehouses[CityName.Sector12];
    if (!emptyS12Office || !emptyS12Wh) {
      throw new Error("Expected Sector-12 office/warehouse missing");
    }
    Reflect.set(emptyS12Office, "city", "");
    Reflect.set(emptyS12Wh, "city", "");

    // Part C: raw pre-v3 plain object division with `type: "Spring Water"` and missing `industry`
    const rawSpringObj = { name: "RawSpring", type: "Spring Water", offices: {}, warehouses: {} };
    (corp.divisions as unknown as Map<string, unknown>).set("RawSpring", rawSpringObj);

    // Part D: map key ("SpringMapKey") differs from division.name ("SpringDisplayName")
    Reflect.set(springMismatch, "industry", "Spring Water");
    springMismatch.name = "SpringDisplayName";
    corp.divisions.delete("SpringMismatchTemp");
    // Re-insert so AgriBefore is before SpringMapKey and AgriAfter is after SpringMapKey
    corp.divisions.delete("AgriAfter");
    corp.divisions.set("SpringMapKey", springMismatch);
    corp.divisions.set("AgriAfter", agriAfter);

    const beforeWh = agriBefore.warehouses[CityName.Sector12];
    const afterWh = agriAfter.warehouses[CityName.Sector12];
    if (!beforeWh || !afterWh) {
      throw new Error("Expected AgriBefore / AgriAfter warehouses missing");
    }
    beforeWh.materials.Plants.exports = [
      { division: "RawSpring", city: CityName.Sector12, amount: "5" },
      { division: "SpringMapKey", city: CityName.Sector12, amount: "10" },
      { division: "TobaccoKeep", city: CityName.Sector12, amount: "15" },
      { division: "SpringDisplayName", city: CityName.Sector12, amount: "20" },
    ];
    afterWh.materials.Plants.exports = [
      { division: "SpringMapKey", city: CityName.Sector12, amount: "10" },
      { division: "TobaccoKeep", city: CityName.Sector12, amount: "15" },
      { division: "SpringDisplayName", city: CityName.Sector12, amount: "20" },
      { division: "RawSpring", city: CityName.Sector12, amount: "5" },
    ];

    const fundsBefore = 100e9;
    corp.funds = fundsBefore;

    await evaluateVersionCompatibility(43);

    expect(corp.divisions.has("SpringArray")).toBe(false);
    expect(corp.divisions.has("SpringEmptyCity")).toBe(false);
    expect(corp.divisions.has("RawSpring")).toBe(false);
    expect(corp.divisions.has("SpringMapKey")).toBe(false);

    // Exact base refund: 4 Spring Water divisions * 10e9 (no bogus array refund, no bogus Sector-12 empty-city refund)
    expect(corp.funds).toBe(fundsBefore + 4 * 10e9);
    // Remaining divisions: AgriBefore (2) + TobaccoKeep (2) + AgriAfter (2) = 6
    expect(corp.numberOfOfficesAndWarehouses).toBe(6);

    expect(beforeWh.materials.Plants.exports.map((route) => route.division)).toEqual(["TobaccoKeep"]);
    expect(afterWh.materials.Plants.exports.map((route) => route.division)).toEqual(["TobaccoKeep"]);
    expect(errSpy).not.toHaveBeenCalled();
  });
});
