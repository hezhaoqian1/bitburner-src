import { AugmentationName, CompletedProgramName } from "@enums";
import { Player } from "@player";
import { PlayerOwnedAugmentation } from "../../src/Augmentation/PlayerOwnedAugmentation";
import { ResponseCodeEnum } from "../../src/DarkNet/Enums";
import { clearDarknet, populateDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { getDarkscapeNavigator } from "../../src/DarkNet/effects/effects";
import { getLabyrinthDetails, getLabyrinthServerNames, isLocationStatus } from "../../src/DarkNet/effects/labyrinth";
import { launchWebstorm } from "../../src/DarkNet/effects/webstorm";
import { DarknetState } from "../../src/DarkNet/models/DarknetState";
import { getAllMovableDarknetServers } from "../../src/DarkNet/utils/darknetNetworkUtils";
import { getDarknetServerOrThrow } from "../../src/DarkNet/utils/darknetServerUtils";
import * as KillWorkerScript from "../../src/Netscript/killWorkerScript";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { NetscriptPorts } from "../../src/NetscriptPort";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { disconnectServers, GetServer } from "../../src/Server/AllServers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import * as ExceptionAlert from "../../src/utils/helpers/exceptionAlert";
import {
  fixDoImportIssue,
  getFirstDarknetServerAdjacentToDarkWeb,
  getNS,
  initGameEnvironment,
  setupBasicTestingEnvironment,
} from "../jest/Utilities";

fixDoImportIssue();

const BN15_LAB_PROGRESSION_AUGS: readonly AugmentationName[] = [
  AugmentationName.TheBrokenWings,
  AugmentationName.TheBoots,
  AugmentationName.TheHammer,
  AugmentationName.TheStaff,
  AugmentationName.TheRedPill,
  AugmentationName.TheLaw,
  AugmentationName.TheSword,
];

function setupLabyrinthTier(tierIndex: number): string {
  Player.bitNodeN = 15;
  Player.augmentations = BN15_LAB_PROGRESSION_AUGS.slice(0, tierIndex).map((aug) => new PlayerOwnedAugmentation(aug));
  for (const labName of getLabyrinthServerNames()) {
    const existingLab = GetServer(labName);
    if (existingLab && !existingLab.maxRam) {
      existingLab.maxRam = 128;
    }
  }
  clearDarknet();
  populateDarknet();
  return getLabyrinthDetails().name;
}

function findNeighborConnectedToLabyrinth(): string {
  for (let attempt = 0; attempt < 20; attempt++) {
    const lab = getLabyrinthDetails().lab;
    const neighbor = lab?.serversOnNetwork.find(
      (hostname) => hostname !== SpecialServers.Home && hostname !== SpecialServers.DarkWeb,
    );
    if (neighbor) {
      return neighbor;
    }
    clearDarknet();
    populateDarknet();
  }
  throw new Error("Unable to find a darknet server connected to the labyrinth");
}

async function runWebstormWithFakeTimers(): Promise<void> {
  jest.useFakeTimers();
  try {
    const promise = launchWebstorm(true);
    await jest.runAllTimersAsync();
    await promise;
  } finally {
    DarknetState.mutationLock?.();
    jest.clearAllTimers();
    jest.useRealTimers();
  }
}

describe("Darknet Bug #9: freezeServer & launchWebstorm labyrinth/darkweb protection", () => {
  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    DarknetState.offlineServers = new Set();
    setupBasicTestingEnvironment();
    Player.sourceFiles.set(15, 1);
    getDarkscapeNavigator();
    Player.getHomeComputer().programs.push(CompletedProgramName.formulas);
    Player.mults.charisma = 1e10;
    Player.mults.hacking = 1e10;
    Player.gainCharismaExp(1e100);
    Player.gainHackingExp(1e100);
    // Ensure a labyrinth server and at least one directly connected neighbor exist
    findNeighborConnectedToLabyrinth();
  });

  afterEach(() => {
    DarknetState.mutationLock?.();
    prestigeWorkerScripts();
    cancelAllPendingSpawns();
    NetscriptPorts.clear();
    // Restore special server maxRam before clearDarknet() so deleteDarknetServer() does not skip corrupted labs
    for (const labName of getLabyrinthServerNames()) {
      const labServer = GetServer(labName);
      if (labServer && !labServer.maxRam) {
        labServer.maxRam = 128;
      }
    }
    const darkwebServer = GetServer(SpecialServers.DarkWeb);
    if (darkwebServer && !darkwebServer.maxRam) {
      darkwebServer.maxRam = 16;
    }
    if (GetServer(Player.currentServer) !== null) {
      clearDarknet();
    }
    DarknetState.labyrinth = null;
    DarknetState.labEndpoint = null;
    DarknetState.labLocations = {};
    DarknetState.offlineServers = new Set();
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  describe("ns.dnet.freezeServer() rejects special stationary servers", () => {
    test("refuses to freeze th3_l4byr1nth by hostname or IP (from neighbor, home, or labyrinth itself) without killing scripts or changing maxRam", () => {
      const neighborHost = findNeighborConnectedToLabyrinth();
      const lab = getDarknetServerOrThrow(SpecialServers.NormalLab);
      const initialRam = lab.maxRam;
      expect(initialRam).toBeGreaterThan(0);

      const killScriptsSpy = jest.spyOn(KillWorkerScript, "killServerScripts");

      const nsNeighbor = getNS(neighborHost);
      expect(() => nsNeighbor.dnet.freezeServer(SpecialServers.NormalLab)).toThrow(
        `${SpecialServers.NormalLab} is not a valid target: it is a stationary server.`,
      );
      expect(lab.maxRam).toStrictEqual(initialRam);
      expect(GetServer(SpecialServers.NormalLab)).toBe(lab);

      expect(() => nsNeighbor.dnet.freezeServer(lab.ip)).toThrow(
        `${lab.ip} is not a valid target: it is a stationary server.`,
      );
      expect(lab.maxRam).toStrictEqual(initialRam);

      // Even from an unconnected server such as home, labyrinth is still rejected as a stationary server
      const nsHome = getNS(SpecialServers.Home);
      expect(() => nsHome.dnet.freezeServer(SpecialServers.NormalLab)).toThrow(
        `${SpecialServers.NormalLab} is not a valid target: it is a stationary server.`,
      );
      expect(lab.maxRam).toStrictEqual(initialRam);

      // Also verify self-targeting from a script running directly on the labyrinth server
      const nsLab = getNS(SpecialServers.NormalLab);
      const ramOnLab = lab.maxRam;
      expect(() => nsLab.dnet.freezeServer(SpecialServers.NormalLab)).toThrow(
        `${SpecialServers.NormalLab} is not a valid target: it is a stationary server.`,
      );
      expect(() => nsLab.dnet.freezeServer(lab.ip)).toThrow(
        `${lab.ip} is not a valid target: it is a stationary server.`,
      );
      expect(lab.maxRam).toStrictEqual(ramOnLab);
      expect(killScriptsSpy).not.toHaveBeenCalled();
    });

    test("refuses to freeze all 8 labyrinth tiers even if isStationary is corrupted", () => {
      const seenLabNames = new Set<string>();
      for (let tier = 0; tier <= BN15_LAB_PROGRESSION_AUGS.length; tier++) {
        const labName = setupLabyrinthTier(tier);
        seenLabNames.add(labName);

        // Resolve a connected neighbor BEFORE capturing lab (in case bottom row was empty and regenerated)
        const neighborHost = findNeighborConnectedToLabyrinth();
        const lab = getDarknetServerOrThrow(labName);
        const initialRam = lab.maxRam;
        expect(initialRam).toBeGreaterThan(0);

        // Simulate a corrupted/legacy save where isStationary was cleared
        lab.isStationary = false;

        const nsNeighbor = getNS(neighborHost);
        expect(() => nsNeighbor.dnet.freezeServer(labName)).toThrow(
          `${labName} is not a valid target: it is a stationary server.`,
        );
        expect(() => nsNeighbor.dnet.freezeServer(lab.ip)).toThrow(
          `${lab.ip} is not a valid target: it is a stationary server.`,
        );
        expect(lab.maxRam).toStrictEqual(initialRam);
        expect(GetServer(labName)).toBe(lab);
        lab.isStationary = true;
      }

      expect(Array.from(seenLabNames).sort()).toStrictEqual(getLabyrinthServerNames().slice().sort());
    });

    test("refuses to freeze darkweb by hostname or IP from home or darkweb itself without killing scripts or changing maxRam", () => {
      const darkweb = getDarknetServerOrThrow(SpecialServers.DarkWeb);
      const initialRam = darkweb.maxRam;
      expect(initialRam).toBeGreaterThan(0);

      const killScriptsSpy = jest.spyOn(KillWorkerScript, "killServerScripts");
      const nsHome = getNS(SpecialServers.Home);

      expect(() => nsHome.dnet.freezeServer(SpecialServers.DarkWeb)).toThrow(
        `${SpecialServers.DarkWeb} is not a valid target: it is a stationary server.`,
      );
      expect(darkweb.maxRam).toStrictEqual(initialRam);

      expect(() => nsHome.dnet.freezeServer(darkweb.ip)).toThrow(
        `${darkweb.ip} is not a valid target: it is a stationary server.`,
      );
      expect(darkweb.maxRam).toStrictEqual(initialRam);

      // Simulate corrupted isStationary flag on darkweb as well
      darkweb.isStationary = false;
      expect(() => nsHome.dnet.freezeServer(SpecialServers.DarkWeb)).toThrow(
        `${SpecialServers.DarkWeb} is not a valid target: it is a stationary server.`,
      );
      expect(darkweb.maxRam).toStrictEqual(initialRam);
      darkweb.isStationary = true;

      // Also verify targeting darkweb by hostname and IP from a script running on darkweb itself
      const nsDarkweb = getNS(SpecialServers.DarkWeb);
      const ramOnDarkweb = darkweb.maxRam;
      expect(() => nsDarkweb.dnet.freezeServer(SpecialServers.DarkWeb)).toThrow(
        `${SpecialServers.DarkWeb} is not a valid target: it is a stationary server.`,
      );
      expect(() => nsDarkweb.dnet.freezeServer(darkweb.ip)).toThrow(
        `${darkweb.ip} is not a valid target: it is a stationary server.`,
      );
      expect(darkweb.maxRam).toStrictEqual(ramOnDarkweb);
      expect(killScriptsSpy).not.toHaveBeenCalled();
    });

    test("refuses to freeze any stationary darknet server with non-zero maxRam", () => {
      const targetHost = getFirstDarknetServerAdjacentToDarkWeb();
      const target = getDarknetServerOrThrow(targetHost);
      const initialRam = target.maxRam;
      expect(initialRam).toBeGreaterThan(0);

      target.isStationary = true;
      const nsDarkweb = getNS(SpecialServers.DarkWeb);
      expect(() => nsDarkweb.dnet.freezeServer(targetHost)).toThrow(
        `${targetHost} is not a valid target: it is a stationary server.`,
      );
      expect(target.maxRam).toStrictEqual(initialRam);
    });

    test("freezes normal movable servers (by hostname or IP), keeps repeated freeze idempotent, and preserves input/offline/access error handling", () => {
      const darkweb = getDarknetServerOrThrow(SpecialServers.DarkWeb);
      const adjacentHosts = darkweb.serversOnNetwork.filter((h) => h !== SpecialServers.Home);
      expect(adjacentHosts.length).toBeGreaterThanOrEqual(2);

      const movableHost = adjacentHosts[0];
      const movable = getDarknetServerOrThrow(movableHost);
      expect(movable.maxRam).toBeGreaterThan(0);
      expect(movable.isStationary).toStrictEqual(false);

      const nsDarkweb = getNS(SpecialServers.DarkWeb);
      const firstResult = nsDarkweb.dnet.freezeServer(movableHost);
      expect(firstResult.success).toStrictEqual(true);
      expect(firstResult.code).toStrictEqual(ResponseCodeEnum.Success);
      expect(movable.maxRam).toStrictEqual(0);
      expect(movable.blockedRam).toStrictEqual(0);
      expect(movable.ramUsed).toStrictEqual(0);
      expect(movable.isStationary).toStrictEqual(true);

      // Calling freezeServer again on an already-frozen movable server stays idempotent and safe
      const secondResult = nsDarkweb.dnet.freezeServer(movableHost);
      expect(secondResult.success).toStrictEqual(true);
      expect(secondResult.code).toStrictEqual(ResponseCodeEnum.Success);
      expect(movable.maxRam).toStrictEqual(0);

      // Freezing a second adjacent movable server by IP also works
      const ipTargetHost = adjacentHosts[1];
      const ipTarget = getDarknetServerOrThrow(ipTargetHost);
      const ipResult = nsDarkweb.dnet.freezeServer(ipTarget.ip);
      expect(ipResult.success).toStrictEqual(true);
      expect(ipResult.code).toStrictEqual(ResponseCodeEnum.Success);
      expect(ipTarget.maxRam).toStrictEqual(0);
      expect(ipTarget.isStationary).toStrictEqual(true);

      // Unconnected movable server still fails with DirectConnectionRequired
      const unconnected = getAllMovableDarknetServers().find(
        (s) =>
          s.hostname !== movableHost && s.hostname !== ipTargetHost && !darkweb.serversOnNetwork.includes(s.hostname),
      );
      if (!unconnected) {
        throw new Error("Expected at least one movable darknet server not directly connected to darkweb");
      }
      const unconnectedResult = nsDarkweb.dnet.freezeServer(unconnected.hostname);
      expect(unconnectedResult.success).toStrictEqual(false);
      expect(unconnectedResult.code).toStrictEqual(ResponseCodeEnum.DirectConnectionRequired);
      expect(unconnected.maxRam).toBeGreaterThan(0);

      // Offline server hostname and IP return ServiceUnavailable without throwing
      const offlineHost = "darknet-offline-server";
      const offlineIp = "0.0.0.0";
      DarknetState.offlineServers.add(offlineHost);
      DarknetState.offlineServers.add(offlineIp);
      expect(nsDarkweb.dnet.freezeServer(offlineHost)).toMatchObject({
        success: false,
        code: ResponseCodeEnum.ServiceUnavailable,
      });
      expect(nsDarkweb.dnet.freezeServer(offlineIp)).toMatchObject({
        success: false,
        code: ResponseCodeEnum.ServiceUnavailable,
      });

      // Non-darknet servers, empty strings, and non-existent hosts throw expected errors
      expect(() => nsDarkweb.dnet.freezeServer(SpecialServers.Home)).toThrow("home is not a darknet server.");
      expect(() => nsDarkweb.dnet.freezeServer(SpecialServers.CyberSecServer)).toThrow("CSEC is not a darknet server.");
      expect(() => nsDarkweb.dnet.freezeServer("")).toThrow("Invalid host: '' (empty string)");
      expect(() => nsDarkweb.dnet.freezeServer("non-existent-host")).toThrow("Invalid host: 'non-existent-host'");

      // Missing Darknet access (no SF15 and no DarkscapeNavigator.exe) throws access error before stationary check
      const home = Player.getHomeComputer();
      Player.sourceFiles.delete(15);
      home.programs = home.programs.filter((p) => p !== CompletedProgramName.darkscape);
      expect(() => nsDarkweb.dnet.freezeServer(SpecialServers.DarkWeb)).toThrow(
        "You do not have access to the dnet api",
      );

      // Disconnected darkweb (pre-TOR state) throws Invalid host
      const nsHome = getNS(SpecialServers.Home);
      clearDarknet();
      disconnectServers(home, darkweb);
      expect(() => nsHome.dnet.freezeServer(SpecialServers.DarkWeb)).toThrow("Invalid host: 'darkweb'");
    });
  });

  describe("launchWebstorm(true) never deletes special servers with maxRam = 0", () => {
    test("preserves th3_l4byr1nth and darkweb when maxRam = 0 with zero exceptionAlert, while deleting frozen movable servers (including frozen stasis-linked) and preserving unfrozen stasis-linked servers", async () => {
      const darkweb = getDarknetServerOrThrow(SpecialServers.DarkWeb);
      const lab = getDarknetServerOrThrow(SpecialServers.NormalLab);
      const adjacentHosts = darkweb.serversOnNetwork.filter((h) => h !== SpecialServers.Home);
      expect(adjacentHosts.length).toBeGreaterThanOrEqual(3);

      const frozenMovableHost = adjacentHosts[0];
      const frozenMovable = getDarknetServerOrThrow(frozenMovableHost);

      const frozenStasisHost = adjacentHosts[1];
      const frozenStasis = getDarknetServerOrThrow(frozenStasisHost);
      frozenStasis.hasStasisLink = true;

      const unfrozenStasisHost = adjacentHosts[2];
      const unfrozenStasis = getDarknetServerOrThrow(unfrozenStasisHost);
      unfrozenStasis.hasStasisLink = true;
      const unfrozenStasisInitialRam = unfrozenStasis.maxRam;
      expect(unfrozenStasisInitialRam).toBeGreaterThan(0);

      // Freeze both normal movable and stasis-linked movable servers legitimately via ns.dnet.freezeServer
      const nsDarkweb = getNS(SpecialServers.DarkWeb);
      expect(nsDarkweb.dnet.freezeServer(frozenMovableHost).success).toStrictEqual(true);
      expect(frozenMovable.maxRam).toStrictEqual(0);
      expect(nsDarkweb.dnet.freezeServer(frozenStasisHost).success).toStrictEqual(true);
      expect(frozenStasis.maxRam).toStrictEqual(0);

      // Simulate legacy/corrupt save state where darkweb and labyrinth have maxRam = 0
      darkweb.maxRam = 0;
      lab.maxRam = 0;

      const exceptionAlertSpy = jest.spyOn(ExceptionAlert, "exceptionAlert").mockImplementation(() => {});
      const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});

      await runWebstormWithFakeTimers();

      expect(exceptionAlertSpy).not.toHaveBeenCalled();
      expect(consoleErrorSpy).not.toHaveBeenCalled();
      expect(DarknetState.mutationLock).toBeNull();

      // Special servers MUST remain in AllServers, darkweb keeps home link, and labyrinth stays registered
      expect(GetServer(SpecialServers.DarkWeb)).toBe(darkweb);
      expect(darkweb.serversOnNetwork).toContain(SpecialServers.Home);
      expect(GetServer(SpecialServers.NormalLab)).toBe(lab);
      expect(getLabyrinthDetails().lab).toBe(lab);

      // Frozen movable servers (with or without stasis link) MUST still be deleted by the webstorm.
      // Assert by IP + object identity because generateDarknetServerName() can legitimately reuse an
      // offline hostname (~3% per post-storm spawn) while never reusing deleted server IPs.
      expect(GetServer(frozenMovable.ip)).toBeNull();
      expect(GetServer(frozenMovableHost)).not.toBe(frozenMovable);
      expect(DarknetState.offlineServers.has(frozenMovable.ip)).toStrictEqual(true);
      expect(GetServer(frozenStasis.ip)).toBeNull();
      expect(GetServer(frozenStasisHost)).not.toBe(frozenStasis);
      expect(DarknetState.offlineServers.has(frozenStasis.ip)).toStrictEqual(true);

      // Unfrozen stasis-linked server MUST remain alive
      expect(GetServer(unfrozenStasisHost)).toBe(unfrozenStasis);
      expect(unfrozenStasis.maxRam).toStrictEqual(unfrozenStasisInitialRam);
    });

    test("preserves all 8 labyrinth tiers when maxRam = 0 across launchWebstorm(true)", async () => {
      const exceptionAlertSpy = jest.spyOn(ExceptionAlert, "exceptionAlert").mockImplementation(() => {});
      const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      const seenLabNames = new Set<string>();

      for (let tier = 0; tier <= BN15_LAB_PROGRESSION_AUGS.length; tier++) {
        const labName = setupLabyrinthTier(tier);
        seenLabNames.add(labName);

        const lab = getDarknetServerOrThrow(labName);
        lab.maxRam = 0;

        await runWebstormWithFakeTimers();

        expect(GetServer(labName)).toBe(lab);
        expect(getLabyrinthDetails().lab).toBe(lab);
      }

      expect(exceptionAlertSpy).not.toHaveBeenCalled();
      expect(consoleErrorSpy).not.toHaveBeenCalled();
      expect(Array.from(seenLabNames).sort()).toStrictEqual(getLabyrinthServerNames().slice().sort());
    }, 15000);

    test("end-to-end: failed freeze attempts on darkweb & th3_l4byr1nth followed by launchWebstorm(true) keep the exact same labyrinth navigable", async () => {
      const neighborHost = findNeighborConnectedToLabyrinth();
      const darkweb = getDarknetServerOrThrow(SpecialServers.DarkWeb);
      const lab = getDarknetServerOrThrow(SpecialServers.NormalLab);
      const initialDarkwebRam = darkweb.maxRam;
      const initialLabRam = lab.maxRam;

      const nsHome = getNS(SpecialServers.Home);
      const nsNeighbor = getNS(neighborHost);

      expect(() => nsHome.dnet.freezeServer(SpecialServers.DarkWeb)).toThrow(
        `${SpecialServers.DarkWeb} is not a valid target: it is a stationary server.`,
      );
      expect(() => nsNeighbor.dnet.freezeServer(SpecialServers.NormalLab)).toThrow(
        `${SpecialServers.NormalLab} is not a valid target: it is a stationary server.`,
      );

      const exceptionAlertSpy = jest.spyOn(ExceptionAlert, "exceptionAlert").mockImplementation(() => {});
      const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});

      await runWebstormWithFakeTimers();

      expect(exceptionAlertSpy).not.toHaveBeenCalled();
      expect(consoleErrorSpy).not.toHaveBeenCalled();
      expect(GetServer(SpecialServers.DarkWeb)).toBe(darkweb);
      expect(darkweb.maxRam).toStrictEqual(initialDarkwebRam);
      expect(GetServer(SpecialServers.NormalLab)).toBe(lab);
      expect(getLabyrinthDetails().lab).toBe(lab);
      expect(lab.maxRam).toStrictEqual(initialLabRam);

      // Verify post-webstorm labyrinth navigability directly on the surviving network without regenerating Darknet
      const postStormNeighbor =
        lab.serversOnNetwork.find(
          (hostname) => hostname !== SpecialServers.Home && hostname !== SpecialServers.DarkWeb,
        ) ?? SpecialServers.NormalLab;
      const nsPostStorm = getNS(postStormNeighbor);
      const report: unknown = await nsPostStorm.dnet.labreport();
      expect(isLocationStatus(report)).toStrictEqual(true);
      expect(getLabyrinthDetails().lab).toBe(lab);
    });
  });
});
