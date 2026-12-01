import { CityName, CompletedProgramName, ComplexPage, SimplePage } from "@enums";
import { Player } from "@player";
import { currentNodeMults } from "../BitNode/BitNodeMultipliers";
import { CONSTANTS } from "../Constants";
import { Factions } from "../Faction/Factions";
import { favorNeededToDonate } from "../Faction/formulas/donation";
import { ITutorial } from "../InteractiveTutorial";
import { workerScripts } from "../Netscript/WorkerScripts";
import { GetServer } from "../Server/AllServers";
import { SpecialServers } from "../Server/data/SpecialServers";
import { Settings } from "../Settings/Settings";
import { formatRam } from "../ui/formatNumber";
import { Router } from "../ui/Router";
import {
  getDismissedAugResetTimestamp,
  PostResetRecoveryEvents,
  resetPostResetBannerDismissal,
  setDismissedAugResetTimestamp,
} from "./postResetRecoveryState";

export { PostResetRecoveryEvents, resetPostResetBannerDismissal };

const RECOVERY_BANNER_MAX_PLAYTIME_MS = 30 * 60 * 1000;

const PORT_OPENER_PROGRAMS: readonly CompletedProgramName[] = [
  CompletedProgramName.bruteSsh,
  CompletedProgramName.ftpCrack,
  CompletedProgramName.relaySmtp,
  CompletedProgramName.httpWorm,
  CompletedProgramName.sqlInject,
];

export type PostResetRecoveryStepId = "restart-scripts" | "rebuild-hacking" | "port-openers" | "rejoin-faction";

export type PostResetRecoveryAction =
  | {
      label: string;
      page: SimplePage.City | SimplePage.CreateProgram | SimplePage.Factions | SimplePage.Terminal;
    }
  | {
      label: string;
      page: ComplexPage.ScriptEditor;
    };

export interface PostResetRecoveryStep {
  id: PostResetRecoveryStepId;
  title: string;
  detail: string;
  completed: boolean;
  action: PostResetRecoveryAction;
}

export interface PostResetRecoveryState {
  hasProgress: boolean;
  installedAugCount: number;
  savedFavorCount: number;
  homeScriptCount: number;
  homeMaxRam: number;
  steps: PostResetRecoveryStep[];
  completedCount: number;
  totalSteps: number;
  allComplete: boolean;
  nextStep: PostResetRecoveryStep | null;
  showTerminalBanner: boolean;
  fingerprint: string;
}

function getNormalizedResetTimestamp(): number {
  return Number.isFinite(Player.lastAugReset) ? Player.lastAugReset : -1;
}

/** Dismisses the Terminal recovery banner for the current augmentation reset only (in-memory). */
export function dismissPostResetBanner(): void {
  setDismissedAugResetTimestamp(getNormalizedResetTimestamp());
}

/** Returns true if the Terminal recovery banner has been dismissed for the current reset. */
export function isPostResetBannerDismissed(): boolean {
  const dismissedAugResetTimestamp = getDismissedAugResetTimestamp();
  if (dismissedAugResetTimestamp === null) {
    return false;
  }
  return dismissedAugResetTimestamp === getNormalizedResetTimestamp();
}

export function getSavedFavorCount(): number {
  let count = 0;
  for (const faction of Object.values(Factions)) {
    if (Number.isFinite(faction.favor) && faction.favor > 0) {
      count++;
    }
  }
  return count;
}

export function hasSavedFavorFactions(): boolean {
  for (const faction of Object.values(Factions)) {
    if (Number.isFinite(faction.favor) && faction.favor > 0) {
      return true;
    }
  }
  return false;
}

export function hasPostResetProgress(): boolean {
  return Player.augmentations.length > 0 || hasSavedFavorFactions();
}

function hasAnyPortOpener(): boolean {
  return PORT_OPENER_PROGRAMS.some((program) => Player.hasProgram(program));
}

export function navigateToRecoveryAction(action: PostResetRecoveryAction): void {
  if (action.page === ComplexPage.ScriptEditor) {
    Router.toPage(ComplexPage.ScriptEditor, {
      files: new Map(),
      options: { vim: Settings.MonacoDefaultToVim, hostname: SpecialServers.Home },
    });
    return;
  }
  Router.toPage(action.page);
}

/** Computes live, zero-spoiler post-reset recovery checklist and Terminal banner visibility. */
export function getPostResetRecoveryState(): PostResetRecoveryState {
  const installedAugCount = Player.augmentations.length;
  const savedFavorCount = getSavedFavorCount();
  const hasProgress = installedAugCount > 0 || savedFavorCount > 0;

  const home = GetServer(SpecialServers.Home);
  const homeScriptCount = home?.scripts.size ?? 0;
  const homeMaxRam = home && Number.isFinite(home.maxRam) && home.maxRam > 0 ? home.maxRam : 0;
  const homeRamText = formatRam(homeMaxRam);

  const scriptHackGivesMoney = currentNodeMults.ScriptHackMoneyGain !== 0;
  const isSector12 = Player.city === CityName.Sector12;

  const scriptsCompleted =
    workerScripts.size > 0 || (Number.isFinite(Player.scriptProdSinceLastAug) && Player.scriptProdSinceLastAug > 0);
  const scriptsDetail = scriptsCompleted
    ? homeScriptCount > 0
      ? `Scripts active — your ${homeScriptCount} script${
          homeScriptCount === 1 ? "" : "s"
        } and ${homeRamText} on 'home' survived the reset.`
      : `Scripts active — your ${homeRamText} on 'home' survived the reset.`
    : homeScriptCount > 0
    ? `Your ${homeScriptCount} script${
        homeScriptCount === 1 ? "" : "s"
      } and ${homeRamText} on 'home' survived (just stopped on reset).${
        scriptHackGivesMoney
          ? " Re-run your starter script against 'n00dles' via Script Editor or Terminal ('ls')."
          : " Open Script Editor or Terminal ('ls') to restart your scripts."
      }`
    : `Your ${homeRamText} on 'home' survived. Open Script Editor or Terminal to create and run a starter script.`;

  const rawHacking = Player.skills.hacking;
  const safeHacking =
    rawHacking === Number.POSITIVE_INFINITY ? 10 : Number.isFinite(rawHacking) && rawHacking > 0 ? rawHacking : 0;
  const hackingDisplay = Math.min(10, Math.floor(safeHacking));
  const hackingCompleted = safeHacking >= 10;
  const hackingDetail = isSector12
    ? scriptHackGivesMoney
      ? "Your permanent multipliers speed up leveling — run scripts on 'n00dles' or study Computer Science for free at City -> Rothman University."
      : "Your permanent multipliers speed up leveling — study Computer Science for free at City -> Rothman University."
    : scriptHackGivesMoney
    ? "Your permanent multipliers speed up leveling — run scripts on 'n00dles' or study Computer Science at a University in City."
    : "Your permanent multipliers speed up leveling — study Computer Science at a University in City.";

  const hasTor = home !== null && Player.hasTorRouter();
  const hasAnyOpener = home !== null && hasAnyPortOpener();
  const portOpenersCompleted = hasTor || hasAnyOpener;
  const canAffordTor =
    !hasTor &&
    (Player.money === Number.POSITIVE_INFINITY ||
      (Number.isFinite(Player.money) && Player.money >= CONSTANTS.TorRouterCost));
  const portOpenersDetail = hasTor
    ? "TOR router owned — run 'buy -l' in Terminal to buy port openers instantly, or code them on Create Program."
    : hasAnyOpener
    ? "Port opener ready — keep rooting higher-port servers, or buy the TOR router ($200k at Tech Vendor 'V' in City) for 'buy -l'."
    : canAffordTor
    ? "You can afford the TOR router ($200k at Tech Vendor 'V' in City) — buy it, then run 'buy -l' in Terminal to purchase port openers instantly."
    : "Buy the TOR router ($200k at Tech Vendor 'V' in City) for 'buy -l', or code BruteSSH.exe on the Create Program page once Hacking reaches 50.";
  const portOpenersAction: PostResetRecoveryAction = canAffordTor
    ? { label: "City", page: SimplePage.City }
    : { label: "Create Program", page: SimplePage.CreateProgram };

  const joinedFactionCount = Player.factions.length;
  const factionCompleted = joinedFactionCount > 0;
  const invitesCount = Player.factionInvitations.length;
  const favorToDonate = favorNeededToDonate();
  const finiteDonateThreshold = Number.isFinite(favorToDonate) && favorToDonate > 0;
  const donateThresholdNote = finiteDonateThreshold ? ` (${favorToDonate} Favor unlocks cash donations)` : "";
  const factionDetail =
    invitesCount > 0
      ? `You have ${invitesCount} pending faction invitation${
          invitesCount === 1 ? "" : "s"
        } ready on the Factions page.${
          savedFavorCount > 0 && finiteDonateThreshold ? ` ${favorToDonate} Favor unlocks cash donations.` : ""
        }`
      : factionCompleted
      ? `You are a member of ${joinedFactionCount} faction${joinedFactionCount === 1 ? "" : "s"} this run.${
          savedFavorCount > 0
            ? ` ${savedFavorCount} faction${
                savedFavorCount === 1 ? "" : "s"
              } have Saved Favor (+1% rep gain per Favor)${donateThresholdNote}.`
            : finiteDonateThreshold
            ? ` Reaching ${favorToDonate} Favor unlocks cash donations.`
            : ""
        }`
      : savedFavorCount > 0
      ? `You have ${savedFavorCount} faction${
          savedFavorCount === 1 ? "" : "s"
        } with Saved Favor (+1% rep gain per Favor)${donateThresholdNote}. Check Factions to see re-join requirements.`
      : `Check Factions or Milestones to unlock your next faction for this run.${
          finiteDonateThreshold ? ` Reaching ${favorToDonate} Favor unlocks cash donations.` : ""
        }`;

  const steps: PostResetRecoveryStep[] = [
    {
      id: "restart-scripts",
      title: "Restart a script on home",
      detail: scriptsDetail,
      completed: scriptsCompleted,
      action: { label: "Script Editor", page: ComplexPage.ScriptEditor },
    },
    {
      id: "rebuild-hacking",
      title: `Rebuild Hacking level (${hackingDisplay} / 10)`,
      detail: hackingDetail,
      completed: hackingCompleted,
      action: { label: "City", page: SimplePage.City },
    },
    {
      id: "port-openers",
      title: "Re-unlock port openers",
      detail: portOpenersDetail,
      completed: portOpenersCompleted,
      action: portOpenersAction,
    },
    {
      id: "rejoin-faction",
      title: "Re-join a faction",
      detail: factionDetail,
      completed: factionCompleted,
      action: { label: "Factions", page: SimplePage.Factions },
    },
  ];

  let completedCount = 0;
  let completedMask = 0;
  let nextStep: PostResetRecoveryStep | null = null;
  for (let i = 0; i < steps.length; i++) {
    if (steps[i].completed) {
      completedCount++;
      completedMask |= 1 << i;
    } else if (nextStep === null) {
      nextStep = steps[i];
    }
  }
  const totalSteps = steps.length;
  const allComplete = completedCount === totalSteps;

  const isDismissed = isPostResetBannerDismissed();
  const withinEarlyWindow =
    Number.isFinite(Player.playtimeSinceLastAug) &&
    Player.playtimeSinceLastAug >= 0 &&
    Player.playtimeSinceLastAug < RECOVERY_BANNER_MAX_PLAYTIME_MS;

  const showTerminalBanner = !ITutorial.isRunning && hasProgress && !isDismissed && !allComplete && withinEarlyWindow;

  const fingerprint = [
    showTerminalBanner ? 1 : 0,
    hasProgress ? 1 : 0,
    installedAugCount,
    savedFavorCount,
    homeScriptCount,
    homeMaxRam,
    hackingDisplay,
    hasTor ? 1 : 0,
    hasAnyOpener ? 1 : 0,
    canAffordTor ? 1 : 0,
    joinedFactionCount,
    invitesCount,
    completedMask,
    isSector12 ? 1 : 0,
    scriptHackGivesMoney ? 1 : 0,
    finiteDonateThreshold ? favorToDonate : "none",
  ].join("|");

  return {
    hasProgress,
    installedAugCount,
    savedFavorCount,
    homeScriptCount,
    homeMaxRam,
    steps,
    completedCount,
    totalSteps,
    allComplete,
    nextStep,
    showTerminalBanner,
    fingerprint,
  };
}
