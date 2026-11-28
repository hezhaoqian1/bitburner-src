import { Player } from "@player";
import { clampNumber } from "../../utils/helpers/clampNumber";

export const MaxDifficultyForInfiltration = 3.5;
// Maximum valid ECMAScript Date timestamp (ms since Unix epoch).
export const MaxValidTimestamp = 8.64e15;
// This value is typically denoted "lambda," and is the instantaneous rate of decay.
const DecayRate = -2e-5;
// This is the scalar for how much each floor completed affects the rewards for infiltration.
const MarketDemandFactor = 1e-3;

export const InfiltrationStateDefault = {
  lastChangeTimestamp: 0,
  floors: 0,
};
// Tracks an exponential moving average of number of successful infiltrations performed,
// which decays back to 0. This state is only updated after a successful infil.
export const InfiltrationState = { ...InfiltrationStateDefault };

function calculateCurrentInfilFloors(timestamp: number): number {
  const currentFloors = InfiltrationState.floors;
  if (!Number.isFinite(currentFloors) || currentFloors <= 0) {
    return 0;
  }
  const delta = timestamp - InfiltrationState.lastChangeTimestamp;
  if (Number.isNaN(delta) || delta <= 0) {
    return currentFloors;
  }
  return currentFloors * Math.exp(DecayRate * delta);
}

// Calculates the infiltration reward multiplier based on how many and how recent other infiltrations were completed.
// Each infiltration completed reduces the demand for corporate espionage data for a little while, thus affecting the
// market demand.
export function calculateMarketDemandMultiplier(timestamp: number, clamp = true): number {
  const floors = calculateCurrentInfilFloors(timestamp);
  // A parabola is chosen because it is easy to analyze and tune. The constant
  // is a tuning factor, which primarily adjusts what the optimum rate of
  // auto-infil is, and thus how good auto-infil is. The optimum
  // marketDemandMultiplier will be 2/3 regardless of this constant.
  const marketDemandMultiplier = 1 - MarketDemandFactor * floors * floors;

  return clampNumber(marketDemandMultiplier, clamp ? 0 : -Number.MAX_VALUE, 1);
}

export function decreaseMarketDemandMultiplier(timestamp: number, floors: number) {
  if (
    !Number.isFinite(timestamp) ||
    timestamp < 0 ||
    timestamp > MaxValidTimestamp ||
    !Number.isFinite(floors) ||
    floors < 0
  ) {
    return;
  }
  const nextFloors = calculateCurrentInfilFloors(timestamp) + floors;
  InfiltrationState.floors = !Number.isFinite(nextFloors) ? Number.MAX_VALUE : nextFloors === 0 ? 0 : nextFloors;
  InfiltrationState.lastChangeTimestamp = timestamp === 0 ? 0 : timestamp;
}

function calculateRawDiff(stats: number, startingDifficulty: number): number {
  return clampNumber(startingDifficulty - Math.pow(stats, 0.9) / 250 - Player.skills.intelligence / 1600, 0);
}

export function calculateDifficulty(startingSecurityLevel: number): number {
  const totalStats =
    Player.skills.strength +
    Player.skills.defense +
    Player.skills.dexterity +
    Player.skills.agility +
    Player.skills.charisma;
  return calculateRawDiff(totalStats, startingSecurityLevel);
}

export function calculateReward(startingSecurityLevel: number): number {
  return clampNumber(calculateRawDiff(465, startingSecurityLevel), 0, 3);
}
