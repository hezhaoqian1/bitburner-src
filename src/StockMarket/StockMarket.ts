import type { PromisePair } from "../Types/Promises";
import type { IStockMarket } from "./IStockMarket";
import { isValidOrderType, isValidPositionType, Order } from "./Order";
import { StockMarketConstants } from "./data/Constants";
import { createEmptyOrderBook, processOrders } from "./OrderProcessing";
import { isValidPriceHistoryEntry, sanitizePriceHistory, Stock, StockPriceHistoryMaxLength } from "./Stock";
import { InitStockMetadata } from "./data/InitStockMetadata";
import { PositionType, OrderType, StockSymbol } from "@enums";

import { CONSTANTS } from "../Constants";
import { formatMoney } from "../ui/formatNumber";

import { dialogBoxCreate } from "../ui/React/DialogBox";
import { Reviver } from "../utils/GenericReviver";
import { NetscriptContext } from "../Netscript/APIWrapper";
import { helpers } from "../Netscript/NetscriptHelpers";
import { getRandomIntInclusive } from "../utils/helpers/getRandomIntInclusive";
import { JsonSchemaValidator } from "../JsonSchema/JsonSchemaValidator";
import { Player } from "../Player";
import { scaleDarknetVolatilityIncreases, getDarknetVolatilityMult } from "../DarkNet/api/DarknetStateApi";

export function getDefaultEmptyStockMarket(): IStockMarket {
  return {
    lastUpdate: 0,
    Orders: {},
    storedCycles: 0,
    ticksUntilCycle: 0,
  } as IStockMarket;
}

export let StockMarket = getDefaultEmptyStockMarket(); // Maps full stock name -> Stock object
// Gross type, needs to be addressed
export const SymbolToStockMap: Record<string, Stock> = {}; // Maps symbol -> Stock object

export const StockMarketPromise: PromisePair<number> = { promise: null, resolve: null };

function resetStockMarketPromise(): void {
  StockMarketPromise.promise = null;
  StockMarketPromise.resolve = null;
}

export function placeOrder(
  stock: Stock,
  shares: number,
  price: number,
  type: OrderType,
  position: PositionType,
  ctx?: NetscriptContext,
): boolean {
  if (!(stock instanceof Stock)) {
    if (ctx) {
      helpers.log(ctx, () => `Invalid stock: '${stock}'`);
    } else {
      dialogBoxCreate(`ERROR: Invalid stock passed to placeOrder() function`);
    }
    return false;
  }
  if (!Number.isFinite(shares) || !Number.isFinite(price) || Math.round(shares) <= 0 || price <= 0) {
    if (ctx) {
      helpers.log(ctx, () => `Invalid arguments: shares='${shares}' price='${price}'`);
    } else {
      dialogBoxCreate("ERROR: Invalid numeric value provided for either 'shares' or 'price' argument");
    }
    return false;
  }
  if (!isValidOrderType(type) || !isValidPositionType(position)) {
    if (ctx) {
      helpers.log(ctx, () => `Invalid order type or position: type='${type}' position='${position}'`);
    } else {
      dialogBoxCreate("ERROR: Invalid order type or position passed to placeOrder() function");
    }
    return false;
  }
  shares = Math.round(shares);
  if (!Number.isFinite(stock.maxShares) || stock.maxShares <= 0 || shares > stock.maxShares) {
    if (ctx) {
      helpers.log(
        ctx,
        () => `Order of '${shares}' shares exceeds ${stock.symbol}'s maximum (${stock.maxShares}) number of shares`,
      );
    } else {
      dialogBoxCreate(
        `ERROR: Cannot place order for ${shares} shares. ${stock.symbol} has a maximum of ${stock.maxShares} shares.`,
      );
    }
    return false;
  }

  const order = new Order(stock.symbol, shares, price, type, position);
  if (StockMarket.Orders == null || typeof StockMarket.Orders !== "object" || Array.isArray(StockMarket.Orders)) {
    StockMarket.Orders = createEmptyOrderBook(StockMarket);
  }
  const existingOrders = Object.hasOwn(StockMarket.Orders, stock.symbol) ? StockMarket.Orders[stock.symbol] : undefined;
  let stockOrders: Order[];
  if (Array.isArray(existingOrders)) {
    stockOrders = existingOrders;
  } else {
    stockOrders = [];
    Object.defineProperty(StockMarket.Orders, stock.symbol, {
      value: stockOrders,
      writable: true,
      enumerable: true,
      configurable: true,
    });
  }
  stockOrders.push(order);

  // Process to see if it should be executed immediately
  const processOrderRefs = {
    stockMarket: StockMarket,
    symbolToStockMap: SymbolToStockMap,
  };
  processOrders(stock, order.type, order.pos, processOrderRefs);

  return true;
}

// Returns true if successfully cancels an order, false otherwise
export interface ICancelOrderParams {
  order?: Order;
  pos?: PositionType;
  price?: number;
  shares?: number;
  stock?: Stock;
  type?: OrderType;
}
export function cancelOrder(params: ICancelOrderParams, ctx?: NetscriptContext): boolean {
  if (StockMarket.Orders == null || typeof StockMarket.Orders !== "object" || Array.isArray(StockMarket.Orders)) {
    return false;
  }
  if (params.order && params.order instanceof Order) {
    const order = params.order;
    // An 'Order' object is passed in
    const stockOrders = Object.hasOwn(StockMarket.Orders, order.stockSymbol)
      ? StockMarket.Orders[order.stockSymbol]
      : undefined;
    if (!Array.isArray(stockOrders)) return false;
    for (let i = 0; i < stockOrders.length; ++i) {
      if (order === stockOrders[i]) {
        stockOrders.splice(i, 1);
        return true;
      }
    }
    return false;
  } else if (
    params.stock instanceof Stock &&
    typeof params.shares === "number" &&
    Number.isFinite(params.shares) &&
    Math.round(params.shares) > 0 &&
    typeof params.price === "number" &&
    Number.isFinite(params.price) &&
    params.price > 0 &&
    isValidOrderType(params.type) &&
    isValidPositionType(params.pos)
  ) {
    // Order properties are passed in. Need to look for the order
    const targetShares = Math.round(params.shares);
    const stockOrders = Object.hasOwn(StockMarket.Orders, params.stock.symbol)
      ? StockMarket.Orders[params.stock.symbol]
      : undefined;
    const orderTxt = params.stock.symbol + " - " + targetShares + " @ " + formatMoney(params.price);
    if (!Array.isArray(stockOrders)) {
      if (ctx) helpers.log(ctx, () => "Failed to cancel order: " + orderTxt);
      return false;
    }
    for (let i = 0; i < stockOrders.length; ++i) {
      const order: unknown = stockOrders[i];
      if (!(order instanceof Order)) {
        continue;
      }
      if (
        targetShares === Math.round(order.shares) &&
        params.price === order.price &&
        params.type === order.type &&
        params.pos === order.pos
      ) {
        stockOrders.splice(i, 1);
        if (ctx) helpers.log(ctx, () => "Successfully cancelled order: " + orderTxt);
        return true;
      }
    }
    if (ctx) helpers.log(ctx, () => "Failed to cancel order: " + orderTxt);
    return false;
  }
  return false;
}

function clearSymbolToStockMap(): void {
  for (const key of Object.keys(SymbolToStockMap)) {
    Reflect.deleteProperty(SymbolToStockMap, key);
  }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isHealablePlainStockRecord(value: unknown): value is Record<string, unknown> {
  if (!isPlainRecord(value)) {
    return false;
  }
  const name = Object.hasOwn(value, "name") ? value.name : undefined;
  const symbol = Object.hasOwn(value, "symbol") ? value.symbol : undefined;
  return typeof name === "string" && typeof symbol === "string" && symbol.trim().length > 0;
}

function filterValidOrderBook(
  orderBook: readonly unknown[],
  symbol: string,
  stockForSymbol: Stock | undefined,
): Order[] {
  const hasValidStockCap =
    stockForSymbol === undefined || (Number.isFinite(stockForSymbol.maxShares) && stockForSymbol.maxShares > 0);
  const validOrders: Order[] = [];
  for (let i = 0; i < orderBook.length; ++i) {
    const rawOrder: unknown = orderBook[i];
    let revivedOrder: Order;
    if (rawOrder instanceof Order) {
      revivedOrder = rawOrder;
    } else if (isPlainRecord(rawOrder)) {
      const maybeOrder: unknown = Order.jsonReviver({ ctor: "Order", data: rawOrder });
      if (!(maybeOrder instanceof Order)) {
        continue;
      }
      revivedOrder = maybeOrder;
    } else {
      continue;
    }
    const roundedShares = Math.round(revivedOrder.shares);
    if (
      revivedOrder.stockSymbol === symbol &&
      Number.isFinite(revivedOrder.shares) &&
      roundedShares > 0 &&
      hasValidStockCap &&
      (stockForSymbol === undefined || roundedShares <= stockForSymbol.maxShares) &&
      Number.isFinite(revivedOrder.price) &&
      revivedOrder.price > 0
    ) {
      validOrders.push(revivedOrder);
    }
  }
  return validOrders;
}

export function loadStockMarket(saveString: string): void {
  if (saveString.trim() === "") {
    deleteStockMarket();
    if (canAccessStockMarket()) {
      initStockMarket();
    }
    return;
  }
  let stockMarketData: unknown;
  let validate;
  try {
    stockMarketData = JSON.parse(saveString, Reviver);
    const stockKeyPattern = /^(?!(lastUpdate|Orders|storedCycles|ticksUntilCycle))/;
    const stocksBySymbol = new Map<string, Stock>();

    if (isPlainRecord(stockMarketData)) {
      const corruptStockKeys: string[] = [];
      for (const key of Object.keys(stockMarketData)) {
        if (!stockKeyPattern.test(key)) {
          continue;
        }
        const entry: unknown = stockMarketData[key];
        let stockEntry: Stock | null = null;
        if (entry instanceof Stock) {
          stockEntry = entry;
        } else if (isHealablePlainStockRecord(entry)) {
          const maybeStock: unknown = Stock.jsonReviver({ ctor: "Stock", data: entry });
          if (maybeStock instanceof Stock) {
            stockEntry = maybeStock;
            Object.defineProperty(stockMarketData, key, {
              value: stockEntry,
              writable: true,
              enumerable: true,
              configurable: true,
            });
          } else {
            corruptStockKeys.push(key);
          }
        } else {
          corruptStockKeys.push(key);
        }
        if (stockEntry !== null && typeof stockEntry.symbol === "string") {
          stocksBySymbol.set(stockEntry.symbol, stockEntry);
        }
      }

      if (stocksBySymbol.size > 0) {
        // Drop single corrupt non-healable stock entries (null, primitives, arrays, invalid objects) so
        // schema validation preserves valid sibling stocks and InitStockMetadata backfills canonical stocks.
        for (const key of corruptStockKeys) {
          Reflect.deleteProperty(stockMarketData, key);
        }
        const rawLastUpdate: unknown = Object.hasOwn(stockMarketData, "lastUpdate")
          ? stockMarketData.lastUpdate
          : undefined;
        if (typeof rawLastUpdate !== "number" || !Number.isFinite(rawLastUpdate) || rawLastUpdate <= 0) {
          stockMarketData.lastUpdate = Date.now();
        }
        const rawStoredCycles: unknown = Object.hasOwn(stockMarketData, "storedCycles")
          ? stockMarketData.storedCycles
          : undefined;
        if (typeof rawStoredCycles !== "number" || !Number.isFinite(rawStoredCycles) || rawStoredCycles < 0) {
          stockMarketData.storedCycles = 0;
        }
        const rawTicksUntilCycle: unknown = Object.hasOwn(stockMarketData, "ticksUntilCycle")
          ? stockMarketData.ticksUntilCycle
          : undefined;
        if (typeof rawTicksUntilCycle !== "number" || !Number.isFinite(rawTicksUntilCycle) || rawTicksUntilCycle < 0) {
          stockMarketData.ticksUntilCycle = 0;
        }
        if (!Object.hasOwn(stockMarketData, "Orders") || !isPlainRecord(stockMarketData.Orders)) {
          stockMarketData.Orders = {};
        }

        const ordersRecord = stockMarketData.Orders as Record<string, unknown>;
        for (const symbol of Object.keys(ordersRecord)) {
          const orderBook: unknown = ordersRecord[symbol];
          if (!Array.isArray(orderBook)) {
            Object.defineProperty(ordersRecord, symbol, {
              value: [],
              writable: true,
              enumerable: true,
              configurable: true,
            });
            continue;
          }
          // Defer maxShares enforcement until post-validation InitStockMetadata canonicalization so non-canonical or
          // duplicate-symbol entries cannot prematurely drop valid orders or let zombie orders escape.
          const validOrders = filterValidOrderBook(orderBook, symbol, undefined);
          Object.defineProperty(ordersRecord, symbol, {
            value: validOrders,
            writable: true,
            enumerable: true,
            configurable: true,
          });
        }
      }
    }

    validate = JsonSchemaValidator.StockMarket;
    if (!validate(stockMarketData)) {
      console.error("validate.errors:", validate.errors);
      // validate.errors is an array of objects, so we need to use JSON.stringify.
      throw new Error(JSON.stringify(validate.errors));
    }
    const loadedStockMarket = stockMarketData as IStockMarket;
    for (const key of Object.keys(loadedStockMarket)) {
      if (!stockKeyPattern.test(key)) {
        continue;
      }
      const entry: unknown = loadedStockMarket[key];
      if (!(entry instanceof Stock)) {
        if (!isPlainRecord(entry)) {
          Reflect.deleteProperty(loadedStockMarket, key);
          continue;
        }
        const stockEntry: unknown = Stock.jsonReviver({ ctor: "Stock", data: entry });
        if (stockEntry instanceof Stock) {
          Object.defineProperty(loadedStockMarket, key, {
            value: stockEntry,
            writable: true,
            enumerable: true,
            configurable: true,
          });
          if (typeof stockEntry.symbol === "string") {
            stocksBySymbol.set(stockEntry.symbol, stockEntry);
          }
        } else {
          Reflect.deleteProperty(loadedStockMarket, key);
        }
      }
    }
    if (hasAnyStock(loadedStockMarket)) {
      if (
        typeof loadedStockMarket.lastUpdate !== "number" ||
        !Number.isFinite(loadedStockMarket.lastUpdate) ||
        loadedStockMarket.lastUpdate <= 0
      ) {
        loadedStockMarket.lastUpdate = Date.now();
      }
      if (
        typeof loadedStockMarket.storedCycles !== "number" ||
        !Number.isFinite(loadedStockMarket.storedCycles) ||
        loadedStockMarket.storedCycles < 0
      ) {
        loadedStockMarket.storedCycles = 0;
      }
      if (
        typeof loadedStockMarket.ticksUntilCycle !== "number" ||
        !Number.isFinite(loadedStockMarket.ticksUntilCycle) ||
        loadedStockMarket.ticksUntilCycle < 0
      ) {
        loadedStockMarket.ticksUntilCycle = 0;
      }

      for (const metadata of InitStockMetadata) {
        const existing: unknown = Object.hasOwn(loadedStockMarket, metadata.name)
          ? loadedStockMarket[metadata.name]
          : undefined;
        if (!(existing instanceof Stock)) {
          const backfilledStock = new Stock(metadata);
          Object.defineProperty(loadedStockMarket, metadata.name, {
            value: backfilledStock,
            writable: true,
            enumerable: true,
            configurable: true,
          });
          if (!stocksBySymbol.has(metadata.symbol)) {
            stocksBySymbol.set(metadata.symbol, backfilledStock);
          }
        } else {
          stocksBySymbol.set(metadata.symbol, existing);
        }
        if (
          !Object.hasOwn(loadedStockMarket.Orders, metadata.symbol) ||
          !Array.isArray(loadedStockMarket.Orders[metadata.symbol])
        ) {
          Object.defineProperty(loadedStockMarket.Orders, metadata.symbol, {
            value: [],
            writable: true,
            enumerable: true,
            configurable: true,
          });
        }
      }

      for (const symbol of Object.keys(loadedStockMarket.Orders)) {
        const stockForSymbol = stocksBySymbol.get(symbol);
        if (stockForSymbol === undefined) {
          continue;
        }
        const orderBook: unknown = loadedStockMarket.Orders[symbol];
        if (!Array.isArray(orderBook) || orderBook.length === 0) {
          continue;
        }
        const validOrders = filterValidOrderBook(orderBook, symbol, stockForSymbol);
        Object.defineProperty(loadedStockMarket.Orders, symbol, {
          value: validOrders,
          writable: true,
          enumerable: true,
          configurable: true,
        });
      }
    }
  } catch (error) {
    console.error(error);
    console.error("Invalid StockMarketSave:", saveString);
    deleteStockMarket();
    if (canAccessStockMarket()) {
      initStockMarket();
    }
    const errorMessage = `Cannot load data of StockMarket. StockMarket is reset.`;
    setTimeout(() => {
      dialogBoxCreate(errorMessage);
    }, 1000);
    return;
  }
  // Typecasting here is fine because we validated the loaded data.
  resetStockMarketPromise();
  StockMarket = stockMarketData as IStockMarket;
  clearSymbolToStockMap();
  if (isStockMarketInitialized()) {
    initSymbolToStockMap();
  }
}

export function canAccessStockMarket(): boolean {
  return Player.hasWseAccount || Player.hasTixApiAccess;
}

function hasAnyStock(stockMarket: IStockMarket): boolean {
  for (const key of Object.keys(stockMarket)) {
    if (stockMarket[key] instanceof Stock) {
      return true;
    }
  }
  return false;
}

export function isStockMarketInitialized(): boolean {
  return StockMarket.lastUpdate > 0 && hasAnyStock(StockMarket);
}

/**
 * After calling this function, the stock market will be back to the uninitialized state (i.e.,
 * isStockMarketInitialized() returns false).
 */
export function deleteStockMarket(): void {
  resetStockMarketPromise();
  StockMarket = getDefaultEmptyStockMarket();
  clearSymbolToStockMap();
}

export function initStockMarket(): void {
  resetStockMarketPromise();
  for (const stockName of Object.getOwnPropertyNames(StockMarket)) {
    // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
    delete StockMarket[stockName];
  }

  for (const metadata of InitStockMetadata) {
    const name = metadata.name;
    StockMarket[name] = new Stock(metadata);
  }

  StockMarket.Orders = createEmptyOrderBook(StockMarket);

  StockMarket.storedCycles = 0;
  StockMarket.lastUpdate = Date.now();
  StockMarket.ticksUntilCycle = getRandomIntInclusive(1, StockMarketConstants.TicksPerCycle);
  initSymbolToStockMap();
}

export function initSymbolToStockMap(): void {
  clearSymbolToStockMap();
  for (const [name, symbol] of Object.entries(StockSymbol)) {
    const stock = Object.hasOwn(StockMarket, name) ? StockMarket[name] : undefined;
    if (!(stock instanceof Stock)) {
      console.error(`Could not find Stock for ${name}`);
      continue;
    }
    SymbolToStockMap[symbol] = stock;
  }
}

function stockMarketCycle(): void {
  for (const name of Object.keys(StockMarket)) {
    const stock = StockMarket[name];
    if (!(stock instanceof Stock)) continue;

    const roll = Math.random();
    if (roll < 0.45) {
      stock.b = !stock.b;
      stock.flipForecastForecast();
    }
  }
  StockMarket.ticksUntilCycle = StockMarketConstants.TicksPerCycle;
  scaleDarknetVolatilityIncreases(0.4);
}

const cyclesPerStockUpdate = StockMarketConstants.msPerStockUpdate / CONSTANTS.MilliPerCycle;
export function processStockPrices(numCycles = 1): void {
  if (!hasAnyStock(StockMarket)) {
    return;
  }
  if (!Number.isFinite(StockMarket.storedCycles) || StockMarket.storedCycles < 0) {
    StockMarket.storedCycles = 0;
  }
  if (Number.isFinite(numCycles) && numCycles > 0) {
    StockMarket.storedCycles += numCycles;
  }
  if (!Number.isFinite(StockMarket.storedCycles)) {
    StockMarket.storedCycles = Number.MAX_SAFE_INTEGER;
  }

  if (StockMarket.storedCycles < cyclesPerStockUpdate) {
    return;
  }

  // We can process the update every 4 seconds as long as there are enough
  // stored cycles. This lets us account for offline time
  const timeNow = new Date().getTime();
  if (!Number.isFinite(StockMarket.lastUpdate)) {
    StockMarket.lastUpdate = 0;
  } else if (StockMarket.lastUpdate > timeNow) {
    StockMarket.lastUpdate = timeNow;
  }
  if (timeNow - StockMarket.lastUpdate < StockMarketConstants.msPerStockUpdateMin) return;

  StockMarket.lastUpdate = timeNow;
  StockMarket.storedCycles -= cyclesPerStockUpdate;

  // Cycle
  if (!Number.isFinite(StockMarket.ticksUntilCycle)) {
    StockMarket.ticksUntilCycle = StockMarketConstants.TicksPerCycle;
  }
  --StockMarket.ticksUntilCycle;
  if (StockMarket.ticksUntilCycle <= 0) stockMarketCycle();

  const processOrderRefs = {
    stockMarket: StockMarket,
    symbolToStockMap: SymbolToStockMap,
  };
  const v = Math.random();
  for (const name of Object.keys(StockMarket)) {
    const stock = StockMarket[name];
    if (!(stock instanceof Stock)) continue;

    if (!Number.isFinite(stock.price) || stock.price <= 0) {
      stock.price = Number.isFinite(stock.lastPrice) && stock.lastPrice > 0 ? stock.lastPrice : 1;
    }

    const volatility = stock.mv * getDarknetVolatilityMult(stock.symbol);
    let av = (v * volatility) / 100;
    if (!Number.isFinite(av) || av < 0) {
      av = 0.02;
    }

    if (!Number.isFinite(stock.otlkMag)) {
      stock.otlkMag = 0;
    } else {
      stock.otlkMag = Math.min(Math.max(stock.otlkMag, 0), 50);
    }

    let chc = 50;
    if (stock.b) {
      chc = (chc + stock.otlkMag) / 100;
    } else {
      chc = (chc - stock.otlkMag) / 100;
    }
    if (stock.price >= stock.cap) {
      chc = 0.1; // "Soft Limit" on stock price. It could still go up but its unlikely
      stock.b = false;
    }
    if (!Number.isFinite(chc)) {
      chc = 0.5;
    } else {
      chc = Math.min(Math.max(chc, 0), 1);
    }

    const c = Math.random();
    if (c < chc) {
      stock.changePrice(stock.price * (1 + av));
      processOrders(stock, OrderType.LimitBuy, PositionType.Short, processOrderRefs);
      processOrders(stock, OrderType.LimitSell, PositionType.Long, processOrderRefs);
      processOrders(stock, OrderType.StopBuy, PositionType.Long, processOrderRefs);
      processOrders(stock, OrderType.StopSell, PositionType.Short, processOrderRefs);
      processOrders(stock, OrderType.LimitBuy, PositionType.Long, processOrderRefs);
      processOrders(stock, OrderType.LimitSell, PositionType.Short, processOrderRefs);
      processOrders(stock, OrderType.StopBuy, PositionType.Short, processOrderRefs);
      processOrders(stock, OrderType.StopSell, PositionType.Long, processOrderRefs);
    } else {
      stock.changePrice(stock.price / (1 + av));
      processOrders(stock, OrderType.LimitBuy, PositionType.Long, processOrderRefs);
      processOrders(stock, OrderType.LimitSell, PositionType.Short, processOrderRefs);
      processOrders(stock, OrderType.StopBuy, PositionType.Short, processOrderRefs);
      processOrders(stock, OrderType.StopSell, PositionType.Long, processOrderRefs);
      processOrders(stock, OrderType.LimitBuy, PositionType.Short, processOrderRefs);
      processOrders(stock, OrderType.LimitSell, PositionType.Long, processOrderRefs);
      processOrders(stock, OrderType.StopBuy, PositionType.Long, processOrderRefs);
      processOrders(stock, OrderType.StopSell, PositionType.Short, processOrderRefs);
    }

    let otlkMagChange = stock.otlkMag * av;
    if (stock.otlkMag < 5) {
      if (stock.otlkMag <= 1) {
        otlkMagChange = 1;
      } else {
        otlkMagChange *= 10;
      }
    }
    stock.cycleForecast(otlkMagChange);
    stock.cycleForecastForecast(otlkMagChange / 2);

    // Shares required for price movement gradually approaches max over time
    if (!Number.isFinite(stock.shareTxUntilMovement)) {
      stock.shareTxUntilMovement = stock.shareTxForMovement;
    } else {
      stock.shareTxUntilMovement = Math.min(stock.shareTxUntilMovement + 10, stock.shareTxForMovement);
    }

    let hasInvalidHistory =
      !Array.isArray(stock.priceHistory) || stock.priceHistory.length > StockPriceHistoryMaxLength;
    if (!hasInvalidHistory) {
      for (let i = 0; i < stock.priceHistory.length; ++i) {
        if (!isValidPriceHistoryEntry(stock.priceHistory[i])) {
          hasInvalidHistory = true;
          break;
        }
      }
    }
    if (hasInvalidHistory) {
      stock.priceHistory = sanitizePriceHistory(stock.priceHistory);
    }
    stock.priceHistory.push({ timeMs: Date.now(), price: stock.price });
    if (stock.priceHistory.length > StockPriceHistoryMaxLength) {
      stock.priceHistory.splice(0, stock.priceHistory.length - StockPriceHistoryMaxLength);
    }
  }
  // Handle "nextUpdate" resolver after this update
  if (StockMarketPromise.resolve) {
    StockMarketPromise.resolve(StockMarketConstants.msPerStockUpdate);
    StockMarketPromise.resolve = null;
    StockMarketPromise.promise = null;
  }
}
