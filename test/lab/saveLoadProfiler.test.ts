/**
 * DEC-019 Save Load / Cold Boot Full-Pipeline Stage Profiler (`读档全链路剖析`).
 *
 * Measures exact stage-by-stage millisecond & percentage breakdown of loading BOTH:
 *   1. A realistic heavy late-game gzipped save (500 scripts default smoke;
 *      `RUN_LOAD_PROFILE=1`: full 2,000 scripts / 155+ servers / 8 Sleeves /
 *      Corp + Gang + Bladeburner + Hacknet + StockMarket + Stanek + Darknet), AND
 *   2. Real upstream legacy save `test/jest/save-files/v3.0.1.gz`.
 *
 * Stages profiled:
 *   - Bonus (Wave C Autosave Comparison): `getSaveData(false)` split into
 *     Sync JSON Serialization ms vs Async Gzip Compression (`encodeJsonSaveString`) ms.
 *   - Stage 1: `decodeSaveData(gzBytes)` (gzip decompression + UTF-8 streaming decode)
 *   - Stage 2: Outer `JSON.parse(saveString, Reviver)` + `assertBitburnerSaveObjectType`
 *   - Stage 3: Per-subsystem deserialization (`loadPlayer`, `loadAllServers`,
 *     `loadCompanies`, `loadFactions`, `loadGo`, `loadDarkNet`, `loadInfiltrations`,
 *     `loadAliases`, `loadStaneksGift`, `loadStockMarket`, `loadSettings`,
 *     `loadLastExportBonus`, `loadAllGangs`, `evaluateVersionCompatibility` migration,
 *     and post-load init) + cross-check against monolithic `loadGame(gzBytes)`.
 *   - Stage 4a: Resuming saved scripts (`loadAllRunningScripts` sync freeze + async settle,
 *     plus isolated sub-component breakdown: `compile()` AST/moduleCache, `WorkerScript` +
 *     `NetscriptFunctions` proxy tree creation, and `scriptCalculateOfflineProduction`,
 *     plus cold 25-script uncached `compile()` micro-profile).
 *   - Stage 4b: `calculateOfflineProgress` (mirroring `Engine.load` lines 257-353)
 *     at BOTH 5 minutes offline (1,500 cycles) AND 24 hours offline (432,000 cycles),
 *     with every offline subsystem individually timed.
 */

import fs from "node:fs";
import path from "node:path";
import {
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
import { Player, loadPlayer, setPlayer } from "@player";
import { loadAliases, loadGlobalAliases } from "../../src/Alias";
import { initBitNodeMultipliers } from "../../src/BitNode/BitNode";
import { validBitNodes } from "../../src/BitNode/Constants";
import { tryGeneratingRandomContract } from "../../src/CodingContract/ContractGenerator";
import { loadCompanies } from "../../src/Company/Companies";
import { CONSTANTS } from "../../src/Constants";
import { resetIndustryResearchTrees } from "../../src/Corporation/data/IndustryData";
import { Fragments } from "../../src/CotMG/Fragment";
import { loadStaneksGift, staneksGift } from "../../src/CotMG/Helper";
import { clearDarknet, populateDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { loadDarkNet } from "../../src/DarkNet/effects/SaveLoad";
import { storeDarknetCycles } from "../../src/DarkNet/models/DarknetState";
import { hasDarknetAccess } from "../../src/DarkNet/utils/darknetAuthUtils";
import * as ExportBonus from "../../src/ExportBonus";
import { joinFaction, processPassiveFactionRepGain } from "../../src/Faction/FactionHelpers";
import { Factions, loadFactions } from "../../src/Faction/Factions";
import { loadAllGangs, resetGangs } from "../../src/Gang/AllGangs";
import { Go } from "../../src/Go/Go";
import { loadGo } from "../../src/Go/SaveLoad";
import { processHacknetEarnings, purchaseHacknet } from "../../src/Hacknet/HacknetHelpers";
import { loadInfiltrations } from "../../src/Infiltration/SaveLoadInfiltration";
import { generateNextPid } from "../../src/Netscript/Pid";
import { recentScripts } from "../../src/Netscript/RecentScripts";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { WorkerScript } from "../../src/Netscript/WorkerScript";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { NetscriptFunctions } from "../../src/NetscriptFunctions";
import { compile } from "../../src/NetscriptJSEvaluator";
import { NetscriptPorts } from "../../src/NetscriptPort";
import { loadAllRunningScripts, prestigeWorkerScripts, startWorkerScript } from "../../src/NetscriptWorker";
import type { ScriptFilePath } from "../../src/Paths/ScriptFilePath";
import {
  getFactionFieldWorkRepGain,
  getFactionSecurityWorkRepGain,
  getHackingWorkRepGain,
} from "../../src/PersonObjects/formulas/reputation";
import { recalculateNumberOfOwnedSleeves } from "../../src/PersonObjects/Sleeve/SleeveCovenantPurchases";
import { assertBitburnerSaveObjectType, getSaveData, loadedSaveObjectMiniDump, loadGame } from "../../src/SaveObject";
import { RunningScript } from "../../src/Script/RunningScript";
import { Script } from "../../src/Script/Script";
import { scriptCalculateOfflineProduction } from "../../src/Script/ScriptHelpers";
import { GetAllServers, GetServerOrThrow, loadAllServers, prestigeAllServers } from "../../src/Server/AllServers";
import type { BaseServer } from "../../src/Server/BaseServer";
import { Server } from "../../src/Server/Server";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Settings } from "../../src/Settings/Settings";
import { loadSettings } from "../../src/Settings/SettingsUtils";
import { Stock } from "../../src/StockMarket/Stock";
import {
  StockMarket,
  canAccessStockMarket,
  deleteStockMarket,
  initStockMarket,
  initSymbolToStockMap,
  isStockMarketInitialized,
  loadStockMarket,
  placeOrder,
  processStockPrices,
} from "../../src/StockMarket/StockMarket";
import { Terminal } from "../../src/Terminal";
import { Output } from "../../src/Terminal/OutputTypes";
import * as db from "../../src/db";
import type { PositiveInteger } from "../../src/types";
import { FormatsNeedToChange } from "../../src/ui/formatNumber";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import { UIEventEmitter, UIEventType } from "../../src/ui/UIEventEmitter";
import { Reviver } from "../../src/utils/GenericReviver";
import * as SaveDataUtils from "../../src/utils/SaveDataUtils";
import { evaluateVersionCompatibility } from "../../src/utils/SaveDataMigrationUtils";
import * as ExceptionAlert from "../../src/utils/helpers/exceptionAlert";
import { fixDoImportIssue, getNS, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

// Preserve native Blob before fixDoImportIssue so Uint8Array blobs used by
// SaveDataUtils.decompress() do NOT incur Utilities.ts's `String(Uint8Array)` overhead.
const NativeBlob = global.Blob;
fixDoImportIssue();
global.Blob = class extends NativeBlob {
  code: string;
  constructor(blobParts?: BlobPart[], options?: BlobPropertyBag) {
    super(blobParts, options);
    const first = (blobParts ?? [])[0];
    this.code = typeof first === "string" ? first : "";
  }
};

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

const LEGACY_V301_FIXTURE = path.resolve(__dirname, "../jest/save-files/v3.0.1.gz");
const BASE_SAVE_TIMESTAMP_MS = 1_715_000_000_000;
const FIVE_MIN_MS = 5 * 60 * 1000;
const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

const WORKER_SCRIPT_FILES: readonly ScriptFilePath[] = [
  "batch/hack.js" as ScriptFilePath,
  "batch/grow.js" as ScriptFilePath,
  "batch/weaken.js" as ScriptFilePath,
  "daemon/manager.js" as ScriptFilePath,
  "stocks/trader.js" as ScriptFilePath,
];

const TARGET_HOSTNAMES = ["n00dles", "foodnstuff", "joesguns", "harakiri-sushi", "iron-gym", "rho-construction"];

/**
 * Generates realistic ~35-line Bitburner worker script source code so `acorn.parse`
 * and `acorn-walk` exercise authentic endgame AST sizes during cold-boot compilation,
 * while remaining safely idle inside `main()` after load.
 */
function buildRealisticWorkerCode(role: string, variant: number): string {
  return [
    `// Realistic late-game ${role} worker (variant ${variant})`,
    `const CONFIG = { role: "${role}", variant: ${variant}, batchGapMs: 40, minSecurityPad: 0.5, maxMoneyRatio: 0.92 };`,
    `function computeBatchWindow(baseTime, threads, cores) {`,
    `  const coreBonus = 1 + (Math.max(1, cores) - 1) / 16;`,
    `  const scaled = Math.max(1, Math.floor(threads * coreBonus));`,
    `  return { durationMs: Math.round(baseTime), effectiveThreads: scaled, marginMs: CONFIG.batchGapMs * 4 };`,
    `}`,
    `function selectTargetPlan(host, money, maxMoney, sec, minSec) {`,
    `  const moneyPct = maxMoney > 0 ? money / maxMoney : 0;`,
    `  const secDelta = sec - minSec;`,
    `  if (secDelta > CONFIG.minSecurityPad) return { action: "weaken", weight: secDelta * 20 };`,
    `  if (moneyPct < CONFIG.maxMoneyRatio) return { action: "grow", weight: (1 - moneyPct) * 100 };`,
    `  return { action: "hack", weight: moneyPct * 50 };`,
    `}`,
    `function formatTelemetry(host, plan, windowInfo) {`,
    `  return \`[\${CONFIG.role}] host=\${host} action=\${plan.action} t=\${windowInfo.effectiveThreads} ms=\${windowInfo.durationMs}\`;`,
    `}`,
    `/** @param {NS} ns */`,
    `export async function main(ns) {`,
    `  const target = String(ns.args[0] ?? "n00dles");`,
    `  const plan = selectTargetPlan(target, 1e6, 1e7, 5, 1);`,
    `  const win = computeBatchWindow(1000, 1, 1);`,
    `  if (win.effectiveThreads < 0) ns.print(formatTelemetry(target, plan, win));`,
    `  await new Promise(() => {});`,
    `}`,
  ].join("\n");
}

function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface TimedEntry {
  name: string;
  ms: number;
  sizeBytes?: number;
}

interface Stage1to3Result {
  gzBytes: number;
  decodedChars: number;
  stage1DecodeMs: number;
  stage2OuterParseMs: number;
  stage2AssertMs: number;
  stage3Subsystems: TimedEntry[];
  stage3TotalMs: number;
  stages1to3TotalMs: number;
  serverCount: number;
  savedScriptsCount: number;
  uniqueServerScriptFiles: number;
  versionSave: string;
}

interface Stage4ScriptsResult {
  loadedWorkers: number;
  syncLoadAllScriptsMs: number;
  asyncSettleMs: number;
  isolatedCompileMs: number;
  isolatedCompiledScripts: number;
  isolatedWorkerCtorAndNsMs: number;
  isolatedScriptOffline5mMs: number;
  isolatedScriptOffline24hMs: number;
  coldUncached25ScriptsCompileMs: number;
}

interface OfflineBreakdownResult {
  label: string;
  offlineMs: number;
  numCyclesOffline: number;
  steps: TimedEntry[];
  totalMs: number;
}

interface SaveSplitStats {
  runs: number;
  syncMeanMs: number;
  syncMinMs: number;
  syncMaxMs: number;
  gzipMeanMs: number;
  gzipMinMs: number;
  gzipMaxMs: number;
  totalMeanMs: number;
  jsonBytes: number;
  gzBytes: number;
  gzPayload: Uint8Array<ArrayBuffer>;
}

function fmtMs(v: number): string {
  return `${v.toFixed(2)} ms`;
}

function fmtPct(part: number, total: number): string {
  if (total <= 0) return "0.0%";
  return `${((part / total) * 100).toFixed(1)}%`;
}

function fmtKb(bytes: number): string {
  return `${(bytes / 1024).toFixed(1)} KB`;
}

describe("DEC-019 Save Load / Cold Boot Stage Profiler", () => {
  const isFullProfile = process.env.RUN_LOAD_PROFILE === "1";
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
    jest.setSystemTime(BASE_SAVE_TIMESTAMP_MS);
    resetAllSingletons();
  });

  afterEach(() => {
    resetAllSingletons();
    Terminal.outputHistory = savedTerminalHistory.slice();
    jest.useRealTimers();
    jest.restoreAllMocks();
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
  });

  function resetAllSingletons(): void {
    prestigeWorkerScripts();
    cancelAllPendingSpawns();
    NetscriptPorts.clear();
    if (GetAllServers(true).length > 0) {
      try {
        clearDarknet();
      } catch {
        // Ignore when currentServer is not yet initialized on cold boot
      }
    }
    resetGangs();
    deleteStockMarket();
    resetIndustryResearchTrees();
    staneksGift.fragments.length = 0;
    recentScripts.length = 0;
  }

  function suppressNoisySideEffects(): void {
    Settings.AutosaveInterval = 999_999;
    Settings.ExcludeRunningScriptsFromSave = false;
    Settings.SuppressSavedGameToast = true;
    Settings.SuppressFactionInvites = true;
    Settings.SuppressErrorModals = true;
    Settings.SuppressTravelConfirmation = true;
    Settings.SuppressLoadPopups = true;
    Settings.MaxTerminalCapacity = 500;
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    jest.spyOn(SnackbarEvents, "emit").mockImplementation(() => {});
    jest.spyOn(db, "save").mockResolvedValue(undefined);
    jest.spyOn(db, "load").mockResolvedValue(undefined);
    jest.spyOn(ExceptionAlert, "exceptionAlert").mockImplementation((err: unknown) => {
      caughtEngineErrors.push(err instanceof Error ? err.message : String(err));
    });
  }

  async function buildHeavyEndgameWorld(targetScripts: number, homeUniqueKeysTarget: number): Promise<void> {
    setupBasicTestingEnvironment();
    resetIndustryResearchTrees();

    for (const sf of validBitNodes) {
      Player.sourceFiles.set(sf, 3);
    }
    const nsInit = getNS();
    nsInit.singularity.b1tflum3(1);
    resetIndustryResearchTrees();
    suppressNoisySideEffects();

    Player.money = 1e24;
    Player.karma = -100_000;
    Player.exp.hacking = 1e10;
    Player.exp.strength = 1e8;
    Player.exp.defense = 1e8;
    Player.exp.dexterity = 1e8;
    Player.exp.agility = 1e8;
    Player.exp.charisma = 1e8;
    Player.playtimeSinceLastAug = 10_800_000; // 3h active run for realistic offline income math
    Player.totalPlaytime = 108_000_000;
    Player.playtimeSinceLastBitnode = 36_000_000;
    Player.moneySourceA.hacking = 1e14;
    Player.lastUpdate = BASE_SAVE_TIMESTAMP_MS;
    Player.lastSave = BASE_SAVE_TIMESTAMP_MS;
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

    // 1. Darknet network
    populateDarknet();
    expect(hasDarknetAccess()).toBe(true);

    const ns = getNS();
    home.maxRam = 1_048_576;

    // 1b. Stanek's Gift
    expect(ns.stanek.acceptGift()).toBe(true);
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

    // 3. 20 Hacknet Servers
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

    // Root standard servers so scripts run across the entire network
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

    // 4. StockMarket (33 stocks + 66 active orders)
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

    // 5. Factions & Companies & Player Work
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

    // 6. 12-Member Gang with Territory Warfare Engaged
    expect(ns.gang.createGang(FactionName.SlumSnakes)).toBe(true);
    const gang = Player.gang;
    if (!gang) throw new Error("Gang failed to initialize");
    const gangEquip: readonly GangMemberUpgradeName[] = [
      GangMemberUpgradeNameEnum.Bat,
      GangMemberUpgradeNameEnum.Katana,
      GangMemberUpgradeNameEnum.Vest,
      GangMemberUpgradeNameEnum.BionicArms,
    ];
    gang.respect = 1e9;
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

    // 7. Corporation (2 Divisions x 6 Cities, Market-TA.II, 3 Tobacco Products, Exports)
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
        for (let s = 0; s < 5; s++) {
          corp.storeCycles(10);
          corp.process();
        }
        ns.corporation.sellProduct("TobaccoDiv", CityName.Aevum, pName, "MAX", "MP", true);
        ns.corporation.setProductMarketTA2("TobaccoDiv", pName, true);
      }
    }

    // 8. Bladeburner
    expect(ns.bladeburner.joinBladeburnerDivision()).toBe(true);
    const bb = Player.bladeburner;
    if (!bb) throw new Error("Bladeburner failed to initialize");
    bb.skillPoints = 500;
    ns.bladeburner.upgradeSkill("Blade's Intuition", 20);
    ns.bladeburner.upgradeSkill("Overclock", 20);
    ns.bladeburner.upgradeSkill("Reaper", 10);
    ns.bladeburner.startAction(BladeburnerActionType.Operation, "Investigation");

    // 9. All 8 Sleeves actively working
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

    // 10. Terminal lines
    Terminal.outputHistory = [];
    for (let i = 0; i < Settings.MaxTerminalCapacity; i++) {
      Terminal.outputHistory.push(new Output(`Endgame log line #${i}`, "primary"));
    }

    // 11. Deploy realistic ~30-line JS files across all hosts and spawn targetScripts workers
    const hostPool: BaseServer[] = [...purchasedHosts, ...hacknetHosts, ...rootedStandardHosts];
    const allHostsForScripts: BaseServer[] = [home, ...hostPool];
    const scriptSources = WORKER_SCRIPT_FILES.map((file, idx) => buildRealisticWorkerCode(file, idx));
    for (const srv of allHostsForScripts) {
      for (let f = 0; f < WORKER_SCRIPT_FILES.length; f++) {
        srv.writeToScriptFile(WORKER_SCRIPT_FILES[f], scriptSources[f]);
      }
    }

    const spawnWorkerOn = (srv: BaseServer, file: ScriptFilePath, args: ScriptArg[]): void => {
      const script = srv.scripts.get(file);
      if (!script) throw new Error(`Missing ${file} on ${srv.hostname}`);
      const rs = new RunningScript(script, 2, args);
      rs.threads = 1 as PositiveInteger;
      const pid = startWorkerScript(rs, srv);
      if (pid <= 0) {
        throw new Error(`Failed to spawn ${file} on ${srv.hostname} (ramUsed=${srv.ramUsed}/${srv.maxRam})`);
      }
      // Realistic runtime stats so offline production math executes full grow/weaken/exp/money logic
      rs.onlineRunningTime = 3600;
      rs.onlineExpGained = 5e5;
      rs.onlineMoneyMade = 1e10;
      rs.recordHack(TARGET_HOSTNAMES[pid % TARGET_HOSTNAMES.length], 1.5e6, 4);
      rs.recordGrow(TARGET_HOSTNAMES[(pid + 1) % TARGET_HOSTNAMES.length], 3);
      rs.recordWeaken(TARGET_HOSTNAMES[(pid + 2) % TARGET_HOSTNAMES.length], 2);
      for (let l = 0; l < 5; l++) {
        rs.log(`tick=${l} target=${TARGET_HOSTNAMES[pid % TARGET_HOSTNAMES.length]} ok`);
      }
    };

    for (let i = 0; i < homeUniqueKeysTarget; i++) {
      const file = WORKER_SCRIPT_FILES[i % WORKER_SCRIPT_FILES.length];
      const target = TARGET_HOSTNAMES[i % TARGET_HOSTNAMES.length];
      spawnWorkerOn(home, file, [target, i, i % 2 === 0]);
    }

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

    await new Promise<void>((resolve) => setTimeout(resolve, 25));
    Player.lastUpdate = BASE_SAVE_TIMESTAMP_MS;
    Player.lastSave = BASE_SAVE_TIMESTAMP_MS;
  }

  /**
   * Measures real `getSaveData(false)` split into:
   *   1. Synchronous main-thread JSON serialization ms (up to calling `encodeJsonSaveString`)
   *   2. Async gzip compression ms (`encodeJsonSaveString`)
   */
  async function measureSaveSyncVsGzipSplit(runs: number): Promise<SaveSplitStats> {
    const syncSamples: number[] = [];
    const gzipSamples: number[] = [];
    const totalSamples: number[] = [];
    let jsonBytes = 0;
    let lastGz: Uint8Array<ArrayBuffer> | null = null;

    const origEncode = SaveDataUtils.encodeJsonSaveString;
    let currentRunStart = 0;
    let currentSyncMs = 0;
    let currentGzipMs = 0;

    const encodeSpy = jest.spyOn(SaveDataUtils, "encodeJsonSaveString").mockImplementation(async (jsonStr: string) => {
      const tEncodeStart = performance.now();
      currentSyncMs = tEncodeStart - currentRunStart;
      jsonBytes = Buffer.byteLength(jsonStr, "utf8");
      const encoded = await origEncode(jsonStr);
      currentGzipMs = performance.now() - tEncodeStart;
      return encoded;
    });

    try {
      for (let i = 0; i < runs; i++) {
        currentSyncMs = 0;
        currentGzipMs = 0;
        currentRunStart = performance.now();
        const saveData = await getSaveData(false);
        const totalMs = performance.now() - currentRunStart;

        syncSamples.push(currentSyncMs);
        gzipSamples.push(currentGzipMs);
        totalSamples.push(totalMs);

        if (!(saveData instanceof Uint8Array)) {
          throw new Error("Expected gzipped binary SaveData Uint8Array from getSaveData(false)");
        }
        lastGz = new Uint8Array(saveData);
      }
    } finally {
      encodeSpy.mockRestore();
    }

    if (!lastGz) throw new Error("Failed to capture gzipped save payload");
    const mean = (arr: number[]): number => arr.reduce((a, b) => a + b, 0) / arr.length;
    return {
      runs,
      syncMeanMs: mean(syncSamples),
      syncMinMs: Math.min(...syncSamples),
      syncMaxMs: Math.max(...syncSamples),
      gzipMeanMs: mean(gzipSamples),
      gzipMinMs: Math.min(...gzipSamples),
      gzipMaxMs: Math.max(...gzipSamples),
      totalMeanMs: mean(totalSamples),
      jsonBytes,
      gzBytes: lastGz.byteLength,
      gzPayload: lastGz,
    };
  }

  /**
   * Profiles Stages 1, 2, and 3 in exact `SaveObject.loadGame()` order on a freshly
   * cleared engine state so every deserialization step runs cold against empty singletons.
   */
  async function profileStages1to3Once(gzBytes: Uint8Array<ArrayBuffer>): Promise<Stage1to3Result> {
    resetAllSingletons();
    prestigeAllServers();

    // Stage 1: Gzip decompression + UTF-8 decode
    const tS1Start = performance.now();
    const jsonSaveString = await SaveDataUtils.decodeSaveData(gzBytes);
    const stage1DecodeMs = performance.now() - tS1Start;

    // Stage 2: Outer JSON.parse(..., Reviver) + BitburnerSaveObject envelope validation
    const tS2Start = performance.now();
    const saveObj: unknown = JSON.parse(jsonSaveString, Reviver);
    const stage2OuterParseMs = performance.now() - tS2Start;

    const tS2AssertStart = performance.now();
    if (
      saveObj != null &&
      typeof saveObj === "object" &&
      "VersionSave" in saveObj &&
      typeof saveObj.VersionSave === "string"
    ) {
      loadedSaveObjectMiniDump.VersionSave = saveObj.VersionSave;
    }
    assertBitburnerSaveObjectType(saveObj);
    const stage2AssertMs = performance.now() - tS2AssertStart;

    // Stage 3: Per-subsystem deserialization (exact SaveObject.loadGame sequence)
    const subsystems: TimedEntry[] = [];
    const timeSync = (name: string, payload: unknown, fn: () => void): void => {
      const sizeBytes = typeof payload === "string" ? payload.length : JSON.stringify(payload ?? "").length;
      const t0 = performance.now();
      fn();
      subsystems.push({ name, ms: performance.now() - t0, sizeBytes });
    };

    timeSync("loadPlayer", saveObj.PlayerSave, () => {
      setPlayer(loadPlayer(saveObj.PlayerSave));
    });
    timeSync("loadAllServers", saveObj.AllServersSave, () => {
      loadAllServers(saveObj.AllServersSave);
    });
    timeSync("loadCompanies", saveObj.CompaniesSave, () => {
      loadCompanies(saveObj.CompaniesSave);
    });
    timeSync("loadFactions", saveObj.FactionsSave, () => {
      loadFactions(saveObj.FactionsSave, Player);
    });
    timeSync("loadGo", saveObj.GoSave, () => {
      loadGo(saveObj.GoSave);
    });
    timeSync("loadDarkNet", saveObj.DarknetSave, () => {
      loadDarkNet(saveObj.DarknetSave);
    });
    timeSync("loadInfiltrations", saveObj.InfiltrationsSave, () => {
      loadInfiltrations(saveObj.InfiltrationsSave);
    });
    timeSync("loadAliases (+Global)", saveObj.AliasesSave + saveObj.GlobalAliasesSave, () => {
      loadAliases(saveObj.AliasesSave);
      loadGlobalAliases(saveObj.GlobalAliasesSave);
    });
    timeSync("loadStaneksGift", saveObj.StaneksGiftSave, () => {
      loadStaneksGift(saveObj.StaneksGiftSave, loadedSaveObjectMiniDump.VersionSave);
    });
    timeSync("loadStockMarket", saveObj.StockMarketSave, () => {
      loadStockMarket(saveObj.StockMarketSave);
    });
    timeSync("loadSettings", saveObj.SettingsSave ?? "", () => {
      if (saveObj.SettingsSave) {
        loadSettings(saveObj.SettingsSave);
      }
      // Keep headless load popup suppression active after loading saved settings
      Settings.SuppressLoadPopups = true;
      Settings.SuppressSavedGameToast = true;
      Settings.SuppressErrorModals = true;
    });
    timeSync("loadLastExportBonus", saveObj.LastExportBonus ?? "", () => {
      if (saveObj.LastExportBonus) {
        const lastExportBonus: unknown = JSON.parse(saveObj.LastExportBonus);
        if (typeof lastExportBonus === "number" && Number.isFinite(lastExportBonus)) {
          ExportBonus.setLastExportBonus(lastExportBonus);
        }
      }
    });
    timeSync("loadAllGangs", saveObj.AllGangsSave ?? "", () => {
      if (Player.gang && saveObj.AllGangsSave) {
        loadAllGangs(saveObj.AllGangsSave);
      }
    });

    // Migration checks (evaluateVersionCompatibility)
    const tMigStart = performance.now();
    if (saveObj.VersionSave) {
      const ver: unknown = JSON.parse(saveObj.VersionSave);
      if (typeof ver === "string" || typeof ver === "number") {
        await evaluateVersionCompatibility(ver);
      }
    }
    subsystems.push({
      name: "migration (evaluateVersionCompatibility)",
      ms: performance.now() - tMigStart,
      sizeBytes: (saveObj.VersionSave ?? "").length,
    });

    // Post-load engine initialization (loadGame tail + Engine.load pre-offline init)
    const tPostStart = performance.now();
    if (hasDarknetAccess()) {
      populateDarknet();
    }
    FormatsNeedToChange.emit();
    initBitNodeMultipliers();
    if (isStockMarketInitialized()) {
      initSymbolToStockMap();
    }
    Player.applyEntropy(Player.entropy);
    subsystems.push({
      name: "postLoadInit (darknet+BN+stocks+entropy)",
      ms: performance.now() - tPostStart,
      sizeBytes: 0,
    });

    const stage3TotalMs = subsystems.reduce((acc, s) => acc + s.ms, 0);
    const allServers = GetAllServers(true);
    let savedScriptsCount = 0;
    let uniqueServerScriptFiles = 0;
    for (const srv of allServers) {
      savedScriptsCount += srv.savedScripts?.length ?? 0;
      uniqueServerScriptFiles += srv.scripts.size;
    }

    return {
      gzBytes: gzBytes.byteLength,
      decodedChars: jsonSaveString.length,
      stage1DecodeMs,
      stage2OuterParseMs,
      stage2AssertMs,
      stage3Subsystems: subsystems,
      stage3TotalMs,
      stages1to3TotalMs: stage1DecodeMs + stage2OuterParseMs + stage2AssertMs + stage3TotalMs,
      serverCount: allServers.length,
      savedScriptsCount,
      uniqueServerScriptFiles,
      versionSave: saveObj.VersionSave ?? "(none)",
    };
  }

  /**
   * Profiles Stage 4a: resuming all saved scripts via real `loadAllRunningScripts()`
   * + isolated breakdown of `compile()` (AST parse/walk), `WorkerScript`/`NetscriptFunctions`
   * proxy tree construction, `scriptCalculateOfflineProduction`, and cold uncached `compile()`.
   */
  async function profileStage4Scripts(
    gzBytes: Uint8Array<ArrayBuffer>,
    saveBaseTimeMs: number,
  ): Promise<Stage4ScriptsResult> {
    // Pass A: Uninstrumented authentic `loadAllRunningScripts()` main-thread timing (5 min offline)
    await profileStages1to3Once(gzBytes);
    Player.lastUpdate = saveBaseTimeMs;
    jest.setSystemTime(saveBaseTimeMs + FIVE_MIN_MS);

    loadAllRunningScripts();
    const tSyncStart = performance.now();
    UIEventEmitter.emit(UIEventType.MainUILoaded);
    const syncLoadAllScriptsMs = performance.now() - tSyncStart;

    const loadedWorkers = workerScripts.size;

    // Wait for async module imports / main() initial entries to settle
    const tAsyncStart = performance.now();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    const asyncSettleMs = performance.now() - tAsyncStart;

    // Pass B: Reload clean state and measure isolated Stage 4a sub-components cleanly
    await profileStages1to3Once(gzBytes);
    Player.lastUpdate = saveBaseTimeMs;
    const savedLastUpdate = Player.lastUpdate;
    const savedPlaytime = Player.playtimeSinceLastAug;

    // B1. Isolated `compile()` across every (server, script) referenced by savedScripts
    const compiledPairs = new Set<Script>();
    const compilePromises: Promise<unknown>[] = [];
    const tCompileStart = performance.now();
    for (const srv of GetAllServers(true)) {
      const rsList = srv.savedScripts;
      if (!rsList) continue;
      for (const rs of rsList) {
        const script = srv.scripts.get(rs.filename);
        if (script && !compiledPairs.has(script)) {
          compiledPairs.add(script);
          compilePromises.push(compile(script, srv.scripts));
        }
      }
    }
    const isolatedCompileMs = performance.now() - tCompileStart;
    await Promise.allSettled(compilePromises);

    // B2. Isolated `new WorkerScript(rs, pid, NetscriptFunctions)` proxy construction
    const tCtorStart = performance.now();
    for (const srv of GetAllServers(true)) {
      const rsList = srv.savedScripts;
      if (!rsList) continue;
      for (const rs of rsList) {
        if (!srv.scripts.has(rs.filename)) continue;
        new WorkerScript(rs, generateNextPid(), NetscriptFunctions);
      }
    }
    const isolatedWorkerCtorAndNsMs = performance.now() - tCtorStart;

    // B3. Isolated `scriptCalculateOfflineProduction` (5 min offline)
    jest.setSystemTime(saveBaseTimeMs + FIVE_MIN_MS);
    const tOff5mStart = performance.now();
    for (const srv of GetAllServers(true)) {
      const rsList = srv.savedScripts;
      if (!rsList) continue;
      for (const rs of rsList) {
        scriptCalculateOfflineProduction(rs, savedLastUpdate, savedPlaytime);
      }
    }
    const isolatedScriptOffline5mMs = performance.now() - tOff5mStart;

    // B4. Isolated `scriptCalculateOfflineProduction` (24h offline on clean reload)
    await profileStages1to3Once(gzBytes);
    Player.lastUpdate = saveBaseTimeMs;
    jest.setSystemTime(saveBaseTimeMs + TWENTY_FOUR_HOURS_MS);
    const tOff24hStart = performance.now();
    for (const srv of GetAllServers(true)) {
      const rsList = srv.savedScripts;
      if (!rsList) continue;
      for (const rs of rsList) {
        scriptCalculateOfflineProduction(rs, saveBaseTimeMs, Player.playtimeSinceLastAug);
      }
    }
    const isolatedScriptOffline24hMs = performance.now() - tOff24hStart;

    // B5. Cold uncached `compile()` on 25 unique never-before-seen realistic scripts
    const coldMap = new Map<ScriptFilePath, Script>();
    const coldScripts: Script[] = [];
    const uniqueRunTag = Math.floor(performance.now() * 1000);
    for (let i = 0; i < 25; i++) {
      const filePath = `cold/worker-${i}.js` as ScriptFilePath;
      const sc = new Script(filePath, buildRealisticWorkerCode(`cold-${uniqueRunTag}-${i}`, i), SpecialServers.Home);
      coldMap.set(filePath, sc);
      coldScripts.push(sc);
    }
    const coldPromises: Promise<unknown>[] = [];
    const tColdStart = performance.now();
    for (const sc of coldScripts) {
      coldPromises.push(compile(sc, coldMap));
    }
    const coldUncached25ScriptsCompileMs = performance.now() - tColdStart;
    await Promise.allSettled(coldPromises);

    return {
      loadedWorkers,
      syncLoadAllScriptsMs,
      asyncSettleMs,
      isolatedCompileMs,
      isolatedCompiledScripts: compiledPairs.size,
      isolatedWorkerCtorAndNsMs,
      isolatedScriptOffline5mMs,
      isolatedScriptOffline24hMs,
      coldUncached25ScriptsCompileMs,
    };
  }

  /**
   * Profiles Stage 4b (`calculateOfflineProgress` mirroring `Engine.load` lines 257-353)
   * on a freshly reloaded save for a given offline duration (`5 min` or `24h`).
   */
  async function profileStage4bOffline(
    gzBytes: Uint8Array<ArrayBuffer>,
    saveBaseTimeMs: number,
    offlineMs: number,
    label: string,
  ): Promise<OfflineBreakdownResult> {
    await profileStages1to3Once(gzBytes);
    Player.lastUpdate = saveBaseTimeMs;
    const nowMs = saveBaseTimeMs + offlineMs;
    jest.setSystemTime(nowMs);

    const numCyclesOffline = Math.floor(offlineMs / CONSTANTS.MilliPerCycle);
    const steps: TimedEntry[] = [];
    const timeStep = (name: string, fn: () => void): void => {
      const t0 = performance.now();
      fn();
      steps.push({ name, ms: performance.now() - t0 });
    };

    timeStep("tryGeneratingRandomContract", () => {
      tryGeneratingRandomContract((offlineMs * 3) / CONSTANTS.MillisecondsPerTenMinutes);
    });

    timeStep("offlineHackingIncome + Player.processWork/factions", () => {
      let offlineHackingIncome =
        (Player.moneySourceA.hacking / Player.playtimeSinceLastAug) * offlineMs * CONSTANTS.OfflineHackingIncome;
      if (!Number.isFinite(offlineHackingIncome)) {
        offlineHackingIncome = 0;
      }
      Player.gainMoney(offlineHackingIncome, "hacking");

      if (Player.currentWork !== null) {
        Player.focus = !Settings.SuppressLoadPopups;
        Player.processWork(numCyclesOffline);
      } else if (Player.bitNodeN !== 2) {
        for (let i = 0; i < Player.factions.length; i++) {
          const facName = Player.factions[i];
          if (!Object.hasOwn(Factions, facName)) continue;
          const faction = Factions[facName];
          if (!faction.isMember) continue;
          const info = faction.getInfo();
          if (!info.offersWork()) continue;
          if (Player.getGangName() === facName) continue;
          const hRep = getHackingWorkRepGain(Player, faction.favor);
          const sRep = getFactionSecurityWorkRepGain(Player, faction.favor);
          const fRep = getFactionFieldWorkRepGain(Player, faction.favor);
          const reputationRate = Math.max(hRep, sRep, fRep) / Player.factions.length;
          faction.playerReputation += reputationRate * numCyclesOffline;
        }
      }
    });

    timeStep("processHacknetEarnings", () => {
      processHacknetEarnings(numCyclesOffline);
    });

    timeStep("processPassiveFactionRepGain", () => {
      processPassiveFactionRepGain(numCyclesOffline);
    });

    timeStep("processStockPrices", () => {
      if (canAccessStockMarket()) {
        processStockPrices(numCyclesOffline);
      }
    });

    timeStep("Player.gang.process", () => {
      if (Player.gang) {
        Player.gang.process(numCyclesOffline);
      }
    });

    timeStep("Player.corporation.storeCycles", () => {
      if (Player.corporation) {
        Player.corporation.storeCycles(numCyclesOffline);
      }
    });

    timeStep("Player.bladeburner.storeCycles", () => {
      if (Player.bladeburner) {
        Player.bladeburner.storeCycles(numCyclesOffline);
      }
    });

    timeStep("Go.storeCycles", () => {
      Go.storeCycles(numCyclesOffline);
    });

    timeStep("storeDarknetCycles", () => {
      storeDarknetCycles(numCyclesOffline);
    });

    timeStep("staneksGift.process", () => {
      staneksGift.process(numCyclesOffline);
    });

    timeStep(`Player.sleeves.process (${Player.sleeves.length} sleeves)`, () => {
      Player.sleeves.forEach((sleeve) => sleeve.process(numCyclesOffline));
    });

    const totalMs = steps.reduce((acc, s) => acc + s.ms, 0);
    return { label, offlineMs, numCyclesOffline, steps, totalMs };
  }

  function formatFullLoadReport(
    title: string,
    stages1to3Runs: readonly Stage1to3Result[],
    monolithicLoadGameMs: number,
    stage4Scripts: Stage4ScriptsResult,
    offline5m: OfflineBreakdownResult,
    offline24h: OfflineBreakdownResult,
    saveSplit?: SaveSplitStats,
  ): string {
    const first = stages1to3Runs[0];
    const runCount = stages1to3Runs.length;
    const avg = (sel: (r: Stage1to3Result) => number): number =>
      stages1to3Runs.reduce((acc, r) => acc + sel(r), 0) / runCount;

    const s1Avg = avg((r) => r.stage1DecodeMs);
    const s2ParseAvg = avg((r) => r.stage2OuterParseMs);
    const s2AssertAvg = avg((r) => r.stage2AssertMs);
    const s2Avg = s2ParseAvg + s2AssertAvg;
    const s3Avg = avg((r) => r.stage3TotalMs);
    const s1to3Avg = avg((r) => r.stages1to3TotalMs);

    const avgSubsystems: TimedEntry[] = first.stage3Subsystems.map((sub, idx) => ({
      name: sub.name,
      sizeBytes: sub.sizeBytes,
      ms: avg((r) => r.stage3Subsystems[idx].ms),
    }));
    const sortedSubs = [...avgSubsystems].sort((a, b) => b.ms - a.ms);

    const totalBoot5m = s1to3Avg + stage4Scripts.syncLoadAllScriptsMs + offline5m.totalMs;
    const totalBoot24h =
      s1to3Avg +
      stage4Scripts.syncLoadAllScriptsMs -
      stage4Scripts.isolatedScriptOffline5mMs +
      stage4Scripts.isolatedScriptOffline24hMs +
      offline24h.totalMs;

    const lines: string[] = [];
    lines.push(`\n================================================================================`);
    lines.push(`[DEC-019 SAVE LOAD / COLD BOOT PROFILE] ${title}`);
    lines.push(
      `Payload: gz=${fmtKb(first.gzBytes)} -> json=${fmtKb(first.decodedChars)} | ` +
        `servers=${first.serverCount} | savedScripts=${first.savedScriptsCount} | ` +
        `scriptFiles=${first.uniqueServerScriptFiles} | VersionSave=${first.versionSave} | runs=${runCount}`,
    );
    lines.push(`================================================================================`);

    if (saveSplit) {
      lines.push(`\n[BONUS — Wave C Autosave Split: getSaveData(false) across ${saveSplit.runs} runs]`);
      lines.push(
        `  Sync JSON Serialization : mean=${fmtMs(saveSplit.syncMeanMs)} ` +
          `(min=${fmtMs(saveSplit.syncMinMs)}, max=${fmtMs(saveSplit.syncMaxMs)}) ` +
          `[${fmtPct(saveSplit.syncMeanMs, saveSplit.totalMeanMs)}] | json=${fmtKb(saveSplit.jsonBytes)}`,
      );
      lines.push(
        `  Async Gzip Compression  : mean=${fmtMs(saveSplit.gzipMeanMs)} ` +
          `(min=${fmtMs(saveSplit.gzipMinMs)}, max=${fmtMs(saveSplit.gzipMaxMs)}) ` +
          `[${fmtPct(saveSplit.gzipMeanMs, saveSplit.totalMeanMs)}] | gz=${fmtKb(saveSplit.gzBytes)} ` +
          `(ratio ${(saveSplit.jsonBytes / saveSplit.gzBytes).toFixed(1)}x)`,
      );
      lines.push(`  Total getSaveData(false): mean=${fmtMs(saveSplit.totalMeanMs)}`);
    }

    lines.push(`\n[END-TO-END COLD BOOT SUMMARY (Main-Thread Blocking Breakdown)]`);
    lines.push(
      `  Stage 1 — decodeSaveData (gzip+UTF8)     : ${fmtMs(s1Avg).padStart(10)}  ` +
        `(${fmtPct(s1Avg, totalBoot5m).padStart(5)} of 5m boot)  [cold run1=${fmtMs(first.stage1DecodeMs)}]`,
    );
    lines.push(
      `  Stage 2 — Outer JSON.parse + Reviver     : ${fmtMs(s2Avg).padStart(10)}  ` +
        `(${fmtPct(s2Avg, totalBoot5m).padStart(5)} of 5m boot)  [parse=${fmtMs(s2ParseAvg)}, assert=${fmtMs(
          s2AssertAvg,
        )}]`,
    );
    lines.push(
      `  Stage 3 — Subsystem Deserialization      : ${fmtMs(s3Avg).padStart(10)}  ` +
        `(${fmtPct(s3Avg, totalBoot5m).padStart(5)} of 5m boot)  [monolithic loadGame=${fmtMs(monolithicLoadGameMs)}]`,
    );
    lines.push(
      `  Stage 4a — loadAllRunningScripts (sync)  : ${fmtMs(stage4Scripts.syncLoadAllScriptsMs).padStart(10)}  ` +
        `(${fmtPct(stage4Scripts.syncLoadAllScriptsMs, totalBoot5m).padStart(5)} of 5m boot)  ` +
        `[${stage4Scripts.loadedWorkers} workers, async settle=${fmtMs(stage4Scripts.asyncSettleMs)}]`,
    );
    lines.push(
      `  Stage 4b — offlineProgress (5m / 1.5k c) : ${fmtMs(offline5m.totalMs).padStart(10)}  ` +
        `(${fmtPct(offline5m.totalMs, totalBoot5m).padStart(5)} of 5m boot)`,
    );
    lines.push(`  ------------------------------------------------------------------------------`);
    lines.push(`  TOTAL Cold Boot (5 min offline)          : ${fmtMs(totalBoot5m).padStart(10)}`);
    lines.push(
      `  TOTAL Cold Boot (24h offline, 432k cyc)  : ${fmtMs(totalBoot24h).padStart(10)}  ` +
        `(Stage 4b 24h=${fmtMs(offline24h.totalMs)}, ${fmtPct(offline24h.totalMs, totalBoot24h)} of 24h boot)`,
    );

    lines.push(`\n[STAGE 3 DETAIL — Per-Subsystem Deserialization (sorted heaviest -> lightest)]`);
    for (const sub of sortedSubs) {
      const kbStr = sub.sizeBytes !== undefined && sub.sizeBytes > 0 ? fmtKb(sub.sizeBytes).padStart(9) : "      n/a";
      lines.push(
        `  ${sub.name.padEnd(42)} ${fmtMs(sub.ms).padStart(10)}  ` +
          `${fmtPct(sub.ms, s3Avg).padStart(6)} of S3  ${fmtPct(sub.ms, s1to3Avg).padStart(6)} of S1-3  size=${kbStr}`,
      );
    }

    lines.push(`\n[STAGE 4a DETAIL — Resuming Saved Scripts Isolated Sub-Breakdown]`);
    lines.push(
      `  Real loadAllRunningScripts sync total    : ${fmtMs(stage4Scripts.syncLoadAllScriptsMs)} (${
        stage4Scripts.loadedWorkers
      } workers)`,
    );
    lines.push(
      `  Isolated compile() (AST+walk, warm cache): ${fmtMs(stage4Scripts.isolatedCompileMs)} ` +
        `across ${stage4Scripts.isolatedCompiledScripts} distinct (server,file) Script objects`,
    );
    lines.push(
      `  Isolated WorkerScript + NS proxy tree    : ${fmtMs(stage4Scripts.isolatedWorkerCtorAndNsMs)} ` +
        `(${stage4Scripts.loadedWorkers} instances)`,
    );
    lines.push(`  Isolated scriptCalculateOffline (5 min)  : ${fmtMs(stage4Scripts.isolatedScriptOffline5mMs)}`);
    lines.push(`  Isolated scriptCalculateOffline (24 hr)  : ${fmtMs(stage4Scripts.isolatedScriptOffline24hMs)}`);
    lines.push(
      `  Cold uncached compile() (25 new scripts) : ${fmtMs(stage4Scripts.coldUncached25ScriptsCompileMs)} ` +
        `(${(stage4Scripts.coldUncached25ScriptsCompileMs / 25).toFixed(2)} ms/script)`,
    );

    const printOffline = (off: OfflineBreakdownResult): void => {
      lines.push(
        `\n[STAGE 4b DETAIL — ${off.label} (${off.numCyclesOffline.toLocaleString()} cycles, total=${fmtMs(
          off.totalMs,
        )})]`,
      );
      const sorted = [...off.steps].sort((a, b) => b.ms - a.ms);
      for (const st of sorted) {
        lines.push(`  ${st.name.padEnd(48)} ${fmtMs(st.ms).padStart(10)}  ${fmtPct(st.ms, off.totalMs).padStart(6)}`);
      }
    };
    printOffline(offline5m);
    printOffline(offline24h);

    lines.push(`================================================================================\n`);
    return lines.join("\n");
  }

  test("1. Synthetic Heavy Late-Game Save (2,000 full / 500 smoke scripts, 155+ servers, 8 Sleeves, all subsystems)", async () => {
    const randSpy = jest.spyOn(Math, "random").mockImplementation(createSeededRandom(0xdec019a1));
    try {
      const targetScripts = isFullProfile ? 2000 : 500;
      const homeKeys = isFullProfile ? 600 : 150;
      const saveRuns = isFullProfile ? 5 : 2;
      const loadRuns = isFullProfile ? 3 : 2;

      await buildHeavyEndgameWorld(targetScripts, homeKeys);
      expect(workerScripts.size).toBeGreaterThanOrEqual(targetScripts);
      expect(GetAllServers(true).length).toBeGreaterThanOrEqual(115);
      expect(Player.sleeves.length).toBe(8);

      // Bonus: Measure getSaveData(false) Sync JSON Serialization vs Async Gzip Compression split
      const saveSplit = await measureSaveSyncVsGzipSplit(saveRuns);
      expect(saveSplit.gzBytes).toBeGreaterThan(1024);
      expect(saveSplit.jsonBytes).toBeGreaterThan(saveSplit.gzBytes);

      // Stages 1-3 across loadRuns fresh loads
      const stage1to3Runs: Stage1to3Result[] = [];
      for (let i = 0; i < loadRuns; i++) {
        stage1to3Runs.push(await profileStages1to3Once(saveSplit.gzPayload));
      }
      expect(stage1to3Runs[0].serverCount).toBeGreaterThanOrEqual(115);
      expect(stage1to3Runs[0].savedScriptsCount).toBeGreaterThanOrEqual(targetScripts);
      expect(Player.sleeves.length).toBe(8);
      expect(Player.corporation).not.toBeNull();
      expect(Player.gang).not.toBeNull();
      expect(Player.bladeburner).not.toBeNull();

      // Cross-check monolithic SaveObject.loadGame(gzBytes)
      resetAllSingletons();
      prestigeAllServers();
      const tMonoStart = performance.now();
      const loadedOk = await loadGame(saveSplit.gzPayload);
      const monolithicLoadGameMs = performance.now() - tMonoStart;
      expect(loadedOk).toBe(true);
      Settings.SuppressLoadPopups = true;

      // Stage 4a: Resume all saved scripts
      const stage4Scripts = await profileStage4Scripts(saveSplit.gzPayload, BASE_SAVE_TIMESTAMP_MS);
      expect(stage4Scripts.loadedWorkers).toBeGreaterThanOrEqual(targetScripts);

      // Stage 4b: Offline progress at 5 minutes AND 24 hours
      const offline5m = await profileStage4bOffline(
        saveSplit.gzPayload,
        BASE_SAVE_TIMESTAMP_MS,
        FIVE_MIN_MS,
        "Offline Progress (5 min)",
      );
      const offline24h = await profileStage4bOffline(
        saveSplit.gzPayload,
        BASE_SAVE_TIMESTAMP_MS,
        TWENTY_FOUR_HOURS_MS,
        "Offline Progress (24 hr)",
      );

      expect(caughtEngineErrors).toStrictEqual([]);

      const report = formatFullLoadReport(
        `Synthetic Endgame (${targetScripts} scripts, ${stage1to3Runs[0].serverCount} servers, 8 Sleeves)`,
        stage1to3Runs,
        monolithicLoadGameMs,
        stage4Scripts,
        offline5m,
        offline24h,
        saveSplit,
      );
      process.stdout.write(report);
    } finally {
      randSpy.mockRestore();
    }
  }, 180_000);

  test("2. Real Upstream Legacy Save (test/jest/save-files/v3.0.1.gz)", async () => {
    const randSpy = jest.spyOn(Math, "random").mockImplementation(createSeededRandom(0xdec019b2));
    try {
      suppressNoisySideEffects();
      const rawGz = new Uint8Array(fs.readFileSync(LEGACY_V301_FIXTURE));
      expect(rawGz.byteLength).toBeGreaterThan(0);

      const loadRuns = isFullProfile ? 3 : 2;
      const stage1to3Runs: Stage1to3Result[] = [];
      for (let i = 0; i < loadRuns; i++) {
        stage1to3Runs.push(await profileStages1to3Once(rawGz));
      }
      expect(stage1to3Runs[0].serverCount).toBeGreaterThan(0);
      const loadedLastUpdate =
        Number.isFinite(Player.lastUpdate) && Player.lastUpdate > 0 ? Player.lastUpdate : BASE_SAVE_TIMESTAMP_MS;

      // Cross-check monolithic SaveObject.loadGame(rawGz)
      resetAllSingletons();
      prestigeAllServers();
      const tMonoStart = performance.now();
      const loadedOk = await loadGame(rawGz);
      const monolithicLoadGameMs = performance.now() - tMonoStart;
      expect(loadedOk).toBe(true);
      Settings.SuppressLoadPopups = true;

      // Stage 4a: Resume any saved scripts in v3.0.1.gz
      const stage4Scripts = await profileStage4Scripts(rawGz, loadedLastUpdate);

      // Stage 4b: Offline progress at 5 min AND 24h
      const offline5m = await profileStage4bOffline(rawGz, loadedLastUpdate, FIVE_MIN_MS, "Offline Progress (5 min)");
      const offline24h = await profileStage4bOffline(
        rawGz,
        loadedLastUpdate,
        TWENTY_FOUR_HOURS_MS,
        "Offline Progress (24 hr)",
      );

      expect(caughtEngineErrors).toStrictEqual([]);

      const report = formatFullLoadReport(
        "Real Upstream Legacy Save (v3.0.1.gz)",
        stage1to3Runs,
        monolithicLoadGameMs,
        stage4Scripts,
        offline5m,
        offline24h,
      );
      process.stdout.write(report);
    } finally {
      randSpy.mockRestore();
    }
  }, 120_000);
});
