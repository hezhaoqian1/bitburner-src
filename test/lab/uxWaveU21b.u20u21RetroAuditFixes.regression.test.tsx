import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import {
  AugmentationName,
  CityName,
  CompletedProgramName,
  FactionName,
  LiteratureName,
  LocationName,
  ToastVariant,
} from "@enums";
import { Player } from "@player";
import { PlayerOwnedAugmentation } from "../../src/Augmentation/PlayerOwnedAugmentation";
import { BitNodeMultipliers, replaceCurrentNodeMults } from "../../src/BitNode/BitNodeMultipliers";
import { Factions } from "../../src/Faction/Factions";
import { GameCycleEvents } from "../../src/GameCycleEvents";
import { PurchaseButton } from "../../src/Hacknet/ui/PurchaseButton";
import { ITutorial, iTutorialSteps } from "../../src/InteractiveTutorial";
import { Locations } from "../../src/Locations/Locations";
import { TechVendorLocation } from "../../src/Locations/ui/TechVendorLocation";
import { MilestonesRoot } from "../../src/Milestones/ui/MilestonesRoot";
import { resolveScriptFilePath } from "../../src/Paths/ScriptFilePath";
import { GetServer } from "../../src/Server/AllServers";
import { Server } from "../../src/Server/Server";
import { purchaseServer } from "../../src/Server/ServerPurchases";
import { TTheme } from "../../src/Themes/ui/Theme";
import { InteractiveTutorialRoot } from "../../src/ui/InteractiveTutorial/InteractiveTutorialRoot";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import { Page, Router } from "../../src/ui/Router";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function withTheme(node: React.ReactElement): React.ReactElement {
  return React.createElement(TTheme, null, node);
}

function must<T>(value: T | null | undefined, label: string): T {
  if (value === null || value === undefined) {
    throw new Error(`Expected ${label} to be present`);
  }
  return value;
}

function findButtonByText(root: ParentNode, match: string | RegExp): HTMLButtonElement | undefined {
  return Array.from(root.querySelectorAll<HTMLButtonElement>("button")).find((btn) => {
    const text = btn.textContent?.trim() ?? "";
    return typeof match === "string" ? text === match : match.test(text);
  });
}

describe("Retrospective Quality Audit Fix — Waves U20-A / U20-B / U21", () => {
  let host: HTMLDivElement;
  let origRunning: boolean;
  let origStep: iTutorialSteps;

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
  });

  beforeEach(() => {
    setupBasicTestingEnvironment();
    replaceCurrentNodeMults(new BitNodeMultipliers());
    origRunning = ITutorial.isRunning;
    origStep = ITutorial.currStep;
    ITutorial.isRunning = false;
    Player.bitNodeN = 1;
    Player.sourceFiles.clear();
    Player.bitNodeOptions.sourceFileOverrides.clear();
    Player.city = CityName.Sector12;
    Player.money = 1000;
    Player.hacknetNodes = [];
    Player.augmentations = [];

    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    ITutorial.isRunning = origRunning;
    ITutorial.currStep = origStep;
    replaceCurrentNodeMults(new BitNodeMultipliers());
    jest.restoreAllMocks();
  });

  function render(node: React.ReactElement): void {
    act(() => {
      ReactDOM.render(withTheme(node), host);
    });
  }

  test("AUDIT-H1: Post-reset MilestonesRoot does NOT stack beginner CSEC callouts or show false Ready backdoor advice without root", () => {
    const csec = must(GetServer("CSEC"), "CSEC");
    if (!(csec instanceof Server)) throw new Error("Expected normal Server");
    csec.hasAdminRights = false;
    csec.backdoorInstalled = false;
    csec.openPortCount = 0;

    // Install all non-NFG CyberSec augmentations -> Milestones[3] fulfilled (n >= 3) on a post-reset save
    const csecAugs = Factions[FactionName.CyberSec].augmentations.filter(
      (aug) => aug !== AugmentationName.NeuroFluxGovernor,
    );
    Player.augmentations = csecAugs.map((name) => new PlayerOwnedAugmentation(name));
    Player.skills.hacking = csec.requiredHackingSkill + 20;

    render(<MilestonesRoot />);
    const text = host.textContent ?? "";
    expect(text).not.toContain("CSEC ports:");
    expect(text).not.toContain("(Ready!)");
    expect(text).not.toContain("run backdoor in Terminal");
  });

  test("AUDIT-H2/M4/M5: Tutorial Step 1 names 'Repeat Tutorial', Step 20 reads live free RAM, and Step 29 toast adapts when handbook already exists", () => {
    ITutorial.isRunning = true;
    jest.spyOn(Router, "page").mockReturnValue(Page.Terminal);

    // Step 1: exact Options button name is "Repeat Tutorial" (not "Reset tutorial" near Soft Reset!)
    ITutorial.currStep = iTutorialSteps.Start;
    render(<InteractiveTutorialRoot />);
    const toggle = must(
      host.querySelector<HTMLButtonElement>('button[data-testid="tutorial-details-toggle"]'),
      "Step 1 details toggle",
    );
    act(() => {
      toggle.click();
    });
    expect(host.textContent).toContain("Repeat Tutorial");
    expect(host.textContent).not.toContain("Reset tutorial");

    // Step 20: reflects live home free RAM (e.g. 32GB SF-1 / upgraded home) instead of hardcoded 8GB
    const home = Player.getHomeComputer();
    home.maxRam = 32;
    home.ramUsed = 0;
    ITutorial.currStep = iTutorialSteps.TerminalRun;
    render(<InteractiveTutorialRoot />);
    expect(host.textContent).toContain("32.00GB");
    expect(host.textContent).not.toContain("8GB of free RAM");

    // Step 29: when handbook is ALREADY on home (tutorial replay), toast must NOT falsely say "Added"
    home.messages.push(LiteratureName.HackersStartingHandbook);
    jest.spyOn(Router, "page").mockReturnValue(Page.Documentation);
    ITutorial.currStep = iTutorialSteps.DocumentationInfo;
    const toasts: Array<{ msg: string; variant: ToastVariant }> = [];
    const unsub = SnackbarEvents.subscribe((msg, variant) => {
      toasts.push({ msg: typeof msg === "string" ? msg : "", variant });
    });
    try {
      render(<InteractiveTutorialRoot />);
      const finishBtn = must(findButtonByText(host, "Finish Tutorial"), "Finish Tutorial button");
      act(() => {
        finishBtn.click();
      });
      expect(toasts).toHaveLength(1);
      expect(toasts[0].msg).toContain("hackers-starting-handbook.lit");
      expect(toasts[0].msg).not.toMatch(/^Added /i);
    } finally {
      unsub();
    }
  });

  test("AUDIT-H3/M6: Tutorial Step 26 Hacknet warning auto-clears via GameCycleEvents when money arrives, uses BN9 Hacknet Server cost ($50k), and PurchaseButton tooltip matches BN9", () => {
    ITutorial.isRunning = true;
    ITutorial.currStep = iTutorialSteps.HacknetNodesIntroduction;
    jest.spyOn(Router, "page").mockReturnValue(Page.Hacknet);

    // 1. BN1: starts unaffordable -> warning visible -> earns $1,500 + GameCycleEvents tick -> warning clears!
    Player.money = 200;
    render(<InteractiveTutorialRoot />);
    expect(host.textContent).toMatch(/enough money|afford/i);

    Player.money = 1500;
    act(() => {
      GameCycleEvents.emit();
    });
    expect(host.textContent).not.toMatch(/not enough money to afford/i);

    // 2. BN9 (Hacknet Servers, $50k base cost): $5,000 is NOT enough for a Hacknet Server!
    Player.bitNodeN = 9;
    Player.money = 5000;
    render(<InteractiveTutorialRoot />);
    expect(host.textContent).toContain("$50.000k");
    expect(host.textContent).toContain("Hacknet Server");

    // 3. PurchaseButton tutorial-blocked tooltip says "Hacknet Servers" in BN9
    jest.useFakeTimers();
    try {
      ITutorial.currStep = iTutorialSteps.HacknetNodesGoToWorldPage;
      render(<PurchaseButton multiplier={1} cost={50000} onClick={() => {}} />);
      const span = must(host.querySelector("span"), "tooltip anchor span");
      act(() => {
        span.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
        jest.advanceTimersByTime(300);
      });
      expect(document.body.textContent).toContain("Hacknet Servers");
    } finally {
      jest.useRealTimers();
    }
  });

  test("AUDIT-H4/M7: MilestonesRoot is city-aware (Chongqing has no vendor/university -> Travel), shows $500k BruteSSH price before TOR, and recognizes other owned port openers", () => {
    const toPageSpy = jest.spyOn(Router, "toPage").mockImplementation(() => {});
    const csec = must(GetServer("CSEC"), "CSEC");
    if (!(csec instanceof Server)) throw new Error("Expected normal Server");
    csec.hasAdminRights = false;
    csec.backdoorInstalled = false;
    csec.openPortCount = 0;

    const home = Player.getHomeComputer();
    home.programs = [CompletedProgramName.nuke];

    // 1. Sector-12 without TOR: mentions $500k price for BruteSSH.exe
    Player.city = CityName.Sector12;
    render(<MilestonesRoot />);
    expect(host.textContent).toContain("$500k");

    // 2. Chongqing without TOR: must NOT mislead with Alpha Enterprises + Go to City; offers Go to Travel!
    Player.city = CityName.Chongqing;
    render(<MilestonesRoot />);
    expect(host.textContent).not.toContain("City → Alpha Enterprises");
    const travelBtn = must(findButtonByText(host, "Go to Travel"), "Go to Travel button in Chongqing");
    act(() => {
      travelBtn.click();
    });
    expect(toPageSpy).toHaveBeenCalledWith(Page.Travel);

    // 3. Owns FTPCrack.exe (without BruteSSH.exe): recognizes owned port opener instead of demanding BruteSSH.exe!
    home.programs = [CompletedProgramName.nuke, CompletedProgramName.ftpCrack];
    render(<MilestonesRoot />);
    expect(host.textContent).toContain("FTPCrack.exe");
    expect(host.textContent).not.toContain("Needs BruteSSH.exe");

    // 4. Rooted CSEC in Volhaven (has ZB Institute of Technology, not Rothman University)
    csec.hasAdminRights = true;
    csec.openPortCount = csec.numOpenPortsRequired;
    Player.skills.hacking = Math.max(1, csec.requiredHackingSkill - 10);
    Player.city = CityName.Volhaven;
    render(<MilestonesRoot />);
    expect(host.textContent).toContain("ZB Institute of Technology");
    expect(host.textContent).not.toContain("Rothman University");
  });

  test("AUDIT-M1/M2/M3: TechVendorLocation aligns 2.40–2.60GB tip, skips broken-script AST re-parse, and collapses inline deploy commands when >3 idle servers", () => {
    const home = Player.getHomeComputer();
    home.scripts.clear();
    const brokenPath = must(resolveScriptFilePath("broken.js"), "broken.js path");
    home.writeToScriptFile(brokenPath, "export async function main(ns) {{{");
    const brokenScript = must(home.scripts.get(brokenPath), "broken.js script");
    // Prime ramCalculationError once
    expect(brokenScript.getRamUsage(home.scripts)).toBeNull();
    const ramSpy = jest.spyOn(brokenScript, "getRamUsage");

    const noodlesPath = must(resolveScriptFilePath("n00dles.js"), "n00dles.js path");
    home.writeToScriptFile(
      noodlesPath,
      'export async function main(ns) { while (true) { await ns.hack("n00dles"); } }\n',
    );

    Player.money = 1e8;
    for (let i = 0; i < 4; i++) {
      purchaseServer(`pserv-${i}`, 8);
    }

    const alpha = Locations[LocationName.Sector12AlphaEnterprises];
    render(<TechVendorLocation loc={alpha} />);

    // M1: broken script with cached ramCalculationError was NOT re-parsed
    expect(ramSpy).not.toHaveBeenCalled();
    // M2: starter RAM tip consistent with 2.40GB template
    expect(host.textContent).toContain("2.40");
    // M3: >3 idle servers collapse inline deploy commands behind toggle button (keeps · Idle tag)
    expect(host.textContent).toContain("Idle");
    expect(host.textContent).not.toContain("connect pserv-0; run n00dles.js -t 4");
    const showBtn = must(findButtonByText(host, /Show deploy commands/i), "Show deploy commands toggle");
    act(() => {
      showBtn.click();
    });
    expect(host.textContent).toContain("connect pserv-0; run n00dles.js -t 4");
    // Even after expanding deploy commands, broken script with cached ramCalculationError is still NOT re-parsed!
    expect(ramSpy).not.toHaveBeenCalled();
  });
});
