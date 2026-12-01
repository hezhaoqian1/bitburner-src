import { Player } from "@player";
import { Aliases, GlobalAliases, parseAliasDeclaration, substituteAliases } from "../../src/Alias";
import { clearDarknet, initDarkwebServer, populateDarknet } from "../../src/DarkNet/api/DarknetEngineApi";
import { addSessionToServer } from "../../src/DarkNet/api/DarknetNetscriptApi";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { GetAllServers, GetReachableServer, GetServer } from "../../src/Server/AllServers";
import { DarknetServer } from "../../src/Server/DarknetServer";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Terminal } from "../../src/Terminal";
import { ps } from "../../src/Terminal/commands/ps";
import { runScript } from "../../src/Terminal/commands/runScript";
import { scp } from "../../src/Terminal/commands/scp";
import { CompletedProgramName } from "@enums";
import type { ScriptFilePath } from "../../src/Paths/ScriptFilePath";
import { fixDoImportIssue, getNS, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function getNonDarkwebDarknetServer(): DarknetServer {
  for (const s of GetAllServers(true)) {
    if (
      s instanceof DarknetServer &&
      s.hostname !== SpecialServers.DarkWeb &&
      !s.isStationary &&
      s.maxRam > 0 &&
      s.serversOnNetwork.length > 0 &&
      GetReachableServer(s.hostname) === s
    ) {
      return s;
    }
  }
  throw new Error("Expected at least one reachable non-darkweb online DarknetServer");
}

describe("Wave Q10-D: Alias Expansion DoS, Darknet scp/rm/mv Auth Bypass, Terminal ps/run & growthAnalyzeSecurity", () => {
  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    prestigeWorkerScripts();
    cancelAllPendingSpawns();
    setupBasicTestingEnvironment();
    Aliases.clear();
    GlobalAliases.clear();
    clearDarknet();
    Terminal.clear();
  });

  afterEach(() => {
    Aliases.clear();
    GlobalAliases.clear();
    clearDarknet();
    prestigeWorkerScripts();
    cancelAllPendingSpawns();
    jest.restoreAllMocks();
  });

  test("Q10-10: substituteAliases bounds exponential global alias DAG expansion and deep chains instead of blowing up", () => {
    // 24-level doubling DAG = 2^24 = 16,777,216 'ls' tokens if unbounded
    for (let i = 0; i < 24; i++) {
      parseAliasDeclaration(`a${i}=a${i + 1} a${i + 1}`, true);
    }
    parseAliasDeclaration("a24=ls", true);

    const start = Date.now();
    const expanded = substituteAliases("a0");
    const elapsedMs = Date.now() - start;

    expect(elapsedMs).toBeLessThan(1000);
    expect(expanded.length).toBeLessThanOrEqual(8192);

    // 25-level linear local alias chain stops cleanly at MAX_ALIAS_DEPTH without infinite growth
    Aliases.clear();
    GlobalAliases.clear();
    for (let i = 0; i < 25; i++) {
      parseAliasDeclaration(`l${i}=l${i + 1}`);
    }
    parseAliasDeclaration("l25=ls");
    expect(substituteAliases("l0")).toBe("l20");
  });

  test("Q10-11: Terminal scp and Netscript scp(source)/rm/mv enforce Darknet authentication and session checks", () => {
    const home = Player.getHomeComputer();
    home.pushProgram(CompletedProgramName.darkscape);
    initDarkwebServer();
    populateDarknet();

    const dnet = getNonDarkwebDarknetServer();
    dnet.hasAdminRights = false;
    dnet.writeToContentFile("secret.txt", "classified");
    home.writeToContentFile("payload.js", "export async function main(ns) {}");

    const errorSpy = jest.spyOn(Terminal, "error").mockImplementation(() => undefined);

    // 1. Terminal scp to an unauthenticated Darknet server must be rejected
    scp(["payload.js", dnet.hostname], home);
    expect(dnet.getContentFile("payload.js")).toBeNull();
    expect(errorSpy).toHaveBeenCalled();

    // 2. Terminal scp FROM an unauthenticated Darknet server must be rejected
    errorSpy.mockClear();
    scp(["secret.txt", SpecialServers.Home], dnet);
    expect(home.getContentFile("secret.txt")).toBeNull();
    expect(errorSpy).toHaveBeenCalled();

    // 3. Netscript ns.scp(source = dnet), ns.rm(dnet), ns.mv(dnet) must all fail without auth/session
    const ns = getNS();
    expect(ns.scp("secret.txt", SpecialServers.Home, dnet.hostname)).toBe(false);
    expect(home.getContentFile("secret.txt")).toBeNull();

    expect(ns.rm("secret.txt", dnet.hostname)).toBe(false);
    expect(dnet.getContentFile("secret.txt")).not.toBeNull();

    ns.mv(dnet.hostname, "secret.txt", "renamed.txt");
    expect(dnet.getContentFile("secret.txt")).not.toBeNull();
    expect(dnet.getContentFile("renamed.txt")).toBeNull();

    // 4. Even with admin rights, Netscript scp(source)/rm/mv from home must require a session
    dnet.hasAdminRights = true;
    expect(ns.scp("secret.txt", SpecialServers.Home, dnet.hostname)).toBe(false);
    expect(ns.rm("secret.txt", dnet.hostname)).toBe(false);
    ns.mv(dnet.hostname, "secret.txt", "renamed.txt");
    expect(dnet.getContentFile("renamed.txt")).toBeNull();

    // 5. Once authenticated WITH a session, Netscript scp(source), mv, and rm succeed cleanly
    addSessionToServer(dnet, Number(ns.pid));
    expect(ns.scp("secret.txt", SpecialServers.Home, dnet.hostname)).toBe(true);
    expect(home.getContentFile("secret.txt")?.content).toBe("classified");

    ns.mv(dnet.hostname, "secret.txt", "renamed.txt");
    expect(dnet.getContentFile("secret.txt")).toBeNull();
    expect(dnet.getContentFile("renamed.txt")?.content).toBe("classified");

    expect(ns.rm("renamed.txt", dnet.hostname)).toBe(true);
    expect(dnet.getContentFile("renamed.txt")).toBeNull();

    // 6. Terminal scp to an authenticated Darknet server works cleanly
    errorSpy.mockClear();
    scp(["payload.js", dnet.hostname], home);
    expect(dnet.getContentFile("payload.js")).not.toBeNull();
    expect(errorSpy).not.toHaveBeenCalled();
  });

  test("Q10-12: ps -g invalid regex, run --ram-override Infinity, and ns.growthAnalyzeSecurity invalid cores are safely rejected", () => {
    const home = Player.getHomeComputer();
    const errorSpy = jest.spyOn(Terminal, "error").mockImplementation(() => undefined);

    // 1. ps -g "(" must print a clean Terminal error instead of throwing SyntaxError
    expect(() => ps(["-g", "("], home)).not.toThrow();
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("Invalid regular expression"));

    // 2. run --ram-override Infinity must be rejected as an invalid ram override
    errorSpy.mockClear();
    home.writeToContentFile("dummy.js", "export async function main(ns) {}");
    runScript("dummy.js" as ScriptFilePath, ["--ram-override", "Infinity"], home);
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("Invalid ram override"));

    // 3. ns.growthAnalyzeSecurity must reject NaN, 0, negative, and non-integer cores
    const n00dles = GetServer("n00dles");
    expect(n00dles).not.toBeNull();
    const ns = getNS();
    expect(() => ns.growthAnalyzeSecurity(10, "n00dles", Number.NaN)).toThrow();
    expect(() => ns.growthAnalyzeSecurity(10, "n00dles", 0)).toThrow();
    expect(() => ns.growthAnalyzeSecurity(10, "n00dles", -2)).toThrow();
    expect(() => ns.growthAnalyzeSecurity(10, "n00dles", 1.5)).toThrow();

    // Valid cores still works identically
    const sec = ns.growthAnalyzeSecurity(10, "n00dles", 1);
    expect(Number.isFinite(sec) && sec >= 0).toBe(true);
  });
});
