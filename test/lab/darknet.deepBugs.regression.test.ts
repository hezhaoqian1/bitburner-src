import { CompletedProgramName } from "@enums";
import type { Result } from "@nsdefs";
import { Player } from "@player";
import { clearDarknet, populateDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import {
  deleteDarknetServer,
  moveDarknetServer,
  validateDarknetNetwork,
} from "../../src/DarkNet/controllers/NetworkMovement";
import {
  encodeNumberInBaseN,
  generateSimpleArithmeticExpression,
  getDivisibilityTestConfig,
  getNoPasswordConfig,
  parseSimpleArithmeticExpression,
  serverFactory,
} from "../../src/DarkNet/controllers/ServerGenerator";
import { checkPassword } from "../../src/DarkNet/effects/authentication";
import { getCCTReward } from "../../src/DarkNet/effects/cacheFiles";
import {
  calculatePasswordAttemptChaGain,
  cctCooldownReached,
  chargeServerMigration,
  getDarkscapeNavigator,
} from "../../src/DarkNet/effects/effects";
import { generateMaze, getLabMaze, getLabyrinthDetails, getPositionInLab } from "../../src/DarkNet/effects/labyrinth";
import { ModelIds, ResponseCodeEnum } from "../../src/DarkNet/Enums";
import { cleanUpLabyrinthLocations } from "../../src/DarkNet/models/DarknetState";
import {
  DarknetState,
  getMigrationProgress,
  getServerState,
  prestigeDarknetState,
  setMigrationProgress,
  storeDarknetCycles,
} from "../../src/DarkNet/models/DarknetStateStore";
import { getServerLogs, populateServerLogsWithNoise } from "../../src/DarkNet/models/packetSniffing";
import { getDarknetServerOrThrow } from "../../src/DarkNet/utils/darknetServerUtils";
import { helpers } from "../../src/Netscript/NetscriptHelpers";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { NetscriptPorts } from "../../src/NetscriptPort";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import {
  AddToAllServers,
  connectServers,
  DeleteServer,
  disconnectServers,
  GetServer,
} from "../../src/Server/AllServers";
import { DarknetServer } from "../../src/Server/DarknetServer";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import * as ExceptionAlert from "../../src/utils/helpers/exceptionAlert";
import {
  fixDoImportIssue,
  getFirstDarknetServerAdjacentToDarkWeb,
  getWorkerScriptAndNS,
  initGameEnvironment,
  setupBasicTestingEnvironment,
} from "../jest/Utilities";

fixDoImportIssue();

describe("Darknet Track C — Deep Real-Bug Regression Suite (RED -> GREEN)", () => {
  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    setupBasicTestingEnvironment();
    prestigeDarknetState(true);
    Player.sourceFiles.set(15, 1);
    getDarkscapeNavigator();
    Player.getHomeComputer().programs.push(CompletedProgramName.formulas);
    Player.mults.charisma = 1e6;
    Player.gainCharismaExp(1e100);
  });

  afterEach(() => {
    prestigeWorkerScripts();
    workerScripts.clear();
    cancelAllPendingSpawns();
    NetscriptPorts.clear();
    if (GetServer(Player.currentServer) !== null) {
      clearDarknet();
    }
    prestigeDarknetState(true);
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test("Bug C1: ModelIds.divisibilityTest rejects 0, whitespace, and non-finite divisors instead of returning true", () => {
    const server = serverFactory(getDivisibilityTestConfig, 5, 0, 0);
    server.password = "12";

    // Valid divisors still work accurately
    const validDiv = checkPassword(server, "3", -1);
    expect(validDiv.code).toStrictEqual(ResponseCodeEnum.AuthFailure);
    expect(validDiv.data).toStrictEqual("true");

    const invalidDiv = checkPassword(server, "5", -1);
    expect(invalidDiv.code).toStrictEqual(ResponseCodeEnum.AuthFailure);
    expect(invalidDiv.data).toStrictEqual("false");

    // Zero, whitespace, and Infinity MUST NEVER claim divisibility
    for (const badInput of ["0", "   ", "\t", "Infinity", "-Infinity", "NaN"]) {
      const res = checkPassword(server, badInput, -1);
      expect(res.code).toStrictEqual(ResponseCodeEnum.AuthFailure);
      expect(res.data).toStrictEqual("false");
      expect(res.message).toContain("not divisible");
    }
  });

  test("Bug C2: getCCTReward updates DarknetState.lastCctRewardTime so the 10-minute CCT cooldown is enforced", () => {
    const host = getFirstDarknetServerAdjacentToDarkWeb();
    const server = getDarknetServerOrThrow(host);
    server.difficulty = 20;
    DarknetState.lastCctRewardTime = new Date(0);
    expect(cctCooldownReached()).toStrictEqual(true);

    jest.spyOn(Math, "random").mockReturnValue(0.65);

    const first = getCCTReward(20, server);
    expect(first.contractFilePaths?.length ?? 0).toBeGreaterThanOrEqual(1);
    expect(DarknetState.lastCctRewardTime.getTime()).toBeGreaterThan(0);
    expect(cctCooldownReached()).toStrictEqual(false);

    // Immediate second call during cooldown must fall back to money instead of spawning unlimited contracts
    const second = getCCTReward(20, server);
    expect(second.contractFilePaths).toBeUndefined();
    expect(second.money ?? 0).toBeGreaterThan(0);
  });

  test("Bug C3: deleteDarknetServer and moveDarknetServer never clobber another server occupying the same grid coordinates", () => {
    const occupant = getDarknetServerOrThrow(getFirstDarknetServerAdjacentToDarkWeb());
    const occDepth = occupant.depth;
    const occOffset = occupant.leftOffset;
    expect(DarknetState.Network[occDepth][occOffset]).toBe(occupant);

    // Create two unplaced/colliding servers whose (depth, leftOffset) match occupant's grid cell
    const collidingA = serverFactory(getNoPasswordConfig, 1, occDepth, occOffset);
    const collidingB = serverFactory(getNoPasswordConfig, 1, occDepth, occOffset);

    // Deleting collidingA MUST NOT clear occupant from DarknetState.Network[occDepth][occOffset]
    deleteDarknetServer(collidingA, true);
    expect(DarknetState.Network[occDepth][occOffset]).toBe(occupant);

    // Moving collidingB MUST NOT clear occupant from DarknetState.Network[occDepth][occOffset]
    const moved = moveDarknetServer(collidingB);
    expect(moved).toStrictEqual(true);
    expect(DarknetState.Network[occDepth][occOffset]).toBe(occupant);
    expect(DarknetState.Network[collidingB.depth][collidingB.leftOffset]).toBe(collidingB);

    const alertSpy = jest.spyOn(ExceptionAlert, "exceptionAlert").mockImplementation(() => {});
    try {
      validateDarknetNetwork();
      expect(alertSpy).not.toHaveBeenCalled();
    } finally {
      alertSpy.mockRestore();
    }
  });

  test("Bug C4: packetSniffing guards zero/NaN logTrafficInterval, island undefined neighbor leak, and NaN/Infinity logLines", () => {
    const server = getDarknetServerOrThrow(getFirstDarknetServerAdjacentToDarkWeb());
    const state = getServerState(server.hostname);

    // 1. Zero or NaN logTrafficInterval must never poison lastLogTime to Invalid Date
    state.lastLogTime = new Date(Date.now() - 5000);
    const prevTimestamp = state.lastLogTime.getTime();
    server.logTrafficInterval = 0;
    populateServerLogsWithNoise(server);
    expect(Number.isNaN(state.lastLogTime.getTime())).toStrictEqual(false);
    expect(state.lastLogTime.getTime()).toStrictEqual(prevTimestamp);

    server.logTrafficInterval = Number.NaN;
    populateServerLogsWithNoise(server);
    expect(Number.isNaN(state.lastLogTime.getTime())).toStrictEqual(false);

    // 2. Island server (0 neighbors) must never log "undefined" in transaction noise
    server.logTrafficInterval = 1;
    server.serversOnNetwork = [];
    state.lastLogTime = undefined;
    // Math.random calls in getLogNoise: 0.5 (>=0.2), 0.5 (>=0.05/(diff+1)), 0.01 (<0.05 transaction branch)
    const randSpy = jest.spyOn(Math, "random").mockReturnValueOnce(0.5).mockReturnValueOnce(0.5).mockReturnValue(0.01);
    try {
      populateServerLogsWithNoise(server);
    } finally {
      randSpy.mockRestore();
    }
    for (const entry of state.serverLogs) {
      if (typeof entry.message === "string") {
        expect(entry.message).not.toContain("undefined");
      }
    }

    // 3. getServerLogs must reject NaN and Infinity instead of bypassing validation or wiping all logs
    server.logTrafficInterval = -1;
    state.serverLogs.length = 0;
    state.serverLogs.push({ pid: -1, message: "keep-1" }, { pid: -1, message: "keep-2" });
    expect(() => getServerLogs(server, Number.NaN)).toThrow("logLines must be non-negative");
    expect(() => getServerLogs(server, Number.POSITIVE_INFINITY)).toThrow("logLines must be non-negative");
    expect(() => getServerLogs(server, Number.NEGATIVE_INFINITY)).toThrow("logLines must be non-negative");
    expect(state.serverLogs.length).toStrictEqual(2);
  });

  test("Bug C5: generateMaze handles small heights (< 5) without crashing and cleanUpLabyrinthLocations handles undefined/invalid entries without throwing", () => {
    // 1. Small heights with width >= 5 must not throw TypeError, and starting cell [1][1] must always be open PATH
    for (const [w, h] of [
      [10, 1],
      [10, 2],
      [10, 3],
      [10, 4],
      [3, 3],
      [2, 2],
      [Number.NaN, 10],
    ] as const) {
      const maze = generateMaze(w, h);
      expect(maze.length).toBeGreaterThanOrEqual(3);
      expect(maze[0].length).toBeGreaterThanOrEqual(3);
      expect(maze[1][1]).toStrictEqual(" ");
      for (const row of maze) {
        expect(row.length).toStrictEqual(maze[0].length);
      }
    }

    // 2. Undefined or non-numeric entries in DarknetState.labLocations must be cleaned up instead of crashing UI
    DarknetState.labLocations[999991] = undefined;
    (DarknetState.labLocations as Record<string, unknown>)["not-a-pid"] = [1, 1];
    expect(() => cleanUpLabyrinthLocations()).not.toThrow();
    expect(Object.hasOwn(DarknetState.labLocations, 999991)).toStrictEqual(false);
    expect(Object.hasOwn(DarknetState.labLocations, "not-a-pid")).toStrictEqual(false);
  });

  test("Bug C6: clearDarknet force-deletes immutable Labyrinth & resets labyrinth state; storeDarknetCycles rejects NaN/Infinity/negative", () => {
    const lab = getLabyrinthDetails().lab;
    if (!lab) {
      throw new Error("Expected active Labyrinth server");
    }
    // Make lab immutable (open in UI + stasis link) and populate maze/endpoint/locations
    DarknetState.openServer = lab;
    lab.hasStasisLink = true;
    getLabMaze();
    getPositionInLab(-1);
    expect(DarknetState.labyrinth).not.toBeNull();
    expect(DarknetState.labEndpoint).not.toBeNull();
    expect(DarknetState.labLocations[-1]).toBeDefined();

    clearDarknet();
    expect(GetServer(lab.hostname)).toBeNull();
    expect(DarknetState.labyrinth).toBeNull();
    expect(DarknetState.labEndpoint).toBeNull();
    expect(DarknetState.labLocations).toStrictEqual({});

    // Re-populate cleanly after clearDarknet
    populateDarknet();
    expect(getLabyrinthDetails().lab).not.toBeNull();

    // storeDarknetCycles must ignore NaN / Infinity / negative values and recover from poisoned state
    DarknetState.storedCycles = 10;
    DarknetState.cyclesSinceLastMutation = 5;
    storeDarknetCycles(Number.NaN);
    storeDarknetCycles(Number.POSITIVE_INFINITY);
    storeDarknetCycles(-500);
    expect(DarknetState.storedCycles).toStrictEqual(10);
    expect(DarknetState.cyclesSinceLastMutation).toStrictEqual(5);

    DarknetState.storedCycles = Number.NaN;
    DarknetState.cyclesSinceLastMutation = Number.NaN;
    storeDarknetCycles(7);
    expect(DarknetState.storedCycles).toStrictEqual(7);
    expect(DarknetState.cyclesSinceLastMutation).toStrictEqual(7);
  });

  test("Bug C7: calculatePasswordAttemptChaGain & chargeServerMigration guard NaN/negative inputs; setStasisLink is idempotent at limit and logs updated count", async () => {
    const host = getFirstDarknetServerAdjacentToDarkWeb();
    const server = getDarknetServerOrThrow(host);
    server.difficulty = 5;

    // 1. calculatePasswordAttemptChaGain never returns NaN, Infinity, or negative
    expect(calculatePasswordAttemptChaGain(server, Number.NaN, true)).toStrictEqual(0);
    expect(calculatePasswordAttemptChaGain(server, -10, true)).toStrictEqual(0);
    expect(calculatePasswordAttemptChaGain(server, Number.POSITIVE_INFINITY, true)).toStrictEqual(0);
    server.difficulty = Number.NaN;
    expect(calculatePasswordAttemptChaGain(server, 1, true)).toBeGreaterThanOrEqual(0);
    expect(Number.isFinite(calculatePasswordAttemptChaGain(server, 1, true))).toStrictEqual(true);
    server.difficulty = 5;

    // 2. chargeServerMigration recovers from NaN progress and never passes NaN/negative XP
    const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const savedCha = Player.skills.charisma;
    try {
      Player.skills.charisma = 100;
      setMigrationProgress(server.hostname, Number.NaN);
      const nanThreadsRes = chargeServerMigration(server, Number.NaN);
      expect(nanThreadsRes.xpGained).toStrictEqual(0);
      expect(Number.isFinite(nanThreadsRes.newCharge)).toStrictEqual(true);

      setMigrationProgress(server.hostname, Number.NaN);
      Player.skills.charisma = 100;
      const validRes = chargeServerMigration(server, 1);
      expect(validRes.newCharge).toBeGreaterThan(0);
      expect(validRes.newCharge).toBeLessThan(1);
      expect(getMigrationProgress(server.hostname)).toBeCloseTo(validRes.newCharge, 12);
      expect(consoleErrorSpy).not.toHaveBeenCalled();
    } finally {
      Player.skills.charisma = savedCha;
      consoleErrorSpy.mockRestore();
    }

    // 3. setStasisLink logs updated count (1/1, not stale 0/1) and succeeds idempotently when re-applied at limit
    const { ws, ns } = getWorkerScriptAndNS(host);
    server.runScript(ws.scriptRef);
    workerScripts.set(ws.pid, ws);
    const delaySpy = jest.spyOn(helpers, "netscriptDelay").mockResolvedValue(undefined);
    try {
      const firstLink = await ns.dnet.setStasisLink(true);
      expect(firstLink.success).toStrictEqual(true);
      expect(server.hasStasisLink).toStrictEqual(true);
      expect(ws.scriptRef.logs.some((line) => typeof line === "string" && line.includes("(1/1 links in use)"))).toBe(
        true,
      );

      // Re-applying setStasisLink(true) on the ALREADY linked server at 1/1 limit must succeed idempotently
      const repeatLink = await ns.dnet.setStasisLink(true);
      expect(repeatLink.success).toStrictEqual(true);
      expect(repeatLink.code).toStrictEqual(ResponseCodeEnum.Success);
    } finally {
      delaySpy.mockRestore();
    }
  });

  test("Bug C8: heartbleed reads post-delay server instance, labreport/labradar re-verify connection post-delay, and encodeNumberInBaseN handles zero & invalid bases", async () => {
    // 1. heartbleed uses refreshed post-delay server when hostname is replaced during delay
    const host = getFirstDarknetServerAdjacentToDarkWeb();
    const origServer = getDarknetServerOrThrow(host);
    origServer.logTrafficInterval = -1;
    const origState = getServerState(origServer.hostname);
    origState.serverLogs.length = 0;
    origState.serverLogs.push({ pid: -1, message: "STALE_DEAD_LOG" });

    const { ws: dwWs, ns: dwNs } = getWorkerScriptAndNS(SpecialServers.DarkWeb);
    GetServer(SpecialServers.DarkWeb)?.runScript(dwWs.scriptRef);
    workerScripts.set(dwWs.pid, dwWs);

    const delaySpy = jest.spyOn(helpers, "netscriptDelay").mockImplementation(() => {
      // Simulate server going offline and a fresh DarknetServer reusing the same hostname during delay
      const origHostname = origServer.hostname;
      const origIp = origServer.ip;
      const origNeighbors = [...origServer.serversOnNetwork];
      DeleteServer(origHostname);
      const replacement = new DarknetServer({
        hostname: origHostname,
        ip: origIp,
        maxRam: 32,
        password: "new-password",
        modelId: ModelIds.NoPassword,
        staticPasswordHint: "fresh",
        passwordHintData: "",
        difficulty: 1,
        depth: origServer.depth,
        leftOffset: origServer.leftOffset,
        hasStasisLink: false,
        blockedRam: 0,
        logTrafficInterval: -1,
        requiredCharismaSkill: 1,
        isStationary: false,
      });
      replacement.serversOnNetwork = origNeighbors;
      AddToAllServers(replacement);
      const darkweb = GetServer(SpecialServers.DarkWeb);
      if (darkweb) {
        connectServers(darkweb, replacement);
      }
      // Poison original object's hostname so reading the stale instance would return wrong state
      origServer.hostname = "stale-replaced-host";
      const staleState = getServerState("stale-replaced-host");
      staleState.serverLogs.length = 0;
      staleState.serverLogs.push({ pid: -1, message: "STALE_OBJECT_LEAK" });
      const freshState = getServerState(replacement.hostname);
      freshState.serverLogs.length = 0;
      freshState.serverLogs.push({ pid: -1, message: "FRESH_POST_DELAY_LOG" });
      return Promise.resolve();
    });
    try {
      const hbRes = await dwNs.dnet.heartbleed(host, { logsToCapture: 1, peek: true });
      expect(hbRes.success).toStrictEqual(true);
      expect(hbRes.logs).toStrictEqual(["FRESH_POST_DELAY_LOG"]);
    } finally {
      delaySpy.mockRestore();
    }

    // 2. labreport & labradar re-verify connection to labyrinth after async netscriptDelay
    const lab = getLabyrinthDetails().lab;
    if (!lab) {
      throw new Error("Expected active Labyrinth server");
    }
    const runnerHost = getFirstDarknetServerAdjacentToDarkWeb();
    const runnerServer = getDarknetServerOrThrow(runnerHost);
    connectServers(runnerServer, lab);
    const { ws: labWs, ns: labNs } = getWorkerScriptAndNS(runnerHost);
    runnerServer.runScript(labWs.scriptRef);
    workerScripts.set(labWs.pid, labWs);

    const disconnectOnDelay = jest.spyOn(helpers, "netscriptDelay").mockImplementation(() => {
      disconnectServers(runnerServer, lab);
      return Promise.resolve();
    });
    try {
      const reportRes = (await labNs.dnet.labreport()) as Result;
      expect(reportRes.success).toStrictEqual(false);
      expect(reportRes.message).toStrictEqual("You feel disconnected...");

      connectServers(runnerServer, lab);
      const radarRes = (await labNs.dnet.labradar()) as Result;
      expect(radarRes.success).toStrictEqual(false);
      expect(radarRes.message).toStrictEqual("You feel disconnected...");
    } finally {
      disconnectOnDelay.mockRestore();
    }

    // 3. encodeNumberInBaseN handles 0 cleanly and rejects invalid / out-of-range bases instead of looping or returning "undefined"
    expect(encodeNumberInBaseN(0, 16)).toStrictEqual("0");
    expect(() => encodeNumberInBaseN(39, 40)).toThrow("Invalid base");
    expect(() => encodeNumberInBaseN(10, 1)).toThrow("Invalid base");
    expect(() => encodeNumberInBaseN(10, 0.5)).toThrow("Invalid base");
    expect(() => encodeNumberInBaseN(10, Number.NaN)).toThrow("Invalid base");

    // 4. generateSimpleArithmeticExpression never accepts Infinity / NaN expressions
    // Deterministic per-attempt cycle (160 operators => 480 loop rolls + 1 trailing operand = 481 rolls/attempt):
    // operand (0.99 -> 98), operator (0.6 -> "*"), paren-skip (0.99 >= 640/690)
    let callIdx = 0;
    const overflowRandSpy = jest.spyOn(Math, "random").mockImplementation(() => {
      const pos = callIdx++ % 481;
      return pos < 480 && pos % 3 === 1 ? 0.6 : 0.99;
    });
    try {
      const expr = generateSimpleArithmeticExpression(640);
      const evaluated = parseSimpleArithmeticExpression(expr);
      expect(Number.isFinite(evaluated)).toStrictEqual(true);
    } finally {
      overflowRandSpy.mockRestore();
    }
  });
});
