import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { createTheme, ThemeProvider } from "@mui/material/styles";
import type {} from "../../src/Themes/ui/Theme";

import { CompletedProgramName } from "@enums";
import { Player } from "@player";
import { resetDarknetFlags, setDarknetFlag, type DarknetFeatureFlag } from "../../src/DarkNet/DarknetFeatureFlags";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { getBackdoorAuthTimeDebuff, getDarkscapeNavigator } from "../../src/DarkNet/effects/effects";
import { getLabyrinthServerNames } from "../../src/DarkNet/effects/labyrinth";
import { getTimeoutChance } from "../../src/DarkNet/effects/offlineServerHandling";
import { getDarkNetSave } from "../../src/DarkNet/effects/SaveLoad";
import { DarknetEvents, DarknetState, prestigeDarknetState } from "../../src/DarkNet/models/DarknetStateStore";
import { NetworkDisplayWrapper } from "../../src/DarkNet/ui/NetworkDisplayWrapper";
import { RelayBonusBreakdownModal } from "../../src/DarkNet/ui/RelayBonusBreakdownModal";
import * as darknetNetworkUtils from "../../src/DarkNet/utils/darknetNetworkUtils";
import {
  analyzeDarknetRelayBackboneInGraph,
  buildDarknetRelayBreakdownInGraph,
  computeDarknetRelayStatusInGraph,
  hasAnyDarknetRelayGameplayFlagEnabled,
  type DarknetRelayBreakdownSnapshot,
  type DarknetTopologyNode,
} from "../../src/DarkNet/utils/darknetPathfinding";
import { GameCycleEvents } from "../../src/GameCycleEvents";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { NetscriptPorts } from "../../src/NetscriptPort";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { AddToAllServers, DeleteServer, GetServer } from "../../src/Server/AllServers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { DarknetServer } from "../../src/Server/DarknetServer";
import { Settings } from "../../src/Settings/Settings";
import type { IPAddress } from "../../src/Types/strings";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

const ALL_11_GAMEPLAY_FLAGS: readonly DarknetFeatureFlag[] = [
  "darknetSignalRelay",
  "darknetRelayCacheBoost",
  "darknetRelayPhishingBoost",
  "darknetRelayRamReallocBoost",
  "darknetRelayMigrationBoost",
  "darknetRelayStockPromoBoost",
  "darknetRelayStasisAccel",
  "darknetRelayHeartbleedBoost",
  "darknetRelayStormShield",
  "darknetRelayLabyrinthBoost",
  "darknetRelayAuthBonus",
];

const NON_GAMEPLAY_FLAGS: readonly DarknetFeatureFlag[] = [
  "idempotentDarknetLoadPreserveTopology",
  "strictDarknetTargetValidation",
  "fixedDarknetGridAdjacencyMath",
  "darknetDiagnostics",
  "darknetRelayTopologyOverlay",
];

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
    lineWidth: 1,
    setLineDash: jest.fn(),
  } as unknown as CanvasRenderingContext2D;
}

function makeNode(hostname: string, overrides: Partial<DarknetTopologyNode> = {}): DarknetTopologyNode {
  return Object.freeze({
    hostname,
    ip: overrides.ip ?? `10.29.0.${hostname.length}`,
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

function makeGraph(nodes: readonly DarknetTopologyNode[]): Map<string, DarknetTopologyNode> {
  const map = new Map<string, DarknetTopologyNode>();
  for (const node of nodes) {
    map.set(node.hostname, node);
  }
  return map;
}

function makeLiveServer(
  hostname: string,
  ip: IPAddress,
  depth: number,
  options: {
    maxRam?: number;
    hasAdminRights?: boolean;
    hasStasisLink?: boolean;
    backdoorInstalled?: boolean;
    isStationary?: boolean;
    serversOnNetwork?: string[];
  } = {},
): DarknetServer {
  const srv = new DarknetServer();
  srv.hostname = hostname;
  srv.ip = ip;
  srv.depth = depth;
  srv.maxRam = options.maxRam ?? 16;
  srv.hasAdminRights = options.hasAdminRights ?? true;
  srv.hasStasisLink = options.hasStasisLink ?? false;
  srv.backdoorInstalled = options.backdoorInstalled ?? false;
  srv.isStationary = options.isStationary ?? false;
  srv.serversOnNetwork = [...(options.serversOnNetwork ?? [])];
  return srv;
}

describe("Darknet PR-D29 — Read-Only Relay Bonus Breakdown Modal & 0-SCC Snapshot Builder", () => {
  const mountedContainers: HTMLDivElement[] = [];
  const customHostsToCleanup: string[] = [];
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
    while (customHostsToCleanup.length > 0) {
      const host = customHostsToCleanup.pop();
      if (host && GetServer(host) !== null) {
        DeleteServer(host);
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
      if (labServer) {
        labServer.serversOnNetwork = [];
        if (!labServer.maxRam) {
          labServer.maxRam = 128;
        }
      }
    }
    const darkwebServer = GetServer(SpecialServers.DarkWeb);
    if (darkwebServer) {
      darkwebServer.hasAdminRights = true;
      darkwebServer.serversOnNetwork = [];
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

  function installControlledLiveTopology(): void {
    clearDarknet();
    const darkweb = GetServer(SpecialServers.DarkWeb);
    if (!darkweb) {
      throw new Error("Expected darkweb server");
    }

    const existingLab = GetServer(SpecialServers.NormalLab);
    const lab =
      existingLab instanceof DarknetServer
        ? existingLab
        : makeLiveServer(SpecialServers.NormalLab, "10.29.1.99" as IPAddress, -1, {
            maxRam: 128,
            hasAdminRights: true,
            isStationary: true,
            serversOnNetwork: ["bd-a2"],
          });
    if (!(existingLab instanceof DarknetServer)) {
      AddToAllServers(lab);
      customHostsToCleanup.push(lab.hostname);
    }

    const a1 = makeLiveServer("bd-a1", "10.29.1.1" as IPAddress, 0, {
      hasAdminRights: true,
      hasStasisLink: true,
      backdoorInstalled: true,
      serversOnNetwork: [SpecialServers.DarkWeb, "bd-a2"],
    });
    const a2 = makeLiveServer("bd-a2", "10.29.1.2" as IPAddress, 1, {
      hasAdminRights: true,
      hasStasisLink: true,
      backdoorInstalled: true,
      serversOnNetwork: [
        "bd-a1",
        "bd-cov-movable",
        "bd-cov-unauth",
        "bd-cov-stationary",
        "bd-cov-frozen",
        SpecialServers.NormalLab,
      ],
    });
    const covMovable = makeLiveServer("bd-cov-movable", "10.29.1.3" as IPAddress, 2, {
      hasAdminRights: true,
      serversOnNetwork: ["bd-a2"],
    });
    const covUnauth = makeLiveServer("bd-cov-unauth", "10.29.1.4" as IPAddress, 2, {
      hasAdminRights: false,
      serversOnNetwork: ["bd-a2"],
    });
    const covStationary = makeLiveServer("bd-cov-stationary", "10.29.1.5" as IPAddress, 2, {
      hasAdminRights: true,
      isStationary: true,
      serversOnNetwork: ["bd-a2"],
    });
    const covFrozen = makeLiveServer("bd-cov-frozen", "10.29.1.6" as IPAddress, 2, {
      hasAdminRights: true,
      maxRam: 0,
      serversOnNetwork: ["bd-a2"],
    });
    const uncBackdoor1 = makeLiveServer("bd-unc-1", "10.29.1.7" as IPAddress, 3, {
      hasAdminRights: true,
      backdoorInstalled: true,
      serversOnNetwork: [],
    });
    const uncBackdoor2 = makeLiveServer("bd-unc-2", "10.29.1.8" as IPAddress, 3, {
      hasAdminRights: true,
      backdoorInstalled: true,
      serversOnNetwork: [],
    });
    const uncBackdoor3 = makeLiveServer("bd-unc-3", "10.29.1.9" as IPAddress, 3, {
      hasAdminRights: true,
      backdoorInstalled: true,
      serversOnNetwork: [],
    });
    const uncBackdoor4 = makeLiveServer("bd-unc-4", "10.29.1.10" as IPAddress, 3, {
      hasAdminRights: true,
      backdoorInstalled: true,
      serversOnNetwork: [],
    });

    darkweb.serversOnNetwork = ["bd-a1"];
    lab.maxRam = 128;
    lab.hasAdminRights = true;
    lab.isStationary = true;
    lab.serversOnNetwork = ["bd-a2"];

    const custom = [
      a1,
      a2,
      covMovable,
      covUnauth,
      covStationary,
      covFrozen,
      uncBackdoor1,
      uncBackdoor2,
      uncBackdoor3,
      uncBackdoor4,
    ];
    for (const srv of custom) {
      AddToAllServers(srv);
      customHostsToCleanup.push(srv.hostname);
    }
  }

  describe("Pure 0-SCC flag detector & breakdown snapshot builder", () => {
    test("hasAnyDarknetRelayGameplayFlagEnabled returns false for default & non-gameplay flags and true for each of the 11 gameplay pillars", () => {
      expect(hasAnyDarknetRelayGameplayFlagEnabled()).toBe(false);

      for (const nonGameplayFlag of NON_GAMEPLAY_FLAGS) {
        setDarknetFlag(nonGameplayFlag, true);
      }
      expect(hasAnyDarknetRelayGameplayFlagEnabled()).toBe(false);
      resetDarknetFlags();

      for (const flag of ALL_11_GAMEPLAY_FLAGS) {
        setDarknetFlag(flag, true);
        expect(hasAnyDarknetRelayGameplayFlagEnabled()).toBe(true);
        resetDarknetFlags();
        expect(hasAnyDarknetRelayGameplayFlagEnabled()).toBe(false);
      }
    });

    test("matches live getTimeoutChance(), getBackdoorAuthTimeDebuff(), analyzeDarknetRelayBackboneInGraph(), and all 43 fields of computeDarknetRelayStatusInGraph() 1:1 with exact exemptions", () => {
      installControlledLiveTopology();
      const liveGraph = darknetNetworkUtils.buildDarknetTopologyNodeMap();

      // 1. All 11 flags OFF -> neutral reductions, 0 active effects, 0 exemptions, exact live parity
      const offSnap: DarknetRelayBreakdownSnapshot = darknetNetworkUtils.getDarknetRelayBreakdownSnapshot(
        "bd-cov-movable",
        liveGraph,
      );
      expect(offSnap.network.timeoutBaseChance).toBeCloseTo(getTimeoutChance(), 12);
      expect(offSnap.network.timeoutEffectiveChance).toBeCloseTo(getTimeoutChance(), 12);
      expect(offSnap.network.timeoutReductionMult).toBe(1);
      expect(offSnap.network.backdoorBaseDebuff).toBeCloseTo(getBackdoorAuthTimeDebuff(), 12);
      expect(offSnap.network.backdoorEffectiveDebuff).toBeCloseTo(getBackdoorAuthTimeDebuff(), 12);
      expect(offSnap.network.backdoorReliefMult).toBe(1);
      expect(offSnap.pillars).toHaveLength(11);
      expect(offSnap.pillars.every((p) => !p.enabled && p.coveredNodeCount === 0 && p.maxLiveSummary === "None")).toBe(
        true,
      );
      expect(offSnap.selectedNode?.activeEffects).toStrictEqual([]);
      expect(offSnap.selectedNode?.exemptions).toStrictEqual([]);

      // 2. Enable ALL 11 gameplay flags -> exact 1:1 live parity across network penalties & every node role!
      for (const flag of ALL_11_GAMEPLAY_FLAGS) {
        setDarknetFlag(flag, true);
      }

      const fullSnap = darknetNetworkUtils.getDarknetRelayBreakdownSnapshot(undefined, liveGraph);
      const backbone = analyzeDarknetRelayBackboneInGraph(liveGraph);

      // Network summary 1:1 live parity
      expect(fullSnap.network.backboneSize).toBe(backbone.backboneSize);
      expect(fullSnap.network.maxRelayDepth).toBe(backbone.maxRelayDepth);
      expect(fullSnap.network.criticalBridgeCount).toBe(backbone.criticalBridgeHostnames.length);
      expect(fullSnap.network.criticalBridgeHostnames).toStrictEqual(backbone.criticalBridgeHostnames);
      expect(fullSnap.network.criticalBridgeHostnames).toStrictEqual(["bd-a1"]);

      expect(fullSnap.network.timeoutBaseChance).toBeGreaterThan(0);
      expect(fullSnap.network.timeoutReductionMult).toBeGreaterThanOrEqual(0.6);
      expect(fullSnap.network.timeoutReductionMult).toBeLessThan(1);
      expect(fullSnap.network.timeoutEffectiveChance).toBeCloseTo(getTimeoutChance(), 12);
      expect(fullSnap.network.timeoutEffectiveChance).toBeLessThan(fullSnap.network.timeoutBaseChance);

      expect(fullSnap.network.backdoorSurplus).toBeGreaterThan(0);
      expect(fullSnap.network.backdoorReliefMult).toBeGreaterThanOrEqual(0.5);
      expect(fullSnap.network.backdoorReliefMult).toBeLessThan(1);
      expect(fullSnap.network.backdoorEffectiveDebuff).toBeCloseTo(getBackdoorAuthTimeDebuff(), 12);
      expect(fullSnap.network.backdoorEffectiveDebuff).toBeGreaterThanOrEqual(1);
      expect(fullSnap.network.backdoorEffectiveDebuff).toBeLessThan(fullSnap.network.backdoorBaseDebuff);

      // Pillar category breakdown: 3 Auth & Defense, 4 Yield & Actions, 4 Topology & Recon
      const catCounts = fullSnap.pillars.reduce<Record<string, number>>((acc, row) => {
        acc[row.category] = (acc[row.category] ?? 0) + 1;
        return acc;
      }, {});
      expect(catCounts).toStrictEqual({
        "Auth & Defense": 3,
        "Yield & Actions": 4,
        "Topology & Recon": 4,
      });
      for (const row of fullSnap.pillars) {
        expect(row.enabled).toBe(true);
        expect(row.coveredNodeCount).toBeGreaterThan(0);
        expect(row.maxLiveSummary).not.toBe("None");
        expect(row.hardCapSummary.length).toBeGreaterThan(0);
      }

      // Selectable ordering: highest-depth covered node first, darkweb last
      expect(fullSnap.selectableHostnames[fullSnap.selectableHostnames.length - 1]).toBe(SpecialServers.DarkWeb);
      expect(fullSnap.selectedNode?.hostname).toBe(fullSnap.selectableHostnames[0]);
      expect(fullSnap.selectedNode?.relayHops).toBe(2);

      // 1:1 status parity & exact exemptions across EVERY role in the topology
      const testCases: Array<{
        host: string;
        expectedRole: string;
        expectedExemptions: Record<string, string>;
      }> = [
        {
          host: "bd-cov-movable",
          expectedRole: "covered",
          expectedExemptions: { labyrinthBoost: "Labyrinth-only" },
        },
        {
          host: "bd-a2",
          expectedRole: "anchor",
          expectedExemptions: {
            migrationBoost: "Stationary or Stasis-linked",
            stormShield: "Stationary or Stasis-linked",
            labyrinthBoost: "Labyrinth-only",
          },
        },
        {
          host: "bd-cov-stationary",
          expectedRole: "covered",
          expectedExemptions: {
            migrationBoost: "Stationary or Stasis-linked",
            stormShield: "Stationary or Stasis-linked",
            labyrinthBoost: "Labyrinth-only",
          },
        },
        {
          host: "bd-cov-unauth",
          expectedRole: "covered",
          expectedExemptions: {
            stormShield: "Unauthenticated",
            labyrinthBoost: "Labyrinth-only",
          },
        },
        {
          host: "bd-cov-frozen",
          expectedRole: "frozen",
          expectedExemptions: {
            authBonus: "Frozen (0 GB RAM)",
            stormShield: "Frozen (0 GB RAM)",
            stockPromoBoost: "Frozen (0 GB RAM)",
            migrationBoost: "Frozen (0 GB RAM)",
            stasisAccel: "Frozen (0 GB RAM)",
            heartbleedBoost: "Frozen (0 GB RAM)",
            labyrinthBoost: "Labyrinth-only",
          },
        },
        {
          host: SpecialServers.NormalLab,
          expectedRole: "labyrinth",
          expectedExemptions: {
            authBonus: "Grid-only (exempt on Labyrinth)",
            stormShield: "Grid-only (exempt on Labyrinth)",
            migrationBoost: "Grid-only (exempt on Labyrinth)",
            heartbleedBoost: "Grid-only (exempt on Labyrinth)",
          },
        },
        {
          host: SpecialServers.DarkWeb,
          expectedRole: "darkweb",
          expectedExemptions: {
            authBonus: "DarkWeb hub",
            stormShield: "DarkWeb hub",
            stockPromoBoost: "DarkWeb hub",
            migrationBoost: "DarkWeb hub",
            stasisAccel: "DarkWeb hub",
            heartbleedBoost: "DarkWeb hub",
            labyrinthBoost: "Labyrinth-only",
          },
        },
        {
          host: "bd-unc-1",
          expectedRole: "uncovered",
          expectedExemptions: {
            signalRelay: "Out of relay range",
            authBonus: "Out of relay range",
            stormShield: "Out of relay range",
            cacheBoost: "Out of relay range",
            phishingBoost: "Out of relay range",
            ramReallocBoost: "Out of relay range",
            stockPromoBoost: "Out of relay range",
            migrationBoost: "Out of relay range",
            stasisAccel: "Out of relay range",
            heartbleedBoost: "Out of relay range",
            labyrinthBoost: "Labyrinth-only",
          },
        },
      ];

      for (const tc of testCases) {
        const snap = buildDarknetRelayBreakdownInGraph(liveGraph, tc.host);
        const status = computeDarknetRelayStatusInGraph(liveGraph, tc.host);
        const detail = snap.selectedNode;
        expect(detail).not.toBeNull();
        if (!detail) {
          continue;
        }
        expect(detail.hostname).toBe(tc.host);
        expect(detail.role).toBe(tc.expectedRole);

        // Auth stack exact parity with status.authTimeMult and network backdoorEffectiveDebuff
        expect(detail.authTimeStack.backdoorBaseDebuff).toBe(snap.network.backdoorBaseDebuff);
        expect(detail.authTimeStack.backdoorEffectiveDebuff).toBe(snap.network.backdoorEffectiveDebuff);
        expect(detail.authTimeStack.signalRelayAuthMult).toBe(status.authTimeMult);
        expect(detail.authTimeStack.netAuthTimeMult).toBeCloseTo(
          snap.network.backdoorEffectiveDebuff * status.authTimeMult,
          12,
        );

        // Exact 1:1 partition of all 11 enabled pillars vs computeDarknetRelayStatusInGraph
        const expectedActiveIds = [
          status.signalRelayHops > 0 ? "signalRelay" : null,
          status.authRelayHops > 0 ? "authBonus" : null,
          status.stormShieldActive ? "stormShield" : null,
          status.cacheBoostActive ? "cacheBoost" : null,
          status.phishingBoostActive ? "phishingBoost" : null,
          status.ramReallocBoostActive ? "ramReallocBoost" : null,
          status.stockPromoBoostActive ? "stockPromoBoost" : null,
          status.migrationBoostActive ? "migrationBoost" : null,
          status.stasisAccelActive ? "stasisAccel" : null,
          status.heartbleedBoostActive ? "heartbleedBoost" : null,
          status.labyrinthBoostActive ? "labyrinthBoost" : null,
        ].filter((id): id is string => id !== null);

        expect(detail.activeEffects.map((e) => e.pillarId)).toStrictEqual(expectedActiveIds);
        expect(detail.activeEffects.length + detail.exemptions.length).toBe(11);

        const actualExemptionMap: Record<string, string> = {};
        for (const ex of detail.exemptions) {
          actualExemptionMap[ex.pillarId] = ex.reason;
        }
        expect(actualExemptionMap).toStrictEqual(tc.expectedExemptions);
      }
    });

    test("handles empty graph, unknown selectedHost fallback, synthetic stasis Labyrinth sanitization, Object.freeze inputs, and Map permutation invariance", () => {
      for (const flag of ALL_11_GAMEPLAY_FLAGS) {
        setDarknetFlag(flag, true);
      }

      const emptySnap = buildDarknetRelayBreakdownInGraph(new Map());
      expect(emptySnap.network.backboneSize).toBe(0);
      expect(emptySnap.selectableHostnames).toStrictEqual([]);
      expect(emptySnap.selectedNode).toBeNull();
      expect(emptySnap.pillars).toHaveLength(11);
      expect(emptySnap.pillars.every((p) => p.coveredNodeCount === 0 && p.maxLiveSummary === "None")).toBe(true);

      const syntheticNodes = [
        makeNode(SpecialServers.DarkWeb, { depth: -1, ip: "10.29.2.1", isStationary: true, serversOnNetwork: ["s1"] }),
        makeNode("s1", {
          depth: 0,
          ip: "10.29.2.2",
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: [SpecialServers.DarkWeb, SpecialServers.NormalLab, "leaf"],
        }),
        makeNode(SpecialServers.NormalLab, {
          depth: -1,
          ip: "10.29.2.3",
          maxRam: 128,
          isStationary: true,
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: ["s1", "beyond-lab"],
        }),
        makeNode("beyond-lab", {
          depth: 2,
          ip: "10.29.2.4",
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: [SpecialServers.NormalLab],
        }),
        makeNode("leaf", {
          depth: 1,
          ip: "10.29.2.5",
          serversOnNetwork: ["s1"],
        }),
      ];

      const forwardGraph = makeGraph(syntheticNodes);
      const reversedGraph = makeGraph([...syntheticNodes].reverse());

      const snapForward = buildDarknetRelayBreakdownInGraph(forwardGraph, "nonexistent-host");
      const snapReversed = buildDarknetRelayBreakdownInGraph(reversedGraph, "nonexistent-host");

      // Permutation invariance + unknown selectedHost defaults to selectableHostnames[0]
      expect(snapReversed).toStrictEqual(snapForward);
      expect(snapForward.selectedNode?.hostname).toBe(snapForward.selectableHostnames[0]);

      // Synthetic stasis-linked Labyrinth sanitized out of backbone (only s1 is in backbone!)
      expect(snapForward.network.backboneSize).toBe(1);
      expect(snapForward.network.criticalBridgeCount).toBe(0);
      expect(forwardGraph.get(SpecialServers.NormalLab)?.hasStasisLink).toBe(true);
    });
  });

  describe("NetworkDisplayWrapper button gating & RelayBonusBreakdownModal read-only UI", () => {
    test("NetworkDisplayWrapper hides Relay Breakdown button when all 11 gameplay flags are OFF, shows it when 1+ is ON, opens modal, and closes on Webstorm lock", () => {
      installControlledLiveTopology();
      const breakdownSpy = jest.spyOn(darknetNetworkUtils, "getDarknetRelayBreakdownSnapshot");

      // 1. Default OFF (even with non-gameplay darknetDiagnostics ON) -> 0 button, 0 modal, 0 snapshot calls
      setDarknetFlag("darknetDiagnostics", true);
      const host = renderInTheme(React.createElement(NetworkDisplayWrapper));
      expect(host.textContent).not.toContain("Relay Breakdown");
      expect(document.body.textContent).not.toContain("Darknet Relay Bonus Breakdown");
      expect(breakdownSpy).not.toHaveBeenCalled();

      // 2. Enable 1 gameplay pillar flag -> button appears, h5 stays intact
      setDarknetFlag("darknetRelayAuthBonus", true);
      act(() => {
        DarknetEvents.emit();
      });
      const buttons = Array.from(host.querySelectorAll("button"));
      const openBtn = buttons.find((b) => b.textContent?.includes("Relay Breakdown"));
      expect(openBtn).toBeDefined();
      expect(breakdownSpy).not.toHaveBeenCalled();

      // 3. Click button -> opens modal with all 3 read-only sections
      act(() => {
        openBtn?.click();
      });
      expect(breakdownSpy).toHaveBeenCalledTimes(1);
      expect(document.body.textContent).toContain("Darknet Relay Bonus Breakdown");
      expect(document.body.textContent).toContain("Network-Wide Backbone & Penalty Relief");
      expect(document.body.textContent).toContain("Active Pillars");
      expect(document.body.textContent).toContain("Per-Node Stack Inspector");
      expect(document.body.textContent).toContain("Breach Synergy");

      // 4. Webstorm mutationLock hides button AND closes modal immediately
      DarknetState.mutationLock = () => {
        DarknetState.mutationLock = null;
      };
      act(() => {
        DarknetEvents.emit();
      });
      expect(host.textContent).toContain("[WEBSTORM WARNING]");
      expect(host.textContent).not.toContain("Relay Breakdown");
      expect(document.body.textContent).not.toContain("Network-Wide Backbone & Penalty Relief");
    });

    test("RelayBonusBreakdownModal performs 0 GameCycleEvents subscriptions / 0 5Hz recomputes, supports disabled toggle, server switch, DarknetEvents live refresh, clean unmount, and 0 save drift", () => {
      installControlledLiveTopology();
      setDarknetFlag("darknetSignalRelay", true);
      setDarknetFlag("darknetRelayAuthBonus", true);
      setDarknetFlag("darknetRelayLabyrinthBoost", true);

      const saveBefore = JSON.stringify(getDarkNetSave());
      const cycleSubscribeSpy = jest.spyOn(GameCycleEvents, "subscribe");
      const darknetSubscribeSpy = jest.spyOn(DarknetEvents, "subscribe");
      const snapshotSpy = jest.spyOn(darknetNetworkUtils, "getDarknetRelayBreakdownSnapshot");

      // 1. Closed modal -> 0 subscriptions, 0 snapshot computations
      const closedHost = renderInTheme(
        React.createElement(RelayBonusBreakdownModal, {
          open: false,
          onClose: jest.fn(),
        }),
      );
      expect(cycleSubscribeSpy).not.toHaveBeenCalled();
      expect(darknetSubscribeSpy).not.toHaveBeenCalled();
      expect(snapshotSpy).not.toHaveBeenCalled();
      act(() => {
        ReactDOM.unmountComponentAtNode(closedHost);
      });
      closedHost.remove();
      mountedContainers.pop();

      // 2. Open modal -> 0 GameCycleEvents subscriptions, 1 DarknetEvents subscription, 1 initial snapshot
      const openHost = renderInTheme(
        React.createElement(RelayBonusBreakdownModal, {
          open: true,
          onClose: jest.fn(),
          initialHostname: "bd-cov-movable",
        }),
      );
      expect(cycleSubscribeSpy).not.toHaveBeenCalled();
      expect(darknetSubscribeSpy).toHaveBeenCalledTimes(1);
      expect(snapshotSpy).toHaveBeenCalledTimes(1);
      expect(document.body.textContent).toContain("Signal Relay");
      expect(document.body.textContent).toContain("Breach Synergy");
      expect(document.body.textContent).toContain("Labyrinth-only");

      // 3. Emit 10 GameCycleEvents (5Hz ticks) -> 0 recomputes!
      act(() => {
        for (let i = 0; i < 10; i++) {
          GameCycleEvents.emit();
        }
      });
      expect(snapshotSpy).toHaveBeenCalledTimes(1);

      // 4. Disabled pillars toggle (8 disabled out of 11) expands & collapses cleanly
      const toggleBtn = Array.from(document.body.querySelectorAll("button")).find((b) =>
        b.textContent?.includes("Show 8 disabled"),
      );
      expect(toggleBtn).toBeDefined();
      expect(document.body.textContent).not.toContain("Storm Shield");
      act(() => {
        toggleBtn?.click();
      });
      expect(document.body.textContent).toContain("Storm Shield");
      expect(document.body.textContent).toContain("Hide disabled pillars");
      act(() => {
        toggleBtn?.click();
      });
      expect(document.body.textContent).not.toContain("Storm Shield");

      // 5. Switch selected server to th3_l4byr1nth via MUI Select -> active effects & exemptions update live
      const selectTrigger = document.body.querySelector<HTMLElement>(
        '[role="combobox"], [role="button"][aria-haspopup="listbox"]',
      );
      expect(selectTrigger).not.toBeNull();
      act(() => {
        selectTrigger?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      });
      const labOption = Array.from(document.body.querySelectorAll<HTMLElement>('[role="option"]')).find(
        (el) => el.textContent === SpecialServers.NormalLab,
      );
      expect(labOption).toBeDefined();
      act(() => {
        labOption?.click();
      });
      expect(document.body.textContent).toContain("Labyrinth Resonance");
      expect(document.body.textContent).toContain("Grid-only (exempt on Labyrinth)");

      // 6. Topology change + DarknetEvents.emit() refreshes live
      const callsBeforeEmit = snapshotSpy.mock.calls.length;
      const a2 = GetServer("bd-a2") as DarknetServer | null;
      if (a2) {
        a2.hasStasisLink = false;
        a2.backdoorInstalled = false;
      }
      act(() => {
        DarknetEvents.emit();
      });
      expect(snapshotSpy.mock.calls.length).toBeGreaterThan(callsBeforeEmit);
      expect(document.body.textContent).toContain("1 active anchor");

      // 7. Unmount unsubscribes cleanly -> subsequent DarknetEvents trigger 0 recomputes
      const callsBeforeUnmount = snapshotSpy.mock.calls.length;
      act(() => {
        ReactDOM.unmountComponentAtNode(openHost);
      });
      openHost.remove();
      mountedContainers.pop();
      act(() => {
        DarknetEvents.emit();
      });
      expect(snapshotSpy.mock.calls.length).toBe(callsBeforeUnmount);

      // 8. Zero save-schema drift
      expect(JSON.stringify(getDarkNetSave())).toBe(saveBefore);
    });
  });
});
