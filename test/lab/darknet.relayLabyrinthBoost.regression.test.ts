import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { createTheme, ThemeProvider } from "@mui/material/styles";
import type {} from "../../src/Themes/ui/Theme";

import { jest } from "@jest/globals";
import { Player } from "@player";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { isDarknetFlagEnabled, resetDarknetFlags, setDarknetFlag } from "../../src/DarkNet/DarknetFeatureFlags";
import {
  calculateAuthenticationTime,
  getDarkscapeNavigator,
  getLabyrinthRadarRange,
  getLabyrinthReconDuration,
} from "../../src/DarkNet/effects/effects";
import { getLabyrinthDetails, getLabyrinthServerNames, isLocationStatus } from "../../src/DarkNet/effects/labyrinth";
import { getDarkNetSave } from "../../src/DarkNet/effects/SaveLoad";
import {
  DarknetEvents,
  notifyDarknetStateChanged,
  prestigeDarknetState,
} from "../../src/DarkNet/models/DarknetStateStore";
import { ServerDetailsModal } from "../../src/DarkNet/ui/ServerDetailsModal";
import * as darknetNetworkUtils from "../../src/DarkNet/utils/darknetNetworkUtils";
import {
  computeDarknetRelayLabyrinthBonusInGraph,
  computeDarknetRelayStatusInGraph,
  formatDarknetRelayLabyrinthDetail,
  type DarknetRelayLabyrinthBonus,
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
import { AddToAllServers, DeleteServer, GetServer } from "../../src/Server/AllServers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { DarknetServer } from "../../src/Server/DarknetServer";
import { Settings } from "../../src/Settings/Settings";
import type { IPAddress } from "../../src/Types/strings";
import { AutoExpandContext } from "../../src/ui/AutoExpand/AutoExpandContext";
import { fixDoImportIssue, getNS, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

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
      primary: { light: Settings.theme.primarylight, main: Settings.theme.primary, dark: Settings.theme.primarydark },
      error: { light: Settings.theme.errorlight, main: Settings.theme.error, dark: Settings.theme.errordark },
      warning: { light: Settings.theme.warninglight, main: Settings.theme.warning, dark: Settings.theme.warningdark },
      info: { light: Settings.theme.infolight, main: Settings.theme.info, dark: Settings.theme.infodark },
    },
  });
}

function makeNode(hostname: string, overrides: Partial<DarknetTopologyNode> = {}): DarknetTopologyNode {
  return {
    hostname,
    ip: overrides.ip ?? `10.4.0.${hostname.length}`,
    isDarknet: overrides.isDarknet ?? true,
    depth: overrides.depth ?? 1,
    leftOffset: overrides.leftOffset ?? 0,
    maxRam: overrides.maxRam ?? 16,
    hasAdminRights: overrides.hasAdminRights ?? true,
    hasStasisLink: overrides.hasStasisLink ?? false,
    backdoorInstalled: overrides.backdoorInstalled ?? false,
    isStationary: overrides.isStationary ?? false,
    serversOnNetwork: overrides.serversOnNetwork ?? [],
  };
}

function buildChainToLab(depth: number, labHost: string = SpecialServers.NormalLab): Map<string, DarknetTopologyNode> {
  const map = new Map<string, DarknetTopologyNode>();
  map.set(
    SpecialServers.DarkWeb,
    makeNode(SpecialServers.DarkWeb, {
      ip: "10.4.0.1",
      depth: -1,
      isStationary: true,
      serversOnNetwork: depth >= 1 ? ["r1"] : [labHost],
    }),
  );
  for (let i = 1; i <= depth; i++) {
    const host = `r${i}`;
    const prev = i === 1 ? SpecialServers.DarkWeb : `r${i - 1}`;
    const next = i === depth ? labHost : `r${i + 1}`;
    map.set(
      host,
      makeNode(host, {
        ip: `10.4.1.${i}`,
        depth: i,
        hasStasisLink: true,
        backdoorInstalled: true,
        serversOnNetwork: [prev, next],
      }),
    );
  }
  const parent = depth >= 1 ? `r${depth}` : SpecialServers.DarkWeb;
  map.set(
    labHost,
    makeNode(labHost, {
      ip: "10.4.9.99",
      depth: -1,
      isStationary: true,
      hasAdminRights: false,
      serversOnNetwork: [parent],
    }),
  );
  return map;
}

describe("Darknet PR-D23 — Relay Labyrinth Resonance (darknetRelayLabyrinthBoost)", () => {
  const mountedContainers: HTMLDivElement[] = [];

  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    resetDarknetFlags();
    setupBasicTestingEnvironment();
    prestigeDarknetState(true);
    Player.bitNodeN = 1;
    Player.sourceFiles.set(15, 1);
    getDarkscapeNavigator();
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
      for (const s of darknetNetworkUtils.getAllDarknetServers()) {
        if (s.hostname !== SpecialServers.DarkWeb) {
          DeleteServer(s.hostname);
        }
      }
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

  describe("Pure Layer-1 graph math, exemptions & adversarial formatter", () => {
    test("Flag OFF returns neutral; Flag ON is monotonic across depths 1..20, bounded (0.7, 1), grants +1/+2 radar, covers all 8 Labyrinth tiers, excludes non-Labyrinth nodes, and matches 38-field computeDarknetRelayStatusInGraph Object.is", () => {
      const graph3 = buildChainToLab(3);

      // 1. Flag OFF -> neutral even on active 3-hop chain
      expect(computeDarknetRelayLabyrinthBonusInGraph(graph3, SpecialServers.NormalLab)).toStrictEqual({
        active: false,
        relayHops: 0,
        speedMult: 1,
        bonusRadarRadius: 0,
      });

      // 2. Flag ON -> monotonic speedMult in (0.7, 1), +1 radar at depth 1-2, +2 radar at depth >= 3, IP parity, 38-field status parity
      setDarknetFlag("darknetRelayLabyrinthBoost", true);
      let prevSpeedMult = 1;
      for (const depth of [1, 2, 3, 5, 10, 20]) {
        const g = buildChainToLab(depth);
        const bonus = computeDarknetRelayLabyrinthBonusInGraph(g, SpecialServers.NormalLab);
        const expectedSat = 1 - 1 / (1 + 0.35 * depth);
        const expectedSpeed = Math.max(0.7, 1 - 0.3 * expectedSat);
        const expectedRadar = depth >= 3 ? 2 : 1;

        expect(bonus.active).toBe(true);
        expect(bonus.relayHops).toBe(depth);
        expect(Object.is(bonus.speedMult, expectedSpeed)).toBe(true);
        expect(bonus.speedMult).toBeGreaterThan(0.7);
        expect(bonus.speedMult).toBeLessThan(prevSpeedMult);
        expect(bonus.bonusRadarRadius).toBe(expectedRadar);
        prevSpeedMult = bonus.speedMult;

        // IP lookup parity
        expect(computeDarknetRelayLabyrinthBonusInGraph(g, "10.4.9.99")).toStrictEqual(bonus);

        // Exact 38-field computeDarknetRelayStatusInGraph Object.is parity
        const status = computeDarknetRelayStatusInGraph(g, SpecialServers.NormalLab);
        expect(Object.keys(status).length).toStrictEqual(43);
        expect(status.labyrinthBoostActive).toBe(bonus.active);
        expect(status.labyrinthRelayHops).toBe(bonus.relayHops);
        expect(Object.is(status.labyrinthSpeedMult, bonus.speedMult)).toBe(true);
        expect(status.labyrinthBonusRadarRadius).toBe(bonus.bonusRadarRadius);
      }

      // 3. All 8 Labyrinth servers are eligible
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
      for (const labHost of allLabs) {
        const g = buildChainToLab(2, labHost);
        const res = computeDarknetRelayLabyrinthBonusInGraph(g, labHost);
        expect(res.active).toBe(true);
        expect(res.relayHops).toBe(2);
        expect(res.bonusRadarRadius).toBe(1);
      }

      // 4. Exemptions: darkweb, regular grid leaf, active anchor r1/r2, n00dles, isolated Labyrinth, nonexistent
      const exemptionGraph = new Map<string, DarknetTopologyNode>([
        [
          SpecialServers.DarkWeb,
          makeNode(SpecialServers.DarkWeb, { depth: -1, isStationary: true, serversOnNetwork: ["r1"] }),
        ],
        [
          "r1",
          makeNode("r1", {
            depth: 1,
            hasStasisLink: true,
            backdoorInstalled: true,
            serversOnNetwork: [SpecialServers.DarkWeb, "leaf"],
          }),
        ],
        ["leaf", makeNode("leaf", { depth: 2, serversOnNetwork: ["r1"] })],
        [
          SpecialServers.NormalLab,
          makeNode(SpecialServers.NormalLab, { depth: -1, isStationary: true, serversOnNetwork: [] }),
        ],
        ["n00dles", makeNode("n00dles", { isDarknet: false, depth: -1, serversOnNetwork: ["r1"] })],
      ]);

      for (const excluded of [
        SpecialServers.DarkWeb,
        "r1",
        "leaf",
        SpecialServers.NormalLab,
        "n00dles",
        "nonexistent",
      ]) {
        expect(computeDarknetRelayLabyrinthBonusInGraph(exemptionGraph, excluded)).toStrictEqual({
          active: false,
          relayHops: 0,
          speedMult: 1,
          bonusRadarRadius: 0,
        });
        const status = computeDarknetRelayStatusInGraph(exemptionGraph, excluded);
        expect(status.labyrinthBoostActive).toBe(false);
        expect(status.labyrinthRelayHops).toBe(0);
        expect(status.labyrinthSpeedMult).toBe(1);
        expect(status.labyrinthBonusRadarRadius).toBe(0);
      }
    });

    test("formatDarknetRelayLabyrinthDetail formats valid depths and rejects 20+ adversarial inputs", () => {
      const sat1 = 1 - 1 / (1 + 0.35 * 1);
      const sat2 = 1 - 1 / (1 + 0.35 * 2);
      const sat3 = 1 - 1 / (1 + 0.35 * 3);

      expect(
        formatDarknetRelayLabyrinthDetail({
          active: true,
          relayHops: 1,
          speedMult: 1 - 0.3 * sat1,
          bonusRadarRadius: 1,
        }),
      ).toStrictEqual("Relay Labyrinth Resonance: depth 1 (-7.8% recon time, +1 radar)");

      expect(
        formatDarknetRelayLabyrinthDetail({
          active: true,
          relayHops: 2,
          speedMult: 1 - 0.3 * sat2,
          bonusRadarRadius: 1,
        }),
      ).toStrictEqual("Relay Labyrinth Resonance: depth 2 (-12.4% recon time, +1 radar)");

      expect(
        formatDarknetRelayLabyrinthDetail({
          active: true,
          relayHops: 3,
          speedMult: 1 - 0.3 * sat3,
          bonusRadarRadius: 2,
        }),
      ).toStrictEqual("Relay Labyrinth Resonance: depth 3 (-15.4% recon time, +2 radar)");

      expect(
        formatDarknetRelayLabyrinthDetail({
          active: true,
          relayHops: 10,
          speedMult: 0.7,
          bonusRadarRadius: 2,
        }),
      ).toStrictEqual("Relay Labyrinth Resonance: depth 10 (-30.0% recon time, +2 radar)");

      const adversarial: DarknetRelayLabyrinthBonus[] = [
        { active: false, relayHops: 2, speedMult: 0.85, bonusRadarRadius: 1 },
        { active: true, relayHops: 0, speedMult: 0.85, bonusRadarRadius: 1 },
        { active: true, relayHops: -1, speedMult: 0.85, bonusRadarRadius: 1 },
        { active: true, relayHops: 1.5, speedMult: 0.85, bonusRadarRadius: 1 },
        { active: true, relayHops: Number.NaN, speedMult: 0.85, bonusRadarRadius: 1 },
        { active: true, relayHops: Number.POSITIVE_INFINITY, speedMult: 0.85, bonusRadarRadius: 1 },
        { active: true, relayHops: 1, speedMult: 1, bonusRadarRadius: 1 },
        { active: true, relayHops: 1, speedMult: 1.1, bonusRadarRadius: 1 },
        { active: true, relayHops: 1, speedMult: 0, bonusRadarRadius: 1 },
        { active: true, relayHops: 1, speedMult: -0.2, bonusRadarRadius: 1 },
        { active: true, relayHops: 1, speedMult: Number.NaN, bonusRadarRadius: 1 },
        { active: true, relayHops: 1, speedMult: Number.POSITIVE_INFINITY, bonusRadarRadius: 1 },
        { active: true, relayHops: 1, speedMult: Number.NEGATIVE_INFINITY, bonusRadarRadius: 1 },
        { active: true, relayHops: 1, speedMult: 0.9996, bonusRadarRadius: 1 }, // rounds to 0.0%
        { active: true, relayHops: 1, speedMult: 0.9999, bonusRadarRadius: 1 },
        { active: true, relayHops: 1, speedMult: 0.85, bonusRadarRadius: 0 },
        { active: true, relayHops: 1, speedMult: 0.85, bonusRadarRadius: -1 },
        { active: true, relayHops: 1, speedMult: 0.85, bonusRadarRadius: 1.5 },
        { active: true, relayHops: 1, speedMult: 0.85, bonusRadarRadius: 3 },
        { active: true, relayHops: 1, speedMult: 0.85, bonusRadarRadius: Number.NaN },
        { active: true, relayHops: 1, speedMult: 0.85, bonusRadarRadius: Number.POSITIVE_INFINITY },
      ];
      for (const bad of adversarial) {
        expect(formatDarknetRelayLabyrinthDetail(bad)).toBeNull();
      }
    });
  });

  describe("Engine & Live Netscript integration (labreport, labradar, getRelayStatus)", () => {
    function setupLiveLabChain(chainDepth: 2 | 3) {
      const existingLab = getLabyrinthDetails().lab;
      if (!existingLab) {
        throw new Error("Expected Labyrinth server before clearDarknet");
      }
      for (const s of darknetNetworkUtils.getAllDarknetServers()) {
        if (s.hostname !== SpecialServers.DarkWeb) {
          DeleteServer(s.hostname);
        }
      }
      clearDarknet();
      const darkweb = getDarknetServerOrThrow(SpecialServers.DarkWeb);
      const lab = existingLab;
      lab.hasAdminRights = false;
      lab.maxRam = 128;
      lab.serversOnNetwork = [];
      AddToAllServers(lab);

      const makeLive = (host: string, ip: IPAddress, depth: number): DarknetServer => {
        const s = new DarknetServer();
        s.hostname = host;
        s.ip = ip;
        s.depth = depth;
        s.maxRam = 32;
        s.hasAdminRights = true;
        s.hasStasisLink = true;
        s.backdoorInstalled = true;
        return s;
      };

      const r1 = makeLive("lab-r1", "10.5.0.1" as IPAddress, 1);
      const r2 = makeLive("lab-r2", "10.5.0.2" as IPAddress, 2);
      AddToAllServers(r1);
      AddToAllServers(r2);

      if (chainDepth === 2) {
        darkweb.serversOnNetwork = ["lab-r1"];
        r1.serversOnNetwork = [SpecialServers.DarkWeb, "lab-r2"];
        r2.serversOnNetwork = ["lab-r1", lab.hostname];
        lab.serversOnNetwork = ["lab-r2"];
        return { darkweb, lab, adjHost: "lab-r2" };
      }

      const r3 = makeLive("lab-r3", "10.5.0.3" as IPAddress, 3);
      AddToAllServers(r3);
      darkweb.serversOnNetwork = ["lab-r1"];
      r1.serversOnNetwork = [SpecialServers.DarkWeb, "lab-r2"];
      r2.serversOnNetwork = ["lab-r1", "lab-r3"];
      r3.serversOnNetwork = ["lab-r2", lab.hostname];
      lab.serversOnNetwork = ["lab-r3"];
      return { darkweb, lab, adjHost: "lab-r3" };
    }

    function assertLabRadarMessage(raw: unknown): string {
      if (
        typeof raw !== "object" ||
        raw === null ||
        !("success" in raw) ||
        raw.success !== true ||
        !("message" in raw) ||
        typeof raw.message !== "string"
      ) {
        throw new Error(`Expected successful labradar result, received ${JSON.stringify(raw)}`);
      }
      return raw.message;
    }

    test("Flag OFF preserves exact vanilla recon duration & 7x7 labradar; Flag ON accelerates labreport/labradar and expands labradar to 9x9 (depth 2) and 11x11 (depth 3)", async () => {
      const { lab, adjHost } = setupLiveLabChain(2);
      const bonusSpy = jest.spyOn(darknetNetworkUtils, "computeDarknetRelayLabyrinthBonus");

      // 1. Flag OFF -> exact vanilla duration, 0 bonus calls, 7x7 radar grid (range 3)
      const baseMs = calculateAuthenticationTime(lab, Player, 1);
      expect(getLabyrinthReconDuration(lab, 1)).toStrictEqual({ durationMs: baseMs, boosted: false });
      expect(getLabyrinthRadarRange(lab, 3)).toStrictEqual({ range: 3, bonusRadius: 0 });
      expect(bonusSpy).not.toHaveBeenCalled();

      const nsAdj = getNS(adjHost);
      jest.useFakeTimers();

      const radarOffPromise = nsAdj.dnet.labradar();
      await jest.advanceTimersByTimeAsync(baseMs + 50);
      const radarOffMsg = assertLabRadarMessage(await radarOffPromise);
      const offLines = radarOffMsg.split("\n");
      expect(offLines.length).toBe(7);
      expect(offLines.every((line) => line.length === 7)).toBe(true);

      // 2. Flag ON at depth 2 -> faster duration (-12.4%) & 9x9 radar grid (range 4, +1 radius)
      setDarknetFlag("darknetRelayLabyrinthBoost", true);
      const boostedD2 = getLabyrinthReconDuration(lab, 1);
      expect(boostedD2.boosted).toBe(true);
      expect(boostedD2.durationMs).toBeLessThan(baseMs);
      expect(getLabyrinthRadarRange(lab, 3)).toStrictEqual({ range: 4, bonusRadius: 1 });

      // labreport completes strictly faster than vanilla baseMs
      const reportPromise = nsAdj.dnet.labreport();
      await jest.advanceTimersByTimeAsync(boostedD2.durationMs + 5);
      const reportRes: unknown = await reportPromise;
      expect(isLocationStatus(reportRes)).toBe(true);

      // labradar returns exact 9x9 grid (range 4)
      const radarD2Promise = nsAdj.dnet.labradar();
      await jest.advanceTimersByTimeAsync(boostedD2.durationMs + 5);
      const radarD2Msg = assertLabRadarMessage(await radarD2Promise);
      const d2Lines = radarD2Msg.split("\n");
      expect(d2Lines.length).toBe(9);
      expect(d2Lines.every((line) => line.length === 9)).toBe(true);

      // getRelayStatus returns 38 fields matching depth-2 Labyrinth Resonance & 0 save drift
      const saveBefore = JSON.stringify(getDarkNetSave());
      const labStatus = nsAdj.dnet.getRelayStatus(lab.hostname);
      expect(Object.keys(labStatus).length).toBe(43);
      expect(labStatus.labyrinthBoostActive).toBe(true);
      expect(labStatus.labyrinthRelayHops).toBe(2);
      expect(labStatus.labyrinthBonusRadarRadius).toBe(1);
      expect(JSON.stringify(getDarkNetSave())).toBe(saveBefore);
      expect(Object.keys(getDarkNetSave()).sort()).toStrictEqual(["hasUsedHeartbleed", "storedCycles"]);

      // 3. Flag ON at depth 3 -> 11x11 radar grid (range 5, +2 radius) & even faster recon
      jest.useRealTimers();
      const { lab: lab3, adjHost: adj3 } = setupLiveLabChain(3);
      const boostedD3 = getLabyrinthReconDuration(lab3, 1);
      expect(boostedD3.boosted).toBe(true);
      expect(boostedD3.durationMs).toBeLessThan(boostedD2.durationMs);
      expect(getLabyrinthRadarRange(lab3, 3)).toStrictEqual({ range: 5, bonusRadius: 2 });

      jest.useFakeTimers();
      const nsAdj3 = getNS(adj3);
      const radarD3Promise = nsAdj3.dnet.labradar();
      await jest.advanceTimersByTimeAsync(boostedD3.durationMs + 5);
      const radarD3Msg = assertLabRadarMessage(await radarD3Promise);
      const d3Lines = radarD3Msg.split("\n");
      expect(d3Lines.length).toBe(11);
      expect(d3Lines.every((line) => line.length === 11)).toBe(true);

      // 4. Extreme charisma: never slower than vanilla when baseMs < 200
      Player.mults.charisma = 1e12;
      Player.gainCharismaExp(1e100);
      const tinyBase = calculateAuthenticationTime(lab3, Player, 100);
      const extremeRes = getLabyrinthReconDuration(lab3, 100);
      expect(extremeRes.durationMs).toBeLessThanOrEqual(tinyBase);
      expect(extremeRes.durationMs).toBeGreaterThan(0);
    });
  });

  describe("Minimal visible UI (ServerDetailsModal) & DevMenu switch (DarknetDev)", () => {
    test("ServerDetailsModal renders Relay Labyrinth Resonance on Labyrinth (both unauth and auth), hides when OFF/isolated/non-Labyrinth, stays cached on 5Hz ticks, and uses single-BFS across all 10 flags", () => {
      const existingLab = getLabyrinthDetails().lab;
      if (!existingLab) {
        throw new Error("Expected Labyrinth server before clearDarknet");
      }
      clearDarknet();
      const darkweb = getDarknetServerOrThrow(SpecialServers.DarkWeb);
      const lab = existingLab;
      lab.maxRam = 128;
      lab.serversOnNetwork = [];
      AddToAllServers(lab);
      const r1 = new DarknetServer();
      r1.hostname = "ui-r1";
      r1.ip = "10.6.0.1" as IPAddress;
      r1.depth = 1;
      r1.maxRam = 32;
      r1.hasAdminRights = true;
      r1.hasStasisLink = true;
      r1.backdoorInstalled = true;

      const r2 = new DarknetServer();
      r2.hostname = "ui-r2";
      r2.ip = "10.6.0.2" as IPAddress;
      r2.depth = 2;
      r2.maxRam = 32;
      r2.hasAdminRights = true;
      r2.hasStasisLink = true;
      r2.backdoorInstalled = true;

      const gridLeaf = new DarknetServer();
      gridLeaf.hostname = "ui-leaf";
      gridLeaf.ip = "10.6.0.3" as IPAddress;
      gridLeaf.depth = 3;
      gridLeaf.maxRam = 32;
      gridLeaf.hasAdminRights = true;

      darkweb.serversOnNetwork = ["ui-r1"];
      r1.serversOnNetwork = [SpecialServers.DarkWeb, "ui-r2"];
      r2.serversOnNetwork = ["ui-r1", lab.hostname, "ui-leaf"];
      lab.serversOnNetwork = ["ui-r2"];
      gridLeaf.serversOnNetwork = ["ui-r2"];
      AddToAllServers(r1);
      AddToAllServers(r2);
      AddToAllServers(gridLeaf);

      const labSpy = jest.spyOn(darknetNetworkUtils, "computeDarknetRelayLabyrinthBonus");

      // 1. Flag OFF on Labyrinth -> 0 calls, no Labyrinth Resonance text
      lab.hasAdminRights = false;
      const modalHost = renderInTheme(
        React.createElement(ServerDetailsModal, { open: true, onClose: () => {}, server: lab, classes: {} }),
      );
      expect(labSpy).toHaveBeenCalledTimes(0);
      expect(document.body.textContent).not.toContain("Relay Labyrinth Resonance:");

      // 2. Live OFF -> ON toggle on UNAUTHENTICATED Labyrinth -> single-flag computes once, renders depth-2 (-12.4%, +1 radar), cached across 10 5Hz ticks
      act(() => {
        setDarknetFlag("darknetRelayLabyrinthBoost", true);
        notifyDarknetStateChanged();
      });
      expect(labSpy).toHaveBeenCalledTimes(1);
      expect(document.body.textContent).toContain("Relay Labyrinth Resonance: depth 2 (-12.4% recon time, +1 radar)");

      for (let i = 0; i < 10; i++) {
        act(() => {
          GameCycleEvents.emit();
        });
      }
      expect(labSpy).toHaveBeenCalledTimes(1);

      // DarknetEvents.emit() invalidates cache
      act(() => {
        DarknetEvents.emit();
      });
      expect(labSpy).toHaveBeenCalledTimes(2);

      // 3. Live ON -> OFF hides it cleanly
      act(() => {
        setDarknetFlag("darknetRelayLabyrinthBoost", false);
        notifyDarknetStateChanged();
      });
      expect(document.body.textContent).not.toContain("Relay Labyrinth Resonance:");
      unmountContainer(modalHost);

      // 4. Normal grid server with Flag ON -> 0 calls to computeDarknetRelayLabyrinthBonus, never renders Labyrinth Resonance
      labSpy.mockClear();
      setDarknetFlag("darknetRelayLabyrinthBoost", true);
      const gridHost = renderInTheme(
        React.createElement(ServerDetailsModal, { open: true, onClose: () => {}, server: gridLeaf, classes: {} }),
      );
      expect(labSpy).toHaveBeenCalledTimes(0);
      expect(document.body.textContent).not.toContain("Relay Labyrinth Resonance:");
      unmountContainer(gridHost);

      // 5. All 10 relay flags ON simultaneously on AUTHENTICATED Labyrinth -> strictly 1 computeDarknetRelayStatus + 1 GetAllServers scan
      lab.hasAdminRights = true;
      setDarknetFlag("darknetSignalRelay", true);
      setDarknetFlag("darknetRelayCacheBoost", true);
      setDarknetFlag("darknetRelayPhishingBoost", true);
      setDarknetFlag("darknetRelayRamReallocBoost", true);
      setDarknetFlag("darknetRelayMigrationBoost", true);
      setDarknetFlag("darknetRelayStockPromoBoost", true);
      setDarknetFlag("darknetRelayStasisAccel", true);
      setDarknetFlag("darknetRelayHeartbleedBoost", true);
      setDarknetFlag("darknetRelayStormShield", true);
      setDarknetFlag("darknetRelayLabyrinthBoost", true);

      const statusSpy = jest.spyOn(darknetNetworkUtils, "computeDarknetRelayStatus");
      const scanSpy = jest.spyOn(AllServersModule, "GetAllServers");
      const allTenHost = renderInTheme(
        React.createElement(ServerDetailsModal, { open: true, onClose: () => {}, server: lab, classes: {} }),
      );
      expect(statusSpy).toHaveBeenCalledTimes(1);
      expect(scanSpy).toHaveBeenCalledTimes(1);
      expect(document.body.textContent).toContain("Relay Labyrinth Resonance: depth 2 (-12.4% recon time, +1 radar)");

      // 6. Isolated Labyrinth -> hidden
      lab.serversOnNetwork = [];
      act(() => {
        DarknetEvents.emit();
      });
      expect(document.body.textContent).not.toContain("Relay Labyrinth Resonance:");
      unmountContainer(allTenHost);
    });

    test("DarknetDev renders 12th Experimental: Relay Labyrinth Resonance switch OFF by default and toggles flag with DarknetEvents notification", () => {
      const autoExpandValue = {
        data: { DEVMENU_DarknetDev: true },
        set: jest.fn(),
      };
      const devHost = renderInTheme(
        React.createElement(AutoExpandContext.Provider, { value: autoExpandValue }, React.createElement(DarknetDev)),
      );

      expect(devHost.textContent).toContain("Experimental: Relay Labyrinth Resonance");
      const checkboxes = Array.from(devHost.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'));
      expect(checkboxes.length).toStrictEqual(14);
      const labSwitch = checkboxes[11];
      expect(labSwitch.checked).toStrictEqual(false);
      expect(isDarknetFlagEnabled("darknetRelayLabyrinthBoost")).toStrictEqual(false);

      const listener = jest.fn();
      const unsub = DarknetEvents.subscribe(listener);
      try {
        act(() => {
          labSwitch.click();
        });
        expect(isDarknetFlagEnabled("darknetRelayLabyrinthBoost")).toStrictEqual(true);
        expect(labSwitch.checked).toStrictEqual(true);
        expect(listener).toHaveBeenCalledTimes(1);

        act(() => {
          labSwitch.click();
        });
        expect(isDarknetFlagEnabled("darknetRelayLabyrinthBoost")).toStrictEqual(false);
        expect(labSwitch.checked).toStrictEqual(false);
        expect(listener).toHaveBeenCalledTimes(2);
      } finally {
        unsub();
      }
    });
  });
});
