import { Program } from "./Program";
import { CONSTANTS } from "../Constants";
import { BaseServer } from "../Server/BaseServer";
import { DarknetServer } from "../Server/DarknetServer";
import { Server } from "../Server/Server";
import { SpecialServers } from "../Server/data/SpecialServers";
import { Terminal } from "../Terminal";
import { Player } from "@player";
import { convertTimeMsToTimeElapsedString } from "../utils/StringHelperFunctions";
import { GetServer } from "../Server/AllServers";
import { formatMoney } from "../ui/formatNumber";
import { currentNodeMults } from "../BitNode/BitNodeMultipliers";
import { BitFlumeEvent } from "../BitNode/ui/BitFlumeModal";
import { calculateHackingTime, calculateGrowTime, calculateWeakenTime } from "../Hacking";
import { CompletedProgramName, FactionName } from "@enums";
import { Page, Router } from "../ui/Router";
import { knowAboutBitverse } from "../BitNode/BitNodeUtils";
import { handleStormSeed, hasDarknetAccess } from "../DarkNet/api/DarknetEngineApi";
import { clampNumber } from "../utils/helpers/clampNumber";

function requireHackingLevel(lvl: number) {
  return function () {
    return Player.skills.hacking >= getEffectiveHackingLevelRequirement(lvl);
  };
}

export function getEffectiveHackingLevelRequirement(level: number): number {
  return clampNumber(level - Player.skills.intelligence / 2, 1);
}

function bitFlumeRequirements() {
  return function () {
    return knowAboutBitverse() && Player.skills.hacking >= 1;
  };
}

function warnIfNonArgProgramIsRunWithArgs(name: CompletedProgramName, args: string[]): void {
  if (args.length === 0) {
    return;
  }
  Terminal.warn(
    `You are running ${name} with arguments, but ${name} does not accept arguments. These arguments will be ignored. ` +
      `${name} only affects the server ('${Player.currentServer}') that you are connecting via the terminal. ` +
      "If you want to pass the target's hostname as an argument, you have to use the respective NS API.",
  );
}

export const Programs: Record<CompletedProgramName, Program> = {
  [CompletedProgramName.nuke]: new Program({
    name: CompletedProgramName.nuke,
    nsMethod: "nuke",
    create: {
      level: 1,
      tooltip: "This virus is used to gain root access to a machine if enough ports are opened.",
      req: requireHackingLevel(1),
      time: CONSTANTS.MillisecondsPerFiveMinutes,
    },
    run: (args: string[], server: BaseServer): void => {
      warnIfNonArgProgramIsRunWithArgs(CompletedProgramName.nuke, args);
      if (!(server instanceof Server)) {
        Terminal.error("Cannot nuke this kind of server.");
        return;
      }
      if (server.hasAdminRights) {
        Terminal.print("You already have root access to this computer. There is no reason to run NUKE.exe");
        Terminal.print("You can now run scripts on this server.");
        return;
      }
      if (server.openPortCount >= server.numOpenPortsRequired) {
        server.hasAdminRights = true;
        Terminal.print("NUKE successful! Gained root access to " + server.hostname);
        Terminal.print("You can now run scripts on this server.");
        const isFactionBackdoorServer =
          server.hostname === SpecialServers.CyberSecServer ||
          server.hostname === SpecialServers.NiteSecServer ||
          server.hostname === SpecialServers.TheBlackHandServer ||
          server.hostname === SpecialServers.BitRunnersServer;
        if (isFactionBackdoorServer && !server.backdoorInstalled) {
          if (Player.skills.hacking >= server.requiredHackingSkill) {
            Terminal.print(
              `Tip: '${server.hostname}' is a faction server — run 'backdoor' while connected here to unlock a faction invitation!`,
            );
          } else {
            Terminal.print(
              `Tip: '${server.hostname}' is a faction server — once your Hacking reaches ${server.requiredHackingSkill} (currently ${Player.skills.hacking}), connect here and run 'backdoor' to unlock a faction invitation!`,
            );
          }
        }
        return;
      }

      const needed = server.numOpenPortsRequired - server.openPortCount;
      const howToGet = Player.hasTorRouter()
        ? "Run 'buy -l' to purchase port-opening programs (e.g. BruteSSH.exe), or craft them on the 'Create Program' page."
        : "Buy a TOR router ($200k) at a Tech Vendor (marked 'V' on the City map) to use 'buy -l', or craft port openers (e.g. BruteSSH.exe) on the 'Create Program' page.";
      Terminal.error(
        `NUKE unsuccessful on '${server.hostname}'. Not enough ports have been opened (${server.openPortCount}/${server.numOpenPortsRequired}; need ${needed} more). ${howToGet}`,
      );
    },
  }),
  [CompletedProgramName.bruteSsh]: new Program({
    name: CompletedProgramName.bruteSsh,
    nsMethod: "brutessh",
    create: {
      level: 50,
      tooltip: "This program executes a brute force attack that opens SSH ports",
      req: requireHackingLevel(50),
      time: CONSTANTS.MillisecondsPerFiveMinutes * 2,
    },
    run: (args: string[], server: BaseServer): void => {
      warnIfNonArgProgramIsRunWithArgs(CompletedProgramName.bruteSsh, args);
      if (!(server instanceof Server)) {
        Terminal.error("Cannot run BruteSSH.exe on this kind of server.");
        return;
      }
      if (server.sshPortOpen) {
        Terminal.print("SSH Port (22) is already open!");
        return;
      }
      if (server.purchasedByPlayer) {
        Terminal.print("Opening ports on your own machines has no negative consequences in the game.");
      }

      server.sshPortOpen = true;
      Terminal.print("Opened SSH Port (22)!");
      server.openPortCount++;
    },
  }),
  [CompletedProgramName.ftpCrack]: new Program({
    name: CompletedProgramName.ftpCrack,
    nsMethod: "ftpcrack",
    create: {
      level: 100,
      tooltip: "This program cracks open FTP ports by exploiting weak credentials",
      req: requireHackingLevel(100),
      time: CONSTANTS.MillisecondsPerHalfHour,
    },
    run: (args: string[], server: BaseServer): void => {
      warnIfNonArgProgramIsRunWithArgs(CompletedProgramName.ftpCrack, args);
      if (!(server instanceof Server)) {
        Terminal.error("Cannot run FTPCrack.exe on this kind of server.");
        return;
      }
      if (server.ftpPortOpen) {
        Terminal.print("FTP Port (21) is already open!");
        return;
      }
      if (server.purchasedByPlayer) {
        Terminal.print("Opening ports on your own machines has no negative consequences in the game.");
      }

      server.ftpPortOpen = true;
      Terminal.print("Opened FTP Port (21)!");
      server.openPortCount++;
    },
  }),
  [CompletedProgramName.relaySmtp]: new Program({
    name: CompletedProgramName.relaySmtp,
    nsMethod: "relaysmtp",
    create: {
      level: 250,
      tooltip: "This program opens SMTP ports by redirecting data",
      req: requireHackingLevel(250),
      time: CONSTANTS.MillisecondsPer2Hours,
    },
    run: (args: string[], server: BaseServer): void => {
      warnIfNonArgProgramIsRunWithArgs(CompletedProgramName.relaySmtp, args);
      if (!(server instanceof Server)) {
        Terminal.error("Cannot run relaySMTP.exe on this kind of server.");
        return;
      }
      if (server.smtpPortOpen) {
        Terminal.print("SMTP Port (25) is already open!");
        return;
      }
      if (server.purchasedByPlayer) {
        Terminal.print("Opening ports on your own machines has no negative consequences in the game.");
      }

      server.smtpPortOpen = true;
      Terminal.print("Opened SMTP Port (25)!");
      server.openPortCount++;
    },
  }),
  [CompletedProgramName.httpWorm]: new Program({
    name: CompletedProgramName.httpWorm,
    nsMethod: "httpworm",
    create: {
      level: 500,
      tooltip: "This virus opens up HTTP ports by exploiting web servers' vulnerabilities",
      req: requireHackingLevel(500),
      time: CONSTANTS.MillisecondsPer4Hours,
    },
    run: (args: string[], server: BaseServer): void => {
      warnIfNonArgProgramIsRunWithArgs(CompletedProgramName.httpWorm, args);
      if (!(server instanceof Server)) {
        Terminal.error("Cannot run HTTPWorm.exe on this kind of server.");
        return;
      }
      if (server.httpPortOpen) {
        Terminal.print("HTTP Port (80) is already open!");
        return;
      }
      if (server.purchasedByPlayer) {
        Terminal.print("Opening ports on your own machines has no negative consequences in the game.");
      }

      server.httpPortOpen = true;
      Terminal.print("Opened HTTP Port (80)!");
      server.openPortCount++;
    },
  }),
  [CompletedProgramName.sqlInject]: new Program({
    name: CompletedProgramName.sqlInject,
    nsMethod: "sqlinject",
    create: {
      level: 750,
      tooltip: "This virus opens SQL ports by injecting malicious code into databases",
      req: requireHackingLevel(750),
      time: CONSTANTS.MillisecondsPer8Hours,
    },
    run: (args: string[], server: BaseServer): void => {
      warnIfNonArgProgramIsRunWithArgs(CompletedProgramName.sqlInject, args);
      if (!(server instanceof Server)) {
        Terminal.error("Cannot run SQLInject.exe on this kind of server.");
        return;
      }
      if (server.sqlPortOpen) {
        Terminal.print("SQL Port (1433) is already open!");
        return;
      }
      if (server.purchasedByPlayer) {
        Terminal.print("Opening ports on your own machines has no negative consequences in the game.");
      }

      server.sqlPortOpen = true;
      Terminal.print("Opened SQL Port (1433)!");
      server.openPortCount++;
    },
  }),
  [CompletedProgramName.deepScan1]: new Program({
    name: CompletedProgramName.deepScan1,
    create: {
      level: 75,
      tooltip: "This program allows you to use the scan-analyze command with a depth up to 5",
      req: requireHackingLevel(75),
      time: CONSTANTS.MillisecondsPerQuarterHour,
    },
    run: (): void => {
      Terminal.print("This executable cannot be run.");
      Terminal.print("DeepscanV1.exe lets you run 'scan-analyze' with a depth up to 5.");
    },
  }),
  [CompletedProgramName.deepScan2]: new Program({
    name: CompletedProgramName.deepScan2,
    create: {
      level: 400,
      tooltip: "This program allows you to use the scan-analyze command with a depth up to 10",
      req: requireHackingLevel(400),
      time: CONSTANTS.MillisecondsPer2Hours,
    },
    run: (): void => {
      Terminal.print("This executable cannot be run.");
      Terminal.print("DeepscanV2.exe lets you run 'scan-analyze' with a depth up to 10.");
    },
  }),
  [CompletedProgramName.serverProfiler]: new Program({
    name: CompletedProgramName.serverProfiler,
    nsMethod: "getServer",
    create: {
      level: 75,
      tooltip: "This program is used to display hacking and Netscript-related information about servers",
      req: requireHackingLevel(75),
      time: CONSTANTS.MillisecondsPerHalfHour,
    },
    run: (args: string[]): void => {
      if (args.length !== 1) {
        Terminal.error("Must pass a server hostname or IP as an argument for ServerProfiler.exe");
        return;
      }

      const targetServer = GetServer(args[0]);
      if (targetServer == null) {
        Terminal.error("Invalid server IP/hostname");
        return;
      }

      if (!(targetServer instanceof Server)) {
        Terminal.error(`ServerProfiler.exe can only be run on normal servers.`);
        return;
      }

      Terminal.print(targetServer.hostname + ":");
      Terminal.print("Server base security level: " + targetServer.baseDifficulty);
      Terminal.print("Server current security level: " + targetServer.hackDifficulty);
      Terminal.print("Server growth rate: " + targetServer.serverGrowth);
      Terminal.print(
        `Netscript hack() execution time: ${convertTimeMsToTimeElapsedString(
          calculateHackingTime(targetServer, Player) * 1000,
          true,
        )}`,
      );
      Terminal.print(
        `Netscript grow() execution time: ${convertTimeMsToTimeElapsedString(
          calculateGrowTime(targetServer, Player) * 1000,
          true,
        )}`,
      );
      Terminal.print(
        `Netscript weaken() execution time: ${convertTimeMsToTimeElapsedString(
          calculateWeakenTime(targetServer, Player) * 1000,
          true,
        )}`,
      );
    },
  }),
  [CompletedProgramName.autoLink]: new Program({
    name: CompletedProgramName.autoLink,
    create: {
      level: 25,
      tooltip: "This program allows you to directly connect to other servers through the 'scan-analyze' command",
      req: requireHackingLevel(25),
      time: CONSTANTS.MillisecondsPerQuarterHour,
    },
    run: (): void => {
      Terminal.print("This executable cannot be run.");
      Terminal.print("AutoLink.exe lets you automatically connect to other servers when using 'scan-analyze'.");
      Terminal.print("When using scan-analyze, click on a server's hostname to connect to it.");
    },
  }),
  [CompletedProgramName.formulas]: new Program({
    name: CompletedProgramName.formulas,
    create: {
      level: 1000,
      tooltip: "This program allows you to use the formulas API",
      req: requireHackingLevel(1000),
      time: CONSTANTS.MillisecondsPer4Hours,
    },
    run: (): void => {
      Terminal.print("This executable cannot be run.");
      Terminal.print("Formulas.exe lets you use the formulas API.");
    },
  }),
  [CompletedProgramName.bitFlume]: new Program({
    name: CompletedProgramName.bitFlume,
    create: {
      level: 1,
      tooltip: "This program creates a portal to the BitNode Nexus (allows you to restart and switch BitNodes)",
      req: bitFlumeRequirements(),
      time: CONSTANTS.MillisecondsPerFiveMinutes / 20,
    },
    run: (args: string[]): void => {
      if (args.length == 1) {
        if (args[0] == "-q") {
          Router.toPage(Page.BitVerse, { flume: true, quick: true });
        }
      } else {
        BitFlumeEvent.emit();
      }
    },
  }),
  [CompletedProgramName.flight]: new Program({
    name: CompletedProgramName.flight,
    create: null,
    run: (): void => {
      const numAugReq = currentNodeMults.DaedalusAugsRequirement;
      const hasAugs = Player.augmentations.length >= numAugReq;
      const hasMoney = Player.money >= 1e11;
      const hasHacking = Player.skills.hacking >= 2500;
      const hasCombat =
        Player.skills.strength >= 1500 &&
        Player.skills.defense >= 1500 &&
        Player.skills.dexterity >= 1500 &&
        Player.skills.agility >= 1500;
      const hasSkills = hasHacking || hasCombat;
      const fulfilled = hasAugs && hasMoney && hasSkills;
      if (!fulfilled) {
        Terminal.print(`[${hasAugs ? "x" : " "}] Augmentations: ${Player.augmentations.length} / ${numAugReq}`);
        Terminal.print(`[${hasMoney ? "x" : " "}] Money: ${formatMoney(Player.money)} / ${formatMoney(1e11)}`);
        if (hasSkills) {
          if (hasHacking) {
            Terminal.print(`[x] Hacking skill: ${Player.skills.hacking} / 2500`);
          } else {
            Terminal.print(
              `[x] Combat skills: ${Player.skills.strength} / 1500 str, ${Player.skills.defense} / 1500 def, ${Player.skills.dexterity} / 1500 dex, ${Player.skills.agility} / 1500 agi`,
            );
          }
        } else {
          Terminal.print(`[ ] Hacking skill: ${Player.skills.hacking} / 2500`);
          Terminal.print(
            `    OR all combat skills >= 1500 (str: ${Player.skills.strength}, def: ${Player.skills.defense}, dex: ${Player.skills.dexterity}, agi: ${Player.skills.agility})`,
          );
        }
        return;
      }

      Terminal.print("We will contact you.");
      Terminal.print(`-- ${FactionName.Daedalus} --`);
    },
  }),
  [CompletedProgramName.darkscape]: new Program({
    name: CompletedProgramName.darkscape,
    create: null,
    run: (): void => {
      Terminal.print("This program gives access to the dark net.");
      Terminal.print(
        "The dark net is an unstable, constantly shifting network of servers that are only connected to the normal network through the darkweb server.",
      );
      Terminal.print(
        "This network can be accessed using the `ns.dnet` api functions, or the DarkNet UI on the left-hand panel.",
      );
    },
  }),
  [CompletedProgramName.stormSeed]: new Program({
    name: CompletedProgramName.stormSeed,
    nsMethod: "dnet.unleashStormSeed",
    create: null,
    run: (_args: string[], connectedServer: BaseServer): void => {
      if (!hasDarknetAccess()) {
        Terminal.error(
          `You do not have access to the Darknet. Purchase "${CompletedProgramName.darkscape}" through your TOR router to unlock it.`,
        );
        return;
      }
      if (connectedServer instanceof DarknetServer && connectedServer.hostname !== SpecialServers.DarkWeb) {
        if (!connectedServer.hasAdminRights) {
          Terminal.error(
            `Darknet server '${connectedServer.hostname}' requires admin rights. Authenticate with it first.`,
          );
          return;
        }
        if (!(connectedServer.maxRam > 0)) {
          Terminal.error(`Darknet server '${connectedServer.hostname}' is frozen or offline.`);
          return;
        }
      }
      const home = Player.getHomeComputer();
      const targetServer = connectedServer.programs.includes(CompletedProgramName.stormSeed)
        ? connectedServer
        : home.programs.includes(CompletedProgramName.stormSeed)
        ? home
        : null;
      if (!targetServer) {
        Terminal.error(
          `${CompletedProgramName.stormSeed} not found on ${connectedServer.hostname} or ${home.hostname}.`,
        );
        return;
      }
      if (!handleStormSeed(targetServer)) {
        Terminal.error("A Darknet webstorm is already in progress.");
        return;
      }
      Terminal.print("You can feel a storm approaching...");
    },
  }),
};
