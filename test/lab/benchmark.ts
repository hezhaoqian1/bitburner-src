import { BitNodeMultipliers, replaceCurrentNodeMults } from "../../src/BitNode/BitNodeMultipliers";
import { validBitNodes } from "../../src/BitNode/Constants";
import { Companies } from "../../src/Company/Companies";
import { CONSTANTS } from "../../src/Constants";
import { DarknetState } from "../../src/DarkNet/models/DarknetState";
import { CompanyName, FactionName, OrderType, PositionType } from "@enums";
import { Engine } from "../../src/engine";
import { joinFaction } from "../../src/Faction/FactionHelpers";
import { Factions } from "../../src/Faction/Factions";
import { AllGangs } from "../../src/Gang/AllGangs";
import { Go } from "../../src/Go/Go";
import {
  calculateGrowTime,
  calculateHackingChance,
  calculateHackingExpGain,
  calculateHackingTime,
  calculatePercentMoneyHacked,
  calculateWeakenTime,
} from "../../src/Hacking";
import { InfiltrationState } from "../../src/Infiltration/formulas/game";
import { NetscriptPorts, PortHandle, type PortNumber } from "../../src/NetscriptPort";
import { PlayerObject } from "../../src/PersonObjects/Player/PlayerObject";
import { Player } from "@player";
import { getSaveData, loadGame } from "../../src/SaveObject";
import { Server } from "../../src/Server/Server";
import { calculateGrowMoney, calculateServerGrowth, calculateServerGrowthLog } from "../../src/Server/formulas/grow";
import { Settings } from "../../src/Settings/Settings";
import { Output } from "../../src/Terminal/OutputTypes";
import { Terminal } from "../../src/Terminal/Terminal";
import * as db from "../../src/db";
import * as DialogBox from "../../src/ui/React/DialogBox";
import * as FileUtils from "../../src/utils/FileUtils";
import { fixDoImportIssue, getNS, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

export type BenchmarkMode = "smoke" | "full";

export interface BenchmarkMetric {
  id: string;
  label: string;
  iterations: number;
  totalMs: number;
  avgMs: number;
  opsPerSec: number;
  unit: string;
  checksum: number;
  details: string;
}

function round(value: number, decimals = 3): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function buildMetric(
  id: string,
  label: string,
  iterations: number,
  totalMs: number,
  unit: string,
  checksum: number,
  details: string,
): BenchmarkMetric {
  const safeMs = Math.max(totalMs, 1e-6);
  return {
    id,
    label,
    iterations,
    totalMs: round(totalMs, 3),
    avgMs: round(totalMs / iterations, 5),
    opsPerSec: round((iterations / safeMs) * 1000, 1),
    unit,
    checksum,
    details,
  };
}

function setupRichGameState(): void {
  setupBasicTestingEnvironment();
  for (const sf of validBitNodes) {
    Player.sourceFiles.set(sf, 3);
  }
  const nsInit = getNS();
  nsInit.singularity.b1tflum3(1);

  Settings.SuppressLoadPopups = true;
  Settings.SuppressSavedGameToast = true;
  Settings.SuppressAutosaveDisabledWarnings = true;
  Settings.AutosaveInterval = 0;

  Player.money = 1e100;
  Player.gainHackingExp(1e8);
  Player.gainStrengthExp(1e8);
  Player.gainDefenseExp(1e8);
  Player.gainDexterityExp(1e8);
  Player.gainAgilityExp(1e8);
  Player.gainCharismaExp(1e8);
  Player.gainIntelligenceExp(1e5);

  const ns = getNS();
  for (let i = 0; i < 6; i++) {
    ns.write(`bench_${i}.js`, `export async function main(ns) { await ns.sleep(${1000 + i}); }`, "w");
    ns.write(`bench_${i}.txt`, `benchmark-text-payload-${i}`, "w");
  }
  ns.cloud.purchaseServer("bench-cloud-0", 64);

  ns.stock.buyStock("ECP", 1000);
  ns.stock.buyStock("MGCP", 500);
  ns.stock.placeOrder("ECP", 10, 100, OrderType.LimitBuy, PositionType.Long);

  ns.stanek.acceptGift();
  ns.stanek.placeFragment(0, 0, 0, 0);

  ns.bladeburner.joinBladeburnerDivision();
  if (Player.bladeburner) {
    Player.bladeburner.rank = 1e6;
    Player.bladeburner.skillPoints = 1e5;
    ns.bladeburner.startAction("General", "Training");
    ns.bladeburner.upgradeSkill("Hyperdrive", 25);
  }

  ns.corporation.createCorporation("BenchCorp", true);
  ns.corporation.expandIndustry("Agriculture", "Agriculture");
  const div = Player.corporation?.divisions.get("Agriculture");
  if (div) {
    div.researchPoints = 500;
  }

  Player.karma = -60000;
  joinFaction(Factions[FactionName.SlumSnakes]);
  ns.gang.createGang(FactionName.SlumSnakes);
  ns.gang.recruitMember("bench-m0");
  ns.gang.setMemberTask("bench-m0", "Train Combat");
  AllGangs[FactionName.SlumSnakes].power = 250;

  ns.hacknet.purchaseNode();
  ns.hacknet.upgradeRam(0, 2);
  Player.hashManager.capacity = 2000;
  Player.hashManager.hashes = 800;

  Companies[CompanyName.ECorp].playerReputation = 25000;
  Factions[FactionName.SlumSnakes].playerReputation = 25000;
  ns.ui.alias("bench_alias", "home; scan-analyze 2", false);
  ns.ui.alias("bench_global", "free", true);

  Go.currentGame.cheatCount = 42;
  DarknetState.storedCycles = 200;
  InfiltrationState.lastChangeTimestamp = 1700000000000;
  ns.singularity.universityCourse("Rothman University", "Computer Science", false);
}

export function benchFormulas(mode: BenchmarkMode): BenchmarkMetric {
  const iterations = mode === "full" ? 50_000 : 500;
  const warmup = mode === "full" ? 2_000 : 50;

  replaceCurrentNodeMults(new BitNodeMultipliers());

  const servers: Server[] = [];
  for (let i = 0; i < 16; i++) {
    const s = new Server({
      hostname: `bench-srv-${i}`,
      adminRights: true,
      requiredHackingSkill: 10 + i * 75,
      hackDifficulty: 5 + i * 5,
      serverGrowth: 20 + i * 10,
      moneyAvailable: 1e6 * (i + 1),
    });
    s.hasAdminRights = true;
    s.moneyMax = 1e12 * (i + 1);
    s.moneyAvailable = 5e11 * (i + 1);
    s.hackDifficulty = 5 + i * 5;
    s.baseDifficulty = s.hackDifficulty;
    s.requiredHackingSkill = 10 + i * 75;
    s.serverGrowth = 20 + i * 10;
    servers.push(s);
  }

  const players: PlayerObject[] = [];
  for (let i = 0; i < 4; i++) {
    const p = new PlayerObject();
    p.skills.hacking = 100 * 10 ** i;
    p.skills.intelligence = i * 50;
    p.mults.hacking_chance = 1 + i * 0.25;
    p.mults.hacking_exp = 1 + i * 0.2;
    p.mults.hacking_money = 1 + i * 0.15;
    p.mults.hacking_speed = 1 + i * 0.3;
    p.mults.hacking_grow = 1 + i * 0.2;
    players.push(p);
  }

  const runLoop = (count: number): number => {
    let acc = 0;
    for (let i = 0; i < count; i++) {
      const s = servers[i & 15];
      const p = players[i & 3];
      const threads = (i & 63) + 1;
      const cores = (i & 3) + 1;
      acc += calculateHackingChance(s, p);
      acc += calculateHackingExpGain(s, p);
      acc += calculatePercentMoneyHacked(s, p);
      acc += calculateHackingTime(s, p);
      acc += calculateGrowTime(s, p);
      acc += calculateWeakenTime(s, p);
      acc += calculateServerGrowthLog(s, threads, p, cores);
      acc += calculateServerGrowth(s, threads, p, cores);
      acc += calculateGrowMoney(s, threads, p, cores) * 1e-12;
    }
    return acc;
  };

  runLoop(warmup);
  const start = performance.now();
  const checksum = runLoop(iterations);
  const elapsed = performance.now() - start;

  return buildMetric(
    "formulas_hacking_grow",
    "Hacking + Grow formulas (9 fns/iter)",
    iterations,
    elapsed,
    "iters/sec",
    checksum,
    `${iterations * 9} total formula calls`,
  );
}

export function benchPortHandle(mode: BenchmarkMode): [BenchmarkMetric, BenchmarkMetric] {
  const iterations = mode === "full" ? 20_000 : 200;
  const warmup = mode === "full" ? 1_000 : 20;
  const prevMaxCap = Settings.MaxPortCapacity;
  Settings.MaxPortCapacity = 50;

  try {
    // 1. Steady-state full capacity queue (exercises shift() on 50-element backing array)
    const steadyPort = new PortHandle(9001 as PortNumber);
    steadyPort.clear();
    for (let i = 0; i < 50; i++) {
      steadyPort.write(i);
    }

    const runSteady = (count: number): number => {
      let acc = 0;
      for (let i = 0; i < count; i++) {
        steadyPort.write(i);
        const val = steadyPort.read();
        if (typeof val === "number") acc += val;
      }
      return acc;
    };

    runSteady(warmup);
    const startSteady = performance.now();
    const checksumSteady = runSteady(iterations);
    const elapsedSteady = performance.now() - startSteady;
    steadyPort.clear();
    NetscriptPorts.delete(9001 as PortNumber);

    // 2. Empty-port write+read churn (exercises Map insert/delete + Port allocation per cycle)
    const churnPort = new PortHandle(9002 as PortNumber);
    churnPort.clear();

    const runChurn = (count: number): number => {
      let acc = 0;
      for (let i = 0; i < count; i++) {
        churnPort.write(i);
        const val = churnPort.read();
        if (typeof val === "number") acc += val;
      }
      return acc;
    };

    runChurn(warmup);
    const startChurn = performance.now();
    const checksumChurn = runChurn(iterations);
    const elapsedChurn = performance.now() - startChurn;
    churnPort.clear();
    NetscriptPorts.delete(9002 as PortNumber);

    return [
      buildMetric(
        "port_write_read_steady50",
        "PortHandle write+read (steady depth=50)",
        iterations,
        elapsedSteady,
        "ops/sec",
        checksumSteady,
        "MaxPortCapacity=50, pre-filled FIFO",
      ),
      buildMetric(
        "port_write_read_empty_churn",
        "PortHandle write+read (empty churn)",
        iterations,
        elapsedChurn,
        "ops/sec",
        checksumChurn,
        "Queue depth 0->1->0 per op",
      ),
    ];
  } finally {
    Settings.MaxPortCapacity = prevMaxCap;
  }
}

export function benchTerminalAppend(mode: BenchmarkMode): BenchmarkMetric {
  const iterations = mode === "full" ? 5_000 : 100;
  const warmup = mode === "full" ? 200 : 20;
  const prevCap = Settings.MaxTerminalCapacity;
  const prevTs = Settings.TimestampsFormat;
  Settings.MaxTerminalCapacity = 500;
  Settings.TimestampsFormat = "";

  try {
    const term = new Terminal();
    // Pre-fill terminal to exact max capacity (500)
    for (let i = 0; i < 500; i++) {
      term.append(new Output(`prefill-${i}`, "primary"));
    }

    const warmupItems = Array.from({ length: warmup }, (_, i) => new Output(`warm-${i}`, "primary"));
    const benchItems = Array.from({ length: iterations }, (_, i) => new Output(`line-${i}`, "primary"));

    for (let i = 0; i < warmup; i++) {
      term.append(warmupItems[i]);
    }

    const start = performance.now();
    for (let i = 0; i < iterations; i++) {
      term.append(benchItems[i]);
    }
    const elapsed = performance.now() - start;
    const finalLen = term.outputHistory.length;
    term.clear();

    return buildMetric(
      "terminal_append_cap500",
      "Terminal.append at max capacity 500",
      iterations,
      elapsed,
      "ops/sec",
      finalLen,
      `finalLength=${finalLen}, MaxTerminalCapacity=500`,
    );
  } finally {
    Settings.MaxTerminalCapacity = prevCap;
    Settings.TimestampsFormat = prevTs;
  }
}

export async function benchSaveLoadRoundtrip(mode: BenchmarkMode): Promise<BenchmarkMetric> {
  const iterations = mode === "full" ? 5 : 1;
  const savedSettings = structuredClone(Settings);
  const originalSetTimeout = globalThis.setTimeout.bind(globalThis);
  const trackedTimers = new Set<ReturnType<typeof setTimeout>>();

  const timeoutSpy = jest
    .spyOn(globalThis, "setTimeout")
    .mockImplementation((...args: Parameters<typeof setTimeout>) => {
      const id = originalSetTimeout(...args);
      trackedTimers.add(id);
      return id;
    });
  const dbLoadSpy = jest.spyOn(db, "load").mockImplementation(() => Promise.resolve(undefined));
  const dbSaveSpy = jest.spyOn(db, "save").mockImplementation(() => Promise.resolve());
  const downloadSpy = jest.spyOn(FileUtils, "downloadContentAsFile").mockImplementation(() => {});
  const dialogSpy = jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});

  try {
    setupRichGameState();

    // Warmup roundtrip
    const warmSave = await getSaveData();
    await loadGame(warmSave);

    let totalBytes = 0;
    let loadedCount = 0;
    const start = performance.now();
    for (let i = 0; i < iterations; i++) {
      const saveData = await getSaveData();
      totalBytes += typeof saveData === "string" ? saveData.length : saveData.byteLength;
      const ok = await loadGame(saveData);
      if (ok) loadedCount++;
    }
    const elapsed = performance.now() - start;

    return buildMetric(
      "save_load_roundtrip",
      "Full getSaveData() + loadGame() roundtrip",
      iterations,
      elapsed,
      "roundtrips/sec",
      loadedCount,
      `avgPayloadBytes=${Math.round(totalBytes / iterations)}`,
    );
  } finally {
    for (const id of trackedTimers) {
      clearTimeout(id);
    }
    trackedTimers.clear();
    dialogSpy.mockRestore();
    downloadSpy.mockRestore();
    dbSaveSpy.mockRestore();
    dbLoadSpy.mockRestore();
    timeoutSpy.mockRestore();
    Object.assign(Settings, savedSettings);
  }
}

export function benchEngineTicks(mode: BenchmarkMode): BenchmarkMetric {
  const iterations = mode === "full" ? 500 : 10;
  const warmup = mode === "full" ? 10 : 2;
  const savedSettings = structuredClone(Settings);
  const savedCounters = { ...Engine.Counters };
  const dialogSpy = jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});

  try {
    setupRichGameState();

    Engine.Counters.autoSaveCounter = 300;
    Engine.Counters.checkFactionInvitations = 10;
    Engine.Counters.passiveFactionGrowth = 5;
    Engine.Counters.messages = 150;
    Engine.Counters.bladeburnerProcess = 5;
    Engine.Counters.contractGeneration = 3000;
    Engine.Counters.achievementsCounter = 5;
    Engine.Counters.exportSaveData = 18000;

    for (let i = 0; i < warmup; i++) {
      Engine.updateGame(1);
    }

    const startPlaytime = Player.totalPlaytime;
    const start = performance.now();
    for (let i = 0; i < iterations; i++) {
      Engine.updateGame(1);
    }
    const elapsed = performance.now() - start;
    const deltaPlaytime = Player.totalPlaytime - startPlaytime;

    return buildMetric(
      "engine_update_game_1",
      "Engine.updateGame(1) headless tick",
      iterations,
      elapsed,
      "cycles/sec",
      deltaPlaytime,
      `expectedDeltaMs=${iterations * CONSTANTS.MilliPerCycle}, actualDeltaMs=${deltaPlaytime}`,
    );
  } finally {
    dialogSpy.mockRestore();
    Object.assign(Engine.Counters, savedCounters);
    Object.assign(Settings, savedSettings);
  }
}

export async function runBaselineBenchmarks(mode: BenchmarkMode): Promise<BenchmarkMetric[]> {
  initGameEnvironment();
  const formulaMetric = benchFormulas(mode);
  const [portSteadyMetric, portChurnMetric] = benchPortHandle(mode);
  const terminalMetric = benchTerminalAppend(mode);
  const saveLoadMetric = await benchSaveLoadRoundtrip(mode);
  const engineMetric = benchEngineTicks(mode);

  return [formulaMetric, portSteadyMetric, portChurnMetric, terminalMetric, saveLoadMetric, engineMetric];
}

export function formatBenchmarkReport(metrics: readonly BenchmarkMetric[], mode: BenchmarkMode): string {
  const header = [
    `\n=== Bitburner Lab Performance Baseline (mode=${mode}) ===`,
    "| Benchmark | Iterations | Total (ms) | Avg (ms) | Throughput | Details |",
    "| :--- | ---: | ---: | ---: | ---: | :--- |",
  ];
  const rows = metrics.map(
    (m) =>
      `| ${m.label} | ${m.iterations} | ${m.totalMs.toFixed(3)} | ${m.avgMs.toFixed(5)} | ${m.opsPerSec.toFixed(1)} ${
        m.unit
      } | ${m.details} |`,
  );
  const jsonBlock = `\nBENCHMARK_JSON=${JSON.stringify({ mode, metrics })}\n`;
  return [...header, ...rows, jsonBlock].join("\n");
}
