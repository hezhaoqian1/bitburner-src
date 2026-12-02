import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { CompletedProgramName, ComplexPage, CrimeType, ToastVariant } from "@enums";
import { Player } from "@player";
import { TTheme } from "../../src/Themes/ui/Theme";
import { Overview } from "../../src/ui/React/Overview";
import { CharacterOverview, OverviewEventEmitter } from "../../src/ui/React/CharacterOverview";
import { StatsProgressBar } from "../../src/ui/React/StatsProgressBar";
import { KillScriptsModal } from "../../src/ui/React/KillScriptsModal";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import { Router } from "../../src/ui/Router";
import { Settings } from "../../src/Settings/Settings";
import { CrimeWork } from "../../src/Work/CrimeWork";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import {
  computeDarknetGuidance,
  DarknetGuidanceEvents,
  isDarknetGuideHidden,
  resetDarknetGuideDismissal,
  setDarknetGuideDismissed,
  type DarknetGuidanceInput,
} from "../../src/DarkNet/ui/darknetGuidance";
import { NetworkDisplayWrapper } from "../../src/DarkNet/ui/NetworkDisplayWrapper";
import { ServerStatusBox } from "../../src/DarkNet/ui/ServerStatusBox";
import { ServerDetailsModal } from "../../src/DarkNet/ui/ServerDetailsModal";
import { PasswordPrompt } from "../../src/DarkNet/ui/PasswordPrompt";
import { LabyrinthSummary } from "../../src/DarkNet/ui/LabyrinthSummary";
import { RelayBonusBreakdownModal } from "../../src/DarkNet/ui/RelayBonusBreakdownModal";
import { copyToClipboard, formatToMaxDigits } from "../../src/DarkNet/ui/uiUtilities";
import { DarknetState, prestigeDarknetState, setZoomIndex } from "../../src/DarkNet/models/DarknetStateStore";
import { resetDarknetFlags, setDarknetFlag } from "../../src/DarkNet/DarknetFeatureFlags";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { getDarkscapeNavigator } from "../../src/DarkNet/effects/effects";
import { getLabyrinthServerNames } from "../../src/DarkNet/effects/labyrinth";
import * as darknetNetworkUtils from "../../src/DarkNet/utils/darknetNetworkUtils";
import { getDarknetServerOrThrow } from "../../src/DarkNet/utils/darknetServerUtils";
import { GetServer } from "../../src/Server/AllServers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import {
  fixDoImportIssue,
  getFirstDarknetServerAdjacentToDarkWeb,
  getWorkerScriptAndNS,
  initGameEnvironment,
  setupBasicTestingEnvironment,
} from "../jest/Utilities";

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

function findButtonByText(root: ParentNode, text: string): HTMLButtonElement | undefined {
  return Array.from(root.querySelectorAll<HTMLButtonElement>("button")).find((btn) => btn.textContent?.trim() === text);
}

function createMockCanvasContext() {
  return {
    clearRect: jest.fn(),
    beginPath: jest.fn(),
    moveTo: jest.fn(),
    lineTo: jest.fn(),
    stroke: jest.fn(),
    strokeStyle: "",
    lineWidth: 1,
  };
}

function makeBaseDarknetGuidanceInput(overrides: Partial<DarknetGuidanceInput> = {}): DarknetGuidanceInput {
  return {
    authenticatedNonRootCount: 0,
    visibleNonRootCount: 4,
    maxAuthedDepth: 0,
    totalCaches: 0,
    totalBlockedRam: 0,
    stasisCount: 0,
    instability: 0,
    backdooredCount: 0,
    frozenCount: 0,
    isWebstormLocked: false,
    storedCycles: 0,
    ...overrides,
  };
}

describe("Wave U16-B — Overview HUD Fixes & Polish + Darknet UI Onboarding & Bug Fixes", () => {
  let host: HTMLDivElement;
  let savedOverview: typeof Settings.overview;
  let savedAutosaveInterval: number;
  let savedDisableBars: boolean;
  let originalScrollToDescriptor: PropertyDescriptor | undefined;

  beforeAll(() => {
    initGameEnvironment();
    originalScrollToDescriptor = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTo");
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
    resetDarknetFlags();
    prestigeDarknetState(true);
    savedOverview = structuredClone(Settings.overview);
    savedAutosaveInterval = Settings.AutosaveInterval;
    savedDisableBars = Settings.DisableOverviewProgressBars;
    Settings.overview = { x: 0, y: 0, opened: true };
    Settings.AutosaveInterval = 60;
    Settings.DisableOverviewProgressBars = false;
    Player.sourceFiles.set(15, 1);
    getDarkscapeNavigator();
    Player.getHomeComputer().programs.push(CompletedProgramName.formulas);
    Player.skills.intelligence = 0;
    Player.currentWork = null;
    resetDarknetGuideDismissal();
    Object.defineProperty(Element.prototype, "scrollTo", {
      value: jest.fn(),
      configurable: true,
      writable: true,
    });
    jest
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockReturnValue(createMockCanvasContext() as unknown as CanvasRenderingContext2D);
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    if (originalScrollToDescriptor) {
      Object.defineProperty(Element.prototype, "scrollTo", originalScrollToDescriptor);
    } else {
      Reflect.deleteProperty(Element.prototype, "scrollTo");
    }
    DarknetState.mutationLock?.();
    DarknetState.showFullNetwork = false;
    prestigeWorkerScripts();
    workerScripts.clear();
    cancelAllPendingSpawns();
    for (const labName of getLabyrinthServerNames()) {
      const labServer = GetServer(labName);
      if (labServer && !labServer.maxRam) {
        labServer.maxRam = 128;
      }
    }
    const darkwebServer = GetServer(SpecialServers.DarkWeb);
    if (darkwebServer) {
      darkwebServer.hasAdminRights = true;
      if (!darkwebServer.maxRam) {
        darkwebServer.maxRam = 16;
      }
    }
    if (GetServer(Player.currentServer) !== null) {
      clearDarknet();
    }
    prestigeDarknetState(true);
    resetDarknetFlags();
    Settings.overview = structuredClone(savedOverview);
    Settings.AutosaveInterval = savedAutosaveInterval;
    Settings.DisableOverviewProgressBars = savedDisableBars;
    Player.currentWork = null;
    Player.skills.intelligence = 0;
    resetDarknetGuideDismissal();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test("U16B-1: Overview toggle & reset position, StatsProgressBar immediate live init & no-animate safety, CharacterOverview hooks/sync/clamp & KillScriptsModal", () => {
    jest.useFakeTimers();

    // 1. Overview toggle button & Reset Overview position button
    Settings.overview = { x: -120, y: 40, opened: true };
    const openStates: boolean[] = [];
    act(() => {
      ReactDOM.render(
        withTheme(
          <Overview mode="overview">
            {(isOpen) => {
              openStates.push(isOpen);
              return <div id="overview-reset-identity-probe">overview-body-{String(isOpen)}</div>;
            }}
          </Overview>,
        ),
        host,
      );
    });
    expect(openStates[openStates.length - 1]).toBe(true);
    const toggleBtn = host.querySelector<HTMLButtonElement>(
      'button[aria-label="expand or collapse character overview"]',
    );
    const resetPosBtn = host.querySelector<HTMLButtonElement>('button[aria-label="reset overview position"]');
    const hookBefore = host.querySelector("#overview-reset-identity-probe");
    expect(toggleBtn).not.toBeNull();
    expect(resetPosBtn).not.toBeNull();
    expect(hookBefore).not.toBeNull();
    expect(toggleBtn?.classList.contains("overview-no-drag")).toBe(true);
    expect(resetPosBtn?.classList.contains("overview-no-drag")).toBe(true);

    // Single click toggles strictly once (not double-toggled by inner icon)
    act(() => {
      toggleBtn?.click();
    });
    expect(openStates[openStates.length - 1]).toBe(false);
    act(() => {
      toggleBtn?.click();
    });
    expect(openStates[openStates.length - 1]).toBe(true);

    // Reset position zeroes x/y, hides button, and preserves exact child DOM node identity (no unmount/remount)
    act(() => {
      resetPosBtn?.click();
    });
    const hookAfter = host.querySelector("#overview-reset-identity-probe");
    expect(hookAfter).toBe(hookBefore);
    expect(Settings.overview.x).toBe(0);
    expect(Settings.overview.y).toBe(0);
    expect(host.querySelector('button[aria-label="reset overview position"]')).toBeNull();

    // 2. StatsProgressBar initializes from live EXP immediately (not 0%) and does not crash when ele.animate is missing
    Player.exp.hacking = 500;
    act(() => {
      ReactDOM.render(
        withTheme(
          <table>
            <tbody>
              <StatsProgressBar name="Hack" color="#00ff00" />
            </tbody>
          </table>,
        ),
        host,
      );
    });
    const progressBar = host.querySelector<HTMLElement>(".MuiLinearProgress-bar1Determinate");
    expect(progressBar).not.toBeNull();
    expect(progressBar?.style.transform).not.toBe("translateX(-100%)");

    // Emitting OverviewEventEmitter with more EXP updates cleanly without ele.animate crash
    Player.exp.hacking = 1200;
    expect(() => {
      act(() => {
        OverviewEventEmitter.emit();
      });
    }).not.toThrow();

    // 3. CharacterOverview: 0 polling when collapsed, immediate emit on expand, reactive autosave icon, hooks & NaN work clamp
    const emitSpy = jest.spyOn(OverviewEventEmitter, "emit");
    const setIntervalSpy = jest.spyOn(globalThis, "setInterval");
    setIntervalSpy.mockClear();
    emitSpy.mockClear();

    act(() => {
      ReactDOM.render(
        withTheme(<CharacterOverview parentOpen={false} save={jest.fn()} killScripts={jest.fn()} />),
        host,
      );
    });
    expect(setIntervalSpy).not.toHaveBeenCalled();
    expect(emitSpy).not.toHaveBeenCalled();

    // Expanding immediately emits once AND starts 600ms interval
    act(() => {
      ReactDOM.render(
        withTheme(<CharacterOverview parentOpen={true} save={jest.fn()} killScripts={jest.fn()} />),
        host,
      );
    });
    expect(emitSpy).toHaveBeenCalledTimes(1);
    expect(setIntervalSpy).toHaveBeenCalledTimes(1);

    // Preserve all required DOM hook IDs & Intelligence gate
    for (const hookId of [
      "overview-hp-hook",
      "overview-money-hook",
      "overview-hack-hook",
      "overview-str-hook",
      "overview-def-hook",
      "overview-dex-hook",
      "overview-agi-hook",
      "overview-cha-hook",
      "overview-extra-hook-0",
      "overview-extra-hook-1",
      "overview-extra-hook-2",
    ]) {
      expect(host.querySelector(`#${hookId}`)).not.toBeNull();
    }
    expect(host.querySelector("#overview-int-hook")).toBeNull();

    // Disabling autosave updates Save icon color to error on next 600ms tick
    Settings.AutosaveInterval = 0;
    act(() => {
      jest.advanceTimersByTime(600);
    });
    const saveIcon = host.querySelector('button[aria-label="save game"] svg');
    expect(saveIcon?.className.baseVal ?? saveIcon?.getAttribute("class") ?? "").toContain("MuiSvgIcon-colorError");

    // NaN & >100% CrimeWork progress clamped cleanly
    const crimeWork = new CrimeWork({ crimeType: CrimeType.shoplift, singularity: false });
    crimeWork.unitCompleted = Number.NaN;
    Player.currentWork = crimeWork;
    Player.stopFocusing();
    act(() => {
      OverviewEventEmitter.emit();
    });
    expect(host.textContent).toContain("0.00%");
    expect(host.textContent).not.toContain("NaN%");

    crimeWork.unitCompleted = 999_999;
    act(() => {
      OverviewEventEmitter.emit();
    });
    expect(host.textContent).toContain("100.00%");

    // 4. KillScriptsModal shows active script count, Cancel & error KILL
    const { ws } = getWorkerScriptAndNS("home");
    workerScripts.set(ws.pid, ws);
    const killSpy = jest.fn();
    const closeSpy = jest.fn();
    act(() => {
      ReactDOM.render(withTheme(<KillScriptsModal open={true} onClose={closeSpy} killScripts={killSpy} />), host);
    });
    expect(document.body.textContent).toContain("1 active script");
    const killBtn = findButtonByText(document.body, "KILL");
    const cancelBtn = findButtonByText(document.body, "Cancel");
    expect(killBtn?.className).toMatch(/Error/);
    expect(cancelBtn).toBeDefined();

    act(() => {
      cancelBtn?.click();
    });
    expect(closeSpy).toHaveBeenCalledTimes(1);
    expect(killSpy).not.toHaveBeenCalled();

    act(() => {
      killBtn?.click();
    });
    expect(killSpy).toHaveBeenCalledTimes(1);
    workerScripts.delete(ws.pid);
  });

  test("U16B-2: darknetGuidance prioritizes critical alerts, auto-collapses at >=5 authed, handles NaN & contains zero spoilers", () => {
    const firstBreach = computeDarknetGuidance(makeBaseDarknetGuidanceInput());
    expect(firstBreach.autoCollapsed).toBe(false);
    expect(firstBreach.alerts.some((a) => a.id === "first-breach" && !a.critical)).toBe(true);
    expect(firstBreach.summaryLine).toContain("Authed: 0/4 visible");

    const highInstability = computeDarknetGuidance(
      makeBaseDarknetGuidanceInput({
        authenticatedNonRootCount: 5,
        visibleNonRootCount: 8,
        maxAuthedDepth: 3,
        instability: 0.15,
        backdooredCount: 5,
        frozenCount: 2,
        totalCaches: 2,
        totalBlockedRam: 12.5,
        stasisCount: 2,
        storedCycles: 50,
      }),
    );
    expect(highInstability.autoCollapsed).toBe(true);
    expect(highInstability.summaryLine).toContain("Bonus Time");
    expect(highInstability.alerts.some((a) => a.id === "high-instability" && a.critical)).toBe(true);
    expect(highInstability.alerts.some((a) => a.id === "caches-ready")).toBe(true);
    expect(highInstability.alerts.some((a) => a.id === "blocked-ram")).toBe(true);

    const webstorm = computeDarknetGuidance(makeBaseDarknetGuidanceInput({ isWebstormLocked: true, instability: 0.3 }));
    expect(webstorm.alerts.some((a) => a.id === "webstorm" && a.critical)).toBe(true);

    // Finite guard on NaN/Infinity inputs
    const nanSafe = computeDarknetGuidance(
      makeBaseDarknetGuidanceInput({
        authenticatedNonRootCount: Number.NaN,
        instability: Number.POSITIVE_INFINITY,
        totalBlockedRam: Number.NaN,
      }),
    );
    expect(nanSafe.summaryLine).not.toContain("NaN");

    // Manual dismissal & event emitter
    const listener = jest.fn();
    const unsub = DarknetGuidanceEvents.subscribe(listener);
    expect(isDarknetGuideHidden(false)).toBe(false);
    expect(isDarknetGuideHidden(true)).toBe(true);
    setDarknetGuideDismissed(true);
    expect(isDarknetGuideHidden(false)).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);
    resetDarknetGuideDismissal();
    unsub();

    // Strict zero-spoiler audit on all non-Webstorm guidance copy
    const spoilerFreeText = [firstBreach, highInstability, nanSafe]
      .flatMap((snap) => [
        snap.summaryLine,
        snap.legendLine,
        ...snap.alerts.map((a) => a.text),
        ...snap.coreLoopSteps.flatMap((s) => [s.title, s.detail]),
      ])
      .join("\n");
    expect(spoilerFreeText).not.toMatch(
      /labyrinth|stormseed|storm seed|red pill|the thread|bitnode|source-file|bn15|sf15|webstorm/i,
    );
  });

  test("U16B-3: NetworkDisplayWrapper clears Overview (pr=200px), preserves #draggableBackgroundTarget & Zoom icons, guards zoom bounds & warns on unreachable search", () => {
    setZoomIndex(0); // Minimum zoom to verify disabled ZoomOut wrapped in <span>
    // Trigger instability >= 10% (4 frozen servers => 12%) to verify critical alert survives Hide Guide
    const movable = darknetNetworkUtils.getAllMovableDarknetServers();
    for (let i = 0; i < Math.min(4, movable.length); i++) {
      movable[i].maxRam = 0;
    }

    act(() => {
      ReactDOM.render(withTheme(<NetworkDisplayWrapper />), host);
    });

    expect(host.textContent).toContain("Dark Net");
    expect(host.textContent).toContain("Darknet Quick-Start");
    expect(host.textContent).toContain("12%");

    // Header + guide box clears Overview with pr: 200px
    const headerBox = Array.from(host.querySelectorAll("div")).find(
      (div) => div.textContent?.includes("Darknet Quick-Start") && hasResponsivePaddingRight(div, "200px"),
    );
    expect(headerBox).toBeDefined();

    // Preserves #draggableBackgroundTarget directly inside scrollable wrapper
    const dragTarget = host.querySelector("#draggableBackgroundTarget");
    expect(dragTarget).not.toBeNull();
    expect(dragTarget?.parentElement).not.toBeNull();

    // Zoom Out disabled at zoomIndex=0 & wrapped in <span> inside Tooltip; Center on darkweb button present
    const zoomOutBtn = Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find((btn) =>
      btn.querySelector('[data-testid="ZoomOutIcon"]'),
    );
    const zoomInBtn = Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find((btn) =>
      btn.querySelector('[data-testid="ZoomInIcon"]'),
    );
    const centerBtn = host.querySelector<HTMLButtonElement>('button[aria-label="Center on darkweb"]');
    expect(zoomOutBtn?.disabled).toBe(true);
    expect(zoomOutBtn?.parentElement?.tagName).toBe("SPAN");
    expect(zoomInBtn?.disabled).toBe(false);
    expect(centerBtn?.disabled).toBe(false);

    // Hide Guide hides 4-step guide & legend while keeping critical high-instability alert visible
    expect(host.textContent).toContain("High instability");
    expect(host.textContent).toContain("1. Authenticate Adjacent Nodes");
    act(() => {
      findButtonByText(host, "Hide Guide")?.click();
    });
    expect(host.textContent).not.toContain("1. Authenticate Adjacent Nodes");
    expect(host.textContent).toContain("High instability");

    // Searching an unreachable visible server displays inline notice
    const unreachable = DarknetState.Network.slice(1, 3)
      .flat()
      .find((s) => s !== null && !s.hasAdminRights);
    if (unreachable) {
      const searchInput = host.querySelector<HTMLInputElement>('input[placeholder="Search for server"]');
      expect(searchInput).not.toBeNull();
      act(() => {
        if (searchInput) {
          const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
          desc?.set?.call(searchInput, unreachable.hostname);
          searchInput.dispatchEvent(new Event("input", { bubbles: true }));
        }
      });
      act(() => {
        searchInput?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      });
      expect(host.textContent).toContain(`Centered on ${unreachable.hostname}`);
      expect(host.textContent).toContain("authenticate an adjacent server first");
    }
  });

  test("U16B-4: ServerSummary stopPropagation, ServerDetailsModal float RAM fix, uiUtilities guards, PasswordPrompt/LabyrinthSummary valid DOM & RelayBonusBreakdownModal", () => {
    jest.useFakeTimers();

    // 1. ServerSummary running-scripts click navigates to ActiveScripts WITHOUT opening ServerDetailsModal
    const depth0Host = getFirstDarknetServerAdjacentToDarkWeb();
    const depth0Server = getDarknetServerOrThrow(depth0Host);
    depth0Server.hasAdminRights = true;
    const toPageSpy = jest.spyOn(Router, "toPage").mockImplementation(() => {});

    act(() => {
      ReactDOM.render(withTheme(<ServerStatusBox server={depth0Server} enableAuth={true} classes={{}} />), host);
    });
    const scriptIcon = host.querySelector('[data-testid="TerminalIcon"]');
    const scriptCounter = scriptIcon?.closest("p");
    expect(scriptCounter).not.toBeNull();
    act(() => {
      scriptCounter?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(toPageSpy).toHaveBeenCalledWith(ComplexPage.ActiveScripts, { serverName: depth0Server.hostname });
    expect(DarknetState.openServer).toBeNull();

    // 2. ServerDetailsModal formats 3.3 - 1.7 cleanly as "1.6 GB" (no 1.5999999999999996) & removes invalid <pre color>
    depth0Server.ramUsed = 3.3;
    depth0Server.blockedRam = 1.7;
    act(() => {
      ReactDOM.render(
        withTheme(<ServerDetailsModal open={true} onClose={jest.fn()} server={depth0Server} classes={{}} />),
        host,
      );
    });
    const ramEl = Array.from(document.body.querySelectorAll("p")).find((p) => p.textContent?.includes("RAM in use:"));
    expect(ramEl).toBeDefined();
    act(() => {
      ramEl?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      jest.advanceTimersByTime(500);
    });
    const tooltips = Array.from(document.body.querySelectorAll('[role="tooltip"]')).map((t) => t.textContent ?? "");
    const ramTooltip = tooltips.find((t) => t.includes("Ram in use by scripts:"));
    expect(ramTooltip).toContain("1.6 GB");
    expect(ramTooltip).not.toContain("1.5999999999999996");
    for (const pre of Array.from(document.body.querySelectorAll("pre"))) {
      expect(pre.hasAttribute("color")).toBe(false);
    }

    // 3. uiUtilities: formatToMaxDigits NaN/Infinity safety & copyToClipboard graceful fallback without navigator.clipboard
    expect(formatToMaxDigits(Number.NaN, 2)).toBe("0");
    expect(formatToMaxDigits(Number.POSITIVE_INFINITY, 2)).toBe("0");
    expect(formatToMaxDigits(1.5999999999999996, 2)).toBe("1.6");

    const origClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    const snackSpy = jest.fn();
    const unsubSnack = SnackbarEvents.subscribe(snackSpy);
    try {
      Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
      expect(() => copyToClipboard("darkweb")).not.toThrow();
      expect(snackSpy).toHaveBeenCalledWith(expect.any(String), ToastVariant.ERROR, expect.any(Number));
    } finally {
      unsubSnack();
      if (origClipboard) {
        Object.defineProperty(navigator, "clipboard", origClipboard);
      }
    }

    // 4. PasswordPrompt: uses <code> (not <pre> inside caption span) and shows Required charisma + IP + underleveled hint
    depth0Server.hasAdminRights = false;
    depth0Server.depth = 2;
    depth0Server.requiredCharismaSkill = 50;
    Player.skills.charisma = 10;
    act(() => {
      ReactDOM.render(withTheme(<PasswordPrompt server={depth0Server} onClose={jest.fn()} />), host);
    });
    expect(host.querySelector("span pre")).toBeNull();
    expect(host.querySelector("code")?.textContent).toBe("ns.dnet.heartbleed");
    expect(host.textContent).toContain(`IP: ${depth0Server.ip}`);
    expect(host.textContent).toContain("Required charisma: 50 (below recommended charisma)");

    // 5. LabyrinthSummary: renders maze legend, preserves "Current Coordinates:", uses <code> not <pre> inside span
    Player.skills.charisma = 1e6;
    act(() => {
      ReactDOM.render(withTheme(<LabyrinthSummary isAuthenticating={false} />), host);
    });
    expect(host.textContent).toContain("@ = You");
    expect(host.textContent).toContain("Commands: n / e / s / w");
    expect(host.textContent).toContain("Current Coordinates:");
    expect(host.querySelector("span pre")).toBeNull();

    // 6. RelayBonusBreakdownModal: guards NaN network metrics & provides Close button
    setDarknetFlag("darknetSignalRelay", true);
    const baseSnapshot = darknetNetworkUtils.getDarknetRelayBreakdownSnapshot();
    jest.spyOn(darknetNetworkUtils, "getDarknetRelayBreakdownSnapshot").mockReturnValue({
      ...baseSnapshot,
      network: {
        ...baseSnapshot.network,
        timeoutReductionMult: Number.NaN,
        backdoorReliefMult: Number.NaN,
        backdoorSurplus: Number.NaN,
      },
    });
    const onCloseBreakdown = jest.fn();
    act(() => {
      ReactDOM.render(withTheme(<RelayBonusBreakdownModal open={true} onClose={onCloseBreakdown} />), host);
    });
    expect(document.body.textContent).not.toContain("NaN%");
    expect(document.body.textContent).not.toContain("surplus NaN");
    const closeBreakdownBtn = findButtonByText(document.body, "Close");
    expect(closeBreakdownBtn).toBeDefined();
    act(() => {
      closeBreakdownBtn?.click();
    });
    expect(onCloseBreakdown).toHaveBeenCalledTimes(1);
  });
});
