import { GangTaskNameEnum } from "@enums";
import { EventEmitter } from "../utils/EventEmitter";
import type { Gang } from "./Gang";
import type { GangMember } from "./GangMember";

export const GangGuidanceEvents = new EventEmitter<[]>();

export const GANG_TAB = {
  Management: 0,
  Equipment: 1,
  Territory: 2,
} as const;

export type GangTabIndex = (typeof GANG_TAB)[keyof typeof GANG_TAB];

/**
 * Session-only UI preference for the Gang Quick-Start Guide.
 * `null` follows the automatic collapse rule (`members.length >= 6 || territory >= 0.5`);
 * `true` forces hidden; `false` forces expanded.
 */
let gangGuideDismissed: boolean | null = null;

export function isGangGuideDismissed(): boolean {
  return gangGuideDismissed === true;
}

export function getGangGuideManualState(): boolean | null {
  return gangGuideDismissed;
}

export function isGangGuideHidden(autoCollapsed: boolean): boolean {
  return gangGuideDismissed !== null ? gangGuideDismissed : autoCollapsed;
}

export function setGangGuideDismissed(dismissed: boolean): void {
  if (gangGuideDismissed === dismissed) return;
  gangGuideDismissed = dismissed;
  GangGuidanceEvents.emit();
}

export function resetGangGuideDismissal(): void {
  if (gangGuideDismissed === null) return;
  gangGuideDismissed = null;
  GangGuidanceEvents.emit();
}

export interface GangTerritoryInfo {
  power: number;
  territory: number;
}

export interface GangTerritoryReadiness {
  activeRivals: number;
  minWinChance: number;
  maxWinChance: number;
  isRisky: boolean;
}

export interface GangAlert {
  id: "territory-risky" | "high-wanted" | "recruits-available" | "unassigned-members" | "ascension-ready";
  severity: "error" | "warning" | "info" | "success";
  message: string;
  actionTab?: GangTabIndex;
  actionLabel?: string;
  critical: boolean;
}

export interface GangLoopStep {
  id: string;
  title: string;
  detail: string;
}

export interface GangGuidanceSummary {
  alerts: GangAlert[];
  territory: GangTerritoryReadiness;
  highWanted: boolean;
  wantedPenaltyPct: number;
  recruitsAvailable: number;
  unassignedCount: number;
  strongAscensionCount: number;
  autoCollapsed: boolean;
  coreLoopSteps: GangLoopStep[];
}

export function getMemberMaxAscensionGain(member: GangMember, isHackingGang: boolean): number {
  const results = member.getAscensionResults();
  if (!results) {
    return 0;
  }
  if (isHackingGang) {
    return Number.isFinite(results.hack) && results.hack > 0 ? results.hack : 0;
  }
  const combatMults = [results.str, results.def, results.dex, results.agi].filter((v) => Number.isFinite(v) && v > 0);
  if (combatMults.length === 0) {
    return 0;
  }
  return Math.max(...combatMults);
}

export function getMemberAnyStatMaxAscensionGain(member: GangMember): number {
  const results = member.getAscensionResults();
  if (!results) {
    return 0;
  }
  const allMults = [results.hack, results.str, results.def, results.dex, results.agi, results.cha].filter(
    (v) => Number.isFinite(v) && v > 0,
  );
  if (allMults.length === 0) {
    return 0;
  }
  return Math.max(...allMults);
}

export function getTerritoryReadiness(
  gang: Gang,
  otherGangs: Record<string, GangTerritoryInfo>,
): GangTerritoryReadiness {
  const ownPower = gang.getPower();
  let activeRivals = 0;
  let minWinChance = 1;
  let maxWinChance = 0;

  for (const [name, info] of Object.entries(otherGangs)) {
    if (name === gang.facName) continue;
    if (!info || !Number.isFinite(info.territory) || info.territory <= 0) continue;
    activeRivals++;
    let winChance: number;
    if (!Number.isFinite(ownPower) || ownPower < 0 || !Number.isFinite(info.power) || info.power < 0) {
      winChance = 0.5;
    } else {
      const totalPower = ownPower + info.power;
      winChance = !Number.isFinite(totalPower) || totalPower <= 0 ? 0.5 : ownPower / totalPower;
    }
    if (winChance < minWinChance) minWinChance = winChance;
    if (winChance > maxWinChance) maxWinChance = winChance;
  }

  const effectiveMin = activeRivals > 0 ? minWinChance : 1;
  const effectiveMax = activeRivals > 0 ? maxWinChance : 1;
  const isRisky = Boolean(gang.territoryWarfareEngaged && activeRivals > 0 && (ownPower < 2 || effectiveMin < 0.5));

  return {
    activeRivals,
    minWinChance: effectiveMin,
    maxWinChance: effectiveMax,
    isRisky,
  };
}

export function shouldAutoCollapseGangGuide(gang: Gang): boolean {
  const territory = gang.getTerritory();
  return gang.members.length >= 6 || (Number.isFinite(territory) && territory >= 0.5);
}

function formatAlertPercent(pct: number): string {
  const clamped = Number.isFinite(pct) ? Math.max(0, Math.min(100, pct)) : 0;
  const rounded = Math.round(clamped * 10) / 10;
  if (clamped > 0 && rounded === 0) {
    return "<0.1%";
  }
  return `${rounded.toFixed(1)}%`;
}

export function computeGangGuidance(gang: Gang, otherGangs: Record<string, GangTerritoryInfo>): GangGuidanceSummary {
  const rawWantedPenalty = gang.getWantedPenalty();
  const wantedPenaltyPct = Number.isFinite(rawWantedPenalty)
    ? Math.max(0, Math.min(100, (1 - rawWantedPenalty) * 100))
    : 0;
  const wantedLevel = Number.isFinite(gang.wanted) ? gang.wanted : 1;
  const wantedGainRate = Number.isFinite(gang.wantedGainRate) ? gang.wantedGainRate : 0;

  // Minimum wanted level is 1, so fresh gangs (respect=1, wanted=1) start at -50% and cannot reduce wanted further.
  const highWanted = wantedLevel > 1 && (wantedPenaltyPct >= 10 || (wantedGainRate > 0 && wantedPenaltyPct >= 5));
  const reduceWantedTask = gang.isHackingGang ? GangTaskNameEnum.EthicalHacking : GangTaskNameEnum.VigilanteJustice;
  const trainTask = gang.isHackingGang ? GangTaskNameEnum.TrainHacking : GangTaskNameEnum.TrainCombat;

  const rawRecruits = gang.getRecruitsAvailable();
  const recruitsAvailable = Number.isFinite(rawRecruits) && rawRecruits > 0 ? Math.floor(rawRecruits) : 0;
  const unassignedCount = gang.members.filter((m) => m.task === GangTaskNameEnum.Unassigned).length;
  const strongAscensionMembers = gang.members.filter(
    (m) => m.canAscend() && getMemberMaxAscensionGain(m, gang.isHackingGang) >= 1.5,
  );
  const territory = getTerritoryReadiness(gang, otherGangs);

  const allAlerts: GangAlert[] = [];

  if (territory.isRisky) {
    const ownPower = gang.getPower();
    const minOddsText = formatAlertPercent(territory.minWinChance * 100);
    const maxOddsText = formatAlertPercent(territory.maxWinChance * 100);
    const oddsRangeText = minOddsText === maxOddsText ? minOddsText : `${minOddsText}–${maxOddsText}`;
    const oddsText = ownPower < 2 ? "while Gang Power is very low" : `with low clash win odds (${oddsRangeText})`;
    allAlerts.push({
      id: "territory-risky",
      severity: ownPower < 2 || territory.minWinChance < 0.35 ? "error" : "warning",
      message: `Territory Clashes are ON ${oddsText} — members on Territory Warfare can permanently die! Turn Clashes OFF (clash chance decays gradually) and build Power safely first.`,
      actionTab: GANG_TAB.Territory,
      actionLabel: "Territory",
      critical: true,
    });
  }

  if (highWanted) {
    allAlerts.push({
      id: "high-wanted",
      severity: wantedPenaltyPct >= 35 ? "error" : "warning",
      message: `Wanted Level Penalty is -${formatAlertPercent(
        wantedPenaltyPct,
      )} on Money & Respect. Assign a member to ${reduceWantedTask} to lower Wanted Level back toward 1.`,
      actionTab: GANG_TAB.Management,
      actionLabel: "Management",
      critical: true,
    });
  }

  if (recruitsAvailable > 0) {
    allAlerts.push({
      id: "recruits-available",
      severity: "success",
      message: `${recruitsAvailable} gang recruit slot${recruitsAvailable === 1 ? "" : "s"} ready — recruit new member${
        recruitsAvailable === 1 ? "" : "s"
      } in Management!`,
      actionTab: GANG_TAB.Management,
      actionLabel: "Management",
      critical: true,
    });
  }

  if (unassignedCount > 0) {
    allAlerts.push({
      id: "unassigned-members",
      severity: "warning",
      message: `${unassignedCount} gang member${
        unassignedCount === 1 ? " is" : "s are"
      } Unassigned — assign ${trainTask}, Respect/Money tasks, or Territory Warfare.`,
      actionTab: GANG_TAB.Management,
      actionLabel: "Management",
      critical: true,
    });
  }

  if (strongAscensionMembers.length > 0) {
    const previewNames = strongAscensionMembers
      .slice(0, 3)
      .map((m) => m.name)
      .join(", ");
    const suffix = strongAscensionMembers.length > 3 ? "…" : "";
    allAlerts.push({
      id: "ascension-ready",
      severity: "success",
      message: `${strongAscensionMembers.length} member${
        strongAscensionMembers.length === 1 ? "" : "s"
      } ready for a strong Ascension (×1.50+ multiplier gain): ${previewNames}${suffix}.`,
      actionTab: GANG_TAB.Management,
      actionLabel: "Management",
      critical: false,
    });
  }

  const coreLoopSteps: GangLoopStep[] = [
    {
      id: "recruit-assign",
      title: "1. Recruit & Assign Tasks",
      detail: `First 3 members are free; assign ${trainTask} and Respect/Money tasks to build Respect and unlock up to 12 members.`,
    },
    {
      id: "train-ascend",
      title: "2. Train & Ascend for Multipliers",
      detail:
        "Ascend once a member's key multiplier gain reaches ~1.5x–2x+ (stats & non-Aug Equipment reset, while Gang Augmentations persist).",
    },
    {
      id: "wanted-equipment",
      title: "3. Manage Wanted Level & Equipment",
      detail: `Keep Wanted near 1 (${reduceWantedTask}) so Wanted Penalty does not slash Money & Respect; buy Equipment and permanent Gang Augmentations as Discount grows.`,
    },
    {
      id: "territory-power",
      title: "4. Build Territory Power Safely",
      detail:
        "Assign members to Territory Warfare while Clash Chance is 0% (Clashes OFF) to build Power at 0% death risk; enable Territory Clashes once clash win chance vs active rivals is strong (55–60%+).",
    },
  ];

  return {
    alerts: allAlerts.slice(0, 4),
    territory,
    highWanted,
    wantedPenaltyPct,
    recruitsAvailable,
    unassignedCount,
    strongAscensionCount: strongAscensionMembers.length,
    autoCollapsed: shouldAutoCollapseGangGuide(gang),
    coreLoopSteps,
  };
}
