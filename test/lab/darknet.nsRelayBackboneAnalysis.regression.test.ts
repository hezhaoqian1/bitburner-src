import type { DarknetRelayBackboneAnalysis } from "@nsdefs";
import { Player } from "@player";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { resetDarknetFlags, setDarknetFlag } from "../../src/DarkNet/DarknetFeatureFlags";
import { getDarkscapeNavigator } from "../../src/DarkNet/effects/effects";
import { getDarkNetSave } from "../../src/DarkNet/effects/SaveLoad";
import { prestigeDarknetState } from "../../src/DarkNet/models/DarknetStateStore";
import {
  analyzeDarknetRelayBackbone,
  buildDarknetTopologyNodeMap,
  getAllDarknetServers,
  getAllMovableDarknetServers,
} from "../../src/DarkNet/utils/darknetNetworkUtils";
import {
  analyzeDarknetRelayBackboneInGraph,
  getDarknetSignalRelayBackboneHostsInGraph,
  type DarknetTopologyNode,
} from "../../src/DarkNet/utils/darknetPathfinding";
import { getDarknetServerOrThrow } from "../../src/DarkNet/utils/darknetServerUtils";
import { RamCostConstants } from "../../src/Netscript/RamCostGenerator";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { NetscriptPorts } from "../../src/NetscriptPort";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import type { ScriptFilePath } from "../../src/Paths/ScriptFilePath";
import { calculateRamUsage } from "../../src/Script/RamCalculations";
import * as AllServersModule from "../../src/Server/AllServers";
import { connectServers, GetAllServers, GetServer } from "../../src/Server/AllServers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import type { DarknetServer } from "../../src/Server/DarknetServer";
import {
  fixDoImportIssue,
  getFirstDarknetServerAdjacentToDarkWeb,
  getNS,
  initGameEnvironment,
  setupBasicTestingEnvironment,
} from "../jest/Utilities";

fixDoImportIssue();

function makeNode(hostname: string, overrides: Partial<DarknetTopologyNode> = {}): DarknetTopologyNode {
  return {
    hostname,
    ip: overrides.ip ?? `10.0.0.${hostname.length}`,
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

function isolateServers(targets: readonly DarknetServer[]): void {
  const targetSet = new Set(targets.map((s) => s.hostname));
  for (const server of GetAllServers(true)) {
    if (targetSet.has(server.hostname)) {
      server.serversOnNetwork = [];
    } else if (server.serversOnNetwork.some((neighbor) => targetSet.has(neighbor))) {
      server.serversOnNetwork = server.serversOnNetwork.filter((neighbor) => !targetSet.has(neighbor));
    }
  }
}

/**
 * Brute-force simulation invariant: removing anchor `hostToRemove` from `nodes`
 * MUST reduce the reachable backbone size by strictly `1 + node.dependentBackboneCount`.
 */
function assertBruteForceRemovalInvariant(
  nodes: ReadonlyMap<string, DarknetTopologyNode>,
  analysis: DarknetRelayBackboneAnalysis,
): void {
  setDarknetFlag("darknetSignalRelay", true);
  const baselineReachable = getDarknetSignalRelayBackboneHostsInGraph(nodes);
  expect(baselineReachable.size).toStrictEqual(analysis.backboneSize);

  for (const entry of analysis.nodes) {
    const mutated = new Map<string, DarknetTopologyNode>();
    for (const [host, node] of nodes.entries()) {
      if (host === entry.hostname) {
        mutated.set(host, { ...node, hasStasisLink: false, backdoorInstalled: false });
      } else {
        mutated.set(host, node);
      }
    }
    const afterRemoval = getDarknetSignalRelayBackboneHostsInGraph(mutated);
    expect(afterRemoval.size).toStrictEqual(analysis.backboneSize - 1 - entry.dependentBackboneCount);
    if (analysis.safeToRelocateHostnames.includes(entry.hostname)) {
      expect(entry.isCriticalBridge).toStrictEqual(false);
      expect(afterRemoval.size).toStrictEqual(analysis.backboneSize - 1);
    } else {
      expect(entry.isCriticalBridge).toStrictEqual(true);
      expect(analysis.criticalBridgeHostnames).toContain(entry.hostname);
    }
  }
}

describe("Darknet PR-D19 — Read-Only ns.dnet.analyzeRelayBackbone() Critical Bridge & Stranded Anchor Analyzer", () => {
  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    resetDarknetFlags();
    setupBasicTestingEnvironment();
    prestigeDarknetState(true);
    Player.sourceFiles.set(15, 1);
    getDarkscapeNavigator();
  });

  afterEach(() => {
    prestigeWorkerScripts();
    workerScripts.clear();
    cancelAllPendingSpawns();
    NetscriptPorts.clear();
    if (GetServer(Player.currentServer) !== null) {
      clearDarknet();
    }
    prestigeDarknetState(true);
    resetDarknetFlags();
    jest.restoreAllMocks();
  });

  describe("Pure Layer-1 graph analyzer (analyzeDarknetRelayBackboneInGraph)", () => {
    test("handles empty, missing-darkweb, and zero-anchor graphs while still surfacing stranded disconnected anchors", () => {
      // 1. Empty graph
      expect(analyzeDarknetRelayBackboneInGraph(new Map())).toStrictEqual({
        backboneSize: 0,
        maxRelayDepth: 0,
        nodes: [],
        criticalBridgeHostnames: [],
        safeToRelocateHostnames: [],
        disconnectedAnchorHostnames: [],
      });

      // 2. Missing darkweb with stranded anchors -> backboneSize 0, disconnectedAnchorHostnames sorted
      const noDarkweb = new Map<string, DarknetTopologyNode>([
        ["stranded-z", makeNode("stranded-z", { hasStasisLink: true })],
        ["stranded-a", makeNode("stranded-a", { backdoorInstalled: true })],
        ["not-authed", makeNode("not-authed", { hasStasisLink: true, hasAdminRights: false })],
        ["frozen-anchor", makeNode("frozen-anchor", { hasStasisLink: true, maxRam: 0 })],
      ]);
      expect(analyzeDarknetRelayBackboneInGraph(noDarkweb)).toStrictEqual({
        backboneSize: 0,
        maxRelayDepth: 0,
        nodes: [],
        criticalBridgeHostnames: [],
        safeToRelocateHostnames: [],
        disconnectedAnchorHostnames: ["stranded-a", "stranded-z"],
      });

      // 3. darkweb present, no reachable anchors, plus non-anchors and stranded anchors
      const zeroBackbone = new Map<string, DarknetTopologyNode>([
        [
          SpecialServers.DarkWeb,
          makeNode(SpecialServers.DarkWeb, {
            depth: -1,
            maxRam: 16,
            isStationary: true,
            hasStasisLink: true, // darkweb itself must never be reported as anchor
            serversOnNetwork: ["unanchored-1"],
          }),
        ],
        ["unanchored-1", makeNode("unanchored-1", { serversOnNetwork: [SpecialServers.DarkWeb, "stranded-b"] })],
        ["stranded-b", makeNode("stranded-b", { backdoorInstalled: true, serversOnNetwork: ["unanchored-1"] })],
      ]);
      expect(analyzeDarknetRelayBackboneInGraph(zeroBackbone)).toStrictEqual({
        backboneSize: 0,
        maxRelayDepth: 0,
        nodes: [],
        criticalBridgeHostnames: [],
        safeToRelocateHostnames: [],
        disconnectedAnchorHostnames: ["stranded-b"],
      });
    });

    test("linear chain darkweb <-> r1 <-> r2 <-> r3 identifies exact bridge counts, orderings, and brute-force removal invariant", () => {
      const chain = new Map<string, DarknetTopologyNode>([
        [
          SpecialServers.DarkWeb,
          makeNode(SpecialServers.DarkWeb, {
            ip: "10.0.0.1",
            depth: -1,
            maxRam: 16,
            isStationary: true,
            serversOnNetwork: ["r1"],
          }),
        ],
        [
          "r1",
          makeNode("r1", {
            ip: "10.0.1.1",
            depth: 0,
            hasStasisLink: true,
            backdoorInstalled: true,
            serversOnNetwork: [SpecialServers.DarkWeb, "r2"],
          }),
        ],
        [
          "r2",
          makeNode("r2", {
            ip: "10.0.1.2",
            depth: 1,
            hasStasisLink: false,
            backdoorInstalled: true,
            serversOnNetwork: ["r1", "r3"],
          }),
        ],
        [
          "r3",
          makeNode("r3", {
            ip: "10.0.1.3",
            depth: 2,
            hasStasisLink: true,
            backdoorInstalled: false,
            serversOnNetwork: ["r2", "leaf-1", "leaf-2"],
          }),
        ],
        ["leaf-1", makeNode("leaf-1", { ip: "10.0.2.1", depth: 3, serversOnNetwork: ["r3"] })],
        ["leaf-2", makeNode("leaf-2", { ip: "10.0.2.2", depth: 3, serversOnNetwork: ["r3"] })],
      ]);

      const analysis = analyzeDarknetRelayBackboneInGraph(chain);
      expect(analysis).toStrictEqual({
        backboneSize: 3,
        maxRelayDepth: 3,
        nodes: [
          {
            hostname: "r1",
            relayDepth: 1,
            hasStasisLink: true,
            backdoorInstalled: true,
            isCriticalBridge: true,
            dependentBackboneCount: 2,
            coveredGridNeighbors: 1, // r2
          },
          {
            hostname: "r2",
            relayDepth: 2,
            hasStasisLink: false,
            backdoorInstalled: true,
            isCriticalBridge: true,
            dependentBackboneCount: 1,
            coveredGridNeighbors: 2, // r1, r3
          },
          {
            hostname: "r3",
            relayDepth: 3,
            hasStasisLink: true,
            backdoorInstalled: false,
            isCriticalBridge: false,
            dependentBackboneCount: 0,
            coveredGridNeighbors: 3, // r2, leaf-1, leaf-2
          },
        ],
        criticalBridgeHostnames: ["r1", "r2"],
        safeToRelocateHostnames: ["r3"],
        disconnectedAnchorHostnames: [],
      });
      assertBruteForceRemovalInvariant(chain, analysis);
    });

    test("redundant diamond ring marks all 3 anchors non-critical (0 dependent nodes) and passes brute-force invariant", () => {
      // darkweb <-> a <-> c, darkweb <-> b <-> c
      const diamond = new Map<string, DarknetTopologyNode>([
        [
          SpecialServers.DarkWeb,
          makeNode(SpecialServers.DarkWeb, {
            depth: -1,
            maxRam: 16,
            isStationary: true,
            serversOnNetwork: ["a", "b"],
          }),
        ],
        ["a", makeNode("a", { depth: 0, hasStasisLink: true, serversOnNetwork: [SpecialServers.DarkWeb, "c"] })],
        ["b", makeNode("b", { depth: 0, backdoorInstalled: true, serversOnNetwork: [SpecialServers.DarkWeb, "c"] })],
        ["c", makeNode("c", { depth: 1, hasStasisLink: true, serversOnNetwork: ["a", "b"] })],
      ]);

      const analysis = analyzeDarknetRelayBackboneInGraph(diamond);
      expect(analysis.backboneSize).toStrictEqual(3);
      expect(analysis.maxRelayDepth).toStrictEqual(2);
      expect(analysis.criticalBridgeHostnames).toStrictEqual([]);
      // All 3 have dependentBackboneCount === 0:
      // a covers 1 (c, depth 1), b covers 1 (c, depth 1), c covers 2 (a, b, depth 2)
      expect(analysis.safeToRelocateHostnames).toStrictEqual(["a", "b", "c"]);
      for (const node of analysis.nodes) {
        expect(node.isCriticalBridge).toStrictEqual(false);
        expect(node.dependentBackboneCount).toStrictEqual(0);
      }
      assertBruteForceRemovalInvariant(diamond, analysis);
    });

    test("branching Y-tree validates all deterministic sort tie-breakers for nodes, criticalBridgeHostnames, and safeToRelocateHostnames", () => {
      // darkweb <-> hub-b (depth 1) <-> mid-1 (depth 2) <-> leaf-deep-a (depth 3, 1 neighbor: mid-1)
      //                              \-> mid-2 (depth 2) <-> leaf-deep-b (depth 3, 2 neighbors: mid-2 + extra)
      // darkweb <-> leaf-shallow-z (depth 1, 1 neighbor: g1)
      // darkweb <-> leaf-shallow-a (depth 1, 1 neighbor: g2)
      // darkweb <-> leaf-zero (depth 1, 0 grid neighbors)
      const yTree = new Map<string, DarknetTopologyNode>([
        [
          SpecialServers.DarkWeb,
          makeNode(SpecialServers.DarkWeb, {
            depth: -1,
            maxRam: 16,
            isStationary: true,
            serversOnNetwork: ["hub-b", "leaf-shallow-z", "leaf-shallow-a", "leaf-zero"],
          }),
        ],
        [
          "hub-b",
          makeNode("hub-b", {
            depth: 0,
            hasStasisLink: true,
            serversOnNetwork: [SpecialServers.DarkWeb, "mid-2", "mid-1"],
          }),
        ],
        ["mid-1", makeNode("mid-1", { depth: 1, backdoorInstalled: true, serversOnNetwork: ["hub-b", "leaf-deep-a"] })],
        ["mid-2", makeNode("mid-2", { depth: 1, backdoorInstalled: true, serversOnNetwork: ["hub-b", "leaf-deep-b"] })],
        ["leaf-deep-a", makeNode("leaf-deep-a", { depth: 2, hasStasisLink: true, serversOnNetwork: ["mid-1"] })],
        [
          "leaf-deep-b",
          makeNode("leaf-deep-b", { depth: 2, hasStasisLink: true, serversOnNetwork: ["mid-2", "extra-grid"] }),
        ],
        ["extra-grid", makeNode("extra-grid", { depth: 3, serversOnNetwork: ["leaf-deep-b"] })],
        [
          "leaf-shallow-z",
          makeNode("leaf-shallow-z", {
            depth: 0,
            backdoorInstalled: true,
            serversOnNetwork: [SpecialServers.DarkWeb, "g1"],
          }),
        ],
        ["g1", makeNode("g1", { depth: 1, serversOnNetwork: ["leaf-shallow-z"] })],
        [
          "leaf-shallow-a",
          makeNode("leaf-shallow-a", {
            depth: 0,
            backdoorInstalled: true,
            serversOnNetwork: [SpecialServers.DarkWeb, "g2"],
          }),
        ],
        ["g2", makeNode("g2", { depth: 1, serversOnNetwork: ["leaf-shallow-a"] })],
        [
          "leaf-zero",
          makeNode("leaf-zero", { depth: 0, backdoorInstalled: true, serversOnNetwork: [SpecialServers.DarkWeb] }),
        ],
      ]);

      const analysis = analyzeDarknetRelayBackboneInGraph(yTree);
      expect(analysis.backboneSize).toStrictEqual(8);
      expect(analysis.maxRelayDepth).toStrictEqual(3);

      // nodes: sorted by relayDepth ASC, then hostname ASC
      expect(analysis.nodes.map((n) => `${n.hostname}@${n.relayDepth}`)).toStrictEqual([
        "hub-b@1",
        "leaf-shallow-a@1",
        "leaf-shallow-z@1",
        "leaf-zero@1",
        "mid-1@2",
        "mid-2@2",
        "leaf-deep-a@3",
        "leaf-deep-b@3",
      ]);

      // criticalBridgeHostnames: dependentBackboneCount DESC (hub-b=4, mid-1=1, mid-2=1), then hostname ASC
      expect(analysis.criticalBridgeHostnames).toStrictEqual(["hub-b", "mid-1", "mid-2"]);

      // safeToRelocateHostnames: coveredGridNeighbors ASC -> relayDepth ASC -> hostname ASC
      // leaf-zero (0 cov, d=1) < leaf-shallow-a (1 cov, d=1) < leaf-shallow-z (1 cov, d=1) < leaf-deep-a (1 cov, d=3) < leaf-deep-b (2 cov, d=3)
      expect(analysis.safeToRelocateHostnames).toStrictEqual([
        "leaf-zero",
        "leaf-shallow-a",
        "leaf-shallow-z",
        "leaf-deep-a",
        "leaf-deep-b",
      ]);
      assertBruteForceRemovalInvariant(yTree, analysis);
    });

    test("deduplicates hostname+IP edges and self-loops, excludes non-grid nodes from coveredGridNeighbors, and stays exact on asymmetric directed graphs", () => {
      // Directed edges:
      // darkweb -> a -> b -> c (and darkweb -> b only via IP + duplicate hostname, plus self-loops)
      // Removing a does NOT disconnect b or c because darkweb -> b directly!
      // Removing b disconnects c (dependentBackboneCount: 1)!
      // Only inbound grid edges count in coveredGridNeighbors:
      // g-in -> a (listed twice by hostname + IP) => coveredGridNeighbors(a) === 1 (excluding frozen & darkweb & lab!)
      // a -> g-out (outbound only, g-out has empty serversOnNetwork) => NOT counted in coveredGridNeighbors(a)!
      const directed = new Map<string, DarknetTopologyNode>([
        [
          SpecialServers.DarkWeb,
          makeNode(SpecialServers.DarkWeb, {
            ip: "10.0.0.1",
            depth: -1,
            maxRam: 16,
            isStationary: true,
            serversOnNetwork: ["a", "10.0.1.1", "b", "10.0.1.2"],
          }),
        ],
        [
          "a",
          makeNode("a", {
            ip: "10.0.1.1",
            depth: 0,
            hasStasisLink: true,
            serversOnNetwork: ["a", "10.0.1.1", "b", "g-out"],
          }),
        ],
        [
          "b",
          makeNode("b", {
            ip: "10.0.1.2",
            depth: 1,
            backdoorInstalled: true,
            serversOnNetwork: ["b", "c"],
          }),
        ],
        [
          "c",
          makeNode("c", {
            ip: "10.0.1.3",
            depth: 2,
            hasStasisLink: true,
            serversOnNetwork: [],
          }),
        ],
        [
          "g-in",
          makeNode("g-in", {
            ip: "10.0.2.1",
            depth: 1,
            serversOnNetwork: ["a", "10.0.1.1"], // duplicate hostname + IP -> must count as 1
          }),
        ],
        ["g-out", makeNode("g-out", { ip: "10.0.2.2", depth: 1, serversOnNetwork: [] })],
        ["frozen-in", makeNode("frozen-in", { ip: "10.0.2.3", depth: 1, maxRam: 0, serversOnNetwork: ["a"] })],
        [
          SpecialServers.NormalLab,
          makeNode(SpecialServers.NormalLab, {
            ip: "10.0.2.4",
            depth: 7,
            maxRam: 128,
            serversOnNetwork: ["a"],
          }),
        ],
        // Stranded anchor pointing TO darkweb (wrong direction!) is NOT reachable from darkweb!
        [
          "stranded-oneway",
          makeNode("stranded-oneway", {
            ip: "10.0.9.1",
            depth: 2,
            hasStasisLink: true,
            serversOnNetwork: [SpecialServers.DarkWeb, "a"],
          }),
        ],
      ]);

      const analysis = analyzeDarknetRelayBackboneInGraph(directed);
      expect(analysis.backboneSize).toStrictEqual(3);
      expect(analysis.maxRelayDepth).toStrictEqual(2); // darkweb -> b (1) -> c (2)
      expect(analysis.criticalBridgeHostnames).toStrictEqual(["b"]);
      expect(analysis.disconnectedAnchorHostnames).toStrictEqual(["stranded-oneway"]);

      const nodeA = analysis.nodes.find((n) => n.hostname === "a");
      const nodeB = analysis.nodes.find((n) => n.hostname === "b");
      const nodeC = analysis.nodes.find((n) => n.hostname === "c");
      expect(nodeA).toStrictEqual({
        hostname: "a",
        relayDepth: 1,
        hasStasisLink: true,
        backdoorInstalled: false,
        isCriticalBridge: false,
        dependentBackboneCount: 0,
        // g-in (deduped) + stranded-oneway (active grid node pointing to a) = 2; darkweb, frozen-in, NormalLab, g-out excluded!
        coveredGridNeighbors: 2,
      });
      expect(nodeB).toStrictEqual({
        hostname: "b",
        relayDepth: 1,
        hasStasisLink: false,
        backdoorInstalled: true,
        isCriticalBridge: true,
        dependentBackboneCount: 1,
        coveredGridNeighbors: 1, // a
      });
      expect(nodeC).toStrictEqual({
        hostname: "c",
        relayDepth: 2,
        hasStasisLink: true,
        backdoorInstalled: false,
        isCriticalBridge: false,
        dependentBackboneCount: 0,
        coveredGridNeighbors: 1, // b
      });
      assertBruteForceRemovalInvariant(directed, analysis);
    });
  });

  describe("Live Netscript ns.dnet.analyzeRelayBackbone()", () => {
    test("enforces Darknet access gate, exact 0.5 GB RAM cost, live chain + stranded anchor analysis, and deep immutability", () => {
      // 1. Access gate throws without Darknet access
      Player.sourceFiles.delete(15);
      Player.getHomeComputer().programs = [];
      const nsHome = getNS(SpecialServers.Home);
      expect(() => nsHome.dnet.analyzeRelayBackbone()).toThrow(/You do not have access to the dnet api/);

      // 2. Restore access & verify exact 0.5 GB RAM cost + unchanged existing dnet RAM table
      getDarkscapeNavigator();
      expect(nsHome.getFunctionRamCost("dnet.analyzeRelayBackbone")).toStrictEqual(0.5);
      expect(nsHome.getFunctionRamCost("dnet.recommendNextRelayAnchor")).toStrictEqual(0.5);
      expect(nsHome.getFunctionRamCost("dnet.findShortestPath")).toStrictEqual(0.5);
      expect(nsHome.getFunctionRamCost("dnet.getTopologyHealth")).toStrictEqual(0.5);
      expect(nsHome.getFunctionRamCost("dnet.getRelayStatus")).toStrictEqual(0.25);
      expect(nsHome.getFunctionRamCost("dnet.authenticate")).toStrictEqual(0.4);
      expect(nsHome.getFunctionRamCost("dnet.probe")).toStrictEqual(RamCostConstants.Scan);
      expect(nsHome.getFunctionRamCost("dnet.setStasisLink")).toStrictEqual(12);

      // Static RAM calculation: Base (1.6) + 0.5 = 2.1 GB
      const scriptCode = `
        export async function main(ns) {
          return ns.dnet.analyzeRelayBackbone();
        }
      `;
      const staticRam = calculateRamUsage(scriptCode, "relay-backbone.js" as ScriptFilePath, "home", new Map());
      expect(staticRam.errorMessage).toBeUndefined();
      expect(staticRam.cost).toBeCloseTo(RamCostConstants.Base + 0.5, 6);

      // 3. Deterministic live 2-hop chain darkweb <-> r1 <-> r2 <-> leaf + stranded anchor
      for (const server of getAllDarknetServers()) {
        if (server.hostname === SpecialServers.DarkWeb) {
          continue;
        }
        server.hasStasisLink = false;
        server.backdoorInstalled = false;
        server.hasAdminRights = false;
      }

      const r1Host = getFirstDarknetServerAdjacentToDarkWeb();
      const r1 = getDarknetServerOrThrow(r1Host);
      const movable = getAllMovableDarknetServers().filter((s) => s.hostname !== r1.hostname);
      expect(movable.length).toBeGreaterThanOrEqual(3);
      const [r2, leaf, stranded] = movable;
      isolateServers([r2, leaf, stranded]);

      r1.maxRam = 32;
      r1.hasAdminRights = true;
      r1.hasStasisLink = true;
      r1.backdoorInstalled = true;

      r2.maxRam = 32;
      r2.hasAdminRights = true;
      r2.backdoorInstalled = true;

      leaf.maxRam = 32;
      leaf.hasAdminRights = true;

      stranded.maxRam = 32;
      stranded.hasAdminRights = true;
      stranded.hasStasisLink = true;

      connectServers(r1, r2);
      connectServers(r2, leaf);

      // Prebuilt node map wrapper performs 0 GetAllServers scans
      const prebuilt = buildDarknetTopologyNodeMap();
      const scanSpy = jest.spyOn(AllServersModule, "GetAllServers");
      const fromPrebuilt = analyzeDarknetRelayBackbone(prebuilt);
      expect(scanSpy).not.toHaveBeenCalled();
      scanSpy.mockRestore();

      const ns = getNS(SpecialServers.DarkWeb);
      const saveBefore = JSON.stringify(getDarkNetSave());
      const live = ns.dnet.analyzeRelayBackbone();
      expect(live).toStrictEqual(fromPrebuilt);
      expect(live.backboneSize).toStrictEqual(2);
      expect(live.maxRelayDepth).toStrictEqual(2);
      expect(live.criticalBridgeHostnames).toStrictEqual([r1.hostname]);
      expect(live.safeToRelocateHostnames).toStrictEqual([r2.hostname]);
      expect(live.disconnectedAnchorHostnames).toStrictEqual([stranded.hostname]);
      expect(live.nodes.length).toStrictEqual(2);
      expect(live.nodes[0]).toStrictEqual({
        hostname: r1.hostname,
        relayDepth: 1,
        hasStasisLink: true,
        backdoorInstalled: true,
        isCriticalBridge: true,
        dependentBackboneCount: 1,
        coveredGridNeighbors: live.nodes[0].coveredGridNeighbors,
      });
      expect(live.nodes[0].coveredGridNeighbors).toBeGreaterThanOrEqual(1);
      expect(live.nodes[1]).toStrictEqual({
        hostname: r2.hostname,
        relayDepth: 2,
        hasStasisLink: false,
        backdoorInstalled: true,
        isCriticalBridge: false,
        dependentBackboneCount: 0,
        coveredGridNeighbors: 2, // r1 and leaf
      });

      // 4. Deep immutability & zero side effects / zero save-schema drift
      const snapshotJson = JSON.stringify(live);
      live.backboneSize = 999;
      live.maxRelayDepth = 999;
      live.criticalBridgeHostnames.push("forged");
      live.safeToRelocateHostnames.length = 0;
      live.disconnectedAnchorHostnames.pop();
      live.nodes[0].hostname = "corrupted";
      live.nodes[0].dependentBackboneCount = 999;
      live.nodes.push({
        hostname: "extra",
        relayDepth: 99,
        hasStasisLink: false,
        backdoorInstalled: false,
        isCriticalBridge: false,
        dependentBackboneCount: 0,
        coveredGridNeighbors: 0,
      });

      const liveAgain = ns.dnet.analyzeRelayBackbone();
      expect(JSON.stringify(liveAgain)).toStrictEqual(snapshotJson);
      expect(liveAgain).not.toBe(live);
      expect(liveAgain.nodes).not.toBe(live.nodes);
      expect(liveAgain.nodes[0]).not.toBe(live.nodes[0]);
      expect(JSON.stringify(getDarkNetSave())).toStrictEqual(saveBefore);
    });
  });
});
