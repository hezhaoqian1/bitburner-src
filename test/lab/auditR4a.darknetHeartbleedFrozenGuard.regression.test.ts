import { Player } from "@player";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { freezeServer } from "../../src/DarkNet/controllers/NetworkMovement";
import { resetDarknetFlags, setDarknetFlag } from "../../src/DarkNet/DarknetFeatureFlags";
import { getDarkscapeNavigator } from "../../src/DarkNet/effects/effects";
import { GenericResponseMessage, ResponseCodeEnum } from "../../src/DarkNet/Enums";
import {
  DarknetState,
  getServerState,
  hasUsedHeartbleed,
  prestigeDarknetState,
} from "../../src/DarkNet/models/DarknetStateStore";
import { getDarknetServerOrThrow } from "../../src/DarkNet/utils/darknetServerUtils";
import { helpers } from "../../src/Netscript/NetscriptHelpers";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import type { DarknetServer } from "../../src/Server/DarknetServer";
import {
  fixDoImportIssue,
  getFirstDarknetServerAdjacentToDarkWeb,
  getWorkerScriptAndNS,
  initGameEnvironment,
  setupBasicTestingEnvironment,
} from "../jest/Utilities";

fixDoImportIssue();

function seedServerLogs(server: DarknetServer, entries: readonly string[]): void {
  const state = getServerState(server.hostname);
  state.lastLogTime = new Date(Date.now() + 60 * 60 * 1000);
  state.serverLogs = entries.map((message) => ({ message, pid: -1 }));
}

describe("Wave R4-A — R4-1: ns.dnet.heartbleed frozen-server lockdown guard", () => {
  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    resetDarknetFlags();
    DarknetState.offlineServers = new Set();
    setupBasicTestingEnvironment();
    Player.sourceFiles.set(15, 1);
    getDarkscapeNavigator();
    prestigeDarknetState(true);
    Player.mults.charisma = 1;
    Player.mults.charisma_exp = 1;
    Player.exp.charisma = 1e6;
    Player.updateSkillLevels();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    resetDarknetFlags();
    prestigeWorkerScripts();
    workerScripts.clear();
    cancelAllPendingSpawns();
    clearDarknet();
    prestigeDarknetState(true);
  });

  test("pre-delay: rejects frozen Darknet server (maxRam === 0) with ServiceUnavailable, 0 charisma XP, untouched logs, and no markHeartbleedUsed()", async () => {
    const target = getDarknetServerOrThrow(getFirstDarknetServerAdjacentToDarkWeb());
    target.requiredCharismaSkill = 1;
    expect(target.maxRam).toBeGreaterThan(0);

    const { ws, ns } = getWorkerScriptAndNS(SpecialServers.DarkWeb);
    const darkweb = getDarknetServerOrThrow(SpecialServers.DarkWeb);
    darkweb.runScript(ws.scriptRef);
    workerScripts.set(ws.pid, ws);

    const initialLogs = ["frozen-log-1", "frozen-log-2", "frozen-log-3"];
    seedServerLogs(target, initialLogs);
    freezeServer(target);
    expect(target.maxRam).toStrictEqual(0);
    expect(darkweb.serversOnNetwork).toContain(target.hostname);

    const delayCalls: number[] = [];
    const logMessages: string[] = [];
    jest.spyOn(helpers, "netscriptDelay").mockImplementation((_ctx, ms) => {
      delayCalls.push(ms);
      return Promise.resolve();
    });
    jest.spyOn(helpers, "log").mockImplementation((_ctx, msgFn) => {
      logMessages.push(msgFn());
    });

    for (const strictFlag of [false, true]) {
      setDarknetFlag("strictDarknetTargetValidation", strictFlag);
      prestigeDarknetState(true);
      seedServerLogs(target, initialLogs);
      delayCalls.length = 0;
      logMessages.length = 0;
      const chaExpBefore = Player.exp.charisma;

      const result = await ns.dnet.heartbleed(target.hostname, { logsToCapture: 2, peek: false });

      expect(result).toStrictEqual({
        success: false,
        code: ResponseCodeEnum.ServiceUnavailable,
        message: GenericResponseMessage.ServiceUnavailable,
        logs: [],
      });
      expect(delayCalls).toStrictEqual([100]);
      expect(Player.exp.charisma).toStrictEqual(chaExpBefore);
      expect(hasUsedHeartbleed()).toStrictEqual(false);
      expect(getServerState(target.hostname).serverLogs.map((l) => l.message)).toStrictEqual(initialLogs);
      expect(logMessages.some((m) => m.includes(`${target.hostname} is frozen or offline.`))).toStrictEqual(true);
    }
  });

  test("post-delay race: freezing a target mid-delay returns ServiceUnavailable, awards 0 charisma XP, and leaves server logs intact", async () => {
    const target = getDarknetServerOrThrow(getFirstDarknetServerAdjacentToDarkWeb());
    target.requiredCharismaSkill = 1;
    expect(target.maxRam).toBeGreaterThan(0);

    const { ws, ns } = getWorkerScriptAndNS(SpecialServers.DarkWeb);
    const darkweb = getDarknetServerOrThrow(SpecialServers.DarkWeb);
    darkweb.runScript(ws.scriptRef);
    workerScripts.set(ws.pid, ws);

    const initialLogs = ["mid-delay-log-1", "mid-delay-log-2", "mid-delay-log-3"];
    seedServerLogs(target, initialLogs);

    const deferred: { resolve: (() => void) | null } = { resolve: null };
    const delayCalls: number[] = [];
    const logMessages: string[] = [];
    jest.spyOn(helpers, "netscriptDelay").mockImplementation((_ctx, ms) => {
      delayCalls.push(ms);
      return new Promise<void>((resolve) => {
        deferred.resolve = resolve;
      });
    });
    jest.spyOn(helpers, "log").mockImplementation((_ctx, msgFn) => {
      logMessages.push(msgFn());
    });

    const chaExpBefore = Player.exp.charisma;
    const pending = ns.dnet.heartbleed(target.hostname, { logsToCapture: 2, peek: false });

    expect(deferred.resolve).not.toBeNull();
    expect(delayCalls.length).toStrictEqual(1);
    expect(delayCalls[0]).toBeGreaterThan(100);

    // Freeze target before the heartbleed delay completes.
    freezeServer(target);
    expect(target.maxRam).toStrictEqual(0);
    expect(darkweb.serversOnNetwork).toContain(target.hostname);

    deferred.resolve?.();
    const result = await pending;

    expect(result).toStrictEqual({
      success: false,
      code: ResponseCodeEnum.ServiceUnavailable,
      message: GenericResponseMessage.ServiceUnavailable,
      logs: [],
    });
    expect(Player.exp.charisma).toStrictEqual(chaExpBefore);
    expect(getServerState(target.hostname).serverLogs.map((l) => l.message)).toStrictEqual(initialLogs);
    expect(logMessages.some((m) => m.includes(`${target.hostname} is frozen or offline.`))).toStrictEqual(true);
  });

  test("online unfrozen Darknet server (maxRam > 0) and SpecialServers.DarkWeb continue to succeed, award charisma XP, and extract logs", async () => {
    const target = getDarknetServerOrThrow(getFirstDarknetServerAdjacentToDarkWeb());
    target.requiredCharismaSkill = 1;
    expect(target.maxRam).toBeGreaterThan(0);

    const { ws: wsDarkWeb, ns: nsDarkWeb } = getWorkerScriptAndNS(SpecialServers.DarkWeb);
    const darkweb = getDarknetServerOrThrow(SpecialServers.DarkWeb);
    darkweb.runScript(wsDarkWeb.scriptRef);
    workerScripts.set(wsDarkWeb.pid, wsDarkWeb);

    const { ws: wsHome, ns: nsHome } = getWorkerScriptAndNS(SpecialServers.Home);
    Player.getHomeComputer().runScript(wsHome.scriptRef);
    workerScripts.set(wsHome.pid, wsHome);

    jest.spyOn(helpers, "netscriptDelay").mockImplementation(() => Promise.resolve());
    jest.spyOn(helpers, "log").mockImplementation(() => undefined);

    // 1. Normal online unfrozen Darknet server succeeds
    seedServerLogs(target, ["ok-log-1", "ok-log-2", "ok-log-3"]);
    const chaExpBeforeTarget = Player.exp.charisma;
    const targetRes = await nsDarkWeb.dnet.heartbleed(target.hostname, { logsToCapture: 2, peek: false });

    expect(targetRes).toStrictEqual({
      success: true,
      code: ResponseCodeEnum.Success,
      message: GenericResponseMessage.Success,
      logs: ["ok-log-1", "ok-log-2"],
    });
    expect(Player.exp.charisma).toBeGreaterThan(chaExpBeforeTarget);
    expect(hasUsedHeartbleed()).toStrictEqual(true);
    expect(getServerState(target.hostname).serverLogs.map((l) => l.message)).toStrictEqual(["ok-log-3"]);

    // 2. SpecialServers.DarkWeb succeeds even if darkweb.maxRam === 0
    const origDarkwebRam = darkweb.maxRam;
    darkweb.maxRam = 0;
    try {
      seedServerLogs(darkweb, ["dw-log-1", "dw-log-2"]);
      const chaExpBeforeDarkweb = Player.exp.charisma;
      const darkwebRes = await nsHome.dnet.heartbleed(SpecialServers.DarkWeb, { logsToCapture: 1, peek: false });

      expect(darkwebRes).toStrictEqual({
        success: true,
        code: ResponseCodeEnum.Success,
        message: GenericResponseMessage.Success,
        logs: ["dw-log-1"],
      });
      expect(Player.exp.charisma).toBeGreaterThan(chaExpBeforeDarkweb);
      expect(getServerState(SpecialServers.DarkWeb).serverLogs.map((l) => l.message)).toStrictEqual(["dw-log-2"]);
    } finally {
      darkweb.maxRam = origDarkwebRam;
    }
  });
});
