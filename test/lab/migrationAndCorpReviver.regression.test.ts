/**
 * Save Migration Bug #1.3/#1.4 & Corporation/Division Reviver Null-Field Hardening Regression Suite.
 *
 * Covers:
 *   1. `ver < 9` StockMarket `"Joes Guns"` -> `LocationName.Sector12JoesGuns` (`"Joe's Guns"`):
 *      - Updates `s.name` to `"Joe's Guns"` and refreshes `SymbolToStockMap["JGN"]` so
 *        `ns.stock.getOrganization("JGN")`, `ns.stock.getPrice("JGN")`, and `ns.stock.getPosition("JGN")`
 *        work cleanly (both direct `evaluateVersionCompatibility(8)` and full `loadGame()`).
 *      - Corrupt/null `StockMarket["Joes Guns"]` does not crash or clobber an existing valid `"Joe's Guns"` stock.
 *   2. Pre-v2.3 & cascading legacy migrations in `SaveDataMigrationUtils.ts`:
 *      - Null, missing, non-array, and null-entry optional legacy fields (`factions`, `factionInvitations`,
 *        `factionRumors`, `augmentations`, `queuedAugmentations`, `sleeves`, `corporation`, `gang`,
 *        `bladeburner`, `contracts`, `servers` (`scripts`/`textFiles`/`messages`), `hashManager`, `jobs`,
 *        `companyPosition`, `StockMarket`) never throw `TypeError` or poison numeric fields with `NaN`.
 *   3. `Corporation.jsonReviver` & `Division.jsonReviver` null-field & prototype/method overwrite hardening:
 *      - `divisions`, `offices`, `warehouses`, `products`, `researched`, `upgrades`, `unlocks`, `state`,
 *        `valuationsList`, `requiredMaterials`, `producedMaterials` null/non-collection/corrupt-entry recovery.
 *      - Prototype & method overwrite protection (`__proto__`, `constructor`, `prototype`, `jsonReplacer`,
 *        `toJSON`, `process`, `gainFunds`, `maxProducts`, `treeInitialized`, `numberOfOfficesAndWarehouses`).
 *      - Pre-v3 migration compatibility (`dividendTax`, `DreamSense`, `VeChain`, `type: "Spring Water"`).
 *      - 100% byte-for-byte JSON roundtrip serialization parity on valid populated corporations.
 */

import {
  AugmentationName,
  CityName,
  CodingContractName,
  CorpUnlockName,
  CorpUpgradeName,
  IndustryType,
  LocationName,
  StockSymbol,
} from "@enums";
import { Player } from "@player";
import { PlayerOwnedAugmentation } from "../../src/Augmentation/PlayerOwnedAugmentation";
import { Corporation } from "../../src/Corporation/Corporation";
import { CorporationState } from "../../src/Corporation/CorporationState";
import { Division } from "../../src/Corporation/Division";
import { OfficeSpace } from "../../src/Corporation/OfficeSpace";
import { Product } from "../../src/Corporation/Product";
import { Warehouse } from "../../src/Corporation/Warehouse";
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
import { getParsedSaveData, getSaveData, loadGame } from "../../src/SaveObject";
import { DeleteServer, GetAllServers, GetServerOrThrow } from "../../src/Server/AllServers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Settings } from "../../src/Settings/Settings";
import { Stock } from "../../src/StockMarket/Stock";
import { StockMarket, SymbolToStockMap, deleteStockMarket, initStockMarket } from "../../src/StockMarket/StockMarket";
import { Terminal } from "../../src/Terminal";
import { JSONMap, JSONSet } from "../../src/Types/Jsonable";
import * as db from "../../src/db";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import * as FileUtils from "../../src/utils/FileUtils";
import { Replacer, Reviver } from "../../src/utils/GenericReviver";
import { evaluateVersionCompatibility } from "../../src/utils/SaveDataMigrationUtils";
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

interface SerializedEnvelope {
  ctor: string;
  data: Record<string, unknown>;
}

function serializeWithOverrides(target: object, overrides: Record<string, unknown>): string {
  const base = JSON.parse(JSON.stringify(target, Replacer)) as SerializedEnvelope;
  return JSON.stringify({
    ctor: base.ctor,
    data: {
      ...base.data,
      ...overrides,
    },
  });
}

function createSampleCorporation(): Corporation {
  Player.sourceFiles.set(3, 3);
  Player.money = 1e18;
  const ns = getNS();
  expect(ns.corporation.createCorporation("ReviverCorp", true)).toBe(true);
  const corp = Player.corporation;
  if (!corp) {
    throw new Error("Corporation failed to initialize");
  }
  corp.funds = 1e18;
  ns.corporation.expandIndustry("Agriculture", "AgriDiv");
  ns.corporation.expandCity("AgriDiv", CityName.Aevum);
  ns.corporation.purchaseWarehouse("AgriDiv", CityName.Aevum);
  ns.corporation.expandIndustry("Tobacco", "TobaccoDiv");
  ns.corporation.makeProduct("TobaccoDiv", CityName.Sector12, "Smoke1", 1e9, 1e9);
  ns.corporation.purchaseUnlock("Export");
  ns.corporation.levelUpgrade("Smart Factories");
  ns.corporation.levelUpgrade("Smart Storage");
  return corp;
}

describe("Bug #1.3/#1.4 & Corporation/Division Reviver Null-Field Hardening", () => {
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

  describe("1. ver < 9 StockMarket 'Joes Guns' rename, s.name update & SymbolToStockMap refresh (Bug #1.3)", () => {
    test("evaluateVersionCompatibility(8) renames key, updates s.name to Joe's Guns, refreshes missing/stale SymbolToStockMap.JGN, and restores ns.stock.*('JGN')", async () => {
      Player.hasWseAccount = true;
      Player.hasTixApiAccess = true;
      initStockMarket();

      const jgnStock = StockMarket[LocationName.Sector12JoesGuns];
      expect(jgnStock).toBeInstanceOf(Stock);
      const expectedPrice = jgnStock.price;
      jgnStock.playerShares = 125;
      jgnStock.playerAvgPx = expectedPrice;

      // Simulate pre-v9 StockMarket state: legacy key "Joes Guns", legacy s.name = "Joes Guns",
      // and SymbolToStockMap["JGN"] missing (as happens after loadStockMarket) or stale.
      Reflect.set(jgnStock, "name", "Joes Guns");
      Reflect.deleteProperty(StockMarket, LocationName.Sector12JoesGuns);
      Reflect.set(StockMarket, "Joes Guns", jgnStock);

      // Case A: SymbolToStockMap.JGN is missing
      Reflect.deleteProperty(SymbolToStockMap, StockSymbol[LocationName.Sector12JoesGuns]);
      await evaluateVersionCompatibility(8);

      expect(Object.hasOwn(StockMarket, "Joes Guns")).toBe(false);
      expect(StockMarket[LocationName.Sector12JoesGuns]).toBe(jgnStock);
      expect(jgnStock.name).toBe(LocationName.Sector12JoesGuns);
      expect(SymbolToStockMap[StockSymbol[LocationName.Sector12JoesGuns]]).toBe(jgnStock);

      const ns = getNS();
      expect(ns.stock.getOrganization("JGN")).toBe(LocationName.Sector12JoesGuns);
      expect(ns.stock.getPrice("JGN")).toBe(expectedPrice);
      expect(ns.stock.getPosition("JGN")).toStrictEqual([125, expectedPrice, 0, 0]);

      // Case B: SymbolToStockMap.JGN points to a stale Stock instance from a prior session
      const staleStock = new Stock();
      Reflect.set(jgnStock, "name", "Joes Guns");
      Reflect.deleteProperty(StockMarket, LocationName.Sector12JoesGuns);
      Reflect.set(StockMarket, "Joes Guns", jgnStock);
      SymbolToStockMap.JGN = staleStock;

      await evaluateVersionCompatibility(8);

      expect(Object.hasOwn(StockMarket, "Joes Guns")).toBe(false);
      expect(StockMarket[LocationName.Sector12JoesGuns]).toBe(jgnStock);
      expect(jgnStock.name).toBe(LocationName.Sector12JoesGuns);
      expect(SymbolToStockMap.JGN).toBe(jgnStock);
      expect(SymbolToStockMap.JGN).not.toBe(staleStock);
    });

    test("end-to-end loadGame() of a pre-v9 save with StockMarket['Joes Guns'] populates SymbolToStockMap.JGN and fixes stock.name", async () => {
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
      try {
        Player.hasWseAccount = true;
        Player.hasTixApiAccess = true;
        initStockMarket();

        const baseSaveBytes = await getSaveData();
        const parsed = await getParsedSaveData(baseSaveBytes);
        const stockMarketObj = JSON.parse((parsed.data as Record<string, unknown>).StockMarketSave as string) as Record<
          string,
          unknown
        >;

        const joesEntry = stockMarketObj[LocationName.Sector12JoesGuns] as SerializedEnvelope;
        expect(joesEntry).toBeDefined();
        joesEntry.data.name = "Joes Guns";
        joesEntry.data.playerShares = 50;
        const expectedPrice = joesEntry.data.price as number;
        Reflect.deleteProperty(stockMarketObj, LocationName.Sector12JoesGuns);
        stockMarketObj["Joes Guns"] = joesEntry;

        const preV9SaveBytes = await encodeJsonSaveString(
          JSON.stringify({
            ctor: "BitburnerSaveObject",
            data: {
              ...parsed.data,
              VersionSave: "8",
              StockMarketSave: JSON.stringify(stockMarketObj),
            },
          }),
        );

        deleteStockMarket();
        const loaded = await loadGame(preV9SaveBytes);
        expect(loaded).toBe(true);

        expect(Object.hasOwn(StockMarket, "Joes Guns")).toBe(false);
        const migratedStock = StockMarket[LocationName.Sector12JoesGuns];
        expect(migratedStock).toBeInstanceOf(Stock);
        expect(migratedStock.name).toBe(LocationName.Sector12JoesGuns);
        expect(SymbolToStockMap.JGN).toBe(migratedStock);

        const ns = getNS();
        expect(ns.stock.getOrganization("JGN")).toBe(LocationName.Sector12JoesGuns);
        expect(ns.stock.getPrice("JGN")).toBe(expectedPrice);
        expect(ns.stock.getPosition("JGN")[0]).toBe(50);
      } finally {
        errSpy.mockRestore();
        warnSpy.mockRestore();
      }
    });

    test("ver < 9 with corrupt/null StockMarket['Joes Guns'] does not throw or overwrite an existing valid Joe's Guns stock", async () => {
      initStockMarket();
      const validJoes = StockMarket[LocationName.Sector12JoesGuns];
      Reflect.set(StockMarket, "Joes Guns", null);

      await expect(evaluateVersionCompatibility(8)).resolves.toBeUndefined();
      expect(Object.hasOwn(StockMarket, "Joes Guns")).toBe(false);
      expect(StockMarket[LocationName.Sector12JoesGuns]).toBe(validJoes);
      expect(SymbolToStockMap.JGN).toBe(validJoes);

      // Also when Joe's Guns does not exist and "Joes Guns" is null
      Reflect.deleteProperty(StockMarket, LocationName.Sector12JoesGuns);
      Reflect.set(StockMarket, "Joes Guns", null);
      await expect(evaluateVersionCompatibility(8)).resolves.toBeUndefined();
      expect(Object.hasOwn(StockMarket, "Joes Guns")).toBe(false);
      expect(Object.hasOwn(StockMarket, LocationName.Sector12JoesGuns)).toBe(false);
    });
  });

  describe("2. Pre-v2.3 & cascading legacy migrations null-deref hardening (Bug #1.4)", () => {
    test("string-version legacy migrations (<= 0.41.2, < 0.43.0, < 0.56.0, < 0.56.1, < 0.58.0) survive null/missing/corrupt optional fields", async () => {
      const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        // 0.41.0: companyPosition without .data, jobs null, augs/sleeves/factions null, null home message
        Reflect.set(Player, "companyPosition", { data: null });
        Reflect.set(Player, "companyName", undefined);
        Reflect.set(Player, "jobs", null);
        Reflect.set(Player, "queuedAugmentations", null);
        Reflect.set(Player, "augmentations", null);
        Reflect.set(Player, "sleeves", null);
        Reflect.set(Player, "factions", null);
        Reflect.set(Player, "factionInvitations", null);
        Reflect.set(Player, "factionRumors", null);
        Reflect.set(Player, "corporation", null);
        Reflect.set(Player, "gang", null);
        Reflect.set(Player, "bladeburner", null);
        const home = GetServerOrThrow(SpecialServers.Home);
        Reflect.set(home, "messages", [null, "kept.msg", { filename: "converted.msg" }]);

        await expect(evaluateVersionCompatibility("0.41.0")).resolves.toBeUndefined();
        expect(Object.hasOwn(Player, "companyPosition")).toBe(false);
        expect(home.messages).toContain("kept.msg");
        expect(home.messages).toContain("converted.msg");

        // 0.42.0: valid companyName & companyPosition with jobs: null must recover jobs object
        setupBasicTestingEnvironment();
        Reflect.set(Player, "companyName", "ECorp");
        Reflect.set(Player, "companyPosition", "Software Engineer");
        Reflect.set(Player, "jobs", null);
        await expect(evaluateVersionCompatibility("0.42.0")).resolves.toBeUndefined();
        expect((Player.jobs as Record<string, unknown>).ECorp).toBe("Software Engineer");

        // 0.55.0: queuedAugmentations & augmentations with null entries + legacy typo name
        setupBasicTestingEnvironment();
        const validQueuedAug = { name: "Graphene BranchiBlades Upgrade", level: 1 };
        const validOwnedAug = { name: "Graphene BranchiBlades Upgrade", level: 1 };
        Reflect.set(Player, "queuedAugmentations", [null, validQueuedAug]);
        Reflect.set(Player, "augmentations", [null, validOwnedAug]);
        await expect(evaluateVersionCompatibility("0.55.0")).resolves.toBeUndefined();
        expect(validQueuedAug.name).toBe("Graphene BrachiBlades Upgrade");
        expect(validOwnedAug.name).toBe("Graphene BrachiBlades Upgrade");

        // 0.57.0: home.messages null and server.scripts null
        setupBasicTestingEnvironment();
        const home57 = GetServerOrThrow(SpecialServers.Home);
        Reflect.set(home57, "messages", null);
        const n00dles = GetServerOrThrow("n00dles");
        Reflect.set(n00dles, "scripts", null);
        await expect(evaluateVersionCompatibility("0.57.0")).resolves.toBeUndefined();
      } finally {
        warnSpy.mockRestore();
        errSpy.mockRestore();
      }
    });

    test("pre-v2.3 numeric migrations (ver=1, 9, 15, 16, 20) survive null/non-array/null-entry augmentations, sleeves, contracts, factions, and money", async () => {
      const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        // ver=1: null money, null augmentations, null factions/sleeves/corporation/gang/bladeburner
        Reflect.set(Player, "money", null);
        Reflect.set(Player, "augmentations", null);
        Reflect.set(Player, "factions", null);
        Reflect.set(Player, "factionInvitations", null);
        Reflect.set(Player, "factionRumors", null);
        Reflect.set(Player, "sleeves", null);
        Reflect.set(Player, "corporation", null);
        Reflect.set(Player, "gang", null);
        Reflect.set(Player, "bladeburner", null);

        await expect(evaluateVersionCompatibility(1)).resolves.toBeUndefined();
        expect(Number.isFinite(Player.money)).toBe(true);
        expect(Player.money).toBe(0);
        const nfg = Player.augmentations.find((aug) => aug.name === AugmentationName.NeuroFluxGovernor);
        expect(nfg?.level).toBe(20);

        // ver=9 (ver < 10): sleeves with null element, null augmentations, and null aug entry
        setupBasicTestingEnvironment();
        const sleeveWithTypo = new Sleeve();
        const sleeveTypoAug = { name: "Graphene BranchiBlades Upgrade", level: 1 };
        Reflect.set(sleeveWithTypo, "augmentations", [null, sleeveTypoAug]);
        const sleeveWithNullAugs = new Sleeve();
        Reflect.set(sleeveWithNullAugs, "augmentations", null);
        Reflect.set(Player, "sleeves", [null, sleeveWithNullAugs, sleeveWithTypo]);

        await expect(evaluateVersionCompatibility(9)).resolves.toBeUndefined();
        expect(sleeveTypoAug.name).toBe("Graphene BrachiBlades Upgrade");

        // ver=15 (ver < 16): servers with null contracts array and null contract element
        setupBasicTestingEnvironment();
        const n00dles = GetServerOrThrow("n00dles");
        const foodnstuff = GetServerOrThrow("foodnstuff");
        const legacyContract = { type: "HammingCodes: Integer to encoded Binary" };
        Reflect.set(n00dles, "contracts", null);
        Reflect.set(foodnstuff, "contracts", [null, legacyContract]);

        await expect(evaluateVersionCompatibility(15)).resolves.toBeUndefined();
        expect(legacyContract.type).toBe(CodingContractName.HammingCodesIntegerToEncodedBinary);

        // ver=16 (ver < 17): zero owned NFGs must not push level-0 NFG and crash reapplyAllAugmentations
        setupBasicTestingEnvironment();
        Player.augmentations = [];
        await expect(evaluateVersionCompatibility(16)).resolves.toBeUndefined();
        expect(Player.augmentations.find((aug) => aug.name === AugmentationName.NeuroFluxGovernor)?.level).toBe(10);

        // ver=16 (ver < 17): augmentations with null entry & NaN NFG level
        setupBasicTestingEnvironment();
        const goodNfg = new PlayerOwnedAugmentation(AugmentationName.NeuroFluxGovernor);
        goodNfg.level = 3;
        const nanNfg = new PlayerOwnedAugmentation(AugmentationName.NeuroFluxGovernor);
        nanNfg.level = Number.NaN;
        Reflect.set(Player, "augmentations", [null, goodNfg, nanNfg]);

        await expect(evaluateVersionCompatibility(16)).resolves.toBeUndefined();
        const mergedNfg = Player.augmentations.find((aug) => aug.name === AugmentationName.NeuroFluxGovernor);
        expect(mergedNfg?.level).toBe(13);

        // ver=20 (ver < 21): augmentations null with non-string legacy work fields
        setupBasicTestingEnvironment();
        Reflect.set(Player, "augmentations", null);
        Reflect.set(Player, "createProgramName", null);
        Reflect.set(Player, "graftAugmentationName", null);
        await expect(evaluateVersionCompatibility(20)).resolves.toBeUndefined();
        expect(Player.augmentations.find((aug) => aug.name === AugmentationName.NeuroFluxGovernor)?.level).toBe(10);
      } finally {
        warnSpy.mockRestore();
        errSpy.mockRestore();
      }
    });

    test("pre-v2.3 & v2.3 migrations (ver=24, 26, 30, 31, 32, 41) survive null sleeves, factions, hashManager, corporation, exports, and server maps", async () => {
      const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        // ver=24 (ver < 25): null sleeves, null factions/invitations/rumors, null corporation/gang/bladeburner
        Reflect.set(Player, "sleeves", null);
        Reflect.set(Player, "factions", null);
        Reflect.set(Player, "factionInvitations", null);
        Reflect.set(Player, "factionRumors", null);
        Reflect.set(Player, "corporation", null);
        Reflect.set(Player, "gang", null);
        Reflect.set(Player, "bladeburner", null);
        await expect(evaluateVersionCompatibility(24)).resolves.toBeUndefined();

        // ver=26 (ver < 27): null sleeves, null factions/invitations/rumors, corrupt hashManager.upgrades
        setupBasicTestingEnvironment();
        Reflect.set(Player, "sleeves", null);
        Reflect.set(Player, "factions", null);
        Reflect.set(Player, "factionInvitations", null);
        Reflect.set(Player, "factionRumors", null);
        Reflect.set(Player, "hashManager", { upgrades: "corrupt-not-object" });
        Reflect.set(Player, "corporation", null);
        Reflect.set(Player, "gang", null);
        Reflect.set(Player, "bladeburner", null);

        await expect(evaluateVersionCompatibility(26)).resolves.toBeUndefined();
        expect(Player.factionRumors).toBeInstanceOf(JSONSet);

        // ver=26 with mixed valid sleeve + null sleeve + sleeve with corrupt shock
        setupBasicTestingEnvironment();
        const validSleeve = new Sleeve();
        validSleeve.shock = 30;
        const badShockSleeve = new Sleeve();
        Reflect.set(badShockSleeve, "shock", undefined);
        Reflect.set(Player, "sleeves", [null, validSleeve, badShockSleeve]);
        await expect(evaluateVersionCompatibility(26)).resolves.toBeUndefined();
        expect(validSleeve.shock).toBe(70);

        // ver=30 (ver < 31): pre-2.3 corporation with array divisions, Infinity valuation, null name
        setupBasicTestingEnvironment();
        Reflect.set(Player, "corporation", {
          name: null,
          seedFunded: false,
          divisions: [],
          valuation: Number.POSITIVE_INFINITY,
          revenue: Number.NaN,
        });
        await expect(evaluateVersionCompatibility(30)).resolves.toBeUndefined();
        expect(Player.corporation).toBeInstanceOf(Corporation);
        expect(Player.corporation?.name).toBe("The Corporation");
        expect(Number.isFinite(Player.corporation?.funds)).toBe(true);
        expect(Player.corporation?.funds).toBe(150e9 + 300e9);

        // ver=31 (ver < 32): corporation export sanitization with null divisions, warehouses, materials, exports, and entries
        setupBasicTestingEnvironment();
        const corpNullDivs = new Corporation();
        Reflect.set(corpNullDivs, "divisions", null);
        Player.corporation = corpNullDivs;
        await expect(evaluateVersionCompatibility(31)).resolves.toBeUndefined();

        setupBasicTestingEnvironment();
        const corpMixed = new Corporation();
        const divNullWh = new Division();
        Reflect.set(divNullWh, "warehouses", null);
        const divCorruptWh = new Division();
        const whWithNullMats = new Warehouse();
        Reflect.set(whWithNullMats, "materials", null);
        const whWithCorruptMat = new Warehouse();
        const validTargetDiv = new Division();
        validTargetDiv.name = "ValidTarget";
        validTargetDiv.requiredMaterials = { Water: 0.5 };
        const targetWh = new Warehouse();
        targetWh.city = CityName.Sector12;
        validTargetDiv.warehouses = { [CityName.Sector12]: targetWh };
        Reflect.set(whWithCorruptMat.materials.Plants, "exports", null);
        Reflect.set(whWithCorruptMat.materials.Water, "exports", [
          null,
          { division: "NoSuchDiv", city: CityName.Sector12, amount: "10" },
          { division: "ValidTarget", city: CityName.Sector12, amount: "5" },
        ]);
        Reflect.set(whWithCorruptMat.materials, "Ore", null);
        Reflect.set(divCorruptWh, "warehouses", {
          [CityName.Sector12]: null,
          [CityName.Aevum]: whWithNullMats,
          [CityName.Volhaven]: whWithCorruptMat,
        });
        Reflect.set(
          corpMixed,
          "divisions",
          new JSONMap<string, unknown>([
            ["NullDiv", null],
            ["DivNullWh", divNullWh],
            ["DivCorruptWh", divCorruptWh],
            ["ValidTarget", validTargetDiv],
          ]),
        );
        Player.corporation = corpMixed;
        await expect(evaluateVersionCompatibility(31)).resolves.toBeUndefined();
        expect(whWithCorruptMat.materials.Plants.exports).toStrictEqual([]);
        expect(whWithCorruptMat.materials.Water.exports).toHaveLength(1);
        expect(whWithCorruptMat.materials.Water.exports[0]).toMatchObject({
          division: "ValidTarget",
          city: CityName.Sector12,
          amount: "5",
        });

        // ver=32 & ver=41: servers with null scripts/textFiles maps and null map entries
        setupBasicTestingEnvironment();
        const n00dles = GetServerOrThrow("n00dles");
        const foodnstuff = GetServerOrThrow("foodnstuff");
        Reflect.set(n00dles, "scripts", null);
        Reflect.set(n00dles, "textFiles", null);
        Reflect.set(foodnstuff.scripts, "set", foodnstuff.scripts.set.bind(foodnstuff.scripts));
        (foodnstuff.scripts as Map<string, unknown>).set("corrupt.js", null);
        (foodnstuff.textFiles as Map<string, unknown>).set("corrupt.txt", null);
        await expect(evaluateVersionCompatibility(32)).resolves.toBeUndefined();
        expect(n00dles.scripts).toBeInstanceOf(Map);
        expect(n00dles.textFiles).toBeInstanceOf(Map);
      } finally {
        warnSpy.mockRestore();
        errSpy.mockRestore();
      }
    });
  });

  describe("3. Corporation.jsonReviver & Division.jsonReviver null-field hardening", () => {
    test("Corporation.jsonReviver recovers null, non-map, and null/invalid-entry divisions cleanly", () => {
      const corp = createSampleCorporation();
      const validDiv = corp.divisions.get("AgriDiv");
      if (!validDiv) {
        throw new Error("Expected AgriDiv");
      }
      const validDivEnvelope = JSON.parse(JSON.stringify(validDiv, Replacer)) as SerializedEnvelope;

      const badDivisionsInputs: readonly unknown[] = [null, {}, [], "bad", 42, true];
      for (const badDivs of badDivisionsInputs) {
        const revived = JSON.parse(serializeWithOverrides(corp, { divisions: badDivs }), Reviver) as Corporation;
        expect(revived).toBeInstanceOf(Corporation);
        expect(revived.divisions).toBeInstanceOf(JSONMap);
        expect(revived.divisions.size).toBe(0);
        expect(revived.numberOfOfficesAndWarehouses).toBe(0);
        expect(() => revived.updateTotalAssets()).not.toThrow();
        expect(() => revived.process()).not.toThrow();
      }

      // JSONMap with mixed valid Division, null value, plain object, and non-string key
      const mixedDivs = {
        ctor: "JSONMap",
        data: [
          ["NullDiv", null],
          ["PlainDiv", { name: "NotADivision" }],
          [123, validDivEnvelope],
          ["AgriDiv", validDivEnvelope],
        ],
      };
      const revivedMixed = JSON.parse(serializeWithOverrides(corp, { divisions: mixedDivs }), Reviver) as Corporation;
      expect(revivedMixed).toBeInstanceOf(Corporation);
      expect(revivedMixed.divisions).toBeInstanceOf(JSONMap);
      expect([...revivedMixed.divisions.keys()]).toStrictEqual(["AgriDiv"]);
      expect(revivedMixed.divisions.get("AgriDiv")).toBeInstanceOf(Division);
      expect(revivedMixed.numberOfOfficesAndWarehouses).toBe(4);
      expect(() => revivedMixed.updateTotalAssets()).not.toThrow();
      expect(() => JSON.stringify(revivedMixed, Replacer)).not.toThrow();
    });

    test("Corporation.jsonReviver recovers null/corrupt upgrades, unlocks, state, and valuationsList while preserving valid entries and pre-v3 legacy keys", () => {
      const corp = createSampleCorporation();

      // Null/corrupt upgrades, unlocks, state, valuationsList
      const revived = JSON.parse(
        serializeWithOverrides(corp, {
          upgrades: null,
          unlocks: null,
          state: null,
          valuationsList: null,
          funds: "NaN",
          dividendRate: Number.NaN,
        }),
        Reviver,
      ) as Corporation;
      expect(revived).toBeInstanceOf(Corporation);
      expect(revived.unlocks).toBeInstanceOf(JSONSet);
      expect(revived.unlocks.size).toBe(0);
      expect(revived.state).toBeInstanceOf(CorporationState);
      expect(revived.getNextState()).toBe("START");
      expect(revived.valuationsList).toStrictEqual([0]);
      expect(Number.isFinite(revived.funds)).toBe(true);
      expect(revived.dividendRate).toBe(0);

      for (const upgradeName of Object.values(CorpUpgradeName)) {
        expect(revived.upgrades[upgradeName]).toBeDefined();
        expect(Number.isFinite(revived.upgrades[upgradeName].level)).toBe(true);
        expect(Number.isFinite(revived.upgrades[upgradeName].value)).toBe(true);
      }
      expect(revived.getProductionMultiplier()).toBe(1);
      expect(revived.getStorageMultiplier()).toBe(1);
      expect(revived.getAdvertisingMultiplier()).toBe(1);
      expect(revived.getSalesMult()).toBe(1);
      expect(() => revived.determineValuation()).not.toThrow();
      expect(() => revived.process()).not.toThrow();

      // Partial/corrupt upgrades & unlocks with mixed null/invalid entries + legacy DreamSense/VeChain/dividendTax
      const revivedPartial = JSON.parse(
        serializeWithOverrides(corp, {
          dividendTax: 0.25,
          upgrades: {
            [CorpUpgradeName.SmartFactories]: null,
            [CorpUpgradeName.SmartStorage]: { level: 2, value: "bad" },
            [CorpUpgradeName.WilsonAnalytics]: { level: 3, value: 1.015 },
            DreamSense: { level: 2, value: 1 },
            BogusUpgrade: { level: 99, value: 99 },
          },
          unlocks: {
            ctor: "JSONSet",
            data: [null, 42, {}, "BogusUnlock", CorpUnlockName.Export, "VeChain"],
          },
          state: {
            ctor: "CorporationState",
            data: { state: 999 },
          },
          valuationsList: [null, "bad", 25e9],
        }),
        Reviver,
      ) as Corporation;

      expect(revivedPartial.tributeModifier).toBe(0.25);
      expect(revivedPartial.upgrades[CorpUpgradeName.SmartFactories]).toStrictEqual({ level: 0, value: 1 });
      expect(revivedPartial.upgrades[CorpUpgradeName.SmartStorage].level).toBe(2);
      expect(Number.isFinite(revivedPartial.upgrades[CorpUpgradeName.SmartStorage].value)).toBe(true);
      expect(revivedPartial.upgrades[CorpUpgradeName.WilsonAnalytics]).toStrictEqual({ level: 3, value: 1.015 });
      expect(Object.hasOwn(revivedPartial.upgrades, "DreamSense")).toBe(true);
      expect(Object.hasOwn(revivedPartial.upgrades, "BogusUpgrade")).toBe(false);
      expect(revivedPartial.unlocks.has(CorpUnlockName.Export)).toBe(true);
      expect((revivedPartial.unlocks as Set<string>).has("VeChain")).toBe(true);
      expect((revivedPartial.unlocks as Set<string>).has("BogusUnlock")).toBe(false);
      expect(revivedPartial.unlocks.size).toBe(2);
      expect(revivedPartial.state.state).toBe(0);
      expect(revivedPartial.valuationsList).toStrictEqual([25e9]);
    });

    test("Division.jsonReviver recovers null/corrupt offices, warehouses, products, researched, requiredMaterials, producedMaterials, and industry", () => {
      const corp = createSampleCorporation();
      const tobacco = corp.divisions.get("TobaccoDiv");
      if (!tobacco) {
        throw new Error("Expected TobaccoDiv");
      }
      const validOffice = tobacco.offices[CityName.Sector12];
      const validWarehouse = tobacco.warehouses[CityName.Sector12];
      const validProduct = tobacco.products.get("Smoke1");
      if (!validOffice || !validWarehouse || !validProduct) {
        throw new Error("Expected Sector-12 office, warehouse, and Smoke1 product");
      }

      const validOfficeEnv = JSON.parse(JSON.stringify(validOffice, Replacer)) as SerializedEnvelope;
      const validWarehouseEnv = JSON.parse(JSON.stringify(validWarehouse, Replacer)) as SerializedEnvelope;
      const validProductEnv = JSON.parse(JSON.stringify(validProduct, Replacer)) as SerializedEnvelope;

      // All major Division containers set to null -> revives cleanly and works inside Corporation.jsonReviver!
      const nullFieldsDivJson = serializeWithOverrides(tobacco, {
        offices: null,
        warehouses: null,
        products: null,
        researched: null,
        requiredMaterials: null,
        producedMaterials: null,
        industry: null,
      });
      const corpWithNullDivFieldsJson = serializeWithOverrides(corp, {
        divisions: {
          ctor: "JSONMap",
          data: [["NullFieldsDiv", JSON.parse(nullFieldsDivJson) as unknown]],
        },
      });
      const revivedCorp = JSON.parse(corpWithNullDivFieldsJson, Reviver) as Corporation;
      expect(revivedCorp).toBeInstanceOf(Corporation);
      expect(revivedCorp.numberOfOfficesAndWarehouses).toBe(0);

      const revivedDiv = revivedCorp.divisions.get("NullFieldsDiv");
      expect(revivedDiv).toBeInstanceOf(Division);
      if (!revivedDiv) {
        throw new Error("Expected NullFieldsDiv");
      }
      expect(revivedDiv.offices).toStrictEqual({});
      expect(revivedDiv.warehouses).toStrictEqual({});
      expect(revivedDiv.products).toBeInstanceOf(JSONMap);
      expect(revivedDiv.products.size).toBe(0);
      expect(revivedDiv.researched).toBeInstanceOf(JSONSet);
      expect(revivedDiv.researched.size).toBe(0);
      expect(revivedDiv.requiredMaterials).toStrictEqual({});
      expect(revivedDiv.producedMaterials).toStrictEqual([]);
      expect(revivedDiv.industry).toBe(IndustryType.Agriculture);
      expect(() => revivedDiv.hasMaximumNumberProducts()).not.toThrow();
      expect(() => revivedDiv.hasResearch("Hi-Tech R&D Laboratory")).not.toThrow();
      expect(() => revivedDiv.updateResearchTree()).not.toThrow();
      expect(() => revivedDiv.calculateProductionFactors()).not.toThrow();
      expect(() => revivedDiv.processMaterialMarket()).not.toThrow();
      expect(() => revivedDiv.processProductMarket()).not.toThrow();
      expect(() => revivedCorp.updateTotalAssets()).not.toThrow();
      expect(() => revivedCorp.process()).not.toThrow();

      // Mixed valid + null/invalid entries inside offices, warehouses, products, researched, requiredMaterials, producedMaterials
      const mixedDivJson = serializeWithOverrides(tobacco, {
        offices: {
          [CityName.Sector12]: null,
          [CityName.Aevum]: { city: CityName.Aevum, size: 3 },
          BogusCity: validOfficeEnv,
          [CityName.Volhaven]: validOfficeEnv,
        },
        warehouses: {
          [CityName.Sector12]: null,
          [CityName.Aevum]: { city: CityName.Aevum, size: 100 },
          BogusCity: validWarehouseEnv,
          [CityName.Volhaven]: validWarehouseEnv,
        },
        products: {
          ctor: "JSONMap",
          data: [
            ["NullProd", null],
            ["PlainProd", { name: "NotAProduct" }],
            [999, validProductEnv],
            ["Smoke1", validProductEnv],
          ],
        },
        researched: {
          ctor: "JSONSet",
          data: [null, 42, {}, "BogusResearch", "Hi-Tech R&D Laboratory"],
        },
        requiredMaterials: {
          Plants: 1,
          Water: null,
          Chemicals: "bad",
          BogusMaterial: 5,
        },
        producedMaterials: [null, 123, "BogusMaterial", "Food"],
        type: null,
      });

      const revivedMixedDiv = JSON.parse(mixedDivJson, Reviver) as Division;
      expect(revivedMixedDiv).toBeInstanceOf(Division);
      expect(revivedMixedDiv.industry).toBe(IndustryType.Tobacco);
      expect(Object.keys(revivedMixedDiv.offices)).toStrictEqual([CityName.Volhaven]);
      expect(revivedMixedDiv.offices[CityName.Volhaven]).toBeInstanceOf(OfficeSpace);
      expect(Object.keys(revivedMixedDiv.warehouses)).toStrictEqual([CityName.Volhaven]);
      expect(revivedMixedDiv.warehouses[CityName.Volhaven]).toBeInstanceOf(Warehouse);
      expect([...revivedMixedDiv.products.keys()]).toStrictEqual(["Smoke1"]);
      expect(revivedMixedDiv.products.get("Smoke1")).toBeInstanceOf(Product);
      expect([...revivedMixedDiv.researched]).toStrictEqual(["Hi-Tech R&D Laboratory"]);
      expect(revivedMixedDiv.requiredMaterials).toStrictEqual({ Plants: 1 });
      expect(revivedMixedDiv.producedMaterials).toStrictEqual(["Food"]);

      // Legacy pre-v3.0 "Spring Water" type must be preserved for ver < 44 migration
      const springWaterDiv = JSON.parse(
        serializeWithOverrides(tobacco, { industry: undefined, type: "Spring Water" }),
        Reviver,
      ) as Division;
      expect(springWaterDiv.industry).toBe("Spring Water");

      // Legacy pre-v3.0 valid type ("Agriculture") migrates cleanly
      const legacyAgriDiv = JSON.parse(
        serializeWithOverrides(tobacco, { industry: undefined, type: "Agriculture" }),
        Reviver,
      ) as Division;
      expect(legacyAgriDiv.industry).toBe(IndustryType.Agriculture);
    });

    test("Corporation.jsonReviver and Division.jsonReviver block prototype and method overwrite attacks while preserving clean serialization", () => {
      const corp = createSampleCorporation();
      const agri = corp.divisions.get("AgriDiv");
      if (!agri) {
        throw new Error("Expected AgriDiv");
      }

      // Raw JSON strings so "__proto__" is parsed as an own property in JSON.parse
      const evilCorpJson =
        `{"ctor":"Corporation","data":{` +
        `"name":"EvilCorp",` +
        `"__proto__":{"corpPolluted":true},` +
        `"constructor":{"prototype":{"corpPolluted2":true}},` +
        `"prototype":{"corpPolluted3":true},` +
        `"jsonReplacer":"hijacked",` +
        `"toJSON":"hijacked",` +
        `"process":"hijacked",` +
        `"gainFunds":"hijacked",` +
        `"numberOfOfficesAndWarehouses":99999,` +
        `"upgrades":{"__proto__":{"upgPolluted":true},"constructor":{"level":99,"value":99},"Smart Factories":{"level":2,"value":1.06}}` +
        `}}`;

      const revivedCorp = JSON.parse(evilCorpJson, Reviver) as Corporation;
      expect(revivedCorp).toBeInstanceOf(Corporation);
      expect("corpPolluted" in {}).toBe(false);
      expect("corpPolluted2" in {}).toBe(false);
      expect("corpPolluted3" in {}).toBe(false);
      expect("upgPolluted" in {}).toBe(false);
      expect(Object.hasOwn(revivedCorp, "__proto__")).toBe(false);
      expect(Object.hasOwn(revivedCorp, "constructor")).toBe(false);
      expect(Object.hasOwn(revivedCorp, "prototype")).toBe(false);
      expect(Object.hasOwn(revivedCorp, "jsonReplacer")).toBe(false);
      expect(Object.hasOwn(revivedCorp, "toJSON")).toBe(false);
      expect(Object.hasOwn(revivedCorp, "process")).toBe(false);
      expect(Object.hasOwn(revivedCorp, "gainFunds")).toBe(false);
      expect(revivedCorp.constructor).toBe(Corporation);
      expect(typeof revivedCorp.process).toBe("function");
      expect(typeof revivedCorp.gainFunds).toBe("function");
      expect(revivedCorp.numberOfOfficesAndWarehouses).toBe(0);
      expect(Object.hasOwn(revivedCorp.upgrades, "__proto__")).toBe(false);
      expect(Object.hasOwn(revivedCorp.upgrades, "constructor")).toBe(false);
      expect(revivedCorp.upgrades[CorpUpgradeName.SmartFactories]).toStrictEqual({ level: 2, value: 1.06 });
      const reserializedCorp = JSON.parse(JSON.stringify(revivedCorp, Replacer)) as SerializedEnvelope;
      expect(reserializedCorp.ctor).toBe("Corporation");

      const validOfficeJson = JSON.stringify(agri.offices[CityName.Sector12], Replacer);
      const validWarehouseJson = JSON.stringify(agri.warehouses[CityName.Sector12], Replacer);
      const evilDivJson =
        `{"ctor":"Division","data":{` +
        `"name":"EvilDiv",` +
        `"industry":"Agriculture",` +
        `"__proto__":{"divPolluted":true},` +
        `"constructor":"hijacked",` +
        `"prototype":"hijacked",` +
        `"jsonReplacer":"hijacked",` +
        `"toJSON":"hijacked",` +
        `"process":"hijacked",` +
        `"maxProducts":999,` +
        `"treeInitialized":true,` +
        `"offices":{"__proto__":{"offPolluted":true},"constructor":${validOfficeJson},"Sector-12":${validOfficeJson}},` +
        `"warehouses":{"__proto__":{"whPolluted":true},"constructor":${validWarehouseJson},"Sector-12":${validWarehouseJson}},` +
        `"requiredMaterials":{"__proto__":{"matPolluted":true},"constructor":5,"Water":0.5}` +
        `}}`;

      const revivedDiv = JSON.parse(evilDivJson, Reviver) as Division;
      expect(revivedDiv).toBeInstanceOf(Division);
      expect("divPolluted" in {}).toBe(false);
      expect("offPolluted" in {}).toBe(false);
      expect("whPolluted" in {}).toBe(false);
      expect("matPolluted" in {}).toBe(false);
      expect(Object.hasOwn(revivedDiv, "__proto__")).toBe(false);
      expect(Object.hasOwn(revivedDiv, "constructor")).toBe(false);
      expect(Object.hasOwn(revivedDiv, "prototype")).toBe(false);
      expect(Object.hasOwn(revivedDiv, "jsonReplacer")).toBe(false);
      expect(Object.hasOwn(revivedDiv, "toJSON")).toBe(false);
      expect(Object.hasOwn(revivedDiv, "process")).toBe(false);
      expect(Object.hasOwn(revivedDiv, "maxProducts")).toBe(false);
      expect(revivedDiv.treeInitialized).toBe(false);
      expect(revivedDiv.constructor).toBe(Division);
      expect(typeof revivedDiv.process).toBe("function");
      expect(Object.hasOwn(revivedDiv.offices, "__proto__")).toBe(false);
      expect(Object.hasOwn(revivedDiv.offices, "constructor")).toBe(false);
      expect(Object.keys(revivedDiv.offices)).toStrictEqual([CityName.Sector12]);
      expect(Object.hasOwn(revivedDiv.warehouses, "__proto__")).toBe(false);
      expect(Object.hasOwn(revivedDiv.warehouses, "constructor")).toBe(false);
      expect(Object.keys(revivedDiv.warehouses)).toStrictEqual([CityName.Sector12]);
      expect(Object.hasOwn(revivedDiv.requiredMaterials, "__proto__")).toBe(false);
      expect(Object.hasOwn(revivedDiv.requiredMaterials, "constructor")).toBe(false);
      expect(revivedDiv.requiredMaterials).toStrictEqual({ Water: 0.5 });
      const reserializedDiv = JSON.parse(JSON.stringify(revivedDiv, Replacer)) as SerializedEnvelope;
      expect(reserializedDiv.ctor).toBe("Division");
    });

    test("valid populated Corporation + Division roundtrips with 100% byte-for-byte identical JSON serialization", () => {
      const corp = createSampleCorporation();
      // Valid runtime states: slightly negative cooldowns after tick-down and negative funds must roundtrip unchanged
      corp.shareSaleCooldown = -25;
      corp.issueNewSharesCooldown = -10;
      const firstJson = JSON.stringify(corp, Replacer);
      const revived = JSON.parse(firstJson, Reviver) as Corporation;
      expect(revived).toBeInstanceOf(Corporation);
      expect(revived.numberOfOfficesAndWarehouses).toBe(corp.numberOfOfficesAndWarehouses);
      expect(revived.shareSaleCooldown).toBe(-25);
      expect(revived.issueNewSharesCooldown).toBe(-10);
      const secondJson = JSON.stringify(revived, Replacer);
      expect(secondJson).toBe(firstJson);
    });

    test("Corporation.jsonReviver and Division.jsonReviver reject non-object data and tolerate direct corrupted Division inputs", async () => {
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        for (const badData of [null, [], 123, "bad", true]) {
          expect(() => Corporation.jsonReviver({ ctor: "Corporation", data: badData })).toThrow(Error);
          expect(() => Division.jsonReviver({ ctor: "Division", data: badData })).toThrow(Error);
        }

        // Direct Corporation.jsonReviver call where an already-instantiated Division has null offices/warehouses
        const badDiv = new Division();
        Reflect.set(badDiv, "offices", null);
        Reflect.set(badDiv, "warehouses", { [CityName.Sector12]: null });
        const directCorp = Corporation.jsonReviver({
          ctor: "Corporation",
          data: {
            name: "DirectCorp",
            divisions: new JSONMap([["BadDiv", badDiv]]),
          },
        });
        expect(directCorp).toBeInstanceOf(Corporation);
        expect(directCorp.numberOfOfficesAndWarehouses).toBe(0);

        // Pre-v3 save compatibility: DreamSense + VeChain + Spring Water survive revivers and refund cleanly in ver < 44
        const corp = createSampleCorporation();
        const agri = corp.divisions.get("AgriDiv");
        if (!agri) {
          throw new Error("Expected AgriDiv");
        }
        const springDivRaw = JSON.parse(
          serializeWithOverrides(agri, {
            name: "SpringLegacy",
            industry: undefined,
            type: "Spring Water",
            offices: {
              [CityName.Sector12]: JSON.parse(JSON.stringify(agri.offices[CityName.Sector12], Replacer)) as unknown,
            },
            warehouses: {
              [CityName.Sector12]: JSON.parse(JSON.stringify(agri.warehouses[CityName.Sector12], Replacer)) as unknown,
            },
          }),
        ) as SerializedEnvelope;
        const preV3CorpJson = serializeWithOverrides(corp, {
          funds: 100e9,
          dividendTax: 0.18,
          divisions: { ctor: "JSONMap", data: [["SpringLegacy", springDivRaw]] },
          upgrades: { DreamSense: { level: 1, value: 1 } },
          unlocks: { ctor: "JSONSet", data: ["VeChain"] },
        });
        const revivedPreV3 = JSON.parse(preV3CorpJson, Reviver) as Corporation;
        expect(revivedPreV3.tributeModifier).toBe(0.18);
        Player.corporation = revivedPreV3;

        await evaluateVersionCompatibility(43);

        expect(revivedPreV3.divisions.has("SpringLegacy")).toBe(false);
        expect(Object.hasOwn(revivedPreV3.upgrades, "DreamSense")).toBe(false);
        expect((revivedPreV3.unlocks as Set<string>).has("VeChain")).toBe(false);
        // 100e9 + 4e9 (DreamSense lvl 1) + 10e9 (Spring Water base) + 10e9 (VeChain) = 124e9
        expect(revivedPreV3.funds).toBe(124e9);
        expect(revivedPreV3.numberOfOfficesAndWarehouses).toBe(0);
      } finally {
        errSpy.mockRestore();
      }
    });

    test("pre-v2.3 Corporation with array divisions survives Corporation.jsonReviver AND still triggers ver < 31 reset + valuation refund", async () => {
      const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        const preV23CorpEnvelope = {
          ctor: "Corporation",
          data: {
            name: "Pre23Corp",
            seedFunded: true,
            valuation: 500e9,
            revenue: 10e6,
            funds: 10e9,
            divisions: [
              {
                ctor: "Industry",
                data: {
                  name: "LegacyAgri",
                  type: "Agriculture",
                  offices: {},
                  warehouses: {},
                },
              },
            ],
          },
        };

        // Direct revive: divisions is sanitized to JSONMap (safe for process/updateTotalAssets/JSON.stringify)
        const directRevived = JSON.parse(JSON.stringify(preV23CorpEnvelope), Reviver) as Corporation;
        expect(directRevived).toBeInstanceOf(Corporation);
        expect(directRevived.divisions).toBeInstanceOf(JSONMap);
        expect(directRevived.divisions.size).toBe(0);
        expect(() => directRevived.updateTotalAssets()).not.toThrow();
        expect(() => directRevived.process()).not.toThrow();

        // Direct evaluateVersionCompatibility(30) with the revived pre-v2.3 Corporation must reset & refund
        Player.corporation = directRevived;
        await evaluateVersionCompatibility(30);
        expect(Player.corporation).toBeInstanceOf(Corporation);
        expect(Player.corporation).not.toBe(directRevived);
        expect(Player.corporation?.name).toBe("Pre23Corp");
        expect(Player.corporation?.seedFunded).toBe(true);
        expect(Player.corporation?.investorShares).toBe(500e6);
        expect(Player.corporation?.totalShares).toBe(1.5e9);
        // 150e9 starting funds + (500e9 * 2 + 10e6 * 100) = 1_151_000_000_000
        expect(Player.corporation?.funds).toBe(150e9 + 500e9 * 2 + 10e6 * 100);

        // Full end-to-end loadGame() of a pre-v2.3 save (VersionSave: "30") with legacy array divisions
        setupBasicTestingEnvironment();
        const baseSaveBytes = await getSaveData();
        const parsed = await getParsedSaveData(baseSaveBytes);
        const playerSaveObj = JSON.parse(parsed.data.PlayerSave) as SerializedEnvelope;
        playerSaveObj.data.corporation = preV23CorpEnvelope;

        const preV23SaveBytes = await encodeJsonSaveString(
          JSON.stringify({
            ctor: "BitburnerSaveObject",
            data: {
              ...parsed.data,
              VersionSave: "30",
              PlayerSave: JSON.stringify(playerSaveObj),
            },
          }),
        );

        const loaded = await loadGame(preV23SaveBytes);
        expect(loaded).toBe(true);
        expect(Player.corporation).toBeInstanceOf(Corporation);
        expect(Player.corporation?.name).toBe("Pre23Corp");
        expect(Player.corporation?.seedFunded).toBe(true);
        expect(Player.corporation?.investorShares).toBe(500e6);
        expect(Player.corporation?.funds).toBe(150e9 + 500e9 * 2 + 10e6 * 100);
      } finally {
        warnSpy.mockRestore();
        errSpy.mockRestore();
      }
    });
  });

  describe("4. Deep review adversarial edge cases (overrideIntelligence, corrupt augs, ver < 31, non-Script maps, missing home, StockMarket roundtrip)", () => {
    test("ver < 47 overrideIntelligence survives null sourceFiles, bitNodeOptions, persistentIntelligenceData, exp, and skills on Player and Sleeves", async () => {
      const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        // Case A: null sourceFiles at ver=30 (cascades into ver < 47 overrideIntelligence before ver < 49)
        Reflect.set(Player, "sourceFiles", null);
        await expect(evaluateVersionCompatibility(30)).resolves.toBeUndefined();

        // Case B: null persistentIntelligenceData, exp, and skills on Player and a Sleeve
        setupBasicTestingEnvironment();
        const corruptSleeve = new Sleeve();
        Reflect.set(corruptSleeve, "persistentIntelligenceData", null);
        Reflect.set(corruptSleeve, "exp", null);
        Reflect.set(corruptSleeve, "skills", null);
        Reflect.set(Player, "persistentIntelligenceData", null);
        Reflect.set(Player, "exp", null);
        Reflect.set(Player, "skills", null);
        Reflect.set(Player, "sleeves", [corruptSleeve]);
        await expect(evaluateVersionCompatibility(30)).resolves.toBeUndefined();

        // Case C: BN5 with null bitNodeOptions (reaches Player.bitNodeOptions.intelligenceOverride inside overrideIntelligence)
        setupBasicTestingEnvironment();
        Player.bitNodeN = 5;
        Reflect.set(Player, "bitNodeOptions", null);
        await expect(evaluateVersionCompatibility(46)).resolves.toBeUndefined();
      } finally {
        warnSpy.mockRestore();
        errSpy.mockRestore();
      }
    });

    test("ver < 2, ver < 17, and ver < 21 sanitize invalid augmentation names/levels and null Player stat containers before reapplyAllAugmentations", async () => {
      const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        // ver=1: unknown aug name, level 0 & level 2 on non-repeatable aug, NaN NFG, plus null exp/skills/hp/sourceFiles/exploits
        Reflect.set(Player, "augmentations", [
          { name: "NonExistentAug", level: 1 },
          { name: AugmentationName.WiredReflexes, level: 0 },
          { name: AugmentationName.WiredReflexes, level: 2 },
          { name: AugmentationName.NeuroFluxGovernor, level: Number.NaN },
        ]);
        Reflect.set(Player, "exp", null);
        Reflect.set(Player, "skills", null);
        Reflect.set(Player, "hp", null);
        Reflect.set(Player, "sourceFiles", null);
        Reflect.set(Player, "exploits", null);

        await expect(evaluateVersionCompatibility(1)).resolves.toBeUndefined();
        expect(Player.augmentations.some((a) => (a.name as string) === "NonExistentAug")).toBe(false);
        const wired = Player.augmentations.find((a) => a.name === AugmentationName.WiredReflexes);
        expect(wired?.level).toBe(1);
        const nfg = Player.augmentations.find((a) => a.name === AugmentationName.NeuroFluxGovernor);
        expect(nfg?.level).toBe(20);

        // ver=16: unknown aug, level 0 non-repeatable, level 0 TheThread, negative NFG
        setupBasicTestingEnvironment();
        Reflect.set(Player, "augmentations", [
          { name: "UnknownAug", level: 1 },
          { name: AugmentationName.WiredReflexes, level: 0 },
          { name: AugmentationName.TheThread, level: 0 },
          { name: AugmentationName.NeuroFluxGovernor, level: -5 },
        ]);
        await expect(evaluateVersionCompatibility(16)).resolves.toBeUndefined();
        expect(Player.augmentations.some((a) => (a.name as string) === "UnknownAug")).toBe(false);
        expect(Player.augmentations.find((a) => a.name === AugmentationName.NeuroFluxGovernor)?.level).toBe(10);

        // ver=20: invalid graftAugmentationName must not be pushed into Player.augmentations
        setupBasicTestingEnvironment();
        Reflect.set(Player, "graftAugmentationName", "NotARealAug");
        await expect(evaluateVersionCompatibility(20)).resolves.toBeUndefined();
        expect(Player.augmentations.some((a) => (a.name as string) === "NotARealAug")).toBe(false);
      } finally {
        warnSpy.mockRestore();
        errSpy.mockRestore();
      }
    });

    test("ver < 31 legacy corporation reset survives null sourceFiles/bitNodeOptions, null-prototype name, negative valuation, and NaN shareSaleCooldown", async () => {
      const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        Reflect.set(Player, "sourceFiles", null);
        Reflect.set(Player, "bitNodeOptions", null);
        Reflect.set(Player, "corporation", {
          name: Object.create(null) as unknown,
          seedFunded: false,
          divisions: [],
          valuation: -500e9,
          revenue: 0,
          shareSaleCooldown: Number.NaN,
        });

        await expect(evaluateVersionCompatibility(30)).resolves.toBeUndefined();
        expect(Player.corporation).toBeInstanceOf(Corporation);
        expect(Player.corporation?.name).toBe("The Corporation");
        expect(Player.corporation?.funds).toBeGreaterThanOrEqual(150e9);
        expect(Number.isFinite(Player.corporation?.shareSaleCooldown)).toBe(true);
      } finally {
        warnSpy.mockRestore();
        errSpy.mockRestore();
      }
    });

    test("migrations survive plain non-Script entries in server.scripts, missing home server, corrupt plain-object StockMarket['Joes Guns'], and StockMarket re-save/reload roundtrip", async () => {
      const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        // Case A: plain object (not instanceof Script, missing .content getter) in server.scripts must not crash showAPIBreaks
        const n00dles = GetServerOrThrow("n00dles");
        (n00dles.scripts as Map<string, unknown>).set("plain.js", {
          code: "ns.ui.openTail();",
          filename: "plain.js",
        });
        await expect(evaluateVersionCompatibility(30)).resolves.toBeUndefined();

        // Case B: missing "home" server must not crash <0.56.1 message migration, <21 createProgramName, v1APIBreak, v2APIBreak, initDarkwebServer, or showAPIBreaks
        for (const version of ["0.56.0", "0.57.0", 20, 30, 44] as const) {
          setupBasicTestingEnvironment();
          if (version === 20) {
            Reflect.set(Player, "createProgramName", "BruteSSH.exe");
          }
          DeleteServer(SpecialServers.Home);
          await expect(evaluateVersionCompatibility(version)).resolves.toBeUndefined();
        }

        // Case C: ver < 9 with corrupt plain object at StockMarket["Joes Guns"] must not install non-Stock at StockMarket["Joe's Guns"]
        setupBasicTestingEnvironment();
        deleteStockMarket();
        Reflect.set(StockMarket, "Joes Guns", { corrupt: true });
        await expect(evaluateVersionCompatibility(8)).resolves.toBeUndefined();
        expect(Object.hasOwn(StockMarket, "Joes Guns")).toBe(false);
        expect(Object.hasOwn(StockMarket, LocationName.Sector12JoesGuns)).toBe(false);

        // Case D: migrated pre-v9 StockMarket re-serializes and reloads cleanly through StockMarketSchema
        setupBasicTestingEnvironment();
        Player.hasWseAccount = true;
        Player.hasTixApiAccess = true;
        initStockMarket();
        const baseSaveBytes = await getSaveData();
        const parsed = await getParsedSaveData(baseSaveBytes);
        const stockMarketObj = JSON.parse((parsed.data as Record<string, unknown>).StockMarketSave as string) as Record<
          string,
          unknown
        >;
        const joesEntry = stockMarketObj[LocationName.Sector12JoesGuns] as SerializedEnvelope;
        joesEntry.data.name = "Joes Guns";
        joesEntry.data.playerShares = 77;
        const expectedPrice = joesEntry.data.price as number;
        Reflect.deleteProperty(stockMarketObj, LocationName.Sector12JoesGuns);
        stockMarketObj["Joes Guns"] = joesEntry;

        const preV9SaveBytes = await encodeJsonSaveString(
          JSON.stringify({
            ctor: "BitburnerSaveObject",
            data: {
              ...parsed.data,
              VersionSave: "8",
              StockMarketSave: JSON.stringify(stockMarketObj),
            },
          }),
        );
        deleteStockMarket();
        expect(await loadGame(preV9SaveBytes)).toBe(true);
        const reSavedBytes = await getSaveData();
        deleteStockMarket();
        expect(await loadGame(reSavedBytes)).toBe(true);
        expect(Object.hasOwn(StockMarket, "Joes Guns")).toBe(false);
        expect(StockMarket[LocationName.Sector12JoesGuns]).toBeInstanceOf(Stock);
        expect(StockMarket[LocationName.Sector12JoesGuns].name).toBe(LocationName.Sector12JoesGuns);
        expect(SymbolToStockMap.JGN).toBe(StockMarket[LocationName.Sector12JoesGuns]);
        const ns = getNS();
        expect(ns.stock.getOrganization("JGN")).toBe(LocationName.Sector12JoesGuns);
        expect(ns.stock.getPrice("JGN")).toBe(expectedPrice);
        expect(ns.stock.getPosition("JGN")[0]).toBe(77);
      } finally {
        warnSpy.mockRestore();
        errSpy.mockRestore();
      }
    });
  });
});
