import { Terminal } from "../../Terminal";
import type { TerminalAction } from "../TerminalAction";
import { Player } from "@player";
import { BaseServer } from "../../Server/BaseServer";
import { GetServer } from "../../Server/AllServers";
import { HacknetServer } from "../../Hacknet/HacknetServer";
import { Server } from "../../Server/Server";
import { DarknetServer } from "../../Server/DarknetServer";
import { Page, Router } from "../../ui/Router";
import { processFactionInvitations } from "../../Faction/FactionHelpers";
import { SpecialServers } from "../../Server/data/SpecialServers";
import { calculateHackingTime } from "../../Hacking";
import { notifyDarknetStateChanged } from "../../DarkNet/api/DarknetStateApi";

export function backdoor(args: (string | number | boolean)[], server: BaseServer): undefined | TerminalAction {
  if (args.length !== 0) {
    const maybeTarget = String(args[0]);
    Terminal.error(
      `Incorrect usage of backdoor command. 'backdoor' takes no arguments and targets your currently connected server ('${server.hostname}'). First run 'connect ${maybeTarget}', then run 'backdoor'.`,
    );
    return;
  }

  if (!(server instanceof Server) && !(server instanceof DarknetServer)) {
    Terminal.error("Can only install a backdoor on normal servers");
    return;
  }
  if (server.purchasedByPlayer) {
    Terminal.error(
      `Cannot install a backdoor on your own machine ('${server.hostname}'). First run 'connect <target>' to reach a foreign server, gain root access with 'run NUKE.exe', then run 'backdoor'.`,
    );
    return;
  }
  if (!server.hasAdminRights) {
    if (server instanceof DarknetServer) {
      Terminal.error(
        `You do not have admin rights on Darknet server '${server.hostname}'. Authenticate with it before installing a backdoor.`,
      );
      return;
    }
    if (server.openPortCount < server.numOpenPortsRequired) {
      const needed = server.numOpenPortsRequired - server.openPortCount;
      Terminal.error(
        `You do not have root access on '${server.hostname}' (${server.openPortCount}/${server.numOpenPortsRequired} ports open; need ${needed} more). Open enough ports with port-opener programs (e.g. BruteSSH.exe via TOR 'buy -l' or 'Create Program'), then run 'run NUKE.exe' before 'backdoor'.`,
      );
      return;
    }
    Terminal.error(
      `You do not have root access on '${server.hostname}' yet (${server.openPortCount}/${server.numOpenPortsRequired} ports open). Run 'run NUKE.exe' first, then run 'backdoor'.`,
    );
    return;
  }
  if (server instanceof DarknetServer && server.hostname !== SpecialServers.DarkWeb && !(server.maxRam > 0)) {
    Terminal.error(`Cannot install a backdoor on frozen or offline Darknet server '${server.hostname}'.`);
    return;
  }
  if (server.requiredHackingSkill && server.requiredHackingSkill > Player.skills.hacking) {
    Terminal.error(
      `Your hacking skill (${Player.skills.hacking}) is too low to install a backdoor on '${server.hostname}' (requires Hacking ${server.requiredHackingSkill}).`,
    );
    return;
  }

  if (server.backdoorInstalled) {
    Terminal.warn(
      `You have already installed a backdoor on this server. You can check the "Backdoor" status via the "analyze" command.`,
    );
  }

  // Backdoor should take the same amount of time as hack
  if (server instanceof HacknetServer) {
    Terminal.error("Cannot backdoor this kind of server");
    return;
  }
  if (!(server instanceof Server || server instanceof DarknetServer)) {
    throw new Error("server should be normal server");
  }
  const targetHostname = server.hostname;
  return Terminal.timedAction(calculateHackingTime(server, Player) / 4, "backdoor", () => {
    if (server.hostname !== targetHostname || GetServer(targetHostname) !== server) {
      Terminal.error(`Backdoor failed: Target server '${targetHostname}' is no longer active.`);
      return;
    }
    if (!server.hasAdminRights) {
      Terminal.error(`Backdoor failed: Root/admin access on '${targetHostname}' was lost.`);
      return;
    }
    if (server instanceof DarknetServer && targetHostname !== SpecialServers.DarkWeb && !(server.maxRam > 0)) {
      Terminal.error(`Backdoor failed: Darknet server '${targetHostname}' is frozen or offline.`);
      return;
    }

    const wasBackdoored = server.backdoorInstalled;
    server.backdoorInstalled = true;
    if (!wasBackdoored && server instanceof DarknetServer) {
      notifyDarknetStateChanged();
    }
    if (SpecialServers.WorldDaemon === server.hostname) {
      if (Player.bitNodeN == null) {
        Player.bitNodeN = 1;
      }
      Router.toPage(Page.BitVerse, { flume: false, quick: false });
      return;
    }
    // Manunally check for faction invites
    processFactionInvitations();

    Terminal.print(`Backdoor on '${server.hostname}' successful!`);
  });
}
