import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { Player } from "@player";
import { SourceFilesElement } from "../../src/Augmentation/ui/SourceFiles";
import { initBitNodeMultipliers } from "../../src/BitNode/BitNode";
import { resolveScriptFilePath } from "../../src/Paths/ScriptFilePath";
import { prestigeSourceFile } from "../../src/Prestige";
import { Settings } from "../../src/Settings/Settings";
import { Terminal } from "../../src/Terminal";
import { TTheme } from "../../src/Themes/ui/Theme";
import { CharacterStats } from "../../src/ui/CharacterStats";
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

function getTerminalText(): string {
  return Terminal.outputHistory
    .map((entry) => {
      const val: unknown = entry.text;
      return typeof val === "string" ? val : "";
    })
    .join("\n");
}

describe("Wave U24 — Mid-Game Cross-BitNode Start & Source-File Effects Clarity (5 Live Bugs + Active Effects)", () => {
  let host: HTMLDivElement;
  let savedTerminalHistory: typeof Terminal.outputHistory = [];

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
    savedTerminalHistory = Terminal.outputHistory.slice();
    setupBasicTestingEnvironment();
    Player.bitNodeN = 1;
    Player.sourceFiles.clear();
    Player.exploits = [];
    Player.bitNodeOptions.sourceFileOverrides.clear();
    Player.bitNodeOptions.intelligenceOverride = undefined;
    Player.bitNodeOptions.restrictHomePCUpgrade = false;
    Player.bitNodeOptions.disableGang = false;
    Player.bitNodeOptions.disableCorporation = false;
    Player.bitNodeOptions.disableBladeburner = false;
    Player.bitNodeOptions.disable4SData = false;
    Player.bitNodeOptions.disableHacknetServer = false;
    Player.bitNodeOptions.disableSleeveExpAndAugmentation = false;
    initBitNodeMultipliers();
    Terminal.clear();

    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    Terminal.outputHistory = savedTerminalHistory.slice();
    jest.restoreAllMocks();
  });

  function render(node: React.ReactElement): void {
    act(() => {
      ReactDOM.render(withTheme(node), host);
    });
  }

  test("U24-Bug1: SourceFilesElement renders ∞ instead of Infinity for SF-12 in both list and detail pane", () => {
    Player.sourceFiles.set(12, 5);
    render(<SourceFilesElement />);

    expect(host.textContent).not.toContain("Infinity");
    // Must appear in both left list item and right detail header
    const matches = (host.textContent ?? "").match(/5 \/ ∞/g) ?? [];
    expect(matches.length).toBeGreaterThanOrEqual(2);
  });

  test("U24-Bug2: SourceFilesElement keeps selected Source-File live across re-renders instead of caching a stale mount snapshot", () => {
    Player.sourceFiles.set(1, 2);
    Player.bitNodeOptions.sourceFileOverrides.set(1, 0);
    render(<SourceFilesElement />);
    expect(host.textContent).toContain("Active level: 0");

    // Mutate override & level, then re-render the SAME mounted component instance
    Player.bitNodeOptions.sourceFileOverrides.delete(1);
    Player.sourceFiles.set(1, 3);
    render(<SourceFilesElement />);

    expect(host.textContent).not.toContain("Active level: 0");
    // Detail pane (not just left list) must show updated Level: 3 / 3
    const levelMatches = (host.textContent ?? "").match(/Level: 3 \/ 3/g) ?? [];
    expect(levelMatches.length).toBeGreaterThanOrEqual(2);
  });

  test("U24-Bug3: SourceFilesElement filters out sanitized 0-level Source-File entries instead of rendering bogus Level: 0 / 3 rows", () => {
    // Only a sanitized 0-level entry -> renders nothing (same as 0 SFs)
    Player.sourceFiles.set(3, 0);
    render(<SourceFilesElement />);
    expect(host.textContent).toBe("");

    // Mixed valid SF-1 and bogus 0-level SF-3 -> SF-3 must not render
    Player.sourceFiles.set(1, 1);
    render(<SourceFilesElement />);
    expect(host.textContent).toContain("Source-File 1:");
    expect(host.textContent).not.toContain("Source-File 3:");
    expect(host.textContent).not.toContain("Level: 0 / 3");
  });

  test("U24-Bug4: CharacterStats fixes blank BN1+SF5 BitNode Multipliers card, keeps CurrentBitNode visible when all owned SFs are overridden to 0, and adds restrained cross-BN Source-File strip", () => {
    const toPageSpy = jest.spyOn(Router, "toPage").mockImplementation(() => {});

    // 1. Fresh BN1 0-SF save -> zero BitNode/SF leakage
    render(<CharacterStats />);
    expect(host.querySelector('[data-testid="stats-source-files-strip"]')).toBeNull();
    expect(host.textContent).not.toContain("BitNode Multipliers");
    expect(host.textContent).not.toContain("b1t_flum3.exe");

    // 2. BN1 + SF-1.1 + SF-5.1: fixes blank BitNode Multipliers card, surfaces SF badges + View Source-Files + early b1t_flum3 note
    Player.bitNodeN = 1;
    Player.sourceFiles.set(1, 1);
    Player.sourceFiles.set(5, 1);
    initBitNodeMultipliers();
    render(<CharacterStats />);

    expect(host.textContent).toContain("BitNode Multipliers");
    expect(host.textContent).toContain("Standard 100% multipliers (no BitNode penalties in BitNode-1).");

    const strip = must(host.querySelector('[data-testid="stats-source-files-strip"]'), "Stats SF strip");
    expect(strip.textContent).toContain("SF-1.1");
    expect(strip.textContent).toContain("SF-5.1");
    expect(strip.textContent).toContain("b1t_flum3.exe");

    const viewSfBtn = must(findButtonByText(strip, "View Source-Files"), "View Source-Files button");
    expect(viewSfBtn.classList.contains("MuiButton-contained")).toBe(false);
    act(() => {
      viewSfBtn.click();
    });
    expect(toPageSpy).toHaveBeenCalledWith(Page.Augmentations);

    // 3. All owned SFs overridden to 0 + challenge flag -> CurrentBitNode still renders (does not disappear!) & flags override + option
    Player.sourceFiles.clear();
    Player.sourceFiles.set(1, 2);
    Player.bitNodeOptions.sourceFileOverrides.set(1, 0);
    Player.bitNodeOptions.disableGang = true;
    render(<CharacterStats />);
    expect(host.textContent).toContain("BitNode 1: Source Genesis");
    const overrideStrip = must(
      host.querySelector('[data-testid="stats-source-files-strip"]'),
      "Stats SF strip when all overridden",
    );
    expect(overrideStrip.textContent).toContain("SF-1.0/2");
    expect(overrideStrip.textContent).toContain("Gangs disabled");

    // 4. Veteran (>= 3 owned SF levels) -> early b1t_flum3.exe hint hidden
    Player.sourceFiles.set(1, 3);
    Player.bitNodeOptions.sourceFileOverrides.clear();
    Player.bitNodeOptions.disableGang = false;
    render(<CharacterStats />);
    const vetStrip = must(host.querySelector('[data-testid="stats-source-files-strip"]'), "Veteran Stats SF strip");
    expect(vetStrip.textContent).toContain("SF-1.3");
    expect(vetStrip.textContent).not.toContain("b1t_flum3.exe");
  });

  test("U24-Bug5: prestigeSourceFile prints a concise cross-BitNode entry summary to Terminal instead of leaving it blank", () => {
    jest.useFakeTimers();
    const origSuppress = Settings.SuppressLoadPopups;
    Settings.SuppressLoadPopups = true;

    try {
      Player.bitNodeN = 2;
      Player.sourceFiles.set(1, 1);
      const home = Player.getHomeComputer();
      const scriptPath = must(resolveScriptFilePath("n00dles.js"), "n00dles.js path");
      home.writeToScriptFile(scriptPath, "export async function main() {}");

      prestigeSourceFile(false);

      const outputText = getTerminalText();
      expect(outputText).toContain("Entered BitNode-2:");
      expect(outputText).toContain("SF-1.1");
      expect(outputText).toContain("Augmentations -> Source Files");
      expect(outputText).toContain("32GB");
      expect(outputText).toContain("1 script");
      expect(outputText).toContain("b1t_flum3.exe");

      // Veteran flume (>= 3 owned SF levels): notes b1t_flum3 entry and suppresses early starter tip
      Player.sourceFiles.set(1, 3);
      Player.bitNodeN = 5;
      prestigeSourceFile(true);
      const vetOutput = getTerminalText();
      expect(vetOutput).toContain("Entered BitNode-5:");
      expect(vetOutput).toContain("via b1t_flum3.exe");
      expect(vetOutput).toContain("SF-1.3");
      expect(vetOutput).not.toContain("Need a different BitNode?");
    } finally {
      Settings.SuppressLoadPopups = origSuppress;
      jest.useRealTimers();
    }
  });

  test("U24-Effects: SourceFilesElement displays compact owned/active/overridden summary and exact live bonuses, override reassurance, and BN-disabled mechanic notices", () => {
    // BN8 with SF1.2 paused (override 0), SF2.1 (Gang disabled in BN8), SF4.2 (4x RAM outside BN4), SF12.5
    Player.bitNodeN = 8;
    initBitNodeMultipliers();
    Player.sourceFiles.set(1, 2);
    Player.sourceFiles.set(2, 1);
    Player.sourceFiles.set(4, 2);
    Player.sourceFiles.set(12, 5);
    Player.bitNodeOptions.sourceFileOverrides.set(1, 0);

    render(<SourceFilesElement />);

    const headerSummary = must(
      host.querySelector('[data-testid="source-files-summary"]'),
      "Source-Files header summary",
    );
    expect(headerSummary.textContent).toContain("4 Source-Files owned");
    expect(headerSummary.textContent).toContain("1 overridden");

    // Selected SF-1 (overridden to 0): calm reassurance that SF-1.2 is permanently safe
    const sf1Box = must(host.querySelector('[data-testid="source-file-active-summary"]'), "SF-1 active summary");
    expect(sf1Box.textContent).toContain("Paused");
    expect(sf1Box.textContent).toContain("SF-1.2");
    expect(sf1Box.textContent).toMatch(/permanently own/i);

    // Select SF-2: shows +24% crime/charisma AND flags Gangs disabled in BitNode-8
    const sf2Item = must(
      Array.from(host.querySelectorAll<HTMLElement>('[role="button"]')).find((el) =>
        el.textContent?.includes("Source-File 2:"),
      ),
      "SF-2 list item",
    );
    act(() => {
      sf2Item.click();
    });
    const sf2Box = must(host.querySelector('[data-testid="source-file-active-summary"]'), "SF-2 active summary");
    expect(sf2Box.textContent).toContain("+24%");
    expect(sf2Box.textContent).toMatch(/Gangs are disabled in BitNode-8/i);

    // Select SF-4 (Level 2 outside BN4): exact 4x Singularity RAM multiplier
    const sf4Item = must(
      Array.from(host.querySelectorAll<HTMLElement>('[role="button"]')).find((el) =>
        el.textContent?.includes("Source-File 4:"),
      ),
      "SF-4 list item",
    );
    act(() => {
      sf4Item.click();
    });
    const sf4Box = must(host.querySelector('[data-testid="source-file-active-summary"]'), "SF-4 active summary");
    expect(sf4Box.textContent).toContain("4x");

    // Select SF-12: exact Level 5 NeuroFlux Governor starting bonus
    const sf12Item = must(
      Array.from(host.querySelectorAll<HTMLElement>('[role="button"]')).find((el) =>
        el.textContent?.includes("Source-File 12:"),
      ),
      "SF-12 list item",
    );
    act(() => {
      sf12Item.click();
    });
    const sf12Box = must(host.querySelector('[data-testid="source-file-active-summary"]'), "SF-12 active summary");
    expect(sf12Box.textContent).toContain("NeuroFlux Governor");
    expect(sf12Box.textContent).toContain("Level 5");
  });
});
