import type { MoneySource as NSMoneySource } from "@nsdefs";
import type { AssertDataShape, TypedKeys } from "../types";

import { makeSerializable } from "./GenericReviver";
import type { IReviverValue } from "./JSONReviver";
import { isObject } from "./TypeAssertion";

export type MoneySource = TypedKeys<MoneySourceTracker, number>;

const MoneySourceTrackerKeys: readonly MoneySource[] = [
  "bladeburner",
  "casino",
  "class",
  "codingcontract",
  "corporation",
  "crime",
  "darknet",
  "gang",
  "gang_expenses",
  "hacking",
  "hacknet",
  "hacknet_expenses",
  "hospitalization",
  "infiltration",
  "sleeves",
  "stock",
  "total",
  "work",
  "servers",
  "other",
  "augmentations",
] as const;

const MoneySourceKeySet: ReadonlySet<string> = new Set(MoneySourceTrackerKeys);

export class MoneySourceTracker {
  bladeburner = 0;
  casino = 0;
  class = 0;
  codingcontract = 0;
  corporation = 0;
  crime = 0;
  darknet = 0;
  gang = 0;
  gang_expenses = 0;
  hacking = 0;
  hacknet = 0;
  hacknet_expenses = 0;
  hospitalization = 0;
  infiltration = 0;
  sleeves = 0;
  stock = 0;
  total = 0;
  work = 0;
  servers = 0;
  other = 0;
  augmentations = 0;

  // Record money earned
  record(amt: number, source: MoneySource): void {
    if (typeof amt !== "number" || !Number.isFinite(amt) || !MoneySourceKeySet.has(source)) {
      return;
    }
    const normalizedAmt = amt === 0 ? 0 : amt;
    if (typeof this[source] !== "number" || !Number.isFinite(this[source])) {
      this[source] = 0;
    }
    if (typeof this.total !== "number" || !Number.isFinite(this.total)) {
      this.total = 0;
    }
    const nextSource = this[source] + normalizedAmt;
    if (Number.isFinite(nextSource)) {
      this[source] = nextSource === 0 ? 0 : nextSource;
    }
    const nextTotal = this.total + normalizedAmt;
    if (Number.isFinite(nextTotal)) {
      this.total = nextTotal === 0 ? 0 : nextTotal;
    }
  }

  // Reset the money tracker by setting all stats to 0
  reset(): void {
    for (const prop in this) {
      if (typeof this[prop] === "number") {
        (this[prop] as number) = 0;
      }
    }
  }

  static jsonReviver(value: IReviverValue): MoneySourceTracker {
    if (!isObject(value.data)) {
      return null as unknown as MoneySourceTracker;
    }
    const data = value.data;
    const tracker = new MoneySourceTracker();
    for (const key of MoneySourceTrackerKeys) {
      if (!Object.hasOwn(data, key)) {
        continue;
      }
      const val: unknown = data[key];
      if (typeof val === "number" && Number.isFinite(val)) {
        tracker[key] = val === 0 ? 0 : val;
      } else {
        tracker[key] = 0;
      }
    }
    return tracker;
  }

  static includedKeys = makeSerializable("MoneySourceTracker", MoneySourceTracker);
}

type __CheckNSMoneySource = AssertDataShape<MoneySourceTracker, NSMoneySource>;
