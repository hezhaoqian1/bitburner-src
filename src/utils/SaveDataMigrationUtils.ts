/**
 * This file contains utility functions that migrate save data. Originally, they were in SaveObject.ts. It's too hard to
 * satisfy all TypeScript's type checks, so we move them into a separate helper file, then disable some lint rules in
 * the entire file. It helps us:
 * - Not have to disable lint rules in SaveObject.ts.
 * - Not have to use "// eslint-disable-next-line" everywhere in these functions.
 */

/* eslint-disable @typescript-eslint/no-unsafe-argument */
/* eslint-disable @typescript-eslint/no-unsafe-call */
/* eslint-disable @typescript-eslint/no-unsafe-member-access */
/* eslint-disable @typescript-eslint/no-unsafe-assignment */

import { Player } from "@player";
import { AugmentationName, CityName, CodingContractName, LocationName, StockSymbol } from "@enums";
import { GetAllServers, GetServer } from "../Server/AllServers";
import { Script } from "../Script/Script";
import { Stock } from "../StockMarket/Stock";
import { StockMarket, SymbolToStockMap } from "../StockMarket/StockMarket";
import { AwardNFG, v1APIBreak } from "./v1APIBreak";
import { Settings } from "../Settings/Settings";
import { defaultMonacoTheme } from "../ScriptEditor/ui/themes";
import { PlayerOwnedAugmentation } from "../Augmentation/PlayerOwnedAugmentation";
import { v2APIBreak } from "./v2APIBreak";
import { Terminal } from "../Terminal";
import { JSONMap, JSONSet } from "../Types/Jsonable";
import { getRecordValues } from "../Types/Record";
import { ServerName } from "../Types/strings";
import { ContentFilePath, ContentFile, ContentFileMap } from "../Paths/ContentFile";
import type { ProgramFilePath } from "../Paths/ProgramFilePath";
import { exportMaterial, upgradeWarehouseCost } from "../Corporation/Actions";
import { hasLegacyArrayDivisions, type Corporation } from "../Corporation/Corporation";
import { defaultMultipliers } from "../PersonObjects/Multipliers";
import { consumeLegacyNfgLevelSum } from "../PersonObjects/Player/PlayerObject";
import { isMember } from "./EnumHelper";
import { getGoSave, loadGo } from "../Go/SaveLoad";
import { showAPIBreaks } from "./APIBreaks/APIBreak";
import { breakInfos261 } from "./APIBreaks/2.6.1";
import { breakingChanges300 } from "./APIBreaks/3.0.0";
import { calculateOfficeSizeUpgradeCost, calculateUpgradeCost } from "../Corporation/helpers";
import type { PositiveInteger } from "../types";
import {
  officeInitialCost,
  officeInitialSize,
  warehouseInitialCost,
  warehouseSizeUpgradeCostBase,
} from "../Corporation/data/Constants";
import { load } from "../db";
import { downloadContentAsFile } from "./FileUtils";
import { initDarkwebServer } from "../DarkNet/api/DarknetEngineApi";
import { Replacer } from "./GenericReviver";
import { breakingChanges301 } from "./APIBreaks/3.0.1";
import { breakingChanges302 } from "./APIBreaks/3.0.2";

/** Function for performing a series of defined replacements. See 0.58.0 for usage */
function convert(code: string, changes: [RegExp, string][]): string {
  for (const change of changes) {
    code = code.replace(change[0], change[1]);
  }
  return code;
}

/** Function for removing whitespace from filenames. See 41 for usage */
function removeWhitespace(
  hostname: ServerName,
  file: ContentFile,
  files: ContentFileMap,
  mapKey: ContentFilePath = file.filename,
): void {
  let filename = file.filename.replace(/\s+/g, "-") as ContentFilePath;
  // avoid filename conflicts
  if (files.has(filename)) {
    const lastSlash = filename.lastIndexOf("/");
    const idx = filename.lastIndexOf(".");
    const hasExt = idx > lastSlash + 1;
    const path = hasExt ? filename.slice(0, idx) : filename;
    const ext = hasExt ? filename.slice(idx) : "";
    let i = 1;
    do {
      filename = `${path}-${i++}${ext}` as ContentFilePath;
    } while (files.has(filename));
  }
  console.warn(`Renamed "${file.filename}" to "${filename}" on ${hostname}.`);
  files.delete(mapKey);
  if (mapKey !== file.filename && files.get(file.filename) === file) {
    files.delete(file.filename);
  }
  file.filename = filename;
  files.set(file.filename, file);
}

function isRecordObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSpringWaterDivision(division: Record<string, unknown>): boolean {
  if (typeof division.industry === "string") {
    return division.industry === "Spring Water";
  }
  return division.type === "Spring Water";
}

function parseVersionSegments(version: string): number[] | null {
  const trimmed = version.trim();
  if (trimmed === "") {
    return [0, 0, 0];
  }
  const parts = trimmed.split(".");
  const segments: number[] = [];
  for (const part of parts) {
    if (!/^\d+$/.test(part)) {
      return null;
    }
    segments.push(Number.parseInt(part, 10));
  }
  return segments;
}

export function compareVersionStrings(a: string, b: string): number {
  const segA = parseVersionSegments(a);
  const segB = parseVersionSegments(b);
  if (segA === null || segB === null) {
    if (a === b) return 0;
    return a < b ? -1 : 1;
  }
  const maxLen = Math.max(segA.length, segB.length);
  for (let i = 0; i < maxLen; ++i) {
    const numA = segA[i] ?? 0;
    const numB = segB[i] ?? 0;
    if (numA !== numB) {
      return numA < numB ? -1 : 1;
    }
  }
  return 0;
}

function sanitizePositiveOverflowCost(cost: number): number {
  if (cost === Number.POSITIVE_INFINITY) {
    return Number.MAX_VALUE;
  }
  return Number.isFinite(cost) && cost > 0 ? cost : 0;
}

function addFiniteRefund(current: number, delta: number): number {
  if (!Number.isFinite(delta) || delta <= 0) {
    return current;
  }
  const next = current + delta;
  return Number.isFinite(next) ? next : Number.MAX_VALUE;
}

function gainSafeMigrationFunds(corp: Corporation, amount: number): void {
  if (!Number.isFinite(amount) || amount <= 0) {
    return;
  }
  if (!Number.isFinite(corp.funds)) {
    corp.funds = 0;
  }
  if (!Number.isFinite(corp.totalAssets)) {
    corp.totalAssets = 0;
  }
  const prevFunds = corp.funds;
  const prevTotalAssets = corp.totalAssets;
  if (!Number.isFinite(prevFunds + amount)) {
    const clampedGain = Math.max(0, Number.MAX_VALUE - prevFunds);
    corp.funds = Number.MAX_VALUE;
    const nextTotalAssets = prevTotalAssets + clampedGain;
    corp.totalAssets = Number.isFinite(nextTotalAssets) ? nextTotalAssets : Number.MAX_VALUE;
    return;
  }
  const willOverflowTotalAssets = !Number.isFinite(prevTotalAssets + amount);
  corp.gainFunds(amount, "force majeure");
  if (willOverflowTotalAssets || !Number.isFinite(corp.totalAssets)) {
    corp.totalAssets = Number.MAX_VALUE;
  }
}

function countValidRecordEntries(record: unknown): number {
  if (!isRecordObject(record)) {
    return 0;
  }
  let count = 0;
  for (const entry of Object.values(record)) {
    if (isRecordObject(entry)) {
      ++count;
    }
  }
  return count;
}

function sanitizeServerFileMaps(): void {
  for (const server of GetAllServers(true)) {
    if (!isRecordObject(server)) {
      continue;
    }
    if (!(server.scripts instanceof Map)) {
      server.scripts = new JSONMap();
    } else {
      for (const [key, script] of server.scripts) {
        const rawScript: unknown = script;
        const hasValidContent =
          rawScript instanceof Script || (isRecordObject(rawScript) && typeof rawScript.content === "string");
        if (
          !isRecordObject(rawScript) ||
          typeof rawScript.code !== "string" ||
          typeof rawScript.filename !== "string" ||
          !hasValidContent
        ) {
          server.scripts.delete(key);
        }
      }
    }
    if (!(server.textFiles instanceof Map)) {
      server.textFiles = new JSONMap();
    } else {
      for (const [key, textFile] of server.textFiles) {
        if (!isRecordObject(textFile) || typeof textFile.filename !== "string") {
          server.textFiles.delete(key);
        }
      }
    }
  }
}

function sanitizePlayerAugmentations(anyPlayer: Record<string, unknown>): void {
  if (!Array.isArray(anyPlayer.augmentations)) {
    anyPlayer.augmentations = [];
    return;
  }
  const sanitized: PlayerOwnedAugmentation[] = [];
  const seenNonRepeatable = new Set<AugmentationName>();
  for (const aug of anyPlayer.augmentations) {
    if (!isRecordObject(aug) || !isMember("AugmentationName", aug.name)) {
      continue;
    }
    const name = aug.name;
    const level: unknown = aug.level;
    if (name === AugmentationName.NeuroFluxGovernor) {
      if (typeof level === "number" && Number.isInteger(level) && level >= 1) {
        sanitized.push(aug as unknown as PlayerOwnedAugmentation);
      }
      continue;
    }
    if (name === AugmentationName.TheThread) {
      if (typeof level === "number" && Number.isInteger(level) && level >= 1) {
        sanitized.push(aug as unknown as PlayerOwnedAugmentation);
      } else {
        sanitized.push({ name, level: 1 });
      }
      continue;
    }
    if (seenNonRepeatable.has(name)) {
      continue;
    }
    seenNonRepeatable.add(name);
    if (level === 1) {
      sanitized.push(aug as unknown as PlayerOwnedAugmentation);
    } else {
      sanitized.push({ name, level: 1 });
    }
  }
  anyPlayer.augmentations = sanitized;
}

function ensurePersonStatContainers(person: Record<string, unknown>): void {
  if (!isRecordObject(person.exp)) {
    person.exp = {
      hacking: 0,
      strength: 0,
      defense: 0,
      dexterity: 0,
      agility: 0,
      charisma: 0,
      intelligence: 0,
    };
  }
  if (!isRecordObject(person.skills)) {
    person.skills = {
      hacking: 1,
      strength: 1,
      defense: 1,
      dexterity: 1,
      agility: 1,
      charisma: 1,
      intelligence: 0,
    };
  }
  if (
    !isRecordObject(person.hp) ||
    typeof person.hp.current !== "number" ||
    !Number.isFinite(person.hp.current) ||
    typeof person.hp.max !== "number" ||
    !Number.isFinite(person.hp.max) ||
    person.hp.max <= 0
  ) {
    person.hp = { current: 10, max: 10 };
  }
  if (!isRecordObject(person.mults)) {
    person.mults = defaultMultipliers();
  }
  if (!isRecordObject(person.persistentIntelligenceData)) {
    person.persistentIntelligenceData = { exp: 0 };
  }
}

function ensurePlayerSourceFilesAndOptions(anyPlayer: Record<string, unknown>): void {
  if (!(anyPlayer.sourceFiles instanceof Map)) {
    anyPlayer.sourceFiles = new JSONMap();
  }
  if (!isRecordObject(anyPlayer.bitNodeOptions)) {
    anyPlayer.bitNodeOptions = {
      sourceFileOverrides: new JSONMap(),
      intelligenceOverride: undefined,
      restrictHomePCUpgrade: false,
      disableGang: false,
      disableCorporation: false,
      disableBladeburner: false,
      disable4SData: false,
      disableHacknetServer: false,
      disableSleeveExpAndAugmentation: false,
    };
  } else if (!(anyPlayer.bitNodeOptions.sourceFileOverrides instanceof Map)) {
    anyPlayer.bitNodeOptions.sourceFileOverrides = new JSONMap();
  }
}

// Makes necessary changes to the loaded/imported data to ensure
// the game stills works with new versions
export async function evaluateVersionCompatibility(ver: string | number): Promise<void> {
  // We have to do this because ts won't let us otherwise
  const anyPlayer = Player as any;
  const legacyNfgSum = consumeLegacyNfgLevelSum(Player);
  if (typeof ver === "string" || (typeof ver === "number" && ver < 52)) {
    sanitizeServerFileMaps();
  }
  if (typeof ver === "string") {
    // This version refactored the Company/job-related code
    if (compareVersionStrings(ver, "0.41.2") <= 0) {
      // Player's company position is now a string
      if (anyPlayer.companyPosition != null && typeof anyPlayer.companyPosition !== "string") {
        const positionName: unknown = isRecordObject(anyPlayer.companyPosition)
          ? typeof anyPlayer.companyPosition.positionName === "string"
            ? anyPlayer.companyPosition.positionName
            : isRecordObject(anyPlayer.companyPosition.data)
            ? anyPlayer.companyPosition.data.positionName
            : undefined
          : undefined;
        anyPlayer.companyPosition = typeof positionName === "string" ? positionName : "";
      }
    }

    // This version allowed players to hold multiple jobs
    if (compareVersionStrings(ver, "0.43.0") < 0) {
      if (
        typeof anyPlayer.companyName === "string" &&
        anyPlayer.companyName !== "" &&
        anyPlayer.companyName !== "__proto__" &&
        anyPlayer.companyName !== "constructor" &&
        anyPlayer.companyName !== "prototype" &&
        typeof anyPlayer.companyPosition === "string" &&
        anyPlayer.companyPosition !== ""
      ) {
        if (!isRecordObject(anyPlayer.jobs)) {
          anyPlayer.jobs = {};
        }
        anyPlayer.jobs[anyPlayer.companyName] = anyPlayer.companyPosition;
      }

      delete anyPlayer.companyPosition;
    }
    if (compareVersionStrings(ver, "0.56.0") < 0) {
      if (Array.isArray(anyPlayer.queuedAugmentations)) {
        for (const q of anyPlayer.queuedAugmentations) {
          if (isRecordObject(q) && q.name === "Graphene BranchiBlades Upgrade") {
            q.name = "Graphene BrachiBlades Upgrade";
          }
        }
      }
      if (Array.isArray(anyPlayer.augmentations)) {
        for (const q of anyPlayer.augmentations) {
          if (isRecordObject(q) && q.name === "Graphene BranchiBlades Upgrade") {
            q.name = "Graphene BrachiBlades Upgrade";
          }
        }
      }
    }
    if (compareVersionStrings(ver, "0.56.1") < 0) {
      if (anyPlayer.bladeburner === 0) {
        anyPlayer.bladeburner = null;
      }
      if (anyPlayer.gang === 0) {
        anyPlayer.gang = null;
      }
      // convert all Messages to just filename to save space.
      const home: unknown = GetServer("home");
      if (isRecordObject(home) && Array.isArray(home.messages)) {
        for (let i = 0; i < home.messages.length; i++) {
          const msg: unknown = home.messages[i];
          if (isRecordObject(msg) && typeof msg.filename === "string" && msg.filename) {
            home.messages[i] = msg.filename;
          }
        }
      }
    }
    if (compareVersionStrings(ver, "0.58.0") < 0) {
      const changes: [RegExp, string][] = [
        [/getStockSymbols/g, "stock.getSymbols"],
        [/getStockPrice/g, "stock.getPrice"],
        [/getStockAskPrice/g, "stock.getAskPrice"],
        [/getStockBidPrice/g, "stock.getBidPrice"],
        [/getStockPosition/g, "stock.getPosition"],
        [/getStockMaxShares/g, "stock.getMaxShares"],
        [/getStockPurchaseCost/g, "stock.getPurchaseCost"],
        [/getStockSaleGain/g, "stock.getSaleGain"],
        [/buyStock/g, "stock.buy"],
        [/sellStock/g, "stock.sell"],
        [/shortStock/g, "stock.short"],
        [/sellShort/g, "stock.sellShort"],
        [/placeOrder/g, "stock.placeOrder"],
        [/cancelOrder/g, "stock.cancelOrder"],
        [/getOrders/g, "stock.getOrders"],
        [/getStockVolatility/g, "stock.getVolatility"],
        [/getStockForecast/g, "stock.getForecast"],
        [/purchase4SMarketData/g, "stock.purchase4SMarketData"],
        [/purchase4SMarketDataTixApi/g, "stock.purchase4SMarketDataTixApi"],
      ];
      for (const server of GetAllServers()) {
        if (!isRecordObject(server) || !(server.scripts instanceof Map)) continue;
        for (const script of server.scripts.values()) {
          if (!isRecordObject(script) || typeof script.code !== "string") continue;
          script.content = convert(script.code, changes);
        }
      }
    }
    if (GetServer("home")) {
      v1APIBreak();
    }
    ver = 1;
  }
  if (typeof ver !== "number") return;
  if (ver < 2) {
    sanitizePlayerAugmentations(anyPlayer);
    ensurePersonStatContainers(anyPlayer);
    ensurePlayerSourceFilesAndOptions(anyPlayer);
    if (!Array.isArray(anyPlayer.factions)) {
      anyPlayer.factions = [];
    }
    AwardNFG(10);
    Player.reapplyAllAugmentations();
    Player.reapplyAllSourceFiles();
  }
  if (ver < 3) {
    const parsedMoney = parseFloat(anyPlayer.money);
    anyPlayer.money = Number.isFinite(parsedMoney) ? (parsedMoney === 0 ? 0 : parsedMoney) : 0;
  }
  if (ver < 9) {
    if (isRecordObject(StockMarket) && Object.hasOwn(StockMarket, "Joes Guns")) {
      const s: unknown = StockMarket["Joes Guns"];
      delete StockMarket["Joes Guns"];
      if (s instanceof Stock) {
        (s as { name: string }).name = LocationName.Sector12JoesGuns;
        StockMarket[LocationName.Sector12JoesGuns] = s;
        SymbolToStockMap[StockSymbol[LocationName.Sector12JoesGuns]] = s;
      }
    }
  }
  if (ver < 10) {
    // Augmentation name was changed in 0.56.0 but sleeves aug list was missed.
    if (Array.isArray(anyPlayer.sleeves)) {
      for (const sleeve of anyPlayer.sleeves) {
        if (!isRecordObject(sleeve) || !Array.isArray(sleeve.augmentations)) continue;
        for (const augmentation of sleeve.augmentations) {
          if (!isRecordObject(augmentation)) continue;
          if (augmentation.name !== "Graphene BranchiBlades Upgrade") continue;
          augmentation.name = "Graphene BrachiBlades Upgrade";
        }
      }
    }
  }
  if (ver < 12) {
    if (anyPlayer.resleeves !== undefined) {
      delete anyPlayer.resleeves;
    }
  }

  if (ver < 15) {
    Settings.EditorTheme = structuredClone(defaultMonacoTheme);
  }
  //Fix contract names
  if (ver < 16) {
    //Iterate over all contracts on all servers
    for (const server of GetAllServers()) {
      if (!isRecordObject(server) || !Array.isArray(server.contracts)) continue;
      for (const contract of server.contracts) {
        if (!isRecordObject(contract)) continue;
        //Rename old "HammingCodes: Integer to encoded Binary" contracts
        //to "HammingCodes: Integer to Encoded Binary"
        if ((contract.type as string) == "HammingCodes: Integer to encoded Binary") {
          contract.type = CodingContractName.HammingCodesIntegerToEncodedBinary;
        }
      }
    }
  }

  const v22StatKeys = ["hacking", "strength", "defense", "dexterity", "agility", "charisma", "intelligence"] as const;

  const toNonNegativeFinite = (value: unknown): number | null => {
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
      return null;
    }
    return value === 0 ? 0 : value;
  };

  const hasValidHp = (hp: unknown): boolean =>
    hp != null &&
    typeof hp === "object" &&
    !Array.isArray(hp) &&
    typeof (hp as { current?: unknown }).current === "number" &&
    Number.isFinite((hp as { current: number }).current) &&
    (hp as { current: number }).current > 0 &&
    typeof (hp as { max?: unknown }).max === "number" &&
    Number.isFinite((hp as { max: number }).max) &&
    (hp as { max: number }).max > 0;

  const ensureExpObject = (person: any): void => {
    if (person.exp == null || typeof person.exp !== "object" || Array.isArray(person.exp)) {
      person.exp = {
        hacking: 0,
        strength: 0,
        defense: 0,
        dexterity: 0,
        agility: 0,
        charisma: 0,
        intelligence: 0,
      };
    }
  };

  let v22Migrated = false;
  const v22PlayerBreak = () => {
    if (v22Migrated) return;
    v22Migrated = true;

    const migratePersonV22 = (person: any): void => {
      // Preserve valid finite positive HP; only default to 1/1 if missing or corrupt.
      if (!hasValidHp(person.hp)) {
        person.hp = { current: 1, max: 1 };
      }

      // Safely transfer finite legacy *_exp fields while preserving existing finite exp.* values.
      ensureExpObject(person);
      for (const stat of v22StatKeys) {
        const legacyKey = `${stat}_exp`;
        const legacyVal = toNonNegativeFinite(person[legacyKey]);
        if (legacyVal !== null) {
          person.exp[stat] = legacyVal;
        } else {
          person.exp[stat] = toNonNegativeFinite(person.exp[stat]) ?? 0;
        }
        if (Object.hasOwn(person, legacyKey)) {
          Reflect.deleteProperty(person, legacyKey);
        }
      }
    };

    migratePersonV22(anyPlayer);
    Player.updateSkillLevels();
    if (Array.isArray(anyPlayer.sleeves)) {
      for (const sleeve of anyPlayer.sleeves) {
        if (sleeve == null || typeof sleeve !== "object") continue;
        migratePersonV22(sleeve);
        if (!isRecordObject(sleeve.mults)) {
          sleeve.mults = defaultMultipliers();
        }
        if (
          Array.isArray(sleeve.augmentations) &&
          sleeve.augmentations.length > 0 &&
          typeof sleeve.reapplyAllAugmentations === "function"
        ) {
          sleeve.reapplyAllAugmentations();
        }
        if (typeof sleeve.updateSkillLevels === "function") {
          sleeve.updateSkillLevels();
        }
      }
    }
  };

  let reappliedPlayerMults = false;

  // Fix bugged NFG accumulation in owned augmentations
  if (ver < 17) {
    sanitizePlayerAugmentations(anyPlayer);
    ensurePlayerSourceFilesAndOptions(anyPlayer);
    if (!isRecordObject(anyPlayer.skills)) {
      anyPlayer.skills = {
        hacking: 1,
        strength: 1,
        defense: 1,
        dexterity: 1,
        agility: 1,
        charisma: 1,
        intelligence: 0,
      };
    }
    if (!isRecordObject(anyPlayer.mults)) {
      anyPlayer.mults = defaultMultipliers();
    }
    if (!Array.isArray(anyPlayer.factions)) {
      anyPlayer.factions = [];
    }
    const ownedNFGs = Player.augmentations.filter((aug) => aug.name === AugmentationName.NeuroFluxGovernor);
    const newNFG = new PlayerOwnedAugmentation(AugmentationName.NeuroFluxGovernor);
    newNFG.level = 0;

    if (legacyNfgSum !== undefined) {
      const v2Bonus = ver < 2 ? 10 : 0;
      newNFG.level = Math.min(Number.MAX_SAFE_INTEGER, legacyNfgSum + v2Bonus);
    } else {
      for (const nfg of ownedNFGs) {
        if (typeof nfg.level === "number" && Number.isFinite(nfg.level) && nfg.level > 0) {
          newNFG.level = Math.min(Number.MAX_SAFE_INTEGER, newNFG.level + nfg.level);
        }
      }
    }

    const nonNFGs = Player.augmentations.filter((aug) => aug.name !== AugmentationName.NeuroFluxGovernor);
    Player.augmentations = newNFG.level > 0 ? [...nonNFGs, newNFG] : nonNFGs;

    v22PlayerBreak();
    Player.reapplyAllAugmentations();
    Player.reapplyAllSourceFiles();
    reappliedPlayerMults = true;
  }

  if (ver < 21) {
    // 2.0.0 work rework
    sanitizePlayerAugmentations(anyPlayer);
    ensurePlayerSourceFilesAndOptions(anyPlayer);
    if (!isRecordObject(anyPlayer.skills)) {
      anyPlayer.skills = {
        hacking: 1,
        strength: 1,
        defense: 1,
        dexterity: 1,
        agility: 1,
        charisma: 1,
        intelligence: 0,
      };
    }
    if (!isRecordObject(anyPlayer.mults)) {
      anyPlayer.mults = defaultMultipliers();
    }
    if (!Array.isArray(anyPlayer.factions)) {
      anyPlayer.factions = [];
    }
    AwardNFG(10);
    const create: unknown = anyPlayer.createProgramName;
    if (typeof create === "string" && isMember("CompletedProgramName", create)) {
      const home = GetServer("home");
      if (home && typeof home.pushProgram === "function") {
        home.pushProgram(create as ProgramFilePath);
      }
    }
    const graft = anyPlayer.graftAugmentationName;
    if (typeof graft === "string" && isMember("AugmentationName", graft)) {
      const isRepeatable = graft === AugmentationName.NeuroFluxGovernor || graft === AugmentationName.TheThread;
      const existing = Player.augmentations.find((aug) => aug.name === graft);
      if (isRepeatable && existing) {
        existing.level = Math.min(Number.MAX_SAFE_INTEGER, existing.level + 1);
      } else if (!existing) {
        Player.augmentations.push({ name: graft, level: 1 });
      }
    }
    v22PlayerBreak();
    Player.reapplyAllAugmentations();
    Player.reapplyAllSourceFiles();
    reappliedPlayerMults = true;
  }
  if (ver < 22) {
    if (!isRecordObject(anyPlayer.skills)) {
      anyPlayer.skills = {
        hacking: 1,
        strength: 1,
        defense: 1,
        dexterity: 1,
        agility: 1,
        charisma: 1,
        intelligence: 0,
      };
    }
    if (!isRecordObject(anyPlayer.mults)) {
      anyPlayer.mults = defaultMultipliers();
    }
    v22PlayerBreak();
    if (!reappliedPlayerMults) {
      sanitizePlayerAugmentations(anyPlayer);
      ensurePlayerSourceFilesAndOptions(anyPlayer);
      if (!Array.isArray(anyPlayer.factions)) {
        anyPlayer.factions = [];
      }
      Player.reapplyAllAugmentations();
      Player.reapplyAllSourceFiles();
      reappliedPlayerMults = true;
    }
    if (GetServer("home")) {
      v2APIBreak();
    }
  }
  if (ver < 23) {
    anyPlayer.currentWork = null;
  }
  if (ver < 25) {
    const removePlayerFields = [
      "hacking_chance_mult",
      "hacking_speed_mult",
      "hacking_money_mult",
      "hacking_grow_mult",
      "hacking_mult",
      "strength_mult",
      "defense_mult",
      "dexterity_mult",
      "agility_mult",
      "charisma_mult",
      "hacking_exp_mult",
      "strength_exp_mult",
      "defense_exp_mult",
      "dexterity_exp_mult",
      "agility_exp_mult",
      "charisma_exp_mult",
      "company_rep_mult",
      "faction_rep_mult",
      "crime_money_mult",
      "crime_success_mult",
      "work_money_mult",
      "hacknet_node_money_mult",
      "hacknet_node_purchase_cost_mult",
      "hacknet_node_ram_cost_mult",
      "hacknet_node_core_cost_mult",
      "hacknet_node_level_cost_mult",
      "bladeburner_max_stamina_mult",
      "bladeburner_stamina_gain_mult",
      "bladeburner_analysis_mult",
      "bladeburner_success_chance_mult",
      "hacking_exp",
      "strength_exp",
      "defense_exp",
      "dexterity_exp",
      "agility_exp",
      "charisma_exp",
      "intelligence_exp",
      "companyName",
      "isWorking",
      "workType",
      "workCostMult",
      "workExpMult",
      "currentWorkFactionName",
      "currentWorkFactionDescription",
      "workHackExpGainRate",
      "workStrExpGainRate",
      "workDefExpGainRate",
      "workDexExpGainRate",
      "workAgiExpGainRate",
      "workChaExpGainRate",
      "workRepGainRate",
      "workMoneyGainRate",
      "workMoneyLossRate",
      "workHackExpGained",
      "workStrExpGained",
      "workDefExpGained",
      "workDexExpGained",
      "workAgiExpGained",
      "workChaExpGained",
      "workRepGained",
      "workMoneyGained",
      "createProgramName",
      "createProgramReqLvl",
      "graftAugmentationName",
      "timeWorkedGraftAugmentation",
      "className",
      "crimeType",
      "timeWorked",
      "timeWorkedCreateProgram",
      "timeNeededToCompleteWork",
      "factionWorkType",
      "committingCrimeThruSingFn",
      "singFnCrimeWorkerScript",
      "hacking",
      "max_hp",
      "strength",
      "defense",
      "dexterity",
      "agility",
      "charisma",
      "intelligence",
    ];
    const removeSleeveFields = [
      "gymStatType",
      "bbAction",
      "bbContract",
      "hacking",
      "strength",
      "defense",
      "dexterity",
      "agility",
      "charisma",
      "intelligence",
      "max_hp",
      "hacking_exp",
      "strength_exp",
      "defense_exp",
      "dexterity_exp",
      "agility_exp",
      "charisma_exp",
      "intelligence_exp",
      "hacking_mult",
      "strength_mult",
      "defense_mult",
      "dexterity_mult",
      "agility_mult",
      "charisma_mult",
      "hacking_exp_mult",
      "strength_exp_mult",
      "defense_exp_mult",
      "dexterity_exp_mult",
      "agility_exp_mult",
      "charisma_exp_mult",
      "hacking_chance_mult",
      "hacking_speed_mult",
      "hacking_money_mult",
      "hacking_grow_mult",
      "company_rep_mult",
      "faction_rep_mult",
      "crime_money_mult",
      "crime_success_mult",
      "work_money_mult",
      "hacknet_node_money_mult",
      "hacknet_node_purchase_cost_mult",
      "hacknet_node_ram_cost_mult",
      "hacknet_node_core_cost_mult",
      "hacknet_node_level_cost_mult",
      "bladeburner_max_stamina_mult",
      "bladeburner_stamina_gain_mult",
      "bladeburner_analysis_mult",
      "bladeburner_success_chance_mult",
      "className",
      "crimeType",
      "currentTask",
      "currentTaskLocation",
      "currentTaskMaxTime",
      "currentTaskTime",
      "earningsForSleeves",
      "earningsForPlayer",
      "earningsForTask",
      "factionWorkType",
      "gainRatesForTask",
      "logs",
    ];
    const mergeLegacyIntelligenceExp = (person: any): void => {
      ensureExpObject(person);
      const baseIntExp = toNonNegativeFinite(person.exp.intelligence) ?? 0;
      const rawIntExp: unknown = person.intelligence_exp;
      const parsedIntExp =
        typeof rawIntExp === "number"
          ? rawIntExp
          : typeof rawIntExp === "string" && rawIntExp.trim() !== ""
          ? Number(rawIntExp)
          : 0;
      const intExp = toNonNegativeFinite(parsedIntExp) ?? 0;
      const nextIntExp = baseIntExp + intExp;
      person.exp.intelligence = Number.isFinite(nextIntExp) ? nextIntExp : Number.MAX_VALUE;
    };

    mergeLegacyIntelligenceExp(anyPlayer);
    for (const field of removePlayerFields) {
      // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
      delete anyPlayer[field];
    }
    if (Array.isArray(anyPlayer.sleeves)) {
      for (const sleeve of anyPlayer.sleeves) {
        if (sleeve == null || typeof sleeve !== "object") continue;
        mergeLegacyIntelligenceExp(sleeve);
        for (const field of removeSleeveFields) {
          // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
          delete sleeve[field];
        }
      }
    }
  }
  if (ver < 27) {
    // Prior to v2.2.0, sleeve shock was 0 to 100 internally but displayed as 100 to 0. This unifies them as 100 to 0.
    if (Array.isArray(Player.sleeves)) {
      for (const sleeve of Player.sleeves) {
        if (!isRecordObject(sleeve)) continue;
        if (typeof sleeve.shock === "number" && Number.isFinite(sleeve.shock)) {
          const inverted = 100 - sleeve.shock;
          sleeve.shock = Math.max(0, Math.min(100, inverted));
        }
      }
    }
  }
  // Some 2.3 changes are actually in BaseServer.js fromJSONBase function
  if (ver < 31) {
    Terminal.warn(
      "Migrating save to v2.3.0: saved running scripts were stopped due to directory/file path changes. Check v2.3FileChanges/ on your servers if any paths were moved, then restart your scripts.",
    );
    for (const server of GetAllServers(true)) {
      if (!isRecordObject(server)) continue;
      // Do not load any saved scripts on migration
      server.savedScripts = [];
    }
    if (isRecordObject(anyPlayer.hashManager) && isRecordObject(anyPlayer.hashManager.upgrades)) {
      anyPlayer.hashManager.upgrades["Company Favor"] ??= 0;
    }
    if (!anyPlayer.lastAugReset || anyPlayer.lastAugReset === -1) {
      const nextLastAugReset = anyPlayer.lastUpdate - anyPlayer.playtimeSinceLastAug;
      anyPlayer.lastAugReset = Number.isFinite(nextLastAugReset) ? nextLastAugReset : -1;
    }
    if (!anyPlayer.lastNodeReset || anyPlayer.lastNodeReset === -1) {
      const nextLastNodeReset = anyPlayer.lastUpdate - anyPlayer.playtimeSinceLastBitnode;
      anyPlayer.lastNodeReset = Number.isFinite(nextLastNodeReset) ? nextLastNodeReset : -1;
    }

    // Reset corporation to new format.
    const oldCorp = anyPlayer.corporation;
    if (isRecordObject(oldCorp) && (Array.isArray(oldCorp.divisions) || hasLegacyArrayDivisions(oldCorp))) {
      // Corp needs to be reset to new format, just keep some valuation data
      let valuation = Number(oldCorp.valuation) * 2 + Number(oldCorp.revenue) * 100;
      if (!Number.isFinite(valuation) || valuation < 0) valuation = 300e9;
      const corpName = typeof oldCorp.name === "string" && oldCorp.name.length > 0 ? oldCorp.name : "The Corporation";
      if (typeof oldCorp.shareSaleCooldown !== "number" || !Number.isFinite(oldCorp.shareSaleCooldown)) {
        oldCorp.shareSaleCooldown = 0;
      }
      ensurePlayerSourceFilesAndOptions(anyPlayer);
      Player.startCorporation(corpName, !!oldCorp.seedFunded);
      if (Player.corporation) {
        gainSafeMigrationFunds(Player.corporation, valuation);
      }
      Terminal.warn(
        "Migrating corporation from pre-v2.3.0: Corporation was reset to the v2.3+ format, and its estimated valuation has been refunded to Corporation funds.",
      );
    }
    // End 2.3 changes
  }
  //2.3 hotfix changes and 2.3.1 changes
  if (ver < 32) {
    // Sanitize corporation exports
    let anyExportsFailed = false;
    if (isRecordObject(Player.corporation) && Player.corporation.divisions instanceof Map) {
      for (const division of Player.corporation.divisions.values()) {
        if (!isRecordObject(division) || !isRecordObject(division.warehouses)) continue;
        for (const warehouse of getRecordValues(division.warehouses)) {
          if (!isRecordObject(warehouse) || !isRecordObject(warehouse.materials)) continue;
          for (const material of getRecordValues(warehouse.materials)) {
            if (!isRecordObject(material)) continue;
            const originalExports: unknown = material.exports;
            // Clear all exports for the material
            material.exports = [];
            if (!Array.isArray(originalExports)) continue;
            for (const originalExport of originalExports) {
              // Throw if there was a failure re-establishing an export
              try {
                if (!isRecordObject(originalExport) || typeof originalExport.division !== "string") {
                  throw new Error("Invalid export entry");
                }
                const targetDivision = Player.corporation.divisions.get(originalExport.division);
                if (!targetDivision) throw new Error(`Target division ${originalExport.division} did not exist`);
                // Set the export again. ExportMaterial throws on failure
                exportMaterial(
                  targetDivision,
                  originalExport.city as CityName,
                  material,
                  originalExport.amount as string,
                );
              } catch (e) {
                anyExportsFailed = true;
                // We just need the text error, not a full stack trace
                console.error(
                  `Failed to load export of material ${material.name} (${division.name} ${warehouse.city})
Original export details: ${JSON.stringify(originalExport)}
Error: ${e}`,
                  e,
                );
              }
            }
          }
        }
      }
    }
    if (anyExportsFailed) {
      Terminal.error(
        "Some corporation material exports failed to validate while loading and were removed. Re-check export routes in Corporation -> Warehouse (open DevTools console for the removed entries).",
      );
    }
  }
  if (ver < 33) {
    // 2.4.0 fixed what should be the last issue with scripts having the wrong server assigned
    for (const server of GetAllServers(true)) {
      if (!isRecordObject(server) || !(server.scripts instanceof Map)) continue;
      for (const script of server.scripts.values()) {
        if (!isRecordObject(script)) continue;
        if (script.server !== server.hostname) {
          console.warn(
            `Detected script ${script.filename} on ${server.hostname} with incorrect server property: ${script.server}. Repairing.`,
          );
          script.server = server.hostname;
        }
      }
    }
  }
  v2_60: if (ver < 38 && "go" in Player) {
    const goData: unknown = Player.go;
    // Remove outdated savedata
    delete Player.go;
    // Attempt to load back in at least the stats object. The current game will not be loaded.
    if (!isRecordObject(goData)) break v2_60;
    const stats: unknown = isRecordObject(goData.status)
      ? goData.status
      : isRecordObject(goData.stats)
      ? goData.stats
      : null;
    if (!isRecordObject(stats)) break v2_60;
    const freshSaveData = getGoSave();
    for (const [opponent, opponentStats] of Object.entries(stats)) {
      if (
        opponent === "__proto__" ||
        opponent === "constructor" ||
        opponent === "prototype" ||
        !isMember("GoOpponent", opponent) ||
        !isRecordObject(opponentStats)
      ) {
        continue;
      }
      (freshSaveData.stats as Record<string, unknown>)[opponent] = opponentStats;
    }
    // As of this writing (version 52), Go data does not include any classes
    // so it does not need a replacer. However, the generic replacer is used
    // so that this case isn't missed if this ever changes.
    loadGo(JSON.stringify(freshSaveData, Replacer));
  }
  if (ver < 39) {
    if (GetServer("home")) {
      showAPIBreaks("2.6.1", breakInfos261);
    }
  }
  if (ver < 42) {
    // All whitespace except for spaces was allowed in filenames
    let renamedCount = 0;
    for (const server of GetAllServers(true)) {
      if (!isRecordObject(server)) continue;
      if (server.scripts instanceof Map) {
        for (const [key, script] of [...server.scripts.entries()]) {
          if (!isRecordObject(script) || typeof script.filename !== "string" || !/\s/.test(script.filename)) continue;
          removeWhitespace(server.hostname, script, server.scripts, key);
          ++renamedCount;
        }
      }
      if (server.textFiles instanceof Map) {
        for (const [key, textFile] of [...server.textFiles.entries()]) {
          if (!isRecordObject(textFile) || typeof textFile.filename !== "string" || !/\s/.test(textFile.filename)) {
            continue;
          }
          removeWhitespace(server.hostname, textFile, server.textFiles, key);
          ++renamedCount;
        }
      }
    }
    if (renamedCount > 0) {
      Terminal.error(
        `Renamed ${renamedCount} script/text file(s) containing whitespace (replaced whitespace with '-'). Update any scripts that reference the old filenames; see DevTools console for the full rename list.`,
      );
    }
  }
  // Migrate save data related to the breaking changes in the first beta of v3.0.0.
  if (ver < 44) {
    try {
      /**
       * Backup pre-v3 save data. We must use the data in IndexedDB instead of calling saveObject.getSaveData().
       * getSaveData() returns data in v3 format, so the exported data will not be importable in pre-v3.
       */
      const saveData = await load(true);
      if (saveData !== undefined) {
        downloadContentAsFile(saveData, `bitburnerSave_backup_2.8.1_${Math.round(Player.lastUpdate / 1000)}.json.gz`);
      } else {
        console.error("Cannot back up save data before migrating to v3. The save data is somehow undefined.");
      }
    } catch (error) {
      console.error("Cannot export pre-v3 save data", error);
    }
    if (Player.corporation) {
      // Remove and refund DreamSense
      const rawUpgrades: unknown = Player.corporation.upgrades;
      if (isRecordObject(rawUpgrades)) {
        for (const [name, upgrade] of Object.entries(rawUpgrades)) {
          if (name !== "DreamSense") {
            continue;
          }
          if (
            isRecordObject(upgrade) &&
            typeof upgrade.level === "number" &&
            Number.isFinite(upgrade.level) &&
            upgrade.level > 0
          ) {
            const cost = sanitizePositiveOverflowCost(
              calculateUpgradeCost(4e9, 1.1, 0, upgrade.level as PositiveInteger),
            );
            gainSafeMigrationFunds(Player.corporation, cost);
          }
        }
        Reflect.deleteProperty(rawUpgrades, "DreamSense");
      }

      // Remove and refund Spring Water divisions
      const rawDivisions: unknown = Player.corporation.divisions;
      if (rawDivisions instanceof Map) {
        for (const [divisionKey, division] of rawDivisions.entries()) {
          if (!isRecordObject(division)) {
            continue;
          }
          if (isSpringWaterDivision(division)) {
            // Refund division
            let refund = 0;
            refund = addFiniteRefund(refund, 10e9);

            if (isRecordObject(division.offices)) {
              for (const [cityKey, office] of Object.entries(division.offices)) {
                if (!isRecordObject(office)) {
                  continue;
                }
                // Refund office
                const officeCity = typeof office.city === "string" && office.city.length > 0 ? office.city : cityKey;
                if (officeCity !== CityName.Sector12) {
                  refund = addFiniteRefund(refund, officeInitialCost);
                }
                if (
                  typeof office.size === "number" &&
                  Number.isFinite(office.size) &&
                  office.size > officeInitialSize
                ) {
                  const sizeIncrease = Math.floor(office.size - officeInitialSize);
                  if (sizeIncrease > 0) {
                    const officeCost = sanitizePositiveOverflowCost(
                      calculateOfficeSizeUpgradeCost(officeInitialSize, sizeIncrease as PositiveInteger),
                    );
                    refund = addFiniteRefund(refund, officeCost);
                  }
                }
              }
            }

            if (isRecordObject(division.warehouses)) {
              for (const [cityKey, warehouse] of Object.entries(division.warehouses)) {
                if (!isRecordObject(warehouse)) {
                  continue;
                }
                // Refund warehouse
                const warehouseCity =
                  typeof warehouse.city === "string" && warehouse.city.length > 0 ? warehouse.city : cityKey;
                if (warehouseCity !== CityName.Sector12) {
                  refund = addFiniteRefund(refund, warehouseInitialCost);
                }
                if (typeof warehouse.level === "number" && Number.isFinite(warehouse.level) && warehouse.level > 1) {
                  const upgradeCount = Math.floor(warehouse.level) - 1;
                  if (
                    upgradeCount > 0 &&
                    Number.isFinite((warehouseSizeUpgradeCostBase * Math.pow(1.07, 2 + upgradeCount)) / 0.07)
                  ) {
                    refund = addFiniteRefund(refund, upgradeWarehouseCost(1, upgradeCount));
                  }
                }
                // Refund material
                if (isRecordObject(warehouse.materials)) {
                  for (const material of Object.values(warehouse.materials)) {
                    if (!isRecordObject(material)) {
                      continue;
                    }
                    if (
                      typeof material.stored !== "number" ||
                      !Number.isFinite(material.stored) ||
                      material.stored <= 0 ||
                      typeof material.marketPrice !== "number" ||
                      !Number.isFinite(material.marketPrice) ||
                      material.marketPrice <= 0
                    ) {
                      continue;
                    }
                    refund = addFiniteRefund(refund, material.stored * material.marketPrice);
                  }
                }
              }
            }

            gainSafeMigrationFunds(Player.corporation, refund);
            rawDivisions.delete(divisionKey);
          } else {
            // Remove export routes
            if (!isRecordObject(division.warehouses)) {
              continue;
            }
            for (const warehouse of Object.values(division.warehouses)) {
              if (!isRecordObject(warehouse) || !isRecordObject(warehouse.materials)) {
                continue;
              }
              for (const material of Object.values(warehouse.materials)) {
                if (!isRecordObject(material) || !Array.isArray(material.exports)) {
                  continue;
                }
                for (let i = material.exports.length - 1; i >= 0; --i) {
                  const exportRoute: unknown = material.exports[i];
                  if (!isRecordObject(exportRoute) || typeof exportRoute.division !== "string") {
                    material.exports.splice(i, 1);
                    continue;
                  }
                  const targetDivision: unknown = rawDivisions.get(exportRoute.division);
                  if (isRecordObject(targetDivision) && !isSpringWaterDivision(targetDivision)) {
                    continue;
                  }
                  material.exports.splice(i, 1);
                }
              }
            }
          }
        }

        let remainingOfficesAndWarehouses = 0;
        for (const remainingDivision of rawDivisions.values()) {
          if (!isRecordObject(remainingDivision)) {
            continue;
          }
          remainingOfficesAndWarehouses += countValidRecordEntries(remainingDivision.offices);
          remainingOfficesAndWarehouses += countValidRecordEntries(remainingDivision.warehouses);
        }
        Player.corporation.numberOfOfficesAndWarehouses = remainingOfficesAndWarehouses;
      } else {
        Player.corporation.numberOfOfficesAndWarehouses = 0;
      }

      // Remove and refund VeChain
      const rawUnlocks: unknown = Player.corporation.unlocks;
      if (rawUnlocks instanceof Set && rawUnlocks.has("VeChain")) {
        gainSafeMigrationFunds(Player.corporation, 10e9);
        rawUnlocks.delete("VeChain");
      }
    }
  }
  if (ver < 45) {
    if (GetServer("home")) {
      initDarkwebServer();
    }
  }
  if (ver < 47) {
    const factions = Array.isArray(Player.factions) ? Player.factions : [];
    const invitations = Array.isArray(Player.factionInvitations) ? Player.factionInvitations : [];
    if (!(Player.factionRumors instanceof Set)) {
      Player.factionRumors = new JSONSet();
    }
    for (const faction of [...factions, ...invitations]) {
      if (typeof faction === "string") {
        Player.factionRumors.add(faction);
      }
    }
    ensurePlayerSourceFilesAndOptions(anyPlayer);
    const people = Array.isArray(Player.sleeves) ? [Player, ...Player.sleeves] : [Player];
    for (const person of people) {
      if (!isRecordObject(person)) continue;
      if (!isRecordObject(person.persistentIntelligenceData)) {
        person.persistentIntelligenceData = { exp: 0 };
      }
      ensureExpObject(person);
      if (!isRecordObject(person.skills)) {
        person.skills = {
          hacking: 1,
          strength: 1,
          defense: 1,
          dexterity: 1,
          agility: 1,
          charisma: 1,
          intelligence: 0,
        };
      }
      person.persistentIntelligenceData.exp = toNonNegativeFinite(person.exp.intelligence) ?? 0;
      if (typeof person.overrideIntelligence === "function") {
        person.overrideIntelligence();
      }
    }
  }
  if (ver < 49) {
    const sf5Level = Player.sourceFiles instanceof Map ? Player.sourceFileLvl(5) : 0;
    if (sf5Level === 0 && Player.bitNodeN !== 5) {
      const people = Array.isArray(Player.sleeves) ? [Player, ...Player.sleeves] : [Player];
      for (const person of people) {
        if (!isRecordObject(person)) continue;
        if (isRecordObject(person.persistentIntelligenceData)) {
          person.persistentIntelligenceData.exp = 0;
        }
        if (isRecordObject(person.exp)) {
          person.exp.intelligence = 0;
        }
        if (isRecordObject(person.skills)) {
          person.skills.intelligence = 0;
        }
      }
    }
    if (GetServer("home")) {
      showAPIBreaks("3.0.0", breakingChanges300);
    }
  }
  if (ver < 51) {
    if (GetServer("home")) {
      showAPIBreaks("3.0.1", breakingChanges301);
    }
  }
  if (ver < 52) {
    if (GetServer("home")) {
      showAPIBreaks("3.0.2", breakingChanges302);
    }
  }
}
