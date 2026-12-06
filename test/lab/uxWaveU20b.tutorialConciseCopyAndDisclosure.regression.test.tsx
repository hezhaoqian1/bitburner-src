import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { Player } from "@player";
import { TTheme } from "../../src/Themes/ui/Theme";
import { ITutorial, iTutorialSteps } from "../../src/InteractiveTutorial";
import { ITutorialEvents } from "../../src/ui/InteractiveTutorial/ITutorialEvents";
import { InteractiveTutorialRoot } from "../../src/ui/InteractiveTutorial/InteractiveTutorialRoot";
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

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

describe("Wave U20-B — Concise Tutorial Copy, Single-Command Clarity & On-Demand Progressive Disclosure", () => {
  let host: HTMLDivElement;
  let origRunning: boolean;
  let origStep: iTutorialSteps;
  let origStepIsDone: typeof ITutorial.stepIsDone;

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
    origRunning = ITutorial.isRunning;
    origStep = ITutorial.currStep;
    origStepIsDone = { ...ITutorial.stepIsDone };

    ITutorial.isRunning = true;
    Player.bitNodeN = 1;
    Player.sourceFiles.clear();
    Player.bitNodeOptions.sourceFileOverrides.clear();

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
    ITutorial.stepIsDone = origStepIsDone;
    jest.restoreAllMocks();
  });

  function renderAt(step: iTutorialSteps): void {
    ITutorial.currStep = step;
    act(() => {
      ReactDOM.render(withTheme(<InteractiveTutorialRoot />), host);
    });
  }

  test("U20B-1: Every interactive Terminal command step renders strictly ONE tutorial-command bar matching its required command", () => {
    jest.spyOn(Router, "page").mockReturnValue(Page.Terminal);

    const expectedCommands: Array<[iTutorialSteps, string]> = [
      [iTutorialSteps.TerminalHelp, "[home /]> help"],
      [iTutorialSteps.TerminalLs, "[home /]> ls"],
      [iTutorialSteps.TerminalScan, "[home /]> scan"],
      [iTutorialSteps.TerminalScanAnalyze, "[home /]> scan-analyze"],
      [iTutorialSteps.TerminalScanAnalyze2, "[home /]> scan-analyze 2"],
      [iTutorialSteps.TerminalConnect, "[home /]> connect n00dles"],
      [iTutorialSteps.TerminalAnalyze, "[n00dles /]> analyze"],
      [iTutorialSteps.TerminalNuke, "[n00dles /]> run NUKE.exe"],
      [iTutorialSteps.TerminalManualHack, "[n00dles /]> hack"],
      [iTutorialSteps.TerminalHome, "[n00dles /]> home"],
      [iTutorialSteps.TerminalNano, "[home /]> nano n00dles.js"],
      [iTutorialSteps.TerminalFree, "[home /]> free"],
      [iTutorialSteps.TerminalRun, "[home /]> run n00dles.js"],
      [iTutorialSteps.TerminalTail, "[home /]> tail n00dles.js"],
    ];

    for (const [step, cmd] of expectedCommands) {
      renderAt(step);
      const commandBars = host.querySelectorAll('[data-testid="tutorial-command"]');
      expect(commandBars).toHaveLength(1);
      expect(commandBars[0].textContent?.trim()).toBe(cmd);
    }

    // Step 15 (TerminalHackWeakenGrowMechanics) is explanatory (no required command), so 0 tutorial-command bars!
    renderAt(iTutorialSteps.TerminalHackWeakenGrowMechanics);
    expect(host.querySelectorAll('[data-testid="tutorial-command"]')).toHaveLength(0);
    expect(host.textContent).toContain("grow");
    expect(host.textContent).toContain("weaken");
  });

  test("U20B-2: Progressive disclosure button starts collapsed, reveals secondary details on demand, and auto-resets on step change", () => {
    jest.spyOn(Router, "page").mockReturnValue(Page.Terminal);

    // Step 1 (Start): secondary replay/collapse notes tucked inside "More details"
    renderAt(iTutorialSteps.Start);
    const toggle1 = must(
      host.querySelector<HTMLButtonElement>('button[data-testid="tutorial-details-toggle"]'),
      "Step 1 details toggle",
    );
    expect(toggle1.getAttribute("aria-expanded")).toBe("false");
    expect(host.textContent).not.toContain("Repeat Tutorial");

    // Clicking expands details cleanly
    act(() => {
      toggle1.click();
    });
    expect(toggle1.getAttribute("aria-expanded")).toBe("true");
    expect(host.textContent).toContain("Repeat Tutorial");

    // Advancing to another step with details auto-collapses the disclosure!
    ITutorial.currStep = iTutorialSteps.TerminalNuke;
    act(() => {
      ITutorialEvents.emit();
    });
    const toggle13 = must(
      host.querySelector<HTMLButtonElement>('button[data-testid="tutorial-details-toggle"]'),
      "Step 13 details toggle",
    );
    expect(toggle13.getAttribute("aria-expanded")).toBe("false");
  });

  test("U20B-3: Heavy tutorial steps cut visible word counts sharply while preserving core guidance and zero spoilers", () => {
    jest.spyOn(Router, "page").mockReturnValue(Page.Terminal);

    // Step 13 (TerminalNuke): concise visible text (< 55 words, down from ~98w)
    renderAt(iTutorialSteps.TerminalNuke);
    expect(countWords(host.textContent ?? "")).toBeLessThan(55);

    // Step 15 (TerminalHackWeakenGrowMechanics): concise visible text (< 65 words, down from ~117w)
    renderAt(iTutorialSteps.TerminalHackWeakenGrowMechanics);
    expect(countWords(host.textContent ?? "")).toBeLessThan(65);

    // Step 24 (TerminalTailOutcome): concise visible text (< 80 words, down from ~113w), preserves drag/close hint
    renderAt(iTutorialSteps.TerminalTailOutcome);
    const tailText = host.textContent ?? "";
    expect(countWords(tailText)).toBeLessThan(80);
    expect(tailText).toContain("drag");
    expect(tailText).toContain("close the log window");

    // Step 29 (DocumentationInfo): fits compactly (< 155 words, down from ~245w); Steam/Discord/ReadTheDocs tucked in "More tips"
    jest.spyOn(Router, "page").mockReturnValue(Page.Documentation);
    renderAt(iTutorialSteps.DocumentationInfo);
    const docCollapsedText = host.textContent ?? "";
    expect(countWords(docCollapsedText)).toBeLessThan(155);
    expect(docCollapsedText).toContain("Beginner's guide");
    expect(docCollapsedText).toContain("What to do next");
    expect(docCollapsedText).not.toContain("readthedocs");
    expect(docCollapsedText).not.toContain("Discord");

    // Expanding "More tips" reveals Ctrl+click / Discord / ReadTheDocs with zero BN2+ spoilers
    const docToggle = must(
      host.querySelector<HTMLButtonElement>('button[data-testid="tutorial-details-toggle"]'),
      "Step 29 tips toggle",
    );
    act(() => {
      docToggle.click();
    });
    const docExpandedText = host.textContent ?? "";
    expect(docExpandedText).toContain("readthedocs");
    expect(docExpandedText).toContain("Discord");
    expect(docExpandedText).not.toContain("BitNode");
    expect(docExpandedText).not.toContain("Bladeburner");
    expect(docExpandedText).not.toContain("Corporation");
    expect(docExpandedText).not.toContain("Grafting");
  });
});
