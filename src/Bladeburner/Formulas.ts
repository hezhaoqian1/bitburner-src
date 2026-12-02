import { currentNodeMults } from "../BitNode/BitNodeMultipliers";
import { FactionName } from "../Enums";
import { Factions } from "../Faction/Factions";
import type { Person } from "../PersonObjects/Person";
import { BladeburnerConstants } from "./data/Constants";
import { BladeburnerActionType, BladeburnerGeneralActionName } from "./Enums";
import type { Action } from "./Types";

export function calculateActionRankGain(action: Action, level?: number): number {
  switch (action.type) {
    case BladeburnerActionType.General:
      if (action.name === BladeburnerGeneralActionName.FieldAnalysis) {
        return 0.1 * currentNodeMults.BladeburnerRank;
      }
      break;
    case BladeburnerActionType.Contract:
    case BladeburnerActionType.Operation: {
      if (action.rankGain === 0 || currentNodeMults.BladeburnerRank === 0) {
        return 0;
      }
      if (level == null) {
        level = action.level;
      }
      const rewardMultiplier = Math.pow(action.rewardFac, level - 1);
      if (rewardMultiplier === 0) {
        return 0;
      }
      return action.rankGain * rewardMultiplier * currentNodeMults.BladeburnerRank;
    }
    case BladeburnerActionType.BlackOp:
      if (action.rankGain === 0 || currentNodeMults.BladeburnerRank === 0) {
        return 0;
      }
      return action.rankGain * currentNodeMults.BladeburnerRank;
  }
  return 0;
}

export function calculateActionRankLoss(action: Action, level?: number): number {
  switch (action.type) {
    case BladeburnerActionType.Contract:
    case BladeburnerActionType.Operation: {
      if (action.rankLoss === 0) {
        return 0;
      }
      if (level == null) {
        level = action.level;
      }
      const rewardMultiplier = Math.pow(action.rewardFac, level - 1);
      return action.rankLoss * rewardMultiplier;
    }
    case BladeburnerActionType.BlackOp:
      return action.rankLoss;
  }
  return 0;
}

export function calculateActionReputationGain(person: Person, rankGain: number): number {
  const favorBonus = 1 + Factions[FactionName.Bladeburners].favor / 100;
  if (rankGain === 0 || person.mults.faction_rep === 0 || favorBonus === 0) {
    return 0;
  }
  return BladeburnerConstants.RankToFactionRepFactor * rankGain * person.mults.faction_rep * favorBonus;
}
