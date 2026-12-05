import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { createTheme, ThemeProvider } from "@mui/material/styles";
import type {} from "../../src/Themes/ui/Theme";

import { AugmentationName, CompletedProgramName, StockSymbol } from "@enums";
import { Player } from "@player";
import { isDarknetFlagEnabled, resetDarknetFlags, setDarknetFlag } from "../../src/DarkNet/DarknetFeatureFlags";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import {
  addCacheToServer,
  getCCTReward,
  getDataFileReward,
  getMoneyReward,
  getProgramAndStockMarketRelatedRewards,
  getRewardFromCache,
  getStockReward,
} from "../../src/DarkNet/effects/cacheFiles";
import { getDarkscapeNavigator } from "../../src/DarkNet/effects/effects";
import { getLabyrinthDetails, getLabyrinthServerNames, LAB_CACHE_NAME } from "../../src/DarkNet/effects/labyrinth";
import {
  DarknetEvents,
  notifyDarknetStateChanged,
  prestigeDarknetState,
} from "../../src/DarkNet/models/DarknetStateStore";
import { ServerDetailsModal } from "../../src/DarkNet/ui/ServerDetailsModal";
import * as darknetNetworkUtils from "../../src/DarkNet/utils/darknetNetworkUtils";
import {
  computeDarknetRelayCacheBonusInGraph,
  formatDarknetRelayCacheDetail,
  type DarknetRelayCacheBonus,
  type DarknetTopologyNode,
} from "../../src/DarkNet/utils/darknetPathfinding";
import { getDarknetServerOrThrow } from "../../src/DarkNet/utils/darknetServerUtils";
import { DarknetDev } from "../../src/DevMenu/ui/DarknetDev";
import { GameCycleEvents } from "../../src/GameCycleEvents";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { NetscriptPorts } from "../../src/NetscriptPort";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { connectServers, GetServer } from "../../src/Server/AllServers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Settings } from "../../src/Settings/Settings";
import { initStockMarket, StockMarket } from "../../src/StockMarket/StockMarket";
import { AutoExpandContext } from "../../src/ui/AutoExpand/AutoExpandContext";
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
    ip: `10.1.0.${hostname.length}`,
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

function makeCacheBonus(overrides: Partial<DarknetRelayCacheBonus> = {}): DarknetRelayCacheBonus {
  return {
    active: true,
    relayHops: 1,
    rewardMult: 1 + 0.5 * (1 - 1 / 1.35),
    ...overrides,
  };
}

describe("Darknet PR-D9 — Relay-Powered Cache Resonance (darknetRelayCacheBoost)", () => {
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
    Player.mults.charisma = 1e10;
    Player.gainCharismaExp(1e100);
    initStockMarket();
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
    const idx = mountedContainers.indexOf(host);
    if (idx !== -1) {
      mountedContainers.splice(idx, 1);
    }
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
  }

  describe("Pure 0-SCC math & formatter (darknetPathfinding.ts)", () => {
    test("computeDarknetRelayCacheBonusInGraph respects flag gate, scales monotonically with depth 1/2/3, clamps <= 1.5 at 100 nodes, and breaks cleanly when middle link fails", () => {
      const graph = new Map<string, DarknetTopologyNode>([
        [
          SpecialServers.DarkWeb,
          makeNode(SpecialServers.DarkWeb, { ip: "10.0.0.1", depth: -1, isStationary: true, serversOnNetwork: ["r1"] }),
        ],
        [
          "r1",
          makeNode("r1", { ip: "10.0.0.2", hasStasisLink: true, serversOnNetwork: [SpecialServers.DarkWeb, "r2"] }),
        ],
        ["r2", makeNode("r2", { ip: "10.0.0.3", backdoorInstalled: true, serversOnNetwork: ["r1", "r3"] })],
        ["r3", makeNode("r3", { ip: "10.0.0.4", hasStasisLink: true, serversOnNetwork: ["r2", "leaf"] })],
        ["leaf", makeNode("leaf", { ip: "10.0.0.5", serversOnNetwork: ["r3"] })],
        ["isolated", makeNode("isolated", { ip: "10.0.0.6", serversOnNetwork: [] })],
      ]);

      // Flag OFF -> inert { active: false, relayHops: 0, rewardMult: 1 }
      expect(computeDarknetRelayCacheBonusInGraph(graph, "r3")).toStrictEqual({
        active: false,
        relayHops: 0,
        rewardMult: 1,
      });

      // Flag ON -> standalone (even with darknetSignalRelay OFF!)
      setDarknetFlag("darknetRelayCacheBoost", true);
      expect(isDarknetFlagEnabled("darknetSignalRelay")).toStrictEqual(false);

      // Progressive chain growth (test depths 1, 2, 3 independently because adjacent anchors inherit max neighbor depth)
      const g1 = new Map<string, DarknetTopologyNode>([
        [
          SpecialServers.DarkWeb,
          makeNode(SpecialServers.DarkWeb, { ip: "10.0.0.1", depth: -1, isStationary: true, serversOnNetwork: ["r1"] }),
        ],
        ["r1", makeNode("r1", { ip: "10.0.0.2", hasStasisLink: true, serversOnNetwork: [SpecialServers.DarkWeb] })],
      ]);
      const d1 = computeDarknetRelayCacheBonusInGraph(g1, "r1");
      expect(d1.active).toStrictEqual(true);
      expect(d1.relayHops).toStrictEqual(1);
      expect(d1.rewardMult).toBeCloseTo(1 + 0.5 * (1 - 1 / 1.35), 10);

      const g2 = new Map<string, DarknetTopologyNode>([
        [
          SpecialServers.DarkWeb,
          makeNode(SpecialServers.DarkWeb, { ip: "10.0.0.1", depth: -1, isStationary: true, serversOnNetwork: ["r1"] }),
        ],
        [
          "r1",
          makeNode("r1", { ip: "10.0.0.2", hasStasisLink: true, serversOnNetwork: [SpecialServers.DarkWeb, "r2"] }),
        ],
        ["r2", makeNode("r2", { ip: "10.0.0.3", backdoorInstalled: true, serversOnNetwork: ["r1"] })],
      ]);
      const d2 = computeDarknetRelayCacheBonusInGraph(g2, "r2");
      expect(d2.relayHops).toStrictEqual(2);
      expect(d2.rewardMult).toBeGreaterThan(d1.rewardMult);

      const d3 = computeDarknetRelayCacheBonusInGraph(graph, "r3");
      const dLeaf = computeDarknetRelayCacheBonusInGraph(graph, "leaf");
      expect(d3.relayHops).toStrictEqual(3);
      expect(d3.rewardMult).toBeGreaterThan(d2.rewardMult);
      expect(d3.rewardMult).toBeLessThanOrEqual(1.5);
      // Leaf adjacent to depth-3 anchor inherits relayHops = 3
      expect(dLeaf).toStrictEqual(d3);

      // Isolated server gets no boost
      expect(computeDarknetRelayCacheBonusInGraph(graph, "isolated")).toStrictEqual({
        active: false,
        relayHops: 0,
        rewardMult: 1,
      });

      // Breaking middle link (freezing r2) immediately invalidates downstream r3 & leaf
      const brokenGraph = new Map(graph);
      brokenGraph.set(
        "r2",
        makeNode("r2", { ip: "10.0.0.3", maxRam: 0, backdoorInstalled: true, serversOnNetwork: ["r1", "r3"] }),
      );
      expect(computeDarknetRelayCacheBonusInGraph(brokenGraph, "r3")).toStrictEqual({
        active: false,
        relayHops: 0,
        rewardMult: 1,
      });
      expect(computeDarknetRelayCacheBonusInGraph(brokenGraph, "leaf")).toStrictEqual({
        active: false,
        relayHops: 0,
        rewardMult: 1,
      });
      // r1 still connected to darkweb at depth 1
      expect(computeDarknetRelayCacheBonusInGraph(brokenGraph, "r1").relayHops).toStrictEqual(1);

      // 100-node stress chain stays finite and strictly clamped <= 1.5
      const chain100 = new Map<string, DarknetTopologyNode>();
      chain100.set(
        SpecialServers.DarkWeb,
        makeNode(SpecialServers.DarkWeb, { ip: "10.2.0.0", depth: -1, isStationary: true, serversOnNetwork: ["n1"] }),
      );
      for (let i = 1; i <= 100; i++) {
        const neighbors = [i === 1 ? SpecialServers.DarkWeb : `n${i - 1}`];
        if (i < 100) neighbors.push(`n${i + 1}`);
        chain100.set(
          `n${i}`,
          makeNode(`n${i}`, { ip: `10.2.0.${i}`, hasStasisLink: true, serversOnNetwork: neighbors }),
        );
      }
      const b100 = computeDarknetRelayCacheBonusInGraph(chain100, "n100");
      expect(b100.active).toStrictEqual(true);
      expect(b100.relayHops).toStrictEqual(100);
      expect(Number.isFinite(b100.rewardMult)).toStrictEqual(true);
      expect(b100.rewardMult).toBeGreaterThan(1.45);
      expect(b100.rewardMult).toBeLessThanOrEqual(1.5);
    });

    test("formatDarknetRelayCacheDetail handles inactive, invalid/zero/fractional hops, NaN/out-of-range mults, and valid resonance formatting", () => {
      expect(formatDarknetRelayCacheDetail(makeCacheBonus({ active: false }))).toBeNull();
      expect(formatDarknetRelayCacheDetail(makeCacheBonus({ relayHops: 0 }))).toBeNull();
      expect(formatDarknetRelayCacheDetail(makeCacheBonus({ relayHops: 0.5 }))).toBeNull();
      expect(formatDarknetRelayCacheDetail(makeCacheBonus({ relayHops: -1 }))).toBeNull();
      expect(formatDarknetRelayCacheDetail(makeCacheBonus({ relayHops: Number.NaN }))).toBeNull();
      expect(formatDarknetRelayCacheDetail(makeCacheBonus({ relayHops: Number.POSITIVE_INFINITY }))).toBeNull();
      expect(formatDarknetRelayCacheDetail(makeCacheBonus({ rewardMult: 1 }))).toBeNull();
      expect(formatDarknetRelayCacheDetail(makeCacheBonus({ rewardMult: 0.9 }))).toBeNull();
      expect(formatDarknetRelayCacheDetail(makeCacheBonus({ rewardMult: Number.NaN }))).toBeNull();
      expect(formatDarknetRelayCacheDetail(makeCacheBonus({ rewardMult: Number.POSITIVE_INFINITY }))).toBeNull();

      expect(formatDarknetRelayCacheDetail(makeCacheBonus())).toStrictEqual(
        "Relay Cache Resonance: depth 1 (+13.0% cache payout)",
      );
      expect(formatDarknetRelayCacheDetail(makeCacheBonus({ relayHops: 3, rewardMult: 1.25 }))).toStrictEqual(
        "Relay Cache Resonance: depth 3 (+25.0% cache payout)",
      );
      // Clamps boost percentage safely at +50.0%
      expect(formatDarknetRelayCacheDetail(makeCacheBonus({ relayHops: 5, rewardMult: 2.5 }))).toStrictEqual(
        "Relay Cache Resonance: depth 5 (+50.0% cache payout)",
      );
    });
  });

  describe("Gameplay hooks (cacheFiles.ts & ns.dnet.openCache)", () => {
    test("flag OFF produces bit-for-bit identical money & stock payouts and makes 0 calls to computeDarknetRelayCacheBonus", () => {
      const r1Host = getFirstDarknetServerAdjacentToDarkWeb();
      const r1 = getDarknetServerOrThrow(r1Host);
      r1.hasAdminRights = true;
      r1.hasStasisLink = true;
      r1.difficulty = 3;

      const cacheBonusSpy = jest.spyOn(darknetNetworkUtils, "computeDarknetRelayCacheBonus");

      const moneyWithoutServer = getMoneyReward(3);
      const moneyWithServer = getMoneyReward(3, r1);
      expect(moneyWithServer.money).toStrictEqual(moneyWithoutServer.money);
      expect(moneyWithServer.message).toStrictEqual(moneyWithoutServer.message);
      expect(moneyWithServer.message).not.toContain("Relay Resonance");

      const randSpy = jest.spyOn(Math, "random").mockReturnValue(0.25);
      try {
        const stockWithoutServer = getStockReward(3);
        const stockWithServer = getStockReward(3, r1);
        expect(stockWithServer.stockShares).toStrictEqual(stockWithoutServer.stockShares);
        expect(stockWithServer.message).toStrictEqual(stockWithoutServer.message);
        expect(stockWithServer.message).not.toContain("Relay Resonance");
      } finally {
        randSpy.mockRestore();
      }

      expect(cacheBonusSpy).not.toHaveBeenCalled();
    });

    test("flag ON boosts money, stock shares (strictly clamped by maxNewShares), fallback money, and ns.dnet.openCache, reverts on chain break, and leaves lab augs / programs / data files unaffected", () => {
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
      leaf.maxRam = 32;
      leaf.difficulty = 4;
      // Isolate both r2 and leaf from any random pre-existing edges (e.g. darkweb <-> r2 or r1 <-> leaf)
      // so darkweb -> r1 -> r2 -> leaf is deterministically a 2-hop chain and freezing r2 cleanly severs it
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

      // Baseline money with flag OFF
      const baseMoneyResult = getMoneyReward(4, leaf);
      const baseMoney = baseMoneyResult.money ?? 0;
      expect(baseMoney).toBeGreaterThan(0);

      // Enable darknetRelayCacheBoost
      setDarknetFlag("darknetRelayCacheBoost", true);
      const expectedBonus = darknetNetworkUtils.computeDarknetRelayCacheBonus(leaf.hostname);
      expect(expectedBonus.active).toStrictEqual(true);
      expect(expectedBonus.relayHops).toBeGreaterThanOrEqual(2);
      expect(expectedBonus.rewardMult).toBeGreaterThan(1.2);

      // 1. Boosted money reward & message
      const boostedMoneyResult = getMoneyReward(4, leaf);
      expect(boostedMoneyResult.money).toBeCloseTo(baseMoney * expectedBonus.rewardMult, 6);
      expect(boostedMoneyResult.message).toContain("Relay Resonance)");

      // 2. Boosted stock reward strictly clamped by maxNewShares
      const firstSym = Object.keys(StockSymbol)[0];
      const firstStock = StockMarket[firstSym];
      firstStock.playerShares = 0;
      firstStock.playerShortShares = 0;
      const randSpy = jest.spyOn(Math, "random").mockReturnValue(0);
      try {
        const expectedBoostedShares = Math.floor((1 + 4 * 5) * expectedBonus.rewardMult);
        const stockRes = getStockReward(4, leaf);
        expect(stockRes.stockShares).toStrictEqual(expectedBoostedShares);
        expect(stockRes.message).toContain("Relay Resonance)");

        // Near cap: maxNewShares = 5 -> MUST clamp strictly to 5 (never exceed maxShares!) and omit false Resonance suffix
        firstStock.playerShares = firstStock.maxShares - 5;
        const clampedRes = getStockReward(4, leaf);
        expect(clampedRes.stockShares).toStrictEqual(5);
        expect(firstStock.playerShares).toStrictEqual(firstStock.maxShares);
        expect(clampedRes.message).not.toContain("Relay Resonance");

        // At cap: maxNewShares = 0 -> falls back to boosted getMoneyReward(4, leaf)!
        const fallbackMoneyRes = getStockReward(4, leaf);
        expect(fallbackMoneyRes.money).toBeCloseTo(baseMoney * expectedBonus.rewardMult, 6);
        expect(fallbackMoneyRes.message).toContain("Relay Resonance)");
      } finally {
        randSpy.mockRestore();
      }

      // 3. Program reward path: grants program normally when missing, and boosts fallback money once all programs/WSE/TIX/4S owned
      const programRes = getProgramAndStockMarketRelatedRewards(4, leaf);
      expect(programRes.programName).toBeDefined();
      expect(programRes.message).not.toContain("Relay Resonance");

      // Own all programs + WSE + TIX + 4S -> falls back to boosted money!
      for (const prog of [
        CompletedProgramName.serverProfiler,
        CompletedProgramName.bruteSsh,
        CompletedProgramName.deepScan1,
        CompletedProgramName.ftpCrack,
        CompletedProgramName.autoLink,
        CompletedProgramName.relaySmtp,
        CompletedProgramName.deepScan2,
        CompletedProgramName.httpWorm,
        CompletedProgramName.sqlInject,
        CompletedProgramName.formulas,
      ]) {
        if (!Player.hasProgram(prog)) {
          Player.getHomeComputer().pushProgram(prog);
        }
      }
      Player.hasWseAccount = true;
      Player.hasTixApiAccess = true;
      Player.has4SData = true;
      const progFallbackRes = getProgramAndStockMarketRelatedRewards(4, leaf);
      expect(progFallbackRes.money).toBeCloseTo(baseMoney * expectedBonus.rewardMult, 6);
      expect(progFallbackRes.message).toContain("Relay Resonance)");

      // 4. Data file fallback path when server has no neighbors (addClue returns []) -> boosted money
      const savedNeighbors = [...leaf.serversOnNetwork];
      const dataFileRes = getDataFileReward(4, leaf);
      if (dataFileRes.dataFilePaths && dataFileRes.dataFilePaths.length > 0) {
        expect(dataFileRes.message).not.toContain("Relay Resonance");
      } else {
        expect(dataFileRes.money).toBeCloseTo(baseMoney * expectedBonus.rewardMult, 6);
      }
      leaf.serversOnNetwork = savedNeighbors;

      // 5. End-to-end ns.dnet.openCache on leaf with boosted money
      const cacheAdded = addCacheToServer(leaf, false);
      if (!cacheAdded.success || !cacheAdded.cacheFilename) {
        throw new Error(`Expected cache to be added: ${cacheAdded.message ?? ""}`);
      }
      const { ws, ns } = getWorkerScriptAndNS(leaf.hostname);
      leaf.runScript(ws.scriptRef);
      workerScripts.set(ws.pid, ws);
      const randMoneySpy = jest.spyOn(Math, "random").mockReturnValue(0.9999);
      try {
        const openRes = ns.dnet.openCache(cacheAdded.cacheFilename);
        expect(openRes.success).toStrictEqual(true);
        if (openRes.success) {
          expect(openRes.money).toBeCloseTo(baseMoney * expectedBonus.rewardMult, 6);
          expect(openRes.message).toContain("Relay Resonance)");
        }
      } finally {
        randMoneySpy.mockRestore();
      }

      // 6. Freezing middle relay anchor r2 immediately breaks the chain -> leaf reverts to 1.0x vanilla money
      // (Verified before lab cache augmentation reward, which may modify Player.skills/mults.)
      r2.maxRam = 0;
      const revertedMoneyRes = getMoneyReward(4, leaf);
      expect(revertedMoneyRes.money).toBeCloseTo(baseMoney, 6);
      expect(revertedMoneyRes.message).not.toContain("Relay Resonance");

      // 7. Restore r2 and verify Labyrinth augmentation reward (The Thread / lab aug) is NOT altered
      r2.maxRam = 32;
      const lab = getLabyrinthDetails().lab;
      if (!lab) {
        throw new Error("Expected labyrinth server");
      }
      connectServers(r2, lab);
      const labCacheRes = getRewardFromCache(lab, LAB_CACHE_NAME, true);
      expect(labCacheRes.success).toStrictEqual(true);
      expect(labCacheRes.augmentationName).toBeDefined();
      expect(Object.values(AugmentationName)).toContain(labCacheRes.augmentationName);
      expect(labCacheRes.message).not.toContain("Relay Resonance");
    });

    test("getCCTReward money fallback, IP lookup, zero/overflow money payouts, and unknown hosts obey fail-closed resonance rules", () => {
      const r1Host = getFirstDarknetServerAdjacentToDarkWeb();
      const r1 = getDarknetServerOrThrow(r1Host);
      r1.hasAdminRights = true;
      r1.hasStasisLink = true;
      r1.maxRam = 32;
      r1.difficulty = 3;

      const baseMoney = getMoneyReward(3, r1).money ?? 0;
      expect(baseMoney).toBeGreaterThan(0);

      setDarknetFlag("darknetRelayCacheBoost", true);

      // Live IP lookup matches hostname lookup; unknown host fails closed
      const byHost = darknetNetworkUtils.computeDarknetRelayCacheBonus(r1.hostname);
      const byIp = darknetNetworkUtils.computeDarknetRelayCacheBonus(r1.ip);
      expect(byIp).toStrictEqual(byHost);
      expect(darknetNetworkUtils.computeDarknetRelayCacheBonus("nonexistent-darknet-host")).toStrictEqual({
        active: false,
        relayHops: 0,
        rewardMult: 1,
      });

      // getCCTReward fallback when contractCount < 1 forwards server and applies Relay Resonance
      const randZeroSpy = jest.spyOn(Math, "random").mockReturnValue(0);
      try {
        const cctFallback = getCCTReward(3, r1);
        expect(cctFallback.money).toBeCloseTo(baseMoney * byHost.rewardMult, 6);
        expect(cctFallback.message).toContain("Relay Resonance)");
      } finally {
        randZeroSpy.mockRestore();
      }

      // Zero baseReward ($0.000) never emits a misleading "+X.X% Relay Resonance" suffix
      const prevDnetMoneyMult = Player.mults.dnet_money;
      try {
        Player.mults.dnet_money = 0;
        const zeroRes = getMoneyReward(3, r1);
        expect(zeroRes.money).toStrictEqual(0);
        expect(zeroRes.message).not.toContain("Relay Resonance");

        // Huge finite baseReward whose baseReward * mult overflows to Infinity falls back cleanly without false suffix
        Player.mults.dnet_money = Number.MAX_VALUE / (baseMoney * 1.05);
        const overflowRes = getMoneyReward(3, r1);
        expect(Number.isFinite(overflowRes.money)).toStrictEqual(true);
        expect(overflowRes.message).not.toContain("Relay Resonance");
      } finally {
        Player.mults.dnet_money = prevDnetMoneyMult;
      }
    });
  });

  describe("Minimal visible UI (ServerDetailsModal) & DevMenu switch (DarknetDev)", () => {
    test("ServerDetailsModal hides Relay Cache Resonance when OFF or when server has 0 caches, renders line when ON + caches + active chain, and skips recompute across 10 idle 5Hz ticks", () => {
      const r1Host = getFirstDarknetServerAdjacentToDarkWeb();
      const r1 = getDarknetServerOrThrow(r1Host);
      r1.hasAdminRights = true;
      r1.hasStasisLink = true;
      r1.caches = [];

      const cacheBonusSpy = jest.spyOn(darknetNetworkUtils, "computeDarknetRelayCacheBonus");

      // 1. Flag OFF + has cache -> 0 calls, 0 lines
      addCacheToServer(r1, false);
      const hostOff = renderInTheme(
        React.createElement(ServerDetailsModal, { open: true, onClose: jest.fn(), server: r1, classes: {} }),
      );
      expect(document.body.textContent).not.toContain("Relay Cache Resonance:");
      expect(cacheBonusSpy).not.toHaveBeenCalled();
      unmountContainer(hostOff);

      // 2. Flag ON + 0 caches -> 0 calls, 0 lines
      setDarknetFlag("darknetRelayCacheBoost", true);
      r1.caches = [];
      const hostNoCache = renderInTheme(
        React.createElement(ServerDetailsModal, { open: true, onClose: jest.fn(), server: r1, classes: {} }),
      );
      expect(document.body.textContent).not.toContain("Relay Cache Resonance:");
      expect(cacheBonusSpy).not.toHaveBeenCalled();
      unmountContainer(hostNoCache);

      // 3. Flag ON + has cache + active chain -> renders line and stays at 1 call across 10 idle 5Hz ticks!
      addCacheToServer(r1, false);
      renderInTheme(
        React.createElement(ServerDetailsModal, { open: true, onClose: jest.fn(), server: r1, classes: {} }),
      );
      expect(cacheBonusSpy).toHaveBeenCalledTimes(1);
      expect(document.body.textContent).toContain("Relay Cache Resonance: depth 1 (+13.0% cache payout)");

      for (let i = 0; i < 10; i++) {
        act(() => {
          GameCycleEvents.emit();
        });
      }
      expect(cacheBonusSpy).toHaveBeenCalledTimes(1);

      // Topology change via DarknetEvents.emit() invalidates cache cleanly
      act(() => {
        DarknetEvents.emit();
      });
      expect(cacheBonusSpy).toHaveBeenCalledTimes(2);
    });

    test("ServerDetailsModal hides Relay Cache Resonance for isolated cached servers and updates live across OFF -> ON -> OFF toggles", () => {
      const r1Host = getFirstDarknetServerAdjacentToDarkWeb();
      const r1 = getDarknetServerOrThrow(r1Host);
      r1.hasAdminRights = true;
      r1.hasStasisLink = true;
      r1.maxRam = 32;
      r1.caches = [];
      addCacheToServer(r1, false);

      const isolated = darknetNetworkUtils.getAllMovableDarknetServers().find((s) => s.hostname !== r1.hostname);
      if (!isolated) {
        throw new Error("Expected a second movable darknet server");
      }
      for (const existing of [...isolated.serversOnNetwork]) {
        const other = GetServer(existing);
        if (other) {
          other.serversOnNetwork = other.serversOnNetwork.filter((h) => h !== isolated.hostname && h !== isolated.ip);
        }
      }
      isolated.serversOnNetwork = [];
      isolated.hasStasisLink = false;
      isolated.backdoorInstalled = false;
      isolated.caches = [];
      addCacheToServer(isolated, false);

      // Isolated cached server shows no Resonance line even with flag ON
      setDarknetFlag("darknetRelayCacheBoost", true);
      const isoHost = renderInTheme(
        React.createElement(ServerDetailsModal, { open: true, onClose: jest.fn(), server: isolated, classes: {} }),
      );
      expect(document.body.textContent).not.toContain("Relay Cache Resonance:");
      unmountContainer(isoHost);

      // Mounted relay server reacts live to OFF -> ON -> OFF flag transitions
      setDarknetFlag("darknetRelayCacheBoost", false);
      renderInTheme(
        React.createElement(ServerDetailsModal, { open: true, onClose: jest.fn(), server: r1, classes: {} }),
      );
      expect(document.body.textContent).not.toContain("Relay Cache Resonance:");

      act(() => {
        setDarknetFlag("darknetRelayCacheBoost", true);
        notifyDarknetStateChanged();
      });
      expect(document.body.textContent).toContain("Relay Cache Resonance: depth 1 (+13.0% cache payout)");

      act(() => {
        setDarknetFlag("darknetRelayCacheBoost", false);
        notifyDarknetStateChanged();
      });
      expect(document.body.textContent).not.toContain("Relay Cache Resonance:");
    });

    test("DarknetDev renders Experimental: Relay Cache Resonance switch OFF by default and toggles flag with DarknetEvents notification", () => {
      const autoExpandValue = {
        data: { DEVMENU_DarknetDev: true },
        set: jest.fn(),
      };
      const devHost = renderInTheme(
        React.createElement(AutoExpandContext.Provider, { value: autoExpandValue }, React.createElement(DarknetDev)),
      );
      expect(devHost.textContent).toContain("Experimental: Relay Cache Resonance");

      const checkboxes = Array.from(devHost.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'));
      expect(checkboxes.length).toStrictEqual(14);
      const cacheBoostCheckbox = checkboxes[3];
      expect(cacheBoostCheckbox.checked).toStrictEqual(false);
      expect(isDarknetFlagEnabled("darknetRelayCacheBoost")).toStrictEqual(false);

      const listener = jest.fn();
      const unsub = DarknetEvents.subscribe(listener);
      try {
        act(() => {
          cacheBoostCheckbox.click();
        });
        expect(isDarknetFlagEnabled("darknetRelayCacheBoost")).toStrictEqual(true);
        expect(cacheBoostCheckbox.checked).toStrictEqual(true);
        expect(listener).toHaveBeenCalledTimes(1);

        act(() => {
          cacheBoostCheckbox.click();
        });
        expect(isDarknetFlagEnabled("darknetRelayCacheBoost")).toStrictEqual(false);
        expect(cacheBoostCheckbox.checked).toStrictEqual(false);
        expect(listener).toHaveBeenCalledTimes(2);
      } finally {
        unsub();
      }
    });
  });
});
