import fs from "node:fs";
import zlib from "node:zlib";
import { CompletedProgramName } from "@enums";
import { Player } from "@player";
import { Aliases, GlobalAliases } from "../../src/Alias";
import { resetIndustryResearchTrees } from "../../src/Corporation/data/IndustryData";
import { staneksGift } from "../../src/CotMG/Helper";
import * as DarknetEngineApi from "../../src/DarkNet/api/DarknetEngineApi";
import {
  isDarknetFlagEnabled,
  resetDarknetFlags,
  setDarknetFlag,
  withDarknetFlag,
  withDarknetFlagAsync,
} from "../../src/DarkNet/DarknetFeatureFlags";
import { MAX_NET_DEPTH, ModelIds, NET_WIDTH, ResponseCodeEnum } from "../../src/DarkNet/Enums";
import { clearDarknet, loadDarknet, populateDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import {
  type DarknetNetworkDiagnosticsReport,
  freezeServer,
  getDarknetNetworkDiagnostics,
  validateDarknetNetwork,
} from "../../src/DarkNet/controllers/NetworkMovement";
import { getTimingAttackConfig, serverFactory } from "../../src/DarkNet/controllers/ServerGenerator";
import * as AuthenticationModule from "../../src/DarkNet/effects/authentication";
import { getDarkscapeNavigator } from "../../src/DarkNet/effects/effects";
import { DnetServerBuilder } from "../../src/DarkNet/models/DarknetServerOptions";
import {
  DarknetState,
  getServerState,
  hasUsedHeartbleed,
  prestigeDarknetState,
  setMigrationProgress,
} from "../../src/DarkNet/models/DarknetStateStore";
import {
  getLabyrinthDetails,
  getLabyrinthServerNames,
  getNetDepth,
  isSpecialStationaryDarknetServer,
  labData,
} from "../../src/DarkNet/utils/darknetLabyrinthMeta";
import { getAllDarknetServers, getAllMovableDarknetServers } from "../../src/DarkNet/utils/darknetNetworkUtils";
import { getDarknetServerOrThrow } from "../../src/DarkNet/utils/darknetServerUtils";
import { resetGangs } from "../../src/Gang/AllGangs";
import { resetGoPromises } from "../../src/Go/boardAnalysis/goAI";
import { helpers } from "../../src/Netscript/NetscriptHelpers";
import { recentScripts } from "../../src/Netscript/RecentScripts";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { NetscriptPorts } from "../../src/NetscriptPort";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { getSaveData, loadGame } from "../../src/SaveObject";
import {
  connectServers,
  createUniqueRandomIp,
  DeleteServer,
  disconnectServers,
  GetAllServers,
  GetServer,
  GetServerOrThrow,
} from "../../src/Server/AllServers";
import { DarknetServer } from "../../src/Server/DarknetServer";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Settings } from "../../src/Settings/Settings";
import { deleteStockMarket } from "../../src/StockMarket/StockMarket";
import { Terminal } from "../../src/Terminal";
import type { PositiveInteger } from "../../src/types";
import * as db from "../../src/db";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import * as FileUtils from "../../src/utils/FileUtils";
import * as ExceptionAlert from "../../src/utils/helpers/exceptionAlert";
import {
  fixDoImportIssue,
  getFirstDarknetServerAdjacentToDarkWeb,
  getNS,
  getWorkerScriptAndNS,
  initGameEnvironment,
  setupBasicTestingEnvironment,
} from "../jest/Utilities";

fixDoImportIssue();

const V301_FIXTURE = "test/jest/save-files/v3.0.1.gz";

interface SavedDarknetSnapshot {
  hostname: string;
  depth: number;
  leftOffset: number;
  isStationary: boolean;
  hasStasisLink: boolean;
  maxRam: number;
  serversOnNetwork: string[];
}

interface RawServerJson {
  ctor: string;
  data: {
    hostname: string;
    depth: number;
    leftOffset: number;
    isStationary: boolean;
    hasStasisLink: boolean;
    maxRam: number;
    serversOnNetwork: string[];
  };
}

function readV301DarknetSnapshot(): SavedDarknetSnapshot[] {
  const raw = JSON.parse(zlib.gunzipSync(fs.readFileSync(V301_FIXTURE)).toString("utf8")) as {
    data: { AllServersSave: string };
  };
  const servers = JSON.parse(raw.data.AllServersSave) as Record<string, RawServerJson>;
  return Object.values(servers)
    .filter((entry) => entry.ctor === "DarknetServer")
    .map((entry) => ({
      hostname: entry.data.hostname,
      depth: entry.data.depth,
      leftOffset: entry.data.leftOffset,
      isStationary: entry.data.isStationary,
      hasStasisLink: entry.data.hasStasisLink,
      maxRam: entry.data.maxRam,
      serversOnNetwork: [...entry.data.serversOnNetwork],
    }))
    .sort((a, b) => a.hostname.localeCompare(b.hostname));
}

function captureLiveDarknetSnapshot(): SavedDarknetSnapshot[] {
  return getAllDarknetServers()
    .map((s) => ({
      hostname: s.hostname,
      depth: s.depth,
      leftOffset: s.leftOffset,
      isStationary: s.isStationary,
      hasStasisLink: s.hasStasisLink,
      maxRam: s.maxRam,
      serversOnNetwork: [...s.serversOnNetwork],
    }))
    .sort((a, b) => a.hostname.localeCompare(b.hostname));
}

function getNetworkCells(): Array<{ depth: number; leftOffset: number; server: DarknetServer }> {
  const cells: Array<{ depth: number; leftOffset: number; server: DarknetServer }> = [];
  for (let d = 0; d < MAX_NET_DEPTH; d++) {
    for (let w = 0; w < NET_WIDTH; w++) {
      const cell = DarknetState.Network[d]?.[w];
      if (cell !== null && cell !== undefined) {
        cells.push({ depth: d, leftOffset: w, server: cell });
      }
    }
  }
  return cells;
}

function captureGridLayout(): Array<{ depth: number; leftOffset: number; hostname: string }> {
  return getNetworkCells().map((c) => ({ depth: c.depth, leftOffset: c.leftOffset, hostname: c.server.hostname }));
}

describe("Darknet Convergence PR-D3 (DEC-027 Step 3) — Experimental Feature Flags Dual OFF/ON Suite", () => {
  let savedSettings: typeof Settings | null = null;
  let savedTerminalHistory: typeof Terminal.outputHistory = [];
  let caughtExceptionAlerts: string[] = [];

  beforeAll(() => {
    savedSettings = structuredClone(Settings);
    savedTerminalHistory = Terminal.outputHistory.slice();
    initGameEnvironment();
  });

  function resetSingletons(): void {
    resetDarknetFlags();
    DarknetState.mutationLock?.();
    prestigeWorkerScripts();
    workerScripts.clear();
    cancelAllPendingSpawns();
    NetscriptPorts.clear();
    if (GetAllServers(true).length > 0) {
      for (const labName of getLabyrinthServerNames()) {
        const labServer = GetServer(labName);
        if (labServer && !labServer.maxRam) {
          labServer.maxRam = 128;
        }
      }
      const darkwebServer = GetServer(SpecialServers.DarkWeb);
      if (darkwebServer && !darkwebServer.maxRam) {
        darkwebServer.maxRam = 16;
      }
      try {
        clearDarknet();
      } catch {
        // Ignore teardown when currentServer is unavailable
      }
    }
    prestigeDarknetState(true);
    resetGangs();
    deleteStockMarket();
    resetIndustryResearchTrees();
    resetGoPromises();
    staneksGift.fragments.length = 0;
    Aliases.clear();
    GlobalAliases.clear();
    recentScripts.length = 0;
  }

  function installTestMocks(): void {
    Settings.AutosaveInterval = 999_999;
    Settings.SuppressLoadPopups = true;
    Settings.SuppressSavedGameToast = true;
    Settings.SuppressErrorModals = true;
    Settings.SuppressFactionInvites = true;
    Settings.SuppressTravelConfirmation = true;
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    jest.spyOn(SnackbarEvents, "emit").mockImplementation(() => {});
    jest.spyOn(FileUtils, "downloadContentAsFile").mockImplementation(() => {});
    jest.spyOn(db, "save").mockResolvedValue(undefined);
    jest.spyOn(db, "load").mockResolvedValue(new Uint8Array([1]));
    jest.spyOn(ExceptionAlert, "exceptionAlert").mockImplementation((err: unknown) => {
      caughtExceptionAlerts.push(err instanceof Error ? err.message : String(err));
    });
  }

  function setupPopulatedDarknet(): void {
    Player.sourceFiles.set(15, 1);
    getDarkscapeNavigator();
    Player.getHomeComputer().programs.push(CompletedProgramName.formulas);
    Player.mults.charisma = 1e10;
    Player.mults.hacking = 1e10;
    Player.gainCharismaExp(1e100);
    Player.gainHackingExp(1e100);
    for (let attempt = 0; attempt < 20; attempt++) {
      const lab = getLabyrinthDetails().lab;
      if (lab && lab.serversOnNetwork.some((h) => h !== SpecialServers.Home && h !== SpecialServers.DarkWeb)) {
        break;
      }
      clearDarknet();
      populateDarknet();
    }
  }

  beforeEach(() => {
    caughtExceptionAlerts = [];
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    resetSingletons();
    setupBasicTestingEnvironment();
    installTestMocks();
  });

  afterEach(() => {
    resetSingletons();
    Terminal.outputHistory = savedTerminalHistory.slice();
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
  });

  describe("Flag 1: idempotentDarknetLoadPreserveTopology", () => {
    test("Flag OFF (vanilla): loadDarknet consumes Math.random() and rewires v3.0.1.gz topology, and frozen-only networks are wiped by populateDarknet", async () => {
      expect(isDarknetFlagEnabled("idempotentDarknetLoadPreserveTopology")).toStrictEqual(false);
      const savedV301 = readV301DarknetSnapshot();
      expect(savedV301.length).toStrictEqual(36);

      const loaded = await loadGame(new Uint8Array(fs.readFileSync(V301_FIXTURE)));
      expect(loaded).toStrictEqual(true);

      // Vanilla loadDarknet consumes Math.random() and rewires edges when invoked on cleared grid
      prestigeDarknetState(true);
      const randSpy = jest.spyOn(Math, "random");
      loadDarknet();
      expect(randSpy.mock.calls.length).toBeGreaterThan(0);
      randSpy.mockRestore();

      // Vanilla populateDarknet wipes frozen-only networks via clearDarknet() because getAllMovableDarknetServers().length === 0
      const movableBefore = getAllMovableDarknetServers();
      expect(movableBefore.length).toBeGreaterThan(0);
      const frozenHostnames = new Set(movableBefore.map((s) => s.hostname));
      for (const server of movableBefore) {
        freezeServer(server);
      }
      expect(getAllMovableDarknetServers().length).toStrictEqual(0);
      populateDarknet();
      expect(getAllMovableDarknetServers().length).toBeGreaterThan(0);
      const survivingFrozen = getAllDarknetServers().filter((s) => frozenHostnames.has(s.hostname) && s.maxRam === 0);
      expect(survivingFrozen.length).toStrictEqual(0);
    });

    test("Flag ON: loading v3.0.1.gz consumes 0 Math.random() calls in loadDarknet(), preserves all 27 coords & all 36 servers' edges, and is strictly idempotent across save -> load -> save -> load", async () => {
      const savedV301 = readV301DarknetSnapshot();
      const movableExpected = savedV301.filter((s) => !isSpecialStationaryDarknetServer(s));
      expect(savedV301.length).toStrictEqual(36);
      expect(movableExpected.length).toStrictEqual(27);

      await withDarknetFlagAsync("idempotentDarknetLoadPreserveTopology", true, async () => {
        const v301Bytes = new Uint8Array(fs.readFileSync(V301_FIXTURE));
        expect(await loadGame(v301Bytes)).toStrictEqual(true);

        // Verify strictly 0 Math.random() calls in loadDarknet() on fresh cleared grid
        prestigeDarknetState(true);
        const randSpy = jest.spyOn(Math, "random");
        loadDarknet();
        expect(randSpy).not.toHaveBeenCalled();

        // Calling loadDarknet() again is a strict no-op
        loadDarknet();
        expect(randSpy).not.toHaveBeenCalled();
        randSpy.mockRestore();

        // Every one of the 27 movable servers is placed at its exact saved coordinate
        const gridCells = getNetworkCells();
        expect(gridCells.length).toStrictEqual(27);
        for (const expected of movableExpected) {
          const placed = DarknetState.Network[expected.depth]?.[expected.leftOffset];
          expect(placed?.hostname).toStrictEqual(expected.hostname);
        }

        // All 36 Darknet servers (darkweb + 8 labs + 27 movable) keep their exact saved edges (including darkweb <-> home)
        expect(captureLiveDarknetSnapshot()).toStrictEqual(savedV301);
        const darkweb = getDarknetServerOrThrow(SpecialServers.DarkWeb);
        expect(darkweb.serversOnNetwork).toContain(SpecialServers.Home);
        expect(GetServerOrThrow(SpecialServers.Home).serversOnNetwork).toContain(SpecialServers.DarkWeb);
        for (const labName of getLabyrinthServerNames()) {
          expect(GetServer(labName)).not.toBeNull();
        }

        validateDarknetNetwork();
        expect(caughtExceptionAlerts).toStrictEqual([]);

        // Strict idempotency across save -> load -> save -> load
        const save1 = await getSaveData();
        expect(await loadGame(save1)).toStrictEqual(true);
        expect(captureLiveDarknetSnapshot()).toStrictEqual(savedV301);

        const save2 = await getSaveData();
        expect(await loadGame(save2)).toStrictEqual(true);
        expect(captureLiveDarknetSnapshot()).toStrictEqual(savedV301);
        expect(getNetworkCells().length).toStrictEqual(27);

        validateDarknetNetwork();
        expect(caughtExceptionAlerts).toStrictEqual([]);
      });
    });

    test("Flag ON: preserves frozen-only and stasis-only saves without wiping and stays idempotent when grid contains only stationary servers", async () => {
      setupPopulatedDarknet();

      await withDarknetFlagAsync("idempotentDarknetLoadPreserveTopology", true, async () => {
        // Case A: Frozen-only save (all grid servers frozen -> isStationary=true, maxRam=0)
        const initialMovable = getAllMovableDarknetServers();
        expect(initialMovable.length).toBeGreaterThan(0);
        for (const server of initialMovable) {
          freezeServer(server);
        }
        expect(getAllMovableDarknetServers().length).toStrictEqual(0);
        const frozenSnapshot = captureLiveDarknetSnapshot();
        const frozenSave = await getSaveData();

        const randSpy = jest.spyOn(Math, "random");
        expect(await loadGame(frozenSave)).toStrictEqual(true);
        expect(captureLiveDarknetSnapshot()).toStrictEqual(frozenSnapshot);
        expect(getNetworkCells().length).toStrictEqual(initialMovable.length);

        // Repeated populateDarknet / loadDarknet on all-frozen grid returns early cleanly with 0 Math.random() calls
        randSpy.mockClear();
        populateDarknet();
        loadDarknet();
        expect(randSpy).not.toHaveBeenCalled();
        expect(captureLiveDarknetSnapshot()).toStrictEqual(frozenSnapshot);
        randSpy.mockRestore();

        // Case B: Stasis-only save (all grid servers stasis-linked -> getAllMovableDarknetServers().length === 0)
        resetSingletons();
        setupBasicTestingEnvironment();
        installTestMocks();
        setupPopulatedDarknet();
        setDarknetFlag("idempotentDarknetLoadPreserveTopology", true);

        const stasisTargets = getAllMovableDarknetServers();
        expect(stasisTargets.length).toBeGreaterThan(0);
        for (const server of stasisTargets) {
          server.hasStasisLink = true;
        }
        expect(getAllMovableDarknetServers().length).toStrictEqual(0);
        const stasisSnapshot = captureLiveDarknetSnapshot();
        const stasisSave = await getSaveData();

        const randSpyStasis = jest.spyOn(Math, "random");
        expect(await loadGame(stasisSave)).toStrictEqual(true);
        expect(captureLiveDarknetSnapshot()).toStrictEqual(stasisSnapshot);
        expect(getNetworkCells().length).toStrictEqual(stasisTargets.length);

        randSpyStasis.mockClear();
        populateDarknet();
        loadDarknet();
        expect(randSpyStasis).not.toHaveBeenCalled();
        randSpyStasis.mockRestore();
      });
    });

    test("Flag ON: OOB coordinates and coordinate collisions log console.error and skip placement without throwing", () => {
      setupPopulatedDarknet();
      clearDarknet();

      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      const randSpy = jest.spyOn(Math, "random");

      const firstAtCell = DnetServerBuilder({
        name: "dnet-collide-first",
        password: "pw1",
        modelId: ModelIds.NoPassword,
        staticPasswordHint: "h",
        depth: 2,
        leftOffset: 3,
        difficulty: 2,
        preventBlockedRam: true,
      });
      const secondAtCell = DnetServerBuilder({
        name: "dnet-collide-second",
        password: "pw2",
        modelId: ModelIds.NoPassword,
        staticPasswordHint: "h",
        depth: 2,
        leftOffset: 3,
        difficulty: 2,
        preventBlockedRam: true,
      });
      const negCoord = DnetServerBuilder({
        name: "dnet-oob-neg",
        password: "pw3",
        modelId: ModelIds.NoPassword,
        staticPasswordHint: "h",
        depth: -1,
        leftOffset: 0,
        difficulty: 1,
        preventBlockedRam: true,
      });
      const highDepth = DnetServerBuilder({
        name: "dnet-oob-depth",
        password: "pw4",
        modelId: ModelIds.NoPassword,
        staticPasswordHint: "h",
        depth: MAX_NET_DEPTH,
        leftOffset: 0,
        difficulty: 1,
        preventBlockedRam: true,
      });
      const highOffset = DnetServerBuilder({
        name: "dnet-oob-width",
        password: "pw5",
        modelId: ModelIds.NoPassword,
        staticPasswordHint: "h",
        depth: 1,
        leftOffset: NET_WIDTH,
        difficulty: 1,
        preventBlockedRam: true,
      });
      const nanCoord = DnetServerBuilder({
        name: "dnet-oob-nan",
        password: "pw6",
        modelId: ModelIds.NoPassword,
        staticPasswordHint: "h",
        depth: Number.NaN,
        leftOffset: 0,
        difficulty: 1,
        preventBlockedRam: true,
      });

      try {
        withDarknetFlag("idempotentDarknetLoadPreserveTopology", true, () => {
          prestigeDarknetState(true);
          randSpy.mockClear();
          expect(() => loadDarknet()).not.toThrow();
          expect(randSpy).not.toHaveBeenCalled();

          expect(DarknetState.Network[2][3]).toBe(firstAtCell);
          expect(getNetworkCells().map((c) => c.server.hostname)).toStrictEqual([firstAtCell.hostname]);
          // 1 collision + 4 OOB servers = 5 console.error calls
          expect(errSpy).toHaveBeenCalledTimes(5);
        });
      } finally {
        for (const s of [firstAtCell, secondAtCell, negCoord, highDepth, highOffset, nanCoord]) {
          DeleteServer(s.hostname);
        }
        errSpy.mockRestore();
        randSpy.mockRestore();
      }
    });

    test("Flag ON: deterministically prunes dangling neighbors, deduplicates preserving order, keeps darkweb <-> home, repairs unidirectional edges, and connects depth-0 & bottom-depth servers", () => {
      setupPopulatedDarknet();
      const darkweb = getDarknetServerOrThrow(SpecialServers.DarkWeb);
      const lab = getLabyrinthDetails().lab;
      if (!lab) {
        throw new Error("Expected active labyrinth server");
      }
      const bottomDepth = getNetDepth() - 1;

      for (const s of getAllDarknetServers()) {
        if (!isSpecialStationaryDarknetServer(s)) {
          DeleteServer(s.hostname);
        }
      }
      prestigeDarknetState(true);

      const d0 = DnetServerBuilder({
        name: "dnet-san-depth0",
        password: "pw",
        modelId: ModelIds.NoPassword,
        staticPasswordHint: "h",
        depth: 0,
        leftOffset: 1,
        difficulty: 1,
        preventBlockedRam: true,
      });
      const mid = DnetServerBuilder({
        name: "dnet-san-mid",
        password: "pw",
        modelId: ModelIds.NoPassword,
        staticPasswordHint: "h",
        depth: 2,
        leftOffset: 2,
        difficulty: 2,
        preventBlockedRam: true,
      });
      const bot = DnetServerBuilder({
        name: "dnet-san-bottom",
        password: "pw",
        modelId: ModelIds.NoPassword,
        staticPasswordHint: "h",
        depth: bottomDepth,
        leftOffset: 4,
        difficulty: 5,
        preventBlockedRam: true,
      });

      const home = GetServerOrThrow(SpecialServers.Home);
      connectServers(home, darkweb);
      darkweb.serversOnNetwork = [SpecialServers.Home, "ghost-dw", SpecialServers.Home];
      d0.serversOnNetwork = ["ghost-d0-a", mid.hostname, "ghost-d0-b", mid.hostname];
      mid.serversOnNetwork = ["ghost-mid"];
      bot.serversOnNetwork = ["ghost-bot", mid.hostname];
      lab.serversOnNetwork = ["ghost-lab"];

      const randSpy = jest.spyOn(Math, "random");
      try {
        withDarknetFlag("idempotentDarknetLoadPreserveTopology", true, () => {
          loadDarknet();
          expect(randSpy).not.toHaveBeenCalled();

          // darkweb preserves home, pruned ghost, deduplicated, and connected to d0
          expect(darkweb.serversOnNetwork).toStrictEqual([SpecialServers.Home, d0.hostname]);
          expect(home.serversOnNetwork).toContain(SpecialServers.DarkWeb);

          // d0 pruned ghosts, deduplicated mid preserving order, and connected to darkweb
          expect(d0.serversOnNetwork).toStrictEqual([mid.hostname, SpecialServers.DarkWeb]);

          // mid pruned ghost and received repaired reverse edges from d0 and bot
          expect(mid.serversOnNetwork).not.toContain("ghost-mid");
          expect(mid.serversOnNetwork).toContain(d0.hostname);
          expect(mid.serversOnNetwork).toContain(bot.hostname);

          // bot pruned ghost, kept mid, and connected to active labyrinth
          expect(bot.serversOnNetwork).toStrictEqual([mid.hostname, lab.hostname]);
          expect(lab.serversOnNetwork).toStrictEqual([bot.hostname]);

          validateDarknetNetwork();
          expect(caughtExceptionAlerts).toStrictEqual([]);
        });
      } finally {
        randSpy.mockRestore();
      }
    });

    test("Flag ON prunes self-loops (by hostname and IP) during loadDarknet(), while Flag OFF leaves darkweb self-loop unchanged", () => {
      setupPopulatedDarknet();
      const darkweb = getDarknetServerOrThrow(SpecialServers.DarkWeb);
      const home = GetServerOrThrow(SpecialServers.Home);

      for (const s of getAllDarknetServers()) {
        if (!isSpecialStationaryDarknetServer(s)) {
          DeleteServer(s.hostname);
        }
      }
      prestigeDarknetState(true);

      const d0 = DnetServerBuilder({
        name: "dnet-selfloop-d0",
        password: "pw",
        modelId: ModelIds.NoPassword,
        staticPasswordHint: "h",
        depth: 0,
        leftOffset: 2,
        difficulty: 1,
        preventBlockedRam: true,
      });
      const peer = DnetServerBuilder({
        name: "dnet-selfloop-peer",
        password: "pw",
        modelId: ModelIds.NoPassword,
        staticPasswordHint: "h",
        depth: 1,
        leftOffset: 2,
        difficulty: 2,
        preventBlockedRam: true,
      });

      connectServers(home, darkweb);
      darkweb.serversOnNetwork = [SpecialServers.Home, SpecialServers.DarkWeb, darkweb.ip];
      d0.serversOnNetwork = [d0.hostname, d0.ip, peer.hostname];
      peer.serversOnNetwork = [peer.hostname, d0.hostname];

      // Flag OFF (vanilla): darkweb is skipped by loadDarknet(), so its self-loop entries remain unchanged
      expect(isDarknetFlagEnabled("idempotentDarknetLoadPreserveTopology")).toStrictEqual(false);
      loadDarknet();
      expect(darkweb.serversOnNetwork).toContain(SpecialServers.DarkWeb);

      // Reset to deterministic state with self-loops on both darkweb and placed servers, then test Flag ON
      for (const s of getAllDarknetServers()) {
        if (!isSpecialStationaryDarknetServer(s) && s.hostname !== d0.hostname && s.hostname !== peer.hostname) {
          DeleteServer(s.hostname);
        }
      }
      prestigeDarknetState(true);
      d0.depth = 0;
      d0.leftOffset = 2;
      peer.depth = 1;
      peer.leftOffset = 2;
      darkweb.serversOnNetwork = [SpecialServers.Home, SpecialServers.DarkWeb, darkweb.ip];
      d0.serversOnNetwork = [d0.hostname, d0.ip, peer.hostname];
      peer.serversOnNetwork = [peer.hostname, peer.ip, d0.hostname];

      const randSpy = jest.spyOn(Math, "random");
      try {
        withDarknetFlag("idempotentDarknetLoadPreserveTopology", true, () => {
          loadDarknet();
          expect(randSpy).not.toHaveBeenCalled();

          expect(darkweb.serversOnNetwork).not.toContain(SpecialServers.DarkWeb);
          expect(darkweb.serversOnNetwork).not.toContain(darkweb.ip);
          expect(darkweb.serversOnNetwork).toStrictEqual([SpecialServers.Home, d0.hostname]);

          expect(d0.serversOnNetwork).not.toContain(d0.hostname);
          expect(d0.serversOnNetwork).not.toContain(d0.ip);
          expect(d0.serversOnNetwork).toStrictEqual([peer.hostname, SpecialServers.DarkWeb]);

          expect(peer.serversOnNetwork).not.toContain(peer.hostname);
          expect(peer.serversOnNetwork).not.toContain(peer.ip);
          expect(peer.serversOnNetwork).toStrictEqual([d0.hostname]);

          validateDarknetNetwork();
          expect(caughtExceptionAlerts).toStrictEqual([]);
        });
      } finally {
        randSpy.mockRestore();
      }
    });
  });

  describe("Flag 2: strictDarknetTargetValidation", () => {
    test("connectToSession: OFF swaps pid/threads on rooted labyrinth & TimingAttack; ON passes (pid, 0) isolating sessions and responseTime", () => {
      setupPopulatedDarknet();
      const lab = getLabyrinthDetails().lab;
      if (!lab) {
        throw new Error("Expected active labyrinth server");
      }
      lab.hasAdminRights = true;

      // Register a live unrelated victim script whose PID matches the caller's thread count
      const { ws: victimWs } = getWorkerScriptAndNS(SpecialServers.Home);
      const { ws, ns } = getWorkerScriptAndNS(SpecialServers.Home);
      workerScripts.set(victimWs.pid, victimWs);
      workerScripts.set(ws.pid, ws);
      expect(Number.isInteger(victimWs.pid) && victimWs.pid > 0).toStrictEqual(true);
      ws.scriptRef.threads = victimWs.pid as PositiveInteger;
      expect(victimWs.pid).not.toStrictEqual(ws.pid);

      const timingServer = serverFactory(getTimingAttackConfig, 5, 0, 0);
      timingServer.hasAdminRights = true;
      const checkPasswordSpy = jest.spyOn(AuthenticationModule, "checkPassword");

      try {
        // Flag OFF (vanilla): rooted labyrinth leaks session & labLocation onto unrelated victimWs.pid (threads!)
        expect(isDarknetFlagEnabled("strictDarknetTargetValidation")).toStrictEqual(false);
        getServerState(lab.hostname).authenticatedPIDs = [];
        DarknetState.labLocations = {};

        const labOff = ns.dnet.connectToSession(lab.hostname, lab.password);
        expect(labOff.success).toStrictEqual(true);
        expect(getServerState(lab.hostname).authenticatedPIDs).toContain(victimWs.pid);
        expect(getServerState(lab.hostname).authenticatedPIDs).toContain(ws.pid);
        expect(DarknetState.labLocations[victimWs.pid]).toBeDefined();

        // Flag OFF on TimingAttack: responseTime receives ws.pid instead of 0
        checkPasswordSpy.mockClear();
        const timingOff = ns.dnet.connectToSession(timingServer.hostname, "wrong-pass");
        expect(timingOff.success).toStrictEqual(false);
        expect(checkPasswordSpy).toHaveBeenCalledWith(timingServer, "wrong-pass", victimWs.pid, ws.pid);
        const offResp = checkPasswordSpy.mock.results[0]?.value as { data?: string };
        expect(offResp.data).toStrictEqual(`Response time: ${ws.pid}ms`);

        // Flag ON (hardened): rooted labyrinth records ONLY real ws.pid; TimingAttack passes responseTime = 0
        withDarknetFlag("strictDarknetTargetValidation", true, () => {
          getServerState(lab.hostname).authenticatedPIDs = [];
          DarknetState.labLocations = {};

          const labOn = ns.dnet.connectToSession(lab.hostname, lab.password);
          expect(labOn.success).toStrictEqual(true);
          expect(getServerState(lab.hostname).authenticatedPIDs).toStrictEqual([ws.pid]);
          expect(DarknetState.labLocations[victimWs.pid]).toBeUndefined();
          expect(DarknetState.labLocations[ws.pid]).toBeDefined();

          checkPasswordSpy.mockClear();
          const timingOn = ns.dnet.connectToSession(timingServer.hostname, "wrong-pass");
          expect(timingOn.success).toStrictEqual(false);
          expect(checkPasswordSpy).toHaveBeenCalledWith(timingServer, "wrong-pass", ws.pid, 0);
          const onResp = checkPasswordSpy.mock.results[0]?.value as { data?: string };
          expect(onResp.data).toStrictEqual("Response time: 0ms");
        });
      } finally {
        workerScripts.delete(victimWs.pid);
        workerScripts.delete(ws.pid);
        DeleteServer(timingServer.hostname);
      }
    });

    test("induceServerMigration: OFF returns progress: 0 on IP-addressed failure paths; ON resolves canonical hostname progress", async () => {
      setupPopulatedDarknet();
      const targetHost = getFirstDarknetServerAdjacentToDarkWeb();
      const target = getDarknetServerOrThrow(targetHost);
      const home = GetServerOrThrow(SpecialServers.Home);
      setMigrationProgress(target.hostname, 0.42);

      const nsHome = getNS(SpecialServers.Home);
      const nsTarget = getNS(target.hostname);

      // Flag OFF (vanilla): IP-addressed unconnected, self-target, and post-delay failures return progress: 0
      expect(isDarknetFlagEnabled("strictDarknetTargetValidation")).toStrictEqual(false);
      const offUnconnected = await nsHome.dnet.induceServerMigration(target.ip);
      expect(offUnconnected.success).toStrictEqual(false);
      expect(offUnconnected.code).toStrictEqual(ResponseCodeEnum.DirectConnectionRequired);
      expect(offUnconnected.progress).toStrictEqual(0);

      const offSelf = await nsTarget.dnet.induceServerMigration(target.ip);
      expect(offSelf.success).toStrictEqual(false);
      expect(offSelf.code).toStrictEqual(ResponseCodeEnum.DirectConnectionRequired);
      expect(offSelf.progress).toStrictEqual(0);

      connectServers(home, target);
      const delaySpyOff = jest.spyOn(helpers, "netscriptDelay").mockImplementationOnce(() => {
        disconnectServers(home, target);
        return Promise.resolve();
      });
      const offPostDelay = await nsHome.dnet.induceServerMigration(target.ip);
      delaySpyOff.mockRestore();
      expect(offPostDelay.success).toStrictEqual(false);
      expect(offPostDelay.code).toStrictEqual(ResponseCodeEnum.DirectConnectionRequired);
      expect(offPostDelay.progress).toStrictEqual(0);

      // Flag ON (hardened): all IP-addressed failure paths preserve canonical progress 0.42
      await withDarknetFlagAsync("strictDarknetTargetValidation", true, async () => {
        const onUnconnected = await nsHome.dnet.induceServerMigration(target.ip);
        expect(onUnconnected.success).toStrictEqual(false);
        expect(onUnconnected.code).toStrictEqual(ResponseCodeEnum.DirectConnectionRequired);
        expect(onUnconnected.progress).toStrictEqual(0.42);

        const onSelf = await nsTarget.dnet.induceServerMigration(target.ip);
        expect(onSelf.success).toStrictEqual(false);
        expect(onSelf.code).toStrictEqual(ResponseCodeEnum.DirectConnectionRequired);
        expect(onSelf.progress).toStrictEqual(0.42);

        connectServers(home, target);
        const delaySpyOn = jest.spyOn(helpers, "netscriptDelay").mockImplementationOnce(() => {
          disconnectServers(home, target);
          return Promise.resolve();
        });
        const onPostDelay = await nsHome.dnet.induceServerMigration(target.ip);
        delaySpyOn.mockRestore();
        expect(onPostDelay.success).toStrictEqual(false);
        expect(onPostDelay.code).toStrictEqual(ResponseCodeEnum.DirectConnectionRequired);
        expect(onPostDelay.progress).toStrictEqual(0.42);
      });
    });

    test("getDepth: OFF returns -1 for labyrinth servers; ON returns labData depth matching getServerDetails (by hostname and IP)", () => {
      setupPopulatedDarknet();
      const lab = getLabyrinthDetails().lab;
      if (!lab) {
        throw new Error("Expected active labyrinth server");
      }
      const expectedLabDepth = labData[lab.hostname].depth;
      expect(expectedLabDepth).toBeGreaterThan(0);

      const movableHost = getFirstDarknetServerAdjacentToDarkWeb();
      const movable = getDarknetServerOrThrow(movableHost);
      const ns = getNS(SpecialServers.Home);

      // Flag OFF (vanilla)
      expect(isDarknetFlagEnabled("strictDarknetTargetValidation")).toStrictEqual(false);
      expect(ns.dnet.getDepth(lab.hostname)).toStrictEqual(-1);
      expect(ns.dnet.getDepth(lab.ip)).toStrictEqual(-1);
      expect(ns.dnet.getServerDetails(lab.hostname).depth).toStrictEqual(expectedLabDepth);

      // Flag ON (hardened)
      withDarknetFlag("strictDarknetTargetValidation", true, () => {
        expect(ns.dnet.getDepth(lab.hostname)).toStrictEqual(expectedLabDepth);
        expect(ns.dnet.getDepth(lab.ip)).toStrictEqual(expectedLabDepth);
        expect(ns.dnet.getDepth(lab.hostname)).toStrictEqual(ns.dnet.getServerDetails(lab.hostname).depth);
        expect(ns.dnet.getDepth(SpecialServers.DarkWeb)).toStrictEqual(-1);
        expect(ns.dnet.getDepth(movable.hostname)).toStrictEqual(movable.depth);
      });
    });

    test("heartbleed: OFF marks hasUsedHeartbleed on charisma failure; ON marks only after charisma check passes", async () => {
      setupPopulatedDarknet();
      const targetHost = getFirstDarknetServerAdjacentToDarkWeb();
      const target = getDarknetServerOrThrow(targetHost);
      target.requiredCharismaSkill = 500;

      const nsDarkweb = getNS(SpecialServers.DarkWeb);

      // Drop player charisma below target requirement
      Player.mults.charisma = 1;
      Player.exp.charisma = 0;
      Player.skills.charisma = 1;
      expect(Player.skills.charisma).toBeLessThan(target.requiredCharismaSkill);

      // Flag OFF (vanilla): charisma failure permanently sets hasUsedHeartbleed = true
      DarknetState.hasUsedHeartbleed = false;
      const offFail = await nsDarkweb.dnet.heartbleed(target.hostname);
      expect(offFail.success).toStrictEqual(false);
      expect(offFail.code).toStrictEqual(ResponseCodeEnum.NotEnoughCharisma);
      expect(hasUsedHeartbleed()).toStrictEqual(true);

      // Flag ON (hardened): charisma failure leaves hasUsedHeartbleed = false; passing charisma sets it to true
      await withDarknetFlagAsync("strictDarknetTargetValidation", true, async () => {
        DarknetState.hasUsedHeartbleed = false;
        const onFail = await nsDarkweb.dnet.heartbleed(target.hostname);
        expect(onFail.success).toStrictEqual(false);
        expect(onFail.code).toStrictEqual(ResponseCodeEnum.NotEnoughCharisma);
        expect(hasUsedHeartbleed()).toStrictEqual(false);

        Player.skills.charisma = 1000;
        const onSuccess = await nsDarkweb.dnet.heartbleed(target.hostname);
        expect(onSuccess.success).toStrictEqual(true);
        expect(onSuccess.code).toStrictEqual(ResponseCodeEnum.Success);
        expect(hasUsedHeartbleed()).toStrictEqual(true);
      });
    });
  });

  describe("Flag 3: darknetDiagnostics", () => {
    test("Flag OFF returns no-op report even on a corrupted network with 0 exceptionAlert calls, and DarknetEngineApi re-exports exact symbol", () => {
      expect(DarknetEngineApi.getDarknetNetworkDiagnostics).toBe(getDarknetNetworkDiagnostics);
      expect(isDarknetFlagEnabled("darknetDiagnostics")).toStrictEqual(false);

      setupPopulatedDarknet();
      const targetHost = getFirstDarknetServerAdjacentToDarkWeb();
      const target = getDarknetServerOrThrow(targetHost);
      target.serversOnNetwork.push("ghost-while-flag-off");

      const report: DarknetNetworkDiagnosticsReport = DarknetEngineApi.getDarknetNetworkDiagnostics();
      expect(report).toStrictEqual({
        enabled: false,
        ok: true,
        serverCount: 0,
        gridOccupiedCount: 0,
        tooFewServers: false,
        gridMismatches: [],
        danglingNeighbors: [],
        unidirectionalEdges: [],
        disconnectedDepthZero: [],
        staleGridCells: [],
        instanceMismatches: [],
      });
      expect(caughtExceptionAlerts).toStrictEqual([]);
    });

    test("Flag ON returns exact healthy report on populated Darknet and on v3.0.1.gz with 0 exceptionAlert calls", async () => {
      setupPopulatedDarknet();
      const expectedServerCount = getAllDarknetServers().length;
      const expectedGridCount = getNetworkCells().length;

      withDarknetFlag("darknetDiagnostics", true, () => {
        const snapshotBefore = captureLiveDarknetSnapshot();
        const gridBefore = captureGridLayout();

        const report = getDarknetNetworkDiagnostics();
        expect(report).toStrictEqual({
          enabled: true,
          ok: true,
          serverCount: expectedServerCount,
          gridOccupiedCount: expectedGridCount,
          tooFewServers: false,
          gridMismatches: [],
          danglingNeighbors: [],
          unidirectionalEdges: [],
          disconnectedDepthZero: [],
          staleGridCells: [],
          instanceMismatches: [],
        });
        expect(caughtExceptionAlerts).toStrictEqual([]);
        expect(captureLiveDarknetSnapshot()).toStrictEqual(snapshotBefore);
        expect(captureGridLayout()).toStrictEqual(gridBefore);
      });

      // Also verify healthy report on v3.0.1.gz loaded with idempotentDarknetLoadPreserveTopology ON
      await withDarknetFlagAsync("idempotentDarknetLoadPreserveTopology", true, async () => {
        await withDarknetFlagAsync("darknetDiagnostics", true, async () => {
          expect(await loadGame(new Uint8Array(fs.readFileSync(V301_FIXTURE)))).toStrictEqual(true);
          const v301Report = DarknetEngineApi.getDarknetNetworkDiagnostics();
          expect(v301Report).toStrictEqual({
            enabled: true,
            ok: true,
            serverCount: 36,
            gridOccupiedCount: 27,
            tooFewServers: false,
            gridMismatches: [],
            danglingNeighbors: [],
            unidirectionalEdges: [],
            disconnectedDepthZero: [],
            staleGridCells: [],
            instanceMismatches: [],
          });
          expect(caughtExceptionAlerts).toStrictEqual([]);
        });
      });
    });

    test("Flag ON detects every anomaly class (tooFewServers, gridMismatches, danglingNeighbors, unidirectionalEdges, disconnectedDepthZero, staleGridCells, instanceMismatches) with 0 exceptionAlerts and 0 mutations", () => {
      withDarknetFlag("darknetDiagnostics", true, () => {
        // 1. gridMismatches, danglingNeighbors, unidirectionalEdges, disconnectedDepthZero
        setupPopulatedDarknet();
        const darkweb = getDarknetServerOrThrow(SpecialServers.DarkWeb);
        const depth0Host = getFirstDarknetServerAdjacentToDarkWeb();
        const depth0 = getDarknetServerOrThrow(depth0Host);
        const movables = getAllMovableDarknetServers().filter((s) => s.hostname !== depth0.hostname);
        expect(movables.length).toBeGreaterThanOrEqual(3);
        const mismatchServer = movables[0];
        const danglingServer = movables[1];
        const unidirFrom = movables[2];
        const unidirTo = movables[0];

        // Inject gridMismatch: vacate mismatchServer's grid slot
        DarknetState.Network[mismatchServer.depth][mismatchServer.leftOffset] = null;

        // Inject danglingNeighbor
        danglingServer.serversOnNetwork.push("ghost-diag-neighbor");

        // Inject unidirectionalEdge (ensure not already connected)
        disconnectServers(unidirFrom, unidirTo);
        unidirFrom.serversOnNetwork.push(unidirTo.hostname);

        // Inject disconnectedDepthZero (remove symmetrically so only disconnectedDepthZero triggers)
        disconnectServers(depth0, darkweb);

        const snapBefore1 = captureLiveDarknetSnapshot();
        const gridBefore1 = captureGridLayout();
        const report1 = getDarknetNetworkDiagnostics();

        expect(report1.enabled).toStrictEqual(true);
        expect(report1.ok).toStrictEqual(false);
        expect(report1.tooFewServers).toStrictEqual(false);
        expect(report1.gridMismatches).toStrictEqual([
          { hostname: mismatchServer.hostname, depth: mismatchServer.depth, leftOffset: mismatchServer.leftOffset },
        ]);
        expect(report1.danglingNeighbors).toStrictEqual([
          { hostname: danglingServer.hostname, neighbor: "ghost-diag-neighbor" },
        ]);
        expect(report1.unidirectionalEdges).toStrictEqual([
          { hostname: unidirFrom.hostname, neighbor: unidirTo.hostname },
        ]);
        expect(report1.disconnectedDepthZero).toStrictEqual([depth0.hostname]);
        expect(report1.staleGridCells).toStrictEqual([]);
        expect(report1.instanceMismatches).toStrictEqual([]);
        expect(caughtExceptionAlerts).toStrictEqual([]);
        expect(captureLiveDarknetSnapshot()).toStrictEqual(snapBefore1);
        expect(captureGridLayout()).toStrictEqual(gridBefore1);

        // 2. staleGridCells (deleted from AllServers while still in DarknetState.Network; must NOT pollute instanceMismatches)
        resetSingletons();
        setupBasicTestingEnvironment();
        installTestMocks();
        setupPopulatedDarknet();
        setDarknetFlag("darknetDiagnostics", true);

        const staleTarget = getAllMovableDarknetServers()[0];
        const staleDepth = staleTarget.depth;
        const staleOffset = staleTarget.leftOffset;
        // Disconnect from valid neighbors first so only staleGridCells triggers cleanly
        for (const neighbor of [...staleTarget.serversOnNetwork]) {
          const peer = GetServer(neighbor);
          if (peer) {
            disconnectServers(staleTarget, peer);
          }
        }
        DeleteServer(staleTarget.hostname);

        const snapBefore2 = captureLiveDarknetSnapshot();
        const gridBefore2 = captureGridLayout();
        const report2 = getDarknetNetworkDiagnostics();
        expect(report2.ok).toStrictEqual(false);
        expect(report2.staleGridCells).toStrictEqual([
          { depth: staleDepth, leftOffset: staleOffset, hostname: staleTarget.hostname },
        ]);
        expect(report2.instanceMismatches).toStrictEqual([]);
        expect(caughtExceptionAlerts).toStrictEqual([]);
        expect(captureLiveDarknetSnapshot()).toStrictEqual(snapBefore2);
        expect(captureGridLayout()).toStrictEqual(gridBefore2);

        // 3. instanceMismatches (distinct DarknetServer object with same hostname in grid cell)
        resetSingletons();
        setupBasicTestingEnvironment();
        installTestMocks();
        setupPopulatedDarknet();
        setDarknetFlag("darknetDiagnostics", true);

        const realServer = getAllMovableDarknetServers()[0];
        const cloneInstance = new DarknetServer({
          hostname: realServer.hostname,
          ip: createUniqueRandomIp(),
          password: realServer.password,
          requiredCharismaSkill: realServer.requiredCharismaSkill,
          maxRam: realServer.maxRam,
          modelId: realServer.modelId,
          staticPasswordHint: realServer.staticPasswordHint,
          passwordHintData: realServer.passwordHintData,
          difficulty: realServer.difficulty,
          depth: realServer.depth,
          leftOffset: realServer.leftOffset,
          hasStasisLink: realServer.hasStasisLink,
          blockedRam: realServer.blockedRam,
          logTrafficInterval: realServer.logTrafficInterval,
          isStationary: realServer.isStationary,
        });
        DarknetState.Network[realServer.depth][realServer.leftOffset] = cloneInstance;

        const snapBefore3 = captureLiveDarknetSnapshot();
        const gridBefore3 = captureGridLayout();
        const report3 = getDarknetNetworkDiagnostics();
        expect(report3.ok).toStrictEqual(false);
        expect(report3.staleGridCells).toStrictEqual([]);
        expect(report3.instanceMismatches).toStrictEqual([
          { depth: realServer.depth, leftOffset: realServer.leftOffset, hostname: realServer.hostname },
        ]);
        expect(caughtExceptionAlerts).toStrictEqual([]);
        expect(captureLiveDarknetSnapshot()).toStrictEqual(snapBefore3);
        expect(captureGridLayout()).toStrictEqual(gridBefore3);

        // 4. tooFewServers (< 2 Darknet servers in AllServers)
        resetSingletons();
        setupBasicTestingEnvironment();
        installTestMocks();
        setupPopulatedDarknet();
        setDarknetFlag("darknetDiagnostics", true);
        clearDarknet();
        expect(getAllDarknetServers().length).toStrictEqual(1);

        const report4 = getDarknetNetworkDiagnostics();
        expect(report4).toStrictEqual({
          enabled: true,
          ok: false,
          serverCount: 1,
          gridOccupiedCount: 0,
          tooFewServers: true,
          gridMismatches: [],
          danglingNeighbors: [],
          unidirectionalEdges: [],
          disconnectedDepthZero: [],
          staleGridCells: [],
          instanceMismatches: [],
        });
        expect(caughtExceptionAlerts).toStrictEqual([]);
      });
    });
  });
});
