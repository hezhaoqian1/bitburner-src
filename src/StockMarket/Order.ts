/**
 * Represents a Limit or Buy Order on the stock market. Does not represent
 * a Market Order since those are just executed immediately
 */
import { PositionType, OrderType } from "@enums";

import { makeSerializable } from "../utils/GenericReviver";
import type { IReviverValue } from "../utils/JSONReviver";
import { assertObject } from "../utils/TypeAssertion";

const OrderSerializedKeys = ["stockSymbol", "shares", "price", "type", "pos"] as const;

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
    assertObject(value.data);
    const data = value.data;
    const order = new Order();
    const target = order as unknown as Record<string, unknown>;
    for (const key of OrderSerializedKeys) {
      if (Object.hasOwn(data, key)) {
        const val = data[key];
        if (val !== undefined) {
          target[key] = val;
        }
      }
    }
    return order;
  }

  static includedKeys = makeSerializable("Order", Order);
}
