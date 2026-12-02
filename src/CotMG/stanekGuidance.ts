import { EventEmitter } from "../utils/EventEmitter";
import { FragmentTypeEnum } from "./FragmentType";
import type { ActiveFragment } from "./ActiveFragment";
import type { StaneksGift } from "./StaneksGift";

export const StanekGuidanceEvents = new EventEmitter<[]>();

/**
 * Session-only UI preference for the Stanek's Gift Quick-Start Guide.
 * `null` follows the automatic collapse rule (at least 1 charged stat fragment, 0 uncharged, 0 unused boosters);
 * `true` forces hidden; `false` forces expanded.
 */
let stanekGuideDismissed: boolean | null = null;

export function isStanekGuideDismissed(): boolean {
  return stanekGuideDismissed === true;
}

export function getStanekGuideManualState(): boolean | null {
  return stanekGuideDismissed;
}

export function isStanekGuideHidden(autoCollapsed: boolean): boolean {
  return stanekGuideDismissed !== null ? stanekGuideDismissed : autoCollapsed;
}

export function setStanekGuideDismissed(dismissed: boolean): void {
  if (stanekGuideDismissed === dismissed) return;
  stanekGuideDismissed = dismissed;
  StanekGuidanceEvents.emit();
}

export function resetStanekGuideDismissal(): void {
  if (stanekGuideDismissed === null) return;
  stanekGuideDismissed = null;
  StanekGuidanceEvents.emit();
}

export interface AdjacentBoostInfo {
  boosters: ActiveFragment[];
  boostMultiplier: number;
}

export interface StanekAlert {
  id: "empty-board" | "uncharged-fragments" | "unused-boosters" | "bonus-time-ready";
  severity: "error" | "warning" | "info" | "success";
  message: string;
  critical: boolean;
}

export interface StanekLoopStep {
  id: string;
  title: string;
  detail: string;
}

export interface StanekGuidanceSummary {
  gridWidth: number;
  gridHeight: number;
  totalTiles: number;
  usedTiles: number;
  utilizationPct: number;
  placedStatCount: number;
  placedBoosterCount: number;
  chargedStatCount: number;
  unchargedStatCount: number;
  unusedBoosterCount: number;
  inBonusTime: boolean;
  alerts: StanekAlert[];
  autoCollapsed: boolean;
  coreLoopSteps: StanekLoopStep[];
}

export function isStatFragmentCharged(fragment: ActiveFragment): boolean {
  return (
    Number.isFinite(fragment.highestCharge) &&
    fragment.highestCharge > 0 &&
    Number.isFinite(fragment.numCharge) &&
    fragment.numCharge > 0
  );
}

/**
 * Finds all unique orthogonally adjacent Booster fragments touching `target`
 * and computes their stacked multiplicative power boost (matches StaneksGift.effect 1:1).
 */
export function getAdjacentBoostersForFragment(gift: StaneksGift, target: ActiveFragment): AdjacentBoostInfo {
  const seen = new Set<ActiveFragment>();
  const boosters: ActiveFragment[] = [];
  let boostMultiplier = 1;

  for (const [nx, ny] of target.neighbors()) {
    const neighbor = gift.fragmentAt(nx, ny);
    if (!neighbor || neighbor === target || seen.has(neighbor)) {
      continue;
    }
    seen.add(neighbor);
    const def = neighbor.fragment();
    if (def.type !== FragmentTypeEnum.Booster) {
      continue;
    }
    boosters.push(neighbor);
    const power = Number.isFinite(def.power) && def.power > 0 ? def.power : 1.1;
    boostMultiplier *= power;
  }

  return {
    boosters,
    boostMultiplier: Number.isFinite(boostMultiplier) && boostMultiplier > 0 ? boostMultiplier : 1,
  };
}

/**
 * Finds all unique orthogonally adjacent Stat fragments boosted by `booster`.
 * Boosters do not boost other Boosters, and diagonals do not count.
 */
export function getBoostedStatFragmentsForBooster(gift: StaneksGift, booster: ActiveFragment): ActiveFragment[] {
  const seen = new Set<ActiveFragment>();
  const boosted: ActiveFragment[] = [];

  for (const [nx, ny] of booster.neighbors()) {
    const neighbor = gift.fragmentAt(nx, ny);
    if (!neighbor || neighbor === booster || seen.has(neighbor)) {
      continue;
    }
    seen.add(neighbor);
    const def = neighbor.fragment();
    if (def.type === FragmentTypeEnum.Booster) {
      continue;
    }
    boosted.push(neighbor);
  }

  return boosted;
}

export function computeStanekGuidance(gift: StaneksGift): StanekGuidanceSummary {
  const rawWidth = gift.width();
  const rawHeight = gift.height();
  const gridWidth = Number.isFinite(rawWidth) && rawWidth > 0 ? Math.floor(rawWidth) : 0;
  const gridHeight = Number.isFinite(rawHeight) && rawHeight > 0 ? Math.floor(rawHeight) : 0;
  const totalTiles = gridWidth * gridHeight;

  let usedTiles = 0;
  for (let y = 0; y < gridHeight; y++) {
    for (let x = 0; x < gridWidth; x++) {
      if (gift.fragmentAt(x, y) !== undefined) {
        usedTiles++;
      }
    }
  }
  usedTiles = Math.max(0, Math.min(totalTiles, usedTiles));
  const utilizationPct = totalTiles > 0 ? usedTiles / totalTiles : 0;

  let placedStatCount = 0;
  let placedBoosterCount = 0;
  let chargedStatCount = 0;
  let unchargedStatCount = 0;
  let unusedBoosterCount = 0;

  for (const activeFragment of gift.fragments) {
    const def = activeFragment.fragment();
    if (def.type === FragmentTypeEnum.Booster) {
      placedBoosterCount++;
      if (getBoostedStatFragmentsForBooster(gift, activeFragment).length === 0) {
        unusedBoosterCount++;
      }
    } else {
      placedStatCount++;
      if (isStatFragmentCharged(activeFragment)) {
        chargedStatCount++;
      } else {
        unchargedStatCount++;
      }
    }
  }

  const inBonusTime = gift.inBonus();
  const alerts: StanekAlert[] = [];

  if (placedStatCount === 0) {
    alerts.push({
      id: "empty-board",
      severity: "info",
      message:
        "No stat fragments placed yet — select a Stat Fragment (4 tiles) below, rotate with Q/E or the buttons, and click the grid to place it.",
      critical: false,
    });
  }

  if (unchargedStatCount > 0) {
    alerts.push({
      id: "uncharged-fragments",
      severity: "warning",
      message: `${unchargedStatCount} placed stat fragment${
        unchargedStatCount === 1 ? " is" : "s are"
      } uncharged (+0% bonus) — run await ns.stanek.chargeFragment(rootX, rootY) to build charge and earn Church of the Machine God reputation.`,
      critical: true,
    });
  }

  if (unusedBoosterCount > 0) {
    alerts.push({
      id: "unused-boosters",
      severity: "warning",
      message: `${unusedBoosterCount} Booster fragment${
        unusedBoosterCount === 1 ? " is" : "s are"
      } not orthogonally touching any Stat Fragment (diagonals and other Boosters do not count) and provide no bonus.`,
      critical: true,
    });
  }

  if (inBonusTime && placedStatCount > 0) {
    alerts.push({
      id: "bonus-time-ready",
      severity: "success",
      message: "Bonus Time is active — charging takes 200ms per call (5x faster than normal).",
      critical: false,
    });
  }

  const coreLoopSteps: StanekLoopStep[] = [
    {
      id: "place-rotate",
      title: "1. Place & Rotate Stat Fragments",
      detail:
        "Stat fragments (4 tiles, limit 1 each) grant bonuses only after charging. Rotate with Q/E or the rotate buttons.",
    },
    {
      id: "boosters-orthogonal",
      title: "2. Surround With Boosters Orthogonally",
      detail:
        "Boosters (5 tiles) multiply every orthogonally adjacent Stat Fragment's power by 1.1x (stacking multiplicatively; diagonals don't count; Boosters cannot be charged).",
    },
    {
      id: "charge-netscript",
      title: "3. Charge via Netscript",
      detail:
        "Run await ns.stanek.chargeFragment(rootX, rootY) with high threads (and 'home' CPU cores) to charge Stat Fragments and earn Church of the Machine God reputation.",
    },
    {
      id: "reset-persistence",
      title: "4. Reset Persistence",
      detail:
        "Installing Augmentations keeps your placed grid layout, but resets charge to 0 (restart your charging script). Removing or clearing fragments wipes their charge immediately.",
    },
  ];

  const autoCollapsed = chargedStatCount > 0 && unchargedStatCount === 0 && unusedBoosterCount === 0;

  return {
    gridWidth,
    gridHeight,
    totalTiles,
    usedTiles,
    utilizationPct,
    placedStatCount,
    placedBoosterCount,
    chargedStatCount,
    unchargedStatCount,
    unusedBoosterCount,
    inBonusTime,
    alerts: alerts.slice(0, 4),
    autoCollapsed,
    coreLoopSteps,
  };
}
