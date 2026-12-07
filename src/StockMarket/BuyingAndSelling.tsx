/**
 * Functions for buying/selling stocks. There are four functions total, two for
 * long positions and two for short positions.
 */
import { Stock } from "./Stock";
import {
  getBuyTransactionCost,
  getSellTransactionGain,
  processTransactionForecastMovement,
} from "./StockMarketHelpers";
import { canAffordStockMarketCost } from "./StockMarketCosts";

import { PositionType } from "@enums";

import { StockMarketConstants } from "./data/Constants";
import { Player } from "@player";

import { formatMoney, formatShares } from "../ui/formatNumber";
import { Money } from "../ui/React/Money";

import { dialogBoxCreate } from "../ui/React/DialogBox";

import * as React from "react";
import { NetscriptContext } from "../Netscript/APIWrapper";
import { helpers } from "../Netscript/NetscriptHelpers";

/** Each function takes an optional config object as its last argument */
interface IOptions {
  rerenderFn?: () => void;
  suppressDialog?: boolean;
}

function hasValidShareCounts(stock: Stock): boolean {
  return (
    Number.isFinite(stock.maxShares) &&
    stock.maxShares > 0 &&
    Number.isFinite(stock.playerShares) &&
    stock.playerShares >= 0 &&
    Number.isFinite(stock.playerShortShares) &&
    stock.playerShortShares >= 0
  );
}

function computeWeightedAvgPrice(
  origShares: number,
  origAvgPx: number,
  addedShares: number,
  totalPrice: number,
  newShares: number,
): number {
  if (newShares <= 0) {
    return 0;
  }
  const origTotalRaw = origShares * origAvgPx;
  const newTotalRaw = origTotalRaw + totalPrice - StockMarketConstants.StockMarketCommission;
  if (Number.isFinite(origTotalRaw) && Number.isFinite(newTotalRaw)) {
    return newTotalRaw / newShares;
  }
  const safeOrigAvg = Number.isFinite(origAvgPx) && origAvgPx >= 0 ? origAvgPx : 0;
  const purchaseUnitPx = (totalPrice - StockMarketConstants.StockMarketCommission) / addedShares;
  return safeOrigAvg * (origShares / newShares) + purchaseUnitPx * (addedShares / newShares);
}

function subtractShares(owned: number, sold: number): number {
  if (sold >= owned) {
    return 0;
  }
  const remaining = owned - sold;
  return remaining > 0 ? remaining : 0;
}

/**
 * Attempt to buy a stock in the long position
 * @param {Stock} stock - Stock to buy
 * @param {number} shares - Number of shares to buy
 * @param {NetscriptContext} ctx - If this is being called through Netscript
 * @param opts - Optional configuration for this function's behavior. See top of file
 * @returns {boolean} - true if successful, false otherwise
 */
export function buyStock(
  stock: Stock,
  shares: number,
  ctx: NetscriptContext | null = null,
  opts: IOptions = {},
): boolean {
  // Validate arguments
  if (!(stock instanceof Stock) || !Number.isFinite(shares)) {
    if (ctx) {
      helpers.log(ctx, () => `Invalid arguments: stock='${stock?.name}' shares='${shares}'`);
    } else if (opts.suppressDialog !== true) {
      dialogBoxCreate("Failed to buy stock. This may be a bug, contact developer");
    }

    return false;
  }
  shares = Math.round(shares);
  if (shares <= 0) {
    return false;
  }

  // Would this purchase exceed the maximum number of shares?
  if (!hasValidShareCounts(stock)) {
    return false;
  }
  const newTotalShares = shares + stock.playerShares + stock.playerShortShares;
  if (!Number.isFinite(newTotalShares) || shares > stock.maxShares || newTotalShares > stock.maxShares) {
    if (ctx) {
      helpers.log(
        ctx,
        () =>
          `Purchasing '${newTotalShares}' shares would exceed ${stock.symbol}'s maximum (${stock.maxShares}) number of shares`,
      );
    } else if (opts.suppressDialog !== true) {
      dialogBoxCreate(
        `You cannot purchase this many shares. ${stock.symbol} has a maximum of ${formatShares(
          stock.maxShares,
        )} shares.`,
      );
    }

    return false;
  }

  // Does player have enough money?
  const totalPrice = getBuyTransactionCost(stock, shares, PositionType.Long);
  if (totalPrice == null) {
    return false;
  }
  if (!canAffordStockMarketCost(totalPrice)) {
    if (ctx) {
      helpers.log(
        ctx,
        () => `You do not have enough money to purchase this position. You need ${formatMoney(totalPrice)}.`,
      );
    } else if (opts.suppressDialog !== true) {
      dialogBoxCreate(
        <>
          You do not have enough money to purchase this. You need <Money money={totalPrice} />
        </>,
      );
    }

    return false;
  }

  const origShares = stock.playerShares;
  const nextShares = Number.isInteger(origShares) ? Math.round(origShares + shares) : origShares + shares;
  if (
    !Number.isFinite(nextShares) ||
    nextShares <= origShares ||
    nextShares > stock.maxShares ||
    nextShares + stock.playerShortShares > stock.maxShares
  ) {
    if (ctx) {
      helpers.log(
        ctx,
        () =>
          `Cannot purchase ${formatShares(shares)} shares of ${stock.symbol}: share count precision limit exceeded.`,
      );
    } else if (opts.suppressDialog !== true) {
      dialogBoxCreate(
        `Cannot purchase ${formatShares(shares)} shares of ${stock.symbol}: share count precision limit exceeded.`,
      );
    }
    return false;
  }

  Player.loseMoney(totalPrice, "stock");
  stock.playerShares = nextShares;
  stock.playerAvgPx = computeWeightedAvgPrice(origShares, stock.playerAvgPx, shares, totalPrice, stock.playerShares);
  processTransactionForecastMovement(stock, shares);
  if (opts.rerenderFn != null && typeof opts.rerenderFn === "function") {
    opts.rerenderFn();
  }

  if (ctx) {
    const resultTxt = `Bought ${formatShares(shares)} shares of ${stock.symbol} for ${formatMoney(
      totalPrice,
    )}. Paid ${formatMoney(StockMarketConstants.StockMarketCommission)} in commission fees.`;
    helpers.log(ctx, () => resultTxt);
  } else if (opts.suppressDialog !== true) {
    dialogBoxCreate(
      <>
        Bought {formatShares(shares)} shares of {stock.symbol} for <Money money={totalPrice} />. Paid{" "}
        <Money money={StockMarketConstants.StockMarketCommission} /> in commission fees.
      </>,
    );
  }

  return true;
}

/**
 * Attempt to sell a stock in the long position
 * @param {Stock} stock - Stock to sell
 * @param {number} shares - Number of shares to sell
 * @param {NetscriptContext} ctx - If this is being called through Netscript
 * @param opts - Optional configuration for this function's behavior. See top of file
 * returns {boolean} - true if successfully sells given number of shares OR MAX owned, false otherwise
 */
export function sellStock(
  stock: Stock,
  shares: number,
  ctx: NetscriptContext | null = null,
  opts: IOptions = {},
): boolean {
  // Sanitize/Validate arguments
  if (!(stock instanceof Stock) || typeof shares !== "number" || Number.isNaN(shares) || shares < 0) {
    if (ctx) {
      helpers.log(ctx, () => `Invalid arguments: stock='${stock?.name}' shares='${shares}'`);
    } else if (opts.suppressDialog !== true) {
      dialogBoxCreate(
        "Failed to sell stock. This is probably due to an invalid quantity. Otherwise, this may be a bug, contact developer",
      );
    }

    return false;
  }
  if (shares <= 0 || !Number.isFinite(stock.playerShares) || stock.playerShares <= 0) {
    return false;
  }
  shares = shares >= stock.playerShares ? stock.playerShares : Math.round(shares);
  if (Number.isFinite(stock.maxShares) && stock.maxShares > 0 && shares > stock.maxShares) {
    shares = stock.maxShares;
  }
  if (shares <= 0) {
    return false;
  }

  const origShares = stock.playerShares;
  const nextShares = subtractShares(origShares, shares);
  if (!Number.isFinite(nextShares) || nextShares >= origShares) {
    if (ctx) {
      helpers.log(
        ctx,
        () => `Cannot sell ${formatShares(shares)} shares of ${stock.symbol}: share count precision limit exceeded.`,
      );
    } else if (opts.suppressDialog !== true) {
      dialogBoxCreate(
        `Cannot sell ${formatShares(shares)} shares of ${stock.symbol}: share count precision limit exceeded.`,
      );
    }
    return false;
  }

  const gains = getSellTransactionGain(stock, shares, PositionType.Long);
  if (gains == null) {
    return false;
  }
  let netProfit = gains - stock.playerAvgPx * shares;
  if (!Number.isFinite(netProfit)) {
    netProfit = 0;
  }
  Player.gainMoney(gains, "stock");
  if (ctx) {
    ctx.workerScript.scriptRef.onlineMoneyMade += netProfit;
    Player.scriptProdSinceLastAug += netProfit;
  }

  stock.playerShares = nextShares;
  if (stock.playerShares <= 0) {
    stock.playerShares = 0;
    stock.playerAvgPx = 0;
  }

  processTransactionForecastMovement(stock, shares);

  if (opts.rerenderFn != null && typeof opts.rerenderFn === "function") {
    opts.rerenderFn();
  }

  if (ctx) {
    const resultTxt =
      `Sold ${formatShares(shares)} shares of ${stock.symbol}. ` +
      `After commissions, you gained a total of ${formatMoney(gains)}.`;
    helpers.log(ctx, () => resultTxt);
  } else if (opts.suppressDialog !== true) {
    dialogBoxCreate(
      <>
        Sold {formatShares(shares)} shares of {stock.symbol}. After commissions, you gained a total of{" "}
        <Money money={gains} />.
      </>,
    );
  }

  return true;
}

/**
 * Attempt to buy a stock in the short position
 * @param {Stock} stock - Stock to sell
 * @param {number} shares - Number of shares to short
 * @param {NetscriptContext} ctx - If this is being called through Netscript
 * @param opts - Optional configuration for this function's behavior. See top of file
 * @returns {boolean} - true if successful, false otherwise
 */
export function shortStock(
  stock: Stock,
  shares: number,
  ctx: NetscriptContext | null = null,
  opts: IOptions = {},
): boolean {
  // Validate arguments
  if (!(stock instanceof Stock) || !Number.isFinite(shares)) {
    if (ctx) {
      helpers.log(ctx, () => `Invalid arguments: stock='${stock?.name}' shares='${shares}'`);
    } else if (opts.suppressDialog !== true) {
      dialogBoxCreate(
        "Failed to initiate a short position in a stock. This is probably " +
          "due to an invalid quantity. Otherwise, this may be a bug,  so contact developer",
      );
    }
    return false;
  }
  shares = Math.round(shares);
  if (shares <= 0) {
    return false;
  }

  // Would this purchase exceed the maximum number of shares?
  if (!hasValidShareCounts(stock)) {
    return false;
  }
  const newTotalShares = shares + stock.playerShares + stock.playerShortShares;
  if (!Number.isFinite(newTotalShares) || shares > stock.maxShares || newTotalShares > stock.maxShares) {
    if (ctx) {
      helpers.log(
        ctx,
        () =>
          `This '${newTotalShares}' short shares would exceed ${stock.symbol}'s maximum (${stock.maxShares}) number of shares.`,
      );
    } else if (opts.suppressDialog !== true) {
      dialogBoxCreate(
        `You cannot purchase this many shares. ${stock.symbol} has a maximum of ${stock.maxShares} shares.`,
      );
    }

    return false;
  }

  // Does the player have enough money?
  const totalPrice = getBuyTransactionCost(stock, shares, PositionType.Short);
  if (totalPrice == null) {
    return false;
  }
  if (!canAffordStockMarketCost(totalPrice)) {
    if (ctx) {
      helpers.log(
        ctx,
        () => "You do not have enough " + "money to purchase this short position. You need " + formatMoney(totalPrice),
      );
    } else if (opts.suppressDialog !== true) {
      dialogBoxCreate(
        <>
          You do not have enough money to purchase this short position. You need <Money money={totalPrice} />
        </>,
      );
    }

    return false;
  }

  const origShortShares = stock.playerShortShares;
  const nextShortShares = Number.isInteger(origShortShares)
    ? Math.round(origShortShares + shares)
    : origShortShares + shares;
  if (
    !Number.isFinite(nextShortShares) ||
    nextShortShares <= origShortShares ||
    nextShortShares > stock.maxShares ||
    stock.playerShares + nextShortShares > stock.maxShares
  ) {
    if (ctx) {
      helpers.log(
        ctx,
        () => `Cannot short ${formatShares(shares)} shares of ${stock.symbol}: share count precision limit exceeded.`,
      );
    } else if (!opts.suppressDialog) {
      dialogBoxCreate(
        `Cannot short ${formatShares(shares)} shares of ${stock.symbol}: share count precision limit exceeded.`,
      );
    }
    return false;
  }

  Player.loseMoney(totalPrice, "stock");
  stock.playerShortShares = nextShortShares;
  stock.playerAvgShortPx = computeWeightedAvgPrice(
    origShortShares,
    stock.playerAvgShortPx,
    shares,
    totalPrice,
    stock.playerShortShares,
  );
  processTransactionForecastMovement(stock, shares);

  if (opts.rerenderFn != null && typeof opts.rerenderFn === "function") {
    opts.rerenderFn();
  }

  if (ctx) {
    const resultTxt =
      `Bought a short position of ${formatShares(shares)} shares of ${stock.symbol} ` +
      `for ${formatMoney(totalPrice)}. Paid ${formatMoney(StockMarketConstants.StockMarketCommission)} ` +
      `in commission fees.`;
    helpers.log(ctx, () => resultTxt);
  } else if (!opts.suppressDialog) {
    dialogBoxCreate(
      <>
        Bought a short position of {formatShares(shares)} shares of {stock.symbol} for <Money money={totalPrice} />.
        Paid <Money money={StockMarketConstants.StockMarketCommission} /> in commission fees.
      </>,
    );
  }

  return true;
}

/**
 * Attempt to sell a stock in the short position
 * @param {Stock} stock - Stock to sell
 * @param {number} shares - Number of shares to sell
 * @param {NetscriptContext} ctx - If this is being called through Netscript
 * @param opts - Optional configuration for this function's behavior. See top of file
 * @returns {boolean} true if successfully sells given amount OR max owned, false otherwise
 */
export function sellShort(
  stock: Stock,
  shares: number,
  ctx: NetscriptContext | null = null,
  opts: IOptions = {},
): boolean {
  if (!(stock instanceof Stock) || typeof shares !== "number" || Number.isNaN(shares) || shares < 0) {
    if (ctx) {
      helpers.log(ctx, () => `Invalid arguments: stock='${stock?.name}' shares='${shares}'`);
    } else if (!opts.suppressDialog) {
      dialogBoxCreate(
        "Failed to sell a short position in a stock. This is probably " +
          "due to an invalid quantity. Otherwise, this may be a bug, so contact developer",
      );
    }

    return false;
  }
  if (shares <= 0 || !Number.isFinite(stock.playerShortShares) || stock.playerShortShares <= 0) {
    return false;
  }
  shares = shares >= stock.playerShortShares ? stock.playerShortShares : Math.round(shares);
  if (Number.isFinite(stock.maxShares) && stock.maxShares > 0 && shares > stock.maxShares) {
    shares = stock.maxShares;
  }
  if (shares <= 0) {
    return false;
  }

  const origShortShares = stock.playerShortShares;
  const nextShortShares = subtractShares(origShortShares, shares);
  if (!Number.isFinite(nextShortShares) || nextShortShares >= origShortShares) {
    if (ctx) {
      helpers.log(
        ctx,
        () =>
          `Cannot sell ${formatShares(shares)} short shares of ${stock.symbol}: share count precision limit exceeded.`,
      );
    } else if (!opts.suppressDialog) {
      dialogBoxCreate(
        `Cannot sell ${formatShares(shares)} short shares of ${stock.symbol}: share count precision limit exceeded.`,
      );
    }
    return false;
  }

  const origCost = shares * stock.playerAvgShortPx;
  const totalGain = getSellTransactionGain(stock, shares, PositionType.Short);
  if (totalGain == null || !Number.isFinite(totalGain)) {
    if (ctx) {
      helpers.log(
        ctx,
        () => `Failed to sell short position in a stock. This is probably either due to invalid arguments, or a bug`,
      );
    } else if (!opts.suppressDialog) {
      dialogBoxCreate(
        `Failed to sell short position in a stock. This is probably either due to invalid arguments, or a bug`,
      );
    }

    return false;
  }
  const rawProfit = Number.isFinite(origCost)
    ? totalGain - origCost
    : (stock.playerAvgShortPx - stock.getAskPrice()) * shares - StockMarketConstants.StockMarketCommission;
  const profit = Number.isFinite(rawProfit) ? rawProfit : 0;
  Player.gainMoney(totalGain, "stock");
  if (ctx) {
    ctx.workerScript.scriptRef.onlineMoneyMade += profit;
    Player.scriptProdSinceLastAug += profit;
  }

  stock.playerShortShares = nextShortShares;
  if (stock.playerShortShares <= 0) {
    stock.playerShortShares = 0;
    stock.playerAvgShortPx = 0;
  }
  processTransactionForecastMovement(stock, shares);

  if (opts.rerenderFn != null && typeof opts.rerenderFn === "function") {
    opts.rerenderFn();
  }

  if (ctx) {
    const resultTxt =
      `Sold your short position of ${formatShares(shares)} shares of ${stock.symbol}. ` +
      `After commissions, you gained a total of ${formatMoney(totalGain)}`;
    helpers.log(ctx, () => resultTxt);
  } else if (!opts.suppressDialog) {
    dialogBoxCreate(
      <>
        Sold your short position of {formatShares(shares)} shares of {stock.symbol}. After commissions, you gained a
        total of <Money money={totalGain} />
      </>,
    );
  }

  return true;
}
