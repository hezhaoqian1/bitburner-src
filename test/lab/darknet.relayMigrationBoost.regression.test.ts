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
  chargeServerMigration,
  getDarkscapeNavigator,
  getMigrationInductionDuration,
  getServerMigrationChargeValue,
} from "../../src/DarkNet/effects/effects";
import { getLabyrinthDetails } from "../../src/DarkNet/effects/labyrinth";
import { getDarkNetSave } from "../../src/DarkNet/effects/SaveLoad";
import {
  DarknetEvents,
  DarknetState,
  getDarknetTopologyRevision,
  getMigrationProgress,
  notifyDarknetStateChanged,
  prestigeDarknetState,
  setMigrationProgress,
} from "../../src/DarkNet/models/DarknetStateStore";
import { ServerDetailsModal } from "../../src/DarkNet/ui/ServerDetailsModal";
import { addCacheToServer } from "../../src/DarkNet/utils/darknetCacheUtils";
import * as darknetNetworkUtils from "../../src/DarkNet/utils/darknetNetworkUtils";
import {
  computeDarknetRelayMigrationBonusInGraph,
  computeDarknetRelayStatusInGraph,
  formatDarknetRelayMigrationDetail,
  type DarknetRelayMigrationBonus,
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
  getNS,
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
  leaf.difficulty = 5;

  isolated.maxRam = 32;
  isolated.hasAdminRights = true;
  isolated.isStationary = false;
  isolated.hasStasisLink = false;
  isolated.backdoorInstalled = false;
  isolated.difficulty = 5;

  connectServers(r1, r2);
  connectServers(r2, leaf);

  return { r1, r2, leaf, isolated };
}

describe("Darknet PR-D14 — Relay Migration Surge (darknetRelayMigrationBoost)", () => {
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
    test("Flag OFF returns exact neutral in O(1); Flag ON is monotonic, bounded, IP-aware, and matches computeDarknetRelayStatusInGraph Object.is", () => {
      const graph3 = buildLinearChainGraph(3);

      // Flag OFF -> neutral even on active 3-hop chain
      expect(computeDarknetRelayMigrationBonusInGraph(graph3, "leaf")).toStrictEqual({
        active: false,
        relayHops: 0,
        speedMult: 1,
        chargeMult: 1,
      });

      setDarknetFlag("darknetRelayMigrationBoost", true);

      // Monotonicity & strict bounds across depths 1..20
      let prevSpeed = 1;
      let prevCharge = 1;
      for (const depth of [1, 2, 3, 5, 10, 20]) {
        const g = buildLinearChainGraph(depth);
        const bonus = computeDarknetRelayMigrationBonusInGraph(g, "leaf");
        const expectedSat = 1 - 1 / (1 + 0.35 * depth);
        const expectedSpeed = Math.max(0.8, 1 - 0.2 * expectedSat);
        const expectedCharge = Math.min(1.5, 1 + 0.5 * expectedSat);

        expect(bonus.active).toStrictEqual(true);
        expect(bonus.relayHops).toStrictEqual(depth);
        expect(bonus.speedMult).toStrictEqual(expectedSpeed);
        expect(bonus.chargeMult).toStrictEqual(expectedCharge);
        expect(bonus.speedMult).toBeGreaterThanOrEqual(0.8);
        expect(bonus.speedMult).toBeLessThan(prevSpeed);
        expect(bonus.chargeMult).toBeGreaterThan(prevCharge);
        expect(bonus.chargeMult).toBeLessThanOrEqual(1.5);

        // IP resolution matches hostname bit-for-bit
        expect(computeDarknetRelayMigrationBonusInGraph(g, "10.0.2.99")).toStrictEqual(bonus);

        // Unified status aggregator matches standalone helper Object.is
        const status = computeDarknetRelayStatusInGraph(g, "leaf");
        expect(Object.is(status.migrationBoostActive, bonus.active)).toStrictEqual(true);
        expect(Object.is(status.migrationRelayHops, bonus.relayHops)).toStrictEqual(true);
        expect(Object.is(status.migrationSpeedMult, bonus.speedMult)).toStrictEqual(true);
        expect(Object.is(status.migrationChargeMult, bonus.chargeMult)).toStrictEqual(true);

        prevSpeed = bonus.speedMult;
        prevCharge = bonus.chargeMult;
      }

      // Isolated & nonexistent hosts return neutral
      for (const badTarget of ["isolated", "10.0.2.200", "nonexistent", "n00dles"]) {
        expect(computeDarknetRelayMigrationBonusInGraph(graph3, badTarget)).toStrictEqual({
          active: false,
          relayHops: 0,
          speedMult: 1,
          chargeMult: 1,
        });
      }

      // Non-movable targets (stasis anchor, darkweb, depth < 0 / Labyrinth even if !isStationary, stationary, frozen)
      // MUST return neutral migration bonus in BOTH computeDarknetRelayMigrationBonusInGraph and computeDarknetRelayStatusInGraph,
      // while movable backdoored anchor-2 (no stasis) stays active and other relay pillars stay intact!
      const nonMovableGraph = buildLinearChainGraph(3);
      nonMovableGraph.set(
        "lab-mutated",
        makeNode("lab-mutated", {
          ip: "10.0.2.210",
          depth: -1,
          isStationary: false,
          serversOnNetwork: ["anchor-1"],
        }),
      );
      nonMovableGraph.set(
        "stationary-leaf",
        makeNode("stationary-leaf", {
          ip: "10.0.2.211",
          depth: 2,
          isStationary: true,
          serversOnNetwork: ["anchor-1"],
        }),
      );
      nonMovableGraph.set(
        "frozen-leaf",
        makeNode("frozen-leaf", {
          ip: "10.0.2.212",
          depth: 2,
          maxRam: 0,
          serversOnNetwork: ["anchor-1"],
        }),
      );
      const anchor1Node = nonMovableGraph.get("anchor-1");
      if (anchor1Node) {
        nonMovableGraph.set("anchor-1", {
          ...anchor1Node,
          serversOnNetwork: [...anchor1Node.serversOnNetwork, "lab-mutated", "stationary-leaf", "frozen-leaf"],
        });
      }

      setDarknetFlag("darknetSignalRelay", true);
      setDarknetFlag("darknetRelayCacheBoost", true);
      setDarknetFlag("darknetRelayPhishingBoost", true);
      setDarknetFlag("darknetRelayRamReallocBoost", true);
      setDarknetFlag("darknetRelayMigrationBoost", true);

      for (const nonMovableHost of [
        "anchor-1",
        SpecialServers.DarkWeb,
        "lab-mutated",
        "stationary-leaf",
        "frozen-leaf",
      ]) {
        expect(computeDarknetRelayMigrationBonusInGraph(nonMovableGraph, nonMovableHost)).toStrictEqual({
          active: false,
          relayHops: 0,
          speedMult: 1,
          chargeMult: 1,
        });
        const status = computeDarknetRelayStatusInGraph(nonMovableGraph, nonMovableHost);
        expect(status.migrationBoostActive).toStrictEqual(false);
        expect(status.migrationRelayHops).toStrictEqual(0);
        expect(status.migrationSpeedMult).toStrictEqual(1);
        expect(status.migrationChargeMult).toStrictEqual(1);
        // Other relay pillars remain active on connected non-movable nodes (e.g. anchor-1)
        if (nonMovableHost === "anchor-1") {
          expect(status.signalRelayActive).toStrictEqual(true);
          expect(status.cacheBoostActive).toStrictEqual(true);
          expect(status.phishingBoostActive).toStrictEqual(true);
          expect(status.ramReallocBoostActive).toStrictEqual(true);
        }
      }

      // Movable backdoored anchor-2 (hasStasisLink: false, isStationary: false, depth >= 0, maxRam > 0) IS eligible
      const anchor2Mig = computeDarknetRelayMigrationBonusInGraph(nonMovableGraph, "anchor-2");
      expect(anchor2Mig.active).toStrictEqual(true);
      expect(anchor2Mig.relayHops).toStrictEqual(3);
      const anchor2Status = computeDarknetRelayStatusInGraph(nonMovableGraph, "anchor-2");
      expect(Object.is(anchor2Status.migrationBoostActive, anchor2Mig.active)).toStrictEqual(true);
      expect(Object.is(anchor2Status.migrationRelayHops, anchor2Mig.relayHops)).toStrictEqual(true);
      expect(Object.is(anchor2Status.migrationSpeedMult, anchor2Mig.speedMult)).toStrictEqual(true);
      expect(Object.is(anchor2Status.migrationChargeMult, anchor2Mig.chargeMult)).toStrictEqual(true);

      resetDarknetFlags();
      setDarknetFlag("darknetRelayMigrationBoost", true);

      // Frozen or unauthenticated middle anchor cuts downstream chain
      const frozenGraph = buildLinearChainGraph(3);
      frozenGraph.set("anchor-2", makeNode("anchor-2", { ...frozenGraph.get("anchor-2"), maxRam: 0 }));
      expect(computeDarknetRelayMigrationBonusInGraph(frozenGraph, "leaf")).toStrictEqual({
        active: false,
        relayHops: 0,
        speedMult: 1,
        chargeMult: 1,
      });

      const unauthedGraph = buildLinearChainGraph(3);
      unauthedGraph.set("anchor-2", makeNode("anchor-2", { ...unauthedGraph.get("anchor-2"), hasAdminRights: false }));
      expect(computeDarknetRelayMigrationBonusInGraph(unauthedGraph, "leaf")).toStrictEqual({
        active: false,
        relayHops: 0,
        speedMult: 1,
        chargeMult: 1,
      });
    });

    test("formatDarknetRelayMigrationDetail formats valid bonuses and rejects 20 adversarial inputs", () => {
      const sat1 = 1 - 1 / (1 + 0.35 * 1);
      expect(
        formatDarknetRelayMigrationDetail({
          active: true,
          relayHops: 1,
          speedMult: 1 - 0.2 * sat1,
          chargeMult: 1 + 0.5 * sat1,
        }),
      ).toStrictEqual("Relay Migration Surge: depth 1 (-5.2% time, +13.0% charge)");

      const sat2 = 1 - 1 / (1 + 0.35 * 2);
      expect(
        formatDarknetRelayMigrationDetail({
          active: true,
          relayHops: 2,
          speedMult: 1 - 0.2 * sat2,
          chargeMult: 1 + 0.5 * sat2,
        }),
      ).toStrictEqual("Relay Migration Surge: depth 2 (-8.2% time, +20.6% charge)");

      // Extreme valid bounds clamp display cleanly to -20.0% / +50.0%
      expect(
        formatDarknetRelayMigrationDetail({
          active: true,
          relayHops: 5,
          speedMult: 0.5,
          chargeMult: 2.0,
        }),
      ).toStrictEqual("Relay Migration Surge: depth 5 (-20.0% time, +50.0% charge)");

      const adversarialCases: DarknetRelayMigrationBonus[] = [
        { active: false, relayHops: 2, speedMult: 0.9, chargeMult: 1.2 },
        { active: true, relayHops: 0, speedMult: 0.9, chargeMult: 1.2 },
        { active: true, relayHops: -1, speedMult: 0.9, chargeMult: 1.2 },
        { active: true, relayHops: 1.5, speedMult: 0.9, chargeMult: 1.2 },
        { active: true, relayHops: Number.NaN, speedMult: 0.9, chargeMult: 1.2 },
        { active: true, relayHops: Number.POSITIVE_INFINITY, speedMult: 0.9, chargeMult: 1.2 },
        { active: true, relayHops: Number.NEGATIVE_INFINITY, speedMult: 0.9, chargeMult: 1.2 },
        { active: true, relayHops: 2, speedMult: 1, chargeMult: 1.2 },
        { active: true, relayHops: 2, speedMult: 1.2, chargeMult: 1.2 },
        { active: true, relayHops: 2, speedMult: 0, chargeMult: 1.2 },
        { active: true, relayHops: 2, speedMult: -0.5, chargeMult: 1.2 },
        { active: true, relayHops: 2, speedMult: Number.NaN, chargeMult: 1.2 },
        { active: true, relayHops: 2, speedMult: Number.POSITIVE_INFINITY, chargeMult: 1.2 },
        { active: true, relayHops: 2, speedMult: Number.NEGATIVE_INFINITY, chargeMult: 1.2 },
        { active: true, relayHops: 2, speedMult: 0.9, chargeMult: 1 },
        { active: true, relayHops: 2, speedMult: 0.9, chargeMult: 0.8 },
        { active: true, relayHops: 2, speedMult: 0.9, chargeMult: 0 },
        { active: true, relayHops: 2, speedMult: 0.9, chargeMult: -1 },
        { active: true, relayHops: 2, speedMult: 0.9, chargeMult: Number.NaN },
        { active: true, relayHops: 2, speedMult: 0.9, chargeMult: Number.POSITIVE_INFINITY },
        { active: true, relayHops: 2, speedMult: 0.9, chargeMult: Number.NEGATIVE_INFINITY },
        { active: true, relayHops: 1, speedMult: 0.99999, chargeMult: 1.00001 },
        { active: true, relayHops: 1, speedMult: 0.9, chargeMult: 1.00001 },
        { active: true, relayHops: 1, speedMult: 0.99999, chargeMult: 1.2 },
      ];
      for (const bad of adversarialCases) {
        expect(formatDarknetRelayMigrationDetail(bad)).toBeNull();
      }
    });
  });

  describe("Gameplay hooks (effects.ts, Formulas purity, ns.dnet.induceServerMigration, ns.dnet.getRelayStatus)", () => {
    test("Flag OFF has 0 scans and exact vanilla behavior; Flag ON speeds duration and boosts charge without XP double-dip or Formula drift", async () => {
      const { r1, r2, leaf } = setupDeterministicRelayChain();
      const nsDarkweb = getNS(SpecialServers.DarkWeb);

      // 1. Flag OFF: 0 GetAllServers scans on duration & charge, exact vanilla formula & log
      const scanSpy = jest.spyOn(AllServersModule, "GetAllServers");
      setMigrationProgress(leaf.hostname, 0);
      const vanillaDuration = getMigrationInductionDuration(leaf);
      expect(vanillaDuration).toStrictEqual(6000);
      expect(getMigrationInductionDuration()).toStrictEqual(6000);

      const vanillaExpectedCharge = getServerMigrationChargeValue(leaf, Player, 2);
      const vanillaFormulaCharge = nsDarkweb.formulas.dnet.getExpectedMigrationCharge(
        nsDarkweb.dnet.getServerDetails(leaf.hostname),
        Player,
        2,
      );
      expect(vanillaFormulaCharge).toStrictEqual(vanillaExpectedCharge);

      const vanillaRes = chargeServerMigration(leaf, 2);
      expect(vanillaRes.chargeIncrease).toStrictEqual(vanillaExpectedCharge);
      expect(scanSpy).not.toHaveBeenCalled();
      scanSpy.mockRestore();

      // 2. Flag ON: boosts duration & charge, keeps XP identical, keeps Formulas untouched
      setDarknetFlag("darknetRelayMigrationBoost", true);
      const bonus = darknetNetworkUtils.computeDarknetRelayMigrationBonus(leaf.hostname);
      expect(bonus.active).toStrictEqual(true);
      expect(bonus.relayHops).toStrictEqual(2);
      expect(bonus.speedMult).toBeLessThan(1);
      expect(bonus.chargeMult).toBeGreaterThan(1);

      expect(getMigrationInductionDuration(leaf)).toBeCloseTo(6000 * bonus.speedMult, 6);
      expect(getMigrationInductionDuration(leaf)).toBeGreaterThanOrEqual(200);
      expect(getMigrationInductionDuration()).toStrictEqual(6000);

      // Formulas remain 100% untouched with flag ON
      expect(
        nsDarkweb.formulas.dnet.getExpectedMigrationCharge(nsDarkweb.dnet.getServerDetails(leaf.hostname), Player, 2),
      ).toStrictEqual(vanillaFormulaCharge);
      expect(getServerMigrationChargeValue(leaf, Player, 2)).toStrictEqual(vanillaExpectedCharge);

      setMigrationProgress(leaf.hostname, 0);
      const boostedRes = chargeServerMigration(leaf, 2);
      expect(boostedRes.chargeIncrease).toBeCloseTo(vanillaExpectedCharge * bonus.chargeMult, 12);
      expect(boostedRes.xpGained).toStrictEqual(vanillaRes.xpGained);

      // 3. Stationary & stasis-linked servers are strictly immune (0 scans, 6000ms, 1.0x charge)
      const immuneScanSpy = jest.spyOn(AllServersModule, "GetAllServers");
      try {
        expect(getMigrationInductionDuration(r1)).toStrictEqual(6000);
        setMigrationProgress(r1.hostname, 0);
        const stasisCharge = chargeServerMigration(r1, 2);
        expect(stasisCharge.chargeIncrease).toStrictEqual(getServerMigrationChargeValue(r1, Player, 2));

        leaf.isStationary = true;
        expect(getMigrationInductionDuration(leaf)).toStrictEqual(6000);
        setMigrationProgress(leaf.hostname, 0);
        const stationaryCharge = chargeServerMigration(leaf, 2);
        expect(stationaryCharge.chargeIncrease).toStrictEqual(getServerMigrationChargeValue(leaf, Player, 2));
        leaf.isStationary = false;

        expect(immuneScanSpy).not.toHaveBeenCalled();
      } finally {
        immuneScanSpy.mockRestore();
      }

      // 4. Non-positive / NaN / Infinity thread guards -> 0 charge, 0 XP, 0 graph scans
      const zeroThreadScanSpy = jest.spyOn(AllServersModule, "GetAllServers");
      try {
        for (const badThreads of [0, -3, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
          setMigrationProgress(leaf.hostname, 0);
          const badRes = chargeServerMigration(leaf, badThreads);
          expect(badRes.chargeIncrease).toStrictEqual(0);
          expect(badRes.xpGained).toStrictEqual(0);
          expect(badRes.newCharge).toStrictEqual(0);
        }
        expect(zeroThreadScanSpy).not.toHaveBeenCalled();
      } finally {
        zeroThreadScanSpy.mockRestore();
      }

      // 5. Overflow guard + >= 1 migration triggers moveDarknetServer, resets progress to 0, and bumps topologyRevision
      setMigrationProgress(leaf.hostname, 0.99);
      const revBeforeMigrate = getDarknetTopologyRevision();
      const savedCha = Player.skills.charisma;
      const savedChaExp = Player.exp.charisma;
      try {
        Player.skills.charisma = Number.MAX_VALUE / 4;
        const hugeRes = chargeServerMigration(leaf, 1);
        expect(Number.isFinite(hugeRes.chargeIncrease)).toStrictEqual(true);
        expect(hugeRes.newCharge).toStrictEqual(1);
        expect(getMigrationProgress(leaf.hostname)).toStrictEqual(0);
        expect(getDarknetTopologyRevision()).toBeGreaterThan(revBeforeMigrate);

        // Re-attach leaf so bonus.active is true, then verify baseCharge * chargeMult -> Infinity falls back to finite baseCharge
        isolateServers([r2, leaf]);
        connectServers(r1, r2);
        connectServers(r2, leaf);
        Player.skills.charisma = Number.MAX_VALUE * 0.9;
        const baseNearMax = getServerMigrationChargeValue(leaf, Player, 2e5);
        expect(Number.isFinite(baseNearMax)).toStrictEqual(true);
        expect(Number.isFinite(baseNearMax * bonus.chargeMult)).toStrictEqual(false);
        const rev2 = getDarknetTopologyRevision();
        const fallbackRes = chargeServerMigration(leaf, 2e5);
        expect(fallbackRes.chargeIncrease).toStrictEqual(baseNearMax);
        expect(fallbackRes.newCharge).toStrictEqual(1);
        expect(getMigrationProgress(leaf.hostname)).toStrictEqual(0);
        expect(getDarknetTopologyRevision()).toBeGreaterThan(rev2);
      } finally {
        Player.exp.charisma = savedChaExp;
        Player.skills.charisma = savedCha;
      }

      // Re-attach leaf deterministically after migration moved it
      isolateServers([r2, leaf]);
      connectServers(r1, r2);
      connectServers(r2, leaf);

      // 6. End-to-end ns.dnet.induceServerMigration (hostname & IP) + log text + ns.dnet.getRelayStatus 20-field parity
      const { ws, ns: nsFromR2 } = getWorkerScriptAndNS(r2.hostname);
      r2.runScript(ws.scriptRef);
      workerScripts.set(ws.pid, ws);

      const logMessages: string[] = [];
      const logSpy = jest.spyOn(helpers, "log").mockImplementation((_ctx, msgFn) => {
        logMessages.push(msgFn());
      });
      try {
        // Flag OFF log stays exact vanilla `(Est: 6s)`
        setDarknetFlag("darknetRelayMigrationBoost", false);
        setMigrationProgress(leaf.hostname, 0);
        const nsOffRes = await nsFromR2.dnet.induceServerMigration(leaf.hostname);
        expect(nsOffRes.success).toStrictEqual(true);
        expect(nsOffRes.progress).toBeCloseTo(getServerMigrationChargeValue(leaf, Player, 1), 12);
        expect(
          logMessages.some((m) => m === `Inducing server migration of ${leaf.hostname}... (Est: 6s)`),
        ).toStrictEqual(true);
        expect(logMessages.some((m) => m.includes("Relay Boost"))).toStrictEqual(false);

        // Flag ON boosts hostname AND IP calls and logs `(Est: ...s, Relay Boost)`
        logMessages.length = 0;
        setDarknetFlag("darknetRelayMigrationBoost", true);
        setMigrationProgress(leaf.hostname, 0);
        const nsOnHost = await nsFromR2.dnet.induceServerMigration(leaf.hostname);
        const expectedSingleBoost = getServerMigrationChargeValue(leaf, Player, 1) * bonus.chargeMult;
        expect(nsOnHost.success).toStrictEqual(true);
        expect(nsOnHost.progress).toBeCloseTo(expectedSingleBoost, 12);
        expect(logMessages.some((m) => m.includes("Relay Boost"))).toStrictEqual(true);

        setMigrationProgress(leaf.hostname, 0);
        const nsOnIp = await nsFromR2.dnet.induceServerMigration(leaf.ip);
        expect(nsOnIp.success).toStrictEqual(true);
        expect(nsOnIp.progress).toBeCloseTo(expectedSingleBoost, 12);
      } finally {
        logSpy.mockRestore();
      }

      // Verify ns.dnet.getRelayStatus 20-field parity with all 5 flags ON
      setDarknetFlag("darknetSignalRelay", true);
      setDarknetFlag("darknetRelayCacheBoost", true);
      setDarknetFlag("darknetRelayPhishingBoost", true);
      setDarknetFlag("darknetRelayRamReallocBoost", true);
      setDarknetFlag("darknetRelayMigrationBoost", true);
      const statusHost: DarknetRelayStatus = nsFromR2.dnet.getRelayStatus(leaf.hostname);
      const statusIp: DarknetRelayStatus = nsFromR2.dnet.getRelayStatus(leaf.ip);
      expect(statusIp).toStrictEqual(statusHost);
      expect(statusHost.migrationBoostActive).toStrictEqual(true);
      expect(statusHost.migrationRelayHops).toStrictEqual(2);
      expect(statusHost.migrationSpeedMult).toStrictEqual(bonus.speedMult);
      expect(statusHost.migrationChargeMult).toStrictEqual(bonus.chargeMult);

      // Movable backdoored anchor r2 (no stasis) stays eligible; non-movable r1 (stasis), darkweb,
      // Labyrinth (even if isStationary mutated false), and frozen server report neutral migration fields
      // while preserving other active Relay pillars on r1!
      const r2Status = nsFromR2.dnet.getRelayStatus(r2.hostname);
      expect(r2Status.migrationBoostActive).toStrictEqual(true);
      expect(r2Status.migrationRelayHops).toStrictEqual(2);

      const r1Status = nsFromR2.dnet.getRelayStatus(r1.hostname);
      expect(r1Status.migrationBoostActive).toStrictEqual(false);
      expect(r1Status.migrationRelayHops).toStrictEqual(0);
      expect(r1Status.migrationSpeedMult).toStrictEqual(1);
      expect(r1Status.migrationChargeMult).toStrictEqual(1);
      expect(r1Status.signalRelayActive).toStrictEqual(true);
      expect(r1Status.cacheBoostActive).toStrictEqual(true);
      expect(r1Status.phishingBoostActive).toStrictEqual(true);
      expect(r1Status.ramReallocBoostActive).toStrictEqual(true);

      const darkwebStatus = nsFromR2.dnet.getRelayStatus(SpecialServers.DarkWeb);
      expect(darkwebStatus.migrationBoostActive).toStrictEqual(false);
      expect(darkwebStatus.migrationRelayHops).toStrictEqual(0);
      expect(darkwebStatus.migrationSpeedMult).toStrictEqual(1);
      expect(darkwebStatus.migrationChargeMult).toStrictEqual(1);

      const lab = getLabyrinthDetails().lab;
      if (lab) {
        const origLabStationary = lab.isStationary;
        connectServers(r1, lab);
        try {
          lab.isStationary = false;
          expect(getMigrationInductionDuration(lab)).toStrictEqual(6000);
          const labStatus = nsFromR2.dnet.getRelayStatus(lab.hostname);
          expect(labStatus.migrationBoostActive).toStrictEqual(false);
          expect(labStatus.migrationRelayHops).toStrictEqual(0);
          expect(labStatus.migrationSpeedMult).toStrictEqual(1);
          expect(labStatus.migrationChargeMult).toStrictEqual(1);
        } finally {
          lab.isStationary = origLabStationary;
        }
      }

      leaf.maxRam = 0;
      expect(getMigrationInductionDuration(leaf)).toStrictEqual(6000);
      const frozenLeafStatus = nsFromR2.dnet.getRelayStatus(leaf.hostname);
      expect(frozenLeafStatus.migrationBoostActive).toStrictEqual(false);
      expect(frozenLeafStatus.migrationRelayHops).toStrictEqual(0);
      expect(frozenLeafStatus.migrationSpeedMult).toStrictEqual(1);
      expect(frozenLeafStatus.migrationChargeMult).toStrictEqual(1);
      leaf.maxRam = 32;

      // 7. Freezing middle anchor r2 immediately reverts duration, charge, and relay status to 1.0x vanilla
      r2.maxRam = 0;
      expect(getMigrationInductionDuration(leaf)).toStrictEqual(6000);
      setMigrationProgress(leaf.hostname, 0);
      const revertedCharge = chargeServerMigration(leaf, 2);
      expect(revertedCharge.chargeIncrease).toStrictEqual(getServerMigrationChargeValue(leaf, Player, 2));
      const revertedStatus = nsFromR2.dnet.getRelayStatus(leaf.hostname);
      expect(revertedStatus.migrationBoostActive).toStrictEqual(false);
      expect(revertedStatus.migrationRelayHops).toStrictEqual(0);
      expect(revertedStatus.migrationSpeedMult).toStrictEqual(1);
      expect(revertedStatus.migrationChargeMult).toStrictEqual(1);

      // Save-file schema stays completely invariant
      const save = getDarkNetSave();
      expect(Object.keys(save).sort()).toStrictEqual(["hasUsedHeartbleed", "storedCycles"]);
    });
  });

  describe("Minimal visible UI (ServerDetailsModal) & DevMenu switch (DarknetDev)", () => {
    test("ServerDetailsModal hides Relay Migration Surge when OFF, stationary/stasis, or isolated; renders when ON on movable chain target; stays at 1 call across 10 idle 5Hz ticks; reacts live; and shares 1 GetAllServers scan across all 5 relay flags", () => {
      const { r1, leaf, isolated } = setupDeterministicRelayChain();
      leaf.caches = [];
      addCacheToServer(leaf, false);
      leaf.blockedRam = 4;
      leaf.updateRamUsed(4);

      const migrationBonusSpy = jest.spyOn(darknetNetworkUtils, "computeDarknetRelayMigrationBonus");

      // 1. Flag OFF on movable leaf -> 0 calls, 0 lines
      const hostOff = renderInTheme(
        React.createElement(ServerDetailsModal, { open: true, onClose: jest.fn(), server: leaf, classes: {} }),
      );
      expect(document.body.textContent).not.toContain("Relay Migration Surge:");
      expect(migrationBonusSpy).not.toHaveBeenCalled();

      // 2. Live OFF -> ON toggle -> renders exact depth-2 line & stays at 1 call across 10 idle 5Hz ticks
      act(() => {
        setDarknetFlag("darknetRelayMigrationBoost", true);
        notifyDarknetStateChanged();
      });
      expect(migrationBonusSpy).toHaveBeenCalledTimes(1);
      expect(migrationBonusSpy).toHaveBeenCalledWith(leaf.hostname);
      expect(document.body.textContent).toContain("Relay Migration Surge: depth 2 (-8.2% time, +20.6% charge)");

      for (let i = 0; i < 10; i++) {
        act(() => {
          GameCycleEvents.emit();
        });
      }
      expect(migrationBonusSpy).toHaveBeenCalledTimes(1);

      // DarknetEvents.emit() invalidates cache cleanly
      act(() => {
        DarknetEvents.emit();
      });
      expect(migrationBonusSpy).toHaveBeenCalledTimes(2);

      // Live ON -> OFF transition hides line with 0 extra bonus calls
      act(() => {
        setDarknetFlag("darknetRelayMigrationBoost", false);
        notifyDarknetStateChanged();
      });
      expect(document.body.textContent).not.toContain("Relay Migration Surge:");
      expect(migrationBonusSpy).toHaveBeenCalledTimes(2);
      unmountContainer(hostOff);

      // 3. Stasis-linked (r1), stationary, frozen (maxRam=0), darkweb, & Labyrinth (even if !isStationary) -> 0 calls, hidden even when flag ON
      setDarknetFlag("darknetRelayMigrationBoost", true);
      migrationBonusSpy.mockClear();
      const hostStasis = renderInTheme(
        React.createElement(ServerDetailsModal, { open: true, onClose: jest.fn(), server: r1, classes: {} }),
      );
      expect(document.body.textContent).not.toContain("Relay Migration Surge:");
      expect(migrationBonusSpy).not.toHaveBeenCalled();
      unmountContainer(hostStasis);

      leaf.isStationary = true;
      const hostStationary = renderInTheme(
        React.createElement(ServerDetailsModal, { open: true, onClose: jest.fn(), server: leaf, classes: {} }),
      );
      expect(document.body.textContent).not.toContain("Relay Migration Surge:");
      expect(migrationBonusSpy).not.toHaveBeenCalled();
      unmountContainer(hostStationary);
      leaf.isStationary = false;

      leaf.maxRam = 0;
      const hostFrozen = renderInTheme(
        React.createElement(ServerDetailsModal, { open: true, onClose: jest.fn(), server: leaf, classes: {} }),
      );
      expect(document.body.textContent).not.toContain("Relay Migration Surge:");
      expect(migrationBonusSpy).not.toHaveBeenCalled();
      unmountContainer(hostFrozen);
      leaf.maxRam = 32;

      const darkwebServer = getDarknetServerOrThrow(SpecialServers.DarkWeb);
      const hostDarkweb = renderInTheme(
        React.createElement(ServerDetailsModal, { open: true, onClose: jest.fn(), server: darkwebServer, classes: {} }),
      );
      expect(document.body.textContent).not.toContain("Relay Migration Surge:");
      expect(migrationBonusSpy).not.toHaveBeenCalled();
      unmountContainer(hostDarkweb);

      const labServer = getLabyrinthDetails().lab;
      if (labServer) {
        const origStationary = labServer.isStationary;
        const origAdmin = labServer.hasAdminRights;
        connectServers(r1, labServer);
        try {
          labServer.isStationary = false;
          labServer.hasAdminRights = true;
          const hostLab = renderInTheme(
            React.createElement(ServerDetailsModal, { open: true, onClose: jest.fn(), server: labServer, classes: {} }),
          );
          expect(document.body.textContent).not.toContain("Relay Migration Surge:");
          expect(migrationBonusSpy).not.toHaveBeenCalled();
          unmountContainer(hostLab);
        } finally {
          labServer.isStationary = origStationary;
          labServer.hasAdminRights = origAdmin;
        }
      }

      // 4. Isolated movable server -> hidden even when flag ON
      const hostIso = renderInTheme(
        React.createElement(ServerDetailsModal, { open: true, onClose: jest.fn(), server: isolated, classes: {} }),
      );
      expect(document.body.textContent).not.toContain("Relay Migration Surge:");
      unmountContainer(hostIso);

      // 5. All 5 relay flags ON together on movable leaf (with cache & blockedRam > 0) -> strictly ONE GetAllServers scan!
      setDarknetFlag("darknetSignalRelay", true);
      setDarknetFlag("darknetRelayCacheBoost", true);
      setDarknetFlag("darknetRelayPhishingBoost", true);
      setDarknetFlag("darknetRelayRamReallocBoost", true);
      setDarknetFlag("darknetRelayMigrationBoost", true);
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
    });

    test("DarknetDev renders 7th Experimental: Relay Migration Surge switch OFF by default and toggles flag with DarknetEvents notification", () => {
      const autoExpandValue = {
        data: { DEVMENU_DarknetDev: true },
        set: jest.fn(),
      };
      const devHost = renderInTheme(
        React.createElement(AutoExpandContext.Provider, { value: autoExpandValue }, React.createElement(DarknetDev)),
      );
      expect(devHost.textContent).toContain("Experimental: Relay Migration Surge");

      const checkboxes = Array.from(devHost.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'));
      expect(checkboxes.length).toStrictEqual(10);
      const migrationCheckbox = checkboxes[6];
      expect(migrationCheckbox.checked).toStrictEqual(false);
      expect(isDarknetFlagEnabled("darknetRelayMigrationBoost")).toStrictEqual(false);

      const listener = jest.fn();
      const unsub = DarknetEvents.subscribe(listener);
      try {
        act(() => {
          migrationCheckbox.click();
        });
        expect(isDarknetFlagEnabled("darknetRelayMigrationBoost")).toStrictEqual(true);
        expect(migrationCheckbox.checked).toStrictEqual(true);
        expect(listener).toHaveBeenCalledTimes(1);

        act(() => {
          migrationCheckbox.click();
        });
        expect(isDarknetFlagEnabled("darknetRelayMigrationBoost")).toStrictEqual(false);
        expect(migrationCheckbox.checked).toStrictEqual(false);
        expect(listener).toHaveBeenCalledTimes(2);
      } finally {
        unsub();
      }
    });
  });
});
