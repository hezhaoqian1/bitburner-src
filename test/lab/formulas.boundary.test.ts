import type { Person as IPerson, Server as IServer } from "@nsdefs";
import { BitNodeMultipliers, replaceCurrentNodeMults } from "../../src/BitNode/BitNodeMultipliers";
import {
  calculateGrowTime,
  calculateHackingChance,
  calculateHackingExpGain,
  calculateHackingTime,
  calculatePercentMoneyHacked,
  calculateWeakenTime,
} from "../../src/Hacking";
import { PlayerObject } from "../../src/PersonObjects/Player/PlayerObject";
import { DarknetServer } from "../../src/Server/DarknetServer";
import { Server } from "../../src/Server/Server";
import { ServerConstants } from "../../src/Server/data/Constants";
import { calculateGrowMoney, calculateServerGrowth, calculateServerGrowthLog } from "../../src/Server/formulas/grow";
import { getCoreBonus, getWeakenEffect, numCycleForGrowthCorrected } from "../../src/Server/ServerHelpers";

/** Deterministic Mulberry32 PRNG for reproducible property-based formula checks. */
function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface ServerSpec {
  hostname?: string;
  hasAdminRights?: boolean;
  requiredHackingSkill?: number;
  hackDifficulty?: number;
  baseDifficulty?: number;
  minDifficulty?: number;
  serverGrowth?: number;
  moneyAvailable?: number;
  moneyMax?: number;
}

interface PlayerSpec {
  hacking?: number;
  intelligence?: number;
  hackingChanceMult?: number;
  hackingExpMult?: number;
  hackingMoneyMult?: number;
  hackingSpeedMult?: number;
  hackingGrowMult?: number;
}

function makeServer(spec: ServerSpec = {}): Server {
  const server = new Server({
    hostname: spec.hostname ?? "lab-target",
    adminRights: spec.hasAdminRights ?? true,
    requiredHackingSkill: spec.requiredHackingSkill ?? 50,
    hackDifficulty: spec.hackDifficulty ?? 25,
    serverGrowth: spec.serverGrowth ?? 50,
    moneyAvailable: 1000,
  });
  server.hasAdminRights = spec.hasAdminRights ?? true;
  server.requiredHackingSkill = spec.requiredHackingSkill ?? 50;
  server.hackDifficulty = spec.hackDifficulty ?? 25;
  server.baseDifficulty = spec.baseDifficulty ?? server.hackDifficulty;
  server.minDifficulty = spec.minDifficulty ?? Math.min(server.hackDifficulty, 10);
  server.serverGrowth = spec.serverGrowth ?? 50;
  server.moneyMax = spec.moneyMax ?? 1e9;
  server.moneyAvailable = spec.moneyAvailable ?? 5e8;
  return server;
}

function makePlayer(spec: PlayerSpec = {}): PlayerObject {
  const player = new PlayerObject();
  player.skills.hacking = spec.hacking ?? 100;
  player.skills.intelligence = spec.intelligence ?? 0;
  player.mults.hacking_chance = spec.hackingChanceMult ?? 1;
  player.mults.hacking_exp = spec.hackingExpMult ?? 1;
  player.mults.hacking_money = spec.hackingMoneyMult ?? 1;
  player.mults.hacking_speed = spec.hackingSpeedMult ?? 1;
  player.mults.hacking_grow = spec.hackingGrowMult ?? 1;
  return player;
}

describe("Hacking, Growth & Weaken Formula Invariants and Boundaries", () => {
  afterEach(() => {
    replaceCurrentNodeMults(new BitNodeMultipliers());
  });

  describe("Exact ratio & range invariants across valid operational grid", () => {
    const skills = [1, 10, 100, 1000, 1e5, 1e7];
    const difficulties = [1, 5, 10, 25, 50, 80, 99, 100];
    const reqSkills = [1, 25, 250, 1500];
    const nodeMultValues = [0.05, 0.5, 1, 2.5, 10];

    test("hacking chance, percent stolen, exp gain, and time ratios satisfy exact bounds", () => {
      for (const multVal of nodeMultValues) {
        replaceCurrentNodeMults(
          new BitNodeMultipliers({
            HackExpGain: multVal,
            ScriptHackMoney: multVal,
            HackingSpeedMultiplier: multVal,
            ServerGrowthRate: multVal,
          }),
        );

        for (const req of reqSkills) {
          for (const diff of difficulties) {
            const server = makeServer({
              requiredHackingSkill: req,
              hackDifficulty: diff,
              baseDifficulty: diff,
              serverGrowth: 50,
              moneyAvailable: 1e6,
              moneyMax: 1e9,
            });

            for (const skill of skills) {
              const player = makePlayer({ hacking: skill, intelligence: 25 });

              const chance = calculateHackingChance(server, player);
              const exp = calculateHackingExpGain(server, player);
              const pct = calculatePercentMoneyHacked(server, player);
              const hackTime = calculateHackingTime(server, player);
              const growTime = calculateGrowTime(server, player);
              const weakenTime = calculateWeakenTime(server, player);

              expect(Number.isFinite(chance)).toBe(true);
              expect(chance).toBeGreaterThanOrEqual(0);
              expect(chance).toBeLessThanOrEqual(1);

              expect(Number.isFinite(pct)).toBe(true);
              expect(pct).toBeGreaterThanOrEqual(0);
              expect(pct).toBeLessThanOrEqual(1);

              expect(Number.isFinite(exp)).toBe(true);
              expect(exp).toBeGreaterThan(0);

              expect(Number.isFinite(hackTime)).toBe(true);
              expect(hackTime).toBeGreaterThan(0);
              expect(growTime).toBe(3.2 * hackTime);
              expect(weakenTime).toBe(4 * hackTime);
            }
          }
        }
      }
    });

    test("growth log, growth factor, and grow money satisfy exact algebraic relationships and bounds", () => {
      const threadsList = [0, 1, 2, 10, 100, 1000];
      const coresList = [1, 2, 4, 8, 16];

      for (const multVal of [0.05, 1, 10]) {
        replaceCurrentNodeMults(new BitNodeMultipliers({ ServerGrowthRate: multVal }));
        const player = makePlayer({ hackingGrowMult: 1.5 });

        for (const diff of [1, 8, 10, 50, 100]) {
          const server = makeServer({
            hackDifficulty: diff,
            serverGrowth: 75,
            moneyAvailable: 1e6,
            moneyMax: 1e15,
          });

          for (const cores of coresList) {
            const unitLog = calculateServerGrowthLog(server, 1, player, cores);
            expect(Number.isFinite(unitLog)).toBe(true);
            expect(unitLog).toBeGreaterThan(0);

            for (const threads of threadsList) {
              const growthLog = calculateServerGrowthLog(server, threads, player, cores);
              const growth = calculateServerGrowth(server, threads, player, cores);
              const grownMoney = calculateGrowMoney(server, threads, player, cores);

              expect(Number.isFinite(growthLog)).toBe(true);
              expect(growthLog).toBeGreaterThanOrEqual(0);
              expect(growthLog).toBeCloseTo(unitLog * threads, 10);

              expect(growth).toBe(Math.exp(growthLog));
              expect(growth).toBeGreaterThanOrEqual(1);

              expect(Number.isFinite(grownMoney)).toBe(true);
              expect(grownMoney).toBeGreaterThanOrEqual(server.moneyAvailable);
              expect(grownMoney).toBeLessThanOrEqual(server.moneyMax);

              if (threads === 0) {
                expect(growthLog).toBe(0);
                expect(growth).toBe(1);
                expect(grownMoney).toBe(server.moneyAvailable);
              }
            }
          }
        }
      }
    });
  });

  describe("Monotonicity invariants", () => {
    test("higher hacking skill monotonically increases chance and percent stolen, and decreases execution times", () => {
      const server = makeServer({ requiredHackingSkill: 100, hackDifficulty: 30 });
      const skills = [1, 50, 100, 150, 300, 1000, 10000, 1e6, 1e7];

      let prevChance = -1;
      let prevPct = -1;
      let prevHackTime = Infinity;
      let prevGrowTime = Infinity;
      let prevWeakenTime = Infinity;

      for (const skill of skills) {
        const player = makePlayer({ hacking: skill });
        const chance = calculateHackingChance(server, player);
        const pct = calculatePercentMoneyHacked(server, player);
        const hackTime = calculateHackingTime(server, player);
        const growTime = calculateGrowTime(server, player);
        const weakenTime = calculateWeakenTime(server, player);

        expect(chance).toBeGreaterThanOrEqual(prevChance);
        expect(pct).toBeGreaterThanOrEqual(prevPct);
        expect(hackTime).toBeLessThanOrEqual(prevHackTime);
        expect(growTime).toBeLessThanOrEqual(prevGrowTime);
        expect(weakenTime).toBeLessThanOrEqual(prevWeakenTime);

        prevChance = chance;
        prevPct = pct;
        prevHackTime = hackTime;
        prevGrowTime = growTime;
        prevWeakenTime = weakenTime;
      }
    });

    test("higher intelligence monotonically increases hacking chance and decreases execution times", () => {
      const server = makeServer({ requiredHackingSkill: 100, hackDifficulty: 40 });
      const intLevels = [0, 1, 10, 50, 200, 1000, 10000];

      let prevChance = -1;
      let prevHackTime = Infinity;

      for (const intelligence of intLevels) {
        const player = makePlayer({ hacking: 150, intelligence });
        const chance = calculateHackingChance(server, player);
        const hackTime = calculateHackingTime(server, player);

        expect(chance).toBeGreaterThanOrEqual(prevChance);
        expect(hackTime).toBeLessThanOrEqual(prevHackTime);

        prevChance = chance;
        prevHackTime = hackTime;
      }
    });

    test("higher hackDifficulty monotonically decreases chance, percent stolen, and growth, and increases time", () => {
      const player = makePlayer({ hacking: 500 });
      const difficulties = [1, 5, 8, 9, 10, 20, 35, 50, 75, 95, 99, 100];

      let prevChance = Infinity;
      let prevPct = Infinity;
      let prevHackTime = -1;
      let prevGrowthLog = Infinity;
      let prevGrowth = Infinity;
      let prevGrownMoney = Infinity;

      for (const diff of difficulties) {
        const server = makeServer({
          requiredHackingSkill: 100,
          hackDifficulty: diff,
          serverGrowth: 80,
          moneyAvailable: 1e6,
          moneyMax: 1e12,
        });

        const chance = calculateHackingChance(server, player);
        const pct = calculatePercentMoneyHacked(server, player);
        const hackTime = calculateHackingTime(server, player);
        const growthLog = calculateServerGrowthLog(server, 50, player, 2);
        const growth = calculateServerGrowth(server, 50, player, 2);
        const grownMoney = calculateGrowMoney(server, 50, player, 2);

        expect(chance).toBeLessThanOrEqual(prevChance);
        expect(pct).toBeLessThanOrEqual(prevPct);
        expect(hackTime).toBeGreaterThanOrEqual(prevHackTime);
        expect(growthLog).toBeLessThanOrEqual(prevGrowthLog);
        expect(growth).toBeLessThanOrEqual(prevGrowth);
        expect(grownMoney).toBeLessThanOrEqual(prevGrownMoney);

        prevChance = chance;
        prevPct = pct;
        prevHackTime = hackTime;
        prevGrowthLog = growthLog;
        prevGrowth = growth;
        prevGrownMoney = grownMoney;
      }
    });

    test("more threads and more cores monotonically increase growth and weaken effect", () => {
      const server = makeServer({
        hackDifficulty: 20,
        serverGrowth: 50,
        moneyAvailable: 1e5,
        moneyMax: 1e15,
      });
      const player = makePlayer({ hacking: 300 });

      const threadsList = [0, 1, 2, 5, 25, 100, 500, 2500];
      let prevLog = -1;
      let prevGrowth = 0;
      let prevMoney = -1;
      let prevWeaken = -1;

      for (const threads of threadsList) {
        const log = calculateServerGrowthLog(server, threads, player, 1);
        const growth = calculateServerGrowth(server, threads, player, 1);
        const money = calculateGrowMoney(server, threads, player, 1);
        const weaken = getWeakenEffect(threads, 1);

        expect(log).toBeGreaterThanOrEqual(prevLog);
        expect(growth).toBeGreaterThanOrEqual(prevGrowth);
        expect(money).toBeGreaterThanOrEqual(prevMoney);
        expect(weaken).toBeGreaterThanOrEqual(prevWeaken);

        prevLog = log;
        prevGrowth = growth;
        prevMoney = money;
        prevWeaken = weaken;
      }

      const coresList = [1, 2, 4, 8, 16, 32, 64];
      prevLog = -1;
      prevGrowth = 0;
      prevMoney = -1;
      prevWeaken = -1;
      let prevCoreBonus = 0;

      for (const cores of coresList) {
        const bonus = getCoreBonus(cores);
        const log = calculateServerGrowthLog(server, 50, player, cores);
        const growth = calculateServerGrowth(server, 50, player, cores);
        const money = calculateGrowMoney(server, 50, player, cores);
        const weaken = getWeakenEffect(50, cores);

        expect(bonus).toBeGreaterThan(prevCoreBonus);
        expect(log).toBeGreaterThan(prevLog);
        expect(growth).toBeGreaterThan(prevGrowth);
        expect(money).toBeGreaterThanOrEqual(prevMoney);
        expect(weaken).toBeGreaterThan(prevWeaken);

        prevCoreBonus = bonus;
        prevLog = log;
        prevGrowth = growth;
        prevMoney = money;
        prevWeaken = weaken;
      }
    });

    test("higher baseDifficulty monotonically increases hacking experience gain", () => {
      const player = makePlayer({ hackingExpMult: 1.25 });
      const baseDifficulties = [1, 5, 15, 40, 80, 100];
      let prevExp = 0;

      for (const baseDifficulty of baseDifficulties) {
        const server = makeServer({ baseDifficulty });
        const exp = calculateHackingExpGain(server, player);
        expect(exp).toBeGreaterThan(prevExp);
        prevExp = exp;
      }
    });

    test("higher BitNode multipliers scale outputs monotonically in the expected direction", () => {
      const server = makeServer({
        requiredHackingSkill: 50,
        hackDifficulty: 25,
        baseDifficulty: 30,
        serverGrowth: 50,
        moneyAvailable: 1e6,
        moneyMax: 1e15,
      });
      const player = makePlayer({ hacking: 500 });
      const mults = [0.05, 0.25, 0.5, 1, 2, 5, 10];

      let prevExp = -1;
      let prevPct = -1;
      let prevHackTime = Infinity;
      let prevGrowthLog = -1;
      let prevWeaken = -1;

      for (const m of mults) {
        replaceCurrentNodeMults(
          new BitNodeMultipliers({
            HackExpGain: m,
            ScriptHackMoney: m,
            HackingSpeedMultiplier: m,
            ServerGrowthRate: m,
            ServerWeakenRate: m,
          }),
        );

        const exp = calculateHackingExpGain(server, player);
        const pct = calculatePercentMoneyHacked(server, player);
        const hackTime = calculateHackingTime(server, player);
        const growthLog = calculateServerGrowthLog(server, 20, player, 2);
        const weaken = getWeakenEffect(20, 2);

        expect(exp).toBeGreaterThan(prevExp);
        expect(pct).toBeGreaterThanOrEqual(prevPct);
        expect(hackTime).toBeLessThan(prevHackTime);
        expect(growthLog).toBeGreaterThan(prevGrowthLog);
        expect(weaken).toBeGreaterThan(prevWeaken);

        prevExp = exp;
        prevPct = pct;
        prevHackTime = hackTime;
        prevGrowthLog = growthLog;
        prevWeaken = weaken;
      }
    });
  });

  describe("Special server states & extreme valid boundaries", () => {
    test("unrooted server always has 0 hacking chance regardless of player skill", () => {
      const server = makeServer({ hasAdminRights: false, requiredHackingSkill: 1, hackDifficulty: 1 });
      const player = makePlayer({ hacking: 1e7, intelligence: 1000, hackingChanceMult: 10 });
      expect(calculateHackingChance(server, player)).toBe(0);
    });

    test("hackDifficulty = 100 forces hacking chance and percent stolen to 0 while keeping time finite", () => {
      const server = makeServer({ hasAdminRights: true, requiredHackingSkill: 1, hackDifficulty: 100 });
      const player = makePlayer({ hacking: 1e7, intelligence: 1000, hackingChanceMult: 10, hackingMoneyMult: 10 });

      expect(calculateHackingChance(server, player)).toBe(0);
      expect(calculatePercentMoneyHacked(server, player)).toBe(0);
      expect(Number.isFinite(calculateHackingTime(server, player))).toBe(true);
      expect(calculateHackingTime(server, player)).toBeGreaterThan(0);
    });

    test("DarknetServer always returns fixed 16s hack, 51.2s grow, and 64s weaken time", () => {
      const darknet = new DarknetServer();
      const weakPlayer = makePlayer({ hacking: 1, hackingSpeedMult: 0.1 });
      const strongPlayer = makePlayer({ hacking: 1e7, intelligence: 5000, hackingSpeedMult: 10 });

      for (const player of [weakPlayer, strongPlayer]) {
        expect(calculateHackingTime(darknet, player)).toBe(16);
        expect(calculateGrowTime(darknet, player)).toBe(51.2);
        expect(calculateWeakenTime(darknet, player)).toBe(64);
      }
    });

    test("minimal IServer with undefined hacking fields returns safe fallback values", () => {
      const minimalServer: IServer = {
        hostname: "minimal",
        ip: "1.2.3.4",
        sshPortOpen: false,
        ftpPortOpen: false,
        smtpPortOpen: false,
        httpPortOpen: false,
        sqlPortOpen: false,
        hasAdminRights: true,
        cpuCores: 1,
        isConnectedTo: false,
        ramUsed: 0,
        maxRam: 0,
        organizationName: "",
        purchasedByPlayer: false,
      };
      const player: IPerson = makePlayer({ hacking: 500 });

      expect(calculateHackingChance(minimalServer, player)).toBe(0);
      expect(calculateHackingExpGain(minimalServer, player)).toBe(0);
      expect(calculatePercentMoneyHacked(minimalServer, player)).toBe(0);
      expect(calculateHackingTime(minimalServer, player)).toBe(Infinity);
      expect(calculateGrowTime(minimalServer, player)).toBe(Infinity);
      expect(calculateWeakenTime(minimalServer, player)).toBe(Infinity);
      expect(calculateServerGrowthLog(minimalServer, 10, player, 1)).toBe(-Infinity);
      expect(calculateServerGrowth(minimalServer, 10, player, 1)).toBe(0);
    });

    test("serverGrowth = 0 returns -Infinity log, 0 growth, and additive-only growMoney clamped to moneyMax", () => {
      const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
      try {
        const server = makeServer({ serverGrowth: 0, moneyAvailable: 100, moneyMax: 150 });
        const player = makePlayer();

        expect(calculateServerGrowthLog(server, 10, player, 1)).toBe(-Infinity);
        expect(calculateServerGrowth(server, 10, player, 1)).toBe(0);
        expect(calculateGrowMoney(server, 10, player, 1)).toBe(110);
        expect(calculateGrowMoney(server, 100, player, 1)).toBe(150);
        expect(warnSpy).toHaveBeenCalled();
      } finally {
        warnSpy.mockRestore();
      }
    });

    test("low hackDifficulty caps adjGrowthLog at ServerConstants.ServerMaxGrowthLog", () => {
      const player = makePlayer({ hackingGrowMult: 1 });
      const s1 = makeServer({ hackDifficulty: 1, serverGrowth: 100 });
      const s5 = makeServer({ hackDifficulty: 5, serverGrowth: 100 });
      const s8 = makeServer({ hackDifficulty: 8, serverGrowth: 100 });
      const s10 = makeServer({ hackDifficulty: 10, serverGrowth: 100 });

      const log1 = calculateServerGrowthLog(s1, 1, player, 1);
      const log5 = calculateServerGrowthLog(s5, 1, player, 1);
      const log8 = calculateServerGrowthLog(s8, 1, player, 1);
      const log10 = calculateServerGrowthLog(s10, 1, player, 1);

      expect(log1).toBe(ServerConstants.ServerMaxGrowthLog);
      expect(log5).toBe(ServerConstants.ServerMaxGrowthLog);
      expect(log8).toBe(ServerConstants.ServerMaxGrowthLog);
      expect(log10).toBeLessThan(ServerConstants.ServerMaxGrowthLog);
    });

    test("growing from $0 uses additive +threads and caps exponential overflow cleanly at moneyMax = 1e15", () => {
      const server = makeServer({
        hackDifficulty: 10,
        serverGrowth: 100,
        moneyAvailable: 0,
        moneyMax: 1e15,
      });
      const player = makePlayer({ hackingGrowMult: 2 });

      const afterOneThread = calculateGrowMoney(server, 1, player, 1);
      expect(afterOneThread).toBeGreaterThan(1);
      expect(afterOneThread).toBeLessThan(server.moneyMax);

      // Extreme thread count causes Math.exp() to overflow to Infinity; calculateGrowMoney must cap to moneyMax
      const afterHugeThreads = calculateGrowMoney(server, 1e7, player, 4);
      expect(afterHugeThreads).toBe(1e15);
      expect(Number.isFinite(afterHugeThreads)).toBe(true);
    });

    test("numCycleForGrowthCorrected satisfies target reachability across wide money ranges up to 1e15", () => {
      const server = makeServer({
        hackDifficulty: 18,
        serverGrowth: 60,
        moneyAvailable: 0,
        moneyMax: 1e15,
      });
      const player = makePlayer({ hackingGrowMult: 1.35 });

      const cases: readonly [number, number, number][] = [
        [0, 1e6, 1],
        [1e3, 1e9, 1],
        [1e8, 1e12, 2],
        [1e11, 1e15, 8],
        [1e15, 1e15, 4],
      ];

      for (const [start, target, cores] of cases) {
        server.moneyAvailable = start;
        const needed = numCycleForGrowthCorrected(server, target, start, cores, player);
        expect(Number.isInteger(needed)).toBe(true);
        expect(needed).toBeGreaterThanOrEqual(0);
        const reached = calculateGrowMoney(server, needed, player, cores);
        expect(reached).toBeGreaterThanOrEqual(target);
        if (needed > 0) {
          const oneLess = calculateGrowMoney(server, needed - 1, player, cores);
          expect(oneLess).toBeLessThan(target);
        }
      }
    });
  });

  describe("Seeded randomized valid-domain property checks", () => {
    test("500 seeded random valid (server, player, nodeMults) tuples satisfy all invariants", () => {
      const rng = createRng(0x5eed1234);

      for (let i = 0; i < 500; i++) {
        const bnHackExp = 0.05 + rng() * 9.95;
        const bnScriptMoney = 0.05 + rng() * 9.95;
        const bnHackSpeed = 0.05 + rng() * 9.95;
        const bnGrowthRate = 0.05 + rng() * 9.95;
        replaceCurrentNodeMults(
          new BitNodeMultipliers({
            HackExpGain: bnHackExp,
            ScriptHackMoney: bnScriptMoney,
            HackingSpeedMultiplier: bnHackSpeed,
            ServerGrowthRate: bnGrowthRate,
          }),
        );

        const reqSkill = Math.floor(1 + rng() * 2500);
        const hackDifficulty = 1 + rng() * 99;
        const baseDifficulty = 1 + rng() * 99;
        const serverGrowth = Math.floor(1 + rng() * 3000);
        const moneyMax = Math.pow(10, 3 + rng() * 12); // 1e3 .. 1e15
        const moneyAvailable = moneyMax * rng();

        const server = makeServer({
          hasAdminRights: rng() > 0.15,
          requiredHackingSkill: reqSkill,
          hackDifficulty,
          baseDifficulty,
          serverGrowth,
          moneyAvailable,
          moneyMax,
        });

        const skill = Math.floor(Math.pow(10, rng() * 7)); // 1 .. 1e7
        const intelligence = Math.floor(rng() * 2000);
        const player = makePlayer({
          hacking: skill,
          intelligence,
          hackingChanceMult: 0.1 + rng() * 5,
          hackingExpMult: 0.1 + rng() * 5,
          hackingMoneyMult: 0.1 + rng() * 5,
          hackingSpeedMult: 0.1 + rng() * 5,
          hackingGrowMult: 0.1 + rng() * 5,
        });

        const threads = Math.floor(rng() * 500);
        const cores = 1 + Math.floor(rng() * 16);

        const chance = calculateHackingChance(server, player);
        const exp = calculateHackingExpGain(server, player);
        const pct = calculatePercentMoneyHacked(server, player);
        const hackTime = calculateHackingTime(server, player);
        const growTime = calculateGrowTime(server, player);
        const weakenTime = calculateWeakenTime(server, player);
        const growthLog = calculateServerGrowthLog(server, threads, player, cores);
        const growth = calculateServerGrowth(server, threads, player, cores);
        const grownMoney = calculateGrowMoney(server, threads, player, cores);

        expect(Number.isFinite(chance)).toBe(true);
        expect(chance).toBeGreaterThanOrEqual(0);
        expect(chance).toBeLessThanOrEqual(1);
        if (!server.hasAdminRights) {
          expect(chance).toBe(0);
        }

        expect(Number.isFinite(exp)).toBe(true);
        expect(exp).toBeGreaterThan(0);

        expect(Number.isFinite(pct)).toBe(true);
        expect(pct).toBeGreaterThanOrEqual(0);
        expect(pct).toBeLessThanOrEqual(1);

        expect(Number.isFinite(hackTime)).toBe(true);
        expect(hackTime).toBeGreaterThan(0);
        expect(growTime).toBe(3.2 * hackTime);
        expect(weakenTime).toBe(4 * hackTime);

        expect(Number.isFinite(growthLog)).toBe(true);
        expect(growthLog).toBeGreaterThanOrEqual(0);
        expect(growth).toBeGreaterThanOrEqual(1);

        expect(Number.isFinite(grownMoney)).toBe(true);
        expect(grownMoney).toBeGreaterThanOrEqual(server.moneyAvailable);
        expect(grownMoney).toBeLessThanOrEqual(server.moneyMax);

        // Local monotonicity check with slightly higher player hacking skill
        const strongerPlayer = makePlayer({
          hacking: skill + 10,
          intelligence,
          hackingChanceMult: player.mults.hacking_chance,
          hackingExpMult: player.mults.hacking_exp,
          hackingMoneyMult: player.mults.hacking_money,
          hackingSpeedMult: player.mults.hacking_speed,
          hackingGrowMult: player.mults.hacking_grow,
        });
        expect(calculateHackingChance(server, strongerPlayer)).toBeGreaterThanOrEqual(chance);
        expect(calculatePercentMoneyHacked(server, strongerPlayer)).toBeGreaterThanOrEqual(pct);
        expect(calculateHackingTime(server, strongerPlayer)).toBeLessThanOrEqual(hackTime);
      }
    });
  });
});
