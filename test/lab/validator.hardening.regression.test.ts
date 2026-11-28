import { HacknetNodeConstants } from "../../src/Hacknet/data/Constants";
import { HacknetNode } from "../../src/Hacknet/HacknetNode";
import { Reviver } from "../../src/utils/GenericReviver";
import { minMax, oneOf, subsetOf, validateObject, type ObjectValidator } from "../../src/utils/Validator";

class CustomBase {
  readonly label: string;
  constructor(label: string) {
    this.label = label;
  }
}

class CustomSub extends CustomBase {
  readonly extra: number;
  constructor(label: string, extra: number) {
    super(label);
    this.extra = extra;
  }
}

class UnrelatedClass {
  readonly id = 1;
}

class CustomMap<K, V> extends Map<K, V> {
  readonly tag = "custom-map";
}

class CustomArray<T> extends Array<T> {
  readonly tag = "custom-array";
}

describe("Validator Hardening Regression Suite (src/utils/Validator.ts)", () => {
  describe("1. Runtime object/null/Array/instance type discrimination & default isolation", () => {
    test("plain-object default rejects null, Array, Date, Map, and primitives while keeping plain & null-proto objects", () => {
      interface ObjConfig extends Record<string, unknown> {
        fromNull: unknown;
        fromArray: unknown;
        fromDate: unknown;
        fromMap: unknown;
        fromNumber: unknown;
        fromValid: unknown;
        fromNullProto: unknown;
      }

      const validator: ObjectValidator<ObjConfig> = {
        fromNull: { default: { x: 1 } },
        fromArray: { default: { x: 2 } },
        fromDate: { default: { x: 3 } },
        fromMap: { default: { x: 4 } },
        fromNumber: { default: { x: 5 } },
        fromValid: { default: { x: 6 } },
        fromNullProto: { default: { x: 7 } },
      };

      const nullProtoObj = Object.create(null) as Record<string, unknown>;
      nullProtoObj.kept = true;

      const target: ObjConfig = {
        fromNull: null,
        fromArray: [1, 2, 3],
        fromDate: new Date(0),
        fromMap: new Map([["a", 1]]),
        fromNumber: 42,
        fromValid: { x: 99, extra: "ok" },
        fromNullProto: nullProtoObj,
      };

      validateObject(target, validator);

      expect(target.fromNull).toEqual({ x: 1 });
      expect(target.fromArray).toEqual({ x: 2 });
      expect(target.fromDate).toEqual({ x: 3 });
      expect(target.fromMap).toEqual({ x: 4 });
      expect(target.fromNumber).toEqual({ x: 5 });
      expect(target.fromValid).toEqual({ x: 99, extra: "ok" });
      expect(target.fromNullProto).toBe(nullProtoObj);
    });

    test("Array default rejects null, plain objects, and Set while keeping valid arrays", () => {
      interface ArrConfig extends Record<string, unknown> {
        fromNull: unknown;
        fromPlainObj: unknown;
        fromSet: unknown;
        fromValid: unknown;
      }

      const validator: ObjectValidator<ArrConfig> = {
        fromNull: { default: ["a"] },
        fromPlainObj: { default: ["b"] },
        fromSet: { default: ["c"] },
        fromValid: { default: ["d"] },
      };

      const target: ArrConfig = {
        fromNull: null,
        fromPlainObj: { 0: "b", length: 1 },
        fromSet: new Set(["c"]),
        fromValid: ["kept", "items"],
      };

      validateObject(target, validator);

      expect(target.fromNull).toEqual(["a"]);
      expect(target.fromPlainObj).toEqual(["b"]);
      expect(target.fromSet).toEqual(["c"]);
      expect(target.fromValid).toEqual(["kept", "items"]);
    });

    test("null default rejects plain objects and arrays while keeping null", () => {
      interface NullConfig extends Record<string, unknown> {
        fromObj: unknown;
        fromArr: unknown;
        fromNull: unknown;
      }

      const validator: ObjectValidator<NullConfig> = {
        fromObj: { default: null },
        fromArr: { default: null },
        fromNull: { default: null },
      };

      const target: NullConfig = {
        fromObj: { a: 1 },
        fromArr: [1, 2],
        fromNull: null,
      };

      validateObject(target, validator);

      expect(target.fromObj).toBeNull();
      expect(target.fromArr).toBeNull();
      expect(target.fromNull).toBeNull();
    });

    test("class/built-in instance defaults distinguish matching instances and subclasses from null/plain/unrelated objects", () => {
      interface InstanceConfig extends Record<string, unknown> {
        mapValid: unknown;
        mapFromObj: unknown;
        mapFromSet: unknown;
        baseFromSub: unknown;
        baseFromUnrelated: unknown;
        baseFromNull: unknown;
      }

      const defaultMap = new Map<string, number>();
      const defaultBase = new CustomBase("default");

      const validator: ObjectValidator<InstanceConfig> = {
        mapValid: { default: defaultMap },
        mapFromObj: { default: defaultMap },
        mapFromSet: { default: defaultMap },
        baseFromSub: { default: defaultBase },
        baseFromUnrelated: { default: defaultBase },
        baseFromNull: { default: defaultBase },
      };

      const existingMap = new Map<string, number>([["k", 7]]);
      const subInstance = new CustomSub("sub", 42);

      const target: InstanceConfig = {
        mapValid: existingMap,
        mapFromObj: {},
        mapFromSet: new Set<string>(),
        baseFromSub: subInstance,
        baseFromUnrelated: new UnrelatedClass(),
        baseFromNull: null,
      };

      validateObject(target, validator);

      expect(target.mapValid).toBe(existingMap);
      expect(target.mapFromObj).toBeInstanceOf(Map);
      expect(target.mapFromObj).toEqual(defaultMap);
      expect(target.mapFromObj).not.toBe(defaultMap);
      expect(target.mapFromSet).toBeInstanceOf(Map);
      expect(target.mapFromSet).toEqual(defaultMap);
      expect(target.mapFromSet).not.toBe(defaultMap);
      expect(target.mapFromObj).not.toBe(target.mapFromSet);
      expect(target.baseFromSub).toBe(subInstance);
      expect(target.baseFromUnrelated).toBe(defaultBase);
      expect(target.baseFromNull).toBe(defaultBase);
    });

    test("plain-object and array defaults are cloned per validated target so targets never alias validator defaults", () => {
      interface SharedDefaultConfig extends Record<string, unknown> {
        tags: unknown;
        nested: unknown;
      }

      const defaultTags = ["init"];
      const defaultNested = { count: 0, list: [1] };

      const validator: ObjectValidator<SharedDefaultConfig> = {
        tags: { default: defaultTags },
        nested: { default: defaultNested },
      };

      const first: SharedDefaultConfig = { tags: null, nested: null };
      const second: SharedDefaultConfig = { tags: {}, nested: [] };

      validateObject(first, validator);
      validateObject(second, validator);

      expect(first.tags).toEqual(["init"]);
      expect(second.tags).toEqual(["init"]);
      expect(first.tags).not.toBe(defaultTags);
      expect(first.tags).not.toBe(second.tags);

      expect(first.nested).toEqual({ count: 0, list: [1] });
      expect(second.nested).toEqual({ count: 0, list: [1] });
      expect(first.nested).not.toBe(defaultNested);
      expect(first.nested).not.toBe(second.nested);

      (first.tags as string[]).push("mutated");
      const firstNested = first.nested as { count: number; list: number[] };
      firstNested.count = 99;
      firstNested.list.push(2);

      expect(defaultTags).toEqual(["init"]);
      expect(second.tags).toEqual(["init"]);
      expect(defaultNested).toEqual({ count: 0, list: [1] });
      expect(second.nested).toEqual({ count: 0, list: [1] });
    });

    test("cyclic plain-object default does not stack-overflow when cloned", () => {
      interface CyclicConfig extends Record<string, unknown> {
        node: unknown;
      }

      const cyclicDefault: Record<string, unknown> = { name: "root" };
      cyclicDefault.self = cyclicDefault;

      const validator: ObjectValidator<CyclicConfig> = {
        node: { default: cyclicDefault },
      };

      const target: CyclicConfig = { node: null };
      validateObject(target, validator);

      const cloned = target.node as Record<string, unknown>;
      expect(cloned).not.toBe(cyclicDefault);
      expect(cloned.name).toBe("root");
      expect(cloned.self).toBe(cloned);
    });

    test("mutable built-in defaults (Map, Set, Date, RegExp) are isolated deep clones, cycle-safe, and preserve custom subclasses", () => {
      interface BuiltinConfig extends Record<string, unknown> {
        cache: unknown;
        tags: unknown;
        timestamp: unknown;
        pattern: unknown;
        cyclicMap: unknown;
        cyclicSet: unknown;
        subMap: unknown;
        subArr: unknown;
      }

      const defaultMap = new Map<string, { count: number }>([["a", { count: 1 }]]);
      const defaultSet = new Set<unknown>(["init", { flag: true }]);
      const defaultDate = new Date(1_700_000_000_000);
      const defaultRegex = /abc/g;
      defaultRegex.lastIndex = 2;

      const cyclicMap = new Map<string, unknown>();
      cyclicMap.set("self", cyclicMap);
      const cyclicSet = new Set<unknown>();
      cyclicSet.add(cyclicSet);

      const defaultSubMap = new CustomMap<string, number>([["x", 1]]);
      const defaultSubArr = new CustomArray<number>();
      defaultSubArr.push(1);

      const validator: ObjectValidator<BuiltinConfig> = {
        cache: { default: defaultMap },
        tags: { default: defaultSet },
        timestamp: { default: defaultDate },
        pattern: { default: defaultRegex },
        cyclicMap: { default: cyclicMap },
        cyclicSet: { default: cyclicSet },
        subMap: { default: defaultSubMap },
        subArr: { default: defaultSubArr },
      };

      const first: BuiltinConfig = {
        cache: null,
        tags: null,
        timestamp: null,
        pattern: null,
        cyclicMap: null,
        cyclicSet: null,
        subMap: new Map<string, number>(),
        subArr: [1, 2],
      };
      const second: BuiltinConfig = {
        cache: {},
        tags: [],
        timestamp: "bad",
        pattern: 123,
        cyclicMap: {},
        cyclicSet: {},
        subMap: new CustomMap<string, number>([["kept", 9]]),
        subArr: new CustomArray<number>(),
      };

      validateObject(first, validator);
      validateObject(second, validator);

      const firstMap = first.cache as Map<string, { count: number }>;
      const secondMap = second.cache as Map<string, { count: number }>;
      expect(firstMap).toBeInstanceOf(Map);
      expect(firstMap).not.toBe(defaultMap);
      expect(firstMap).not.toBe(secondMap);
      const firstEntry = firstMap.get("a");
      if (!firstEntry) throw new Error("Expected cloned Map entry");
      firstEntry.count = 999;
      firstMap.set("b", { count: 2 });
      expect(defaultMap.get("a")).toEqual({ count: 1 });
      expect(defaultMap.has("b")).toBe(false);
      expect(secondMap.get("a")).toEqual({ count: 1 });
      expect(secondMap.has("b")).toBe(false);

      const firstSet = first.tags as Set<unknown>;
      const secondSet = second.tags as Set<unknown>;
      expect(firstSet).toBeInstanceOf(Set);
      expect(firstSet).not.toBe(defaultSet);
      expect(firstSet).not.toBe(secondSet);
      firstSet.add("mutated");
      expect(defaultSet.has("mutated")).toBe(false);
      expect(secondSet.has("mutated")).toBe(false);

      const firstDate = first.timestamp as Date;
      const secondDate = second.timestamp as Date;
      expect(firstDate).toBeInstanceOf(Date);
      expect(firstDate).not.toBe(defaultDate);
      expect(firstDate).not.toBe(secondDate);
      firstDate.setTime(0);
      expect(defaultDate.getTime()).toBe(1_700_000_000_000);
      expect(secondDate.getTime()).toBe(1_700_000_000_000);

      const firstRegex = first.pattern as RegExp;
      const secondRegex = second.pattern as RegExp;
      expect(firstRegex).toBeInstanceOf(RegExp);
      expect(firstRegex).not.toBe(defaultRegex);
      expect(firstRegex).not.toBe(secondRegex);
      expect(firstRegex.source).toBe("abc");
      expect(firstRegex.flags).toBe("g");
      expect(firstRegex.lastIndex).toBe(2);
      firstRegex.lastIndex = 99;
      expect(defaultRegex.lastIndex).toBe(2);
      expect(secondRegex.lastIndex).toBe(2);

      const clonedCyclicMap = first.cyclicMap as Map<string, unknown>;
      expect(clonedCyclicMap).not.toBe(cyclicMap);
      expect(clonedCyclicMap.get("self")).toBe(clonedCyclicMap);

      const clonedCyclicSet = first.cyclicSet as Set<unknown>;
      expect(clonedCyclicSet).not.toBe(cyclicSet);
      expect(clonedCyclicSet.has(clonedCyclicSet)).toBe(true);

      // Base Map / base Array must not satisfy CustomMap / CustomArray defaults; subclasses must not be downgraded
      expect(first.subMap).toBeInstanceOf(CustomMap);
      expect(first.subMap).toBe(defaultSubMap);
      expect(first.subArr).toBeInstanceOf(CustomArray);
      expect(first.subArr).toBe(defaultSubArr);
      expect((second.subMap as CustomMap<string, number>).get("kept")).toBe(9);
      expect(second.subArr).toBeInstanceOf(CustomArray);
    });
  });

  describe("2. Omitted default (undefined) & numeric bound edge cases", () => {
    test("numeric bounds without default preserve valid numbers, clamp out-of-range values, and reject NaN/invalid types", () => {
      interface BoundsOnlyConfig extends Record<string, unknown> {
        range: unknown;
        minOnlyPos: unknown;
        maxOnlyNeg: unknown;
        maxOnlyPos: unknown;
        infMax: unknown;
        infBoth: unknown;
      }

      const validator: ObjectValidator<BoundsOnlyConfig> = {
        range: { min: 10, max: 100 },
        minOnlyPos: { min: 5 },
        maxOnlyNeg: { max: -5 },
        maxOnlyPos: { max: 50 },
        infMax: { min: 0, max: Number.POSITIVE_INFINITY },
        infBoth: { min: Number.NEGATIVE_INFINITY, max: Number.POSITIVE_INFINITY },
      };

      // Valid in-range values must NOT be wiped to undefined
      const validObj: BoundsOnlyConfig = {
        range: 42,
        minOnlyPos: 12,
        maxOnlyNeg: -20,
        maxOnlyPos: 25,
        infMax: Number.POSITIVE_INFINITY,
        infBoth: -999,
      };
      validateObject(validObj, validator);
      expect(validObj).toEqual({
        range: 42,
        minOnlyPos: 12,
        maxOnlyNeg: -20,
        maxOnlyPos: 25,
        infMax: Number.POSITIVE_INFINITY,
        infBoth: -999,
      });

      // Out-of-range finite and infinite values must clamp properly
      const clampObj: BoundsOnlyConfig = {
        range: -5,
        minOnlyPos: Number.NEGATIVE_INFINITY,
        maxOnlyNeg: Number.POSITIVE_INFINITY,
        maxOnlyPos: 500,
        infMax: -10,
        infBoth: Number.NEGATIVE_INFINITY,
      };
      validateObject(clampObj, validator);
      expect(clampObj).toEqual({
        range: 10,
        minOnlyPos: 5,
        maxOnlyNeg: -5,
        maxOnlyPos: 50,
        infMax: 0,
        infBoth: Number.NEGATIVE_INFINITY,
      });

      // NaN must NEVER leak when default is omitted
      const nanObj: BoundsOnlyConfig = {
        range: Number.NaN,
        minOnlyPos: Number.NaN,
        maxOnlyNeg: Number.NaN,
        maxOnlyPos: Number.NaN,
        infMax: Number.NaN,
        infBoth: Number.NaN,
      };
      validateObject(nanObj, validator);
      expect(nanObj).toEqual({
        range: 10,
        minOnlyPos: 5,
        maxOnlyNeg: -5,
        maxOnlyPos: 0,
        infMax: 0,
        infBoth: 0,
      });

      // Invalid types & missing keys must NOT leak when numeric bounds are declared
      const badTypeObj: BoundsOnlyConfig = {
        range: "corrupted",
        minOnlyPos: null,
        maxOnlyNeg: {},
        maxOnlyPos: [],
        infMax: undefined,
        infBoth: true,
      };
      validateObject(badTypeObj, validator);
      expect(badTypeObj).toEqual({
        range: 10,
        minOnlyPos: 5,
        maxOnlyNeg: -5,
        maxOnlyPos: 0,
        infMax: 0,
        infBoth: 0,
      });
    });

    test("empty validator descriptor or explicit undefined default preserves valid values while scrubbing NaN", () => {
      interface OpenConfig extends Record<string, unknown> {
        num: unknown;
        str: unknown;
        obj: unknown;
        nanVal: unknown;
        explicitUndef: unknown;
      }

      const validator: ObjectValidator<OpenConfig> = {
        num: {},
        str: {},
        obj: {},
        nanVal: {},
        explicitUndef: { default: undefined },
      };

      const target: OpenConfig = {
        num: 42,
        str: "kept",
        obj: { ok: true },
        nanVal: Number.NaN,
        explicitUndef: "also-kept",
      };

      validateObject(target, validator);

      expect(target.num).toBe(42);
      expect(target.str).toBe("kept");
      expect(target.obj).toEqual({ ok: true });
      expect(target.nanVal).toBeUndefined();
      expect(target.explicitUndef).toBe("also-kept");
    });

    test("inverted bounds (min > max), NaN bounds, and NaN defaults are handled safely in validateObject and minMax", () => {
      interface EdgeNumConfig extends Record<string, unknown> {
        invertedObj: unknown;
        nanBoundObj: unknown;
        nanDefaultObj: unknown;
        invertedFn: unknown;
        nanBoundFn: unknown;
        nanDefaultFn: unknown;
      }

      const validator: ObjectValidator<EdgeNumConfig> = {
        invertedObj: { default: 25, min: 100, max: 10 },
        nanBoundObj: { default: 5, min: Number.NaN, max: 10 },
        nanDefaultObj: { default: Number.NaN, min: 10, max: 50 },
        invertedFn: minMax(25, 100, 10),
        nanBoundFn: minMax(5, Number.NaN, 10),
        nanDefaultFn: minMax(Number.NaN, 10, 50),
      };

      const lowObj: EdgeNumConfig = {
        invertedObj: 5,
        nanBoundObj: 99,
        nanDefaultObj: Number.NaN,
        invertedFn: 5,
        nanBoundFn: 99,
        nanDefaultFn: Number.NaN,
      };
      validateObject(lowObj, validator);
      expect(lowObj).toEqual({
        invertedObj: 10,
        nanBoundObj: 10,
        nanDefaultObj: 10,
        invertedFn: 10,
        nanBoundFn: 10,
        nanDefaultFn: 10,
      });

      const midObj: EdgeNumConfig = {
        invertedObj: 50,
        nanBoundObj: -100,
        nanDefaultObj: "bad",
        invertedFn: 50,
        nanBoundFn: -100,
        nanDefaultFn: "bad",
      };
      validateObject(midObj, validator);
      expect(midObj).toEqual({
        invertedObj: 50,
        nanBoundObj: -100,
        nanDefaultObj: 10,
        invertedFn: 50,
        nanBoundFn: -100,
        nanDefaultFn: 10,
      });

      const highObj: EdgeNumConfig = {
        invertedObj: 150,
        nanBoundObj: Number.NaN,
        nanDefaultObj: 30,
        invertedFn: 150,
        nanBoundFn: Number.NaN,
        nanDefaultFn: 30,
      };
      validateObject(highObj, validator);
      expect(highObj).toEqual({
        invertedObj: 100,
        nanBoundObj: 5,
        nanDefaultObj: 30,
        invertedFn: 100,
        nanBoundFn: 5,
        nanDefaultFn: 30,
      });
    });

    test("out-of-bounds numeric defaults (including Infinity/-Infinity) clamp on pass 1 and remain idempotent", () => {
      interface OutOfBoundsDefaultConfig extends Record<string, unknown> {
        objLow: unknown;
        objHigh: unknown;
        objInf: unknown;
        objNegInf: unknown;
        fnLow: unknown;
        fnHigh: unknown;
        fnInf: unknown;
        fnNegInf: unknown;
      }

      const validator: ObjectValidator<OutOfBoundsDefaultConfig> = {
        objLow: { default: -5, min: 0, max: 100 },
        objHigh: { default: 999, min: 0, max: 100 },
        objInf: { default: Number.POSITIVE_INFINITY, min: 0, max: 100 },
        objNegInf: { default: Number.NEGATIVE_INFINITY, min: 0, max: 100 },
        fnLow: minMax(-5, 0, 100),
        fnHigh: minMax(999, 0, 100),
        fnInf: minMax(Number.POSITIVE_INFINITY, 0, 100),
        fnNegInf: minMax(Number.NEGATIVE_INFINITY, 0, 100),
      };

      const target: OutOfBoundsDefaultConfig = {
        objLow: Number.NaN,
        objHigh: "bad",
        objInf: null,
        objNegInf: undefined,
        fnLow: Number.NaN,
        fnHigh: "bad",
        fnInf: null,
        fnNegInf: undefined,
      };

      validateObject(target, validator);
      const afterPass1 = { ...target };
      expect(afterPass1).toEqual({
        objLow: 0,
        objHigh: 100,
        objInf: 100,
        objNegInf: 0,
        fnLow: 0,
        fnHigh: 100,
        fnInf: 100,
        fnNegInf: 0,
      });

      // Second validation pass must be completely idempotent
      validateObject(target, validator);
      expect(target).toEqual(afterPass1);
    });
  });

  describe("3. Prototype-chain key lookup & prototype pollution hardening", () => {
    test("inherited prototype properties on obj are ignored via Object.hasOwn across validateObject, minMax, oneOf, subsetOf", () => {
      interface ProtoConfig extends Record<string, unknown> {
        level: unknown;
        name: unknown;
        config: unknown;
        boundedOnly: unknown;
        minMaxVal: unknown;
        role: unknown;
        tags: unknown;
      }

      const inheritedProto: ProtoConfig = {
        level: 99,
        name: "inherited",
        config: { x: 99 },
        boundedOnly: 42,
        minMaxVal: 88,
        role: "admin",
        tags: ["secret"],
      };

      const obj = Object.create(inheritedProto) as ProtoConfig;

      const validator: ObjectValidator<ProtoConfig> = {
        level: { default: 1, min: 1, max: 100 },
        name: { default: "anon" },
        config: { default: { x: 0 } },
        boundedOnly: { min: 10, max: 50 },
        minMaxVal: minMax(1, 1, 100),
        role: oneOf("user", ["user", "admin"]),
        tags: subsetOf(["secret", "public"]),
      };

      validateObject(obj, validator);

      expect(Object.hasOwn(obj, "level")).toBe(true);
      expect(obj.level).toBe(1);
      expect(Object.hasOwn(obj, "name")).toBe(true);
      expect(obj.name).toBe("anon");
      expect(Object.hasOwn(obj, "config")).toBe(true);
      expect(obj.config).toEqual({ x: 0 });
      expect(Object.hasOwn(obj, "boundedOnly")).toBe(true);
      expect(obj.boundedOnly).toBe(10);
      expect(Object.hasOwn(obj, "minMaxVal")).toBe(true);
      expect(obj.minMaxVal).toBe(1);
      expect(Object.hasOwn(obj, "role")).toBe(true);
      expect(obj.role).toBe("user");
      expect(Object.hasOwn(obj, "tags")).toBe(true);
      expect(obj.tags).toEqual([]);
    });

    test("Object.prototype properties like toString are not mistaken for own fields on plain objects", () => {
      interface FnFieldConfig extends Record<string, unknown> {
        toString: unknown;
      }

      const customToString = (): string => "custom";
      const target = {} as FnFieldConfig;
      validateObject(target, { toString: { default: customToString } });

      expect(Object.hasOwn(target, "toString")).toBe(true);
      expect(target.toString).toBe(customToString);
    });

    test("dangerous prototype-pollution keys (__proto__, constructor, prototype) are blocked across all validators", () => {
      const target: Record<string, unknown> = { safe: "wrong" };
      const maliciousValidator = JSON.parse(
        '{"__proto__":{"default":[1,2]},"constructor":{"default":"evil"},"prototype":{"default":"evil"},"safe":{"default":7}}',
      ) as ObjectValidator<Record<string, unknown>>;

      validateObject(target, maliciousValidator);

      expect(Object.getPrototypeOf(target)).toBe(Object.prototype);
      expect(Array.isArray(Object.getPrototypeOf(target))).toBe(false);
      expect(target.constructor).toBe(Object);
      expect(Object.hasOwn(target, "constructor")).toBe(false);
      expect(Object.hasOwn(target, "prototype")).toBe(false);
      expect(target.safe).toBe(7);

      // Even a function validator under own key "__proto__" must be blocked
      const fnProtoValidator: ObjectValidator<Record<string, unknown>> = {};
      Object.defineProperty(fnProtoValidator, "__proto__", {
        enumerable: true,
        value: (obj: Record<string, unknown>, key: string) => {
          obj[key] = { polluted: true };
        },
      });
      const fnTarget: Record<string, unknown> = {};
      validateObject(fnTarget, fnProtoValidator);
      expect(Object.getPrototypeOf(fnTarget)).toBe(Object.prototype);
      expect("polluted" in fnTarget).toBe(false);

      // Direct helper invocations with dangerous keys must also never mutate prototype or constructor
      const directTarget: Record<string, unknown> = {};
      subsetOf<Record<string, unknown>, string, string>(["a"])(directTarget, "__proto__");
      expect(Object.getPrototypeOf(directTarget)).toBe(Object.prototype);

      oneOf<Record<string, unknown>, string, null>(null, [null])(directTarget, "__proto__");
      expect(Object.getPrototypeOf(directTarget)).toBe(Object.prototype);

      minMax<Record<string, unknown>, string>(1, 0, 10)(directTarget, "constructor");
      expect(directTarget.constructor).toBe(Object);
      expect(Object.hasOwn(directTarget, "constructor")).toBe(false);

      minMax<Record<string, unknown>, string>(1, 0, 10)(directTarget, "prototype");
      expect(Object.hasOwn(directTarget, "prototype")).toBe(false);
    });

    test("null-prototype objects work safely as both target and validator", () => {
      const target = Object.create(null) as Record<string, unknown>;
      target.score = 150;
      const validator = Object.create(null) as ObjectValidator<Record<string, unknown>>;
      validator.score = { default: 10, min: 0, max: 100 };
      validator.label = { default: "ok" };

      expect(() => validateObject(target, validator)).not.toThrow();
      expect(target.score).toBe(100);
      expect(target.label).toBe("ok");
    });

    test("polluted Object.prototype descriptors (default/min/max/func) do not affect paramValidator objects", () => {
      const proto = Object.prototype as Record<string, unknown>;
      let pollutedFuncCalled = false;
      Object.defineProperty(proto, "default", {
        value: "POLLUTED_DEFAULT",
        configurable: true,
        writable: true,
      });
      Object.defineProperty(proto, "min", {
        value: 999,
        configurable: true,
        writable: true,
      });
      Object.defineProperty(proto, "max", {
        value: 1,
        configurable: true,
        writable: true,
      });
      Object.defineProperty(proto, "func", {
        value: () => {
          pollutedFuncCalled = true;
        },
        configurable: true,
        writable: true,
      });
      try {
        const target: Record<string, unknown> = { count: 50, open: 25 };
        validateObject(target, { count: { min: 0 }, open: {} });
        expect(target.count).toBe(50);
        expect(target.open).toBe(25);
        expect(pollutedFuncCalled).toBe(false);
      } finally {
        delete proto.default;
        delete proto.min;
        delete proto.max;
        delete proto.func;
      }
    });

    test("polluted Object.prototype setters and non-writable properties cannot hijack or crash own-property writes or default cloning", () => {
      const proto = Object.prototype as Record<string, unknown>;
      let roleSetterCalled = false;
      Object.defineProperty(proto, "pollutedRole", {
        get: () => "admin",
        set: () => {
          roleSetterCalled = true;
        },
        configurable: true,
      });
      Object.defineProperty(proto, "lockedNum", {
        value: 999,
        writable: false,
        configurable: true,
      });
      Object.defineProperty(proto, "lockedTags", {
        value: ["evil"],
        writable: false,
        configurable: true,
      });
      Object.defineProperty(proto, "lockedNestedKey", {
        value: "FROZEN_PROTO",
        writable: false,
        configurable: true,
      });

      const nestedDefault: Record<string, unknown> = {};
      Object.defineProperty(nestedDefault, "lockedNestedKey", {
        value: "own-default",
        enumerable: true,
        writable: true,
        configurable: true,
      });

      let threw: unknown = null;
      const target: Record<string, unknown> = { nested: null };
      let hasOwnRole = false;
      let roleVal: unknown;
      let hasOwnLockedNum = false;
      let lockedNumVal: unknown;
      let hasOwnLockedTags = false;
      let lockedTagsVal: unknown;
      let nestedVal: unknown;
      let hasOwnNestedKey = false;
      let nestedKeyVal: unknown;

      try {
        validateObject(target, {
          pollutedRole: oneOf("user", ["user", "admin"]),
          lockedNum: minMax(5, 0, 10),
          lockedTags: subsetOf(["a", "b"]),
          nested: { default: nestedDefault },
        });
        hasOwnRole = Object.hasOwn(target, "pollutedRole");
        roleVal = target.pollutedRole;
        hasOwnLockedNum = Object.hasOwn(target, "lockedNum");
        lockedNumVal = target.lockedNum;
        hasOwnLockedTags = Object.hasOwn(target, "lockedTags");
        lockedTagsVal = target.lockedTags;
        nestedVal = target.nested;
        if (typeof nestedVal === "object" && nestedVal !== null) {
          hasOwnNestedKey = Object.hasOwn(nestedVal, "lockedNestedKey");
          nestedKeyVal = (nestedVal as Record<string, unknown>).lockedNestedKey;
        }
      } catch (err: unknown) {
        threw = err;
      } finally {
        delete proto.pollutedRole;
        delete proto.lockedNum;
        delete proto.lockedTags;
        delete proto.lockedNestedKey;
      }

      expect(threw).toBeNull();
      expect(roleSetterCalled).toBe(false);
      expect(hasOwnRole).toBe(true);
      expect(roleVal).toBe("user");
      expect(hasOwnLockedNum).toBe(true);
      expect(lockedNumVal).toBe(5);
      expect(hasOwnLockedTags).toBe(true);
      expect(lockedTagsVal).toEqual([]);
      expect(nestedVal).not.toBe(nestedDefault);
      expect(hasOwnNestedKey).toBe(true);
      expect(nestedKeyVal).toBe("own-default");
    });
  });

  describe("4. oneOf & subsetOf hardening", () => {
    test("oneOf supports mixed-type union options (e.g., string | null and number | string) and rejects NaN", () => {
      interface UnionConfig extends Record<string, unknown> {
        target: unknown;
        limit: unknown;
        nanVal: unknown;
      }

      const validator: ObjectValidator<UnionConfig> = {
        target: oneOf<UnionConfig, keyof UnionConfig, string | null>(null, [null, "home", "n00dles"]),
        limit: oneOf<UnionConfig, keyof UnionConfig, number | "auto">("auto", ["auto", 10, 50]),
        nanVal: oneOf<UnionConfig, keyof UnionConfig, number>(1, [1, 2, Number.NaN]),
      };

      const validObj: UnionConfig = {
        target: "home",
        limit: 50,
        nanVal: Number.NaN,
      };
      validateObject(validObj, validator);
      expect(validObj).toEqual({
        target: "home",
        limit: 50,
        nanVal: 1,
      });

      const invalidObj: UnionConfig = {
        target: {},
        limit: 999,
        nanVal: 2,
      };
      validateObject(invalidObj, validator);
      expect(invalidObj).toEqual({
        target: null,
        limit: "auto",
        nanVal: 2,
      });
    });

    test("subsetOf filters invalid items, rejects NaN, handles non-arrays, and skips sparse array holes", () => {
      interface SubsetConfig extends Record<string, unknown> {
        fromNull: unknown;
        fromObj: unknown;
        withNan: unknown;
        sparse: unknown;
      }

      const sparseArr: unknown[] = new Array<unknown>(3);
      sparseArr[0] = "a";
      sparseArr[2] = "b";

      const validator: ObjectValidator<SubsetConfig> = {
        fromNull: subsetOf(["a", "b"]),
        fromObj: subsetOf(["a", "b"]),
        withNan: subsetOf<SubsetConfig, keyof SubsetConfig, number>([1, 2, Number.NaN]),
        sparse: subsetOf<SubsetConfig, keyof SubsetConfig, string | undefined>(["a", "b", undefined]),
      };

      const target: SubsetConfig = {
        fromNull: null,
        fromObj: { 0: "a", length: 1 },
        withNan: [1, Number.NaN, 2, 99],
        sparse: sparseArr,
      };

      validateObject(target, validator);

      expect(target.fromNull).toEqual([]);
      expect(target.fromObj).toEqual([]);
      expect(target.withNan).toEqual([1, 2]);
      expect(target.sparse).toEqual(["a", "b"]);
    });

    test("oneOf and subsetOf guard against non-array options, string substring false positives, and sparse option holes", () => {
      const asOpts = (v: unknown): readonly (string | undefined)[] => v as readonly (string | undefined)[];
      const sparseOpts: (string | undefined)[] = new Array<string | undefined>(3);
      sparseOpts[0] = "a";
      sparseOpts[2] = "b";

      const target: Record<string, unknown> = {
        nullOneOf: "x",
        undefOneOf: "x",
        objOneOf: "x",
        strOneOf: "ad",
        sparseOneOf: undefined,
        explicitUndefOneOf: undefined,
        nullSubset: ["a"],
        strSubset: ["a", "d"],
        sparseSubset: [undefined, "a"],
        explicitUndefSubset: [undefined, "a"],
      };

      const validator: ObjectValidator<Record<string, unknown>> = {
        nullOneOf: oneOf("fallback", asOpts(null)),
        undefOneOf: oneOf("fallback", asOpts(undefined)),
        objOneOf: oneOf("fallback", asOpts({ 0: "x" })),
        strOneOf: oneOf("fallback", asOpts("admin")),
        sparseOneOf: oneOf("a", sparseOpts),
        explicitUndefOneOf: oneOf<Record<string, unknown>, string, string | undefined>("a", ["a", undefined, "b"]),
        nullSubset: subsetOf(asOpts(null)),
        strSubset: subsetOf(asOpts("admin")),
        sparseSubset: subsetOf(sparseOpts),
        explicitUndefSubset: subsetOf<Record<string, unknown>, string, string | undefined>(["a", undefined, "b"]),
      };

      expect(() => validateObject(target, validator)).not.toThrow();
      expect(target.nullOneOf).toBe("fallback");
      expect(target.undefOneOf).toBe("fallback");
      expect(target.objOneOf).toBe("fallback");
      expect(target.strOneOf).toBe("fallback");
      expect(target.sparseOneOf).toBe("a");
      expect(target.explicitUndefOneOf).toBeUndefined();
      expect(target.nullSubset).toEqual([]);
      expect(target.strSubset).toEqual([]);
      expect(target.sparseSubset).toEqual(["a"]);
      expect(target.explicitUndefSubset).toEqual([undefined, "a"]);
    });
  });

  describe("5. Malformed runtime inputs, nested composition, and HacknetNode/GenericReviver parity", () => {
    test("validateObject and helpers safely no-op on malformed runtime inputs without throwing TypeError", () => {
      const asObj = (v: unknown): Record<string, unknown> => v as Record<string, unknown>;
      const asValidator = (v: unknown): ObjectValidator<Record<string, unknown>> =>
        v as ObjectValidator<Record<string, unknown>>;

      expect(() => validateObject(asObj(null), { a: { default: 1 } })).not.toThrow();
      expect(() => validateObject(asObj(undefined), { a: { default: 1 } })).not.toThrow();
      expect(() => validateObject(asObj("primitive"), { a: { default: 1 } })).not.toThrow();
      expect(() => validateObject(asObj([1, 2]), { a: { default: 1 } })).not.toThrow();
      expect(() => validateObject({ a: 1 }, asValidator(null))).not.toThrow();
      expect(() => validateObject({ a: 1 }, asValidator([1, 2]))).not.toThrow();

      const target: Record<string, unknown> = { a: 1, b: "kept", c: "bad" };
      const brokenValidator = {
        a: null,
        b: { func: 123, default: "fallback" },
        c: { default: 10 },
      } as unknown as ObjectValidator<Record<string, unknown>>;
      expect(() => validateObject(target, brokenValidator)).not.toThrow();
      expect(target.a).toBe(1);
      expect(target.b).toBe("kept");
      expect(target.c).toBe(10);

      expect(() => minMax<Record<string, unknown>, string>(1, 0, 10)(asObj(null), "a")).not.toThrow();
      expect(() => oneOf<Record<string, unknown>, string, string>("a", ["a"])(asObj(null), "a")).not.toThrow();
      expect(() => subsetOf<Record<string, unknown>, string, string>(["a"])(asObj(null), "a")).not.toThrow();
    });

    test("frozen valid objects incur zero writes across validateObject, minMax, oneOf, and subsetOf (invalid frozen objects still throw)", () => {
      interface FrozenConfig extends Record<string, unknown> {
        num: unknown;
        mm: unknown;
        choice: unknown;
        tags: unknown;
        label: unknown;
      }

      const validator: ObjectValidator<FrozenConfig> = {
        num: { default: 10, min: 0, max: 100 },
        mm: minMax(5, 0, 100),
        choice: oneOf("a", ["a", "b"]),
        tags: subsetOf(["a", "b", "c"]),
        label: { default: "ok" },
      };

      const validTags = Object.freeze(["a", "b"]);
      const frozenValid: FrozenConfig = Object.freeze({
        num: 50,
        mm: 25,
        choice: "b",
        tags: validTags,
        label: "kept",
      });

      expect(() => validateObject(frozenValid, validator)).not.toThrow();
      expect(frozenValid.tags).toBe(validTags);

      const frozenInvalid: FrozenConfig = Object.freeze({
        num: "bad",
        mm: 25,
        choice: "b",
        tags: validTags,
        label: "kept",
      });
      expect(() => validateObject(frozenInvalid, validator)).toThrow(TypeError);
    });

    test("nested object validation via func preserves (obj, validator, key) contract and sanitizes nested fields", () => {
      interface ChildConfig extends Record<string, unknown> {
        x: unknown;
        y: unknown;
      }
      interface ParentConfig extends Record<string, unknown> {
        overview: unknown;
      }

      const childValidator: ObjectValidator<ChildConfig> = {
        x: { default: 0, min: 0, max: 1000 },
        y: { default: 0, min: 0, max: 1000 },
      };

      let receivedValidatorRef: ObjectValidator<ParentConfig> | undefined;
      const parentValidator: ObjectValidator<ParentConfig> = {
        overview: {
          default: { x: 0, y: 0 },
          func: (obj, validator, key) => {
            receivedValidatorRef = validator;
            const current = obj[key];
            if (typeof current !== "object" || current === null || Array.isArray(current)) {
              obj[key] = { x: 0, y: 0 };
              return;
            }
            validateObject(current as ChildConfig, childValidator);
          },
        },
      };

      const nestedCorrupt: ParentConfig = { overview: { x: Number.NaN, y: -50 } };
      validateObject(nestedCorrupt, parentValidator);
      expect(receivedValidatorRef).toBe(parentValidator);
      expect(nestedCorrupt.overview).toEqual({ x: 0, y: 0 });

      const nullNested: ParentConfig = { overview: null };
      validateObject(nullNested, parentValidator);
      expect(nullNested.overview).toEqual({ x: 0, y: 0 });
    });

    test("HacknetNode deserialization via GenericReviver preserves valid saves and clamps/recovers corrupted fields", () => {
      const validJson = JSON.stringify({
        ctor: "HacknetNode",
        data: {
          name: "hacknet-node-0",
          level: 50,
          ram: 16,
          cores: 4,
          onlineTimeSeconds: 1234.5,
          totalMoneyGenerated: 987654.25,
          moneyGainRatePerSecond: 12.5,
        },
      });
      const validNode = JSON.parse(validJson, Reviver) as HacknetNode;
      expect(validNode).toBeInstanceOf(HacknetNode);
      expect(validNode.level).toBe(50);
      expect(validNode.ram).toBe(16);
      expect(validNode.cores).toBe(4);
      expect(validNode.onlineTimeSeconds).toBe(1234.5);
      expect(validNode.totalMoneyGenerated).toBe(987654.25);

      const corruptJson = JSON.stringify({
        ctor: "HacknetNode",
        data: {
          name: "hacknet-node-1",
          level: "not-a-number",
          ram: -10,
          cores: 999999,
          onlineTimeSeconds: null,
          totalMoneyGenerated: -500,
        },
      });
      const recoveredNode = JSON.parse(corruptJson, Reviver) as HacknetNode;
      expect(recoveredNode).toBeInstanceOf(HacknetNode);
      expect(recoveredNode.level).toBe(1);
      expect(recoveredNode.ram).toBe(1);
      expect(recoveredNode.cores).toBe(HacknetNodeConstants.MaxCores);
      expect(recoveredNode.onlineTimeSeconds).toBe(0);
      expect(recoveredNode.totalMoneyGenerated).toBe(0);

      // Reviver validation with NaN and Infinity bounds (exercises real GenericReviver -> validateObject path)
      const edgeNode = Reviver("", {
        ctor: "HacknetNode",
        data: {
          name: "hacknet-node-2",
          level: Number.NaN,
          ram: Number.POSITIVE_INFINITY,
          cores: Number.NEGATIVE_INFINITY,
          onlineTimeSeconds: Number.POSITIVE_INFINITY,
          totalMoneyGenerated: Number.NaN,
        },
      }) as HacknetNode;

      expect(edgeNode).toBeInstanceOf(HacknetNode);
      expect(edgeNode.level).toBe(1);
      expect(edgeNode.ram).toBe(HacknetNodeConstants.MaxRam);
      expect(edgeNode.cores).toBe(1);
      expect(edgeNode.onlineTimeSeconds).toBe(Number.POSITIVE_INFINITY);
      expect(edgeNode.totalMoneyGenerated).toBe(0);
    });
  });
});
