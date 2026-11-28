export type ObjectValidator<T> = {
  [key in keyof T]?: ParameterValidator<T, keyof T>;
};

interface ParameterValidatorObject<Type, Key extends keyof Type> {
  default?: unknown;
  min?: number;
  max?: number;
  func?: (obj: Type, validator: ObjectValidator<Type>, key: Key) => void;
}
type ParameterValidatorFunction<Type, Key extends keyof Type> = (obj: Type, key: Key) => void;
type ParameterValidator<Type, Key extends keyof Type> =
  | ParameterValidatorObject<Type, Key>
  | ParameterValidatorFunction<Type, Key>;

function isBlockedKey(key: PropertyKey): boolean {
  return key === "__proto__" || key === "constructor" || key === "prototype";
}

function isNonNullObject(value: unknown): value is object {
  return typeof value === "object" && value !== null;
}

function isRecordObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!isRecordObject(value)) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isPlainArray(value: unknown): value is unknown[] {
  if (!Array.isArray(value)) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  if (proto === Array.prototype) {
    return true;
  }
  if (typeof proto !== "object" || proto === null) {
    return false;
  }
  const parentProto: unknown = Object.getPrototypeOf(proto);
  return typeof parentProto === "object" && parentProto !== null && Object.getPrototypeOf(parentProto) === null;
}

function setOwnProperty(target: object, key: PropertyKey, value: unknown): void {
  if (Object.hasOwn(target, key)) {
    (target as Record<PropertyKey, unknown>)[key] = value;
  } else {
    Object.defineProperty(target, key, {
      value,
      writable: true,
      enumerable: true,
      configurable: true,
    });
  }
}

function matchesDefaultType(objVal: unknown, defaultVal: unknown): boolean {
  if (defaultVal === null) {
    return objVal === null;
  }
  if (Array.isArray(defaultVal)) {
    if (!Array.isArray(objVal)) {
      return false;
    }
    if (isPlainArray(defaultVal)) {
      return true;
    }
    const defaultProto: unknown = Object.getPrototypeOf(defaultVal);
    return defaultProto !== null && Object.prototype.isPrototypeOf.call(defaultProto, objVal);
  }
  if (typeof defaultVal === "object") {
    if (!isRecordObject(objVal)) {
      return false;
    }
    if (isPlainObject(defaultVal)) {
      return isPlainObject(objVal);
    }
    const defaultProto: unknown = Object.getPrototypeOf(defaultVal);
    return defaultProto !== null && Object.prototype.isPrototypeOf.call(defaultProto, objVal);
  }
  return typeof objVal === typeof defaultVal;
}

function cloneDefaultValue(value: unknown, seen = new WeakMap<object, unknown>()): unknown {
  if (isPlainArray(value)) {
    const existing = seen.get(value);
    if (existing !== undefined) {
      return existing;
    }
    const copy: unknown[] = new Array<unknown>(value.length);
    seen.set(value, copy);
    for (let i = 0; i < value.length; i++) {
      if (Object.hasOwn(value, i)) {
        Object.defineProperty(copy, i, {
          value: cloneDefaultValue(value[i], seen),
          writable: true,
          enumerable: true,
          configurable: true,
        });
      }
    }
    return copy;
  }
  if (isPlainObject(value)) {
    const existing = seen.get(value);
    if (existing !== undefined) {
      return existing;
    }
    const copy: Record<string, unknown> =
      Object.getPrototypeOf(value) === null ? (Object.create(null) as Record<string, unknown>) : {};
    seen.set(value, copy);
    for (const k of Object.keys(value)) {
      if (isBlockedKey(k)) {
        continue;
      }
      Object.defineProperty(copy, k, {
        value: cloneDefaultValue(value[k], seen),
        writable: true,
        enumerable: true,
        configurable: true,
      });
    }
    return copy;
  }
  if (isNonNullObject(value)) {
    const proto: unknown = Object.getPrototypeOf(value);
    if (proto === Date.prototype && value instanceof Date) {
      try {
        return new Date(value.getTime());
      } catch {
        return value;
      }
    }
    if (proto === RegExp.prototype && value instanceof RegExp) {
      try {
        const copy = new RegExp(value.source, value.flags);
        copy.lastIndex = value.lastIndex;
        return copy;
      } catch {
        return value;
      }
    }
    if (proto === Map.prototype && value instanceof Map) {
      const existing = seen.get(value);
      if (existing !== undefined) {
        return existing;
      }
      try {
        const iter = Map.prototype.entries.call(value);
        const copy = new Map<unknown, unknown>();
        seen.set(value, copy);
        for (const [k, v] of iter) {
          copy.set(cloneDefaultValue(k, seen), cloneDefaultValue(v, seen));
        }
        return copy;
      } catch {
        return value;
      }
    }
    if (proto === Set.prototype && value instanceof Set) {
      const existing = seen.get(value);
      if (existing !== undefined) {
        return existing;
      }
      try {
        const iter = Set.prototype.values.call(value);
        const copy = new Set<unknown>();
        seen.set(value, copy);
        for (const v of iter) {
          copy.add(cloneDefaultValue(v, seen));
        }
        return copy;
      } catch {
        return value;
      }
    }
  }
  return value;
}

function normalizeBounds(rawMin: unknown, rawMax: unknown): { low: number | undefined; high: number | undefined } {
  const validMin = typeof rawMin === "number" && !Number.isNaN(rawMin) ? rawMin : undefined;
  const validMax = typeof rawMax === "number" && !Number.isNaN(rawMax) ? rawMax : undefined;
  if (validMin !== undefined && validMax !== undefined && validMin > validMax) {
    return { low: validMax, high: validMin };
  }
  return { low: validMin, high: validMax };
}

function clampNumber(value: number, low: number | undefined, high: number | undefined): number {
  if (low !== undefined && value < low) {
    return low;
  }
  if (high !== undefined && value > high) {
    return high;
  }
  return value;
}

function resolveNumericFallback(def: unknown, low: number | undefined, high: number | undefined): number {
  const base = typeof def === "number" && !Number.isNaN(def) ? def : 0;
  return clampNumber(base, low, high);
}

function includesOption(options: unknown, value: unknown): boolean {
  if (!Array.isArray(options) || (typeof value === "number" && Number.isNaN(value))) {
    return false;
  }
  for (let i = 0; i < options.length; i++) {
    if (Object.hasOwn(options, i) && options[i] === value) {
      return true;
    }
  }
  return false;
}

export function validateObject<Type extends Record<string, unknown>, Key extends keyof Type>(
  obj: Type,
  validator: ObjectValidator<Type>,
): void {
  if (!isRecordObject(obj) || !isRecordObject(validator)) {
    return;
  }
  for (const key of Object.keys(validator) as Key[]) {
    if (isBlockedKey(key)) {
      continue;
    }
    const paramValidator = validator[key];
    if (typeof paramValidator === "function") {
      paramValidator(obj, key);
      continue;
    }
    if (!isRecordObject(paramValidator)) {
      continue;
    }
    const ownFunc: unknown = Object.hasOwn(paramValidator, "func") ? paramValidator.func : undefined;
    if (typeof ownFunc === "function") {
      (ownFunc as (obj: Type, validator: ObjectValidator<Type>, key: Key) => void)(obj, validator, key);
      continue;
    }

    const hasOwnValue = Object.hasOwn(obj, key);
    const objVal: unknown = hasOwnValue ? obj[key] : undefined;
    const rawMin: unknown = Object.hasOwn(paramValidator, "min") ? paramValidator.min : undefined;
    const rawMax: unknown = Object.hasOwn(paramValidator, "max") ? paramValidator.max : undefined;
    const { low, high } = normalizeBounds(rawMin, rawMax);
    const hasDefault = Object.hasOwn(paramValidator, "default") && paramValidator.default !== undefined;

    if (hasDefault) {
      const defaultVal = paramValidator.default;
      if (
        !hasOwnValue ||
        !matchesDefaultType(objVal, defaultVal) ||
        (typeof objVal === "number" && Number.isNaN(objVal))
      ) {
        const replacement =
          typeof defaultVal === "number"
            ? resolveNumericFallback(defaultVal, low, high)
            : cloneDefaultValue(defaultVal);
        setOwnProperty(obj, key, replacement);
      } else if (typeof objVal === "number") {
        const clamped = clampNumber(objVal, low, high);
        if (clamped !== objVal) {
          setOwnProperty(obj, key, clamped);
        }
      }
    } else if (low !== undefined || high !== undefined) {
      if (!hasOwnValue || typeof objVal !== "number" || Number.isNaN(objVal)) {
        setOwnProperty(obj, key, clampNumber(0, low, high));
      } else {
        const clamped = clampNumber(objVal, low, high);
        if (clamped !== objVal) {
          setOwnProperty(obj, key, clamped);
        }
      }
    } else if (hasOwnValue && typeof objVal === "number" && Number.isNaN(objVal)) {
      setOwnProperty(obj, key, undefined);
    }
  }
}

export function minMax<Type, Key extends keyof Type>(
  def: number,
  min: number,
  max: number,
): (obj: Type, key: Key & keyof Type) => void {
  const { low, high } = normalizeBounds(min, max);
  const fallback = resolveNumericFallback(def, low, high);
  return (obj, key) => {
    if (!isNonNullObject(obj) || isBlockedKey(key)) {
      return;
    }
    if (!Object.hasOwn(obj, key)) {
      setOwnProperty(obj, key, fallback);
      return;
    }
    const val: unknown = obj[key];
    if (typeof val !== "number" || Number.isNaN(val)) {
      setOwnProperty(obj, key, fallback);
      return;
    }
    const clamped = clampNumber(val, low, high);
    if (clamped !== val) {
      setOwnProperty(obj, key, clamped);
    }
  };
}

export function oneOf<Type, Key extends keyof Type, Value>(
  def: Value,
  options: readonly Value[],
): (obj: Type, key: Key & keyof Type) => void {
  return (obj, key) => {
    if (!isNonNullObject(obj) || isBlockedKey(key)) {
      return;
    }
    if (!Object.hasOwn(obj, key)) {
      setOwnProperty(obj, key, def);
      return;
    }
    const val: unknown = obj[key];
    if (!includesOption(options, val)) {
      setOwnProperty(obj, key, def);
    }
  };
}

export function subsetOf<Type, Key extends keyof Type, Value>(
  options: readonly Value[],
): (obj: Type, key: Key & keyof Type) => void {
  return (obj, key) => {
    if (!isNonNullObject(obj) || isBlockedKey(key)) {
      return;
    }
    if (!Object.hasOwn(obj, key)) {
      setOwnProperty(obj, key, []);
      return;
    }
    const rawVal: unknown = obj[key];
    if (!Array.isArray(rawVal)) {
      setOwnProperty(obj, key, []);
      return;
    }
    const validValues: Value[] = [];
    let allValidDense = true;
    for (let i = 0; i < rawVal.length; i++) {
      if (!Object.hasOwn(rawVal, i)) {
        allValidDense = false;
        continue;
      }
      const value: unknown = rawVal[i];
      if (includesOption(options, value)) {
        validValues.push(value as Value);
      } else {
        allValidDense = false;
      }
    }
    if (!allValidDense) {
      setOwnProperty(obj, key, validValues);
    }
  };
}
