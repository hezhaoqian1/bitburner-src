import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { createTheme, ThemeProvider } from "@mui/material/styles";
import type {} from "../../src/Themes/ui/Theme";

import { jest } from "@jest/globals";
import { CompletedProgramName } from "@enums";
import { Player } from "@player";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { isDarknetFlagEnabled, resetDarknetFlags, setDarknetFlag } from "../../src/DarkNet/DarknetFeatureFlags";
import {
  calculatePasswordAttemptChaGain,
  getBackdoorAuthTimeDebuff,
  getDarkscapeNavigator,
  handleFailedAuth,
  handleSuccessfulAuth,
} from "../../src/DarkNet/effects/effects";
import { getLabyrinthDetails, getLabyrinthServerNames } from "../../src/DarkNet/effects/labyrinth";
import { getDarkNetSave } from "../../src/DarkNet/effects/SaveLoad";
import { DarknetEvents, DarknetState, prestigeDarknetState } from "../../src/DarkNet/models/DarknetStateStore";
import { ServerDetailsModal } from "../../src/DarkNet/ui/ServerDetailsModal";
import * as darknetNetworkUtils from "../../src/DarkNet/utils/darknetNetworkUtils";
import {
  computeDarknetRelayAuthBonusInGraph,
  computeDarknetRelayStatusInGraph,
  formatDarknetRelayAuthDetail,
  type DarknetRelayAuthBonus,
  type DarknetTopologyNode,
} from "../../src/DarkNet/utils/darknetPathfinding";
import { getDarknetServerOrThrow } from "../../src/DarkNet/utils/darknetServerUtils";
import { DarknetDev } from "../../src/DevMenu/ui/DarknetDev";
import { GameCycleEvents } from "../../src/GameCycleEvents";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { NetscriptPorts } from "../../src/NetscriptPort";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import * as AllServersModule from "../../src/Server/AllServers";
import { connectServers, GetAllServers, GetServer } from "../../src/Server/AllServers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import type { DarknetServer } from "../../src/Server/DarknetServer";
import { Settings } from "../../src/Settings/Settings";
import { AutoExpandContext } from "../../src/ui/AutoExpand/AutoExpandContext";
import {
  fixDoImportIssue,
  getFirstDarknetServerAdjacentToDarkWeb,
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
  return Object.freeze({
    hostname,
    ip: overrides.ip ?? `10.11.0.${hostname.length}`,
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

describe("Darknet PR-D28 — Pillar 11: Relay Breach Synergy & Backdoor Relief (darknetRelayAuthBonus)", () => {
  const mountedContainers: HTMLDivElement[] = [];

  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    resetDarknetFlags();
    setupBasicTestingEnvironment();
    prestigeDarknetState(true);
    DarknetState.showFullNetwork = false;
    Player.sourceFiles.set(15, 1);
    getDarkscapeNavigator();
    Player.getHomeComputer().programs.push(CompletedProgramName.formulas);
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
    DarknetState.mutationLock?.();
    DarknetState.showFullNetwork = false;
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

  function setupDeterministicChain(): {
    r1: DarknetServer;
    r2: DarknetServer;
    unauthTarget: DarknetServer;
    authTarget: DarknetServer;
    isolated: DarknetServer;
  } {
    for (const server of darknetNetworkUtils.getAllDarknetServers()) {
      if (server.hostname === SpecialServers.DarkWeb) {
        continue;
      }
      server.hasStasisLink = false;
      server.backdoorInstalled = false;
      server.hasAdminRights = false;
      server.caches = [];
    }

    const r1Host = getFirstDarknetServerAdjacentToDarkWeb();
    const r1 = getDarknetServerOrThrow(r1Host);
    const movable = darknetNetworkUtils.getAllMovableDarknetServers().filter((s) => s.hostname !== r1.hostname);
    expect(movable.length).toBeGreaterThanOrEqual(4);
    const [r2, unauthTarget, authTarget, isolated] = movable;

    isolateServers([r2, unauthTarget, authTarget, isolated]);

    r1.maxRam = 32;
    r1.hasAdminRights = true;
    r1.hasStasisLink = true;
    r1.backdoorInstalled = true;

    r2.maxRam = 32;
    r2.hasAdminRights = true;
    r2.backdoorInstalled = true;

    unauthTarget.maxRam = 32;
    unauthTarget.hasAdminRights = false;
    unauthTarget.difficulty = 5;
    unauthTarget.caches = [];

    authTarget.maxRam = 32;
    authTarget.hasAdminRights = true;
    authTarget.difficulty = 5;
    authTarget.caches = [];

    isolated.maxRam = 32;
    isolated.hasAdminRights = false;
    isolated.difficulty = 5;
    isolated.caches = [];

    connectServers(r1, r2);
    connectServers(r2, unauthTarget);
    connectServers(r2, authTarget);

    return { r1, r2, unauthTarget, authTarget, isolated };
  }

  describe("Pure Layer-1 math, formatter & 43-field status parity", () => {
    test("computes exact bounded depth/backbone formulas, enforces active-grid per-target eligibility while retaining network-wide backdoorReliefMult, and formats safely", () => {
      const allLabs = [
        SpecialServers.NormalLab,
        SpecialServers.CruelLab,
        SpecialServers.MercilessLab,
        SpecialServers.UberLab,
        SpecialServers.EternalLab,
        SpecialServers.EndlessLab,
        SpecialServers.FinalLab,
        SpecialServers.BonusLab,
      ];

      const graph = makeGraph([
        makeNode(SpecialServers.DarkWeb, { depth: -1, ip: "10.11.1.1", isStationary: true, serversOnNetwork: ["r1"] }),
        makeNode("r1", {
          depth: 0,
          ip: "10.11.1.2",
          hasStasisLink: true,
          backdoorInstalled: true,
          serversOnNetwork: [SpecialServers.DarkWeb, "r2"],
        }),
        makeNode("r2", {
          depth: 1,
          ip: "10.11.1.3",
          backdoorInstalled: true,
          serversOnNetwork: ["r1", "unauth-grid", "auth-grid", "frozen-grid", "neg-depth", ...allLabs],
        }),
        makeNode("unauth-grid", {
          depth: 2,
          ip: "10.11.1.10",
          hasAdminRights: false,
          serversOnNetwork: ["r2"],
        }),
        makeNode("auth-grid", {
          depth: 2,
          ip: "10.11.1.11",
          hasAdminRights: true,
          serversOnNetwork: ["r2"],
        }),
        makeNode("frozen-grid", {
          depth: 2,
          ip: "10.11.1.12",
          maxRam: 0,
          hasAdminRights: false,
          serversOnNetwork: ["r2"],
        }),
        makeNode("neg-depth", {
          depth: -1,
          ip: "10.11.1.13",
          maxRam: 32,
          hasAdminRights: false,
          serversOnNetwork: ["r2"],
        }),
        makeNode("uncovered-grid", {
          depth: 3,
          ip: "10.11.1.14",
          hasAdminRights: false,
          serversOnNetwork: [],
        }),
        makeNode("n00dles", { isDarknet: false, depth: -1, ip: "10.11.1.99", serversOnNetwork: ["r2"] }),
        ...allLabs.map((labHost, idx) =>
          makeNode(labHost, {
            depth: 7, // Mutated depth >= 0 & isStationary=false MUST STILL be excluded!
            ip: `10.11.2.${idx + 1}`,
            maxRam: 128,
            isStationary: false,
            hasAdminRights: false,
            serversOnNetwork: ["r2"],
          }),
        ),
      ]);

      // 1. Flag OFF -> exact neutral
      expect(computeDarknetRelayAuthBonusInGraph(graph, "unauth-grid")).toStrictEqual({
        active: false,
        relayHops: 0,
        relayBackboneSize: 0,
        xpMult: 1,
        cacheChanceMult: 1,
        backdoorReliefMult: 1,
      });

      // 2. Flag ON -> exact depth 2 & backbone 2 formulas
      setDarknetFlag("darknetRelayAuthBonus", true);
      const sat2 = 1 - 1 / (1 + 0.35 * 2);
      const expectedXp2 = Math.min(1.35, 1 + 0.35 * sat2);
      const expectedCache2 = Math.min(1.5, 1 + 0.5 * sat2);
      const expectedRelief2 = Math.max(0.5, 1 - 0.5 * sat2);

      // Both unauthenticated AND authenticated active grid targets receive full per-target + network-wide bonus (hostname & IP parity)
      const unauthBonus = computeDarknetRelayAuthBonusInGraph(graph, "unauth-grid");
      const unauthByIp = computeDarknetRelayAuthBonusInGraph(graph, "10.11.1.10");
      const authBonus = computeDarknetRelayAuthBonusInGraph(graph, "auth-grid");
      expect(unauthBonus).toStrictEqual({
        active: true,
        relayHops: 2,
        relayBackboneSize: 2,
        xpMult: expectedXp2,
        cacheChanceMult: expectedCache2,
        backdoorReliefMult: expectedRelief2,
      });
      expect(unauthByIp).toStrictEqual(unauthBonus);
      expect(authBonus).toStrictEqual(unauthBonus);

      // Omitted target -> network-wide relief only (relayHops=0, xpMult=1, cacheChanceMult=1)
      expect(computeDarknetRelayAuthBonusInGraph(graph)).toStrictEqual({
        active: true,
        relayHops: 0,
        relayBackboneSize: 2,
        xpMult: 1,
        cacheChanceMult: 1,
        backdoorReliefMult: expectedRelief2,
      });

      // Excluded per-target hosts (darkweb, all 8 Labs, frozen, depth < 0, uncovered, non-darknet, unknown)
      // get neutral per-target xpMult/cacheChanceMult while preserving active: true & network-wide backdoorReliefMult
      for (const exemptHost of [
        SpecialServers.DarkWeb,
        ...allLabs,
        "frozen-grid",
        "neg-depth",
        "uncovered-grid",
        "n00dles",
        "nonexistent",
      ]) {
        expect(computeDarknetRelayAuthBonusInGraph(graph, exemptHost)).toStrictEqual({
          active: true,
          relayHops: 0,
          relayBackboneSize: 2,
          xpMult: 1,
          cacheChanceMult: 1,
          backdoorReliefMult: expectedRelief2,
        });
      }

      // Empty graph -> inactive neutral even with Flag ON
      expect(computeDarknetRelayAuthBonusInGraph(new Map(), "unauth-grid")).toStrictEqual({
        active: false,
        relayHops: 0,
        relayBackboneSize: 0,
        xpMult: 1,
        cacheChanceMult: 1,
        backdoorReliefMult: 1,
      });

      // Permutation invariance & Object.freeze non-mutation
      const reversed = makeGraph([...graph.values()].reverse());
      expect(computeDarknetRelayAuthBonusInGraph(reversed, "unauth-grid")).toStrictEqual(unauthBonus);

      // Exact attenuation formulas, strict monotonicity, and asymptotic hard caps across depths 0, 1, 2, 3, 1000
      const buildChainGraph = (chainLen: number): Map<string, DarknetTopologyNode> => {
        const nodes: DarknetTopologyNode[] = [
          makeNode(SpecialServers.DarkWeb, {
            depth: -1,
            ip: "10.12.0.1",
            isStationary: true,
            serversOnNetwork: chainLen > 0 ? ["c-1"] : [],
          }),
        ];
        for (let i = 1; i <= chainLen; i++) {
          const prev = i === 1 ? SpecialServers.DarkWeb : `c-${i - 1}`;
          const next = i < chainLen ? `c-${i + 1}` : "c-target";
          nodes.push(
            makeNode(`c-${i}`, {
              depth: i,
              ip: `10.12.${Math.floor(i / 250) + 1}.${(i % 250) + 1}`,
              hasStasisLink: true,
              backdoorInstalled: true,
              serversOnNetwork: [prev, next],
            }),
          );
        }
        nodes.push(
          makeNode("c-target", {
            depth: chainLen + 1,
            ip: "10.12.250.1",
            hasAdminRights: false,
            serversOnNetwork: chainLen > 0 ? [`c-${chainLen}`] : [],
          }),
        );
        return makeGraph(nodes);
      };

      const depthsToCheck = [0, 1, 2, 3, 1000];
      let prevXp = 0;
      let prevCache = 0;
      let prevRelief = 2;
      for (const d of depthsToCheck) {
        const res = computeDarknetRelayAuthBonusInGraph(buildChainGraph(d), "c-target");
        const sat = d > 0 ? 1 - 1 / (1 + 0.35 * d) : 0;
        const expXp = d > 0 ? Math.min(1.35, 1 + 0.35 * sat) : 1;
        const expCache = d > 0 ? Math.min(1.5, 1 + 0.5 * sat) : 1;
        const expRelief = d > 0 ? Math.max(0.5, 1 - 0.5 * sat) : 1;
        expect(res.active).toBe(d > 0);
        expect(res.relayHops).toBe(d);
        expect(res.relayBackboneSize).toBe(d);
        expect(res.xpMult).toBeCloseTo(expXp, 12);
        expect(res.cacheChanceMult).toBeCloseTo(expCache, 12);
        expect(res.backdoorReliefMult).toBeCloseTo(expRelief, 12);
        expect(res.xpMult).toBeGreaterThanOrEqual(1);
        expect(res.xpMult).toBeLessThanOrEqual(1.35);
        expect(res.cacheChanceMult).toBeGreaterThanOrEqual(1);
        expect(res.cacheChanceMult).toBeLessThanOrEqual(1.5);
        expect(res.backdoorReliefMult).toBeGreaterThanOrEqual(0.5);
        expect(res.backdoorReliefMult).toBeLessThanOrEqual(1);
        expect(res.xpMult).toBeGreaterThan(prevXp);
        expect(res.cacheChanceMult).toBeGreaterThan(prevCache);
        expect(res.backdoorReliefMult).toBeLessThan(prevRelief);
        prevXp = res.xpMult;
        prevCache = res.cacheChanceMult;
        prevRelief = res.backdoorReliefMult;
      }

      // 3. Formatter exact text & anti-+0.0% / NaN / inactive / depth=0 guards
      const sat1 = 1 - 1 / 1.35;
      expect(
        formatDarknetRelayAuthDetail({
          active: true,
          relayHops: 1,
          relayBackboneSize: 1,
          xpMult: 1 + 0.35 * sat1,
          cacheChanceMult: 1 + 0.5 * sat1,
          backdoorReliefMult: 1 - 0.5 * sat1,
        }),
      ).toStrictEqual("Relay Breach Synergy: depth 1 (+9.1% auth XP, +13.0% breach cache)");

      const invalidBonuses: DarknetRelayAuthBonus[] = [
        {
          active: false,
          relayHops: 2,
          relayBackboneSize: 2,
          xpMult: 1.2,
          cacheChanceMult: 1.3,
          backdoorReliefMult: 0.7,
        },
        {
          active: true,
          relayHops: 0,
          relayBackboneSize: 2,
          xpMult: 1.2,
          cacheChanceMult: 1.3,
          backdoorReliefMult: 0.7,
        },
        {
          active: true,
          relayHops: 1.5,
          relayBackboneSize: 2,
          xpMult: 1.2,
          cacheChanceMult: 1.3,
          backdoorReliefMult: 0.7,
        },
        { active: true, relayHops: 2, relayBackboneSize: 2, xpMult: 1, cacheChanceMult: 1.3, backdoorReliefMult: 0.7 },
        { active: true, relayHops: 2, relayBackboneSize: 2, xpMult: 1.2, cacheChanceMult: 1, backdoorReliefMult: 0.7 },
        {
          active: true,
          relayHops: 2,
          relayBackboneSize: 2,
          xpMult: 1.0001,
          cacheChanceMult: 1.2,
          backdoorReliefMult: 0.7,
        },
        {
          active: true,
          relayHops: 2,
          relayBackboneSize: 2,
          xpMult: 1.2,
          cacheChanceMult: 1.0001,
          backdoorReliefMult: 0.7,
        },
        {
          active: true,
          relayHops: 2,
          relayBackboneSize: 2,
          xpMult: Number.NaN,
          cacheChanceMult: 1.2,
          backdoorReliefMult: 0.7,
        },
        {
          active: true,
          relayHops: 2,
          relayBackboneSize: 2,
          xpMult: 1.2,
          cacheChanceMult: Number.POSITIVE_INFINITY,
          backdoorReliefMult: 0.7,
        },
      ];
      for (const bad of invalidBonuses) {
        expect(formatDarknetRelayAuthDetail(bad)).toBeNull();
      }
    });

    test("computeDarknetRelayStatusInGraph matches computeDarknetRelayAuthBonusInGraph bit-for-bit across all 43 fields and returns O(1) neutral when all 11 flags are OFF", () => {
      const { r1, r2, unauthTarget, isolated } = setupDeterministicChain();

      // 1. All 11 flags OFF -> 0 GetAllServers scans and exact neutral authBonus fields
      const scanSpy = jest.spyOn(AllServersModule, "GetAllServers");
      const neutralStatus = darknetNetworkUtils.computeDarknetRelayStatus(unauthTarget.hostname);
      expect(scanSpy).not.toHaveBeenCalled();
      expect(Object.keys(neutralStatus)).toHaveLength(43);
      expect(neutralStatus.authBonusActive).toBe(false);
      expect(neutralStatus.authRelayHops).toBe(0);
      expect(neutralStatus.authXpMult).toBe(1);
      expect(neutralStatus.authCacheChanceMult).toBe(1);
      expect(neutralStatus.authBackdoorReliefMult).toBe(1);
      scanSpy.mockRestore();

      // 2. darknetRelayAuthBonus ON -> bit-for-bit Object.is parity on covered, isolated, darkweb, Lab, and non-darknet hosts
      setDarknetFlag("darknetRelayAuthBonus", true);
      const lab = getLabyrinthDetails().lab;
      if (lab) {
        connectServers(r2, lab);
      }
      const nodeMap = darknetNetworkUtils.buildDarknetTopologyNodeMap();
      const testHosts = [
        unauthTarget.hostname,
        unauthTarget.ip,
        r1.hostname,
        isolated.hostname,
        SpecialServers.DarkWeb,
        ...(lab ? [lab.hostname] : []),
        "n00dles",
      ];

      for (const host of testHosts) {
        const direct = computeDarknetRelayAuthBonusInGraph(nodeMap, host);
        const status = computeDarknetRelayStatusInGraph(nodeMap, host);
        expect(Object.is(status.authBonusActive, direct.active)).toBe(true);
        expect(Object.is(status.authRelayHops, direct.relayHops)).toBe(true);
        expect(Object.is(status.authXpMult, direct.xpMult)).toBe(true);
        expect(Object.is(status.authCacheChanceMult, direct.cacheChanceMult)).toBe(true);
        expect(Object.is(status.authBackdoorReliefMult, direct.backdoorReliefMult)).toBe(true);
      }

      // Combined with darknetSignalRelay & darknetRelayLabyrinthBoost -> zero interference
      setDarknetFlag("darknetSignalRelay", true);
      setDarknetFlag("darknetRelayLabyrinthBoost", true);
      const combined = computeDarknetRelayStatusInGraph(nodeMap, unauthTarget.hostname);
      const directAuth = computeDarknetRelayAuthBonusInGraph(nodeMap, unauthTarget.hostname);
      expect(combined.signalRelayActive).toBe(true);
      expect(combined.authBonusActive).toBe(true);
      expect(Object.is(combined.authXpMult, directAuth.xpMult)).toBe(true);
      expect(Object.is(combined.authCacheChanceMult, directAuth.cacheChanceMult)).toBe(true);
      expect(Object.is(combined.authBackdoorReliefMult, directAuth.backdoorReliefMult)).toBe(true);
    });
  });

  describe("Live engine hooks (handleSuccessfulAuth, handleFailedAuth, getBackdoorAuthTimeDebuff)", () => {
    test("boosts Cha XP on failed & successful auth, boosts first-breach cache spawn threshold, keeps calculatePasswordAttemptChaGain vanilla, and guards overflow/exempt servers", () => {
      const { r2, unauthTarget, authTarget, isolated } = setupDeterministicChain();
      const authBonusSpy = jest.spyOn(darknetNetworkUtils, "computeDarknetRelayAuthBonus");
      const chaSpy = jest.spyOn(Player, "gainCharismaExp");

      // 1. Flag OFF -> 0 calls to computeDarknetRelayAuthBonus, exact vanilla Cha XP
      const baseFailXp = calculatePasswordAttemptChaGain(unauthTarget, 3, false);
      expect(baseFailXp).toBeGreaterThan(0);
      handleFailedAuth(unauthTarget, 3);
      expect(authBonusSpy).not.toHaveBeenCalled();
      expect(chaSpy).toHaveBeenLastCalledWith(baseFailXp);

      // Flag OFF first-breach cache threshold check: roll strictly between baseChance and boostedChance -> NO cache spawned
      const baseChance = 0.1 * 1.05 ** unauthTarget.difficulty;
      const sat2 = 1 - 1 / (1 + 0.35 * 2);
      const expectedXpMult = Math.min(1.35, 1 + 0.35 * sat2);
      const expectedCacheMult = Math.min(1.5, 1 + 0.5 * sat2);
      const midpointRoll = baseChance * ((1 + expectedCacheMult) / 2);

      // Keep addClue silent (random=0.99 for clue rolls, midpointRoll for cache roll!)
      // Check handleSuccessfulAuth with Flag OFF on isolated first-breach server
      isolated.difficulty = unauthTarget.difficulty;
      isolated.caches = [];
      const randSpy = jest.spyOn(Math, "random").mockReturnValue(midpointRoll);
      const baseSuccessXpIsolated = calculatePasswordAttemptChaGain(isolated, 2, true);
      handleSuccessfulAuth(isolated, 2, 101);
      expect(authBonusSpy).not.toHaveBeenCalled();
      expect(chaSpy).toHaveBeenLastCalledWith(baseSuccessXpIsolated);
      expect(isolated.caches.length).toBe(0);

      // 2. Flag ON -> calculatePasswordAttemptChaGain itself MUST stay 100% vanilla!
      setDarknetFlag("darknetRelayAuthBonus", true);
      expect(calculatePasswordAttemptChaGain(unauthTarget, 3, false)).toBe(baseFailXp);

      // handleFailedAuth boosts Cha XP by exact xpMult
      handleFailedAuth(unauthTarget, 3);
      expect(chaSpy).toHaveBeenLastCalledWith(baseFailXp * expectedXpMult);

      // handleSuccessfulAuth on covered unauthTarget: boosts BOTH Cha XP AND first-breach cache spawn threshold!
      const baseSuccessXp = calculatePasswordAttemptChaGain(unauthTarget, 2, true);
      unauthTarget.caches = [];
      randSpy.mockReturnValue(midpointRoll);
      handleSuccessfulAuth(unauthTarget, 2, 102);
      expect(chaSpy).toHaveBeenLastCalledWith(baseSuccessXp * expectedXpMult);
      expect(unauthTarget.caches.length).toBe(1);

      // High-difficulty cap check: final first-breach cache spawn probability MUST stay capped <= 1.0
      unauthTarget.hasAdminRights = false;
      unauthTarget.difficulty = 45; // baseChance ≈ 0.8985, boosted ≈ 1.083 -> clamped strictly to 1.0!
      unauthTarget.caches = [];
      randSpy.mockReturnValue(1.0);
      handleSuccessfulAuth(unauthTarget, 1, 104);
      expect(unauthTarget.caches.length).toBe(0);

      unauthTarget.hasAdminRights = false;
      unauthTarget.caches = [];
      randSpy.mockReturnValue(0.999);
      handleSuccessfulAuth(unauthTarget, 1, 105);
      expect(unauthTarget.caches.length).toBe(1);
      unauthTarget.difficulty = 5;

      // Second auth on already-authenticated covered target still boosts Cha XP (without adding another first-breach cache)
      const prevCacheCount = authTarget.caches.length;
      const baseReauthXp = calculatePasswordAttemptChaGain(authTarget, 2, true);
      handleSuccessfulAuth(authTarget, 2, 103);
      expect(chaSpy).toHaveBeenLastCalledWith(baseReauthXp * expectedXpMult);
      expect(authTarget.caches.length).toBe(prevCacheCount);

      // Exempt servers (Labyrinth & frozen): stay exact vanilla XP & 0 calls for frozen
      const lab = getLabyrinthDetails().lab;
      if (lab) {
        connectServers(r2, lab);
        const labFailXp = calculatePasswordAttemptChaGain(lab, 2, false);
        handleFailedAuth(lab, 2);
        expect(chaSpy).toHaveBeenLastCalledWith(labFailXp);
      }

      // Overflow guard: finite positive baseXp whose baseXp * xpMult overflows to Infinity falls back safely to finite baseXp
      const unitXp10 = calculatePasswordAttemptChaGain(authTarget, 10, false);
      expect(unitXp10).toBeGreaterThan(1);
      Player.mults.charisma_exp = (Number.MAX_VALUE * 0.95) / unitXp10;
      const hugeBaseXp = calculatePasswordAttemptChaGain(authTarget, 10, false);
      expect(hugeBaseXp).toBeGreaterThan(0);
      expect(Number.isFinite(hugeBaseXp)).toBe(true);
      expect(Number.isFinite(hugeBaseXp * expectedXpMult)).toBe(false);
      handleFailedAuth(authTarget, 10);
      expect(chaSpy).toHaveBeenLastCalledWith(hugeBaseXp);
      Player.mults.charisma_exp = 1;
      randSpy.mockRestore();
    });

    test("getBackdoorAuthTimeDebuff relieves surplus backdoor slowdown when Flag ON, skips BFS on OFF or 0 surplus, and reverts on chain break", () => {
      const { r1, r2 } = setupDeterministicChain();
      const movable = darknetNetworkUtils
        .getAllMovableDarknetServers()
        .filter((s) => s.hostname !== r1.hostname && s.hostname !== r2.hostname);
      expect(movable.length).toBeGreaterThanOrEqual(6);

      // 1. Zero surplus (only 1 non-stasis backdoor = r2 <= safeBackdoors >= 2): debuff === 1, 0 calls even when Flag ON!
      setDarknetFlag("darknetRelayAuthBonus", true);
      const authBonusSpy = jest.spyOn(darknetNetworkUtils, "computeDarknetRelayAuthBonus");
      expect(getBackdoorAuthTimeDebuff()).toBe(1);
      expect(authBonusSpy).not.toHaveBeenCalled();

      // 2. Create positive backdoor surplus (backdoor 6 extra movable servers; set maxRam = 0 so
      // random populateDarknet() edges to darknet-gate cannot form an accidental secondary relay chain
      // when r1.maxRam = 0 is tested below).
      for (const srv of movable.slice(0, 6)) {
        srv.hasAdminRights = true;
        srv.backdoorInstalled = true;
        srv.hasStasisLink = false;
        srv.maxRam = 0;
      }

      // Flag OFF -> exact vanilla debuff > 1, 0 calls to computeDarknetRelayAuthBonus
      setDarknetFlag("darknetRelayAuthBonus", false);
      const vanillaDebuff = getBackdoorAuthTimeDebuff();
      expect(vanillaDebuff).toBeGreaterThan(1.2);
      expect(authBonusSpy).not.toHaveBeenCalled();

      // Flag ON -> strictly relieved (>= 1 and < vanillaDebuff), matching exact 1.07 ** (surplus * backdoorReliefMult)
      setDarknetFlag("darknetRelayAuthBonus", true);
      const relievedDebuff = getBackdoorAuthTimeDebuff();
      const bonus = darknetNetworkUtils.computeDarknetRelayAuthBonus();
      expect(bonus.active).toBe(true);
      expect(bonus.backdoorReliefMult).toBeGreaterThanOrEqual(0.5);
      expect(bonus.backdoorReliefMult).toBeLessThan(1);
      expect(relievedDebuff).toBeGreaterThanOrEqual(1);
      expect(relievedDebuff).toBeLessThan(vanillaDebuff);

      const surplus = Math.log(vanillaDebuff) / Math.log(1.07);
      expect(relievedDebuff).toBeCloseTo(1.07 ** (surplus * bonus.backdoorReliefMult), 10);

      // 3. Freezing r1 collapses backbone -> immediately reverts to exact vanillaDebuff
      r1.maxRam = 0;
      expect(getBackdoorAuthTimeDebuff()).toBeCloseTo(vanillaDebuff, 10);
    });
  });

  describe("ServerDetailsModal (unauth + auth + 0 5Hz recomputes) & DarknetDev 14th live switch", () => {
    test("renders Relay Breach Synergy on BOTH unauthenticated and authenticated covered grid targets, hides when OFF or exempt, caches across 5Hz ticks, and syncs live via DarknetDev 14th switch", () => {
      const { r2, unauthTarget, authTarget } = setupDeterministicChain();
      const saveBefore = JSON.stringify(getDarkNetSave());

      // 1. Flag OFF on unauthenticated covered target -> no Relay Breach Synergy line
      const hostOff = renderInTheme(
        React.createElement(ServerDetailsModal, {
          open: true,
          onClose: jest.fn(),
          server: unauthTarget,
          classes: {},
        }),
      );
      expect(document.body.textContent).not.toContain("Relay Breach Synergy:");
      act(() => {
        ReactDOM.unmountComponentAtNode(hostOff);
      });
      hostOff.remove();
      mountedContainers.pop();

      // 2. Flag ON on UNAUTHENTICATED covered target -> renders Relay Breach Synergy & 0 5Hz idle recomputes!
      setDarknetFlag("darknetRelayAuthBonus", true);
      const authBonusSpy = jest.spyOn(darknetNetworkUtils, "computeDarknetRelayAuthBonus");
      const hostUnauth = renderInTheme(
        React.createElement(ServerDetailsModal, {
          open: true,
          onClose: jest.fn(),
          server: unauthTarget,
          classes: {},
        }),
      );
      expect(document.body.textContent).toContain("Relay Breach Synergy: depth 2");
      expect(authBonusSpy).toHaveBeenCalledTimes(1);

      // 10 GameCycleEvents (5Hz) ticks MUST trigger 0 extra topology/bonus recomputes!
      authBonusSpy.mockClear();
      for (let i = 0; i < 10; i++) {
        act(() => {
          GameCycleEvents.emit();
        });
      }
      expect(authBonusSpy).not.toHaveBeenCalled();

      act(() => {
        ReactDOM.unmountComponentAtNode(hostUnauth);
      });
      hostUnauth.remove();
      mountedContainers.pop();

      // 3. Flag ON on AUTHENTICATED covered target -> renders Relay Breach Synergy!
      const hostAuth = renderInTheme(
        React.createElement(ServerDetailsModal, {
          open: true,
          onClose: jest.fn(),
          server: authTarget,
          classes: {},
        }),
      );
      expect(document.body.textContent).toContain("Relay Breach Synergy: depth 2");
      act(() => {
        ReactDOM.unmountComponentAtNode(hostAuth);
      });
      hostAuth.remove();
      mountedContainers.pop();

      // 4. Flag ON on exempt targets (darkweb, Labyrinth, frozen) -> hidden!
      const darkweb = getDarknetServerOrThrow(SpecialServers.DarkWeb);
      const lab = getLabyrinthDetails().lab;
      if (lab) {
        connectServers(r2, lab);
      }
      authTarget.maxRam = 0; // frozen
      for (const exempt of [darkweb, authTarget, ...(lab ? [lab] : [])]) {
        const hostExempt = renderInTheme(
          React.createElement(ServerDetailsModal, {
            open: true,
            onClose: jest.fn(),
            server: exempt,
            classes: {},
          }),
        );
        expect(document.body.textContent).not.toContain("Relay Breach Synergy:");
        act(() => {
          ReactDOM.unmountComponentAtNode(hostExempt);
        });
        hostExempt.remove();
        mountedContainers.pop();
      }

      // 5. DarknetDev 14th live switch: OFF -> ON -> OFF with DarknetEvents notification & 0 save drift
      resetDarknetFlags();
      const autoExpandValue = { data: { DEVMENU_DarknetDev: true }, set: jest.fn() };
      const devHost = renderInTheme(
        React.createElement(AutoExpandContext.Provider, { value: autoExpandValue }, React.createElement(DarknetDev)),
      );
      expect(devHost.textContent).toContain("Experimental: Relay Breach Synergy");
      const checkboxes = Array.from(devHost.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'));
      expect(checkboxes.length).toStrictEqual(14);
      const authCheckbox = checkboxes[13];
      expect(authCheckbox.checked).toBe(false);
      expect(isDarknetFlagEnabled("darknetRelayAuthBonus")).toBe(false);

      const listener = jest.fn();
      const unsub = DarknetEvents.subscribe(listener);
      try {
        act(() => {
          authCheckbox.click();
        });
        expect(isDarknetFlagEnabled("darknetRelayAuthBonus")).toBe(true);
        expect(authCheckbox.checked).toBe(true);
        expect(listener).toHaveBeenCalledTimes(1);
        expect(JSON.stringify(getDarkNetSave())).toBe(saveBefore);

        act(() => {
          authCheckbox.click();
        });
        expect(isDarknetFlagEnabled("darknetRelayAuthBonus")).toBe(false);
        expect(authCheckbox.checked).toBe(false);
        expect(listener).toHaveBeenCalledTimes(2);
      } finally {
        unsub();
      }
    });
  });
});
