import fs from "node:fs";

import { Aliases, GlobalAliases } from "../../src/Alias";
import { validBitNodes } from "../../src/BitNode/Constants";
import { Companies } from "../../src/Company/Companies";
import { staneksGift } from "../../src/CotMG/Helper";
import { DarknetState } from "../../src/DarkNet/models/DarknetState";
import { CompanyName, FactionName, JobName, OrderType, PositionType } from "@enums";
import { joinFaction } from "../../src/Faction/FactionHelpers";
import { Factions } from "../../src/Faction/Factions";
import { AllGangs, resetGangs } from "../../src/Gang/AllGangs";
import { Go } from "../../src/Go/Go";
import { InfiltrationState, InfiltrationStateDefault } from "../../src/Infiltration/formulas/game";
import type { ScriptFilePath } from "../../src/Paths/ScriptFilePath";
import type { TextFilePath } from "../../src/Paths/TextFilePath";
import { Player } from "@player";
import { getSaveData, loadGame } from "../../src/SaveObject";
import { GetAllServers, GetServerOrThrow } from "../../src/Server/AllServers";
import { DarknetServer } from "../../src/Server/DarknetServer";
import { Server } from "../../src/Server/Server";
import { Settings } from "../../src/Settings/Settings";
import { Stock } from "../../src/StockMarket/Stock";
import { StockMarket } from "../../src/StockMarket/StockMarket";
import * as db from "../../src/db";
import type { SaveData } from "../../src/types";
import * as FileUtils from "../../src/utils/FileUtils";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { fixDoImportIssue, getNS, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

interface SeededRng {
  next: () => number;
  int: (min: number, max: number) => number;
  float: (min: number, max: number) => number;
  bool: (prob?: number) => boolean;
  pick: <T>(items: readonly T[]) => T;
}

/** Deterministic Mulberry32 PRNG for reproducible fuzz scenarios. */
function createRng(seed: number): SeededRng {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (min: number, max: number): number => min + Math.floor(next() * (max - min + 1)),
    float: (min: number, max: number): number => min + next() * (max - min),
    bool: (prob = 0.5): boolean => next() < prob,
    pick: <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)],
  };
}

interface GameStateSnapshot {
  player: {
    identifier: string;
    money: number;
    karma: number;
    numPeopleKilled: number;
    entropy: number;
    bitNodeN: number;
    currentServer: string;
    totalPlaytime: number;
    playtimeSinceLastAug: number;
    playtimeSinceLastBitnode: number;
    skills: {
      hacking: number;
      strength: number;
      defense: number;
      dexterity: number;
      agility: number;
      charisma: number;
      intelligence: number;
    };
    exp: {
      hacking: number;
      strength: number;
      defense: number;
      dexterity: number;
      agility: number;
      charisma: number;
      intelligence: number;
    };
    sourceFiles: [number, number][];
    intelligenceOverride: number | null;
    factions: string[];
    jobs: [string, string][];
    augmentations: [string, number][];
    sleeves: {
      hacking: number;
      strength: number;
      intelligence: number;
      shock: number;
      sync: number;
    }[];
    moneySourceAHacking: number;
    moneySourceBHacking: number;
    hacknetNodeCount: number;
    hashes: number;
    hashCapacity: number;
    hashUpgrades: [string, number][];
  };
  servers: {
    hostname: string;
    ip: string;
    maxRam: number;
    hasAdminRights: boolean;
    isConnectedTo: boolean;
    purchasedByPlayer: boolean;
    scripts: [string, string][];
    textFiles: [string, string][];
    standard: {
      moneyAvailable: number;
      moneyMax: number;
      hackDifficulty: number;
      minDifficulty: number;
      baseDifficulty: number;
      serverGrowth: number;
      requiredHackingSkill: number;
      backdoorInstalled: boolean;
    } | null;
  }[];
  stockMarket: {
    lastUpdate: number;
    storedCycles: number;
    ticksUntilCycle: number;
    stocks: {
      symbol: string;
      name: string;
      price: number;
      playerShares: number;
      playerAvgPx: number;
      playerShortShares: number;
      playerAvgShortPx: number;
      mv: number;
      b: boolean;
    }[];
    orders: [
      string,
      {
        shares: number;
        price: number;
        type: string;
        pos: string;
      }[],
    ][];
  };
  factions: {
    name: string;
    isMember: boolean;
    alreadyInvited: boolean;
    playerReputation: number;
    favor: number;
  }[];
  companies: {
    name: string;
    playerReputation: number;
    favor: number;
  }[];
  aliases: [string, string][];
  globalAliases: [string, string][];
  gang: {
    facName: string;
    isHackingGang: boolean;
    respect: number;
    wanted: number;
    territoryClashChance: number;
    members: {
      name: string;
      task: string;
      upgrades: string[];
      augmentations: string[];
      strExp: number;
      hackExp: number;
    }[];
    allGangs: [string, number, number][];
  } | null;
  bladeburner: {
    rank: number;
    skillPoints: number;
    actionType: string | null;
    actionName: string | null;
    skills: [string, number][];
    cities: [string, number, number][];
    operations: [string, number][];
  } | null;
  corporation: {
    name: string;
    funds: number;
    divisions: {
      name: string;
      researchPoints: number;
      offices: [string, number][];
      warehouses: [string, number, number | null][];
    }[];
  } | null;
  stanekFragments: { id: number; x: number; y: number; rotation: number }[];
  goCheatCount: number;
  darknetStoredCycles: number;
  infiltrationLastChange: number;
  infiltrationFloors: number;
}

function captureGameSnapshot(): GameStateSnapshot {
  const servers = GetAllServers(false)
    .map((server) => ({
      hostname: server.hostname,
      ip: server.ip,
      maxRam: server.maxRam,
      hasAdminRights: server.hasAdminRights,
      isConnectedTo: server.isConnectedTo,
      purchasedByPlayer: server.purchasedByPlayer,
      scripts: [...server.scripts.entries()]
        .map(([path, script]): [string, string] => [path, script.code])
        .sort(([a], [b]) => a.localeCompare(b)),
      textFiles: [...server.textFiles.entries()]
        .map(([path, tf]): [string, string] => [path, tf.text])
        .sort(([a], [b]) => a.localeCompare(b)),
      standard:
        server instanceof Server
          ? {
              moneyAvailable: server.moneyAvailable,
              moneyMax: server.moneyMax,
              hackDifficulty: server.hackDifficulty,
              minDifficulty: server.minDifficulty,
              baseDifficulty: server.baseDifficulty,
              serverGrowth: server.serverGrowth,
              requiredHackingSkill: server.requiredHackingSkill,
              backdoorInstalled: server.backdoorInstalled,
            }
          : null,
    }))
    .sort((a, b) => a.hostname.localeCompare(b.hostname));

  const stocks: GameStateSnapshot["stockMarket"]["stocks"] = [];
  for (const key of Object.keys(StockMarket)) {
    const val: unknown = StockMarket[key];
    if (val instanceof Stock) {
      stocks.push({
        symbol: val.symbol,
        name: val.name,
        price: val.price,
        playerShares: val.playerShares,
        playerAvgPx: val.playerAvgPx,
        playerShortShares: val.playerShortShares,
        playerAvgShortPx: val.playerAvgShortPx,
        mv: val.mv,
        b: val.b,
      });
    }
  }
  stocks.sort((a, b) => a.symbol.localeCompare(b.symbol));

  const orders: GameStateSnapshot["stockMarket"]["orders"] = Object.entries(StockMarket.Orders)
    .filter(([, list]) => list.length > 0)
    .map(([sym, list]): [string, { shares: number; price: number; type: string; pos: string }[]] => [
      sym,
      list.map((o) => ({
        shares: o.shares,
        price: o.price,
        type: o.type,
        pos: o.pos,
      })),
    ])
    .sort(([a], [b]) => a.localeCompare(b));

  const factions = Object.entries(Factions)
    .filter(([, f]) => f.isMember || f.alreadyInvited || f.playerReputation !== 0 || f.favor !== 0)
    .map(([name, f]) => ({
      name,
      isMember: f.isMember,
      alreadyInvited: f.alreadyInvited,
      playerReputation: f.playerReputation,
      favor: f.favor,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const companies = Object.entries(Companies)
    .filter(([, c]) => c.playerReputation !== 0 || c.favor !== 0)
    .map(([name, c]) => ({
      name,
      playerReputation: c.playerReputation,
      favor: c.favor,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const gang = Player.gang
    ? {
        facName: Player.gang.facName,
        isHackingGang: Player.gang.isHackingGang,
        respect: Player.gang.respect,
        wanted: Player.gang.wanted,
        territoryClashChance: Player.gang.territoryClashChance,
        members: Player.gang.members.map((m) => ({
          name: m.name,
          task: m.task,
          upgrades: [...m.upgrades].sort(),
          augmentations: [...m.augmentations].sort(),
          strExp: m.str_exp,
          hackExp: m.hack_exp,
        })),
        allGangs: Object.entries(AllGangs)
          .map(([name, g]): [string, number, number] => [name, g.power, g.territory])
          .sort(([a], [b]) => a.localeCompare(b)),
      }
    : null;

  const bladeburner = Player.bladeburner
    ? {
        rank: Player.bladeburner.rank,
        skillPoints: Player.bladeburner.skillPoints,
        actionType: Player.bladeburner.action?.type ?? null,
        actionName: Player.bladeburner.action?.name ?? null,
        skills: Object.entries(Player.bladeburner.skills)
          .map(([k, v]): [string, number] => [k, v])
          .sort(([a], [b]) => a.localeCompare(b)),
        cities: Object.entries(Player.bladeburner.cities)
          .map(([k, c]): [string, number, number] => [k, c.pop, c.popEst])
          .sort(([a], [b]) => a.localeCompare(b)),
        operations: Object.entries(Player.bladeburner.operations)
          .map(([k, op]): [string, number] => [k, op.count])
          .sort(([a], [b]) => a.localeCompare(b)),
      }
    : null;

  const corporation = Player.corporation
    ? {
        name: Player.corporation.name,
        funds: Player.corporation.funds,
        divisions: [...Player.corporation.divisions.entries()]
          .map(([divName, div]) => ({
            name: divName,
            researchPoints: div.researchPoints,
            offices: Object.entries(div.offices)
              .filter((entry): entry is [string, NonNullable<(typeof entry)[1]>] => entry[1] !== undefined)
              .map(([city, office]): [string, number] => [city, office.size])
              .sort(([a], [b]) => a.localeCompare(b)),
            warehouses: Object.entries(div.warehouses)
              .filter((entry): entry is [string, NonNullable<(typeof entry)[1]>] => entry[1] !== undefined)
              .map(([city, wh]): [string, number, number | null] => [city, wh.size, wh.materials.Water.productionLimit])
              .sort(([a], [b]) => a.localeCompare(b)),
          }))
          .sort((a, b) => a.name.localeCompare(b.name)),
      }
    : null;

  return {
    player: {
      identifier: Player.identifier,
      money: Player.money,
      karma: Player.karma,
      numPeopleKilled: Player.numPeopleKilled,
      entropy: Player.entropy,
      bitNodeN: Player.bitNodeN,
      currentServer: Player.currentServer,
      totalPlaytime: Player.totalPlaytime,
      playtimeSinceLastAug: Player.playtimeSinceLastAug,
      playtimeSinceLastBitnode: Player.playtimeSinceLastBitnode,
      skills: {
        hacking: Player.skills.hacking,
        strength: Player.skills.strength,
        defense: Player.skills.defense,
        dexterity: Player.skills.dexterity,
        agility: Player.skills.agility,
        charisma: Player.skills.charisma,
        intelligence: Player.skills.intelligence,
      },
      exp: {
        hacking: Player.exp.hacking,
        strength: Player.exp.strength,
        defense: Player.exp.defense,
        dexterity: Player.exp.dexterity,
        agility: Player.exp.agility,
        charisma: Player.exp.charisma,
        intelligence: Player.exp.intelligence,
      },
      sourceFiles: [...Player.sourceFiles.entries()].sort(([a], [b]) => a - b),
      intelligenceOverride: Player.bitNodeOptions.intelligenceOverride ?? null,
      factions: [...Player.factions].sort(),
      jobs: Object.entries(Player.jobs)
        .filter((entry): entry is [string, JobName] => typeof entry[1] === "string")
        .map(([company, role]): [string, string] => [company, role])
        .sort(([a], [b]) => a.localeCompare(b)),
      augmentations: Player.augmentations
        .map((a): [string, number] => [a.name, a.level])
        .sort(([a], [b]) => a.localeCompare(b)),
      sleeves: Player.sleeves.map((s) => ({
        hacking: s.skills.hacking,
        strength: s.skills.strength,
        intelligence: s.skills.intelligence,
        shock: s.shock,
        sync: s.sync,
      })),
      moneySourceAHacking: Player.moneySourceA.hacking,
      moneySourceBHacking: Player.moneySourceB.hacking,
      hacknetNodeCount: Player.hacknetNodes.length,
      hashes: Player.hashManager.hashes,
      hashCapacity: Player.hashManager.capacity,
      hashUpgrades: Object.entries(Player.hashManager.upgrades)
        .filter(([, lvl]) => lvl > 0)
        .sort(([a], [b]) => a.localeCompare(b)),
    },
    servers,
    stockMarket: {
      lastUpdate: StockMarket.lastUpdate,
      storedCycles: StockMarket.storedCycles,
      ticksUntilCycle: StockMarket.ticksUntilCycle,
      stocks,
      orders,
    },
    factions,
    companies,
    aliases: [...Aliases.entries()].sort(([a], [b]) => a.localeCompare(b)),
    globalAliases: [...GlobalAliases.entries()].sort(([a], [b]) => a.localeCompare(b)),
    gang,
    bladeburner,
    corporation,
    stanekFragments: staneksGift.fragments
      .map((f) => ({ id: f.id, x: f.x, y: f.y, rotation: f.rotation }))
      .sort((a, b) => a.id - b.id || a.x - b.x || a.y - b.y),
    goCheatCount: Go.currentGame.cheatCount,
    darknetStoredCycles: DarknetState.storedCycles,
    infiltrationLastChange: InfiltrationState.lastChangeTimestamp,
    infiltrationFloors: InfiltrationState.floors,
  };
}

/** Recursively asserts that no numeric value in a snapshot is NaN or +/-Infinity. */
function assertAllNumbersFinite(value: unknown, path = "snapshot"): void {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new Error(`Non-finite numeric value at ${path}: ${String(value)}`);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      assertAllNumbersFinite(value[i], `${path}[${i}]`);
    }
    return;
  }
  if (value !== null && typeof value === "object") {
    for (const [key, nested] of Object.entries(value)) {
      assertAllNumbersFinite(nested, `${path}.${key}`);
    }
  }
}

let initialSettingsSnapshot: typeof Settings | null = null;

/** Resets global singleton registries before loading a save so stale in-memory state cannot mask serialization loss. */
function resetSingletonsBeforeLoad(): void {
  if (initialSettingsSnapshot) {
    Object.assign(Settings, structuredClone(initialSettingsSnapshot));
  }
  setupBasicTestingEnvironment();
  Aliases.clear();
  GlobalAliases.clear();
  resetGangs();
  Object.assign(InfiltrationState, InfiltrationStateDefault);
  Settings.SuppressLoadPopups = true;
}

async function loadSaveWithMocks(saveData: SaveData): Promise<boolean> {
  jest.spyOn(db, "load").mockReturnValue(Promise.resolve(structuredClone(saveData)));
  jest.spyOn(db, "save").mockImplementation(() => Promise.resolve());
  jest.spyOn(FileUtils, "downloadContentAsFile").mockImplementation(() => {});
  jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
  return await loadGame(saveData);
}

const LEGACY_FIXTURES = [
  "test/jest/save-files/v2.8.1.gz",
  "test/jest/save-files/v2.8.1_500int.gz",
  "test/jest/save-files/v2.8.1_500int_override_1000int.gz",
  "test/jest/save-files/v2.8.1_500int_override_100int.gz",
  "test/jest/save-files/v2.8.1_SF1.1_SF10.3.gz",
  "test/jest/save-files/v3.0.0_int_migration_bug.gz",
  "test/jest/save-files/v3.0.1.gz",
] as const;

const STOCK_SYMBOLS = ["ECP", "MGCP", "BLD", "CLRK", "OMTK", "FSIG", "KGI", "FLCM", "STM", "DCOMM"] as const;
const FACTION_POOL = [
  FactionName.CyberSec,
  FactionName.NiteSec,
  FactionName.TheBlackHand,
  FactionName.BitRunners,
  FactionName.ECorp,
  FactionName.MegaCorp,
] as const;
const COMPANY_POOL = [
  CompanyName.ECorp,
  CompanyName.MegaCorp,
  CompanyName.BachmanAndAssociates,
  CompanyName.BladeIndustries,
  CompanyName.NoodleBar,
] as const;
const BB_GENERAL_ACTIONS = [
  "Training",
  "Field Analysis",
  "Recruitment",
  "Diplomacy",
  "Hyperbolic Regeneration Chamber",
] as const;
const BB_SKILLS = [
  "Blade's Intuition",
  "Cloak",
  "Short-Circuit",
  "Digital Observer",
  "Overclock",
  "Hyperdrive",
] as const;

function applySeededMutations(seed: number): void {
  const rng = createRng(seed);
  const mathRng = createRng((seed ^ 0x9e3779b9) >>> 0);
  const mathRandomSpy = jest.spyOn(Math, "random").mockImplementation(() => mathRng.next());
  try {
    if (initialSettingsSnapshot) {
      Object.assign(Settings, structuredClone(initialSettingsSnapshot));
    }
    setupBasicTestingEnvironment();
    Object.assign(InfiltrationState, InfiltrationStateDefault);
    for (const sf of validBitNodes) {
      Player.sourceFiles.set(sf, rng.int(1, 3));
    }
    // Ensure SF2, SF3, SF4, SF6, SF7, SF8, SF9, SF10, SF13 are lvl 3 so all APIs are unlocked consistently
    for (const requiredSf of [2, 3, 4, 6, 7, 8, 9, 10, 13]) {
      Player.sourceFiles.set(requiredSf, 3);
    }
    const nsInit = getNS();
    nsInit.singularity.b1tflum3(1);
    Settings.SuppressLoadPopups = true;

    // Player funds & core attributes
    Player.money = 1e100;
    Player.gainHackingExp(rng.float(1e4, 1e9));
    Player.gainStrengthExp(rng.float(1e4, 1e9));
    Player.gainDefenseExp(rng.float(1e4, 1e9));
    Player.gainDexterityExp(rng.float(1e4, 1e9));
    Player.gainAgilityExp(rng.float(1e4, 1e9));
    Player.gainCharismaExp(rng.float(1e4, 1e9));
    Player.gainIntelligenceExp(rng.float(1e2, 1e6));

    Player.karma = -rng.int(54000, 500000);
    Player.numPeopleKilled = rng.int(0, 5000);
    Player.totalPlaytime = rng.int(1000, 1e9);
    Player.playtimeSinceLastAug = rng.int(1000, Player.totalPlaytime);
    Player.playtimeSinceLastBitnode = rng.int(Player.playtimeSinceLastAug, Player.totalPlaytime);
    Player.moneySourceA.hacking = Math.floor(rng.float(0, 1e12));
    Player.moneySourceB.hacking = Math.floor(rng.float(0, 1e12));

    const ns = getNS();

    // Accept Stanek's Gift before installing augs / joining factions
    if (rng.bool(0.7) && ns.stanek.acceptGift()) {
      ns.stanek.placeFragment(1, 2, 3, 5);
    }

    // Scripts & text files on home and optional cloud server
    const scriptCount = rng.int(1, 4);
    for (let i = 0; i < scriptCount; i++) {
      const file = `fuzz_${seed}_${i}.js` as ScriptFilePath;
      ns.write(file, `export async function main(ns) { ns.print("seed=${seed},i=${i}"); }`, "w");
      const txt = `notes_${seed}_${i}.txt` as TextFilePath;
      ns.write(txt, `payload-${seed}-${i}-${rng.int(1, 99999)}`, "w");
    }
    if (rng.bool(0.75)) {
      const cloudName = `cloud-fuzz-${seed}`;
      const bought = ns.cloud.purchaseServer(cloudName, 2 ** rng.int(2, 6));
      if (bought) {
        ns.scp(`fuzz_${seed}_0.js`, bought);
      }
    }
    const n00dles = GetServerOrThrow("n00dles");
    if (n00dles instanceof Server) {
      n00dles.hasAdminRights = rng.bool(0.8);
      n00dles.backdoorInstalled = n00dles.hasAdminRights && rng.bool(0.5);
      n00dles.hackDifficulty = rng.int(1, 80);
      n00dles.moneyAvailable = Math.floor(n00dles.moneyMax * rng.float(0, 1));
    }

    // StockMarket positions & orders
    const numStocks = rng.int(2, 5);
    for (let i = 0; i < numStocks; i++) {
      const sym = STOCK_SYMBOLS[(seed + i * 3) % STOCK_SYMBOLS.length];
      const shares = rng.int(10, 500);
      ns.stock.buyStock(sym, shares);
      if (rng.bool(0.5)) {
        ns.stock.buyShort(sym, rng.int(10, 200));
      }
      const curPrice = ns.stock.getPrice(sym);
      // Place non-immediately-executing Limit Buy well below market price
      const limitPrice = Math.max(1, Math.floor(curPrice * 0.25));
      ns.stock.placeOrder(sym, rng.int(1, 50), limitPrice, OrderType.LimitBuy, PositionType.Long);
    }

    // Factions & Companies
    for (const facName of FACTION_POOL) {
      if (rng.bool(0.5)) {
        joinFaction(Factions[facName]);
        Factions[facName].playerReputation = Math.floor(rng.float(100, 1e6));
        Factions[facName].setFavor(rng.int(0, 150));
      }
    }
    for (const compName of COMPANY_POOL) {
      if (rng.bool(0.6)) {
        Companies[compName].playerReputation = Math.floor(rng.float(100, 5e5));
        Companies[compName].setFavor(rng.int(0, 120));
      }
    }

    // Aliases & GlobalAliases
    const aliasCount = rng.int(1, 4);
    for (let i = 0; i < aliasCount; i++) {
      ns.ui.alias(`a_${seed}_${i}`, `home; connect n00dles; echo ${i}`, false);
      ns.ui.alias(`ga_${seed}_${i}`, `scan-analyze ${rng.int(1, 5)}`, true);
    }

    // Hacknet server + HashManager
    ns.hacknet.purchaseNode();
    ns.hacknet.upgradeRam(0, rng.int(1, 3));
    Player.hashManager.capacity = rng.int(500, 5000);
    Player.hashManager.hashes = rng.float(100, Player.hashManager.capacity);
    ns.hacknet.spendHashes("Sell for Money");

    // Gang
    if (rng.bool(0.85)) {
      joinFaction(Factions[FactionName.SlumSnakes]);
      if (ns.gang.createGang(FactionName.SlumSnakes)) {
        const gang = Player.gang;
        if (gang) {
          gang.respect = rng.float(10, 1e6);
          gang.wanted = rng.float(1, 500);
          const memberCount = rng.int(1, 3);
          for (let m = 0; m < memberCount; m++) {
            const memberName = `member_${seed}_${m}`;
            ns.gang.recruitMember(memberName);
            ns.gang.setMemberTask(memberName, rng.bool() ? "Train Combat" : "Mug People");
            gang.members[m]?.gainExperience(rng.int(1, 100));
            if (rng.bool(0.6)) {
              ns.gang.purchaseEquipment(memberName, "Baseball Bat");
            }
            if (rng.bool(0.5)) {
              ns.gang.purchaseEquipment(memberName, "Bionic Arms");
            }
          }
          AllGangs[FactionName.SlumSnakes].power = rng.float(10, 5000);
        }
      }
    }

    // Bladeburner
    if (rng.bool(0.85)) {
      ns.bladeburner.joinBladeburnerDivision();
      const bb = Player.bladeburner;
      if (bb) {
        bb.rank = rng.int(100, 1e7);
        bb.skillPoints = rng.int(1000, 1e6);
        const chosenAction = rng.pick(BB_GENERAL_ACTIONS);
        ns.bladeburner.startAction("General", chosenAction);
        const chosenSkill = rng.pick(BB_SKILLS);
        ns.bladeburner.upgradeSkill(chosenSkill, rng.int(1, 20));
        bb.cities["Sector-12"].pop = rng.int(1e6, 2e9);
        bb.cities["Sector-12"].popEst = rng.int(1e6, 2e9);
        bb.operations.Assassination.count = rng.int(1, 500);
      }
    }

    // Corporation
    if (rng.bool(0.85)) {
      ns.corporation.createCorporation(`FuzzCorp_${seed}`, true);
      ns.corporation.expandIndustry("Agriculture", "AgriDiv");
      const div = Player.corporation?.divisions.get("AgriDiv");
      if (div) {
        div.researchPoints = rng.int(10, 10000);
        const office = div.offices["Sector-12"];
        if (office) office.size = rng.int(6, 120);
        const wh = div.warehouses["Sector-12"];
        if (wh) {
          wh.size = rng.int(100, 5000);
          wh.materials.Water.productionLimit = rng.int(0, 1000);
        }
      }
    }

    // Go, Darknet, Infiltration
    Go.currentGame.cheatCount = rng.int(0, 2000);
    DarknetState.storedCycles = rng.int(0, 5000);
    InfiltrationState.lastChangeTimestamp = 1700000000000 + rng.int(0, 1e8);
    InfiltrationState.floors = rng.float(0, 25);

    // Set final player money to a deterministic non-trivial amount
    Player.money = Math.floor(rng.float(1e3, 1e15) * 100) / 100;
  } finally {
    mathRandomSpy.mockRestore();
  }
}

function assertDarknetServersValid(): void {
  for (const server of GetAllServers(true)) {
    if (server instanceof DarknetServer) {
      expect(server.hostname.isWellFormed()).toBe(true);
      expect(Number.isFinite(server.maxRam)).toBe(true);
      expect(Number.isFinite(server.difficulty)).toBe(true);
      expect(Number.isFinite(server.blockedRam)).toBe(true);
    }
  }
}

describe("Save Serialization/Deserialization Roundtrip & Legacy Compatibility", () => {
  const originalSetTimeout = globalThis.setTimeout.bind(globalThis);
  const trackedTimers = new Set<ReturnType<typeof setTimeout>>();

  beforeAll(() => {
    initialSettingsSnapshot = structuredClone(Settings);
    initGameEnvironment();
    jest.useRealTimers();
  });

  beforeEach(() => {
    jest.spyOn(globalThis, "setTimeout").mockImplementation((...args: Parameters<typeof setTimeout>) => {
      const id = originalSetTimeout(...args);
      trackedTimers.add(id);
      return id;
    });
  });

  afterEach(() => {
    for (const id of trackedTimers) {
      clearTimeout(id);
    }
    trackedTimers.clear();
    jest.restoreAllMocks();
  });

  afterAll(() => {
    if (initialSettingsSnapshot) {
      Object.assign(Settings, structuredClone(initialSettingsSnapshot));
    }
  });

  describe("Legacy .gz fixture double-roundtrip stability", () => {
    test.each(LEGACY_FIXTURES)("%s migrates, roundtrips cleanly, and has zero NaN/Infinity", async (fixturePath) => {
      const rawBytes = new Uint8Array(fs.readFileSync(fixturePath));

      resetSingletonsBeforeLoad();
      const loaded1 = await loadSaveWithMocks(rawBytes);
      expect(loaded1).toBe(true);
      const snap1 = captureGameSnapshot();
      assertAllNumbersFinite(snap1, `${fixturePath}:load1`);
      assertDarknetServersValid();

      const resaved = await getSaveData();
      resetSingletonsBeforeLoad();
      const loaded2 = await loadSaveWithMocks(resaved);
      expect(loaded2).toBe(true);
      const snap2 = captureGameSnapshot();
      assertAllNumbersFinite(snap2, `${fixturePath}:load2`);
      assertDarknetServersValid();

      expect(snap2).toStrictEqual(snap1);
    });
  });

  describe("Seeded PRNG full-state fuzz double-roundtrip equivalence", () => {
    const seeds = Array.from({ length: 18 }, (_, i) => 1001 + i * 7919);

    test.each(seeds)("seed %i preserves complete game state across double save/load roundtrip", async (seed) => {
      applySeededMutations(seed);
      const snap0 = captureGameSnapshot();
      assertAllNumbersFinite(snap0, `seed-${seed}:initial`);
      assertDarknetServersValid();

      // Roundtrip 1 into completely reset singletons
      const save1 = await getSaveData();
      resetSingletonsBeforeLoad();
      const ok1 = await loadSaveWithMocks(save1);
      expect(ok1).toBe(true);
      const snap1 = captureGameSnapshot();
      assertAllNumbersFinite(snap1, `seed-${seed}:roundtrip1`);
      assertDarknetServersValid();
      expect(snap1).toStrictEqual(snap0);

      // Roundtrip 2 into completely reset singletons
      const save2 = await getSaveData();
      resetSingletonsBeforeLoad();
      const ok2 = await loadSaveWithMocks(save2);
      expect(ok2).toBe(true);
      const snap2 = captureGameSnapshot();
      assertAllNumbersFinite(snap2, `seed-${seed}:roundtrip2`);
      assertDarknetServersValid();
      expect(snap2).toStrictEqual(snap1);
    });
  });
});
