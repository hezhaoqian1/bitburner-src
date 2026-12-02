import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { TTheme } from "../../src/Themes/ui/Theme";
import { Player } from "@player";
import { CodingContractName } from "@enums";
import { CodingContract } from "../../src/CodingContract/Contract";
import { CodingContractEventEmitter } from "../../src/CodingContract/CodingContractEventEmitter";
import { CodingContractModal } from "../../src/ui/React/CodingContractModal";
import {
  checkContractAnswerFormat,
  getContractTryStatus,
  serializeContractDataForCopy,
} from "../../src/ui/React/codingContractGuidance";
import { GameOptionsRoot } from "../../src/GameOptions/ui/GameOptionsRoot";
import { GameOptionsSidebar } from "../../src/GameOptions/ui/GameOptionsSidebar";
import { OptionsSlider } from "../../src/GameOptions/ui/OptionsSlider";
import { SystemPage } from "../../src/GameOptions/ui/SystemPage";
import { NumericDisplayPage } from "../../src/GameOptions/ui/NumericDisplayOptions";
import { RemoteAPIPage } from "../../src/GameOptions/ui/RemoteAPIPage";
import { KeyBindingPage } from "../../src/GameOptions/ui/KeyBindingPage";
import { searchOptionsCatalog } from "../../src/GameOptions/ui/optionsSearch";
import { ThemeBrowser } from "../../src/Themes/ui/ThemeBrowser";
import { ThemeEntry } from "../../src/Themes/ui/ThemeEntry";
import { StyleEditorModal } from "../../src/Themes/ui/StyleEditorModal";
import { getPredefinedThemes } from "../../src/Themes/Themes";
import { defaultStyles } from "../../src/Themes/Styles";
import { Settings } from "../../src/Settings/Settings";
import { FormatsNeedToChange } from "../../src/ui/formatNumber";
import { Page, Router } from "../../src/ui/Router";
import { SimplePage } from "../../src/ui/Enums";
import {
  CurrentKeyBindings,
  DefaultKeyBindings,
  KeyBindingEvents,
  KeyBindingEventType,
  mergePlayerDefinedKeyBindings,
  resetCurrentKeyBindings,
} from "../../src/utils/KeyBindingUtils";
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

function setInputValue(input: HTMLInputElement, value: string): void {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function findButtonByText(root: ParentNode, text: string): HTMLButtonElement | undefined {
  return Array.from(root.querySelectorAll<HTMLButtonElement>("button")).find((btn) => btn.textContent?.trim() === text);
}

describe("Wave U15-A — Coding Contract Modal Safety, Options/Settings UX & Theme Browser/Style Editor Fixes", () => {
  let host: HTMLDivElement;
  let savedSettings: typeof Settings;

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
    savedSettings = structuredClone(Settings);
    Player.sourceFiles.clear();
    Player.bitNodeOptions.sourceFileOverrides.clear();
    Player.bitNodeN = 1;
    Player.bladeburner = null;
    resetCurrentKeyBindings();
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    Object.assign(Settings, structuredClone(savedSettings));
    resetCurrentKeyBindings();
    FormatsNeedToChange.emit();
    Player.bladeburner = null;
    Player.sourceFiles.clear();
    Player.bitNodeN = 1;
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test("U15A-1: codingContractGuidance is BigInt-safe/spoiler-free & CodingContractModal fixes stale state and onClose lifecycle", () => {
    const sqContract = new CodingContract("sq.cct", CodingContractName.SquareRoot);
    const serialized = serializeContractDataForCopy(sqContract.getData());
    expect(serialized).toMatch(/^\d+$/);
    expect(serializeContractDataForCopy(undefined)).toBe("");
    expect(serializeContractDataForCopy({ value: 42n })).toBe('{"value":"42"}');

    const finalTry = getContractTryStatus(1, 10);
    expect(finalTry.severity).toBe("error");
    expect(finalTry.warningText).toContain("Final try");
    expect(getContractTryStatus(2, 10).severity).toBe("warning");
    expect(getContractTryStatus(5, 10).severity).toBe("info");
    expect(getContractTryStatus(5, 10).warningText).toBeNull();

    const getAnswerSpy = jest.spyOn(sqContract, "getAnswer");
    const validCheck = checkContractAnswerFormat(sqContract, "12345");
    expect(validCheck.valid).toBe(true);
    expect(getAnswerSpy).not.toHaveBeenCalled();

    act(() => {
      ReactDOM.render(withTheme(<CodingContractModal />), host);
    });

    // Contract A: final try warning, metadata bar, on-demand format check, Cancel invokes onClose strictly once
    const contractA = new CodingContract("contract-a.cct", CodingContractName.FindLargestPrimeFactor);
    contractA.tries = contractA.getMaxNumTries() - 1;
    const onCloseA = jest.fn();
    const onAttemptA = jest.fn();

    act(() => {
      CodingContractEventEmitter.emit({
        type: "run",
        data: { codingContract: contractA, onClose: onCloseA, onAttempt: onAttemptA },
      });
    });

    const bodyTextA = document.body.textContent ?? "";
    expect(bodyTextA).toContain("contract-a.cct");
    expect(bodyTextA).toContain(`Difficulty ${contractA.getDifficulty()}`);
    expect(bodyTextA).toContain("Final try — a wrong answer self-destructs this contract!");
    expect(findButtonByText(document.body, "Copy Data")).toBeDefined();
    expect(findButtonByText(document.body, "Copy Filename")).toBeDefined();

    const inputA = document.body.querySelector<HTMLInputElement>('input[placeholder="Enter Solution here"]');
    expect(inputA).not.toBeNull();
    act(() => {
      if (inputA) setInputValue(inputA, "12345");
    });

    const checkBtn = findButtonByText(document.body, "Check Format");
    expect(checkBtn).toBeDefined();
    act(() => {
      checkBtn?.click();
    });
    expect(document.body.textContent).toContain("Format matches expected answer type");

    // Typing malformed text without clicking Check Format must not spam console.error and clears previous feedback
    const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    act(() => {
      if (inputA) setInputValue(inputA, "[bad");
    });
    expect(consoleErrorSpy).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toContain("Format matches expected answer type");

    const cancelBtn = findButtonByText(document.body, "Cancel");
    expect(cancelBtn).toBeDefined();
    act(() => {
      cancelBtn?.click();
    });
    expect(onCloseA).toHaveBeenCalledTimes(1);
    expect(onAttemptA).not.toHaveBeenCalled();

    // Contract B: opens with fresh empty input (no stale "[bad" leak), Solve submits "" and does NOT call onCloseB
    const onCloseB = jest.fn();
    const onAttemptB = jest.fn();
    act(() => {
      CodingContractEventEmitter.emit({
        type: "run",
        data: { codingContract: sqContract, onClose: onCloseB, onAttempt: onAttemptB },
      });
    });

    const inputB = document.body.querySelector<HTMLInputElement>('input[placeholder="Enter Solution here"]');
    expect(inputB?.value).toBe("");
    expect(document.body.textContent).toContain('clicking Solve submits ""');

    const solveBtn = findButtonByText(document.body, "Solve");
    expect(solveBtn).toBeDefined();
    act(() => {
      solveBtn?.click();
    });
    expect(onAttemptB).toHaveBeenCalledTimes(1);
    expect(onAttemptB).toHaveBeenCalledWith("");
    expect(onCloseB).not.toHaveBeenCalled();

    // Superseded run flushes previous onClose once, and unmount while open flushes active onClose once
    const onCloseC = jest.fn();
    const onCloseD = jest.fn();
    act(() => {
      CodingContractEventEmitter.emit({
        type: "run",
        data: { codingContract: contractA, onClose: onCloseC, onAttempt: jest.fn() },
      });
    });
    act(() => {
      CodingContractEventEmitter.emit({
        type: "run",
        data: { codingContract: sqContract, onClose: onCloseD, onAttempt: jest.fn() },
      });
    });
    expect(onCloseC).toHaveBeenCalledTimes(1);
    expect(onCloseD).not.toHaveBeenCalled();

    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    expect(onCloseD).toHaveBeenCalledTimes(1);
  });

  test("U15A-2: GameOptionsRoot has Overview clearance & spoiler-free search, and GameOptionsSidebar confirms Force Kill", () => {
    const forceKill = jest.fn();
    const save = jest.fn();
    const exportGame = jest.fn();
    const softReset = jest.fn();
    const reactivateTutorial = jest.fn();

    act(() => {
      ReactDOM.render(
        withTheme(
          <GameOptionsRoot
            save={save}
            export={exportGame}
            forceKill={forceKill}
            softReset={softReset}
            reactivateTutorial={reactivateTutorial}
          />,
        ),
        host,
      );
    });

    expect(hasResponsivePaddingRight(host.firstElementChild, "200px")).toBe(true);

    // Spoiler gate: Bladeburner setting hidden when Player.bladeburner is null
    const searchInput = host.querySelector<HTMLInputElement>('input[placeholder*="Search settings"]');
    expect(searchInput).not.toBeNull();
    act(() => {
      if (searchInput) setInputValue(searchInput, "bladeburner");
    });
    expect(host.textContent).toContain("No matching settings found.");
    expect(host.textContent).not.toContain("Suppress bladeburner popup");

    // When unlocked, catalog includes Bladeburner entry
    const bbMatches = searchOptionsCatalog("bladeburner", { hasBladeburner: true });
    expect(bbMatches.some((m) => m.id === "suppress-bladeburner-popup")).toBe(true);

    // Search "currency" -> click "Open Numeric Display" switches active tab and clears search
    act(() => {
      if (searchInput) setInputValue(searchInput, "currency");
    });
    const openNumericBtn = findButtonByText(host, "Open Numeric Display");
    expect(openNumericBtn).toBeDefined();
    act(() => {
      openNumericBtn?.click();
    });
    expect(host.textContent).toContain("Live Preview");
    expect(searchInput?.value).toBe("");

    // GameOptionsSidebar danger hierarchy & Force Kill confirmation modal
    act(() => {
      ReactDOM.render(
        withTheme(
          <GameOptionsSidebar
            tab="System"
            setTab={jest.fn()}
            save={save}
            export={exportGame}
            forceKill={forceKill}
            softReset={softReset}
            reactivateTutorial={reactivateTutorial}
          />,
        ),
        host,
      );
    });

    expect(host.querySelector("#import-game-file-selector")).not.toBeNull();

    const deleteBtn = findButtonByText(host, "Delete Save");
    const softResetBtn = findButtonByText(host, "Soft Reset");
    expect(deleteBtn?.className).toMatch(/Error/);
    expect(softResetBtn?.className).toMatch(/Warning/);

    const forceKillBtn = findButtonByText(host, "Force kill all active scripts");
    expect(forceKillBtn).toBeDefined();
    act(() => {
      forceKillBtn?.click();
    });
    expect(forceKill).not.toHaveBeenCalled();

    const cancelForceKill = findButtonByText(document.body, "Cancel");
    expect(cancelForceKill).toBeDefined();
    act(() => {
      cancelForceKill?.click();
    });
    expect(forceKill).not.toHaveBeenCalled();

    act(() => {
      forceKillBtn?.click();
    });
    const confirmForceKill = findButtonByText(document.body, "Confirm");
    expect(confirmForceKill).toBeDefined();
    act(() => {
      confirmForceKill?.click();
    });
    expect(forceKill).toHaveBeenCalledTimes(1);
  });

  test("U15A-3: OptionsSlider live value sync, SystemPage autosave-0 warning, NumericDisplay Live Preview & RemoteAPI Port-0 hint", () => {
    const formatAutosave = (v: number) => (v === 0 ? "Disabled" : `${v}s`);
    act(() => {
      ReactDOM.render(
        withTheme(
          <OptionsSlider
            label="Autosave interval (s)"
            initialValue={60}
            callback={jest.fn()}
            step={30}
            min={0}
            max={600}
            formatValue={formatAutosave}
            tooltip={<>Autosave</>}
          />,
        ),
        host,
      );
    });
    expect(host.textContent).toContain("60s");

    act(() => {
      ReactDOM.render(
        withTheme(
          <OptionsSlider
            label="Autosave interval (s)"
            initialValue={0}
            callback={jest.fn()}
            step={30}
            min={0}
            max={600}
            formatValue={formatAutosave}
            tooltip={<>Autosave</>}
          />,
        ),
        host,
      );
    });
    expect(host.textContent).toContain("Disabled");

    // SystemPage autosave=0 warning
    Settings.AutosaveInterval = 0;
    act(() => {
      ReactDOM.render(withTheme(<SystemPage />), host);
    });
    expect(host.textContent).toContain("Disabled");
    expect(host.textContent).toContain("Autosave is disabled — remember to save manually or export backups.");

    // NumericDisplayPage Live Preview updates reactively & blank currency helper
    Settings.UseIEC60027_2 = false;
    Settings.CurrencySymbol = "$";
    FormatsNeedToChange.emit();
    act(() => {
      ReactDOM.render(withTheme(<NumericDisplayPage />), host);
    });
    expect(host.textContent).toContain("Live Preview");
    expect(host.textContent).toContain("TB");

    const gibCheckbox = Array.from(host.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')).find((cb) =>
      cb.closest("div")?.textContent?.includes("Use GiB instead of GB"),
    );
    expect(gibCheckbox).toBeDefined();
    act(() => {
      gibCheckbox?.click();
    });
    expect(host.textContent).toContain("TiB");

    const currencyInput = host.querySelector<HTMLInputElement>('input[placeholder="$"]');
    expect(currencyInput).not.toBeNull();
    act(() => {
      if (currencyInput) setInputValue(currencyInput, "");
    });
    expect(host.textContent).toContain("Leave blank for default ($)");
    expect(Settings.CurrencySymbol).toBe("$");

    // RemoteAPIPage Port 0 hint & disabled Connect button wrapped in <span> for Tooltip
    Settings.RemoteFileApiPort = 0;
    act(() => {
      ReactDOM.render(withTheme(<RemoteAPIPage />), host);
    });
    expect(host.textContent).toContain("Port 0 disables Remote API connections");
    const connectBtn = findButtonByText(host, "Connect");
    expect(connectBtn).toBeDefined();
    expect(connectBtn?.disabled).toBe(true);
    expect(connectBtn?.parentElement?.tagName).toBe("SPAN");
  });

  test("U15A-4: KeyBindingPage hides spoilers, eliminates closed-mount StopSettingUp & unmount keydown leak, filters & confirms Reset All", () => {
    const emittedEvents: KeyBindingEventType[] = [];
    const unsubscribe = KeyBindingEvents.subscribe((evt) => {
      emittedEvents.push(evt);
    });

    try {
      act(() => {
        ReactDOM.render(withTheme(<KeyBindingPage />), host);
      });

      // Spoiler bindings hidden in BN1 without Source Files
      const initialText = host.textContent ?? "";
      expect(initialText).not.toContain(SimplePage.Bladeburner);
      expect(initialText).not.toContain(SimplePage.StaneksGift);
      expect(initialText).not.toContain(SimplePage.Sleeves);

      // No spurious StopSettingUp on closed initial mount and no keydown capture listener
      expect(emittedEvents).toEqual([]);
      const closedEvt = new KeyboardEvent("keydown", { key: "k", ctrlKey: true, cancelable: true });
      document.dispatchEvent(closedEvt);
      expect(closedEvt.defaultPrevented).toBe(false);

      // Open capture modal on Terminal primary binding
      const terminalRow = Array.from(host.querySelectorAll("tr")).find((tr) =>
        tr.textContent?.includes(SimplePage.Terminal),
      );
      const terminalBtn = terminalRow?.querySelector<HTMLButtonElement>("button");
      expect(terminalBtn).not.toBeNull();
      act(() => {
        terminalBtn?.click();
      });
      expect(emittedEvents).toEqual([KeyBindingEventType.StartSettingUp]);

      const openEvt = new KeyboardEvent("keydown", { key: "k", ctrlKey: true, cancelable: true });
      act(() => {
        document.dispatchEvent(openEvt);
      });
      expect(openEvt.defaultPrevented).toBe(true);

      // Unmount while capture modal is still open -> removes listener & emits StopSettingUp
      act(() => {
        ReactDOM.unmountComponentAtNode(host);
      });
      expect(emittedEvents).toEqual([KeyBindingEventType.StartSettingUp, KeyBindingEventType.StopSettingUp]);

      const afterUnmountEvt = new KeyboardEvent("keydown", { key: "k", ctrlKey: true, cancelable: true });
      document.dispatchEvent(afterUnmountEvt);
      expect(afterUnmountEvt.defaultPrevented).toBe(false);

      // Filter & Reset All confirmation
      Settings.KeyBindings[SimplePage.Terminal] = [
        { control: true, alt: true, shift: false, meta: false, key: "X" },
        null,
      ];
      mergePlayerDefinedKeyBindings(Settings.KeyBindings);

      act(() => {
        ReactDOM.render(withTheme(<KeyBindingPage />), host);
      });

      const filterInput = host.querySelector<HTMLInputElement>('input[placeholder="Filter key bindings"]');
      expect(filterInput).not.toBeNull();
      act(() => {
        if (filterInput) setInputValue(filterInput, "terminal");
      });
      expect(host.querySelectorAll("tbody tr").length).toBeGreaterThan(0);
      expect(host.textContent).not.toContain("Achievements");

      const clearFilterBtn = findButtonByText(host, "Clear");
      expect(clearFilterBtn).toBeDefined();
      act(() => {
        clearFilterBtn?.click();
      });
      expect(host.textContent).toContain("Achievements");

      const resetAllBtn = findButtonByText(host, "Reset All to Default");
      expect(resetAllBtn).toBeDefined();
      act(() => {
        resetAllBtn?.click();
      });
      const cancelResetBtn = findButtonByText(document.body, "Cancel");
      expect(cancelResetBtn).toBeDefined();
      act(() => {
        cancelResetBtn?.click();
      });
      expect(Settings.KeyBindings[SimplePage.Terminal]).toBeDefined();

      act(() => {
        resetAllBtn?.click();
      });
      const confirmResetBtn = findButtonByText(document.body, "Confirm");
      expect(confirmResetBtn).toBeDefined();
      act(() => {
        confirmResetBtn?.click();
      });
      expect(Object.keys(Settings.KeyBindings)).toHaveLength(0);
      expect(CurrentKeyBindings[SimplePage.Terminal]).toEqual(DefaultKeyBindings[SimplePage.Terminal]);
    } finally {
      unsubscribe();
    }
  });

  test("U15A-5: ThemeBrowser fixes rAF leak & Overview clearance, ThemeEntry avoids text.secondary, StyleEditorModal reverts cleanly", () => {
    const rafSpy = jest.spyOn(window, "requestAnimationFrame").mockReturnValue(42);
    const cancelRafSpy = jest.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
    const toPageSpy = jest.spyOn(Router, "toPage").mockImplementation(() => {});

    const predefined = Object.values(getPredefinedThemes());
    expect(predefined.length).toBeGreaterThan(1);
    const sampleTheme = predefined[0];

    act(() => {
      ReactDOM.render(withTheme(<ThemeBrowser />), host);
    });

    expect(hasResponsivePaddingRight(host.firstElementChild, "200px")).toBe(true);
    expect(rafSpy).toHaveBeenCalledTimes(1);

    const searchInput = host.querySelector<HTMLInputElement>('input[placeholder*="Search themes"]');
    expect(searchInput).not.toBeNull();
    act(() => {
      if (searchInput) setInputValue(searchInput, sampleTheme.name);
    });
    // Re-render on filter must NOT schedule another requestAnimationFrame
    expect(rafSpy).toHaveBeenCalledTimes(1);
    expect(host.textContent).toContain(sampleTheme.name);

    const clearBtn = findButtonByText(host, "Clear");
    expect(clearBtn).toBeDefined();
    act(() => {
      clearBtn?.click();
    });
    expect(searchInput?.value).toBe("");

    const backBtn = findButtonByText(host, "Back to Options");
    expect(backBtn).toBeDefined();
    act(() => {
      backBtn?.click();
    });
    expect(toPageSpy).toHaveBeenCalledWith(Page.Options, {});

    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    expect(cancelRafSpy).toHaveBeenCalledWith(42);

    // ThemeEntry uses theme secondary color instead of text.secondary
    act(() => {
      ReactDOM.render(
        withTheme(<ThemeEntry theme={sampleTheme} onActivated={jest.fn()} onImageClick={jest.fn()} />),
        host,
      );
    });
    expect(host.textContent).toContain(sampleTheme.description);

    // StyleEditorModal validation, per-field error tracking, decimal typing & Revert to Defaults
    act(() => {
      ReactDOM.render(withTheme(<StyleEditorModal open={true} onClose={jest.fn()} />), host);
    });

    const getFieldInput = (labelText: string): HTMLInputElement => {
      const label = Array.from(document.body.querySelectorAll("label")).find(
        (el) => el.textContent?.trim() === labelText,
      );
      const id = label?.getAttribute("for");
      const input = id ? document.getElementById(id) : null;
      if (!(input instanceof HTMLInputElement)) {
        throw new Error(`Expected input for label ${labelText}`);
      }
      return input;
    };

    const saveBtn = findButtonByText(document.body, "Save Modifications");
    expect(saveBtn).toBeDefined();
    expect(saveBtn?.parentElement?.tagName).toBe("SPAN");
    expect(saveBtn?.disabled).toBe(false);

    // Typing intermediate decimal "1." in Line Height must NOT be overwritten
    const lineHeightInput = getFieldInput("Line Height");
    act(() => {
      setInputValue(lineHeightInput, "1.");
    });
    expect(lineHeightInput.value).toBe("1.");

    // Typing invalid "abc" in Font Size disables Save and shows error
    const fontSizeInput = getFieldInput("Font Size");
    act(() => {
      setInputValue(fontSizeInput, "abc");
    });
    expect(document.body.textContent).toContain("Must be a number");
    expect(saveBtn?.disabled).toBe(true);

    // Editing another field to valid "18" must NOT clear Font Size's error or re-enable Save
    const tailFontSizeInput = getFieldInput("Tail Font Size");
    act(() => {
      setInputValue(tailFontSizeInput, "18");
    });
    expect(saveBtn?.disabled).toBe(true);

    // Revert to Defaults immediately resets all 4 fields (including recovering from invalid "abc")
    const revertBtn = findButtonByText(document.body, "Revert to Defaults");
    expect(revertBtn).toBeDefined();
    act(() => {
      revertBtn?.click();
    });

    expect(getFieldInput("Font Family").value).toBe(defaultStyles.fontFamily);
    expect(getFieldInput("Font Size").value).toBe(String(defaultStyles.fontSize * (16 / 14)));
    expect(getFieldInput("Tail Font Size").value).toBe(String(defaultStyles.tailFontSize));
    expect(getFieldInput("Line Height").value).toBe(String(defaultStyles.lineHeight));
    expect(document.body.textContent).not.toContain("Must be a number");
    expect(findButtonByText(document.body, "Save Modifications")?.disabled).toBe(false);
  });
});
