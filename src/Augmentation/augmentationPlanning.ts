import { AugmentationName, FactionDiscovery, FactionName } from "@enums";
import { currentNodeMults } from "../BitNode/BitNodeMultipliers";
import { CONSTANTS } from "../Constants";
import type { Faction } from "../Faction/Faction";
import { getFactionAugmentationsFiltered } from "../Faction/FactionHelpers";
import { Factions } from "../Faction/Factions";
import { favorNeededToDonate } from "../Faction/formulas/donation";
import { addRepToFavor } from "../Faction/formulas/favor";
import type { PlayerObject } from "../PersonObjects/Player/PlayerObject";
import type { Augmentation } from "./Augmentation";
import { Augmentations } from "./Augmentations";
import { labAugmentationNames, soaAugmentationNames } from "./AugmentationHelpers";

export interface OptimalAugBatchPlan {
  count: number;
  orderedNames: AugmentationName[];
  totalMoneyCost: number;
  canAffordAll: boolean;
  shortfall: number;
}

export interface MissingPrereqBlocker {
  name: AugmentationName;
  knownFactions: FactionName[];
}

export interface AugmentationBlockers {
  missingMoney: number;
  missingRep: number;
  missingPrereqs: MissingPrereqBlocker[];
}

export interface OutOfOrderPurchaseWarning {
  pricierAugNames: AugmentationName[];
  estimatedExtraCost: number;
}

export interface InstallFavorPreviewEntry {
  factionName: FactionName;
  currentFavor: number;
  projectedFavor: number;
  favorGain: number;
  unlocksDonations: boolean;
}

export interface AffordableNfgReminder {
  factionName: FactionName;
  moneyCost: number;
  repCost: number;
  nextLevel: number;
}

const SF11_PRICE_MULTS = [1, 0.96, 0.94, 0.93] as const;

function getSafeMoney(money: number): number {
  if (money === Number.POSITIVE_INFINITY) {
    return Number.POSITIVE_INFINITY;
  }
  return Number.isFinite(money) ? money : 0;
}

function getSafeRep(rep: number): number {
  if (rep === Number.POSITIVE_INFINITY) {
    return Number.POSITIVE_INFINITY;
  }
  return Number.isFinite(rep) && rep > 0 ? rep : 0;
}

function getPlayerBaseAugPriceMult(player: PlayerObject): number {
  const sf11 = player.activeSourceFileLvl(11);
  const clampedSf11 = Math.max(0, Math.min(SF11_PRICE_MULTS.length - 1, Math.floor(sf11)));
  return CONSTANTS.MultipleAugMultiplier * SF11_PRICE_MULTS[clampedSf11];
}

function getPlayerNormalQueuedCount(player: PlayerObject): number {
  let count = 0;
  for (const aug of player.queuedAugmentations) {
    if (!soaAugmentationNames.includes(aug.name) && !labAugmentationNames.includes(aug.name)) {
      count++;
    }
  }
  return count;
}

function getPlayerAugLevel(augName: AugmentationName, player: PlayerObject): number {
  let level = 0;
  for (const pAug of player.augmentations) {
    if (pAug.name === augName && Number.isInteger(pAug.level) && pAug.level > level) {
      level = pAug.level;
    }
  }
  for (const pAug of player.queuedAugmentations) {
    if (pAug.name === augName && Number.isInteger(pAug.level) && pAug.level > level) {
      level = pAug.level;
    }
  }
  return level;
}

function getOwnedOrQueuedSet(player: PlayerObject): Set<AugmentationName> {
  const ownedOrQueued = new Set<AugmentationName>();
  for (const aug of player.augmentations) {
    ownedOrQueued.add(aug.name);
  }
  for (const aug of player.queuedAugmentations) {
    ownedOrQueued.add(aug.name);
  }
  return ownedOrQueued;
}

function multiplyCost(...factors: number[]): number {
  let hasZero = false;
  let product = 1;
  for (const factor of factors) {
    if (Number.isNaN(factor)) {
      return Number.NaN;
    }
    if (factor === 0) {
      hasZero = true;
    } else {
      product *= factor;
    }
  }
  return hasZero ? 0 : product;
}

function getAugCostForPlayer(aug: Augmentation, player: PlayerObject): { moneyCost: number; repCost: number } {
  if (aug.name === AugmentationName.NeuroFluxGovernor) {
    const levelMult = Math.pow(CONSTANTS.NeuroFluxGovernorLevelMult, getPlayerAugLevel(aug.name, player));
    const genericMult = Math.pow(getPlayerBaseAugPriceMult(player), getPlayerNormalQueuedCount(player));
    return {
      repCost: multiplyCost(aug.baseRepRequirement, levelMult, currentNodeMults.AugmentationRepCost),
      moneyCost: multiplyCost(aug.baseCost, levelMult, currentNodeMults.AugmentationMoneyCost, genericMult),
    };
  }
  if (soaAugmentationNames.includes(aug.name)) {
    const ownedOrQueued = getOwnedOrQueuedSet(player);
    const soaCount = soaAugmentationNames.filter((name) => ownedOrQueued.has(name)).length;
    return {
      moneyCost: multiplyCost(aug.baseCost, Math.pow(CONSTANTS.SoACostMult, soaCount)),
      repCost: multiplyCost(aug.baseRepRequirement, Math.pow(CONSTANTS.SoARepMult, soaCount)),
    };
  }
  const genericMult = Math.pow(getPlayerBaseAugPriceMult(player), getPlayerNormalQueuedCount(player));
  return {
    moneyCost: multiplyCost(aug.baseCost, genericMult, currentNodeMults.AugmentationMoneyCost),
    repCost: multiplyCost(aug.baseRepRequirement, currentNodeMults.AugmentationRepCost),
  };
}

function isFactionKnownToPlayer(faction: Faction): boolean {
  return (
    faction.isMember ||
    faction.alreadyInvited ||
    (Number.isFinite(faction.favor) && faction.favor > 0) ||
    faction.discovery === FactionDiscovery.known
  );
}

function compareKnownFactionNames(a: FactionName, b: FactionName, preferredFactionName?: FactionName): number {
  if (preferredFactionName) {
    if (a === preferredFactionName && b !== preferredFactionName) return -1;
    if (b === preferredFactionName && a !== preferredFactionName) return 1;
  }
  const aMember = Factions[a].isMember ? 0 : 1;
  const bMember = Factions[b].isMember ? 0 : 1;
  if (aMember !== bMember) return aMember - bMember;
  return a.localeCompare(b);
}

/**
 * Builds a single inverted index mapping each augmentation offered by any known faction to its
 * sorted list of known offering factions (respecting BitNode exclusions such as BN15 Daedalus / The Red Pill).
 */
export function buildKnownFactionsByAugMap(
  player: PlayerObject,
  preferredFactionName?: FactionName,
): Map<AugmentationName, FactionName[]> {
  const knownFactions = Object.values(Factions)
    .filter(isFactionKnownToPlayer)
    .sort((a, b) => compareKnownFactionNames(a.name, b.name, preferredFactionName));
  const map = new Map<AugmentationName, FactionName[]>();
  for (const faction of knownFactions) {
    const augs = getFactionAugmentationsFiltered(faction);
    for (let i = 0; i < augs.length; ++i) {
      const augName = augs[i];
      if (player.bitNodeN === 15 && faction.name === FactionName.Daedalus && augName === AugmentationName.TheRedPill) {
        continue;
      }
      let list = map.get(augName);
      if (!list) {
        list = [faction.name];
        map.set(augName, list);
      } else if (list[list.length - 1] !== faction.name) {
        list.push(faction.name);
      }
    }
  }
  return map;
}

/**
 * Returns only factions already known to the player that currently offer `augName`
 * (respecting BitNode exclusions such as BN15 Daedalus / The Red Pill).
 */
export function getKnownFactionsOfferingAug(
  augName: AugmentationName,
  player: PlayerObject,
  preferredFactionName?: FactionName,
): FactionName[] {
  const knownFactions: FactionName[] = [];
  for (const faction of Object.values(Factions)) {
    if (!isFactionKnownToPlayer(faction)) {
      continue;
    }
    if (player.bitNodeN === 15 && faction.name === FactionName.Daedalus && augName === AugmentationName.TheRedPill) {
      continue;
    }
    if (getFactionAugmentationsFiltered(faction).includes(augName)) {
      knownFactions.push(faction.name);
    }
  }
  knownFactions.sort((a, b) => compareKnownFactionNames(a, b, preferredFactionName));
  return knownFactions;
}

/**
 * Unique augmentations available from a faction list, excluding NeuroFlux Governor and
 * any augmentation already installed or queued.
 */
export function getAvailableUniqueAugs(
  factionAugs: readonly AugmentationName[],
  player: PlayerObject,
): AugmentationName[] {
  const ownedOrQueued = getOwnedOrQueuedSet(player);
  const seen = new Set<AugmentationName>();
  const available: AugmentationName[] = [];
  for (const augName of factionAugs) {
    if (
      augName === AugmentationName.NeuroFluxGovernor ||
      ownedOrQueued.has(augName) ||
      seen.has(augName) ||
      !Augmentations[augName]
    ) {
      continue;
    }
    seen.add(augName);
    available.push(augName);
  }
  return available;
}

export function getAllPrereqsInSet(
  augName: AugmentationName,
  inSet: ReadonlySet<AugmentationName>,
): Set<AugmentationName> {
  const result = new Set<AugmentationName>();
  const visited = new Set<AugmentationName>([augName]);
  const stack: AugmentationName[] = [...(Augmentations[augName]?.prereqs ?? [])];
  while (stack.length > 0) {
    const next = stack.pop();
    if (!next || visited.has(next)) continue;
    visited.add(next);
    if (inSet.has(next)) {
      result.add(next);
    }
    const prereqAug = Augmentations[next];
    if (prereqAug) {
      for (const deeper of prereqAug.prereqs) {
        if (!visited.has(deeper)) {
          stack.push(deeper);
        }
      }
    }
  }
  return result;
}

interface PlanBlock {
  id: number;
  items: AugmentationName[];
  costSum: number;
  weightSum: number;
  priority: number;
  parents: Set<number>;
}

function computeBlockMetrics(
  items: readonly AugmentationName[],
  unitCosts: ReadonlyMap<AugmentationName, number>,
  baseMult: number,
): { costSum: number; weightSum: number; priority: number } {
  let costSum = 0;
  let weightSum = 0;
  let mult = 1;
  for (const name of items) {
    const unitCost = unitCosts.get(name) ?? 0;
    costSum += unitCost * mult;
    weightSum += mult;
    mult *= baseMult;
  }
  const priority = weightSum > 0 && Number.isFinite(costSum) ? costSum / weightSum : 0;
  return { costSum, weightSum, priority };
}

function orderNormalAugsOptimally(
  names: readonly AugmentationName[],
  unitCosts: ReadonlyMap<AugmentationName, number>,
  baseMult: number,
): AugmentationName[] {
  if (names.length <= 1) {
    return names.slice();
  }
  const nameSet = new Set<AugmentationName>(names);
  const allPrereqs = new Map<AugmentationName, Set<AugmentationName>>();
  for (const name of names) {
    allPrereqs.set(name, getAllPrereqsInSet(name, nameSet));
  }

  // Transitive reduction: keep only direct prerequisite edges inside the batch.
  const directParentsByName = new Map<AugmentationName, Set<AugmentationName>>();
  for (const name of names) {
    const prereqs = allPrereqs.get(name) ?? new Set<AugmentationName>();
    const direct = new Set<AugmentationName>();
    for (const candidateParent of prereqs) {
      let coveredByAnotherParent = false;
      for (const otherParent of prereqs) {
        if (otherParent === candidateParent) continue;
        if (allPrereqs.get(otherParent)?.has(candidateParent)) {
          coveredByAnotherParent = true;
          break;
        }
      }
      if (!coveredByAnotherParent) {
        direct.add(candidateParent);
      }
    }
    directParentsByName.set(name, direct);
  }

  // Initialize one Horn/Sidney block per augmentation.
  const idByName = new Map<AugmentationName, number>();
  const blocks = new Map<number, PlanBlock>();
  names.forEach((name, idx) => {
    idByName.set(name, idx);
  });
  names.forEach((name, idx) => {
    const metrics = computeBlockMetrics([name], unitCosts, baseMult);
    const parentIds = new Set<number>();
    for (const parentName of directParentsByName.get(name) ?? []) {
      const parentId = idByName.get(parentName);
      if (parentId !== undefined) {
        parentIds.add(parentId);
      }
    }
    blocks.set(idx, {
      id: idx,
      items: [name],
      costSum: metrics.costSum,
      weightSum: metrics.weightSum,
      priority: metrics.priority,
      parents: parentIds,
    });
  });

  // Contract highest-priority non-root block into its unique parent when priority(child) > priority(parent).
  if (Number.isFinite(baseMult) && baseMult > 1) {
    let merged = true;
    while (merged) {
      merged = false;
      let bestChild: PlanBlock | null = null;
      for (const block of blocks.values()) {
        if (block.parents.size !== 1) continue;
        const [parentId] = block.parents;
        const parent = blocks.get(parentId);
        if (!parent) continue;
        if (block.priority <= parent.priority + 1e-12) continue;
        if (
          bestChild === null ||
          block.priority > bestChild.priority + 1e-12 ||
          (Math.abs(block.priority - bestChild.priority) <= 1e-12 &&
            block.items[0].localeCompare(bestChild.items[0]) < 0)
        ) {
          bestChild = block;
        }
      }
      if (bestChild !== null) {
        const [parentId] = bestChild.parents;
        const parent = blocks.get(parentId);
        if (parent) {
          const combinedItems = [...parent.items, ...bestChild.items];
          const metrics = computeBlockMetrics(combinedItems, unitCosts, baseMult);
          parent.items = combinedItems;
          parent.costSum = metrics.costSum;
          parent.weightSum = metrics.weightSum;
          parent.priority = metrics.priority;
          blocks.delete(bestChild.id);
          for (const other of blocks.values()) {
            if (other.parents.has(bestChild.id)) {
              other.parents.delete(bestChild.id);
              if (other.id !== parent.id) {
                other.parents.add(parent.id);
              }
            }
          }
          merged = true;
        }
      }
    }
  }

  // Topologically emit remaining blocks by descending priority ($0 blocks strictly last).
  const emittedIds = new Set<number>();
  const ordered: AugmentationName[] = [];
  while (emittedIds.size < blocks.size) {
    const ready: PlanBlock[] = [];
    for (const block of blocks.values()) {
      if (emittedIds.has(block.id)) continue;
      let allParentsDone = true;
      for (const parentId of block.parents) {
        if (!emittedIds.has(parentId)) {
          allParentsDone = false;
          break;
        }
      }
      if (allParentsDone) {
        ready.push(block);
      }
    }
    if (ready.length === 0) {
      // Defensive fallback if a cyclic dependency ever existed.
      for (const block of blocks.values()) {
        if (!emittedIds.has(block.id)) {
          ready.push(block);
        }
      }
    }
    ready.sort((a, b) => {
      const aZero = a.costSum === 0 ? 1 : 0;
      const bZero = b.costSum === 0 ? 1 : 0;
      if (aZero !== bZero) return aZero - bZero;
      if (b.priority !== a.priority) return b.priority - a.priority;
      return a.items[0].localeCompare(b.items[0]);
    });
    const chosen = ready[0];
    emittedIds.add(chosen.id);
    ordered.push(...chosen.items);
  }
  return ordered;
}

/**
 * Computes the optimal multi-augmentation purchase plan for unlocked, unowned, unqueued
 * unique augmentations (excluding NeuroFlux Governor) whose prerequisites are satisfied
 * either already or within the same unlocked batch.
 */
export function computeOptimalAugBatchPlan(
  augs: readonly AugmentationName[],
  faction: Faction,
  player: PlayerObject,
): OptimalAugBatchPlan {
  const available = getAvailableUniqueAugs(augs, player);
  const safePlayerMoney = getSafeMoney(player.money);
  if (available.length === 0) {
    return {
      count: 0,
      orderedNames: [],
      totalMoneyCost: 0,
      canAffordAll: true,
      shortfall: 0,
    };
  }

  const currentRep = getSafeRep(faction.playerReputation);
  const ownedOrQueued = getOwnedOrQueuedSet(player);

  // Shadows of Anarchy augmentations use permanent 7^k cost / 1.3^k rep scaling.
  if (faction.name === FactionName.ShadowsOfAnarchy) {
    const soaCandidates = available
      .filter((name) => soaAugmentationNames.includes(name))
      .sort((a, b) => {
        const augA = Augmentations[a];
        const augB = Augmentations[b];
        if (augB.baseCost !== augA.baseCost) return augB.baseCost - augA.baseCost;
        if (augA.baseRepRequirement !== augB.baseRepRequirement) {
          return augA.baseRepRequirement - augB.baseRepRequirement;
        }
        return a.localeCompare(b);
      });

    let soaCount = soaAugmentationNames.filter((name) => ownedOrQueued.has(name)).length;
    const orderedNames: AugmentationName[] = [];
    let totalMoneyCost = 0;
    const picked = new Set<AugmentationName>();

    for (const name of soaCandidates) {
      const aug = Augmentations[name];
      if (!aug.prereqs.every((pre) => ownedOrQueued.has(pre) || picked.has(pre))) {
        continue;
      }
      const stepRep = aug.baseRepRequirement * Math.pow(CONSTANTS.SoARepMult, soaCount);
      if (!Number.isFinite(stepRep) || currentRep < stepRep) {
        continue;
      }
      const stepCost = aug.baseCost * Math.pow(CONSTANTS.SoACostMult, soaCount);
      orderedNames.push(name);
      picked.add(name);
      totalMoneyCost += stepCost;
      soaCount += 1;
    }

    const canAffordAll = Number.isFinite(totalMoneyCost) && (totalMoneyCost === 0 || safePlayerMoney >= totalMoneyCost);
    const shortfall = !Number.isFinite(totalMoneyCost)
      ? Infinity
      : totalMoneyCost === 0
      ? 0
      : Math.max(0, totalMoneyCost - safePlayerMoney);

    return {
      count: orderedNames.length,
      orderedNames,
      totalMoneyCost,
      canAffordAll,
      shortfall,
    };
  }

  // Normal factions: filter to rep-unlocked augs whose prereqs are satisfiable in-batch.
  const repUnlocked = available.filter((name) => {
    const aug = Augmentations[name];
    if (!aug || soaAugmentationNames.includes(name)) {
      return false;
    }
    const repCost = getAugCostForPlayer(aug, player).repCost;
    return Number.isFinite(repCost) && currentRep >= repCost;
  });

  const satisfiable = new Set<AugmentationName>();
  let changed = true;
  while (changed) {
    changed = false;
    for (const name of repUnlocked) {
      if (satisfiable.has(name)) continue;
      const aug = Augmentations[name];
      if (aug.prereqs.every((pre) => ownedOrQueued.has(pre) || satisfiable.has(pre))) {
        satisfiable.add(name);
        changed = true;
      }
    }
  }

  if (satisfiable.size === 0) {
    return {
      count: 0,
      orderedNames: [],
      totalMoneyCost: 0,
      canAffordAll: true,
      shortfall: 0,
    };
  }

  // Lab augmentations do not increment the generic queued multiplier, so buy ready lab augs first.
  const orderedLabAugs: AugmentationName[] = [];
  const labInBatch = [...satisfiable].filter((name) => labAugmentationNames.includes(name));
  const pickedLab = new Set<AugmentationName>();
  let labProgress = true;
  while (labProgress && pickedLab.size < labInBatch.length) {
    labProgress = false;
    const readyLab = labInBatch
      .filter((name) => !pickedLab.has(name))
      .filter((name) => Augmentations[name].prereqs.every((pre) => ownedOrQueued.has(pre) || pickedLab.has(pre)))
      .sort((a, b) => Augmentations[b].baseCost - Augmentations[a].baseCost || a.localeCompare(b));
    if (readyLab.length > 0) {
      orderedLabAugs.push(readyLab[0]);
      pickedLab.add(readyLab[0]);
      labProgress = true;
    }
  }

  const normalAugs = [...satisfiable].filter((name) => !pickedLab.has(name));
  const baseMult = getPlayerBaseAugPriceMult(player);
  const unitCosts = new Map<AugmentationName, number>();
  for (const name of normalAugs) {
    const aug = Augmentations[name];
    unitCosts.set(name, multiplyCost(aug.baseCost, currentNodeMults.AugmentationMoneyCost));
  }

  const orderedNormalAugs = orderNormalAugsOptimally(normalAugs, unitCosts, baseMult);
  const orderedNames = [...orderedLabAugs, ...orderedNormalAugs];

  let normalQueuedCount = getPlayerNormalQueuedCount(player);
  let totalMoneyCost = 0;
  for (const name of orderedNames) {
    const aug = Augmentations[name];
    const stepCost = multiplyCost(
      aug.baseCost,
      currentNodeMults.AugmentationMoneyCost,
      Math.pow(baseMult, normalQueuedCount),
    );
    totalMoneyCost += stepCost;
    if (!labAugmentationNames.includes(name)) {
      normalQueuedCount += 1;
    }
  }

  const canAffordAll = Number.isFinite(totalMoneyCost) && (totalMoneyCost === 0 || safePlayerMoney >= totalMoneyCost);
  const shortfall = !Number.isFinite(totalMoneyCost)
    ? Infinity
    : totalMoneyCost === 0
    ? 0
    : Math.max(0, totalMoneyCost - safePlayerMoney);

  return {
    count: orderedNames.length,
    orderedNames,
    totalMoneyCost,
    canAffordAll,
    shortfall,
  };
}

/**
 * Returns structured reasons why `augName` cannot currently be purchased.
 */
export function getAugmentationBlockers(
  augName: AugmentationName,
  faction: Faction | undefined,
  player: PlayerObject,
  isSleeve = false,
  knownFactionsByAug?: ReadonlyMap<AugmentationName, readonly FactionName[]>,
): AugmentationBlockers {
  const aug = Augmentations[augName];
  if (!aug) {
    return { missingMoney: 0, missingRep: 0, missingPrereqs: [] };
  }

  const safeMoney = getSafeMoney(player.money);
  const augCosts = isSleeve ? { moneyCost: aug.baseCost, repCost: 0 } : getAugCostForPlayer(aug, player);

  let missingMoney = 0;
  if (augCosts.moneyCost !== 0) {
    if (!Number.isFinite(augCosts.moneyCost)) {
      missingMoney = Infinity;
    } else if (safeMoney < augCosts.moneyCost) {
      missingMoney = augCosts.moneyCost - safeMoney;
    }
  }

  let missingRep = 0;
  if (!isSleeve && faction) {
    const currentRep = getSafeRep(faction.playerReputation);
    if (!Number.isFinite(augCosts.repCost)) {
      missingRep = Infinity;
    } else if (currentRep < augCosts.repCost) {
      missingRep = augCosts.repCost - currentRep;
    }
  }

  const missingPrereqs: MissingPrereqBlocker[] = [];
  if (!isSleeve) {
    const ownedOrQueued = getOwnedOrQueuedSet(player);
    for (const prereqName of aug.prereqs) {
      if (!ownedOrQueued.has(prereqName)) {
        const knownFactions = knownFactionsByAug
          ? [...(knownFactionsByAug.get(prereqName) ?? [])]
          : getKnownFactionsOfferingAug(prereqName, player, faction?.name);
        missingPrereqs.push({
          name: prereqName,
          knownFactions,
        });
      }
    }
  }

  return { missingMoney, missingRep, missingPrereqs };
}

function computeSeriesCost(
  order: readonly AugmentationName[],
  unitCosts: ReadonlyMap<AugmentationName, number>,
  baseMult: number,
): number {
  let total = 0;
  let mult = 1;
  for (const name of order) {
    total += multiplyCost(unitCosts.get(name) ?? 0, mult);
    mult *= baseMult;
  }
  return total;
}

function getUnscaledUnitCost(aug: Augmentation, player: PlayerObject): number {
  if (aug.name === AugmentationName.NeuroFluxGovernor) {
    const levelMult = Math.pow(CONSTANTS.NeuroFluxGovernorLevelMult, getPlayerAugLevel(aug.name, player));
    return multiplyCost(aug.baseCost, levelMult, currentNodeMults.AugmentationMoneyCost);
  }
  return multiplyCost(aug.baseCost, currentNodeMults.AugmentationMoneyCost);
}

/**
 * Warns when purchasing `augName` immediately costs strictly more than following the
 * optimal topological batch order across all satisfiable rep-unlocked normal augmentations
 * at the same faction (unified with `computeOptimalAugBatchPlan`).
 */
export function getOutOfOrderPurchaseWarning(
  augName: AugmentationName,
  faction: Faction,
  allFactionAugs: readonly AugmentationName[],
  player: PlayerObject,
): OutOfOrderPurchaseWarning | null {
  if (
    faction.name === FactionName.ShadowsOfAnarchy ||
    soaAugmentationNames.includes(augName) ||
    labAugmentationNames.includes(augName)
  ) {
    return null;
  }

  const targetAug = Augmentations[augName];
  if (!targetAug) {
    return null;
  }

  const baseMult = getPlayerBaseAugPriceMult(player);
  if (!Number.isFinite(baseMult) || baseMult <= 1) {
    return null;
  }

  const ownedOrQueued = getOwnedOrQueuedSet(player);
  if (!targetAug.prereqs.every((pre) => ownedOrQueued.has(pre))) {
    return null;
  }

  const targetUnitCost = getUnscaledUnitCost(targetAug, player);
  if (!Number.isFinite(targetUnitCost)) {
    return null;
  }

  const currentRep = getSafeRep(faction.playerReputation);
  const available = getAvailableUniqueAugs(allFactionAugs, player);
  const repUnlocked = available.filter((name) => {
    const aug = Augmentations[name];
    if (!aug || soaAugmentationNames.includes(name) || labAugmentationNames.includes(name)) {
      return false;
    }
    const repCost = getAugCostForPlayer(aug, player).repCost;
    return Number.isFinite(repCost) && currentRep >= repCost;
  });

  // Compute satisfiable rep-unlocked normal batch S (same eligibility as computeOptimalAugBatchPlan).
  const satisfiable = new Set<AugmentationName>();
  let changed = true;
  while (changed) {
    changed = false;
    for (const name of repUnlocked) {
      if (satisfiable.has(name)) continue;
      const aug = Augmentations[name];
      if (aug.prereqs.every((pre) => ownedOrQueued.has(pre) || satisfiable.has(pre))) {
        satisfiable.add(name);
        changed = true;
      }
    }
  }

  // Comparison set C = S U {augName}
  const comparisonSet = new Set<AugmentationName>(satisfiable);
  comparisonSet.add(augName);
  if (comparisonSet.size <= 1) {
    return null;
  }

  const unitCosts = new Map<AugmentationName, number>();
  const comparisonNames: AugmentationName[] = [];
  for (const name of comparisonSet) {
    const aug = Augmentations[name];
    if (!aug) continue;
    const unitCost = getUnscaledUnitCost(aug, player);
    if (!Number.isFinite(unitCost)) {
      if (name === augName) return null;
      continue;
    }
    unitCosts.set(name, unitCost);
    comparisonNames.push(name);
  }

  if (comparisonNames.length <= 1 || !unitCosts.has(augName)) {
    return null;
  }

  const optimalOrder = orderNormalAugsOptimally(comparisonNames, unitCosts, baseMult);
  if (optimalOrder[0] === augName) {
    return null;
  }

  const remainingAfterTarget = comparisonNames.filter((name) => name !== augName);
  const forcedFirstOrder: AugmentationName[] = [
    augName,
    ...orderNormalAugsOptimally(remainingAfterTarget, unitCosts, baseMult),
  ];

  const optimalSeries = computeSeriesCost(optimalOrder, unitCosts, baseMult);
  const forcedFirstSeries = computeSeriesCost(forcedFirstOrder, unitCosts, baseMult);
  if (
    !Number.isFinite(optimalSeries) ||
    !Number.isFinite(forcedFirstSeries) ||
    forcedFirstSeries <= optimalSeries + 1e-6
  ) {
    return null;
  }

  const currentGenericMult = Math.pow(baseMult, getPlayerNormalQueuedCount(player));
  const estimatedExtraCost = (forcedFirstSeries - optimalSeries) * currentGenericMult;
  if (!Number.isFinite(estimatedExtraCost) || estimatedExtraCost <= 0) {
    return null;
  }

  const augOptimalIdx = optimalOrder.indexOf(augName);
  const pricierAugNames = (augOptimalIdx > 0 ? optimalOrder.slice(0, augOptimalIdx) : []).filter(
    (name) => (unitCosts.get(name) ?? 0) > 0,
  );
  if (pricierAugNames.length === 0) {
    return null;
  }

  return {
    pricierAugNames,
    estimatedExtraCost,
  };
}

/**
 * Preview of faction favor gains on install for all joined, non-banned factions with positive reputation.
 */
export function getInstallFavorPreview(player: PlayerObject): InstallFavorPreviewEntry[] {
  const favorToDonate = favorNeededToDonate();
  const entries: InstallFavorPreviewEntry[] = [];

  for (const factionName of player.factions) {
    const faction = Factions[factionName];
    if (!faction || faction.isBanned) {
      continue;
    }
    const rep = getSafeRep(faction.playerReputation);
    if (rep <= 0) {
      continue;
    }
    const currentFavor = Number.isFinite(faction.favor) && faction.favor > 0 ? faction.favor : 0;
    const projectedFavor = addRepToFavor(currentFavor, rep);
    const favorGain = Number.isFinite(projectedFavor) ? Math.max(0, projectedFavor - currentFavor) : 0;
    const unlocksDonations =
      Number.isFinite(favorToDonate) &&
      favorToDonate > 0 &&
      currentFavor < favorToDonate &&
      Number.isFinite(projectedFavor) &&
      projectedFavor >= favorToDonate &&
      faction.getInfo().offersWork() &&
      !player.hasGangWith(factionName);

    entries.push({
      factionName,
      currentFavor,
      projectedFavor,
      favorGain,
      unlocksDonations,
    });
  }

  entries.sort((a, b) => {
    if (a.unlocksDonations !== b.unlocksDonations) return a.unlocksDonations ? -1 : 1;
    if (b.favorGain !== a.favorGain) return b.favorGain - a.favorGain;
    return a.factionName.localeCompare(b.factionName);
  });

  return entries;
}

/**
 * Checks if the player can currently afford at least 1 more level of NeuroFlux Governor
 * from any joined, non-banned faction before resetting cash on install.
 */
export function getAffordableNfgBeforeReset(player: PlayerObject): AffordableNfgReminder | null {
  const nfgAug = Augmentations[AugmentationName.NeuroFluxGovernor];
  if (!nfgAug) {
    return null;
  }

  const { moneyCost, repCost } = getAugCostForPlayer(nfgAug, player);
  if (!Number.isFinite(moneyCost) || !Number.isFinite(repCost)) {
    return null;
  }

  const safeMoney = getSafeMoney(player.money);
  if (moneyCost > 0 && safeMoney < moneyCost) {
    return null;
  }

  let bestFaction: Faction | null = null;
  let bestRep = -1;

  for (const factionName of player.factions) {
    const faction = Factions[factionName];
    if (!faction || faction.isBanned) {
      continue;
    }
    if (!getFactionAugmentationsFiltered(faction).includes(AugmentationName.NeuroFluxGovernor)) {
      continue;
    }
    const rep = getSafeRep(faction.playerReputation);
    if (rep >= repCost && rep > bestRep) {
      bestRep = rep;
      bestFaction = faction;
    }
  }

  if (!bestFaction) {
    return null;
  }

  return {
    factionName: bestFaction.name,
    moneyCost,
    repCost,
    nextLevel: getPlayerAugLevel(AugmentationName.NeuroFluxGovernor, player) + 1,
  };
}
