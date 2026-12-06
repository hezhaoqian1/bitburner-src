import { jest } from "@jest/globals";
import type { ScriptArg } from "@nsdefs";
import { Player } from "@player";
import { AddToAllServers, connectServers } from "../../src/Server/AllServers";
import { Server } from "../../src/Server/Server";
import { DarknetServer } from "../../src/Server/DarknetServer";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Terminal } from "../../src/Terminal";
import { Output } from "../../src/Terminal/OutputTypes";
import { mv } from "../../src/Terminal/commands/mv";
import { cp } from "../../src/Terminal/commands/cp";
import { scp } from "../../src/Terminal/commands/scp";
import { killall } from "../../src/Terminal/commands/killall";
import { history } from "../../src/Terminal/commands/history";
import { runScript } from "../../src/Terminal/commands/runScript";
import { resolveScriptFilePath } from "../../src/Paths/ScriptFilePath";
import { resolveTextFilePath } from "../../src/Paths/TextFilePath";
import { RunningScript } from "../../src/Script/RunningScript";
import { WorkerScript } from "../../src/Netscript/WorkerScript";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { generateNextPid } from "../../src/Netscript/Pid";
import { NetscriptFunctions } from "../../src/NetscriptFunctions";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { cancelAllPendingSpawns, registerPendingSpawn } from "../../src/Netscript/SafeTimeout";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function getOutputLines(): string[] {
  return Terminal.outputHistory.filter((entry): entry is Output => entry instanceof Output).map((entry) => entry.text);
}

function getLastLine(): string {
  const lines = getOutputLines();
  return lines[lines.length - 1] ?? "";
}

function spawnWorkerOnHome(filename: string, args: ScriptArg[] = [], threads = 1, ramPerThread = 2): RunningScript {
  const home = Player.getHomeComputer();
  const path = resolveScriptFilePath(filename);
  if (!path) throw new Error(`Invalid script path: ${filename}`);
  home.writeToScriptFile(path, "export async function main(ns) { await ns.sleep(60000); }");
  const scriptObj = home.scripts.get(path);
  if (!scriptObj) throw new Error(`Expected script ${filename} on home`);
  const rs = new RunningScript(scriptObj, ramPerThread, args);
  rs.threads = threads;
  const pid = generateNextPid();
  const ws = new WorkerScript(rs, pid, NetscriptFunctions);
  workerScripts.set(pid, ws);
  home.runScript(rs);
  home.updateRamUsed(home.ramUsed + ramPerThread * threads);
  return rs;
}

describe("Wave U19-C — Early/Mid-Game Terminal File Ops & Command Safety UX", () => {
  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    setupBasicTestingEnvironment();
    prestigeWorkerScripts();
    const home = Player.getHomeComputer();
    home.maxRam = 64;
    home.ramUsed = 0;
    Terminal.clear();
  });

  afterEach(() => {
    cancelAllPendingSpawns();
    prestigeWorkerScripts();
    Terminal.clear();
    jest.restoreAllMocks();
  });

  test("U19C-1: mv prints raw invalid dest (not 'null') with dir hint, guards self-move, rejects booleans, and adds home/ls missing-source hints", () => {
    const home = Player.getHomeComputer();
    const srcPath = resolveScriptFilePath("worker.js");
    const txtPath = resolveTextFilePath("notes.txt");
    if (!srcPath || !txtPath) throw new Error("Failed to resolve paths");
    home.writeToScriptFile(srcPath, "export async function main(ns) {}");
    home.writeToContentFile(txtPath, "hello");

    // 1. Boolean args rejected cleanly
    Terminal.clear();
    mv([true, "dest.js"], home);
    expect(getLastLine()).toContain("Usage: mv [src] [dest]");
    Terminal.clear();
    mv(["worker.js", false], home);
    expect(getLastLine()).toContain("Usage: mv [src] [dest]");

    // 2. Invalid destination prints raw destination string (NEVER "null") and hints full path when destination is a directory
    Terminal.clear();
    mv(["worker.js", "scripts/"], home);
    const dirErr = getLastLine();
    expect(dirErr).toContain("Invalid destination filename: scripts/");
    expect(dirErr).not.toContain("Invalid destination filename: null");
    expect(dirErr).toContain("mv worker.js scripts/worker.js");

    // 3. Self-move is a clean no-op (does NOT delete/overwrite or fail even if running!)
    const running = spawnWorkerOnHome("worker.js");
    const workerScript = home.scripts.get(srcPath);
    if (!workerScript) throw new Error("Expected worker.js on home");
    const deleteSpy = jest.spyOn(workerScript, "deleteFromServer");
    Terminal.clear();
    mv(["worker.js", "./worker.js"], home);
    expect(deleteSpy).not.toHaveBeenCalled();
    expect(getLastLine()).toContain("No changes made");
    expect(home.scripts.has(srcPath)).toBe(true);
    expect(running.pid).toBeGreaterThan(0);

    // 4. Missing source on remote server gives 'home' hint if file exists on home, else 'ls' hint
    const remote = new Server({ hostname: "mv-remote", maxRam: 16, hasAdminRights: true });
    AddToAllServers(remote);

    Terminal.clear();
    mv(["notes.txt", "renamed.txt"], remote);
    const homeHint = getLastLine();
    expect(homeHint).toContain("Source file notes.txt does not exist");
    expect(homeHint).toContain("It exists on 'home'");

    Terminal.clear();
    mv(["ghost.txt", "renamed.txt"], remote);
    const lsHint = getLastLine();
    expect(lsHint).toContain("Source file ghost.txt does not exist");
    expect(lsHint).toContain("Run 'ls' to check files on 'mv-remote'");

    // 5. Blocked Darknet server still fails auth/freeze first without leaking 'home' hints
    const dnet = new DarknetServer();
    dnet.hostname = "mv-dnet";
    dnet.maxRam = 16;
    dnet.hasAdminRights = false;
    Terminal.clear();
    mv(["notes.txt", "renamed.txt"], dnet);
    expect(getLastLine()).toContain("requires authentication first");
    expect(getLastLine()).not.toContain("It exists on 'home'");
  });

  test("U19C-2: cp rejects booleans, prevents self-copy overwrite, and adds home/ls missing-source hints without Darknet leak", () => {
    const home = Player.getHomeComputer();
    const srcPath = resolveScriptFilePath("alpha.js");
    if (!srcPath) throw new Error("Failed to resolve script path");
    home.writeToScriptFile(srcPath, "export async function main(ns) {}");

    // 1. Boolean args rejected cleanly
    Terminal.clear();
    cp([true, "beta.js"], home);
    expect(getLastLine()).toContain("Usage: cp [source filename] [destination]");
    Terminal.clear();
    cp(["alpha.js", true], home);
    expect(getLastLine()).toContain("Usage: cp [source filename] [destination]");

    // 2. Self-copy (`cp alpha.js alpha.js`, `./alpha.js`, `.`, and `/` root dir) is a clean no-op with zero overwrite
    const writeSpy = jest.spyOn(home, "writeToContentFile");
    for (const dest of ["alpha.js", "./alpha.js", ".", "/"]) {
      Terminal.clear();
      cp(["alpha.js", dest], home);
      expect(getLastLine()).toContain("No changes made");
      expect(getLastLine()).not.toContain("was overwritten");
    }
    expect(writeSpy).not.toHaveBeenCalled();

    // 2b. Copying from a subdirectory to root `/` (`destDirectory === ""`) works cleanly (fixes falsy root bug!)
    const subPath = resolveScriptFilePath("scripts/sub.js");
    const rootSubPath = resolveScriptFilePath("sub.js");
    if (!subPath || !rootSubPath) throw new Error("Failed to resolve sub paths");
    home.writeToScriptFile(subPath, "export async function main(ns) { return 42; }");
    Terminal.clear();
    cp(["scripts/sub.js", "/"], home);
    expect(home.scripts.get(rootSubPath)?.content).toBe("export async function main(ns) { return 42; }");

    // 3. Missing source on remote server gives 'home' vs 'ls' hint
    const remote = new Server({ hostname: "cp-remote", maxRam: 16, hasAdminRights: true });
    AddToAllServers(remote);

    Terminal.clear();
    cp(["alpha.js", "copy.js"], remote);
    const homeHint = getLastLine();
    expect(homeHint).toContain("File not found: alpha.js");
    expect(homeHint).toContain("It exists on 'home'");

    Terminal.clear();
    cp(["missing.js", "copy.js"], remote);
    const lsHint = getLastLine();
    expect(lsHint).toContain("File not found: missing.js");
    expect(lsHint).toContain("Run 'ls' to check files on 'cp-remote'");

    // 4. Frozen Darknet server blocked first without leaking 'home' hint
    const dnet = new DarknetServer();
    dnet.hostname = "cp-dnet";
    dnet.maxRam = Number.NaN;
    dnet.hasAdminRights = true;
    Terminal.clear();
    cp(["alpha.js", "copy.js"], dnet);
    expect(getLastLine()).toContain("frozen or offline");
    expect(getLastLine()).not.toContain("It exists on 'home'");
  });

  test("U19C-3: scp rejects booleans, does not mutate args, closes NaN Darknet freeze bypass, and rejects self-scp", () => {
    const home = Player.getHomeComputer();
    const srcPath = resolveScriptFilePath("payload.js");
    if (!srcPath) throw new Error("Failed to resolve script path");
    home.writeToScriptFile(srcPath, "export async function main(ns) {}");

    // 1. Boolean args rejected cleanly without mutating caller array
    const boolArgs: (string | number | boolean)[] = ["payload.js", true];
    Terminal.clear();
    scp(boolArgs, home);
    expect(getLastLine()).toContain("Usage: scp [source filename] [destination hostname]");
    expect(boolArgs).toEqual(["payload.js", true]);

    // 2. Caller args array is NOT mutated on valid/self/remote calls
    const selfArgs: (string | number | boolean)[] = ["payload.js", SpecialServers.Home];
    const writeSpy = jest.spyOn(home, "writeToContentFile");
    Terminal.clear();
    scp(selfArgs, home);
    expect(selfArgs).toEqual(["payload.js", SpecialServers.Home]);
    expect(writeSpy).not.toHaveBeenCalled();
    expect(getLastLine()).toContain("Cannot scp files from 'home' to itself");
    expect(getLastLine()).toContain("use 'cp'");

    // 3. NaN maxRam on source OR destination DarknetServer is blocked as frozen/offline (fixes NaN <= 0 === false bypass!)
    const nanDnet = new DarknetServer();
    nanDnet.hostname = "scp-nan-dnet";
    nanDnet.hasAdminRights = true;
    nanDnet.maxRam = Number.NaN;
    nanDnet.writeToScriptFile(srcPath, "export async function main(ns) {}");
    AddToAllServers(nanDnet);
    connectServers(home, nanDnet);

    Terminal.clear();
    scp(["payload.js", nanDnet.hostname], home);
    expect(getLastLine()).toContain("frozen or offline");

    Terminal.clear();
    scp(["payload.js", SpecialServers.Home], nanDnet);
    expect(getLastLine()).toContain("frozen or offline");
  });

  test("U19C-4: killall rejects unexpected arguments without killing running scripts and reports clear idle state", () => {
    const home = Player.getHomeComputer();

    // 1. Idle server reports clear message instead of claiming "Killing all running scripts"
    //    AND still cancels pending delayed ns.spawn timers on that server (preserves Q15-A / C3-2a)!
    const pendingSpawnCancel = jest.fn();
    registerPendingSpawn(pendingSpawnCancel, home.hostname);
    Terminal.clear();
    killall([], home);
    expect(getLastLine()).toContain("No scripts are currently running on 'home'.");
    expect(getLastLine()).not.toContain("Killing all running scripts");
    expect(pendingSpawnCancel).toHaveBeenCalledTimes(1);

    // 2. Passing an argument (`killall worker.js`) errors with kill guidance and leaves running scripts ALIVE!
    const rs1 = spawnWorkerOnHome("worker-a.js");
    const rs2 = spawnWorkerOnHome("worker-b.js");
    Terminal.clear();
    killall(["worker-a.js"], home);
    const err = getLastLine();
    expect(err).toContain("Usage: killall");
    expect(err).toContain("kill <script>");
    expect(err).toContain("kill <pid>");
    expect(workerScripts.has(rs1.pid)).toBe(true);
    expect(workerScripts.has(rs2.pid)).toBe(true);

    // 3. Valid `killall` with 0 args preserves legacy output and stops all scripts
    Terminal.clear();
    killall([], home);
    expect(getOutputLines().some((l) => l.includes("Killing all running scripts"))).toBe(true);
    expect(workerScripts.has(rs1.pid)).toBe(false);
    expect(workerScripts.has(rs2.pid)).toBe(false);
  });

  test("U19C-5: history handles empty state, resets commandHistoryIndex to 0 on -c with feedback, and rejects extra/boolean args", () => {
    // 1. Empty history prints clear message
    Terminal.commandHistory = [];
    Terminal.commandHistoryIndex = 0;
    Terminal.clear();
    history([]);
    expect(getLastLine()).toContain("Terminal command history is empty.");

    // 2. Extra args or boolean args are rejected WITHOUT wiping history
    Terminal.commandHistory = ["scan", "free"];
    Player.terminalCommandHistory = ["scan", "free"];
    Terminal.commandHistoryIndex = 2;

    for (const badArgs of [["-c", "extra"], [true], ["-x"]]) {
      Terminal.clear();
      history(badArgs);
      expect(getLastLine()).toContain("Usage: history [-c]");
      expect(Terminal.commandHistory).toEqual(["scan", "free"]);
    }

    // 3. `history -c` clears history, resets index cleanly to 0 (NOT out-of-bounds 1), and prints confirmation
    Terminal.clear();
    history(["-c"]);
    expect(Terminal.commandHistory).toEqual([]);
    expect(Player.terminalCommandHistory).toEqual([]);
    expect(Terminal.commandHistoryIndex).toBe(0);
    expect(getLastLine()).toContain("Terminal command history cleared.");
  });

  test("U19C-6: runScript fixes 'at least 1.6' copy, guards non-finite RAM display, and prevents Darknet home/scp hint leaks", () => {
    const home = Player.getHomeComputer();
    const scriptPath = resolveScriptFilePath("probe.js");
    if (!scriptPath) throw new Error("Failed to resolve script path");
    home.writeToScriptFile(scriptPath, "export async function main(ns) { await ns.sleep(1000); }");

    // 1. `--ram-override 1.5` reports factually accurate "at least 1.6" (not "greater than 1.6")
    Terminal.clear();
    runScript(scriptPath, ["--ram-override", "1.5"], home);
    const ramErr = getLastLine();
    expect(ramErr).toContain("Invalid ram override specified.");
    expect(ramErr).toContain("at least 1.6");
    expect(ramErr).not.toContain("greater than 1.6");

    // 2. Non-finite server maxRam/ramUsed never displays NaN/Infinity on insufficient RAM error
    const corrupt = new Server({ hostname: "corrupt-ram", maxRam: 2, adminRights: true });
    corrupt.writeToScriptFile(
      scriptPath,
      "export async function main(ns) { await ns.hack('n00dles'); await ns.grow('n00dles'); await ns.weaken('n00dles'); }",
    );
    corrupt.maxRam = Number.NEGATIVE_INFINITY;
    corrupt.ramUsed = 0;
    AddToAllServers(corrupt);
    Terminal.clear();
    runScript(scriptPath, [], corrupt);
    const nanRamErr = getLastLine();
    expect(nanRamErr).toContain("Available RAM on 'corrupt-ram': 0.00GB / 0.00GB.");
    expect(nanRamErr).not.toContain("NaN");
    expect(nanRamErr).not.toContain("Infinity");

    // 3. Unauthenticated DarknetServer missing script does NOT leak 'home'/'scp' instructions
    const unauthDnet = new DarknetServer();
    unauthDnet.hostname = "run-unauth-dnet";
    unauthDnet.maxRam = 16;
    unauthDnet.hasAdminRights = false;
    Terminal.clear();
    runScript(scriptPath, [], unauthDnet);
    const unauthErr = getLastLine();
    expect(unauthErr).toContain("Authenticate with Darknet server 'run-unauth-dnet'");
    expect(unauthErr).not.toContain("scp probe.js");

    // 4. Frozen authenticated DarknetServer missing script reports frozen/offline and does NOT leak 'home'/'scp'
    const frozenDnet = new DarknetServer();
    frozenDnet.hostname = "run-frozen-dnet";
    frozenDnet.maxRam = 0;
    frozenDnet.hasAdminRights = true;
    Terminal.clear();
    runScript(scriptPath, [], frozenDnet);
    const frozenErr = getLastLine();
    expect(frozenErr).toContain("frozen or offline");
    expect(frozenErr).not.toContain("scp probe.js");
  });
});
