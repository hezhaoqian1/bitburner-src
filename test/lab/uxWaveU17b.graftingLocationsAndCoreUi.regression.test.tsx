import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import ComputerIcon from "@mui/icons-material/Computer";
import LastPageIcon from "@mui/icons-material/LastPage";
import StorageIcon from "@mui/icons-material/Storage";
import BugReportIcon from "@mui/icons-material/BugReport";
import { TTheme } from "../../src/Themes/ui/Theme";
import { Player } from "@player";
import { GameCycleEvents } from "../../src/GameCycleEvents";
import { AugmentationName, CityName, LocationName } from "@enums";
import { CONSTANTS } from "../../src/Constants";
import { Augmentations } from "../../src/Augmentation/Augmentations";
import { PlayerOwnedAugmentation } from "../../src/Augmentation/PlayerOwnedAugmentation";
import {
  compareGraftCosts,
  getEntropyPenaltyPercent,
  getGraftDisabledReason,
  getSafeEntropy,
} from "../../src/PersonObjects/Grafting/graftingGuidance";
import { GraftingRoot } from "../../src/PersonObjects/Grafting/ui/GraftingRoot";
import { GraftingWork } from "../../src/Work/GraftingWork";
import { SpecialLocation } from "../../src/Locations/ui/SpecialLocation";
import { Locations } from "../../src/Locations/Locations";
import { WorldMap } from "../../src/ui/React/WorldMap";
import { ErrorModal } from "../../src/ErrorHandling/ErrorModal";
import { ErrorState, type ErrorRecord } from "../../src/ErrorHandling/ErrorState";
import { RecoveryRoot } from "../../src/ui/React/RecoveryRoot";
import { ImportSaveComparison } from "../../src/ui/React/ImportSaveComparison";
import { SidebarRoot } from "../../src/Sidebar/ui/SidebarRoot";
import { SidebarAccordion } from "../../src/Sidebar/ui/SidebarAccordion";
import { InteractiveTutorialRoot } from "../../src/ui/InteractiveTutorial/InteractiveTutorialRoot";
import { ITutorial, iTutorialSteps } from "../../src/InteractiveTutorial";
import { PurchaseAugmentationsOrderSetting } from "../../src/Settings/SettingEnums";
import { Settings } from "../../src/Settings/Settings";
import { Page, Router } from "../../src/ui/Router";
import { getDarkscapeNavigator } from "../../src/DarkNet/api/DarknetEngineApi";
import { prestigeDarknetState } from "../../src/DarkNet/models/DarknetStateStore";
import * as SaveObject from "../../src/SaveObject";
import * as DialogBox from "../../src/ui/React/DialogBox";
import * as ErrorHandler from "../../src/utils/ErrorHandler";
import * as FileUtils from "../../src/utils/FileUtils";
import * as db from "../../src/db";
import type { CrashReport } from "../../src/utils/ErrorHelper";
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

function setInputValue(input: HTMLInputElement, value: string): void {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function findButtonByText(root: ParentNode, text: string): HTMLButtonElement | undefined {
  return Array.from(root.querySelectorAll<HTMLButtonElement>("button")).find((btn) => btn.textContent?.trim() === text);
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

function makeImportData(
  overrides: Partial<NonNullable<SaveObject.ImportData["playerData"]>> = {},
): SaveObject.ImportData {
  return {
    playerData: {
      identifier: "save-id-1",
      totalPlaytime: 60_000,
      lastSave: 1_700_000_000_000,
      money: 100_000,
      skills: {
        hacking: 50,
        strength: 10,
        defense: 10,
        dexterity: 10,
        agility: 10,
        charisma: 10,
        intelligence: 0,
      },
      augmentations: 0,
      factions: 1,
      achievements: 2,
      sourceFiles: 0,
      exploits: 0,
      bitNode: 1,
      bitNodeLevel: 1,
      syncSteamAchievements: true,
      ...overrides,
    },
  };
}

describe("Wave U17-B — Grafting Onboarding & Safety, SpecialLocation/WorldMap, Core Modals/Recovery/Import & Sidebar/Tutorial UX", () => {
  let host: HTMLDivElement;
  let origAutosaveInterval: number;
  let origPurchaseAugOrder: PurchaseAugmentationsOrderSetting;
  let origSidebarOpened: boolean;
  let origSuppressErrorModals: boolean;
  let origTutorialStep: iTutorialSteps;
  let origTutorialStepIsDone: typeof ITutorial.stepIsDone;
  let origClipboardDescriptor: PropertyDescriptor | undefined;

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
    prestigeDarknetState(true);
    origAutosaveInterval = Settings.AutosaveInterval;
    origPurchaseAugOrder = Settings.PurchaseAugmentationsOrder;
    origSidebarOpened = Settings.IsSidebarOpened;
    origSuppressErrorModals = Settings.SuppressErrorModals;
    origTutorialStep = ITutorial.currStep;
    origTutorialStepIsDone = { ...ITutorial.stepIsDone };
    origClipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, "clipboard");

    Player.sourceFiles.clear();
    Player.bitNodeOptions.sourceFileOverrides.clear();
    Player.bitNodeN = 1;
    Player.city = CityName.Sector12;
    Player.money = 1000;
    Player.augmentations = [];
    Player.queuedAugmentations = [];
    Player.currentWork = null;
    Player.entropy = 0;
    Player.corporation = null;
    Player.bladeburner = null;

    ErrorState.ActiveError = null;
    ErrorState.Errors = [];
    ErrorState.UnreadErrors = 0;
    ErrorState.PreventModalsUntil = new Date(0);

    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();

    Settings.AutosaveInterval = origAutosaveInterval;
    Settings.PurchaseAugmentationsOrder = origPurchaseAugOrder;
    Settings.IsSidebarOpened = origSidebarOpened;
    Settings.SuppressErrorModals = origSuppressErrorModals;
    ITutorial.currStep = origTutorialStep;
    Object.assign(ITutorial.stepIsDone, origTutorialStepIsDone);

    if (origClipboardDescriptor) {
      Object.defineProperty(navigator, "clipboard", origClipboardDescriptor);
    } else {
      Reflect.deleteProperty(navigator, "clipboard");
    }

    ErrorState.ActiveError = null;
    ErrorState.Errors = [];
    ErrorState.UnreadErrors = 0;
    ErrorState.PreventModalsUntil = new Date(0);
    Player.corporation = null;
    Player.bladeburner = null;
    Player.currentWork = null;
    prestigeDarknetState(true);

    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  function render(node: React.ReactElement): void {
    act(() => {
      ReactDOM.render(withTheme(node), host);
    });
  }

  test("U17B-1: graftingGuidance pure helpers enforce Q19-C money gates, unclamped debt deficits, NaN-safe sorting & Entropy bounds", () => {
    const base = {
      hasSelection: true,
      alreadyOwned: false,
      alreadyGrafting: false,
      city: CityName.NewTokyo,
      cost: 1_000_000,
      money: 2_000_000,
      missingPrereqs: [] as AugmentationName[],
      formatMoneyFn: (n: number) => `$${n}`,
    };

    // Priority order: selection -> owned -> active -> New Tokyo -> cost/money -> prereqs -> ok
    expect(getGraftDisabledReason({ ...base, hasSelection: false }).kind).toBe("none");
    expect(getGraftDisabledReason({ ...base, alreadyOwned: true }).kind).toBe("owned");
    expect(getGraftDisabledReason({ ...base, alreadyGrafting: true }).kind).toBe("active");
    expect(getGraftDisabledReason({ ...base, city: CityName.Sector12, money: 0 })).toMatchObject({
      canGraft: false,
      kind: "city",
      deficit: null,
    });

    // Q19-C NaN/negative/Infinity gates
    for (const badCost of [Number.NaN, -100, Number.POSITIVE_INFINITY]) {
      const res = getGraftDisabledReason({ ...base, cost: badCost });
      expect(res.canGraft).toBe(false);
      expect(res.kind).toBe("money");
      expect(res.deficit).toBeNull();
      expect(res.reason).toBe("You do not have enough money.");
    }
    const nanMoney = getGraftDisabledReason({ ...base, money: Number.NaN });
    expect(nanMoney.canGraft).toBe(false);
    expect(nanMoney.kind).toBe("money");
    expect(nanMoney.deficit).toBeNull();

    // Unclamped negative-debt deficit (cost - money = 1000 - (-500) = 1500)
    const debt = getGraftDisabledReason({ ...base, cost: 1000, money: -500 });
    expect(debt.canGraft).toBe(false);
    expect(debt.kind).toBe("money");
    expect(debt.deficit).toBe(1500);
    expect(debt.reason).toContain("need $1500 more");

    // Missing prerequisites list
    const prereqRes = getGraftDisabledReason({
      ...base,
      missingPrereqs: [AugmentationName.BitWire, AugmentationName.CranialSignalProcessorsG1],
    });
    expect(prereqRes).toMatchObject({
      canGraft: false,
      kind: "prereqs",
      reason: `Missing prerequisite augmentations: ${AugmentationName.BitWire}, ${AugmentationName.CranialSignalProcessorsG1}.`,
    });

    expect(getGraftDisabledReason(base)).toEqual({ canGraft: true, kind: null, reason: "", deficit: null });

    // NaN-safe cost comparator puts invalid costs last
    const sorted = [Number.NaN, 500, -10, 100, Number.POSITIVE_INFINITY, 300].sort(compareGraftCosts);
    expect(sorted.slice(0, 3)).toEqual([100, 300, 500]);

    // Entropy finite bounds & formula parity
    expect(getSafeEntropy(Number.NaN)).toBe(0);
    expect(getSafeEntropy(-4)).toBe(0);
    expect(getSafeEntropy(Number.POSITIVE_INFINITY)).toBe(0);
    expect(getSafeEntropy(3)).toBe(3);

    expect(getEntropyPenaltyPercent(0, CONSTANTS.EntropyEffect)).toBe(0);
    expect(getEntropyPenaltyPercent(Number.NaN, CONSTANTS.EntropyEffect)).toBe(0);
    expect(getEntropyPenaltyPercent(3, 1)).toBe(0);
    expect(getEntropyPenaltyPercent(3, CONSTANTS.EntropyEffect)).toBeCloseTo(
      (1 - CONSTANTS.EntropyEffect ** 3) * 100,
      8,
    );
  });

  test("U17B-2: GraftingRoot adds Overview clearance, New Tokyo banner, valid HTML, search UX, active-graft overwrite warning, Q19-C double-gate & Entropy/Congruity clarity", () => {
    Player.bitNodeN = 10;
    Player.sourceFiles.set(10, 1);
    Player.city = CityName.Sector12;
    Player.money = 1e15;
    Player.entropy = Number.NaN;

    const toPageSpy = jest.spyOn(Router, "toPage").mockImplementation(() => {});
    const dialogSpy = jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});

    render(<GraftingRoot />);

    // 1. Overview clearance + non-New-Tokyo warning banner with Travel Agency shortcut
    expect(hasResponsivePaddingRight(host.firstElementChild, "200px")).toBe(true);
    expect(host.textContent).toContain("You must be in New Tokyo to begin grafting an augmentation.");
    const travelBtn = must(findButtonByText(host, "Go to Travel Agency"), "Go to Travel Agency button");
    act(() => {
      travelBtn.click();
    });
    expect(toPageSpy).toHaveBeenCalledWith(Page.Travel);

    // 2. Valid HTML: zero <p> inside <button>, active sort button uses aria-pressed & NEVER variant="contained"
    expect(host.querySelector("button p")).toBeNull();
    const sortCostBtn = must(findButtonByText(host, "Sort by Cost"), "Sort by Cost button");
    const sortDefaultBtn = must(findButtonByText(host, "Sort by Default Order"), "Sort by Default Order button");
    expect(sortDefaultBtn.getAttribute("aria-pressed")).toBe("true");
    expect(sortDefaultBtn.classList.contains("MuiButton-contained")).toBe(false);
    act(() => {
      sortCostBtn.click();
    });
    expect(sortCostBtn.getAttribute("aria-pressed")).toBe("true");
    expect(sortCostBtn.classList.contains("MuiButton-contained")).toBe(false);

    // 3. Entropy finite guard (NaN -> 0 / 0.000%) & zero spoiler when CongruityImplant not installed (even if queued!)
    expect(host.textContent).not.toContain("NaN");
    expect(host.textContent).toContain("Entropy strength: 0");
    expect(host.textContent).not.toContain("Protected by violet congruity implant");

    Player.queuedAugmentations = [new PlayerOwnedAugmentation(AugmentationName.CongruityImplant)];
    render(<GraftingRoot />);
    expect(host.textContent).not.toContain("Protected by violet congruity implant");

    Player.queuedAugmentations = [];
    Player.augmentations = [new PlayerOwnedAugmentation(AugmentationName.CongruityImplant)];
    render(<GraftingRoot />);
    expect(host.textContent).toContain(
      "Protected by violet congruity implant — future grafts will not increase Entropy.",
    );

    // 4. Search UX: placeholder, Showing X / Y, fallback displayedAug, empty filter message & Clear button
    const searchInput = must(
      host.querySelector<HTMLInputElement>('input[placeholder="Search augmentations by name or effect..."]'),
      "Grafting search input",
    );
    expect(host.textContent).toMatch(/Showing \d+ \/ \d+/);

    // Filter to a specific aug with prerequisites (Cranial Signal Processors - Gen II matches Gen II & Gen III)
    act(() => {
      setInputValue(searchInput, AugmentationName.CranialSignalProcessorsG2);
    });
    expect(host.textContent).toContain("Showing 2 /");
    expect(host.textContent).toContain("Prerequisites:");
    expect(host.textContent).toContain(AugmentationName.CranialSignalProcessorsG1);
    expect(host.querySelector("p div")).toBeNull();

    // Filter to zero matches -> empty filter state + Clear button restores list
    act(() => {
      setInputValue(searchInput, "zzz-no-such-augmentation-xyz");
    });
    expect(host.textContent).toContain('No augmentations match "zzz-no-such-augmentation-xyz".');
    const clearBtn = must(findButtonByText(host, "Clear"), "Search Clear button");
    act(() => {
      clearBtn.click();
    });
    expect(searchInput.value).toBe("");

    // 5. Active-graft overwrite warning & Q19-C double-gate in ConfirmationModal.onConfirm
    Player.city = CityName.NewTokyo;
    Player.money = 1e15;
    Player.currentWork = new GraftingWork({
      augmentation: AugmentationName.BitWire,
      singularity: false,
    });
    // Pick a different aug with no prereqs (Artificial Bio-neural Network or CashRoot Starter Kit)
    const targetAug = AugmentationName.CashRoot;
    expect(Augmentations[targetAug].prereqs).toHaveLength(0);
    render(<GraftingRoot />);
    const searchAgain = must(
      host.querySelector<HTMLInputElement>('input[placeholder="Search augmentations by name or effect..."]'),
      "Grafting search input",
    );
    act(() => {
      setInputValue(searchAgain, targetAug);
    });
    const graftBtn = must(
      Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find((b) =>
        (b.textContent ?? "").includes("Graft Augmentation"),
      ),
      "Graft Augmentation button",
    );
    expect(graftBtn.disabled).toBe(false);
    act(() => {
      graftBtn.click();
    });
    expect(document.body.textContent).toContain(`You are currently grafting ${AugmentationName.BitWire}`);
    expect(document.body.textContent).toContain("without saving progress or refunding its cost");

    // Mutate Player.money to NaN BEFORE clicking Confirm -> Q19-C gate blocks startWork & alerts
    const startWorkSpy = jest.spyOn(Player, "startWork");
    Player.money = Number.NaN;
    const confirmBtn = must(findButtonByText(document.body, "Confirm"), "ConfirmationModal Confirm button");
    act(() => {
      confirmBtn.click();
    });
    expect(startWorkSpy).not.toHaveBeenCalled();
    expect(dialogSpy).toHaveBeenCalledWith("You do not have enough money.");
  });

  test("U17B-3: SpecialLocation (hoisted subcomponents, Glitch/Void timer cleanup, Shadowed Walkway valid HTML/NaN guard, NSA hint) & WorldMap keyboard/cursor a11y", () => {
    // 1. RenderGlitch schedules timeout ONCE across re-renders (hoisted + [] deps) and clears on unmount
    jest.useFakeTimers();
    const setTimeoutSpy = jest.spyOn(global, "setTimeout");
    const clearTimeoutSpy = jest.spyOn(global, "clearTimeout");
    render(<SpecialLocation loc={Locations[LocationName.IshimaGlitch]} />);
    expect(hasResponsivePaddingRight(host.firstElementChild, "200px")).toBe(true);
    const glitchCallsAfterMount = setTimeoutSpy.mock.calls.length;
    expect(glitchCallsAfterMount).toBeGreaterThanOrEqual(1);

    // Re-rendering SpecialLocation must NOT schedule another Glitch warp timeout
    setTimeoutSpy.mockClear();
    render(<SpecialLocation loc={Locations[LocationName.IshimaGlitch]} />);
    const warpCallsOnRerender = setTimeoutSpy.mock.calls.filter(
      (call) => typeof call[1] === "number" && call[1] > 1000,
    );
    expect(warpCallsOnRerender).toHaveLength(0);

    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    expect(clearTimeoutSpy).toHaveBeenCalled();

    // 2. RenderVoid uses useEffect with clearTimeout cleanup (no render-time setTimeout leak)
    const giveAchSpy = jest.spyOn(Player, "giveAchievement").mockImplementation(() => {});
    render(<SpecialLocation loc={Locations[LocationName.Void]} />);
    expect(giveAchSpy).not.toHaveBeenCalled();
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    act(() => {
      jest.advanceTimersByTime(100);
    });
    expect(giveAchSpy).not.toHaveBeenCalled();

    // Mounted Void fires achievement once after 0ms timer
    render(<SpecialLocation loc={Locations[LocationName.Void]} />);
    act(() => {
      jest.advanceTimersByTime(10);
    });
    expect(giveAchSpy).toHaveBeenCalledWith("THE_VOID");
    jest.useRealTimers();

    // 3. Shadowed Walkway: valid HTML (no <p><button>), NaN-safe disable, deficit & already-owned tooltips
    jest.useFakeTimers();
    Player.money = Number.NaN;
    render(<SpecialLocation loc={Locations[LocationName.ChongqingShadowedWalkway]} />);
    expect(host.querySelector("p button")).toBeNull();
    const buyNavBtnNan = must(
      Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find((b) =>
        (b.textContent ?? "").includes("DarkscapeNavigator.exe"),
      ),
      "Buy DarkscapeNavigator button",
    );
    expect(buyNavBtnNan.disabled).toBe(true);
    expect(buyNavBtnNan.parentElement?.tagName).toBe("SPAN");

    Player.money = 1000;
    render(<SpecialLocation loc={Locations[LocationName.ChongqingShadowedWalkway]} />);
    const buyNavBtnPoor = must(
      Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find((b) =>
        (b.textContent ?? "").includes("DarkscapeNavigator.exe"),
      ),
      "Buy DarkscapeNavigator button (poor)",
    );
    expect(buyNavBtnPoor.disabled).toBe(true);
    const poorTip = triggerHoverTooltip(must(buyNavBtnPoor.parentElement, "Buy Nav tooltip span"));
    expect(poorTip).toContain("Not enough money");

    getDarkscapeNavigator();
    render(<SpecialLocation loc={Locations[LocationName.ChongqingShadowedWalkway]} />);
    const buyNavBtnOwned = must(
      Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find((b) =>
        (b.textContent ?? "").includes("Purchased"),
      ),
      "Buy DarkscapeNavigator button (owned)",
    );
    expect(buyNavBtnOwned.disabled).toBe(true);
    const ownedTip = triggerHoverTooltip(must(buyNavBtnOwned.parentElement, "Buy Nav owned tooltip span"));
    expect(ownedTip).toContain("Already purchased");

    // 4. CreateCorporation hoisted state preserved across re-renders & disabled tooltip when corp exists
    Player.bitNodeN = 3;
    Player.sourceFiles.set(3, 1);
    render(<SpecialLocation loc={Locations[LocationName.Sector12CityHall]} />);
    const createCorpBtn = must(findButtonByText(host, "Create a Corporation"), "Create a Corporation button");
    expect(createCorpBtn.disabled).toBe(false);
    act(() => {
      createCorpBtn.click();
    });
    expect(document.body.textContent).toContain("Corporation");
    // Re-rendering SpecialLocation must NOT destroy CreateCorporation modal state!
    render(<SpecialLocation loc={Locations[LocationName.Sector12CityHall]} />);
    expect(document.body.querySelector(".MuiModal-root")).not.toBeNull();
    jest.useRealTimers();

    // 5. NSA Bladeburner shows inline 100 combat stats requirement before joining
    Player.bitNodeN = 6;
    Player.sourceFiles.set(6, 1);
    Player.bladeburner = null;
    render(<SpecialLocation loc={Locations[LocationName.Sector12NSA]} />);
    expect(host.textContent).toContain("Requires 100 in all combat stats (Strength, Defense, Dexterity, Agility).");

    // 6. WorldMap: keyboard accessibility (role="button", tabIndex=0, Enter & Space) + cursor: not-allowed when unaffordable
    const onTravel = jest.fn<(city: CityName) => void>();
    render(<WorldMap currentCity={CityName.Sector12} onTravel={onTravel} canAfford={false} ticketCostLabel="$200k" />);
    const cityButtons = Array.from(host.querySelectorAll<HTMLElement>('[role="button"]'));
    expect(cityButtons.length).toBe(5); // 5 other cities besides Sector-12
    for (const el of cityButtons) {
      expect(el.getAttribute("tabindex")).toBe("0");
      expect(el.style.cursor).toBe("not-allowed");
    }
    act(() => {
      cityButtons[0].dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    act(() => {
      cityButtons[1].dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
    });
    expect(onTravel).toHaveBeenCalledTimes(2);
    expect(onTravel).toHaveBeenNthCalledWith(1, CityName.Volhaven);
    expect(onTravel).toHaveBeenNthCalledWith(2, CityName.Chongqing);
  });

  test("U17B-4: ErrorModal (switch rerender, Server/PID/occurrences, disabled Logs tooltip, Copy Error), RecoveryRoot (useEffect autosave, debounce cancel, readOnly, Copy Bug Report) & ImportSaveComparison (loading, BN1 zero-spoiler, NaN guards, double-import lock)", async () => {
    // 1. ErrorModal
    const writeTextMock = jest.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: writeTextMock },
    });

    const errRecord: ErrorRecord = {
      id: 1,
      server: "n00dles",
      errorType: "RUNTIME",
      message: "Script crashed on /home/test.js",
      scriptName: "test.js",
      pid: undefined,
      occurrences: 3,
      time: new Date(),
      unread: true,
      force: true,
    };
    ErrorState.ActiveError = errRecord;
    ErrorState.Errors = [errRecord];
    ErrorState.UnreadErrors = 1;
    Settings.SuppressErrorModals = false;

    render(<ErrorModal />);
    const modalText = document.body.textContent ?? "";
    expect(modalText).toContain("RUNTIME ERROR");
    expect(modalText).toContain("(×3)");
    expect(modalText).toContain("Server: n00dles");
    expect(modalText).toContain("PID: N/A");
    expect(modalText).not.toContain("PID: undefined");

    // Suppress switch visually toggles on click (fixed missing rerender!)
    const switchInput = must(
      document.body.querySelector<HTMLInputElement>('input[type="checkbox"]'),
      "Suppress switch",
    );
    expect(switchInput.checked).toBe(false);
    act(() => {
      switchInput.click();
    });
    expect(switchInput.checked).toBe(true);

    // Disabled View Script Logs wrapped in <span> with explanatory tooltip
    jest.useFakeTimers();
    const viewLogsBtn = must(findButtonByText(document.body, "View Script Logs"), "View Script Logs button");
    expect(viewLogsBtn.disabled).toBe(true);
    expect(viewLogsBtn.parentElement?.tagName).toBe("SPAN");
    const logsTip = triggerHoverTooltip(must(viewLogsBtn.parentElement, "View Script Logs tooltip span"));
    expect(logsTip).toContain("No script PID associated with this error");

    // Copy Error button copies details and shows "Copied!"
    const copyErrBtn = must(findButtonByText(document.body, "Copy Error"), "Copy Error button");
    await act(async () => {
      copyErrBtn.click();
      await Promise.resolve();
    });
    expect(writeTextMock).toHaveBeenCalledTimes(1);
    expect(writeTextMock.mock.calls[0][0]).toContain("Server: n00dles");
    expect(writeTextMock.mock.calls[0][0]).toContain("PID: N/A");
    expect(findButtonByText(document.body, "Copied!")).toBeDefined();
    jest.useRealTimers();

    // Unmount ErrorModal before RecoveryRoot
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });

    // 2. RecoveryRoot
    jest.useFakeTimers();
    jest.spyOn(db, "load").mockResolvedValue(undefined);
    const downloadSpy = jest.spyOn(FileUtils, "downloadContentAsFile").mockImplementation(() => {});
    Settings.AutosaveInterval = 60;
    const crashReport: CrashReport = {
      title: "Test Crash",
      body: "Detailed bug report body text",
      metadata: {
        error: { name: "Error", message: "boom", stack: "Error: boom\n  at test:1:1" },
        page: Page.LoadingScreen,
      },
    };
    render(<RecoveryRoot softReset={() => {}} crashReport={crashReport} />);
    expect(Settings.AutosaveInterval).toBe(0);

    // TextFields are readOnly
    const textareas = Array.from(host.querySelectorAll<HTMLTextAreaElement>("textarea"));
    expect(textareas.length).toBeGreaterThanOrEqual(2);
    for (const ta of textareas) {
      expect(ta.readOnly).toBe(true);
    }

    // Copy Bug Report works
    writeTextMock.mockClear();
    const copyReportBtn = must(findButtonByText(host, "Copy Bug Report"), "Copy Bug Report button");
    await act(async () => {
      copyReportBtn.click();
      await Promise.resolve();
    });
    expect(writeTextMock).toHaveBeenCalledWith("Detailed bug report body text");
    expect(findButtonByText(host, "Copied!")).toBeDefined();

    // Unmounting RecoveryRoot cancels debounced auto-exports (0 downloads after unmount!)
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    act(() => {
      jest.advanceTimersByTime(5000);
    });
    expect(downloadSpy).not.toHaveBeenCalled();
    jest.useRealTimers();

    // 3. ImportSaveComparison
    let resolveImported!: (val: SaveObject.ImportData) => void;
    const importedPromise = new Promise<SaveObject.ImportData>((resolve) => {
      resolveImported = resolve;
    });
    const currentSaveData = makeImportData({
      totalPlaytime: Number.NaN,
      lastSave: 1e20,
      money: Number.POSITIVE_INFINITY,
      bitNode: Number.NaN,
      bitNodeLevel: Number.NaN,
      skills: {
        hacking: Number.NaN,
        strength: 10,
        defense: 10,
        dexterity: 10,
        agility: 10,
        charisma: 10,
        intelligence: 0,
      },
    });
    const importedSaveData = makeImportData({
      totalPlaytime: 120_000,
      lastSave: 1_700_000_000_000,
      money: 500_000,
    });

    jest.spyOn(SaveObject, "getSaveData").mockResolvedValue("current-save");
    jest
      .spyOn(SaveObject, "getImportDataFromSaveData")
      .mockImplementation((raw) => (raw === "imported-save" ? importedPromise : Promise.resolve(currentSaveData)));
    jest.spyOn(Router, "allowRouting").mockImplementation(() => {});
    jest.spyOn(Router, "toPage").mockImplementation(() => {});

    let rejectImport!: (err: Error) => void;
    const importGameSpy = jest.spyOn(SaveObject, "importGame").mockImplementation(
      () =>
        new Promise<void>((_res, rej) => {
          rejectImport = rej;
        }),
    );

    render(<ImportSaveComparison saveData={"imported-save"} automatic={false} />);
    // Loading state renders clean UI + Take me back! button (NOT blank)
    expect(host.textContent).toContain("Loading save comparison...");
    expect(findButtonByText(host, "Take me back!")).toBeDefined();

    // Resolve async save comparison
    await act(async () => {
      resolveImported(importedSaveData);
      await Promise.resolve();
      await Promise.resolve();
    });

    const compText = host.textContent ?? "";
    expect(compText).toContain("Import Save Comparison");
    // Finite guards: NaN/Infinity display "Unknown", NEVER "NaN" or "Invalid Date"
    expect(compText).toContain("Unknown");
    expect(compText).not.toContain("NaN");
    expect(compText).not.toContain("Invalid Date");
    // Zero-spoiler BN1 guard: hides Source File Levels, BitNode & Exploits even when bitNode/level are corrupted NaN
    expect(compText).not.toContain("Source File Levels");
    expect(compText).not.toContain("BitNode");
    expect(compText).not.toContain("Exploits");

    // Out-of-range finite timestamp (1e20 -> Invalid Date -> "Unknown") must NOT render a ComparisonIcon in Saved On row
    const savedOnRow = must(
      Array.from(host.querySelectorAll("tr")).find((tr) => tr.firstElementChild?.textContent?.trim() === "Saved On"),
      "Saved On row",
    );
    expect(savedOnRow.textContent).toContain("Unknown");
    expect(savedOnRow.querySelector("svg")).toBeNull();

    // Manual import tooltip says "Import selected save and reload"
    jest.useFakeTimers();
    const proceedBtn = must(findButtonByText(host, "Proceed with import"), "Proceed with import button");
    const proceedTip = triggerHoverTooltip(must(proceedBtn.parentElement, "Proceed tooltip span"));
    expect(proceedTip).toContain("Import selected save and reload");
    jest.useRealTimers();

    // Double-click import lock: clicking Confirm twice while importGame is pending invokes importGame strictly ONCE
    act(() => {
      proceedBtn.click();
    });
    const importConfirmBtn = must(findButtonByText(document.body, "Confirm"), "Import Confirm button");
    act(() => {
      importConfirmBtn.click();
      importConfirmBtn.click();
    });
    expect(importGameSpy).toHaveBeenCalledTimes(1);

    // Rejecting importGame displays visible error banner and unlocks button
    await act(async () => {
      rejectImport(new Error("Corrupt payload"));
      await Promise.resolve();
    });
    expect(host.textContent).toContain("Failed to import save: Corrupt payload");

    // 4. ImportSaveComparison corrupt-save error timer lifecycle:
    // (a) When fetchData rejects while mounted, navigating back/unmounting MUST still fire handleGetSaveDataInfoError after 1000ms
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    jest.useFakeTimers();
    const saveErrHandlerSpy = jest.spyOn(ErrorHandler, "handleGetSaveDataInfoError").mockImplementation(() => {});
    const corruptErr = new Error("Corrupt save blob");
    const getImportDataSpy = jest.spyOn(SaveObject, "getImportDataFromSaveData");
    getImportDataSpy.mockRejectedValueOnce(corruptErr);

    render(<ImportSaveComparison saveData={"corrupt-save-mounted"} automatic={false} />);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    // Simulate Router.toPage(Page.Terminal) immediately unmounting ImportSaveComparison after handleGoBack()
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(saveErrHandlerSpy).toHaveBeenCalledTimes(1);
    expect(saveErrHandlerSpy).toHaveBeenCalledWith(corruptErr);

    // (b) When unmounted BEFORE fetchData settles (cancelled === true), handleGetSaveDataInfoError MUST NOT fire
    saveErrHandlerSpy.mockClear();
    let rejectBeforeUnmount!: (err: Error) => void;
    getImportDataSpy.mockImplementationOnce(
      () =>
        new Promise<SaveObject.ImportData>((_res, rej) => {
          rejectBeforeUnmount = rej;
        }),
    );
    render(<ImportSaveComparison saveData={"corrupt-save-cancelled"} automatic={false} />);
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    await act(async () => {
      rejectBeforeUnmount(new Error("Late rejection after unmount"));
      await Promise.resolve();
      await Promise.resolve();
    });
    act(() => {
      jest.advanceTimersByTime(1500);
    });
    expect(saveErrHandlerSpy).not.toHaveBeenCalled();
    jest.useRealTimers();
  });

  test("U17B-5: SidebarRoot (hooks, aria-label, no updater side effect), SidebarAccordion (collapsed Badge sum, auto-expand on flash, aria-expanded) & InteractiveTutorialRoot (0 raw <li>, step progress & advance hint)", () => {
    // 1. SidebarRoot preserves #sidebar-extra-hook-0..3 and toggles Settings.IsSidebarOpened + aria-label
    Settings.IsSidebarOpened = true;
    render(<SidebarRoot page={Page.Terminal} />);
    for (let i = 0; i <= 3; i++) {
      expect(host.querySelector(`#sidebar-extra-hook-${i}`)).not.toBeNull();
    }
    const collapseBtn = must(
      host.querySelector<HTMLElement>('[aria-label="Collapse sidebar"]'),
      "Collapse sidebar btn",
    );
    act(() => {
      collapseBtn.click();
    });
    expect(Settings.IsSidebarOpened).toBe(false);
    expect(host.querySelector('[aria-label="Expand sidebar"]')).not.toBeNull();

    // 2. SidebarAccordion: aria-expanded, collapsed Badge sum of positive child counts, auto-expand on flash
    const clickPage = jest.fn<(page: Page) => void>();
    const classes = { listitem: "li", active: "active" };
    const accordionItems = [
      { key_: Page.Terminal, icon: LastPageIcon },
      { key_: Page.ActiveScripts, icon: StorageIcon, count: 2 },
      { key_: Page.CreateProgram, icon: BugReportIcon, count: 3 },
      false,
    ];
    render(
      <SidebarAccordion
        key_="Hacking"
        page={Page.Terminal}
        clickPage={clickPage}
        flash={null}
        icon={ComputerIcon}
        sidebarOpen={false}
        classes={classes}
        items={accordionItems}
      />,
    );
    const accBtn = must(host.querySelector<HTMLElement>("[aria-expanded]"), "Accordion header button");
    expect(accBtn.getAttribute("aria-expanded")).toBe("true");
    // While expanded, header icon badge is NOT shown (children show their own 2 and 3)
    const headerBadgeBefore = accBtn.querySelector(".MuiBadge-badge");
    expect(headerBadgeBefore?.textContent?.trim() ?? "").toBe("");

    // Collapse accordion -> header badge shows summed count (2 + 3 = 5)
    act(() => {
      accBtn.click();
    });
    expect(accBtn.getAttribute("aria-expanded")).toBe("false");
    const headerBadgeCollapsed = accBtn.querySelector(".MuiBadge-badge");
    expect(headerBadgeCollapsed?.textContent?.trim()).toBe("5");

    // Collapsed sidebar tooltip includes expand state
    jest.useFakeTimers();
    const iconSvg = must(accBtn.querySelector("svg"), "Accordion header icon");
    const accTip = triggerHoverTooltip(iconSvg);
    expect(accTip).toContain("Hacking (expand)");
    jest.useRealTimers();

    // Flashing a child item inside collapsed accordion auto-expands it!
    render(
      <SidebarAccordion
        key_="Hacking"
        page={Page.Terminal}
        clickPage={clickPage}
        flash={Page.ActiveScripts}
        icon={ComputerIcon}
        sidebarOpen={true}
        classes={classes}
        items={accordionItems}
      />,
    );
    expect(accBtn.getAttribute("aria-expanded")).toBe("true");

    // 3. InteractiveTutorialRoot: 0 raw <li> on callout steps, Step X / 29 header & advance guidance
    ITutorial.currStep = iTutorialSteps.GoToCharacterStatsPage;
    ITutorial.stepIsDone[iTutorialSteps.GoToCharacterStatsPage] = false;
    render(<InteractiveTutorialRoot />);
    expect(host.querySelector('[data-testid="tutorial-panel"]')).not.toBeNull();
    expect(host.querySelectorAll("li")).toHaveLength(0);
    expect(host.textContent).toContain(`Step ${iTutorialSteps.GoToCharacterStatsPage + 1} / ${iTutorialSteps.End}`);
    expect(host.textContent).toContain("Complete the instruction above to advance.");
    expect(host.querySelector('[aria-label="previous"]')).not.toBeNull();
    expect(host.querySelector('[aria-label="next"]')).toBeNull();

    // Once stepIsDone is true, advance hint hides and Next button appears
    ITutorial.stepIsDone[iTutorialSteps.GoToCharacterStatsPage] = true;
    render(<InteractiveTutorialRoot />);
    expect(host.textContent).not.toContain("Complete the instruction above to advance.");
    expect(host.querySelector('[aria-label="next"]')).not.toBeNull();
  });

  test("U17B-6a: GraftingRoot snapshots target aug in confirmation modal, names it explicitly, and auto-closes if availableAugs shifts mid-confirmation", () => {
    Player.bitNodeN = 10;
    Player.sourceFiles.set(10, 1);
    Player.city = CityName.NewTokyo;
    Player.money = 1e15;
    Player.currentWork = null;

    jest.spyOn(Router, "toPage").mockImplementation(() => {});
    const startWorkSpy = jest.spyOn(Player, "startWork");
    const targetAug = AugmentationName.CashRoot;

    render(<GraftingRoot />);
    const searchInput = must(
      host.querySelector<HTMLInputElement>('input[placeholder="Search augmentations by name or effect..."]'),
      "Grafting search input",
    );
    act(() => {
      setInputValue(searchInput, targetAug);
    });

    const graftBtn = must(
      Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find((b) =>
        (b.textContent ?? "").includes("Graft Augmentation"),
      ),
      "Graft Augmentation button",
    );
    act(() => {
      graftBtn.click();
    });

    // Confirmation modal explicitly names the snapshotted augmentation
    expect(document.body.textContent).toContain(`Are you sure you want to graft ${targetAug}?`);
    expect(findButtonByText(document.body, "Confirm")).toBeDefined();

    // Background script installs/buys CashRoot while modal is open -> GameCycleEvents re-renders GraftingRoot ->
    // modal MUST auto-close instead of silently falling back to another augmentation!
    Player.queuedAugmentations = [new PlayerOwnedAugmentation(targetAug)];
    act(() => {
      GameCycleEvents.emit();
    });
    expect(document.body.textContent).not.toContain(`Are you sure you want to graft ${targetAug}?`);
    expect(startWorkSpy).not.toHaveBeenCalled();
  });

  test("U17B-6b: SaveObject.importGame(throwOnError=true) surfaces real errors in ImportSaveComparison while locking Take me back!/Confirm/Cancel mid-import", async () => {
    // 1. SaveObject.importGame default throwOnError=false calls dialogBoxCreate and resolves;
    //    throwOnError=true rejects with exact message without calling dialogBoxCreate!
    const dialogSpy = jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    await expect(SaveObject.importGame("", undefined, false)).resolves.toBeUndefined();
    expect(dialogSpy).toHaveBeenCalledWith("Invalid save data");

    dialogSpy.mockClear();
    await expect(SaveObject.importGame("", undefined, true)).rejects.toThrow("Invalid save data");
    expect(dialogSpy).not.toHaveBeenCalled();

    // 2. ImportSaveComparison passes throwOnError=true so real corrupt save failures display importError
    //    and locks Take me back! / Confirm / Cancel while import is in flight!
    const validInfo = makeImportData({ money: 500_000, lastSave: 1_700_000_000_000 });
    jest.spyOn(SaveObject, "getSaveData").mockResolvedValue("current-save");
    jest.spyOn(SaveObject, "getImportDataFromSaveData").mockResolvedValue(validInfo);
    jest.spyOn(Router, "allowRouting").mockImplementation(() => {});
    const toPageSpy = jest.spyOn(Router, "toPage").mockImplementation(() => {});
    const consoleErrSpy = jest.spyOn(console, "error").mockImplementation(() => {});

    // 2a. Real SaveObject.importGame failure (NOT mocked!) on corrupt saveData MUST show visible importError & close modal!
    render(<ImportSaveComparison saveData={"not-valid-save-json"} automatic={false} />);
    await act(async () => {
      for (let i = 0; i < 6; i++) {
        await Promise.resolve();
      }
    });
    act(() => {
      must(findButtonByText(host, "Proceed with import"), "Proceed button").click();
    });
    await act(async () => {
      must(findButtonByText(document.body, "Confirm"), "Import Confirm button").click();
      for (let i = 0; i < 6; i++) {
        await Promise.resolve();
      }
    });
    expect(host.textContent).toContain("Failed to import save: Cannot import save data:");
    const remainingModal = document.body.querySelector(".MuiModal-root");
    expect(remainingModal === null || remainingModal.querySelector("[inert]") !== null).toBe(true);
    expect(dialogSpy).not.toHaveBeenCalled();
    expect(consoleErrSpy).toHaveBeenCalled();

    // 2b. Mid-import lock: Take me back!, Confirm ("Importing..."), and Cancel are ALL disabled while importGame is pending
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    let resolveDeferredImport!: () => void;
    const importSpy = jest.spyOn(SaveObject, "importGame").mockImplementationOnce(
      () =>
        new Promise<void>((res) => {
          resolveDeferredImport = res;
        }),
    );
    render(<ImportSaveComparison saveData={"valid-save-blob"} automatic={false} />);
    await act(async () => {
      for (let i = 0; i < 6; i++) {
        await Promise.resolve();
      }
    });
    act(() => {
      must(findButtonByText(host, "Proceed with import"), "Proceed button 2").click();
    });
    act(() => {
      must(findButtonByText(document.body, "Confirm"), "Import Confirm button 2").click();
    });
    expect(importSpy).toHaveBeenCalledWith("valid-save-blob", undefined, true);

    const backBtn = must(findButtonByText(host, "Take me back!"), "Take me back button");
    const cancelBtn = must(findButtonByText(document.body, "Cancel"), "Import modal Cancel button");
    const importingBtn = must(findButtonByText(document.body, "Importing..."), "Import modal Confirm disabled button");
    expect(backBtn.disabled).toBe(true);
    expect(cancelBtn.disabled).toBe(true);
    expect(importingBtn.disabled).toBe(true);
    act(() => {
      backBtn.click();
    });
    expect(toPageSpy).not.toHaveBeenCalled();

    await act(async () => {
      resolveDeferredImport();
      await Promise.resolve();
    });
  });
});
