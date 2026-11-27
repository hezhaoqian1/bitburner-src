import { CompanyName, OrderType, PositionType } from "@enums";
import { Player } from "@player";
import { Companies } from "../../src/Company/Companies";
import { Server } from "../../src/Server/Server";
import { Settings } from "../../src/Settings/Settings";
import { buyStock, sellShort, sellStock, shortStock } from "../../src/StockMarket/BuyingAndSelling";
import type { IOrderBook } from "../../src/StockMarket/IOrderBook";
import { Order } from "../../src/StockMarket/Order";
import { processOrders } from "../../src/StockMarket/OrderProcessing";
import {
  forecastForecastChangeFromCompanyWork,
  forecastForecastChangeFromHack,
  influenceStockThroughCompanyWork,
  influenceStockThroughServerGrow,
  influenceStockThroughServerHack,
} from "../../src/StockMarket/PlayerInfluencing";
import { Stock } from "../../src/StockMarket/Stock";
import {
  StockMarket,
  StockMarketPromise,
  SymbolToStockMap,
  cancelOrder,
  deleteStockMarket,
  initStockMarket,
  loadStockMarket,
  placeOrder,
  processStockPrices,
} from "../../src/StockMarket/StockMarket";
import {
  calculateBuyMaxAmount,
  getBuyTransactionCost,
  getSellTransactionGain,
  processTransactionForecastMovement,
} from "../../src/StockMarket/StockMarketHelpers";
import { StockMarketConstants } from "../../src/StockMarket/data/Constants";
import { Replacer } from "../../src/utils/GenericReviver";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

function getStockOrThrow(symbol: string): Stock {
  const stock = SymbolToStockMap[symbol];
  if (!(stock instanceof Stock)) {
    throw new Error(`Stock '${symbol}' not found in SymbolToStockMap`);
  }
  return stock;
}

function getProcessRefs() {
  return {
    stockMarket: StockMarket,
    symbolToStockMap: SymbolToStockMap,
  };
}

describe("StockMarket Regression & Numeric Safety Suite (PR #1)", () => {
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
    Player.hasWseAccount = true;
    Player.hasTixApiAccess = true;
    Player.money = 1e12;
    Settings.SuppressTIXPopup = true;
    initStockMarket();
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
  });

  describe("1. Multi-order FIFO execution on a single tick (OrderProcessing)", () => {
    test("executes 4 matching Long LimitBuy orders in exact FIFO order when all trigger on the same price move", () => {
      const ecp = getStockOrThrow("ECP");
      ecp.changePrice(1000);

      // Place 4 Long LimitBuy orders below current price (none execute immediately)
      expect(placeOrder(ecp, 10, 500, OrderType.LimitBuy, PositionType.Long)).toBe(true);
      expect(placeOrder(ecp, 20, 480, OrderType.LimitBuy, PositionType.Long)).toBe(true);
      expect(placeOrder(ecp, 30, 460, OrderType.LimitBuy, PositionType.Long)).toBe(true);
      expect(placeOrder(ecp, 40, 440, OrderType.LimitBuy, PositionType.Long)).toBe(true);
      expect(StockMarket.Orders.ECP).toHaveLength(4);

      // Drop price below all 4 limit prices and process once
      ecp.changePrice(400);
      processOrders(ecp, OrderType.LimitBuy, PositionType.Long, getProcessRefs());

      // All 4 must have filled (no skipped index from splice)
      expect(StockMarket.Orders.ECP).toHaveLength(0);
      expect(ecp.playerShares).toBe(10 + 20 + 30 + 40);
      expect(Number.isFinite(ecp.playerAvgPx)).toBe(true);
      expect(ecp.playerAvgPx).toBeGreaterThan(0);
    });

    test("preserves strict FIFO execution when funds run out mid-queue", () => {
      const ecp = getStockOrThrow("ECP");
      ecp.changePrice(1000);

      expect(placeOrder(ecp, 10, 500, OrderType.LimitBuy, PositionType.Long)).toBe(true);
      expect(placeOrder(ecp, 20, 490, OrderType.LimitBuy, PositionType.Long)).toBe(true);
      expect(placeOrder(ecp, 30, 480, OrderType.LimitBuy, PositionType.Long)).toBe(true);
      expect(placeOrder(ecp, 40, 470, OrderType.LimitBuy, PositionType.Long)).toBe(true);

      ecp.changePrice(400);
      const cost1 = getBuyTransactionCost(ecp, 10, PositionType.Long);
      const cost2 = getBuyTransactionCost(ecp, 20, PositionType.Long);
      if (cost1 === null || cost2 === null) {
        throw new Error("Expected finite buy transaction costs");
      }
      // Give exact funds for orders #1 and #2 only
      Player.money = cost1 + cost2 + 1;

      processOrders(ecp, OrderType.LimitBuy, PositionType.Long, getProcessRefs());

      // Orders #1 (10) and #2 (20) fill in FIFO order; #3 (30) and #4 (40) remain in original order
      expect(ecp.playerShares).toBe(30);
      expect(StockMarket.Orders.ECP.map((o) => o.shares)).toStrictEqual([30, 40]);
    });

    test("handles mixed fill, insufficient-funds failure, and untriggered orders in a single pass", () => {
      const ecp = getStockOrThrow("ECP");
      ecp.changePrice(1000);

      // O1: triggers & affordable (10 shares @ 500)
      expect(placeOrder(ecp, 10, 500, OrderType.LimitBuy, PositionType.Long)).toBe(true);
      // O2: triggers & unaffordable (500,000 shares @ 450)
      expect(placeOrder(ecp, 500_000, 450, OrderType.LimitBuy, PositionType.Long)).toBe(true);
      // O3: triggers & affordable (20 shares @ 420)
      expect(placeOrder(ecp, 20, 420, OrderType.LimitBuy, PositionType.Long)).toBe(true);
      // O4: does NOT trigger (price 380 > 300)
      expect(placeOrder(ecp, 15, 300, OrderType.LimitBuy, PositionType.Long)).toBe(true);
      // O5: triggers & affordable (25 shares @ 390)
      expect(placeOrder(ecp, 25, 390, OrderType.LimitBuy, PositionType.Long)).toBe(true);

      ecp.changePrice(380);
      // Enough for O1 + O3 + O5 (each ~100k commission + small share cost), far below O2 (~190M)
      Player.money = 1e7;

      processOrders(ecp, OrderType.LimitBuy, PositionType.Long, getProcessRefs());

      expect(ecp.playerShares).toBe(10 + 20 + 25);
      expect(StockMarket.Orders.ECP.map((o) => ({ shares: o.shares, price: o.price }))).toStrictEqual([
        { shares: 500_000, price: 450 },
        { shares: 15, price: 300 },
      ]);
    });

    test("executes 3+ matching Short LimitBuy, Long LimitSell, Long StopBuy, and Short StopSell orders on one tick", () => {
      const ecp = getStockOrThrow("ECP");
      ecp.changePrice(500);
      // Acquire initial long & short holdings for sell orders
      expect(buyStock(ecp, 200, null, { suppressDialog: true })).toBe(true);
      expect(shortStock(ecp, 200, null, { suppressDialog: true })).toBe(true);

      // Orders that trigger on upward move (price >= order.price):
      // Short LimitBuy, Long LimitSell, Long StopBuy, Short StopSell
      expect(placeOrder(ecp, 10, 600, OrderType.LimitBuy, PositionType.Short)).toBe(true);
      expect(placeOrder(ecp, 15, 610, OrderType.LimitBuy, PositionType.Short)).toBe(true);
      expect(placeOrder(ecp, 20, 620, OrderType.LimitBuy, PositionType.Short)).toBe(true);

      expect(placeOrder(ecp, 30, 600, OrderType.LimitSell, PositionType.Long)).toBe(true);
      expect(placeOrder(ecp, 40, 610, OrderType.LimitSell, PositionType.Long)).toBe(true);
      expect(placeOrder(ecp, 50, 620, OrderType.LimitSell, PositionType.Long)).toBe(true);

      expect(placeOrder(ecp, 5, 600, OrderType.StopBuy, PositionType.Long)).toBe(true);
      expect(placeOrder(ecp, 6, 610, OrderType.StopBuy, PositionType.Long)).toBe(true);
      expect(placeOrder(ecp, 7, 620, OrderType.StopBuy, PositionType.Long)).toBe(true);

      expect(placeOrder(ecp, 25, 600, OrderType.StopSell, PositionType.Short)).toBe(true);
      expect(placeOrder(ecp, 35, 610, OrderType.StopSell, PositionType.Short)).toBe(true);
      expect(placeOrder(ecp, 45, 620, OrderType.StopSell, PositionType.Short)).toBe(true);

      expect(StockMarket.Orders.ECP).toHaveLength(12);

      // Price jumps to 700 -> process all 4 upward-trigger order types in one tick
      ecp.changePrice(700);
      const refs = getProcessRefs();
      processOrders(ecp, OrderType.LimitBuy, PositionType.Short, refs);
      processOrders(ecp, OrderType.LimitSell, PositionType.Long, refs);
      processOrders(ecp, OrderType.StopBuy, PositionType.Long, refs);
      processOrders(ecp, OrderType.StopSell, PositionType.Short, refs);

      expect(StockMarket.Orders.ECP).toHaveLength(0);
      // Long: 200 - (30+40+50) + (5+6+7) = 98
      expect(ecp.playerShares).toBe(98);
      // Short: 200 + (10+15+20) - (25+35+45) = 140
      expect(ecp.playerShortShares).toBe(140);
    });

    test("executes 3+ matching Short LimitSell, Short StopBuy, and Long StopSell orders on downward move", () => {
      const ecp = getStockOrThrow("ECP");
      ecp.changePrice(1000);
      expect(buyStock(ecp, 200, null, { suppressDialog: true })).toBe(true);
      expect(shortStock(ecp, 200, null, { suppressDialog: true })).toBe(true);

      // Downward triggers (price <= order.price): Short LimitSell, Short StopBuy, Long StopSell
      expect(placeOrder(ecp, 10, 800, OrderType.LimitSell, PositionType.Short)).toBe(true);
      expect(placeOrder(ecp, 20, 790, OrderType.LimitSell, PositionType.Short)).toBe(true);
      expect(placeOrder(ecp, 30, 780, OrderType.LimitSell, PositionType.Short)).toBe(true);

      expect(placeOrder(ecp, 11, 800, OrderType.StopBuy, PositionType.Short)).toBe(true);
      expect(placeOrder(ecp, 12, 790, OrderType.StopBuy, PositionType.Short)).toBe(true);
      expect(placeOrder(ecp, 13, 780, OrderType.StopBuy, PositionType.Short)).toBe(true);

      expect(placeOrder(ecp, 40, 800, OrderType.StopSell, PositionType.Long)).toBe(true);
      expect(placeOrder(ecp, 50, 790, OrderType.StopSell, PositionType.Long)).toBe(true);
      expect(placeOrder(ecp, 60, 780, OrderType.StopSell, PositionType.Long)).toBe(true);

      expect(StockMarket.Orders.ECP).toHaveLength(9);

      ecp.changePrice(700);
      const refs = getProcessRefs();
      processOrders(ecp, OrderType.LimitSell, PositionType.Short, refs);
      processOrders(ecp, OrderType.StopBuy, PositionType.Short, refs);
      processOrders(ecp, OrderType.StopSell, PositionType.Long, refs);

      expect(StockMarket.Orders.ECP).toHaveLength(0);
      // Long: 200 - (40+50+60) = 50
      expect(ecp.playerShares).toBe(50);
      // Short: 200 - (10+20+30) + (11+12+13) = 176
      expect(ecp.playerShortShares).toBe(176);
    });

    test("triggers multiple FIFO orders during an end-to-end processStockPrices tick", () => {
      const ecp = getStockOrThrow("ECP");
      ecp.b = false;
      ecp.otlkMag = 50; // Bearish -> chc = 0 so price moves down deterministically
      ecp.changePrice(1000);

      expect(placeOrder(ecp, 10, 999.99, OrderType.LimitBuy, PositionType.Long)).toBe(true);
      expect(placeOrder(ecp, 20, 999.99, OrderType.LimitBuy, PositionType.Long)).toBe(true);
      expect(placeOrder(ecp, 30, 999.99, OrderType.LimitBuy, PositionType.Long)).toBe(true);
      expect(StockMarket.Orders.ECP).toHaveLength(3);

      // Force deterministic non-zero volatility (v = 0.5) and downward roll (c = 0.9 >= chc = 0)
      jest.spyOn(Math, "random").mockReturnValue(0.5);
      StockMarket.lastUpdate = Date.now() - StockMarketConstants.msPerStockUpdateMin - 1000;
      StockMarket.storedCycles = 0;

      processStockPrices(30);

      expect(ecp.price).toBeLessThan(1000);
      expect(StockMarket.Orders.ECP).toHaveLength(0);
      expect(ecp.playerShares).toBe(60);
    });
  });

  describe("2. Corrupted or missing Orders[symbol] recovery", () => {
    test("recovers cleanly when StockMarket.Orders is null across processOrders, placeOrder, and cancelOrder", () => {
      const ecp = getStockOrThrow("ECP");
      ecp.changePrice(1000);

      StockMarket.Orders = null as unknown as IOrderBook;
      expect(
        cancelOrder({
          stock: ecp,
          shares: 10,
          price: 500,
          type: OrderType.LimitBuy,
          pos: PositionType.Long,
        }),
      ).toBe(false);

      expect(() => processOrders(ecp, OrderType.LimitBuy, PositionType.Long, getProcessRefs())).not.toThrow();
      expect(StockMarket.Orders).not.toBeNull();
      expect(Array.isArray(StockMarket.Orders.ECP)).toBe(true);

      StockMarket.Orders = null as unknown as IOrderBook;
      expect(placeOrder(ecp, 10, 500, OrderType.LimitBuy, PositionType.Long)).toBe(true);
      expect(StockMarket.Orders.ECP).toHaveLength(1);
    });

    test("recovers cleanly when Orders[symbol] is missing or non-array across processOrders, placeOrder, and cancelOrder", () => {
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      const ecp = getStockOrThrow("ECP");
      ecp.changePrice(1000);
      const orphanOrder = new Order("ECP", 10, 500, OrderType.LimitBuy, PositionType.Long);

      // Case A: missing symbol key
      const ordersMap: Record<string, Order[] | undefined> = StockMarket.Orders;
      ordersMap.ECP = undefined;

      expect(cancelOrder({ order: orphanOrder })).toBe(false);
      expect(
        cancelOrder({
          stock: ecp,
          shares: 10,
          price: 500,
          type: OrderType.LimitBuy,
          pos: PositionType.Long,
        }),
      ).toBe(false);
      expect(() => processOrders(ecp, OrderType.LimitBuy, PositionType.Long, getProcessRefs())).not.toThrow();
      expect(Array.isArray(StockMarket.Orders.ECP)).toBe(true);
      expect(errSpy).toHaveBeenCalled();

      // Case B: corrupted non-array value
      (StockMarket.Orders as Record<string, unknown>).ECP = "corrupted-entry";
      expect(cancelOrder({ order: orphanOrder })).toBe(false);
      expect(
        cancelOrder({
          stock: ecp,
          shares: 10,
          price: 500,
          type: OrderType.LimitBuy,
          pos: PositionType.Long,
        }),
      ).toBe(false);
      expect(placeOrder(ecp, 15, 400, OrderType.LimitBuy, PositionType.Long)).toBe(true);
      expect(StockMarket.Orders.ECP).toHaveLength(1);
      expect(StockMarket.Orders.ECP[0].shares).toBe(15);
    });
  });

  describe("3. Numeric safety boundaries across StockMarket modules", () => {
    test("Order constructor rejects NaN, +/-Infinity, and negative shares/price", () => {
      const invalidValues = [Number.NaN, -Infinity, Infinity, -1, -0.001];
      for (const bad of invalidValues) {
        expect(() => new Order("ECP", bad, 100, OrderType.LimitBuy, PositionType.Long)).toThrow();
        expect(() => new Order("ECP", 10, bad, OrderType.LimitBuy, PositionType.Long)).toThrow();
      }
    });

    test("placeOrder rejects NaN, +/-Infinity, 0, fractional-to-zero, and negative shares/price", () => {
      const ecp = getStockOrThrow("ECP");
      ecp.changePrice(1000);

      for (const badShares of [Number.NaN, -Infinity, Infinity, -10, -1, 0, 0.4]) {
        expect(placeOrder(ecp, badShares, 500, OrderType.LimitBuy, PositionType.Long)).toBe(false);
      }
      for (const badPrice of [Number.NaN, -Infinity, Infinity, -100, -0.01, 0]) {
        expect(placeOrder(ecp, 10, badPrice, OrderType.LimitBuy, PositionType.Long)).toBe(false);
      }
      expect(StockMarket.Orders.ECP).toHaveLength(0);
    });

    test("buyStock, shortStock, sellStock, and sellShort reject invalid quantities and preserve finite state", () => {
      const ecp = getStockOrThrow("ECP");
      ecp.changePrice(500);
      const opts = { suppressDialog: true };

      // Establish known valid positions first
      expect(buyStock(ecp, 50, null, opts)).toBe(true);
      expect(shortStock(ecp, 40, null, opts)).toBe(true);

      const moneyBefore = Player.money;
      const longBefore = ecp.playerShares;
      const longAvgBefore = ecp.playerAvgPx;
      const shortBefore = ecp.playerShortShares;
      const shortAvgBefore = ecp.playerAvgShortPx;

      for (const badQty of [Number.NaN, -Infinity, -100, -1, 0, 0.4]) {
        expect(buyStock(ecp, badQty, null, opts)).toBe(false);
        expect(shortStock(ecp, badQty, null, opts)).toBe(false);
        expect(sellStock(ecp, badQty, null, opts)).toBe(false);
        expect(sellShort(ecp, badQty, null, opts)).toBe(false);
      }
      // Buying/shorting MAX_SAFE_INTEGER exceeds maxShares cleanly
      expect(buyStock(ecp, Number.MAX_SAFE_INTEGER, null, opts)).toBe(false);
      expect(shortStock(ecp, Number.MAX_SAFE_INTEGER, null, opts)).toBe(false);

      expect(Player.money).toBe(moneyBefore);
      expect(ecp.playerShares).toBe(longBefore);
      expect(ecp.playerAvgPx).toBe(longAvgBefore);
      expect(ecp.playerShortShares).toBe(shortBefore);
      expect(ecp.playerAvgShortPx).toBe(shortAvgBefore);

      // Selling Number.MAX_SAFE_INTEGER caps cleanly to owned shares and resets avgPx to 0
      expect(sellStock(ecp, Number.MAX_SAFE_INTEGER, null, opts)).toBe(true);
      expect(ecp.playerShares).toBe(0);
      expect(ecp.playerAvgPx).toBe(0);
      expect(Number.isFinite(Player.money)).toBe(true);

      expect(sellShort(ecp, Number.MAX_SAFE_INTEGER, null, opts)).toBe(true);
      expect(ecp.playerShortShares).toBe(0);
      expect(ecp.playerAvgShortPx).toBe(0);
      expect(Number.isFinite(Player.money)).toBe(true);

      // Canonical Bitburner +Infinity liquidation semantics: sellStock/sellShort(+Infinity) liquidates all owned shares
      expect(buyStock(ecp, 75, null, opts)).toBe(true);
      expect(shortStock(ecp, 60, null, opts)).toBe(true);
      expect(sellStock(ecp, Infinity, null, opts)).toBe(true);
      expect(ecp.playerShares).toBe(0);
      expect(ecp.playerAvgPx).toBe(0);
      expect(Number.isFinite(Player.money)).toBe(true);

      expect(sellShort(ecp, Infinity, null, opts)).toBe(true);
      expect(ecp.playerShortShares).toBe(0);
      expect(ecp.playerAvgShortPx).toBe(0);
      expect(Number.isFinite(Player.money)).toBe(true);
    });

    test("buyStock and shortStock reject Player.money = NaN without corrupting positions", () => {
      const ecp = getStockOrThrow("ECP");
      ecp.changePrice(400);
      const opts = { suppressDialog: true };

      Player.money = Number.NaN;
      expect(buyStock(ecp, 10, null, opts)).toBe(false);
      expect(shortStock(ecp, 10, null, opts)).toBe(false);
      expect(ecp.playerShares).toBe(0);
      expect(ecp.playerAvgPx).toBe(0);
      expect(ecp.playerShortShares).toBe(0);
      expect(ecp.playerAvgShortPx).toBe(0);
    });

    test("getBuyTransactionCost, getSellTransactionGain, and calculateBuyMaxAmount enforce +Infinity capping and reject invalid inputs", () => {
      const ecp = getStockOrThrow("ECP");
      ecp.changePrice(250);
      ecp.playerAvgShortPx = 250;

      for (const badShares of [Number.NaN, -Infinity, -5, 0]) {
        expect(getBuyTransactionCost(ecp, badShares, PositionType.Long)).toBeNull();
        expect(getBuyTransactionCost(ecp, badShares, PositionType.Short)).toBeNull();
        expect(getSellTransactionGain(ecp, badShares, PositionType.Long)).toBeNull();
        expect(getSellTransactionGain(ecp, badShares, PositionType.Short)).toBeNull();
      }

      // +Infinity and huge finite shares cap cleanly to stock.maxShares
      const maxLongBuy = getBuyTransactionCost(ecp, ecp.maxShares, PositionType.Long);
      const maxShortBuy = getBuyTransactionCost(ecp, ecp.maxShares, PositionType.Short);
      const maxLongSell = getSellTransactionGain(ecp, ecp.maxShares, PositionType.Long);
      const maxShortSell = getSellTransactionGain(ecp, ecp.maxShares, PositionType.Short);

      expect(getBuyTransactionCost(ecp, Infinity, PositionType.Long)).toBe(maxLongBuy);
      expect(getBuyTransactionCost(ecp, Infinity, PositionType.Short)).toBe(maxShortBuy);
      expect(getSellTransactionGain(ecp, Infinity, PositionType.Long)).toBe(maxLongSell);
      expect(getSellTransactionGain(ecp, Infinity, PositionType.Short)).toBe(maxShortSell);

      expect(getBuyTransactionCost(ecp, Number.MAX_SAFE_INTEGER, PositionType.Long)).toBe(maxLongBuy);
      expect(getSellTransactionGain(ecp, Number.MAX_SAFE_INTEGER, PositionType.Long)).toBe(maxLongSell);

      // calculateBuyMaxAmount boundaries: rejects NaN, -Infinity, <= commission; caps +Infinity to Math.floor(maxShares)
      for (const badMoney of [Number.NaN, -Infinity, -100, 0, StockMarketConstants.StockMarketCommission]) {
        expect(calculateBuyMaxAmount(ecp, PositionType.Long, badMoney)).toBe(0);
        expect(calculateBuyMaxAmount(ecp, PositionType.Short, badMoney)).toBe(0);
      }
      expect(calculateBuyMaxAmount(ecp, PositionType.Long, Infinity)).toBe(Math.floor(ecp.maxShares));
      expect(calculateBuyMaxAmount(ecp, PositionType.Short, Infinity)).toBe(Math.floor(ecp.maxShares));

      const validMax = calculateBuyMaxAmount(ecp, PositionType.Long, 1e9);
      expect(validMax).toBeGreaterThan(0);
      expect(Number.isInteger(validMax)).toBe(true);

      // Corrupted price returns null / 0 cleanly
      ecp.price = Number.NaN;
      expect(getBuyTransactionCost(ecp, 10, PositionType.Long)).toBeNull();
      expect(getSellTransactionGain(ecp, 10, PositionType.Long)).toBeNull();
      expect(calculateBuyMaxAmount(ecp, PositionType.Long, 1e9)).toBe(0);
      expect(calculateBuyMaxAmount(ecp, PositionType.Long, Infinity)).toBe(0);

      ecp.price = -10;
      expect(getBuyTransactionCost(ecp, 10, PositionType.Short)).toBeNull();
      expect(getSellTransactionGain(ecp, 10, PositionType.Short)).toBeNull();
      expect(calculateBuyMaxAmount(ecp, PositionType.Short, 1e9)).toBe(0);
      expect(calculateBuyMaxAmount(ecp, PositionType.Short, Infinity)).toBe(0);
    });

    test("processTransactionForecastMovement rejects invalid shares and self-heals NaN shareTxUntilMovement", () => {
      const ecp = getStockOrThrow("ECP");
      ecp.otlkMag = 25;
      ecp.otlkMagForecast = 75;
      const origMag = ecp.otlkMag;
      const origFF = ecp.otlkMagForecast;
      const origTx = ecp.shareTxUntilMovement;

      for (const badShares of [Number.NaN, -Infinity, Infinity, -100, 0]) {
        processTransactionForecastMovement(ecp, badShares);
      }
      expect(ecp.otlkMag).toBe(origMag);
      expect(ecp.otlkMagForecast).toBe(origFF);
      expect(ecp.shareTxUntilMovement).toBe(origTx);

      // Corrupt shareTxUntilMovement to NaN, then execute valid transaction
      ecp.shareTxUntilMovement = Number.NaN;
      processTransactionForecastMovement(ecp, Number.MAX_SAFE_INTEGER);
      expect(Number.isFinite(ecp.shareTxUntilMovement)).toBe(true);
      expect(Number.isFinite(ecp.otlkMag)).toBe(true);
      expect(Number.isFinite(ecp.otlkMagForecast)).toBe(true);
    });

    test("PlayerInfluencing guards NaN, -Infinity, 0, negative values, and zero moneyMax", () => {
      const ecp = getStockOrThrow("ECP");
      ecp.otlkMagForecast = 50;
      const server = new Server({ hostname: "ecorp", organizationName: "ECorp", moneyAvailable: 1e6 });
      server.moneyMax = 1e6;
      const company = Companies[CompanyName.ECorp];

      jest.spyOn(Math, "random").mockReturnValue(0);

      // Invalid values must be strict no-ops
      for (const bad of [Number.NaN, -Infinity, Infinity, -100, 0]) {
        influenceStockThroughServerHack(server, bad);
        influenceStockThroughServerGrow(server, bad);
        influenceStockThroughCompanyWork(company, bad, 10);
        influenceStockThroughCompanyWork(company, 1, bad);
      }
      expect(ecp.otlkMagForecast).toBe(50);

      // Zero or NaN moneyMax must not divide by zero
      server.moneyMax = 0;
      influenceStockThroughServerHack(server, 100);
      influenceStockThroughServerGrow(server, 100);
      server.moneyMax = Number.NaN;
      influenceStockThroughServerHack(server, 100);
      influenceStockThroughServerGrow(server, 100);
      expect(ecp.otlkMagForecast).toBe(50);

      // Valid positive influence updates otlkMagForecast accurately
      server.moneyMax = 1e6;
      influenceStockThroughServerHack(server, 5e5);
      expect(ecp.otlkMagForecast).toBeCloseTo(50 - forecastForecastChangeFromHack, 10);

      influenceStockThroughServerGrow(server, 5e5);
      expect(ecp.otlkMagForecast).toBeCloseTo(50, 10);

      influenceStockThroughCompanyWork(company, 2, 100);
      expect(ecp.otlkMagForecast).toBeCloseTo(50 + 2 * forecastForecastChangeFromCompanyWork, 10);
    });

    test("Stock.changePrice and forecast helpers reject/heal corrupted NaN, zero, negative, and Infinity inputs", () => {
      const ecp = getStockOrThrow("ECP");
      ecp.changePrice(321);
      const savedPrice = ecp.price;
      const savedLast = ecp.lastPrice;

      for (const badPrice of [Number.NaN, 0, -5, -Infinity, Infinity]) {
        ecp.changePrice(badPrice);
        expect(ecp.price).toBe(savedPrice);
        expect(ecp.lastPrice).toBe(savedLast);
      }

      // Corrupt internal forecast fields and confirm self-healing
      ecp.otlkMag = Number.NaN;
      ecp.otlkMagForecast = Number.NaN;
      expect(Number.isFinite(ecp.getAbsoluteForecast())).toBe(true);
      expect(Number.isFinite(ecp.getForecastIncreaseChance())).toBe(true);

      ecp.cycleForecast(Number.NaN);
      expect(Number.isFinite(ecp.otlkMag)).toBe(true);
      ecp.cycleForecastForecast(Number.NaN);
      expect(Number.isFinite(ecp.otlkMagForecast)).toBe(true);

      ecp.otlkMag = Number.NaN;
      ecp.influenceForecast(1);
      expect(ecp.otlkMag).toBe(0);

      ecp.otlkMagForecast = Number.NaN;
      ecp.influenceForecastForecast(1);
      expect(ecp.otlkMagForecast).toBe(50);

      ecp.otlkMagForecast = Number.NaN;
      ecp.flipForecastForecast();
      expect(ecp.otlkMagForecast).toBe(50);

      ecp.otlkMagForecast = Number.NaN;
      ecp.changeForecastForecast(Number.NaN);
      expect(ecp.otlkMagForecast).toBe(50);
    });

    test("processStockPrices self-heals corrupted storedCycles, lastUpdate, ticksUntilCycle, price, and otlkMag", () => {
      const ecp = getStockOrThrow("ECP");
      ecp.lastPrice = 200;
      ecp.price = Number.NaN;
      ecp.otlkMag = Number.NaN;
      ecp.otlkMagForecast = Number.NaN;
      ecp.shareTxUntilMovement = Number.NaN;

      // Corrupted storedCycles = NaN / Infinity / -Infinity and bad numCycles
      StockMarket.storedCycles = Number.NaN;
      StockMarket.lastUpdate = Number.NaN;
      StockMarket.ticksUntilCycle = Number.NaN;
      processStockPrices(Number.NaN);
      expect(Number.isFinite(StockMarket.storedCycles)).toBe(true);

      StockMarket.storedCycles = Infinity;
      StockMarket.lastUpdate = Date.now() - StockMarketConstants.msPerStockUpdateMin - 1000;
      processStockPrices(30);
      expect(Number.isFinite(StockMarket.storedCycles)).toBe(true);
      expect(Number.isFinite(StockMarket.lastUpdate)).toBe(true);
      expect(Number.isFinite(StockMarket.ticksUntilCycle)).toBe(true);

      // Verify every single stock recovered cleanly to finite positive price and valid forecast bounds
      for (const key of Object.keys(StockMarket)) {
        const val: unknown = StockMarket[key];
        if (!(val instanceof Stock)) continue;
        expect(Number.isFinite(val.price)).toBe(true);
        expect(val.price).toBeGreaterThan(0);
        expect(Number.isFinite(val.lastPrice)).toBe(true);
        expect(val.lastPrice).toBeGreaterThan(0);
        expect(Number.isFinite(val.otlkMag)).toBe(true);
        expect(val.otlkMag).toBeGreaterThanOrEqual(0);
        expect(val.otlkMag).toBeLessThanOrEqual(50);
        expect(Number.isFinite(val.otlkMagForecast)).toBe(true);
        expect(val.otlkMagForecast).toBeGreaterThanOrEqual(0);
        expect(val.otlkMagForecast).toBeLessThanOrEqual(100);
        expect(Number.isFinite(val.shareTxUntilMovement)).toBe(true);
      }
    });

    test("processStockPrices recovers from backwards clock skew (StockMarket.lastUpdate > Date.now())", () => {
      const ecp = getStockOrThrow("ECP");
      const baseNow = 1_700_000_000_000;
      jest.useFakeTimers({ doNotFake: ["performance"] });
      try {
        jest.setSystemTime(baseNow);
        // Simulate clock jumped backwards (lastUpdate is 1 hour in the future)
        StockMarket.lastUpdate = baseNow + 3_600_000;
        StockMarket.storedCycles = 0;
        const historyLenBefore = ecp.priceHistory.length;

        // First call clamps future lastUpdate back to current clock without crashing
        processStockPrices(30);
        expect(StockMarket.lastUpdate).toBe(baseNow);

        // Advancing past msPerStockUpdateMin (4s) resumes normal ticking instead of staying frozen for 1 hour
        jest.setSystemTime(baseNow + StockMarketConstants.msPerStockUpdateMin + 500);
        processStockPrices(30);

        expect(StockMarket.lastUpdate).toBe(baseNow + StockMarketConstants.msPerStockUpdateMin + 500);
        expect(ecp.priceHistory.length).toBeGreaterThan(historyLenBefore);
        expect(Number.isFinite(ecp.price)).toBe(true);
        expect(ecp.price).toBeGreaterThan(0);
      } finally {
        jest.useRealTimers();
      }
    });

    test("StockMarketPromise is reset to null by deleteStockMarket, initStockMarket, and loadStockMarket", () => {
      const attachPendingPromise = (): void => {
        StockMarketPromise.promise = new Promise<number>((resolve) => {
          StockMarketPromise.resolve = resolve;
        });
      };

      const savedJson = JSON.stringify(StockMarket, Replacer);

      attachPendingPromise();
      expect(StockMarketPromise.promise).not.toBeNull();
      expect(StockMarketPromise.resolve).not.toBeNull();
      deleteStockMarket();
      expect(StockMarketPromise.promise).toBeNull();
      expect(StockMarketPromise.resolve).toBeNull();

      attachPendingPromise();
      initStockMarket();
      expect(StockMarketPromise.promise).toBeNull();
      expect(StockMarketPromise.resolve).toBeNull();

      attachPendingPromise();
      loadStockMarket(savedJson);
      expect(StockMarketPromise.promise).toBeNull();
      expect(StockMarketPromise.resolve).toBeNull();
    });
  });
});
