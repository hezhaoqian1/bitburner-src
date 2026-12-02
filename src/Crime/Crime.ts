import { CONSTANTS } from "../Constants";
import { Player } from "@player";
import { Person as IPerson } from "@nsdefs";
import { WorkerScript } from "../Netscript/WorkerScript";
import { CrimeType } from "@enums";
import { CrimeWork } from "../Work/CrimeWork";
import { calculateIntelligenceBonus } from "../PersonObjects/formulas/intelligence";
import { currentNodeMults } from "../BitNode/BitNodeMultipliers";

interface IConstructorParams {
  hacking_success_weight?: number;
  strength_success_weight?: number;
  defense_success_weight?: number;
  dexterity_success_weight?: number;
  agility_success_weight?: number;
  charisma_success_weight?: number;
  hacking_exp?: number;
  strength_exp?: number;
  defense_exp?: number;
  dexterity_exp?: number;
  agility_exp?: number;
  charisma_exp?: number;
  intelligence_exp?: number;

  kills?: number;
}

export class Crime {
  // Corresponding type, also the name of the crime.
  type: CrimeType;

  // Number representing the difficulty of the crime. Used for success chance calculations
  difficulty: number;

  // Amount of karma lost for SUCCESSFULLY committing this crime
  karma: number;

  // How many people die as a result of this crime
  kills: number;

  // How much money is given by the crime
  money: number;

  // Name of crime as it appears on work screen: "You are attempting..."
  workName: string;

  // Tooltip text in slums ui
  tooltipText: string;

  // Milliseconds it takes to attempt the crime
  time = 0;

  // Weighting factors that determine how stats affect the success rate of this crime
  hacking_success_weight = 0;
  strength_success_weight = 0;
  defense_success_weight = 0;
  dexterity_success_weight = 0;
  agility_success_weight = 0;
  charisma_success_weight = 0;

  // How much stat experience is granted by this crime
  hacking_exp = 0;
  strength_exp = 0;
  defense_exp = 0;
  dexterity_exp = 0;
  agility_exp = 0;
  charisma_exp = 0;
  intelligence_exp = 0;

  constructor(
    workName: string,
    tooltipText: string,
    type: CrimeType,
    time: number,
    money: number,
    difficulty: number,
    karma: number,
    params: IConstructorParams,
  ) {
    this.workName = workName;
    this.tooltipText = tooltipText;
    this.type = type;
    this.time = time;
    this.money = money;
    this.difficulty = difficulty;
    this.karma = karma;

    this.hacking_success_weight = params.hacking_success_weight ? params.hacking_success_weight : 0;
    this.strength_success_weight = params.strength_success_weight ? params.strength_success_weight : 0;
    this.defense_success_weight = params.defense_success_weight ? params.defense_success_weight : 0;
    this.dexterity_success_weight = params.dexterity_success_weight ? params.dexterity_success_weight : 0;
    this.agility_success_weight = params.agility_success_weight ? params.agility_success_weight : 0;
    this.charisma_success_weight = params.charisma_success_weight ? params.charisma_success_weight : 0;

    this.hacking_exp = params.hacking_exp ? params.hacking_exp : 0;
    this.strength_exp = params.strength_exp ? params.strength_exp : 0;
    this.defense_exp = params.defense_exp ? params.defense_exp : 0;
    this.dexterity_exp = params.dexterity_exp ? params.dexterity_exp : 0;
    this.agility_exp = params.agility_exp ? params.agility_exp : 0;
    this.charisma_exp = params.charisma_exp ? params.charisma_exp : 0;
    this.intelligence_exp = params.intelligence_exp ? params.intelligence_exp : 0;

    this.kills = params.kills ? params.kills : 0;
  }

  commit(div = 1, workerScript: WorkerScript | null = null): number {
    if (div <= 0) {
      div = 1;
    }
    Player.startWork(
      new CrimeWork({
        crimeType: this.type,
        singularity: workerScript !== null,
      }),
    );

    return this.time;
  }

  successRate(p: IPerson): number {
    const weightedTerm = (weight: number, skill: number): number => {
      if (!Number.isFinite(weight) || weight <= 0 || Number.isNaN(skill) || skill <= 0) {
        return 0;
      }
      const term = weight * skill;
      return Number.isNaN(term) ? 0 : term;
    };

    const rawChance: number =
      weightedTerm(this.hacking_success_weight, p.skills.hacking) +
      weightedTerm(this.strength_success_weight, p.skills.strength) +
      weightedTerm(this.defense_success_weight, p.skills.defense) +
      weightedTerm(this.dexterity_success_weight, p.skills.dexterity) +
      weightedTerm(this.agility_success_weight, p.skills.agility) +
      weightedTerm(this.charisma_success_weight, p.skills.charisma) +
      weightedTerm(CONSTANTS.IntelligenceCrimeWeight, p.skills.intelligence);

    if (Number.isNaN(rawChance) || rawChance <= 0) {
      return 0;
    }

    const crimeSuccessMult = p.mults.crime_success;
    const nodeMult = currentNodeMults.CrimeSuccessRate;
    const intBonus = calculateIntelligenceBonus(p.skills.intelligence, 1);
    if (
      !Number.isFinite(this.difficulty) ||
      Number.isNaN(crimeSuccessMult) ||
      crimeSuccessMult <= 0 ||
      Number.isNaN(nodeMult) ||
      nodeMult <= 0 ||
      !Number.isFinite(intBonus) ||
      intBonus <= 0
    ) {
      return 0;
    }
    if (this.difficulty <= 0) {
      return 1;
    }

    let chance: number = rawChance / CONSTANTS.MaxSkillLevel;
    chance /= this.difficulty;
    chance *= crimeSuccessMult;
    chance *= nodeMult;
    chance *= intBonus;

    if (Number.isNaN(chance) || chance <= 0) {
      return 0;
    }
    return Math.min(chance, 1);
  }
}
