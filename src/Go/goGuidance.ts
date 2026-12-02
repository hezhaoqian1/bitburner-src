import { GoColor, GoOpponent } from "@enums";
import { EventEmitter } from "../utils/EventEmitter";

export type GoGuideManualState = "default" | "hidden" | "shown";

export interface GoScoreSideSummary {
  pieces: number;
  territory: number;
  komi?: number;
  sum: number;
}

export interface GoGuidanceInput {
  opponent: GoOpponent;
  boardSize: number;
  komi: number;
  blackScore: GoScoreSideSummary;
  whiteScore: GoScoreSideSummary;
  previousPlayer: GoColor | null;
  passCount: number;
  gameOver: boolean;
  hasLegalMove: boolean;
  aiThinking: boolean;
  totalWins: number;
  storedCycles: number;
}

export type GoAlertSeverity = "error" | "warning" | "info" | "success";

export interface GoAlert {
  id: string;
  severity: GoAlertSeverity;
  text: string;
  critical: boolean;
}

export interface GoCoreLoopStep {
  title: string;
  detail: string;
}

export interface GoGuidanceSnapshot {
  alerts: GoAlert[];
  autoCollapsed: boolean;
  coreLoopSteps: readonly GoCoreLoopStep[];
  summaryLine: string;
}

export const GoGuidanceEvents = new EventEmitter<[]>();

let manualGuideState: GoGuideManualState = "default";

export function isGoGuideDismissed(): boolean {
  return manualGuideState === "hidden";
}

export function getGoGuideManualState(): GoGuideManualState {
  return manualGuideState;
}

export function isGoGuideHidden(autoCollapsed: boolean): boolean {
  if (manualGuideState === "hidden") {
    return true;
  }
  if (manualGuideState === "shown") {
    return false;
  }
  return autoCollapsed;
}

export function setGoGuideDismissed(dismissed: boolean): void {
  const next: GoGuideManualState = dismissed ? "hidden" : "shown";
  if (manualGuideState === next) {
    return;
  }
  manualGuideState = next;
  GoGuidanceEvents.emit();
}

export function resetGoGuideDismissal(): void {
  if (manualGuideState === "default") {
    return;
  }
  manualGuideState = "default";
  GoGuidanceEvents.emit();
}

const CORE_LOOP_STEPS: readonly GoCoreLoopStep[] = [
  {
    title: "1. Surround Nodes & Protect Liberties",
    detail:
      "Place routers on empty nodes to claim territory. Flashing routers have 1 open port (liberty) left; offline (no signal) nodes cannot be claimed.",
  },
  {
    title: "2. Form Two Eyes & Avoid Ko",
    detail:
      "Groups with two separate enclosed empty pockets (eyes) cannot be captured. Suicide (unless capturing) and immediately repeating a prior board state (Ko) are illegal.",
  },
  {
    title: "3. Pass Twice to Score",
    detail:
      "Two consecutive passes end the subnet. Area score = your routers + surrounded empty nodes (+ opponent's Komi). Even losses grant Node Power from captured nodes.",
  },
  {
    title: "4. Build Streaks & Automate",
    detail:
      "Node Power grants passive faction stat multipliers; 2+ win streaks convert bonus reputation straight into Faction Favor for joined factions; automate with ns.go.*.",
  },
];

function safeScoreSum(value: number): number {
  return Number.isFinite(value) ? value : 0;
}

export function computeGoGuidance(input: GoGuidanceInput): GoGuidanceSnapshot {
  const alerts: GoAlert[] = [];
  const safeBoardSize = Number.isFinite(input.boardSize) && input.boardSize > 0 ? Math.floor(input.boardSize) : 7;
  const safeKomi = Number.isFinite(input.komi) && input.komi >= 0 ? input.komi : 0;
  const safeWins = Number.isFinite(input.totalWins) && input.totalWins > 0 ? Math.floor(input.totalWins) : 0;
  const safeStoredCycles =
    Number.isFinite(input.storedCycles) && input.storedCycles > 0 ? Math.floor(input.storedCycles) : 0;
  const safePassCount = Number.isFinite(input.passCount) && input.passCount > 0 ? Math.floor(input.passCount) : 0;

  if (input.gameOver) {
    alerts.push({
      id: "game-complete",
      severity: "success",
      text: "Subnet complete and scored — review the final score or start a new subnet.",
      critical: true,
    });
  } else {
    const opponentPassedLastTurn =
      safePassCount > 0 && (input.opponent === GoOpponent.none || input.previousPlayer === GoColor.white);
    if (opponentPassedLastTurn) {
      alerts.push({
        id: "opponent-passed",
        severity: "warning",
        text: "Opponent passed last turn — click End Game to finish and score now, or keep placing routers.",
        critical: true,
      });
    }

    if (!input.aiThinking && !input.hasLegalMove) {
      alerts.push({
        id: "no-legal-moves",
        severity: "warning",
        text: "No legal moves remain — pass your turn to finish and score the match.",
        critical: true,
      });
    }
  }

  if (input.opponent === GoOpponent.none) {
    alerts.push({
      id: "practice-mode",
      severity: "info",
      text: "Practice board active — no faction stat multipliers or win-streak favor are awarded here.",
      critical: false,
    });
  }

  if (safeWins === 0 && !input.gameOver) {
    alerts.push({
      id: "first-game",
      severity: "info",
      text: "First match tip: flashing routers have only 1 open port (liberty) left — connect or defend them before they are captured.",
      critical: false,
    });
  }

  if (safeStoredCycles > 0 && !input.gameOver) {
    alerts.push({
      id: "bonus-time",
      severity: "success",
      text: "Offline Bonus Time active — opponent move evaluation runs 5× faster (40ms vs 200ms).",
      critical: false,
    });
  }

  const blackSum = safeScoreSum(input.blackScore.sum);
  const whiteSum = safeScoreSum(input.whiteScore.sum);
  const opponentLabel = input.opponent === GoOpponent.none ? "White" : "Opponent";

  return {
    alerts: alerts.slice(0, 4),
    autoCollapsed: safeWins >= 5,
    coreLoopSteps: CORE_LOOP_STEPS,
    summaryLine: `${safeBoardSize}×${safeBoardSize} · Komi ${safeKomi} · You ${blackSum} vs ${opponentLabel} ${whiteSum}`,
  };
}
