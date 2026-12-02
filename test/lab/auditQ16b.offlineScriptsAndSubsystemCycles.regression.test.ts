import { LocationName, UniversityClassType } from "@enums";
import { Player } from "@player";
import { BitNodeMultipliers, replaceCurrentNodeMults } from "../../src/BitNode/BitNodeMultipliers";
import { Bladeburner } from "../../src/Bladeburner/Bladeburner";
import { CONSTANTS } from "../../src/Constants";
import { Corporation } from "../../src/Corporation/Corporation";
import * as corpConstants from "../../src/Corporation/data/Constants";
import { HacknetServer } from "../../src/Hacknet/HacknetServer";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { loadAllRunningScripts, prestigeWorkerScripts } from "../../src/NetscriptWorker";
import type { ScriptFilePath } from "../../src/Paths/ScriptFilePath";
import { Sleeve } from "../../src/PersonObjects/Sleeve/Sleeve";
import { SleeveClassWork } from "../../src/PersonObjects/Sleeve/Work/SleeveClassWork";
import { RunningScript } from "../../src/Script/RunningScript";
import { scriptCalculateOfflineProduction } from "../../src/Script/ScriptHelpers";
import { AddToAllServers, GetServerOrThrow } from "../../src/Server/AllServers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { DarknetServer } from "../../src/Server/DarknetServer";
import { Server } from "../../src/Server/Server";
import { getWeakenEffect } from "../../src/Server/ServerHelpers";
import { Settings } from "../../src/Settings/Settings";
import { Terminal } from "../../src/Terminal";
import type { PositiveInteger } from "../../src/types";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { UIEventEmitter, UIEventType } from "../../src/ui/UIEventEmitter";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

const IDLE_SCRIPT = `export async function main() { await new Promise(() => {}); }`;

describe("Wave Q16-B: Offline Script Production, Autoexec Attribution, and Subsystem Bonus-Cycle Hardening (Q16-4..6)", () => {
  let savedSettings: typeof Settings | null = null;
  let savedHref = "";

  beforeAll(() => {
    savedSettings = structuredClone(Settings);
    savedHref = window.location.href;
    initGameEnvironment();
  });

  beforeEach(() => {
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    Settings.SuppressLoadPopups = true;
    Settings.AutoexecScript = "";
    replaceCurrentNodeMults(new BitNodeMultipliers());
    setupBasicTestingEnvironment();
    prestigeWorkerScripts();
    workerScripts.clear();
    cancelAllPendingSpawns();
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});

    const home = GetServerOrThrow(SpecialServers.Home);
    home.maxRam = 1024;
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    if (window.location.href !== savedHref) {
      window.history.replaceState(null, "", savedHref);
    }
    prestigeWorkerScripts();
    workerScripts.clear();
    cancelAllPendingSpawns();
    replaceCurrentNodeMults(new BitNodeMultipliers());
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    jest.restoreAllMocks();
  });

  test("Q16-4a: scriptCalculateOfflineProduction uses ms parity with Engine.load (fixing 1,000x income undercount) and saturates accumulators", () => {
    const now = 1_750_000_000_000;
    jest.useFakeTimers({ now });

    const home = GetServerOrThrow(SpecialServers.Home);
    const scriptPath = "income.js" as ScriptFilePath;
    home.writeToScriptFile(scriptPath, IDLE_SCRIPT);
    const script = home.scripts.get(scriptPath);
    if (!script) throw new Error("Expected income.js on home");

    // 1h online ($3.6M earned), 1h offline -> must match Engine.load 1:1 ($3.6M * OfflineHackingIncome, NOT 1/1000th)
    const oneHourMs = 3_600_000;
    const rs = new RunningScript(script, 2, []);
    const initialOfflineTime = rs.offlineRunningTime;
    rs.threads = 1 as PositiveInteger;
    rs.onlineRunningTime = 3600;
    rs.onlineMoneyMade = 3_600_000;
    Player.scriptProdSinceLastAug = 0;

    scriptCalculateOfflineProduction(rs, now - oneHourMs, oneHourMs);

    const expectedEngineParityIncome = (3_600_000 / oneHourMs) * oneHourMs * CONSTANTS.OfflineHackingIncome;
    expect(rs.offlineMoneyMade).toBeCloseTo(expectedEngineParityIncome, 6);
    expect(Player.scriptProdSinceLastAug).toBeCloseTo(expectedEngineParityIncome, 6);
    expect(rs.offlineRunningTime).toBeCloseTo(initialOfflineTime + 3600, 6);

    // Overflowing & corrupted accumulators heal/saturate cleanly at Number.MAX_VALUE (never Infinity or NaN)
    const rsOverflow = new RunningScript(script, 2, []);
    rsOverflow.threads = 1 as PositiveInteger;
    rsOverflow.onlineRunningTime = 3600;
    rsOverflow.onlineMoneyMade = 1e307;
    rsOverflow.onlineExpGained = 1e307;
    rsOverflow.offlineMoneyMade = Number.MAX_VALUE;
    rsOverflow.offlineExpGained = Number.MAX_VALUE;
    rsOverflow.offlineRunningTime = Number.MAX_VALUE;
    Player.scriptProdSinceLastAug = Number.MAX_VALUE;

    scriptCalculateOfflineProduction(rsOverflow, now - oneHourMs, oneHourMs);

    expect(Number.isFinite(Player.scriptProdSinceLastAug)).toBe(true);
    expect(Player.scriptProdSinceLastAug).toBe(Number.MAX_VALUE);
    expect(Number.isFinite(rsOverflow.offlineMoneyMade)).toBe(true);
    expect(rsOverflow.offlineMoneyMade).toBe(Number.MAX_VALUE);
    expect(Number.isFinite(rsOverflow.offlineExpGained)).toBe(true);
    expect(rsOverflow.offlineExpGained).toBe(Number.MAX_VALUE);
    expect(Number.isFinite(rsOverflow.offlineRunningTime)).toBe(true);
    expect(rsOverflow.offlineRunningTime).toBe(Number.MAX_VALUE);

    const rsCorrupt = new RunningScript(script, 2, []);
    rsCorrupt.threads = 1 as PositiveInteger;
    rsCorrupt.onlineRunningTime = 3600;
    rsCorrupt.onlineMoneyMade = 3_600_000;
    rsCorrupt.offlineMoneyMade = Number.NaN;
    rsCorrupt.offlineExpGained = Number.NaN;
    rsCorrupt.offlineRunningTime = Number.NaN;
    Player.scriptProdSinceLastAug = Number.NaN;

    scriptCalculateOfflineProduction(rsCorrupt, now - oneHourMs, oneHourMs);

    expect(rsCorrupt.offlineMoneyMade).toBeCloseTo(expectedEngineParityIncome, 6);
    expect(Player.scriptProdSinceLastAug).toBeCloseTo(expectedEngineParityIncome, 6);
    expect(rsCorrupt.offlineRunningTime).toBeCloseTo(3600, 6);
    expect(rsCorrupt.offlineExpGained).toBe(0);
  });

  test("Q16-4b: scriptCalculateOfflineProduction applies getWeakenEffect(timesWeakened, cores) without threads^2 double-multiplication", () => {
    const now = 1_750_000_000_000;
    jest.useFakeTimers({ now });

    const home = GetServerOrThrow(SpecialServers.Home);
    home.cpuCores = 1;
    const scriptPath = "weaken-100t.js" as ScriptFilePath;
    home.writeToScriptFile(scriptPath, IDLE_SCRIPT);
    const script = home.scripts.get(scriptPath);
    if (!script) throw new Error("Expected weaken-100t.js on home");

    const n00dles = GetServerOrThrow("n00dles");
    if (!(n00dles instanceof Server)) throw new Error("Expected n00dles Server");
    n00dles.minDifficulty = 1;
    n00dles.hackDifficulty = 90;

    // 100-thread script ran weaken twice over 1h online (recordWeaken stores thread-executions: 2 * 100 = 200)
    const rs = new RunningScript(script, 2, []);
    rs.threads = 100 as PositiveInteger;
    rs.onlineRunningTime = 3600;
    rs.recordWeaken("n00dles", 100);
    rs.recordWeaken("n00dles", 100);

    // After 1h offline: timesWeakened = round(0.5 * 200 / 3600 * 3600) = 100 thread-executions
    // Expected security drop = getWeakenEffect(100, 1) = 5 (90 -> 85, NOT 90 - 500 clamped to 1!)
    scriptCalculateOfflineProduction(rs, now - 3_600_000, 3_600_000);

    const expectedWeaken = getWeakenEffect(100, 1);
    expect(expectedWeaken).toBeCloseTo(5, 10);
    expect(n00dles.hackDifficulty).toBeCloseTo(90 - expectedWeaken, 10);
  });

  test("Q16-4c: scriptCalculateOfflineProduction skips non-normal servers in dataMap and missing host server without throwing", () => {
    const now = 1_750_000_000_000;
    jest.useFakeTimers({ now });

    const home = GetServerOrThrow(SpecialServers.Home);
    const scriptPath = "mixed-targets.js" as ScriptFilePath;
    home.writeToScriptFile(scriptPath, IDLE_SCRIPT);
    const script = home.scripts.get(scriptPath);
    if (!script) throw new Error("Expected mixed-targets.js on home");

    // Ensure non-normal servers (DarknetServer + HacknetServer) exist in AllServers
    const darknetSrv = new DarknetServer();
    darknetSrv.hostname = "dnet-non-normal";
    AddToAllServers(darknetSrv);
    const hacknetSrv = new HacknetServer({ hostname: "hacknet-server-0", adminRights: true });
    AddToAllServers(hacknetSrv);

    const n00dles = GetServerOrThrow("n00dles");
    if (!(n00dles instanceof Server)) throw new Error("Expected n00dles Server");
    n00dles.moneyMax = 1_000_000;
    n00dles.moneyAvailable = 100_000;
    n00dles.minDifficulty = 1;
    n00dles.hackDifficulty = 50;

    // Put non-normal servers BEFORE valid n00dles in dataMap -> must NOT throw and MUST still grow & weaken n00dles
    const rs = new RunningScript(script, 2, []);
    rs.threads = 10 as PositiveInteger;
    rs.onlineRunningTime = 3600;
    rs.recordGrow("dnet-non-normal", 50);
    rs.recordWeaken("dnet-non-normal", 50);
    rs.recordGrow("hacknet-server-0", 50);
    rs.recordWeaken("hacknet-server-0", 50);
    rs.recordGrow("n00dles", 40);
    rs.recordWeaken("n00dles", 40);

    expect(() => scriptCalculateOfflineProduction(rs, now - 3_600_000, 3_600_000)).not.toThrow();
    expect(n00dles.moneyAvailable).toBeGreaterThan(100_000);
    expect(n00dles.hackDifficulty).toBeLessThan(50);

    // Missing host server (e.g. deleted cloud server) must return cleanly without throwing while updating stats
    const rsMissingHost = new RunningScript(script, 2, []);
    const initialMissingHostOfflineTime = rsMissingHost.offlineRunningTime;
    rsMissingHost.server = "deleted-cloud-host";
    rsMissingHost.onlineRunningTime = 3600;
    rsMissingHost.onlineMoneyMade = 3_600_000;
    rsMissingHost.recordGrow("n00dles", 40);
    rsMissingHost.recordWeaken("n00dles", 40);

    expect(() => scriptCalculateOfflineProduction(rsMissingHost, now - 3_600_000, 3_600_000)).not.toThrow();
    expect(rsMissingHost.offlineRunningTime).toBeCloseTo(initialMissingHostOfflineTime + 3600, 6);
    expect(rsMissingHost.offlineMoneyMade).toBeGreaterThan(0);
  });

  test("Q16-5: loadAllRunningScripts launches autoexec even when home.savedScripts is undefined, gives autoexec 0 offline time, and respects ?noscript", () => {
    const now = 1_750_000_000_000;
    jest.useFakeTimers({ now });

    const home = GetServerOrThrow(SpecialServers.Home);
    const autoexecPath = "startup.js" as ScriptFilePath;
    const savedPath = "worker.js" as ScriptFilePath;
    home.writeToScriptFile(autoexecPath, IDLE_SCRIPT);
    home.writeToScriptFile(savedPath, IDLE_SCRIPT);
    const savedScript = home.scripts.get(savedPath);
    if (!savedScript) throw new Error("Expected worker.js on home");

    // 1. home.savedScripts === undefined (e.g. legacy save without runningScripts): autoexec MUST still launch with 0 offline time
    Settings.AutoexecScript = "startup.js";
    Player.lastUpdate = now - 3_600_000;
    Player.playtimeSinceLastAug = 3_600_000;
    home.savedScripts = undefined;

    loadAllRunningScripts();
    UIEventEmitter.emit(UIEventType.MainUILoaded);

    expect(home.isRunning(autoexecPath)).toBe(true);
    const autoexecWorkers1 = Array.from(workerScripts.values()).filter((ws) => ws.name === autoexecPath);
    expect(autoexecWorkers1).toHaveLength(1);
    // Fresh RunningScript starts at default 0.01s and must NOT receive the 3600s offline duration
    expect(autoexecWorkers1[0].scriptRef.offlineRunningTime).toBe(0.01);

    // 2. Both autoexec AND saved script on home: autoexec gets no offline time, saved script gets +3600s offline time
    prestigeWorkerScripts();
    const savedRs = new RunningScript(savedScript, 2, []);
    const initialSavedOfflineTime = savedRs.offlineRunningTime;
    savedRs.onlineRunningTime = 3600;
    home.savedScripts = [savedRs];
    Player.lastUpdate = now - 3_600_000;
    Player.playtimeSinceLastAug = 3_600_000;

    loadAllRunningScripts();
    UIEventEmitter.emit(UIEventType.MainUILoaded);

    const autoexecWorkers2 = Array.from(workerScripts.values()).filter((ws) => ws.name === autoexecPath);
    const restoredWorkers = Array.from(workerScripts.values()).filter((ws) => ws.name === savedPath);
    expect(autoexecWorkers2).toHaveLength(1);
    expect(autoexecWorkers2[0].scriptRef.offlineRunningTime).toBe(0.01);
    expect(restoredWorkers).toHaveLength(1);
    expect(restoredWorkers[0].scriptRef.offlineRunningTime).toBeCloseTo(initialSavedOfflineTime + 3600, 6);

    // 3. ?noscript query param still skips BOTH autoexec and saved scripts
    prestigeWorkerScripts();
    const warnSpy = jest.spyOn(Terminal, "warn").mockImplementation(() => {});
    const infoSpy = jest.spyOn(console, "info").mockImplementation(() => {});
    const savedRsNoScript = new RunningScript(savedScript, 2, []);
    home.savedScripts = [savedRsNoScript];
    window.history.replaceState(null, "", "/?noscript");
    try {
      loadAllRunningScripts();
      UIEventEmitter.emit(UIEventType.MainUILoaded);
      expect(workerScripts.size).toBe(0);
      expect(home.isRunning(autoexecPath)).toBe(false);
      expect(home.isRunning(savedPath)).toBe(false);
      expect(warnSpy).toHaveBeenCalled();
      expect(infoSpy).toHaveBeenCalled();
    } finally {
      window.history.replaceState(null, "", savedHref);
    }
  });

  test("Q16-6: Sleeve.process, Corporation.storeCycles/process, and Bladeburner.storeCycles guard non-finite/negative/zero cycles and cap at MAX_SAFE_INTEGER", () => {
    // 1. Sleeve.process
    const sleeve = new Sleeve();
    sleeve.shock = 50;
    sleeve.startWork(
      new SleeveClassWork({
        classType: UniversityClassType.computerScience,
        location: LocationName.Sector12RothmanUniversity,
      }),
    );

    // Non-finite, negative, and zero cycles must NOT poison shock, drain storedCycles, or trigger unexpected bursts
    for (const badCycles of [0, -50, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      sleeve.storedCycles = 20;
      sleeve.shock = 50;
      sleeve.process(badCycles);
      expect(sleeve.storedCycles).toBe(20);
      expect(sleeve.shock).toBe(50);
    }

    // Corrupted storedCycles heals to 0
    for (const corruptStored of [Number.NaN, -10, Number.POSITIVE_INFINITY]) {
      sleeve.storedCycles = corruptStored;
      sleeve.process(0);
      expect(sleeve.storedCycles).toBe(0);
    }

    // Overflow caps at MAX_SAFE_INTEGER before subtracting cyclesUsed (15)
    sleeve.storedCycles = Number.MAX_SAFE_INTEGER - 2;
    sleeve.process(100);
    expect(sleeve.storedCycles).toBe(Number.MAX_SAFE_INTEGER - 15);

    // Normal positive processing: 5 ticks of process(1) executes once on tick 5
    sleeve.storedCycles = 0;
    sleeve.shock = 50;
    for (let i = 0; i < 4; i++) {
      sleeve.process(1);
    }
    expect(sleeve.storedCycles).toBe(4);
    expect(sleeve.shock).toBe(50);
    sleeve.process(1);
    expect(sleeve.storedCycles).toBe(0);
    expect(sleeve.shock).toBeLessThan(50);

    // 2. Corporation.storeCycles & process
    const corp = new Corporation({ name: "Q16Corp", seedFunded: true });
    corp.storedCycles = 25;
    for (const badCycles of [0, -50, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      corp.storeCycles(badCycles);
      expect(corp.storedCycles).toBe(25);
    }

    // Corrupted storedCycles heals to 0 in both storeCycles and process
    for (const corruptStored of [Number.NaN, -10, Number.POSITIVE_INFINITY]) {
      corp.storedCycles = corruptStored;
      corp.storeCycles(0);
      expect(corp.storedCycles).toBe(0);

      corp.storedCycles = corruptStored;
      corp.process();
      expect(corp.storedCycles).toBe(0);
    }

    // Overflow caps at MAX_SAFE_INTEGER
    corp.storedCycles = Number.MAX_SAFE_INTEGER - 5;
    corp.storeCycles(100);
    expect(corp.storedCycles).toBe(Number.MAX_SAFE_INTEGER);

    // Normal positive storeCycles + process consumes gameCyclesPerCorpStateCycle cleanly
    corp.storedCycles = 0;
    corp.storeCycles(corpConstants.gameCyclesPerCorpStateCycle + 7);
    expect(corp.storedCycles).toBe(corpConstants.gameCyclesPerCorpStateCycle + 7);
    corp.process();
    expect(corp.storedCycles).toBe(7);

    // 3. Bladeburner.storeCycles
    const bb = new Bladeburner();
    bb.storedCycles = 30;
    for (const badCycles of [0, -50, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(() => bb.storeCycles(badCycles)).not.toThrow();
      expect(bb.storedCycles).toBe(30);
    }

    for (const corruptStored of [Number.NaN, -10, Number.POSITIVE_INFINITY]) {
      bb.storedCycles = corruptStored;
      expect(() => bb.storeCycles(0)).not.toThrow();
      expect(bb.storedCycles).toBe(0);
    }

    bb.storedCycles = Number.MAX_SAFE_INTEGER - 5;
    bb.storeCycles(100);
    expect(bb.storedCycles).toBe(Number.MAX_SAFE_INTEGER);

    // Normal positive storeCycles
    bb.storedCycles = 10;
    bb.storeCycles(25);
    expect(bb.storedCycles).toBe(35);
  });
});
