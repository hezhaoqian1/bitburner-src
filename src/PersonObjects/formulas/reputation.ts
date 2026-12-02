import { CONSTANTS } from "../../Constants";
import { currentNodeMults } from "../../BitNode/BitNodeMultipliers";
import { calculateCurrentShareBonus } from "../../NetworkShare/Share";
import { Person as IPerson } from "@nsdefs";
import { calculateIntelligenceBonus } from "./intelligence";
import { Player } from "@player";

function safeNonNegativeSkill(skill: number): number {
  return Number.isFinite(skill) && skill > 0 ? skill : 0;
}

function safeNonNegativeMult(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function finalizeRepGain(raw: number): number {
  if (Number.isNaN(raw) || raw <= 0) {
    return 0;
  }
  return Number.isFinite(raw) ? raw : Number.MAX_VALUE;
}

function mult(favor: number): number {
  const favorMult = !Number.isFinite(favor) ? 1 : Math.max(0, 1 + favor / 100);
  const nodeMult = safeNonNegativeMult(currentNodeMults.FactionWorkRepGain);
  return favorMult > 0 && nodeMult > 0 ? favorMult * nodeMult : 0;
}

export function getHackingWorkRepGain(p: IPerson, favor: number): number {
  const factionRepMult = safeNonNegativeMult(p.mults.faction_rep);
  const favorNodeMult = mult(favor);
  if (factionRepMult <= 0 || favorNodeMult <= 0) {
    return 0;
  }
  const shareBonus = safeNonNegativeMult(calculateCurrentShareBonus());
  if (shareBonus <= 0) {
    return 0;
  }
  const hacking = safeNonNegativeSkill(p.skills.hacking);
  const intelligence = safeNonNegativeSkill(p.skills.intelligence);
  return finalizeRepGain(
    ((hacking + intelligence / 3 + getDarknetCharismaBonus(p, 0.1)) / CONSTANTS.MaxSkillLevel) *
      factionRepMult *
      calculateIntelligenceBonus(p.skills.intelligence, 1) *
      favorNodeMult *
      shareBonus,
  );
}

export function getFactionSecurityWorkRepGain(p: IPerson, favor: number): number {
  const factionRepMult = safeNonNegativeMult(p.mults.faction_rep);
  const favorNodeMult = mult(favor);
  if (factionRepMult <= 0 || favorNodeMult <= 0) {
    return 0;
  }
  const strength = safeNonNegativeSkill(p.skills.strength);
  const defense = safeNonNegativeSkill(p.skills.defense);
  const dexterity = safeNonNegativeSkill(p.skills.dexterity);
  const agility = safeNonNegativeSkill(p.skills.agility);
  const hacking = safeNonNegativeSkill(p.skills.hacking);
  const intelligence = safeNonNegativeSkill(p.skills.intelligence);
  const shareBonus = safeNonNegativeMult(calculateCurrentShareBonus());
  const t =
    (0.9 *
      (strength +
        defense +
        dexterity +
        agility +
        getDarknetCharismaBonus(p, 0.3) +
        (hacking + intelligence) * shareBonus)) /
    CONSTANTS.MaxSkillLevel /
    4.5;
  return finalizeRepGain(t * factionRepMult * favorNodeMult * calculateIntelligenceBonus(p.skills.intelligence, 1));
}

export function getFactionFieldWorkRepGain(p: IPerson, favor: number): number {
  const factionRepMult = safeNonNegativeMult(p.mults.faction_rep);
  const favorNodeMult = mult(favor);
  if (factionRepMult <= 0 || favorNodeMult <= 0) {
    return 0;
  }
  const strength = safeNonNegativeSkill(p.skills.strength);
  const defense = safeNonNegativeSkill(p.skills.defense);
  const dexterity = safeNonNegativeSkill(p.skills.dexterity);
  const agility = safeNonNegativeSkill(p.skills.agility);
  const charisma = safeNonNegativeSkill(p.skills.charisma);
  const hacking = safeNonNegativeSkill(p.skills.hacking);
  const intelligence = safeNonNegativeSkill(p.skills.intelligence);
  const shareBonus = safeNonNegativeMult(calculateCurrentShareBonus());
  const t =
    (0.9 *
      (strength +
        defense +
        dexterity +
        agility +
        charisma +
        (hacking + intelligence + getDarknetCharismaBonus(p, 0.3)) * shareBonus)) /
    CONSTANTS.MaxSkillLevel /
    5.5;
  return finalizeRepGain(t * factionRepMult * favorNodeMult * calculateIntelligenceBonus(p.skills.intelligence, 1));
}

function getDarknetCharismaBonus(p: IPerson, scalar = 1): number {
  if (Player.activeSourceFileLvl(15) >= 3) {
    const charisma = safeNonNegativeSkill(p.skills.charisma);
    const safeScalar = safeNonNegativeMult(scalar);
    return charisma > 0 && safeScalar > 0 ? charisma * safeScalar : 0;
  }
  return 0;
}
