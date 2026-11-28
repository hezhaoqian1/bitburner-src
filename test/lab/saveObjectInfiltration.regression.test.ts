import fs from "node:fs";
import zlib from "node:zlib";
import { FactionName, LocationName } from "@enums";
import { Player } from "@player";
import { Aliases, GlobalAliases } from "../../src/Alias";
import { validBitNodes } from "../../src/BitNode/Constants";
import { resetIndustryResearchTrees } from "../../src/Corporation/data/IndustryData";
import { staneksGift } from "../../src/CotMG/Helper";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { prestigeDarknetState } from "../../src/DarkNet/models/DarknetState";
import * as ExportBonus from "../../src/ExportBonus";
import { joinFaction } from "../../src/Faction/FactionHelpers";
import { Factions } from "../../src/Faction/Factions";
import { AllGangs, getDefaultAllGangs, resetGangs } from "../../src/Gang/AllGangs";
import { resetGoPromises } from "../../src/Go/boardAnalysis/goAI";
import { loadInfiltrations } from "../../src/Infiltration/SaveLoadInfiltration";
import {
  InfiltrationState,
  InfiltrationStateDefault,
  calculateMarketDemandMultiplier,
  decreaseMarketDemandMultiplier,
} from "../../src/Infiltration/formulas/game";
import { recentScripts } from "../../src/Netscript/RecentScripts";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { NetscriptPorts } from "../../src/NetscriptPort";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import {
  assertBitburnerSaveObjectType,
  getParsedSaveData,
  getSaveData,
  loadGame,
  loadedSaveObjectMiniDump,
} from "../../src/SaveObject";
import { GetAllServers } from "../../src/Server/AllServers";
import { Settings } from "../../src/Settings/Settings";
import { deleteStockMarket } from "../../src/StockMarket/StockMarket";
import { Terminal } from "../../src/Terminal";
import * as db from "../../src/db";
import type { SaveData } from "../../src/types";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import { formatPercent } from "../../src/ui/formatNumber";
import { isSaveDataFromNewerVersions } from "../../src/utils/ErrorHelper";
import * as FileUtils from "../../src/utils/FileUtils";
import { encodeJsonSaveString } from "../../src/utils/SaveDataUtils";
import * as ExceptionAlert from "../../src/utils/helpers/exceptionAlert";
import { fixDoImportIssue, getNS, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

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

const V301_FIXTURE = "test/jest/save-files/v3.0.1.gz";
const V281_FIXTURE = "test/jest/save-files/v2.8.1.gz";

describe("Bug #2.4B Regression Suite — SaveObject In-Session Leaks & Infiltration NaN/Validation Guards", () => {
  let savedSettings: typeof Settings | null = null;
  let savedTerminalHistory: typeof Terminal.outputHistory = [];

  beforeAll(() => {
    savedSettings = structuredClone(Settings);
    savedTerminalHistory = Terminal.outputHistory.slice();
    initGameEnvironment();
  });

  function resetAllSingletons(): void {
    prestigeWorkerScripts();
    cancelAllPendingSpawns();
    NetscriptPorts.clear();
    if (GetAllServers(true).length > 0) {
      try {
        clearDarknet();
      } catch {
        // Ignore when Player.currentServer is unavailable during teardown
      }
    }
    prestigeDarknetState(true);
    resetGangs();
    ExportBonus.setLastExportBonus(0);
    loadedSaveObjectMiniDump.VersionSave = undefined;
    Object.assign(InfiltrationState, InfiltrationStateDefault);
    deleteStockMarket();
    resetIndustryResearchTrees();
    resetGoPromises();
    staneksGift.fragments.length = 0;
    Aliases.clear();
    GlobalAliases.clear();
    recentScripts.length = 0;
  }

  function installTestMocks(): void {
    Settings.AutosaveInterval = 999_999;
    Settings.SuppressLoadPopups = true;
    Settings.SuppressSavedGameToast = true;
    Settings.SuppressErrorModals = true;
    Settings.SuppressFactionInvites = true;
    Settings.SuppressTravelConfirmation = true;
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    jest.spyOn(SnackbarEvents, "emit").mockImplementation(() => {});
    jest.spyOn(FileUtils, "downloadContentAsFile").mockImplementation(() => {});
    jest.spyOn(db, "save").mockResolvedValue(undefined);
    jest.spyOn(db, "load").mockResolvedValue(new Uint8Array([1]));
    jest.spyOn(ExceptionAlert, "exceptionAlert").mockImplementation(() => {});
  }

  function encodeRawGzipSave(jsonString: string): Uint8Array<ArrayBuffer> {
    const gz = zlib.gzipSync(Buffer.from(jsonString, "utf8"));
    const bytes = new Uint8Array(new ArrayBuffer(gz.byteLength));
    bytes.set(gz);
    return bytes;
  }

  async function buildEncodedSave(mutator?: (data: Record<string, unknown>) => void): Promise<SaveData> {
    const raw = await getSaveData();
    const parsed = await getParsedSaveData(raw);
    const dataRecord: Record<string, unknown> = { ...parsed.data };
    if (mutator) {
      mutator(dataRecord);
    }
    return await encodeJsonSaveString(JSON.stringify({ ctor: "BitburnerSaveObject", data: dataRecord }));
  }

  async function buildPlainObjectSave(
    mutator?: (data: Record<string, unknown>) => void,
  ): Promise<Uint8Array<ArrayBuffer>> {
    const raw = await getSaveData();
    const parsed = await getParsedSaveData(raw);
    const dataRecord: Record<string, unknown> = { ...parsed.data };
    if (mutator) {
      mutator(dataRecord);
    }
    return encodeRawGzipSave(JSON.stringify(dataRecord));
  }

  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: [...DO_NOT_FAKE_EXCEPT_DATE_AND_TIMEOUT] });
    jest.setSystemTime(1_750_000_000_000);
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    resetAllSingletons();
    setupBasicTestingEnvironment();
    for (const sf of validBitNodes) {
      Player.sourceFiles.set(sf, 3);
    }
    const nsInit = getNS();
    nsInit.singularity.b1tflum3(1);
    resetAllSingletons();
    Player.money = 1e18;
    Player.karma = -100_000;
    installTestMocks();
  });

  afterEach(() => {
    resetAllSingletons();
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    Terminal.outputHistory.length = 0;
    Terminal.outputHistory.push(...savedTerminalHistory);
  });

  describe("1. SaveObject.loadGame() — AllGangs in-session leak", () => {
    test("loading a save without Player.gang resets AllGangs to defaults instead of leaking Session A gang state", async () => {
      // Build Save B (no gang) before poisoning Session A
      const saveBWithoutGang = await getSaveData();

      // Poison Session A with an endgame gang state
      joinFaction(Factions[FactionName.SlumSnakes]);
      Player.startGang(FactionName.SlumSnakes, false);
      AllGangs[FactionName.SlumSnakes].power = 999_999;
      AllGangs[FactionName.SlumSnakes].territory = 0.99;
      AllGangs[FactionName.Tetrads].power = 12_345;
      AllGangs[FactionName.Tetrads].territory = 0.01;

      const loaded = await loadGame(saveBWithoutGang);
      expect(loaded).toBe(true);
      expect(Player.gang).toBeNull();
      expect(AllGangs).toStrictEqual(getDefaultAllGangs());

      // Starting a fresh gang in Save B must NOT inherit Session A's territory/power
      joinFaction(Factions[FactionName.SlumSnakes]);
      Player.startGang(FactionName.SlumSnakes, false);
      expect(AllGangs[FactionName.SlumSnakes].power).toBe(1);
      expect(AllGangs[FactionName.SlumSnakes].territory).toBeCloseTo(1 / 7, 12);

      // Even if a gang-free save contains a stray non-empty AllGangsSave string, AllGangs resets to defaults
      const gangFreeWithStrayAllGangs = await buildEncodedSave((data) => {
        const parsedPlayer = JSON.parse(String(data.PlayerSave)) as { data: Record<string, unknown> };
        parsedPlayer.data.gang = null;
        data.PlayerSave = JSON.stringify(parsedPlayer);
        data.AllGangsSave = JSON.stringify(AllGangs);
      });
      AllGangs[FactionName.SlumSnakes].power = 888_888;
      expect(await loadGame(gangFreeWithStrayAllGangs)).toBe(true);
      expect(Player.gang).toBeNull();
      expect(AllGangs).toStrictEqual(getDefaultAllGangs());
    });

    test("loading a save with Player.gang but missing or empty AllGangsSave resets AllGangs to defaults", async () => {
      // Create a save that has Player.gang, then strip/empty AllGangsSave
      joinFaction(Factions[FactionName.SlumSnakes]);
      Player.startGang(FactionName.SlumSnakes, false);
      const saveWithEmptyAllGangs = await buildEncodedSave((data) => {
        data.AllGangsSave = "";
      });
      const saveWithMissingAllGangs = await buildPlainObjectSave((data) => {
        delete data.AllGangsSave;
      });

      // Poison in-session AllGangs as Session A
      AllGangs[FactionName.SlumSnakes].power = 500_000;
      AllGangs[FactionName.SlumSnakes].territory = 0.85;

      expect(await loadGame(saveWithEmptyAllGangs)).toBe(true);
      expect(Player.gang).not.toBeNull();
      expect(AllGangs).toStrictEqual(getDefaultAllGangs());

      // Poison again and load plain-object save where AllGangsSave is omitted
      AllGangs[FactionName.SlumSnakes].power = 750_000;
      AllGangs[FactionName.SlumSnakes].territory = 0.95;

      expect(await loadGame(saveWithMissingAllGangs)).toBe(true);
      expect(Player.gang).not.toBeNull();
      expect(AllGangs).toStrictEqual(getDefaultAllGangs());
    });

    test("loading a legacy fixture without a gang (v2.8.1.gz) after v3.0.1.gz resets AllGangs", async () => {
      const v301Bytes = new Uint8Array(fs.readFileSync(V301_FIXTURE));
      const v281Bytes = new Uint8Array(fs.readFileSync(V281_FIXTURE));

      expect(await loadGame(v301Bytes)).toBe(true);
      expect(Player.gang).not.toBeNull();
      expect(AllGangs[FactionName.SlumSnakes].power).toBe(1000);

      expect(await loadGame(v281Bytes)).toBe(true);
      expect(Player.gang).toBeNull();
      expect(AllGangs).toStrictEqual(getDefaultAllGangs());
    });

    test("loading a save with Player.gang and corrupt AllGangsSave resets stale AllGangs to defaults", async () => {
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        joinFaction(Factions[FactionName.SlumSnakes]);
        Player.startGang(FactionName.SlumSnakes, false);

        const corruptAllGangsValues = ["{bad json", "{}", "null", '{"Slum Snakes":{"power":1e400,"territory":0.14}}'];
        for (const corruptAllGangs of corruptAllGangsValues) {
          const corruptSave = await buildEncodedSave((data) => {
            data.AllGangsSave = corruptAllGangs;
          });
          AllGangs[FactionName.SlumSnakes].power = 666_666;
          AllGangs[FactionName.SlumSnakes].territory = 0.91;

          expect(await loadGame(corruptSave)).toBe(true);
          expect(Player.gang).not.toBeNull();
          expect(AllGangs).toStrictEqual(getDefaultAllGangs());
        }
      } finally {
        errSpy.mockRestore();
      }
    });
  });

  describe("2. SaveObject.loadGame() — ExportBonus.LastExportBonus in-session leak", () => {
    test("loading a save with missing or empty LastExportBonus resets LastExportBonus to 0", async () => {
      const saveWithEmptyExportBonus = await buildEncodedSave((data) => {
        data.LastExportBonus = "";
      });
      const saveWithoutExportBonus = await buildPlainObjectSave((data) => {
        delete data.LastExportBonus;
      });

      const recentTimestamp = Date.now() - 1000;
      ExportBonus.setLastExportBonus(recentTimestamp);
      expect(ExportBonus.canGetBonus()).toBe(false);

      expect(await loadGame(saveWithEmptyExportBonus)).toBe(true);
      expect(ExportBonus.LastExportBonus).toBe(0);
      expect(ExportBonus.canGetBonus()).toBe(true);

      ExportBonus.setLastExportBonus(recentTimestamp);
      expect(ExportBonus.canGetBonus()).toBe(false);

      expect(await loadGame(saveWithoutExportBonus)).toBe(true);
      expect(ExportBonus.LastExportBonus).toBe(0);
      expect(ExportBonus.canGetBonus()).toBe(true);
    });

    test("loading a save with non-finite, out-of-range, negative, or corrupt LastExportBonus recovers cleanly without leaking or bricking cooldown", async () => {
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        const staleTimestamp = 1_234_567_890_000;
        const corruptValues = [
          "1e400",
          "-1e400",
          "1e100",
          "8640000000000001",
          "-1000",
          "-1e100",
          "NaN",
          "null",
          '"not-a-number"',
          "{bad-json",
        ];

        for (const corrupt of corruptValues) {
          const saveWithCorruptBonus = await buildEncodedSave((data) => {
            data.LastExportBonus = corrupt;
          });
          ExportBonus.setLastExportBonus(staleTimestamp);

          expect(await loadGame(saveWithCorruptBonus)).toBe(true);
          expect(Number.isFinite(ExportBonus.LastExportBonus)).toBe(true);
          expect(ExportBonus.LastExportBonus).not.toBe(staleTimestamp);
          expect(ExportBonus.LastExportBonus).toBe(Date.now());
        }
      } finally {
        errSpy.mockRestore();
      }
    });

    test("loading a save with a valid finite LastExportBonus preserves it accurately and normalizes -0 to 0", async () => {
      const saveWithZero = await buildEncodedSave((data) => {
        data.LastExportBonus = "0";
      });
      const saveWithNegZero = await buildEncodedSave((data) => {
        data.LastExportBonus = "-0";
      });
      const saveWithTimestamp = await buildEncodedSave((data) => {
        data.LastExportBonus = "1700000123456";
      });
      const saveWithMaxBoundary = await buildEncodedSave((data) => {
        data.LastExportBonus = "8640000000000000";
      });

      ExportBonus.setLastExportBonus(1_750_000_000_000);
      expect(await loadGame(saveWithZero)).toBe(true);
      expect(Object.is(ExportBonus.LastExportBonus, 0)).toBe(true);

      ExportBonus.setLastExportBonus(1_750_000_000_000);
      expect(await loadGame(saveWithNegZero)).toBe(true);
      expect(Object.is(ExportBonus.LastExportBonus, 0)).toBe(true);

      expect(await loadGame(saveWithTimestamp)).toBe(true);
      expect(ExportBonus.LastExportBonus).toBe(1_700_000_123_456);

      expect(await loadGame(saveWithMaxBoundary)).toBe(true);
      expect(ExportBonus.LastExportBonus).toBe(8.64e15);
    });
  });

  describe("3. SaveObject.loadGame() — loadedSaveObjectMiniDump.VersionSave leak", () => {
    test("empty saveData or early decode/parse failure clears stale loadedSaveObjectMiniDump.VersionSave", async () => {
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        // Simulate prior session having loaded a newer version save
        loadedSaveObjectMiniDump.VersionSave = "999";
        expect(isSaveDataFromNewerVersions(loadedSaveObjectMiniDump.VersionSave)).toBe(true);

        // Case 1: empty saveData early return
        expect(await loadGame("")).toBe(false);
        expect(loadedSaveObjectMiniDump.VersionSave).toBeUndefined();
        expect(isSaveDataFromNewerVersions(loadedSaveObjectMiniDump.VersionSave)).toBe(false);

        // Case 2: invalid gzip bytes failing during decodeSaveData
        loadedSaveObjectMiniDump.VersionSave = "999";
        await expect(loadGame(new Uint8Array([0x00, 0x01, 0x02, 0x03]))).rejects.toThrow();
        expect(loadedSaveObjectMiniDump.VersionSave).toBeUndefined();

        // Case 3: invalid JSON throwing during JSON.parse
        loadedSaveObjectMiniDump.VersionSave = "999";
        const corruptJsonSave = encodeRawGzipSave("{not valid json");
        await expect(loadGame(corruptJsonSave)).rejects.toThrow();
        expect(loadedSaveObjectMiniDump.VersionSave).toBeUndefined();
        expect(isSaveDataFromNewerVersions(loadedSaveObjectMiniDump.VersionSave)).toBe(false);

        // Case 4: unknown ctor throwing JSONReviverError during JSON.parse(..., Reviver)
        loadedSaveObjectMiniDump.VersionSave = "999";
        const unknownCtorSave = encodeRawGzipSave(
          JSON.stringify({ ctor: "NonExistentClass", data: { VersionSave: "50" } }),
        );
        await expect(loadGame(unknownCtorSave)).rejects.toThrow();
        expect(loadedSaveObjectMiniDump.VersionSave).toBeUndefined();

        // Case 5: empty Uint8Array, JSON array, and JSON null clear stale VersionSave
        loadedSaveObjectMiniDump.VersionSave = "999";
        await expect(loadGame(new Uint8Array(0))).rejects.toThrow();
        expect(loadedSaveObjectMiniDump.VersionSave).toBeUndefined();

        loadedSaveObjectMiniDump.VersionSave = "999";
        await expect(loadGame(encodeRawGzipSave("[]"))).rejects.toThrow();
        expect(loadedSaveObjectMiniDump.VersionSave).toBeUndefined();

        loadedSaveObjectMiniDump.VersionSave = "999";
        await expect(loadGame(encodeRawGzipSave("null"))).rejects.toThrow();
        expect(loadedSaveObjectMiniDump.VersionSave).toBeUndefined();
      } finally {
        errSpy.mockRestore();
      }
    });

    test("loading a save without VersionSave or with non-string VersionSave clears stale loadedSaveObjectMiniDump.VersionSave", async () => {
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        // Plain-object save with no VersionSave property at all
        const plainSaveWithoutVersion = await buildPlainObjectSave((data) => {
          delete data.VersionSave;
        });
        loadedSaveObjectMiniDump.VersionSave = "999";

        expect(await loadGame(plainSaveWithoutVersion)).toBe(true);
        expect(loadedSaveObjectMiniDump.VersionSave).toBeUndefined();
        expect(isSaveDataFromNewerVersions(loadedSaveObjectMiniDump.VersionSave)).toBe(false);

        // Save with non-string VersionSave (fails assertBitburnerSaveObjectType)
        const invalidVersionSave = await buildEncodedSave((data) => {
          data.VersionSave = 12345;
        });
        loadedSaveObjectMiniDump.VersionSave = "999";

        await expect(loadGame(invalidVersionSave)).rejects.toThrow(/VersionSave/);
        expect(loadedSaveObjectMiniDump.VersionSave).toBeUndefined();
        expect(isSaveDataFromNewerVersions(loadedSaveObjectMiniDump.VersionSave)).toBe(false);

        // BitburnerSaveObject with omitted VersionSave (pre-v0.20.0 format -> "")
        const legacyBitburnerSave = await buildEncodedSave((data) => {
          delete data.VersionSave;
        });
        loadedSaveObjectMiniDump.VersionSave = "999";

        expect(await loadGame(legacyBitburnerSave)).toBe(true);
        expect(loadedSaveObjectMiniDump.VersionSave).toBe("");

        // Valid save with explicit VersionSave updates loadedSaveObjectMiniDump.VersionSave
        const v301Bytes = new Uint8Array(fs.readFileSync(V301_FIXTURE));
        expect(await loadGame(v301Bytes)).toBe(true);
        expect(loadedSaveObjectMiniDump.VersionSave).toBe("51");

        // Newer-version save that fails AFTER VersionSave extraction still exposes its own VersionSave for RecoveryRoot
        const newerVersionBrokenPlayerSave = await buildEncodedSave((data) => {
          data.VersionSave = "999";
          data.PlayerSave = "{broken player json";
        });
        await expect(loadGame(newerVersionBrokenPlayerSave)).rejects.toThrow();
        expect(loadedSaveObjectMiniDump.VersionSave).toBe("999");
        expect(isSaveDataFromNewerVersions(loadedSaveObjectMiniDump.VersionSave)).toBe(true);

        // Subsequent corrupt decode failure in the same session clears the prior newer-version dump
        await expect(loadGame(new Uint8Array([0x00, 0x01, 0x02, 0x03]))).rejects.toThrow();
        expect(loadedSaveObjectMiniDump.VersionSave).toBeUndefined();
        expect(isSaveDataFromNewerVersions(loadedSaveObjectMiniDump.VersionSave)).toBe(false);
      } finally {
        errSpy.mockRestore();
      }
    });
  });

  describe("4. Infiltration SaveLoadInfiltration — corruption guards & in-session leak prevention", () => {
    test("loading a save without InfiltrationsSave resets stale in-session InfiltrationState", async () => {
      const saveWithoutInfiltration = await buildPlainObjectSave((data) => {
        delete data.InfiltrationsSave;
      });
      const saveWithEmptyInfiltration = await buildEncodedSave((data) => {
        data.InfiltrationsSave = "";
      });

      InfiltrationState.floors = 25;
      InfiltrationState.lastChangeTimestamp = 1_750_000_000_000;

      expect(await loadGame(saveWithoutInfiltration)).toBe(true);
      expect(InfiltrationState).toStrictEqual(InfiltrationStateDefault);

      InfiltrationState.floors = 18;
      InfiltrationState.lastChangeTimestamp = 1_750_000_000_000;

      expect(await loadGame(saveWithEmptyInfiltration)).toBe(true);
      expect(InfiltrationState).toStrictEqual(InfiltrationStateDefault);

      // Legacy v2.8.1.gz also has no InfiltrationsSave
      InfiltrationState.floors = 30;
      InfiltrationState.lastChangeTimestamp = 1_750_000_000_000;
      const v281Bytes = new Uint8Array(fs.readFileSync(V281_FIXTURE));
      expect(await loadGame(v281Bytes)).toBe(true);
      expect(InfiltrationState).toStrictEqual(InfiltrationStateDefault);
    });

    test("loadInfiltrations rejects non-finite, negative, out-of-range, null, and non-object payloads without crashing", () => {
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        const corruptPayloads: readonly unknown[] = [
          '{"floors":0,"lastChangeTimestamp":1e100}',
          '{"floors":5,"lastChangeTimestamp":1e100}',
          '{"floors":0,"lastChangeTimestamp":1e400}',
          '{"floors":0,"lastChangeTimestamp":-1e400}',
          '{"floors":1e400,"lastChangeTimestamp":1000}',
          '{"floors":-1e400,"lastChangeTimestamp":1000}',
          '{"floors":-5,"lastChangeTimestamp":1000}',
          '{"floors":5,"lastChangeTimestamp":-1000}',
          '{"floors":null,"lastChangeTimestamp":0}',
          '{"floors":0,"lastChangeTimestamp":null}',
          '{"floors":"5","lastChangeTimestamp":0}',
          '{"floors":0,"lastChangeTimestamp":"1000"}',
          '{"floors":0}',
          '{"lastChangeTimestamp":0}',
          '{"__proto__":{"floors":5,"lastChangeTimestamp":1000}}',
          '{"ctor":"BitburnerSaveObject","data":{"floors":5,"lastChangeTimestamp":1000}}',
          '{"ctor":"NonExistentCtor","data":{"floors":5,"lastChangeTimestamp":1000}}',
          "{}",
          "null",
          "[]",
          "123",
          '"string"',
          "{not valid json",
          123,
          {},
          [],
          null,
          undefined,
          "",
        ];

        const ns = getNS();
        for (const payload of corruptPayloads) {
          // Seed stale state first to ensure corrupt payloads always reset instead of keeping stale data
          InfiltrationState.floors = 12;
          InfiltrationState.lastChangeTimestamp = 1_700_000_000_000;

          expect(() => loadInfiltrations(payload)).not.toThrow();
          expect(InfiltrationState).toStrictEqual(InfiltrationStateDefault);

          const clamped = calculateMarketDemandMultiplier(Date.now(), true);
          const unclamped = calculateMarketDemandMultiplier(Date.now(), false);
          expect(clamped).toBe(1);
          expect(unclamped).toBe(1);

          const info = ns.infiltration.getInfiltration(LocationName.Sector12JoesGuns);
          expect(Number.isFinite(info.reward.sellCash)).toBe(true);
          expect(Number.isFinite(info.reward.tradeRep)).toBe(true);
          expect(Number.isFinite(info.reward.SoARep)).toBe(true);
        }
      } finally {
        errSpy.mockRestore();
      }
    });

    test("loadInfiltrations preserves valid finite non-negative states and normalizes -0 to 0", () => {
      loadInfiltrations('{"floors":12.5,"lastChangeTimestamp":1700000000000}');
      expect(InfiltrationState.floors).toBe(12.5);
      expect(InfiltrationState.lastChangeTimestamp).toBe(1_700_000_000_000);

      loadInfiltrations('{"floors":0,"lastChangeTimestamp":946684800000}');
      expect(InfiltrationState.floors).toBe(0);
      expect(InfiltrationState.lastChangeTimestamp).toBe(946_684_800_000);

      loadInfiltrations('{"floors":-0,"lastChangeTimestamp":-0}');
      expect(Object.is(InfiltrationState.floors, 0)).toBe(true);
      expect(Object.is(InfiltrationState.lastChangeTimestamp, 0)).toBe(true);

      // Exact ECMAScript Date max boundary (8.64e15) is valid and safe to evaluate
      loadInfiltrations('{"floors":0,"lastChangeTimestamp":8640000000000000}');
      expect(InfiltrationState.floors).toBe(0);
      expect(InfiltrationState.lastChangeTimestamp).toBe(8.64e15);
      expect(calculateMarketDemandMultiplier(Date.now(), true)).toBe(1);
      expect(calculateMarketDemandMultiplier(Date.now(), false)).toBe(1);

      // Beyond ECMAScript Date max boundary (8.64e15 + 1) is rejected and reset
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        loadInfiltrations('{"floors":0,"lastChangeTimestamp":8640000000000001}');
        expect(InfiltrationState).toStrictEqual(InfiltrationStateDefault);
      } finally {
        errSpy.mockRestore();
      }
    });

    test("loadGame with corrupted or non-string InfiltrationsSave recovers cleanly without leaking stale state", async () => {
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        const badEntries: readonly unknown[] = [
          '{"floors":0,"lastChangeTimestamp":1e100}',
          null,
          123,
          { floors: 0, lastChangeTimestamp: 1e100 },
          [],
        ];
        for (const badEntry of badEntries) {
          const corruptSave = await buildEncodedSave((data) => {
            data.InfiltrationsSave = badEntry;
          });
          InfiltrationState.floors = 19;
          InfiltrationState.lastChangeTimestamp = 1_750_000_000_000;

          expect(await loadGame(corruptSave)).toBe(true);
          expect(InfiltrationState).toStrictEqual(InfiltrationStateDefault);
          expect(() => calculateMarketDemandMultiplier(Date.now())).not.toThrow();
          expect(calculateMarketDemandMultiplier(Date.now())).toBe(1);
        }
      } finally {
        errSpy.mockRestore();
      }
    });
  });

  describe("5. Infiltration formulas/game.ts — 0 * Infinity = NaN crash guard & clock-skew defense", () => {
    test("floors === 0 with huge or clock-skewed future lastChangeTimestamp never produces 0 * Infinity = NaN", () => {
      const now = Date.now();
      const ns = getNS();

      // Case A: extreme 1e100 timestamp directly in InfiltrationState
      InfiltrationState.floors = 0;
      InfiltrationState.lastChangeTimestamp = 1e100;

      expect(() => calculateMarketDemandMultiplier(now, true)).not.toThrow();
      expect(() => calculateMarketDemandMultiplier(now, false)).not.toThrow();
      expect(calculateMarketDemandMultiplier(now, true)).toBe(1);
      expect(calculateMarketDemandMultiplier(now, false)).toBe(1);

      const infoExtreme = ns.infiltration.getInfiltration(LocationName.Sector12JoesGuns);
      expect(Number.isFinite(infoExtreme.reward.sellCash)).toBe(true);
      expect(Number.isFinite(infoExtreme.reward.tradeRep)).toBe(true);
      expect(Number.isFinite(infoExtreme.reward.SoARep)).toBe(true);

      // Case B: realistic ~11h clock-skew future timestamp (valid Date, triggers exp(+800) = Infinity!)
      InfiltrationState.floors = 0;
      InfiltrationState.lastChangeTimestamp = now + 40_000_000;

      expect(() => calculateMarketDemandMultiplier(now, true)).not.toThrow();
      expect(() => calculateMarketDemandMultiplier(now, false)).not.toThrow();
      expect(calculateMarketDemandMultiplier(now, true)).toBe(1);
      expect(calculateMarketDemandMultiplier(now, false)).toBe(1);

      decreaseMarketDemandMultiplier(now, 5);
      expect(InfiltrationState.floors).toBe(5);
      expect(InfiltrationState.lastChangeTimestamp).toBe(now);
    });

    test("positive floors with clock-skewed or 1e100 future lastChangeTimestamp never overflows to Infinity or poisons state", () => {
      const now = Date.now();

      for (const futureTs of [now + 40_000_000, 1e100]) {
        InfiltrationState.floors = 10;
        InfiltrationState.lastChangeTimestamp = futureTs;

        const clamped = calculateMarketDemandMultiplier(now, true);
        const unclamped = calculateMarketDemandMultiplier(now, false);
        expect(Number.isFinite(clamped)).toBe(true);
        expect(Number.isFinite(unclamped)).toBe(true);
        expect(clamped).toBeCloseTo(0.9, 12);
        expect(unclamped).toBeCloseTo(0.9, 12);

        decreaseMarketDemandMultiplier(now, 5);
        expect(InfiltrationState.floors).toBe(15);
        expect(InfiltrationState.lastChangeTimestamp).toBe(now);

        // Subsequent far-future query must decay cleanly to 1 (never Infinity * 0 = NaN)
        expect(calculateMarketDemandMultiplier(now + 1e10, true)).toBe(1);
      }
    });

    test("corrupted in-memory NaN/Infinity/negative/extreme values never throw or return NaN/Infinity", () => {
      const now = Date.now();
      const corruptStates: readonly { floors: number; lastChangeTimestamp: number }[] = [
        { floors: Number.NaN, lastChangeTimestamp: now },
        { floors: Number.POSITIVE_INFINITY, lastChangeTimestamp: now },
        { floors: Number.NEGATIVE_INFINITY, lastChangeTimestamp: now },
        { floors: -10, lastChangeTimestamp: now },
        { floors: 0, lastChangeTimestamp: Number.NaN },
        { floors: 10, lastChangeTimestamp: Number.NaN },
        { floors: 0, lastChangeTimestamp: Number.POSITIVE_INFINITY },
        { floors: 10, lastChangeTimestamp: Number.POSITIVE_INFINITY },
        { floors: 10, lastChangeTimestamp: Number.NEGATIVE_INFINITY },
        { floors: 1e200, lastChangeTimestamp: now },
      ];

      for (const state of corruptStates) {
        InfiltrationState.floors = state.floors;
        InfiltrationState.lastChangeTimestamp = state.lastChangeTimestamp;

        for (const ts of [now, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
          const clamped = calculateMarketDemandMultiplier(ts, true);
          const unclamped = calculateMarketDemandMultiplier(ts, false);
          expect(Number.isFinite(clamped)).toBe(true);
          expect(clamped).toBeGreaterThanOrEqual(0);
          expect(clamped).toBeLessThanOrEqual(1);
          expect(Number.isFinite(unclamped)).toBe(true);
          expect(unclamped).toBeLessThanOrEqual(1);
        }
      }

      // Bad arguments to decreaseMarketDemandMultiplier (including > MaxValidTimestamp 8.64e15) must not corrupt valid state
      InfiltrationState.floors = 8;
      InfiltrationState.lastChangeTimestamp = now;
      decreaseMarketDemandMultiplier(Number.NaN, 5);
      decreaseMarketDemandMultiplier(Number.POSITIVE_INFINITY, 5);
      decreaseMarketDemandMultiplier(-1, 5);
      decreaseMarketDemandMultiplier(1e100, 5);
      decreaseMarketDemandMultiplier(8.64e15 + 1, 5);
      decreaseMarketDemandMultiplier(now, Number.NaN);
      decreaseMarketDemandMultiplier(now, Number.POSITIVE_INFINITY);
      decreaseMarketDemandMultiplier(now, -3);
      expect(InfiltrationState.floors).toBe(8);
      expect(InfiltrationState.lastChangeTimestamp).toBe(now);

      // -0 timestamp/floors are normalized to +0
      Object.assign(InfiltrationState, InfiltrationStateDefault);
      decreaseMarketDemandMultiplier(-0, -0);
      expect(Object.is(InfiltrationState.floors, 0)).toBe(true);
      expect(Object.is(InfiltrationState.lastChangeTimestamp, 0)).toBe(true);

      // Overflowing addition clamps to Number.MAX_VALUE instead of Infinity
      InfiltrationState.floors = Number.MAX_VALUE;
      InfiltrationState.lastChangeTimestamp = now;
      decreaseMarketDemandMultiplier(now, Number.MAX_VALUE);
      expect(InfiltrationState.floors).toBe(Number.MAX_VALUE);
      expect(Number.isFinite(InfiltrationState.floors)).toBe(true);

      // Extreme floors display path in Intro.tsx (unclamped + formatPercent) never throws or produces NaN%
      const extremeUnclamped = calculateMarketDemandMultiplier(now, false);
      expect(Number.isFinite(extremeUnclamped)).toBe(true);
      expect(formatPercent(extremeUnclamped)).not.toContain("NaN");
    });

    test("decreaseMarketDemandMultiplier at max valid Date timestamp (8.64e15) roundtrips cleanly through save/load", async () => {
      const ns = getNS();
      const baseReward = ns.infiltration.getInfiltration(LocationName.Sector12JoesGuns).reward.sellCash;

      Object.assign(InfiltrationState, InfiltrationStateDefault);
      decreaseMarketDemandMultiplier(8.64e15, 5);
      expect(InfiltrationState.floors).toBe(5);
      expect(InfiltrationState.lastChangeTimestamp).toBe(8.64e15);

      // Constant reward query (Date.now() + 1e20) still decays past 8.64e15 cleanly
      expect(ns.infiltration.getInfiltration(LocationName.Sector12JoesGuns).reward.sellCash).toBeCloseTo(
        baseReward,
        10,
      );

      // Save and reload roundtrip must preserve the valid boundary state without resetting
      const saved = await getSaveData();
      Object.assign(InfiltrationState, InfiltrationStateDefault);
      expect(await loadGame(saved)).toBe(true);
      expect(InfiltrationState.floors).toBe(5);
      expect(InfiltrationState.lastChangeTimestamp).toBe(8.64e15);
    });

    test("normal exponential decay and negative unclamped market demand remain mathematically exact", () => {
      const baseTs = 1_750_000_000_000;
      InfiltrationState.floors = 40;
      InfiltrationState.lastChangeTimestamp = baseTs;

      // At dt = 0: 1 - 1e-3 * 40^2 = -0.6
      expect(calculateMarketDemandMultiplier(baseTs, true)).toBe(0);
      expect(calculateMarketDemandMultiplier(baseTs, false)).toBeCloseTo(-0.6, 12);

      // At dt = 50_000 ms: floors = 40 * exp(-2e-5 * 50_000) = 40 * exp(-1)
      const dt = 50_000;
      const expectedFloors = 40 * Math.exp(-2e-5 * dt);
      const expectedMult = 1 - 1e-3 * expectedFloors * expectedFloors;
      expect(calculateMarketDemandMultiplier(baseTs + dt, true)).toBeCloseTo(expectedMult, 12);
      expect(calculateMarketDemandMultiplier(baseTs + dt, false)).toBeCloseTo(expectedMult, 12);

      // Verify roundtrip save object structure remains intact
      assertBitburnerSaveObjectType({
        PlayerSave: "",
        AllServersSave: "",
        CompaniesSave: "",
        FactionsSave: "",
        AliasesSave: "",
        GlobalAliasesSave: "",
        StockMarketSave: "",
        StaneksGiftSave: "",
        GoSave: "",
        DarknetSave: "",
        InfiltrationsSave: "",
      });
    });
  });
});
