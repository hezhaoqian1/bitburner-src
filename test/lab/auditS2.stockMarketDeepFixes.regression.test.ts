/**
 * Wave S2 Stock Market Deep Bug-Fix Regression Suite (B1, B2, B3).
 *
 * Reproduces and verifies 3 confirmed player-facing Stock Market bugs:
 *   B1 — `loadStockMarket()` partial-save backfill: missing `InitStockMetadata` stocks
 *        and missing `Orders[symbol]` arrays are backfilled when `hasAnyStock === true`
 *        (while preserving 0-stock uninitialized saves as `isStockMarketInitialized() === false`).
 *   B2 — `placeOrder()` & `loadStockMarket()` impossible zombie orders: rejecting orders
 *        with `shares > stock.maxShares` (or invalid `stock.maxShares <= 0`) on placement
 *        and purging existing impossible orders on save load so they cannot spam error modals
 *        every 6-second stock tick.
 *   B3 — `Stock.jsonReviver` bounds sanitization: validating and healing schema-valid corrupt
 *        numeric fields (`spreadPerc`, `playerShares`, `playerShortShares`, `playerAvgPx`,
 *        `playerAvgShortPx`, `maxShares`, `totalShares`, `cap`, `price`, `lastPrice`, `mv`,
 *        `otlkMag`, `otlkMagForecast`, `shareTxForMovement`, `shareTxUntilMovement`) using
 *        `InitStockMetadata` fallbacks (or safe defaults for unknown stocks) while keeping
 *        valid saves 100% unchanged.
 */

import { LocationName, OrderType, PositionType, StockSymbol } from "@enums";
import { Player } from "@player";
import { getStockReward } from "../../src/DarkNet/effects/cacheFiles";
import { Settings } from "../../src/Settings/Settings";
import { buyStock, sellShort, sellStock, shortStock } from "../../src/StockMarket/BuyingAndSelling";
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
import * as DialogBox from "../../src/ui/React/DialogBox";
import { Replacer, Reviver } from "../../src/utils/GenericReviver";
import { getMockedNetscriptContext, getNS, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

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

describe("Wave S2 StockMarket Bug-Fix Regression Suite (B1 Backfill, B2 Zombie Orders, B3 Stock.jsonReviver Bounds)", () => {
  let savedSettings: typeof Settings | null = null;

  beforeAll(() => {
    savedSettings = structuredClone(Settings);
    initGameEnvironment();
  });

  beforeEach(() => {
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    setupBasicTestingEnvironment();
    Player.money = 1e15;
    Player.sourceFiles.set(8, 3);
    Player.hasWseAccount = true;
    Player.hasTixApiAccess = true;
    Player.has4SData = true;
    Player.has4SDataTixApi = true;
    Settings.SuppressTIXPopup = true;
    deleteStockMarket();
    initStockMarket();
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
  });

  afterEach(() => {
    deleteStockMarket();
    jest.restoreAllMocks();
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
  });

  describe("B1 — loadStockMarket() backfills missing InitStockMetadata stocks in partial saves", () => {
    test("backfills missing OmniTek Incorporated (and multiple missing stocks + Orders) without clobbering existing positions", () => {
      const ecp = getStockOrThrow("ECP");
      ecp.changePrice(12_345);
      ecp.playerShares = 777;
      ecp.playerAvgPx = 10_000;
      expect(placeOrder(ecp, 50, 9_000, OrderType.LimitBuy, PositionType.Long)).toBe(true);

      const rawSave = parseJsonRecord(JSON.stringify(StockMarket, Replacer));
      const ordersObj = rawSave.Orders as Record<string, unknown>;

      // Remove OmniTek Incorporated, Titan Laboratories, and Microdyne Technologies (plus their Orders entries)
      const removedStocks = [
        {
          name: LocationName.VolhavenOmniTekIncorporated,
          symbol: StockSymbol[LocationName.VolhavenOmniTekIncorporated],
        },
        { name: "Titan Laboratories", symbol: StockSymbol["Titan Laboratories"] },
        { name: "Microdyne Technologies", symbol: StockSymbol["Microdyne Technologies"] },
      ] as const;

      for (const item of removedStocks) {
        Reflect.deleteProperty(rawSave, item.name);
        Reflect.deleteProperty(ordersObj, item.symbol);
      }

      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      loadStockMarket(JSON.stringify(rawSave));

      // No missing-stock console errors; market stays initialized with ALL InitStockMetadata stocks populated
      expect(errSpy).not.toHaveBeenCalled();
      expect(isStockMarketInitialized()).toBe(true);
      expect(Object.keys(SymbolToStockMap)).toHaveLength(InitStockMetadata.length);

      for (const meta of InitStockMetadata) {
        expect(StockMarket[meta.name]).toBeInstanceOf(Stock);
        expect(SymbolToStockMap[meta.symbol]).toBe(StockMarket[meta.name]);
        expect(Array.isArray(StockMarket.Orders[meta.symbol])).toBe(true);
      }

      // Existing ECorp portfolio and valid resting order must remain intact
      const loadedEcp = getStockOrThrow("ECP");
      expect(loadedEcp.price).toBe(12_345);
      expect(loadedEcp.playerShares).toBe(777);
      expect(loadedEcp.playerAvgPx).toBe(10_000);
      expect(StockMarket.Orders.ECP).toHaveLength(1);
      expect(StockMarket.Orders.ECP[0].shares).toBe(50);

      // Downstream callers (ns.stock.* and Darknet getStockReward targeting OmniTek) must work cleanly
      const ns = getNS();
      expect(ns.stock.getOrganization("OMTK")).toBe(LocationName.VolhavenOmniTekIncorporated);
      expect(ns.stock.getPrice("OMTK")).toBeGreaterThan(0);
      expect(ns.stock.getMaxShares("OMTK")).toBeGreaterThan(0);
      expect(ns.stock.buyStock("OMTK", 10)).toBeGreaterThan(0);
      expect(ns.stock.getPosition("OMTK")[0]).toBe(10);

      const stockNames = Object.keys(StockSymbol);
      const omtkIndex = stockNames.indexOf(LocationName.VolhavenOmniTekIncorporated);
      expect(omtkIndex).toBeGreaterThanOrEqual(0);
      jest.spyOn(Math, "random").mockReturnValue((omtkIndex + 0.1) / stockNames.length);
      const reward = getStockReward(1);
      expect(reward.stockSymbol).toBe("OMTK");
      expect(reward.stockShares).toBeGreaterThan(0);
    });

    test("preserves uninitialized contract: 0-stock saves NEVER backfill and leave isStockMarketInitialized() === false", () => {
      deleteStockMarket();
      const emptySaveZero = JSON.stringify(StockMarket, Replacer);

      loadStockMarket(emptySaveZero);
      expect(isStockMarketInitialized()).toBe(false);
      expect(Object.keys(SymbolToStockMap)).toHaveLength(0);
      expect(Object.hasOwn(StockMarket, LocationName.AevumECorp)).toBe(false);

      // Even if lastUpdate > 0, a 0-stock save must NOT backfill or mark market initialized
      const emptySaveWithTimestamp = JSON.stringify({
        lastUpdate: 1_700_000_000_000,
        Orders: {},
        storedCycles: 0,
        ticksUntilCycle: 10,
      });
      loadStockMarket(emptySaveWithTimestamp);
      expect(isStockMarketInitialized()).toBe(false);
      expect(Object.keys(SymbolToStockMap)).toHaveLength(0);
      expect(Object.hasOwn(StockMarket, LocationName.AevumECorp)).toBe(false);
    });
  });

  describe("B2 — placeOrder() rejects impossible orders (> maxShares) & loadStockMarket() purges zombie orders", () => {
    test("placeOrder() and ns.stock.placeOrder() reject shares > stock.maxShares across all order/position types without adding zombie orders or spamming modals", () => {
      const dialogSpy = jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
      const ecp = getStockOrThrow("ECP");
      ecp.changePrice(1000);
      const ns = getNS();
      const ctx = getMockedNetscriptContext();

      // UI / direct path (no ctx): must reject, display dialog once per rejected call, and NOT enqueue
      for (const orderType of [OrderType.LimitBuy, OrderType.StopBuy, OrderType.LimitSell, OrderType.StopSell]) {
        for (const pos of [PositionType.Long, PositionType.Short]) {
          dialogSpy.mockClear();
          expect(placeOrder(ecp, ecp.maxShares + 1, 1000, orderType, pos)).toBe(false);
          expect(dialogSpy).toHaveBeenCalledTimes(1);
        }
      }
      // Rounding past maxShares (maxShares + 0.6 rounds to maxShares + 1) must also reject
      dialogSpy.mockClear();
      expect(placeOrder(ecp, ecp.maxShares + 0.6, 1000, OrderType.LimitBuy, PositionType.Long)).toBe(false);
      expect(dialogSpy).toHaveBeenCalledTimes(1);

      // Netscript path (with ctx): logs to script context, does NOT pop dialog, returns false
      dialogSpy.mockClear();
      expect(placeOrder(ecp, ecp.maxShares + 1, 1000, OrderType.LimitBuy, PositionType.Long, ctx)).toBe(false);
      expect(dialogSpy).not.toHaveBeenCalled();
      expect(ns.stock.placeOrder("ECP", ecp.maxShares + 100, 1000, OrderType.LimitBuy, PositionType.Long)).toBe(false);
      expect(ns.stock.placeOrder("ECP", 1e15, 1000, OrderType.StopBuy, PositionType.Short)).toBe(false);
      expect(StockMarket.Orders.ECP).toHaveLength(0);
      expect(ns.stock.getOrders()).toStrictEqual({});

      // Running stock ticks with SuppressTIXPopup = false must produce 0 modal spam
      Settings.SuppressTIXPopup = false;
      dialogSpy.mockClear();
      StockMarket.lastUpdate = Date.now() - StockMarketConstants.msPerStockUpdateMin - 1000;
      StockMarket.storedCycles = 0;
      processStockPrices(30);
      expect(dialogSpy).not.toHaveBeenCalled();

      // Boundary: shares === stock.maxShares IS allowed (resting order below current price)
      expect(placeOrder(ecp, ecp.maxShares, 100, OrderType.LimitBuy, PositionType.Long)).toBe(true);
      expect(StockMarket.Orders.ECP).toHaveLength(1);
      expect(StockMarket.Orders.ECP[0].shares).toBe(ecp.maxShares);

      // Corrupted stock.maxShares (<= 0 or non-finite) must also reject placement cleanly
      for (const badMax of [0, -100, Number.NaN, Infinity]) {
        Reflect.set(ecp, "maxShares", badMax);
        expect(placeOrder(ecp, 1, 100, OrderType.LimitBuy, PositionType.Long, ctx)).toBe(false);
      }
      expect(StockMarket.Orders.ECP).toHaveLength(1);
    });

    test("loadStockMarket() purges saved zombie orders with shares > stock.maxShares while preserving valid orders", () => {
      const ecp = getStockOrThrow("ECP");
      ecp.changePrice(1000);
      const maxShares = ecp.maxShares;

      // Put one valid order and one at exact maxShares boundary
      StockMarket.Orders.ECP = [
        new Order("ECP", 50, 500, OrderType.LimitBuy, PositionType.Long),
        new Order("ECP", maxShares, 400, OrderType.LimitBuy, PositionType.Long),
      ];
      const rawSave = parseJsonRecord(JSON.stringify(StockMarket, Replacer));
      const ordersObj = rawSave.Orders as Record<string, unknown[]>;

      // Inject ctor-wrapped AND plain-JSON impossible zombie orders exceeding maxShares
      ordersObj.ECP.push(
        {
          ctor: "Order",
          data: {
            stockSymbol: "ECP",
            shares: maxShares + 1,
            price: 2000,
            type: OrderType.LimitBuy,
            pos: PositionType.Long,
          },
        },
        {
          stockSymbol: "ECP",
          shares: maxShares * 10,
          price: 2000,
          type: OrderType.StopBuy,
          pos: PositionType.Short,
        },
      );

      const dialogSpy = jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      loadStockMarket(JSON.stringify(rawSave));

      expect(errSpy).not.toHaveBeenCalled();
      expect(StockMarket.Orders.ECP).toHaveLength(2);
      expect(StockMarket.Orders.ECP.map((o) => o.shares)).toStrictEqual([50, maxShares]);

      // Subsequent ticks with SuppressTIXPopup = false must NOT spam failure modals
      Settings.SuppressTIXPopup = false;
      StockMarket.lastUpdate = Date.now() - StockMarketConstants.msPerStockUpdateMin - 1000;
      StockMarket.storedCycles = 0;
      processStockPrices(30);
      expect(dialogSpy).not.toHaveBeenCalled();
    });

    test("loadStockMarket() backfills missing OmniTek Incorporated AND purges saved impossible zombie order for OMTK in the same load", () => {
      const rawSave = parseJsonRecord(JSON.stringify(StockMarket, Replacer));
      Reflect.deleteProperty(rawSave, LocationName.VolhavenOmniTekIncorporated);
      const ordersObj = rawSave.Orders as Record<string, unknown[]>;
      ordersObj.OMTK = [
        {
          ctor: "Order",
          data: {
            stockSymbol: "OMTK",
            shares: 1e15,
            price: 500,
            type: OrderType.LimitBuy,
            pos: PositionType.Long,
          },
        },
        {
          ctor: "Order",
          data: {
            stockSymbol: "OMTK",
            shares: 25,
            price: 500,
            type: OrderType.LimitBuy,
            pos: PositionType.Long,
          },
        },
      ];

      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      loadStockMarket(JSON.stringify(rawSave));

      expect(errSpy).not.toHaveBeenCalled();
      expect(StockMarket[LocationName.VolhavenOmniTekIncorporated]).toBeInstanceOf(Stock);
      expect(SymbolToStockMap.OMTK).toBe(StockMarket[LocationName.VolhavenOmniTekIncorporated]);
      expect(StockMarket.Orders.OMTK).toHaveLength(1);
      expect(StockMarket.Orders.OMTK[0].shares).toBe(25);
    });
  });

  describe("B3 — Stock.jsonReviver sanitizes out-of-bounds corrupt numeric fields", () => {
    test("loadStockMarket() heals corrupt spreadPerc, negative shares, negative avgPx, negative mv, and non-positive price/maxShares/cap so trading & Netscript remain functional", () => {
      const rawSave = parseJsonRecord(JSON.stringify(StockMarket, Replacer));
      const ecpEnvelope = rawSave[LocationName.AevumECorp] as Record<string, unknown>;
      const ecpData = ecpEnvelope.data as Record<string, unknown>;

      // Corrupt every dangerous numeric invariant with schema-valid numbers
      ecpData.spreadPerc = 150;
      ecpData.playerShares = -500;
      ecpData.playerShortShares = -250;
      ecpData.playerAvgPx = -1000;
      ecpData.playerAvgShortPx = -2000;
      ecpData.maxShares = -100;
      ecpData.totalShares = 0;
      ecpData.cap = -50;
      ecpData.price = -10;
      ecpData.lastPrice = 0;
      ecpData.mv = -3.5;
      ecpData.otlkMag = 250;
      ecpData.otlkMagForecast = -40;
      ecpData.shareTxForMovement = 0;
      ecpData.shareTxUntilMovement = -999;

      // Also test plain JSON (without ctor) with spreadPerc = 100 and negative spreadPerc
      const mgcpEnvelope = rawSave[LocationName.Sector12MegaCorp] as Record<string, unknown>;
      const mgcpData = { ...(mgcpEnvelope.data as Record<string, unknown>) };
      mgcpData.spreadPerc = 100;
      mgcpData.mv = -0.5;
      mgcpData.playerShares = -10;
      rawSave[LocationName.Sector12MegaCorp] = mgcpData;

      const bldEnvelope = rawSave[LocationName.Sector12BladeIndustries] as Record<string, unknown>;
      const bldData = bldEnvelope.data as Record<string, unknown>;
      bldData.spreadPerc = -25;
      bldData.shareTxUntilMovement = 999_999_999;

      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      loadStockMarket(JSON.stringify(rawSave));

      expect(errSpy).not.toHaveBeenCalled();

      const loadedEcp = getStockOrThrow("ECP");
      expect(loadedEcp.price).toBeGreaterThan(0);
      expect(Number.isFinite(loadedEcp.price)).toBe(true);
      expect(loadedEcp.lastPrice).toBeGreaterThan(0);
      expect(loadedEcp.maxShares).toBeGreaterThan(0);
      expect(loadedEcp.totalShares).toBeGreaterThan(0);
      expect(loadedEcp.cap).toBeGreaterThan(0);
      expect(loadedEcp.mv).toBeGreaterThanOrEqual(0);
      expect(loadedEcp.spreadPerc).toBeGreaterThanOrEqual(0);
      expect(loadedEcp.spreadPerc).toBeLessThan(100);
      expect(loadedEcp.getBidPrice()).toBeGreaterThan(0);
      expect(loadedEcp.getAskPrice()).toBeGreaterThanOrEqual(loadedEcp.getBidPrice());
      expect(loadedEcp.playerShares).toBe(0);
      expect(loadedEcp.playerShortShares).toBe(0);
      expect(loadedEcp.playerAvgPx).toBe(0);
      expect(loadedEcp.playerAvgShortPx).toBe(0);
      expect(loadedEcp.otlkMag).toBeGreaterThanOrEqual(0);
      expect(loadedEcp.otlkMag).toBeLessThanOrEqual(50);
      expect(loadedEcp.otlkMagForecast).toBeGreaterThanOrEqual(0);
      expect(loadedEcp.otlkMagForecast).toBeLessThanOrEqual(100);
      expect(loadedEcp.shareTxForMovement).toBeGreaterThan(0);
      expect(loadedEcp.shareTxUntilMovement).toBeGreaterThanOrEqual(0);
      expect(loadedEcp.shareTxUntilMovement).toBeLessThanOrEqual(loadedEcp.shareTxForMovement);

      // Trading & Netscript API must be completely unlocked (not bricked!)
      const ns = getNS();
      expect(ns.stock.getVolatility("ECP")).toBeGreaterThanOrEqual(0);
      expect(ns.stock.getForecast("ECP")).toBeGreaterThanOrEqual(0);
      expect(ns.stock.getForecast("ECP")).toBeLessThanOrEqual(1);
      expect(buyStock(loadedEcp, 10, null, { suppressDialog: true })).toBe(true);
      expect(sellStock(loadedEcp, 10, null, { suppressDialog: true })).toBe(true);
      expect(shortStock(loadedEcp, 10, null, { suppressDialog: true })).toBe(true);
      expect(sellShort(loadedEcp, 10, null, { suppressDialog: true })).toBe(true);

      // Plain JSON MegaCorp (spreadPerc=100, mv=-0.5, playerShares=-10) must also be healed and tradeable
      const loadedMgcp = getStockOrThrow("MGCP");
      expect(loadedMgcp.spreadPerc).toBeGreaterThanOrEqual(0);
      expect(loadedMgcp.spreadPerc).toBeLessThan(100);
      expect(loadedMgcp.getBidPrice()).toBeGreaterThan(0);
      expect(loadedMgcp.mv).toBeGreaterThanOrEqual(0);
      expect(loadedMgcp.playerShares).toBe(0);
      expect(buyStock(loadedMgcp, 5, null, { suppressDialog: true })).toBe(true);
      expect(sellStock(loadedMgcp, 5, null, { suppressDialog: true })).toBe(true);

      // Negative spreadPerc & over-limit shareTxUntilMovement on Blade Industries must also be healed
      const loadedBld = getStockOrThrow("BLD");
      expect(loadedBld.spreadPerc).toBeGreaterThanOrEqual(0);
      expect(loadedBld.spreadPerc).toBeLessThan(100);
      expect(loadedBld.getAskPrice()).toBeGreaterThanOrEqual(loadedBld.getBidPrice());
      expect(loadedBld.shareTxUntilMovement).toBeLessThanOrEqual(loadedBld.shareTxForMovement);
    });

    test("direct Stock.jsonReviver sanitizes unknown custom stocks and preserves valid boundary values (spreadPerc=0, mv=0, otlkMag=0)", () => {
      // Unknown custom stock with corrupt fields -> falls back cleanly to safe finite defaults
      const corruptCustom: unknown = JSON.parse(
        JSON.stringify({
          ctor: "Stock",
          data: {
            name: "UnknownCustomCorp",
            symbol: "UNKC",
            price: -5,
            lastPrice: 0,
            playerShares: -10,
            playerAvgPx: -20,
            playerShortShares: -30,
            playerAvgShortPx: -40,
            mv: -1,
            b: true,
            otlkMag: -20,
            otlkMagForecast: 150,
            cap: 0,
            spreadPerc: 100,
            shareTxForMovement: -5,
            shareTxUntilMovement: -1,
            totalShares: -10,
            maxShares: 0,
          },
        }),
        Reviver,
      );
      expect(corruptCustom).toBeInstanceOf(Stock);
      if (corruptCustom instanceof Stock) {
        expect(corruptCustom.price).toBeGreaterThan(0);
        expect(corruptCustom.lastPrice).toBeGreaterThan(0);
        expect(corruptCustom.maxShares).toBeGreaterThan(0);
        expect(corruptCustom.totalShares).toBeGreaterThan(0);
        expect(corruptCustom.cap).toBeGreaterThan(0);
        expect(corruptCustom.mv).toBe(0);
        expect(corruptCustom.spreadPerc).toBeGreaterThanOrEqual(0);
        expect(corruptCustom.spreadPerc).toBeLessThan(100);
        expect(corruptCustom.getBidPrice()).toBeGreaterThan(0);
        expect(corruptCustom.playerShares).toBe(0);
        expect(corruptCustom.playerAvgPx).toBe(0);
        expect(corruptCustom.playerShortShares).toBe(0);
        expect(corruptCustom.playerAvgShortPx).toBe(0);
        // Negative otlkMag=-20 with b=true normalizes to b=false, otlkMag=20 (preserving forecast=30)
        expect(corruptCustom.b).toBe(false);
        expect(corruptCustom.otlkMag).toBe(20);
        expect(corruptCustom.getAbsoluteForecast()).toBe(30);
        expect(corruptCustom.otlkMagForecast).toBe(100);
        expect(corruptCustom.shareTxForMovement).toBeGreaterThan(0);
        expect(corruptCustom.shareTxUntilMovement).toBeGreaterThanOrEqual(0);
        expect(corruptCustom.shareTxUntilMovement).toBeLessThanOrEqual(corruptCustom.shareTxForMovement);
      }

      // Valid boundary values (spreadPerc=0, mv=0, otlkMag=0, shareTxUntilMovement=0, playerAvgPx=0) stay untouched
      const validBoundary: unknown = JSON.parse(
        JSON.stringify({
          ctor: "Stock",
          data: {
            name: "ECorp",
            symbol: "ECP",
            price: 1234.5,
            lastPrice: 1200,
            playerShares: 15,
            playerAvgPx: 0,
            playerShortShares: 0,
            playerAvgShortPx: 0,
            mv: 0,
            b: false,
            otlkMag: 0,
            otlkMagForecast: 0,
            cap: 500_000,
            spreadPerc: 0,
            shareTxForMovement: 50_000,
            shareTxUntilMovement: 0,
            totalShares: 100_000_000,
            maxShares: 20_000_000,
          },
        }),
        Reviver,
      );
      expect(validBoundary).toBeInstanceOf(Stock);
      if (validBoundary instanceof Stock) {
        expect(validBoundary.price).toBe(1234.5);
        expect(validBoundary.lastPrice).toBe(1200);
        expect(validBoundary.playerShares).toBe(15);
        expect(validBoundary.playerAvgPx).toBe(0);
        expect(validBoundary.mv).toBe(0);
        expect(validBoundary.b).toBe(false);
        expect(validBoundary.otlkMag).toBe(0);
        expect(validBoundary.otlkMagForecast).toBe(0);
        expect(validBoundary.spreadPerc).toBe(0);
        expect(validBoundary.shareTxForMovement).toBe(50_000);
        expect(validBoundary.shareTxUntilMovement).toBe(0);
        expect(validBoundary.maxShares).toBe(20_000_000);
      }

      // Symbol-based InitStockMetadata fallback when name is unknown, plus lastPrice fallback to valid price
      const symbolMatched = Stock.jsonReviver({
        ctor: "Stock",
        data: {
          name: "RenamedECorp",
          symbol: "ECP",
          price: 15_000,
          lastPrice: -50,
          playerShares: 0,
          playerAvgPx: 0,
          playerShortShares: 0,
          playerAvgShortPx: 0,
          mv: -1,
          b: true,
          otlkMag: 10,
          otlkMagForecast: 60,
          cap: -1,
          spreadPerc: 99.999,
          shareTxForMovement: -1,
          shareTxUntilMovement: -1,
          totalShares: -1,
          maxShares: -1,
        },
      });
      expect(symbolMatched.price).toBe(15_000);
      expect(symbolMatched.lastPrice).toBe(15_000);
      expect(symbolMatched.mv).toBeGreaterThan(0);
      expect(symbolMatched.spreadPerc).toBeGreaterThan(0);
      expect(symbolMatched.spreadPerc).toBeLessThan(100);
      expect(symbolMatched.maxShares).toBeGreaterThan(1e5);
      expect(symbolMatched.totalShares).toBeGreaterThanOrEqual(symbolMatched.maxShares);
      expect(symbolMatched.cap).toBeGreaterThan(0);
      expect(symbolMatched.shareTxForMovement).toBeGreaterThan(0);
      expect(symbolMatched.shareTxUntilMovement).toBe(symbolMatched.shareTxForMovement);
    });
  });
});
