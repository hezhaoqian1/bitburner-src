/**
 * Helper functions for determine whether Limit and Stop orders should
 * be executed (and executing them)
 */
import { buyStock, sellStock, shortStock, sellShort } from "./BuyingAndSelling";
import { IOrderBook } from "./IOrderBook";
import { IStockMarket } from "./IStockMarket";
import { Order } from "./Order";
import { Stock } from "./Stock";

import { PositionType, OrderType } from "@enums";

import { formatShares } from "../ui/formatNumber";
import { Money } from "../ui/React/Money";

import { dialogBoxCreate } from "../ui/React/DialogBox";
import { Settings } from "../Settings/Settings";

import * as React from "react";

export interface IProcessOrderRefs {
  stockMarket: IStockMarket;
  symbolToStockMap: Record<string, Stock>;
}

/**
 * Create an empty order book with an empty array for each Stock in the given StockMarket.
 */
export function createEmptyOrderBook(stockMarket: IStockMarket): IOrderBook {
  const orders: IOrderBook = {};
  for (const name of Object.keys(stockMarket)) {
    const stock = stockMarket[name];
    if (!(stock instanceof Stock)) {
      continue;
    }
    Object.defineProperty(orders, stock.symbol, {
      value: [],
      writable: true,
      enumerable: true,
      configurable: true,
    });
  }
  return orders;
}

function shouldExecuteOrder(order: Order, stockPrice: number): boolean {
  if (
    !Number.isFinite(stockPrice) ||
    stockPrice <= 0 ||
    !Number.isFinite(order.price) ||
    order.price <= 0 ||
    !Number.isFinite(order.shares) ||
    Math.round(order.shares) <= 0
  ) {
    return false;
  }
  switch (order.type) {
    case OrderType.LimitBuy:
      if (order.pos === PositionType.Long) {
        return stockPrice <= order.price;
      }
      if (order.pos === PositionType.Short) {
        return stockPrice >= order.price;
      }
      return false;
    case OrderType.LimitSell:
      if (order.pos === PositionType.Long) {
        return stockPrice >= order.price;
      }
      if (order.pos === PositionType.Short) {
        return stockPrice <= order.price;
      }
      return false;
    case OrderType.StopBuy:
      if (order.pos === PositionType.Long) {
        return stockPrice >= order.price;
      }
      if (order.pos === PositionType.Short) {
        return stockPrice <= order.price;
      }
      return false;
    case OrderType.StopSell:
      if (order.pos === PositionType.Long) {
        return stockPrice <= order.price;
      }
      if (order.pos === PositionType.Short) {
        return stockPrice >= order.price;
      }
      return false;
    default:
      return false;
  }
}

/**
 * Search for all orders of a specific type and execute them if appropriate
 * @param {Stock} stock - Stock for which orders should be processed
 * @param {OrderType} orderType - Type of order to check (Limit/Stop buy/sell)
 * @param {PositionType} posType - Long or short
 * @param {IProcessOrderRefs} refs - References to objects/functions that are required for this function
 */
export function processOrders(
  stock: Stock,
  orderType: OrderType,
  posType: PositionType,
  refs: IProcessOrderRefs,
): void {
  const orderBook = refs.stockMarket.Orders;
  if (orderBook == null || typeof orderBook !== "object" || Array.isArray(orderBook)) {
    refs.stockMarket.Orders = createEmptyOrderBook(refs.stockMarket);
    return; // Newly created, so no orders to process
  }
  const stockOrders = Object.hasOwn(orderBook, stock.symbol) ? orderBook[stock.symbol] : undefined;
  if (!Array.isArray(stockOrders)) {
    console.error(`Invalid Order book for ${stock.symbol} in processOrders(). stockOrders: ${stockOrders}`);
    Object.defineProperty(orderBook, stock.symbol, {
      value: [],
      writable: true,
      enumerable: true,
      configurable: true,
    });
    return;
  }

  // Iterate over a snapshot so splicing filled orders from stockOrders
  // preserves exact FIFO order without skipping subsequent orders.
  const processedOrders = new Set<Order>();
  for (const order of [...stockOrders]) {
    if (!(order instanceof Order) || processedOrders.has(order) || order.stockSymbol !== stock.symbol) {
      continue;
    }
    if (order.type === orderType && order.pos === posType && shouldExecuteOrder(order, stock.price)) {
      processedOrders.add(order);
      executeOrder(/*66*/ order, refs);
    }
  }
}

/**
 * Execute a Stop or Limit Order.
 * @param {Order} order - Order being executed
 * @param {IProcessOrderRefs} refs - References to objects/functions that are required for this function
 */
function executeOrder(order: Order, refs: IProcessOrderRefs): void {
  const stock = Object.hasOwn(refs.symbolToStockMap, order.stockSymbol)
    ? refs.symbolToStockMap[order.stockSymbol]
    : undefined;
  if (!(stock instanceof Stock)) {
    console.error(`Could not find stock for this order: ${order.stockSymbol}`);
    return;
  }
  const stockMarket = refs.stockMarket;
  const orderBook = stockMarket.Orders;
  const stockOrders =
    orderBook != null &&
    typeof orderBook === "object" &&
    !Array.isArray(orderBook) &&
    Object.hasOwn(orderBook, stock.symbol)
      ? orderBook[stock.symbol]
      : undefined;
  if (!Array.isArray(stockOrders) || !stockOrders.includes(order)) {
    console.error("Could not find the following Order in Order Book: ");
    console.error(order);
    return;
  }

  // When orders are executed, the buying and selling functions shouldn't
  // emit popup dialog boxes. This options object configures the functions for that
  const opts = {
    suppressDialog: true,
  };

  const sharesBefore = order.pos === PositionType.Long ? stock.playerShares : stock.playerShortShares;

  let res = false;
  let isBuy = false;
  switch (order.type) {
    case OrderType.LimitBuy:
    case OrderType.StopBuy:
      isBuy = true;
      if (order.pos === PositionType.Long) {
        res = buyStock(stock, order.shares, null, opts);
      } else if (order.pos === PositionType.Short) {
        res = shortStock(stock, order.shares, null, opts);
      }
      break;
    case OrderType.LimitSell:
    case OrderType.StopSell:
      if (order.pos === PositionType.Long) {
        res = sellStock(stock, order.shares, null, opts);
      } else if (order.pos === PositionType.Short) {
        res = sellShort(stock, order.shares, null, opts);
      }
      break;
    default:
      return;
  }

  // Position type, for logging/message purposes
  const pos = order.pos === PositionType.Long ? "Long" : "Short";

  if (res) {
    const orderIdx = stockOrders.indexOf(order);
    if (orderIdx !== -1) {
      stockOrders.splice(orderIdx, 1);
      if (!Settings.SuppressTIXPopup) {
        const sharesAfter = order.pos === PositionType.Long ? stock.playerShares : stock.playerShortShares;
        const deltaShares = Math.abs(sharesAfter - sharesBefore);
        const filledShares = Number.isFinite(deltaShares) && deltaShares > 0 ? deltaShares : Math.round(order.shares);
        dialogBoxCreate(
          <>
            {order.type} for {stock.symbol} @ <Money money={order.price} /> ({pos}) was filled (
            {formatShares(filledShares)} shares)
          </>,
        );
      }
      return;
    }

    console.error("Could not find the following Order in Order Book: ");
    console.error(order);
  } else if (isBuy && !Settings.SuppressTIXPopup) {
    dialogBoxCreate(
      <>
        Failed to execute {order.type} for {stock.symbol} @ <Money money={order.price} /> ({pos}). This is most likely
        because you do not have enough money or the order would exceed the stock's maximum number of shares
      </>,
    );
  }
}
