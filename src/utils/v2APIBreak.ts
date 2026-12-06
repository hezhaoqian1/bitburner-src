import { isLegacyScript } from "../Paths/ScriptFilePath";
import { TextFilePath } from "../Paths/TextFilePath";
import { Script } from "../Script/Script";
import { GetAllServers, GetServer } from "../Server/AllServers";
import { IFileLine } from "./v1APIBreak";
import { openV2Modal } from "./V2Modal";

const singularity = [
  "applyToCompany",
  "b1tflum3",
  "checkFactionInvitations",
  "commitCrime",
  "connect",
  "createProgram",
  "destroyW0r1dD43m0n",
  "donateToFaction",
  "getAugmentationBasePrice",
  "getAugmentationCost",
  "getAugmentationPrereq",
  "getAugmentationPrice",
  "getAugmentationRepReq",
  "getAugmentationsFromFaction",
  "getAugmentationStats",
  "getCompanyFavor",
  "getCompanyFavorGain",
  "getCompanyRep",
  "getCrimeChance",
  "getCrimeStats",
  "getCurrentServer",
  "getDarkwebProgramCost",
  "getDarkwebPrograms",
  "getFactionFavor",
  "getFactionFavorGain",
  "getFactionRep",
  "getOwnedAugmentations",
  "getOwnedSourceFiles",
  "getUpgradeHomeCoresCost",
  "getUpgradeHomeRamCost",
  "goToLocation",
  "gymWorkout",
  "hospitalize",
  "installAugmentations",
  "installBackdoor",
  "isBusy",
  "isFocused",
  "joinFaction",
  "manualHack",
  "purchaseAugmentation",
  "purchaseProgram",
  "purchaseTor",
  "quitJob",
  "setFocus",
  "softReset",
  "stopAction",
  "travelToCity",
  "universityCourse",
  "upgradeHomeCores",
  "upgradeHomeRam",
  "workForCompany",
  "workForFaction",
];

const getPlayerFields = [
  "workChaExpGained",
  "currentWorkFactionName",
  "workDexExpGained",
  "workHackExpGained",
  "createProgramReqLvl",
  "workStrExpGained",
  "companyName",
  "crimeType",
  "workRepGained",
  "workChaExpGainRate",
  "workType",
  "workStrExpGainRate",
  "isWorking",
  "workRepGainRate",
  "workDefExpGained",
  "currentWorkFactionDescription",
  "workHackExpGainRate",
  "workAgiExpGainRate",
  "workDexExpGainRate",
  "workMoneyGained",
  "workMoneyLossRate",
  "workMoneyGainRate",
  "createProgramName",
  "workDefExpGainRate",
  "workAgiExpGained",
  "className",
  "hacking",
  "strength",
  "defense",
  "dexterity",
  "agility",
  "charisma",
  "intelligence",
  "hacking_exp",
  "strength_exp",
  "defense_exp",
  "dexterity_exp",
  "agility_exp",
  "charisma_exp",
  "intelligence_exp",
  "hp",
  "max_hp",
  "hasWseAccount",
  "hasTixApiAccess",
  "has4SData",
  "has4SDataTixApi",
];

const mults = [
  "hacking_chance_mult",
  "hacking_speed_mult",
  "hacking_money_mult",
  "hacking_grow_mult",
  "hacking_mult",
  "hacking_exp_mult",
  "strength_mult",
  "strength_exp_mult",
  "defense_mult",
  "defense_exp_mult",
  "dexterity_mult",
  "dexterity_exp_mult",
  "agility_mult",
  "agility_exp_mult",
  "charisma_mult",
  "charisma_exp_mult",
  "hacknet_node_money_mult",
  "hacknet_node_purchase_cost_mult",
  "hacknet_node_ram_cost_mult",
  "hacknet_node_core_cost_mult",
  "hacknet_node_level_cost_mult",
  "company_rep_mult",
  "faction_rep_mult",
  "work_money_mult",
  "crime_success_mult",
  "crime_money_mult",
  "bladeburner_max_stamina_mult",
  "bladeburner_stamina_gain_mult",
  "bladeburner_analysis_mult",
  "bladeburner_success_chance_mult",
];

const STOCK_PLAYER_FIELDS = new Set(["hasWseAccount", "hasTixApiAccess", "has4SData", "has4SDataTixApi"]);
const SKILL_PLAYER_FIELDS = new Set([
  "hacking",
  "strength",
  "defense",
  "dexterity",
  "agility",
  "charisma",
  "intelligence",
]);
const EXP_PLAYER_FIELDS = new Set([
  "hacking_exp",
  "strength_exp",
  "defense_exp",
  "dexterity_exp",
  "agility_exp",
  "charisma_exp",
  "intelligence_exp",
]);

function getPlayerFieldReason(field: string): string {
  if (STOCK_PLAYER_FIELDS.has(field)) {
    return `ns.getPlayer().${field} was removed. Use ns.stock.${field}() instead.`;
  }
  if (SKILL_PLAYER_FIELDS.has(field)) {
    return `ns.getPlayer().${field} was moved to ns.getPlayer().skills.${field}.`;
  }
  if (EXP_PLAYER_FIELDS.has(field)) {
    return `ns.getPlayer().${field} was moved to ns.getPlayer().exp.${field.slice(0, -4)}.`;
  }
  if (field === "hp") {
    return "ns.getPlayer().hp is now an object ({ current, max }). Use ns.getPlayer().hp.current instead.";
  }
  if (field === "max_hp") {
    return "ns.getPlayer().max_hp was moved to ns.getPlayer().hp.max.";
  }
  return `The work system is completely reworked and ns.getPlayer().${field} no longer exists. Use ns.singularity.getCurrentWork() for active work details.`;
}

const formatRulePattern = (regex: RegExp): string =>
  String(regex)
    .replace(/^\/\\b/, "/")
    .replace(/\\b\/([a-z]*)$/, "/$1");

interface IRule {
  matchJS: RegExp;
  matchScript?: RegExp;
  reason: string;
  offenders: IFileLine[];
}

export const v2APIBreak = () => {
  const home = GetServer("home");
  if (!home) throw new Error("'home' server was not found.");
  const rules: IRule[] = [
    {
      matchJS: /\bns\.workForCompany\b/g,
      matchScript: /\bworkForCompany\b/g,
      reason: "workForCompany argument companyName is now not-optional.",
      offenders: [],
    },
    {
      matchJS: /\bns\.getScriptExpGain\b/g,
      matchScript: /\bgetScriptExpGain\b/g,
      reason: "getScriptExpGain with 0 argument no longer returns the sum of all scripts. Use getTotalScriptExpGain",
      offenders: [],
    },
    {
      matchJS: /\bns\.getScriptIncome\b/g,
      matchScript: /\bgetScriptIncome\b/g,
      reason: "getScriptIncome with 0 argument no longer returns the sum of all scripts. Use getTotalScriptIncome",
      offenders: [],
    },
    {
      matchJS: /\bns\.scp\b/g,
      matchScript: /\bscp\b/g,
      reason:
        "scp arguments were switch, it is now scp(files, destination, optionally_source). If you were using 2 argument (not 3) this doesn't affect you.",
      offenders: [],
    },
    {
      matchJS: /\bns\.stock\.buy\b/g,
      matchScript: /\bstock\.buy\b/g,
      reason: "buy is a very common word so in order to avoid ram costs it was renamed ns.stock.buyStock",
      offenders: [],
    },
    {
      matchJS: /\bns\.stock\.sell\b/g,
      matchScript: /\bstock\.sell\b/g,
      reason: "sell is a very common word so in order to avoid ram costs it was renamed ns.stock.sellStock",
      offenders: [],
    },
    {
      matchJS: /\bns\.stock\.short\b/g,
      matchScript: /\bstock\.short\b/g,
      reason: "short is a very common word so in order to avoid ram costs it was renamed ns.stock.buyShort",
      offenders: [],
    },
    {
      matchJS: /\bns\.corporation\.bribe\b/g,
      matchScript: /\bcorporation\.bribe\b/g,
      reason: "bribe no longer allows you to give shares of the corporation, only money",
      offenders: [],
    },
  ];

  for (const fn of singularity) {
    rules.push({
      matchJS: new RegExp(`\\bns\\.${fn}\\b`, "g"),
      reason: `ns.${fn} was moved to ns.singularity.${fn}`,
      offenders: [],
    });
  }

  for (const mult of mults) {
    rules.push({
      matchJS: new RegExp(`\\b${mult}\\b`, "g"),
      reason: `ns.getPlayer().${mult} was moved to ns.getPlayer().mults.${mult.slice(0, mult.length - 5)}`,
      offenders: [],
    });
  }

  for (const f of getPlayerFields) {
    rules.push({
      matchJS: new RegExp(`\\b${f}\\b`, "g"),
      reason: getPlayerFieldReason(f),
      offenders: [],
    });
  }
  // V31/2.3.0 conversion of scripts to map has already occurred.
  for (const server of GetAllServers(true)) {
    for (const script of server.scripts.values()) {
      const fileLabel = server.hostname === "home" ? script.filename : `${script.filename}@${server.hostname}`;
      processScript(rules, script, fileLabel);
    }
  }

  home.writeToTextFile("V2_0_0_API_BREAK.txt" as TextFilePath, formatRules(rules));
  openV2Modal();

  for (const server of GetAllServers(true)) {
    server.runningScriptMap = new Map();
  }
};

const formatOffenders = (offenders: IFileLine[]): string => {
  const files = new Map<string, IFileLine[]>();
  for (const off of offenders) {
    const current = files.get(off.file) ?? [];
    current.push(off);
    files.set(off.file, current);
  }

  let txt = "";
  for (const [file, filelines] of files) {
    txt += "\t" + file + "\n";
    for (const fileline of filelines) {
      txt += `\t\tLine ${fileline.line} ${fileline.content.trim()}\n`;
    }
  }
  return txt;
};

const formatRules = (rules: IRule[]): string => {
  let txt =
    "This file contains the list of potential API breaks. A pattern was used to look through all your files and note the spots where you might have a problem. Not everything here is broken.\n\n";
  for (const rule of rules) {
    if (rule.offenders.length === 0) continue;
    txt += formatRulePattern(rule.matchJS) + "\n";
    txt += rule.reason + "\n\n";
    txt += formatOffenders(rule.offenders);
    txt += "\n\n";
  }
  return txt;
};

const processScript = (rules: IRule[], script: Script, fileLabel: string) => {
  const lines = script.code.split("\n");
  for (let i = 0; i < lines.length; i++) {
    for (const rule of rules) {
      const line = lines[i];
      const match = isLegacyScript(script.filename) ? rule.matchScript ?? rule.matchJS : rule.matchJS;
      if (line.search(match) !== -1) {
        rule.offenders.push({
          file: fileLabel,
          line: i + 1,
          content: line,
        });
      }
    }
  }
};
