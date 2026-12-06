import { Player } from "@player";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { getDarkscapeNavigator } from "../../src/DarkNet/effects/effects";
import { DarknetState, prestigeDarknetState } from "../../src/DarkNet/models/DarknetStateStore";
import { getDarknetServerOrThrow } from "../../src/DarkNet/utils/darknetServerUtils";
import * as db from "../../src/db";
import { clearRecentScripts } from "../../src/Netscript/RecentScripts";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { NetscriptPorts } from "../../src/NetscriptPort";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import type { ScriptFilePath } from "../../src/Paths/ScriptFilePath";
import type { TextFilePath } from "../../src/Paths/TextFilePath";
import { RunningScript } from "../../src/Script/RunningScript";
import type { Script } from "../../src/Script/Script";
import { AddToAllServers, DeleteServer, GetServer, GetServerOrThrow } from "../../src/Server/AllServers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { DarknetServer } from "../../src/Server/DarknetServer";
import { Server } from "../../src/Server/Server";
import { Settings } from "../../src/Settings/Settings";
import { Terminal } from "../../src/Terminal";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import * as FileUtils from "../../src/utils/FileUtils";
import { evaluateVersionCompatibility } from "../../src/utils/SaveDataMigrationUtils";
import {
  fixDoImportIssue,
  getFirstDarknetServerAdjacentToDarkWeb,
  initGameEnvironment,
  setupBasicTestingEnvironment,
} from "../jest/Utilities";

fixDoImportIssue();

describe("Wave R5-B — R5-3: showAPIBreaks() & SaveDataMigrationUtils Server Loops Include darkweb & DarknetServers", () => {
  let savedSettings: typeof Settings | null = null;
  let savedTerminalHistory: typeof Terminal.outputHistory = [];

  beforeAll(() => {
    savedSettings = structuredClone(Settings);
    savedTerminalHistory = Terminal.outputHistory.slice();
    initGameEnvironment();
  });

  beforeEach(() => {
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    DarknetState.offlineServers = new Set();
    setupBasicTestingEnvironment();
    Player.sourceFiles.set(15, 1);
    getDarkscapeNavigator();
    prestigeDarknetState(true);
    prestigeWorkerScripts();
    clearRecentScripts();
    cancelAllPendingSpawns();
    NetscriptPorts.clear();

    Settings.SuppressLoadPopups = true;
    Settings.SuppressSavedGameToast = true;
    Settings.SuppressErrorModals = true;
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    jest.spyOn(SnackbarEvents, "emit").mockImplementation(() => {});
    jest.spyOn(db, "save").mockResolvedValue(undefined);
    jest.spyOn(db, "load").mockResolvedValue(new Uint8Array([1]));
    jest.spyOn(FileUtils, "downloadContentAsFile").mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
    prestigeWorkerScripts();
    workerScripts.clear();
    clearRecentScripts();
    cancelAllPendingSpawns();
    NetscriptPorts.clear();
    clearDarknet();
    prestigeDarknetState(true);
    Terminal.outputHistory = savedTerminalHistory.slice();
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
  });

  test("v3.0.0 (ver = 50) -> v3.0.2 migrates ns.dnet.getServerAuthDetails on both darkweb and movable DarknetServers while preserving untouched script metadata", async () => {
    const darkweb = getDarknetServerOrThrow(SpecialServers.DarkWeb);
    const movable = getDarknetServerOrThrow(getFirstDarknetServerAdjacentToDarkWeb());
    const authScriptPath = "dnet-auth.js" as ScriptFilePath;
    const untouchedPath = "untouched.js" as ScriptFilePath;
    const legacyCode = `export async function main(ns) {\n  ns.tprint(ns.dnet.getServerAuthDetails("darkweb"));\n}`;
    const untouchedCode = `export async function main(ns) {\n  ns.tprint("unchanged");\n}`;

    darkweb.writeToScriptFile(authScriptPath, legacyCode);
    darkweb.writeToScriptFile(untouchedPath, untouchedCode);
    movable.writeToScriptFile(authScriptPath, legacyCode);
    movable.writeToScriptFile(untouchedPath, untouchedCode);

    const dwUntouched = darkweb.scripts.get(untouchedPath);
    const movUntouched = movable.scripts.get(untouchedPath);
    if (!dwUntouched || !movUntouched) {
      throw new Error("Expected untouched scripts to exist");
    }
    dwUntouched.metadata.mtime = 1_700_000_000_000;
    movUntouched.metadata.mtime = 1_700_000_000_000;

    await evaluateVersionCompatibility(50);

    expect(darkweb.scripts.get(authScriptPath)?.content).toContain(`ns.dnet.getServerDetails("darkweb")`);
    expect(darkweb.scripts.get(authScriptPath)?.content).not.toContain("getServerAuthDetails");
    expect(movable.scripts.get(authScriptPath)?.content).toContain(`ns.dnet.getServerDetails("darkweb")`);
    expect(movable.scripts.get(authScriptPath)?.content).not.toContain("getServerAuthDetails");

    // Untouched scripts keep exact content & metadata intact
    expect(darkweb.scripts.get(untouchedPath)?.content).toStrictEqual(untouchedCode);
    expect(darkweb.scripts.get(untouchedPath)?.metadata.mtime).toStrictEqual(1_700_000_000_000);
    expect(movable.scripts.get(untouchedPath)?.content).toStrictEqual(untouchedCode);
    expect(movable.scripts.get(untouchedPath)?.metadata.mtime).toStrictEqual(1_700_000_000_000);

    const home = GetServerOrThrow(SpecialServers.Home);
    const info301 = home.textFiles.get("APIBreakInfo-3.0.1.txt" as TextFilePath)?.text ?? "";
    const info302 = home.textFiles.get("APIBreakInfo-3.0.2.txt" as TextFilePath)?.text ?? "";
    expect(info301).toContain(SpecialServers.DarkWeb);
    expect(info301).toContain(movable.hostname);
    expect(info302).toContain(SpecialServers.DarkWeb);
    expect(info302).toContain(movable.hostname);
  });

  test("v2.8.1 (ver = 43) -> v3.0.x still migrates v2 scripts stored on darkweb after ver < 45 converts darkweb to DarknetServer", async () => {
    // Replace darkweb with a pre-v3.0 normal Server holding a v2 script
    DeleteServer(SpecialServers.DarkWeb);
    const legacyDarkweb = new Server({
      hostname: SpecialServers.DarkWeb,
      ip: "10.0.0.99",
      organizationName: "Darkweb",
      isConnectedTo: false,
      adminRights: true,
      maxRam: 16,
    });
    const scriptPath = "legacy-fmt.js" as ScriptFilePath;
    legacyDarkweb.writeToScriptFile(
      scriptPath,
      `export async function main(ns) {\n  ns.tprint(ns.formatNumber(123));\n}`,
    );
    AddToAllServers(legacyDarkweb);

    await evaluateVersionCompatibility(43);

    const migratedDarkweb = GetServer(SpecialServers.DarkWeb);
    expect(migratedDarkweb).toBeInstanceOf(DarknetServer);
    expect(migratedDarkweb?.scripts.get(scriptPath)?.content).toContain("ns.format.number(123)");
    expect(migratedDarkweb?.scripts.get(scriptPath)?.content).not.toContain("ns.formatNumber");

    const home = GetServerOrThrow(SpecialServers.Home);
    const info300 = home.textFiles.get("APIBreakInfo-3.0.0.txt" as TextFilePath)?.text ?? "";
    expect(info300).toContain(SpecialServers.DarkWeb);
  });

  test("sanitizeServerFileMaps and uniform server migration loops sanitize malformed scripts, repair script.server, normalize whitespace filenames, and clear savedScripts on DarknetServers", async () => {
    const movable = getDarknetServerOrThrow(getFirstDarknetServerAdjacentToDarkWeb());
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});

    // 1. Corrupt script map entry that would crash showAPIBreaks if not sanitized
    const corruptKey = "corrupt.js" as ScriptFilePath;
    movable.scripts.set(corruptKey, { broken: true } as unknown as Script);

    // 2. Valid script with whitespace filename, wrong script.server, and legacy savedScripts
    const spacedPath = "bad\tname.js" as ScriptFilePath;
    movable.writeToScriptFile(spacedPath, `export async function main(ns) { ns.tprint("ok"); }`);
    const validScript = movable.scripts.get(spacedPath);
    if (!validScript) {
      throw new Error("Expected spaced script on movable darknet server");
    }
    validScript.server = "wrong-host";
    movable.savedScripts = [new RunningScript(validScript, 2, [])];

    await expect(evaluateVersionCompatibility(30)).resolves.toBeUndefined();

    expect(movable.scripts.has(corruptKey)).toStrictEqual(false);
    expect(movable.scripts.has(spacedPath)).toStrictEqual(false);
    const cleanedPath = "bad-name.js" as ScriptFilePath;
    expect(movable.scripts.has(cleanedPath)).toStrictEqual(true);
    expect(movable.scripts.get(cleanedPath)?.server).toStrictEqual(movable.hostname);
    expect(movable.savedScripts).toStrictEqual([]);
    expect(warnSpy).toHaveBeenCalled();
  });
});
