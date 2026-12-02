import { AugmentationName, CompletedProgramName } from "@enums";
import type { Result } from "@nsdefs";
import { Player } from "@player";
import { PlayerOwnedAugmentation } from "../../src/Augmentation/PlayerOwnedAugmentation";
import {
  DARKNET_FLAG_DEFAULTS,
  type DarknetFeatureFlag,
  getAllDarknetFlags,
  isDarknetFeatureFlag,
  isDarknetFlagEnabled,
  resetDarknetFlags,
  setDarknetFlag,
  withDarknetFlag,
  withDarknetFlagAsync,
} from "../../src/DarkNet/DarknetFeatureFlags";
import { GenericResponseMessage, ResponseCodeEnum } from "../../src/DarkNet/Enums";
import { clearDarknet, populateDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { getDarkNetSave, loadDarkNet } from "../../src/DarkNet/effects/SaveLoad";
import {
  getDarkscapeNavigator,
  hasFullDarknetAccess as hasFullDarknetAccessFromEffects,
} from "../../src/DarkNet/effects/effects";
import {
  assertLocationStatus as assertLocationStatusFromEffects,
  getLabAugReward as getLabAugRewardFromEffects,
  getLabyrinthChaRequirement as getLabyrinthChaRequirementFromEffects,
  getLabyrinthDetails as getLabyrinthDetailsFromEffects,
  getLabyrinthServerNames as getLabyrinthServerNamesFromEffects,
  getNetDepth as getNetDepthFromEffects,
  isLabyrinthServer as isLabyrinthServerFromEffects,
  isLocationStatus as isLocationStatusFromEffects,
  LAB_CACHE_NAME as LAB_CACHE_NAME_FROM_EFFECTS,
  labData as labDataFromEffects,
} from "../../src/DarkNet/effects/labyrinth";
import { checkDarknetServer } from "../../src/DarkNet/effects/offlineServerHandling";
import { DarknetState } from "../../src/DarkNet/models/DarknetState";
import { hasFullDarknetAccess } from "../../src/DarkNet/utils/darknetAuthUtils";
import {
  assertLocationStatus,
  getLabAugReward,
  getLabyrinthChaRequirement,
  getLabyrinthDetails,
  getLabyrinthServerNames,
  getNetDepth,
  isLabyrinthServer,
  isLocationStatus,
  isSpecialStationaryDarknetServer,
  LAB_CACHE_NAME,
  labData,
} from "../../src/DarkNet/utils/darknetLabyrinthMeta";
import { getAllMovableDarknetServers } from "../../src/DarkNet/utils/darknetNetworkUtils";
import { getDarknetServerOrThrow } from "../../src/DarkNet/utils/darknetServerUtils";
import type { NetscriptContext } from "../../src/Netscript/APIWrapper";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { NetscriptPorts } from "../../src/NetscriptPort";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { connectServers, GetServer, GetServerOrThrow } from "../../src/Server/AllServers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import * as ExceptionAlert from "../../src/utils/helpers/exceptionAlert";
import {
  fixDoImportIssue,
  getFirstDarknetServerAdjacentToDarkWeb,
  getNS,
  getWorkerScriptAndNS,
  initGameEnvironment,
  setupBasicTestingEnvironment,
} from "../jest/Utilities";

fixDoImportIssue();

interface DarknetGlobalFlagsTestHost {
  __DARKNET_FLAGS__?: unknown;
}

const ALL_FLAGS: readonly DarknetFeatureFlag[] = [
  "idempotentDarknetLoadPreserveTopology",
  "strictDarknetTargetValidation",
  "fixedDarknetGridAdjacencyMath",
  "darknetDiagnostics",
  "darknetSignalRelay",
  "darknetRelayCacheBoost",
  "darknetRelayPhishingBoost",
  "darknetRelayRamReallocBoost",
  "darknetRelayMigrationBoost",
  "darknetRelayStockPromoBoost",
  "darknetRelayStasisAccel",
  "darknetRelayHeartbleedBoost",
  "darknetRelayStormShield",
  "darknetRelayLabyrinthBoost",
  "darknetRelayTopologyOverlay",
  "darknetRelayAuthBonus",
];

const BN15_LAB_PROGRESSION_AUGS: readonly AugmentationName[] = [
  AugmentationName.TheBrokenWings,
  AugmentationName.TheBoots,
  AugmentationName.TheHammer,
  AugmentationName.TheStaff,
  AugmentationName.TheRedPill,
  AugmentationName.TheLaw,
  AugmentationName.TheSword,
];

function setGlobalDarknetFlags(value: unknown): void {
  (globalThis as DarknetGlobalFlagsTestHost).__DARKNET_FLAGS__ = value;
}

function clearGlobalDarknetFlags(): void {
  if (Object.hasOwn(globalThis, "__DARKNET_FLAGS__")) {
    delete (globalThis as DarknetGlobalFlagsTestHost).__DARKNET_FLAGS__;
  }
}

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

function makeCtxOnServer(hostname: string): NetscriptContext {
  const { ws } = getWorkerScriptAndNS(hostname);
  return {
    function: "checkDarknetServerTest",
    functionPath: "dnet.checkDarknetServerTest",
    workerScript: ws,
  };
}

describe("Darknet Convergence PR-D1 (DEC-027) — Feature Flags, Layer-2 Metadata, Unified Validation & Site #6 Fix", () => {
  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    resetDarknetFlags();
    clearGlobalDarknetFlags();
    DarknetState.offlineServers = new Set();
    setupBasicTestingEnvironment();
    Player.sourceFiles.set(15, 1);
    getDarkscapeNavigator();
    Player.getHomeComputer().programs.push(CompletedProgramName.formulas);
    Player.mults.charisma = 1e10;
    Player.mults.hacking = 1e10;
    Player.gainCharismaExp(1e100);
    Player.gainHackingExp(1e100);
    findNeighborConnectedToLabyrinth();
  });

  afterEach(() => {
    resetDarknetFlags();
    clearGlobalDarknetFlags();
    DarknetState.mutationLock?.();
    prestigeWorkerScripts();
    cancelAllPendingSpawns();
    NetscriptPorts.clear();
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

  describe("DarknetFeatureFlags registry", () => {
    test("defaults all flags to false, freezes DARKNET_FLAG_DEFAULTS, and validates keys safely via isDarknetFeatureFlag", () => {
      expect(Object.isFrozen(DARKNET_FLAG_DEFAULTS)).toStrictEqual(true);
      expect(Object.keys(DARKNET_FLAG_DEFAULTS).sort()).toStrictEqual([...ALL_FLAGS].sort());
      for (const flag of ALL_FLAGS) {
        expect(DARKNET_FLAG_DEFAULTS[flag]).toStrictEqual(false);
        expect(isDarknetFlagEnabled(flag)).toStrictEqual(false);
        expect(isDarknetFeatureFlag(flag)).toStrictEqual(true);
      }

      expect(getAllDarknetFlags()).toStrictEqual({
        idempotentDarknetLoadPreserveTopology: false,
        strictDarknetTargetValidation: false,
        fixedDarknetGridAdjacencyMath: false,
        darknetDiagnostics: false,
        darknetSignalRelay: false,
        darknetRelayCacheBoost: false,
        darknetRelayPhishingBoost: false,
        darknetRelayRamReallocBoost: false,
        darknetRelayMigrationBoost: false,
        darknetRelayStockPromoBoost: false,
        darknetRelayStasisAccel: false,
        darknetRelayHeartbleedBoost: false,
        darknetRelayStormShield: false,
        darknetRelayLabyrinthBoost: false,
        darknetRelayTopologyOverlay: false,
        darknetRelayAuthBonus: false,
      });

      const invalidKeys = ["", "toString", "valueOf", "constructor", "__proto__", "hasOwnProperty", "unknownFlag"];
      for (const key of invalidKeys) {
        expect(isDarknetFeatureFlag(key)).toStrictEqual(false);
      }
    });

    test("setDarknetFlag, resetDarknetFlags, and detached getAllDarknetFlags snapshot", () => {
      setDarknetFlag("strictDarknetTargetValidation", true);
      setDarknetFlag("darknetDiagnostics", true);
      expect(isDarknetFlagEnabled("strictDarknetTargetValidation")).toStrictEqual(true);
      expect(isDarknetFlagEnabled("darknetDiagnostics")).toStrictEqual(true);
      expect(isDarknetFlagEnabled("idempotentDarknetLoadPreserveTopology")).toStrictEqual(false);
      expect(isDarknetFlagEnabled("fixedDarknetGridAdjacencyMath")).toStrictEqual(false);

      const snapshot = getAllDarknetFlags();
      expect(snapshot).toStrictEqual({
        idempotentDarknetLoadPreserveTopology: false,
        strictDarknetTargetValidation: true,
        fixedDarknetGridAdjacencyMath: false,
        darknetDiagnostics: true,
        darknetSignalRelay: false,
        darknetRelayCacheBoost: false,
        darknetRelayPhishingBoost: false,
        darknetRelayRamReallocBoost: false,
        darknetRelayMigrationBoost: false,
        darknetRelayStockPromoBoost: false,
        darknetRelayStasisAccel: false,
        darknetRelayHeartbleedBoost: false,
        darknetRelayStormShield: false,
        darknetRelayLabyrinthBoost: false,
        darknetRelayTopologyOverlay: false,
        darknetRelayAuthBonus: false,
      });
      // Mutating snapshot must not affect registry state
      snapshot.strictDarknetTargetValidation = false;
      expect(isDarknetFlagEnabled("strictDarknetTargetValidation")).toStrictEqual(true);

      resetDarknetFlags();
      for (const flag of ALL_FLAGS) {
        expect(isDarknetFlagEnabled(flag)).toStrictEqual(false);
      }
    });

    test("withDarknetFlag handles sync return values, throw rollback, and nested override restoration", () => {
      const returned = withDarknetFlag("strictDarknetTargetValidation", true, () => {
        expect(isDarknetFlagEnabled("strictDarknetTargetValidation")).toStrictEqual(true);
        return "computed-value";
      });
      expect(returned).toStrictEqual("computed-value");
      expect(isDarknetFlagEnabled("strictDarknetTargetValidation")).toStrictEqual(false);

      // Rollback on synchronous throw
      expect(() =>
        withDarknetFlag("fixedDarknetGridAdjacencyMath", true, () => {
          expect(isDarknetFlagEnabled("fixedDarknetGridAdjacencyMath")).toStrictEqual(true);
          throw new Error("boom-sync");
        }),
      ).toThrow("boom-sync");
      expect(isDarknetFlagEnabled("fixedDarknetGridAdjacencyMath")).toStrictEqual(false);

      // Nested overrides restore exact prior runtime values
      setDarknetFlag("darknetDiagnostics", true);
      withDarknetFlag("darknetDiagnostics", false, () => {
        expect(isDarknetFlagEnabled("darknetDiagnostics")).toStrictEqual(false);
        withDarknetFlag("darknetDiagnostics", true, () => {
          expect(isDarknetFlagEnabled("darknetDiagnostics")).toStrictEqual(true);
        });
        expect(isDarknetFlagEnabled("darknetDiagnostics")).toStrictEqual(false);
      });
      expect(isDarknetFlagEnabled("darknetDiagnostics")).toStrictEqual(true);
    });

    test("withDarknetFlagAsync stays active across await boundaries, supports nesting, and rolls back on rejection", async () => {
      const observed: boolean[] = [];
      const result = await withDarknetFlagAsync("strictDarknetTargetValidation", true, async () => {
        observed.push(isDarknetFlagEnabled("strictDarknetTargetValidation"));
        await Promise.resolve();
        observed.push(isDarknetFlagEnabled("strictDarknetTargetValidation"));
        await new Promise<void>((resolve) => setTimeout(resolve, 5));
        observed.push(isDarknetFlagEnabled("strictDarknetTargetValidation"));

        await withDarknetFlagAsync("strictDarknetTargetValidation", false, async () => {
          await Promise.resolve();
          observed.push(isDarknetFlagEnabled("strictDarknetTargetValidation"));
        });
        observed.push(isDarknetFlagEnabled("strictDarknetTargetValidation"));
        return 42;
      });

      expect(result).toStrictEqual(42);
      expect(observed).toStrictEqual([true, true, true, false, true]);
      expect(isDarknetFlagEnabled("strictDarknetTargetValidation")).toStrictEqual(false);

      // Async rejection rollback
      await expect(
        withDarknetFlagAsync("idempotentDarknetLoadPreserveTopology", true, async () => {
          await Promise.resolve();
          expect(isDarknetFlagEnabled("idempotentDarknetLoadPreserveTopology")).toStrictEqual(true);
          throw new Error("boom-async");
        }),
      ).rejects.toThrow("boom-async");
      expect(isDarknetFlagEnabled("idempotentDarknetLoadPreserveTopology")).toStrictEqual(false);

      // Synchronous throw inside async callback still rolls back override and preserves global hook visibility
      setGlobalDarknetFlags({ strictDarknetTargetValidation: true });
      await expect(
        withDarknetFlagAsync("strictDarknetTargetValidation", false, () => {
          expect(isDarknetFlagEnabled("strictDarknetTargetValidation")).toStrictEqual(false);
          throw new Error("boom-sync-in-async");
        }),
      ).rejects.toThrow("boom-sync-in-async");
      expect(isDarknetFlagEnabled("strictDarknetTargetValidation")).toStrictEqual(true);
    });

    test("runtime prototype-key and non-boolean guards never leak truthy Object.prototype properties or pollute overrides", async () => {
      const invalidFlags = ["", "toString", "valueOf", "constructor", "__proto__", "hasOwnProperty", "unknownFlag"];
      setGlobalDarknetFlags({ toString: true, constructor: true, unknownFlag: true });

      for (const rawKey of invalidFlags) {
        const forgedFlag = rawKey as unknown as DarknetFeatureFlag;
        expect(isDarknetFlagEnabled(forgedFlag)).toStrictEqual(false);

        setDarknetFlag(forgedFlag, true);
        expect(isDarknetFlagEnabled(forgedFlag)).toStrictEqual(false);

        const syncVal = withDarknetFlag(forgedFlag, true, () => {
          expect(isDarknetFlagEnabled(forgedFlag)).toStrictEqual(false);
          return "ok";
        });
        expect(syncVal).toStrictEqual("ok");

        const asyncVal = await withDarknetFlagAsync(forgedFlag, true, async () => {
          await Promise.resolve();
          expect(isDarknetFlagEnabled(forgedFlag)).toStrictEqual(false);
          return "ok-async";
        });
        expect(asyncVal).toStrictEqual("ok-async");
      }

      // Non-boolean runtime values passed to mutators are ignored rather than breaking strict boolean contract
      const bogusEnabled = "true" as unknown as boolean;
      setDarknetFlag("strictDarknetTargetValidation", bogusEnabled);
      expect(isDarknetFlagEnabled("strictDarknetTargetValidation")).toStrictEqual(false);
      withDarknetFlag("strictDarknetTargetValidation", bogusEnabled, () => {
        expect(isDarknetFlagEnabled("strictDarknetTargetValidation")).toStrictEqual(false);
      });
      await withDarknetFlagAsync("strictDarknetTargetValidation", bogusEnabled, async () => {
        await Promise.resolve();
        expect(isDarknetFlagEnabled("strictDarknetTargetValidation")).toStrictEqual(false);
      });
    });

    test("globalThis.__DARKNET_FLAGS__ precedence, non-boolean/null rejection, and prototype-pollution safety", () => {
      // Prototype-polluted __DARKNET_FLAGS__ on Object.prototype must be ignored by Object.hasOwn(globalThis, ...)
      const protoDescriptorKey = "__DARKNET_FLAGS__";
      Object.defineProperty(Object.prototype, protoDescriptorKey, {
        value: { strictDarknetTargetValidation: true, darknetDiagnostics: true },
        configurable: true,
        writable: true,
      });
      try {
        expect(isDarknetFlagEnabled("strictDarknetTargetValidation")).toStrictEqual(false);
        expect(isDarknetFlagEnabled("darknetDiagnostics")).toStrictEqual(false);
      } finally {
        Reflect.deleteProperty(Object.prototype, protoDescriptorKey);
      }

      // Basic global hook activates flag
      setGlobalDarknetFlags({ strictDarknetTargetValidation: true });
      expect(isDarknetFlagEnabled("strictDarknetTargetValidation")).toStrictEqual(true);
      expect(isDarknetFlagEnabled("darknetDiagnostics")).toStrictEqual(false);

      // Runtime override takes precedence over globalThis.__DARKNET_FLAGS__ in both directions
      setDarknetFlag("strictDarknetTargetValidation", false);
      expect(isDarknetFlagEnabled("strictDarknetTargetValidation")).toStrictEqual(false);
      resetDarknetFlags();
      expect(isDarknetFlagEnabled("strictDarknetTargetValidation")).toStrictEqual(true);

      // withDarknetFlag restores absence of runtime override so global hook remains visible afterwards
      withDarknetFlag("strictDarknetTargetValidation", false, () => {
        expect(isDarknetFlagEnabled("strictDarknetTargetValidation")).toStrictEqual(false);
      });
      expect(isDarknetFlagEnabled("strictDarknetTargetValidation")).toStrictEqual(true);
      setGlobalDarknetFlags({ strictDarknetTargetValidation: false });
      expect(isDarknetFlagEnabled("strictDarknetTargetValidation")).toStrictEqual(false);

      // Null-prototype object with own boolean property works via Object.hasOwn
      const nullProtoHook = Object.create(null) as Record<string, unknown>;
      nullProtoHook.darknetDiagnostics = true;
      setGlobalDarknetFlags(nullProtoHook);
      expect(isDarknetFlagEnabled("darknetDiagnostics")).toStrictEqual(true);

      // Inherited properties on __DARKNET_FLAGS__ must NOT activate flags
      const proto = { strictDarknetTargetValidation: true, darknetDiagnostics: true };
      const inheritedOnlyHook: unknown = Object.create(proto);
      setGlobalDarknetFlags(inheritedOnlyHook);
      expect(isDarknetFlagEnabled("strictDarknetTargetValidation")).toStrictEqual(false);
      expect(isDarknetFlagEnabled("darknetDiagnostics")).toStrictEqual(false);

      // Non-boolean values and invalid hook types safely fall back to defaults
      const malformedHooks: readonly unknown[] = [
        null,
        undefined,
        true,
        123,
        "true",
        () => ({ strictDarknetTargetValidation: true }),
        { strictDarknetTargetValidation: "true", darknetDiagnostics: 1, fixedDarknetGridAdjacencyMath: null },
      ];
      for (const hook of malformedHooks) {
        setGlobalDarknetFlags(hook);
        for (const flag of ALL_FLAGS) {
          expect(isDarknetFlagEnabled(flag)).toStrictEqual(false);
        }
      }
    });

    test("getDarkNetSave() schema stays completely invariant regardless of enabled flags", () => {
      DarknetState.storedCycles = 321;
      DarknetState.hasUsedHeartbleed = true;

      const baselineSave = getDarkNetSave();
      expect(Object.keys(baselineSave).sort()).toStrictEqual(["hasUsedHeartbleed", "storedCycles"]);

      setGlobalDarknetFlags({
        idempotentDarknetLoadPreserveTopology: true,
        strictDarknetTargetValidation: true,
        fixedDarknetGridAdjacencyMath: true,
        darknetDiagnostics: true,
        darknetSignalRelay: true,
        darknetRelayCacheBoost: true,
        darknetRelayPhishingBoost: true,
        darknetRelayRamReallocBoost: true,
        darknetRelayMigrationBoost: true,
        darknetRelayStockPromoBoost: true,
        darknetRelayStasisAccel: true,
        darknetRelayHeartbleedBoost: true,
        darknetRelayStormShield: true,
        darknetRelayLabyrinthBoost: true,
        darknetRelayTopologyOverlay: true,
        darknetRelayAuthBonus: true,
      });
      for (const flag of ALL_FLAGS) {
        setDarknetFlag(flag, true);
      }

      const flaggedSave = getDarkNetSave();
      expect(flaggedSave).toStrictEqual(baselineSave);
      expect(Object.keys(flaggedSave).sort()).toStrictEqual(["hasUsedHeartbleed", "storedCycles"]);
      expect(JSON.stringify(flaggedSave)).toStrictEqual('{"storedCycles":321,"hasUsedHeartbleed":true}');

      // Roundtrip loadDarkNet does not inject or mutate flag keys
      loadDarkNet(JSON.stringify(flaggedSave));
      expect(DarknetState.storedCycles).toStrictEqual(321);
      expect(DarknetState.hasUsedHeartbleed).toStrictEqual(true);
    });
  });

  describe("Layer-2 metadata extraction & backward-compatible re-exports", () => {
    test("labyrinth.ts and effects.ts re-export exact symbols from darknetLabyrinthMeta and darknetAuthUtils", () => {
      expect(LAB_CACHE_NAME_FROM_EFFECTS).toStrictEqual(LAB_CACHE_NAME);
      expect(labDataFromEffects).toBe(labData);
      expect(getLabyrinthServerNamesFromEffects).toBe(getLabyrinthServerNames);
      expect(isLabyrinthServerFromEffects).toBe(isLabyrinthServer);
      expect(getLabyrinthChaRequirementFromEffects).toBe(getLabyrinthChaRequirement);
      expect(getLabAugRewardFromEffects).toBe(getLabAugReward);
      expect(getLabyrinthDetailsFromEffects).toBe(getLabyrinthDetails);
      expect(getNetDepthFromEffects).toBe(getNetDepth);
      expect(isLocationStatusFromEffects).toBe(isLocationStatus);
      expect(assertLocationStatusFromEffects).toBe(assertLocationStatus);
      expect(hasFullDarknetAccessFromEffects).toBe(hasFullDarknetAccess);
    });

    test("isSpecialStationaryDarknetServer identifies darkweb and all 8 labyrinth servers only", () => {
      expect(isSpecialStationaryDarknetServer({ hostname: SpecialServers.DarkWeb })).toStrictEqual(true);
      const allLabs = getLabyrinthServerNames();
      expect(allLabs.length).toStrictEqual(8);
      for (const labName of allLabs) {
        expect(isSpecialStationaryDarknetServer({ hostname: labName })).toStrictEqual(true);
      }

      const movableHost = getFirstDarknetServerAdjacentToDarkWeb();
      expect(isSpecialStationaryDarknetServer({ hostname: movableHost })).toStrictEqual(false);
      expect(isSpecialStationaryDarknetServer({ hostname: SpecialServers.Home })).toStrictEqual(false);
      expect(isSpecialStationaryDarknetServer({ hostname: SpecialServers.CyberSecServer })).toStrictEqual(false);
      expect(isSpecialStationaryDarknetServer({ hostname: "" })).toStrictEqual(false);
      expect(isSpecialStationaryDarknetServer({ hostname: "toString" })).toStrictEqual(false);
    });
  });

  describe("Unified checkDarknetServer target & stationary validation", () => {
    test('preventUseOnStationaryServers: "nonFrozen" rejects darkweb and all 8 labs even if isStationary=false, BEFORE DirectConnectionRequired', () => {
      const darkweb = getDarknetServerOrThrow(SpecialServers.DarkWeb);
      const unconnectedCtx = makeCtxOnServer(SpecialServers.CyberSecServer);

      // darkweb with corrupted isStationary=false and even maxRam=0 must throw stationary BEFORE DirectConnectionRequired
      darkweb.isStationary = false;
      darkweb.maxRam = 0;
      try {
        expect(() =>
          checkDarknetServer(unconnectedCtx, SpecialServers.DarkWeb, {
            preventUseOnStationaryServers: "nonFrozen",
            requireDirectConnection: true,
          }),
        ).toThrow(`${SpecialServers.DarkWeb} is not a valid target: it is a stationary server.`);
        expect(() =>
          checkDarknetServer(unconnectedCtx, darkweb.ip, {
            preventUseOnStationaryServers: "nonFrozen",
            requireDirectConnection: true,
          }),
        ).toThrow(`${darkweb.ip} is not a valid target: it is a stationary server.`);
      } finally {
        darkweb.isStationary = true;
        darkweb.maxRam = 16;
      }

      // All 8 labyrinth servers with corrupted isStationary=false must throw stationary BEFORE DirectConnectionRequired
      const seenLabs = new Set<string>();
      for (let tier = 0; tier <= BN15_LAB_PROGRESSION_AUGS.length; tier++) {
        const labName = setupLabyrinthTier(tier);
        seenLabs.add(labName);
        const lab = getDarknetServerOrThrow(labName);
        lab.isStationary = false;
        try {
          const homeCtx = makeCtxOnServer(SpecialServers.Home);
          expect(() =>
            checkDarknetServer(homeCtx, labName, {
              preventUseOnStationaryServers: "nonFrozen",
              requireDirectConnection: true,
            }),
          ).toThrow(`${labName} is not a valid target: it is a stationary server.`);
          expect(() =>
            checkDarknetServer(homeCtx, lab.ip, {
              preventUseOnStationaryServers: "nonFrozen",
              requireDirectConnection: true,
            }),
          ).toThrow(`${lab.ip} is not a valid target: it is a stationary server.`);
        } finally {
          lab.isStationary = true;
        }
      }
      expect(Array.from(seenLabs).sort()).toStrictEqual(getLabyrinthServerNames().slice().sort());
    });

    test('preventUseOnStationaryServers: "nonFrozen" rejects non-special stationary servers with maxRam > 0, allows already-frozen maxRam === 0', () => {
      const movableHost = getFirstDarknetServerAdjacentToDarkWeb();
      const movable = getDarknetServerOrThrow(movableHost);
      const darkwebCtx = makeCtxOnServer(SpecialServers.DarkWeb);
      const homeCtx = makeCtxOnServer(SpecialServers.Home);

      // Stationary with maxRam > 0 -> rejected even from unconnected host BEFORE DirectConnectionRequired
      movable.isStationary = true;
      expect(movable.maxRam).toBeGreaterThan(0);
      expect(() =>
        checkDarknetServer(homeCtx, movableHost, {
          preventUseOnStationaryServers: "nonFrozen",
          requireDirectConnection: true,
        }),
      ).toThrow(`${movableHost} is not a valid target: it is a stationary server.`);

      // Already-frozen movable server (isStationary=true, maxRam=0) -> allowed when directly connected
      movable.maxRam = 0;
      const connectedResult = checkDarknetServer(darkwebCtx, movableHost, {
        preventUseOnStationaryServers: "nonFrozen",
        requireDirectConnection: true,
      });
      expect(connectedResult.success).toStrictEqual(true);
      if (connectedResult.success) {
        expect(connectedResult.server).toBe(movable);
      }

      // Already-frozen movable server still requires direct connection when unconnected
      const unconnectedResult = checkDarknetServer(homeCtx, movableHost, {
        preventUseOnStationaryServers: "nonFrozen",
        requireDirectConnection: true,
      });
      expect(unconnectedResult).toStrictEqual({
        success: false,
        code: ResponseCodeEnum.DirectConnectionRequired,
        message: GenericResponseMessage.DirectConnectionRequired,
      });
    });

    test("preventUseOnStationaryServers: true respects strictDarknetTargetValidation OFF (vanilla) vs ON (hardened) for corrupted darkweb and lab", () => {
      const darkweb = getDarknetServerOrThrow(SpecialServers.DarkWeb);
      const labNeighbor = findNeighborConnectedToLabyrinth();
      const lab = getDarknetServerOrThrow(SpecialServers.NormalLab);
      const homeCtx = makeCtxOnServer(SpecialServers.Home);
      const labNeighborCtx = makeCtxOnServer(labNeighbor);

      darkweb.isStationary = false;
      lab.isStationary = false;
      try {
        // Flag OFF (default vanilla): corrupted isStationary=false is NOT blocked as stationary
        expect(isDarknetFlagEnabled("strictDarknetTargetValidation")).toStrictEqual(false);
        const darkwebOff = checkDarknetServer(homeCtx, SpecialServers.DarkWeb, {
          preventUseOnStationaryServers: true,
          requireDirectConnection: true,
        });
        expect(darkwebOff.success).toStrictEqual(true);

        const labOff = checkDarknetServer(labNeighborCtx, SpecialServers.NormalLab, {
          preventUseOnStationaryServers: true,
          requireDirectConnection: true,
        });
        expect(labOff.success).toStrictEqual(true);

        // Flag ON: corrupted isStationary=false on darkweb/lab MUST be rejected BEFORE DirectConnectionRequired
        withDarknetFlag("strictDarknetTargetValidation", true, () => {
          expect(() =>
            checkDarknetServer(homeCtx, SpecialServers.DarkWeb, {
              preventUseOnStationaryServers: true,
              requireDirectConnection: true,
            }),
          ).toThrow(`${SpecialServers.DarkWeb} is not a valid target: it is a stationary server.`);

          expect(() =>
            checkDarknetServer(homeCtx, darkweb.ip, {
              preventUseOnStationaryServers: true,
              requireDirectConnection: true,
            }),
          ).toThrow(`${darkweb.ip} is not a valid target: it is a stationary server.`);

          expect(() =>
            checkDarknetServer(homeCtx, SpecialServers.NormalLab, {
              preventUseOnStationaryServers: true,
              requireDirectConnection: true,
            }),
          ).toThrow(`${SpecialServers.NormalLab} is not a valid target: it is a stationary server.`);

          expect(() =>
            checkDarknetServer(labNeighborCtx, lab.ip, {
              preventUseOnStationaryServers: true,
              requireDirectConnection: true,
            }),
          ).toThrow(`${lab.ip} is not a valid target: it is a stationary server.`);

          // Normal movable server remains valid under strictDarknetTargetValidation
          const movableHost = getFirstDarknetServerAdjacentToDarkWeb();
          const darkwebCtx = makeCtxOnServer(SpecialServers.DarkWeb);
          const movableOn = checkDarknetServer(darkwebCtx, movableHost, {
            preventUseOnStationaryServers: true,
            requireDirectConnection: true,
          });
          expect(movableOn.success).toStrictEqual(true);
        });
      } finally {
        darkweb.isStationary = true;
        lab.isStationary = true;
      }
    });

    test("requireSession preserves self-host early-out by both hostname and IP while still rejecting unauthenticated neighbors", () => {
      const movableHost = getFirstDarknetServerAdjacentToDarkWeb();
      const movable = getDarknetServerOrThrow(movableHost);
      const selfCtx = makeCtxOnServer(movableHost);

      expect(
        checkDarknetServer(selfCtx, movableHost, {
          requireAdminRights: true,
          requireSession: true,
        }).success,
      ).toStrictEqual(true);
      expect(
        checkDarknetServer(selfCtx, movable.ip, {
          requireAdminRights: true,
          requireSession: true,
        }).success,
      ).toStrictEqual(true);

      // From darkweb targeting movable without session -> still fails with AuthFailure
      movable.hasAdminRights = true;
      const darkwebCtx = makeCtxOnServer(SpecialServers.DarkWeb);
      const unauthed = checkDarknetServer(darkwebCtx, movable.ip, {
        requireAdminRights: true,
        requireSession: true,
      });
      expect(unauthed).toStrictEqual({
        success: false,
        code: ResponseCodeEnum.AuthFailure,
        message: GenericResponseMessage.AuthFailure,
      });
    });
  });

  describe("Site #6 fix — induceServerMigration IP targeting from non-Darknet host & self-targeting", () => {
    test("targeting an unconnected Darknet server by IP from home returns clean DirectConnectionRequired without throwing", async () => {
      const targetHost = getFirstDarknetServerAdjacentToDarkWeb();
      const target = getDarknetServerOrThrow(targetHost);
      const nsHome = getNS(SpecialServers.Home);

      const result = await nsHome.dnet.induceServerMigration(target.ip);
      expect(result.success).toStrictEqual(false);
      expect(result.code).toStrictEqual(ResponseCodeEnum.DirectConnectionRequired);
      expect(result.message).toStrictEqual(GenericResponseMessage.DirectConnectionRequired);
    });

    test("targeting a directly connected movable Darknet server by IP from home or CSEC succeeds cleanly instead of crashing with getDarknetServerOrThrow", async () => {
      const targetHost = getFirstDarknetServerAdjacentToDarkWeb();
      const target = getDarknetServerOrThrow(targetHost);
      const home = GetServerOrThrow(SpecialServers.Home);
      connectServers(home, target);

      const nsHome = getNS(SpecialServers.Home);
      const result = await nsHome.dnet.induceServerMigration(target.ip);
      expect(result.success).toStrictEqual(true);
      expect(result.code).toStrictEqual(ResponseCodeEnum.Success);
      expect(result.progress).toBeGreaterThan(0);

      // Also verify from a non-home non-Darknet host (CSEC) connected to a movable Darknet server
      const secondTargetHost = getFirstDarknetServerAdjacentToDarkWeb();
      const secondTarget = getDarknetServerOrThrow(secondTargetHost);
      const csec = GetServerOrThrow(SpecialServers.CyberSecServer);
      connectServers(csec, secondTarget);
      const nsCsec = getNS(SpecialServers.CyberSecServer);
      const csecResult = await nsCsec.dnet.induceServerMigration(secondTarget.ip);
      expect(csecResult.success).toStrictEqual(true);
      expect(csecResult.code).toStrictEqual(ResponseCodeEnum.Success);
      expect(csecResult.progress).toBeGreaterThan(0);
    });

    test("targeting corrupted darkweb or labyrinth (isStationary=false) by IP does not crash when flag OFF, and throws stationary when strictDarknetTargetValidation is ON", async () => {
      const darkweb = getDarknetServerOrThrow(SpecialServers.DarkWeb);
      const labNeighborHost = findNeighborConnectedToLabyrinth();
      const lab = getDarknetServerOrThrow(SpecialServers.NormalLab);
      const exceptionAlertSpy = jest.spyOn(ExceptionAlert, "exceptionAlert").mockImplementation(() => {});
      darkweb.isStationary = false;
      lab.isStationary = false;
      try {
        const nsHome = getNS(SpecialServers.Home);
        const nsLabNeighbor = getNS(labNeighborHost);

        // Flag OFF: no Site #6 crash ("Server home is not a darknet server."), reaches moveDarknetServer
        // which refuses to move darkweb (exceptionAlert x1) and reports Forbidden (Wave Q17-B migrated check)
        const offResult = await nsHome.dnet.induceServerMigration(darkweb.ip);
        expect(offResult.success).toStrictEqual(false);
        expect(offResult.code).toStrictEqual(ResponseCodeEnum.Forbidden);
        expect(exceptionAlertSpy).toHaveBeenCalledTimes(1);

        // Flag OFF on corrupted lab from unconnected home returns DirectConnectionRequired (vanilla)
        const offLabUnconnected = await nsHome.dnet.induceServerMigration(lab.ip);
        expect(offLabUnconnected.success).toStrictEqual(false);
        expect(offLabUnconnected.code).toStrictEqual(ResponseCodeEnum.DirectConnectionRequired);

        // Flag ON: hardened target validation blocks darkweb & lab even when isStationary=false without reaching moveDarknetServer
        exceptionAlertSpy.mockClear();
        await withDarknetFlagAsync("strictDarknetTargetValidation", true, async () => {
          expect(() => nsHome.dnet.induceServerMigration(darkweb.ip)).toThrow(
            `${darkweb.ip} is not a valid target: it is a stationary server.`,
          );
          expect(() => nsHome.dnet.induceServerMigration(lab.ip)).toThrow(
            `${lab.ip} is not a valid target: it is a stationary server.`,
          );
          expect(() => nsLabNeighbor.dnet.induceServerMigration(SpecialServers.NormalLab)).toThrow(
            `${SpecialServers.NormalLab} is not a valid target: it is a stationary server.`,
          );
          expect(() => nsLabNeighbor.dnet.induceServerMigration(lab.ip)).toThrow(
            `${lab.ip} is not a valid target: it is a stationary server.`,
          );
          await Promise.resolve();
        });
        expect(exceptionAlertSpy).not.toHaveBeenCalled();
      } finally {
        darkweb.isStationary = true;
        lab.isStationary = true;
      }
    });

    test("self-targeting induceServerMigration by hostname or IP from a Darknet server still rejects cleanly", async () => {
      const host = getFirstDarknetServerAdjacentToDarkWeb();
      const nsDnet = getNS(host);

      const byHostname = await nsDnet.dnet.induceServerMigration(nsDnet.getHostname());
      expect(byHostname.success).toStrictEqual(false);
      expect(byHostname.code).toStrictEqual(ResponseCodeEnum.DirectConnectionRequired);
      expect(byHostname.message).toContain("Cannot induce migration on a script's own server");

      const byIp = await nsDnet.dnet.induceServerMigration(nsDnet.getIP());
      expect(byIp.success).toStrictEqual(false);
      expect(byIp.code).toStrictEqual(ResponseCodeEnum.DirectConnectionRequired);
      expect(byIp.message).toContain("Cannot induce migration on a script's own server");
    });
  });

  describe("Netscript convergence parity — freezeServer, labreport, labradar, isDarknetServer", () => {
    test("freezeServer preserves exact error messages, DirectConnectionRequired log format, and idempotent re-freeze", () => {
      const darkweb = getDarknetServerOrThrow(SpecialServers.DarkWeb);
      const movableHost = getFirstDarknetServerAdjacentToDarkWeb();
      const movable = getDarknetServerOrThrow(movableHost);
      const unconnected = getAllMovableDarknetServers().find(
        (s) => s.hostname !== movableHost && !darkweb.serversOnNetwork.includes(s.hostname),
      );
      if (!unconnected) {
        throw new Error("Expected at least one movable darknet server not connected to darkweb");
      }

      const { ws, ns: nsDarkweb } = getWorkerScriptAndNS(SpecialServers.DarkWeb);

      // Stationary rejection on darkweb and lab
      expect(() => nsDarkweb.dnet.freezeServer(SpecialServers.DarkWeb)).toThrow(
        `${SpecialServers.DarkWeb} is not a valid target: it is a stationary server.`,
      );
      expect(() => nsDarkweb.dnet.freezeServer(SpecialServers.NormalLab)).toThrow(
        `${SpecialServers.NormalLab} is not a valid target: it is a stationary server.`,
      );

      // Unconnected movable server (even with backdoor/stasis link) logs exact DirectConnectionRequired message
      unconnected.backdoorInstalled = true;
      const unconnectedResult = nsDarkweb.dnet.freezeServer(unconnected.hostname);
      expect(unconnectedResult).toStrictEqual({
        success: false,
        code: ResponseCodeEnum.DirectConnectionRequired,
        message: GenericResponseMessage.DirectConnectionRequired,
      });
      expect(
        ws.scriptRef.logs.some(
          (line) =>
            typeof line === "string" &&
            line.includes(
              `${unconnected.hostname} is not connected to the current server ${SpecialServers.DarkWeb}. It may have moved.`,
            ),
        ),
      ).toStrictEqual(true);

      // Freeze connected movable server and verify idempotent re-freeze
      const freeze1 = nsDarkweb.dnet.freezeServer(movableHost);
      expect(freeze1).toStrictEqual({
        success: true,
        code: ResponseCodeEnum.Success,
        message: GenericResponseMessage.Success,
      });
      expect(movable.maxRam).toStrictEqual(0);
      expect(movable.isStationary).toStrictEqual(true);
      expect(
        ws.scriptRef.logs.some((line) => typeof line === "string" && line.includes(`Froze ${movable.hostname}`)),
      ).toStrictEqual(true);

      const freeze2 = nsDarkweb.dnet.freezeServer(movable.ip);
      expect(freeze2).toStrictEqual({
        success: true,
        code: ResponseCodeEnum.Success,
        message: GenericResponseMessage.Success,
      });
      expect(movable.maxRam).toStrictEqual(0);
    });

    test("labreport and labradar preserve non-darknet throws, missing-lab messages, disconnected messages, and connected success", async () => {
      // Running on non-darknet server throws
      const nsHome = getNS(SpecialServers.Home);
      await expect(nsHome.dnet.labreport()).rejects.toContain("This API can only be used on a darknet server");
      await expect(nsHome.dnet.labradar()).rejects.toContain("This API can only be used on a darknet server");

      // Running on darkweb (not directly connected to lab) returns disconnected
      const nsDarkweb = getNS(SpecialServers.DarkWeb);
      expect(await nsDarkweb.dnet.labreport()).toStrictEqual({
        success: false,
        message: "You feel disconnected...",
      });
      expect(await nsDarkweb.dnet.labradar()).toStrictEqual({
        success: false,
        message: "You feel disconnected...",
      });

      // Running on neighbor connected to lab succeeds
      const neighborHost = findNeighborConnectedToLabyrinth();
      const nsNeighbor = getNS(neighborHost);
      const report: unknown = await nsNeighbor.dnet.labreport();
      expect(isLocationStatus(report)).toStrictEqual(true);
      const radar = (await nsNeighbor.dnet.labradar()) as Result;
      expect(radar.success).toStrictEqual(true);
      expect(radar.message).toContain("@");

      // Without full darknet access (no BN15/SF15, only DarkscapeNavigator.exe), lab is null -> lost / blind
      Player.bitNodeN = 1;
      Player.sourceFiles.delete(15);
      expect(await nsDarkweb.dnet.labreport()).toStrictEqual({
        success: false,
        message: "You feel lost...",
      });
      expect(await nsDarkweb.dnet.labradar()).toStrictEqual({
        success: false,
        message: "You feel blind...",
      });
    });

    test("isDarknetServer preserves parity across default host, hostnames, IPs, non-darknet, offline, and missing hosts", () => {
      const darkweb = getDarknetServerOrThrow(SpecialServers.DarkWeb);
      const movableHost = getFirstDarknetServerAdjacentToDarkWeb();
      const movable = getDarknetServerOrThrow(movableHost);
      const lab = getDarknetServerOrThrow(SpecialServers.NormalLab);
      const home = GetServerOrThrow(SpecialServers.Home);

      const nsHome = getNS(SpecialServers.Home);
      const nsDarkweb = getNS(SpecialServers.DarkWeb);
      const nsMovable = getNS(movableHost);

      expect(nsHome.dnet.isDarknetServer()).toStrictEqual(false);
      expect(nsDarkweb.dnet.isDarknetServer()).toStrictEqual(true);
      expect(nsMovable.dnet.isDarknetServer()).toStrictEqual(true);

      expect(nsHome.dnet.isDarknetServer(SpecialServers.DarkWeb)).toStrictEqual(true);
      expect(nsHome.dnet.isDarknetServer(darkweb.ip)).toStrictEqual(true);
      expect(nsHome.dnet.isDarknetServer(movableHost)).toStrictEqual(true);
      expect(nsHome.dnet.isDarknetServer(movable.ip)).toStrictEqual(true);
      expect(nsHome.dnet.isDarknetServer(SpecialServers.NormalLab)).toStrictEqual(true);
      expect(nsHome.dnet.isDarknetServer(lab.ip)).toStrictEqual(true);

      expect(nsDarkweb.dnet.isDarknetServer(SpecialServers.Home)).toStrictEqual(false);
      expect(nsDarkweb.dnet.isDarknetServer(home.ip)).toStrictEqual(false);
      expect(nsDarkweb.dnet.isDarknetServer(SpecialServers.CyberSecServer)).toStrictEqual(false);
      expect(nsDarkweb.dnet.isDarknetServer("non-existent-server")).toStrictEqual(false);

      DarknetState.offlineServers.add("offline-dnet-host");
      DarknetState.offlineServers.add("0.0.0.0");
      expect(nsDarkweb.dnet.isDarknetServer("offline-dnet-host")).toStrictEqual(false);
      expect(nsDarkweb.dnet.isDarknetServer("0.0.0.0")).toStrictEqual(false);
      expect(() => nsDarkweb.dnet.isDarknetServer({} as unknown as string)).toThrow("host expected to be a string");
    });
  });
});
