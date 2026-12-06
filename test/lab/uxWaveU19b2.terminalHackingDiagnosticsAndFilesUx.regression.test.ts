import { jest } from "@jest/globals";
import { LiteratureName, MessageFilename } from "@enums";
import type { ScriptArg } from "@nsdefs";
import { Player } from "@player";
import { HacknetServer } from "../../src/Hacknet/HacknetServer";
import { Server } from "../../src/Server/Server";
import { DarknetServer } from "../../src/Server/DarknetServer";
import { AddToAllServers } from "../../src/Server/AllServers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Terminal } from "../../src/Terminal";
import { Output } from "../../src/Terminal/OutputTypes";
import { mem } from "../../src/Terminal/commands/mem";
import { analyze } from "../../src/Terminal/commands/analyze";
import { grow } from "../../src/Terminal/commands/grow";
import { weaken } from "../../src/Terminal/commands/weaken";
import { cat } from "../../src/Terminal/commands/cat";
import { check } from "../../src/Terminal/commands/check";
import * as HackingModule from "../../src/Hacking";
import { resolveScriptFilePath } from "../../src/Paths/ScriptFilePath";
import type { TextFilePath } from "../../src/Paths/TextFilePath";
import { RunningScript } from "../../src/Script/RunningScript";
import { WorkerScript } from "../../src/Netscript/WorkerScript";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { generateNextPid } from "../../src/Netscript/Pid";
import { NetscriptFunctions } from "../../src/NetscriptFunctions";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function getOutputLines(): string[] {
  return Terminal.outputHistory.filter((entry): entry is Output => entry instanceof Output).map((entry) => entry.text);
}

function getLastLine(): string {
  const lines = getOutputLines();
  return lines[lines.length - 1] ?? "";
}

function getAllOutputText(): string {
  return getOutputLines().join("\n");
}

function spawnWorkerOnHome(filename: string, args: ScriptArg[] = [], threads = 1, ramPerThread = 2): RunningScript {
  const home = Player.getHomeComputer();
  const path = resolveScriptFilePath(filename);
  if (!path) {
    throw new Error(`Invalid script path: ${filename}`);
  }
  home.writeToScriptFile(path, "export async function main(ns) { await ns.sleep(60000); }");
  const scriptObj = home.scripts.get(path);
  if (!scriptObj) {
    throw new Error(`Expected script ${filename} on home`);
  }
  const rs = new RunningScript(scriptObj, ramPerThread, args);
  rs.threads = threads;
  const pid = generateNextPid();
  const ws = new WorkerScript(rs, pid, NetscriptFunctions);
  workerScripts.set(pid, ws);
  home.runScript(rs);
  return rs;
}

describe("Wave U19-B2 — Terminal Diagnostics, Manual Hacking & File/Log Inspection UX", () => {
  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    setupBasicTestingEnvironment();
    prestigeWorkerScripts();
    const home = Player.getHomeComputer();
    home.maxRam = 64;
    home.ramUsed = 0;
    Player.currentServer = SpecialServers.Home;
    Terminal.clear();
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    prestigeWorkerScripts();
    Player.currentServer = SpecialServers.Home;
    Terminal.clear();
    jest.restoreAllMocks();
  });

  test("U19B2-1: mem supports flag ordering & --threads, strictly validates flags/threads, does not mutate ramUsageEntries, guards non-finite RAM, and hints 'home' when missing remotely", () => {
    const home = Player.getHomeComputer();
    const scriptPath = resolveScriptFilePath("worker.js");
    if (!scriptPath) throw new Error("Invalid worker.js path");
    home.writeToScriptFile(scriptPath, "export async function main(ns) { await ns.hack('n00dles'); }");
    const script = home.scripts.get(scriptPath);
    if (!script) throw new Error("Expected worker.js on home");

    // 1. Prime cached RAM calculation, then freeze unsorted ramUsageEntries to prove mem() NEVER mutates it in place
    script.getRamUsage(home.scripts);
    const unsortedEntries = Object.freeze([
      { name: "hack", cost: 0.1, type: "fn" as const },
      { name: "grow", cost: 2.0, type: "fn" as const },
      { name: "base", cost: 1.6, type: "base" as const },
    ]);
    script.ramUsageEntries = unsortedEntries as unknown as typeof script.ramUsageEntries;
    const orderBefore = script.ramUsageEntries.map((e) => e.name);

    // Both `mem -t 4 worker.js` and `mem worker.js --threads 4` work cleanly without mutating ramUsageEntries
    Terminal.clear();
    expect(() => mem(["-t", 4, "worker.js"], home)).not.toThrow();
    expect(getAllOutputText()).toContain("to run for 4 thread(s)");
    expect(script.ramUsageEntries.map((e) => e.name)).toEqual(orderBefore);

    Terminal.clear();
    mem(["worker.js", "--threads", 3], home);
    expect(getAllOutputText()).toContain("to run for 3 thread(s)");

    // 2. Rejects unknown flags, duplicate flags, missing thread count, extra args, and booleans
    const badUsages: (string | number | boolean)[][] = [
      [],
      ["worker.js", "-x", 4],
      ["worker.js", "-t"],
      ["worker.js", "-t", 2, "-t", 4],
      ["worker.js", "-t", 2, "extra"],
      [true],
    ];
    for (const badArgs of badUsages) {
      Terminal.clear();
      mem(badArgs, home);
      expect(getLastLine()).toContain("Incorrect usage of mem command. Usage: mem [scriptname] [-t threads]");
    }

    // 3. Thread validation rejects 0, negatives, floats, trailing chars, booleans with factually accurate "at least 1"
    for (const badThreads of [0, -2, 2.5, "3abc", true]) {
      Terminal.clear();
      mem(["worker.js", "-t", badThreads], home);
      const err = getLastLine();
      expect(err).toContain("Invalid number of threads specified.");
      expect(err).toContain("at least 1");
      expect(err).not.toContain("greater than 1");
    }

    // 4. Non-finite RAM multiplication (e.g. huge singleRamUsage * huge threads) fails gracefully
    jest.spyOn(script, "getRamUsage").mockReturnValueOnce(Number.POSITIVE_INFINITY);
    Terminal.clear();
    mem(["worker.js"], home);
    expect(getLastLine()).toContain("Could not calculate ram usage");

    // 5. Missing script on remote server that exists on 'home' gives actionable 'home' hint while preserving prefix
    const remote = new Server({ hostname: "remote-mem-target", maxRam: 8, hasAdminRights: true });
    AddToAllServers(remote);
    Player.currentServer = remote.hostname;
    Terminal.clear();
    mem(["worker.js"], remote);
    const remoteErr = getLastLine();
    expect(remoteErr).toContain("mem failed. No such script exists!");
    expect(remoteErr).toContain("It exists on 'home' — run 'home' first, then 'mem worker.js'.");
  });

  test("U19B2-2: analyze fixes HacknetServer N/A money, guards non-finite hackingTime, enriches min/max/open-port context, and adds connect-first arg hint", async () => {
    jest.useFakeTimers();

    // 1. Passing hostname arg preserves legacy prefix and guides connect-first
    Terminal.clear();
    analyze(["n00dles"]);
    const argErr = getLastLine();
    expect(argErr).toContain("Incorrect usage of analyze command. Usage: analyze");
    expect(argErr).toContain("'home'");
    expect(argErr).toContain("connect n00dles");

    // 2. HacknetServer must display "Total money available on server: N/A" (NOT "$0.000")
    const hnet = new HacknetServer({ hostname: "hacknet-server-0", ip: "10.9.0.1" });
    AddToAllServers(hnet);
    Player.currentServer = hnet.hostname;
    Terminal.clear();
    const hnetAction = analyze([]);
    expect(hnetAction).toBeDefined();
    jest.advanceTimersByTime(1000);
    await hnetAction?.finished;
    const hnetLines = getOutputLines();
    expect(hnetLines).toContain("Total money available on server: N/A");
    expect(getAllOutputText()).not.toContain("$0.000");

    // 3. Normal server enriches min security, max money, open ports count, and guards non-finite hackingTime
    const target = new Server({
      hostname: "diag-target",
      ip: "10.9.0.2",
      maxRam: 16,
      requiredHackingSkill: 10,
      numOpenPortsRequired: 2,
      moneyMax: 500_000,
    });
    target.moneyAvailable = 100_000;
    target.minDifficulty = 5;
    target.hackDifficulty = 12;
    target.openPortCount = 1;
    AddToAllServers(target);
    Player.currentServer = target.hostname;

    jest.spyOn(HackingModule, "calculateHackingTime").mockReturnValueOnce(Number.POSITIVE_INFINITY);
    Terminal.clear();
    const targetAction = analyze([]);
    expect(targetAction).toBeDefined();
    jest.advanceTimersByTime(1000);
    await targetAction?.finished;

    const targetOut = getAllOutputText();
    expect(targetOut).toContain("Server security level:");
    expect(targetOut).toContain("(min:");
    expect(targetOut).toContain("Total money available on server:");
    expect(targetOut).toContain("(max:");
    expect(targetOut).toContain("Required number of open ports for NUKE: 2 (1/2 open)");
    expect(targetOut).toContain("Time to hack: N/A");
  });

  test("U19B2-3: grow checks requiredHackingSkill before admin rights (Darknet), guides args/own/ports, and displays max money on completion", async () => {
    jest.useFakeTimers();
    const home = Player.getHomeComputer();

    // 1. Passing target arg guides connect-first
    Terminal.clear();
    grow(["n00dles"], home);
    const argErr = getLastLine();
    expect(argErr).toContain("Incorrect usage of grow command. Usage: grow");
    expect(argErr).toContain("connect n00dles");

    // 2. Own machine preserves prefix and adds connect/scan hint
    Terminal.clear();
    grow([], home);
    const ownErr = getLastLine();
    expect(ownErr).toContain("Cannot grow your own machines!");
    expect(ownErr).toContain("connect <target>");

    // 3. Unauthenticated DarknetServer MUST print "Cannot grow this server." (NOT admin-rights/NUKE error!)
    const dnet = new DarknetServer();
    dnet.hostname = "dnet-grow-node";
    dnet.hasAdminRights = false;
    Terminal.clear();
    grow([], dnet);
    expect(getLastLine()).toBe("Cannot grow this server.");

    // 4. Unrooted normal server explains exact open ports + NUKE.exe
    const target = new Server({
      hostname: "grow-target",
      ip: "10.9.0.3",
      numOpenPortsRequired: 2,
      requiredHackingSkill: 1,
      moneyMax: 100_000,
    });
    target.openPortCount = 1;
    target.hasAdminRights = false;
    target.moneyAvailable = 25_000;
    Terminal.clear();
    grow([], target);
    const noRootErr = getLastLine();
    expect(noRootErr).toContain("You do not have admin rights");
    expect(noRootErr).toContain("1/2 ports open");
    expect(noRootErr).toContain("run NUKE.exe");

    // 5. Rooted normal server prints "(max: $...)" upon completion
    target.hasAdminRights = true;
    Terminal.clear();
    const growAction = grow([], target);
    expect(growAction).toBeDefined();
    jest.runAllTimers();
    await growAction?.finished;
    expect(getAllOutputText()).toContain("(max:");
  });

  test("U19B2-4: weaken checks requiredHackingSkill before admin rights (Darknet) and gives consistent args/own/ports recovery hints", () => {
    const home = Player.getHomeComputer();

    Terminal.clear();
    weaken(["n00dles"], home);
    const argErr = getLastLine();
    expect(argErr).toContain("Incorrect usage of weaken command. Usage: weaken");
    expect(argErr).toContain("connect n00dles");

    Terminal.clear();
    weaken([], home);
    const ownErr = getLastLine();
    expect(ownErr).toContain("Cannot weaken your own machines!");
    expect(ownErr).toContain("connect <target>");

    // Unauthenticated DarknetServer MUST print "Cannot weaken this server." (NOT admin-rights/NUKE error!)
    const dnet = new DarknetServer();
    dnet.hostname = "dnet-weaken-node";
    dnet.hasAdminRights = false;
    Terminal.clear();
    weaken([], dnet);
    expect(getLastLine()).toBe("Cannot weaken this server.");

    const target = new Server({
      hostname: "weaken-target",
      ip: "10.9.0.4",
      numOpenPortsRequired: 3,
      requiredHackingSkill: 1,
    });
    target.openPortCount = 1;
    target.hasAdminRights = false;
    Terminal.clear();
    weaken([], target);
    const noRootErr = getLastLine();
    expect(noRootErr).toContain("You do not have admin rights");
    expect(noRootErr).toContain("1/3 ports open");
    expect(noRootErr).toContain("run NUKE.exe");
  });

  test("U19B2-5: cat rejects booleans, preserves Darknet auth/freeze precedence without 'home' leaks, and hints 'home' vs 'ls' for missing files", () => {
    const home = Player.getHomeComputer();
    home.writeToContentFile("notes.txt" as TextFilePath, "hello home");
    home.messages.push(MessageFilename.CyberSecTest, LiteratureName.HackersStartingHandbook);

    // 1. Boolean argument reports usage error
    Terminal.clear();
    cat([true], home);
    expect(getLastLine()).toContain("Incorrect usage of cat command. Usage: cat [file]");

    // 2. Unauthenticated & frozen Darknet servers stay strictly blocked WITHOUT hinting 'home'
    const dnet = new DarknetServer();
    dnet.hostname = "dnet-cat-node";
    dnet.maxRam = 16;
    dnet.hasAdminRights = false;
    Terminal.clear();
    cat(["notes.txt"], dnet);
    expect(getLastLine()).toContain("Authenticate with it first");
    expect(getLastLine()).not.toContain("home");

    dnet.hasAdminRights = true;
    dnet.maxRam = 0;
    Terminal.clear();
    cat(["notes.txt"], dnet);
    expect(getLastLine()).toContain("frozen or offline");
    expect(getLastLine()).not.toContain("home");

    // 3. Missing content/.msg/.lit on a non-home server hints 'home' when present on home, and 'ls' when absent
    const remote = new Server({ hostname: "remote-box", maxRam: 8, hasAdminRights: true });
    Terminal.clear();
    cat(["notes.txt"], remote);
    const homeTextHint = getLastLine();
    expect(homeTextHint).toContain("No file at path notes.txt");
    expect(homeTextHint).toContain("It exists on 'home' — run 'home' first, then 'cat notes.txt'.");

    Terminal.clear();
    cat([MessageFilename.CyberSecTest], remote);
    expect(getLastLine()).toContain(
      `It exists on 'home' — run 'home' first, then 'cat ${MessageFilename.CyberSecTest}'.`,
    );

    Terminal.clear();
    cat([LiteratureName.HackersStartingHandbook], remote);
    expect(getLastLine()).toContain(
      `It exists on 'home' — run 'home' first, then 'cat ${LiteratureName.HackersStartingHandbook}'.`,
    );

    Terminal.clear();
    cat(["missing.txt"], remote);
    const lsHint = getLastLine();
    expect(lsHint).toContain("No file at path missing.txt");
    expect(lsHint).toContain("on 'remote-box'. Run 'ls' to check files here.");
  });

  test("U19B2-6: check fixes stray ')' typo, rejects booleans, lists up to 3 running instances on arg mismatch, and preserves displayLog on match", () => {
    const home = Player.getHomeComputer();

    // 1. Boolean first arg reports usage error
    Terminal.clear();
    check([true], home);
    expect(getLastLine()).toContain("Incorrect number of arguments. Usage: check [script]");

    // 2. Invalid extension has NO stray trailing ')'
    Terminal.clear();
    check(["notes.txt"], home);
    const extErr = getLastLine();
    expect(extErr).toContain("check: File extension must be one of ");
    expect(extErr.endsWith(")")).toBe(false);

    // 3. Arg mismatch when 4 instances of worker.js are running lists up to 3 + (+1 more) + recovery hint
    const rs1 = spawnWorkerOnHome("worker.js", ["n00dles"]);
    const rs2 = spawnWorkerOnHome("worker.js", ["foodnstuff"]);
    const rs3 = spawnWorkerOnHome("worker.js", ["joesguns"]);
    const rs4 = spawnWorkerOnHome("worker.js", ["sigma-cosmetics"]);

    Terminal.clear();
    check(["worker.js"], home);
    const mismatchErr = getLastLine();
    expect(mismatchErr).toContain("No script named worker.js is running on the server");
    expect(mismatchErr).toContain(`PID ${rs1.pid} (args: n00dles)`);
    expect(mismatchErr).toContain(`PID ${rs2.pid} (args: foodnstuff)`);
    expect(mismatchErr).toContain(`PID ${rs3.pid} (args: joesguns)`);
    expect(mismatchErr).not.toContain(`PID ${rs4.pid}`);
    expect(mismatchErr).toContain("(+1 more)");
    expect(mismatchErr).toContain("Use 'check worker.js <args>', 'tail <pid>', or 'ps'.");

    // 4. Exact match invokes displayLog() cleanly
    const displayLogSpy = jest.spyOn(rs1, "displayLog").mockImplementation(() => {});
    check(["worker.js", "n00dles"], home);
    expect(displayLogSpy).toHaveBeenCalledTimes(1);
  });
});
