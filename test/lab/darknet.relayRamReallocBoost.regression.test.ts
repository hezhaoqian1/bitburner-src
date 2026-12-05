import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { createTheme, ThemeProvider } from "@mui/material/styles";
import type {} from "../../src/Themes/ui/Theme";

import { CompletedProgramName } from "@enums";
import { Player } from "@player";
import { isDarknetFlagEnabled, resetDarknetFlags, setDarknetFlag } from "../../src/DarkNet/DarknetFeatureFlags";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { addCacheToServer } from "../../src/DarkNet/effects/cacheFiles";
import { getDarkscapeNavigator } from "../../src/DarkNet/effects/effects";
import { getLabyrinthServerNames } from "../../src/DarkNet/effects/labyrinth";
import { getRamBlockRemoved, getRamReallocationSpeed, handleRamBlockRemoved } from "../../src/DarkNet/effects/ramblock";
import {
  DarknetEvents,
  notifyDarknetStateChanged,
  prestigeDarknetState,
} from "../../src/DarkNet/models/DarknetStateStore";
import { ServerDetailsModal } from "../../src/DarkNet/ui/ServerDetailsModal";
import * as darknetNetworkUtils from "../../src/DarkNet/utils/darknetNetworkUtils";
import {
  computeDarknetRelayRamReallocBonusInGraph,
  formatDarknetRelayRamReallocDetail,
  type DarknetRelayRamReallocBonus,
  type DarknetTopologyNode,
} from "../../src/DarkNet/utils/darknetPathfinding";
import { getDarknetServerOrThrow } from "../../src/DarkNet/utils/darknetServerUtils";
import { DarknetDev } from "../../src/DevMenu/ui/DarknetDev";
import { GameCycleEvents } from "../../src/GameCycleEvents";
import type { NetscriptContext } from "../../src/Netscript/APIWrapper";
import { helpers } from "../../src/Netscript/NetscriptHelpers";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { NetscriptPorts } from "../../src/NetscriptPort";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { calculateExp } from "../../src/PersonObjects/formulas/skill";
import * as AllServersModule from "../../src/Server/AllServers";
import { connectServers, GetServer } from "../../src/Server/AllServers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Settings } from "../../src/Settings/Settings";
import type { PositiveInteger } from "../../src/types";
import { AutoExpandContext } from "../../src/ui/AutoExpand/AutoExpandContext";
import { roundToTwo } from "../../src/utils/helpers/roundToTwo";
import {
  fixDoImportIssue,
  getFirstDarknetServerAdjacentToDarkWeb,
  getWorkerScriptAndNS,
  initGameEnvironment,
  setupBasicTestingEnvironment,
} from "../jest/Utilities";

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
  return {
    hostname,
    ip: `10.4.0.${hostname.length}`,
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

function makeRamReallocBonus(overrides: Partial<DarknetRelayRamReallocBonus> = {}): DarknetRelayRamReallocBonus {
  const saturation = 1 - 1 / 1.35;
  return {
    active: true,
    relayHops: 1,
    speedMult: Math.max(0.8, 1 - 0.2 * saturation),
    liberationMult: Math.min(1.4, 1 + 0.4 * saturation),
    ...overrides,
  };
}

function createRamReallocContext(hostname: string, threads = 5): NetscriptContext {
  const { ws } = getWorkerScriptAndNS(hostname);
  ws.scriptRef.threads = threads as PositiveInteger;
  GetServer(hostname)?.runScript(ws.scriptRef);
  workerScripts.set(ws.pid, ws);
  return {
    function: "dnet.memoryReallocation",
    functionPath: "dnet.memoryReallocation",
    workerScript: ws,
  };
}

describe("Darknet PR-D11 — Relay-Assisted RAM Liberation (darknetRelayRamReallocBoost)", () => {
  const mountedContainers: HTMLDivElement[] = [];

  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    resetDarknetFlags();
    setupBasicTestingEnvironment();
    prestigeDarknetState(true);
    Player.sourceFiles.set(15, 1);
    getDarkscapeNavigator();
    Player.getHomeComputer().programs.push(CompletedProgramName.formulas);
    Player.mults.charisma = 1;
    Player.exp.charisma = calculateExp(500, 1);
    Player.updateSkillLevels();
    Player.mults.charisma_exp = 1;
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

  function unmountContainer(host: HTMLDivElement): void {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    const idx = mountedContainers.indexOf(host);
    if (idx !== -1) {
      mountedContainers.splice(idx, 1);
    }
  }

  describe("Pure 0-SCC math & formatter (darknetPathfinding.ts)", () => {
    test("computeDarknetRelayRamReallocBonusInGraph respects standalone flag gate, scales monotonically across depths 1/2/3, resolves IPs, clamps at 100 nodes, and invalidates on broken chain", () => {
      const graph = new Map<string, DarknetTopologyNode>([
        [
          SpecialServers.DarkWeb,
          makeNode(SpecialServers.DarkWeb, {
            ip: "10.0.0.1",
            depth: -1,
            isStationary: true,
            serversOnNetwork: ["r1"],
          }),
        ],
        [
          "r1",
          makeNode("r1", {
            ip: "10.0.0.11",
            depth: 1,
            hasStasisLink: true,
            serversOnNetwork: [SpecialServers.DarkWeb, "r2"],
          }),
        ],
        [
          "r2",
          makeNode("r2", {
            ip: "10.0.0.12",
            depth: 2,
            backdoorInstalled: true,
            serversOnNetwork: ["r1", "r3"],
          }),
        ],
        [
          "r3",
          makeNode("r3", {
            ip: "10.0.0.13",
            depth: 3,
            hasStasisLink: true,
            serversOnNetwork: ["r2", "leaf"],
          }),
        ],
        [
          "leaf",
          makeNode("leaf", {
            ip: "10.0.0.14",
            depth: 4,
            hasStasisLink: false,
            backdoorInstalled: false,
            serversOnNetwork: ["r3"],
          }),
        ],
        [
          "isolated",
          makeNode("isolated", {
            ip: "10.0.0.99",
            depth: 2,
            hasStasisLink: true,
            serversOnNetwork: [],
          }),
        ],
      ]);

      // Flag OFF -> inert even if all other 3 relay flags are ON
      setDarknetFlag("darknetSignalRelay", true);
      setDarknetFlag("darknetRelayCacheBoost", true);
      setDarknetFlag("darknetRelayPhishingBoost", true);
      expect(computeDarknetRelayRamReallocBonusInGraph(graph, "r1")).toStrictEqual({
        active: false,
        relayHops: 0,
        speedMult: 1,
        liberationMult: 1,
      });

      // Standalone ON (all other 3 relay flags OFF)
      resetDarknetFlags();
      setDarknetFlag("darknetRelayRamReallocBoost", true);
      expect(isDarknetFlagEnabled("darknetSignalRelay")).toStrictEqual(false);
      expect(isDarknetFlagEnabled("darknetRelayCacheBoost")).toStrictEqual(false);
      expect(isDarknetFlagEnabled("darknetRelayPhishingBoost")).toStrictEqual(false);

      const d1 = computeDarknetRelayRamReallocBonusInGraph(graph, "r1");
      const d2 = computeDarknetRelayRamReallocBonusInGraph(graph, "r2");
      const d3 = computeDarknetRelayRamReallocBonusInGraph(graph, "r3");
      const leaf = computeDarknetRelayRamReallocBonusInGraph(graph, "leaf");
      const leafByIp = computeDarknetRelayRamReallocBonusInGraph(graph, "10.0.0.14");

      expect(d1.active).toStrictEqual(true);
      expect(d1.relayHops).toStrictEqual(2); // r1 is depth 1, adjacent to r2 at depth 2 -> max neighbor/self depth = 2
      expect(d2.relayHops).toStrictEqual(3); // r2 is depth 2, adjacent to r3 at depth 3
      expect(d3.relayHops).toStrictEqual(3);
      expect(leaf).toStrictEqual(d3); // non-anchor leaf inherits adjacent anchor r3 depth 3
      expect(leafByIp).toStrictEqual(leaf);

      // Pure depth 1 vs depth 2 vs depth 3 monotonicity on isolated prefixes
      const prefix1 = new Map<string, DarknetTopologyNode>([
        [SpecialServers.DarkWeb, makeNode(SpecialServers.DarkWeb, { depth: -1, serversOnNetwork: ["a1"] })],
        ["a1", makeNode("a1", { depth: 1, hasStasisLink: true, serversOnNetwork: [SpecialServers.DarkWeb] })],
      ]);
      const p1 = computeDarknetRelayRamReallocBonusInGraph(prefix1, "a1");
      expect(p1.relayHops).toStrictEqual(1);
      expect(p1.speedMult).toBeCloseTo(1 - 0.2 * (1 - 1 / 1.35), 12);
      expect(p1.liberationMult).toBeCloseTo(1 + 0.4 * (1 - 1 / 1.35), 12);
      expect(d1.speedMult).toBeLessThan(p1.speedMult);
      expect(d2.speedMult).toBeLessThan(d1.speedMult);
      expect(d1.liberationMult).toBeGreaterThan(p1.liberationMult);
      expect(d2.liberationMult).toBeGreaterThan(d1.liberationMult);

      // Isolated anchor and unknown targets fail closed
      expect(computeDarknetRelayRamReallocBonusInGraph(graph, "isolated")).toStrictEqual({
        active: false,
        relayHops: 0,
        speedMult: 1,
        liberationMult: 1,
      });
      expect(computeDarknetRelayRamReallocBonusInGraph(graph, "nonexistent")).toStrictEqual({
        active: false,
        relayHops: 0,
        speedMult: 1,
        liberationMult: 1,
      });

      // Freezing middle node r2 breaks chain -> r3 and leaf immediately drop to inactive
      const brokenGraph = new Map(graph);
      brokenGraph.set("r2", makeNode("r2", { ip: "10.0.0.12", depth: 2, maxRam: 0, serversOnNetwork: ["r1", "r3"] }));
      expect(computeDarknetRelayRamReallocBonusInGraph(brokenGraph, "r1").relayHops).toStrictEqual(1);
      expect(computeDarknetRelayRamReallocBonusInGraph(brokenGraph, "r3")).toStrictEqual({
        active: false,
        relayHops: 0,
        speedMult: 1,
        liberationMult: 1,
      });
      expect(computeDarknetRelayRamReallocBonusInGraph(brokenGraph, "leaf")).toStrictEqual({
        active: false,
        relayHops: 0,
        speedMult: 1,
        liberationMult: 1,
      });

      // 100-node stress chain strictly clamped [0.80, 1.0) and (1.0, 1.40]
      const longChain = new Map<string, DarknetTopologyNode>();
      longChain.set(
        SpecialServers.DarkWeb,
        makeNode(SpecialServers.DarkWeb, { depth: -1, isStationary: true, serversOnNetwork: ["n1"] }),
      );
      for (let i = 1; i <= 100; i++) {
        const neighbors: string[] = [i === 1 ? SpecialServers.DarkWeb : `n${i - 1}`];
        if (i < 100) {
          neighbors.push(`n${i + 1}`);
        }
        longChain.set(
          `n${i}`,
          makeNode(`n${i}`, {
            ip: `10.9.0.${i}`,
            depth: i,
            hasStasisLink: true,
            serversOnNetwork: neighbors,
          }),
        );
      }
      const deep = computeDarknetRelayRamReallocBonusInGraph(longChain, "n100");
      expect(deep.active).toStrictEqual(true);
      expect(deep.relayHops).toStrictEqual(100);
      expect(Number.isFinite(deep.speedMult)).toStrictEqual(true);
      expect(Number.isFinite(deep.liberationMult)).toStrictEqual(true);
      expect(deep.speedMult).toBeGreaterThanOrEqual(0.8);
      expect(deep.speedMult).toBeLessThan(0.81);
      expect(deep.liberationMult).toBeLessThanOrEqual(1.4);
      expect(deep.liberationMult).toBeGreaterThan(1.38);
    });

    test("formatDarknetRelayRamReallocDetail validates all boundary/NaN/fractional inputs and clamps displayed percentages at -20.0% / +40.0%", () => {
      // Valid depth 1 formatting
      expect(formatDarknetRelayRamReallocDetail(makeRamReallocBonus())).toStrictEqual(
        "Relay RAM Liberation: depth 1 (-5.2% time, +10.4% RAM)",
      );

      // Invalid / fail-closed cases
      expect(formatDarknetRelayRamReallocDetail(makeRamReallocBonus({ active: false }))).toBeNull();
      expect(formatDarknetRelayRamReallocDetail(makeRamReallocBonus({ relayHops: 0 }))).toBeNull();
      expect(formatDarknetRelayRamReallocDetail(makeRamReallocBonus({ relayHops: -2 }))).toBeNull();
      expect(formatDarknetRelayRamReallocDetail(makeRamReallocBonus({ relayHops: 1.5 }))).toBeNull();
      expect(formatDarknetRelayRamReallocDetail(makeRamReallocBonus({ relayHops: Number.NaN }))).toBeNull();
      expect(
        formatDarknetRelayRamReallocDetail(makeRamReallocBonus({ relayHops: Number.POSITIVE_INFINITY })),
      ).toBeNull();
      expect(formatDarknetRelayRamReallocDetail(makeRamReallocBonus({ speedMult: 1 }))).toBeNull();
      expect(formatDarknetRelayRamReallocDetail(makeRamReallocBonus({ speedMult: 1.2 }))).toBeNull();
      expect(formatDarknetRelayRamReallocDetail(makeRamReallocBonus({ speedMult: 0 }))).toBeNull();
      expect(formatDarknetRelayRamReallocDetail(makeRamReallocBonus({ speedMult: -0.5 }))).toBeNull();
      expect(formatDarknetRelayRamReallocDetail(makeRamReallocBonus({ speedMult: Number.NaN }))).toBeNull();
      expect(formatDarknetRelayRamReallocDetail(makeRamReallocBonus({ liberationMult: 1 }))).toBeNull();
      expect(formatDarknetRelayRamReallocDetail(makeRamReallocBonus({ liberationMult: 0.9 }))).toBeNull();
      expect(formatDarknetRelayRamReallocDetail(makeRamReallocBonus({ liberationMult: Number.NaN }))).toBeNull();
      expect(
        formatDarknetRelayRamReallocDetail(makeRamReallocBonus({ liberationMult: Number.POSITIVE_INFINITY })),
      ).toBeNull();

      // Clamping beyond formula bounds (-20.0% / +40.0%)
      expect(
        formatDarknetRelayRamReallocDetail(makeRamReallocBonus({ relayHops: 5, speedMult: 0.5, liberationMult: 2.5 })),
      ).toStrictEqual("Relay RAM Liberation: depth 5 (-20.0% time, +40.0% RAM)");
    });
  });

  describe("Gameplay hooks (ramblock.ts & ns.dnet.memoryReallocation)", () => {
    test("flag OFF produces bit-for-bit identical speed & RAM liberation outcomes with 0 calls to computeDarknetRelayRamReallocBonus and leaves getRamBlockRemoved unchanged", () => {
      const r1Host = getFirstDarknetServerAdjacentToDarkWeb();
      const r1 = getDarknetServerOrThrow(r1Host);
      r1.hasAdminRights = true;
      r1.hasStasisLink = true;
      r1.maxRam = 32;
      r1.difficulty = 1;
      r1.blockedRam = 10;
      r1.updateRamUsed(10);

      const bonusSpy = jest.spyOn(darknetNetworkUtils, "computeDarknetRelayRamReallocBonus");
      const ctx = createRamReallocContext(r1.hostname, 5);

      // Speed matches exact vanilla formula (charisma=500 -> 8000 * 500/1000 = 4000)
      expect(getRamReallocationSpeed(r1)).toStrictEqual(4000);
      expect(getRamReallocationSpeed()).toStrictEqual(4000);

      const expectedRemoved = getRamBlockRemoved(r1, 5);
      expect(expectedRemoved).toBeGreaterThan(0);
      const ramUsedBefore = r1.ramUsed;
      const chaExpBefore = Player.exp.charisma;

      const res = handleRamBlockRemoved(ctx, r1);
      expect(res.success).toStrictEqual(true);
      expect(res.message).toContain("Liberated ");
      expect(res.message).not.toContain("Relay RAM");
      expect(r1.blockedRam).toStrictEqual(roundToTwo(10 - expectedRemoved));
      expect(r1.ramUsed).toBeCloseTo(ramUsedBefore - expectedRemoved, 6);
      expect(Player.exp.charisma).toBeGreaterThan(chaExpBefore);
      expect(bonusSpy).not.toHaveBeenCalled();
    });

    test("flag ON speeds up reallocation (respecting 200ms floor & omitted server guard), liberates boosted RAM (preserving XP, clamping remainingRamBlock, firing clear rewards, suppressing false cap suffix), reverts on chain break, and wires ns.dnet.memoryReallocation", async () => {
      const r1Host = getFirstDarknetServerAdjacentToDarkWeb();
      const r1 = getDarknetServerOrThrow(r1Host);
      const movable = darknetNetworkUtils.getAllMovableDarknetServers().filter((s) => s.hostname !== r1.hostname);
      expect(movable.length).toBeGreaterThanOrEqual(2);
      const r2 = movable[0];
      const leaf = movable[1];

      r1.hasAdminRights = true;
      r1.hasStasisLink = true;
      r1.maxRam = 32;
      r2.hasAdminRights = true;
      r2.backdoorInstalled = true;
      r2.maxRam = 32;
      leaf.hasAdminRights = true;
      leaf.hasStasisLink = false;
      leaf.backdoorInstalled = false;
      leaf.maxRam = 64;
      leaf.difficulty = 1;
      leaf.blockedRam = 20;
      leaf.updateRamUsed(20);
      // Isolate both r2 and leaf from any random pre-existing edges (e.g. darkweb <-> r2 or r1 <-> leaf)
      // so darkweb -> r1 -> r2 -> leaf is deterministically a 2-hop chain and freezing r2 cleanly breaks it
      for (const node of [r2, leaf]) {
        for (const existing of [...node.serversOnNetwork]) {
          const other = GetServer(existing);
          if (other) {
            other.serversOnNetwork = other.serversOnNetwork.filter((h) => h !== node.hostname && h !== node.ip);
          }
        }
        node.serversOnNetwork = [];
      }
      connectServers(r1, r2);
      connectServers(r2, leaf);

      const ctx = createRamReallocContext(leaf.hostname, 5);
      const baseSpeed = getRamReallocationSpeed(leaf);
      expect(baseSpeed).toStrictEqual(4000);
      const baseRemoved = getRamBlockRemoved(leaf, 5);
      expect(baseRemoved).toBeGreaterThan(0.5);

      // Capture vanilla XP gain
      const chaExpBeforeVanilla = Player.exp.charisma;
      const vanillaRes = handleRamBlockRemoved(ctx, leaf);
      expect(vanillaRes.success).toStrictEqual(true);
      expect(vanillaRes.message).not.toContain("Relay RAM");
      const vanillaChaExpDelta = Player.exp.charisma - chaExpBeforeVanilla;
      expect(vanillaChaExpDelta).toBeGreaterThan(0);

      // Enable PR-D11 standalone
      setDarknetFlag("darknetRelayRamReallocBoost", true);
      const bonus = darknetNetworkUtils.computeDarknetRelayRamReallocBonus(leaf.hostname);
      expect(bonus.active).toStrictEqual(true);
      expect(bonus.relayHops).toBeGreaterThanOrEqual(2);
      expect(bonus.speedMult).toBeLessThan(1);
      expect(bonus.liberationMult).toBeGreaterThan(1);

      // Pure formula helper getRamBlockRemoved stays 100% deterministic / unaffected by flag
      expect(getRamBlockRemoved(leaf, 5)).toStrictEqual(baseRemoved);

      // 1. Speed reduced by exact speedMult, strictly floored at >= 200ms, and omitted server makes 0 bonus calls
      expect(getRamReallocationSpeed(leaf)).toBeCloseTo(baseSpeed * bonus.speedMult, 6);
      const omitSpy = jest.spyOn(darknetNetworkUtils, "computeDarknetRelayRamReallocBonus");
      expect(getRamReallocationSpeed()).toStrictEqual(baseSpeed);
      expect(omitSpy).not.toHaveBeenCalled();
      omitSpy.mockRestore();

      const savedCha = Player.skills.charisma;
      Player.skills.charisma = 1e6;
      expect(getRamReallocationSpeed(leaf)).toStrictEqual(200);
      Player.skills.charisma = savedCha;

      // 2. Boosted RAM liberation & unchanged XP
      const blockedBeforeBoost = leaf.blockedRam;
      const ramUsedBeforeBoost = leaf.ramUsed;
      const chaExpBeforeBoost = Player.exp.charisma;
      const expectedBoosted = roundToTwo(baseRemoved * bonus.liberationMult);
      expect(expectedBoosted).toBeGreaterThan(baseRemoved);

      const boostedRes = handleRamBlockRemoved(ctx, leaf);
      expect(boostedRes.success).toStrictEqual(true);
      expect(boostedRes.message).toContain("Relay RAM)");
      expect(leaf.blockedRam).toStrictEqual(roundToTwo(blockedBeforeBoost - expectedBoosted));
      expect(leaf.ramUsed).toBeCloseTo(ramUsedBeforeBoost - expectedBoosted, 6);
      expect(Player.exp.charisma - chaExpBeforeBoost).toBeCloseTo(vanillaChaExpDelta, 6);

      // 3. Partial-cap clear (remaining strictly between base and boosted): clamps cleanly to remaining, clears to 0, fires rewards, emits suffix
      const partialRemaining = roundToTwo((baseRemoved + expectedBoosted) / 2);
      expect(partialRemaining).toBeGreaterThan(baseRemoved);
      expect(partialRemaining).toBeLessThan(expectedBoosted);
      leaf.caches = [];
      leaf.blockedRam = partialRemaining;
      leaf.updateRamUsed(partialRemaining + 2);
      const partialRes = handleRamBlockRemoved(ctx, leaf);
      expect(partialRes.success).toStrictEqual(true);
      expect(leaf.blockedRam).toStrictEqual(0);
      expect(leaf.ramUsed).toBeCloseTo(2, 6);
      expect(leaf.caches.length).toStrictEqual(1); // handleRamBlockClearedRewards fired
      expect(partialRes.message).toContain("Relay RAM)");

      // 4. Cap-hit guard (remaining <= baseRamBlockRemoved): clamps to remaining (never negative!), fires clear rewards, NEVER emits false Relay RAM suffix
      const tinyRemaining = 0.5;
      expect(tinyRemaining).toBeLessThan(baseRemoved);
      leaf.caches = [];
      leaf.blockedRam = tinyRemaining;
      leaf.updateRamUsed(tinyRemaining + 2);
      const capRes = handleRamBlockRemoved(ctx, leaf);
      expect(capRes.success).toStrictEqual(true);
      expect(leaf.blockedRam).toStrictEqual(0);
      expect(leaf.ramUsed).toBeCloseTo(2, 6);
      expect(leaf.caches.length).toStrictEqual(1); // handleRamBlockClearedRewards still fires
      expect(capRes.message).not.toContain("Relay RAM");

      // 5. Zero-thread guard: 0 RAM removed and NO false Relay RAM suffix
      leaf.blockedRam = 10;
      leaf.updateRamUsed(12);
      const zeroThreadCtx = createRamReallocContext(leaf.hostname, 0);
      const zeroThreadRes = handleRamBlockRemoved(zeroThreadCtx, leaf);
      expect(zeroThreadRes.success).toStrictEqual(true);
      expect(leaf.blockedRam).toStrictEqual(10);
      expect(zeroThreadRes.message).not.toContain("Relay RAM");

      // 6. End-to-end ns.dnet.memoryReallocation passes exact boosted waitTime to helpers.netscriptDelay and liberates boosted RAM
      leaf.blockedRam = 10;
      leaf.updateRamUsed(12);
      const { ws, ns } = getWorkerScriptAndNS(leaf.hostname);
      ws.scriptRef.threads = 5 as PositiveInteger;
      leaf.runScript(ws.scriptRef);
      workerScripts.set(ws.pid, ws);
      const delaySpy = jest.spyOn(helpers, "netscriptDelay").mockResolvedValue(undefined);
      try {
        const e2eRes = await ns.dnet.memoryReallocation();
        expect(delaySpy).toHaveBeenCalledWith(expect.anything(), getRamReallocationSpeed(leaf));
        expect(e2eRes.success).toStrictEqual(true);
        expect(e2eRes.message).toContain("Relay RAM)");
        expect(leaf.blockedRam).toStrictEqual(roundToTwo(10 - expectedBoosted));
      } finally {
        delaySpy.mockRestore();
      }

      // 7. Freezing middle anchor r2 immediately reverts speed and RAM liberation back to 1.0x vanilla
      r2.maxRam = 0;
      expect(getRamReallocationSpeed(leaf)).toStrictEqual(baseSpeed);
      const blockedBeforeRevert = leaf.blockedRam;
      const revertRes = handleRamBlockRemoved(ctx, leaf);
      expect(revertRes.success).toStrictEqual(true);
      expect(revertRes.message).not.toContain("Relay RAM");
      expect(leaf.blockedRam).toStrictEqual(roundToTwo(blockedBeforeRevert - baseRemoved));
    });
  });

  describe("Minimal visible UI (ServerDetailsModal) & DevMenu switch (DarknetDev)", () => {
    test("ServerDetailsModal hides Relay RAM Liberation when OFF, when blockedRam === 0, or when isolated; renders when ON + blockedRam > 0 + active chain; stays at 1 call across 10 idle 5Hz ticks; reacts live; and shares 1 GetAllServers scan across all 4 relay flags", () => {
      const r1Host = getFirstDarknetServerAdjacentToDarkWeb();
      const r1 = getDarknetServerOrThrow(r1Host);
      r1.hasAdminRights = true;
      r1.hasStasisLink = true;
      r1.maxRam = 32;
      r1.caches = [];
      addCacheToServer(r1, false);
      r1.blockedRam = 4;
      r1.updateRamUsed(4);

      const isolated = darknetNetworkUtils.getAllMovableDarknetServers().find((s) => s.hostname !== r1.hostname);
      expect(isolated).toBeDefined();
      if (!isolated) {
        throw new Error("Expected isolated server");
      }
      isolated.hasAdminRights = true;
      isolated.hasStasisLink = false;
      isolated.backdoorInstalled = false;
      for (const existing of [...isolated.serversOnNetwork]) {
        const other = GetServer(existing);
        if (other) {
          other.serversOnNetwork = other.serversOnNetwork.filter((h) => h !== isolated.hostname && h !== isolated.ip);
        }
      }
      isolated.serversOnNetwork = [];
      isolated.blockedRam = 4;
      isolated.updateRamUsed(4);

      const ramBonusSpy = jest.spyOn(darknetNetworkUtils, "computeDarknetRelayRamReallocBonus");

      // 1. Flag OFF + blockedRam > 0 -> 0 calls, 0 lines
      const hostOff = renderInTheme(
        React.createElement(ServerDetailsModal, { open: true, onClose: jest.fn(), server: r1, classes: {} }),
      );
      expect(document.body.textContent).not.toContain("Relay RAM Liberation:");
      expect(ramBonusSpy).not.toHaveBeenCalled();

      // 2. Live OFF -> ON toggle on mounted server with blockedRam > 0 -> renders line & stays at 1 call across 10 idle 5Hz ticks
      act(() => {
        setDarknetFlag("darknetRelayRamReallocBoost", true);
        notifyDarknetStateChanged();
      });
      expect(ramBonusSpy).toHaveBeenCalledTimes(1);
      expect(ramBonusSpy).toHaveBeenCalledWith(r1.hostname);
      expect(document.body.textContent).toContain("Relay RAM Liberation: depth 1 (-5.2% time, +10.4% RAM)");

      for (let i = 0; i < 10; i++) {
        act(() => {
          GameCycleEvents.emit();
        });
      }
      expect(ramBonusSpy).toHaveBeenCalledTimes(1);

      // DarknetEvents.emit() invalidates cache cleanly
      act(() => {
        DarknetEvents.emit();
      });
      expect(ramBonusSpy).toHaveBeenCalledTimes(2);

      // Live ON -> OFF transition hides line without extra bonus calls
      act(() => {
        setDarknetFlag("darknetRelayRamReallocBoost", false);
        notifyDarknetStateChanged();
      });
      expect(document.body.textContent).not.toContain("Relay RAM Liberation:");
      expect(ramBonusSpy).toHaveBeenCalledTimes(2);
      unmountContainer(hostOff);

      // 3. Flag ON + blockedRam === 0 -> 0 calls, 0 lines
      setDarknetFlag("darknetRelayRamReallocBoost", true);
      r1.blockedRam = 0;
      r1.updateRamUsed(0);
      ramBonusSpy.mockClear();
      const hostNoBlock = renderInTheme(
        React.createElement(ServerDetailsModal, { open: true, onClose: jest.fn(), server: r1, classes: {} }),
      );
      expect(document.body.textContent).not.toContain("Relay RAM Liberation:");
      expect(ramBonusSpy).not.toHaveBeenCalled();
      unmountContainer(hostNoBlock);

      // 4. Isolated server with blockedRam > 0 shows no line even with flag ON
      const hostIso = renderInTheme(
        React.createElement(ServerDetailsModal, { open: true, onClose: jest.fn(), server: isolated, classes: {} }),
      );
      expect(document.body.textContent).not.toContain("Relay RAM Liberation:");
      unmountContainer(hostIso);

      // 5. All 4 relay flags ON together on r1 (with cache & blockedRam > 0) -> strictly ONE GetAllServers scan on mount!
      r1.blockedRam = 4;
      r1.updateRamUsed(4);
      setDarknetFlag("darknetSignalRelay", true);
      setDarknetFlag("darknetRelayCacheBoost", true);
      setDarknetFlag("darknetRelayPhishingBoost", true);
      setDarknetFlag("darknetRelayRamReallocBoost", true);
      const getAllServersSpy = jest.spyOn(AllServersModule, "GetAllServers");
      renderInTheme(
        React.createElement(ServerDetailsModal, { open: true, onClose: jest.fn(), server: r1, classes: {} }),
      );
      expect(getAllServersSpy).toHaveBeenCalledTimes(1);
      expect(document.body.textContent).toContain("Signal Relay: depth 1 (-6.5% auth time)");
      expect(document.body.textContent).toContain("Relay Cache Resonance: depth 1 (+13.0% cache payout)");
      expect(document.body.textContent).toContain("Relay Phishing Synergy: depth 1 (-5.2% time, +9.1% yield)");
      expect(document.body.textContent).toContain("Relay RAM Liberation: depth 1 (-5.2% time, +10.4% RAM)");
    });

    test("DarknetDev renders 6th Experimental: Relay RAM Liberation switch OFF by default and toggles flag with DarknetEvents notification", () => {
      const autoExpandValue = {
        data: { DEVMENU_DarknetDev: true },
        set: jest.fn(),
      };
      const devHost = renderInTheme(
        React.createElement(AutoExpandContext.Provider, { value: autoExpandValue }, React.createElement(DarknetDev)),
      );
      expect(devHost.textContent).toContain("Experimental: Relay RAM Liberation");

      const checkboxes = Array.from(devHost.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'));
      expect(checkboxes.length).toStrictEqual(14);
      const ramReallocCheckbox = checkboxes[5];
      expect(ramReallocCheckbox.checked).toStrictEqual(false);
      expect(isDarknetFlagEnabled("darknetRelayRamReallocBoost")).toStrictEqual(false);

      const listener = jest.fn();
      const unsub = DarknetEvents.subscribe(listener);
      try {
        act(() => {
          ramReallocCheckbox.click();
        });
        expect(isDarknetFlagEnabled("darknetRelayRamReallocBoost")).toStrictEqual(true);
        expect(ramReallocCheckbox.checked).toStrictEqual(true);
        expect(listener).toHaveBeenCalledTimes(1);

        act(() => {
          ramReallocCheckbox.click();
        });
        expect(isDarknetFlagEnabled("darknetRelayRamReallocBoost")).toStrictEqual(false);
        expect(ramReallocCheckbox.checked).toStrictEqual(false);
        expect(listener).toHaveBeenCalledTimes(2);
      } finally {
        unsub();
      }
    });
  });
});
