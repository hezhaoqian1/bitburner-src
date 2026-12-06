import { Player } from "@player";
import { CreatingCorporationCheckResult } from "@nsdefs";
import { PositiveInteger, isPositiveInteger } from "../types";
import { formatShares } from "../ui/formatNumber";
import { Corporation } from "./Corporation";
import { CorpUpgrade } from "./data/CorporationUpgrades";
import * as corpConstants from "./data/Constants";
import { currentNodeMults } from "../BitNode/BitNodeMultipliers";
import { CreatingCorporationCheckResultEnum } from "@enums";
import { throwIfReachable } from "../utils/helpers/throwIfReachable";
import { Parser } from "expr-eval-fork";

// Configure a restricted parser by disabling unnecessary features.
const corpFormulaParser = new Parser({
  // Disallow access to object properties (e.g. obj.prop).
  allowMemberAccess: false,
  operators: {
    power: false,
    remainder: false,
    factorial: false,
    comparison: false,
    logical: false,
    conditional: false,
    concatenate: false,
    assignment: false,
    fndef: false,
    in: false,
  },
});
// Restrict the parser to a minimal feature set by overriding the built-in unary operators, functions, and constants.
corpFormulaParser.unaryOps = {
  "-": (value: number) => -value,
  "+": Number,
};
corpFormulaParser.functions = {};
corpFormulaParser.consts = {};

export function evaluateCorpFormula(formula: string, variables: Readonly<Record<string, number>>): number {
  const result = corpFormulaParser.evaluate(formula, variables);
  if (typeof result !== "number" || !Number.isFinite(result)) {
    throw new Error("Formula did not evaluate to a finite number.");
  }
  return result;
}

export function convertCreatingCorporationCheckResultToMessage(checkResult: CreatingCorporationCheckResult): string {
  switch (checkResult) {
    case CreatingCorporationCheckResultEnum.Success:
      return "Success";
    case CreatingCorporationCheckResultEnum.NoSf3OrDisabled:
      return "You don't have SF3 or Corporation is disabled by an advanced option";
    case CreatingCorporationCheckResultEnum.CorporationExists:
      return "Corporation exists";
    case CreatingCorporationCheckResultEnum.UseSeedMoneyOutsideBN3:
      return "You cannot use seed money outside BitNode 3";
    case CreatingCorporationCheckResultEnum.DisabledBySoftCap:
      return "You cannot create a corporation in this BitNode";
    default:
      throwIfReachable(checkResult);
  }
  return String(checkResult);
}

export function canCreateCorporation(selfFund: boolean, restart: boolean): CreatingCorporationCheckResult {
  if (!Player.canAccessCorporation()) {
    return CreatingCorporationCheckResultEnum.NoSf3OrDisabled;
  }
  if (Player.corporation && !restart) {
    return CreatingCorporationCheckResultEnum.CorporationExists;
  }
  if (Player.bitNodeN !== 3 && !selfFund) {
    return CreatingCorporationCheckResultEnum.UseSeedMoneyOutsideBN3;
  }
  if (currentNodeMults.CorporationSoftcap < 0.15) {
    return CreatingCorporationCheckResultEnum.DisabledBySoftCap;
  }
  return CreatingCorporationCheckResultEnum.Success;
}

export function costOfCreatingCorporation(restart: boolean): number {
  if (restart && !Player.corporation?.seedFunded) {
    return 50e9;
  }
  return 150e9;
}

export function calculateUpgradeCost(
  basePrice: number,
  priceMult: number,
  fromLevel: number,
  amount: PositiveInteger,
): number {
  const baseCost = basePrice * Math.pow(priceMult, fromLevel);
  const cost = (baseCost * (1 - Math.pow(priceMult, amount))) / (1 - priceMult);
  return cost;
}

export function calculateOfficeSizeUpgradeCost(currentSize: number, sizeIncrease: PositiveInteger): number {
  if (sizeIncrease <= 0) throw new Error("Invalid value for sizeIncrease argument! Must be at least 0!");
  const baseCostDivisor = 0.09;
  const baseCostMultiplier = 1 + baseCostDivisor;
  const currentSizeFactor = baseCostMultiplier ** (currentSize / 3);
  const sizeIncreaseFactor = baseCostMultiplier ** (sizeIncrease / 3) - 1;
  return (corpConstants.officeInitialCost / baseCostDivisor) * currentSizeFactor * sizeIncreaseFactor;
}

export function calculateMaxAffordableUpgrade(corp: Corporation, upgrade: CorpUpgrade): 0 | PositiveInteger {
  const funds = corp.funds;
  const Lvl = corp.upgrades[upgrade.name].level;
  const Multi = upgrade.priceMult;
  const Base = upgrade.basePrice;
  if (
    !Number.isFinite(funds) ||
    funds <= 0 ||
    !Number.isFinite(Base) ||
    Base <= 0 ||
    !Number.isFinite(Multi) ||
    Multi <= 1 ||
    !Number.isFinite(Lvl) ||
    Lvl < 0
  ) {
    return 0;
  }

  const canAfford = (amount: number): boolean =>
    amount > 0 && calculateUpgradeCost(Base, Multi, Lvl, amount as PositiveInteger) <= funds;

  if (!canAfford(1)) {
    return 0;
  }

  /*
    Let's calculate X - affordable upgrade count using the formula in `calculateUpgradeCost`:

    Base * Multi^Lvl * (Multi^X - 1) / (Multi - 1) <= FUNDS
    Multi^X <= 1 + FUNDS * (Multi - 1) / (Base * Multi^Lvl)
    X <= ln(1 + exp(lnRatio)) / ln(Multi)
  */
  const lnMulti = Math.log(Multi);
  const lnRatio = Math.log(funds) - Math.log(Base) - Lvl * lnMulti + Math.log(Multi - 1);
  const lnOnePlusRatio = lnRatio > 40 ? lnRatio : Math.log1p(Math.exp(lnRatio));
  let x = Math.floor(lnOnePlusRatio / lnMulti);
  if (!Number.isFinite(x) || x < 1) {
    x = 1;
  } else if (x > Number.MAX_SAFE_INTEGER) {
    x = Number.MAX_SAFE_INTEGER;
  }

  // Eliminate IEEE-754 overshoot (and extreme 1e308 overflow where calculateUpgradeCost hits Infinity before log-space estimate)
  if (!canAfford(x)) {
    if (x > 1 && canAfford(x - 1)) {
      x -= 1;
    } else {
      let lo = 1;
      let hi = x - 1;
      while (lo < hi) {
        const mid = lo + Math.ceil((hi - lo) / 2);
        if (canAfford(mid)) {
          lo = mid;
        } else {
          hi = mid - 1;
        }
      }
      x = lo;
    }
  }

  // Eliminate IEEE-754 undershoot
  let steps = 0;
  while (steps < 64 && x < Number.MAX_SAFE_INTEGER && canAfford(x + 1)) {
    x += 1;
    steps += 1;
  }

  return x as PositiveInteger;
}

/** Maximum shares permitted in a single sell/buyback transaction (matches 10e6 price-update steps in Corporation.calculateShareSale). */
export const MAX_SHARES_PER_TRANSACTION = 1e13;

export function weightedAverageFinite(oldVal: number, oldWeight: number, newVal: number, newWeight: number): number {
  const safeOldW = Number.isFinite(oldWeight) && oldWeight > 0 ? oldWeight : 0;
  const safeNewW = Number.isFinite(newWeight) && newWeight > 0 ? newWeight : 0;
  const safeOldV = Number.isFinite(oldVal) ? oldVal : 0;
  const safeNewV = Number.isFinite(newVal) ? newVal : 0;
  const totalW = safeOldW + safeNewW;
  if (totalW <= 0) return safeNewV;
  if (Number.isFinite(totalW)) {
    const directNum = safeOldV * safeOldW + safeNewV * safeNewW;
    if (Number.isFinite(directNum)) {
      const directResult = directNum / totalW;
      if (Number.isFinite(directResult)) {
        return directResult;
      }
    }
    const result = safeOldV * (safeOldW / totalW) + safeNewV * (safeNewW / totalW);
    return Number.isFinite(result) ? result : result < 0 ? Math.min(safeOldV, safeNewV) : Math.max(safeOldV, safeNewV);
  }
  const halfOld = safeOldW * 0.5;
  const halfNew = safeNewW * 0.5;
  const halfTotal = halfOld + halfNew;
  const result = safeOldV * (halfOld / halfTotal) + safeNewV * (halfNew / halfTotal);
  return Number.isFinite(result) ? result : result < 0 ? Math.min(safeOldV, safeNewV) : Math.max(safeOldV, safeNewV);
}

/** Returns a string representing the reason a share sale should fail, or empty string if there is no issue. */
export function sellSharesFailureReason(corp: Corporation, numShares: number): string {
  if (!isPositiveInteger(numShares)) return "Number of shares must be a positive integer.";
  else if (numShares > corp.numShares) return "You do not have that many shares to sell.";
  else if (numShares === corp.numShares) return "You cannot sell all your shares.";
  else if (numShares > MAX_SHARES_PER_TRANSACTION)
    return `Cannot sell more than ${formatShares(MAX_SHARES_PER_TRANSACTION)} shares at a time.`;
  else if (!corp.public) return "Cannot sell shares before going public.";
  else if (corp.shareSaleCooldown > 0)
    return `Cannot sell shares for another ${corp.convertCooldownToString(corp.shareSaleCooldown)}.`;
  return "";
}

/** Returns a string representing the reason a share buyback should fail, or empty string if there is no issue. */
export function buybackSharesFailureReason(corp: Corporation, numShares: number, precomputedCost?: number): string {
  if (!isPositiveInteger(numShares)) return "Number of shares must be a positive integer.";
  if (numShares > corp.issuedShares) return "Not enough shares are available for buyback.";
  if (numShares > MAX_SHARES_PER_TRANSACTION)
    return `Cannot buy more than ${formatShares(MAX_SHARES_PER_TRANSACTION)} shares at a time.`;
  if (!corp.public) return "Cannot buy back shares before going public.";

  const cost = precomputedCost ?? corp.calculateShareBuyback(numShares)[0];
  if (Player.money < cost) return "You cannot afford that many shares.";

  return "";
}

/** Returns a string representing the reason issuing new shares should fail, or empty string if there is no issue. */
export function issueNewSharesFailureReason(corp: Corporation, numShares: number): string {
  if (!isPositiveInteger(numShares)) return "Number of shares must be a positive integer.";
  if (numShares % 10e6 !== 0) return "Number of shares must be a multiple of 10 million.";
  if (!corp.public) return "Cannot issue new shares before going public.";

  if (
    !Number.isFinite(corp.totalShares) ||
    corp.totalShares <= 0 ||
    !Number.isFinite(corp.issuedShares) ||
    !Number.isFinite(corp.investorShares) ||
    !Number.isFinite(corp.totalShares + numShares) ||
    !Number.isFinite(corp.issuedShares + numShares) ||
    !Number.isFinite(corp.investorShares + numShares)
  ) {
    return "Cannot issue that many shares without exceeding the maximum share limit.";
  }

  const maxNewShares = corp.calculateMaxNewShares();
  if (!Number.isFinite(maxNewShares) || maxNewShares <= 0) {
    return "Cannot issue any more shares without exceeding the maximum share limit.";
  }
  if (numShares > maxNewShares) return `Number of shares cannot exceed ${maxNewShares} (20% of total shares).`;

  const cooldown = corp.issueNewSharesCooldown;
  if (cooldown > 0) return `Cannot issue new shares for another ${corp.convertCooldownToString(cooldown)}.`;

  return "";
}

export function calculateMarkupMultiplier(sellingPrice: number, marketPrice: number, markupLimit: number): number {
  // Sanitize sellingPrice
  if (!Number.isFinite(sellingPrice)) {
    return 1;
  }
  let markupMultiplier = 1;
  if (sellingPrice > marketPrice) {
    // markupMultiplier is a penalty modifier if sellingPrice is greater than the sum of marketPrice and markupLimit.
    if (sellingPrice > marketPrice + markupLimit) {
      markupMultiplier = Math.pow(markupLimit / (sellingPrice - marketPrice), 2);
    }
  } else {
    if (sellingPrice <= 0) {
      // Discard
      markupMultiplier = 1e12;
    } else {
      // markupMultiplier is a bonus modifier if sellingPrice is less than marketPrice.
      markupMultiplier = marketPrice / sellingPrice;
      if (!Number.isFinite(markupMultiplier) || markupMultiplier > 1e12) {
        markupMultiplier = 1e12;
      }
    }
  }
  return markupMultiplier;
}
