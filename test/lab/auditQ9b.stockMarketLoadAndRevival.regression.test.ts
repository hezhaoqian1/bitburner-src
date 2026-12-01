/**
 * Wave Q9-B (Q9-3) — Stock Market Load & Reviver Regression Suite.
 *
 * Reproduces and verifies two coupled P0 bugs in `loadStockMarket()` (`src/StockMarket/StockMarket.ts`):
 *   1. `lastUpdate <= 0` (or `null` / non-finite) alongside valid stocks caused `isStockMarketInitialized()`
 *      to return `false`, making `SaveObject.loadGame()` wipe the player's entire portfolio/orders via
 *      `initStockMarket()`, or leaving `SymbolToStockMap = {}` permanently broken on direct `loadStockMarket()`.
 *   2. Running `JsonSchemaValidator.StockMarket` BEFORE reviving plain-object `Stock` and `Order` entries
 *      caused any unwrapped `Stock` with healable `null`/missing fields or any single corrupt/unwrapped `Order`
 *      entry to fail schema validation and wipe the entire Stock Market.
 */

import { LocationName, OrderType, PositionType } from "@enums";
import { Player } from "@player";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { resetIndustryResearchTrees } from "../../src/Corporation/data/IndustryData";
import { staneksGift } from "../../src/CotMG/Helper";
import { resetGangs } from "../../src/Gang/AllGangs";
import { recentScripts } from "../../src/Netscript/RecentScripts";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { NetscriptPorts } from "../../src/NetscriptPort";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { getSaveData, loadGame } from "../../src/SaveObject";
import { GetAllServers } from "../../src/Server/AllServers";
import { Settings } from "../../src/Settings/Settings";
import { Order } from "../../src/StockMarket/Order";
import { Stock } from "../../src/StockMarket/Stock";
import {
  StockMarket,
  SymbolToStockMap,
  deleteStockMarket,
  initStockMarket,
  isStockMarketInitialized,
  loadStockMarket,
  placeOrder,
  processStockPrices,
} from "../../src/StockMarket/StockMarket";
import { StockMarketConstants } from "../../src/StockMarket/data/Constants";
import { InitStockMetadata } from "../../src/StockMarket/data/InitStockMetadata";
import * as db from "../../src/db";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import { FormatsNeedToChange } from "../../src/ui/formatNumber";
import { Replacer } from "../../src/utils/GenericReviver";
import { decodeSaveData, encodeJsonSaveString } from "../../src/utils/SaveDataUtils";
import { fixDoImportIssue, getNS, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function parseJsonRecord(json: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(json);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("Expected JSON object");
  }
  return parsed as Record<string, unknown>;
}

function getStockOrThrow(symbol: string): Stock {
  const stock = SymbolToStockMap[symbol];
  if (!(stock instanceof Stock)) {
    throw new Error(`Stock '${symbol}' not found in SymbolToStockMap`);
  }
  return stock;
}

describe("Wave Q9-B (Q9-3) — StockMarket loadStockMarket() lastUpdate healing & pre-validation Stock/Order revival", () => {
  let savedSettings: typeof Settings | null = null;

  beforeAll(() => {
    savedSettings = structuredClone(Settings);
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
    Player.money = 1e15;
    Player.sourceFiles.set(8, 3);
    Player.hasWseAccount = true;
    Player.hasTixApiAccess = true;
    Player.has4SData = true;
    Player.has4SDataTixApi = true;
    Settings.SuppressLoadPopups = true;
    Settings.SuppressSavedGameToast = true;
    Settings.SuppressErrorModals = true;
    Settings.SuppressTIXPopup = true;
    initStockMarket();
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    jest.spyOn(SnackbarEvents, "emit").mockImplementation(() => {});
    jest.spyOn(db, "save").mockResolvedValue(undefined);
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
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
  });

  describe("1. lastUpdate <= 0 or non-finite with valid stocks preserves portfolio, orders & SymbolToStockMap", () => {
    test.each([0, -1, null])(
      "direct loadStockMarket() with lastUpdate=%p heals timestamp/cycles, populates SymbolToStockMap, and preserves portfolio even without WSE/TIX access",
      (badLastUpdate) => {
        const ecp = getStockOrThrow("ECP");
        ecp.changePrice(12_000);
        ecp.playerShares = 450;
        ecp.playerAvgPx = 9_500;
        ecp.playerShortShares = 125;
        ecp.playerAvgShortPx = 11_200;
        expect(placeOrder(ecp, 60, 8_000, OrderType.LimitBuy, PositionType.Long)).toBe(true);

        const rawSave = parseJsonRecord(JSON.stringify(StockMarket, Replacer));
        rawSave.lastUpdate = badLastUpdate;
        rawSave.storedCycles = -15;
        rawSave.ticksUntilCycle = -5;

        // Even when player has NO WSE/TIX access yet, loading a save with stocks must keep SymbolToStockMap populated
        Player.hasWseAccount = false;
        Player.hasTixApiAccess = false;

        const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
        loadStockMarket(JSON.stringify(rawSave));

        expect(errSpy).not.toHaveBeenCalled();
        expect(isStockMarketInitialized()).toBe(true);
        expect(StockMarket.lastUpdate).toBeGreaterThan(0);
        expect(Number.isFinite(StockMarket.storedCycles)).toBe(true);
        expect(StockMarket.storedCycles).toBeGreaterThanOrEqual(0);
        expect(Number.isFinite(StockMarket.ticksUntilCycle)).toBe(true);
        expect(StockMarket.ticksUntilCycle).toBeGreaterThanOrEqual(0);
        expect(Object.keys(SymbolToStockMap)).toHaveLength(InitStockMetadata.length);

        const loadedEcp = getStockOrThrow("ECP");
        expect(loadedEcp.playerShares).toBe(450);
        expect(loadedEcp.playerAvgPx).toBe(9_500);
        expect(loadedEcp.playerShortShares).toBe(125);
        expect(loadedEcp.playerAvgShortPx).toBe(11_200);
        expect(StockMarket.Orders.ECP).toHaveLength(1);
        expect(StockMarket.Orders.ECP[0]).toBeInstanceOf(Order);
        expect(StockMarket.Orders.ECP[0].shares).toBe(60);
      },
    );

    test.each([0, -1])(
      "full loadGame() with WSE/TIX enabled and StockMarketSave lastUpdate=%p does NOT wipe portfolio or orders",
      async (badLastUpdate) => {
        const ecp = getStockOrThrow("ECP");
        ecp.changePrice(15_000);
        ecp.playerShares = 888;
        ecp.playerAvgPx = 11_111;
        expect(placeOrder(ecp, 75, 10_000, OrderType.LimitBuy, PositionType.Long)).toBe(true);

        const rawFullSave = parseJsonRecord(await decodeSaveData(await getSaveData(true)));
        const saveData = rawFullSave.data as Record<string, unknown>;
        const stockMarketSave = parseJsonRecord(saveData.StockMarketSave as string);
        stockMarketSave.lastUpdate = badLastUpdate;
        saveData.StockMarketSave = JSON.stringify(stockMarketSave);

        const encoded = await encodeJsonSaveString(JSON.stringify(rawFullSave));
        const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
        expect(await loadGame(encoded)).toBe(true);

        expect(errSpy).not.toHaveBeenCalled();
        expect(isStockMarketInitialized()).toBe(true);
        expect(StockMarket.lastUpdate).toBeGreaterThan(0);
        expect(Object.keys(SymbolToStockMap)).toHaveLength(InitStockMetadata.length);

        const loadedEcp = getStockOrThrow("ECP");
        expect(loadedEcp.playerShares).toBe(888);
        expect(loadedEcp.playerAvgPx).toBe(11_111);
        expect(StockMarket.Orders.ECP).toHaveLength(1);
        expect(StockMarket.Orders.ECP[0].shares).toBe(75);
      },
    );

    test("empty default stock market (lastUpdate: 0 or -1, no stocks) stays uninitialized with empty SymbolToStockMap", () => {
      for (const emptyLastUpdate of [0, -1]) {
        const emptySave = JSON.stringify({
          lastUpdate: emptyLastUpdate,
          Orders: {},
          storedCycles: 0,
          ticksUntilCycle: 0,
        });
        const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
        loadStockMarket(emptySave);
        expect(errSpy).not.toHaveBeenCalled();
        expect(isStockMarketInitialized()).toBe(false);
        expect(Object.keys(SymbolToStockMap)).toHaveLength(0);
        expect(Object.hasOwn(StockMarket, LocationName.AevumECorp)).toBe(false);
        errSpy.mockRestore();
      }
    });
  });

  describe("2. Pre-validation plain-object Stock revival heals null/missing fields without wiping the market", () => {
    test("unwrapped plain-object Stock with playerAvgPx: null, priceHistory: null, and missing otlkMagForecast is healed and preserved", () => {
      const ecp = getStockOrThrow("ECP");
      ecp.changePrice(20_000);
      ecp.playerShares = 250;
      ecp.playerAvgPx = 15_000;

      const mgcp = getStockOrThrow("MGCP");
      mgcp.changePrice(8_000);
      mgcp.playerShares = 120;
      mgcp.playerAvgPx = 4_500;

      const rawSave = parseJsonRecord(JSON.stringify(StockMarket, Replacer));

      // Unwrap ECorp into a plain object (no ctor: "Stock") with Infinity-serialized null & missing otlkMagForecast
      const ecpEnvelope = rawSave[LocationName.AevumECorp] as Record<string, unknown>;
      const plainEcp: Record<string, unknown> = { ...(ecpEnvelope.data as Record<string, unknown>) };
      plainEcp.playerAvgPx = null;
      plainEcp.priceHistory = null;
      Reflect.deleteProperty(plainEcp, "otlkMagForecast");
      rawSave[LocationName.AevumECorp] = plainEcp;

      // Unwrap MegaCorp into a plain object with null spreadPerc & mv (simulating serialized NaN/Infinity)
      const mgcpEnvelope = rawSave[LocationName.Sector12MegaCorp] as Record<string, unknown>;
      const plainMgcp: Record<string, unknown> = { ...(mgcpEnvelope.data as Record<string, unknown>) };
      plainMgcp.spreadPerc = null;
      plainMgcp.mv = null;
      rawSave[LocationName.Sector12MegaCorp] = plainMgcp;

      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      loadStockMarket(JSON.stringify(rawSave));

      expect(errSpy).not.toHaveBeenCalled();
      expect(isStockMarketInitialized()).toBe(true);

      const loadedEcp = getStockOrThrow("ECP");
      expect(loadedEcp).toBeInstanceOf(Stock);
      expect(loadedEcp.playerShares).toBe(250);
      expect(loadedEcp.playerAvgPx).toBe(0);
      expect(loadedEcp.priceHistory).toStrictEqual([]);
      expect(Number.isFinite(loadedEcp.otlkMagForecast)).toBe(true);
      expect(loadedEcp.otlkMagForecast).toBeGreaterThanOrEqual(0);
      expect(loadedEcp.otlkMagForecast).toBeLessThanOrEqual(100);

      const loadedMgcp = getStockOrThrow("MGCP");
      expect(loadedMgcp).toBeInstanceOf(Stock);
      expect(loadedMgcp.playerShares).toBe(120);
      expect(loadedMgcp.playerAvgPx).toBe(4_500);
      expect(Number.isFinite(loadedMgcp.spreadPerc)).toBe(true);
      expect(loadedMgcp.spreadPerc).toBeGreaterThanOrEqual(0);
      expect(loadedMgcp.spreadPerc).toBeLessThan(100);
      expect(Number.isFinite(loadedMgcp.mv)).toBe(true);
      expect(loadedMgcp.mv).toBeGreaterThanOrEqual(0);

      // Market remains completely usable via Netscript and ticks
      const ns = getNS();
      expect(ns.stock.getPosition("ECP")).toStrictEqual([250, 0, 0, 0]);
      expect(ns.stock.getPosition("MGCP")).toStrictEqual([120, 4_500, 0, 0]);
      StockMarket.lastUpdate = Date.now() - StockMarketConstants.msPerStockUpdateMin - 1000;
      StockMarket.storedCycles = 0;
      expect(() => processStockPrices(30)).not.toThrow();
    });
  });

  describe("3. Pre-validation Order revival preserves valid & unwrapped orders while dropping corrupt entries", () => {
    test("single corrupt or unwrapped Order in Orders[sym] does NOT wipe StockMarket; valid orders survive as instanceof Order", () => {
      const ecp = getStockOrThrow("ECP");
      ecp.changePrice(10_000);
      ecp.playerShares = 333;
      ecp.playerAvgPx = 7_777;
      expect(placeOrder(ecp, 50, 5_000, OrderType.LimitBuy, PositionType.Long)).toBe(true);

      const rawSave = parseJsonRecord(JSON.stringify(StockMarket, Replacer));
      const ordersObj = rawSave.Orders as Record<string, unknown[]>;

      // Mix valid unwrapped plain-object order + corrupt plain-object orders + primitive garbage + cross-symbol mismatch
      ordersObj.ECP.push(
        {
          stockSymbol: "ECP",
          shares: 30,
          price: 4_500,
          type: OrderType.LimitBuy,
          pos: PositionType.Long,
        },
        {
          stockSymbol: "ECP",
          shares: 20,
          price: 4_000,
          type: "BogusOrderType",
          pos: PositionType.Long,
        },
        {
          stockSymbol: "ECP",
          shares: "not-a-number",
          price: 4_000,
          type: OrderType.LimitBuy,
          pos: PositionType.Long,
        },
        {
          stockSymbol: "ECP",
          shares: 15,
          price: null,
          type: OrderType.LimitBuy,
          pos: PositionType.Long,
        },
        {
          stockSymbol: "ECP",
          shares: 15,
          price: 4_000,
          type: OrderType.LimitBuy,
        },
        null,
        "corrupt-entry",
        42,
        {
          stockSymbol: "MGCP",
          shares: 10,
          price: 4_000,
          type: OrderType.LimitBuy,
          pos: PositionType.Long,
        },
      );

      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      loadStockMarket(JSON.stringify(rawSave));

      expect(errSpy).not.toHaveBeenCalled();
      expect(isStockMarketInitialized()).toBe(true);

      const loadedEcp = getStockOrThrow("ECP");
      expect(loadedEcp.playerShares).toBe(333);
      expect(loadedEcp.playerAvgPx).toBe(7_777);

      expect(StockMarket.Orders.ECP).toHaveLength(2);
      expect(StockMarket.Orders.ECP[0]).toBeInstanceOf(Order);
      expect(StockMarket.Orders.ECP[1]).toBeInstanceOf(Order);
      expect(StockMarket.Orders.ECP.map((o) => ({ shares: o.shares, price: o.price }))).toStrictEqual([
        { shares: 50, price: 5_000 },
        { shares: 30, price: 4_500 },
      ]);
    });

    test("enforces maxShares caps against canonical InitStockMetadata stocks even with duplicate-symbol trailing keys or empty-name plain stocks", () => {
      const ecp = getStockOrThrow("ECP");
      const canonicalMax = ecp.maxShares;

      // Case A1: trailing duplicate-symbol key with smaller maxShares must NOT delete valid canonical ECP order
      const rawSmallDup = parseJsonRecord(JSON.stringify(StockMarket, Replacer));
      const ecpEnvelope = rawSmallDup[LocationName.AevumECorp] as { ctor: string; data: Record<string, unknown> };
      rawSmallDup.ZOldECorp = {
        ctor: "Stock",
        data: { ...ecpEnvelope.data, name: "ZOldECorp", symbol: "ECP", maxShares: 100 },
      };
      (rawSmallDup.Orders as Record<string, unknown[]>).ECP = [
        {
          ctor: "Order",
          data: { stockSymbol: "ECP", shares: 500, price: 5_000, type: OrderType.LimitBuy, pos: PositionType.Long },
        },
        {
          ctor: "Order",
          data: {
            stockSymbol: "ECP",
            shares: canonicalMax + 500,
            price: 5_000,
            type: OrderType.LimitBuy,
            pos: PositionType.Long,
          },
        },
      ];

      loadStockMarket(JSON.stringify(rawSmallDup));
      expect(StockMarket.Orders.ECP.map((o) => o.shares)).toStrictEqual([500]);

      // Case A2: trailing duplicate-symbol key with huge maxShares must NOT allow zombie order past canonical maxShares
      initStockMarket();
      const rawHugeDup = parseJsonRecord(JSON.stringify(StockMarket, Replacer));
      const ecpEnv2 = rawHugeDup[LocationName.AevumECorp] as { ctor: string; data: Record<string, unknown> };
      const canonicalMax2 = (ecpEnv2.data.maxShares as number) || canonicalMax;
      rawHugeDup.ZOldECorp = {
        ctor: "Stock",
        data: { ...ecpEnv2.data, name: "ZOldECorp", symbol: "ECP", maxShares: 1e15 },
      };
      (rawHugeDup.Orders as Record<string, unknown[]>).ECP = [
        {
          ctor: "Order",
          data: { stockSymbol: "ECP", shares: 250, price: 5_000, type: OrderType.LimitBuy, pos: PositionType.Long },
        },
        {
          ctor: "Order",
          data: {
            stockSymbol: "ECP",
            shares: canonicalMax2 + 10_000,
            price: 5_000,
            type: OrderType.LimitBuy,
            pos: PositionType.Long,
          },
        },
      ];

      loadStockMarket(JSON.stringify(rawHugeDup));
      expect(StockMarket.Orders.ECP.map((o) => o.shares)).toStrictEqual([250]);

      // Case B: unwrapped plain-object ECorp with empty name ("") revived post-validation must still purge zombie orders
      initStockMarket();
      const rawEmptyName = parseJsonRecord(JSON.stringify(StockMarket, Replacer));
      const ecpEnv3 = rawEmptyName[LocationName.AevumECorp] as { ctor: string; data: Record<string, unknown> };
      rawEmptyName[LocationName.AevumECorp] = {
        ...ecpEnv3.data,
        name: "",
        symbol: "ECP",
        maxShares: 1_000,
      };
      (rawEmptyName.Orders as Record<string, unknown[]>).ECP = [
        { stockSymbol: "ECP", shares: 500, price: 5_000, type: OrderType.LimitBuy, pos: PositionType.Long },
        { stockSymbol: "ECP", shares: 1e12, price: 5_000, type: OrderType.LimitBuy, pos: PositionType.Long },
      ];

      loadStockMarket(JSON.stringify(rawEmptyName));
      expect(StockMarket.Orders.ECP.map((o) => o.shares)).toStrictEqual([500]);
    });
  });

  describe("4. Truly corrupt top-level/structural StockMarket payloads still safely reset", () => {
    test("rejects non-object root, Orders: [], ECorp: [], unexpected string prop, empty garbage object, and missing/wrong-type lastUpdate", () => {
      const ecp = getStockOrThrow("ECP");
      ecp.playerShares = 999;
      const validBaseJson = JSON.stringify(StockMarket, Replacer);

      const makeMutated = (mutate: (obj: Record<string, unknown>) => void): string => {
        const obj = parseJsonRecord(validBaseJson);
        mutate(obj);
        return JSON.stringify(obj);
      };

      const invalidPayloads: string[] = [
        "null",
        "[]",
        "123",
        '"bad-string"',
        makeMutated((o) => {
          o.Orders = [];
        }),
        makeMutated((o) => {
          o[LocationName.AevumECorp] = [];
        }),
        makeMutated((o) => {
          o.test = "";
        }),
        makeMutated((o) => {
          o.garbage = {};
        }),
        makeMutated((o) => {
          Reflect.deleteProperty(o, "lastUpdate");
        }),
        makeMutated((o) => {
          o.lastUpdate = "not-a-number";
        }),
      ];

      jest.useFakeTimers();
      for (const payload of invalidPayloads) {
        // Seed owned shares before each corrupt load so we prove corrupt payload resets cleanly!
        initStockMarket();
        getStockOrThrow("ECP").playerShares = 999;

        const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
        expect(() => loadStockMarket(payload)).not.toThrow();
        expect(errSpy).toHaveBeenCalled();
        // Because WSE/TIX is enabled, reset re-initializes a fresh StockMarket with 0 shares
        expect(isStockMarketInitialized()).toBe(true);
        expect(getStockOrThrow("ECP").playerShares).toBe(0);
        errSpy.mockRestore();
      }
      jest.clearAllTimers();
    });
  });
});
