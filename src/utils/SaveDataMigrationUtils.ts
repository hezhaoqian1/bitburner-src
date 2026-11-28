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
import { AugmentationName, CityName, CodingContractName, LocationName } from "@enums";
import { GetAllServers } from "../Server/AllServers";
import { StockMarket } from "../StockMarket/StockMarket";
import { AwardNFG, v1APIBreak } from "./v1APIBreak";
import { Settings } from "../Settings/Settings";
import { defaultMonacoTheme } from "../ScriptEditor/ui/themes";
import { PlayerOwnedAugmentation } from "../Augmentation/PlayerOwnedAugmentation";
import { v2APIBreak } from "./v2APIBreak";
import { Terminal } from "../Terminal";
import { getRecordValues } from "../Types/Record";
import { ServerName } from "../Types/strings";
import { ContentFilePath, ContentFile, ContentFileMap } from "../Paths/ContentFile";
import { exportMaterial, upgradeWarehouseCost } from "../Corporation/Actions";
import type { Corporation } from "../Corporation/Corporation";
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
import { initDarkwebServer } from "../DarkNet/controllers/NetworkGenerator";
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
function removeWhitespace(hostname: ServerName, file: ContentFile, files: ContentFileMap): void {
  let filename = file.filename.replace(/\s+/g, "-") as ContentFilePath;
  // avoid filename conflicts
  if (files.has(filename)) {
    const idx = filename.lastIndexOf(".");
    const path = filename.slice(0, idx);
    const ext = filename.slice(idx);
    let i = 1;
    do {
      filename = `${path}-${i++}${ext}` as ContentFilePath;
    } while (files.has(filename));
  }
  console.warn(`Renamed "${file.filename}" to "${filename}" on ${hostname}.`);
  files.delete(file.filename);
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

// Makes necessary changes to the loaded/imported data to ensure
// the game stills works with new versions
export async function evaluateVersionCompatibility(ver: string | number): Promise<void> {
  // We have to do this because ts won't let us otherwise
  const anyPlayer = Player as any;
  if (typeof ver === "string") {
    // This version refactored the Company/job-related code
    if (ver <= "0.41.2") {
      // Player's company position is now a string
      if (anyPlayer.companyPosition != null && typeof anyPlayer.companyPosition !== "string") {
        anyPlayer.companyPosition = anyPlayer.companyPosition.data.positionName;
        if (anyPlayer.companyPosition == null) {
          anyPlayer.companyPosition = "";
        }
      }
    }

    // This version allowed players to hold multiple jobs
    if (ver < "0.43.0") {
      if (anyPlayer.companyName !== "" && anyPlayer.companyPosition != null && anyPlayer.companyPosition !== "") {
        anyPlayer.jobs[anyPlayer.companyName] = anyPlayer.companyPosition;
      }

      delete anyPlayer.companyPosition;
    }
    if (ver < "0.56.0") {
      for (const q of anyPlayer.queuedAugmentations) {
        if (q.name === "Graphene BranchiBlades Upgrade") {
          q.name = "Graphene BrachiBlades Upgrade";
        }
      }
      for (const q of anyPlayer.augmentations) {
        if (q.name === "Graphene BranchiBlades Upgrade") {
          q.name = "Graphene BrachiBlades Upgrade";
        }
      }
    }
    if (ver < "0.56.1") {
      if (anyPlayer.bladeburner === 0) {
        anyPlayer.bladeburner = null;
      }
      if (anyPlayer.gang === 0) {
        anyPlayer.gang = null;
      }
      // convert all Messages to just filename to save space.
      const home = anyPlayer.getHomeComputer();
      for (let i = 0; i < home.messages.length; i++) {
        if (home.messages[i].filename) {
          home.messages[i] = home.messages[i].filename;
        }
      }
    }
    if (ver < "0.58.0") {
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
        for (const script of server.scripts.values()) {
          script.content = convert(script.code, changes);
        }
      }
    }
    v1APIBreak();
    ver = 1;
  }
  if (typeof ver !== "number") return;
  if (ver < 2) {
    AwardNFG(10);
    Player.reapplyAllAugmentations();
    Player.reapplyAllSourceFiles();
  }
  if (ver < 3) {
    anyPlayer.money = parseFloat(anyPlayer.money);
  }
  if (ver < 9) {
    if (Object.hasOwn(StockMarket, "Joes Guns")) {
      const s = StockMarket["Joes Guns"];
      delete StockMarket["Joes Guns"];
      StockMarket[LocationName.Sector12JoesGuns] = s;
    }
  }
  if (ver < 10) {
    // Augmentation name was changed in 0.56.0 but sleeves aug list was missed.
    if (anyPlayer.sleeves && anyPlayer.sleeves.length > 0) {
      for (const sleeve of anyPlayer.sleeves) {
        if (!sleeve.augmentations || sleeve.augmentations.length === 0) continue;
        for (const augmentation of sleeve.augmentations) {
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
    Settings.EditorTheme = { ...defaultMonacoTheme };
  }
  //Fix contract names
  if (ver < 16) {
    //Iterate over all contracts on all servers
    for (const server of GetAllServers()) {
      for (const contract of server.contracts) {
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
        if (typeof sleeve.updateSkillLevels === "function") {
          sleeve.updateSkillLevels();
        }
      }
    }
  };

  // Fix bugged NFG accumulation in owned augmentations
  if (ver < 17) {
    let ownedNFGs = [...Player.augmentations];
    ownedNFGs = ownedNFGs.filter((aug) => aug.name === AugmentationName.NeuroFluxGovernor);
    const newNFG = new PlayerOwnedAugmentation(AugmentationName.NeuroFluxGovernor);
    newNFG.level = 0;

    for (const nfg of ownedNFGs) {
      newNFG.level += nfg.level;
    }

    Player.augmentations = [
      ...Player.augmentations.filter((aug) => aug.name !== AugmentationName.NeuroFluxGovernor),
      newNFG,
    ];

    v22PlayerBreak();
    Player.reapplyAllAugmentations();
    Player.reapplyAllSourceFiles();
  }

  if (ver < 21) {
    // 2.0.0 work rework
    AwardNFG(10);
    const create = anyPlayer.createProgramName;
    if (create) Player.getHomeComputer().pushProgram(create);
    const graft = anyPlayer.graftAugmentationName;
    if (graft) Player.augmentations.push({ name: graft, level: 1 });
  }
  if (ver < 22) {
    v22PlayerBreak();
    v2APIBreak();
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
    for (const sleeve of Player.sleeves) sleeve.shock = 100 - sleeve.shock;
  }
  // Some 2.3 changes are actually in BaseServer.js fromJSONBase function
  if (ver < 31) {
    Terminal.warn("Migrating to 2.3.0, loading with no scripts.");
    for (const server of GetAllServers()) {
      // Do not load any saved scripts on migration
      server.savedScripts = [];
    }
    if (anyPlayer.hashManager?.upgrades) {
      anyPlayer.hashManager.upgrades["Company Favor"] ??= 0;
    }
    if (!anyPlayer.lastAugReset || anyPlayer.lastAugReset === -1) {
      anyPlayer.lastAugReset = anyPlayer.lastUpdate - anyPlayer.playtimeSinceLastAug;
    }
    if (!anyPlayer.lastNodeReset || anyPlayer.lastNodeReset === -1) {
      anyPlayer.lastNodeReset = anyPlayer.lastUpdate - anyPlayer.playtimeSinceLastBitnode;
    }

    // Reset corporation to new format.
    const oldCorp = anyPlayer.corporation;
    if (oldCorp && Array.isArray(oldCorp.divisions)) {
      // Corp needs to be reset to new format, just keep some valuation data
      let valuation = oldCorp.valuation * 2 + oldCorp.revenue * 100;
      if (isNaN(valuation)) valuation = 300e9;
      Player.startCorporation(String(oldCorp.name), !!oldCorp.seedFunded);
      Player.corporation?.gainFunds(valuation, "force majeure");
      Terminal.warn("Loading corporation from version prior to 2.3. Corporation has been reset.");
    }
    // End 2.3 changes
  }
  //2.3 hotfix changes and 2.3.1 changes
  if (ver < 32) {
    // Sanitize corporation exports
    let anyExportsFailed = false;
    if (Player.corporation) {
      for (const division of Player.corporation.divisions.values()) {
        for (const warehouse of getRecordValues(division.warehouses)) {
          for (const material of getRecordValues(warehouse.materials)) {
            const originalExports = material.exports;
            // Clear all exports for the material
            material.exports = [];
            for (const originalExport of originalExports) {
              // Throw if there was a failure re-establishing an export
              try {
                const targetDivision = Player.corporation.divisions.get(originalExport.division);
                if (!targetDivision) throw new Error(`Target division ${originalExport.division} did not exist`);
                // Set the export again. ExportMaterial throws on failure
                exportMaterial(targetDivision, originalExport.city, material, originalExport.amount);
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
    if (anyExportsFailed)
      Terminal.error(
        "Some material exports failed to validate while loading and have been removed. See console for more info.",
      );
  }
  if (ver < 33) {
    // 2.4.0 fixed what should be the last issue with scripts having the wrong server assigned
    for (const server of GetAllServers()) {
      for (const script of server.scripts.values()) {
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
    const goData = Player.go;
    // Remove outdated savedata
    delete Player.go;
    // Attempt to load back in at least the stats object. The current game will not be loaded.
    if (!goData || typeof goData !== "object") break v2_60;
    const stats = "status" in goData ? goData.status : "stats" in goData ? goData.stats : null;
    if (!stats || typeof stats !== "object") break v2_60;
    const freshSaveData = getGoSave();
    Object.assign(freshSaveData.stats, stats);
    // As of this writing (version 52), Go data does not include any classes
    // so it does not need a replacer. However, the generic replacer is used
    // so that this case isn't missed if this ever changes.
    loadGo(JSON.stringify(freshSaveData, Replacer));
  }
  if (ver < 39) {
    showAPIBreaks("2.6.1", breakInfos261);
  }
  if (ver < 42) {
    // All whitespace except for spaces was allowed in filenames
    let found = false;
    for (const server of GetAllServers()) {
      for (const script of server.scripts.values()) {
        if (!/\s/.test(script.filename)) continue;
        removeWhitespace(server.hostname, script, server.scripts);
        found = true;
      }
      for (const textFile of server.textFiles.values()) {
        if (!/\s/.test(textFile.filename)) continue;
        removeWhitespace(server.hostname, textFile, server.textFiles);
        found = true;
      }
    }
    if (found) Terminal.error("Filenames with whitespace found and corrected, see console for details.");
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
            const cost = calculateUpgradeCost(4e9, 1.1, 0, upgrade.level as PositiveInteger);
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
                  refund = addFiniteRefund(
                    refund,
                    calculateOfficeSizeUpgradeCost(
                      officeInitialSize,
                      (office.size - officeInitialSize) as PositiveInteger,
                    ),
                  );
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
    initDarkwebServer();
  }
  if (ver < 47) {
    for (const faction of [...Player.factions, ...Player.factionInvitations]) {
      Player.factionRumors.add(faction);
    }
    for (const person of [Player, ...Player.sleeves]) {
      person.persistentIntelligenceData.exp = person.exp.intelligence;
      person.overrideIntelligence();
    }
  }
  if (ver < 49) {
    if (Player.sourceFileLvl(5) === 0 && Player.bitNodeN !== 5) {
      for (const person of [Player, ...Player.sleeves]) {
        person.persistentIntelligenceData.exp = 0;
        person.exp.intelligence = 0;
        person.skills.intelligence = 0;
      }
    }
    showAPIBreaks("3.0.0", breakingChanges300);
  }
  if (ver < 51) {
    showAPIBreaks("3.0.1", breakingChanges301);
  }
  if (ver < 52) {
    showAPIBreaks("3.0.2", breakingChanges302);
  }
}
