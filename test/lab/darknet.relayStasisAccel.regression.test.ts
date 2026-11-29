import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { createTheme, ThemeProvider } from "@mui/material/styles";
import type {} from "../../src/Themes/ui/Theme";

import { AugmentationName, CompletedProgramName } from "@enums";
import type { DarknetRelayStatus } from "@nsdefs";
import { Player } from "@player";
import { PlayerOwnedAugmentation } from "../../src/Augmentation/PlayerOwnedAugmentation";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { isDarknetFlagEnabled, resetDarknetFlags, setDarknetFlag } from "../../src/DarkNet/DarknetFeatureFlags";
import { ResponseCodeEnum } from "../../src/DarkNet/Enums";
import { getDarkscapeNavigator, getSetStasisLinkDuration } from "../../src/DarkNet/effects/effects";
import { getLabyrinthDetails } from "../../src/DarkNet/effects/labyrinth";
import { getDarkNetSave } from "../../src/DarkNet/effects/SaveLoad";
import {
  DarknetEvents,
  DarknetState,
  notifyDarknetStateChanged,
  prestigeDarknetState,
} from "../../src/DarkNet/models/DarknetStateStore";
import { ServerDetailsModal } from "../../src/DarkNet/ui/ServerDetailsModal";
import { addCacheToServer } from "../../src/DarkNet/utils/darknetCacheUtils";
import * as darknetNetworkUtils from "../../src/DarkNet/utils/darknetNetworkUtils";
import {
  computeDarknetRelayStasisBonusInGraph,
  computeDarknetRelayStatusInGraph,
  formatDarknetRelayStasisDetail,
  type DarknetRelayStasisBonus,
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

describe("Darknet PR-D16 — Relay Stasis Sync (darknetRelayStasisAccel)", () => {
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
    test("Flag OFF returns exact neutral in O(1); Flag ON is monotonic, bounded [0.65, 1.0), IP-aware, enforces isRunnableDarknetTarget, and matches computeDarknetRelayStatusInGraph Object.is across all 27 fields", () => {
      const graph3 = buildLinearChainGraph(3);

      // Flag OFF -> neutral even on active 3-hop chain
      expect(computeDarknetRelayStasisBonusInGraph(graph3, "leaf")).toStrictEqual({
        active: false,
        relayHops: 0,
        speedMult: 1,
      });

      setDarknetFlag("darknetRelayStasisAccel", true);

      // Monotonicity & strict bounds across depths 1..20
      let prevSpeed = 1;
      for (const depth of [1, 2, 3, 5, 10, 20]) {
        const g = buildLinearChainGraph(depth);
        const bonus = computeDarknetRelayStasisBonusInGraph(g, "leaf");
        const expectedSat = 1 - 1 / (1 + 0.35 * depth);
        const expectedSpeed = Math.max(0.65, 1 - 0.35 * expectedSat);

        expect(bonus.active).toStrictEqual(true);
        expect(bonus.relayHops).toStrictEqual(depth);
        expect(bonus.speedMult).toStrictEqual(expectedSpeed);
        expect(bonus.speedMult).toBeGreaterThanOrEqual(0.65);
        expect(bonus.speedMult).toBeLessThan(prevSpeed);

        // IP resolution matches hostname bit-for-bit
        expect(computeDarknetRelayStasisBonusInGraph(g, "10.0.2.99")).toStrictEqual(bonus);

        // Unified status aggregator matches standalone helper Object.is
        const status = computeDarknetRelayStatusInGraph(g, "leaf");
        expect(Object.is(status.stasisAccelActive, bonus.active)).toStrictEqual(true);
        expect(Object.is(status.stasisRelayHops, bonus.relayHops)).toStrictEqual(true);
        expect(Object.is(status.stasisSpeedMult, bonus.speedMult)).toStrictEqual(true);

        prevSpeed = bonus.speedMult;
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
      setDarknetFlag("darknetRelayStasisAccel", true);

      for (const excluded of [SpecialServers.DarkWeb, "frozen-leaf", "n00dles", "isolated", "nonexistent"]) {
        expect(computeDarknetRelayStasisBonusInGraph(edgeGraph, excluded)).toStrictEqual({
          active: false,
          relayHops: 0,
          speedMult: 1,
        });
        const status = computeDarknetRelayStatusInGraph(edgeGraph, excluded);
        expect(status.stasisAccelActive).toStrictEqual(false);
        expect(status.stasisRelayHops).toStrictEqual(0);
        expect(status.stasisSpeedMult).toStrictEqual(1);
      }

      // Runnable stasis anchor-1, runnable connected Labyrinth (maxRam 128 > 0), and leaf ARE eligible and match Object.is
      for (const eligible of ["anchor-1", "lab-connected", "leaf"]) {
        const standalone = computeDarknetRelayStasisBonusInGraph(edgeGraph, eligible);
        const status = computeDarknetRelayStatusInGraph(edgeGraph, eligible);
        expect(standalone.active).toStrictEqual(true);
        expect(Object.is(status.stasisAccelActive, standalone.active)).toStrictEqual(true);
        expect(Object.is(status.stasisRelayHops, standalone.relayHops)).toStrictEqual(true);
        expect(Object.is(status.stasisSpeedMult, standalone.speedMult)).toStrictEqual(true);
      }

      // Frozen or unauthenticated middle anchor cuts downstream chain
      const frozenMid = buildLinearChainGraph(3);
      frozenMid.set("anchor-2", makeNode("anchor-2", { ...frozenMid.get("anchor-2"), maxRam: 0 }));
      expect(computeDarknetRelayStasisBonusInGraph(frozenMid, "leaf")).toStrictEqual({
        active: false,
        relayHops: 0,
        speedMult: 1,
      });

      const unauthedMid = buildLinearChainGraph(3);
      unauthedMid.set("anchor-2", makeNode("anchor-2", { ...unauthedMid.get("anchor-2"), hasAdminRights: false }));
      expect(computeDarknetRelayStasisBonusInGraph(unauthedMid, "leaf")).toStrictEqual({
        active: false,
        relayHops: 0,
        speedMult: 1,
      });
    });

    test("formatDarknetRelayStasisDetail formats valid bonuses and rejects 20+ adversarial inputs including sub-0.05% rounding", () => {
      const sat1 = 1 - 1 / (1 + 0.35 * 1);
      expect(
        formatDarknetRelayStasisDetail({
          active: true,
          relayHops: 1,
          speedMult: 1 - 0.35 * sat1,
        }),
      ).toStrictEqual("Relay Stasis Sync: depth 1 (-9.1% stasis time)");

      const sat2 = 1 - 1 / (1 + 0.35 * 2);
      expect(
        formatDarknetRelayStasisDetail({
          active: true,
          relayHops: 2,
          speedMult: 1 - 0.35 * sat2,
        }),
      ).toStrictEqual("Relay Stasis Sync: depth 2 (-14.4% stasis time)");

      // Extreme valid bound clamps display cleanly to -35.0%
      expect(
        formatDarknetRelayStasisDetail({
          active: true,
          relayHops: 5,
          speedMult: 0.5,
        }),
      ).toStrictEqual("Relay Stasis Sync: depth 5 (-35.0% stasis time)");

      const adversarialCases: DarknetRelayStasisBonus[] = [
        { active: false, relayHops: 2, speedMult: 0.85 },
        { active: false, relayHops: 0, speedMult: 1 },
        { active: true, relayHops: 0, speedMult: 0.85 },
        { active: true, relayHops: -1, speedMult: 0.85 },
        { active: true, relayHops: -10, speedMult: 0.7 },
        { active: true, relayHops: 1.5, speedMult: 0.85 },
        { active: true, relayHops: 0.25, speedMult: 0.85 },
        { active: true, relayHops: Number.NaN, speedMult: 0.85 },
        { active: true, relayHops: Number.POSITIVE_INFINITY, speedMult: 0.85 },
        { active: true, relayHops: Number.NEGATIVE_INFINITY, speedMult: 0.85 },
        { active: true, relayHops: 2, speedMult: 1 },
        { active: true, relayHops: 2, speedMult: 1.0001 },
        { active: true, relayHops: 2, speedMult: 1.5 },
        { active: true, relayHops: 2, speedMult: 0 },
        { active: true, relayHops: 2, speedMult: -0.01 },
        { active: true, relayHops: 2, speedMult: -0.5 },
        { active: true, relayHops: 2, speedMult: Number.NaN },
        { active: true, relayHops: 2, speedMult: Number.POSITIVE_INFINITY },
        { active: true, relayHops: 2, speedMult: Number.NEGATIVE_INFINITY },
        { active: true, relayHops: 1, speedMult: 0.99999 },
        { active: true, relayHops: 2, speedMult: 0.9996 },
      ];
      for (const bad of adversarialCases) {
        expect(formatDarknetRelayStasisDetail(bad)).toBeNull();
      }
    });
  });

  describe("Gameplay hooks (getSetStasisLinkDuration, ns.dnet.setStasisLink, ns.dnet.getRelayStatus)", () => {
    test("Flag OFF has 0 scans and exact vanilla duration/log; Flag ON accelerates stasis deploy & removal with >= 200ms floor (never slower than vanilla at astronomical charisma), preserves limits & idempotency, and updates 27-field getRelayStatus", async () => {
      const { r1, r2, leaf } = setupDeterministicRelayChain();
      const darkwebServer = getDarknetServerOrThrow(SpecialServers.DarkWeb);

      const expectedVanillaDuration = (1000 / (Player.skills.charisma + 1000)) * 30_000;

      // 1. Flag OFF: 0 GetAllServers scans, exact vanilla duration
      const scanSpy = jest.spyOn(AllServersModule, "GetAllServers");
      expect(getSetStasisLinkDuration()).toStrictEqual(expectedVanillaDuration);
      expect(getSetStasisLinkDuration(leaf)).toStrictEqual(expectedVanillaDuration);
      expect(scanSpy).not.toHaveBeenCalled();
      scanSpy.mockRestore();

      // 2. Flag ON: accelerates duration on runnable chain server while omitted server stays vanilla (0 scans)
      setDarknetFlag("darknetRelayStasisAccel", true);
      const bonus = darknetNetworkUtils.computeDarknetRelayStasisBonus(leaf.hostname);
      expect(bonus.active).toStrictEqual(true);
      expect(bonus.relayHops).toStrictEqual(2);
      expect(bonus.speedMult).toBeLessThan(1);
      expect(bonus.speedMult).toBeGreaterThanOrEqual(0.65);

      const omittedScanSpy = jest.spyOn(AllServersModule, "GetAllServers");
      expect(getSetStasisLinkDuration()).toStrictEqual(expectedVanillaDuration);
      expect(omittedScanSpy).not.toHaveBeenCalled();
      omittedScanSpy.mockRestore();

      expect(getSetStasisLinkDuration(leaf)).toBeCloseTo(expectedVanillaDuration * bonus.speedMult, 6);

      // Charisma edge cases:
      // - Normal high charisma (baseDuration ~212.8ms > 200ms) floors cleanly at 200ms (still faster than vanilla)
      // - Astronomical charisma (baseDuration < 200ms, e.g. 1e9 -> 0.03ms) NEVER becomes slower than vanilla!
      // - Negative / NaN charisma safely clamp safeCharisma to 0 -> 30_000 * speedMult
      const savedCha = Player.skills.charisma;
      const savedChaExp = Player.exp.charisma;
      try {
        Player.skills.charisma = 140_000;
        const baseAt140k = getSetStasisLinkDuration();
        expect(baseAt140k).toBeGreaterThan(200);
        expect(getSetStasisLinkDuration(leaf)).toStrictEqual(200);
        expect(getSetStasisLinkDuration(leaf)).toBeLessThan(baseAt140k);

        Player.skills.charisma = 1e9;
        const baseAt1e9 = getSetStasisLinkDuration();
        expect(baseAt1e9).toBeLessThan(200);
        expect(getSetStasisLinkDuration(leaf)).toStrictEqual(baseAt1e9);
        expect(getSetStasisLinkDuration(leaf)).toBeLessThanOrEqual(baseAt1e9);

        Player.skills.charisma = -1000;
        expect(getSetStasisLinkDuration()).toStrictEqual(30_000);
        expect(getSetStasisLinkDuration(leaf)).toBeCloseTo(30_000 * bonus.speedMult, 6);

        Player.skills.charisma = Number.NaN;
        expect(getSetStasisLinkDuration()).toStrictEqual(30_000);
        expect(getSetStasisLinkDuration(leaf)).toBeCloseTo(30_000 * bonus.speedMult, 6);
      } finally {
        Player.exp.charisma = savedChaExp;
        Player.skills.charisma = savedCha;
      }

      // 3. darkweb & frozen server immunity (0 scans, vanilla duration)
      const immuneScanSpy = jest.spyOn(AllServersModule, "GetAllServers");
      try {
        expect(getSetStasisLinkDuration(darkwebServer)).toStrictEqual(expectedVanillaDuration);
        leaf.maxRam = 0;
        expect(getSetStasisLinkDuration(leaf)).toStrictEqual(expectedVanillaDuration);
        leaf.maxRam = 32;
        expect(immuneScanSpy).not.toHaveBeenCalled();
      } finally {
        immuneScanSpy.mockRestore();
      }

      // 4. End-to-end ns.dnet.setStasisLink(true/false) on leaf:
      //    - Stasis limit enforcement preserved (r1 already holds 1/1 limit before augs!)
      //    - After granting TheBrokenWings (limit 2), Flag OFF uses exact vanilla delay & `(Est: 30s)` log
      //    - Flag ON uses accelerated delay & `(Est: X.Xs, Relay Sync)` log for both deploy and removal
      //    - Idempotent re-link succeeds without exceeding limit
      const { ws, ns: nsLeaf } = getWorkerScriptAndNS(leaf.hostname);
      leaf.runScript(ws.scriptRef);
      workerScripts.set(ws.pid, ws);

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
        // Limit reached (1/1 used by r1) -> fails cleanly even with Flag ON
        setDarknetFlag("darknetRelayStasisAccel", true);
        const limitRes = await nsLeaf.dnet.setStasisLink(true);
        expect(limitRes.success).toStrictEqual(false);
        expect(limitRes.code).toStrictEqual(ResponseCodeEnum.StasisLinkLimitReached);
        expect(leaf.hasStasisLink).toStrictEqual(false);

        // Increase limit to 2 via TheBrokenWings
        Player.augmentations.push(new PlayerOwnedAugmentation(AugmentationName.TheBrokenWings));

        // Flag OFF deploy -> exact vanilla duration & `(Est: 30s)` log
        logMessages.length = 0;
        delayCalls.length = 0;
        setDarknetFlag("darknetRelayStasisAccel", false);
        const offDeploy = await nsLeaf.dnet.setStasisLink(true);
        expect(offDeploy.success).toStrictEqual(true);
        expect(leaf.hasStasisLink).toStrictEqual(true);
        expect(delayCalls[0]).toStrictEqual(expectedVanillaDuration);
        expect(
          logMessages.some((m) => m === `Beginning stasis procedure on ${leaf.hostname}... (Est: 30s)`),
        ).toStrictEqual(true);
        expect(logMessages.some((m) => m.includes("Relay Sync"))).toStrictEqual(false);

        // Flag ON removal -> leaf itself is currently a depth-3 stasis anchor, so removal uses depth-3 Relay Sync
        logMessages.length = 0;
        delayCalls.length = 0;
        setDarknetFlag("darknetRelayStasisAccel", true);
        const depth3Bonus = darknetNetworkUtils.computeDarknetRelayStasisBonus(leaf.hostname);
        expect(depth3Bonus.active).toStrictEqual(true);
        expect(depth3Bonus.relayHops).toStrictEqual(3);
        expect(depth3Bonus.speedMult).toBeLessThan(bonus.speedMult);
        const onRemove = await nsLeaf.dnet.setStasisLink(false);
        expect(onRemove.success).toStrictEqual(true);
        expect(leaf.hasStasisLink).toStrictEqual(false);
        expect(delayCalls[0]).toBeCloseTo(expectedVanillaDuration * depth3Bonus.speedMult, 6);
        expect(
          logMessages.some(
            (m) => m.includes(`Beginning stasis removal procedure on ${leaf.hostname}...`) && m.includes("Relay Sync)"),
          ),
        ).toStrictEqual(true);

        // Flag ON deploy -> accelerated duration & `(Est: ...s, Relay Sync)` log
        logMessages.length = 0;
        delayCalls.length = 0;
        const onDeploy = await nsLeaf.dnet.setStasisLink(true);
        expect(onDeploy.success).toStrictEqual(true);
        expect(leaf.hasStasisLink).toStrictEqual(true);
        expect(delayCalls[0]).toBeCloseTo(expectedVanillaDuration * bonus.speedMult, 6);
        expect(
          logMessages.some(
            (m) => m.includes(`Beginning stasis procedure on ${leaf.hostname}...`) && m.includes("Relay Sync)"),
          ),
        ).toStrictEqual(true);

        // Idempotent re-link succeeds at limit (2/2) without error
        const relink = await nsLeaf.dnet.setStasisLink(true);
        expect(relink.success).toStrictEqual(true);
        expect(leaf.hasStasisLink).toStrictEqual(true);

        // Clean back to unlinked leaf for status checks below
        await nsLeaf.dnet.setStasisLink(false);
        expect(leaf.hasStasisLink).toStrictEqual(false);
      } finally {
        logSpy.mockRestore();
        delaySpy.mockRestore();
      }

      // 5. ns.dnet.getRelayStatus 27-field parity with all 7 flags ON, plus darkweb & Labyrinth & r2 freeze revert
      setDarknetFlag("darknetSignalRelay", true);
      setDarknetFlag("darknetRelayCacheBoost", true);
      setDarknetFlag("darknetRelayPhishingBoost", true);
      setDarknetFlag("darknetRelayRamReallocBoost", true);
      setDarknetFlag("darknetRelayMigrationBoost", true);
      setDarknetFlag("darknetRelayStockPromoBoost", true);
      setDarknetFlag("darknetRelayStasisAccel", true);

      const statusHost: DarknetRelayStatus = nsLeaf.dnet.getRelayStatus(leaf.hostname);
      const statusIp: DarknetRelayStatus = nsLeaf.dnet.getRelayStatus(leaf.ip);
      expect(statusIp).toStrictEqual(statusHost);
      expect(statusHost.stasisAccelActive).toStrictEqual(true);
      expect(statusHost.stasisRelayHops).toStrictEqual(2);
      expect(statusHost.stasisSpeedMult).toStrictEqual(bonus.speedMult);

      const r1Status = nsLeaf.dnet.getRelayStatus(r1.hostname);
      expect(r1Status.stasisAccelActive).toStrictEqual(true);
      expect(r1Status.stasisRelayHops).toStrictEqual(2);

      const darkwebStatus = nsLeaf.dnet.getRelayStatus(SpecialServers.DarkWeb);
      expect(darkwebStatus.stasisAccelActive).toStrictEqual(false);
      expect(darkwebStatus.stasisRelayHops).toStrictEqual(0);
      expect(darkwebStatus.stasisSpeedMult).toStrictEqual(1);

      const lab = getLabyrinthDetails().lab;
      if (lab) {
        connectServers(r1, lab);
        const origLabRam = lab.maxRam;
        try {
          lab.maxRam = 128;
          expect(nsLeaf.dnet.getRelayStatus(lab.hostname).stasisAccelActive).toStrictEqual(true);
          lab.maxRam = 0;
          expect(nsLeaf.dnet.getRelayStatus(lab.hostname).stasisAccelActive).toStrictEqual(false);
        } finally {
          lab.maxRam = origLabRam;
        }
      }

      // Freezing middle anchor r2 immediately reverts leaf duration and stasis status fields to 1.0x vanilla
      r2.maxRam = 0;
      expect(getSetStasisLinkDuration(leaf)).toStrictEqual(expectedVanillaDuration);
      const revertedStatus = nsLeaf.dnet.getRelayStatus(leaf.hostname);
      expect(revertedStatus.stasisAccelActive).toStrictEqual(false);
      expect(revertedStatus.stasisRelayHops).toStrictEqual(0);
      expect(revertedStatus.stasisSpeedMult).toStrictEqual(1);

      // Save-file schema stays completely invariant
      const save = getDarkNetSave();
      expect(Object.keys(save).sort()).toStrictEqual(["hasUsedHeartbleed", "storedCycles"]);
    });
  });

  describe("Minimal visible UI (ServerDetailsModal) & DevMenu switch (DarknetDev)", () => {
    test("ServerDetailsModal hides Relay Stasis Sync when OFF, on darkweb, when frozen, or when isolated; renders when ON on runnable chain target; stays at 1 call across 10 idle 5Hz ticks; reacts live; and shares 1 GetAllServers scan across all 7 relay flags", () => {
      const { leaf, isolated } = setupDeterministicRelayChain();
      leaf.caches = [];
      addCacheToServer(leaf, false);
      leaf.blockedRam = 4;
      leaf.updateRamUsed(4);

      const stasisSpy = jest.spyOn(darknetNetworkUtils, "computeDarknetRelayStasisBonus");

      // 1. Flag OFF on runnable leaf -> 0 calls, 0 lines
      const hostOff = renderInTheme(
        React.createElement(ServerDetailsModal, { open: true, onClose: jest.fn(), server: leaf, classes: {} }),
      );
      expect(document.body.textContent).not.toContain("Relay Stasis Sync:");
      expect(stasisSpy).not.toHaveBeenCalled();

      // 2. Live OFF -> ON toggle -> renders exact depth-2 line & stays at 1 call across 10 idle 5Hz ticks
      act(() => {
        setDarknetFlag("darknetRelayStasisAccel", true);
        notifyDarknetStateChanged();
      });
      expect(stasisSpy).toHaveBeenCalledTimes(1);
      expect(stasisSpy).toHaveBeenCalledWith(leaf.hostname);
      expect(document.body.textContent).toContain("Relay Stasis Sync: depth 2 (-14.4% stasis time)");

      for (let i = 0; i < 10; i++) {
        act(() => {
          GameCycleEvents.emit();
        });
      }
      expect(stasisSpy).toHaveBeenCalledTimes(1);

      // DarknetEvents.emit() invalidates cache cleanly
      act(() => {
        DarknetEvents.emit();
      });
      expect(stasisSpy).toHaveBeenCalledTimes(2);

      // Live ON -> OFF transition hides line with 0 extra bonus calls
      act(() => {
        setDarknetFlag("darknetRelayStasisAccel", false);
        notifyDarknetStateChanged();
      });
      expect(document.body.textContent).not.toContain("Relay Stasis Sync:");
      expect(stasisSpy).toHaveBeenCalledTimes(2);
      unmountContainer(hostOff);

      // 3. Frozen (maxRam=0) & darkweb -> 0 calls, hidden even when flag ON
      setDarknetFlag("darknetRelayStasisAccel", true);
      stasisSpy.mockClear();

      leaf.maxRam = 0;
      const hostFrozen = renderInTheme(
        React.createElement(ServerDetailsModal, { open: true, onClose: jest.fn(), server: leaf, classes: {} }),
      );
      expect(document.body.textContent).not.toContain("Relay Stasis Sync:");
      expect(stasisSpy).not.toHaveBeenCalled();
      unmountContainer(hostFrozen);
      leaf.maxRam = 32;

      const darkwebServer = getDarknetServerOrThrow(SpecialServers.DarkWeb);
      const hostDarkweb = renderInTheme(
        React.createElement(ServerDetailsModal, { open: true, onClose: jest.fn(), server: darkwebServer, classes: {} }),
      );
      expect(document.body.textContent).not.toContain("Relay Stasis Sync:");
      expect(stasisSpy).not.toHaveBeenCalled();
      unmountContainer(hostDarkweb);

      // 4. Isolated runnable server -> hidden even when flag ON
      const hostIso = renderInTheme(
        React.createElement(ServerDetailsModal, { open: true, onClose: jest.fn(), server: isolated, classes: {} }),
      );
      expect(document.body.textContent).not.toContain("Relay Stasis Sync:");
      unmountContainer(hostIso);

      // 5. All 7 relay flags ON together on movable runnable leaf (with cache & blockedRam > 0) -> strictly ONE GetAllServers scan!
      setDarknetFlag("darknetSignalRelay", true);
      setDarknetFlag("darknetRelayCacheBoost", true);
      setDarknetFlag("darknetRelayPhishingBoost", true);
      setDarknetFlag("darknetRelayRamReallocBoost", true);
      setDarknetFlag("darknetRelayMigrationBoost", true);
      setDarknetFlag("darknetRelayStockPromoBoost", true);
      setDarknetFlag("darknetRelayStasisAccel", true);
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
    });

    test("DarknetDev renders 9th Experimental: Relay Stasis Sync switch OFF by default and toggles flag with DarknetEvents notification", () => {
      const autoExpandValue = {
        data: { DEVMENU_DarknetDev: true },
        set: jest.fn(),
      };
      const devHost = renderInTheme(
        React.createElement(AutoExpandContext.Provider, { value: autoExpandValue }, React.createElement(DarknetDev)),
      );
      expect(devHost.textContent).toContain("Experimental: Relay Stasis Sync");

      const checkboxes = Array.from(devHost.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'));
      expect(checkboxes.length).toStrictEqual(10);
      const stasisCheckbox = checkboxes[8];
      expect(stasisCheckbox.checked).toStrictEqual(false);
      expect(isDarknetFlagEnabled("darknetRelayStasisAccel")).toStrictEqual(false);

      const listener = jest.fn();
      const unsub = DarknetEvents.subscribe(listener);
      try {
        act(() => {
          stasisCheckbox.click();
        });
        expect(isDarknetFlagEnabled("darknetRelayStasisAccel")).toStrictEqual(true);
        expect(stasisCheckbox.checked).toStrictEqual(true);
        expect(listener).toHaveBeenCalledTimes(1);

        act(() => {
          stasisCheckbox.click();
        });
        expect(isDarknetFlagEnabled("darknetRelayStasisAccel")).toStrictEqual(false);
        expect(stasisCheckbox.checked).toStrictEqual(false);
        expect(listener).toHaveBeenCalledTimes(2);
      } finally {
        unsub();
      }
    });
  });
});
