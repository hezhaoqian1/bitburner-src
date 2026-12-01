import crypto from "node:crypto";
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
import { Aliases, GlobalAliases } from "../../src/Alias";
import { initBitNodeMultipliers } from "../../src/BitNode/BitNode";
import { validBitNodes } from "../../src/BitNode/Constants";
import { CONSTANTS } from "../../src/Constants";
import { resetIndustryResearchTrees } from "../../src/Corporation/data/IndustryData";
import { Fragments } from "../../src/CotMG/Fragment";
import { staneksGift } from "../../src/CotMG/Helper";
import { clearDarknet, populateDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { Engine } from "../../src/engine";
import { joinFaction } from "../../src/Faction/FactionHelpers";
import { Factions } from "../../src/Faction/Factions";
import { resetGangs } from "../../src/Gang/AllGangs";
import { resetGoPromises } from "../../src/Go/boardAnalysis/goAI";
import { purchaseHacknet } from "../../src/Hacknet/HacknetHelpers";
import { recentScripts } from "../../src/Netscript/RecentScripts";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { NetscriptFunctions } from "../../src/NetscriptFunctions";
import { NetscriptPorts, PortHandle, type PortNumber } from "../../src/NetscriptPort";
import { prestigeWorkerScripts, startWorkerScript } from "../../src/NetscriptWorker";
import type { ScriptFilePath } from "../../src/Paths/ScriptFilePath";
import { recalculateNumberOfOwnedSleeves } from "../../src/PersonObjects/Sleeve/SleeveCovenantPurchases";
import { assertBitburnerSaveObjectType, getParsedSaveData, getSaveData, loadGame } from "../../src/SaveObject";
import { RunningScript } from "../../src/Script/RunningScript";
import { GetAllServers, GetServer, GetServerOrThrow, saveAllServers } from "../../src/Server/AllServers";
import type { BaseServer } from "../../src/Server/BaseServer";
import { Server } from "../../src/Server/Server";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Settings } from "../../src/Settings/Settings";
import { Stock } from "../../src/StockMarket/Stock";
import {
  StockMarket,
  deleteStockMarket,
  initStockMarket,
  initSymbolToStockMap,
  isStockMarketInitialized,
  placeOrder,
} from "../../src/StockMarket/StockMarket";
import { Terminal } from "../../src/Terminal";
import type { PositiveInteger } from "../../src/types";
import * as db from "../../src/db";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import * as ExceptionAlert from "../../src/utils/helpers/exceptionAlert";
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

const IDLE_WORKER_CODE = `export async function main() { await new Promise(() => {}); }`;
const WORKER_FILES: readonly ScriptFilePath[] = [
  "batch/hack.js" as ScriptFilePath,
  "batch/grow.js" as ScriptFilePath,
  "batch/weaken.js" as ScriptFilePath,
  "daemon/manager.js" as ScriptFilePath,
  "stocks/trader.js" as ScriptFilePath,
];
const TARGET_HOSTS = ["n00dles", "foodnstuff", "joesguns", "harakiri-sushi", "iron-gym", "rho-construction"] as const;
const LEGACY_V301_FIXTURE = "test/jest/save-files/v3.0.1.gz";
const EQUIVALENCE_TICKS = 100; // 20s game time: crosses 1s, 2s, 4s, 10s, and 20s subsystem boundaries

function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sha256(text: string): string {
  return crypto.createHash("sha256").update(text, "utf8").digest("hex");
}

function assertAllFinite(value: unknown, path = "root"): void {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new Error(`Non-finite number (${value}) at ${path}`);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      assertAllFinite(value[i], `${path}[${i}]`);
    }
    return;
  }
  if (value !== null && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      assertAllFinite(v, `${path}.${k}`);
    }
  }
}

export interface EquivalenceDigest {
  PlayerSave: string;
  AllServersSave: string;
  FactionsSave: string;
  CompaniesSave: string;
  AllGangsSave: string;
  StockMarketSave: string;
  DarknetSave: string;
  StaneksGiftSave: string;
  hotPathDigest: string;
  overallStateHash: string;
}

interface GoldenRecord {
  syntheticEndgame100Ticks: EquivalenceDigest;
  legacyV301Save100Ticks: EquivalenceDigest;
}

/**
 * Pure pre-optimization (`6c10a23`) golden SHA-256 digests captured via RECORD_GOLDEN=1.
 * Any post-optimization drift of even 1 byte across 100 ticks or hot-path outputs fails immediately.
 */
const GOLDEN_HASHES: GoldenRecord = {
  syntheticEndgame100Ticks: {
    // Updated in Audit Wave Q12-B (`FactionHelpers.joinFaction`, Q12-CF-1): Scenario A's setup
    // loops `joinFaction` over both mutual enemies `Sector-12` and `Volhaven` (lines 387–395).
    // Previously `joinFaction(Volhaven)` bypassed `Volhaven.isBanned === true`; it now cleanly
    // refuses the banned enemy faction. All 6 other Scenario A subsystem hashes, `hotPathDigest`,
    // and 100% of Scenario B (`v3.0.1.gz`) remained bit-for-bit identical (prior hashes:
    // `PlayerSave`: `6478e8e10e84a7094576551cc6d09ad974173e013882f7020490b3d113259f05`,
    // `FactionsSave`: `70f8434f18054d18eb6d63bb4d11378e35744cccb0df3a9da5700bbdaae4dca0`).
    PlayerSave: "eaecf89616d43cc6e59bbca0a7ea2941ab41d934985f282572f7fa0e496f5cc7",
    AllServersSave: "442c14072afb3c01ad1f3720061d4207c02903df2192077e318737f5e27c72a0",
    FactionsSave: "cbeba87757044962fa01bbe679cc663d956bd6a3950ad7602797b437797dc3cb",
    // Updated in Audit Wave Q12-A (`Work/Formulas.ts` `calculateCompanyWorkStats`, Q12-SW-2):
    // Scenario A sets SF15 = 3 (`Player.exp.charisma = 1e8`) with Sleeves 1/4/7 doing
    // `SleeveCompanyWork` (`MegaCorp`, `ECorp`, `KuaiGongInternational`). Previously `sf15Mult`
    // was passed as a dead `repMult` arg and dropped on line 156; those 3 companies now receive
    // the documented SF15 L2 charisma reputation multiplier (`BitNode.tsx:549`). All 7 other
    // Scenario A subsystem hashes, `hotPathDigest`, and 100% of Scenario B (`v3.0.1.gz`)
    // remained bit-for-bit identical (prior hash: `5b3701dbfb6c467a47f7a1ac403326fa3936c64279ddd96992197a0b29dcb6aa`).
    CompaniesSave: "289c7b60d1a036f4f636ad353e42a8bc19d1d52f6960fc2575d006227addf209",
    AllGangsSave: "ea26481da185b78fbe7db8466eaf423b72fd15a1d5742e6571c4fcbce5038a30",
    StockMarketSave: "b376e49c1a21c6b5f232baadded72942357a88363aee66197b4a5d7b94e64df1",
    DarknetSave: "74755b486abd56213486deb64baea1336e46afcbd639c28aefde39a05bad5fe0",
    StaneksGiftSave: "2fa2209b582cef40608fbf9b73e8708b504a7dad0148d82a9e856210f77b0dee",
    hotPathDigest: "a7860bd271b4cc9051259fc53981e2a669d67efc924eb1decd1baad3dbc3748b",
    overallStateHash: "b2b88f52bfdf16790680ed3f4fb40231edcdc1f859628ba8233c2a67662dde21",
  },
  legacyV301Save100Ticks: {
    PlayerSave: "a165ba2ebf47fd31ea6bb19b0925fe98352b96a2015c226e238b2d038c34dbe5",
    // Updated at Commit #24 (`a2f30a8`, PR #5A `APIBreak.ts`): the sole script `home/foo.js` in
    // `v3.0.1.gz` now preserves its genuine saved `metadata.mtime` (1788791715740) instead of being
    // rewritten to `startTimeMs` (1712100000000); all 7 other subsystem hashes + `hotPathDigest`
    // remained 100% bit-identical at `a2f30a8` (prior hash: `f9b878798b14e0515a743d15444fc4aab287609294e030488e57902d0825a0ea`).
    AllServersSave: "c4889be2b99bdc977ef339e2d6f418752fb309f256c40b9944b608bbecc910b5",
    // Updated in Audit Wave R1A (`loadFactions` reset fix, Bug 1.1): previously `loadFactions()`
    // never reset `Factions[name].discovery` before loading, so Scenario A's joined factions leaked
    // `discovery: "known"` into Scenario B's `v3.0.1.gz` save (`1d7055b8...`). Running Scenario B
    // standalone on a clean process produces `dfcc08a4...` identically; all 7 other subsystem hashes,
    // `hotPathDigest`, and 100% of Scenario A remained bit-for-bit identical.
    FactionsSave: "dfcc08a4a83ba5d0313bec1b9373c6ef4a3693454315252a0f7950e15aeb3d85",
    CompaniesSave: "d2a52a77916bf179788a6126a011e3fa85749e073a8221943e859b7082e40c32",
    AllGangsSave: "64b526c59b91b39f925ecb9f5b2fc4a87c2eeddad5907178a450769e7507200b",
    StockMarketSave: "7593be911550a1d9414c707e406e0926ad8f87848b54d01f65f367c5d72aa832",
    DarknetSave: "8735fbf26db357e9d733e0d9a6d03496a3a3a808fbae11994732e4de5f3b2961",
    StaneksGiftSave: "0041a2763f9e1a8093ec54f358c95a0e8a835a7ef3f52b64cd261a169938eaec",
    hotPathDigest: "2048c1482a80e74b80ef76b8a71fe0d112551e0558ca9ab3f2183573eac56a69",
    overallStateHash: "3ae52f1d35dde9cbb0bf27ed234cf1f7ccfbf49834993f9fe4a716600b8afe66",
  },
};

describe("DEC-015 Strict Logic Equivalence Harness (Same-Save 100-Tick Byte-for-Byte SHA-256 Verification)", () => {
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
    if (GetServer(Player.currentServer) !== null) {
      clearDarknet();
    }
    resetGangs();
    deleteStockMarket();
    resetIndustryResearchTrees();
    resetGoPromises();
    staneksGift.fragments.length = 0;
    Aliases.clear();
    GlobalAliases.clear();
    recentScripts.length = 0;
  }

  function installDeterministicMocks(): void {
    Settings.AutosaveInterval = 999_999;
    Settings.ExcludeRunningScriptsFromSave = false;
    Settings.SuppressSavedGameToast = true;
    Settings.SuppressFactionInvites = true;
    Settings.SuppressErrorModals = true;
    Settings.SuppressTravelConfirmation = true;
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    jest.spyOn(SnackbarEvents, "emit").mockImplementation(() => {});
    jest.spyOn(db, "save").mockResolvedValue(undefined);
    jest.spyOn(ExceptionAlert, "exceptionAlert").mockImplementation((err: unknown) => {
      caughtEngineErrors.push(err instanceof Error ? err.message : String(err));
    });
  }

  function resetEngineCounters(): void {
    Engine.Counters.autoSaveCounter = 999_999;
    Engine.Counters.checkFactionInvitations = 10;
    Engine.Counters.passiveFactionGrowth = 5;
    Engine.Counters.messages = 150;
    Engine.Counters.bladeburnerProcess = 5;
    Engine.Counters.contractGeneration = 3000;
    Engine.Counters.achievementsCounter = 5;
    Engine.Counters.exportSaveData = 18000;
  }

  async function buildSyntheticEndgameState(startTimeMs: number): Promise<RunningScript> {
    jest.setSystemTime(startTimeMs);
    setupBasicTestingEnvironment();
    resetIndustryResearchTrees();
    for (const sf of validBitNodes) {
      Player.sourceFiles.set(sf, 3);
    }
    const nsInit = getNS();
    nsInit.singularity.b1tflum3(1);
    resetIndustryResearchTrees();
    installDeterministicMocks();
    resetEngineCounters();

    // Deterministic Player identity & stats
    Player.identifier = "dec015-golden-synthetic-endgame";
    Player.lastUpdate = startTimeMs;
    Player.lastSave = startTimeMs;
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
    home.cpuCores = 8;
    home.pushProgram(CompletedProgramName.bruteSsh);
    home.pushProgram(CompletedProgramName.ftpCrack);
    home.pushProgram(CompletedProgramName.relaySmtp);
    home.pushProgram(CompletedProgramName.httpWorm);
    home.pushProgram(CompletedProgramName.sqlInject);
    home.pushProgram(CompletedProgramName.formulas);
    home.pushProgram(CompletedProgramName.darkscape);

    // Darknet
    populateDarknet();

    const ns = getNS();
    home.maxRam = 1_048_576;

    // Stanek's Gift (accepted before other augs)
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

    // 10 Purchased Cloud Servers + 20 Hacknet Servers
    const purchasedHosts: BaseServer[] = [];
    for (let i = 0; i < 10; i++) {
      const hostname = ns.cloud.purchaseServer(`eq-pserv-${String(i).padStart(2, "0")}`, 65_536);
      if (hostname) purchasedHosts.push(GetServerOrThrow(hostname));
    }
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
      ns.hacknet.upgradeLevel(i, 40);
      ns.hacknet.upgradeRam(i, 5);
      ns.hacknet.upgradeCore(i, 6);
      ns.hacknet.upgradeCache(i, 3);
    }

    // Root standard servers
    const rootedStandard: BaseServer[] = [];
    for (const srv of GetAllServers(false)) {
      if (srv instanceof Server && !srv.purchasedByPlayer && srv.hostname !== SpecialServers.Home) {
        srv.hasAdminRights = true;
        if (srv.maxRam < 32) srv.maxRam = 32;
        rootedStandard.push(srv);
      }
    }

    // StockMarket (33 stocks + positions + 66 orders)
    initStockMarket();
    initSymbolToStockMap();
    StockMarket.lastUpdate = startTimeMs;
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

    // Factions, Companies & Player Work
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
    ];
    for (const fac of factionsToJoin) {
      joinFaction(Factions[fac]);
      Factions[fac].playerReputation = 200_000;
    }
    ns.singularity.applyToCompany(CompanyName.MegaCorp, "Software");
    ns.singularity.applyToCompany(CompanyName.ECorp, "Software");
    ns.singularity.applyToCompany(CompanyName.KuaiGongInternational, "Software");
    ns.singularity.workForFaction(FactionName.Daedalus, FactionWorkType.hacking, false);

    // 12-Member Combat Gang with Territory Warfare
    expect(ns.gang.createGang(FactionName.SlumSnakes)).toBe(true);
    const gang = Player.gang;
    if (!gang) throw new Error("Gang failed to initialize");
    gang.respect = 1e9;
    const gangEquip: readonly GangMemberUpgradeName[] = [
      GangMemberUpgradeNameEnum.Bat,
      GangMemberUpgradeNameEnum.Vest,
      GangMemberUpgradeNameEnum.BionicArms,
    ];
    for (let i = 0; i < 12; i++) {
      const m = `g-${i}`;
      expect(ns.gang.recruitMember(m)).toBe(true);
      ns.gang.setMemberTask(m, "Train Combat");
      gang.members[i].gainExperience(100_000);
      gang.members[i].updateSkillLevels();
      for (const eq of gangEquip) ns.gang.purchaseEquipment(m, eq);
      ns.gang.setMemberTask(m, i % 3 === 0 ? "Territory Warfare" : i % 2 === 0 ? "Human Trafficking" : "Terrorism");
    }
    gang.territoryWarfareEngaged = true;

    // Corporation (Agri + Tobacco, 6 cities, Market-TA.II, 3 finished products)
    expect(ns.corporation.createCorporation("EquivCorp", true)).toBe(true);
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
    const nonDefault = allCities.filter((c) => c !== CityName.Sector12);
    const corpJobs: readonly CorpEmployeePosition[] = [
      "Operations",
      "Engineer",
      "Business",
      "Management",
      "Research & Development",
    ];
    for (const divName of ["AgriDiv", "TobaccoDiv"] as const) {
      for (const city of nonDefault) {
        ns.corporation.expandCity(divName, city);
        ns.corporation.purchaseWarehouse(divName, city);
      }
      for (const city of allCities) {
        ns.corporation.setSmartSupply(divName, city, true);
        ns.corporation.upgradeWarehouse(divName, city, 10);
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
    for (const upg of [CorpUpgradeName.SmartFactories, CorpUpgradeName.SmartStorage, CorpUpgradeName.WilsonAnalytics]) {
      for (let k = 0; k < 5; k++) ns.corporation.levelUpgrade(upg);
    }
    const tobDiv = corp.divisions.get("TobaccoDiv");
    if (!tobDiv) throw new Error("TobaccoDiv missing");
    tobDiv.researchPoints = 500_000;
    ns.corporation.research("TobaccoDiv", "Hi-Tech R&D Laboratory");
    ns.corporation.research("TobaccoDiv", "Market-TA.I");
    ns.corporation.research("TobaccoDiv", "Market-TA.II");
    for (let p = 1; p <= 3; p++) {
      const pName = `EqProd-${p}`;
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

    // Bladeburner
    expect(ns.bladeburner.joinBladeburnerDivision()).toBe(true);
    const bb = Player.bladeburner;
    if (!bb) throw new Error("Bladeburner failed");
    bb.skillPoints = 200;
    ns.bladeburner.upgradeSkill("Blade's Intuition", 10);
    ns.bladeburner.upgradeSkill("Overclock", 10);
    ns.bladeburner.startAction(BladeburnerActionType.Operation, "Investigation");

    // 8 Active Sleeves
    Player.sleevesFromCovenant = 5;
    recalculateNumberOfOwnedSleeves();
    expect(Player.sleeves.length).toBe(8);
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
    let fIdx = 0;
    let cIdx = 0;
    for (let i = 0; i < Player.sleeves.length; i++) {
      Player.sleeves[i].shock = 0;
      Player.sleeves[i].sync = 100;
      if (i % 3 === 0) {
        ns.sleeve.setToCommitCrime(i, CrimeType.homicide);
      } else if (i % 3 === 1) {
        ns.sleeve.setToCompanyWork(i, sleeveCompanies[cIdx++ % sleeveCompanies.length]);
      } else {
        ns.sleeve.setToFactionWork(i, sleeveFactions[fIdx++ % sleeveFactions.length], FactionWorkType.hacking);
      }
    }

    // 120 Active WorkerScripts (60 unique keys on home + 60 across cloud/hacknet/standard servers)
    const hostPool: BaseServer[] = [...purchasedHosts, ...hacknetHosts, ...rootedStandard];
    for (const srv of [home, ...hostPool.slice(0, 40)]) {
      for (const file of WORKER_FILES) {
        srv.writeToScriptFile(file, IDLE_WORKER_CODE);
      }
    }
    let sampleRs: RunningScript | null = null;
    const spawn = (srv: BaseServer, file: ScriptFilePath, args: ScriptArg[]): RunningScript => {
      const script = srv.scripts.get(file);
      if (!script) throw new Error(`Missing ${file} on ${srv.hostname}`);
      const rs = new RunningScript(script, 2, args);
      rs.threads = 1 as PositiveInteger;
      const pid = startWorkerScript(rs, srv);
      if (pid <= 0) throw new Error(`Failed to spawn ${file} on ${srv.hostname}`);
      rs.recordHack(TARGET_HOSTS[0], 50_000, 2);
      rs.recordGrow(TARGET_HOSTS[1], 1);
      rs.recordWeaken(TARGET_HOSTS[2], 1);
      return rs;
    };
    for (let i = 0; i < 60; i++) {
      const rs = spawn(home, WORKER_FILES[i % WORKER_FILES.length], [TARGET_HOSTS[i % TARGET_HOSTS.length], i]);
      if (sampleRs === null) sampleRs = rs;
    }
    for (let i = 0; i < 60; i++) {
      const host = hostPool[i % Math.min(40, hostPool.length)];
      spawn(host, WORKER_FILES[i % WORKER_FILES.length], [TARGET_HOSTS[i % TARGET_HOSTS.length], 100 + i]);
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 20));
    if (!sampleRs) throw new Error("Sample RunningScript missing");
    return sampleRs;
  }

  async function runTicksAndComputeDigest(
    startTimeMs: number,
    sampleRs: RunningScript | null,
    includeFormulasAndPorts: boolean,
  ): Promise<EquivalenceDigest> {
    let simTimeMs = startTimeMs;
    for (let tick = 1; tick <= EQUIVALENCE_TICKS; tick++) {
      simTimeMs += CONSTANTS.MilliPerCycle;
      jest.setSystemTime(simTimeMs);
      Engine.updateGame(1);
    }

    // Run deterministic hot-path battery exercising EVERY Perf Wave 1 target
    const home = GetServerOrThrow(SpecialServers.Home);
    const activeWs = Array.from(workerScripts.values())[0];
    const ns = activeWs ? activeWs.vars ?? NetscriptFunctions(activeWs) : getNS();
    if (activeWs) {
      activeWs.scriptRef.ramUsage = Math.max(activeWs.scriptRef.ramUsage, 1024);
    }

    const normalHosts = GetAllServers(false).map((s) => s.hostname);
    const allHosts = GetAllServers(true).map((s) => s.hostname);
    const isRunningChecks = {
      hackHit: home.isRunning("batch/hack.js" as ScriptFilePath),
      traderHit: home.isRunning("stocks/trader.js" as ScriptFilePath),
      miss: home.isRunning("does/not/exist.js" as ScriptFilePath),
    };
    const scriptKeyChecks = {
      empty: scriptKey("batch/hack.js" as ScriptFilePath, []),
      nonEmpty: scriptKey("batch/hack.js" as ScriptFilePath, ["n00dles", 42, true]),
    };

    let recordTuple: number[] | null = null;
    if (sampleRs) {
      sampleRs.recordHack("n00dles", 12345.5, 2);
      sampleRs.recordGrow("n00dles", 3);
      sampleRs.recordWeaken("n00dles", 4);
      recordTuple = sampleRs.dataMap.get("n00dles") ?? null;
    }

    calculateAchievements();
    const achievementIds = Player.achievements.map((a) => a.ID).sort();

    let portAndFormulaOutputs: Record<string, unknown> = {};
    if (includeFormulasAndPorts) {
      const p1 = new PortHandle(1 as PortNumber);
      p1.write({ seq: 1, tag: "eq" });
      const peek1: unknown = ns.port.peek(1);
      const read1: unknown = ns.port.read(1);
      const n00dlesMoney = ns.getServerMoneyAvailable("n00dles");
      const n00dlesSec = ns.getServerSecurityLevel("n00dles");
      const srvObj = ns.getServer("joesguns");
      const playerObj = ns.getPlayer();
      const psSummary = ns
        .ps("home")
        .map((p) => `${p.filename}:${p.threads}:${JSON.stringify(p.args)}:${String(p.temporary)}`)
        .sort();
      portAndFormulaOutputs = {
        peek1,
        read1,
        n00dlesMoney,
        n00dlesSec,
        hackChance: ns.formulas.hacking.hackChance(srvObj, playerObj),
        hackPercent: ns.formulas.hacking.hackPercent(srvObj, playerObj),
        hackTime: ns.formulas.hacking.hackTime(srvObj, playerObj),
        growTime: ns.formulas.hacking.growTime(srvObj, playerObj),
        weakenTime: ns.formulas.hacking.weakenTime(srvObj, playerObj),
        growAmount: ns.formulas.hacking.growAmount(srvObj, playerObj, 10, 4),
        growThreads: ns.formulas.hacking.growThreads(srvObj, playerObj, srvObj.moneyMax ?? 1e6, 4),
        psCount: psSummary.length,
        psDigest: sha256(JSON.stringify(psSummary)),
      };
    }

    const directAllServersJson = saveAllServers();
    const encodedSave = await getSaveData(false);
    const parsedSave = (await getParsedSaveData(encodedSave)).data;
    assertBitburnerSaveObjectType(parsedSave);

    // Byte-for-byte consistency between direct saveAllServers() and getSaveData(false).AllServersSave
    expect(parsedSave.AllServersSave).toBe(directAllServersJson);

    // Ensure zero NaN / Infinity across parsed core state
    assertAllFinite(JSON.parse(parsedSave.PlayerSave), "PlayerSave");
    assertAllFinite(JSON.parse(parsedSave.AllServersSave), "AllServersSave");
    assertAllFinite(JSON.parse(parsedSave.FactionsSave), "FactionsSave");
    assertAllFinite(JSON.parse(parsedSave.CompaniesSave), "CompaniesSave");
    if (parsedSave.AllGangsSave) assertAllFinite(JSON.parse(parsedSave.AllGangsSave), "AllGangsSave");
    if (parsedSave.StockMarketSave) assertAllFinite(JSON.parse(parsedSave.StockMarketSave), "StockMarketSave");

    const hotPathPayload = JSON.stringify({
      normalHosts,
      allHosts,
      isRunningChecks,
      scriptKeyChecks,
      recordTuple,
      achievementIds,
      portAndFormulaOutputs,
    });

    const fields = {
      PlayerSave: sha256(parsedSave.PlayerSave),
      AllServersSave: sha256(parsedSave.AllServersSave),
      FactionsSave: sha256(parsedSave.FactionsSave),
      CompaniesSave: sha256(parsedSave.CompaniesSave),
      AllGangsSave: sha256(parsedSave.AllGangsSave ?? ""),
      StockMarketSave: sha256(parsedSave.StockMarketSave),
      DarknetSave: sha256(
        typeof parsedSave.DarknetSave === "string"
          ? parsedSave.DarknetSave
          : JSON.stringify(parsedSave.DarknetSave ?? ""),
      ),
      StaneksGiftSave: sha256(parsedSave.StaneksGiftSave),
      hotPathDigest: sha256(hotPathPayload),
    };
    const overallStateHash = sha256(JSON.stringify(fields));

    expect(caughtEngineErrors).toStrictEqual([]);
    return { ...fields, overallStateHash };
  }

  test("Scenario A: Seeded Full-Endgame Save (8 Sleeves, Corp, Gang, Bladeburner, StockMarket, 20 Hacknet, Stanek, Darknet, 120 Scripts) 100-tick byte-for-byte equivalence", async () => {
    const startTimeMs = 1_712_000_000_000;
    const runOnce = async (): Promise<EquivalenceDigest> => {
      resetAllSingletons();
      const randSpy = jest.spyOn(Math, "random").mockImplementation(createSeededRandom(0xdec015a1));
      try {
        const sampleRs = await buildSyntheticEndgameState(startTimeMs);
        return await runTicksAndComputeDigest(startTimeMs, sampleRs, true);
      } finally {
        randSpy.mockRestore();
      }
    };

    const digest1 = await runOnce();
    // Self-determinism proof: running the exact same scenario a second time must be 100% bit-identical
    const digest2 = await runOnce();
    expect(digest2).toStrictEqual(digest1);

    if (process.env.RECORD_GOLDEN === "1") {
      process.stdout.write(`\n[DEC-015 GOLDEN Scenario A]:\n${JSON.stringify(digest1, null, 2)}\n`);
    } else {
      expect(digest1).toStrictEqual(GOLDEN_HASHES.syntheticEndgame100Ticks);
    }
  }, 60_000);

  test("Scenario B: Real Upstream Legacy Save (test/jest/save-files/v3.0.1.gz) 100-tick byte-for-byte equivalence", async () => {
    const rawBytes = new Uint8Array(fs.readFileSync(LEGACY_V301_FIXTURE));
    const startTimeMs = 1_712_100_000_000;

    const runOnce = async (): Promise<EquivalenceDigest> => {
      resetAllSingletons();
      setupBasicTestingEnvironment();
      resetAllSingletons();
      jest.setSystemTime(startTimeMs);
      const randSpy = jest.spyOn(Math, "random").mockImplementation(createSeededRandom(0x5a7e3001));
      try {
        installDeterministicMocks();
        const loaded = await loadGame(rawBytes);
        expect(loaded).toBe(true);
        initBitNodeMultipliers();
        if (isStockMarketInitialized()) {
          initSymbolToStockMap();
        }
        Player.applyEntropy(Player.entropy);
        Player.lastUpdate = startTimeMs;
        Player.lastSave = startTimeMs;
        installDeterministicMocks();
        resetEngineCounters();
        return await runTicksAndComputeDigest(startTimeMs, null, false);
      } finally {
        randSpy.mockRestore();
      }
    };

    const digest1 = await runOnce();
    // Self-determinism proof: second clean load + 100 ticks must be 100% bit-identical
    const digest2 = await runOnce();
    expect(digest2).toStrictEqual(digest1);

    if (process.env.RECORD_GOLDEN === "1") {
      process.stdout.write(`\n[DEC-015 GOLDEN Scenario B]:\n${JSON.stringify(digest1, null, 2)}\n`);
    } else {
      expect(digest1).toStrictEqual(GOLDEN_HASHES.legacyV301Save100Ticks);
    }
  }, 60_000);
});
