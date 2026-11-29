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
  planDarknetRelayExpansionInGraph,
  type DarknetRelayExpansionOptions,
  type DarknetRelayExpansionPlan,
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
    ip: overrides.ip ?? `10.7.0.${hostname.length}`,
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

function assertPlanTelescopingInvariants(plan: DarknetRelayExpansionPlan): void {
  expect(plan.plannedAnchorCount).toBe(plan.steps.length);
  expect(plan.found).toBe(plan.steps.length > 0);
  expect(plan.backboneSizeDelta).toBe(plan.afterBackboneSize - plan.beforeBackboneSize);
  expect(plan.coveredStandardDelta).toBe(plan.afterCoveredStandardServers - plan.beforeCoveredStandardServers);
  expect(plan.coveredLabyrinthDelta).toBe(plan.afterCoveredLabyrinthServers - plan.beforeCoveredLabyrinthServers);
  expect(plan.steps.reduce((acc, s) => acc + s.backboneGain, 0)).toBe(plan.backboneSizeDelta);
  expect(plan.steps.reduce((acc, s) => acc + s.newlyCoveredStandard, 0)).toBe(plan.coveredStandardDelta);
  expect(plan.steps.reduce((acc, s) => acc + s.newlyCoveredLabyrinth, 0)).toBe(plan.coveredLabyrinthDelta);
  plan.steps.forEach((s, idx) => {
    expect(s.step).toBe(idx + 1);
  });
}

describe("Darknet PR-D25 — Read-Only ns.dnet.planRelayExpansion(options?) Multi-Step Stasis-Budget Rollout Planner", () => {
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

  describe("Pure Layer-1 multi-step expansion planner (planDarknetRelayExpansionInGraph)", () => {
    test("handles empty graph, performs multi-step expansion, reconnects disconnected stasis anchors (backboneGain >= 2), and obeys telescoping invariants", () => {
      // 1. Empty graph -> neutral not-found
      const emptyPlan = planDarknetRelayExpansionInGraph(new Map());
      expect(emptyPlan).toStrictEqual({
        found: false,
        requestedBudget: 1,
        plannedAnchorCount: 0,
        beforeBackboneSize: 0,
        afterBackboneSize: 0,
        backboneSizeDelta: 0,
        beforeCoveredStandardServers: 0,
        afterCoveredStandardServers: 0,
        coveredStandardDelta: 0,
        beforeCoveredLabyrinthServers: 0,
        afterCoveredLabyrinthServers: 0,
        coveredLabyrinthDelta: 0,
        beforeMaxRelayDepth: 0,
        afterMaxRelayDepth: 0,
        targetHostname: null,
        beforeTargetRelayHops: 0,
        afterTargetRelayHops: 0,
        steps: [],
      });
      assertPlanTelescopingInvariants(emptyPlan);

      // 2. Multi-step rollout where step 1 bridges into two disconnected stasis anchors (backboneGain === 3!)
      // darkweb -- a1(stasis) -- bridge-1 -- stranded-1(stasis) -- stranded-2(stasis) -- deep-leaf -- ultra-leaf
      // darkweb -- side-1 -- side-leaf
      const reconnectGraph = makeGraph([
        makeNode(SpecialServers.DarkWeb, { depth: 0, ip: "10.7.1.1", serversOnNetwork: ["a1", "side-1"] }),
        makeNode("a1", {
          depth: 1,
          ip: "10.7.1.2",
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: [SpecialServers.DarkWeb, "bridge-1"],
        }),
        makeNode("bridge-1", {
          depth: 2,
          ip: "10.7.1.3",
          serversOnNetwork: ["a1", "stranded-1"],
        }),
        makeNode("stranded-1", {
          depth: 3,
          ip: "10.7.1.4",
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: ["bridge-1", "stranded-2"],
        }),
        makeNode("stranded-2", {
          depth: 4,
          ip: "10.7.1.5",
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: ["stranded-1", "deep-leaf"],
        }),
        makeNode("deep-leaf", {
          depth: 5,
          ip: "10.7.1.6",
          serversOnNetwork: ["stranded-2", "ultra-leaf"],
        }),
        makeNode("ultra-leaf", {
          depth: 6,
          ip: "10.7.1.7",
          serversOnNetwork: ["deep-leaf"],
        }),
        makeNode("side-1", {
          depth: 1,
          ip: "10.7.1.8",
          serversOnNetwork: [SpecialServers.DarkWeb, "side-leaf"],
        }),
        makeNode("side-leaf", {
          depth: 2,
          ip: "10.7.1.9",
          serversOnNetwork: ["side-1"],
        }),
      ]);

      const plan = planDarknetRelayExpansionInGraph(reconnectGraph, { maxNewAnchors: 2 });
      assertPlanTelescopingInvariants(plan);
      expect(plan).toStrictEqual({
        found: true,
        requestedBudget: 2,
        plannedAnchorCount: 2,
        beforeBackboneSize: 1, // a1
        afterBackboneSize: 5, // a1, bridge-1, stranded-1, stranded-2, deep-leaf
        backboneSizeDelta: 4,
        beforeCoveredStandardServers: 2, // a1, bridge-1
        afterCoveredStandardServers: 6, // a1, bridge-1, stranded-1, stranded-2, deep-leaf, ultra-leaf
        coveredStandardDelta: 4,
        beforeCoveredLabyrinthServers: 0,
        afterCoveredLabyrinthServers: 0,
        coveredLabyrinthDelta: 0,
        beforeMaxRelayDepth: 1,
        afterMaxRelayDepth: 5,
        targetHostname: null,
        beforeTargetRelayHops: 0,
        afterTargetRelayHops: 0,
        steps: [
          {
            step: 1,
            hostname: "bridge-1",
            parentHostname: "a1",
            resultingRelayDepth: 2,
            requiresAuthentication: false,
            backboneGain: 3, // bridge-1 + stranded-1 + stranded-2!
            newlyCoveredStandard: 3, // stranded-1, stranded-2, deep-leaf
            newlyCoveredLabyrinth: 0,
          },
          {
            step: 2,
            hostname: "deep-leaf",
            parentHostname: "stranded-2",
            resultingRelayDepth: 5,
            requiresAuthentication: false,
            backboneGain: 1,
            newlyCoveredStandard: 1, // ultra-leaf
            newlyCoveredLabyrinth: 0,
          },
        ],
      });
    });

    test("steers toward targetHost (hostname & IP) until covered then pivots remaining budget to general coverage, and rejects unknown/non-darknet targets", () => {
      // darkweb -- r1(stasis) -- r2(stasis) -- east-3 -- e-leaf1, e-leaf2
      // darkweb -- west-1 -- west-2 -- goal-target(ip 10.7.2.99)
      const steerGraph = makeGraph([
        makeNode(SpecialServers.DarkWeb, { depth: 0, ip: "10.7.2.1", serversOnNetwork: ["r1", "west-1"] }),
        makeNode("r1", {
          depth: 1,
          ip: "10.7.2.2",
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: [SpecialServers.DarkWeb, "r2"],
        }),
        makeNode("r2", {
          depth: 2,
          ip: "10.7.2.3",
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: ["r1", "east-3"],
        }),
        makeNode("east-3", {
          depth: 3,
          ip: "10.7.2.4",
          serversOnNetwork: ["r2", "e-leaf1", "e-leaf2"],
        }),
        makeNode("e-leaf1", { depth: 4, ip: "10.7.2.5", serversOnNetwork: ["east-3"] }),
        makeNode("e-leaf2", { depth: 4, ip: "10.7.2.6", serversOnNetwork: ["east-3"] }),
        makeNode("west-1", { depth: 1, ip: "10.7.2.7", serversOnNetwork: [SpecialServers.DarkWeb, "west-2"] }),
        makeNode("west-2", { depth: 2, ip: "10.7.2.8", serversOnNetwork: ["west-1", "goal-target"] }),
        makeNode("goal-target", { depth: 3, ip: "10.7.2.99", serversOnNetwork: ["west-2"] }),
        makeNode("n00dles", { isDarknet: false, depth: -1, ip: "10.7.2.100", serversOnNetwork: [] }),
      ]);

      // 1. Targeted by hostname & IP with budget 3:
      //    Step 1 -> west-1 (steer), Step 2 -> west-2 (covers goal-target at depth 2!), Step 3 -> east-3 (general coverage: depth 3, covers 2 leaves > goal-target 0 leaves)
      const byHost = planDarknetRelayExpansionInGraph(steerGraph, { maxNewAnchors: 3, targetHost: "goal-target" });
      const byIp = planDarknetRelayExpansionInGraph(steerGraph, { maxNewAnchors: 3, targetHost: "10.7.2.99" });
      expect(byIp).toStrictEqual(byHost);
      assertPlanTelescopingInvariants(byHost);
      expect(byHost.found).toBe(true);
      expect(byHost.targetHostname).toBe("goal-target");
      expect(byHost.beforeTargetRelayHops).toBe(0);
      expect(byHost.afterTargetRelayHops).toBe(2);
      expect(byHost.steps.map((s) => s.hostname)).toStrictEqual(["west-1", "west-2", "east-3"]);
      expect(byHost.afterMaxRelayDepth).toBe(3);

      // 2. Unknown, non-darknet, and empty-string targetHost -> found: false, targetHostname: null, steps: []
      for (const badTarget of ["ghost-node", "n00dles", ""]) {
        const badPlan = planDarknetRelayExpansionInGraph(steerGraph, { maxNewAnchors: 3, targetHost: badTarget });
        assertPlanTelescopingInvariants(badPlan);
        expect(badPlan).toStrictEqual({
          found: false,
          requestedBudget: 3,
          plannedAnchorCount: 0,
          beforeBackboneSize: 2,
          afterBackboneSize: 2,
          backboneSizeDelta: 0,
          beforeCoveredStandardServers: 3, // r1, r2, east-3
          afterCoveredStandardServers: 3,
          coveredStandardDelta: 0,
          beforeCoveredLabyrinthServers: 0,
          afterCoveredLabyrinthServers: 0,
          coveredLabyrinthDelta: 0,
          beforeMaxRelayDepth: 2,
          afterMaxRelayDepth: 2,
          targetHostname: null,
          beforeTargetRelayHops: 0,
          afterTargetRelayHops: 0,
          steps: [],
        });
      }
    });

    test("preferLabyrinth: true steers directly to th3_l4byr1nth (both maxRam=128 and synthetic maxRam=0), tie-breaks equidistant Labs, then pivots remaining budget", () => {
      const buildLabGraph = (labMaxRam: number): Map<string, DarknetTopologyNode> =>
        makeGraph([
          makeNode(SpecialServers.DarkWeb, { depth: 0, ip: "10.7.3.1", serversOnNetwork: ["r1", "lab-hop-1"] }),
          makeNode("r1", {
            depth: 1,
            ip: "10.7.3.2",
            hasStasisLink: true,
            backdoorInstalled: true,
            serversOnNetwork: [SpecialServers.DarkWeb, "r2"],
          }),
          makeNode("r2", {
            depth: 2,
            ip: "10.7.3.3",
            hasStasisLink: true,
            backdoorInstalled: true,
            serversOnNetwork: ["r1", "east-deep"],
          }),
          makeNode("east-deep", {
            depth: 3,
            ip: "10.7.3.4",
            serversOnNetwork: ["r2", "e1", "e2", "e3"],
          }),
          makeNode("e1", { depth: 4, ip: "10.7.3.5", serversOnNetwork: ["east-deep"] }),
          makeNode("e2", { depth: 4, ip: "10.7.3.6", serversOnNetwork: ["east-deep"] }),
          makeNode("e3", { depth: 4, ip: "10.7.3.7", serversOnNetwork: ["east-deep"] }),
          makeNode("lab-hop-1", {
            depth: 1,
            ip: "10.7.3.8",
            serversOnNetwork: [SpecialServers.DarkWeb, "lab-hop-2"],
          }),
          makeNode("lab-hop-2", {
            depth: 2,
            ip: "10.7.3.9",
            serversOnNetwork: ["lab-hop-1", SpecialServers.NormalLab],
          }),
          makeNode(SpecialServers.NormalLab, {
            depth: -1,
            ip: "10.7.3.10",
            maxRam: labMaxRam,
            isStationary: true,
            serversOnNetwork: ["lab-hop-2"],
          }),
        ]);

      // 1. Without preferLabyrinth: picks east-deep -> e1 -> e2, never covering NormalLab
      const noPref = planDarknetRelayExpansionInGraph(buildLabGraph(128), { maxNewAnchors: 3 });
      assertPlanTelescopingInvariants(noPref);
      expect(noPref.steps[0].hostname).toBe("east-deep");
      expect(noPref.coveredLabyrinthDelta).toBe(0);

      // 2. With preferLabyrinth: true (tested for BOTH live maxRam: 128 AND synthetic maxRam: 0):
      //    Step 1 -> lab-hop-1, Step 2 -> lab-hop-2 (covers NormalLab, newlyCoveredLabyrinth=1!), Step 3 -> east-deep (remaining budget!)
      for (const labMaxRam of [128, 0]) {
        const labPlan = planDarknetRelayExpansionInGraph(buildLabGraph(labMaxRam), {
          maxNewAnchors: 3,
          preferLabyrinth: true,
        });
        assertPlanTelescopingInvariants(labPlan);
        expect(labPlan.found).toBe(true);
        expect(labPlan.beforeCoveredLabyrinthServers).toBe(0);
        expect(labPlan.afterCoveredLabyrinthServers).toBe(1);
        expect(labPlan.coveredLabyrinthDelta).toBe(1);
        expect(labPlan.steps.map((s) => s.hostname)).toStrictEqual(["lab-hop-1", "lab-hop-2", "east-deep"]);
        expect(labPlan.steps[0].newlyCoveredLabyrinth).toBe(0);
        expect(labPlan.steps[1].newlyCoveredLabyrinth).toBe(1);
        expect(labPlan.steps[2].newlyCoveredLabyrinth).toBe(0);
      }

      // 3. Equidistant uncovered Labyrinth tie-break: CruelLab ("cru3l_l4byr1nth") < NormalLab ("th3_l4byr1nth")
      const tieLabGraph = makeGraph([
        makeNode(SpecialServers.DarkWeb, { depth: 0, ip: "10.7.4.1", serversOnNetwork: ["n-branch", "c-branch"] }),
        makeNode("n-branch", {
          depth: 1,
          ip: "10.7.4.2",
          serversOnNetwork: [SpecialServers.DarkWeb, SpecialServers.NormalLab],
        }),
        makeNode("c-branch", {
          depth: 1,
          ip: "10.7.4.3",
          serversOnNetwork: [SpecialServers.DarkWeb, SpecialServers.CruelLab],
        }),
        makeNode(SpecialServers.NormalLab, {
          depth: -1,
          ip: "10.7.4.4",
          maxRam: 128,
          isStationary: true,
          serversOnNetwork: ["n-branch"],
        }),
        makeNode(SpecialServers.CruelLab, {
          depth: -1,
          ip: "10.7.4.5",
          maxRam: 128,
          isStationary: true,
          serversOnNetwork: ["c-branch"],
        }),
      ]);
      const tieLabPlan = planDarknetRelayExpansionInGraph(tieLabGraph, { maxNewAnchors: 1, preferLabyrinth: true });
      expect(tieLabPlan.steps[0].hostname).toBe("c-branch");
      expect(tieLabPlan.coveredLabyrinthDelta).toBe(1);
    });

    test("handles budget clamping (0, negative, NaN, Infinity, huge 1_000_000), includeUnauthenticated chaining, permutation invariance, and Object.freeze immutability", () => {
      const chainGraph = makeGraph([
        makeNode(SpecialServers.DarkWeb, { depth: 0, ip: "10.7.5.1", serversOnNetwork: ["u1"] }),
        makeNode("u1", {
          depth: 1,
          ip: "10.7.5.2",
          hasAdminRights: false,
          serversOnNetwork: [SpecialServers.DarkWeb, "u2"],
        }),
        makeNode("u2", {
          depth: 2,
          ip: "10.7.5.3",
          hasAdminRights: true,
          serversOnNetwork: ["u1", "u3"],
        }),
        makeNode("u3", {
          depth: 3,
          ip: "10.7.5.4",
          hasAdminRights: false,
          serversOnNetwork: ["u2"],
        }),
      ]);

      // 1. Budget <= 0 / NaN / Infinity clamp cleanly to requestedBudget = 0
      for (const badBudget of [0, -5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
        const clamped = planDarknetRelayExpansionInGraph(chainGraph, {
          maxNewAnchors: badBudget,
          includeUnauthenticated: true,
        });
        assertPlanTelescopingInvariants(clamped);
        expect(clamped.found).toBe(false);
        expect(clamped.requestedBudget).toBe(0);
        expect(clamped.steps).toStrictEqual([]);
      }

      // 2. includeUnauthenticated: false (default) cannot pass u1
      const authOnly = planDarknetRelayExpansionInGraph(chainGraph, { maxNewAnchors: 3 });
      assertPlanTelescopingInvariants(authOnly);
      expect(authOnly.found).toBe(false);
      expect(authOnly.requestedBudget).toBe(3);
      expect(authOnly.steps).toStrictEqual([]);

      // 3. includeUnauthenticated: true + huge budget 1_000_000 chains u1 -> u2 -> u3 and terminates in O(V)!
      const hugePlan = planDarknetRelayExpansionInGraph(chainGraph, {
        maxNewAnchors: 1_000_000,
        includeUnauthenticated: true,
      });
      assertPlanTelescopingInvariants(hugePlan);
      expect(hugePlan.found).toBe(true);
      expect(hugePlan.requestedBudget).toBe(1_000_000);
      expect(hugePlan.plannedAnchorCount).toBe(3);
      expect(hugePlan.afterBackboneSize).toBe(3);
      expect(hugePlan.afterMaxRelayDepth).toBe(3);
      expect(hugePlan.steps.map((s) => [s.hostname, s.requiresAuthentication, s.resultingRelayDepth])).toStrictEqual([
        ["u1", true, 1],
        ["u2", false, 2],
        ["u3", true, 3],
      ]);

      // 4. Permutation invariance & Object.freeze input immutability
      const reversed = makeGraph([...chainGraph.values()].reverse());
      expect(
        planDarknetRelayExpansionInGraph(reversed, { maxNewAnchors: 1_000_000, includeUnauthenticated: true }),
      ).toStrictEqual(hugePlan);
    });
  });

  describe("Live Netscript ns.dnet.planRelayExpansion(options?)", () => {
    test("enforces Darknet access gate, exact 0.5 GB static RAM cost, strict option validation, and prototype-pollution immunity", () => {
      // 1. Access gate before SF15 / Darkscape Navigator
      Player.bitNodeN = 1;
      Player.sourceFiles.delete(15);
      Player.getHomeComputer().programs = [];
      const nsHome = getNS(SpecialServers.Home);
      expect(() => nsHome.dnet.planRelayExpansion()).toThrow(/You do not have access to the dnet api/);

      // 2. Grant Darknet access & verify exact 0.5 GB static RAM cost (Base 1.6 + 0.5 = 2.1 GB)
      Player.sourceFiles.set(15, 1);
      getDarkscapeNavigator();
      const ramUsage = calculateRamUsage(
        "export async function main(ns) { ns.dnet.planRelayExpansion(); }",
        "plan-expansion.js" as ScriptFilePath,
        SpecialServers.Home,
        new Map(),
      );
      expect(ramUsage.cost).toBeCloseTo(RamCostConstants.Base + 0.5, 6);

      // 3. Reject non-plain objects & primitives
      expect(() => nsHome.dnet.planRelayExpansion("bad" as unknown as DarknetRelayExpansionOptions)).toThrow(
        /options/i,
      );
      expect(() => nsHome.dnet.planRelayExpansion(42 as unknown as DarknetRelayExpansionOptions)).toThrow(/options/i);
      expect(() => nsHome.dnet.planRelayExpansion(true as unknown as DarknetRelayExpansionOptions)).toThrow(/options/i);
      expect(() => nsHome.dnet.planRelayExpansion([] as unknown as DarknetRelayExpansionOptions)).toThrow(/options/i);
      expect(() => nsHome.dnet.planRelayExpansion(new Date() as unknown as DarknetRelayExpansionOptions)).toThrow(
        /options/i,
      );
      expect(() => nsHome.dnet.planRelayExpansion(new Map() as unknown as DarknetRelayExpansionOptions)).toThrow(
        /options/i,
      );
      expect(() => nsHome.dnet.planRelayExpansion(new Set() as unknown as DarknetRelayExpansionOptions)).toThrow(
        /options/i,
      );
      expect(() => nsHome.dnet.planRelayExpansion(/re/ as unknown as DarknetRelayExpansionOptions)).toThrow(/options/i);

      // 4. Strict validation of maxNewAnchors, targetHost, preferLabyrinth, includeUnauthenticated
      expect(() => nsHome.dnet.planRelayExpansion({ maxNewAnchors: -1 })).toThrow(/maxNewAnchors/i);
      expect(() => nsHome.dnet.planRelayExpansion({ maxNewAnchors: 1.5 })).toThrow(/maxNewAnchors/i);
      expect(() => nsHome.dnet.planRelayExpansion({ maxNewAnchors: Number.NaN })).toThrow(/maxNewAnchors/i);
      expect(() => nsHome.dnet.planRelayExpansion({ maxNewAnchors: Number.POSITIVE_INFINITY })).toThrow(
        /maxNewAnchors/i,
      );
      expect(() => nsHome.dnet.planRelayExpansion({ maxNewAnchors: "2" as unknown as number })).toThrow(
        /maxNewAnchors/i,
      );
      expect(() => nsHome.dnet.planRelayExpansion({ maxNewAnchors: null as unknown as number })).toThrow(
        /maxNewAnchors/i,
      );
      expect(() => nsHome.dnet.planRelayExpansion({ targetHost: 123 as unknown as string })).toThrow(/targetHost/i);
      expect(() => nsHome.dnet.planRelayExpansion({ preferLabyrinth: "yes" as unknown as boolean })).toThrow();
      expect(() => nsHome.dnet.planRelayExpansion({ includeUnauthenticated: 1 as unknown as boolean })).toThrow();

      // 5. Prototype-polluted options must NOT throw and MUST ignore inherited keys via Object.hasOwn
      const pollutedProto = {
        maxNewAnchors: -999,
        targetHost: 123,
        preferLabyrinth: "bad",
        includeUnauthenticated: "bad",
      };
      const pollutedOpts = Object.create(pollutedProto) as DarknetRelayExpansionOptions;
      expect(() => nsHome.dnet.planRelayExpansion(pollutedOpts)).not.toThrow();
      expect(nsHome.dnet.planRelayExpansion(pollutedOpts)).toStrictEqual(nsHome.dnet.planRelayExpansion());
    });

    test("auto-defaults budget to remaining Stasis slots (0 and 2 with TheBrokenWings+TheHammer), supports prebuilt node map reuse, deep-clones return, and matches live setStasisLink(true) execution 1:1", async () => {
      Player.sourceFiles.set(15, 3);
      // Base limit = 1; installing TheBrokenWings (+1) + TheHammer (+1) raises getStasisLinkLimit() to 3!
      Player.augmentations.push(
        { name: AugmentationName.TheBrokenWings, level: 1 },
        { name: AugmentationName.TheHammer, level: 1 },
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
        isStationary = false,
      ): DarknetServer => {
        const srv = new DarknetServer();
        srv.hostname = hostname;
        srv.ip = ip;
        srv.depth = depth;
        srv.maxRam = maxRam;
        srv.hasAdminRights = hasAdminRights;
        srv.isStationary = isStationary;
        return srv;
      };

      const a1 = makeLiveServer("exp-a1", "10.8.0.1" as IPAddress, 1, 16, true);
      const a2 = makeLiveServer("exp-a2", "10.8.0.2" as IPAddress, 2, 16, true);
      const a3 = makeLiveServer("exp-a3", "10.8.0.3" as IPAddress, 3, 16, true);
      const leaf = makeLiveServer("exp-leaf", "10.8.0.4" as IPAddress, 4, 32, true);
      const lab = makeLiveServer(SpecialServers.NormalLab, "10.8.0.5" as IPAddress, -1, 128, true, true);
      const customHosts = [a1.hostname, a2.hostname, a3.hostname, leaf.hostname, lab.hostname];

      darkweb.serversOnNetwork = [a1.hostname];
      a1.serversOnNetwork = [SpecialServers.DarkWeb, a2.hostname];
      a2.serversOnNetwork = [a1.hostname, a3.hostname];
      a3.serversOnNetwork = [a2.hostname, leaf.hostname, lab.hostname];
      leaf.serversOnNetwork = [a3.hostname];
      lab.serversOnNetwork = [a3.hostname];

      AddToAllServers(a1);
      AddToAllServers(a2);
      AddToAllServers(a3);
      AddToAllServers(leaf);
      AddToAllServers(lab);

      jest.useFakeTimers();
      try {
        // Place 1 real Stasis Link on exp-a1 -> remaining slots = 3 - 1 = 2!
        const nsA1 = getNS(a1.hostname);
        const link1 = nsA1.dnet.setStasisLink(true);
        await jest.advanceTimersByTimeAsync(60_000);
        expect((await link1).success).toBe(true);

        const nsHome = getNS(SpecialServers.Home);

        // 1. Prebuilt node map avoids GetAllServers rescan
        const prebuilt = darknetNetworkUtils.buildDarknetTopologyNodeMap();
        const scanSpy = jest.spyOn(AllServersModule, "GetAllServers");
        const fromPrebuilt = darknetNetworkUtils.planDarknetRelayExpansion({ maxNewAnchors: 2 }, prebuilt);
        expect(scanSpy).not.toHaveBeenCalled();
        scanSpy.mockRestore();

        // 2. Omitted maxNewAnchors auto-defaults to remaining stasis slots (2) & causes 0 save drift
        const saveBefore = JSON.stringify(getDarkNetSave());
        const autoPlan = nsHome.dnet.planRelayExpansion();
        expect(autoPlan).toStrictEqual(fromPrebuilt);
        expect(JSON.stringify(getDarkNetSave())).toBe(saveBefore);
        assertPlanTelescopingInvariants(autoPlan);

        expect(autoPlan.found).toBe(true);
        expect(autoPlan.requestedBudget).toBe(2);
        expect(autoPlan.plannedAnchorCount).toBe(2);
        expect(autoPlan.beforeBackboneSize).toBe(1);
        expect(autoPlan.afterBackboneSize).toBe(3);
        expect(autoPlan.beforeCoveredStandardServers).toBe(2); // exp-a1, exp-a2
        expect(autoPlan.afterCoveredStandardServers).toBe(4); // exp-a1, exp-a2, exp-a3, exp-leaf
        expect(autoPlan.beforeCoveredLabyrinthServers).toBe(0);
        expect(autoPlan.afterCoveredLabyrinthServers).toBe(1); // NormalLab covered by exp-a3!
        expect(autoPlan.beforeMaxRelayDepth).toBe(1);
        expect(autoPlan.afterMaxRelayDepth).toBe(3);
        expect(autoPlan.steps.map((s) => s.hostname)).toStrictEqual(["exp-a2", "exp-a3"]);

        // 3. Deep-clone isolation: mutating returned plan.steps does not affect next call
        autoPlan.steps[0].hostname = "mutated-step";
        autoPlan.steps.push({
          step: 99,
          hostname: "injected",
          parentHostname: "darkweb",
          resultingRelayDepth: 99,
          requiresAuthentication: false,
          backboneGain: 0,
          newlyCoveredStandard: 0,
          newlyCoveredLabyrinth: 0,
        });
        const cleanPlan = nsHome.dnet.planRelayExpansion();
        expect(cleanPlan.steps).toHaveLength(2);
        expect(cleanPlan.steps[0].hostname).toBe("exp-a2");

        // 4. Execute EVERY planned step via REAL ns.dnet.setStasisLink(true) and verify 1:1 live parity!
        setDarknetFlag("darknetSignalRelay", true);
        setDarknetFlag("darknetRelayLabyrinthBoost", true);

        for (const step of cleanPlan.steps) {
          const nsStep = getNS(step.hostname);
          const linkPromise = nsStep.dnet.setStasisLink(true);
          await jest.advanceTimersByTimeAsync(60_000);
          expect((await linkPromise).success).toBe(true);
        }

        const liveCoverage = nsHome.dnet.getRelayCoverageMap();
        expect(liveCoverage.backboneSize).toBe(cleanPlan.afterBackboneSize);
        expect(liveCoverage.maxRelayDepth).toBe(cleanPlan.afterMaxRelayDepth);
        expect(liveCoverage.coveredStandardServers).toBe(cleanPlan.afterCoveredStandardServers);
        expect(liveCoverage.coveredLabyrinthServers).toBe(cleanPlan.afterCoveredLabyrinthServers);

        // 5. Now all 3/3 Stasis Link slots are used -> remaining slots = 0 -> auto-budget returns requestedBudget: 0, found: false!
        const exhaustedPlan = nsHome.dnet.planRelayExpansion();
        assertPlanTelescopingInvariants(exhaustedPlan);
        expect(exhaustedPlan.found).toBe(false);
        expect(exhaustedPlan.requestedBudget).toBe(0);
        expect(exhaustedPlan.plannedAnchorCount).toBe(0);
        expect(exhaustedPlan.beforeBackboneSize).toBe(3);
        expect(exhaustedPlan.afterBackboneSize).toBe(3);
        expect(exhaustedPlan.steps).toStrictEqual([]);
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
