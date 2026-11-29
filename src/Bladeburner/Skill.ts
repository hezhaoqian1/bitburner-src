import type { BladeburnerMultName, BladeburnerSkillName } from "@enums";

import { currentNodeMults } from "../BitNode/BitNodeMultipliers";
import { Bladeburner } from "./Bladeburner";
import { Availability } from "./Types";
import { PositiveInteger, PositiveNumber, isPositiveInteger } from "../types";
import { PartialRecord, getRecordEntries } from "../Types/Record";

const f64View = new Float64Array(1);
const u64View = new BigUint64Array(f64View.buffer);

function floatToBits(x: number): bigint {
  f64View[0] = x;
  return u64View[0];
}

function bitsToFloat(bits: bigint): number {
  u64View[0] = bits;
  return f64View[0];
}

function stepCountUp(x: number): number {
  if (x < Number.MAX_SAFE_INTEGER) {
    return x + 1;
  }
  return bitsToFloat(floatToBits(x) + 1n);
}

function stepCountDown(x: number): number {
  if (x <= 1) {
    return 0;
  }
  if (x <= Number.MAX_SAFE_INTEGER + 1) {
    return x - 1;
  }
  return bitsToFloat(floatToBits(x) - 1n);
}

interface SkillParams {
  name: BladeburnerSkillName;
  desc: string;
  baseCost?: number;
  costInc?: number;
  maxLvl?: number;
  mults: PartialRecord<BladeburnerMultName, number>;
}

export class Skill {
  name: BladeburnerSkillName;
  desc: string;
  // Cost is in Skill Points
  baseCost: number;
  // Additive cost increase per level
  costInc: number;
  maxLvl: number;
  mults: PartialRecord<BladeburnerMultName, number> = {};

  constructor(params: SkillParams) {
    this.name = params.name;
    this.desc = params.desc;
    this.baseCost = params.baseCost ?? 1;
    this.costInc = params.costInc ?? 1;
    this.maxLvl = params.maxLvl ?? Number.MAX_VALUE;
    for (const [multName, mult] of getRecordEntries(params.mults)) this.mults[multName] = mult;
  }

  calculateCost(currentLevel: number, count = 1 as PositiveInteger): number {
    const actualCount = currentLevel + count - currentLevel;
    /**
     * The cost of the next level: (baseCost + currentLevel * costInc) * mult. The cost needs to be an integer, so we
     * need to use Math.floor or Math.round.
     *
     * In order to calculate the cost of "count" levels, we need to run a loop. "count" can be a big number, so it's
     * infeasible to calculate the cost in that way. We need to find the closed forms of:
     *
     * [1]:
     * $$Cost = \sum_{i = CurrentLevel}^{CurrentLevel+Count-1}\lfloor ((BaseCost + i \ast CostInc) \ast Mult) \rfloor$$
     *
     * Or:
     *
     * [2]:
     * $$Cost = \sum_{i = CurrentLevel}^{CurrentLevel+Count-1} \mathrm{Round}((BaseCost + i \ast CostInc) \ast Mult)$$
     *
     * It's really hard to find the closed forms of those two equations, so we switch to these equations:
     *
     * [3]:
     * $$Cost = \lfloor\sum_{i = CurrentLevel}^{CurrentLevel+Count-1} ((BaseCost + i \ast CostInc) \ast Mult) \rfloor$$
     *
     * Or
     *
     * [4]:
     * $$Cost = \mathrm{Round}(\sum_{i = CurrentLevel}^{CurrentLevel+Count-1} ((BaseCost + i \ast CostInc) \ast Mult))$$
     *
     * This means that we do the flooring/rounding at the end instead of each iterative step.
     *
     * [3] and [4] are not equivalent to [1] and [2] respectively, but it's much easier to find the close forms of [3]
     * and [4] than [1] and [2]. After testing, we conclude that the cost calculated by [4] is a good approximation of
     * [2], so we choose [4] to calculate the cost. In order to calculate the cost with a big "count", we accept the
     * slight inaccuracy.
     *
     * The closed form of [4]:
     *
     * $$Cost = \mathrm{Round}(Count \ast Mult \ast (BaseCost + (CostInc \ast (CurrentLevel + \frac{Count - 1}{2}))))$$
     *
     */
    return Math.round(
      actualCount *
        currentNodeMults.BladeburnerSkillCost *
        (this.baseCost + this.costInc * (currentLevel + (actualCount - 1) / 2)),
    );
  }

  calculateMaxUpgradeCount(currentLevel: number, cost: PositiveNumber): number {
    if (
      !Number.isFinite(cost) ||
      cost <= 0 ||
      !Number.isFinite(currentLevel) ||
      currentLevel < 0 ||
      currentLevel >= this.maxLvl ||
      !Number.isFinite(this.baseCost) ||
      this.baseCost < 0 ||
      !Number.isFinite(this.costInc) ||
      this.costInc <= 0 ||
      !Number.isFinite(currentNodeMults.BladeburnerSkillCost) ||
      currentNodeMults.BladeburnerSkillCost <= 0
    ) {
      return 0;
    }

    const maxCount = Math.floor(this.maxLvl - currentLevel);
    if (!Number.isFinite(maxCount) || maxCount <= 0) {
      return 0;
    }

    const isAffordable = (count: number): boolean => {
      if (!Number.isFinite(count) || count <= 0) {
        return false;
      }
      const nextLevel = currentLevel + count;
      if (!Number.isFinite(nextLevel) || nextLevel > this.maxLvl) {
        return false;
      }
      const actualCount = nextLevel - currentLevel;
      if (actualCount <= 0) {
        return false;
      }
      const totalCost = this.calculateCost(currentLevel, count as PositiveInteger);
      return Number.isFinite(totalCost) && totalCost <= cost;
    };

    const canonicalize = (count: number): number => {
      const actualCount = currentLevel + count - currentLevel;
      return actualCount > 0 && isAffordable(actualCount) ? actualCount : count;
    };

    /**
     * Define:
     * - x = count
     * - a = currentNodeMults.BladeburnerSkillCost
     * - b = this.baseCost
     * - c = this.costInc
     * - d = currentLevel
     * - y = cost
     *
     * Solving y = x * a * (b + c * (d + (x - 1) / 2)) for x >= 0 via the
     * overflow-safe rationalized quadratic form:
     *
     * u = b / c + d - 0.5
     * v = sqrt(2) * sqrt(y) / (sqrt(c) * sqrt(a))
     * x1 = u >= 0 ? (v / (hypot(u, v) + u)) * v : hypot(u, v) - u
     */
    const u = this.baseCost / this.costInc + currentLevel - 0.5;
    const v =
      (Math.SQRT2 * Math.sqrt(cost)) / (Math.sqrt(this.costInc) * Math.sqrt(currentNodeMults.BladeburnerSkillCost));
    let x1: number;
    if (!Number.isFinite(v)) {
      x1 = maxCount;
    } else if (u >= 0) {
      const h = Math.hypot(u, v);
      const denom = h + u;
      x1 = Number.isFinite(denom) ? (v / denom) * v : (v / (h / 2 + u / 2)) * (v / 2);
    } else {
      x1 = Math.hypot(u, v) - u;
    }

    const est = Number.isFinite(x1) ? Math.min(Math.max(0, Math.round(x1)), maxCount) : 0;

    // Fast O(1) path for exact-integer levels and counts.
    if (currentLevel < 4503599627370496 && est < Number.MAX_SAFE_INTEGER) {
      if (isAffordable(est + 1) && !isAffordable(est + 2)) {
        return est + 1;
      }
      if (isAffordable(est) && !isAffordable(est + 1)) {
        return est;
      }
      if (est === 0 && !isAffordable(1)) {
        return 0;
      }
      if (est >= 1 && isAffordable(est - 1) && !isAffordable(est)) {
        return est - 1;
      }
    }

    const minNextLevel =
      currentLevel < 4503599627370496 ? currentLevel + 1 : bitsToFloat(floatToBits(currentLevel) + 1n);
    if (!Number.isFinite(minNextLevel) || minNextLevel > this.maxLvl) {
      return 0;
    }
    const minCount = minNextLevel - currentLevel;
    if (!isAffordable(minCount)) {
      return 0;
    }

    let lo = minCount;
    let hi = maxCount;
    if (est > lo) {
      if (isAffordable(est)) {
        lo = est;
        if (!isAffordable(stepCountUp(lo))) {
          return canonicalize(lo);
        }
        if (isAffordable(maxCount)) {
          return canonicalize(maxCount);
        }
      } else {
        const down1 = stepCountDown(est);
        if (down1 >= lo && isAffordable(down1)) {
          return canonicalize(down1);
        }
        hi = est;
      }
    } else if (!isAffordable(stepCountUp(lo))) {
      return lo;
    } else if (isAffordable(maxCount)) {
      return canonicalize(maxCount);
    }

    if (hi > Number.MAX_SAFE_INTEGER && lo < Number.MAX_SAFE_INTEGER) {
      if (isAffordable(Number.MAX_SAFE_INTEGER)) {
        lo = Number.MAX_SAFE_INTEGER;
      } else {
        hi = Number.MAX_SAFE_INTEGER;
      }
    }

    let ans: number;
    if (hi <= Number.MAX_SAFE_INTEGER) {
      while (lo + 1 < hi) {
        const mid = lo + Math.floor((hi - lo) / 2);
        if (isAffordable(mid)) {
          lo = mid;
        } else {
          hi = mid;
        }
      }
      ans = lo;
    } else {
      let loBits = floatToBits(lo);
      let hiBits = floatToBits(hi);
      while (loBits + 1n < hiBits) {
        const midBits = loBits + ((hiBits - loBits) >> 1n);
        if (isAffordable(bitsToFloat(midBits))) {
          loBits = midBits;
        } else {
          hiBits = midBits;
        }
      }
      ans = bitsToFloat(loBits);
    }

    return canonicalize(ans);
  }

  canUpgrade(bladeburner: Bladeburner, count = 1): Availability<{ actualCount: number; cost: number }> {
    const currentLevel = bladeburner.skills[this.name] ?? 0;
    const actualCount = currentLevel + count - currentLevel;
    if (actualCount === 0) {
      return {
        error: `Cannot upgrade ${this.name}: Due to floating-point inaccuracy and the small value of specified "count", your skill cannot be upgraded.`,
      };
    }
    if (!isPositiveInteger(actualCount)) {
      return { error: `Invalid upgrade count ${actualCount}` };
    }
    if (currentLevel + actualCount > this.maxLvl) {
      return { error: `Upgraded level ${currentLevel + actualCount} exceeds max` };
    }
    const cost = this.calculateCost(currentLevel, actualCount);
    if (cost > bladeburner.skillPoints) {
      return { error: `Insufficient skill points for upgrade` };
    }
    return { available: true, actualCount, cost };
  }

  getMultiplier(name: BladeburnerMultName): number {
    return this.mults[name] ?? 0;
  }
}
