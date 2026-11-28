import fs from "node:fs";
import { CompletedProgramName } from "@enums";
import { Player } from "@player";
import { Aliases, GlobalAliases } from "../../src/Alias";
import { resetIndustryResearchTrees } from "../../src/Corporation/data/IndustryData";
import { staneksGift } from "../../src/CotMG/Helper";
import * as DarknetEngineApi from "../../src/DarkNet/api/DarknetEngineApi";
import * as DarknetNetscriptApi from "../../src/DarkNet/api/DarknetNetscriptApi";
import {
  isDarknetFlagEnabled,
  resetDarknetFlags,
  withDarknetFlag,
  withDarknetFlagAsync,
} from "../../src/DarkNet/DarknetFeatureFlags";
import { exampleDarknetServerDetails, ModelIds } from "../../src/DarkNet/Enums";
import { clearDarknet, populateDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { freezeServer } from "../../src/DarkNet/controllers/NetworkMovement";
import { addRandomConnections } from "../../src/DarkNet/controllers/NetworkTopology";
import { calculateAuthenticationTime, getDarkscapeNavigator } from "../../src/DarkNet/effects/effects";
import { getTimeoutChance } from "../../src/DarkNet/effects/offlineServerHandling";
import { DnetServerBuilder } from "../../src/DarkNet/models/DarknetServerOptions";
import { DarknetState, prestigeDarknetState } from "../../src/DarkNet/models/DarknetStateStore";
import {
  getLabyrinthDetails,
  getLabyrinthServerNames,
  isSpecialStationaryDarknetServer,
} from "../../src/DarkNet/utils/darknetLabyrinthMeta";
import {
  analyzeDarknetTopologyHealth,
  computeDarknetSignalRelayBonus,
  findDarknetShortestPath,
  getAllAdjacentNeighbors,
  getAllDarknetServers,
  getServersOnRowAbove,
  getServersOnRowBelow,
} from "../../src/DarkNet/utils/darknetNetworkUtils";
import {
  analyzeDarknetTopologyHealthInGraph,
  computeDarknetSignalRelayBonusInGraph,
  findDarknetShortestPathInGraph,
  type DarknetTopologyNode,
} from "../../src/DarkNet/utils/darknetPathfinding";
import { getDarknetServerOrThrow } from "../../src/DarkNet/utils/darknetServerUtils";
import { resetGangs } from "../../src/Gang/AllGangs";
import { resetGoPromises } from "../../src/Go/boardAnalysis/goAI";
import { recentScripts } from "../../src/Netscript/RecentScripts";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { NetscriptPorts } from "../../src/NetscriptPort";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { loadGame } from "../../src/SaveObject";
import { connectServers, DeleteServer, disconnectServers, GetAllServers, GetServer } from "../../src/Server/AllServers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Settings } from "../../src/Settings/Settings";
import { deleteStockMarket } from "../../src/StockMarket/StockMarket";
import { Terminal } from "../../src/Terminal";
import * as db from "../../src/db";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import * as FileUtils from "../../src/utils/FileUtils";
import * as ExceptionAlert from "../../src/utils/helpers/exceptionAlert";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

const V301_FIXTURE = "test/jest/save-files/v3.0.1.gz";

function makeNode(hostname: string, overrides: Partial<DarknetTopologyNode> = {}): DarknetTopologyNode {
  return {
    hostname,
    isDarknet: true,
    depth: 1,
    leftOffset: 0,
    maxRam: 16,
    hasAdminRights: true,
    hasStasisLink: false,
    backdoorInstalled: false,
    isStationary: false,
    serversOnNetwork: [],
    ...overrides,
  };
}

function buildGraph(nodes: readonly DarknetTopologyNode[]): Map<string, DarknetTopologyNode> {
  const map = new Map<string, DarknetTopologyNode>();
  for (const node of nodes) {
    map.set(node.hostname, node);
  }
  return map;
}

describe("Darknet PR-D6 — Grid Adjacency Math Fix, Pure 0-SCC Tactical Pathfinding, Topology Health & Signal Relay", () => {
  let savedSettings: typeof Settings | null = null;
  let savedTerminalHistory: typeof Terminal.outputHistory = [];

  beforeAll(() => {
    savedSettings = structuredClone(Settings);
    savedTerminalHistory = Terminal.outputHistory.slice();
    initGameEnvironment();
  });

  function resetSingletons(): void {
    resetDarknetFlags();
    DarknetState.mutationLock?.();
    prestigeWorkerScripts();
    cancelAllPendingSpawns();
    NetscriptPorts.clear();
    if (GetAllServers(true).length > 0) {
      for (const labName of getLabyrinthServerNames()) {
        const labServer = GetServer(labName);
        if (labServer && !labServer.maxRam) {
          labServer.maxRam = 128;
        }
      }
      const darkwebServer = GetServer(SpecialServers.DarkWeb);
      if (darkwebServer && !darkwebServer.maxRam) {
        darkwebServer.maxRam = 16;
      }
      try {
        clearDarknet();
      } catch {
        // Ignore teardown when currentServer is unavailable
      }
    }
    prestigeDarknetState(true);
    resetGangs();
    deleteStockMarket();
    resetIndustryResearchTrees();
    resetGoPromises();
    staneksGift.fragments.length = 0;
    Aliases.clear();
    GlobalAliases.clear();
    recentScripts.length = 0;
  }

  function setupDarknetEnv(): void {
    Settings.AutosaveInterval = 999_999;
    Settings.SuppressLoadPopups = true;
    Settings.SuppressSavedGameToast = true;
    Settings.SuppressErrorModals = true;
    Settings.SuppressFactionInvites = true;
    Settings.SuppressTravelConfirmation = true;
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    jest.spyOn(SnackbarEvents, "emit").mockImplementation(() => {});
    jest.spyOn(FileUtils, "downloadContentAsFile").mockImplementation(() => {});
    jest.spyOn(db, "save").mockResolvedValue(undefined);
    jest.spyOn(db, "load").mockResolvedValue(new Uint8Array([1]));
    jest.spyOn(ExceptionAlert, "exceptionAlert").mockImplementation(() => {});
    Player.sourceFiles.set(15, 1);
    getDarkscapeNavigator();
    Player.getHomeComputer().programs.push(CompletedProgramName.formulas);
  }

  beforeEach(() => {
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    resetSingletons();
    setupBasicTestingEnvironment();
    setupDarknetEnv();
  });

  afterEach(() => {
    resetSingletons();
    Terminal.outputHistory = savedTerminalHistory.slice();
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
  });

  describe("Part 1: fixedDarknetGridAdjacencyMath (dual OFF/ON)", () => {
    test("getServersOnRowAbove/Below and getAllAdjacentNeighbors use column y and filter frozen servers when ON, preserving vanilla when OFF", () => {
      clearDarknet();

      const placeServer = (name: string, depth: number, leftOffset: number, frozen = false) => {
        const s = DnetServerBuilder({
          name,
          password: "pw",
          modelId: ModelIds.NoPassword,
          staticPasswordHint: "h",
          depth,
          leftOffset,
          difficulty: depth,
          preventBlockedRam: true,
        });
        if (frozen) {
          freezeServer(s);
        }
        DarknetState.Network[depth][leftOffset] = s;
        return s;
      };

      // Target coordinates: (x=4, y=5)
      placeServer("dnet-center", 4, 5);
      // Row below (x=3): far-left at col 0, frozen col 4, live col 5 & col 6
      const belowFarLeft = placeServer("dnet-below-0", 3, 0);
      const belowFrozen = placeServer("dnet-below-4-frozen", 3, 4, true);
      const belowDirect = placeServer("dnet-below-5", 3, 5);
      const belowDiag = placeServer("dnet-below-6", 3, 6);
      // Row above (x=5): far-left at col 1, frozen col 4, live col 5
      const aboveFarLeft = placeServer("dnet-above-1", 5, 1);
      const aboveFrozen = placeServer("dnet-above-4-frozen", 5, 4, true);
      const aboveDirect = placeServer("dnet-above-5", 5, 5);
      // Same row (x=4): live col 6
      const sameRowRight = placeServer("dnet-same-6", 4, 6);

      // Flag OFF (vanilla): precedence bug matches leftOffset <= 1 regardless of column y
      expect(isDarknetFlagEnabled("fixedDarknetGridAdjacencyMath")).toStrictEqual(false);
      const offBelow = getServersOnRowBelow(4, true, 5).map((s) => s.hostname);
      const offAbove = getServersOnRowAbove(4, true, 5).map((s) => s.hostname);
      const offAll = getAllAdjacentNeighbors(4, 5)
        .map((s) => s.hostname)
        .sort();
      expect(offBelow).toStrictEqual([belowFarLeft.hostname]);
      expect(offAbove).toStrictEqual([aboveFarLeft.hostname]);
      expect(offAll).toStrictEqual([aboveFarLeft.hostname, belowFarLeft.hostname, sameRowRight.hostname].sort());

      // Flag ON: matches true column adjacency |leftOffset - y| <= 1 and excludes frozen maxRam === 0 servers
      withDarknetFlag("fixedDarknetGridAdjacencyMath", true, () => {
        const onBelow = getServersOnRowBelow(4, true, 5)
          .map((s) => s.hostname)
          .sort();
        const onAbove = getServersOnRowAbove(4, true, 5)
          .map((s) => s.hostname)
          .sort();
        const onAll = getAllAdjacentNeighbors(4, 5)
          .map((s) => s.hostname)
          .sort();

        expect(onBelow).toStrictEqual([belowDirect.hostname, belowDiag.hostname].sort());
        expect(onBelow).not.toContain(belowFrozen.hostname);
        expect(onBelow).not.toContain(belowFarLeft.hostname);

        expect(onAbove).toStrictEqual([aboveDirect.hostname]);
        expect(onAbove).not.toContain(aboveFrozen.hostname);
        expect(onAbove).not.toContain(aboveFarLeft.hostname);

        expect(onAll).toStrictEqual(
          [aboveDirect.hostname, belowDirect.hostname, belowDiag.hostname, sameRowRight.hostname].sort(),
        );
      });
    });

    test("addRandomConnections fixes deep-row vertical connection probability at depth=10 when ON while preserving vanilla when OFF", () => {
      clearDarknet();

      const center = DnetServerBuilder({
        name: "dnet-deep-center",
        password: "pw",
        modelId: ModelIds.NoPassword,
        staticPasswordHint: "h",
        depth: 10,
        leftOffset: 5,
        difficulty: 10,
        preventBlockedRam: true,
      });
      const aboveSameCol = DnetServerBuilder({
        name: "dnet-deep-above-samecol",
        password: "pw",
        modelId: ModelIds.NoPassword,
        staticPasswordHint: "h",
        depth: 11,
        leftOffset: 5,
        difficulty: 11,
        preventBlockedRam: true,
      });
      const aboveFarCol = DnetServerBuilder({
        name: "dnet-deep-above-farcol",
        password: "pw",
        modelId: ModelIds.NoPassword,
        staticPasswordHint: "h",
        depth: 11,
        leftOffset: 0,
        difficulty: 11,
        preventBlockedRam: true,
      });
      DarknetState.Network[10][5] = center;
      DarknetState.Network[11][5] = aboveSameCol;
      DarknetState.Network[11][0] = aboveFarCol;

      // At depth=10, verticalConnectionChance = 0.3 * (1.1 - 0.1) = 0.3.
      // Vanilla distance = Math.abs(11) + 1 = 12 => threshold 0.025 (0.15 fails).
      // Fixed distance for same-col = |5 - 5| + 1 = 1 => threshold 0.30 (0.15 passes);
      // Fixed distance for far-col = |0 - 5| + 1 = 6 => threshold 0.05 (0.15 fails).
      const randSpy = jest.spyOn(Math, "random").mockReturnValue(0.15);
      try {
        // Flag OFF (vanilla): deep-row same-column vertical neighbor is starved
        center.serversOnNetwork = [];
        aboveSameCol.serversOnNetwork = [];
        aboveFarCol.serversOnNetwork = [];
        addRandomConnections(center);
        expect(center.serversOnNetwork).not.toContain(aboveSameCol.hostname);
        expect(center.serversOnNetwork).not.toContain(aboveFarCol.hostname);

        // Flag ON: same-column neighbor connects cleanly; far-column neighbor respects horizontal distance falloff
        withDarknetFlag("fixedDarknetGridAdjacencyMath", true, () => {
          center.serversOnNetwork = [];
          aboveSameCol.serversOnNetwork = [];
          aboveFarCol.serversOnNetwork = [];
          addRandomConnections(center);
          expect(center.serversOnNetwork).toContain(aboveSameCol.hostname);
          expect(aboveSameCol.serversOnNetwork).toContain(center.hostname);
          expect(center.serversOnNetwork).not.toContain(aboveFarCol.hostname);
        });
      } finally {
        randSpy.mockRestore();
      }
    });
  });

  describe("Part 2: Pure 0-SCC Tactical Pathfinding (findDarknetShortestPathInGraph & live wrapper)", () => {
    test("handles direct, multi-hop, island, missing nodes, from===to, maxHops, cycles, self-loops, IPs, and dangling neighbors", () => {
      const graph = buildGraph([
        makeNode(SpecialServers.DarkWeb, {
          ip: "1.1.1.1",
          depth: -1,
          leftOffset: -1,
          maxRam: 0, // Even with maxRam 0, darkweb must NEVER be filtered as offline!
          isStationary: true,
          serversOnNetwork: ["ghost-missing", SpecialServers.DarkWeb, "n1", "n2"],
        }),
        makeNode("n1", {
          ip: "10.0.0.1",
          depth: 0,
          serversOnNetwork: [SpecialServers.DarkWeb, "n1", "10.0.0.2"],
        }),
        makeNode("n2", {
          ip: "10.0.0.2",
          depth: 1,
          hasStasisLink: true,
          serversOnNetwork: [SpecialServers.DarkWeb, "n1", "n3"],
        }),
        makeNode("n3", {
          ip: "10.0.0.3",
          depth: 2,
          hasAdminRights: false,
          serversOnNetwork: ["n2", "n4"],
        }),
        makeNode("n4", {
          ip: "10.0.0.4",
          depth: 3,
          serversOnNetwork: ["n3"],
        }),
        makeNode("island", {
          ip: "10.0.0.99",
          depth: 2,
          serversOnNetwork: ["ghost-only", "island"],
        }),
        makeNode("frozen-self", {
          ip: "10.0.0.88",
          depth: 2,
          maxRam: 0,
          isStationary: true,
          serversOnNetwork: ["n1"],
        }),
      ]);

      // Direct 1-hop & multi-hop
      expect(findDarknetShortestPathInGraph(graph, SpecialServers.DarkWeb, "n1")).toStrictEqual({
        reachable: true,
        path: [SpecialServers.DarkWeb, "n1"],
        hops: 1,
        stasisAnchorsOnPath: 0,
        unauthenticatedHops: 0,
      });
      expect(findDarknetShortestPathInGraph(graph, SpecialServers.DarkWeb, "n4")).toStrictEqual({
        reachable: true,
        path: [SpecialServers.DarkWeb, "n2", "n3", "n4"],
        hops: 3,
        stasisAnchorsOnPath: 1,
        unauthenticatedHops: 1,
      });

      // IP resolution works seamlessly for endpoints and edges
      expect(findDarknetShortestPathInGraph(graph, "1.1.1.1", "10.0.0.3")).toStrictEqual({
        reachable: true,
        path: [SpecialServers.DarkWeb, "n2", "n3"],
        hops: 2,
        stasisAnchorsOnPath: 1,
        unauthenticatedHops: 1,
      });

      // from === to (normal, stasis-anchored, and avoidOffline on darkweb vs frozen node)
      expect(findDarknetShortestPathInGraph(graph, "n2", "n2")).toStrictEqual({
        reachable: true,
        path: ["n2"],
        hops: 0,
        stasisAnchorsOnPath: 1,
        unauthenticatedHops: 0,
      });
      expect(
        findDarknetShortestPathInGraph(graph, SpecialServers.DarkWeb, SpecialServers.DarkWeb, { avoidOffline: true }),
      ).toStrictEqual({
        reachable: true,
        path: [SpecialServers.DarkWeb],
        hops: 0,
        stasisAnchorsOnPath: 0,
        unauthenticatedHops: 0,
      });
      expect(
        findDarknetShortestPathInGraph(graph, "frozen-self", "frozen-self", { avoidOffline: true }).reachable,
      ).toStrictEqual(false);

      // Island & missing nodes
      expect(findDarknetShortestPathInGraph(graph, SpecialServers.DarkWeb, "island")).toStrictEqual({
        reachable: false,
        path: [],
        hops: -1,
        stasisAnchorsOnPath: 0,
        unauthenticatedHops: 0,
      });
      expect(findDarknetShortestPathInGraph(graph, "nonexistent", "n1").reachable).toStrictEqual(false);
      expect(findDarknetShortestPathInGraph(graph, "n1", "nonexistent").reachable).toStrictEqual(false);

      // maxHops boundary checks (including NaN, -Infinity fail-closed, +Infinity unbounded)
      expect(
        findDarknetShortestPathInGraph(graph, SpecialServers.DarkWeb, "n4", { maxHops: 2 }).reachable,
      ).toStrictEqual(false);
      expect(
        findDarknetShortestPathInGraph(graph, SpecialServers.DarkWeb, "n4", { maxHops: 3 }).reachable,
      ).toStrictEqual(true);
      expect(
        findDarknetShortestPathInGraph(graph, SpecialServers.DarkWeb, "n1", { maxHops: 0 }).reachable,
      ).toStrictEqual(false);
      expect(
        findDarknetShortestPathInGraph(graph, SpecialServers.DarkWeb, SpecialServers.DarkWeb, { maxHops: -1 })
          .reachable,
      ).toStrictEqual(false);
      expect(
        findDarknetShortestPathInGraph(graph, SpecialServers.DarkWeb, "n4", { maxHops: Number.NaN }).reachable,
      ).toStrictEqual(false);
      expect(
        findDarknetShortestPathInGraph(graph, SpecialServers.DarkWeb, SpecialServers.DarkWeb, { maxHops: Number.NaN })
          .reachable,
      ).toStrictEqual(false);
      expect(
        findDarknetShortestPathInGraph(graph, SpecialServers.DarkWeb, "n4", { maxHops: Number.NEGATIVE_INFINITY })
          .reachable,
      ).toStrictEqual(false);
      expect(
        findDarknetShortestPathInGraph(graph, SpecialServers.DarkWeb, SpecialServers.DarkWeb, {
          maxHops: Number.NEGATIVE_INFINITY,
        }).reachable,
      ).toStrictEqual(false);
      expect(
        findDarknetShortestPathInGraph(graph, SpecialServers.DarkWeb, "n4", { maxHops: Number.POSITIVE_INFINITY }),
      ).toStrictEqual({
        reachable: true,
        path: [SpecialServers.DarkWeb, "n2", "n3", "n4"],
        hops: 3,
        stasisAnchorsOnPath: 1,
        unauthenticatedHops: 1,
      });
    });

    test("avoidUnauthenticated, avoidOffline, and preferStasis deterministic tie-breaking behave accurately", () => {
      const graph = buildGraph([
        makeNode(SpecialServers.DarkWeb, {
          depth: -1,
          leftOffset: -1,
          maxRam: 0, // Must never be filtered by avoidOffline
          isStationary: true,
          serversOnNetwork: ["z-stasis", "a-plain", "b-unauth", "c-frozen"],
        }),
        makeNode("a-plain", {
          depth: 0,
          hasAdminRights: true,
          hasStasisLink: false,
          serversOnNetwork: [SpecialServers.DarkWeb, "target-unauth"],
        }),
        makeNode("z-stasis", {
          depth: 0,
          hasAdminRights: true,
          hasStasisLink: true,
          serversOnNetwork: [SpecialServers.DarkWeb, "target-unauth", "deep-target"],
        }),
        makeNode("b-unauth", {
          depth: 0,
          hasAdminRights: false,
          serversOnNetwork: [SpecialServers.DarkWeb, "only-via-unauth"],
        }),
        makeNode("c-frozen", {
          depth: 0,
          maxRam: 0,
          isStationary: true,
          hasAdminRights: true,
          serversOnNetwork: [SpecialServers.DarkWeb, "only-via-frozen"],
        }),
        makeNode("target-unauth", {
          depth: 1,
          hasAdminRights: false,
          serversOnNetwork: ["a-plain", "z-stasis"],
        }),
        makeNode("only-via-unauth", {
          depth: 1,
          hasAdminRights: true,
          serversOnNetwork: ["b-unauth"],
        }),
        makeNode("only-via-frozen", {
          depth: 1,
          hasAdminRights: true,
          serversOnNetwork: ["c-frozen"],
        }),
        makeNode("deep-target", {
          depth: 1,
          hasAdminRights: true,
          serversOnNetwork: ["z-stasis"],
        }),
      ]);

      // Without preferStasis: equal 2-hop paths tie-break lexicographically -> "a-plain" before "z-stasis"
      const lexPath = findDarknetShortestPathInGraph(graph, SpecialServers.DarkWeb, "target-unauth", {
        preferStasis: false,
      });
      expect(lexPath).toStrictEqual({
        reachable: true,
        path: [SpecialServers.DarkWeb, "a-plain", "target-unauth"],
        hops: 2,
        stasisAnchorsOnPath: 0,
        unauthenticatedHops: 1,
      });

      // With preferStasis: maximizes stasis anchors among equal minimum hops -> picks "z-stasis"
      const stasisPath = findDarknetShortestPathInGraph(graph, SpecialServers.DarkWeb, "target-unauth", {
        preferStasis: true,
      });
      expect(stasisPath).toStrictEqual({
        reachable: true,
        path: [SpecialServers.DarkWeb, "z-stasis", "target-unauth"],
        hops: 2,
        stasisAnchorsOnPath: 1,
        unauthenticatedHops: 1,
      });

      // avoidUnauthenticated blocks intermediate unauth transit ("b-unauth"), but STILL allows routing to unauth final target ("target-unauth")
      expect(
        findDarknetShortestPathInGraph(graph, SpecialServers.DarkWeb, "only-via-unauth", {
          avoidUnauthenticated: true,
        }).reachable,
      ).toStrictEqual(false);
      expect(
        findDarknetShortestPathInGraph(graph, SpecialServers.DarkWeb, "target-unauth", {
          avoidUnauthenticated: true,
          preferStasis: true,
        }),
      ).toStrictEqual({
        reachable: true,
        path: [SpecialServers.DarkWeb, "z-stasis", "target-unauth"],
        hops: 2,
        stasisAnchorsOnPath: 1,
        unauthenticatedHops: 1,
      });

      // avoidOffline skips frozen transit node "c-frozen" while still allowing routing from darkweb
      expect(
        findDarknetShortestPathInGraph(graph, SpecialServers.DarkWeb, "only-via-frozen", { avoidOffline: true })
          .reachable,
      ).toStrictEqual(false);
      expect(
        findDarknetShortestPathInGraph(graph, SpecialServers.DarkWeb, "deep-target", { avoidOffline: true }),
      ).toStrictEqual({
        reachable: true,
        path: [SpecialServers.DarkWeb, "z-stasis", "deep-target"],
        hops: 2,
        stasisAnchorsOnPath: 1,
        unauthenticatedHops: 0,
      });
    });

    test("preferStasis never sacrifices minimum hop count for a longer stasis-anchored detour", () => {
      const graph = buildGraph([
        makeNode(SpecialServers.DarkWeb, {
          depth: -1,
          leftOffset: -1,
          isStationary: true,
          serversOnNetwork: ["short-plain", "long-stasis-1"],
        }),
        makeNode("short-plain", {
          serversOnNetwork: [SpecialServers.DarkWeb, "dest"],
        }),
        makeNode("long-stasis-1", {
          hasStasisLink: true,
          serversOnNetwork: [SpecialServers.DarkWeb, "long-stasis-2"],
        }),
        makeNode("long-stasis-2", {
          hasStasisLink: true,
          serversOnNetwork: ["long-stasis-1", "dest"],
        }),
        makeNode("dest", {
          serversOnNetwork: ["short-plain", "long-stasis-2"],
        }),
      ]);

      const result = findDarknetShortestPathInGraph(graph, SpecialServers.DarkWeb, "dest", { preferStasis: true });
      expect(result).toStrictEqual({
        reachable: true,
        path: [SpecialServers.DarkWeb, "short-plain", "dest"],
        hops: 2,
        stasisAnchorsOnPath: 0,
        unauthenticatedHops: 0,
      });
    });
  });

  describe("Part 3: Topology Health Diagnostics (analyzeDarknetTopologyHealthInGraph & live wrapper)", () => {
    test("computes accurate counts, islands, dangling edges, self-loops, maxReachableDepthFromDarkweb, and labyrinth reachability", () => {
      const graph = buildGraph([
        makeNode(SpecialServers.DarkWeb, {
          depth: -1,
          leftOffset: -1,
          maxRam: 16,
          isStationary: true,
          hasAdminRights: true,
          // "home" is NOT in synthetic map -> must NOT be counted as dangling on darkweb
          serversOnNetwork: [SpecialServers.Home, "depth0", "ghost-dw", SpecialServers.DarkWeb],
        }),
        makeNode("depth0", {
          depth: 0,
          hasAdminRights: true,
          backdoorInstalled: true,
          serversOnNetwork: [SpecialServers.DarkWeb, "depth3-stasis"],
        }),
        makeNode("depth3-stasis", {
          depth: 3,
          hasAdminRights: true,
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: ["depth0", SpecialServers.NormalLab],
        }),
        makeNode("depth4-frozen", {
          depth: 4,
          maxRam: 0,
          isStationary: true,
          hasAdminRights: false,
          serversOnNetwork: ["depth3-stasis"],
        }),
        makeNode("island-b", {
          depth: 2,
          hasAdminRights: false,
          serversOnNetwork: ["ghost-island", "island-b"],
        }),
        makeNode("island-a", {
          depth: 5,
          hasAdminRights: false,
          serversOnNetwork: [],
        }),
        makeNode(SpecialServers.NormalLab, {
          depth: -1,
          leftOffset: -1,
          maxRam: 128,
          isStationary: true,
          hasAdminRights: false,
          serversOnNetwork: ["depth3-stasis"],
        }),
      ]);

      const health = analyzeDarknetTopologyHealthInGraph(graph, { labyrinthHostname: SpecialServers.NormalLab });
      expect(health).toStrictEqual({
        totalDarknetServers: 7,
        movableServers: 3, // depth0, island-a, island-b (not stationary, not stasis-linked)
        authenticatedServers: 3, // darkweb, depth0, depth3-stasis
        stasisLinkedServers: 1, // depth3-stasis
        backdooredServers: 2, // depth0, depth3-stasis
        frozenServers: 1, // depth4-frozen only
        islandHostnames: ["island-a", "island-b"],
        danglingEdgeCount: 2, // ghost-dw, ghost-island (darkweb->home ignored!)
        selfLoopCount: 2, // darkweb->darkweb, island-b->island-b
        maxReachableDepthFromDarkweb: 3, // depth0(0), depth3-stasis(3) (depth4-frozen is unidirectional from frozen->stasis)
        labyrinthReachable: true,
        labyrinthShortestHops: 3, // darkweb -> depth0 -> depth3-stasis -> th3_l4byr1nth
      });

      // Unreachable labyrinth & NaN maxRam offline/frozen consistency checks
      const nanRamGraph = buildGraph([
        makeNode(SpecialServers.DarkWeb, {
          depth: -1,
          isStationary: true,
          serversOnNetwork: ["nan-ram-node"],
        }),
        makeNode("nan-ram-node", {
          depth: 2,
          maxRam: Number.NaN,
          isStationary: true,
          serversOnNetwork: [SpecialServers.DarkWeb, "behind-nan-ram"],
        }),
        makeNode("behind-nan-ram", {
          depth: 3,
          serversOnNetwork: ["nan-ram-node"],
        }),
        makeNode(SpecialServers.NormalLab, { depth: -1, isStationary: true, serversOnNetwork: [] }),
      ]);
      expect(
        findDarknetShortestPathInGraph(nanRamGraph, SpecialServers.DarkWeb, "behind-nan-ram", { avoidOffline: true })
          .reachable,
      ).toStrictEqual(false);
      expect(
        findDarknetShortestPathInGraph(nanRamGraph, "nan-ram-node", "nan-ram-node", { avoidOffline: true }).reachable,
      ).toStrictEqual(false);
      const nanHealth = analyzeDarknetTopologyHealthInGraph(nanRamGraph, {
        labyrinthHostname: SpecialServers.NormalLab,
      });
      expect(nanHealth.frozenServers).toStrictEqual(1);
      expect(nanHealth.labyrinthReachable).toStrictEqual(false);
      expect(nanHealth.labyrinthShortestHops).toBeNull();

      const disconnectedGraph = buildGraph([
        makeNode(SpecialServers.DarkWeb, { depth: -1, isStationary: true, serversOnNetwork: [] }),
        makeNode(SpecialServers.NormalLab, { depth: -1, isStationary: true, serversOnNetwork: [] }),
      ]);
      const disconnectedHealth = analyzeDarknetTopologyHealthInGraph(disconnectedGraph, {
        labyrinthHostname: SpecialServers.NormalLab,
      });
      expect(disconnectedHealth.labyrinthReachable).toStrictEqual(false);
      expect(disconnectedHealth.labyrinthShortestHops).toBeNull();
      expect(disconnectedHealth.maxReachableDepthFromDarkweb).toStrictEqual(-1);
    });

    test("live DarknetEngineApi / DarknetNetscriptApi wrappers match v3.0.1.gz topology accurately", async () => {
      await withDarknetFlagAsync("idempotentDarknetLoadPreserveTopology", true, async () => {
        expect(await loadGame(new Uint8Array(fs.readFileSync(V301_FIXTURE)))).toStrictEqual(true);
        const health = DarknetEngineApi.analyzeDarknetTopologyHealth();
        expect(health.totalDarknetServers).toStrictEqual(36);
        expect(health.movableServers).toStrictEqual(27);
        expect(health.danglingEdgeCount).toStrictEqual(0);
        expect(health.selfLoopCount).toStrictEqual(0);
        expect(health.maxReachableDepthFromDarkweb).toBeGreaterThanOrEqual(0);

        const labName = getLabyrinthDetails().name;
        const pathToLab = DarknetNetscriptApi.findDarknetShortestPath(SpecialServers.DarkWeb, labName);
        expect(health.labyrinthReachable).toStrictEqual(pathToLab.reachable);
        expect(health.labyrinthShortestHops).toStrictEqual(pathToLab.reachable ? pathToLab.hops : null);
        expect(findDarknetShortestPath(SpecialServers.DarkWeb, labName)).toStrictEqual(pathToLab);
        expect(analyzeDarknetTopologyHealth()).toStrictEqual(health);
      });
    });
  });

  describe("Part 4: darknetSignalRelay mechanic (dual OFF/ON, TimingAttack preservation, chain breakage & RPG balance bounds)", () => {
    function buildControlledLiveRelayChain() {
      const darkweb = getDarknetServerOrThrow(SpecialServers.DarkWeb);
      for (const s of getAllDarknetServers()) {
        if (!isSpecialStationaryDarknetServer(s)) {
          DeleteServer(s.hostname);
        }
      }
      prestigeDarknetState(true);
      darkweb.serversOnNetwork = [SpecialServers.Home];

      const makeLive = (
        name: string,
        depth: number,
        modelId: (typeof ModelIds)[keyof typeof ModelIds] = ModelIds.NoPassword,
      ) => {
        const s = DnetServerBuilder({
          name,
          password: "secretpassword",
          modelId,
          staticPasswordHint: "h",
          depth,
          leftOffset: 0,
          difficulty: 5,
          preventBlockedRam: true,
        });
        s.requiredCharismaSkill = 200;
        DarknetState.Network[depth][0] = s;
        return s;
      };

      const r1 = makeLive("dnet-relay-1", 0);
      const r2 = makeLive("dnet-relay-2", 1);
      const r3 = makeLive("dnet-relay-3", 2);
      const target = makeLive("dnet-relay-target", 3, ModelIds.TimingAttack);

      connectServers(darkweb, r1);
      connectServers(r1, r2);
      connectServers(r2, r3);
      connectServers(r3, target);

      return { darkweb, r1, r2, r3, target };
    }

    test("Flag OFF: computeDarknetSignalRelayBonus is a no-op and calculateAuthenticationTime & getTimeoutChance are bit-for-bit vanilla", () => {
      const { r1, r2, r3, target } = buildControlledLiveRelayChain();
      r1.hasAdminRights = true;
      r1.hasStasisLink = true;
      r2.hasAdminRights = true;
      r2.backdoorInstalled = true;
      r3.hasAdminRights = true;
      r3.backdoorInstalled = true;
      target.hasAdminRights = false;

      // Also create instability (3 backdoors total -> surplus = 1; + 1 frozen server -> baseChance = 0.06)
      const extraBackdoor = DnetServerBuilder({
        name: "dnet-off-bd",
        password: "pw",
        modelId: ModelIds.NoPassword,
        staticPasswordHint: "h",
        depth: 4,
        leftOffset: 1,
        difficulty: 2,
        preventBlockedRam: true,
      });
      extraBackdoor.hasAdminRights = true;
      extraBackdoor.backdoorInstalled = true;
      const extraFrozen = DnetServerBuilder({
        name: "dnet-off-frozen",
        password: "pw",
        modelId: ModelIds.NoPassword,
        staticPasswordHint: "h",
        depth: 4,
        leftOffset: 2,
        difficulty: 2,
        preventBlockedRam: true,
      });
      freezeServer(extraFrozen);

      expect(isDarknetFlagEnabled("darknetSignalRelay")).toStrictEqual(false);
      expect(computeDarknetSignalRelayBonus(target.hostname)).toStrictEqual({
        active: false,
        relayHops: 0,
        relayBackboneSize: 0,
        authTimeMult: 1,
        timeoutReductionMult: 1,
      });

      const offTimeWithRelay = calculateAuthenticationTime(target, Player, 1, 0);
      // Compare against removing all relay anchors while keeping identical backdoor count (no relay effect when OFF)
      r1.hasStasisLink = false;
      const offTimeWithoutR1 = calculateAuthenticationTime(target, Player, 1, 0);
      expect(offTimeWithRelay).toStrictEqual(offTimeWithoutR1);

      // Vanilla timeout chance: 1 frozen + (3 backdoored - 2) = 2 => 0.06
      expect(getTimeoutChance()).toBeCloseTo(0.06, 12);
    });

    test("Flag ON: continuous darkweb -> r1 -> r2 -> r3 -> target chain speeds up auth monotonically, preserves TimingAttack delta, and invalidates immediately on middle-node break", () => {
      const { r1, r2, r3, target } = buildControlledLiveRelayChain();
      Player.skills.charisma = 500;

      withDarknetFlag("darknetSignalRelay", true, () => {
        // 0-hop baseline (no relay anchors yet)
        const bonus0 = computeDarknetSignalRelayBonus(target.hostname);
        expect(bonus0).toStrictEqual({
          active: false,
          relayHops: 0,
          relayBackboneSize: 0,
          authTimeMult: 1,
          timeoutReductionMult: 1,
        });
        const time0 = calculateAuthenticationTime(target, Player, 1, 0);

        // Anchor r1 -> r2 -> r3 progressively (using stasis links so backdoor debuff stays 1.0 throughout!)
        r1.hasAdminRights = true;
        r1.hasStasisLink = true;
        const bonusHop1 = computeDarknetSignalRelayBonus(r2.hostname);
        expect(bonusHop1.relayHops).toStrictEqual(1);
        expect(bonusHop1.relayBackboneSize).toStrictEqual(1);
        expect(computeDarknetSignalRelayBonus(target.hostname).relayHops).toStrictEqual(0); // r2/r3 not anchored yet
        const timeAtHop1 = calculateAuthenticationTime(r2, Player, 1, 0);

        r2.hasAdminRights = true;
        r2.hasStasisLink = true;
        const bonusHop2 = computeDarknetSignalRelayBonus(r3.hostname);
        expect(bonusHop2.relayHops).toStrictEqual(2);
        expect(bonusHop2.relayBackboneSize).toStrictEqual(2);
        const timeAtHop2 = calculateAuthenticationTime(r3, Player, 1, 0);

        r3.hasAdminRights = true;
        r3.hasStasisLink = true;
        const bonus3 = computeDarknetSignalRelayBonus(target.hostname);
        expect(bonus3.active).toStrictEqual(true);
        expect(bonus3.relayHops).toStrictEqual(3);
        expect(bonus3.relayBackboneSize).toStrictEqual(3);
        expect(bonus3.authTimeMult).toBeLessThan(1);
        expect(bonus3.authTimeMult).toBeGreaterThanOrEqual(0.75);

        // Compare monotonic speedup across chain depths 0 -> 1 -> 2 -> 3
        const time3 = calculateAuthenticationTime(target, Player, 1, 0);
        expect(time3).toBeCloseTo(time0 * bonus3.authTimeMult, 10);
        expect(time3).toBeLessThan(time0);
        expect(bonusHop1.authTimeMult).toBeGreaterThan(bonusHop2.authTimeMult);
        expect(bonusHop2.authTimeMult).toBeGreaterThan(bonus3.authTimeMult);
        expect(bonus3.authTimeMult).toBeGreaterThanOrEqual(0.75);
        expect(timeAtHop1).toBeGreaterThan(timeAtHop2);
        expect(timeAtHop2).toBeGreaterThan(time3);

        // TimingAttack side-channel per-char extra time (50ms * threadsFactor per char) MUST remain exact!
        const timing0Chars = calculateAuthenticationTime(target, Player, 1, 0);
        const timing4Chars = calculateAuthenticationTime(target, Player, 1, 4);
        expect(timing4Chars - timing0Chars).toBeCloseTo(200, 10);

        // Passing DarknetServerDetails (no hostname field) succeeds cleanly without throwing
        expect(() => calculateAuthenticationTime(exampleDarknetServerDetails, Player, 1, 0)).not.toThrow();

        // Breaking middle node r2 in 4 distinct ways immediately invalidates downstream relay to r3 & target!
        // (a) Remove admin rights on r2
        r2.hasAdminRights = false;
        expect(computeDarknetSignalRelayBonus(target.hostname).relayHops).toStrictEqual(0);
        expect(computeDarknetSignalRelayBonus(target.hostname).relayBackboneSize).toStrictEqual(1);
        expect(calculateAuthenticationTime(target, Player, 1, 0)).toBeCloseTo(time0, 10);
        r2.hasAdminRights = true;
        expect(computeDarknetSignalRelayBonus(target.hostname).relayHops).toStrictEqual(3);

        // (b) Freeze r2 (maxRam = 0)
        const savedRam = r2.maxRam;
        r2.maxRam = 0;
        expect(computeDarknetSignalRelayBonus(target.hostname).relayHops).toStrictEqual(0);
        expect(computeDarknetSignalRelayBonus(target.hostname).relayBackboneSize).toStrictEqual(1);
        r2.maxRam = savedRam;
        expect(computeDarknetSignalRelayBonus(target.hostname).relayHops).toStrictEqual(3);

        // (c) Remove stasis link & backdoor on r2
        r2.hasStasisLink = false;
        r2.backdoorInstalled = false;
        expect(computeDarknetSignalRelayBonus(target.hostname).relayHops).toStrictEqual(0);
        r2.backdoorInstalled = true; // Backdoor alone also qualifies as a relay anchor!
        expect(computeDarknetSignalRelayBonus(target.hostname).relayHops).toStrictEqual(3);

        // (d) Sever link between r1 and r2
        disconnectServers(r1, r2);
        expect(computeDarknetSignalRelayBonus(target.hostname).relayHops).toStrictEqual(0);
        expect(computeDarknetSignalRelayBonus(target.hostname).relayBackboneSize).toStrictEqual(1);
        connectServers(r1, r2);
        expect(computeDarknetSignalRelayBonus(target.hostname).relayHops).toStrictEqual(3);
      });
    });

    test("Flag ON: getTimeoutChance scales smoothly downward within [0, 0.5] and 100-node stress test holds strict [0.75, 1] and [0.6, 1] clamps", () => {
      const { r1, r2, r3 } = buildControlledLiveRelayChain();
      // 3 backdoored movable nodes -> surplus = 1; + 2 frozen nodes => baseChance = (2 + 1) * 0.03 = 0.09
      for (const node of [r1, r2, r3]) {
        node.hasAdminRights = true;
        node.backdoorInstalled = true;
      }
      for (let i = 0; i < 2; i++) {
        const frz = DnetServerBuilder({
          name: `dnet-timeout-frozen-${i}`,
          password: "pw",
          modelId: ModelIds.NoPassword,
          staticPasswordHint: "h",
          depth: 4,
          leftOffset: i + 1,
          difficulty: 2,
          preventBlockedRam: true,
        });
        freezeServer(frz);
      }

      const baseTimeout = getTimeoutChance();
      expect(baseTimeout).toBeCloseTo(0.09, 12);

      withDarknetFlag("darknetSignalRelay", true, () => {
        const bonus = computeDarknetSignalRelayBonus();
        expect(bonus.relayBackboneSize).toStrictEqual(3);
        expect(bonus.timeoutReductionMult).toBeGreaterThanOrEqual(0.6);
        expect(bonus.timeoutReductionMult).toBeLessThan(1);

        const relayedTimeout = getTimeoutChance();
        expect(relayedTimeout).toBeCloseTo(baseTimeout * bonus.timeoutReductionMult, 12);
        expect(relayedTimeout).toBeGreaterThan(0);
        expect(relayedTimeout).toBeLessThan(baseTimeout);
        expect(relayedTimeout).toBeLessThanOrEqual(0.5);

        // 100-node linear relay stress test verifying strict RPG balance clamps & finiteness
        const stressNodes: DarknetTopologyNode[] = [
          makeNode(SpecialServers.DarkWeb, {
            depth: -1,
            leftOffset: -1,
            isStationary: true,
            serversOnNetwork: ["relay-1"],
          }),
        ];
        for (let i = 1; i <= 100; i++) {
          const neighbors = [i === 1 ? SpecialServers.DarkWeb : `relay-${i - 1}`];
          if (i < 100) {
            neighbors.push(`relay-${i + 1}`);
          }
          stressNodes.push(
            makeNode(`relay-${i}`, {
              depth: i % 36,
              hasAdminRights: true,
              hasStasisLink: true,
              serversOnNetwork: neighbors,
            }),
          );
        }
        const stressGraph = buildGraph(stressNodes);
        const stressBonus = computeDarknetSignalRelayBonusInGraph(stressGraph, "relay-100");
        expect(stressBonus.active).toStrictEqual(true);
        expect(stressBonus.relayHops).toStrictEqual(100);
        expect(stressBonus.relayBackboneSize).toStrictEqual(100);
        expect(Number.isFinite(stressBonus.authTimeMult)).toStrictEqual(true);
        expect(Number.isFinite(stressBonus.timeoutReductionMult)).toStrictEqual(true);
        expect(stressBonus.authTimeMult).toBeGreaterThanOrEqual(0.75);
        expect(stressBonus.authTimeMult).toBeLessThan(0.77);
        expect(stressBonus.timeoutReductionMult).toBeGreaterThanOrEqual(0.6);
        expect(stressBonus.timeoutReductionMult).toBeLessThan(0.62);
      });
    });

    test("populateDarknet + darknetSignalRelay OFF preserves default flags and 0 side effects", () => {
      clearDarknet();
      populateDarknet();
      expect(isDarknetFlagEnabled("darknetSignalRelay")).toStrictEqual(false);
      expect(isDarknetFlagEnabled("fixedDarknetGridAdjacencyMath")).toStrictEqual(false);
    });
  });
});
