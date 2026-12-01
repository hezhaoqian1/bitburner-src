import { FactionName, GoOpponent } from "@enums";
import { Player } from "@player";
import { BladeburnerPromise } from "../../src/Bladeburner/Bladeburner";
import { CorporationPromise } from "../../src/Corporation/Corporation";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { deleteDarknetServer } from "../../src/DarkNet/controllers/NetworkMovement";
import { getDarkscapeNavigator } from "../../src/DarkNet/effects/effects";
import { getLabyrinthServerNames } from "../../src/DarkNet/effects/labyrinth";
import {
  DarknetState,
  getServerState,
  prestigeDarknetState,
  setMigrationProgress,
  triggerNextUpdate,
} from "../../src/DarkNet/models/DarknetStateStore";
import { getAllMovableDarknetServers } from "../../src/DarkNet/utils/darknetNetworkUtils";
import { AllGangs, getClashWinChance, resetGangs } from "../../src/Gang/AllGangs";
import { GangPromise } from "../../src/Gang/Gang";
import { resetGoPromises } from "../../src/Go/boardAnalysis/goAI";
import { killWorkerScript } from "../../src/Netscript/killWorkerScript";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { ScriptDeath } from "../../src/Netscript/ScriptDeath";
import { cancellableWorkerPromise } from "../../src/Netscript/WorkerPromise";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { NetscriptPorts } from "../../src/NetscriptPort";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { GetServer } from "../../src/Server/AllServers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { StockMarketPromise } from "../../src/StockMarket/StockMarket";
import {
  fixDoImportIssue,
  getWorkerScriptAndNS,
  initGameEnvironment,
  setupBasicTestingEnvironment,
} from "../jest/Utilities";

fixDoImportIssue();

type SettlementOutcome =
  | { settled: true; status: "resolved"; value: unknown }
  | { settled: true; status: "rejected"; reason: unknown }
  | { settled: false };

async function observeSettlement(promise: Promise<unknown>): Promise<SettlementOutcome> {
  let state: SettlementOutcome = { settled: false };
  promise.then(
    (value) => {
      state = { settled: true, status: "resolved", value };
    },
    (reason: unknown) => {
      state = { settled: true, status: "rejected", reason };
    },
  );
  for (let i = 0; i < 6; i++) {
    await Promise.resolve();
  }
  return state;
}

function createRegisteredWorker(hostname: string = SpecialServers.Home) {
  const { ws, ns } = getWorkerScriptAndNS(hostname);
  GetServer(hostname)?.runScript(ws.scriptRef);
  workerScripts.set(ws.pid, ws);
  return { ws, ns };
}

describe("Audit Wave R2 (Findings 3.1, 3.2, 2.3) — Force-Kill Promise Cancellation, Darknet PID/Server Cleanup & Gang Clash Guards", () => {
  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    setupBasicTestingEnvironment();
    prestigeWorkerScripts();
    workerScripts.clear();
    prestigeDarknetState(true);
    resetGangs();

    Player.sourceFiles.set(3, 3);
    Player.sourceFiles.set(7, 3);
    Player.sourceFiles.set(14, 3);
    Player.sourceFiles.set(15, 1);
    Player.hasTixApiAccess = true;
    getDarkscapeNavigator();
    Player.startGang(FactionName.SlumSnakes, false);
    Player.startCorporation("TestCorp", false);
    Player.startBladeburner();

    StockMarketPromise.promise = null;
    StockMarketPromise.resolve = null;
    GangPromise.promise = null;
    GangPromise.resolve = null;
    CorporationPromise.promise = null;
    CorporationPromise.resolve = null;
    BladeburnerPromise.promise = null;
    BladeburnerPromise.resolve = null;
  });

  afterEach(() => {
    prestigeWorkerScripts();
    workerScripts.clear();
    cancelAllPendingSpawns();
    NetscriptPorts.clear();

    StockMarketPromise.promise = null;
    StockMarketPromise.resolve = null;
    GangPromise.promise = null;
    GangPromise.resolve = null;
    CorporationPromise.promise = null;
    CorporationPromise.resolve = null;
    BladeburnerPromise.promise = null;
    BladeburnerPromise.resolve = null;

    resetGoPromises();
    resetGangs();
    Player.gang = null;
    Player.corporation = null;
    Player.bladeburner = null;

    for (const labName of getLabyrinthServerNames()) {
      const labServer = GetServer(labName);
      if (labServer && !labServer.maxRam) {
        labServer.maxRam = 128;
      }
    }
    const darkwebServer = GetServer(SpecialServers.DarkWeb);
    if (darkwebServer) {
      darkwebServer.hasAdminRights = true;
      if (!darkwebServer.maxRam) {
        darkwebServer.maxRam = 16;
      }
    }
    if (GetServer(Player.currentServer) !== null) {
      clearDarknet();
    }
    prestigeDarknetState(true);
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  describe("Bug 3.1 [P0] — Uncancellable global promises on force-kill & stale Darknet nextMutation across prestige", () => {
    test("killing a worker awaiting ns.dnet.nextMutation() rejects immediately with ScriptDeath while surviving waiters still resolve", async () => {
      const { ws: wsA, ns: nsA } = createRegisteredWorker(SpecialServers.Home);
      const { ws: wsB, ns: nsB } = createRegisteredWorker(SpecialServers.Home);

      const pA = nsA.dnet.nextMutation();
      const pB = nsB.dnet.nextMutation();

      killWorkerScript(wsA);
      const outcomeA = await observeSettlement(pA);
      expect(outcomeA.settled).toStrictEqual(true);
      if (outcomeA.settled && outcomeA.status === "rejected") {
        expect(outcomeA.reason).toBeInstanceOf(ScriptDeath);
      } else {
        throw new Error(`Expected ScriptDeath rejection for killed waiter A, got ${JSON.stringify(outcomeA)}`);
      }
      expect(wsA.activeTimers?.size ?? 0).toStrictEqual(0);

      // Surviving waiter B remains pending until mutation triggers, then resolves and cleans up its hook
      expect((await observeSettlement(pB)).settled).toStrictEqual(false);
      triggerNextUpdate();
      const outcomeB = await observeSettlement(pB);
      expect(outcomeB).toStrictEqual({ settled: true, status: "resolved", value: undefined });
      expect(wsB.activeTimers?.size ?? 0).toStrictEqual(0);
    });

    test("killing a worker awaiting ns.stock.nextUpdate(), ns.gang.nextUpdate(), ns.corporation.nextUpdate(), or ns.bladeburner.nextUpdate() rejects immediately with ScriptDeath and isolates surviving waiters", async () => {
      const scenarios: Array<{
        name: string;
        wait: (ns: ReturnType<typeof getWorkerScriptAndNS>["ns"]) => Promise<unknown>;
        resolveGlobal: () => void;
        expectedValue: unknown;
      }> = [
        {
          name: "stock.nextUpdate",
          wait: (ns) => ns.stock.nextUpdate(),
          resolveGlobal: () => {
            const res = StockMarketPromise.resolve;
            StockMarketPromise.promise = null;
            StockMarketPromise.resolve = null;
            res?.(6000);
          },
          expectedValue: 6000,
        },
        {
          name: "gang.nextUpdate",
          wait: (ns) => ns.gang.nextUpdate(),
          resolveGlobal: () => {
            const res = GangPromise.resolve;
            GangPromise.promise = null;
            GangPromise.resolve = null;
            res?.(2000);
          },
          expectedValue: 2000,
        },
        {
          name: "corporation.nextUpdate",
          wait: (ns) => ns.corporation.nextUpdate(),
          resolveGlobal: () => {
            const res = CorporationPromise.resolve;
            CorporationPromise.promise = null;
            CorporationPromise.resolve = null;
            res?.("SALE");
          },
          expectedValue: "SALE",
        },
        {
          name: "bladeburner.nextUpdate",
          wait: (ns) => ns.bladeburner.nextUpdate(),
          resolveGlobal: () => {
            const res = BladeburnerPromise.resolve;
            BladeburnerPromise.promise = null;
            BladeburnerPromise.resolve = null;
            res?.(1000);
          },
          expectedValue: 1000,
        },
      ];

      for (const scenario of scenarios) {
        const { ws: wsA, ns: nsA } = createRegisteredWorker(SpecialServers.Home);
        const { ws: wsB, ns: nsB } = createRegisteredWorker(SpecialServers.Home);

        const pA = scenario.wait(nsA);
        const pB = scenario.wait(nsB);

        killWorkerScript(wsA);
        const outcomeA = await observeSettlement(pA);
        expect(outcomeA.settled).toStrictEqual(true);
        if (outcomeA.settled && outcomeA.status === "rejected") {
          expect(outcomeA.reason).toBeInstanceOf(ScriptDeath);
        } else {
          throw new Error(`${scenario.name}: expected ScriptDeath rejection, got ${JSON.stringify(outcomeA)}`);
        }
        expect(wsA.activeTimers?.size ?? 0).toStrictEqual(0);

        // Surviving worker B stays pending, resolves on global tick, and removes its cancel hook
        expect((await observeSettlement(pB)).settled).toStrictEqual(false);
        scenario.resolveGlobal();
        const outcomeB = await observeSettlement(pB);
        expect(outcomeB).toStrictEqual({ settled: true, status: "resolved", value: scenario.expectedValue });
        expect(wsB.activeTimers?.size ?? 0).toStrictEqual(0);

        // Pre-killed worker fails immediately with ScriptDeath (NS wrapper throws & cancellableWorkerPromise rejects) without leaking timers
        expect(() => scenario.wait(nsA)).toThrow(ScriptDeath);
        const deadWrappedOutcome = await observeSettlement(cancellableWorkerPromise(wsA, new Promise(() => {})));
        expect(deadWrappedOutcome.settled).toStrictEqual(true);
        if (deadWrappedOutcome.settled && deadWrappedOutcome.status === "rejected") {
          expect(deadWrappedOutcome.reason).toBeInstanceOf(ScriptDeath);
        } else {
          throw new Error(`${scenario.name}: expected pre-killed cancellableWorkerPromise ScriptDeath`);
        }
        expect(wsA.activeTimers?.size ?? 0).toStrictEqual(0);

        killWorkerScript(wsB);
      }
    });

    test("killing a worker awaiting IPvGO makeMove, passTurn, opponentNextTurn, or cheat rejects immediately with ScriptDeath and never logs post-kill", async () => {
      const { ws: wsSetup, ns: nsSetup } = createRegisteredWorker(SpecialServers.Home);

      const findFirstEmptyNode = (board: string[]): [number, number] => {
        for (let x = 0; x < board.length; x++) {
          for (let y = 0; y < board[x].length; y++) {
            if (board[x][y] === ".") return [x, y];
          }
        }
        throw new Error("Expected at least one online empty node on freshly reset Go board");
      };

      // 1. makeMove (2-player No AI mode waits indefinitely for white)
      nsSetup.go.resetBoardState(GoOpponent.none, 5);
      const [moveX, moveY] = findFirstEmptyNode(nsSetup.go.getBoardState());
      const { ws: wsMove, ns: nsMove } = createRegisteredWorker(SpecialServers.Home);
      const movePromise = nsMove.go.makeMove(moveX, moveY);
      killWorkerScript(wsMove);
      const moveOutcome = await observeSettlement(movePromise);
      expect(moveOutcome.settled).toStrictEqual(true);
      if (moveOutcome.settled && moveOutcome.status === "rejected") {
        expect(moveOutcome.reason).toBeInstanceOf(ScriptDeath);
      } else {
        throw new Error(`makeMove: expected ScriptDeath, got ${JSON.stringify(moveOutcome)}`);
      }
      expect(wsMove.activeTimers?.size ?? 0).toStrictEqual(0);

      // 2. passTurn
      nsSetup.go.resetBoardState(GoOpponent.none, 5);
      const { ws: wsPass, ns: nsPass } = createRegisteredWorker(SpecialServers.Home);
      const passPromise = nsPass.go.passTurn();
      killWorkerScript(wsPass);
      const passOutcome = await observeSettlement(passPromise);
      expect(passOutcome.settled).toStrictEqual(true);
      if (passOutcome.settled && passOutcome.status === "rejected") {
        expect(passOutcome.reason).toBeInstanceOf(ScriptDeath);
      } else {
        throw new Error(`passTurn: expected ScriptDeath, got ${JSON.stringify(passOutcome)}`);
      }
      expect(wsPass.activeTimers?.size ?? 0).toStrictEqual(0);

      // 3. opponentNextTurn(true) — must reject with ScriptDeath AND must NOT log to dead worker when board resets
      nsSetup.go.resetBoardState(GoOpponent.none, 5);
      const { ws: wsOpp, ns: nsOpp } = createRegisteredWorker(SpecialServers.Home);
      const oppPromise = nsOpp.go.opponentNextTurn(true, false);
      const logSpy = jest.spyOn(wsOpp, "log");
      killWorkerScript(wsOpp);
      const oppOutcome = await observeSettlement(oppPromise);
      expect(oppOutcome.settled).toStrictEqual(true);
      if (oppOutcome.settled && oppOutcome.status === "rejected") {
        expect(oppOutcome.reason).toBeInstanceOf(ScriptDeath);
      } else {
        throw new Error(`opponentNextTurn: expected ScriptDeath, got ${JSON.stringify(oppOutcome)}`);
      }
      logSpy.mockClear();
      resetGoPromises();
      await Promise.resolve();
      await Promise.resolve();
      expect(logSpy).not.toHaveBeenCalled();

      // 4. cheat.destroyNode (uses determineCheatSuccess -> handleNextTurn)
      nsSetup.go.resetBoardState(GoOpponent.none, 5);
      const [cheatX, cheatY] = findFirstEmptyNode(nsSetup.go.getBoardState());
      const { ws: wsCheat, ns: nsCheat } = createRegisteredWorker(SpecialServers.Home);
      const cheatPromise = nsCheat.go.cheat.destroyNode(cheatX, cheatY);
      killWorkerScript(wsCheat);
      const cheatOutcome = await observeSettlement(cheatPromise);
      expect(cheatOutcome.settled).toStrictEqual(true);
      if (cheatOutcome.settled && cheatOutcome.status === "rejected") {
        expect(cheatOutcome.reason).toBeInstanceOf(ScriptDeath);
      } else {
        throw new Error(`cheat.destroyNode: expected ScriptDeath, got ${JSON.stringify(cheatOutcome)}`);
      }
      expect(wsCheat.activeTimers?.size ?? 0).toStrictEqual(0);

      killWorkerScript(wsSetup);
    });

    test("prestigeDarknetState replaces DarknetState.nextMutation without firing stale pre-prestige waiters", async () => {
      const stalePromise = DarknetState.nextMutation;
      prestigeDarknetState(true);
      const freshPromise = DarknetState.nextMutation;

      expect(freshPromise).not.toBe(stalePromise);

      triggerNextUpdate();
      expect(await observeSettlement(freshPromise)).toStrictEqual({
        settled: true,
        status: "resolved",
        value: undefined,
      });
      expect((await observeSettlement(stalePromise)).settled).toStrictEqual(false);
    });
  });

  describe("Bug 3.2 [P1] — Deleted-server & dead-PID leaks in DarknetState", () => {
    test("deleteDarknetServer deletes entries from DarknetState.serverState and DarknetState.migrationInductionServers", () => {
      const movable = getAllMovableDarknetServers();
      expect(movable.length).toBeGreaterThanOrEqual(1);
      const victim = movable[0];

      const state = getServerState(victim.hostname);
      state.authenticatedPIDs.push(999);
      state.serverLogs.push({ pid: 999, message: "test log" });
      setMigrationProgress(victim.hostname, 0.75);

      expect(DarknetState.serverState.has(victim.hostname)).toStrictEqual(true);
      expect(DarknetState.migrationInductionServers.has(victim.hostname)).toStrictEqual(true);

      deleteDarknetServer(victim, true);

      expect(DarknetState.serverState.has(victim.hostname)).toStrictEqual(false);
      expect(DarknetState.migrationInductionServers.has(victim.hostname)).toStrictEqual(false);
    });

    test("killing a worker script removes its PID from DarknetState.labLocations and every server's authenticatedPIDs while preserving other PIDs and manual mode (-1)", () => {
      const movable = getAllMovableDarknetServers();
      expect(movable.length).toBeGreaterThanOrEqual(2);
      const serverA = movable[0];
      const serverB = movable[1];

      const { ws: wsVictim } = createRegisteredWorker(SpecialServers.Home);
      const { ws: wsSurvivor } = createRegisteredWorker(SpecialServers.Home);

      DarknetState.labLocations[-1] = [1, 1];
      DarknetState.labLocations[wsVictim.pid] = [3, 3];
      DarknetState.labLocations[wsSurvivor.pid] = [5, 5];

      getServerState(serverA.hostname).authenticatedPIDs.push(wsVictim.pid, wsSurvivor.pid);
      getServerState(serverB.hostname).authenticatedPIDs.push(wsVictim.pid);

      killWorkerScript(wsVictim);

      expect(Object.hasOwn(DarknetState.labLocations, String(wsVictim.pid))).toStrictEqual(false);
      expect(DarknetState.labLocations[wsVictim.pid]).toBeUndefined();
      expect(DarknetState.labLocations[-1]).toStrictEqual([1, 1]);
      expect(DarknetState.labLocations[wsSurvivor.pid]).toStrictEqual([5, 5]);

      expect(getServerState(serverA.hostname).authenticatedPIDs).toStrictEqual([wsSurvivor.pid]);
      expect(getServerState(serverB.hostname).authenticatedPIDs).toStrictEqual([]);

      killWorkerScript(wsSurvivor);
    });
  });

  describe("Bug 2.3 [P1] — Gang clash win chance 0/0 NaN & Object.prototype key bypass", () => {
    test("getClashWinChance returns 0.5 instead of NaN when both gangs have 0 power, and rejects non-finite/negative powers cleanly", () => {
      AllGangs[FactionName.SlumSnakes].power = 0;
      AllGangs[FactionName.Tetrads].power = 0;
      expect(getClashWinChance(FactionName.SlumSnakes, FactionName.Tetrads)).toStrictEqual(0.5);

      AllGangs[FactionName.SlumSnakes].power = 20;
      AllGangs[FactionName.Tetrads].power = 0;
      expect(getClashWinChance(FactionName.SlumSnakes, FactionName.Tetrads)).toStrictEqual(1);

      AllGangs[FactionName.SlumSnakes].power = 0;
      AllGangs[FactionName.Tetrads].power = 20;
      expect(getClashWinChance(FactionName.SlumSnakes, FactionName.Tetrads)).toStrictEqual(0);

      AllGangs[FactionName.SlumSnakes].power = 10;
      AllGangs[FactionName.Tetrads].power = 30;
      expect(getClashWinChance(FactionName.SlumSnakes, FactionName.Tetrads)).toStrictEqual(0.25);

      AllGangs[FactionName.SlumSnakes].power = Number.NaN;
      AllGangs[FactionName.Tetrads].power = 10;
      expect(getClashWinChance(FactionName.SlumSnakes, FactionName.Tetrads)).toStrictEqual(0.5);
    });

    test("ns.gang.getChanceToWinClash throws Invalid gang on Object.prototype keys and returns 0.5 on 0/0 power", () => {
      const { ws, ns } = createRegisteredWorker(SpecialServers.Home);

      expect(() => ns.gang.getChanceToWinClash("toString")).toThrow("Invalid gang: toString");
      expect(() => ns.gang.getChanceToWinClash("constructor")).toThrow("Invalid gang: constructor");
      expect(() => ns.gang.getChanceToWinClash("valueOf")).toThrow("Invalid gang: valueOf");

      AllGangs[FactionName.SlumSnakes].power = 0;
      AllGangs[FactionName.Tetrads].power = 0;
      expect(ns.gang.getChanceToWinClash(FactionName.Tetrads)).toStrictEqual(0.5);

      killWorkerScript(ws);
    });
  });
});
