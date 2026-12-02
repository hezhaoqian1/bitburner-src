import { currentNodeMults } from "../../BitNode/BitNodeMultipliers";
import { HacknetServerConstants } from "../data/Constants";

export function calculateHashGainRate(
  level: number,
  ramUsed: number,
  maxRam: number,
  cores: number,
  mult: number,
): number {
  const nodeMoneyMult = currentNodeMults.HacknetNodeMoney;
  if (
    !Number.isFinite(level) ||
    !Number.isFinite(ramUsed) ||
    !Number.isFinite(maxRam) ||
    !Number.isFinite(cores) ||
    !Number.isFinite(mult) ||
    !Number.isFinite(nodeMoneyMult) ||
    level <= 0 ||
    maxRam <= 0 ||
    cores <= 0 ||
    mult <= 0 ||
    nodeMoneyMult <= 0
  ) {
    return 0;
  }
  const ramRatio = Math.max(0, 1 - Math.max(0, ramUsed) / maxRam);
  if (ramRatio <= 0) {
    return 0;
  }
  const baseGain = HacknetServerConstants.HashesPerLevel * level;
  const ramMultiplier = Math.pow(1.07, Math.log2(maxRam));
  const coreMultiplier = 1 + (cores - 1) / 5;

  return baseGain * ramMultiplier * coreMultiplier * ramRatio * mult * nodeMoneyMult;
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

  if (startingLevel + sanitizedLevels > HacknetServerConstants.MaxLevel) {
    return Infinity;
  }

  const mult = HacknetServerConstants.UpgradeLevelMult;
  let totalMultiplier = 0;
  let currLevel = startingLevel;
  for (let i = 0; i < sanitizedLevels; ++i) {
    totalMultiplier += Math.pow(mult, currLevel);
    ++currLevel;
  }

  return 10 * HacknetServerConstants.BaseCost * totalMultiplier * costMult;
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

  if (startingRam * Math.pow(2, sanitizedLevels) > HacknetServerConstants.MaxRam) {
    return Infinity;
  }

  let totalCost = 0;
  let numUpgrades = Math.round(Math.log2(startingRam));
  let currentRam = startingRam;
  for (let i = 0; i < sanitizedLevels; ++i) {
    const baseCost = currentRam * HacknetServerConstants.RamBaseCost;
    const mult = Math.pow(HacknetServerConstants.UpgradeRamMult, numUpgrades);

    totalCost += baseCost * mult;

    currentRam *= 2;
    ++numUpgrades;
  }
  totalCost *= costMult;

  return totalCost;
}

export function calculateCoreUpgradeCost(startingCores: number, extraLevels = 1, costMult = 1): number {
  const sanitizedLevels = Math.round(extraLevels);
  if (Number.isNaN(sanitizedLevels) || sanitizedLevels < 1) {
    return 0;
  }
  if (!Number.isFinite(sanitizedLevels) || !Number.isFinite(startingCores) || startingCores < 1) {
    return Infinity;
  }
  if (!Number.isFinite(costMult) || costMult < 0) {
    return Infinity;
  }

  if (startingCores + sanitizedLevels > HacknetServerConstants.MaxCores) {
    return Infinity;
  }

  const mult = HacknetServerConstants.UpgradeCoreMult;
  let totalCost = 0;
  let currentCores = startingCores;
  for (let i = 0; i < sanitizedLevels; ++i) {
    totalCost += Math.pow(mult, currentCores - 1);
    ++currentCores;
  }
  totalCost *= HacknetServerConstants.CoreBaseCost;
  totalCost *= costMult;

  return totalCost;
}

export function calculateCacheUpgradeCost(startingCache: number, extraLevels = 1): number {
  const sanitizedLevels = Math.round(extraLevels);
  if (Number.isNaN(sanitizedLevels) || sanitizedLevels < 1) {
    return 0;
  }
  if (!Number.isFinite(sanitizedLevels) || !Number.isFinite(startingCache) || startingCache < 1) {
    return Infinity;
  }

  if (startingCache + sanitizedLevels > HacknetServerConstants.MaxCache) {
    return Infinity;
  }

  const mult = HacknetServerConstants.UpgradeCacheMult;
  let totalCost = 0;
  let currentCache = startingCache;
  for (let i = 0; i < sanitizedLevels; ++i) {
    totalCost += Math.pow(mult, currentCache - 1);
    ++currentCache;
  }
  totalCost *= HacknetServerConstants.CacheBaseCost;

  return totalCost;
}

export function calculateServerCost(n: number, mult = 1): number {
  if (!Number.isFinite(n) || !Number.isFinite(mult) || mult < 0) {
    return Infinity;
  }
  if (n <= 0) {
    return 0;
  }
  if (n - 1 >= HacknetServerConstants.MaxServers) {
    return Infinity;
  }
  if (mult === 0) {
    return 0;
  }

  return HacknetServerConstants.BaseCost * Math.pow(HacknetServerConstants.PurchaseMult, n - 1) * mult;
}
