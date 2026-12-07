import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

import { FactionName } from "@enums";
import * as db from "../../src/db";
import * as Electron from "../../src/Electron";
import { AllGangs, getDefaultAllGangs, loadAllGangs, resetGangs } from "../../src/Gang/AllGangs";
import { loadPlayer } from "../../src/Player";
import { getImportDataFromSaveData, getParsedSaveData, importGame } from "../../src/SaveObject";
import { Settings } from "../../src/Settings/Settings";
import type { SaveData } from "../../src/types";
import { JSONMap, JSONSet } from "../../src/Types/Jsonable";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { Reviver } from "../../src/utils/GenericReviver";
import { decodeSaveData, encodeJsonSaveString } from "../../src/utils/SaveDataUtils";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

const SAVE_FILES_DIR = path.resolve(__dirname, "../jest/save-files");

const DO_NOT_FAKE_EXCEPT_TIMEOUT = [
  "Date",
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

function readSaveFixtureBytes(fixtureName: string): Uint8Array<ArrayBuffer> {
  const buf = fs.readFileSync(path.join(SAVE_FILES_DIR, fixtureName));
  return new Uint8Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
}

function gzipString(text: string): Uint8Array<ArrayBuffer> {
  const gz = zlib.gzipSync(Buffer.from(text, "utf8"));
  return new Uint8Array(gz.buffer.slice(gz.byteOffset, gz.byteOffset + gz.byteLength));
}

function makeAllGangsPayloadWithNullPower(): string {
  return JSON.stringify({
    [FactionName.SlumSnakes]: { power: null, territory: 0.85 },
    [FactionName.Tetrads]: { power: 500, territory: 0.15 },
    [FactionName.TheSyndicate]: { power: 100, territory: 0 },
    [FactionName.TheDarkArmy]: { power: 100, territory: 0 },
    [FactionName.SpeakersForTheDead]: { power: 100, territory: 0 },
    [FactionName.NiteSec]: { power: 100, territory: 0 },
    [FactionName.TheBlackHand]: { power: 100, territory: 0 },
  });
}

describe("Wave SM-1 — JSONSet/JSONMap Recovery, AllGangs Pre-Schema Healing & importGame Key-Order Canonicalization", () => {
  let savedSettings: typeof Settings | null = null;

  beforeAll(() => {
    savedSettings = structuredClone(Settings);
    initGameEnvironment();
  });

  beforeEach(() => {
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    Settings.SuppressLoadPopups = true;
    setupBasicTestingEnvironment();
    resetGangs();
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    resetGangs();
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    jest.restoreAllMocks();
  });

  test("P0-1a: JSONSet and JSONMap jsonReviver recover from non-array data and corrupt map entries without throwing", () => {
    const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      for (const badData of [null, "bad", 123, { a: 1 }]) {
        const revivedSet: unknown = JSON.parse(JSON.stringify({ ctor: "JSONSet", data: badData }), Reviver);
        expect(revivedSet).toBeInstanceOf(JSONSet);
        expect((revivedSet as JSONSet<unknown>).size).toBe(0);

        const revivedMap: unknown = JSON.parse(JSON.stringify({ ctor: "JSONMap", data: badData }), Reviver);
        expect(revivedMap).toBeInstanceOf(JSONMap);
        expect((revivedMap as JSONMap<unknown, unknown>).size).toBe(0);
      }

      // Mixed valid + corrupt entries inside JSONMap preserve valid 2-element pairs
      const mixedMap: unknown = JSON.parse(
        JSON.stringify({
          ctor: "JSONMap",
          data: [[1, 3], null, ["onlyKey"], [2, 1], ["a", "b", "c"], 42, { k: "v" }],
        }),
        Reviver,
      );
      expect(mixedMap).toBeInstanceOf(JSONMap);
      const map = mixedMap as JSONMap<number, number>;
      expect(map.size).toBe(2);
      expect(map.get(1)).toBe(3);
      expect(map.get(2)).toBe(1);

      // Valid JSONSet and JSONMap continue to revive identically
      const validSet = JSON.parse(JSON.stringify({ ctor: "JSONSet", data: ["a", "b"] }), Reviver) as JSONSet<string>;
      expect(validSet).toBeInstanceOf(JSONSet);
      expect([...validSet]).toStrictEqual(["a", "b"]);
    } finally {
      errSpy.mockRestore();
    }
  });

  test("P0-1b + P1-2(real .gz E2E): real legacy saves (v2.8.1, v3.0.0, v3.0.1) survive corrupt JSONSet/JSONMap and null gang power in memory", async () => {
    const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const fixtures = ["v2.8.1.gz", "v3.0.0_int_migration_bug.gz", "v3.0.1.gz"] as const;

    try {
      for (const fixtureName of fixtures) {
        const rawBytes = readSaveFixtureBytes(fixtureName);
        const decoded = JSON.parse(await decodeSaveData(rawBytes)) as {
          ctor: string;
          data: Record<string, unknown>;
        };
        const playerEnv = JSON.parse(String(decoded.data.PlayerSave)) as {
          ctor: string;
          data: Record<string, unknown>;
        };

        // Inject malformed JSONSet (factionRumors) & mixed-corrupt JSONMap (sourceFiles) + Infinity-serialized null power in AllGangsSave
        playerEnv.data.factionRumors = { ctor: "JSONSet", data: null };
        playerEnv.data.sourceFiles = { ctor: "JSONMap", data: [[1, 3], null, ["bad"], [2, 1]] };

        const mutatedPlayerSave = JSON.stringify(playerEnv);
        const mutatedAllGangsSave = makeAllGangsPayloadWithNullPower();
        const mutatedSave = await encodeJsonSaveString(
          JSON.stringify({
            ctor: "BitburnerSaveObject",
            data: {
              ...decoded.data,
              PlayerSave: mutatedPlayerSave,
              AllGangsSave: mutatedAllGangsSave,
            },
          }),
        );

        const importData = await getImportDataFromSaveData(mutatedSave);
        expect(importData.playerData).toBeDefined();
        expect(importData.playerData?.sourceFiles).toBe(4);

        const loadedPlayer = loadPlayer(mutatedPlayerSave);
        expect(loadedPlayer.sourceFiles.get(1)).toBe(3);
        expect(loadedPlayer.sourceFiles.get(2)).toBe(1);
        expect(loadedPlayer.factionRumors).toBeInstanceOf(Set);
        expect(loadedPlayer.factionRumors.size).toBe(0);

        loadAllGangs(mutatedAllGangsSave);
        expect(AllGangs[FactionName.SlumSnakes].power).toBe(0);
        expect(AllGangs[FactionName.SlumSnakes].territory).toBeCloseTo(0.85, 8);
        expect(AllGangs[FactionName.Tetrads].power).toBe(500);
        expect(AllGangs[FactionName.Tetrads].territory).toBeCloseTo(0.15, 8);
      }
    } finally {
      errSpy.mockRestore();
    }
  });

  test("P1-2: loadAllGangs heals null/missing/extra entries without wiping valid gangs, while bogus saves still resetGangs()", () => {
    jest.useFakeTimers({ doNotFake: [...DO_NOT_FAKE_EXCEPT_TIMEOUT] });
    const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const dialogSpy = jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});

    try {
      // 1. Infinity-serialized power: null on Slum Snakes preserves all valid territory and other gangs' power
      loadAllGangs(makeAllGangsPayloadWithNullPower());
      jest.runOnlyPendingTimers();
      expect(dialogSpy).not.toHaveBeenCalled();
      expect(AllGangs[FactionName.SlumSnakes].power).toBe(0);
      expect(AllGangs[FactionName.SlumSnakes].territory).toBeCloseTo(0.85, 8);
      expect(AllGangs[FactionName.Tetrads].power).toBe(500);
      expect(AllGangs[FactionName.Tetrads].territory).toBeCloseTo(0.15, 8);
      expect(AllGangs[FactionName.NiteSec].power).toBe(100);

      // 2. Missing 1 canonical gang (The Black Hand) + unknown extra key (CyberSec) preserves the 6 valid gangs
      const partialWithExtra = JSON.stringify({
        [FactionName.SlumSnakes]: { power: 400, territory: 0.4 },
        [FactionName.Tetrads]: { power: 300, territory: 0.2 },
        [FactionName.TheSyndicate]: { power: 200, territory: 0.1 },
        [FactionName.TheDarkArmy]: { power: 150, territory: 0.1 },
        [FactionName.SpeakersForTheDead]: { power: 120, territory: 0.1 },
        [FactionName.NiteSec]: { power: 80, territory: 0.1 },
        [FactionName.CyberSec]: { power: 9999, territory: 0.5 },
      });
      loadAllGangs(partialWithExtra);
      jest.runOnlyPendingTimers();
      expect(dialogSpy).not.toHaveBeenCalled();
      expect(Object.hasOwn(AllGangs, FactionName.CyberSec)).toBe(false);
      expect(AllGangs[FactionName.SlumSnakes].power).toBe(400);
      expect(AllGangs[FactionName.Tetrads].power).toBe(300);
      expect(AllGangs[FactionName.TheBlackHand].power).toBe(1);
      const terrSum = Object.values(AllGangs).reduce((acc, g) => acc + g.territory, 0);
      expect(terrSum).toBeCloseTo(1, 8);
      expect(AllGangs[FactionName.SlumSnakes].territory).toBeGreaterThan(AllGangs[FactionName.Tetrads].territory);

      // 3. Totally bogus payloads still fail AJV validation, reset all 7 gangs to defaults, and show error dialog
      const defaults = getDefaultAllGangs();
      for (const bogus of ["", "null", "[]", "{}", '{"bogus":123}', '{"Slum Snakes":null}']) {
        AllGangs[FactionName.SlumSnakes].power = 777;
        dialogSpy.mockClear();
        loadAllGangs(bogus);
        jest.runOnlyPendingTimers();
        expect(AllGangs).toStrictEqual(defaults);
        expect(dialogSpy).toHaveBeenCalledTimes(1);
      }
    } finally {
      errSpy.mockRestore();
    }
  });

  test("P1-3: importGame with overrideSettings canonicalizes reversed top-level JSON key order from real v3.0.1.gz save", async () => {
    jest.useFakeTimers({ doNotFake: [...DO_NOT_FAKE_EXCEPT_TIMEOUT] });
    const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    let savedPayload: SaveData | null = null;
    const saveSpy = jest.spyOn(db, "save").mockImplementation((data: SaveData) => {
      savedPayload = data;
      return Promise.resolve();
    });
    const pushImportSpy = jest.spyOn(Electron, "pushImportResult").mockImplementation(() => {});
    const dialogSpy = jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});

    try {
      const rawBytes = readSaveFixtureBytes("v3.0.1.gz");
      const decoded = JSON.parse(await decodeSaveData(rawBytes)) as {
        ctor: string;
        data: Record<string, unknown>;
      };

      // Re-serialize with reversed top-level key order: {"data": ..., "ctor": "BitburnerSaveObject"}
      const reversedJson = JSON.stringify({ data: decoded.data, ctor: decoded.ctor });
      expect(reversedJson.startsWith('{"data":')).toBe(true);
      const reversedSaveData = gzipString(reversedJson);

      await expect(importGame(reversedSaveData, { SyncSteamAchievements: false }, true)).resolves.toBeUndefined();
      expect(saveSpy).toHaveBeenCalledTimes(1);
      expect(pushImportSpy).toHaveBeenCalledWith(true);
      expect(dialogSpy).not.toHaveBeenCalled();
      expect(savedPayload).not.toBeNull();
      if (savedPayload === null) throw new Error("Expected db.save to receive encoded save data");

      const reEncodedJson = await decodeSaveData(savedPayload);
      expect(reEncodedJson.startsWith('{"ctor":"BitburnerSaveObject"')).toBe(true);

      const reparsed = await getParsedSaveData(savedPayload);
      const reparsedSettings = JSON.parse(reparsed.data.SettingsSave) as { SyncSteamAchievements?: boolean };
      expect(reparsedSettings.SyncSteamAchievements).toBe(false);
    } finally {
      errSpy.mockRestore();
    }
  });
});
