import { CityName, CorpEmployeeJob, IndustryType } from "@enums";
import { Player } from "@player";
import { Corporation } from "../../src/Corporation/Corporation";
import { Division } from "../../src/Corporation/Division";
import { Material } from "../../src/Corporation/Material";
import { OfficeSpace } from "../../src/Corporation/OfficeSpace";
import { Product } from "../../src/Corporation/Product";
import { Warehouse } from "../../src/Corporation/Warehouse";
import { resetIndustryResearchTrees } from "../../src/Corporation/data/IndustryData";
import { calculateMarkupMultiplier } from "../../src/Corporation/helpers";
import { ModelIds, exampleDarknetServerData, exampleDarknetServerDetails } from "../../src/DarkNet/Enums";
import { checkPassword, getKingOfTheHillAltitude } from "../../src/DarkNet/effects/authentication";
import { calculateAuthenticationTime, getServerMigrationChargeValue } from "../../src/DarkNet/effects/effects";
import { getRamBlockRemoved } from "../../src/DarkNet/effects/ramblock";
import { DarknetServer } from "../../src/Server/DarknetServer";
import type { IPAddress } from "../../src/Types/strings";
import { Replacer, Reviver } from "../../src/utils/GenericReviver";
import { initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

describe("Retrospective Quality Audit Wave R3 + R1B — Nested Corp Revivers & Float/Div-by-Zero NaN (1.4, 2.1, 2.2, 2.4)", () => {
  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    setupBasicTestingEnvironment();
    resetIndustryResearchTrees();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    resetIndustryResearchTrees();
  });

  describe("Bug 1.4 — Nested Corp revivers (OfficeSpace, Warehouse, Material) & v44+ Spring Water guard", () => {
    test("OfficeSpace.jsonReviver recovers null job maps and negative numEmployees so tick 1 & hire never crash or divide by zero", () => {
      const div = JSON.parse(
        JSON.stringify({
          ctor: "Division",
          data: {
            name: "AgriOffice",
            industry: IndustryType.Agriculture,
            offices: {
              [CityName.Sector12]: {
                ctor: "OfficeSpace",
                data: {
                  city: CityName.Sector12,
                  size: 3,
                  numEmployees: -1,
                  employeeJobs: null,
                  employeeNextJobs: null,
                  employeeProductionByJob: null,
                },
              },
            },
          },
        }),
        Reviver,
      ) as Division;
      const corp = new Corporation({ name: "Corp", seedFunded: true });
      const office = div.offices[CityName.Sector12];
      expect(office).toBeInstanceOf(OfficeSpace);
      expect(office?.numEmployees).toBeGreaterThanOrEqual(0);
      expect(() => div.process(1, corp)).not.toThrow();
      expect(office?.hireRandomEmployee("Intern" as never)).toBe(true);
      expect(Number.isFinite(office?.avgMorale)).toBe(true);
      expect(Number.isFinite(office?.avgEnergy)).toBe(true);
    });

    test("Warehouse & Material revivers survive null materials, markup 0, null exports, and corrupt demand/competition ranges", () => {
      const wh = JSON.parse(
        JSON.stringify({
          ctor: "Warehouse",
          data: {
            city: CityName.Sector12,
            level: -5,
            size: Number.NaN,
            materials: null,
            smartSupplyOptions: null,
          },
        }),
        Reviver,
      ) as Warehouse;
      expect(wh).toBeInstanceOf(Warehouse);
      expect(wh.level).toBeGreaterThanOrEqual(1);
      expect(() => wh.updateMaterialSizeUsed()).not.toThrow();
      expect(Number.isFinite(wh.sizeUsed)).toBe(true);

      const mat = JSON.parse(
        JSON.stringify({
          ctor: "Material",
          data: {
            name: "Water",
            markup: 0,
            marketPrice: Number.NaN,
            exports: null,
            demandRange: null,
            competitionRange: null,
          },
        }),
        Reviver,
      ) as Material;
      expect(mat).toBeInstanceOf(Material);
      expect(Number.isFinite(mat.getMarkupLimit())).toBe(true);
      expect(Array.isArray(mat.exports)).toBe(true);
      expect(mat.demandRange.length).toBe(2);
      expect(mat.competitionRange.length).toBe(2);
      expect(() => mat.processMarket()).not.toThrow();
      expect(() => JSON.stringify(mat, Replacer)).not.toThrow();
    });

    test("v44+ Division with legacy 'Spring Water' industry does not crash updateResearchTree or multiplier getters", () => {
      const swDiv = JSON.parse(
        JSON.stringify({
          ctor: "Division",
          data: { name: "LegacySW", industry: "Spring Water" },
        }),
        Reviver,
      ) as Division;
      expect(() => swDiv.updateResearchTree()).not.toThrow();
      expect(Number.isFinite(swDiv.getAdvertisingMultiplier())).toBe(true);
      expect(Number.isFinite(swDiv.getEmployeeChaMultiplier())).toBe(true);
      expect(Number.isFinite(swDiv.getEmployeeCreMultiplier())).toBe(true);
      expect(Number.isFinite(swDiv.getEmployeeEffMultiplier())).toBe(true);
      expect(Number.isFinite(swDiv.getEmployeeIntMultiplier())).toBe(true);
    });
  });

  describe("Bug 2.1 — Division-by-zero & 0 * Infinity = NaN in Darknet formulas", () => {
    test("calculateAuthenticationTime, getServerMigrationChargeValue, and getRamBlockRemoved stay finite and never throw on degenerate inputs", () => {
      const details = {
        ...exampleDarknetServerDetails,
        depth: 2,
        difficulty: 5,
        requiredCharismaSkill: 10,
        blockedRam: 8,
      };
      const basePerson = structuredClone(Player);

      // threads = -4 causes 1 + 0.2 * (-5) === 0 -> Infinity and 0 * Infinity === NaN
      expect(Number.isFinite(calculateAuthenticationTime(details, basePerson, -4, 0))).toBe(true);
      // linear = true, threads = 0 -> 1 / 0 = Infinity
      expect(Number.isFinite(calculateAuthenticationTime(details, basePerson, 0, 0, true))).toBe(true);
      // charisma = -150 -> / 0
      const neg150 = { ...basePerson, skills: { ...basePerson.skills, charisma: -150 } };
      expect(Number.isFinite(calculateAuthenticationTime(details, neg150, 1, 0))).toBe(true);
      // charisma = -50 with depth > 1 -> underleveled / 0
      const neg50 = { ...basePerson, skills: { ...basePerson.skills, charisma: -50 } };
      expect(Number.isFinite(calculateAuthenticationTime(details, neg50, 1, 0))).toBe(true);

      // difficulty = -5 -> difficulty * 200 + 1000 === 0
      expect(Number.isFinite(getServerMigrationChargeValue({ ...details, difficulty: -5 }, basePerson, 1))).toBe(true);
      const neg500 = { ...basePerson, skills: { ...basePerson.skills, charisma: -500 } };
      expect(Number.isFinite(getServerMigrationChargeValue({ ...details, difficulty: -5 }, neg500, 1))).toBe(true);

      // difficulty = 10000 (0.92 ** 10001 === 0) * threads = Infinity -> 0 * Infinity = NaN -> clampNumber throws!
      expect(() =>
        getRamBlockRemoved({ ...details, difficulty: 10000 }, Number.POSITIVE_INFINITY, basePerson),
      ).not.toThrow();
      expect(
        Number.isFinite(getRamBlockRemoved({ ...details, difficulty: 10000 }, Number.POSITIVE_INFINITY, basePerson)),
      ).toBe(true);
    });
  });

  describe("Bug 2.2 — Corporation math NaN / Infinity propagation", () => {
    test("Product.finishProduct handles totalProd === 0 without poisoning stats or rating to NaN", () => {
      const corp = new Corporation({ name: "MathCorp", seedFunded: true });
      const div = new Division({ name: "TobaccoDiv", corp, industry: IndustryType.Tobacco });
      const prod = new Product({
        name: "P0",
        createCity: CityName.Sector12,
        designInvestment: 1e9,
        advertisingInvestment: 1e9,
      });
      prod.finishProduct(div);

      expect(Number.isFinite(prod.rating)).toBe(true);
      for (const stat of Object.values(prod.stats)) {
        expect(Number.isFinite(stat)).toBe(true);
      }
    });

    test("Division.process(0, corp) in START state does not divide by 0 into NaN revenue/expenses", () => {
      const corp = new Corporation({ name: "ZeroCycleCorp", seedFunded: true });
      const div = new Division({ name: "AgriZero", corp, industry: IndustryType.Agriculture });
      div.process(0, corp);

      expect(Number.isFinite(div.lastCycleRevenue)).toBe(true);
      expect(Number.isFinite(div.lastCycleExpenses)).toBe(true);
    });

    test("calculateMarkupMultiplier caps subnormal sellingPrice overflow instead of returning Infinity", () => {
      const mult = calculateMarkupMultiplier(1e-320, 100, 10);
      expect(Number.isFinite(mult)).toBe(true);
      expect(mult).toBeLessThanOrEqual(1e12);
    });

    test("Division.processSaleState Market-TA.II clamps overflowing optimalPrice so revenue never becomes Infinity", () => {
      const corp = new Corporation({ name: "Ta2Corp", seedFunded: true });
      const div = new Division({ name: "AgriTa2", corp, industry: IndustryType.Agriculture });
      const office = div.offices[CityName.Sector12];
      const wh = div.warehouses[CityName.Sector12];
      expect(office).toBeDefined();
      expect(wh).toBeDefined();
      if (!office || !wh) {
        throw new Error("Expected Sector-12 office and warehouse to exist");
      }
      // Exercise the `else` branch where sqrtDenominator > 0, denominator > 0, and markupLimit / denominator overflows to Infinity
      office.employeeProductionByJob[CorpEmployeeJob.Business] = 10;
      const water = wh.materials.Water;
      water.stored = 100;
      water.desiredSellAmount = "MAX";
      water.marketTa2 = true;
      water.quality = 1e200;
      water.markup = 1e-100;
      water.marketPrice = 10;

      const rev = div.processSaleState(1, water, corp, office, wh);
      expect(Number.isFinite(rev)).toBe(true);
      expect(Number.isFinite(water.uiMarketPrice)).toBe(true);
    });
  });

  describe("Bug 2.4 — NaN output in Darknet tripleModulo and globalMaxima minigames", () => {
    test("tripleModulo rejects 0 / empty / non-numeric input without producing NaN data", () => {
      const tmServer = new DarknetServer({
        ...exampleDarknetServerData,
        hostname: "tm-node",
        ip: "10.0.0.51" as IPAddress,
        modelId: ModelIds.tripleModulo,
        password: "1234",
        leftOffset: 0,
        isStationary: false,
      });

      for (const badInput of ["0", "-32", "-64", "", "   ", "abc", "Infinity"]) {
        const res = checkPassword(tmServer, badInput, 1, 0);
        expect(res.data).not.toBe("NaN");
        expect(res.message).not.toContain("NaN");
      }
    });

    test("globalMaxima handles non-numeric attempt and password '0' without returning NaN altitude", () => {
      const hillServer = new DarknetServer({
        ...exampleDarknetServerData,
        hostname: "hill-node",
        ip: "10.0.0.52" as IPAddress,
        modelId: ModelIds.globalMaxima,
        password: "1234",
        leftOffset: 0,
        isStationary: false,
      });
      const resNonNum = checkPassword(hillServer, "abc", 1, 0);
      expect(resNonNum.data).not.toBe("NaN");
      expect(resNonNum.message).not.toContain("NaN");

      const zeroHill = new DarknetServer({
        ...exampleDarknetServerData,
        hostname: "hill-zero",
        ip: "10.0.0.53" as IPAddress,
        modelId: ModelIds.globalMaxima,
        password: "0",
        leftOffset: 0,
        isStationary: false,
      });
      const alt = getKingOfTheHillAltitude(zeroHill, "0");
      expect(Number.isFinite(alt)).toBe(true);
    });
  });
});
