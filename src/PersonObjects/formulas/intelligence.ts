export function calculateIntelligenceBonus(intelligence: number, weight = 1): number {
  if (!Number.isFinite(intelligence) || intelligence <= 0 || !Number.isFinite(weight) || weight <= 0) {
    return 1;
  }
  return 1 + (weight * Math.pow(intelligence, 0.8)) / 600;
}
