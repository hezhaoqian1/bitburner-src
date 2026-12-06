import React from "react";
import ReactDOM from "react-dom";
import { act, Simulate } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import Button from "@mui/material/Button";
import { ToastVariant } from "@enums";
import { Player } from "@player";
import { TTheme } from "../../src/Themes/ui/Theme";
import { Settings } from "../../src/Settings/Settings";
import { LogBoxClearEvents, LogBoxEvents, LogBoxManager } from "../../src/ui/React/LogBoxManager";
import { logBoxBaseZIndex } from "../../src/ui/React/Constants";
import { code as MdCode, Pre as MdPre } from "../../src/ui/MD/code";
import { AutoCompleteSearchBox } from "../../src/ui/AutoCompleteSearchBox";
import { DocumentationLink } from "../../src/ui/React/DocumentationLink";
import * as DocumentationModule from "../../src/ui/React/Documentation";
import * as DocumentationRootModule from "../../src/Documentation/root";
import { Page, Router } from "../../src/ui/Router";
import { AchievementCategory } from "../../src/Achievements/AchievementCategory";
import { AchievementEntry } from "../../src/Achievements/AchievementEntry";
import { AchievementList } from "../../src/Achievements/AchievementList";
import type { Achievement } from "../../src/Achievements/Achievements";
import type { AchievementId } from "../../src/Achievements/Types";
import { Modal } from "../../src/ui/React/Modal";
import { LoadingScreen } from "../../src/ui/LoadingScreen";
import { Snackbar, SnackbarEvents, SnackbarProvider } from "../../src/ui/React/Snackbar";
import { SoftResetButton } from "../../src/ui/React/SoftResetButton";
import { DeleteGameButton } from "../../src/ui/React/DeleteGameButton";
import * as dbModule from "../../src/db";
import * as electronModule from "../../src/Electron";
import * as recoveryModule from "../../src/ui/React/RecoveryRoot";
import { Engine } from "../../src/engine";
import { RunningScript } from "../../src/Script/RunningScript";
import { WorkerScript } from "../../src/Netscript/WorkerScript";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { generateNextPid } from "../../src/Netscript/Pid";
import { NetscriptFunctions } from "../../src/NetscriptFunctions";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { killWorkerScriptByPid } from "../../src/Netscript/killWorkerScript";
import { resolveScriptFilePath } from "../../src/Paths/ScriptFilePath";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

const mockReact = React;
let mockSwcFactory: () => Promise<void> = () => Promise.resolve();

jest.mock("@swc/wasm-web", () => ({
  __esModule: true,
  default: () => mockSwcFactory(),
}));

jest.mock("../../src/ui/GameRoot", () => ({
  GameRoot: () => mockReact.createElement("div", { "data-testid": "mock-game-root" }, "Game Loaded"),
}));

jest.mock("react-syntax-highlighter", () => ({
  __esModule: true,
  default: ({
    children,
    language,
    customStyle,
  }: {
    children: React.ReactNode;
    language?: string;
    customStyle?: React.CSSProperties;
  }) =>
    mockReact.createElement(
      "pre",
      { "data-language": language, style: customStyle },
      mockReact.createElement("code", null, children),
    ),
}));

jest.mock("react-syntax-highlighter/dist/esm/styles/hljs", () => ({
  monokaiSublime: {},
}));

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

function setInputValue(input: HTMLInputElement, value: string): void {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function getEmotionCssText(): string {
  const chunks: string[] = [];
  for (const styleEl of Array.from(document.head.querySelectorAll("style"))) {
    if (styleEl.textContent) {
      chunks.push(styleEl.textContent);
    }
    if (styleEl.sheet) {
      for (const rule of Array.from(styleEl.sheet.cssRules)) {
        chunks.push(rule.cssText);
      }
    }
  }
  return chunks.join("\n");
}

function spawnWorker(filename: string): RunningScript {
  const home = Player.getHomeComputer();
  home.maxRam = 64;
  const scriptPath = must(resolveScriptFilePath(filename), `${filename} path`);
  home.writeToScriptFile(scriptPath, "export async function main(ns) { await ns.sleep(60000); }");
  const baseScript = must(home.scripts.get(scriptPath), `${filename} script`);
  const rs = new RunningScript(baseScript, 2, []);
  const pid = generateNextPid();
  const ws = new WorkerScript(rs, pid, NetscriptFunctions);
  workerScripts.set(pid, ws);
  home.runScript(rs);
  return rs;
}

function makeAchievement(
  overrides: Partial<Achievement> & { ID: AchievementId; Name: string; Description: string },
): Achievement {
  return {
    Condition: () => false,
    ...overrides,
  };
}

describe("Wave U19-A — LogBoxManager, MD Code/Search/DocLink, Achievements UX & Global Modal/Loading/Snackbar/Reset Lifecycle", () => {
  let host: HTMLDivElement;
  let origClipboardDescriptor: PropertyDescriptor | undefined;
  let origWelllight: string;
  let origTitle: string;
  let origLigatures: string;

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
    prestigeWorkerScripts();
    origClipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    origWelllight = Settings.theme.welllight;
    origTitle = document.title;
    origLigatures = document.body.style.fontVariantLigatures;
    mockSwcFactory = () => Promise.resolve();

    Player.sourceFiles.clear();
    Player.bitNodeOptions.sourceFileOverrides.clear();
    Player.bitNodeN = 1;

    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => {
      LogBoxClearEvents.emit();
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    prestigeWorkerScripts();
    Settings.theme.welllight = origWelllight;
    document.title = origTitle;
    document.body.style.fontVariantLigatures = origLigatures;

    if (origClipboardDescriptor) {
      Object.defineProperty(navigator, "clipboard", origClipboardDescriptor);
    } else {
      Reflect.deleteProperty(navigator, "clipboard");
    }

    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  function render(node: React.ReactElement): void {
    act(() => {
      ReactDOM.render(withTheme(node), host);
    });
  }

  test("U19A-1: LogBoxManager (dynamic border, 0-cost topmost click & z-index compaction below Snackbar, overflowY auto, Copy logs, dblclick minimize & Stopped badge)", async () => {
    jest.useFakeTimers();
    const writeTextMock = jest.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: writeTextMock },
    });

    Settings.theme.welllight = "#123456";
    const rs1 = spawnWorker("u19a-tail-1.js");
    const rs2 = spawnWorker("u19a-tail-2.js");

    let managerRenders = 0;
    render(
      <React.Profiler
        id="logbox-manager"
        onRender={() => {
          managerRenders++;
        }}
      >
        <LogBoxManager hidden={false} />
      </React.Profiler>,
    );

    act(() => {
      LogBoxEvents.emit(rs1);
      LogBoxEvents.emit(rs2);
    });

    // Dynamic borderColor uses live Settings.theme.welllight and overflowY is auto (not scroll)
    const cssText = getEmotionCssText();
    expect(cssText).toContain("#123456");
    expect(cssText).toMatch(/overflow-y:\s*auto/);
    expect(cssText).not.toMatch(/overflow-y:\s*scroll/);

    const dragHeaders = Array.from(host.querySelectorAll<HTMLDivElement>(".drag"));
    expect(dragHeaders).toHaveLength(2);
    const box1 = must(dragHeaders[0].closest<HTMLDivElement>('[style*="z-index"]'), "tail 1 container");
    const box2 = must(dragHeaders[1].closest<HTMLDivElement>('[style*="z-index"]'), "tail 2 container");
    const z1Init = Number.parseInt(box1.style.zIndex, 10);
    const z2Init = Number.parseInt(box2.style.zIndex, 10);
    expect(z2Init).toBeGreaterThan(z1Init);

    // Clicking already-topmost window is a 0-cost no-op (no zIndex bump, no React re-render)
    const rendersBeforeClicks = managerRenders;
    act(() => {
      Simulate.mouseDown(box2);
      Simulate.mouseDown(box2);
      Simulate.mouseDown(box2);
    });
    expect(Number.parseInt(box2.style.zIndex, 10)).toBe(z2Init);
    expect(managerRenders).toBe(rendersBeforeClicks);

    // Alternating clicks across 950 interactions never trigger React re-renders AND compact zIndex strictly below Snackbar (logBoxBaseZIndex + 1000)
    act(() => {
      for (let i = 0; i < 950; i++) {
        Simulate.mouseDown(i % 2 === 0 ? box1 : box2);
      }
    });
    expect(managerRenders).toBe(rendersBeforeClicks);
    const z1After = Number.parseInt(box1.style.zIndex, 10);
    const z2After = Number.parseInt(box2.style.zIndex, 10);
    expect(z1After).toBeLessThan(logBoxBaseZIndex + 1000);
    expect(z2After).toBeLessThan(logBoxBaseZIndex + 1000);
    expect(z2After).toBeGreaterThan(z1After);

    // Copy logs button is disabled (wrapped in <span>) when only empty or ReactNode logs exist
    const copyBtns = Array.from(host.querySelectorAll<HTMLButtonElement>('button[aria-label="Copy logs"]'));
    expect(copyBtns).toHaveLength(2);
    expect(copyBtns[0].disabled).toBe(true);
    expect(copyBtns[0].parentElement?.tagName).toBe("SPAN");

    act(() => {
      rs1.log(React.createElement("span", null, "jsx-only-node"));
      rs1.tailProps?.rerender();
    });
    expect(copyBtns[0].disabled).toBe(true);

    // String log lines enable Copy logs and copy ONLY string entries joined by "\n"
    act(() => {
      rs1.log("line-one");
      rs1.log("line-two");
      rs1.tailProps?.rerender();
    });
    expect(copyBtns[0].disabled).toBe(false);
    await act(async () => {
      copyBtns[0].click();
      await Promise.resolve();
    });
    expect(writeTextMock).toHaveBeenCalledWith("line-one\nline-two");
    expect(copyBtns[0].querySelector('svg[data-testid="CheckIcon"]')).not.toBeNull();
    act(() => {
      jest.advanceTimersByTime(1600);
    });
    expect(copyBtns[0].querySelector('svg[data-testid="ContentCopyIcon"]')).not.toBeNull();

    // Clipboard rejection does not throw unhandled rejection
    writeTextMock.mockRejectedValueOnce(new Error("clipboard denied"));
    await act(async () => {
      copyBtns[0].click();
      await Promise.resolve();
    });

    // Double-click on .drag toggles minimize/expand, while double-click inside .logbox-header-actions is ignored
    expect(rs1.tailProps?.minimized).toBe(false);
    const headerActions = must(dragHeaders[0].querySelector(".logbox-header-actions"), "header actions");
    act(() => {
      Simulate.doubleClick(headerActions);
    });
    expect(rs1.tailProps?.minimized).toBe(false);
    act(() => {
      Simulate.doubleClick(dragHeaders[0]);
    });
    expect(rs1.tailProps?.minimized).toBe(true);
    act(() => {
      Simulate.doubleClick(dragHeaders[0]);
    });
    expect(rs1.tailProps?.minimized).toBe(false);

    // Inline "Stopped" badge appears when script stops
    expect(dragHeaders[0].textContent).not.toContain("Stopped");
    act(() => {
      killWorkerScriptByPid(rs1.pid);
      rs1.tailProps?.rerender();
    });
    expect(dragHeaders[0].textContent).toContain("Stopped");

    // Closing all windows resets layerCounter so the next opened window starts cleanly at logBoxBaseZIndex
    act(() => {
      LogBoxClearEvents.emit();
    });
    const rs3 = spawnWorker("u19a-tail-3.js");
    act(() => {
      LogBoxEvents.emit(rs3);
    });
    const box3 = must(
      host.querySelector<HTMLDivElement>(".drag")?.closest<HTMLDivElement>('[style*="z-index"]'),
      "tail 3 container",
    );
    expect(Number.parseInt(box3.style.zIndex, 10)).toBe(logBoxBaseZIndex);
  });

  test("U19A-2: MD code.tsx (div Pre + Copy code block), AutoCompleteSearchBox (case-insensitive, Clear & Escape) & DocumentationLink (no page leak, keyboard Enter/Space)", async () => {
    jest.useFakeTimers();
    const writeTextMock = jest.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: writeTextMock },
    });

    // 1. MD Pre & BigCode
    render(
      <div>
        <MdPre>
          <MdCode
            inline={false}
            className="language-js"
            node={{ type: "element", tagName: "code", properties: {}, children: [] }}
          >
            {"const x = ns.getServerMaxRam('home');"}
          </MdCode>
        </MdPre>
      </div>,
    );
    expect(host.querySelector("span pre")).toBeNull();
    expect(host.querySelector("div pre")).not.toBeNull();

    const copyCodeBtn = must(
      host.querySelector<HTMLButtonElement>('button[aria-label="Copy code block"]'),
      "Copy code block button",
    );
    expect(copyCodeBtn.textContent?.trim()).toBe("Copy");
    await act(async () => {
      copyCodeBtn.click();
      await Promise.resolve();
    });
    expect(writeTextMock).toHaveBeenCalledWith("const x = ns.getServerMaxRam('home');");
    expect(copyCodeBtn.textContent?.trim()).toBe("Copied!");

    const clearTimeoutSpy = jest.spyOn(global, "clearTimeout");
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    expect(clearTimeoutSpy).toHaveBeenCalled();
    jest.useRealTimers();

    // 2. AutoCompleteSearchBox: case-insensitive scoring + substring priority + Clear button + Escape
    const suggestions = [
      "bitburner.ns.hack.md",
      "bitburner.ns.getServerMaxRam.md",
      "bitburner.ns.getServerMoneyAvailable.md",
    ];
    const onSelection = jest.fn();
    render(
      <AutoCompleteSearchBox
        placeholder="Search NS API"
        maxSuggestions={10}
        suggestionList={() => suggestions}
        ignoredTextRegex={/^bitburner\.|\.md$/g}
        onSelection={onSelection}
      />,
    );
    const searchInput = must(
      host.querySelector<HTMLInputElement>('input[placeholder="Search NS API"]'),
      "AutoComplete input",
    );
    expect(host.querySelector('button[aria-label="Clear search"]')).toBeNull();

    // Case-insensitive query matches camelCase suggestion first
    act(() => {
      setInputValue(searchInput, "GETSERVERMAXRAM");
    });
    expect(host.querySelector('button[aria-label="Clear search"]')).not.toBeNull();
    act(() => {
      Simulate.keyDown(searchInput, { key: "Enter" });
    });
    expect(onSelection).toHaveBeenCalled();
    const firstCallArgs = onSelection.mock.calls[0];
    const matchedOptions = firstCallArgs[2] as string[];
    expect(matchedOptions[0]).toBe("bitburner.ns.getServerMaxRam.md");

    // Escape clears searchValue & hides Clear button
    act(() => {
      Simulate.keyDown(searchInput, { key: "Escape" });
    });
    expect(searchInput.value).toBe("");
    expect(host.querySelector('button[aria-label="Clear search"]')).toBeNull();

    // Clear button click also clears searchValue
    act(() => {
      setInputValue(searchInput, "HACK");
    });
    const clearSearchBtn = must(
      host.querySelector<HTMLButtonElement>('button[aria-label="Clear search"]'),
      "Clear search button",
    );
    act(() => {
      clearSearchBtn.click();
    });
    expect(searchInput.value).toBe("");

    // 3. DocumentationLink: no page DOM leak, no stray target="_blank", role=button, tabIndex=0, keyboard Enter/Space + Ctrl
    const toPageSpy = jest.spyOn(Router, "toPage").mockImplementation(() => {});
    const routerPageSpy = jest.spyOn(Router, "page").mockReturnValue(Page.Terminal);
    const openExternalSpy = jest.spyOn(DocumentationModule, "openDocExternally").mockImplementation(() => {});
    const openPopupSpy = jest.spyOn(DocumentationRootModule, "openDocumentationPopUp").mockImplementation(() => {});

    render(<DocumentationLink page="help/getting_started.md">Getting Started</DocumentationLink>);
    const linkEl = must(host.querySelector<HTMLElement>('[role="button"]'), "DocumentationLink");
    expect(linkEl.getAttribute("page")).toBeNull();
    expect(linkEl.getAttribute("target")).toBeNull();
    expect(linkEl.getAttribute("tabindex")).toBe("0");

    act(() => {
      Simulate.keyDown(linkEl, { key: "Enter" });
    });
    expect(toPageSpy).toHaveBeenCalledWith(Page.Documentation, { docPage: "help/getting_started.md" });

    act(() => {
      Simulate.keyDown(linkEl, { key: " ", ctrlKey: true });
    });
    expect(openExternalSpy).toHaveBeenCalledWith("help/getting_started.md");

    routerPageSpy.mockReturnValue(Page.BitVerse);
    act(() => {
      Simulate.keyDown(linkEl, { key: " " });
    });
    expect(openPopupSpy).toHaveBeenCalledWith("help/getting_started.md");
  });

  test("U19A-3: Achievements (ExpandMoreIcon, 420px 1fr responsive grid, invalid timestamp guard, O(N) partition, Steam-only toggle & strict zero-spoiler search)", () => {
    const achUnlockedSteam = makeAchievement({
      ID: "SF1.1",
      Name: "First Script",
      Description: "Run your very first script on home.",
    });
    const achLockedLocal = makeAchievement({
      ID: "SF2.1",
      Name: "Night Owl",
      Description: "Code past midnight without Steam.",
      NotInSteam: true,
    });
    const achLockedSteam = makeAchievement({
      ID: "SF3.1",
      Name: "Server Mogul",
      Description: "Purchase a fleet of servers.",
    });
    const achUnavailable = makeAchievement({
      ID: "SF4.1",
      Name: "Hidden BitNode Secret Title",
      Description: "Spoiler unavailable mechanic description.",
      Visible: () => false,
    });
    const achSecret = makeAchievement({
      ID: "SF5.1",
      Name: "Zebra Secret Name",
      Description: "Zebra secret spoiler description.",
      Secret: true,
    });

    // 1. AchievementEntry invalid timestamp guards (NaN, Infinity, 1e20) -> "Acquired" (no "Invalid Date")
    render(
      <AchievementEntry achievement={achUnlockedSteam} unlockedOn={1e20} cssFiltersUnlocked="" cssFiltersLocked="" />,
    );
    expect(host.textContent).toContain("Acquired");
    expect(host.textContent).not.toContain("Invalid Date");
    expect(host.textContent).not.toContain("Acquired on");

    render(
      <AchievementEntry
        achievement={achUnlockedSteam}
        unlockedOn={Number.NaN}
        cssFiltersUnlocked=""
        cssFiltersLocked=""
      />,
    );
    expect(host.textContent).toContain("Acquired");
    expect(host.textContent).not.toContain("Invalid Date");

    // 2. AchievementCategory expand icon & responsive 420px 1fr grid
    render(
      <AchievementCategory title="Locked" achievements={[{ achievement: achLockedSteam }]}>
        <div>item</div>
      </AchievementCategory>,
    );
    expect(host.querySelector('svg[data-testid="ExpandMoreIcon"]')).not.toBeNull();
    expect(getEmotionCssText()).toContain("minmax(min(100%, 420px), 1fr)");

    // 3. AchievementList search, Steam-only toggle (no variant=contained), and STRICT ZERO-SPOILER enforcement
    render(
      <AchievementList
        achievements={[achUnlockedSteam, achLockedLocal, achLockedSteam, achUnavailable, achSecret]}
        playerAchievements={[{ ID: "SF1.1", unlockedOn: 1_700_000_000_000 }]}
      />,
    );

    expect(host.textContent).toContain("Acquired (1/5, 1/4 for Steam)");
    expect(host.textContent).toContain("Locked (2 remaining, 1 for Steam)");
    expect(host.textContent).toContain("Unavailable (1 remaining, 1 for Steam)");
    expect(host.textContent).toContain("Secret (1 remaining, 1 for Steam)");

    const steamToggle = must(findButtonByText(host, "Steam only"), "Steam only toggle");
    expect(steamToggle.getAttribute("aria-pressed")).toBe("false");
    expect(steamToggle.className).not.toContain("MuiButton-contained");
    act(() => {
      steamToggle.click();
    });
    expect(steamToggle.getAttribute("aria-pressed")).toBe("true");
    expect(steamToggle.className).not.toContain("MuiButton-contained");
    expect(host.textContent).not.toContain("Night Owl");
    expect(host.textContent).toContain("Server Mogul");

    // Turn off Steam only and search for a visible locked achievement
    act(() => {
      steamToggle.click();
    });
    const searchInput = must(
      host.querySelector<HTMLInputElement>('input[placeholder="Search achievements by name or description..."]'),
      "Achievement search input",
    );
    act(() => {
      setInputValue(searchInput, "mogul");
    });
    expect(host.textContent).toContain("Server Mogul");
    expect(host.textContent).toContain("Showing 1 matching achievement");
    // Unavailable & Secret sections MUST be hidden during text search
    expect(host.textContent).not.toContain("Unavailable");
    expect(host.textContent).not.toContain("Secret");

    // ZERO SPOILER: searching Secret or Unavailable achievement ID/Name/Description MUST return 0 matching cards!
    for (const spoilerTerm of ["SF5.1", "Zebra Secret Name", "Hidden BitNode Secret Title", "Spoiler unavailable"]) {
      act(() => {
        setInputValue(searchInput, spoilerTerm);
      });
      expect(host.textContent).toContain("Showing 0 matching achievements");
      expect(host.textContent).toContain(`No visible achievements match "${spoilerTerm}".`);
      expect(host.querySelectorAll("h6")).toHaveLength(0);
      expect(host.textContent).not.toContain("Zebra secret spoiler description.");
      expect(host.textContent).not.toContain("Spoiler unavailable mechanic description.");
      expect(host.textContent).not.toContain("Unavailable");
      expect(host.textContent).not.toContain("Secret (");
    }

    const resetBtn = must(findButtonByText(host, "Reset filters"), "Reset filters button");
    act(() => {
      resetBtn.click();
    });
    expect(searchInput.value).toBe("");
    expect(host.textContent).toContain("Unavailable");
    expect(host.textContent).toContain("Secret");
  });

  test("U19A-4: Modal close tooltip/a11y, LoadingScreen effect/unmount cancellation, Snackbar Paper click/inner button/duration guards, SoftResetButton & DeleteGameButton", async () => {
    // 1. Modal: accessible close button with Tooltip & aria-label="Close modal"
    const onModalClose = jest.fn();
    render(
      <Modal open={true} onClose={onModalClose}>
        <div>Modal Body</div>
      </Modal>,
    );
    const closeModalBtn = must(
      document.body.querySelector<HTMLButtonElement>('button[aria-label="Close modal"]'),
      "Modal close IconButton",
    );
    act(() => {
      closeModalBtn.click();
    });
    expect(onModalClose).toHaveBeenCalledTimes(1);
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });

    // 2. LoadingScreen: document.title/ligatures in effect, 2000ms recovery hint, unmount cancels async load
    jest.useFakeTimers();
    let resolveLoad!: (data: string) => void;
    const loadPromise = new Promise<string>((resolve) => {
      resolveLoad = resolve;
    });
    jest.spyOn(dbModule, "load").mockReturnValue(loadPromise);
    const engineLoadSpy = jest.spyOn(Engine, "load").mockImplementation(() => {});
    const pushReadySpy = jest.spyOn(electronModule, "pushGameReady").mockImplementation(() => {});
    const recoverySpy = jest.spyOn(recoveryModule, "ActivateRecoveryMode").mockImplementation(() => {});

    render(<LoadingScreen />);
    expect(document.title).toContain("Bitburner v");
    expect(document.body.style.fontVariantLigatures).toBe("none");
    expect(host.textContent).not.toContain("export.html");

    act(() => {
      jest.advanceTimersByTime(2100);
    });
    expect(host.textContent).toContain("export.html");

    // Unmount before load resolves -> Engine.load / pushGameReady / ActivateRecoveryMode MUST NOT fire!
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    await act(async () => {
      resolveLoad("");
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(engineLoadSpy).not.toHaveBeenCalled();
    expect(pushReadySpy).not.toHaveBeenCalled();
    expect(recoverySpy).not.toHaveBeenCalled();

    // 3. Snackbar: Paper click dismisses, inner button click does NOT get swallowed, duration guards
    render(
      <SnackbarProvider>
        <Snackbar hidden={false} />
      </SnackbarProvider>,
    );

    const undoSpy = jest.fn();
    act(() => {
      SnackbarEvents.emit(
        <div data-testid="toast-body">
          Theme changed
          <Button size="small" onClick={undoSpy}>
            UNDO
          </Button>
        </div>,
        ToastVariant.INFO,
        Number.POSITIVE_INFINITY,
      );
    });
    expect(document.body.textContent).toContain("Theme changed");

    // Infinity -> null (remains open after 60s)
    act(() => {
      jest.advanceTimersByTime(60_000);
    });
    expect(document.body.textContent).toContain("Theme changed");

    // Clicking inner UNDO button calls undoSpy and does NOT dismiss via Paper click
    const undoBtn = must(findButtonByText(document.body, "UNDO"), "Snackbar UNDO button");
    act(() => {
      undoBtn.click();
    });
    expect(undoSpy).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).toContain("Theme changed");

    // Clicking Paper body outside button dismisses the toast (Slide 195ms -> delay 125ms -> Collapse 175ms)
    const toastBody = must(document.body.querySelector<HTMLElement>('[data-testid="toast-body"]'), "Toast body");
    act(() => {
      toastBody.click();
    });
    for (let step = 0; step < 3; step++) {
      act(() => {
        jest.advanceTimersByTime(300);
      });
    }
    expect(document.body.textContent).not.toContain("Theme changed");

    // NaN & negative durations normalize to 2000ms (auto-hide cleanly), huge duration clamps to 2_147_483_647 (no immediate overflow dismiss)
    act(() => {
      SnackbarEvents.emit("Bad NaN toast", ToastVariant.WARNING, Number.NaN);
      SnackbarEvents.emit("Negative duration toast", ToastVariant.ERROR, -500);
      SnackbarEvents.emit("Huge duration toast", ToastVariant.SUCCESS, 1e12);
    });
    expect(document.body.textContent).toContain("Bad NaN toast");
    expect(document.body.textContent).toContain("Negative duration toast");
    expect(document.body.textContent).toContain("Huge duration toast");
    // Advance past Slide enter (225ms) + 2000ms autoHide + Slide/Collapse exit stages
    act(() => {
      jest.advanceTimersByTime(2500);
    });
    for (let step = 0; step < 3; step++) {
      act(() => {
        jest.advanceTimersByTime(300);
      });
    }
    expect(document.body.textContent).not.toContain("Bad NaN toast");
    expect(document.body.textContent).not.toContain("Negative duration toast");
    expect(document.body.textContent).toContain("Huge duration toast");

    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    jest.useRealTimers();

    // 4. SoftResetButton: lazy modal, spoiler-free BN1 copy, closes modal on confirm
    const onSoftReset = jest.fn();
    render(<SoftResetButton onTriggered={onSoftReset} />);
    expect(document.body.querySelectorAll(".MuiModal-root")).toHaveLength(0);

    const softResetBtn = must(findButtonByText(host, "Soft Reset"), "Soft Reset button");
    act(() => {
      softResetBtn.click();
    });
    expect(document.body.textContent).toContain("Soft Reset will:");
    expect(document.body.textContent).not.toContain("Bladeburner");
    expect(document.body.textContent).not.toContain("Grafting");

    const confirmSoftReset = must(findButtonByText(document.body, "Confirm"), "SoftReset Confirm button");
    act(() => {
      confirmSoftReset.click();
    });
    expect(onSoftReset).toHaveBeenCalledTimes(1);
    expect(document.body.querySelectorAll(".MuiModal-root")).toHaveLength(0);

    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });

    // 5. DeleteGameButton: lazy modal, error.main emphasis, double-click lock (span-wrapped Tooltip), error display & unmount timer cleanup
    let rejectDelete!: (err: Error) => void;
    let resolveDelete!: () => void;
    const deleteSpy = jest
      .spyOn(dbModule, "deleteGame")
      .mockImplementationOnce(
        () =>
          new Promise<void>((_res, rej) => {
            rejectDelete = rej;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<void>((res) => {
            resolveDelete = res;
          }),
      );
    const consoleErrSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const pushDisableRestoreSpy = jest.spyOn(electronModule, "pushDisableRestore").mockImplementation(() => {});

    render(<DeleteGameButton color="error" />);
    expect(document.body.querySelectorAll(".MuiModal-root")).toHaveLength(0);

    const deleteSaveBtn = must(findButtonByText(host, "Delete Save"), "Delete Save button");
    act(() => {
      deleteSaveBtn.click();
    });
    expect(document.body.textContent).toContain("(It's permanent!)");

    const deleteConfirmBtn = must(findButtonByText(document.body, "Confirm"), "Delete Confirm button");
    expect(deleteConfirmBtn.parentElement?.tagName).toBe("SPAN");

    // Double-click lock: rapid double-click invokes deleteGame() ONLY once & disables Confirm
    act(() => {
      deleteConfirmBtn.click();
      deleteConfirmBtn.click();
    });
    expect(deleteSpy).toHaveBeenCalledTimes(1);
    const deletingBtn = must(findButtonByText(document.body, "Deleting..."), "Deleting disabled button");
    expect(deletingBtn.disabled).toBe(true);

    // Rejection unlocks Confirm and shows visible error message
    await act(async () => {
      rejectDelete(new Error("IndexedDB blocked"));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(consoleErrSpy).toHaveBeenCalled();
    expect(document.body.textContent).toContain("Failed to delete save: IndexedDB blocked");
    const retryConfirmBtn = must(findButtonByText(document.body, "Confirm"), "Retry Confirm button");
    expect(retryConfirmBtn.disabled).toBe(false);

    // Success + unmount before reload timer fires cleans reload timeout
    jest.useFakeTimers();
    const clearTimeoutDeleteSpy = jest.spyOn(global, "clearTimeout");
    act(() => {
      retryConfirmBtn.click();
    });
    await act(async () => {
      resolveDelete();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(pushDisableRestoreSpy).toHaveBeenCalledTimes(1);
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    expect(clearTimeoutDeleteSpy).toHaveBeenCalled();
  });

  test("U19A-5a: MD code.tsx Copy button renders after <pre> with no z-index: 1 and reserves top gutter padding", () => {
    render(
      <MdPre>
        <MdCode
          inline={false}
          className="language-js"
          node={{ type: "element", tagName: "code", properties: {}, children: [] }}
        >
          {"const veryLongLine = ns.getServerMaxRam('home') + ns.getServerUsedRam('home');"}
        </MdCode>
      </MdPre>,
    );
    const preEl = must(host.querySelector<HTMLPreElement>("pre"), "code block <pre>");
    const copyCodeBtn = must(
      host.querySelector<HTMLButtonElement>('button[aria-label="Copy code block"]'),
      "Copy code block button",
    );
    expect(Boolean(preEl.compareDocumentPosition(copyCodeBtn) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
    const cssText = getEmotionCssText();
    const copyBtnClasses = Array.from(copyCodeBtn.classList).filter((c) => c.startsWith("css-"));
    for (const cls of copyBtnClasses) {
      const escapedCls = cls.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const matchingRules = cssText.match(new RegExp(`\\.${escapedCls}[^{]*\\{[^}]*\\}`, "g")) ?? [];
      for (const rule of matchingRules) {
        expect(rule).not.toMatch(/z-index:\s*1\b/);
      }
    }
    expect(Number.parseFloat(preEl.style.paddingTop)).toBeGreaterThanOrEqual(32);
    expect(preEl.style.paddingRight).not.toBe("76px");
  });

  test("U19A-5b: LogBoxManager hides inline Stopped badge below 260px and ignores double-clicks on custom title interactive controls", () => {
    const rs = spawnWorker("u19a-audit-hud.js");
    render(<LogBoxManager hidden={false} />);
    act(() => {
      LogBoxEvents.emit(rs);
    });
    act(() => {
      rs.title = (
        <>
          <span data-testid="custom-title-label">HUD</span>
          <button data-testid="custom-title-btn" type="button">
            Action
          </button>
        </>
      );
      rs.tailProps?.rerender();
    });
    const customTitleBtn = must(
      host.querySelector<HTMLButtonElement>('[data-testid="custom-title-btn"]'),
      "custom title button",
    );
    expect(rs.tailProps?.minimized).toBe(false);
    act(() => {
      Simulate.doubleClick(customTitleBtn);
    });
    expect(rs.tailProps?.minimized).toBe(false);

    const dragHeader = must(host.querySelector<HTMLDivElement>(".drag"), "tail drag header");
    act(() => {
      killWorkerScriptByPid(rs.pid);
      rs.tailProps?.rerender();
    });
    // Wide (>= 260) shows Stopped badge
    expect(dragHeader.textContent).toContain("Stopped");
    // Narrow (< 260) hides inline Stopped badge so title & Re-run stay uncrushed
    act(() => {
      rs.tailProps?.setSize(180, 120);
    });
    expect(dragHeader.textContent).not.toContain("Stopped");
    expect(dragHeader.querySelector('[data-testid="custom-title-label"]')?.textContent).toBe("HUD");
    expect(dragHeader.querySelector('button[aria-label="Re-run script"]')).not.toBeNull();
    // Resizing back >= 260 restores Stopped badge
    act(() => {
      rs.tailProps?.setSize(320, 200);
    });
    expect(dragHeader.textContent).toContain("Stopped");
  });

  test("U19A-5c: Snackbar preserves toast on drag-select and [role='button']/text-node clicks, and dismisses on plain click", () => {
    jest.useFakeTimers();
    render(
      <SnackbarProvider>
        <Snackbar hidden={false} />
      </SnackbarProvider>,
    );
    const roleBtnSpy = jest.fn();
    act(() => {
      SnackbarEvents.emit(
        <div data-testid="audit-toast-body">
          Selectable alert
          <span role="button" tabIndex={0} data-testid="toast-role-btn" onClick={roleBtnSpy}>
            Copy ID
          </span>
        </div>,
        ToastVariant.INFO,
        Number.POSITIVE_INFINITY,
      );
    });
    expect(document.body.textContent).toContain("Selectable alert");
    // Complete notistack Slide enter transition (225ms) so click handlers test live `entered === true` dismissal
    act(() => {
      jest.advanceTimersByTime(300);
    });

    // Non-empty window selection prevents dismiss on click
    const selectionSpy = jest.spyOn(window, "getSelection").mockReturnValue({
      toString: () => "Selectable",
    } as Selection);
    const auditToastBody = must(
      document.body.querySelector<HTMLElement>('[data-testid="audit-toast-body"]'),
      "audit toast body",
    );
    act(() => {
      auditToastBody.click();
    });
    for (let step = 0; step < 3; step++) {
      act(() => {
        jest.advanceTimersByTime(300);
      });
    }
    expect(document.body.textContent).toContain("Selectable alert");

    // Empty selection + clicking [role="button"] (and its inner text node) does NOT dismiss
    selectionSpy.mockReturnValue({ toString: () => "" } as Selection);
    const roleBtn = must(document.body.querySelector<HTMLElement>('[data-testid="toast-role-btn"]'), "role button");
    act(() => {
      roleBtn.click();
    });
    for (let step = 0; step < 3; step++) {
      act(() => {
        jest.advanceTimersByTime(300);
      });
    }
    expect(roleBtnSpy).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).toContain("Selectable alert");

    // Clicking a Text node inside [role="button"] also does NOT dismiss
    const roleBtnTextNode = must(roleBtn.firstChild, "role button text node");
    act(() => {
      roleBtnTextNode.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    for (let step = 0; step < 3; step++) {
      act(() => {
        jest.advanceTimersByTime(300);
      });
    }
    expect(document.body.textContent).toContain("Selectable alert");

    // Plain click on toast body with empty selection DOES dismiss
    act(() => {
      auditToastBody.click();
    });
    for (let step = 0; step < 3; step++) {
      act(() => {
        jest.advanceTimersByTime(300);
      });
    }
    expect(document.body.textContent).not.toContain("Selectable alert");
  });

  test("U19A-5d: DeleteGameButton still invokes pushDisableRestore when unmounted while deleteGame() is in flight without scheduling reload or unmounted setState", async () => {
    jest.useFakeTimers();
    let resolveInFlightDelete!: () => void;
    jest.spyOn(dbModule, "deleteGame").mockReturnValueOnce(
      new Promise<void>((res) => {
        resolveInFlightDelete = res;
      }),
    );
    const pushDisableRestoreSpy = jest.spyOn(electronModule, "pushDisableRestore").mockImplementation(() => {});
    const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});

    render(<DeleteGameButton color="error" />);
    act(() => {
      must(findButtonByText(host, "Delete Save"), "Delete Save button").click();
    });
    act(() => {
      must(findButtonByText(document.body, "Confirm"), "Delete Confirm button").click();
    });
    // Unmount while deleteGame() is still in flight
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    jest.clearAllTimers();

    await act(async () => {
      resolveInFlightDelete();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(pushDisableRestoreSpy).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);
    const unmountedWarnings = consoleErrorSpy.mock.calls.filter((args) =>
      args.some((a) => typeof a === "string" && a.includes("unmounted")),
    );
    expect(unmountedWarnings).toHaveLength(0);
  });
});
