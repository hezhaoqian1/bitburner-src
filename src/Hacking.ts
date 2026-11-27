import { currentNodeMults } from "./BitNode/BitNodeMultipliers";
import { Person as IPerson } from "@nsdefs";
import { calculateIntelligenceBonus } from "./PersonObjects/formulas/intelligence";
import { Server as IServer } from "@nsdefs";
import { clampNumber } from "./utils/helpers/clampNumber";
import { DarknetServer } from "./Server/DarknetServer";

/** Returns the chance the person has to successfully hack a server */
export function calculateHackingChance(server: IServer, person: IPerson): number {
  const hackDifficulty = server.hackDifficulty ?? 100;
  const requiredHackingSkill = server.requiredHackingSkill ?? 1e9;
  // Unrooted or unhackable server
  if (
    !server.hasAdminRights ||
    !Number.isFinite(hackDifficulty) ||
    hackDifficulty >= 100 ||
    !Number.isFinite(requiredHackingSkill) ||
    typeof person.skills.hacking !== "number" ||
    Number.isNaN(person.skills.hacking)
  ) {
    return 0;
  }
  const hackFactor = 1.75;
  const difficultyMult = (100 - hackDifficulty) / 100;
  const skillMult = clampNumber(hackFactor * person.skills.hacking, 1);
  const skillChance = (skillMult - requiredHackingSkill) / skillMult;
  const chance =
    skillChance *
    difficultyMult *
    person.mults.hacking_chance *
    calculateIntelligenceBonus(person.skills.intelligence, 1);
  if (Number.isNaN(chance)) return 0;
  return clampNumber(chance, 0, 1);
}

/**
 * Returns the amount of hacking experience the person will gain upon
 * successfully hacking a server
 */
export function calculateHackingExpGain(server: IServer, person: IPerson): number {
  const baseDifficulty = server.baseDifficulty;
  if (typeof baseDifficulty !== "number" || !Number.isFinite(baseDifficulty) || baseDifficulty <= 0) return 0;
  const baseExpGain = 3;
  const diffFactor = 0.3;
  let expGain = baseExpGain;
  expGain += baseDifficulty * diffFactor;
  const result = expGain * person.mults.hacking_exp * currentNodeMults.HackExpGain;
  if (!Number.isFinite(result) || result < 0) return 0;
  return result;
}

/**
 * Returns the percentage of money that will be stolen from a server if
 * it is successfully hacked (returns the decimal form, not the actual percent value)
 */
export function calculatePercentMoneyHacked(server: IServer, person: IPerson): number {
  const hackDifficulty = server.hackDifficulty ?? 100;
  if (!Number.isFinite(hackDifficulty) || hackDifficulty >= 100) return 0;
  const requiredHackingSkill = server.requiredHackingSkill ?? 1e9;
  if (!Number.isFinite(requiredHackingSkill) || !Number.isFinite(person.skills.hacking) || person.skills.hacking <= 0) {
    return 0;
  }
  // Adjust if needed for balancing. This is the divisor for the final calculation
  const balanceFactor = 240;

  const difficultyMult = (100 - hackDifficulty) / 100;
  const skillMult = (person.skills.hacking - (requiredHackingSkill - 1)) / person.skills.hacking;
  const percentMoneyHacked =
    (difficultyMult * skillMult * person.mults.hacking_money * currentNodeMults.ScriptHackMoney) / balanceFactor;
  if (Number.isNaN(percentMoneyHacked)) return 0;

  return Math.min(1, Math.max(percentMoneyHacked, 0));
}

/** Returns time it takes to complete a hack on a server, in seconds */
export function calculateHackingTime(server: IServer, person: IPerson): number {
  if (server instanceof DarknetServer) return 16;
  const { hackDifficulty, requiredHackingSkill } = server;
  if (
    typeof hackDifficulty !== "number" ||
    typeof requiredHackingSkill !== "number" ||
    !Number.isFinite(hackDifficulty) ||
    !Number.isFinite(requiredHackingSkill)
  ) {
    return Infinity;
  }
  const baseDiff = 500;
  const baseSkill = 50;
  const diffFactor = 2.5;
  if (!Number.isFinite(person.skills.hacking) || person.skills.hacking + baseSkill <= 0) return Infinity;
  const difficultyMult = requiredHackingSkill * hackDifficulty;

  let skillFactor = diffFactor * difficultyMult + baseDiff;
  skillFactor /= person.skills.hacking + baseSkill;

  const speedMult =
    person.mults.hacking_speed *
    currentNodeMults.HackingSpeedMultiplier *
    calculateIntelligenceBonus(person.skills.intelligence, 1);
  if (!Number.isFinite(speedMult) || speedMult <= 0) return Infinity;

  const hackTimeMultiplier = 5;
  const hackingTime = (hackTimeMultiplier * skillFactor) / speedMult;
  if (!Number.isFinite(hackingTime) || hackingTime < 0) return Infinity;

  return hackingTime;
}

/** Returns time it takes to complete a grow operation on a server, in seconds */
export function calculateGrowTime(server: IServer, person: IPerson): number {
  const growTimeMultiplier = 3.2; // Relative to hacking time. 16/5 = 3.2

  return growTimeMultiplier * calculateHackingTime(server, person);
}

/** Returns time it takes to complete a weaken operation on a server, in seconds */
export function calculateWeakenTime(server: IServer, person: IPerson): number {
  const weakenTimeMultiplier = 4; // Relative to hacking time

  return weakenTimeMultiplier * calculateHackingTime(server, person);
}
