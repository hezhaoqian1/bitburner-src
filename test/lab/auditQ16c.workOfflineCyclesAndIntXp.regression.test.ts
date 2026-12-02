import {
  AugmentationName,
  CompanyName,
  CompletedProgramName,
  FactionName,
  FactionWorkType,
  GymType,
  JobField,
  LocationName,
  UniversityClassType,
} from "@enums";
import { Player } from "@player";
import { BitNodeMultipliers, replaceCurrentNodeMults } from "../../src/BitNode/BitNodeMultipliers";
import { Companies } from "../../src/Company/Companies";
import { CONSTANTS } from "../../src/Constants";
import { joinFaction } from "../../src/Faction/FactionHelpers";
import { Factions } from "../../src/Faction/Factions";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { getSaveData, loadGame } from "../../src/SaveObject";
import { Settings } from "../../src/Settings/Settings";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { ClassWork } from "../../src/Work/ClassWork";
import { CompanyWork } from "../../src/Work/CompanyWork";
import { CreateProgramWork } from "../../src/Work/CreateProgramWork";
import { FactionWork } from "../../src/Work/FactionWork";
import { GraftingWork } from "../../src/Work/GraftingWork";
import { fixDoImportIssue, getNS, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

describe("Wave Q16-C: Player Work Offline Catch-Up, Intelligence XP Exploit Cap, and NaN/Negative/Infinity Guards (Q16-7..8)", () => {
  let savedSettings: typeof Settings | null = null;

  beforeAll(() => {
    savedSettings = structuredClone(Settings);
    initGameEnvironment();
  });

  beforeEach(() => {
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    Settings.SuppressLoadPopups = true;
    replaceCurrentNodeMults(new BitNodeMultipliers());
    setupBasicTestingEnvironment();
    prestigeWorkerScripts();
    workerScripts.clear();
    cancelAllPendingSpawns();
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    Player.currentWork = null;
    Player.focus = false;
    prestigeWorkerScripts();
    workerScripts.clear();
    cancelAllPendingSpawns();
    replaceCurrentNodeMults(new BitNodeMultipliers());
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    jest.restoreAllMocks();
  });

  test("Q16-7a: CreateProgramWork caps offline cyclesWorked to completion cycles, handles 1-ULP underflow, and preserves online parity", () => {
    // 1. 30-day offline catch-up (12,960,000 cycles) on BruteSSH.exe must cap cyclesWorked to actual completion cycles (not 12,960,000 -> ~4,320x Int XP)
    Player.sourceFiles.set(5, 1); // Unlock Intelligence XP gain
    Player.skills.hacking = 50;
    Player.skills.intelligence = 1;
    Player.exp.intelligence = 0;
    Player.focus = true;

    const work = new CreateProgramWork({ programName: CompletedProgramName.bruteSsh, singularity: true });
    const needed = work.unitNeeded();
    expect(needed).toBeGreaterThan(0);

    // Run 1 cycle first to observe exact unitRate with intelligence = 1
    expect(work.process(1)).toBe(false);
    expect(work.cyclesWorked).toBe(1);
    const expectedTotalCycles = 1 + Math.ceil((needed - work.unitCompleted) / work.unitRate);
    expect(expectedTotalCycles).toBeLessThan(3005);

    Player.startWork(work);
    const thirtyDaysCycles = 30 * 24 * 60 * 60 * (1000 / CONSTANTS.MilliPerCycle); // 12,960,000
    Player.processWork(thirtyDaysCycles);

    expect(Player.currentWork).toBeNull();
    expect(work.cyclesWorked).toBe(expectedTotalCycles);
    const expectedIntExp =
      (CONSTANTS.IntelligenceProgramBaseExpGain * expectedTotalCycles * CONSTANTS.MilliPerCycle) / 1000;
    expect(Player.exp.intelligence).toBeGreaterThan(0);
    expect(Player.exp.intelligence).toBeCloseTo(expectedIntExp, 6);

    // 2. IEEE-754 1-ULP underflow witness: Math.ceil(1004.0000000000001 / 200.8) === 5, 200.8 * 5 === 1004 < needed
    Player.skills.hacking = 51;
    Player.skills.intelligence = 0;
    Player.focus = true;
    const ulpWork = new CreateProgramWork({ programName: CompletedProgramName.bruteSsh, singularity: true });
    const ulpNeeded = 1004.0000000000001;
    jest.spyOn(ulpWork, "unitNeeded").mockReturnValue(ulpNeeded);
    expect(ulpWork.process(100)).toBe(true);
    expect(ulpWork.cyclesWorked).toBe(6);
    expect(ulpWork.unitCompleted).toBeGreaterThanOrEqual(ulpNeeded);

    // 3. Normal 1-cycle online parity & invalid cycle / corrupt field guards
    Player.skills.hacking = 50;
    Player.skills.intelligence = 0;
    Player.focus = true;
    const onlineWork = new CreateProgramWork({ programName: CompletedProgramName.bruteSsh, singularity: true });
    for (let i = 0; i < 5; i++) {
      expect(onlineWork.process(1)).toBe(false);
    }
    expect(onlineWork.cyclesWorked).toBe(5);
    expect(onlineWork.unitCompleted).toBeCloseTo(5 * CONSTANTS.MilliPerCycle, 6);

    for (const badCycles of [0, -100, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(onlineWork.process(badCycles)).toBe(false);
      expect(onlineWork.cyclesWorked).toBe(5);
      expect(onlineWork.unitCompleted).toBeCloseTo(5 * CONSTANTS.MilliPerCycle, 6);
    }

    onlineWork.cyclesWorked = Number.NaN;
    onlineWork.unitCompleted = -50;
    expect(onlineWork.process(1)).toBe(false);
    expect(onlineWork.cyclesWorked).toBe(1);
    expect(onlineWork.unitCompleted).toBeCloseTo(CONSTANTS.MilliPerCycle, 6);
  });

  test("Q16-7b: GraftingWork caps offline cyclesWorked & Int XP to completion cycles and guards NaN/negative/zero/Infinity", () => {
    Player.sourceFiles.set(5, 1); // Unlock Intelligence XP gain
    Player.money = 1e15;
    Player.skills.intelligence = 1;
    Player.exp.intelligence = 0;
    Player.focus = true;

    const work = new GraftingWork({ augmentation: AugmentationName.Targeting1, singularity: true });
    const needed = work.unitNeeded();
    expect(needed).toBeGreaterThan(0);

    // Invalid cycles must return false and never poison unitCompleted or cyclesWorked
    for (const badCycles of [0, -100, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(work.process(badCycles)).toBe(false);
      expect(work.cyclesWorked).toBe(0);
      expect(work.unitCompleted).toBe(0);
    }

    // Normal 1-cycle online parity
    expect(work.process(1)).toBe(false);
    expect(work.cyclesWorked).toBe(1);
    expect(work.unitRate).toBeGreaterThan(0);
    expect(work.unitCompleted).toBeCloseTo(work.unitRate, 6);

    const remainingNeeded = needed - work.unitCompleted;
    const expectedAdditionalCycles = Math.ceil(remainingNeeded / work.unitRate);
    const expectedTotalCycles = 1 + expectedAdditionalCycles;

    // 30-day offline catch-up must cap cyclesWorked to actual completion cycles (not 12,960,000!)
    Player.startWork(work);
    const thirtyDaysCycles = 30 * 24 * 60 * 60 * (1000 / CONSTANTS.MilliPerCycle);
    expect(thirtyDaysCycles).toBeGreaterThan(expectedTotalCycles * 10);
    Player.processWork(thirtyDaysCycles);

    expect(Player.currentWork).toBeNull();
    expect(work.cyclesWorked).toBeGreaterThanOrEqual(expectedTotalCycles);
    expect(work.cyclesWorked).toBeLessThanOrEqual(expectedTotalCycles + 1);
    const expectedIntExp =
      (CONSTANTS.IntelligenceGraftBaseExpGain * work.cyclesWorked * CONSTANTS.MilliPerCycle) / 10000;
    expect(Player.exp.intelligence).toBeCloseTo(expectedIntExp, 6);
  });

  test("Q16-8a: CompanyWork.process guards NaN/negative/zero/Infinity cycles and saturates overflowing company rep for save/load survival", async () => {
    const ns = getNS();
    expect(ns.singularity.applyToCompany(CompanyName.JoesGuns, JobField.employee)).toBeTruthy();

    const company = Companies[CompanyName.JoesGuns];
    company.playerReputation = 1000;
    Player.money = 50_000;
    const work = new CompanyWork({ companyName: CompanyName.JoesGuns, singularity: true });

    // 1. Invalid cycles must be clean no-ops
    for (const badCycles of [0, -100, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(work.process(badCycles)).toBe(false);
      expect(work.cyclesWorked).toBe(0);
      expect(company.playerReputation).toBe(1000);
      expect(Player.money).toBe(50_000);
    }

    // 2. Normal positive cycles still grant rep, money, and cyclesWorked
    expect(work.process(10)).toBe(false);
    expect(work.cyclesWorked).toBe(10);
    expect(company.playerReputation).toBeGreaterThan(1000);
    expect(Player.money).toBeGreaterThan(50_000);

    // 3. Non-finite pre-existing reputation heals to 0 before normal positive gain
    company.playerReputation = Number.NaN;
    expect(work.process(5)).toBe(false);
    expect(Number.isFinite(company.playerReputation)).toBe(true);
    expect(company.playerReputation).toBeGreaterThan(0);

    // 4. Huge finite cycles overflowing repGain to +Infinity must saturate at Number.MAX_VALUE and survive save/load
    Player.mults.company_rep = 1e308;
    expect(work.process(10_000)).toBe(false);
    expect(Number.isFinite(company.playerReputation)).toBe(true);
    expect(company.playerReputation).toBe(Number.MAX_VALUE);

    const saved = await getSaveData(true);
    company.playerReputation = 0;
    expect(await loadGame(saved)).toBe(true);
    expect(Companies[CompanyName.JoesGuns].playerReputation).toBe(Number.MAX_VALUE);
  });

  test("Q16-8b: FactionWork.process guards NaN/negative/zero/Infinity cycles and saturates overflowing faction rep for save/load survival", async () => {
    const faction = Factions[FactionName.Sector12];
    joinFaction(faction);
    faction.playerReputation = 1000;
    const work = new FactionWork({
      faction: FactionName.Sector12,
      factionWorkType: FactionWorkType.hacking,
      singularity: true,
    });

    // 1. Invalid cycles must be clean no-ops
    for (const badCycles of [0, -100, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(work.process(badCycles)).toBe(false);
      expect(work.cyclesWorked).toBe(0);
      expect(faction.playerReputation).toBe(1000);
    }

    // 2. Normal positive cycles still grant rep & cyclesWorked
    expect(work.process(10)).toBe(false);
    expect(work.cyclesWorked).toBe(10);
    expect(faction.playerReputation).toBeGreaterThan(1000);

    // 3. Non-finite pre-existing reputation heals to 0 before normal positive gain
    faction.playerReputation = Number.NaN;
    expect(work.process(5)).toBe(false);
    expect(Number.isFinite(faction.playerReputation)).toBe(true);
    expect(faction.playerReputation).toBeGreaterThan(0);

    // 4. Huge finite cycles overflowing repGain to +Infinity must saturate at Number.MAX_VALUE and survive save/load
    Player.mults.faction_rep = 1e308;
    expect(work.process(10_000)).toBe(false);
    expect(Number.isFinite(faction.playerReputation)).toBe(true);
    expect(faction.playerReputation).toBe(Number.MAX_VALUE);

    const saved = await getSaveData(true);
    faction.playerReputation = 0;
    expect(await loadGame(saved)).toBe(true);
    expect(Factions[FactionName.Sector12].playerReputation).toBe(Number.MAX_VALUE);
  });

  test("Q16-8c: ClassWork.process blocks negative-cycle paid gym/university money refunds and guards NaN/zero/Infinity cycles", () => {
    // 1. Paid gym class (GymType.strength: -120/cycle) must NOT refund money on negative cycles
    const gymWork = new ClassWork({
      classType: GymType.strength,
      location: LocationName.Sector12PowerhouseGym,
      singularity: true,
    });
    Player.money = 100_000;
    for (const badCycles of [0, -100, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(gymWork.process(badCycles)).toBe(false);
      expect(gymWork.cyclesWorked).toBe(0);
      expect(Player.money).toBe(100_000);
      expect(gymWork.earnings.money).toBe(0);
      expect(gymWork.earnings.strExp).toBe(0);
    }

    // Normal positive cycles deduct gym cost and record earnings cleanly
    expect(gymWork.process(10)).toBe(false);
    expect(gymWork.cyclesWorked).toBe(10);
    expect(Player.money).toBeLessThan(100_000);
    expect(gymWork.earnings.money).toBeLessThan(0);
    expect(gymWork.earnings.strExp).toBeGreaterThan(0);

    // 2. Paid university class (UniversityClassType.algorithms: -320/cycle) must NOT refund money on negative cycles
    const uniWork = new ClassWork({
      classType: UniversityClassType.algorithms,
      location: LocationName.Sector12RothmanUniversity,
      singularity: true,
    });
    Player.money = 100_000;
    expect(uniWork.process(-100)).toBe(false);
    expect(Player.money).toBe(100_000);
    expect(uniWork.cyclesWorked).toBe(0);
    expect(uniWork.earnings.money).toBe(0);
    expect(uniWork.earnings.hackExp).toBe(0);

    expect(uniWork.process(10)).toBe(false);
    expect(uniWork.cyclesWorked).toBe(10);
    expect(Player.money).toBeLessThan(100_000);
    expect(uniWork.earnings.money).toBeLessThan(0);
    expect(uniWork.earnings.hackExp).toBeGreaterThan(0);
  });
});
