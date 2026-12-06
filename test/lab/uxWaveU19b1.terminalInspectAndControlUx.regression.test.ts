import { jest } from "@jest/globals";
import { CompletedProgramName } from "@enums";
import type { ScriptArg } from "@nsdefs";
import { Player } from "@player";
import { AddToAllServers, connectServers } from "../../src/Server/AllServers";
import { Server } from "../../src/Server/Server";
import { DarknetServer } from "../../src/Server/DarknetServer";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Terminal } from "../../src/Terminal";
import { Link, Output } from "../../src/Terminal/OutputTypes";
import { scananalyze } from "../../src/Terminal/commands/scananalyze";
import { free } from "../../src/Terminal/commands/free";
import { ps } from "../../src/Terminal/commands/ps";
import { top } from "../../src/Terminal/commands/top";
import { tail } from "../../src/Terminal/commands/tail";
import { kill } from "../../src/Terminal/commands/kill";
import { resolveScriptFilePath } from "../../src/Paths/ScriptFilePath";
import { RunningScript } from "../../src/Script/RunningScript";
import { WorkerScript } from "../../src/Netscript/WorkerScript";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { generateNextPid } from "../../src/Netscript/Pid";
import { NetscriptFunctions } from "../../src/NetscriptFunctions";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { LogBoxEvents } from "../../src/ui/React/LogBoxManager";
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
  return Terminal.outputHistory
    .map((entry) => {
      if (entry instanceof Output) return entry.text;
      if (entry instanceof Link) return `${entry.prefix}${entry.text}`;
      return "";
    })
    .filter(Boolean)
    .join("\n");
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
  home.updateRamUsed(home.ramUsed + ramPerThread * threads);
  return rs;
}

describe("Wave U19-B1 — Early/Mid-Game Terminal Inspection & Script Control UX", () => {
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
    prestigeWorkerScripts();
    Terminal.clear();
    jest.restoreAllMocks();
  });

  test("U19B1-1: scan-analyze supports [depth] [-a] in any order, validates strictly, preserves BFS/AutoLink/Darknet rules, and guides Deepscan upgrades", () => {
    const home = Player.getHomeComputer();
    const pserv = new Server({ hostname: "pserv-0", maxRam: 16, purchasedByPlayer: true, hasAdminRights: true });
    const hop1 = new Server({ hostname: "hop-1", maxRam: 8, hasAdminRights: true });
    const hop2 = new Server({ hostname: "hop-2", maxRam: 16, hasAdminRights: false });
    const dnetRooted = new DarknetServer();
    dnetRooted.hostname = "dnet-rooted";
    dnetRooted.hasAdminRights = true;
    const dnetUnrooted = new DarknetServer();
    dnetUnrooted.hostname = "dnet-unrooted";
    dnetUnrooted.hasAdminRights = false;

    for (const s of [pserv, hop1, hop2, dnetRooted, dnetUnrooted]) {
      AddToAllServers(s);
    }
    connectServers(home, pserv);
    connectServers(home, hop1);
    connectServers(hop1, hop2);
    connectServers(home, dnetRooted);
    connectServers(home, dnetUnrooted);

    // 1. Default `scan-analyze` (depth 1, all=false) hides purchased & non-darkweb Darknet servers
    Terminal.clear();
    scananalyze([]);
    const defaultOut = getAllOutputText();
    expect(defaultOut).toContain("hop-1");
    expect(defaultOut).not.toContain("hop-2");
    expect(defaultOut).not.toContain("pserv-0");
    expect(defaultOut).not.toContain("dnet-rooted");
    expect(defaultOut).not.toContain("dnet-unrooted");

    // 2. `scan-analyze -a` (depth 1, all=true) reveals pserv-0 & rooted Darknet, still hides unrooted Darknet & hop-2
    Terminal.clear();
    scananalyze(["-a"]);
    const allDepth1Out = getAllOutputText();
    expect(allDepth1Out).toContain("pserv-0");
    expect(allDepth1Out).toContain("dnet-rooted");
    expect(allDepth1Out).not.toContain("dnet-unrooted");
    expect(allDepth1Out).not.toContain("hop-2");

    // 3. Both `scan-analyze 2 -a` and `scan-analyze -a 2` reveal hop-2 + pserv-0 + dnet-rooted
    for (const order of [
      [2, "-a"],
      ["-a", 2],
    ]) {
      Terminal.clear();
      scananalyze(order);
      const out = getAllOutputText();
      expect(out).toContain("hop-2");
      expect(out).toContain("pserv-0");
      expect(out).toContain("dnet-rooted");
      expect(out).not.toContain("dnet-unrooted");
    }

    // 4. Depth 0 works cleanly (shows only current server)
    Terminal.clear();
    scananalyze([0]);
    const depth0Out = getAllOutputText();
    expect(depth0Out).toContain(SpecialServers.Home);
    expect(depth0Out).not.toContain("hop-1");

    // 5. Strict validation rejects floats, trailing chars, negatives, booleans, duplicate/unknown flags, extra args
    const invalidInputs: (string | number | boolean)[][] = [
      [2.5],
      ["3abc"],
      [-1],
      [true],
      ["-a", "-a"],
      [2, 3],
      [2, "-x"],
      ["-x"],
      [1, "-a", "extra"],
    ];
    for (const badArgs of invalidInputs) {
      Terminal.clear();
      scananalyze(badArgs);
      expect(getLastLine()).toContain("Usage: scan-analyze [depth] [-a]");
    }

    // 6. Depth cap errors preserve exact prefixes and include BN1 Deepscan guidance
    home.programs = [];
    Terminal.clear();
    scananalyze([4]);
    const cap3 = getLastLine();
    expect(cap3).toContain("You cannot scan-analyze with that high of a depth. Maximum depth is 3");
    expect(cap3).toContain("DeepscanV1.exe (depth 5)");
    expect(cap3).toContain("DeepscanV2.exe (depth 10)");
    expect(cap3).toContain("'Create Program'");
    expect(cap3).toContain("TOR 'buy -l'");

    home.pushProgram(CompletedProgramName.deepScan1);
    Terminal.clear();
    scananalyze([6]);
    const cap5 = getLastLine();
    expect(cap5).toContain("You cannot scan-analyze with that high of a depth. Maximum depth is 5");
    expect(cap5).toContain("DeepscanV2.exe (depth 10)");
    expect(cap5).toContain("TOR 'buy -l'");

    home.pushProgram(CompletedProgramName.deepScan2);
    Terminal.clear();
    scananalyze([11]);
    expect(getLastLine()).toContain("You cannot scan-analyze with that high of a depth. Maximum depth is 10");
  });

  test("U19B1-2: free guards 0GB / NaN / over-allocated RAM cleanly and guides connect-first when args are passed", () => {
    const home = Player.getHomeComputer();

    // 1. Normal server RAM output
    home.maxRam = 64;
    home.ramUsed = 16;
    Terminal.clear();
    free([], home);
    const normalOut = getAllOutputText();
    expect(normalOut).toContain("64.00GB");
    expect(normalOut).toContain("16.00GB (25.00%)");
    expect(normalOut).toContain("48.00GB");

    // 2. 0GB server (like CSEC): no NaN, no percent suffix
    const zeroRamServer = new Server({ hostname: "CSEC", maxRam: 0 });
    zeroRamServer.ramUsed = 0;
    Terminal.clear();
    free([], zeroRamServer);
    const zeroOut = getAllOutputText();
    expect(zeroOut).not.toContain("NaN");
    expect(zeroOut).not.toContain("%");
    expect(zeroOut).toContain("0.00GB");

    // 3. Over-allocated / NaN RAM: Available clamped to 0.00GB, no negative or NaN values
    home.maxRam = 8;
    home.ramUsed = 10;
    Terminal.clear();
    free([], home);
    const overOut = getAllOutputText();
    expect(overOut).not.toContain("-");
    expect(overOut).toContain("Available:");
    expect(overOut).toContain("0.00GB");

    home.maxRam = Number.NaN;
    home.ramUsed = Number.NaN;
    Terminal.clear();
    free([], home);
    expect(getAllOutputText()).not.toContain("NaN");

    // 4. Passing hostname arg preserves legacy prefix and guides connect-first
    Terminal.clear();
    free(["n00dles"], home);
    const singleArgErr = getLastLine();
    expect(singleArgErr).toContain("Incorrect usage of free command. Usage: free");
    expect(singleArgErr).toContain("'home'");
    expect(singleArgErr).toContain("connect n00dles");

    Terminal.clear();
    free(["n00dles", "extra"], home);
    expect(getLastLine()).toContain("connect <hostname>");
  });

  test("U19B1-3: ps rejects unexpected positional args with -g tip, prints clear empty states, and preserves exact matching format", () => {
    const home = Player.getHomeComputer();

    // 1. Empty server prints clear message
    Terminal.clear();
    ps([], home);
    expect(getLastLine()).toBe("No scripts are currently running on 'home'.");

    // 2. Positional argument prints usage error + -g tip
    Terminal.clear();
    ps(["worker.js"], home);
    const posErr = getLastLine();
    expect(posErr).toContain("Incorrect usage of ps command. Unexpected argument(s): worker.js.");
    expect(posErr).toContain("Usage: ps [-g, --grep pattern]");
    expect(posErr).toContain("Tip: use 'ps -g worker.js' to filter by script name.");

    // 3. Running script preserves exact output format verbatim
    const rs = spawnWorkerOnHome("worker.js", ["n00dles", 4], 2);
    Terminal.clear();
    ps([], home);
    expect(getLastLine()).toBe(`(PID - ${rs.pid}) worker.js n00dles 4`);

    // 4. -g match works and -g miss prints server + pattern empty message
    Terminal.clear();
    ps(["-g", "work"], home);
    expect(getLastLine()).toBe(`(PID - ${rs.pid}) worker.js n00dles 4`);

    Terminal.clear();
    ps(["-g", "missing-pattern"], home);
    expect(getLastLine()).toBe("No running scripts on 'home' matched 'missing-pattern'.");
  });

  test("U19B1-4: top prints empty state when idle, enforces >= 1 space between wide columns, and guides connect-first on args", () => {
    const home = Player.getHomeComputer();

    // 1. Idle server prints message instead of bare header
    Terminal.clear();
    top([], home);
    expect(getAllOutputText()).toBe(
      `Bitburner v${
        Terminal.outputHistory[0] instanceof Output ? Terminal.outputHistory[0].text.slice("Bitburner v".length) : ""
      }\nNo scripts are currently running on 'home'.`,
    );
    expect(getAllOutputText()).not.toContain("RAM Usage");

    // 2. Passing hostname arg preserves prefix and guides connect-first
    Terminal.clear();
    top(["n00dles"], home);
    const argErr = getLastLine();
    expect(argErr).toContain("Incorrect usage of top command. Usage: top");
    expect(argErr).toContain("'home'");
    expect(argErr).toContain("connect n00dles");

    // 3. Filename >= 40 chars + huge PID/threads still keep >= 1 space between columns
    const longName = "very/deeply/nested/directory/long-hacking-worker-script.js";
    expect(longName.length).toBeGreaterThan(40);
    const rs = spawnWorkerOnHome(longName, [], 1_234_567_890_123_456);
    rs.pid = 12_345_678_901;

    Terminal.clear();
    top([], home);
    const lines = getOutputLines();
    const row = lines[lines.length - 1];
    expect(row).toContain(`${longName} ${rs.pid} ${rs.threads} `);
  });

  test("U19B1-5: tail rejects boolean arg, lists up to 3 running instances on arg mismatch, and adds ps hint on missing PID", () => {
    const home = Player.getHomeComputer();
    const logBoxSpy = jest.spyOn(LogBoxEvents, "emit").mockImplementation(() => {});

    // 1. Boolean first arg reports usage error instead of silent no-op
    Terminal.clear();
    tail([true], home);
    expect(getLastLine()).toContain("Incorrect number of arguments. Usage: tail [pid] or tail [scriptname]");

    // 2. Missing PID preserves prefix and appends ps hint
    Terminal.clear();
    tail([999999], home);
    const missingPid = getLastLine();
    expect(missingPid).toContain("No script with PID 999999 is running");
    expect(missingPid).toContain("Run 'ps' to see active PIDs.");

    // 3. Arg mismatch when 4 instances of worker.js ARE running lists up to 3 instances + (+1 more)
    const rs1 = spawnWorkerOnHome("worker.js", ["n00dles"]);
    const rs2 = spawnWorkerOnHome("worker.js", ["foodnstuff"]);
    const rs3 = spawnWorkerOnHome("worker.js", ["joesguns"]);
    const rs4 = spawnWorkerOnHome("worker.js", ["sigma-cosmetics"]);

    Terminal.clear();
    tail(["worker.js"], home);
    const mismatchErr = getLastLine();
    expect(mismatchErr).toContain("No script named worker.js with args [] is running");
    expect(mismatchErr).toContain("Running instances of 'worker.js':");
    expect(mismatchErr).toContain(`PID ${rs1.pid} (args: n00dles)`);
    expect(mismatchErr).toContain(`PID ${rs2.pid} (args: foodnstuff)`);
    expect(mismatchErr).toContain(`PID ${rs3.pid} (args: joesguns)`);
    expect(mismatchErr).not.toContain(`PID ${rs4.pid}`);
    expect(mismatchErr).toContain("(+1 more)");
    expect(mismatchErr).toContain("Use 'tail <pid>', 'tail worker.js <args>', or 'ps'.");

    // 4. Exact matching script+args still opens LogBox cleanly
    tail(["worker.js", "n00dles"], home);
    expect(logBoxSpy).toHaveBeenCalledWith(rs1);
  });

  test("U19B1-6: kill lists up to 3 running instances on arg mismatch, appends ps hint on missing PID, and preserves exact kill behavior", () => {
    const home = Player.getHomeComputer();

    // 1. Missing PID preserves prefix and appends ps hint
    Terminal.clear();
    kill([888888], home);
    const missingPid = getLastLine();
    expect(missingPid).toContain("Failed to kill script with PID 888888. No such script is running");
    expect(missingPid).toContain("Run 'ps' to see active PIDs.");

    // 2. Arg mismatch when 4 instances of worker.js ARE running lists up to 3 + (+1 more)
    const rs1 = spawnWorkerOnHome("worker.js", ["n00dles"]);
    const rs2 = spawnWorkerOnHome("worker.js", ["foodnstuff"]);
    const rs3 = spawnWorkerOnHome("worker.js", ["joesguns"]);
    const rs4 = spawnWorkerOnHome("worker.js", ["sigma-cosmetics"]);

    Terminal.clear();
    kill(["worker.js"], home);
    const mismatchErr = getLastLine();
    expect(mismatchErr).toContain("No such script is running. Nothing to kill");
    expect(mismatchErr).toContain("Running instances of 'worker.js' on 'home':");
    expect(mismatchErr).toContain(`PID ${rs1.pid} (args: n00dles)`);
    expect(mismatchErr).toContain(`PID ${rs2.pid} (args: foodnstuff)`);
    expect(mismatchErr).toContain(`PID ${rs3.pid} (args: joesguns)`);
    expect(mismatchErr).not.toContain(`PID ${rs4.pid}`);
    expect(mismatchErr).toContain("(+1 more)");
    expect(mismatchErr).toContain("Use 'kill <pid>', 'kill worker.js <args>', or 'ps'.");

    // 3. Exact matching script+args kills only matching instance; PID kill kills by PID
    Terminal.clear();
    kill(["worker.js", "n00dles"], home);
    expect(workerScripts.has(rs1.pid)).toBe(false);
    expect(workerScripts.has(rs2.pid)).toBe(true);

    Terminal.clear();
    kill([rs2.pid], home);
    expect(workerScripts.has(rs2.pid)).toBe(false);
    expect(getLastLine()).toBe(`Killing script with PID ${rs2.pid}`);
  });
});
