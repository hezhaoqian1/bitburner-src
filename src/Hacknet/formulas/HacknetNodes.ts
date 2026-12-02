import { currentNodeMults } from "../../BitNode/BitNodeMultipliers";
import { HacknetNodeConstants } from "../data/Constants";

export function calculateMoneyGainRate(level: number, ram: number, cores: number, mult: number): number {
  const nodeMoneyMult = currentNodeMults.HacknetNodeMoney;
  if (
    !Number.isFinite(level) ||
    !Number.isFinite(ram) ||
    !Number.isFinite(cores) ||
    !Number.isFinite(mult) ||
    !Number.isFinite(nodeMoneyMult) ||
    level <= 0 ||
    ram <= 0 ||
    cores <= 0 ||
    mult <= 0 ||
    nodeMoneyMult <= 0
  ) {
    return 0;
  }
  const gainPerLevel = HacknetNodeConstants.MoneyGainPerLevel;

  const levelMult = level * gainPerLevel;
  const ramMult = Math.pow(1.035, ram - 1);
  const coresMult = (cores + 5) / 6;
  return levelMult * ramMult * coresMult * mult * nodeMoneyMult;
}

export function calculateLevelUpgradeCost(startingLevel: number, extraLevels = 1, costMult = 1): number {
  const sanitizedLevels = Math.round(extraLevels);
  if (Number.isNaN(sanitizedLevels) || sanitizedLevels < 1) {
    return 0;
  }
  if (!Number.isFinite(sanitizedLevels) || !Number.isFinite(startingLevel) || startingLevel < 1) {
    return Infinity;
  }
  if (!Number.isFinite(costMult) || costMult < 0) {
    return Infinity;
  }

  if (startingLevel + sanitizedLevels > HacknetNodeConstants.MaxLevel) {
    return Infinity;
  }

  const mult = HacknetNodeConstants.UpgradeLevelMult;
  let totalMultiplier = 0;
  let currLevel = startingLevel - 1;
  for (let i = 0; i < sanitizedLevels; ++i) {
    totalMultiplier += Math.pow(mult, currLevel);
    ++currLevel;
  }

  return HacknetNodeConstants.LevelBaseCost * totalMultiplier * costMult;
}

export function calculateRamUpgradeCost(startingRam: number, extraLevels = 1, costMult = 1): number {
  const sanitizedLevels = Math.round(extraLevels);
  if (Number.isNaN(sanitizedLevels) || sanitizedLevels < 1) {
    return 0;
  }
  if (!Number.isFinite(sanitizedLevels) || !Number.isFinite(startingRam) || startingRam < 1) {
    return Infinity;
  }
  if (!Number.isFinite(costMult) || costMult < 0) {
    return Infinity;
  }

  if (startingRam * Math.pow(2, sanitizedLevels) > HacknetNodeConstants.MaxRam) {
    return Infinity;
  }

  let totalCost = 0;
  let numUpgrades = Math.round(Math.log2(startingRam));
  let currentRam = startingRam;

  for (let i = 0; i < sanitizedLevels; ++i) {
    const baseCost = currentRam * HacknetNodeConstants.RamBaseCost;
    const mult = Math.pow(HacknetNodeConstants.UpgradeRamMult, numUpgrades);

    totalCost += baseCost * mult;

    currentRam *= 2;
    ++numUpgrades;
  }

  totalCost *= costMult;

  return totalCost;
}

export function calculateCoreUpgradeCost(startingCores: number, extraLevels = 1, costMult = 1): number {
  const sanitizedCores = Math.round(extraLevels);
  if (Number.isNaN(sanitizedCores) || sanitizedCores < 1) {
    return 0;
  }
  if (!Number.isFinite(sanitizedCores) || !Number.isFinite(startingCores) || startingCores < 1) {
    return Infinity;
  }
  if (!Number.isFinite(costMult) || costMult < 0) {
    return Infinity;
  }

  if (startingCores + sanitizedCores > HacknetNodeConstants.MaxCores) {
    return Infinity;
  }

  const coreBaseCost = HacknetNodeConstants.CoreBaseCost;
  const mult = HacknetNodeConstants.UpgradeCoreMult;
  let totalCost = 0;
  let currentCores = startingCores;
  for (let i = 0; i < sanitizedCores; ++i) {
    totalCost += coreBaseCost * Math.pow(mult, currentCores - 1);
    ++currentCores;
  }

  totalCost *= costMult;

  return totalCost;
}

export function calculateNodeCost(n: number, mult = 1): number {
  if (!Number.isFinite(n) || !Number.isFinite(mult) || mult < 0) {
    return Infinity;
  }
  if (n <= 0 || mult === 0) {
    return 0;
  }
  return HacknetNodeConstants.BaseCost * Math.pow(HacknetNodeConstants.PurchaseNextMult, n - 1) * mult;
}
