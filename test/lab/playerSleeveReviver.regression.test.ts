/**
 * Player / Sleeve / Exploit Null-Field Save-Import Crash Regression Suite (Bug #2.3).
 *
 * Covers:
 *   1. `sanitizeExploits()` (`src/Exploits/Exploit.ts`) & `applyExploit()`:
 *      null, undefined, primitive, plain-object, null-prototype, sparse-array, and mixed-element inputs.
 *   2. `loadPlayer()` (`src/Player.ts`) & `getImportDataFromSaveData()`:
 *      non-`PlayerObject` JSON rejection (null/primitives/plain objects/arrays/Sleeve/JSONMap),
 *      non-finite/corrupt `money` sanitization (NaN/Infinity/strings/booleans/objects/arrays/-0),
 *      legacy numeric string money preservation, and null/corrupt `exploits`.
 *   3. `PlayerObject.jsonReviver` (`src/PersonObjects/Player/PlayerObject.ts`):
 *      null/non-object/array/partial/corrupt `exp`, `skills`, `mults`, `hp`, `factions`,
 *      `factionInvitations`, `factionRumors`, `sleeves` (including `[null]` and non-`Sleeve` entries),
 *      `augmentations` / `queuedAugmentations` (including `[null]` and invalid levels), `jobs` (non-plain),
 *      legacy `sourceFiles` arrays with `null` entries, `persistentIntelligenceData`, `hashManager`,
 *      `moneySourceA`/`moneySourceB`, `hacknetNodes`, `purchasedServers`, `achievements`, `terminalCommandHistory`.
 *   4. `Sleeve.jsonReviver` (`src/PersonObjects/Sleeve/Sleeve.ts`):
 *      null/non-array/`[null]` `augmentations` & `queuedAugmentations`,
 *      null/non-object/array/partial/corrupt `exp`, `skills`, `mults`, `hp`,
 *      `persistentIntelligenceData`, `shock`/`sync`/`memory`/`storedCycles`, and `city`.
 *   5. Valid-save roundtrip parity for fully populated `PlayerObject` and `Sleeve` instances.
 */

import { AugmentationName, CityName, CompanyName, CrimeType, FactionName, JobName, LocationName } from "@enums";
import { Player, loadPlayer, setPlayer } from "@player";
import { Augmentations } from "../../src/Augmentation/Augmentations";
import { getBaseAugmentationPriceMultiplier } from "../../src/Augmentation/AugmentationHelpers";
import { PlayerOwnedAugmentation } from "../../src/Augmentation/PlayerOwnedAugmentation";
import { getBitNodeMultipliers } from "../../src/BitNode/BitNode";
import { resetIndustryResearchTrees } from "../../src/Corporation/data/IndustryData";
import { staneksGift } from "../../src/CotMG/Helper";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { Exploit, sanitizeExploits } from "../../src/Exploits/Exploit";
import { applyExploit } from "../../src/Exploits/applyExploits";
import { loadFactions } from "../../src/Faction/Factions";
import { resetGangs } from "../../src/Gang/AllGangs";
import { HashManager } from "../../src/Hacknet/HashManager";
import { recentScripts } from "../../src/Netscript/RecentScripts";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { NetscriptPorts } from "../../src/NetscriptPort";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { defaultMultipliers } from "../../src/PersonObjects/Multipliers";
import { PlayerObject } from "../../src/PersonObjects/Player/PlayerObject";
import { Sleeve } from "../../src/PersonObjects/Sleeve/Sleeve";
import { SleeveCrimeWork } from "../../src/PersonObjects/Sleeve/Work/SleeveCrimeWork";
import * as SaveObject from "../../src/SaveObject";
import { getImportDataFromSaveData, getParsedSaveData, getSaveData, loadGame } from "../../src/SaveObject";
import { GetAllServers } from "../../src/Server/AllServers";
import { Settings } from "../../src/Settings/Settings";
import { deleteStockMarket } from "../../src/StockMarket/StockMarket";
import { Terminal } from "../../src/Terminal";
import { JSONMap, JSONSet } from "../../src/Types/Jsonable";
import { CrimeWork } from "../../src/Work/CrimeWork";
import * as db from "../../src/db";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import * as FileUtils from "../../src/utils/FileUtils";
import { Replacer, Reviver } from "../../src/utils/GenericReviver";
import { MoneySourceTracker } from "../../src/utils/MoneySourceTracker";
import { encodeJsonSaveString } from "../../src/utils/SaveDataUtils";
import * as ExceptionAlert from "../../src/utils/helpers/exceptionAlert";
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

interface SerializedEnvelope {
  ctor: string;
  data: Record<string, unknown>;
}

function serializePlayerData(overrides: Record<string, unknown> = {}): string {
  const base = JSON.parse(JSON.stringify(Player, Replacer)) as SerializedEnvelope;
  return JSON.stringify({
    ctor: base.ctor,
    data: {
      ...base.data,
      ...overrides,
    },
  });
}

function serializeSleeveData(sleeve: Sleeve, overrides: Record<string, unknown> = {}): string {
  const base = JSON.parse(JSON.stringify(sleeve, Replacer)) as SerializedEnvelope;
  return JSON.stringify({
    ctor: base.ctor,
    data: {
      ...base.data,
      ...overrides,
    },
  });
}

describe("Bug #2.3 Regression Suite: Player / Sleeve / Exploit Null-Field Save-Import Crashes & NaN", () => {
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
    Settings.AutosaveInterval = 999_999;
    Settings.SuppressLoadPopups = true;
    Settings.SuppressSavedGameToast = true;
    Settings.SuppressErrorModals = true;
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    jest.spyOn(SnackbarEvents, "emit").mockImplementation(() => {});
    jest.spyOn(ExceptionAlert, "exceptionAlert").mockImplementation(() => {});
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
        // Ignore when currentServer is unavailable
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

  describe("1. sanitizeExploits() null/non-array & mixed-entry safety", () => {
    test("returns empty array instead of throwing for null, undefined, primitives, plain objects, and null-prototype objects", () => {
      const badInputs: readonly unknown[] = [
        null,
        undefined,
        42,
        0,
        true,
        false,
        "Bypass",
        "",
        {},
        { length: 2, 0: Exploit.Bypass },
        Object.create(null),
      ];

      for (const bad of badInputs) {
        expect(() => sanitizeExploits(bad)).not.toThrow();
        expect(sanitizeExploits(bad)).toStrictEqual([]);
      }
    });

    test("filters null/invalid/prototype-key entries, handles sparse arrays, and deduplicates valid exploits preserving order", () => {
      const sparse: unknown[] = [];
      sparse[2] = Exploit.N00dles;
      sparse[5] = Exploit.Bypass;

      expect(sanitizeExploits(sparse)).toStrictEqual([Exploit.N00dles, Exploit.Bypass]);

      const mixed: unknown[] = [
        null,
        undefined,
        123,
        {},
        [],
        "NotARealExploit",
        "__proto__",
        "toString",
        "constructor",
        Exploit.EditSaveFile,
        Exploit.Bypass,
        Exploit.EditSaveFile,
        Exploit.TimeCompression,
      ];
      expect(sanitizeExploits(mixed)).toStrictEqual([Exploit.EditSaveFile, Exploit.Bypass, Exploit.TimeCompression]);
    });

    test("applyExploit() does not crash when Player.exploits is null or non-array", () => {
      Reflect.set(Player, "exploits", null);
      expect(() => applyExploit()).not.toThrow();
      expect(Player.exploits).toStrictEqual([]);

      Reflect.set(Player, "exploits", { corrupt: true });
      expect(() => applyExploit()).not.toThrow();
      expect(Player.exploits).toStrictEqual([]);
    });
  });

  describe("2. loadPlayer() instanceof validation, money sanitization, and exploits safety", () => {
    test("rejects non-PlayerObject JSON payloads with a clear Error instead of TypeError or returning non-PlayerObject", () => {
      const sleevePayload = JSON.stringify(new Sleeve(), Replacer);
      const mapPayload = JSON.stringify(new JSONMap<number, number>([[1, 3]]), Replacer);

      const nonPlayerPayloads: readonly string[] = [
        "null",
        "123",
        '"hello"',
        "true",
        "[]",
        "{}",
        '{"money":100,"exploits":[]}',
        '{"money":100,"exploits":[],"whoAmI":"Player"}',
        sleevePayload,
        mapPayload,
      ];

      for (const payload of nonPlayerPayloads) {
        let caught: unknown;
        try {
          loadPlayer(payload);
        } catch (err: unknown) {
          caught = err;
        }
        expect(caught).toBeInstanceOf(Error);
        expect(caught).not.toBeInstanceOf(TypeError);
      }
    });

    test("sanitizes NaN, Infinity, -Infinity, non-numeric strings, booleans, objects, arrays, null, and -0 money to finite +0", () => {
      const corruptMoneyValues: readonly unknown[] = [
        null,
        "NaN",
        "Infinity",
        "-Infinity",
        "1e999",
        "-1e999",
        "abc",
        "123abc",
        "",
        "   ",
        true,
        false,
        {},
        [100],
        -0,
      ];

      for (const badMoney of corruptMoneyValues) {
        const loaded = loadPlayer(serializePlayerData({ money: badMoney }));
        expect(loaded).toBeInstanceOf(PlayerObject);
        expect(Number.isFinite(loaded.money)).toBe(true);
        expect(Object.is(loaded.money, 0)).toBe(true);
      }
    });

    test("preserves valid finite numeric money and valid legacy numeric-string money", () => {
      expect(loadPlayer(serializePlayerData({ money: 0 })).money).toBe(0);
      expect(loadPlayer(serializePlayerData({ money: 1e18 })).money).toBe(1e18);
      expect(loadPlayer(serializePlayerData({ money: -250.5 })).money).toBe(-250.5);
      expect(loadPlayer(serializePlayerData({ money: "1234.5" })).money).toBe(1234.5);
      expect(loadPlayer(serializePlayerData({ money: " 1e9 " })).money).toBe(1e9);
      expect(loadPlayer(serializePlayerData({ money: "-50" })).money).toBe(-50);
    });

    test("handles null, non-array, and corrupt-element exploits cleanly through loadPlayer()", () => {
      expect(loadPlayer(serializePlayerData({ exploits: null })).exploits).toStrictEqual([]);
      expect(loadPlayer(serializePlayerData({ exploits: {} })).exploits).toStrictEqual([]);
      expect(loadPlayer(serializePlayerData({ exploits: "Bypass" })).exploits).toStrictEqual([]);
      expect(
        loadPlayer(
          serializePlayerData({
            exploits: [null, 42, "Invalid", Exploit.Bypass, Exploit.Bypass, Exploit.N00dles],
          }),
        ).exploits,
      ).toStrictEqual([Exploit.Bypass, Exploit.N00dles]);
    });

    test("getImportDataFromSaveData() rejects non-PlayerObject PlayerSave and safely imports corrupt-field PlayerSave", async () => {
      const baseSaveBytes = await getSaveData();
      const parsed = await getParsedSaveData(baseSaveBytes);

      // Non-PlayerObject PlayerSave must reject cleanly (not silently succeed or crash with TypeError)
      const invalidPlayerSaveData = await encodeJsonSaveString(
        JSON.stringify({
          ctor: "BitburnerSaveObject",
          data: {
            ...parsed.data,
            PlayerSave: '{"money":500,"exploits":[]}',
          },
        }),
      );
      await expect(getImportDataFromSaveData(invalidPlayerSaveData)).rejects.toThrow(/PlayerObject/i);

      // Corrupt-field PlayerSave (null exploits, NaN money, null exp/skills/mults/factions/sleeves) must import cleanly
      const corruptPlayerSaveData = await encodeJsonSaveString(
        JSON.stringify({
          ctor: "BitburnerSaveObject",
          data: {
            ...parsed.data,
            PlayerSave: serializePlayerData({
              money: "NaN",
              exploits: null,
              exp: null,
              skills: null,
              mults: null,
              hp: { current: 0, max: 0 },
              factions: null,
              sleeves: [null],
              augmentations: [null],
              queuedAugmentations: [null],
              achievements: null,
            }),
          },
        }),
      );
      const importData = await getImportDataFromSaveData(corruptPlayerSaveData);
      expect(importData.playerData).toBeDefined();
      expect(importData.playerData?.money).toBe(0);
      expect(importData.playerData?.exploits).toBe(0);
      expect(importData.playerData?.factions).toBe(0);
      expect(importData.playerData?.augmentations).toBe(0);
      expect(importData.playerData?.achievements).toBe(0);
      expect(Number.isFinite(importData.playerData?.skills.hacking)).toBe(true);
    });
  });

  describe("3. PlayerObject.jsonReviver null/corrupt-field crash & NaN guards", () => {
    test("recovers null, non-object, array, partial, negative, and non-finite exp without crashing updateSkillLevels()", () => {
      const corruptExps: readonly unknown[] = [
        null,
        123,
        "bad",
        true,
        [],
        { ctor: "JSONMap", data: [] },
        {},
        { hacking: null, strength: "bad", defense: -1000, dexterity: "NaN", agility: -0, charisma: 2500 },
      ];

      for (const badExp of corruptExps) {
        const revived = JSON.parse(serializePlayerData({ exp: badExp }), Reviver) as PlayerObject;
        expect(revived).toBeInstanceOf(PlayerObject);
        expect(Array.isArray(revived.exp)).toBe(false);
        for (const stat of STAT_KEYS) {
          expect(typeof revived.exp[stat]).toBe("number");
          expect(Number.isFinite(revived.exp[stat])).toBe(true);
          expect(revived.exp[stat]).toBeGreaterThanOrEqual(0);
          expect(typeof revived.skills[stat]).toBe("number");
          expect(Number.isFinite(revived.skills[stat])).toBe(true);
        }
      }

      // Partial exp preserves valid finite non-negative fields and normalizes -0 to +0
      const partial = JSON.parse(
        serializePlayerData({
          exp: { hacking: 50_000, defense: -999, agility: -0, intelligence: 120 },
        }),
        Reviver,
      ) as PlayerObject;
      expect(partial.exp.hacking).toBe(50_000);
      expect(partial.exp.defense).toBe(0);
      expect(Object.is(partial.exp.agility, 0)).toBe(true);
      expect(partial.exp.intelligence).toBe(120);
      expect(partial.exp.strength).toBe(0);
      expect(partial.skills.hacking).toBeGreaterThan(1);
    });

    test("recovers null, non-object, array, and corrupt skills (including intelligence)", () => {
      const corruptSkills: readonly unknown[] = [
        null,
        42,
        "bad",
        [],
        { ctor: "JSONMap", data: [] },
        { hacking: null, intelligence: null },
        { hacking: "bad", intelligence: -15 },
      ];

      for (const badSkills of corruptSkills) {
        const revived = JSON.parse(serializePlayerData({ skills: badSkills }), Reviver) as PlayerObject;
        expect(revived).toBeInstanceOf(PlayerObject);
        expect(Array.isArray(revived.skills)).toBe(false);
        for (const stat of STAT_KEYS) {
          expect(typeof revived.skills[stat]).toBe("number");
          expect(Number.isFinite(revived.skills[stat])).toBe(true);
        }
        expect(revived.skills.intelligence).toBeGreaterThanOrEqual(0);
        // Verify JSON.stringify preserves all skills (regression guard for skills: [])
        const roundtripped = JSON.parse(JSON.stringify(revived.skills)) as Record<string, unknown>;
        expect(typeof roundtripped.hacking).toBe("number");
      }

      // Valid intelligence level is preserved
      const withInt = JSON.parse(
        serializePlayerData({
          skills: { hacking: 1, strength: 1, defense: 1, dexterity: 1, agility: 1, charisma: 1, intelligence: 42 },
        }),
        Reviver,
      ) as PlayerObject;
      expect(withInt.skills.intelligence).toBe(42);
    });

    test("recovers null, non-object, array, partial, negative, and zero mults without crashing updateSkillLevels()", () => {
      const defaultMultKeys = Object.keys(defaultMultipliers()) as (keyof ReturnType<typeof defaultMultipliers>)[];
      const corruptMults: readonly unknown[] = [
        null,
        99,
        "bad",
        [],
        { ctor: "JSONMap", data: [] },
        {},
        { hacking: null, strength: "bad", defense: -5, dexterity: 0, charisma: 2.5 },
      ];

      for (const badMults of corruptMults) {
        const revived = JSON.parse(serializePlayerData({ mults: badMults }), Reviver) as PlayerObject;
        expect(revived).toBeInstanceOf(PlayerObject);
        expect(Array.isArray(revived.mults)).toBe(false);
        for (const key of defaultMultKeys) {
          expect(typeof revived.mults[key]).toBe("number");
          expect(Number.isFinite(revived.mults[key])).toBe(true);
          expect(revived.mults[key]).toBeGreaterThan(0);
        }
      }

      const partialMults = JSON.parse(
        serializePlayerData({ mults: { hacking: 2.5, defense: -1, agility: 0 } }),
        Reviver,
      ) as PlayerObject;
      expect(partialMults.mults.hacking).toBe(2.5);
      expect(partialMults.mults.defense).toBe(1);
      expect(partialMults.mults.agility).toBe(1);
      expect(partialMults.mults.strength).toBe(1);
    });

    test("recovers corrupt hp shapes ({0,0}, negative, string, null, array, primitive) without NaN hp poisoning", () => {
      const corruptHps: readonly unknown[] = [
        null,
        123,
        "bad",
        [],
        { current: 0, max: 0 },
        { current: -5, max: 10 },
        { current: 10, max: -5 },
        { current: "bad", max: "bad" },
        { current: null, max: 0 },
      ];

      for (const badHp of corruptHps) {
        const revived = JSON.parse(serializePlayerData({ hp: badHp }), Reviver) as PlayerObject;
        expect(Number.isFinite(revived.hp.current)).toBe(true);
        expect(Number.isFinite(revived.hp.max)).toBe(true);
        expect(revived.hp.max).toBeGreaterThanOrEqual(10);
        expect(revived.hp.current).toBeGreaterThanOrEqual(0);
        expect(revived.hp.current).toBeLessThanOrEqual(revived.hp.max);
      }
    });

    test("recovers null/non-array/corrupt factions, factionInvitations, and factionRumors so loadFactions() never throws", () => {
      const revivedNull = JSON.parse(
        serializePlayerData({
          factions: null,
          factionInvitations: "CyberSec",
          factionRumors: null,
        }),
        Reviver,
      ) as PlayerObject;
      expect(revivedNull.factions).toStrictEqual([]);
      expect(revivedNull.factionInvitations).toStrictEqual([]);
      expect(revivedNull.factionRumors).toBeInstanceOf(JSONSet);
      expect(() => loadFactions("{}", revivedNull)).not.toThrow();

      const revivedMixed = JSON.parse(
        serializePlayerData({
          factions: [null, 42, {}, "NotAFaction", FactionName.CyberSec],
          factionInvitations: [null, "Fake", FactionName.NiteSec],
          factionRumors: { ctor: "JSONSet", data: [null, "Invalid", FactionName.BitRunners] },
        }),
        Reviver,
      ) as PlayerObject;
      expect(revivedMixed.factions).toStrictEqual([FactionName.CyberSec]);
      expect(revivedMixed.factionInvitations).toStrictEqual([FactionName.NiteSec]);
      expect([...revivedMixed.factionRumors]).toStrictEqual([FactionName.BitRunners]);
      expect(() => loadFactions("{}", revivedMixed)).not.toThrow();
    });

    test("recovers null/non-array sleeves and strips null or non-Sleeve entries from sleeves array", () => {
      const validSleeve = new Sleeve();
      validSleeve.memory = 25;
      const validSleeveRaw = JSON.parse(JSON.stringify(validSleeve, Replacer)) as SerializedEnvelope;

      for (const badSleeves of [null, 42, "bad", {}]) {
        const revived = JSON.parse(serializePlayerData({ sleeves: badSleeves }), Reviver) as PlayerObject;
        expect(revived.sleeves).toStrictEqual([]);
        expect(() => revived.sleevesSupportingBladeburner()).not.toThrow();
      }

      const revivedMixed = JSON.parse(
        serializePlayerData({
          sleeves: [null, 123, "bad", {}, { ctor: "JSONMap", data: [] }, validSleeveRaw],
        }),
        Reviver,
      ) as PlayerObject;
      expect(revivedMixed.sleeves).toHaveLength(1);
      expect(revivedMixed.sleeves[0]).toBeInstanceOf(Sleeve);
      expect(revivedMixed.sleeves[0].memory).toBe(25);
      expect(() => revivedMixed.sleevesSupportingBladeburner()).not.toThrow();

      // End-to-end loadPlayer() with nested corrupt Sleeve (null augs/exp/skills/mults/hp) alongside null sleeve entries
      const corruptNestedSleeve = JSON.parse(
        serializeSleeveData(validSleeve, {
          augmentations: [null, { name: AugmentationName.BitWire, level: null }],
          queuedAugmentations: null,
          exp: null,
          skills: null,
          mults: null,
          hp: null,
        }),
      ) as SerializedEnvelope;
      const loadedNested = loadPlayer(
        serializePlayerData({
          sleeves: [null, {}, corruptNestedSleeve],
        }),
      );
      expect(loadedNested.sleeves).toHaveLength(1);
      expect(loadedNested.sleeves[0]).toBeInstanceOf(Sleeve);
      expect(loadedNested.sleeves[0].augmentations).toStrictEqual([{ name: AugmentationName.BitWire, level: 1 }]);
      expect(loadedNested.sleeves[0].queuedAugmentations).toStrictEqual([]);
      expect(loadedNested.sleeves[0].hp).toStrictEqual({ current: 10, max: 10 });
      expect(() => loadedNested.sleeves[0].updateSkillLevels()).not.toThrow();
      expect(() => loadedNested.sleeves[0].process(5)).not.toThrow();
    });

    test("strips null/primitive/invalid augmentation entries and heals corrupt levels on augmentations and queuedAugmentations", () => {
      const revived = JSON.parse(
        serializePlayerData({
          augmentations: [
            null,
            42,
            "BitWire",
            [],
            { name: "NonExistentAug", level: 1 },
            { name: AugmentationName.BitWire, level: null },
            { name: AugmentationName.NeuroFluxGovernor, level: 5 },
          ],
          queuedAugmentations: [
            null,
            {},
            { name: AugmentationName.WiredReflexes, level: -3 },
            { name: AugmentationName.BionicArms, level: 1 },
          ],
        }),
        Reviver,
      ) as PlayerObject;

      expect(revived.augmentations).toStrictEqual([
        { name: AugmentationName.BitWire, level: 1 },
        { name: AugmentationName.NeuroFluxGovernor, level: 5 },
      ]);
      expect(revived.queuedAugmentations).toStrictEqual([
        { name: AugmentationName.WiredReflexes, level: 1 },
        { name: AugmentationName.BionicArms, level: 1 },
      ]);
    });

    test("recovers non-plain jobs (array/JSONMap/primitive) and corrupt legacy sourceFiles array containing null entries", () => {
      for (const badJobs of [null, [], 123, "bad", { ctor: "JSONMap", data: [] }]) {
        const revived = JSON.parse(serializePlayerData({ jobs: badJobs }), Reviver) as PlayerObject;
        expect(revived.jobs).toStrictEqual({});
        expect(Object.getPrototypeOf(revived.jobs)).toBe(Object.prototype);
      }

      const revivedLegacySf = JSON.parse(
        serializePlayerData({
          sourceFiles: [null, 123, {}, { n: "bad", lvl: 1 }, { n: 1, lvl: 3 }, { n: 10, lvl: 2 }],
        }),
        Reviver,
      ) as PlayerObject;
      expect(revivedLegacySf.sourceFiles).toBeInstanceOf(JSONMap);
      expect([...revivedLegacySf.sourceFiles.entries()]).toStrictEqual([
        [1, 3],
        [10, 2],
      ]);

      // Corrupt JSONMap sourceFiles / sourceFileOverrides entries and invalid intelligenceOverride
      const revivedCorruptSfMap = JSON.parse(
        serializePlayerData({
          sourceFiles: {
            ctor: "JSONMap",
            data: [
              [1, null],
              ["bad", 3],
              [5, 2],
            ],
          },
          bitNodeOptions: {
            sourceFileOverrides: {
              ctor: "JSONMap",
              data: [
                [2, "bad"],
                [4, 3],
              ],
            },
            intelligenceOverride: null,
          },
          currentWork: { bogus: true },
        }),
        Reviver,
      ) as PlayerObject;
      expect([...revivedCorruptSfMap.sourceFiles.entries()]).toStrictEqual([[5, 2]]);
      expect([...revivedCorruptSfMap.bitNodeOptions.sourceFileOverrides.entries()]).toStrictEqual([[4, 3]]);
      expect(revivedCorruptSfMap.bitNodeOptions.intelligenceOverride).toBeUndefined();
      expect(revivedCorruptSfMap.currentWork).toBeNull();
      expect(() => revivedCorruptSfMap.processWork(5)).not.toThrow();
      expect(() => revivedCorruptSfMap.finishWork(true)).not.toThrow();
    });

    test("recovers null/corrupt persistentIntelligenceData, hashManager, moneySources, auxiliary arrays, and core numeric fields", () => {
      const revived = JSON.parse(
        serializePlayerData({
          persistentIntelligenceData: null,
          hashManager: null,
          moneySourceA: null,
          moneySourceB: {},
          hacknetNodes: [null, 42, "hacknet-server-0"],
          purchasedServers: [null, 123, "pserv-0"],
          achievements: [null, 123, {}, { ID: "TEST_ACH", unlockedOn: 1000 }],
          terminalCommandHistory: [null, 99, "ls"],
          city: "Atlantis",
          bitNodeN: null,
          entropy: -5,
          karma: "bad",
          numPeopleKilled: null,
          sleevesFromCovenant: -2,
        }),
        Reviver,
      ) as PlayerObject;

      expect(revived.persistentIntelligenceData).toStrictEqual({ exp: 0 });
      expect(revived.hashManager).toBeInstanceOf(HashManager);
      expect(revived.moneySourceA).toBeInstanceOf(MoneySourceTracker);
      expect(revived.moneySourceB).toBeInstanceOf(MoneySourceTracker);
      expect(revived.hacknetNodes).toStrictEqual(["hacknet-server-0"]);
      expect(revived.purchasedServers).toStrictEqual(["pserv-0"]);
      expect(revived.achievements).toStrictEqual([{ ID: "TEST_ACH", unlockedOn: 1000 }]);
      expect(revived.terminalCommandHistory).toStrictEqual(["ls"]);
      expect(revived.city).toBe(CityName.Sector12);
      expect(revived.bitNodeN).toBe(1);
      expect(revived.entropy).toBe(0);
      expect(revived.karma).toBe(0);
      expect(revived.numPeopleKilled).toBe(0);
      expect(revived.sleevesFromCovenant).toBe(0);

      setPlayer(revived);
      expect(() => Player.overrideIntelligence()).not.toThrow();
      expect(() => Player.gainMoney(100, "hacking")).not.toThrow();
      expect(() => Player.applyEntropy(Player.entropy)).not.toThrow();
    });
  });

  describe("4. Sleeve.jsonReviver null/corrupt-field crash & NaN guards", () => {
    test("does not crash when sleeve augmentations or queuedAugmentations is null, non-array, or contains null/invalid entries", () => {
      const baseSleeve = new Sleeve();

      for (const badAugs of [null, 123, "bad", {}, [null], [null, undefined, 42, []]]) {
        const revived = JSON.parse(
          serializeSleeveData(baseSleeve, {
            augmentations: badAugs,
            queuedAugmentations: badAugs,
          }),
          Reviver,
        ) as Sleeve;
        expect(revived).toBeInstanceOf(Sleeve);
        expect(revived.augmentations).toStrictEqual([]);
        expect(revived.queuedAugmentations).toStrictEqual([]);
      }

      const revivedMixed = JSON.parse(
        serializeSleeveData(baseSleeve, {
          augmentations: [
            null,
            123,
            { name: "InvalidAug", level: 1 },
            { name: AugmentationName.BitWire, level: null },
            { name: AugmentationName.BionicArms, level: 1 },
          ],
          queuedAugmentations: [null, { name: AugmentationName.WiredReflexes, level: 0 }],
        }),
        Reviver,
      ) as Sleeve;
      expect(revivedMixed.augmentations).toStrictEqual([
        { name: AugmentationName.BitWire, level: 1 },
        { name: AugmentationName.BionicArms, level: 1 },
      ]);
      expect(revivedMixed.queuedAugmentations).toStrictEqual([{ name: AugmentationName.WiredReflexes, level: 1 }]);
    });

    test("recovers null, non-object, array, partial, and corrupt exp/skills/mults/hp on Sleeve so runtime methods never crash or produce NaN", () => {
      const baseSleeve = new Sleeve();
      const defaultMultKeys = Object.keys(defaultMultipliers()) as (keyof ReturnType<typeof defaultMultipliers>)[];

      const corruptPayload = serializeSleeveData(baseSleeve, {
        exp: null,
        skills: null,
        mults: null,
        hp: null,
        persistentIntelligenceData: null,
        shock: null,
        sync: "bad",
        memory: -5,
        storedCycles: null,
        city: null,
      });

      const revived = JSON.parse(corruptPayload, Reviver) as Sleeve;
      expect(revived).toBeInstanceOf(Sleeve);
      expect(revived.hp).toStrictEqual({ current: 10, max: 10 });
      expect(revived.persistentIntelligenceData).toStrictEqual({ exp: 0 });
      expect(revived.city).toBe(CityName.Sector12);
      expect(revived.shock).toBe(100);
      expect(revived.sync).toBe(1);
      expect(revived.memory).toBe(1);
      expect(revived.storedCycles).toBe(0);

      for (const stat of STAT_KEYS) {
        expect(revived.exp[stat]).toBe(0);
        expect(revived.skills[stat]).toBe(stat === "intelligence" ? 0 : 1);
      }
      for (const key of defaultMultKeys) {
        expect(revived.mults[key]).toBe(1);
      }

      // Runtime Sleeve methods must work cleanly without crashing or producing NaN
      expect(() => revived.updateSkillLevels()).not.toThrow();
      expect(() => revived.gainHackingExp(500)).not.toThrow();
      expect(() => revived.applyAugmentation(Augmentations[AugmentationName.BionicArms])).not.toThrow();
      expect(() => revived.process(5)).not.toThrow();
      expect(() => revived.overrideIntelligence()).not.toThrow();
      expect(Number.isFinite(revived.shockBonus())).toBe(true);
      expect(Number.isFinite(revived.syncBonus())).toBe(true);
      expect(Number.isFinite(revived.getMemoryUpgradeCost(1))).toBe(true);
      expect(Number.isFinite(revived.skills.hacking)).toBe(true);
    });

    test("recovers corrupt Sleeve hp shapes (string, negative, zero, array) and partial exp/skills/mults while preserving valid fields", () => {
      const baseSleeve = new Sleeve();

      for (const badHp of [
        [],
        "bad",
        { current: 0, max: 0 },
        { current: -5, max: 10 },
        { current: 10, max: -5 },
        { current: "10", max: "10" },
      ]) {
        const revived = JSON.parse(serializeSleeveData(baseSleeve, { hp: badHp }), Reviver) as Sleeve;
        expect(revived.hp).toStrictEqual({ current: 10, max: 10 });
      }

      const partial = JSON.parse(
        serializeSleeveData(baseSleeve, {
          hp: { current: 15, max: 25 },
          exp: { hacking: 10_000, defense: -50, agility: -0 },
          skills: { hacking: 75, defense: 0, intelligence: 12 },
          mults: { hacking: 1.5, defense: -2, agility: 0 },
          memory: 999,
          currentWork: { bogus: true },
        }),
        Reviver,
      ) as Sleeve;
      expect(partial.hp).toStrictEqual({ current: 15, max: 25 });
      expect(partial.exp.hacking).toBe(10_000);
      expect(partial.exp.defense).toBe(0);
      expect(Object.is(partial.exp.agility, 0)).toBe(true);
      expect(partial.skills.hacking).toBe(75);
      expect(partial.skills.defense).toBe(1);
      expect(partial.skills.intelligence).toBe(12);
      expect(partial.mults.hacking).toBe(1.5);
      expect(partial.mults.defense).toBe(1);
      expect(partial.mults.agility).toBe(1);
      expect(partial.memory).toBe(1);
      expect(partial.currentWork).toBeNull();
      expect(() => partial.process(5)).not.toThrow();
      expect(() => partial.stopWork()).not.toThrow();
    });
  });

  describe("5. Valid-save roundtrip parity", () => {
    test("fully populated valid PlayerObject with Sleeves, Augmentations, Factions, Jobs, and Exploits revives identically", () => {
      Player.money = 987_654_321.25;
      Player.exploits = [Exploit.Bypass, Exploit.EditSaveFile];
      Player.factions = [FactionName.CyberSec, FactionName.NiteSec];
      Player.factionInvitations = [FactionName.TheBlackHand];
      Player.factionRumors = new JSONSet<FactionName>([FactionName.CyberSec]);
      Player.jobs = { [CompanyName.ECorp]: JobName.software0 };
      Player.augmentations = [new PlayerOwnedAugmentation(AugmentationName.BitWire)];
      Player.queuedAugmentations = [new PlayerOwnedAugmentation(AugmentationName.WiredReflexes)];
      Player.exp = {
        hacking: 50_000,
        strength: 10_000,
        defense: 20_000,
        dexterity: 15_000,
        agility: 12_000,
        charisma: 8_000,
        intelligence: 500,
      };
      Player.skills.intelligence = 25;
      Player.persistentIntelligenceData = { exp: 500 };
      Player.mults.hacking = 1.75;
      Player.updateSkillLevels();

      const sleeve = new Sleeve();
      sleeve.memory = 40;
      sleeve.shock = 12.5;
      sleeve.sync = 88.5;
      sleeve.hp = { current: 18, max: 20 };
      sleeve.exp.hacking = 12_345;
      sleeve.skills.hacking = 99;
      sleeve.mults.hacking = 1.25;
      sleeve.augmentations = [{ name: AugmentationName.BionicArms, level: 1 }];
      Player.sleeves = [sleeve];

      const serialized = JSON.stringify(Player, Replacer);
      const revived = loadPlayer(serialized);

      expect(revived).toBeInstanceOf(PlayerObject);
      expect(revived.money).toBe(987_654_321.25);
      expect(revived.exploits).toStrictEqual([Exploit.Bypass, Exploit.EditSaveFile]);
      expect(revived.factions).toStrictEqual([FactionName.CyberSec, FactionName.NiteSec]);
      expect(revived.factionInvitations).toStrictEqual([FactionName.TheBlackHand]);
      expect([...revived.factionRumors]).toStrictEqual([FactionName.CyberSec]);
      expect(revived.jobs).toStrictEqual({ [CompanyName.ECorp]: JobName.software0 });
      expect(revived.augmentations).toStrictEqual([{ name: AugmentationName.BitWire, level: 1 }]);
      expect(revived.queuedAugmentations).toStrictEqual([{ name: AugmentationName.WiredReflexes, level: 1 }]);
      expect(revived.exp).toStrictEqual(Player.exp);
      expect(revived.skills).toStrictEqual(Player.skills);
      expect(revived.mults).toStrictEqual(Player.mults);
      expect(revived.hp).toStrictEqual(Player.hp);
      expect(revived.sleeves).toHaveLength(1);
      expect(revived.sleeves[0]).toBeInstanceOf(Sleeve);
      expect(revived.sleeves[0].memory).toBe(40);
      expect(revived.sleeves[0].shock).toBe(12.5);
      expect(revived.sleeves[0].sync).toBe(88.5);
      expect(revived.sleeves[0].hp).toStrictEqual({ current: 18, max: 20 });
      expect(revived.sleeves[0].exp.hacking).toBe(12_345);
      expect(revived.sleeves[0].skills.hacking).toBe(99);
      expect(revived.sleeves[0].mults.hacking).toBe(1.25);
      expect(revived.sleeves[0].augmentations).toStrictEqual([{ name: AugmentationName.BionicArms, level: 1 }]);
    });
  });

  describe("6. Adversarial hardening: method overwrites, cross-class work, aug levels, BitNode/SF bounds, subsystems, and Sleeve HP overflow", () => {
    test("PlayerObject.includedKeys excludes own-property methods so crafted saves cannot overwrite calculateSkill or activeSourceFileLvl", async () => {
      const template = new PlayerObject() as unknown as Record<string, unknown>;
      expect(PlayerObject.includedKeys).not.toBeNull();
      for (const key of PlayerObject.includedKeys ?? []) {
        expect(typeof template[key]).not.toBe("function");
      }

      const craftedPlayerSave = serializePlayerData({
        calculateSkill: null,
        activeSourceFileLvl: null,
        sourceFileLvl: 123,
        gainMoney: null,
        reapplyAllAugmentations: null,
      });

      const revived = loadPlayer(craftedPlayerSave);
      expect(typeof revived.calculateSkill).toBe("function");
      expect(typeof revived.activeSourceFileLvl).toBe("function");
      expect(typeof revived.sourceFileLvl).toBe("function");
      expect(typeof revived.gainMoney).toBe("function");
      expect(typeof revived.reapplyAllAugmentations).toBe("function");
      expect(() => revived.updateSkillLevels()).not.toThrow();
      expect(() => revived.gainMoney(100, "hacking")).not.toThrow();
      expect(() => revived.reapplyAllAugmentations()).not.toThrow();

      // End-to-end getImportDataFromSaveData() must not crash on activeSourceFileLvl
      const baseSaveBytes = await getSaveData();
      const parsed = await getParsedSaveData(baseSaveBytes);
      const craftedSaveBytes = await encodeJsonSaveString(
        JSON.stringify({
          ctor: "BitburnerSaveObject",
          data: {
            ...parsed.data,
            PlayerSave: craftedPlayerSave,
          },
        }),
      );
      const importData = await getImportDataFromSaveData(craftedSaveBytes);
      expect(importData.playerData?.bitNodeLevel).toBeGreaterThanOrEqual(1);
    });

    test("Sleeve.jsonReviver blocks own/prototype method and constructor overwrites while preserving legacy migration fields", () => {
      const baseSleeve = new Sleeve();
      const revived = JSON.parse(
        serializeSleeveData(baseSleeve, {
          calculateSkill: null,
          updateSkillLevels: null,
          process: 123,
          stopWork: "bad",
          whoAmI: null,
          constructor: null,
          jsonReplacer: 123,
          toJSON: "evil",
          hacking_exp: 42_000,
        }),
        Reviver,
      ) as Sleeve;

      expect(revived).toBeInstanceOf(Sleeve);
      expect(revived.constructor).toBe(Sleeve);
      expect(Object.hasOwn(revived, "jsonReplacer")).toBe(false);
      expect(Object.hasOwn(revived, "toJSON")).toBe(false);
      expect(typeof revived.calculateSkill).toBe("function");
      expect(typeof revived.updateSkillLevels).toBe("function");
      expect(typeof revived.process).toBe("function");
      expect(typeof revived.stopWork).toBe("function");
      expect(revived.whoAmI()).toBe("Sleeve");
      expect(() => revived.updateSkillLevels()).not.toThrow();
      expect(() => revived.process(5)).not.toThrow();
      expect(() => revived.stopWork()).not.toThrow();

      // Replacer must still recognize the revived Sleeve (constructor not clobbered)
      const reserialized = JSON.parse(JSON.stringify(revived, Replacer)) as SerializedEnvelope;
      expect(reserialized.ctor).toBe("Sleeve");

      // Legacy migration field still retained for pre-v25 save migrations
      expect((revived as unknown as Record<string, unknown>).hacking_exp).toBe(42_000);
    });

    test("rejects cross-class currentWork (SleeveWork on PlayerObject, PlayerWork on Sleeve) while preserving valid works", () => {
      const sleeveCrimeRaw = JSON.parse(
        JSON.stringify(new SleeveCrimeWork(CrimeType.mug), Replacer),
      ) as SerializedEnvelope;
      const playerCrimeRaw = JSON.parse(
        JSON.stringify(new CrimeWork({ crimeType: CrimeType.mug, singularity: false }), Replacer),
      ) as SerializedEnvelope;

      // SleeveWork placed in Player.currentWork must be rejected so processWork() never crashes
      const playerWithSleeveWork = JSON.parse(
        serializePlayerData({ currentWork: sleeveCrimeRaw }),
        Reviver,
      ) as PlayerObject;
      expect(playerWithSleeveWork.currentWork).toBeNull();
      expect(() => playerWithSleeveWork.processWork(5)).not.toThrow();
      expect(() => playerWithSleeveWork.finishWork(true)).not.toThrow();

      // Valid PlayerWork is preserved
      const playerWithValidWork = JSON.parse(
        serializePlayerData({ currentWork: playerCrimeRaw }),
        Reviver,
      ) as PlayerObject;
      expect(playerWithValidWork.currentWork).toBeInstanceOf(CrimeWork);

      // PlayerWork placed in Sleeve.currentWork must be rejected so sleeve.process() never poisons cyclesWorked
      const baseSleeve = new Sleeve();
      const sleeveWithPlayerWork = JSON.parse(
        serializeSleeveData(baseSleeve, { currentWork: playerCrimeRaw }),
        Reviver,
      ) as Sleeve;
      expect(sleeveWithPlayerWork.currentWork).toBeNull();
      expect(() => sleeveWithPlayerWork.process(5)).not.toThrow();

      // Valid SleeveWork is preserved
      const sleeveWithValidWork = JSON.parse(
        serializeSleeveData(baseSleeve, { currentWork: sleeveCrimeRaw }),
        Reviver,
      ) as Sleeve;
      expect(sleeveWithValidWork.currentWork).toBeInstanceOf(SleeveCrimeWork);
    });

    test("repairs non-repeatable augs with level !== 1 and fractional aug levels so reapplyAllAugmentations() never throws", () => {
      const revived = JSON.parse(
        serializePlayerData({
          augmentations: [
            { name: AugmentationName.BitWire, level: 5 },
            { name: AugmentationName.WiredReflexes, level: 1.5 },
            { name: AugmentationName.NeuroFluxGovernor, level: 2.5 },
            { name: AugmentationName.NeuroFluxGovernor, level: 4 },
            { name: AugmentationName.TheThread, level: 3 },
          ],
          queuedAugmentations: [
            { name: AugmentationName.BionicArms, level: 3 },
            { name: AugmentationName.NeuroFluxGovernor, level: 1.2 },
          ],
        }),
        Reviver,
      ) as PlayerObject;

      expect(revived.augmentations).toStrictEqual([
        { name: AugmentationName.BitWire, level: 1 },
        { name: AugmentationName.WiredReflexes, level: 1 },
        { name: AugmentationName.NeuroFluxGovernor, level: 4 },
        { name: AugmentationName.TheThread, level: 3 },
      ]);
      // Downlevel queued NFG (repaired 1.2 -> 1 <= installed 4) is dropped by Q12-AP-1 cross-validation
      expect(revived.queuedAugmentations).toStrictEqual([{ name: AugmentationName.BionicArms, level: 1 }]);

      // Solo fractional repeatable levels still repair cleanly to level 1 when non-overlapping
      const soloFractionalInstalled = JSON.parse(
        serializePlayerData({
          augmentations: [{ name: AugmentationName.NeuroFluxGovernor, level: 2.5 }],
        }),
        Reviver,
      ) as PlayerObject;
      expect(soloFractionalInstalled.augmentations).toStrictEqual([
        { name: AugmentationName.NeuroFluxGovernor, level: 1 },
      ]);
      const soloFractionalQueued = JSON.parse(
        serializePlayerData({
          queuedAugmentations: [{ name: AugmentationName.NeuroFluxGovernor, level: 1.2 }],
        }),
        Reviver,
      ) as PlayerObject;
      expect(soloFractionalQueued.queuedAugmentations).toStrictEqual([
        { name: AugmentationName.NeuroFluxGovernor, level: 1 },
      ]);

      setPlayer(revived);
      expect(() => Player.reapplyAllAugmentations()).not.toThrow();
      expect(() => Player.applyEntropy(1)).not.toThrow();

      const sleeve = JSON.parse(
        serializeSleeveData(new Sleeve(), {
          augmentations: [
            { name: AugmentationName.BionicArms, level: 5 },
            { name: AugmentationName.BitWire, level: 1.5 },
          ],
        }),
        Reviver,
      ) as Sleeve;
      expect(sleeve.augmentations).toStrictEqual([
        { name: AugmentationName.BionicArms, level: 1 },
        { name: AugmentationName.BitWire, level: 1 },
      ]);
    });

    test("sanitizes out-of-range bitNodeN and invalid/negative/out-of-range sourceFiles so BitNode mults and aug costs never throw or produce NaN", () => {
      for (const badBn of [0, -5, 999, 1.5, null, "1"]) {
        const revived = JSON.parse(serializePlayerData({ bitNodeN: badBn }), Reviver) as PlayerObject;
        expect(revived.bitNodeN).toBe(1);
        expect(() => getBitNodeMultipliers(revived.bitNodeN, 1)).not.toThrow();
      }

      const revivedSf = JSON.parse(
        serializePlayerData({
          sourceFiles: {
            ctor: "JSONMap",
            data: [
              [10, -1],
              [11, 5],
              [1, 2.5],
              [999, 3],
              [12, 10],
              [3, 3],
            ],
          },
          bitNodeOptions: {
            sourceFileOverrides: {
              ctor: "JSONMap",
              data: [
                [10, -2],
                [11, 4],
                [2, 1.5],
                [999, 1],
                [5, 0],
                [12, 5],
              ],
            },
            disableGang: "false",
            restrictHomePCUpgrade: 1,
            intelligenceOverride: 12.5,
          },
        }),
        Reviver,
      ) as PlayerObject;

      expect([...revivedSf.sourceFiles.entries()]).toStrictEqual([
        [12, 10],
        [3, 3],
      ]);
      expect([...revivedSf.bitNodeOptions.sourceFileOverrides.entries()]).toStrictEqual([
        [5, 0],
        [12, 5],
      ]);
      expect(revivedSf.bitNodeOptions.disableGang).toBe(false);
      expect(revivedSf.bitNodeOptions.restrictHomePCUpgrade).toBe(false);
      expect(revivedSf.bitNodeOptions.intelligenceOverride).toBeUndefined();

      setPlayer(revivedSf);
      expect(Number.isFinite(getBaseAugmentationPriceMultiplier())).toBe(true);

      // Explicitly verify negative SF11 level is rejected so augmentation price multiplier never becomes NaN
      const revivedNegSf11 = JSON.parse(
        serializePlayerData({
          sourceFiles: { ctor: "JSONMap", data: [[11, -1]] },
        }),
        Reviver,
      ) as PlayerObject;
      expect([...revivedNegSf11.sourceFiles.entries()]).toStrictEqual([]);
      setPlayer(revivedNegSf11);
      expect(Number.isFinite(getBaseAugmentationPriceMultiplier())).toBe(true);

      // Legacy pre-2.3 sourceFiles array with negative/invalid levels must also be filtered
      const revivedLegacySf = JSON.parse(
        serializePlayerData({
          sourceFiles: [
            { n: 11, lvl: -1 },
            { n: 11, lvl: 5 },
            { n: 999, lvl: 1 },
            { n: 1, lvl: 3 },
            { n: 12, lvl: 4 },
          ],
        }),
        Reviver,
      ) as PlayerObject;
      expect([...revivedLegacySf.sourceFiles.entries()]).toStrictEqual([
        [1, 3],
        [12, 4],
      ]);
    });

    test("resets corrupt corporation/gang/bladeburner, location, reset timestamps, boolean flags, and non-integer sleevesFromCovenant", () => {
      const revived = JSON.parse(
        serializePlayerData({
          corporation: {},
          gang: 123,
          bladeburner: "bad",
          location: null,
          lastAugReset: null,
          lastNodeReset: "bad",
          has4SData: "yes",
          has4SDataTixApi: 123,
          hasTixApiAccess: {},
          hasWseAccount: [],
          focus: "true",
          sleevesFromCovenant: 2.5,
        }),
        Reviver,
      ) as PlayerObject;

      expect(revived.corporation).toBeNull();
      expect(revived.gang).toBeNull();
      expect(revived.bladeburner).toBeNull();
      expect(revived.inGang()).toBe(false);
      expect(revived.location).toBe(LocationName.TravelAgency);
      expect(revived.lastAugReset).toBe(-1);
      expect(revived.lastNodeReset).toBe(-1);
      expect(revived.has4SData).toBe(false);
      expect(revived.has4SDataTixApi).toBe(false);
      expect(revived.hasTixApiAccess).toBe(false);
      expect(revived.hasWseAccount).toBe(false);
      expect(revived.focus).toBe(false);
      expect(revived.sleevesFromCovenant).toBe(0);

      setPlayer(revived);
      const sleeve = new Sleeve();
      expect(() => sleeve.findPurchasableAugs()).not.toThrow();
      expect(sleeve.bladeburner("Training")).toBe(false);
    });

    test("clamps Sleeve hp.current <= hp.max so extreme ratios never overflow hp.current to Infinity in gainDefenseExp()", () => {
      const revived = JSON.parse(
        serializeSleeveData(new Sleeve(), {
          hp: { current: 1e308, max: 1e-308 },
        }),
        Reviver,
      ) as Sleeve;

      expect(revived.hp.current).toBeLessThanOrEqual(revived.hp.max);
      revived.gainDefenseExp(100);
      expect(Number.isFinite(revived.hp.current)).toBe(true);
      expect(Number.isFinite(revived.hp.max)).toBe(true);
      expect(revived.hp.current).toBeLessThanOrEqual(revived.hp.max);
    });

    test("rejects non-decimal numeric string literals (hex/binary/octal) and huge non-matching digit strings without ReDoS in money sanitization", () => {
      for (const nonDecimal of ["0x10", "0XFF", "0b101", "0o10", "1_000", `${"1".repeat(30_000)}a`]) {
        const startMs = performance.now();
        const loaded = loadPlayer(serializePlayerData({ money: nonDecimal }));
        expect(Object.is(loaded.money, 0)).toBe(true);
        expect(performance.now() - startMs).toBeLessThan(200);
      }
    });

    test("end-to-end loadGame() with corrupt PlayerSave combined with legacy version migration (ver = 20) completes cleanly", async () => {
      const baseSaveBytes = await getSaveData();
      const parsed = await getParsedSaveData(baseSaveBytes);

      const corruptLegacySleeve = JSON.parse(
        serializeSleeveData(new Sleeve(), {
          augmentations: [null, { name: AugmentationName.BionicArms, level: 4 }],
          queuedAugmentations: null,
          exp: null,
          skills: null,
          mults: null,
          hp: { current: 1e308, max: 1e-308 },
          calculateSkill: null,
        }),
      ) as SerializedEnvelope;

      const corruptSaveBytes = await encodeJsonSaveString(
        JSON.stringify({
          ctor: "BitburnerSaveObject",
          data: {
            ...parsed.data,
            VersionSave: "20",
            PlayerSave: serializePlayerData({
              money: "0x10",
              exploits: null,
              exp: null,
              skills: null,
              mults: null,
              hp: { current: 0, max: 0 },
              factions: null,
              sleeves: [null, corruptLegacySleeve],
              augmentations: [null, { name: AugmentationName.BitWire, level: 3 }],
              queuedAugmentations: null,
              corporation: {},
              gang: 123,
              bladeburner: "bad",
              bitNodeN: 999,
              calculateSkill: null,
            }),
          },
        }),
      );

      await expect(loadGame(corruptSaveBytes)).resolves.toBe(true);
      expect(Player.money).toBe(0);
      expect(Player.exploits).toStrictEqual([]);
      expect(Player.bitNodeN).toBe(1);
      expect(Player.corporation).toBeNull();
      expect(Player.gang).toBeNull();
      expect(Player.bladeburner).toBeNull();
      expect(Player.sleeves).toHaveLength(1);
      expect(Number.isFinite(Player.hp.current)).toBe(true);
      expect(Number.isFinite(Player.sleeves[0].hp.current)).toBe(true);
    });
  });
});
