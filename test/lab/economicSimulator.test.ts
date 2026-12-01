import { FactionName, PositionType } from "@enums";
import { Player } from "@player";
import { Aliases, GlobalAliases } from "../../src/Alias";
import { validBitNodes } from "../../src/BitNode/Constants";
import { CONSTANTS } from "../../src/Constants";
import { Engine } from "../../src/engine";
import { joinFaction } from "../../src/Faction/FactionHelpers";
import { Factions } from "../../src/Faction/Factions";
import { AllGangs, resetGangs } from "../../src/Gang/AllGangs";
import { InfiltrationState, InfiltrationStateDefault } from "../../src/Infiltration/formulas/game";
import { calculateHackingChance, calculateHackingExpGain, calculatePercentMoneyHacked } from "../../src/Hacking";
import { getSaveData, loadGame } from "../../src/SaveObject";
import { GetServerOrThrow } from "../../src/Server/AllServers";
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
  SymbolToStockMap,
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

/** Deterministic Mulberry32 PRNG for reproducible multi-hour economic simulations. */
function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const STEP_CYCLES = 25; // 5000ms simulated per step
const STEP_MS = STEP_CYCLES * CONSTANTS.MilliPerCycle;
const STEPS_PER_HOUR = Math.round(3_600_000 / STEP_MS); // 720 steps/hour

const FAKE_DATE_ONLY_OPTIONS = {
  doNotFake: [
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
  ] as const,
};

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

function getPortfolioMarketValue(stocks: readonly Stock[]): number {
  let total = 0;
  for (const s of stocks) {
    total += s.playerShares * s.getBidPrice();
  }
  return total;
}

interface ProfileACheckpoint {
  hour: number;
  playtimeMs: number;
  money: number;
  hacknetIncome: number;
  hackingIncome: number;
  portfolioValue: number;
  hackingSkill: number;
  minStockPrice: number;
  maxStockPrice: number;
}

interface ProfileBCheckpoint {
  hour: number;
  playtimeMs: number;
  gangRespect: number;
  gangWanted: number;
  gangTerritory: number;
  gangTerritorySum: number;
  gangPower: number;
  bbRank: number;
  bbStamina: number;
  bbMaxStamina: number;
  corpFunds: number;
  corpRevenue: number;
  corpExpenses: number;
  sleeve0Shock: number;
  sleeve0Sync: number;
}

function formatNumber(n: number): string {
  if (Math.abs(n) >= 1e6 || (n !== 0 && Math.abs(n) < 1e-3)) {
    return n.toExponential(3);
  }
  return n.toFixed(2);
}

describe("Headless Accelerated Multi-Hour Economic Balance Simulator", () => {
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
    jest.useFakeTimers({ doNotFake: [...FAKE_DATE_ONLY_OPTIONS.doNotFake] });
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

  test("Profile A: 24h Classic Hacking + Hacknet + StockMarket with mid-run save/reset/load continuity", async () => {
    const totalHours = 24;
    const totalSteps = totalHours * STEPS_PER_HOUR;
    const midRunStep = 12 * STEPS_PER_HOUR; // 12h save/reset/load checkpoint
    const checkpointHours = new Set([1, 6, 12, 24]);

    let simTimeMs = 1_700_000_000_000;
    jest.setSystemTime(simTimeMs);
    jest.spyOn(Math, "random").mockImplementation(createSeededRandom(0xa11ce24));

    setupBasicTestingEnvironment();
    suppressHeadlessPopupsAndAutosave();
    resetEngineCounters();

    // Seed classic mid-early game: $10M starting capital, WSE + TIX access, 4 Hacknet Nodes
    Player.money = 10e6;
    Player.hasWseAccount = true;
    Player.hasTixApiAccess = true;
    Player.has4SData = true;
    Player.has4SDataTixApi = true;
    initStockMarket();

    const ns = getNS();
    for (let i = 0; i < 4; i++) {
      const idx = ns.hacknet.purchaseNode();
      expect(idx).toBe(i);
      ns.hacknet.upgradeLevel(idx, 20);
      ns.hacknet.upgradeRam(idx, 2);
      ns.hacknet.upgradeCore(idx, 1);
    }

    const getJoesGuns = (): Server => {
      const srv = GetServerOrThrow("joesguns");
      if (!(srv instanceof Server)) {
        throw new Error("Expected joesguns to be a standard Server");
      }
      return srv;
    };
    const getEcorpServer = (): Server => {
      const srv = GetServerOrThrow("ecorp");
      if (!(srv instanceof Server)) {
        throw new Error("Expected ecorp to be a standard Server");
      }
      return srv;
    };

    let target = getJoesGuns();
    target.hasAdminRights = true;
    target.hackDifficulty = target.minDifficulty;
    target.moneyAvailable = target.moneyMax;
    let ecorpServer = getEcorpServer();

    const startPlaytime = Player.totalPlaytime;
    const checkpoints: ProfileACheckpoint[] = [];
    let midRunVerified = false;

    for (let step = 1; step <= totalSteps; step++) {
      simTimeMs += STEP_MS;
      jest.setSystemTime(simTimeMs);
      Engine.updateGame(STEP_CYCLES);

      // Every simulated minute (12 steps): simulate realistic hack/grow batch using real engine formulas
      if (step % 12 === 0) {
        const chance = calculateHackingChance(target, Player);
        const expGain = calculateHackingExpGain(target, Player);
        Player.gainHackingExp(expGain * 4);

        if (Math.random() < chance) {
          const pct = Math.min(0.5, calculatePercentMoneyHacked(target, Player) * 8);
          const stolen = target.moneyAvailable * pct;
          target.moneyAvailable = Math.max(0, target.moneyAvailable - stolen);
          Player.gainMoney(stolen, "hacking");
          influenceStockThroughServerHack(ecorpServer, ecorpServer.moneyMax * 0.01);
        }
        // Regrow target server cleanly
        target.moneyAvailable = calculateGrowMoney(target, 16, Player, 1);
        influenceStockThroughServerGrow(ecorpServer, ecorpServer.moneyMax * 0.01);
      }

      // Every 5 simulated minutes (60 steps): simple momentum stock trader
      if (step % 60 === 0) {
        const stocks = getAllStocks();
        for (const stock of stocks) {
          const forecast = stock.getAbsoluteForecast() / 100;
          if (stock.playerShares > 0 && forecast < 0.45) {
            sellStock(stock, stock.playerShares, null, { suppressDialog: true });
          } else if (forecast > 0.6 && Player.money > 2e6) {
            const budget = Player.money * 0.05;
            const shares = Math.min(
              calculateBuyMaxAmount(stock, PositionType.Long, budget),
              stock.maxShares - stock.playerShares - stock.playerShortShares,
            );
            if (shares > 0) {
              buyStock(stock, shares, null, { suppressDialog: true });
            }
          }
        }
      }

      // Mid-run save -> full singleton reset -> load continuity check at 12h
      if (step === midRunStep) {
        const preSaveMoney = Player.money;
        const preSavePlaytime = Player.totalPlaytime;
        const preSaveHacking = Player.skills.hacking;
        const preSaveHacknetCount = Player.hacknetNodes.length;
        const preSaveEcpPrice = SymbolToStockMap.ECP.price;

        const savedBytes = await getSaveData();

        // Full singleton reset to prove reload reconstructs state genuinely from save payload
        setupBasicTestingEnvironment();
        deleteStockMarket();
        Aliases.clear();
        GlobalAliases.clear();
        resetGangs();
        Object.assign(InfiltrationState, InfiltrationStateDefault);
        suppressHeadlessPopupsAndAutosave();

        const loaded = await loadGame(savedBytes);
        expect(loaded).toBe(true);
        initSymbolToStockMap();
        suppressHeadlessPopupsAndAutosave();
        resetEngineCounters();

        expect(Player.money).toBe(preSaveMoney);
        expect(Player.totalPlaytime).toBe(preSavePlaytime);
        expect(Player.skills.hacking).toBe(preSaveHacking);
        expect(Player.hacknetNodes).toHaveLength(preSaveHacknetCount);
        expect(SymbolToStockMap.ECP.price).toBe(preSaveEcpPrice);

        // Rebind server references after full reload
        target = getJoesGuns();
        ecorpServer = getEcorpServer();
        midRunVerified = true;
      }

      if (step % STEPS_PER_HOUR === 0) {
        const hour = step / STEPS_PER_HOUR;
        const stocks = getAllStocks();
        let minPrice = Infinity;
        let maxPrice = -Infinity;
        for (const s of stocks) {
          expect(Number.isFinite(s.price)).toBe(true);
          expect(s.price).toBeGreaterThan(0);
          expect(Number.isFinite(s.otlkMag)).toBe(true);
          expect(s.otlkMag).toBeGreaterThanOrEqual(0);
          expect(s.otlkMag).toBeLessThanOrEqual(50);
          expect(Number.isFinite(s.otlkMagForecast)).toBe(true);
          expect(s.otlkMagForecast).toBeGreaterThanOrEqual(0);
          expect(s.otlkMagForecast).toBeLessThanOrEqual(100);
          if (s.price < minPrice) minPrice = s.price;
          if (s.price > maxPrice) maxPrice = s.price;
        }

        if (checkpointHours.has(hour)) {
          checkpoints.push({
            hour,
            playtimeMs: Player.totalPlaytime - startPlaytime,
            money: Player.money,
            hacknetIncome: Player.moneySourceA.hacknet,
            hackingIncome: Player.moneySourceA.hacking,
            portfolioValue: getPortfolioMarketValue(stocks),
            hackingSkill: Player.skills.hacking,
            minStockPrice: minPrice,
            maxStockPrice: maxPrice,
          });
        }
      }
    }

    expect(midRunVerified).toBe(true);
    expect(caughtEngineErrors).toStrictEqual([]);
    expect(Player.totalPlaytime - startPlaytime).toBe(totalSteps * STEP_MS);

    // Assert monotonic progression and sane finite wealth bounds across checkpoints
    let prevPlaytime = -1;
    let prevHacknet = -1;
    let prevHacking = -1;
    for (const cp of checkpoints) {
      expect(cp.playtimeMs).toBeGreaterThan(prevPlaytime);
      expect(Number.isFinite(cp.money)).toBe(true);
      expect(cp.money).toBeGreaterThan(0);
      expect(cp.money).toBeLessThan(1e30);
      expect(Number.isFinite(cp.hacknetIncome)).toBe(true);
      expect(cp.hacknetIncome).toBeGreaterThan(prevHacknet);
      expect(Number.isFinite(cp.hackingIncome)).toBe(true);
      expect(cp.hackingIncome).toBeGreaterThanOrEqual(prevHacking);
      expect(Number.isFinite(cp.portfolioValue)).toBe(true);
      expect(cp.portfolioValue).toBeGreaterThanOrEqual(0);
      expect(cp.minStockPrice).toBeGreaterThan(0);
      expect(Number.isFinite(cp.maxStockPrice)).toBe(true);

      prevPlaytime = cp.playtimeMs;
      prevHacknet = cp.hacknetIncome;
      prevHacking = cp.hackingIncome;
    }

    if (process.env.RUN_SIM === "1") {
      const lines = [
        `\n=== Economic Simulator Profile A (${totalHours}h: Hacking + Hacknet + StockMarket) ===`,
        "| Hour | Playtime (h) | Cash ($) | Portfolio ($) | Hacknet ($) | Hacking ($) | HackLvl | Stock Min/Max ($) |",
        "| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
        ...checkpoints.map(
          (c) =>
            `| ${c.hour}h | ${(c.playtimeMs / 3_600_000).toFixed(1)} | ${formatNumber(c.money)} | ${formatNumber(
              c.portfolioValue,
            )} | ${formatNumber(c.hacknetIncome)} | ${formatNumber(c.hackingIncome)} | ${
              c.hackingSkill
            } | ${formatNumber(c.minStockPrice)} / ${formatNumber(c.maxStockPrice)} |`,
        ),
        "",
      ];
      process.stdout.write(lines.join("\n"));
    }
  }, 60_000);

  test("Profile B: 12h-24h Multi-Subsystem Endgame (Gang + Bladeburner + Corporation + Sleeves)", () => {
    const totalHours = process.env.RUN_SIM === "1" ? 24 : 12;
    const totalSteps = totalHours * STEPS_PER_HOUR;
    const checkpointHours = new Set(totalHours >= 24 ? [1, 6, 12, 24] : [1, 6, 12]);

    let simTimeMs = 1_700_100_000_000;
    jest.setSystemTime(simTimeMs);
    jest.spyOn(Math, "random").mockImplementation(createSeededRandom(0xbeef24));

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

    const ns = getNS();

    // 1. Gang with active tasks & territory warfare
    joinFaction(Factions[FactionName.SlumSnakes]);
    expect(ns.gang.createGang(FactionName.SlumSnakes)).toBe(true);
    const gang = Player.gang;
    if (!gang) {
      throw new Error("Gang failed to initialize");
    }
    ns.gang.recruitMember("sim-m0");
    ns.gang.recruitMember("sim-m1");
    ns.gang.recruitMember("sim-m2");
    ns.gang.setMemberTask("sim-m0", "Mug People");
    ns.gang.setMemberTask("sim-m1", "Territory Warfare");
    ns.gang.setMemberTask("sim-m2", "Territory Warfare");
    for (const member of gang.members) {
      member.gainExperience(25000);
      ns.gang.purchaseEquipment(member.name, "Baseball Bat");
      ns.gang.purchaseEquipment(member.name, "Bulletproof Vest");
      ns.gang.purchaseEquipment(member.name, "Bionic Arms");
    }
    // Build initial gang power for the first 2 simulated hours before engaging clashes
    gang.territoryWarfareEngaged = false;

    // 2. Bladeburner with active stamina/action cycle
    expect(ns.bladeburner.joinBladeburnerDivision()).toBe(true);
    const bb = Player.bladeburner;
    if (!bb) {
      throw new Error("Bladeburner failed to initialize");
    }
    bb.rank = 5000;
    bb.skillPoints = 500;
    ns.bladeburner.upgradeSkill("Blade's Intuition", 10);
    ns.bladeburner.upgradeSkill("Overclock", 10);
    ns.bladeburner.upgradeSkill("Hyperdrive", 10);
    ns.bladeburner.startAction("Contracts", "Tracking");

    // 3. Corporation Agriculture division with staff + Smart Supply + warehouse sales
    expect(ns.corporation.createCorporation("SimCorp", true)).toBe(true);
    ns.corporation.purchaseUnlock("Smart Supply");
    ns.corporation.expandIndustry("Agriculture", "AgriDiv");
    ns.corporation.upgradeWarehouse("AgriDiv", "Sector-12", 2);
    ns.corporation.setSmartSupply("AgriDiv", "Sector-12", true);
    ns.corporation.hireEmployee("AgriDiv", "Sector-12", "Operations");
    ns.corporation.hireEmployee("AgriDiv", "Sector-12", "Engineer");
    ns.corporation.hireEmployee("AgriDiv", "Sector-12", "Business");
    ns.corporation.sellMaterial("AgriDiv", "Sector-12", "Food", "MAX", "MP");
    ns.corporation.sellMaterial("AgriDiv", "Sector-12", "Plants", "MAX", "MP");
    const corp = Player.corporation;
    if (!corp) {
      throw new Error("Corporation failed to initialize");
    }

    // 4. Sleeves working across diverse tasks
    if (Player.sleeves.length >= 1) {
      ns.sleeve.setToShockRecovery(0);
    }
    if (Player.sleeves.length >= 2) {
      ns.sleeve.setToSynchronize(1);
    }
    if (Player.sleeves.length >= 3) {
      ns.sleeve.setToCommitCrime(2, "Mug");
    }

    const startPlaytime = Player.totalPlaytime;
    const checkpoints: ProfileBCheckpoint[] = [];
    let nextMemberIdx = gang.members.length;

    for (let step = 1; step <= totalSteps; step++) {
      simTimeMs += STEP_MS;
      jest.setSystemTime(simTimeMs);
      Engine.updateGame(STEP_CYCLES);

      // Every 5 simulated minutes: manage Bladeburner stamina cycle & Gang recruitment/warfare
      if (step % 60 === 0) {
        if (gang.members.length < 6 && ns.gang.canRecruitMember()) {
          const newName = `sim-m${nextMemberIdx}`;
          if (ns.gang.recruitMember(newName)) {
            nextMemberIdx++;
            ns.gang.setMemberTask(newName, "Territory Warfare");
            const added = gang.members.find((m) => m.name === newName);
            added?.gainExperience(25000);
            ns.gang.purchaseEquipment(newName, "Baseball Bat");
            ns.gang.purchaseEquipment(newName, "Bulletproof Vest");
            ns.gang.purchaseEquipment(newName, "Bionic Arms");
          }
        }
        if (step >= 2 * STEPS_PER_HOUR && !gang.territoryWarfareEngaged) {
          gang.territoryWarfareEngaged = true;
        }

        const maxStam = bb.maxStamina;
        const stamRatio = maxStam > 0 ? bb.stamina / maxStam : 1;
        if (stamRatio < 0.55 && bb.action?.name !== "Hyperbolic Regeneration Chamber") {
          ns.bladeburner.startAction("General", "Hyperbolic Regeneration Chamber");
        } else if (stamRatio >= 0.9 && bb.action?.name !== "Tracking") {
          const started = ns.bladeburner.startAction("Contracts", "Tracking");
          if (!started) {
            ns.bladeburner.startAction("General", "Training");
          }
        }
      }

      if (step % STEPS_PER_HOUR === 0) {
        const hour = step / STEPS_PER_HOUR;

        // Validate Gang invariants every simulated hour
        expect(Number.isFinite(gang.respect)).toBe(true);
        expect(gang.respect).toBeGreaterThanOrEqual(0);
        expect(Number.isFinite(gang.wanted)).toBe(true);
        expect(gang.wanted).toBeGreaterThanOrEqual(1);

        let territorySum = 0;
        for (const entry of Object.values(AllGangs)) {
          expect(Number.isFinite(entry.power)).toBe(true);
          expect(entry.power).toBeGreaterThanOrEqual(0);
          expect(Number.isFinite(entry.territory)).toBe(true);
          expect(entry.territory).toBeGreaterThanOrEqual(0);
          expect(entry.territory).toBeLessThanOrEqual(1 + 1e-9);
          territorySum += entry.territory;
        }
        expect(territorySum).toBeCloseTo(1, 5);

        // Validate Bladeburner invariants every simulated hour
        const maxStam = bb.maxStamina;
        expect(Number.isFinite(bb.rank)).toBe(true);
        expect(Number.isFinite(maxStam)).toBe(true);
        expect(maxStam).toBeGreaterThan(0);
        expect(Number.isFinite(bb.stamina)).toBe(true);
        expect(bb.stamina).toBeGreaterThanOrEqual(0);
        expect(bb.stamina).toBeLessThanOrEqual(maxStam + 1e-6);
        for (const city of Object.values(bb.cities)) {
          expect(Number.isFinite(city.pop)).toBe(true);
          expect(Number.isFinite(city.chaos)).toBe(true);
        }

        // Validate Corporation invariants every simulated hour
        expect(Number.isFinite(corp.funds)).toBe(true);
        expect(Number.isFinite(corp.revenue)).toBe(true);
        expect(Number.isFinite(corp.expenses)).toBe(true);
        const agriDiv = corp.divisions.get("AgriDiv");
        expect(agriDiv).toBeDefined();
        if (agriDiv) {
          expect(Number.isFinite(agriDiv.researchPoints)).toBe(true);
        }

        // Validate Sleeve invariants every simulated hour
        for (const sleeve of Player.sleeves) {
          expect(Number.isFinite(sleeve.shock)).toBe(true);
          expect(sleeve.shock).toBeGreaterThanOrEqual(0);
          expect(sleeve.shock).toBeLessThanOrEqual(100);
          expect(Number.isFinite(sleeve.sync)).toBe(true);
          expect(sleeve.sync).toBeGreaterThanOrEqual(0);
          expect(sleeve.sync).toBeLessThanOrEqual(100);
          expect(Number.isFinite(sleeve.exp.hacking)).toBe(true);
          expect(Number.isFinite(sleeve.exp.strength)).toBe(true);
        }

        if (checkpointHours.has(hour)) {
          checkpoints.push({
            hour,
            playtimeMs: Player.totalPlaytime - startPlaytime,
            gangRespect: gang.respect,
            gangWanted: gang.wanted,
            gangTerritory: AllGangs[FactionName.SlumSnakes].territory,
            gangTerritorySum: territorySum,
            gangPower: AllGangs[FactionName.SlumSnakes].power,
            bbRank: bb.rank,
            bbStamina: bb.stamina,
            bbMaxStamina: maxStam,
            corpFunds: corp.funds,
            corpRevenue: corp.revenue,
            corpExpenses: corp.expenses,
            sleeve0Shock: Player.sleeves[0]?.shock ?? 0,
            sleeve0Sync: Player.sleeves[0]?.sync ?? 0,
          });
        }
      }
    }

    expect(caughtEngineErrors).toStrictEqual([]);
    expect(Player.totalPlaytime - startPlaytime).toBe(totalSteps * STEP_MS);
    expect(gang.respect).toBeGreaterThan(1);
    expect(AllGangs[FactionName.SlumSnakes].power).toBeGreaterThan(1);
    expect(bb.rank).toBeGreaterThan(5000);
    expect(corp.revenue).toBeGreaterThan(0);

    if (process.env.RUN_SIM === "1") {
      const lines = [
        `\n=== Economic Simulator Profile B (${totalHours}h: Gang + Bladeburner + Corp + Sleeves) ===`,
        "| Hour | Gang Respect | Gang Power | Terr (Sum) | BB Rank | BB Stam | Corp Funds ($) | Corp Rev/Exp ($) | S0 Shock/Sync |",
        "| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
        ...checkpoints.map(
          (c) =>
            `| ${c.hour}h | ${formatNumber(c.gangRespect)} | ${formatNumber(c.gangPower)} | ${(
              c.gangTerritory * 100
            ).toFixed(1)}% (${c.gangTerritorySum.toFixed(6)}) | ${formatNumber(c.bbRank)} | ${c.bbStamina.toFixed(
              1,
            )}/${c.bbMaxStamina.toFixed(1)} | ${formatNumber(c.corpFunds)} | ${formatNumber(
              c.corpRevenue,
            )}/${formatNumber(c.corpExpenses)} | ${c.sleeve0Shock.toFixed(1)}/${c.sleeve0Sync.toFixed(1)} |`,
        ),
        "",
      ];
      process.stdout.write(lines.join("\n"));
    }
  }, 60_000);
});
