/* Generic toJSON and fromJSON functions used for saving and loading objects */
import { isObject } from "./TypeAssertion";

export { isObject as isReviverObject };

export interface IReviverValue<T = unknown> {
  ctor: string;
  data: T;
}

/**
 * A generic "toJSON" function that creates the data expected by Reviver.
 *
 * @param ctorName String name of the constructor, part of the reviver JSON.
 * @param obj      The object to convert to stringified data in the reviver JSON.
 * @param keys     If provided, only these keys will be saved to the reviver JSON data. */
export function Generic_toJSON<T extends Record<string, any>>(
  ctorName: string,
  obj: T,
  keys: readonly string[] | null,
): IReviverValue {
  if (keys === null) {
    // Spread-syntax is generally the fastest way to shallow-clone an object.
    // This copies enumerable own properties, the same as the Object.entries()
    // loop that it replaced.
    return { ctor: ctorName, data: { ...obj } };
  }
  // keys provided: only save data for the provided keys
  const data = {} as Record<string, unknown>;
  for (let i = 0; i < keys.length; ++i) {
    const key = keys[i];
    data[key] = obj[key];
  }
  return { ctor: ctorName, data: data };
}

const BLOCKED_REVIVER_KEYS = new Set<string>(["__proto__", "constructor", "prototype"]);

function isProtectedTargetKey(target: object, key: string): boolean {
  if (BLOCKED_REVIVER_KEYS.has(key)) {
    return true;
  }
  let current: object | null = target;
  while (current !== null) {
    const desc = Object.getOwnPropertyDescriptor(current, key);
    if (desc !== undefined) {
      return (
        typeof desc.value === "function" ||
        desc.writable === false ||
        (desc.get !== undefined && desc.set === undefined)
      );
    }
    current = Object.getPrototypeOf(current) as object | null;
  }
  return false;
}

/**
 * A generic "fromJSON" function for use with Reviver: Just calls the
 * constructor function with no arguments, then applies all of the
 * key/value pairs from the raw data to the instance. Only useful for
 * constructors that can be reasonably called without arguments!
 *
 * @param ctor The constructor to call
 * @param data The saved data to restore to the constructed object
 * @param keys If provided, only these keys will be restored from data.
 * @returns    The object */
export function Generic_fromJSON<T extends object>(
  ctor: new () => T,
  data: unknown,
  keys: readonly string[] | null,
): T {
  if (!isObject(data)) {
    return null as unknown as T;
  }
  const obj = new ctor();
  const target = obj as Record<string, unknown>;
  if (keys === null) {
    // Copy only safe own properties; never hijack prototype or clobber constructor/methods.
    for (const key of Object.keys(data)) {
      if (isProtectedTargetKey(obj, key)) {
        continue;
      }
      target[key] = data[key];
    }
    return obj;
  }
  // If keys were provided, just load the provided own keys from data
  for (const key of keys) {
    if (isProtectedTargetKey(obj, key) || !Object.hasOwn(data, key)) {
      continue;
    }
    const val = data[key];
    if (val !== undefined) {
      target[key] = val;
    }
  }
  return obj;
}
