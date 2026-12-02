import { AugmentationName, FactionDiscovery, FactionName } from "@enums";
import type { Augmentation } from "../Augmentation/Augmentation";
import type { PlayerObject } from "../PersonObjects/Player/PlayerObject";
import type { Faction } from "./Faction";
import type { PlayerCondition } from "./FactionJoinCondition";

export type FactionFocusTag =
  | "Hacking"
  | "Combat"
  | "Charisma"
  | "Rep"
  | "Crime"
  | "Hacknet"
  | "Work"
  | "Starter"
  | "Infiltration"
  | "Bladeburner";

export const FACTION_FOCUS_TAG_ORDER: readonly FactionFocusTag[] = [
  "Hacking",
  "Combat",
  "Charisma",
  "Rep",
  "Crime",
  "Hacknet",
  "Work",
  "Starter",
  "Infiltration",
  "Bladeburner",
];

export type FactionFocusFilter = "all" | "unowned" | "hacking" | "combat" | "charisma-rep" | "other";

const OTHER_FOCUS_TAGS: ReadonlySet<FactionFocusTag> = new Set<FactionFocusTag>([
  "Crime",
  "Hacknet",
  "Work",
  "Starter",
  "Infiltration",
  "Bladeburner",
]);

export interface FactionAugmentationGuidance {
  unownedCount: number;
  exclusiveCount: number;
  minRep: number | null;
  maxRep: number | null;
  focusTags: FactionFocusTag[];
}

export interface GetFactionAugmentationGuidanceParams {
  factionName: FactionName;
  availableAugs: readonly AugmentationName[];
  augmentations: Readonly<Partial<Record<AugmentationName, Augmentation>>>;
  getRepCost: (aug: Augmentation) => number;
  ownedOrQueuedAugs: ReadonlySet<AugmentationName>;
}

/**
 * Computes unowned unique augmentation counts, faction-exclusive counts, reputation cost bounds,
 * and top-3 ranked focus tags for a faction using caller-provided engine data (pure leaf, 0 SCC edges).
 */
export function getFactionAugmentationGuidance({
  factionName,
  availableAugs,
  augmentations,
  getRepCost,
  ownedOrQueuedAugs,
}: GetFactionAugmentationGuidanceParams): FactionAugmentationGuidance {
  const tagCounts = new Map<FactionFocusTag, number>();
  const seen = new Set<AugmentationName>();

  let unownedCount = 0;
  let exclusiveCount = 0;
  let minRep: number | null = null;
  let maxRep: number | null = null;

  const incrementTag = (tag: FactionFocusTag): void => {
    tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
  };

  for (const augName of availableAugs) {
    if (
      augName === AugmentationName.NeuroFluxGovernor ||
      augName === AugmentationName.TheThread ||
      seen.has(augName) ||
      ownedOrQueuedAugs.has(augName)
    ) {
      continue;
    }
    seen.add(augName);

    const aug = augmentations[augName];
    if (!aug) {
      continue;
    }

    unownedCount++;
    if (aug.factions.length === 1 && aug.factions[0] === factionName) {
      exclusiveCount++;
    }

    const repCost = getRepCost(aug);
    if (Number.isFinite(repCost) && repCost >= 0) {
      minRep = minRep === null ? repCost : Math.min(minRep, repCost);
      maxRep = maxRep === null ? repCost : Math.max(maxRep, repCost);
    }

    const mults = aug.mults;
    if (
      mults.hacking > 1 ||
      mults.hacking_exp > 1 ||
      mults.hacking_speed > 1 ||
      mults.hacking_chance > 1 ||
      mults.hacking_money > 1 ||
      mults.hacking_grow > 1
    ) {
      incrementTag("Hacking");
    }
    if (
      mults.strength > 1 ||
      mults.defense > 1 ||
      mults.dexterity > 1 ||
      mults.agility > 1 ||
      mults.strength_exp > 1 ||
      mults.defense_exp > 1 ||
      mults.dexterity_exp > 1 ||
      mults.agility_exp > 1
    ) {
      incrementTag("Combat");
    }
    if (mults.charisma > 1 || mults.charisma_exp > 1) {
      incrementTag("Charisma");
    }
    if (mults.faction_rep > 1 || mults.company_rep > 1) {
      incrementTag("Rep");
    }
    if (mults.crime_money > 1 || mults.crime_success > 1) {
      incrementTag("Crime");
    }
    if (
      mults.hacknet_node_money > 1 ||
      (mults.hacknet_node_purchase_cost > 0 && mults.hacknet_node_purchase_cost < 1) ||
      (mults.hacknet_node_level_cost > 0 && mults.hacknet_node_level_cost < 1) ||
      (mults.hacknet_node_ram_cost > 0 && mults.hacknet_node_ram_cost < 1) ||
      (mults.hacknet_node_core_cost > 0 && mults.hacknet_node_core_cost < 1)
    ) {
      incrementTag("Hacknet");
    }
    if (mults.work_money > 1) {
      incrementTag("Work");
    }
    if (aug.startingMoney > 0 || aug.programs.length > 0) {
      incrementTag("Starter");
    }
    if (factionName === FactionName.ShadowsOfAnarchy) {
      incrementTag("Infiltration");
    }
    if (
      factionName === FactionName.Bladeburners &&
      (mults.bladeburner_max_stamina > 1 ||
        mults.bladeburner_stamina_gain > 1 ||
        mults.bladeburner_analysis > 1 ||
        mults.bladeburner_success_chance > 1)
    ) {
      incrementTag("Bladeburner");
    }
  }

  const focusTags = FACTION_FOCUS_TAG_ORDER.filter((tag) => (tagCounts.get(tag) ?? 0) > 0)
    .sort(
      (a, b) =>
        (tagCounts.get(b) ?? 0) - (tagCounts.get(a) ?? 0) ||
        FACTION_FOCUS_TAG_ORDER.indexOf(a) - FACTION_FOCUS_TAG_ORDER.indexOf(b),
    )
    .slice(0, 3);

  return {
    unownedCount,
    exclusiveCount,
    minRep,
    maxRep,
    focusTags,
  };
}

/**
 * Returns true strictly when a faction has already been revealed to the player
 * (member, invited, known discovery state, or finite positive Saved Favor).
 * Never reveals information for unknown or rumored-only factions.
 */
export function isFactionInfoRevealed(
  faction: Pick<Faction, "isMember" | "alreadyInvited" | "discovery" | "favor">,
): boolean {
  return Boolean(
    faction.isMember ||
      faction.alreadyInvited ||
      faction.discovery === FactionDiscovery.known ||
      (Number.isFinite(faction.favor) && faction.favor > 0),
  );
}

export interface FactionJoinProgress {
  metCount: number;
  totalCount: number;
  allMet: boolean;
  missingLabels: string[];
}

/** Evaluates join conditions safely while omitting unsatisfiable sentinels and preserving Karma flavor text. */
export function getFactionJoinProgress(
  conditions: Iterable<PlayerCondition>,
  player: PlayerObject,
): FactionJoinProgress {
  let metCount = 0;
  let totalCount = 0;
  const missingLabels: string[] = [];

  for (const condition of conditions) {
    let label: string;
    try {
      label = condition.toString().trim();
    } catch {
      continue;
    }
    if (label === "" || label === "(unsatisfiable)") {
      continue;
    }

    totalCount++;
    let satisfied = false;
    try {
      satisfied = Boolean(condition.isSatisfied(player));
    } catch {
      satisfied = false;
    }

    if (satisfied) {
      metCount++;
    } else {
      missingLabels.push(label);
    }
  }

  return {
    metCount,
    totalCount,
    allMet: totalCount > 0 && metCount === totalCount,
    missingLabels,
  };
}

/** Formats a finite min–max reputation range cleanly (collapsing identical bounds to a single value). */
export function formatRepRange(
  minRep: number | null,
  maxRep: number | null,
  formatRep: (n: number) => string,
): string | null {
  if (minRep === null || maxRep === null || !Number.isFinite(minRep) || !Number.isFinite(maxRep)) {
    return null;
  }
  if (minRep === maxRep) {
    return formatRep(minRep);
  }
  return `${formatRep(minRep)}–${formatRep(maxRep)}`;
}

/** Checks whether a revealed faction's augmentation guidance matches the selected focus filter. */
export function matchesFactionFocusFilter(guidance: FactionAugmentationGuidance, filter: FactionFocusFilter): boolean {
  switch (filter) {
    case "all":
      return true;
    case "unowned":
      return guidance.unownedCount > 0;
    case "hacking":
      return guidance.focusTags.includes("Hacking");
    case "combat":
      return guidance.focusTags.includes("Combat");
    case "charisma-rep":
      return guidance.focusTags.includes("Charisma") || guidance.focusTags.includes("Rep");
    case "other":
      return guidance.focusTags.some((tag) => OTHER_FOCUS_TAGS.has(tag));
  }
}
