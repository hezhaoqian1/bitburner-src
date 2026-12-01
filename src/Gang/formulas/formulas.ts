import { currentNodeMults } from "../../BitNode/BitNodeMultipliers";
import { GangMember } from "../GangMember";
import { GangMemberTask } from "../GangMemberTask";
import { GangConstants } from "../data/Constants";

export interface FormulaGang {
  respect: number;
  territory: number;
  wantedLevel: number;
}

export function calculateWantedPenalty(gang: FormulaGang): number {
  const { respect, wantedLevel } = gang;
  if (
    typeof respect !== "number" ||
    typeof wantedLevel !== "number" ||
    Number.isNaN(respect) ||
    Number.isNaN(wantedLevel)
  ) {
    return 0;
  }
  const safeRespect = Math.max(0, respect);
  const safeWantedLevel = Math.max(0, wantedLevel);
  if (safeRespect === 0) {
    return 0;
  }
  if (!Number.isFinite(safeRespect)) {
    return Number.isFinite(safeWantedLevel) ? 1 : 0.5;
  }
  if (!Number.isFinite(safeWantedLevel)) {
    return 0;
  }
  const denom = safeRespect + safeWantedLevel;
  if (!Number.isFinite(denom)) {
    const halfRespect = safeRespect / 2;
    const halfWanted = safeWantedLevel / 2;
    return halfRespect / (halfRespect + halfWanted);
  }
  return safeRespect / denom;
}

export function calculateRespectGain(gang: FormulaGang, member: GangMember, task: GangMemberTask): number {
  if (!task.territory || typeof task.territory !== "object") return 0;
  if (!Number.isFinite(task.baseRespect) || task.baseRespect <= 0) return 0;
  let statWeight =
    (task.hackWeight / 100) * member.hack +
    (task.strWeight / 100) * member.str +
    (task.defWeight / 100) * member.def +
    (task.dexWeight / 100) * member.dex +
    (task.agiWeight / 100) * member.agi +
    (task.chaWeight / 100) * member.cha;
  statWeight -= 4 * task.difficulty;
  if (!Number.isFinite(statWeight) || statWeight <= 0) return 0;
  if (!Number.isFinite(gang.territory) || gang.territory < 0) return 0;
  if (!Number.isFinite(task.territory.respect)) return 0;
  const territoryMult = Math.max(0.005, Math.pow(gang.territory * 100, task.territory.respect) / 100);
  const territoryPenalty = (0.2 * gang.territory + 0.8) * currentNodeMults.GangSoftcap;
  if (!Number.isFinite(territoryMult) || territoryMult <= 0) return 0;
  if (!Number.isFinite(territoryPenalty) || territoryPenalty <= 0) return 0;
  const respectMult = calculateWantedPenalty(gang);
  const base = 11 * task.baseRespect * statWeight * territoryMult * respectMult;
  if (!Number.isFinite(base) || base <= 0) return 0;
  const res = Math.pow(base, territoryPenalty);
  return Number.isNaN(res) ? 0 : res;
}

export function calculateReputationGain(respectGain: number, favor: number, factionRepMult: number): number {
  if (
    !Number.isFinite(respectGain) ||
    respectGain <= 0 ||
    !Number.isFinite(factionRepMult) ||
    factionRepMult <= 0 ||
    !Number.isFinite(favor)
  ) {
    return 0;
  }
  const favorMult = Math.max(0, 1 + favor / 100);
  return (factionRepMult * respectGain * favorMult) / GangConstants.GangRespectToReputationRatio;
}

export function calculateWantedLevelGain(gang: FormulaGang, member: GangMember, task: GangMemberTask): number {
  if (!task.territory || typeof task.territory !== "object") return 0;
  if (!Number.isFinite(task.baseWanted) || task.baseWanted === 0) return 0;
  let statWeight =
    (task.hackWeight / 100) * member.hack +
    (task.strWeight / 100) * member.str +
    (task.defWeight / 100) * member.def +
    (task.dexWeight / 100) * member.dex +
    (task.agiWeight / 100) * member.agi +
    (task.chaWeight / 100) * member.cha;
  statWeight -= 3.5 * task.difficulty;
  if (!Number.isFinite(statWeight) || statWeight <= 0) return 0;
  if (!Number.isFinite(gang.territory) || gang.territory < 0) return 0;
  if (!Number.isFinite(task.territory.wanted)) return 0;
  const territoryMult = Math.max(0.005, Math.pow(gang.territory * 100, task.territory.wanted) / 100);
  if (!Number.isFinite(territoryMult) || territoryMult <= 0) return 0;
  if (task.baseWanted < 0) {
    return 0.4 * task.baseWanted * statWeight * territoryMult;
  }
  const calc = (7 * task.baseWanted) / Math.pow(3 * statWeight * territoryMult, 0.8);

  // Put an arbitrary cap on this to prevent wanted level from rising too fast if the
  // denominator is very small. Might want to rethink formula later
  return Number.isNaN(calc) ? 0 : Math.min(100, calc);
}

export function calculateMoneyGain(gang: FormulaGang, member: GangMember, task: GangMemberTask): number {
  if (!task.territory || typeof task.territory !== "object") return 0;
  if (!Number.isFinite(task.baseMoney) || task.baseMoney <= 0) return 0;
  let statWeight =
    (task.hackWeight / 100) * member.hack +
    (task.strWeight / 100) * member.str +
    (task.defWeight / 100) * member.def +
    (task.dexWeight / 100) * member.dex +
    (task.agiWeight / 100) * member.agi +
    (task.chaWeight / 100) * member.cha;

  statWeight -= 3.2 * task.difficulty;
  if (!Number.isFinite(statWeight) || statWeight <= 0) return 0;
  if (!Number.isFinite(gang.territory) || gang.territory < 0) return 0;
  if (!Number.isFinite(task.territory.money)) return 0;
  const territoryMult = Math.max(0.005, Math.pow(gang.territory * 100, task.territory.money) / 100);
  if (!Number.isFinite(territoryMult) || territoryMult <= 0) return 0;
  const respectMult = calculateWantedPenalty(gang);
  const territoryPenalty = (0.2 * gang.territory + 0.8) * currentNodeMults.GangSoftcap;
  if (!Number.isFinite(territoryPenalty) || territoryPenalty <= 0) return 0;
  const base = 5 * task.baseMoney * statWeight * territoryMult * respectMult;
  if (!Number.isFinite(base) || base <= 0) return 0;
  const res = Math.pow(base, territoryPenalty);
  return Number.isNaN(res) ? 0 : res;
}

export function calculateAscensionPointsGain(exp: number): number {
  return Math.max(exp - 1000, 0);
}

export function calculateAscensionMult(points: number): number {
  if (points === Infinity) {
    return Infinity;
  }
  if (!Number.isFinite(points) || points <= 0) {
    return 1;
  }
  return Math.max(Math.pow(points / 2000, 0.5), 1);
}
