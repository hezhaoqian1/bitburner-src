import { Player } from "@player";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { prestigeDarknetState } from "../../src/DarkNet/models/DarknetStateStore";
import { resolveScriptFilePath } from "../../src/Paths/ScriptFilePath";
import { DarknetServer } from "../../src/Server/DarknetServer";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Terminal } from "../../src/Terminal";
import { Output } from "../../src/Terminal/OutputTypes";
import { mem } from "../../src/Terminal/commands/mem";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function getOutputLines(): string[] {
  return Terminal.outputHistory.filter((entry): entry is Output => entry instanceof Output).map((entry) => entry.text);
}

function getAllOutputText(): string {
  return getOutputLines().join("\n");
}

function createDarknetNode(hostname: string, hasAdminRights: boolean, maxRam: number): DarknetServer {
  const node = new DarknetServer();
  node.hostname = hostname;
  node.hasAdminRights = hasAdminRights;
  node.maxRam = maxRam;
  const secretPath = resolveScriptFilePath("secret.js");
  if (!secretPath) {
    throw new Error("Expected valid secret.js path");
  }
  node.writeToScriptFile(
    secretPath,
    "export async function main(ns) { await ns.hack('n00dles'); await ns.grow('n00dles'); }",
  );
  return node;
}

describe("Wave Q-Audit-5G — mem Command Darknet Auth & Frozen/Offline Access Guard", () => {
  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    setupBasicTestingEnvironment();
    prestigeDarknetState(true);
    const home = Player.getHomeComputer();
    home.maxRam = 64;
    home.ramUsed = 0;
    const missingOnRemoteButOnHome = resolveScriptFilePath("missing.js");
    if (!missingOnRemoteButOnHome) {
      throw new Error("Expected valid missing.js path");
    }
    home.writeToScriptFile(missingOnRemoteButOnHome, "export async function main(ns) { await ns.sleep(1000); }");
    Player.currentServer = SpecialServers.Home;
    Terminal.clear();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    clearDarknet();
    prestigeDarknetState(true);
    Player.currentServer = SpecialServers.Home;
    Terminal.clear();
  });

  test("unauthenticated non-darkweb DarknetServer blocks mem secret.js, mem secret.js -t 4, and mem missing.js with zero existence/RAM/API/'home' leaks", () => {
    const dnet = createDarknetNode("dnet-unauth-node", false, 64);
    const scriptsGetSpy = jest.spyOn(dnet.scripts, "get");

    for (const args of [["secret.js"], ["secret.js", "-t", 4], ["missing.js"]] as (string | number | boolean)[][]) {
      Terminal.clear();
      mem(args, dnet);
      const output = getAllOutputText();
      expect(output).toContain(`You do not have admin rights on Darknet server '${dnet.hostname}'.`);
      expect(output).toContain("Authenticate with it first.");
      expect(output).not.toContain("GB");
      expect(output).not.toContain("hack");
      expect(output).not.toContain("grow");
      expect(output).not.toContain("No such script exists");
      expect(output).not.toContain("home");
    }

    expect(scriptsGetSpy).not.toHaveBeenCalled();
  });

  test("frozen/offline non-darkweb DarknetServer (maxRam = 0 and maxRam = NaN) blocks mem secret.js and mem missing.js with zero existence/RAM/API/'home' leaks", () => {
    for (const badMaxRam of [0, Number.NaN]) {
      const dnet = createDarknetNode(`dnet-frozen-${String(badMaxRam)}`, true, badMaxRam);
      const scriptsGetSpy = jest.spyOn(dnet.scripts, "get");

      for (const args of [["secret.js"], ["missing.js"]] as (string | number | boolean)[][]) {
        Terminal.clear();
        mem(args, dnet);
        const output = getAllOutputText();
        expect(output).toContain("frozen or offline");
        expect(output).toContain(dnet.hostname);
        expect(output).not.toContain("GB");
        expect(output).not.toContain("hack");
        expect(output).not.toContain("grow");
        expect(output).not.toContain("No such script exists");
        expect(output).not.toContain("home");
      }

      expect(scriptsGetSpy).not.toHaveBeenCalled();
    }
  });

  test("authenticated online DarknetServer and darkweb allow mem script inspection normally, and no-arg mem returns usage cleanly", () => {
    // 1. Authenticated online DarknetServer
    const onlineDnet = createDarknetNode("dnet-online-auth", true, 64);
    Terminal.clear();
    mem(["secret.js"], onlineDnet);
    const authOut = getAllOutputText();
    expect(authOut).toContain("This script requires");
    expect(authOut).toContain("to run for 1 thread(s)");
    expect(authOut).toContain("hack");
    expect(authOut).toContain("grow");

    // 2. SpecialServers.DarkWeb (exempted even without hasAdminRights, matching cat.ts)
    const darkweb = createDarknetNode(SpecialServers.DarkWeb, false, 16);
    Terminal.clear();
    mem(["secret.js", "-t", 2], darkweb);
    const dwOut = getAllOutputText();
    expect(dwOut).toContain("This script requires");
    expect(dwOut).toContain("to run for 2 thread(s)");
    expect(dwOut).toContain("hack");

    // 3. No-arg mem reports usage error cleanly with zero NaN or info leak on both unauth & online Darknet servers
    for (const srv of [createDarknetNode("dnet-noarg-unauth", false, 0), onlineDnet]) {
      Terminal.clear();
      mem([], srv);
      const noArgOut = getAllOutputText();
      expect(noArgOut).toContain("Incorrect usage of mem command. Usage: mem [scriptname] [-t threads]");
      expect(noArgOut).not.toContain("NaN");
      expect(noArgOut).not.toContain("secret.js");
    }
  });
});
