import { Player } from "@player";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { prestigeDarknetState } from "../../src/DarkNet/models/DarknetStateStore";
import { AddRecentScript, clearRecentScripts, recentScripts } from "../../src/Netscript/RecentScripts";
import { cancelAllPendingSpawns, scheduleSafeTimeout } from "../../src/Netscript/SafeTimeout";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { NetscriptFunctions } from "../../src/NetscriptFunctions";
import { NetscriptPorts } from "../../src/NetscriptPort";
import { loadAllRunningScripts, prestigeWorkerScripts, startWorkerScript } from "../../src/NetscriptWorker";
import { root, type Directory } from "../../src/Paths/Directory";
import type { ScriptFilePath } from "../../src/Paths/ScriptFilePath";
import { getSaveData, loadGame } from "../../src/SaveObject";
import { RunningScript } from "../../src/Script/RunningScript";
import { GetServerOrThrow } from "../../src/Server/AllServers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Settings } from "../../src/Settings/Settings";
import { Terminal } from "../../src/Terminal";
import { Cancellation } from "../../src/Terminal/TerminalAction";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { UIEventEmitter, UIEventType } from "../../src/ui/UIEventEmitter";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

const IDLE_SCRIPT = `export async function main() { await new Promise(() => {}); }`;

describe("Wave R4-B — Save Load Isolation (R4-2) & MainUILoaded Listener Deduplication (R4-3)", () => {
  let savedSettings: typeof Settings | null = null;

  beforeAll(() => {
    savedSettings = structuredClone(Settings);
    initGameEnvironment();
  });

  beforeEach(() => {
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    Settings.SuppressLoadPopups = true;
    Settings.AutoexecScript = "";
    setupBasicTestingEnvironment();
    prestigeWorkerScripts();
    workerScripts.clear();
    clearRecentScripts();
    cancelAllPendingSpawns();
    Terminal.prestige();
    Terminal.setcwd(root);
    Terminal.commandHistory = [];
    Terminal.commandHistoryIndex = 0;
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
    prestigeWorkerScripts();
    workerScripts.clear();
    clearRecentScripts();
    cancelAllPendingSpawns();
    clearDarknet();
    prestigeDarknetState(true);
    Terminal.prestige();
    Terminal.setcwd(root);
    Terminal.commandHistory = [];
    Terminal.commandHistoryIndex = 0;
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
  });

  test("R4-2: loadGame() tears down Save A workers before switching Player, clears ports/recentScripts, and resets Terminal action/contract/cwd/history", async () => {
    // 1. Build Save B with distinct money and terminalCommandHistory
    Player.money = 222_222;
    Player.terminalCommandHistory = ["save-b-cmd"];
    const saveB = await getSaveData(true);

    // 2. Establish Save A live state
    setupBasicTestingEnvironment();
    Player.money = 111_111;
    Player.terminalCommandHistory = ["save-a-cmd"];
    const saveAPlayer = Player;

    const homeA = GetServerOrThrow(SpecialServers.Home);
    homeA.maxRam = 64;
    const workerPath = "save-a-worker.js" as ScriptFilePath;
    homeA.writeToScriptFile(workerPath, IDLE_SCRIPT);
    const scriptObj = homeA.scripts.get(workerPath);
    if (!scriptObj) {
      throw new Error("Expected save-a-worker.js on Save A home");
    }
    const rs = new RunningScript(scriptObj, 4, []);
    const pid = startWorkerScript(rs, homeA);
    expect(pid).toBeGreaterThan(0);
    const ws = workerScripts.get(pid);
    if (!ws) {
      throw new Error("Expected WorkerScript in workerScripts");
    }
    const ns = ws.vars ?? NetscriptFunctions(ws);

    let atExitCalled = false;
    let atExitSawSaveAPlayer = false;
    let atExitSeenMoney = -1;
    ns.atExit(() => {
      atExitCalled = true;
      atExitSawSaveAPlayer = Player === saveAPlayer;
      atExitSeenMoney = Player.money;
      // Mutating Player.money inside Save A's atExit MUST target Save A, never Save B!
      Player.money += 999_999;
    });

    const pendingTimeoutCallback = jest.fn();
    scheduleSafeTimeout(pendingTimeoutCallback, 60_000);

    // Seed NetscriptPorts & recentScripts
    const port1 = ns.getPortHandle(1);
    port1.write("secret-save-A");
    expect(port1.empty()).toStrictEqual(false);
    expect(NetscriptPorts.size).toBeGreaterThan(0);
    AddRecentScript(ws);
    expect(recentScripts.length).toBeGreaterThan(0);

    // Seed active Terminal timedAction, open contract prompt, non-root cwd, and Save A history
    const onDone = jest.fn();
    let actionRejection: unknown = null;
    const action = Terminal.timedAction(60, "save-a-hack", onDone);
    void action.finished.catch((err: unknown) => {
      actionRejection = err;
    });
    Terminal.action = action;

    const contractToken = Terminal.openContractPrompt();
    expect(contractToken).not.toBeNull();
    expect(Terminal.contractOpen).toStrictEqual(true);

    Terminal.setcwd("subdir" as Directory);
    expect(Terminal.cwd()).toStrictEqual("subdir");

    Terminal.commandHistory = ["save-a-cmd"];
    Terminal.commandHistoryIndex = 1;

    // 3. Load Save B
    const loaded = await loadGame(saveB);
    await Promise.resolve();
    await Promise.resolve();

    expect(loaded).toStrictEqual(true);
    expect(workerScripts.size).toStrictEqual(0);
    expect(atExitCalled).toStrictEqual(true);
    expect(atExitSawSaveAPlayer).toStrictEqual(true);
    expect(atExitSeenMoney).toStrictEqual(111_111);
    expect(Player.money).toStrictEqual(222_222);
    expect(NetscriptPorts.size).toStrictEqual(0);
    expect(recentScripts).toHaveLength(0);
    expect(Terminal.action).toBeNull();
    expect(actionRejection).toBeInstanceOf(Cancellation);
    expect(onDone).not.toHaveBeenCalled();
    expect(Terminal.contractOpen).toStrictEqual(false);
    expect(contractToken !== null && Terminal.isCurrentContractPrompt(contractToken)).toStrictEqual(false);
    expect(Terminal.cwd()).toStrictEqual(root);
    expect(Terminal.commandHistory).toStrictEqual(["save-b-cmd"]);
    expect(Terminal.commandHistoryIndex).toStrictEqual(1);
    expect(pendingTimeoutCallback).not.toHaveBeenCalled();
  });

  test("R4-3a: calling loadAllRunningScripts() twice before MainUILoaded deduplicates listeners so saved scripts and autoexec run once with intact ramUsed", () => {
    const home = GetServerOrThrow(SpecialServers.Home);
    home.maxRam = 64;

    const savedPath = "saved-worker.js" as ScriptFilePath;
    const autoexecPath = "autoexec-worker.js" as ScriptFilePath;
    home.writeToScriptFile(savedPath, IDLE_SCRIPT);
    home.writeToScriptFile(autoexecPath, IDLE_SCRIPT);

    const savedScript = home.scripts.get(savedPath);
    if (!savedScript) {
      throw new Error("Expected saved-worker.js on home");
    }
    const savedRs = new RunningScript(savedScript, 4, []);
    home.savedScripts = [savedRs];
    Settings.AutoexecScript = autoexecPath;

    loadAllRunningScripts();
    loadAllRunningScripts();

    UIEventEmitter.emit(UIEventType.MainUILoaded);

    const runningSaved = Array.from(workerScripts.values()).filter((ws) => ws.name === savedPath);
    const runningAutoexec = Array.from(workerScripts.values()).filter((ws) => ws.name === autoexecPath);
    expect(runningSaved).toHaveLength(1);
    expect(runningAutoexec).toHaveLength(1);
    expect(workerScripts.size).toStrictEqual(2);

    const expectedRam = runningSaved[0].scriptRef.ramUsage + runningAutoexec[0].scriptRef.ramUsage;
    expect(home.ramUsed).toBeCloseTo(expectedRam, 6);
    expect(home.ramUsed).toBeGreaterThan(0);
  });

  test("R4-3b: prestigeWorkerScripts() cancels any pending loadAllRunningScripts() MainUILoaded listener", () => {
    const home = GetServerOrThrow(SpecialServers.Home);
    home.maxRam = 64;

    const savedPath = "pending-worker.js" as ScriptFilePath;
    home.writeToScriptFile(savedPath, IDLE_SCRIPT);
    const savedScript = home.scripts.get(savedPath);
    if (!savedScript) {
      throw new Error("Expected pending-worker.js on home");
    }
    home.savedScripts = [new RunningScript(savedScript, 4, [])];
    Settings.AutoexecScript = savedPath;

    loadAllRunningScripts();
    prestigeWorkerScripts();

    UIEventEmitter.emit(UIEventType.MainUILoaded);

    expect(workerScripts.size).toStrictEqual(0);
    expect(home.ramUsed).toStrictEqual(0);
  });
});
