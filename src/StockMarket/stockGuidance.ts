import { EventEmitter } from "../utils/EventEmitter";
import { StockMarketConstants } from "./data/Constants";
import type { Order } from "./Order";
import type { Stock } from "./Stock";

export const StockGuidanceEvents = new EventEmitter<[]>();

export const STOCK_LOW_CAPITAL_THRESHOLD = 2_000_000;
export const STOCK_HIGH_COMMISSION_RATIO = 0.05;

/**
 * Session-only UI preference for the Stock Market Quick-Start Guide.
 * `null` follows the automatic collapse rule; `true` forces hidden; `false` forces expanded.
 */
let stockGuideDismissed: boolean | null = null;

export function isStockGuideDismissed(): boolean {
  return stockGuideDismissed === true;
}

export function getStockGuideManualState(): boolean | null {
  return stockGuideDismissed;
}

export function isStockGuideHidden(autoCollapsed: boolean): boolean {
  return stockGuideDismissed !== null ? stockGuideDismissed : autoCollapsed;
}

export function setStockGuideDismissed(dismissed: boolean): void {
  if (stockGuideDismissed === dismissed) return;
  stockGuideDismissed = dismissed;
  StockGuidanceEvents.emit();
}

export function resetStockGuideDismissal(): void {
  if (stockGuideDismissed === null) return;
  stockGuideDismissed = null;
  StockGuidanceEvents.emit();
}

export type StockPositionInput = Pick<
  Stock,
  "playerShares" | "playerAvgPx" | "playerShortShares" | "playerAvgShortPx" | "getBidPrice" | "getAskPrice"
>;

export interface StockPositionSummary {
  hasLong: boolean;
  hasShort: boolean;
  hasPosition: boolean;
  openLegs: number;
  longCostBasis: number;
  longGrossValue: number;
  longNetLiquidation: number;
  longNetPnl: number;
  longNetPnlPct: number;
  shortCostBasis: number;
  shortGrossValue: number;
  shortNetLiquidation: number;
  shortNetPnl: number;
  shortNetPnlPct: number;
  totalCostBasis: number;
  totalGrossValue: number;
  totalNetLiquidation: number;
  totalNetPnl: number;
  totalNetPnlPct: number;
  tinyLegs: number;
  hasTinyLeg: boolean;
}

export interface TradeCommissionWarning {
  severity: "error" | "warning";
  netProceeds: number;
  commissionRatio: number;
  message: string;
}

export interface StockMarketAlert {
  id: "tiny-positions" | "aug-reset-reminder" | "no-4s-data" | "low-trading-capital" | "wse-locked";
  severity: "error" | "warning" | "info" | "success";
  message: string;
  critical: boolean;
}

export interface StockLoopStep {
  id: string;
  title: string;
  detail: string;
}

export interface StockGuidanceOptions {
  hasWseAccount: boolean;
  hasTixApiAccess: boolean;
  has4SData: boolean;
  has4SDataTixApi: boolean;
  disable4SData: boolean;
  canShort: boolean;
  canPlaceOrders: boolean;
  playerMoney: number;
}

export interface StockMarketGuidanceSummary {
  heldPositionsCount: number;
  openPositionLegsCount: number;
  activeOrdersCount: number;
  tinyPositionsCount: number;
  totalCostBasis: number;
  totalGrossValue: number;
  totalNetLiquidation: number;
  totalNetPnl: number;
  totalNetPnlPct: number;
  alerts: StockMarketAlert[];
  autoCollapsed: boolean;
  coreLoopSteps: StockLoopStep[];
}

function safeFinite(n: number): number {
  return Number.isFinite(n) ? n : 0;
}

export function computeStockPositionSummary(stock: StockPositionInput): StockPositionSummary {
  const commission = StockMarketConstants.StockMarketCommission;

  const longShares = Number.isFinite(stock.playerShares) && stock.playerShares > 0 ? stock.playerShares : 0;
  const hasLong = longShares > 0;
  const longAvgPx = hasLong && Number.isFinite(stock.playerAvgPx) && stock.playerAvgPx >= 0 ? stock.playerAvgPx : 0;
  const rawBid = hasLong ? stock.getBidPrice() : 0;
  const safeBid = Number.isFinite(rawBid) && rawBid > 0 ? rawBid : 0;
  const longCostBasis = hasLong ? safeFinite(longShares * longAvgPx) : 0;
  const longGrossValue = hasLong ? safeFinite(longShares * safeBid) : 0;
  const longNetLiquidation = hasLong ? safeFinite(longGrossValue - commission) : 0;
  const longNetPnl = hasLong ? safeFinite(longNetLiquidation - longCostBasis) : 0;
  const longNetPnlPct = hasLong && longCostBasis > 0 ? safeFinite(longNetPnl / longCostBasis) : 0;

  const shortShares =
    Number.isFinite(stock.playerShortShares) && stock.playerShortShares > 0 ? stock.playerShortShares : 0;
  const hasShort = shortShares > 0;
  const shortAvgPx =
    hasShort && Number.isFinite(stock.playerAvgShortPx) && stock.playerAvgShortPx >= 0 ? stock.playerAvgShortPx : 0;
  const rawAsk = hasShort ? stock.getAskPrice() : 0;
  const safeAsk = Number.isFinite(rawAsk) && rawAsk > 0 ? rawAsk : 0;
  const shortCostBasis = hasShort ? safeFinite(shortShares * shortAvgPx) : 0;
  const shortGrossValue = hasShort ? safeFinite(shortCostBasis + (shortAvgPx - safeAsk) * shortShares) : 0;
  const shortNetLiquidation = hasShort ? safeFinite(shortGrossValue - commission) : 0;
  const shortNetPnl = hasShort ? safeFinite(shortNetLiquidation - shortCostBasis) : 0;
  const shortNetPnlPct = hasShort && shortCostBasis > 0 ? safeFinite(shortNetPnl / shortCostBasis) : 0;

  const hasPosition = hasLong || hasShort;
  const openLegs = (hasLong ? 1 : 0) + (hasShort ? 1 : 0);
  const totalCostBasis = safeFinite(longCostBasis + shortCostBasis);
  const totalGrossValue = safeFinite(longGrossValue + shortGrossValue);
  const totalNetLiquidation = safeFinite(longNetLiquidation + shortNetLiquidation);
  const totalNetPnl = safeFinite(longNetPnl + shortNetPnl);
  const totalNetPnlPct = totalCostBasis > 0 ? safeFinite(totalNetPnl / totalCostBasis) : 0;
  const tinyLegs =
    (hasLong && longGrossValue <= commission ? 1 : 0) + (hasShort && shortGrossValue <= commission ? 1 : 0);
  const hasTinyLeg = tinyLegs > 0;

  return {
    hasLong,
    hasShort,
    hasPosition,
    openLegs,
    longCostBasis,
    longGrossValue,
    longNetLiquidation,
    longNetPnl,
    longNetPnlPct,
    shortCostBasis,
    shortGrossValue,
    shortNetLiquidation,
    shortNetPnl,
    shortNetPnlPct,
    totalCostBasis,
    totalGrossValue,
    totalNetLiquidation,
    totalNetPnl,
    totalNetPnlPct,
    tinyLegs,
    hasTinyLeg,
  };
}

export function getTradeCommissionWarning(
  shares: number,
  unitPrice: number,
  isSell: boolean,
): TradeCommissionWarning | null {
  if (!Number.isFinite(shares) || shares <= 0 || !Number.isFinite(unitPrice) || unitPrice <= 0) {
    return null;
  }
  const gross = shares * unitPrice;
  if (!Number.isFinite(gross) || gross <= 0) {
    return null;
  }
  const commission = StockMarketConstants.StockMarketCommission;
  const commissionRatio = commission / gross;

  if (isSell && gross < commission) {
    return {
      severity: "error",
      netProceeds: gross - commission,
      commissionRatio,
      message:
        "Net cash loss after the $100k commission fee — selling now yields less than the $100k transaction commission.",
    };
  }

  if (isSell && gross === commission) {
    return {
      severity: "error",
      netProceeds: 0,
      commissionRatio,
      message: "$0 net proceeds — the $100k commission fee eats the entire sale.",
    };
  }

  if (commissionRatio > STOCK_HIGH_COMMISSION_RATIO) {
    const ratioPct = (commissionRatio * 100).toFixed(1);
    return {
      severity: "warning",
      netProceeds: isSell ? gross - commission : gross + commission,
      commissionRatio,
      message: `High commission impact: the $100k fee is ${ratioPct}% of this trade.`,
    };
  }

  return null;
}

function isValidOrderLike(item: unknown): boolean {
  if (item == null || typeof item !== "object") {
    return false;
  }
  const shares: unknown = Reflect.get(item, "shares");
  const price: unknown = Reflect.get(item, "price");
  return (
    typeof shares === "number" &&
    typeof price === "number" &&
    Number.isFinite(shares) &&
    shares > 0 &&
    Number.isFinite(price) &&
    price > 0
  );
}

function countValidOrdersForStocks(
  stocks: readonly Stock[],
  orders: Record<string, Order[] | undefined> | null | undefined,
): number {
  if (orders == null || typeof orders !== "object" || Array.isArray(orders)) {
    return 0;
  }
  let count = 0;
  const seenSymbols = new Set<string>();
  for (const stock of stocks) {
    const sym = stock.symbol;
    if (typeof sym !== "string" || seenSymbols.has(sym) || !Object.hasOwn(orders, sym)) {
      continue;
    }
    seenSymbols.add(sym);
    const rawList: unknown = orders[sym];
    if (!Array.isArray(rawList)) {
      continue;
    }
    for (const item of rawList as readonly unknown[]) {
      if (isValidOrderLike(item)) {
        count++;
      }
    }
  }
  return count;
}

export function computeStockMarketGuidance(
  stocks: readonly Stock[],
  orders: Record<string, Order[] | undefined> | null | undefined,
  options: StockGuidanceOptions,
): StockMarketGuidanceSummary {
  let heldPositionsCount = 0;
  let openPositionLegsCount = 0;
  let tinyPositionsCount = 0;
  let totalCostBasis = 0;
  let totalGrossValue = 0;
  let totalNetLiquidation = 0;
  let totalNetPnl = 0;

  for (const stock of stocks) {
    const summary = computeStockPositionSummary(stock);
    if (!summary.hasPosition) {
      continue;
    }
    heldPositionsCount++;
    openPositionLegsCount += summary.openLegs;
    tinyPositionsCount += summary.tinyLegs;
    totalCostBasis = safeFinite(totalCostBasis + summary.totalCostBasis);
    totalGrossValue = safeFinite(totalGrossValue + summary.totalGrossValue);
    totalNetLiquidation = safeFinite(totalNetLiquidation + summary.totalNetLiquidation);
    totalNetPnl = safeFinite(totalNetPnl + summary.totalNetPnl);
  }

  const totalNetPnlPct = totalCostBasis > 0 ? safeFinite(totalNetPnl / totalCostBasis) : 0;
  const activeOrdersCount = countValidOrdersForStocks(stocks, orders);

  const alerts: StockMarketAlert[] = [];

  if (tinyPositionsCount > 0) {
    alerts.push({
      id: "tiny-positions",
      severity: "error",
      message: `${tinyPositionsCount} open position${
        tinyPositionsCount === 1 ? " leg is" : " legs are"
      } worth $100k or less — selling now would yield $0 or lose cash after the $100k commission fee!`,
      critical: true,
    });
  }

  if (options.hasWseAccount && heldPositionsCount > 0) {
    alerts.push({
      id: "aug-reset-reminder",
      severity: "warning",
      message: `You hold ${heldPositionsCount} stock position${
        heldPositionsCount === 1 ? "" : "s"
      } — remember to sell before installing Augmentations, because all held shares are wiped on reset.`,
      critical: false,
    });
  }

  if (options.hasWseAccount && !options.has4SData && !options.disable4SData) {
    alerts.push({
      id: "no-4s-data",
      severity: "warning",
      message:
        "4S Market Data is not unlocked yet — Price Forecasts and Volatility are hidden. Watch price history charts or save for 4S Market Data UI.",
      critical: false,
    });
  }

  if (
    options.hasWseAccount &&
    heldPositionsCount === 0 &&
    Number.isFinite(options.playerMoney) &&
    options.playerMoney < STOCK_LOW_CAPITAL_THRESHOLD
  ) {
    alerts.push({
      id: "low-trading-capital",
      severity: "warning",
      message:
        "Low trading capital: every buy + sell costs $200k round-trip in commission. Build more cash first so fees do not eat your returns.",
      critical: false,
    });
  }

  if (!options.hasWseAccount) {
    alerts.push({
      id: "wse-locked",
      severity: "info",
      message:
        "Buy a WSE Account to unlock manual Stock Market trading here, or TIX API Access to automate trading via scripts.",
      critical: false,
    });
  }

  const scaleParts: string[] = [
    options.disable4SData
      ? "Buy TIX API access to automate trading strategies with ns.stock.* scripts."
      : "Buy TIX API access to automate with ns.stock.* scripts, and 4S Market Data TIX API to read forecasts in code.",
  ];
  if (options.canShort) {
    scaleParts.push("Shorting lets you profit when a stock's price drops.");
  }
  if (options.canPlaceOrders) {
    scaleParts.push("Limit and Stop orders automate entries and exits at target prices.");
  }

  const coreLoopSteps: StockLoopStep[] = [
    {
      id: "commission-spread",
      title: "1. Mind Spread & $100k Commission",
      detail:
        "Every buy AND every sell charges a flat $100k fee ($200k round-trip), plus you buy at Ask and sell at Bid. Avoid tiny trades.",
    },
    {
      id: "forecasts-volatility",
      title: options.disable4SData ? "2. Track Price Momentum" : "2. Read Forecasts & Volatility",
      detail: options.disable4SData
        ? "4S Market Data is disabled — expand any stock ticker to inspect its price history chart and spread before trading."
        : "4S Market Data displays Price Forecast ('+' favors rising, '-' favors falling) and Volatility (max % price move per tick).",
    },
    {
      id: "scale-automate",
      title: "3. Scale Up & Automate",
      detail: scaleParts.join(" "),
    },
    {
      id: "aug-reset",
      title: "4. Sell Before Installing Augmentations",
      detail:
        "WSE Account, TIX API, and 4S Market Data persist across Augmentation resets, but all held shares are wiped on install.",
    },
  ];

  const autoCollapsed = Boolean(
    options.has4SDataTixApi || (options.has4SData && (heldPositionsCount >= 3 || totalCostBasis >= 1e9)),
  );

  return {
    heldPositionsCount,
    openPositionLegsCount,
    activeOrdersCount,
    tinyPositionsCount,
    totalCostBasis,
    totalGrossValue,
    totalNetLiquidation,
    totalNetPnl,
    totalNetPnlPct,
    alerts: alerts.slice(0, 4),
    autoCollapsed,
    coreLoopSteps,
  };
}
