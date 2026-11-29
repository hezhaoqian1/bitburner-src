import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import zlib from "node:zlib";
import { AugmentationName, CityName, CompanyName, FactionDiscovery, FactionName, StockSymbol } from "@enums";
import { Player } from "@player";
import { Companies, loadCompanies } from "../../src/Company/Companies";
import { officeInitialCost, officeInitialSize } from "../../src/Corporation/data/Constants";
import { resetIndustryResearchTrees } from "../../src/Corporation/data/IndustryData";
import * as CorporationHelpers from "../../src/Corporation/helpers";
import { staneksGift } from "../../src/CotMG/Helper";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { Factions, loadFactions } from "../../src/Faction/Factions";
import { resetGangs } from "../../src/Gang/AllGangs";
import { recentScripts } from "../../src/Netscript/RecentScripts";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { NetscriptPorts } from "../../src/NetscriptPort";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import type { ScriptFilePath } from "../../src/Paths/ScriptFilePath";
import { PlayerObject } from "../../src/PersonObjects/Player/PlayerObject";
import { getParsedSaveData, getSaveData, getSaveDataFromFile, importGame, loadGame } from "../../src/SaveObject";
import { Script } from "../../src/Script/Script";
import { GetAllServers, GetServerOrThrow } from "../../src/Server/AllServers";
import { Server } from "../../src/Server/Server";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Settings } from "../../src/Settings/Settings";
import {
  StockMarket,
  SymbolToStockMap,
  deleteStockMarket,
  getDefaultEmptyStockMarket,
  isStockMarketInitialized,
} from "../../src/StockMarket/StockMarket";
import { Terminal } from "../../src/Terminal";
import { TTheme } from "../../src/Themes/ui/Theme";
import * as db from "../../src/db";
import type { PositiveInteger, SaveData } from "../../src/types";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { ImportSaveComparison } from "../../src/ui/React/ImportSaveComparison";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import { Page, Router, setRouter, type IRouter } from "../../src/ui/Router";
import { FormatsNeedToChange } from "../../src/ui/formatNumber";
import * as FileUtils from "../../src/utils/FileUtils";
import { Replacer, Reviver } from "../../src/utils/GenericReviver";
import { compareVersionStrings, evaluateVersionCompatibility } from "../../src/utils/SaveDataMigrationUtils";
import {
  InvalidSaveData,
  UnsupportedSaveData,
  decodeSaveData,
  encodeJsonSaveString,
} from "../../src/utils/SaveDataUtils";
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

function makeFileList(bytes: Uint8Array): FileList {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const fakeFile = {
    name: "steam-cloud-save.json",
    size: copy.byteLength,
    type: "text/plain",
    arrayBuffer: () => Promise.resolve(copy.buffer),
  };
  return {
    0: fakeFile,
    length: 1,
    item: (index: number) => (index === 0 ? fakeFile : null),
  } as unknown as FileList;
}

function reviveServer(dataOverrides: Record<string, unknown>): Server {
  const payload = JSON.stringify({
    ctor: "Server",
    data: {
      hostname: "test-server",
      ip: "10.0.0.42",
      maxRam: 32,
      hasAdminRights: true,
      purchasedByPlayer: false,
      ...dataOverrides,
    },
  });
  const revived: unknown = JSON.parse(payload, Reviver);
  if (!(revived instanceof Server)) {
    throw new Error("Expected revived value to be a Server");
  }
  return revived;
}

function asRecord(target: object): Record<string, unknown> {
  return target as unknown as Record<string, unknown>;
}

describe("Wave S1 — Save Migration, Import, Reviver & StockMarket Recovery Regressions (A1, A2, A3, A4, B1)", () => {
  let savedSettings: typeof Settings | null = null;
  let savedTerminalHistory: typeof Terminal.outputHistory = [];
  let originalRouter: IRouter;

  beforeAll(() => {
    savedSettings = structuredClone(Settings);
    savedTerminalHistory = Terminal.outputHistory.slice();
    originalRouter = Router;
    if (typeof window !== "undefined" && typeof window.matchMedia !== "function") {
      Object.defineProperty(window, "matchMedia", {
        writable: true,
        value: () => ({
          matches: false,
          media: "",
          onchange: null,
          addListener: () => {},
          removeListener: () => {},
          addEventListener: () => {},
          removeEventListener: () => {},
          dispatchEvent: () => false,
        }),
      });
    }
    initGameEnvironment();
    FormatsNeedToChange.emit();
  });

  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: [...DO_NOT_FAKE_EXCEPT_DATE_AND_TIMEOUT] });
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    setRouter(originalRouter);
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
  });

  afterEach(() => {
    setRouter(originalRouter);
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

  describe("A1 — Steam Cloud decodeSaveData/getSaveDataFromFile, importGame overrideSettings, & ImportSaveComparison leak", () => {
    test("A1a: decodeSaveData decodes Steam Cloud base64-gzip strings (with/without BOM & whitespace) and wraps corrupt inputs in InvalidSaveData", async () => {
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        const binarySave = await getSaveData(true);
        const expectedJson = await decodeSaveData(binarySave);
        const gzBytes = binarySave instanceof Uint8Array ? binarySave : new Uint8Array(zlib.gzipSync(expectedJson));
        const steamCloudBase64 = Buffer.from(gzBytes).toString("base64");
        expect(steamCloudBase64.startsWith("H4sI")).toBe(true);

        // Plain Steam Cloud base64-gzip string
        await expect(decodeSaveData(steamCloudBase64)).resolves.toBe(expectedJson);

        // UTF-8 BOM + surrounding whitespace around Steam Cloud base64-gzip string
        await expect(decodeSaveData(`\uFEFF  \n${steamCloudBase64}\r\n  `)).resolves.toBe(expectedJson);

        // End-to-end getParsedSaveData & loadGame on Steam Cloud string
        const parsed = await getParsedSaveData(`\uFEFF${steamCloudBase64}`);
        expect(typeof parsed.data.PlayerSave).toBe("string");
        expect(await loadGame(steamCloudBase64)).toBe(true);

        // Corrupt Steam Cloud base64 & truncated/corrupt Steam Cloud gzip wrap cleanly into InvalidSaveData
        await expect(decodeSaveData("H4sI!!!not-valid-base64!!!")).rejects.toBeInstanceOf(InvalidSaveData);
        await expect(decodeSaveData("H4sIAAAAAAAA")).rejects.toBeInstanceOf(InvalidSaveData);

        // Missing CompressionStream throws UnsupportedSaveData (matching binary path)
        const origDescriptor = Object.getOwnPropertyDescriptor(globalThis, "CompressionStream");
        Reflect.deleteProperty(globalThis, "CompressionStream");
        try {
          await expect(decodeSaveData(steamCloudBase64)).rejects.toBeInstanceOf(UnsupportedSaveData);
        } finally {
          if (origDescriptor) {
            Object.defineProperty(globalThis, "CompressionStream", origDescriptor);
          }
        }
      } finally {
        errSpy.mockRestore();
      }
    });

    test("A1b: getSaveDataFromFile strips UTF-8 BOM & leading whitespace for Steam Cloud files and wraps invalid base64 into InvalidSaveData", async () => {
      const binarySave = await getSaveData(true);
      const expectedJson = await decodeSaveData(binarySave);
      const gzBytes = binarySave instanceof Uint8Array ? binarySave : new Uint8Array(zlib.gzipSync(expectedJson));
      const steamCloudBase64 = Buffer.from(gzBytes).toString("base64");

      // UTF-8 BOM (0xEF 0xBB 0xBF) + leading spaces + Steam Cloud base64-gzip
      const bomAndWhitespaceBytes = Buffer.concat([
        Buffer.from([0xef, 0xbb, 0xbf]),
        Buffer.from(`  \r\n${steamCloudBase64}\n`, "utf8"),
      ]);
      const extracted = await getSaveDataFromFile(makeFileList(new Uint8Array(bomAndWhitespaceBytes)));
      expect(extracted).toBeInstanceOf(Uint8Array);
      await expect(decodeSaveData(extracted)).resolves.toBe(expectedJson);

      // Corrupt Steam Cloud base64 file (with and without BOM) wraps cleanly into InvalidSaveData
      const corruptPlain = new Uint8Array(Buffer.from("H4sI!!!corrupt-base64!!!", "utf8"));
      await expect(getSaveDataFromFile(makeFileList(corruptPlain))).rejects.toBeInstanceOf(InvalidSaveData);

      const corruptBom = new Uint8Array(
        Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from("  H4sI!!!corrupt-base64!!!", "utf8")]),
      );
      await expect(getSaveDataFromFile(makeFileList(corruptBom))).rejects.toBeInstanceOf(InvalidSaveData);
    });

    test("A1c: importGame applies overrideSettings even when legacy save omits or empties SettingsSave", async () => {
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        const baseSave = await getSaveData(true);
        const decodedBase = JSON.parse(await decodeSaveData(baseSave)) as {
          ctor: string;
          data: Record<string, unknown>;
        };

        const variants: readonly [string, Record<string, unknown>][] = [
          [
            "missing SettingsSave",
            (() => {
              const copy = structuredClone(decodedBase.data);
              delete copy.SettingsSave;
              return copy;
            })(),
          ],
          ["empty string SettingsSave", { ...structuredClone(decodedBase.data), SettingsSave: "" }],
          ["whitespace SettingsSave", { ...structuredClone(decodedBase.data), SettingsSave: "   \t\n" }],
          ["corrupt non-JSON SettingsSave", { ...structuredClone(decodedBase.data), SettingsSave: "{not-json" }],
        ];

        for (const [__label, variantData] of variants) {
          let persistedSave: SaveData | null = null;
          const saveSpy = jest.spyOn(db, "save").mockImplementation((data: SaveData) => {
            persistedSave = data;
            return Promise.resolve();
          });

          const legacySave = await encodeJsonSaveString(
            JSON.stringify({ ctor: "BitburnerSaveObject", data: variantData }),
          );
          await importGame(legacySave, { SyncSteamAchievements: false });
          expect(saveSpy).toHaveBeenCalledTimes(1);
          expect(persistedSave).not.toBeNull();
          if (persistedSave === null) {
            throw new Error("Expected db.save to receive persisted SaveData");
          }

          const reloadedParsed = await getParsedSaveData(persistedSave);
          expect(typeof reloadedParsed.data.SettingsSave).toBe("string");
          const parsedSettings = JSON.parse(reloadedParsed.data.SettingsSave as string) as Record<string, unknown>;
          expect(parsedSettings.SyncSteamAchievements).toBe(false);

          // End-to-end loadGame confirms Settings.SyncSteamAchievements === false
          Settings.SyncSteamAchievements = true;
          expect(await loadGame(persistedSave)).toBe(true);
          expect(Settings.SyncSteamAchievements).toBe(false);
          saveSpy.mockRestore();
        }

        // Valid existing SettingsSave preserves customized settings while overriding SyncSteamAchievements
        let preservedPersisted: SaveData | null = null;
        const preserveSpy = jest.spyOn(db, "save").mockImplementation((data: SaveData) => {
          preservedPersisted = data;
          return Promise.resolve();
        });
        const customSettingsData = {
          ...structuredClone(decodedBase.data),
          SettingsSave: JSON.stringify({ AutosaveInterval: 123, SyncSteamAchievements: true }),
        };
        const customSave = await encodeJsonSaveString(
          JSON.stringify({ ctor: "BitburnerSaveObject", data: customSettingsData }),
        );
        await importGame(customSave, { SyncSteamAchievements: false });
        expect(preservedPersisted).not.toBeNull();
        if (preservedPersisted === null) {
          throw new Error("Expected db.save to receive preserved SaveData");
        }
        const preservedParsed = await getParsedSaveData(preservedPersisted);
        const preservedSettings = JSON.parse(preservedParsed.data.SettingsSave as string) as Record<string, unknown>;
        expect(preservedSettings.AutosaveInterval).toBe(123);
        expect(preservedSettings.SyncSteamAchievements).toBe(false);
        preserveSpy.mockRestore();
      } finally {
        errSpy.mockRestore();
      }
    });

    test("A1d: ImportSaveComparison restores Settings.AutosaveInterval and Router.allowRouting(true) on unmount and survives double-mount without clobbering to 0", async () => {
      const allowRoutingSpy = jest.fn((__value: boolean): void => {});
      const toPageSpy = jest.fn();
      const mockRouter: IRouter = {
        page: () => Page.ImportSave,
        allowRouting: allowRoutingSpy,
        hidingMessages: () => true,
        toPage: toPageSpy as unknown as IRouter["toPage"],
        back: jest.fn(),
      };
      setRouter(mockRouter);

      const validSave = await getSaveData(true);

      // Case 1: Normal mount -> direct unmount without clicking "Take me back!"
      Settings.AutosaveInterval = 95;
      const host1 = document.createElement("div");
      document.body.appendChild(host1);
      try {
        act(() => {
          ReactDOM.render(
            React.createElement(
              TTheme,
              null,
              React.createElement(ImportSaveComparison, { saveData: validSave, automatic: false }),
            ),
            host1,
          );
        });
        expect(Settings.AutosaveInterval).toBe(0);
        expect(allowRoutingSpy).toHaveBeenLastCalledWith(false);
      } finally {
        act(() => {
          ReactDOM.unmountComponentAtNode(host1);
        });
        host1.remove();
      }
      expect(Settings.AutosaveInterval).toBe(95);
      expect(allowRoutingSpy).toHaveBeenLastCalledWith(true);

      // Case 2: Concurrent / double-mount must NOT clobber saved interval with 0
      allowRoutingSpy.mockClear();
      Settings.AutosaveInterval = 120;
      const hostA = document.createElement("div");
      const hostB = document.createElement("div");
      document.body.appendChild(hostA);
      document.body.appendChild(hostB);
      try {
        act(() => {
          ReactDOM.render(
            React.createElement(
              TTheme,
              null,
              React.createElement(ImportSaveComparison, { saveData: validSave, automatic: false }),
            ),
            hostA,
          );
        });
        expect(Settings.AutosaveInterval).toBe(0);
        act(() => {
          ReactDOM.render(
            React.createElement(
              TTheme,
              null,
              React.createElement(ImportSaveComparison, { saveData: validSave, automatic: false }),
            ),
            hostB,
          );
        });
        expect(Settings.AutosaveInterval).toBe(0);

        // Unmount first instance while second is still mounted -> still paused
        act(() => {
          ReactDOM.unmountComponentAtNode(hostA);
        });
        expect(Settings.AutosaveInterval).toBe(0);
      } finally {
        act(() => {
          ReactDOM.unmountComponentAtNode(hostB);
        });
        hostA.remove();
        hostB.remove();
      }
      expect(Settings.AutosaveInterval).toBe(120);
      expect(allowRoutingSpy).toHaveBeenLastCalledWith(true);

      // Case 3: Sequential mount -> unmount -> remount (StrictMode lifecycle) restores exact interval both times
      allowRoutingSpy.mockClear();
      Settings.AutosaveInterval = 45;
      const host3 = document.createElement("div");
      document.body.appendChild(host3);
      try {
        for (let cycle = 0; cycle < 2; cycle++) {
          act(() => {
            ReactDOM.render(
              React.createElement(
                TTheme,
                null,
                React.createElement(ImportSaveComparison, { saveData: validSave, automatic: false }),
              ),
              host3,
            );
          });
          expect(Settings.AutosaveInterval).toBe(0);
          act(() => {
            ReactDOM.unmountComponentAtNode(host3);
          });
          expect(Settings.AutosaveInterval).toBe(45);
          expect(allowRoutingSpy).toHaveBeenLastCalledWith(true);
        }
      } finally {
        host3.remove();
      }

      // Case 4: Clicking "Take me back!" restores exact AutosaveInterval, re-enables routing, and routes to Terminal cleanly
      allowRoutingSpy.mockClear();
      toPageSpy.mockClear();
      Settings.AutosaveInterval = 77;
      const host4 = document.createElement("div");
      document.body.appendChild(host4);
      try {
        act(() => {
          ReactDOM.render(
            React.createElement(
              TTheme,
              null,
              React.createElement(ImportSaveComparison, { saveData: validSave, automatic: false }),
            ),
            host4,
          );
        });
        expect(Settings.AutosaveInterval).toBe(0);
        // Flush async gzip stream promises inside getImportDataFromSaveData until buttons mount
        for (let attempt = 0; attempt < 50; attempt++) {
          if (Array.from(host4.querySelectorAll("button")).some((btn) => btn.textContent?.includes("Take me back!"))) {
            break;
          }
          await act(async () => {
            await new Promise<void>((resolve) => setImmediate(resolve));
          });
        }
        const goBackBtn = Array.from(host4.querySelectorAll("button")).find((btn) =>
          btn.textContent?.includes("Take me back!"),
        );
        expect(goBackBtn).toBeDefined();
        act(() => {
          goBackBtn?.click();
        });
        expect(Settings.AutosaveInterval).toBe(77);
        expect(allowRoutingSpy).toHaveBeenLastCalledWith(true);
        expect(toPageSpy).toHaveBeenCalledWith(Page.Terminal);
      } finally {
        act(() => {
          ReactDOM.unmountComponentAtNode(host4);
        });
        host4.remove();
      }
      expect(Settings.AutosaveInterval).toBe(77);
    });
  });

  describe("A2 — loadCompanies & loadFactions never crash loadGame mid-commit on empty or corrupt save strings", () => {
    test("A2a: loadCompanies resets stale state first and survives empty, whitespace, corrupt JSON, null, and array payloads", () => {
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        for (const badPayload of ["", "   \t\n", "{corrupt-json", "null", "[]", "123"]) {
          Companies[CompanyName.ECorp].playerReputation = 50_000;
          Companies[CompanyName.ECorp].setFavor(75);

          expect(() => loadCompanies(badPayload)).not.toThrow();
          expect(Companies[CompanyName.ECorp].playerReputation).toBe(0);
          expect(Companies[CompanyName.ECorp].favor).toBe(0);
        }
        expect(errSpy).toHaveBeenCalled();
      } finally {
        errSpy.mockRestore();
      }
    });

    test("A2b: loadFactions resets stale state first, survives empty/corrupt/non-object payloads, and still syncs player.factions & invitations", () => {
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        for (const badPayload of ["", "   \t\n", "{corrupt-json", "null", "[]", "42"]) {
          const staleFac = Factions[FactionName.Daedalus];
          staleFac.playerReputation = 999_999;
          staleFac.setFavor(150);
          staleFac.isMember = true;
          staleFac.alreadyInvited = true;
          staleFac.discovery = FactionDiscovery.known;

          const player = new PlayerObject();
          player.factions = [FactionName.CyberSec];
          player.factionInvitations = [FactionName.TianDiHui];

          expect(() => loadFactions(badPayload, player)).not.toThrow();

          // Stale faction completely wiped
          expect(staleFac.playerReputation).toBe(0);
          expect(staleFac.favor).toBe(0);
          expect(staleFac.isMember).toBe(false);
          expect(staleFac.alreadyInvited).toBe(false);
          expect(staleFac.discovery).toBe(FactionDiscovery.unknown);

          // Joined & invited factions from player still synchronized
          expect(Factions[FactionName.CyberSec].isMember).toBe(true);
          expect(Factions[FactionName.CyberSec].discovery).toBe(FactionDiscovery.known);
          expect(Factions[FactionName.TianDiHui].alreadyInvited).toBe(true);
          expect(Factions[FactionName.TianDiHui].discovery).toBe(FactionDiscovery.known);
        }
        expect(errSpy).toHaveBeenCalled();
      } finally {
        errSpy.mockRestore();
      }
    });

    test("A2c: loadGame with empty or corrupt CompaniesSave & FactionsSave completes cleanly, resets stale state, and still runs migrations", async () => {
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
      try {
        // Prepare a save containing a legacy pre-v0.58 script and corrupt/empty CompaniesSave & FactionsSave
        const home = GetServerOrThrow(SpecialServers.Home);
        home.scripts.set(
          "stock-migrated.js" as ScriptFilePath,
          new Script(
            "stock-migrated.js" as ScriptFilePath,
            'export async function main(ns) { ns.tprint(getStockPrice("ECP")); }',
            SpecialServers.Home,
          ),
        );
        const baseSave = await getSaveData(true);
        const decoded = JSON.parse(await decodeSaveData(baseSave)) as {
          ctor: string;
          data: Record<string, unknown>;
        };
        decoded.data.CompaniesSave = "";
        decoded.data.FactionsSave = "{broken-factions-json";
        decoded.data.VersionSave = JSON.stringify("0.57.0");
        const corruptedSave = await encodeJsonSaveString(JSON.stringify(decoded));

        // Seed stale session state that MUST be wiped during loadGame
        Companies[CompanyName.MegaCorp].playerReputation = 123_456;
        Companies[CompanyName.MegaCorp].setFavor(50);
        Factions[FactionName.BitRunners].playerReputation = 654_321;
        Factions[FactionName.BitRunners].setFavor(80);
        Factions[FactionName.BitRunners].isMember = true;
        Factions[FactionName.BitRunners].discovery = FactionDiscovery.known;

        await expect(loadGame(corruptedSave)).resolves.toBe(true);

        // Stale Companies & Factions wiped
        expect(Companies[CompanyName.MegaCorp].playerReputation).toBe(0);
        expect(Companies[CompanyName.MegaCorp].favor).toBe(0);
        expect(Factions[FactionName.BitRunners].playerReputation).toBe(0);
        expect(Factions[FactionName.BitRunners].favor).toBe(0);
        expect(Factions[FactionName.BitRunners].isMember).toBe(false);
        expect(Factions[FactionName.BitRunners].discovery).toBe(FactionDiscovery.unknown);

        // Post-commit migrations still ran (was skipped before when loadCompanies/loadFactions threw mid-commit!)
        const reloadedHome = GetServerOrThrow(SpecialServers.Home);
        const migrated = reloadedHome.scripts.get("stock-migrated.js" as ScriptFilePath);
        expect(migrated?.code).toContain("stock.getPrice");
      } finally {
        errSpy.mockRestore();
        warnSpy.mockRestore();
      }
    });
  });

  describe("A3 — Pre-v1.0 numeric version comparisons & ver < 44 DreamSense/Office overflow refund + floor", () => {
    test("A3a: evaluateVersionCompatibility('0.9.0') and ('0.9') execute all 5 pre-v1.0 migrations instead of skipping lexicographically", async () => {
      // Unit checks on compareVersionStrings
      expect(compareVersionStrings("0.9.0", "0.41.2")).toBeLessThan(0);
      expect(compareVersionStrings("0.9.0", "0.58.0")).toBeLessThan(0);
      expect(compareVersionStrings("0.9", "0.41.2")).toBeLessThan(0);
      expect(compareVersionStrings("", "0.41.2")).toBeLessThan(0);
      expect(compareVersionStrings("0.41.2", "0.41.2")).toBe(0);
      expect(compareVersionStrings("0.41.10", "0.41.2")).toBeGreaterThan(0);
      expect(compareVersionStrings("0.43", "0.43.0")).toBe(0);
      expect(compareVersionStrings("0.100.0", "0.58.0")).toBeGreaterThan(0);
      expect(compareVersionStrings("1.0.0", "0.58.0")).toBeGreaterThan(0);

      const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        for (const oldVer of ["0.9.0", "0.9", ""] as const) {
          setupBasicTestingEnvironment();
          Reflect.set(Player, "companyName", CompanyName.ECorp);
          Reflect.set(Player, "companyPosition", { data: { positionName: "Software Engineer" } });
          Reflect.set(Player, "jobs", {});
          const queuedAug = { name: "Graphene BranchiBlades Upgrade", level: 1 };
          const ownedAug = { name: "Graphene BranchiBlades Upgrade", level: 1 };
          Reflect.set(Player, "queuedAugmentations", [queuedAug]);
          Reflect.set(Player, "augmentations", [ownedAug]);
          Reflect.set(Player, "bladeburner", 0);
          Reflect.set(Player, "gang", 0);
          const home = GetServerOrThrow(SpecialServers.Home);
          Reflect.set(home, "messages", [{ filename: "legacy-09.msg" }]);
          home.scripts.set(
            "pre58.js" as ScriptFilePath,
            new Script("pre58.js" as ScriptFilePath, 'getStockPrice("ECP");', SpecialServers.Home),
          );

          await evaluateVersionCompatibility(oldVer);

          // 1. <= 0.41.2 + 2. < 0.43.0
          expect((Player.jobs as Record<string, unknown>)[CompanyName.ECorp]).toBe("Software Engineer");
          expect(Object.hasOwn(Player, "companyPosition")).toBe(false);
          // 3. < 0.56.0
          expect(queuedAug.name).toBe(AugmentationName.GrapheneBrachiBlades);
          expect(ownedAug.name).toBe(AugmentationName.GrapheneBrachiBlades);
          // 4. < 0.56.1
          expect(Player.bladeburner).toBeNull();
          expect(Player.gang).toBeNull();
          expect(home.messages).toContain("legacy-09.msg");
          // 5. < 0.58.0
          expect(home.scripts.get("pre58.js" as ScriptFilePath)?.code).toContain("stock.getPrice");
        }
      } finally {
        warnSpy.mockRestore();
        errSpy.mockRestore();
      }
    });

    test("A3b: multi-digit version segments ('0.41.10', '0.100.0', '0.43') compare numerically rather than lexicographically", async () => {
      const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        // "0.41.10" > "0.41.2" -> must NOT run <= "0.41.2" object-position coercion,
        // but "0.41.10" < "0.43.0" -> still deletes companyPosition
        Reflect.set(Player, "companyName", CompanyName.ECorp);
        Reflect.set(Player, "companyPosition", { data: { positionName: "ShouldNotCoerce" } });
        Reflect.set(Player, "jobs", {});
        await evaluateVersionCompatibility("0.41.10");
        expect((Player.jobs as Record<string, unknown>)[CompanyName.ECorp]).toBeUndefined();
        expect(Object.hasOwn(Player, "companyPosition")).toBe(false);

        // "0.100.0" > "0.58.0" -> must NOT run < "0.58.0" stock script conversion
        setupBasicTestingEnvironment();
        const home = GetServerOrThrow(SpecialServers.Home);
        home.scripts.set(
          "keep-stock.js" as ScriptFilePath,
          new Script("keep-stock.js" as ScriptFilePath, 'getStockPrice("ECP");', SpecialServers.Home),
        );
        await evaluateVersionCompatibility("0.100.0");
        expect(home.scripts.get("keep-stock.js" as ScriptFilePath)?.code).toBe('getStockPrice("ECP");');

        // "0.43" === "0.43.0" -> must NOT run < "0.43.0" (leaves companyPosition alone),
        // but MUST run < "0.56.0" (renames typo aug)
        setupBasicTestingEnvironment();
        Reflect.set(Player, "companyPosition", "KeepMe");
        const aug43 = { name: "Graphene BranchiBlades Upgrade", level: 1 };
        Reflect.set(Player, "queuedAugmentations", [aug43]);
        await evaluateVersionCompatibility("0.43");
        expect(Reflect.get(Player, "companyPosition")).toBe("KeepMe");
        expect(aug43.name).toBe(AugmentationName.GrapheneBrachiBlades);
      } finally {
        warnSpy.mockRestore();
        errSpy.mockRestore();
      }
    });

    test("A3c: ver < 44 caps +Infinity DreamSense & Office refund overflow to Number.MAX_VALUE and floors office.size - officeInitialSize", async () => {
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        Player.sourceFiles.set(3, 3);
        Player.money = 1e18;
        const ns = getNS();
        expect(ns.corporation.createCorporation("OverflowCorp", true)).toBe(true);
        const corp = Player.corporation;
        if (!corp) throw new Error("Expected Corporation");

        // Part 1: DreamSense finite level overflowing calculateUpgradeCost to +Infinity -> Number.MAX_VALUE (NOT $0!)
        corp.funds = 100e9;
        corp.totalAssets = 100e9;
        asRecord(corp.upgrades).DreamSense = { level: 10_000, value: 1 };
        await evaluateVersionCompatibility(43);
        expect("DreamSense" in corp.upgrades).toBe(false);
        expect(corp.funds).toBe(Number.MAX_VALUE);
        expect(Number.isFinite(corp.totalAssets)).toBe(true);

        // Part 2: Spring Water finite office.size overflowing calculateOfficeSizeUpgradeCost to +Infinity -> Number.MAX_VALUE (NOT $0!)
        corp.funds = 1e18;
        ns.corporation.expandIndustry("Agriculture", "SpringOverflowOffice");
        const overflowDiv = corp.divisions.get("SpringOverflowOffice");
        if (!overflowDiv) throw new Error("Expected SpringOverflowOffice");
        Reflect.set(overflowDiv, "industry", "Spring Water");
        const s12OverflowOff = overflowDiv.offices[CityName.Sector12];
        if (!s12OverflowOff) throw new Error("Expected Sector-12 office");
        s12OverflowOff.size = 100_000;
        corp.funds = 50e9;
        corp.totalAssets = 50e9;
        await evaluateVersionCompatibility(43);
        expect(corp.divisions.has("SpringOverflowOffice")).toBe(false);
        expect(corp.funds).toBe(Number.MAX_VALUE);
        expect(Number.isFinite(corp.totalAssets)).toBe(true);

        // Part 3: Fractional office.size floors (office.size - officeInitialSize) before calling calculateOfficeSizeUpgradeCost
        corp.funds = 1e18;
        ns.corporation.expandIndustry("Agriculture", "SpringFracOffice");
        ns.corporation.expandCity("SpringFracOffice", CityName.Aevum);
        const fracDiv = corp.divisions.get("SpringFracOffice");
        if (!fracDiv) throw new Error("Expected SpringFracOffice");
        Reflect.set(fracDiv, "industry", "Spring Water");
        const s12FracOff = fracDiv.offices[CityName.Sector12];
        const aevumFracOff = fracDiv.offices[CityName.Aevum];
        if (!s12FracOff || !aevumFracOff) throw new Error("Expected offices");
        s12FracOff.size = 3.9; // floor(3.9 - 3) = 0 -> must NOT call calculateOfficeSizeUpgradeCost
        aevumFracOff.size = 4.9; // floor(4.9 - 3) = 1 -> must pass exact integer 1, NOT 1.9!

        const officeCostSpy = jest.spyOn(CorporationHelpers, "calculateOfficeSizeUpgradeCost");
        const fundsBeforeFrac = 200e9;
        corp.funds = fundsBeforeFrac;
        corp.totalAssets = fundsBeforeFrac;

        await evaluateVersionCompatibility(43);

        expect(officeCostSpy).toHaveBeenCalledTimes(1);
        expect(officeCostSpy).toHaveBeenCalledWith(officeInitialSize, 1);
        const expectedFracRefund =
          10e9 +
          officeInitialCost +
          CorporationHelpers.calculateOfficeSizeUpgradeCost(officeInitialSize, 1 as PositiveInteger);
        expect(corp.funds).toBe(fundsBeforeFrac + expectedFracRefund);
        expect(errSpy).not.toHaveBeenCalled();
      } finally {
        errSpy.mockRestore();
      }
    });
  });

  describe("A4 — Server.jsonReviver clamps negative & out-of-range Server-specific numeric fields", () => {
    test("A4a: clamps negative/corrupt Server numeric fields to safe bounds", () => {
      const corrupt = reviveServer({
        moneyMax: -50_000,
        moneyAvailable: -10_000,
        minDifficulty: -5,
        baseDifficulty: -10,
        hackDifficulty: -3,
        serverGrowth: -25,
        requiredHackingSkill: -99,
        numOpenPortsRequired: -2,
        openPortCount: -1,
      });

      expect(corrupt.moneyMax).toBe(0);
      expect(corrupt.moneyAvailable).toBe(0);
      expect(corrupt.minDifficulty).toBe(1);
      expect(corrupt.baseDifficulty).toBe(1);
      expect(corrupt.hackDifficulty).toBe(1);
      expect(corrupt.serverGrowth).toBe(0);
      expect(corrupt.requiredHackingSkill).toBe(1);
      expect(corrupt.numOpenPortsRequired).toBe(0);
      expect(corrupt.openPortCount).toBe(0);

      // Zero difficulties / requiredHackingSkill & high out-of-range port counts & hackDifficulty < 1 with minDifficulty > 1
      const bounds = reviveServer({
        minDifficulty: 14,
        baseDifficulty: 0,
        hackDifficulty: 0,
        requiredHackingSkill: 0,
        numOpenPortsRequired: 99,
        openPortCount: 12,
      });
      expect(bounds.minDifficulty).toBe(14);
      expect(bounds.baseDifficulty).toBe(1);
      expect(bounds.hackDifficulty).toBe(14);
      expect(bounds.requiredHackingSkill).toBe(1);
      expect(bounds.numOpenPortsRequired).toBe(5);
      expect(bounds.openPortCount).toBe(5);
    });

    test("A4b: preserves legitimate Server boundary values without mutation", () => {
      const valid = reviveServer({
        moneyMax: 0,
        moneyAvailable: 0,
        minDifficulty: 1,
        baseDifficulty: 99,
        hackDifficulty: 99,
        serverGrowth: 0,
        requiredHackingSkill: 1,
        numOpenPortsRequired: 0,
        openPortCount: 5,
      });

      expect(valid.moneyMax).toBe(0);
      expect(valid.moneyAvailable).toBe(0);
      expect(valid.minDifficulty).toBe(1);
      expect(valid.baseDifficulty).toBe(99);
      expect(valid.hackDifficulty).toBe(99);
      expect(valid.serverGrowth).toBe(0);
      expect(valid.requiredHackingSkill).toBe(1);
      expect(valid.numOpenPortsRequired).toBe(0);
      expect(valid.openPortCount).toBe(5);
    });
  });

  describe("B1 — SaveObject.loadGame() recovers empty StockMarket when player owns WSE or TIX", () => {
    test("B1a: loadGame initializes StockMarket when StockMarketSave is schema-valid empty and Player has WSE or TIX", async () => {
      const emptyStockMarketSave = JSON.stringify(getDefaultEmptyStockMarket(), Replacer);

      for (const [hasWse, hasTix] of [
        [true, false],
        [false, true],
        [true, true],
      ] as const) {
        setupBasicTestingEnvironment();
        deleteStockMarket();
        Player.hasWseAccount = hasWse;
        Player.hasTixApiAccess = hasTix;

        const baseSave = await getSaveData(true);
        const decoded = JSON.parse(await decodeSaveData(baseSave)) as {
          ctor: string;
          data: Record<string, unknown>;
        };
        decoded.data.StockMarketSave = emptyStockMarketSave;
        const saveWithEmptyMarket = await encodeJsonSaveString(JSON.stringify(decoded));

        expect(await loadGame(saveWithEmptyMarket)).toBe(true);
        expect(isStockMarketInitialized()).toBe(true);
        expect(Object.keys(SymbolToStockMap).length).toBe(Object.keys(StockSymbol).length);
        expect(StockMarket.ECorp).toBeDefined();
      }

      // Also recovers when StockMarketSave has non-zero lastUpdate but zero stocks
      setupBasicTestingEnvironment();
      deleteStockMarket();
      Player.hasWseAccount = true;
      Player.hasTixApiAccess = false;
      const baseSave = await getSaveData(true);
      const decoded = JSON.parse(await decodeSaveData(baseSave)) as {
        ctor: string;
        data: Record<string, unknown>;
      };
      decoded.data.StockMarketSave = JSON.stringify({
        ...getDefaultEmptyStockMarket(),
        lastUpdate: 1_700_000_000_000,
      });
      const saveWithZeroStocks = await encodeJsonSaveString(JSON.stringify(decoded));
      expect(await loadGame(saveWithZeroStocks)).toBe(true);
      expect(isStockMarketInitialized()).toBe(true);
      expect(Object.keys(SymbolToStockMap).length).toBe(Object.keys(StockSymbol).length);
    });

    test("B1b: loadGame keeps StockMarket uninitialized when Player owns neither WSE nor TIX", async () => {
      deleteStockMarket();
      Player.hasWseAccount = false;
      Player.hasTixApiAccess = false;

      const baseSave = await getSaveData(true);
      const decoded = JSON.parse(await decodeSaveData(baseSave)) as {
        ctor: string;
        data: Record<string, unknown>;
      };
      decoded.data.StockMarketSave = JSON.stringify(getDefaultEmptyStockMarket(), Replacer);
      const saveWithEmptyMarket = await encodeJsonSaveString(JSON.stringify(decoded));

      expect(await loadGame(saveWithEmptyMarket)).toBe(true);
      expect(isStockMarketInitialized()).toBe(false);
      expect(Object.keys(SymbolToStockMap)).toHaveLength(0);
    });
  });
});
