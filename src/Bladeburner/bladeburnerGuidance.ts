import { CityName } from "@enums";
import { EventEmitter } from "../utils/EventEmitter";
import type { Bladeburner } from "./Bladeburner";

export const BladeburnerGuidanceEvents = new EventEmitter<[]>();

export const BLADEBURNER_TAB = {
  General: 0,
  Contracts: 1,
  Operations: 2,
  BlackOps: 3,
  Skills: 4,
} as const;

export type BladeburnerTabIndex = (typeof BLADEBURNER_TAB)[keyof typeof BLADEBURNER_TAB];

export const BLADEBURNER_LOW_POP_THRESHOLD = 8e8;
export const BLADEBURNER_EXTREME_LOW_POP_THRESHOLD = 1e8;
export const BLADEBURNER_EXTREME_CHAOS_THRESHOLD = 1e4;

/**
 * Session-only UI preference for the Bladeburner Quick-Start Guide.
 * `null` follows the automatic collapse rule (`rank >= 100 || numBlackOpsComplete >= 1`);
 * `true` forces hidden; `false` forces expanded.
 */
let bladeburnerGuideDismissed: boolean | null = null;

export function isBladeburnerGuideDismissed(): boolean {
  return bladeburnerGuideDismissed === true;
}

export function getBladeburnerGuideManualState(): boolean | null {
  return bladeburnerGuideDismissed;
}

export function isBladeburnerGuideHidden(autoCollapsed: boolean): boolean {
  return bladeburnerGuideDismissed !== null ? bladeburnerGuideDismissed : autoCollapsed;
}

export function setBladeburnerGuideDismissed(dismissed: boolean): void {
  if (bladeburnerGuideDismissed === dismissed) return;
  bladeburnerGuideDismissed = dismissed;
  BladeburnerGuidanceEvents.emit();
}

export function resetBladeburnerGuideDismissal(): void {
  if (bladeburnerGuideDismissed === null) return;
  bladeburnerGuideDismissed = null;
  BladeburnerGuidanceEvents.emit();
}

export interface BladeburnerGuidanceParams {
  isFactionMember: boolean;
  isFactionBanned?: boolean;
  isPerformingRegularWork: boolean;
  hasSimulacrum: boolean;
  chaosThreshold: number;
  lowPopThreshold: number;
  factionRankReq: number;
  trackingChanceRange: readonly [number, number] | null;
  nextBlackOp: { name: string; reqdRank: number } | null;
  totalBlackOps: number;
}

export interface BladeburnerAlert {
  id:
    | "stamina-low"
    | "chaos-high"
    | "pop-low"
    | "faction-ready"
    | "blackop-ready"
    | "estimate-uncertain"
    | "unspent-sp"
    | "regular-work";
  severity: "error" | "warning" | "info" | "success";
  message: string;
  actionTab?: BladeburnerTabIndex;
  actionLabel?: string;
  critical: boolean;
}

export interface BladeburnerLoopStep {
  id: string;
  title: string;
  detail: string;
}

export interface BladeburnerGuidanceSummary {
  staminaLow: boolean;
  staminaPenaltyPct: number;
  chaosHigh: boolean;
  popLow: boolean;
  estimateUncertain: boolean;
  factionReadyToJoin: boolean;
  nextBlackOpReady: boolean;
  unspentSkillPoints: boolean;
  regularWorkNote: boolean;
  autoCollapsed: boolean;
  alerts: BladeburnerAlert[];
  coreLoopSteps: BladeburnerLoopStep[];
}

const CORE_LOOP_STEPS: readonly BladeburnerLoopStep[] = [
  {
    id: "stamina",
    title: "1. Keep Stamina >= 50%",
    detail:
      "Falling below 50% penalizes Contract, Operation, and BlackOp success rates. Recover in Hyperbolic Regeneration Chamber or run 0-stamina Field Analysis / Diplomacy (Training drains stamina).",
  },
  {
    id: "city-health",
    title: "2. Keep City Chaos < 50 & Population Healthy",
    detail:
      "High Chaos or low Synthoid population hurts Contract/Operation odds — lower Chaos with Diplomacy (General) or use free ($0) Travel to another city.",
  },
  {
    id: "contracts-ops",
    title: "3. Field Analysis -> Contracts -> Operations",
    detail:
      "Run Field Analysis to tighten success-chance estimates, then grind Contracts and Operations to earn Rank and Skill Points.",
  },
  {
    id: "skills-blackops",
    title: "4. Spend Skill Points & Tackle BlackOps",
    detail:
      "Invest Skill Points in Skills to boost success rates & speed, then tackle each BlackOp once your Rank and success chance are high.",
  },
];

export function getBladeburnerGuidanceSummary(
  bladeburner: Bladeburner,
  params: BladeburnerGuidanceParams,
): BladeburnerGuidanceSummary {
  const currentCity = bladeburner.cities[bladeburner.city];
  const maxStamina = bladeburner.maxStamina;
  const stamina = bladeburner.stamina;

  const staminaLow =
    Number.isFinite(maxStamina) && maxStamina > 0 && (!Number.isFinite(stamina) || stamina < 0.5 * maxStamina);
  const safeStamina = Number.isFinite(stamina) && stamina > 0 ? stamina : 0;
  const rawPenaltyPct = staminaLow ? (1 - Math.min(1, safeStamina / (0.5 * maxStamina))) * 100 : 0;
  const staminaPenaltyPct = staminaLow ? Math.round(rawPenaltyPct * 10) / 10 : 0;
  const formattedStaminaPenalty =
    rawPenaltyPct > 0 && staminaPenaltyPct === 0 ? "<0.1%" : `${staminaPenaltyPct.toFixed(1)}%`;

  const chaos = currentCity?.chaos ?? 0;
  const chaosHigh = Number.isFinite(chaos) && chaos >= params.chaosThreshold;

  // Strictly read ONLY `popEst` (never true hidden `pop`) to prevent spoiling unanalyzed population.
  const popEst = currentCity?.popEst ?? 0;
  const popLow = Boolean(currentCity && Number.isFinite(popEst) && popEst < params.lowPopThreshold);

  const estimateUncertain =
    params.trackingChanceRange !== null &&
    Number.isFinite(params.trackingChanceRange[0]) &&
    Number.isFinite(params.trackingChanceRange[1]) &&
    params.trackingChanceRange[0] < params.trackingChanceRange[1];

  const rank = Number.isFinite(bladeburner.rank) ? bladeburner.rank : 0;
  const factionReadyToJoin = rank >= params.factionRankReq && !params.isFactionMember && !params.isFactionBanned;
  const nextBlackOpReady =
    params.nextBlackOp !== null && Number.isFinite(params.nextBlackOp.reqdRank) && rank >= params.nextBlackOp.reqdRank;
  const unspentSkillPoints = Number.isFinite(bladeburner.skillPoints) && bladeburner.skillPoints > 0;
  const regularWorkNote = params.isPerformingRegularWork && !params.hasSimulacrum;

  const alerts: BladeburnerAlert[] = [];

  if (staminaLow) {
    alerts.push({
      id: "stamina-low",
      severity: staminaPenaltyPct >= 50 ? "error" : "warning",
      message: `Stamina is below 50% (-${formattedStaminaPenalty} penalty to Contract, Operation, and BlackOp success rates). Recover in Hyperbolic Regeneration Chamber, or run 0-stamina Field Analysis / Diplomacy (Training drains stamina).`,
      actionTab: BLADEBURNER_TAB.General,
      actionLabel: "General",
      critical: true,
    });
  }

  if (chaosHigh) {
    alerts.push({
      id: "chaos-high",
      severity: chaos >= BLADEBURNER_EXTREME_CHAOS_THRESHOLD ? "error" : "warning",
      message: `City Chaos is high (above ${params.chaosThreshold} scales Contract/Operation difficulty upward). Run Diplomacy in General or use free ($0) Travel to a calmer city.`,
      actionTab: BLADEBURNER_TAB.General,
      actionLabel: "General",
      critical: true,
    });
  }

  if (popLow) {
    alerts.push({
      id: "pop-low",
      severity: popEst <= BLADEBURNER_EXTREME_LOW_POP_THRESHOLD ? "error" : "warning",
      message: `Estimated Synthoid population is low in ${bladeburner.city}, reducing Contract/Operation success rates. Use free ($0) Travel to move to a higher-population city.`,
      critical: true,
    });
  }

  if (factionReadyToJoin) {
    alerts.push({
      id: "faction-ready",
      severity: "success",
      message: `Rank ${params.factionRankReq}+ reached — click Faction in Stats to join the Bladeburners faction!`,
      critical: true,
    });
  }

  if (nextBlackOpReady && params.nextBlackOp !== null) {
    alerts.push({
      id: "blackop-ready",
      severity: "success",
      message: `Next BlackOp (${params.nextBlackOp.name}) rank requirement met — check BlackOps tab when your success chance is high!`,
      actionTab: BLADEBURNER_TAB.BlackOps,
      actionLabel: "BlackOps",
      critical: true,
    });
  }

  if (estimateUncertain) {
    alerts.push({
      id: "estimate-uncertain",
      severity: "info",
      message:
        "Wide success-chance ranges reflect city population estimate uncertainty — run Field Analysis (General) to narrow them.",
      actionTab: BLADEBURNER_TAB.General,
      actionLabel: "General",
      critical: false,
    });
  }

  if (unspentSkillPoints) {
    alerts.push({
      id: "unspent-sp",
      severity: "info",
      message: "You have unspent Skill Points — open Skills to boost success rates & speed.",
      actionTab: BLADEBURNER_TAB.Skills,
      actionLabel: "Skills",
      critical: false,
    });
  }

  if (regularWorkNote) {
    alerts.push({
      id: "regular-work",
      severity: "info",
      message:
        "Note: Starting a Bladeburner action cancels regular work until you obtain an augmentation that allows multitasking.",
      critical: false,
    });
  }

  const completedOps = Number.isFinite(bladeburner.numBlackOpsComplete) ? bladeburner.numBlackOpsComplete : 0;
  const autoCollapsed = rank >= 100 || completedOps >= 1;

  return {
    staminaLow,
    staminaPenaltyPct,
    chaosHigh,
    popLow,
    estimateUncertain,
    factionReadyToJoin,
    nextBlackOpReady,
    unspentSkillPoints,
    regularWorkNote,
    autoCollapsed,
    alerts,
    coreLoopSteps: [...CORE_LOOP_STEPS],
  };
}

export interface BladeburnerCityIntel {
  cityName: CityName;
  isCurrent: boolean;
  popEst: number;
  comms: number;
  chaos: number;
  isHighChaos: boolean;
  isExtremelyHighChaos: boolean;
  isLowPop: boolean;
  isExtremelyLowPop: boolean;
}

export function getBladeburnerCityIntel(
  bladeburner: Bladeburner,
  params: { chaosThreshold: number; lowPopThreshold: number },
): BladeburnerCityIntel[] {
  return Object.values(CityName).map((cityName) => {
    const city = bladeburner.cities[cityName];
    // Strictly read ONLY `popEst`, `comms`, `chaos` — NEVER true hidden `city.pop`.
    const popEst = city && Number.isFinite(city.popEst) ? Math.max(0, city.popEst) : 0;
    const comms = city && Number.isFinite(city.comms) ? Math.max(0, city.comms) : 0;
    const chaos = city && Number.isFinite(city.chaos) ? Math.max(0, city.chaos) : 0;
    return {
      cityName,
      isCurrent: bladeburner.city === cityName,
      popEst,
      comms,
      chaos,
      isHighChaos: chaos >= params.chaosThreshold,
      isExtremelyHighChaos: chaos >= BLADEBURNER_EXTREME_CHAOS_THRESHOLD,
      isLowPop: popEst < params.lowPopThreshold,
      isExtremelyLowPop: popEst <= BLADEBURNER_EXTREME_LOW_POP_THRESHOLD,
    };
  });
}
