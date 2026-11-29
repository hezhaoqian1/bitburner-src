import {
  BladeburnerBlackOpName,
  BladeburnerContractName,
  BladeburnerMultName,
  BladeburnerSkillName,
  FactionName,
  GoColor,
  GoOpponent,
  GoPlayType,
} from "@enums";
import { Player } from "@player";
import { BitNodeMultipliers, replaceCurrentNodeMults } from "../../src/BitNode/BitNodeMultipliers";
import { Bladeburner } from "../../src/Bladeburner/Bladeburner";
import { Skill } from "../../src/Bladeburner/Skill";
import { Skills as BladeburnerSkills } from "../../src/Bladeburner/data/Skills";
import { Engine } from "../../src/engine";
import * as Exploits from "../../src/Exploits/loops";
import * as FactionHelpers from "../../src/Faction/FactionHelpers";
import { Factions } from "../../src/Faction/Factions";
import { calculateAscensionMult, calculateWantedPenalty, type FormulaGang } from "../../src/Gang/formulas/formulas";
import { Go } from "../../src/Go/Go";
import { boardStateFromSimpleBoard } from "../../src/Go/boardAnalysis/boardAnalysis";
import * as goAI from "../../src/Go/boardAnalysis/goAI";
import { cheatSuccessChance, determineCheatSuccess } from "../../src/Go/effects/netscriptGoImplementation";
import { calculateExp, calculateSkill } from "../../src/PersonObjects/formulas/skill";
import * as SaveObject from "../../src/SaveObject";
import { Settings } from "../../src/Settings/Settings";
import type { PositiveInteger, PositiveNumber } from "../../src/types";
import { AlertEvents } from "../../src/ui/React/AlertManager";
import * as UncaughtPromiseHandler from "../../src/UncaughtPromiseHandler";
import { getMockedNetscriptContext, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

const f64View = new Float64Array(1);
const u64View = new BigUint64Array(f64View.buffer);

function nextFloatUp(x: number): number {
  f64View[0] = x;
  u64View[0] += 1n;
  return f64View[0];
}

function createMulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

initGameEnvironment();

describe("Wave Q2 Math & NaN Regression Suite", () => {
  beforeEach(() => {
    setupBasicTestingEnvironment();
    replaceCurrentNodeMults(new BitNodeMultipliers());
  });

  afterEach(() => {
    replaceCurrentNodeMults(new BitNodeMultipliers());
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  describe("1. PersonObjects/formulas/skill.ts (calculateSkill & calculateExp)", () => {
    test("calculateExp guards zero, negative, and non-finite multipliers without NaN, Infinity, or hanging", () => {
      expect(calculateExp(0, 0)).toBe(0);
      expect(calculateExp(1, 0)).toBe(0);
      expect(calculateExp(500, 0)).toBe(0);
      expect(calculateExp(2, -1)).toBe(0);
      expect(calculateExp(73, -1)).toBe(0);
      expect(calculateExp(2, -3)).toBe(0);
      expect(calculateExp(100, Number.NaN)).toBe(0);
      expect(calculateExp(100, Number.POSITIVE_INFINITY)).toBe(0);
      expect(calculateExp(100, Number.NEGATIVE_INFINITY)).toBe(0);
      expect(calculateExp(Number.POSITIVE_INFINITY, 1)).toBe(Number.MAX_VALUE);
      expect(calculateExp(Number.NEGATIVE_INFINITY, 1)).toBe(0);
    });

    test("calculateSkill guards exp <= -534.6, non-finite exp, and non-positive/non-finite mult", () => {
      expect(calculateSkill(-534.6, 1)).toBe(1);
      expect(calculateSkill(-600, 1)).toBe(1);
      expect(calculateSkill(-534.6, -1)).toBe(1);
      expect(calculateSkill(Number.NaN, 1)).toBe(1);
      expect(calculateSkill(Number.POSITIVE_INFINITY, 1)).toBe(1);
      expect(calculateSkill(Number.NEGATIVE_INFINITY, 1)).toBe(1);
      expect(calculateSkill(100, 0)).toBe(1);
      expect(calculateSkill(100, -1)).toBe(1);
      expect(calculateSkill(100, Number.NaN)).toBe(1);
      expect(calculateSkill(100, Number.POSITIVE_INFINITY)).toBe(1);
      expect(calculateSkill(100, Number.NEGATIVE_INFINITY)).toBe(1);
    });
  });

  describe("2. Go/effects/netscriptGoImplementation.ts (cheatSuccessChance & determineCheatSuccess)", () => {
    test("cheatSuccessChance guards fractional counts > 35, even counts >= 86, non-finite counts, and invalid crime_success", () => {
      Player.sourceFiles.delete(14);
      Player.mults.crime_success = 1;

      expect(cheatSuccessChance(35)).toBe(0);
      expect(cheatSuccessChance(35.5)).toBe(0);
      expect(cheatSuccessChance(86)).toBe(0);
      expect(cheatSuccessChance(100)).toBe(0);
      expect(cheatSuccessChance(-5)).toBeCloseTo(0.6, 12);
      expect(cheatSuccessChance(Number.NaN)).toBe(0);
      expect(cheatSuccessChance(Number.POSITIVE_INFINITY)).toBe(0);
      expect(cheatSuccessChance(Number.NEGATIVE_INFINITY)).toBe(0);

      Player.mults.crime_success = 0;
      expect(cheatSuccessChance(500)).toBe(0);

      Player.mults.crime_success = Number.NaN;
      expect(cheatSuccessChance(0)).toBe(0);

      Player.mults.crime_success = -5;
      expect(cheatSuccessChance(0)).toBe(0);

      Player.mults.crime_success = Number.POSITIVE_INFINITY;
      expect(cheatSuccessChance(0)).toBe(0);

      Player.sourceFiles.set(14, 3);
      Player.mults.crime_success = 1;
      expect(cheatSuccessChance(35.5)).toBe(0.25);
      expect(cheatSuccessChance(86)).toBe(0.25);
      expect(cheatSuccessChance(Number.NaN)).toBe(0.25);
      expect(cheatSuccessChance(Number.POSITIVE_INFINITY)).toBe(0.25);

      Player.mults.crime_success = 0;
      expect(cheatSuccessChance(500)).toBe(0.25);
    });

    test("determineCheatSuccess uses cheatCountForWhite when playAsWhite is true", async () => {
      Player.sourceFiles.delete(14);
      Player.mults.crime_success = 1;
      const mockCtx = getMockedNetscriptContext();
      jest.spyOn(goAI, "handleNextTurn").mockResolvedValue({ type: GoPlayType.pass, x: null, y: null });

      // White has 35 prior cheats (0% chance), Black has 0 prior cheats (60% chance).
      // With successRngOverride = 0.5, white's cheat must fail.
      const boardA = ["OXX..", ".....", ".....", ".....", "....."];
      Go.currentGame = boardStateFromSimpleBoard(boardA, GoOpponent.none, GoColor.black);
      goAI.resetAI();
      Go.currentGame.cheatCount = 0;
      Go.currentGame.cheatCountForWhite = 35;

      const callbackA = jest.fn();
      await determineCheatSuccess(mockCtx, callbackA, 0.5, 0.9, true);
      expect(callbackA).not.toHaveBeenCalled();

      // White has 0 prior cheats (60% chance), Black has 35 prior cheats (0% chance).
      // With successRngOverride = 0.5, white's cheat must succeed.
      const boardB = ["OXX..", ".....", ".....", ".....", "....."];
      Go.currentGame = boardStateFromSimpleBoard(boardB, GoOpponent.none, GoColor.black);
      goAI.resetAI();
      Go.currentGame.cheatCount = 35;
      Go.currentGame.cheatCountForWhite = 0;

      const callbackB = jest.fn();
      await determineCheatSuccess(mockCtx, callbackB, 0.5, 0.9, true);
      expect(callbackB).toHaveBeenCalledTimes(1);
    });
  });

  describe("3. engine.tsx (offline faction reputation NaN guard)", () => {
    test("Engine.load does not corrupt faction.playerReputation when reputationRate is Infinity and numCyclesOffline is 0", async () => {
      const now = 1_700_000_000_000;
      jest.useFakeTimers();
      jest.setSystemTime(now);

      const faction = Factions[FactionName.Sector12];
      FactionHelpers.joinFaction(faction);
      faction.playerReputation = 1234;
      faction.setFavor(1000);
      Player.currentWork = null;
      Player.bitNodeN = 1;
      Player.skills.hacking = 1e20;
      Player.mults.faction_rep = 1e308;
      Player.lastUpdate = now; // timeOffline = 0 -> numCyclesOffline = 0
      Settings.SuppressLoadPopups = false;

      jest.spyOn(SaveObject, "loadGame").mockResolvedValue(true);
      jest.spyOn(Player, "applyEntropy").mockImplementation(() => {});
      jest.spyOn(Engine, "start").mockImplementation(() => {});
      jest.spyOn(Exploits, "startExploits").mockImplementation(() => {});
      jest.spyOn(UncaughtPromiseHandler, "setupUncaughtPromiseHandler").mockImplementation(() => {});
      const alertSpy = jest.spyOn(AlertEvents, "emit").mockImplementation(() => {});

      await Engine.load("{}");
      jest.advanceTimersByTime(300);

      expect(Number.isNaN(faction.playerReputation)).toBe(false);
      expect(faction.playerReputation).toBe(1234);
      expect(alertSpy).toHaveBeenCalledTimes(1);
    });

    test("Engine.load does not corrupt faction.playerReputation when computed offline rep is NaN with positive numCyclesOffline", async () => {
      const now = 1_700_000_000_000;
      jest.useFakeTimers();
      jest.setSystemTime(now);

      const faction = Factions[FactionName.Sector12];
      FactionHelpers.joinFaction(faction);
      faction.playerReputation = 4321;
      faction.setFavor(10);
      Player.currentWork = null;
      Player.bitNodeN = 1;
      Player.mults.faction_rep = Number.NaN;
      Player.lastUpdate = now - 2000; // 10 offline cycles
      Settings.SuppressLoadPopups = true;

      jest.spyOn(SaveObject, "loadGame").mockResolvedValue(true);
      jest.spyOn(Player, "applyEntropy").mockImplementation(() => {});
      jest.spyOn(Engine, "start").mockImplementation(() => {});
      jest.spyOn(Exploits, "startExploits").mockImplementation(() => {});
      jest.spyOn(UncaughtPromiseHandler, "setupUncaughtPromiseHandler").mockImplementation(() => {});

      await Engine.load("{}");

      expect(Number.isNaN(faction.playerReputation)).toBe(false);
      expect(faction.playerReputation).toBe(4321);
    });

    test("processPassiveFactionRepGain guards non-positive/non-finite numCycles and non-finite repGain", () => {
      const faction = Factions[FactionName.Sector12];
      FactionHelpers.joinFaction(faction);
      faction.playerReputation = 2500;
      faction.setFavor(1000);
      Player.currentWork = null;
      Player.skills.hacking = 1e20;
      Player.mults.faction_rep = 1e308;

      FactionHelpers.processPassiveFactionRepGain(0);
      expect(faction.playerReputation).toBe(2500);

      FactionHelpers.processPassiveFactionRepGain(-5);
      expect(faction.playerReputation).toBe(2500);

      FactionHelpers.processPassiveFactionRepGain(Number.NaN);
      expect(faction.playerReputation).toBe(2500);

      FactionHelpers.processPassiveFactionRepGain(Number.POSITIVE_INFINITY);
      expect(faction.playerReputation).toBe(2500);

      Player.mults.faction_rep = Number.NaN;
      FactionHelpers.processPassiveFactionRepGain(10);
      expect(Number.isNaN(faction.playerReputation)).toBe(false);
      expect(faction.playerReputation).toBe(2500);
    });
  });

  describe("4. Gang/formulas/formulas.ts (calculateWantedPenalty & calculateAscensionMult)", () => {
    test("calculateWantedPenalty handles 0/0, Infinity/Infinity, finite sum overflow, and negative/NaN/non-number inputs", () => {
      expect(calculateWantedPenalty({ respect: 0, wantedLevel: 0, territory: 1 })).toBe(0);
      expect(
        calculateWantedPenalty({
          respect: Number.POSITIVE_INFINITY,
          wantedLevel: Number.POSITIVE_INFINITY,
          territory: 1,
        }),
      ).toBe(0.5);
      expect(calculateWantedPenalty({ respect: Number.POSITIVE_INFINITY, wantedLevel: 100, territory: 1 })).toBe(1);
      expect(calculateWantedPenalty({ respect: 100, wantedLevel: Number.POSITIVE_INFINITY, territory: 1 })).toBe(0);
      expect(calculateWantedPenalty({ respect: 1e308, wantedLevel: 1e308, territory: 1 })).toBe(0.5);
      expect(calculateWantedPenalty({ respect: 1.5e308, wantedLevel: 5e307, territory: 1 })).toBeCloseTo(0.75, 12);
      expect(calculateWantedPenalty({ respect: Number.NaN, wantedLevel: 10, territory: 1 })).toBe(0);
      expect(calculateWantedPenalty({ respect: 10, wantedLevel: Number.NaN, territory: 1 })).toBe(0);
      expect(calculateWantedPenalty({ respect: -10, wantedLevel: 10, territory: 1 })).toBe(0);
      expect(calculateWantedPenalty({ respect: 10, wantedLevel: -10, territory: 1 })).toBe(1);
      expect(
        calculateWantedPenalty({ respect: 100, wantedLevel: undefined, territory: 1 } as unknown as FormulaGang),
      ).toBe(0);
      expect(calculateWantedPenalty({ respect: 100, wantedLevel: null, territory: 1 } as unknown as FormulaGang)).toBe(
        0,
      );
      expect(
        calculateWantedPenalty({ respect: undefined, wantedLevel: 10, territory: 1 } as unknown as FormulaGang),
      ).toBe(0);
    });

    test("calculateAscensionMult guards negative and non-finite points", () => {
      expect(calculateAscensionMult(-100)).toBe(1);
      expect(calculateAscensionMult(0)).toBe(1);
      expect(calculateAscensionMult(Number.NaN)).toBe(1);
      expect(calculateAscensionMult(Number.NEGATIVE_INFINITY)).toBe(1);
      expect(calculateAscensionMult(Number.POSITIVE_INFINITY)).toBe(Number.POSITIVE_INFINITY);
      expect(calculateAscensionMult(8000)).toBe(2);
    });
  });

  describe("5. Bladeburner/Skill.ts & Bladeburner/Actions/Action.ts", () => {
    test("Skill.calculateMaxUpgradeCount avoids overflow, NaN, and negative counts at extreme levels and costs", () => {
      const hyperdrive = BladeburnerSkills[BladeburnerSkillName.Hyperdrive];

      expect(hyperdrive.calculateMaxUpgradeCount(1e160, 1 as PositiveNumber)).toBe(0);
      expect(hyperdrive.calculateMaxUpgradeCount(1e308, 1 as PositiveNumber)).toBe(0);
      expect(hyperdrive.calculateMaxUpgradeCount(1e50, 1 as PositiveNumber)).toBe(0);
      expect(hyperdrive.calculateMaxUpgradeCount(0, 0 as PositiveNumber)).toBe(0);
      expect(hyperdrive.calculateMaxUpgradeCount(0, -10 as PositiveNumber)).toBe(0);
      expect(hyperdrive.calculateMaxUpgradeCount(0, Number.NaN as PositiveNumber)).toBe(0);
      expect(hyperdrive.calculateMaxUpgradeCount(0, Number.POSITIVE_INFINITY as PositiveNumber)).toBe(0);

      // Normal levels remain exact
      expect(hyperdrive.calculateMaxUpgradeCount(0, 1 as PositiveNumber)).toBe(1);
      const costOfOneAt10 = hyperdrive.calculateCost(10);
      expect(hyperdrive.calculateMaxUpgradeCount(10, (costOfOneAt10 - 1) as PositiveNumber)).toBe(0);
      expect(hyperdrive.calculateMaxUpgradeCount(10, costOfOneAt10 as PositiveNumber)).toBe(1);

      // Respects skill.maxLvl (Overclock caps at 90)
      const overclock = BladeburnerSkills[BladeburnerSkillName.Overclock];
      expect(overclock.calculateMaxUpgradeCount(80, 1e9 as PositiveNumber)).toBe(10);
      expect(overclock.calculateMaxUpgradeCount(90, 1e9 as PositiveNumber)).toBe(0);
    });

    test("Skill.calculateMaxUpgradeCount never exceeds budget on Red-Team extreme float64 vectors", () => {
      const unitSkill = new Skill({
        name: BladeburnerSkillName.Hyperdrive,
        desc: "",
        baseCost: 1,
        costInc: 1,
        mults: {},
      });

      // ULP quantization around 1e16: count=4 and count=3 both map to actualCount=4 (> 3.9e16); count=2 fits.
      expect(unitSkill.calculateMaxUpgradeCount(1e16, 3.9e16 as PositiveNumber)).toBe(2);
      expect(unitSkill.calculateCost(1e16, 2 as PositiveInteger)).toBeLessThanOrEqual(3.9e16);

      // result > 2^53 where result - 1 === result in float64
      const extremePairs: readonly [number, number][] = [
        [0, 1e32],
        [0, 1e50],
        [0, 1e200],
        [0, 1e308],
        [1e50, 1e100],
        [1e160, 1e308],
      ];
      for (const [lvl, budget] of extremePairs) {
        const count = unitSkill.calculateMaxUpgradeCount(lvl, budget as PositiveNumber);
        expect(Number.isFinite(count)).toBe(true);
        expect(Number.isInteger(count)).toBe(true);
        expect(count).toBeGreaterThan(0);
        expect(lvl + count - lvl).toBeGreaterThan(0);
        const actualCost = unitSkill.calculateCost(lvl, count as PositiveInteger);
        expect(Number.isFinite(actualCost)).toBe(true);
        expect(actualCost).toBeLessThanOrEqual(budget);
      }
      expect(unitSkill.calculateMaxUpgradeCount(0, 1e32 as PositiveNumber)).toBe(14142135623730950);

      // Negative currentLevel and invalid baseCost must return 0
      expect(unitSkill.calculateMaxUpgradeCount(-1e160, 1 as PositiveNumber)).toBe(0);
      unitSkill.baseCost = Number.NaN;
      expect(unitSkill.calculateMaxUpgradeCount(0, 100 as PositiveNumber)).toBe(0);
      unitSkill.baseCost = Number.POSITIVE_INFINITY;
      expect(unitSkill.calculateMaxUpgradeCount(0, 100 as PositiveNumber)).toBe(0);
      unitSkill.baseCost = -5;
      expect(unitSkill.calculateMaxUpgradeCount(0, 100 as PositiveNumber)).toBe(0);
    });

    test("Skill.calculateMaxUpgradeCount obeys budget and maximality across 5,000 seeded extreme-scale trials", () => {
      const rng = createMulberry32(0x9e3779b9);
      const fuzzSkill = new Skill({
        name: BladeburnerSkillName.Hyperdrive,
        desc: "",
        baseCost: 1,
        costInc: 1,
        mults: {},
      });

      for (let i = 0; i < 5000; i++) {
        fuzzSkill.baseCost = 10 ** (rng() * 6);
        fuzzSkill.costInc = 10 ** (-3 + rng() * 9);
        replaceCurrentNodeMults(new BitNodeMultipliers({ BladeburnerSkillCost: 10 ** (-3 + rng() * 9) }));
        const lvl = rng() < 0.2 ? 0 : Math.floor(10 ** (rng() * 308));
        const budget = 10 ** (rng() * 308);

        const count = fuzzSkill.calculateMaxUpgradeCount(lvl, budget as PositiveNumber);
        expect(Number.isFinite(count)).toBe(true);
        expect(Number.isInteger(count)).toBe(true);
        expect(count).toBeGreaterThanOrEqual(0);

        if (count > 0) {
          const nextLevel = lvl + count;
          expect(Number.isFinite(nextLevel)).toBe(true);
          expect(nextLevel).toBeLessThanOrEqual(fuzzSkill.maxLvl);
          expect(nextLevel - lvl).toBeGreaterThan(0);
          const actualCost = fuzzSkill.calculateCost(lvl, count as PositiveInteger);
          expect(Number.isFinite(actualCost)).toBe(true);
          expect(actualCost).toBeLessThanOrEqual(budget);

          // Next distinct reachable level must exceed budget (or overflow / exceed maxLvl)
          const bumpedLevel = nextLevel < 4503599627370496 ? nextLevel + 1 : nextFloatUp(nextLevel);
          let nextCandidate = Number.isFinite(bumpedLevel) ? bumpedLevel - lvl : Number.POSITIVE_INFINITY;
          if (Number.isFinite(nextCandidate) && lvl + nextCandidate <= nextLevel) {
            nextCandidate = nextCandidate < Number.MAX_SAFE_INTEGER ? nextCandidate + 1 : nextFloatUp(nextCandidate);
          }
          if (
            Number.isFinite(nextCandidate) &&
            Number.isFinite(lvl + nextCandidate) &&
            lvl + nextCandidate <= fuzzSkill.maxLvl
          ) {
            const bumpedCost = fuzzSkill.calculateCost(lvl, nextCandidate as PositiveInteger);
            expect(!Number.isFinite(bumpedCost) || bumpedCost > budget).toBe(true);
          }
        } else {
          const minLevel = lvl < 4503599627370496 ? lvl + 1 : nextFloatUp(lvl);
          if (Number.isFinite(minLevel) && minLevel <= fuzzSkill.maxLvl) {
            const minCount = minLevel - lvl;
            const minCost = fuzzSkill.calculateCost(lvl, minCount as PositiveInteger);
            expect(!Number.isFinite(minCost) || minCost > budget).toBe(true);
          }
        }
      }
    });

    test("Action.getSuccessChance handles 0 * Infinity (pop=0 with Infinite mult, and zero-weight Infinity stat)", () => {
      const bb = new Bladeburner();
      const tracking = bb.contracts[BladeburnerContractName.Tracking];

      // city.pop = 0 -> getPopulationSuccessFactor = 0, multiplied by Infinity skill/aug mults
      bb.getCurrentCity().pop = 0;
      bb.getCurrentCity().popEst = 0;
      bb.skillMultipliers[BladeburnerMultName.SuccessChanceAll] = Number.POSITIVE_INFINITY;
      Player.mults.bladeburner_success_chance = Number.POSITIVE_INFINITY;
      expect(tracking.getSuccessChance(bb, Player)).toBe(0);
      expect(tracking.getSuccessRange(bb, Player)).toEqual([0, 0]);

      // OperationAres has weights.intelligence === 0 and decays.intelligence === 0.75
      const ares = bb.blackOperations[BladeburnerBlackOpName.OperationAres];
      bb.skillMultipliers[BladeburnerMultName.SuccessChanceAll] = 1;
      Player.mults.bladeburner_success_chance = 1;
      Player.skills.strength = 1000;
      Player.skills.defense = 1000;
      Player.skills.dexterity = 1000;
      Player.skills.agility = 1000;
      Player.skills.intelligence = Number.POSITIVE_INFINITY;
      const aresChance = ares.getSuccessChance(bb, Player);
      expect(Number.isFinite(aresChance)).toBe(true);
      expect(aresChance).toBeGreaterThanOrEqual(0);
      expect(aresChance).toBeLessThanOrEqual(1);
    });

    test("Action.getSuccessChance and getSuccessRange never return NaN on Infinity/Infinity or non-positive difficulty", () => {
      const bb = new Bladeburner();
      const tracking = bb.contracts[BladeburnerContractName.Tracking];

      // Overflow both competence and difficulty to Infinity
      tracking.level = 100_000;
      Player.skills.hacking = 1e100;
      Player.skills.strength = 1e100;
      Player.skills.defense = 1e100;
      Player.skills.dexterity = 1e100;
      Player.skills.agility = 1e100;
      Player.skills.charisma = 1e100;
      Player.skills.intelligence = 1e100;
      Player.mults.bladeburner_success_chance = 1e308;

      const chanceInf = tracking.getSuccessChance(bb, Player);
      expect(Number.isFinite(chanceInf)).toBe(true);
      expect(chanceInf).toBeGreaterThanOrEqual(0);
      expect(chanceInf).toBeLessThanOrEqual(1);

      const [minInf, maxInf] = tracking.getSuccessRange(bb, Player);
      expect(Number.isFinite(minInf)).toBe(true);
      expect(Number.isFinite(maxInf)).toBe(true);
      expect(minInf).toBeGreaterThanOrEqual(0);
      expect(maxInf).toBeLessThanOrEqual(1);

      // Zero difficulty with zero competence (0 / 0)
      tracking.level = 1;
      tracking.baseDifficulty = 0;
      Player.mults.bladeburner_success_chance = 0;
      expect(tracking.getSuccessChance(bb, Player)).toBe(0);

      // Negative difficulty with positive competence
      tracking.baseDifficulty = -10;
      Player.mults.bladeburner_success_chance = 1;
      expect(tracking.getSuccessChance(bb, Player)).toBe(1);
    });

    test("Action.getActionTime never returns NaN on Infinity/Infinity, Infinity*0, or non-positive statFac", () => {
      const bb = new Bladeburner();
      const tracking = bb.contracts[BladeburnerContractName.Tracking];

      // Infinity / Infinity (huge difficulty and huge agility/dexterity)
      tracking.level = 100_000;
      Player.skills.agility = Number.POSITIVE_INFINITY;
      Player.skills.dexterity = Number.POSITIVE_INFINITY;
      const timeInfInf = tracking.getActionTime(bb, Player);
      expect(Number.isFinite(timeInfInf)).toBe(true);
      expect(timeInfInf).toBeGreaterThanOrEqual(1);

      // Infinity * 0 (huge difficulty and ActionTime multiplier = 0)
      Player.skills.agility = 100;
      Player.skills.dexterity = 100;
      bb.skillMultipliers[BladeburnerMultName.ActionTime] = 0;
      const timeInfZero = tracking.getActionTime(bb, Player);
      expect(Number.isFinite(timeInfZero)).toBe(true);
      expect(timeInfZero).toBeGreaterThanOrEqual(1);

      // 0 / 0 (zero statFac and zero ActionTime multiplier)
      tracking.level = 1;
      Player.skills.agility = 0;
      Player.skills.dexterity = 0;
      bb.skillMultipliers[BladeburnerMultName.ActionTime] = 0;
      const timeZeroZero = tracking.getActionTime(bb, Player);
      expect(Number.isFinite(timeZeroZero)).toBe(true);
      expect(timeZeroZero).toBeGreaterThanOrEqual(1);
    });
  });
});
