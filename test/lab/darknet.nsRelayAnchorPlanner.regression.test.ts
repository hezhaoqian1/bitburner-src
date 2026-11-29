import { AugmentationName } from "@enums";
import type { DarknetRelayAnchorRecommendation, NS } from "@nsdefs";
import { Player } from "@player";
import { PlayerOwnedAugmentation } from "../../src/Augmentation/PlayerOwnedAugmentation";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { resetDarknetFlags, setDarknetFlag } from "../../src/DarkNet/DarknetFeatureFlags";
import { getDarkscapeNavigator } from "../../src/DarkNet/effects/effects";
import { getLabyrinthDetails } from "../../src/DarkNet/effects/labyrinth";
import { getDarkNetSave } from "../../src/DarkNet/effects/SaveLoad";
import { prestigeDarknetState } from "../../src/DarkNet/models/DarknetStateStore";
import {
  buildDarknetTopologyNodeMap,
  getAllDarknetServers,
  getAllMovableDarknetServers,
  recommendNextDarknetRelayAnchor,
} from "../../src/DarkNet/utils/darknetNetworkUtils";
import {
  computeDarknetRelayStatusInGraph,
  recommendNextDarknetRelayAnchorInGraph,
  type DarknetTopologyNode,
} from "../../src/DarkNet/utils/darknetPathfinding";
import { getDarknetServerOrThrow } from "../../src/DarkNet/utils/darknetServerUtils";
import { helpers } from "../../src/Netscript/NetscriptHelpers";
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
  getWorkerScriptAndNS,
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

function callRecommendRaw(ns: Pick<NS, "dnet">, ...args: unknown[]): unknown {
  return (ns.dnet.recommendNextRelayAnchor as unknown as (...rawArgs: unknown[]) => unknown)(...args);
}

/**
 * Simulates anchoring `candidateHost` in a pure topology graph and checks that
 * `computeDarknetRelayStatusInGraph` agrees with the planner's `resultingRelayDepth`.
 */
function simulateAnchoredDepth(nodes: ReadonlyMap<string, DarknetTopologyNode>, candidateHost: string): number {
  const copy = new Map<string, DarknetTopologyNode>();
  for (const [host, node] of nodes.entries()) {
    if (host === candidateHost) {
      copy.set(host, { ...node, hasAdminRights: true, hasStasisLink: true });
    } else {
      copy.set(host, node);
    }
  }
  setDarknetFlag("darknetSignalRelay", true);
  return computeDarknetRelayStatusInGraph(copy, candidateHost).signalRelayHops;
}

describe("Darknet PR-D18 — Read-Only ns.dnet.recommendNextRelayAnchor(options?) Tactical Frontier Planner", () => {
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

  describe("Pure Layer-1 graph planner (recommendNextDarknetRelayAnchorInGraph)", () => {
    test("handles empty/no-darkweb graphs, single-hop darkweb frontier, and multi-hop depth prioritization", () => {
      // 1. Empty graph -> neutral not-found
      expect(recommendNextDarknetRelayAnchorInGraph(new Map())).toStrictEqual({
        found: false,
        hostname: null,
        parentHostname: null,
        resultingRelayDepth: 0,
        newlyCoveredNeighbors: 0,
        hasAdminRights: false,
        hopsToTarget: null,
        currentBackboneSize: 0,
        frontierCandidateCount: 0,
      });

      // 2. Single-hop from darkweb (0 existing anchors)
      const singleHop = new Map<string, DarknetTopologyNode>([
        [
          SpecialServers.DarkWeb,
          makeNode(SpecialServers.DarkWeb, {
            ip: "10.0.0.1",
            depth: -1,
            maxRam: 16,
            isStationary: true,
            serversOnNetwork: ["node-a"],
          }),
        ],
        [
          "node-a",
          makeNode("node-a", {
            ip: "10.0.0.10",
            depth: 0,
            serversOnNetwork: [SpecialServers.DarkWeb, "leaf-1", "leaf-2"],
          }),
        ],
        ["leaf-1", makeNode("leaf-1", { ip: "10.0.0.11", depth: 1, serversOnNetwork: ["node-a"] })],
        ["leaf-2", makeNode("leaf-2", { ip: "10.0.0.12", depth: 1, serversOnNetwork: ["node-a"] })],
      ]);

      const singleRec = recommendNextDarknetRelayAnchorInGraph(singleHop);
      expect(singleRec).toStrictEqual({
        found: true,
        hostname: "node-a",
        parentHostname: SpecialServers.DarkWeb,
        resultingRelayDepth: 1,
        newlyCoveredNeighbors: 2,
        hasAdminRights: true,
        hopsToTarget: null,
        currentBackboneSize: 0,
        frontierCandidateCount: 1,
      });

      // 3. Multi-hop extension: darkweb <-> r1 <-> r2; frontier has shallow-1 (depth 1) vs deep-3 (depth 3)
      const multiHop = new Map<string, DarknetTopologyNode>([
        [
          SpecialServers.DarkWeb,
          makeNode(SpecialServers.DarkWeb, {
            ip: "10.0.0.1",
            depth: -1,
            maxRam: 16,
            isStationary: true,
            serversOnNetwork: ["r1", "shallow-1"],
          }),
        ],
        [
          "r1",
          makeNode("r1", {
            ip: "10.0.1.1",
            depth: 0,
            hasStasisLink: true,
            serversOnNetwork: [SpecialServers.DarkWeb, "r2"],
          }),
        ],
        [
          "r2",
          makeNode("r2", {
            ip: "10.0.1.2",
            depth: 1,
            backdoorInstalled: true,
            serversOnNetwork: ["r1", "deep-3"],
          }),
        ],
        [
          "shallow-1",
          makeNode("shallow-1", {
            ip: "10.0.2.1",
            depth: 0,
            serversOnNetwork: [SpecialServers.DarkWeb, "s-leaf-a", "s-leaf-b", "s-leaf-c"],
          }),
        ],
        ["s-leaf-a", makeNode("s-leaf-a", { ip: "10.0.2.2", depth: 1, serversOnNetwork: ["shallow-1"] })],
        ["s-leaf-b", makeNode("s-leaf-b", { ip: "10.0.2.3", depth: 1, serversOnNetwork: ["shallow-1"] })],
        ["s-leaf-c", makeNode("s-leaf-c", { ip: "10.0.2.4", depth: 1, serversOnNetwork: ["shallow-1"] })],
        [
          "deep-3",
          makeNode("deep-3", {
            ip: "10.0.3.1",
            depth: 2,
            serversOnNetwork: ["r2", "d-leaf"],
          }),
        ],
        ["d-leaf", makeNode("d-leaf", { ip: "10.0.3.2", depth: 3, serversOnNetwork: ["deep-3"] })],
      ]);

      const multiRec = recommendNextDarknetRelayAnchorInGraph(multiHop);
      expect(multiRec).toStrictEqual({
        found: true,
        hostname: "deep-3",
        parentHostname: "r2",
        resultingRelayDepth: 3,
        // Both r2 (oldHops 2 -> 3) and d-leaf (oldHops 0 -> 3) gain strictly higher relay depth!
        newlyCoveredNeighbors: 2,
        hasAdminRights: true,
        hopsToTarget: null,
        currentBackboneSize: 2,
        frontierCandidateCount: 2,
      });
      expect(simulateAnchoredDepth(multiHop, "deep-3")).toStrictEqual(multiRec.resultingRelayDepth);
    });

    test("shortcut-to-darkweb BFS depth theorem: candidate attached to both darkweb and r2 receives resultingRelayDepth === 1 and parentHostname === darkweb", () => {
      const graph = new Map<string, DarknetTopologyNode>([
        [
          SpecialServers.DarkWeb,
          makeNode(SpecialServers.DarkWeb, {
            ip: "10.0.0.1",
            depth: -1,
            maxRam: 16,
            isStationary: true,
            serversOnNetwork: ["r1", "shortcut-c"],
          }),
        ],
        [
          "r1",
          makeNode("r1", {
            ip: "10.0.1.1",
            depth: 0,
            hasStasisLink: true,
            serversOnNetwork: [SpecialServers.DarkWeb, "r2"],
          }),
        ],
        [
          "r2",
          makeNode("r2", {
            ip: "10.0.1.2",
            depth: 1,
            backdoorInstalled: true,
            serversOnNetwork: ["r1", "shortcut-c"],
          }),
        ],
        [
          "shortcut-c",
          makeNode("shortcut-c", {
            ip: "10.0.1.3",
            depth: 1,
            serversOnNetwork: [SpecialServers.DarkWeb, "r2", "tail"],
          }),
        ],
        ["tail", makeNode("tail", { ip: "10.0.1.4", depth: 2, serversOnNetwork: ["shortcut-c"] })],
      ]);

      const rec = recommendNextDarknetRelayAnchorInGraph(graph);
      expect(rec).toStrictEqual({
        found: true,
        hostname: "shortcut-c",
        parentHostname: SpecialServers.DarkWeb,
        resultingRelayDepth: 1,
        // tail has oldHops 0 -> 1; r2 already has oldHops 2 (not < 1), so ONLY tail gains!
        newlyCoveredNeighbors: 1,
        hasAdminRights: true,
        hopsToTarget: null,
        currentBackboneSize: 2,
        frontierCandidateCount: 1,
      });
      // Exact BFS theorem: anchoring shortcut-c places it at depth 1 (shortest path from darkweb!), NOT depth 3
      expect(simulateAnchoredDepth(graph, "shortcut-c")).toStrictEqual(2);
      // Note: shortcut-c's own relayDepthMap entry is 1, while its resolveRelayHopsForTarget sees neighbor r2 at depth 2.
      // Let's also verify directly when r2 is NOT pointed back by shortcut-c:
      const oneWay = new Map(graph);
      oneWay.set("shortcut-c", makeNode("shortcut-c", { ip: "10.0.1.3", depth: 1, serversOnNetwork: ["tail"] }));
      expect(simulateAnchoredDepth(oneWay, "shortcut-c")).toStrictEqual(1);
      expect(recommendNextDarknetRelayAnchorInGraph(oneWay).resultingRelayDepth).toStrictEqual(1);
      expect(recommendNextDarknetRelayAnchorInGraph(oneWay).parentHostname).toStrictEqual(SpecialServers.DarkWeb);
    });

    test("tie-breaking order: newlyCoveredNeighbors, requireAuthenticated (true vs false + rooted preference), and lexicographic hostname", () => {
      // Equal depth (2): cand-b covers 2 new leaves vs cand-a covers 1 new leaf -> cand-b wins
      const covGraph = new Map<string, DarknetTopologyNode>([
        [
          SpecialServers.DarkWeb,
          makeNode(SpecialServers.DarkWeb, { depth: -1, maxRam: 16, isStationary: true, serversOnNetwork: ["r1"] }),
        ],
        [
          "r1",
          makeNode("r1", {
            depth: 0,
            hasStasisLink: true,
            serversOnNetwork: [SpecialServers.DarkWeb, "cand-a", "cand-b"],
          }),
        ],
        ["cand-a", makeNode("cand-a", { depth: 1, serversOnNetwork: ["r1", "leaf-a1"] })],
        ["cand-b", makeNode("cand-b", { depth: 1, serversOnNetwork: ["r1", "leaf-b1", "leaf-b2"] })],
        ["leaf-a1", makeNode("leaf-a1", { depth: 2, serversOnNetwork: ["cand-a"] })],
        ["leaf-b1", makeNode("leaf-b1", { depth: 2, serversOnNetwork: ["cand-b"] })],
        ["leaf-b2", makeNode("leaf-b2", { depth: 2, serversOnNetwork: ["cand-b"] })],
      ]);

      const covRec = recommendNextDarknetRelayAnchorInGraph(covGraph);
      expect(covRec.hostname).toStrictEqual("cand-b");
      expect(covRec.resultingRelayDepth).toStrictEqual(2);
      expect(covRec.newlyCoveredNeighbors).toStrictEqual(3); // r1 (1->2) + leaf-b1 + leaf-b2

      // Equal depth AND equal coverage: lexicographic hostname tie-break (cand-alpha beats cand-zeta)
      const lexGraph = new Map<string, DarknetTopologyNode>([
        [
          SpecialServers.DarkWeb,
          makeNode(SpecialServers.DarkWeb, { depth: -1, maxRam: 16, isStationary: true, serversOnNetwork: ["r1"] }),
        ],
        [
          "r1",
          makeNode("r1", {
            depth: 0,
            hasStasisLink: true,
            // Deliberately insert cand-zeta before cand-alpha
            serversOnNetwork: [SpecialServers.DarkWeb, "cand-zeta", "cand-alpha"],
          }),
        ],
        ["cand-zeta", makeNode("cand-zeta", { depth: 1, serversOnNetwork: ["r1"] })],
        ["cand-alpha", makeNode("cand-alpha", { depth: 1, serversOnNetwork: ["r1"] })],
      ]);

      expect(recommendNextDarknetRelayAnchorInGraph(lexGraph).hostname).toStrictEqual("cand-alpha");

      // requireAuthenticated: true excludes unauthed frontier; false surfaces unauthed frontier & prefers rooted on tie
      const authGraph = new Map<string, DarknetTopologyNode>([
        [
          SpecialServers.DarkWeb,
          makeNode(SpecialServers.DarkWeb, { depth: -1, maxRam: 16, isStationary: true, serversOnNetwork: ["r1"] }),
        ],
        [
          "r1",
          makeNode("r1", {
            depth: 0,
            hasStasisLink: true,
            serversOnNetwork: [SpecialServers.DarkWeb, "unauthed-a", "authed-z"],
          }),
        ],
        ["unauthed-a", makeNode("unauthed-a", { depth: 1, hasAdminRights: false, serversOnNetwork: ["r1"] })],
        ["authed-z", makeNode("authed-z", { depth: 1, hasAdminRights: true, serversOnNetwork: ["r1"] })],
      ]);

      const defaultAuth = recommendNextDarknetRelayAnchorInGraph(authGraph);
      expect(defaultAuth.hostname).toStrictEqual("authed-z");
      expect(defaultAuth.frontierCandidateCount).toStrictEqual(1);
      expect(defaultAuth.hasAdminRights).toStrictEqual(true);

      // requireAuthenticated: false sees both candidates, prefers rooted authed-z over unauthed-a on depth/coverage tie
      const allowUnauthedTie = recommendNextDarknetRelayAnchorInGraph(authGraph, { requireAuthenticated: false });
      expect(allowUnauthedTie.hostname).toStrictEqual("authed-z");
      expect(allowUnauthedTie.frontierCandidateCount).toStrictEqual(2);
      expect(allowUnauthedTie.hasAdminRights).toStrictEqual(true);

      // When ONLY unauthed candidates exist: default returns found=false; requireAuthenticated: false surfaces unauthed-a
      authGraph.delete("authed-z");
      const noneAuthed = recommendNextDarknetRelayAnchorInGraph(authGraph);
      expect(noneAuthed).toStrictEqual({
        found: false,
        hostname: null,
        parentHostname: null,
        resultingRelayDepth: 0,
        newlyCoveredNeighbors: 0,
        hasAdminRights: false,
        hopsToTarget: null,
        currentBackboneSize: 1,
        frontierCandidateCount: 0,
      });

      const unauthedSurfaced = recommendNextDarknetRelayAnchorInGraph(authGraph, { requireAuthenticated: false });
      expect(unauthedSurfaced).toStrictEqual({
        found: true,
        hostname: "unauthed-a",
        parentHostname: "r1",
        resultingRelayDepth: 2,
        newlyCoveredNeighbors: 1,
        hasAdminRights: false,
        hopsToTarget: null,
        currentBackboneSize: 1,
        frontierCandidateCount: 1,
      });
    });

    test("targetHost steering by hostname & IP (incl. hopsToTarget === 0), unknown/unreachable/frozen fallback, exclusion of all 8 Labs (even mutated depth >= 0), and asymmetric directed graph exactness", () => {
      const steerGraph = new Map<string, DarknetTopologyNode>([
        [
          SpecialServers.DarkWeb,
          makeNode(SpecialServers.DarkWeb, {
            ip: "10.0.0.1",
            depth: -1,
            maxRam: 16,
            isStationary: true,
            serversOnNetwork: ["r1", "west-1"],
          }),
        ],
        [
          "r1",
          makeNode("r1", {
            ip: "10.0.1.1",
            depth: 0,
            hasStasisLink: true,
            serversOnNetwork: [SpecialServers.DarkWeb, "east-2"],
          }),
        ],
        [
          "east-2",
          makeNode("east-2", {
            ip: "10.0.1.2",
            depth: 1,
            serversOnNetwork: ["r1"],
          }),
        ],
        [
          "west-1",
          makeNode("west-1", {
            ip: "10.0.2.1",
            depth: 0,
            serversOnNetwork: [SpecialServers.DarkWeb, "mid-west"],
          }),
        ],
        [
          "mid-west",
          makeNode("mid-west", {
            ip: "10.0.2.2",
            depth: 1,
            serversOnNetwork: ["west-1", "goal-target"],
          }),
        ],
        [
          "goal-target",
          makeNode("goal-target", {
            ip: "10.0.2.99",
            depth: 2,
            serversOnNetwork: ["mid-west"],
          }),
        ],
        [
          "island-target",
          makeNode("island-target", {
            ip: "10.0.9.1",
            depth: 3,
            serversOnNetwork: [],
          }),
        ],
        [
          "frozen-target",
          makeNode("frozen-target", {
            ip: "10.0.9.2",
            depth: 2,
            maxRam: 0,
            serversOnNetwork: ["west-1"],
          }),
        ],
      ]);

      // Without targetHost: east-2 wins (depth 2 > west-1 depth 1)
      expect(recommendNextDarknetRelayAnchorInGraph(steerGraph).hostname).toStrictEqual("east-2");

      // With targetHost "goal-target" (by hostname AND by IP): west-1 (hopsToTarget 2) beats east-2 (hopsToTarget 4)
      const byName = recommendNextDarknetRelayAnchorInGraph(steerGraph, { targetHost: "goal-target" });
      const byIp = recommendNextDarknetRelayAnchorInGraph(steerGraph, { targetHost: "10.0.2.99" });
      expect(byName).toStrictEqual(byIp);
      expect(byName.hostname).toStrictEqual("west-1");
      expect(byName.hopsToTarget).toStrictEqual(2);
      expect(byName.resultingRelayDepth).toStrictEqual(1);

      // When targetHost IS itself a frontier candidate -> hopsToTarget === 0 wins immediately
      const directFrontierTarget = recommendNextDarknetRelayAnchorInGraph(steerGraph, { targetHost: "west-1" });
      expect(directFrontierTarget.hostname).toStrictEqual("west-1");
      expect(directFrontierTarget.hopsToTarget).toStrictEqual(0);

      // Unknown / unreachable / frozen targetHost -> hopsToTarget: null, gracefully falls back to depth ranking (east-2)
      for (const badTarget of ["nonexistent", "island-target", "frozen-target", ""]) {
        const fallback = recommendNextDarknetRelayAnchorInGraph(steerGraph, { targetHost: badTarget });
        expect(fallback.hostname).toStrictEqual("east-2");
        expect(fallback.hopsToTarget).toBeNull();
      }

      // Exclusion of darkweb, frozen, non-darknet, and ALL 8 Labyrinth hostnames (even with mutated depth: 7 & maxRam: 128!)
      const allLabs: readonly string[] = [
        SpecialServers.NormalLab,
        SpecialServers.CruelLab,
        SpecialServers.MercilessLab,
        SpecialServers.UberLab,
        SpecialServers.EternalLab,
        SpecialServers.EndlessLab,
        SpecialServers.FinalLab,
        SpecialServers.BonusLab,
      ];
      const exclusionGraph = new Map<string, DarknetTopologyNode>([
        [
          SpecialServers.DarkWeb,
          makeNode(SpecialServers.DarkWeb, {
            ip: "10.0.0.1",
            depth: -1,
            maxRam: 16,
            isStationary: true,
            serversOnNetwork: ["frozen-cand", "home-cand", ...allLabs],
          }),
        ],
        [
          "frozen-cand",
          makeNode("frozen-cand", {
            ip: "10.0.0.2",
            depth: 0,
            maxRam: 0,
            serversOnNetwork: [SpecialServers.DarkWeb],
          }),
        ],
        [
          "home-cand",
          makeNode("home-cand", {
            ip: "10.0.0.3",
            isDarknet: false,
            depth: 0,
            maxRam: 64,
            serversOnNetwork: [SpecialServers.DarkWeb],
          }),
        ],
      ]);
      allLabs.forEach((labHost, idx) => {
        exclusionGraph.set(
          labHost,
          makeNode(labHost, {
            ip: `10.0.4.${idx + 1}`,
            depth: 7,
            maxRam: 128,
            isStationary: false,
            serversOnNetwork: [SpecialServers.DarkWeb],
          }),
        );
      });
      expect(recommendNextDarknetRelayAnchorInGraph(exclusionGraph)).toStrictEqual({
        found: false,
        hostname: null,
        parentHostname: null,
        resultingRelayDepth: 0,
        newlyCoveredNeighbors: 0,
        hasAdminRights: false,
        hopsToTarget: null,
        currentBackboneSize: 0,
        frontierCandidateCount: 0,
      });

      // Asymmetric directed graph:
      // darkweb -> cand-dir (so cand-dir IS on frontier);
      // inbound-node -> cand-dir (counts in newlyCoveredNeighbors!);
      // cand-dir -> outbound-only (does NOT point back to cand-dir, so outbound-only does NOT gain hops!)
      const directedGraph = new Map<string, DarknetTopologyNode>([
        [
          SpecialServers.DarkWeb,
          makeNode(SpecialServers.DarkWeb, {
            depth: -1,
            maxRam: 16,
            isStationary: true,
            serversOnNetwork: ["cand-dir"],
          }),
        ],
        ["cand-dir", makeNode("cand-dir", { depth: 0, serversOnNetwork: ["outbound-only"] })],
        ["inbound-node", makeNode("inbound-node", { depth: 1, serversOnNetwork: ["cand-dir"] })],
        ["outbound-only", makeNode("outbound-only", { depth: 1, serversOnNetwork: [] })],
      ]);
      const dirRec = recommendNextDarknetRelayAnchorInGraph(directedGraph);
      expect(dirRec).toStrictEqual({
        found: true,
        hostname: "cand-dir",
        parentHostname: SpecialServers.DarkWeb,
        resultingRelayDepth: 1,
        newlyCoveredNeighbors: 1, // ONLY inbound-node!
        hasAdminRights: true,
        hopsToTarget: null,
        currentBackboneSize: 0,
        frontierCandidateCount: 1,
      });
    });
  });

  describe("Live Netscript ns.dnet.recommendNextRelayAnchor(options?)", () => {
    test("enforces Darknet access gate, exact 0.5 GB RAM cost, strict option validation + prototype-pollution immunity", () => {
      // 1. Access gate throws without Darknet access
      Player.sourceFiles.delete(15);
      Player.getHomeComputer().programs = [];
      const nsHome = getNS(SpecialServers.Home);
      expect(() => nsHome.dnet.recommendNextRelayAnchor()).toThrow(/You do not have access to the dnet api/);

      // 2. Restore access & verify exact 0.5 GB RAM cost + unchanged existing dnet RAM table
      getDarkscapeNavigator();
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
          return ns.dnet.recommendNextRelayAnchor({ requireAuthenticated: true });
        }
      `;
      const staticRam = calculateRamUsage(scriptCode, "relay-planner.js" as ScriptFilePath, "home", new Map());
      expect(staticRam.errorMessage).toBeUndefined();
      expect(staticRam.cost).toBeCloseTo(RamCostConstants.Base + 0.5, 6);

      // 3. Strict option validation
      expect(() => callRecommendRaw(nsHome, 123)).toThrow(/options.*object/i);
      expect(() => callRecommendRaw(nsHome, "darkweb")).toThrow(/options.*object/i);
      expect(() => callRecommendRaw(nsHome, true)).toThrow(/options.*object/i);
      expect(() => callRecommendRaw(nsHome, [])).toThrow(/options.*object/i);
      expect(() => callRecommendRaw(nsHome, { requireAuthenticated: "true" })).toThrow(/requireAuthenticated/i);
      expect(() => callRecommendRaw(nsHome, { targetHost: 42 })).toThrow(/targetHost/i);
      expect(() => callRecommendRaw(nsHome, { targetHost: {} })).toThrow(/targetHost/i);
      expect(() => callRecommendRaw(nsHome, { targetHost: [] })).toThrow(/targetHost/i);
      expect(() => callRecommendRaw(nsHome, { targetHost: true })).toThrow(/targetHost/i);

      // Accepts omitted, undefined, and null options identically
      const rOmitted = nsHome.dnet.recommendNextRelayAnchor();
      const rUndef = nsHome.dnet.recommendNextRelayAnchor(undefined);
      const rNull = callRecommendRaw(nsHome, null) as DarknetRelayAnchorRecommendation;
      expect(rUndef).toStrictEqual(rOmitted);
      expect(rNull).toStrictEqual(rOmitted);

      // 4. Prototype-pollution immunity (inherited Object.prototype options must be ignored via Object.hasOwn)
      Object.defineProperty(Object.prototype, "requireAuthenticated", {
        value: "forged-non-boolean",
        configurable: true,
        writable: true,
      });
      Object.defineProperty(Object.prototype, "targetHost", {
        value: 99999,
        configurable: true,
        writable: true,
      });
      try {
        expect(nsHome.dnet.recommendNextRelayAnchor({})).toStrictEqual(rOmitted);
      } finally {
        Reflect.deleteProperty(Object.prototype, "requireAuthenticated");
        Reflect.deleteProperty(Object.prototype, "targetHost");
      }
    });

    test("steers by hostname & IP, stays read-only/immutable with 0 save drift, and matches live setStasisLink + ns.dnet.getRelayStatus simulation", async () => {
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
      expect(movable.length).toBeGreaterThanOrEqual(4);
      const [r2, candDeep, candWest, goalLeaf] = movable;

      isolateServers([r2, candDeep, candWest, goalLeaf]);

      // Build deterministic live topology:
      // darkweb <-> r1 (stasis, depth 1) <-> r2 (backdoor, depth 2) <-> candDeep (authed, frontier depth 3)
      // darkweb <-> candWest (authed, frontier depth 1) <-> goalLeaf (authed)
      const darkweb = getDarknetServerOrThrow(SpecialServers.DarkWeb);
      r1.maxRam = 32;
      r1.hasAdminRights = true;
      r1.hasStasisLink = true;

      r2.maxRam = 32;
      r2.hasAdminRights = true;
      r2.backdoorInstalled = true;

      candDeep.maxRam = 32;
      candDeep.hasAdminRights = true;
      candDeep.depth = 2;

      candWest.maxRam = 32;
      candWest.hasAdminRights = true;
      candWest.depth = 0;

      goalLeaf.maxRam = 32;
      goalLeaf.hasAdminRights = true;
      goalLeaf.depth = 1;

      connectServers(r1, r2);
      connectServers(r2, candDeep);
      connectServers(darkweb, candWest);
      connectServers(candWest, goalLeaf);

      // Connect live Labyrinth with mutated depth 7 to verify live exclusion too
      const lab = getLabyrinthDetails().lab;
      if (lab) {
        connectServers(r2, lab);
        lab.maxRam = 128;
        lab.hasAdminRights = true;
        lab.depth = 7;
        lab.isStationary = false;
      }

      const ns = getNS(SpecialServers.DarkWeb);

      // Prebuilt node map wrapper uses 0 GetAllServers scans
      const prebuilt = buildDarknetTopologyNodeMap();
      const scanSpy = jest.spyOn(AllServersModule, "GetAllServers");
      const fromPrebuilt = recommendNextDarknetRelayAnchor({}, prebuilt);
      expect(scanSpy).not.toHaveBeenCalled();
      scanSpy.mockRestore();

      // Default recommendation picks candDeep (depth 3 > candWest depth 1) and never picks Labyrinth
      const recDefault = ns.dnet.recommendNextRelayAnchor();
      expect(recDefault).toStrictEqual(fromPrebuilt);
      expect(recDefault.found).toStrictEqual(true);
      expect(recDefault.hostname).toStrictEqual(candDeep.hostname);
      expect(recDefault.parentHostname).toStrictEqual(r2.hostname);
      expect(recDefault.resultingRelayDepth).toStrictEqual(3);
      expect(recDefault.currentBackboneSize).toStrictEqual(2);
      expect(recDefault.frontierCandidateCount).toStrictEqual(2);
      expect(recDefault.hopsToTarget).toBeNull();

      // targetHost steering by hostname & IP steers cleanly to candWest (hopsToTarget === 1 to goalLeaf)
      const recSteerHost = ns.dnet.recommendNextRelayAnchor({ targetHost: goalLeaf.hostname });
      const recSteerIp = ns.dnet.recommendNextRelayAnchor({ targetHost: goalLeaf.ip });
      expect(recSteerIp).toStrictEqual(recSteerHost);
      expect(recSteerHost.hostname).toStrictEqual(candWest.hostname);
      expect(recSteerHost.parentHostname).toStrictEqual(SpecialServers.DarkWeb);
      expect(recSteerHost.resultingRelayDepth).toStrictEqual(1);
      expect(recSteerHost.hopsToTarget).toStrictEqual(1);

      // Defensive immutability & zero side effects / zero save-schema drift
      const saveBefore = JSON.stringify(getDarkNetSave());
      const snapshot = { ...recDefault };
      recDefault.found = false;
      recDefault.hostname = "mutated";
      recDefault.parentHostname = "mutated";
      recDefault.resultingRelayDepth = 999;
      recDefault.newlyCoveredNeighbors = 999;
      recDefault.hasAdminRights = false;
      recDefault.hopsToTarget = 999;
      recDefault.currentBackboneSize = 999;
      recDefault.frontierCandidateCount = 999;

      const recAgain = ns.dnet.recommendNextRelayAnchor();
      expect(recAgain).toStrictEqual(snapshot);
      expect(recAgain).not.toBe(recDefault);
      expect(JSON.stringify(getDarkNetSave())).toStrictEqual(saveBefore);

      // Simulate actually applying ns.dnet.setStasisLink(true) on recommended candDeep and verify agreement with ns.dnet.getRelayStatus!
      Player.augmentations.push(new PlayerOwnedAugmentation(AugmentationName.TheBrokenWings));
      setDarknetFlag("darknetSignalRelay", true);
      const { ws, ns: nsCand } = getWorkerScriptAndNS(candDeep.hostname);
      candDeep.runScript(ws.scriptRef);
      workerScripts.set(ws.pid, ws);

      const delaySpy = jest.spyOn(helpers, "netscriptDelay").mockResolvedValue(undefined);
      try {
        const linkRes = await nsCand.dnet.setStasisLink(true);
        expect(linkRes.success).toStrictEqual(true);
      } finally {
        delaySpy.mockRestore();
      }

      const postStatus = ns.dnet.getRelayStatus(candDeep.hostname);
      expect(postStatus.signalRelayHops).toStrictEqual(snapshot.resultingRelayDepth);
      expect(postStatus.relayBackboneSize).toStrictEqual(snapshot.currentBackboneSize + 1);

      // After anchoring candDeep, it is no longer a frontier candidate -> next recommendation switches to candWest!
      const nextRec = ns.dnet.recommendNextRelayAnchor();
      expect(nextRec.found).toStrictEqual(true);
      expect(nextRec.hostname).toStrictEqual(candWest.hostname);
      expect(nextRec.currentBackboneSize).toStrictEqual(3);
      expect(nextRec.frontierCandidateCount).toStrictEqual(1);
    });
  });
});
