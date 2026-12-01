import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { TTheme } from "../../src/Themes/ui/Theme";
import { Player } from "@player";
import {
  AugmentationName,
  CityName,
  CompletedProgramName,
  ComplexPage,
  FactionDiscovery,
  FactionName,
  SimplePage,
} from "@enums";
import { PlayerOwnedAugmentation } from "../../src/Augmentation/PlayerOwnedAugmentation";
import { InstalledAugmentations } from "../../src/Augmentation/ui/InstalledAugmentations";
import { currentNodeMults } from "../../src/BitNode/BitNodeMultipliers";
import { Factions } from "../../src/Faction/Factions";
import { GameCycleEvents } from "../../src/GameCycleEvents";
import { ITutorial } from "../../src/InteractiveTutorial";
import {
  dismissPostResetBanner,
  getPostResetRecoveryState,
  isPostResetBannerDismissed,
  resetPostResetBannerDismissal,
} from "../../src/Milestones/postResetRecovery";
import { MilestonesRoot } from "../../src/Milestones/ui/MilestonesRoot";
import { PostResetRecoveryBanner } from "../../src/Milestones/ui/PostResetRecoveryBanner";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import type { WorkerScript } from "../../src/Netscript/WorkerScript";
import { resolveScriptFilePath } from "../../src/Paths/ScriptFilePath";
import { prestigeAugmentation } from "../../src/Prestige";
import { ProgramsRoot } from "../../src/Programs/ui/ProgramsRoot";
import { AddToAllServers, DeleteServer, GetServer } from "../../src/Server/AllServers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Settings } from "../../src/Settings/Settings";
import { SidebarRoot } from "../../src/Sidebar/ui/SidebarRoot";
import { Terminal } from "../../src/Terminal";
import { TerminalRoot } from "../../src/Terminal/ui/TerminalRoot";
import { ActiveScriptsPage } from "../../src/ui/ActiveScripts/ActiveScriptsPage";
import { Page, Router } from "../../src/ui/Router";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function withTheme(node: React.ReactElement): React.ReactElement {
  return React.createElement(TTheme, null, node);
}

function findButtonByText(root: ParentNode, text: string): HTMLButtonElement | undefined {
  return Array.from(root.querySelectorAll("button")).find((btn) => btn.textContent?.trim() === text);
}

describe("Wave U10 — Post-First-Reset Lightweight Recovery Guide & Empty States", () => {
  let host: HTMLDivElement;
  let savedTerminalHistory: typeof Terminal.outputHistory = [];
  let origScriptHackMoneyGain = 1;
  let origFavorToDonate = 1;
  let origTutorialRunning = false;
  let origMonacoDefaultToVim = false;

  beforeAll(() => {
    initGameEnvironment();
    if (typeof window.matchMedia !== "function") {
      Object.defineProperty(window, "matchMedia", {
        writable: true,
        value: () => ({
          matches: false,
          media: "",
          onchange: null,
          addListener: () => {},
          removeListener: () => {},
          addEventListener: () => {},
          removeEventListener: () => {},
          dispatchEvent: () => false,
        }),
      });
    }
    if (typeof window.ResizeObserver !== "function") {
      class MockResizeObserver {
        observe(): void {}
        unobserve(): void {}
        disconnect(): void {}
      }
      Object.defineProperty(window, "ResizeObserver", {
        writable: true,
        value: MockResizeObserver,
      });
    }
  });

  beforeEach(() => {
    savedTerminalHistory = Terminal.outputHistory.slice();
    origScriptHackMoneyGain = currentNodeMults.ScriptHackMoneyGain;
    origFavorToDonate = currentNodeMults.FavorToDonateToFaction;
    origTutorialRunning = ITutorial.isRunning;
    origMonacoDefaultToVim = Settings.MonacoDefaultToVim;
    Settings.MonacoDefaultToVim = false;

    setupBasicTestingEnvironment();
    workerScripts.clear();
    resetPostResetBannerDismissal();
    ITutorial.isRunning = false;
    Player.queuedAugmentations = [];
    Player.augmentations = [];
    Player.factions = [];
    Player.factionInvitations = [];
    Player.factionRumors.clear();
    Player.sourceFiles.clear();
    Player.exploits = [];
    Player.skills.hacking = 1;
    Player.money = 1000;
    Player.city = CityName.Sector12;
    Player.playtimeSinceLastAug = 5_000;
    Player.lastAugReset = 1_700_000_000_000;
    Player.scriptProdSinceLastAug = 0;

    for (const faction of Object.values(Factions)) {
      faction.prestigeSourceFile();
      faction.discovery = FactionDiscovery.unknown;
    }

    const home = Player.getHomeComputer();
    home.scripts.clear();
    home.programs = [CompletedProgramName.nuke];
    home.serversOnNetwork = home.serversOnNetwork.filter((s) => s !== SpecialServers.DarkWeb);
    home.maxRam = 32;

    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    workerScripts.clear();
    resetPostResetBannerDismissal();
    currentNodeMults.ScriptHackMoneyGain = origScriptHackMoneyGain;
    currentNodeMults.FavorToDonateToFaction = origFavorToDonate;
    ITutorial.isRunning = origTutorialRunning;
    Settings.MonacoDefaultToVim = origMonacoDefaultToVim;
    Terminal.outputHistory = savedTerminalHistory.slice();
    jest.restoreAllMocks();
  });

  test("U10-1: fresh Run 1 hides recovery banner, and interactive tutorial always suppresses it", () => {
    const freshState = getPostResetRecoveryState();
    expect(freshState.hasProgress).toBe(false);
    expect(freshState.showTerminalBanner).toBe(false);

    // Even after installing augmentations, tutorial suppresses the Terminal banner
    Player.augmentations = [new PlayerOwnedAugmentation(AugmentationName.BitWire)];
    ITutorial.isRunning = true;
    const tutorialState = getPostResetRecoveryState();
    expect(tutorialState.hasProgress).toBe(true);
    expect(tutorialState.showTerminalBanner).toBe(false);
  });

  test("U10-2: first-reset wake-up tracks all 4 live steps accurately and auto-hides at 4/4", () => {
    const home = Player.getHomeComputer();
    const starterPath = resolveScriptFilePath("early-hack.js");
    expect(starterPath).not.toBeNull();
    if (starterPath) {
      home.writeToScriptFile(starterPath, "export async function main(ns) { await ns.hack('n00dles'); }");
    }
    Player.augmentations = [
      new PlayerOwnedAugmentation(AugmentationName.BitWire),
      new PlayerOwnedAugmentation(AugmentationName.NeuroFluxGovernor),
    ];
    Factions[FactionName.CyberSec].setFavor(25);

    const s0 = getPostResetRecoveryState();
    expect(s0.hasProgress).toBe(true);
    expect(s0.showTerminalBanner).toBe(true);
    expect(s0.completedCount).toBe(0);
    expect(s0.totalSteps).toBe(4);
    expect(s0.nextStep?.id).toBe("restart-scripts");
    expect(s0.steps[0].detail).toContain("1 script");
    expect(s0.steps[0].detail).toContain("32.00GB");
    expect(s0.steps[1].detail).toContain("Rothman University");
    expect(s0.steps[2].action).toEqual({ label: "Create Program", page: SimplePage.CreateProgram });

    // Step 1: running script completes restart-scripts
    workerScripts.set(1, {} as WorkerScript);
    const s1 = getPostResetRecoveryState();
    expect(s1.steps[0].completed).toBe(true);
    expect(s1.completedCount).toBe(1);
    expect(s1.nextStep?.id).toBe("rebuild-hacking");

    // Also completes if scriptProdSinceLastAug > 0 even after worker stops
    workerScripts.clear();
    Player.scriptProdSinceLastAug = 150;
    expect(getPostResetRecoveryState().steps[0].completed).toBe(true);

    // Step 2: Hacking >= 10 completes rebuild-hacking
    Player.skills.hacking = 9;
    expect(getPostResetRecoveryState().steps[1].completed).toBe(false);
    Player.skills.hacking = 10;
    const s2 = getPostResetRecoveryState();
    expect(s2.steps[1].completed).toBe(true);
    expect(s2.completedCount).toBe(2);
    expect(s2.nextStep?.id).toBe("port-openers");

    // Step 3: Formulas.exe + NUKE.exe MUST NOT complete port-openers!
    home.programs.push(CompletedProgramName.formulas);
    expect(getPostResetRecoveryState().steps[2].completed).toBe(false);

    // Reaching $200k before TOR flips step 3 action to City
    Player.money = 200_000;
    const s2Afford = getPostResetRecoveryState();
    expect(s2Afford.steps[2].completed).toBe(false);
    expect(s2Afford.steps[2].action).toEqual({ label: "City", page: SimplePage.City });
    expect(s2Afford.steps[2].detail).toContain("You can afford the TOR router");

    // Owning BruteSSH.exe (or TOR) completes step 3
    home.programs.push(CompletedProgramName.bruteSsh);
    const s3 = getPostResetRecoveryState();
    expect(s3.steps[2].completed).toBe(true);
    expect(s3.completedCount).toBe(3);
    expect(s3.nextStep?.id).toBe("rejoin-faction");

    // Step 4: joining any faction reaches 4/4 and auto-hides Terminal banner
    Player.factions.push(FactionName.CyberSec);
    const s4 = getPostResetRecoveryState();
    expect(s4.steps[3].completed).toBe(true);
    expect(s4.completedCount).toBe(4);
    expect(s4.allComplete).toBe(true);
    expect(s4.nextStep).toBeNull();
    expect(s4.showTerminalBanner).toBe(false);
  });

  test("U10-3: Soft Reset (0 augs, saved favor), BN8, non-Sector-12, 30-min window, null home & non-finite guards", () => {
    // Soft Reset with 0 augs and 1 favor faction
    Factions[FactionName.CyberSec].setFavor(18.5);
    const softState = getPostResetRecoveryState();
    expect(softState.hasProgress).toBe(true);
    expect(softState.installedAugCount).toBe(0);
    expect(softState.savedFavorCount).toBe(1);
    expect(softState.showTerminalBanner).toBe(true);

    act(() => {
      ReactDOM.render(withTheme(React.createElement(PostResetRecoveryBanner, { variant: "terminal" })), host);
    });
    expect(host.textContent).toContain("1 Saved Favor faction");
    expect(host.textContent).not.toContain("0 permanent Aug");

    // BN8 (ScriptHackMoneyGain === 0) omits n00dles; non-Sector-12 omits Rothman University
    currentNodeMults.ScriptHackMoneyGain = 0;
    Player.city = CityName.Volhaven;
    const bn8State = getPostResetRecoveryState();
    expect(bn8State.steps[0].detail).not.toContain("n00dles");
    expect(bn8State.steps[1].detail).not.toContain("n00dles");
    expect(bn8State.steps[1].detail).not.toContain("Rothman University");
    expect(bn8State.steps[1].detail).toContain("University in City");

    // Early-run 30-min cap + non-finite playtime guards
    Player.playtimeSinceLastAug = 29 * 60 * 1000;
    expect(getPostResetRecoveryState().showTerminalBanner).toBe(true);
    Player.playtimeSinceLastAug = 30 * 60 * 1000;
    expect(getPostResetRecoveryState().showTerminalBanner).toBe(false);
    Player.playtimeSinceLastAug = Number.NaN;
    expect(getPostResetRecoveryState().showTerminalBanner).toBe(false);
    Player.playtimeSinceLastAug = 1000;

    // Non-finite stats / money / favor / donation multiplier never crash or print Infinity Favor
    Player.skills.hacking = Number.NaN;
    Player.money = Number.POSITIVE_INFINITY;
    Player.lastAugReset = Number.NaN;
    currentNodeMults.FavorToDonateToFaction = Number.POSITIVE_INFINITY;
    const edgeState = getPostResetRecoveryState();
    expect(edgeState.steps[1].title).toBe("Rebuild Hacking level (0 / 10)");
    expect(edgeState.steps[3].detail).not.toContain("Infinity Favor");
    expect(edgeState.steps[2].action).toEqual({ label: "City", page: SimplePage.City });

    // Null-safe when home server is temporarily absent from AllServers
    const savedHome = GetServer(SpecialServers.Home);
    expect(savedHome).not.toBeNull();
    DeleteServer(SpecialServers.Home);
    try {
      const noHomeState = getPostResetRecoveryState();
      expect(noHomeState.homeScriptCount).toBe(0);
      expect(noHomeState.homeMaxRam).toBe(0);
      expect(noHomeState.steps[2].completed).toBe(false);
    } finally {
      if (savedHome) {
        AddToAllServers(savedHome);
      }
    }
  });

  test("U10-4: Terminal banner expand/navigate/dismiss persists in same reset and clears automatically on prestigeAugmentation", () => {
    const toPageSpy = jest.spyOn(Router, "toPage").mockImplementation(() => {});
    Player.augmentations = [
      new PlayerOwnedAugmentation(AugmentationName.BitWire),
      new PlayerOwnedAugmentation(AugmentationName.NeuroFluxGovernor),
    ];

    act(() => {
      ReactDOM.render(withTheme(React.createElement(PostResetRecoveryBanner, { variant: "terminal" })), host);
    });

    // Collapsed 1-line bar initially
    expect(host.textContent).toContain("New Run Recovery (0/4)");
    expect(host.textContent).toContain("2 permanent Augs active");
    expect(host.textContent).toContain("Next: Restart a script on home");
    expect(host.textContent).not.toContain("[ ] Re-join a faction");

    // 1-click next-step action routes cleanly to Script Editor and respects Settings.MonacoDefaultToVim
    Settings.MonacoDefaultToVim = true;
    const editorBtn = findButtonByText(host, "Script Editor");
    expect(editorBtn).toBeDefined();
    act(() => {
      editorBtn?.click();
    });
    expect(toPageSpy).toHaveBeenCalledWith(ComplexPage.ScriptEditor, {
      files: new Map(),
      options: { vim: true, hostname: SpecialServers.Home },
    });
    Settings.MonacoDefaultToVim = false;

    // Expand Steps drawer
    const stepsBtn = findButtonByText(host, "Steps");
    expect(stepsBtn).toBeDefined();
    act(() => {
      stepsBtn?.click();
    });
    expect(host.textContent).toContain("[ ] Restart a script on home");
    expect(host.textContent).toContain("[ ] Re-join a faction");
    expect(findButtonByText(host, "Hide")).toBeDefined();

    // Dismiss hides banner immediately and persists across remount within same reset
    const dismissBtn = host.querySelector<HTMLButtonElement>('button[aria-label="Dismiss for this reset"]');
    expect(dismissBtn).not.toBeNull();
    act(() => {
      dismissBtn?.click();
    });
    expect(isPostResetBannerDismissed()).toBe(true);
    expect(host.textContent).toBe("");

    act(() => {
      ReactDOM.unmountComponentAtNode(host);
      ReactDOM.render(withTheme(React.createElement(PostResetRecoveryBanner, { variant: "terminal" })), host);
    });
    expect(host.textContent).toBe("");

    // A new prestigeAugmentation reset automatically clears the in-memory dismissal and re-shows the mounted banner
    act(() => {
      prestigeAugmentation();
    });
    expect(isPostResetBannerDismissed()).toBe(false);
    expect(getPostResetRecoveryState().showTerminalBanner).toBe(true);
    expect(host.textContent).toContain("New Run Recovery (0/4)");
  });

  test("U10-5: TerminalRoot keeps #terminal and #terminal-input hooks intact while showing recovery banner post-reset", () => {
    // Fresh Run 1: no banner, Terminal DOM hooks intact
    act(() => {
      ReactDOM.render(withTheme(React.createElement(TerminalRoot)), host);
    });
    expect(host.querySelector("#terminal")).not.toBeNull();
    expect(host.querySelector("#terminal-input")).not.toBeNull();
    expect(host.querySelector('section[aria-label="New Run Recovery"]')).toBeNull();

    // Post-reset: banner renders above #terminal while keeping hooks intact
    Player.augmentations = [new PlayerOwnedAugmentation(AugmentationName.BitWire)];
    act(() => {
      GameCycleEvents.emit();
    });
    expect(host.querySelector("#terminal")).not.toBeNull();
    expect(host.querySelector("#terminal-input")).not.toBeNull();
    expect(host.querySelector('section[aria-label="New Run Recovery"]')).not.toBeNull();
    expect(host.textContent).toContain("New Run Recovery (0/4)");
  });

  test("U10-6: MilestonesRoot New Run Quick Start ticks live via GameCycleEvents and auto-collapses at 4/4", () => {
    const toPageSpy = jest.spyOn(Router, "toPage").mockImplementation(() => {});
    Player.augmentations = [new PlayerOwnedAugmentation(AugmentationName.BitWire)];
    Factions[FactionName.CyberSec].setFavor(20);

    act(() => {
      ReactDOM.render(withTheme(React.createElement(MilestonesRoot)), host);
    });
    expect(host.textContent).toContain("New Run Quick Start (0/4)");
    expect(host.textContent).toContain("[ ] Restart a script on home");
    expect(host.textContent).toContain("Rothman University");

    // Complete all 4 steps and emit GameCycleEvents -> auto-collapses to Complete (4/4)
    Player.scriptProdSinceLastAug = 500;
    Player.skills.hacking = 25;
    Player.getHomeComputer().serversOnNetwork.push(SpecialServers.DarkWeb);
    Player.factions.push(FactionName.CyberSec);

    act(() => {
      GameCycleEvents.emit();
    });
    expect(host.textContent).toContain("New Run Quick Start — Complete (4/4)");
    expect(host.textContent).not.toContain("[x] Restart a script on home");

    // Clicking Show reveals all 4 completed rows; clicking Terminal routes to Terminal
    const showBtn = findButtonByText(host, "Show");
    expect(showBtn).toBeDefined();
    act(() => {
      showBtn?.click();
    });
    expect(host.textContent).toContain("[x] Restart a script on home");
    expect(host.textContent).toContain("[x] Re-join a faction");

    const terminalBtn = findButtonByText(host, "Terminal");
    expect(terminalBtn).toBeDefined();
    act(() => {
      terminalBtn?.click();
    });
    expect(toPageSpy).toHaveBeenCalledWith(SimplePage.Terminal);
  });

  test("U10-7: ActiveScriptsPage renders distinct post-reset empty state, fresh empty state, and non-matching filter clear", () => {
    const toPageSpy = jest.spyOn(Router, "toPage").mockImplementation(() => {});

    // 1. Fresh Run 1 empty state
    act(() => {
      ReactDOM.render(withTheme(React.createElement(ActiveScriptsPage)), host);
    });
    expect(host.textContent).toContain("No scripts are currently running. Open the Script Editor or Terminal");
    expect(host.textContent).not.toContain("Installing Augmentations stops active scripts");

    const termBtn = findButtonByText(host, "Go to Terminal");
    expect(termBtn).toBeDefined();
    act(() => {
      termBtn?.click();
    });
    expect(toPageSpy).toHaveBeenCalledWith(Page.Terminal);

    // 2. Post-reset empty state with preserved scripts on home
    const home = Player.getHomeComputer();
    const s1 = resolveScriptFilePath("hack-n00dles.js");
    const s2 = resolveScriptFilePath("deploy.js");
    if (s1) home.writeToScriptFile(s1, "export async function main(ns) {}");
    if (s2) home.writeToScriptFile(s2, "export async function main(ns) {}");
    Player.augmentations = [new PlayerOwnedAugmentation(AugmentationName.BitWire)];

    act(() => {
      ReactDOM.unmountComponentAtNode(host);
      ReactDOM.render(withTheme(React.createElement(ActiveScriptsPage)), host);
    });
    expect(host.textContent).toContain(
      "Installing Augmentations stops active scripts, but your 2 scripts and 32.00GB on 'home' were preserved.",
    );

    Settings.MonacoDefaultToVim = true;
    const editorBtn = findButtonByText(host, "Open Script Editor");
    expect(editorBtn).toBeDefined();
    act(() => {
      editorBtn?.click();
    });
    expect(toPageSpy).toHaveBeenCalledWith(Page.ScriptEditor, {
      files: new Map(),
      options: { vim: true, hostname: SpecialServers.Home },
    });
    Settings.MonacoDefaultToVim = false;

    // 3. Non-matching initial filter shows Clear filter button and clears cleanly
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
      ReactDOM.render(withTheme(React.createElement(ActiveScriptsPage, { serverName: "no-such-host" })), host);
    });
    expect(host.textContent).toContain('No active scripts match "no-such-host".');
    const clearBtn = findButtonByText(host, "Clear filter");
    expect(clearBtn).toBeDefined();
    act(() => {
      clearBtn?.click();
    });
    expect(host.textContent).not.toContain('No active scripts match "no-such-host".');
    expect(host.textContent).toContain("your 2 scripts and 32.00GB on 'home' were preserved.");
  });

  test("U10-8: ProgramsRoot shows post-reset reassurance only post-reset without TOR/BruteSSH", () => {
    // Fresh Run 1: no post-reset reassurance
    act(() => {
      ReactDOM.render(withTheme(React.createElement(ProgramsRoot)), host);
    });
    expect(host.textContent).not.toContain("reset when you install Augmentations");

    // Post-reset without TOR or BruteSSH: shows reassurance
    Player.augmentations = [new PlayerOwnedAugmentation(AugmentationName.BitWire)];
    act(() => {
      ReactDOM.render(withTheme(React.createElement(ProgramsRoot)), host);
    });
    expect(host.textContent).toContain(
      "Programs (besides NUKE.exe and augmentation-granted tools) reset when you install Augmentations",
    );

    // Once BruteSSH is owned, reassurance hides
    Player.getHomeComputer().programs.push(CompletedProgramName.bruteSsh);
    act(() => {
      ReactDOM.render(withTheme(React.createElement(ProgramsRoot)), host);
    });
    expect(host.textContent).not.toContain("reset when you install Augmentations");

    // Remove BruteSSH and own TOR: reassurance stays hidden
    Player.getHomeComputer().programs = [CompletedProgramName.nuke];
    Player.getHomeComputer().serversOnNetwork.push(SpecialServers.DarkWeb);
    act(() => {
      ReactDOM.render(withTheme(React.createElement(ProgramsRoot)), host);
    });
    expect(host.textContent).not.toContain("reset when you install Augmentations");
  });

  test("U10-9: SidebarRoot keeps Factions tab visible after Soft Reset (0 augs, > 0 Saved Favor)", () => {
    // Fresh Run 1: no Factions tab yet
    act(() => {
      ReactDOM.render(withTheme(React.createElement(SidebarRoot, { page: Page.Terminal })), host);
    });
    expect(host.textContent).not.toContain("Factions");

    // Soft Reset with Saved Favor only (0 augs, 0 invites, 0 joined factions)
    Factions[FactionName.CyberSec].setFavor(12);
    act(() => {
      GameCycleEvents.emit();
    });
    expect(host.textContent).toContain("Factions");
  });

  test("U10-10: InstalledAugmentations checks explicit NFG ownership before claiming Only NeuroFlux Governor", () => {
    // Unknown/malformed augmentation entry with no NFG must NOT falsely claim NFG is installed
    Player.augmentations = [new PlayerOwnedAugmentation("Malformed Unknown Aug" as AugmentationName)];
    act(() => {
      ReactDOM.render(withTheme(React.createElement(InstalledAugmentations)), host);
    });
    expect(host.textContent).toContain("No Augmentations have been installed yet");
    expect(host.textContent).not.toContain("Only NeuroFlux Governor is currently installed.");

    // NFG with invalid level (< 1) must NOT claim NFG is installed
    const zeroLevelNfg = new PlayerOwnedAugmentation(AugmentationName.NeuroFluxGovernor);
    zeroLevelNfg.level = 0;
    Player.augmentations = [zeroLevelNfg];
    act(() => {
      ReactDOM.render(withTheme(React.createElement(InstalledAugmentations)), host);
    });
    expect(host.textContent).toContain("No Augmentations have been installed yet");
    expect(host.textContent).not.toContain("Only NeuroFlux Governor is currently installed.");

    // Real NFG-only installation shows the NFG notice
    Player.augmentations = [new PlayerOwnedAugmentation(AugmentationName.NeuroFluxGovernor)];
    act(() => {
      ReactDOM.render(withTheme(React.createElement(InstalledAugmentations)), host);
    });
    expect(host.textContent).toContain("Only NeuroFlux Governor is currently installed.");
  });

  test("U10-11: dismissal helper tracks current reset timestamp accurately", () => {
    Player.lastAugReset = 1_700_000_000_000;
    expect(isPostResetBannerDismissed()).toBe(false);
    dismissPostResetBanner();
    expect(isPostResetBannerDismissed()).toBe(true);

    // Loading a save from a different reset timestamp automatically un-dismisses
    Player.lastAugReset = 1_700_000_999_999;
    expect(isPostResetBannerDismissed()).toBe(false);

    // Explicitly clearing dismissal resets it
    dismissPostResetBanner();
    expect(isPostResetBannerDismissed()).toBe(true);
    resetPostResetBannerDismissal();
    expect(isPostResetBannerDismissed()).toBe(false);
  });
});
