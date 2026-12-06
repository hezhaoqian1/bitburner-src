import type { BitNodeMultipliers } from "./BitNodeMultipliers";

export type BitNodeTier = "Starter pick" | "Early option" | "Mid-game" | "Challenging" | "Save for later";

export interface BitNodeGuidanceEntry {
  tier: BitNodeTier;
  shortUnlock: string;
}

export type PendingSourceFileReward =
  | { status: "awarded"; sfNumber: number; newLevel: number; upgraded: boolean }
  | { status: "maxed"; sfNumber: number; currentLevel: number }
  | { status: "flume"; sfNumber: number };

/**
 * Spoiler-free recommendation metadata aligned with
 * `src/Documentation/doc/en/advanced/bitnode_recommendation_short_guide.md`.
 */
const BITNODE_GUIDANCE: Readonly<Record<number, BitNodeGuidanceEntry>> = {
  1: { tier: "Starter pick", shortUnlock: "All mults & 32GB starting RAM" },
  2: { tier: "Starter pick", shortUnlock: "Gangs mechanic & crime mults" },
  3: { tier: "Challenging", shortUnlock: "Corporations (complex to automate)" },
  4: { tier: "Early option", shortUnlock: "Singularity API automation" },
  5: { tier: "Starter pick", shortUnlock: "Hacking mults & Formulas.exe" },
  6: { tier: "Early option", shortUnlock: "Bladeburner combat progression" },
  7: { tier: "Early option", shortUnlock: "Bladeburner API & aug bonuses" },
  8: { tier: "Save for later", shortUnlock: "Stock market only ($250m start)" },
  9: { tier: "Challenging", shortUnlock: "Hacknet Servers & 128GB at SF9.2" },
  10: { tier: "Mid-game", shortUnlock: "Sleeves & Grafting (high cash req)" },
  11: { tier: "Save for later", shortUnlock: "Cheaper aug scaling, tough early" },
  12: { tier: "Save for later", shortUnlock: "Endless scaling & NeuroFlux levels" },
  13: { tier: "Challenging", shortUnlock: "Stanek's Gift bonus grid" },
  14: { tier: "Challenging", shortUnlock: "IPvGO bonus power" },
  15: { tier: "Challenging", shortUnlock: "Darknet expansion & bonuses" },
};

export function getBitNodeGuidance(n: number): BitNodeGuidanceEntry | null {
  return Object.prototype.hasOwnProperty.call(BITNODE_GUIDANCE, n) ? BITNODE_GUIDANCE[n] : null;
}

export function getBitNodeTierColor(
  tier: BitNodeTier,
): "success.main" | "info.main" | "secondary.main" | "warning.main" {
  switch (tier) {
    case "Starter pick":
      return "success.main";
    case "Early option":
      return "info.main";
    case "Mid-game":
      return "secondary.main";
    case "Challenging":
    case "Save for later":
      return "warning.main";
  }
}

export function formatSourceFileMaxLevel(n: number): string {
  return n === 12 ? "∞" : "3";
}

export function getTotalOwnedSourceFileLevels(sourceFiles: ReadonlyMap<number, number>): number {
  let total = 0;
  for (const level of sourceFiles.values()) {
    if (Number.isFinite(level) && level > 0) {
      total += Math.floor(level);
    }
  }
  return total;
}

/**
 * Show the single BitVerse starter banner only for new/early BitNode players (<= 2 total owned SF levels).
 * Veterans with >= 3 total owned SF levels get a quiet screen.
 */
export function shouldShowBitVerseStarterBanner(sourceFiles: ReadonlyMap<number, number>): boolean {
  return getTotalOwnedSourceFileLevels(sourceFiles) <= 2;
}

export function getEffectiveSourceFileLevel(
  sfNumber: number,
  currentSourceFiles: ReadonlyMap<number, number>,
  sourceFileOverrides: ReadonlyMap<number, number>,
): number {
  const rawOwned = currentSourceFiles.get(sfNumber) ?? 0;
  const owned = Number.isFinite(rawOwned) && rawOwned > 0 ? Math.floor(rawOwned) : 0;
  if (!sourceFileOverrides.has(sfNumber)) {
    return owned;
  }
  const rawOverride = sourceFileOverrides.get(sfNumber);
  if (rawOverride === undefined || !Number.isFinite(rawOverride) || rawOverride < 0) {
    return 0;
  }
  return Math.min(owned, Math.floor(rawOverride));
}

/** Mirrors `prestigeSourceFile()` starting `home` RAM assignment (`Prestige.ts:338-344`). */
export function getStartingHomeRamGb(
  currentSourceFiles: ReadonlyMap<number, number>,
  sourceFileOverrides: ReadonlyMap<number, number>,
): 8 | 32 | 128 {
  if (getEffectiveSourceFileLevel(9, currentSourceFiles, sourceFileOverrides) >= 2) {
    return 128;
  }
  if (getEffectiveSourceFileLevel(1, currentSourceFiles, sourceFileOverrides) > 0) {
    return 32;
  }
  return 8;
}

export function getPendingSourceFileReward(
  destroyedBitNode: number,
  currentOwnedLevel: number,
  flume: boolean,
): PendingSourceFileReward {
  if (flume) {
    return { status: "flume", sfNumber: destroyedBitNode };
  }
  const safeLevel = Number.isFinite(currentOwnedLevel) && currentOwnedLevel > 0 ? Math.floor(currentOwnedLevel) : 0;
  if (destroyedBitNode !== 12 && safeLevel >= 3) {
    return { status: "maxed", sfNumber: destroyedBitNode, currentLevel: safeLevel };
  }
  return {
    status: "awarded",
    sfNumber: destroyedBitNode,
    newLevel: safeLevel + 1,
    upgraded: safeLevel > 0,
  };
}

function formatPct(value: number): string {
  const pct = value * 100;
  if (Number.isInteger(pct) || Math.abs(pct - Math.round(pct)) < 0.05) {
    return `${Math.round(pct)}%`;
  }
  return `${pct.toFixed(1)}%`;
}

function formatMult(value: number): string {
  if (Number.isInteger(value) || Math.abs(value - Math.round(value)) < 0.005) {
    return `${Math.round(value)}x`;
  }
  return `${value.toFixed(2).replace(/\.?0+$/, "")}x`;
}

/**
 * Picks up to `maxItems` high-signal, spoiler-free multiplier highlights for quick scanning in `PortalModal`.
 */
export function getNotableBitNodeHighlights(n: number, mults: BitNodeMultipliers, maxItems = 4): string[] {
  if (maxItems <= 0) {
    return [];
  }
  if (n === 1) {
    return ["Standard 100% multipliers (no penalties)"];
  }

  const items: string[] = [];
  const push = (label: string): void => {
    if (items.length < maxItems) {
      items.push(label);
    }
  };

  if (Number.isFinite(mults.ScriptHackMoneyGain) && mults.ScriptHackMoneyGain === 0) {
    push("Script hack $: $0");
  }
  if (
    Number.isFinite(mults.ManualHackMoney) &&
    Number.isFinite(mults.CrimeMoney) &&
    Number.isFinite(mults.CompanyWorkMoney) &&
    mults.ManualHackMoney === 0 &&
    mults.CrimeMoney === 0 &&
    mults.CompanyWorkMoney === 0
  ) {
    push(n === 8 ? "Work/crime $: $0 (starts w/ $250m)" : "Work/crime $: $0");
  }
  if (Number.isFinite(mults.HacknetNodeMoney) && mults.HacknetNodeMoney === 0) {
    push("Hacknet $: $0");
  }
  if (Number.isFinite(mults.CloudServerLimit) && mults.CloudServerLimit === 0) {
    push("Cloud servers: disabled");
  }
  if (
    Number.isFinite(mults.ScriptHackMoney) &&
    Number.isFinite(mults.ScriptHackMoneyGain) &&
    mults.ScriptHackMoneyGain > 0 &&
    mults.ScriptHackMoney <= 0.5
  ) {
    push(`Script hack $: ${formatPct(mults.ScriptHackMoney)}`);
  }
  if (Number.isFinite(mults.ServerMaxMoney) && mults.ServerMaxMoney <= 0.25) {
    push(`Server max $: ${formatPct(mults.ServerMaxMoney)}`);
  }
  if (Number.isFinite(mults.HackingLevelMultiplier) && mults.HackingLevelMultiplier <= 0.6) {
    push(`Hacking level: ${formatPct(mults.HackingLevelMultiplier)}`);
  }
  if (Number.isFinite(mults.HackingSpeedMultiplier) && mults.HackingSpeedMultiplier <= 0.6) {
    push(`Hacking speed: ${formatPct(mults.HackingSpeedMultiplier)}`);
  }
  if (Number.isFinite(mults.HackExpGain) && mults.HackExpGain <= 0.25) {
    push(`Hacking exp: ${formatPct(mults.HackExpGain)}`);
  }
  if (Number.isFinite(mults.HomeComputerRamCost) && mults.HomeComputerRamCost >= 1.5) {
    push(`Home RAM cost: ${formatMult(mults.HomeComputerRamCost)}`);
  }
  if (Number.isFinite(mults.AugmentationMoneyCost) && mults.AugmentationMoneyCost >= 2) {
    push(`Aug $ cost: ${formatMult(mults.AugmentationMoneyCost)}`);
  }
  if (Number.isFinite(mults.AugmentationRepCost) && mults.AugmentationRepCost >= 2) {
    push(`Aug rep cost: ${formatMult(mults.AugmentationRepCost)}`);
  }
  if (Number.isFinite(mults.FactionWorkRepGain) && mults.FactionWorkRepGain <= 0.5) {
    push(`Faction rep: ${formatPct(mults.FactionWorkRepGain)}`);
  }
  if (Number.isFinite(mults.FactionPassiveRepGain) && mults.FactionPassiveRepGain === 0) {
    push("Passive faction rep: 0%");
  }
  if (Number.isFinite(mults.CrimeMoney) && mults.CrimeMoney >= 2) {
    push(`Crime $: ${formatMult(mults.CrimeMoney)}`);
  }
  if (Number.isFinite(mults.WorldDaemonDifficulty) && mults.WorldDaemonDifficulty >= 2) {
    push(`Endgame hack req: ${formatMult(mults.WorldDaemonDifficulty)}`);
  }

  if (items.length === 0 && n === 12) {
    const hackPart = Number.isFinite(mults.HackingLevelMultiplier)
      ? `${formatPct(mults.HackingLevelMultiplier)} hack`
      : "scaled hack";
    const augPart = Number.isFinite(mults.AugmentationMoneyCost)
      ? `${formatMult(mults.AugmentationMoneyCost)} aug cost`
      : "scaled aug cost";
    push(`Endless scaling (${hackPart}, ${augPart})`);
  }

  return items;
}
