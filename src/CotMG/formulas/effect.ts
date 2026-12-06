import { currentNodeMults } from "../../BitNode/BitNodeMultipliers";

function clampNonNegFinite(value: number): number {
  if (Number.isFinite(value)) {
    return value > 0 ? value : 0;
  }
  return value > 0 ? Number.MAX_VALUE : 0;
}

export function CalculateEffect(highestCharge: number, numCharge: number, power: number, boost: number): number {
  const safeHighest = clampNonNegFinite(highestCharge);
  const safeNumCharge = clampNonNegFinite(numCharge);
  const safePower = clampNonNegFinite(power);
  const safeBoost = clampNonNegFinite(boost);
  const safeNodeMult = clampNonNegFinite(currentNodeMults.StaneksGiftPowerMultiplier);
  if (safeHighest === 0 || safePower === 0 || safeBoost === 0 || safeNodeMult === 0) {
    return 1;
  }
  const bonus =
    (Math.log(safeHighest + 1) / 60) * Math.pow((safeNumCharge + 1) / 5, 0.07) * safePower * safeBoost * safeNodeMult;
  if (!Number.isFinite(bonus)) {
    return Number.MAX_VALUE;
  }
  const result = 1 + bonus;
  return Number.isFinite(result) ? result : Number.MAX_VALUE;
}
