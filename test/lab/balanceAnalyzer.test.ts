import { CityName, CorpUpgradeName, FactionName, GangMemberUpgradeNameEnum, PositionType } from "@enums";
import type { CorpEmployeePosition, CorpResearchName, GangMemberUpgradeName } from "@nsdefs";
import { Player } from "@player";
import { Aliases, GlobalAliases } from "../../src/Alias";
import { validBitNodes } from "../../src/BitNode/Constants";
import { CONSTANTS } from "../../src/Constants";
import { resetIndustryResearchTrees } from "../../src/Corporation/data/IndustryData";
import { Engine } from "../../src/engine";
import { joinFaction } from "../../src/Faction/FactionHelpers";
import { Factions } from "../../src/Faction/Factions";
import { AllGangs, resetGangs } from "../../src/Gang/AllGangs";
import {
  calculateHackingChance,
  calculateHackingExpGain,
  calculateHackingTime,
  calculatePercentMoneyHacked,
} from "../../src/Hacking";
import { InfiltrationState, InfiltrationStateDefault } from "../../src/Infiltration/formulas/game";
import { getSaveData, loadGame } from "../../src/SaveObject";
import { GetAllServers, GetServerOrThrow } from "../../src/Server/AllServers";
import { Server } from "../../src/Server/Server";
import { calculateGrowMoney } from "../../src/Server/formulas/grow";
import { Settings } from "../../src/Settings/Settings";
import { buyStock, sellStock } from "../../src/StockMarket/BuyingAndSelling";
import {
  influenceStockThroughServerGrow,
  influenceStockThroughServerHack,
} from "../../src/StockMarket/PlayerInfluencing";
import { Stock } from "../../src/StockMarket/Stock";
import {
  StockMarket,
  deleteStockMarket,
  initStockMarket,
  initSymbolToStockMap,
} from "../../src/StockMarket/StockMarket";
import { calculateBuyMaxAmount } from "../../src/StockMarket/StockMarketHelpers";
import * as db from "../../src/db";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { Page, Router } from "../../src/ui/Router";
import * as FileUtils from "../../src/utils/FileUtils";
import * as ExceptionAlert from "../../src/utils/helpers/exceptionAlert";
import { fixDoImportIssue, getNS, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

const STEP_CYCLES = 25; // 5000ms simulated per step
const STEP_MS = STEP_CYCLES * CONSTANTS.MilliPerCycle;
const STEPS_PER_HOUR = Math.round(3_600_000 / STEP_MS); // 720 steps/hour

const FAKE_DATE_ONLY = [
  "hrtime",
  "nextTick",
  "performance",
  "queueMicrotask",
  "requestAnimationFrame",
  "cancelAnimationFrame",
  "requestIdleCallback",
  "cancelIdleCallback",
  "setImmediate",
  "clearImmediate",
  "setInterval",
  "clearInterval",
  "setTimeout",
  "clearTimeout",
] as const;

const FULL_CHECKPOINT_HOURS = [1, 2, 4, 8, 12, 24, 36, 48] as const;
const SMOKE_CHECKPOINT_HOURS = [1, 2, 4] as const;

function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function resetEngineCounters(): void {
  Engine.Counters.autoSaveCounter = 300;
  Engine.Counters.checkFactionInvitations = 10;
  Engine.Counters.passiveFactionGrowth = 5;
  Engine.Counters.messages = 150;
  Engine.Counters.bladeburnerProcess = 5;
  Engine.Counters.contractGeneration = 3000;
  Engine.Counters.achievementsCounter = 5;
  Engine.Counters.exportSaveData = 18000;
}

function suppressHeadlessPopupsAndAutosave(): void {
  Settings.AutosaveInterval = 0;
  Settings.SuppressAutosaveDisabledWarnings = true;
  Settings.SuppressSavedGameToast = true;
  Settings.SuppressLoadPopups = true;
  Settings.SuppressTIXPopup = true;
  Settings.SuppressFactionInvites = true;
  Settings.SuppressMessages = true;
  Settings.SuppressBladeburnerPopup = true;
  Settings.SuppressErrorModals = true;
}

function getAllStocks(): Stock[] {
  const stocks: Stock[] = [];
  for (const key of Object.keys(StockMarket)) {
    const val: unknown = StockMarket[key];
    if (val instanceof Stock) {
      stocks.push(val);
    }
  }
  return stocks;
}

function getPortfolioEquity(stocks: readonly Stock[]): number {
  let equity = 0;
  for (const s of stocks) {
    equity += s.playerShares * s.getBidPrice();
  }
  return equity;
}

function getStockCapSaturationPct(stocks: readonly Stock[]): number {
  let bullish = 0;
  let capped = 0;
  for (const s of stocks) {
    if (s.getAbsoluteForecast() >= 58) {
      bullish++;
      if (s.playerShares >= s.maxShares * 0.99) {
        capped++;
      }
    }
  }
  return bullish > 0 ? (capped / bullish) * 100 : 0;
}

/** Selects the highest expected $/s hackable server for the player's current hacking level. */
function pickOptimalHackTarget(): Server {
  let bestServer: Server | null = null;
  let bestScore = -1;
  for (const srv of GetAllServers(false)) {
    if (!(srv instanceof Server)) continue;
    if (srv.purchasedByPlayer || srv.moneyMax <= 0) continue;
    if (srv.requiredHackingSkill > Player.skills.hacking) continue;
    srv.hasAdminRights = true;
    const prevDiff = srv.hackDifficulty;
    srv.hackDifficulty = srv.minDifficulty;
    const chance = calculateHackingChance(srv, Player);
    const pct = calculatePercentMoneyHacked(srv, Player);
    const timeSec = calculateHackingTime(srv, Player);
    srv.hackDifficulty = prevDiff;
    if (!Number.isFinite(timeSec) || timeSec <= 0) continue;
    const score = (srv.moneyMax * pct * chance) / timeSec;
    if (score > bestScore) {
      bestScore = score;
      bestServer = srv;
    }
  }
  if (!bestServer) {
    const fallback = GetServerOrThrow("n00dles");
    if (!(fallback instanceof Server)) {
      throw new Error("Expected n00dles to be a Server");
    }
    fallback.hasAdminRights = true;
    return fallback;
  }
  return bestServer;
}

/** Runs physically-valid sequential HGW cycles on the best rooted server using real engine formulas. */
function runAdaptiveHackingMinute(threads: number): { targetName: string; earned: number } {
  const target = pickOptimalHackTarget();
  target.hasAdminRights = true;
  target.hackDifficulty = target.minDifficulty;
  if (target.moneyAvailable < target.moneyMax * 0.5) {
    target.moneyAvailable = calculateGrowMoney(target, threads * 2, Player, 1);
  }

  const chance = calculateHackingChance(target, Player);
  const expGain = calculateHackingExpGain(target, Player);
  const hackTimeSec = Math.max(1, calculateHackingTime(target, Player));
  // Scale cycles completed in 60s simulated minute (capped to avoid unrealistic instant spam)
  const completionsPerMin = Math.min(12, Math.max(1, 60 / hackTimeSec));
  const cycles = Math.min(3, Math.max(1, Math.floor(completionsPerMin)));
  Player.gainHackingExp(expGain * threads * 0.25 * completionsPerMin);

  let earned = 0;
  for (let c = 0; c < cycles; c++) {
    if (Math.random() < chance) {
      const pct = Math.min(0.45, calculatePercentMoneyHacked(target, Player) * threads);
      const stolen = Math.min(target.moneyAvailable, target.moneyAvailable * pct);
      target.moneyAvailable -= stolen;
      Player.gainMoney(stolen, "hacking");
      earned += stolen;
    }
    target.moneyAvailable = calculateGrowMoney(target, threads * 2, Player, 1);
  }
  return { targetName: target.hostname, earned };
}

function fmt(n: number): string {
  if (!Number.isFinite(n)) return String(n);
  const abs = Math.abs(n);
  if (abs >= 1e6 || (abs > 0 && abs < 1e-2)) {
    return n.toExponential(2);
  }
  return n.toFixed(2);
}

interface ProfileACheckpoint {
  hour: number;
  netWorth: number;
  cash: number;
  equity: number;
  cumHacking: number;
  cumHacknet: number;
  cumStockNet: number;
  margHackingHr: number;
  margHacknetHr: number;
  margStockHr: number;
  shareHackingPct: number;
  shareHacknetPct: number;
  shareStockPct: number;
  hackingSkill: number;
  targetHost: string;
  capSatPct: number;
}

interface PureStrategyRow {
  hour: number;
  stock4SWorth: number;
  stockNaiveWorth: number;
  nodesCumIncome: number;
  serversCumIncome: number;
}

interface EndgameCheckpoint {
  hour: number;
  totalCash: number;
  hackingCum: number;
  gangRespect: number;
  gangMoneyPerSec: number;
  gangWantedPenalty: number;
  gangPower: number;
  gangTerritoryPct: number;
  gangTerritorySum: number;
  gangMembers: number;
  corpFunds: number;
  corpRevPerSec: number;
  corpExpPerSec: number;
  corpNetPerSec: number;
  corpResearch: number;
  bbRank: number;
  bbSkillPts: number;
  bbStamUtilPct: number;
  bbContractsDone: number;
  bbOpsDone: number;
  sleeve0Shock: number;
  sleeve1Sync: number;
  sleeveCrimeMoney: number;
}

interface GangSweepRow {
  hour: number;
  respect: number;
  moneyPerSec: number;
  wantedPenalty: number;
  power: number;
  territoryPct: number;
  members: number;
}

interface CorpSweepRow {
  hour: number;
  funds: number;
  revPerSec: number;
  expPerSec: number;
  netPerSec: number;
  roiPct: number;
  research: number;
}

describe("48-Hour Economic Balance Analyzer (DEC-010)", () => {
  const isFullBalance = process.env.RUN_BALANCE === "1";
  const caughtEngineErrors: unknown[] = [];
  const originalSetTimeout = globalThis.setTimeout.bind(globalThis);
  const trackedTimers = new Set<ReturnType<typeof setTimeout>>();
  let savedSettings: typeof Settings | null = null;
  let savedCounters: typeof Engine.Counters | null = null;

  beforeAll(() => {
    savedSettings = structuredClone(Settings);
    savedCounters = { ...Engine.Counters };
    initGameEnvironment();
  });

  beforeEach(() => {
    caughtEngineErrors.length = 0;
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    if (savedCounters) {
      Object.assign(Engine.Counters, savedCounters);
    }
    Object.assign(InfiltrationState, InfiltrationStateDefault);
    jest.useFakeTimers({ doNotFake: [...FAKE_DATE_ONLY] });
    jest.spyOn(globalThis, "setTimeout").mockImplementation((...args: Parameters<typeof setTimeout>) => {
      const id = originalSetTimeout(...args);
      trackedTimers.add(id);
      return id;
    });
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    jest.spyOn(Router, "page").mockReturnValue(Page.Terminal);
    jest.spyOn(db, "load").mockImplementation(() => Promise.resolve(undefined));
    jest.spyOn(db, "save").mockImplementation(() => Promise.resolve());
    jest.spyOn(FileUtils, "downloadContentAsFile").mockImplementation(() => {});
    jest.spyOn(ExceptionAlert, "exceptionAlert").mockImplementation((err: unknown) => {
      caughtEngineErrors.push(err);
    });
  });

  afterEach(() => {
    for (const id of trackedTimers) {
      clearTimeout(id);
    }
    trackedTimers.clear();
    jest.restoreAllMocks();
    jest.useRealTimers();
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    if (savedCounters) {
      Object.assign(Engine.Counters, savedCounters);
    }
    Object.assign(InfiltrationState, InfiltrationStateDefault);
  });

  test("Profile A1: Multi-seed 48h Classic Economy (Adaptive Hacking + Hacknet Nodes + 4S StockMarket)", () => {
    const totalHours = isFullBalance ? 48 : 4;
    const totalSteps = totalHours * STEPS_PER_HOUR;
    const checkpointHours = new Set<number>(isFullBalance ? FULL_CHECKPOINT_HOURS : SMOKE_CHECKPOINT_HOURS);
    const seeds = isFullBalance ? [0x48a10001, 0x48a10002, 0x48a10003] : [0x48a10001];

    const allSeedResults: { seed: number; rows: ProfileACheckpoint[] }[] = [];

    for (const seed of seeds) {
      let simTimeMs = 1_710_000_000_000;
      jest.setSystemTime(simTimeMs);
      const randSpy = jest.spyOn(Math, "random").mockImplementation(createSeededRandom(seed));

      try {
        setupBasicTestingEnvironment();
        suppressHeadlessPopupsAndAutosave();
        resetEngineCounters();

        const initialCapital = 10e6;
        Player.money = initialCapital;
        Player.hasWseAccount = true;
        Player.hasTixApiAccess = true;
        Player.has4SData = true;
        Player.has4SDataTixApi = true;
        initStockMarket();

        const ns = getNS();
        // Invest ~$1M into 8 Hacknet Nodes (realistic early-mid setup)
        for (let i = 0; i < 8; i++) {
          const idx = ns.hacknet.purchaseNode();
          if (idx >= 0) {
            ns.hacknet.upgradeLevel(idx, 25);
            ns.hacknet.upgradeRam(idx, 2);
            ns.hacknet.upgradeCore(idx, 1);
          }
        }
        const postSetupCapital = Player.money;

        const ecorpSrv = GetServerOrThrow("ecorp");
        const startPlaytime = Player.totalPlaytime;
        let lastHour = 0;
        let lastCumHack = 0;
        let lastCumHacknet = 0;
        let lastCumStockNet = 0;
        let lastTarget = "n00dles";
        const rows: ProfileACheckpoint[] = [];

        for (let step = 1; step <= totalSteps; step++) {
          simTimeMs += STEP_MS;
          jest.setSystemTime(simTimeMs);
          Engine.updateGame(STEP_CYCLES);

          // Every simulated minute: adaptive optimal-target HGW scaling with hacking skill
          if (step % 12 === 0) {
            const threads = Math.min(256, 16 + Math.floor(Player.skills.hacking / 8));
            const res = runAdaptiveHackingMinute(threads);
            lastTarget = res.targetName;
            if (ecorpSrv instanceof Server && step % 60 === 0) {
              influenceStockThroughServerHack(ecorpSrv, ecorpSrv.moneyMax * 0.005);
              influenceStockThroughServerGrow(ecorpSrv, ecorpSrv.moneyMax * 0.005);
            }
          }

          // Every 5 simulated minutes: 4S Momentum stock allocation (min $2.5M ticket to avoid commission bleed)
          if (step % 60 === 0) {
            const stocks = getAllStocks().sort((a, b) => b.getAbsoluteForecast() - a.getAbsoluteForecast());
            for (const stock of stocks) {
              const forecast = stock.getAbsoluteForecast() / 100;
              if (stock.playerShares > 0 && forecast < 0.48) {
                sellStock(stock, stock.playerShares, null, { suppressDialog: true });
              }
            }
            for (const stock of stocks) {
              const forecast = stock.getAbsoluteForecast() / 100;
              if (forecast > 0.6 && Player.money >= 2.5e6) {
                const budget = Math.min(Player.money, Math.max(2.5e6, Player.money * 0.25));
                const availShares = stock.maxShares - stock.playerShares - stock.playerShortShares;
                const shares = Math.min(calculateBuyMaxAmount(stock, PositionType.Long, budget), availShares);
                if (shares > 0) {
                  buyStock(stock, shares, null, { suppressDialog: true });
                }
              }
            }
          }

          if (step % STEPS_PER_HOUR === 0) {
            const hour = step / STEPS_PER_HOUR;
            const stocks = getAllStocks();
            for (const s of stocks) {
              expect(Number.isFinite(s.price)).toBe(true);
              expect(s.price).toBeGreaterThan(0);
            }

            if (checkpointHours.has(hour)) {
              const equity = getPortfolioEquity(stocks);
              const netWorth = Player.money + equity;
              const cumHacking = Player.moneySourceA.hacking;
              const cumHacknet = Player.moneySourceA.hacknet;
              // Stock net gain = netWorth delta minus initial post-setup capital minus hacking & hacknet inflows
              const cumStockNet = netWorth - postSetupCapital - cumHacking - cumHacknet;
              const dtHr = Math.max(1, hour - lastHour);
              const margHackingHr = (cumHacking - lastCumHack) / dtHr;
              const margHacknetHr = (cumHacknet - lastCumHacknet) / dtHr;
              const margStockHr = (cumStockNet - lastCumStockNet) / dtHr;

              const totalPositiveGain = Math.max(1e-9, cumHacking + cumHacknet + Math.max(0, cumStockNet));
              rows.push({
                hour,
                netWorth,
                cash: Player.money,
                equity,
                cumHacking,
                cumHacknet,
                cumStockNet,
                margHackingHr,
                margHacknetHr,
                margStockHr,
                shareHackingPct: (cumHacking / totalPositiveGain) * 100,
                shareHacknetPct: (cumHacknet / totalPositiveGain) * 100,
                shareStockPct: (Math.max(0, cumStockNet) / totalPositiveGain) * 100,
                hackingSkill: Player.skills.hacking,
                targetHost: lastTarget,
                capSatPct: getStockCapSaturationPct(stocks),
              });

              lastHour = hour;
              lastCumHack = cumHacking;
              lastCumHacknet = cumHacknet;
              lastCumStockNet = cumStockNet;
            }
          }
        }

        expect(Player.totalPlaytime - startPlaytime).toBe(totalSteps * STEP_MS);
        expect(caughtEngineErrors).toStrictEqual([]);
        for (const r of rows) {
          expect(Number.isFinite(r.netWorth)).toBe(true);
          expect(r.netWorth).toBeGreaterThan(0);
          expect(Number.isFinite(r.cumHacking)).toBe(true);
          expect(Number.isFinite(r.cumHacknet)).toBe(true);
          expect(r.cumHacknet).toBeGreaterThan(0);
          expect(Number.isFinite(r.cumStockNet)).toBe(true);
        }
        allSeedResults.push({ seed, rows });
      } finally {
        randSpy.mockRestore();
      }
    }

    if (isFullBalance) {
      const out: string[] = ["\n=== PROFILE A1: 48h Classic Economy (3-Seed Multi-Pillar Telemetry) ==="];
      for (const { seed, rows } of allSeedResults) {
        out.push(`\n--- Seed 0x${seed.toString(16)} ---`);
        out.push(
          "| Hr | NetWorth | Hack $/hr (Share%) | Hacknet $/hr (Share%) | Stock $/hr (Share%) | HackLvl (Target) | CapSat% |",
        );
        out.push("| ---: | ---: | ---: | ---: | ---: | :--- | ---: |");
        for (const r of rows) {
          out.push(
            `| ${r.hour}h | ${fmt(r.netWorth)} | ${fmt(r.margHackingHr)} (${r.shareHackingPct.toFixed(1)}%) | ${fmt(
              r.margHacknetHr,
            )} (${r.shareHacknetPct.toFixed(1)}%) | ${fmt(r.margStockHr)} (${r.shareStockPct.toFixed(1)}%) | ${
              r.hackingSkill
            } (${r.targetHost}) | ${r.capSatPct.toFixed(0)}% |`,
          );
        }
      }
      process.stdout.write(out.join("\n") + "\n");
    }
  }, 180_000);

  test("Profile A2: Equal-$10M Strategy Showdown (4S vs Naive Stock + Hacknet Nodes vs Hacknet Servers)", () => {
    const totalHours = isFullBalance ? 48 : 4;
    const totalSteps = totalHours * STEPS_PER_HOUR;
    const checkpointHours = new Set<number>(isFullBalance ? FULL_CHECKPOINT_HOURS : SMOKE_CHECKPOINT_HOURS);
    const budget = 10e6;
    const seed = 0x48a20001;

    const runPureStock = (mode: "4s" | "naive"): Map<number, number> => {
      let simTimeMs = 1_710_100_000_000;
      jest.setSystemTime(simTimeMs);
      const randSpy = jest.spyOn(Math, "random").mockImplementation(createSeededRandom(seed));
      try {
        setupBasicTestingEnvironment();
        suppressHeadlessPopupsAndAutosave();
        resetEngineCounters();
        Player.money = budget;
        Player.hasWseAccount = true;
        Player.hasTixApiAccess = true;
        Player.has4SData = mode === "4s";
        Player.has4SDataTixApi = mode === "4s";
        initStockMarket();

        const res = new Map<number, number>();
        for (let step = 1; step <= totalSteps; step++) {
          simTimeMs += STEP_MS;
          jest.setSystemTime(simTimeMs);
          Engine.updateGame(STEP_CYCLES);

          if (step % 60 === 0) {
            const stocks = getAllStocks();
            if (mode === "4s") {
              stocks.sort((a, b) => b.getAbsoluteForecast() - a.getAbsoluteForecast());
              for (const stock of stocks) {
                if (stock.playerShares > 0 && stock.getAbsoluteForecast() < 48) {
                  sellStock(stock, stock.playerShares, null, { suppressDialog: true });
                }
              }
              for (const stock of stocks) {
                if (stock.getAbsoluteForecast() > 60 && Player.money >= 2.5e6) {
                  const alloc = Math.min(Player.money, Math.max(2.5e6, Player.money * 0.3));
                  const avail = stock.maxShares - stock.playerShares - stock.playerShortShares;
                  const shares = Math.min(calculateBuyMaxAmount(stock, PositionType.Long, alloc), avail);
                  if (shares > 0) buyStock(stock, shares, null, { suppressDialog: true });
                }
              }
            } else {
              // Naive trend-chaser with identical $2.5M min ticket size (apples-to-apples commission control)
              for (const stock of stocks) {
                if (stock.playerShares > 0 && stock.price < stock.lastPrice) {
                  sellStock(stock, stock.playerShares, null, { suppressDialog: true });
                }
              }
              for (const stock of stocks) {
                if (stock.price > stock.lastPrice && stock.playerShares === 0 && Player.money >= 2.5e6) {
                  const alloc = Math.min(Player.money, Math.max(2.5e6, Player.money * 0.3));
                  const avail = stock.maxShares - stock.playerShares - stock.playerShortShares;
                  const shares = Math.min(calculateBuyMaxAmount(stock, PositionType.Long, alloc), avail);
                  if (shares > 0) buyStock(stock, shares, null, { suppressDialog: true });
                }
              }
            }
          }

          if (step % STEPS_PER_HOUR === 0) {
            const hour = step / STEPS_PER_HOUR;
            if (checkpointHours.has(hour)) {
              const worth = Player.money + getPortfolioEquity(getAllStocks());
              expect(Number.isFinite(worth)).toBe(true);
              expect(worth).toBeGreaterThan(0);
              res.set(hour, worth);
            }
          }
        }
        return res;
      } finally {
        randSpy.mockRestore();
      }
    };

    const runPureHacknet = (useServers: boolean): { byHour: Map<number, number>; spent: number; paybackHr: number } => {
      let simTimeMs = 1_710_200_000_000;
      jest.setSystemTime(simTimeMs);
      const randSpy = jest.spyOn(Math, "random").mockImplementation(createSeededRandom(seed));
      try {
        setupBasicTestingEnvironment();
        if (useServers) {
          Player.sourceFiles.set(9, 3);
        }
        suppressHeadlessPopupsAndAutosave();
        resetEngineCounters();
        Player.money = budget;

        const ns = getNS();
        // Spend up to $10M budget greedily on nodes/servers + upgrades
        while (ns.hacknet.numNodes() < 12 && Player.money >= ns.hacknet.getPurchaseNodeCost()) {
          const idx = ns.hacknet.purchaseNode();
          if (idx < 0) break;
        }
        let upgraded = true;
        let guard = 0;
        while (upgraded && guard < 2000) {
          upgraded = false;
          guard++;
          for (let i = 0; i < ns.hacknet.numNodes(); i++) {
            const lvlCost = ns.hacknet.getLevelUpgradeCost(i, 1);
            const ramCost = ns.hacknet.getRamUpgradeCost(i, 1);
            const coreCost = ns.hacknet.getCoreUpgradeCost(i, 1);
            const minCost = Math.min(lvlCost, ramCost, coreCost);
            if (!Number.isFinite(minCost) || minCost > Player.money) continue;
            if (minCost === ramCost && ns.hacknet.upgradeRam(i, 1)) {
              upgraded = true;
            } else if (minCost === coreCost && ns.hacknet.upgradeCore(i, 1)) {
              upgraded = true;
            } else if (ns.hacknet.upgradeLevel(i, 1)) {
              upgraded = true;
            }
          }
        }
        const spent = budget - Player.money;
        const startMoney = Player.money;
        let paybackHr = -1;
        const byHour = new Map<number, number>();

        for (let step = 1; step <= totalSteps; step++) {
          simTimeMs += STEP_MS;
          jest.setSystemTime(simTimeMs);
          Engine.updateGame(STEP_CYCLES);

          if (useServers) {
            // Convert all generated hashes directly to money ("Sell for Money" = $1M per 4 hashes)
            const cost = ns.hacknet.hashCost("Sell for Money");
            const available = ns.hacknet.numHashes();
            if (Number.isFinite(cost) && cost > 0 && available >= cost) {
              const count = Math.floor(available / cost);
              if (count > 0) {
                ns.hacknet.spendHashes("Sell for Money", undefined, count);
              }
            }
          }

          const cumIncome = Player.money - startMoney;
          if (paybackHr < 0 && spent > 0 && cumIncome >= spent) {
            paybackHr = step / STEPS_PER_HOUR;
          }
          if (step % STEPS_PER_HOUR === 0) {
            const hour = step / STEPS_PER_HOUR;
            if (checkpointHours.has(hour)) {
              expect(Number.isFinite(cumIncome)).toBe(true);
              expect(cumIncome).toBeGreaterThanOrEqual(0);
              byHour.set(hour, cumIncome);
            }
          }
        }
        return { byHour, spent, paybackHr };
      } finally {
        randSpy.mockRestore();
      }
    };

    const stock4S = runPureStock("4s");
    const stockNaive = runPureStock("naive");
    const nodes = runPureHacknet(false);
    const servers = runPureHacknet(true);

    expect(caughtEngineErrors).toStrictEqual([]);
    const finalHr = totalHours;
    expect(stock4S.get(finalHr)).toBeGreaterThan(budget);
    expect(nodes.byHour.get(finalHr)).toBeGreaterThan(0);
    expect(servers.byHour.get(finalHr)).toBeGreaterThan(0);

    const rows: PureStrategyRow[] = [];
    for (const hr of checkpointHours) {
      rows.push({
        hour: hr,
        stock4SWorth: stock4S.get(hr) ?? 0,
        stockNaiveWorth: stockNaive.get(hr) ?? 0,
        nodesCumIncome: nodes.byHour.get(hr) ?? 0,
        serversCumIncome: servers.byHour.get(hr) ?? 0,
      });
    }

    if (isFullBalance) {
      const lines = [
        `\n=== PROFILE A2: Equal-$10M Capital Showdown (48h) ===`,
        `Hacknet Nodes invested: $${fmt(nodes.spent)} | Payback: ${
          nodes.paybackHr > 0 ? nodes.paybackHr.toFixed(2) + "h" : ">48h"
        } | 48h ROI: ${((nodes.byHour.get(48) ?? 0) / Math.max(1, nodes.spent)).toFixed(2)}x`,
        `Hacknet Servers (Hash->$) invested: $${fmt(servers.spent)} | Payback: ${
          servers.paybackHr > 0 ? servers.paybackHr.toFixed(2) + "h" : ">48h"
        } | 48h ROI: ${((servers.byHour.get(48) ?? 0) / Math.max(1, servers.spent)).toFixed(2)}x`,
        "| Hr | 4S Stock NetWorth ($) | Naive Stock NetWorth ($) | Hacknet Nodes Cum ($) | Hacknet Servers Hash->$ ($) |",
        "| ---: | ---: | ---: | ---: | ---: |",
        ...rows.map(
          (r) =>
            `| ${r.hour}h | ${fmt(r.stock4SWorth)} | ${fmt(r.stockNaiveWorth)} | ${fmt(r.nodesCumIncome)} | ${fmt(
              r.serversCumIncome,
            )} |`,
        ),
        "",
      ];
      process.stdout.write(lines.join("\n"));
    }
  }, 180_000);

  test("Profile B1: 48h Integrated Endgame (Gang + Bladeburner + Corp + Sleeves + Hacking) with 24h Save/Reset/Load", async () => {
    const totalHours = isFullBalance ? 48 : 4;
    const totalSteps = totalHours * STEPS_PER_HOUR;
    const midRunStep = (isFullBalance ? 24 : 2) * STEPS_PER_HOUR;
    const checkpointHours = new Set<number>(isFullBalance ? FULL_CHECKPOINT_HOURS : SMOKE_CHECKPOINT_HOURS);

    let simTimeMs = 1_710_300_000_000;
    jest.setSystemTime(simTimeMs);
    const randSpy = jest.spyOn(Math, "random").mockImplementation(createSeededRandom(0x48b10001));

    try {
      setupBasicTestingEnvironment();
      for (const sf of validBitNodes) {
        Player.sourceFiles.set(sf, 3);
      }
      const nsInit = getNS();
      nsInit.singularity.b1tflum3(1);
      suppressHeadlessPopupsAndAutosave();
      resetEngineCounters();

      Player.money = 1e12;
      Player.karma = -60_000;
      Player.gainHackingExp(1e6);
      Player.gainStrengthExp(1e6);
      Player.gainDefenseExp(1e6);
      Player.gainDexterityExp(1e6);
      Player.gainAgilityExp(1e6);
      Player.gainCharismaExp(1e6);

      let ns = getNS();

      // 1. Combat Gang (Slum Snakes) with delayed Territory Warfare
      joinFaction(Factions[FactionName.SlumSnakes]);
      expect(ns.gang.createGang(FactionName.SlumSnakes)).toBe(true);
      if (!Player.gang) throw new Error("Gang init failed");
      for (let i = 0; i < 3; i++) {
        const name = `eg-m${i}`;
        ns.gang.recruitMember(name);
        ns.gang.setMemberTask(name, "Train Combat");
        Player.gang.members[i].gainExperience(50_000);
        Player.gang.members[i].updateSkillLevels();
        expect(Player.gang.members[i].str).toBeGreaterThan(1);
        ns.gang.purchaseEquipment(name, "Baseball Bat");
        ns.gang.purchaseEquipment(name, "Bulletproof Vest");
        ns.gang.purchaseEquipment(name, "Bionic Arms");
      }
      ns.gang.setMemberTask("eg-m0", "Terrorism");
      ns.gang.setMemberTask("eg-m1", "Human Trafficking");
      ns.gang.setMemberTask("eg-m2", "Territory Warfare");
      Player.gang.territoryWarfareEngaged = false;

      // 2. Bladeburner live stamina/action loop
      expect(ns.bladeburner.joinBladeburnerDivision()).toBe(true);
      if (!Player.bladeburner) throw new Error("Bladeburner init failed");
      Player.bladeburner.rank = 5000;
      Player.bladeburner.skillPoints = 500;
      ns.bladeburner.upgradeSkill("Blade's Intuition", 15);
      ns.bladeburner.upgradeSkill("Overclock", 15);
      ns.bladeburner.upgradeSkill("Reaper", 10);
      ns.bladeburner.startAction("Contracts", "Tracking");

      // 3. Corporation: Agriculture + Expanded Tobacco Product Division
      expect(ns.corporation.createCorporation("EndgameCorp", true)).toBe(true);
      ns.corporation.purchaseUnlock("Smart Supply");
      ns.corporation.expandIndustry("Agriculture", "AgriDiv");
      ns.corporation.upgradeWarehouse("AgriDiv", "Sector-12", 2);
      ns.corporation.setSmartSupply("AgriDiv", "Sector-12", true);
      ns.corporation.hireEmployee("AgriDiv", "Sector-12", "Operations");
      ns.corporation.hireEmployee("AgriDiv", "Sector-12", "Engineer");
      ns.corporation.hireEmployee("AgriDiv", "Sector-12", "Business");
      ns.corporation.sellMaterial("AgriDiv", "Sector-12", "Food", "MAX", "MP");
      ns.corporation.sellMaterial("AgriDiv", "Sector-12", "Plants", "MAX", "MP");

      ns.corporation.expandIndustry("Tobacco", "TobaccoDiv");
      ns.corporation.upgradeWarehouse("TobaccoDiv", "Sector-12", 4);
      ns.corporation.setSmartSupply("TobaccoDiv", "Sector-12", true);
      ns.corporation.upgradeOfficeSize("TobaccoDiv", "Sector-12", 6);
      const jobs = [
        "Operations",
        "Engineer",
        "Business",
        "Management",
        "Research & Development",
        "Operations",
        "Engineer",
        "Business",
        "Management",
      ] as const;
      for (const job of jobs) {
        ns.corporation.hireEmployee("TobaccoDiv", "Sector-12", job);
      }
      ns.corporation.makeProduct("TobaccoDiv", "Sector-12", "Smoke-v1", 1e9, 1e9);
      for (let a = 0; a < 5; a++) {
        ns.corporation.hireAdVert("TobaccoDiv");
      }

      // 4. Sleeves working across diverse tasks
      if (Player.sleeves.length >= 1) ns.sleeve.setToShockRecovery(0);
      if (Player.sleeves.length >= 2) ns.sleeve.setToSynchronize(1);
      if (Player.sleeves.length >= 3) ns.sleeve.setToCommitCrime(2, "Mug");
      if (Player.sleeves.length >= 4) ns.sleeve.setToUniversityCourse(3, "Rothman University", "Computer Science");

      const startPlaytime = Player.totalPlaytime;
      let productSelling = false;
      let bbStamUtilSum = 0;
      let bbStamSamples = 0;
      let midRunVerified = false;
      const rows: EndgameCheckpoint[] = [];

      for (let step = 1; step <= totalSteps; step++) {
        simTimeMs += STEP_MS;
        jest.setSystemTime(simTimeMs);
        Engine.updateGame(STEP_CYCLES);

        if (step % 12 === 0) {
          runAdaptiveHackingMinute(64);
        }

        if (step % 60 === 0) {
          const gang = Player.gang;
          const bb = Player.bladeburner;
          const corp = Player.corporation;
          if (!gang || !bb || !corp) throw new Error("Expected active endgame subsystems");

          // Gang dynamic recruitment + delayed warfare engagement at 6h (or 2h smoke)
          if (gang.members.length < 12 && ns.gang.canRecruitMember()) {
            const nextName = `eg-m${gang.members.length}`;
            if (ns.gang.recruitMember(nextName)) {
              const added = gang.members.find((m) => m.name === nextName);
              if (added) {
                ns.gang.setMemberTask(nextName, "Train Combat");
                added.gainExperience(50_000);
                added.updateSkillLevels();
                expect(added.str).toBeGreaterThan(1);
              }
              ns.gang.purchaseEquipment(nextName, "Baseball Bat");
              ns.gang.purchaseEquipment(nextName, "Bulletproof Vest");
              ns.gang.purchaseEquipment(nextName, "Bionic Arms");
              ns.gang.setMemberTask(
                nextName,
                gang.members.length % 3 === 0 ? "Territory Warfare" : "Human Trafficking",
              );
            }
          }
          const engageHour = isFullBalance ? 6 : 2;
          if (step >= engageHour * STEPS_PER_HOUR && !gang.territoryWarfareEngaged) {
            gang.territoryWarfareEngaged = true;
          }

          // Bladeburner stamina + contract/op rotation
          const maxStam = bb.maxStamina;
          const stamRatio = maxStam > 0 ? bb.stamina / maxStam : 1;
          bbStamUtilSum += stamRatio;
          bbStamSamples++;
          if (stamRatio < 0.55 && bb.action?.name !== "Hyperbolic Regeneration Chamber") {
            ns.bladeburner.startAction("General", "Hyperbolic Regeneration Chamber");
          } else if (stamRatio >= 0.88 && bb.action?.name !== "Investigation" && bb.action?.name !== "Tracking") {
            if (!ns.bladeburner.startAction("Operations", "Investigation")) {
              if (!ns.bladeburner.startAction("Contracts", "Tracking")) {
                ns.bladeburner.startAction("General", "Training");
              }
            }
          }

          // Corporation product completion check -> start selling Smoke-v1
          if (!productSelling) {
            const tobDiv = corp.divisions.get("TobaccoDiv");
            const prod = tobDiv?.products.get("Smoke-v1");
            if (prod && prod.developmentProgress >= 100) {
              ns.corporation.sellProduct("TobaccoDiv", "Sector-12", "Smoke-v1", "MAX", "MP", true);
              productSelling = true;
            }
          }
        }

        // Mid-run 24h (or 2h smoke) save -> full singleton reset -> load exactness check
        if (step === midRunStep) {
          const preMoney = Player.money;
          const prePlaytime = Player.totalPlaytime;
          const preRespect = Player.gang?.respect ?? 0;
          const preBbRank = Player.bladeburner?.rank ?? 0;
          const preCorpFunds = Player.corporation?.funds ?? 0;

          const saveBytes = await getSaveData();

          setupBasicTestingEnvironment();
          deleteStockMarket();
          Aliases.clear();
          GlobalAliases.clear();
          resetGangs();
          Object.assign(InfiltrationState, InfiltrationStateDefault);
          suppressHeadlessPopupsAndAutosave();

          const ok = await loadGame(saveBytes);
          expect(ok).toBe(true);
          if (StockMarket.lastUpdate > 0) {
            initSymbolToStockMap();
          }
          suppressHeadlessPopupsAndAutosave();
          resetEngineCounters();
          ns = getNS();

          expect(Player.money).toBe(preMoney);
          expect(Player.totalPlaytime).toBe(prePlaytime);
          expect(Player.gang?.respect).toBe(preRespect);
          expect(Player.bladeburner?.rank).toBe(preBbRank);
          expect(Player.corporation?.funds).toBe(preCorpFunds);
          midRunVerified = true;
        }

        if (step % STEPS_PER_HOUR === 0) {
          const hour = step / STEPS_PER_HOUR;
          const gang = Player.gang;
          const bb = Player.bladeburner;
          const corp = Player.corporation;
          if (!gang || !bb || !corp) throw new Error("Missing endgame subsystem during hourly check");

          let terrSum = 0;
          for (const g of Object.values(AllGangs)) {
            expect(Number.isFinite(g.power)).toBe(true);
            expect(Number.isFinite(g.territory)).toBe(true);
            expect(g.territory).toBeGreaterThanOrEqual(0);
            expect(g.territory).toBeLessThanOrEqual(1 + 1e-9);
            terrSum += g.territory;
          }
          expect(terrSum).toBeCloseTo(1, 5);
          expect(Number.isFinite(gang.respect)).toBe(true);
          expect(Number.isFinite(gang.wanted)).toBe(true);
          expect(Number.isFinite(bb.rank)).toBe(true);
          expect(Number.isFinite(bb.stamina)).toBe(true);
          expect(bb.stamina).toBeGreaterThanOrEqual(0);
          expect(bb.stamina).toBeLessThanOrEqual(bb.maxStamina + 1e-6);
          expect(Number.isFinite(corp.funds)).toBe(true);
          expect(Number.isFinite(corp.revenue)).toBe(true);
          expect(Number.isFinite(corp.expenses)).toBe(true);
          for (const s of Player.sleeves) {
            expect(Number.isFinite(s.shock)).toBe(true);
            expect(s.shock).toBeGreaterThanOrEqual(0);
            expect(s.shock).toBeLessThanOrEqual(100);
            expect(Number.isFinite(s.sync)).toBe(true);
            expect(s.sync).toBeGreaterThanOrEqual(0);
            expect(s.sync).toBeLessThanOrEqual(100);
          }

          if (checkpointHours.has(hour)) {
            const contractsDone = Object.values(bb.contracts).reduce((acc, c) => acc + c.successes, 0);
            const opsDone = Object.values(bb.operations).reduce((acc, o) => acc + o.successes, 0);
            const tobResearch = corp.divisions.get("TobaccoDiv")?.researchPoints ?? 0;
            const agriResearch = corp.divisions.get("AgriDiv")?.researchPoints ?? 0;
            rows.push({
              hour,
              totalCash: Player.money,
              hackingCum: Player.moneySourceA.hacking,
              gangRespect: gang.respect,
              gangMoneyPerSec: gang.moneyGainRate * (1000 / CONSTANTS.MilliPerCycle),
              gangWantedPenalty: gang.getWantedPenalty(),
              gangPower: AllGangs[FactionName.SlumSnakes].power,
              gangTerritoryPct: AllGangs[FactionName.SlumSnakes].territory * 100,
              gangTerritorySum: terrSum,
              gangMembers: gang.members.length,
              corpFunds: corp.funds,
              corpRevPerSec: corp.revenue,
              corpExpPerSec: corp.expenses,
              corpNetPerSec: corp.revenue - corp.expenses,
              corpResearch: tobResearch + agriResearch,
              bbRank: bb.rank,
              bbSkillPts: bb.skillPoints,
              bbStamUtilPct: bbStamSamples > 0 ? (bbStamUtilSum / bbStamSamples) * 100 : 100,
              bbContractsDone: contractsDone,
              bbOpsDone: opsDone,
              sleeve0Shock: Player.sleeves[0]?.shock ?? 0,
              sleeve1Sync: Player.sleeves[1]?.sync ?? 0,
              sleeveCrimeMoney: Player.moneySourceA.crime,
            });
          }
        }
      }

      expect(midRunVerified).toBe(true);
      expect(caughtEngineErrors).toStrictEqual([]);
      expect(Player.totalPlaytime - startPlaytime).toBe(totalSteps * STEP_MS);
      expect(Player.bladeburner?.rank ?? 0).toBeGreaterThan(5000);
      expect(Player.corporation?.revenue ?? 0).toBeGreaterThan(0);

      if (isFullBalance) {
        const lines = [
          `\n=== PROFILE B1: 48h Integrated Endgame (with 24h Save/Reset/Load Continuity) ===`,
          "| Hr | Gang Resp | Gang $/s | WantPen | Gang Pwr (Terr%) | Corp Net/s (Funds) | Corp Res | BB Rank (Ops/Ctr) | Stam% | S0 Shk / S1 Syn |",
          "| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
          ...rows.map(
            (r) =>
              `| ${r.hour}h | ${fmt(r.gangRespect)} | ${fmt(r.gangMoneyPerSec)} | ${r.gangWantedPenalty.toFixed(
                3,
              )} | ${fmt(r.gangPower)} (${r.gangTerritoryPct.toFixed(1)}%) | ${fmt(r.corpNetPerSec)} (${fmt(
                r.corpFunds,
              )}) | ${fmt(r.corpResearch)} | ${fmt(r.bbRank)} (${r.bbOpsDone}/${
                r.bbContractsDone
              }) | ${r.bbStamUtilPct.toFixed(0)}% | ${r.sleeve0Shock.toFixed(1)} / ${r.sleeve1Sync.toFixed(1)} |`,
          ),
          "",
        ];
        process.stdout.write(lines.join("\n"));
      }
    } finally {
      randSpy.mockRestore();
    }
  }, 180_000);

  test("Profile B2: 48h Endgame Balance Sweeps (Gang 3-Way Early/Delayed/Hacking + Corp Bare Agri vs Expanded Tobacco)", () => {
    const totalHours = isFullBalance ? 48 : 4;
    const totalSteps = totalHours * STEPS_PER_HOUR;
    const checkpointHours = new Set<number>(isFullBalance ? FULL_CHECKPOINT_HOURS : SMOKE_CHECKPOINT_HOURS);
    const seed = 0x48b20001;

    const runGangVariant = (variant: "combat_early" | "combat_delayed" | "hacking_delayed"): GangSweepRow[] => {
      let simTimeMs = 1_710_400_000_000;
      jest.setSystemTime(simTimeMs);
      const randSpy = jest.spyOn(Math, "random").mockImplementation(createSeededRandom(seed));
      try {
        setupBasicTestingEnvironment();
        for (const sf of validBitNodes) {
          Player.sourceFiles.set(sf, 3);
        }
        const nsInit = getNS();
        nsInit.singularity.b1tflum3(1);
        suppressHeadlessPopupsAndAutosave();
        resetEngineCounters();
        Player.money = 1e12;
        Player.karma = -60_000;

        const ns = getNS();
        const isHacking = variant === "hacking_delayed";
        const fac = isHacking ? FactionName.NiteSec : FactionName.SlumSnakes;
        joinFaction(Factions[fac]);
        expect(ns.gang.createGang(fac)).toBe(true);
        const gang = Player.gang;
        if (!gang) throw new Error("Gang failed to initialize");

        const initialExp = 25_000;
        const trainTask = isHacking ? "Train Hacking" : "Train Combat";
        const equip: readonly GangMemberUpgradeName[] = isHacking
          ? [
              GangMemberUpgradeNameEnum.BitWire,
              GangMemberUpgradeNameEnum.Neuralstimulator,
              GangMemberUpgradeNameEnum.DataJack,
            ]
          : [GangMemberUpgradeNameEnum.Bat, GangMemberUpgradeNameEnum.Vest, GangMemberUpgradeNameEnum.BionicArms];
        const respectTask = isHacking ? "Cyberterrorism" : "Terrorism";
        const moneyTask = isHacking ? "Money Laundering" : "Human Trafficking";

        for (let i = 0; i < 3; i++) {
          const name = `g-${i}`;
          ns.gang.recruitMember(name);
          ns.gang.setMemberTask(name, trainTask);
          gang.members[i].gainExperience(initialExp);
          gang.members[i].updateSkillLevels();
          expect(isHacking ? gang.members[i].hack : gang.members[i].str).toBeGreaterThan(1);
          for (const eq of equip) ns.gang.purchaseEquipment(name, eq);
        }
        ns.gang.setMemberTask("g-0", respectTask);
        ns.gang.setMemberTask("g-1", moneyTask);
        ns.gang.setMemberTask("g-2", "Territory Warfare");
        gang.territoryWarfareEngaged = variant === "combat_early";

        const engageHour = isFullBalance ? 6 : 2;
        const rows: GangSweepRow[] = [];

        for (let step = 1; step <= totalSteps; step++) {
          simTimeMs += STEP_MS;
          jest.setSystemTime(simTimeMs);
          Engine.updateGame(STEP_CYCLES);

          if (step % 60 === 0) {
            if (gang.members.length < 12 && ns.gang.canRecruitMember()) {
              const name = `g-${gang.members.length}`;
              if (ns.gang.recruitMember(name)) {
                const added = gang.members.find((m) => m.name === name);
                if (added) {
                  ns.gang.setMemberTask(name, trainTask);
                  added.gainExperience(initialExp);
                  added.updateSkillLevels();
                  expect(isHacking ? added.hack : added.str).toBeGreaterThan(1);
                }
                for (const eq of equip) ns.gang.purchaseEquipment(name, eq);
                const task =
                  gang.members.length % 3 === 0
                    ? "Territory Warfare"
                    : gang.members.length % 2 === 0
                    ? moneyTask
                    : respectTask;
                ns.gang.setMemberTask(name, task);
              }
            }
            if (variant !== "combat_early" && step >= engageHour * STEPS_PER_HOUR && !gang.territoryWarfareEngaged) {
              gang.territoryWarfareEngaged = true;
            }
          }

          if (step % STEPS_PER_HOUR === 0) {
            const hour = step / STEPS_PER_HOUR;
            let terrSum = 0;
            for (const g of Object.values(AllGangs)) {
              expect(Number.isFinite(g.power)).toBe(true);
              expect(Number.isFinite(g.territory)).toBe(true);
              terrSum += g.territory;
            }
            expect(terrSum).toBeCloseTo(1, 5);

            if (checkpointHours.has(hour)) {
              rows.push({
                hour,
                respect: gang.respect,
                moneyPerSec: gang.moneyGainRate * (1000 / CONSTANTS.MilliPerCycle),
                wantedPenalty: gang.getWantedPenalty(),
                power: AllGangs[fac].power,
                territoryPct: AllGangs[fac].territory * 100,
                members: gang.members.length,
              });
            }
          }
        }
        return rows;
      } finally {
        randSpy.mockRestore();
      }
    };

    const runCorpVariant = (expandedTobacco: boolean): CorpSweepRow[] => {
      let simTimeMs = 1_710_500_000_000;
      jest.setSystemTime(simTimeMs);
      const randSpy = jest.spyOn(Math, "random").mockImplementation(createSeededRandom(seed));
      try {
        setupBasicTestingEnvironment();
        for (const sf of validBitNodes) {
          Player.sourceFiles.set(sf, 3);
        }
        const nsInit = getNS();
        nsInit.singularity.b1tflum3(1);
        suppressHeadlessPopupsAndAutosave();
        resetEngineCounters();
        Player.money = 1e12;

        const ns = getNS();
        expect(ns.corporation.createCorporation("SweepCorp", true)).toBe(true);
        const corp = Player.corporation;
        if (!corp) throw new Error("Corp init failed");
        const initialSeed = corp.funds;

        ns.corporation.purchaseUnlock("Smart Supply");
        ns.corporation.expandIndustry("Agriculture", "AgriDiv");
        ns.corporation.upgradeWarehouse("AgriDiv", "Sector-12", 2);
        ns.corporation.setSmartSupply("AgriDiv", "Sector-12", true);
        ns.corporation.hireEmployee("AgriDiv", "Sector-12", "Operations");
        ns.corporation.hireEmployee("AgriDiv", "Sector-12", "Engineer");
        ns.corporation.hireEmployee("AgriDiv", "Sector-12", "Business");
        ns.corporation.sellMaterial("AgriDiv", "Sector-12", "Food", "MAX", "MP");
        ns.corporation.sellMaterial("AgriDiv", "Sector-12", "Plants", "MAX", "MP");

        if (expandedTobacco) {
          ns.corporation.expandIndustry("Tobacco", "TobaccoDiv");
          ns.corporation.upgradeWarehouse("TobaccoDiv", "Sector-12", 4);
          ns.corporation.setSmartSupply("TobaccoDiv", "Sector-12", true);
          ns.corporation.upgradeOfficeSize("TobaccoDiv", "Sector-12", 6);
          const jobs = [
            "Operations",
            "Engineer",
            "Business",
            "Management",
            "Research & Development",
            "Operations",
            "Engineer",
            "Business",
            "Management",
          ] as const;
          for (const job of jobs) ns.corporation.hireEmployee("TobaccoDiv", "Sector-12", job);
          ns.corporation.makeProduct("TobaccoDiv", "Sector-12", "Cig-1", 1e9, 1e9);
          for (let a = 0; a < 5; a++) ns.corporation.hireAdVert("TobaccoDiv");
        }

        const capitalInvested = Math.max(1, initialSeed - corp.funds);
        const fundsAfterSetup = corp.funds;
        let sellingProduct = false;
        const rows: CorpSweepRow[] = [];

        for (let step = 1; step <= totalSteps; step++) {
          simTimeMs += STEP_MS;
          jest.setSystemTime(simTimeMs);
          Engine.updateGame(STEP_CYCLES);

          if (expandedTobacco && !sellingProduct && step % 60 === 0) {
            const prod = corp.divisions.get("TobaccoDiv")?.products.get("Cig-1");
            if (prod && prod.developmentProgress >= 100) {
              ns.corporation.sellProduct("TobaccoDiv", "Sector-12", "Cig-1", "MAX", "MP", true);
              sellingProduct = true;
            }
          }

          if (step % STEPS_PER_HOUR === 0) {
            const hour = step / STEPS_PER_HOUR;
            expect(Number.isFinite(corp.funds)).toBe(true);
            expect(Number.isFinite(corp.revenue)).toBe(true);
            expect(Number.isFinite(corp.expenses)).toBe(true);

            if (checkpointHours.has(hour)) {
              const totalRes = [...corp.divisions.values()].reduce((acc, d) => acc + d.researchPoints, 0);
              const cumProfit = corp.funds - fundsAfterSetup;
              rows.push({
                hour,
                funds: corp.funds,
                revPerSec: corp.revenue,
                expPerSec: corp.expenses,
                netPerSec: corp.revenue - corp.expenses,
                roiPct: (cumProfit / capitalInvested) * 100,
                research: totalRes,
              });
            }
          }
        }
        return rows;
      } finally {
        randSpy.mockRestore();
      }
    };

    const combatEarly = runGangVariant("combat_early");
    const combatDelayed = runGangVariant("combat_delayed");
    const hackingDelayed = runGangVariant("hacking_delayed");
    const corpBareAgri = runCorpVariant(false);
    const corpTobacco = runCorpVariant(true);

    expect(caughtEngineErrors).toStrictEqual([]);
    expect(combatEarly.length).toBeGreaterThan(0);
    expect(combatDelayed.length).toBeGreaterThan(0);
    expect(hackingDelayed.length).toBeGreaterThan(0);
    expect(corpBareAgri.length).toBeGreaterThan(0);
    expect(corpTobacco.length).toBeGreaterThan(0);

    if (isFullBalance) {
      const lines = [
        "\n=== PROFILE B2a: 48h Gang 3-Way Sweep (Combat Early vs Combat Delayed vs Hacking Delayed) ===",
        "| Hr | Early: Pwr (Terr%, $/s, Mem) | Delayed: Pwr (Terr%, $/s, Mem) | Hacking: Pwr (Terr%, $/s, Mem) |",
        "| ---: | :--- | :--- | :--- |",
        ...combatEarly.map((e, i) => {
          const d = combatDelayed[i];
          const h = hackingDelayed[i];
          return `| ${e.hour}h | ${fmt(e.power)} (${e.territoryPct.toFixed(1)}%, ${fmt(e.moneyPerSec)}/s, ${
            e.members
          }m) | ${fmt(d.power)} (${d.territoryPct.toFixed(1)}%, ${fmt(d.moneyPerSec)}/s, ${d.members}m) | ${fmt(
            h.power,
          )} (${h.territoryPct.toFixed(1)}%, ${fmt(h.moneyPerSec)}/s, ${h.members}m) |`;
        }),
        "\n=== PROFILE B2b: 48h Corporation 2-Way Sweep (Bare Agriculture vs Expanded Agri+Tobacco Product) ===",
        "| Hr | Bare Agri: Net/s (Rev/Exp, ROI%, Res) | Expanded Tobacco: Net/s (Rev/Exp, ROI%, Res) |",
        "| ---: | :--- | :--- |",
        ...corpBareAgri.map((a, i) => {
          const t = corpTobacco[i];
          return `| ${a.hour}h | ${fmt(a.netPerSec)}/s (${fmt(a.revPerSec)}/${fmt(a.expPerSec)}, ${a.roiPct.toFixed(
            3,
          )}%, ${fmt(a.research)}rp) | ${fmt(t.netPerSec)}/s (${fmt(t.revPerSec)}/${fmt(
            t.expPerSec,
          )}, ${t.roiPct.toFixed(3)}%, ${fmt(t.research)}rp) |`;
        }),
        "",
      ];
      process.stdout.write(lines.join("\n"));
    }
  }, 180_000);

  test("Profile B3: Corporation Tobacco Product Wilson x AdVert + Market-TA.II 48h empirical bifurcation curve", () => {
    const isFullBalance = process.env.RUN_BALANCE === "1";
    const totalHours = isFullBalance ? 48 : 4;
    const CORP_STEP_CYCLES = 10; // Exact 1 Corp state cycle (2s); 5 steps = 1 full 10s market cycle
    const CORP_STEP_MS = CORP_STEP_CYCLES * CONSTANTS.MilliPerCycle;
    const MARKET_CYCLES_PER_HOUR = 360;
    const totalMarketCycles = totalHours * MARKET_CYCLES_PER_HOUR;
    const checkpointHours = new Set(
      isFullBalance ? [1, 2, 4, 6, 8, 10, 12, 16, 20, 24, 28, 32, 36, 40, 44, 48] : [1, 2, 4],
    );
    const allCities: readonly CityName[] = [
      CityName.Aevum,
      CityName.Sector12,
      CityName.Chongqing,
      CityName.NewTokyo,
      CityName.Ishima,
      CityName.Volhaven,
    ];
    const nonDefaultCities: readonly CityName[] = allCities.filter((c) => c !== CityName.Sector12);
    const nonHqCities: readonly CityName[] = allCities.filter((c) => c !== CityName.Aevum);
    const jobCycle: readonly CorpEmployeePosition[] = [
      "Operations",
      "Engineer",
      "Business",
      "Management",
      "Research & Development",
    ];
    const supportUpgrades: readonly CorpUpgradeName[] = [
      CorpUpgradeName.SmartFactories,
      CorpUpgradeName.SmartStorage,
      CorpUpgradeName.ABCSalesBots,
      CorpUpgradeName.FocusWires,
      CorpUpgradeName.NeuralAccelerators,
      CorpUpgradeName.SpeechProcessorImplants,
      CorpUpgradeName.NuoptimalNootropicInjectorImplants,
      CorpUpgradeName.ProjectInsight,
    ];
    const researchOrder: readonly CorpResearchName[] = [
      "Hi-Tech R&D Laboratory",
      "Market-TA.I",
      "Market-TA.II",
      "uPgrade: Fulcrum",
      "uPgrade: Capacity.I",
      "uPgrade: Capacity.II",
    ];

    interface BifurcationRow {
      hour: number;
      wilson: number;
      adVerts: number;
      awareness: number;
      popularity: number;
      products: number;
      topRating: number;
      revPerSec: number;
      funds: number;
      log10RevSlopePerHr: number;
      hasTA2: boolean;
      fundingRound: number;
    }

    // --- Scenario B3a: Organic 48h self-funded ($150B + organic Investor Rounds 1-4) Agri+Tobacco climb ---
    let simTimeMs = 1_710_600_000_000;
    jest.setSystemTime(simTimeMs);
    const randSpy = jest.spyOn(Math, "random").mockImplementation(createSeededRandom(0x51a7b3c9));

    let marketTa2Hour: number | null = null;
    let wilson81Hour: number | null = null;
    let takeoff10xHour: number | null = null;
    let ceilingHour: number | null = null;
    let ceilingSnapshot: BifurcationRow | null = null;
    const milestoneHours: Record<string, number> = {};
    const revMilestones: readonly [string, number][] = [
      ["1e9/s", 1e9],
      ["1e12/s", 1e12],
      ["1e15/s", 1e15],
      ["1e18/s", 1e18],
      ["1e24/s", 1e24],
      ["1e33/s", 1e33],
      ["1e50/s", 1e50],
      ["1e100/s", 1e100],
      ["1e200/s", 1e200],
    ];
    const rows: BifurcationRow[] = [];
    const wilsonWindowRows: BifurcationRow[] = [];
    const acceptedRounds: string[] = [];

    try {
      setupBasicTestingEnvironment();
      resetIndustryResearchTrees();
      for (const sf of validBitNodes) {
        Player.sourceFiles.set(sf, 3);
      }
      const nsInit = getNS();
      nsInit.singularity.b1tflum3(1);
      resetIndustryResearchTrees();
      suppressHeadlessPopupsAndAutosave();
      resetEngineCounters();
      Player.money = 1e12;

      const ns = getNS();
      // Literal organic self-funded $150B startup (zero artificial cash injection)
      expect(ns.corporation.createCorporation("BifurcationCorp", true)).toBe(true);
      const corp = Player.corporation;
      if (!corp) throw new Error("Corp init failed");

      // Phase 1 (within $150B budget): Smart Supply + 6-city Agriculture bootstrap
      ns.corporation.purchaseUnlock("Smart Supply");
      ns.corporation.expandIndustry("Agriculture", "AgriDiv");
      const agriDiv = corp.divisions.get("AgriDiv");
      if (!agriDiv) throw new Error("AgriDiv init failed");

      for (const city of nonDefaultCities) {
        ns.corporation.expandCity("AgriDiv", city);
        ns.corporation.purchaseWarehouse("AgriDiv", city);
      }
      for (const city of allCities) {
        ns.corporation.setSmartSupply("AgriDiv", city, true);
        ns.corporation.upgradeWarehouse("AgriDiv", city, 2);
        ns.corporation.hireEmployee("AgriDiv", city, "Operations");
        ns.corporation.hireEmployee("AgriDiv", city, "Engineer");
        ns.corporation.hireEmployee("AgriDiv", city, "Business");
        ns.corporation.sellMaterial("AgriDiv", city, "Food", "MAX", "MP");
        ns.corporation.sellMaterial("AgriDiv", city, "Plants", "MAX", "MP");
      }
      ns.corporation.hireAdVert("AgriDiv");
      for (const city of allCities) {
        if (corp.funds > 2e9) {
          ns.corporation.bulkPurchase("AgriDiv", city, "Hardware", 125);
          ns.corporation.bulkPurchase("AgriDiv", city, "AI Cores", 75);
          ns.corporation.bulkPurchase("AgriDiv", city, "Real Estate", 27000);
        }
      }

      let div = corp.divisions.get("TobaccoDiv") ?? null;
      let productSeq = 0;

      const configuredProducts = new Set<string>();
      const productPriceMult = new Map<string, number>();
      const ta2EnabledProducts = new Set<string>();
      // Round 1 threshold aligned with Phase 2's $120B TobaccoDiv launch gate (bare 6-city AgriDiv
      // Round 1 offers naturally span ~$130B-$145B depending on employee/market PRNG stream).
      const roundMinOffers = [120e9, 2e12, 100e12, 10e15];
      let prevHourRev = 0;
      let lastLoggedWilson = -1;

      const snapshotRow = (hour: number, slope: number): BifurcationRow => {
        let topRating = 0;
        if (div) {
          for (const prod of div.products.values()) {
            if (prod.rating > topRating) topRating = prod.rating;
          }
        }
        return {
          hour,
          wilson: ns.corporation.getUpgradeLevel(CorpUpgradeName.WilsonAnalytics),
          adVerts: div?.numAdVerts ?? 0,
          awareness: div?.awareness ?? 0,
          popularity: div?.popularity ?? 0,
          products: div?.products.size ?? 0,
          topRating,
          revPerSec: corp.revenue,
          funds: corp.funds,
          log10RevSlopePerHr: slope,
          hasTA2: div ? div.hasResearch("Market-TA.II") : false,
          fundingRound: corp.fundingRound,
        };
      };

      for (let mc = 1; mc <= totalMarketCycles; mc++) {
        for (let s = 0; s < 5; s++) {
          simTimeMs += CORP_STEP_MS;
          jest.setSystemTime(simTimeMs);
          Engine.updateGame(CORP_STEP_CYCLES);
        }

        const hourFrac = mc / MARKET_CYCLES_PER_HOUR;

        // 0. Organic private Investor Funding Rounds 1-4 (real Bitburner progression)
        if (!corp.public && corp.fundingRound < 4) {
          const offer = ns.corporation.getInvestmentOffer();
          const target = roundMinOffers[corp.fundingRound] ?? 1e16;
          if (offer.funds >= target) {
            ns.corporation.acceptInvestmentOffer();
            acceptedRounds.push(`R${corp.fundingRound}@${hourFrac.toFixed(2)}h(${fmt(offer.funds)})`);
          }
        }

        // Phase 2: Once funds >= $120B (right after Round 1), launch 6-city Tobacco division
        if (div === null && corp.funds >= 120e9) {
          ns.corporation.purchaseUnlock("Export");
          ns.corporation.expandIndustry("Tobacco", "TobaccoDiv");
          div = corp.divisions.get("TobaccoDiv") ?? null;
          if (!div) throw new Error("TobaccoDiv init failed");
          for (const city of nonDefaultCities) {
            ns.corporation.expandCity("TobaccoDiv", city);
            ns.corporation.purchaseWarehouse("TobaccoDiv", city);
          }
          for (const city of allCities) {
            ns.corporation.setSmartSupply("TobaccoDiv", city, true);
            ns.corporation.setSmartSupplyOption("TobaccoDiv", city, "Plants", "imports");
            ns.corporation.exportMaterial("AgriDiv", city, "TobaccoDiv", city, "Plants", "MAX");
            if (city === CityName.Aevum) {
              ns.corporation.hireEmployee("TobaccoDiv", city, "Operations");
              ns.corporation.hireEmployee("TobaccoDiv", city, "Engineer");
              ns.corporation.hireEmployee("TobaccoDiv", city, "Management");
            } else {
              ns.corporation.hireEmployee("TobaccoDiv", city, "Operations");
              ns.corporation.hireEmployee("TobaccoDiv", city, "Research & Development");
              ns.corporation.hireEmployee("TobaccoDiv", city, "Research & Development");
            }
          }
          productSeq = 1;
          ns.corporation.makeProduct("TobaccoDiv", CityName.Aevum, `Tobacco-v${productSeq}`, 1e9, 1e9);
        }

        // 1. Employee energy/morale upkeep across active divisions
        const activeDivs = div ? [agriDiv, div] : [agriDiv];
        for (const d of activeDivs) {
          for (const city of allCities) {
            const office = d.offices[city];
            if (!office) continue;
            if (office.avgEnergy < 95 && corp.funds > office.numEmployees * 500_000) {
              ns.corporation.buyTea(d.name, city);
            }
            if (office.avgMorale < 95 && corp.funds > office.numEmployees * 500_000) {
              ns.corporation.throwParty(d.name, city, 500_000);
            }
          }
        }

        if (div === null) {
          if (mc % MARKET_CYCLES_PER_HOUR === 0) {
            const hour = mc / MARKET_CYCLES_PER_HOUR;
            prevHourRev = corp.revenue;
            if (checkpointHours.has(hour)) rows.push(snapshotRow(hour, 0));
          }
          continue;
        }

        // 2. Research unlocks (preserve RP buffer for sciMult after Market-TA.II)
        for (const res of researchOrder) {
          if (div.hasResearch(res)) continue;
          const cost = ns.corporation.getResearchCost("TobaccoDiv", res);
          const bufferMult =
            res === "Hi-Tech R&D Laboratory" || res === "Market-TA.I" || res === "Market-TA.II" ? 1.05 : 3.0;
          if (div.researchPoints >= cost * bufferMult) {
            ns.corporation.research("TobaccoDiv", res);
            if (res === "Market-TA.II" && marketTa2Hour === null) {
              marketTa2Hour = hourFrac;
            }
          }
          break;
        }

        // 3. Product sales + pre-TA.II dynamic markup pricing + Market-TA.II + continuous product pipeline
        const hasTA2 = div.hasResearch("Market-TA.II");
        let developing = false;
        let weakestName: string | null = null;
        let weakestRating = Infinity;

        for (const prod of div.products.values()) {
          if (prod.developmentProgress < 100) {
            developing = true;
          } else {
            if (!configuredProducts.has(prod.name)) {
              const initMult = 32;
              productPriceMult.set(prod.name, initMult);
              ns.corporation.sellProduct("TobaccoDiv", CityName.Aevum, prod.name, "MAX", `MP*${initMult}`, true);
              configuredProducts.add(prod.name);
            }
            if (hasTA2) {
              if (!ta2EnabledProducts.has(prod.name)) {
                ns.corporation.sellProduct("TobaccoDiv", CityName.Aevum, prod.name, "MAX", "MP", true);
                ns.corporation.setProductMarketTA2("TobaccoDiv", prod.name, true);
                ta2EnabledProducts.add(prod.name);
              }
            } else {
              const cd = prod.cityData[CityName.Aevum];
              let mult = productPriceMult.get(prod.name) ?? 32;
              if (cd.productionAmount > 0) {
                if (cd.actualSellAmount >= cd.productionAmount * 0.98 && cd.stored <= cd.productionAmount * 15) {
                  mult = Math.min(mult * 1.5, 1e12);
                } else if (cd.actualSellAmount < cd.productionAmount * 0.9) {
                  mult = Math.max(1, mult * 0.8);
                }
                productPriceMult.set(prod.name, mult);
                ns.corporation.sellProduct(
                  "TobaccoDiv",
                  CityName.Aevum,
                  prod.name,
                  "MAX",
                  `MP*${mult.toFixed(2)}`,
                  true,
                );
              }
            }
            if (prod.rating < weakestRating) {
              weakestRating = prod.rating;
              weakestName = prod.name;
            }
          }
        }

        const numericalSafe = corp.funds < 1e285 && corp.revenue < 1e285 && div.awareness < 1e285;
        if (!numericalSafe && ceilingHour === null) {
          ceilingHour = hourFrac;
          ceilingSnapshot = snapshotRow(hourFrac, 0);
        }

        if (!developing && numericalSafe && corp.funds > 2e9) {
          if (div.products.size >= div.maxProducts && weakestName !== null) {
            ns.corporation.discontinueProduct("TobaccoDiv", weakestName);
            configuredProducts.delete(weakestName);
            productPriceMult.delete(weakestName);
            ta2EnabledProducts.delete(weakestName);
          }
          productSeq++;
          const invest = Math.min(Math.max(1e9, corp.funds * 0.05), 1e250);
          ns.corporation.makeProduct("TobaccoDiv", CityName.Aevum, `Tobacco-v${productSeq}`, invest, invest);
        }

        // 4. Optimal ROI reinvestment loop: Wilson Analytics x AdVert.Inc + Offices + Warehouses + Upgrades
        if (numericalSafe) {
          for (let buys = 0; buys < 25; buys++) {
            if (corp.funds >= 1e285 || div.awareness >= 1e285) break;
            const wilsonLevel = ns.corporation.getUpgradeLevel(CorpUpgradeName.WilsonAnalytics);
            const wilsonCost = ns.corporation.getUpgradeLevelCost(CorpUpgradeName.WilsonAnalytics);
            const adVertCost = ns.corporation.getHireAdVertCost("TobaccoDiv");

            // Priority 1: Wilson Analytics whenever affordable within 65% of funds (unlocks W>=81 bifurcation)
            if (wilsonCost <= corp.funds * 0.65) {
              ns.corporation.levelUpgrade(CorpUpgradeName.WilsonAnalytics);
              continue;
            }

            // Priority 2: Once supercritical (W>=81), pour cash into self-funding AdVerts
            if (wilsonLevel >= 81 && adVertCost <= corp.funds * 0.7) {
              ns.corporation.hireAdVert("TobaccoDiv");
              continue;
            }

            // Priority 3: Scale Aevum design HQ & satellite R&D offices (drives product rating + sciMult)
            let bought = false;
            const aevumOffice = div.offices[CityName.Aevum];
            if (aevumOffice && aevumOffice.size < 900) {
              const inc = aevumOffice.size < 60 ? 15 : 30;
              const offCost = ns.corporation.getOfficeSizeUpgradeCost("TobaccoDiv", CityName.Aevum, inc);
              if (offCost <= corp.funds * 0.25) {
                ns.corporation.upgradeOfficeSize("TobaccoDiv", CityName.Aevum, inc);
                for (let h = 0; h < inc; h++) {
                  ns.corporation.hireEmployee("TobaccoDiv", CityName.Aevum, jobCycle[h % jobCycle.length]);
                }
                bought = true;
              }
            }
            if (!bought) {
              for (const city of nonHqCities) {
                const satOffice = div.offices[city];
                const targetCap = Math.min(360, Math.max(30, (aevumOffice?.size ?? 30) - 30));
                if (satOffice && satOffice.size < targetCap) {
                  const inc = 15;
                  const offCost = ns.corporation.getOfficeSizeUpgradeCost("TobaccoDiv", city, inc);
                  if (offCost <= corp.funds * 0.12) {
                    ns.corporation.upgradeOfficeSize("TobaccoDiv", city, inc);
                    for (let h = 0; h < inc; h++) {
                      const role: CorpEmployeePosition = h < 4 ? jobCycle[h] : "Research & Development";
                      ns.corporation.hireEmployee("TobaccoDiv", city, role);
                    }
                    bought = true;
                    break;
                  }
                }
              }
            }
            // Priority 4: Cheap global multiplier upgrades (1.06x cost growth)
            if (!bought) {
              let bestUpg: CorpUpgradeName | null = null;
              let bestUpgCost = Infinity;
              for (const upg of supportUpgrades) {
                const c = ns.corporation.getUpgradeLevelCost(upg);
                if (c < bestUpgCost) {
                  bestUpgCost = c;
                  bestUpg = upg;
                }
              }
              if (bestUpg !== null && bestUpgCost <= corp.funds * 0.1) {
                ns.corporation.levelUpgrade(bestUpg);
                bought = true;
              }
            }
            // Priority 5: Warehouses when >75% full
            if (!bought) {
              for (const city of allCities) {
                const wh = div.warehouses[city];
                if (wh && wh.sizeUsed > wh.size * 0.75) {
                  const whCost = ns.corporation.getUpgradeWarehouseCost("TobaccoDiv", city, 15);
                  if (whCost <= corp.funds * 0.12) {
                    ns.corporation.upgradeWarehouse("TobaccoDiv", city, 15);
                    bought = true;
                    break;
                  }
                }
              }
            }
            // Priority 6: Sub-critical AdVerts kept proportional to Wilson cost (prevents early cash starvation)
            if (!bought && adVertCost <= Math.min(corp.funds * 0.2, wilsonCost * 0.25)) {
              ns.corporation.hireAdVert("TobaccoDiv");
              bought = true;
            }
            if (!bought) break;
          }
        }

        const currentWilson = ns.corporation.getUpgradeLevel(CorpUpgradeName.WilsonAnalytics);
        if (wilson81Hour === null && currentWilson >= 81) {
          wilson81Hour = hourFrac;
        }
        if (
          isFullBalance &&
          currentWilson >= 70 &&
          currentWilson <= 95 &&
          currentWilson !== lastLoggedWilson &&
          (currentWilson % 5 === 0 || (currentWilson >= 77 && currentWilson <= 85))
        ) {
          lastLoggedWilson = currentWilson;
          wilsonWindowRows.push(snapshotRow(hourFrac, 0));
        }

        for (const [label, threshold] of revMilestones) {
          if (milestoneHours[label] === undefined && corp.revenue >= threshold) {
            milestoneHours[label] = hourFrac;
          }
        }

        if (mc % MARKET_CYCLES_PER_HOUR === 0) {
          const hour = mc / MARKET_CYCLES_PER_HOUR;
          expect(Number.isFinite(corp.funds)).toBe(true);
          expect(Number.isFinite(corp.revenue)).toBe(true);
          expect(Number.isFinite(div.awareness)).toBe(true);
          expect(Number.isFinite(div.popularity)).toBe(true);

          const logSlope = prevHourRev > 0 && corp.revenue > 0 ? Math.log10(corp.revenue) - Math.log10(prevHourRev) : 0;
          if (takeoff10xHour === null && hasTA2 && prevHourRev >= 1e9 && corp.revenue >= prevHourRev * 10) {
            takeoff10xHour = hour;
          }
          prevHourRev = corp.revenue;

          if (checkpointHours.has(hour)) {
            rows.push(snapshotRow(hour, logSlope));
          }
        }
      }

      expect(caughtEngineErrors).toStrictEqual([]);
      expect(rows.length).toBeGreaterThan(0);
      expect(div).not.toBeNull();
      expect(div?.numAdVerts ?? 0).toBeGreaterThan(0);
      expect(ns.corporation.getUpgradeLevel(CorpUpgradeName.WilsonAnalytics)).toBeGreaterThan(0);
      expect(corp.revenue).toBeGreaterThan(0);
    } finally {
      randSpy.mockRestore();
      resetIndustryResearchTrees();
    }

    // --- Scenario B3b: Controlled Bifurcation Phase-Transition Sweep (W=70 vs W=77 vs W=81, AdVert-only) ---
    interface PhaseSweepResult {
      wilson: number;
      startRev: number;
      endRev: number;
      adVertsBought: number;
      endAwareness: number;
      endPopularity: number;
      log10Gain: number;
      hitCeilingAtMin: number | null;
    }

    const runPhaseSweep = (fixedWilson: number): PhaseSweepResult => {
      let sweepTimeMs = 1_710_700_000_000;
      jest.setSystemTime(sweepTimeMs);
      const sweepRand = jest.spyOn(Math, "random").mockImplementation(createSeededRandom(0x77b1f00d));
      try {
        setupBasicTestingEnvironment();
        resetIndustryResearchTrees();
        for (const sf of validBitNodes) {
          Player.sourceFiles.set(sf, 3);
        }
        const nsInit = getNS();
        nsInit.singularity.b1tflum3(1);
        resetIndustryResearchTrees();
        suppressHeadlessPopupsAndAutosave();
        resetEngineCounters();
        Player.money = 1e12;

        const ns = getNS();
        expect(ns.corporation.createCorporation(`PhaseW${fixedWilson}`, true)).toBe(true);
        const corp = Player.corporation;
        if (!corp) throw new Error("Phase sweep corp init failed");

        corp.funds = 1e20;
        ns.corporation.purchaseUnlock("Smart Supply");
        ns.corporation.expandIndustry("Tobacco", "TobaccoDiv");
        const div = corp.divisions.get("TobaccoDiv");
        if (!div) throw new Error("Phase sweep div init failed");

        for (const city of nonDefaultCities) {
          ns.corporation.expandCity("TobaccoDiv", city);
          ns.corporation.purchaseWarehouse("TobaccoDiv", city);
        }
        for (const city of allCities) {
          ns.corporation.setSmartSupply("TobaccoDiv", city, true);
          ns.corporation.upgradeWarehouse("TobaccoDiv", city, 25);
          const sz = city === CityName.Aevum ? 90 : 30;
          ns.corporation.upgradeOfficeSize("TobaccoDiv", city, sz - 3);
          for (let i = 0; i < sz; i++) {
            ns.corporation.hireEmployee("TobaccoDiv", city, jobCycle[i % jobCycle.length]);
          }
          ns.corporation.bulkPurchase("TobaccoDiv", city, "Real Estate", 10_000);
          ns.corporation.bulkPurchase("TobaccoDiv", city, "Hardware", 1000);
          ns.corporation.bulkPurchase("TobaccoDiv", city, "Robots", 500);
          ns.corporation.bulkPurchase("TobaccoDiv", city, "AI Cores", 500);
        }
        for (const upg of supportUpgrades) {
          for (let k = 0; k < 25; k++) ns.corporation.levelUpgrade(upg);
        }
        div.researchPoints = 2_000_000;
        ns.corporation.research("TobaccoDiv", "Hi-Tech R&D Laboratory");
        ns.corporation.research("TobaccoDiv", "Market-TA.I");
        ns.corporation.research("TobaccoDiv", "Market-TA.II");

        // Purchase exact Wilson Analytics level via real production API so both .level and .value update cleanly
        corp.funds = 1e60;
        for (let w = 0; w < fixedWilson; w++) {
          ns.corporation.levelUpgrade(CorpUpgradeName.WilsonAnalytics);
        }
        // Develop ControlProd organically from 0% -> 100% so creationJobFactors & rating are 100% authentic
        ns.corporation.makeProduct("TobaccoDiv", CityName.Aevum, "ControlProd", 1e12, 1e12);
        const prod = div.products.get("ControlProd");
        if (!prod) throw new Error("ControlProd missing");

        while (!prod.finished) {
          for (let s = 0; s < 5; s++) {
            sweepTimeMs += CORP_STEP_MS;
            jest.setSystemTime(sweepTimeMs);
            Engine.updateGame(CORP_STEP_CYCLES);
          }
          for (const city of allCities) {
            const office = div.offices[city];
            if (office && office.avgEnergy < 95) ns.corporation.buyTea("TobaccoDiv", city);
            if (office && office.avgMorale < 95) ns.corporation.throwParty("TobaccoDiv", city, 500_000);
          }
        }
        ns.corporation.sellProduct("TobaccoDiv", CityName.Aevum, "ControlProd", "MAX", "MP", true);
        ns.corporation.setProductMarketTA2("TobaccoDiv", "ControlProd", true);

        div.awareness = 1e6;
        div.popularity = 1e6;
        div.numAdVerts = 0;

        // Run 3 market cycles to establish clean steady-state Market-TA.II baseline revenue
        for (let w = 0; w < 3; w++) {
          for (let s = 0; s < 5; s++) {
            sweepTimeMs += CORP_STEP_MS;
            jest.setSystemTime(sweepTimeMs);
            Engine.updateGame(CORP_STEP_CYCLES);
          }
        }
        // Reset operating funds to 5x 10s-cycle revenue so AdVert growth is strictly self-funded
        const startRev = Math.max(corp.revenue, 1);
        corp.funds = Math.max(startRev * 50, 5e9);

        const sweepCycles = isFullBalance ? 360 : 60; // 1h in full mode, 10m in smoke mode
        let hitCeilingAtMin: number | null = null;
        for (let mc = 1; mc <= sweepCycles; mc++) {
          for (let s = 0; s < 5; s++) {
            sweepTimeMs += CORP_STEP_MS;
            jest.setSystemTime(sweepTimeMs);
            Engine.updateGame(CORP_STEP_CYCLES);
          }
          if (corp.funds >= 1e280 || corp.revenue >= 1e280 || div.awareness >= 1e280) {
            if (hitCeilingAtMin === null) {
              hitCeilingAtMin = (mc * 10) / 60;
            }
            break;
          }
          for (let b = 0; b < 30; b++) {
            if (corp.funds >= 1e280 || div.awareness >= 1e280) break;
            const adCost = ns.corporation.getHireAdVertCost("TobaccoDiv");
            if (adCost <= corp.funds * 0.85) {
              ns.corporation.hireAdVert("TobaccoDiv");
            } else {
              break;
            }
          }
        }

        const endRev = Math.max(corp.revenue, 1);
        return {
          wilson: fixedWilson,
          startRev,
          endRev,
          adVertsBought: div.numAdVerts,
          endAwareness: div.awareness,
          endPopularity: div.popularity,
          log10Gain: Math.log10(endRev) - Math.log10(startRev),
          hitCeilingAtMin,
        };
      } finally {
        sweepRand.mockRestore();
        resetIndustryResearchTrees();
      }
    };

    const phase70 = runPhaseSweep(70);
    const phase77 = runPhaseSweep(77);
    const phase81 = runPhaseSweep(81);

    // Empirical bifurcation invariant: supercritical W=81 must strictly out-accelerate subcritical W=70
    expect(phase81.adVertsBought).toBeGreaterThan(phase70.adVertsBought);
    expect(phase81.log10Gain).toBeGreaterThan(phase70.log10Gain);
    expect(caughtEngineErrors).toStrictEqual([]);

    if (isFullBalance) {
      const milestoneSummary = revMilestones
        .map(
          ([label]) =>
            `${label}@${milestoneHours[label] !== undefined ? `${milestoneHours[label].toFixed(2)}h` : "N/A"}`,
        )
        .join(", ");
      const lines = [
        "\n=== PROFILE B3a: 48h Organic Self-Funded ($150B + Rounds 1-4) Agri+Tobacco Wilson x AdVert + Market-TA.II ===",
        `Investor Rounds: ${acceptedRounds.length > 0 ? acceptedRounds.join(", ") : "None"}`,
        `Market-TA.II unlocked: ${marketTa2Hour !== null ? `${marketTa2Hour.toFixed(2)}h` : "N/A"} | ` +
          `Wilson W>=81 reached: ${wilson81Hour !== null ? `${wilson81Hour.toFixed(2)}h` : "N/A"} | ` +
          `First >10x/hr post-TA2 takeoff: ${takeoff10xHour !== null ? `${takeoff10xHour}h` : "N/A"} | ` +
          `Numerical guard (1e285) hit: ${ceilingHour !== null ? `${ceilingHour.toFixed(2)}h` : "N/A"}`,
        `Revenue milestones: ${milestoneSummary}`,
        "| Hr | W | AdVert | Awareness | Popularity | Prods (TopRat) | Rev/s | Funds | d(log10)/hr | TA2 | Rd |",
        "| ---: | ---: | ---: | ---: | ---: | :--- | ---: | ---: | ---: | :--- | ---: |",
        ...rows.map(
          (r) =>
            `| ${r.hour}h | ${r.wilson} | ${r.adVerts} | ${fmt(r.awareness)} | ${fmt(r.popularity)} | ${
              r.products
            } (${fmt(r.topRating)}) | ${fmt(r.revPerSec)}/s | ${fmt(r.funds)} | ${r.log10RevSlopePerHr.toFixed(2)} | ${
              r.hasTA2 ? "Y" : "N"
            } | R${r.fundingRound} |`,
        ),
        ...(wilsonWindowRows.length > 0
          ? [
              "\n--- Critical Bifurcation Window (W = 70..95) ---",
              "| Hr | Wilson | AdVert | Awareness | Popularity | Rev/s | Funds |",
              "| ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
              ...wilsonWindowRows.map(
                (r) =>
                  `| ${r.hour.toFixed(2)}h | ${r.wilson} | ${r.adVerts} | ${fmt(r.awareness)} | ${fmt(
                    r.popularity,
                  )} | ${fmt(r.revPerSec)}/s | ${fmt(r.funds)} |`,
              ),
            ]
          : []),
        ...(ceilingSnapshot !== null
          ? [
              `Ceiling Guard Snapshot @ ${ceilingSnapshot.hour.toFixed(2)}h: W=${ceilingSnapshot.wilson}, ` +
                `AdVert=${ceilingSnapshot.adVerts}, Awareness=${fmt(ceilingSnapshot.awareness)}, ` +
                `Popularity=${fmt(ceilingSnapshot.popularity)}, Rev/s=${fmt(ceilingSnapshot.revPerSec)}, Funds=${fmt(
                  ceilingSnapshot.funds,
                )}`,
            ]
          : []),
        "\n=== PROFILE B3b: Controlled 1h AdVert-Only Phase Transition Sweep (W=70 vs W=77 vs W=81) ===",
        "| Wilson | Start Rev/s | End Rev/s | AdVerts Bought | End Awareness | End Popularity | log10(Rev Gain) | 1e280 Ceiling |",
        "| ---: | ---: | ---: | ---: | ---: | ---: | ---: | :--- |",
        ...[phase70, phase77, phase81].map(
          (p) =>
            `| W=${p.wilson} | ${fmt(p.startRev)}/s | ${fmt(p.endRev)}/s | ${p.adVertsBought} | ${fmt(
              p.endAwareness,
            )} | ${fmt(p.endPopularity)} | +${p.log10Gain.toFixed(2)} | ${
              p.hitCeilingAtMin !== null ? `${p.hitCeilingAtMin.toFixed(1)} min` : "No (saturated)"
            } |`,
        ),
        "",
      ];
      process.stdout.write(lines.join("\n"));
    }
  }, 180_000);
});
