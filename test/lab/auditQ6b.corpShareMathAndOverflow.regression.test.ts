import { jest } from "@jest/globals";
import { CityName, IndustryType } from "@enums";
import { Player } from "@player";
import { buyBackShares, goPublic, issueNewShares, sellShares } from "../../src/Corporation/Actions";
import { Corporation } from "../../src/Corporation/Corporation";
import * as corpConstants from "../../src/Corporation/data/Constants";
import { resetIndustryResearchTrees } from "../../src/Corporation/data/IndustryData";
import { Division } from "../../src/Corporation/Division";
import { Product } from "../../src/Corporation/Product";
import { Replacer, Reviver } from "../../src/utils/GenericReviver";
import { fixDoImportIssue, getNS, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

interface SerializedEnvelope {
  ctor: string;
  data: Record<string, unknown>;
}

function serializeWithOverrides(target: object, overrides: Record<string, unknown>): string {
  const base = JSON.parse(JSON.stringify(target, Replacer)) as SerializedEnvelope;
  return JSON.stringify({
    ctor: base.ctor,
    data: {
      ...base.data,
      ...overrides,
    },
  });
}

function makePublicCorp(options?: {
  totalShares?: number;
  numShares?: number;
  issuedShares?: number;
  investorShares?: number;
  sharePrice?: number;
  valuation?: number;
  shareSalesUntilPriceUpdate?: number;
}): Corporation {
  const corp = new Corporation({ name: "Q6BCorp" });
  corp.public = true;
  corp.totalShares = options?.totalShares ?? 1e9;
  corp.numShares = options?.numShares ?? 5e8;
  corp.issuedShares = options?.issuedShares ?? 5e8;
  corp.investorShares = options?.investorShares ?? 0;
  corp.sharePrice = options?.sharePrice ?? 100;
  corp.valuation = options?.valuation ?? 1e11;
  corp.shareSalesUntilPriceUpdate = options?.shareSalesUntilPriceUpdate ?? corpConstants.sharesPerPriceUpdate;
  corp.shareSaleCooldown = 0;
  corp.issueNewSharesCooldown = 0;
  return corp;
}

describe("Audit Wave Q6-B — Corporation Share Math, goPublic Validation, Reviver totalShares & Valuation Overflow", () => {
  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    setupBasicTestingEnvironment();
    resetIndustryResearchTrees();
    Player.sourceFiles.set(3, 3);
    Player.money = 1e12;
  });

  afterEach(() => {
    resetIndustryResearchTrees();
    jest.restoreAllMocks();
  });

  describe("Q6-4: Corporation.calculateShareSale, calculateShareBuyback & Actions.goPublic", () => {
    test("selling or buying back 1 share when shareSalesUntilPriceUpdate === 1 pays/bills 1 share (not 1,000,000x)", () => {
      const corp = makePublicCorp({
        sharePrice: 100,
        valuation: 5e10, // targetPrice < 100 so price drops on sale
        shareSalesUntilPriceUpdate: 1,
      });

      const [saleProfit, saleNewPrice, saleNextThreshold] = corp.calculateShareSale(1);
      expect(saleProfit).toBeCloseTo(100, 6);
      expect(saleNewPrice).toBeCloseTo(99.5, 6);
      expect(saleNextThreshold).toBe(corpConstants.sharesPerPriceUpdate);

      const [buyCost, buyNewPrice, buyNextThreshold] = corp.calculateShareBuyback(1);
      expect(buyCost).toBeCloseTo(110, 6);
      expect(buyNewPrice).toBeCloseTo(99.5, 6);
      expect(buyNextThreshold).toBe(corpConstants.sharesPerPriceUpdate);

      // End-to-end Actions.sellShares & Actions.buyBackShares
      const moneyBeforeSell = Player.money;
      const realizedProfit = sellShares(corp, 1);
      expect(realizedProfit).toBeCloseTo(100, 6);
      expect(Player.money - moneyBeforeSell).toBeCloseTo(100, 6);
      expect(corp.shareSalesUntilPriceUpdate).toBe(corpConstants.sharesPerPriceUpdate);

      corp.shareSalesUntilPriceUpdate = 1;
      corp.sharePrice = 100;
      const moneyBeforeBuy = Player.money;
      expect(buyBackShares(corp, 1)).toBe(true);
      expect(moneyBeforeBuy - Player.money).toBeCloseTo(110, 6);
      expect(corp.shareSalesUntilPriceUpdate).toBe(corpConstants.sharesPerPriceUpdate);
    });

    test("crossing shareSalesUntilPriceUpdate boundary charges exact partial step then remainder, matching split sales", () => {
      const combined = makePublicCorp({
        sharePrice: 100,
        valuation: 5e10,
        shareSalesUntilPriceUpdate: 500_000,
      });
      const split = makePublicCorp({
        sharePrice: 100,
        valuation: 5e10,
        shareSalesUntilPriceUpdate: 500_000,
      });

      const [combinedProfit, combinedPrice, combinedThreshold] = combined.calculateShareSale(600_000);
      // 500,000 at $100 = $50,000,000; price updates to $99.5; 100,000 at $99.5 = $9,950,000 => $59,950,000
      expect(combinedProfit).toBeCloseTo(50_000_000 + 9_950_000, 4);
      expect(combinedPrice).toBeCloseTo(99.5, 6);
      expect(combinedThreshold).toBe(900_000);

      // Path-independence: sell(500k) then sell(100k) must match sell(600k)
      const firstProfit = sellShares(split, 500_000);
      split.shareSaleCooldown = 0;
      const secondProfit = sellShares(split, 100_000);
      expect(firstProfit + secondProfit).toBeCloseTo(combinedProfit, 4);
      expect(split.sharePrice).toBeCloseTo(combinedPrice, 6);
      expect(split.shareSalesUntilPriceUpdate).toBe(combinedThreshold);

      // Multi-boundary sale across 3 steps (500k + 1M + 250k = 1.75M)
      const multiA = makePublicCorp({
        sharePrice: 100,
        valuation: 5e10,
        shareSalesUntilPriceUpdate: 500_000,
      });
      const multiB = makePublicCorp({
        sharePrice: 100,
        valuation: 5e10,
        shareSalesUntilPriceUpdate: 500_000,
      });
      const [multiProfit, multiPrice, multiThreshold] = multiA.calculateShareSale(1_750_000);
      const p1 = sellShares(multiB, 500_000);
      multiB.shareSaleCooldown = 0;
      const p2 = sellShares(multiB, 1_000_000);
      multiB.shareSaleCooldown = 0;
      const p3 = sellShares(multiB, 250_000);
      expect(multiProfit).toBeCloseTo(p1 + p2 + p3, 2);
      expect(multiPrice).toBeCloseTo(multiB.sharePrice, 6);
      expect(multiThreshold).toBe(750_000);
      expect(multiB.shareSalesUntilPriceUpdate).toBe(750_000);
    });

    test("buybacks decrement shareSalesUntilPriceUpdate within (0, sharesPerPriceUpdate] instead of inflating it unboundedly", () => {
      const corp = makePublicCorp({
        sharePrice: 100,
        valuation: 2e11, // targetPrice > 100 so price rises on buyback update
        shareSalesUntilPriceUpdate: corpConstants.sharesPerPriceUpdate,
      });

      const [cost1, price1, thresh1] = corp.calculateShareBuyback(500_000);
      expect(cost1).toBeCloseTo(1.1 * 500_000 * 100, 4);
      expect(price1).toBe(100);
      expect(thresh1).toBe(500_000);
      expect(thresh1).toBeGreaterThan(0);
      expect(thresh1).toBeLessThanOrEqual(corpConstants.sharesPerPriceUpdate);

      // Apply repeated buybacks and confirm threshold stays bounded and triggers price update on crossing
      expect(buyBackShares(corp, 500_000)).toBe(true);
      expect(corp.shareSalesUntilPriceUpdate).toBe(500_000);
      expect(buyBackShares(corp, 600_000)).toBe(true);
      expect(corp.shareSalesUntilPriceUpdate).toBe(900_000);
      expect(corp.sharePrice).toBeCloseTo(100.5, 6);

      // Buyback path-independence: buy(500k) + buy(600k) === buy(1.1M)
      const singleBuy = makePublicCorp({
        sharePrice: 100,
        valuation: 2e11,
        shareSalesUntilPriceUpdate: corpConstants.sharesPerPriceUpdate,
      });
      const [singleCost, singlePrice, singleThresh] = singleBuy.calculateShareBuyback(1_100_000);
      expect(singleCost).toBeCloseTo(1.1 * (1_000_000 * 100 + 100_000 * 100.5), 2);
      expect(singlePrice).toBeCloseTo(100.5, 6);
      expect(singleThresh).toBe(900_000);
    });

    test("calculateShareSale & calculateShareBuyback sanitize huge/non-finite inputs and saturate overflow without NaN or Infinity", () => {
      const corp = makePublicCorp({
        sharePrice: Number.MAX_VALUE / 2,
        valuation: Number.MAX_VALUE,
        shareSalesUntilPriceUpdate: 5_000_000, // corrupted > sharesPerPriceUpdate
      });

      const [zeroProfit, zeroPrice, zeroThresh] = corp.calculateShareSale(0);
      expect(zeroProfit).toBe(0);
      expect(zeroPrice).toBe(Number.MAX_VALUE / 2);
      expect(zeroThresh).toBe(corpConstants.sharesPerPriceUpdate);

      const [zeroBuyCost, zeroBuyPrice, zeroBuyThresh] = corp.calculateShareBuyback(0);
      expect(Object.is(zeroBuyCost, 0)).toBe(true);
      expect(zeroBuyPrice).toBe(Number.MAX_VALUE / 2);
      expect(zeroBuyThresh).toBe(corpConstants.sharesPerPriceUpdate);

      const [negBuyCost] = corp.calculateShareBuyback(-500);
      expect(Object.is(negBuyCost, 0)).toBe(true);

      const [overflowSaleProfit, overflowSalePrice, overflowSaleThresh] = corp.calculateShareSale(1_500_000);
      expect(Number.isFinite(overflowSaleProfit)).toBe(true);
      expect(overflowSaleProfit).toBe(Number.MAX_VALUE);
      expect(Number.isFinite(overflowSalePrice)).toBe(true);
      expect(overflowSaleThresh).toBe(500_000);

      const [overflowBuyCost, overflowBuyPrice, overflowBuyThresh] = corp.calculateShareBuyback(1_500_000);
      expect(Number.isFinite(overflowBuyCost)).toBe(true);
      expect(overflowBuyCost).toBe(Number.MAX_VALUE);
      expect(Number.isFinite(overflowBuyPrice)).toBe(true);
      expect(overflowBuyThresh).toBe(500_000);

      // Share price floor at $0.01 on downward price updates for positive sharePrice
      const floorCorp = makePublicCorp({
        sharePrice: 0.01,
        valuation: 0,
        shareSalesUntilPriceUpdate: 1_000_000,
      });
      const [floorProfit, floorPrice, floorThresh] = floorCorp.calculateShareSale(1_500_000);
      expect(floorProfit).toBeCloseTo(15_000, 6);
      expect(floorPrice).toBe(0.01);
      expect(floorThresh).toBe(500_000);

      // Step-count guard (> 10e6 steps) rejects safely without hanging
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      expect(floorCorp.calculateShareSale(1e14)).toStrictEqual([0, 0, 0]);
      expect(errSpy).toHaveBeenCalled();
    });

    test("Actions.goPublic and ns.corporation.goPublic reject fractional shares and repeat IPOs while allowing 0 and positive integers", () => {
      const corp = new Corporation({ name: "IpoCorp" });
      corp.valuation = 1e11;

      expect(() => goPublic(corp, 0.5)).toThrow();
      expect(() => goPublic(corp, 100.25)).toThrow();
      expect(() => goPublic(corp, -1)).toThrow();
      expect(() => goPublic(corp, Number.NaN)).toThrow();
      expect(() => goPublic(corp, Number.POSITIVE_INFINITY)).toThrow();
      expect(corp.public).toBe(false);
      expect(corp.issuedShares).toBe(0);
      expect(corp.numShares).toBe(corpConstants.initialShares);

      // Valid integer 0 IPO must succeed
      goPublic(corp, 0);
      expect(corp.public).toBe(true);
      expect(corp.issuedShares).toBe(0);
      expect(corp.numShares).toBe(corpConstants.initialShares);

      // Repeat Actions.goPublic on already-public corporation must throw and not mutate shares
      const sharesBeforeRepeat = corp.numShares;
      const issuedBeforeRepeat = corp.issuedShares;
      expect(() => goPublic(corp, 100)).toThrow();
      expect(corp.numShares).toBe(sharesBeforeRepeat);
      expect(corp.issuedShares).toBe(issuedBeforeRepeat);

      // Also verify ns.corporation.goPublic rejects fractional shares
      const ns = getNS();
      expect(ns.corporation.createCorporation("NsIpoCorp", true)).toBe(true);
      expect(() => ns.corporation.goPublic(0.5)).toThrow();
      expect(Player.corporation?.public).toBe(false);
      expect(ns.corporation.goPublic(0)).toBe(true);
      expect(Player.corporation?.public).toBe(true);
    });
  });

  describe("Q6-5: Corporation.jsonReviver totalShares === 0 & updateTotalAssets/determineValuation/getTargetSharePrice Overflow", () => {
    test("Corporation.jsonReviver heals totalShares <= 0 to max(initialShares, finite share sum) and prevents NaN on goPublic/issueNewShares", () => {
      const base = new Corporation({ name: "ReviveShareCorp" });

      // Case 1: totalShares: 0 with zero sub-shares -> healed to initialShares
      const revivedZero = JSON.parse(
        serializeWithOverrides(base, {
          totalShares: 0,
          numShares: 0,
          investorShares: 0,
          issuedShares: 0,
        }),
        Reviver,
      ) as Corporation;
      expect(revivedZero.totalShares).toBe(corpConstants.initialShares);
      expect(Number.isFinite(revivedZero.numShares / revivedZero.totalShares)).toBe(true);

      // Case 2: totalShares: 0 with sub-shares exceeding initialShares -> healed to exact sum
      const revivedSum = JSON.parse(
        serializeWithOverrides(base, {
          totalShares: 0,
          numShares: 1.5e9,
          investorShares: 2e8,
          issuedShares: 3e8,
        }),
        Reviver,
      ) as Corporation;
      expect(revivedSum.totalShares).toBe(2e9);

      // Case 3: totalShares: 0 with huge sub-shares -> saturates to finite MAX_VALUE
      const revivedHuge = JSON.parse(
        serializeWithOverrides(base, {
          totalShares: 0,
          numShares: Number.MAX_VALUE,
          investorShares: Number.MAX_VALUE,
          issuedShares: Number.MAX_VALUE,
        }),
        Reviver,
      ) as Corporation;
      expect(Number.isFinite(revivedHuge.totalShares)).toBe(true);
      expect(revivedHuge.totalShares).toBe(Number.MAX_VALUE);

      // Case 4: public corp revived with totalShares: 0 must NOT produce NaN in issueNewShares
      const revivedPublic = JSON.parse(
        serializeWithOverrides(base, {
          public: true,
          valuation: 1e12,
          sharePrice: 1000,
          totalShares: 0,
          numShares: 8e8,
          investorShares: 1e8,
          issuedShares: 1e8,
          issueNewSharesCooldown: 0,
        }),
        Reviver,
      ) as Corporation;
      expect(revivedPublic.totalShares).toBe(corpConstants.initialShares);
      const [issueProfit, issuedAmt, privateShares] = issueNewShares(revivedPublic, 1e8);
      expect(Number.isFinite(issueProfit)).toBe(true);
      expect(issuedAmt).toBe(1e8);
      expect(Number.isFinite(privateShares)).toBe(true);
      expect(Number.isFinite(revivedPublic.issuedShares)).toBe(true);
      expect(Number.isFinite(revivedPublic.investorShares)).toBe(true);
      expect(revivedPublic.totalShares).toBe(
        revivedPublic.numShares + revivedPublic.investorShares + revivedPublic.issuedShares,
      );

      // Case 5: shareSalesUntilPriceUpdate <= 0 or > sharesPerPriceUpdate is healed on revive
      const revivedInflatedThreshold = JSON.parse(
        serializeWithOverrides(base, { shareSalesUntilPriceUpdate: 5_000_000 }),
        Reviver,
      ) as Corporation;
      expect(revivedInflatedThreshold.shareSalesUntilPriceUpdate).toBe(corpConstants.sharesPerPriceUpdate);

      const revivedZeroThreshold = JSON.parse(
        serializeWithOverrides(base, { shareSalesUntilPriceUpdate: 0 }),
        Reviver,
      ) as Corporation;
      expect(revivedZeroThreshold.shareSalesUntilPriceUpdate).toBe(corpConstants.sharesPerPriceUpdate);
    });

    test("updateTotalAssets saturates huge funds/materials/products to finite values and ignores NaN/non-positive non-finite products", () => {
      const corp = new Corporation({ name: "HugeAssetsCorp" });
      corp.funds = Number.MAX_VALUE;
      const div = new Division({ name: "TobaccoDiv", industry: IndustryType.Tobacco, corp });
      corp.divisions.set(div.name, div);

      const warehouse = div.warehouses[CityName.Sector12];
      if (!warehouse) {
        throw new Error("Expected Sector-12 warehouse");
      }
      warehouse.materials.Plants.stored = 1e200;
      warehouse.materials.Plants.averagePrice = 1e200; // product overflows to +Infinity
      warehouse.materials.Water.stored = 0;
      warehouse.materials.Water.averagePrice = Number.POSITIVE_INFINITY; // 0 * Infinity = NaN

      const product = new Product({
        name: "MegaSmoke",
        createCity: CityName.Sector12,
        designInvestment: 1e9,
        advertisingInvestment: 1e9,
      });
      product.cityData[CityName.Sector12].stored = 1e200;
      product.cityData[CityName.Sector12].productionCost = 1e200; // product overflows to +Infinity
      div.products.set(product.name, product);

      corp.updateTotalAssets();
      expect(Number.isFinite(corp.totalAssets)).toBe(true);
      expect(corp.totalAssets).toBe(Number.MAX_VALUE);

      // Second update keeps previousTotalAssets finite too so assetDelta never becomes Infinity - Infinity = NaN
      corp.updateTotalAssets();
      expect(Number.isFinite(corp.previousTotalAssets)).toBe(true);
      expect(Number.isFinite(corp.totalAssets)).toBe(true);
      expect(Number.isFinite(corp.determineCycleValuation())).toBe(true);
    });

    test("determineValuation averages huge valuations without summing to Infinity", () => {
      const corp = new Corporation({ name: "HugeValuationCorp" });
      corp.valuationsList = [Number.MAX_VALUE / 2, Number.MAX_VALUE / 2];
      corp.cycleValuation = Number.MAX_VALUE / 2;

      corp.determineValuation();
      expect(Number.isFinite(corp.valuation)).toBe(true);
      expect(corp.valuation).toBeGreaterThan(8e307);

      // Full window of MAX_VALUE entries must also stay finite
      corp.valuationsList = Array.from({ length: corpConstants.valuationLength }, () => Number.MAX_VALUE);
      corp.cycleValuation = Number.MAX_VALUE;
      corp.determineValuation();
      expect(Number.isFinite(corp.valuation)).toBe(true);
      expect(corp.valuation).toBeGreaterThan(1e308);
    });

    test("getTargetSharePrice divides valuation by totalShares before multiplying ceoConfidence so huge valuations do not crash sharePrice to $0.01", () => {
      const corp = makePublicCorp({
        totalShares: 1e9,
        numShares: 1e9,
        issuedShares: 0,
        valuation: 1.5e308, // 1.5e308 * 1.5 overflows MAX_VALUE if multiplied before dividing!
        sharePrice: 1e299,
      });

      const targetPrice = corp.getTargetSharePrice();
      expect(Number.isFinite(targetPrice)).toBe(true);
      expect(targetPrice).toBeCloseTo(2.25e299, -290);

      // updateSharePrice must move UP toward 2.25e299 instead of crashing toward $0.01
      jest.spyOn(Math, "random").mockReturnValue(0.5);
      corp.updateSharePrice();
      expect(corp.sharePrice).toBeGreaterThan(1e299);
      expect(Number.isFinite(corp.sharePrice)).toBe(true);

      // Even if valuation / totalShares itself overflows (totalShares < 1), saturate to MAX_VALUE instead of 0
      corp.totalShares = 0.5;
      corp.numShares = 0.5;
      corp.valuation = Number.MAX_VALUE;
      const saturatedTarget = corp.getTargetSharePrice();
      expect(Number.isFinite(saturatedTarget)).toBe(true);
      expect(saturatedTarget).toBe(Number.MAX_VALUE);
    });
  });
});
