import { IMinMaxRange } from "../types";
import { makeSerializable } from "../utils/GenericReviver";
import type { IReviverValue } from "../utils/JSONReviver";
import { isObject } from "../utils/TypeAssertion";
import { getRandomIntInclusive } from "../utils/helpers/getRandomIntInclusive";
import { InitStockMetadata } from "./data/InitStockMetadata";

export const StockForecastInfluenceLimit = 5;
export const StockPriceHistoryMaxLength = 10;

const MaxValidDateTimeMs = 8.64e15;
const MaxValidSpreadPerc = 99.99;

let initStockMetadataByName: Map<string, IConstructorParams> | null = null;
let initStockMetadataBySymbol: Map<string, IConstructorParams> | null = null;

function findInitStockMetadata(name: unknown, symbol: unknown): IConstructorParams | undefined {
  if (initStockMetadataByName === null || initStockMetadataBySymbol === null) {
    initStockMetadataByName = new Map<string, IConstructorParams>();
    initStockMetadataBySymbol = new Map<string, IConstructorParams>();
    for (const meta of InitStockMetadata) {
      initStockMetadataByName.set(meta.name, meta);
      initStockMetadataBySymbol.set(meta.symbol, meta);
    }
  }
  if (typeof name === "string") {
    const byName = initStockMetadataByName.get(name);
    if (byName !== undefined) {
      return byName;
    }
  }
  if (typeof symbol === "string") {
    return initStockMetadataBySymbol.get(symbol);
  }
  return undefined;
}

function getFallbackNumber(n: number | IMinMaxRange): number {
  if (typeof n === "number") {
    return n;
  }
  const mid = (n.min + n.max) / 2;
  return typeof n.divisor === "number" && n.divisor > 0 ? mid / n.divisor : mid;
}

function getFallbackTotalShares(meta: IConstructorParams): number {
  const initPrice = getFallbackNumber(meta.initPrice);
  const unrounded = meta.marketCap / initPrice;
  return Math.max(1e5, Math.round(unrounded / 1e5) * 1e5);
}

function getFallbackMaxShares(meta: IConstructorParams): number {
  const totalShares = getFallbackTotalShares(meta);
  return Math.max(1e5, Math.round((totalShares * 0.2) / 1e5) * 1e5);
}

const StockSerializedKeys = [
  "name",
  "symbol",
  "price",
  "lastPrice",
  "playerShares",
  "playerAvgPx",
  "playerShortShares",
  "playerAvgShortPx",
  "mv",
  "b",
  "otlkMag",
  "otlkMagForecast",
  "cap",
  "spreadPerc",
  "shareTxForMovement",
  "shareTxUntilMovement",
  "totalShares",
  "maxShares",
  "priceHistory",
] as const;

export interface IStockPriceHistoryEntry {
  timeMs: number;
  price: number;
}

export function isValidPriceHistoryEntry(entry: unknown): entry is IStockPriceHistoryEntry {
  if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
    return false;
  }
  if (
    !Object.hasOwn(entry, "timeMs") ||
    !Object.hasOwn(entry, "price") ||
    !("timeMs" in entry) ||
    !("price" in entry)
  ) {
    return false;
  }
  const timeMs = entry.timeMs;
  const price = entry.price;
  return (
    typeof timeMs === "number" &&
    Number.isFinite(timeMs) &&
    Math.abs(timeMs) <= MaxValidDateTimeMs &&
    typeof price === "number" &&
    Number.isFinite(price) &&
    price > 0
  );
}

export function sanitizePriceHistory(raw: unknown): IStockPriceHistoryEntry[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const sanitized: IStockPriceHistoryEntry[] = [];
  for (let i = raw.length - 1; i >= 0 && sanitized.length < StockPriceHistoryMaxLength; --i) {
    const entry: unknown = raw[i];
    if (isValidPriceHistoryEntry(entry)) {
      sanitized.push({ timeMs: entry.timeMs, price: entry.price });
    }
  }
  sanitized.reverse();
  return sanitized;
}

export interface IConstructorParams {
  b: boolean;
  initPrice: number | IMinMaxRange;
  marketCap: number;
  mv: number | IMinMaxRange;
  name: string;
  otlkMag: number;
  spreadPerc: number | IMinMaxRange;
  shareTxForMovement: number | IMinMaxRange;
  symbol: string;
}

const defaultConstructorParams: IConstructorParams = {
  b: true,
  initPrice: 10e3,
  marketCap: 1e12,
  mv: 1,
  name: "",
  otlkMag: 0,
  spreadPerc: 0,
  shareTxForMovement: 1e6,
  symbol: "",
};

// Helper function that convert a IMinMaxRange to a number
function toNumber(n: number | IMinMaxRange): number {
  let value: number;
  switch (typeof n) {
    case "number": {
      return n;
    }
    case "object": {
      const range = n;
      value = getRandomIntInclusive(range.min, range.max);
      break;
    }
    default:
      throw Error(`Do not know how to convert the type '${typeof n}' to a number`);
  }

  if (typeof n === "object" && typeof n.divisor === "number") {
    return value / n.divisor;
  }

  return value;
}

/** Represents the valuation of a company in the World Stock Exchange. */
export class Stock {
  /** Bear or bull (more likely to go up or down, based on otlkMag) */
  b: boolean;

  /** Maximum price of a stock (per share) */
  readonly cap: number;

  /** Stocks previous share price */
  lastPrice: number;

  /** Maximum number of shares that player can own (both long and short combined) */
  readonly maxShares: number;

  /** Maximum volatility */
  readonly mv: number;

  /** Name of the company that the stock is for */
  readonly name: string;

  /**
   * Outlook magnitude. Represents the stock's forecast and likelihood
   * of increasing/decreasing (based on whether its in bear or bull mode)
   */
  otlkMag: number;

  /**
   * Forecast of outlook magnitude. Essentially a second-order forecast.
   * Unlike 'otlkMag', this number is on an absolute scale from 0-100 (rather than 0-50)
   */
  otlkMagForecast: number;

  /** Average price of stocks that the player owns in the LONG position */
  playerAvgPx: number;

  /** Average price of stocks that the player owns in the SHORT position */
  playerAvgShortPx: number;

  /** Number of shares the player owns in the LONG position */
  playerShares: number;

  /** Number of shares the player owns in the SHORT position */
  playerShortShares: number;

  /** Stock's share price */
  price: number;

  /** How many shares need to be transacted in order to trigger a price movement */
  readonly shareTxForMovement: number;

  /**
   * How many share transactions remaining until a price movement occurs
   * (separately tracked for upward and downward movements)
   */
  shareTxUntilMovement: number;

  /**
   * Spread percentage. The bid/ask prices for this stock are N% above or below
   * the "real price" to emulate spread.
   */
  readonly spreadPerc: number;

  /** The stock's ticker symbol */
  readonly symbol: string;

  /**
   * Total number of shares of this stock
   * This is different than maxShares, as this is like authorized stock while
   * maxShares is outstanding stock.
   */
  readonly totalShares: number;

  priceHistory: IStockPriceHistoryEntry[];

  constructor(p: IConstructorParams = defaultConstructorParams) {
    this.name = p.name;
    this.symbol = p.symbol;
    this.price = toNumber(p.initPrice);
    this.lastPrice = this.price;
    this.playerShares = 0;
    this.playerAvgPx = 0;
    this.playerShortShares = 0;
    this.playerAvgShortPx = 0;
    this.mv = toNumber(p.mv);
    this.b = p.b;
    this.otlkMag = p.otlkMag;
    this.otlkMagForecast = this.getAbsoluteForecast();
    this.cap = getRandomIntInclusive(this.price * 1e3, this.price * 25e3);
    this.spreadPerc = toNumber(p.spreadPerc);
    this.shareTxForMovement = toNumber(p.shareTxForMovement);
    this.shareTxUntilMovement = this.shareTxForMovement;

    // Total shares is determined by market cap, and is rounded to nearest 100k
    const totalSharesUnrounded: number = p.marketCap / this.price;
    this.totalShares = Math.round(totalSharesUnrounded / 1e5) * 1e5;

    // Max Shares (Outstanding shares) is a percentage of total shares
    const outstandingSharePercentage = 0.2;
    this.maxShares = Math.round((this.totalShares * outstandingSharePercentage) / 1e5) * 1e5;

    this.priceHistory = [];
  }

  /** Safely set the stock's second-order forecast to a new value */
  changeForecastForecast(newff: number): void {
    if (!Number.isFinite(newff)) {
      if (!Number.isFinite(this.otlkMagForecast)) {
        this.otlkMagForecast = 50;
      }
      return;
    }
    if (newff > 100) {
      this.otlkMagForecast = 100;
    } else if (newff < 0) {
      this.otlkMagForecast = 0;
    } else {
      this.otlkMagForecast = newff;
    }
  }

  /** Set the stock to a new price. Also updates the stock's previous price tracker */
  changePrice(newPrice: number): void {
    if (!Number.isFinite(newPrice) || newPrice <= 0) {
      return;
    }
    this.lastPrice = Number.isFinite(this.price) && this.price > 0 ? this.price : newPrice;
    this.price = newPrice;
  }

  /**
   * Change the stock's forecast during a stock market 'tick'.
   * The way a stock's forecast changes depends on various internal properties,
   * but is ultimately determined by RNG
   */
  cycleForecast(changeAmt = 0.1): void {
    if (!Number.isFinite(this.otlkMag)) {
      this.otlkMag = 0;
    }
    if (!Number.isFinite(changeAmt) || changeAmt < 0) {
      return;
    }
    const increaseChance = this.getForecastIncreaseChance();

    if (Math.random() < increaseChance) {
      // Forecast increases
      if (this.b) {
        this.otlkMag += changeAmt;
      } else {
        this.otlkMag -= changeAmt;
      }
    } else if (this.b) {
      // Forecast decreases
      this.otlkMag -= changeAmt;
    } else {
      this.otlkMag += changeAmt;
    }

    if (this.otlkMag < 0) {
      this.otlkMag *= -1;
      this.b = !this.b;
    }
    this.otlkMag = Math.min(this.otlkMag, 50);
  }

  /**
   * Change's the stock's second-order forecast during a stock market 'tick'.
   * The change for the second-order forecast to increase is 50/50
   */
  cycleForecastForecast(changeAmt = 0.1): void {
    if (!Number.isFinite(this.otlkMagForecast)) {
      this.otlkMagForecast = 50;
    }
    if (!Number.isFinite(changeAmt)) {
      return;
    }
    if (Math.random() < 0.5) {
      this.changeForecastForecast(this.otlkMagForecast + changeAmt);
    } else {
      this.changeForecastForecast(this.otlkMagForecast - changeAmt);
    }
  }

  /**
   * "Flip" the stock's second-order forecast. This can occur during a
   * stock market "cycle" (determined by RNG). It is used to simulate
   * RL stock market cycles and introduce volatility
   */
  flipForecastForecast(): void {
    if (!Number.isFinite(this.otlkMagForecast)) {
      this.otlkMagForecast = 50;
      return;
    }
    this.changeForecastForecast(100 - this.otlkMagForecast);
  }

  /** Returns the stock's absolute forecast, which is a number between 0-100 */
  getAbsoluteForecast(): number {
    const mag = Number.isFinite(this.otlkMag) ? Math.min(Math.max(this.otlkMag, -50), 50) : 0;
    return this.b ? 50 + mag : 50 - mag;
  }

  /** Return the price at which YOUR stock is bought (market ask price). Accounts for spread */
  getAskPrice(): number {
    return this.price * (1 + this.spreadPerc / 100);
  }

  /** Return the price at which YOUR stock is sold (market bid price). Accounts for spread */
  getBidPrice(): number {
    return this.price * (1 - this.spreadPerc / 100);
  }

  /** Returns the chance (0-1 decimal) that a stock has of having its forecast increase */
  getForecastIncreaseChance(): number {
    const forecastForecast = Number.isFinite(this.otlkMagForecast) ? this.otlkMagForecast : 50;
    const diff = forecastForecast - this.getAbsoluteForecast();

    return (50 + Math.min(Math.max(diff, -45), 45)) / 100;
  }

  /**
   * Changes a stock's forecast. This is used when the stock is influenced
   * by a transaction. The stock's forecast always goes towards 50, but the
   * movement is capped by a certain threshold/limit
   */
  influenceForecast(change: number): void {
    if (!Number.isFinite(this.otlkMag)) {
      this.otlkMag = 0;
      return;
    }
    if (!Number.isFinite(change) || change <= 0) {
      return;
    }
    if (this.otlkMag > StockForecastInfluenceLimit) {
      this.otlkMag = Math.max(StockForecastInfluenceLimit, this.otlkMag - change);
    }
  }

  /**
   * Changes a stock's second-order forecast. This is used when the stock is
   * influenced by a transaction. The stock's second-order forecast always
   * goes towards 50.
   */
  influenceForecastForecast(change: number): void {
    if (!Number.isFinite(this.otlkMagForecast)) {
      this.otlkMagForecast = 50;
      return;
    }
    if (!Number.isFinite(change) || change <= 0) {
      return;
    }
    if (this.otlkMagForecast > 50) {
      this.otlkMagForecast -= change;
      this.otlkMagForecast = Math.max(50, this.otlkMagForecast);
    } else if (this.otlkMagForecast < 50) {
      this.otlkMagForecast += change;
      this.otlkMagForecast = Math.min(50, this.otlkMagForecast);
    }
  }

  static jsonReviver(value: IReviverValue): Stock {
    if (!isObject(value.data)) {
      return null as unknown as Stock;
    }
    const data = value.data;
    const stock = new Stock();
    const target = stock as unknown as Record<string, unknown>;
    for (const key of StockSerializedKeys) {
      if (Object.hasOwn(data, key)) {
        const val = data[key];
        if (val !== undefined) {
          target[key] = val;
        }
      }
    }

    if (typeof stock.name !== "string") {
      target.name = "";
    }
    if (typeof stock.symbol !== "string") {
      target.symbol = "";
    }
    const initMeta = findInitStockMetadata(stock.name, stock.symbol);
    if (typeof stock.b !== "boolean") {
      stock.b = initMeta ? initMeta.b : defaultConstructorParams.b;
    }

    if (typeof stock.price !== "number" || !Number.isFinite(stock.price) || stock.price <= 0) {
      stock.price = initMeta ? getFallbackNumber(initMeta.initPrice) : 1;
    }
    if (typeof stock.lastPrice !== "number" || !Number.isFinite(stock.lastPrice) || stock.lastPrice <= 0) {
      stock.lastPrice = stock.price;
    }
    if (typeof stock.maxShares !== "number" || !Number.isFinite(stock.maxShares) || stock.maxShares <= 0) {
      target.maxShares = initMeta ? getFallbackMaxShares(initMeta) : 1;
    } else if (stock.maxShares > Number.MAX_SAFE_INTEGER) {
      target.maxShares = Number.MAX_SAFE_INTEGER;
    }
    if (typeof stock.totalShares !== "number" || !Number.isFinite(stock.totalShares) || stock.totalShares <= 0) {
      target.totalShares = initMeta ? getFallbackTotalShares(initMeta) : stock.maxShares;
    } else if (stock.totalShares > Number.MAX_SAFE_INTEGER) {
      target.totalShares = Number.MAX_SAFE_INTEGER;
    }
    if (typeof stock.cap !== "number" || !Number.isFinite(stock.cap) || stock.cap <= 0) {
      const candidateCap = initMeta ? getFallbackNumber(initMeta.initPrice) * 1e3 : stock.price * 10;
      target.cap = Number.isFinite(candidateCap) && candidateCap > 0 ? candidateCap : stock.price;
    }
    if (typeof stock.mv !== "number" || !Number.isFinite(stock.mv) || stock.mv < 0) {
      target.mv = initMeta ? getFallbackNumber(initMeta.mv) : 0;
    }
    if (
      typeof stock.spreadPerc !== "number" ||
      !Number.isFinite(stock.spreadPerc) ||
      stock.spreadPerc < 0 ||
      stock.spreadPerc > MaxValidSpreadPerc
    ) {
      target.spreadPerc = initMeta ? getFallbackNumber(initMeta.spreadPerc) : 0;
    }
    if (typeof stock.otlkMag !== "number" || !Number.isFinite(stock.otlkMag)) {
      stock.otlkMag = initMeta ? initMeta.otlkMag : 0;
    } else if (stock.otlkMag < 0) {
      stock.b = !stock.b;
      stock.otlkMag = Math.min(-stock.otlkMag, 50);
    } else if (stock.otlkMag > 50) {
      stock.otlkMag = 50;
    }
    if (typeof stock.otlkMagForecast !== "number" || !Number.isFinite(stock.otlkMagForecast)) {
      stock.otlkMagForecast = stock.getAbsoluteForecast();
    } else if (stock.otlkMagForecast < 0) {
      stock.otlkMagForecast = 0;
    } else if (stock.otlkMagForecast > 100) {
      stock.otlkMagForecast = 100;
    }
    if (typeof stock.playerShares !== "number" || !Number.isFinite(stock.playerShares) || stock.playerShares < 0) {
      stock.playerShares = 0;
      stock.playerAvgPx = 0;
    }
    if (typeof stock.playerAvgPx !== "number" || !Number.isFinite(stock.playerAvgPx) || stock.playerAvgPx < 0) {
      stock.playerAvgPx = 0;
    }
    if (
      typeof stock.playerShortShares !== "number" ||
      !Number.isFinite(stock.playerShortShares) ||
      stock.playerShortShares < 0
    ) {
      stock.playerShortShares = 0;
      stock.playerAvgShortPx = 0;
    }
    if (
      typeof stock.playerAvgShortPx !== "number" ||
      !Number.isFinite(stock.playerAvgShortPx) ||
      stock.playerAvgShortPx < 0
    ) {
      stock.playerAvgShortPx = 0;
    }
    if (stock.playerShares > stock.maxShares) {
      stock.playerShares = stock.maxShares;
    }
    const remainingMaxShort = Math.max(0, stock.maxShares - stock.playerShares);
    if (stock.playerShortShares > remainingMaxShort) {
      stock.playerShortShares = remainingMaxShort;
    }
    if (stock.playerShares === 0) {
      stock.playerShares = 0;
      stock.playerAvgPx = 0;
    } else if (stock.playerAvgPx === 0) {
      stock.playerAvgPx = 0;
    }
    if (stock.playerShortShares === 0) {
      stock.playerShortShares = 0;
      stock.playerAvgShortPx = 0;
    } else if (stock.playerAvgShortPx === 0) {
      stock.playerAvgShortPx = 0;
    }
    if (
      typeof stock.shareTxForMovement !== "number" ||
      !Number.isFinite(stock.shareTxForMovement) ||
      stock.shareTxForMovement <= 0
    ) {
      target.shareTxForMovement = initMeta
        ? getFallbackNumber(initMeta.shareTxForMovement)
        : getFallbackNumber(defaultConstructorParams.shareTxForMovement);
    }
    if (
      typeof stock.shareTxUntilMovement !== "number" ||
      !Number.isFinite(stock.shareTxUntilMovement) ||
      stock.shareTxUntilMovement < 0 ||
      stock.shareTxUntilMovement > stock.shareTxForMovement
    ) {
      stock.shareTxUntilMovement = stock.shareTxForMovement;
    }

    stock.priceHistory = sanitizePriceHistory(stock.priceHistory);
    return stock;
  }

  static includedKeys = makeSerializable("Stock", Stock);
}
