import type { Bladeburner } from "../Bladeburner";
import type { Person } from "../../PersonObjects/Person";
import type { Availability, SuccessChanceParams } from "../Types";
import type { Skills as PersonSkills } from "../../PersonObjects/Skills";

import { BladeburnerConstants } from "../data/Constants";
import { calculateIntelligenceBonus } from "../../PersonObjects/formulas/intelligence";
import { BladeburnerMultName } from "../Enums";
import { getRecordKeys } from "../../Types/Record";
import { clampNumber } from "../../utils/helpers/clampNumber";

export interface ActionParams {
  desc: string;
  warning?: string;
  successScaling?: string;
  baseDifficulty?: number;
  rewardFac?: number;
  rankGain?: number;
  rankLoss?: number;
  hpLoss?: number;
  isStealth?: boolean;
  isKill?: boolean;
  weights?: PersonSkills;
  decays?: PersonSkills;
}

export abstract class ActionClass {
  desc = "";
  warning = "";
  successScaling = "";
  // For LevelableActions, the base difficulty can be increased based on action level
  baseDifficulty = 100;

  // All of these scale with level/difficulty
  rankGain = 0;
  rankLoss = 0;
  hpLoss = 0;

  // Action Category. Current categories are stealth and kill
  isStealth = false;
  isKill = false;

  // Weighting of each stat in determining action success rate
  weights: PersonSkills = {
    hacking: 1 / 7,
    strength: 1 / 7,
    defense: 1 / 7,
    dexterity: 1 / 7,
    agility: 1 / 7,
    charisma: 1 / 7,
    intelligence: 1 / 7,
  };
  // Diminishing returns of stats (stat ^ decay where 0 <= decay <= 1)
  decays: PersonSkills = {
    hacking: 0.9,
    strength: 0.9,
    defense: 0.9,
    dexterity: 0.9,
    agility: 0.9,
    charisma: 0.9,
    intelligence: 0.9,
  };

  constructor(params: ActionParams | null = null) {
    if (!params) return;
    this.desc = params.desc;
    if (params.warning) this.warning = params.warning;
    if (params.successScaling) this.successScaling = params.successScaling;
    if (params.baseDifficulty) this.baseDifficulty = params.baseDifficulty;

    if (params.rankGain) this.rankGain = params.rankGain;
    if (params.rankLoss) this.rankLoss = params.rankLoss;
    if (params.hpLoss) this.hpLoss = params.hpLoss;

    if (params.isStealth) this.isStealth = params.isStealth;
    if (params.isKill) this.isKill = params.isKill;

    if (params.weights) this.weights = params.weights;
    if (params.decays) this.decays = params.decays;
  }

  /** Tests for success. Should be called when an action has completed */
  attempt(bladeburner: Bladeburner, person: Person): boolean {
    return Math.random() < this.getSuccessChance(bladeburner, person);
  }

  // All the functions below are overwritten by certain subtypes of action, e.g. BlackOps ignore city stats
  getPopulationSuccessFactor(bladeburner: Bladeburner, { est }: SuccessChanceParams): number {
    const city = bladeburner.getCurrentCity();
    const pop = est ? city.popEst : city.pop;
    return Math.pow(pop / BladeburnerConstants.PopulationThreshold, BladeburnerConstants.PopulationExponent);
  }

  getChaosSuccessFactor(bladeburner: Bladeburner): number {
    const city = bladeburner.getCurrentCity();
    if (city.chaos > BladeburnerConstants.ChaosThreshold) {
      const diff = 1 + (city.chaos - BladeburnerConstants.ChaosThreshold);
      const mult = Math.pow(diff, 0.5);
      return mult;
    }

    return 1;
  }

  getActionTime(bladeburner: Bladeburner, person: Person): number {
    const difficulty = this.getDifficulty();
    let baseTime = difficulty / BladeburnerConstants.DifficultyToTimeFactor;
    const skillFac = bladeburner.getSkillMult(BladeburnerMultName.ActionTime); // Always < 1

    const effAgility = bladeburner.getEffectiveSkillLevel(person, "agility");
    const effDexterity = bladeburner.getEffectiveSkillLevel(person, "dexterity");
    const safeAgility = Number.isNaN(effAgility) ? Number.NaN : Math.max(0, effAgility);
    const safeDexterity = Number.isNaN(effDexterity) ? Number.NaN : Math.max(0, effDexterity);
    const statFac =
      0.5 *
      (Math.pow(safeAgility, BladeburnerConstants.EffAgiExponentialFactor) +
        Math.pow(safeDexterity, BladeburnerConstants.EffDexExponentialFactor) +
        safeAgility / BladeburnerConstants.EffAgiLinearFactor +
        safeDexterity / BladeburnerConstants.EffDexLinearFactor); // Always > 1

    const numerator = !Number.isFinite(skillFac) || skillFac <= 0 ? 0 : baseTime === 0 ? 0 : baseTime * skillFac;
    let adjustedTime: number;
    if (Number.isNaN(numerator) || Number.isNaN(statFac)) {
      adjustedTime = 1;
    } else if (statFac <= 0) {
      adjustedTime = numerator > 0 ? numerator : 1;
    } else if (!Number.isFinite(numerator) && !Number.isFinite(statFac)) {
      adjustedTime = 1;
    } else {
      adjustedTime = numerator / statFac;
    }
    baseTime = Math.max(1, Number.isNaN(adjustedTime) ? 1 : adjustedTime);

    return Math.ceil(baseTime * this.getActionTimePenalty());
  }

  getTeamSuccessBonus(__bladeburner: Bladeburner): number {
    return 1;
  }

  getActionTypeSkillSuccessBonus(__bladeburner: Bladeburner): number {
    return 1;
  }

  getAvailability(__bladeburner: Bladeburner): Availability {
    return { available: true };
  }

  getActionTimePenalty(): number {
    return 1;
  }

  getDifficulty(): number {
    return this.baseDifficulty;
  }

  getSuccessRange(bladeburner: Bladeburner, person: Person): [minChance: number, maxChance: number] {
    function clamp(x: number): number {
      return Math.max(0, Math.min(x, 1));
    }

    const est = this.getSuccessChance(bladeburner, person, { est: true });
    const real = this.getSuccessChance(bladeburner, person);
    const diff = Math.abs(real - est);
    let low = real - diff;
    let high = real + diff;
    const city = bladeburner.getCurrentCity();
    let r = city.pop / city.popEst;
    if (Number.isNaN(r)) {
      r = 0;
    }
    if (r < 1) {
      low *= r;
    } else {
      // We need to "clamp" r with "clampNumber" (not "clamp"), otherwise (high *= r) may be NaN. This happens when the
      // action is Raid, popEst=0, and comms=0.
      high *= clampNumber(r);
    }
    return [clamp(low), clamp(high)];
  }

  getSuccessChance(inst: Bladeburner, person: Person, { est }: SuccessChanceParams = { est: false }): number {
    const multiplyFactor = (value: number, factor: number): number => {
      if ((value === 0 || factor === 0) && !Number.isNaN(value) && !Number.isNaN(factor)) {
        return 0;
      }
      return value * factor;
    };

    let difficulty = this.getDifficulty();
    let competence = 0;
    for (const stat of getRecordKeys(person.skills)) {
      const weight = this.weights[stat];
      if (weight === 0) {
        continue;
      }
      competence += multiplyFactor(weight, Math.pow(inst.getEffectiveSkillLevel(person, stat), this.decays[stat]));
    }
    competence = multiplyFactor(competence, calculateIntelligenceBonus(person.skills.intelligence, 0.75));
    competence = multiplyFactor(competence, inst.calculateStaminaPenalty());

    competence = multiplyFactor(competence, this.getTeamSuccessBonus(inst));

    competence = multiplyFactor(competence, this.getPopulationSuccessFactor(inst, { est }));
    difficulty = multiplyFactor(difficulty, this.getChaosSuccessFactor(inst));

    // Factor skill multipliers into success chance
    competence = multiplyFactor(competence, inst.getSkillMult(BladeburnerMultName.SuccessChanceAll));
    competence = multiplyFactor(competence, this.getActionTypeSkillSuccessBonus(inst));
    if (this.isStealth) {
      competence = multiplyFactor(competence, inst.getSkillMult(BladeburnerMultName.SuccessChanceStealth));
    }
    if (this.isKill) {
      competence = multiplyFactor(competence, inst.getSkillMult(BladeburnerMultName.SuccessChanceKill));
    }

    // Augmentation multiplier
    competence = multiplyFactor(competence, person.mults.bladeburner_success_chance);

    if (isNaN(competence)) {
      throw new Error("Competence calculated as NaN in Action.getSuccessChance()");
    }
    if (competence <= 0) {
      return 0;
    }
    if (!Number.isFinite(difficulty)) {
      return 0;
    }
    if (difficulty <= 0) {
      return 1;
    }
    const chance = competence / difficulty;
    return Math.max(0, Math.min(1, Number.isNaN(chance) ? 0 : chance));
  }
}
