import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { LiteratureName, ToastVariant } from "@enums";
import { Player } from "@player";
import { TTheme } from "../../src/Themes/ui/Theme";
import { Settings } from "../../src/Settings/Settings";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { resolveScriptFilePath } from "../../src/Paths/ScriptFilePath";
import { Page, Router } from "../../src/ui/Router";
import { ITutorial, iTutorialEnd, iTutorialSteps } from "../../src/InteractiveTutorial";
import { ITutorialEvents } from "../../src/ui/InteractiveTutorial/ITutorialEvents";
import { InteractiveTutorialRoot } from "../../src/ui/InteractiveTutorial/InteractiveTutorialRoot";
import { NoOpenScripts } from "../../src/ScriptEditor/ui/NoOpenScripts";
import { SidebarRoot } from "../../src/Sidebar/ui/SidebarRoot";
import { PurchaseButton } from "../../src/Hacknet/ui/PurchaseButton";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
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

function findButtonByText(root: ParentNode, text: string): HTMLButtonElement | undefined {
  return Array.from(root.querySelectorAll<HTMLButtonElement>("button")).find((btn) => btn.textContent?.trim() === text);
}

describe("Wave U20-A — Brand-New Save First-15-Minutes Anti-Soft-Lock & Post-Tutorial Onboarding UX", () => {
  let host: HTMLDivElement;
  let origTutorialRunning: boolean;
  let origTutorialStep: iTutorialSteps;
  let origTutorialStepIsDone: typeof ITutorial.stepIsDone;
  let origSidebarOpened: boolean;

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
    origTutorialRunning = ITutorial.isRunning;
    origTutorialStep = ITutorial.currStep;
    origTutorialStepIsDone = { ...ITutorial.stepIsDone };
    origSidebarOpened = Settings.IsSidebarOpened;

    Settings.IsSidebarOpened = true;
    Player.bitNodeN = 1;
    Player.sourceFiles.clear();
    Player.bitNodeOptions.sourceFileOverrides.clear();
    Player.money = 1000;
    Player.hacknetNodes = [];

    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    ITutorial.isRunning = origTutorialRunning;
    ITutorial.currStep = origTutorialStep;
    ITutorial.stepIsDone = origTutorialStepIsDone;
    Settings.IsSidebarOpened = origSidebarOpened;
    jest.restoreAllMocks();
  });

  function render(node: React.ReactElement): void {
    act(() => {
      ReactDOM.render(withTheme(node), host);
    });
  }

  test("U20A-1: Step 18 (ScriptEditorEditAndSave) recovers cleanly from Terminal/closed tab without soft-lock or skipping step", () => {
    ITutorial.isRunning = true;
    ITutorial.currStep = iTutorialSteps.ScriptEditorEditAndSave;

    const toPageSpy = jest.spyOn(Router, "toPage").mockImplementation(() => {});
    jest.spyOn(Router, "page").mockReturnValue(Page.Terminal);

    // 1. InteractiveTutorialRoot shows one-click "Open n00dles.js in Script Editor" recovery button when drifted to Terminal
    render(<InteractiveTutorialRoot />);
    const openEditorBtn = must(
      findButtonByText(host, "Open n00dles.js in Script Editor"),
      "Open n00dles.js in Script Editor button",
    );
    act(() => {
      openEditorBtn.click();
    });
    expect(toPageSpy).toHaveBeenCalledTimes(1);
    const [targetPage, routeCtx] = toPageSpy.mock.calls[0] as [
      Page,
      { files: Map<string, string>; options: { hostname: string; vim: boolean } },
    ];
    expect(targetPage).toBe(Page.ScriptEditor);
    expect(routeCtx.options.hostname).toBe(SpecialServers.Home);
    const n00dlesPath = must(resolveScriptFilePath("n00dles.js"), "n00dles.js path");
    expect(routeCtx.files.has(n00dlesPath)).toBe(true);
    expect(routeCtx.files.get(n00dlesPath)).toContain("export async function main");
    // Step MUST NOT be skipped by recovery
    expect(ITutorial.currStep).toBe(iTutorialSteps.ScriptEditorEditAndSave);

    // 2. When already on Page.ScriptEditor, recovery button is hidden
    jest.spyOn(Router, "page").mockReturnValue(Page.ScriptEditor);
    render(<InteractiveTutorialRoot />);
    expect(findButtonByText(host, "Open n00dles.js in Script Editor")).toBeUndefined();

    // 3. NoOpenScripts shows one-click "Reopen tutorial script (n00dles.js)" callout during Step 18
    const onOpenFile = jest.fn();
    render(<NoOpenScripts onOpenFile={onOpenFile} />);
    const reopenBtn = must(
      findButtonByText(host, "Reopen tutorial script (n00dles.js)"),
      "Reopen tutorial script button",
    );
    act(() => {
      reopenBtn.click();
    });
    expect(onOpenFile).toHaveBeenCalledWith(
      SpecialServers.Home,
      n00dlesPath,
      expect.stringContaining("export async function main"),
    );

    // Outside tutorial, NoOpenScripts does NOT show tutorial callout
    ITutorial.isRunning = false;
    render(<NoOpenScripts onOpenFile={onOpenFile} />);
    expect(findButtonByText(host, "Reopen tutorial script (n00dles.js)")).toBeUndefined();

    // 4. SidebarRoot flashes Script Editor while on Terminal during Step 18, and clicking it navigates WITHOUT advancing step!
    ITutorial.isRunning = true;
    ITutorial.currStep = iTutorialSteps.ScriptEditorEditAndSave;
    toPageSpy.mockClear();
    render(<SidebarRoot page={Page.Terminal} />);
    const scriptEditorItem = must(
      Array.from(host.querySelectorAll<HTMLElement>('[role="button"]')).find((el) =>
        el.textContent?.includes("Script Editor"),
      ),
      "Sidebar Script Editor item",
    );
    // Flashed items get error/highlight styling on icon/text (verify non-primary or color="error" class)
    expect(scriptEditorItem.querySelector(".MuiSvgIcon-colorError")).not.toBeNull();
    act(() => {
      scriptEditorItem.click();
    });
    expect(toPageSpy).toHaveBeenCalledWith(Page.ScriptEditor, expect.any(Object));
    expect(ITutorial.currStep).toBe(iTutorialSteps.ScriptEditorEditAndSave);
  });

  test("U20A-2: Off-page drift recovery on Terminal/Hacknet steps + Step 26 can't-afford hint + standalone LoadingScreen guard", () => {
    ITutorial.isRunning = true;
    ITutorial.currStep = iTutorialSteps.TerminalScan;

    const toPageSpy = jest.spyOn(Router, "toPage").mockImplementation(() => {});

    // 1. Standalone Router.page() === Page.LoadingScreen MUST NOT show drift banner
    jest.spyOn(Router, "page").mockReturnValue(Page.LoadingScreen);
    render(<InteractiveTutorialRoot />);
    expect(findButtonByText(host, "Go to Terminal")).toBeUndefined();

    // 2. Drifting to Stats on TerminalScan shows "Go to Terminal" recovery button
    jest.spyOn(Router, "page").mockReturnValue(Page.Stats);
    render(<InteractiveTutorialRoot />);
    const goTermBtn = must(findButtonByText(host, "Go to Terminal"), "Go to Terminal recovery button");
    act(() => {
      goTermBtn.click();
    });
    expect(toPageSpy).toHaveBeenCalledWith(Page.Terminal);
    expect(ITutorial.currStep).toBe(iTutorialSteps.TerminalScan);

    // 3. SidebarRoot flashes Terminal while drifted to Stats on TerminalScan and clicking it does NOT skip TerminalScan
    toPageSpy.mockClear();
    render(<SidebarRoot page={Page.Stats} />);
    const termItem = must(
      Array.from(host.querySelectorAll<HTMLElement>('[role="button"]')).find((el) =>
        el.textContent?.includes("Terminal"),
      ),
      "Sidebar Terminal item",
    );
    expect(termItem.querySelector(".MuiSvgIcon-colorError")).not.toBeNull();
    act(() => {
      termItem.click();
    });
    expect(toPageSpy).toHaveBeenCalledWith(Page.Terminal);
    expect(ITutorial.currStep).toBe(iTutorialSteps.TerminalScan);

    // 3b. Navigation step (GoToCharacterStatsPage) STILL advances step when clicked!
    ITutorial.currStep = iTutorialSteps.GoToCharacterStatsPage;
    act(() => {
      ITutorialEvents.emit();
    });
    const statsItem = must(
      Array.from(host.querySelectorAll<HTMLElement>('[role="button"]')).find((el) => el.textContent?.includes("Stats")),
      "Sidebar Stats item",
    );
    expect(statsItem.querySelector(".MuiSvgIcon-colorError")).not.toBeNull();
    act(() => {
      statsItem.click();
    });
    expect(ITutorial.currStep).toBe(iTutorialSteps.CharacterStatsDescription);

    // 4. Step 26 (HacknetNodesIntroduction): off-page shows "Go to Hacknet"; low money shows can't-afford hint
    ITutorial.currStep = iTutorialSteps.HacknetNodesIntroduction;
    Player.money = 100;
    Player.hacknetNodes = [];
    jest.spyOn(Router, "page").mockReturnValue(Page.Terminal);
    render(<InteractiveTutorialRoot />);
    expect(findButtonByText(host, "Go to Hacknet")).toBeDefined();
    expect(host.textContent).toContain("Next");
    expect(host.textContent).toMatch(/enough money|afford/i);
  });

  test("U20A-3: Hacknet PurchaseButton disables with tutorial tooltip during non-Hacknet tutorial steps and unlocks immediately via ITutorialEvents", () => {
    const onClick = jest.fn();
    Player.money = 5000;
    ITutorial.isRunning = true;
    ITutorial.currStep = iTutorialSteps.HacknetNodesGoToWorldPage;

    render(<PurchaseButton multiplier={1} cost={1000} onClick={onClick} />);
    const btn = must(host.querySelector<HTMLButtonElement>("button"), "Purchase Hacknet Node button");
    expect(btn.disabled).toBe(true);
    act(() => {
      btn.click();
    });
    expect(onClick).not.toHaveBeenCalled();

    // Switching to Step 26 (HacknetNodesIntroduction) unlocks immediately on ITutorialEvents.emit()!
    ITutorial.currStep = iTutorialSteps.HacknetNodesIntroduction;
    act(() => {
      ITutorialEvents.emit();
    });
    expect(btn.disabled).toBe(false);

    // Ending tutorial also keeps it unlocked
    ITutorial.currStep = iTutorialSteps.DocumentationInfo;
    act(() => {
      ITutorialEvents.emit();
    });
    expect(btn.disabled).toBe(true);
    act(() => {
      iTutorialEnd();
    });
    expect(btn.disabled).toBe(false);
  });

  test("U20A-4: Step 29 (DocumentationInfo) provides zero-spoiler first-15-min next steps, Finish & Go to Terminal, and handbook toast", () => {
    ITutorial.isRunning = true;
    ITutorial.currStep = iTutorialSteps.DocumentationInfo;
    jest.spyOn(Router, "page").mockReturnValue(Page.Documentation);
    const toPageSpy = jest.spyOn(Router, "toPage").mockImplementation(() => {});
    const snackbarSpy = jest.fn();
    const unsubSnackbar = SnackbarEvents.subscribe(snackbarSpy);

    try {
      render(<InteractiveTutorialRoot />);
      const text = host.textContent ?? "";
      // Zero-spoiler next-steps checklist
      expect(text).toContain("What to do next");
      expect(text).toContain("Milestones");
      expect(text).toContain("CSEC");
      expect(text).toContain("Rothman University");
      expect(text).toContain("TOR");
      // Strictly zero BN2+/endgame spoilers
      expect(text).not.toContain("BitNode");
      expect(text).not.toContain("Bladeburner");
      expect(text).not.toContain("Corporation");
      expect(text).not.toContain("Grafting");
      expect(text).not.toContain("Sleeve");

      // Both Finish buttons exist
      expect(findButtonByText(host, "Finish Tutorial")).toBeDefined();
      const finishTerminalBtn = must(
        findButtonByText(host, "Finish & Go to Terminal"),
        "Finish & Go to Terminal button",
      );

      act(() => {
        finishTerminalBtn.click();
      });

      expect(ITutorial.isRunning).toBe(false);
      expect(Player.getHomeComputer().messages).toContain(LiteratureName.HackersStartingHandbook);
      expect(toPageSpy).toHaveBeenCalledWith(Page.Terminal);
      expect(snackbarSpy).toHaveBeenCalledWith(
        expect.stringContaining("hackers-starting-handbook.lit"),
        ToastVariant.SUCCESS,
        expect.any(Number),
      );
    } finally {
      unsubSnackbar();
    }
  });
});
