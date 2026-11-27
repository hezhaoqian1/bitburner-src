import fs from "node:fs";
import {
  AugmentationName,
  BladeburnerActionType,
  CityName,
  CompanyName,
  CompletedProgramName,
  CorpUpgradeName,
  CrimeType,
  FactionName,
  FactionWorkType,
  GangMemberUpgradeNameEnum,
  OrderType,
  PositionType,
} from "@enums";
import type { CorpEmployeePosition, GangMemberUpgradeName, ScriptArg } from "@nsdefs";
import { Player } from "@player";
import { calculateAchievements } from "../../src/Achievements/Achievements";
import { validBitNodes } from "../../src/BitNode/Constants";
import { CONSTANTS } from "../../src/Constants";
import { resetIndustryResearchTrees } from "../../src/Corporation/data/IndustryData";
import { Fragments } from "../../src/CotMG/Fragment";
import { staneksGift } from "../../src/CotMG/Helper";
import { clearDarknet, populateDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { processDarknet } from "../../src/DarkNet/controllers/NetworkMovement";
import { hasDarknetAccess } from "../../src/DarkNet/utils/darknetAuthUtils";
import { Engine } from "../../src/engine";
import { joinFaction, processFactionInvitations, processPassiveFactionRepGain } from "../../src/Faction/FactionHelpers";
import { Factions } from "../../src/Faction/Factions";
import { resetGangs } from "../../src/Gang/AllGangs";
import { processHacknetEarnings, purchaseHacknet } from "../../src/Hacknet/HacknetHelpers";
import { checkForMessagesToSend } from "../../src/Message/MessageHelpers";
import { recentScripts } from "../../src/Netscript/RecentScripts";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { NetscriptFunctions, type NSFull } from "../../src/NetscriptFunctions";
import { NetscriptPorts, PortHandle, type PortNumber } from "../../src/NetscriptPort";
import { prestigeWorkerScripts, startWorkerScript, updateOnlineScriptTimes } from "../../src/NetscriptWorker";
import type { ScriptFilePath } from "../../src/Paths/ScriptFilePath";
import { recalculateNumberOfOwnedSleeves } from "../../src/PersonObjects/Sleeve/SleeveCovenantPurchases";
import { getSaveData } from "../../src/SaveObject";
import { RunningScript } from "../../src/Script/RunningScript";
import { GetAllServers, GetServerOrThrow, saveAllServers } from "../../src/Server/AllServers";
import type { BaseServer } from "../../src/Server/BaseServer";
import { Server } from "../../src/Server/Server";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Settings } from "../../src/Settings/Settings";
import {
  StockMarket,
  deleteStockMarket,
  initStockMarket,
  initSymbolToStockMap,
  placeOrder,
  processStockPrices,
} from "../../src/StockMarket/StockMarket";
import { Stock } from "../../src/StockMarket/Stock";
import { Terminal } from "../../src/Terminal";
import { Output } from "../../src/Terminal/OutputTypes";
import type { PositiveInteger, SaveData } from "../../src/types";
import * as db from "../../src/db";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import * as ExceptionAlert from "../../src/utils/helpers/exceptionAlert";
import { decodeSaveData } from "../../src/utils/SaveDataUtils";
import { scriptKey } from "../../src/utils/helpers/scriptKey";
import { fixDoImportIssue, getNS, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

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

// Shared script content compiles once in NetscriptJSEvaluator.moduleCache and reuses across all 2,000+ workers.
const IDLE_WORKER_CODE = `export async function main() { await new Promise(() => {}); }`;

const WORKER_SCRIPT_FILES: readonly ScriptFilePath[] = [
  "batch/hack.js" as ScriptFilePath,
  "batch/grow.js" as ScriptFilePath,
  "batch/weaken.js" as ScriptFilePath,
  "daemon/manager.js" as ScriptFilePath,
  "stocks/trader.js" as ScriptFilePath,
];

const TARGET_HOSTNAMES = ["n00dles", "foodnstuff", "joesguns", "harakiri-sushi", "iron-gym", "rho-construction"];

function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface LatencyStats {
  count: number;
  totalMs: number;
  meanMs: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  maxMs: number;
  over16ms: number;
  over50ms: number;
}

function summarizeLatencies(samples: readonly number[]): LatencyStats {
  const sorted = [...samples].sort((a, b) => a - b);
  const count = sorted.length;
  const totalMs = sorted.reduce((acc, v) => acc + v, 0);
  const pick = (q: number): number => {
    if (count === 0) return 0;
    const idx = Math.min(count - 1, Math.max(0, Math.ceil(q * count) - 1));
    return sorted[idx];
  };
  let over16ms = 0;
  let over50ms = 0;
  for (const v of sorted) {
    if (v > 16.67) over16ms++;
    if (v > 50) over50ms++;
  }
  return {
    count,
    totalMs,
    meanMs: count > 0 ? totalMs / count : 0,
    p50Ms: pick(0.5),
    p95Ms: pick(0.95),
    p99Ms: pick(0.99),
    maxMs: count > 0 ? sorted[count - 1] : 0,
    over16ms,
    over50ms,
  };
}

interface EndgameWorld {
  ns: NSFull;
  home: BaseServer;
  totalServers: number;
  normalServers: number;
  activeScripts: number;
  homeUniqueKeys: number;
  sampleRunningScript: RunningScript;
}

describe("DEC-012 / DEC-013 Late-Game Performance Profiler (Pre-Optimization Baseline)", () => {
  const isFullProfile = process.env.RUN_PROFILE === "1";
  let savedSettings: typeof Settings | null = null;
  let savedTerminalHistory: typeof Terminal.outputHistory = [];
  let caughtEngineErrors: string[] = [];

  beforeAll(() => {
    savedSettings = structuredClone(Settings);
    savedTerminalHistory = Terminal.outputHistory.slice();
    initGameEnvironment();
  });

  beforeEach(() => {
    caughtEngineErrors = [];
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    jest.useFakeTimers({ doNotFake: [...FAKE_DATE_ONLY] });
    jest.setSystemTime(1_711_000_000_000);
    prestigeWorkerScripts();
    cancelAllPendingSpawns();
    NetscriptPorts.clear();
    resetGangs();
    deleteStockMarket();
    resetIndustryResearchTrees();
    staneksGift.fragments.length = 0;
  });

  afterEach(() => {
    prestigeWorkerScripts();
    cancelAllPendingSpawns();
    NetscriptPorts.clear();
    clearDarknet();
    resetGangs();
    deleteStockMarket();
    resetIndustryResearchTrees();
    staneksGift.fragments.length = 0;
    recentScripts.length = 0;
    Terminal.outputHistory = savedTerminalHistory.slice();
    jest.useRealTimers();
    jest.restoreAllMocks();
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
  });

  function suppressNoisySideEffects(): void {
    Settings.AutosaveInterval = 999_999;
    Settings.ExcludeRunningScriptsFromSave = false;
    Settings.SuppressSavedGameToast = true;
    Settings.SuppressFactionInvites = true;
    Settings.SuppressErrorModals = true;
    Settings.SuppressTravelConfirmation = true;
    Settings.MaxTerminalCapacity = 500;
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    jest.spyOn(SnackbarEvents, "emit").mockImplementation(() => {});
    jest.spyOn(db, "save").mockResolvedValue(undefined);
    jest.spyOn(ExceptionAlert, "exceptionAlert").mockImplementation((err: unknown) => {
      caughtEngineErrors.push(err instanceof Error ? err.message : String(err));
    });
  }

  function resetCountersForProfiling(): void {
    Engine.Counters.autoSaveCounter = 999_999;
    Engine.Counters.checkFactionInvitations = 10;
    Engine.Counters.passiveFactionGrowth = 5;
    Engine.Counters.messages = 150;
    Engine.Counters.bladeburnerProcess = 5;
    Engine.Counters.contractGeneration = 3000;
    Engine.Counters.achievementsCounter = 5;
    Engine.Counters.exportSaveData = 18000;
  }

  async function buildHeavyEndgameWorld(targetScripts: number, homeUniqueKeysTarget: number): Promise<EndgameWorld> {
    setupBasicTestingEnvironment();
    resetIndustryResearchTrees();

    // Grant all Source-Files lvl 3 to unlock every endgame subsystem
    for (const sf of validBitNodes) {
      Player.sourceFiles.set(sf, 3);
    }
    const nsInit = getNS();
    nsInit.singularity.b1tflum3(1);
    resetIndustryResearchTrees();
    suppressNoisySideEffects();
    resetCountersForProfiling();

    // High endgame skills, cash, and karma
    Player.money = 1e24;
    Player.karma = -100_000;
    Player.exp.hacking = 1e10;
    Player.exp.strength = 1e8;
    Player.exp.defense = 1e8;
    Player.exp.dexterity = 1e8;
    Player.exp.agility = 1e8;
    Player.exp.charisma = 1e8;
    Player.updateSkillLevels();

    const home = GetServerOrThrow(SpecialServers.Home);
    home.maxRam = 1_048_576;
    home.cpuCores = 8;
    home.pushProgram(CompletedProgramName.bruteSsh);
    home.pushProgram(CompletedProgramName.ftpCrack);
    home.pushProgram(CompletedProgramName.relaySmtp);
    home.pushProgram(CompletedProgramName.httpWorm);
    home.pushProgram(CompletedProgramName.sqlInject);
    home.pushProgram(CompletedProgramName.formulas);
    home.pushProgram(CompletedProgramName.darkscape);

    // 1. Darknet network (adds 15+ Darknet servers and enables processDarknet)
    populateDarknet();
    expect(hasDarknetAccess()).toBe(true);

    const ns = getNS();
    // getNS() resets home.maxRam to 1024, so apply endgame 1 PB home RAM after getNS()
    home.maxRam = 1_048_576;

    // 1b. Stanek's Gift: accept before other subsystems potentially add augs, then place & charge fragments
    expect(ns.stanek.acceptGift()).toBe(true);
    expect(Player.hasAugmentation(AugmentationName.StaneksGift1, true)).toBe(true);
    let placedFrags = 0;
    for (const frag of Fragments) {
      if (placedFrags >= 6) break;
      let placed = false;
      for (let x = 0; x < staneksGift.width() && !placed; x++) {
        for (let y = 0; y < staneksGift.height() && !placed; y++) {
          for (let rot = 0; rot < 4 && !placed; rot++) {
            if (staneksGift.place(x, y, rot, frag)) {
              placed = true;
              placedFrags++;
            }
          }
        }
      }
    }
    for (const af of staneksGift.fragments) {
      if (af.fragment().id < 100) {
        staneksGift.charge(af, 500);
      }
    }

    // 2. 25 Purchased Cloud Servers
    const purchasedHosts: BaseServer[] = [];
    for (let i = 0; i < 25; i++) {
      const hostName = ns.cloud.purchaseServer(`pserv-${String(i).padStart(2, "0")}`, 1_048_576);
      if (hostName) {
        purchasedHosts.push(GetServerOrThrow(hostName));
      }
    }

    // 3. 20 Hacknet Servers (upgraded so processHacknetEarnings does real work across all 20)
    const hacknetHosts: BaseServer[] = [];
    for (let i = 0; i < 20; i++) {
      const idx = purchaseHacknet();
      if (idx >= 0) {
        const hn = GetServerOrThrow(`hacknet-server-${idx}`);
        hn.maxRam = 8192;
        hacknetHosts.push(hn);
      }
    }
    for (let i = 0; i < ns.hacknet.numNodes(); i++) {
      ns.hacknet.upgradeLevel(i, 50);
      ns.hacknet.upgradeRam(i, 6);
      ns.hacknet.upgradeCore(i, 8);
      ns.hacknet.upgradeCache(i, 4);
    }

    // Root all standard servers so scripts can run on them too
    const rootedStandardHosts: BaseServer[] = [];
    for (const srv of GetAllServers(false)) {
      if (srv instanceof Server && !srv.purchasedByPlayer && srv.hostname !== SpecialServers.Home) {
        srv.hasAdminRights = true;
        if (srv.maxRam < 64) {
          srv.maxRam = 64;
        }
        rootedStandardHosts.push(srv);
      }
    }

    // 4. StockMarket: all 33 stocks with active Long positions + 2 live orders each (66 orders)
    initStockMarket();
    initSymbolToStockMap();
    Player.hasWseAccount = true;
    Player.hasTixApiAccess = true;
    Player.has4SData = true;
    Player.has4SDataTixApi = true;
    for (const val of Object.values(StockMarket)) {
      if (!(val instanceof Stock)) continue;
      const shares = Math.min(1000, Math.floor(val.maxShares / 10));
      if (shares > 0) {
        ns.stock.buyStock(val.symbol, shares);
        placeOrder(val, 100, val.price * 1.25, OrderType.LimitSell, PositionType.Long);
        placeOrder(val, 100, val.price * 0.75, OrderType.StopSell, PositionType.Long);
      }
    }

    // 5. Active Factions (10+), Companies & Player Work
    const factionsToJoin: readonly FactionName[] = [
      FactionName.CyberSec,
      FactionName.NiteSec,
      FactionName.TheBlackHand,
      FactionName.BitRunners,
      FactionName.Daedalus,
      FactionName.Sector12,
      FactionName.Volhaven,
      FactionName.SlumSnakes,
      FactionName.Tetrads,
      FactionName.TheCovenant,
      FactionName.Illuminati,
    ];
    for (const fac of factionsToJoin) {
      joinFaction(Factions[fac]);
      Factions[fac].playerReputation = 250_000;
    }
    ns.singularity.applyToCompany(CompanyName.MegaCorp, "Software");
    ns.singularity.applyToCompany(CompanyName.ECorp, "Software");
    ns.singularity.workForFaction(FactionName.Daedalus, FactionWorkType.hacking, false);

    // 6. 12-Member Combat Gang with Territory Warfare Engaged
    expect(ns.gang.createGang(FactionName.SlumSnakes)).toBe(true);
    const gang = Player.gang;
    if (!gang) throw new Error("Gang failed to initialize");
    const gangEquip: readonly GangMemberUpgradeName[] = [
      GangMemberUpgradeNameEnum.Bat,
      GangMemberUpgradeNameEnum.Katana,
      GangMemberUpgradeNameEnum.Vest,
      GangMemberUpgradeNameEnum.BionicArms,
    ];
    gang.respect = 1e9; // Unlock all 12 recruitment slots immediately
    for (let i = 0; i < 12; i++) {
      const memberName = `g-${i}`;
      expect(ns.gang.recruitMember(memberName)).toBe(true);
      ns.gang.setMemberTask(memberName, "Train Combat");
      gang.members[i].gainExperience(100_000);
      gang.members[i].updateSkillLevels();
      for (const eq of gangEquip) {
        ns.gang.purchaseEquipment(memberName, eq);
      }
      const task = i % 3 === 0 ? "Territory Warfare" : i % 2 === 0 ? "Human Trafficking" : "Terrorism";
      ns.gang.setMemberTask(memberName, task);
    }
    gang.territoryWarfareEngaged = true;

    // 7. Corporation: 2 Divisions (Agriculture + Tobacco) x 6 Cities, Products, Market-TA.II, Exports
    expect(ns.corporation.createCorporation("EndgameCorp", true)).toBe(true);
    const corp = Player.corporation;
    if (!corp) throw new Error("Corp failed to initialize");
    corp.funds = 1e18;
    ns.corporation.purchaseUnlock("Smart Supply");
    ns.corporation.purchaseUnlock("Export");
    ns.corporation.expandIndustry("Agriculture", "AgriDiv");
    ns.corporation.expandIndustry("Tobacco", "TobaccoDiv");
    const allCities: readonly CityName[] = [
      CityName.Aevum,
      CityName.Sector12,
      CityName.Chongqing,
      CityName.NewTokyo,
      CityName.Ishima,
      CityName.Volhaven,
    ];
    const nonDefaultCities = allCities.filter((c) => c !== CityName.Sector12);
    const corpJobs: readonly CorpEmployeePosition[] = [
      "Operations",
      "Engineer",
      "Business",
      "Management",
      "Research & Development",
    ];
    for (const divName of ["AgriDiv", "TobaccoDiv"] as const) {
      for (const city of nonDefaultCities) {
        ns.corporation.expandCity(divName, city);
        ns.corporation.purchaseWarehouse(divName, city);
      }
      for (const city of allCities) {
        ns.corporation.setSmartSupply(divName, city, true);
        ns.corporation.upgradeWarehouse(divName, city, 15);
        ns.corporation.upgradeOfficeSize(divName, city, 12);
        for (let e = 0; e < 15; e++) {
          ns.corporation.hireEmployee(divName, city, corpJobs[e % corpJobs.length]);
        }
        if (divName === "AgriDiv") {
          ns.corporation.sellMaterial("AgriDiv", city, "Food", "MAX", "MP");
          ns.corporation.sellMaterial("AgriDiv", city, "Plants", "MAX", "MP");
        } else {
          ns.corporation.setSmartSupplyOption("TobaccoDiv", city, "Plants", "imports");
          ns.corporation.exportMaterial("AgriDiv", city, "TobaccoDiv", city, "Plants", "MAX");
        }
      }
    }
    for (const upg of [
      CorpUpgradeName.SmartFactories,
      CorpUpgradeName.SmartStorage,
      CorpUpgradeName.ABCSalesBots,
      CorpUpgradeName.WilsonAnalytics,
    ]) {
      for (let k = 0; k < 10; k++) ns.corporation.levelUpgrade(upg);
    }
    const tobDiv = corp.divisions.get("TobaccoDiv");
    if (!tobDiv) throw new Error("TobaccoDiv missing");
    tobDiv.researchPoints = 500_000;
    ns.corporation.research("TobaccoDiv", "Hi-Tech R&D Laboratory");
    ns.corporation.research("TobaccoDiv", "Market-TA.I");
    ns.corporation.research("TobaccoDiv", "Market-TA.II");
    for (let p = 1; p <= 3; p++) {
      const pName = `Tobacco-v${p}`;
      ns.corporation.makeProduct("TobaccoDiv", CityName.Aevum, pName, 1e10, 1e10);
      const prod = tobDiv.products.get(pName);
      if (prod) {
        prod.developmentProgress = 99.99;
        // Finish product through real corp cycles
        for (let s = 0; s < 5; s++) {
          corp.storeCycles(10);
          corp.process();
        }
        ns.corporation.sellProduct("TobaccoDiv", CityName.Aevum, pName, "MAX", "MP", true);
        ns.corporation.setProductMarketTA2("TobaccoDiv", pName, true);
      }
    }

    // 8. Bladeburner: active division + skills + Operation
    expect(ns.bladeburner.joinBladeburnerDivision()).toBe(true);
    const bb = Player.bladeburner;
    if (!bb) throw new Error("Bladeburner failed to initialize");
    bb.skillPoints = 500;
    ns.bladeburner.upgradeSkill("Blade's Intuition", 20);
    ns.bladeburner.upgradeSkill("Overclock", 20);
    ns.bladeburner.upgradeSkill("Reaper", 10);
    ns.bladeburner.startAction(BladeburnerActionType.Operation, "Investigation");

    // 9. 8 Sleeves actively working (distinct factions & companies per Bitburner rules)
    Player.sleevesFromCovenant = 5;
    recalculateNumberOfOwnedSleeves();
    expect(Player.sleeves.length).toBe(8);
    ns.singularity.applyToCompany(CompanyName.KuaiGongInternational, "Software");
    const sleeveFactions: readonly FactionName[] = [
      FactionName.CyberSec,
      FactionName.NiteSec,
      FactionName.TheBlackHand,
      FactionName.BitRunners,
    ];
    const sleeveCompanies: readonly CompanyName[] = [
      CompanyName.MegaCorp,
      CompanyName.ECorp,
      CompanyName.KuaiGongInternational,
    ];
    let facIdx = 0;
    let compIdx = 0;
    for (let i = 0; i < Player.sleeves.length; i++) {
      Player.sleeves[i].shock = 0;
      Player.sleeves[i].sync = 100;
      if (i % 3 === 0) {
        ns.sleeve.setToCommitCrime(i, CrimeType.homicide);
      } else if (i % 3 === 1) {
        ns.sleeve.setToCompanyWork(i, sleeveCompanies[compIdx++ % sleeveCompanies.length]);
      } else {
        ns.sleeve.setToFactionWork(i, sleeveFactions[facIdx++ % sleeveFactions.length], FactionWorkType.hacking);
      }
    }

    // 10. Fill Terminal to capacity (500 lines)
    Terminal.outputHistory = [];
    for (let i = 0; i < Settings.MaxTerminalCapacity; i++) {
      Terminal.outputHistory.push(new Output(`Endgame log line #${i}`, "primary"));
    }

    // 12. Spawn targetScripts real WorkerScripts across home + purchased + hacknet + standard servers
    const hostPool: BaseServer[] = [...purchasedHosts, ...hacknetHosts, ...rootedStandardHosts];
    const allHostsForScripts: BaseServer[] = [home, ...hostPool];
    for (const srv of allHostsForScripts) {
      for (const file of WORKER_SCRIPT_FILES) {
        srv.writeToScriptFile(file, IDLE_WORKER_CODE);
      }
    }

    let sampleRunningScript: RunningScript | null = null;
    const spawnWorkerOn = (srv: BaseServer, file: ScriptFilePath, args: ScriptArg[]): RunningScript => {
      const script = srv.scripts.get(file);
      if (!script) throw new Error(`Missing ${file} on ${srv.hostname}`);
      const rs = new RunningScript(script, 2, args);
      rs.threads = 1 as PositiveInteger;
      const pid = startWorkerScript(rs, srv);
      if (pid <= 0) {
        throw new Error(`Failed to spawn ${file} on ${srv.hostname} (ramUsed=${srv.ramUsed}/${srv.maxRam})`);
      }
      // Seed realistic runtime telemetry + logs so saveAllServers() & RunningScript serialization are realistic
      rs.recordHack(TARGET_HOSTNAMES[pid % TARGET_HOSTNAMES.length], 1.5e6, 4);
      rs.recordGrow(TARGET_HOSTNAMES[(pid + 1) % TARGET_HOSTNAMES.length], 3);
      rs.recordWeaken(TARGET_HOSTNAMES[(pid + 2) % TARGET_HOSTNAMES.length], 2);
      for (let l = 0; l < 5; l++) {
        rs.log(`tick=${l} target=${TARGET_HOSTNAMES[pid % TARGET_HOSTNAMES.length]} ok`);
      }
      return rs;
    };

    // Place homeUniqueKeysTarget unique (script, args) entries on home for BaseServer.isRunning() & ns.ps("home")
    for (let i = 0; i < homeUniqueKeysTarget; i++) {
      const file = WORKER_SCRIPT_FILES[i % WORKER_SCRIPT_FILES.length];
      const target = TARGET_HOSTNAMES[i % TARGET_HOSTNAMES.length];
      const rs = spawnWorkerOn(home, file, [target, i, i % 2 === 0]);
      if (sampleRunningScript === null) {
        sampleRunningScript = rs;
      }
    }

    // Distribute remaining workers across all 25 purchased + 20 hacknet + rooted standard servers
    const remaining = Math.max(0, targetScripts - homeUniqueKeysTarget);
    let spawned = homeUniqueKeysTarget;
    let cursor = 0;
    for (let i = 0; i < remaining; i++) {
      let host = hostPool[cursor % hostPool.length];
      let attempts = 0;
      while (host.maxRam - host.ramUsed < 2.01 && attempts < hostPool.length) {
        cursor++;
        attempts++;
        host = hostPool[cursor % hostPool.length];
      }
      if (host.maxRam - host.ramUsed < 2.01) {
        host = home;
      }
      const file = WORKER_SCRIPT_FILES[i % WORKER_SCRIPT_FILES.length];
      const target = TARGET_HOSTNAMES[i % TARGET_HOSTNAMES.length];
      spawnWorkerOn(host, file, [target, spawned]);
      spawned++;
      cursor++;
    }

    // Allow all compiled WorkerScripts' main() async calls to settle into their idle promises
    await new Promise<void>((resolve) => setTimeout(resolve, 25));

    if (!sampleRunningScript) throw new Error("No sample RunningScript created");
    // Grab a fresh NS proxy attached to an active WorkerScript with ample RAM budget
    const [firstWs] = Array.from(workerScripts.values());
    firstWs.scriptRef.ramUsage = 1024;
    const benchNs = firstWs.vars ?? NetscriptFunctions(firstWs);

    // Seed port 1 with a payload so ns.port.peek(1) exercises a real populated port
    const port1 = new PortHandle(1 as PortNumber);
    port1.write({ tick: 1, symbol: "ECP", price: 1234.56 });

    return {
      ns: benchNs,
      home,
      totalServers: GetAllServers(true).length,
      normalServers: GetAllServers(false).length,
      activeScripts: workerScripts.size,
      homeUniqueKeys: home.runningScriptMap.size,
      sampleRunningScript,
    };
  }

  test("1. Full-Endgame Per-Tick Latency Distribution (Engine.updateGame) + Isolated Per-Subsystem Breakdown", async () => {
    const randSpy = jest.spyOn(Math, "random").mockImplementation(createSeededRandom(0x7e57900d));
    try {
      const targetScripts = isFullProfile ? 2000 : 500;
      const homeKeys = isFullProfile ? 600 : 200;
      const world = await buildHeavyEndgameWorld(targetScripts, homeKeys);

      expect(world.activeScripts).toBeGreaterThanOrEqual(targetScripts);
      expect(world.totalServers).toBeGreaterThanOrEqual(115);
      expect(world.homeUniqueKeys).toBeGreaterThanOrEqual(homeKeys);

      // Warmup ticks for JIT stabilization
      let simTimeMs = 1_711_000_000_000;
      const warmupTicks = isFullProfile ? 25 : 10;
      for (let i = 0; i < warmupTicks; i++) {
        simTimeMs += CONSTANTS.MilliPerCycle;
        jest.setSystemTime(simTimeMs);
        Engine.updateGame(1);
      }

      // Measure individual Engine.updateGame(1) ticks
      const measureTicks = isFullProfile ? 300 : 60;
      const tickLatencies: number[] = [];
      for (let i = 0; i < measureTicks; i++) {
        simTimeMs += CONSTANTS.MilliPerCycle;
        jest.setSystemTime(simTimeMs);
        const t0 = performance.now();
        Engine.updateGame(1);
        const t1 = performance.now();
        tickLatencies.push(t1 - t0);
      }
      const tickStats = summarizeLatencies(tickLatencies);

      // Measure isolated per-subsystem latency matching exact Engine.updateGame & checkCounters cadences
      interface SubsystemRow {
        name: string;
        cadence: string;
        weightPerTick: number;
        calls: number;
        rawMeanMs: number;
        rawP95Ms: number;
        amortizedMsPerTick: number;
      }

      const benchSubsystem = (
        name: string,
        cadence: string,
        weightPerTick: number,
        calls: number,
        fn: () => void,
      ): SubsystemRow => {
        // Mini-warmup
        for (let w = 0; w < 5; w++) fn();
        const samples: number[] = [];
        for (let i = 0; i < calls; i++) {
          const s0 = performance.now();
          fn();
          const s1 = performance.now();
          samples.push(s1 - s0);
        }
        const st = summarizeLatencies(samples);
        return {
          name,
          cadence,
          weightPerTick,
          calls,
          rawMeanMs: st.meanMs,
          rawP95Ms: st.p95Ms,
          amortizedMsPerTick: st.meanMs * weightPerTick,
        };
      };

      const subIters = isFullProfile ? 200 : 40;
      const corp = Player.corporation;
      const gang = Player.gang;
      const bb = Player.bladeburner;
      if (!corp || !gang || !bb) throw new Error("Endgame subsystems missing");

      const subsystemRows: SubsystemRow[] = [
        benchSubsystem("Player.processWork(1)", "1/tick", 1, subIters, () => {
          Player.processWork(1);
        }),
        benchSubsystem("processStockPrices(1)", "1/tick", 1, subIters, () => {
          processStockPrices(1);
        }),
        benchSubsystem("gang.process(1)", "1/tick", 1, subIters, () => {
          gang.process(1);
        }),
        benchSubsystem("staneksGift.process(1)", "1/tick", 1, subIters, () => {
          staneksGift.process(1);
        }),
        benchSubsystem("corporation (store+process)", "1/tick (state/10)", 1, subIters, () => {
          corp.storeCycles(1);
          corp.process();
        }),
        benchSubsystem("bladeburner.storeCycles(1)", "1/tick", 1, subIters, () => {
          bb.storeCycles(1);
        }),
        benchSubsystem("bladeburner.process()", "1/5 ticks", 0.2, Math.max(20, Math.floor(subIters / 2)), () => {
          bb.storeCycles(5);
          bb.process();
        }),
        benchSubsystem("sleeves.forEach(process(1)) [8]", "1/tick", 1, subIters, () => {
          for (const sleeve of Player.sleeves) {
            sleeve.process(1);
          }
        }),
        benchSubsystem("processDarknet(1)", "1/tick", 1, subIters, () => {
          processDarknet(1);
        }),
        benchSubsystem(`updateOnlineScriptTimes(1) [${world.activeScripts}]`, "1/tick", 1, subIters, () => {
          updateOnlineScriptTimes(1);
        }),
        benchSubsystem("processHacknetEarnings(1) [20]", "1/tick", 1, subIters, () => {
          processHacknetEarnings(1);
        }),
        benchSubsystem("Engine.decrementAllCounters(1)", "1/tick", 1, subIters, () => {
          Engine.decrementAllCounters(1);
          Engine.Counters.autoSaveCounter = 999_999;
        }),
        benchSubsystem("processFactionInvitations()", "1/10 ticks", 0.1, Math.max(20, Math.floor(subIters / 2)), () => {
          processFactionInvitations();
        }),
        benchSubsystem(
          "processPassiveFactionRepGain(5)",
          "1/5 ticks",
          0.2,
          Math.max(20, Math.floor(subIters / 2)),
          () => {
            processPassiveFactionRepGain(5);
          },
        ),
        benchSubsystem("calculateAchievements()", "1/5 ticks", 0.2, Math.max(20, Math.floor(subIters / 2)), () => {
          calculateAchievements();
        }),
        benchSubsystem(
          "checkForMessagesToSend()",
          "1/150 ticks",
          1 / 150,
          Math.max(20, Math.floor(subIters / 4)),
          () => {
            checkForMessagesToSend();
          },
        ),
      ];

      const totalAmortizedMs = subsystemRows.reduce((acc, r) => acc + r.amortizedMsPerTick, 0);
      const sortedSubsystems = [...subsystemRows].sort((a, b) => b.amortizedMsPerTick - a.amortizedMsPerTick);

      // Core sanity invariants (zero engine errors, finite stats, valid measurements)
      expect(caughtEngineErrors).toStrictEqual([]);
      expect(Number.isFinite(Player.money)).toBe(true);
      expect(Number.isFinite(corp.funds)).toBe(true);
      expect(Number.isFinite(gang.respect)).toBe(true);
      expect(tickStats.meanMs).toBeGreaterThan(0);
      expect(totalAmortizedMs).toBeGreaterThan(0);

      const modeTag = isFullProfile ? "FULL (RUN_PROFILE=1)" : "SMOKE";
      const top3Summary = sortedSubsystems
        .slice(0, 3)
        .map(
          (r, idx) =>
            `#${idx + 1} ${r.name}: ${r.amortizedMsPerTick.toFixed(4)}ms/tick (${(
              (r.amortizedMsPerTick / totalAmortizedMs) *
              100
            ).toFixed(1)}%)`,
        )
        .join(" | ");
      const reportLines = [
        `\n=== LATE-GAME TICK PROFILE [${modeTag}] ===`,
        `World: ${world.activeScripts} active WorkerScripts | ${world.totalServers} total servers (${
          world.normalServers
        } normal+cloud+hacknet, ${
          world.totalServers - world.normalServers
        } darknet) | 8 Sleeves | home unique script keys: ${world.homeUniqueKeys}`,
        `Engine.updateGame(1) x ${tickStats.count} ticks: mean=${tickStats.meanMs.toFixed(
          3,
        )}ms | p50=${tickStats.p50Ms.toFixed(3)}ms | p95=${tickStats.p95Ms.toFixed(
          3,
        )}ms | p99=${tickStats.p99Ms.toFixed(3)}ms | max=${tickStats.maxMs.toFixed(3)}ms | >16.67ms: ${
          tickStats.over16ms
        }/${tickStats.count} | >50ms: ${tickStats.over50ms}/${tickStats.count}`,
        `Top 3 Heaviest Subsystems: ${top3Summary}`,
        "| Subsystem | Cadence | Raw Mean (ms) | Raw p95 (ms) | Amortized (ms/tick) | Share (%) |",
        "| :--- | :--- | ---: | ---: | ---: | ---: |",
        ...sortedSubsystems.map(
          (r) =>
            `| ${r.name} | ${r.cadence} | ${r.rawMeanMs.toFixed(4)} | ${r.rawP95Ms.toFixed(
              4,
            )} | ${r.amortizedMsPerTick.toFixed(4)} | ${((r.amortizedMsPerTick / totalAmortizedMs) * 100).toFixed(
              1,
            )}% |`,
        ),
        `| **Summed Isolated Subsystems** | **amortized** | — | — | **${totalAmortizedMs.toFixed(4)}** | **100.0%** |`,
        "",
      ];
      process.stdout.write(reportLines.join("\n"));
    } finally {
      randSpy.mockRestore();
    }
  }, 180_000);

  test("2. Hot-Path Micro-Profiles Under 2,000-Script / 115-Server State (NS Proxy, GetAllServers, Achievements, isRunning, scriptKey, Autosave, Terminal)", async () => {
    const randSpy = jest.spyOn(Math, "random").mockImplementation(createSeededRandom(0x1337c0de));
    try {
      const targetScripts = isFullProfile ? 2000 : 500;
      const homeKeys = isFullProfile ? 600 : 200;
      const world = await buildHeavyEndgameWorld(targetScripts, homeKeys);
      const { ns, home, sampleRunningScript } = world;

      interface MicroBenchRow {
        name: string;
        iterations: number;
        totalMs: number;
        usPerCall: number;
        opsPerSec: number;
        note: string;
      }

      const runMicro = (name: string, iterations: number, fn: (i: number) => void, note = ""): MicroBenchRow => {
        const warm = Math.min(200, Math.max(10, Math.floor(iterations * 0.05)));
        for (let i = 0; i < warm; i++) fn(i);
        const t0 = performance.now();
        for (let i = 0; i < iterations; i++) fn(i);
        const totalMs = Math.max(performance.now() - t0, 1e-6);
        return {
          name,
          iterations,
          totalMs,
          usPerCall: (totalMs * 1000) / iterations,
          opsPerSec: (iterations / totalMs) * 1000,
          note,
        };
      };

      const rows: MicroBenchRow[] = [];
      let sink = 0;

      // 1. NS hot-call dispatch via APIWrapper proxy
      const nsCalls = isFullProfile ? 50_000 : 5_000;
      rows.push(
        runMicro(
          "NS proxy: ns.port.peek(1)",
          nsCalls,
          () => {
            if (ns.port.peek(1) !== null) sink++;
          },
          "minimal-work APIWrapper dispatch",
        ),
      );
      rows.push(
        runMicro(
          "NS proxy: ns.getServerMoneyAvailable('n00dles')",
          nsCalls,
          () => {
            sink += ns.getServerMoneyAvailable("n00dles") > 0 ? 1 : 0;
          },
          "typical HGW monitor hot call",
        ),
      );
      const formulaServer = ns.getServer("n00dles");
      const formulaPlayer = ns.getPlayer();
      rows.push(
        runMicro(
          "NS proxy: ns.formulas.hacking.hackChance()",
          nsCalls,
          () => {
            sink += ns.formulas.hacking.hackChance(formulaServer, formulaPlayer);
          },
          "Formulas API proxy + validation",
        ),
      );
      const psCalls = isFullProfile ? 1_000 : 200;
      rows.push(
        runMicro(
          `NS proxy: ns.ps('home') [${world.homeUniqueKeys} keys]`,
          psCalls,
          () => {
            sink += ns.ps("home").length;
          },
          "enumerates all running scripts on home",
        ),
      );

      // 2. GetAllServers() and GetAllServers(true)
      const getAllCalls = isFullProfile ? 10_000 : 1_000;
      rows.push(
        runMicro(
          `GetAllServers(false) [${world.normalServers} srv]`,
          getAllCalls,
          () => {
            sink += GetAllServers(false).length;
          },
          "scans AllServers w/ IP + darknet filter",
        ),
      );
      rows.push(
        runMicro(
          `GetAllServers(true) [${world.totalServers} srv]`,
          getAllCalls,
          () => {
            sink += GetAllServers(true).length;
          },
          "scans AllServers w/ IP filter",
        ),
      );

      // 3. calculateAchievements() isolated distribution
      const achCalls = isFullProfile ? 300 : 40;
      const achSamples: number[] = [];
      for (let w = 0; w < 5; w++) calculateAchievements();
      for (let i = 0; i < achCalls; i++) {
        const s0 = performance.now();
        calculateAchievements();
        achSamples.push(performance.now() - s0);
      }
      const achStats = summarizeLatencies(achSamples);
      rows.push({
        name: "calculateAchievements()",
        iterations: achCalls,
        totalMs: achStats.totalMs,
        usPerCall: achStats.meanMs * 1000,
        opsPerSec: (achCalls / Math.max(achStats.totalMs, 1e-6)) * 1000,
        note: `p95=${achStats.p95Ms.toFixed(3)}ms, max=${achStats.maxMs.toFixed(3)}ms`,
      });

      // 4. BaseServer.isRunning(path) hit & miss + scriptKey(path, args)
      const isRunCalls = isFullProfile ? 10_000 : 1_000;
      const hitPath = "stocks/trader.js" as ScriptFilePath;
      const missPath = "nonexistent/missing.js" as ScriptFilePath;
      expect(home.isRunning(hitPath)).toBe(true);
      expect(home.isRunning(missPath)).toBe(false);
      rows.push(
        runMicro(
          `BaseServer.isRunning(hit) [${world.homeUniqueKeys} keys]`,
          isRunCalls,
          () => {
            if (home.isRunning(hitPath)) sink++;
          },
          "RegExp compile + map scan (hit)",
        ),
      );
      rows.push(
        runMicro(
          `BaseServer.isRunning(miss) [${world.homeUniqueKeys} keys]`,
          isRunCalls,
          () => {
            if (home.isRunning(missPath)) sink++;
          },
          "RegExp compile + full map scan (worst-case)",
        ),
      );
      const keyCalls = isFullProfile ? 50_000 : 5_000;
      rows.push(
        runMicro(
          "scriptKey(path, [])",
          keyCalls,
          () => {
            sink += scriptKey(hitPath, []).length;
          },
          "empty args JSON.stringify",
        ),
      );
      const nonEmptyArgs: ScriptArg[] = ["n00dles", 42, true];
      rows.push(
        runMicro(
          "scriptKey(path, ['n00dles', 42, true])",
          keyCalls,
          () => {
            sink += scriptKey(hitPath, nonEmptyArgs).length;
          },
          "3-arg JSON.stringify",
        ),
      );

      // 5. RunningScript.recordHack / recordGrow / recordWeaken
      const recCalls = isFullProfile ? 50_000 : 5_000;
      rows.push(
        runMicro(
          "RunningScript.recordHack/Grow/Weaken (x3)",
          recCalls,
          (i) => {
            const target = TARGET_HOSTNAMES[i % TARGET_HOSTNAMES.length];
            sampleRunningScript.recordHack(target, 1000, 1);
            sampleRunningScript.recordGrow(target, 1);
            sampleRunningScript.recordWeaken(target, 1);
          },
          "tuple allocation + Map.set per call",
        ),
      );

      // 6. Terminal.print / Terminal.append at capacity (500 lines & 10,000 lines O(N) splice scaling)
      const termCalls = isFullProfile ? 5_000 : 500;
      rows.push(
        runMicro(
          `Terminal.print() at cap=${Settings.MaxTerminalCapacity}`,
          termCalls,
          (i) => {
            Terminal.print(`burst output #${i}`);
          },
          "array splice(0,1) + TerminalEvents.emit()",
        ),
      );
      const prevTermCap = Settings.MaxTerminalCapacity;
      Settings.MaxTerminalCapacity = 10_000;
      Terminal.outputHistory = Array.from({ length: 10_000 }, (_, i) => new Output(`cap10k line #${i}`, "primary"));
      rows.push(
        runMicro(
          "Terminal.print() at cap=10000",
          isFullProfile ? 2_000 : 200,
          (i) => {
            Terminal.print(`burst10k output #${i}`);
          },
          "10k-line O(N) splice(0,1) scaling",
        ),
      );
      Settings.MaxTerminalCapacity = prevTermCap;
      Terminal.outputHistory = Terminal.outputHistory.slice(-prevTermCap);

      // 7. Full Autosave Serialization: saveAllServers() + getSaveData(false) WITH scripts + getSaveData(true) WITHOUT scripts
      const saveIters = isFullProfile ? 5 : 2;
      const saveAllSamples: number[] = [];
      let saveAllBytes = 0;
      for (let i = 0; i < saveIters; i++) {
        const s0 = performance.now();
        const json = saveAllServers();
        saveAllSamples.push(performance.now() - s0);
        saveAllBytes = json.length;
      }
      const saveAllStats = summarizeLatencies(saveAllSamples);
      rows.push({
        name: `saveAllServers() [${world.activeScripts} scripts]`,
        iterations: saveIters,
        totalMs: saveAllStats.totalMs,
        usPerCall: saveAllStats.meanMs * 1000,
        opsPerSec: (saveIters / Math.max(saveAllStats.totalMs, 1e-6)) * 1000,
        note: `mean=${saveAllStats.meanMs.toFixed(1)}ms, max=${saveAllStats.maxMs.toFixed(1)}ms, size=${(
          saveAllBytes /
          (1024 * 1024)
        ).toFixed(2)} MB`,
      });

      const fullSaveSamples: number[] = [];
      let fullSaveEncodedBytes = 0;
      let fullSaveRawJsonBytes = 0;
      let lastFullSaveData: SaveData = "";
      for (let i = 0; i < saveIters; i++) {
        const s0 = performance.now();
        const data = await getSaveData(false);
        fullSaveSamples.push(performance.now() - s0);
        lastFullSaveData = data;
        fullSaveEncodedBytes = typeof data === "string" ? data.length : data.byteLength;
      }
      const decodedFullJson = await decodeSaveData(lastFullSaveData);
      fullSaveRawJsonBytes = decodedFullJson.length;
      const fullSaveStats = summarizeLatencies(fullSaveSamples);
      rows.push({
        name: `getSaveData(false) [WITH ${world.activeScripts} scripts]`,
        iterations: saveIters,
        totalMs: fullSaveStats.totalMs,
        usPerCall: fullSaveStats.meanMs * 1000,
        opsPerSec: (saveIters / Math.max(fullSaveStats.totalMs, 1e-6)) * 1000,
        note: `mean=${fullSaveStats.meanMs.toFixed(1)}ms, max=${fullSaveStats.maxMs.toFixed(1)}ms, json=${(
          fullSaveRawJsonBytes /
          (1024 * 1024)
        ).toFixed(2)} MB, encoded=${(fullSaveEncodedBytes / 1024).toFixed(1)} KB`,
      });

      const noScriptsSaveSamples: number[] = [];
      let noScriptsEncodedBytes = 0;
      for (let i = 0; i < saveIters; i++) {
        const s0 = performance.now();
        const data = await getSaveData(true);
        noScriptsSaveSamples.push(performance.now() - s0);
        noScriptsEncodedBytes = typeof data === "string" ? data.length : data.byteLength;
      }
      const noScriptsStats = summarizeLatencies(noScriptsSaveSamples);
      rows.push({
        name: "getSaveData(true) [excludeRunningScripts]",
        iterations: saveIters,
        totalMs: noScriptsStats.totalMs,
        usPerCall: noScriptsStats.meanMs * 1000,
        opsPerSec: (saveIters / Math.max(noScriptsStats.totalMs, 1e-6)) * 1000,
        note: `mean=${noScriptsStats.meanMs.toFixed(1)}ms, max=${noScriptsStats.maxMs.toFixed(1)}ms, encoded=${(
          noScriptsEncodedBytes / 1024
        ).toFixed(1)} KB`,
      });

      // Optional DEC-014 hook: export exact full late-game save (with running scripts!) for Chrome 16373 UI benchmark
      const exportPath = process.env.EXPORT_LATEGAME_SAVE;
      if (exportPath) {
        if (exportPath.endsWith(".gz") && lastFullSaveData instanceof Uint8Array) {
          fs.writeFileSync(exportPath, lastFullSaveData);
        } else {
          fs.writeFileSync(exportPath, decodedFullJson, "utf8");
        }
      }

      expect(caughtEngineErrors).toStrictEqual([]);
      expect(sink).toBeGreaterThan(0);
      expect(saveAllBytes).toBeGreaterThan(100_000);
      expect(fullSaveRawJsonBytes).toBeGreaterThan(saveAllBytes);
      expect(fullSaveEncodedBytes).toBeGreaterThan(1000);
      expect(noScriptsEncodedBytes).toBeGreaterThan(1000);
      expect(Terminal.outputHistory.length).toBe(Settings.MaxTerminalCapacity);

      const modeTag = isFullProfile ? "FULL (RUN_PROFILE=1)" : "SMOKE";
      const tableLines = [
        `\n=== LATE-GAME HOT-PATH MICRO-PROFILES [${modeTag}] ===`,
        `World: ${world.activeScripts} active scripts | ${world.totalServers} total servers | home unique keys: ${world.homeUniqueKeys}`,
        "| Hot Path | Iters | Total (ms) | Mean (us/call) | Throughput (ops/s) | Notes |",
        "| :--- | ---: | ---: | ---: | ---: | :--- |",
        ...rows.map(
          (r) =>
            `| ${r.name} | ${r.iterations} | ${r.totalMs.toFixed(2)} | ${r.usPerCall.toFixed(2)} | ${Math.round(
              r.opsPerSec,
            ).toLocaleString("en-US")} | ${r.note} |`,
        ),
        "",
      ];
      process.stdout.write(tableLines.join("\n"));
    } finally {
      randSpy.mockRestore();
    }
  }, 180_000);
});
