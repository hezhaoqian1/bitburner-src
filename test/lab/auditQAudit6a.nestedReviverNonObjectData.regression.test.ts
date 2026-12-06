import fs from "node:fs";
import path from "node:path";

import { CityName, CorpMaterialName, IndustryType, LocationName, OrderType, PositionType } from "@enums";
import { Player } from "@player";
import { BitNodeMultipliers, replaceCurrentNodeMults } from "../../src/BitNode/BitNodeMultipliers";
import { Bladeburner } from "../../src/Bladeburner/Bladeburner";
import { City } from "../../src/Bladeburner/City";
import { Corporation } from "../../src/Corporation/Corporation";
import { CorporationState } from "../../src/Corporation/CorporationState";
import { resetIndustryResearchTrees } from "../../src/Corporation/data/IndustryData";
import { Division } from "../../src/Corporation/Division";
import { Material } from "../../src/Corporation/Material";
import { OfficeSpace } from "../../src/Corporation/OfficeSpace";
import { Product } from "../../src/Corporation/Product";
import { Warehouse } from "../../src/Corporation/Warehouse";
import { ActiveFragment } from "../../src/CotMG/ActiveFragment";
import { staneksGift } from "../../src/CotMG/Helper";
import { StaneksGift } from "../../src/CotMG/StaneksGift";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { prestigeDarknetState } from "../../src/DarkNet/models/DarknetStateStore";
import { Gang } from "../../src/Gang/Gang";
import { GangMember } from "../../src/Gang/GangMember";
import { resetGoPromises } from "../../src/Go/boardAnalysis/goAI";
import { Go } from "../../src/Go/Go";
import { HacknetNode } from "../../src/Hacknet/HacknetNode";
import { HashManager } from "../../src/Hacknet/HashManager";
import { clearRecentScripts } from "../../src/Netscript/RecentScripts";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { FileMetadata } from "../../src/Paths/FileMetadata";
import type { ScriptFilePath } from "../../src/Paths/ScriptFilePath";
import type { TextFilePath } from "../../src/Paths/TextFilePath";
import { Sleeve } from "../../src/PersonObjects/Sleeve/Sleeve";
import { loadPlayer } from "../../src/Player";
import { getSaveData, loadGame } from "../../src/SaveObject";
import { Script } from "../../src/Script/Script";
import { GetAllServers, GetServerOrThrow, parseAllServersSave } from "../../src/Server/AllServers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Settings } from "../../src/Settings/Settings";
import { Order } from "../../src/StockMarket/Order";
import { Stock } from "../../src/StockMarket/Stock";
import { deleteStockMarket, initStockMarket, StockMarket, SymbolToStockMap } from "../../src/StockMarket/StockMarket";
import { TextFile } from "../../src/TextFile";
import { JSONMap } from "../../src/Types/Jsonable";
import { AlertEvents } from "../../src/ui/React/AlertManager";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import { UIEventEmitter, UIEventType } from "../../src/ui/UIEventEmitter";
import * as FileUtils from "../../src/utils/FileUtils";
import { Replacer, Reviver } from "../../src/utils/GenericReviver";
import { MoneySourceTracker } from "../../src/utils/MoneySourceTracker";
import { decodeSaveData, encodeJsonSaveString } from "../../src/utils/SaveDataUtils";
import * as V2Modal from "../../src/utils/V2Modal";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

const SAVE_FILES_DIR = path.resolve(__dirname, "../jest/save-files");
const NON_OBJECT_VALUES: readonly unknown[] = [null, 123, [], "bad"];

interface RawEnvelope {
  ctor: string;
  data: Record<string, unknown>;
}

function readSaveFixtureBytes(fixtureName: string): Uint8Array<ArrayBuffer> {
  const buf = fs.readFileSync(path.join(SAVE_FILES_DIR, fixtureName));
  return new Uint8Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
}

function serializeObj(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value, Replacer)) as unknown;
}

describe("Wave Q-Audit-6A — Nested jsonReviver Non-Object data Guards & Stock Portfolio Preservation", () => {
  let savedSettings: typeof Settings | null = null;
  let scheduledTimers: ReturnType<typeof setTimeout>[] = [];

  beforeAll(() => {
    savedSettings = structuredClone(Settings);
    initGameEnvironment();
  });

  beforeEach(() => {
    scheduledTimers = [];
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    Settings.SuppressLoadPopups = true;
    Settings.AutoexecScript = "";
    setupBasicTestingEnvironment();
    resetIndustryResearchTrees();
    prestigeWorkerScripts();
    workerScripts.clear();
    clearRecentScripts();
    cancelAllPendingSpawns();
    deleteStockMarket();
    Go.prestigeSourceFile();
    staneksGift.prestigeSourceFile();
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    jest.spyOn(AlertEvents, "emit").mockImplementation(() => {});
    jest.spyOn(SnackbarEvents, "emit").mockImplementation(() => {});
    jest.spyOn(FileUtils, "downloadContentAsFile").mockImplementation(() => {});
    jest.spyOn(V2Modal, "openV2Modal").mockImplementation(() => {});
  });

  afterEach(() => {
    for (const id of scheduledTimers) {
      clearTimeout(id);
    }
    scheduledTimers = [];
    UIEventEmitter.emit(UIEventType.MainUILoaded);
    jest.restoreAllMocks();
    prestigeWorkerScripts();
    workerScripts.clear();
    clearRecentScripts();
    cancelAllPendingSpawns();
    deleteStockMarket();
    Go.prestigeSourceFile();
    staneksGift.prestigeSourceFile();
    resetGoPromises();
    replaceCurrentNodeMults(new BitNodeMultipliers());
    clearDarknet();
    prestigeDarknetState(true);
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
  });

  function trackTimers(): void {
    const origSetTimeout = globalThis.setTimeout;
    jest.spyOn(globalThis, "setTimeout").mockImplementation(((
      fn: (...args: unknown[]) => void,
      ms?: number,
      ...args: unknown[]
    ) => {
      const id = origSetTimeout(fn, ms, ...args);
      scheduledTimers.push(id);
      return id;
    }) as typeof setTimeout);
  }

  describe("1. Direct Reviver returns null (never throws TypeAssertionError) for non-object data across all nested revivers", () => {
    const NESTED_CTORS = [
      "Gang",
      "GangMember",
      "Bladeburner",
      "City",
      "Contract",
      "Operation",
      "BlackOperation",
      "Corporation",
      "CorporationState",
      "Division",
      "OfficeSpace",
      "Warehouse",
      "Product",
      "Material",
      "Sleeve",
      "MoneySourceTracker",
      "Order",
      "Stock",
      "Script",
      "TextFile",
      "RunningScript",
      "FileMetadata",
      "HacknetNode",
      "HashManager",
      "ActiveFragment",
      "StaneksGift",
    ] as const;

    test.each(NESTED_CTORS)("%s returns null for null, number, array, and string data", (ctorName) => {
      for (const badData of NON_OBJECT_VALUES) {
        const json = JSON.stringify({ ctor: ctorName, data: badData });
        let revived: unknown;
        expect(() => {
          revived = JSON.parse(json, Reviver);
        }).not.toThrow();
        expect(revived).toBeNull();
      }
    });
  });

  describe("2. Container & subsystem revivers isolate corrupt nested entries while preserving valid siblings", () => {
    test("loadPlayer() survives corrupt gang/bladeburner/corporation/moneySourceA/B/hashManager/sleeves/hacknetNodes", () => {
      const validSleeve = new Sleeve();
      validSleeve.memory = 37;
      const validNode = new HacknetNode("hacknet-node-0");
      validNode.level = 15;

      const basePlayer = JSON.parse(JSON.stringify(Player, Replacer)) as RawEnvelope;
      basePlayer.data.money = 42_000;
      basePlayer.data.gang = { ctor: "Gang", data: null };
      basePlayer.data.bladeburner = { ctor: "Bladeburner", data: 123 };
      basePlayer.data.corporation = { ctor: "Corporation", data: [] };
      basePlayer.data.moneySourceA = { ctor: "MoneySourceTracker", data: "bad" };
      basePlayer.data.moneySourceB = { ctor: "MoneySourceTracker", data: null };
      basePlayer.data.hashManager = { ctor: "HashManager", data: null };
      basePlayer.data.sleeves = [{ ctor: "Sleeve", data: null }, serializeObj(validSleeve)];
      basePlayer.data.hacknetNodes = [{ ctor: "HacknetNode", data: "bad" }, serializeObj(validNode)];

      const loaded = loadPlayer(JSON.stringify(basePlayer));
      expect(loaded.money).toBe(42_000);
      expect(loaded.gang).toBeNull();
      expect(loaded.bladeburner).toBeNull();
      expect(loaded.corporation).toBeNull();
      expect(loaded.moneySourceA).toBeInstanceOf(MoneySourceTracker);
      expect(loaded.moneySourceB).toBeInstanceOf(MoneySourceTracker);
      expect(loaded.hashManager).toBeInstanceOf(HashManager);
      expect(loaded.sleeves).toHaveLength(1);
      expect(loaded.sleeves[0].memory).toBe(37);
      expect(loaded.hacknetNodes).toHaveLength(1);
      expect(loaded.hacknetNodes[0]).toBeInstanceOf(HacknetNode);
      expect((loaded.hacknetNodes[0] as HacknetNode).level).toBe(15);
    });

    test("Corporation, Division, Warehouse, Bladeburner, Gang, and StaneksGift drop only corrupt nested entries", () => {
      // Corporation with valid division + corrupt division + corrupt state
      const validDiv = new Division({ name: "GoodAgri", industry: IndustryType.Agriculture });
      const validOffice = new OfficeSpace({ city: CityName.Sector12, size: 6 });
      const validWarehouse = new Warehouse({ city: CityName.Sector12, size: 300 });
      const validProduct = new Product({
        name: "Widget",
        city: CityName.Sector12,
        designInvestment: 1e6,
        advertisingInvestment: 0,
      });
      const validDivEnv = serializeObj(validDiv) as RawEnvelope;
      validDivEnv.data.offices = {
        [CityName.Sector12]: serializeObj(validOffice),
        [CityName.Aevum]: { ctor: "OfficeSpace", data: null },
      };
      const whEnv = serializeObj(validWarehouse) as RawEnvelope;
      (whEnv.data.materials as Record<string, unknown>)[CorpMaterialName.Water] = { ctor: "Material", data: null };
      validDivEnv.data.warehouses = {
        [CityName.Sector12]: whEnv,
        [CityName.Aevum]: { ctor: "Warehouse", data: [] },
      };
      validDivEnv.data.products = {
        ctor: "JSONMap",
        data: [
          ["Widget", serializeObj(validProduct)],
          ["BadProd", { ctor: "Product", data: 123 }],
        ],
      };

      const corpPayload = JSON.stringify({
        ctor: "Corporation",
        data: {
          name: "SafeCorp",
          state: { ctor: "CorporationState", data: "bad" },
          divisions: {
            ctor: "JSONMap",
            data: [
              ["GoodAgri", validDivEnv],
              ["BadDiv", { ctor: "Division", data: null }],
            ],
          },
        },
      });
      const revivedCorp = JSON.parse(corpPayload, Reviver) as Corporation;
      expect(revivedCorp).toBeInstanceOf(Corporation);
      expect(revivedCorp.state).toBeInstanceOf(CorporationState);
      expect(revivedCorp.divisions.size).toBe(1);
      const survivedDiv = revivedCorp.divisions.get("GoodAgri");
      expect(survivedDiv).toBeInstanceOf(Division);
      expect(survivedDiv?.offices[CityName.Sector12]).toBeInstanceOf(OfficeSpace);
      expect(survivedDiv?.offices[CityName.Aevum]).toBeUndefined();
      expect(survivedDiv?.warehouses[CityName.Sector12]).toBeInstanceOf(Warehouse);
      expect(survivedDiv?.warehouses[CityName.Sector12]?.materials[CorpMaterialName.Water]).toBeInstanceOf(Material);
      expect(survivedDiv?.warehouses[CityName.Aevum]).toBeUndefined();
      expect(survivedDiv?.products.size).toBe(1);
      expect(survivedDiv?.products.get("Widget")).toBeInstanceOf(Product);

      // Bladeburner with corrupt City & action entries
      const bbPayload = JSON.stringify({
        ctor: "Bladeburner",
        data: {
          cities: {
            [CityName.Sector12]: { ctor: "City", data: null },
            [CityName.Aevum]: serializeObj(new City(CityName.Aevum)),
          },
          contracts: { Tracking: { ctor: "Contract", data: "bad" } },
          operations: { Investigation: { ctor: "Operation", data: 123 } },
          blackOperations: { "Operation Typhoon": { ctor: "BlackOperation", data: [] } },
        },
      });
      const revivedBb = JSON.parse(bbPayload, Reviver) as Bladeburner;
      expect(revivedBb).toBeInstanceOf(Bladeburner);
      expect(revivedBb.cities[CityName.Sector12]).toBeInstanceOf(City);
      expect(revivedBb.cities[CityName.Aevum]).toBeInstanceOf(City);

      // Gang with corrupt GangMember alongside valid member
      const validMember = new GangMember("Alpha");
      const gangPayload = JSON.stringify({
        ctor: "Gang",
        data: {
          members: [{ ctor: "GangMember", data: null }, serializeObj(validMember)],
        },
      });
      const revivedGang = JSON.parse(gangPayload, Reviver) as Gang;
      expect(revivedGang).toBeInstanceOf(Gang);
      expect(revivedGang.members).toHaveLength(1);
      expect(revivedGang.members[0].name).toBe("Alpha");

      // StaneksGift with corrupt ActiveFragment alongside valid fragment
      const validFragEnv = {
        ctor: "ActiveFragment",
        data: { x: 0, y: 0, rotation: 0, id: 0, highestCharge: 5, numCharge: 2 },
      };
      const giftPayload = JSON.stringify({
        ctor: "StaneksGift",
        data: {
          fragments: [{ ctor: "ActiveFragment", data: null }, validFragEnv],
        },
      });
      const revivedGift = JSON.parse(giftPayload, Reviver) as StaneksGift;
      expect(revivedGift).toBeInstanceOf(StaneksGift);
      expect(revivedGift.fragments).toHaveLength(1);
      expect(revivedGift.fragments[0]).toBeInstanceOf(ActiveFragment);
      expect(revivedGift.fragments[0].id).toBe(0);
    });

    test("parseAllServersSave() drops corrupt Script/TextFile/RunningScript entries and heals corrupt FileMetadata", () => {
      const home = GetServerOrThrow(SpecialServers.Home);
      home.writeToScriptFile("keep.js" as ScriptFilePath, "export async function main() {}");
      home.writeToTextFile("keep.txt" as TextFilePath, "hello");

      const homeEnv = serializeObj(home) as RawEnvelope;
      const keepScriptEnv = serializeObj(home.scripts.get("keep.js" as ScriptFilePath)) as RawEnvelope;
      keepScriptEnv.data.metadata = { ctor: "FileMetadata", data: "bad" };

      homeEnv.data.scripts = {
        ctor: "JSONMap",
        data: [
          ["keep.js", keepScriptEnv],
          ["bad.js", { ctor: "Script", data: null }],
        ],
      };
      homeEnv.data.textFiles = {
        ctor: "JSONMap",
        data: [
          ["keep.txt", serializeObj(home.textFiles.get("keep.txt" as TextFilePath))],
          ["bad.txt", { ctor: "TextFile", data: [] }],
        ],
      };
      homeEnv.data.runningScripts = [{ ctor: "RunningScript", data: 123 }];

      const servers = parseAllServersSave(JSON.stringify({ [SpecialServers.Home]: homeEnv }), true);
      expect(servers).toHaveLength(1);
      const loadedHome = servers[0];
      expect(loadedHome.scripts.size).toBe(1);
      expect(loadedHome.scripts.get("keep.js" as ScriptFilePath)).toBeInstanceOf(Script);
      expect(loadedHome.scripts.get("keep.js" as ScriptFilePath)?.metadata).toBeInstanceOf(FileMetadata);
      expect(loadedHome.textFiles.size).toBe(1);
      expect(loadedHome.textFiles.get("keep.txt" as TextFilePath)).toBeInstanceOf(TextFile);
      expect(loadedHome.savedScripts).toEqual([]);
    });
  });

  describe("3. StockMarketSave with corrupt Order and Stock entries preserves valid owned portfolio through full loadGame()", () => {
    test("owned long/short positions and valid orders survive { ctor: 'Order', data: null } and { ctor: 'Stock', data: null }", async () => {
      trackTimers();
      Player.hasWseAccount = true;
      Player.hasTixApiAccess = true;
      initStockMarket();

      const ecp = SymbolToStockMap.ECP;
      const mgcp = SymbolToStockMap.MGCP;
      ecp.playerShares = 500;
      ecp.playerAvgPx = ecp.price;
      mgcp.playerShortShares = 200;
      mgcp.playerAvgShortPx = mgcp.price;
      StockMarket.Orders.ECP = [new Order(ecp.symbol, 100, ecp.price * 2, OrderType.LimitSell, PositionType.Long)];

      const rawSave = await getSaveData(false);
      const outer = JSON.parse(await decodeSaveData(rawSave)) as RawEnvelope;
      const smObj = JSON.parse(String(outer.data.StockMarketSave)) as Record<string, unknown>;
      const ordersObj = smObj.Orders as Record<string, unknown[]>;
      ordersObj.ECP.push({ ctor: "Order", data: null }, { ctor: "Order", data: "bad" });
      smObj[LocationName.AevumAeroCorp] = { ctor: "Stock", data: null };
      smObj["CorruptUnknownStock"] = { ctor: "Stock", data: 123 };
      outer.data.StockMarketSave = JSON.stringify(smObj);

      const mutatedSave = await encodeJsonSaveString(JSON.stringify(outer), false);
      deleteStockMarket();

      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      expect(await loadGame(mutatedSave)).toBe(true);
      expect(errSpy).not.toHaveBeenCalled();

      // Valid owned positions & orders survived intact (NOT wiped by loadStockMarket(""))
      expect(SymbolToStockMap.ECP.playerShares).toBe(500);
      expect(SymbolToStockMap.MGCP.playerShortShares).toBe(200);
      expect(StockMarket.Orders.ECP).toHaveLength(1);
      expect(StockMarket.Orders.ECP[0].shares).toBe(100);
      // Corrupt canonical stock was dropped & cleanly backfilled from InitStockMetadata
      expect(StockMarket[LocationName.AevumAeroCorp]).toBeInstanceOf(Stock);
      expect(Object.hasOwn(StockMarket, "CorruptUnknownStock")).toBe(false);
    });
  });

  describe("4. Real legacy .gz saves E2E (v2.8.1, v2.8.1_SF1.1_SF10.3, v3.0.0, v3.0.1) — clean import & corrupt nested survival", () => {
    test.each(["v2.8.1.gz", "v2.8.1_SF1.1_SF10.3.gz", "v3.0.0_int_migration_bug.gz", "v3.0.1.gz"] as const)(
      "real fixture %s imports cleanly with exact finite player, sleeve, script, server, and stock values",
      async (fixtureName) => {
        trackTimers();
        jest.spyOn(console, "error").mockImplementation(() => {});
        jest.spyOn(console, "warn").mockImplementation(() => {});
        jest.spyOn(console, "info").mockImplementation(() => {});

        const rawBytes = readSaveFixtureBytes(fixtureName);
        const outer = JSON.parse(await decodeSaveData(rawBytes)) as RawEnvelope;
        const rawPlayer = (JSON.parse(String(outer.data.PlayerSave)) as RawEnvelope).data;
        const rawSkills = rawPlayer.skills as Record<string, unknown>;
        const rawServers = JSON.parse(String(outer.data.AllServersSave)) as Record<string, RawEnvelope>;
        const rawHomeScripts = (rawServers[SpecialServers.Home].data.scripts as { data: [string, unknown][] }).data.map(
          ([k]) => k,
        );
        const expectedMoney = Number(rawPlayer.money);
        const expectedHacking = Number(rawSkills.hacking);
        const expectedSleeves = Array.isArray(rawPlayer.sleeves) ? rawPlayer.sleeves.length : 0;

        expect(await loadGame(rawBytes)).toBe(true);
        Settings.SuppressLoadPopups = true;

        expect(Number.isFinite(Player.money)).toBe(true);
        expect(Player.money).toBe(expectedMoney);
        expect(Number.isFinite(Player.skills.hacking)).toBe(true);
        expect(Player.skills.hacking).toBe(expectedHacking);
        expect(Player.hasWseAccount).toBe(Boolean(rawPlayer.hasWseAccount));
        expect(Player.hasTixApiAccess).toBe(Boolean(rawPlayer.hasTixApiAccess));
        expect(Player.moneySourceA).toBeInstanceOf(MoneySourceTracker);
        expect(Player.moneySourceB).toBeInstanceOf(MoneySourceTracker);
        expect(Player.sleeves).toHaveLength(expectedSleeves);
        for (const sleeve of Player.sleeves) {
          expect(sleeve).toBeInstanceOf(Sleeve);
        }

        const loadedHome = GetServerOrThrow(SpecialServers.Home);
        for (const scriptName of rawHomeScripts) {
          expect(loadedHome.scripts.get(scriptName as ScriptFilePath)).toBeInstanceOf(Script);
        }
        const loadedHostnames = new Set(GetAllServers(true).map((s) => s.hostname));
        for (const host of Object.keys(rawServers)) {
          expect(loadedHostnames.has(host)).toBe(true);
        }
        if (Player.hasWseAccount) {
          expect(SymbolToStockMap.ECP).toBeInstanceOf(Stock);
          expect(Number.isFinite(SymbolToStockMap.ECP.price) && SymbolToStockMap.ECP.price > 0).toBe(true);
        }
      },
    );

    test("pre-v3 v2.8.1.gz survives injected non-object data in PlayerSave, AllServersSave, and owned StockMarketSave without crash or portfolio wipe", async () => {
      trackTimers();
      jest.spyOn(console, "error").mockImplementation(() => {});
      jest.spyOn(console, "warn").mockImplementation(() => {});
      jest.spyOn(console, "info").mockImplementation(() => {});

      // Seed a realistic serialized StockMarketSave with owned shares & a valid order + corrupt Stock/Order entries
      Player.hasWseAccount = true;
      Player.hasTixApiAccess = true;
      initStockMarket();
      const seededEcp = SymbolToStockMap.ECP;
      seededEcp.playerShares = 350;
      seededEcp.playerAvgPx = seededEcp.price;
      StockMarket.Orders.ECP = [
        new Order(seededEcp.symbol, 50, seededEcp.price * 2, OrderType.LimitSell, PositionType.Long),
      ];
      const smObj = JSON.parse(JSON.stringify(StockMarket, Replacer)) as Record<string, unknown>;
      (smObj.Orders as Record<string, unknown[]>).ECP.push({ ctor: "Order", data: null });
      smObj[LocationName.AevumAeroCorp] = { ctor: "Stock", data: null };
      deleteStockMarket();

      const v281Bytes = readSaveFixtureBytes("v2.8.1.gz");
      const outer = JSON.parse(await decodeSaveData(v281Bytes)) as RawEnvelope;

      const playerEnv = JSON.parse(String(outer.data.PlayerSave)) as RawEnvelope;
      playerEnv.data.hasWseAccount = true;
      playerEnv.data.hasTixApiAccess = true;
      playerEnv.data.gang = { ctor: "Gang", data: null };
      playerEnv.data.bladeburner = { ctor: "Bladeburner", data: 123 };
      playerEnv.data.moneySourceA = { ctor: "MoneySourceTracker", data: "bad" };
      outer.data.PlayerSave = JSON.stringify(playerEnv);

      const serversObj = JSON.parse(String(outer.data.AllServersSave)) as Record<string, RawEnvelope>;
      const homeEnv = serversObj[SpecialServers.Home];
      const scriptsMap = homeEnv.data.scripts as { ctor: string; data: [string, unknown][] };
      const origHomeScriptNames = scriptsMap.data.map(([k]) => k);
      expect(origHomeScriptNames.length).toBeGreaterThanOrEqual(1);
      scriptsMap.data.push(["corrupt-v281.js", { ctor: "Script", data: null }]);
      const textFilesMap = homeEnv.data.textFiles as { ctor: string; data: [string, unknown][] };
      textFilesMap.data.push(["corrupt-v281.txt", { ctor: "TextFile", data: [] }]);
      outer.data.AllServersSave = JSON.stringify(serversObj);
      outer.data.StockMarketSave = JSON.stringify(smObj);

      const mutatedBytes = await encodeJsonSaveString(JSON.stringify(outer), true);
      expect(await loadGame(mutatedBytes)).toBe(true);
      Settings.SuppressLoadPopups = true;

      expect(Player.money).toBe(1179);
      expect(Player.skills.hacking).toBe(1);
      expect(Player.gang).toBeNull();
      expect(Player.bladeburner).toBeNull();
      expect(Player.moneySourceA).toBeInstanceOf(MoneySourceTracker);

      const loadedHome = GetServerOrThrow(SpecialServers.Home);
      for (const name of origHomeScriptNames) {
        expect(loadedHome.scripts.get(name as ScriptFilePath)).toBeInstanceOf(Script);
      }
      expect(loadedHome.scripts.has("corrupt-v281.js" as ScriptFilePath)).toBe(false);
      expect(loadedHome.textFiles.has("corrupt-v281.txt" as TextFilePath)).toBe(false);

      expect(SymbolToStockMap.ECP.playerShares).toBe(350);
      expect(StockMarket.Orders.ECP).toHaveLength(1);
      expect(StockMarket.Orders.ECP[0].shares).toBe(50);
      expect(StockMarket[LocationName.AevumAeroCorp]).toBeInstanceOf(Stock);
    });

    test("v3.0.1.gz loads cleanly with valid foo.js, valid sleeve, owned stocks, and exact Player.money/skills preserved", async () => {
      trackTimers();
      jest.spyOn(console, "error").mockImplementation(() => {});
      jest.spyOn(console, "warn").mockImplementation(() => {});
      jest.spyOn(console, "info").mockImplementation(() => {});

      const v301Bytes = readSaveFixtureBytes("v3.0.1.gz");
      const outer = JSON.parse(await decodeSaveData(v301Bytes)) as RawEnvelope;

      // Inject corrupt non-object data into PlayerSave alongside a valid sleeve
      const playerEnv = JSON.parse(String(outer.data.PlayerSave)) as RawEnvelope;
      const validSleeve = new Sleeve();
      validSleeve.memory = 25;
      playerEnv.data.gang = { ctor: "Gang", data: null };
      playerEnv.data.bladeburner = { ctor: "Bladeburner", data: "bad" };
      playerEnv.data.moneySourceA = { ctor: "MoneySourceTracker", data: 123 };
      playerEnv.data.sleeves = [{ ctor: "Sleeve", data: null }, serializeObj(validSleeve)];
      outer.data.PlayerSave = JSON.stringify(playerEnv);

      // Inject corrupt Script & TextFile into home in AllServersSave alongside existing foo.js
      const serversObj = JSON.parse(String(outer.data.AllServersSave)) as Record<string, RawEnvelope>;
      const homeEnv = serversObj[SpecialServers.Home];
      const scriptsMap = homeEnv.data.scripts as { ctor: string; data: [string, unknown][] };
      expect(scriptsMap.data.some(([k]) => k === "foo.js")).toBe(true);
      scriptsMap.data.push(["corrupt.js", { ctor: "Script", data: null }]);
      const textFilesMap = homeEnv.data.textFiles as { ctor: string; data: [string, unknown][] };
      textFilesMap.data.push(["corrupt.txt", { ctor: "TextFile", data: [] }]);
      outer.data.AllServersSave = JSON.stringify(serversObj);

      // Inject corrupt Order & Stock into StockMarketSave alongside valid ECorp shares
      const smObj = JSON.parse(String(outer.data.StockMarketSave)) as Record<string, unknown>;
      const ecpEnv = smObj[LocationName.AevumECorp] as RawEnvelope;
      const origEcpShares = Number(ecpEnv.data.playerShares);
      const ordersObj = smObj.Orders as Record<string, unknown[]>;
      ordersObj.ECP = [...(ordersObj.ECP ?? []), { ctor: "Order", data: null }];
      smObj[LocationName.AevumAeroCorp] = { ctor: "Stock", data: null };
      outer.data.StockMarketSave = JSON.stringify(smObj);

      const mutatedBytes = await encodeJsonSaveString(JSON.stringify(outer), true);
      expect(await loadGame(mutatedBytes)).toBe(true);
      Settings.SuppressLoadPopups = true;

      expect(Player.money).toBe(1e100);
      expect(Player.skills.hacking).toBe(627);
      expect(Player.gang).toBeNull();
      expect(Player.bladeburner).toBeNull();
      expect(Player.moneySourceA).toBeInstanceOf(MoneySourceTracker);
      expect(Player.sleeves).toHaveLength(1);
      expect(Player.sleeves[0].memory).toBe(25);

      const loadedHome = GetServerOrThrow(SpecialServers.Home);
      expect(loadedHome.scripts.get("foo.js" as ScriptFilePath)).toBeInstanceOf(Script);
      expect(loadedHome.scripts.has("corrupt.js" as ScriptFilePath)).toBe(false);
      expect(loadedHome.textFiles.has("corrupt.txt" as TextFilePath)).toBe(false);

      expect(SymbolToStockMap.ECP.playerShares).toBe(origEcpShares);
      expect(StockMarket[LocationName.AevumAeroCorp]).toBeInstanceOf(Stock);
    });
  });

  describe("5. Top-level mandatory rejection invariants remain intact", () => {
    test("top-level non-object PlayerObject, corrupt home Server, and corrupt BitburnerSaveObject are still rejected", async () => {
      jest.spyOn(console, "error").mockImplementation(() => {});

      const validSave = await getSaveData(false);
      const baseOuter = JSON.parse(await decodeSaveData(validSave)) as RawEnvelope;

      for (const badData of NON_OBJECT_VALUES) {
        expect(() => loadPlayer(JSON.stringify({ ctor: "PlayerObject", data: badData }))).toThrow();
      }

      // Corrupt top-level PlayerSave inside loadGame()
      const badPlayerOuter = structuredClone(baseOuter);
      badPlayerOuter.data.PlayerSave = JSON.stringify({ ctor: "PlayerObject", data: null });
      const badPlayerSave = await encodeJsonSaveString(JSON.stringify(badPlayerOuter), false);
      await expect(loadGame(badPlayerSave)).rejects.toThrow();

      // Corrupt home Server inside parseAllServersSave() and loadGame()
      const badHomeServers = JSON.stringify({ [SpecialServers.Home]: { ctor: "Server", data: null } });
      expect(() => parseAllServersSave(badHomeServers, true)).toThrow();
      const badHomeOuter = structuredClone(baseOuter);
      badHomeOuter.data.AllServersSave = badHomeServers;
      const badHomeSave = await encodeJsonSaveString(JSON.stringify(badHomeOuter), false);
      await expect(loadGame(badHomeSave)).rejects.toThrow();

      // Corrupt top-level BitburnerSaveObject inside loadGame()
      const badRootSave = await encodeJsonSaveString(
        JSON.stringify({ ctor: "BitburnerSaveObject", data: null }),
        false,
      );
      await expect(loadGame(badRootSave)).rejects.toThrow();

      // Unused JSONMap import check not needed — verify JSONMap still revives valid pairs cleanly
      const mapRevived = JSON.parse(JSON.stringify(new JSONMap([["a", 1]]), Replacer), Reviver) as unknown;
      expect(mapRevived).toBeInstanceOf(JSONMap);
    });
  });
});
