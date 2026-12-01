/**
 * Save Migration Bug #1.1 Regression Suite: `v22PlayerBreak()` & `ver < 25` intelligence_exp.
 *
 * Reproduces and verifies all 4 failure modes in `src/utils/SaveDataMigrationUtils.ts`:
 *   (a) `evaluateVersionCompatibility(16)` with valid `Player.exp` (no legacy `*_exp` fields,
 *       as produced by `loadPlayer()`) does not throw `NaN passed into clampNumber()`, preserves
 *       all 7 finite `Player.exp.*` and sleeve `exp.*` values, runs `v22PlayerBreak()` at most
 *       once, keeps `Player.hp` / sleeve `hp` recalculated (not degraded to `1/1`), and completes
 *       remaining migrations through `ver < 52`.
 *   (b) `evaluateVersionCompatibility(20)` preserves all 7 finite `Player.exp.*` and sleeve
 *       `exp.*` values (never `undefined` or `NaN`), keeps `exp.intelligence` finite, recalculates
 *       `Player.hp.max` and sleeve `hp.max` (not stuck at `1/1`), and safely recovers missing or
 *       corrupt `hp` objects.
 *   (c) Legacy `*_exp` fields (when present on `Player` or `Sleeve`) migrate cleanly without
 *       double-counting `intelligence_exp` in `ver < 25`, and legacy `*_exp` fields are removed.
 *   (d) `ver < 25` (`ver = 24`) with non-finite `intelligence_exp` (`Infinity`, `-Infinity`, `NaN`)
 *       or corrupt `exp.intelligence` never poisons `Player.exp.intelligence` or sleeve
 *       `exp.intelligence` to `Infinity`/`NaN`, while finite legacy `intelligence_exp` still
 *       migrates cleanly once.
 */

import { AugmentationName, FactionName } from "@enums";
import { PlayerOwnedAugmentation } from "../../src/Augmentation/PlayerOwnedAugmentation";
import { Player, loadPlayer, setPlayer } from "../../src/Player";
import { resetIndustryResearchTrees } from "../../src/Corporation/data/IndustryData";
import { staneksGift } from "../../src/CotMG/Helper";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { resetGangs } from "../../src/Gang/AllGangs";
import { recentScripts } from "../../src/Netscript/RecentScripts";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { NetscriptPorts } from "../../src/NetscriptPort";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { Sleeve } from "../../src/PersonObjects/Sleeve/Sleeve";
import * as SaveObject from "../../src/SaveObject";
import { GetAllServers } from "../../src/Server/AllServers";
import { Settings } from "../../src/Settings/Settings";
import { deleteStockMarket } from "../../src/StockMarket/StockMarket";
import { Terminal } from "../../src/Terminal";
import * as db from "../../src/db";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import * as FileUtils from "../../src/utils/FileUtils";
import { Replacer } from "../../src/utils/GenericReviver";
import { evaluateVersionCompatibility } from "../../src/utils/SaveDataMigrationUtils";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

const DO_NOT_FAKE_EXCEPT_DATE_AND_TIMEOUT = [
  "hrtime",
  "nextTick",
  "performance",
  "queueMicrotask",
  "requestAnimationFrame",
  "cancelAnimationFrame",
  "requestIdleCallback",
  "cancelIdleCallback",
  "setImmediate",
  "clearImmediate",
  "setInterval",
  "clearInterval",
] as const;

const STAT_KEYS = ["hacking", "strength", "defense", "dexterity", "agility", "charisma", "intelligence"] as const;

function asRecord(target: object): Record<string, unknown> {
  return target as unknown as Record<string, unknown>;
}

describe("Save Migration Bug #1.1: v22PlayerBreak() exp wipe, 1/1 HP double-call & ver < 25 Infinity poisoning", () => {
  let savedSettings: typeof Settings | null = null;
  let savedTerminalHistory: typeof Terminal.outputHistory = [];

  beforeAll(() => {
    savedSettings = structuredClone(Settings);
    savedTerminalHistory = Terminal.outputHistory.slice();
    initGameEnvironment();
  });

  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: [...DO_NOT_FAKE_EXCEPT_DATE_AND_TIMEOUT] });
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    prestigeWorkerScripts();
    cancelAllPendingSpawns();
    NetscriptPorts.clear();
    setupBasicTestingEnvironment();
    resetGangs();
    deleteStockMarket();
    resetIndustryResearchTrees();
    staneksGift.fragments.length = 0;
    recentScripts.length = 0;
    Settings.SuppressLoadPopups = true;
    Settings.SuppressSavedGameToast = true;
    Settings.SuppressErrorModals = true;
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    jest.spyOn(SnackbarEvents, "emit").mockImplementation(() => {});
    jest.spyOn(db, "save").mockResolvedValue(undefined);
    jest.spyOn(db, "load").mockResolvedValue(new Uint8Array([1]));
    jest.spyOn(FileUtils, "downloadContentAsFile").mockImplementation(() => {});
    jest.spyOn(SaveObject, "exportGame").mockResolvedValue(undefined);
  });

  afterEach(() => {
    prestigeWorkerScripts();
    cancelAllPendingSpawns();
    NetscriptPorts.clear();
    if (GetAllServers(true).length > 0) {
      try {
        clearDarknet();
      } catch {
        // Ignore when currentServer is not set
      }
    }
    resetGangs();
    deleteStockMarket();
    resetIndustryResearchTrees();
    staneksGift.fragments.length = 0;
    recentScripts.length = 0;
    Terminal.outputHistory = savedTerminalHistory.slice();
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
  });

  test("(a) evaluateVersionCompatibility(16) preserves finite Player/Sleeve exp, does not throw NaN clampNumber, runs v22PlayerBreak once, and does not degrade HP to 1/1", async () => {
    Player.sourceFiles.set(5, 1);
    Player.augmentations.push(new PlayerOwnedAugmentation(AugmentationName.NeuroFluxGovernor));
    Player.factions.push(FactionName.CyberSec);
    Player.exp = {
      hacking: 120_000,
      strength: 25_000,
      defense: 60_000,
      dexterity: 18_000,
      agility: 14_000,
      charisma: 9_000,
      intelligence: 450,
    };
    Player.updateSkillLevels();
    const expectedPlayerMaxHp = Math.floor(10 + Player.skills.defense / 10);
    expect(expectedPlayerMaxHp).toBeGreaterThan(10);
    // Use a damaged HP ratio (50%) to verify ratio preservation rather than 1/1 clobber.
    const initialPlayerHp = Math.round(expectedPlayerMaxHp * 0.5);
    Player.hp = { current: initialPlayerHp, max: expectedPlayerMaxHp };

    const sleeve = new Sleeve();
    sleeve.exp = {
      hacking: 15_000,
      strength: 12_000,
      defense: 55_000,
      dexterity: 8_000,
      agility: 6_000,
      charisma: 4_000,
      intelligence: 175,
    };
    sleeve.updateSkillLevels();
    const expectedSleeveMaxHp = Math.floor(10 + sleeve.skills.defense / 10);
    expect(expectedSleeveMaxHp).toBeGreaterThan(10);
    const initialSleeveHp = Math.round(expectedSleeveMaxHp * 0.5);
    sleeve.hp = { current: initialSleeveHp, max: expectedSleeveMaxHp };
    Player.sleeves.push(sleeve);

    // Ensure no legacy *_exp fields exist (matching loadPlayer() output).
    for (const stat of STAT_KEYS) {
      expect(Object.hasOwn(Player, `${stat}_exp`)).toBe(false);
      expect(Object.hasOwn(sleeve, `${stat}_exp`)).toBe(false);
    }

    const sleeveUpdateSpy = jest.spyOn(sleeve, "updateSkillLevels");

    await expect(evaluateVersionCompatibility(16)).resolves.toBeUndefined();

    // v22PlayerBreak() must run at most once even though both ver < 17 and ver < 22 call it.
    expect(sleeveUpdateSpy).toHaveBeenCalledTimes(1);

    // All 7 Player.exp.* and sleeve.exp.* values must remain finite and preserved.
    expect(Player.exp).toStrictEqual({
      hacking: 120_000,
      strength: 25_000,
      defense: 60_000,
      dexterity: 18_000,
      agility: 14_000,
      charisma: 9_000,
      intelligence: 450,
    });
    expect(sleeve.exp).toStrictEqual({
      hacking: 15_000,
      strength: 12_000,
      defense: 55_000,
      dexterity: 8_000,
      agility: 6_000,
      charisma: 4_000,
      intelligence: 175,
    });
    for (const stat of STAT_KEYS) {
      expect(Number.isFinite(Player.exp[stat])).toBe(true);
      expect(Number.isFinite(sleeve.exp[stat])).toBe(true);
    }

    // Player.hp and sleeve.hp must NOT be degraded to 1/1 or wiped/healed to 100%; damaged HP ratio must be preserved.
    const postPlayerMaxHp = Math.floor(10 + Player.skills.defense / 10);
    const postSleeveMaxHp = Math.floor(10 + sleeve.skills.defense / 10);
    expect(Player.hp.max).toBe(postPlayerMaxHp);
    expect(Player.hp.max).toBeGreaterThan(10);
    expect(Player.hp.current).toBeGreaterThan(1);
    expect(Player.hp.current).toBeLessThan(Player.hp.max);
    expect(Player.hp.current).toBe(Math.round(postPlayerMaxHp * (initialPlayerHp / expectedPlayerMaxHp)));

    expect(sleeve.hp.max).toBe(postSleeveMaxHp);
    expect(sleeve.hp.max).toBeGreaterThan(10);
    expect(sleeve.hp.current).toBe(initialSleeveHp);
    expect(sleeve.hp.current).toBeLessThan(sleeve.hp.max);

    // Downstream migrations after ver < 17 must have executed (not aborted by clampNumber throw).
    const nfg = Player.augmentations.find((aug) => aug.name === AugmentationName.NeuroFluxGovernor);
    expect(nfg?.level).toBe(11);
    expect(Player.factionRumors.has(FactionName.CyberSec)).toBe(true);
    expect(Player.persistentIntelligenceData.exp).toBe(450);
    expect(sleeve.persistentIntelligenceData.exp).toBe(175);
  });

  test("(a-roundtrip) loadPlayer() preserves legacy *_exp fields until evaluateVersionCompatibility(16) migrates and removes them", async () => {
    Player.sourceFiles.set(5, 1);
    Player.augmentations.push(new PlayerOwnedAugmentation(AugmentationName.NeuroFluxGovernor));
    Player.exp = {
      hacking: 50_000,
      strength: 10_000,
      defense: 40_000,
      dexterity: 9_000,
      agility: 7_000,
      charisma: 5_000,
      intelligence: 220,
    };
    Player.updateSkillLevels();

    // Inject legacy *_exp keys into serialized JSON to verify Q9-1 preservation during loadPlayer() + v16 migration & cleanup.
    const serialized = JSON.parse(JSON.stringify(Player, Replacer)) as {
      ctor: string;
      data: Record<string, unknown>;
    };
    serialized.data.hacking_exp = 999_999;
    serialized.data.intelligence_exp = 888;
    const loaded = loadPlayer(JSON.stringify(serialized));
    setPlayer(loaded);

    expect(Object.hasOwn(Player, "hacking_exp")).toBe(true);
    expect(Object.hasOwn(Player, "intelligence_exp")).toBe(true);

    await expect(evaluateVersionCompatibility(16)).resolves.toBeUndefined();

    expect(Object.hasOwn(Player, "hacking_exp")).toBe(false);
    expect(Object.hasOwn(Player, "intelligence_exp")).toBe(false);
    expect(Player.exp.hacking).toBe(999_999);
    expect(Player.exp.defense).toBe(40_000);
    expect(Player.exp.intelligence).toBe(888);
    expect(Player.hp.max).toBe(Math.floor(10 + Player.skills.defense / 10));
    expect(Player.hp.max).toBeGreaterThan(10);
    expect(Player.hp.current).toBeGreaterThan(1);
  });

  test("(b) evaluateVersionCompatibility(20) preserves all 7 finite Player/Sleeve exp values and recalculates HP max (SF5 owned)", async () => {
    Player.sourceFiles.set(5, 1);
    Player.exp = {
      hacking: 80_000,
      strength: 30_000,
      defense: 75_000,
      dexterity: 22_000,
      agility: 19_000,
      charisma: 11_000,
      intelligence: 310,
    };
    // Start at default 10/10 HP before skill recalculation so migration must update hp.max from defense exp.
    Player.hp = { current: 10, max: 10 };

    const sleeve = new Sleeve();
    sleeve.exp = {
      hacking: 20_000,
      strength: 15_000,
      defense: 70_000,
      dexterity: 10_000,
      agility: 9_000,
      charisma: 7_000,
      intelligence: 140,
    };
    sleeve.hp = { current: 10, max: 10 };
    Player.sleeves.push(sleeve);

    await expect(evaluateVersionCompatibility(20)).resolves.toBeUndefined();

    for (const stat of STAT_KEYS) {
      expect(typeof Player.exp[stat]).toBe("number");
      expect(Number.isFinite(Player.exp[stat])).toBe(true);
      expect(typeof sleeve.exp[stat]).toBe("number");
      expect(Number.isFinite(sleeve.exp[stat])).toBe(true);
    }

    expect(Player.exp).toStrictEqual({
      hacking: 80_000,
      strength: 30_000,
      defense: 75_000,
      dexterity: 22_000,
      agility: 19_000,
      charisma: 11_000,
      intelligence: 310,
    });
    expect(sleeve.exp).toStrictEqual({
      hacking: 20_000,
      strength: 15_000,
      defense: 70_000,
      dexterity: 10_000,
      agility: 9_000,
      charisma: 7_000,
      intelligence: 140,
    });

    const expectedPlayerMaxHp = Math.floor(10 + Player.skills.defense / 10);
    const expectedSleeveMaxHp = Math.floor(10 + sleeve.skills.defense / 10);
    expect(expectedPlayerMaxHp).toBeGreaterThan(10);
    expect(expectedSleeveMaxHp).toBeGreaterThan(10);
    expect(Player.hp).toStrictEqual({ current: expectedPlayerMaxHp, max: expectedPlayerMaxHp });
    expect(sleeve.hp).toStrictEqual({ current: expectedSleeveMaxHp, max: expectedSleeveMaxHp });
  });

  test("(b-no-sf5) evaluateVersionCompatibility(20) without SF5 never wipes exp to undefined or leaves HP stuck at 1/1", async () => {
    Player.exp = {
      hacking: 60_000,
      strength: 20_000,
      defense: 50_000,
      dexterity: 15_000,
      agility: 12_000,
      charisma: 8_000,
      intelligence: 0,
    };
    Player.hp = { current: 10, max: 10 };

    const sleeve = new Sleeve();
    sleeve.exp = {
      hacking: 12_000,
      strength: 9_000,
      defense: 45_000,
      dexterity: 7_000,
      agility: 6_000,
      charisma: 5_000,
      intelligence: 0,
    };
    sleeve.hp = { current: 10, max: 10 };
    Player.sleeves.push(sleeve);

    await expect(evaluateVersionCompatibility(20)).resolves.toBeUndefined();

    expect(Player.exp).toStrictEqual({
      hacking: 60_000,
      strength: 20_000,
      defense: 50_000,
      dexterity: 15_000,
      agility: 12_000,
      charisma: 8_000,
      intelligence: 0,
    });
    expect(sleeve.exp).toStrictEqual({
      hacking: 12_000,
      strength: 9_000,
      defense: 45_000,
      dexterity: 7_000,
      agility: 6_000,
      charisma: 5_000,
      intelligence: 0,
    });
    expect(Player.hp.max).toBe(Math.floor(10 + Player.skills.defense / 10));
    expect(Player.hp.max).toBeGreaterThan(10);
    expect(Player.hp.current).toBe(Player.hp.max);
    expect(sleeve.hp.max).toBe(Math.floor(10 + sleeve.skills.defense / 10));
    expect(sleeve.hp.max).toBeGreaterThan(10);
    expect(sleeve.hp.current).toBe(sleeve.hp.max);
  });

  test("(b-corrupt-hp) evaluateVersionCompatibility(20) recovers legacy numeric or corrupt Player/Sleeve HP and recalculates from defense", async () => {
    Player.sourceFiles.set(5, 1);
    Player.exp.defense = 50_000;
    // Simulate pre-v2.0 numeric hp field or corrupted hp object.
    asRecord(Player).hp = 10;

    const sleeveMissingHp = new Sleeve();
    sleeveMissingHp.exp.defense = 45_000;
    asRecord(sleeveMissingHp).hp = undefined;

    const sleeveCorruptHp = new Sleeve();
    sleeveCorruptHp.exp.defense = 45_000;
    asRecord(sleeveCorruptHp).hp = { current: Number.NaN, max: 0 };

    Player.sleeves.push(sleeveMissingHp, sleeveCorruptHp);

    await expect(evaluateVersionCompatibility(20)).resolves.toBeUndefined();

    const expectedPlayerMaxHp = Math.floor(10 + Player.skills.defense / 10);
    expect(expectedPlayerMaxHp).toBeGreaterThan(10);
    expect(Player.hp).toStrictEqual({ current: expectedPlayerMaxHp, max: expectedPlayerMaxHp });

    for (const sleeve of [sleeveMissingHp, sleeveCorruptHp]) {
      const expectedSleeveMaxHp = Math.floor(10 + sleeve.skills.defense / 10);
      expect(expectedSleeveMaxHp).toBeGreaterThan(10);
      expect(sleeve.hp).toStrictEqual({ current: expectedSleeveMaxHp, max: expectedSleeveMaxHp });
    }
  });

  test("(c) legacy *_exp fields on Player and Sleeve migrate cleanly without double-counting intelligence_exp in ver < 25", async () => {
    Player.sourceFiles.set(5, 1);
    const playerRec = asRecord(Player);
    playerRec.hacking_exp = 42_000;
    playerRec.strength_exp = 5_000;
    playerRec.defense_exp = 35_000;
    playerRec.dexterity_exp = 4_000;
    playerRec.agility_exp = 3_000;
    playerRec.charisma_exp = 2_000;
    playerRec.intelligence_exp = 275;

    const sleeve = new Sleeve();
    const sleeveRec = asRecord(sleeve);
    sleeveRec.hacking_exp = 11_000;
    sleeveRec.strength_exp = 6_000;
    sleeveRec.defense_exp = 30_000;
    sleeveRec.dexterity_exp = 3_500;
    sleeveRec.agility_exp = 2_500;
    sleeveRec.charisma_exp = 1_500;
    sleeveRec.intelligence_exp = 125;
    Player.sleeves.push(sleeve);

    await expect(evaluateVersionCompatibility(20)).resolves.toBeUndefined();

    // Must match legacy values exactly once (NOT 550 / 250 from double-counting at ver < 25).
    expect(Player.exp).toStrictEqual({
      hacking: 42_000,
      strength: 5_000,
      defense: 35_000,
      dexterity: 4_000,
      agility: 3_000,
      charisma: 2_000,
      intelligence: 275,
    });
    expect(sleeve.exp).toStrictEqual({
      hacking: 11_000,
      strength: 6_000,
      defense: 30_000,
      dexterity: 3_500,
      agility: 2_500,
      charisma: 1_500,
      intelligence: 125,
    });

    // Legacy *_exp fields must be deleted.
    for (const stat of STAT_KEYS) {
      expect(Object.hasOwn(Player, `${stat}_exp`)).toBe(false);
      expect(Object.hasOwn(sleeve, `${stat}_exp`)).toBe(false);
    }

    // Skill levels and HP must reflect migrated defense exp.
    expect(Player.hp.max).toBe(Math.floor(10 + Player.skills.defense / 10));
    expect(Player.hp.max).toBeGreaterThan(10);
    expect(sleeve.hp.max).toBe(Math.floor(10 + sleeve.skills.defense / 10));
    expect(sleeve.hp.max).toBeGreaterThan(10);
  });

  test("(c-ver16) legacy *_exp fields on Player migrate cleanly under ver = 16 without double-counting or wipe", async () => {
    Player.sourceFiles.set(5, 1);
    Player.augmentations.push(new PlayerOwnedAugmentation(AugmentationName.NeuroFluxGovernor));
    const playerRec = asRecord(Player);
    playerRec.hacking_exp = 33_000;
    playerRec.defense_exp = 28_000;
    playerRec.intelligence_exp = 180;

    await expect(evaluateVersionCompatibility(16)).resolves.toBeUndefined();

    expect(Player.exp.hacking).toBe(33_000);
    expect(Player.exp.defense).toBe(28_000);
    expect(Player.exp.intelligence).toBe(180);
    expect(Player.persistentIntelligenceData.exp).toBe(180);
    expect(Player.hp.max).toBe(Math.floor(10 + Player.skills.defense / 10));
    expect(Player.hp.max).toBeGreaterThan(10);
  });

  test("(d) ver < 25 (ver = 24) with intelligence_exp = Infinity does not poison Player or Sleeve exp.intelligence", async () => {
    Player.sourceFiles.set(5, 1);
    Player.exp.intelligence = 300;
    asRecord(Player).intelligence_exp = Number.POSITIVE_INFINITY;

    const sleeveInf = new Sleeve();
    sleeveInf.exp.intelligence = 150;
    asRecord(sleeveInf).intelligence_exp = Number.POSITIVE_INFINITY;

    const sleeveValid = new Sleeve();
    sleeveValid.exp.intelligence = 100;
    asRecord(sleeveValid).intelligence_exp = 50;

    Player.sleeves.push(sleeveInf, sleeveValid);

    await expect(evaluateVersionCompatibility(24)).resolves.toBeUndefined();

    // Infinity in intelligence_exp must NEVER poison exp.intelligence or persistentIntelligenceData.exp.
    expect(Player.exp.intelligence).toBe(300);
    expect(Number.isFinite(Player.exp.intelligence)).toBe(true);
    expect(Number.isFinite(Player.skills.intelligence)).toBe(true);
    expect(Player.persistentIntelligenceData.exp).toBe(300);

    expect(sleeveInf.exp.intelligence).toBe(150);
    expect(Number.isFinite(sleeveInf.exp.intelligence)).toBe(true);
    expect(Number.isFinite(sleeveInf.skills.intelligence)).toBe(true);

    // Valid finite intelligence_exp on ver = 24 still adds cleanly once.
    expect(sleeveValid.exp.intelligence).toBe(150);
  });

  test("(d-corrupt-base) ver < 25 (ver = 24) sanitizes -Infinity, negative intelligence_exp, and corrupt base exp.intelligence", async () => {
    Player.sourceFiles.set(5, 1);
    asRecord(Player.exp).intelligence = Number.NaN;
    asRecord(Player).intelligence_exp = 65;

    const sleeveNegInf = new Sleeve();
    sleeveNegInf.exp.intelligence = 90;
    asRecord(sleeveNegInf).intelligence_exp = Number.NEGATIVE_INFINITY;

    const sleeveNeg = new Sleeve();
    sleeveNeg.exp.intelligence = 75;
    asRecord(sleeveNeg).intelligence_exp = -1_000;

    Player.sleeves.push(sleeveNegInf, sleeveNeg);

    await expect(evaluateVersionCompatibility(24)).resolves.toBeUndefined();

    expect(Player.exp.intelligence).toBe(65);
    expect(Number.isFinite(Player.exp.intelligence)).toBe(true);
    expect(sleeveNegInf.exp.intelligence).toBe(90);
    expect(Number.isFinite(sleeveNegInf.exp.intelligence)).toBe(true);
    expect(sleeveNeg.exp.intelligence).toBe(75);
    expect(Number.isFinite(sleeveNeg.exp.intelligence)).toBe(true);
  });

  test("(a-string-ver) string version '0.58.0' migrates through ver=1, ver<17, v22PlayerBreak (once), and ver<25 without exp wipe or HP degradation", async () => {
    Player.sourceFiles.set(5, 1);
    Player.factions.push(FactionName.CyberSec);
    Player.exp = {
      hacking: 95_000,
      strength: 22_000,
      defense: 65_000,
      dexterity: 14_000,
      agility: 11_000,
      charisma: 7_500,
      intelligence: 340,
    };
    Player.updateSkillLevels();
    const initialPlayerMaxHp = Math.floor(10 + Player.skills.defense / 10);
    const initialPlayerHp = Math.round(initialPlayerMaxHp * 0.5);
    Player.hp = { current: initialPlayerHp, max: initialPlayerMaxHp };

    const sleeve = new Sleeve();
    sleeve.exp = {
      hacking: 18_000,
      strength: 9_000,
      defense: 48_000,
      dexterity: 6_500,
      agility: 5_500,
      charisma: 3_500,
      intelligence: 160,
    };
    sleeve.updateSkillLevels();
    const sleeveUpdateSpy = jest.spyOn(sleeve, "updateSkillLevels");
    Player.sleeves.push(sleeve);

    await expect(evaluateVersionCompatibility("0.58.0")).resolves.toBeUndefined();

    expect(sleeveUpdateSpy).toHaveBeenCalledTimes(1);
    expect(Player.exp).toStrictEqual({
      hacking: 95_000,
      strength: 22_000,
      defense: 65_000,
      dexterity: 14_000,
      agility: 11_000,
      charisma: 7_500,
      intelligence: 340,
    });
    expect(sleeve.exp).toStrictEqual({
      hacking: 18_000,
      strength: 9_000,
      defense: 48_000,
      dexterity: 6_500,
      agility: 5_500,
      charisma: 3_500,
      intelligence: 160,
    });
    expect(Player.hp.max).toBe(Math.floor(10 + Player.skills.defense / 10));
    expect(Player.hp.max).toBeGreaterThan(10);
    expect(Player.hp.current).toBeGreaterThan(1);
    expect(Player.hp.current).toBeLessThan(Player.hp.max);
    expect(sleeve.hp.max).toBe(Math.floor(10 + sleeve.skills.defense / 10));
    expect(sleeve.hp.max).toBeGreaterThan(10);

    // AwardNFG(10) in ver < 2 + AwardNFG(10) in ver < 21 => NFG level 20, plus ver < 47 intelligence persistence.
    const nfg = Player.augmentations.find((aug) => aug.name === AugmentationName.NeuroFluxGovernor);
    expect(nfg?.level).toBe(20);
    expect(Player.factionRumors.has(FactionName.CyberSec)).toBe(true);
    expect(Player.persistentIntelligenceData.exp).toBe(340);
    expect(sleeve.persistentIntelligenceData.exp).toBe(160);
  });

  test("(b-corrupt-exp-and-negzero) evaluateVersionCompatibility(20) recovers null/array/partial exp, ignores invalid legacy *_exp, and normalizes -0 to +0", async () => {
    Player.sourceFiles.set(5, 1);
    asRecord(Player).exp = null;
    asRecord(Player).hacking_exp = -0;
    asRecord(Player).defense_exp = 50_000;
    asRecord(Player).strength_exp = Number.NaN;
    asRecord(Player).intelligence_exp = Number.POSITIVE_INFINITY;

    const sleeveArrayExp = new Sleeve();
    asRecord(sleeveArrayExp).exp = [];
    asRecord(sleeveArrayExp).defense_exp = 40_000;

    const sleevePartialExp = new Sleeve();
    asRecord(sleevePartialExp).exp = {
      hacking: 12_500,
      strength: -0,
      defense: -500,
      intelligence: 210,
    };
    asRecord(sleevePartialExp).hacking_exp = Number.POSITIVE_INFINITY;
    asRecord(sleevePartialExp).intelligence_exp = -100;

    Player.sleeves.push(sleeveArrayExp, sleevePartialExp);

    await expect(evaluateVersionCompatibility(20)).resolves.toBeUndefined();

    expect(Object.is(Player.exp.hacking, 0)).toBe(true);
    expect(Player.exp).toStrictEqual({
      hacking: 0,
      strength: 0,
      defense: 50_000,
      dexterity: 0,
      agility: 0,
      charisma: 0,
      intelligence: 0,
    });
    expect(Player.hp.max).toBe(Math.floor(10 + Player.skills.defense / 10));
    expect(Player.hp.max).toBeGreaterThan(10);

    expect(sleeveArrayExp.exp).toStrictEqual({
      hacking: 0,
      strength: 0,
      defense: 40_000,
      dexterity: 0,
      agility: 0,
      charisma: 0,
      intelligence: 0,
    });
    expect(sleeveArrayExp.hp.max).toBe(Math.floor(10 + sleeveArrayExp.skills.defense / 10));
    expect(sleeveArrayExp.hp.max).toBeGreaterThan(10);

    expect(Object.is(sleevePartialExp.exp.strength, 0)).toBe(true);
    expect(sleevePartialExp.exp).toStrictEqual({
      hacking: 12_500,
      strength: 0,
      defense: 0,
      dexterity: 0,
      agility: 0,
      charisma: 0,
      intelligence: 210,
    });
    for (const stat of STAT_KEYS) {
      expect(Object.hasOwn(Player, `${stat}_exp`)).toBe(false);
      expect(Object.hasOwn(sleevePartialExp, `${stat}_exp`)).toBe(false);
    }
  });

  test("(d-coercion-and-overflow) ver < 25 rejects boolean/array/null-proto intelligence_exp, supports numeric strings, recovers null exp, and saturates overflow to MAX_VALUE", async () => {
    Player.sourceFiles.set(5, 1);
    Player.exp.intelligence = 100;
    asRecord(Player).intelligence_exp = true;

    const sleeveArray = new Sleeve();
    sleeveArray.exp.intelligence = 100;
    asRecord(sleeveArray).intelligence_exp = [50];

    const sleeveNullProto = new Sleeve();
    sleeveNullProto.exp.intelligence = 100;
    asRecord(sleeveNullProto).intelligence_exp = Object.create(null) as unknown;

    const sleeveNumericStr = new Sleeve();
    sleeveNumericStr.exp.intelligence = 100;
    asRecord(sleeveNumericStr).intelligence_exp = "45";

    const sleeveBlankStr = new Sleeve();
    sleeveBlankStr.exp.intelligence = 100;
    asRecord(sleeveBlankStr).intelligence_exp = "   ";

    const sleeveOverflow = new Sleeve();
    sleeveOverflow.exp.intelligence = 1e307;
    asRecord(sleeveOverflow).intelligence_exp = 1.79e308;

    const sleeveNullExp = new Sleeve();
    asRecord(sleeveNullExp).exp = null;
    asRecord(sleeveNullExp).intelligence_exp = 80;

    Player.sleeves.push(sleeveArray, sleeveNullProto, sleeveNumericStr, sleeveBlankStr, sleeveOverflow, sleeveNullExp);

    await expect(evaluateVersionCompatibility(24)).resolves.toBeUndefined();

    expect(Player.exp.intelligence).toBe(100);
    expect(sleeveArray.exp.intelligence).toBe(100);
    expect(sleeveNullProto.exp.intelligence).toBe(100);
    expect(sleeveNumericStr.exp.intelligence).toBe(145);
    expect(sleeveBlankStr.exp.intelligence).toBe(100);
    expect(sleeveOverflow.exp.intelligence).toBe(Number.MAX_VALUE);
    expect(Number.isFinite(sleeveOverflow.exp.intelligence)).toBe(true);
    expect(Number.isFinite(sleeveOverflow.skills.intelligence)).toBe(true);
    expect(sleeveNullExp.exp.intelligence).toBe(80);
  });
});
