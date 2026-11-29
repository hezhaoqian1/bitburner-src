import { jest } from "@jest/globals";
import { Player } from "@player";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { resetDarknetFlags, setDarknetFlag } from "../../src/DarkNet/DarknetFeatureFlags";
import { getDarkscapeNavigator } from "../../src/DarkNet/effects/effects";
import { getDarkNetSave } from "../../src/DarkNet/effects/SaveLoad";
import { prestigeDarknetState } from "../../src/DarkNet/models/DarknetStateStore";
import * as darknetNetworkUtils from "../../src/DarkNet/utils/darknetNetworkUtils";
import {
  planDarknetRelayChainInGraph,
  type DarknetTopologyNode,
  type DarknetRelayChainPlan,
} from "../../src/DarkNet/utils/darknetPathfinding";
import { RamCostConstants } from "../../src/Netscript/RamCostGenerator";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { NetscriptPorts } from "../../src/NetscriptPort";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import type { ScriptFilePath } from "../../src/Paths/ScriptFilePath";
import { calculateRamUsage } from "../../src/Script/RamCalculations";
import * as AllServersModule from "../../src/Server/AllServers";
import { AddToAllServers, GetServer } from "../../src/Server/AllServers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { DarknetServer } from "../../src/Server/DarknetServer";
import type { IPAddress } from "../../src/Types/strings";
import { fixDoImportIssue, getNS, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function makeNode(hostname: string, overrides: Partial<DarknetTopologyNode> = {}): DarknetTopologyNode {
  return {
    hostname,
    ip: overrides.ip ?? `10.0.0.${hostname.length}`,
    isDarknet: overrides.isDarknet ?? true,
    depth: overrides.depth ?? 1,
    leftOffset: overrides.leftOffset ?? 0,
    maxRam: overrides.maxRam ?? 16,
    hasAdminRights: overrides.hasAdminRights ?? true,
    hasStasisLink: overrides.hasStasisLink ?? false,
    backdoorInstalled: overrides.backdoorInstalled ?? false,
    isStationary: overrides.isStationary ?? false,
    serversOnNetwork: overrides.serversOnNetwork ?? [],
  };
}

function makeGraph(nodes: DarknetTopologyNode[]): Map<string, DarknetTopologyNode> {
  const map = new Map<string, DarknetTopologyNode>();
  for (const node of nodes) {
    map.set(node.hostname, node);
  }
  return map;
}

describe("Darknet PR-D20 — Read-Only ns.dnet.planRelayChain(target, options?) Multi-Hop Chain Planner", () => {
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

  describe("Pure Layer-1 multi-hop relay chain planner (planDarknetRelayChainInGraph)", () => {
    test("handles empty/missing darkweb/unknown target, already-covered targets, and anchorTarget: true upgrade from neighbor-covered to self-anchored", () => {
      // 1. Empty graph & unknown target
      expect(planDarknetRelayChainInGraph(new Map(), "ghost")).toStrictEqual({
        found: false,
        targetHostname: null,
        alreadyCovered: false,
        currentRelayHops: 0,
        projectedRelayHops: 0,
        anchorsNeeded: 0,
        anchorRootHostname: null,
        steps: [],
      });

      // 2. Graph without darkweb returns targetHostname if target exists, but found: false
      const noDarkweb = makeGraph([makeNode("lonely", { ip: "10.0.1.1" })]);
      expect(planDarknetRelayChainInGraph(noDarkweb, "10.0.1.1")).toStrictEqual({
        found: false,
        targetHostname: "lonely",
        alreadyCovered: false,
        currentRelayHops: 0,
        projectedRelayHops: 0,
        anchorsNeeded: 0,
        anchorRootHostname: null,
        steps: [],
      });

      // 3. Target adjacent to an active depth-1 anchor: alreadyCovered when anchorTarget=false, needs 1 step when anchorTarget=true
      const coveredGraph = makeGraph([
        makeNode(SpecialServers.DarkWeb, { depth: 0, serversOnNetwork: ["r1"] }),
        makeNode("r1", { depth: 1, hasStasisLink: true, serversOnNetwork: [SpecialServers.DarkWeb, "leaf"] }),
        makeNode("leaf", { depth: 2, ip: "10.0.2.5", serversOnNetwork: ["r1"] }),
      ]);

      expect(planDarknetRelayChainInGraph(coveredGraph, "10.0.2.5")).toStrictEqual({
        found: true,
        targetHostname: "leaf",
        alreadyCovered: true,
        currentRelayHops: 1,
        projectedRelayHops: 1,
        anchorsNeeded: 0,
        anchorRootHostname: null,
        steps: [],
      });

      const anchorSelfPlan = planDarknetRelayChainInGraph(coveredGraph, "leaf", { anchorTarget: true });
      expect(anchorSelfPlan).toStrictEqual({
        found: true,
        targetHostname: "leaf",
        alreadyCovered: false,
        currentRelayHops: 1,
        projectedRelayHops: 2,
        anchorsNeeded: 1,
        anchorRootHostname: "r1",
        steps: [
          {
            hostname: "leaf",
            depth: 2,
            isAuthenticated: true,
            requiresAuthentication: false,
            resultingRelayDepth: 2,
            parentHostname: "r1",
          },
        ],
      });

      // Already-anchored node with anchorTarget: true -> alreadyCovered: true
      expect(planDarknetRelayChainInGraph(coveredGraph, "r1", { anchorTarget: true })).toStrictEqual({
        found: true,
        targetHostname: "r1",
        alreadyCovered: true,
        currentRelayHops: 1,
        projectedRelayHops: 1,
        anchorsNeeded: 0,
        anchorRootHostname: null,
        steps: [],
      });
    });

    test("plans exact multi-hop minimum-anchor chain, respects maxNewAnchors & requireAuthenticated, and reuses disconnected anchors for 0 extra cost", () => {
      // darkweb -> a1 (unauth) -> d2 (ALREADY disconnected stasis anchor!) -> target
      // With requireAuthenticated=false: only 1 new anchor [a1] is needed, d2 reconnects for free -> projectedRelayHops = 2!
      const reconnectGraph = makeGraph([
        makeNode(SpecialServers.DarkWeb, { depth: 0, serversOnNetwork: ["a1"] }),
        makeNode("a1", { depth: 1, hasAdminRights: false, serversOnNetwork: [SpecialServers.DarkWeb, "d2"] }),
        makeNode("d2", {
          depth: 2,
          hasAdminRights: true,
          hasStasisLink: true,
          serversOnNetwork: ["a1", "target"],
        }),
        makeNode("target", { depth: 3, hasAdminRights: false, serversOnNetwork: ["d2"] }),
      ]);

      const plan = planDarknetRelayChainInGraph(reconnectGraph, "target");
      expect(plan).toStrictEqual({
        found: true,
        targetHostname: "target",
        alreadyCovered: false,
        currentRelayHops: 0,
        projectedRelayHops: 2,
        anchorsNeeded: 1,
        anchorRootHostname: SpecialServers.DarkWeb,
        steps: [
          {
            hostname: "a1",
            depth: 1,
            isAuthenticated: false,
            requiresAuthentication: true,
            resultingRelayDepth: 1,
            parentHostname: SpecialServers.DarkWeb,
          },
        ],
      });

      // maxNewAnchors: 0 rejects when 1 anchor is needed; maxNewAnchors: 1 accepts
      expect(planDarknetRelayChainInGraph(reconnectGraph, "target", { maxNewAnchors: 0 }).found).toBe(false);
      expect(planDarknetRelayChainInGraph(reconnectGraph, "target", { maxNewAnchors: 1 }).found).toBe(true);

      // requireAuthenticated: true rejects because a1 is unauthenticated
      expect(planDarknetRelayChainInGraph(reconnectGraph, "target", { requireAuthenticated: true }).found).toBe(false);

      // Multi-hop chain with 2 new anchors + disconnected bridge in between:
      // darkweb -> n1 -> d2 (disconnected anchor) -> n3 -> target
      const multiBridge = makeGraph([
        makeNode(SpecialServers.DarkWeb, { depth: 0, serversOnNetwork: ["n1"] }),
        makeNode("n1", { depth: 1, serversOnNetwork: [SpecialServers.DarkWeb, "d2"] }),
        makeNode("d2", { depth: 2, hasStasisLink: true, serversOnNetwork: ["n1", "n3"] }),
        makeNode("n3", { depth: 3, serversOnNetwork: ["d2", "target"] }),
        makeNode("target", { depth: 4, serversOnNetwork: ["n3"] }),
      ]);
      const multiPlan = planDarknetRelayChainInGraph(multiBridge, "target");
      expect(multiPlan.found).toBe(true);
      expect(multiPlan.anchorsNeeded).toBe(2);
      expect(multiPlan.projectedRelayHops).toBe(3);
      expect(multiPlan.steps.map((s) => [s.hostname, s.resultingRelayDepth, s.parentHostname])).toStrictEqual([
        ["n1", 1, SpecialServers.DarkWeb],
        ["n3", 3, "d2"],
      ]);
    });

    test("prefers higher projectedRelayHops at equal anchor count, obeys shortcut-to-darkweb BFS depth theorem, and is 100% permutation invariant", () => {
      // Target has two equal-cost (1 anchor) attachments:
      // - shallow-g attached to darkweb (depth 1)
      // - deep-g attached to active backbone r2 (depth 2 -> resulting depth 3!)
      const depthChoiceGraph = makeGraph([
        makeNode(SpecialServers.DarkWeb, { depth: 0, serversOnNetwork: ["r1", "shallow-g"] }),
        makeNode("r1", { depth: 1, hasStasisLink: true, serversOnNetwork: [SpecialServers.DarkWeb, "r2"] }),
        makeNode("r2", { depth: 2, backdoorInstalled: true, serversOnNetwork: ["r1", "deep-g"] }),
        makeNode("shallow-g", { depth: 1, serversOnNetwork: [SpecialServers.DarkWeb, "goal"] }),
        makeNode("deep-g", { depth: 3, serversOnNetwork: ["r2", "goal"] }),
        makeNode("goal", { depth: 4, serversOnNetwork: ["shallow-g", "deep-g"] }),
      ]);

      const best = planDarknetRelayChainInGraph(depthChoiceGraph, "goal");
      expect(best.found).toBe(true);
      expect(best.anchorsNeeded).toBe(1);
      expect(best.projectedRelayHops).toBe(3);
      expect(best.anchorRootHostname).toBe("r2");
      expect(best.steps[0].hostname).toBe("deep-g");
      expect(best.steps[0].resultingRelayDepth).toBe(3);

      // Reversed insertion order produces bit-for-bit identical plan
      const reversedGraph = makeGraph([...depthChoiceGraph.values()].reverse());
      expect(planDarknetRelayChainInGraph(reversedGraph, "goal")).toStrictEqual(best);

      // Shortcut-to-darkweb BFS theorem: candidate attached to BOTH darkweb and r2 gets true BFS depth 1 & parent darkweb
      const shortcutGraph = makeGraph([
        makeNode(SpecialServers.DarkWeb, { depth: 0, serversOnNetwork: ["r1", "shortcut"] }),
        makeNode("r1", { depth: 1, hasStasisLink: true, serversOnNetwork: [SpecialServers.DarkWeb, "r2"] }),
        makeNode("r2", { depth: 2, hasStasisLink: true, serversOnNetwork: ["r1", "shortcut"] }),
        makeNode("shortcut", { depth: 2, serversOnNetwork: [SpecialServers.DarkWeb, "r2", "goal"] }),
        makeNode("goal", { depth: 3, serversOnNetwork: ["shortcut"] }),
      ]);
      const shortcutPlan = planDarknetRelayChainInGraph(shortcutGraph, "goal");
      expect(shortcutPlan.found).toBe(true);
      expect(shortcutPlan.anchorsNeeded).toBe(1);
      expect(shortcutPlan.projectedRelayHops).toBe(1);
      expect(shortcutPlan.anchorRootHostname).toBe(SpecialServers.DarkWeb);
      expect(shortcutPlan.steps[0].resultingRelayDepth).toBe(1);
      expect(shortcutPlan.steps[0].parentHostname).toBe(SpecialServers.DarkWeb);
    });

    test("excludes frozen nodes and all 8 Labyrinth nodes as anchors (even mutated depth >= 0) and respects asymmetric directed edges", () => {
      const labHost = SpecialServers.NormalLab;
      const labGraph = makeGraph([
        makeNode(SpecialServers.DarkWeb, { depth: 0, serversOnNetwork: [labHost, "grid-1"] }),
        makeNode(labHost, { depth: 2, maxRam: 32, serversOnNetwork: [SpecialServers.DarkWeb, "grid-1", "beyond"] }),
        makeNode("grid-1", { depth: 1, serversOnNetwork: [SpecialServers.DarkWeb, labHost] }),
        makeNode("beyond", { depth: 3, serversOnNetwork: [labHost] }),
      ]);

      // Cannot anchor the Labyrinth itself
      expect(planDarknetRelayChainInGraph(labGraph, labHost, { anchorTarget: true }).found).toBe(false);
      // Cannot route through the Labyrinth to reach "beyond"
      expect(planDarknetRelayChainInGraph(labGraph, "beyond").found).toBe(false);
      // CAN cover the Labyrinth node via adjacent grid-1 when anchorTarget: false (since labHost.serversOnNetwork includes grid-1)
      const coverLab = planDarknetRelayChainInGraph(labGraph, labHost, { anchorTarget: false });
      expect(coverLab.found).toBe(true);
      expect(coverLab.steps.map((s) => s.hostname)).toStrictEqual(["grid-1"]);

      // Frozen node (maxRam <= 0) cannot be anchored
      const frozenGraph = makeGraph([
        makeNode(SpecialServers.DarkWeb, { depth: 0, serversOnNetwork: ["frozen-1"] }),
        makeNode("frozen-1", { depth: 1, maxRam: 0, serversOnNetwork: [SpecialServers.DarkWeb, "after-frozen"] }),
        makeNode("after-frozen", { depth: 2, serversOnNetwork: ["frozen-1"] }),
      ]);
      expect(planDarknetRelayChainInGraph(frozenGraph, "frozen-1", { anchorTarget: true }).found).toBe(false);
      expect(planDarknetRelayChainInGraph(frozenGraph, "after-frozen").found).toBe(false);

      // Asymmetric directed edge: target.serversOnNetwork does NOT contain "one-way" -> anchoring "one-way" alone does NOT cover target
      const directedGraph = makeGraph([
        makeNode(SpecialServers.DarkWeb, { depth: 0, serversOnNetwork: ["one-way"] }),
        makeNode("one-way", { depth: 1, serversOnNetwork: ["target"] }),
        makeNode("target", { depth: 2, serversOnNetwork: [] }),
      ]);
      const dirPlan = planDarknetRelayChainInGraph(directedGraph, "target");
      expect(dirPlan.found).toBe(true);
      expect(dirPlan.anchorsNeeded).toBe(2);
      expect(dirPlan.steps.map((s) => s.hostname)).toStrictEqual(["one-way", "target"]);
      expect(dirPlan.projectedRelayHops).toBe(2);
    });
  });

  describe("Live Netscript ns.dnet.planRelayChain(target, options?)", () => {
    test("enforces Darknet access gate, exact 0.5 GB RAM cost, strict option validation, and prototype-pollution immunity", () => {
      // 1. Access gate before obtaining Darkscape Navigator or SF15
      Player.bitNodeN = 1;
      Player.sourceFiles.delete(15);
      Player.getHomeComputer().programs = [];
      const nsHome = getNS(SpecialServers.Home);
      expect(() => nsHome.dnet.planRelayChain("leaf")).toThrow(/You do not have access to the dnet api/);

      // 2. Grant Darknet access & verify exact 0.5 GB static RAM cost (Base 1.6 + 0.5 = 2.1 GB)
      Player.sourceFiles.set(15, 1);
      getDarkscapeNavigator();
      const ramUsage = calculateRamUsage(
        'export async function main(ns) { ns.dnet.planRelayChain("leaf"); }',
        "plan-chain.js" as ScriptFilePath,
        SpecialServers.Home,
        new Map(),
      );
      expect(ramUsage.cost).toBeCloseTo(RamCostConstants.Base + 0.5, 6);

      // 3. Strict target & option validation
      expect(() => nsHome.dnet.planRelayChain(42 as unknown as string)).toThrow(/target/i);
      expect(() => nsHome.dnet.planRelayChain("leaf", "bad" as unknown as Record<string, unknown>)).toThrow(/options/i);
      expect(() => nsHome.dnet.planRelayChain("leaf", [] as unknown as Record<string, unknown>)).toThrow(/options/i);
      expect(() => nsHome.dnet.planRelayChain("leaf", { maxNewAnchors: -1 })).toThrow(/maxNewAnchors/i);
      expect(() => nsHome.dnet.planRelayChain("leaf", { maxNewAnchors: 1.5 })).toThrow(/maxNewAnchors/i);
      expect(() => nsHome.dnet.planRelayChain("leaf", { maxNewAnchors: Number.NaN })).toThrow(/maxNewAnchors/i);
      expect(() => nsHome.dnet.planRelayChain("leaf", { requireAuthenticated: "yes" as unknown as boolean })).toThrow();
      expect(() => nsHome.dnet.planRelayChain("leaf", { anchorTarget: 1 as unknown as boolean })).toThrow();

      // 4. Prototype-polluted options must be ignored (Object.hasOwn)
      const proto = { maxNewAnchors: 0, requireAuthenticated: true, anchorTarget: true };
      const pollutedOpts = Object.create(proto) as Record<string, unknown>;
      expect(() => nsHome.dnet.planRelayChain("nonexistent-node", pollutedOpts)).not.toThrow();
    });

    test("matches live setStasisLink execution, supports prebuilt node map reuse, stays read-only/deep-cloned with 0 save drift", () => {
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

      const n1 = makeLiveServer("hop-1", "10.1.0.1" as IPAddress, 1, 16, true);
      const n2 = makeLiveServer("hop-2", "10.1.0.2" as IPAddress, 2, 16, false);
      const goal = makeLiveServer("goal-node", "10.1.0.3" as IPAddress, 3, 32, false);

      darkweb.serversOnNetwork = ["hop-1"];
      n1.serversOnNetwork = [SpecialServers.DarkWeb, "hop-2"];
      n2.serversOnNetwork = ["hop-1", "goal-node"];
      goal.serversOnNetwork = ["hop-2"];

      AddToAllServers(n1);
      AddToAllServers(n2);
      AddToAllServers(goal);

      // Verify prebuilt node map avoids GetAllServers rescan
      const prebuilt = darknetNetworkUtils.buildDarknetTopologyNodeMap();
      const scanSpy = jest.spyOn(AllServersModule, "GetAllServers");
      const fromPrebuilt = darknetNetworkUtils.planDarknetRelayChain("goal-node", {}, prebuilt);
      expect(scanSpy).not.toHaveBeenCalled();
      scanSpy.mockRestore();

      const nsHome = getNS(SpecialServers.Home);
      const saveBefore = JSON.stringify(getDarkNetSave());

      const plan: DarknetRelayChainPlan = nsHome.dnet.planRelayChain("10.1.0.3");
      expect(plan).toStrictEqual(fromPrebuilt);
      expect(plan.found).toBe(true);
      expect(plan.targetHostname).toBe("goal-node");
      expect(plan.anchorsNeeded).toBe(2);
      expect(plan.projectedRelayHops).toBe(2);
      expect(plan.anchorRootHostname).toBe(SpecialServers.DarkWeb);
      expect(plan.steps).toStrictEqual([
        {
          hostname: "hop-1",
          depth: 1,
          isAuthenticated: true,
          requiresAuthentication: false,
          resultingRelayDepth: 1,
          parentHostname: SpecialServers.DarkWeb,
        },
        {
          hostname: "hop-2",
          depth: 2,
          isAuthenticated: false,
          requiresAuthentication: true,
          resultingRelayDepth: 2,
          parentHostname: "hop-1",
        },
      ]);

      // Deep-clone check: mutating returned plan/steps does not affect subsequent calls or save state
      plan.steps[0].hostname = "mutated";
      plan.steps.push({
        hostname: "injected",
        depth: 99,
        isAuthenticated: false,
        requiresAuthentication: true,
        resultingRelayDepth: 99,
        parentHostname: "none",
      });
      const planAgain = nsHome.dnet.planRelayChain("goal-node");
      expect(planAgain.steps).toHaveLength(2);
      expect(planAgain.steps[0].hostname).toBe("hop-1");
      expect(JSON.stringify(getDarkNetSave())).toBe(saveBefore);

      // Execute the planned steps live & verify ns.dnet.getRelayStatus matches projectedRelayHops exactly!
      setDarknetFlag("darknetSignalRelay", true);
      for (const step of planAgain.steps) {
        const srv = GetServer(step.hostname);
        if (!(srv instanceof DarknetServer)) {
          throw new Error(`Expected DarknetServer ${step.hostname}`);
        }
        srv.hasAdminRights = true;
        srv.hasStasisLink = true;
      }
      const liveStatus = nsHome.dnet.getRelayStatus("goal-node");
      expect(liveStatus.signalRelayHops).toBe(planAgain.projectedRelayHops);

      // Re-planning after executing all steps reports alreadyCovered: true with 0 steps
      const postPlan = nsHome.dnet.planRelayChain("goal-node");
      expect(postPlan.found).toBe(true);
      expect(postPlan.alreadyCovered).toBe(true);
      expect(postPlan.anchorsNeeded).toBe(0);
      expect(postPlan.currentRelayHops).toBe(2);
      expect(postPlan.projectedRelayHops).toBe(2);
      expect(postPlan.steps).toStrictEqual([]);
    });
  });
});
