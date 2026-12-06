import React from "react";
import ReactDOM from "react-dom";
import { act, Simulate } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import type { editor, Position } from "monaco-editor";
import type { DragDropContextProps, DropResult } from "react-beautiful-dnd";
import { TTheme } from "../../src/Themes/ui/Theme";
import { Player } from "@player";
import { CityName, CompanyName, JobName } from "@enums";
import { CharacterStats } from "../../src/ui/CharacterStats";
import { ThemeEditorModal as ScriptThemeEditorModal } from "../../src/ScriptEditor/ui/ThemeEditorModal";
import { OptionsModal } from "../../src/ScriptEditor/ui/OptionsModal";
import { defaultMonacoTheme, type IScriptEditorTheme } from "../../src/ScriptEditor/ui/themes";
import type { Options as EditorOptions } from "../../src/ScriptEditor/ui/Options";
import { Tabs } from "../../src/ScriptEditor/ui/Tabs";
import { OpenScript } from "../../src/ScriptEditor/ui/OpenScript";
import {
  defaultPage,
  HistoryProvider,
  useHistory,
  useNavigator,
  windowTopPositionOfPages,
} from "../../src/ui/React/Documentation";
import { DocumentationPopUp } from "../../src/Documentation/ui/DocumentationPopUp";
import { DocumentationRoot } from "../../src/Documentation/ui/DocumentationRoot";
import { DocumentationPopUpEvents } from "../../src/Documentation/root";
import { CopyableText } from "../../src/ui/React/CopyableText";
import { RecentErrorsPage } from "../../src/ErrorHandling/RecentErrorsPage";
import { ErrorState, type ErrorRecord } from "../../src/ErrorHandling/ErrorState";
import { ActiveScriptsPage } from "../../src/ui/ActiveScripts/ActiveScriptsPage";
import { ServerAccordion } from "../../src/ui/ActiveScripts/ServerAccordion";
import { RecentScriptAccordion } from "../../src/ui/ActiveScripts/RecentScriptAccordion";
import { AlertEvents } from "../../src/ui/React/AlertManager";
import { asFilePath } from "../../src/Paths/FilePath";
import { resolveScriptFilePath } from "../../src/Paths/ScriptFilePath";
import { RunningScript } from "../../src/Script/RunningScript";
import { WorkerScript } from "../../src/Netscript/WorkerScript";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { generateNextPid } from "../../src/Netscript/Pid";
import { NetscriptFunctions } from "../../src/NetscriptFunctions";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Settings } from "../../src/Settings/Settings";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

const mockReact = React;
const mockUseNavigator = useNavigator;
let mockCapturedOnDragEnd: ((result: DropResult) => void) | null = null;

jest.mock("react-beautiful-dnd", () => {
  const actual = jest.requireActual<typeof import("react-beautiful-dnd")>("react-beautiful-dnd");
  return {
    ...actual,
    DragDropContext: (props: DragDropContextProps) => {
      mockCapturedOnDragEnd = props.onDragEnd;
      return mockReact.createElement(actual.DragDropContext, props);
    },
  };
});

jest.mock("../../src/ui/MD/MD", () => ({
  MD: ({ pageFilePath }: { pageFilePath: string }) => {
    const navigator = mockUseNavigator();
    return mockReact.createElement(
      "div",
      { "data-testid": "mock-md-doc" },
      mockReact.createElement("span", { "data-testid": "mock-md-path" }, pageFilePath),
      mockReact.createElement(
        "button",
        {
          type: "button",
          onClick: () => navigator.navigate("getting_started.md", false),
        },
        "Go to Getting Started",
      ),
    );
  },
}));

fixDoImportIssue();

function withTheme(node: React.ReactElement): React.ReactElement {
  return React.createElement(TTheme, null, node);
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

function hasResponsivePaddingRight(el: Element | null, expectedPx: string): boolean {
  if (!el) return false;
  const classes = Array.from(el.classList).filter((c) => c.startsWith("css-"));
  const cssText = getEmotionCssText();
  return classes.some((cls) => {
    const escapedCls = cls.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(`\\.${escapedCls}[^{]*\\{[^}]*padding-right:\\s*${expectedPx}`);
    return pattern.test(cssText);
  });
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

function setTextareaValue(textarea: HTMLTextAreaElement, value: string): void {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value");
  descriptor?.set?.call(textarea, value);
  textarea.dispatchEvent(new Event("input", { bubbles: true }));
}

function triggerHoverTooltip(target: Element): string {
  act(() => {
    target.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    jest.advanceTimersByTime(1000);
  });
  return Array.from(document.body.querySelectorAll('[role="tooltip"]'))
    .map((el) => el.textContent ?? "")
    .join(" ");
}

describe("Wave U18-B — CharacterStats, ScriptEditor Modals/Tabs, Documentation History/PopUp, RecentErrors/ActiveScripts A11y & CopyableText", () => {
  let host: HTMLDivElement;
  let savedEditorTheme: IScriptEditorTheme;
  let origClipboardDescriptor: PropertyDescriptor | undefined;
  let origScrollIntoView: PropertyDescriptor | undefined;
  let origElementScrollTo: PropertyDescriptor | undefined;
  let origWindowScrollTo: PropertyDescriptor | undefined;

  beforeAll(() => {
    initGameEnvironment();
    origScrollIntoView = Object.getOwnPropertyDescriptor(Element.prototype, "scrollIntoView");
    Object.defineProperty(Element.prototype, "scrollIntoView", {
      writable: true,
      configurable: true,
      value: () => {},
    });
    origElementScrollTo = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTo");
    Object.defineProperty(Element.prototype, "scrollTo", {
      writable: true,
      configurable: true,
      value: () => {},
    });
    origWindowScrollTo = Object.getOwnPropertyDescriptor(window, "scrollTo");
    Object.defineProperty(window, "scrollTo", {
      writable: true,
      configurable: true,
      value: () => {},
    });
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

  afterAll(() => {
    if (origScrollIntoView) {
      Object.defineProperty(Element.prototype, "scrollIntoView", origScrollIntoView);
    } else {
      Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    }
    if (origElementScrollTo) {
      Object.defineProperty(Element.prototype, "scrollTo", origElementScrollTo);
    } else {
      Reflect.deleteProperty(Element.prototype, "scrollTo");
    }
    if (origWindowScrollTo) {
      Object.defineProperty(window, "scrollTo", origWindowScrollTo);
    } else {
      Reflect.deleteProperty(window, "scrollTo");
    }
  });

  beforeEach(() => {
    setupBasicTestingEnvironment();
    prestigeWorkerScripts();
    savedEditorTheme = structuredClone(Settings.EditorTheme);
    origClipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, "clipboard");

    Player.sourceFiles.clear();
    Player.bitNodeOptions.sourceFileOverrides.clear();
    Player.bitNodeN = 1;
    Player.city = CityName.Sector12;
    Player.skills.intelligence = 0;
    Player.jobs = {};
    Player.playtimeSinceLastAug = 10_000;
    Player.playtimeSinceLastBitnode = 20_000;
    Player.totalPlaytime = 30_000;

    ErrorState.Errors.length = 0;
    ErrorState.UnreadErrors = 0;
    ErrorState.ActiveError = null;
    windowTopPositionOfPages.clear();

    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();

    prestigeWorkerScripts();
    Settings.EditorTheme = structuredClone(savedEditorTheme);
    if (origClipboardDescriptor) {
      Object.defineProperty(navigator, "clipboard", origClipboardDescriptor);
    } else {
      Reflect.deleteProperty(navigator, "clipboard");
    }

    ErrorState.Errors.length = 0;
    ErrorState.UnreadErrors = 0;
    ErrorState.ActiveError = null;
    windowTopPositionOfPages.clear();

    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  function render(node: React.ReactElement): void {
    act(() => {
      ReactDOM.render(withTheme(node), host);
    });
  }

  test("U18B-1: CharacterStats (200px clearance, lazy Money/Employers modals with Close & valid li, spoiler gates, NaN guards & invalid bitNodeN safety)", () => {
    Player.jobs = { [CompanyName.MegaCorp]: JobName.software0 };
    Player.playtimeSinceLastAug = Number.NaN;
    Player.mults.hacking = Number.NaN;

    render(<CharacterStats />);
    expect(hasResponsivePaddingRight(host.firstElementChild, "200px")).toBe(true);
    // Spoiler gates intact on BN1 (no SFs, Int=0)
    expect(host.textContent).not.toContain("BitNode Multipliers");
    expect(host.textContent).not.toContain("Intelligence");
    expect(host.textContent).not.toContain("Bladeburner");
    // Finite guards: no "NaN" in playtime or multipliers
    expect(host.textContent).toContain("Unknown");
    expect(host.textContent).not.toContain("NaN");
    // Lazy modals: 0 modals mounted while closed
    expect(document.body.querySelectorAll(".MuiModal-root")).toHaveLength(0);

    // Open MoneyModal via accessible button & close via Close button
    const moneyBtn = must(
      host.querySelector<HTMLButtonElement>('button[aria-label="View money sources breakdown"]'),
      "Money sources IconButton",
    );
    act(() => {
      moneyBtn.click();
    });
    expect(document.body.textContent).toContain("Money earned since you last installed Augmentations");
    const closeMoneyBtn = must(findButtonByText(document.body, "Close"), "MoneyModal Close button");
    act(() => {
      closeMoneyBtn.click();
    });

    // Open EmployersModal: valid ul > li (no ul > p), shows company & role, has Close button
    const empBtn = must(
      host.querySelector<HTMLButtonElement>('button[aria-label="View all employers"]'),
      "All employers IconButton",
    );
    act(() => {
      empBtn.click();
    });
    expect(document.body.querySelector("ul > p")).toBeNull();
    const empLi = document.body.querySelector("ul > li");
    expect(empLi).not.toBeNull();
    expect(empLi?.textContent).toContain(`${CompanyName.MegaCorp} — ${JobName.software0}`);
    const closeEmpBtn = must(findButtonByText(document.body, "Close"), "EmployersModal Close button");
    act(() => {
      closeEmpBtn.click();
    });

    // Out-of-range bitNodeN with knowAboutBitverse() === true must NOT throw
    Player.sourceFiles.set(1, 1);
    Player.bitNodeN = 999;
    expect(() => render(<CharacterStats />)).not.toThrow();
  });

  test("U18B-2: ScriptEditor ThemeEditorModal (no defaultMonacoTheme mutation, Apply/Copy JSON, no alert spam), OptionsModal (Boolean switches, draft fontSize/tabSize clamping, lazy ThemeEditor) & Tabs/Tab a11y", async () => {
    const origDefaultBg = defaultMonacoTheme.common.bg;
    const writeTextMock = jest.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: writeTextMock },
    });

    // 1. ScriptEditor ThemeEditorModal
    const onThemeChange = jest.fn();
    const onThemeClose = jest.fn();
    const alertSpy = jest.spyOn(AlertEvents, "emit");
    render(<ScriptThemeEditorModal open={true} onChange={onThemeChange} onClose={onThemeClose} />);

    // Reset button has aria-label & deep-clones defaultMonacoTheme (no reference aliasing!)
    expect(document.body.querySelector('button[aria-label="Reset common.bg to default"]')).not.toBeNull();
    const resetDefaultBtn = must(findButtonByText(document.body, "Reset to default"), "Reset to default button");
    act(() => {
      resetDefaultBtn.click();
    });
    expect(Settings.EditorTheme).not.toBe(defaultMonacoTheme);
    expect(Settings.EditorTheme.common).not.toBe(defaultMonacoTheme.common);

    // Invalid JSON typing emits 0 alerts; Apply JSON shows inline error
    const jsonTextarea = must(
      document.body.querySelector<HTMLTextAreaElement>("textarea"),
      "Editor theme JSON textarea",
    );
    act(() => {
      setTextareaValue(jsonTextarea, "{broken");
    });
    expect(alertSpy).not.toHaveBeenCalled();
    const applyJsonBtn = must(findButtonByText(document.body, "Apply JSON"), "Apply JSON button");
    act(() => {
      applyJsonBtn.click();
    });
    expect(alertSpy).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Invalid theme JSON:");

    // Valid JSON + Apply JSON updates Settings.EditorTheme without mutating defaultMonacoTheme
    const customPayload = structuredClone(defaultMonacoTheme);
    customPayload.common.bg = "112233";
    act(() => {
      setTextareaValue(jsonTextarea, JSON.stringify(customPayload));
    });
    act(() => {
      applyJsonBtn.click();
    });
    expect(Settings.EditorTheme.common.bg).toBe("112233");
    expect(defaultMonacoTheme.common.bg).toBe(origDefaultBg);

    // Copy JSON & Close
    const copyJsonBtn = must(findButtonByText(document.body, "Copy JSON"), "Copy JSON button");
    await act(async () => {
      copyJsonBtn.click();
      await Promise.resolve();
    });
    expect(writeTextMock).toHaveBeenCalledTimes(1);
    expect(findButtonByText(document.body, "Copied JSON!")).toBeDefined();

    const closeThemeBtn = must(findButtonByText(document.body, "Close"), "ThemeEditor Close button");
    act(() => {
      closeThemeBtn.click();
    });
    expect(onThemeClose).toHaveBeenCalledTimes(1);

    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });

    // 2. OptionsModal: undefined stickyScroll/minimap, draft fontSize/tabSize clamping on blur, lazy ThemeEditor, Close button
    const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const onOptionChange = jest.fn<(opt: keyof EditorOptions, val: EditorOptions[keyof EditorOptions]) => void>();
    const onOptionsClose = jest.fn();
    const baseOptions: EditorOptions = {
      theme: "monokai",
      insertSpaces: true,
      tabSize: 2,
      detectIndentation: false,
      wordWrap: "off",
      fontFamily: "JetBrainsMono",
      fontSize: 20,
      fontLigatures: false,
      cursorStyle: "line",
      cursorBlinking: "blink",
      beautifyOnSave: false,
      stickyScroll: undefined,
      minimap: undefined,
      autoSaveOnFocusChange: false,
    };

    render(
      <OptionsModal
        open={true}
        options={baseOptions}
        onClose={onOptionsClose}
        onOptionChange={onOptionChange}
        onThemeChange={() => {}}
      />,
    );
    // Zero uncontrolled Switch warnings & only 1 modal (ThemeEditorModal is NOT mounted while closed!)
    const uncontrolledWarnings = consoleErrorSpy.mock.calls.filter((args) =>
      args.some((a) => typeof a === "string" && a.includes("uncontrolled")),
    );
    expect(uncontrolledWarnings).toHaveLength(0);
    expect(document.body.querySelectorAll(".MuiModal-root")).toHaveLength(1);

    // Tab size & Font size drafts allow clearing and clamp on blur (tabSize: 1..16, fontSize: 6..48)
    const numberInputs = Array.from(document.body.querySelectorAll<HTMLInputElement>('input[type="number"]'));
    expect(numberInputs).toHaveLength(2);
    const [tabInput, fontInput] = numberInputs;
    act(() => {
      setInputValue(tabInput, "99");
    });
    act(() => {
      Simulate.blur(tabInput);
    });
    expect(onOptionChange).toHaveBeenCalledWith("tabSize", 16);

    act(() => {
      setInputValue(fontInput, "200");
    });
    act(() => {
      Simulate.blur(fontInput);
    });
    expect(onOptionChange).toHaveBeenCalledWith("fontSize", 48);

    const optionsCloseBtn = must(findButtonByText(document.body, "Close"), "OptionsModal Close button");
    act(() => {
      optionsCloseBtn.click();
    });
    expect(onOptionsClose).toHaveBeenCalledTimes(1);

    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });

    // 3. Tabs & Tab a11y + 200px clearance
    const scriptPath = must(resolveScriptFilePath("demo.js"), "demo.js path");
    Player.getHomeComputer().writeToContentFile(scriptPath, "export async function main() {}");
    const openScript = new OpenScript(
      scriptPath,
      "export async function main() {}",
      SpecialServers.Home,
      { lineNumber: 1, column: 1 } as Position,
      {} as editor.ITextModel,
      false,
    );
    render(
      <Tabs
        scripts={[openScript]}
        currentScript={openScript}
        onTabClick={() => {}}
        onTabClose={() => {}}
        onTabUpdate={() => {}}
      />,
    );
    expect(hasResponsivePaddingRight(host.firstElementChild, "200px")).toBe(true);
    expect(host.querySelector('button[aria-label="Close home:/demo.js"]')).not.toBeNull();
    const searchToggle = must(host.querySelector<HTMLButtonElement>("button"), "Search toggle button");
    act(() => {
      searchToggle.click();
    });
    expect(host.querySelector('input[placeholder="Filter tabs..."]')).not.toBeNull();
    expect(host.querySelector('button[aria-label="Close script search"]')).not.toBeNull();
  });

  test("U18B-3: Documentation HistoryProvider (immutable pop, duplicate push skip, ref scrollY), DocumentationPopUp ([path] scrollTo, Back/Close) & DocumentationRoot disabled tooltips", () => {
    // 1. HistoryProvider: immutable pop + skips consecutive duplicate push + records scrollY
    let capturedHistory!: ReturnType<typeof useHistory>;
    function HistoryProbe(): React.ReactElement {
      capturedHistory = useHistory();
      return (
        <div>
          <span data-testid="page">{capturedHistory.page}</span>
          <span data-testid="depth">{capturedHistory.pages.length}</span>
        </div>
      );
    }
    render(
      <HistoryProvider>
        <HistoryProbe />
      </HistoryProvider>,
    );
    expect(capturedHistory.page).toBe(defaultPage);
    expect(capturedHistory.pages).toHaveLength(0);

    const pageA = asFilePath("help/faq.md");
    const pageB = asFilePath("help/getting_started.md");
    act(() => {
      capturedHistory.push(pageA);
    });
    expect(capturedHistory.page).toBe(pageA);
    expect(capturedHistory.pages).toEqual([defaultPage]);

    // Pushing same page consecutively is a no-op (no duplicate entry!)
    act(() => {
      capturedHistory.push(pageA);
    });
    expect(capturedHistory.pages).toEqual([defaultPage]);

    const pagesBeforePushB = capturedHistory.pages;
    act(() => {
      capturedHistory.push(pageB);
    });
    expect(capturedHistory.page).toBe(pageB);
    expect(capturedHistory.pages).toEqual([defaultPage, pageA]);
    // Immutability: previous snapshot array was not mutated
    expect(pagesBeforePushB).toEqual([defaultPage]);

    const pagesBeforePop = capturedHistory.pages;
    act(() => {
      capturedHistory.pop();
    });
    expect(capturedHistory.page).toBe(pageA);
    expect(capturedHistory.pages).toEqual([defaultPage]);
    // Immutable pop: pagesBeforePop was NOT mutated by .pop()!
    expect(pagesBeforePop).toEqual([defaultPage, pageA]);

    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });

    // 2. DocumentationPopUp: [path] scrollTo effect (not fired on unrelated re-render) + Back/Close buttons
    const scrollToSpy = jest.spyOn(Element.prototype, "scrollTo").mockImplementation(() => {});
    render(<DocumentationPopUp hidden={false} />);
    act(() => {
      DocumentationPopUpEvents.emit("help/faq.md");
    });
    expect(findButtonByText(document.body, "Close")).toBeDefined();
    expect(findButtonByText(document.body, "Back")).toBeUndefined();
    expect(document.body.querySelector('[data-testid="mock-md-path"]')?.textContent).toBe("help/faq.md");

    // Internal navigation pushes to historyStack, reveals Back button, and scrolls to top for new path
    scrollToSpy.mockClear();
    const goGettingStartedBtn = must(
      findButtonByText(document.body, "Go to Getting Started"),
      "Mock MD internal navigation link",
    );
    act(() => {
      goGettingStartedBtn.click();
    });
    expect(document.body.querySelector('[data-testid="mock-md-path"]')?.textContent).toBe("help/getting_started.md");
    expect(scrollToSpy).toHaveBeenCalledTimes(1);
    expect(scrollToSpy).toHaveBeenCalledWith({ top: 0, behavior: "instant" });

    // Parent re-render with unchanged path MUST NOT snap scroll back to top!
    render(<DocumentationPopUp hidden={false} />);
    expect(scrollToSpy).toHaveBeenCalledTimes(1);

    const popupBackBtn = must(findButtonByText(document.body, "Back"), "DocumentationPopUp Back button");
    act(() => {
      popupBackBtn.click();
    });
    expect(document.body.querySelector('[data-testid="mock-md-path"]')?.textContent).toBe("help/faq.md");
    expect(scrollToSpy).toHaveBeenCalledTimes(2);
    expect(findButtonByText(document.body, "Back")).toBeUndefined();

    // Navigate again, Close, then re-open -> historyStack must be reset (no stale Back button)
    act(() => {
      must(findButtonByText(document.body, "Go to Getting Started"), "Mock MD link before close").click();
    });
    expect(findButtonByText(document.body, "Back")).toBeDefined();
    const closePopupBtn = must(findButtonByText(document.body, "Close"), "DocumentationPopUp Close button");
    act(() => {
      closePopupBtn.click();
    });
    act(() => {
      DocumentationPopUpEvents.emit("help/faq.md");
    });
    expect(findButtonByText(document.body, "Back")).toBeUndefined();

    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });

    // 3. DocumentationRoot wraps disabled Back & Home in <span> inside explanatory <Tooltip>
    jest.useFakeTimers();
    render(
      <HistoryProvider>
        <DocumentationRoot />
      </HistoryProvider>,
    );
    const backBtn = must(findButtonByText(host, "Back"), "DocumentationRoot Back button");
    const homeBtn = must(findButtonByText(host, "Home"), "DocumentationRoot Home button");
    expect(backBtn.disabled).toBe(true);
    expect(homeBtn.disabled).toBe(true);
    expect(backBtn.parentElement?.tagName).toBe("SPAN");
    expect(homeBtn.parentElement?.tagName).toBe("SPAN");
    const backTip = triggerHoverTooltip(must(backBtn.parentElement, "Back tooltip span"));
    expect(backTip).toContain("Already at the start of history");
    jest.useRealTimers();
  });

  test("U18B-4: CopyableText (clipboard + fallback, 1500ms timer cleanup, keyboard), RecentErrorsPage (filter, Server col, keyboard row, invalid Date) & ActiveScripts a11y + RecentScriptAccordion BigInt/NaN safety", async () => {
    // 1. CopyableText: clipboard + timer cleanup + keyboard Enter + execCommand fallback
    jest.useFakeTimers();
    const writeTextMock = jest.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: writeTextMock },
    });

    render(<CopyableText value="copy-me-123" />);
    const copyEl = must(host.querySelector<HTMLElement>('[role="button"]'), "CopyableText element");
    expect(copyEl.getAttribute("tabindex")).toBe("0");
    await act(async () => {
      copyEl.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      await Promise.resolve();
    });
    expect(writeTextMock).toHaveBeenCalledWith("copy-me-123");
    expect(document.body.textContent).toContain("Copied!");

    act(() => {
      jest.advanceTimersByTime(1600);
    });
    expect(document.body.textContent).not.toContain("Copied!");

    // Fallback to execCommand when navigator.clipboard is unavailable
    Reflect.deleteProperty(navigator, "clipboard");
    const execCmdMock = jest.fn().mockReturnValue(true);
    Object.defineProperty(document, "execCommand", { configurable: true, writable: true, value: execCmdMock });
    act(() => {
      copyEl.click();
    });
    expect(execCmdMock).toHaveBeenCalledWith("copy");

    // Unmount while timer is pending cleans up timer cleanly
    const clearTimeoutSpy = jest.spyOn(global, "clearTimeout");
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    expect(clearTimeoutSpy).toHaveBeenCalled();
    jest.useRealTimers();

    // 2. RecentErrorsPage: stable key, Server column, filter + Clear + empty match, invalid Date guard, keyboard row
    const err1: ErrorRecord = {
      id: 101,
      server: "n00dles",
      errorType: "RUNTIME",
      message: "Division by zero",
      scriptName: "worker.js",
      pid: 1,
      occurrences: 2,
      time: new Date(Number.NaN),
      unread: true,
      force: false,
    };
    const err2: ErrorRecord = {
      id: 102,
      server: "foodnstuff",
      errorType: "SYNTAX",
      message: "Unexpected token",
      scriptName: "broken.js",
      pid: 2,
      occurrences: 1,
      time: new Date(1_700_000_000_000),
      unread: true,
      force: false,
    };
    ErrorState.Errors.push(err1, err2);
    const errEmitSpy = jest.spyOn(ErrorState.ErrorUpdate, "emit");

    render(<RecentErrorsPage />);
    expect(host.textContent).toContain("Server");
    expect(host.textContent).toContain("n00dles");
    expect(host.textContent).toContain("Unknown");
    expect(host.textContent).not.toContain("Invalid Date");

    // Keyboard Enter on first row opens error modal
    const firstRow = must(host.querySelector<HTMLTableRowElement>("tbody tr"), "First error row");
    expect(firstRow.getAttribute("tabindex")).toBe("0");
    act(() => {
      firstRow.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    expect(errEmitSpy).toHaveBeenCalledWith(expect.objectContaining({ id: 101, force: true }));

    // Filtering by server isolates row; non-matching filter shows empty state; Clear restores rows
    const filterInput = must(
      host.querySelector<HTMLInputElement>('input[placeholder="Filter by message, script, server, or type..."]'),
      "RecentErrorsPage filter input",
    );
    act(() => {
      setInputValue(filterInput, "foodnstuff");
    });
    expect(host.querySelectorAll("tbody tr")).toHaveLength(1);
    expect(host.textContent).toContain("broken.js");
    expect(host.textContent).not.toContain("worker.js");

    act(() => {
      setInputValue(filterInput, "no-match-xyz");
    });
    expect(host.textContent).toContain('No errors match "no-match-xyz".');
    const clearFilterBtn = must(findButtonByText(host, "Clear"), "RecentErrorsPage Clear button");
    act(() => {
      clearFilterBtn.click();
    });
    expect(host.querySelectorAll("tbody tr")).toHaveLength(2);

    // 3. ActiveScriptsPage, ServerAccordion, ServerAccordionContent & RecentScriptAccordion a11y + BigInt/NaN safety
    const home = Player.getHomeComputer();
    home.maxRam = 64;
    const path = must(resolveScriptFilePath("a11y-test.js"), "a11y-test.js path");
    home.writeToContentFile(path, "export async function main(ns) { await ns.sleep(60000); }");
    const scriptObj = must(home.scripts.get(path), "a11y-test script");
    const rs = new RunningScript(scriptObj, 2, ["arg1"]);
    const pid = generateNextPid();
    rs.pid = pid;
    const ws = new WorkerScript(rs, pid, NetscriptFunctions);
    workerScripts.set(pid, ws);
    home.runScript(rs);

    render(<ActiveScriptsPage />);
    for (const label of ["First page", "Previous page", "Next page", "Last page"]) {
      const btn = host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
      expect(btn).not.toBeNull();
      expect(btn?.parentElement?.tagName).toBe("SPAN");
    }

    render(
      <ServerAccordion
        server={home}
        ramUsed={2}
        maxRam={64}
        scriptCount={1}
        filter=""
        scriptsPerPage={10}
        startOpen={false}
      />,
    );
    const accHeader = must(host.querySelector<HTMLElement>("[aria-expanded]"), "ServerAccordion header");
    expect(accHeader.getAttribute("aria-expanded")).toBe("false");
    act(() => {
      accHeader.click();
    });
    expect(accHeader.getAttribute("aria-expanded")).toBe("true");
    // Expanded ServerAccordionContent pagination buttons also have aria-labels
    for (const label of ["First page", "Previous page", "Next page", "Last page"]) {
      expect(host.querySelector(`button[aria-label="${label}"]`)).not.toBeNull();
    }

    // RecentScriptAccordion handles BigInt args, NaN stats & Invalid Date timeOfDeath cleanly
    const recentRs = new RunningScript(scriptObj, 2, []);
    (recentRs.args as unknown[]).push(BigInt("9007199254740993"));
    recentRs.onlineRunningTime = Number.NaN;
    recentRs.offlineRunningTime = Number.POSITIVE_INFINITY;
    recentRs.onlineMoneyMade = Number.NaN;
    recentRs.onlineExpGained = Number.NaN;

    expect(() =>
      render(
        <RecentScriptAccordion
          recentScript={{
            runningScript: recentRs,
            timeOfDeath: new Date(Number.NaN),
          }}
        />,
      ),
    ).not.toThrow();
    const recentHeader = must(host.querySelector<HTMLElement>("[aria-expanded]"), "RecentScriptAccordion header");
    expect(recentHeader.getAttribute("aria-expanded")).toBe("false");
    expect(host.textContent).toContain("9007199254740993");
    expect(host.textContent).not.toContain("NaN");

    act(() => {
      recentHeader.click();
    });
    expect(recentHeader.getAttribute("aria-expanded")).toBe("true");
    expect(host.textContent).not.toContain("NaN");
  });

  test("U18B-5a: OptionsModal preserves untouched saved HiDPI fontSize/tabSize on blur and commits edited values on Enter", () => {
    const onOptionChange = jest.fn<(opt: keyof EditorOptions, val: EditorOptions[keyof EditorOptions]) => void>();
    const savedOptions: EditorOptions = {
      theme: "monokai",
      insertSpaces: true,
      tabSize: 24,
      detectIndentation: false,
      wordWrap: "off",
      fontFamily: "JetBrainsMono",
      fontSize: 60,
      fontLigatures: false,
      cursorStyle: "line",
      cursorBlinking: "blink",
      beautifyOnSave: false,
      stickyScroll: { enabled: false },
      minimap: { enabled: false },
      autoSaveOnFocusChange: false,
    };

    render(
      <OptionsModal
        open={true}
        options={savedOptions}
        onClose={() => {}}
        onOptionChange={onOptionChange}
        onThemeChange={() => {}}
      />,
    );

    const numberInputs = Array.from(document.body.querySelectorAll<HTMLInputElement>('input[type="number"]'));
    expect(numberInputs).toHaveLength(2);
    const [tabInput, fontInput] = numberInputs;

    // Focus + blur untouched saved values (24 / 60) MUST NOT clamp or invoke onOptionChange
    act(() => {
      Simulate.focus(tabInput);
      Simulate.blur(tabInput);
      Simulate.focus(fontInput);
      Simulate.blur(fontInput);
    });
    expect(onOptionChange).not.toHaveBeenCalled();
    expect(tabInput.value).toBe("24");
    expect(fontInput.value).toBe("60");

    // Editing fontSize to "99" (out-of-range, no live change) and pressing Enter MUST commit clamped 48
    act(() => {
      setInputValue(fontInput, "99");
    });
    expect(onOptionChange).not.toHaveBeenCalled();
    act(() => {
      Simulate.keyDown(fontInput, { key: "Enter" });
    });
    expect(onOptionChange).toHaveBeenCalledWith("fontSize", 48);
    expect(fontInput.value).toBe("48");

    // Editing fontSize to "18" and pressing Enter works cleanly without error
    onOptionChange.mockClear();
    act(() => {
      setInputValue(fontInput, "18");
    });
    act(() => {
      Simulate.keyDown(fontInput, { key: "Enter" });
    });
    expect(onOptionChange).toHaveBeenCalledWith("fontSize", 18);

    // Editing tabSize to "99" and pressing Enter MUST commit clamped 16
    onOptionChange.mockClear();
    act(() => {
      setInputValue(tabInput, "99");
    });
    expect(onOptionChange).not.toHaveBeenCalled();
    act(() => {
      Simulate.keyDown(tabInput, { key: "Enter" });
    });
    expect(onOptionChange).toHaveBeenCalledWith("tabSize", 16);
    expect(tabInput.value).toBe("16");
  });

  test("U18B-5b: ThemeEditorModal resets unspecified keys on partial JSON, shows unapplied draft notice/warning, and renders sibling non-nested ColorEditor Tooltips", () => {
    jest.useFakeTimers();
    const customStart = structuredClone(defaultMonacoTheme);
    customStart.common.bg = "123456";
    Settings.EditorTheme = customStart;

    render(<ScriptThemeEditorModal open={true} onChange={() => {}} onClose={() => {}} />);

    // 1. ColorEditor Reset IconButton is a SIBLING of TextField Tooltip (NOT nested inside TextField/Tooltip!)
    const resetBgBtn = must(
      document.body.querySelector<HTMLButtonElement>('button[aria-label="Reset common.bg to default"]'),
      "Reset common.bg button",
    );
    expect(resetBgBtn.closest(".MuiFormControl-root")).toBeNull();
    expect(resetBgBtn.closest('[aria-label="Background color"]')).toBeNull();

    // Hovering Reset button shows ONLY its own tooltip (1 tooltip, not 2 overlapping tooltips)
    act(() => {
      resetBgBtn.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      jest.advanceTimersByTime(1000);
    });
    const visibleTooltips = Array.from(document.body.querySelectorAll('[role="tooltip"]'));
    expect(visibleTooltips).toHaveLength(1);
    expect(visibleTooltips[0]?.textContent).toContain("Reset common.bg to default");

    // 2. Typing partial JSON shows unapplied draft notice & warning Apply JSON button before Apply
    const jsonTextarea = must(
      document.body.querySelector<HTMLTextAreaElement>("textarea"),
      "Editor theme JSON textarea",
    );
    const applyJsonBtn = must(findButtonByText(document.body, "Apply JSON"), "Apply JSON button");
    expect(document.body.textContent).not.toContain("Unapplied JSON changes");

    act(() => {
      setTextareaValue(jsonTextarea, JSON.stringify({ syntax: { string: "abcdef" } }));
    });
    expect(document.body.textContent).toContain("Unapplied JSON changes");
    expect(applyJsonBtn.className).toMatch(/Warning/);

    // 3. Applying partial JSON resets unspecified keys to defaultMonacoTheme (NO stale "123456" bleed!) and clears notice
    act(() => {
      applyJsonBtn.click();
    });
    expect(Settings.EditorTheme.syntax.string).toBe("abcdef");
    expect(Settings.EditorTheme.common.bg).toBe(defaultMonacoTheme.common.bg);
    expect(document.body.textContent).not.toContain("Unapplied JSON changes");
  });

  test("U18B-5c: Tabs onDragEnd guards out-of-range filtered source/destination indices without throwing or corrupting order", () => {
    mockCapturedOnDragEnd = null;
    const pathA = must(resolveScriptFilePath("alpha.js"), "alpha.js path");
    const pathB = must(resolveScriptFilePath("beta.js"), "beta.js path");
    Player.getHomeComputer().writeToContentFile(pathA, "export async function main() {}");
    Player.getHomeComputer().writeToContentFile(pathB, "export async function main() {}");
    const scriptA = new OpenScript(
      pathA,
      "export async function main() {}",
      SpecialServers.Home,
      { lineNumber: 1, column: 1 } as Position,
      {} as editor.ITextModel,
      false,
    );
    const scriptB = new OpenScript(
      pathB,
      "export async function main() {}",
      SpecialServers.Home,
      { lineNumber: 1, column: 1 } as Position,
      {} as editor.ITextModel,
      false,
    );
    const scripts = [scriptA, scriptB];

    render(
      <Tabs
        scripts={scripts}
        currentScript={scriptA}
        onTabClick={() => {}}
        onTabClose={() => {}}
        onTabUpdate={() => {}}
      />,
    );

    // Filter down to 1 visible tab ("alpha") so index 1 is out of bounds for filteredScripts
    const searchToggle = must(host.querySelector<HTMLButtonElement>("button"), "Search toggle button");
    act(() => {
      searchToggle.click();
    });
    const filterInput = must(
      host.querySelector<HTMLInputElement>('input[placeholder="Filter tabs..."]'),
      "Filter tabs input",
    );
    act(() => {
      setInputValue(filterInput, "alpha");
    });

    const onDragEnd = must(mockCapturedOnDragEnd, "captured DragDropContext onDragEnd");
    const outOfRangeDest: DropResult = {
      draggableId: "home:/alpha.js",
      type: "DEFAULT",
      source: { droppableId: "tabs", index: 0 },
      destination: { droppableId: "tabs", index: 1 },
      reason: "DROP",
      mode: "FLUID",
      combine: null,
    };
    const outOfRangeSource: DropResult = {
      ...outOfRangeDest,
      source: { droppableId: "tabs", index: 5 },
      destination: { droppableId: "tabs", index: 0 },
    };

    expect(() => {
      act(() => {
        onDragEnd(outOfRangeDest);
        onDragEnd(outOfRangeSource);
      });
    }).not.toThrow();
    expect(scripts.map((s) => s.path)).toEqual([pathA, pathB]);

    // Clearing filter and performing a valid drag still reorders cleanly
    act(() => {
      setInputValue(filterInput, "");
    });
    const latestOnDragEnd = must(mockCapturedOnDragEnd, "captured onDragEnd after clear");
    act(() => {
      latestOnDragEnd({
        draggableId: "home:/alpha.js",
        type: "DEFAULT",
        source: { droppableId: "tabs", index: 0 },
        destination: { droppableId: "tabs", index: 1 },
        reason: "DROP",
        mode: "FLUID",
        combine: null,
      });
    });
    expect(scripts.map((s) => s.path)).toEqual([pathB, pathA]);
  });
});
