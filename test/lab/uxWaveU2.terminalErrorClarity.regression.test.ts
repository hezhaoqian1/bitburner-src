import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { TTheme } from "../../src/Themes/ui/Theme";
import { Player } from "@player";
import { CompletedProgramName } from "@enums";
import { Terminal } from "../../src/Terminal";
import { connect } from "../../src/Terminal/commands/connect";
import { backdoor } from "../../src/Terminal/commands/backdoor";
import { hack } from "../../src/Terminal/commands/hack";
import { buy } from "../../src/Terminal/commands/buy";
import { scp } from "../../src/Terminal/commands/scp";
import { runScript } from "../../src/Terminal/commands/runScript";
import { Programs } from "../../src/Programs/Programs";
import { purchaseTorRouter } from "../../src/Locations/ui/TorButton";
import { AlertEvents } from "../../src/ui/React/AlertManager";
import { AddToAllServers, GetServerOrThrow, connectServers } from "../../src/Server/AllServers";
import { Server } from "../../src/Server/Server";
import { DarknetServer } from "../../src/Server/DarknetServer";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { resolveScriptFilePath } from "../../src/Paths/ScriptFilePath";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function getLastTerminalText(): string {
  const last = Terminal.outputHistory[Terminal.outputHistory.length - 1];
  if (!last) return "";
  if ("text" in last) return last.text;
  return "";
}

function getAllTerminalText(): string {
  return Terminal.outputHistory
    .map((entry) => ("text" in entry ? entry.text : ""))
    .filter(Boolean)
    .join("\n");
}

function withTheme(node: React.ReactElement): React.ReactElement {
  return React.createElement(TTheme, null, node);
}

describe("Wave U2 — Actionable Terminal Errors & Early Progression Guidance", () => {
  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    setupBasicTestingEnvironment();
    Terminal.clear();
  });

  test("U2-1: connect distinguishes invalid host vs non-adjacent multi-hop server and explains scan-analyze + chaining", () => {
    const home = Player.getHomeComputer();
    const hop1 = new Server({ hostname: "hop-1", numOpenPortsRequired: 0, requiredHackingSkill: 1 });
    const hop2 = new Server({ hostname: "hop-2", numOpenPortsRequired: 1, requiredHackingSkill: 50 });
    AddToAllServers(hop1);
    AddToAllServers(hop2);
    connectServers(home, hop1);
    connectServers(hop1, hop2);

    // 1. Multi-hop server error keeps legacy prefix AND explains scan-analyze / one-hop-at-a-time
    Terminal.clear();
    connect(["hop-2"], home);
    const nonAdj = getLastTerminalText();
    expect(nonAdj).toContain("Cannot directly connect from home to hop-2");
    expect(nonAdj).toContain("scan-analyze");
    expect(nonAdj).toContain("one hop at a time");

    // 2. Non-existent host error keeps legacy prefix AND points to scan/scan-analyze
    Terminal.clear();
    connect(["does-not-exist"], home);
    const invalid = getLastTerminalText();
    expect(invalid).toContain("Invalid host: 'does-not-exist'");
    expect(invalid).toContain("scan");

    // 3. Multiple arguments hint ';' command chaining
    Terminal.clear();
    connect(["hop-1", "hop-2"], home);
    const multiArg = getLastTerminalText();
    expect(multiArg).toContain("Usage: connect [hostname]");
    expect(multiArg).toContain(";");
  });

  test("U2-2: backdoor clearly distinguishes wrong args, own machine, missing ports, missing NUKE, low skill, and Darknet auth", () => {
    const home = Player.getHomeComputer();
    const target = new Server({
      hostname: "csec-test",
      numOpenPortsRequired: 1,
      requiredHackingSkill: 60,
    });
    AddToAllServers(target);

    // 1. Mistakenly passing hostname argument (e.g. `backdoor CSEC`) explains connect-first workflow
    Terminal.clear();
    backdoor(["CSEC"], home);
    const argErr = getLastTerminalText();
    expect(argErr).toContain("connect CSEC");
    expect(argErr).toContain("home");

    // 2. Running `backdoor` while still on `home` tells player they are on their own machine
    Terminal.clear();
    backdoor([], home);
    const ownErr = getLastTerminalText();
    expect(ownErr).toContain("home");
    expect(ownErr).toContain("connect <target>");
    expect(ownErr).toContain("run NUKE.exe");

    // 3. Connected to target with 0/1 ports open explains port shortfall + BruteSSH / NUKE
    Terminal.clear();
    backdoor([], target);
    const portErr = getLastTerminalText();
    expect(portErr).toContain("csec-test");
    expect(portErr).toContain("0/1");
    expect(portErr).toContain("run NUKE.exe");

    // 4. Connected to target with 1/1 ports open but not yet nuked tells player to run NUKE.exe
    target.openPortCount = 1;
    Terminal.clear();
    backdoor([], target);
    const nukeErr = getLastTerminalText();
    expect(nukeErr).toContain("1/1");
    expect(nukeErr).toContain("run NUKE.exe");

    // 5. Connected with root access but hacking skill too low shows BOTH current and required skill
    target.hasAdminRights = true;
    Player.skills.hacking = 25;
    Terminal.clear();
    backdoor([], target);
    const skillErr = getLastTerminalText();
    expect(skillErr).toContain("25");
    expect(skillErr).toContain("60");
    expect(skillErr).toContain("csec-test");

    // 6. DarknetServer without admin rights gives Darknet-specific guidance (not NUKE.exe)
    const dnet = new DarknetServer();
    dnet.hostname = "dnet-node-1";
    dnet.hasAdminRights = false;
    Terminal.clear();
    backdoor([], dnet);
    const dnetErr = getLastTerminalText();
    expect(dnetErr).toContain("dnet-node-1");
    expect(dnetErr).toContain("Authenticate");
    expect(dnetErr).not.toContain("NUKE.exe");
  });

  test("U2-3: hack clearly distinguishes wrong args, own machine, missing ports/root, and exact hacking skill requirement", () => {
    const home = Player.getHomeComputer();
    const target = new Server({
      hostname: "hack-target",
      numOpenPortsRequired: 2,
      requiredHackingSkill: 100,
    });
    AddToAllServers(target);

    // 1. Passing hostname argument (`hack n00dles`) explains connect-first
    Terminal.clear();
    hack(["n00dles"], home);
    expect(getLastTerminalText()).toContain("connect n00dles");

    // 2. Running on own machine (`home`)
    Terminal.clear();
    hack([], home);
    const ownErr = getLastTerminalText();
    expect(ownErr).toContain("home");
    expect(ownErr).toContain("connect <target>");

    // 3. No root access + ports closed
    Terminal.clear();
    hack([], target);
    const portErr = getLastTerminalText();
    expect(portErr).toContain("0/2");
    expect(portErr).toContain("run NUKE.exe");

    // 4. Root access granted, hacking skill too low -> prints both actual and required levels
    target.hasAdminRights = true;
    Player.skills.hacking = 42;
    Terminal.clear();
    hack([], target);
    const skillErr = getLastTerminalText();
    expect(skillErr).toContain("42");
    expect(skillErr).toContain("100");
    expect(skillErr).toContain("hack-target");

    // 5. Unauthenticated DarknetServer must report "Cannot hack this server." instead of suggesting NUKE.exe
    const dnet = new DarknetServer();
    dnet.hostname = "dnet-hack-test";
    dnet.hasAdminRights = false;
    Terminal.clear();
    hack([], dnet);
    const dnetErr = getLastTerminalText();
    expect(dnetErr).toContain("Cannot hack this server.");
    expect(dnetErr).not.toContain("NUKE.exe");
  });

  test("U2-4: NUKE.exe explains exact open/required ports + where to get port openers, and hints backdoor on faction servers", () => {
    const csec = GetServerOrThrow(SpecialServers.CyberSecServer);
    if (!(csec instanceof Server)) throw new Error("Expected CSEC to be a Server");
    csec.hasAdminRights = false;
    csec.openPortCount = 0;
    csec.numOpenPortsRequired = 1;
    csec.requiredHackingSkill = 55;
    csec.backdoorInstalled = false;

    // 1. Failure WITHOUT TOR router points to Tech Vendor ('V') + Create Program
    Terminal.clear();
    Programs[CompletedProgramName.nuke].run([], csec);
    const noTorErr = getLastTerminalText();
    expect(noTorErr).toContain("NUKE unsuccessful");
    expect(noTorErr).toContain("0/1");
    expect(noTorErr).toContain("TOR router");
    expect(noTorErr).toContain("'V'");
    expect(noTorErr).toContain("Create Program");

    // 2. Failure WITH TOR router points straight to 'buy -l' + Create Program
    Player.money = 1e6;
    purchaseTorRouter();
    Terminal.clear();
    Programs[CompletedProgramName.nuke].run([], csec);
    const withTorErr = getLastTerminalText();
    expect(withTorErr).toContain("0/1");
    expect(withTorErr).toContain("buy -l");
    expect(withTorErr).not.toContain("Buy a TOR router");

    // 3. NUKE success on CSEC with low hacking skill hints target hacking skill + 'backdoor'
    csec.openPortCount = 1;
    Player.skills.hacking = 30;
    Terminal.clear();
    Programs[CompletedProgramName.nuke].run([], csec);
    const lowSkillOut = getAllTerminalText();
    expect(lowSkillOut).toContain("NUKE successful! Gained root access to CSEC");
    expect(lowSkillOut).toContain("backdoor");
    expect(lowSkillOut).toContain("55");

    // 4. NUKE success on CSEC with sufficient hacking skill hints running 'backdoor' now
    csec.hasAdminRights = false;
    Player.skills.hacking = 60;
    Terminal.clear();
    Programs[CompletedProgramName.nuke].run([], csec);
    const readyOut = getAllTerminalText();
    expect(readyOut).toContain("backdoor");
    expect(readyOut).toContain("faction invitation");
  });

  test("U2-5: buy command, DarkWeb errors, and TorButton dialog guide players cleanly to Tech Vendor ('V') and 'buy -l'", () => {
    // 1. buy without TOR router points to Tech Vendor ('V') & Alpha Enterprises
    Terminal.clear();
    buy(["-l"]);
    const noTor = getLastTerminalText();
    expect(noTor).toContain("TOR router");
    expect(noTor).toContain("'V'");
    expect(noTor).toContain("buy -l");

    // 2. TorButton dialog documents buy -l / buy BruteSSH.exe / buy -a
    const emitted: (string | JSX.Element)[] = [];
    const unsub = AlertEvents.subscribe((content) => {
      emitted.push(content);
    });
    try {
      Player.money = 500000;
      purchaseTorRouter();
    } finally {
      unsub();
    }
    expect(emitted.length).toBeGreaterThanOrEqual(1);
    const box = document.createElement("div");
    act(() => {
      const msg = emitted[emitted.length - 1];
      ReactDOM.render(withTheme(typeof msg === "string" ? React.createElement("span", null, msg) : msg), box);
    });
    const torText = box.textContent ?? "";
    act(() => {
      ReactDOM.unmountComponentAtNode(box);
    });
    expect(torText).toContain("You have purchased a TOR router!");
    expect(torText).toContain("buy -l");
    expect(torText).toContain("buy BruteSSH.exe");
    expect(torText).toContain("buy -a");

    // 3. Unrecognized item suggests `buy -l`
    Terminal.clear();
    buy(["NotARealProgram.exe"]);
    const badItem = getLastTerminalText();
    expect(badItem).toContain("NotARealProgram.exe".toLowerCase());
    expect(badItem).toContain("buy -l");

    // 4. Insufficient funds displays both item price and player's current money
    Player.money = 1000;
    Terminal.clear();
    buy(["BruteSSH.exe"]);
    const poor = getLastTerminalText();
    expect(poor).toContain("BruteSSH.exe");
    expect(poor).toContain("costs");
    expect(poor).toContain("you have");
  });

  test("U2-6: runScript and scp guide players when a script exists on 'home' or RAM/root is missing", () => {
    const home = Player.getHomeComputer();
    const scriptPath = resolveScriptFilePath("worker.js");
    if (!scriptPath) throw new Error("Failed to resolve script path");
    home.writeToScriptFile(
      scriptPath,
      "export async function main(ns) { await ns.hack('n00dles'); await ns.grow('n00dles'); await ns.weaken('n00dles'); }",
    );

    const remote = new Server({
      hostname: "pserv-u2",
      maxRam: 2,
      purchasedByPlayer: true,
      adminRights: true,
      numOpenPortsRequired: 0,
    });
    AddToAllServers(remote);
    connectServers(home, remote);

    // 1. Running `worker.js` on directly connectable `pserv-u2` suggests one-liner with `connect pserv-u2`
    Terminal.clear();
    runScript(scriptPath, [], remote);
    const missingOnRemote = getLastTerminalText();
    expect(missingOnRemote).toContain("Script worker.js does not exist on pserv-u2.");
    expect(missingOnRemote).toContain("home; scp worker.js pserv-u2; connect pserv-u2");

    // 1b. Running `worker.js` on a multi-hop foreign server must NOT suggest invalid direct `home; ...; connect <host>`
    const multiHop = new Server({
      hostname: "deep-hop-u2",
      maxRam: 8,
      adminRights: true,
      numOpenPortsRequired: 0,
    });
    AddToAllServers(multiHop);
    Terminal.clear();
    runScript(scriptPath, [], multiHop);
    const missingOnDeep = getLastTerminalText();
    expect(missingOnDeep).toContain("scp worker.js deep-hop-u2");
    expect(missingOnDeep).toContain("reconnect to 'deep-hop-u2'");
    expect(missingOnDeep).not.toContain("; connect deep-hop-u2");

    // 2. Running `scp worker.js n00dles` while accidentally on `pserv-u2` tells player file is on `home`
    Terminal.clear();
    scp(["worker.js", "n00dles"], remote);
    const scpWrongHost = getLastTerminalText();
    expect(scpWrongHost).toContain("does not exist on server pserv-u2");
    expect(scpWrongHost).toContain("scp worker.js n00dles");

    // 2b. Running `scp worker.js home` when file is already on `home` avoids redundant self-copy advice
    Terminal.clear();
    scp(["worker.js", "home"], remote);
    const scpToHome = getLastTerminalText();
    expect(scpToHome).toContain("It already exists on 'home'.");
    expect(scpToHome).not.toContain("scp worker.js home");

    // 3. Running `runScript` on foreign server without root access hints `run NUKE.exe`
    const unrooted = new Server({ hostname: "unrooted-u2", maxRam: 8, numOpenPortsRequired: 0 });
    unrooted.writeToScriptFile(scriptPath, "export async function main(ns) {}");
    AddToAllServers(unrooted);
    Terminal.clear();
    runScript(scriptPath, [], unrooted);
    const noRoot = getLastTerminalText();
    expect(noRoot).toContain("You do not have root access on unrooted-u2.");
    expect(noRoot).toContain("run NUKE.exe");

    // 3b. Running `runScript` on unauthenticated DarknetServer hints Authenticate instead of NUKE.exe
    const dnet = new DarknetServer();
    dnet.hostname = "dnet-run-u2";
    dnet.hasAdminRights = false;
    dnet.writeToScriptFile(scriptPath, "export async function main(ns) {}");
    Terminal.clear();
    runScript(scriptPath, [], dnet);
    const dnetNoRoot = getLastTerminalText();
    expect(dnetNoRoot).toContain("Authenticate");
    expect(dnetNoRoot).not.toContain("NUKE.exe");

    // 4. Running a script exceeding available RAM shows exact available / max RAM on that server
    remote.writeToScriptFile(
      scriptPath,
      "export async function main(ns) { ns.getServerMaxMoney('n00dles'); ns.getServerMinSecurityLevel('n00dles'); ns.getServerMoneyAvailable('n00dles'); ns.getServerSecurityLevel('n00dles'); await ns.hack('n00dles'); await ns.grow('n00dles'); await ns.weaken('n00dles'); }",
    );
    Terminal.clear();
    runScript(scriptPath, [], remote);
    const lowRam = getLastTerminalText();
    expect(lowRam).toContain("Cannot run worker.js");
    expect(lowRam).toContain("Available RAM on 'pserv-u2'");
    expect(lowRam).toContain("2.00GB");
  });
});
