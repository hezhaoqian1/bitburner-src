import { Player } from "@player";
import { CONSTANTS } from "../../src/Constants";
import {
  calculateCurrentShareBonus,
  calculateEffectiveSharedThreads,
  calculateShareBonus,
  startSharing,
} from "../../src/NetworkShare/Share";
import { calculateExp, calculateSkill, calculateSkillProgress } from "../../src/PersonObjects/formulas/skill";
import { Sleeve } from "../../src/PersonObjects/Sleeve/Sleeve";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

describe("Wave Q18-C: Skill Progress NaN Crash, Share.ts Poisoning/Double-Stop & Player/Sleeve Money/Damage NaN Guards (Q18-8..10)", () => {
  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    setupBasicTestingEnvironment();
    jest.spyOn(SnackbarEvents, "emit").mockImplementation(() => {});
    jest.spyOn(console, "error").mockImplementation(() => {});
    jest.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test("Q18-8: calculateSkillProgress handles NaN and non-finite exp/mult without throwing clampNumber errors while preserving Skill.test.ts contracts", () => {
    const invalidInputs: Array<[number, number]> = [
      [Number.NaN, 1],
      [Number.POSITIVE_INFINITY, 1],
      [Number.NEGATIVE_INFINITY, 1],
      [100, Number.NaN],
      [100, 0],
      [100, -1],
      [100, Number.POSITIVE_INFINITY],
      [Number.NaN, Number.NaN],
    ];

    for (const [exp, mult] of invalidInputs) {
      const result = calculateSkillProgress(exp, mult);
      expect(Number.isFinite(result.currentSkill)).toBe(true);
      expect(Number.isFinite(result.nextSkill)).toBe(true);
      expect(Number.isFinite(result.baseExperience)).toBe(true);
      expect(Number.isFinite(result.experience)).toBe(true);
      expect(Number.isFinite(result.nextExperience)).toBe(true);
      expect(Number.isFinite(result.currentExperience)).toBe(true);
      expect(Number.isFinite(result.remainingExperience)).toBe(true);
      expect(Number.isFinite(result.progress)).toBe(true);
      expect(result.progress).toBeGreaterThanOrEqual(0);
      expect(result.progress).toBeLessThanOrEqual(100);
      expect(result.currentExperience).toBeGreaterThanOrEqual(0);
      expect(result.remainingExperience).toBeGreaterThanOrEqual(0);
    }

    // Normal finite inputs produce exact expected values
    const normal = calculateSkillProgress(1000, 1.5);
    const expectedSkill = calculateSkill(1000, 1.5);
    const expectedBase = calculateExp(expectedSkill, 1.5);
    const expectedNext = calculateExp(expectedSkill + 1, 1.5);
    expect(normal.currentSkill).toBe(expectedSkill);
    expect(normal.nextSkill).toBe(expectedSkill + 1);
    expect(normal.baseExperience).toBe(expectedBase);
    expect(normal.nextExperience).toBe(expectedNext);
    expect(normal.experience).toBe(1000);
    expect(normal.currentExperience).toBeCloseTo(1000 - expectedBase, 10);
    expect(normal.remainingExperience).toBeCloseTo(expectedNext - 1000, 10);
    expect(normal.progress).toBeCloseTo(((1000 - expectedBase) * 100) / (expectedNext - expectedBase), 10);

    // Preserve upstream Skill.test.ts dev-branch contract for calculateExp(NaN)
    if (CONSTANTS.isDevBranch) {
      expect(() => calculateExp(Number.NaN)).toThrow();
    } else {
      expect(calculateExp(Number.NaN)).toBe(0);
    }
    expect(calculateExp(Number.POSITIVE_INFINITY, 1)).toBe(Number.MAX_VALUE);
    expect(calculateExp(Number.NEGATIVE_INFINITY, 1)).toBe(0);
  });

  test("Q18-9: startSharing guards non-finite/non-positive threads, never poisons shareThreads, and makes cleanup idempotent", () => {
    expect(calculateCurrentShareBonus()).toBe(1);

    // 1. Infinity threads must NOT set shareThreads = Infinity or throw NaN passed into clampNumber() on cleanup
    const stopInf = startSharing(Number.POSITIVE_INFINITY, 1);
    expect(calculateCurrentShareBonus()).toBe(1);
    expect(() => stopInf()).not.toThrow();
    expect(calculateCurrentShareBonus()).toBe(1);

    // 2. NaN, negative, zero, and overflowing threads must NOT poison module-level shareThreads
    for (const [badThreads, badCores] of [
      [Number.NaN, 1],
      [-50, 1],
      [0, 1],
      [Number.NEGATIVE_INFINITY, 1],
      [10, Number.NaN],
      [10, 0],
      [10, Number.POSITIVE_INFINITY],
      [1e308, 16],
    ] as const) {
      expect(calculateEffectiveSharedThreads(badThreads, badCores)).toBe(0);
      const stopBad = startSharing(badThreads, badCores);
      expect(calculateCurrentShareBonus()).toBe(1);
      expect(() => stopBad()).not.toThrow();
      expect(calculateCurrentShareBonus()).toBe(1);
    }

    // 3. Idempotent cleanup: calling cleanup twice on script A must NOT double-decrement script B's share bonus
    const stopA = startSharing(100, 1);
    const bonusWithOne = calculateCurrentShareBonus();
    expect(bonusWithOne).toBeGreaterThan(1);

    const stopB = startSharing(100, 1);
    const bonusWithTwo = calculateCurrentShareBonus();
    expect(bonusWithTwo).toBeGreaterThan(bonusWithOne);

    stopA();
    const bonusAfterFirstStopA = calculateCurrentShareBonus();
    expect(bonusAfterFirstStopA).toBeCloseTo(bonusWithOne, 10);

    // Second call to stopA() must be a no-op (previously stole B's threads and dropped bonus back to 1)
    stopA();
    expect(calculateCurrentShareBonus()).toBeCloseTo(bonusWithOne, 10);

    stopB();
    expect(calculateCurrentShareBonus()).toBe(1);

    // Defensive calculateShareBonus checks
    expect(calculateShareBonus(Number.NaN)).toBe(1);
    expect(calculateShareBonus(0)).toBe(1);
    expect(calculateShareBonus(0.5)).toBe(1);
  });

  test("Q18-10: Player gainMoney/loseMoney guard ±Infinity cancellation NaN, and Player/Sleeve takeDamage reject NaN & negative amounts while preserving Infinity instant-kill", () => {
    // 1. Player.gainMoney: Infinity + (-Infinity) and -Infinity + Infinity must NOT poison Player.money to NaN
    Player.money = Number.POSITIVE_INFINITY;
    Player.gainMoney(Number.NEGATIVE_INFINITY, "other");
    expect(Number.isNaN(Player.money)).toBe(false);
    expect(Player.money).toBe(Number.POSITIVE_INFINITY);

    Player.money = Number.NEGATIVE_INFINITY;
    Player.gainMoney(Number.POSITIVE_INFINITY, "other");
    expect(Number.isNaN(Player.money)).toBe(false);
    expect(Player.money).toBe(Number.NEGATIVE_INFINITY);

    // 2. Player.loseMoney: -Infinity - (-Infinity) and Infinity - Infinity must NOT poison Player.money to NaN
    Player.money = Number.NEGATIVE_INFINITY;
    Player.loseMoney(Number.NEGATIVE_INFINITY, "other");
    expect(Number.isNaN(Player.money)).toBe(false);
    expect(Player.money).toBe(Number.NEGATIVE_INFINITY);

    Player.money = Number.POSITIVE_INFINITY;
    Player.loseMoney(Number.POSITIVE_INFINITY, "other");
    expect(Number.isNaN(Player.money)).toBe(false);
    expect(Player.money).toBe(Number.POSITIVE_INFINITY);

    // Normal finite money operations remain unchanged
    Player.money = 1000;
    Player.gainMoney(500, "other");
    expect(Player.money).toBe(1500);
    Player.loseMoney(200, "other");
    expect(Player.money).toBe(1300);

    // 3. Player.takeDamage: NaN and negative amounts must be rejected (no NaN immortality, no overheal)
    Player.hp = { current: 10, max: 10 };
    expect(Player.takeDamage(Number.NaN)).toBe(false);
    expect(Player.hp.current).toBe(10);

    expect(Player.takeDamage(-100)).toBe(false);
    expect(Player.hp.current).toBe(10);

    expect(Player.takeDamage(Number.NEGATIVE_INFINITY)).toBe(false);
    expect(Player.hp.current).toBe(10);

    // Positive finite damage & Infinity instant-kill still work cleanly
    expect(Player.takeDamage(4)).toBe(false);
    expect(Player.hp.current).toBe(6);

    expect(Player.takeDamage(Number.POSITIVE_INFINITY)).toBe(true);
    expect(Player.hp.current).toBe(Player.hp.max);

    // 4. Sleeve.takeDamage: NaN and negative amounts must be rejected; Infinity still shocks & resets HP
    const sleeve = new Sleeve();
    sleeve.hp = { current: 10, max: 10 };
    sleeve.shock = 0;

    expect(sleeve.takeDamage(Number.NaN)).toBe(false);
    expect(sleeve.hp.current).toBe(10);
    expect(sleeve.shock).toBe(0);

    expect(sleeve.takeDamage(-100)).toBe(false);
    expect(sleeve.hp.current).toBe(10);
    expect(sleeve.shock).toBe(0);

    expect(sleeve.takeDamage(Number.NEGATIVE_INFINITY)).toBe(false);
    expect(sleeve.hp.current).toBe(10);
    expect(sleeve.shock).toBe(0);

    expect(sleeve.takeDamage(3)).toBe(false);
    expect(sleeve.hp.current).toBe(7);

    expect(sleeve.takeDamage(Number.POSITIVE_INFINITY)).toBe(true);
    expect(sleeve.hp.current).toBe(sleeve.hp.max);
    expect(sleeve.shock).toBe(0.5);
  });
});
