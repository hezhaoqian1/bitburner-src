import { CompletedProgramName } from "@enums";
import { Player } from "@player";
import {
  clearDarknet,
  hasDarknetAccess,
  initDarkwebServer,
  populateDarknet,
} from "../../src/DarkNet/api/DarknetEngineApi";
import {
  freezeServer,
  getRamBlockRemoved,
  handleRamBlockRemoved,
  ResponseCodeEnum,
} from "../../src/DarkNet/api/DarknetNetscriptApi";
import { DarknetState } from "../../src/DarkNet/models/DarknetStateStore";
import type { NetscriptContext } from "../../src/Netscript/APIWrapper";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { root } from "../../src/Paths/Directory";
import { GetAllServers, GetReachableServer, GetServerOrThrow } from "../../src/Server/AllServers";
import { DarknetServer } from "../../src/Server/DarknetServer";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Settings } from "../../src/Settings/Settings";
import { Terminal } from "../../src/Terminal";
import { run as runTerminalCommand } from "../../src/Terminal/commands/run";
import { Output } from "../../src/Terminal/OutputTypes";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import {
  fixDoImportIssue,
  getWorkerScriptAndNS,
  initGameEnvironment,
  setupBasicTestingEnvironment,
} from "../jest/Utilities";

fixDoImportIssue();

function setupDarknetWorld(): { darkweb: DarknetServer; dnet: DarknetServer } {
  const home = Player.getHomeComputer();
  home.pushProgram(CompletedProgramName.darkscape);
  initDarkwebServer();
  populateDarknet();

  const darkweb = GetServerOrThrow(SpecialServers.DarkWeb);
  if (!(darkweb instanceof DarknetServer)) {
    throw new Error("Expected darkweb to be a DarknetServer");
  }

  for (const s of GetAllServers(true)) {
    if (
      s instanceof DarknetServer &&
      s.hostname !== SpecialServers.DarkWeb &&
      !s.isStationary &&
      s.maxRam > 0 &&
      s.serversOnNetwork.length > 0 &&
      GetReachableServer(s.hostname) === s
    ) {
      return { darkweb, dnet: s };
    }
  }
  throw new Error("Expected at least one reachable non-darkweb online DarknetServer");
}

function getTerminalLines(): string[] {
  return Terminal.outputHistory.filter((item): item is Output => item instanceof Output).map((item) => item.text);
}

describe("Wave Q24-Darknet-2: StormSeed Lock/Terminal Guards & Deep-Server RAM Block Floor", () => {
  const originalTimestampsFormat = Settings.TimestampsFormat;

  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    jest.useRealTimers();
    prestigeWorkerScripts();
    workerScripts.clear();
    cancelAllPendingSpawns();
    setupBasicTestingEnvironment();
    clearDarknet();
    Settings.TimestampsFormat = "";
    Terminal.action = null;
    Terminal.contractOpen = false;
    Terminal.prestige();
    Terminal.setcwd(root);
    Terminal.clear();
    jest.spyOn(SnackbarEvents, "emit").mockImplementation(() => {});
  });

  afterEach(() => {
    DarknetState.mutationLock?.();
    jest.clearAllTimers();
    jest.useRealTimers();
    Settings.TimestampsFormat = originalTimestampsFormat;
    Terminal.action = null;
    Terminal.contractOpen = false;
    Terminal.prestige();
    Terminal.setcwd(root);
    Player.currentServer = SpecialServers.Home;
    clearDarknet();
    prestigeWorkerScripts();
    workerScripts.clear();
    cancelAllPendingSpawns();
    jest.restoreAllMocks();
  });

  test("Q24-D2a: unleashStormSeed and Terminal run stormseed.exe preserve item during active webstorm, enforce Darknet access/auth/freeze guards, and consume stormseed.exe from home", () => {
    const { darkweb, dnet } = setupDarknetWorld();
    const home = Player.getHomeComputer();

    // 1. Active webstorm lock: ns.dnet.unleashStormSeed MUST NOT destroy stormseed.exe or overwrite lastStormTime
    dnet.hasAdminRights = true;
    dnet.programs.push(CompletedProgramName.stormSeed);
    const { ns: nsOnDnet } = getWorkerScriptAndNS(dnet.hostname);
    const sentinelStormTime = new Date(1_700_000_000_000);
    DarknetState.lastStormTime = sentinelStormTime;
    const fakeCancel = jest.fn();
    DarknetState.mutationLock = fakeCancel;

    const blockedNsResult = nsOnDnet.dnet.unleashStormSeed();
    expect(blockedNsResult.success).toBe(false);
    expect(blockedNsResult.code).toBe(ResponseCodeEnum.ServiceUnavailable);
    expect(blockedNsResult.message).toBe("A Darknet webstorm is already in progress.");
    expect(dnet.programs.includes(CompletedProgramName.stormSeed)).toBe(true);
    expect(DarknetState.lastStormTime).toBe(sentinelStormTime);

    // 2. Active webstorm lock: Terminal run stormseed.exe MUST error without consuming item or printing approaching message
    Terminal.clear();
    Player.currentServer = dnet.hostname;
    runTerminalCommand([CompletedProgramName.stormSeed], dnet);
    expect(dnet.programs.includes(CompletedProgramName.stormSeed)).toBe(true);
    expect(DarknetState.lastStormTime).toBe(sentinelStormTime);
    expect(getTerminalLines().some((l) => l.includes("A Darknet webstorm is already in progress."))).toBe(true);
    expect(getTerminalLines().some((l) => l.includes("You can feel a storm approaching..."))).toBe(false);

    // Release active lock
    DarknetState.mutationLock = null;

    // 3. Frozen Darknet server rejects ns.dnet.unleashStormSeed without consuming stormseed.exe
    const savedMaxRam = dnet.maxRam;
    freezeServer(dnet);
    const frozenNsResult = nsOnDnet.dnet.unleashStormSeed();
    expect(frozenNsResult.success).toBe(false);
    expect(frozenNsResult.code).toBe(ResponseCodeEnum.ServiceUnavailable);
    expect(dnet.programs.includes(CompletedProgramName.stormSeed)).toBe(true);
    expect(DarknetState.mutationLock).toBeNull();

    // 4. Terminal run stormseed.exe on frozen Darknet server rejects without consuming from dnet or home
    home.programs.push(CompletedProgramName.stormSeed);
    Terminal.clear();
    Player.currentServer = dnet.hostname;
    runTerminalCommand([CompletedProgramName.stormSeed], dnet);
    expect(dnet.programs.includes(CompletedProgramName.stormSeed)).toBe(true);
    expect(home.programs.includes(CompletedProgramName.stormSeed)).toBe(true);
    expect(DarknetState.mutationLock).toBeNull();
    expect(getTerminalLines().some((l) => l.includes("You can feel a storm approaching..."))).toBe(false);

    // Restore dnet RAM and test unauthenticated Darknet server rejection
    dnet.maxRam = savedMaxRam;
    dnet.isStationary = false;
    dnet.hasAdminRights = false;
    Terminal.clear();
    Player.currentServer = dnet.hostname;
    runTerminalCommand([CompletedProgramName.stormSeed], dnet);
    expect(dnet.programs.includes(CompletedProgramName.stormSeed)).toBe(true);
    expect(home.programs.includes(CompletedProgramName.stormSeed)).toBe(true);
    expect(DarknetState.mutationLock).toBeNull();
    expect(getTerminalLines().some((l) => l.includes("requires admin rights"))).toBe(true);

    // 5. Terminal run stormseed.exe pre-Darknet (!hasDarknetAccess()) rejects without consuming from home
    home.programs = home.programs.filter((p) => p !== CompletedProgramName.darkscape);
    Player.bitNodeN = 1;
    Player.sourceFiles.clear();
    expect(hasDarknetAccess()).toBe(false);
    Terminal.clear();
    Player.currentServer = SpecialServers.Home;
    runTerminalCommand([CompletedProgramName.stormSeed], home);
    expect(home.programs.includes(CompletedProgramName.stormSeed)).toBe(true);
    expect(DarknetState.mutationLock).toBeNull();
    expect(getTerminalLines().some((l) => l.includes("You can feel a storm approaching..."))).toBe(false);

    // 6. Restore Darknet access: running stormseed.exe from another server (darkweb) consumes stormseed.exe from home
    home.pushProgram(CompletedProgramName.darkscape);
    expect(hasDarknetAccess()).toBe(true);
    expect(darkweb.programs.includes(CompletedProgramName.stormSeed)).toBe(false);
    expect(home.programs.includes(CompletedProgramName.stormSeed)).toBe(true);

    Terminal.clear();
    Player.currentServer = SpecialServers.DarkWeb;
    runTerminalCommand([CompletedProgramName.stormSeed], darkweb);
    expect(home.programs.includes(CompletedProgramName.stormSeed)).toBe(false);
    expect(DarknetState.mutationLock).not.toBeNull();
    expect(getTerminalLines().some((l) => l.includes("You can feel a storm approaching..."))).toBe(true);

    // Cancel active storm cleanly, then verify ns.dnet.unleashStormSeed on online authed dnet consumes dnet's copy
    DarknetState.mutationLock?.();
    expect(DarknetState.mutationLock).toBeNull();
    dnet.hasAdminRights = true;
    const liveNsResult = nsOnDnet.dnet.unleashStormSeed();
    expect(liveNsResult.success).toBe(true);
    expect(liveNsResult.code).toBe(ResponseCodeEnum.Success);
    expect(dnet.programs.includes(CompletedProgramName.stormSeed)).toBe(false);
    expect(DarknetState.mutationLock).not.toBeNull();
  });

  test("Q24-D2b: getRamBlockRemoved floors non-zero positive liberation to min(remainingRamBlock, 0.01) on deep servers while preserving 0 for degenerate inputs", () => {
    const { dnet } = setupDarknetWorld();
    const lowChaPlayer = structuredClone(Player);
    lowChaPlayer.skills.charisma = 1;
    Player.skills.charisma = 1;

    // 1. Deep Darknet server (difficulty = 30, threads = 1, cha = 1, blockedRam = 4):
    //    rawAmount = 0.02 * 2 * 0.92^31 * 1 * 1.01 ~= 0.00305, which previously rounded to 0!
    dnet.difficulty = 30;
    dnet.maxRam = 16;
    dnet.blockedRam = 4;
    dnet.updateRamUsed(4);

    expect(getRamBlockRemoved(dnet, 1, lowChaPlayer)).toBe(0.01);

    const { ws } = getWorkerScriptAndNS(SpecialServers.DarkWeb);
    ws.scriptRef.threads = 1 as typeof ws.scriptRef.threads;
    const ctx: NetscriptContext = {
      workerScript: ws,
      function: "memoryReallocation",
      functionPath: "dnet.memoryReallocation",
    };
    const res = handleRamBlockRemoved(ctx, dnet);
    expect(res.success).toBe(true);
    expect(dnet.blockedRam).toBe(3.99);

    // 2. Sub-cent remainingRamBlock (0.004) clamps to exact remainingRamBlock (0.004) and clears to 0
    dnet.blockedRam = 0.004;
    dnet.updateRamUsed(0.004);
    expect(getRamBlockRemoved(dnet, 1, lowChaPlayer)).toBe(0.004);
    const clearRes = handleRamBlockRemoved(ctx, dnet);
    expect(clearRes.success).toBe(true);
    expect(dnet.blockedRam).toBe(0);

    // 3. Degenerate & zero inputs MUST still return 0
    dnet.blockedRam = 4;
    expect(getRamBlockRemoved(dnet, 0, lowChaPlayer)).toBe(0);
    expect(getRamBlockRemoved(dnet, -3, lowChaPlayer)).toBe(0);
    expect(getRamBlockRemoved(dnet, Number.NaN, lowChaPlayer)).toBe(0);

    dnet.blockedRam = 0;
    expect(getRamBlockRemoved(dnet, 1, lowChaPlayer)).toBe(0);
    dnet.blockedRam = -2;
    expect(getRamBlockRemoved(dnet, 1, lowChaPlayer)).toBe(0);

    // difficulty = 10000 -> 0.92 ** 10001 underflows to exact 0 -> difficultyFactor === 0 -> returns 0 (auditR3)
    dnet.difficulty = 10000;
    dnet.blockedRam = 8;
    expect(getRamBlockRemoved(dnet, 1, lowChaPlayer)).toBe(0);
    expect(getRamBlockRemoved(dnet, Number.POSITIVE_INFINITY, lowChaPlayer)).toBe(0);

    // 4. Normal shallow server formula remains bit-for-bit identical
    dnet.difficulty = 0;
    dnet.blockedRam = 8;
    const midChaPlayer = structuredClone(Player);
    midChaPlayer.skills.charisma = 100;
    // 0.02 * (2 * 0.92^1) * 5 * (1 + 100/100) = 0.368 -> roundToTwo = 0.37
    expect(getRamBlockRemoved(dnet, 5, midChaPlayer)).toBe(0.37);
  });
});
