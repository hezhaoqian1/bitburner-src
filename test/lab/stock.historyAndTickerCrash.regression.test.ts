/**
 * StockMarket Bug #3.2 & #3.6 Regression Suite:
 *   - Bug #3.2: Corrupted `Stock.priceHistory` (`null`, non-array, `[null, NaN, "bad"]`, >10 entries)
 *     and plain JSON `Stock`/`Order` without `ctor` crashing `Stock.jsonReviver`, `loadStockMarket`,
 *     `processStockPrices`, `getAskPrice`, and `<PriceHistoryChart />`.
 *   - Bug #3.6: `<StockTickerHeaderText />` unclamped `.repeat()` `RangeError` on large finite /
 *     negative / `NaN` / `Infinity` `otlkMag` (and overlong custom stock names/symbols), plus
 *     `<StockTickers />` / `<StockTickerOrderList />` / `OrderProcessing` missing `Object.hasOwn` /
 *     `Array.isArray` / `Order` guards on `StockMarket.Orders`.
 */

import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { createTheme, ThemeProvider } from "@mui/material/styles";
import type {} from "../../src/Themes/ui/Theme";

import { OrderType, PositionType } from "@enums";
import { Player } from "@player";
import { DarknetState } from "../../src/DarkNet/models/DarknetState";
import { Settings } from "../../src/Settings/Settings";
import { Order } from "../../src/StockMarket/Order";
import { processOrders } from "../../src/StockMarket/OrderProcessing";
import { Stock } from "../../src/StockMarket/Stock";
import {
  StockMarket,
  SymbolToStockMap,
  cancelOrder,
  deleteStockMarket,
  initStockMarket,
  loadStockMarket,
  placeOrder,
  processStockPrices,
} from "../../src/StockMarket/StockMarket";
import { StockMarketConstants } from "../../src/StockMarket/data/Constants";
import { TickerHeaderFormatData } from "../../src/StockMarket/data/TickerHeaderFormatData";
import { PriceHistoryChart } from "../../src/StockMarket/ui/PriceHistoryChart";
import { StockTickerHeaderText } from "../../src/StockMarket/ui/StockTickerHeaderText";
import { StockTickerOrderList } from "../../src/StockMarket/ui/StockTickerOrderList";
import { StockTickers } from "../../src/StockMarket/ui/StockTickers";
import { formatMoney, formatPercent } from "../../src/ui/formatNumber";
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

function makeCustomStock(overrides: {
  name?: string;
  symbol?: string;
  b?: boolean;
  otlkMag?: number;
  initPrice?: number;
  mv?: number;
}): Stock {
  return new Stock({
    b: overrides.b ?? true,
    initPrice: overrides.initPrice ?? 1000,
    marketCap: 1e9,
    mv: overrides.mv ?? 1,
    name: overrides.name ?? "CustomCorp",
    otlkMag: overrides.otlkMag ?? 10,
    spreadPerc: 1,
    shareTxForMovement: 1000,
    symbol: overrides.symbol ?? "CSTM",
  });
}

function parseJsonRecord(json: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(json);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("Expected JSON object");
  }
  return parsed as Record<string, unknown>;
}

describe("StockMarket Bug #3.2 & #3.6 — Corrupted priceHistory, StockTickerHeaderText .repeat(), & StockTickers Orders Guard", () => {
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
    DarknetState.stockPromotions = {};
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
    DarknetState.stockPromotions = {};
    jest.useRealTimers();
    jest.restoreAllMocks();
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
  });

  describe("1. Bug #3.2 — Stock.jsonReviver, loadStockMarket, and processStockPrices corrupted priceHistory recovery", () => {
    test.each<unknown>([null, "corrupt", 123, { bad: true }, true])(
      "Stock revival via JSON.parse(..., Reviver) sanitizes non-array priceHistory (%p) to []",
      (corruptHistory: unknown) => {
        const original = getStockOrThrow("ECP");
        const serialized = parseJsonRecord(JSON.stringify(original, Replacer));
        const data = serialized.data as Record<string, unknown>;
        data.priceHistory = corruptHistory;

        const revived: unknown = JSON.parse(JSON.stringify(serialized), Reviver);
        expect(revived).toBeInstanceOf(Stock);
        if (revived instanceof Stock) {
          expect(Array.isArray(revived.priceHistory)).toBe(true);
          expect(revived.priceHistory).toStrictEqual([]);
        }
      },
    );

    test("Stock revival filters corrupt entries ([null, 'bad', NaN/0/-price, out-of-range timeMs]) and caps to last 10 valid points", () => {
      const original = getStockOrThrow("ECP");
      const serialized = parseJsonRecord(JSON.stringify(original, Replacer));
      const data = serialized.data as Record<string, unknown>;

      const validEntry = { timeMs: 1_700_000_000_000, price: 250.5 };
      data.priceHistory = [
        null,
        "bad",
        42,
        {},
        { timeMs: null, price: 100 },
        { timeMs: 1_700_000_000_000, price: null },
        { timeMs: 1_700_000_000_000, price: 0 },
        { timeMs: 1_700_000_000_000, price: -50 },
        { timeMs: 1e20, price: 100 },
        validEntry,
      ];

      const revived: unknown = JSON.parse(JSON.stringify(serialized), Reviver);
      expect(revived).toBeInstanceOf(Stock);
      if (revived instanceof Stock) {
        expect(revived.priceHistory).toStrictEqual([validEntry]);
      }

      // Overlong valid priceHistory (> 10 entries) caps to the last 10 entries
      const manyValid = Array.from({ length: 15 }, (_, idx) => ({
        timeMs: 1_700_000_000_000 + idx * 4000,
        price: 100 + idx,
      }));
      data.priceHistory = manyValid;
      const revivedCapped: unknown = JSON.parse(JSON.stringify(serialized), Reviver);
      expect(revivedCapped).toBeInstanceOf(Stock);
      if (revivedCapped instanceof Stock) {
        expect(revivedCapped.priceHistory).toHaveLength(10);
        expect(revivedCapped.priceHistory).toStrictEqual(manyValid.slice(-10));
      }

      // Legacy save omitting priceHistory altogether revives cleanly to []
      delete data.priceHistory;
      const revivedLegacy: unknown = JSON.parse(JSON.stringify(serialized), Reviver);
      expect(revivedLegacy).toBeInstanceOf(Stock);
      if (revivedLegacy instanceof Stock) {
        expect(revivedLegacy.priceHistory).toStrictEqual([]);
      }
    });

    test("loadStockMarket with priceHistory: null and [null, 'bad', valid] preserves portfolio and ticks cleanly", () => {
      const ecp = getStockOrThrow("ECP");
      ecp.playerShares = 420;
      ecp.playerAvgPx = 1234.5;
      const mgcp = getStockOrThrow("MGCP");
      mgcp.playerShares = 150;

      const rawSave = parseJsonRecord(JSON.stringify(StockMarket, Replacer));
      const ecpEnvelope = rawSave["ECorp"] as Record<string, unknown>;
      const ecpData = ecpEnvelope.data as Record<string, unknown>;
      ecpData.priceHistory = null;

      const mgcpEnvelope = rawSave["MegaCorp"] as Record<string, unknown>;
      const mgcpData = mgcpEnvelope.data as Record<string, unknown>;
      const validPoint = { timeMs: 1_700_000_000_000, price: 999 };
      mgcpData.priceHistory = [null, "bad", { timeMs: 1000, price: null }, validPoint];

      const errSpy = jest.spyOn(console, "error");
      loadStockMarket(JSON.stringify(rawSave));

      // Portfolio must be preserved (NOT reset) and priceHistory sanitized
      expect(errSpy).not.toHaveBeenCalled();
      const loadedEcp = getStockOrThrow("ECP");
      const loadedMgcp = getStockOrThrow("MGCP");
      expect(loadedEcp.playerShares).toBe(420);
      expect(loadedEcp.playerAvgPx).toBe(1234.5);
      expect(loadedEcp.priceHistory).toStrictEqual([]);
      expect(loadedMgcp.playerShares).toBe(150);
      expect(loadedMgcp.priceHistory).toStrictEqual([validPoint]);

      // Ticking StockMarket must NOT crash and must append finite positive entries
      StockMarket.lastUpdate = Date.now() - StockMarketConstants.msPerStockUpdateMin - 1000;
      StockMarket.storedCycles = 0;
      expect(() => processStockPrices(30)).not.toThrow();

      expect(loadedEcp.priceHistory).toHaveLength(1);
      expect(Number.isFinite(loadedEcp.priceHistory[0].price)).toBe(true);
      expect(loadedEcp.priceHistory[0].price).toBeGreaterThan(0);
      expect(loadedMgcp.priceHistory).toHaveLength(2);
      expect(loadedMgcp.priceHistory[0]).toStrictEqual(validPoint);
      expect(Number.isFinite(loadedMgcp.priceHistory[1].price)).toBe(true);
    });

    test("processStockPrices self-heals runtime-corrupted priceHistory (null, non-array, [null, NaN, 'bad'])", () => {
      const ecp = getStockOrThrow("ECP");
      const mgcp = getStockOrThrow("MGCP");
      const validPoint = { timeMs: 1_700_000_000_000, price: 500 };

      Reflect.set(ecp, "priceHistory", null);
      Reflect.set(mgcp, "priceHistory", [
        null,
        Number.NaN,
        "bad",
        { timeMs: Number.NaN, price: 100 },
        { timeMs: 1_700_000_000_000, price: Number.POSITIVE_INFINITY },
        validPoint,
      ]);

      StockMarket.lastUpdate = Date.now() - StockMarketConstants.msPerStockUpdateMin - 1000;
      StockMarket.storedCycles = 0;

      expect(() => processStockPrices(30)).not.toThrow();

      expect(Array.isArray(ecp.priceHistory)).toBe(true);
      expect(ecp.priceHistory).toHaveLength(1);
      expect(Number.isFinite(ecp.priceHistory[0].price)).toBe(true);
      expect(ecp.priceHistory[0].price).toBeGreaterThan(0);

      expect(mgcp.priceHistory).toHaveLength(2);
      expect(mgcp.priceHistory[0]).toStrictEqual(validPoint);
      expect(Number.isFinite(mgcp.priceHistory[1].price)).toBe(true);
      expect(mgcp.priceHistory[1].price).toBeGreaterThan(0);
    });

    test("loadStockMarket hydrates plain JSON Stock and Order without ctor so getAskPrice, SymbolToStockMap, cancelOrder, and processStockPrices work", () => {
      const ecp = getStockOrThrow("ECP");
      ecp.changePrice(1000);
      expect(placeOrder(ecp, 25, 500, OrderType.LimitBuy, PositionType.Long)).toBe(true);

      const rawSave = parseJsonRecord(JSON.stringify(StockMarket, Replacer));

      // Strip ctor wrapper from ECorp Stock AND corrupt its priceHistory to null
      const ecpEnvelope = rawSave["ECorp"] as Record<string, unknown>;
      const plainEcp = { ...(ecpEnvelope.data as Record<string, unknown>), priceHistory: null };
      rawSave["ECorp"] = plainEcp;

      // Strip ctor wrapper from ECP's Order
      const rawOrders = rawSave.Orders as Record<string, unknown>;
      const ecpOrders = rawOrders["ECP"] as Record<string, unknown>[];
      rawOrders["ECP"] = [{ ...(ecpOrders[0].data as Record<string, unknown>) }];

      const errSpy = jest.spyOn(console, "error");
      loadStockMarket(JSON.stringify(rawSave));

      expect(errSpy).not.toHaveBeenCalled();
      const loadedEcp = StockMarket["ECorp"];
      expect(loadedEcp).toBeInstanceOf(Stock);
      expect(SymbolToStockMap["ECP"]).toBe(loadedEcp);
      expect(loadedEcp.priceHistory).toStrictEqual([]);

      // Stock prototype methods and ns.stock.getAskPrice must work without TypeError
      expect(() => loadedEcp.getAskPrice()).not.toThrow();
      expect(Number.isFinite(loadedEcp.getAskPrice())).toBe(true);
      expect(loadedEcp.getAskPrice()).toBeGreaterThan(0);
      const ns = getNS();
      expect(ns.stock.getAskPrice("ECP")).toBe(loadedEcp.getAskPrice());

      // Hydrated Order must be instanceof Order and cancellable by object reference
      expect(StockMarket.Orders["ECP"]).toHaveLength(1);
      const loadedOrder = StockMarket.Orders["ECP"][0];
      expect(loadedOrder).toBeInstanceOf(Order);
      expect(cancelOrder({ order: loadedOrder })).toBe(true);
      expect(StockMarket.Orders["ECP"]).toHaveLength(0);

      // processStockPrices must tick hydrated ECorp cleanly
      StockMarket.lastUpdate = Date.now() - StockMarketConstants.msPerStockUpdateMin - 1000;
      StockMarket.storedCycles = 0;
      expect(() => processStockPrices(30)).not.toThrow();
      expect(loadedEcp.priceHistory).toHaveLength(1);
    });

    test("Stock.jsonReviver and loadStockMarket block __proto__ prototype stripping, constructor overwrite, and method shadowing", () => {
      const ecp = getStockOrThrow("ECP");
      ecp.changePrice(1000);
      expect(placeOrder(ecp, 25, 500, OrderType.LimitBuy, PositionType.Long)).toBe(true);

      // Direct Reviver attack: __proto__: null & method shadowing inside ctor: "Stock"
      const directStockJson = JSON.stringify(ecp, Replacer).replace(
        '"data":{',
        '"data":{"__proto__":null,"constructor":"evil","getAskPrice":"boom","changePrice":123,',
      );
      const directRevived: unknown = JSON.parse(directStockJson, Reviver);
      expect(directRevived).toBeInstanceOf(Stock);
      if (directRevived instanceof Stock) {
        expect(Object.getPrototypeOf(directRevived)).toBe(Stock.prototype);
        expect(directRevived.constructor).toBe(Stock);
        expect(typeof directRevived.getAskPrice).toBe("function");
        expect(typeof directRevived.changePrice).toBe("function");
        expect(directRevived.getAskPrice()).toBeGreaterThan(0);
        expect(parseJsonRecord(JSON.stringify(directRevived, Replacer)).ctor).toBe("Stock");
      }

      // Direct Reviver attack: __proto__: {} & constructor overwrite inside ctor: "Order"
      const directOrderJson = JSON.stringify(StockMarket.Orders["ECP"][0], Replacer).replace(
        '"data":{',
        '"data":{"__proto__":{},"constructor":"evil",',
      );
      const directOrder: unknown = JSON.parse(directOrderJson, Reviver);
      expect(directOrder).toBeInstanceOf(Order);
      if (directOrder instanceof Order) {
        expect(Object.getPrototypeOf(directOrder)).toBe(Order.prototype);
        expect(directOrder.constructor).toBe(Order);
        expect(parseJsonRecord(JSON.stringify(directOrder, Replacer)).ctor).toBe("Order");
      }

      // Full loadStockMarket attack: plain JSON Stock & Order with __proto__ / method shadowing / constructor
      const rawSave = parseJsonRecord(JSON.stringify(StockMarket, Replacer));
      const ecpEnvelope = rawSave["ECorp"] as Record<string, unknown>;
      rawSave["ECorp"] = { ...(ecpEnvelope.data as Record<string, unknown>) };
      const rawOrders = rawSave.Orders as Record<string, unknown>;
      const ecpOrders = rawOrders["ECP"] as Record<string, unknown>[];
      rawOrders["ECP"] = [{ ...(ecpOrders[0].data as Record<string, unknown>) }];

      const poisonedJson = JSON.stringify(rawSave)
        .replace('"ECorp":{', '"ECorp":{"__proto__":{},"constructor":"evil","getAskPrice":"boom","changePrice":123,')
        .replace('"ECP":[{', '"ECP":[{"__proto__":null,"constructor":"evil",');

      const errSpy = jest.spyOn(console, "error");
      loadStockMarket(poisonedJson);

      expect(errSpy).not.toHaveBeenCalled();
      const loadedEcp = StockMarket["ECorp"];
      expect(loadedEcp).toBeInstanceOf(Stock);
      expect(Object.getPrototypeOf(loadedEcp)).toBe(Stock.prototype);
      expect(loadedEcp.constructor).toBe(Stock);
      expect(SymbolToStockMap["ECP"]).toBe(loadedEcp);
      const ns = getNS();
      expect(() => ns.stock.getAskPrice("ECP")).not.toThrow();
      expect(ns.stock.getAskPrice("ECP")).toBeGreaterThan(0);

      StockMarket.lastUpdate = Date.now() - StockMarketConstants.msPerStockUpdateMin - 1000;
      StockMarket.storedCycles = 0;
      expect(() => processStockPrices(30)).not.toThrow();

      expect(StockMarket.Orders["ECP"]).toHaveLength(1);
      const loadedOrder = StockMarket.Orders["ECP"][0];
      expect(loadedOrder).toBeInstanceOf(Order);
      expect(Object.getPrototypeOf(loadedOrder)).toBe(Order.prototype);
      expect(loadedOrder.constructor).toBe(Order);
      expect(cancelOrder({ order: loadedOrder })).toBe(true);
    });

    test("loadStockMarket does not hydrate unvalidated prefix-colliding keys into phantom Stocks or reset save", () => {
      const ecp = getStockOrThrow("ECP");
      ecp.playerShares = 77;
      const rawSave = parseJsonRecord(JSON.stringify(StockMarket, Replacer));
      rawSave["OrdersExtra"] = {};
      rawSave["lastUpdateBackup"] = 123;

      const errSpy = jest.spyOn(console, "error");
      loadStockMarket(JSON.stringify(rawSave));

      expect(errSpy).not.toHaveBeenCalled();
      expect(getStockOrThrow("ECP").playerShares).toBe(77);
      expect(StockMarket["OrdersExtra"]).not.toBeInstanceOf(Stock);
      expect(StockMarket["lastUpdateBackup"]).not.toBeInstanceOf(Stock);

      // Plain-JSON Stock under top-level key "__proto__" must hydrate safely without mutating StockMarket's prototype
      const protoSaveObj = parseJsonRecord(JSON.stringify(StockMarket, Replacer));
      const sampleEcp = (protoSaveObj["ECorp"] as Record<string, unknown>).data as Record<string, unknown>;
      const protoPlainStock = { ...sampleEcp, name: "ProtoTopCorp", symbol: "PTOP" };
      const protoTopJson = JSON.stringify(protoSaveObj).replace(
        "{",
        `{"__proto__":${JSON.stringify(protoPlainStock)},`,
      );
      loadStockMarket(protoTopJson);
      expect(Object.getPrototypeOf(StockMarket)).toBe(Object.prototype);
      expect(Object.hasOwn(StockMarket, "__proto__")).toBe(true);
      expect(StockMarket["__proto__"]).toBeInstanceOf(Stock);
      expect(StockMarket["__proto__"].getAskPrice()).toBeGreaterThan(0);
    });

    test("processStockPrices, Stock.jsonReviver, and PriceHistoryChart handle sparse arrays and prototype-inherited entries", () => {
      const ecp = getStockOrThrow("ECP");
      const validPoint = { timeMs: 1_700_000_000_000, price: 250 };
      const inheritedPoint = Object.create({ timeMs: 1_700_000_004_000, price: 300 }) as unknown;

      const sparseHistory: unknown[] = [];
      sparseHistory[2] = validPoint;
      sparseHistory[4] = inheritedPoint;
      Reflect.set(ecp, "priceHistory", sparseHistory);

      // PriceHistoryChart filters sparse holes & inherited entries cleanly
      const root = renderInTheme(React.createElement(PriceHistoryChart, { stock: ecp }));
      expect(root.querySelectorAll("circle")).toHaveLength(1);

      // Stock.jsonReviver rejects prototype-inherited entries, array-with-expando entries, and sparse holes
      const arrayWithExpando = Object.assign([], { timeMs: 1_700_000_008_000, price: 350 });
      sparseHistory[5] = arrayWithExpando;
      const revived = Stock.jsonReviver({
        ctor: "Stock",
        data: { ...ecp, priceHistory: sparseHistory },
      });
      expect(revived.priceHistory).toStrictEqual([validPoint]);

      // processStockPrices compacts sparse holes & removes inherited entries, then appends new valid tick
      StockMarket.lastUpdate = Date.now() - StockMarketConstants.msPerStockUpdateMin - 1000;
      StockMarket.storedCycles = 0;
      expect(() => processStockPrices(30)).not.toThrow();
      expect(ecp.priceHistory).toHaveLength(2);
      expect(ecp.priceHistory[0]).toStrictEqual(validPoint);
      expect(Number.isFinite(ecp.priceHistory[1].price)).toBe(true);
    });
  });

  describe("2. Bug #3.2 — <PriceHistoryChart /> corrupted priceHistory render & hover safety", () => {
    test.each<unknown>([null, undefined, "bad", 42, {}])(
      "PriceHistoryChart renders cleanly without throwing when stock.priceHistory is non-array (%p)",
      (corruptHistory: unknown) => {
        const ecp = getStockOrThrow("ECP");
        Reflect.set(ecp, "priceHistory", corruptHistory);

        const root = renderInTheme(React.createElement(PriceHistoryChart, { stock: ecp }));
        const polylines = root.querySelectorAll("polyline");
        expect(polylines.length).toBeGreaterThan(0);
        expect(polylines[0].getAttribute("points")).toBe("");
        expect(root.querySelectorAll("circle")).toHaveLength(0);
      },
    );

    test("PriceHistoryChart filters out null/NaN/string/non-finite/non-positive entries without NaN SVG points", () => {
      const ecp = getStockOrThrow("ECP");
      const valid1 = { timeMs: 1_700_000_000_000, price: 100 };
      const valid2 = { timeMs: 1_700_000_004_000, price: 200 };
      Reflect.set(ecp, "priceHistory", [
        null,
        Number.NaN,
        "bad",
        { timeMs: Number.NaN, price: 150 },
        { timeMs: 1_700_000_001_000, price: Number.NaN },
        { timeMs: 1_700_000_002_000, price: Number.POSITIVE_INFINITY },
        { timeMs: 1_700_000_003_000, price: -10 },
        valid1,
        valid2,
      ]);

      const root = renderInTheme(React.createElement(PriceHistoryChart, { stock: ecp }));
      const polyline = root.querySelector("polyline");
      expect(polyline).not.toBeNull();
      const pointsAttr = polyline?.getAttribute("points") ?? "";
      expect(pointsAttr).not.toContain("NaN");
      expect(pointsAttr).not.toContain("Infinity");

      const circles = Array.from(root.querySelectorAll("circle"));
      expect(circles).toHaveLength(2);
      for (const circle of circles) {
        expect(Number.isFinite(Number(circle.getAttribute("cx")))).toBe(true);
        expect(Number.isFinite(Number(circle.getAttribute("cy")))).toBe(true);
      }

      // Hovering over a valid circle and moving over the invisible hit polyline must not throw
      expect(() => {
        act(() => {
          circles[0].dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
        });
      }).not.toThrow();

      const hitPolyline = root.querySelectorAll("polyline")[1];
      const svg = root.querySelector("svg");
      expect(hitPolyline).toBeDefined();
      expect(svg).not.toBeNull();
      if (hitPolyline && svg) {
        // Zero-width bounding box (unlaid-out SVG) must safely no-op
        jest.spyOn(svg, "getBoundingClientRect").mockReturnValue({
          left: 0,
          top: 0,
          right: 0,
          bottom: 0,
          width: 0,
          height: 0,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        });
        expect(() => {
          act(() => {
            hitPolyline.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: 100 }));
          });
        }).not.toThrow();

        // Valid bounding box must snap to nearest valid point without crashing
        jest.spyOn(svg, "getBoundingClientRect").mockReturnValue({
          left: 0,
          top: 0,
          right: 720,
          bottom: 280,
          width: 720,
          height: 280,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        });
        expect(() => {
          act(() => {
            hitPolyline.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: 700 }));
          });
        }).not.toThrow();
      }
    });

    test("PriceHistoryChart handles all-corrupt priceHistory array cleanly with 0 circles and no NaN", () => {
      const ecp = getStockOrThrow("ECP");
      Reflect.set(ecp, "priceHistory", [null, Number.NaN, "bad", { timeMs: 1000, price: Number.NaN }]);

      const root = renderInTheme(React.createElement(PriceHistoryChart, { stock: ecp }));
      const polyline = root.querySelector("polyline");
      expect(polyline?.getAttribute("points")).toBe("");
      expect(root.querySelectorAll("circle")).toHaveLength(0);
    });

    test("PriceHistoryChart does not throw RangeError (call stack overflow) on huge runtime priceHistory arrays and caps rendered points to 10", () => {
      const ecp = getStockOrThrow("ECP");
      const hugeHistory = Array.from({ length: 150_000 }, (_, i) => ({
        timeMs: 1_700_000_000_000 + i * 1000,
        price: 100 + (i % 50),
      }));
      ecp.priceHistory = hugeHistory;

      const root = renderInTheme(React.createElement(PriceHistoryChart, { stock: ecp }));
      const polyline = root.querySelector("polyline");
      expect(polyline).not.toBeNull();
      const pointsAttr = polyline?.getAttribute("points") ?? "";
      expect(pointsAttr).not.toContain("NaN");
      expect(pointsAttr).not.toContain("Infinity");
      expect(root.querySelectorAll("circle")).toHaveLength(10);
    });
  });

  describe("3. Bug #3.6 — <StockTickerHeaderText /> unclamped .repeat() RangeError guard & vanilla parity", () => {
    test.each([1e10, 1e15, Number.MAX_VALUE, -1e10, -1e15, -Number.MAX_VALUE])(
      "does not throw RangeError on large finite otlkMag = %p and clamps forecast indicators to 6 symbols",
      (extremeMag: number) => {
        Player.has4SData = true;
        const stock = makeCustomStock({ name: "ECorp", symbol: "ECP", b: true, otlkMag: extremeMag });

        const root = renderInTheme(React.createElement(StockTickerHeaderText, { stock }));
        const text = root.textContent ?? "";
        const expectedTail = extremeMag < 0 ? "Price Forecast: ------" : "Price Forecast: ++++++";
        expect(text.endsWith(expectedTail)).toBe(true);
      },
    );

    test.each([Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NaN])(
      "does not throw RangeError on non-finite otlkMag = %p and falls back cleanly to 1 indicator symbol",
      (nonFiniteMag: number) => {
        Player.has4SData = true;
        const bullStock = makeCustomStock({ name: "ECorp", symbol: "ECP", b: true, otlkMag: nonFiniteMag });
        const rootBull = renderInTheme(React.createElement(StockTickerHeaderText, { stock: bullStock }));
        expect((rootBull.textContent ?? "").endsWith("Price Forecast: +")).toBe(true);

        const bearStock = makeCustomStock({ name: "ECorp", symbol: "ECP", b: false, otlkMag: nonFiniteMag });
        const rootBear = renderInTheme(React.createElement(StockTickerHeaderText, { stock: bearStock }));
        expect((rootBear.textContent ?? "").endsWith("Price Forecast: -")).toBe(true);
      },
    );

    test("does not throw RangeError when a custom/unknown stock has an overlong name or symbol", () => {
      Player.has4SData = true;
      const longStock = makeCustomStock({
        name: "VeryLongCustomCorporationNameExceedingAllVanillaNames".repeat(2),
        symbol: "SUPERLONGSYMBOL",
        b: true,
        otlkMag: 15,
      });

      const root = renderInTheme(React.createElement(StockTickerHeaderText, { stock: longStock }));
      const text = root.textContent ?? "";
      expect(text).toContain("SUPERLONGSYMBOL");
      expect(text.endsWith("Price Forecast: ++")).toBe(true);
    });

    test("preserves 100% exact vanilla header text for all normal gameplay otlkMag values ([-50, 50]) and without 4S data", () => {
      const cases: readonly { b: boolean; otlkMag: number; expectedForecast: string }[] = [
        { b: true, otlkMag: 0, expectedForecast: "+" },
        { b: false, otlkMag: 0, expectedForecast: "-" },
        { b: true, otlkMag: 9.9, expectedForecast: "+" },
        { b: true, otlkMag: 10, expectedForecast: "++" },
        { b: true, otlkMag: 19, expectedForecast: "++" },
        { b: true, otlkMag: 25, expectedForecast: "+++" },
        { b: true, otlkMag: 35, expectedForecast: "++++" },
        { b: true, otlkMag: 45, expectedForecast: "+++++" },
        { b: true, otlkMag: 50, expectedForecast: "++++++" },
        { b: false, otlkMag: 50, expectedForecast: "------" },
        { b: true, otlkMag: -15, expectedForecast: "--" },
        { b: false, otlkMag: -50, expectedForecast: "++++++" },
      ];

      Player.has4SData = true;
      for (const tc of cases) {
        const stock = makeCustomStock({
          name: "ECorp",
          symbol: "ECP",
          b: tc.b,
          otlkMag: tc.otlkMag,
          initPrice: 25000,
          mv: 0.4,
        });
        const root = renderInTheme(React.createElement(StockTickerHeaderText, { stock }));
        const expectedSpaces = " ".repeat(
          1 +
            TickerHeaderFormatData.longestName -
            "ECorp".length +
            (TickerHeaderFormatData.longestSymbol - "ECP".length),
        );
        const priceStr = formatMoney(stock.price);
        const spacesBeforePrice = " ".repeat(Math.max(0, 12 - priceStr.length));
        const expectedHeader =
          `ECorp${expectedSpaces}ECP -${spacesBeforePrice}${priceStr}` +
          ` - Volatility: ${formatPercent(0.4 / 100)} - Price Forecast: ${tc.expectedForecast}`;
        expect(root.textContent).toBe(expectedHeader);
      }

      Player.has4SData = false;
      const no4SStock = makeCustomStock({ name: "ECorp", symbol: "ECP", initPrice: 25000 });
      const rootNo4S = renderInTheme(React.createElement(StockTickerHeaderText, { stock: no4SStock }));
      expect(rootNo4S.textContent).not.toContain("Price Forecast:");
    });
  });

  describe("4. Bug #3.6 — <StockTickers />, <StockTickerOrderList />, & OrderProcessing non-array/prototype Orders guard", () => {
    test("StockTickers does not pass Object.prototype functions (hasOwnProperty/toString/constructor) into StockTicker or crash on expand/Portfolio mode", () => {
      deleteStockMarket();
      const protoSymbols = ["hasOwnProperty", "toString", "constructor", "valueOf", "__proto__"] as const;
      for (let i = 0; i < protoSymbols.length; ++i) {
        const sym = protoSymbols[i];
        // Keep name short so StockTickerHeaderText spacing is positive and this test isolates StockTickers's Orders lookup
        const s = makeCustomStock({ name: `P${i}`, symbol: sym, otlkMag: 10 });
        StockMarket[`P${i}`] = s;
      }
      StockMarket.Orders = {};

      const root = renderInTheme(React.createElement(StockTickers, { stockMarket: StockMarket }));

      // Expand every ticker button so StockTickerOrderList and PriceHistoryChart actually mount
      const listButtons = Array.from(root.querySelectorAll("div[role='button']"));
      expect(listButtons.length).toBe(protoSymbols.length);
      for (const btn of listButtons) {
        expect(() => {
          act(() => {
            (btn as HTMLElement).click();
          });
        }).not.toThrow();
      }

      // Switch to Portfolio mode: hasOwnProperty has Function.length === 1, which previously tricked Portfolio mode
      const portfolioToggle = Array.from(root.querySelectorAll("button")).find((b) =>
        (b.textContent ?? "").includes("Switch to 'Portfolio' Mode"),
      );
      expect(portfolioToggle).toBeDefined();
      act(() => {
        portfolioToggle?.click();
      });
      // None of the prototype-named stocks have shares or real own orders -> 0 tickers visible in Portfolio mode
      expect(root.querySelectorAll("div[role='button']")).toHaveLength(0);
    });

    test("StockTickers survives null/undefined Orders, non-array Orders[sym], inherited prototype Orders, and arrays containing null/bad elements", () => {
      const ecp = getStockOrThrow("ECP");
      const mgcp = getStockOrThrow("MGCP");
      const validOrder = new Order("ECP", 10, 1234, OrderType.LimitBuy, PositionType.Long);

      // Case A: StockMarket.Orders is null
      Reflect.set(StockMarket, "Orders", null);
      expect(() => {
        renderInTheme(React.createElement(StockTickers, { stockMarket: StockMarket }));
      }).not.toThrow();

      // Case B: Non-array entries, inherited prototype array, and mixed corrupt/valid array
      const inheritedOrder = new Order("MGCP", 77, 9999, OrderType.LimitSell, PositionType.Long);
      const ordersWithProto = Object.create({ MGCP: [inheritedOrder] }) as Record<string, unknown>;
      ordersWithProto["ECP"] = [null, "bad", undefined, validOrder];
      ordersWithProto["BLD"] = "corrupted-string";
      ordersWithProto["CLRK"] = { length: 2 };
      ordersWithProto["OMTK"] = 42;
      Reflect.set(StockMarket, "Orders", ordersWithProto);

      const root = renderInTheme(React.createElement(StockTickers, { stockMarket: StockMarket }));

      // Expand ECorp, MegaCorp, Blade Industries, Clarke Incorporated, OmniTek Incorporated
      const targetNames = ["ECorp", "MegaCorp", "Blade Industries", "Clarke Incorporated", "OmniTek Incorporated"];
      for (const name of targetNames) {
        const btn = Array.from(root.querySelectorAll("div[role='button']")).find((el) =>
          (el.textContent ?? "").includes(name),
        );
        expect(btn).toBeDefined();
        expect(() => {
          act(() => {
            (btn as HTMLElement).click();
          });
        }).not.toThrow();
      }

      // Valid ECP order must be rendered; inherited MGCP order must NOT be leaked
      expect(root.textContent ?? "").toContain("Limit Buy Order - Long Position");
      expect(root.textContent ?? "").not.toContain("Limit Sell Order - Long Position");

      // Also keep references used so lint is happy and positions remain untouched
      expect(ecp.playerShares).toBe(0);
      expect(mgcp.playerShares).toBe(0);
    });

    test("StockTickerOrderList directly guards non-array orders and non-Order elements without crashing", () => {
      const ecp = getStockOrThrow("ECP");
      const validOrder = new Order("ECP", 5, 100, OrderType.LimitBuy, PositionType.Long);

      const badFnOrders = Reflect.get(Object.prototype, "hasOwnProperty") as unknown as Order[];
      expect(() => {
        renderInTheme(React.createElement(StockTickerOrderList, { orders: badFnOrders, stock: ecp }));
      }).not.toThrow();

      const mixedOrders = [null, undefined, "bad", validOrder] as unknown as Order[];
      const root = renderInTheme(React.createElement(StockTickerOrderList, { orders: mixedOrders, stock: ecp }));
      expect(root.textContent ?? "").toContain("Limit Buy Order - Long Position");
    });

    test("processOrders ignores inherited prototype order books, protects __proto__ prototype, and skips null elements", () => {
      const ecp = getStockOrThrow("ECP");
      ecp.changePrice(100);
      const inheritedOrder = new Order("ECP", 10, 500, OrderType.LimitBuy, PositionType.Long);
      const inheritedBook = [inheritedOrder];
      const ordersWithProto = Object.create({ ECP: inheritedBook }) as typeof StockMarket.Orders;
      StockMarket.Orders = ordersWithProto;

      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      const refs = { stockMarket: StockMarket, symbolToStockMap: SymbolToStockMap };

      // Must NOT execute inherited order
      processOrders(ecp, OrderType.LimitBuy, PositionType.Long, refs);
      expect(ecp.playerShares).toBe(0);
      expect(inheritedBook).toHaveLength(1);
      expect(errSpy).toHaveBeenCalled();

      // Must NOT mutate Orders prototype when stock.symbol === "__proto__"
      const protoStock = makeCustomStock({ name: "ProtoCorp", symbol: "__proto__", initPrice: 100 });
      StockMarket.Orders = {};
      processOrders(protoStock, OrderType.LimitBuy, PositionType.Long, refs);
      expect(Object.getPrototypeOf(StockMarket.Orders)).toBe(Object.prototype);
      expect(Array.isArray(Object.getPrototypeOf(StockMarket.Orders))).toBe(false);
      expect(Object.hasOwn(StockMarket.Orders, "__proto__")).toBe(true);

      // Must skip null/corrupt entries and still execute valid Order in the same book
      const validOrder = new Order("ECP", 10, 500, OrderType.LimitBuy, PositionType.Long);
      StockMarket.Orders = {
        ECP: [null as unknown as Order, "bad" as unknown as Order, validOrder],
      };
      expect(() => processOrders(ecp, OrderType.LimitBuy, PositionType.Long, refs)).not.toThrow();
      expect(ecp.playerShares).toBe(10);
    });

    test("vanilla StockTickers renders valid stocks, orders, priceHistory, and Portfolio mode accurately", () => {
      const ecp = getStockOrThrow("ECP");
      ecp.changePrice(1000);
      ecp.priceHistory.push({ timeMs: 1_700_000_000_000, price: 950 }, { timeMs: 1_700_000_004_000, price: 1000 });
      expect(placeOrder(ecp, 15, 500, OrderType.LimitBuy, PositionType.Long)).toBe(true);

      const root = renderInTheme(React.createElement(StockTickers, { stockMarket: StockMarket }));
      const allButtons = Array.from(root.querySelectorAll("div[role='button']"));
      expect(allButtons.length).toBeGreaterThan(10);

      // Toggle to Portfolio mode -> only ECorp (has active order) should remain
      const portfolioToggle = Array.from(root.querySelectorAll("button")).find((b) =>
        (b.textContent ?? "").includes("Switch to 'Portfolio' Mode"),
      );
      expect(portfolioToggle).toBeDefined();
      act(() => {
        portfolioToggle?.click();
      });
      const portfolioButtons = Array.from(root.querySelectorAll("div[role='button']"));
      expect(portfolioButtons).toHaveLength(1);
      expect(portfolioButtons[0].textContent ?? "").toContain("ECorp");

      // Expand ECorp -> valid order and 2 price history circles are rendered
      act(() => {
        (portfolioButtons[0] as HTMLElement).click();
      });
      expect(root.textContent ?? "").toContain("Limit Buy Order - Long Position");
      expect(root.querySelectorAll("circle")).toHaveLength(2);
    });

    test("cancelOrder, placeOrder, processOrders, StockTickers, and ns.stock.getOrders survive primitive/Array Orders and null/sparse order elements", () => {
      const ecp = getStockOrThrow("ECP");
      const ns = getNS();
      const validOrder = new Order("ECP", 10, 500, OrderType.LimitBuy, PositionType.Long);

      // Corrupt element inside Orders["ECP"] must not crash cancelOrder(by-props) or ns.stock.getOrders()
      const sparseOrders: unknown[] = [];
      sparseOrders[0] = null;
      sparseOrders[1] = "bad";
      sparseOrders[3] = validOrder;
      Reflect.set(StockMarket, "Orders", { ECP: sparseOrders });

      expect(() => ns.stock.getOrders()).not.toThrow();
      expect(ns.stock.getOrders()).toStrictEqual({
        ECP: [{ shares: 10, price: 500, type: OrderType.LimitBuy, position: PositionType.Long }],
      });

      expect(() =>
        cancelOrder({
          stock: ecp,
          shares: 10,
          price: 500,
          type: OrderType.LimitBuy,
          pos: PositionType.Long,
        }),
      ).not.toThrow();
      expect(StockMarket.Orders["ECP"]).not.toContain(validOrder);

      // Primitive StockMarket.Orders ("corrupt") must not crash placeOrder, processOrders, or ns.stock.getOrders()
      const refs = { stockMarket: StockMarket, symbolToStockMap: SymbolToStockMap };
      Reflect.set(StockMarket, "Orders", "corrupt");
      expect(() => ns.stock.getOrders()).not.toThrow();
      expect(ns.stock.getOrders()).toStrictEqual({});
      expect(() => processOrders(ecp, OrderType.LimitBuy, PositionType.Long, refs)).not.toThrow();

      Reflect.set(StockMarket, "Orders", "corrupt");
      expect(() => placeOrder(ecp, 10, 500, OrderType.LimitBuy, PositionType.Long)).not.toThrow();
      expect(StockMarket.Orders["ECP"]).toHaveLength(1);

      // Array StockMarket.Orders must not leak index "0" into StockTickers or ns.stock.getOrders()
      deleteStockMarket();
      const zeroStock = makeCustomStock({ name: "ZeroCorp", symbol: "0", otlkMag: 10 });
      StockMarket["ZeroCorp"] = zeroStock;
      const leakedOrder = new Order("0", 99, 123, OrderType.LimitSell, PositionType.Long);
      Reflect.set(StockMarket, "Orders", [[leakedOrder]]);

      expect(ns.stock.getOrders()).toStrictEqual({});
      const root = renderInTheme(React.createElement(StockTickers, { stockMarket: StockMarket }));
      const portfolioToggle = Array.from(root.querySelectorAll("button")).find((b) =>
        (b.textContent ?? "").includes("Switch to 'Portfolio' Mode"),
      );
      expect(portfolioToggle).toBeDefined();
      act(() => {
        portfolioToggle?.click();
      });
      expect(root.querySelectorAll("div[role='button']")).toHaveLength(0);
    });
  });
});
