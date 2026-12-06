import { Terminal } from "../../Terminal";
import type { TerminalAction } from "../TerminalAction";
import { BaseServer } from "../../Server/BaseServer";
import { HacknetServer } from "../../Hacknet/HacknetServer";
import { Server } from "../../Server/Server";
import { Player } from "@player";
import { calculateHackingExpGain, calculateWeakenTime } from "../../Hacking";
import { formatExp, formatSecurity } from "../../ui/formatNumber";
import { getWeakenEffect } from "../../Server/ServerHelpers";

export function weaken(args: (string | number | boolean)[], server: BaseServer): undefined | TerminalAction {
  if (args.length !== 0) {
    const targetHint = args.length === 1 && typeof args[0] === "string" ? args[0] : "<target>";
    return Terminal.error(
      `Incorrect usage of weaken command. Usage: weaken. 'weaken' takes no arguments and targets your currently connected server ('${server.hostname}'). First run 'connect ${targetHint}', then run 'weaken'.`,
    );
  }

  if (server.purchasedByPlayer) {
    return Terminal.error(
      "Cannot weaken your own machines! First run 'connect <target>' to reach a foreign server (use 'scan' to see neighbors).",
    );
  }
  // Weaken does not require meeting the hacking level, but undefined requiredHackingSkill indicates the wrong type of server.
  if (server.requiredHackingSkill === undefined) return Terminal.error("Cannot weaken this server.");
  if (!server.hasAdminRights) {
    if (server instanceof Server && server.openPortCount < server.numOpenPortsRequired) {
      const needed = server.numOpenPortsRequired - server.openPortCount;
      return Terminal.error(
        `You do not have admin rights for '${server.hostname}' (${server.openPortCount}/${server.numOpenPortsRequired} ports open; need ${needed} more). Open enough ports first, then run 'run NUKE.exe'.`,
      );
    }
    return Terminal.error(
      `You do not have admin rights for '${server.hostname}'! Run 'run NUKE.exe' first to gain root access.`,
    );
  }

  if (server instanceof HacknetServer) {
    Terminal.error("Cannot weaken this kind of server");
    return;
  }
  if (!(server instanceof Server)) throw new Error("server should be normal server");
  return Terminal.timedAction(calculateWeakenTime(server, Player) / 16, "weaken", () => {
    const expGain = calculateHackingExpGain(server, Player);
    const oldSec = server.hackDifficulty;
    const weakenAmt = getWeakenEffect(1, server.cpuCores);
    server.weaken(weakenAmt);
    const newSec = server.hackDifficulty;

    Player.gainHackingExp(expGain);
    Terminal.print(
      `Security decreased on '${server.hostname}' by ${formatSecurity(weakenAmt)} from ${formatSecurity(
        oldSec,
      )} to ${formatSecurity(newSec)} (min: ${formatSecurity(server.minDifficulty)}). Gained ${formatExp(
        expGain,
      )} hacking exp`,
    );
  });
}
