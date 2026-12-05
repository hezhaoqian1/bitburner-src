import { CompletedProgramName } from "@enums";
import { Player } from "@player";
import { BitNodeMultipliers, replaceCurrentNodeMults } from "../../src/BitNode/BitNodeMultipliers";
import { CONSTANTS } from "../../src/Constants";
import { staneksGift } from "../../src/CotMG/Helper";
import { clearDarknet, hasDarknetAccess, initDarkwebServer } from "../../src/DarkNet/api/DarknetEngineApi";
import { DarknetState } from "../../src/DarkNet/models/DarknetStateStore";
import * as db from "../../src/db";
import { Engine } from "../../src/engine";
import * as Exploits from "../../src/Exploits/loops";
import { resetGoPromises } from "../../src/Go/boardAnalysis/goAI";
import { Go } from "../../src/Go/Go";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import type { ScriptFilePath } from "../../src/Paths/ScriptFilePath";
import * as SaveObject from "../../src/SaveObject";
import { RunningScript } from "../../src/Script/RunningScript";
import { Script } from "../../src/Script/Script";
import {
  AddToAllServers,
  connectServers,
  DeleteServer,
  disconnectServers,
  GetServer,
  GetServerOrThrow,
} from "../../src/Server/AllServers";
import { DarknetServer } from "../../src/Server/DarknetServer";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Server } from "../../src/Server/Server";
import { Settings } from "../../src/Settings/Settings";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import * as UncaughtPromiseHandler from "../../src/UncaughtPromiseHandler";
import * as FileUtils from "../../src/utils/FileUtils";
import { Replacer } from "../../src/utils/GenericReviver";
import * as ExceptionAlert from "../../src/utils/helpers/exceptionAlert";
import { encodeJsonSaveString } from "../../src/utils/SaveDataUtils";
import * as V2Modal from "../../src/utils/V2Modal";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

interface SerializedEnvelope {
  ctor: string;
  data: Record<string, unknown>;
}

describe("Wave Q24-Darknet-1: Legacy Darkweb Migration State & Engine.load Darknet Offline Cycle Gate", () => {
  let savedSettings: typeof Settings | null = null;
  let savedLastUpdate = 0;
  let savedIsRunning = false;

  beforeAll(() => {
    savedSettings = structuredClone(Settings);
    initGameEnvironment();
  });

  beforeEach(() => {
    savedLastUpdate = Engine._lastUpdate;
    savedIsRunning = Engine.isRunning;
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    Settings.SuppressLoadPopups = true;
    Settings.SuppressSavedGameToast = true;
    Settings.SuppressErrorModals = true;
    replaceCurrentNodeMults(new BitNodeMultipliers());
    prestigeWorkerScripts();
    workerScripts.clear();
    cancelAllPendingSpawns();
    setupBasicTestingEnvironment();
    clearDarknet();
    DarknetState.storedCycles = 0;
    Go.prestigeSourceFile();
    staneksGift.prestigeSourceFile();
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    jest.spyOn(SnackbarEvents, "emit").mockImplementation(() => {});
    jest.spyOn(ExceptionAlert, "exceptionAlert").mockImplementation(() => {});
    jest.spyOn(V2Modal, "openV2Modal").mockImplementation(() => {});
    jest.spyOn(FileUtils, "downloadContentAsFile").mockImplementation(() => {});
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    Engine._lastUpdate = savedLastUpdate;
    Engine.isRunning = savedIsRunning;
    Player.currentServer = SpecialServers.Home;
    prestigeWorkerScripts();
    workerScripts.clear();
    cancelAllPendingSpawns();
    clearDarknet();
    DarknetState.storedCycles = 0;
    Go.prestigeSourceFile();
    staneksGift.prestigeSourceFile();
    resetGoPromises();
    replaceCurrentNodeMults(new BitNodeMultipliers());
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    jest.restoreAllMocks();
  });

  test("Q24-D1a: initDarkwebServer preserves isConnectedTo and savedScripts during pre-v3 (ver < 45) darkweb migration while leaving disconnected darkweb untouched", async () => {
    // 1. Direct initDarkwebServer migration with connected legacy Server("darkweb") + savedScripts
    const existing = GetServer(SpecialServers.DarkWeb);
    if (existing) {
      disconnectServers(existing, Player.getHomeComputer());
      DeleteServer(SpecialServers.DarkWeb);
    }

    const legacyDarkweb = new Server({
      hostname: SpecialServers.DarkWeb,
      maxRam: 16,
      adminRights: true,
      isConnectedTo: true,
    });
    const scriptPath = "watch.js" as ScriptFilePath;
    const script = new Script(scriptPath, "export async function main() {}", SpecialServers.DarkWeb);
    legacyDarkweb.scripts.set(scriptPath, script);
    const savedRunningScript = new RunningScript(script, 42, ["--watch"]);
    legacyDarkweb.savedScripts = [savedRunningScript];

    AddToAllServers(legacyDarkweb);
    connectServers(Player.getHomeComputer(), legacyDarkweb);
    Player.currentServer = SpecialServers.DarkWeb;

    initDarkwebServer();

    const migrated = GetServer(SpecialServers.DarkWeb);
    expect(migrated).toBeInstanceOf(DarknetServer);
    expect(migrated?.isConnectedTo).toBe(true);
    expect(migrated?.savedScripts).toEqual([savedRunningScript]);

    // 2. Disconnected legacy Server("darkweb") keeps isConnectedTo = false and savedScripts = undefined
    if (migrated) {
      disconnectServers(migrated, Player.getHomeComputer());
      DeleteServer(SpecialServers.DarkWeb);
    }
    const disconnectedLegacy = new Server({
      hostname: SpecialServers.DarkWeb,
      maxRam: 16,
      adminRights: true,
      isConnectedTo: false,
    });
    AddToAllServers(disconnectedLegacy);
    connectServers(Player.getHomeComputer(), disconnectedLegacy);
    Player.currentServer = SpecialServers.Home;

    initDarkwebServer();

    const migratedDisconnected = GetServer(SpecialServers.DarkWeb);
    expect(migratedDisconnected).toBeInstanceOf(DarknetServer);
    expect(migratedDisconnected?.isConnectedTo).toBe(false);
    expect(migratedDisconnected?.savedScripts).toBeUndefined();

    // 3. End-to-end loadGame() with ver = 44 save saved while connected to legacy Server("darkweb") with a running script
    const baseBytes = await SaveObject.getSaveData(false);
    const parsed = await SaveObject.getParsedSaveData(baseBytes);

    const playerEnvelope = JSON.parse(String(parsed.data.PlayerSave)) as SerializedEnvelope;
    playerEnvelope.data.currentServer = SpecialServers.DarkWeb;

    const serversRaw = JSON.parse(String(parsed.data.AllServersSave)) as Record<string, SerializedEnvelope>;
    const legacyServerForSave = new Server({
      hostname: SpecialServers.DarkWeb,
      maxRam: 16,
      adminRights: true,
      isConnectedTo: true,
    });
    const saveScriptPath = "daemon.js" as ScriptFilePath;
    const saveScript = new Script(saveScriptPath, "export async function main() {}", SpecialServers.DarkWeb);
    legacyServerForSave.scripts.set(saveScriptPath, saveScript);
    const rs = new RunningScript(saveScript, 99, []);
    legacyServerForSave.runScript(rs);
    connectServers(GetServerOrThrow(SpecialServers.Home), legacyServerForSave);

    const serializedLegacyDarkweb = JSON.parse(JSON.stringify(legacyServerForSave, Replacer)) as SerializedEnvelope;
    serversRaw[SpecialServers.DarkWeb] = serializedLegacyDarkweb;
    const homeNeighbors = serversRaw[SpecialServers.Home]?.data.serversOnNetwork;
    if (Array.isArray(homeNeighbors) && !homeNeighbors.includes(SpecialServers.DarkWeb)) {
      homeNeighbors.push(SpecialServers.DarkWeb);
    }

    const legacyV44Bytes = await encodeJsonSaveString(
      JSON.stringify({
        ctor: "BitburnerSaveObject",
        data: {
          ...parsed.data,
          PlayerSave: JSON.stringify(playerEnvelope),
          AllServersSave: JSON.stringify(serversRaw),
          DarknetSave: "",
          VersionSave: "44",
        },
      }),
    );

    jest.spyOn(db, "load").mockResolvedValue(structuredClone(legacyV44Bytes));
    jest.spyOn(db, "save").mockResolvedValue(undefined);
    jest.spyOn(console, "warn").mockImplementation(() => {});

    expect(await SaveObject.loadGame(legacyV44Bytes)).toBe(true);

    const loadedDarkweb = GetServer(SpecialServers.DarkWeb);
    expect(loadedDarkweb).toBeInstanceOf(DarknetServer);
    expect(Player.currentServer).toBe(SpecialServers.DarkWeb);
    expect(loadedDarkweb?.isConnectedTo).toBe(true);
    expect(loadedDarkweb?.savedScripts?.map((s) => s.filename)).toContain(saveScriptPath);
  });

  test("Q24-D1b: Engine.load only banks offline Darknet cycles when hasDarknetAccess() is true", async () => {
    const now = 1_750_000_000_000;
    const oneHourMs = 3_600_000;
    const expectedCycles = oneHourMs / CONSTANTS.MilliPerCycle;

    jest.useFakeTimers();
    jest.setSystemTime(now);
    jest.spyOn(SaveObject, "loadGame").mockResolvedValue(true);
    jest.spyOn(Player, "applyEntropy").mockImplementation(() => {});
    jest.spyOn(Engine, "start").mockImplementation(() => {});
    jest.spyOn(Exploits, "startExploits").mockImplementation(() => {});
    jest.spyOn(UncaughtPromiseHandler, "setupUncaughtPromiseHandler").mockImplementation(() => {});

    const home = Player.getHomeComputer();

    // 1. Pre-Darknet (BN1, no SF15, no DarkscapeNavigator.exe): 1h offline MUST NOT bank Darknet cycles
    Player.bitNodeN = 1;
    Player.sourceFiles.clear();
    home.programs = home.programs.filter((p) => p !== CompletedProgramName.darkscape);
    expect(hasDarknetAccess()).toBe(false);
    DarknetState.storedCycles = 0;
    Player.lastUpdate = now - oneHourMs;

    await Engine.load("{}");
    expect(DarknetState.storedCycles).toBe(0);

    // 2. DarkscapeNavigator.exe owned -> hasDarknetAccess() === true -> banks exact offline cycles
    home.pushProgram(CompletedProgramName.darkscape);
    expect(hasDarknetAccess()).toBe(true);
    DarknetState.storedCycles = 0;
    Player.lastUpdate = now - oneHourMs;

    await Engine.load("{}");
    expect(DarknetState.storedCycles).toBe(expectedCycles);

    // 3. BitNode 15 (without DarkscapeNavigator.exe) -> hasDarknetAccess() === true -> banks exact offline cycles
    home.programs = home.programs.filter((p) => p !== CompletedProgramName.darkscape);
    Player.bitNodeN = 15;
    Player.sourceFiles.clear();
    expect(hasDarknetAccess()).toBe(true);
    DarknetState.storedCycles = 0;
    Player.lastUpdate = now - oneHourMs;

    await Engine.load("{}");
    expect(DarknetState.storedCycles).toBe(expectedCycles);

    // 4. SF15 in BN1 (without DarkscapeNavigator.exe) -> hasDarknetAccess() === true -> banks exact offline cycles
    Player.bitNodeN = 1;
    Player.sourceFiles.set(15, 1);
    expect(hasDarknetAccess()).toBe(true);
    DarknetState.storedCycles = 0;
    Player.lastUpdate = now - oneHourMs;

    await Engine.load("{}");
    expect(DarknetState.storedCycles).toBe(expectedCycles);
  });
});
