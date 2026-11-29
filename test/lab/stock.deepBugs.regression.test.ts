/**
 * StockMarket Deep Real-Bug Regression Suite (Track B).
 *
 * Reproduces and verifies 8 confirmed, high-impact bugs across `src/StockMarket/**`
 * and `src/NetscriptFunctions/StockMarket.ts`:
 *   1. `placeOrder` / `cancelOrder` fractional-share mismatch + unvalidated `OrderType` / `PositionType`
 *      crash & save corruption (`Order.ts`, `StockMarket.ts`, `OrderProcessing.tsx`).
 *   2. `OrderProcessing`: failed buy order popup ignores `Settings.SuppressTIXPopup`, filled sell popup
 *      reports requested shares instead of actual shares sold, and mismatched `order.stockSymbol`
 *      trades the wrong stock (`OrderProcessing.tsx`).
 *   3. `processStockPrices`: skips eligible resting orders when price moves in the opposite direction
 *      (`StockMarket.ts`).
 *   4. `processStockPrices` bricks uninitialized `StockMarket` (`lastUpdate > 0` with 0 stocks) &
 *      `initSymbolToStockMap` leaks stale zombie symbols across re-init/prestige (`StockMarket.ts`).
 *   5. `BuyingAndSelling`: `playerAvgPx` / `playerAvgShortPx` overflow to `Infinity` permanently locking
 *      `sellShort`, negative-position `maxShares` bypass, over-`maxShares` unpaid share destruction,
 *      and fractional-share creation/destruction (`BuyingAndSelling.tsx`).
 *   6. `StockMarketHelpers`: IEEE-754 overrun in `calculateBuyMaxAmount` breaking "Buy MAX",
 *      unvalidated `PositionType` silently falling back to `Short`, and negative `shareTxUntilMovement`
 *      amplifying forecast movement (`StockMarketHelpers.ts`).
 *   7. `ns.stock.getForecast`, `Stock.getAbsoluteForecast`, `Stock.flipForecastForecast`,
 *      `Stock.cycleForecast`, and `ns.stock.getBonusTime` returning out-of-range / `NaN` / `Infinity`
 *      values (`NetscriptFunctions/StockMarket.ts`, `Stock.ts`).
 *   8. Stock Market UI: `<PlaceOrderModal />` stale price leak across reopens, `<StockTicker />`
 *      opening order modal on `<= 0` shares & missing rerender after placing orders, and
 *      `<StockTickerPositionText />` rendering `∞%` / `-∞%` / `$NaN` on free Darknet cache shares
 *      (`PlaceOrderModal.tsx`, `StockTicker.tsx`, `StockTickerPositionText.tsx`).
 */

import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { createTheme, ThemeProvider } from "@mui/material/styles";
import type {} from "../../src/Themes/ui/Theme";

import { OrderType, PositionType } from "@enums";
import { Player } from "@player";
import { Settings } from "../../src/Settings/Settings";
import { buyStock, sellShort, sellStock, shortStock } from "../../src/StockMarket/BuyingAndSelling";
import { Order } from "../../src/StockMarket/Order";
import { processOrders } from "../../src/StockMarket/OrderProcessing";
import { Stock } from "../../src/StockMarket/Stock";
import {
  StockMarket,
  SymbolToStockMap,
  cancelOrder,
  deleteStockMarket,
  initStockMarket,
  initSymbolToStockMap,
  isStockMarketInitialized,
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
import { PlaceOrderModal } from "../../src/StockMarket/ui/PlaceOrderModal";
import { StockTicker } from "../../src/StockMarket/ui/StockTicker";
import { StockTickerPositionText } from "../../src/StockMarket/ui/StockTickerPositionText";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { Replacer, Reviver } from "../../src/utils/GenericReviver";
import { getNS, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

function buildTestTheme() {
  return createTheme({
    colors: {
      hp: Settings.theme.hp,
      money: Settings.theme.money,
      hack: Settings.theme.hack,
      combat: Settings.theme.combat,
      cha: Settings.theme.cha,
      int: Settings.theme.int,
      rep: Settings.theme.rep,
      backgroundprimary: Settings.theme.backgroundprimary,
      backgroundsecondary: Settings.theme.backgroundsecondary,
      button: Settings.theme.button,
      successlight: Settings.theme.successlight,
      success: Settings.theme.success,
      successdark: Settings.theme.successdark,
      white: Settings.theme.white,
      black: Settings.theme.black,
      maplocation: Settings.theme.maplocation,
      disabled: Settings.theme.disabled,
      primary: Settings.theme.primary,
      secondary: Settings.theme.secondary,
      well: Settings.theme.well,
    },
    palette: {
      primary: {
        light: Settings.theme.primarylight,
        main: Settings.theme.primary,
        dark: Settings.theme.primarydark,
      },
      error: {
        light: Settings.theme.errorlight,
        main: Settings.theme.error,
        dark: Settings.theme.errordark,
      },
      warning: {
        light: Settings.theme.warninglight,
        main: Settings.theme.warning,
        dark: Settings.theme.warningdark,
      },
      info: {
        light: Settings.theme.infolight,
        main: Settings.theme.info,
        dark: Settings.theme.infodark,
      },
    },
  });
}

function getStockOrThrow(symbol: string): Stock {
  const stock = SymbolToStockMap[symbol];
  if (!(stock instanceof Stock)) {
    throw new Error(`Stock '${symbol}' not found in SymbolToStockMap`);
  }
  return stock;
}

function makeStock(overrides: {
  name?: string;
  symbol?: string;
  initPrice?: number;
  marketCap?: number;
  spreadPerc?: number;
  otlkMag?: number;
  shareTxForMovement?: number;
  b?: boolean;
}): Stock {
  return new Stock({
    b: overrides.b ?? true,
    initPrice: overrides.initPrice ?? 1000,
    marketCap: overrides.marketCap ?? 5e9,
    mv: 1,
    name: overrides.name ?? "TestCorp",
    otlkMag: overrides.otlkMag ?? 20,
    spreadPerc: overrides.spreadPerc ?? 0.3,
    shareTxForMovement: overrides.shareTxForMovement ?? 5000,
    symbol: overrides.symbol ?? "TST",
  });
}

function setNativeInputValue(input: HTMLInputElement, value: string): void {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
  const setter: unknown = descriptor ? Reflect.get(descriptor, "set") : undefined;
  if (typeof setter !== "function") {
    throw new Error("Could not find HTMLInputElement value setter");
  }
  Reflect.apply(setter, input, [value]);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("StockMarket Deep Real-Bug Regression Suite (Track B)", () => {
  let savedSettings: typeof Settings | null = null;
  let container: HTMLDivElement | null = null;
  let testTheme: ReturnType<typeof buildTestTheme> | null = null;

  function renderInTheme(element: React.ReactElement): HTMLDivElement {
    if (!testTheme) {
      throw new Error("Test theme not initialized");
    }
    const theme = testTheme;
    if (container) {
      act(() => {
        if (container) {
          ReactDOM.unmountComponentAtNode(container);
        }
      });
      container.remove();
    }
    container = document.createElement("div");
    document.body.appendChild(container);
    const target = container;
    act(() => {
      ReactDOM.render(React.createElement(ThemeProvider, { theme }, element), target);
    });
    return target;
  }

  beforeAll(() => {
    savedSettings = structuredClone(Settings);
    initGameEnvironment();
    testTheme = buildTestTheme();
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
    if (container) {
      act(() => {
        if (container) {
          ReactDOM.unmountComponentAtNode(container);
        }
      });
      container.remove();
      container = null;
    }
    deleteStockMarket();
    jest.useRealTimers();
    jest.restoreAllMocks();
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
  });

  describe("Bug 1 — placeOrder/cancelOrder fractional shares & unvalidated OrderType/PositionType/reviver", () => {
    test("placeOrder rounds shares to nearest integer and cancelOrder matches rounded integer shares", () => {
      const ns = getNS();
      const ecp = getStockOrThrow("ECP");
      ecp.changePrice(1000);

      // Fractional shares must be rounded to nearest integer (per NetscriptDefinitions spec)
      expect(ns.stock.placeOrder("ECP", 10.4, 500, OrderType.LimitBuy, PositionType.Long)).toBe(true);
      expect(StockMarket.Orders.ECP).toHaveLength(1);
      expect(StockMarket.Orders.ECP[0].shares).toBe(10);
      expect(ns.stock.getOrders().ECP[0].shares).toBe(10);

      // Cancelling with integer 10 MUST succeed
      expect(ns.stock.cancelOrder("ECP", 10, 500, OrderType.LimitBuy, PositionType.Long)).toBe(true);
      expect(StockMarket.Orders.ECP).toHaveLength(0);

      // Placing integer 10 and cancelling with 10.4 MUST also succeed
      expect(ns.stock.placeOrder("ECP", 10, 500, OrderType.LimitBuy, PositionType.Long)).toBe(true);
      expect(ns.stock.cancelOrder("ECP", 10.4, 500, OrderType.LimitBuy, PositionType.Long)).toBe(true);
      expect(StockMarket.Orders.ECP).toHaveLength(0);

      // Legacy saved fractional order (10.4) can still be cancelled with integer 10
      StockMarket.Orders.ECP.push(new Order("ECP", 10.4, 500, OrderType.LimitBuy, PositionType.Long));
      expect(ns.stock.cancelOrder("ECP", 10, 500, OrderType.LimitBuy, PositionType.Long)).toBe(true);
      expect(StockMarket.Orders.ECP).toHaveLength(0);

      // Non-finite or non-positive shares/price in cancelOrder return false cleanly
      StockMarket.Orders.ECP.push(new Order("ECP", 10, 500, OrderType.LimitBuy, PositionType.Long));
      expect(
        cancelOrder({
          stock: ecp,
          shares: Infinity,
          price: 500,
          type: OrderType.LimitBuy,
          pos: PositionType.Long,
        }),
      ).toBe(false);
      expect(
        cancelOrder({
          stock: ecp,
          shares: -10,
          price: 500,
          type: OrderType.LimitBuy,
          pos: PositionType.Long,
        }),
      ).toBe(false);
      expect(StockMarket.Orders.ECP).toHaveLength(1);
    });

    test("Order constructor and placeOrder reject invalid OrderType and PositionType without crashing or corrupting Orders", () => {
      const ecp = getStockOrThrow("ECP");
      ecp.changePrice(1000);

      expect(() => new Order("ECP", 10, 500, "BogusOrder" as OrderType, PositionType.Long)).toThrow();
      expect(() => new Order("ECP", 10, 500, OrderType.LimitBuy, "BogusPos" as PositionType)).toThrow();

      expect(() => {
        const res = placeOrder(ecp, 10, 500, "BogusOrder" as OrderType, PositionType.Long);
        expect(res).toBe(false);
      }).not.toThrow();
      expect(() => {
        const res = placeOrder(ecp, 10, 500, OrderType.LimitBuy, "BogusPos" as PositionType);
        expect(res).toBe(false);
      }).not.toThrow();

      expect(StockMarket.Orders.ECP).toHaveLength(0);
    });

    test("Order.jsonReviver, loadStockMarket, and processOrders safely neutralize corrupt negative/zero/invalid orders", () => {
      const ecp = getStockOrThrow("ECP");
      ecp.changePrice(1000);

      // Direct reviver with corrupt fields must not produce negative shares/price or invalid enum values
      const badOrderJson = JSON.stringify({
        ctor: "Order",
        data: {
          stockSymbol: "ECP",
          shares: -50,
          price: -100,
          type: "BogusType",
          pos: "BogusPos",
        },
      });
      const revived: unknown = JSON.parse(badOrderJson, Reviver);
      expect(revived).toBeInstanceOf(Order);
      if (revived instanceof Order) {
        expect(revived.shares).toBeGreaterThanOrEqual(0);
        expect(revived.price).toBeGreaterThanOrEqual(0);
        expect(Object.values(OrderType)).toContain(revived.type);
        expect(Object.values(PositionType)).toContain(revived.pos);
      }

      // Runtime-corrupted order with bogus type or negative price must not throw in processOrders
      const corruptOrder = new Order("ECP", 10, 500, OrderType.LimitBuy, PositionType.Long);
      Reflect.set(corruptOrder, "type", "BogusType");
      StockMarket.Orders.ECP.push(corruptOrder);
      expect(() =>
        processOrders(ecp, "BogusType" as OrderType, PositionType.Long, {
          stockMarket: StockMarket,
          symbolToStockMap: SymbolToStockMap,
        }),
      ).not.toThrow();
      StockMarket.Orders.ECP = [];

      // loadStockMarket drops zombie orders with shares <= 0 or price <= 0 while preserving valid orders
      const validOrder = new Order("ECP", 15, 500, OrderType.LimitBuy, PositionType.Long);
      StockMarket.Orders.ECP = [validOrder];
      const saveObj = JSON.parse(JSON.stringify(StockMarket, Replacer)) as Record<string, unknown>;
      const ordersObj = saveObj.Orders as Record<string, unknown[]>;
      ordersObj.ECP.push(
        { stockSymbol: "ECP", shares: 0, price: 500, type: OrderType.LimitBuy, pos: PositionType.Long },
        { stockSymbol: "ECP", shares: -10, price: 500, type: OrderType.LimitBuy, pos: PositionType.Long },
        { stockSymbol: "ECP", shares: 10, price: 0, type: OrderType.LimitBuy, pos: PositionType.Short },
        { stockSymbol: "ECP", shares: 10, price: -50, type: OrderType.LimitBuy, pos: PositionType.Short },
      );

      loadStockMarket(JSON.stringify(saveObj));
      expect(StockMarket.Orders.ECP).toHaveLength(1);
      expect(StockMarket.Orders.ECP[0].shares).toBe(15);
      expect(StockMarket.Orders.ECP[0].price).toBe(500);
    });

    test("loadStockMarket drops serialized orders with invalid type/pos (never mutating into live LimitBuy Long) and purges cross-symbol mismatched orders", () => {
      const ecp = getStockOrThrow("ECP");
      ecp.changePrice(400);
      const validOrder = new Order("ECP", 15, 200, OrderType.LimitBuy, PositionType.Long);
      StockMarket.Orders.ECP = [validOrder];

      const saveObj = JSON.parse(JSON.stringify(StockMarket, Replacer)) as Record<string, unknown>;
      const ordersObj = saveObj.Orders as Record<string, unknown[]>;
      // 1. Corrupt ctor-wrapped Order with invalid type & pos must be neutralized (shares = 0) and dropped, NOT mutated into live LimitBuy Long!
      ordersObj.ECP.push({
        ctor: "Order",
        data: {
          stockSymbol: "ECP",
          shares: 100,
          price: 500,
          type: "BogusSellOrder",
          pos: "BogusPos",
        },
      });
      // 2. Corrupt ctor-wrapped Order with valid type but invalid pos (and vice versa) must also be dropped
      ordersObj.ECP.push(
        {
          ctor: "Order",
          data: {
            stockSymbol: "ECP",
            shares: 50,
            price: 500,
            type: OrderType.LimitSell,
            pos: "BogusPos",
          },
        },
        {
          ctor: "Order",
          data: {
            stockSymbol: "ECP",
            shares: 50,
            price: 500,
            type: "BogusType",
            pos: PositionType.Short,
          },
        },
      );
      // 3. Cross-symbol mismatched Order (stockSymbol "MGCP" stored under Orders["ECP"]) must be purged on load
      ordersObj.ECP.push({
        stockSymbol: "MGCP",
        shares: 25,
        price: 500,
        type: OrderType.LimitBuy,
        pos: PositionType.Long,
      });

      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      loadStockMarket(JSON.stringify(saveObj));
      expect(errSpy).not.toHaveBeenCalled();
      expect(StockMarket.Orders.ECP).toHaveLength(1);
      expect(StockMarket.Orders.ECP[0].stockSymbol).toBe("ECP");
      expect(StockMarket.Orders.ECP[0].shares).toBe(15);
      expect(StockMarket.Orders.ECP[0].price).toBe(200);
    });
  });

  describe("Bug 2 — OrderProcessing SuppressTIXPopup, actual sold shares, and cross-symbol mismatch", () => {
    test("failed buy order execution respects Settings.SuppressTIXPopup", () => {
      const dialogSpy = jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
      const ecp = getStockOrThrow("ECP");
      ecp.changePrice(500);
      Player.money = 0;

      // With SuppressTIXPopup = true, triggering an unaffordable LimitBuy MUST NOT open a dialog popup
      Settings.SuppressTIXPopup = true;
      expect(placeOrder(ecp, 100, 600, OrderType.LimitBuy, PositionType.Long)).toBe(true);
      processOrders(ecp, OrderType.LimitBuy, PositionType.Long, {
        stockMarket: StockMarket,
        symbolToStockMap: SymbolToStockMap,
      });
      expect(dialogSpy).not.toHaveBeenCalled();

      // With SuppressTIXPopup = false, the failure dialog IS displayed
      Settings.SuppressTIXPopup = false;
      processOrders(ecp, OrderType.LimitBuy, PositionType.Long, {
        stockMarket: StockMarket,
        symbolToStockMap: SymbolToStockMap,
      });
      expect(dialogSpy).toHaveBeenCalledTimes(1);
    });

    test("filled sell order dialog displays actual shares liquidated when holding fewer shares than ordered", () => {
      const renderedMessages: string[] = [];
      jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation((content) => {
        const div = document.createElement("div");
        if (React.isValidElement(content) && testTheme) {
          ReactDOM.render(React.createElement(ThemeProvider, { theme: testTheme }, content), div);
          renderedMessages.push(div.textContent ?? "");
          ReactDOM.unmountComponentAtNode(div);
        } else {
          renderedMessages.push(String(content));
        }
      });

      const ecp = getStockOrThrow("ECP");
      ecp.changePrice(500);
      expect(buyStock(ecp, 100, null, { suppressDialog: true })).toBe(true);
      expect(placeOrder(ecp, 5000, 600, OrderType.LimitSell, PositionType.Long)).toBe(true);

      Settings.SuppressTIXPopup = false;
      ecp.changePrice(650);
      processOrders(ecp, OrderType.LimitSell, PositionType.Long, {
        stockMarket: StockMarket,
        symbolToStockMap: SymbolToStockMap,
      });

      expect(ecp.playerShares).toBe(0);
      expect(renderedMessages).toHaveLength(1);
      expect(renderedMessages[0]).toContain("(100 shares)");
      expect(renderedMessages[0]).not.toContain("5.000k");

      // Also verify liquidating a fractional < 0.5 position reports accurate fractional shares (not fallback to order.shares)
      renderedMessages.length = 0;
      ecp.playerShares = 0.4;
      ecp.playerAvgPx = 500;
      ecp.changePrice(500);
      expect(placeOrder(ecp, 5000, 600, OrderType.LimitSell, PositionType.Long)).toBe(true);
      ecp.changePrice(650);
      processOrders(ecp, OrderType.LimitSell, PositionType.Long, {
        stockMarket: StockMarket,
        symbolToStockMap: SymbolToStockMap,
      });
      expect(ecp.playerShares).toBe(0);
      expect(renderedMessages).toHaveLength(1);
      expect(renderedMessages[0]).toContain("(0.4 shares)");
      expect(renderedMessages[0]).not.toContain("5.000k");
    });

    test("order stored under ECP book with mismatched stockSymbol MGCP does not execute trades on MGCP or spam errors", () => {
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      const ecp = getStockOrThrow("ECP");
      const mgcp = getStockOrThrow("MGCP");
      ecp.changePrice(400);
      mgcp.changePrice(50000);

      const mismatched = new Order("MGCP", 50, 1000, OrderType.LimitBuy, PositionType.Long);
      StockMarket.Orders.ECP.push(mismatched);

      processOrders(ecp, OrderType.LimitBuy, PositionType.Long, {
        stockMarket: StockMarket,
        symbolToStockMap: SymbolToStockMap,
      });

      expect(mgcp.playerShares).toBe(0);
      expect(ecp.playerShares).toBe(0);
      expect(errSpy).not.toHaveBeenCalled();
    });
  });

  describe("Bug 3 — processStockPrices executes resting eligible orders on opposite-direction price moves", () => {
    test("resting Long LimitBuy at $950 executes when price rises from $900 to ~$905 after funds become available", () => {
      const ecp = getStockOrThrow("ECP");
      ecp.b = true;
      ecp.otlkMag = 50; // Bullish -> chc = 1.0, next tick deterministically moves UP
      ecp.changePrice(900);

      // Place Long LimitBuy @ $950 while broke -> fails immediate execution, remains in book
      Player.money = 0;
      expect(placeOrder(ecp, 25, 950, OrderType.LimitBuy, PositionType.Long)).toBe(true);
      expect(StockMarket.Orders.ECP).toHaveLength(1);
      expect(ecp.playerShares).toBe(0);

      // Player acquires funds before next tick; next tick moves price UP from 900 to ~902 (still <= 950)
      Player.money = 1e9;
      jest.spyOn(Math, "random").mockReturnValue(0.2);
      StockMarket.lastUpdate = Date.now() - StockMarketConstants.msPerStockUpdateMin - 1000;
      StockMarket.storedCycles = 0;
      StockMarket.ticksUntilCycle = 50;

      processStockPrices(30);

      expect(ecp.price).toBeGreaterThan(900);
      expect(ecp.price).toBeLessThanOrEqual(950);
      expect(ecp.playerShares).toBe(25);
      expect(StockMarket.Orders.ECP).toHaveLength(0);
    });

    test("resting Long LimitSell at $900 executes when price drops from $1000 to ~$998 after player acquires shares", () => {
      const ecp = getStockOrThrow("ECP");
      ecp.b = false;
      ecp.otlkMag = 50; // Bearish -> chc = 0.0, next tick deterministically moves DOWN
      ecp.changePrice(1000);

      // Place Long LimitSell @ $900 while holding 0 shares -> stays in book
      expect(placeOrder(ecp, 20, 900, OrderType.LimitSell, PositionType.Long)).toBe(true);
      expect(StockMarket.Orders.ECP).toHaveLength(1);

      // Player buys 20 shares, then next tick moves price DOWN from 1000 to ~998 (still >= 900)
      expect(buyStock(ecp, 20, null, { suppressDialog: true })).toBe(true);
      expect(ecp.playerShares).toBe(20);

      jest.spyOn(Math, "random").mockReturnValue(0.2);
      StockMarket.lastUpdate = Date.now() - StockMarketConstants.msPerStockUpdateMin - 1000;
      StockMarket.storedCycles = 0;
      StockMarket.ticksUntilCycle = 50;

      processStockPrices(30);

      expect(ecp.price).toBeLessThan(1000);
      expect(ecp.price).toBeGreaterThanOrEqual(900);
      expect(ecp.playerShares).toBe(0);
      expect(StockMarket.Orders.ECP).toHaveLength(0);
    });
  });

  describe("Bug 4 — processStockPrices uninitialized bricking & initSymbolToStockMap stale symbol leaks", () => {
    test("processStockPrices does not brick an uninitialized StockMarket by setting lastUpdate > 0 with 0 stocks", () => {
      deleteStockMarket();
      expect(isStockMarketInitialized()).toBe(false);

      // Calling processStockPrices on an empty StockMarket must NOT mark it initialized
      processStockPrices(30);
      expect(StockMarket.lastUpdate).toBe(0);
      expect(isStockMarketInitialized()).toBe(false);

      // Even if lastUpdate is corrupted > 0 with 0 stocks, isStockMarketInitialized() must return false
      StockMarket.lastUpdate = Date.now();
      expect(isStockMarketInitialized()).toBe(false);

      // Subsequent WSE purchase must properly initialize all stocks
      Player.hasWseAccount = false;
      Player.hasTixApiAccess = false;
      const ns = getNS();
      expect(ns.stock.purchaseWseAccount()).toBe(true);
      expect(isStockMarketInitialized()).toBe(true);
      expect(SymbolToStockMap.ECP).toBeInstanceOf(Stock);
    });

    test("initStockMarket and initSymbolToStockMap clear stale/zombie symbols from SymbolToStockMap", () => {
      const zombieStock = makeStock({ name: "ZombieCorp", symbol: "ZMB" });
      SymbolToStockMap.ZMB = zombieStock;

      // Prestige calls initStockMarket() directly without deleteStockMarket()
      initStockMarket();
      expect(Object.hasOwn(SymbolToStockMap, "ZMB")).toBe(false);
      expect(SymbolToStockMap.ZMB).toBeUndefined();

      // If a stock is missing from StockMarket, initSymbolToStockMap must not retain a dead reference
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      const oldEcp = SymbolToStockMap.ECP;
      expect(oldEcp).toBeInstanceOf(Stock);
      Reflect.deleteProperty(StockMarket, "ECorp");
      initSymbolToStockMap();
      expect(Object.hasOwn(SymbolToStockMap, "ECP")).toBe(false);
      expect(SymbolToStockMap.ECP).toBeUndefined();
      expect(errSpy).toHaveBeenCalled();
    });
  });

  describe("Bug 5 — BuyingAndSelling avgPx overflow, negative-position maxShares bypass, over-maxShares sell destruction, & fractional shares", () => {
    test("buyStock and shortStock avoid Infinity playerAvgPx/playerAvgShortPx overflow so sellShort is never permanently locked", () => {
      const stock = makeStock({ initPrice: 1000, spreadPerc: 0, marketCap: 5e9 });
      stock.changePrice(1e305);
      Reflect.set(stock, "maxShares", 10000);
      Player.money = Infinity;
      const opts = { suppressDialog: true };

      // First purchase: 1000 * 1e305 = 1e308 (finite)
      expect(buyStock(stock, 1000, null, opts)).toBe(true);
      expect(shortStock(stock, 1000, null, opts)).toBe(true);
      expect(stock.playerAvgPx).toBeCloseTo(1e305, -295);
      expect(stock.playerAvgShortPx).toBeCloseTo(1e305, -295);

      // Second purchase: origTotal + totalPrice overflows Number.MAX_VALUE (~1.797e308) -> must stay finite!
      expect(buyStock(stock, 1000, null, opts)).toBe(true);
      expect(shortStock(stock, 1000, null, opts)).toBe(true);
      expect(Number.isFinite(stock.playerAvgPx)).toBe(true);
      expect(Number.isFinite(stock.playerAvgShortPx)).toBe(true);
      expect(stock.playerAvgPx).toBeCloseTo(1e305, -295);
      expect(stock.playerAvgShortPx).toBeCloseTo(1e305, -295);

      // Must still be able to close the short position cleanly (previously permanently failed with Infinity origCost!)
      expect(sellShort(stock, 1000, null, opts)).toBe(true);
      expect(stock.playerShortShares).toBe(1000);
      expect(sellShort(stock, 1000, null, opts)).toBe(true);
      expect(stock.playerShortShares).toBe(0);
      expect(stock.playerAvgShortPx).toBe(0);

      // Also when origTotalRaw itself overflows (1000 * 1e307 = Infinity), existing cost basis must be preserved
      stock.playerShares = 1000;
      stock.playerAvgPx = 1e307;
      stock.changePrice(1e305);
      expect(buyStock(stock, 1000, null, opts)).toBe(true);
      expect(Number.isFinite(stock.playerAvgPx)).toBe(true);
      expect(stock.playerAvgPx).toBeGreaterThan(4e306);
    });

    test("corrupted negative playerShares/playerShortShares cannot bypass maxShares or grant free shares", () => {
      const ecp = getStockOrThrow("ECP");
      ecp.changePrice(100);
      Player.money = 1e18;
      const opts = { suppressDialog: true };

      // Negative short shares must NOT allow buying > maxShares
      ecp.playerShortShares = -500_000;
      expect(buyStock(ecp, ecp.maxShares + 100_000, null, opts)).toBe(false);
      expect(ecp.playerShares).toBe(0);

      // Negative long shares must NOT allow shorting > maxShares
      ecp.playerShortShares = 0;
      ecp.playerShares = -500_000;
      expect(shortStock(ecp, ecp.maxShares + 100_000, null, opts)).toBe(false);
      expect(ecp.playerShortShares).toBe(0);
    });

    test("sellStock and sellShort do not destroy unpaid shares when owned shares exceed maxShares", () => {
      const stock = makeStock({ initPrice: 1000, spreadPerc: 0, marketCap: 5e9 });
      const opts = { suppressDialog: true };
      const extraShares = 50_000;

      // Long position exceeding maxShares
      stock.playerShares = stock.maxShares + extraShares;
      stock.playerAvgPx = 1000;
      Player.money = 0;

      expect(sellStock(stock, Infinity, null, opts)).toBe(true);
      const expectedFirstGain = stock.maxShares * 1000 - StockMarketConstants.StockMarketCommission;
      expect(Player.money).toBe(expectedFirstGain);
      // Remaining extraShares MUST still be owned (NOT silently wiped to 0!)
      expect(stock.playerShares).toBe(extraShares);

      expect(sellStock(stock, Infinity, null, opts)).toBe(true);
      const expectedSecondGain = extraShares * 1000 - StockMarketConstants.StockMarketCommission;
      expect(Player.money).toBe(expectedFirstGain + expectedSecondGain);
      expect(stock.playerShares).toBe(0);
      expect(stock.playerAvgPx).toBe(0);

      // Short position exceeding maxShares
      stock.playerShortShares = stock.maxShares + extraShares;
      stock.playerAvgShortPx = 1000;
      Player.money = 0;

      expect(sellShort(stock, Infinity, null, opts)).toBe(true);
      expect(Player.money).toBe(expectedFirstGain);
      expect(stock.playerShortShares).toBe(extraShares);

      expect(sellShort(stock, Infinity, null, opts)).toBe(true);
      expect(Player.money).toBe(expectedFirstGain + expectedSecondGain);
      expect(stock.playerShortShares).toBe(0);
      expect(stock.playerAvgShortPx).toBe(0);
    });

    test("sellStock and sellShort do not conjure phantom shares or destroy fractional shares via Math.round", () => {
      const stock = makeStock({ initPrice: 1000, spreadPerc: 0 });
      const opts = { suppressDialog: true };

      // 10.6 shares: selling 10 must leave ~0.6, NOT round up to 1 (which would create 0.4 free shares)
      stock.playerShares = 10.6;
      stock.playerAvgPx = 1000;
      expect(sellStock(stock, 10, null, opts)).toBe(true);
      expect(stock.playerShares).toBeCloseTo(0.6, 10);

      // 10.4 shares: selling 10 must leave ~0.4, NOT round down to 0 (destroying 0.4 shares)
      stock.playerShares = 10.4;
      stock.playerAvgPx = 1000;
      expect(sellStock(stock, 10, null, opts)).toBe(true);
      expect(stock.playerShares).toBeCloseTo(0.4, 10);

      // Short 10.6 shares: selling 10 must leave ~0.6, NOT 1
      stock.playerShortShares = 10.6;
      stock.playerAvgShortPx = 1000;
      expect(sellShort(stock, 10, null, opts)).toBe(true);
      expect(stock.playerShortShares).toBeCloseTo(0.6, 10);
    });

    test("sellStock and sellShort cleanly liquidate fractional 10.4 and 0.4 positions via Sell ALL / pos[0] while preserving partial Math.round semantics", () => {
      const stock = makeStock({ initPrice: 1000, spreadPerc: 0 });
      const opts = { suppressDialog: true };

      // Full liquidation of 10.4 Long shares (as called by UI "Sell ALL" and ns.stock.sellStock(sym, pos[0]))
      stock.playerShares = 10.4;
      stock.playerAvgPx = 1000;
      expect(sellStock(stock, stock.playerShares, null, opts)).toBe(true);
      expect(stock.playerShares).toBe(0);
      expect(stock.playerAvgPx).toBe(0);

      // Full liquidation of 0.4 Long shares
      stock.playerShares = 0.4;
      stock.playerAvgPx = 1000;
      expect(sellStock(stock, stock.playerShares, null, opts)).toBe(true);
      expect(stock.playerShares).toBe(0);
      expect(stock.playerAvgPx).toBe(0);

      // Full liquidation of 10.4 Short shares
      stock.playerShortShares = 10.4;
      stock.playerAvgShortPx = 1000;
      expect(sellShort(stock, stock.playerShortShares, null, opts)).toBe(true);
      expect(stock.playerShortShares).toBe(0);
      expect(stock.playerAvgShortPx).toBe(0);

      // Full liquidation of 0.4 Short shares
      stock.playerShortShares = 0.4;
      stock.playerAvgShortPx = 1000;
      expect(sellShort(stock, stock.playerShortShares, null, opts)).toBe(true);
      expect(stock.playerShortShares).toBe(0);
      expect(stock.playerAvgShortPx).toBe(0);

      // Partial sale semantics preserved: selling 0.4 when holding 10 rounds to 0 -> returns false
      stock.playerShares = 10;
      stock.playerAvgPx = 1000;
      expect(sellStock(stock, 0.4, null, opts)).toBe(false);
      expect(stock.playerShares).toBe(10);

      stock.playerShortShares = 10;
      stock.playerAvgShortPx = 1000;
      expect(sellShort(stock, 0.4, null, opts)).toBe(false);
      expect(stock.playerShortShares).toBe(10);
    });
  });

  describe("Bug 6 — StockMarketHelpers calculateBuyMaxAmount IEEE-754 overrun, invalid PositionType, & negative shareTxUntilMovement", () => {
    test("calculateBuyMaxAmount never returns a share count whose getBuyTransactionCost exceeds Player.money", () => {
      const opts = { suppressDialog: true };

      // Confirmed real IEEE-754 overrun case #1 (Long)
      const stock1 = makeStock({ initPrice: 661, spreadPerc: 0.3, marketCap: 5e11 });
      const money1 = 8284525.134999999;
      Player.money = money1;
      const maxLong1 = calculateBuyMaxAmount(stock1, PositionType.Long, money1);
      expect(maxLong1).toBeGreaterThan(0);
      const costLong1 = getBuyTransactionCost(stock1, maxLong1, PositionType.Long);
      expect(costLong1).not.toBeNull();
      expect(costLong1 as number).toBeLessThanOrEqual(money1);
      expect(buyStock(stock1, maxLong1, null, opts)).toBe(true);
      expect(stock1.playerShares).toBe(maxLong1);

      // Confirmed real IEEE-754 overrun case #2 (simulated float tick price)
      const stock2 = makeStock({ initPrice: 17000, spreadPerc: 0.3, marketCap: 5e11 });
      stock2.changePrice(17063.1098765413);
      const money2 = 955714.9603085461;
      Player.money = money2;
      const maxLong2 = calculateBuyMaxAmount(stock2, PositionType.Long, money2);
      expect(maxLong2).toBeGreaterThan(0);
      const costLong2 = getBuyTransactionCost(stock2, maxLong2, PositionType.Long);
      expect(costLong2).not.toBeNull();
      expect(costLong2 as number).toBeLessThanOrEqual(money2);
      expect(buyStock(stock2, maxLong2, null, opts)).toBe(true);

      // Short position overrun invariant
      const bid = stock1.getBidPrice();
      const rawShortCost = 12345 * bid + StockMarketConstants.StockMarketCommission;
      const buf = new Float64Array([rawShortCost]);
      const u64 = new BigUint64Array(buf.buffer);
      u64[0] -= 1n;
      const moneyShort = buf[0];
      Player.money = moneyShort;
      const maxShort = calculateBuyMaxAmount(stock1, PositionType.Short, moneyShort);
      expect(maxShort).toBeGreaterThan(0);
      const costShort = getBuyTransactionCost(stock1, maxShort, PositionType.Short);
      expect(costShort).not.toBeNull();
      expect(costShort as number).toBeLessThanOrEqual(moneyShort);
      expect(shortStock(stock1, maxShort, null, opts)).toBe(true);

      // Huge finite money > Number.MAX_SAFE_INTEGER terminates cleanly with finite affordable count
      const hugeMax = calculateBuyMaxAmount(stock1, PositionType.Long, 1e30);
      expect(Number.isFinite(hugeMax)).toBe(true);
      expect(hugeMax).toBeGreaterThan(0);
    });

    test("getBuyTransactionCost, getSellTransactionGain, and calculateBuyMaxAmount reject invalid PositionType", () => {
      const ecp = getStockOrThrow("ECP");
      ecp.changePrice(500);
      ecp.playerAvgShortPx = 500;

      for (const badPos of ["INVALID", "", undefined, null] as unknown as PositionType[]) {
        expect(getBuyTransactionCost(ecp, 10, badPos)).toBeNull();
        expect(getSellTransactionGain(ecp, 10, badPos)).toBeNull();
        expect(calculateBuyMaxAmount(ecp, badPos, 1e9)).toBe(0);
      }
    });

    test("processTransactionForecastMovement self-heals negative shareTxUntilMovement instead of amplifying movement", () => {
      const stock = makeStock({ otlkMag: 20, shareTxForMovement: 5000 });
      stock.shareTxUntilMovement = -50_000;

      // Buying 100 shares (far below shareTxForMovement=5000) must NOT trigger 10+ movements from negative residue
      processTransactionForecastMovement(stock, 100);
      expect(stock.otlkMag).toBe(20);
      expect(stock.shareTxUntilMovement).toBe(4900);
    });
  });

  describe("Bug 7 — ns.stock.getForecast, Stock forecast methods, and ns.stock.getBonusTime boundary safety", () => {
    test("ns.stock.getForecast and Stock.getAbsoluteForecast clamp out-of-range and non-finite otlkMag", () => {
      const ns = getNS();
      const ecp = getStockOrThrow("ECP");

      for (const badMag of [Number.NaN, Infinity, -Infinity, 200, -200]) {
        ecp.b = true;
        ecp.otlkMag = badMag;
        const abs = ecp.getAbsoluteForecast();
        const f = ns.stock.getForecast("ECP");
        expect(Number.isFinite(abs)).toBe(true);
        expect(abs).toBeGreaterThanOrEqual(0);
        expect(abs).toBeLessThanOrEqual(100);
        expect(Number.isFinite(f)).toBe(true);
        expect(f).toBeGreaterThanOrEqual(0);
        expect(f).toBeLessThanOrEqual(1);
        expect(f).toBeCloseTo(abs / 100, 12);
      }
    });

    test("Stock.flipForecastForecast clamps out-of-range values and Stock.cycleForecast rejects negative changeAmt", () => {
      const ecp = getStockOrThrow("ECP");

      ecp.otlkMagForecast = 150;
      ecp.flipForecastForecast();
      expect(ecp.otlkMagForecast).toBeGreaterThanOrEqual(0);
      expect(ecp.otlkMagForecast).toBeLessThanOrEqual(100);

      ecp.otlkMagForecast = -50;
      ecp.flipForecastForecast();
      expect(ecp.otlkMagForecast).toBeGreaterThanOrEqual(0);
      expect(ecp.otlkMagForecast).toBeLessThanOrEqual(100);

      ecp.b = true;
      ecp.otlkMag = 20;
      ecp.cycleForecast(-10);
      expect(ecp.b).toBe(true);
      expect(ecp.otlkMag).toBe(20);
    });

    test("ns.stock.getBonusTime returns 0 for corrupted non-finite or negative storedCycles", () => {
      const ns = getNS();
      for (const badCycles of [Number.NaN, Infinity, -Infinity, -50]) {
        StockMarket.storedCycles = badCycles;
        expect(ns.stock.getBonusTime()).toBe(0);
      }
      StockMarket.storedCycles = 10;
      expect(ns.stock.getBonusTime()).toBe(2000);
    });
  });

  describe("Bug 8 — StockMarket UI (PlaceOrderModal stale price, StockTicker <= 0 qty & rerender, StockTickerPositionText ∞%)", () => {
    test("PlaceOrderModal resets price state on submit and close so stale price cannot leak into subsequent opens", () => {
      const placeSpy = jest.fn();
      const onCloseSpy = jest.fn();

      // Open #1: type 500 and submit
      renderInTheme(
        React.createElement(PlaceOrderModal, {
          open: true,
          onClose: onCloseSpy,
          text: "Buy Limit",
          placeText: "Place Buy Limit Order",
          place: placeSpy,
        }),
      );
      const input1 = document.body.querySelector<HTMLInputElement>("input[placeholder='price']");
      expect(input1).not.toBeNull();
      act(() => {
        if (input1) setNativeInputValue(input1, "500");
      });
      const submitBtn1 = Array.from(document.body.querySelectorAll("button")).find((b) =>
        (b.textContent ?? "").includes("Place Buy Limit Order"),
      );
      expect(submitBtn1).toBeDefined();
      act(() => {
        submitBtn1?.click();
      });
      expect(placeSpy).toHaveBeenCalledTimes(1);
      expect(placeSpy).toHaveBeenCalledWith(500);
      expect(onCloseSpy).toHaveBeenCalledTimes(1);

      // Simulate close then reopen for a Sell Limit Order WITHOUT typing a new price
      const placeSellSpy = jest.fn();
      const renderIntoSameContainer = (open: boolean, place: (p: number) => void, placeText: string) => {
        if (!container || !testTheme) throw new Error("Missing test container/theme");
        act(() => {
          ReactDOM.render(
            React.createElement(
              ThemeProvider,
              { theme: testTheme as ReturnType<typeof buildTestTheme> },
              React.createElement(PlaceOrderModal, {
                open,
                onClose: onCloseSpy,
                text: "Sell Limit",
                placeText,
                place,
              }),
            ),
            container,
          );
        });
      };

      renderIntoSameContainer(false, placeSellSpy, "Place Sell Limit Order");
      renderIntoSameContainer(true, placeSellSpy, "Place Sell Limit Order");

      const input2 = document.body.querySelector<HTMLInputElement>("input[placeholder='price']");
      expect(input2?.value ?? "").toBe("");
      const submitBtn2 = Array.from(document.body.querySelectorAll("button")).find((b) =>
        (b.textContent ?? "").includes("Place Sell Limit Order"),
      );
      expect(submitBtn2).toBeDefined();
      act(() => {
        submitBtn2?.click();
      });
      // Clicking submit while visibly empty MUST NOT leak stale 500 from Order #1!
      expect(placeSellSpy).not.toHaveBeenCalled();

      // Also verify cancelling (closing without submitting) resets typed input
      act(() => {
        if (input2) setNativeInputValue(input2, "777");
      });
      renderIntoSameContainer(false, placeSellSpy, "Place Sell Limit Order");
      renderIntoSameContainer(true, placeSellSpy, "Place Sell Limit Order");
      const submitBtn3 = Array.from(document.body.querySelectorAll("button")).find((b) =>
        (b.textContent ?? "").includes("Place Sell Limit Order"),
      );
      act(() => {
        submitBtn3?.click();
      });
      expect(placeSellSpy).not.toHaveBeenCalled();
    });

    test("StockTicker rejects <= 0 quantity before opening PlaceOrderModal and calls rerenderAllTickers after placing orders", () => {
      const dialogSpy = jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
      const rerenderSpy = jest.fn();
      const ecp = getStockOrThrow("ECP");
      ecp.changePrice(1000);

      const root = renderInTheme(
        React.createElement(StockTicker, {
          orders: StockMarket.Orders.ECP,
          rerenderAllTickers: rerenderSpy,
          stock: ecp,
        }),
      );

      // Expand ticker
      const expandBtn = root.querySelector<HTMLElement>("div[role='button']");
      expect(expandBtn).not.toBeNull();
      act(() => {
        expandBtn?.click();
      });

      // Switch order type dropdown to Limit Order (second MUI Select inside ticker)
      const selectButtons = Array.from(root.querySelectorAll("[role='combobox']"));
      expect(selectButtons.length).toBeGreaterThanOrEqual(2);
      act(() => {
        selectButtons[1].dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      });
      const limitOption = Array.from(document.body.querySelectorAll("li[role='option']")).find(
        (li) => (li.textContent ?? "").trim() === "Limit Order",
      );
      expect(limitOption).toBeDefined();
      act(() => {
        (limitOption as HTMLElement).click();
      });

      // Enter invalid quantity 0 and click Buy -> must show dialog and NOT open PlaceOrderModal
      const qtyInput = root.querySelector<HTMLInputElement>("input[placeholder='Quantity (Shares)']");
      expect(qtyInput).not.toBeNull();
      act(() => {
        if (qtyInput) setNativeInputValue(qtyInput, "0");
      });
      const buyBtn = Array.from(root.querySelectorAll("button")).find((b) => (b.textContent ?? "").trim() === "Buy");
      expect(buyBtn).toBeDefined();
      act(() => {
        buyBtn?.click();
      });
      expect(dialogSpy).toHaveBeenCalled();
      expect(document.body.querySelector("input[placeholder='price']")).toBeNull();

      // Enter valid quantity 25 and place Limit Buy @ 500 -> must place order AND trigger rerenderAllTickers
      dialogSpy.mockClear();
      act(() => {
        if (qtyInput) setNativeInputValue(qtyInput, "25");
      });
      act(() => {
        buyBtn?.click();
      });
      const priceInput = document.body.querySelector<HTMLInputElement>("input[placeholder='price']");
      expect(priceInput).not.toBeNull();
      act(() => {
        if (priceInput) setNativeInputValue(priceInput, "500");
      });
      const placeBtn = Array.from(document.body.querySelectorAll("button")).find((b) =>
        (b.textContent ?? "").includes("Place Buy Limit Order"),
      );
      expect(placeBtn).toBeDefined();
      act(() => {
        placeBtn?.click();
      });
      expect(StockMarket.Orders.ECP).toHaveLength(1);
      expect(rerenderSpy).toHaveBeenCalledTimes(1);
    });

    test("StockTickerPositionText does not display ∞%, -∞%, or NaN on free Darknet shares or corrupted cost basis", () => {
      const ecp = getStockOrThrow("ECP");
      ecp.changePrice(1000);
      // Free shares granted by Darknet cache: playerShares > 0 with playerAvgPx = 0
      ecp.playerShares = 12;
      ecp.playerAvgPx = 0;
      ecp.playerShortShares = 12;
      ecp.playerAvgShortPx = 0;

      const root = renderInTheme(React.createElement(StockTickerPositionText, { stock: ecp }));
      const text = root.textContent ?? "";
      expect(text).not.toContain("∞");
      expect(text).not.toContain("NaN");

      // Also verify 0 shares with corrupted Infinity avgPx does not render $NaN
      ecp.playerShares = 0;
      ecp.playerAvgPx = Infinity;
      ecp.playerShortShares = 0;
      ecp.playerAvgShortPx = Number.NaN;
      const root2 = renderInTheme(React.createElement(StockTickerPositionText, { stock: ecp }));
      const text2 = root2.textContent ?? "";
      expect(text2).not.toContain("∞");
      expect(text2).not.toContain("NaN");
    });
  });
});
