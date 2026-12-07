import { Stock } from "./Stock";
import { PositionType } from "@enums";
import { StockMarketConstants } from "./data/Constants";

// Amount by which a stock's forecast changes during each price movement
export const forecastChangePerPriceMovement = 0.006;

/**
 * Calculate the total cost of a "buy" transaction. This accounts for spread and commission.
 * @param {Stock} stock - Stock being purchased
 * @param {number} shares - Number of shares being transacted
 * @param {PositionType} posType - Long or short position
 * @returns {number | null} Total transaction cost. Returns null for an invalid transaction
 */
export function getBuyTransactionCost(stock: Stock, shares: number, posType: PositionType): number | null {
  if (typeof shares !== "number" || Number.isNaN(shares) || shares <= 0 || !(stock instanceof Stock)) {
    return null;
  }

  // Cap the 'shares' arg at the stock's maximum shares. This'll prevent
  // hanging in the case when a really big number is passed in
  shares = Math.min(shares, stock.maxShares);
  if (!Number.isFinite(shares) || shares <= 0) {
    return null;
  }

  if (posType !== PositionType.Long && posType !== PositionType.Short) {
    return null;
  }

  const isLong = posType === PositionType.Long;
  const unitPrice = isLong ? stock.getAskPrice() : stock.getBidPrice();
  if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
    return null;
  }

  // If the number of shares doesn't trigger a price movement, its a simple calculation
  const cost = shares * unitPrice + StockMarketConstants.StockMarketCommission;
  return Number.isFinite(cost) ? cost : null;
}

/**
 * Calculate the TOTAL amount of money gained from a sale (NOT net profit). This accounts
 * for spread and commission.
 * @param {Stock} stock - Stock being sold
 * @param {number} shares - Number of shares being transacted
 * @param {PositionType} posType - Long or short position
 * @returns {number | null} Amount of money gained from transaction. Returns null for an invalid transaction
 */
export function getSellTransactionGain(stock: Stock, shares: number, posType: PositionType): number | null {
  if (typeof shares !== "number" || Number.isNaN(shares) || shares <= 0 || !(stock instanceof Stock)) {
    return null;
  }

  // Cap the 'shares' arg at the stock's maximum shares. This'll prevent
  // hanging in the case when a really big number is passed in
  shares = Math.min(shares, stock.maxShares);
  if (!Number.isFinite(shares) || shares <= 0) {
    return null;
  }

  if (posType !== PositionType.Long && posType !== PositionType.Short) {
    return null;
  }

  const isLong = posType === PositionType.Long;
  if (isLong) {
    const bidPrice = stock.getBidPrice();
    if (!Number.isFinite(bidPrice) || bidPrice <= 0) {
      return null;
    }
    const gain = shares * bidPrice - StockMarketConstants.StockMarketCommission;
    return Number.isFinite(gain) ? gain : null;
  } else {
    // Calculating gains for a short position requires calculating the profit made
    const askPrice = stock.getAskPrice();
    if (!Number.isFinite(askPrice) || askPrice <= 0 || !Number.isFinite(stock.playerAvgShortPx)) {
      return null;
    }
    const origCost = shares * stock.playerAvgShortPx;
    const profit = (stock.playerAvgShortPx - askPrice) * shares - StockMarketConstants.StockMarketCommission;
    if (Number.isFinite(origCost) && Number.isFinite(profit)) {
      const gain = origCost + profit;
      if (Number.isFinite(gain)) {
        return gain;
      }
    }
    // Avoid Infinity + (-Infinity) = NaN cancellation when origCost overflows while askPrice is near 2 * playerAvgShortPx
    const unitReturn = stock.playerAvgShortPx - askPrice + stock.playerAvgShortPx;
    if (!Number.isFinite(unitReturn)) {
      return null;
    }
    const fallbackGain = shares * unitReturn - StockMarketConstants.StockMarketCommission;
    return Number.isFinite(fallbackGain) ? fallbackGain : null;
  }
}

/**
 * Processes a stock's change in forecast & second-order forecast
 * whenever it is transacted
 * @param {Stock} stock - Stock being sold
 * @param {number} shares - Number of shares being transacted
 * @param {PositionType} posType - Long or short position
 */
export function processTransactionForecastMovement(stock: Stock, shares: number): void {
  if (
    !Number.isFinite(shares) ||
    shares <= 0 ||
    !(stock instanceof Stock) ||
    !Number.isFinite(stock.shareTxForMovement) ||
    stock.shareTxForMovement <= 0
  ) {
    return;
  }

  // Cap the 'shares' arg at the stock's maximum shares. This'll prevent
  // hanging in the case when a really big number is passed in
  shares = Math.min(shares, stock.maxShares);
  if (!Number.isFinite(shares) || shares <= 0) {
    return;
  }

  if (!Number.isFinite(stock.shareTxUntilMovement) || stock.shareTxUntilMovement <= 0) {
    stock.shareTxUntilMovement = stock.shareTxForMovement;
  }

  // If there's only going to be one iteration at most
  const firstShares = stock.shareTxUntilMovement;
  if (shares <= firstShares) {
    stock.shareTxUntilMovement -= shares;
    if (stock.shareTxUntilMovement <= 0) {
      stock.shareTxUntilMovement = stock.shareTxForMovement;
      stock.influenceForecast(forecastChangePerPriceMovement);
      stock.influenceForecastForecast(forecastChangePerPriceMovement * (stock.mv / 100));
    }

    return;
  }

  // Calculate how many iterations of price changes we need to account for
  const remainingShares = shares - firstShares;
  let numIterations = 1 + Math.ceil(remainingShares / stock.shareTxForMovement);

  // If on the off chance we end up perfectly at the next price movement
  stock.shareTxUntilMovement =
    stock.shareTxForMovement - ((shares - stock.shareTxUntilMovement) % stock.shareTxForMovement);
  if (stock.shareTxUntilMovement === stock.shareTxForMovement || stock.shareTxUntilMovement <= 0) {
    ++numIterations;
    stock.shareTxUntilMovement = stock.shareTxForMovement;
  }

  // Forecast always decreases in magnitude
  const forecastChange = forecastChangePerPriceMovement * (numIterations - 1);
  const forecastForecastChange = forecastChange * (stock.mv / 100);
  stock.influenceForecast(forecastChange);
  stock.influenceForecastForecast(forecastForecastChange);
}

/**
 * Calculate the maximum number of shares of a stock that can be purchased.
 * Handles mid-transaction price movements, both L and S positions, etc.
 * Used for the "Buy Max" button in the UI
 * @param {Stock} stock - Stock being purchased
 * @param {PositionType} posType - Long or short position
 * @param {number} money - Amount of money player has
 * @returns maximum number of shares that the player can purchase
 */
export function calculateBuyMaxAmount(stock: Stock, posType: PositionType, money: number): number {
  if (!(stock instanceof Stock) || typeof money !== "number" || Number.isNaN(money) || money <= 0) {
    return 0;
  }

  if (posType !== PositionType.Long && posType !== PositionType.Short) {
    return 0;
  }

  const isLong = posType === PositionType.Long;
  const currPrice = isLong ? stock.getAskPrice() : stock.getBidPrice();
  if (!Number.isFinite(currPrice) || currPrice <= 0) {
    return 0;
  }

  if (money === Infinity) {
    return Number.isFinite(stock.maxShares) && stock.maxShares > 0 ? Math.floor(stock.maxShares) : 0;
  }

  const remainingMoney = money - StockMarketConstants.StockMarketCommission;
  if (remainingMoney <= 0) {
    return 0;
  }

  const maxAffordable = remainingMoney / currPrice;
  if (!Number.isFinite(maxAffordable)) {
    return Number.isFinite(stock.maxShares) && stock.maxShares > 0 ? Math.floor(stock.maxShares) : 0;
  }

  let shares = Math.floor(maxAffordable);
  while (shares > 0 && shares * currPrice + StockMarketConstants.StockMarketCommission > money) {
    const step = shares > Number.MAX_SAFE_INTEGER ? Math.ceil(shares * Number.EPSILON) : 1;
    const next = shares - step;
    if (next >= shares) {
      return 0;
    }
    shares = next;
  }
  return shares;
}
