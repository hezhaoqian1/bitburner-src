import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { createTheme, ThemeProvider } from "@mui/material/styles";
import type {} from "../../src/Themes/ui/Theme";

import { CompletedProgramName } from "@enums";
import { Player } from "@player";
import * as DarknetStateApi from "../../src/DarkNet/api/DarknetStateApi";
import { isDarknetFlagEnabled, resetDarknetFlags, setDarknetFlag } from "../../src/DarkNet/DarknetFeatureFlags";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { getDarkscapeNavigator } from "../../src/DarkNet/effects/effects";
import { getLabyrinthServerNames } from "../../src/DarkNet/effects/labyrinth";
import {
  DarknetEvents,
  DarknetState,
  notifyDarknetStateChanged,
  prestigeDarknetState,
} from "../../src/DarkNet/models/DarknetStateStore";
import { NetworkDisplayWrapper } from "../../src/DarkNet/ui/NetworkDisplayWrapper";
import { drawOnCanvas, getPixelPosition } from "../../src/DarkNet/ui/networkCanvas";
import { ServerDetailsModal } from "../../src/DarkNet/ui/ServerDetailsModal";
import * as darknetNetworkUtils from "../../src/DarkNet/utils/darknetNetworkUtils";
import * as darknetPathfinding from "../../src/DarkNet/utils/darknetPathfinding";
import {
  formatDarknetServerRelayDetail,
  formatDarknetSignalRelayHeader,
  formatDarknetTopologyHealthHeader,
  getDarknetSignalRelayBackboneHostsInGraph,
  isDarknetSignalRelayEdge,
  type DarknetSignalRelayBonus,
  type DarknetTopologyHealthSnapshot,
  type DarknetTopologyNode,
} from "../../src/DarkNet/utils/darknetPathfinding";
import { getDarknetServerOrThrow } from "../../src/DarkNet/utils/darknetServerUtils";
import { DarknetDev } from "../../src/DevMenu/ui/DarknetDev";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { NetscriptPorts } from "../../src/NetscriptPort";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { connectServers, GetServer } from "../../src/Server/AllServers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Settings } from "../../src/Settings/Settings";
import { AutoExpandContext } from "../../src/ui/AutoExpand/AutoExpandContext";
import {
  fixDoImportIssue,
  getFirstDarknetServerAdjacentToDarkWeb,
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

function createMockCanvasContext(): CanvasRenderingContext2D {
  return {
    clearRect: jest.fn(),
    beginPath: jest.fn(),
    moveTo: jest.fn(),
    lineTo: jest.fn(),
    stroke: jest.fn(),
    strokeStyle: "",
  } as unknown as CanvasRenderingContext2D;
}

function makeHealthSnapshot(overrides: Partial<DarknetTopologyHealthSnapshot> = {}): DarknetTopologyHealthSnapshot {
  return {
    totalDarknetServers: 10,
    movableServers: 8,
    authenticatedServers: 3,
    stasisLinkedServers: 1,
    backdooredServers: 0,
    frozenServers: 0,
    islandHostnames: [],
    danglingEdgeCount: 0,
    selfLoopCount: 0,
    maxReachableDepthFromDarkweb: 4,
    labyrinthReachable: true,
    labyrinthShortestHops: 4,
    ...overrides,
  };
}

function makeRelayBonus(overrides: Partial<DarknetSignalRelayBonus> = {}): DarknetSignalRelayBonus {
  return {
    active: true,
    relayHops: 1,
    relayBackboneSize: 1,
    authTimeMult: 1 - 0.25 * (1 - 1 / 1.35),
    timeoutReductionMult: 1 - 0.4 * (1 - 1 / 1.35),
    ...overrides,
  };
}

describe("Darknet PR-D7 — Pure UI Formatters, Guarded Telemetry UI & DevMenu Flag Toggles", () => {
  const mountedContainers: HTMLDivElement[] = [];
  let originalScrollToDescriptor: PropertyDescriptor | undefined;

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
    jest.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(createMockCanvasContext());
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

  describe("Pure 0-SCC UI formatters (darknetPathfinding.ts)", () => {
    test("formatDarknetSignalRelayHeader handles inactive, zero/non-finite backbone, singular/plural, and NaN/out-of-range clamping", () => {
      expect(formatDarknetSignalRelayHeader(makeRelayBonus({ active: false, relayBackboneSize: 3 }))).toBeNull();
      expect(formatDarknetSignalRelayHeader(makeRelayBonus({ relayBackboneSize: 0 }))).toBeNull();
      expect(formatDarknetSignalRelayHeader(makeRelayBonus({ relayBackboneSize: -2 }))).toBeNull();
      expect(formatDarknetSignalRelayHeader(makeRelayBonus({ relayBackboneSize: 0.5 }))).toBeNull();
      expect(formatDarknetSignalRelayHeader(makeRelayBonus({ relayBackboneSize: Number.NaN }))).toBeNull();
      expect(
        formatDarknetSignalRelayHeader(makeRelayBonus({ relayBackboneSize: Number.POSITIVE_INFINITY })),
      ).toBeNull();
      expect(
        formatDarknetSignalRelayHeader(makeRelayBonus({ relayBackboneSize: Number.NEGATIVE_INFINITY })),
      ).toBeNull();

      expect(formatDarknetSignalRelayHeader(makeRelayBonus())).toStrictEqual("(Relay: 1 node, -10.4% timeout)");
      expect(
        formatDarknetSignalRelayHeader(makeRelayBonus({ relayBackboneSize: 3, timeoutReductionMult: 0.8 })),
      ).toStrictEqual("(Relay: 3 nodes, -20.0% timeout)");

      // NaN & out-of-range clamping safety
      expect(
        formatDarknetSignalRelayHeader(makeRelayBonus({ relayBackboneSize: 2, timeoutReductionMult: Number.NaN })),
      ).toStrictEqual("(Relay: 2 nodes, -0.0% timeout)");
      expect(
        formatDarknetSignalRelayHeader(
          makeRelayBonus({ relayBackboneSize: 2, timeoutReductionMult: Number.POSITIVE_INFINITY }),
        ),
      ).toStrictEqual("(Relay: 2 nodes, -0.0% timeout)");
      expect(
        formatDarknetSignalRelayHeader(makeRelayBonus({ relayBackboneSize: 2, timeoutReductionMult: 1.5 })),
      ).toStrictEqual("(Relay: 2 nodes, -0.0% timeout)");
      expect(
        formatDarknetSignalRelayHeader(makeRelayBonus({ relayBackboneSize: 2, timeoutReductionMult: -0.5 })),
      ).toStrictEqual("(Relay: 2 nodes, -100.0% timeout)");
    });

    test("formatDarknetServerRelayDetail handles inactive, zero/non-finite hops, depth formatting, and NaN/out-of-range clamping", () => {
      expect(formatDarknetServerRelayDetail(makeRelayBonus({ active: false, relayHops: 2 }))).toBeNull();
      expect(formatDarknetServerRelayDetail(makeRelayBonus({ relayHops: 0 }))).toBeNull();
      expect(formatDarknetServerRelayDetail(makeRelayBonus({ relayHops: -1 }))).toBeNull();
      expect(formatDarknetServerRelayDetail(makeRelayBonus({ relayHops: 0.5 }))).toBeNull();
      expect(formatDarknetServerRelayDetail(makeRelayBonus({ relayHops: Number.NaN }))).toBeNull();
      expect(formatDarknetServerRelayDetail(makeRelayBonus({ relayHops: Number.POSITIVE_INFINITY }))).toBeNull();

      expect(formatDarknetServerRelayDetail(makeRelayBonus())).toStrictEqual("Signal Relay: depth 1 (-6.5% auth time)");
      expect(formatDarknetServerRelayDetail(makeRelayBonus({ relayHops: 3, authTimeMult: 0.85 }))).toStrictEqual(
        "Signal Relay: depth 3 (-15.0% auth time)",
      );

      // NaN & out-of-range clamping safety
      expect(formatDarknetServerRelayDetail(makeRelayBonus({ relayHops: 2, authTimeMult: Number.NaN }))).toStrictEqual(
        "Signal Relay: depth 2 (-0.0% auth time)",
      );
      expect(formatDarknetServerRelayDetail(makeRelayBonus({ relayHops: 2, authTimeMult: 1.4 }))).toStrictEqual(
        "Signal Relay: depth 2 (-0.0% auth time)",
      );
      expect(formatDarknetServerRelayDetail(makeRelayBonus({ relayHops: 2, authTimeMult: -0.25 }))).toStrictEqual(
        "Signal Relay: depth 2 (-100.0% auth time)",
      );
    });

    test("formatDarknetTopologyHealthHeader formats singular/plural islands, reachable/unreachable lab, and non-finite guards", () => {
      expect(
        formatDarknetTopologyHealthHeader(
          makeHealthSnapshot({
            authenticatedServers: 3,
            totalDarknetServers: 10,
            islandHostnames: ["iso-1"],
            labyrinthReachable: true,
            labyrinthShortestHops: 4,
          }),
        ),
      ).toStrictEqual("(Health: 3/10 authed, 1 island, Lab: 4 hops)");

      expect(
        formatDarknetTopologyHealthHeader(
          makeHealthSnapshot({
            authenticatedServers: 0,
            totalDarknetServers: 12,
            islandHostnames: [],
            labyrinthReachable: false,
            labyrinthShortestHops: null,
          }),
        ),
      ).toStrictEqual("(Health: 0/12 authed, 0 islands, Lab: unreachable)");

      expect(
        formatDarknetTopologyHealthHeader(
          makeHealthSnapshot({
            authenticatedServers: 5,
            totalDarknetServers: 12,
            islandHostnames: ["iso-1", "iso-2"],
            labyrinthReachable: true,
            labyrinthShortestHops: null,
          }),
        ),
      ).toStrictEqual("(Health: 5/12 authed, 2 islands, Lab: unreachable)");

      // NaN & negative guards
      expect(
        formatDarknetTopologyHealthHeader(
          makeHealthSnapshot({
            authenticatedServers: Number.NaN,
            totalDarknetServers: -5,
            islandHostnames: [],
            labyrinthReachable: true,
            labyrinthShortestHops: Number.NaN,
          }),
        ),
      ).toStrictEqual("(Health: 0/0 authed, 0 islands, Lab: unreachable)");

      expect(
        formatDarknetTopologyHealthHeader(
          makeHealthSnapshot({
            labyrinthReachable: true,
            labyrinthShortestHops: -1,
          }),
        ),
      ).toStrictEqual("(Health: 3/10 authed, 0 islands, Lab: unreachable)");
    });
  });

  describe("notifyDarknetStateChanged state event helper", () => {
    test("DarknetStateApi re-exports exact notifyDarknetStateChanged symbol and triggers DarknetEvents subscribers", () => {
      expect(DarknetStateApi.notifyDarknetStateChanged).toBe(notifyDarknetStateChanged);

      const listener = jest.fn();
      const unsub = DarknetEvents.subscribe(listener);
      try {
        DarknetStateApi.notifyDarknetStateChanged();
        expect(listener).toHaveBeenCalledTimes(1);
        notifyDarknetStateChanged();
        expect(listener).toHaveBeenCalledTimes(2);
      } finally {
        unsub();
      }
      notifyDarknetStateChanged();
      expect(listener).toHaveBeenCalledTimes(2);
    });
  });

  describe("NetworkDisplayWrapper guarded header telemetry", () => {
    test("when flags are OFF (default), renders 0 Relay/Health markers, adds 0 DOM nodes, and calls neither analyzer", () => {
      const relaySpy = jest.spyOn(darknetNetworkUtils, "computeDarknetSignalRelayBonus");
      const healthSpy = jest.spyOn(darknetNetworkUtils, "analyzeDarknetTopologyHealth");

      const r1Host = getFirstDarknetServerAdjacentToDarkWeb();
      const r1 = getDarknetServerOrThrow(r1Host);
      r1.hasAdminRights = true;
      r1.hasStasisLink = true;

      const host = renderInTheme(React.createElement(NetworkDisplayWrapper));
      const heading = host.querySelector("h5");
      expect(heading).not.toBeNull();
      expect(heading?.textContent).toStrictEqual("Dark Net");
      expect(heading?.children.length).toStrictEqual(0);
      expect(host.textContent).not.toContain("(Relay:");
      expect(host.textContent).not.toContain("(Health:");
      expect(relaySpy).not.toHaveBeenCalled();
      expect(healthSpy).not.toHaveBeenCalled();
    });

    test("when darknetSignalRelay is ON with active darkweb -> r1 (authed+stasis) chain, renders exact Relay badge and skips diagnostics analyzer", () => {
      const relaySpy = jest.spyOn(darknetNetworkUtils, "computeDarknetSignalRelayBonus");
      const healthSpy = jest.spyOn(darknetNetworkUtils, "analyzeDarknetTopologyHealth");

      const r1Host = getFirstDarknetServerAdjacentToDarkWeb();
      const r1 = getDarknetServerOrThrow(r1Host);
      r1.hasAdminRights = true;
      r1.hasStasisLink = true;

      setDarknetFlag("darknetSignalRelay", true);

      const host = renderInTheme(React.createElement(NetworkDisplayWrapper));
      const heading = host.querySelector("h5");
      expect(heading?.textContent).toContain("(Relay: 1 node, -10.4% timeout)");
      expect(heading?.textContent).not.toContain("(Health:");
      expect(heading?.children.length).toStrictEqual(1);
      expect(relaySpy).toHaveBeenCalled();
      expect(healthSpy).not.toHaveBeenCalled();
    });

    test("when darknetSignalRelay is ON with NO active relay backbone, renders 0 extra header nodes", () => {
      const relaySpy = jest.spyOn(darknetNetworkUtils, "computeDarknetSignalRelayBonus");
      setDarknetFlag("darknetSignalRelay", true);

      const host = renderInTheme(React.createElement(NetworkDisplayWrapper));
      const heading = host.querySelector("h5");
      expect(heading?.textContent).toStrictEqual("Dark Net");
      expect(heading?.children.length).toStrictEqual(0);
      expect(relaySpy).toHaveBeenCalled();
    });

    test("when darknetDiagnostics is ON, renders exact Health badge and skips signal relay analyzer", () => {
      const relaySpy = jest.spyOn(darknetNetworkUtils, "computeDarknetSignalRelayBonus");
      const healthSpy = jest.spyOn(darknetNetworkUtils, "analyzeDarknetTopologyHealth");

      setDarknetFlag("darknetDiagnostics", true);
      const expectedHealthText = formatDarknetTopologyHealthHeader(darknetNetworkUtils.analyzeDarknetTopologyHealth());
      healthSpy.mockClear();

      const host = renderInTheme(React.createElement(NetworkDisplayWrapper));
      const heading = host.querySelector("h5");
      expect(heading?.textContent).toContain(expectedHealthText);
      expect(heading?.textContent).not.toContain("(Relay:");
      expect(heading?.children.length).toStrictEqual(1);
      expect(healthSpy).toHaveBeenCalled();
      expect(relaySpy).not.toHaveBeenCalled();
    });

    test("during webstorm (mutationLock active), header telemetry formatters and diagnostics analyzer are skipped even when both flags are ON", () => {
      const healthSpy = jest.spyOn(darknetNetworkUtils, "analyzeDarknetTopologyHealth");
      const relayFmtSpy = jest.spyOn(darknetPathfinding, "formatDarknetSignalRelayHeader");
      const healthFmtSpy = jest.spyOn(darknetPathfinding, "formatDarknetTopologyHealthHeader");

      setDarknetFlag("darknetSignalRelay", true);
      setDarknetFlag("darknetDiagnostics", true);
      DarknetState.mutationLock = () => {
        DarknetState.mutationLock = null;
      };

      const host = renderInTheme(React.createElement(NetworkDisplayWrapper));
      const heading = host.querySelector("h5");
      expect(heading?.textContent).toStrictEqual("[WEBSTORM WARNING]");
      expect(host.textContent).not.toContain("(Relay:");
      expect(host.textContent).not.toContain("(Health:");
      expect(healthSpy).not.toHaveBeenCalled();
      expect(relayFmtSpy).not.toHaveBeenCalled();
      expect(healthFmtSpy).not.toHaveBeenCalled();
    });
  });

  describe("ServerDetailsModal guarded per-server Signal Relay detail", () => {
    test("flag OFF renders 0 Signal Relay lines and does not call computeDarknetSignalRelayBonus", () => {
      const relaySpy = jest.spyOn(darknetNetworkUtils, "computeDarknetSignalRelayBonus");
      const r1Host = getFirstDarknetServerAdjacentToDarkWeb();
      const r1 = getDarknetServerOrThrow(r1Host);
      r1.hasAdminRights = true;
      r1.hasStasisLink = true;

      renderInTheme(
        React.createElement(ServerDetailsModal, {
          open: true,
          onClose: jest.fn(),
          server: r1,
          classes: {},
        }),
      );

      expect(document.body.textContent).toContain(`Model: ${r1.modelId}`);
      expect(document.body.textContent).not.toContain("Signal Relay:");
      expect(relaySpy).not.toHaveBeenCalled();
    });

    test("flag ON renders Signal Relay depth & auth speed reduction for rooted active anchor and adjacent rooted peer, and omits for unauthenticated or isolated servers", () => {
      const relaySpy = jest.spyOn(darknetNetworkUtils, "computeDarknetSignalRelayBonus");
      const r1Host = getFirstDarknetServerAdjacentToDarkWeb();
      const r1 = getDarknetServerOrThrow(r1Host);
      const movable = darknetNetworkUtils.getAllMovableDarknetServers().filter((s) => s.hostname !== r1.hostname);
      expect(movable.length).toBeGreaterThanOrEqual(2);
      const r2 = movable[0];
      const isolated = movable[1];

      // Disconnect isolated completely so it has no relay neighbors
      isolated.serversOnNetwork = [];
      isolated.hasAdminRights = true;
      isolated.hasStasisLink = false;
      isolated.backdoorInstalled = false;

      // Build chain: darkweb -> r1 (authed+stasis) -> r2 (authed, non-stasis)
      r1.hasAdminRights = true;
      r1.hasStasisLink = true;
      r2.hasAdminRights = true;
      r2.hasStasisLink = false;
      connectServers(r1, r2);

      setDarknetFlag("darknetSignalRelay", true);

      // 1. Active anchor r1 (depth 1)
      const host1 = renderInTheme(
        React.createElement(ServerDetailsModal, {
          open: true,
          onClose: jest.fn(),
          server: r1,
          classes: {},
        }),
      );
      expect(relaySpy).toHaveBeenCalledWith(r1.hostname);
      expect(document.body.textContent).toContain("Signal Relay: depth 1 (-6.5% auth time)");
      act(() => {
        ReactDOM.unmountComponentAtNode(host1);
      });
      host1.remove();
      mountedContainers.pop();

      // 2. Adjacent rooted server r2 (inherits neighbor depth 1)
      relaySpy.mockClear();
      const host2 = renderInTheme(
        React.createElement(ServerDetailsModal, {
          open: true,
          onClose: jest.fn(),
          server: r2,
          classes: {},
        }),
      );
      expect(relaySpy).toHaveBeenCalledWith(r2.hostname);
      expect(document.body.textContent).toContain("Signal Relay: depth 1 (-6.5% auth time)");
      act(() => {
        ReactDOM.unmountComponentAtNode(host2);
      });
      host2.remove();
      mountedContainers.pop();

      // 3. Isolated rooted server (relayHops === 0 -> renders no Signal Relay line)
      relaySpy.mockClear();
      const host3 = renderInTheme(
        React.createElement(ServerDetailsModal, {
          open: true,
          onClose: jest.fn(),
          server: isolated,
          classes: {},
        }),
      );
      expect(relaySpy).toHaveBeenCalledWith(isolated.hostname);
      expect(document.body.textContent).toContain(`Model: ${isolated.modelId}`);
      expect(document.body.textContent).not.toContain("Signal Relay:");
      act(() => {
        ReactDOM.unmountComponentAtNode(host3);
      });
      host3.remove();
      mountedContainers.pop();

      // 4. Unauthenticated server -> computeDarknetSignalRelayBonus is NOT called at all
      r1.hasAdminRights = false;
      relaySpy.mockClear();
      renderInTheme(
        React.createElement(ServerDetailsModal, {
          open: true,
          onClose: jest.fn(),
          server: r1,
          classes: {},
        }),
      );
      expect(relaySpy).not.toHaveBeenCalled();
      expect(document.body.textContent).not.toContain("Signal Relay:");
    });
  });

  describe("DarknetDev experimental flag switches & live Darknet view synchronization", () => {
    test("renders both experimental switches OFF by default, toggles flags with DarknetEvents notifications, and updates mounted NetworkDisplayWrapper live", () => {
      const r1Host = getFirstDarknetServerAdjacentToDarkWeb();
      const r1 = getDarknetServerOrThrow(r1Host);
      r1.hasAdminRights = true;
      r1.hasStasisLink = true;

      const autoExpandValue = {
        data: { DEVMENU_DarknetDev: true },
        set: jest.fn(),
      };

      // Mount DarknetDev and NetworkDisplayWrapper together to verify live reactivity
      const devHost = renderInTheme(
        React.createElement(AutoExpandContext.Provider, { value: autoExpandValue }, React.createElement(DarknetDev)),
      );
      expect(devHost.textContent).toContain("Show Full Network");
      expect(devHost.textContent).toContain("Experimental: Signal Relay Chain");
      expect(devHost.textContent).toContain("Experimental: Topology Diagnostics");
      const netHost = renderInTheme(React.createElement(NetworkDisplayWrapper));

      const checkboxes = Array.from(devHost.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'));
      expect(checkboxes.length).toStrictEqual(3);
      const [showFullCheckbox, signalRelayCheckbox, diagnosticsCheckbox] = checkboxes;
      expect(showFullCheckbox.checked).toStrictEqual(false);
      expect(signalRelayCheckbox.checked).toStrictEqual(false);
      expect(diagnosticsCheckbox.checked).toStrictEqual(false);
      expect(isDarknetFlagEnabled("darknetSignalRelay")).toStrictEqual(false);
      expect(isDarknetFlagEnabled("darknetDiagnostics")).toStrictEqual(false);
      expect(netHost.querySelector("h5")?.textContent).toStrictEqual("Dark Net");

      const listener = jest.fn();
      const unsub = DarknetEvents.subscribe(listener);
      try {
        // Toggle Signal Relay ON -> immediate live update in NetworkDisplayWrapper
        act(() => {
          signalRelayCheckbox.click();
        });
        expect(isDarknetFlagEnabled("darknetSignalRelay")).toStrictEqual(true);
        expect(signalRelayCheckbox.checked).toStrictEqual(true);
        expect(listener).toHaveBeenCalledTimes(1);
        expect(netHost.querySelector("h5")?.textContent).toContain("(Relay: 1 node, -10.4% timeout)");
        expect(netHost.querySelector("h5")?.textContent).not.toContain("(Health:");

        // Toggle Topology Diagnostics ON -> both badges live in NetworkDisplayWrapper
        act(() => {
          diagnosticsCheckbox.click();
        });
        expect(isDarknetFlagEnabled("darknetDiagnostics")).toStrictEqual(true);
        expect(diagnosticsCheckbox.checked).toStrictEqual(true);
        expect(listener).toHaveBeenCalledTimes(2);
        expect(netHost.querySelector("h5")?.textContent).toContain("(Relay: 1 node, -10.4% timeout)");
        expect(netHost.querySelector("h5")?.textContent).toContain("(Health:");

        // Toggle both OFF -> both badges disappear live
        act(() => {
          signalRelayCheckbox.click();
          diagnosticsCheckbox.click();
        });
        expect(isDarknetFlagEnabled("darknetSignalRelay")).toStrictEqual(false);
        expect(isDarknetFlagEnabled("darknetDiagnostics")).toStrictEqual(false);
        expect(signalRelayCheckbox.checked).toStrictEqual(false);
        expect(diagnosticsCheckbox.checked).toStrictEqual(false);
        expect(listener).toHaveBeenCalledTimes(4);
        expect(netHost.querySelector("h5")?.textContent).toStrictEqual("Dark Net");
      } finally {
        unsub();
      }
    });
  });

  describe("Signal Relay backbone helpers & networkCanvas edge highlight (PR-D8)", () => {
    function makeNode(hostname: string, overrides: Partial<DarknetTopologyNode> = {}): DarknetTopologyNode {
      return {
        hostname,
        ip: `10.0.0.${hostname.length}`,
        isDarknet: true,
        depth: 0,
        leftOffset: 0,
        maxRam: 32,
        hasAdminRights: true,
        hasStasisLink: false,
        backdoorInstalled: false,
        isStationary: false,
        serversOnNetwork: [],
        ...overrides,
      };
    }

    test("getDarknetSignalRelayBackboneHostsInGraph and isDarknetSignalRelayEdge respect flag gate, relay anchor criteria, and self-loop/empty-set guards", () => {
      const graph = new Map<string, DarknetTopologyNode>([
        [
          SpecialServers.DarkWeb,
          makeNode(SpecialServers.DarkWeb, {
            ip: "10.0.0.1",
            depth: -1,
            isStationary: true,
            serversOnNetwork: ["r1", "plain"],
          }),
        ],
        [
          "r1",
          makeNode("r1", {
            ip: "10.0.0.2",
            hasStasisLink: true,
            serversOnNetwork: [SpecialServers.DarkWeb, "10.0.0.3", "unauth", "frozen"],
          }),
        ],
        [
          "r2",
          makeNode("r2", {
            ip: "10.0.0.3",
            backdoorInstalled: true,
            serversOnNetwork: ["r1", "target"],
          }),
        ],
        [
          "target",
          makeNode("target", {
            ip: "10.0.0.4",
            serversOnNetwork: ["r2"],
          }),
        ],
        [
          "plain",
          makeNode("plain", {
            ip: "10.0.0.5",
            serversOnNetwork: [SpecialServers.DarkWeb, "detached-anchor"],
          }),
        ],
        [
          "detached-anchor",
          makeNode("detached-anchor", {
            ip: "10.0.0.6",
            hasStasisLink: true,
            serversOnNetwork: ["plain"],
          }),
        ],
        [
          "unauth",
          makeNode("unauth", {
            ip: "10.0.0.7",
            hasAdminRights: false,
            hasStasisLink: true,
            serversOnNetwork: ["r1"],
          }),
        ],
        [
          "frozen",
          makeNode("frozen", {
            ip: "10.0.0.8",
            maxRam: 0,
            hasStasisLink: true,
            serversOnNetwork: ["r1"],
          }),
        ],
      ]);

      // Flag OFF -> empty backbone set immediately
      expect(getDarknetSignalRelayBackboneHostsInGraph(graph).size).toStrictEqual(0);
      expect(isDarknetSignalRelayEdge(SpecialServers.DarkWeb, "r1", new Set())).toStrictEqual(false);

      // Flag ON -> resolves darkweb -> r1 (stasis) -> r2 (backdoor via IP) only
      setDarknetFlag("darknetSignalRelay", true);
      const backbone = getDarknetSignalRelayBackboneHostsInGraph(graph);
      expect([...backbone].sort()).toStrictEqual(["r1", "r2"]);

      // Edge classification checks
      expect(isDarknetSignalRelayEdge(SpecialServers.DarkWeb, "r1", backbone)).toStrictEqual(true);
      expect(isDarknetSignalRelayEdge("r1", SpecialServers.DarkWeb, backbone)).toStrictEqual(true);
      expect(isDarknetSignalRelayEdge("r1", "r2", backbone)).toStrictEqual(true);
      expect(isDarknetSignalRelayEdge("r2", "r1", backbone)).toStrictEqual(true);
      expect(isDarknetSignalRelayEdge("r2", "target", backbone)).toStrictEqual(false);
      expect(isDarknetSignalRelayEdge(SpecialServers.DarkWeb, "plain", backbone)).toStrictEqual(false);
      expect(isDarknetSignalRelayEdge("plain", "detached-anchor", backbone)).toStrictEqual(false);
      expect(isDarknetSignalRelayEdge("r1", "r1", backbone)).toStrictEqual(false);
      expect(isDarknetSignalRelayEdge(SpecialServers.DarkWeb, SpecialServers.DarkWeb, backbone)).toStrictEqual(false);
    });

    test("drawOnCanvas skips backbone lookup when OFF, highlights gold/lineWidth=3 backbone edges when ON, reverts when r1 freezes, and always resets lineWidth=1", () => {
      interface RecordedStroke {
        strokeStyle: string;
        lineWidth: number;
        startLeft: number;
        startTop: number;
        endLeft: number;
        endTop: number;
      }

      const darkweb = getDarknetServerOrThrow(SpecialServers.DarkWeb);
      const movable = darknetNetworkUtils.getAllMovableDarknetServers();
      expect(movable.length).toBeGreaterThanOrEqual(3);
      const [r1, r2, target] = movable;

      // Isolate the canvas grid to our exact 3-server chain:
      // darkweb <-> r1 (authed+stasis) <-> r2 (authed+backdoor) <-> target (authed, non-relay)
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
      r1.hasStasisLink = true;
      r1.backdoorInstalled = false;
      r1.maxRam = 32;
      r1.serversOnNetwork = [darkweb.hostname, r2.hostname];

      r2.hasAdminRights = true;
      r2.hasStasisLink = false;
      r2.backdoorInstalled = true;
      r2.maxRam = 32;
      r2.serversOnNetwork = [r1.hostname, target.hostname];

      target.hasAdminRights = true;
      target.hasStasisLink = false;
      target.backdoorInstalled = false;
      target.maxRam = 32;
      target.serversOnNetwork = [r2.hostname];

      const createRecordingCanvas = () => {
        const strokes: RecordedStroke[] = [];
        let curStartLeft = 0;
        let curStartTop = 0;
        let curEndLeft = 0;
        let curEndTop = 0;
        let lineWidthAssignments = 0;
        let internalLineWidth = 1;

        const ctxObj = {
          clearRect: jest.fn(),
          beginPath: jest.fn(),
          moveTo: jest.fn((x: number, y: number) => {
            curStartLeft = x;
            curStartTop = y;
          }),
          lineTo: jest.fn((x: number, y: number) => {
            curEndLeft = x;
            curEndTop = y;
          }),
          stroke: jest.fn(),
          strokeStyle: "",
          get lineWidth(): number {
            return internalLineWidth;
          },
          set lineWidth(val: number) {
            lineWidthAssignments++;
            internalLineWidth = val;
          },
        };
        ctxObj.stroke.mockImplementation(() => {
          strokes.push({
            strokeStyle: ctxObj.strokeStyle,
            lineWidth: internalLineWidth,
            startLeft: curStartLeft,
            startTop: curStartTop,
            endLeft: curEndLeft,
            endTop: curEndTop,
          });
        });

        const canvas = document.createElement("canvas");
        canvas.width = 1000;
        canvas.height = 1000;
        jest.spyOn(canvas, "getContext").mockReturnValue(ctxObj as unknown as CanvasRenderingContext2D);
        return {
          canvas,
          ctxObj,
          strokes,
          getLineWidthAssignments: () => lineWidthAssignments,
        };
      };

      const findEdgeStroke = (
        strokes: readonly RecordedStroke[],
        from: typeof r1,
        to: typeof r1,
      ): RecordedStroke | undefined => {
        const start = getPixelPosition(from, true);
        const end = getPixelPosition(to, true);
        return strokes.find(
          (s) =>
            s.startLeft === start.left && s.startTop === start.top && s.endLeft === end.left && s.endTop === end.top,
        );
      };

      const backboneSpy = jest.spyOn(darknetNetworkUtils, "getDarknetSignalRelayBackboneHosts");

      // 1. Flag OFF -> 0 calls to backbone builder, only green/grey strokes, never gold or lineWidth mutations
      const offRun = createRecordingCanvas();
      drawOnCanvas(offRun.canvas, 5, 10);
      expect(backboneSpy).not.toHaveBeenCalled();
      expect(offRun.strokes.length).toStrictEqual(5);
      expect(offRun.strokes.every((s) => s.strokeStyle === "green" || s.strokeStyle === "grey")).toStrictEqual(true);
      expect(offRun.strokes.some((s) => s.strokeStyle === "gold" || s.lineWidth === 3)).toStrictEqual(false);
      expect(offRun.getLineWidthAssignments()).toStrictEqual(0);

      // 2. Flag ON -> (r1, darkweb), (r1, r2), (r2, r1) are gold + lineWidth=3; (r2, target) & (target, r2) are green + lineWidth=1
      setDarknetFlag("darknetSignalRelay", true);
      const onRun = createRecordingCanvas();
      drawOnCanvas(onRun.canvas, 5, 10);
      expect(backboneSpy).toHaveBeenCalledTimes(1);
      expect(onRun.strokes.length).toStrictEqual(5);

      const r1ToDarkweb = findEdgeStroke(onRun.strokes, r1, darkweb);
      const r1ToR2 = findEdgeStroke(onRun.strokes, r1, r2);
      const r2ToR1 = findEdgeStroke(onRun.strokes, r2, r1);
      const r2ToTarget = findEdgeStroke(onRun.strokes, r2, target);
      const targetToR2 = findEdgeStroke(onRun.strokes, target, r2);

      expect(r1ToDarkweb).toMatchObject({ strokeStyle: "gold", lineWidth: 3 });
      expect(r1ToR2).toMatchObject({ strokeStyle: "gold", lineWidth: 3 });
      expect(r2ToR1).toMatchObject({ strokeStyle: "gold", lineWidth: 3 });
      expect(r2ToTarget).toMatchObject({ strokeStyle: "green", lineWidth: 1 });
      expect(targetToR2).toMatchObject({ strokeStyle: "green", lineWidth: 1 });
      expect(onRun.ctxObj.lineWidth).toStrictEqual(1);

      // 3. Freezing r1 (maxRam = 0) breaks the chain -> ALL edges revert to green + lineWidth=1 and ctx.lineWidth resets to 1
      r1.maxRam = 0;
      const frozenRun = createRecordingCanvas();
      drawOnCanvas(frozenRun.canvas, 5, 10);
      expect(frozenRun.strokes.length).toStrictEqual(5);
      expect(frozenRun.strokes.every((s) => s.strokeStyle === "green" && s.lineWidth === 1)).toStrictEqual(true);
      expect(frozenRun.ctxObj.lineWidth).toStrictEqual(1);

      // 4. Even when the very last stroke drawn is a gold backbone edge (lineWidth=3), drawOnCanvas resets ctx.lineWidth back to 1
      r1.maxRam = 32;
      r1.serversOnNetwork = [darkweb.hostname];
      DarknetState.Network[0][1] = null;
      DarknetState.Network[0][2] = null;
      const singleGoldRun = createRecordingCanvas();
      drawOnCanvas(singleGoldRun.canvas, 5, 10);
      expect(singleGoldRun.strokes.length).toStrictEqual(1);
      expect(singleGoldRun.strokes[0]).toMatchObject({ strokeStyle: "gold", lineWidth: 3 });
      expect(singleGoldRun.ctxObj.lineWidth).toStrictEqual(1);
    });
  });
});
