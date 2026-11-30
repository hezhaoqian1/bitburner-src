import { Terminal } from "../../Terminal";
import type { TerminalAction } from "../TerminalAction";
import { Player } from "@player";
import { BaseServer } from "../../Server/BaseServer";
import { Server } from "../../Server/Server";
import { HacknetServer } from "../../Hacknet/HacknetServer";
import {
  calculateHackingChance,
  calculateHackingExpGain,
  calculatePercentMoneyHacked,
  calculateHackingTime,
} from "../../Hacking";
import { SpecialServers } from "../../Server/data/SpecialServers";
import { Page, Router } from "../../ui/Router";
import { processFactionInvitations } from "../../Faction/FactionHelpers";
import { currentNodeMults } from "../../BitNode/BitNodeMultipliers";
import { ServerConstants } from "../../Server/data/Constants";
import { formatExp, formatMoney, formatSecurity } from "../../ui/formatNumber";

export function hack(args: (string | number | boolean)[], server: BaseServer): undefined | TerminalAction {
  if (args.length !== 0) {
    const maybeTarget = String(args[0]);
    return Terminal.error(
      `Incorrect usage of hack command. 'hack' takes no arguments and targets your currently connected server ('${server.hostname}'). First run 'connect ${maybeTarget}', then run 'hack'.`,
    );
  }
  if (server.purchasedByPlayer) {
    return Terminal.error(
      `Cannot hack your own machine ('${server.hostname}')! First run 'connect <target>' to reach a foreign server (use 'scan' to see neighbors).`,
    );
  }
  // Acts as a functional check that the server is hackable (e.g. DarknetServer has no requiredHackingSkill and cannot be nuked or manually hacked)
  if (server.requiredHackingSkill === undefined) return Terminal.error("Cannot hack this server.");
  if (!server.hasAdminRights) {
    if (server instanceof Server && server.openPortCount < server.numOpenPortsRequired) {
      const needed = server.numOpenPortsRequired - server.openPortCount;
      return Terminal.error(
        `You do not have root access on '${server.hostname}' (${server.openPortCount}/${server.numOpenPortsRequired} ports open; need ${needed} more). Open enough ports first, then run 'run NUKE.exe'.`,
      );
    }
    return Terminal.error(
      `You do not have root access on '${server.hostname}'! Run 'run NUKE.exe' first to gain root access.`,
    );
  }
  if (server.requiredHackingSkill > Player.skills.hacking) {
    return Terminal.error(
      `Your hacking skill (${Player.skills.hacking}) is too low to hack '${server.hostname}' (requires Hacking ${server.requiredHackingSkill}).`,
    );
  }

  // Hacking through Terminal should be faster than hacking through a script
  if (server instanceof HacknetServer) {
    Terminal.error("Cannot hack this kind of server");
    return;
  }
  if (!(server instanceof Server)) throw new Error("server should be normal server");
  return Terminal.timedAction(calculateHackingTime(server, Player) / 4, "hack", () => {
    // Calculate whether hack was successful
    const hackChance = calculateHackingChance(server, Player);
    const rand = Math.random();
    let expGainedOnSuccess = calculateHackingExpGain(server, Player);
    const expGainedOnFailure = expGainedOnSuccess / 4;
    if (rand < hackChance) {
      // Success!
      server.backdoorInstalled = true;
      if (SpecialServers.WorldDaemon === server.hostname) {
        Router.toPage(Page.BitVerse, { flume: false, quick: false });
        return;
      }
      // Manually check for faction invitations
      processFactionInvitations();

      let moneyDrained = server.moneyAvailable * calculatePercentMoneyHacked(server, Player);

      // Over-the-top safety checks
      if (moneyDrained < 0) {
        moneyDrained = 0;
      }
      if (moneyDrained > server.moneyAvailable) {
        moneyDrained = server.moneyAvailable;
      }

      if (moneyDrained === 0) {
        expGainedOnSuccess = expGainedOnFailure;
      }

      server.moneyAvailable -= moneyDrained;
      if (server.moneyAvailable < 0) {
        server.moneyAvailable = 0;
      }

      const moneyGained = moneyDrained * currentNodeMults.ManualHackMoney;
      Player.gainMoney(moneyGained, "hacking");
      Player.gainHackingExp(expGainedOnSuccess);
      if (expGainedOnSuccess > 1) {
        Player.gainIntelligenceExp(4 * Math.log10(expGainedOnSuccess));
      }

      const oldSec = server.hackDifficulty;
      server.fortify(ServerConstants.ServerFortifyAmount);
      const newSec = server.hackDifficulty;

      Terminal.print(
        `Hack successful on '${server.hostname}'! Gained ${formatMoney(moneyGained, true)} and ${formatExp(
          expGainedOnSuccess,
        )} hacking exp`,
      );
      Terminal.print(
        `Security increased on '${server.hostname}' from ${formatSecurity(oldSec)} to ${formatSecurity(newSec)}`,
      );
    } else {
      // Failure
      Player.gainHackingExp(expGainedOnFailure);
      Terminal.print(`Failed to hack '${server.hostname}'. Gained ${formatExp(expGainedOnFailure)} hacking exp`);
    }
  });
}
