import type { BitNodeOptions, Multipliers, Player as IPlayer } from "@nsdefs";
import type { PlayerAchievement } from "../../Achievements/Achievements";
import type { PlayerOwnedAugmentation } from "../../Augmentation/PlayerOwnedAugmentation";
import type { Infiltration } from "../../Infiltration/Infiltration";
import type { HP } from "../HP";
import type { Skills } from "../Skills";

import * as augmentationMethods from "./PlayerObjectAugmentationMethods";
import * as bladeburnerMethods from "./PlayerObjectBladeburnerMethods";
import * as corporationMethods from "./PlayerObjectCorporationMethods";
import * as gangMethods from "./PlayerObjectGangMethods";
import * as generalMethods from "./PlayerObjectGeneralMethods";
import * as serverMethods from "./PlayerObjectServerMethods";
import * as workMethods from "./PlayerObjectWorkMethods";

import { registerPlayerObjectConstructor, sanitizePlayerMoney, setPlayer } from "@player";
import { AugmentationName, CityName, CompanyName, FactionName, JobName, LocationName } from "@enums";
import { validBitNodes } from "../../BitNode/Constants";
import { Bladeburner } from "../../Bladeburner/Bladeburner";
import { Corporation } from "../../Corporation/Corporation";
import { type Exploit, sanitizeExploits } from "../../Exploits/Exploit";
import { Gang } from "../../Gang/Gang";
import { HacknetNode } from "../../Hacknet/HacknetNode";
import { HashManager } from "../../Hacknet/HashManager";
import { type MoneySource, MoneySourceTracker } from "../../utils/MoneySourceTracker";
import { Generic_fromJSON, type IReviverValue, isReviverObject } from "../../utils/JSONReviver";
import { makeSerializable } from "../../utils/GenericReviver";
import { JSONMap, JSONSet } from "../../Types/Jsonable";
import { cyrb53 } from "../../utils/HashUtils";
import { getRandomIntInclusive } from "../../utils/helpers/getRandomIntInclusive";
import { CONSTANTS } from "../../Constants";
import { defaultMultipliers } from "../Multipliers";
import { Person } from "../Person";
import { Sleeve } from "../Sleeve/Sleeve";
import { isMember } from "../../utils/EnumHelper";
import { PartialRecord } from "../../Types/Record";
import { isSleeveSupportWork } from "../Sleeve/Work/SleeveSupportWork";
import { SpecialServers } from "../../Server/data/SpecialServers";
import { PlayerBaseWork } from "../../Work/Work";

const SKILL_KEYS = ["hacking", "strength", "defense", "dexterity", "agility", "charisma", "intelligence"] as const;
const LEGACY_AUGMENTATION_NAME_TYPO = "Graphene BranchiBlades Upgrade";
const LEGACY_PLAYER_MIGRATION_KEYS = [
  "companyName",
  "companyPosition",
  "createProgramName",
  "graftAugmentationName",
  "hacking_exp",
  "strength_exp",
  "defense_exp",
  "dexterity_exp",
  "agility_exp",
  "charisma_exp",
  "intelligence_exp",
  "go",
] as const;
const BITNODE_OPTION_BOOL_KEYS = [
  "restrictHomePCUpgrade",
  "disableGang",
  "disableCorporation",
  "disableBladeburner",
  "disable4SData",
  "disableHacknetServer",
  "disableSleeveExpAndAugmentation",
] as const;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function defaultExp(): Skills {
  return {
    hacking: 0,
    strength: 0,
    defense: 0,
    dexterity: 0,
    agility: 0,
    charisma: 0,
    intelligence: 0,
  };
}

function defaultSkills(): Skills {
  return {
    hacking: 1,
    strength: 1,
    defense: 1,
    dexterity: 1,
    agility: 1,
    charisma: 1,
    intelligence: 0,
  };
}

function sanitizeExp(raw: unknown): Skills {
  const result = defaultExp();
  if (!isPlainObject(raw)) {
    return result;
  }
  for (const key of SKILL_KEYS) {
    const val = raw[key];
    if (typeof val === "number" && Number.isFinite(val) && val >= 0) {
      result[key] = val === 0 ? 0 : val;
    }
  }
  return result;
}

function sanitizeSkills(raw: unknown): Skills {
  const result = defaultSkills();
  if (!isPlainObject(raw)) {
    return result;
  }
  for (const key of SKILL_KEYS) {
    const val = raw[key];
    const min = key === "intelligence" ? 0 : 1;
    if (typeof val === "number" && Number.isFinite(val) && val >= min) {
      result[key] = val === 0 ? 0 : val;
    }
  }
  return result;
}

function sanitizeMultipliers(raw: unknown): Multipliers {
  const result = defaultMultipliers();
  if (!isPlainObject(raw)) {
    return result;
  }
  const keys = Object.keys(result) as (keyof Multipliers)[];
  for (const key of keys) {
    const val = raw[key];
    if (typeof val === "number" && Number.isFinite(val) && val > 0) {
      result[key] = val;
    }
  }
  return result;
}

function sanitizePlayerHp(raw: unknown): HP {
  if (!isPlainObject(raw)) {
    return { current: 10, max: 10 };
  }
  const max = typeof raw.max === "number" && Number.isFinite(raw.max) && raw.max > 0 ? raw.max : 10;
  const current =
    typeof raw.current === "number" && Number.isFinite(raw.current) && raw.current >= 0
      ? raw.current === 0
        ? 0
        : Math.min(raw.current, max)
      : max;
  return { current, max };
}

function sanitizePersistentIntelligenceData(raw: unknown): { exp: number } {
  if (isPlainObject(raw) && typeof raw.exp === "number" && Number.isFinite(raw.exp) && raw.exp >= 0) {
    return { exp: raw.exp === 0 ? 0 : raw.exp };
  }
  return { exp: 0 };
}

function isValidAugmentationLevel(name: AugmentationName, level: unknown): level is number {
  if (typeof level !== "number" || !Number.isInteger(level) || level < 1) {
    return false;
  }
  if (name !== AugmentationName.NeuroFluxGovernor && name !== AugmentationName.TheThread) {
    return level === 1;
  }
  return true;
}

function normalizeAugmentationName(rawName: unknown): AugmentationName | null {
  if (typeof rawName !== "string") {
    return null;
  }
  if (rawName === LEGACY_AUGMENTATION_NAME_TYPO) {
    return AugmentationName.GrapheneBrachiBlades;
  }
  return isMember("AugmentationName", rawName) ? rawName : null;
}

const legacyNfgLevelSums = new WeakMap<PlayerObject, number>();

export function consumeLegacyNfgLevelSum(player: PlayerObject): number | undefined {
  const sum = legacyNfgLevelSums.get(player);
  legacyNfgLevelSums.delete(player);
  return sum;
}

function sanitizeInstalledAugmentations(raw: unknown, player?: PlayerObject): PlayerOwnedAugmentation[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const result: PlayerOwnedAugmentation[] = [];
  const indexByName = new Map<AugmentationName, number>();
  let nfgCount = 0;
  let nfgSum = 0;
  for (const entry of raw) {
    if (!isPlainObject(entry) || !Object.hasOwn(entry, "name")) {
      continue;
    }
    const normalizedName = normalizeAugmentationName(entry.name);
    if (normalizedName === null) {
      continue;
    }
    const rawLevel: unknown = Object.hasOwn(entry, "level") ? entry.level : undefined;
    const validLevel = isValidAugmentationLevel(normalizedName, rawLevel);
    const level = validLevel ? rawLevel : 1;
    if (normalizedName === AugmentationName.NeuroFluxGovernor) {
      nfgCount += 1;
      nfgSum = Math.min(Number.MAX_SAFE_INTEGER, nfgSum + level);
    }
    const existingIndex = indexByName.get(normalizedName);
    if (existingIndex !== undefined) {
      const isRepeatable =
        normalizedName === AugmentationName.NeuroFluxGovernor || normalizedName === AugmentationName.TheThread;
      if (isRepeatable && level > result[existingIndex].level) {
        result[existingIndex] = { name: normalizedName, level };
      }
      continue;
    }
    indexByName.set(normalizedName, result.length);
    if (normalizedName === entry.name && validLevel) {
      result.push(entry as unknown as PlayerOwnedAugmentation);
    } else {
      result.push({ name: normalizedName, level });
    }
  }
  if (player && nfgCount >= 2) {
    legacyNfgLevelSums.set(player, nfgSum);
  }
  return result;
}

function sanitizeQueuedAugmentations(
  raw: unknown,
  installed: readonly PlayerOwnedAugmentation[],
): PlayerOwnedAugmentation[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const levels = new Map<AugmentationName, number>();
  for (const aug of installed) {
    levels.set(aug.name, Math.max(levels.get(aug.name) ?? 0, aug.level));
  }
  const result: PlayerOwnedAugmentation[] = [];
  for (const entry of raw) {
    if (!isPlainObject(entry) || !Object.hasOwn(entry, "name")) {
      continue;
    }
    const normalizedName = normalizeAugmentationName(entry.name);
    if (normalizedName === null) {
      continue;
    }
    const rawLevel: unknown = Object.hasOwn(entry, "level") ? entry.level : undefined;
    const validLevel = isValidAugmentationLevel(normalizedName, rawLevel);
    const level = validLevel ? rawLevel : 1;
    const currentLevel = levels.get(normalizedName) ?? 0;
    if (level <= currentLevel) {
      continue;
    }
    levels.set(normalizedName, level);
    if (normalizedName === entry.name && validLevel) {
      result.push(entry as unknown as PlayerOwnedAugmentation);
    } else {
      result.push({ name: normalizedName, level });
    }
  }
  return result;
}

function isValidSourceFileEntry(bn: unknown, lvl: unknown): bn is number {
  if (typeof bn !== "number" || !validBitNodes.includes(bn)) {
    return false;
  }
  if (typeof lvl !== "number" || !Number.isInteger(lvl) || lvl < 0) {
    return false;
  }
  return bn === 12 || lvl <= 3;
}

function sanitizeSourceFilesMap(map: JSONMap<unknown, unknown>): JSONMap<number, number> {
  const sanitized = new JSONMap<number, number>();
  for (const [bn, lvl] of map.entries()) {
    if (isValidSourceFileEntry(bn, lvl)) {
      const validLvl = lvl as number;
      sanitized.set(bn, validLvl === 0 ? 0 : validLvl);
    }
  }
  return sanitized;
}

function defaultBitNodeOptions(): BitNodeOptions {
  return {
    sourceFileOverrides: new JSONMap<number, number>(),
    intelligenceOverride: undefined,
    restrictHomePCUpgrade: false,
    disableGang: false,
    disableCorporation: false,
    disableBladeburner: false,
    disable4SData: false,
    disableHacknetServer: false,
    disableSleeveExpAndAugmentation: false,
  };
}

export class PlayerObject extends Person implements IPlayer {
  // Player-specific properties
  bitNodeN = 1; //current bitnode
  corporation: Corporation | null = null;
  gang: Gang | null = null;
  bladeburner: Bladeburner | null = null;
  infiltration: Infiltration | null = null;
  currentServer = "";
  factions: FactionName[] = [];
  factionInvitations: FactionName[] = [];
  factionRumors = new JSONSet<FactionName>();
  hacknetNodes: (HacknetNode | string)[] = []; // HacknetNode object or hostname of Hacknet Server
  has4SData = false;
  has4SDataTixApi = false;
  hashManager = new HashManager();
  hasTixApiAccess = false;
  hasWseAccount = false;
  jobs: PartialRecord<CompanyName, JobName> = {};
  karma = 0;
  numPeopleKilled = 0;
  location = LocationName.TravelAgency;
  money = 1000 + CONSTANTS.Donations;
  moneySourceA = new MoneySourceTracker();
  moneySourceB = new MoneySourceTracker();
  playtimeSinceLastAug = 0;
  playtimeSinceLastBitnode = 0;
  lastAugReset = -1;
  lastNodeReset = -1;
  purchasedServers: string[] = [];
  scriptProdSinceLastAug = 0;
  sleeves: Sleeve[] = [];
  sleevesFromCovenant = 0;
  sourceFiles = new JSONMap<number, number>();
  exploits: Exploit[] = [];
  achievements: PlayerAchievement[] = [];
  terminalCommandHistory: string[] = [];
  identifier: string;
  lastUpdate = 0;
  lastSave = 0;
  totalPlaytime = 0;

  currentWork: PlayerBaseWork | null = null;
  focus = false;

  entropy = 0;

  bitNodeOptions: BitNodeOptions = defaultBitNodeOptions();

  get activeSourceFiles(): JSONMap<number, number> {
    const baseEntries = this.sourceFiles instanceof Map ? this.sourceFiles : [];
    const overrideEntries =
      this.bitNodeOptions?.sourceFileOverrides instanceof Map ? this.bitNodeOptions.sourceFileOverrides : [];
    return new JSONMap([...baseEntries, ...overrideEntries]);
  }

  // Player-specific methods
  init = generalMethods.init;
  startWork = workMethods.startWork;
  processWork = workMethods.processWork;
  finishWork = workMethods.finishWork;
  applyForJob = generalMethods.applyForJob;
  canAccessBladeburner = bladeburnerMethods.canAccessBladeburner;
  canAccessCorporation = corporationMethods.canAccessCorporation;
  canAccessGang = gangMethods.canAccessGang;
  canAccessGrafting = generalMethods.canAccessGrafting;
  canAfford = generalMethods.canAfford;
  gainMoney = generalMethods.gainMoney;
  getCurrentServer = serverMethods.getCurrentServer;
  getGangFaction = gangMethods.getGangFaction;
  getGangName = gangMethods.getGangName;
  getHomeComputer = serverMethods.getHomeComputer;
  getNextCompanyPosition = generalMethods.getNextCompanyPosition;
  getUpgradeHomeRamCost = serverMethods.getUpgradeHomeRamCost;
  getUpgradeHomeCoresCost = serverMethods.getUpgradeHomeCoresCost;
  gotoLocation = generalMethods.gotoLocation;
  hasGangWith = gangMethods.hasGangWith;
  hasTorRouter = serverMethods.hasTorRouter;
  hasProgram = generalMethods.hasProgram;
  inGang = gangMethods.inGang;
  isAwareOfGang = gangMethods.isAwareOfGang;
  isQualified = generalMethods.isQualified;
  loseMoney = generalMethods.loseMoney;
  reapplyAllAugmentations = generalMethods.reapplyAllAugmentations;
  reapplyAllSourceFiles = generalMethods.reapplyAllSourceFiles;
  recordMoneySource = generalMethods.recordMoneySource;
  setMoney = generalMethods.setMoney;
  startBladeburner = bladeburnerMethods.startBladeburner;
  startCorporation = corporationMethods.startCorporation;
  startFocusing = generalMethods.startFocusing;
  startGang = gangMethods.startGang;
  takeDamage = generalMethods.takeDamage;
  giveExploit = generalMethods.giveExploit;
  giveAchievement = generalMethods.giveAchievement;
  getCasinoWinnings = generalMethods.getCasinoWinnings;
  quitJob = generalMethods.quitJob;
  hasJob = generalMethods.hasJob;
  createHacknetServer = serverMethods.createHacknetServer;
  queueAugmentation = generalMethods.queueAugmentation;
  receiveInvite = generalMethods.receiveInvite;
  receiveRumor = generalMethods.receiveRumor;
  gainCodingContractReward = generalMethods.gainCodingContractReward;
  stopFocusing = generalMethods.stopFocusing;
  prestigeAugmentation = generalMethods.prestigeAugmentation;
  prestigeSourceFile = generalMethods.prestigeSourceFile;
  calculateSkillProgress = generalMethods.calculateSkillProgress;
  hospitalize = generalMethods.hospitalize;
  checkForFactionInvitations = generalMethods.checkForFactionInvitations;
  setBitNodeNumber = generalMethods.setBitNodeNumber;
  canAccessCotMG = generalMethods.canAccessCotMG;
  sourceFileLvl = generalMethods.sourceFileLvl;
  activeSourceFileLvl = generalMethods.activeSourceFileLvl;
  applyEntropy = augmentationMethods.applyEntropy;
  focusPenalty = generalMethods.focusPenalty;
  initInfiltration = generalMethods.initInfiltration;

  constructor() {
    super();
    // Let's get a hash of some semi-random stuff so we have something unique.
    this.identifier = cyrb53(
      "I-" +
        new Date().getTime() +
        navigator.userAgent +
        window.innerWidth +
        window.innerHeight +
        getRandomIntInclusive(100, 999),
    );
    this.lastAugReset = this.lastNodeReset = Date.now();
  }

  travelCostMoneySource(): MoneySource {
    return "other";
  }

  whoAmI(): string {
    return "Player";
  }

  sleevesSupportingBladeburner(): Sleeve[] {
    return this.sleeves.filter((s) => isSleeveSupportWork(s.currentWork));
  }

  /** Custom load handling */
  static jsonReviver(value: IReviverValue): PlayerObject {
    if (!isReviverObject(value.data)) {
      return null as unknown as PlayerObject;
    }
    const player = Generic_fromJSON(PlayerObject, value.data, PlayerObject.includedKeys);
    // Preserve pre-v3 legacy migration fields for evaluateVersionCompatibility() without expanding includedKeys.
    if (isPlainObject(value.data)) {
      const playerRecord = player as unknown as Record<string, unknown>;
      for (const key of LEGACY_PLAYER_MIGRATION_KEYS) {
        if (Object.hasOwn(value.data, key) && value.data[key] !== undefined) {
          playerRecord[key] = value.data[key];
        }
      }
    }
    // Any statistics that could be infinite would be serialized as null (JSON.stringify(Infinity) is "null")
    player.hp = sanitizePlayerHp(player.hp);
    player.money = sanitizePlayerMoney(player.money);
    player.exp = sanitizeExp(player.exp);
    player.skills = sanitizeSkills(player.skills);
    player.mults = sanitizeMultipliers(player.mults);
    player.persistentIntelligenceData = sanitizePersistentIntelligenceData(player.persistentIntelligenceData);
    player.exploits = sanitizeExploits(player.exploits);

    if (!isMember("CityName", player.city)) {
      player.city = CityName.Sector12;
    }
    if (!isMember("LocationName", player.location)) {
      player.location = LocationName.TravelAgency;
    }

    // Ensure bitNodeOptions and sourceFileOverrides are always well-formed even for legacy or corrupt saves
    const loadedOptions: unknown = player.bitNodeOptions;
    const defaults = defaultBitNodeOptions();
    if (isPlainObject(loadedOptions)) {
      const mergedOptions: BitNodeOptions = { ...defaults, ...(loadedOptions as Partial<BitNodeOptions>) };
      if (!(mergedOptions.sourceFileOverrides instanceof JSONMap)) {
        mergedOptions.sourceFileOverrides = new JSONMap<number, number>();
      } else {
        mergedOptions.sourceFileOverrides = sanitizeSourceFilesMap(mergedOptions.sourceFileOverrides);
      }
      for (const key of BITNODE_OPTION_BOOL_KEYS) {
        if (typeof mergedOptions[key] !== "boolean") {
          mergedOptions[key] = defaults[key];
        }
      }
      if (
        mergedOptions.intelligenceOverride !== undefined &&
        (typeof mergedOptions.intelligenceOverride !== "number" ||
          !Number.isInteger(mergedOptions.intelligenceOverride) ||
          mergedOptions.intelligenceOverride < 0)
      ) {
        mergedOptions.intelligenceOverride = undefined;
      } else if (mergedOptions.intelligenceOverride === 0) {
        mergedOptions.intelligenceOverride = 0;
      }
      player.bitNodeOptions = mergedOptions;
    } else {
      player.bitNodeOptions = defaults;
    }

    // Sanitize arrays & collections against null/non-array/corrupt/duplicate entries
    const dedupeValidFactions = (raw: unknown): FactionName[] => {
      if (!Array.isArray(raw)) {
        return [];
      }
      const seen = new Set<FactionName>();
      const result: FactionName[] = [];
      for (const fac of raw as unknown[]) {
        if (isMember("FactionName", fac) && !seen.has(fac)) {
          seen.add(fac);
          result.push(fac);
        }
      }
      return result;
    };
    player.factions = dedupeValidFactions(player.factions);
    player.factionInvitations = dedupeValidFactions(player.factionInvitations);
    if (!(player.factionRumors instanceof JSONSet)) {
      player.factionRumors = new JSONSet<FactionName>();
    } else {
      for (const rumor of [...player.factionRumors]) {
        if (!isMember("FactionName", rumor)) {
          player.factionRumors.delete(rumor);
        }
      }
    }
    player.sleeves = Array.isArray(player.sleeves)
      ? (player.sleeves as unknown[]).filter((sleeve): sleeve is Sleeve => sleeve instanceof Sleeve)
      : [];
    player.hacknetNodes = Array.isArray(player.hacknetNodes)
      ? (player.hacknetNodes as unknown[]).filter(
          (node): node is HacknetNode | string => typeof node === "string" || node instanceof HacknetNode,
        )
      : [];
    const sanitizedPurchasedServers: string[] = [];
    const seenPurchasedServers = new Set<string>();
    if (Array.isArray(player.purchasedServers)) {
      for (const srv of player.purchasedServers as unknown[]) {
        if (typeof srv !== "string") continue;
        const normalized = srv.toWellFormed();
        if (!seenPurchasedServers.has(normalized)) {
          seenPurchasedServers.add(normalized);
          sanitizedPurchasedServers.push(normalized);
        }
      }
    }
    player.purchasedServers = sanitizedPurchasedServers;
    player.achievements = Array.isArray(player.achievements)
      ? (player.achievements as unknown[]).filter(
          (ach): ach is PlayerAchievement => isPlainObject(ach) && typeof ach.ID === "string",
        )
      : [];
    player.terminalCommandHistory = Array.isArray(player.terminalCommandHistory)
      ? (player.terminalCommandHistory as unknown[]).filter((cmd): cmd is string => typeof cmd === "string")
      : [];

    if (!(player.hashManager instanceof HashManager)) {
      player.hashManager = new HashManager();
    }
    if (!(player.moneySourceA instanceof MoneySourceTracker)) {
      player.moneySourceA = new MoneySourceTracker();
    }
    if (!(player.moneySourceB instanceof MoneySourceTracker)) {
      player.moneySourceB = new MoneySourceTracker();
    }

    if (player.corporation !== null && !(player.corporation instanceof Corporation)) {
      player.corporation = null;
    }
    if (player.gang !== null && !(player.gang instanceof Gang)) {
      player.gang = null;
    }
    if (player.bladeburner !== null && !(player.bladeburner instanceof Bladeburner)) {
      player.bladeburner = null;
    }

    if (typeof player.bitNodeN !== "number" || !validBitNodes.includes(player.bitNodeN)) {
      player.bitNodeN = 1;
    }
    if (typeof player.entropy !== "number" || !Number.isFinite(player.entropy) || player.entropy < 0) {
      player.entropy = 0;
    } else if (player.entropy === 0) {
      player.entropy = 0;
    }
    if (typeof player.karma !== "number" || !Number.isFinite(player.karma)) {
      player.karma = 0;
    } else if (player.karma === 0) {
      player.karma = 0;
    }
    if (
      typeof player.numPeopleKilled !== "number" ||
      !Number.isFinite(player.numPeopleKilled) ||
      player.numPeopleKilled < 0
    ) {
      player.numPeopleKilled = 0;
    } else if (player.numPeopleKilled === 0) {
      player.numPeopleKilled = 0;
    }
    if (
      typeof player.sleevesFromCovenant !== "number" ||
      !Number.isInteger(player.sleevesFromCovenant) ||
      player.sleevesFromCovenant < 0
    ) {
      player.sleevesFromCovenant = 0;
    } else if (player.sleevesFromCovenant === 0) {
      player.sleevesFromCovenant = 0;
    }
    if (typeof player.identifier !== "string") {
      player.identifier = "";
    }
    if (typeof player.lastUpdate !== "number" || !Number.isFinite(player.lastUpdate)) {
      player.lastUpdate = 0;
    } else if (player.lastUpdate === 0) {
      player.lastUpdate = 0;
    }
    if (typeof player.lastSave !== "number" || !Number.isFinite(player.lastSave)) {
      player.lastSave = 0;
    } else if (player.lastSave === 0) {
      player.lastSave = 0;
    }
    if (typeof player.lastAugReset !== "number" || !Number.isFinite(player.lastAugReset)) {
      player.lastAugReset = -1;
    } else if (player.lastAugReset === 0) {
      player.lastAugReset = 0;
    }
    if (typeof player.lastNodeReset !== "number" || !Number.isFinite(player.lastNodeReset)) {
      player.lastNodeReset = -1;
    } else if (player.lastNodeReset === 0) {
      player.lastNodeReset = 0;
    }
    if (
      typeof player.totalPlaytime !== "number" ||
      !Number.isFinite(player.totalPlaytime) ||
      player.totalPlaytime < 0
    ) {
      player.totalPlaytime = 0;
    } else if (player.totalPlaytime === 0) {
      player.totalPlaytime = 0;
    }
    if (
      typeof player.playtimeSinceLastAug !== "number" ||
      !Number.isFinite(player.playtimeSinceLastAug) ||
      player.playtimeSinceLastAug < 0
    ) {
      player.playtimeSinceLastAug = 0;
    } else if (player.playtimeSinceLastAug === 0) {
      player.playtimeSinceLastAug = 0;
    }
    if (
      typeof player.playtimeSinceLastBitnode !== "number" ||
      !Number.isFinite(player.playtimeSinceLastBitnode) ||
      player.playtimeSinceLastBitnode < 0
    ) {
      player.playtimeSinceLastBitnode = 0;
    } else if (player.playtimeSinceLastBitnode === 0) {
      player.playtimeSinceLastBitnode = 0;
    }
    if (typeof player.scriptProdSinceLastAug !== "number" || !Number.isFinite(player.scriptProdSinceLastAug)) {
      player.scriptProdSinceLastAug = 0;
    } else if (player.scriptProdSinceLastAug === 0) {
      player.scriptProdSinceLastAug = 0;
    }

    if (typeof player.has4SData !== "boolean") player.has4SData = false;
    if (typeof player.has4SDataTixApi !== "boolean") player.has4SDataTixApi = false;
    if (typeof player.hasTixApiAccess !== "boolean") player.hasTixApiAccess = false;
    if (typeof player.hasWseAccount !== "boolean") player.hasWseAccount = false;
    if (typeof player.focus !== "boolean") player.focus = false;

    if (player.currentWork !== null && !(player.currentWork instanceof PlayerBaseWork)) {
      player.currentWork = null;
    }

    // Just remove from the save file any augs that have invalid name or corrupt shape
    player.augmentations = sanitizeInstalledAugmentations(player.augmentations, player);
    player.queuedAugmentations = sanitizeQueuedAugmentations(player.queuedAugmentations, player.augmentations);
    player.updateSkillLevels();
    if (player.bladeburner && player.bladeburner.needsStaminaRecalc()) {
      player.bladeburner.calculateMaxStamina(player);
    }
    // Conversion code for Player.sourceFiles is here instead of normal save conversion area because it needs
    // to happen earlier for use in the savegame comparison tool.
    if (Array.isArray(player.sourceFiles)) {
      // Expect pre-2.3 sourcefile format here.
      const entries: [number, number][] = [];
      for (const entry of player.sourceFiles as unknown[]) {
        if (isPlainObject(entry) && isValidSourceFileEntry(entry.n, entry.lvl)) {
          const validLvl = entry.lvl as number;
          entries.push([entry.n, validLvl === 0 ? 0 : validLvl]);
        }
      }
      player.sourceFiles = new JSONMap(entries);
    } else if (!(player.sourceFiles instanceof JSONMap)) {
      player.sourceFiles = new JSONMap<number, number>();
    } else {
      player.sourceFiles = sanitizeSourceFilesMap(player.sourceFiles);
    }
    // Remove any invalid jobs
    const loadedJobs: unknown = player.jobs;
    if (isPlainObject(loadedJobs)) {
      const sanitizedJobs: PartialRecord<CompanyName, JobName> = {};
      for (const [loadedCompanyName, loadedJobName] of Object.entries(loadedJobs)) {
        if (isMember("CompanyName", loadedCompanyName) && isMember("JobName", loadedJobName)) {
          sanitizedJobs[loadedCompanyName] = loadedJobName;
        }
      }
      player.jobs = sanitizedJobs;
    } else {
      player.jobs = {};
    }
    // A bug created ill-formed UTF-16 darknet hostnames that caused the in-game editor to crash. Player.currentServer
    // may point to one of these invalid hostnames. This code migrates the invalid hostnames and protects against
    // similar issues in the future.
    if (typeof player.currentServer !== "string") {
      player.currentServer = SpecialServers.Home;
    } else if (!player.currentServer.isWellFormed()) {
      player.currentServer = player.currentServer.toWellFormed();
    }
    return player;
  }

  // For the time being, infiltration is not part of the save. Also exclude own-property methods so crafted saves
  // cannot overwrite function fields (e.g. calculateSkill, activeSourceFileLvl) during Generic_fromJSON.
  static includedKeys = (() => {
    const keys = makeSerializable("PlayerObject", PlayerObject, { removedKeys: ["infiltration"] });
    if (keys === null) {
      return null;
    }
    const template = new PlayerObject() as unknown as Record<string, unknown>;
    return keys.filter((key) => typeof template[key] !== "function");
  })();
}

registerPlayerObjectConstructor(PlayerObject);
setPlayer(new PlayerObject());
