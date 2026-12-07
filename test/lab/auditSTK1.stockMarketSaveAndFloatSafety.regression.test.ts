import { LocationName, OrderType, PositionType } from "@enums";
import { Player } from "@player";
import { Settings } from "../../src/Settings/Settings";
import { buyStock, sellShort, sellStock, shortStock } from "../../src/StockMarket/BuyingAndSelling";
import { StockMarketConstants } from "../../src/StockMarket/data/Constants";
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
} from "../../src/StockMarket/StockMarket";
import { getSellTransactionGain } from "../../src/StockMarket/StockMarketHelpers";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { Replacer, Reviver } from "../../src/utils/GenericReviver";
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
    throw new Error(`Expected stock '${symbol}' in SymbolToStockMap`);
  }
  return stock;
}

describe("Wave STK-1 — StockMarket Partial Save Healing, Short-Sale Cancellation & MAX_SAFE_INTEGER Float Absorption", () => {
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
    deleteStockMarket();
    Player.money = 1e15;
    Player.sourceFiles.set(8, 3);
    Player.activeSourceFiles.set(8, 3);
    Player.hasWseAccount = true;
    Player.hasTixApiAccess = true;
    Player.has4SData = true;
    Player.has4SDataTixApi = true;
    Settings.SuppressLoadPopups = true;
    Settings.SuppressTIXPopup = true;
    initStockMarket();
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    deleteStockMarket();
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    jest.restoreAllMocks();
  });

  function buildSeededMarketJson(): string {
    initStockMarket();
    const ecp = getStockOrThrow("ECP");
    ecp.changePrice(12_000);
    ecp.playerShares = 500;
    ecp.playerAvgPx = 10_000;
    expect(placeOrder(ecp, 75, 8_500, OrderType.LimitBuy, PositionType.Long)).toBe(true);
    return JSON.stringify(StockMarket, Replacer);
  }

  test("P1-1a: loadStockMarket preserves valid ECorp shares & Orders.ECP when MegaCorp is primitive, {}, or []", () => {
    jest.useFakeTimers();
    const baseJson = buildSeededMarketJson();
    const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});

    for (const corruptEntry of ["corrupt", 123, {}, []]) {
      const mutated = parseJsonRecord(baseJson);
      mutated[LocationName.Sector12MegaCorp] = corruptEntry;

      errSpy.mockClear();
      loadStockMarket(JSON.stringify(mutated));
      jest.runOnlyPendingTimers();

      expect(errSpy).not.toHaveBeenCalled();
      expect(isStockMarketInitialized()).toBe(true);
      const loadedEcp = getStockOrThrow("ECP");
      expect(loadedEcp.playerShares).toBe(500);
      expect(loadedEcp.playerAvgPx).toBe(10_000);
      expect(StockMarket.Orders.ECP).toHaveLength(1);
      expect(StockMarket.Orders.ECP[0]).toBeInstanceOf(Order);
      expect(StockMarket.Orders.ECP[0].shares).toBe(75);
      // Canonical MegaCorp is backfilled as a valid Stock instance
      expect(getStockOrThrow("MGCP")).toBeInstanceOf(Stock);
    }
  });

  test("P1-1b: loadStockMarket preserves valid ECorp shares & Orders.ECP when Orders.MGCP is null, {}, or primitive", () => {
    jest.useFakeTimers();
    const baseJson = buildSeededMarketJson();
    const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});

    for (const badOrderBook of [null, {}, "corrupt", 42]) {
      const mutated = parseJsonRecord(baseJson);
      const orders = mutated.Orders as Record<string, unknown>;
      orders.MGCP = badOrderBook;

      errSpy.mockClear();
      loadStockMarket(JSON.stringify(mutated));
      jest.runOnlyPendingTimers();

      expect(errSpy).not.toHaveBeenCalled();
      expect(isStockMarketInitialized()).toBe(true);
      expect(getStockOrThrow("ECP").playerShares).toBe(500);
      expect(StockMarket.Orders.ECP).toHaveLength(1);
      expect(StockMarket.Orders.ECP[0].shares).toBe(75);
      expect(Array.isArray(StockMarket.Orders.MGCP)).toBe(true);
      expect(StockMarket.Orders.MGCP).toHaveLength(0);
    }
  });

  test("P1-1c: loadStockMarket preserves valid ECorp shares when legacy root fields are missing or null", () => {
    jest.useFakeTimers();
    const baseJson = buildSeededMarketJson();
    const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});

    const rootMutations: Array<(obj: Record<string, unknown>) => void> = [
      (o) => Reflect.deleteProperty(o, "storedCycles"),
      (o) => Reflect.deleteProperty(o, "ticksUntilCycle"),
      (o) => Reflect.deleteProperty(o, "lastUpdate"),
      (o) => Reflect.deleteProperty(o, "Orders"),
      (o) => {
        o.Orders = null;
      },
      (o) => {
        Reflect.deleteProperty(o, "storedCycles");
        Reflect.deleteProperty(o, "ticksUntilCycle");
        Reflect.deleteProperty(o, "lastUpdate");
        Reflect.deleteProperty(o, "Orders");
      },
    ];

    for (const mutate of rootMutations) {
      const mutated = parseJsonRecord(baseJson);
      mutate(mutated);

      errSpy.mockClear();
      loadStockMarket(JSON.stringify(mutated));
      jest.runOnlyPendingTimers();

      expect(errSpy).not.toHaveBeenCalled();
      expect(isStockMarketInitialized()).toBe(true);
      expect(getStockOrThrow("ECP").playerShares).toBe(500);
      expect(StockMarket.lastUpdate).toBeGreaterThan(0);
      expect(StockMarket.storedCycles).toBeGreaterThanOrEqual(0);
      expect(StockMarket.ticksUntilCycle).toBeGreaterThanOrEqual(0);
      expect(Array.isArray(StockMarket.Orders.ECP)).toBe(true);
    }
  });

  test("P1-1d: truly bogus / 0-stock corrupt StockMarketSave still fails validation and resets via initStockMarket()", () => {
    jest.useFakeTimers();
    const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});

    // Empty string triggers direct deleteStockMarket() + initStockMarket()
    getStockOrThrow("ECP").playerShares = 999;
    loadStockMarket("");
    expect(isStockMarketInitialized()).toBe(true);
    expect(getStockOrThrow("ECP").playerShares).toBe(0);

    for (const bogus of ["{}", '{"bogus":123}', '{"Orders":[]}', "null", "[]"]) {
      initStockMarket();
      getStockOrThrow("ECP").playerShares = 999;
      errSpy.mockClear();

      loadStockMarket(bogus);
      jest.runOnlyPendingTimers();

      expect(errSpy).toHaveBeenCalled();
      expect(isStockMarketInitialized()).toBe(true);
      expect(getStockOrThrow("ECP").playerShares).toBe(0);
    }
  });

  test("P1-2: short sale avoids Infinity + (-Infinity) = NaN cancellation when shares * avgShortPx overflows", () => {
    const ecp = getStockOrThrow("ECP");
    const mutable = ecp as unknown as {
      maxShares: number;
      spreadPerc: number;
      price: number;
      playerShortShares: number;
      playerAvgShortPx: number;
    };
    mutable.maxShares = 1000;
    mutable.spreadPerc = 0;
    mutable.price = 1.95e307;
    mutable.playerShortShares = 200;
    mutable.playerAvgShortPx = 1e307;

    // 200 * (2 * 1e307 - 1.95e307) - 1e5 = 200 * 5e305 - 1e5 = 1e308 - 1e5
    const expectedGain = 1e308 - StockMarketConstants.StockMarketCommission;
    const gain = getSellTransactionGain(ecp, 200, PositionType.Short);
    expect(gain).not.toBeNull();
    expect(Number.isFinite(gain)).toBe(true);
    expect(gain).toBeCloseTo(expectedGain, -295);

    const ns = getNS();
    const nsSaleGain = ns.stock.getSaleGain("ECP", 200, PositionType.Short);
    expect(Number.isFinite(nsSaleGain)).toBe(true);
    expect(nsSaleGain).toBeGreaterThan(0);

    Player.money = 0;
    const sold = sellShort(ecp, 200, null, { suppressDialog: true });
    expect(sold).toBe(true);
    expect(ecp.playerShortShares).toBe(0);
    expect(ecp.playerAvgShortPx).toBe(0);
    expect(Number.isFinite(Player.money)).toBe(true);
    expect(Player.money).toBeGreaterThan(0);
  });

  test("P1-3: Stock.jsonReviver clamps maxShares/totalShares <= MAX_SAFE_INTEGER and BuyingAndSelling blocks float-absorption exploit/drain", () => {
    // 1. Stock.jsonReviver clamps huge maxShares / totalShares / playerShares / playerShortShares
    const rawRevived: unknown = JSON.parse(
      JSON.stringify({
        ctor: "Stock",
        data: {
          name: "ECorp",
          symbol: "ECP",
          price: 1000,
          lastPrice: 1000,
          maxShares: 2e20,
          totalShares: 5e20,
          playerShares: 1e20,
          playerAvgPx: 1000,
          playerShortShares: 1e20,
          playerAvgShortPx: 1000,
        },
      }),
      Reviver,
    );
    expect(rawRevived).toBeInstanceOf(Stock);
    const revived = rawRevived as Stock;
    expect(revived.maxShares).toBeLessThanOrEqual(Number.MAX_SAFE_INTEGER);
    expect(revived.totalShares).toBeLessThanOrEqual(Number.MAX_SAFE_INTEGER);
    expect(revived.playerShares).toBeLessThanOrEqual(revived.maxShares);
    expect(revived.playerShortShares).toBeLessThanOrEqual(revived.maxShares - revived.playerShares);

    // 2. Even on an in-memory stock mutated above MAX_SAFE_INTEGER (where 1e20 +/- 1 === 1e20):
    //    sellStock/sellShort must NOT grant free money, and buyStock/shortStock must NOT silently drain cash.
    const ecp = getStockOrThrow("ECP");
    const mutable = ecp as unknown as {
      maxShares: number;
      price: number;
      spreadPerc: number;
      playerShares: number;
      playerAvgPx: number;
      playerShortShares: number;
      playerAvgShortPx: number;
    };
    mutable.maxShares = 2e20;
    mutable.price = 1_000_000;
    mutable.spreadPerc = 0;

    // Long position float-absorption checks
    mutable.playerShares = 1e20;
    mutable.playerAvgPx = 1_000_000;
    mutable.playerShortShares = 0;
    mutable.playerAvgShortPx = 0;
    Player.money = 1e15;

    expect(sellStock(ecp, 1, null, { suppressDialog: true })).toBe(false);
    expect(Player.money).toBe(1e15);
    expect(ecp.playerShares).toBe(1e20);

    expect(buyStock(ecp, 1, null, { suppressDialog: true })).toBe(false);
    expect(Player.money).toBe(1e15);
    expect(ecp.playerShares).toBe(1e20);

    // Short position float-absorption checks
    mutable.playerShares = 0;
    mutable.playerAvgPx = 0;
    mutable.playerShortShares = 1e20;
    mutable.playerAvgShortPx = 1_000_000;
    Player.money = 1e15;

    expect(sellShort(ecp, 1, null, { suppressDialog: true })).toBe(false);
    expect(Player.money).toBe(1e15);
    expect(ecp.playerShortShares).toBe(1e20);

    expect(shortStock(ecp, 1, null, { suppressDialog: true })).toBe(false);
    expect(Player.money).toBe(1e15);
    expect(ecp.playerShortShares).toBe(1e20);
  });

  test("normal finite long and short buy/sell transactions preserve exact precision", () => {
    const ecp = getStockOrThrow("ECP");
    ecp.changePrice(10_000);
    Player.money = 1e12;

    const moneyBeforeLong = Player.money;
    expect(buyStock(ecp, 100, null, { suppressDialog: true })).toBe(true);
    expect(ecp.playerShares).toBe(100);
    expect(Player.money).toBeLessThan(moneyBeforeLong);

    const expectedLongGain = getSellTransactionGain(ecp, 40, PositionType.Long);
    expect(expectedLongGain).not.toBeNull();
    const moneyBeforeLongSell = Player.money;
    expect(sellStock(ecp, 40, null, { suppressDialog: true })).toBe(true);
    expect(ecp.playerShares).toBe(60);
    expect(Player.money).toBeCloseTo(moneyBeforeLongSell + (expectedLongGain ?? 0), 4);

    expect(shortStock(ecp, 50, null, { suppressDialog: true })).toBe(true);
    expect(ecp.playerShortShares).toBe(50);

    const expectedShortGain = getSellTransactionGain(ecp, 50, PositionType.Short);
    expect(expectedShortGain).not.toBeNull();
    const moneyBeforeShortSell = Player.money;
    expect(sellShort(ecp, 50, null, { suppressDialog: true })).toBe(true);
    expect(ecp.playerShortShares).toBe(0);
    expect(ecp.playerAvgShortPx).toBe(0);
    expect(Player.money).toBeCloseTo(moneyBeforeShortSell + (expectedShortGain ?? 0), 4);
  });
});
