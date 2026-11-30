import { jest } from "@jest/globals";
import { AugmentationName } from "@enums";
import { Player } from "@player";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { resetDarknetFlags, setDarknetFlag } from "../../src/DarkNet/DarknetFeatureFlags";
import { getDarkscapeNavigator } from "../../src/DarkNet/effects/effects";
import { getDarkNetSave } from "../../src/DarkNet/effects/SaveLoad";
import { prestigeDarknetState } from "../../src/DarkNet/models/DarknetStateStore";
import * as darknetNetworkUtils from "../../src/DarkNet/utils/darknetNetworkUtils";
import {
  planDarknetRelayHardeningInGraph,
  type DarknetRelayHardeningOptions,
  type DarknetRelayHardeningPlan,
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
    ip: overrides.ip ?? `10.10.0.${hostname.length}`,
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

describe("Darknet PR-D27 — Read-Only ns.dnet.planRelayHardening(options?) Critical-Bridge Redundancy Planner", () => {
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

  describe("Pure Layer-1 hardening planner (planDarknetRelayHardeningInGraph)", () => {
    test("plans single-anchor chord bypass eliminating 1 bridge and prioritizes multi-bridge shortcut eliminating 2+ bridges in 1 anchor", () => {
      // 1. Single-anchor chord bypass: darkweb -- b1(stasis) -- tip(stasis), with chord-1 connecting darkweb <-> tip
      const singleChordGraph = makeGraph([
        makeNode(SpecialServers.DarkWeb, { depth: -1, ip: "10.10.1.1", serversOnNetwork: ["b1", "chord-1"] }),
        makeNode("b1", {
          depth: 0,
          ip: "10.10.1.2",
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: [SpecialServers.DarkWeb, "tip"],
        }),
        makeNode("tip", {
          depth: 1,
          ip: "10.10.1.3",
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: ["b1", "chord-1"],
        }),
        makeNode("chord-1", {
          depth: 0,
          ip: "10.10.1.4",
          serversOnNetwork: [SpecialServers.DarkWeb, "tip"],
        }),
      ]);

      const singlePlan = planDarknetRelayHardeningInGraph(singleChordGraph, { maxNewAnchors: 1 });
      expect(singlePlan).toStrictEqual({
        found: true,
        alreadyHardened: false,
        budget: 1,
        targetBridge: null,
        targetBridgeEliminated: false,
        baselineCriticalBridgeHostnames: ["b1"],
        projectedCriticalBridgeHostnames: [],
        eliminatedBridgeHostnames: ["b1"],
        introducedBridgeHostnames: [],
        netBridgesReduced: 1,
        baselineBackboneSize: 2,
        projectedBackboneSize: 3,
        baselineCoverageCount: 3, // b1, tip, chord-1 (covered by tip)
        projectedCoverageCount: 3,
        steps: [
          {
            stepIndex: 1,
            hostname: "chord-1",
            hasAdminRights: true,
            eliminatedBridges: ["b1"],
            introducedBridges: [],
            projectedCriticalBridgeCount: 0,
            projectedBackboneSize: 3,
            projectedCoverageCount: 3,
          },
        ],
      });

      // 2. Multi-bridge shortcut (2 bridges in 1 anchor beats 1-bridge chord):
      // darkweb -- b1(stasis) -- b2(stasis) -- tip(stasis)
      // short-chord: darkweb <-> b2 (eliminates only b1)
      // deep-chord:  darkweb <-> tip (eliminates BOTH b1 and b2 in 1 anchor!)
      const multiBridgeGraph = makeGraph([
        makeNode(SpecialServers.DarkWeb, {
          depth: -1,
          ip: "10.10.1.10",
          serversOnNetwork: ["b1", "short-chord", "deep-chord"],
        }),
        makeNode("b1", {
          depth: 0,
          ip: "10.10.1.11",
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: [SpecialServers.DarkWeb, "b2"],
        }),
        makeNode("b2", {
          depth: 1,
          ip: "10.10.1.12",
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: ["b1", "tip", "short-chord"],
        }),
        makeNode("tip", {
          depth: 2,
          ip: "10.10.1.13",
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: ["b2", "deep-chord"],
        }),
        makeNode("short-chord", {
          depth: 0,
          ip: "10.10.1.14",
          serversOnNetwork: [SpecialServers.DarkWeb, "b2"],
        }),
        makeNode("deep-chord", {
          depth: 0,
          ip: "10.10.1.15",
          serversOnNetwork: [SpecialServers.DarkWeb, "tip", "bonus-leaf"],
        }),
        makeNode("bonus-leaf", {
          depth: 1,
          ip: "10.10.1.16",
          serversOnNetwork: ["deep-chord"],
        }),
      ]);

      const multiPlan = planDarknetRelayHardeningInGraph(multiBridgeGraph, { maxNewAnchors: 1 });
      expect(multiPlan.found).toBe(true);
      expect(multiPlan.baselineCriticalBridgeHostnames).toStrictEqual(["b1", "b2"]);
      expect(multiPlan.projectedCriticalBridgeHostnames).toStrictEqual([]);
      expect(multiPlan.eliminatedBridgeHostnames).toStrictEqual(["b1", "b2"]);
      expect(multiPlan.introducedBridgeHostnames).toStrictEqual([]);
      expect(multiPlan.netBridgesReduced).toBe(2);
      expect(multiPlan.baselineCoverageCount).toBe(5); // b1, b2, tip, short-chord, deep-chord
      expect(multiPlan.projectedCoverageCount).toBe(6); // + bonus-leaf
      expect(multiPlan.steps).toStrictEqual([
        {
          stepIndex: 1,
          hostname: "deep-chord",
          hasAdminRights: true,
          eliminatedBridges: ["b1", "b2"],
          introducedBridges: [],
          projectedCriticalBridgeCount: 0,
          projectedBackboneSize: 4,
          projectedCoverageCount: 6,
        },
      ]);
    });

    test("plans multi-hop (k = 2) bypass detour when no 1-anchor shortcut exists, respects budget=1 vs budget=2, and prefers minimum hop length k_min", () => {
      // darkweb -- b1(stasis) -- tip(stasis)
      // 2-hop bypass: darkweb -- d1 -- d2 -- tip
      // 3-hop bypass: darkweb -- s1 -- s2 -- s3 -- tip
      const detourGraph = makeGraph([
        makeNode(SpecialServers.DarkWeb, { depth: -1, ip: "10.10.2.1", serversOnNetwork: ["b1", "d1", "s1"] }),
        makeNode("b1", {
          depth: 0,
          ip: "10.10.2.2",
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: [SpecialServers.DarkWeb, "tip"],
        }),
        makeNode("tip", {
          depth: 1,
          ip: "10.10.2.3",
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: ["b1", "d2", "s3"],
        }),
        makeNode("d1", { depth: 0, ip: "10.10.2.4", serversOnNetwork: [SpecialServers.DarkWeb, "d2"] }),
        makeNode("d2", { depth: 1, ip: "10.10.2.5", serversOnNetwork: ["d1", "tip"] }),
        makeNode("s1", { depth: 0, ip: "10.10.2.6", serversOnNetwork: [SpecialServers.DarkWeb, "s2"] }),
        makeNode("s2", { depth: 1, ip: "10.10.2.7", serversOnNetwork: ["s1", "s3"] }),
        makeNode("s3", { depth: 2, ip: "10.10.2.8", serversOnNetwork: ["s2", "tip"] }),
      ]);

      // Budget = 1 cannot close a 2-hop detour -> found: false, alreadyHardened: false
      const budget1 = planDarknetRelayHardeningInGraph(detourGraph, { maxNewAnchors: 1 });
      expect(budget1.found).toBe(false);
      expect(budget1.alreadyHardened).toBe(false);
      expect(budget1.budget).toBe(1);
      expect(budget1.netBridgesReduced).toBe(0);
      expect(budget1.steps).toStrictEqual([]);

      // Budget = 3 closes the minimum 2-hop detour [d1, d2] (spending only 2 anchors, NOT the 3-hop detour!)
      const budget3 = planDarknetRelayHardeningInGraph(detourGraph, { maxNewAnchors: 3 });
      expect(budget3).toStrictEqual({
        found: true,
        alreadyHardened: false,
        budget: 3,
        targetBridge: null,
        targetBridgeEliminated: false,
        baselineCriticalBridgeHostnames: ["b1"],
        projectedCriticalBridgeHostnames: [],
        eliminatedBridgeHostnames: ["b1"],
        introducedBridgeHostnames: [],
        netBridgesReduced: 1,
        baselineBackboneSize: 2,
        projectedBackboneSize: 4,
        baselineCoverageCount: 4, // b1, tip, d2, s3
        projectedCoverageCount: 5, // + d1
        steps: [
          {
            stepIndex: 1,
            hostname: "d1",
            hasAdminRights: true,
            eliminatedBridges: [],
            introducedBridges: [],
            projectedCriticalBridgeCount: 1,
            projectedBackboneSize: 3,
            projectedCoverageCount: 5,
          },
          {
            stepIndex: 2,
            hostname: "d2",
            hasAdminRights: true,
            eliminatedBridges: ["b1"],
            introducedBridges: [],
            projectedCriticalBridgeCount: 0,
            projectedBackboneSize: 4,
            projectedCoverageCount: 5,
          },
        ],
      });
    });

    test("supports targetBridge filtering by hostname & IP, handles non-bridge/unknown targets, and reports alreadyHardened on cycles and empty graphs", () => {
      // 1. Empty graph -> alreadyHardened: true, found: false
      const emptyPlan = planDarknetRelayHardeningInGraph(new Map());
      expect(emptyPlan.found).toBe(false);
      expect(emptyPlan.alreadyHardened).toBe(true);
      expect(emptyPlan.steps).toStrictEqual([]);

      // 2. Already-hardened cycle (darkweb -- a1 -- a2 -- darkweb) -> alreadyHardened: true, found: false
      const cycleGraph = makeGraph([
        makeNode(SpecialServers.DarkWeb, { depth: -1, ip: "10.10.3.1", serversOnNetwork: ["a1", "a2"] }),
        makeNode("a1", {
          depth: 0,
          ip: "10.10.3.2",
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: [SpecialServers.DarkWeb, "a2"],
        }),
        makeNode("a2", {
          depth: 0,
          ip: "10.10.3.3",
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: [SpecialServers.DarkWeb, "a1"],
        }),
      ]);
      const cyclePlan = planDarknetRelayHardeningInGraph(cycleGraph, { maxNewAnchors: 2, targetBridge: "a1" });
      expect(cyclePlan.found).toBe(false);
      expect(cyclePlan.alreadyHardened).toBe(true);
      expect(cyclePlan.targetBridge).toBe("a1");
      expect(cyclePlan.targetBridgeEliminated).toBe(false);
      expect(cyclePlan.baselineCriticalBridgeHostnames).toStrictEqual([]);

      // 3. Two-branch graph: east has 1-anchor 2-bridge fix; west has 2-hop bypass for west-b (IP 10.10.3.25)
      const twoBranchGraph = makeGraph([
        makeNode(SpecialServers.DarkWeb, {
          depth: -1,
          ip: "10.10.3.20",
          serversOnNetwork: ["east-b1", "east-chord", "west-b", "west-d1"],
        }),
        makeNode("east-b1", {
          depth: 0,
          ip: "10.10.3.21",
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: [SpecialServers.DarkWeb, "east-b2"],
        }),
        makeNode("east-b2", {
          depth: 1,
          ip: "10.10.3.22",
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: ["east-b1", "east-tip"],
        }),
        makeNode("east-tip", {
          depth: 2,
          ip: "10.10.3.23",
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: ["east-b2", "east-chord"],
        }),
        makeNode("east-chord", {
          depth: 0,
          ip: "10.10.3.24",
          serversOnNetwork: [SpecialServers.DarkWeb, "east-tip"],
        }),
        makeNode("west-b", {
          depth: 0,
          ip: "10.10.3.25",
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: [SpecialServers.DarkWeb, "west-tip"],
        }),
        makeNode("west-tip", {
          depth: 1,
          ip: "10.10.3.26",
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: ["west-b", "west-d2"],
        }),
        makeNode("west-d1", { depth: 0, ip: "10.10.3.27", serversOnNetwork: [SpecialServers.DarkWeb, "west-d2"] }),
        makeNode("west-d2", { depth: 1, ip: "10.10.3.28", serversOnNetwork: ["west-d1", "west-tip"] }),
        makeNode("n00dles", { isDarknet: false, depth: -1, ip: "10.10.3.99", serversOnNetwork: [] }),
      ]);

      // Targeted by hostname & IP -> skips east-chord and executes 2-hop bypass [west-d1, west-d2] to eliminate west-b, then stops!
      const byHost = planDarknetRelayHardeningInGraph(twoBranchGraph, { maxNewAnchors: 3, targetBridge: "west-b" });
      const byIp = planDarknetRelayHardeningInGraph(twoBranchGraph, { maxNewAnchors: 3, targetBridge: "10.10.3.25" });
      expect(byIp).toStrictEqual(byHost);
      expect(byHost.found).toBe(true);
      expect(byHost.targetBridge).toBe("west-b");
      expect(byHost.targetBridgeEliminated).toBe(true);
      expect(byHost.steps.map((s) => s.hostname)).toStrictEqual(["west-d1", "west-d2"]);
      expect(byHost.eliminatedBridgeHostnames).toStrictEqual(["west-b"]);
      expect(byHost.projectedCriticalBridgeHostnames).toStrictEqual(["east-b1", "east-b2"]);
      expect(byHost.netBridgesReduced).toBe(1);

      // Non-bridge darknet target -> found: false, alreadyHardened: false, targetBridge resolved
      const nonBridge = planDarknetRelayHardeningInGraph(twoBranchGraph, {
        maxNewAnchors: 3,
        targetBridge: "west-tip",
      });
      expect(nonBridge.found).toBe(false);
      expect(nonBridge.alreadyHardened).toBe(false);
      expect(nonBridge.targetBridge).toBe("west-tip");
      expect(nonBridge.targetBridgeEliminated).toBe(false);
      expect(nonBridge.steps).toStrictEqual([]);

      // Unknown / non-darknet target -> found: false, targetBridge: null
      for (const bad of ["ghost-bridge", "n00dles", ""]) {
        const badPlan = planDarknetRelayHardeningInGraph(twoBranchGraph, { maxNewAnchors: 3, targetBridge: bad });
        expect(badPlan.found).toBe(false);
        expect(badPlan.alreadyHardened).toBe(false);
        expect(badPlan.targetBridge).toBeNull();
        expect(badPlan.targetBridgeEliminated).toBe(false);
        expect(badPlan.steps).toStrictEqual([]);
      }
    });

    test("enforces requireAdminRights, rejects net-zero disconnected-stasis traps, excludes frozen and synthetic stasis Labyrinth nodes, preserves Object.freeze inputs, and is permutation-invariant", () => {
      // 1. Disconnected-stasis net-regression trap vs clean chord + requireAdminRights + frozen/Lab exclusion
      const trapGraph = makeGraph([
        makeNode(SpecialServers.DarkWeb, {
          depth: -1,
          ip: "10.10.4.1",
          serversOnNetwork: ["b1", "trap-chord", "unauth-clean", "frozen-chord", SpecialServers.NormalLab],
        }),
        makeNode("b1", {
          depth: 0,
          ip: "10.10.4.2",
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: [SpecialServers.DarkWeb, "tip"],
        }),
        makeNode("tip", {
          depth: 1,
          ip: "10.10.4.3",
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: ["b1", "trap-chord", "unauth-clean", "frozen-chord", SpecialServers.NormalLab],
        }),
        // Anchoring trap-chord eliminates b1 BUT reconnects stranded(stasis), making trap-chord itself a new bridge (netReduced = 0 -> MUST reject!)
        makeNode("trap-chord", {
          depth: 0,
          ip: "10.10.4.4",
          hasAdminRights: true,
          serversOnNetwork: [SpecialServers.DarkWeb, "tip", "stranded"],
        }),
        makeNode("stranded", {
          depth: 2,
          ip: "10.10.4.5",
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: ["trap-chord"],
        }),
        // Clean unauthenticated chord
        makeNode("unauth-clean", {
          depth: 0,
          ip: "10.10.4.6",
          hasAdminRights: false,
          serversOnNetwork: [SpecialServers.DarkWeb, "tip"],
        }),
        // Frozen node & Labyrinth node MUST never be eligible candidates
        makeNode("frozen-chord", {
          depth: 0,
          ip: "10.10.4.7",
          maxRam: 0,
          hasAdminRights: true,
          serversOnNetwork: [SpecialServers.DarkWeb, "tip"],
        }),
        makeNode(SpecialServers.NormalLab, {
          depth: -1,
          ip: "10.10.4.8",
          maxRam: 128,
          isStationary: true,
          hasAdminRights: true,
          serversOnNetwork: [SpecialServers.DarkWeb, "tip"],
        }),
      ]);

      // With requireAdminRights: true -> unauth-clean excluded, trap-chord rejected (netReduced=0), frozen/Lab excluded -> found: false!
      const strictAdmin = planDarknetRelayHardeningInGraph(trapGraph, {
        maxNewAnchors: 2,
        requireAdminRights: true,
      });
      expect(strictAdmin.found).toBe(false);
      expect(strictAdmin.alreadyHardened).toBe(false);
      expect(strictAdmin.steps).toStrictEqual([]);

      // With requireAdminRights: false (default) -> picks unauth-clean (hasAdminRights: false), never trap-chord / frozen / Lab!
      const allowUnauth = planDarknetRelayHardeningInGraph(trapGraph, { maxNewAnchors: 1 });
      expect(allowUnauth.found).toBe(true);
      expect(allowUnauth.steps).toHaveLength(1);
      expect(allowUnauth.steps[0].hostname).toBe("unauth-clean");
      expect(allowUnauth.steps[0].hasAdminRights).toBe(false);
      expect(allowUnauth.netBridgesReduced).toBe(1);

      // Permutation invariance & Object.freeze non-mutation
      const reversed = makeGraph([...trapGraph.values()].reverse());
      expect(planDarknetRelayHardeningInGraph(reversed, { maxNewAnchors: 1 })).toStrictEqual(allowUnauth);

      // 2. Synthetic stasis-linked Labyrinth node sanitized out of backbone (matches PR-D26 sanitizeRelayGraph!)
      const syntheticLabGraph = makeGraph([
        makeNode(SpecialServers.DarkWeb, { depth: -1, ip: "10.10.4.20", serversOnNetwork: ["a1"] }),
        makeNode("a1", {
          depth: 0,
          ip: "10.10.4.21",
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: [SpecialServers.DarkWeb, SpecialServers.NormalLab],
        }),
        makeNode(SpecialServers.NormalLab, {
          depth: -1,
          ip: "10.10.4.22",
          maxRam: 128,
          isStationary: true,
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: ["a1", "a2"],
        }),
        makeNode("a2", {
          depth: 1,
          ip: "10.10.4.23",
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: [SpecialServers.NormalLab],
        }),
      ]);
      const labSanitized = planDarknetRelayHardeningInGraph(syntheticLabGraph, { maxNewAnchors: 2 });
      expect(labSanitized.alreadyHardened).toBe(true);
      expect(labSanitized.found).toBe(false);
      expect(labSanitized.baselineBackboneSize).toBe(1);
      expect(labSanitized.baselineCriticalBridgeHostnames).toStrictEqual([]);
      // Original frozen Labyrinth node remains unmutated
      expect(syntheticLabGraph.get(SpecialServers.NormalLab)?.hasStasisLink).toBe(true);
    });
  });

  describe("Live Netscript ns.dnet.planRelayHardening(options?)", () => {
    test("enforces Darknet access gate, exact 0.5 GB static RAM cost, strict option validation, and prototype-pollution immunity", () => {
      // 1. Access gate before SF15 / Darkscape Navigator
      Player.bitNodeN = 1;
      Player.sourceFiles.delete(15);
      Player.getHomeComputer().programs = [];
      const nsHome = getNS(SpecialServers.Home);
      expect(() => nsHome.dnet.planRelayHardening()).toThrow(/You do not have access to the dnet api/);

      // 2. Grant Darknet access & verify exact 0.5 GB static RAM cost (Base 1.6 + 0.5 = 2.1 GB)
      Player.sourceFiles.set(15, 1);
      getDarkscapeNavigator();
      const ramUsage = calculateRamUsage(
        "export async function main(ns) { ns.dnet.planRelayHardening(); }",
        "plan-hardening.js" as ScriptFilePath,
        SpecialServers.Home,
        new Map(),
      );
      expect(ramUsage.cost).toBeCloseTo(RamCostConstants.Base + 0.5, 6);

      // 3. Reject non-plain objects & primitives
      expect(() => nsHome.dnet.planRelayHardening("bad" as unknown as DarknetRelayHardeningOptions)).toThrow(
        /options/i,
      );
      expect(() => nsHome.dnet.planRelayHardening(42 as unknown as DarknetRelayHardeningOptions)).toThrow(/options/i);
      expect(() => nsHome.dnet.planRelayHardening(true as unknown as DarknetRelayHardeningOptions)).toThrow(/options/i);
      expect(() => nsHome.dnet.planRelayHardening([] as unknown as DarknetRelayHardeningOptions)).toThrow(/options/i);
      expect(() => nsHome.dnet.planRelayHardening(new Date() as unknown as DarknetRelayHardeningOptions)).toThrow(
        /options/i,
      );
      expect(() => nsHome.dnet.planRelayHardening(new Map() as unknown as DarknetRelayHardeningOptions)).toThrow(
        /options/i,
      );
      expect(() => nsHome.dnet.planRelayHardening(new Set() as unknown as DarknetRelayHardeningOptions)).toThrow(
        /options/i,
      );
      expect(() => nsHome.dnet.planRelayHardening(/re/ as unknown as DarknetRelayHardeningOptions)).toThrow(/options/i);

      // 4. Strict validation of maxNewAnchors, targetBridge (including empty/whitespace), and requireAdminRights
      expect(() => nsHome.dnet.planRelayHardening({ maxNewAnchors: -1 })).toThrow(/maxNewAnchors/i);
      expect(() => nsHome.dnet.planRelayHardening({ maxNewAnchors: 1.5 })).toThrow(/maxNewAnchors/i);
      expect(() => nsHome.dnet.planRelayHardening({ maxNewAnchors: Number.NaN })).toThrow(/maxNewAnchors/i);
      expect(() => nsHome.dnet.planRelayHardening({ maxNewAnchors: Number.POSITIVE_INFINITY })).toThrow(
        /maxNewAnchors/i,
      );
      expect(() => nsHome.dnet.planRelayHardening({ maxNewAnchors: "2" as unknown as number })).toThrow(
        /maxNewAnchors/i,
      );
      expect(() => nsHome.dnet.planRelayHardening({ maxNewAnchors: null as unknown as number })).toThrow(
        /maxNewAnchors/i,
      );
      expect(() => nsHome.dnet.planRelayHardening({ targetBridge: 123 as unknown as string })).toThrow(/targetBridge/i);
      expect(() => nsHome.dnet.planRelayHardening({ targetBridge: "" })).toThrow(/targetBridge/i);
      expect(() => nsHome.dnet.planRelayHardening({ targetBridge: "   " })).toThrow(/targetBridge/i);
      expect(() => nsHome.dnet.planRelayHardening({ requireAdminRights: "yes" as unknown as boolean })).toThrow();
      expect(() => nsHome.dnet.planRelayHardening({ requireAdminRights: 1 as unknown as boolean })).toThrow();

      // 5. Prototype-polluted options must NOT throw and MUST ignore inherited keys via Object.hasOwn
      const pollutedProto = {
        maxNewAnchors: -999,
        targetBridge: "",
        requireAdminRights: "bad",
      };
      const pollutedOpts = Object.create(pollutedProto) as DarknetRelayHardeningOptions;
      expect(() => nsHome.dnet.planRelayHardening(pollutedOpts)).not.toThrow();
      expect(nsHome.dnet.planRelayHardening(pollutedOpts)).toStrictEqual(nsHome.dnet.planRelayHardening());
    });

    test("auto-defaults to remaining Stasis budget, supports prebuilt reuse, deep-clones return, causes 0 save drift, and matches live setStasisLink(true) + analyzeRelayBackbone 1:1", async () => {
      Player.sourceFiles.set(15, 3);
      // Base limit = 1 + TheBrokenWings (+1) + TheHammer (+1) + TheStaff (+1) = 4 slots!
      Player.augmentations.push(
        { name: AugmentationName.TheBrokenWings, level: 1 },
        { name: AugmentationName.TheHammer, level: 1 },
        { name: AugmentationName.TheStaff, level: 1 },
      );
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
      ): DarknetServer => {
        const srv = new DarknetServer();
        srv.hostname = hostname;
        srv.ip = ip;
        srv.depth = depth;
        srv.maxRam = maxRam;
        srv.hasAdminRights = hasAdminRights;
        return srv;
      };

      // Live topology: darkweb -- h-bridge(stasis) -- h-tip(stasis)
      // 2-hop bypass:  darkweb -- h-d1 -- h-d2 -- h-tip
      const bridge = makeLiveServer("h-bridge", "10.10.5.1" as IPAddress, 0, 16, true);
      const tip = makeLiveServer("h-tip", "10.10.5.2" as IPAddress, 1, 16, true);
      const d1 = makeLiveServer("h-d1", "10.10.5.3" as IPAddress, 0, 16, true);
      const d2 = makeLiveServer("h-d2", "10.10.5.4" as IPAddress, 1, 16, true);
      const customHosts = [bridge.hostname, tip.hostname, d1.hostname, d2.hostname];

      darkweb.serversOnNetwork = [bridge.hostname, d1.hostname];
      bridge.serversOnNetwork = [SpecialServers.DarkWeb, tip.hostname];
      tip.serversOnNetwork = [bridge.hostname, d2.hostname];
      d1.serversOnNetwork = [SpecialServers.DarkWeb, d2.hostname];
      d2.serversOnNetwork = [d1.hostname, tip.hostname];

      AddToAllServers(bridge);
      AddToAllServers(tip);
      AddToAllServers(d1);
      AddToAllServers(d2);

      jest.useFakeTimers();
      try {
        // Place 2 real Stasis Links on h-bridge and h-tip -> remaining budget = 4 - 2 = 2!
        for (const host of [bridge.hostname, tip.hostname]) {
          const linkPromise = getNS(host).dnet.setStasisLink(true);
          await jest.advanceTimersByTimeAsync(60_000);
          expect((await linkPromise).success).toBe(true);
        }

        const nsHome = getNS(SpecialServers.Home);

        // 1. Prebuilt node map avoids GetAllServers rescan
        const prebuilt = darknetNetworkUtils.buildDarknetTopologyNodeMap();
        const scanSpy = jest.spyOn(AllServersModule, "GetAllServers");
        const fromPrebuilt = darknetNetworkUtils.planDarknetRelayHardening({ maxNewAnchors: 2 }, prebuilt);
        expect(scanSpy).not.toHaveBeenCalled();
        scanSpy.mockRestore();

        // 2. Auto-default remaining budget (= 2) & 0 save-schema drift
        const saveBefore = JSON.stringify(getDarkNetSave());
        const plan: DarknetRelayHardeningPlan = nsHome.dnet.planRelayHardening();
        expect(plan).toStrictEqual(fromPrebuilt);
        expect(JSON.stringify(getDarkNetSave())).toBe(saveBefore);
        expect(plan.found).toBe(true);
        expect(plan.alreadyHardened).toBe(false);
        expect(plan.budget).toBe(2);
        expect(plan.baselineCriticalBridgeHostnames).toStrictEqual(["h-bridge"]);
        expect(plan.projectedCriticalBridgeHostnames).toStrictEqual([]);
        expect(plan.eliminatedBridgeHostnames).toStrictEqual(["h-bridge"]);
        expect(plan.netBridgesReduced).toBe(1);
        expect(plan.steps.map((s) => s.hostname)).toStrictEqual(["h-d1", "h-d2"]);

        // 3. Defensive deep-clone isolation on all returned arrays and nested step arrays
        plan.baselineCriticalBridgeHostnames.push("mutated");
        plan.projectedCriticalBridgeHostnames.push("mutated");
        plan.eliminatedBridgeHostnames.push("mutated");
        plan.introducedBridgeHostnames.push("mutated");
        plan.steps[0].hostname = "mutated";
        plan.steps[1].eliminatedBridges.push("mutated");
        plan.steps[1].introducedBridges.push("mutated");
        const freshPlan = nsHome.dnet.planRelayHardening();
        expect(freshPlan.baselineCriticalBridgeHostnames).toStrictEqual(["h-bridge"]);
        expect(freshPlan.steps.map((s) => s.hostname)).toStrictEqual(["h-d1", "h-d2"]);
        expect(freshPlan.steps[1].eliminatedBridges).toStrictEqual(["h-bridge"]);

        // 4. Execute EVERY planned step via real ns.dnet.setStasisLink(true) and verify 1:1 live parity!
        setDarknetFlag("darknetSignalRelay", true);
        for (const step of freshPlan.steps) {
          const linkPromise = getNS(step.hostname).dnet.setStasisLink(true);
          await jest.advanceTimersByTimeAsync(60_000);
          expect((await linkPromise).success).toBe(true);
        }

        const liveBackbone = nsHome.dnet.analyzeRelayBackbone();
        const liveCoverage = nsHome.dnet.getRelayCoverageMap();
        expect(liveBackbone.criticalBridgeHostnames).toStrictEqual(freshPlan.projectedCriticalBridgeHostnames);
        expect(liveBackbone.backboneSize).toBe(freshPlan.projectedBackboneSize);
        expect(liveCoverage.coveredStandardServers + liveCoverage.coveredLabyrinthServers).toBe(
          freshPlan.projectedCoverageCount,
        );

        // 5. Re-running planRelayHardening now reports alreadyHardened: true, found: false, budget: 0
        const afterPlan = nsHome.dnet.planRelayHardening();
        expect(afterPlan.alreadyHardened).toBe(true);
        expect(afterPlan.found).toBe(false);
        expect(afterPlan.budget).toBe(0);
        expect(afterPlan.baselineCriticalBridgeHostnames).toStrictEqual([]);
      } finally {
        jest.useRealTimers();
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
