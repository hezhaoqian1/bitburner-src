import { CompletedProgramName } from "@enums";
import { Player } from "@player";
import { clearDarknet, initDarkwebServer, populateDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { parseSimpleArithmeticExpression } from "../../src/DarkNet/controllers/ServerGenerator";
import { getAuthResult } from "../../src/DarkNet/effects/authentication";
import { chargeServerMigration, getDarkscapeNavigator } from "../../src/DarkNet/effects/effects";
import { getLabyrinthDetails } from "../../src/DarkNet/effects/labyrinth";
import { freezeServer } from "../../src/DarkNet/api/DarknetNetscriptApi";
import { GenericResponseMessage, MAX_NET_DEPTH, NET_WIDTH, ResponseCodeEnum } from "../../src/DarkNet/Enums";
import {
  DarknetState,
  getDarknetTopologyRevision,
  getMigrationProgress,
  prestigeDarknetState,
  setMigrationProgress,
} from "../../src/DarkNet/models/DarknetStateStore";
import { getAllDarknetServers, getAllMovableDarknetServers } from "../../src/DarkNet/utils/darknetNetworkUtils";
import { getDarknetServerOrThrow } from "../../src/DarkNet/utils/darknetServerUtils";
import { helpers } from "../../src/Netscript/NetscriptHelpers";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { connectServers, GetServerOrThrow } from "../../src/Server/AllServers";
import { DarknetServer } from "../../src/Server/DarknetServer";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { formatNumber } from "../../src/ui/formatNumber";
import {
  fixDoImportIssue,
  getFirstDarknetServerAdjacentToDarkWeb,
  getWorkerScriptAndNS,
  initGameEnvironment,
  setupBasicTestingEnvironment,
} from "../jest/Utilities";

fixDoImportIssue();

describe("Wave Q17-B: Darknet NetworkGenerator, Arithmetic Parser, Migration Locking & Auth Parity (Q17-5..8)", () => {
  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    jest.useRealTimers();
    prestigeWorkerScripts();
    workerScripts.clear();
    cancelAllPendingSpawns();
    setupBasicTestingEnvironment();
    Player.sourceFiles.set(15, 1);
    Player.getHomeComputer().pushProgram(CompletedProgramName.darkscape);
    getDarkscapeNavigator();
    DarknetState.openServer = null;
    DarknetState.offlineServers = new Set();
    Player.currentServer = SpecialServers.Home;
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    DarknetState.openServer = null;
    Player.currentServer = SpecialServers.Home;
    clearDarknet();
    prestigeWorkerScripts();
    workerScripts.clear();
    cancelAllPendingSpawns();
    jest.restoreAllMocks();
  });

  test("Q17-5: populateDarknet guarantees >=5 servers on rows 0 and 1, and clearDarknet purges off-grid/post-prestige/stasis Darknet servers", () => {
    // Part A: populateDarknet must top up rows 0 and 1 to at least 5 non-null servers (not 5 - NET_WIDTH === -3 no-op)
    for (let trial = 0; trial < 5; trial++) {
      clearDarknet();
      populateDarknet();
      const row0Count = DarknetState.Network[0].filter((s) => s !== null).length;
      const row1Count = DarknetState.Network[1].filter((s) => s !== null).length;
      expect(row0Count).toBeGreaterThanOrEqual(5);
      expect(row1Count).toBeGreaterThanOrEqual(5);
    }

    // Part B: clearDarknet must remove stasis-linked AND off-grid Darknet servers remaining in AllServers after prestigeDarknetState(true)
    const movable = getAllMovableDarknetServers();
    expect(movable.length).toBeGreaterThan(2);
    movable[0].hasStasisLink = true;
    movable[1].isConnectedTo = true;
    DarknetState.openServer = movable[2];

    // Simulate prestigeDarknetState(true) nulling the 2D grid while DarknetServer instances remain in AllServers
    prestigeDarknetState(true);
    expect(getAllDarknetServers().filter((s) => s.hostname !== SpecialServers.DarkWeb).length).toBeGreaterThan(0);

    clearDarknet();

    const remainingNonDarkweb = getAllDarknetServers().filter((s) => s.hostname !== SpecialServers.DarkWeb);
    expect(remainingNonDarkweb).toHaveLength(0);
    for (let i = 0; i < MAX_NET_DEPTH; i++) {
      for (let j = 0; j < NET_WIDTH; j++) {
        expect(DarknetState.Network[i][j]).toBeNull();
      }
    }
    expect(GetServerOrThrow(SpecialServers.DarkWeb)).toBeInstanceOf(DarknetServer);
  });

  test("Q17-6: parseSimpleArithmeticExpression handles scientific notation and non-finite intermediates accurately", () => {
    // Small scientific-notation subexpression (previously mangled 1.084e-8 + 50 into 1.084)
    const smallExpr = "( 1 / 98 / 98 / 98 / 98 ) + 50";
    expect(parseSimpleArithmeticExpression(smallExpr)).toBeCloseTo(50 + 1 / 98 ** 4, 10);

    // Large scientific-notation subexpressions (previously mangled 8.007e+21 / 8.170e+19 into 8.007)
    const bigExpr =
      "( 98 * 98 * 98 * 98 * 98 * 98 * 98 * 98 * 98 * 98 * 98 ) / ( 98 * 98 * 98 * 98 * 98 * 98 * 98 * 98 * 98 * 98 )";
    expect(parseSimpleArithmeticExpression(bigExpr)).toBeCloseTo(98, 10);

    // Direct scientific-notation operands & subtraction with scientific exponent sign
    expect(parseSimpleArithmeticExpression("1.5e-8")).toBeCloseTo(1.5e-8, 15);
    expect(parseSimpleArithmeticExpression("1e-8 - 5")).toBeCloseTo(1e-8 - 5, 10);
    expect(parseSimpleArithmeticExpression("2e21 / 1e20 + 3")).toBeCloseTo(23, 10);

    // Non-finite intermediate results must stay non-finite (never silently parse a trailing finite number like 5)
    expect(parseSimpleArithmeticExpression("1 / 0 + 5")).toBe(Number.POSITIVE_INFINITY);
    expect(parseSimpleArithmeticExpression("( 1 / 0 ) + 5")).toBe(Number.POSITIVE_INFINITY);
    expect(Number.isNaN(parseSimpleArithmeticExpression("0 / 0 + 5"))).toBe(true);

    // Standard arithmetic control
    expect(parseSimpleArithmeticExpression("4 + 5 * ( 6 + 7 ) / 2")).toBeCloseTo(36.5, 10);
  });

  test("Q17-7: induceServerMigration rejects stasis-linked/frozen targets pre- and post-delay and preserves 100% progress when open/connected blocks move", async () => {
    initDarkwebServer();
    populateDarknet();
    const host = getFirstDarknetServerAdjacentToDarkWeb();
    const hostServer = getDarknetServerOrThrow(host);
    const target = getAllMovableDarknetServers().find((s) => s.hostname !== host && !s.isStationary && s.maxRam > 0);
    if (!target) {
      throw new Error("Expected a movable non-stationary DarknetServer target");
    }
    connectServers(hostServer, target);
    const savedRam = target.maxRam;

    const { ws, ns } = getWorkerScriptAndNS(host);
    hostServer.runScript(ws.scriptRef);
    workerScripts.set(ws.pid, ws);

    const logMessages: string[] = [];
    jest.spyOn(helpers, "log").mockImplementation((_ctx, msgFn) => {
      logMessages.push(msgFn());
    });

    // 1. Pre-delay stasis-linked target -> Forbidden, 0 progress charged
    target.hasStasisLink = true;
    setMigrationProgress(target.hostname, 0);
    const stasisPre = await ns.dnet.induceServerMigration(target.hostname);
    expect(stasisPre.success).toBe(false);
    expect(stasisPre.code).toBe(ResponseCodeEnum.Forbidden);
    expect(stasisPre.progress).toBe(0);
    expect(getMigrationProgress(target.hostname)).toBe(0);

    // 2. Pre-delay offline/zero-RAM target (isStationary = false) -> Forbidden, 0 progress charged
    target.hasStasisLink = false;
    target.isStationary = false;
    target.maxRam = 0;
    const zeroRamPre = await ns.dnet.induceServerMigration(target.hostname);
    expect(zeroRamPre.success).toBe(false);
    expect(zeroRamPre.code).toBe(ResponseCodeEnum.Forbidden);
    expect(zeroRamPre.progress).toBe(0);
    expect(getMigrationProgress(target.hostname)).toBe(0);

    // 2b. Fully frozen server (freezeServer sets maxRam = 0 and isStationary = true) -> throws stationary-target error cleanly
    target.maxRam = savedRam;
    freezeServer(target);
    expect(() => ns.dnet.induceServerMigration(target.hostname)).toThrow(/stationary server/i);
    expect(getMigrationProgress(target.hostname)).toBe(0);

    // 3. Post-delay stasis-link AND post-delay zero-RAM applied while migration is in flight -> Forbidden, 0 progress charged
    target.maxRam = savedRam;
    target.isStationary = false;
    target.hasStasisLink = false;
    let resolveDelay!: () => void;
    const delaySpy = jest.spyOn(helpers, "netscriptDelay").mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveDelay = resolve;
        }),
    );
    const postStasisPromise = ns.dnet.induceServerMigration(target.hostname);
    target.hasStasisLink = true;
    resolveDelay();
    const postStasis = await postStasisPromise;
    expect(postStasis.success).toBe(false);
    expect(postStasis.code).toBe(ResponseCodeEnum.Forbidden);
    expect(getMigrationProgress(target.hostname)).toBe(0);

    target.hasStasisLink = false;
    delaySpy.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveDelay = resolve;
        }),
    );
    const postZeroRamPromise = ns.dnet.induceServerMigration(target.hostname);
    target.maxRam = 0;
    resolveDelay();
    const postZeroRam = await postZeroRamPromise;
    expect(postZeroRam.success).toBe(false);
    expect(postZeroRam.code).toBe(ResponseCodeEnum.Forbidden);
    expect(getMigrationProgress(target.hostname)).toBe(0);

    // 4. Temporarily locked (openServer & isConnectedTo) at 100% charge -> chargeServerMigration does NOT wipe progress or emit spurious event
    delaySpy.mockRestore();
    Player.skills.charisma = 1000;
    target.hasStasisLink = false;
    target.isStationary = false;
    target.maxRam = savedRam;
    target.isConnectedTo = false;
    DarknetState.openServer = target;
    setMigrationProgress(target.hostname, 0.999);
    const revBeforeBlocked = getDarknetTopologyRevision();
    const depthBefore = target.depth;
    const offsetBefore = target.leftOffset;

    const blockedCharge = chargeServerMigration(target, 10);
    expect(blockedCharge.newCharge).toBe(1);
    expect(blockedCharge.migrated).toBe(false);
    expect(getMigrationProgress(target.hostname)).toBe(1);
    expect(getDarknetTopologyRevision()).toBe(revBeforeBlocked);
    expect(target.depth).toBe(depthBefore);
    expect(target.leftOffset).toBe(offsetBefore);

    // Via ns.dnet.induceServerMigration while target is openServer or isConnectedTo -> truthful blocked response, keeps progress === 1
    logMessages.length = 0;
    const nsBlockedOpen = await ns.dnet.induceServerMigration(target.hostname);
    expect(nsBlockedOpen.success).toBe(false);
    expect(nsBlockedOpen.code).toBe(ResponseCodeEnum.Forbidden);
    expect(nsBlockedOpen.progress).toBe(1);
    expect(getMigrationProgress(target.hostname)).toBe(1);
    expect(logMessages.some((m) => m.includes("has been migrated!"))).toBe(false);

    DarknetState.openServer = null;
    target.isConnectedTo = true;
    logMessages.length = 0;
    const nsBlockedConnected = await ns.dnet.induceServerMigration(target.hostname);
    expect(nsBlockedConnected.success).toBe(false);
    expect(nsBlockedConnected.code).toBe(ResponseCodeEnum.Forbidden);
    expect(nsBlockedConnected.progress).toBe(1);
    expect(getMigrationProgress(target.hostname)).toBe(1);
    expect(logMessages.some((m) => m.includes("has been migrated!"))).toBe(false);

    // 5. Once unlocked (openServer = null, isConnectedTo = false), next induceServerMigration succeeds, moves server, and resets progress to 0
    target.isConnectedTo = false;
    logMessages.length = 0;
    const nsMoved = await ns.dnet.induceServerMigration(target.hostname);
    expect(nsMoved.success).toBe(true);
    expect(nsMoved.code).toBe(ResponseCodeEnum.Success);
    expect(nsMoved.progress).toBe(1);
    expect(getMigrationProgress(target.hostname)).toBe(0);
    expect(logMessages.some((m) => m.includes(`${target.hostname} has been migrated!`))).toBe(true);
  });

  test("Q17-8: authenticate rejects Infinity additionalMsec, logs exact pre-flip first-breach XP, and preserves Labyrinth 451 NotEnoughCharisma", async () => {
    initDarkwebServer();
    populateDarknet();
    const targetHost = getFirstDarknetServerAdjacentToDarkWeb();
    const target = getDarknetServerOrThrow(targetHost);
    target.hasAdminRights = false;
    target.maxRam = 32;
    target.difficulty = 5;

    const { ws, ns } = getWorkerScriptAndNS(SpecialServers.DarkWeb);
    GetServerOrThrow(SpecialServers.DarkWeb).runScript(ws.scriptRef);
    workerScripts.set(ws.pid, ws);

    // 1. additionalMsec = Infinity must throw immediately instead of hanging forever
    expect(() => {
      const maybePromise = ns.dnet.authenticate(target.hostname, target.password, Number.POSITIVE_INFINITY);
      void maybePromise.catch(() => {});
    }).toThrow(/additionalMsec/i);

    // 2. First-breach authenticate must log exact pre-flip XP gained (not 1/50th post-flip value)
    jest.spyOn(Math, "random").mockReturnValue(0.99);
    jest.spyOn(helpers, "netscriptDelay").mockResolvedValue(undefined);
    const logMessages: string[] = [];
    jest.spyOn(helpers, "log").mockImplementation((_ctx, msgFn) => {
      logMessages.push(msgFn());
    });

    Player.skills.charisma = 1000;
    Player.exp.charisma = 1000;
    const chaExpBefore = Player.exp.charisma;

    const authRes = await ns.dnet.authenticate(target.hostname, target.password);
    const actualChaXpGained = Player.exp.charisma - chaExpBefore;

    expect(authRes.success).toBe(true);
    expect(authRes.code).toBe(ResponseCodeEnum.Success);
    expect(target.hasAdminRights).toBe(true);
    expect(actualChaXpGained).toBeGreaterThan(0);

    const expectedFormattedXp = formatNumber(actualChaXpGained, 1);
    expect(
      logMessages.some(
        (m) => m === `Authentication on ${target.hostname} succeeded. (Gained ${expectedFormattedXp} cha xp)`,
      ),
    ).toBe(true);

    // 3. Labyrinth low-charisma failure must propagate ResponseCodeEnum.NotEnoughCharisma (451) in both getAuthResult and ns.dnet.authenticate
    const lab = getLabyrinthDetails().lab;
    if (!lab) {
      throw new Error("Expected active Labyrinth DarknetServer");
    }
    lab.hasAdminRights = false;
    connectServers(GetServerOrThrow(SpecialServers.DarkWeb), lab);
    Player.skills.charisma = 1;
    Player.exp.charisma = 0;

    const directAuth = getAuthResult(lab, "go east", 1, 0, ws.pid, false);
    expect(directAuth.result.success).toBe(false);
    expect(directAuth.result.code).toBe(ResponseCodeEnum.NotEnoughCharisma);
    expect(directAuth.result.message).toBe(GenericResponseMessage.NotEnoughCharisma);

    const nsLabAuth = await ns.dnet.authenticate(lab.hostname, "go east");
    expect(nsLabAuth.success).toBe(false);
    expect(nsLabAuth.code).toBe(ResponseCodeEnum.NotEnoughCharisma);
  });
});
