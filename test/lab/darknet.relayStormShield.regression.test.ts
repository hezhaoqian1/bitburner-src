import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { createTheme, ThemeProvider } from "@mui/material/styles";
import type {} from "../../src/Themes/ui/Theme";

import type { DarknetRelayStatus } from "@nsdefs";
import { Player } from "@player";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import {
  deleteDarknetServer,
  deleteRandomDarknetServers,
  moveDarknetServer,
  moveRandomDarknetServers,
  mutateDarknet,
  restartAllDarknetServers,
} from "../../src/DarkNet/controllers/NetworkMovement";
import { isDarknetFlagEnabled, resetDarknetFlags, setDarknetFlag } from "../../src/DarkNet/DarknetFeatureFlags";
import { getDarkscapeNavigator } from "../../src/DarkNet/effects/effects";
import { getLabyrinthDetails } from "../../src/DarkNet/effects/labyrinth";
import { getDarkNetSave } from "../../src/DarkNet/effects/SaveLoad";
import {
  DarknetEvents,
  DarknetState,
  getServerState,
  notifyDarknetStateChanged,
  prestigeDarknetState,
} from "../../src/DarkNet/models/DarknetStateStore";
import { ServerDetailsModal } from "../../src/DarkNet/ui/ServerDetailsModal";
import { addCacheToServer } from "../../src/DarkNet/utils/darknetCacheUtils";
import * as darknetNetworkUtils from "../../src/DarkNet/utils/darknetNetworkUtils";
import {
  computeDarknetRelayStatusInGraph,
  computeDarknetRelayStormShieldInGraph,
  formatDarknetRelayStormShieldDetail,
  type DarknetRelayStormShieldBonus,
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
  getNS,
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

function setupDeterministicRelayChain(): {
  r1: DarknetServer;
  r2: DarknetServer;
  leaf: DarknetServer;
  unauthedLeaf: DarknetServer;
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
  expect(movable.length).toBeGreaterThanOrEqual(4);
  const [r2, leaf, unauthedLeaf, isolated] = movable;

  isolateServers([r2, leaf, unauthedLeaf, isolated]);

  r1.maxRam = 32;
  r1.hasAdminRights = true;
  r1.hasStasisLink = true;

  r2.maxRam = 32;
  r2.hasAdminRights = true;
  r2.backdoorInstalled = true;
  r2.isStationary = false;
  r2.hasStasisLink = false;

  leaf.maxRam = 32;
  leaf.hasAdminRights = true;
  leaf.isStationary = false;
  leaf.hasStasisLink = false;
  leaf.backdoorInstalled = false;

  unauthedLeaf.maxRam = 32;
  unauthedLeaf.hasAdminRights = false;
  unauthedLeaf.isStationary = false;
  unauthedLeaf.hasStasisLink = false;
  unauthedLeaf.backdoorInstalled = false;

  isolated.maxRam = 32;
  isolated.hasAdminRights = true;
  isolated.isStationary = false;
  isolated.hasStasisLink = false;
  isolated.backdoorInstalled = false;

  connectServers(r1, r2);
  connectServers(r2, leaf);
  connectServers(r2, unauthedLeaf);

  return { r1, r2, leaf, unauthedLeaf, isolated };
}

describe("Darknet PR-D21 — Relay Storm & Drift Shield (darknetRelayStormShield)", () => {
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

  describe("Pure Layer-1 graph math, exemptions & adversarial formatter", () => {
    test("Flag OFF returns neutral in O(1); Flag ON is monotonic, strictly bounded (0, 0.75), IP-aware, enforces all exemptions, protects movable backdoored anchors, and matches 34-field computeDarknetRelayStatusInGraph Object.is", () => {
      const graph3 = buildLinearChainGraph(3);

      // Flag OFF -> neutral even on active 3-hop chain
      expect(computeDarknetRelayStormShieldInGraph(graph3, "leaf")).toStrictEqual({
        active: false,
        relayHops: 0,
        shieldChance: 0,
      });

      setDarknetFlag("darknetRelayStormShield", true);

      // Monotonicity & strict bounds (0, 0.75) across depths 1..20
      let prevChance = 0;
      for (const depth of [1, 2, 3, 5, 10, 20]) {
        const g = buildLinearChainGraph(depth);
        const bonus = computeDarknetRelayStormShieldInGraph(g, "leaf");
        const expectedSat = 1 - 1 / (1 + 0.35 * depth);
        const expectedChance = Math.min(0.75, Math.max(0, 0.75 * expectedSat));

        expect(bonus.active).toStrictEqual(true);
        expect(bonus.relayHops).toStrictEqual(depth);
        expect(bonus.shieldChance).toStrictEqual(expectedChance);
        expect(bonus.shieldChance).toBeGreaterThan(prevChance);
        expect(bonus.shieldChance).toBeLessThan(0.75);

        // IP lookup matches hostname bit-for-bit
        expect(computeDarknetRelayStormShieldInGraph(g, "10.0.2.99")).toStrictEqual(bonus);

        // Unified 34-field single-BFS status matches standalone helper Object.is
        const status = computeDarknetRelayStatusInGraph(g, "leaf");
        expect(Object.keys(status).length).toStrictEqual(38);
        expect(Object.is(status.stormShieldActive, bonus.active)).toStrictEqual(true);
        expect(Object.is(status.stormShieldHops, bonus.relayHops)).toStrictEqual(true);
        expect(Object.is(status.stormShieldChance, bonus.shieldChance)).toStrictEqual(true);

        prevChance = bonus.shieldChance;
      }

      // All exemptions: darkweb, all 8 Labyrinth hostnames (even mutated depth >= 0 & isStationary=false),
      // stationary, stasis-linked (anchor-1), frozen (maxRam=0), depth < 0, unauthenticated (!hasAdminRights),
      // non-darknet, isolated, and nonexistent
      const edgeGraph = buildLinearChainGraph(3);
      const allLabs: readonly string[] = [
        SpecialServers.NormalLab,
        SpecialServers.CruelLab,
        SpecialServers.MercilessLab,
        SpecialServers.UberLab,
        SpecialServers.EternalLab,
        SpecialServers.EndlessLab,
        SpecialServers.FinalLab,
        SpecialServers.BonusLab,
      ];
      allLabs.forEach((labHost, idx) => {
        edgeGraph.set(
          labHost,
          makeNode(labHost, {
            ip: `10.0.5.${idx + 1}`,
            depth: 7,
            maxRam: 128,
            isStationary: false,
            hasStasisLink: false,
            hasAdminRights: true,
            serversOnNetwork: ["anchor-1"],
          }),
        );
      });
      edgeGraph.set(
        "stationary-node",
        makeNode("stationary-node", { ip: "10.0.6.1", depth: 1, isStationary: true, serversOnNetwork: ["anchor-1"] }),
      );
      edgeGraph.set(
        "frozen-node",
        makeNode("frozen-node", { ip: "10.0.6.2", depth: 1, maxRam: 0, serversOnNetwork: ["anchor-1"] }),
      );
      edgeGraph.set(
        "neg-depth",
        makeNode("neg-depth", { ip: "10.0.6.3", depth: -1, maxRam: 32, serversOnNetwork: ["anchor-1"] }),
      );
      edgeGraph.set(
        "unauthed-node",
        makeNode("unauthed-node", {
          ip: "10.0.6.4",
          depth: 1,
          hasAdminRights: false,
          serversOnNetwork: ["anchor-1"],
        }),
      );
      edgeGraph.set(
        "n00dles",
        makeNode("n00dles", { ip: "10.0.6.5", isDarknet: false, depth: 1, serversOnNetwork: ["anchor-1"] }),
      );
      const anchor1 = edgeGraph.get("anchor-1");
      if (anchor1) {
        edgeGraph.set("anchor-1", {
          ...anchor1,
          serversOnNetwork: [
            ...anchor1.serversOnNetwork,
            ...allLabs,
            "stationary-node",
            "frozen-node",
            "neg-depth",
            "unauthed-node",
            "n00dles",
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
      setDarknetFlag("darknetRelayStormShield", true);

      for (const excluded of [
        SpecialServers.DarkWeb,
        ...allLabs,
        "anchor-1", // stasis-linked
        "stationary-node",
        "frozen-node",
        "neg-depth",
        "unauthed-node",
        "n00dles",
        "isolated",
        "nonexistent",
      ]) {
        expect(computeDarknetRelayStormShieldInGraph(edgeGraph, excluded)).toStrictEqual({
          active: false,
          relayHops: 0,
          shieldChance: 0,
        });
        const status = computeDarknetRelayStatusInGraph(edgeGraph, excluded);
        expect(status.stormShieldActive).toStrictEqual(false);
        expect(status.stormShieldHops).toStrictEqual(0);
        expect(status.stormShieldChance).toStrictEqual(0);
      }

      // Movable backdoored anchor-2 AND authenticated movable leaf ARE protected and match Object.is!
      for (const eligible of ["anchor-2", "leaf"]) {
        const standalone = computeDarknetRelayStormShieldInGraph(edgeGraph, eligible);
        const status = computeDarknetRelayStatusInGraph(edgeGraph, eligible);
        expect(standalone.active).toStrictEqual(true);
        expect(standalone.shieldChance).toBeGreaterThan(0);
        expect(standalone.shieldChance).toBeLessThan(0.75);
        expect(Object.is(status.stormShieldActive, standalone.active)).toStrictEqual(true);
        expect(Object.is(status.stormShieldHops, standalone.relayHops)).toStrictEqual(true);
        expect(Object.is(status.stormShieldChance, standalone.shieldChance)).toStrictEqual(true);
      }
    });

    test("formatDarknetRelayStormShieldDetail formats valid bonuses and rejects 20+ adversarial inputs", () => {
      const sat1 = 1 - 1 / (1 + 0.35 * 1);
      expect(
        formatDarknetRelayStormShieldDetail({
          active: true,
          relayHops: 1,
          shieldChance: 0.75 * sat1,
        }),
      ).toStrictEqual("Relay Storm Shield: depth 1 (19.4% storm/drift resist)");

      const sat2 = 1 - 1 / (1 + 0.35 * 2);
      expect(
        formatDarknetRelayStormShieldDetail({
          active: true,
          relayHops: 2,
          shieldChance: 0.75 * sat2,
        }),
      ).toStrictEqual("Relay Storm Shield: depth 2 (30.9% storm/drift resist)");

      const sat3 = 1 - 1 / (1 + 0.35 * 3);
      expect(
        formatDarknetRelayStormShieldDetail({
          active: true,
          relayHops: 3,
          shieldChance: 0.75 * sat3,
        }),
      ).toStrictEqual("Relay Storm Shield: depth 3 (38.4% storm/drift resist)");

      // Upper cap 0.75 formats cleanly to 75.0%
      expect(
        formatDarknetRelayStormShieldDetail({
          active: true,
          relayHops: 10,
          shieldChance: 0.75,
        }),
      ).toStrictEqual("Relay Storm Shield: depth 10 (75.0% storm/drift resist)");

      const adversarialCases: DarknetRelayStormShieldBonus[] = [
        { active: false, relayHops: 2, shieldChance: 0.3 },
        { active: false, relayHops: 0, shieldChance: 0 },
        { active: true, relayHops: 0, shieldChance: 0.3 },
        { active: true, relayHops: -1, shieldChance: 0.3 },
        { active: true, relayHops: 1.5, shieldChance: 0.3 },
        { active: true, relayHops: Number.NaN, shieldChance: 0.3 },
        { active: true, relayHops: Number.POSITIVE_INFINITY, shieldChance: 0.3 },
        { active: true, relayHops: Number.NEGATIVE_INFINITY, shieldChance: 0.3 },
        { active: true, relayHops: 2, shieldChance: 0 },
        { active: true, relayHops: 2, shieldChance: -0.01 },
        { active: true, relayHops: 2, shieldChance: -0.5 },
        { active: true, relayHops: 2, shieldChance: 0.7501 },
        { active: true, relayHops: 2, shieldChance: 0.9 },
        { active: true, relayHops: 2, shieldChance: 1 },
        { active: true, relayHops: 2, shieldChance: 1.5 },
        { active: true, relayHops: 2, shieldChance: Number.NaN },
        { active: true, relayHops: 2, shieldChance: Number.POSITIVE_INFINITY },
        { active: true, relayHops: 2, shieldChance: Number.NEGATIVE_INFINITY },
        { active: true, relayHops: 1, shieldChance: 0.0004 },
        { active: true, relayHops: 2, shieldChance: 0.00001 },
      ];
      for (const bad of adversarialCases) {
        expect(formatDarknetRelayStormShieldDetail(bad)).toBeNull();
      }
    });
  });

  describe("Engine integration (NetworkMovement 6 random/Webstorm disruption paths + explicit non-shielded paths)", () => {
    test("Flag OFF has 0 BFS & 0 extra Math.random() calls; Flag ON shields all 6 random/Webstorm paths while never shielding explicit moveDarknetServer or forced frozen deletion", () => {
      const { r1, r2, leaf, unauthedLeaf } = setupDeterministicRelayChain();

      // Helper to find exact index of target server in getAllMovableDarknetServers()
      const randomValueForIndex = (index: number, len: number): number => (index + 0.5) / len;

      // 1. Flag OFF: restartAllDarknetServers performs 0 BFS & 0 Math.random() calls and restarts leaf & r2!
      const rngSpyOff = jest.spyOn(Math, "random");
      const topoSpyOff = jest.spyOn(darknetNetworkUtils, "buildDarknetTopologyNodeMap");
      const shieldSpyOff = jest.spyOn(darknetNetworkUtils, "computeDarknetRelayStormShield");
      try {
        getServerState(leaf.hostname).authenticatedPIDs = [42];
        restartAllDarknetServers();
        expect(getServerState(leaf.hostname).authenticatedPIDs).toStrictEqual([]);
        expect(r2.backdoorInstalled).toStrictEqual(false);
        expect(topoSpyOff).not.toHaveBeenCalled();
        expect(shieldSpyOff).not.toHaveBeenCalled();
        // Restore r2 backdoor and re-wire chain for Flag ON tests
        r2.backdoorInstalled = true;
        connectServers(r1, r2);
        connectServers(r2, leaf);
        connectServers(r2, unauthedLeaf);
      } finally {
        rngSpyOff.mockRestore();
        topoSpyOff.mockRestore();
        shieldSpyOff.mockRestore();
      }

      // Enable Flag ON
      setDarknetFlag("darknetRelayStormShield", true);

      // Verify 34-field ns.dnet.getRelayStatus parity for leaf, r2, unauthedLeaf, r1
      const ns = getNS(SpecialServers.DarkWeb);
      const leafStatus: DarknetRelayStatus = ns.dnet.getRelayStatus(leaf.hostname);
      expect(Object.keys(leafStatus).length).toStrictEqual(38);
      expect(leafStatus.stormShieldActive).toStrictEqual(true);
      expect(leafStatus.stormShieldHops).toStrictEqual(2);
      expect(leafStatus.stormShieldChance).toBeCloseTo(0.75 * (1 - 1 / 1.7), 6);
      expect(ns.dnet.getRelayStatus(leaf.ip)).toStrictEqual(leafStatus);
      expect(ns.dnet.getRelayStatus(r2.hostname).stormShieldActive).toStrictEqual(true);
      expect(ns.dnet.getRelayStatus(unauthedLeaf.hostname).stormShieldActive).toStrictEqual(false);
      expect(ns.dnet.getRelayStatus(r1.hostname).stormShieldActive).toStrictEqual(false);

      // 2. Path 3 — restartAllDarknetServers: Math.random() = 0.01 (< 30.9%) shields leaf & r2 while unauthedLeaf IS restarted
      getServerState(leaf.hostname).authenticatedPIDs = [101];
      getServerState(r2.hostname).authenticatedPIDs = [102];
      getServerState(unauthedLeaf.hostname).authenticatedPIDs = [103];
      const rngRestartAll = jest.spyOn(Math, "random").mockReturnValue(0.01);
      try {
        restartAllDarknetServers();
        expect(getServerState(leaf.hostname).authenticatedPIDs).toStrictEqual([101]);
        expect(getServerState(r2.hostname).authenticatedPIDs).toStrictEqual([102]);
        expect(r2.backdoorInstalled).toStrictEqual(true);
        expect(getServerState(unauthedLeaf.hostname).authenticatedPIDs).toStrictEqual([]);
      } finally {
        rngRestartAll.mockRestore();
      }

      // 3. Path 1 — deleteRandomDarknetServers: picking leaf with shield roll 0.01 keeps leaf alive!
      const movableNow = darknetNetworkUtils.getAllMovableDarknetServers();
      const leafIdx = movableNow.findIndex((s) => s.hostname === leaf.hostname);
      expect(leafIdx).toBeGreaterThanOrEqual(0);
      const rngDeleteRand = jest
        .spyOn(Math, "random")
        .mockReturnValueOnce(randomValueForIndex(leafIdx, movableNow.length))
        .mockReturnValueOnce(0.01);
      try {
        deleteRandomDarknetServers(1);
        expect(GetServer(leaf.hostname)).toBe(leaf);
      } finally {
        rngDeleteRand.mockRestore();
      }

      // 4. Path 2 — moveRandomDarknetServers: picking leaf with shield roll 0.01 keeps exact grid coords!
      const origDepth = leaf.depth;
      const origLeft = leaf.leftOffset;
      const rngMoveRand = jest
        .spyOn(Math, "random")
        .mockReturnValueOnce(randomValueForIndex(leafIdx, movableNow.length))
        .mockReturnValueOnce(0.01);
      try {
        moveRandomDarknetServers(1);
        expect(leaf.depth).toStrictEqual(origDepth);
        expect(leaf.leftOffset).toStrictEqual(origLeft);
        expect(leaf.serversOnNetwork).toContain(r2.hostname);
      } finally {
        rngMoveRand.mockRestore();
      }

      // 5. Path 6a — mutateDarknet backdoor restart branch (L99): shielded when roll = 0.01, restarted when roll = 0.99
      getServerState(r2.hostname).authenticatedPIDs = [201];
      const rngBackdoorRestartShield = jest
        .spyOn(Math, "random")
        .mockReturnValueOnce(0.0) // L62 depthSpeedFactor pass
        .mockReturnValueOnce(0.9) // L66 skip islands
        .mockReturnValueOnce(0.9) // L74 skip low level
        .mockReturnValueOnce(0.9) // L79 skip deleteRandom
        .mockReturnValueOnce(0.9) // L89 skip addRandom
        .mockReturnValueOnce(0.01) // L99 enter backdoor restart!
        .mockReturnValueOnce(0.0) // L101 pick r2 (only backdoored movable server)
        .mockReturnValueOnce(0.01); // shouldShieldFromRandomDisruption -> SHIELDED!
      try {
        mutateDarknet();
        expect(r2.backdoorInstalled).toStrictEqual(true);
        expect(getServerState(r2.hostname).authenticatedPIDs).toStrictEqual([201]);
      } finally {
        rngBackdoorRestartShield.mockRestore();
      }

      // 6. Path 6b — mutateDarknet backdoor delete branch (L109): shielded when roll = 0.01!
      const rngBackdoorDeleteShield = jest
        .spyOn(Math, "random")
        .mockReturnValueOnce(0.0) // L62 pass
        .mockReturnValueOnce(0.9) // L66 skip
        .mockReturnValueOnce(0.9) // L74 skip
        .mockReturnValueOnce(0.9) // L79 skip
        .mockReturnValueOnce(0.9) // L89 skip
        .mockReturnValueOnce(0.9) // L99 skip backdoor restart
        .mockReturnValueOnce(0.01) // L109 enter backdoor delete!
        .mockReturnValueOnce(0.0) // L111 pick r2
        .mockReturnValueOnce(0.01); // shouldShieldFromRandomDisruption -> SHIELDED!
      try {
        mutateDarknet();
        expect(GetServer(r2.hostname)).toBe(r2);
        expect(r2.backdoorInstalled).toStrictEqual(true);
      } finally {
        rngBackdoorDeleteShield.mockRestore();
      }

      // 7. Path 4 — mutateDarknet restartRandomServer (L119): shielded when roll = 0.01!
      getServerState(leaf.hostname).authenticatedPIDs = [301];
      const movableForRestart = darknetNetworkUtils.getAllMovableDarknetServers();
      const leafIdxRestart = movableForRestart.findIndex((s) => s.hostname === leaf.hostname);
      const rngRestartRandom = jest
        .spyOn(Math, "random")
        .mockReturnValueOnce(0.0) // L62 pass
        .mockReturnValueOnce(0.9) // L66 skip
        .mockReturnValueOnce(0.9) // L74 skip
        .mockReturnValueOnce(0.9) // L79 skip
        .mockReturnValueOnce(0.9) // L89 skip
        .mockReturnValueOnce(0.9) // L99 skip
        .mockReturnValueOnce(0.9) // L109 skip
        .mockReturnValueOnce(0.01) // L119 enter restartRandomServer!
        .mockReturnValueOnce(randomValueForIndex(leafIdxRestart, movableForRestart.length)) // pick leaf
        .mockReturnValueOnce(0.01) // shield -> SHIELDED!
        .mockReturnValueOnce(0.9) // L124 skip moveRandom
        .mockReturnValueOnce(0.9) // L128 skip addConnections
        .mockReturnValueOnce(0.9) // L134 skip disconnectRandom
        .mockReturnValueOnce(0.9); // L139 skip balance
      try {
        mutateDarknet();
        expect(getServerState(leaf.hostname).authenticatedPIDs).toStrictEqual([301]);
        expect(leaf.serversOnNetwork).toContain(r2.hostname);
      } finally {
        rngRestartRandom.mockRestore();
      }

      // 8. Path 5 — mutateDarknet disconnectRandomServer (L134): shielded when roll = 0.01!
      const movableForDisconn = darknetNetworkUtils.getAllMovableDarknetServers();
      const leafIdxDisconn = movableForDisconn.findIndex((s) => s.hostname === leaf.hostname);
      const rngDisconnRandom = jest
        .spyOn(Math, "random")
        .mockReturnValueOnce(0.0) // L62 pass
        .mockReturnValueOnce(0.9) // L66 skip
        .mockReturnValueOnce(0.9) // L74 skip
        .mockReturnValueOnce(0.9) // L79 skip
        .mockReturnValueOnce(0.9) // L89 skip
        .mockReturnValueOnce(0.9) // L99 skip
        .mockReturnValueOnce(0.9) // L109 skip
        .mockReturnValueOnce(0.9) // L119 skip restartRandom
        .mockReturnValueOnce(0.9) // L124 skip moveRandom
        .mockReturnValueOnce(0.9) // L128 skip addConnections
        .mockReturnValueOnce(0.01) // L134 enter disconnectRandomServer!
        .mockReturnValueOnce(randomValueForIndex(leafIdxDisconn, movableForDisconn.length)) // pick leaf
        .mockReturnValueOnce(0.01) // shield -> SHIELDED!
        .mockReturnValueOnce(0.9); // L139 skip balance
      try {
        mutateDarknet();
        expect(leaf.serversOnNetwork).toContain(r2.hostname);
      } finally {
        rngDisconnRandom.mockRestore();
      }

      // 9. Explicit player-triggered moveDarknetServer & forced frozen deletion are NEVER shielded!
      const rngExplicit = jest.spyOn(Math, "random").mockReturnValue(0.0);
      try {
        expect(moveDarknetServer(leaf, 2, 4)).toStrictEqual(true);
        leaf.maxRam = 0;
        deleteDarknetServer(leaf, true);
        expect(GetServer(leaf.hostname)).toBeNull();
      } finally {
        rngExplicit.mockRestore();
      }

      // Save-file schema stays completely invariant
      const save = getDarkNetSave();
      expect(Object.keys(save).sort()).toStrictEqual(["hasUsedHeartbleed", "storedCycles"]);
    });
  });

  describe("Minimal visible UI (ServerDetailsModal) & DevMenu switch (DarknetDev)", () => {
    test("ServerDetailsModal hides Relay Storm Shield when OFF, on darkweb, on Labyrinth, when stasis-linked, when frozen, or when isolated; renders depth-2 when ON; stays cached on 5Hz ticks; reacts live; and uses single-BFS across all 9 relay flags", () => {
      const { r1, leaf, isolated } = setupDeterministicRelayChain();
      leaf.caches = [];
      addCacheToServer(leaf, false);
      leaf.blockedRam = 4;
      leaf.updateRamUsed(4);

      const shieldSpy = jest.spyOn(darknetNetworkUtils, "computeDarknetRelayStormShield");

      // 1. Flag OFF on runnable movable leaf -> 0 calls, 0 lines
      const hostOff = renderInTheme(
        React.createElement(ServerDetailsModal, { open: true, onClose: jest.fn(), server: leaf, classes: {} }),
      );
      expect(document.body.textContent).not.toContain("Relay Storm Shield:");
      expect(shieldSpy).not.toHaveBeenCalled();

      // 2. Live OFF -> ON toggle -> single-flag calls computeDarknetRelayStormShield once, renders depth-2 (30.9%), stays at 1 call across 10 idle 5Hz ticks
      act(() => {
        setDarknetFlag("darknetRelayStormShield", true);
        notifyDarknetStateChanged();
      });
      expect(shieldSpy).toHaveBeenCalledTimes(1);
      expect(shieldSpy).toHaveBeenCalledWith(leaf.hostname);
      expect(document.body.textContent).toContain("Relay Storm Shield: depth 2 (30.9% storm/drift resist)");

      for (let i = 0; i < 10; i++) {
        act(() => {
          GameCycleEvents.emit();
        });
      }
      expect(shieldSpy).toHaveBeenCalledTimes(1);

      // DarknetEvents.emit() invalidates cache cleanly
      act(() => {
        DarknetEvents.emit();
      });
      expect(shieldSpy).toHaveBeenCalledTimes(2);

      // Live ON -> OFF hides line with 0 extra calls
      act(() => {
        setDarknetFlag("darknetRelayStormShield", false);
        notifyDarknetStateChanged();
      });
      expect(document.body.textContent).not.toContain("Relay Storm Shield:");
      expect(shieldSpy).toHaveBeenCalledTimes(2);
      unmountContainer(hostOff);

      // 3. Stasis-linked (r1), frozen (maxRam=0), darkweb, Labyrinth (mutated depth=7), and isolated -> hidden!
      setDarknetFlag("darknetRelayStormShield", true);
      shieldSpy.mockClear();

      const hostStasis = renderInTheme(
        React.createElement(ServerDetailsModal, { open: true, onClose: jest.fn(), server: r1, classes: {} }),
      );
      expect(document.body.textContent).not.toContain("Relay Storm Shield:");
      expect(shieldSpy).not.toHaveBeenCalled();
      unmountContainer(hostStasis);

      leaf.maxRam = 0;
      const hostFrozen = renderInTheme(
        React.createElement(ServerDetailsModal, { open: true, onClose: jest.fn(), server: leaf, classes: {} }),
      );
      expect(document.body.textContent).not.toContain("Relay Storm Shield:");
      expect(shieldSpy).not.toHaveBeenCalled();
      unmountContainer(hostFrozen);
      leaf.maxRam = 32;

      const darkwebServer = getDarknetServerOrThrow(SpecialServers.DarkWeb);
      const hostDarkweb = renderInTheme(
        React.createElement(ServerDetailsModal, { open: true, onClose: jest.fn(), server: darkwebServer, classes: {} }),
      );
      expect(document.body.textContent).not.toContain("Relay Storm Shield:");
      expect(shieldSpy).not.toHaveBeenCalled();
      unmountContainer(hostDarkweb);

      const lab = getLabyrinthDetails().lab;
      if (lab) {
        connectServers(r1, lab);
        const origRam = lab.maxRam;
        const origAdmin = lab.hasAdminRights;
        const origDepth = lab.depth;
        const origStat = lab.isStationary;
        try {
          lab.maxRam = 128;
          lab.hasAdminRights = true;
          lab.depth = 7;
          lab.isStationary = false;
          const hostLab = renderInTheme(
            React.createElement(ServerDetailsModal, { open: true, onClose: jest.fn(), server: lab, classes: {} }),
          );
          expect(document.body.textContent).not.toContain("Relay Storm Shield:");
          expect(shieldSpy).not.toHaveBeenCalled();
          unmountContainer(hostLab);
        } finally {
          lab.maxRam = origRam;
          lab.hasAdminRights = origAdmin;
          lab.depth = origDepth;
          lab.isStationary = origStat;
        }
      }

      const hostIso = renderInTheme(
        React.createElement(ServerDetailsModal, { open: true, onClose: jest.fn(), server: isolated, classes: {} }),
      );
      expect(document.body.textContent).not.toContain("Relay Storm Shield:");
      unmountContainer(hostIso);

      // 4. All 9 relay flags ON together on movable authenticated leaf -> strictly ONE single-BFS computeDarknetRelayStatus & 1 GetAllServers scan, rendering all 9 lines!
      setDarknetFlag("darknetSignalRelay", true);
      setDarknetFlag("darknetRelayCacheBoost", true);
      setDarknetFlag("darknetRelayPhishingBoost", true);
      setDarknetFlag("darknetRelayRamReallocBoost", true);
      setDarknetFlag("darknetRelayMigrationBoost", true);
      setDarknetFlag("darknetRelayStockPromoBoost", true);
      setDarknetFlag("darknetRelayStasisAccel", true);
      setDarknetFlag("darknetRelayHeartbleedBoost", true);
      setDarknetFlag("darknetRelayStormShield", true);

      const getAllServersSpy = jest.spyOn(AllServersModule, "GetAllServers");
      const statusSpy = jest.spyOn(darknetNetworkUtils, "computeDarknetRelayStatus");
      renderInTheme(
        React.createElement(ServerDetailsModal, { open: true, onClose: jest.fn(), server: leaf, classes: {} }),
      );
      expect(getAllServersSpy).toHaveBeenCalledTimes(1);
      expect(statusSpy).toHaveBeenCalledTimes(1);
      expect(document.body.textContent).toContain("Signal Relay: depth 2 (-10.3% auth time)");
      expect(document.body.textContent).toContain("Relay Cache Resonance: depth 2 (+20.6% cache payout)");
      expect(document.body.textContent).toContain("Relay Phishing Synergy: depth 2 (-8.2% time, +14.4% yield)");
      expect(document.body.textContent).toContain("Relay RAM Liberation: depth 2 (-8.2% time, +16.5% RAM)");
      expect(document.body.textContent).toContain("Relay Migration Surge: depth 2 (-8.2% time, +20.6% charge)");
      expect(document.body.textContent).toContain("Relay Stock Propaganda: depth 2 (-8.2% time, +18.5% promo)");
      expect(document.body.textContent).toContain("Relay Stasis Sync: depth 2 (-14.4% stasis time)");
      expect(document.body.textContent).toContain("Relay Heartbleed Synergy: depth 2 (-10.3% time, +1 log)");
      expect(document.body.textContent).toContain("Relay Storm Shield: depth 2 (30.9% storm/drift resist)");
    });

    test("DarknetDev renders 11th Experimental: Relay Storm Shield switch OFF by default and toggles flag with DarknetEvents notification", () => {
      const autoExpandValue = {
        data: { DEVMENU_DarknetDev: true },
        set: jest.fn(),
      };
      const devHost = renderInTheme(
        React.createElement(AutoExpandContext.Provider, { value: autoExpandValue }, React.createElement(DarknetDev)),
      );
      expect(devHost.textContent).toContain("Experimental: Relay Storm Shield");

      const checkboxes = Array.from(devHost.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'));
      expect(checkboxes.length).toStrictEqual(13);
      const stormShieldCheckbox = checkboxes[10];
      expect(stormShieldCheckbox.checked).toStrictEqual(false);
      expect(isDarknetFlagEnabled("darknetRelayStormShield")).toStrictEqual(false);

      const listener = jest.fn();
      const unsub = DarknetEvents.subscribe(listener);
      try {
        act(() => {
          stormShieldCheckbox.click();
        });
        expect(isDarknetFlagEnabled("darknetRelayStormShield")).toStrictEqual(true);
        expect(stormShieldCheckbox.checked).toStrictEqual(true);
        expect(listener).toHaveBeenCalledTimes(1);

        act(() => {
          stormShieldCheckbox.click();
        });
        expect(isDarknetFlagEnabled("darknetRelayStormShield")).toStrictEqual(false);
        expect(stormShieldCheckbox.checked).toStrictEqual(false);
        expect(listener).toHaveBeenCalledTimes(2);
      } finally {
        unsub();
      }
    });
  });
});
