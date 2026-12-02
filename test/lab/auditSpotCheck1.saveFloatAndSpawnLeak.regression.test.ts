import {
  BladeburnerActionType,
  BladeburnerContractName,
  BladeburnerGeneralActionName,
  BladeburnerOperationName,
  FactionName,
} from "@enums";
import { Player } from "@player";
import { BitNodeMultipliers, replaceCurrentNodeMults } from "../../src/BitNode/BitNodeMultipliers";
import { BladeburnerConstants } from "../../src/Bladeburner/data/Constants";
import { GeneralActions } from "../../src/Bladeburner/data/GeneralActions";
import {
  calculateActionRankGain,
  calculateActionRankLoss,
  calculateActionReputationGain,
} from "../../src/Bladeburner/Formulas";
import { Factions } from "../../src/Faction/Factions";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { ScriptDeath } from "../../src/Netscript/ScriptDeath";
import { WorkerScript } from "../../src/Netscript/WorkerScript";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { killAllScripts } from "../../src/Netscript/killWorkerScript";
import { NetscriptFunctions, type NSFull } from "../../src/NetscriptFunctions";
import { startWorkerScript } from "../../src/NetscriptWorker";
import type { ScriptFilePath } from "../../src/Paths/ScriptFilePath";
import { calculateExp, calculateSkill, calculateSkillProgress } from "../../src/PersonObjects/formulas/skill";
import { RunningScript } from "../../src/Script/RunningScript";
import { GetServer, GetServerOrThrow, loadAllServers } from "../../src/Server/AllServers";
import type { BaseServer } from "../../src/Server/BaseServer";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import type { PositiveInteger } from "../../src/types";
import { Reviver } from "../../src/utils/GenericReviver";
import { scriptKey } from "../../src/utils/helpers/scriptKey";
import { fixDoImportIssue, getNS, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

const IDLE_SCRIPT = `export async function main() { await new Promise(() => {}); }`;

function writeScriptOnServer(server: BaseServer, filename: string, code: string = IDLE_SCRIPT): ScriptFilePath {
  const path = filename as ScriptFilePath;
  server.writeToScriptFile(path, code);
  return path;
}

function launchWorker(
  server: BaseServer,
  filename: string,
  ramUsage = 4,
): { rs: RunningScript; ws: WorkerScript; ns: NSFull } {
  const path = writeScriptOnServer(server, filename);
  const script = server.scripts.get(path);
  if (!script) {
    throw new Error(`Script ${filename} missing on ${server.hostname}`);
  }
  const rs = new RunningScript(script, ramUsage, []);
  rs.threads = 1 as PositiveInteger;
  const pid = startWorkerScript(rs, server);
  if (pid <= 0) {
    throw new Error(`Failed to start ${filename} on ${server.hostname}`);
  }
  const ws = workerScripts.get(pid);
  if (!ws) {
    throw new Error(`WorkerScript PID ${pid} missing from workerScripts`);
  }
  const ns = ws.vars ?? NetscriptFunctions(ws);
  return { rs, ws, ns };
}

describe("Q-Audit-1 Spot-Check Fixes: RunningScript Legacy Args/Sparse dataMap, Skill Progress Overflow, Bladeburner 0*Infinity & Spawn Rename Leak", () => {
  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    setupBasicTestingEnvironment();
    replaceCurrentNodeMults(new BitNodeMultipliers());
  });

  afterEach(() => {
    cancelAllPendingSpawns();
    killAllScripts();
    replaceCurrentNodeMults(new BitNodeMultipliers());
    jest.restoreAllMocks();
  });

  test("Finding 1: RunningScript.jsonReviver coerces non-array args, rejects sparse dataMap holes, sanitizes non-string filename/server, and preserves ramUsage/threads rejection contract", () => {
    // 1. Legacy/corrupted non-array args (null, string, object) must coerce to [] so title/scriptKey/slice never throw
    for (const badArgs of [null, "legacy-arg", { 0: "obj" }, 42]) {
      const payload = JSON.stringify({
        ctor: "RunningScript",
        data: {
          args: badArgs,
          dataMap: {},
          filename: "legacy.js",
          offlineExpGained: 0,
          offlineMoneyMade: 0,
          offlineRunningTime: 0,
          onlineExpGained: 0,
          onlineMoneyMade: 0,
          onlineRunningTime: 1,
          ramUsage: 1.6,
          server: "home",
          threads: 1,
          temporary: false,
        },
      });
      const revived = JSON.parse(payload, Reviver) as RunningScript;
      expect(revived).toBeInstanceOf(RunningScript);
      expect(revived.args).toStrictEqual([]);
      expect(() => revived.args.slice()).not.toThrow();
      expect(revived.getDefaultTitle()).toBe("legacy.js ");
      expect(() => scriptKey(revived.filename, revived.args)).not.toThrow();
    }

    // 2. Sparse dataMap array holes (e.g. [10, , , 4]) must be rejected instead of passing .every() and poisoning NaN
    const sparseEntry: number[] = [];
    sparseEntry[0] = 10;
    sparseEntry[3] = 4;
    sparseEntry.length = 4;
    const directSparse = RunningScript.jsonReviver({
      ctor: "RunningScript",
      data: {
        args: null,
        dataMap: {
          n00dles: sparseEntry,
          foodnstuff: [100, 1, 2, 3],
        },
        filename: null,
        offlineExpGained: 0,
        offlineMoneyMade: 0,
        offlineRunningTime: 0,
        onlineExpGained: 0,
        onlineMoneyMade: 0,
        onlineRunningTime: 1,
        ramUsage: 1.6,
        server: 999,
        threads: 1,
        temporary: false,
      },
    });
    expect(directSparse.args).toStrictEqual([]);
    expect(directSparse.filename).toBe("");
    expect(directSparse.server).toBe("");
    expect(directSparse.dataMap.has("n00dles")).toBe(false);
    expect(directSparse.dataMap.get("foodnstuff")).toStrictEqual([100, 1, 2, 3]);
    expect(() => directSparse.getDefaultTitle()).not.toThrow();
    expect(() => scriptKey(directSparse.filename, directSparse.args)).not.toThrow();

    // 3. Preserve auditQ9c contract: loadAllServers accepts legacy args:null script while still rejecting invalid ramUsage/threads
    const mixedServerSave = JSON.stringify({
      home: {
        ctor: "Server",
        data: {
          hostname: "home",
          ip: "10.0.0.1",
          maxRam: 32,
          hasAdminRights: true,
          runningScripts: [
            {
              ctor: "RunningScript",
              data: {
                args: null,
                dataMap: {},
                filename: "legacy-ok.js",
                offlineExpGained: 0,
                offlineMoneyMade: 0,
                offlineRunningTime: 0,
                onlineExpGained: 0,
                onlineMoneyMade: 0,
                onlineRunningTime: 1,
                ramUsage: 1.6,
                server: "home",
                threads: 1,
                temporary: false,
              },
            },
            {
              ctor: "RunningScript",
              data: {
                args: [],
                dataMap: {},
                filename: "bad-ram.js",
                offlineExpGained: 0,
                offlineMoneyMade: 0,
                offlineRunningTime: 0,
                onlineExpGained: 0,
                onlineMoneyMade: 0,
                onlineRunningTime: 1,
                ramUsage: null,
                server: "home",
                threads: 1,
                temporary: false,
              },
            },
            {
              ctor: "RunningScript",
              data: {
                args: [],
                dataMap: {},
                filename: "bad-threads.js",
                offlineExpGained: 0,
                offlineMoneyMade: 0,
                offlineRunningTime: 0,
                onlineExpGained: 0,
                onlineMoneyMade: 0,
                onlineRunningTime: 1,
                ramUsage: 1.6,
                server: "home",
                threads: 0,
                temporary: false,
              },
            },
          ],
        },
      },
    });
    loadAllServers(mixedServerSave);
    const home = GetServer(SpecialServers.Home);
    expect(home?.savedScripts?.map((s) => s.filename)).toStrictEqual(["legacy-ok.js"]);
    expect(home?.savedScripts?.[0]?.args).toStrictEqual([]);
  });

  test("Finding 2: calculateSkillProgress avoids ((safeExp - baseExperience) * 100) float overflow near Number.MAX_VALUE / 100", () => {
    // At skill 22494 (mult = 1), denom = nextExperience - baseExperience (~3.15e306) is finite,
    // and at 70% progress safeExp - baseExperience (~2.20e306) exceeds Number.MAX_VALUE / 100 (~1.7977e306).
    const highSkill = 22494;
    const baseExp = calculateExp(highSkill, 1);
    const nextExp = calculateExp(highSkill + 1, 1);
    const denom = nextExp - baseExp;
    expect(Number.isFinite(denom)).toBe(true);
    expect(denom).toBeGreaterThan(Number.MAX_VALUE / 100);

    const exp70 = baseExp + denom * 0.7;
    expect(Number.isFinite(exp70)).toBe(true);
    expect(exp70 - baseExp).toBeGreaterThan(Number.MAX_VALUE / 100);
    expect(calculateSkill(exp70, 1)).toBe(highSkill);

    const progressHigh = calculateSkillProgress(exp70, 1);
    expect(progressHigh.currentSkill).toBe(highSkill);
    expect(progressHigh.progress).toBeCloseTo(70, 6);
    expect(Number.isFinite(progressHigh.currentExperience)).toBe(true);
    expect(Number.isFinite(progressHigh.remainingExperience)).toBe(true);

    // Also verify at mult = 0.5 with a wider finite denom (~6.4e306)
    const highSkillHalf = calculateSkill(1e308, 0.5);
    const baseHalf = calculateExp(highSkillHalf, 0.5);
    const nextHalf = calculateExp(highSkillHalf + 1, 0.5);
    const denomHalf = nextHalf - baseHalf;
    expect(Number.isFinite(denomHalf)).toBe(true);
    const expHalf50 = baseHalf + denomHalf * 0.5;
    expect(expHalf50 - baseHalf).toBeGreaterThan(Number.MAX_VALUE / 100);
    const progressHalf = calculateSkillProgress(expHalf50, 0.5);
    expect(progressHalf.progress).toBeCloseTo(50, 6);

    // Normal finite range remains accurate
    const normal = calculateSkillProgress(1000, 1.5);
    const normalBase = calculateExp(normal.currentSkill, 1.5);
    const normalNext = calculateExp(normal.nextSkill, 1.5);
    expect(normal.progress).toBeCloseTo(((1000 - normalBase) / (normalNext - normalBase)) * 100, 10);
  });

  test("Finding 3: Bladeburner Formulas short-circuit zero base/mult terms to eliminate 0 * Infinity = NaN", () => {
    Player.sourceFiles.set(7, 3);
    Player.startBladeburner();
    const bb = Player.bladeburner;
    if (!bb) {
      throw new Error("Expected Bladeburner to be initialized");
    }
    const ns = getNS();
    const tracking = bb.contracts[BladeburnerContractName.Tracking];
    const assassination = bb.operations[BladeburnerOperationName.Assassination];
    const fieldAnalysis = GeneralActions[BladeburnerGeneralActionName.FieldAnalysis];

    // 1. rankLoss === 0 (e.g. Tracking contract) at high or Infinity level must return 0 (never 0 * Infinity = NaN)
    expect(tracking.rankLoss).toBe(0);
    expect(calculateActionRankLoss(tracking, 20000)).toBe(0);
    expect(calculateActionRankLoss(tracking, Number.POSITIVE_INFINITY)).toBe(0);
    expect(
      ns.bladeburner.getActionRankLoss(BladeburnerActionType.Contract, BladeburnerContractName.Tracking, 20000),
    ).toBe(0);
    expect(
      ns.bladeburner.getActionRankLoss(
        BladeburnerActionType.Contract,
        BladeburnerContractName.Tracking,
        Number.POSITIVE_INFINITY,
      ),
    ).toBe(0);

    // 2. BladeburnerRank === 0 with overflowing rewardFac^level must return 0 (never Infinity * 0 = NaN)
    replaceCurrentNodeMults(new BitNodeMultipliers({ BladeburnerRank: 0 }));
    expect(calculateActionRankGain(tracking, 20000)).toBe(0);
    expect(calculateActionRankGain(tracking, Number.POSITIVE_INFINITY)).toBe(0);
    expect(
      ns.bladeburner.getActionRankGain(BladeburnerActionType.Contract, BladeburnerContractName.Tracking, 20000),
    ).toBe(0);
    replaceCurrentNodeMults(new BitNodeMultipliers());

    // 3. calculateActionReputationGain must short-circuit zero rankGain / faction_rep / favorBonus against Infinity
    const savedFactionRepMult = Player.mults.faction_rep;
    const bbFaction = Factions[FactionName.Bladeburners];
    const savedFavor = bbFaction.favor;
    try {
      Player.mults.faction_rep = 0;
      expect(calculateActionReputationGain(Player, Number.POSITIVE_INFINITY)).toBe(0);
      expect(
        ns.bladeburner.getActionRepGain(BladeburnerActionType.Contract, BladeburnerContractName.Tracking, 20000),
      ).toBe(0);

      Player.mults.faction_rep = 1;
      const favorSpy = jest.spyOn(bbFaction, "favor", "get").mockReturnValueOnce(-100);
      expect(calculateActionReputationGain(Player, Number.POSITIVE_INFINITY)).toBe(0);
      favorSpy.mockRestore();

      bbFaction.setFavor(0);
      Player.mults.faction_rep = Number.POSITIVE_INFINITY;
      expect(calculateActionReputationGain(Player, 0)).toBe(0);
    } finally {
      Player.mults.faction_rep = savedFactionRepMult;
      bbFaction.setFavor(savedFavor);
    }

    // 4. Normal finite Bladeburner rank/loss/rep calculations remain bit-for-bit identical
    replaceCurrentNodeMults(new BitNodeMultipliers({ BladeburnerRank: 1.5 }));
    expect(calculateActionRankGain(fieldAnalysis)).toBe(0.1 * 1.5);
    expect(calculateActionRankGain(tracking, 5)).toBe(tracking.rankGain * Math.pow(tracking.rewardFac, 4) * 1.5);
    expect(calculateActionRankLoss(assassination, 3)).toBe(
      assassination.rankLoss * Math.pow(assassination.rewardFac, 2),
    );
    bbFaction.setFavor(50);
    Player.mults.faction_rep = 1.25;
    expect(calculateActionReputationGain(Player, 10)).toBe(
      BladeburnerConstants.RankToFactionRepFactor * 10 * 1.25 * (1 + 50 / 100),
    );
  });

  test("Finding 4: renameCloudServer updates pending ns.spawn host tracking so killall and deleteServer cancel renamed spawns cleanly", () => {
    jest.useFakeTimers();
    try {
      const nsHome = getNS(SpecialServers.Home);

      // Part A: renameCloudServer + ns.killall(newName) cancels pending spawn without affecting sibling server
      expect(nsHome.cloud.purchaseServer("pserv-old", 16)).toBe("pserv-old");
      expect(nsHome.cloud.purchaseServer("pserv-other", 16)).toBe("pserv-other");
      const pservOld = GetServerOrThrow("pserv-old");
      const pservOther = GetServerOrThrow("pserv-other");
      const childPath = writeScriptOnServer(pservOld, "child.js");
      writeScriptOnServer(pservOther, "child.js");

      const { ns: nsOld } = launchWorker(pservOld, "spawner.js", 4);
      const { ns: nsOther } = launchWorker(pservOther, "spawner.js", 4);

      expect(() => nsOld.spawn("child.js", { spawnDelay: 5000 })).toThrow(ScriptDeath);
      expect(() => nsOther.spawn("child.js", { spawnDelay: 5000 })).toThrow(ScriptDeath);
      expect(jest.getTimerCount()).toBe(2);

      expect(nsHome.cloud.renameServer("pserv-old", "pserv-new")).toBe(true);
      nsHome.killall("pserv-new");

      // The renamed server's pending spawn must be cancelled immediately; only pserv-other's timer remains
      expect(jest.getTimerCount()).toBe(1);

      // Re-purchasing the old hostname must NOT receive a ghost spawn from the cancelled renamed timer
      expect(nsHome.cloud.purchaseServer("pserv-old", 16)).toBe("pserv-old");
      const recreatedOld = GetServerOrThrow("pserv-old");
      writeScriptOnServer(recreatedOld, "child.js");

      jest.advanceTimersByTime(6000);
      expect(recreatedOld.isRunning(childPath)).toBe(false);
      expect(GetServerOrThrow("pserv-new").isRunning(childPath)).toBe(false);
      expect(pservOther.isRunning(childPath)).toBe(true);

      // Clean up Part A scripts before Part B
      killAllScripts();
      expect(jest.getTimerCount()).toBe(0);

      // Part B: renameCloudServer + ns.cloud.deleteServer(newName) cancels pending spawn immediately
      expect(nsHome.cloud.purchaseServer("pserv-del-old", 16)).toBe("pserv-del-old");
      const pservDelOld = GetServerOrThrow("pserv-del-old");
      writeScriptOnServer(pservDelOld, "child.js");

      const { ns: nsDel } = launchWorker(pservDelOld, "spawner-del.js", 4);
      expect(() => nsDel.spawn("child.js", { spawnDelay: 5000 })).toThrow(ScriptDeath);
      expect(jest.getTimerCount()).toBe(1);

      expect(nsHome.cloud.renameServer("pserv-del-old", "pserv-del-new")).toBe(true);
      expect(nsHome.cloud.deleteServer("pserv-del-new")).toBe(true);
      expect(jest.getTimerCount()).toBe(0);

      // Re-purchasing pserv-del-old must NOT trigger a leaked spawn when timer delay elapses
      expect(nsHome.cloud.purchaseServer("pserv-del-old", 16)).toBe("pserv-del-old");
      const recreatedDelOld = GetServerOrThrow("pserv-del-old");
      writeScriptOnServer(recreatedDelOld, "child.js");

      jest.advanceTimersByTime(6000);
      expect(recreatedDelOld.isRunning(childPath)).toBe(false);
    } finally {
      cancelAllPendingSpawns();
      killAllScripts();
      jest.clearAllTimers();
      jest.useRealTimers();
    }
  });
});
