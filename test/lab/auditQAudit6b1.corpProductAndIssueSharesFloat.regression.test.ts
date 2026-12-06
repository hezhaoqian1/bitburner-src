import { CityName, CorpEmployeeJob, IndustryType } from "@enums";
import { issueNewShares } from "../../src/Corporation/Actions";
import { Corporation, resetCorporationPromise } from "../../src/Corporation/Corporation";
import { Division } from "../../src/Corporation/Division";
import { Product } from "../../src/Corporation/Product";
import * as corpConstants from "../../src/Corporation/data/Constants";
import { resetIndustryResearchTrees } from "../../src/Corporation/data/IndustryData";
import { issueNewSharesFailureReason } from "../../src/Corporation/helpers";
import { initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

function alignedMultipleOf10M(value: number): number {
  let exponent = Math.floor(Math.log2(value));
  if (Math.pow(2, exponent) > value) {
    exponent -= 1;
  }
  const shift = exponent - 52;
  const scale = Math.pow(2, shift);
  const mantissa = value / scale;
  const alignedMantissa = mantissa - (mantissa % 78125);
  return alignedMantissa * scale;
}

function createHighSharesPublicCorp(totalShares: number): Corporation {
  const corp = new Corporation({ name: "QAudit6B1Corp", seedFunded: true });
  corp.public = true;
  corp.valuation = 1e308;
  corp.sharePrice = 100;
  corp.funds = 1e308;
  corp.totalShares = totalShares;
  corp.numShares = totalShares * 0.5;
  corp.investorShares = totalShares * 0.25;
  corp.issuedShares = totalShares * 0.25;
  corp.issueNewSharesCooldown = 0;
  return corp;
}

describe("Wave Q-Audit-6B1 — Corporation Product & issueNewShares float overflow / NaN hardening", () => {
  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    setupBasicTestingEnvironment();
    resetIndustryResearchTrees();
  });

  afterEach(() => {
    resetCorporationPromise();
    resetIndustryResearchTrees();
    jest.restoreAllMocks();
  });

  describe("P1-1 — Product.createProduct() & finishProduct() overflow / 0 * Infinity NaN guards", () => {
    test("high finite employeeProd (1e308) at progress=100 and progress=1 with overflowing researchFactor never produces NaN or Infinity", () => {
      const corp = new Corporation({ name: "ProdOverflowCorp", seedFunded: true });
      const div = new Division({ name: "TobaccoDiv", corp, industry: IndustryType.Tobacco });
      div.researchPoints = 1e200;
      div.researchFactor = 2; // Math.pow(1e200, 2) overflows to Infinity

      const empProd = {
        [CorpEmployeeJob.Operations]: 0,
        [CorpEmployeeJob.Engineer]: 1e308,
        [CorpEmployeeJob.Business]: 0,
        [CorpEmployeeJob.Management]: 0,
        [CorpEmployeeJob.RandD]: 0,
        total: 1e308,
      };

      // Case 1: full 100% development in one tick (progress === 100)
      const fullProgressProduct = new Product({
        name: "FullProgressProd",
        createCity: CityName.Sector12,
        designInvestment: 1e12,
        advertisingInvestment: 1e12,
      });
      fullProgressProduct.createProduct(1, empProd);
      expect(fullProgressProduct.developmentProgress).toBe(100);
      for (const factor of Object.values(fullProgressProduct.creationJobFactors)) {
        expect(Number.isFinite(factor)).toBe(true);
        expect(factor).toBeGreaterThanOrEqual(0);
      }

      fullProgressProduct.finishProduct(div);
      for (const stat of Object.values(fullProgressProduct.stats)) {
        expect(Number.isFinite(stat)).toBe(true);
        expect(stat).toBeGreaterThanOrEqual(0);
      }
      // Engineer-only product has 0 non-engineer aesthetics contribution and must stay 0 (never NaN via 0 * Infinity)
      expect(fullProgressProduct.stats.aesthetics).toBe(0);
      expect(Number.isFinite(fullProgressProduct.rating)).toBe(true);
      expect(fullProgressProduct.rating).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(fullProgressProduct.markup)).toBe(true);
      expect(fullProgressProduct.markup).toBeGreaterThan(0);
      expect(Number.isFinite(fullProgressProduct.demand)).toBe(true);
      expect(fullProgressProduct.demand).toBeGreaterThanOrEqual(0);
      expect(fullProgressProduct.demand).toBeLessThanOrEqual(100);

      // Case 2: 1% remaining development (progress === 1)
      const onePercentProduct = new Product({
        name: "OnePercentProd",
        createCity: CityName.Sector12,
        designInvestment: 1e12,
        advertisingInvestment: 1e12,
      });
      onePercentProduct.developmentProgress = 99;
      onePercentProduct.createProduct(1, empProd);
      expect(onePercentProduct.developmentProgress).toBe(100);
      for (const factor of Object.values(onePercentProduct.creationJobFactors)) {
        expect(Number.isFinite(factor)).toBe(true);
        expect(factor).toBeGreaterThanOrEqual(0);
      }

      onePercentProduct.finishProduct(div);
      for (const stat of Object.values(onePercentProduct.stats)) {
        expect(Number.isFinite(stat)).toBe(true);
        expect(stat).toBeGreaterThanOrEqual(0);
      }
      expect(onePercentProduct.stats.aesthetics).toBe(0);
      expect(Number.isFinite(onePercentProduct.rating)).toBe(true);
      expect(onePercentProduct.rating).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(onePercentProduct.demand)).toBe(true);
      expect(onePercentProduct.demand).toBeGreaterThanOrEqual(0);
    });

    test("createProduct with all jobs at 1e308 and finishProduct with pre-corrupted Infinity factors/popularity stay finite", () => {
      const corp = new Corporation({ name: "AllJobsOverflowCorp", seedFunded: true });
      const div = new Division({ name: "TobaccoDiv", corp, industry: IndustryType.Tobacco });
      div.awareness = Number.POSITIVE_INFINITY;
      div.popularity = Number.POSITIVE_INFINITY;

      const prod = new Product({
        name: "AllMaxProd",
        createCity: CityName.Sector12,
        designInvestment: 1e15,
        advertisingInvestment: 1e15,
      });
      prod.createProduct(1, {
        [CorpEmployeeJob.Operations]: 1e308,
        [CorpEmployeeJob.Engineer]: 1e308,
        [CorpEmployeeJob.Business]: 1e308,
        [CorpEmployeeJob.Management]: 1e308,
        [CorpEmployeeJob.RandD]: 1e308,
        total: Number.MAX_VALUE,
      });
      expect(prod.developmentProgress).toBe(100);
      for (const factor of Object.values(prod.creationJobFactors)) {
        expect(Number.isFinite(factor)).toBe(true);
        expect(factor).toBeGreaterThanOrEqual(0);
      }

      // Also simulate pre-existing corrupt Infinity creationJobFactors before finishProduct
      prod.creationJobFactors[CorpEmployeeJob.Engineer] = Number.POSITIVE_INFINITY;
      prod.creationJobFactors.total = Number.POSITIVE_INFINITY;
      prod.finishProduct(div);

      for (const stat of Object.values(prod.stats)) {
        expect(Number.isFinite(stat)).toBe(true);
        expect(stat).toBeGreaterThanOrEqual(0);
      }
      expect(Number.isFinite(prod.rating)).toBe(true);
      expect(prod.rating).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(prod.demand)).toBe(true);
      expect(prod.demand).toBeGreaterThanOrEqual(0);
      expect(prod.demand).toBeLessThanOrEqual(100);
    });

    test("normal finite product creation preserves exact positive stats, rating, and demand", () => {
      const corp = new Corporation({ name: "NormalProdCorp", seedFunded: true });
      const div = new Division({ name: "TobaccoDiv", corp, industry: IndustryType.Tobacco });
      div.researchPoints = 1e5;
      div.awareness = 200;
      div.popularity = 100;

      const empProd = {
        [CorpEmployeeJob.Operations]: 100,
        [CorpEmployeeJob.Engineer]: 200,
        [CorpEmployeeJob.Business]: 50,
        [CorpEmployeeJob.Management]: 100,
        [CorpEmployeeJob.RandD]: 50,
        total: 500,
      };
      const prod = new Product({
        name: "NormalProd",
        createCity: CityName.Sector12,
        designInvestment: 1e9,
        advertisingInvestment: 1e9,
      });
      while (prod.developmentProgress < 100) {
        prod.createProduct(1, empProd);
      }
      prod.finishProduct(div);

      const designMult = 1 + Math.pow(1e9, 0.1) / 100;
      const balanceMult = 1.2 * (200 / 500) + 0.9 * (100 / 500) + 1.3 * (50 / 500) + 1.5 * (100 / 500) + 50 / 500;
      const sciMult = 1 + Math.pow(1e5, div.researchFactor) / 800;
      const totalMult = balanceMult * designMult * sciMult;

      expect(prod.stats.quality).toBeCloseTo(
        totalMult * (0.1 * 200 + 0.05 * 100 + 0.05 * 50 + 0.02 * 100 + 0.02 * 50),
        8,
      );
      expect(prod.stats.aesthetics).toBeCloseTo(totalMult * (0.08 * 100 + 0.05 * 50 + 0.02 * 100 + 0.1 * 50), 8);
      expect(prod.rating).toBeGreaterThan(0);
      expect(prod.demand).toBeCloseTo(Math.min(100, designMult * 50), 8);
    });
  });

  describe("P1-2 — calculateMaxNewShares(), issueNewSharesFailureReason(), and issueNewShares() overflow guards", () => {
    test("calculateMaxNewShares stays finite, divisible by 10M, and leaves totalShares + max finite (0 at MAX_VALUE / Infinity)", () => {
      const corpNearMax = createHighSharesPublicCorp(1.6e308);
      const maxAt16e308 = corpNearMax.calculateMaxNewShares();
      expect(Number.isFinite(maxAt16e308)).toBe(true);
      expect(Number.isInteger(maxAt16e308)).toBe(true);
      expect(maxAt16e308).toBeGreaterThan(0);
      expect(maxAt16e308 % 10e6).toBe(0);
      expect(Number.isFinite(corpNearMax.totalShares + maxAt16e308)).toBe(true);
      expect(Number.isFinite(corpNearMax.issuedShares + maxAt16e308)).toBe(true);
      expect(Number.isFinite(corpNearMax.investorShares + maxAt16e308)).toBe(true);

      const corpAtMax = createHighSharesPublicCorp(Number.MAX_VALUE);
      expect(corpAtMax.calculateMaxNewShares()).toBe(0);
      expect(issueNewSharesFailureReason(corpAtMax, 10e6)).not.toBe("");
      expect(() => issueNewShares(corpAtMax, 10e6)).toThrow();
      expect(corpAtMax.totalShares).toBe(Number.MAX_VALUE);

      // Corrupt non-finite totalShares must return 0 (never NaN) and reject issuance
      corpAtMax.totalShares = Number.POSITIVE_INFINITY;
      expect(corpAtMax.calculateMaxNewShares()).toBe(0);
      expect(issueNewSharesFailureReason(corpAtMax, 10e6)).not.toBe("");

      corpAtMax.totalShares = Number.NaN;
      expect(corpAtMax.calculateMaxNewShares()).toBe(0);
      expect(issueNewSharesFailureReason(corpAtMax, 10e6)).not.toBe("");

      // Independent issuedShares ceiling at MAX_VALUE also returns 0 and blocks issuance
      const corpIssuedAtMax = createHighSharesPublicCorp(1.6e308);
      corpIssuedAtMax.issuedShares = Number.MAX_VALUE;
      expect(corpIssuedAtMax.calculateMaxNewShares()).toBe(0);
      expect(issueNewSharesFailureReason(corpIssuedAtMax, 10e6)).not.toBe("");
    });

    test("overflowing issueNewShares(corp, 3.2e307) and aligned 10M multiple at totalShares=1.6e308 are rejected without corrupting share APIs", () => {
      const corp = createHighSharesPublicCorp(1.6e308);
      const initialTotalShares = corp.totalShares;
      const initialIssuedShares = corp.issuedShares;
      const initialInvestorShares = corp.investorShares;
      const initialFunds = corp.funds;

      // Exact requested literal 3.2e307
      expect(issueNewSharesFailureReason(corp, 3.2e307)).not.toBe("");
      expect(() => issueNewShares(corp, 3.2e307)).toThrow();

      // Exact 10M-aligned value near 3.2e307 whose sum with 1.6e308 overflows to Infinity
      const alignedOverflow = alignedMultipleOf10M(3.2e307);
      expect(alignedOverflow % 10e6).toBe(0);
      expect(Number.isFinite(corp.totalShares + alignedOverflow)).toBe(false);
      expect(issueNewSharesFailureReason(corp, alignedOverflow)).not.toBe("");
      expect(() => issueNewShares(corp, alignedOverflow)).toThrow();

      // State remains completely intact & strictly finite
      expect(corp.totalShares).toBe(initialTotalShares);
      expect(corp.issuedShares).toBe(initialIssuedShares);
      expect(corp.investorShares).toBe(initialInvestorShares);
      expect(corp.funds).toBe(initialFunds);
      expect(corp.issueNewSharesCooldown).toBe(0);

      // Share APIs remain functional and finite (not bricked to 0 by totalShares === Infinity)
      const targetPrice = corp.getTargetSharePrice();
      expect(Number.isFinite(targetPrice)).toBe(true);
      expect(targetPrice).toBeGreaterThan(0);

      const [saleProfit, salePrice] = corp.calculateShareSale(1e6);
      expect(Number.isFinite(saleProfit)).toBe(true);
      expect(saleProfit).toBeGreaterThan(0);
      expect(Number.isFinite(salePrice)).toBe(true);
      expect(salePrice).toBeGreaterThan(0);

      const [buybackCost, buybackPrice] = corp.calculateShareBuyback(1e6);
      expect(Number.isFinite(buybackCost)).toBe(true);
      expect(buybackCost).toBeGreaterThan(0);
      expect(Number.isFinite(buybackPrice)).toBe(true);
      expect(buybackPrice).toBeGreaterThan(0);
    });

    test("issuing a valid finite amount near the cap keeps shares, funds, and cooldown strictly finite across process()", () => {
      const corp = createHighSharesPublicCorp(1.6e308);
      corp.funds = Number.MAX_VALUE * 0.9;
      corp.sharePrice = 1e10;

      const validAmount = corp.calculateMaxNewShares();
      expect(validAmount).toBeGreaterThan(0);
      expect(issueNewSharesFailureReason(corp, validAmount)).toBe("");

      const [profit, issuedAmount, privateShares] = issueNewShares(corp, validAmount);
      expect(Number.isFinite(profit)).toBe(true);
      expect(profit).toBeGreaterThanOrEqual(0);
      expect(issuedAmount).toBe(validAmount);
      expect(Number.isFinite(privateShares)).toBe(true);
      expect(privateShares).toBeGreaterThanOrEqual(0);
      expect(privateShares).toBeLessThanOrEqual(validAmount);

      expect(Number.isFinite(corp.totalShares)).toBe(true);
      expect(Number.isFinite(corp.issuedShares)).toBe(true);
      expect(Number.isFinite(corp.investorShares)).toBe(true);
      expect(Number.isFinite(corp.funds)).toBe(true);
      expect(Number.isFinite(corp.sharePrice)).toBe(true);
      expect(Number.isFinite(corp.issueNewSharesCooldown)).toBe(true);
      expect(corp.issueNewSharesCooldown).toBeGreaterThan(0);

      // Next Corporation.process() tick must NOT reset cooldown to 0
      corp.storeCycles(corpConstants.gameCyclesPerCorpStateCycle);
      corp.process();
      expect(Number.isFinite(corp.issueNewSharesCooldown)).toBe(true);
      expect(corp.issueNewSharesCooldown).toBeGreaterThan(0);

      // Share APIs remain finite after issuing near the cap
      expect(Number.isFinite(corp.getTargetSharePrice())).toBe(true);
      const [saleProfit] = corp.calculateShareSale(1e6);
      const [buybackCost] = corp.calculateShareBuyback(1e6);
      expect(Number.isFinite(saleProfit)).toBe(true);
      expect(Number.isFinite(buybackCost)).toBe(true);
    });
  });
});
