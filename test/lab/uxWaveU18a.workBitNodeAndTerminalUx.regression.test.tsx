import React from "react";
import ReactDOM from "react-dom";
import { act, Simulate } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { TTheme } from "../../src/Themes/ui/Theme";
import { Player } from "@player";
import { AugmentationName, CityName, CrimeType } from "@enums";
import { WorkInProgressRoot } from "../../src/ui/WorkInProgressRoot";
import { CrimeWork } from "../../src/Work/CrimeWork";
import { GraftingWork } from "../../src/Work/GraftingWork";
import { BitNodeAdvancedOptions } from "../../src/BitNode/ui/BitNodeAdvancedOptions";
import { BitNodeMultiplierDescription } from "../../src/BitNode/ui/BitnodeMultipliersDescription";
import { BitverseRoot } from "../../src/BitNode/ui/BitverseRoot";
import { PortalModal } from "../../src/BitNode/ui/PortalModal";
import { BitFlumeEvent, BitFlumeModal } from "../../src/BitNode/ui/BitFlumeModal";
import { CinematicLine } from "../../src/ui/React/CinematicLine";
import { CinematicText } from "../../src/ui/React/CinematicText";
import { TerminalRoot } from "../../src/Terminal/ui/TerminalRoot";
import { TerminalInput } from "../../src/Terminal/ui/TerminalInput";
import { TerminalActionTimer } from "../../src/Terminal/ui/TerminalActionTimer";
import { ConnectLink } from "../../src/Terminal/ui/ConnectLink";
import { Terminal } from "../../src/Terminal";
import * as TabCompletion from "../../src/Terminal/getTabCompletionPossibilities";
import { JSONMap } from "../../src/Types/Jsonable";
import { Settings } from "../../src/Settings/Settings";
import { Page, Router } from "../../src/ui/Router";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import type { BitNodeBooleanOptions } from "@nsdefs";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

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

describe("Wave U18-A — WorkInProgress Safety, BitVerse/BitNode UI & Cinematics, and Terminal UX Polish", () => {
  let host: HTMLDivElement;
  let origDisableAscii: boolean;
  let origEnableBashHotkeys: boolean;
  let origBnlvl0: string;
  let savedTerminalOutput: typeof Terminal.outputHistory;
  let savedTerminalCmdHistory: string[];
  let savedTerminalCmdHistoryIndex: number;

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
    setupBasicTestingEnvironment();
    origDisableAscii = Settings.DisableASCIIArt;
    origEnableBashHotkeys = Settings.EnableBashHotkeys;
    origBnlvl0 = Settings.theme.bnlvl0;
    savedTerminalOutput = Terminal.outputHistory.slice();
    savedTerminalCmdHistory = Terminal.commandHistory.slice();
    savedTerminalCmdHistoryIndex = Terminal.commandHistoryIndex;

    Settings.DisableASCIIArt = false;
    Settings.EnableBashHotkeys = false;
    Player.sourceFiles.clear();
    Player.bitNodeOptions.sourceFileOverrides.clear();
    Player.bitNodeN = 1;
    Player.city = CityName.Sector12;
    Player.money = 1e9;
    Player.skills.intelligence = 0;
    Player.currentWork = null;
    Player.terminalCommandHistory = [];
    Player.currentServer = SpecialServers.Home;
    Terminal.action = null;
    Terminal.contractOpen = false;
    Terminal.nsPromptApiOpen = false;
    Terminal.commandHistory = [];
    Terminal.commandHistoryIndex = 0;

    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();

    Settings.DisableASCIIArt = origDisableAscii;
    Settings.EnableBashHotkeys = origEnableBashHotkeys;
    Settings.theme.bnlvl0 = origBnlvl0;
    Player.currentWork = null;
    Player.skills.intelligence = 0;
    Player.terminalCommandHistory = [];
    Player.currentServer = SpecialServers.Home;
    Terminal.action = null;
    Terminal.contractOpen = false;
    Terminal.nsPromptApiOpen = false;
    Terminal.outputHistory = savedTerminalOutput.slice();
    Terminal.commandHistory = savedTerminalCmdHistory.slice();
    Terminal.commandHistoryIndex = savedTerminalCmdHistoryIndex;

    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  function render(node: React.ReactElement): void {
    act(() => {
      ReactDOM.render(withTheme(node), host);
    });
  }

  test("U18A-1: WorkInProgressRoot moves null redirect to useEffect with cleanup, requires confirmation ONLY for GraftingWork cancel, clamps/guards NaN progress & adds Overview clearance + colSpan", () => {
    const toPageSpy = jest.spyOn(Router, "toPage").mockImplementation(() => {});

    // 1. Null currentWork redirect runs in useEffect and cleans up on unmount
    jest.useFakeTimers();
    Player.currentWork = null;
    render(<WorkInProgressRoot />);
    expect(toPageSpy).not.toHaveBeenCalled();
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    act(() => {
      jest.advanceTimersByTime(100);
    });
    expect(toPageSpy).not.toHaveBeenCalled();

    // When staying mounted, null currentWork redirects to Terminal after 0ms timer
    render(<WorkInProgressRoot />);
    act(() => {
      jest.advanceTimersByTime(10);
    });
    expect(toPageSpy).toHaveBeenCalledWith(Page.Terminal);
    jest.useRealTimers();
    toPageSpy.mockClear();

    // 2. GraftingWork cancellation requires ConfirmationModal with aug name, % progress & warning
    Player.city = CityName.NewTokyo;
    Player.money = 1e15;
    const graftWork = new GraftingWork({
      augmentation: AugmentationName.BitWire,
      singularity: false,
    });
    graftWork.unitCompleted = graftWork.unitNeeded() * 0.4;
    Player.currentWork = graftWork;

    const finishSpy = jest.spyOn(Player, "finishWork");
    render(<WorkInProgressRoot />);
    expect(hasResponsivePaddingRight(host.firstElementChild, "200px")).toBe(true);

    const stopGraftBtn = must(findButtonByText(host, "Stop grafting"), "Stop grafting button");
    act(() => {
      stopGraftBtn.click();
    });
    // Must NOT immediately cancel GraftingWork!
    expect(finishSpy).not.toHaveBeenCalled();
    expect(Player.currentWork).toBe(graftWork);
    expect(document.body.textContent).toContain(AugmentationName.BitWire);
    expect(document.body.textContent).toContain("40.00%");
    expect(document.body.textContent).toContain(
      "Progress will not be saved and the grafting cost will not be refunded.",
    );

    // Cancel closes modal and preserves GraftingWork
    const modalCancelBtn = must(findButtonByText(document.body, "Cancel"), "Graft cancel modal Cancel button");
    act(() => {
      modalCancelBtn.click();
    });
    expect(finishSpy).not.toHaveBeenCalled();
    expect(Player.currentWork).toBe(graftWork);

    // Re-open & Confirm cancels GraftingWork and routes to Terminal
    act(() => {
      stopGraftBtn.click();
    });
    const modalConfirmBtn = must(findButtonByText(document.body, "Confirm"), "Graft cancel modal Confirm button");
    act(() => {
      modalConfirmBtn.click();
    });
    expect(finishSpy).toHaveBeenCalledWith(true);
    expect(Player.currentWork).toBeNull();
    expect(toPageSpy).toHaveBeenCalledWith(Page.Terminal);

    // 3. CrimeWork keeps single-click cancel, sets colSpan=2 on header td, and clamps >100% progress cleanly
    toPageSpy.mockClear();
    finishSpy.mockClear();
    const crimeWork = new CrimeWork({ crimeType: CrimeType.shoplift, singularity: false });
    crimeWork.unitCompleted = crimeWork.getCrime().time * 5; // >100% progress edge case
    Player.currentWork = crimeWork;

    const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    render(<WorkInProgressRoot />);
    const headerTd = host.querySelector("tbody tr td[colspan='2']");
    expect(headerTd).not.toBeNull();
    expect(host.textContent).toContain("100.00% done");
    expect(host.textContent).not.toContain("NaN");
    const progressRangeWarnings = consoleErrorSpy.mock.calls.filter((args) =>
      args.some((a) => typeof a === "string" && a.includes("value")),
    );
    expect(progressRangeWarnings).toHaveLength(0);

    const stopCrimeBtn = must(findButtonByText(host, "Stop committing crime"), "Stop crime button");
    act(() => {
      stopCrimeBtn.click();
    });
    expect(finishSpy).toHaveBeenCalledWith(true);
    expect(Player.currentWork).toBeNull();
  });

  test("U18A-2: BitNodeAdvancedOptions (controlled IntelligenceOverride, click-guard, /\\d+/, spoiler hide), BitnodeMultipliersDescription (valid HTML, hideMults) & CinematicText Skip + timer cleanup", () => {
    const defaultBoolOpts: BitNodeBooleanOptions = {
      restrictHomePCUpgrade: false,
      disableGang: false,
      disableCorporation: false,
      disableBladeburner: false,
      disable4SData: false,
      disableHacknetServer: false,
      disableSleeveExpAndAugmentation: false,
    };

    // 1. BitNodeAdvancedOptions hides IntelligenceOverride when intelligence === 0
    Player.skills.intelligence = 0;
    const ControlledAdvOptions = (): React.ReactElement => {
      const [intOverride, setIntOverride] = React.useState<number | undefined>(undefined);
      const [sfOverrides, setSfOverrides] = React.useState<JSONMap<number, number>>(new JSONMap());
      const [boolOpts, setBoolOpts] = React.useState<BitNodeBooleanOptions>(defaultBoolOpts);
      const currentSfs = React.useMemo(() => new Map<number, number>([[1, 2]]), []);
      return (
        <BitNodeAdvancedOptions
          targetBitNode={2}
          currentSourceFiles={currentSfs}
          sourceFileOverrides={sfOverrides}
          intelligenceOverride={intOverride}
          bitNodeBooleanOptions={boolOpts}
          callbacks={{
            setSfOverrides,
            setSfActiveLevel: (sf, lvl) => {
              setSfOverrides((old) => {
                const next = new JSONMap(old);
                next.set(sf, lvl);
                return next;
              });
            },
            setIntelligenceOverride: setIntOverride,
            setBooleanOption: (key, val) => setBoolOpts((old) => ({ ...old, [key]: val })),
          }}
        />
      );
    };

    render(<ControlledAdvOptions />);
    const advToggle = must(host.querySelector<HTMLElement>("[aria-expanded]"), "Advanced options accordion");
    expect(advToggle.getAttribute("aria-expanded")).toBe("false");
    act(() => {
      advToggle.click();
    });
    expect(advToggle.getAttribute("aria-expanded")).toBe("true");
    expect(host.textContent).not.toContain("Override Intelligence:");

    // With intelligence > 0: switch is controlled, TextField click does NOT toggle switch, strictly digits accepted
    Player.skills.intelligence = 120;
    render(<ControlledAdvOptions />);
    expect(host.textContent).toContain("Override Intelligence:");

    const intLabel = must(
      Array.from(host.querySelectorAll("label")).find((lbl) => lbl.textContent?.includes("Override Intelligence:")),
      "Override Intelligence label",
    );
    const intCheckbox = must(intLabel.querySelector<HTMLInputElement>('input[type="checkbox"]'), "Int override switch");
    const intTextField = must(intLabel.querySelector<HTMLInputElement>('input[type="text"]'), "Int override input");

    expect(intCheckbox.checked).toBe(false);
    expect(intTextField.disabled).toBe(true);

    // Enable override
    act(() => {
      intCheckbox.click();
    });
    expect(intCheckbox.checked).toBe(true);
    expect(intTextField.disabled).toBe(false);
    expect(intTextField.value).toBe("120");

    // Clicking inside TextField MUST NOT toggle the Switch off!
    act(() => {
      intTextField.click();
    });
    expect(intCheckbox.checked).toBe(true);

    // Non-digit input "12abc" must be ignored; valid digits "50" accepted
    act(() => {
      setInputValue(intTextField, "12abc");
    });
    expect(intTextField.value).toBe("120");
    act(() => {
      setInputValue(intTextField, "50");
    });
    expect(intTextField.value).toBe("50");

    // 2. BitnodeMultipliersDescription: valid HTML (no <span> wrapping <h6> or <table>), aria-expanded, preserves hideMultsIfCannotAccessFeature
    Player.bitNodeN = 1;
    Player.sourceFiles.clear();
    render(<BitNodeMultiplierDescription n={2} level={1} hideMultsIfCannotAccessFeature={true} />);
    const multToggle = must(host.querySelector<HTMLElement>("[aria-expanded]"), "Bitnode Multipliers accordion");
    expect(multToggle.getAttribute("aria-expanded")).toBe("false");
    act(() => {
      multToggle.click();
    });
    expect(multToggle.getAttribute("aria-expanded")).toBe("true");
    expect(host.querySelector("span h6")).toBeNull();
    expect(host.querySelector("span table")).toBeNull();
    // Gang/Corporation/Bladeburner/Stanek hidden when hideMultsIfCannotAccessFeature=true on BN1 with no SFs
    expect(host.textContent).not.toContain("Gang Softcap");
    expect(host.textContent).not.toContain("Corporation Softcap");

    // 3. CinematicLine clears timeout cleanly on unmount
    jest.useFakeTimers();
    const clearTimeoutSpy = jest.spyOn(global, "clearTimeout");
    const lineDoneSpy = jest.fn();
    render(<CinematicLine text="Hello BitVerse" onDone={lineDoneSpy} />);
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    expect(clearTimeoutSpy).toHaveBeenCalled();
    act(() => {
      jest.advanceTimersByTime(500);
    });
    expect(lineDoneSpy).not.toHaveBeenCalled();

    // 4. CinematicText Skip button reveals all lines and fires onDone strictly once
    const textDoneSpy = jest.fn();
    render(<CinematicText lines={["Line A", "Line B", "Line C"]} auto={true} onDone={textDoneSpy} />);
    const skipBtn = must(findButtonByText(host, "Skip"), "CinematicText Skip button");
    act(() => {
      skipBtn.click();
    });
    expect(host.textContent).toContain("Line A");
    expect(host.textContent).toContain("Line B");
    expect(host.textContent).toContain("Line C");
    expect(findButtonByText(host, "Skip")).toBeUndefined();
    expect(textDoneSpy).toHaveBeenCalledTimes(1);
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(textDoneSpy).toHaveBeenCalledTimes(1);
    jest.useRealTimers();
  });

  test("U18A-3: BitverseRoot (Overview clearance, legend, guide link, Browse All BitNodes directory, lazy PortalModal, valid HTML, live theme colors), PortalModal & BitFlumeModal Cancel", () => {
    Player.bitNodeN = 1;
    Settings.DisableASCIIArt = false;

    render(<BitverseRoot flume={false} quick={true} />);
    expect(hasResponsivePaddingRight(host.firstElementChild, "200px")).toBe(true);
    expect(host.textContent).toContain("Portal Levels:");
    expect(host.textContent).toContain("Lvl 0");
    expect(host.textContent).toContain("Lvl 3");
    expect(host.textContent).toContain("BitNode Recommendation Guide");

    // Zero closed PortalModals mounted up front!
    expect(document.body.querySelectorAll(".MuiModal-root")).toHaveLength(0);

    // Browse All BitNodes toggle (no variant="contained") reveals all 15 BitNodes and opens PortalModal on click
    const browseBtn = must(findButtonByText(host, "Browse All BitNodes"), "Browse All BitNodes button");
    expect(browseBtn.getAttribute("aria-pressed")).toBe("false");
    expect(browseBtn.classList.contains("MuiButton-contained")).toBe(false);
    act(() => {
      browseBtn.click();
    });
    expect(browseBtn.getAttribute("aria-pressed")).toBe("true");
    expect(browseBtn.classList.contains("MuiButton-contained")).toBe(false);
    expect(host.textContent).toContain("BitNode-1:");
    expect(host.textContent).toContain("BitNode-15:");

    // Live theme color update (not frozen in module-load useStyles!)
    Settings.theme.bnlvl0 = "#ff00aa";
    render(<BitverseRoot flume={false} quick={true} />);
    expect(getEmotionCssText()).toContain("#ff00aa");

    // DisableASCIIArt mode renders zero <p> inside <button>
    Settings.DisableASCIIArt = true;
    render(<BitverseRoot flume={false} quick={true} />);
    expect(host.querySelector("button p")).toBeNull();
    Settings.DisableASCIIArt = false;

    // PortalModal: no autoFocus on Enter button, preserves aria-label="enter-bitnode-2", includes Cancel button
    const onPortalClose = jest.fn();
    render(<PortalModal open={true} onClose={onPortalClose} n={2} level={0} destroyedBitNode={1} flume={false} />);
    const enterBtn = must(
      document.body.querySelector<HTMLButtonElement>('button[aria-label="enter-bitnode-2"]'),
      "Enter BN2 button",
    );
    expect(document.activeElement).not.toBe(enterBtn);
    const portalCancelBtn = must(findButtonByText(document.body, "Cancel"), "PortalModal Cancel button");
    act(() => {
      portalCancelBtn.click();
    });
    expect(onPortalClose).toHaveBeenCalledTimes(1);

    // BitFlumeModal: highlighted warning + Cancel button alongside Travel to the BitVerse
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    render(<BitFlumeModal />);
    act(() => {
      BitFlumeEvent.emit();
    });
    expect(document.body.textContent).toContain(
      "WARNING: USING THIS PROGRAM WILL CAUSE YOU TO LOSE ALL OF YOUR PROGRESS",
    );
    expect(findButtonByText(document.body, "Travel to the BitVerse")).toBeDefined();
    const flumeCancelBtn = must(findButtonByText(document.body, "Cancel"), "BitFlumeModal Cancel button");
    expect(flumeCancelBtn).toBeDefined();
  });

  test("U18A-4: TerminalRoot (Jump to bottom on boundary transitions), TerminalInput (mount history sync, CapsLock Ctrl+C, modal/Alt focus guard, Bash Ctrl+N, Esc autocomplete), TerminalActionTimer Cancel & ConnectLink keyboard a11y", async () => {
    // 1. TerminalRoot preserves #terminal / #terminal-input and toggles Jump to bottom on scroll boundary
    Terminal.clear();
    Terminal.print("line 1");
    Terminal.print("line 2");
    render(<TerminalRoot />);

    const termList = must(host.querySelector<HTMLUListElement>("#terminal"), "#terminal element");
    expect(host.querySelector("#terminal-input")).not.toBeNull();
    expect(findButtonByText(host, "Jump to bottom")).toBeUndefined();

    // Simulate scrolling up past bottom tolerance
    Object.defineProperty(termList, "scrollHeight", { configurable: true, value: 1200 });
    Object.defineProperty(termList, "clientHeight", { configurable: true, value: 400 });
    Object.defineProperty(termList, "scrollTop", { configurable: true, writable: true, value: 100 });
    act(() => {
      termList.dispatchEvent(new Event("scroll", { bubbles: true }));
    });
    const jumpBtn = must(findButtonByText(host, "Jump to bottom"), "Jump to bottom button");
    act(() => {
      jumpBtn.click();
    });
    expect(termList.scrollTop).toBe(1200);
    expect(findButtonByText(host, "Jump to bottom")).toBeUndefined();

    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });

    // 2. TerminalInput: mount useEffect history sync, ArrowUp + Bash Ctrl+N, CapsLock Ctrl+C, modal/Alt focus guard, Esc clears Popper
    Settings.EnableBashHotkeys = true;
    Player.terminalCommandHistory = ["scan", "analyze"];
    Terminal.commandHistory = [];
    Terminal.commandHistoryIndex = 0;

    render(<TerminalInput hostname="home" cwd="" actionActive={false} />);
    expect(Terminal.commandHistory).toEqual(["scan", "analyze"]);

    const inputEl = must(host.querySelector<HTMLInputElement>("#terminal-input"), "#terminal-input");
    const focusSpy = jest.spyOn(inputEl, "focus");

    // Alt key must NOT steal focus
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "a", altKey: true, bubbles: true }));
    });
    expect(focusSpy).not.toHaveBeenCalled();

    // Open modal/dialog in DOM must NOT allow TerminalInput to steal focus
    const fakeDialog = document.createElement("div");
    fakeDialog.setAttribute("role", "dialog");
    document.body.appendChild(fakeDialog);
    try {
      act(() => {
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "x", bubbles: true }));
      });
      expect(focusSpy).not.toHaveBeenCalled();
    } finally {
      fakeDialog.remove();
    }

    // CapsLock Ctrl+C cancels active Terminal.action
    const cancelActionSpy = jest.fn();
    Terminal.action = {
      cancel: cancelActionSpy,
      finished: Promise.resolve(),
      getProgressText: () => "[|||||     ]",
    };
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "C", ctrlKey: true, bubbles: true }));
    });
    expect(cancelActionSpy).toHaveBeenCalledTimes(1);
    Terminal.action = null;

    // ArrowUp recalls "analyze", second ArrowUp recalls "scan", Bash Ctrl+N advances back to "analyze"
    act(() => {
      inputEl.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    });
    expect(inputEl.value).toBe("analyze");
    act(() => {
      inputEl.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    });
    expect(inputEl.value).toBe("scan");
    act(() => {
      inputEl.dispatchEvent(new KeyboardEvent("keydown", { key: "n", ctrlKey: true, bubbles: true }));
    });
    expect(inputEl.value).toBe("analyze");

    // Tab completion Popper shows count header & Escape dismisses it
    jest.spyOn(TabCompletion, "getTabCompletionPossibilities").mockResolvedValue(["alpha.js", "apple.js"]);
    await act(async () => {
      inputEl.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(document.body.textContent).toContain("Possible autocomplete candidates (2):");
    act(() => {
      inputEl.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(document.body.textContent).not.toContain("Possible autocomplete candidates (2):");

    // 3. TerminalActionTimer shows inline Cancel (Ctrl+C) button calling Terminal.action.cancel()
    const timerCancelSpy = jest.fn();
    Terminal.action = {
      cancel: timerCancelSpy,
      finished: Promise.resolve(),
      getProgressText: () => "[=====     ]",
    };
    render(<TerminalActionTimer />);
    expect(host.textContent).toContain("[=====     ]");
    const cancelTimerBtn = must(findButtonByText(host, "Cancel (Ctrl+C)"), "TerminalActionTimer Cancel button");
    act(() => {
      cancelTimerBtn.click();
    });
    expect(timerCancelSpy).toHaveBeenCalledTimes(1);
    Terminal.action = null;

    // 4. ConnectLink keyboard accessibility (role="button", tabIndex=0, Enter & Space)
    const connectSpy = jest.spyOn(Terminal, "connectToServer").mockImplementation(() => {});
    render(<ConnectLink path={["n00dles"]} text="n00dles" />);
    const linkEl = must(host.querySelector<HTMLElement>('[role="button"]'), "ConnectLink role=button");
    expect(linkEl.getAttribute("tabindex")).toBe("0");
    act(() => {
      linkEl.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    act(() => {
      linkEl.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
    });
    expect(connectSpy).toHaveBeenCalledTimes(2);
  });

  test("U18A-5a: TerminalRoot anchors Jump to bottom on bottom-right (right: 24px, NOT left: 16px) to avoid covering left-aligned text/links", () => {
    Terminal.clear();
    Terminal.print("line 1");
    Terminal.print("line 2");
    render(<TerminalRoot />);

    const termList = must(host.querySelector<HTMLUListElement>("#terminal"), "#terminal element");
    Object.defineProperty(termList, "scrollHeight", { configurable: true, value: 1200 });
    Object.defineProperty(termList, "clientHeight", { configurable: true, value: 400 });
    Object.defineProperty(termList, "scrollTop", { configurable: true, writable: true, value: 100 });
    act(() => {
      termList.dispatchEvent(new Event("scroll", { bubbles: true }));
    });

    const jumpBtn = must(findButtonByText(host, "Jump to bottom"), "Jump to bottom button");
    const cssText = getEmotionCssText();
    const btnClasses = Array.from(jumpBtn.classList).filter((c) => c.startsWith("css-"));
    const btnRules = btnClasses.flatMap((cls) => {
      const escaped = cls.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return cssText.match(new RegExp(`\\.${escaped}[^{]*\\{[^}]*\\}`, "g")) ?? [];
    });
    const joined = btnRules.join("\n");
    expect(joined).toMatch(/right:\s*24px/);
    expect(joined).not.toMatch(/left:\s*16px/);
  });

  test("U18A-5b: BitNodeAdvancedOptions allows empty draft while editing IntelligenceOverride & SF-12 and supports intelligenceOverride = 0", () => {
    const defaultBoolOpts: BitNodeBooleanOptions = {
      restrictHomePCUpgrade: false,
      disableGang: false,
      disableCorporation: false,
      disableBladeburner: false,
      disable4SData: false,
      disableHacknetServer: false,
      disableSleeveExpAndAugmentation: false,
    };

    Player.skills.intelligence = 200;
    let latestIntOverride: number | undefined = 200;
    let latestSf12Level = 50;

    const ControlledOpts = (): React.ReactElement => {
      const [intOverride, setIntOverride] = React.useState<number | undefined>(200);
      const [sfOverrides, setSfOverrides] = React.useState<JSONMap<number, number>>(new JSONMap([[12, 50]]));
      const [boolOpts, setBoolOpts] = React.useState<BitNodeBooleanOptions>(defaultBoolOpts);
      const currentSfs = React.useMemo(() => new Map<number, number>([[12, 100]]), []);
      latestIntOverride = intOverride;
      latestSf12Level = sfOverrides.get(12) ?? 0;
      return (
        <BitNodeAdvancedOptions
          targetBitNode={2}
          currentSourceFiles={currentSfs}
          sourceFileOverrides={sfOverrides}
          intelligenceOverride={intOverride}
          bitNodeBooleanOptions={boolOpts}
          callbacks={{
            setSfOverrides,
            setSfActiveLevel: (sf, lvl) => {
              setSfOverrides((old) => {
                const next = new JSONMap(old);
                next.set(sf, lvl);
                return next;
              });
            },
            setIntelligenceOverride: setIntOverride,
            setBooleanOption: (key, val) => setBoolOpts((old) => ({ ...old, [key]: val })),
          }}
        />
      );
    };

    render(<ControlledOpts />);
    const advToggle = must(host.querySelector<HTMLElement>("[aria-expanded]"), "Advanced options accordion");
    act(() => {
      advToggle.click();
    });

    // 1. IntelligenceOverride: clearing "200" keeps draft empty (NO "1" injected!), accepts "0" with switch checked, restores on empty blur
    const intLabel = must(
      Array.from(host.querySelectorAll("label")).find((lbl) => lbl.textContent?.includes("Override Intelligence:")),
      "Override Intelligence label",
    );
    const intCheckbox = must(intLabel.querySelector<HTMLInputElement>('input[type="checkbox"]'), "Int override switch");
    const intInput = must(intLabel.querySelector<HTMLInputElement>('input[type="text"]'), "Int override input");

    expect(intInput.value).toBe("200");
    act(() => {
      setInputValue(intInput, "");
    });
    expect(intInput.value).toBe("");
    expect(latestIntOverride).toBe(200);

    act(() => {
      setInputValue(intInput, "50");
    });
    expect(intInput.value).toBe("50");
    expect(latestIntOverride).toBe(50);

    act(() => {
      setInputValue(intInput, "0");
    });
    expect(intInput.value).toBe("0");
    expect(latestIntOverride).toBe(0);
    expect(intCheckbox.checked).toBe(true);

    act(() => {
      setInputValue(intInput, "");
    });
    expect(intInput.value).toBe("");
    act(() => {
      Simulate.blur(intInput);
    });
    expect(intInput.value).toBe("0");

    // 2. SF-12 TextField: clearing "50" keeps draft empty (NO "0" injected!), typing "25" sets 25, empty blur restores "25"
    const sf12Row = must(
      Array.from(host.querySelectorAll("tr")).find((tr) => tr.textContent?.includes("SF-12")),
      "SF-12 row",
    );
    const sf12Input = must(sf12Row.querySelector<HTMLInputElement>('input[type="text"]'), "SF-12 input");
    expect(sf12Input.value).toBe("50");
    act(() => {
      setInputValue(sf12Input, "");
    });
    expect(sf12Input.value).toBe("");
    expect(latestSf12Level).toBe(50);

    act(() => {
      setInputValue(sf12Input, "25");
    });
    expect(sf12Input.value).toBe("25");
    expect(latestSf12Level).toBe(25);

    act(() => {
      setInputValue(sf12Input, "");
    });
    act(() => {
      Simulate.blur(sf12Input);
    });
    expect(sf12Input.value).toBe("25");
  });

  test("U18A-5c: TerminalInput global Ctrl+C does NOT cancel active Terminal.action during text selection, open modals, or other editable focus", () => {
    render(<TerminalInput hostname="home" cwd="" actionActive={true} />);
    const inputEl = must(host.querySelector<HTMLInputElement>("#terminal-input"), "#terminal-input");
    const cancelSpy = jest.fn();
    Terminal.action = {
      cancel: cancelSpy,
      finished: Promise.resolve(),
      getProgressText: () => "[||        ]",
    };

    try {
      // 1. Non-empty window selection (copying terminal text) MUST NOT cancel active action
      const selSpy = jest.spyOn(window, "getSelection").mockReturnValue({
        toString: () => "CSEC",
      } as Selection);
      act(() => {
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "c", ctrlKey: true, bubbles: true }));
      });
      expect(cancelSpy).not.toHaveBeenCalled();
      selSpy.mockReturnValue({ toString: () => "" } as Selection);

      // 2. Open modal/dialog MUST NOT cancel active action
      const modal = document.createElement("div");
      modal.setAttribute("role", "dialog");
      document.body.appendChild(modal);
      try {
        act(() => {
          document.dispatchEvent(new KeyboardEvent("keydown", { key: "c", ctrlKey: true, bubbles: true }));
        });
        expect(cancelSpy).not.toHaveBeenCalled();
      } finally {
        modal.remove();
      }

      // 3. Another editable input focused MUST NOT cancel active action
      const otherInput = document.createElement("input");
      document.body.appendChild(otherInput);
      try {
        act(() => {
          otherInput.dispatchEvent(new KeyboardEvent("keydown", { key: "c", ctrlKey: true, bubbles: true }));
        });
        expect(cancelSpy).not.toHaveBeenCalled();
      } finally {
        otherInput.remove();
      }

      // 4. Selected text inside #terminal-input MUST NOT cancel active action
      act(() => {
        setInputValue(inputEl, "backdoor");
      });
      inputEl.setSelectionRange(0, 4);
      act(() => {
        inputEl.dispatchEvent(new KeyboardEvent("keydown", { key: "c", ctrlKey: true, bubbles: true }));
      });
      expect(cancelSpy).not.toHaveBeenCalled();

      // 5. Collapsed selection in #terminal-input with no modal/selection DOES cancel active action
      inputEl.setSelectionRange(4, 4);
      act(() => {
        inputEl.dispatchEvent(new KeyboardEvent("keydown", { key: "c", ctrlKey: true, bubbles: true }));
      });
      expect(cancelSpy).toHaveBeenCalledTimes(1);
    } finally {
      Terminal.action = null;
    }
  });
});
