import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { createTheme, ThemeProvider } from "@mui/material/styles";
import type {} from "../../src/Themes/ui/Theme";

import { AugmentationName, CompletedProgramName } from "@enums";
import { Player } from "@player";
import { PlayerOwnedAugmentation } from "../../src/Augmentation/PlayerOwnedAugmentation";
import { resetDarknetFlags, setDarknetFlag } from "../../src/DarkNet/DarknetFeatureFlags";
import { clearDarknet, populateDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { getDarkscapeNavigator } from "../../src/DarkNet/effects/effects";
import {
  getLabyrinthDetails,
  getLabyrinthLocationReport,
  getLabyrinthServerNames,
} from "../../src/DarkNet/effects/labyrinth";
import { DarknetEvents, DarknetState, prestigeDarknetState } from "../../src/DarkNet/models/DarknetStateStore";
import { LabyrinthSummary } from "../../src/DarkNet/ui/LabyrinthSummary";
import { NetworkDisplayWrapper } from "../../src/DarkNet/ui/NetworkDisplayWrapper";
import { drawOnCanvas, getPixelPosition } from "../../src/DarkNet/ui/networkCanvas";
import { ServerDetailsModal } from "../../src/DarkNet/ui/ServerDetailsModal";
import { ServerStatusBox } from "../../src/DarkNet/ui/ServerStatusBox";
import * as darknetNetworkUtils from "../../src/DarkNet/utils/darknetNetworkUtils";
import { getDarknetServerOrThrow } from "../../src/DarkNet/utils/darknetServerUtils";
import { GameCycleEvents } from "../../src/GameCycleEvents";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { NetscriptPorts } from "../../src/NetscriptPort";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import * as AllServersModule from "../../src/Server/AllServers";
import { connectServers, GetServer } from "../../src/Server/AllServers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Settings } from "../../src/Settings/Settings";
import {
  fixDoImportIssue,
  getFirstDarknetServerAdjacentToDarkWeb,
  getWorkerScriptAndNS,
  initGameEnvironment,
  setupBasicTestingEnvironment,
} from "../jest/Utilities";

fixDoImportIssue();

function buildTestTheme() {
  return createTheme({
    colors: {
      hp: Settings.theme.hp,
      money: Settings.theme.money,
      hack: Settings.theme.hack,
      combat: Settings.theme.combat,
      cha: Settings.theme.cha,
      int: Settings.theme.int,
      rep: Settings.theme.rep,
      backgroundprimary: Settings.theme.backgroundprimary,
      backgroundsecondary: Settings.theme.backgroundsecondary,
      button: Settings.theme.button,
      successlight: Settings.theme.successlight,
      success: Settings.theme.success,
      successdark: Settings.theme.successdark,
      white: Settings.theme.white,
      black: Settings.theme.black,
      maplocation: Settings.theme.maplocation,
      disabled: Settings.theme.disabled,
      primary: Settings.theme.primary,
      secondary: Settings.theme.secondary,
      well: Settings.theme.well,
    },
    palette: {
      primary: {
        light: Settings.theme.primarylight,
        main: Settings.theme.primary,
        dark: Settings.theme.primarydark,
      },
      error: {
        light: Settings.theme.errorlight,
        main: Settings.theme.error,
        dark: Settings.theme.errordark,
      },
      warning: {
        light: Settings.theme.warninglight,
        main: Settings.theme.warning,
        dark: Settings.theme.warningdark,
      },
      info: {
        light: Settings.theme.infolight,
        main: Settings.theme.info,
        dark: Settings.theme.infodark,
      },
    },
  });
}

interface MockCanvas2D {
  clearRect: jest.Mock;
  beginPath: jest.Mock;
  moveTo: jest.Mock;
  lineTo: jest.Mock;
  stroke: jest.Mock;
  strokeStyle: string;
  lineWidth: number;
}

function createMockCanvasContext(): MockCanvas2D {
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

describe("Wave R4 (Findings 4.1–4.4) — Darknet UI Perf, Listener Leaks & Dead-PID Resurrection Regressions", () => {
  const mountedContainers: HTMLDivElement[] = [];
  let originalScrollToDescriptor: PropertyDescriptor | undefined;
  let mockCanvasCtx: MockCanvas2D;

  beforeAll(() => {
    initGameEnvironment();
    originalScrollToDescriptor = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTo");
  });

  beforeEach(() => {
    resetDarknetFlags();
    setupBasicTestingEnvironment();
    prestigeDarknetState(true);
    DarknetState.showFullNetwork = false;
    Player.sourceFiles.set(15, 1);
    getDarkscapeNavigator();
    Player.getHomeComputer().programs.push(CompletedProgramName.formulas);
    Player.mults.charisma = 1e10;
    Player.gainCharismaExp(1e100);
    Object.defineProperty(Element.prototype, "scrollTo", {
      value: jest.fn(),
      configurable: true,
      writable: true,
    });
    mockCanvasCtx = createMockCanvasContext();
    jest
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockReturnValue(mockCanvasCtx as unknown as CanvasRenderingContext2D);
  });

  afterEach(() => {
    while (mountedContainers.length > 0) {
      const node = mountedContainers.pop();
      if (node) {
        act(() => {
          ReactDOM.unmountComponentAtNode(node);
        });
        node.remove();
      }
    }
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
    NetscriptPorts.clear();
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
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  function renderInTheme(element: React.ReactElement): HTMLDivElement {
    const host = document.createElement("div");
    document.body.appendChild(host);
    mountedContainers.push(host);
    const theme = buildTestTheme();
    act(() => {
      ReactDOM.render(React.createElement(ThemeProvider, { theme }, element), host);
    });
    return host;
  }

  function unmountContainer(host: HTMLDivElement): void {
    const idx = mountedContainers.indexOf(host);
    if (idx !== -1) {
      mountedContainers.splice(idx, 1);
    }
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
  }

  describe("Bug 4.1 — NetworkDisplayWrapper wheel listener leak & uncancelled throttledZoom timer", () => {
    test("removes the exact wheel event listener from draggableBackground on unmount", () => {
      const addSpy = jest.spyOn(EventTarget.prototype, "addEventListener");
      const removeSpy = jest.spyOn(EventTarget.prototype, "removeEventListener");

      const host = renderInTheme(React.createElement(NetworkDisplayWrapper));
      const addedWheelEntries = addSpy.mock.calls
        .map((call, idx) => ({
          target: addSpy.mock.instances[idx],
          type: call[0],
          listener: call[1],
          options: call[2],
        }))
        .filter((e) => e.type === "wheel" && typeof e.options === "object" && e.options?.passive === false);
      expect(addedWheelEntries.length).toStrictEqual(1);

      unmountContainer(host);

      for (const entry of addedWheelEntries) {
        const removed = removeSpy.mock.calls.some(
          (call, idx) =>
            removeSpy.mock.instances[idx] === entry.target && call[0] === "wheel" && call[1] === entry.listener,
        );
        expect(removed).toStrictEqual(true);
      }
    });
    test("cancels pending lodash throttledZoom trailing timer on unmount", () => {
      jest.useFakeTimers();
      const host = renderInTheme(React.createElement(NetworkDisplayWrapper));
      const dragTarget = host.querySelector("#draggableBackgroundTarget");
      const scrollWrapper = dragTarget?.parentElement;
      expect(scrollWrapper).not.toBeNull();

      if (scrollWrapper) {
        act(() => {
          // Two rapid wheel events arm lodash throttle's trailing 200ms timer
          scrollWrapper.dispatchEvent(new WheelEvent("wheel", { deltaY: 100, bubbles: true }));
          scrollWrapper.dispatchEvent(new WheelEvent("wheel", { deltaY: 100, bubbles: true }));
        });
      }
      expect(jest.getTimerCount()).toBeGreaterThan(0);

      unmountContainer(host);
      expect(jest.getTimerCount()).toStrictEqual(0);
    });
  });

  describe("Bug 4.2 — pointerup redraw storm, 2x duplicate canvas edge draws, redundant graph builds & ServerStatusBox memo", () => {
    test("pointerup on draggableBackgroundTarget does NOT emit DarknetEvents or trigger a 72MP canvas redraw", () => {
      const host = renderInTheme(React.createElement(NetworkDisplayWrapper));
      const dragTarget = host.querySelector("#draggableBackgroundTarget");
      const scrollWrapper = dragTarget?.parentElement as (HTMLElement & { releasePointerCapture?: jest.Mock }) | null;
      expect(dragTarget).not.toBeNull();
      expect(scrollWrapper).not.toBeNull();
      if (scrollWrapper) {
        scrollWrapper.releasePointerCapture = jest.fn();
      }

      const eventListener = jest.fn();
      const unsub = DarknetEvents.subscribe(eventListener);
      try {
        mockCanvasCtx.clearRect.mockClear();
        if (dragTarget) {
          act(() => {
            dragTarget.dispatchEvent(new MouseEvent("pointerup", { bubbles: true }));
          });
        }
        expect(eventListener).not.toHaveBeenCalled();
        expect(mockCanvasCtx.clearRect).not.toHaveBeenCalled();
      } finally {
        unsub();
      }
    });

    test("drawOnCanvas deduplicates symmetric undirected grid edges (1x instead of 2x) while preserving asymmetric one-way edges", () => {
      const darkweb = getDarknetServerOrThrow(SpecialServers.DarkWeb);
      const movable = darknetNetworkUtils.getAllMovableDarknetServers();
      expect(movable.length).toBeGreaterThanOrEqual(3);
      const [r1, r2, target] = movable;

      for (const row of DarknetState.Network) {
        row.fill(null);
      }
      r1.depth = 0;
      r1.leftOffset = 0;
      r2.depth = 0;
      r2.leftOffset = 1;
      target.depth = 0;
      target.leftOffset = 2;
      DarknetState.Network[0][0] = r1;
      DarknetState.Network[0][1] = r2;
      DarknetState.Network[0][2] = target;

      darkweb.hasAdminRights = true;
      darkweb.serversOnNetwork = [r1.hostname];
      r1.hasAdminRights = true;
      r1.serversOnNetwork = [darkweb.hostname, r2.hostname];
      r2.hasAdminRights = true;
      r2.serversOnNetwork = [r1.hostname, target.hostname];
      target.hasAdminRights = true;
      target.serversOnNetwork = [r2.hostname];

      const strokes: Array<{ startLeft: number; startTop: number; endLeft: number; endTop: number }> = [];
      let sx = 0;
      let sy = 0;
      let ex = 0;
      let ey = 0;
      const ctx = {
        clearRect: jest.fn(),
        beginPath: jest.fn(),
        moveTo: jest.fn((x: number, y: number) => {
          sx = x;
          sy = y;
        }),
        lineTo: jest.fn((x: number, y: number) => {
          ex = x;
          ey = y;
        }),
        stroke: jest.fn(() => {
          strokes.push({ startLeft: sx, startTop: sy, endLeft: ex, endTop: ey });
        }),
        strokeStyle: "",
        lineWidth: 1,
      };
      const canvas = document.createElement("canvas");
      canvas.width = 1000;
      canvas.height = 1000;
      jest.spyOn(canvas, "getContext").mockReturnValue(ctx as unknown as CanvasRenderingContext2D);

      // 3 undirected edges: (r1, darkweb), {r1, r2}, {r2, target} -> must draw exactly 3 strokes (not 5!)
      drawOnCanvas(canvas, 5, 10);
      expect(strokes.length).toStrictEqual(3);

      // Asymmetric one-way edge: r2 -> target ONLY (target does NOT list r2) must still be drawn
      strokes.length = 0;
      target.serversOnNetwork = [];
      drawOnCanvas(canvas, 5, 10);
      expect(strokes.length).toStrictEqual(3);
      const r2Pos = getPixelPosition(r2, true);
      const targetPos = getPixelPosition(target, true);
      expect(
        strokes.some(
          (s) =>
            (s.startLeft === r2Pos.left &&
              s.startTop === r2Pos.top &&
              s.endLeft === targetPos.left &&
              s.endTop === targetPos.top) ||
            (s.startLeft === targetPos.left &&
              s.startTop === targetPos.top &&
              s.endLeft === r2Pos.left &&
              s.endTop === r2Pos.top),
        ),
      ).toStrictEqual(true);
    });

    test("NetworkDisplayWrapper performs at most 1 GetAllServers scan per render when both Signal Relay and Diagnostics flags are enabled with instability > 0", () => {
      const r1Host = getFirstDarknetServerAdjacentToDarkWeb();
      const r1 = getDarknetServerOrThrow(r1Host);
      r1.hasAdminRights = true;
      r1.hasStasisLink = true;

      // Force instability > 0 by freezing another movable server so the instability tooltip path also runs
      const frozenTarget = darknetNetworkUtils.getAllMovableDarknetServers().find((s) => s.hostname !== r1.hostname);
      expect(frozenTarget).toBeDefined();
      if (frozenTarget) {
        frozenTarget.maxRam = 0;
      }

      setDarknetFlag("darknetSignalRelay", true);
      setDarknetFlag("darknetDiagnostics", true);

      const getAllServersSpy = jest.spyOn(AllServersModule, "GetAllServers");
      const buildNodeMapSpy = jest.spyOn(darknetNetworkUtils, "buildDarknetTopologyNodeMap");
      const host = renderInTheme(React.createElement(NetworkDisplayWrapper));

      // Clear mount + initial updateDisplay calls, then trigger ZoomIn (memoized -> 0 scans) and DarknetEvents.emit() (1 header nodeMap scan)
      getAllServersSpy.mockClear();
      buildNodeMapSpy.mockClear();
      const zoomInBtn = Array.from(host.querySelectorAll("button")).find((btn) =>
        btn.querySelector('[data-testid="ZoomInIcon"]'),
      );
      expect(zoomInBtn).toBeDefined();
      if (zoomInBtn) {
        act(() => {
          zoomInBtn.click();
        });
      }
      expect(getAllServersSpy).toHaveBeenCalledTimes(0);
      expect(buildNodeMapSpy).toHaveBeenCalledTimes(0);

      act(() => {
        DarknetEvents.emit();
      });
      // NetworkDisplayWrapper shares strictly 1 nodeMap scan across instability + Signal Relay + Diagnostics
      expect(buildNodeMapSpy).toHaveBeenCalledTimes(1);
      // Total GetAllServers calls = 1 (canvas relay backbone redraw) + 1 (header shared nodeMap)
      expect(getAllServersSpy).toHaveBeenCalledTimes(2);
    });

    test("ServerStatusBox is wrapped in React.memo and still updates on DarknetEvents.emit() after server mutation", () => {
      // React.memo components expose $$typeof === Symbol.for("react.memo")
      expect((ServerStatusBox as unknown as { $$typeof?: symbol }).$$typeof).toStrictEqual(Symbol.for("react.memo"));

      const r1Host = getFirstDarknetServerAdjacentToDarkWeb();
      const r1 = getDarknetServerOrThrow(r1Host);
      r1.hasAdminRights = false;

      const host = renderInTheme(React.createElement(NetworkDisplayWrapper));
      expect(host.textContent).toContain("[ auth required ]");

      // Mutate server and emit DarknetEvents -> memoized ServerStatusBox MUST reflect the update
      r1.hasAdminRights = true;
      act(() => {
        DarknetEvents.emit();
      });
      const r1Button = Array.from(host.querySelectorAll("button")).find((btn) =>
        btn.textContent?.includes(r1.hostname),
      );
      expect(r1Button?.textContent).not.toContain("[ auth required ]");
    });
  });

  describe("Bug 4.3 — ServerDetailsModal 5Hz GameCycleEvents recomputation storm", () => {
    test("computes Signal Relay bonus once across 10 idle GameCycleEvents ticks and recomputes when DarknetEvents signals a topology change", () => {
      const r1Host = getFirstDarknetServerAdjacentToDarkWeb();
      const r1 = getDarknetServerOrThrow(r1Host);
      r1.hasAdminRights = true;
      r1.hasStasisLink = true;
      setDarknetFlag("darknetSignalRelay", true);

      const relaySpy = jest.spyOn(darknetNetworkUtils, "computeDarknetSignalRelayBonus");

      renderInTheme(
        React.createElement(ServerDetailsModal, {
          open: true,
          onClose: jest.fn(),
          server: r1,
          classes: {},
        }),
      );
      expect(relaySpy).toHaveBeenCalledTimes(1);
      expect(document.body.textContent).toContain("Signal Relay: depth 1 (-6.5% auth time)");

      // 10 idle 5Hz game cycle ticks -> zero topology change -> MUST NOT rebuild graph/BFS!
      for (let i = 0; i < 10; i++) {
        act(() => {
          GameCycleEvents.emit();
        });
      }
      expect(relaySpy).toHaveBeenCalledTimes(1);

      // Now add a second relay anchor in the chain and emit DarknetEvents -> MUST recompute!
      const r2 = darknetNetworkUtils.getAllMovableDarknetServers().find((s) => s.hostname !== r1.hostname);
      expect(r2).toBeDefined();
      if (r2) {
        r2.hasAdminRights = true;
        r2.hasStasisLink = true;
        connectServers(r1, r2);
      }
      act(() => {
        DarknetEvents.emit();
      });
      expect(relaySpy).toHaveBeenCalledTimes(2);
      expect(document.body.textContent).toContain("Signal Relay: depth 2");
    });
  });

  describe("Bug 4.4 — LabyrinthSummary dead-PID resurrection, render-time setState & double 5Hz subscription", () => {
    test("killing a watched labyrinth script removes its PID permanently from DarknetState.labLocations without resurrection", () => {
      const lab = getLabyrinthDetails().lab;
      if (!lab) {
        throw new Error("Expected labyrinth server to exist");
      }
      lab.hasAdminRights = false;

      const movable = darknetNetworkUtils.getAllMovableDarknetServers();
      expect(movable.length).toBeGreaterThanOrEqual(1);
      const scriptHost = movable[0];
      connectServers(scriptHost, lab);

      const { ws } = getWorkerScriptAndNS(scriptHost.hostname);
      workerScripts.set(ws.pid, ws);
      DarknetState.labLocations[ws.pid] = [3, 3];

      try {
        renderInTheme(
          React.createElement(ServerDetailsModal, {
            open: true,
            onClose: jest.fn(),
            server: lab,
            classes: {},
          }),
        );

        // Select the running script's PID in LabyrinthSummary's perspective dropdown
        const selectTrigger = document.body.querySelector('[role="combobox"]');
        expect(selectTrigger).not.toBeNull();
        if (selectTrigger) {
          act(() => {
            selectTrigger.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
          });
          const pidOption = Array.from(document.body.querySelectorAll('li[role="option"]')).find((el) =>
            el.textContent?.includes(`PID ${ws.pid}:`),
          );
          expect(pidOption).toBeDefined();
          if (pidOption) {
            act(() => {
              pidOption.dispatchEvent(new MouseEvent("click", { bubbles: true }));
            });
          }
        }
        expect(document.body.textContent).toContain(`following the progress of pid ${ws.pid}`);

        // Kill the script and advance several 5Hz game cycles
        workerScripts.delete(ws.pid);
        for (let i = 0; i < 3; i++) {
          act(() => {
            GameCycleEvents.emit();
          });
        }

        // Dead PID MUST stay deleted and MUST NOT be resurrected by getLocationStatusString()!
        expect(Object.hasOwn(DarknetState.labLocations, String(ws.pid))).toStrictEqual(false);
        expect(DarknetState.labLocations[ws.pid]).toBeUndefined();
        expect(document.body.textContent).not.toContain(`following the progress of pid ${ws.pid}`);

        // Read-only getLabyrinthLocationReport(pid, false) must never mutate DarknetState.labLocations either
        const report = getLabyrinthLocationReport(ws.pid, false);
        expect(report.success).toStrictEqual(true);
        expect(report.coords).toStrictEqual([1, 1]);
        expect(Object.hasOwn(DarknetState.labLocations, String(ws.pid))).toStrictEqual(false);
      } finally {
        workerScripts.delete(ws.pid);
      }
    });

    test("non-manual LabyrinthSummary auto-selects active PID via effect (zero render-time setState warning) and avoids double GameCycleEvents subscriptions inside ServerDetailsModal", () => {
      const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      const subscribeSpy = jest.spyOn(GameCycleEvents, "subscribe");

      // Switch to non-manual labyrinth (MercilessLab)
      Player.augmentations.push(
        new PlayerOwnedAugmentation(AugmentationName.TheBrokenWings),
        new PlayerOwnedAugmentation(AugmentationName.TheBoots),
      );
      clearDarknet();
      populateDarknet();
      const labDetails = getLabyrinthDetails();
      expect(labDetails.manual).toStrictEqual(false);
      const lab = labDetails.lab;
      if (!lab) {
        throw new Error("Expected non-manual labyrinth server");
      }
      lab.hasAdminRights = false;

      const movable = darknetNetworkUtils.getAllMovableDarknetServers();
      expect(movable.length).toBeGreaterThanOrEqual(1);
      const scriptHost = movable[0];
      connectServers(scriptHost, lab);
      const { ws } = getWorkerScriptAndNS(scriptHost.hostname);
      workerScripts.set(ws.pid, ws);
      DarknetState.labLocations[ws.pid] = [1, 1];

      try {
        subscribeSpy.mockClear();
        renderInTheme(
          React.createElement(ServerDetailsModal, {
            open: true,
            onClose: jest.fn(),
            server: lab,
            classes: {},
          }),
        );

        // Only ServerDetailsModal subscribes to GameCycleEvents (NOT duplicated in LabyrinthSummary!)
        expect(subscribeSpy).toHaveBeenCalledTimes(1);

        // No React render-time setState warnings emitted
        const renderWarnings = consoleErrorSpy.mock.calls.filter((args) =>
          args.some((a) => typeof a === "string" && a.includes("Cannot update a component")),
        );
        expect(renderWarnings).toStrictEqual([]);

        // Standalone LabyrinthSummary with empty labLocations on non-manual lab renders "(No scripts found)" without NaN
        workerScripts.delete(ws.pid);
        DarknetState.labLocations = {};
        const standalone = renderInTheme(React.createElement(LabyrinthSummary, { isAuthenticating: false }));
        expect(standalone.textContent).toContain("(No scripts found)");
        expect(standalone.textContent).not.toContain("NaN");
      } finally {
        workerScripts.delete(ws.pid);
      }
    });
  });
});
