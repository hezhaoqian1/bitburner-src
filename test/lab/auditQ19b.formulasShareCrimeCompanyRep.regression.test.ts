import { fixDoImportIssue, getNS, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";
import { CompanyName, CompletedProgramName, CrimeType, FactionWorkType, JobField, JobName } from "@enums";
import type { Person as IPerson } from "@nsdefs";
import { Player } from "@player";
import { BitNodeMultipliers, replaceCurrentNodeMults } from "../../src/BitNode/BitNodeMultipliers";
import { CompanyPosition } from "../../src/Company/CompanyPosition";
import { CompanyPositions } from "../../src/Company/CompanyPositions";
import { CONSTANTS } from "../../src/Constants";
import { Crimes } from "../../src/Crime/Crimes";
import { Crime } from "../../src/Crime/Crime";
import { calculateCurrentShareBonus, startSharing } from "../../src/NetworkShare/Share";
import { calculateIntelligenceBonus } from "../../src/PersonObjects/formulas/intelligence";
import {
  getFactionFieldWorkRepGain,
  getFactionSecurityWorkRepGain,
  getHackingWorkRepGain,
} from "../../src/PersonObjects/formulas/reputation";
import { PlayerObject } from "../../src/PersonObjects/Player/PlayerObject";

fixDoImportIssue();

function makePerson(skills: Partial<PlayerObject["skills"]> = {}, mults: Partial<PlayerObject["mults"]> = {}): IPerson {
  const player = new PlayerObject();
  player.skills = {
    hacking: 0,
    strength: 0,
    defense: 0,
    dexterity: 0,
    agility: 0,
    charisma: 0,
    intelligence: 0,
    ...skills,
  };
  Object.assign(player.mults, mults);
  return player;
}

describe("Wave Q19-B: sharePower Off-by-1 & Crime/Company/Faction Formula NaN/Negative Guards (Q19-B1..B4)", () => {
  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    setupBasicTestingEnvironment();
    replaceCurrentNodeMults(new BitNodeMultipliers());
    Player.getHomeComputer().programs.push(CompletedProgramName.formulas);
    Player.skills.intelligence = 0;
    Player.sourceFiles.delete(15);
    Player.bitNodeOptions.sourceFileOverrides.delete(15);
  });

  afterEach(() => {
    replaceCurrentNodeMults(new BitNodeMultipliers());
    jest.restoreAllMocks();
  });

  test("Q19-B1: ns.formulas.reputation.sharePower includes base 1+ shareThreads to match ns.getSharePower()", () => {
    const ns = getNS();
    expect(ns.getSharePower()).toBe(1);

    const cases: ReadonlyArray<readonly [number, number]> = [
      [1, 1],
      [10, 1],
      [10, 4],
      [256, 8],
    ];

    // Intelligence = 0 parity with live startSharing -> ns.getSharePower()
    for (const [threads, cpuCores] of cases) {
      const predicted = ns.formulas.reputation.sharePower(threads, cpuCores);
      const stop = startSharing(threads, cpuCores);
      try {
        const actual = ns.getSharePower();
        expect(actual).toBe(calculateCurrentShareBonus());
        expect(predicted).toBeGreaterThan(1);
        expect(predicted).toBeCloseTo(actual, 12);
      } finally {
        stop();
      }
      expect(ns.getSharePower()).toBe(1);
    }

    // Default cpuCores = 1 argument matches explicit (1, 1) and 1 + ln(2) / 25
    const expectedSingleThread = 1 + Math.log(2) / 25;
    expect(ns.formulas.reputation.sharePower(1)).toBeCloseTo(expectedSingleThread, 12);
    expect(ns.formulas.reputation.sharePower(1, 1)).toBeCloseTo(expectedSingleThread, 12);

    // Positive intelligence parity with live startSharing -> ns.getSharePower()
    Player.skills.intelligence = 150;
    const stopWithInt = startSharing(10, 4);
    try {
      expect(ns.formulas.reputation.sharePower(10, 4)).toBeCloseTo(ns.getSharePower(), 12);
    } finally {
      stopWithInt();
    }

    // Edge cases: invalid non-positive/non-integer args throw; overflowing huge positive integer degrades cleanly to 1
    for (const bad of [0, -5, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => ns.formulas.reputation.sharePower(bad, 1)).toThrow();
      expect(() => ns.formulas.reputation.sharePower(1, bad)).toThrow();
    }
    const overflowSharePower = ns.formulas.reputation.sharePower(1e308, 16);
    expect(Number.isFinite(overflowSharePower)).toBe(true);
    expect(overflowSharePower).toBe(1);
  });

  test("Q19-B2: Crime.successRate and crimeSuccessChance guard 0*Infinity NaN, negative stats/mults, and degenerate difficulty", () => {
    const ns = getNS();
    const shoplift = Crimes[CrimeType.shoplift];
    const baselinePerson = makePerson({ dexterity: 12, agility: 8 });
    const expectedBaseline = (1 * 12 + 1 * 8) / CONSTANTS.MaxSkillLevel / (1 / 20);
    expect(shoplift.successRate(baselinePerson)).toBe(expectedBaseline);

    // Zero-weight stats set to Infinity / NaN / -Infinity must NOT poison valid dexterity/agility chance to NaN
    const zeroWeightPoisoned = makePerson({
      hacking: Number.POSITIVE_INFINITY,
      strength: Number.NaN,
      defense: Number.NEGATIVE_INFINITY,
      charisma: Number.POSITIVE_INFINITY,
      dexterity: 12,
      agility: 8,
    });
    expect(shoplift.successRate(zeroWeightPoisoned)).toBe(expectedBaseline);
    expect(ns.formulas.work.crimeSuccessChance(zeroWeightPoisoned, CrimeType.shoplift)).toBe(expectedBaseline);

    // Negative skills, negative crime_success mult, and negative node mult must clamp to 0 (never negative)
    const negativeSkills = makePerson({ dexterity: -500, agility: -500 });
    expect(shoplift.successRate(negativeSkills)).toBe(0);
    expect(ns.formulas.work.crimeSuccessChance(negativeSkills, CrimeType.shoplift)).toBe(0);

    const negativeMult = makePerson({ dexterity: 12, agility: 8 }, { crime_success: -2 });
    expect(shoplift.successRate(negativeMult)).toBe(0);

    replaceCurrentNodeMults(new BitNodeMultipliers({ CrimeSuccessRate: -1 }));
    expect(shoplift.successRate(baselinePerson)).toBe(0);
    replaceCurrentNodeMults(new BitNodeMultipliers());

    // +Infinity on positive-weight skill clamps cleanly to 1 with valid positive mults, and 0 when mult is 0 (no Infinity*0 NaN)
    const infPositiveWeight = makePerson({ dexterity: Number.POSITIVE_INFINITY, agility: 10 });
    expect(shoplift.successRate(infPositiveWeight)).toBe(1);

    const infWithZeroMult = makePerson({ dexterity: Number.POSITIVE_INFINITY }, { crime_success: 0 });
    expect(shoplift.successRate(infWithZeroMult)).toBe(0);

    replaceCurrentNodeMults(new BitNodeMultipliers({ CrimeSuccessRate: 0 }));
    expect(shoplift.successRate(infPositiveWeight)).toBe(0);
    replaceCurrentNodeMults(new BitNodeMultipliers());

    // Zero skills with +Infinity mult must NOT produce 0 * Infinity = NaN
    const zeroSkillsInfMult = makePerson({}, { crime_success: Number.POSITIVE_INFINITY });
    expect(shoplift.successRate(zeroSkillsInfMult)).toBe(0);

    // Degenerate Crime difficulties (0, negative, NaN, Infinity) stay finite in [0, 1]
    const zeroDiffCrime = new Crime("zero", "zero", CrimeType.shoplift, 1000, 0, 0, 0, { dexterity_success_weight: 1 });
    expect(zeroDiffCrime.successRate(baselinePerson)).toBe(1);
    expect(zeroDiffCrime.successRate(makePerson())).toBe(0);

    const negDiffCrime = new Crime("neg", "neg", CrimeType.shoplift, 1000, 0, -2, 0, { dexterity_success_weight: 1 });
    expect(negDiffCrime.successRate(baselinePerson)).toBe(1);

    const nanDiffCrime = new Crime("nan", "nan", CrimeType.shoplift, 1000, 0, Number.NaN, 0, {
      dexterity_success_weight: 1,
    });
    expect(nanDiffCrime.successRate(baselinePerson)).toBe(0);

    const infDiffCrime = new Crime("inf", "inf", CrimeType.shoplift, 1000, 0, Number.POSITIVE_INFINITY, 0, {
      dexterity_success_weight: 1,
    });
    expect(infDiffCrime.successRate(infPositiveWeight)).toBe(0);

    // Normal finite inputs preserve exact upstream formula bit-for-bit
    replaceCurrentNodeMults(new BitNodeMultipliers({ CrimeSuccessRate: 0.8 }));
    const normalPerson = makePerson(
      { hacking: 300, strength: 150, defense: 120, dexterity: 200, agility: 180, charisma: 90, intelligence: 75 },
      { crime_success: 1.4 },
    );
    const robStore = Crimes[CrimeType.robStore];
    const expectedRobStore = Math.min(
      ((robStore.hacking_success_weight * 300 +
        robStore.strength_success_weight * 150 +
        robStore.defense_success_weight * 120 +
        robStore.dexterity_success_weight * 200 +
        robStore.agility_success_weight * 180 +
        robStore.charisma_success_weight * 90 +
        CONSTANTS.IntelligenceCrimeWeight * 75) /
        CONSTANTS.MaxSkillLevel /
        robStore.difficulty) *
        1.4 *
        0.8 *
        calculateIntelligenceBonus(75, 1),
      1,
    );
    expect(robStore.successRate(normalPerson)).toBe(expectedRobStore);
  });

  test("Q19-B3: CompanyPosition.calculateJobPerformance and companyGains guard 0*Infinity wipeout and post-check intelligence NaN/negative", () => {
    const ns = getNS();
    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const software0 = CompanyPositions[JobName.software0];
    const baselineWorker = makePerson({ hacking: 500, charisma: 300, intelligence: 0 });
    const expectedBaseline =
      (software0.repMultiplier *
        ((software0.hackingEffectiveness * 500) / CONSTANTS.MaxSkillLevel +
          (software0.charismaEffectiveness * 300) / CONSTANTS.MaxSkillLevel)) /
      100;
    expect(software0.calculateJobPerformance(baselineWorker)).toBe(expectedBaseline);

    // Zero-effectiveness stats set to Infinity / NaN / -Infinity must NOT wipe valid hacking/charisma to 0 or log console.error
    const zeroEffPoisoned = makePerson({
      hacking: 500,
      charisma: 300,
      intelligence: 0,
      strength: Number.POSITIVE_INFINITY,
      defense: Number.NaN,
      dexterity: Number.NEGATIVE_INFINITY,
      agility: Number.POSITIVE_INFINITY,
    });
    expect(software0.calculateJobPerformance(zeroEffPoisoned)).toBe(expectedBaseline);
    expect(errorSpy).not.toHaveBeenCalled();

    // Post-check intelligence NaN must NOT leak NaN into calculateJobPerformance or companyGains().reputation
    const nanIntWorker = makePerson({ hacking: 500, charisma: 300, intelligence: Number.NaN });
    expect(software0.calculateJobPerformance(nanIntWorker)).toBe(expectedBaseline);
    const nanIntGains = ns.formulas.work.companyGains(nanIntWorker, CompanyName.ECorp, JobName.software0, 0);
    expect(Number.isFinite(nanIntGains.reputation)).toBe(true);
    expect(nanIntGains.reputation).toBeGreaterThan(0);

    // Negative intelligence and negative skills must NOT produce negative job performance or negative reputation
    const negIntWorker = makePerson({ hacking: 500, charisma: 300, intelligence: -5000 });
    expect(software0.calculateJobPerformance(negIntWorker)).toBe(expectedBaseline);
    const negIntGains = ns.formulas.work.companyGains(negIntWorker, CompanyName.ECorp, JobName.software0, 0);
    expect(negIntGains.reputation).toBeGreaterThan(0);

    const allNegWorker = makePerson({ hacking: -500, charisma: -500, intelligence: -500 });
    expect(software0.calculateJobPerformance(allNegWorker)).toBe(0);
    const allNegGains = ns.formulas.work.companyGains(allNegWorker, CompanyName.ECorp, JobName.software0, 0);
    expect(allNegGains.reputation).toBe(0);

    // +Infinity intelligence or hacking with favor = -200 (favorMult = 0) must stay finite (never Infinity * 0 = NaN)
    const infWorker = makePerson({
      hacking: Number.POSITIVE_INFINITY,
      charisma: 300,
      intelligence: Number.POSITIVE_INFINITY,
    });
    const infPerf = software0.calculateJobPerformance(infWorker);
    expect(Number.isFinite(infPerf)).toBe(true);
    expect(infPerf).toBeGreaterThanOrEqual(0);
    const infZeroFavorGains = ns.formulas.work.companyGains(infWorker, CompanyName.ECorp, JobName.software0, -200);
    expect(Number.isFinite(infZeroFavorGains.reputation)).toBe(true);
    expect(infZeroFavorGains.reputation).toBe(0);

    // Negative/NaN repMultiplier on a custom CompanyPosition stays non-negative and finite
    const negRepPos = new CompanyPosition(JobName.software0, {
      nextPosition: null,
      field: JobField.software,
      baseSalary: 10,
      repMultiplier: -2,
      hackingEffectiveness: 85,
      charismaEffectiveness: 15,
    });
    expect(negRepPos.calculateJobPerformance(baselineWorker)).toBe(0);

    // Normal finite inputs across all 6 stats + intelligence preserve exact upstream formula bit-for-bit
    const agent0 = CompanyPositions[JobName.agent0];
    const normalWorker = makePerson({
      hacking: 400,
      strength: 300,
      defense: 250,
      dexterity: 220,
      agility: 210,
      charisma: 350,
      intelligence: 90,
    });
    const expectedAgent0 =
      (agent0.repMultiplier *
        ((agent0.hackingEffectiveness * 400) / CONSTANTS.MaxSkillLevel +
          (agent0.strengthEffectiveness * 300) / CONSTANTS.MaxSkillLevel +
          (agent0.defenseEffectiveness * 250) / CONSTANTS.MaxSkillLevel +
          (agent0.dexterityEffectiveness * 220) / CONSTANTS.MaxSkillLevel +
          (agent0.agilityEffectiveness * 210) / CONSTANTS.MaxSkillLevel +
          (agent0.charismaEffectiveness * 350) / CONSTANTS.MaxSkillLevel)) /
        100 +
      90 / CONSTANTS.MaxSkillLevel;
    expect(agent0.calculateJobPerformance(normalWorker)).toBe(expectedAgent0);
    expect(errorSpy).not.toHaveBeenCalled();
  });

  test("Q19-B4: faction work rep formulas guard negative skills/mults, NaN inputs, and 0*Infinity while preserving normal values bit-for-bit", () => {
    const ns = getNS();
    const repFns = [getHackingWorkRepGain, getFactionSecurityWorkRepGain, getFactionFieldWorkRepGain] as const;

    // 1. Negative skills (with and without SF15 L3 charisma bonus) must never return negative rep
    const allNegSkills = makePerson({
      hacking: -500,
      strength: -500,
      defense: -500,
      dexterity: -500,
      agility: -500,
      charisma: -500,
      intelligence: -500,
    });
    for (const sf15Level of [0, 3]) {
      if (sf15Level > 0) {
        Player.sourceFiles.set(15, sf15Level);
      } else {
        Player.sourceFiles.delete(15);
      }
      for (const fn of repFns) {
        expect(fn(allNegSkills, 0)).toBe(0);
      }
    }

    // 2. Negative faction_rep mult and negative FactionWorkRepGain node mult must return 0 (never negative)
    const normalSkills = makePerson({
      hacking: 400,
      strength: 300,
      defense: 250,
      dexterity: 200,
      agility: 180,
      charisma: 220,
      intelligence: 45,
    });
    const negFactionMult = makePerson({ ...normalSkills.skills }, { faction_rep: -2 });
    for (const fn of repFns) {
      expect(fn(negFactionMult, 50)).toBe(0);
    }

    replaceCurrentNodeMults(new BitNodeMultipliers({ FactionWorkRepGain: -1 }));
    for (const fn of repFns) {
      expect(fn(normalSkills, 50)).toBe(0);
    }
    replaceCurrentNodeMults(new BitNodeMultipliers());

    // 3. NaN skills (including charisma under SF15 L3) and NaN mults must return finite >= 0 (never NaN)
    Player.sourceFiles.set(15, 3);
    const nanCharisma = makePerson({ ...normalSkills.skills, charisma: Number.NaN });
    const nanHacking = makePerson({ ...normalSkills.skills, hacking: Number.NaN });
    const nanMult = makePerson({ ...normalSkills.skills }, { faction_rep: Number.NaN });
    for (const person of [nanCharisma, nanHacking, nanMult]) {
      for (const fn of repFns) {
        const rep = fn(person, 25);
        expect(Number.isFinite(rep)).toBe(true);
        expect(rep).toBeGreaterThanOrEqual(0);
      }
    }
    for (const workType of [FactionWorkType.hacking, FactionWorkType.security, FactionWorkType.field]) {
      const gains = ns.formulas.work.factionGains(nanCharisma, workType, 25);
      expect(Number.isFinite(gains.reputation)).toBe(true);
      expect(gains.reputation).toBeGreaterThanOrEqual(0);
    }

    // 4. Infinity skill * 0 mult (and favor = -100 where favorMult = 0) must return 0 (never Infinity * 0 = NaN)
    const infSkillZeroMult = makePerson(
      { hacking: Number.POSITIVE_INFINITY, strength: Number.POSITIVE_INFINITY, charisma: Number.POSITIVE_INFINITY },
      { faction_rep: 0 },
    );
    const infSkillValidMult = makePerson(
      { hacking: Number.POSITIVE_INFINITY, strength: Number.POSITIVE_INFINITY, charisma: Number.POSITIVE_INFINITY },
      { faction_rep: 1 },
    );
    for (const fn of repFns) {
      expect(fn(infSkillZeroMult, 0)).toBe(0);
      expect(fn(infSkillValidMult, -100)).toBe(0);
      const repValidMult = fn(infSkillValidMult, 0);
      expect(Number.isFinite(repValidMult)).toBe(true);
      expect(repValidMult).toBeGreaterThanOrEqual(0);
    }

    // 5. Finite overflow (1e20 * 1e308) saturates to finite >= 0 (never NaN or Infinity)
    const overflowPerson = makePerson({ hacking: 1e20, strength: 1e20 }, { faction_rep: 1e308 });
    for (const fn of repFns) {
      const rep = fn(overflowPerson, 100);
      expect(Number.isFinite(rep)).toBe(true);
      expect(rep).toBeGreaterThan(0);
    }

    // 6. Normal finite inputs (with SF15 L3 + active share bonus + node mult + favor) match upstream formulas bit-for-bit
    replaceCurrentNodeMults(new BitNodeMultipliers({ FactionWorkRepGain: 1.25 }));
    Player.sourceFiles.set(15, 3);
    const normalMultPerson = makePerson({ ...normalSkills.skills }, { faction_rep: 1.75 });
    const favor = 50;
    const favorNodeMult = (1 + favor / 100) * 1.25;
    const intBonus = calculateIntelligenceBonus(45, 1);

    const stopShare = startSharing(10, 2);
    try {
      const shareBonus = calculateCurrentShareBonus();
      const expectedHack =
        ((400 + 45 / 3 + 220 * 0.1) / CONSTANTS.MaxSkillLevel) * 1.75 * intBonus * favorNodeMult * shareBonus;
      const expectedSec =
        ((0.9 * (300 + 250 + 200 + 180 + 220 * 0.3 + (400 + 45) * shareBonus)) / CONSTANTS.MaxSkillLevel / 4.5) *
        1.75 *
        favorNodeMult *
        intBonus;
      const expectedField =
        ((0.9 * (300 + 250 + 200 + 180 + 220 + (400 + 45 + 220 * 0.3) * shareBonus)) / CONSTANTS.MaxSkillLevel / 5.5) *
        1.75 *
        favorNodeMult *
        intBonus;

      expect(getHackingWorkRepGain(normalMultPerson, favor)).toBe(expectedHack);
      expect(getFactionSecurityWorkRepGain(normalMultPerson, favor)).toBe(expectedSec);
      expect(getFactionFieldWorkRepGain(normalMultPerson, favor)).toBe(expectedField);
    } finally {
      stopShare();
    }
  });
});
