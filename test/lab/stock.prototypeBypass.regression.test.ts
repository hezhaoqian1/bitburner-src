import { OrderType, PositionType } from "@enums";
import { Player } from "@player";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import {
  getDarknetVolatilityMult,
  getDarkscapeNavigator,
  scaleDarknetVolatilityIncreases,
} from "../../src/DarkNet/effects/effects";
import { ResponseCodeEnum } from "../../src/DarkNet/Enums";
import { DarknetState } from "../../src/DarkNet/models/DarknetState";
import { getStockFromSymbol } from "../../src/NetscriptFunctions/StockMarket";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Settings } from "../../src/Settings/Settings";
import { Order } from "../../src/StockMarket/Order";
import { Stock } from "../../src/StockMarket/Stock";
import {
  StockMarket,
  SymbolToStockMap,
  cancelOrder,
  deleteStockMarket,
  initStockMarket,
  loadStockMarket,
  placeOrder,
} from "../../src/StockMarket/StockMarket";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { Replacer } from "../../src/utils/GenericReviver";
import { getMockedNetscriptContext, getNS, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

const PROTOTYPE_KEYS = ["toString", "constructor", "__proto__", "valueOf", "hasOwnProperty"] as const;

function expectNetscriptInvalidSymbolError(fn: () => unknown, symbol: string): void {
  let caught: unknown = undefined;
  let didThrow = false;
  try {
    fn();
  } catch (err: unknown) {
    didThrow = true;
    caught = err;
  }

  expect(didThrow).toBe(true);
  expect(caught).not.toBeInstanceOf(TypeError);
  expect(typeof caught).toBe("string");
  if (typeof caught === "string") {
    expect(caught).toContain("RUNTIME ERROR");
    expect(caught).toContain(`Invalid stock symbol: '${symbol}'`);
  }
}

describe("StockMarket Bug #3.1: Prototype-Property Bypass Regression", () => {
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
    deleteStockMarket();
    DarknetState.stockPromotions = {};
    jest.restoreAllMocks();
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
  });

  describe("ns.stock API rejects Object.prototype keys with clean Netscript errors", () => {
    test.each(PROTOTYPE_KEYS)(
      "rejects prototype key '%s' across all symbol-taking ns.stock methods without TypeError, NaN, or leaked values",
      (protoKey) => {
        const ns = getNS();

        expectNetscriptInvalidSymbolError(() => ns.stock.getAskPrice(protoKey), protoKey);
        expectNetscriptInvalidSymbolError(() => ns.stock.getBidPrice(protoKey), protoKey);
        expectNetscriptInvalidSymbolError(() => ns.stock.getPrice(protoKey), protoKey);
        expectNetscriptInvalidSymbolError(() => ns.stock.getForecast(protoKey), protoKey);
        expectNetscriptInvalidSymbolError(() => ns.stock.getVolatility(protoKey), protoKey);
        expectNetscriptInvalidSymbolError(() => ns.stock.getPosition(protoKey), protoKey);
        expectNetscriptInvalidSymbolError(() => ns.stock.getOrganization(protoKey), protoKey);
        expectNetscriptInvalidSymbolError(() => ns.stock.getMaxShares(protoKey), protoKey);
        expectNetscriptInvalidSymbolError(() => ns.stock.getPurchaseCost(protoKey, 10, PositionType.Long), protoKey);
        expectNetscriptInvalidSymbolError(() => ns.stock.getSaleGain(protoKey, 10, PositionType.Long), protoKey);
        expectNetscriptInvalidSymbolError(() => ns.stock.buyStock(protoKey, 10), protoKey);
        expectNetscriptInvalidSymbolError(() => ns.stock.sellStock(protoKey, 10), protoKey);
        expectNetscriptInvalidSymbolError(() => ns.stock.buyShort(protoKey, 10), protoKey);
        expectNetscriptInvalidSymbolError(() => ns.stock.sellShort(protoKey, 10), protoKey);
        expectNetscriptInvalidSymbolError(
          () => ns.stock.placeOrder(protoKey, 10, 100, OrderType.LimitBuy, PositionType.Long),
          protoKey,
        );
        expectNetscriptInvalidSymbolError(
          () => ns.stock.cancelOrder(protoKey, 10, 100, OrderType.LimitBuy, PositionType.Long),
          protoKey,
        );
        expectNetscriptInvalidSymbolError(() => ns.dnet.promoteStock(protoKey), protoKey);
      },
    );

    test("rejects prototype keys when the stock market is uninitialized", () => {
      deleteStockMarket();
      const ns = getNS();

      for (const protoKey of PROTOTYPE_KEYS) {
        expectNetscriptInvalidSymbolError(() => ns.stock.getAskPrice(protoKey), protoKey);
        expectNetscriptInvalidSymbolError(() => ns.stock.getPosition(protoKey), protoKey);
        expectNetscriptInvalidSymbolError(() => ns.stock.getOrganization(protoKey), protoKey);
      }
      expectNetscriptInvalidSymbolError(() => ns.stock.getPrice("ECP"), "ECP");
    });

    test("getStockFromSymbol rejects prototype keys and non-Stock own properties", () => {
      const ctx = getMockedNetscriptContext();

      for (const protoKey of PROTOTYPE_KEYS) {
        expectNetscriptInvalidSymbolError(() => getStockFromSymbol(ctx, protoKey), protoKey);
      }

      const fakeKey = "__NOT_A_STOCK__";
      Reflect.set(SymbolToStockMap, fakeKey, { name: "Fake", price: 42 });
      try {
        expectNetscriptInvalidSymbolError(() => getStockFromSymbol(ctx, fakeKey), fakeKey);
      } finally {
        Reflect.deleteProperty(SymbolToStockMap, fakeKey);
      }
    });

    test("rejects every Object.prototype own property name across ns.stock and returns 1 from getDarknetVolatilityMult", () => {
      const ns = getNS();
      const allProtoKeys = Object.getOwnPropertyNames(Object.prototype);
      expect(allProtoKeys.length).toBeGreaterThan(0);

      for (const protoKey of allProtoKeys) {
        expectNetscriptInvalidSymbolError(() => ns.stock.getAskPrice(protoKey), protoKey);
        expectNetscriptInvalidSymbolError(() => ns.stock.getBidPrice(protoKey), protoKey);
        expectNetscriptInvalidSymbolError(() => ns.stock.getPrice(protoKey), protoKey);
        expectNetscriptInvalidSymbolError(() => ns.stock.getPosition(protoKey), protoKey);
        expectNetscriptInvalidSymbolError(() => ns.stock.getOrganization(protoKey), protoKey);
        expectNetscriptInvalidSymbolError(() => ns.stock.getForecast(protoKey), protoKey);
        expectNetscriptInvalidSymbolError(() => ns.stock.getVolatility(protoKey), protoKey);
        expect(getDarknetVolatilityMult(protoKey)).toBe(1);
      }
    });

    test("rejects non-string coercion edge cases without raw TypeError or prototype leakage", () => {
      const ns = getNS();
      const nonStringInputs: readonly unknown[] = [
        null,
        undefined,
        { toString: () => "toString" },
        { toString: () => "__proto__" },
        {},
      ];

      for (const badInput of nonStringInputs) {
        for (const call of [
          () => ns.stock.getAskPrice(badInput as string),
          () => ns.stock.getPosition(badInput as string),
          () => ns.stock.getOrganization(badInput as string),
          () => ns.stock.getVolatility(badInput as string),
        ]) {
          let caught: unknown = undefined;
          let didThrow = false;
          try {
            call();
          } catch (err: unknown) {
            didThrow = true;
            caught = err;
          }
          expect(didThrow).toBe(true);
          expect(caught).not.toBeInstanceOf(TypeError);
          expect(typeof caught).toBe("string");
        }
      }

      expectNetscriptInvalidSymbolError(() => ns.stock.getAskPrice(123 as unknown as string), "123");
      expectNetscriptInvalidSymbolError(() => ns.stock.getPosition(""), "");
    });
  });

  describe("StockMarket.Orders and ns.stock.getOrders resist __proto__ mutation and prototype lookup bypass", () => {
    test("placeOrder and cancelOrder handle __proto__ symbol without mutating StockMarket.Orders prototype", () => {
      const protoStock = new Stock({
        b: true,
        initPrice: 1000,
        marketCap: 1e9,
        mv: 1,
        name: "ProtoCorp",
        otlkMag: 10,
        spreadPerc: 1,
        shareTxForMovement: 1000,
        symbol: "__proto__",
      });

      const placed = placeOrder(protoStock, 10, 500, OrderType.LimitBuy, PositionType.Long);
      expect(placed).toBe(true);

      // Prototype of StockMarket.Orders must NEVER be mutated into an Array!
      expect(Object.getPrototypeOf(StockMarket.Orders)).toBe(Object.prototype);
      expect(Array.isArray(Object.getPrototypeOf(StockMarket.Orders))).toBe(false);
      expect(Object.hasOwn(StockMarket.Orders, "__proto__")).toBe(true);
      expect(Reflect.get(StockMarket.Orders, "0")).toBeUndefined();

      const ownOrders = StockMarket.Orders["__proto__"];
      expect(Array.isArray(ownOrders)).toBe(true);
      expect(ownOrders).toHaveLength(1);

      const cancelled = cancelOrder({
        stock: protoStock,
        shares: 10,
        price: 500,
        type: OrderType.LimitBuy,
        pos: PositionType.Long,
      });
      expect(cancelled).toBe(true);
      expect(StockMarket.Orders["__proto__"]).toHaveLength(0);
    });

    test("cancelOrder ignores inherited prototype arrays on StockMarket.Orders", () => {
      const inheritedOrder = new Order("INHERITED_SYM", 10, 500, OrderType.LimitBuy, PositionType.Long);
      const inheritedBook = [inheritedOrder];
      const ordersWithProto = Object.create({ INHERITED_SYM: inheritedBook }) as typeof StockMarket.Orders;
      StockMarket.Orders = ordersWithProto;

      expect(cancelOrder({ order: inheritedOrder })).toBe(false);
      expect(inheritedBook).toHaveLength(1);

      const inheritedStock = new Stock({
        b: true,
        initPrice: 1000,
        marketCap: 1e9,
        mv: 1,
        name: "InheritedCorp",
        otlkMag: 10,
        spreadPerc: 1,
        shareTxForMovement: 1000,
        symbol: "INHERITED_SYM",
      });
      expect(
        cancelOrder({
          stock: inheritedStock,
          shares: 10,
          price: 500,
          type: OrderType.LimitBuy,
          pos: PositionType.Long,
        }),
      ).toBe(false);
      expect(inheritedBook).toHaveLength(1);
    });

    test("ns.stock.getOrders does not mutate return object prototype when loaded save has own __proto__ order book", () => {
      const ns = getNS();
      const rawSave = JSON.stringify(StockMarket, Replacer);
      const parsed: unknown = JSON.parse(rawSave);
      expect(typeof parsed).toBe("object");
      expect(parsed).not.toBeNull();

      // Inject an own enumerable "__proto__" key in Orders JSON, which JSON.parse creates as an own property
      const injectedSave = rawSave.replace(
        '"Orders":{',
        '"Orders":{"__proto__":[{"shares":10,"price":100,"type":"Limit Buy Order","pos":"L","stockSymbol":"__proto__"}],',
      );
      loadStockMarket(injectedSave);
      expect(Object.hasOwn(StockMarket.Orders, "__proto__")).toBe(true);

      const result = ns.stock.getOrders();
      expect(Object.getPrototypeOf(result)).toBe(Object.prototype);
      expect(Array.isArray(Object.getPrototypeOf(result))).toBe(false);
      expect(Reflect.get(result, "0")).toBeUndefined();
      expect(Object.hasOwn(result, "__proto__")).toBe(true);
      expect(result["__proto__"]).toStrictEqual([
        {
          shares: 10,
          price: 100,
          type: OrderType.LimitBuy,
          position: PositionType.Long,
        },
      ]);
    });
  });

  describe("getDarknetVolatilityMult guards Object.prototype keys", () => {
    test("returns 1 (never NaN or a function) for prototype keys and unpromoted symbols", () => {
      for (const protoKey of PROTOTYPE_KEYS) {
        const mult = getDarknetVolatilityMult(protoKey);
        expect(typeof mult).toBe("number");
        expect(Number.isNaN(mult)).toBe(false);
        expect(mult).toBe(1);
      }

      expect(getDarknetVolatilityMult("ECP")).toBe(1);
      expect(getDarknetVolatilityMult("NONEXISTENT")).toBe(1);
    });

    test("returns expected volatility multiplier for valid promoted symbols while prototype keys remain 1", () => {
      const charges = 500;
      DarknetState.stockPromotions["ECP"] = charges;
      const expectedMult = 1 + (1 - Math.exp(-0.001 * charges) + 2 * (1 - Math.exp(-0.001 * 0.15 * charges)));

      const ecpMult = getDarknetVolatilityMult("ECP");
      expect(ecpMult).toBeCloseTo(expectedMult, 12);
      expect(ecpMult).toBeGreaterThan(1);

      const ns = getNS();
      const ecpStock = SymbolToStockMap["ECP"];
      expect(ecpStock).toBeInstanceOf(Stock);
      expect(ns.stock.getVolatility("ECP")).toBeCloseTo((ecpStock.mv * expectedMult) / 100, 12);

      for (const protoKey of PROTOTYPE_KEYS) {
        expect(getDarknetVolatilityMult(protoKey)).toBe(1);
      }

      // Scaling valid promotions works cleanly and corrupted own values fall back to 1
      scaleDarknetVolatilityIncreases(0.4);
      expect(DarknetState.stockPromotions["ECP"]).toBeCloseTo(charges * 0.4, 12);

      Reflect.set(DarknetState.stockPromotions, "CORRUPT_UNDEF", undefined);
      Reflect.set(DarknetState.stockPromotions, "CORRUPT_NAN", Number.NaN);
      Reflect.set(DarknetState.stockPromotions, "CORRUPT_INF", Number.POSITIVE_INFINITY);
      Reflect.set(DarknetState.stockPromotions, "CORRUPT_NEG_INF", Number.NEGATIVE_INFINITY);
      Reflect.set(DarknetState.stockPromotions, "CORRUPT_NEG", -5000);
      Reflect.set(DarknetState.stockPromotions, "CORRUPT_NEG_EXTREME", -1e6);
      expect(getDarknetVolatilityMult("CORRUPT_UNDEF")).toBe(1);
      expect(getDarknetVolatilityMult("CORRUPT_NAN")).toBe(1);
      expect(getDarknetVolatilityMult("CORRUPT_INF")).toBe(1);
      expect(getDarknetVolatilityMult("CORRUPT_NEG_INF")).toBe(1);
      expect(getDarknetVolatilityMult("CORRUPT_NEG")).toBe(1);
      expect(getDarknetVolatilityMult("CORRUPT_NEG_EXTREME")).toBe(1);

      // Corrupted negative value on a valid symbol must not produce negative or -Infinity volatility
      DarknetState.stockPromotions["ECP"] = -1e6;
      expect(getDarknetVolatilityMult("ECP")).toBe(1);
      expect(ns.stock.getVolatility("ECP")).toBeCloseTo(ecpStock.mv / 100, 12);
    });

    test("handles nullish DarknetState.stockPromotions cleanly without TypeError", () => {
      const savedPromotions = DarknetState.stockPromotions;
      try {
        Reflect.set(DarknetState, "stockPromotions", null);
        expect(getDarknetVolatilityMult("ECP")).toBe(1);
        expect(getDarknetVolatilityMult("toString")).toBe(1);
        expect(() => scaleDarknetVolatilityIncreases(0.4)).not.toThrow();

        Reflect.set(DarknetState, "stockPromotions", undefined);
        expect(getDarknetVolatilityMult("ECP")).toBe(1);
        expect(getDarknetVolatilityMult("constructor")).toBe(1);
        expect(() => scaleDarknetVolatilityIncreases(0.4)).not.toThrow();
      } finally {
        DarknetState.stockPromotions = savedPromotions;
      }
    });

    test("ns.dnet.promoteStock on a real Darknet server rejects prototype keys and promotes valid symbols", async () => {
      Player.sourceFiles.set(15, 1);
      Player.mults.charisma = 1e10;
      Player.gainCharismaExp(1e100);
      getDarkscapeNavigator();
      try {
        const dnetNs = getNS(SpecialServers.DarkWeb);

        for (const protoKey of PROTOTYPE_KEYS) {
          expectNetscriptInvalidSymbolError(() => dnetNs.dnet.promoteStock(protoKey), protoKey);
          expect(Object.hasOwn(DarknetState.stockPromotions, protoKey)).toBe(false);
        }

        const volBefore = dnetNs.stock.getVolatility("ECP");
        const result = await dnetNs.dnet.promoteStock("ECP");
        expect(result.success).toBe(true);
        expect(result.code).toBe(ResponseCodeEnum.Success);
        expect(DarknetState.stockPromotions["ECP"]).toBeGreaterThan(0);
        expect(getDarknetVolatilityMult("ECP")).toBeGreaterThan(1);
        expect(dnetNs.stock.getVolatility("ECP")).toBeGreaterThan(volBefore);
        for (const protoKey of PROTOTYPE_KEYS) {
          expect(getDarknetVolatilityMult(protoKey)).toBe(1);
        }
      } finally {
        clearDarknet();
      }
    });
  });

  describe("Valid stock symbols continue working identically", () => {
    test("ECP and other valid symbols work across all ns.stock operations", () => {
      const ns = getNS();
      const ecpStock = StockMarket["ECorp"];
      expect(ecpStock).toBeInstanceOf(Stock);

      expect(ns.stock.getOrganization("ECP")).toBe("ECorp");
      expect(ns.stock.getPrice("ECP")).toBe(ecpStock.price);
      expect(ns.stock.getAskPrice("ECP")).toBe(ecpStock.getAskPrice());
      expect(ns.stock.getBidPrice("ECP")).toBe(ecpStock.getBidPrice());
      expect(ns.stock.getMaxShares("ECP")).toBe(ecpStock.maxShares);
      expect(ns.stock.getPosition("ECP")).toStrictEqual([0, 0, 0, 0]);

      const forecast = ns.stock.getForecast("ECP");
      expect(Number.isFinite(forecast)).toBe(true);
      expect(forecast).toBeGreaterThanOrEqual(0);
      expect(forecast).toBeLessThanOrEqual(1);

      const volatility = ns.stock.getVolatility("ECP");
      expect(Number.isFinite(volatility)).toBe(true);
      expect(volatility).toBeGreaterThan(0);

      const purchaseCost = ns.stock.getPurchaseCost("ECP", 10, PositionType.Long);
      expect(Number.isFinite(purchaseCost)).toBe(true);
      expect(purchaseCost).toBeGreaterThan(0);

      const buyPrice = ns.stock.buyStock("ECP", 10);
      expect(buyPrice).toBeGreaterThan(0);
      expect(ns.stock.getPosition("ECP")[0]).toBe(10);

      const saleGain = ns.stock.getSaleGain("ECP", 10, PositionType.Long);
      expect(Number.isFinite(saleGain)).toBe(true);

      const sellPrice = ns.stock.sellStock("ECP", 10);
      expect(sellPrice).toBeGreaterThan(0);
      expect(ns.stock.getPosition("ECP")[0]).toBe(0);

      const shortPrice = ns.stock.buyShort("ECP", 10);
      expect(shortPrice).toBeGreaterThan(0);
      expect(ns.stock.getPosition("ECP")[2]).toBe(10);

      const sellShortPrice = ns.stock.sellShort("ECP", 10);
      expect(sellShortPrice).toBeGreaterThan(0);
      expect(ns.stock.getPosition("ECP")[2]).toBe(0);

      const orderPrice = ecpStock.price * 0.5;
      expect(ns.stock.placeOrder("ECP", 10, orderPrice, OrderType.LimitBuy, PositionType.Long)).toBe(true);
      expect(ns.stock.cancelOrder("ECP", 10, orderPrice, OrderType.LimitBuy, PositionType.Long)).toBe(true);

      // Non-existent ordinary symbol still throws clean invalid-symbol error
      expectNetscriptInvalidSymbolError(() => ns.stock.getPrice("NOT_A_SYMBOL"), "NOT_A_SYMBOL");
      expectNetscriptInvalidSymbolError(() => ns.stock.getPosition("NOT_A_SYMBOL"), "NOT_A_SYMBOL");
    });
  });
});
