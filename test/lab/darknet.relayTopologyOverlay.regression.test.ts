import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { createTheme, ThemeProvider } from "@mui/material/styles";
import type {} from "../../src/Themes/ui/Theme";

import { jest } from "@jest/globals";
import { CompletedProgramName } from "@enums";
import { Player } from "@player";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { isDarknetFlagEnabled, resetDarknetFlags, setDarknetFlag } from "../../src/DarkNet/DarknetFeatureFlags";
import { getDarkscapeNavigator } from "../../src/DarkNet/effects/effects";
import { getLabyrinthServerNames } from "../../src/DarkNet/effects/labyrinth";
import { getDarkNetSave } from "../../src/DarkNet/effects/SaveLoad";
import { DarknetEvents, DarknetState, prestigeDarknetState } from "../../src/DarkNet/models/DarknetStateStore";
import { NetworkDisplayWrapper } from "../../src/DarkNet/ui/NetworkDisplayWrapper";
import { drawOnCanvas, getPixelPosition } from "../../src/DarkNet/ui/networkCanvas";
import * as darknetNetworkUtils from "../../src/DarkNet/utils/darknetNetworkUtils";
import {
  classifyDarknetRelayOverlayEdge,
  computeDarknetRelayOverlayStateInGraph,
  type DarknetTopologyNode,
} from "../../src/DarkNet/utils/darknetPathfinding";
import { getDarknetServerOrThrow } from "../../src/DarkNet/utils/darknetServerUtils";
import { DarknetDev } from "../../src/DevMenu/ui/DarknetDev";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { NetscriptPorts } from "../../src/NetscriptPort";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { AddToAllServers, DeleteServer, GetServer } from "../../src/Server/AllServers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { DarknetServer } from "../../src/Server/DarknetServer";
import { Settings } from "../../src/Settings/Settings";
import type { IPAddress } from "../../src/Types/strings";
import { AutoExpandContext } from "../../src/ui/AutoExpand/AutoExpandContext";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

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

function makeNode(hostname: string, overrides: Partial<DarknetTopologyNode> = {}): DarknetTopologyNode {
  return Object.freeze({
    hostname,
    ip: overrides.ip ?? `10.9.0.${hostname.length}`,
    isDarknet: overrides.isDarknet ?? true,
    depth: overrides.depth ?? 1,
    leftOffset: overrides.leftOffset ?? 0,
    maxRam: overrides.maxRam ?? 16,
    hasAdminRights: overrides.hasAdminRights ?? true,
    hasStasisLink: overrides.hasStasisLink ?? false,
    backdoorInstalled: overrides.backdoorInstalled ?? false,
    isStationary: overrides.isStationary ?? false,
    serversOnNetwork: Object.freeze([...(overrides.serversOnNetwork ?? [])]),
  });
}

function makeGraph(nodes: DarknetTopologyNode[]): Map<string, DarknetTopologyNode> {
  const map = new Map<string, DarknetTopologyNode>();
  for (const node of nodes) {
    map.set(node.hostname, node);
  }
  return map;
}

function createMockCanvasContext(): CanvasRenderingContext2D {
  return {
    clearRect: jest.fn(),
    beginPath: jest.fn(),
    moveTo: jest.fn(),
    lineTo: jest.fn(),
    stroke: jest.fn(),
    setLineDash: jest.fn(),
    strokeStyle: "",
    lineWidth: 1,
  } as unknown as CanvasRenderingContext2D;
}

describe("Darknet PR-D26 — Tactical Relay Topology Canvas Overlay (darknetRelayTopologyOverlay)", () => {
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

  describe("Pure 0-SCC overlay classifier (computeDarknetRelayOverlayStateInGraph & classifyDarknetRelayOverlayEdge)", () => {
    test("classifies all 4 edge kinds symmetrically, excludes frozen nodes and darkweb-to-nonAnchor edges, includes covered Labyrinth rays, and is permutation-invariant", () => {
      // 1. Empty graph -> empty sets, all edges "none"
      const emptyState = computeDarknetRelayOverlayStateInGraph(new Map());
      expect(emptyState.backboneHosts.size).toBe(0);
      expect(emptyState.criticalBridgeHosts.size).toBe(0);
      expect(emptyState.coveredTargetHosts.size).toBe(0);
      expect(classifyDarknetRelayOverlayEdge(SpecialServers.DarkWeb, "a1", emptyState)).toBe("none");

      // 2. Complex topology containing critical bridges, non-bridge backbone anchors, covered grid, covered Lab, frozen adjacent, darkweb non-anchor, and stranded anchor
      const graph = makeGraph([
        makeNode(SpecialServers.DarkWeb, {
          depth: -1,
          ip: "10.9.1.1",
          isStationary: true,
          serversOnNetwork: ["bridge", "leaf-anchor", "plain-dw-peer"],
        }),
        makeNode("bridge", {
          depth: 0,
          ip: "10.9.1.2",
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: [SpecialServers.DarkWeb, "mid"],
        }),
        makeNode("mid", {
          depth: 1,
          ip: "10.9.1.3",
          backdoorInstalled: true,
          serversOnNetwork: ["bridge", "tip"],
        }),
        makeNode("tip", {
          depth: 2,
          ip: "10.9.1.4",
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: ["mid", SpecialServers.NormalLab, "frozen-peer"],
        }),
        makeNode("leaf-anchor", {
          depth: 0,
          ip: "10.9.1.5",
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: [SpecialServers.DarkWeb, "cov-grid"],
        }),
        makeNode("plain-dw-peer", {
          depth: 0,
          ip: "10.9.1.6",
          serversOnNetwork: [SpecialServers.DarkWeb],
        }),
        makeNode("cov-grid", {
          depth: 1,
          ip: "10.9.1.7",
          serversOnNetwork: ["leaf-anchor", "uncov-grid"],
        }),
        makeNode("uncov-grid", {
          depth: 2,
          ip: "10.9.1.8",
          serversOnNetwork: ["cov-grid", "stranded-anchor"],
        }),
        makeNode("frozen-peer", {
          depth: 2,
          ip: "10.9.1.9",
          maxRam: 0,
          serversOnNetwork: ["tip"],
        }),
        makeNode("stranded-anchor", {
          depth: 3,
          ip: "10.9.1.10",
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: ["uncov-grid"],
        }),
        makeNode(SpecialServers.NormalLab, {
          depth: -1,
          ip: "10.9.1.11",
          maxRam: 128,
          isStationary: true,
          serversOnNetwork: ["tip"],
        }),
        makeNode(SpecialServers.CruelLab, {
          depth: -1,
          ip: "10.9.1.12",
          maxRam: 128,
          isStationary: true,
          serversOnNetwork: ["uncov-grid"],
        }),
      ]);

      const state = computeDarknetRelayOverlayStateInGraph(graph);
      expect([...state.backboneHosts].sort()).toStrictEqual(["bridge", "leaf-anchor", "mid", "tip"]);
      expect([...state.criticalBridgeHosts].sort()).toStrictEqual(["bridge", "mid"]);
      expect([...state.coveredTargetHosts].sort()).toStrictEqual(["cov-grid", SpecialServers.NormalLab]);

      // Disjointness invariant: backboneHosts & coveredTargetHosts never overlap, darkweb never in backboneHosts
      expect(state.backboneHosts.has(SpecialServers.DarkWeb)).toBe(false);
      for (const host of state.backboneHosts) {
        expect(state.coveredTargetHosts.has(host)).toBe(false);
      }

      // Edge classification + symmetry
      const pairs: Array<[string, string, "none" | "coverage" | "backbone" | "criticalBridge"]> = [
        [SpecialServers.DarkWeb, "bridge", "criticalBridge"],
        ["bridge", "mid", "criticalBridge"],
        ["mid", "tip", "criticalBridge"],
        [SpecialServers.DarkWeb, "leaf-anchor", "backbone"],
        ["leaf-anchor", "cov-grid", "coverage"],
        ["tip", SpecialServers.NormalLab, "coverage"],
        [SpecialServers.DarkWeb, "plain-dw-peer", "none"],
        ["tip", "frozen-peer", "none"],
        ["cov-grid", "uncov-grid", "none"],
        ["uncov-grid", "stranded-anchor", "none"],
        ["uncov-grid", SpecialServers.CruelLab, "none"],
        ["bridge", "bridge", "none"],
        [SpecialServers.DarkWeb, SpecialServers.DarkWeb, "none"],
        ["leaf-anchor", "leaf-anchor", "none"],
      ];

      for (const [a, b, expected] of pairs) {
        expect(classifyDarknetRelayOverlayEdge(a, b, state)).toBe(expected);
        expect(classifyDarknetRelayOverlayEdge(b, a, state)).toBe(expected);
      }

      // Permutation invariance & Object.freeze input immutability
      const reversedState = computeDarknetRelayOverlayStateInGraph(makeGraph([...graph.values()].reverse()));
      expect([...reversedState.backboneHosts].sort()).toStrictEqual([...state.backboneHosts].sort());
      expect([...reversedState.criticalBridgeHosts].sort()).toStrictEqual([...state.criticalBridgeHosts].sort());
      expect([...reversedState.coveredTargetHosts].sort()).toStrictEqual([...state.coveredTargetHosts].sort());
    });

    test("excludes synthetic stasis-linked or backdoored Labyrinth nodes from backboneHosts/criticalBridgeHosts across chain, leaf, and maxRam=0 cases without mutating frozen inputs", () => {
      // 1. Chain reproducer: darkweb -- a1(stasis) -- NormalLab(stasis, maxRam=128) -- a2(stasis)
      const chainGraph = makeGraph([
        makeNode(SpecialServers.DarkWeb, {
          depth: -1,
          ip: "10.9.3.1",
          isStationary: true,
          serversOnNetwork: ["a1"],
        }),
        makeNode("a1", {
          depth: 0,
          ip: "10.9.3.2",
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: [SpecialServers.DarkWeb, SpecialServers.NormalLab],
        }),
        makeNode(SpecialServers.NormalLab, {
          depth: -1,
          ip: "10.9.3.3",
          maxRam: 128,
          isStationary: true,
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: ["a1", "a2"],
        }),
        makeNode("a2", {
          depth: 1,
          ip: "10.9.3.4",
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: [SpecialServers.NormalLab],
        }),
      ]);

      const chainState = computeDarknetRelayOverlayStateInGraph(chainGraph);
      expect([...chainState.backboneHosts].sort()).toStrictEqual(["a1"]);
      expect([...chainState.criticalBridgeHosts].sort()).toStrictEqual([]);
      expect([...chainState.coveredTargetHosts].sort()).toStrictEqual([SpecialServers.NormalLab]);
      expect(classifyDarknetRelayOverlayEdge(SpecialServers.DarkWeb, "a1", chainState)).toBe("backbone");
      expect(classifyDarknetRelayOverlayEdge("a1", SpecialServers.NormalLab, chainState)).toBe("coverage");
      expect(classifyDarknetRelayOverlayEdge(SpecialServers.NormalLab, "a2", chainState)).toBe("none");
      // Input node remains untouched & frozen
      expect(chainGraph.get(SpecialServers.NormalLab)?.hasStasisLink).toBe(true);
      expect(chainGraph.get(SpecialServers.NormalLab)?.backdoorInstalled).toBe(true);

      // 2. Leaf reproducer: darkweb -- a1(stasis) -- NormalLab(backdoorInstalled, maxRam=128)
      const leafGraph = makeGraph([
        makeNode(SpecialServers.DarkWeb, {
          depth: -1,
          ip: "10.9.4.1",
          isStationary: true,
          serversOnNetwork: ["a1"],
        }),
        makeNode("a1", {
          depth: 0,
          ip: "10.9.4.2",
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: [SpecialServers.DarkWeb, SpecialServers.NormalLab],
        }),
        makeNode(SpecialServers.NormalLab, {
          depth: -1,
          ip: "10.9.4.3",
          maxRam: 128,
          isStationary: true,
          hasStasisLink: false,
          backdoorInstalled: true,
          serversOnNetwork: ["a1"],
        }),
      ]);

      const leafState = computeDarknetRelayOverlayStateInGraph(leafGraph);
      expect([...leafState.backboneHosts].sort()).toStrictEqual(["a1"]);
      expect([...leafState.criticalBridgeHosts].sort()).toStrictEqual([]);
      expect([...leafState.coveredTargetHosts].sort()).toStrictEqual([SpecialServers.NormalLab]);
      expect(classifyDarknetRelayOverlayEdge(SpecialServers.DarkWeb, "a1", leafState)).toBe("backbone");
      expect(classifyDarknetRelayOverlayEdge("a1", SpecialServers.NormalLab, leafState)).toBe("coverage");

      // 3. Frozen synthetic Labyrinth (maxRam=0, stasis+backdoor) in chain: still excluded from backbone, covered via a1, isolates a2
      const frozenLabChainGraph = makeGraph([
        makeNode(SpecialServers.DarkWeb, {
          depth: -1,
          ip: "10.9.5.1",
          isStationary: true,
          serversOnNetwork: ["a1"],
        }),
        makeNode("a1", {
          depth: 0,
          ip: "10.9.5.2",
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: [SpecialServers.DarkWeb, SpecialServers.CruelLab],
        }),
        makeNode(SpecialServers.CruelLab, {
          depth: -1,
          ip: "10.9.5.3",
          maxRam: 0,
          isStationary: true,
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: ["a1", "a2"],
        }),
        makeNode("a2", {
          depth: 1,
          ip: "10.9.5.4",
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: [SpecialServers.CruelLab],
        }),
      ]);

      const frozenLabState = computeDarknetRelayOverlayStateInGraph(frozenLabChainGraph);
      expect([...frozenLabState.backboneHosts].sort()).toStrictEqual(["a1"]);
      expect([...frozenLabState.criticalBridgeHosts].sort()).toStrictEqual([]);
      expect([...frozenLabState.coveredTargetHosts].sort()).toStrictEqual([SpecialServers.CruelLab]);
      expect(classifyDarknetRelayOverlayEdge(SpecialServers.DarkWeb, "a1", frozenLabState)).toBe("backbone");
      expect(classifyDarknetRelayOverlayEdge("a1", SpecialServers.CruelLab, frozenLabState)).toBe("coverage");
      expect(classifyDarknetRelayOverlayEdge(SpecialServers.CruelLab, "a2", frozenLabState)).toBe("none");
    });
  });

  describe("Canvas 3-tier overlay painting (drawOnCanvas)", () => {
    test("skips overlay lookup when OFF, preserves signalRelay-only path, paints criticalBridge/backbone/coverage/none with exact strokeStyle/lineWidth/setLineDash without duplicate BFS, and always resets context", () => {
      interface RecordedStroke {
        strokeStyle: string;
        lineWidth: number;
        lineDash: number[];
        startLeft: number;
        startTop: number;
        endLeft: number;
        endTop: number;
      }

      const darkweb = getDarknetServerOrThrow(SpecialServers.DarkWeb);
      for (const row of DarknetState.Network) {
        row.fill(null);
      }

      const makeGridServer = (
        hostname: string,
        ip: IPAddress,
        depth: number,
        leftOffset: number,
        opts: {
          maxRam?: number;
          hasAdminRights?: boolean;
          hasStasisLink?: boolean;
          backdoorInstalled?: boolean;
          isStationary?: boolean;
        } = {},
      ): DarknetServer => {
        const srv = new DarknetServer();
        srv.hostname = hostname;
        srv.ip = ip;
        srv.depth = depth;
        srv.leftOffset = leftOffset;
        srv.maxRam = opts.maxRam ?? 32;
        srv.hasAdminRights = opts.hasAdminRights ?? true;
        srv.hasStasisLink = opts.hasStasisLink ?? false;
        srv.backdoorInstalled = opts.backdoorInstalled ?? false;
        srv.isStationary = opts.isStationary ?? false;
        return srv;
      };

      const bridge = makeGridServer("ov-bridge", "10.9.2.1" as IPAddress, 0, 0, {
        hasStasisLink: true,
        backdoorInstalled: true,
      });
      const tip = makeGridServer("ov-tip", "10.9.2.2" as IPAddress, 0, 1, {
        hasStasisLink: true,
        backdoorInstalled: true,
      });
      const leafAnchor = makeGridServer("ov-leaf", "10.9.2.3" as IPAddress, 0, 2, {
        hasStasisLink: true,
        backdoorInstalled: true,
      });
      const covNode = makeGridServer("ov-cov", "10.9.2.4" as IPAddress, 0, 3);
      const uncovNode = makeGridServer("ov-uncov", "10.9.2.5" as IPAddress, 0, 4);
      const frozenNode = makeGridServer("ov-frozen", "10.9.2.6" as IPAddress, 1, 0, { maxRam: 0 });
      const labNode = makeGridServer(SpecialServers.NormalLab, "10.9.2.7" as IPAddress, -1, -1, {
        maxRam: 128,
        isStationary: true,
      });

      const customHosts = [
        bridge.hostname,
        tip.hostname,
        leafAnchor.hostname,
        covNode.hostname,
        uncovNode.hostname,
        frozenNode.hostname,
      ];

      // Replace existing NormalLab if present or register custom servers cleanly
      const existingLab = GetServer(SpecialServers.NormalLab);
      const activeLab = existingLab instanceof DarknetServer ? existingLab : labNode;
      activeLab.hasAdminRights = true;
      activeLab.maxRam = 128;
      activeLab.isStationary = true;
      activeLab.hasStasisLink = false;
      activeLab.backdoorInstalled = false;

      DarknetState.Network[0][0] = bridge;
      DarknetState.Network[0][1] = tip;
      DarknetState.Network[0][2] = leafAnchor;
      DarknetState.Network[0][3] = covNode;
      DarknetState.Network[0][4] = uncovNode;
      DarknetState.Network[1][0] = frozenNode;

      darkweb.hasAdminRights = true;
      darkweb.serversOnNetwork = [bridge.hostname, leafAnchor.hostname];
      bridge.serversOnNetwork = [darkweb.hostname, tip.hostname];
      tip.serversOnNetwork = [bridge.hostname, covNode.hostname, frozenNode.hostname, activeLab.hostname];
      leafAnchor.serversOnNetwork = [darkweb.hostname];
      covNode.serversOnNetwork = [tip.hostname, uncovNode.hostname];
      uncovNode.serversOnNetwork = [covNode.hostname];
      frozenNode.serversOnNetwork = [tip.hostname];
      activeLab.serversOnNetwork = [tip.hostname];

      AddToAllServers(bridge);
      AddToAllServers(tip);
      AddToAllServers(leafAnchor);
      AddToAllServers(covNode);
      AddToAllServers(uncovNode);
      AddToAllServers(frozenNode);
      if (!(existingLab instanceof DarknetServer)) {
        AddToAllServers(labNode);
        customHosts.push(labNode.hostname);
      }

      const createRecordingCanvas = () => {
        const strokes: RecordedStroke[] = [];
        let curStartLeft = 0;
        let curStartTop = 0;
        let curEndLeft = 0;
        let curEndTop = 0;
        let lineWidthAssignments = 0;
        let internalLineWidth = 1;
        let currentDash: number[] = [];
        const dashHistory: number[][] = [];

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
          setLineDash: jest.fn((segments: number[]) => {
            currentDash = [...segments];
            dashHistory.push([...segments]);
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
            lineDash: [...currentDash],
            startLeft: curStartLeft,
            startTop: curStartTop,
            endLeft: curEndLeft,
            endTop: curEndTop,
          });
        });

        const canvas = document.createElement("canvas");
        canvas.width = 2000;
        canvas.height = 2000;
        jest.spyOn(canvas, "getContext").mockReturnValue(ctxObj as unknown as CanvasRenderingContext2D);
        return {
          canvas,
          ctxObj,
          strokes,
          dashHistory,
          getLineWidthAssignments: () => lineWidthAssignments,
          getCurrentDash: () => currentDash,
        };
      };

      const findEdge = (
        strokes: readonly RecordedStroke[],
        from: DarknetServer,
        to: DarknetServer,
      ): RecordedStroke | undefined => {
        const start = getPixelPosition(from, true);
        const end = getPixelPosition(to, true);
        return strokes.find(
          (s) =>
            (s.startLeft === start.left &&
              s.startTop === start.top &&
              s.endLeft === end.left &&
              s.endTop === end.top) ||
            (s.startLeft === end.left && s.startTop === end.top && s.endLeft === start.left && s.endTop === start.top),
        );
      };

      const overlaySpy = jest.spyOn(darknetNetworkUtils, "getDarknetRelayOverlayState");
      const backboneSpy = jest.spyOn(darknetNetworkUtils, "getDarknetSignalRelayBackboneHosts");

      try {
        // 1. Both flags OFF -> 0 calls to either helper, 0 lineWidth/setLineDash mutations
        const offRun = createRecordingCanvas();
        drawOnCanvas(offRun.canvas, 10, 5);
        expect(overlaySpy).not.toHaveBeenCalled();
        expect(backboneSpy).not.toHaveBeenCalled();
        expect(offRun.getLineWidthAssignments()).toBe(0);
        expect(offRun.ctxObj.setLineDash).not.toHaveBeenCalled();
        expect(offRun.strokes.every((s) => s.strokeStyle === "green" || s.strokeStyle === "grey")).toBe(true);

        // 2. SignalRelay ON, Overlay OFF -> existing gold path unchanged, 0 calls to getDarknetRelayOverlayState
        setDarknetFlag("darknetSignalRelay", true);
        const relayOnlyRun = createRecordingCanvas();
        drawOnCanvas(relayOnlyRun.canvas, 10, 5);
        expect(overlaySpy).not.toHaveBeenCalled();
        expect(backboneSpy).toHaveBeenCalledTimes(1);
        expect(findEdge(relayOnlyRun.strokes, darkweb, bridge)).toMatchObject({ strokeStyle: "gold", lineWidth: 3 });
        expect(findEdge(relayOnlyRun.strokes, tip, covNode)).toMatchObject({ strokeStyle: "green", lineWidth: 1 });
        expect(relayOnlyRun.ctxObj.lineWidth).toBe(1);
        expect(relayOnlyRun.getCurrentDash()).toStrictEqual([]);

        // 3. Overlay ON (tested BOTH with signalRelay OFF and signalRelay ON) -> 1 overlay call, 0 duplicate backbone calls, exact 4-tier styling
        for (const signalRelayOn of [false, true]) {
          overlaySpy.mockClear();
          backboneSpy.mockClear();
          setDarknetFlag("darknetSignalRelay", signalRelayOn);
          setDarknetFlag("darknetRelayTopologyOverlay", true);

          const ovRun = createRecordingCanvas();
          drawOnCanvas(ovRun.canvas, 10, 5);
          expect(overlaySpy).toHaveBeenCalledTimes(1);
          expect(backboneSpy).not.toHaveBeenCalled();

          // criticalBridge: crimson #ff5252, lineWidth 3.5, solid []
          expect(findEdge(ovRun.strokes, darkweb, bridge)).toMatchObject({
            strokeStyle: "#ff5252",
            lineWidth: 3.5,
            lineDash: [],
          });
          expect(findEdge(ovRun.strokes, bridge, tip)).toMatchObject({
            strokeStyle: "#ff5252",
            lineWidth: 3.5,
            lineDash: [],
          });

          // backbone (non-bridge): gold, lineWidth 3, solid []
          expect(findEdge(ovRun.strokes, darkweb, leafAnchor)).toMatchObject({
            strokeStyle: "gold",
            lineWidth: 3,
            lineDash: [],
          });

          // coverage (grid & Labyrinth): cyan #00e5ff, lineWidth 2, dashed [6, 4]
          expect(findEdge(ovRun.strokes, tip, covNode)).toMatchObject({
            strokeStyle: "#00e5ff",
            lineWidth: 2,
            lineDash: [6, 4],
          });
          expect(findEdge(ovRun.strokes, tip, activeLab)).toMatchObject({
            strokeStyle: "#00e5ff",
            lineWidth: 2,
            lineDash: [6, 4],
          });

          // none (frozen neighbor & uncovered grid): green, lineWidth 1, solid []
          expect(findEdge(ovRun.strokes, tip, frozenNode)).toMatchObject({
            strokeStyle: "green",
            lineWidth: 1,
            lineDash: [],
          });
          expect(findEdge(ovRun.strokes, covNode, uncovNode)).toMatchObject({
            strokeStyle: "green",
            lineWidth: 1,
            lineDash: [],
          });

          // Final context reset even if a dashed/thick edge was drawn last
          expect(ovRun.ctxObj.lineWidth).toBe(1);
          expect(ovRun.getCurrentDash()).toStrictEqual([]);
        }

        // 4. Verify reset even when the VERY LAST stroke drawn is a dashed cyan coverage ray!
        DarknetState.Network[0][2] = null;
        DarknetState.Network[0][3] = null;
        DarknetState.Network[0][4] = null;
        DarknetState.Network[1][0] = null;
        tip.serversOnNetwork = [activeLab.hostname];
        const lastRayRun = createRecordingCanvas();
        drawOnCanvas(lastRayRun.canvas, 10, 5);
        expect(lastRayRun.strokes[lastRayRun.strokes.length - 1]).toMatchObject({
          strokeStyle: "#00e5ff",
          lineWidth: 2,
          lineDash: [6, 4],
        });
        expect(lastRayRun.ctxObj.lineWidth).toBe(1);
        expect(lastRayRun.getCurrentDash()).toStrictEqual([]);
      } finally {
        darkweb.serversOnNetwork = [];
        for (const row of DarknetState.Network) {
          row.fill(null);
        }
        for (const host of customHosts) {
          if (GetServer(host) !== null) {
            DeleteServer(host);
          }
        }
      }
    });
  });

  describe("NetworkDisplayWrapper legend & DarknetDev 13th live switch", () => {
    test("renders header legend only when overlay is ON and not Webstorm-locked, toggles live via 13th DevMenu switch, and causes 0 save drift", () => {
      const saveBefore = JSON.stringify(getDarkNetSave());
      const autoExpandValue = {
        data: { DEVMENU_DarknetDev: true },
        set: jest.fn(),
      };

      const devHost = renderInTheme(
        React.createElement(AutoExpandContext.Provider, { value: autoExpandValue }, React.createElement(DarknetDev)),
      );
      const netHost = renderInTheme(React.createElement(NetworkDisplayWrapper));

      expect(devHost.textContent).toContain("Experimental: Relay Topology Overlay");
      const checkboxes = Array.from(devHost.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'));
      expect(checkboxes.length).toStrictEqual(13);

      const overlayCheckbox = checkboxes[12];
      expect(overlayCheckbox.checked).toBe(false);
      expect(isDarknetFlagEnabled("darknetRelayTopologyOverlay")).toBe(false);
      expect(netHost.querySelector("h5")?.textContent).toStrictEqual("Dark Net");

      const listener = jest.fn();
      const unsub = DarknetEvents.subscribe(listener);
      try {
        // Toggle ON -> legend appears live
        act(() => {
          overlayCheckbox.click();
        });
        expect(isDarknetFlagEnabled("darknetRelayTopologyOverlay")).toBe(true);
        expect(overlayCheckbox.checked).toBe(true);
        expect(listener).toHaveBeenCalledTimes(1);
        expect(netHost.querySelector("h5")?.textContent).toContain("(Overlay: Gold=Relay, Red=Bridge, Cyan=Coverage)");
        expect(JSON.stringify(getDarkNetSave())).toBe(saveBefore);

        // During Webstorm lock -> legend is hidden and [WEBSTORM WARNING] renders
        act(() => {
          DarknetState.mutationLock = () => {
            DarknetState.mutationLock = null;
          };
          DarknetEvents.emit();
        });
        expect(netHost.querySelector("h5")?.textContent).toContain("[WEBSTORM WARNING]");
        expect(netHost.querySelector("h5")?.textContent).not.toContain("(Overlay:");

        // Release Webstorm lock -> legend returns
        act(() => {
          DarknetState.mutationLock?.();
          DarknetEvents.emit();
        });
        expect(netHost.querySelector("h5")?.textContent).toContain("(Overlay: Gold=Relay, Red=Bridge, Cyan=Coverage)");

        // Toggle OFF -> legend disappears cleanly back to "Dark Net"
        act(() => {
          overlayCheckbox.click();
        });
        expect(isDarknetFlagEnabled("darknetRelayTopologyOverlay")).toBe(false);
        expect(overlayCheckbox.checked).toBe(false);
        expect(netHost.querySelector("h5")?.textContent).toStrictEqual("Dark Net");
      } finally {
        unsub();
      }
    });
  });
});
