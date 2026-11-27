import {
  BladeburnerActionType,
  BladeburnerGeneralActionName,
  CompanyName,
  CompletedProgramName,
  CrimeType,
  JobName,
} from "@enums";
import type { HacknetServerHashUpgrade, Person as IPerson, Server as IServer } from "@nsdefs";
import { Player } from "@player";
import { BitNodeMultipliers, replaceCurrentNodeMults } from "../../src/BitNode/BitNodeMultipliers";
import { Companies } from "../../src/Company/Companies";
import { CompanyPositions } from "../../src/Company/CompanyPositions";
import {
  calculateGrowTime,
  calculateHackingChance,
  calculateHackingExpGain,
  calculateHackingTime,
  calculatePercentMoneyHacked,
  calculateWeakenTime,
} from "../../src/Hacking";
import { purchaseRamUpgrade } from "../../src/Hacknet/HacknetHelpers";
import { HacknetNode } from "../../src/Hacknet/HacknetNode";
import { HacknetServer } from "../../src/Hacknet/HacknetServer";
import { HashManager } from "../../src/Hacknet/HashManager";
import { HacknetNodeConstants, HacknetServerConstants } from "../../src/Hacknet/data/Constants";
import {
  calculateCoreUpgradeCost as calculateNodeCoreUpgradeCost,
  calculateLevelUpgradeCost as calculateNodeLevelUpgradeCost,
  calculateMoneyGainRate,
  calculateNodeCost,
  calculateRamUpgradeCost as calculateNodeRamUpgradeCost,
} from "../../src/Hacknet/formulas/HacknetNodes";
import {
  calculateCacheUpgradeCost,
  calculateCoreUpgradeCost as calculateServerCoreUpgradeCost,
  calculateHashGainRate,
  calculateLevelUpgradeCost as calculateServerLevelUpgradeCost,
  calculateRamUpgradeCost as calculateServerRamUpgradeCost,
  calculateServerCost,
} from "../../src/Hacknet/formulas/HacknetServers";
import { PlayerObject } from "../../src/PersonObjects/Player/PlayerObject";
import { Sleeve } from "../../src/PersonObjects/Sleeve/Sleeve";
import { SleeveBladeburnerWork } from "../../src/PersonObjects/Sleeve/Work/SleeveBladeburnerWork";
import { SleeveCrimeWork } from "../../src/PersonObjects/Sleeve/Work/SleeveCrimeWork";
import { SleeveInfiltrateWork } from "../../src/PersonObjects/Sleeve/Work/SleeveInfiltrateWork";
import { calculateIntelligenceBonus } from "../../src/PersonObjects/formulas/intelligence";
import {
  getFactionFieldWorkRepGain,
  getFactionSecurityWorkRepGain,
  getHackingWorkRepGain,
} from "../../src/PersonObjects/formulas/reputation";
import { GetServerOrThrow } from "../../src/Server/AllServers";
import { Server } from "../../src/Server/Server";
import {
  getCoreBonus,
  getWeakenEffect,
  numCycleForGrowth,
  numCycleForGrowthCorrected,
} from "../../src/Server/ServerHelpers";
import { calculateGrowMoney, calculateServerGrowth, calculateServerGrowthLog } from "../../src/Server/formulas/grow";
import { Settings } from "../../src/Settings/Settings";
import { CreateProgramWork } from "../../src/Work/CreateProgramWork";
import { CrimeWork } from "../../src/Work/CrimeWork";
import { calculateCompanyWorkStats } from "../../src/Work/Formulas";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { getNS, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

function makeServer(overrides: Partial<Server> = {}): Server {
  const server = new Server({
    hostname: "pr2-target",
    adminRights: true,
    requiredHackingSkill: 10,
    hackDifficulty: 20,
    serverGrowth: 50,
    moneyAvailable: 100,
  });
  server.hasAdminRights = true;
  server.requiredHackingSkill = 10;
  server.hackDifficulty = 20;
  server.baseDifficulty = 20;
  server.minDifficulty = 1;
  server.serverGrowth = 50;
  server.moneyAvailable = 100;
  server.moneyMax = 1e6;
  Object.assign(server, overrides);
  return server;
}

function makePlayer(
  skills: Partial<PlayerObject["skills"]> = {},
  mults: Partial<PlayerObject["mults"]> = {},
): PlayerObject {
  const player = new PlayerObject();
  player.skills.hacking = 100;
  player.skills.intelligence = 0;
  Object.assign(player.skills, skills);
  Object.assign(player.mults, mults);
  return player;
}

describe("PR #2 Zero-NaN & Zero-Deadlock Formula/Work/Hacknet Regression Suite", () => {
  let savedSettings: typeof Settings | null = null;

  beforeAll(() => {
    savedSettings = structuredClone(Settings);
    initGameEnvironment();
  });

  beforeEach(() => {
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    replaceCurrentNodeMults(new BitNodeMultipliers());
    setupBasicTestingEnvironment();
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
    replaceCurrentNodeMults(new BitNodeMultipliers());
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
  });

  describe("1. ULP Infinite-Loop & Negative-k Immunity (ServerHelpers)", () => {
    test("numCycleForGrowthCorrected terminates rapidly (<100ms) when root x > 2^53 (ULP > 1)", () => {
      replaceCurrentNodeMults(new BitNodeMultipliers({ ServerGrowthRate: 1e-12 }));
      const server = makeServer({
        serverGrowth: 1,
        hackDifficulty: 100,
        moneyMax: 1e20,
        moneyAvailable: 0,
      });
      const player = makePlayer({ hacking: 100 }, { hacking_grow: 1e-6 });

      const start = performance.now();
      const threads = numCycleForGrowthCorrected(server, 1e20, 0, 1, player);
      const elapsedMs = performance.now() - start;

      expect(elapsedMs).toBeLessThan(100);
      expect(Number.isFinite(threads)).toBe(true);
      expect(threads).toBeGreaterThan(2 ** 53);
    });

    test("numCycleForGrowthCorrected handles denom === Infinity (1e307->1e308) and underflowed guess (huge k) returning 1", () => {
      // Case A: startMoney = 1e307, targetMoney = 1e308, large k where 1 + ox * k === Infinity -> returns 1
      const hugeMoneyServer = makeServer({
        serverGrowth: 100,
        hackDifficulty: 1,
        moneyMax: 1e308,
        moneyAvailable: 1e307,
      });
      const highGrowPlayer = makePlayer({ hacking: 100 }, { hacking_grow: 1e4 });
      expect(numCycleForGrowthCorrected(hugeMoneyServer, 1e308, 1e307, 1, highGrowPlayer)).toBe(1);

      // Case B: genuine IEEE-754 underflow where guess === 0 (9.93e-325 -> 0) and subnormal MIN_VALUE -> returns 1
      const underflowServer = makeServer({
        serverGrowth: 4e4,
        hackDifficulty: 1,
        moneyMax: 1,
        moneyAvailable: 0,
      });
      const extremeGrowPlayer = makePlayer({ hacking: 100 }, { hacking_grow: 1e308 });
      expect(numCycleForGrowthCorrected(underflowServer, 0.1, 0.1 - 2 ** -56, 1, extremeGrowPlayer)).toBe(1);
      expect(numCycleForGrowthCorrected(underflowServer, Number.MIN_VALUE, 0, 1, extremeGrowPlayer)).toBe(1);
    });

    test("numCycleForGrowthCorrected & numCycleForGrowth handle zero/negative serverGrowth, k <= 0, and NaN inputs", () => {
      const player = makePlayer();

      const zeroGrowth = makeServer({ serverGrowth: 0, moneyMax: 1e6 });
      const negGrowth = makeServer({ serverGrowth: -10, moneyMax: 1e6 });
      const nanGrowth = makeServer({ serverGrowth: Number.NaN, moneyMax: 1e6 });
      for (const badServer of [zeroGrowth, negGrowth, nanGrowth]) {
        expect(numCycleForGrowthCorrected(badServer, 1000, 100, 1, player)).toBe(Infinity);
        expect(numCycleForGrowth(badServer, 2, 1)).toBe(Infinity);
      }

      const normal = makeServer({ serverGrowth: 50, moneyMax: 1e6 });
      // NaN targetMoney / startMoney / moneyMax -> Infinity (no hang, no NaN)
      expect(numCycleForGrowthCorrected(normal, Number.NaN, 100, 1, player)).toBe(Infinity);
      expect(numCycleForGrowthCorrected(normal, 1000, Number.NaN, 1, player)).toBe(Infinity);
      expect(numCycleForGrowth(normal, Number.NaN, 1)).toBe(0);
      expect(numCycleForGrowth(normal, 0.5, 1)).toBe(0);
      expect(numCycleForGrowth(normal, Infinity, 1)).toBe(Infinity);

      // k <= 0 (hacking_grow = 0 or negative) returns additive ceiling without hanging
      const zeroMultPlayer = makePlayer({ hacking: 100 }, { hacking_grow: 0 });
      const negMultPlayer = makePlayer({ hacking: 100 }, { hacking_grow: -2 });
      expect(numCycleForGrowthCorrected(normal, 500, 100, 1, zeroMultPlayer)).toBe(400);
      expect(numCycleForGrowthCorrected(normal, 500, 100, 1, negMultPlayer)).toBe(400);
      expect(numCycleForGrowth(normal, 2, 1)).toBeGreaterThan(0);

      // Negative/zero cores (including mockServer().cpuCores === 0) clamp safely via getCoreBonus
      Player.getHomeComputer().pushProgram(CompletedProgramName.formulas);
      const ns = getNS();
      const mockSrv = ns.formulas.mockServer();
      expect(mockSrv.cpuCores).toBe(0);
      expect(getCoreBonus(mockSrv.cpuCores)).toBe(1);
      expect(getCoreBonus(-15)).toBe(1);
      expect(getCoreBonus(-100)).toBe(1);
      expect(getCoreBonus(Number.NaN)).toBe(1);
      expect(getCoreBonus(Infinity)).toBe(1);

      expect(numCycleForGrowthCorrected(normal, 1e5, 100, -20, player)).toBe(
        numCycleForGrowthCorrected(normal, 1e5, 100, 1, player),
      );

      // getWeakenEffect guards negative/zero/NaN threads and invalid cores
      expect(getWeakenEffect(-10, 1)).toBe(0);
      expect(getWeakenEffect(0, 1)).toBe(0);
      expect(getWeakenEffect(Number.NaN, 1)).toBe(0);
      expect(getWeakenEffect(Infinity, 1)).toBe(0);
      expect(getWeakenEffect(10, -20)).toBe(getWeakenEffect(10, 1));
    });
  });

  describe("2. Hacking, Intelligence & NetscriptHelpers NaN / Div-by-Zero Immunity", () => {
    test("calculatePercentMoneyHacked returns 0 (never NaN or 1) for mockPlayer(), mockServer(), negative, Infinity, and NaN inputs", () => {
      Player.getHomeComputer().pushProgram(CompletedProgramName.formulas);
      const ns = getNS();
      const mockPlr = ns.formulas.mockPlayer();
      const mockSrv = ns.formulas.mockServer();
      const n00dles = GetServerOrThrow("n00dles");

      // Canonical repro: mockPlayer() (hacking = 0) on n00dles (req = 1) -> previously 0/0 = NaN
      expect(calculatePercentMoneyHacked(n00dles, mockPlr)).toBe(0);
      expect(ns.formulas.hacking.hackPercent(n00dles, mockPlr)).toBe(0);

      // Canonical repro: mockPlayer() on mockServer() (req = 0) -> previously +Infinity -> clamped to 1
      expect(calculatePercentMoneyHacked(mockSrv, mockPlr)).toBe(0);
      expect(ns.formulas.hacking.hackPercent(mockSrv, mockPlr)).toBe(0);

      // Negative hacking (previously sign-flipped to +1.9x!), Infinity hacking, NaN hackDifficulty
      expect(calculatePercentMoneyHacked(makeServer({ requiredHackingSkill: 10 }), makePlayer({ hacking: -10 }))).toBe(
        0,
      );
      expect(
        calculatePercentMoneyHacked(makeServer({ requiredHackingSkill: 10 }), makePlayer({ hacking: Infinity })),
      ).toBe(0);
      expect(calculatePercentMoneyHacked(makeServer({ hackDifficulty: Number.NaN }), makePlayer())).toBe(0);
      expect(calculatePercentMoneyHacked(makeServer({ requiredHackingSkill: Number.NaN }), makePlayer())).toBe(0);
      expect(calculatePercentMoneyHacked(makeServer(), makePlayer({}, { hacking_money: Number.NaN }))).toBe(0);
    });

    test("calculateHackingChance returns finite value in [0, 1] without throwing clampNumber NaN on dev branch", () => {
      const undefinedSkillsPlayer: IPerson = {
        ...makePlayer(),
        skills: {} as PlayerObject["skills"],
      };
      const cases: [IServer, IPerson][] = [
        [makeServer({ hackDifficulty: Number.NaN }), makePlayer()],
        [makeServer({ requiredHackingSkill: Number.NaN }), makePlayer()],
        [makeServer(), makePlayer({ hacking: Number.NaN })],
        [makeServer(), undefinedSkillsPlayer],
        [makeServer(), makePlayer({ intelligence: -5 })],
        [makeServer(), makePlayer({ intelligence: Number.NaN })],
        [makeServer(), makePlayer({}, { hacking_chance: Number.NaN })],
      ];

      for (const [server, person] of cases) {
        let chance = -1;
        expect(() => {
          chance = calculateHackingChance(server, person);
        }).not.toThrow();
        expect(Number.isFinite(chance)).toBe(true);
        expect(chance).toBeGreaterThanOrEqual(0);
        expect(chance).toBeLessThanOrEqual(1);
      }
      expect(calculateHackingChance(makeServer(), undefinedSkillsPlayer)).toBe(0);

      // Direct calculateIntelligenceBonus safety
      expect(calculateIntelligenceBonus(-5, 1)).toBe(1);
      expect(calculateIntelligenceBonus(Number.NaN, 1)).toBe(1);
      expect(calculateIntelligenceBonus(Infinity, 1)).toBe(1);
      expect(calculateIntelligenceBonus(100, -1)).toBe(1);
      expect(calculateIntelligenceBonus(100, Number.NaN)).toBe(1);
    });

    test("calculateHackingTime / GrowTime / WeakenTime return Infinity (never NaN or negative) on pathological inputs", () => {
      const cases: [IServer, IPerson][] = [
        [makeServer({ hackDifficulty: Number.NaN }), makePlayer()],
        [makeServer({ requiredHackingSkill: Number.NaN }), makePlayer()],
        [makeServer(), makePlayer({ hacking: -50 })],
        [makeServer(), makePlayer({ hacking: -100 })],
        [makeServer(), makePlayer({ hacking: Number.NaN })],
        [makeServer(), makePlayer({}, { hacking_speed: 0 })],
        [makeServer(), makePlayer({}, { hacking_speed: -1 })],
        [makeServer(), makePlayer({}, { hacking_speed: Number.NaN })],
        [makeServer({ hackDifficulty: -100, requiredHackingSkill: 10 }), makePlayer()],
      ];

      for (const [server, person] of cases) {
        expect(calculateHackingTime(server, person)).toBe(Infinity);
        expect(calculateGrowTime(server, person)).toBe(Infinity);
        expect(calculateWeakenTime(server, person)).toBe(Infinity);
      }

      // Negative intelligence falls back to bonus = 1 so time remains strictly positive & finite
      const negIntTime = calculateHackingTime(makeServer(), makePlayer({ intelligence: -5 }));
      expect(Number.isFinite(negIntTime)).toBe(true);
      expect(negIntTime).toBeGreaterThan(0);
      expect(calculateGrowTime(makeServer(), makePlayer({ intelligence: -5 }))).toBe(3.2 * negIntTime);
      expect(calculateWeakenTime(makeServer(), makePlayer({ intelligence: -5 }))).toBe(4 * negIntTime);
    });

    test("calculateHackingExpGain returns 0 for negative/NaN baseDifficulty or invalid mults", () => {
      expect(calculateHackingExpGain(makeServer({ baseDifficulty: -20 }), makePlayer())).toBe(0);
      expect(calculateHackingExpGain(makeServer({ baseDifficulty: 0 }), makePlayer())).toBe(0);
      expect(calculateHackingExpGain(makeServer({ baseDifficulty: Number.NaN }), makePlayer())).toBe(0);
      expect(calculateHackingExpGain(makeServer(), makePlayer({}, { hacking_exp: Number.NaN }))).toBe(0);
      expect(calculateHackingExpGain(makeServer(), makePlayer({}, { hacking_exp: -1 }))).toBe(0);
    });

    test("helpers.person (via ns.formulas.hacking.hackChance) rejects person object missing skills", () => {
      Player.getHomeComputer().pushProgram(CompletedProgramName.formulas);
      const ns = getNS();
      const target = GetServerOrThrow("n00dles");
      const missingSkills = {
        hp: { current: 10, max: 10 },
        exp: { hacking: 0, strength: 0, defense: 0, dexterity: 0, agility: 0, charisma: 0, intelligence: 0 },
        mults: makePlayer().mults,
        city: "Sector-12",
      } as unknown as IPerson;

      expect(() => ns.formulas.hacking.hackChance(target, missingSkills)).toThrow();
    });
  });

  describe("3. Grow NaN -> moneyMax Exploit & Negative Threads Immunity (grow.ts)", () => {
    test("calculateGrowMoney ignores negative threads and never subtracts money", () => {
      const server = makeServer({ moneyAvailable: 100, moneyMax: 1e6 });
      const player = makePlayer();

      expect(calculateGrowMoney(server, -500, player, 1)).toBe(100);
      expect(calculateGrowMoney(server, -50, player, 1)).toBe(100);
      expect(calculateGrowMoney(server, 0, player, 1)).toBe(100);
    });

    test("calculateGrowMoney preserves moneyAvailable (never grants moneyMax) on NaN threads or NaN hackDifficulty", () => {
      const player = makePlayer();

      const s1 = makeServer({ moneyAvailable: 100, moneyMax: 1e6 });
      expect(calculateGrowMoney(s1, Number.NaN, player, 1)).toBe(100);

      const s2 = makeServer({ hackDifficulty: Number.NaN, moneyAvailable: 100, moneyMax: 1e6 });
      expect(calculateGrowMoney(s2, 1, player, 1)).toBe(101);
      expect(calculateGrowMoney(s2, 0, player, 1)).toBe(100);
      expect(calculateGrowMoney(s2, Number.NaN, player, 1)).toBe(100);

      // hackDifficulty = -Infinity yields log 0 / growth 1 (not ServerMaxGrowthLog) and undefined threads never leaks NaN
      const sNegInf = makeServer({ hackDifficulty: -Infinity, moneyAvailable: 100, moneyMax: 1e6 });
      expect(calculateServerGrowthLog(sNegInf, 10, player, 1)).toBe(0);
      expect(calculateServerGrowth(sNegInf, 10, player, 1)).toBe(1);
      expect(calculateGrowMoney(sNegInf, 10, player, 1)).toBe(110);

      const undefinedThreads = undefined as unknown as number;
      expect(calculateServerGrowthLog(s1, undefinedThreads, player, 1)).toBe(0);
      expect(calculateServerGrowth(s1, undefinedThreads, player, 1)).toBe(1);
      expect(calculateGrowMoney(s1, undefinedThreads, player, 1)).toBe(100);
    });

    test("calculateServerGrowthLog and calculateServerGrowth never produce NaN or negative log for serverGrowth > 0", () => {
      const player = makePlayer();
      const cases: [Server, number, number][] = [
        [makeServer({ hackDifficulty: -0.01 }), 10, 1],
        [makeServer({ hackDifficulty: -0.03 }), 0, 1],
        [makeServer({ hackDifficulty: 0 }), 10, 1],
        [makeServer({ hackDifficulty: Number.NaN }), 10, 1],
        [makeServer(), Number.NaN, 1],
        [makeServer(), -100, 1],
        [makeServer(), 10, -20],
        [makeServer(), 10, 0],
        [makeServer(), 10, Number.NaN],
      ];

      for (const [server, threads, cores] of cases) {
        const log = calculateServerGrowthLog(server, threads, player, cores);
        const growth = calculateServerGrowth(server, threads, player, cores);
        expect(Number.isFinite(log)).toBe(true);
        expect(log).toBeGreaterThanOrEqual(0);
        expect(Number.isFinite(growth)).toBe(true);
        expect(growth).toBeGreaterThanOrEqual(1);
      }
    });
  });

  describe("4. Server.changeMaximumMoney Div-by-Zero & Sign Inversion Immunity (Server.ts)", () => {
    test("softCap boundary at 10e12 + 1 and 10e12 + 0.5 grows cleanly without Infinity or sign inversion", () => {
      const sDivZero = makeServer({ moneyMax: 10e12 + 1 });
      sDivZero.changeMaximumMoney(1.05);
      expect(Number.isFinite(sDivZero.moneyMax)).toBe(true);
      expect(sDivZero.moneyMax).toBeGreaterThan(10e12 + 1);

      const sSignInvert = makeServer({ moneyMax: 10e12 + 0.5 });
      sSignInvert.changeMaximumMoney(1.05);
      expect(Number.isFinite(sSignInvert.moneyMax)).toBe(true);
      expect(sSignInvert.moneyMax).toBeGreaterThan(10e12 + 0.5);
    });

    test("invalid multipliers (NaN, Infinity, 0, negative) leave moneyMax unchanged", () => {
      const server = makeServer({ moneyMax: 5e9 });
      for (const badMult of [Number.NaN, Infinity, -Infinity, 0, -1, -0.5]) {
        server.changeMaximumMoney(badMult);
        expect(server.moneyMax).toBe(5e9);
      }
    });
  });

  describe("5. Hacknet DoS Hang & HashManager Safety (Hacknet/*)", () => {
    test("calculateHashGainRate and calculateMoneyGainRate handle maxRam <= 0, ramUsed > maxRam, negative ramUsed, and NaN", () => {
      expect(calculateHashGainRate(1, 0, 0, 1, 1)).toBe(0);
      expect(calculateHashGainRate(1, 64, 32, 1, 1)).toBe(0);
      expect(calculateHashGainRate(1, -10, 32, 1, 1)).toBe(calculateHashGainRate(1, 0, 32, 1, 1));
      expect(calculateHashGainRate(Number.NaN, 0, 32, 1, 1)).toBe(0);
      expect(calculateHashGainRate(1, 0, -8, 1, 1)).toBe(0);

      expect(calculateMoneyGainRate(0, 1, 1, 1)).toBe(0);
      expect(calculateMoneyGainRate(1, 0, 1, 1)).toBe(0);
      expect(calculateMoneyGainRate(Number.NaN, 1, 1, 1)).toBe(0);
      expect(calculateMoneyGainRate(1, 1, 1, -1)).toBe(0);
    });

    test("upgrade cost formulas return Infinity in <50ms for negative-start / huge-level DoS inputs", () => {
      const start = performance.now();

      // Hacknet Nodes
      expect(calculateNodeLevelUpgradeCost(-1e9, 1e9, 1)).toBe(Infinity);
      expect(calculateNodeRamUpgradeCost(0, 10, 1)).toBe(Infinity);
      expect(calculateNodeCoreUpgradeCost(-1e9, 1e9, 1)).toBe(Infinity);
      expect(calculateNodeCost(Number.NaN, 1)).toBe(Infinity);
      expect(calculateNodeCost(1, -1)).toBe(Infinity);

      // Hacknet Servers
      expect(calculateServerLevelUpgradeCost(-1e9, 1e9, 1)).toBe(Infinity);
      expect(calculateServerRamUpgradeCost(0, 10, 1)).toBe(Infinity);
      expect(calculateServerCoreUpgradeCost(-1e9, 1e9, 1)).toBe(Infinity);
      expect(calculateCacheUpgradeCost(-1e9, 1e9)).toBe(Infinity);
      expect(calculateServerCost(Number.NaN, 1)).toBe(Infinity);
      expect(calculateServerCost(1, -1)).toBe(Infinity);

      const elapsedMs = performance.now() - start;
      expect(elapsedMs).toBeLessThan(50);
    });

    test("HashManager guards invalid refundUpgrade, storeHashes(NaN/Infinity/-1), and self-heals corrupted hashes", () => {
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        const hm = new HashManager();
        hm.updateCapacity(1000);
        hm.hashes = 500;
        const sellUpgrade: HacknetServerHashUpgrade = "Sell for Money";
        const buyRes = hm.upgrade(sellUpgrade, 1);
        expect(buyRes.success).toBe(true);
        const levelAfterBuy = hm.upgrades[sellUpgrade];
        const hashesAfterBuy = hm.hashes;

        // Invalid refunds must NOT mutate upgrades or hashes
        hm.refundUpgrade("NonExistentUpgrade" as HacknetServerHashUpgrade, 1);
        hm.refundUpgrade(sellUpgrade, 0);
        hm.refundUpgrade(sellUpgrade, -2);
        hm.refundUpgrade(sellUpgrade, Number.NaN);
        hm.refundUpgrade(sellUpgrade, Infinity);
        hm.refundUpgrade(sellUpgrade, levelAfterBuy + 5);

        expect(hm.upgrades[sellUpgrade]).toBe(levelAfterBuy);
        expect(hm.hashes).toBe(hashesAfterBuy);

        // storeHashes guards NaN, negative, and Infinity cleanly
        expect(hm.storeHashes(Number.NaN)).toBe(0);
        expect(hm.storeHashes(-50)).toBe(0);
        expect(hm.storeHashes(Infinity)).toBe(0);
        expect(hm.hashes).toBe(hashesAfterBuy);

        // Overflow (MAX_VALUE + MAX_VALUE === Infinity) caps cleanly at capacity with finite return
        hm.hashes = Number.MAX_VALUE;
        const overflowWasted = hm.storeHashes(Number.MAX_VALUE);
        expect(Number.isFinite(overflowWasted)).toBe(true);
        expect(hm.hashes).toBe(hm.capacity);

        // Self-heal corrupted hashes = NaN
        hm.hashes = Number.NaN;
        expect(hm.storeHashes(25)).toBe(0);
        expect(hm.hashes).toBe(25);

        // Self-heal corrupted capacity = NaN to 0
        hm.capacity = Number.NaN;
        expect(hm.storeHashes(10)).toBe(35);
        expect(hm.capacity).toBe(0);
        expect(hm.hashes).toBe(0);
        hm.updateCapacity(1000);
        hm.hashes = 25;

        // Valid refund restores hashes and decrements level
        hm.refundUpgrade(sellUpgrade, 1);
        expect(hm.upgrades[sellUpgrade]).toBe(levelAfterBuy - 1);
        expect(Number.isFinite(hm.hashes)).toBe(true);
        expect(hm.hashes).toBeGreaterThan(25);
        expect(errSpy).toHaveBeenCalled();
      } finally {
        errSpy.mockRestore();
      }
    });

    test("HacknetNode.upgradeRam caps cleanly & purchaseRamUpgrade terminates without recursion on non-power-of-2 ram", () => {
      const node = new HacknetNode("hacknet-node-0", 1);

      // NaN / <= 0 / Infinity ignored
      node.upgradeRam(Number.NaN, 1);
      node.upgradeRam(-5, 1);
      node.upgradeRam(0, 1);
      node.upgradeRam(Infinity, 1);
      expect(node.ram).toBe(1);

      // Huge upgrade caps cleanly at HacknetNodeConstants.MaxRam
      node.upgradeRam(20, 1);
      expect(node.ram).toBe(HacknetNodeConstants.MaxRam);

      // process(NaN / -5) returns 0 without corrupting stats
      expect(node.process(Number.NaN)).toBe(0);
      expect(node.process(-10)).toBe(0);
      expect(Number.isFinite(node.totalMoneyGenerated)).toBe(true);

      // Non-power-of-2 ram where pre-PR #2 Math.round(MaxRam / ram) = 2 -> infinite recursion:
      // HacknetNode: ram = 40 (MaxRam=64 -> round(64/40)=2, 40*2=80>64)
      Player.money = 1e15;
      const weirdNode = new HacknetNode("hacknet-node-weird", 1);
      weirdNode.ram = 40;
      expect(purchaseRamUpgrade(weirdNode, 5)).toBe(false);
      expect(weirdNode.ram).toBe(40);

      // HacknetServer twin: maxRam = 5000 (MaxRam=8192 -> round(8192/5000)=2 -> 10000>8192)
      const weirdServer = new HacknetServer({ hostname: "hacknet-server-weird" });
      weirdServer.maxRam = 5_000;
      expect(purchaseRamUpgrade(weirdServer, 5)).toBe(false);
      expect(weirdServer.maxRam).toBe(5_000);

      // Zero / NaN ram terminates immediately with false
      weirdNode.ram = 0;
      expect(purchaseRamUpgrade(weirdNode, 2)).toBe(false);
      weirdNode.ram = Number.NaN;
      expect(purchaseRamUpgrade(weirdNode, 2)).toBe(false);
    });

    test("HacknetServer guards process, upgrades, and corrupted Infinity hashRate cleanly", () => {
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        const hs = new HacknetServer({ hostname: "hacknet-server-0" });
        hs.updateHashRate(1);

        // process(NaN / -5 / Infinity) returns 0 without corrupting stats
        expect(hs.process(Number.NaN)).toBe(0);
        expect(hs.process(-5)).toBe(0);
        expect(hs.process(Infinity)).toBe(0);
        expect(hs.totalHashesGenerated).toBe(0);
        expect(hs.onlineTimeSeconds).toBe(0);

        // Upgrades ignore NaN / <= 0 / Infinity without corrupting stats
        for (const bad of [Number.NaN, 0, -3, Infinity, -Infinity]) {
          hs.upgradeLevel(bad, 1);
          expect(hs.upgradeRam(bad, 1)).toBe(false);
          hs.upgradeCore(bad, 1);
          hs.upgradeCache(bad);
        }
        expect(hs.level).toBe(1);
        expect(hs.maxRam).toBe(1);
        expect(hs.cores).toBe(1);
        expect(hs.cache).toBe(1);

        // Huge valid upgrades cap cleanly at HacknetServerConstants.Max*
        hs.upgradeLevel(1e6, 1);
        expect(hs.upgradeRam(50, 1)).toBe(true);
        hs.upgradeCore(1e6, 1);
        hs.upgradeCache(1e6);
        expect(hs.level).toBe(HacknetServerConstants.MaxLevel);
        expect(hs.maxRam).toBe(HacknetServerConstants.MaxRam);
        expect(hs.cores).toBe(HacknetServerConstants.MaxCores);
        expect(hs.cache).toBe(HacknetServerConstants.MaxCache);

        // updateHashRate clamps overflowed Infinity hashRate back to 0 (strictly finite)
        replaceCurrentNodeMults(new BitNodeMultipliers({ HacknetNodeMoney: Number.MAX_VALUE }));
        hs.updateHashRate(1e300);
        expect(Number.isFinite(hs.hashRate)).toBe(true);
        expect(hs.hashRate).toBe(0);

        // Corrupted hashRate = Infinity during process() returns 0 and keeps totalHashesGenerated finite
        hs.hashRate = Infinity;
        expect(hs.process(5)).toBe(0);
        expect(Number.isFinite(hs.totalHashesGenerated)).toBe(true);
        expect(errSpy).toHaveBeenCalled();
      } finally {
        errSpy.mockRestore();
      }
    });
  });

  describe("6. Work, Reputation & Sleeve Infinite-Loop / Negative Favor Immunity", () => {
    test("CrimeWork with unknown crimeType (time === 0) and invalid cycles terminates cleanly without hanging", () => {
      const badCrimeWork = new CrimeWork({
        crimeType: "NonExistentCrime" as CrimeType,
        singularity: true,
      });

      const start = performance.now();
      expect(badCrimeWork.process(1000)).toBe(false);
      expect(badCrimeWork.process(Number.NaN)).toBe(false);
      expect(badCrimeWork.process(-50)).toBe(false);
      const elapsedMs = performance.now() - start;

      expect(elapsedMs).toBeLessThan(50);

      // Corrupted unitCompleted = NaN heals cleanly on valid crime
      const validCrime = new CrimeWork({ crimeType: CrimeType.shoplift, singularity: true });
      validCrime.unitCompleted = Number.NaN;
      expect(validCrime.process(5)).toBe(false);
      expect(Number.isFinite(validCrime.unitCompleted)).toBe(true);
    });

    test("CreateProgramWork with missing reqLvl / unitNeeded === 0 produces finite progress and valid incomplete filename", () => {
      const unknownProgramWork = new CreateProgramWork({
        programName: "NonExistent.exe" as CompletedProgramName,
        singularity: true,
      });

      expect(unknownProgramWork.unitNeeded()).toBe(0);
      expect(unknownProgramWork.process(10)).toBe(true);
      expect(Number.isFinite(unknownProgramWork.unitRate)).toBe(true);
      expect(Number.isFinite(unknownProgramWork.unitCompleted)).toBe(true);

      // Cancelled finish with unitNeeded === 0 must clamp percentage cleanly (no NaN% or Infinity%)
      unknownProgramWork.finish(true, true);
      const savedPrograms = Player.getHomeComputer().programs;
      expect(savedPrograms.some((p) => p.includes("NaN") || p.includes("Infinity"))).toBe(false);
      expect(savedPrograms.some((p) => p === "NonExistent.exe-0.00%-INC")).toBe(true);
    });

    test("company and faction work formulas clamp favor = -200 and NaN to non-negative salary and rep", () => {
      Player.sourceFiles.set(11, 3);
      const player = makePlayer({
        hacking: 500,
        charisma: 300,
        strength: 200,
        defense: 200,
        dexterity: 200,
        agility: 200,
      });
      const company = Companies[CompanyName.ECorp];
      const position = CompanyPositions[JobName.software0];

      const negFavorStats = calculateCompanyWorkStats(player, company, position, -200);
      expect(Number.isFinite(negFavorStats.money)).toBe(true);
      expect(negFavorStats.money).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(negFavorStats.reputation)).toBe(true);
      expect(negFavorStats.reputation).toBeGreaterThanOrEqual(0);

      const nanFavorStats = calculateCompanyWorkStats(player, company, position, Number.NaN);
      expect(Number.isFinite(nanFavorStats.money)).toBe(true);
      expect(nanFavorStats.money).toBeGreaterThan(0);
      expect(Number.isFinite(nanFavorStats.reputation)).toBe(true);
      expect(nanFavorStats.reputation).toBeGreaterThan(0);

      for (const favor of [-200, -100, Number.NaN]) {
        const hackRep = getHackingWorkRepGain(player, favor);
        const secRep = getFactionSecurityWorkRepGain(player, favor);
        const fieldRep = getFactionFieldWorkRepGain(player, favor);

        expect(Number.isFinite(hackRep)).toBe(true);
        expect(hackRep).toBeGreaterThanOrEqual(0);
        expect(Number.isFinite(secRep)).toBe(true);
        expect(secRep).toBeGreaterThanOrEqual(0);
        expect(Number.isFinite(fieldRep)).toBe(true);
        expect(fieldRep).toBeGreaterThanOrEqual(0);
      }
    });

    test("SleeveCrimeWork, SleeveBladeburnerWork, and SleeveInfiltrateWork handle multi-cycle bursts and corrupted inputs safely", () => {
      const sleeve = new Sleeve();
      sleeve.shock = 0;
      sleeve.sync = 100;

      // 1. SleeveCrimeWork: unknown crimeType terminates immediately; valid burst stays finite
      const badSleeveCrime = new SleeveCrimeWork("NonExistentCrime" as CrimeType);
      badSleeveCrime.process(sleeve, 500);
      expect(badSleeveCrime.tasksCompleted).toBe(0);

      const goodSleeveCrime = new SleeveCrimeWork(CrimeType.shoplift);
      goodSleeveCrime.cyclesWorked = Number.NaN;
      goodSleeveCrime.process(sleeve, Number.NaN);
      goodSleeveCrime.process(sleeve, -10);
      goodSleeveCrime.process(sleeve, 100); // Shoplift = 2s = 10 cycles -> 10 completions
      expect(goodSleeveCrime.tasksCompleted).toBe(10);
      expect(Number.isFinite(goodSleeveCrime.cyclesWorked)).toBe(true);
      expect(goodSleeveCrime.cyclesWorked).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(sleeve.exp.dexterity)).toBe(true);

      // 2. SleeveBladeburnerWork: multi-cycle burst with active Bladeburner stays finite & non-negative
      Player.startBladeburner();
      const bbWork = new SleeveBladeburnerWork({
        actionId: {
          type: BladeburnerActionType.General,
          name: BladeburnerGeneralActionName.Training,
        },
      });
      bbWork.cyclesWorked = Number.NaN;
      bbWork.process(sleeve, Number.NaN);
      bbWork.process(sleeve, -5);
      bbWork.process(sleeve, 600); // 120s -> multiple 30s Training completions
      expect(bbWork.tasksCompleted).toBeGreaterThan(0);
      expect(Number.isFinite(bbWork.cyclesWorked)).toBe(true);
      expect(bbWork.cyclesWorked).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(sleeve.exp.strength)).toBe(true);

      // 3. SleeveInfiltrateWork: multi-cycle burst completes all 3 cycles (not single-if) & stays finite
      const bb = Player.bladeburner;
      if (!bb) {
        throw new Error("Expected Bladeburner to be initialized");
      }
      const infilSpy = jest.spyOn(bb, "infiltrateSynthoidCommunities");
      try {
        const infilWork = new SleeveInfiltrateWork();
        infilWork.cyclesWorked = Number.NaN;
        infilWork.process(sleeve, Number.NaN);
        infilWork.process(sleeve, -5);
        infilWork.process(sleeve, 900); // 180s -> 3x 60s Infiltrate completions
        expect(infilSpy).toHaveBeenCalledTimes(3);
        expect(infilWork.cyclesWorked).toBe(0);
      } finally {
        infilSpy.mockRestore();
      }
    });
  });
});
