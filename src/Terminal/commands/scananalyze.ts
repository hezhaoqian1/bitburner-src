import { Player } from "@player";
import { CompletedProgramName } from "@enums";
import { Terminal } from "../../Terminal";
import type { BaseServer } from "../../Server/BaseServer";
import { Server } from "../../Server/Server";
import { DarknetServer } from "../../Server/DarknetServer";
import { GetServer } from "../../Server/AllServers";
import { SpecialServers } from "../../Server/data/SpecialServers";
import { formatRam } from "../../ui/formatNumber";
import { Link } from "../OutputTypes";

export function scananalyze(args: (string | number | boolean)[]): undefined {
  if (args.length > 2) {
    Terminal.error("Incorrect usage of scan-analyze command. Usage: scan-analyze [depth] [-a]");
    return;
  }

  let all = false;
  let depth: number | undefined;

  for (const arg of args) {
    if (arg === "-a") {
      if (all) {
        return Terminal.error("Incorrect usage of scan-analyze command. Usage: scan-analyze [depth] [-a]");
      }
      all = true;
      continue;
    }

    if (depth !== undefined) {
      return Terminal.error("Incorrect usage of scan-analyze command. Usage: scan-analyze [depth] [-a]");
    }

    if (typeof arg === "boolean") {
      return Terminal.error(
        "Incorrect usage of scan-analyze command. Depth argument must be a non-negative integer. Usage: scan-analyze [depth] [-a]",
      );
    }

    const raw = String(arg);
    if (!/^\d+$/.test(raw)) {
      if (raw.startsWith("-") && !/^-\d+(\.\d+)?$/.test(raw)) {
        return Terminal.error(
          `Incorrect usage of scan-analyze command. Unknown flag '${raw}'. Usage: scan-analyze [depth] [-a]`,
        );
      }
      return Terminal.error(
        "Incorrect usage of scan-analyze command. Depth argument must be a non-negative integer. Usage: scan-analyze [depth] [-a]",
      );
    }

    const parsed = Number(raw);
    if (!Number.isSafeInteger(parsed)) {
      return Terminal.error(
        "Incorrect usage of scan-analyze command. Depth argument must be a non-negative integer. Usage: scan-analyze [depth] [-a]",
      );
    }
    depth = parsed;
  }

  const resolvedDepth = depth ?? 1;

  if (
    resolvedDepth > 3 &&
    !Player.hasProgram(CompletedProgramName.deepScan1) &&
    !Player.hasProgram(CompletedProgramName.deepScan2)
  ) {
    return Terminal.error(
      "You cannot scan-analyze with that high of a depth. Maximum depth is 3. Create or buy DeepscanV1.exe (depth 5) or DeepscanV2.exe (depth 10) via 'Create Program' or TOR 'buy -l'.",
    );
  } else if (resolvedDepth > 5 && !Player.hasProgram(CompletedProgramName.deepScan2)) {
    return Terminal.error(
      "You cannot scan-analyze with that high of a depth. Maximum depth is 5. Create or buy DeepscanV2.exe (depth 10) via 'Create Program' or TOR 'buy -l'.",
    );
  } else if (resolvedDepth > 10) {
    return Terminal.error("You cannot scan-analyze with that high of a depth. Maximum depth is 10");
  }

  executeScanAnalyzeCommand(resolvedDepth, all);
}

function executeScanAnalyzeCommand(depth: number, all: boolean): void {
  interface Node {
    hostname: string;
    path: string[];
    children: Node[];
  }

  const showServer = (s: BaseServer, d: number): boolean => {
    if (d > depth) {
      return false;
    }
    if (s.purchasedByPlayer && s.hostname !== SpecialServers.Home) {
      // cloud servers, hacknet servers
      return all;
    }
    if (s instanceof DarknetServer && s.hostname !== SpecialServers.DarkWeb) {
      return all && s.hasAdminRights;
    }
    return true;
  };

  const makeNode = (root: BaseServer = Player.getCurrentServer()): Node => {
    const rootNode: Node = {
      hostname: root.hostname,
      path: [root.hostname],
      children: [],
    };
    // Build a BFS spanning tree with a Set so cyclic graphs (e.g. Darknet) visit each server at most once
    // in O(V + E) time and always preserve shortest AutoLink paths.
    const seenServers = new Set<string>([root.hostname]);
    const queue: Array<{ server: BaseServer; node: Node; nextDepth: number }> = [
      { server: root, node: rootNode, nextDepth: 1 },
    ];
    let head = 0;
    while (head < queue.length) {
      const current = queue[head++];
      if (current.nextDepth > depth) {
        continue;
      }
      for (const neighborHostname of current.server.serversOnNetwork) {
        if (seenServers.has(neighborHostname)) {
          continue;
        }
        const neighbor = GetServer(neighborHostname);
        if (neighbor == null || seenServers.has(neighbor.hostname) || !showServer(neighbor, current.nextDepth)) {
          continue;
        }
        seenServers.add(neighbor.hostname);
        const childNode: Node = {
          hostname: neighbor.hostname,
          path: [...current.node.path, neighbor.hostname],
          children: [],
        };
        current.node.children.push(childNode);
        queue.push({ server: neighbor, node: childNode, nextDepth: current.nextDepth + 1 });
      }
    }
    return rootNode;
  };

  const root = makeNode();

  const printOutput = (node: Node, prefix = ["  "], last = true) => {
    const titlePrefix = prefix.slice(0, prefix.length - 1).join("") + (last ? "┗ " : "┣ ");
    const infoPrefix = prefix.join("") + (node.children.length > 0 ? "┃   " : "    ");
    if (Player.hasProgram(CompletedProgramName.autoLink)) {
      Terminal.append(new Link(titlePrefix, node.path, node.hostname));
    } else {
      Terminal.print(titlePrefix + node.hostname + "\n");
    }

    const server = GetServer(node.hostname);
    if (!server) return;
    const hasRoot = server.hasAdminRights ? "YES" : "NO";
    if (server instanceof Server) {
      Terminal.print(
        `${infoPrefix}Root Access: ${hasRoot}, Required hacking skill: ${server.requiredHackingSkill}` + "\n",
      );
      Terminal.print(`${infoPrefix}Number of open ports required to NUKE: ${server.numOpenPortsRequired}` + "\n");
    } else {
      Terminal.print(`${infoPrefix}Root Access: ${hasRoot}` + "\n");
    }
    Terminal.print(`${infoPrefix}RAM: ${formatRam(server.maxRam)}` + "\n");
    node.children.forEach((n, i) =>
      printOutput(n, [...prefix, i === node.children.length - 1 ? "  " : "┃ "], i === node.children.length - 1),
    );
  };

  printOutput(root);
}
