import { Person as IPerson } from "@nsdefs";
import { Player } from "@player";

import { CONSTANTS } from "../../Constants";
import { currentNodeMults } from "../../BitNode/BitNodeMultipliers";
import { Faction } from "../Faction";

export function repFromDonation(amt: number, person: IPerson): number {
  if (!Number.isFinite(amt) || amt <= 0) {
    return 0;
  }
  const factionRepMult =
    Number.isFinite(person.mults.faction_rep) && person.mults.faction_rep > 0 ? person.mults.faction_rep : 0;
  const nodeRepGain =
    Number.isFinite(currentNodeMults.FactionWorkRepGain) && currentNodeMults.FactionWorkRepGain > 0
      ? currentNodeMults.FactionWorkRepGain
      : 0;
  const rep = (amt / CONSTANTS.DonateMoneyToRepDivisor) * factionRepMult * nodeRepGain;
  return Number.isFinite(rep) && rep > 0 ? rep : 0;
}

export function donationForRep(rep: number, person: IPerson): number {
  if (!Number.isFinite(rep)) {
    return rep === Infinity ? Infinity : 0;
  }
  if (rep <= 0) {
    return 0;
  }
  const denom = person.mults.faction_rep * currentNodeMults.FactionWorkRepGain;
  if (!Number.isFinite(denom) || denom <= 0) {
    return Infinity;
  }
  const cost =
    (rep * CONSTANTS.DonateMoneyToRepDivisor) / person.mults.faction_rep / currentNodeMults.FactionWorkRepGain;
  return Number.isFinite(cost) && cost >= 0 ? cost : Infinity;
}

export function favorNeededToDonate(): number {
  return Math.floor(CONSTANTS.BaseFavorToDonate * currentNodeMults.FavorToDonateToFaction);
}

export function canDonate(amt: number): boolean {
  return Number.isFinite(amt) && amt > 0 && Player.money >= amt;
}

/** Donates money to the faction provided and returns repuation gained */
export function donate(amt: number, faction: Faction): number {
  if (!canDonate(amt)) {
    return 0;
  }

  const repGain = repFromDonation(amt, Player);
  if (!Number.isFinite(repGain) || repGain <= 0) {
    return 0;
  }

  const nextRep = faction.playerReputation + repGain;
  if (!Number.isFinite(nextRep)) {
    return 0;
  }

  Player.loseMoney(amt, "other");
  faction.playerReputation = nextRep;

  return repGain;
}
