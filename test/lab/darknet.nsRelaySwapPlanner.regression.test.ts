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
  planDarknetRelaySwapInGraph,
  type DarknetRelaySwapPlan,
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
import { AddToAllServers, GetServer } from "../../src/Server/AllServers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { DarknetServer } from "../../src/Server/DarknetServer";
import type { IPAddress } from "../../src/Types/strings";
import { fixDoImportIssue, getNS, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function makeNode(hostname: string, overrides: Partial<DarknetTopologyNode> = {}): DarknetTopologyNode {
  return Object.freeze({
    hostname,
    ip: overrides.ip ?? `10.2.0.${hostname.length}`,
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

describe("Darknet PR-D22 — Read-Only ns.dnet.planRelaySwap(options?) Anchor Relocation Planner", () => {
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

  describe("Pure Layer-1 anchor swap planner (planDarknetRelaySwapInGraph)", () => {
    test("reclaims disconnected and frozen stasis anchors (+1 backbone) and clears both stasis and backdoor on real stasis unlinks", () => {
      // 1. Empty graph -> neutral not-found
      expect(planDarknetRelaySwapInGraph(new Map())).toStrictEqual({
        found: false,
        removeHostname: null,
        addHostname: null,
        removeWasDisconnected: false,
        beforeBackboneSize: 0,
        afterBackboneSize: 0,
        backboneSizeDelta: 0,
        beforeCoveredCount: 0,
        afterCoveredCount: 0,
        coveredCountDelta: 0,
        beforeMaxRelayDepth: 0,
        afterMaxRelayDepth: 0,
        addResultingRelayDepth: 0,
        targetHostname: null,
        beforeTargetRelayHops: 0,
        afterTargetRelayHops: 0,
        evaluatedSwapCount: 0,
      });

      // 2. Reclaiming a disconnected stasis anchor yields backboneSizeDelta = +1 and removeWasDisconnected = true
      // darkweb -- r1(stasis) -- c1 -- c2
      // stranded(stasis) is isolated
      const disconnectedGraph = makeGraph([
        makeNode(SpecialServers.DarkWeb, { depth: 0, serversOnNetwork: ["r1"] }),
        makeNode("r1", { depth: 1, hasStasisLink: true, serversOnNetwork: [SpecialServers.DarkWeb, "c1"] }),
        makeNode("c1", { depth: 2, serversOnNetwork: ["r1", "c2"] }),
        makeNode("c2", { depth: 3, serversOnNetwork: ["c1"] }),
        makeNode("stranded", { depth: 4, hasStasisLink: true, serversOnNetwork: [] }),
      ]);

      const reclaimPlan = planDarknetRelaySwapInGraph(disconnectedGraph);
      expect(reclaimPlan).toStrictEqual({
        found: true,
        removeHostname: "stranded",
        addHostname: "c1",
        removeWasDisconnected: true,
        beforeBackboneSize: 1,
        afterBackboneSize: 2,
        backboneSizeDelta: 1,
        beforeCoveredCount: 2, // r1, c1
        afterCoveredCount: 3, // r1, c1, c2
        coveredCountDelta: 1,
        beforeMaxRelayDepth: 1,
        afterMaxRelayDepth: 2,
        addResultingRelayDepth: 2,
        targetHostname: null,
        beforeTargetRelayHops: 0,
        afterTargetRelayHops: 0,
        evaluatedSwapCount: 1, // only (stranded, c1) connects into backbone without shrinking
      });

      // 3. Reclaiming a frozen stasis-linked node (maxRam: 0) even if physically adjacent to darkweb
      const frozenReclaimGraph = makeGraph([
        makeNode(SpecialServers.DarkWeb, { depth: 0, serversOnNetwork: ["frozen-stasis", "live-1"] }),
        makeNode("frozen-stasis", {
          depth: 1,
          maxRam: 0,
          hasStasisLink: true,
          serversOnNetwork: [SpecialServers.DarkWeb],
        }),
        makeNode("live-1", { depth: 1, maxRam: 16, serversOnNetwork: [SpecialServers.DarkWeb, "live-2"] }),
        makeNode("live-2", { depth: 2, maxRam: 16, serversOnNetwork: ["live-1"] }),
      ]);
      const frozenPlan = planDarknetRelaySwapInGraph(frozenReclaimGraph);
      expect(frozenPlan.found).toBe(true);
      expect(frozenPlan.removeHostname).toBe("frozen-stasis");
      expect(frozenPlan.addHostname).toBe("live-1");
      expect(frozenPlan.removeWasDisconnected).toBe(true);
      expect(frozenPlan.beforeBackboneSize).toBe(0);
      expect(frozenPlan.afterBackboneSize).toBe(1);
      expect(frozenPlan.backboneSizeDelta).toBe(1);
      expect(frozenPlan.beforeCoveredCount).toBe(0);
      expect(frozenPlan.afterCoveredCount).toBe(2);
      expect(frozenPlan.coveredCountDelta).toBe(2);

      // 4. Real stasis anchors (hasStasisLink: true, backdoorInstalled: true) lose BOTH flags on setStasisLink(false):
      // on darkweb -- r1(stasis+backdoor) -- r2 -- r3, removing r1 collapses the backbone to 0 so (r1 -> r2) is NEVER valid!
      const singleChainRealStasis = makeGraph([
        makeNode(SpecialServers.DarkWeb, { depth: 0, serversOnNetwork: ["r1"] }),
        makeNode("r1", {
          depth: 1,
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: [SpecialServers.DarkWeb, "r2"],
        }),
        makeNode("r2", { depth: 2, serversOnNetwork: ["r1", "r3"] }),
        makeNode("r3", { depth: 3, serversOnNetwork: ["r2"] }),
      ]);
      expect(planDarknetRelaySwapInGraph(singleChainRealStasis)).toStrictEqual({
        found: false,
        removeHostname: null,
        addHostname: null,
        removeWasDisconnected: false,
        beforeBackboneSize: 1,
        afterBackboneSize: 1,
        backboneSizeDelta: 0,
        beforeCoveredCount: 2, // r1, r2
        afterCoveredCount: 2,
        coveredCountDelta: 0,
        beforeMaxRelayDepth: 1,
        afterMaxRelayDepth: 1,
        addResultingRelayDepth: 0,
        targetHostname: null,
        beforeTargetRelayHops: 0,
        afterTargetRelayHops: 0,
        evaluatedSwapCount: 0,
      });
      // Even with allowBackboneShrink: true, r2 cannot reach darkweb once r1 is unlinked!
      expect(planDarknetRelaySwapInGraph(singleChainRealStasis, { allowBackboneShrink: true }).found).toBe(false);
    });

    test("protects real stasis+backdoor critical bridges when allowBackboneShrink=false, allows when true, and respects includeUnauthenticated", () => {
      // darkweb -- bridge(stasis+backdoor) -- mid(backdoor-only) -- tip(backdoor-only)
      // darkweb -- alt-branch (auth)
      // Real setStasisLink(false) clears both hasStasisLink and backdoorInstalled on bridge -> collapses mid + tip (delta = -2)
      const bridgeOnlyGraph = makeGraph([
        makeNode(SpecialServers.DarkWeb, { depth: 0, serversOnNetwork: ["bridge", "alt-branch"] }),
        makeNode("bridge", {
          depth: 1,
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: [SpecialServers.DarkWeb, "mid"],
        }),
        makeNode("mid", { depth: 2, backdoorInstalled: true, serversOnNetwork: ["bridge", "tip"] }),
        makeNode("tip", { depth: 3, backdoorInstalled: true, serversOnNetwork: ["mid"] }),
        makeNode("alt-branch", { depth: 1, serversOnNetwork: [SpecialServers.DarkWeb] }),
      ]);

      const blockedPlan = planDarknetRelaySwapInGraph(bridgeOnlyGraph);
      expect(blockedPlan.found).toBe(false);
      expect(blockedPlan.evaluatedSwapCount).toBe(0);
      expect(blockedPlan.beforeBackboneSize).toBe(3);
      expect(blockedPlan.afterBackboneSize).toBe(3);
      expect(blockedPlan.backboneSizeDelta).toBe(0);
      expect(blockedPlan.beforeMaxRelayDepth).toBe(3);
      expect(blockedPlan.afterMaxRelayDepth).toBe(3);

      const shrinkAllowed = planDarknetRelaySwapInGraph(bridgeOnlyGraph, { allowBackboneShrink: true });
      expect(shrinkAllowed.found).toBe(true);
      expect(shrinkAllowed.removeHostname).toBe("bridge");
      expect(shrinkAllowed.addHostname).toBe("alt-branch");
      expect(shrinkAllowed.removeWasDisconnected).toBe(false);
      expect(shrinkAllowed.beforeBackboneSize).toBe(3);
      expect(shrinkAllowed.afterBackboneSize).toBe(1);
      expect(shrinkAllowed.backboneSizeDelta).toBe(-2);
      expect(shrinkAllowed.addResultingRelayDepth).toBe(1);
      expect(shrinkAllowed.evaluatedSwapCount).toBe(1);

      // Real 3-anchor chain where ALL anchors have (hasStasisLink: true, backdoorInstalled: true):
      // darkweb -- bridge -- mid -- tip, plus darkweb -- alt
      // Only "tip" is a safe non-bridge removal (delta = 0); "bridge" and "mid" MUST be protected!
      const realThreeChain = makeGraph([
        makeNode(SpecialServers.DarkWeb, { depth: 0, serversOnNetwork: ["bridge", "alt"] }),
        makeNode("bridge", {
          depth: 1,
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: [SpecialServers.DarkWeb, "mid"],
        }),
        makeNode("mid", {
          depth: 2,
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: ["bridge", "tip"],
        }),
        makeNode("tip", {
          depth: 3,
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: ["mid"],
        }),
        makeNode("alt", { depth: 1, serversOnNetwork: [SpecialServers.DarkWeb] }),
      ]);
      const safeLeafSwap = planDarknetRelaySwapInGraph(realThreeChain);
      expect(safeLeafSwap.found).toBe(true);
      expect(safeLeafSwap.removeHostname).toBe("tip");
      expect(safeLeafSwap.addHostname).toBe("alt");
      expect(safeLeafSwap.beforeBackboneSize).toBe(3);
      expect(safeLeafSwap.afterBackboneSize).toBe(3);
      expect(safeLeafSwap.backboneSizeDelta).toBe(0);
      expect(safeLeafSwap.evaluatedSwapCount).toBe(1);

      // Adding a safe leaf stasis anchor ("side-leaf") allows non-shrinking swap while protecting "bridge"
      const bridgePlusLeafGraph = makeGraph([
        makeNode(SpecialServers.DarkWeb, { depth: 0, serversOnNetwork: ["bridge", "side-leaf"] }),
        makeNode("bridge", {
          depth: 1,
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: [SpecialServers.DarkWeb, "mid"],
        }),
        makeNode("mid", { depth: 2, backdoorInstalled: true, serversOnNetwork: ["bridge", "unauth-ext"] }),
        makeNode("side-leaf", {
          depth: 1,
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: [SpecialServers.DarkWeb],
        }),
        makeNode("unauth-ext", {
          depth: 3,
          hasAdminRights: false,
          serversOnNetwork: ["mid", "far-leaf"],
        }),
        makeNode("far-leaf", { depth: 4, serversOnNetwork: ["unauth-ext"] }),
      ]);

      // Default includeUnauthenticated=false: unauth-ext is excluded -> no non-shrinking add candidate
      const authOnlyPlan = planDarknetRelaySwapInGraph(bridgePlusLeafGraph);
      expect(authOnlyPlan.found).toBe(false);
      expect(authOnlyPlan.evaluatedSwapCount).toBe(0);

      // includeUnauthenticated=true: relocates side-leaf -> unauth-ext without touching bridge!
      const withUnauthPlan = planDarknetRelaySwapInGraph(bridgePlusLeafGraph, { includeUnauthenticated: true });
      expect(withUnauthPlan.found).toBe(true);
      expect(withUnauthPlan.removeHostname).toBe("side-leaf");
      expect(withUnauthPlan.addHostname).toBe("unauth-ext");
      expect(withUnauthPlan.backboneSizeDelta).toBe(0);
      expect(withUnauthPlan.beforeBackboneSize).toBe(3);
      expect(withUnauthPlan.afterBackboneSize).toBe(3);
      expect(withUnauthPlan.beforeMaxRelayDepth).toBe(2);
      expect(withUnauthPlan.afterMaxRelayDepth).toBe(3);
      expect(withUnauthPlan.addResultingRelayDepth).toBe(3);
      expect(withUnauthPlan.beforeCoveredCount).toBe(4);
      expect(withUnauthPlan.afterCoveredCount).toBe(4);
      expect(withUnauthPlan.coveredCountDelta).toBe(0);
    });

    test("excludes all 8 Labyrinth nodes (even mutated depth >= 0) and depth < 0 nodes from addCandidates and transit hops while supporting them as targetHost", () => {
      const allLabyrinthHosts = [
        SpecialServers.NormalLab,
        SpecialServers.CruelLab,
        SpecialServers.MercilessLab,
        SpecialServers.UberLab,
        SpecialServers.EternalLab,
        SpecialServers.EndlessLab,
        SpecialServers.FinalLab,
        SpecialServers.BonusLab,
      ];

      // 1. Graph containing ONLY the 8 Labyrinth nodes (even with mutated depth: 7, isStationary: false) + a depth: -1 node as non-stasis neighbors
      const labAndNegOnlyGraph = makeGraph([
        makeNode(SpecialServers.DarkWeb, {
          depth: 0,
          serversOnNetwork: [...allLabyrinthHosts, "neg-depth"],
        }),
        makeNode("stranded-stasis", {
          depth: 2,
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: [],
        }),
        makeNode("neg-depth", {
          depth: -1,
          maxRam: 64,
          isStationary: false,
          serversOnNetwork: [SpecialServers.DarkWeb],
        }),
        ...allLabyrinthHosts.map((labHost) =>
          makeNode(labHost, {
            depth: 7,
            maxRam: 64,
            isStationary: false,
            serversOnNetwork: [SpecialServers.DarkWeb],
          }),
        ),
      ]);

      const noValidAdd = planDarknetRelaySwapInGraph(labAndNegOnlyGraph, { includeUnauthenticated: true });
      expect(noValidAdd.found).toBe(false);
      expect(noValidAdd.addHostname).toBeNull();
      expect(noValidAdd.evaluatedSwapCount).toBe(0);

      // 2. Labyrinth & depth < 0 nodes MUST NOT be traversed as transit hops during target steering,
      // yet passing a Labyrinth node as targetHost STILL covers it via an adjacent standard grid node!
      // darkweb -- anchor-1(stasis+backdoor) -- grid-lab-side -- NormalLab -- beyond-lab
      //                                      \-- grid-real-1 -- grid-real-2 -- beyond-lab
      // darkweb -- anchor-2(stasis+backdoor)
      // For targetHost = "beyond-lab":
      //   - Through NormalLab (mutated depth: 7) would be distance 2 from grid-lab-side,
      //   - Through standard grid (grid-real-1 -> grid-real-2 -> beyond-lab) is distance 2 from grid-real-1 (or 3 if we add grid-real-3).
      // Make the real path strictly longer (3 hops: grid-real-1 -> g2 -> g3 -> beyond-lab) than the illegal lab shortcut (2 hops: grid-lab-side -> NormalLab -> beyond-lab)!
      const transitGuardGraph = makeGraph([
        makeNode(SpecialServers.DarkWeb, { depth: 0, serversOnNetwork: ["anchor-1", "anchor-2"] }),
        makeNode("anchor-1", {
          depth: 1,
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: [SpecialServers.DarkWeb, "grid-lab-side", "grid-neg-side", "grid-real-1"],
        }),
        makeNode("anchor-2", {
          depth: 1,
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: [SpecialServers.DarkWeb],
        }),
        makeNode("grid-lab-side", {
          depth: 2,
          serversOnNetwork: ["anchor-1", SpecialServers.NormalLab],
        }),
        makeNode(SpecialServers.NormalLab, {
          depth: 7,
          maxRam: 64,
          isStationary: false,
          serversOnNetwork: ["grid-lab-side", "beyond-lab"],
        }),
        makeNode("grid-neg-side", {
          depth: 2,
          serversOnNetwork: ["anchor-1", "neg-transit"],
        }),
        makeNode("neg-transit", {
          depth: -1,
          maxRam: 64,
          isStationary: false,
          serversOnNetwork: ["grid-neg-side", "beyond-lab"],
        }),
        makeNode("grid-real-1", { depth: 2, serversOnNetwork: ["anchor-1", "grid-real-2"] }),
        makeNode("grid-real-2", { depth: 3, serversOnNetwork: ["grid-real-1", "grid-real-3"] }),
        makeNode("grid-real-3", { depth: 4, serversOnNetwork: ["grid-real-2", "beyond-lab"] }),
        makeNode("beyond-lab", {
          depth: 5,
          serversOnNetwork: [SpecialServers.NormalLab, "neg-transit", "grid-real-3"],
        }),
      ]);

      // Steering toward "beyond-lab" MUST NOT route through NormalLab or neg-transit -> MUST pick grid-real-1!
      const steerBeyond = planDarknetRelaySwapInGraph(transitGuardGraph, { targetHost: "beyond-lab" });
      expect(steerBeyond.found).toBe(true);
      expect(steerBeyond.removeHostname).toBe("anchor-2");
      expect(steerBeyond.addHostname).toBe("grid-real-1");

      // Targeting SpecialServers.NormalLab itself covers it via standard grid neighbor "grid-lab-side" (never NormalLab itself)
      const targetLab = planDarknetRelaySwapInGraph(transitGuardGraph, { targetHost: SpecialServers.NormalLab });
      expect(targetLab.found).toBe(true);
      expect(targetLab.targetHostname).toBe(SpecialServers.NormalLab);
      expect(targetLab.removeHostname).toBe("anchor-2");
      expect(targetLab.addHostname).toBe("grid-lab-side");
      expect(targetLab.afterTargetRelayHops).toBe(2);
    });

    test("steers toward targetHost by hostname and IP, minimizes distance when uncovered, handles unknown/non-darknet targets, and is 100% permutation-invariant", () => {
      // darkweb -- anchor-a(stasis) -- branch-a -- a-leaf1, a-leaf2 (big coverage)
      // darkweb -- anchor-b(stasis)
      // anchor-a -- branch-target -- target-node(ip 10.9.9.9) -- far-goal
      // Without targetHost: prefers branch-a (more covered neighbors).
      // With targetHost="target-node" or "10.9.9.9": prefers branch-target to cover target-node at depth 2!
      // With targetHost="far-goal": neither single swap covers far-goal, so minimizes afterTargetDist (branch-target -> dist 2 vs branch-a -> dist 3)!
      const steeringGraph = makeGraph([
        makeNode(SpecialServers.DarkWeb, { depth: 0, serversOnNetwork: ["anchor-a", "anchor-b"] }),
        makeNode("anchor-a", {
          depth: 1,
          hasStasisLink: true,
          serversOnNetwork: [SpecialServers.DarkWeb, "branch-a", "branch-target"],
        }),
        makeNode("anchor-b", { depth: 1, hasStasisLink: true, serversOnNetwork: [SpecialServers.DarkWeb] }),
        makeNode("branch-a", {
          depth: 2,
          serversOnNetwork: ["anchor-a", "a-leaf1", "a-leaf2", "a-leaf3"],
        }),
        makeNode("a-leaf1", { depth: 3, serversOnNetwork: ["branch-a"] }),
        makeNode("a-leaf2", { depth: 3, serversOnNetwork: ["branch-a"] }),
        makeNode("a-leaf3", { depth: 3, serversOnNetwork: ["branch-a"] }),
        makeNode("branch-target", { depth: 2, serversOnNetwork: ["anchor-a", "target-node"] }),
        makeNode("target-node", {
          depth: 3,
          ip: "10.9.9.9",
          serversOnNetwork: ["branch-target", "far-goal"],
        }),
        makeNode("far-goal", { depth: 4, serversOnNetwork: ["target-node"] }),
        makeNode("n00dles", { isDarknet: false, depth: -1, serversOnNetwork: [] }),
      ]);

      // 1. Unconstrained (and empty targetHost "") maximizes coverage -> picks (anchor-b -> branch-a)
      const unconstrained = planDarknetRelaySwapInGraph(steeringGraph);
      expect(unconstrained.found).toBe(true);
      expect(unconstrained.removeHostname).toBe("anchor-b");
      expect(unconstrained.addHostname).toBe("branch-a");
      expect(unconstrained.targetHostname).toBeNull();
      expect(planDarknetRelaySwapInGraph(steeringGraph, { targetHost: "" })).toStrictEqual(unconstrained);

      // 2. Targeted by hostname & IP -> picks (anchor-b -> branch-target) covering target-node at depth 2
      const byHost = planDarknetRelaySwapInGraph(steeringGraph, { targetHost: "target-node" });
      const byIp = planDarknetRelaySwapInGraph(steeringGraph, { targetHost: "10.9.9.9" });
      expect(byIp).toStrictEqual(byHost);
      expect(byHost.found).toBe(true);
      expect(byHost.removeHostname).toBe("anchor-b");
      expect(byHost.addHostname).toBe("branch-target");
      expect(byHost.targetHostname).toBe("target-node");
      expect(byHost.beforeTargetRelayHops).toBe(0);
      expect(byHost.afterTargetRelayHops).toBe(2);

      // 3. Far target (unreachable in 1 swap): minimizes distance from active backbone -> picks (anchor-b -> branch-target)
      const farPlan = planDarknetRelaySwapInGraph(steeringGraph, { targetHost: "far-goal" });
      expect(farPlan.found).toBe(true);
      expect(farPlan.removeHostname).toBe("anchor-b");
      expect(farPlan.addHostname).toBe("branch-target");
      expect(farPlan.targetHostname).toBe("far-goal");
      expect(farPlan.beforeTargetRelayHops).toBe(0);
      expect(farPlan.afterTargetRelayHops).toBe(0);

      // 4. Unknown & non-Darknet targetHost -> found: false, targetHostname: null, evaluatedSwapCount: 0, exact before* metrics
      for (const badTarget of ["ghost-node", "n00dles"]) {
        const badPlan = planDarknetRelaySwapInGraph(steeringGraph, { targetHost: badTarget });
        expect(badPlan).toStrictEqual({
          found: false,
          removeHostname: null,
          addHostname: null,
          removeWasDisconnected: false,
          beforeBackboneSize: 2,
          afterBackboneSize: 2,
          backboneSizeDelta: 0,
          beforeCoveredCount: 4, // anchor-a, anchor-b, branch-a, branch-target
          afterCoveredCount: 4,
          coveredCountDelta: 0,
          beforeMaxRelayDepth: 1,
          afterMaxRelayDepth: 1,
          addResultingRelayDepth: 0,
          targetHostname: null,
          beforeTargetRelayHops: 0,
          afterTargetRelayHops: 0,
          evaluatedSwapCount: 0,
        });
      }

      // 5. Permutation invariance (reversed map insertion order) & input immutability (nodes are Object.freeze)
      const reversedGraph = makeGraph([...steeringGraph.values()].reverse());
      expect(planDarknetRelaySwapInGraph(reversedGraph, { targetHost: "target-node" })).toStrictEqual(byHost);
      expect(planDarknetRelaySwapInGraph(reversedGraph)).toStrictEqual(unconstrained);
    });
  });

  describe("Live Netscript ns.dnet.planRelaySwap(options?)", () => {
    test("enforces Darknet access gate, exact 0.5 GB RAM cost, strict option validation, and prototype-pollution immunity", () => {
      // 1. Access gate before obtaining Darkscape Navigator or SF15
      Player.bitNodeN = 1;
      Player.sourceFiles.delete(15);
      Player.getHomeComputer().programs = [];
      const nsHome = getNS(SpecialServers.Home);
      expect(() => nsHome.dnet.planRelaySwap()).toThrow(/You do not have access to the dnet api/);

      // 2. Grant Darknet access & verify exact 0.5 GB static RAM cost (Base 1.6 + 0.5 = 2.1 GB)
      Player.sourceFiles.set(15, 1);
      getDarkscapeNavigator();
      const ramUsage = calculateRamUsage(
        "export async function main(ns) { ns.dnet.planRelaySwap(); }",
        "plan-swap.js" as ScriptFilePath,
        SpecialServers.Home,
        new Map(),
      );
      expect(ramUsage.cost).toBeCloseTo(RamCostConstants.Base + 0.5, 6);

      // 3. Strict option validation (reject non-plain objects, non-string targetHost, non-boolean flags)
      expect(() => nsHome.dnet.planRelaySwap("bad" as unknown as Record<string, unknown>)).toThrow(/options/i);
      expect(() => nsHome.dnet.planRelaySwap(42 as unknown as Record<string, unknown>)).toThrow(/options/i);
      expect(() => nsHome.dnet.planRelaySwap([] as unknown as Record<string, unknown>)).toThrow(/options/i);
      expect(() => nsHome.dnet.planRelaySwap(new Date() as unknown as Record<string, unknown>)).toThrow(/options/i);
      expect(() => nsHome.dnet.planRelaySwap(new Map() as unknown as Record<string, unknown>)).toThrow(/options/i);
      expect(() => nsHome.dnet.planRelaySwap(new Set() as unknown as Record<string, unknown>)).toThrow(/options/i);
      expect(() => nsHome.dnet.planRelaySwap(/re/ as unknown as Record<string, unknown>)).toThrow(/options/i);
      expect(() => nsHome.dnet.planRelaySwap({ targetHost: 123 as unknown as string })).toThrow(/targetHost/i);
      expect(() => nsHome.dnet.planRelaySwap({ includeUnauthenticated: "yes" as unknown as boolean })).toThrow();
      expect(() => nsHome.dnet.planRelaySwap({ allowBackboneShrink: 1 as unknown as boolean })).toThrow();

      // 4. Prototype-polluted options must be ignored via Object.hasOwn (no throw, inherited keys ignored)
      const proto = {
        targetHost: "nonexistent-proto-target",
        includeUnauthenticated: true,
        allowBackboneShrink: true,
      };
      const pollutedOpts = Object.create(proto) as Record<string, unknown>;
      expect(() => nsHome.dnet.planRelaySwap(pollutedOpts)).not.toThrow();
      expect(nsHome.dnet.planRelaySwap(pollutedOpts).targetHostname).toBeNull();
    });

    test("matches live ns.dnet.setStasisLink(false/true) execution 1:1, supports prebuilt node map reuse, stays read-only with defensive copy and 0 save drift", async () => {
      Player.sourceFiles.set(15, 3);
      Player.augmentations.push({ name: AugmentationName.TheBrokenWings, level: 1 });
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

      const a1 = makeLiveServer("anchor-1", "10.3.0.1" as IPAddress, 1, 16, true);
      const sideLeaf = makeLiveServer("side-leaf", "10.3.0.2" as IPAddress, 1, 16, true);
      const nextHop = makeLiveServer("next-hop", "10.3.0.3" as IPAddress, 2, 16, true);
      const goal = makeLiveServer("goal-node", "10.3.0.4" as IPAddress, 3, 32, true);

      darkweb.serversOnNetwork = ["anchor-1", "side-leaf"];
      a1.serversOnNetwork = [SpecialServers.DarkWeb, "next-hop"];
      sideLeaf.serversOnNetwork = [SpecialServers.DarkWeb];
      nextHop.serversOnNetwork = ["anchor-1", "goal-node"];
      goal.serversOnNetwork = ["next-hop"];

      AddToAllServers(a1);
      AddToAllServers(sideLeaf);
      AddToAllServers(nextHop);
      AddToAllServers(goal);

      jest.useFakeTimers();
      try {
        // Establish REAL stasis links via ns.dnet.setStasisLink(true) so both hasStasisLink & backdoorInstalled are true
        const nsA1 = getNS(a1.hostname);
        const nsSide = getNS(sideLeaf.hostname);
        const linkA1Promise = nsA1.dnet.setStasisLink(true);
        await jest.advanceTimersByTimeAsync(60_000);
        expect((await linkA1Promise).success).toBe(true);

        const linkSidePromise = nsSide.dnet.setStasisLink(true);
        await jest.advanceTimersByTimeAsync(60_000);
        expect((await linkSidePromise).success).toBe(true);

        expect(a1.hasStasisLink).toBe(true);
        expect(a1.backdoorInstalled).toBe(true);
        expect(sideLeaf.hasStasisLink).toBe(true);
        expect(sideLeaf.backdoorInstalled).toBe(true);

        // Verify prebuilt node map avoids GetAllServers rescan
        const prebuilt = darknetNetworkUtils.buildDarknetTopologyNodeMap();
        const scanSpy = jest.spyOn(AllServersModule, "GetAllServers");
        const fromPrebuilt = darknetNetworkUtils.planDarknetRelaySwap({ targetHost: "goal-node" }, prebuilt);
        expect(scanSpy).not.toHaveBeenCalled();
        scanSpy.mockRestore();

        const nsHome = getNS(SpecialServers.Home);
        const saveBefore = JSON.stringify(getDarkNetSave());

        const plan: DarknetRelaySwapPlan = nsHome.dnet.planRelaySwap({ targetHost: "10.3.0.4" });
        expect(plan).toStrictEqual(fromPrebuilt);
        expect(plan).toStrictEqual({
          found: true,
          removeHostname: "side-leaf",
          addHostname: "next-hop",
          removeWasDisconnected: false,
          beforeBackboneSize: 2,
          afterBackboneSize: 2,
          backboneSizeDelta: 0,
          beforeCoveredCount: 3, // anchor-1, side-leaf, next-hop
          afterCoveredCount: 3, // anchor-1, next-hop, goal-node
          coveredCountDelta: 0,
          beforeMaxRelayDepth: 1,
          afterMaxRelayDepth: 2,
          addResultingRelayDepth: 2,
          targetHostname: "goal-node",
          beforeTargetRelayHops: 0,
          afterTargetRelayHops: 2,
          evaluatedSwapCount: 1, // only (side-leaf -> next-hop); removing anchor-1 collapses backbone to 1!
        });

        // Defensive copy & 0 save drift
        plan.removeHostname = "mutated";
        plan.addHostname = "mutated";
        const planAgain = nsHome.dnet.planRelaySwap({ targetHost: "goal-node" });
        expect(planAgain.removeHostname).toBe("side-leaf");
        expect(planAgain.addHostname).toBe("next-hop");
        expect(JSON.stringify(getDarkNetSave())).toBe(saveBefore);

        // Execute the planned swap via REAL ns.dnet.setStasisLink(false) then ns.dnet.setStasisLink(true)
        setDarknetFlag("darknetSignalRelay", true);
        const unlinkPromise = nsSide.dnet.setStasisLink(false);
        await jest.advanceTimersByTimeAsync(60_000);
        expect((await unlinkPromise).success).toBe(true);
        expect(sideLeaf.hasStasisLink).toBe(false);
        expect(sideLeaf.backdoorInstalled).toBe(false);

        const nsNext = getNS(nextHop.hostname);
        const relinkPromise = nsNext.dnet.setStasisLink(true);
        await jest.advanceTimersByTimeAsync(60_000);
        expect((await relinkPromise).success).toBe(true);
        expect(nextHop.hasStasisLink).toBe(true);
        expect(nextHop.backdoorInstalled).toBe(true);

        // Verify 1:1 parity between predicted plan metrics and live analyzeRelayBackbone + getRelayStatus!
        const backbone = nsHome.dnet.analyzeRelayBackbone();
        expect(backbone.backboneSize).toBe(planAgain.afterBackboneSize);
        expect(backbone.maxRelayDepth).toBe(planAgain.afterMaxRelayDepth);
        expect(backbone.nodes.find((n) => n.hostname === planAgain.addHostname)?.relayDepth).toBe(
          planAgain.addResultingRelayDepth,
        );
        expect(backbone.disconnectedAnchorHostnames).toStrictEqual([]);

        const liveStatus = nsHome.dnet.getRelayStatus("goal-node");
        expect(liveStatus.signalRelayHops).toBe(planAgain.afterTargetRelayHops);
      } finally {
        jest.useRealTimers();
      }
    });
  });
});
