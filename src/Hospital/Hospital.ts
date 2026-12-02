import { Player } from "@player";
import { CONSTANTS } from "../Constants";

export function getHospitalizationCost(): number {
  if (
    !Number.isFinite(Player.money) ||
    Player.money <= 0 ||
    !Number.isFinite(Player.hp.current) ||
    !Number.isFinite(Player.hp.max)
  ) {
    return 0;
  }

  const missingHp = Math.max(0, Player.hp.max - Player.hp.current);
  const cost = Math.min(Player.money * 0.1, missingHp * CONSTANTS.HospitalCostPerHp);
  return Number.isFinite(cost) && cost > 0 ? cost : 0;
}

export function calculateHospitalizationCost(damage: number): number {
  if (!Number.isFinite(damage) || damage < 0) {
    return 0;
  }

  const oldhp = Player.hp.current;
  try {
    Player.hp.current -= damage;
    return getHospitalizationCost();
  } finally {
    Player.hp.current = oldhp;
  }
}
