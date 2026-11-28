import fs from "node:fs";
import { Player } from "@player";
import { Aliases, GlobalAliases } from "../../src/Alias";
import { resetIndustryResearchTrees } from "../../src/Corporation/data/IndustryData";
import { staneksGift } from "../../src/CotMG/Helper";
import {
  addLabyrinth,
  clearDarknet,
  initDarkwebServer,
  populateDarknet,
} from "../../src/DarkNet/controllers/NetworkGenerator";
import { validateDarknetNetwork } from "../../src/DarkNet/controllers/NetworkMovement";
import { getDarkNetSave, loadDarkNet } from "../../src/DarkNet/effects/SaveLoad";
import { launchWebstorm } from "../../src/DarkNet/effects/webstorm";
import { DarknetState, prestigeDarknetState } from "../../src/DarkNet/models/DarknetState";
import { getAllDarknetServers, getAllMovableDarknetServers } from "../../src/DarkNet/utils/darknetNetworkUtils";
import { resetGangs } from "../../src/Gang/AllGangs";
import { resetGoPromises } from "../../src/Go/boardAnalysis/goAI";
import { recentScripts } from "../../src/Netscript/RecentScripts";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { NetscriptPorts } from "../../src/NetscriptPort";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { assertBitburnerSaveObjectType, getParsedSaveData, getSaveData, loadGame } from "../../src/SaveObject";
import { GetAllServers, GetServer, GetServerOrThrow } from "../../src/Server/AllServers";
import type { DarknetServer } from "../../src/Server/DarknetServer";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Settings } from "../../src/Settings/Settings";
import { deleteStockMarket } from "../../src/StockMarket/StockMarket";
import { Terminal } from "../../src/Terminal";
import * as db from "../../src/db";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import * as FileUtils from "../../src/utils/FileUtils";
import { encodeJsonSaveString } from "../../src/utils/SaveDataUtils";
import * as ExceptionAlert from "../../src/utils/helpers/exceptionAlert";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

const DO_NOT_FAKE_EXCEPT_DATE_AND_TIMEOUT = [
  "hrtime",
  "nextTick",
  "performance",
  "queueMicrotask",
  "requestAnimationFrame",
  "cancelAnimationFrame",
  "requestIdleCallback",
  "cancelIdleCallback",
  "setImmediate",
  "clearImmediate",
  "setInterval",
  "clearInterval",
] as const;

const V301_FIXTURE = "test/jest/save-files/v3.0.1.gz";
const V281_FIXTURE = "test/jest/save-files/v2.8.1.gz";

function getNetworkServers(): DarknetServer[] {
  const servers: DarknetServer[] = [];
  for (const row of DarknetState.Network) {
    for (const cell of row) {
      if (cell !== null) {
        servers.push(cell);
      }
    }
  }
  return servers;
}

describe("Darknet Bug #1 Regression Suite — loadDarkNet() In-Session Ghost-Server Leak, Crash & Sanitization", () => {
  let savedSettings: typeof Settings | null = null;
  let savedTerminalHistory: typeof Terminal.outputHistory = [];
  let caughtExceptionAlerts: string[] = [];

  beforeAll(() => {
    savedSettings = structuredClone(Settings);
    savedTerminalHistory = Terminal.outputHistory.slice();
    initGameEnvironment();
  });

  function resetSingletons(): void {
    prestigeWorkerScripts();
    cancelAllPendingSpawns();
    NetscriptPorts.clear();
    if (GetAllServers(true).length > 0) {
      try {
        clearDarknet();
      } catch {
        // Ignore when Player.currentServer is unavailable during teardown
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

  function poisonSessionADarknetState(pastTimeMs: number): {
    sessionAServers: Set<DarknetServer>;
    lockReleaseSpy: jest.Mock;
  } {
    Player.sourceFiles.set(15, 3);
    populateDarknet();

    const sessionAServers = new Set(getNetworkServers());
    expect(sessionAServers.size).toBeGreaterThan(0);

    const lockReleaseSpy = jest.fn(() => {
      DarknetState.mutationLock = null;
    });
    DarknetState.mutationLock = lockReleaseSpy;
    DarknetState.openServer = GetServerOrThrow(SpecialServers.Home);
    DarknetState.storedCycles = 999;
    DarknetState.hasUsedHeartbleed = true;
    DarknetState.cyclesSinceLastMutation = 77;
    DarknetState.labyrinth = ["#####", "#...#", "#####"];
    DarknetState.labEndpoint = [3, 1];
    DarknetState.labLocations = { 42: [1, 1] };
    DarknetState.lastPhishingCacheTime = new Date(pastTimeMs);
    DarknetState.lastCctRewardTime = new Date(pastTimeMs);
    DarknetState.lastStormTime = new Date(pastTimeMs);
    DarknetState.stockPromotions = { ECP: 5 };
    DarknetState.migrationInductionServers.set("ghost-dnet-server", 12);
    DarknetState.serverState.set("ghost-dnet-server", {
      serverLogs: [{ pid: 1, message: "ghost" }],
      authenticatedPIDs: [1],
    });
    DarknetState.offlineServers.add("ghost-dnet-server");
    DarknetState.zoomIndex = 3;
    DarknetState.netViewLeftScroll = 120;
    DarknetState.netViewTopScroll = 240;

    return { sessionAServers, lockReleaseSpy };
  }

  beforeEach(() => {
    caughtExceptionAlerts = [];
    jest.useFakeTimers({ doNotFake: [...DO_NOT_FAKE_EXCEPT_DATE_AND_TIMEOUT] });
    jest.setSystemTime(1_720_000_000_000);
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

  test("(a) loading v3.0.1.gz in-session after populating Darknet replaces DarknetState.Network with Save B AllServers instances and clears transient state", async () => {
    const pastTimeMs = 1_700_000_000_000;
    const loadTimeMs = 1_720_000_000_000;
    const { sessionAServers, lockReleaseSpy } = poisonSessionADarknetState(pastTimeMs);

    jest.setSystemTime(loadTimeMs);
    const loaded = await loadGame(new Uint8Array(fs.readFileSync(V301_FIXTURE)));
    expect(loaded).toBe(true);

    const loadedNetworkServers = getNetworkServers();
    expect(loadedNetworkServers.length).toBeGreaterThan(0);

    // Every DarknetState.Network entry MUST be Save B's live AllServers instance, never a Session A ghost
    for (const server of loadedNetworkServers) {
      expect(sessionAServers.has(server)).toBe(false);
      expect(GetServer(server.hostname)).toBe(server);
    }

    // Every movable Darknet server in Save B's AllServers MUST be mapped into DarknetState.Network
    const movableServers = getAllMovableDarknetServers();
    expect(movableServers.length).toBeGreaterThan(0);
    for (const server of movableServers) {
      expect(DarknetState.Network[server.depth]?.[server.leftOffset]).toBe(server);
    }

    // Network integrity check must report zero alerts
    validateDarknetNetwork();
    expect(caughtExceptionAlerts).toStrictEqual([]);

    // Saved Darknet fields from v3.0.1.gz restored, transient Session A fields reset
    expect(DarknetState.storedCycles).toBe(841);
    expect(DarknetState.hasUsedHeartbleed).toBe(false);
    expect(lockReleaseSpy).toHaveBeenCalledTimes(1);
    expect(DarknetState.mutationLock).toBeNull();
    expect(DarknetState.openServer).toBeNull();
    expect(DarknetState.cyclesSinceLastMutation).toBe(0);
    expect(DarknetState.labyrinth).toBeNull();
    expect(DarknetState.labEndpoint).toBeNull();
    expect(DarknetState.labLocations).toStrictEqual({});
    expect(DarknetState.lastPhishingCacheTime.getTime()).toBe(loadTimeMs);
    expect(DarknetState.lastCctRewardTime.getTime()).toBe(loadTimeMs);
    expect(DarknetState.lastStormTime.getTime()).toBe(loadTimeMs);
    expect(DarknetState.stockPromotions).toStrictEqual({});
    expect(DarknetState.migrationInductionServers.size).toBe(0);
    expect(DarknetState.serverState.size).toBe(0);
    expect(DarknetState.offlineServers.size).toBe(0);
    expect(DarknetState.zoomIndex).toBe(7);
    expect(DarknetState.netViewLeftScroll).toBe(0);
    expect(DarknetState.netViewTopScroll).toBe(0);
  });

  test("(b) loading an SF15 save with 0 movable Darknet servers in-session after Session A populated Darknet does not crash loadGame()", async () => {
    // Capture Save B: hasDarknetAccess() via SF15, but 0 movable Darknet servers in AllServers
    Player.sourceFiles.set(15, 3);
    expect(getAllMovableDarknetServers().length).toBe(0);
    const saveBWithNoMovableDarknet = await getSaveData();

    // Now populate Session A's Darknet so DarknetState.Network holds Session A servers and neighbors
    const { sessionAServers, lockReleaseSpy } = poisonSessionADarknetState(1_700_000_000_000);
    expect(getAllMovableDarknetServers().length).toBeGreaterThan(0);

    // Loading Save B must NOT throw GetServerOrThrow when populateDarknet() -> clearDarknet() runs
    await expect(loadGame(saveBWithNoMovableDarknet)).resolves.toBe(true);

    expect(lockReleaseSpy).toHaveBeenCalledTimes(1);
    expect(DarknetState.mutationLock).toBeNull();

    const newNetworkServers = getNetworkServers();
    expect(newNetworkServers.length).toBeGreaterThan(0);
    for (const server of newNetworkServers) {
      expect(sessionAServers.has(server)).toBe(false);
      expect(GetServer(server.hostname)).toBe(server);
    }

    validateDarknetNetwork();
    expect(caughtExceptionAlerts).toStrictEqual([]);
  });

  test("(b2) loading an SF15 save with stationary Darknet servers (darkweb + labyrinth) and 0 movable servers in-session after Session A populated Darknet does not crash", async () => {
    // Capture Save B: hasDarknetAccess() via SF15, darkweb + labyrinth present, 0 movable Darknet servers
    Player.sourceFiles.set(15, 3);
    initDarkwebServer();
    clearDarknet();
    addLabyrinth();
    expect(getAllMovableDarknetServers().length).toBe(0);
    expect(getAllDarknetServers().length).toBe(2);
    const saveBStationaryOnly = await getSaveData();

    // Populate Session A's Darknet so DarknetState.Network holds Session A servers
    const { sessionAServers, lockReleaseSpy } = poisonSessionADarknetState(1_700_000_000_000);
    expect(getAllMovableDarknetServers().length).toBeGreaterThan(0);

    await expect(loadGame(saveBStationaryOnly)).resolves.toBe(true);

    expect(lockReleaseSpy).toHaveBeenCalledTimes(1);
    expect(DarknetState.mutationLock).toBeNull();

    const newNetworkServers = getNetworkServers();
    expect(newNetworkServers.length).toBeGreaterThan(0);
    for (const server of newNetworkServers) {
      expect(sessionAServers.has(server)).toBe(false);
      expect(GetServer(server.hostname)).toBe(server);
    }

    validateDarknetNetwork();
    expect(caughtExceptionAlerts).toStrictEqual([]);
  });

  test("(c1) loading a save with empty DarknetSave resets storedCycles, hasUsedHeartbleed, stockPromotions, Network, and all transient fields", async () => {
    // Build Save B without Darknet access and with DarknetSave explicitly set to ""
    Player.sourceFiles.delete(15);
    const rawSaveB = await getSaveData();
    const parsedSaveB = await getParsedSaveData(rawSaveB);
    assertBitburnerSaveObjectType(parsedSaveB.data);
    parsedSaveB.data.DarknetSave = "";
    const saveBWithEmptyDarknet = await encodeJsonSaveString(JSON.stringify(parsedSaveB));

    // Poison Session A Darknet state
    const pastTimeMs = 1_700_000_000_000;
    const loadTimeMs = 1_720_000_000_000;
    const { lockReleaseSpy } = poisonSessionADarknetState(pastTimeMs);

    jest.setSystemTime(loadTimeMs);
    const loaded = await loadGame(saveBWithEmptyDarknet);
    expect(loaded).toBe(true);

    expect(DarknetState.storedCycles).toBe(0);
    expect(DarknetState.hasUsedHeartbleed).toBe(false);
    expect(DarknetState.stockPromotions).toStrictEqual({});
    expect(getNetworkServers()).toStrictEqual([]);
    expect(lockReleaseSpy).toHaveBeenCalledTimes(1);
    expect(DarknetState.mutationLock).toBeNull();
    expect(DarknetState.openServer).toBeNull();
    expect(DarknetState.cyclesSinceLastMutation).toBe(0);
    expect(DarknetState.labyrinth).toBeNull();
    expect(DarknetState.labEndpoint).toBeNull();
    expect(DarknetState.labLocations).toStrictEqual({});
    expect(DarknetState.lastPhishingCacheTime.getTime()).toBe(loadTimeMs);
    expect(DarknetState.lastCctRewardTime.getTime()).toBe(loadTimeMs);
    expect(DarknetState.lastStormTime.getTime()).toBe(loadTimeMs);
    expect(DarknetState.migrationInductionServers.size).toBe(0);
    expect(DarknetState.serverState.size).toBe(0);
    expect(DarknetState.offlineServers.size).toBe(0);
    expect(DarknetState.zoomIndex).toBe(7);
    expect(DarknetState.netViewLeftScroll).toBe(0);
    expect(DarknetState.netViewTopScroll).toBe(0);
  });

  test("(c2) loading legacy v2.8.1.gz (no DarknetSave) after Session A clears storedCycles, hasUsedHeartbleed, stockPromotions, and ghost Network", async () => {
    const pastTimeMs = 1_700_000_000_000;
    const loadTimeMs = 1_720_000_000_000;
    const { lockReleaseSpy } = poisonSessionADarknetState(pastTimeMs);

    jest.setSystemTime(loadTimeMs);
    const loaded = await loadGame(new Uint8Array(fs.readFileSync(V281_FIXTURE)));
    expect(loaded).toBe(true);

    expect(DarknetState.storedCycles).toBe(0);
    expect(DarknetState.hasUsedHeartbleed).toBe(false);
    expect(DarknetState.stockPromotions).toStrictEqual({});
    expect(getNetworkServers()).toStrictEqual([]);
    expect(lockReleaseSpy).toHaveBeenCalledTimes(1);
    expect(DarknetState.mutationLock).toBeNull();
    expect(DarknetState.openServer).toBeNull();
    expect(DarknetState.cyclesSinceLastMutation).toBe(0);
    expect(DarknetState.labyrinth).toBeNull();
    expect(DarknetState.labEndpoint).toBeNull();
    expect(DarknetState.labLocations).toStrictEqual({});
    expect(DarknetState.lastPhishingCacheTime.getTime()).toBe(loadTimeMs);
    expect(DarknetState.lastCctRewardTime.getTime()).toBe(loadTimeMs);
    expect(DarknetState.lastStormTime.getTime()).toBe(loadTimeMs);
    expect(DarknetState.migrationInductionServers.size).toBe(0);
    expect(DarknetState.serverState.size).toBe(0);
    expect(DarknetState.offlineServers.size).toBe(0);
    expect(DarknetState.zoomIndex).toBe(7);
    expect(DarknetState.netViewLeftScroll).toBe(0);
    expect(DarknetState.netViewTopScroll).toBe(0);
  });

  test("(c3) loadDarkNet() resets stale DarknetState even when given null, undefined, empty, non-string, or malformed save strings", () => {
    const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      const pastTimeMs = 1_700_000_000_000;
      const loadTimeMs = 1_720_000_000_000;
      const invalidInputs: unknown[] = [
        null,
        undefined,
        "",
        12345,
        "null",
        "[]",
        "{not-valid-json",
        JSON.stringify({ storedCycles: null, hasUsedHeartbleed: true }),
      ];
      for (const badInput of invalidInputs) {
        const { lockReleaseSpy } = poisonSessionADarknetState(pastTimeMs);
        jest.setSystemTime(loadTimeMs);
        loadDarkNet(badInput);
        expect(Object.is(DarknetState.storedCycles, 0)).toBe(true);
        expect(DarknetState.hasUsedHeartbleed).toBe(false);
        expect(DarknetState.stockPromotions).toStrictEqual({});
        expect(getNetworkServers()).toStrictEqual([]);
        expect(lockReleaseSpy).toHaveBeenCalledTimes(1);
        expect(DarknetState.mutationLock).toBeNull();
        expect(DarknetState.openServer).toBeNull();
        expect(DarknetState.cyclesSinceLastMutation).toBe(0);
        expect(DarknetState.labyrinth).toBeNull();
        expect(DarknetState.labEndpoint).toBeNull();
        expect(DarknetState.labLocations).toStrictEqual({});
        expect(DarknetState.lastCctRewardTime.getTime()).toBe(loadTimeMs);
        expect(DarknetState.migrationInductionServers.size).toBe(0);
        expect(DarknetState.serverState.size).toBe(0);
        expect(DarknetState.offlineServers.size).toBe(0);
        expect(DarknetState.zoomIndex).toBe(7);
        expect(DarknetState.netViewLeftScroll).toBe(0);
        expect(DarknetState.netViewTopScroll).toBe(0);
      }

      // Negative and -0 storedCycles in valid JSON payload clamp to +0 while restoring hasUsedHeartbleed
      poisonSessionADarknetState(pastTimeMs);
      loadDarkNet(JSON.stringify({ storedCycles: -50, hasUsedHeartbleed: true }));
      expect(Object.is(DarknetState.storedCycles, 0)).toBe(true);
      expect(DarknetState.hasUsedHeartbleed).toBe(true);

      poisonSessionADarknetState(pastTimeMs);
      loadDarkNet('{"storedCycles":-0,"hasUsedHeartbleed":false}');
      expect(Object.is(DarknetState.storedCycles, 0)).toBe(true);
      expect(DarknetState.hasUsedHeartbleed).toBe(false);
    } finally {
      errSpy.mockRestore();
    }
  });

  test("(d) getDarkNetSave() sanitizes NaN, negative, -0, and infinite storedCycles to 0 while preserving valid values", () => {
    const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      const badValues = [Number.NaN, -50, -0.5, -0, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];
      for (const value of badValues) {
        DarknetState.storedCycles = value;
        DarknetState.hasUsedHeartbleed = true;
        const saved = getDarkNetSave();
        expect(Object.is(saved.storedCycles, 0)).toBe(true);
        expect(saved.hasUsedHeartbleed).toBe(true);

        const serialized = JSON.stringify(saved);
        expect(serialized).toBe('{"storedCycles":0,"hasUsedHeartbleed":true}');

        loadDarkNet(serialized);
        expect(Object.is(DarknetState.storedCycles, 0)).toBe(true);
        expect(DarknetState.hasUsedHeartbleed).toBe(true);
      }
      expect(errSpy).not.toHaveBeenCalled();

      DarknetState.storedCycles = 0;
      expect(Object.is(getDarkNetSave().storedCycles, 0)).toBe(true);

      DarknetState.storedCycles = 123.9;
      expect(getDarkNetSave().storedCycles).toBe(123);

      DarknetState.storedCycles = 841;
      expect(getDarkNetSave().storedCycles).toBe(841);
    } finally {
      errSpy.mockRestore();
    }
  });

  test("(e) in-session loadGame(v3.0.1.gz) cancels a live in-flight launchWebstorm() without mutating Save B's network or firing exceptionAlert", async () => {
    Player.sourceFiles.set(15, 3);
    populateDarknet();
    const sessionAServers = new Set(getNetworkServers());
    expect(sessionAServers.size).toBeGreaterThan(0);

    // Start a real async webstorm and advance past its first 5s wave so it is actively mid-storm
    const webstormPromise = launchWebstorm(true);
    await jest.advanceTimersByTimeAsync(6000);
    expect(DarknetState.mutationLock).not.toBeNull();

    // Load Save B while the webstorm is still in flight
    const loaded = await loadGame(new Uint8Array(fs.readFileSync(V301_FIXTURE)));
    expect(loaded).toBe(true);
    expect(DarknetState.mutationLock).toBeNull();

    const snapshotServerLayout = () =>
      getNetworkServers()
        .map((s) => `${s.hostname}@${s.depth}:${s.leftOffset}`)
        .sort();
    const layoutAfterLoad = snapshotServerLayout();
    expect(layoutAfterLoad.length).toBeGreaterThan(0);

    // Drain all remaining webstorm timers and ensure the cancelled webstorm exits cleanly
    await jest.runAllTimersAsync();
    await webstormPromise;

    expect(DarknetState.mutationLock).toBeNull();
    expect(snapshotServerLayout()).toStrictEqual(layoutAfterLoad);
    for (const server of getNetworkServers()) {
      expect(sessionAServers.has(server)).toBe(false);
      expect(GetServer(server.hostname)).toBe(server);
    }
    validateDarknetNetwork();
    expect(caughtExceptionAlerts).toStrictEqual([]);
  });

  test("(f) prestigeDarknetState(false) preserves hasUsedHeartbleed while resetting all 5 newly added transient fields, and prestigeDarknetState(true) resets hasUsedHeartbleed", () => {
    const pastTimeMs = 1_700_000_000_000;
    const augResetTimeMs = 1_715_000_000_000;
    const bnResetTimeMs = 1_720_000_000_000;

    const { lockReleaseSpy } = poisonSessionADarknetState(pastTimeMs);
    jest.setSystemTime(augResetTimeMs);
    prestigeDarknetState(false);

    expect(DarknetState.hasUsedHeartbleed).toBe(true);
    expect(lockReleaseSpy).toHaveBeenCalledTimes(1);
    expect(DarknetState.mutationLock).toBeNull();
    expect(DarknetState.openServer).toBeNull();
    expect(DarknetState.storedCycles).toBe(0);
    expect(DarknetState.cyclesSinceLastMutation).toBe(0);
    expect(getNetworkServers()).toStrictEqual([]);
    expect(DarknetState.labyrinth).toBeNull();
    expect(DarknetState.labEndpoint).toBeNull();
    expect(DarknetState.labLocations).toStrictEqual({});
    expect(DarknetState.lastPhishingCacheTime.getTime()).toBe(augResetTimeMs);
    expect(DarknetState.lastCctRewardTime.getTime()).toBe(augResetTimeMs);
    expect(DarknetState.lastStormTime.getTime()).toBe(augResetTimeMs);
    expect(DarknetState.stockPromotions).toStrictEqual({});
    expect(DarknetState.migrationInductionServers.size).toBe(0);
    expect(DarknetState.serverState.size).toBe(0);
    expect(DarknetState.offlineServers.size).toBe(0);
    expect(DarknetState.zoomIndex).toBe(7);
    expect(DarknetState.netViewLeftScroll).toBe(0);
    expect(DarknetState.netViewTopScroll).toBe(0);

    // BitNode prestige / save load resets hasUsedHeartbleed as well
    jest.setSystemTime(bnResetTimeMs);
    prestigeDarknetState(true);
    expect(DarknetState.hasUsedHeartbleed).toBe(false);
    expect(DarknetState.lastCctRewardTime.getTime()).toBe(bnResetTimeMs);
  });
});
