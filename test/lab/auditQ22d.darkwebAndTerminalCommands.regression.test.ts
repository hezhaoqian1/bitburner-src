import React from "react";
import { CompletedProgramName } from "@enums";
import { Player, setPlayer } from "@player";
import { buyAllDarkwebItems, buyDarkwebItem } from "../../src/DarkWeb/DarkWeb";
import { DarkWebItems } from "../../src/DarkWeb/DarkWebItems";
import { root } from "../../src/Paths/Directory";
import type { ScriptFilePath } from "../../src/Paths/ScriptFilePath";
import type { TextFilePath } from "../../src/Paths/TextFilePath";
import { PlayerObject } from "../../src/PersonObjects/Player/PlayerObject";
import { AddToAllServers, connectServers, prestigeAllServers } from "../../src/Server/AllServers";
import { Server } from "../../src/Server/Server";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Terminal } from "../../src/Terminal";
import { Link } from "../../src/Terminal/OutputTypes";
import { ls } from "../../src/Terminal/commands/ls";
import { scananalyze } from "../../src/Terminal/commands/scananalyze";
import { FormatsNeedToChange } from "../../src/ui/formatNumber";

function makeServer(hostname: string, ip: string, maxRam = 32): Server {
  const s = new Server();
  s.hostname = hostname;
  s.ip = ip;
  s.maxRam = maxRam;
  s.hasAdminRights = true;
  return s;
}

function extractRenderedKeys(printRawSpy: jest.SpyInstance): string[] {
  const keys: string[] = [];
  for (const call of printRawSpy.mock.calls as [React.ReactNode][]) {
    const node = call[0];
    if (!React.isValidElement(node)) {
      continue;
    }
    if (typeof node.key === "string" && node.key.length > 0) {
      keys.push(node.key);
      continue;
    }
    const props = node.props as { children?: React.ReactNode };
    React.Children.forEach(props.children, (child) => {
      if (React.isValidElement(child) && typeof child.key === "string" && child.key.length > 0) {
        keys.push(child.key);
      }
    });
  }
  return keys;
}

describe("Wave Q22-D: DarkWeb buyAll Sorting, scan-analyze Cyclic BFS & ls Flag/Positional Parsing", () => {
  let home: Server;

  beforeAll(() => {
    FormatsNeedToChange.emit();
  });

  beforeEach(() => {
    prestigeAllServers();
    home = makeServer(SpecialServers.Home, "10.0.0.1", 64);
    home.isConnectedTo = true;
    AddToAllServers(home);

    const player = new PlayerObject();
    player.currentServer = SpecialServers.Home;
    setPlayer(player);

    Terminal.setcwd(root);
    Terminal.clear();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    Terminal.setcwd(root);
    Terminal.clear();
    prestigeAllServers();
  });

  test("Q22-D1: buyAllDarkwebItems buys cheapest unowned programs first instead of aborting on expensive earlier items and guards NaN money", () => {
    const errorSpy = jest.spyOn(Terminal, "error").mockImplementation(() => {});
    const printSpy = jest.spyOn(Terminal, "print").mockImplementation(() => {});

    // 1. Player owns BruteSSH, FTPCrack, relaySMTP, HTTPWorm and has $27m.
    // SQLInject ($250m) appears before ServerProfiler ($500k), DeepscanV1 ($500k), AutoLink ($1m), DeepscanV2 ($25m).
    home.pushProgram(CompletedProgramName.bruteSsh);
    home.pushProgram(CompletedProgramName.ftpCrack);
    home.pushProgram(CompletedProgramName.relaySmtp);
    home.pushProgram(CompletedProgramName.httpWorm);
    Player.money = 27e6;

    buyAllDarkwebItems();

    expect(Player.hasProgram(CompletedProgramName.serverProfiler)).toBe(true);
    expect(Player.hasProgram(CompletedProgramName.deepScan1)).toBe(true);
    expect(Player.hasProgram(CompletedProgramName.autoLink)).toBe(true);
    expect(Player.hasProgram(CompletedProgramName.deepScan2)).toBe(true);
    expect(Player.hasProgram(CompletedProgramName.darkscape)).toBe(false);
    expect(Player.hasProgram(CompletedProgramName.sqlInject)).toBe(false);
    expect(Player.hasProgram(CompletedProgramName.formulas)).toBe(false);
    expect(Player.money).toBe(0);
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining(CompletedProgramName.darkscape));

    // 2. Stable tie-break on $500k: BruteSSH.exe is still purchased ahead of ServerProfiler.exe / DeepscanV1.exe
    home.programs = [];
    Player.money = 500e3;
    errorSpy.mockClear();

    buyAllDarkwebItems();

    expect(Player.hasProgram(CompletedProgramName.bruteSsh)).toBe(true);
    expect(Player.hasProgram(CompletedProgramName.serverProfiler)).toBe(false);
    expect(Player.money).toBe(0);
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining(CompletedProgramName.serverProfiler));

    // 3. NaN Player.money must never purchase any program in buyDarkwebItem or buyAllDarkwebItems
    home.programs = [];
    Player.money = Number.NaN;
    errorSpy.mockClear();

    buyDarkwebItem(CompletedProgramName.bruteSsh);
    expect(home.programs).toStrictEqual([]);
    expect(errorSpy).toHaveBeenCalledTimes(1);

    buyAllDarkwebItems();
    expect(home.programs).toStrictEqual([]);
    expect(errorSpy).toHaveBeenCalledTimes(2);

    // 4. All items already owned preserves exact existing message
    for (const item of Object.values(DarkWebItems)) {
      home.pushProgram(item.program);
    }
    Player.money = 0;
    printSpy.mockClear();
    errorSpy.mockClear();

    buyAllDarkwebItems();
    expect(printSpy).toHaveBeenCalledWith("All available programs have been purchased already.");
    expect(errorSpy).not.toHaveBeenCalled();
  });

  test("Q22-D2: scananalyze builds a BFS spanning tree with Set deduplication so cyclic graphs visit each server once with shortest paths", () => {
    const appendSpy = jest.spyOn(Terminal, "append").mockImplementation(() => {});
    jest.spyOn(Terminal, "print").mockImplementation(() => {});
    const errorSpy = jest.spyOn(Terminal, "error").mockImplementation(() => {});

    home.pushProgram(CompletedProgramName.autoLink);
    home.pushProgram(CompletedProgramName.deepScan2);

    // Cyclic triangle home - {node-a, node-b, node-c} with all mutual edges, plus 2-hop leaf-b off node-b
    const nodeA = makeServer("node-a", "10.0.0.2");
    const nodeB = makeServer("node-b", "10.0.0.3");
    const nodeC = makeServer("node-c", "10.0.0.4");
    const leafB = makeServer("leaf-b", "10.0.0.5");
    for (const s of [nodeA, nodeB, nodeC, leafB]) {
      AddToAllServers(s);
    }
    connectServers(home, nodeA);
    connectServers(home, nodeB);
    connectServers(home, nodeC);
    connectServers(nodeA, nodeB);
    connectServers(nodeB, nodeC);
    connectServers(nodeC, nodeA);
    connectServers(nodeB, leafB);

    const getLinks = (): Link[] =>
      (appendSpy.mock.calls as [unknown][]).map((c) => c[0]).filter((item): item is Link => item instanceof Link);

    // 1. Depth 5 on cyclic graph must visit each reachable server strictly ONCE with shortest BFS paths
    scananalyze([5]);
    expect(errorSpy).not.toHaveBeenCalled();

    const links = getLinks();
    const counts = new Map<string, number>();
    const paths = new Map<string, string[]>();
    for (const link of links) {
      counts.set(link.text, (counts.get(link.text) ?? 0) + 1);
      paths.set(link.text, link.path);
    }

    expect(counts.get(SpecialServers.Home)).toBe(1);
    expect(counts.get("node-a")).toBe(1);
    expect(counts.get("node-b")).toBe(1);
    expect(counts.get("node-c")).toBe(1);
    expect(counts.get("leaf-b")).toBe(1);
    expect(links).toHaveLength(5);

    expect(paths.get("node-b")).toStrictEqual([SpecialServers.Home, "node-b"]);
    expect(paths.get("node-c")).toStrictEqual([SpecialServers.Home, "node-c"]);
    expect(paths.get("leaf-b")).toStrictEqual([SpecialServers.Home, "node-b", "leaf-b"]);

    // 2. Depth boundaries: depth 1 hides 2-hop leaf-b; depth 0 shows only home
    appendSpy.mockClear();
    scananalyze([1]);
    expect(getLinks().map((l) => l.text)).toStrictEqual([SpecialServers.Home, "node-a", "node-b", "node-c"]);

    appendSpy.mockClear();
    scananalyze([0]);
    expect(getLinks().map((l) => l.text)).toStrictEqual([SpecialServers.Home]);

    // 3. Dense cyclic clique (K_10 connected to home) at depth 10 finishes cleanly in O(V + E) with exact unique nodes
    prestigeAllServers();
    home = makeServer(SpecialServers.Home, "10.0.0.1", 64);
    home.isConnectedTo = true;
    home.pushProgram(CompletedProgramName.autoLink);
    home.pushProgram(CompletedProgramName.deepScan2);
    AddToAllServers(home);

    const clique: Server[] = [];
    for (let i = 0; i < 10; i++) {
      const s = makeServer(`clique-${i}`, `10.1.0.${i + 1}`);
      AddToAllServers(s);
      connectServers(home, s);
      clique.push(s);
    }
    for (let i = 0; i < clique.length; i++) {
      for (let j = i + 1; j < clique.length; j++) {
        connectServers(clique[i], clique[j]);
      }
    }

    appendSpy.mockClear();
    scananalyze([10]);
    const cliqueLinks = getLinks();
    expect(cliqueLinks).toHaveLength(11);
    expect(new Set(cliqueLinks.map((l) => l.text)).size).toBe(11);
  });

  test("Q22-D3: ls resolves positional directory from flags._ across flag orderings and rejects extra/missing directories", () => {
    const printRawSpy = jest.spyOn(Terminal, "printRaw").mockImplementation(() => {});
    const errorSpy = jest.spyOn(Terminal, "error").mockImplementation(() => {});

    home.writeToContentFile("root-only.js" as ScriptFilePath, "export async function main() {}");
    home.writeToContentFile("root-match.txt" as TextFilePath, "root");
    home.writeToContentFile("mydir/sub-a.js" as ScriptFilePath, "export async function main() {}");
    home.writeToContentFile("mydir/sub-match.txt" as TextFilePath, "sub");
    home.writeToContentFile("mydir/nested/deep.js" as ScriptFilePath, "export async function main() {}");

    // 1. ls -l mydir lists mydir (NOT root cwd)
    ls(["-l", "mydir"], home);
    expect(errorSpy).not.toHaveBeenCalled();
    expect(extractRenderedKeys(printRawSpy)).toStrictEqual(["nested/", "sub-match.txt", "sub-a.js"]);

    // 2. ls -g match mydir lists matching files in mydir (NOT root-match.txt)
    printRawSpy.mockClear();
    ls(["-g", "match", "mydir"], home);
    expect(errorSpy).not.toHaveBeenCalled();
    expect(extractRenderedKeys(printRawSpy)).toStrictEqual(["sub-match.txt"]);

    // 3. ls -l -g match mydir combines both flags with positional dir
    printRawSpy.mockClear();
    ls(["-l", "-g", "match", "mydir"], home);
    expect(errorSpy).not.toHaveBeenCalled();
    expect(extractRenderedKeys(printRawSpy)).toStrictEqual(["sub-match.txt"]);

    // 4. ls mydir -l (positional before flag) still works
    printRawSpy.mockClear();
    ls(["mydir", "-l"], home);
    expect(errorSpy).not.toHaveBeenCalled();
    expect(extractRenderedKeys(printRawSpy)).toStrictEqual(["nested/", "sub-match.txt", "sub-a.js"]);

    // 5. ls -l /mydir/nested resolves leading-slash directory
    printRawSpy.mockClear();
    ls(["-l", "/mydir/nested"], home);
    expect(errorSpy).not.toHaveBeenCalled();
    expect(extractRenderedKeys(printRawSpy)).toStrictEqual(["deep.js"]);

    // 6. ls -g match (no positional dir) still filters cwd (root)
    printRawSpy.mockClear();
    ls(["-g", "match"], home);
    expect(errorSpy).not.toHaveBeenCalled();
    expect(extractRenderedKeys(printRawSpy)).toStrictEqual(["root-match.txt"]);

    // 7. ls -l nonexistent reports incorrect usage instead of silently listing cwd
    printRawSpy.mockClear();
    errorSpy.mockClear();
    ls(["-l", "nonexistent"], home);
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("Incorrect usage of ls command"));
    expect(printRawSpy).not.toHaveBeenCalled();

    // 8. Multiple positional directories report incorrect usage
    printRawSpy.mockClear();
    errorSpy.mockClear();
    ls(["mydir", "mydir/nested"], home);
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("Incorrect usage of ls command"));
    expect(printRawSpy).not.toHaveBeenCalled();

    // 9. ls / on an empty server succeeds cleanly without error
    const emptyServer = makeServer("empty-srv", "10.0.0.99");
    printRawSpy.mockClear();
    errorSpy.mockClear();
    ls(["/"], emptyServer);
    expect(errorSpy).not.toHaveBeenCalled();
    expect(printRawSpy).not.toHaveBeenCalled();
  });
});
