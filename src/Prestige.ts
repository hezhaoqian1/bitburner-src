import { AugmentationName, CityName, CompletedProgramName, FactionName, LiteratureName, CompanyName } from "@enums";
import { Augmentations } from "./Augmentation/Augmentations";
import { BitNodes, initBitNodeMultipliers } from "./BitNode/BitNode";
import { getTotalOwnedSourceFileLevels } from "./BitNode/bitnodeGuidance";
import { Companies } from "./Company/Companies";
import { resetBladeburnerPromise } from "./Bladeburner/Bladeburner";
import { resetCorporationPromise } from "./Corporation/Corporation";
import { resetIndustryResearchTrees } from "./Corporation/data/IndustryData";
import { resetGangPromise } from "./Gang/Gang";
import { Factions } from "./Faction/Factions";
import { joinFaction } from "./Faction/FactionHelpers";
import { updateHashManagerCapacity } from "./Hacknet/HacknetHelpers";
import { prestigeWorkerScripts } from "./NetscriptWorker";
import { Player } from "@player";
import { recentScripts } from "./Netscript/RecentScripts";
import { resetPidCounter } from "./Netscript/Pid";

import { GetServer, AddToAllServers, prestigeAllServers } from "./Server/AllServers";
import { initForeignServers, prestigeHomeComputer } from "./Server/ServerHelpers";
import { SpecialServers } from "./Server/data/SpecialServers";
import { canAccessStockMarket, deleteStockMarket, initStockMarket } from "./StockMarket/StockMarket";
import { Terminal } from "./Terminal";

import { dialogBoxCreate } from "./ui/React/DialogBox";

import { staneksGift } from "./CotMG/Helper";
import { ProgramsSeen } from "./Programs/ui/ProgramsRoot";
import { InvitationsSeen } from "./Faction/ui/FactionsRoot";
import { resetPostResetBannerDismissal } from "./Milestones/postResetRecoveryState";
import { CONSTANTS } from "./Constants";
import { LogBoxClearEvents } from "./ui/React/LogBoxManager";
import { initCircadianModulator } from "./Augmentation/Augmentations";
import { Go } from "./Go/Go";
import { calculateExp } from "./PersonObjects/formulas/skill";
import { currentNodeMults } from "./BitNode/BitNodeMultipliers";
import { canAccessBitNodeFeature, getBitNodeLevel, knowAboutBitverse } from "./BitNode/BitNodeUtils";
import { formatSourceFileBadge } from "./SourceFile/sourceFileEffects";
import { clearPendingUIShareJobs } from "./NetworkShare/Share";
import { getDarkscapeNavigator, prestigeDarknetState } from "./DarkNet/api/DarknetEngineApi";
import { CodingContractEventEmitter } from "./CodingContract/CodingContractEventEmitter";
import { showLiterature } from "./Literature/LiteratureHelpers";
import { Settings } from "./Settings/Settings";

const BitNode8StartingMoney = 250e6;
function delayedDialog(message: string, canBeDismissedEasily = true) {
  setTimeout(() => dialogBoxCreate(message, { html: false, canBeDismissedEasily }), 200);
}

function setInitialExpForPlayer() {
  Player.exp.hacking = calculateExp(1, Player.mults.hacking * currentNodeMults.HackingLevelMultiplier);
  Player.exp.strength = calculateExp(1, Player.mults.strength * currentNodeMults.StrengthLevelMultiplier);
  Player.exp.defense = calculateExp(1, Player.mults.defense * currentNodeMults.DefenseLevelMultiplier);
  Player.exp.dexterity = calculateExp(1, Player.mults.dexterity * currentNodeMults.DexterityLevelMultiplier);
  Player.exp.agility = calculateExp(1, Player.mults.agility * currentNodeMults.AgilityLevelMultiplier);
  Player.exp.charisma = calculateExp(1, Player.mults.charisma * currentNodeMults.CharismaLevelMultiplier);
  Player.updateSkillLevels();
  Player.hp.current = Player.hp.max;
}

function formatResetRam(gb: number): string {
  if (!Number.isFinite(gb) || gb < 0) return "0GB";
  if (gb >= 1_048_576) {
    const pb = gb / 1_048_576;
    return `${Number.isInteger(pb) ? pb : pb.toFixed(2)}PB`;
  }
  if (gb >= 1_024) {
    const tb = gb / 1_024;
    return `${Number.isInteger(tb) ? tb : tb.toFixed(2)}TB`;
  }
  return `${Number.isInteger(gb) ? gb : gb.toFixed(2)}GB`;
}

function formatResetFavor(favor: number): string {
  if (!Number.isFinite(favor) || favor < 0) return "0.0";
  return favor < 1 ? favor.toFixed(2) : favor.toFixed(1);
}

function printPostResetSummary(
  homeComp: { scripts: { size: number }; maxRam: number },
  favorBefore: ReadonlyMap<FactionName, number>,
): void {
  const augCount = Player.augmentations.length;
  if (augCount > 0) {
    Terminal.print(
      `Augmentation reset complete — ${augCount} permanent Augmentation${
        augCount === 1 ? "" : "s"
      } active (see Stats / Augmentations).`,
    );
  } else {
    Terminal.print("Soft reset complete — stats, money, and remote servers have been reset.");
  }

  const savedFavorEntries = Object.values(Factions)
    .filter((f) => f.favor >= 0.01)
    .map((f) => ({
      name: f.name,
      favor: f.favor,
      delta: Math.max(0, f.favor - (favorBefore.get(f.name) ?? 0)),
    }))
    .sort((a, b) => {
      const aGained = a.delta >= 0.01 ? 1 : 0;
      const bGained = b.delta >= 0.01 ? 1 : 0;
      return bGained - aGained || b.delta - a.delta || b.favor - a.favor || a.name.localeCompare(b.name);
    });

  if (savedFavorEntries.length > 0) {
    const shown = savedFavorEntries.slice(0, 3).map((entry) => {
      const base = `${entry.name} ${formatResetFavor(entry.favor)}`;
      return entry.delta >= 0.01 ? `${base} (+${formatResetFavor(entry.delta)})` : base;
    });
    const extra = savedFavorEntries.length > 3 ? ` (+${savedFavorEntries.length - 3} more)` : "";
    Terminal.print(`Saved Faction Favor: ${shown.join(", ")}${extra} — view all on the Factions page.`);
  }

  const scriptCount = homeComp.scripts.size;
  const homeRamStr = formatResetRam(homeComp.maxRam);
  if (scriptCount > 0) {
    Terminal.print(
      `Kept ${scriptCount} script${
        scriptCount === 1 ? "" : "s"
      } and ${homeRamStr} RAM on home (scripts stop on reset). Type 'ls' to view them and re-run your starter script.`,
    );
  } else {
    Terminal.print(
      `Kept your home computer (${homeRamStr} RAM). Run 'nano' to write a starter script or hack 'n00dles' to rebuild.`,
    );
  }

  Terminal.print(
    "Quick start: run scripts against 'n00dles' (or study Computer Science for free at City -> Rothman University) to level Hacking fast, then check Factions / Milestones.",
  );
}

function printPostBitNodeSummary(
  isFlume: boolean,
  homeComp: { scripts: { size: number }; maxRam: number; programs: readonly string[] },
): void {
  const bn = BitNodes["BitNode" + Player.bitNodeN];
  const bnLabel = bn ? `BitNode-${Player.bitNodeN}: ${bn.name}` : `BitNode-${Player.bitNodeN}`;
  Terminal.print(`Entered ${bnLabel} (Level ${getBitNodeLevel()})${isFlume ? " via b1t_flum3.exe" : ""}.`);

  const ownedSfs = Array.from(Player.sourceFiles.entries())
    .filter(([, lvl]) => Number.isFinite(lvl) && lvl > 0)
    .sort((a, b) => a[0] - b[0]);
  if (ownedSfs.length > 0) {
    const shown = ownedSfs.slice(0, 6).map(([n, lvl]) => formatSourceFileBadge(n, lvl, Player.activeSourceFileLvl(n)));
    const extra = ownedSfs.length > 6 ? ` (+${ownedSfs.length - 6} more)` : "";
    Terminal.print(
      `Source-Files: ${shown.join(", ")}${extra} — view active effects on Augmentations -> Source Files or Stats.`,
    );
  }

  const scriptCount = homeComp.scripts.size;
  const homeRamStr = formatResetRam(homeComp.maxRam);
  let earlyFlumeTip = "";
  if (knowAboutBitverse() && getTotalOwnedSourceFileLevels(Player.sourceFiles) <= 2) {
    earlyFlumeTip = homeComp.programs.includes(CompletedProgramName.bitFlume)
      ? " Need a different BitNode? Run 'b1t_flum3.exe' to return to the BitVerse."
      : " Need a different BitNode? Craft 'b1t_flum3.exe' (Create Program, 15s).";
  }
  if (scriptCount > 0) {
    Terminal.print(
      `Kept ${scriptCount} script${
        scriptCount === 1 ? "" : "s"
      } and ${homeRamStr} RAM on home (scripts stop on BitNode entry). Type 'ls' to view them.${earlyFlumeTip}`,
    );
  } else if (Player.bitNodeN === 8) {
    Terminal.print(
      `Started with ${homeRamStr} RAM on home and $250m for the Stock Market (hacking pays $0 in BN8). Open Stock Market to get started.${earlyFlumeTip}`,
    );
  } else {
    Terminal.print(
      `Started with ${homeRamStr} RAM on home. Run 'nano' to write a starter script or hack 'n00dles' to get started.${earlyFlumeTip}`,
    );
  }
}

// Prestige by purchasing augmentation
export function prestigeAugmentation(): void {
  // We must kill all scripts before doing anything else.
  prestigeWorkerScripts();
  resetCorporationPromise();
  resetGangPromise();
  resetBladeburnerPromise();

  initBitNodeMultipliers();

  // Maintain invites to factions with the 'keepOnInstall' flag
  const maintainInvites = new Set<FactionName>();
  for (const facName of [...Player.factions, ...Player.factionInvitations]) {
    if (Factions[facName]?.getInfo().keep) {
      maintainInvites.add(facName);
    }
  }

  Player.prestigeAugmentation();
  Go.prestigeAugmentation();

  const homeComp = Player.getHomeComputer();
  // Delete all servers except home computer
  prestigeAllServers();

  prestigeDarknetState(false);

  // Reset home computer (only the programs) and add to AllServers
  AddToAllServers(homeComp);
  prestigeHomeComputer(homeComp);

  // Clear and cancel all pending share jobs created via UI
  clearPendingUIShareJobs();

  // Receive starting money and programs from installed augmentations
  for (const ownedAug of Player.augmentations) {
    const aug = Augmentations[ownedAug.name];
    if (!aug) continue;
    Player.gainMoney(aug.startingMoney, "other");
    for (const program of aug.programs) {
      homeComp.pushProgram(program);
    }
  }
  if (canAccessBitNodeFeature(5)) {
    homeComp.pushProgram(CompletedProgramName.formulas);
  }

  // Re-create foreign servers
  initForeignServers(Player.getHomeComputer());

  if (canAccessBitNodeFeature(15)) {
    getDarkscapeNavigator();
  }

  // Gain favor for Companies and Factions
  const favorBefore = new Map<FactionName, number>();
  for (const company of Object.values(Companies)) company.prestigeAugmentation();
  for (const faction of Object.values(Factions)) {
    favorBefore.set(faction.name, faction.favor);
    faction.prestigeAugmentation();
  }

  // Stop a Terminal action if there is one.
  Terminal.prestige();
  LogBoxClearEvents.emit();

  // Close coding contract modal
  CodingContractEventEmitter.emit({ type: "close" });

  // Recalculate the bonus for circadian modulator aug
  initCircadianModulator();

  Player.factionInvitations = Player.factionInvitations.concat([...maintainInvites]);
  for (const factionName of maintainInvites) {
    Factions[factionName].alreadyInvited = true;
  }
  Player.reapplyAllAugmentations();
  Player.reapplyAllSourceFiles();

  staneksGift.prestigeAugmentation();

  // Apply entropy from grafting
  Player.applyEntropy(Player.entropy);

  // Gang
  const gang = Player.gang;
  if (gang) {
    const faction = Factions[gang.facName];
    if (faction) joinFaction(faction);
    for (const m of gang.members) {
      const results = m.getPostInstallPoints();
      m.hack_asc_points = results.hack;
      m.str_asc_points = results.str;
      m.def_asc_points = results.def;
      m.dex_asc_points = results.dex;
      m.agi_asc_points = results.agi;
      m.cha_asc_points = results.cha;
    }
  }

  // BitNode 3: Corporatocracy
  if (Player.bitNodeN === 3) {
    // Easiest way to comply with type constraint, instead of revalidating the enum member's file path
    homeComp.messages.push(LiteratureName.CorporationManagementHandbook);
  }

  // Cancel Bladeburner action
  if (Player.bladeburner) {
    Player.bladeburner.prestigeAugmentation();
  }

  // BitNode 8: Ghost of Wall Street
  if (Player.bitNodeN === 8) {
    Player.money = BitNode8StartingMoney;
  }
  if (canAccessBitNodeFeature(8)) {
    Player.hasWseAccount = true;
    Player.hasTixApiAccess = true;
  }

  // Reset Stock market
  if (canAccessStockMarket()) {
    initStockMarket();
  } else {
    deleteStockMarket();
  }

  // Red Pill
  if (Player.hasAugmentation(AugmentationName.TheRedPill, true)) {
    const WorldDaemon = GetServer(SpecialServers.WorldDaemon);
    const DaedalusServer = GetServer(SpecialServers.DaedalusServer);
    if (WorldDaemon && DaedalusServer) {
      WorldDaemon.serversOnNetwork.push(DaedalusServer.hostname);
      DaedalusServer.serversOnNetwork.push(WorldDaemon.hostname);
    }
  }

  // Bitnode 13: Church of the Machine God
  if (Player.hasAugmentation(AugmentationName.StaneksGift1, true)) {
    joinFaction(Factions[FactionName.ChurchOfTheMachineGod]);
  } else if (Player.bitNodeN !== 13) {
    if (Player.augmentations.some((a) => a.name !== AugmentationName.NeuroFluxGovernor)) {
      const cotmg = Factions[FactionName.ChurchOfTheMachineGod];
      cotmg.isBanned = true;
      cotmg.alreadyInvited = false;
      Player.factionInvitations = Player.factionInvitations.filter(
        (facName) => facName !== FactionName.ChurchOfTheMachineGod,
      );
    }
  }

  // clear recent scripts
  recentScripts.splice(0);
  resetPidCounter();
  ProgramsSeen.clear();
  InvitationsSeen.clear();
  resetPostResetBannerDismissal();

  setInitialExpForPlayer();
  printPostResetSummary(homeComp, favorBefore);
}

// Prestige by destroying Bit Node and gaining a Source File
export function prestigeSourceFile(isFlume: boolean): void {
  // We must kill all scripts before doing anything else.
  prestigeWorkerScripts();
  resetCorporationPromise();
  resetGangPromise();
  resetBladeburnerPromise();

  initBitNodeMultipliers();

  Player.prestigeSourceFile();
  Go.prestigeSourceFile();

  const homeComp = Player.getHomeComputer();

  // Stop a Terminal action if there is one.
  Terminal.prestige();
  LogBoxClearEvents.emit();

  // Close coding contract modal
  CodingContractEventEmitter.emit({ type: "close" });

  // Delete all servers except home computer
  prestigeAllServers(); // Must be done before initForeignServers()

  prestigeDarknetState(true);

  // Reset home computer (only the programs) and add to AllServers
  AddToAllServers(homeComp);
  prestigeHomeComputer(homeComp);

  // Clear and cancel all pending share jobs created via UI
  clearPendingUIShareJobs();

  // Ram usage needs to be cleared for bitnode-level resets, due to possible change in singularity cost.
  for (const script of homeComp.scripts.values()) script.ramUsage = null;

  // Re-create foreign servers
  initForeignServers(Player.getHomeComputer());

  if (canAccessBitNodeFeature(15)) {
    getDarkscapeNavigator();
  }

  if (Player.activeSourceFileLvl(9) >= 2) {
    homeComp.setMaxRam(128);
  } else if (Player.activeSourceFileLvl(1) > 0) {
    homeComp.setMaxRam(32);
  } else {
    homeComp.setMaxRam(8);
  }
  homeComp.cpuCores = 1;

  // Reset favor for Companies and Factions
  for (const company of Object.values(Companies)) company.prestigeSourceFile();
  for (const faction of Object.values(Factions)) faction.prestigeSourceFile();

  // Give levels of NeuroFluxGovernor for Source-File 12. Must be done here before Augmentations are recalculated
  if (Player.activeSourceFileLvl(12) > 0) {
    Player.augmentations.push({
      name: AugmentationName.NeuroFluxGovernor,
      level: Player.activeSourceFileLvl(12),
    });
  }

  initCircadianModulator();

  Player.reapplyAllAugmentations();
  Player.reapplyAllSourceFiles();

  if (canAccessBitNodeFeature(5)) {
    homeComp.pushProgram(CompletedProgramName.formulas);
  }

  // BitNode 3: Corporatocracy
  if (Player.bitNodeN === 3) {
    // Easiest way to comply with type constraint, instead of revalidating the enum member's file path
    homeComp.messages.push(LiteratureName.CorporationManagementHandbook);
    delayedDialog(
      "You received a copy of the Corporation Management Handbook on your home computer. It's a short introduction for " +
        "managing Corporation.\n\nYou should check the in-game Corporation documentation in the Documentation tab " +
        "(Documentation -> Advanced Mechanics -> Corporation). It's the most useful and up-to-date resource for managing Corporation.",
      false,
    );
  }

  // BitNode 6: Bladeburners and BitNode 7: Bladeburners 2079
  if (Player.bitNodeN === 6 || Player.bitNodeN === 7) {
    delayedDialog(
      `The ${CompanyName.NSA} would like to have a word with you once you're ready. You should train your combat stats to level 100 before going there.`,
      false,
    );
  }

  // BitNode 8: Ghost of Wall Street
  if (Player.bitNodeN === 8) {
    Player.money = BitNode8StartingMoney;
  }
  if (canAccessBitNodeFeature(8)) {
    Player.hasWseAccount = true;
    Player.hasTixApiAccess = true;
  }

  // BitNode 10: Digital Carbon
  if (Player.bitNodeN === 10) {
    delayedDialog(
      `Seek out ${FactionName.TheCovenant} if you'd like to purchase a new sleeve or two! And see what ${CompanyName.VitaLife} in ${CityName.NewTokyo} has to offer for you`,
      false,
    );
  }

  // BitNode 12: The Recursion
  if (Player.bitNodeN === 12 && Player.sourceFileLvl(12) > 100 && !Settings.SuppressLoadPopups) {
    delayedDialog("Saynt_Garmo is watching you");
  }

  if (Player.bitNodeN === 13) {
    delayedDialog(`Trouble is brewing in ${CityName.Chongqing}`, false);
  }

  // Reset Stock market, gang, and corporation
  if (canAccessStockMarket()) {
    initStockMarket();
  } else {
    deleteStockMarket();
  }

  resetIndustryResearchTrees();

  // Source-File 9 (level 3) effect
  // also now applies when entering bn9 until install
  if ((Player.activeSourceFileLvl(9) >= 3 || Player.bitNodeN === 9) && !Player.bitNodeOptions.disableHacknetServer) {
    const hserver = Player.createHacknetServer();

    hserver.level = 100;
    hserver.cores = 10;
    hserver.cpuCores = 10;
    hserver.cache = 5;
    hserver.updateHashRate(Player.mults.hacknet_node_money);
    hserver.updateHashCapacity();
    updateHashManagerCapacity();
  }

  if (Player.bitNodeN === 13) {
    Player.money = CONSTANTS.TravelCost;
  }
  staneksGift.prestigeSourceFile();

  if (Player.bitNodeN === 15 && !homeComp.messages.includes(LiteratureName.DarknetHandbook)) {
    homeComp.messages.push(LiteratureName.DarknetHandbook);
  }
  if (Player.bitNodeN === 15 && Player.sourceFileLvl(15) === 0) {
    showLiterature(LiteratureName.DarknetHandbook);
  }

  // Gain int exp
  if (Player.activeSourceFileLvl(5) !== 0 && !isFlume) {
    Player.gainIntelligenceExp(300);
  }

  // Clear recent scripts
  recentScripts.splice(0, recentScripts.length);
  resetPidCounter();
  ProgramsSeen.clear();
  InvitationsSeen.clear();
  resetPostResetBannerDismissal();

  setInitialExpForPlayer();
  printPostBitNodeSummary(isFlume, homeComp);

  if (!isFlume && Player.sourceFiles.size === 1 && Player.sourceFileLvl(1) === 1) {
    delayedDialog(
      "Congratulations on destroying your first BitNode! Make sure to check the Documentation tab. Many pages are unlocked now.",
      false,
    );
  }
}
