import { EventEmitter } from "../../utils/EventEmitter";
import type { Sleeve } from "./Sleeve";

export const SleeveGuidanceEvents = new EventEmitter<[]>();

/**
 * Session-only UI preference for the Sleeves Quick-Start Guide.
 * `null` follows the automatic collapse rule (all sleeves at 0 shock and 100 sync);
 * `true` forces hidden; `false` forces expanded.
 */
let sleeveGuideDismissed: boolean | null = null;

export function isSleeveGuideDismissed(): boolean {
  return sleeveGuideDismissed === true;
}

export function getSleeveGuideManualState(): boolean | null {
  return sleeveGuideDismissed;
}

export function isSleeveGuideHidden(autoCollapsed: boolean): boolean {
  return sleeveGuideDismissed !== null ? sleeveGuideDismissed : autoCollapsed;
}

export function setSleeveGuideDismissed(dismissed: boolean): void {
  if (sleeveGuideDismissed === dismissed) return;
  sleeveGuideDismissed = dismissed;
  SleeveGuidanceEvents.emit();
}

export function resetSleeveGuideDismissal(): void {
  if (sleeveGuideDismissed === null) return;
  sleeveGuideDismissed = null;
  SleeveGuidanceEvents.emit();
}

export interface SleeveAlert {
  id: "idle-shocked" | "shocked-active" | "idle-ready" | "unsynced";
  severity: "error" | "warning" | "info" | "success";
  message: string;
  critical: boolean;
}

export interface SleeveLoopStep {
  id: string;
  title: string;
  detail: string;
}

export interface SleeveGuidanceOptions {
  disableSleeveExpAndAugmentation: boolean;
}

export interface SleeveGuidanceSummary {
  totalSleeves: number;
  idleCount: number;
  shockedCount: number;
  idleShockedCount: number;
  unsyncedCount: number;
  augReadyCount: number;
  alerts: SleeveAlert[];
  autoCollapsed: boolean;
  coreLoopSteps: SleeveLoopStep[];
}

function isSleeveShocked(sleeve: Sleeve): boolean {
  return sleeve.shock > 0;
}

function isSleeveZeroShock(sleeve: Sleeve): boolean {
  return Number.isFinite(sleeve.shock) && sleeve.shock <= 0;
}

function isSleeveUnsynced(sleeve: Sleeve): boolean {
  return Number.isFinite(sleeve.sync) && sleeve.sync < 100;
}

function isSleeveFullySynced(sleeve: Sleeve): boolean {
  return Number.isFinite(sleeve.sync) && sleeve.sync >= 100;
}

export function shouldAutoCollapseSleeveGuide(sleeves: readonly Sleeve[]): boolean {
  return sleeves.length > 0 && sleeves.every((s) => isSleeveZeroShock(s) && isSleeveFullySynced(s));
}

export function computeSleeveGuidance(
  sleeves: readonly Sleeve[],
  options: SleeveGuidanceOptions,
): SleeveGuidanceSummary {
  const { disableSleeveExpAndAugmentation } = options;
  const totalSleeves = sleeves.length;
  let idleCount = 0;
  let shockedCount = 0;
  let idleShockedCount = 0;
  let idleReadyUnsyncedCount = 0;
  let unsyncedCount = 0;
  let augReadyCount = 0;

  for (const sleeve of sleeves) {
    const isIdle = sleeve.currentWork === null;
    const shocked = isSleeveShocked(sleeve);
    const zeroShock = isSleeveZeroShock(sleeve);
    const unsynced = isSleeveUnsynced(sleeve);

    if (isIdle) idleCount++;
    if (shocked) shockedCount++;
    if (isIdle && shocked) idleShockedCount++;
    if (isIdle && !shocked && unsynced) idleReadyUnsyncedCount++;
    if (unsynced) unsyncedCount++;
    if (!disableSleeveExpAndAugmentation && zeroShock) augReadyCount++;
  }

  const alerts: SleeveAlert[] = [];

  if (totalSleeves > 0) {
    if (idleShockedCount > 0) {
      alerts.push({
        id: "idle-shocked",
        severity: "error",
        message: `${idleShockedCount} sleeve${
          idleShockedCount === 1 ? " is" : "s are"
        } Idle with Shock > 0 — Idle sleeves do NOT passively recover Shock! Assign Shock Recovery (3x faster) or an active task.`,
        critical: true,
      });
    }

    const activeShockedCount = shockedCount - idleShockedCount;
    if (activeShockedCount > 0) {
      alerts.push({
        id: "shocked-active",
        severity: "info",
        message: disableSleeveExpAndAugmentation
          ? `${activeShockedCount} active sleeve${activeShockedCount === 1 ? "" : "s"} still ${
              activeShockedCount === 1 ? "has" : "have"
            } Shock — Shock cuts Faction & Company Reputation gain (not Money).`
          : `${activeShockedCount} active sleeve${activeShockedCount === 1 ? "" : "s"} still ${
              activeShockedCount === 1 ? "has" : "have"
            } Shock — Shock cuts EXP & Reputation gain (not Money) and blocks Sleeve Augmentations until 0.`,
        critical: false,
      });
    }

    const idleReadyCount = idleCount - idleShockedCount;
    if (idleReadyCount > 0) {
      const syncHint =
        !disableSleeveExpAndAugmentation && idleReadyUnsyncedCount > 0 ? "Synchronize (if Sync < 100%) or " : "";
      const taskList = disableSleeveExpAndAugmentation
        ? "parallel Faction, Company, or Crime tasks."
        : "parallel Faction, Company, Crime, or training tasks.";
      alerts.push({
        id: "idle-ready",
        severity: "warning",
        message: `${idleReadyCount} sleeve${
          idleReadyCount === 1 ? " is" : "s are"
        } Idle — assign ${syncHint}${taskList}`,
        critical: true,
      });
    }

    if (!disableSleeveExpAndAugmentation && unsyncedCount > 0 && shockedCount === 0) {
      alerts.push({
        id: "unsynced",
        severity: "info",
        message: `${unsyncedCount} sleeve${
          unsyncedCount === 1 ? " has" : "s have"
        } Sync < 100% — run Synchronize so more sleeve EXP is shared with you and other sleeves.`,
        critical: false,
      });
    }
  }

  const coreLoopSteps: SleeveLoopStep[] = [
    {
      id: "clear-shock",
      title: "1. Clear Shock First",
      detail: disableSleeveExpAndAugmentation
        ? "Shock cuts Sleeve Faction & Company Reputation gain (not Money). Idle sleeves do NOT recover Shock; Shock Recovery is 3x faster than passive work and auto-stops at 0."
        : "Shock cuts Sleeve EXP & Reputation gain (not Money) and blocks Sleeve Augmentations until 0. Idle sleeves do NOT recover Shock; Shock Recovery is 3x faster than passive work and auto-stops at 0.",
    },
    {
      id: "raise-sync",
      title: "2. Raise Sync to 100%",
      detail: "Synchronize raises Sync up to 100% (auto-stops), sharing sleeve EXP with you and other sleeves.",
    },
    {
      id: "parallel-tasks",
      title: "3. Run Parallel Tasks",
      detail:
        "Each Company or Faction allows only 1 sleeve at a time. Gym & University training require Sector-12, Aevum, or Volhaven.",
    },
    {
      id: "sleeve-augs",
      title: "4. Install Sleeve Augmentations",
      detail: disableSleeveExpAndAugmentation
        ? "Sleeve Augmentations and EXP are disabled by your current run options."
        : "At 0 Shock, buy & install Sleeve Augmentations directly at base cost (resets only that sleeve's stat EXP, never resets you).",
    },
  ];

  return {
    totalSleeves,
    idleCount,
    shockedCount,
    idleShockedCount,
    unsyncedCount,
    augReadyCount,
    alerts: alerts.slice(0, 4),
    autoCollapsed: shouldAutoCollapseSleeveGuide(sleeves),
    coreLoopSteps,
  };
}
