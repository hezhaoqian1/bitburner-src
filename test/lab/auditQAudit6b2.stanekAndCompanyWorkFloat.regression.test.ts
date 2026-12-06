import {
  AugmentationName,
  CompanyName,
  CompletedProgramName,
  CrimeType,
  FactionName,
  FactionWorkType,
  JobName,
  LocationName,
  UniversityClassType,
} from "@enums";
import type { Person as IPerson } from "@nsdefs";
import { Player } from "@player";
import { BitNodeMultipliers, replaceCurrentNodeMults } from "../../src/BitNode/BitNodeMultipliers";
import { Companies } from "../../src/Company/Companies";
import { CompanyPositions } from "../../src/Company/CompanyPositions";
import { FragmentById } from "../../src/CotMG/Fragment";
import { staneksGift } from "../../src/CotMG/Helper";
import { CalculateEffect } from "../../src/CotMG/formulas/effect";
import { Crimes } from "../../src/Crime/Crimes";
import { Factions } from "../../src/Faction/Factions";
import { PlayerObject } from "../../src/PersonObjects/Player/PlayerObject";
import {
  calculateClassEarnings,
  calculateCompanyWorkStats,
  calculateCrimeWorkStats,
  calculateFactionExp,
} from "../../src/Work/Formulas";
import { fixDoImportIssue, getNS, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function makePerson(skills: Partial<PlayerObject["skills"]> = {}, mults: Partial<PlayerObject["mults"]> = {}): IPerson {
  const person = new PlayerObject();
  person.skills = {
    hacking: 100,
    strength: 100,
    defense: 100,
    dexterity: 100,
    agility: 100,
    charisma: 100,
    intelligence: 0,
    ...skills,
  };
  Object.assign(person.mults, mults);
  return person;
}

describe("Wave Q-Audit-6B2 — Stanek charge/effect & Work/Formulas float overflow / 0 * Infinity NaN hardening", () => {
  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    setupBasicTestingEnvironment();
    replaceCurrentNodeMults(new BitNodeMultipliers());
    Player.getHomeComputer().programs.push(CompletedProgramName.formulas);
    Player.sourceFiles.delete(11);
    Player.activeSourceFiles.delete(11);
    Player.sourceFiles.delete(15);
    Player.activeSourceFiles.delete(15);
    Player.bitNodeOptions.sourceFileOverrides.delete(11);
    Player.bitNodeOptions.sourceFileOverrides.delete(15);
    staneksGift.clear();
    staneksGift.storedCycles = 0;
    staneksGift.isBonusCharging = false;
    staneksGift.justCharged = false;
    const cotmg = Factions[FactionName.ChurchOfTheMachineGod];
    cotmg.playerReputation = 0;
    cotmg.setFavor(0);
  });

  afterEach(() => {
    staneksGift.clear();
    replaceCurrentNodeMults(new BitNodeMultipliers());
    jest.restoreAllMocks();
  });

  describe("P1-1 — StaneksGift.charge() & CalculateEffect() overflow / NaN guards", () => {
    test("StaneksGift.charge() avoids premature (highestCharge * numCharge) overflow when threads > highestCharge", () => {
      Player.augmentations.push({ name: AugmentationName.StaneksGift1, level: 1 });
      const frag0 = FragmentById(0);
      expect(frag0).not.toBeNull();
      if (!frag0) throw new Error("Expected Stanek fragment 0");
      expect(staneksGift.place(0, 0, 0, frag0)).toBe(true);
      const af = staneksGift.findFragment(0, 0);
      expect(af).toBeDefined();
      if (!af) throw new Error("Expected active fragment at (0, 0)");

      af.highestCharge = 1e155;
      af.numCharge = 1e155;
      staneksGift.charge(af, 2e155);

      expect(Number.isFinite(af.numCharge)).toBe(true);
      expect(af.numCharge).toBeCloseTo(5e154 + 1, -140);
      expect(af.highestCharge).toBe(2e155);

      const effect = staneksGift.effect(af);
      expect(Number.isFinite(effect)).toBe(true);
      expect(effect).toBeGreaterThan(1);

      const cotmg = Factions[FactionName.ChurchOfTheMachineGod];
      expect(Number.isFinite(cotmg.playerReputation)).toBe(true);
      expect(cotmg.playerReputation).toBeGreaterThan(0);
      expect(cotmg.playerReputation).toBeLessThanOrEqual(Number.MAX_VALUE);
    });

    test("StaneksGift.charge() and CalculateEffect() preserve exact normal finite values", () => {
      Player.augmentations.push({ name: AugmentationName.StaneksGift1, level: 1 });
      const frag0 = FragmentById(0);
      if (!frag0) throw new Error("Expected Stanek fragment 0");
      expect(staneksGift.place(0, 0, 0, frag0)).toBe(true);
      const af = staneksGift.findFragment(0, 0);
      if (!af) throw new Error("Expected active fragment at (0, 0)");

      af.highestCharge = 10;
      af.numCharge = 5;
      staneksGift.charge(af, 20);
      expect(af.numCharge).toBe(3.5);
      expect(af.highestCharge).toBe(20);

      // Else branch: threads <= highestCharge adds threads / highestCharge
      staneksGift.charge(af, 10);
      expect(af.numCharge).toBe(4);
      expect(af.highestCharge).toBe(20);

      const expectedEffect = 1 + (Math.log(20 + 1) / 60) * Math.pow((4 + 1) / 5, 0.07) * frag0.power * 1 * 1;
      expect(CalculateEffect(20, 4, frag0.power, 1)).toBe(expectedEffect);
      expect(staneksGift.effect(af)).toBe(expectedEffect);
    });

    test("StaneksGift.charge() and CalculateEffect() clamp extreme/MAX_VALUE/Infinity/NaN inputs without NaN or Infinity", () => {
      Player.augmentations.push({ name: AugmentationName.StaneksGift1, level: 1 });
      const frag0 = FragmentById(0);
      if (!frag0) throw new Error("Expected Stanek fragment 0");
      expect(staneksGift.place(0, 0, 0, frag0)).toBe(true);
      const af = staneksGift.findFragment(0, 0);
      if (!af) throw new Error("Expected active fragment at (0, 0)");

      const cotmg = Factions[FactionName.ChurchOfTheMachineGod];
      cotmg.playerReputation = Number.MAX_VALUE * 0.9;
      Player.mults.faction_rep = 1e308;
      af.highestCharge = Number.MAX_VALUE;
      af.numCharge = Number.MAX_VALUE;

      staneksGift.charge(af, Number.MAX_VALUE);
      expect(Number.isFinite(af.numCharge)).toBe(true);
      expect(Number.isFinite(af.highestCharge)).toBe(true);
      expect(Number.isFinite(cotmg.playerReputation)).toBe(true);
      expect(cotmg.playerReputation).toBeLessThanOrEqual(Number.MAX_VALUE);

      // Zero faction_rep with huge threads/favor must NOT produce 0 * Infinity = NaN on playerReputation
      cotmg.playerReputation = 500;
      Player.mults.faction_rep = 0;
      staneksGift.charge(af, 1e308);
      expect(Number.isFinite(cotmg.playerReputation)).toBe(true);
      expect(cotmg.playerReputation).toBe(500);

      // CalculateEffect edge cases: Infinity, NaN, negative, 0 * Infinity, huge power * boost overflow
      expect(Number.isFinite(CalculateEffect(Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, 1.2, 1))).toBe(true);
      expect(CalculateEffect(Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, 1.2, 1)).toBeGreaterThanOrEqual(1);
      expect(CalculateEffect(Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, 0, 1)).toBe(1);
      expect(CalculateEffect(Number.NaN, 10, 1.2, 1)).toBe(1);
      const nanNumChargeEffect = CalculateEffect(10, Number.NaN, 1.2, 1);
      expect(Number.isFinite(nanNumChargeEffect)).toBe(true);
      expect(nanNumChargeEffect).toBe(CalculateEffect(10, 0, 1.2, 1));
      expect(CalculateEffect(-50, -50, 1.2, 1)).toBe(1);
      expect(CalculateEffect(100, 100, Number.MAX_VALUE, Number.MAX_VALUE)).toBe(Number.MAX_VALUE);

      replaceCurrentNodeMults(new BitNodeMultipliers({ StaneksGiftPowerMultiplier: 0 }));
      expect(CalculateEffect(Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, 1.2, 1)).toBe(1);
    });

    test("StaneksGift.charge() handles tiny/subnormal positive charge and threads without underflow or NaN", () => {
      Player.augmentations.push({ name: AugmentationName.StaneksGift1, level: 1 });
      const frag0 = FragmentById(0);
      if (!frag0) throw new Error("Expected Stanek fragment 0");
      expect(staneksGift.place(0, 0, 0, frag0)).toBe(true);
      const af = staneksGift.findFragment(0, 0);
      if (!af) throw new Error("Expected active fragment at (0, 0)");

      const cotmg = Factions[FactionName.ChurchOfTheMachineGod];

      // Case 1: Subnormal MIN_VALUE * 1e-4 underflows to 0 if multiplied before dividing;
      // scaling (highestCharge / threads) * numCharge + 1 preserves exact 0.5 * 1e-4 + 1 = 1.00005.
      af.highestCharge = Number.MIN_VALUE;
      af.numCharge = 1e-4;
      staneksGift.charge(af, 2 * Number.MIN_VALUE);
      expect(Number.isFinite(af.numCharge)).toBe(true);
      expect(af.numCharge).toBeCloseTo(1.00005, 10);
      expect(af.highestCharge).toBe(2 * Number.MIN_VALUE);
      expect(Number.isFinite(staneksGift.effect(af))).toBe(true);
      expect(Number.isFinite(cotmg.playerReputation)).toBe(true);

      // Case 2: Very small normal/subnormal values (1e-300, 2e-300, and equal threads = 1e-300)
      af.highestCharge = 1e-300;
      af.numCharge = 1e-300;
      staneksGift.charge(af, 2e-300);
      expect(Number.isFinite(af.numCharge)).toBe(true);
      expect(af.numCharge).toBeGreaterThanOrEqual(1);
      expect(af.highestCharge).toBe(2e-300);
      expect(Number.isFinite(staneksGift.effect(af))).toBe(true);

      af.highestCharge = 1e-300;
      af.numCharge = 1e-300;
      staneksGift.charge(af, 1e-300);
      expect(Number.isFinite(af.numCharge)).toBe(true);
      expect(af.numCharge).toBeCloseTo(1, 12);
      expect(af.highestCharge).toBe(1e-300);

      // Case 3: Subnormal highestCharge = 1e-308 with equal threads = 1e-308 (else branch)
      af.highestCharge = 1e-308;
      af.numCharge = 5;
      staneksGift.charge(af, 1e-308);
      expect(Number.isFinite(af.numCharge)).toBe(true);
      expect(af.numCharge).toBe(6);
      expect(af.highestCharge).toBe(1e-308);
      expect(Number.isFinite(staneksGift.effect(af))).toBe(true);

      // Case 4: Tiny highestCharge = 1e-300 with huge numCharge = 1e100 and threads = 1
      af.highestCharge = 1e-300;
      af.numCharge = 1e100;
      staneksGift.charge(af, 1);
      expect(Number.isFinite(af.numCharge)).toBe(true);
      expect(af.numCharge).toBeGreaterThanOrEqual(1);
      expect(af.highestCharge).toBe(1);
      expect(Number.isFinite(staneksGift.effect(af))).toBe(true);
      expect(Number.isFinite(cotmg.playerReputation)).toBe(true);
    });

    test("StaneksGift.charge() rejects 0/negative/NaN/Infinity threads and heals corrupt negative/NaN highestCharge", () => {
      Player.augmentations.push({ name: AugmentationName.StaneksGift1, level: 1 });
      const frag0 = FragmentById(0);
      if (!frag0) throw new Error("Expected Stanek fragment 0");
      expect(staneksGift.place(0, 0, 0, frag0)).toBe(true);
      const af = staneksGift.findFragment(0, 0);
      if (!af) throw new Error("Expected active fragment at (0, 0)");

      const cotmg = Factions[FactionName.ChurchOfTheMachineGod];
      const invalidThreads = [0, -0, -5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];

      // Zero-state fragment (highestCharge=0, numCharge=0): must NOT produce 0/0 = NaN or mutate state
      for (const badThreads of invalidThreads) {
        af.highestCharge = 0;
        af.numCharge = 0;
        cotmg.playerReputation = 123;
        staneksGift.justCharged = false;
        staneksGift.charge(af, badThreads);
        expect(af.highestCharge).toBe(0);
        expect(af.numCharge).toBe(0);
        expect(cotmg.playerReputation).toBe(123);
        expect(staneksGift.justCharged).toBe(false);
      }

      // Already-charged fragment (highestCharge=10, numCharge=5): invalid threads must leave state untouched
      for (const badThreads of invalidThreads) {
        af.highestCharge = 10;
        af.numCharge = 5;
        cotmg.playerReputation = 456;
        staneksGift.justCharged = false;
        staneksGift.charge(af, badThreads);
        expect(af.highestCharge).toBe(10);
        expect(af.numCharge).toBe(5);
        expect(cotmg.playerReputation).toBe(456);
        expect(staneksGift.justCharged).toBe(false);
      }

      // Corrupt negative highestCharge charged with valid positive threads must NOT produce negative numCharge -> NaN effect
      af.highestCharge = -5;
      af.numCharge = 10;
      staneksGift.charge(af, 10);
      expect(Number.isFinite(af.numCharge)).toBe(true);
      expect(af.numCharge).toBeGreaterThanOrEqual(1);
      expect(af.highestCharge).toBe(10);
      expect(Number.isFinite(staneksGift.effect(af))).toBe(true);
      expect(staneksGift.effect(af)).toBeGreaterThan(1);

      // Corrupt NaN highestCharge charged with valid positive threads must heal cleanly
      af.highestCharge = Number.NaN;
      af.numCharge = 0;
      staneksGift.charge(af, 10);
      expect(af.highestCharge).toBe(10);
      expect(af.numCharge).toBe(1);
      expect(Number.isFinite(staneksGift.effect(af))).toBe(true);
    });
  });

  describe("P1-2 — calculateCompanyWorkStats() & Work/Formulas.ts Infinity * 0 = NaN and overflow guards", () => {
    test("BN8 (CompanyWorkMoney === 0) + SF11 + favor=1e308 returns money === 0 (never NaN) and finite reputation", () => {
      replaceCurrentNodeMults(new BitNodeMultipliers({ CompanyWorkMoney: 0 }));
      Player.sourceFiles.set(11, 1);
      Player.activeSourceFiles.set(11, 1);
      const ns = getNS();
      const worker = makePerson({ hacking: 500, charisma: 300 });
      const megaCorp = Companies[CompanyName.MegaCorp];
      const seniorSoftware = CompanyPositions[JobName.software2];

      const direct = calculateCompanyWorkStats(worker, megaCorp, seniorSoftware, 1e308);
      expect(Object.is(direct.money, 0)).toBe(true);
      expect(Number.isFinite(direct.reputation)).toBe(true);
      expect(direct.reputation).toBeGreaterThanOrEqual(0);

      const viaNs = ns.formulas.work.companyGains(worker, CompanyName.MegaCorp, JobName.software2, 1e308);
      expect(Object.is(viaNs.money, 0)).toBe(true);
      expect(Number.isFinite(viaNs.reputation)).toBe(true);
      expect(viaNs.reputation).toBeGreaterThanOrEqual(0);
    });

    test("high hacking (1e300) + company_rep (1e20) + favor=-100 (favorMult=0) returns reputation === 0 (never NaN)", () => {
      const ns = getNS();
      const worker = makePerson({ hacking: 1e300 }, { company_rep: 1e20 });
      const megaCorp = Companies[CompanyName.MegaCorp];
      const software = CompanyPositions[JobName.software0];

      const direct = calculateCompanyWorkStats(worker, megaCorp, software, -100);
      expect(Object.is(direct.reputation, 0)).toBe(true);
      expect(Number.isFinite(direct.money)).toBe(true);
      expect(direct.money).toBeGreaterThanOrEqual(0);

      const viaNs = ns.formulas.work.companyGains(worker, CompanyName.MegaCorp, JobName.software0, -100);
      expect(Object.is(viaNs.reputation, 0)).toBe(true);
      expect(Number.isFinite(viaNs.money)).toBe(true);
      expect(viaNs.money).toBeGreaterThanOrEqual(0);
    });

    test("overflowing positive finite factors clamp to Number.MAX_VALUE and sibling Work/Formulas guard Infinity * 0 = NaN", () => {
      replaceCurrentNodeMults(
        new BitNodeMultipliers({
          CompanyWorkMoney: 1,
          CompanyWorkRepGain: 1,
          CompanyWorkExpGain: 0,
          CrimeExpGain: 0,
          FactionWorkExpGain: 0,
        }),
      );
      Player.sourceFiles.set(11, 1);
      Player.activeSourceFiles.set(11, 1);

      const megaCorp = Companies[CompanyName.MegaCorp];
      const software = CompanyPositions[JobName.software0];
      const worker = makePerson(
        { hacking: 1000, charisma: 1000 },
        { company_rep: 1e308, work_money: 1e308, hacking_exp: 1e308, charisma_exp: 1e308 },
      );

      const companyGains = calculateCompanyWorkStats(worker, megaCorp, software, 1e308);
      expect(companyGains.money).toBe(Number.MAX_VALUE);
      expect(companyGains.reputation).toBe(Number.MAX_VALUE);
      expect(Object.is(companyGains.hackExp, 0)).toBe(true);
      expect(Object.is(companyGains.chaExp, 0)).toBe(true);

      // Sibling calculateCrimeWorkStats: CrimeExpGain=0 with hacking_exp=1e308 must return 0 (never Infinity * 0 = NaN)
      const crimeGains = calculateCrimeWorkStats(worker, Crimes[CrimeType.homicide]);
      expect(Object.is(crimeGains.hackExp, 0)).toBe(true);
      expect(Number.isFinite(crimeGains.money)).toBe(true);

      // Sibling calculateFactionExp: FactionWorkExpGain=0 with hacking_exp=1e308 must return 0 (never Infinity * 0 = NaN)
      const factionExp = calculateFactionExp(worker, FactionWorkType.hacking);
      expect(Object.is(factionExp.hackExp, 0)).toBe(true);

      // Sibling calculateClassEarnings: huge mult clamps cleanly without Infinity
      const classEarnings = calculateClassEarnings(
        worker,
        UniversityClassType.algorithms,
        LocationName.Sector12RothmanUniversity,
      );
      expect(Number.isFinite(classEarnings.hackExp)).toBe(true);
      expect(classEarnings.hackExp).toBeGreaterThan(0);
    });

    test("normal finite companyGains preserves exact upstream formula values", () => {
      replaceCurrentNodeMults(
        new BitNodeMultipliers({
          CompanyWorkMoney: 0.75,
          CompanyWorkRepGain: 1.2,
          CompanyWorkExpGain: 1.5,
        }),
      );
      Player.sourceFiles.set(11, 1);
      Player.activeSourceFiles.set(11, 1);

      const ns = getNS();
      const worker = makePerson(
        { hacking: 400, charisma: 250, intelligence: 20 },
        { work_money: 1.4, company_rep: 1.8, hacking_exp: 2.1, charisma_exp: 1.3 },
      );
      const megaCorp = Companies[CompanyName.MegaCorp];
      const software = CompanyPositions[JobName.software0];
      const favor = 50;
      const favorMult = 1 + favor / 100;

      const gains = ns.formulas.work.companyGains(worker, CompanyName.MegaCorp, JobName.software0, favor);
      const expectedMoney = software.baseSalary * megaCorp.salaryMultiplier * favorMult * 0.75 * 1.4;
      const expectedRep = software.calculateJobPerformance(worker) * 1.8 * favorMult * 1.2;
      const expectedHackExp = software.hackingExpGain * 2.1 * (megaCorp.expMultiplier * 1.5);
      const expectedChaExp = software.charismaExpGain * 1.3 * (megaCorp.expMultiplier * 1.5);

      expect(gains.money).toBe(expectedMoney);
      expect(gains.reputation).toBe(expectedRep);
      expect(gains.hackExp).toBe(expectedHackExp);
      expect(gains.chaExp).toBe(expectedChaExp);
    });
  });
});
