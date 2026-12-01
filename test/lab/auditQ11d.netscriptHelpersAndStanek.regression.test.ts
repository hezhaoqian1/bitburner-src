import { AugmentationName } from "@enums";
import { Player } from "@player";
import { validateSourceFileOverrides } from "../../src/BitNode/BitNodeUtils";
import { Shapes } from "../../src/CotMG/data/Shapes";
import { FragmentById } from "../../src/CotMG/Fragment";
import { staneksGift } from "../../src/CotMG/Helper";
import type { NetscriptContext } from "../../src/Netscript/APIWrapper";
import { helpers } from "../../src/Netscript/NetscriptHelpers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import type { PositiveInteger } from "../../src/types";
import {
  fixDoImportIssue,
  getWorkerScriptAndNS,
  initGameEnvironment,
  setupBasicTestingEnvironment,
} from "../jest/Utilities";

fixDoImportIssue();

describe("Audit Wave Q11-D — NetscriptHelpers & Stanek's Gift Deep Fixes (NH-1..NH-3, SG-1..SG-2)", () => {
  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    setupBasicTestingEnvironment();
    staneksGift.fragments.length = 0;
    staneksGift.justCharged = false;
    staneksGift.isBonusCharging = false;
    staneksGift.storedCycles = 0;
  });

  afterEach(() => {
    staneksGift.fragments.length = 0;
    staneksGift.justCharged = false;
  });

  test("NH-1: validateSourceFileOverrides and validateBitNodeOptions reject negative/non-integer SF levels and normalize -0", () => {
    Player.sourceFiles.set(1, 3);
    Player.sourceFiles.set(12, 10);

    // Negative and fractional SF levels must be rejected
    for (const [bn, badLevel] of [
      [12, -999],
      [1, -1],
      [1, 0.5],
      [12, 2.7],
      [1, Number.NaN],
      [1, Number.POSITIVE_INFINITY],
      [1, Number.NEGATIVE_INFINITY],
    ] as const) {
      const res = validateSourceFileOverrides(new Map([[bn, badLevel]]), true);
      expect(res.valid).toBe(false);
      expect(res.message).toMatch(/Invalid SF level/i);
    }

    // Valid [0, maxSfLevel] integers succeed
    expect(
      validateSourceFileOverrides(
        new Map([
          [1, 0],
          [12, 5],
        ]),
        true,
      ),
    ).toEqual({ valid: true });

    const { ws } = getWorkerScriptAndNS(SpecialServers.Home);
    const ctx: NetscriptContext = { function: "b1tflum3", functionPath: "singularity.b1tflum3", workerScript: ws };

    expect(() => helpers.validateBitNodeOptions(ctx, { sourceFileOverrides: new Map([[12, -999]]) })).toThrow(
      /Invalid SF level/i,
    );
    expect(() => helpers.validateBitNodeOptions(ctx, { sourceFileOverrides: new Map([[1, 0.5]]) })).toThrow(
      /Invalid SF level/i,
    );

    // -0 must be normalized to +0 while valid integer levels remain unchanged
    const validated = helpers.validateBitNodeOptions(ctx, {
      sourceFileOverrides: new Map([
        [1, -0],
        [12, 5],
      ]),
    });
    expect(Object.is(validated.sourceFileOverrides.get(1), 0)).toBe(true);
    expect(validated.sourceFileOverrides.get(12)).toBe(5);
  });

  test("NH-2: helpers.runOptions rejects Infinity, -Infinity, and roundToTwo-overflowing ramOverride while preserving spawnDelay: Infinity", () => {
    const { ws } = getWorkerScriptAndNS(SpecialServers.Home);
    const ctx: NetscriptContext = { function: "run", functionPath: "run", workerScript: ws };

    expect(() => helpers.runOptions(ctx, { ramOverride: Number.POSITIVE_INFINITY })).toThrow();
    expect(() => helpers.runOptions(ctx, { ramOverride: Number.NEGATIVE_INFINITY })).toThrow();
    expect(() => helpers.runOptions(ctx, { ramOverride: 1e307 })).toThrow();
    expect(() => helpers.runOptions(ctx, { ramOverride: 1.5 })).toThrow();

    // Valid finite ramOverride rounds to two decimal places as before
    const valid = helpers.runOptions(ctx, { ramOverride: 2.345 });
    expect(valid.ramOverride).toBe(2.35);

    // CRITICAL COMPATIBILITY CONTRACT: spawnDelay: Infinity remains valid
    const spawnOpts = helpers.spawnOptions(ctx, { spawnDelay: Number.POSITIVE_INFINITY });
    expect(spawnOpts.spawnDelay).toBe(Number.POSITIVE_INFINITY);
  });

  test("NH-3: helpers.validateHGWOptions rejects falsy invalid opts.threads (0, NaN, empty string, false) while preserving undefined/null and positive floats", () => {
    const { ws } = getWorkerScriptAndNS(SpecialServers.Home);
    ws.scriptRef.threads = 10 as PositiveInteger;
    const ctx: NetscriptContext = { function: "hack", functionPath: "hack", workerScript: ws };

    // Falsy invalid values must throw instead of silently using all script threads
    for (const badThreads of [0, -0, Number.NaN, "", false, -2, Number.POSITIVE_INFINITY]) {
      expect(() => helpers.validateHGWOptions(ctx, { threads: badThreads })).toThrow();
    }

    // Invalid additionalMsec remains rejected
    for (const badMsec of [Number.NaN, -1, Number.POSITIVE_INFINITY]) {
      expect(() => helpers.validateHGWOptions(ctx, { additionalMsec: badMsec })).toThrow();
    }

    // undefined / null / omitted still default to scriptRef.threads
    expect(helpers.validateHGWOptions(ctx, {}).threads).toBe(10);
    expect(helpers.validateHGWOptions(ctx, { threads: undefined }).threads).toBe(10);
    expect(helpers.validateHGWOptions(ctx, { threads: null }).threads).toBe(10);

    // Positive non-integer and integer threads <= scriptRef.threads remain valid
    expect(helpers.validateHGWOptions(ctx, { threads: 0.5 }).threads).toBe(0.5);
    expect(helpers.validateHGWOptions(ctx, { threads: 4 }).threads).toBe(4);
  });

  test("SG-1: Fragment.copy() deep-copies shape so mutating ns.stanek outputs cannot corrupt global Fragments", () => {
    Player.augmentations.push({ name: AugmentationName.StaneksGift1, level: 1 });
    const frag0 = FragmentById(0);
    if (!frag0) throw new Error("Expected Fragment 0");
    const originalShape = frag0.shape.map((row) => row.slice());

    expect(staneksGift.place(0, 0, 0, frag0)).toBe(true);
    const { ns } = getWorkerScriptAndNS(SpecialServers.Home);

    try {
      // 1. Mutate fragmentDefinitions()
      const def0 = ns.stanek.fragmentDefinitions().find((f) => f.id === 0);
      if (!def0) throw new Error("Expected definition for Fragment 0");
      def0.shape[0][0] = !def0.shape[0][0];
      def0.shape[0].push(true);
      def0.shape.push([true, true, true]);
      expect(frag0.shape).toEqual(originalShape);
      expect(Shapes.S).toEqual(originalShape);

      // 2. Mutate activeFragments()
      const active0 = ns.stanek.activeFragments()[0];
      active0.shape[0][0] = !active0.shape[0][0];
      active0.shape.length = 0;
      expect(frag0.shape).toEqual(originalShape);
      expect(Shapes.S).toEqual(originalShape);

      // 3. Mutate getFragment(0, 0)
      const got0 = ns.stanek.getFragment(0, 0);
      if (!got0) throw new Error("Expected fragment at (0, 0)");
      got0.shape[1][2] = !got0.shape[1][2];
      got0.shape[1].pop();
      expect(frag0.shape).toEqual(originalShape);
      expect(Shapes.S).toEqual(originalShape);
    } finally {
      Shapes.S.splice(0, Shapes.S.length, ...originalShape.map((row) => row.slice()));
      frag0.shape = Shapes.S;
    }
  });

  test("SG-2: StaneksGift invalidates justCharged on delete(), clear(), clearCharge(), and Booster place() while keeping uncharged ops clean", () => {
    Player.augmentations.push({ name: AugmentationName.StaneksGift1, level: 1 });
    Player.sourceFiles.set(13, 3);
    Player.activeSourceFiles.set(13, 3);
    Player.applyEntropy(Player.entropy);
    const baselineHackingMult = Player.mults.hacking;

    const frag0 = FragmentById(0); // Hacking (S shape, 3x2)
    const booster101 = FragmentById(101); // Booster (4x2)
    if (!frag0 || !booster101) throw new Error("Expected Fragment 0 and Booster 101");

    // 1. Place uncharged frag0 and Booster -> neither should trigger justCharged
    staneksGift.justCharged = false;
    expect(staneksGift.place(0, 0, 0, frag0)).toBe(true);
    expect(staneksGift.justCharged).toBe(false);
    expect(staneksGift.place(3, 0, 0, booster101)).toBe(true);
    expect(staneksGift.justCharged).toBe(false);
    expect(staneksGift.delete(3, 0)).toBe(true);
    expect(staneksGift.justCharged).toBe(false);
    expect(staneksGift.delete(0, 0)).toBe(true);
    expect(staneksGift.justCharged).toBe(false);

    // 2. Place and charge frag0, process once -> Player.mults.hacking boosted, justCharged reset to false
    expect(staneksGift.place(0, 0, 0, frag0)).toBe(true);
    const activeFrag = staneksGift.findFragment(0, 0);
    if (!activeFrag) throw new Error("Expected active fragment at (0, 0)");
    staneksGift.charge(activeFrag, 500);
    expect(staneksGift.justCharged).toBe(true);
    staneksGift.process(1);
    expect(staneksGift.justCharged).toBe(false);
    const multWithFragOnly = Player.mults.hacking;
    expect(multWithFragOnly).toBeGreaterThan(baselineHackingMult);

    // 3. Place adjacent Booster next to charged frag0 -> must invalidate justCharged and apply 1.1x boost on next process(1)
    expect(staneksGift.place(3, 0, 0, booster101)).toBe(true);
    expect(staneksGift.justCharged).toBe(true);
    staneksGift.process(1);
    expect(staneksGift.justCharged).toBe(false);
    const multWithBooster = Player.mults.hacking;
    expect(multWithBooster).toBeGreaterThan(multWithFragOnly);

    // 4. Delete adjacent Booster -> must invalidate justCharged and revert mult back to multWithFragOnly on next process(1)
    expect(staneksGift.delete(3, 0)).toBe(true);
    expect(staneksGift.justCharged).toBe(true);
    staneksGift.process(1);
    expect(staneksGift.justCharged).toBe(false);
    expect(Player.mults.hacking).toBeCloseTo(multWithFragOnly, 10);

    // 5. Delete charged frag0 -> must invalidate justCharged and remove boost on next process(1)
    expect(staneksGift.delete(0, 0)).toBe(true);
    expect(staneksGift.justCharged).toBe(true);
    staneksGift.process(1);
    expect(staneksGift.justCharged).toBe(false);
    expect(Player.mults.hacking).toBeCloseTo(baselineHackingMult, 10);

    // 6. clearCharge() on charged grid -> must invalidate justCharged and remove boost on next process(1)
    expect(staneksGift.place(0, 0, 0, frag0)).toBe(true);
    const activeFrag2 = staneksGift.findFragment(0, 0);
    if (!activeFrag2) throw new Error("Expected active fragment 2 at (0, 0)");
    staneksGift.charge(activeFrag2, 500);
    staneksGift.process(1);
    expect(Player.mults.hacking).toBeGreaterThan(baselineHackingMult);
    expect(staneksGift.justCharged).toBe(false);

    staneksGift.clearCharge();
    expect(staneksGift.justCharged).toBe(true);
    staneksGift.process(1);
    expect(Player.mults.hacking).toBeCloseTo(baselineHackingMult, 10);

    // 7. clear() on charged grid -> must invalidate justCharged and remove boost on next process(1)
    staneksGift.charge(activeFrag2, 500);
    staneksGift.process(1);
    expect(Player.mults.hacking).toBeGreaterThan(baselineHackingMult);
    expect(staneksGift.justCharged).toBe(false);

    staneksGift.clear();
    expect(staneksGift.justCharged).toBe(true);
    staneksGift.process(1);
    expect(Player.mults.hacking).toBeCloseTo(baselineHackingMult, 10);
  });
});
