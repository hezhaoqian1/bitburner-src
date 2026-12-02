import { Player } from "@player";
import { calculateIntelligenceBonus } from "../PersonObjects/formulas/intelligence";
import { getCoreBonus } from "../Server/ServerHelpers";
import { clampNumber } from "../utils/helpers/clampNumber";

let shareThreads = 1;

export const ShareBonusTime = 10000;

/**
 * When the player shares free RAM via UI, it's a "pending job". After that job finishes, we restore the free RAM by
 * decreasing server.ramUsed by calling server.updateRamUsed(). However, if the player prestiges before that, all
 * servers are reset and ramUsed is reset to 0. This means that when a job finishes, we may modify ramUsed of a new
 * server.
 *
 * To solve this problem, we use an array to save job IDs. When the player prestiges, we clear this array. When a job
 * finishes, we check if that job ID is still in this array. If it is not, it means that the player performed a
 * prestige, and we do not need to decrease ramUsed.
 */
export const pendingUIShareJobIds: number[] = [];

const pendingUIShareCleanups = new Map<number, () => void>();

export function registerPendingUIShareJob(jobId: number, onCancel: () => void): void {
  pendingUIShareJobIds.push(jobId);
  pendingUIShareCleanups.set(jobId, onCancel);
}

export function completePendingUIShareJob(jobId: number): boolean {
  pendingUIShareCleanups.delete(jobId);
  const idx = pendingUIShareJobIds.indexOf(jobId);
  if (idx === -1) {
    return false;
  }
  pendingUIShareJobIds.splice(idx, 1);
  return true;
}

export function clearPendingUIShareJobs(): void {
  const ids = pendingUIShareJobIds.splice(0, pendingUIShareJobIds.length);
  for (const id of ids) {
    const cancel = pendingUIShareCleanups.get(id);
    pendingUIShareCleanups.delete(id);
    if (cancel) {
      cancel();
    } else if (typeof window !== "undefined") {
      window.clearTimeout(id);
    }
  }
  for (const [id, cancel] of pendingUIShareCleanups) {
    pendingUIShareCleanups.delete(id);
    cancel();
  }
}

export function calculateEffectiveSharedThreads(threads: number, cpuCores: number): number {
  if (!Number.isFinite(threads) || threads <= 0 || !Number.isFinite(cpuCores) || cpuCores <= 0) {
    return 0;
  }
  const coreBonus = getCoreBonus(cpuCores);
  const effective = threads * calculateIntelligenceBonus(Player.skills.intelligence, 2) * coreBonus;
  return Number.isFinite(effective) && effective > 0 ? effective : 0;
}

export function startSharing(threads: number, cpuCores: number): () => void {
  if (!Number.isFinite(threads) || threads <= 0 || !Number.isFinite(cpuCores) || cpuCores <= 0) {
    return () => {};
  }
  const effectiveThreads = calculateEffectiveSharedThreads(threads, cpuCores);
  if (!Number.isFinite(effectiveThreads) || effectiveThreads <= 0) {
    return () => {};
  }
  if (!Number.isFinite(shareThreads) || shareThreads < 1) {
    shareThreads = 1;
  }
  if (!Number.isFinite(shareThreads + effectiveThreads)) {
    return () => {};
  }
  shareThreads += effectiveThreads;
  let stopped = false;
  return () => {
    if (stopped) {
      return;
    }
    stopped = true;
    if (!Number.isFinite(shareThreads)) {
      shareThreads = 1;
      return;
    }
    const nextShareThreads = shareThreads - effectiveThreads;
    /**
     * Due to floating point inaccuracy, shareThreads may be slightly higher or lower than 1 after many times the player
     * shares their RAM. We need to make sure that it's not smaller than 1.
     */
    shareThreads = Number.isFinite(nextShareThreads) ? clampNumber(nextShareThreads, 1) : 1;
    // shareThreads may be slightly higher than 1. Reset shareThreads if it's smaller than a threshold.
    if (shareThreads < 1.00001) {
      shareThreads = 1;
    }
  };
}

export function calculateShareBonus(shareThreads: number): number {
  if (!Number.isFinite(shareThreads) || shareThreads <= 1) {
    return 1;
  }
  const bonus = 1 + Math.log(shareThreads) / 25;
  if (!Number.isFinite(bonus)) {
    return 1;
  }
  return bonus;
}

export function calculateShareBonusWithAdditionalThreads(threads: number, cpuCores: number): number {
  return calculateShareBonus(shareThreads + calculateEffectiveSharedThreads(threads, cpuCores));
}

export function calculateCurrentShareBonus(): number {
  return calculateShareBonus(shareThreads);
}
