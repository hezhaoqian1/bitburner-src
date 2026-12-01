import { jest } from "@jest/globals";
import { CityName, CorpEmployeeJob, CorpUnlockName, IndustryType } from "@enums";
import { Player } from "@player";
import { currentNodeMults } from "../../src/BitNode/BitNodeMultipliers";
import { createDivision, makeProduct, research } from "../../src/Corporation/Actions";
import { Corporation } from "../../src/Corporation/Corporation";
import * as corpConstants from "../../src/Corporation/data/Constants";
import { IndustryResearchTrees, resetIndustryResearchTrees } from "../../src/Corporation/data/IndustryData";
import { OfficeSpace } from "../../src/Corporation/OfficeSpace";
import { getSaveData, loadGame } from "../../src/SaveObject";
import { Settings } from "../../src/Settings/Settings";
import { JSONSet } from "../../src/Types/Jsonable";
import { Replacer, Reviver } from "../../src/utils/GenericReviver";
import type { CorpResearchName } from "@nsdefs";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function createTestCorp(): Corporation {
  const corp = new Corporation({ name: "Q11bCorp", seedFunded: false });
  corp.funds = 1e20;
  corp.unlocks.add(CorpUnlockName.SmartSupply);
  Player.corporation = corp;
  return corp;
}

describe("Audit Wave Q11-B — Corporation Core & Save Hydration (CORP-1, CORP-2, CORP-3, CORP-6, CORP-7a)", () => {
  let savedSuppressLoadPopups = false;

  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    setupBasicTestingEnvironment();
    savedSuppressLoadPopups = Settings.SuppressLoadPopups;
    Settings.SuppressLoadPopups = true;
    resetIndustryResearchTrees();
    Player.corporation = null;
  });

  afterEach(() => {
    Settings.SuppressLoadPopups = savedSuppressLoadPopups;
    resetIndustryResearchTrees();
    Player.corporation = null;
    jest.restoreAllMocks();
  });

  test("CORP-1: Smart Supply clamps negative IEEE-754 freeSpace overshoot and does not cap worseAmt at 1e99", () => {
    const corp = createTestCorp();
    createDivision(corp, IndustryType.Agriculture, "Agri");
    const div = corp.divisions.get("Agri");
    if (!div) throw new Error("Expected Agri division");
    const warehouse = div.warehouses[CityName.Sector12];
    if (!warehouse) throw new Error("Expected Sector-12 warehouse");

    // 1. Reproduce exact IEEE-754 warehouse.sizeUsed > warehouse.size overshoot (5 * 0.03 + 19970 * 0.005 = 100.00000000000001)
    warehouse.size = 100;
    warehouse.smartSupplyEnabled = true;
    warehouse.smartSupplyStore = 10;
    warehouse.smartSupplyOptions.Water = "none";
    warehouse.smartSupplyOptions.Chemicals = "none";
    warehouse.materials.Food.stored = 5;
    warehouse.materials["Real Estate"].buyAmount = 1997; // 1997 * 10s = 19970 units bought before smart-supply runs
    div.updateWarehouseSizeUsed(warehouse);
    expect(warehouse.sizeUsed).toBeCloseTo(0.15, 10);

    jest.spyOn(console, "warn").mockImplementation(() => {});
    corp.state.state = corpConstants.stateNames.indexOf("PURCHASE");
    const realEstateCost = 19970 * warehouse.materials["Real Estate"].marketPrice;
    const [, expenses] = div.processMaterials(1, corp);

    // Smart supply must NOT buy negative amounts, corrupt stored/quality/averagePrice, or deduct negative expenses
    expect(warehouse.materials.Water.stored).toBe(0);
    expect(warehouse.materials.Chemicals.stored).toBe(0);
    expect(warehouse.materials.Water.buyAmount).toBe(0);
    expect(warehouse.materials.Chemicals.buyAmount).toBe(0);
    expect(Number.isFinite(warehouse.materials.Water.quality)).toBe(true);
    expect(Number.isFinite(warehouse.materials.Water.averagePrice)).toBe(true);
    expect(expenses).toBeGreaterThanOrEqual(realEstateCost);
    // Confirm IEEE-754 overshoot actually occurred on level-1 warehouse (and was NOT masked by negative smart-supply buys)
    expect(warehouse.sizeUsed).toBeGreaterThan(warehouse.size);

    // 2. High-scale smartSupplyStore (> 1e99) must not be capped by hardcoded worseAmt = 1e99
    const corp2 = createTestCorp();
    createDivision(corp2, IndustryType.Agriculture, "MegaAgri");
    const megaDiv = corp2.divisions.get("MegaAgri");
    if (!megaDiv) throw new Error("Expected MegaAgri division");
    const megaWh = megaDiv.warehouses[CityName.Sector12];
    if (!megaWh) throw new Error("Expected Sector-12 warehouse");

    megaWh.size = 1e120;
    megaWh.smartSupplyEnabled = true;
    megaWh.smartSupplyStore = 1e105;
    megaWh.smartSupplyOptions.Water = "none";
    megaWh.smartSupplyOptions.Chemicals = "none";
    corp2.state.state = corpConstants.stateNames.indexOf("PURCHASE");
    megaDiv.processMaterials(1, corp2);

    // Water reqMat = 0.5, 10s cycle => expected purchase = 5e105 (would be capped at 5e98 with 1e99 bug)
    expect(megaWh.materials.Water.stored).toBeGreaterThan(1e104);
  });

  test("CORP-2: Division weighted averages and purchase expenses remain finite on extreme values", () => {
    // 1. PURCHASE non-smart-supply weighted average + expense saturation
    const corp = createTestCorp();
    createDivision(corp, IndustryType.Agriculture, "Agri");
    const div = corp.divisions.get("Agri");
    if (!div) throw new Error("Expected Agri division");
    const wh = div.warehouses[CityName.Sector12];
    const office = div.offices[CityName.Sector12];
    if (!wh || !office) throw new Error("Expected Sector-12 office and warehouse");

    wh.size = 1e300;
    wh.smartSupplyEnabled = false;
    wh.materials.Hardware.stored = 1e250;
    wh.materials.Hardware.quality = 1e100;
    wh.materials.Hardware.averagePrice = 1e100;
    wh.materials.Hardware.marketPrice = 1e200;
    wh.materials.Hardware.buyAmount = 1e200;
    office.totalSalary = Number.MAX_VALUE;
    div.updateWarehouseSizeUsed(wh);

    corp.state.state = corpConstants.stateNames.indexOf("PURCHASE");
    const [, nonSmartExpenses] = div.processMaterials(1, corp);
    expect(Number.isFinite(wh.materials.Hardware.quality)).toBe(true);
    expect(wh.materials.Hardware.quality).toBeGreaterThanOrEqual(0.1);
    expect(Number.isFinite(wh.materials.Hardware.averagePrice)).toBe(true);
    expect(Number.isFinite(nonSmartExpenses)).toBe(true);
    expect(nonSmartExpenses).toBe(Number.MAX_VALUE);

    // 2. PURCHASE smart-supply weighted average + expense saturation
    wh.materials.Hardware.buyAmount = 0;
    office.totalSalary = 0;
    wh.smartSupplyEnabled = true;
    wh.smartSupplyStore = 1e200;
    wh.smartSupplyOptions.Water = "none";
    wh.smartSupplyOptions.Chemicals = "none";
    wh.materials.Water.stored = 1e250;
    wh.materials.Water.quality = 1e100;
    wh.materials.Water.averagePrice = 1e100;
    wh.materials.Water.marketPrice = 1e200;
    wh.materials.Chemicals.stored = 1e250;
    wh.materials.Chemicals.quality = 1e100;
    wh.materials.Chemicals.averagePrice = 1e100;
    wh.materials.Chemicals.marketPrice = 1e200;
    div.updateWarehouseSizeUsed(wh);

    const [, smartExpenses] = div.processMaterials(1, corp);
    expect(Number.isFinite(wh.materials.Water.quality)).toBe(true);
    expect(Number.isFinite(wh.materials.Water.averagePrice)).toBe(true);
    expect(Number.isFinite(smartExpenses)).toBe(true);
    expect(smartExpenses).toBe(Number.MAX_VALUE);

    // 3. PRODUCTION materials weighted average
    office.hireRandomEmployee(CorpEmployeeJob.Operations);
    office.hireRandomEmployee(CorpEmployeeJob.Engineer);
    office.calculateEmployeeProductivity(corp, div);
    wh.materials.Water.stored = 1e50;
    wh.materials.Water.quality = 10;
    wh.materials.Chemicals.stored = 1e50;
    wh.materials.Chemicals.quality = 10;
    wh.materials.Plants.stored = 1e250;
    wh.materials.Plants.quality = 1e100;
    wh.materials.Plants.averagePrice = 1e100;
    wh.materials.Plants.marketPrice = 1e100;
    div.updateWarehouseSizeUsed(wh);

    corp.state.state = corpConstants.stateNames.indexOf("PRODUCTION");
    div.processMaterials(1, corp);
    expect(Number.isFinite(wh.materials.Plants.quality)).toBe(true);
    expect(wh.materials.Plants.quality).toBeGreaterThanOrEqual(1);
    expect(Number.isFinite(wh.materials.Plants.averagePrice)).toBe(true);

    // 4. PRODUCTION products effectiveRating weighted average
    createDivision(corp, IndustryType.Tobacco, "Tobacco");
    const tobDiv = corp.divisions.get("Tobacco");
    if (!tobDiv) throw new Error("Expected Tobacco division");
    const tobWh = tobDiv.warehouses[CityName.Sector12];
    const tobOffice = tobDiv.offices[CityName.Sector12];
    if (!tobWh || !tobOffice) throw new Error("Expected Tobacco Sector-12 office and warehouse");

    tobOffice.hireRandomEmployee(CorpEmployeeJob.Operations);
    tobOffice.hireRandomEmployee(CorpEmployeeJob.Engineer);
    tobOffice.calculateEmployeeProductivity(corp, tobDiv);
    makeProduct(corp, tobDiv, CityName.Sector12, "Prod1", 1e9, 1e9);
    const product = tobDiv.products.get("Prod1");
    if (!product) throw new Error("Expected Prod1");
    product.finished = true;
    product.developmentProgress = 100;
    product.rating = 1e200;
    product.cityData[CityName.Sector12].stored = 1e250;
    product.cityData[CityName.Sector12].effectiveRating = 1e200;
    tobWh.size = 1e300;
    tobWh.materials.Plants.stored = 1e50;
    tobWh.materials.Plants.quality = 10;
    tobDiv.updateWarehouseSizeUsed(tobWh);

    corp.state.state = corpConstants.stateNames.indexOf("PRODUCTION");
    tobDiv.processProducts(1, corp);
    expect(Number.isFinite(product.cityData[CityName.Sector12].effectiveRating)).toBe(true);
    expect(product.cityData[CityName.Sector12].effectiveRating).toBeGreaterThan(0);
  });

  test("CORP-3: determineCycleValuation saturates positive overflow to Number.MAX_VALUE instead of collapsing to $10b or NaN", () => {
    const origMult = currentNodeMults.CorporationValuation;
    try {
      currentNodeMults.CorporationValuation = 1;
      const corp = createTestCorp();

      // 1. Public corp positive overflow
      corp.public = true;
      corp.dividendRate = 0;
      corp.funds = 1e308;
      corp.totalAssets = 1e308;
      corp.previousTotalAssets = 0;
      corp.numberOfOfficesAndWarehouses = 20;
      expect(corp.determineCycleValuation()).toBe(Number.MAX_VALUE);

      // 2. Private corp positive overflow (previously Infinity % 1e6 produced NaN -> collapsed to 10e9)
      corp.public = false;
      corp.funds = 1e308;
      corp.totalAssets = 1e308;
      corp.previousTotalAssets = 0;
      corp.numberOfOfficesAndWarehouses = 50;
      expect(corp.determineCycleValuation()).toBe(Number.MAX_VALUE);

      // 3. Valuation multiplier overflow (finite val * mult -> Infinity)
      currentNodeMults.CorporationValuation = 2;
      corp.public = true;
      corp.funds = Number.MAX_VALUE / 1.5;
      corp.totalAssets = corp.funds;
      corp.previousTotalAssets = corp.funds;
      corp.numberOfOfficesAndWarehouses = 0;
      expect(corp.determineCycleValuation()).toBe(Number.MAX_VALUE);

      // 4. Negative infinity / NaN still safely falls back to base valuation (10e9 * mult)
      currentNodeMults.CorporationValuation = 1;
      corp.public = false;
      corp.funds = Number.NEGATIVE_INFINITY;
      corp.totalAssets = 0;
      corp.previousTotalAssets = 0;
      corp.numberOfOfficesAndWarehouses = 0;
      expect(corp.determineCycleValuation()).toBe(10e9);

      corp.funds = Number.NaN;
      expect(corp.determineCycleValuation()).toBe(10e9);

      // 5. Normal finite private valuation rounds down to nearest million
      corp.funds = 30e9 + 123456;
      corp.totalAssets = 0;
      corp.previousTotalAssets = 0;
      corp.numberOfOfficesAndWarehouses = 0;
      expect(corp.determineCycleValuation()).toBe(20e9);
    } finally {
      currentNodeMults.CorporationValuation = origMult;
    }
  });

  test("CORP-6: OfficeSpace.autoAssignJob rejects invalid targets and Division PRODUCTION clears stale productionAmount", () => {
    // 1. OfficeSpace.autoAssignJob rejects negative, fractional, NaN, and infinite targets
    const office = new OfficeSpace({ city: CityName.Sector12, size: 6 });
    office.hireRandomEmployee(CorpEmployeeJob.Unassigned);
    office.hireRandomEmployee(CorpEmployeeJob.Unassigned);
    office.hireRandomEmployee(CorpEmployeeJob.Unassigned);
    expect(office.employeeNextJobs[CorpEmployeeJob.Unassigned]).toBe(3);

    for (const badTarget of [-1, -100, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(office.autoAssignJob(CorpEmployeeJob.Operations, badTarget)).toBe(false);
      expect(office.employeeNextJobs[CorpEmployeeJob.Operations]).toBe(0);
      expect(office.employeeNextJobs[CorpEmployeeJob.Unassigned]).toBe(3);
    }

    // Valid integer assignments still work
    expect(office.autoAssignJob(CorpEmployeeJob.Operations, 2)).toBe(true);
    expect(office.employeeNextJobs[CorpEmployeeJob.Operations]).toBe(2);
    expect(office.employeeNextJobs[CorpEmployeeJob.Unassigned]).toBe(1);
    expect(office.autoAssignJob(CorpEmployeeJob.Operations, -0)).toBe(true);
    expect(Object.is(office.employeeNextJobs[CorpEmployeeJob.Operations], 0)).toBe(true);
    expect(office.employeeNextJobs[CorpEmployeeJob.Unassigned]).toBe(3);

    // 2. Division PRODUCTION resets stale productionAmount when outputAmount === 0 or producibleFrac === 0
    const corp = createTestCorp();
    createDivision(corp, IndustryType.Agriculture, "Agri");
    const div = corp.divisions.get("Agri");
    if (!div) throw new Error("Expected Agri division");
    const wh = div.warehouses[CityName.Sector12];
    const divOffice = div.offices[CityName.Sector12];
    if (!wh || !divOffice) throw new Error("Expected Sector-12 warehouse and office");

    divOffice.hireRandomEmployee(CorpEmployeeJob.Operations);
    divOffice.hireRandomEmployee(CorpEmployeeJob.Engineer);
    divOffice.calculateEmployeeProductivity(corp, div);
    wh.size = 10_000;
    wh.materials.Water.stored = 1000;
    wh.materials.Chemicals.stored = 1000;
    div.updateWarehouseSizeUsed(wh);

    // Cycle 1: produce both Plants and Food -> both have productionAmount > 0
    corp.state.state = corpConstants.stateNames.indexOf("PRODUCTION");
    div.processMaterials(1, corp);
    expect(wh.materials.Plants.productionAmount).toBeGreaterThan(0);
    expect(wh.materials.Food.productionAmount).toBeGreaterThan(0);

    // Cycle 2: limit Plants production to 0 -> Plants.productionAmount MUST reset to 0 while Food continues
    wh.materials.Plants.productionLimit = 0;
    div.processMaterials(1, corp);
    expect(wh.materials.Plants.productionAmount).toBe(0);
    expect(wh.materials.Food.productionAmount).toBeGreaterThan(0);

    // Cycle 3: remove limit and drain Water to 0 (producibleFrac === 0 else branch) -> BOTH produced materials reset to 0
    wh.materials.Plants.productionLimit = null;
    div.processMaterials(1, corp);
    expect(wh.materials.Plants.productionAmount).toBeGreaterThan(0);
    expect(wh.materials.Food.productionAmount).toBeGreaterThan(0);

    wh.materials.Water.stored = 0;
    div.processMaterials(1, corp);
    expect(wh.materials.Plants.productionAmount).toBe(0);
    expect(wh.materials.Food.productionAmount).toBe(0);
    expect(wh.materials.Water.productionAmount).toBe(0);
    expect(wh.materials.Chemicals.productionAmount).toBe(0);
  });

  test("CORP-7a: loadGame and createDivision hydrate IndustryResearchTrees while save preview remains side-effect-free", async () => {
    const corp = createTestCorp();
    createDivision(corp, IndustryType.Agriculture, "Agri1");
    const agri1 = corp.divisions.get("Agri1");
    if (!agri1) throw new Error("Expected Agri1");

    agri1.researchPoints = 1e9;
    research(agri1, "Hi-Tech R&D Laboratory");
    research(agri1, "Market-TA.I");
    expect(agri1.researched.has("Hi-Tech R&D Laboratory")).toBe(true);
    expect(agri1.researched.has("Market-TA.I")).toBe(true);

    // Save full game state
    const saveData = await getSaveData(false);
    const playerSnapshot = JSON.stringify(Player, Replacer);

    // Reset global IndustryResearchTrees to simulate cold restart / save preview
    resetIndustryResearchTrees();
    expect(IndustryResearchTrees[IndustryType.Agriculture].researched.size).toBe(0);

    // Preview-reviving Player JSON must NOT mutate global IndustryResearchTrees
    const previewPlayer: unknown = JSON.parse(playerSnapshot, Reviver);
    expect(previewPlayer).toBeDefined();
    expect(IndustryResearchTrees[IndustryType.Agriculture].researched.size).toBe(0);

    // Full loadGame() must immediately hydrate IndustryResearchTrees before any market tick runs
    const loaded = await loadGame(saveData);
    expect(loaded).toBe(true);
    expect(IndustryResearchTrees[IndustryType.Agriculture].researched.has("Hi-Tech R&D Laboratory")).toBe(true);
    expect(IndustryResearchTrees[IndustryType.Agriculture].researched.has("Market-TA.I")).toBe(true);

    // Creating a second Agriculture division immediately after load inherits all researches
    const loadedCorp = Player.corporation;
    if (!loadedCorp) throw new Error("Expected loaded corporation");
    createDivision(loadedCorp, IndustryType.Agriculture, "Agri2");
    const agri2 = loadedCorp.divisions.get("Agri2");
    if (!agri2) throw new Error("Expected Agri2");
    expect(agri2.researched.has("Hi-Tech R&D Laboratory")).toBe(true);
    expect(agri2.researched.has("Market-TA.I")).toBe(true);

    // Direct createDivision after isolated Corporation revive (where existing division has treeInitialized = false)
    const corpJson = JSON.stringify(loadedCorp, Replacer);
    resetIndustryResearchTrees();
    expect(IndustryResearchTrees[IndustryType.Agriculture].researched.size).toBe(0);
    const revivedCorp: unknown = JSON.parse(corpJson, Reviver);
    if (!(revivedCorp instanceof Corporation)) throw new Error("Expected Corporation");
    Player.corporation = revivedCorp;

    createDivision(revivedCorp, IndustryType.Agriculture, "Agri3");
    const agri3 = revivedCorp.divisions.get("Agri3");
    if (!agri3) throw new Error("Expected Agri3");
    expect(agri3.researched.has("Hi-Tech R&D Laboratory")).toBe(true);
    expect(agri3.researched.has("Market-TA.I")).toBe(true);
  });

  test("CORP-7a (multi-division & out-of-order): 2-pass sync unifies mismatched same-industry divisions in loadGame and createDivision, and handles child-before-parent research sets", async () => {
    // a. Legacy save with two same-industry divisions in Map order Agri1 -> Agri2 where Agri1 is missing "Market-TA.I"
    const corp = createTestCorp();
    createDivision(corp, IndustryType.Agriculture, "Agri1");
    createDivision(corp, IndustryType.Agriculture, "Agri2");
    const origAgri1 = corp.divisions.get("Agri1");
    const origAgri2 = corp.divisions.get("Agri2");
    if (!origAgri1 || !origAgri2) throw new Error("Expected Agri1 and Agri2");

    origAgri1.researched = new JSONSet<CorpResearchName>(["Hi-Tech R&D Laboratory"]);
    // Also place child before parent on Agri2 to test out-of-order child-before-parent hydration
    origAgri2.researched = new JSONSet<CorpResearchName>(["Market-TA.I", "Hi-Tech R&D Laboratory"]);

    const saveData = await getSaveData(false);
    const corpJson = JSON.stringify(corp, Replacer);

    // 1. loadGame() must unify Agri1, Agri2, and IndustryResearchTrees.Agriculture via 2-pass sync
    resetIndustryResearchTrees();
    const loaded = await loadGame(saveData);
    expect(loaded).toBe(true);

    const loadedCorp = Player.corporation;
    if (!loadedCorp) throw new Error("Expected loaded corporation");
    const loadedAgri1 = loadedCorp.divisions.get("Agri1");
    const loadedAgri2 = loadedCorp.divisions.get("Agri2");
    if (!loadedAgri1 || !loadedAgri2) throw new Error("Expected loaded Agri1 and Agri2");

    expect(IndustryResearchTrees[IndustryType.Agriculture].researched.has("Hi-Tech R&D Laboratory")).toBe(true);
    expect(IndustryResearchTrees[IndustryType.Agriculture].researched.has("Market-TA.I")).toBe(true);
    expect(loadedAgri1.researched.has("Hi-Tech R&D Laboratory")).toBe(true);
    expect(loadedAgri1.researched.has("Market-TA.I")).toBe(true);
    expect(loadedAgri2.researched.has("Hi-Tech R&D Laboratory")).toBe(true);
    expect(loadedAgri2.researched.has("Market-TA.I")).toBe(true);
    // Verify tree node multipliers actually activate when child came before parent
    expect(loadedAgri1.getScientificResearchMultiplier()).toBeGreaterThan(1);

    // 2. Direct createDivision() without loadGame() must also unify Agri1, Agri2, and newly created Agri3
    resetIndustryResearchTrees();
    const revivedCorp: unknown = JSON.parse(corpJson, Reviver);
    if (!(revivedCorp instanceof Corporation)) throw new Error("Expected Corporation");
    Player.corporation = revivedCorp;

    createDivision(revivedCorp, IndustryType.Agriculture, "Agri3");
    const revivedAgri1 = revivedCorp.divisions.get("Agri1");
    const revivedAgri2 = revivedCorp.divisions.get("Agri2");
    const revivedAgri3 = revivedCorp.divisions.get("Agri3");
    if (!revivedAgri1 || !revivedAgri2 || !revivedAgri3) throw new Error("Expected Agri1, Agri2, and Agri3");

    expect(revivedAgri1.researched.has("Hi-Tech R&D Laboratory")).toBe(true);
    expect(revivedAgri1.researched.has("Market-TA.I")).toBe(true);
    expect(revivedAgri2.researched.has("Hi-Tech R&D Laboratory")).toBe(true);
    expect(revivedAgri2.researched.has("Market-TA.I")).toBe(true);
    expect(revivedAgri3.researched.has("Hi-Tech R&D Laboratory")).toBe(true);
    expect(revivedAgri3.researched.has("Market-TA.I")).toBe(true);
  });
});
