import {
  BladeburnerActionType,
  BladeburnerContractName,
  BladeburnerGeneralActionName,
  BladeburnerOperationName,
  CityName,
  CorpEmployeeJob,
  CrimeType,
  FactionName,
} from "@enums";
import type { CorpStateName } from "@nsdefs";
import { Player } from "@player";
import { validBitNodes } from "../../src/BitNode/Constants";
import { BladeburnerPromise } from "../../src/Bladeburner/Bladeburner";
import { CONSTANTS } from "../../src/Constants";
import { CorporationPromise } from "../../src/Corporation/Corporation";
import { resetIndustryResearchTrees } from "../../src/Corporation/data/IndustryData";
import { Product } from "../../src/Corporation/Product";
import { Engine } from "../../src/engine";
import { joinFaction } from "../../src/Faction/FactionHelpers";
import { Factions } from "../../src/Faction/Factions";
import { GameCycleEvents } from "../../src/GameCycleEvents";
import { AllGangs, resetGangs } from "../../src/Gang/AllGangs";
import { GangPromise } from "../../src/Gang/Gang";
import { GangConstants } from "../../src/Gang/data/Constants";
import { recentScripts } from "../../src/Netscript/RecentScripts";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { NetscriptPorts } from "../../src/NetscriptPort";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { recalculateNumberOfOwnedSleeves } from "../../src/PersonObjects/Sleeve/SleeveCovenantPurchases";
import { SleeveInfiltrateWork } from "../../src/PersonObjects/Sleeve/Work/SleeveInfiltrateWork";
import { prestigeAugmentation, prestigeSourceFile } from "../../src/Prestige";
import { Settings } from "../../src/Settings/Settings";
import { deleteStockMarket } from "../../src/StockMarket/StockMarket";
import * as db from "../../src/db";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import * as ExceptionAlert from "../../src/utils/helpers/exceptionAlert";
import { fixDoImportIssue, getNS, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

describe("PR #3A & PR #3B Class II Bug Regression Suite (Gang, Corporation, Bladeburner, Engine & Prestige)", () => {
  let savedSettings: typeof Settings | null = null;
  let savedEngineLastUpdate = 0;

  beforeAll(() => {
    savedSettings = structuredClone(Settings);
    savedEngineLastUpdate = Engine._lastUpdate;
    initGameEnvironment();
  });

  beforeEach(() => {
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    prestigeWorkerScripts();
    cancelAllPendingSpawns();
    NetscriptPorts.clear();
    resetGangs();
    deleteStockMarket();
    resetIndustryResearchTrees();
    setupBasicTestingEnvironment();
    for (const sf of validBitNodes) {
      Player.sourceFiles.set(sf, 3);
    }
    const nsInit = getNS();
    nsInit.singularity.b1tflum3(1);
    resetIndustryResearchTrees();
    Player.money = 1e18;
    Player.karma = -100_000;
    Settings.AutosaveInterval = 999_999;
    Settings.SuppressSavedGameToast = true;
    Settings.SuppressErrorModals = true;
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    jest.spyOn(SnackbarEvents, "emit").mockImplementation(() => {});
    jest.spyOn(db, "save").mockResolvedValue(undefined);
  });

  afterEach(() => {
    prestigeWorkerScripts();
    cancelAllPendingSpawns();
    NetscriptPorts.clear();
    resetGangs();
    deleteStockMarket();
    resetIndustryResearchTrees();
    recentScripts.length = 0;
    Engine.isRunning = false;
    Engine._lastUpdate = savedEngineLastUpdate;
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
  });

  describe("1. Gang Territory Clash Early-Return & Degenerate Total-Territory NaN (PR #3A — Gang.ts)", () => {
    test("0-territory player gang losing a clash does NOT abort subsequent rival gangs' clashes in the same tick", () => {
      const ns = getNS();
      joinFaction(Factions[FactionName.SlumSnakes]);
      expect(ns.gang.createGang(FactionName.SlumSnakes)).toBe(true);
      const gang = Player.gang;
      if (!gang) throw new Error("Gang failed to initialize");

      // Zero out all gangs, then configure SlumSnakes (index 0) at 0 territory and two rivals at 0.5 each
      for (const name of GangConstants.Names) {
        AllGangs[name].territory = 0;
        AllGangs[name].power = 1;
      }
      AllGangs[FactionName.SlumSnakes].territory = 0;
      AllGangs[FactionName.SlumSnakes].power = 1;
      AllGangs[FactionName.Tetrads].territory = 0.5;
      AllGangs[FactionName.Tetrads].power = 10_000;
      AllGangs[FactionName.TheSyndicate].territory = 0.5;
      AllGangs[FactionName.TheSyndicate].power = 10_000;
      gang.territoryWarfareEngaged = true;

      // 6 NPC power-gain rolls (0.9 each -> small additive gain <= +0.85), then active gangs [SlumSnakes, Tetrads, TheSyndicate]:
      // - i=0 (SlumSnakes): pick other=Tetrads (0.0), pass clashChance (0.0 < 1), lose clash (0.99 >= winChance)
      //   -> hits `if (AllGangs[thisGang].territory <= 0) continue;` (pre-fix `return` aborted i=1 & i=2!)
      // - i=1 (Tetrads): pick other=TheSyndicate (0.9 -> idx 1), win clash (0.0 < 0.5), territoryGain roll (0.5)
      // - i=2 (TheSyndicate): pick other=Tetrads (0.9 -> idx 1), win clash (0.0 < 0.5), territoryGain roll (0.5)
      const seq = [0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.0, 0.0, 0.99, 0.9, 0.0, 0.5, 0.9, 0.0, 0.5];
      let cursor = 0;
      jest.spyOn(Math, "random").mockImplementation(() => seq[cursor++ % seq.length]);

      gang.processTerritoryAndPowerGains(GangConstants.CyclesPerTerritoryAndPowerUpdate);

      // If pre-fix `return` had executed at i=0, both rivals would still have power >= 10,000
      expect(AllGangs[FactionName.Tetrads].power).toBeLessThan(9950);
      expect(AllGangs[FactionName.TheSyndicate].power).toBeLessThan(9950);
      expect(AllGangs[FactionName.SlumSnakes].territory).toBe(0);
      const sum = GangConstants.Names.reduce((acc, g) => acc + AllGangs[g].territory, 0);
      expect(sum).toBeCloseTo(1, 6);
    });

    test("rival gang beating a 0-territory player gang does NOT abort subsequent clashes in the same tick", () => {
      const ns = getNS();
      // Player is Tetrads (index 1); SlumSnakes (index 0) and TheSyndicate (index 2) have 0.5 territory each
      joinFaction(Factions[FactionName.Tetrads]);
      expect(ns.gang.createGang(FactionName.Tetrads)).toBe(true);
      const gang = Player.gang;
      if (!gang) throw new Error("Gang failed to initialize");

      for (const name of GangConstants.Names) {
        AllGangs[name].territory = 0;
        AllGangs[name].power = 1;
      }
      AllGangs[FactionName.SlumSnakes].territory = 0.5;
      AllGangs[FactionName.SlumSnakes].power = 10_000;
      AllGangs[FactionName.Tetrads].territory = 0;
      AllGangs[FactionName.Tetrads].power = 1;
      AllGangs[FactionName.TheSyndicate].territory = 0.5;
      AllGangs[FactionName.TheSyndicate].power = 10_000;
      gang.territoryWarfareEngaged = true;

      // 6 NPC power-gain rolls (0.9 each), then active gangs [SlumSnakes, Tetrads, TheSyndicate]:
      // - i=0 (SlumSnakes): pick other=Tetrads (0.0), pass clashChance (0.0), win clash (0.0 < winChance)
      //   -> hits `if (AllGangs[otherGang].territory <= 0) continue;` (pre-fix `return`!)
      // - i=1 (Tetrads): pick other=SlumSnakes (0.0), pass clashChance (0.0), lose (0.99) -> continue
      // - i=2 (TheSyndicate): pick other=SlumSnakes (0.0), win clash (0.0 < 0.5), territoryGain roll (0.5)
      const seq = [0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.0, 0.0, 0.0, 0.0, 0.0, 0.99, 0.0, 0.0, 0.5];
      let cursor = 0;
      jest.spyOn(Math, "random").mockImplementation(() => seq[cursor++ % seq.length]);

      gang.processTerritoryAndPowerGains(GangConstants.CyclesPerTerritoryAndPowerUpdate);

      // i=2 clash between TheSyndicate and SlumSnakes MUST have executed
      expect(AllGangs[FactionName.SlumSnakes].power).toBeLessThan(9950);
      expect(AllGangs[FactionName.TheSyndicate].territory).toBeGreaterThan(0.5);
      expect(AllGangs[FactionName.Tetrads].territory).toBe(0);
    });

    test("degenerate total === 0 territory state does NOT divide by zero or produce NaN/Infinity", () => {
      const ns = getNS();
      joinFaction(Factions[FactionName.SlumSnakes]);
      expect(ns.gang.createGang(FactionName.SlumSnakes)).toBe(true);
      const gang = Player.gang;
      if (!gang) throw new Error("Gang failed to initialize");

      // Corrupt save: two active rivals sum to +0.02 while a non-participating gang has -0.02 -> total === 0
      for (const name of GangConstants.Names) {
        AllGangs[name].territory = 0;
        AllGangs[name].power = 100;
      }
      AllGangs[FactionName.SlumSnakes].territory = 0.01;
      AllGangs[FactionName.Tetrads].territory = 0.01;
      AllGangs[FactionName.NiteSec].territory = -0.02;
      gang.territoryWarfareEngaged = true;

      jest.spyOn(Math, "random").mockReturnValue(0.0);
      gang.processTerritoryAndPowerGains(GangConstants.CyclesPerTerritoryAndPowerUpdate);

      for (const name of GangConstants.Names) {
        expect(Number.isFinite(AllGangs[name].territory)).toBe(true);
        expect(Number.isFinite(AllGangs[name].power)).toBe(true);
      }
    });
  });

  describe("2. Corporation Product Ordering, Warehouse Overshoot, 0*Infinity Office & Negative Dividends (PR #3A)", () => {
    function setupTobaccoCorp() {
      const ns = getNS();
      expect(ns.corporation.createCorporation("PR3Corp", true)).toBe(true);
      const corp = Player.corporation;
      if (!corp) throw new Error("Corp failed to initialize");
      corp.funds = 1e15;
      ns.corporation.purchaseUnlock("Smart Supply");
      ns.corporation.expandIndustry("Tobacco", "TobaccoDiv");
      const div = corp.divisions.get("TobaccoDiv");
      if (!div) throw new Error("TobaccoDiv missing");
      ns.corporation.upgradeWarehouse("TobaccoDiv", CityName.Sector12, 5);
      ns.corporation.setSmartSupply("TobaccoDiv", CityName.Sector12, true);
      ns.corporation.upgradeOfficeSize("TobaccoDiv", CityName.Sector12, 12);
      const jobs = ["Operations", "Engineer", "Business", "Management", "Research & Development"] as const;
      for (let i = 0; i < 15; i++) {
        ns.corporation.hireEmployee("TobaccoDiv", CityName.Sector12, jobs[i % jobs.length]);
      }
      ns.corporation.bulkPurchase("TobaccoDiv", CityName.Sector12, "Plants", 200);
      // Run one cycle to populate office productivity
      const office = div.offices[CityName.Sector12];
      if (!office) throw new Error("Sector-12 office missing");
      office.process(1, corp, div);
      return { ns, corp, div, office };
    }

    test("unfinished products inserted BEFORE a finished product do NOT freeze finished production/sales while strictly developing only 1 unfinished product per tick", () => {
      const { ns, corp, div } = setupTobaccoCorp();

      const unfinished1 = new Product({
        name: "Unfinished-1",
        createCity: CityName.Sector12,
        designInvestment: 1e9,
        advertisingInvestment: 1e9,
      });
      unfinished1.developmentProgress = 10;

      const unfinished2 = new Product({
        name: "Unfinished-2",
        createCity: CityName.Sector12,
        designInvestment: 1e9,
        advertisingInvestment: 1e9,
      });
      unfinished2.developmentProgress = 10;

      const finishedProd = new Product({
        name: "Finished-1",
        createCity: CityName.Sector12,
        designInvestment: 1e9,
        advertisingInvestment: 1e9,
      });
      finishedProd.developmentProgress = 100;
      const office = div.offices[CityName.Sector12];
      if (!office) throw new Error("Office missing");
      finishedProd.creationJobFactors = { ...office.employeeProductionByJob };
      finishedProd.finishProduct(div);

      // Insert unfinished products strictly BEFORE finished product in Map iteration order
      div.products.clear();
      div.products.set(unfinished1.name, unfinished1);
      div.products.set(unfinished2.name, unfinished2);
      div.products.set(finishedProd.name, finishedProd);
      ns.corporation.sellProduct("TobaccoDiv", CityName.Sector12, finishedProd.name, "MAX", "MP", true);

      const advanceCorpStateTo = (target: CorpStateName): void => {
        while (corp.state.nextName !== target) {
          corp.state.incrementState();
        }
      };

      // Advance corp.state to "PRODUCTION"
      advanceCorpStateTo("PRODUCTION");
      div.processProducts(1, corp);

      // Strictly 1 unfinished product developed; second unfinished product untouched
      expect(unfinished1.developmentProgress).toBeGreaterThan(10);
      expect(unfinished2.developmentProgress).toBe(10);
      // Pre-PR #3A `break` skipped finishedProd entirely (leaving stored === 0)!
      expect(finishedProd.cityData[CityName.Sector12].stored).toBeGreaterThan(0);

      // Advance corp.state to "SALE" and verify finished product still sells cleanly
      advanceCorpStateTo("SALE");
      const [saleRevenue] = div.processProducts(1, corp);
      expect(saleRevenue).toBeGreaterThan(0);
      expect(finishedProd.cityData[CityName.Sector12].actualSellAmount).toBeGreaterThan(0);
    });

    test("warehouse FP overshoot (sizeUsed > size) never drives smartSupplyStore negative and marketCycles <= 0 / NaN return safely", () => {
      const { corp, div, office } = setupTobaccoCorp();
      const warehouse = div.warehouses[CityName.Sector12];
      if (!warehouse) throw new Error("Warehouse missing");

      const prod = new Product({
        name: "OvershootProd",
        createCity: CityName.Sector12,
        designInvestment: 1e9,
        advertisingInvestment: 1e9,
      });
      prod.creationJobFactors = { ...office.employeeProductionByJob };
      prod.finishProduct(div);
      // Ensure netStorageSize > 0 so warehouse space check triggers (Plants size = 0.05 -> netStorageSize = 4.95)
      prod.size = 5;
      prod.requiredMaterials = { Plants: 1 };
      div.products.set(prod.name, prod);

      while (corp.state.nextName !== "PRODUCTION") {
        corp.state.incrementState();
      }

      // Simulate FP overshoot where sizeUsed slightly exceeds warehouse.size
      warehouse.size = 100;
      warehouse.sizeUsed = 100.5;
      warehouse.smartSupplyStore = 0;

      div.processProduct(1, prod, corp);
      expect(warehouse.smartSupplyStore).toBeGreaterThanOrEqual(0);
      expect(warehouse.smartSupplyStore).toBe(0);
      expect(Number.isFinite(prod.cityData[CityName.Sector12].stored)).toBe(true);

      // marketCycles <= 0 / NaN / -Infinity must return [0, 0] or 0 cleanly without div-by-zero NaN
      for (const badCycles of [0, -1, Number.NaN, -Infinity]) {
        expect(div.processMaterials(badCycles, corp)).toStrictEqual([0, 0]);
        expect(div.processProducts(badCycles, corp)).toStrictEqual([0, 0]);
        expect(div.processProduct(badCycles, prod, corp)).toBe(0);
      }
      expect(Number.isFinite(warehouse.smartSupplyStore)).toBe(true);
      expect(Number.isFinite(div.researchPoints)).toBe(true);
    });

    test("OfficeSpace with numEmployees === 0 and totalExperience > 0 avoids 0 * Infinity = NaN in productivity and R&D points", () => {
      const { corp, div, office } = setupTobaccoCorp();
      // Empty office carrying residual totalExperience (e.g., fired employees or migrated save)
      office.numEmployees = 0;
      office.totalExperience = 500;
      for (const job of Object.values(CorpEmployeeJob)) {
        office.employeeJobs[job] = 0;
        office.employeeNextJobs[job] = 0;
      }

      const salary = office.process(1, corp, div);
      expect(salary).toBe(0);
      expect(office.totalSalary).toBe(0);
      expect(Number.isFinite(office.employeeProductionByJob.total)).toBe(true);
      expect(office.employeeProductionByJob.total).toBe(0);
      for (const job of Object.values(CorpEmployeeJob)) {
        expect(office.employeeProductionByJob[job]).toBe(0);
      }

      // Downstream division R&D calculation must remain finite (not poisoned by NaN)
      div.researchPoints = 42;
      div.processMaterials(1, corp);
      expect(Number.isFinite(div.researchPoints)).toBe(true);
      expect(div.researchPoints).toBe(42);
    });

    test("Corporation.getCycleDividends() guards negative profit, totalShares <= 0, and 0^0 / 0^negative tribute edge cases", () => {
      const { corp } = setupTobaccoCorp();
      corp.dividendRate = 0.5;
      corp.totalShares = 1e9;
      corp.numShares = 1e9;
      corp.tributeModifier = 0.15;

      // Negative profit (revenue < expenses): pre-PR #3A Math.pow(negative, 0.85) === NaN
      corp.revenue = 100;
      corp.expenses = 500;
      expect(corp.getCycleDividends()).toBe(0);

      // totalShares <= 0 with positive profit: pre-PR #3A div/0 -> Infinity/NaN
      corp.revenue = 1000;
      corp.expenses = 200;
      corp.totalShares = 0;
      expect(corp.getCycleDividends()).toBe(0);
      corp.totalShares = -100;
      expect(corp.getCycleDividends()).toBe(0);
      corp.totalShares = Number.NaN;
      expect(corp.getCycleDividends()).toBe(0);

      // dividends === 0 && tributeModifier >= 1: pre-PR #3A Math.pow(0, 0) === 1 (bogus $1!) and Math.pow(0, -0.2) === Infinity
      corp.totalShares = 1e9;
      corp.revenue = 200;
      corp.expenses = 200;
      corp.tributeModifier = 1.0;
      expect(corp.getCycleDividends()).toBe(0);
      corp.tributeModifier = 1.25;
      expect(corp.getCycleDividends()).toBe(0);

      // Positive control: valid profitable cycle still pays expected dividends
      corp.revenue = 1000;
      corp.expenses = 200;
      corp.tributeModifier = 0.15;
      const expected = Math.pow(0.5 * 800 * 10, 0.85);
      expect(corp.getCycleDividends()).toBeCloseTo(expected, 6);
    });
  });

  describe("3. Bladeburner NaN / Infinity / Negative-Stamina Guards (PR #3B — Bladeburner.ts)", () => {
    function initBladeburner() {
      Player.exp.strength = 1e6;
      Player.exp.defense = 1e6;
      Player.exp.dexterity = 1e6;
      Player.exp.agility = 1e6;
      Player.updateSkillLevels();
      const ns = getNS();
      expect(ns.bladeburner.joinBladeburnerDivision()).toBe(true);
      const bb = Player.bladeburner;
      if (!bb) throw new Error("Bladeburner failed to initialize");
      return { ns, bb };
    }

    test("infiltrateSynthoidCommunities() with 0 infiltrating sleeves returns cleanly without setting counts to Infinity", () => {
      const { ns, bb } = initBladeburner();
      Player.sleevesFromCovenant = 0;
      recalculateNumberOfOwnedSleeves();
      for (let i = 0; i < Player.sleeves.length; i++) {
        ns.sleeve.setToCommitCrime(i, CrimeType.mug);
      }

      const beforeContracts = Object.fromEntries(
        Object.values(BladeburnerContractName).map((c) => [c, bb.contracts[c].count]),
      );
      const beforeOps = Object.fromEntries(
        Object.values(BladeburnerOperationName).map((o) => [o, bb.operations[o].count]),
      );

      // Pre-PR #3B: Math.pow(0, -0.5) / 2 === Infinity poisoned every contract & operation!
      bb.infiltrateSynthoidCommunities();

      for (const c of Object.values(BladeburnerContractName)) {
        expect(Number.isFinite(bb.contracts[c].count)).toBe(true);
        expect(bb.contracts[c].count).toBe(beforeContracts[c]);
      }
      for (const o of Object.values(BladeburnerOperationName)) {
        expect(Number.isFinite(bb.operations[o].count)).toBe(true);
        expect(bb.operations[o].count).toBe(beforeOps[o]);
      }

      // Positive control: with 1 infiltrating sleeve, counts increase cleanly by 0.5
      Player.sleeves[0].currentWork = new SleeveInfiltrateWork();
      bb.infiltrateSynthoidCommunities();
      for (const c of Object.values(BladeburnerContractName)) {
        expect(bb.contracts[c].count).toBeCloseTo(beforeContracts[c] + 0.5, 6);
      }
      for (const o of Object.values(BladeburnerOperationName)) {
        expect(bb.operations[o].count).toBeCloseTo(beforeOps[o] + 0.5, 6);
      }
    });

    test("Training action clamps stamina to >= 0 instead of going negative", () => {
      const { bb } = initBladeburner();
      bb.stamina = 0.01;

      bb.completeAction(Player, {
        type: BladeburnerActionType.General,
        name: BladeburnerGeneralActionName.Training,
      });

      expect(bb.stamina).toBe(0);
      expect(Number.isFinite(bb.stamina)).toBe(true);
    });

    test("InciteViolence guards city.chaos <= 1 (including post-+10 boundary chaos = -9 -> 1) against 1/log10(1) = Infinity", () => {
      const { bb } = initBladeburner();
      // Configure distinct pre-action chaos values across all 6 cities:
      // - Sector-12 = -9   -> after changeChaosByCount(10), chaos === 1 (exact pre-fix 1 / Math.log10(1) = Infinity!)
      // - Aevum = -9.5     -> after +10, chaos === 0.5 (pre-fix negative log10!)
      // - Chongqing = -15  -> after +10, chaos === 0 (clamped)
      // - NewTokyo = 0     -> after +10, chaos === 10 (normal growth)
      // - Ishima = 1       -> after +10, chaos === 11 (normal growth)
      // - Volhaven = 10    -> after +10, chaos === 20 (normal growth positive control)
      bb.cities[CityName.Sector12].chaos = -9;
      bb.cities[CityName.Aevum].chaos = -9.5;
      bb.cities[CityName.Chongqing].chaos = -15;
      bb.cities[CityName.NewTokyo].chaos = 0;
      bb.cities[CityName.Ishima].chaos = 1;
      bb.cities[CityName.Volhaven].chaos = 10;

      bb.completeAction(Player, {
        type: BladeburnerActionType.General,
        name: BladeburnerGeneralActionName.InciteViolence,
      });

      expect(bb.cities[CityName.Sector12].chaos).toBe(1);
      expect(bb.cities[CityName.Aevum].chaos).toBe(0.5);
      expect(bb.cities[CityName.Chongqing].chaos).toBe(0);
      expect(bb.cities[CityName.NewTokyo].chaos).toBeCloseTo(10 + 10 / Math.log10(10), 6);
      expect(bb.cities[CityName.Ishima].chaos).toBeCloseTo(11 + 11 / Math.log10(11), 6);
      expect(bb.cities[CityName.Volhaven].chaos).toBeCloseTo(20 + 20 / Math.log10(20), 6);

      for (const city of Object.values(bb.cities)) {
        expect(Number.isFinite(city.chaos)).toBe(true);
      }
    });

    test("calculateStaminaPenalty() and calculateMaxStamina() handle zero/negative/NaN stamina safely", () => {
      const { bb } = initBladeburner();

      // calculateStaminaPenalty edge cases -> all return 0 cleanly
      const badCases: readonly [number, number][] = [
        [0, 0],
        [-10, 5],
        [Number.NaN, 5],
        [100, 0],
        [100, -5],
        [100, Number.NaN],
      ];
      for (const [maxStam, stam] of badCases) {
        bb.maxStamina = maxStam;
        bb.stamina = stam;
        expect(bb.calculateStaminaPenalty()).toBe(0);
      }

      // Positive control
      bb.maxStamina = 100;
      bb.stamina = 25;
      expect(bb.calculateStaminaPenalty()).toBe(0.5);
      bb.stamina = 80;
      expect(bb.calculateStaminaPenalty()).toBe(1);

      // calculateMaxStamina with oldMax <= 0 / NaN / stamina = NaN must NOT produce NaN or throw
      for (const [oldMax, oldStam] of [
        [0, 0],
        [-5, 10],
        [Number.NaN, 10],
        [100, Number.NaN],
      ] as const) {
        bb.maxStamina = oldMax;
        bb.stamina = oldStam;
        expect(() => bb.calculateMaxStamina()).not.toThrow();
        expect(Number.isFinite(bb.maxStamina)).toBe(true);
        expect(bb.maxStamina).toBeGreaterThan(0);
        expect(bb.stamina).toBe(bb.maxStamina);
      }
    });
  });

  describe("4. Engine.start() this-Binding & Crash Resilience + Prestige Promise Resets (PR #3B)", () => {
    test("Engine.start() preserves Engine.isRunning on setTimeout tick 2+ and reschedules cleanly via finally when a tick subscriber throws", () => {
      jest.useFakeTimers();
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      const caughtAlerts: unknown[] = [];
      jest.spyOn(ExceptionAlert, "exceptionAlert").mockImplementation((err: unknown) => {
        caughtAlerts.push(err);
      });
      let unsubscribe: (() => void) | null = null;
      try {
        const t0 = 1_713_000_000_000;
        jest.setSystemTime(t0);
        Engine._lastUpdate = t0;
        Engine.isRunning = false;

        // Tick 1: direct invocation
        Engine.start();
        expect(Engine.isRunning).toBe(true);
        expect(jest.getTimerCount()).toBe(1);

        // Tick 2: fired via setTimeout(() => Engine.start(), ...) — reset flag to prove tick 2 sets Engine.isRunning
        Engine.isRunning = false;
        jest.advanceTimersByTime(CONSTANTS.MilliPerCycle);
        expect(Engine.isRunning).toBe(true);
        expect(jest.getTimerCount()).toBe(1);

        // Inject a throwing subscriber on GameCycleEvents: pre-PR #3B froze the loop permanently!
        unsubscribe = GameCycleEvents.subscribe(() => {
          throw new Error("simulated-subscriber-crash");
        });
        jest.advanceTimersByTime(CONSTANTS.MilliPerCycle);

        expect(caughtAlerts.length).toBeGreaterThanOrEqual(1);
        expect(errSpy).toHaveBeenCalled();
        // Critical PR #3B invariant: finally block STILL rescheduled the next tick!
        expect(jest.getTimerCount()).toBe(1);

        // Remove bad subscriber and verify the engine loop continues updating on tick 4
        unsubscribe();
        unsubscribe = null;
        const updateSpy = jest.spyOn(Engine, "updateGame");
        jest.advanceTimersByTime(CONSTANTS.MilliPerCycle);
        expect(updateSpy).toHaveBeenCalledTimes(1);
        expect(jest.getTimerCount()).toBe(1);
      } finally {
        unsubscribe?.();
        jest.clearAllTimers();
        jest.useRealTimers();
      }
    });

    test("prestigeAugmentation() and prestigeSourceFile() reset CorporationPromise, GangPromise, and BladeburnerPromise", () => {
      const seedPendingPromises = (): void => {
        CorporationPromise.promise = new Promise(() => {});
        CorporationPromise.resolve = () => {};
        GangPromise.promise = new Promise(() => {});
        GangPromise.resolve = () => {};
        BladeburnerPromise.promise = new Promise(() => {});
        BladeburnerPromise.resolve = () => {};
      };

      // 1. prestigeAugmentation()
      seedPendingPromises();
      prestigeAugmentation();
      expect(CorporationPromise.promise).toBeNull();
      expect(CorporationPromise.resolve).toBeNull();
      expect(GangPromise.promise).toBeNull();
      expect(GangPromise.resolve).toBeNull();
      expect(BladeburnerPromise.promise).toBeNull();
      expect(BladeburnerPromise.resolve).toBeNull();

      // 2. prestigeSourceFile()
      seedPendingPromises();
      prestigeSourceFile(true);
      expect(CorporationPromise.promise).toBeNull();
      expect(CorporationPromise.resolve).toBeNull();
      expect(GangPromise.promise).toBeNull();
      expect(GangPromise.resolve).toBeNull();
      expect(BladeburnerPromise.promise).toBeNull();
      expect(BladeburnerPromise.resolve).toBeNull();
    });
  });
});
