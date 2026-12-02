export interface HashCapacityStatus {
  hashes: number;
  capacity: number;
  productionPerSec: number;
  fillRatio: number;
  isFull: boolean;
  secondsToFull: number | null;
  cashPerSecEquivalent: number;
}

export type HashUpgradeDisableKind = "prereq" | "capacity" | "insufficient" | "invalid" | null;

export interface HashUpgradeDisableParams {
  cost: number;
  hashes: number;
  capacity: number;
  hasCorporation: boolean;
  hasBladeburner: boolean;
  requiresCorporation: boolean;
  requiresBladeburner: boolean;
}

export interface HashUpgradeDisableStatus {
  disabled: boolean;
  kind: HashUpgradeDisableKind;
  reason: string;
  deficit: number;
}

/**
 * Computes finite-safe hash storage fill status and equivalent money/sec rate.
 * Matches HacknetHelpers.tsx:494-504: excess hashes above capacity automatically
 * sell for money at $1m per 4 hashes ($250k/hash) instead of accumulating.
 */
export function getHashCapacityStatus(hashes: number, capacity: number, productionPerSec: number): HashCapacityStatus {
  const safeHashes = Number.isFinite(hashes) && hashes > 0 ? hashes : 0;
  const safeCap = Number.isFinite(capacity) && capacity > 0 ? capacity : 0;
  const safeProd = Number.isFinite(productionPerSec) && productionPerSec > 0 ? productionPerSec : 0;
  const fillRatio = safeCap > 0 ? Math.min(1, Math.max(0, safeHashes / safeCap)) : 0;
  const isFull = safeCap > 0 && safeHashes >= safeCap;
  const rawSeconds = !isFull && safeCap > 0 && safeProd > 0 ? (safeCap - safeHashes) / safeProd : null;
  const secondsToFull = rawSeconds !== null && Number.isFinite(rawSeconds) && rawSeconds > 0 ? rawSeconds : null;
  const rawCashRate = safeProd > 0 ? (safeProd * 1e6) / 4 : 0;
  const cashPerSecEquivalent = Number.isFinite(rawCashRate) && rawCashRate > 0 ? rawCashRate : 0;

  return {
    hashes: safeHashes,
    capacity: safeCap,
    productionPerSec: safeProd,
    fillRatio,
    isFull,
    secondsToFull,
    cashPerSecEquivalent,
  };
}

/**
 * Determines why a Hash Upgrade cannot currently be purchased, prioritizing
 * missing prerequisites, then hash capacity traps (overflow auto-sells for cash
 * instead of accumulating), then current hash deficit.
 */
export function getHashUpgradeDisabledReason(params: HashUpgradeDisableParams): HashUpgradeDisableStatus {
  if (!Number.isFinite(params.cost) || params.cost < 0) {
    return {
      disabled: true,
      kind: "invalid",
      reason: "Upgrade cost is unavailable.",
      deficit: 0,
    };
  }

  if (params.requiresCorporation && !params.hasCorporation) {
    return {
      disabled: true,
      kind: "prereq",
      reason: "Requires an active Corporation.",
      deficit: 0,
    };
  }

  if (params.requiresBladeburner && !params.hasBladeburner) {
    return {
      disabled: true,
      kind: "prereq",
      reason: "Requires Bladeburner division access.",
      deficit: 0,
    };
  }

  const safeHashes = Number.isFinite(params.hashes) && params.hashes > 0 ? params.hashes : 0;
  const safeCap = Number.isFinite(params.capacity) && params.capacity > 0 ? params.capacity : 0;

  if (safeHashes < params.cost) {
    if (params.cost > safeCap) {
      return {
        disabled: true,
        kind: "capacity",
        reason: "Exceeds hash capacity — upgrade Hacknet Server Cache to save enough hashes.",
        deficit: Math.max(0, params.cost - safeCap),
      };
    }

    return {
      disabled: true,
      kind: "insufficient",
      reason: "Not enough hashes.",
      deficit: Math.max(0, params.cost - safeHashes),
    };
  }

  return {
    disabled: false,
    kind: null,
    reason: "",
    deficit: 0,
  };
}
