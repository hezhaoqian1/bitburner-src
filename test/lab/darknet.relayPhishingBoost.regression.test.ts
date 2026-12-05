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
import { getLabyrinthDetails, getLabyrinthServerNames } from "../../src/DarkNet/effects/labyrinth";
import { getPhishingAttackSpeed, handlePhishingAttack } from "../../src/DarkNet/effects/phishing";
import {
  DarknetEvents,
  DarknetState,
  notifyDarknetStateChanged,
  prestigeDarknetState,
} from "../../src/DarkNet/models/DarknetStateStore";
import { ServerDetailsModal } from "../../src/DarkNet/ui/ServerDetailsModal";
import * as darknetNetworkUtils from "../../src/DarkNet/utils/darknetNetworkUtils";
import {
  computeDarknetRelayPhishingBonusInGraph,
  formatDarknetRelayPhishingDetail,
  type DarknetRelayPhishingBonus,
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
    ip: `10.3.0.${hostname.length}`,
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

function makePhishingBonus(overrides: Partial<DarknetRelayPhishingBonus> = {}): DarknetRelayPhishingBonus {
  const saturation = 1 - 1 / 1.35;
  return {
    active: true,
    relayHops: 1,
    speedMult: Math.max(0.8, 1 - 0.2 * saturation),
    yieldMult: Math.min(1.35, 1 + 0.35 * saturation),
    ...overrides,
  };
}

function createPhishingContext(hostname: string): NetscriptContext {
  const { ws } = getWorkerScriptAndNS(hostname);
  GetServer(hostname)?.runScript(ws.scriptRef);
  workerScripts.set(ws.pid, ws);
  return {
    function: "dnet.phishingAttack",
    functionPath: "dnet.phishingAttack",
    workerScript: ws,
  };
}

describe("Darknet PR-D10 — Relay-Assisted Phishing Synergy (darknetRelayPhishingBoost)", () => {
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
    Player.exp.charisma = calculateExp(400, 1);
    Player.updateSkillLevels();
    Player.mults.crime_success = 1;
    Player.mults.crime_money = 1;
    Player.mults.dnet_money = 1;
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
    test("computeDarknetRelayPhishingBonusInGraph respects standalone flag gate, scales monotonically across depths 1/2/3, resolves IPs, clamps at 100 nodes, and invalidates on broken chain", () => {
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

      // Flag OFF -> neutral fail-closed
      expect(computeDarknetRelayPhishingBonusInGraph(graph, "r3")).toStrictEqual({
        active: false,
        relayHops: 0,
        speedMult: 1,
        yieldMult: 1,
      });

      // Standalone ON (without Step 1 or Step 2 flags)
      setDarknetFlag("darknetRelayPhishingBoost", true);
      expect(isDarknetFlagEnabled("darknetSignalRelay")).toStrictEqual(false);
      expect(isDarknetFlagEnabled("darknetRelayCacheBoost")).toStrictEqual(false);

      // Depth 1
      const g1 = new Map<string, DarknetTopologyNode>([
        [
          SpecialServers.DarkWeb,
          makeNode(SpecialServers.DarkWeb, { ip: "10.0.0.1", depth: -1, isStationary: true, serversOnNetwork: ["r1"] }),
        ],
        ["r1", makeNode("r1", { ip: "10.0.0.2", hasStasisLink: true, serversOnNetwork: [SpecialServers.DarkWeb] })],
      ]);
      const d1 = computeDarknetRelayPhishingBonusInGraph(g1, "r1");
      const sat1 = 1 - 1 / 1.35;
      expect(d1.active).toStrictEqual(true);
      expect(d1.relayHops).toStrictEqual(1);
      expect(d1.speedMult).toBeCloseTo(1 - 0.2 * sat1, 10);
      expect(d1.yieldMult).toBeCloseTo(1 + 0.35 * sat1, 10);

      // Depth 2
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
      const d2 = computeDarknetRelayPhishingBonusInGraph(g2, "r2");
      expect(d2.relayHops).toStrictEqual(2);
      expect(d2.speedMult).toBeLessThan(d1.speedMult);
      expect(d2.yieldMult).toBeGreaterThan(d1.yieldMult);

      // Depth 3 + leaf inheritance + IP resolution + unknown/isolated fail-closed
      const d3 = computeDarknetRelayPhishingBonusInGraph(graph, "r3");
      const d3ByIp = computeDarknetRelayPhishingBonusInGraph(graph, "10.0.0.4");
      const dLeaf = computeDarknetRelayPhishingBonusInGraph(graph, "leaf");
      expect(d3.relayHops).toStrictEqual(3);
      expect(d3.speedMult).toBeLessThan(d2.speedMult);
      expect(d3.yieldMult).toBeGreaterThan(d2.yieldMult);
      expect(d3.speedMult).toBeGreaterThanOrEqual(0.8);
      expect(d3.yieldMult).toBeLessThanOrEqual(1.35);
      expect(d3ByIp).toStrictEqual(d3);
      expect(dLeaf).toStrictEqual(d3);

      expect(computeDarknetRelayPhishingBonusInGraph(graph, "isolated")).toStrictEqual({
        active: false,
        relayHops: 0,
        speedMult: 1,
        yieldMult: 1,
      });
      expect(computeDarknetRelayPhishingBonusInGraph(graph, "unknown-server")).toStrictEqual({
        active: false,
        relayHops: 0,
        speedMult: 1,
        yieldMult: 1,
      });

      // Freezing middle node r2 invalidates downstream r3 & leaf immediately while preserving r1 at depth 1
      const brokenGraph = new Map(graph);
      brokenGraph.set(
        "r2",
        makeNode("r2", { ip: "10.0.0.3", maxRam: 0, backdoorInstalled: true, serversOnNetwork: ["r1", "r3"] }),
      );
      expect(computeDarknetRelayPhishingBonusInGraph(brokenGraph, "r3")).toStrictEqual({
        active: false,
        relayHops: 0,
        speedMult: 1,
        yieldMult: 1,
      });
      expect(computeDarknetRelayPhishingBonusInGraph(brokenGraph, "leaf")).toStrictEqual({
        active: false,
        relayHops: 0,
        speedMult: 1,
        yieldMult: 1,
      });
      expect(computeDarknetRelayPhishingBonusInGraph(brokenGraph, "r1").relayHops).toStrictEqual(1);

      // 100-node stress chain stays finite and strictly bounded in [0.8, 1.0) and (1.0, 1.35]
      const chain100 = new Map<string, DarknetTopologyNode>();
      chain100.set(
        SpecialServers.DarkWeb,
        makeNode(SpecialServers.DarkWeb, { ip: "10.4.0.0", depth: -1, isStationary: true, serversOnNetwork: ["n1"] }),
      );
      for (let i = 1; i <= 100; i++) {
        const neighbors = [i === 1 ? SpecialServers.DarkWeb : `n${i - 1}`];
        if (i < 100) neighbors.push(`n${i + 1}`);
        chain100.set(
          `n${i}`,
          makeNode(`n${i}`, { ip: `10.4.0.${i}`, hasStasisLink: true, serversOnNetwork: neighbors }),
        );
      }
      const b100 = computeDarknetRelayPhishingBonusInGraph(chain100, "n100");
      expect(b100.active).toStrictEqual(true);
      expect(b100.relayHops).toStrictEqual(100);
      expect(Number.isFinite(b100.speedMult)).toStrictEqual(true);
      expect(Number.isFinite(b100.yieldMult)).toStrictEqual(true);
      expect(b100.speedMult).toBeGreaterThanOrEqual(0.8);
      expect(b100.speedMult).toBeLessThan(0.82);
      expect(b100.yieldMult).toBeGreaterThan(1.33);
      expect(b100.yieldMult).toBeLessThanOrEqual(1.35);
    });

    test("formatDarknetRelayPhishingDetail validates all boundary/NaN/fractional inputs and clamps displayed percentages at -20.0% / +35.0%", () => {
      expect(formatDarknetRelayPhishingDetail(makePhishingBonus({ active: false }))).toBeNull();
      expect(formatDarknetRelayPhishingDetail(makePhishingBonus({ relayHops: 0 }))).toBeNull();
      expect(formatDarknetRelayPhishingDetail(makePhishingBonus({ relayHops: -2 }))).toBeNull();
      expect(formatDarknetRelayPhishingDetail(makePhishingBonus({ relayHops: 0.5 }))).toBeNull();
      expect(formatDarknetRelayPhishingDetail(makePhishingBonus({ relayHops: 1.5 }))).toBeNull();
      expect(formatDarknetRelayPhishingDetail(makePhishingBonus({ relayHops: Number.NaN }))).toBeNull();
      expect(formatDarknetRelayPhishingDetail(makePhishingBonus({ relayHops: Number.POSITIVE_INFINITY }))).toBeNull();
      expect(formatDarknetRelayPhishingDetail(makePhishingBonus({ speedMult: 1 }))).toBeNull();
      expect(formatDarknetRelayPhishingDetail(makePhishingBonus({ speedMult: 1.2 }))).toBeNull();
      expect(formatDarknetRelayPhishingDetail(makePhishingBonus({ speedMult: 0 }))).toBeNull();
      expect(formatDarknetRelayPhishingDetail(makePhishingBonus({ speedMult: -0.2 }))).toBeNull();
      expect(formatDarknetRelayPhishingDetail(makePhishingBonus({ speedMult: Number.NaN }))).toBeNull();
      expect(formatDarknetRelayPhishingDetail(makePhishingBonus({ yieldMult: 1 }))).toBeNull();
      expect(formatDarknetRelayPhishingDetail(makePhishingBonus({ yieldMult: 0.8 }))).toBeNull();
      expect(formatDarknetRelayPhishingDetail(makePhishingBonus({ yieldMult: Number.NaN }))).toBeNull();
      expect(formatDarknetRelayPhishingDetail(makePhishingBonus({ yieldMult: Number.POSITIVE_INFINITY }))).toBeNull();

      expect(formatDarknetRelayPhishingDetail(makePhishingBonus())).toStrictEqual(
        "Relay Phishing Synergy: depth 1 (-5.2% time, +9.1% yield)",
      );
      expect(
        formatDarknetRelayPhishingDetail(makePhishingBonus({ relayHops: 3, speedMult: 0.9, yieldMult: 1.2 })),
      ).toStrictEqual("Relay Phishing Synergy: depth 3 (-10.0% time, +20.0% yield)");
      expect(
        formatDarknetRelayPhishingDetail(makePhishingBonus({ relayHops: 5, speedMult: 0.5, yieldMult: 2.5 })),
      ).toStrictEqual("Relay Phishing Synergy: depth 5 (-20.0% time, +35.0% yield)");
    });
  });

  describe("Gameplay hooks (phishing.ts & ns.dnet.phishingAttack)", () => {
    test("flag OFF produces bit-for-bit identical speed & phishing outcomes (cache, money, fail) with 0 calls to computeDarknetRelayPhishingBonus", () => {
      const r1Host = getFirstDarknetServerAdjacentToDarkWeb();
      const r1 = getDarknetServerOrThrow(r1Host);
      r1.hasAdminRights = true;
      r1.hasStasisLink = true;
      r1.depth = 2;

      const bonusSpy = jest.spyOn(darknetNetworkUtils, "computeDarknetRelayPhishingBonus");
      const ctx = createPhishingContext(r1.hostname);

      expect(getPhishingAttackSpeed(r1)).toStrictEqual(getPhishingAttackSpeed());

      // Cache path OFF
      DarknetState.lastPhishingCacheTime = new Date(Date.now() - 4 * 60 * 1000);
      const randCacheSpy = jest.spyOn(Math, "random").mockReturnValue(0.001);
      try {
        const res = handlePhishingAttack(ctx, r1);
        expect(res.success).toStrictEqual(true);
        expect(res.message).toContain("Found a cache file");
        expect(res.message).not.toContain("Relay Phishing");
      } finally {
        randCacheSpy.mockRestore();
      }

      // Money path OFF (within cooldown)
      DarknetState.lastPhishingCacheTime = new Date();
      const randMoneySpy = jest.spyOn(Math, "random").mockReturnValueOnce(0.01).mockReturnValueOnce(0.5);
      try {
        const res = handlePhishingAttack(ctx, r1);
        expect(res.success).toStrictEqual(true);
        expect(res.message).toContain("retrieved");
        expect(res.message).not.toContain("Relay Phishing");
      } finally {
        randMoneySpy.mockRestore();
      }

      // Fail path OFF
      const randFailSpy = jest.spyOn(Math, "random").mockReturnValue(0.99);
      try {
        const res = handlePhishingAttack(ctx, r1);
        expect(res.success).toStrictEqual(false);
        expect(res.message).toContain("no takers");
        expect(res.message).not.toContain("Relay Phishing");
      } finally {
        randFailSpy.mockRestore();
      }

      expect(bonusSpy).not.toHaveBeenCalled();
    });

    test("flag ON speeds up phishing (respecting 200ms floor), boosts cache chance (respecting 3-min cooldown & !isLabServer) and money (preserving XP & $0/overflow guards), reverts on chain break, and wires ns.dnet.phishingAttack", async () => {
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
      leaf.depth = 3;
      // Isolate both r2 and leaf from any random pre-existing edges (e.g. darkweb <-> r2 or r1 <-> leaf)
      // so darkweb -> r1 -> r2 -> leaf is deterministically a 2-hop chain and freezing r2 cleanly breaks it
      for (const node of [r2, leaf]) {
        for (const host of [...node.serversOnNetwork]) {
          const neighbor = GetServer(host);
          if (neighbor) {
            neighbor.serversOnNetwork = neighbor.serversOnNetwork.filter((h) => h !== node.hostname && h !== node.ip);
          }
        }
        node.serversOnNetwork = [];
      }
      connectServers(r1, r2);
      connectServers(r2, leaf);

      const ctx = createPhishingContext(leaf.hostname);
      const baseSpeed = getPhishingAttackSpeed(leaf);
      expect(baseSpeed).toStrictEqual(5000);

      // Capture baseline vanilla money & XP gain with flag OFF
      DarknetState.lastPhishingCacheTime = new Date();
      Player.money = 0;
      const moneyBeforeVanilla = Player.money;
      const chaExpBeforeVanilla = Player.exp.charisma;
      const randVanilla = jest.spyOn(Math, "random").mockReturnValueOnce(0.01).mockReturnValueOnce(0.5);
      try {
        const res = handlePhishingAttack(ctx, leaf);
        expect(res.success).toStrictEqual(true);
      } finally {
        randVanilla.mockRestore();
      }
      const vanillaMoneyDelta = Player.money - moneyBeforeVanilla;
      const vanillaChaExpDelta = Player.exp.charisma - chaExpBeforeVanilla;
      expect(vanillaMoneyDelta).toBeGreaterThan(0);
      expect(vanillaChaExpDelta).toBeGreaterThan(0);

      // Enable PR-D10 standalone
      setDarknetFlag("darknetRelayPhishingBoost", true);
      const bonus = darknetNetworkUtils.computeDarknetRelayPhishingBonus(leaf.hostname);
      expect(bonus.active).toStrictEqual(true);
      expect(bonus.relayHops).toBeGreaterThanOrEqual(2);
      expect(bonus.speedMult).toBeLessThan(1);
      expect(bonus.yieldMult).toBeGreaterThan(1);

      // 1. Speed reduced by exact speedMult and floored strictly >= 200ms at ultra-high charisma
      expect(getPhishingAttackSpeed(leaf)).toBeCloseTo(baseSpeed * bonus.speedMult, 6);
      const savedCha = Player.skills.charisma;
      Player.skills.charisma = 1e6;
      expect(getPhishingAttackSpeed(leaf)).toStrictEqual(200);
      Player.skills.charisma = savedCha;

      // 2. Cache chance boost: pick random strictly between base rewardCacheChance and boosted rewardCacheChance
      const threads = ctx.workerScript.scriptRef.threads;
      const baseCacheChance = 0.005 * Player.mults.crime_success * threads * ((400 + Player.skills.charisma) / 400);
      const midRoll = baseCacheChance * (1 + (bonus.yieldMult - 1) * 0.5);
      expect(midRoll).toBeGreaterThan(baseCacheChance);
      expect(midRoll).toBeLessThan(baseCacheChance * bonus.yieldMult);

      // Verify flag OFF misses midRoll
      setDarknetFlag("darknetRelayPhishingBoost", false);
      DarknetState.lastPhishingCacheTime = new Date(Date.now() - 4 * 60 * 1000);
      leaf.caches = [];
      const missSpy = jest.spyOn(Math, "random").mockReturnValueOnce(midRoll).mockReturnValueOnce(0.99);
      try {
        const offRes = handlePhishingAttack(ctx, leaf);
        expect(offRes.success).toStrictEqual(false);
        expect(leaf.caches.length).toStrictEqual(0);
      } finally {
        missSpy.mockRestore();
      }

      // Verify flag ON hits midRoll and emits suffix
      setDarknetFlag("darknetRelayPhishingBoost", true);
      DarknetState.lastPhishingCacheTime = new Date(Date.now() - 4 * 60 * 1000);
      const hitSpy = jest.spyOn(Math, "random").mockReturnValueOnce(midRoll).mockReturnValue(0.5);
      try {
        const onCacheRes = handlePhishingAttack(ctx, leaf);
        expect(onCacheRes.success).toStrictEqual(true);
        expect(onCacheRes.message).toContain("Found a cache file");
        expect(onCacheRes.message).toContain("Relay Phishing)");
        expect(leaf.caches.length).toStrictEqual(1);
      } finally {
        hitSpy.mockRestore();
      }

      // 3-minute cooldown STILL blocks cache even with Math.random() = 0
      const cooldownSpy = jest.spyOn(Math, "random").mockReturnValueOnce(0.99);
      try {
        const cooldownRes = handlePhishingAttack(ctx, leaf);
        expect(cooldownRes.success).toStrictEqual(false);
        expect(leaf.caches.length).toStrictEqual(1);
      } finally {
        cooldownSpy.mockRestore();
      }

      // !isLabServer guard STILL blocks phishing cache on Labyrinth even past 3-min cooldown with Math.random() = 0
      const lab = getLabyrinthDetails().lab;
      if (!lab) {
        throw new Error("Expected labyrinth server");
      }
      connectServers(r2, lab);
      lab.caches = [];
      DarknetState.lastPhishingCacheTime = new Date(Date.now() - 4 * 60 * 1000);
      const labSpy = jest.spyOn(Math, "random").mockReturnValueOnce(0).mockReturnValueOnce(0.99);
      try {
        const labRes = handlePhishingAttack(ctx, lab);
        expect(lab.caches.length).toStrictEqual(0);
        expect(labRes.message).not.toContain("Found a cache file");
      } finally {
        labSpy.mockRestore();
      }

      // 3. Boosted money payout & unchanged XP
      DarknetState.lastPhishingCacheTime = new Date();
      Player.money = 0;
      const moneyBeforeBoost = Player.money;
      const chaExpBeforeBoost = Player.exp.charisma;
      const randBoost = jest.spyOn(Math, "random").mockReturnValueOnce(0.01).mockReturnValueOnce(0.5);
      try {
        const boostedRes = handlePhishingAttack(ctx, leaf);
        expect(boostedRes.success).toStrictEqual(true);
        expect(boostedRes.message).toContain("Relay Phishing)");
      } finally {
        randBoost.mockRestore();
      }
      expect(Player.money - moneyBeforeBoost).toBeCloseTo(vanillaMoneyDelta * bonus.yieldMult, 6);
      expect(Player.exp.charisma - chaExpBeforeBoost).toBeCloseTo(vanillaChaExpDelta, 6);

      // 4. $0 payout and Infinity overflow fallback NEVER falsely claim Relay Phishing boost
      const prevDnetMoney = Player.mults.dnet_money;
      try {
        Player.mults.dnet_money = 0;
        const zeroSpy = jest.spyOn(Math, "random").mockReturnValueOnce(0.01).mockReturnValueOnce(0.5);
        try {
          const zeroRes = handlePhishingAttack(ctx, leaf);
          expect(zeroRes.success).toStrictEqual(true);
          expect(zeroRes.message).not.toContain("Relay Phishing");
        } finally {
          zeroSpy.mockRestore();
        }

        Player.mults.dnet_money = Number.MAX_VALUE / (vanillaMoneyDelta * 1.05);
        const overflowSpy = jest.spyOn(Math, "random").mockReturnValueOnce(0.01).mockReturnValueOnce(0.5);
        try {
          const overflowRes = handlePhishingAttack(ctx, leaf);
          expect(overflowRes.success).toStrictEqual(true);
          expect(overflowRes.message).not.toContain("Relay Phishing");
        } finally {
          overflowSpy.mockRestore();
        }
      } finally {
        Player.mults.dnet_money = prevDnetMoney;
      }

      // 5. End-to-end ns.dnet.phishingAttack passes exact boosted waitTime to helpers.netscriptDelay and returns boosted payout
      const { ws, ns } = getWorkerScriptAndNS(leaf.hostname);
      leaf.runScript(ws.scriptRef);
      workerScripts.set(ws.pid, ws);
      const delaySpy = jest.spyOn(helpers, "netscriptDelay").mockResolvedValue(undefined);
      const e2eRand = jest.spyOn(Math, "random").mockReturnValueOnce(0.01).mockReturnValueOnce(0.5);
      try {
        const e2eRes = await ns.dnet.phishingAttack();
        expect(delaySpy).toHaveBeenCalledWith(expect.anything(), getPhishingAttackSpeed(leaf));
        expect(e2eRes.success).toStrictEqual(true);
        expect(e2eRes.message).toContain("Relay Phishing)");
      } finally {
        e2eRand.mockRestore();
        delaySpy.mockRestore();
      }

      // 6. Freezing middle anchor r2 immediately reverts both speed and money payout to 1.0x vanilla
      r2.maxRam = 0;
      expect(getPhishingAttackSpeed(leaf)).toStrictEqual(baseSpeed);
      Player.money = 0;
      const moneyBeforeRevert = Player.money;
      const revertRand = jest.spyOn(Math, "random").mockReturnValueOnce(0.01).mockReturnValueOnce(0.5);
      try {
        const revertedRes = handlePhishingAttack(ctx, leaf);
        expect(revertedRes.success).toStrictEqual(true);
        expect(revertedRes.message).not.toContain("Relay Phishing");
      } finally {
        revertRand.mockRestore();
      }
      expect(Player.money - moneyBeforeRevert).toBeCloseTo(vanillaMoneyDelta, 6);
    });
  });

  describe("Minimal visible UI (ServerDetailsModal) & DevMenu switch (DarknetDev)", () => {
    test("ServerDetailsModal hides Relay Phishing Synergy when OFF or isolated, renders when ON + active chain, stays at 1 call across 10 idle 5Hz ticks, reacts live, and shares 1 GetAllServers scan across all 3 relay flags", () => {
      const r1Host = getFirstDarknetServerAdjacentToDarkWeb();
      const r1 = getDarknetServerOrThrow(r1Host);
      r1.hasAdminRights = true;
      r1.hasStasisLink = true;
      r1.caches = [];
      addCacheToServer(r1, false);

      const isolated = darknetNetworkUtils.getAllMovableDarknetServers().find((s) => s.hostname !== r1.hostname);
      expect(isolated).toBeDefined();
      if (!isolated) {
        throw new Error("Expected isolated server");
      }
      isolated.hasAdminRights = true;
      isolated.hasStasisLink = false;
      isolated.backdoorInstalled = false;
      for (const host of [...isolated.serversOnNetwork]) {
        const neighbor = GetServer(host);
        if (neighbor) {
          neighbor.serversOnNetwork = neighbor.serversOnNetwork.filter(
            (h) => h !== isolated.hostname && h !== isolated.ip,
          );
        }
      }
      isolated.serversOnNetwork = [];

      const phishingSpy = jest.spyOn(darknetNetworkUtils, "computeDarknetRelayPhishingBonus");

      // 1. Flag OFF -> 0 calls, 0 lines
      const hostOff = renderInTheme(
        React.createElement(ServerDetailsModal, { open: true, onClose: jest.fn(), server: r1, classes: {} }),
      );
      expect(document.body.textContent).not.toContain("Relay Phishing Synergy:");
      expect(phishingSpy).not.toHaveBeenCalled();

      // Live toggle OFF -> ON -> OFF via notifyDarknetStateChanged
      act(() => {
        setDarknetFlag("darknetRelayPhishingBoost", true);
        notifyDarknetStateChanged();
      });
      expect(document.body.textContent).toContain("Relay Phishing Synergy: depth 1 (-5.2% time, +9.1% yield)");
      expect(phishingSpy).toHaveBeenCalledTimes(1);

      // 10 idle 5Hz ticks -> 0 recomputes!
      for (let i = 0; i < 10; i++) {
        act(() => {
          GameCycleEvents.emit();
        });
      }
      expect(phishingSpy).toHaveBeenCalledTimes(1);

      // Topology event invalidates cleanly
      act(() => {
        DarknetEvents.emit();
      });
      expect(phishingSpy).toHaveBeenCalledTimes(2);

      // Toggle OFF -> disappears live
      act(() => {
        setDarknetFlag("darknetRelayPhishingBoost", false);
        notifyDarknetStateChanged();
      });
      expect(document.body.textContent).not.toContain("Relay Phishing Synergy:");
      unmountContainer(hostOff);

      // 2. Flag ON on isolated server -> hidden
      setDarknetFlag("darknetRelayPhishingBoost", true);
      const hostIso = renderInTheme(
        React.createElement(ServerDetailsModal, { open: true, onClose: jest.fn(), server: isolated, classes: {} }),
      );
      expect(document.body.textContent).not.toContain("Relay Phishing Synergy:");
      unmountContainer(hostIso);

      // 3. All 3 flags ON together on r1 (with cache) -> shares strictly ONE GetAllServers scan on mount!
      setDarknetFlag("darknetSignalRelay", true);
      setDarknetFlag("darknetRelayCacheBoost", true);
      setDarknetFlag("darknetRelayPhishingBoost", true);
      const getAllServersSpy = jest.spyOn(AllServersModule, "GetAllServers");
      renderInTheme(
        React.createElement(ServerDetailsModal, { open: true, onClose: jest.fn(), server: r1, classes: {} }),
      );
      expect(getAllServersSpy).toHaveBeenCalledTimes(1);
      expect(document.body.textContent).toContain("Signal Relay: depth 1 (-6.5% auth time)");
      expect(document.body.textContent).toContain("Relay Cache Resonance: depth 1 (+13.0% cache payout)");
      expect(document.body.textContent).toContain("Relay Phishing Synergy: depth 1 (-5.2% time, +9.1% yield)");
    });

    test("DarknetDev renders 5th Experimental: Relay Phishing Synergy switch OFF by default and toggles flag with DarknetEvents notification", () => {
      const autoExpandValue = {
        data: { DEVMENU_DarknetDev: true },
        set: jest.fn(),
      };
      const devHost = renderInTheme(
        React.createElement(AutoExpandContext.Provider, { value: autoExpandValue }, React.createElement(DarknetDev)),
      );
      expect(devHost.textContent).toContain("Experimental: Relay Phishing Synergy");

      const checkboxes = Array.from(devHost.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'));
      expect(checkboxes.length).toStrictEqual(14);
      const phishingCheckbox = checkboxes[4];
      expect(phishingCheckbox.checked).toStrictEqual(false);
      expect(isDarknetFlagEnabled("darknetRelayPhishingBoost")).toStrictEqual(false);

      const listener = jest.fn();
      const unsub = DarknetEvents.subscribe(listener);
      try {
        act(() => {
          phishingCheckbox.click();
        });
        expect(isDarknetFlagEnabled("darknetRelayPhishingBoost")).toStrictEqual(true);
        expect(phishingCheckbox.checked).toStrictEqual(true);
        expect(listener).toHaveBeenCalledTimes(1);

        act(() => {
          phishingCheckbox.click();
        });
        expect(isDarknetFlagEnabled("darknetRelayPhishingBoost")).toStrictEqual(false);
        expect(phishingCheckbox.checked).toStrictEqual(false);
        expect(listener).toHaveBeenCalledTimes(2);
      } finally {
        unsub();
      }
    });
  });
});
