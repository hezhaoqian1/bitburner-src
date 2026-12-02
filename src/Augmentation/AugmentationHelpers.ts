import { Augmentation } from "./Augmentation";
import { Augmentations } from "./Augmentations";
import { PlayerOwnedAugmentation } from "./PlayerOwnedAugmentation";
import { AugmentationName } from "@enums";

import { CONSTANTS } from "../Constants";
import { Player } from "@player";
import type { Multipliers } from "@nsdefs";
import { prestigeAugmentation } from "../Prestige";

import { FactionName } from "@enums";
import { Factions } from "../Faction/Factions";

import { dialogBoxCreate } from "../ui/React/DialogBox";
import { Page, Router } from "../ui/Router";
import { defaultMultipliers, mergeMultipliers } from "../PersonObjects/Multipliers";
import { currentNodeMults } from "../BitNode/BitNodeMultipliers";
import { prestigeWorkerScripts } from "../NetscriptWorker";
import { romanNumeralEncoder } from "../DarkNet/utils/romanNumeral";

export const soaAugmentationNames = [
  AugmentationName.BeautyOfAphrodite,
  AugmentationName.ChaosOfDionysus,
  AugmentationName.FloodOfPoseidon,
  AugmentationName.HuntOfArtemis,
  AugmentationName.KnowledgeOfApollo,
  AugmentationName.MightOfAres,
  AugmentationName.TrickeryOfHermes,
  AugmentationName.WKSharmonizer,
  AugmentationName.WisdomOfAthena,
];

export const labAugmentationNames = [
  AugmentationName.TheBrokenWings,
  AugmentationName.TheBoots,
  AugmentationName.TheStaff,
  AugmentationName.TheHammer,
  AugmentationName.TheLaw,
  AugmentationName.TheSword,
  AugmentationName.TheThread,
];

export function getBaseAugmentationPriceMultiplier(): number {
  return CONSTANTS.MultipleAugMultiplier * [1, 0.96, 0.94, 0.93][Player.activeSourceFileLvl(11)];
}
export function getGenericAugmentationPriceMultiplier(): number {
  const queuedNormalAugmentationList = Player.queuedAugmentations.filter((augmentation) => {
    return !soaAugmentationNames.includes(augmentation.name) && !labAugmentationNames.includes(augmentation.name);
  });
  return Math.pow(getBaseAugmentationPriceMultiplier(), queuedNormalAugmentationList.length);
}

// When effectOnly == true, the augmentation is not actually added to the
// Player, only its effect is added to their mults.
export function applyAugmentation(aug: PlayerOwnedAugmentation, effectOnly = false): void {
  let previousLevel = 0;
  if (!effectOnly) {
    // Scan all matching entries to compute max valid installed level and collapse any duplicates.
    let firstMatchIndex = -1;
    for (let i = 0; i < Player.augmentations.length; ++i) {
      const pAug = Player.augmentations[i];
      if (pAug.name !== aug.name) continue;
      if (firstMatchIndex === -1) {
        firstMatchIndex = i;
      }
      if (Number.isInteger(pAug.level) && pAug.level >= 1 && pAug.level > previousLevel) {
        previousLevel = pAug.level;
      }
    }
    if (aug.level <= previousLevel) {
      if (firstMatchIndex !== -1) {
        Player.augmentations[firstMatchIndex].level = previousLevel;
        for (let i = Player.augmentations.length - 1; i > firstMatchIndex; --i) {
          if (Player.augmentations[i].name === aug.name) {
            Player.augmentations.splice(i, 1);
          }
        }
      }
      return;
    }
    if (firstMatchIndex !== -1) {
      Player.augmentations[firstMatchIndex].level = aug.level;
      for (let i = Player.augmentations.length - 1; i > firstMatchIndex; --i) {
        if (Player.augmentations[i].name === aug.name) {
          Player.augmentations.splice(i, 1);
        }
      }
    } else {
      const ownedAug = new PlayerOwnedAugmentation(aug.name);
      ownedAug.level = aug.level;
      Player.augmentations.push(ownedAug);
    }
  }

  // Apply multipliers
  updateMultipliers(Player.mults, aug, previousLevel);

  // Special logic for Congruity Implant
  if (aug.name === AugmentationName.CongruityImplant && !effectOnly) {
    Player.entropy = 0;
    // This ends up recursively calling this function, but with
    // effectOnly=true, so it doesn't loop. However, it does mean it's
    // important that everything is in the proper state by this point.
    Player.applyEntropy(Player.entropy);
  }

  // CotMG is unavailable after accepting any other aug
  if (
    !Player.factions.includes(FactionName.ChurchOfTheMachineGod) &&
    !Player.hasAugmentation(AugmentationName.StaneksGift1, true) &&
    aug.name !== AugmentationName.NeuroFluxGovernor &&
    aug.name !== AugmentationName.StaneksGift1
  ) {
    const cotmg = Factions[FactionName.ChurchOfTheMachineGod];
    cotmg.isBanned = true;
    cotmg.alreadyInvited = false;
    Player.factionInvitations = Player.factionInvitations.filter(
      (facName) => facName !== FactionName.ChurchOfTheMachineGod,
    );
  }

  // Recalculate skill levels after applying multipliers.
  Player.updateSkillLevels();
}

// Update the multipliers in "mults" from previousLevel to aug.level. This should be used in most cases
// instead of mergeMultipliers, since it handles special cases like NFG uniformly. (It works for both
// queued and installed augs.)
export function updateMultipliers(mults: Multipliers, aug: PlayerOwnedAugmentation, previousLevel: number): void {
  if (aug.level <= previousLevel) {
    throw new Error(`Trying to downlevel/relevel aug ${aug.name} from ${previousLevel} to ${aug.level}!`);
  }
  if (
    aug.name !== AugmentationName.NeuroFluxGovernor &&
    aug.name !== AugmentationName.TheThread &&
    (aug.level !== 1 || previousLevel !== 0)
  ) {
    throw new Error(`Unexpected levels for ${aug.name}: Leveling ${previousLevel} to ${aug.level}!`);
  }
  for (let i = previousLevel; i < aug.level; ++i) {
    const augMults =
      aug.name === AugmentationName.TheThread ? getThreadAugmentMults(i + 1, i) : Augmentations[aug.name].mults;
    mergeMultipliers(mults, augMults);
  }
}

export function installAugmentations(force?: boolean): boolean {
  if (Player.queuedAugmentations.length == 0 && !force) {
    dialogBoxCreate("You have not purchased any Augmentations to install!");
    return false;
  }

  // We must kill all scripts before installing augmentations.
  prestigeWorkerScripts();

  const validQueuedAugs: PlayerOwnedAugmentation[] = [];
  const levels = new Map<AugmentationName, number>();
  for (const installed of Player.augmentations) {
    if (!Augmentations[installed.name] || !Number.isInteger(installed.level) || installed.level < 1) continue;
    levels.set(installed.name, Math.max(levels.get(installed.name) ?? 0, installed.level));
  }
  for (const ownedAug of Player.queuedAugmentations) {
    const aug = Augmentations[ownedAug.name];
    if (aug == null) {
      console.error(`Invalid augmentation: ${ownedAug.name}`);
      continue;
    }
    const isRepeatable =
      ownedAug.name === AugmentationName.NeuroFluxGovernor || ownedAug.name === AugmentationName.TheThread;
    const currentLevel = levels.get(ownedAug.name) ?? 0;
    if (
      !Number.isInteger(ownedAug.level) ||
      ownedAug.level <= currentLevel ||
      (!isRepeatable && (currentLevel !== 0 || ownedAug.level !== 1))
    ) {
      continue;
    }
    levels.set(ownedAug.name, ownedAug.level);
    validQueuedAugs.push(ownedAug);
  }

  let augmentationList = "";
  const nfgIndex = validQueuedAugs.findLastIndex((aug) => aug.name === AugmentationName.NeuroFluxGovernor);
  for (let i = 0; i < validQueuedAugs.length; ++i) {
    const ownedAug = validQueuedAugs[i];
    const aug = Augmentations[ownedAug.name];

    applyAugmentation(ownedAug);
    if (ownedAug.name === AugmentationName.NeuroFluxGovernor && i !== nfgIndex) continue;

    let level = "";
    if (ownedAug.name === AugmentationName.NeuroFluxGovernor) {
      level = ` - ${ownedAug.level}`;
    } else if (ownedAug.name === AugmentationName.TheThread) {
      level = ` ${romanNumeralEncoder(ownedAug.level)}`;
    }
    augmentationList += aug.name + level + "\n";
  }
  Player.queuedAugmentations = [];
  if (!force && augmentationList !== "") {
    dialogBoxCreate(
      "You slowly drift to sleep as scientists put you under in order " +
        "to install the following Augmentations:\n" +
        augmentationList +
        "\nYou wake up in your home... you feel different...",
    );
  }
  prestigeAugmentation();
  Router.toPage(Page.Terminal);
  return true;
}

export function isRepeatableAug(aug: Augmentation | string): boolean {
  const augName = typeof aug === "string" ? aug : aug.name;
  return augName === AugmentationName.NeuroFluxGovernor;
}

export interface AugmentationCosts {
  moneyCost: number;
  repCost: number;
}

/** Get the current level (installed + queued) of an augmentation before buying. */
export function getAugLevel(aug: Augmentation): number {
  let level = 0;
  for (const pAug of Player.augmentations) {
    if (pAug.name === aug.name && Number.isInteger(pAug.level) && pAug.level > level) {
      level = pAug.level;
    }
  }
  for (const pAug of Player.queuedAugmentations) {
    if (pAug.name === aug.name && Number.isInteger(pAug.level) && pAug.level > level) {
      level = pAug.level;
    }
  }
  return level;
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

export function getAugCost(aug: Augmentation): AugmentationCosts {
  let moneyCost = aug.baseCost;
  let repCost = aug.baseRepRequirement;

  switch (aug.name) {
    // Special cost for NFG
    case AugmentationName.NeuroFluxGovernor: {
      const multiplier = Math.pow(CONSTANTS.NeuroFluxGovernorLevelMult, getAugLevel(aug));
      repCost = multiplyCost(aug.baseRepRequirement, multiplier, currentNodeMults.AugmentationRepCost);
      moneyCost = multiplyCost(
        aug.baseCost,
        multiplier,
        currentNodeMults.AugmentationMoneyCost,
        getGenericAugmentationPriceMultiplier(),
      );
      break;
    }
    // SOA Augments use a unique cost method
    case AugmentationName.BeautyOfAphrodite:
    case AugmentationName.ChaosOfDionysus:
    case AugmentationName.FloodOfPoseidon:
    case AugmentationName.HuntOfArtemis:
    case AugmentationName.KnowledgeOfApollo:
    case AugmentationName.MightOfAres:
    case AugmentationName.TrickeryOfHermes:
    case AugmentationName.WKSharmonizer:
    case AugmentationName.WisdomOfAthena: {
      const soaAugCount = soaAugmentationNames.filter((augName) => Player.hasAugmentation(augName)).length;
      moneyCost = multiplyCost(aug.baseCost, Math.pow(CONSTANTS.SoACostMult, soaAugCount));
      repCost = multiplyCost(aug.baseRepRequirement, Math.pow(CONSTANTS.SoARepMult, soaAugCount));
      break;
    }
    // Standard cost
    default:
      moneyCost = multiplyCost(
        aug.baseCost,
        getGenericAugmentationPriceMultiplier(),
        currentNodeMults.AugmentationMoneyCost,
      );
      repCost = multiplyCost(aug.baseRepRequirement, currentNodeMults.AugmentationRepCost);
  }
  return { moneyCost, repCost };
}

export function getThreadAugmentMults(level = 1, previousLevel = 0): Multipliers {
  const mult = (1 + 0.01 * level) / (1 + 0.01 * previousLevel);
  // These mults are chosen to match NFG. They are explicitly *not* all the multipliers that exist,
  // and shouldn't be switched to something like scaleMults() which would apply across everything.
  return {
    ...defaultMultipliers(),
    hacking_chance: mult,
    hacking_speed: mult,
    hacking_money: mult,
    hacking_grow: mult,
    hacking: mult,
    strength: mult,
    defense: mult,
    dexterity: mult,
    agility: mult,
    charisma: mult,
    hacking_exp: mult,
    strength_exp: mult,
    defense_exp: mult,
    dexterity_exp: mult,
    agility_exp: mult,
    charisma_exp: mult,
    company_rep: mult,
    faction_rep: mult,
    crime_money: mult,
    crime_success: mult,
    dnet_money: mult,
    hacknet_node_money: mult,
    hacknet_node_purchase_cost: 1 / mult,
    hacknet_node_ram_cost: 1 / mult,
    hacknet_node_core_cost: 1 / mult,
    hacknet_node_level_cost: 1 / mult,
    work_money: mult,
  };
}
