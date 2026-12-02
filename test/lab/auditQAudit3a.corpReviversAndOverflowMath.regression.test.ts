import { CityName, CorpEmployeeJob, CorpUpgradeName, IndustryType } from "@enums";
import { setPlayer } from "@player";
import { Corporation } from "../../src/Corporation/Corporation";
import { Division } from "../../src/Corporation/Division";
import { Material } from "../../src/Corporation/Material";
import { Product } from "../../src/Corporation/Product";
import { stateNames } from "../../src/Corporation/data/Constants";
import { resetIndustryResearchTrees } from "../../src/Corporation/data/IndustryData";
import { PlayerObject } from "../../src/PersonObjects/Player/PlayerObject";
import { Replacer, Reviver } from "../../src/utils/GenericReviver";

function reviveCtor(ctor: string, data: Record<string, unknown>): unknown {
  return JSON.parse(JSON.stringify({ ctor, data }), Reviver);
}

describe("Wave Q-Audit-3A: Corporation Revivers, Late-Game Market-TA.II Log-Space Math & Infinity Production Guards", () => {
  beforeEach(() => {
    setPlayer(new PlayerObject());
    resetIndustryResearchTrees();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    resetIndustryResearchTrees();
  });

  test("Bug 1A: Division, Material, and Product revivers sanitize negative/corrupt fields and runtime guards prevent NaN", () => {
    // 1. Division.jsonReviver clamps negative factors/stats to 0 and non-positive productionMult to 1
    const baseDiv = new Division({ name: "TestAgri", industry: IndustryType.Agriculture });
    const divEnvelope = JSON.parse(JSON.stringify(baseDiv, Replacer)) as {
      ctor: string;
      data: Record<string, unknown>;
    };
    const revivedDiv = reviveCtor("Division", {
      ...divEnvelope.data,
      researchPoints: -100,
      awareness: -50,
      popularity: -25,
      startingCost: -1e9,
      realEstateFactor: -0.5,
      researchFactor: -0.2,
      hardwareFactor: -0.3,
      robotFactor: -0.4,
      aiCoreFactor: -0.1,
      advertisingFactor: -0.2,
      productionMult: -5,
    });
    expect(revivedDiv).toBeInstanceOf(Division);
    if (!(revivedDiv instanceof Division)) {
      throw new Error("Expected Division instance");
    }
    expect(revivedDiv.researchPoints).toBe(0);
    expect(revivedDiv.awareness).toBe(0);
    expect(revivedDiv.popularity).toBe(0);
    expect(revivedDiv.startingCost).toBe(0);
    expect(revivedDiv.realEstateFactor).toBe(0);
    expect(revivedDiv.researchFactor).toBe(0);
    expect(revivedDiv.hardwareFactor).toBe(0);
    expect(revivedDiv.robotFactor).toBe(0);
    expect(revivedDiv.aiCoreFactor).toBe(0);
    expect(revivedDiv.advertisingFactor).toBe(0);
    expect(revivedDiv.productionMult).toBe(1);

    // Zero productionMult also clamps to 1
    const zeroMultDiv = reviveCtor("Division", {
      ...divEnvelope.data,
      productionMult: 0,
    });
    expect(zeroMultDiv).toBeInstanceOf(Division);
    if (zeroMultDiv instanceof Division) {
      expect(zeroMultDiv.productionMult).toBe(1);
    }

    // Runtime negative awareness/popularity/researchPoints must not yield NaN in getAdvertisingFactors or production quality
    const corp = new Corporation({ name: "GuardCorp", seedFunded: false });
    const chemDiv = new Division({ name: "GuardChem", industry: IndustryType.Chemical });
    chemDiv.awareness = -10;
    chemDiv.popularity = -10;
    chemDiv.advertisingFactor = 0.25;
    chemDiv.researchPoints = -100;
    chemDiv.researchFactor = 0.5;
    const advFactors = chemDiv.getAdvertisingFactors();
    for (const f of advFactors) {
      expect(Number.isFinite(f)).toBe(true);
      expect(f).toBeGreaterThanOrEqual(0);
    }
    const office = chemDiv.offices[CityName.Sector12];
    const warehouse = chemDiv.warehouses[CityName.Sector12];
    if (!office || !warehouse) {
      throw new Error("Expected Sector-12 office and warehouse");
    }
    office.employeeProductionByJob[CorpEmployeeJob.Operations] = 10;
    office.employeeProductionByJob[CorpEmployeeJob.Engineer] = 10;
    warehouse.size = 10_000;
    warehouse.materials.Plants.stored = 100;
    warehouse.materials.Water.stored = 100;
    warehouse.materials.Chemicals.stored = 0;
    corp.state.state = stateNames.indexOf("PRODUCTION");
    chemDiv.processMaterials(1, corp);
    expect(Number.isFinite(warehouse.materials.Chemicals.quality)).toBe(true);
    expect(warehouse.materials.Chemicals.quality).toBeGreaterThanOrEqual(1);

    // 2. Material.jsonReviver sanitizes productionLimit, buy/sell/import/export/uiMarketPrice, desiredSell*, marketTa*, while allowing negative productionAmount
    const revivedMat = reviveCtor("Material", {
      name: "Plants",
      productionLimit: -5,
      buyAmount: -10,
      actualSellAmount: -3,
      importAmount: -2,
      exportedLastCycle: -1,
      uiMarketPrice: -99,
      productionAmount: -4.5, // Legitimate negative consumption rate must be preserved
      desiredSellAmount: { bad: true },
      desiredSellPrice: ["bad"],
      marketTa1: 1,
      marketTa2: null,
    });
    expect(revivedMat).toBeInstanceOf(Material);
    if (!(revivedMat instanceof Material)) {
      throw new Error("Expected Material instance");
    }
    expect(revivedMat.productionLimit).toBeNull();
    expect(revivedMat.buyAmount).toBe(0);
    expect(revivedMat.actualSellAmount).toBe(0);
    expect(revivedMat.importAmount).toBe(0);
    expect(revivedMat.exportedLastCycle).toBe(0);
    expect(revivedMat.uiMarketPrice).toBe(0);
    expect(revivedMat.productionAmount).toBe(-4.5);
    expect(revivedMat.desiredSellAmount).toBe(0);
    expect(revivedMat.desiredSellPrice).toBe("");
    expect(revivedMat.marketTa1).toBe(true);
    expect(revivedMat.marketTa2).toBe(false);

    // Valid Material values (productionLimit: 0, string formulas, non-finite productionAmount fallback)
    const validMat = reviveCtor("Material", {
      name: "Food",
      productionLimit: 0,
      productionAmount: "bad",
      desiredSellAmount: "MAX",
      desiredSellPrice: "MP*2",
    });
    expect(validMat).toBeInstanceOf(Material);
    if (validMat instanceof Material) {
      expect(validMat.productionLimit).toBe(0);
      expect(validMat.productionAmount).toBe(0);
      expect(validMat.desiredSellAmount).toBe("MAX");
      expect(validMat.desiredSellPrice).toBe("MP*2");
    }

    // 3. Product.jsonReviver rejects negative productionLimit and negative stored while preserving 0 / positive
    const revivedProd = reviveCtor("Product", {
      name: "BadProd",
      cityData: {
        [CityName.Sector12]: {
          stored: -50,
          productionLimit: -10,
          effectiveRating: 5,
        },
        [CityName.Aevum]: {
          stored: 25,
          productionLimit: 0,
          effectiveRating: 5,
        },
      },
    });
    expect(revivedProd).toBeInstanceOf(Product);
    if (!(revivedProd instanceof Product)) {
      throw new Error("Expected Product instance");
    }
    expect(revivedProd.cityData[CityName.Sector12].stored).toBe(0);
    expect(revivedProd.cityData[CityName.Sector12].productionLimit).toBeNull();
    expect(revivedProd.cityData[CityName.Aevum].stored).toBe(25);
    expect(revivedProd.cityData[CityName.Aevum].productionLimit).toBe(0);
  });

  test("Bug 2A: Late-game Market-TA.II recovers in log-space when sqrtDenominator overflows to Infinity and markupMultiplier underflows to 0", () => {
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
    const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});

    const corp = new Corporation({ name: "OverflowSalesCorp", seedFunded: false });
    const div = new Division({ name: "MegaAgri", industry: IndustryType.Agriculture });
    const office = div.offices[CityName.Sector12];
    const warehouse = div.warehouses[CityName.Sector12];
    if (!office || !warehouse) {
      throw new Error("Expected Sector-12 office and warehouse");
    }

    // Configure individually finite positive sales factors whose product exceeds Number.MAX_VALUE (~1e318 > 1.8e308):
    // qualityFactor (~1e120) * marketFactor (100) * businessFactor (~1e26) * advFactor (~1e170) -> Infinity
    div.awareness = 1e250;
    div.popularity = 1e250;
    div.advertisingFactor = 0.4;
    office.employeeProductionByJob[CorpEmployeeJob.Business] = 1e30;

    const mat = warehouse.materials.Plants;
    mat.quality = 1e120;
    mat.markup = 1e118; // markupLimit = 100
    mat.demand = 100;
    mat.competition = 0; // marketFactor = 100
    mat.marketPrice = 1000;
    mat.stored = 100; // sellAmt = 10 / s over 10s cycle
    mat.desiredSellAmount = "MAX";
    mat.marketTa2 = true;

    const revenue = div.processSaleState(1, mat, corp, office, warehouse);

    expect(warnSpy).not.toHaveBeenCalled();
    expect(errSpy).not.toHaveBeenCalled();
    // Optimal price is ~100 * sqrt(1e318 / 10) >> marketPrice + markupLimit (1100)
    expect(Number.isFinite(mat.uiMarketPrice)).toBe(true);
    expect(mat.uiMarketPrice).toBeGreaterThan(1e150);
    // Log-space maxSellPerSecond must NOT underflow to 0 — full ~10/s sellAmt must actually sell
    expect(mat.actualSellAmount).toBeCloseTo(10, 6);
    expect(mat.stored).toBeCloseTo(0, 6);
    expect(Number.isFinite(revenue)).toBe(true);
    expect(revenue).toBeGreaterThan(1e150);

    // Normal finite fast-path still works accurately with zero warnings
    const normalDiv = new Division({ name: "NormalAgri", industry: IndustryType.Agriculture });
    const normalOffice = normalDiv.offices[CityName.Sector12];
    const normalWarehouse = normalDiv.warehouses[CityName.Sector12];
    if (!normalOffice || !normalWarehouse) {
      throw new Error("Expected Sector-12 office and warehouse for normal division");
    }
    normalDiv.awareness = 1000;
    normalDiv.popularity = 1000;
    normalOffice.employeeProductionByJob[CorpEmployeeJob.Business] = 50;
    const normalMat = normalWarehouse.materials.Plants;
    normalMat.quality = 10;
    normalMat.markup = 2;
    normalMat.demand = 80;
    normalMat.competition = 20;
    normalMat.marketPrice = 500;
    normalMat.stored = 100;
    normalMat.desiredSellAmount = "MAX";
    normalMat.marketTa2 = true;

    const normalRevenue = normalDiv.processSaleState(1, normalMat, corp, normalOffice, normalWarehouse);
    expect(Number.isFinite(normalRevenue)).toBe(true);
    expect(normalRevenue).toBeGreaterThan(0);
    expect(normalMat.actualSellAmount).toBeCloseTo(10, 6);
    expect(warnSpy).not.toHaveBeenCalled();
  });

  test("Bug 2B: Late-game prod = Infinity caps Material and Product production to finite stored inputs without collapsing to 0 or poisoning smartSupplyStore", () => {
    const corp = new Corporation({ name: "OverflowProdCorp", seedFunded: false });
    corp.state.state = stateNames.indexOf("PRODUCTION");
    corp.upgrades[CorpUpgradeName.SmartFactories].value = 1e300;

    // 1. Material production (Chemical: 1 Plants + 0.5 Water -> 1 Chemicals, totalMatSize = -0.025 <= 0)
    const chemDiv = new Division({ name: "MegaChem", industry: IndustryType.Chemical });
    const chemOffice = chemDiv.offices[CityName.Sector12];
    const chemWarehouse = chemDiv.warehouses[CityName.Sector12];
    if (!chemOffice || !chemWarehouse) {
      throw new Error("Expected Sector-12 office and warehouse for Chemical");
    }
    chemWarehouse.size = 10_000;
    chemOffice.employeeProductionByJob[CorpEmployeeJob.Operations] = 1e30;
    chemOffice.employeeProductionByJob[CorpEmployeeJob.Engineer] = 1e5;
    chemWarehouse.materials.Plants.stored = 1000;
    chemWarehouse.materials.Water.stored = 1000;
    chemWarehouse.materials.Chemicals.stored = 0;

    chemDiv.processMaterials(1, corp);

    expect(chemWarehouse.materials.Chemicals.stored).toBeCloseTo(1000, 6);
    expect(chemWarehouse.materials.Chemicals.productionAmount).toBeCloseTo(100, 6);
    expect(chemWarehouse.materials.Plants.stored).toBeCloseTo(0, 6);
    expect(chemWarehouse.materials.Water.stored).toBeCloseTo(500, 6);
    expect(Number.isFinite(chemWarehouse.smartSupplyStore)).toBe(true);

    // 2. Product production (Tobacco: 1 Plants -> 1 Product, netStorageSize = 0)
    const tobDiv = new Division({ name: "MegaTobacco", industry: IndustryType.Tobacco });
    const tobOffice = tobDiv.offices[CityName.Sector12];
    const tobWarehouse = tobDiv.warehouses[CityName.Sector12];
    if (!tobOffice || !tobWarehouse) {
      throw new Error("Expected Sector-12 office and warehouse for Tobacco");
    }
    tobWarehouse.size = 10_000;
    tobOffice.employeeProductionByJob[CorpEmployeeJob.Operations] = 1e30;
    tobOffice.employeeProductionByJob[CorpEmployeeJob.Engineer] = 1e5;
    tobWarehouse.materials.Plants.stored = 500;

    const product = new Product({
      name: "MegaSmoke",
      designInvest: 1e6,
      advertisingInvest: 1e6,
      creationJobFactors: {
        engineer: 10,
        management: 10,
        operations: 10,
        researchAndDevelopment: 10,
        business: 10,
      },
      creationProgress: 100,
    });
    product.developmentProgress = 100;
    product.requiredMaterials = { Plants: 1 };
    product.size = 0.05;
    product.rating = 100;
    product.cityData[CityName.Sector12].stored = 0;
    product.cityData[CityName.Sector12].productionLimit = null;

    tobDiv.processProduct(1, product, corp);

    expect(product.cityData[CityName.Sector12].stored).toBeCloseTo(500, 6);
    expect(product.cityData[CityName.Sector12].productionAmount).toBeCloseTo(50, 6);
    expect(tobWarehouse.materials.Plants.stored).toBeCloseTo(0, 6);
    expect(Number.isFinite(tobWarehouse.smartSupplyStore)).toBe(true);
  });
});
