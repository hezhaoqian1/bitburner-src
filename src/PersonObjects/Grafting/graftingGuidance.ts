import { CityName } from "@enums";
import type { AugmentationName } from "@enums";

export type GraftDisableKind = "none" | "owned" | "active" | "city" | "money" | "prereqs" | null;

export interface GraftDisableParams {
  hasSelection: boolean;
  alreadyOwned: boolean;
  alreadyGrafting: boolean;
  city: CityName;
  cost: number;
  money: number;
  missingPrereqs: readonly AugmentationName[];
  formatMoneyFn?: (amount: number) => string;
}

export interface GraftDisableResult {
  canGraft: boolean;
  kind: GraftDisableKind;
  reason: string;
  deficit: number | null;
}

/**
 * Pure graft eligibility check matching Q19-C NaN/negative/Infinity gates.
 * Order: selection -> already owned/queued -> already grafting -> New Tokyo -> cost/money -> missing prereqs.
 */
export function getGraftDisabledReason(params: GraftDisableParams): GraftDisableResult {
  if (!params.hasSelection) {
    return { canGraft: false, kind: "none", reason: "No augmentation selected.", deficit: null };
  }
  if (params.alreadyOwned) {
    return {
      canGraft: false,
      kind: "owned",
      reason: "You already own or have queued this augmentation.",
      deficit: null,
    };
  }
  if (params.alreadyGrafting) {
    return {
      canGraft: false,
      kind: "active",
      reason: "You are already grafting this augmentation.",
      deficit: null,
    };
  }
  if (params.city !== CityName.NewTokyo) {
    return {
      canGraft: false,
      kind: "city",
      reason: "You must be in New Tokyo to begin grafting an augmentation.",
      deficit: null,
    };
  }
  if (!Number.isFinite(params.cost) || params.cost < 0 || !(params.money >= params.cost)) {
    const rawDeficit =
      Number.isFinite(params.cost) && params.cost >= 0 && Number.isFinite(params.money)
        ? params.cost - params.money
        : Number.NaN;
    const deficit = Number.isFinite(rawDeficit) && rawDeficit > 0 ? rawDeficit : null;
    const reason =
      deficit !== null && params.formatMoneyFn
        ? `You do not have enough money (need ${params.formatMoneyFn(deficit)} more).`
        : "You do not have enough money.";
    return { canGraft: false, kind: "money", reason, deficit };
  }
  if (params.missingPrereqs.length > 0) {
    return {
      canGraft: false,
      kind: "prereqs",
      reason: `Missing prerequisite augmentations: ${params.missingPrereqs.join(", ")}.`,
      deficit: null,
    };
  }
  return { canGraft: true, kind: null, reason: "", deficit: null };
}

/**
 * NaN/non-finite safe ascending cost comparator; invalid/non-finite costs sort after valid finite costs.
 */
export function compareGraftCosts(costA: number, costB: number): number {
  const aValid = Number.isFinite(costA) && costA >= 0;
  const bValid = Number.isFinite(costB) && costB >= 0;
  if (!aValid && !bValid) {
    return 0;
  }
  if (!aValid) {
    return 1;
  }
  if (!bValid) {
    return -1;
  }
  return costA - costB;
}

/**
 * Finite non-negative guard for Player.entropy display.
 */
export function getSafeEntropy(entropy: number): number {
  return Number.isFinite(entropy) && entropy > 0 ? entropy : 0;
}

/**
 * Computes multiplicative multiplier reduction percentage from Entropy virus.
 * Matches CONSTANTS.EntropyEffect ** entropy.
 */
export function getEntropyPenaltyPercent(entropy: number, entropyEffect: number): number {
  const safeEntropy = getSafeEntropy(entropy);
  if (safeEntropy === 0 || !Number.isFinite(entropyEffect) || entropyEffect <= 0 || entropyEffect >= 1) {
    return 0;
  }
  const raw = (1 - entropyEffect ** safeEntropy) * 100;
  return Number.isFinite(raw) && raw > 0 ? Math.min(100, raw) : 0;
}
