import { Person as IPerson } from "@nsdefs";
import { CONSTANTS } from "../Constants";
import { JobName, JobField } from "@enums";
import type { Skills } from "../PersonObjects/Skills";

export interface CompanyPositionCtorParams {
  nextPosition: JobName | null;
  field: JobField;
  baseSalary: number;
  repMultiplier: number;
  applyText?: string;
  hiredText?: string;
  isPartTime?: boolean;
  isStartingJob?: boolean;

  reqdHacking?: number;
  reqdStrength?: number;
  reqdDefense?: number;
  reqdDexterity?: number;
  reqdAgility?: number;
  reqdCharisma?: number;
  reqdReputation?: number;

  hackingEffectiveness?: number;
  strengthEffectiveness?: number;
  defenseEffectiveness?: number;
  dexterityEffectiveness?: number;
  agilityEffectiveness?: number;
  charismaEffectiveness?: number;

  hackingExpGain?: number;
  strengthExpGain?: number;
  defenseExpGain?: number;
  dexterityExpGain?: number;
  agilityExpGain?: number;
  charismaExpGain?: number;
}

export class CompanyPosition {
  /** Position title */
  name: JobName;

  /** Field type of the position (software, it, business, etc) */
  field: JobField;

  /** Whether this position is shown in the job list even when the player does not satisfy its requirements */
  isStartingJob: boolean;

  /** Title of next position to be promoted to */
  nextPosition: JobName | null;

  /**
   * Base salary for this position ($ per 200ms game cycle)
   * Will be multiplier by a company-specific multiplier for final salary
   */
  baseSalary: number;

  /** Reputation multiplier */
  repMultiplier: number;

  /** Text to display when applying for this job */
  applyText: string;

  /** Text to display when receiving this job */
  hiredText: string;

  /** Whether this position is part-time */
  isPartTime: boolean;

  /** Required stats to earn this position */
  requiredAgility: number;
  requiredCharisma: number;
  requiredDefense: number;
  requiredDexterity: number;
  requiredHacking: number;
  requiredStrength: number;

  /** Required company reputation to earn this position */
  requiredReputation: number;

  /** Effectiveness of each stat time for job performance */
  hackingEffectiveness: number;
  strengthEffectiveness: number;
  defenseEffectiveness: number;
  dexterityEffectiveness: number;
  agilityEffectiveness: number;
  charismaEffectiveness: number;

  /** Experience gain for performing job (per 200ms game cycle) */
  hackingExpGain: number;
  strengthExpGain: number;
  defenseExpGain: number;
  dexterityExpGain: number;
  agilityExpGain: number;
  charismaExpGain: number;

  constructor(name: JobName, p: CompanyPositionCtorParams) {
    this.name = name;
    this.field = p.field;
    this.isStartingJob = p.isStartingJob ?? false;
    this.nextPosition = p.nextPosition;
    this.baseSalary = p.baseSalary;
    this.repMultiplier = p.repMultiplier;
    this.isPartTime = p.isPartTime ?? false;
    this.applyText = p.applyText ?? `Apply for ${this.name} Job`;
    this.hiredText = p.hiredText ?? `Congratulations, you are now employed as a ${this.name}`;

    this.requiredHacking = p.reqdHacking != null ? p.reqdHacking : 0;
    this.requiredStrength = p.reqdStrength != null ? p.reqdStrength : 0;
    this.requiredDefense = p.reqdDefense != null ? p.reqdDefense : 0;
    this.requiredDexterity = p.reqdDexterity != null ? p.reqdDexterity : 0;
    this.requiredAgility = p.reqdAgility != null ? p.reqdAgility : 0;
    this.requiredCharisma = p.reqdCharisma != null ? p.reqdCharisma : 0;
    this.requiredReputation = p.reqdReputation != null ? p.reqdReputation : 0;

    this.hackingEffectiveness = p.hackingEffectiveness != null ? p.hackingEffectiveness : 0;
    this.strengthEffectiveness = p.strengthEffectiveness != null ? p.strengthEffectiveness : 0;
    this.defenseEffectiveness = p.defenseEffectiveness != null ? p.defenseEffectiveness : 0;
    this.dexterityEffectiveness = p.dexterityEffectiveness != null ? p.dexterityEffectiveness : 0;
    this.agilityEffectiveness = p.agilityEffectiveness != null ? p.agilityEffectiveness : 0;
    this.charismaEffectiveness = p.charismaEffectiveness != null ? p.charismaEffectiveness : 0;

    if (
      Math.round(
        this.hackingEffectiveness +
          this.strengthEffectiveness +
          this.defenseEffectiveness +
          this.dexterityEffectiveness +
          this.agilityEffectiveness +
          this.charismaEffectiveness,
      ) !== 100
    ) {
      console.error(`CompanyPosition ${this.name} parameters do not sum to 100`);
    }

    this.hackingExpGain = p.hackingExpGain != null ? p.hackingExpGain : 0;
    this.strengthExpGain = p.strengthExpGain != null ? p.strengthExpGain : 0;
    this.defenseExpGain = p.defenseExpGain != null ? p.defenseExpGain : 0;
    this.dexterityExpGain = p.dexterityExpGain != null ? p.dexterityExpGain : 0;
    this.agilityExpGain = p.agilityExpGain != null ? p.agilityExpGain : 0;
    this.charismaExpGain = p.charismaExpGain != null ? p.charismaExpGain : 0;
  }

  requiredSkills(jobStatReqOffset: number): Skills {
    return {
      hacking: this.requiredHacking > 0 ? this.requiredHacking + jobStatReqOffset : 0,
      strength: this.requiredStrength > 0 ? this.requiredStrength + jobStatReqOffset : 0,
      defense: this.requiredDefense > 0 ? this.requiredDefense + jobStatReqOffset : 0,
      dexterity: this.requiredDexterity > 0 ? this.requiredDexterity + jobStatReqOffset : 0,
      agility: this.requiredAgility > 0 ? this.requiredAgility + jobStatReqOffset : 0,
      charisma: this.requiredCharisma > 0 ? this.requiredCharisma + jobStatReqOffset : 0,
      intelligence: 0,
    };
  }

  calculateJobPerformance(worker: IPerson): number {
    const weightedRatio = (effectiveness: number, skill: number): number => {
      if (!Number.isFinite(effectiveness) || effectiveness <= 0 || !Number.isFinite(skill) || skill <= 0) {
        return 0;
      }
      return (effectiveness * skill) / CONSTANTS.MaxSkillLevel;
    };

    const hackRatio: number = weightedRatio(this.hackingEffectiveness, worker.skills.hacking);
    const strRatio: number = weightedRatio(this.strengthEffectiveness, worker.skills.strength);
    const defRatio: number = weightedRatio(this.defenseEffectiveness, worker.skills.defense);
    const dexRatio: number = weightedRatio(this.dexterityEffectiveness, worker.skills.dexterity);
    const agiRatio: number = weightedRatio(this.agilityEffectiveness, worker.skills.agility);
    const chaRatio: number = weightedRatio(this.charismaEffectiveness, worker.skills.charisma);

    const safeRepMult = Number.isFinite(this.repMultiplier) && this.repMultiplier > 0 ? this.repMultiplier : 0;
    let reputationGain: number =
      safeRepMult > 0 ? (safeRepMult * (hackRatio + strRatio + defRatio + dexRatio + agiRatio + chaRatio)) / 100 : 0;
    if (!Number.isFinite(reputationGain) || reputationGain < 0) {
      reputationGain = reputationGain === Number.POSITIVE_INFINITY ? Number.MAX_VALUE : 0;
    }

    const intGain =
      Number.isFinite(worker.skills.intelligence) && worker.skills.intelligence > 0
        ? worker.skills.intelligence / CONSTANTS.MaxSkillLevel
        : 0;
    const total = reputationGain + intGain;
    return Number.isFinite(total) ? total : Number.MAX_VALUE;
  }
}
