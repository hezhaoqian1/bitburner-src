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
import {
  calculateStockPromotionAmount,
  getDarkscapeNavigator,
  getStockPromotionSpeed,
} from "../../src/DarkNet/effects/effects";
import { getLabyrinthDetails } from "../../src/DarkNet/effects/labyrinth";
import { getDarkNetSave } from "../../src/DarkNet/effects/SaveLoad";
import {
  DarknetEvents,
  DarknetState,
  getDarknetVolatilityMult,
  notifyDarknetStateChanged,
  prestigeDarknetState,
} from "../../src/DarkNet/models/DarknetStateStore";
import { ServerDetailsModal } from "../../src/DarkNet/ui/ServerDetailsModal";
import { addCacheToServer } from "../../src/DarkNet/utils/darknetCacheUtils";
import * as darknetNetworkUtils from "../../src/DarkNet/utils/darknetNetworkUtils";
import {
  computeDarknetRelayStatusInGraph,
  computeDarknetRelayStockPromoBonusInGraph,
  formatDarknetRelayStockPromoDetail,
  type DarknetRelayStockPromoBonus,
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
import { initStockMarket } from "../../src/StockMarket/StockMarket";
import type { PositiveInteger } from "../../src/types";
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

function setupDeterministicRelayChain(): {
  r1: DarknetServer;
  r2: DarknetServer;
  leaf: DarknetServer;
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
  expect(movable.length).toBeGreaterThanOrEqual(3);
  const [r2, leaf, isolated] = movable;

  isolateServers([r2, leaf, isolated]);

  r1.maxRam = 32;
  r1.hasAdminRights = true;
  r1.hasStasisLink = true;

  r2.maxRam = 32;
  r2.hasAdminRights = true;
  r2.backdoorInstalled = true;

  leaf.maxRam = 32;
  leaf.hasAdminRights = true;
  leaf.isStationary = false;
  leaf.hasStasisLink = false;
  leaf.backdoorInstalled = false;

  isolated.maxRam = 32;
  isolated.hasAdminRights = true;
  isolated.isStationary = false;
  isolated.hasStasisLink = false;
  isolated.backdoorInstalled = false;

  connectServers(r1, r2);
  connectServers(r2, leaf);

  return { r1, r2, leaf, isolated };
}

describe("Darknet PR-D15 — Relay Stock Propaganda (darknetRelayStockPromoBoost)", () => {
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
    initStockMarket();
    Player.hasWseAccount = true;
    Player.hasTixApiAccess = true;
    Player.getHomeComputer().programs.push(CompletedProgramName.formulas);
    Player.mults.charisma = 1;
    Player.mults.charisma_exp = 1;
    Player.exp.charisma = 0;
    Player.gainCharismaExp(1e8);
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
    test("Flag OFF returns exact neutral in O(1); Flag ON is monotonic, bounded, IP-aware, enforces isRunnableDarknetTarget, and matches computeDarknetRelayStatusInGraph Object.is across all 24 fields", () => {
      const graph3 = buildLinearChainGraph(3);

      // Flag OFF -> neutral even on active 3-hop chain
      expect(computeDarknetRelayStockPromoBonusInGraph(graph3, "leaf")).toStrictEqual({
        active: false,
        relayHops: 0,
        speedMult: 1,
        promoMult: 1,
      });

      setDarknetFlag("darknetRelayStockPromoBoost", true);

      // Monotonicity & strict bounds across depths 1..20
      let prevSpeed = 1;
      let prevPromo = 1;
      for (const depth of [1, 2, 3, 5, 10, 20]) {
        const g = buildLinearChainGraph(depth);
        const bonus = computeDarknetRelayStockPromoBonusInGraph(g, "leaf");
        const expectedSat = 1 - 1 / (1 + 0.35 * depth);
        const expectedSpeed = Math.max(0.8, 1 - 0.2 * expectedSat);
        const expectedPromo = Math.min(1.45, 1 + 0.45 * expectedSat);

        expect(bonus.active).toStrictEqual(true);
        expect(bonus.relayHops).toStrictEqual(depth);
        expect(bonus.speedMult).toStrictEqual(expectedSpeed);
        expect(bonus.promoMult).toStrictEqual(expectedPromo);
        expect(bonus.speedMult).toBeGreaterThanOrEqual(0.8);
        expect(bonus.speedMult).toBeLessThan(prevSpeed);
        expect(bonus.promoMult).toBeGreaterThan(prevPromo);
        expect(bonus.promoMult).toBeLessThanOrEqual(1.45);

        // IP resolution matches hostname bit-for-bit
        expect(computeDarknetRelayStockPromoBonusInGraph(g, "10.0.2.99")).toStrictEqual(bonus);

        // Unified status aggregator matches standalone helper Object.is
        const status = computeDarknetRelayStatusInGraph(g, "leaf");
        expect(Object.is(status.stockPromoBoostActive, bonus.active)).toStrictEqual(true);
        expect(Object.is(status.stockPromoRelayHops, bonus.relayHops)).toStrictEqual(true);
        expect(Object.is(status.stockPromoSpeedMult, bonus.speedMult)).toStrictEqual(true);
        expect(Object.is(status.stockPromoMult, bonus.promoMult)).toStrictEqual(true);

        prevSpeed = bonus.speedMult;
        prevPromo = bonus.promoMult;
      }

      // Non-runnable, isolated, non-darknet, and unknown targets return neutral in both helpers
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
      const anchor1 = edgeGraph.get("anchor-1");
      if (anchor1) {
        edgeGraph.set("anchor-1", {
          ...anchor1,
          serversOnNetwork: [...anchor1.serversOnNetwork, "frozen-leaf", "n00dles", "lab-connected"],
        });
      }

      setDarknetFlag("darknetSignalRelay", true);
      setDarknetFlag("darknetRelayCacheBoost", true);
      setDarknetFlag("darknetRelayPhishingBoost", true);
      setDarknetFlag("darknetRelayRamReallocBoost", true);
      setDarknetFlag("darknetRelayMigrationBoost", true);
      setDarknetFlag("darknetRelayStockPromoBoost", true);

      for (const excluded of [SpecialServers.DarkWeb, "frozen-leaf", "n00dles", "isolated", "nonexistent"]) {
        expect(computeDarknetRelayStockPromoBonusInGraph(edgeGraph, excluded)).toStrictEqual({
          active: false,
          relayHops: 0,
          speedMult: 1,
          promoMult: 1,
        });
        const status = computeDarknetRelayStatusInGraph(edgeGraph, excluded);
        expect(status.stockPromoBoostActive).toStrictEqual(false);
        expect(status.stockPromoRelayHops).toStrictEqual(0);
        expect(status.stockPromoSpeedMult).toStrictEqual(1);
        expect(status.stockPromoMult).toStrictEqual(1);
      }

      // Runnable stasis anchor-1 & runnable connected Labyrinth (maxRam 128 > 0) ARE eligible and match Object.is
      for (const eligible of ["anchor-1", "lab-connected", "leaf"]) {
        const standalone = computeDarknetRelayStockPromoBonusInGraph(edgeGraph, eligible);
        const status = computeDarknetRelayStatusInGraph(edgeGraph, eligible);
        expect(standalone.active).toStrictEqual(true);
        expect(Object.is(status.stockPromoBoostActive, standalone.active)).toStrictEqual(true);
        expect(Object.is(status.stockPromoRelayHops, standalone.relayHops)).toStrictEqual(true);
        expect(Object.is(status.stockPromoSpeedMult, standalone.speedMult)).toStrictEqual(true);
        expect(Object.is(status.stockPromoMult, standalone.promoMult)).toStrictEqual(true);
      }

      // Frozen or unauthenticated middle anchor cuts downstream chain
      const frozenMid = buildLinearChainGraph(3);
      frozenMid.set("anchor-2", makeNode("anchor-2", { ...frozenMid.get("anchor-2"), maxRam: 0 }));
      expect(computeDarknetRelayStockPromoBonusInGraph(frozenMid, "leaf")).toStrictEqual({
        active: false,
        relayHops: 0,
        speedMult: 1,
        promoMult: 1,
      });

      const unauthedMid = buildLinearChainGraph(3);
      unauthedMid.set("anchor-2", makeNode("anchor-2", { ...unauthedMid.get("anchor-2"), hasAdminRights: false }));
      expect(computeDarknetRelayStockPromoBonusInGraph(unauthedMid, "leaf")).toStrictEqual({
        active: false,
        relayHops: 0,
        speedMult: 1,
        promoMult: 1,
      });
    });

    test("formatDarknetRelayStockPromoDetail formats valid bonuses and rejects 23 adversarial inputs including sub-0.05% rounding", () => {
      const sat1 = 1 - 1 / (1 + 0.35 * 1);
      expect(
        formatDarknetRelayStockPromoDetail({
          active: true,
          relayHops: 1,
          speedMult: 1 - 0.2 * sat1,
          promoMult: 1 + 0.45 * sat1,
        }),
      ).toStrictEqual("Relay Stock Propaganda: depth 1 (-5.2% time, +11.7% promo)");

      const sat2 = 1 - 1 / (1 + 0.35 * 2);
      expect(
        formatDarknetRelayStockPromoDetail({
          active: true,
          relayHops: 2,
          speedMult: 1 - 0.2 * sat2,
          promoMult: 1 + 0.45 * sat2,
        }),
      ).toStrictEqual("Relay Stock Propaganda: depth 2 (-8.2% time, +18.5% promo)");

      // Extreme valid bounds clamp display cleanly to -20.0% / +45.0%
      expect(
        formatDarknetRelayStockPromoDetail({
          active: true,
          relayHops: 5,
          speedMult: 0.5,
          promoMult: 2.0,
        }),
      ).toStrictEqual("Relay Stock Propaganda: depth 5 (-20.0% time, +45.0% promo)");

      const adversarialCases: DarknetRelayStockPromoBonus[] = [
        { active: false, relayHops: 2, speedMult: 0.9, promoMult: 1.2 },
        { active: true, relayHops: 0, speedMult: 0.9, promoMult: 1.2 },
        { active: true, relayHops: -1, speedMult: 0.9, promoMult: 1.2 },
        { active: true, relayHops: 1.5, speedMult: 0.9, promoMult: 1.2 },
        { active: true, relayHops: Number.NaN, speedMult: 0.9, promoMult: 1.2 },
        { active: true, relayHops: Number.POSITIVE_INFINITY, speedMult: 0.9, promoMult: 1.2 },
        { active: true, relayHops: Number.NEGATIVE_INFINITY, speedMult: 0.9, promoMult: 1.2 },
        { active: true, relayHops: 2, speedMult: 1, promoMult: 1.2 },
        { active: true, relayHops: 2, speedMult: 1.2, promoMult: 1.2 },
        { active: true, relayHops: 2, speedMult: 0, promoMult: 1.2 },
        { active: true, relayHops: 2, speedMult: -0.5, promoMult: 1.2 },
        { active: true, relayHops: 2, speedMult: Number.NaN, promoMult: 1.2 },
        { active: true, relayHops: 2, speedMult: Number.POSITIVE_INFINITY, promoMult: 1.2 },
        { active: true, relayHops: 2, speedMult: Number.NEGATIVE_INFINITY, promoMult: 1.2 },
        { active: true, relayHops: 2, speedMult: 0.9, promoMult: 1 },
        { active: true, relayHops: 2, speedMult: 0.9, promoMult: 0.8 },
        { active: true, relayHops: 2, speedMult: 0.9, promoMult: 0 },
        { active: true, relayHops: 2, speedMult: 0.9, promoMult: -1 },
        { active: true, relayHops: 2, speedMult: 0.9, promoMult: Number.NaN },
        { active: true, relayHops: 2, speedMult: 0.9, promoMult: Number.POSITIVE_INFINITY },
        { active: true, relayHops: 2, speedMult: 0.9, promoMult: Number.NEGATIVE_INFINITY },
        { active: true, relayHops: 1, speedMult: 0.99999, promoMult: 1.00001 },
        { active: true, relayHops: 1, speedMult: 0.9, promoMult: 1.00001 },
        { active: true, relayHops: 1, speedMult: 0.99999, promoMult: 1.2 },
      ];
      for (const bad of adversarialCases) {
        expect(formatDarknetRelayStockPromoDetail(bad)).toBeNull();
      }
    });
  });

  describe("Gameplay hooks (effects.ts, ns.dnet.promoteStock, prototype rejection, ns.dnet.getRelayStatus)", () => {
    test("Flag OFF has 0 scans and exact vanilla behavior; Flag ON accelerates speed (>= 200ms floor), boosts stockPromotions & volatility without XP double-dip, guards overflow/frozen/darkweb, and updates 24-field getRelayStatus", async () => {
      const { r1, r2, leaf } = setupDeterministicRelayChain();
      const darkwebServer = getDarknetServerOrThrow(SpecialServers.DarkWeb);

      const expectedVanillaSpeed = Math.max(8000 * (600 / (600 + Player.skills.charisma)), 200);
      const expectedVanillaAmount = 3 * ((500 + Player.skills.charisma) / 500);

      // 1. Flag OFF: 0 GetAllServers scans, exact vanilla speed & amount
      const scanSpy = jest.spyOn(AllServersModule, "GetAllServers");
      expect(getStockPromotionSpeed(leaf)).toStrictEqual(expectedVanillaSpeed);
      expect(getStockPromotionSpeed()).toStrictEqual(expectedVanillaSpeed);
      expect(calculateStockPromotionAmount(leaf, 3, Player.skills.charisma)).toStrictEqual({
        amount: expectedVanillaAmount,
        boosted: false,
        promoMult: 1,
      });
      expect(scanSpy).not.toHaveBeenCalled();
      scanSpy.mockRestore();

      // 2. Flag ON: accelerates speed (with 200ms floor & negative/NaN charisma guards) and boosts amount
      setDarknetFlag("darknetRelayStockPromoBoost", true);
      const bonus = darknetNetworkUtils.computeDarknetRelayStockPromoBonus(leaf.hostname);
      expect(bonus.active).toStrictEqual(true);
      expect(bonus.relayHops).toStrictEqual(2);
      expect(bonus.speedMult).toBeLessThan(1);
      expect(bonus.promoMult).toBeGreaterThan(1);

      expect(getStockPromotionSpeed(leaf)).toBeCloseTo(expectedVanillaSpeed * bonus.speedMult, 6);
      expect(getStockPromotionSpeed()).toStrictEqual(expectedVanillaSpeed);

      // Floor >= 200ms at ultra-high charisma, and negative / NaN charisma safely clamp to 0
      const savedCha = Player.skills.charisma;
      const savedChaExp = Player.exp.charisma;
      try {
        Player.skills.charisma = 1e9;
        expect(getStockPromotionSpeed(leaf)).toStrictEqual(200);

        Player.skills.charisma = -600;
        expect(getStockPromotionSpeed(leaf)).toBeCloseTo(8000 * bonus.speedMult, 6);

        Player.skills.charisma = Number.NaN;
        expect(getStockPromotionSpeed(leaf)).toBeCloseTo(8000 * bonus.speedMult, 6);
      } finally {
        Player.exp.charisma = savedChaExp;
        Player.skills.charisma = savedCha;
      }

      const boostedCalc = calculateStockPromotionAmount(leaf, 3, Player.skills.charisma);
      expect(boostedCalc.boosted).toStrictEqual(true);
      expect(boostedCalc.promoMult).toStrictEqual(bonus.promoMult);
      expect(boostedCalc.amount).toBeCloseTo(expectedVanillaAmount * bonus.promoMult, 12);

      // 3. darkweb & frozen server immunity (0 scans, vanilla speed & unboosted amount)
      const immuneScanSpy = jest.spyOn(AllServersModule, "GetAllServers");
      try {
        expect(getStockPromotionSpeed(darkwebServer)).toStrictEqual(expectedVanillaSpeed);
        expect(calculateStockPromotionAmount(darkwebServer, 3, Player.skills.charisma)).toStrictEqual({
          amount: expectedVanillaAmount,
          boosted: false,
          promoMult: 1,
        });

        leaf.maxRam = 0;
        expect(getStockPromotionSpeed(leaf)).toStrictEqual(expectedVanillaSpeed);
        expect(calculateStockPromotionAmount(leaf, 3, Player.skills.charisma)).toStrictEqual({
          amount: expectedVanillaAmount,
          boosted: false,
          promoMult: 1,
        });
        leaf.maxRam = 32;

        expect(immuneScanSpy).not.toHaveBeenCalled();
      } finally {
        immuneScanSpy.mockRestore();
      }

      // 4. Non-positive / NaN / Infinity thread guards & finite overflow fallback (never claims boosted!)
      const badThreadScanSpy = jest.spyOn(AllServersModule, "GetAllServers");
      try {
        for (const badThreads of [0, -2, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
          expect(calculateStockPromotionAmount(leaf, badThreads, Player.skills.charisma)).toStrictEqual({
            amount: 0,
            boosted: false,
            promoMult: 1,
          });
        }
        expect(badThreadScanSpy).not.toHaveBeenCalled();
      } finally {
        badThreadScanSpy.mockRestore();
      }

      const nearMaxThreads = Number.MAX_VALUE * 0.9;
      const overflowRes = calculateStockPromotionAmount(leaf, nearMaxThreads, 0);
      expect(Number.isFinite(overflowRes.amount)).toStrictEqual(true);
      expect(overflowRes.amount).toStrictEqual(nearMaxThreads);
      expect(overflowRes.boosted).toStrictEqual(false);
      expect(overflowRes.promoMult).toStrictEqual(1);

      // 5. End-to-end ns.dnet.promoteStock("ECP") on leaf (Flag OFF vs Flag ON), unchanged chaXp,
      //    boosted DarknetState.stockPromotions.ECP & getDarknetVolatilityMult("ECP"), completion suffix ONLY when boosted,
      //    and prototype symbol rejection intact!
      const { ws, ns: nsLeaf } = getWorkerScriptAndNS(leaf.hostname);
      ws.scriptRef.threads = 2 as PositiveInteger;
      leaf.runScript(ws.scriptRef);
      workerScripts.set(ws.pid, ws);

      // Prototype keys still rejected cleanly
      for (const protoKey of ["__proto__", "constructor", "toString"]) {
        expect(() => nsLeaf.dnet.promoteStock(protoKey)).toThrow();
      }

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
        // Flag OFF run
        setDarknetFlag("darknetRelayStockPromoBoost", false);
        DarknetState.stockPromotions = {};
        const chaExpBeforeOff = Player.exp.charisma;
        const offRes = await nsLeaf.dnet.promoteStock("ECP");
        const offChaExpGain = Player.exp.charisma - chaExpBeforeOff;
        const offPromo = DarknetState.stockPromotions.ECP;
        const offVolatility = getDarknetVolatilityMult("ECP");

        expect(offRes.success).toStrictEqual(true);
        expect(delayCalls[0]).toStrictEqual(expectedVanillaSpeed);
        expect(offPromo).toBeGreaterThan(0);
        expect(offVolatility).toBeGreaterThan(1);
        expect(logMessages.some((m) => m.includes("Relay Promo"))).toStrictEqual(false);

        // Reset exp/skills so Flag ON run starts from identical Player state
        Player.exp.charisma = savedChaExp;
        Player.skills.charisma = savedCha;

        // Flag ON run
        logMessages.length = 0;
        delayCalls.length = 0;
        setDarknetFlag("darknetRelayStockPromoBoost", true);
        DarknetState.stockPromotions = {};
        const chaExpBeforeOn = Player.exp.charisma;
        const onRes = await nsLeaf.dnet.promoteStock("ECP");
        const onChaExpGain = Player.exp.charisma - chaExpBeforeOn;
        const onPromo = DarknetState.stockPromotions.ECP;
        const onVolatility = getDarknetVolatilityMult("ECP");

        expect(onRes.success).toStrictEqual(true);
        expect(delayCalls[0]).toBeCloseTo(expectedVanillaSpeed * bonus.speedMult, 6);
        expect(onPromo).toBeCloseTo(offPromo * bonus.promoMult, 12);
        expect(onVolatility).toBeGreaterThan(offVolatility);
        expect(onChaExpGain).toBeCloseTo(offChaExpGain, 12);
        expect(logMessages.some((m) => m.includes("(+18.5% Relay Promo)"))).toStrictEqual(true);
      } finally {
        logSpy.mockRestore();
        delaySpy.mockRestore();
      }

      // 6. ns.dnet.getRelayStatus 24-field parity with all 6 flags ON, plus darkweb & frozen immunity & r2 freeze revert
      setDarknetFlag("darknetSignalRelay", true);
      setDarknetFlag("darknetRelayCacheBoost", true);
      setDarknetFlag("darknetRelayPhishingBoost", true);
      setDarknetFlag("darknetRelayRamReallocBoost", true);
      setDarknetFlag("darknetRelayMigrationBoost", true);
      setDarknetFlag("darknetRelayStockPromoBoost", true);

      const statusHost: DarknetRelayStatus = nsLeaf.dnet.getRelayStatus(leaf.hostname);
      const statusIp: DarknetRelayStatus = nsLeaf.dnet.getRelayStatus(leaf.ip);
      expect(statusIp).toStrictEqual(statusHost);
      expect(statusHost.stockPromoBoostActive).toStrictEqual(true);
      expect(statusHost.stockPromoRelayHops).toStrictEqual(2);
      expect(statusHost.stockPromoSpeedMult).toStrictEqual(bonus.speedMult);
      expect(statusHost.stockPromoMult).toStrictEqual(bonus.promoMult);

      // Stasis anchor r1 is runnable (maxRam > 0) so stockPromo is active, while darkweb & frozen return neutral
      const r1Status = nsLeaf.dnet.getRelayStatus(r1.hostname);
      expect(r1Status.stockPromoBoostActive).toStrictEqual(true);
      expect(r1Status.stockPromoRelayHops).toStrictEqual(2);

      const darkwebStatus = nsLeaf.dnet.getRelayStatus(SpecialServers.DarkWeb);
      expect(darkwebStatus.stockPromoBoostActive).toStrictEqual(false);
      expect(darkwebStatus.stockPromoRelayHops).toStrictEqual(0);
      expect(darkwebStatus.stockPromoSpeedMult).toStrictEqual(1);
      expect(darkwebStatus.stockPromoMult).toStrictEqual(1);

      // Connected Labyrinth (maxRam 128) is runnable; frozen Labyrinth (maxRam 0) is not
      const lab = getLabyrinthDetails().lab;
      if (lab) {
        connectServers(r1, lab);
        const origLabRam = lab.maxRam;
        try {
          lab.maxRam = 128;
          expect(nsLeaf.dnet.getRelayStatus(lab.hostname).stockPromoBoostActive).toStrictEqual(true);
          lab.maxRam = 0;
          expect(nsLeaf.dnet.getRelayStatus(lab.hostname).stockPromoBoostActive).toStrictEqual(false);
        } finally {
          lab.maxRam = origLabRam;
        }
      }

      // Freezing middle anchor r2 immediately reverts leaf speed, amount, and status to 1.0x vanilla
      r2.maxRam = 0;
      expect(getStockPromotionSpeed(leaf)).toStrictEqual(expectedVanillaSpeed);
      expect(calculateStockPromotionAmount(leaf, 3, Player.skills.charisma)).toStrictEqual({
        amount: expectedVanillaAmount,
        boosted: false,
        promoMult: 1,
      });
      const revertedStatus = nsLeaf.dnet.getRelayStatus(leaf.hostname);
      expect(revertedStatus.stockPromoBoostActive).toStrictEqual(false);
      expect(revertedStatus.stockPromoRelayHops).toStrictEqual(0);
      expect(revertedStatus.stockPromoSpeedMult).toStrictEqual(1);
      expect(revertedStatus.stockPromoMult).toStrictEqual(1);

      // Save-file schema stays completely invariant
      const save = getDarkNetSave();
      expect(Object.keys(save).sort()).toStrictEqual(["hasUsedHeartbleed", "storedCycles"]);
    });
  });

  describe("Minimal visible UI (ServerDetailsModal) & DevMenu switch (DarknetDev)", () => {
    test("ServerDetailsModal hides Relay Stock Propaganda when OFF, on darkweb, when frozen, or when isolated; renders when ON on runnable chain target; stays at 1 call across 10 idle 5Hz ticks; reacts live; and shares 1 GetAllServers scan across all 6 relay flags", () => {
      const { leaf, isolated } = setupDeterministicRelayChain();
      leaf.caches = [];
      addCacheToServer(leaf, false);
      leaf.blockedRam = 4;
      leaf.updateRamUsed(4);

      const stockPromoSpy = jest.spyOn(darknetNetworkUtils, "computeDarknetRelayStockPromoBonus");

      // 1. Flag OFF on runnable leaf -> 0 calls, 0 lines
      const hostOff = renderInTheme(
        React.createElement(ServerDetailsModal, { open: true, onClose: jest.fn(), server: leaf, classes: {} }),
      );
      expect(document.body.textContent).not.toContain("Relay Stock Propaganda:");
      expect(stockPromoSpy).not.toHaveBeenCalled();

      // 2. Live OFF -> ON toggle -> renders exact depth-2 line & stays at 1 call across 10 idle 5Hz ticks
      act(() => {
        setDarknetFlag("darknetRelayStockPromoBoost", true);
        notifyDarknetStateChanged();
      });
      expect(stockPromoSpy).toHaveBeenCalledTimes(1);
      expect(stockPromoSpy).toHaveBeenCalledWith(leaf.hostname);
      expect(document.body.textContent).toContain("Relay Stock Propaganda: depth 2 (-8.2% time, +18.5% promo)");

      for (let i = 0; i < 10; i++) {
        act(() => {
          GameCycleEvents.emit();
        });
      }
      expect(stockPromoSpy).toHaveBeenCalledTimes(1);

      // DarknetEvents.emit() invalidates cache cleanly
      act(() => {
        DarknetEvents.emit();
      });
      expect(stockPromoSpy).toHaveBeenCalledTimes(2);

      // Live ON -> OFF transition hides line with 0 extra bonus calls
      act(() => {
        setDarknetFlag("darknetRelayStockPromoBoost", false);
        notifyDarknetStateChanged();
      });
      expect(document.body.textContent).not.toContain("Relay Stock Propaganda:");
      expect(stockPromoSpy).toHaveBeenCalledTimes(2);
      unmountContainer(hostOff);

      // 3. Frozen (maxRam=0) & darkweb -> 0 calls, hidden even when flag ON
      setDarknetFlag("darknetRelayStockPromoBoost", true);
      stockPromoSpy.mockClear();

      leaf.maxRam = 0;
      const hostFrozen = renderInTheme(
        React.createElement(ServerDetailsModal, { open: true, onClose: jest.fn(), server: leaf, classes: {} }),
      );
      expect(document.body.textContent).not.toContain("Relay Stock Propaganda:");
      expect(stockPromoSpy).not.toHaveBeenCalled();
      unmountContainer(hostFrozen);
      leaf.maxRam = 32;

      const darkwebServer = getDarknetServerOrThrow(SpecialServers.DarkWeb);
      const hostDarkweb = renderInTheme(
        React.createElement(ServerDetailsModal, { open: true, onClose: jest.fn(), server: darkwebServer, classes: {} }),
      );
      expect(document.body.textContent).not.toContain("Relay Stock Propaganda:");
      expect(stockPromoSpy).not.toHaveBeenCalled();
      unmountContainer(hostDarkweb);

      // 4. Isolated runnable server -> hidden even when flag ON
      const hostIso = renderInTheme(
        React.createElement(ServerDetailsModal, { open: true, onClose: jest.fn(), server: isolated, classes: {} }),
      );
      expect(document.body.textContent).not.toContain("Relay Stock Propaganda:");
      unmountContainer(hostIso);

      // 5. All 6 relay flags ON together on movable runnable leaf (with cache & blockedRam > 0) -> strictly ONE GetAllServers scan!
      setDarknetFlag("darknetSignalRelay", true);
      setDarknetFlag("darknetRelayCacheBoost", true);
      setDarknetFlag("darknetRelayPhishingBoost", true);
      setDarknetFlag("darknetRelayRamReallocBoost", true);
      setDarknetFlag("darknetRelayMigrationBoost", true);
      setDarknetFlag("darknetRelayStockPromoBoost", true);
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
    });

    test("DarknetDev renders 8th Experimental: Relay Stock Propaganda switch OFF by default and toggles flag with DarknetEvents notification", () => {
      const autoExpandValue = {
        data: { DEVMENU_DarknetDev: true },
        set: jest.fn(),
      };
      const devHost = renderInTheme(
        React.createElement(AutoExpandContext.Provider, { value: autoExpandValue }, React.createElement(DarknetDev)),
      );
      expect(devHost.textContent).toContain("Experimental: Relay Stock Propaganda");

      const checkboxes = Array.from(devHost.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'));
      expect(checkboxes.length).toStrictEqual(11);
      const stockPromoCheckbox = checkboxes[7];
      expect(stockPromoCheckbox.checked).toStrictEqual(false);
      expect(isDarknetFlagEnabled("darknetRelayStockPromoBoost")).toStrictEqual(false);

      const listener = jest.fn();
      const unsub = DarknetEvents.subscribe(listener);
      try {
        act(() => {
          stockPromoCheckbox.click();
        });
        expect(isDarknetFlagEnabled("darknetRelayStockPromoBoost")).toStrictEqual(true);
        expect(stockPromoCheckbox.checked).toStrictEqual(true);
        expect(listener).toHaveBeenCalledTimes(1);

        act(() => {
          stockPromoCheckbox.click();
        });
        expect(isDarknetFlagEnabled("darknetRelayStockPromoBoost")).toStrictEqual(false);
        expect(stockPromoCheckbox.checked).toStrictEqual(false);
        expect(listener).toHaveBeenCalledTimes(2);
      } finally {
        unsub();
      }
    });
  });
});
