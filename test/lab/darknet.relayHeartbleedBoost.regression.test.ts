import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { createTheme, ThemeProvider } from "@mui/material/styles";
import type {} from "../../src/Themes/ui/Theme";

import { CompletedProgramName } from "@enums";
import type { DarknetRelayStatus } from "@nsdefs";
import { Player } from "@player";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { isDarknetFlagEnabled, resetDarknetFlags, setDarknetFlag } from "../../src/DarkNet/DarknetFeatureFlags";
import { ResponseCodeEnum } from "../../src/DarkNet/Enums";
import {
  calculateAuthenticationTime,
  getDarkscapeNavigator,
  getHeartbleedDuration,
  getHeartbleedLogCaptureCount,
} from "../../src/DarkNet/effects/effects";
import { getLabyrinthDetails } from "../../src/DarkNet/effects/labyrinth";
import { getDarkNetSave } from "../../src/DarkNet/effects/SaveLoad";
import {
  DarknetEvents,
  DarknetState,
  getServerState,
  hasUsedHeartbleed,
  notifyDarknetStateChanged,
  prestigeDarknetState,
} from "../../src/DarkNet/models/DarknetStateStore";
import { ServerDetailsModal } from "../../src/DarkNet/ui/ServerDetailsModal";
import { addCacheToServer } from "../../src/DarkNet/utils/darknetCacheUtils";
import * as darknetNetworkUtils from "../../src/DarkNet/utils/darknetNetworkUtils";
import {
  computeDarknetRelayHeartbleedBonusInGraph,
  computeDarknetRelayStatusInGraph,
  formatDarknetRelayHeartbleedDetail,
  type DarknetRelayHeartbleedBonus,
  type DarknetTopologyNode,
} from "../../src/DarkNet/utils/darknetPathfinding";
import { getDarknetServerOrThrow } from "../../src/DarkNet/utils/darknetServerUtils";
import { DarknetDev } from "../../src/DevMenu/ui/DarknetDev";
import { GameCycleEvents } from "../../src/GameCycleEvents";
import { helpers } from "../../src/Netscript/NetscriptHelpers";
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

function buildLinearChainGraph(chainLength: number): Map<string, DarknetTopologyNode> {
  const nodes = new Map<string, DarknetTopologyNode>();
  const darkwebNeighbors = chainLength > 0 ? ["anchor-1"] : [];
  nodes.set(
    SpecialServers.DarkWeb,
    makeNode(SpecialServers.DarkWeb, {
      ip: "10.0.0.1",
      depth: -1,
      maxRam: 16,
      isStationary: true,
      serversOnNetwork: darkwebNeighbors,
    }),
  );
  for (let i = 1; i <= chainLength; i++) {
    const prev = i === 1 ? SpecialServers.DarkWeb : `anchor-${i - 1}`;
    const next = i < chainLength ? `anchor-${i + 1}` : "leaf";
    nodes.set(
      `anchor-${i}`,
      makeNode(`anchor-${i}`, {
        ip: `10.0.1.${i}`,
        depth: i - 1,
        hasStasisLink: i % 2 === 1,
        backdoorInstalled: i % 2 === 0,
        serversOnNetwork: [prev, next],
      }),
    );
  }
  nodes.set(
    "leaf",
    makeNode("leaf", {
      ip: "10.0.2.99",
      depth: chainLength,
      serversOnNetwork: chainLength > 0 ? [`anchor-${chainLength}`] : [],
    }),
  );
  nodes.set(
    "isolated",
    makeNode("isolated", {
      ip: "10.0.2.200",
      depth: 2,
      serversOnNetwork: [],
    }),
  );
  return nodes;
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

function seedDeterministicServerLogs(server: DarknetServer, count: number): void {
  server.logTrafficInterval = 600;
  const state = getServerState(server.hostname);
  state.lastLogTime = new Date(Date.now());
  state.serverLogs = Array.from({ length: count }, (_, idx) => ({
    message: `heartbleed-entry-${idx + 1}`,
    pid: -1,
  }));
}

function setupDeterministicRelayChain(): {
  r1: DarknetServer;
  r2: DarknetServer;
  r3: DarknetServer;
  leaf: DarknetServer;
  deepLeaf: DarknetServer;
  isolated: DarknetServer;
} {
  for (const server of darknetNetworkUtils.getAllDarknetServers()) {
    if (server.hostname === SpecialServers.DarkWeb) {
      continue;
    }
    server.hasStasisLink = false;
    server.backdoorInstalled = false;
    server.hasAdminRights = false;
  }

  const r1Host = getFirstDarknetServerAdjacentToDarkWeb();
  const r1 = getDarknetServerOrThrow(r1Host);
  const movable = darknetNetworkUtils.getAllMovableDarknetServers().filter((s) => s.hostname !== r1.hostname);
  expect(movable.length).toBeGreaterThanOrEqual(5);
  const [r2, r3, leaf, deepLeaf, isolated] = movable;

  isolateServers([r2, r3, leaf, deepLeaf, isolated]);

  r1.maxRam = 32;
  r1.hasAdminRights = true;
  r1.hasStasisLink = true;

  r2.maxRam = 32;
  r2.hasAdminRights = true;
  r2.backdoorInstalled = true;

  r3.maxRam = 32;
  r3.hasAdminRights = true;
  r3.backdoorInstalled = true;

  leaf.maxRam = 32;
  leaf.hasAdminRights = true;
  leaf.isStationary = false;
  leaf.hasStasisLink = false;
  leaf.backdoorInstalled = false;
  leaf.depth = 1;
  leaf.difficulty = 5;
  leaf.requiredCharismaSkill = 10;

  deepLeaf.maxRam = 32;
  deepLeaf.hasAdminRights = true;
  deepLeaf.isStationary = false;
  deepLeaf.hasStasisLink = false;
  deepLeaf.backdoorInstalled = false;
  deepLeaf.depth = 2;
  deepLeaf.difficulty = 5;
  deepLeaf.requiredCharismaSkill = 10;

  isolated.maxRam = 32;
  isolated.hasAdminRights = true;
  isolated.isStationary = false;
  isolated.hasStasisLink = false;
  isolated.backdoorInstalled = false;
  isolated.depth = 1;
  isolated.difficulty = 5;
  isolated.requiredCharismaSkill = 10;

  // darkweb <-> r1 (depth 1) <-> r2 (depth 2) <-> leaf (hops 2)
  //                                        \-> r3 (depth 3) <-> deepLeaf (hops 3)
  connectServers(r1, r2);
  connectServers(r2, leaf);
  connectServers(r2, r3);
  connectServers(r3, deepLeaf);

  return { r1, r2, r3, leaf, deepLeaf, isolated };
}

describe("Darknet PR-D17 — Relay Heartbleed Synergy (darknetRelayHeartbleedBoost)", () => {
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
    Player.mults.charisma_exp = 1;
    Player.exp.charisma = 0;
    Player.gainCharismaExp(1e6);
  });

  afterEach(() => {
    while (mountedContainers.length > 0) {
      const container = mountedContainers.pop();
      if (container) {
        act(() => {
          ReactDOM.unmountComponentAtNode(container);
        });
        container.remove();
      }
    }
    DarknetState.mutationLock?.();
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

  describe("Pure Layer-1 graph math & adversarial formatter", () => {
    test("Flag OFF returns exact neutral in O(1); Flag ON is monotonic, bounded [0.75, 1.0), grants +1/+2 bonusLogs, resolves IP, enforces isHeartbleedRelayTarget, and matches computeDarknetRelayStatusInGraph Object.is across all 31 fields", () => {
      const graph3 = buildLinearChainGraph(3);

      // Flag OFF -> neutral even on active 3-hop chain
      expect(computeDarknetRelayHeartbleedBonusInGraph(graph3, "leaf")).toStrictEqual({
        active: false,
        relayHops: 0,
        speedMult: 1,
        bonusLogs: 0,
      });

      setDarknetFlag("darknetRelayHeartbleedBoost", true);

      // Monotonicity & strict bounds across depths 1..20
      let prevSpeed = 1;
      for (const depth of [1, 2, 3, 5, 10, 20]) {
        const g = buildLinearChainGraph(depth);
        const bonus = computeDarknetRelayHeartbleedBonusInGraph(g, "leaf");
        const expectedSat = 1 - 1 / (1 + 0.35 * depth);
        const expectedSpeed = Math.max(0.75, 1 - 0.25 * expectedSat);
        const expectedBonusLogs = depth >= 3 ? 2 : 1;

        expect(bonus.active).toStrictEqual(true);
        expect(bonus.relayHops).toStrictEqual(depth);
        expect(bonus.speedMult).toStrictEqual(expectedSpeed);
        expect(bonus.bonusLogs).toStrictEqual(expectedBonusLogs);
        expect(bonus.speedMult).toBeGreaterThanOrEqual(0.75);
        expect(bonus.speedMult).toBeLessThan(prevSpeed);

        // IP resolution matches hostname bit-for-bit
        expect(computeDarknetRelayHeartbleedBonusInGraph(g, "10.0.2.99")).toStrictEqual(bonus);

        // Unified 31-field status aggregator matches standalone helper Object.is
        const status = computeDarknetRelayStatusInGraph(g, "leaf");
        expect(Object.keys(status).length).toStrictEqual(43);
        expect(Object.is(status.heartbleedBoostActive, bonus.active)).toStrictEqual(true);
        expect(Object.is(status.heartbleedRelayHops, bonus.relayHops)).toStrictEqual(true);
        expect(Object.is(status.heartbleedSpeedMult, bonus.speedMult)).toStrictEqual(true);
        expect(Object.is(status.heartbleedBonusLogs, bonus.bonusLogs)).toStrictEqual(true);

        prevSpeed = bonus.speedMult;
      }

      // Non-eligible targets (darkweb, Labyrinth depth=-1, frozen maxRam=0, non-darknet, isolated, unknown) return neutral
      const edgeGraph = buildLinearChainGraph(3);
      edgeGraph.set(
        "frozen-leaf",
        makeNode("frozen-leaf", {
          ip: "10.0.2.212",
          depth: 2,
          maxRam: 0,
          serversOnNetwork: ["anchor-1"],
        }),
      );
      edgeGraph.set(
        "n00dles",
        makeNode("n00dles", {
          ip: "10.0.2.213",
          isDarknet: false,
          depth: 1,
          maxRam: 16,
          serversOnNetwork: ["anchor-1"],
        }),
      );
      edgeGraph.set(
        "lab-connected",
        makeNode("lab-connected", {
          ip: "10.0.2.214",
          depth: -1,
          maxRam: 128,
          isStationary: true,
          serversOnNetwork: ["anchor-1"],
        }),
      );
      const mutatedLabHostnames: readonly string[] = [
        SpecialServers.NormalLab,
        SpecialServers.CruelLab,
        SpecialServers.MercilessLab,
        SpecialServers.UberLab,
        SpecialServers.EternalLab,
        SpecialServers.EndlessLab,
        SpecialServers.FinalLab,
        SpecialServers.BonusLab,
      ];
      const mutatedLabSet = new Set(mutatedLabHostnames);
      mutatedLabHostnames.forEach((labHost, idx) => {
        edgeGraph.set(
          labHost,
          makeNode(labHost, {
            ip: `10.0.3.${idx + 1}`,
            depth: 7,
            maxRam: 128,
            isStationary: false,
            hasStasisLink: false,
            serversOnNetwork: ["anchor-1"],
          }),
        );
      });
      const anchor1 = edgeGraph.get("anchor-1");
      if (anchor1) {
        edgeGraph.set("anchor-1", {
          ...anchor1,
          serversOnNetwork: [
            ...anchor1.serversOnNetwork,
            "frozen-leaf",
            "n00dles",
            "lab-connected",
            ...mutatedLabHostnames,
          ],
        });
      }

      setDarknetFlag("darknetSignalRelay", true);
      setDarknetFlag("darknetRelayCacheBoost", true);
      setDarknetFlag("darknetRelayPhishingBoost", true);
      setDarknetFlag("darknetRelayRamReallocBoost", true);
      setDarknetFlag("darknetRelayMigrationBoost", true);
      setDarknetFlag("darknetRelayStockPromoBoost", true);
      setDarknetFlag("darknetRelayStasisAccel", true);
      setDarknetFlag("darknetRelayHeartbleedBoost", true);

      for (const excluded of [
        SpecialServers.DarkWeb,
        "frozen-leaf",
        "n00dles",
        "lab-connected",
        ...mutatedLabHostnames,
        "isolated",
        "nonexistent",
      ]) {
        expect(computeDarknetRelayHeartbleedBonusInGraph(edgeGraph, excluded)).toStrictEqual({
          active: false,
          relayHops: 0,
          speedMult: 1,
          bonusLogs: 0,
        });
        const status = computeDarknetRelayStatusInGraph(edgeGraph, excluded);
        expect(status.heartbleedBoostActive).toStrictEqual(false);
        expect(status.heartbleedRelayHops).toStrictEqual(0);
        expect(status.heartbleedSpeedMult).toStrictEqual(1);
        expect(status.heartbleedBonusLogs).toStrictEqual(0);
        if (mutatedLabSet.has(excluded)) {
          expect(status.migrationBoostActive).toStrictEqual(false);
          expect(status.migrationRelayHops).toStrictEqual(0);
          expect(status.migrationSpeedMult).toStrictEqual(1);
          expect(status.migrationChargeMult).toStrictEqual(1);
        }
      }

      // Eligible runnable darknet grid nodes (anchor-1 & leaf) match Object.is
      for (const eligible of ["anchor-1", "leaf"]) {
        const standalone = computeDarknetRelayHeartbleedBonusInGraph(edgeGraph, eligible);
        const status = computeDarknetRelayStatusInGraph(edgeGraph, eligible);
        expect(standalone.active).toStrictEqual(true);
        expect(Object.is(status.heartbleedBoostActive, standalone.active)).toStrictEqual(true);
        expect(Object.is(status.heartbleedRelayHops, standalone.relayHops)).toStrictEqual(true);
        expect(Object.is(status.heartbleedSpeedMult, standalone.speedMult)).toStrictEqual(true);
        expect(Object.is(status.heartbleedBonusLogs, standalone.bonusLogs)).toStrictEqual(true);
      }

      // Frozen or unauthenticated middle anchor cuts downstream chain
      const frozenMid = buildLinearChainGraph(3);
      frozenMid.set("anchor-2", makeNode("anchor-2", { ...frozenMid.get("anchor-2"), maxRam: 0 }));
      expect(computeDarknetRelayHeartbleedBonusInGraph(frozenMid, "leaf")).toStrictEqual({
        active: false,
        relayHops: 0,
        speedMult: 1,
        bonusLogs: 0,
      });

      const unauthedMid = buildLinearChainGraph(3);
      unauthedMid.set("anchor-2", makeNode("anchor-2", { ...unauthedMid.get("anchor-2"), hasAdminRights: false }));
      expect(computeDarknetRelayHeartbleedBonusInGraph(unauthedMid, "leaf")).toStrictEqual({
        active: false,
        relayHops: 0,
        speedMult: 1,
        bonusLogs: 0,
      });
    });

    test("formatDarknetRelayHeartbleedDetail formats singular/plural log text, clamps extreme values, and rejects 22+ adversarial inputs including sub-0.05% rounding", () => {
      const sat1 = 1 - 1 / (1 + 0.35 * 1);
      expect(
        formatDarknetRelayHeartbleedDetail({
          active: true,
          relayHops: 1,
          speedMult: 1 - 0.25 * sat1,
          bonusLogs: 1,
        }),
      ).toStrictEqual("Relay Heartbleed Synergy: depth 1 (-6.5% time, +1 log)");

      const sat2 = 1 - 1 / (1 + 0.35 * 2);
      expect(
        formatDarknetRelayHeartbleedDetail({
          active: true,
          relayHops: 2,
          speedMult: 1 - 0.25 * sat2,
          bonusLogs: 1,
        }),
      ).toStrictEqual("Relay Heartbleed Synergy: depth 2 (-10.3% time, +1 log)");

      const sat3 = 1 - 1 / (1 + 0.35 * 3);
      expect(
        formatDarknetRelayHeartbleedDetail({
          active: true,
          relayHops: 3,
          speedMult: 1 - 0.25 * sat3,
          bonusLogs: 2,
        }),
      ).toStrictEqual("Relay Heartbleed Synergy: depth 3 (-12.8% time, +2 logs)");

      // Extreme valid bounds clamp cleanly to -25.0% and +2 logs
      expect(
        formatDarknetRelayHeartbleedDetail({
          active: true,
          relayHops: 8,
          speedMult: 0.4,
          bonusLogs: 9,
        }),
      ).toStrictEqual("Relay Heartbleed Synergy: depth 8 (-25.0% time, +2 logs)");

      const adversarialCases: DarknetRelayHeartbleedBonus[] = [
        { active: false, relayHops: 2, speedMult: 0.9, bonusLogs: 1 },
        { active: false, relayHops: 0, speedMult: 1, bonusLogs: 0 },
        { active: true, relayHops: 0, speedMult: 0.9, bonusLogs: 1 },
        { active: true, relayHops: -1, speedMult: 0.9, bonusLogs: 1 },
        { active: true, relayHops: 1.5, speedMult: 0.9, bonusLogs: 1 },
        { active: true, relayHops: Number.NaN, speedMult: 0.9, bonusLogs: 1 },
        { active: true, relayHops: Number.POSITIVE_INFINITY, speedMult: 0.9, bonusLogs: 1 },
        { active: true, relayHops: Number.NEGATIVE_INFINITY, speedMult: 0.9, bonusLogs: 1 },
        { active: true, relayHops: 2, speedMult: 1, bonusLogs: 1 },
        { active: true, relayHops: 2, speedMult: 1.01, bonusLogs: 1 },
        { active: true, relayHops: 2, speedMult: 0, bonusLogs: 1 },
        { active: true, relayHops: 2, speedMult: -0.2, bonusLogs: 1 },
        { active: true, relayHops: 2, speedMult: Number.NaN, bonusLogs: 1 },
        { active: true, relayHops: 2, speedMult: Number.POSITIVE_INFINITY, bonusLogs: 1 },
        { active: true, relayHops: 2, speedMult: Number.NEGATIVE_INFINITY, bonusLogs: 1 },
        { active: true, relayHops: 1, speedMult: 0.99999, bonusLogs: 1 },
        { active: true, relayHops: 2, speedMult: 0.9996, bonusLogs: 1 },
        { active: true, relayHops: 2, speedMult: 0.9, bonusLogs: 0 },
        { active: true, relayHops: 2, speedMult: 0.9, bonusLogs: -1 },
        { active: true, relayHops: 2, speedMult: 0.9, bonusLogs: 1.5 },
        { active: true, relayHops: 2, speedMult: 0.9, bonusLogs: Number.NaN },
        { active: true, relayHops: 2, speedMult: 0.9, bonusLogs: Number.POSITIVE_INFINITY },
        { active: true, relayHops: 2, speedMult: 0.9, bonusLogs: Number.NEGATIVE_INFINITY },
      ];
      for (const bad of adversarialCases) {
        expect(formatDarknetRelayHeartbleedDetail(bad)).toBeNull();
      }
    });
  });

  describe("Gameplay hooks (getHeartbleedDuration, getHeartbleedLogCaptureCount, ns.dnet.heartbleed, ns.dnet.getRelayStatus)", () => {
    test("getHeartbleedDuration and getHeartbleedLogCaptureCount enforce Flag OFF 0-scan parity, >= 200ms floor (never slower than vanilla), MAX_VALUE overflow cap, 200-log cap, and darkweb/Labyrinth/frozen immunity", () => {
      const { r1, leaf, deepLeaf } = setupDeterministicRelayChain();
      const darkwebServer = getDarknetServerOrThrow(SpecialServers.DarkWeb);

      const baseExtract1 = calculateAuthenticationTime(leaf, Player, 1) * 1.5;
      expect(baseExtract1).toBeGreaterThan(500);

      // 1. Flag OFF -> 0 relay topology scans (and 0 GetAllServers scans for log count), exact vanilla duration & exact requested log count
      const topoSpyOff = jest.spyOn(darknetNetworkUtils, "buildDarknetTopologyNodeMap");
      const bonusSpyOff = jest.spyOn(darknetNetworkUtils, "computeDarknetRelayHeartbleedBonus");
      const logCountScanSpyOff = jest.spyOn(AllServersModule, "GetAllServers");
      try {
        expect(getHeartbleedDuration(leaf, 1, 0)).toStrictEqual({ durationMs: baseExtract1, boosted: false });
        expect(getHeartbleedDuration(leaf, 1, 250)).toStrictEqual({ durationMs: baseExtract1 + 250, boosted: false });
        logCountScanSpyOff.mockClear();
        expect(getHeartbleedLogCaptureCount(leaf, 1)).toStrictEqual({ totalLogs: 1, bonusLogs: 0 });
        expect(getHeartbleedLogCaptureCount(deepLeaf, 5)).toStrictEqual({ totalLogs: 5, bonusLogs: 0 });
        expect(logCountScanSpyOff).not.toHaveBeenCalled();
        expect(topoSpyOff).not.toHaveBeenCalled();
        expect(bonusSpyOff).not.toHaveBeenCalled();
      } finally {
        logCountScanSpyOff.mockRestore();
        bonusSpyOff.mockRestore();
        topoSpyOff.mockRestore();
      }

      // 2. Flag ON -> depth 2 (`leaf`) & depth 3 (`deepLeaf`) acceleration + log counts
      setDarknetFlag("darknetRelayHeartbleedBoost", true);
      const leafBonus = darknetNetworkUtils.computeDarknetRelayHeartbleedBonus(leaf.hostname);
      const deepBonus = darknetNetworkUtils.computeDarknetRelayHeartbleedBonus(deepLeaf.hostname);
      expect(leafBonus.active).toStrictEqual(true);
      expect(leafBonus.relayHops).toStrictEqual(2);
      expect(leafBonus.bonusLogs).toStrictEqual(1);
      expect(deepBonus.active).toStrictEqual(true);
      expect(deepBonus.relayHops).toStrictEqual(3);
      expect(deepBonus.bonusLogs).toStrictEqual(2);
      expect(deepBonus.speedMult).toBeLessThan(leafBonus.speedMult);

      const leafDur = getHeartbleedDuration(leaf, 1, 250);
      expect(leafDur.boosted).toStrictEqual(true);
      expect(leafDur.durationMs).toBeCloseTo(baseExtract1 * leafBonus.speedMult + 250, 6);

      // Negative / NaN additionalMsec treated safely as 0
      expect(getHeartbleedDuration(leaf, 1, -500).durationMs).toBeCloseTo(baseExtract1 * leafBonus.speedMult, 6);
      expect(getHeartbleedDuration(leaf, 1, Number.NaN).durationMs).toBeCloseTo(baseExtract1 * leafBonus.speedMult, 6);

      // Audit Wave R5B overflow cap preserved
      expect(getHeartbleedDuration(leaf, 1, Number.MAX_VALUE)).toStrictEqual({
        durationMs: Number.MAX_VALUE,
        boosted: true,
      });

      // Normal-high speed landing baseExtractMs in (200, 200 / speedMult) -> floors at 200ms (still faster than vanilla)
      const floorThreads = Math.max(1, Math.round((baseExtract1 / 210 - 1) / 0.2 + 1));
      const baseAtFloorThreads = calculateAuthenticationTime(leaf, Player, floorThreads) * 1.5;
      expect(baseAtFloorThreads).toBeGreaterThan(200);
      expect(baseAtFloorThreads * leafBonus.speedMult).toBeLessThan(200);
      expect(getHeartbleedDuration(leaf, floorThreads, 0)).toStrictEqual({ durationMs: 200, boosted: true });
      expect(getHeartbleedDuration(leaf, floorThreads, 75)).toStrictEqual({ durationMs: 275, boosted: true });

      // Astronomical speed where baseExtractMs < 200ms -> NEVER slower than vanilla, boosted: false
      const extremeThreads = 1_000_000;
      const baseAtExtreme = calculateAuthenticationTime(leaf, Player, extremeThreads) * 1.5;
      expect(baseAtExtreme).toBeLessThan(200);
      const extremeRes = getHeartbleedDuration(leaf, extremeThreads, 0);
      expect(extremeRes.durationMs).toStrictEqual(baseAtExtreme);
      expect(extremeRes.durationMs).toBeLessThanOrEqual(baseAtExtreme);
      expect(extremeRes.boosted).toStrictEqual(false);

      // getHeartbleedLogCaptureCount bounds & 200-log cap (never shrinks >= 200, never reports false bonusLogs)
      expect(getHeartbleedLogCaptureCount(leaf, 1)).toStrictEqual({ totalLogs: 2, bonusLogs: 1 });
      expect(getHeartbleedLogCaptureCount(leaf, 199)).toStrictEqual({ totalLogs: 200, bonusLogs: 1 });
      expect(getHeartbleedLogCaptureCount(leaf, 200)).toStrictEqual({ totalLogs: 200, bonusLogs: 0 });
      expect(getHeartbleedLogCaptureCount(leaf, 500)).toStrictEqual({ totalLogs: 500, bonusLogs: 0 });
      expect(getHeartbleedLogCaptureCount(deepLeaf, 1)).toStrictEqual({ totalLogs: 3, bonusLogs: 2 });
      expect(getHeartbleedLogCaptureCount(deepLeaf, 198)).toStrictEqual({ totalLogs: 200, bonusLogs: 2 });
      expect(getHeartbleedLogCaptureCount(deepLeaf, 199)).toStrictEqual({ totalLogs: 200, bonusLogs: 1 });
      expect(getHeartbleedLogCaptureCount(deepLeaf, 200)).toStrictEqual({ totalLogs: 200, bonusLogs: 0 });
      expect(getHeartbleedLogCaptureCount(deepLeaf, 500)).toStrictEqual({ totalLogs: 500, bonusLogs: 0 });
      expect(getHeartbleedLogCaptureCount(deepLeaf, 0)).toStrictEqual({ totalLogs: 0, bonusLogs: 0 });
      expect(getHeartbleedLogCaptureCount(deepLeaf, -5)).toStrictEqual({ totalLogs: 0, bonusLogs: 0 });
      expect(getHeartbleedLogCaptureCount(deepLeaf, 1.5)).toStrictEqual({ totalLogs: 0, bonusLogs: 0 });
      expect(getHeartbleedLogCaptureCount(deepLeaf, Number.NaN)).toStrictEqual({ totalLogs: 0, bonusLogs: 0 });

      // 3. darkweb, Labyrinth (connected, maxRam > 0, depth === -1), and frozen (maxRam = 0) immunity -> 0 relay topology scans & 0 GetAllServers scans for log count!
      const lab = getLabyrinthDetails().lab;
      if (lab) {
        connectServers(r1, lab);
        lab.maxRam = 128;
      }
      const immuneTopoSpy = jest.spyOn(darknetNetworkUtils, "buildDarknetTopologyNodeMap");
      const immuneBonusSpy = jest.spyOn(darknetNetworkUtils, "computeDarknetRelayHeartbleedBonus");
      const immuneLogScanSpy = jest.spyOn(AllServersModule, "GetAllServers");
      try {
        expect(getHeartbleedDuration(darkwebServer, 1, 0).boosted).toStrictEqual(false);
        if (lab) {
          expect(getHeartbleedDuration(lab, 1, 0).boosted).toStrictEqual(false);
        }
        leaf.maxRam = 0;
        expect(getHeartbleedDuration(leaf, 1, 0).boosted).toStrictEqual(false);

        immuneLogScanSpy.mockClear();
        expect(getHeartbleedLogCaptureCount(darkwebServer, 1)).toStrictEqual({ totalLogs: 1, bonusLogs: 0 });
        if (lab) {
          expect(getHeartbleedLogCaptureCount(lab, 1)).toStrictEqual({ totalLogs: 1, bonusLogs: 0 });
        }
        expect(getHeartbleedLogCaptureCount(leaf, 1)).toStrictEqual({ totalLogs: 1, bonusLogs: 0 });
        leaf.maxRam = 32;

        expect(immuneLogScanSpy).not.toHaveBeenCalled();
        expect(immuneTopoSpy).not.toHaveBeenCalled();
        expect(immuneBonusSpy).not.toHaveBeenCalled();
      } finally {
        immuneLogScanSpy.mockRestore();
        immuneBonusSpy.mockRestore();
        immuneTopoSpy.mockRestore();
      }
    });

    test("End-to-end ns.dnet.heartbleed accelerates delay, captures +1/+2 bonus logs, logs suffix honestly ONLY when extraExtracted > 0, preserves xpGained & NotEnoughCharisma/strictValidation, and updates 31-field getRelayStatus", async () => {
      const { r1, r2, leaf, deepLeaf } = setupDeterministicRelayChain();
      const { ws: wsLeaf, ns: nsLeaf } = getWorkerScriptAndNS(leaf.hostname);
      leaf.runScript(wsLeaf.scriptRef);
      workerScripts.set(wsLeaf.pid, wsLeaf);

      const { ws: wsDeep, ns: nsDeep } = getWorkerScriptAndNS(deepLeaf.hostname);
      deepLeaf.runScript(wsDeep.scriptRef);
      workerScripts.set(wsDeep.pid, wsDeep);

      const logMessages: string[] = [];
      const delayCalls: number[] = [];
      const delaySpy = jest.spyOn(helpers, "netscriptDelay").mockImplementation((_ctx, ms) => {
        delayCalls.push(ms);
        return Promise.resolve();
      });
      const logSpy = jest.spyOn(helpers, "log").mockImplementation((_ctx, msgFn) => {
        logMessages.push(msgFn());
      });

      try {
        // 1. Flag OFF baseline on leaf: 1 log captured, exact vanilla delay, exact vanilla log, baseline xpGained
        seedDeterministicServerLogs(leaf, 5);
        const vanillaBaseDelay = calculateAuthenticationTime(leaf, Player, 1) * 1.5;
        const chaExpBeforeOff = Player.exp.charisma;
        const offRes = await nsLeaf.dnet.heartbleed(leaf.hostname, { logsToCapture: 1, peek: false });
        const xpGainOff = Player.exp.charisma - chaExpBeforeOff;

        expect(offRes.success).toStrictEqual(true);
        expect(offRes.logs).toStrictEqual(["heartbleed-entry-1"]);
        expect(delayCalls[0]).toStrictEqual(vanillaBaseDelay);
        expect(logMessages.some((m) => m.includes("Relay log"))).toStrictEqual(false);

        // 2. Flag ON on depth-2 leaf with 5 logs: accelerated delay, captures 1 + 1 = 2 logs, singular `(+1 Relay log)`, unchanged xpGained
        setDarknetFlag("darknetRelayHeartbleedBoost", true);
        const leafBonus = darknetNetworkUtils.computeDarknetRelayHeartbleedBonus(leaf.hostname);
        logMessages.length = 0;
        delayCalls.length = 0;
        seedDeterministicServerLogs(leaf, 5);
        Player.exp.charisma = chaExpBeforeOff;
        Player.updateSkillLevels();

        const chaExpBeforeOn = Player.exp.charisma;
        const expectedOnDelay = calculateAuthenticationTime(leaf, Player, 1) * 1.5 * leafBonus.speedMult;
        const onResLeaf = await nsLeaf.dnet.heartbleed(leaf.hostname, { logsToCapture: 1, peek: false });
        const xpGainOn = Player.exp.charisma - chaExpBeforeOn;

        expect(onResLeaf.success).toStrictEqual(true);
        expect(onResLeaf.logs).toStrictEqual(["heartbleed-entry-1", "heartbleed-entry-2"]);
        expect(delayCalls[0]).toBeCloseTo(expectedOnDelay, 6);
        expect(xpGainOn).toStrictEqual(xpGainOff);
        expect(logMessages.some((m) => m.includes("(+1 Relay log)"))).toStrictEqual(true);
        expect(getServerState(leaf.hostname).serverLogs.length).toStrictEqual(3);

        // 3. Flag ON on depth-3 deepLeaf with 5 logs & peek: true -> captures 1 + 2 = 3 logs, plural `(+2 Relay logs)`, preserves queue
        logMessages.length = 0;
        delayCalls.length = 0;
        seedDeterministicServerLogs(deepLeaf, 5);
        const deepBonus = darknetNetworkUtils.computeDarknetRelayHeartbleedBonus(deepLeaf.hostname);
        const expectedDeepDelay = calculateAuthenticationTime(deepLeaf, Player, 1) * 1.5 * deepBonus.speedMult;
        const onResDeep = await nsDeep.dnet.heartbleed(deepLeaf.hostname, { logsToCapture: 1, peek: true });

        expect(onResDeep.success).toStrictEqual(true);
        expect(onResDeep.logs).toStrictEqual(["heartbleed-entry-1", "heartbleed-entry-2", "heartbleed-entry-3"]);
        expect(delayCalls[0]).toBeCloseTo(expectedDeepDelay, 6);
        expect(logMessages.some((m) => m.includes("(+2 Relay logs)"))).toStrictEqual(true);
        expect(getServerState(deepLeaf.hostname).serverLogs.length).toStrictEqual(5);

        // 4. Honest suffix: when deepLeaf has ONLY 1 log available (`extraExtracted === 0`), NO Relay suffix!
        logMessages.length = 0;
        seedDeterministicServerLogs(deepLeaf, 1);
        const singleAvailRes = await nsDeep.dnet.heartbleed(deepLeaf.hostname, { logsToCapture: 1, peek: false });
        expect(singleAvailRes.success).toStrictEqual(true);
        expect(singleAvailRes.logs).toStrictEqual(["heartbleed-entry-1"]);
        expect(logMessages.some((m) => m.includes("Relay log"))).toStrictEqual(false);

        // 5. Honest singular suffix: when deepLeaf has ONLY 2 logs available (`extraExtracted === 1`), logs `(+1 Relay log)` (NOT +2!)
        logMessages.length = 0;
        seedDeterministicServerLogs(deepLeaf, 2);
        const twoAvailRes = await nsDeep.dnet.heartbleed(deepLeaf.hostname, { logsToCapture: 1, peek: false });
        expect(twoAvailRes.success).toStrictEqual(true);
        expect(twoAvailRes.logs).toStrictEqual(["heartbleed-entry-1", "heartbleed-entry-2"]);
        expect(logMessages.some((m) => m.includes("(+1 Relay log)"))).toStrictEqual(true);
        expect(logMessages.some((m) => m.includes("+2 Relay logs"))).toStrictEqual(false);

        // 6. NotEnoughCharisma + strictDarknetTargetValidation preserved when Flag ON
        prestigeDarknetState(true);
        setDarknetFlag("strictDarknetTargetValidation", true);
        setDarknetFlag("darknetRelayHeartbleedBoost", true);
        leaf.requiredCharismaSkill = Player.skills.charisma + 500;
        const failCha = await nsLeaf.dnet.heartbleed(leaf.hostname, { logsToCapture: 1 });
        expect(failCha.success).toStrictEqual(false);
        expect(failCha.code).toStrictEqual(ResponseCodeEnum.NotEnoughCharisma);
        expect(failCha.logs).toStrictEqual([]);
        expect(hasUsedHeartbleed()).toStrictEqual(false);
        leaf.requiredCharismaSkill = 10;
      } finally {
        logSpy.mockRestore();
        delaySpy.mockRestore();
      }

      // 7. 31-field ns.dnet.getRelayStatus parity across all 8 flags, plus darkweb & Labyrinth exclusion & r2 freeze revert
      setDarknetFlag("darknetSignalRelay", true);
      setDarknetFlag("darknetRelayCacheBoost", true);
      setDarknetFlag("darknetRelayPhishingBoost", true);
      setDarknetFlag("darknetRelayRamReallocBoost", true);
      setDarknetFlag("darknetRelayMigrationBoost", true);
      setDarknetFlag("darknetRelayStockPromoBoost", true);
      setDarknetFlag("darknetRelayStasisAccel", true);
      setDarknetFlag("darknetRelayHeartbleedBoost", true);

      const leafStatus: DarknetRelayStatus = nsLeaf.dnet.getRelayStatus(leaf.hostname);
      expect(nsLeaf.dnet.getRelayStatus(leaf.ip)).toStrictEqual(leafStatus);
      expect(Object.keys(leafStatus).length).toStrictEqual(43);
      expect(leafStatus.heartbleedBoostActive).toStrictEqual(true);
      expect(leafStatus.heartbleedRelayHops).toStrictEqual(2);
      expect(leafStatus.heartbleedBonusLogs).toStrictEqual(1);
      expect(leafStatus.heartbleedSpeedMult).toBeLessThan(1);

      const deepStatus: DarknetRelayStatus = nsDeep.dnet.getRelayStatus(deepLeaf.hostname);
      expect(deepStatus.heartbleedBoostActive).toStrictEqual(true);
      expect(deepStatus.heartbleedRelayHops).toStrictEqual(3);
      expect(deepStatus.heartbleedBonusLogs).toStrictEqual(2);
      expect(deepStatus.heartbleedSpeedMult).toBeLessThan(leafStatus.heartbleedSpeedMult);

      const darkwebStatus = nsLeaf.dnet.getRelayStatus(SpecialServers.DarkWeb);
      expect(darkwebStatus.heartbleedBoostActive).toStrictEqual(false);
      expect(darkwebStatus.heartbleedRelayHops).toStrictEqual(0);
      expect(darkwebStatus.heartbleedSpeedMult).toStrictEqual(1);
      expect(darkwebStatus.heartbleedBonusLogs).toStrictEqual(0);

      const lab = getLabyrinthDetails().lab;
      if (lab) {
        connectServers(r1, lab);
        const origLabRam = lab.maxRam;
        const origLabDepth = lab.depth;
        const origLabStationary = lab.isStationary;
        try {
          lab.maxRam = 128;
          for (const testDepth of [origLabDepth, 7]) {
            lab.depth = testDepth;
            lab.isStationary = testDepth < 0 ? origLabStationary : false;
            const labStatus = nsLeaf.dnet.getRelayStatus(lab.hostname);
            expect(labStatus.heartbleedBoostActive).toStrictEqual(false);
            expect(labStatus.heartbleedRelayHops).toStrictEqual(0);
            expect(labStatus.heartbleedSpeedMult).toStrictEqual(1);
            expect(labStatus.heartbleedBonusLogs).toStrictEqual(0);
            expect(labStatus.migrationBoostActive).toStrictEqual(false);
            expect(labStatus.migrationRelayHops).toStrictEqual(0);
            expect(labStatus.migrationSpeedMult).toStrictEqual(1);
            expect(labStatus.migrationChargeMult).toStrictEqual(1);
            expect(getHeartbleedDuration(lab, 1, 0).boosted).toStrictEqual(false);
            expect(getHeartbleedLogCaptureCount(lab, 1)).toStrictEqual({ totalLogs: 1, bonusLogs: 0 });
          }
        } finally {
          lab.maxRam = origLabRam;
          lab.depth = origLabDepth;
          lab.isStationary = origLabStationary;
        }
      }

      // Freezing r2 immediately reverts leaf & deepLeaf heartbleed status and duration to vanilla
      r2.maxRam = 0;
      expect(getHeartbleedDuration(leaf, 1, 0).boosted).toStrictEqual(false);
      expect(getHeartbleedLogCaptureCount(leaf, 1)).toStrictEqual({ totalLogs: 1, bonusLogs: 0 });
      const revertedStatus = nsLeaf.dnet.getRelayStatus(leaf.hostname);
      expect(revertedStatus.heartbleedBoostActive).toStrictEqual(false);
      expect(revertedStatus.heartbleedRelayHops).toStrictEqual(0);
      expect(revertedStatus.heartbleedSpeedMult).toStrictEqual(1);
      expect(revertedStatus.heartbleedBonusLogs).toStrictEqual(0);

      // Save-file schema stays completely invariant
      const save = getDarkNetSave();
      expect(Object.keys(save).sort()).toStrictEqual(["hasUsedHeartbleed", "storedCycles"]);
    });
  });

  describe("Minimal visible UI (ServerDetailsModal) & DevMenu switch (DarknetDev)", () => {
    test("ServerDetailsModal hides Relay Heartbleed Synergy when OFF, on darkweb, on Labyrinth, when frozen, or when isolated; renders depth-2 (+1 log) and depth-3 (+2 logs); stays at 1 call across 10 idle 5Hz ticks; reacts live; and shares 1 GetAllServers scan across all 8 relay flags", () => {
      const { r1, leaf, deepLeaf, isolated } = setupDeterministicRelayChain();
      leaf.caches = [];
      addCacheToServer(leaf, false);
      leaf.blockedRam = 4;
      leaf.updateRamUsed(4);

      const hbSpy = jest.spyOn(darknetNetworkUtils, "computeDarknetRelayHeartbleedBonus");

      // 1. Flag OFF on runnable grid leaf -> 0 calls, 0 lines
      const hostOff = renderInTheme(
        React.createElement(ServerDetailsModal, { open: true, onClose: jest.fn(), server: leaf, classes: {} }),
      );
      expect(document.body.textContent).not.toContain("Relay Heartbleed Synergy:");
      expect(hbSpy).not.toHaveBeenCalled();

      // 2. Live OFF -> ON toggle -> renders depth-2 (+1 log) line & stays at 1 call across 10 idle 5Hz ticks
      act(() => {
        setDarknetFlag("darknetRelayHeartbleedBoost", true);
        notifyDarknetStateChanged();
      });
      expect(hbSpy).toHaveBeenCalledTimes(1);
      expect(hbSpy).toHaveBeenCalledWith(leaf.hostname);
      expect(document.body.textContent).toContain("Relay Heartbleed Synergy: depth 2 (-10.3% time, +1 log)");

      for (let i = 0; i < 10; i++) {
        act(() => {
          GameCycleEvents.emit();
        });
      }
      expect(hbSpy).toHaveBeenCalledTimes(1);

      // DarknetEvents.emit() invalidates cache cleanly
      act(() => {
        DarknetEvents.emit();
      });
      expect(hbSpy).toHaveBeenCalledTimes(2);

      // Live ON -> OFF transition hides line with 0 extra calls
      act(() => {
        setDarknetFlag("darknetRelayHeartbleedBoost", false);
        notifyDarknetStateChanged();
      });
      expect(document.body.textContent).not.toContain("Relay Heartbleed Synergy:");
      expect(hbSpy).toHaveBeenCalledTimes(2);
      unmountContainer(hostOff);

      // 3. Depth-3 deepLeaf renders plural `+2 logs`
      setDarknetFlag("darknetRelayHeartbleedBoost", true);
      const hostDeep = renderInTheme(
        React.createElement(ServerDetailsModal, { open: true, onClose: jest.fn(), server: deepLeaf, classes: {} }),
      );
      expect(document.body.textContent).toContain("Relay Heartbleed Synergy: depth 3 (-12.8% time, +2 logs)");
      unmountContainer(hostDeep);

      // 4. Frozen (maxRam=0), darkweb, and connected Labyrinth (depth=-1, maxRam=128) -> 0 calls, hidden even when ON
      hbSpy.mockClear();

      leaf.maxRam = 0;
      const hostFrozen = renderInTheme(
        React.createElement(ServerDetailsModal, { open: true, onClose: jest.fn(), server: leaf, classes: {} }),
      );
      expect(document.body.textContent).not.toContain("Relay Heartbleed Synergy:");
      expect(hbSpy).not.toHaveBeenCalled();
      unmountContainer(hostFrozen);
      leaf.maxRam = 32;

      const darkwebServer = getDarknetServerOrThrow(SpecialServers.DarkWeb);
      const hostDarkweb = renderInTheme(
        React.createElement(ServerDetailsModal, { open: true, onClose: jest.fn(), server: darkwebServer, classes: {} }),
      );
      expect(document.body.textContent).not.toContain("Relay Heartbleed Synergy:");
      expect(hbSpy).not.toHaveBeenCalled();
      unmountContainer(hostDarkweb);

      const lab = getLabyrinthDetails().lab;
      if (lab) {
        connectServers(r1, lab);
        const origLabRam = lab.maxRam;
        const origLabAdmin = lab.hasAdminRights;
        const origLabDepth = lab.depth;
        const origLabStationary = lab.isStationary;
        try {
          lab.maxRam = 128;
          lab.hasAdminRights = true;
          lab.depth = 7;
          lab.isStationary = false;
          const hostLab = renderInTheme(
            React.createElement(ServerDetailsModal, { open: true, onClose: jest.fn(), server: lab, classes: {} }),
          );
          expect(document.body.textContent).not.toContain("Relay Heartbleed Synergy:");
          expect(hbSpy).not.toHaveBeenCalled();
          unmountContainer(hostLab);
        } finally {
          lab.maxRam = origLabRam;
          lab.hasAdminRights = origLabAdmin;
          lab.depth = origLabDepth;
          lab.isStationary = origLabStationary;
        }
      }

      // 5. Isolated runnable server -> hidden even when flag ON
      const hostIso = renderInTheme(
        React.createElement(ServerDetailsModal, { open: true, onClose: jest.fn(), server: isolated, classes: {} }),
      );
      expect(document.body.textContent).not.toContain("Relay Heartbleed Synergy:");
      unmountContainer(hostIso);

      // 6. All 8 relay flags ON together on movable runnable leaf -> strictly ONE GetAllServers scan & all 8 lines!
      setDarknetFlag("darknetSignalRelay", true);
      setDarknetFlag("darknetRelayCacheBoost", true);
      setDarknetFlag("darknetRelayPhishingBoost", true);
      setDarknetFlag("darknetRelayRamReallocBoost", true);
      setDarknetFlag("darknetRelayMigrationBoost", true);
      setDarknetFlag("darknetRelayStockPromoBoost", true);
      setDarknetFlag("darknetRelayStasisAccel", true);
      setDarknetFlag("darknetRelayHeartbleedBoost", true);
      const getAllServersSpy = jest.spyOn(AllServersModule, "GetAllServers");
      renderInTheme(
        React.createElement(ServerDetailsModal, { open: true, onClose: jest.fn(), server: leaf, classes: {} }),
      );
      expect(getAllServersSpy).toHaveBeenCalledTimes(1);
      expect(document.body.textContent).toContain("Signal Relay: depth 2 (-10.3% auth time)");
      expect(document.body.textContent).toContain("Relay Cache Resonance: depth 2 (+20.6% cache payout)");
      expect(document.body.textContent).toContain("Relay Phishing Synergy: depth 2 (-8.2% time, +14.4% yield)");
      expect(document.body.textContent).toContain("Relay RAM Liberation: depth 2 (-8.2% time, +16.5% RAM)");
      expect(document.body.textContent).toContain("Relay Migration Surge: depth 2 (-8.2% time, +20.6% charge)");
      expect(document.body.textContent).toContain("Relay Stock Propaganda: depth 2 (-8.2% time, +18.5% promo)");
      expect(document.body.textContent).toContain("Relay Stasis Sync: depth 2 (-14.4% stasis time)");
      expect(document.body.textContent).toContain("Relay Heartbleed Synergy: depth 2 (-10.3% time, +1 log)");
    });

    test("DarknetDev renders 10th Experimental: Relay Heartbleed Synergy switch OFF by default and toggles flag with DarknetEvents notification", () => {
      const autoExpandValue = {
        data: { DEVMENU_DarknetDev: true },
        set: jest.fn(),
      };
      const devHost = renderInTheme(
        React.createElement(AutoExpandContext.Provider, { value: autoExpandValue }, React.createElement(DarknetDev)),
      );
      expect(devHost.textContent).toContain("Experimental: Relay Heartbleed Synergy");

      const checkboxes = Array.from(devHost.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'));
      expect(checkboxes.length).toStrictEqual(14);
      const heartbleedCheckbox = checkboxes[9];
      expect(heartbleedCheckbox.checked).toStrictEqual(false);
      expect(isDarknetFlagEnabled("darknetRelayHeartbleedBoost")).toStrictEqual(false);

      const listener = jest.fn();
      const unsub = DarknetEvents.subscribe(listener);
      try {
        act(() => {
          heartbleedCheckbox.click();
        });
        expect(isDarknetFlagEnabled("darknetRelayHeartbleedBoost")).toStrictEqual(true);
        expect(heartbleedCheckbox.checked).toStrictEqual(true);
        expect(listener).toHaveBeenCalledTimes(1);

        act(() => {
          heartbleedCheckbox.click();
        });
        expect(isDarknetFlagEnabled("darknetRelayHeartbleedBoost")).toStrictEqual(false);
        expect(heartbleedCheckbox.checked).toStrictEqual(false);
        expect(listener).toHaveBeenCalledTimes(2);
      } finally {
        unsub();
      }
    });
  });
});
