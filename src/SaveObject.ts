import { Skills } from "@nsdefs";

import { loadAliases, loadGlobalAliases, Aliases, GlobalAliases } from "./Alias";
import { resetBladeburnerPromise } from "./Bladeburner/Bladeburner";
import { getCompaniesSave, loadCompanies } from "./Company/Companies";
import { CONSTANTS } from "./Constants";
import { resetCorporationPromise } from "./Corporation/Corporation";
import { IndustriesData, IndustryResearchTrees, resetIndustryResearchTrees } from "./Corporation/data/IndustryData";
import { getFactionsSave, loadFactions } from "./Faction/Factions";
import { loadAllGangs, AllGangs, resetGangs } from "./Gang/AllGangs";
import { resetGangPromise } from "./Gang/Gang";
import { reconcilePlayerHacknetNodes } from "./Hacknet/HacknetHelpers";
import { Player, setPlayer, loadPlayer } from "./Player";
import type { PlayerObject } from "./PersonObjects/Player/PlayerObject";
import { GetServer, saveAllServers, parseAllServersSave, commitAllServers } from "./Server/AllServers";
import { Server } from "./Server/Server";
import { SpecialServers } from "./Server/data/SpecialServers";
import { clearRecentScripts } from "./Netscript/RecentScripts";
import { cancelAllPendingSpawns } from "./Netscript/SafeTimeout";
import { prestigeWorkerScripts } from "./NetscriptWorker";
import { clearPendingUIShareJobs } from "./NetworkShare/Share";
import { Terminal } from "./Terminal";
import { LogBoxClearEvents } from "./ui/React/LogBoxManager";
import { createDefaultSettings, Settings } from "./Settings/Settings";
import { initStockMarket, isStockMarketInitialized, loadStockMarket, StockMarket } from "./StockMarket/StockMarket";
import { staneksGift, loadStaneksGift } from "./CotMG/Helper";

import { SnackbarEvents } from "./ui/React/Snackbar";

import * as ExportBonus from "./ExportBonus";

import { dialogBoxCreate } from "./ui/React/DialogBox";
import { save } from "./db";
import { CorpUnlockName, ToastVariant } from "@enums";
import { pushGameSaved, pushImportResult } from "./Electron";
import { getGoSave, loadGo } from "./Go/SaveLoad";
import { SaveData } from "./types";
import {
  SaveDataError,
  canUseBinaryFormat,
  decodeBase64ToBytes,
  decodeSaveData,
  encodeJsonSaveString,
  stripBomAndTrim,
} from "./utils/SaveDataUtils";
import { isBinaryFormat, isSteamCloudFormat } from "../electron/saveDataBinaryFormat";
import { downloadContentAsFile } from "./utils/FileUtils";
import { resetDeprecationWarnings } from "./utils/DeprecationHelper";
import { handleGetSaveDataInfoError } from "./utils/ErrorHandler";
import { isObject, assertObject } from "./utils/TypeAssertion";
import { evaluateVersionCompatibility } from "./utils/SaveDataMigrationUtils";
import { makeSerializable, Replacer, Reviver } from "./utils/GenericReviver";
import { getDarkNetSave, hasDarknetAccess, loadDarkNet, populateDarknet } from "./DarkNet/api/DarknetEngineApi";
import { giveExportBonus } from "./ExportBonus";
import { loadInfiltrations } from "./Infiltration/SaveLoadInfiltration";
import { InfiltrationState } from "./Infiltration/formulas/game";
import { loadSettings, resetSettings } from "./Settings/SettingsUtils";
import { initBitNodeMultipliers } from "./BitNode/BitNode";
import { getBitNodeLevel } from "./BitNode/BitNodeUtils";

/* SaveObject.js
 *  Defines the object used to save/load games
 */

// Maximum valid ECMAScript Date timestamp (ms since Unix epoch).
const MAX_VALID_TIMESTAMP = 8.64e15;

/**
 * This interface is only for transferring game data to electron-related code.
 */
export interface ElectronGameData {
  playerIdentifier: string;
  fileName: string;
  save: SaveData;
  savedOn: number;
}

export interface ImportData {
  saveData: SaveData;
  playerData?: ImportPlayerData;
}

export interface ImportPlayerData {
  identifier: string;
  lastSave: number;
  totalPlaytime: number;

  money: number;
  skills: Skills;

  augmentations: number;
  factions: number;
  achievements: number;

  bitNode: number;
  bitNodeLevel: number;
  sourceFiles: number;
  exploits: number;
  syncSteamAchievements: boolean;
}

export type BitburnerSaveObjectType = {
  PlayerSave: string;
  AllServersSave: string;
  CompaniesSave: string;
  FactionsSave: string;
  AliasesSave: string;
  GlobalAliasesSave: string;
  StockMarketSave: string;
  SettingsSave?: string;
  VersionSave?: string;
  AllGangsSave?: string;
  LastExportBonus?: string;
  StaneksGiftSave: string;
  GoSave: unknown; // "loadGo" function can process unknown data
  DarknetSave: unknown;
  InfiltrationsSave: unknown;
};

type ParsedSaveData = {
  ctor: "BitburnerSaveObject";
  data: {
    PlayerSave: string;
    SettingsSave: unknown;
  };
};

/**
 * This function asserts the unknown saveObject.
 *
 * In "loadGame", we parse a json save string to saveObject, then load data from this object. When we do that, we have
 * to ensure that this object contains valid data. Due to how "loadGame" uses other "loader" functions, we split
 * properties of saveObject into 3 groups:
 * - "Mandatory". "loadGame" always loads these properties. The respective loaders require string values. We assert
 * that the values are strings.
 * - "Optional 1": "loadGame" always loads these properties. The respective loaders require string values, but they have
 * special handlers for the empty string case. These handlers might be designed as a "safety net" for invalid/legacy
 * save data. If saveObject does not have these properties, we will only print a warning, then use an empty string as a
 * fallback value; otherwise, we check if their values are strings.
 * - "Optional 2": "loadGame" only loads these properties if they exist. The respective loaders require string values.
 * If saveObject has these properties, we check if their values are strings.
 */
export function assertBitburnerSaveObjectType(saveObject: unknown): asserts saveObject is BitburnerSaveObjectType {
  assertObject(saveObject);

  const mandatoryKeysOfSaveObj = ["PlayerSave", "AllServersSave", "CompaniesSave", "FactionsSave"];
  for (const key of mandatoryKeysOfSaveObj) {
    const value = saveObject[key];
    if (typeof value !== "string") {
      throw new Error(`Save data contains invalid data. Value of ${key} is not a string.`);
    }
  }

  const optional1KeysOfSaveObj = ["AliasesSave", "GlobalAliasesSave", "StaneksGiftSave", "StockMarketSave"];
  for (const key of optional1KeysOfSaveObj) {
    if (Object.hasOwn(saveObject, key)) {
      if (typeof saveObject[key] !== "string") {
        throw new Error(`Save data contains invalid data. Value of ${key} is not a string.`);
      }
    } else {
      console.warn(`Save data does not have ${key}.`);
      saveObject[key] = "";
    }
  }

  const optional2KeysOfSaveObj = ["SettingsSave", "LastExportBonus", "AllGangsSave", "VersionSave"];
  for (const key of optional2KeysOfSaveObj) {
    if (Object.hasOwn(saveObject, key) && typeof saveObject[key] !== "string") {
      throw new Error(`Save data contains invalid data. Value of ${key} is not a string.`);
    }
  }
}

function assertParsedSaveData(parsedSaveData: unknown): asserts parsedSaveData is ParsedSaveData {
  if (
    !isObject(parsedSaveData) ||
    parsedSaveData.ctor !== "BitburnerSaveObject" ||
    !isObject(parsedSaveData.data) ||
    typeof parsedSaveData.data.PlayerSave !== "string"
  ) {
    console.error("parsedSaveData:", parsedSaveData);
    throw new Error("The parsed save data is not valid.");
  }
}

function validateParsedSaveForImport(parsedSaveData: ParsedSaveData): PlayerObject {
  // Clone so assertBitburnerSaveObjectType's optional-key backfill does not mutate parsedSaveData.data.
  const validationTarget: Record<string, unknown> = { ...parsedSaveData.data };
  assertBitburnerSaveObjectType(validationTarget);
  parseAllServersSave(validationTarget.AllServersSave, true);
  return loadPlayer(validationTarget.PlayerSave);
}

export async function getSaveData(forceExcludeRunningScripts = false): Promise<SaveData> {
  const save = new BitburnerSaveObject();
  save.PlayerSave = JSON.stringify(Player, Replacer);

  save.AllServersSave = saveAllServers(forceExcludeRunningScripts || Settings.ExcludeRunningScriptsFromSave);

  save.CompaniesSave = JSON.stringify(getCompaniesSave());
  save.FactionsSave = JSON.stringify(getFactionsSave());
  save.AliasesSave = JSON.stringify(Object.fromEntries(Aliases.entries()));
  save.GlobalAliasesSave = JSON.stringify(Object.fromEntries(GlobalAliases.entries()));
  save.StockMarketSave = JSON.stringify(StockMarket, Replacer);
  save.SettingsSave = JSON.stringify(Settings);
  save.VersionSave = JSON.stringify(CONSTANTS.VersionNumber);
  save.LastExportBonus = JSON.stringify(ExportBonus.LastExportBonus);
  save.StaneksGiftSave = JSON.stringify(staneksGift, Replacer);
  save.GoSave = JSON.stringify(getGoSave());
  save.DarknetSave = JSON.stringify(getDarkNetSave());
  save.InfiltrationsSave = JSON.stringify(InfiltrationState);

  if (Player.gang) save.AllGangsSave = JSON.stringify(AllGangs);

  return await encodeJsonSaveString(JSON.stringify({ ctor: "BitburnerSaveObject", data: save }));
}

let saveWriteBlockedReason: string | null = null;

export function setSaveWriteBlocked(reason: string | null): void {
  saveWriteBlockedReason = reason;
}

export function isSaveWriteBlocked(): boolean {
  return saveWriteBlockedReason !== null;
}

export function getSaveWriteBlockedReason(): string | null {
  return saveWriteBlockedReason;
}

export async function saveGame(emitToastEvent = true): Promise<void> {
  if (saveWriteBlockedReason !== null) {
    console.warn(`Save blocked (${saveWriteBlockedReason}); skipping saveGame() to preserve existing save data.`);
    return;
  }
  const savedOn = new Date().getTime();
  Player.lastSave = savedOn;
  let saveData;
  try {
    saveData = await getSaveData();
  } catch (error) {
    handleGetSaveDataInfoError(error);
    return;
  }
  try {
    await save(saveData);
  } catch (error) {
    console.error(error);
    dialogBoxCreate(`Cannot save game: ${error}`);
    return;
  }
  const electronGameData: ElectronGameData = {
    playerIdentifier: Player.identifier,
    fileName: getSaveFileName(),
    save: saveData,
    savedOn,
  };
  pushGameSaved(electronGameData);

  if (emitToastEvent) {
    SnackbarEvents.emit("Game Saved!", ToastVariant.INFO, 2000);
  }
}

export function getSaveFileName(): string {
  // Save file name is based on current timestamp and BitNode
  const epochTime = Math.round(Date.now() / 1000);
  const bn = Player.bitNodeN;
  /**
   * - Binary format: save file uses .json.gz extension. Save data is the compressed json save string.
   * - Base64 format: save file uses .json extension. Save data is the base64-encoded json save string.
   */
  const extension = canUseBinaryFormat() ? "json.gz" : "json";
  return `bitburnerSave_${epochTime}_BN${bn}x${getBitNodeLevel()}.${extension}`;
}

export async function exportGame(): Promise<void> {
  // Give the export bonus before exporting the save data
  giveExportBonus();
  let saveData;
  try {
    saveData = await getSaveData();
  } catch (error) {
    handleGetSaveDataInfoError(error);
    return;
  }
  const filename = getSaveFileName();
  downloadContentAsFile(saveData, filename);
}

export async function importGame(
  saveData: SaveData,
  overrideSettings?: {
    SyncSteamAchievements: boolean;
  },
  throwOnError = false,
): Promise<void> {
  const reportImportError = (message: string): void => {
    if (throwOnError) {
      throw new Error(message);
    }
    dialogBoxCreate(message);
  };

  if (!saveData || saveData.length === 0) {
    reportImportError("Invalid save data");
    return;
  }
  let parsedSaveData: ParsedSaveData;
  try {
    parsedSaveData = await getParsedSaveData(saveData);
    validateParsedSaveForImport(parsedSaveData);
  } catch (error) {
    console.error(error);
    reportImportError(`Cannot import save data: ${error}`);
    return;
  }
  // Modify settings in save data if needed (i.e., toggle SyncSteamAchievements before importing).
  if (overrideSettings) {
    try {
      // Validate SettingsSave; initialize default settings if missing, empty, or invalid
      let settings: Record<string, unknown> | null = null;
      const rawSettingsSave = parsedSaveData.data.SettingsSave;
      if (typeof rawSettingsSave === "string" && rawSettingsSave.trim() !== "") {
        try {
          const parsedSettings: unknown = JSON.parse(rawSettingsSave, Reviver);
          if (isObject(parsedSettings)) {
            settings = parsedSettings;
          }
        } catch (error) {
          console.error("Invalid SettingsSave during import override; initializing default settings:", error);
        }
      }
      settings ??= createDefaultSettings();
      // Modify setting
      settings.SyncSteamAchievements = overrideSettings.SyncSteamAchievements;
      // Save modified data back to saveData
      parsedSaveData.data.SettingsSave = JSON.stringify(settings, Replacer);
      // This does *not* use Replacer, because parsedSaveData is in
      // IReviverValue form already (it was never properly Revived).
      saveData = await encodeJsonSaveString(JSON.stringify({ ctor: parsedSaveData.ctor, data: parsedSaveData.data }));
    } catch (error) {
      console.error(error);
      reportImportError(`Cannot override settings: ${error}`);
      return;
    }
  }
  try {
    await save(saveData);
    /**
     * Notify Electron code that the player imported a save file. "restoreIfNewerExists" will be disabled for a brief
     * period of time.
     */
    pushImportResult(true);
  } catch (error) {
    console.error(error);
    reportImportError(`Cannot import save data: ${error}`);
    return;
  }
  setTimeout(() => location.reload(), 0);
}

export async function getSaveDataFromFile(files: FileList | null): Promise<SaveData> {
  if (files === null) {
    throw new Error("No file selected");
  }
  const file = files[0];
  if (!file) {
    throw new Error("Invalid file selected");
  }

  const rawData = new Uint8Array(await file.arrayBuffer());
  if (isBinaryFormat(rawData)) {
    return rawData;
  }
  const textData = new TextDecoder().decode(rawData);
  const normalizedTextData = stripBomAndTrim(textData);
  if (isSteamCloudFormat(normalizedTextData)) {
    return decodeBase64ToBytes(normalizedTextData);
  }
  return textData;
}

export async function getParsedSaveData(saveData: SaveData): Promise<ParsedSaveData> {
  if (!saveData || saveData.length === 0) {
    throw new Error("Invalid save data");
  }

  if (typeof saveData === "string" && stripBomAndTrim(saveData).startsWith(`{"ctor"`)) {
    throw new Error(
      "The save data is invalid. You must import the original save file. If it's a .gz file, don't decompress it.",
    );
  }

  let decodedSaveData;
  try {
    decodedSaveData = await decodeSaveData(saveData);
  } catch (error) {
    console.error(error);
    // Rethrow immediately if the error is SaveDataError; otherwise, handle it below.
    if (error instanceof SaveDataError) {
      throw error;
    }
  }

  if (!decodedSaveData || decodedSaveData === "") {
    console.error("decodedSaveData:", decodedSaveData);
    console.error("saveData:", saveData);
    throw new Error("The save data cannot be decoded.");
  }

  let parsedSaveData: unknown;
  try {
    // This intentionally does not use a Reviver.
    parsedSaveData = JSON.parse(decodedSaveData);
  } catch (error) {
    console.error("decodedSaveData:", decodedSaveData);
    throw new Error("The decoded save data is not valid.");
  }

  assertParsedSaveData(parsedSaveData);

  return parsedSaveData;
}

export async function getImportDataFromSaveData(saveData: SaveData): Promise<ImportData> {
  const parsedSaveData = await getParsedSaveData(saveData);
  const importedPlayer = validateParsedSaveForImport(parsedSaveData);

  const data: ImportData = {
    saveData: saveData,
  };

  let syncSteamAchievements = true;
  // Parse data.SettingsSave to get syncSteamAchievements.
  if (parsedSaveData.data.SettingsSave && typeof parsedSaveData.data.SettingsSave === "string") {
    try {
      const settings: unknown = JSON.parse(parsedSaveData.data.SettingsSave, Reviver);
      assertObject(settings);
      if (typeof settings.SyncSteamAchievements === "boolean") {
        syncSteamAchievements = settings.SyncSteamAchievements;
      }
    } catch (error) {
      console.error(error);
    }
  }

  const playerData: ImportPlayerData = {
    identifier: importedPlayer.identifier,
    lastSave: importedPlayer.lastSave,
    totalPlaytime: importedPlayer.totalPlaytime,

    money: importedPlayer.money,
    skills: importedPlayer.skills,

    augmentations: importedPlayer.augmentations?.reduce<number>((total, current) => (total += current.level), 0) ?? 0,
    factions: importedPlayer.factions?.length ?? 0,
    achievements: importedPlayer.achievements?.length ?? 0,

    bitNode: importedPlayer.bitNodeN,
    bitNodeLevel: getBitNodeLevel(importedPlayer.bitNodeN, importedPlayer.activeSourceFileLvl(importedPlayer.bitNodeN)),
    sourceFiles: [...importedPlayer.sourceFiles].reduce<number>((total, [__bn, lvl]) => (total += lvl), 0),
    exploits: importedPlayer.exploits.length,

    syncSteamAchievements,
  };

  data.playerData = playerData;
  return data;
}

/**
 * We sometimes need the raw data in the loaded save object for debugging and showing useful error messages. This object
 * contains only what we need.
 */
export const loadedSaveObjectMiniDump = {
  // VersionSave is always a string. It has 3 formats/possible values:
  // - Empty string: Pre-v0.20.0.
  // - '"x.y.z"': v0.20.0 to the last v0 version. Notice how I use both single quotes and double quotes. The double
  // quotes are part of the string value. For example, with v0.20.0, the string value is "0.20.0" (8 chars, not 6 chars).
  // - x: Starting from v1, we used the version number instead of the version string.
  //
  // The history of this property in the save data is complicated. In v0, we used the version string in src\Constants.ts,
  // then we switched to the version number in v1. In v0, the version string has 2 formats:
  // - x.y: Very early versions (v0.1 to roughly v0.17) used this format.
  // - x.y.z: Starting from roughly v0.17, we used this format. Note that in some commits, we mistakenly used the x.y
  // format.
  //
  // However, the save data only contains VersionSave starting from v0.20.0, so if we load a pre-v0.20.0 save file, this
  // property will be an empty string.
  VersionSave: undefined as string | undefined,
};

class BitburnerSaveObject implements BitburnerSaveObjectType {
  PlayerSave = "";
  AllServersSave = "";
  CompaniesSave = "";
  FactionsSave = "";
  AliasesSave = "";
  GlobalAliasesSave = "";
  StockMarketSave = "";
  SettingsSave = "";
  VersionSave = "";
  AllGangsSave = "";
  LastExportBonus = "0";
  StaneksGiftSave = "";
  GoSave = "";
  DarknetSave = "";
  InfiltrationsSave = "";

  static includedKeys = makeSerializable("BitburnerSaveObject", BitburnerSaveObject);
}

export async function loadGame(saveData: SaveData): Promise<boolean> {
  loadedSaveObjectMiniDump.VersionSave = undefined;
  createScamUpdateText();
  if (!saveData) {
    console.error(
      `Invalid save data. typeof saveData: ${typeof saveData}. saveData is an empty string: ${saveData === ""}`,
    );
    return false;
  }
  const jsonSaveString = await decodeSaveData(saveData);

  const saveObj: unknown = JSON.parse(jsonSaveString, Reviver);

  // Extract VersionSave ASAP for debugging and showing useful error messages later. Some checks here are redundant (
  // e.g., the object assertion) because we will do them again later, but that's okay.
  if (isObject(saveObj) && Object.hasOwn(saveObj, "VersionSave") && typeof saveObj.VersionSave === "string") {
    loadedSaveObjectMiniDump.VersionSave = saveObj.VersionSave;
  }

  assertBitburnerSaveObjectType(saveObj);

  // "Mandatory" — validate AllServersSave (including valid "home" Server) & PlayerSave before committing global state
  const validatedServers = parseAllServersSave(saveObj.AllServersSave, true);
  const loadedPlayer = loadPlayer(saveObj.PlayerSave);
  prestigeWorkerScripts();
  clearRecentScripts();
  resetDeprecationWarnings();
  Terminal.resetForSaveLoad(loadedPlayer.terminalCommandHistory);
  resetIndustryResearchTrees();
  Player.infiltration?.cleanup();
  setPlayer(loadedPlayer);
  initBitNodeMultipliers();
  Player.updateSkillLevels();
  Player.bladeburner?.recalculatePostLoadStamina(Player);
  for (const sleeve of Player.sleeves) {
    sleeve.updateSkillLevels();
  }
  commitAllServers(validatedServers);
  let currentServer = GetServer(Player.currentServer);
  if (currentServer === null) {
    Player.currentServer = SpecialServers.Home;
    currentServer = GetServer(SpecialServers.Home);
  }
  if (currentServer !== null) {
    for (const server of validatedServers) {
      server.isConnectedTo = server === currentServer;
    }
  }
  cancelAllPendingSpawns();
  clearPendingUIShareJobs();
  LogBoxClearEvents.emit();
  resetCorporationPromise();
  resetGangPromise();
  resetBladeburnerPromise();
  loadCompanies(saveObj.CompaniesSave);
  loadFactions(saveObj.FactionsSave, Player);
  loadGo(saveObj.GoSave);
  loadDarkNet(saveObj.DarknetSave);
  loadInfiltrations(saveObj.InfiltrationsSave);

  try {
    loadAliases(saveObj.AliasesSave);
  } catch (e) {
    console.warn(`Could not load Aliases from save`);
  }
  try {
    loadGlobalAliases(saveObj.GlobalAliasesSave);
  } catch (e) {
    console.warn(`Could not load GlobalAliases from save`);
  }

  // "Optional 1"
  loadStaneksGift(saveObj.StaneksGiftSave, loadedSaveObjectMiniDump.VersionSave);
  try {
    loadStockMarket(saveObj.StockMarketSave);
  } catch (e) {
    console.error("Couldn't load stock market:", e);
    loadStockMarket("");
  }
  if ((Player.hasWseAccount || Player.hasTixApiAccess) && !isStockMarketInitialized()) {
    initStockMarket();
  }

  // "Optional 2"
  if (saveObj.SettingsSave) {
    try {
      // Try to set saved settings.
      loadSettings(saveObj.SettingsSave);
    } catch (e) {
      resetSettings();
      console.error("SettingsSave was present but an error occurred while loading:");
      console.error(e);
    }
  } else {
    resetSettings();
  }
  if (saveObj.LastExportBonus) {
    try {
      // Doesn't need Reviver because it's a number.
      const lastExportBonus: unknown = JSON.parse(saveObj.LastExportBonus);
      if (
        typeof lastExportBonus !== "number" ||
        !Number.isFinite(lastExportBonus) ||
        lastExportBonus < 0 ||
        lastExportBonus > MAX_VALID_TIMESTAMP
      ) {
        throw new Error(`Invalid LastExportBonus: ${saveObj.LastExportBonus}`);
      }
      ExportBonus.setLastExportBonus(lastExportBonus === 0 ? 0 : lastExportBonus);
    } catch (error) {
      ExportBonus.setLastExportBonus(new Date().getTime());
      console.error(`ERROR: Failed to parse last export bonus setting. Error: ${error}.`, error);
    }
  } else {
    ExportBonus.setLastExportBonus(0);
  }
  if (Player.gang && saveObj.AllGangsSave) {
    try {
      loadAllGangs(saveObj.AllGangsSave);
    } catch (error) {
      resetGangs();
      console.error(`ERROR: Failed to parse AllGangsSave. Error: ${error}.`, error);
    }
  } else {
    resetGangs();
  }
  let migrationVersionMalformed = false;
  if (saveObj.VersionSave) {
    let parsedVer: string | number | null = null;
    try {
      // Doesn't need a Reviver because it's a primitive type
      const ver: unknown = JSON.parse(saveObj.VersionSave);
      if (typeof ver !== "string" && typeof ver !== "number") {
        throw new Error(`Invalid VersionSave: ${saveObj.VersionSave}`);
      }
      parsedVer = ver;
    } catch (e) {
      console.error("Error parsing VersionSave:", e);
      setSaveWriteBlocked("migration-failed");
      migrationVersionMalformed = true;
      createNewUpdateText();
    }
    if (parsedVer !== null) {
      try {
        await evaluateVersionCompatibility(parsedVer);
      } catch (e) {
        console.error("Error upgrading versions:", e);
        setSaveWriteBlocked("migration-failed");
        throw e;
      }
      if (CONSTANTS.isDevBranch && !Settings.SuppressLoadPopups) {
        // Beta branch, always show changes
        createBetaUpdateText();
      } else if (parsedVer !== CONSTANTS.VersionNumber) {
        createNewUpdateText();
      }
    }
  } else {
    try {
      // Pre-v0.20.0 saves have empty/omitted VersionSave; still run legacy migrations without mutating mini-dump.
      await evaluateVersionCompatibility("0.19.0");
    } catch (e) {
      console.error("Error upgrading pre-v0.20.0 save:", e);
      setSaveWriteBlocked("migration-failed");
      throw e;
    }
    createNewUpdateText();
  }

  reconcilePlayerHacknetNodes();
  reconcilePlayerPurchasedServers();
  reconcilePlayerCorporationPostMigration();

  if (Player.corporation && Player.corporation.divisions instanceof Map) {
    for (const division of Player.corporation.divisions.values()) {
      division.updateResearchTree();
    }
    for (const division of Player.corporation.divisions.values()) {
      const researchTree = IndustryResearchTrees[division.industry];
      if (!researchTree) continue;
      for (const researchName of researchTree.researched) {
        division.researched.add(researchName);
      }
    }
  }

  if (hasDarknetAccess()) {
    populateDarknet();
  }

  if (!migrationVersionMalformed && saveWriteBlockedReason === "migration-failed") {
    setSaveWriteBlocked(null);
  }

  return true;
}

function reconcilePlayerCorporationPostMigration(): void {
  const corp = Player.corporation;
  if (!corp) return;

  if (corp.divisions instanceof Map) {
    const removedDivisionNames = new Set<string>();
    for (const [divKey, division] of Array.from(corp.divisions.entries())) {
      if (!division || typeof division !== "object" || !Object.hasOwn(IndustriesData, division.industry)) {
        removedDivisionNames.add(divKey);
        if (division && typeof division.name === "string" && division.name.length > 0) {
          removedDivisionNames.add(division.name);
        }
        corp.divisions.delete(divKey);
      }
    }

    if (removedDivisionNames.size > 0) {
      let totalOfficesAndWarehouses = 0;
      for (const remainingDivision of corp.divisions.values()) {
        if (remainingDivision.offices && typeof remainingDivision.offices === "object") {
          totalOfficesAndWarehouses += Object.keys(remainingDivision.offices).length;
        }
        if (remainingDivision.warehouses && typeof remainingDivision.warehouses === "object") {
          totalOfficesAndWarehouses += Object.keys(remainingDivision.warehouses).length;
          for (const warehouse of Object.values(remainingDivision.warehouses)) {
            if (!warehouse || !warehouse.materials || typeof warehouse.materials !== "object") continue;
            for (const material of Object.values(warehouse.materials)) {
              if (!material || !Array.isArray(material.exports)) continue;
              for (let i = material.exports.length - 1; i >= 0; i--) {
                const exp = material.exports[i];
                if (!exp || removedDivisionNames.has(exp.division)) {
                  material.exports.splice(i, 1);
                }
              }
            }
          }
        }
      }
      corp.numberOfOfficesAndWarehouses = totalOfficesAndWarehouses;
    }
  }

  if (corp.upgrades && typeof corp.upgrades === "object") {
    Reflect.deleteProperty(corp.upgrades, "DreamSense");
  }
  if (corp.unlocks instanceof Set) {
    const validUnlocks = new Set<string>(Object.values(CorpUnlockName));
    for (const unlock of Array.from(corp.unlocks)) {
      if (!validUnlocks.has(unlock)) {
        corp.unlocks.delete(unlock);
      }
    }
  }
}

function reconcilePlayerPurchasedServers(): void {
  const originalServers = Array.isArray(Player.purchasedServers) ? Player.purchasedServers : [];
  const seenServers = new Set<Server>();
  const validHostnames: string[] = [];
  for (const entry of originalServers) {
    if (typeof entry !== "string") continue;
    const server = GetServer(entry.toWellFormed());
    if (
      server instanceof Server &&
      server.purchasedByPlayer &&
      server.hostname !== SpecialServers.Home &&
      !seenServers.has(server)
    ) {
      seenServers.add(server);
      validHostnames.push(server.hostname);
    }
  }
  Player.purchasedServers = validHostnames;
}

function createScamUpdateText(): void {
  if (navigator.userAgent.includes("wv") && navigator.userAgent.includes("Chrome/")) {
    setInterval(() => {
      dialogBoxCreate("SCAM ALERT. This app is not official and you should uninstall it.");
    }, 1000);
  }
}

function createNewUpdateText() {
  setTimeout(
    () =>
      dialogBoxCreate(
        "New update!\n" +
          "Please report any bugs/issues through the GitHub repository (https://github.com/bitburner-official/bitburner-src/issues) " +
          "or the #bug-report channel on Discord (https://discord.com/channels/415207508303544321/415213413745164318).\n\n" +
          CONSTANTS.LatestUpdate,
      ),
    1000,
  );
}

function createBetaUpdateText() {
  setTimeout(
    () =>
      dialogBoxCreate(
        "You are playing on the beta environment! This branch of the game " +
          "features the latest developments in the game. This version may be unstable.\n" +
          "Please report any bugs/issues through the github repository (https://github.com/bitburner-official/bitburner-src/issues) " +
          "or the #bug-report channel on Discord (https://discord.com/channels/415207508303544321/415213413745164318).\n\n" +
          CONSTANTS.LatestUpdate,
      ),
    1000,
  );
}
