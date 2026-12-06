/**
 * Represents a Limit or Buy Order on the stock market. Does not represent
 * a Market Order since those are just executed immediately
 */
import { PositionType, OrderType } from "@enums";

import { makeSerializable } from "../utils/GenericReviver";
import type { IReviverValue } from "../utils/JSONReviver";
import { isObject } from "../utils/TypeAssertion";

const OrderSerializedKeys = ["stockSymbol", "shares", "price", "type", "pos"] as const;
const validOrderTypes: ReadonlySet<string> = new Set(Object.values(OrderType));
const validPositionTypes: ReadonlySet<string> = new Set(Object.values(PositionType));

export function isValidOrderType(value: unknown): value is OrderType {
  return typeof value === "string" && validOrderTypes.has(value);
}

export function isValidPositionType(value: unknown): value is PositionType {
  return typeof value === "string" && validPositionTypes.has(value);
}

export class Order {
  readonly pos: PositionType;
  readonly price: number;
  shares: number;
  readonly stockSymbol: string;
  readonly type: OrderType;

  constructor(
    stockSymbol = "",
    shares = 0,
    price = 0,
    typ: OrderType = OrderType.LimitBuy,
    pos: PositionType = PositionType.Long,
  ) {
    // Validate arguments
    let invalidArgs = false;
    if (!Number.isFinite(shares) || !Number.isFinite(price) || shares < 0 || price < 0) {
      invalidArgs = true;
    }
    if (typeof stockSymbol !== "string") {
      invalidArgs = true;
    }
    if (!isValidOrderType(typ) || !isValidPositionType(pos)) {
      invalidArgs = true;
    }
    if (invalidArgs) {
      throw new Error(`Invalid constructor parameters for Order`);
    }

    this.stockSymbol = stockSymbol;
    this.shares = shares;
    this.price = price;
    this.type = typ;
    this.pos = pos;
  }

  static jsonReviver(value: IReviverValue): Order {
    if (!isObject(value.data)) {
      return null as unknown as Order;
    }
    const data = value.data;
    const order = new Order();
    const target = order as unknown as Record<string, unknown>;
    let hasValidType = false;
    let hasValidPos = false;
    for (const key of OrderSerializedKeys) {
      if (Object.hasOwn(data, key)) {
        const val = data[key];
        if (val === undefined) {
          continue;
        }
        switch (key) {
          case "stockSymbol":
            if (typeof val === "string") {
              target[key] = val;
            }
            break;
          case "shares":
          case "price":
            if (typeof val === "number" && Number.isFinite(val) && val >= 0) {
              target[key] = val;
            }
            break;
          case "type":
            if (isValidOrderType(val)) {
              target[key] = val;
              hasValidType = true;
            }
            break;
          case "pos":
            if (isValidPositionType(val)) {
              target[key] = val;
              hasValidPos = true;
            }
            break;
        }
      }
    }
    if (!hasValidType || !hasValidPos) {
      order.shares = 0;
    }
    return order;
  }

  static includedKeys = makeSerializable("Order", Order);
}
