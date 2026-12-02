import { EventEmitter } from "../../utils/EventEmitter";

export type DarknetGuideManualState = "default" | "hidden" | "shown";

export type DarknetAlertSeverity = "error" | "warning" | "info" | "success";

export interface DarknetAlert {
  id: string;
  severity: DarknetAlertSeverity;
  text: string;
  critical: boolean;
}

export interface DarknetCoreLoopStep {
  title: string;
  detail: string;
}

export interface DarknetGuidanceInput {
  authenticatedNonRootCount: number;
  visibleNonRootCount: number;
  maxAuthedDepth: number;
  totalCaches: number;
  totalBlockedRam: number;
  stasisCount: number;
  instability: number;
  backdooredCount: number;
  frozenCount: number;
  isWebstormLocked: boolean;
  storedCycles: number;
}

export interface DarknetGuidanceSnapshot {
  summaryLine: string;
  alerts: DarknetAlert[];
  autoCollapsed: boolean;
  coreLoopSteps: readonly DarknetCoreLoopStep[];
  legendLine: string;
}

export const DarknetGuidanceEvents = new EventEmitter<[]>();

let manualGuideState: DarknetGuideManualState = "default";

export function isDarknetGuideDismissed(): boolean {
  return manualGuideState === "hidden";
}

export function getDarknetGuideManualState(): DarknetGuideManualState {
  return manualGuideState;
}

export function isDarknetGuideHidden(autoCollapsed: boolean): boolean {
  if (manualGuideState === "hidden") {
    return true;
  }
  if (manualGuideState === "shown") {
    return false;
  }
  return autoCollapsed;
}

export function setDarknetGuideDismissed(dismissed: boolean): void {
  const next: DarknetGuideManualState = dismissed ? "hidden" : "shown";
  if (manualGuideState === next) {
    return;
  }
  manualGuideState = next;
  DarknetGuidanceEvents.emit();
}

export function resetDarknetGuideDismissal(): void {
  if (manualGuideState === "default") {
    return;
  }
  manualGuideState = "default";
  DarknetGuidanceEvents.emit();
}

const CORE_LOOP_STEPS: readonly DarknetCoreLoopStep[] = [
  {
    title: "1. Authenticate Adjacent Nodes",
    detail:
      "Click any server marked [ auth required ] connected to an already-authenticated node (starting from darkweb), or automate logins with ns.dnet.authenticate().",
  },
  {
    title: "2. Read Hints & Scrape Logs",
    detail:
      "Each server shows a password hint, format, and recent logs. Use ns.dnet.heartbleed() to capture extra clues and earn Charisma XP as you breach deeper.",
  },
  {
    title: "3. Claim Caches & Free Blocked RAM",
    detail:
      "Authenticated servers can hold .cache files (claim via `run <file>.cache`) and owner-blocked RAM (free via ns.dnet.memoryReallocation()).",
  },
  {
    title: "4. Manage Instability & Stasis",
    detail:
      "More than 2 non-stasis backdoors plus frozen servers increase authentication timeout instability (3% each, up to 50%). Stasis links keep key servers anchored.",
  },
];

const BORDER_BADGE_LEGEND =
  "Legend: Gold = Stasis Link · Green = Running Scripts · Blue = Frozen (0 RAM) · Red Door = Backdoor · Box = Cache · Padlock = Blocked RAM";

function safeCount(value: number): number {
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

function safeNonNegative(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

export function computeDarknetGuidance(input: DarknetGuidanceInput): DarknetGuidanceSnapshot {
  const authed = safeCount(input.authenticatedNonRootCount);
  const visible = Math.max(authed, safeCount(input.visibleNonRootCount));
  const maxDepth = safeCount(input.maxAuthedDepth);
  const caches = safeCount(input.totalCaches);
  const blockedRam = safeNonNegative(input.totalBlockedRam);
  const stasis = safeCount(input.stasisCount);
  const instability = Number.isFinite(input.instability) ? Math.max(0, Math.min(1, input.instability)) : 0;
  const backdoored = safeCount(input.backdooredCount);
  const frozen = safeCount(input.frozenCount);
  const storedCycles = safeCount(input.storedCycles);

  const alerts: DarknetAlert[] = [];

  if (input.isWebstormLocked) {
    alerts.push({
      id: "webstorm",
      severity: "warning",
      text: "Webstorm in progress — network topology is actively mutating and locked until the storm clears.",
      critical: true,
    });
  }

  if (!input.isWebstormLocked && instability >= 0.1) {
    alerts.push({
      id: "high-instability",
      severity: "warning",
      text: `High instability (${(instability * 100).toFixed(
        1,
      )}%) — ${backdoored} non-stasis backdoored and ${frozen} frozen servers (over 2 backdoors + frozen add 3% each, up to 50%) can cause 408 Request Timeout errors.`,
      critical: true,
    });
  }

  if (authed === 0) {
    alerts.push({
      id: "first-breach",
      severity: "info",
      text: "Getting started: click an adjacent [ auth required ] server connected to darkweb (or call ns.dnet.authenticate()) to breach your first node.",
      critical: false,
    });
  }

  if (caches > 0) {
    alerts.push({
      id: "caches-ready",
      severity: "success",
      text: `${caches} reward ${
        caches === 1 ? "cache" : "caches"
      } available on authenticated servers — connect and execute \`run <file>.cache\` to claim.`,
      critical: false,
    });
  }

  if (blockedRam > 0) {
    alerts.push({
      id: "blocked-ram",
      severity: "info",
      text: `${
        Math.round(blockedRam * 10) / 10
      } GB of RAM is blocked across authenticated servers — use ns.dnet.memoryReallocation() to free it.`,
      critical: false,
    });
  }

  const baseSummary = `Authed: ${authed}/${visible} visible · Depth ${maxDepth} · Caches: ${caches} · Stasis: ${stasis}`;
  const summaryLine = storedCycles > 0 ? `${baseSummary} · Bonus Time` : baseSummary;

  return {
    summaryLine,
    alerts: alerts.slice(0, 4),
    autoCollapsed: authed >= 5,
    coreLoopSteps: CORE_LOOP_STEPS,
    legendLine: BORDER_BADGE_LEGEND,
  };
}
