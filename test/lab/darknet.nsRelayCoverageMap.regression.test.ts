import { jest } from "@jest/globals";
import { Player } from "@player";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { resetDarknetFlags, setDarknetFlag } from "../../src/DarkNet/DarknetFeatureFlags";
import { getDarkscapeNavigator } from "../../src/DarkNet/effects/effects";
import { getDarkNetSave } from "../../src/DarkNet/effects/SaveLoad";
import { prestigeDarknetState } from "../../src/DarkNet/models/DarknetStateStore";
import * as darknetNetworkUtils from "../../src/DarkNet/utils/darknetNetworkUtils";
import {
  getDarknetRelayCoverageMapInGraph,
  type DarknetRelayCoverageMap,
  type DarknetRelayCoverageMapOptions,
  type DarknetRelayCoverageRole,
  type DarknetTopologyNode,
} from "../../src/DarkNet/utils/darknetPathfinding";
import { RamCostConstants } from "../../src/Netscript/RamCostGenerator";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { NetscriptPorts } from "../../src/NetscriptPort";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import type { ScriptFilePath } from "../../src/Paths/ScriptFilePath";
import { calculateRamUsage } from "../../src/Script/RamCalculations";
import * as AllServersModule from "../../src/Server/AllServers";
import { AddToAllServers, DeleteServer, GetServer } from "../../src/Server/AllServers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { DarknetServer } from "../../src/Server/DarknetServer";
import type { IPAddress } from "../../src/Types/strings";
import { fixDoImportIssue, getNS, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function makeNode(hostname: string, overrides: Partial<DarknetTopologyNode> = {}): DarknetTopologyNode {
  return Object.freeze({
    hostname,
    ip: overrides.ip ?? `10.4.0.${hostname.length}`,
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

describe("Darknet PR-D24 — Read-Only ns.dnet.getRelayCoverageMap(options?) Fleet Coverage Map", () => {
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

  describe("Pure Layer-1 single-BFS coverage map (getDarknetRelayCoverageMapInGraph)", () => {
    test("handles empty and darkweb-less graphs, classifies all 5 mutually exclusive roles, and keeps global summaries invariant across all 16 filter combinations", () => {
      // 1. Empty graph -> neutral empty coverage map
      expect(getDarknetRelayCoverageMapInGraph(new Map())).toStrictEqual({
        backboneSize: 0,
        maxRelayDepth: 0,
        totalServers: 0,
        coveredStandardServers: 0,
        uncoveredStandardServers: 0,
        coveredLabyrinthServers: 0,
        nodes: [],
      });

      // 2. Graph without darkweb -> 0 backbone, 0 covered, all standard nodes uncovered
      const noDarkwebGraph = makeGraph([
        makeNode("stranded-stasis", { depth: 1, hasStasisLink: true, backdoorInstalled: true }),
        makeNode("plain-node", { depth: 2 }),
        makeNode("frozen-alone", { depth: 2, maxRam: 0 }),
        makeNode(SpecialServers.NormalLab, { depth: -1, maxRam: 0, isStationary: true }),
      ]);
      const noDarkwebMap = getDarknetRelayCoverageMapInGraph(noDarkwebGraph, { includeFrozen: true });
      expect(noDarkwebMap.backboneSize).toBe(0);
      expect(noDarkwebMap.maxRelayDepth).toBe(0);
      expect(noDarkwebMap.totalServers).toBe(4);
      expect(noDarkwebMap.coveredStandardServers).toBe(0);
      expect(noDarkwebMap.uncoveredStandardServers).toBe(2);
      expect(noDarkwebMap.coveredLabyrinthServers).toBe(0);
      expect(noDarkwebMap.nodes.map((n) => [n.hostname, n.role, n.relayHops])).toStrictEqual([
        [SpecialServers.NormalLab, "labyrinth", 0],
        ["plain-node", "uncovered", 0],
        ["stranded-stasis", "uncovered", 0],
        ["frozen-alone", "frozen", 0],
      ]);

      // 3. Rich graph containing all 5 roles + darkweb + non-darknet server + frozen adjacent to active anchor
      const richGraph = makeGraph([
        makeNode(SpecialServers.DarkWeb, { depth: 0, ip: "10.0.0.1", serversOnNetwork: ["a1"] }),
        makeNode("n00dles", { isDarknet: false, depth: -1, ip: "10.0.0.99", serversOnNetwork: ["a1", "a2"] }),
        makeNode("a1", {
          depth: 1,
          ip: "10.0.1.1",
          hasStasisLink: true,
          backdoorInstalled: true,
          hasAdminRights: true,
          serversOnNetwork: [SpecialServers.DarkWeb, "a2", "cov-unauth", "frozen-nan"],
        }),
        makeNode("a2", {
          depth: 2,
          ip: "10.0.1.2",
          hasStasisLink: false,
          backdoorInstalled: true,
          hasAdminRights: true,
          serversOnNetwork: ["a1", "cov-auth", "frozen-adj", SpecialServers.NormalLab],
        }),
        makeNode("cov-auth", {
          depth: 3,
          ip: "10.0.1.3",
          hasAdminRights: true,
          serversOnNetwork: ["a2", "uncov-auth"],
        }),
        makeNode("cov-unauth", {
          depth: 2,
          ip: "10.0.1.4",
          hasAdminRights: false,
          serversOnNetwork: ["a1"],
        }),
        makeNode("uncov-auth", {
          depth: 4,
          ip: "10.0.1.5",
          hasAdminRights: true,
          isStationary: true,
          serversOnNetwork: ["cov-auth", SpecialServers.CruelLab],
        }),
        makeNode("uncov-unauth", {
          depth: 5,
          ip: "10.0.1.6",
          hasAdminRights: false,
          serversOnNetwork: [],
        }),
        makeNode("frozen-adj", {
          depth: 2,
          ip: "10.0.1.7",
          maxRam: 0,
          hasAdminRights: true,
          serversOnNetwork: ["a2"],
        }),
        makeNode("frozen-nan", {
          depth: 2,
          ip: "10.0.1.8",
          maxRam: Number.NaN,
          hasAdminRights: false,
          serversOnNetwork: ["a1"],
        }),
        makeNode(SpecialServers.NormalLab, {
          depth: -1,
          ip: "10.0.1.9",
          maxRam: 0,
          hasAdminRights: true,
          isStationary: true,
          serversOnNetwork: ["a2"],
        }),
        makeNode(SpecialServers.CruelLab, {
          depth: -1,
          ip: "10.0.1.10",
          maxRam: 0,
          hasAdminRights: false,
          isStationary: true,
          serversOnNetwork: ["uncov-auth"],
        }),
      ]);

      // Default options: coveredOnly=false, authenticatedOnly=false, includeFrozen=false, includeLabyrinth=true
      const defaultMap = getDarknetRelayCoverageMapInGraph(richGraph);
      expect(defaultMap).toStrictEqual({
        backboneSize: 2,
        maxRelayDepth: 2,
        totalServers: 10,
        coveredStandardServers: 4, // a1, a2, cov-auth, cov-unauth
        uncoveredStandardServers: 2, // uncov-auth, uncov-unauth
        coveredLabyrinthServers: 1, // NormalLab
        nodes: [
          {
            hostname: "a1",
            depth: 1,
            role: "anchor",
            relayHops: 2,
            isAuthenticated: true,
            isMovable: false,
            hasStasisLink: true,
            backdoorInstalled: true,
            adjacentAnchorHostnames: ["a2"],
          },
          {
            hostname: "a2",
            depth: 2,
            role: "anchor",
            relayHops: 2,
            isAuthenticated: true,
            isMovable: true,
            hasStasisLink: false,
            backdoorInstalled: true,
            adjacentAnchorHostnames: ["a1"],
          },
          {
            hostname: SpecialServers.NormalLab,
            depth: -1,
            role: "labyrinth",
            relayHops: 2,
            isAuthenticated: true,
            isMovable: false,
            hasStasisLink: false,
            backdoorInstalled: false,
            adjacentAnchorHostnames: ["a2"],
          },
          {
            hostname: "cov-auth",
            depth: 3,
            role: "covered",
            relayHops: 2,
            isAuthenticated: true,
            isMovable: true,
            hasStasisLink: false,
            backdoorInstalled: false,
            adjacentAnchorHostnames: ["a2"],
          },
          {
            hostname: "cov-unauth",
            depth: 2,
            role: "covered",
            relayHops: 1,
            isAuthenticated: false,
            isMovable: true,
            hasStasisLink: false,
            backdoorInstalled: false,
            adjacentAnchorHostnames: ["a1"],
          },
          {
            hostname: SpecialServers.CruelLab,
            depth: -1,
            role: "labyrinth",
            relayHops: 0,
            isAuthenticated: false,
            isMovable: false,
            hasStasisLink: false,
            backdoorInstalled: false,
            adjacentAnchorHostnames: [],
          },
          {
            hostname: "uncov-auth",
            depth: 4,
            role: "uncovered",
            relayHops: 0,
            isAuthenticated: true,
            isMovable: false,
            hasStasisLink: false,
            backdoorInstalled: false,
            adjacentAnchorHostnames: [],
          },
          {
            hostname: "uncov-unauth",
            depth: 5,
            role: "uncovered",
            relayHops: 0,
            isAuthenticated: false,
            isMovable: true,
            hasStasisLink: false,
            backdoorInstalled: false,
            adjacentAnchorHostnames: [],
          },
        ],
      });

      // With includeFrozen: true, frozen-adj & frozen-nan MUST have role="frozen" and relayHops=0 even though physically adjacent to active anchors!
      const withFrozen = getDarknetRelayCoverageMapInGraph(richGraph, { includeFrozen: true });
      const frozenAdjNode = withFrozen.nodes.find((n) => n.hostname === "frozen-adj");
      const frozenNanNode = withFrozen.nodes.find((n) => n.hostname === "frozen-nan");
      expect(frozenAdjNode).toStrictEqual({
        hostname: "frozen-adj",
        depth: 2,
        role: "frozen",
        relayHops: 0,
        isAuthenticated: true,
        isMovable: false,
        hasStasisLink: false,
        backdoorInstalled: false,
        adjacentAnchorHostnames: ["a2"],
      });
      expect(frozenNanNode).toStrictEqual({
        hostname: "frozen-nan",
        depth: 2,
        role: "frozen",
        relayHops: 0,
        isAuthenticated: false,
        isMovable: false,
        hasStasisLink: false,
        backdoorInstalled: false,
        adjacentAnchorHostnames: ["a1"],
      });

      // Exhaustively verify all 16 filter combinations preserve global summary invariants & exact filter predicates
      const allFullNodes = withFrozen.nodes;
      for (const coveredOnly of [false, true]) {
        for (const authenticatedOnly of [false, true]) {
          for (const includeFrozen of [false, true]) {
            for (const includeLabyrinth of [false, true]) {
              const opts: DarknetRelayCoverageMapOptions = {
                coveredOnly,
                authenticatedOnly,
                includeFrozen,
                includeLabyrinth,
              };
              const res = getDarknetRelayCoverageMapInGraph(richGraph, opts);
              expect(res.backboneSize).toBe(2);
              expect(res.maxRelayDepth).toBe(2);
              expect(res.totalServers).toBe(10);
              expect(res.coveredStandardServers).toBe(4);
              expect(res.uncoveredStandardServers).toBe(2);
              expect(res.coveredLabyrinthServers).toBe(1);

              const expectedNodes = allFullNodes.filter((n) => {
                if (n.role === "frozen" && !includeFrozen) {
                  return false;
                }
                if (n.role === "labyrinth" && !includeLabyrinth) {
                  return false;
                }
                if (coveredOnly && n.relayHops <= 0) {
                  return false;
                }
                if (authenticatedOnly && !n.isAuthenticated) {
                  return false;
                }
                return true;
              });
              expect(res.nodes).toStrictEqual(expectedNodes);
            }
          }
        }
      }
    });

    test("enforces deterministic sort priority (relayHops DESC -> role ASC -> ASCII hostname ASC), deduplicates IP/hostname adjacent anchors, excludes self-loops, classifies all 8 Labyrinth nodes, and is permutation-invariant", () => {
      // Build ties at relayHops = 2 across anchor, labyrinth, covered, plus ASCII case-sensitive hostnames ("Z-" < "a-")
      const tieGraph = makeGraph([
        makeNode(SpecialServers.DarkWeb, { depth: 0, ip: "10.5.0.1", serversOnNetwork: ["Z-root", "a-root"] }),
        makeNode("Z-root", {
          depth: 1,
          ip: "10.5.0.2",
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: [SpecialServers.DarkWeb, "Z-anchor", "a-anchor"],
        }),
        makeNode("a-root", {
          depth: 1,
          ip: "10.5.0.3",
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: [SpecialServers.DarkWeb, "Z-anchor"],
        }),
        makeNode("Z-anchor", {
          depth: 2,
          ip: "10.5.0.4",
          hasStasisLink: true,
          backdoorInstalled: true,
          // Includes self-loop by hostname & IP, duplicate anchor refs by hostname & IP, and dangling ref
          serversOnNetwork: [
            "Z-anchor",
            "10.5.0.4",
            "a-root",
            "10.5.0.3",
            "Z-root",
            "10.5.0.2",
            "ghost-node",
            "Z-cov",
            "a-cov",
            SpecialServers.BonusLab,
          ],
        }),
        makeNode("a-anchor", {
          depth: 2,
          ip: "10.5.0.5",
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: ["Z-root", "Z-cov"],
        }),
        makeNode("stranded-anchor", {
          depth: 3,
          ip: "10.5.0.6",
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: [],
        }),
        makeNode("Z-cov", {
          depth: 3,
          ip: "10.5.0.7",
          serversOnNetwork: ["a-anchor", "10.5.0.5", "Z-anchor", "10.5.0.4", "Z-cov", "10.5.0.7", "stranded-anchor"],
        }),
        makeNode("a-cov", {
          depth: 3,
          ip: "10.5.0.8",
          serversOnNetwork: ["10.5.0.4"], // IP-only link to Z-anchor
        }),
        makeNode("Z-uncov", { depth: 4, ip: "10.5.0.9", serversOnNetwork: [] }),
        makeNode("a-uncov", { depth: 4, ip: "10.5.0.10", serversOnNetwork: [] }),
        makeNode("Z-frozen", { depth: 4, ip: "10.5.0.11", maxRam: 0, serversOnNetwork: ["10.5.0.4"] }),
        makeNode("a-frozen", { depth: 4, ip: "10.5.0.12", maxRam: 0, serversOnNetwork: ["Z-anchor"] }),
        // All 8 Labyrinth servers (mutated with depth >= 0 & maxRam: 64 to prove LABYRINTH_HOSTNAMES takes top priority!)
        makeNode(SpecialServers.BonusLab, {
          depth: 7,
          ip: "10.5.0.20",
          maxRam: 64,
          serversOnNetwork: ["10.5.0.4", "Z-anchor"],
        }),
        makeNode(SpecialServers.NormalLab, { depth: 7, ip: "10.5.0.21", maxRam: 64, serversOnNetwork: [] }),
        makeNode(SpecialServers.CruelLab, { depth: 7, ip: "10.5.0.22", maxRam: 64, serversOnNetwork: [] }),
        makeNode(SpecialServers.MercilessLab, { depth: 7, ip: "10.5.0.23", maxRam: 64, serversOnNetwork: [] }),
        makeNode(SpecialServers.UberLab, { depth: 7, ip: "10.5.0.24", maxRam: 64, serversOnNetwork: [] }),
        makeNode(SpecialServers.EternalLab, { depth: 7, ip: "10.5.0.25", maxRam: 64, serversOnNetwork: [] }),
        makeNode(SpecialServers.EndlessLab, { depth: 7, ip: "10.5.0.26", maxRam: 64, serversOnNetwork: [] }),
        makeNode(SpecialServers.FinalLab, { depth: 7, ip: "10.5.0.27", maxRam: 64, serversOnNetwork: [] }),
      ]);

      const result = getDarknetRelayCoverageMapInGraph(tieGraph, { includeFrozen: true });
      const roleOrder: Record<DarknetRelayCoverageRole, number> = {
        anchor: 0,
        labyrinth: 1,
        covered: 2,
        uncovered: 3,
        frozen: 4,
      };

      // Verify strict monotonic sort order across all nodes
      for (let i = 1; i < result.nodes.length; i++) {
        const prev = result.nodes[i - 1];
        const curr = result.nodes[i];
        const cmp =
          curr.relayHops - prev.relayHops ||
          roleOrder[prev.role] - roleOrder[curr.role] ||
          (prev.hostname < curr.hostname ? -1 : prev.hostname > curr.hostname ? 1 : 0);
        expect(cmp).toBeLessThan(0);
      }

      // Verify relayHops=2 tier ordering: anchors ("Z-anchor", "Z-root", "a-anchor", "a-root") -> labyrinth (BonusLab) -> covered ("Z-cov", "a-cov")
      const hops2 = result.nodes.filter((n) => n.relayHops === 2);
      expect(hops2.map((n) => [n.hostname, n.role])).toStrictEqual([
        ["Z-anchor", "anchor"],
        ["Z-root", "anchor"],
        ["a-anchor", "anchor"],
        ["a-root", "anchor"],
        [SpecialServers.BonusLab, "labyrinth"],
        ["Z-cov", "covered"],
        ["a-cov", "covered"],
      ]);

      // Verify IP resolution, deduplication, self-loop exclusion, and ASCII sort in adjacentAnchorHostnames
      const zAnchor = result.nodes.find((n) => n.hostname === "Z-anchor");
      expect(zAnchor?.adjacentAnchorHostnames).toStrictEqual(["Z-root", "a-root"]);
      const zCov = result.nodes.find((n) => n.hostname === "Z-cov");
      expect(zCov?.adjacentAnchorHostnames).toStrictEqual(["Z-anchor", "a-anchor"]);
      const aCov = result.nodes.find((n) => n.hostname === "a-cov");
      expect(aCov?.adjacentAnchorHostnames).toStrictEqual(["Z-anchor"]);
      const bonusLab = result.nodes.find((n) => n.hostname === SpecialServers.BonusLab);
      expect(bonusLab?.adjacentAnchorHostnames).toStrictEqual(["Z-anchor"]);

      // Verify all 8 Labyrinth nodes have role="labyrinth" and isMovable=false even when mutated depth=7, maxRam=64
      const labNodes = result.nodes.filter((n) => n.role === "labyrinth");
      expect(labNodes).toHaveLength(8);
      for (const labNode of labNodes) {
        expect(labNode.isMovable).toBe(false);
      }
      expect(result.coveredLabyrinthServers).toBe(1);

      // Verify relayHops=0 ASCII ordering for uncovered and frozen tiers ("Z-" strictly before "a-")
      const uncoveredHosts = result.nodes.filter((n) => n.role === "uncovered").map((n) => n.hostname);
      expect(uncoveredHosts).toStrictEqual(["Z-uncov", "a-uncov", "stranded-anchor"]);
      const frozenHosts = result.nodes.filter((n) => n.role === "frozen").map((n) => n.hostname);
      expect(frozenHosts).toStrictEqual(["Z-frozen", "a-frozen"]);

      // Verify 100% permutation invariance under reversed map insertion order (all input nodes are Object.freeze!)
      const reversedGraph = makeGraph([...tieGraph.values()].reverse());
      expect(getDarknetRelayCoverageMapInGraph(reversedGraph, { includeFrozen: true })).toStrictEqual(result);
    });
  });

  describe("Live Netscript ns.dnet.getRelayCoverageMap(options?)", () => {
    test("enforces Darknet access gate, exact 0.5 GB static RAM cost, strict option validation, and prototype-pollution immunity", () => {
      // 1. Access gate before SF15 / Darkscape Navigator
      Player.bitNodeN = 1;
      Player.sourceFiles.delete(15);
      Player.getHomeComputer().programs = [];
      const nsHome = getNS(SpecialServers.Home);
      expect(() => nsHome.dnet.getRelayCoverageMap()).toThrow(/You do not have access to the dnet api/);

      // 2. Grant Darknet access & verify exact 0.5 GB static RAM cost (Base 1.6 + 0.5 = 2.1 GB)
      Player.sourceFiles.set(15, 1);
      getDarkscapeNavigator();
      const ramUsage = calculateRamUsage(
        "export async function main(ns) { ns.dnet.getRelayCoverageMap(); }",
        "coverage-map.js" as ScriptFilePath,
        SpecialServers.Home,
        new Map(),
      );
      expect(ramUsage.cost).toBeCloseTo(RamCostConstants.Base + 0.5, 6);

      // 3. Reject non-plain objects & primitives
      expect(() => nsHome.dnet.getRelayCoverageMap("bad" as unknown as DarknetRelayCoverageMapOptions)).toThrow(
        /options/i,
      );
      expect(() => nsHome.dnet.getRelayCoverageMap(42 as unknown as DarknetRelayCoverageMapOptions)).toThrow(
        /options/i,
      );
      expect(() => nsHome.dnet.getRelayCoverageMap(true as unknown as DarknetRelayCoverageMapOptions)).toThrow(
        /options/i,
      );
      expect(() => nsHome.dnet.getRelayCoverageMap([] as unknown as DarknetRelayCoverageMapOptions)).toThrow(
        /options/i,
      );
      expect(() => nsHome.dnet.getRelayCoverageMap(new Date() as unknown as DarknetRelayCoverageMapOptions)).toThrow(
        /options/i,
      );
      expect(() => nsHome.dnet.getRelayCoverageMap(new Map() as unknown as DarknetRelayCoverageMapOptions)).toThrow(
        /options/i,
      );
      expect(() => nsHome.dnet.getRelayCoverageMap(new Set() as unknown as DarknetRelayCoverageMapOptions)).toThrow(
        /options/i,
      );
      expect(() => nsHome.dnet.getRelayCoverageMap(/re/ as unknown as DarknetRelayCoverageMapOptions)).toThrow(
        /options/i,
      );

      // 4. Reject non-boolean values for all 4 option keys
      expect(() => nsHome.dnet.getRelayCoverageMap({ coveredOnly: "yes" as unknown as boolean })).toThrow();
      expect(() => nsHome.dnet.getRelayCoverageMap({ authenticatedOnly: 1 as unknown as boolean })).toThrow();
      expect(() => nsHome.dnet.getRelayCoverageMap({ includeFrozen: null as unknown as boolean })).toThrow();
      expect(() => nsHome.dnet.getRelayCoverageMap({ includeLabyrinth: {} as unknown as boolean })).toThrow();

      // 5. Accept undefined, null, {}, Object.create(null), and explicit undefined keys
      expect(() => nsHome.dnet.getRelayCoverageMap(undefined)).not.toThrow();
      expect(() => nsHome.dnet.getRelayCoverageMap(null as unknown as DarknetRelayCoverageMapOptions)).not.toThrow();
      expect(() => nsHome.dnet.getRelayCoverageMap({})).not.toThrow();
      expect(() =>
        nsHome.dnet.getRelayCoverageMap(Object.create(null) as DarknetRelayCoverageMapOptions),
      ).not.toThrow();
      expect(() =>
        nsHome.dnet.getRelayCoverageMap({
          coveredOnly: undefined,
          authenticatedOnly: undefined,
          includeFrozen: undefined,
          includeLabyrinth: undefined,
        }),
      ).not.toThrow();

      // 6. Prototype-polluted options must NOT throw and MUST ignore inherited keys via Object.hasOwn
      const pollutedProto = {
        coveredOnly: "not-a-boolean",
        authenticatedOnly: 123,
        includeFrozen: true,
        includeLabyrinth: false,
      };
      const pollutedOpts = Object.create(pollutedProto) as DarknetRelayCoverageMapOptions;
      expect(() => nsHome.dnet.getRelayCoverageMap(pollutedOpts)).not.toThrow();
      expect(nsHome.dnet.getRelayCoverageMap(pollutedOpts)).toStrictEqual(nsHome.dnet.getRelayCoverageMap());
    });

    test("runs a single GetAllServers scan, supports prebuilt node map reuse, deep-clones return, causes 0 save drift, and matches analyzeRelayBackbone & getRelayStatus 1:1", () => {
      Player.sourceFiles.set(15, 3);
      getDarkscapeNavigator();
      clearDarknet();

      const darkweb = GetServer(SpecialServers.DarkWeb);
      if (!darkweb) {
        throw new Error("Expected darkweb server");
      }

      const makeLiveServer = (
        hostname: string,
        ip: IPAddress,
        depth: number,
        maxRam: number,
        hasAdminRights: boolean,
        opts: { hasStasisLink?: boolean; backdoorInstalled?: boolean; isStationary?: boolean } = {},
      ): DarknetServer => {
        const srv = new DarknetServer();
        srv.hostname = hostname;
        srv.ip = ip;
        srv.depth = depth;
        srv.maxRam = maxRam;
        srv.hasAdminRights = hasAdminRights;
        srv.hasStasisLink = opts.hasStasisLink ?? false;
        srv.backdoorInstalled = opts.backdoorInstalled ?? false;
        srv.isStationary = opts.isStationary ?? false;
        return srv;
      };

      const a0 = makeLiveServer("cov-a0", "10.6.0.0" as IPAddress, 1, 16, true, {
        hasStasisLink: true,
        backdoorInstalled: true,
      });
      const a1 = makeLiveServer("cov-a1", "10.6.0.1" as IPAddress, 1, 16, true, {
        hasStasisLink: true,
        backdoorInstalled: true,
      });
      const a2 = makeLiveServer("cov-a2", "10.6.0.2" as IPAddress, 2, 16, true, {
        hasStasisLink: false,
        backdoorInstalled: true,
      });
      const covNode = makeLiveServer("cov-std", "10.6.0.3" as IPAddress, 3, 32, true);
      const uncovNode = makeLiveServer("uncov-std", "10.6.0.4" as IPAddress, 4, 32, false);
      const frozenNode = makeLiveServer("frozen-std", "10.6.0.5" as IPAddress, 2, 0, true);
      const labNode = makeLiveServer(SpecialServers.NormalLab, "10.6.0.6" as IPAddress, -1, 0, true, {
        isStationary: true,
      });

      const customHosts = [
        a0.hostname,
        a1.hostname,
        a2.hostname,
        covNode.hostname,
        uncovNode.hostname,
        frozenNode.hostname,
        labNode.hostname,
      ];

      darkweb.serversOnNetwork = [a0.hostname, a1.hostname];
      a0.serversOnNetwork = [SpecialServers.DarkWeb];
      a1.serversOnNetwork = [SpecialServers.DarkWeb, a2.hostname];
      a2.serversOnNetwork = [a1.hostname, covNode.hostname, frozenNode.hostname, labNode.hostname];
      covNode.serversOnNetwork = [a2.hostname, uncovNode.hostname];
      uncovNode.serversOnNetwork = [covNode.hostname];
      frozenNode.serversOnNetwork = [a2.hostname];
      labNode.serversOnNetwork = [a2.hostname];

      AddToAllServers(a0);
      AddToAllServers(a1);
      AddToAllServers(a2);
      AddToAllServers(covNode);
      AddToAllServers(uncovNode);
      AddToAllServers(frozenNode);
      AddToAllServers(labNode);

      try {
        // 1. Prebuilt node map avoids GetAllServers rescan completely
        const prebuilt = darknetNetworkUtils.buildDarknetTopologyNodeMap();
        const scanSpy = jest.spyOn(AllServersModule, "GetAllServers");
        const fromPrebuilt = darknetNetworkUtils.getDarknetRelayCoverageMap({ includeFrozen: true }, prebuilt);
        expect(scanSpy).not.toHaveBeenCalled();

        // 2. Live ns.dnet.getRelayCoverageMap performs strictly 1 GetAllServers scan & 0 save-schema drift
        const nsHome = getNS(SpecialServers.Home);
        const saveBefore = JSON.stringify(getDarkNetSave());
        const liveMap: DarknetRelayCoverageMap = nsHome.dnet.getRelayCoverageMap({ includeFrozen: true });
        expect(scanSpy).toHaveBeenCalledTimes(1);
        scanSpy.mockRestore();

        expect(liveMap).toStrictEqual(fromPrebuilt);
        expect(JSON.stringify(getDarkNetSave())).toBe(saveBefore);

        // 3. Verify 1:1 parity with analyzeRelayBackbone() and getRelayStatus()
        setDarknetFlag("darknetSignalRelay", true);
        setDarknetFlag("darknetRelayLabyrinthBoost", true);

        const backbone = nsHome.dnet.analyzeRelayBackbone();
        expect(liveMap.backboneSize).toBe(backbone.backboneSize);
        expect(liveMap.maxRelayDepth).toBe(backbone.maxRelayDepth);
        expect(liveMap.totalServers).toBe(7);
        expect(liveMap.coveredStandardServers).toBe(4); // cov-a0, cov-a1, cov-a2, cov-std
        expect(liveMap.uncoveredStandardServers).toBe(1); // uncov-std
        expect(liveMap.coveredLabyrinthServers).toBe(1); // NormalLab

        for (const bbNode of backbone.nodes) {
          const mapNode = liveMap.nodes.find((n) => n.hostname === bbNode.hostname);
          const status = nsHome.dnet.getRelayStatus(bbNode.hostname);
          expect(mapNode).toBeDefined();
          expect(mapNode?.role).toBe("anchor");
          expect(mapNode?.relayHops).toBe(status.signalRelayHops);
          expect(mapNode?.relayHops).toBeGreaterThanOrEqual(bbNode.relayDepth);
          expect(mapNode?.hasStasisLink).toBe(bbNode.hasStasisLink);
          expect(mapNode?.backdoorInstalled).toBe(bbNode.backdoorInstalled);
        }
        // Standalone leaf anchor cov-a0 has exact relayHops === relayDepth === 1
        expect(liveMap.nodes.find((n) => n.hostname === a0.hostname)?.relayHops).toBe(1);

        for (const stdHost of [a0.hostname, a1.hostname, a2.hostname, covNode.hostname, uncovNode.hostname]) {
          const mapNode = liveMap.nodes.find((n) => n.hostname === stdHost);
          const status = nsHome.dnet.getRelayStatus(stdHost);
          expect(mapNode?.relayHops).toBe(status.signalRelayHops);
        }

        const labEntry = liveMap.nodes.find((n) => n.hostname === SpecialServers.NormalLab);
        const labStatus = nsHome.dnet.getRelayStatus(SpecialServers.NormalLab);
        expect(labEntry?.role).toBe("labyrinth");
        expect(labEntry?.relayHops).toBe(labStatus.labyrinthRelayHops);
        expect(labEntry?.relayHops).toBe(2);

        const frozenEntry = liveMap.nodes.find((n) => n.hostname === frozenNode.hostname);
        expect(frozenEntry?.role).toBe("frozen");
        expect(frozenEntry?.relayHops).toBe(0);
        expect(frozenEntry?.adjacentAnchorHostnames).toStrictEqual([a2.hostname]);

        // 4. Defensive deep-clone check: mutating returned array & nested adjacentAnchorHostnames has zero effect on next call
        liveMap.nodes[0].adjacentAnchorHostnames.push("mutated-anchor");
        liveMap.nodes[0].hostname = "mutated-host";
        liveMap.nodes.push({
          hostname: "injected",
          depth: 99,
          role: "uncovered",
          relayHops: 0,
          isAuthenticated: false,
          isMovable: false,
          hasStasisLink: false,
          backdoorInstalled: false,
          adjacentAnchorHostnames: [],
        });

        const freshMap = nsHome.dnet.getRelayCoverageMap({ includeFrozen: true });
        expect(freshMap.nodes).toHaveLength(7);
        expect(freshMap.nodes[0].hostname).toBe("cov-a1");
        expect(freshMap.nodes[0].adjacentAnchorHostnames).toStrictEqual(["cov-a2"]);
        expect(a1.serversOnNetwork).toStrictEqual([SpecialServers.DarkWeb, a2.hostname]);
        expect(a2.serversOnNetwork).toStrictEqual([
          a1.hostname,
          covNode.hostname,
          frozenNode.hostname,
          labNode.hostname,
        ]);
      } finally {
        darkweb.serversOnNetwork = [];
        for (const host of customHosts) {
          if (GetServer(host) !== null) {
            DeleteServer(host);
          }
        }
      }
    });
  });
});
