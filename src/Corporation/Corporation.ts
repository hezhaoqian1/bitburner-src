import type { PromisePair } from "../Types/Promises";
import { Player } from "@player";
import type { CorpStateName, InvestmentOffer, Result } from "@nsdefs";
import { CorpUnlockName, CorpUpgradeName, LiteratureName } from "@enums";
import { CorporationState } from "./CorporationState";
import { CorpUnlocks } from "./data/CorporationUnlocks";
import { CorpUpgrades } from "./data/CorporationUpgrades";
import * as corpConstants from "./data/Constants";
import { FundsSource, LongTermFundsSources } from "./data/FundsSource";
import { Division } from "./Division";
import { OfficeSpace } from "./OfficeSpace";
import { Warehouse } from "./Warehouse";
import { calculateUpgradeCost } from "./helpers";

import { currentNodeMults } from "../BitNode/BitNodeMultipliers";
import { showLiterature } from "../Literature/LiteratureHelpers";

import { dialogBoxCreate } from "../ui/React/DialogBox";
import type { IReviverValue } from "../utils/JSONReviver";
import { makeSerializable } from "../utils/GenericReviver";
import { JSONMap, JSONSet } from "../Types/Jsonable";
import { formatMoney } from "../ui/formatNumber";
import { isPositiveInteger } from "../types";
import { createEnumKeyedRecord, getRecordValues } from "../Types/Record";
import { isObject } from "../utils/TypeAssertion";
import { isMember } from "../utils/EnumHelper";

const FORBIDDEN_CORP_REVIVER_KEYS = new Set(["__proto__", "constructor", "prototype", "jsonReplacer", "toJSON"]);
// Tracks Corporation instances revived from pre-v2.3 saves whose `divisions` field was an Array,
// so SaveDataMigrationUtils (ver < 31) still resets & refunds them even though `divisions` is sanitized to a JSONMap.
const legacyArrayDivisionsCorporations = new WeakSet<Corporation>();

export function hasLegacyArrayDivisions(corp: unknown): boolean {
  return corp instanceof Corporation && legacyArrayDivisionsCorporations.has(corp);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function clampFinite(value: number): number {
  if (Number.isFinite(value)) {
    return value;
  }
  if (Number.isNaN(value)) {
    return 0;
  }
  return value > 0 ? Number.MAX_VALUE : -Number.MAX_VALUE;
}

function addFiniteCap(a: number, b: number): number {
  const sum = a + b;
  if (Number.isFinite(sum)) {
    return sum;
  }
  if (Number.isNaN(sum)) {
    return Number.isFinite(a) ? a : Number.isFinite(b) ? b : 0;
  }
  return sum >= 0 ? Number.MAX_VALUE : -Number.MAX_VALUE;
}

function clampPositiveOverflow(value: number): number {
  if (Number.isFinite(value)) {
    return value;
  }
  return value > 0 ? Number.MAX_VALUE : 0;
}

function floorToMultipleOf10M(value: number): number {
  if (!Number.isFinite(value) || value < 10e6) {
    return 0;
  }
  const direct = value - (value % 10e6);
  if (direct % 10e6 === 0) {
    return direct;
  }
  // Above 2^53, ULP > 1 so `value - (value % 10e6)` can lose precision and fail `% 10e6 === 0`.
  // Decompose value = mantissa * 2^shift (exact power-of-2 scaling) and align mantissa to 10e6 = 2^7 * 5^7.
  let exponent = Math.floor(Math.log2(value));
  if (Math.pow(2, exponent) > value) {
    exponent -= 1;
  }
  const shift = exponent - 52;
  if (shift <= 0) {
    return 0;
  }
  const scale = Math.pow(2, shift);
  const mantissa = value / scale;
  const requiredFactor = shift >= 7 ? 78125 : 78125 * Math.pow(2, 7 - shift);
  const alignedMantissa = mantissa - (mantissa % requiredFactor);
  return alignedMantissa * scale;
}

function isAllowedUnlock(entry: unknown): entry is CorpUnlockName {
  return isMember("CorpUnlockName", entry) || entry === "VeChain";
}

function sanitizeCorpDivisions(raw: unknown): JSONMap<string, Division> {
  if (raw instanceof JSONMap) {
    let hasInvalid = false;
    for (const [key, div] of raw.entries()) {
      if (typeof key !== "string" || !(div instanceof Division)) {
        hasInvalid = true;
        break;
      }
    }
    if (!hasInvalid) {
      return raw as JSONMap<string, Division>;
    }
    const sanitized = new JSONMap<string, Division>();
    for (const [key, div] of raw.entries()) {
      if (typeof key === "string" && div instanceof Division) {
        sanitized.set(key, div);
      }
    }
    return sanitized;
  }
  if (raw instanceof Map) {
    const sanitized = new JSONMap<string, Division>();
    for (const [key, div] of raw.entries()) {
      if (typeof key === "string" && div instanceof Division) {
        sanitized.set(key, div);
      }
    }
    return sanitized;
  }
  return new JSONMap<string, Division>();
}

function sanitizeCorpUnlocks(raw: unknown): JSONSet<CorpUnlockName> {
  if (raw instanceof JSONSet) {
    let hasInvalid = false;
    for (const entry of raw) {
      if (!isAllowedUnlock(entry)) {
        hasInvalid = true;
        break;
      }
    }
    if (!hasInvalid) {
      return raw as JSONSet<CorpUnlockName>;
    }
    const sanitized = new JSONSet<CorpUnlockName>();
    for (const entry of raw) {
      if (isAllowedUnlock(entry)) {
        sanitized.add(entry);
      }
    }
    return sanitized;
  }
  if (raw instanceof Set) {
    const sanitized = new JSONSet<CorpUnlockName>();
    for (const entry of raw) {
      if (isAllowedUnlock(entry)) {
        sanitized.add(entry);
      }
    }
    return sanitized;
  }
  return new JSONSet<CorpUnlockName>();
}

function sanitizeCorpUpgrades(raw: unknown): Record<CorpUpgradeName, { level: number; value: number }> {
  const sanitized = createEnumKeyedRecord(CorpUpgradeName, () => ({ level: 0, value: 1 }));
  if (!isPlainObject(raw)) {
    return sanitized;
  }
  for (const upgradeName of Object.values(CorpUpgradeName)) {
    if (!Object.hasOwn(raw, upgradeName)) {
      continue;
    }
    const entry: unknown = raw[upgradeName];
    if (!isPlainObject(entry)) {
      continue;
    }
    const level =
      typeof entry.level === "number" && Number.isFinite(entry.level) && entry.level >= 0
        ? entry.level === 0
          ? 0
          : entry.level
        : 0;
    const value =
      typeof entry.value === "number" && Number.isFinite(entry.value)
        ? entry.value === 0
          ? 0
          : entry.value
        : 1 + level * CorpUpgrades[upgradeName].benefit;
    sanitized[upgradeName] = { level, value };
  }
  // Preserve legacy DreamSense entry so pre-v3.0 migration (ver < 44) can refund and delete it.
  if (Object.hasOwn(raw, "DreamSense")) {
    const dreamSense: unknown = raw.DreamSense;
    if (isPlainObject(dreamSense)) {
      const level =
        typeof dreamSense.level === "number" && Number.isFinite(dreamSense.level) && dreamSense.level >= 0
          ? dreamSense.level === 0
            ? 0
            : dreamSense.level
          : 0;
      const value =
        typeof dreamSense.value === "number" && Number.isFinite(dreamSense.value)
          ? dreamSense.value === 0
            ? 0
            : dreamSense.value
          : 1;
      (sanitized as Record<string, { level: number; value: number }>).DreamSense = { level, value };
    }
  }
  return sanitized;
}

function sanitizeValuationsList(raw: unknown): number[] {
  if (!Array.isArray(raw)) {
    return [0];
  }
  let allValid = raw.length > 0;
  for (let i = 0; i < raw.length; ++i) {
    const entry: unknown = raw[i];
    if (typeof entry !== "number" || !Number.isFinite(entry)) {
      allValid = false;
      break;
    }
  }
  if (allValid) {
    return raw as number[];
  }
  const sanitized = raw.filter((entry): entry is number => typeof entry === "number" && Number.isFinite(entry));
  return sanitized.length > 0 ? sanitized : [0];
}

export const CorporationPromise: PromisePair<CorpStateName> = { promise: null, resolve: null };

export function resetCorporationPromise(): void {
  CorporationPromise.promise = null;
  CorporationPromise.resolve = null;
}

interface ICorporationParams {
  name?: string;
  seedFunded?: boolean;
  shareSaleCooldown?: number;
}

export class Corporation {
  name = "The Corporation";

  /** Map keyed by division name */
  divisions = new JSONMap<string, Division>();
  maxDivisions = 20 * currentNodeMults.CorporationDivisions;

  //Financial stats
  funds = 150e9;
  revenue = 0;
  expenses = 0;
  fundingRound = 0;
  /** Publicly traded */
  public = false;
  /** Total existing shares */
  totalShares = corpConstants.initialShares;
  numShares = corpConstants.initialShares; // Total shares owned by player
  shareSalesUntilPriceUpdate = corpConstants.sharesPerPriceUpdate;
  shareSaleCooldown = 0; // Game cycles until player can sell shares again
  issueNewSharesCooldown = 0; // Game cycles until player can issue shares again
  dividendRate = 0;
  tributeModifier = 1 - currentNodeMults.CorporationSoftcap + 0.15;
  investorShares = 0;
  issuedShares = 0;
  sharePrice = 0;
  storedCycles = 0;

  unlocks = new JSONSet<CorpUnlockName>();
  upgrades = createEnumKeyedRecord(CorpUpgradeName, () => ({ level: 0, value: 1 }));

  previousTotalAssets = 150e9;
  totalAssets = 150e9;
  cycleValuation = 0;
  valuationsList = [0];
  valuation = 0;

  seedFunded: boolean;

  state = new CorporationState();

  // This is used for calculating cycle valuation.
  numberOfOfficesAndWarehouses = 0;

  constructor(params: ICorporationParams = {}) {
    this.name = params.name || "The Corporation";
    this.seedFunded = params.seedFunded ?? false;
    this.shareSaleCooldown = params.shareSaleCooldown ?? 0;
  }

  gainFunds(amt: number, source: FundsSource): void {
    if (!isFinite(amt)) {
      console.error("Trying to add invalid amount of funds. Please report to game developer.");
      return;
    }
    if (LongTermFundsSources.has(source)) {
      // This cycle's assets include the purchase price of a capital expenditure.
      // (It will likely depreciate in the following cycle.)
      // Or the value of some non-accounted item (equity, hashes) that was sold for a capital gain.
      // (It will remain as funds, with no effect on assetDelta.)
      this.totalAssets = addFiniteCap(this.totalAssets, Math.abs(amt));
    }
    this.funds = addFiniteCap(this.funds, amt);
  }

  loseFunds(amt: number, source: FundsSource): void {
    return this.gainFunds(-amt, source);
  }

  getNextState(): CorpStateName {
    return this.state.nextName;
  }

  storeCycles(numCycles: number): void {
    if (!Number.isFinite(this.storedCycles) || this.storedCycles < 0) {
      this.storedCycles = 0;
    }
    if (!Number.isFinite(numCycles) || numCycles <= 0) {
      return;
    }
    this.storedCycles = Math.min(Number.MAX_SAFE_INTEGER, this.storedCycles + numCycles);
  }

  process(): void {
    if (!Number.isFinite(this.storedCycles) || this.storedCycles < 0) {
      this.storedCycles = 0;
    }

    if (this.storedCycles >= corpConstants.gameCyclesPerCorpStateCycle) {
      const state = this.getNextState();
      const marketCycles = 1;
      const gameCycles = marketCycles * corpConstants.gameCyclesPerCorpStateCycle;
      this.storedCycles -= gameCycles;

      // Can't combine these loops, imports must be completely cleared before
      // we start processing exports of any division.
      for (const ind of this.divisions.values()) {
        ind.resetImports(state);
      }
      for (const ind of this.divisions.values()) {
        ind.process(marketCycles, this);
      }

      // Process cooldowns
      if (!Number.isFinite(this.shareSaleCooldown) || this.shareSaleCooldown <= 0) {
        this.shareSaleCooldown = 0;
      } else {
        this.shareSaleCooldown = Math.max(0, this.shareSaleCooldown - gameCycles);
      }
      if (!Number.isFinite(this.issueNewSharesCooldown) || this.issueNewSharesCooldown <= 0) {
        this.issueNewSharesCooldown = 0;
      } else {
        this.issueNewSharesCooldown = Math.max(0, this.issueNewSharesCooldown - gameCycles);
      }

      //At the start of a new cycle, calculate profits from previous cycle
      if (state === "START") {
        this.revenue = 0;
        this.expenses = 0;
        this.divisions.forEach((ind) => {
          if (!Number.isFinite(ind.lastCycleRevenue)) {
            return;
          }
          if (!Number.isFinite(ind.lastCycleExpenses)) {
            return;
          }
          this.revenue = addFiniteCap(this.revenue, ind.lastCycleRevenue);
          this.expenses = addFiniteCap(this.expenses, ind.lastCycleExpenses);
        });
        if (isNaN(this.funds) || this.funds === Infinity || this.funds === -Infinity) {
          dialogBoxCreate(
            "There was an error calculating your Corporations funds and they got reset to 0. " +
              "This is a bug. Please report to game developer.\n\n" +
              `(Your funds have been set to ${formatMoney(150e9)} for the inconvenience)`,
          );
          this.funds = 150e9;
        }
        const cycleRevenue = clampFinite(this.revenue * (marketCycles * corpConstants.secondsPerMarketCycle));
        const cycleExpenses = clampFinite(this.expenses * (marketCycles * corpConstants.secondsPerMarketCycle));
        const cycleProfit = clampFinite(cycleRevenue - cycleExpenses);
        this.gainFunds(cycleRevenue, "operating revenue");
        this.loseFunds(cycleExpenses, "operating expenses");
        if (this.dividendRate > 0 && cycleProfit > 0) {
          // Validate input again, just to be safe
          if (isNaN(this.dividendRate) || this.dividendRate < 0 || this.dividendRate > corpConstants.dividendMaxRate) {
            console.error(`Invalid Corporation dividend rate: ${this.dividendRate}`);
          } else {
            const totalDividends = clampFinite(this.dividendRate * cycleProfit);
            Player.gainMoney(this.getCycleDividends(), "corporation");
            this.loseFunds(totalDividends, "dividends");
          }
        }
        this.updateTotalAssets();
        this.cycleValuation = this.determineCycleValuation();
        this.determineValuation();
        this.updateSharePrice();
      }

      this.state.incrementState();

      // Handle "nextUpdate" resolver after this update
      if (CorporationPromise.resolve) {
        CorporationPromise.resolve(state);
        CorporationPromise.resolve = null;
        CorporationPromise.promise = null;
      }
    }
  }

  getCycleDividends(): number {
    if (!Number.isFinite(this.totalShares) || this.totalShares <= 0) {
      return 0;
    }
    const profit = clampFinite(this.revenue - this.expenses);
    const cycleProfit = clampFinite(profit * corpConstants.secondsPerMarketCycle);
    const totalDividends = clampFinite(this.dividendRate * cycleProfit);
    const dividendsPerShare = totalDividends / this.totalShares;
    const dividends = this.numShares * dividendsPerShare;
    if (!Number.isFinite(dividends) || dividends <= 0) {
      return 0;
    }
    const result = Math.pow(dividends, 1 - this.tributeModifier);
    return Number.isFinite(result) ? result : 0;
  }

  determineCycleValuation(): number {
    let val,
      assetDelta = (this.totalAssets - this.previousTotalAssets) / corpConstants.secondsPerMarketCycle;
    // Handle pre-totalAssets saves or non-finite asset deltas
    if (!Number.isFinite(assetDelta)) {
      assetDelta = this.revenue - this.expenses;
      if (!Number.isFinite(assetDelta)) {
        assetDelta = 0;
      }
    }
    if (this.public) {
      // Account for dividends
      if (this.dividendRate > 0) {
        assetDelta *= 1 - this.dividendRate;
      }

      val = this.funds + assetDelta * 85e3;
      // Math.pow(1.1, 1 / 12) = 1.0079741404289038
      val *= Math.pow(1.0079741404289038, this.numberOfOfficesAndWarehouses);
      val = Math.max(val, 0);
    } else {
      val = 10e9 + this.funds / 3;
      if (assetDelta > 0) {
        val += assetDelta * 315e3;
      }
      // Math.pow(1.1, 1 / 12) = 1.0079741404289038
      val *= Math.pow(1.0079741404289038, this.numberOfOfficesAndWarehouses);
      if (Number.isFinite(val)) {
        val -= val % 1e6; //Round down to nearest million
      }
    }
    if (val === Infinity) {
      val = Number.MAX_VALUE;
    } else if (!Number.isFinite(val) || val < 10e9) {
      val = 10e9; // Base valuation
    }
    const result = val * currentNodeMults.CorporationValuation;
    if (Number.isFinite(result)) {
      return result;
    }
    if (result === Infinity) {
      return Number.MAX_VALUE;
    }
    const fallback = 10e9 * currentNodeMults.CorporationValuation;
    return Number.isFinite(fallback) ? fallback : 10e9;
  }

  determineValuation(): void {
    this.valuationsList.push(clampFinite(this.cycleValuation)); //Add current valuation to the list
    if (this.valuationsList.length > corpConstants.valuationLength) this.valuationsList.shift();
    const len = this.valuationsList.length;
    this.valuation = this.valuationsList.reduce((acc, v) => addFiniteCap(acc, clampFinite(v) / len), 0);
  }

  updateTotalAssets(): void {
    let assets = clampFinite(this.funds);
    this.divisions.forEach((ind) => {
      assets = addFiniteCap(assets, clampFinite(ind.calculateRecoupableValue()));
      for (const warehouse of getRecordValues(ind.warehouses)) {
        for (const mat of getRecordValues(warehouse.materials)) {
          assets = addFiniteCap(assets, clampPositiveOverflow(mat.stored * mat.averagePrice));
        }
        for (const prod of ind.products.values()) {
          const cityData = prod.cityData[warehouse.city];
          assets = addFiniteCap(assets, clampPositiveOverflow(cityData.stored * cityData.productionCost));
        }
      }
    });
    this.previousTotalAssets = clampFinite(this.totalAssets);
    this.totalAssets = assets;
  }

  getTargetSharePrice(ceoOwnership: number | null = null): number {
    // Share price is proportional to total corporation valuation.
    // When the CEO owns 0% of the company, market cap is 0.5x valuation.
    // When the CEO owns 25% of the company, market cap is 1.0x valuation.
    // When the CEO owns 100% of shares, market cap is 1.5x valuation.
    if (!Number.isFinite(this.totalShares) || this.totalShares <= 0) {
      return 0;
    }
    if (ceoOwnership === null) {
      ceoOwnership = this.numShares / this.totalShares;
    }
    const safeOwnership = Number.isFinite(ceoOwnership) ? Math.max(0, ceoOwnership) : 0;
    const ceoConfidence = 0.5 + Math.sqrt(safeOwnership);
    const safeValuation = clampFinite(this.valuation);
    const targetPrice = (safeValuation / this.totalShares) * ceoConfidence;
    if (Number.isFinite(targetPrice)) {
      return targetPrice;
    }
    return safeValuation > 0 ? Number.MAX_VALUE : 0;
  }

  updateSharePrice(): void {
    const targetPrice = this.getTargetSharePrice();
    if (this.sharePrice <= targetPrice) {
      this.sharePrice *= 1 + Math.random() * 0.01;
    } else {
      this.sharePrice *= 1 - Math.random() * 0.01;
    }
    if (!Number.isFinite(this.sharePrice)) {
      this.sharePrice = this.sharePrice > 0 ? Number.MAX_VALUE : 0.01;
    } else if (this.sharePrice <= 0.01) {
      this.sharePrice = 0.01;
    }
  }

  calculateMaxNewShares(): number {
    if (
      !Number.isFinite(this.totalShares) ||
      this.totalShares <= 0 ||
      !Number.isFinite(this.issuedShares) ||
      !Number.isFinite(this.investorShares)
    ) {
      return 0;
    }
    const maxBase = Math.max(this.totalShares, Math.max(0, this.issuedShares), Math.max(0, this.investorShares));
    const finiteHeadroom = Number.MAX_VALUE - maxBase;
    if (!Number.isFinite(finiteHeadroom) || finiteHeadroom < 10e6) {
      return 0;
    }
    const maxNewSharesUnrounded = Math.round(this.totalShares * 0.2);
    const candidate = Math.min(maxNewSharesUnrounded, finiteHeadroom);
    const maxNewShares = floorToMultipleOf10M(candidate);
    if (
      maxNewShares <= 0 ||
      !Number.isFinite(this.totalShares + maxNewShares) ||
      !Number.isFinite(this.issuedShares + maxNewShares) ||
      !Number.isFinite(this.investorShares + maxNewShares)
    ) {
      return 0;
    }
    return maxNewShares;
  }

  // Calculates how much money will be made and what the resulting stock price
  // will be when the player sells their shares
  // @return - [Player profit, final stock price, end shareSalesUntilPriceUpdate property]
  calculateShareSale(numShares: number): [profit: number, sharePrice: number, sharesUntilUpdate: number] {
    if (!Number.isFinite(this.totalShares) || this.totalShares <= 0) {
      return [0, 0, 0];
    }
    let sharePrice =
      Number.isFinite(this.sharePrice) && this.sharePrice >= 0
        ? this.sharePrice
        : this.sharePrice > 0
        ? Number.MAX_VALUE
        : 0;
    let sharesUntilUpdate =
      Number.isFinite(this.shareSalesUntilPriceUpdate) && this.shareSalesUntilPriceUpdate > 0
        ? Math.min(this.shareSalesUntilPriceUpdate, corpConstants.sharesPerPriceUpdate)
        : corpConstants.sharesPerPriceUpdate;

    if (!Number.isFinite(numShares) || numShares === 0) {
      return [0, sharePrice, sharesUntilUpdate];
    }

    const sign = Math.sign(numShares);
    let remainingAbs = Math.abs(numShares);
    const totalSteps =
      remainingAbs < sharesUntilUpdate
        ? 1
        : 1 + Math.ceil((remainingAbs - sharesUntilUpdate) / corpConstants.sharesPerPriceUpdate);

    if (!Number.isFinite(totalSteps) || totalSteps > 10e6 + 1) {
      console.error(
        `Something went wrong or unexpected when calculating share sale. Max iterations calculated to be ${totalSteps}`,
      );
      return [0, 0, 0];
    }

    let sharesSold = 0;
    let profit = 0;

    while (remainingAbs > 0) {
      if (remainingAbs < sharesUntilUpdate) {
        profit = addFiniteCap(profit, clampFinite(sharePrice * (sign * remainingAbs)));
        sharesUntilUpdate -= remainingAbs;
        remainingAbs = 0;
        break;
      } else {
        const stepShares = sign * sharesUntilUpdate;
        profit = addFiniteCap(profit, clampFinite(sharePrice * stepShares));
        remainingAbs -= sharesUntilUpdate;
        sharesSold += stepShares;

        // Update the share price
        const ceoOwnership = (this.numShares - sharesSold) / this.totalShares;
        const targetPrice = this.getTargetSharePrice(ceoOwnership);
        if (sharePrice > 0) {
          if (sharePrice <= targetPrice) {
            sharePrice *= 1 + 0.5 * 0.01;
          } else {
            sharePrice *= 1 - 0.5 * 0.01;
          }
          if (!Number.isFinite(sharePrice)) {
            sharePrice = Number.MAX_VALUE;
          } else if (sharePrice <= 0.01) {
            sharePrice = 0.01;
          }
        }
        sharesUntilUpdate = corpConstants.sharesPerPriceUpdate;
      }
    }

    return [profit === 0 ? 0 : profit, sharePrice, sharesUntilUpdate];
  }

  calculateShareBuyback(numShares: number): [cost: number, sharePrice: number, sharesUntilUpdate: number] {
    if (!Number.isFinite(this.totalShares) || this.totalShares <= 0) {
      return [0, 0, 0];
    }
    if (!Number.isFinite(numShares) || numShares <= 0) {
      const [, sharePrice, sharesUntilUpdate] = this.calculateShareSale(0);
      return [0, sharePrice, sharesUntilUpdate];
    }
    const [profit, sharePrice, sharesUntilUpdate] = this.calculateShareSale(-numShares);
    const rawCost = -1.1 * profit;
    const cost = rawCost === 0 ? 0 : clampFinite(rawCost);
    return [cost, sharePrice, sharesUntilUpdate];
  }

  getInvestmentOffer(): InvestmentOffer {
    if (
      this.fundingRound >= corpConstants.fundingRoundShares.length ||
      this.fundingRound >= corpConstants.fundingRoundMultiplier.length ||
      this.public
    )
      return {
        funds: 0,
        shares: 0,
        round: this.fundingRound + 1, // Make more readable
      }; // Don't throw an error here, no reason to have a second function to check if you can get investment.
    const val = this.valuation;
    const percShares = corpConstants.fundingRoundShares[this.fundingRound];
    const roundMultiplier = corpConstants.fundingRoundMultiplier[this.fundingRound];
    const funding = clampPositiveOverflow(val * percShares * roundMultiplier);
    const investShares = Math.floor(corpConstants.initialShares * percShares);
    return {
      funds: funding,
      shares: investShares,
      round: this.fundingRound + 1, // Make more readable
    };
  }

  convertCooldownToString(cd: number): string {
    // The cooldown value is based on game cycles. Convert to a simple string
    const seconds = cd / 5;

    const SecondsPerMinute = 60;
    const SecondsPerHour = 3600;

    if (seconds > SecondsPerHour) {
      return `${Math.floor(seconds / SecondsPerHour)} hour(s)`;
    } else if (seconds > SecondsPerMinute) {
      return `${Math.floor(seconds / SecondsPerMinute)} minute(s)`;
    } else {
      return `${Math.floor(seconds)} second(s)`;
    }
  }

  /**
   * Purchasing a one-time unlock
   */
  purchaseUnlock(unlockName: CorpUnlockName): Result {
    if (this.unlocks.has(unlockName)) {
      return {
        success: false,
        message: `${unlockName} has already been unlocked.`,
      };
    }
    const price = CorpUnlocks[unlockName].price;
    if (this.funds < price) {
      return {
        success: false,
        message: `Insufficient funds to purchase ${unlockName}, requires ${formatMoney(price)}.`,
      };
    }
    this.loseFunds(price, "upgrades");
    this.unlocks.add(unlockName);

    // Apply effects for one-time unlocks
    if (unlockName === CorpUnlockName.ShadyAccounting) {
      this.tributeModifier -= 0.05;
    }
    if (unlockName === CorpUnlockName.GovernmentPartnership) {
      this.tributeModifier -= 0.1;
    }
    return {
      success: true,
    };
  }

  /**
   * Purchasing a levelable upgrade
   */
  purchaseUpgrade(upgradeName: CorpUpgradeName, amount = 1): Result {
    if (!isPositiveInteger(amount)) {
      return {
        success: false,
        message: `Number of upgrade levels purchased must be a positive integer (attempted: ${amount}).`,
      };
    }
    const upgrade = CorpUpgrades[upgradeName];
    const totalCost = calculateUpgradeCost(
      upgrade.basePrice,
      upgrade.priceMult,
      this.upgrades[upgradeName].level,
      amount,
    );
    if (this.funds < totalCost) {
      return {
        success: false,
        message: `Not enough funds to purchase ${amount} of upgrade ${upgradeName}.`,
      };
    }
    this.loseFunds(totalCost, "upgrades");
    this.upgrades[upgradeName].level += amount;
    this.upgrades[upgradeName].value += upgrade.benefit * amount;

    // Apply effects for upgrades
    if (upgradeName === CorpUpgradeName.SmartStorage) {
      for (const division of this.divisions.values()) {
        for (const warehouse of getRecordValues(division.warehouses)) {
          warehouse.updateSize(this, division);
        }
      }
    }
    return {
      success: true,
    };
  }

  getProductionMultiplier(): number {
    return this.upgrades[CorpUpgradeName.SmartFactories].value;
  }

  getStorageMultiplier(): number {
    return this.upgrades[CorpUpgradeName.SmartStorage].value;
  }

  getAdvertisingMultiplier(): number {
    return this.upgrades[CorpUpgradeName.WilsonAnalytics].value;
  }

  getEmployeeCreMultiplier(): number {
    return this.upgrades[CorpUpgradeName.NuoptimalNootropicInjectorImplants].value;
  }

  getEmployeeChaMult(): number {
    return this.upgrades[CorpUpgradeName.SpeechProcessorImplants].value;
  }

  getEmployeeIntMult(): number {
    return this.upgrades[CorpUpgradeName.NeuralAccelerators].value;
  }

  getEmployeeEffMult(): number {
    return this.upgrades[CorpUpgradeName.FocusWires].value;
  }

  getSalesMult(): number {
    return this.upgrades[CorpUpgradeName.ABCSalesBots].value;
  }

  getScientificResearchMult(): number {
    return this.upgrades[CorpUpgradeName.ProjectInsight].value;
  }

  // Adds the Corporation Handbook (Starter Guide) to the player's home computer.
  // This is a lit file that gives introductory info to the player
  // This occurs when the player clicks the "Getting Started Guide" button on the overview panel
  getStarterGuide(): void {
    // Check if player already has Corporation Handbook
    const homeComp = Player.getHomeComputer();
    const handbook = LiteratureName.CorporationManagementHandbook;
    if (!homeComp.messages.includes(handbook)) homeComp.messages.push(handbook);
    showLiterature(handbook);
    return;
  }

  // Exclude numberOfOfficesAndWarehouses
  static includedKeys = makeSerializable("Corporation", Corporation, { removedKeys: ["numberOfOfficesAndWarehouses"] });

  /** Initializes a Corporation object from a JSON save state. */
  static jsonReviver(value: IReviverValue): Corporation {
    if (!isObject(value.data)) {
      return null as unknown as Corporation;
    }
    const data = value.data;
    const corporation = new Corporation();
    const corpRecord = corporation as unknown as Record<string, unknown>;
    const allowedKeys = Corporation.includedKeys ?? Object.keys(corporation);
    for (const key of allowedKeys) {
      if (FORBIDDEN_CORP_REVIVER_KEYS.has(key) || typeof corpRecord[key] === "function" || !Object.hasOwn(data, key)) {
        continue;
      }
      const val = data[key];
      if (val !== undefined) {
        corpRecord[key] = val;
      }
    }

    if (Object.hasOwn(data, "divisions") && Array.isArray(data.divisions)) {
      legacyArrayDivisionsCorporations.add(corporation);
    }
    corporation.divisions = sanitizeCorpDivisions(corporation.divisions);
    corporation.unlocks = sanitizeCorpUnlocks(corporation.unlocks);
    corporation.upgrades = sanitizeCorpUpgrades(corporation.upgrades);
    corporation.valuationsList = sanitizeValuationsList(corporation.valuationsList);

    if (!(corporation.state instanceof CorporationState)) {
      corporation.state = new CorporationState();
    } else if (
      typeof corporation.state.state !== "number" ||
      !Number.isInteger(corporation.state.state) ||
      corporation.state.state < 0 ||
      corporation.state.state >= corpConstants.stateNames.length
    ) {
      corporation.state.state = 0;
    } else if (corporation.state.state === 0) {
      corporation.state.state = 0;
    }

    // numberOfOfficesAndWarehouses is not in the included properties and must be calculated
    corporation.numberOfOfficesAndWarehouses = 0;
    for (const division of corporation.divisions.values()) {
      if (isPlainObject(division.offices)) {
        for (const office of Object.values(division.offices)) {
          if (office instanceof OfficeSpace) {
            ++corporation.numberOfOfficesAndWarehouses;
          }
        }
      }
      if (isPlainObject(division.warehouses)) {
        for (const warehouse of Object.values(division.warehouses)) {
          if (warehouse instanceof Warehouse) {
            ++corporation.numberOfOfficesAndWarehouses;
          }
        }
      }
    }

    // tributeModifier is dividendTax in pre-v3.0.0.
    if (
      Object.hasOwn(data, "dividendTax") &&
      typeof data.dividendTax === "number" &&
      Number.isFinite(data.dividendTax)
    ) {
      corporation.tributeModifier = data.dividendTax;
    }

    if (typeof corporation.name !== "string" || corporation.name.length === 0) {
      corporation.name = "The Corporation";
    }
    if (typeof corporation.public !== "boolean") {
      corporation.public = false;
    }
    if (typeof corporation.seedFunded !== "boolean") {
      corporation.seedFunded = false;
    }
    if (typeof corporation.funds !== "number" || !Number.isFinite(corporation.funds)) {
      corporation.funds = 0;
    }
    if (typeof corporation.revenue !== "number" || !Number.isFinite(corporation.revenue)) {
      corporation.revenue = 0;
    }
    if (typeof corporation.expenses !== "number" || !Number.isFinite(corporation.expenses)) {
      corporation.expenses = 0;
    }
    if (
      typeof corporation.fundingRound !== "number" ||
      !Number.isInteger(corporation.fundingRound) ||
      corporation.fundingRound < 0
    ) {
      corporation.fundingRound = 0;
    }
    if (
      typeof corporation.maxDivisions !== "number" ||
      !Number.isFinite(corporation.maxDivisions) ||
      corporation.maxDivisions < 0
    ) {
      corporation.maxDivisions = 20 * currentNodeMults.CorporationDivisions;
    }
    if (
      typeof corporation.numShares !== "number" ||
      !Number.isFinite(corporation.numShares) ||
      corporation.numShares < 0
    ) {
      corporation.numShares = 0;
    }
    if (
      typeof corporation.investorShares !== "number" ||
      !Number.isFinite(corporation.investorShares) ||
      corporation.investorShares < 0
    ) {
      corporation.investorShares = 0;
    }
    if (
      typeof corporation.issuedShares !== "number" ||
      !Number.isFinite(corporation.issuedShares) ||
      corporation.issuedShares < 0
    ) {
      corporation.issuedShares = 0;
    }
    if (
      typeof corporation.totalShares !== "number" ||
      !Number.isFinite(corporation.totalShares) ||
      corporation.totalShares <= 0
    ) {
      const shareSum = addFiniteCap(
        addFiniteCap(corporation.numShares, corporation.investorShares),
        corporation.issuedShares,
      );
      corporation.totalShares = Math.max(corpConstants.initialShares, shareSum);
    }
    if (
      typeof corporation.shareSalesUntilPriceUpdate !== "number" ||
      !Number.isFinite(corporation.shareSalesUntilPriceUpdate) ||
      corporation.shareSalesUntilPriceUpdate <= 0
    ) {
      corporation.shareSalesUntilPriceUpdate = corpConstants.sharesPerPriceUpdate;
    } else if (corporation.shareSalesUntilPriceUpdate > corpConstants.sharesPerPriceUpdate) {
      corporation.shareSalesUntilPriceUpdate = corpConstants.sharesPerPriceUpdate;
    }
    if (typeof corporation.shareSaleCooldown !== "number" || !Number.isFinite(corporation.shareSaleCooldown)) {
      corporation.shareSaleCooldown = 0;
    }
    if (
      typeof corporation.issueNewSharesCooldown !== "number" ||
      !Number.isFinite(corporation.issueNewSharesCooldown)
    ) {
      corporation.issueNewSharesCooldown = 0;
    }
    if (
      typeof corporation.dividendRate !== "number" ||
      !Number.isFinite(corporation.dividendRate) ||
      corporation.dividendRate < 0 ||
      corporation.dividendRate > corpConstants.dividendMaxRate
    ) {
      corporation.dividendRate = 0;
    }
    if (typeof corporation.tributeModifier !== "number" || !Number.isFinite(corporation.tributeModifier)) {
      corporation.tributeModifier = 1 - currentNodeMults.CorporationSoftcap + 0.15;
    }
    if (
      typeof corporation.sharePrice !== "number" ||
      !Number.isFinite(corporation.sharePrice) ||
      corporation.sharePrice < 0
    ) {
      corporation.sharePrice = 0;
    }
    if (
      typeof corporation.storedCycles !== "number" ||
      !Number.isFinite(corporation.storedCycles) ||
      corporation.storedCycles < 0
    ) {
      corporation.storedCycles = 0;
    }
    if (typeof corporation.totalAssets !== "number" || !Number.isFinite(corporation.totalAssets)) {
      corporation.totalAssets = 0;
    }
    if (typeof corporation.previousTotalAssets !== "number" || !Number.isFinite(corporation.previousTotalAssets)) {
      corporation.previousTotalAssets = 0;
    }
    if (typeof corporation.cycleValuation !== "number" || !Number.isFinite(corporation.cycleValuation)) {
      corporation.cycleValuation = 0;
    }
    if (typeof corporation.valuation !== "number" || !Number.isFinite(corporation.valuation)) {
      corporation.valuation = 0;
    }
    return corporation;
  }
}
