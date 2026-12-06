import type { BitNodeBooleanOptions, BitNodeOptions } from "@nsdefs";
import type { BitNodeMultipliers } from "../BitNode/BitNodeMultipliers";

export type SourceFileActiveStatus = "active" | "overridden-reduced" | "overridden-paused" | "feature-disabled";

export interface SourceFileRuntimeContext {
  bitNodeN: number;
  bitNodeOptions: Pick<BitNodeOptions, keyof BitNodeBooleanOptions | "intelligenceOverride">;
  nodeMults: Pick<BitNodeMultipliers, "GangSoftcap" | "CorporationSoftcap" | "BladeburnerRank">;
}

export interface SourceFileActiveSummary {
  status: SourceFileActiveStatus;
  statusLabel: string;
  activeLines: string[];
  note?: string;
}

/** Matches the diminishing-sum formula in `src/SourceFile/applySourceFile.ts` (base + base/2 + base/4...). */
function calcDiminishingPct(base: number, level: number): number {
  const safeLevel = Number.isFinite(level) && level > 0 ? Math.floor(level) : 0;
  let total = 0;
  for (let i = 0; i < safeLevel; ++i) {
    total += base / Math.pow(2, i);
  }
  return total;
}

function formatCleanPct(value: number): string {
  if (!Number.isFinite(value)) {
    return "0";
  }
  if (Number.isInteger(value) || Math.abs(value - Math.round(value)) < 0.005) {
    return String(Math.round(value));
  }
  return value.toFixed(1).replace(/\.0$/, "");
}

export function formatSourceFileMaxLevel(sfNumber: number, maxExploits = 0): string {
  if (sfNumber === 12) {
    return "∞";
  }
  if (sfNumber === -1) {
    return String(Number.isFinite(maxExploits) && maxExploits > 0 ? Math.floor(maxExploits) : 0);
  }
  return "3";
}

export function formatSourceFileBadge(sfNumber: number, ownedLevel: number, activeLevel: number): string {
  const safeOwned = Number.isFinite(ownedLevel) && ownedLevel > 0 ? Math.floor(ownedLevel) : 0;
  const safeActive = Number.isFinite(activeLevel) && activeLevel > 0 ? Math.min(safeOwned, Math.floor(activeLevel)) : 0;
  if (sfNumber === -1) {
    return `SF-(-1) (${safeOwned})`;
  }
  if (safeActive < safeOwned) {
    return `SF-${sfNumber}.${safeActive}/${safeOwned}`;
  }
  return `SF-${sfNumber}.${safeOwned}`;
}

export function getActiveBitNodeOptionLabels(
  bitNodeOptions: Pick<BitNodeOptions, keyof BitNodeBooleanOptions | "intelligenceOverride">,
): string[] {
  const labels: string[] = [];
  if (bitNodeOptions.restrictHomePCUpgrade) {
    labels.push("Home RAM capped at 128GB");
  }
  if (bitNodeOptions.disableGang) {
    labels.push("Gangs disabled");
  }
  if (bitNodeOptions.disableCorporation) {
    labels.push("Corporation disabled");
  }
  if (bitNodeOptions.disableBladeburner) {
    labels.push("Bladeburner disabled");
  }
  if (bitNodeOptions.disable4SData) {
    labels.push("4S Market Data disabled");
  }
  if (bitNodeOptions.disableHacknetServer) {
    labels.push("Hacknet Servers disabled");
  }
  if (bitNodeOptions.disableSleeveExpAndAugmentation) {
    labels.push("Sleeve exp & augs disabled");
  }
  if (bitNodeOptions.intelligenceOverride !== undefined && Number.isFinite(bitNodeOptions.intelligenceOverride)) {
    labels.push(`Intelligence override: ${Math.max(0, Math.floor(bitNodeOptions.intelligenceOverride))}`);
  }
  return labels;
}

/**
 * Computes exact live active bonuses, temporary override reassurance, and current-BitNode mechanic disable notices
 * for an owned Source-File (`-1` or `1..15`). Pure leaf with zero runtime imports.
 */
export function getSourceFileActiveSummary(
  sfNumber: number,
  ownedLevel: number,
  activeLevel: number,
  ctx: SourceFileRuntimeContext,
): SourceFileActiveSummary {
  const safeOwned = Number.isFinite(ownedLevel) && ownedLevel > 0 ? Math.floor(ownedLevel) : 0;
  const safeActive = Number.isFinite(activeLevel) && activeLevel > 0 ? Math.min(safeOwned, Math.floor(activeLevel)) : 0;

  if (sfNumber !== -1 && safeOwned > 0 && safeActive === 0) {
    const sleeveNote = sfNumber === 10 ? " (Note: overriding SF-10 does not remove Sleeves you already own.)" : "";
    return {
      status: "overridden-paused",
      statusLabel: "Paused (override: 0)",
      activeLines: ["No active bonus in this BitNode while active level is overridden to 0."],
      note: `You still permanently own SF-${sfNumber}.${safeOwned}.${sleeveNote} Change overrides when entering your next BitNode.`,
    };
  }

  const activeLines: string[] = [];
  let disabledNote: string | undefined;
  let extraNote: string | undefined;

  switch (sfNumber) {
    case -1: {
      const pct = ((Math.pow(1.001, safeActive) - 1) * 100).toFixed(2);
      activeLines.push(`+${pct}% to all player multipliers (from ${safeActive} exploit${safeActive === 1 ? "" : "s"})`);
      break;
    }
    case 1: {
      const pct = calcDiminishingPct(16, safeActive);
      const hacknetCostPct = ((1 - 1 / (1 + pct / 100)) * 100).toFixed(1);
      activeLines.push(`+${formatCleanPct(pct)}% to all player multipliers (~-${hacknetCostPct}% Hacknet costs)`);
      activeLines.push("Start new BitNodes with 32GB 'home' RAM (128GB if SF-9.2+ is active)");
      break;
    }
    case 2: {
      const pct = calcDiminishingPct(24, safeActive);
      const gangDisabled =
        ctx.bitNodeOptions.disableGang ||
        (Number.isFinite(ctx.nodeMults.GangSoftcap) && ctx.nodeMults.GangSoftcap === 0);
      activeLines.push(`+${formatCleanPct(pct)}% crime money, crime success rate & Charisma`);
      if (gangDisabled) {
        disabledNote = ctx.bitNodeOptions.disableGang
          ? "Gangs are disabled by your current BitNode options."
          : `Gangs are disabled in BitNode-${ctx.bitNodeN}.`;
      } else {
        activeLines.push("Unlocks Gangs in other BitNodes once Karma is low enough");
      }
      break;
    }
    case 3: {
      const pct = calcDiminishingPct(8, safeActive);
      const corpDisabled =
        ctx.bitNodeOptions.disableCorporation ||
        (Number.isFinite(ctx.nodeMults.CorporationSoftcap) && ctx.nodeMults.CorporationSoftcap < 0.15);
      activeLines.push(`+${formatCleanPct(pct)}% Charisma & company work salary`);
      if (corpDisabled) {
        disabledNote = ctx.bitNodeOptions.disableCorporation
          ? "Corporations are disabled by your current BitNode options."
          : `Corporations are disabled in BitNode-${ctx.bitNodeN}.`;
      } else {
        activeLines.push(
          safeActive >= 3
            ? "Unlocks Corporations ($150b to create) & permanent full Corporation API"
            : "Unlocks Corporations in other BitNodes ($150b to create)",
        );
      }
      break;
    }
    case 4: {
      const ramMult = ctx.bitNodeN === 4 ? 1 : safeActive === 1 ? 16 : safeActive === 2 ? 4 : 1;
      activeLines.push(
        `Unlocks Singularity API (current RAM multiplier: ${ramMult}x${ctx.bitNodeN === 4 ? " in BN4" : ""})`,
      );
      break;
    }
    case 5: {
      const pct = calcDiminishingPct(8, safeActive);
      activeLines.push(`+${formatCleanPct(pct)}% to all hacking multipliers`);
      activeLines.push(
        "Permanent Formulas.exe, Intelligence stat, getBitNodeMultipliers() & BitNode multipliers on Stats",
      );
      break;
    }
    case 6: {
      const pct = calcDiminishingPct(8, safeActive);
      const bbDisabled =
        ctx.bitNodeOptions.disableBladeburner ||
        (Number.isFinite(ctx.nodeMults.BladeburnerRank) && ctx.nodeMults.BladeburnerRank === 0);
      activeLines.push(`+${formatCleanPct(pct)}% combat skills & combat experience`);
      if (bbDisabled) {
        disabledNote = ctx.bitNodeOptions.disableBladeburner
          ? "Bladeburner is disabled by your current BitNode options."
          : `Bladeburner is disabled in BitNode-${ctx.bitNodeN}.`;
      } else {
        activeLines.push("Unlocks Bladeburner division in other BitNodes");
      }
      break;
    }
    case 7: {
      const pct = calcDiminishingPct(8, safeActive);
      const bbDisabled =
        ctx.bitNodeOptions.disableBladeburner ||
        (Number.isFinite(ctx.nodeMults.BladeburnerRank) && ctx.nodeMults.BladeburnerRank === 0);
      activeLines.push(`+${formatCleanPct(pct)}% Bladeburner stamina, analysis & action success`);
      if (bbDisabled) {
        disabledNote = ctx.bitNodeOptions.disableBladeburner
          ? "Bladeburner is disabled by your current BitNode options."
          : `Bladeburner is disabled in BitNode-${ctx.bitNodeN}.`;
      } else {
        activeLines.push(
          safeActive >= 3
            ? "Unlocks Bladeburner & grants Blade's Simulacrum when joining"
            : "Unlocks Bladeburner division in other BitNodes",
        );
      }
      break;
    }
    case 8: {
      const pct = calcDiminishingPct(12, safeActive);
      const perks = ["WSE & TIX API"];
      if (safeActive >= 2) perks.push("shorting");
      if (safeActive >= 3) perks.push("limit/stop orders");
      activeLines.push(`+${formatCleanPct(pct)}% grow() power`);
      activeLines.push(`Permanent stock access: ${perks.join(", ")}`);
      if (ctx.bitNodeOptions.disable4SData) {
        extraNote = "Note: 4S Market Data is disabled by your current BitNode options.";
      }
      break;
    }
    case 9: {
      const pct = calcDiminishingPct(12, safeActive);
      activeLines.push(`+${formatCleanPct(pct)}% Hacknet production & -${formatCleanPct(pct)}% Hacknet costs`);
      if (ctx.bitNodeOptions.disableHacknetServer) {
        if (safeActive >= 2) {
          activeLines.push("Starts new BitNodes with 128GB 'home' RAM");
        }
        disabledNote = "Hacknet Servers are disabled by your current BitNode options.";
      } else if (safeActive >= 3) {
        activeLines.push(
          "Unlocks Hacknet Servers, 128GB starting 'home' RAM & a pre-upgraded Hacknet Server on BitNode entry",
        );
      } else if (safeActive === 2) {
        activeLines.push("Unlocks Hacknet Servers & starts new BitNodes with 128GB 'home' RAM");
      } else {
        activeLines.push("Replaces Hacknet Nodes with Hacknet Servers");
      }
      break;
    }
    case 10: {
      activeLines.push(`+${safeActive} Sleeve${safeActive === 1 ? "" : "s"} & Grafting API access`);
      if (ctx.bitNodeOptions.disableSleeveExpAndAugmentation) {
        disabledNote = "Sleeve exp gain & augmentations are disabled by your current BitNode options.";
      }
      break;
    }
    case 11: {
      const pct = calcDiminishingPct(32, safeActive);
      const scaleReduction = [0, 4, 6, 7][Math.min(3, safeActive)];
      activeLines.push(`+${formatCleanPct(pct)}% company salary & company reputation (favor boosts salary)`);
      activeLines.push(`-${scaleReduction}% Augmentation price scaling multiplier`);
      break;
    }
    case 12: {
      activeLines.push(`Starts each BitNode with NeuroFlux Governor at Level ${safeActive}`);
      break;
    }
    case 13: {
      activeLines.push(`Unlocks Church of the Machine God & +${safeActive} Stanek's Gift grid size`);
      break;
    }
    case 14: {
      const maxRepK = safeActive === 1 ? 200 : safeActive === 2 ? 300 : 400;
      const cheatExtra =
        safeActive >= 3 ? ", go.cheat API & +25% cheat success" : safeActive === 2 ? " & go.cheat API" : "";
      activeLines.push(`2x IPvGO Node Power, ${maxRepK}k max converted rep${cheatExtra}`);
      break;
    }
    case 15: {
      const perks = ["permanent TOR, DarkscapeNavigator.exe & Darknet"];
      if (safeActive >= 2) perks.push("Charisma boosts job salary/rep & +20% auth speed");
      if (safeActive >= 3) perks.push("Charisma boosts faction rep & +50% .cache rewards");
      activeLines.push(`Unlocks ${perks.join("; ")}`);
      break;
    }
    default: {
      activeLines.push(`Active at Level ${safeActive}`);
      break;
    }
  }

  const isReducedOverride = sfNumber !== -1 && safeActive < safeOwned;
  if (disabledNote) {
    const overrideSuffix = isReducedOverride
      ? ` Also running at temporary active level ${safeActive} (you permanently own SF-${sfNumber}.${safeOwned}).`
      : "";
    return {
      status: "feature-disabled",
      statusLabel: "Partially disabled here",
      activeLines,
      note: `${disabledNote}${overrideSuffix}`,
    };
  }

  if (isReducedOverride) {
    return {
      status: "overridden-reduced",
      statusLabel: `Overridden (Lvl ${safeActive} of ${safeOwned})`,
      activeLines,
      note: `Running at temporary active level ${safeActive}; you permanently own SF-${sfNumber}.${safeOwned}. Change overrides when entering your next BitNode.`,
    };
  }

  return {
    status: "active",
    statusLabel: "Active",
    activeLines,
    note: extraNote,
  };
}
