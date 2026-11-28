import { CompletedProgramName } from "@enums";
import { Player } from "@player";
import { clearDarknet, populateDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import {
  addLowLevelServersIfNeeded,
  addRandomDarknetServers,
  balanceDarknetServers,
  freezeServer,
} from "../../src/DarkNet/controllers/NetworkMovement";
import { MAX_NET_DEPTH, ModelIds, NET_WIDTH } from "../../src/DarkNet/Enums";
import { getDarkscapeNavigator } from "../../src/DarkNet/effects/effects";
import { DnetServerBuilder, generateDarknetServerName } from "../../src/DarkNet/models/DarknetServerOptions";
import { DarknetState, prestigeDarknetState } from "../../src/DarkNet/models/DarknetStateStore";
import { getLabyrinthServerNames, getNetDepth } from "../../src/DarkNet/utils/darknetLabyrinthMeta";
import {
  getAllDarknetServers,
  getAllMovableDarknetServers,
  getAllOpenPositions,
} from "../../src/DarkNet/utils/darknetNetworkUtils";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { NetscriptPorts } from "../../src/NetscriptPort";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { DeleteServer, GetAllServers, GetServer } from "../../src/Server/AllServers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { purchaseServer } from "../../src/Server/ServerPurchases";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import * as ExceptionAlert from "../../src/utils/helpers/exceptionAlert";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

describe("Darknet Stability Wave PR-D4 — Bugs #3, #4, #17 (Recursion & Name Collision Guards)", () => {
  beforeAll(() => {
    initGameEnvironment();
  });

  function resetState(): void {
    DarknetState.mutationLock?.();
    prestigeWorkerScripts();
    cancelAllPendingSpawns();
    NetscriptPorts.clear();
    if (GetAllServers(true).length > 0) {
      for (const labName of getLabyrinthServerNames()) {
        const lab = GetServer(labName);
        if (lab && !lab.maxRam) {
          lab.maxRam = 128;
        }
      }
      const darkweb = GetServer(SpecialServers.DarkWeb);
      if (darkweb && !darkweb.maxRam) {
        darkweb.maxRam = 16;
      }
      try {
        clearDarknet();
      } catch {
        // Ignore teardown when currentServer is unavailable
      }
    }
    prestigeDarknetState(true);
  }

  beforeEach(() => {
    resetState();
    setupBasicTestingEnvironment();
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    jest.spyOn(SnackbarEvents, "emit").mockImplementation(() => {});
    jest.spyOn(ExceptionAlert, "exceptionAlert").mockImplementation(() => {});
    Player.sourceFiles.set(15, 1);
    getDarkscapeNavigator();
    Player.getHomeComputer().programs.push(CompletedProgramName.formulas);
    Player.money = 1e15;
  });

  afterEach(() => {
    resetState();
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  describe("Bug #3 — getAllOpenPositions invalid, non-finite, fractional, and out-of-range depth guards", () => {
    test("returns [] cleanly for NaN, Infinity, and -Infinity depths without stack overflow", () => {
      const invalidRanges: ReadonlyArray<[number, number]> = [
        [Number.NaN, 3],
        [0, Number.NaN],
        [Number.NaN, Number.NaN],
        [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY],
        [Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY],
        [Number.POSITIVE_INFINITY, 3],
        [0, Number.NEGATIVE_INFINITY],
        [Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY],
      ];

      for (const [minDepth, maxDepth] of invalidRanges) {
        expect(() => getAllOpenPositions(minDepth, maxDepth)).not.toThrow();
        expect(getAllOpenPositions(minDepth, maxDepth)).toStrictEqual([]);
      }
    });

    test("handles huge out-of-range finite depths (>= MAX_NET_DEPTH, 1e9, -1e9) without stack overflow and returns valid grid coordinates", () => {
      const netDepth = getNetDepth();
      expect(netDepth).toBeGreaterThan(0);

      const extremeRanges: ReadonlyArray<[number, number]> = [
        [1e9, 1e9],
        [-1e9, -1e9],
        [MAX_NET_DEPTH + 10, MAX_NET_DEPTH + 20],
        [-500, -400],
        [1e9, -1e9],
      ];

      for (const [minDepth, maxDepth] of extremeRanges) {
        let positions: [number, number][] = [];
        expect(() => {
          positions = getAllOpenPositions(minDepth, maxDepth);
        }).not.toThrow();
        expect(positions.length).toBeGreaterThan(0);
        for (const [depth, offset] of positions) {
          expect(Number.isInteger(depth)).toStrictEqual(true);
          expect(Number.isInteger(offset)).toStrictEqual(true);
          expect(depth).toBeGreaterThanOrEqual(0);
          expect(depth).toBeLessThan(netDepth);
          expect(offset).toBeGreaterThanOrEqual(0);
          expect(offset).toBeLessThan(NET_WIDTH);
          expect(DarknetState.Network[depth][offset]).toBeNull();
        }
      }
    });

    test("handles fractional depths cleanly without skipping valid integer rows and preserves exact valid-range output", () => {
      clearDarknet();
      // Empty grid: row 1 has all NET_WIDTH slots open
      const fractionalResult = getAllOpenPositions(1.5, 1.5);
      expect(fractionalResult.length).toStrictEqual(NET_WIDTH);
      expect(fractionalResult.every(([depth]) => depth === 1)).toStrictEqual(true);

      // Valid integer range produces exact row-major open slots
      const exactRange = getAllOpenPositions(1, 2);
      const expected: [number, number][] = [];
      for (let x = 1; x <= 2; x++) {
        for (let y = 0; y < NET_WIDTH; y++) {
          expected.push([x, y]);
        }
      }
      expect(exactRange).toStrictEqual(expected);

      // Full grid returns [] cleanly
      const filler = DnetServerBuilder({
        name: "dnet-bug3-filler",
        password: "pw",
        modelId: ModelIds.NoPassword,
        staticPasswordHint: "h",
        depth: 0,
        leftOffset: 0,
        difficulty: 0,
        preventBlockedRam: true,
      });
      const netDepth = getNetDepth();
      for (let x = 0; x < netDepth; x++) {
        for (let y = 0; y < NET_WIDTH; y++) {
          DarknetState.Network[x][y] = filler;
        }
      }
      expect(getAllOpenPositions(0, 3)).toStrictEqual([]);
      expect(getAllOpenPositions(2, 2)).toStrictEqual([]);
      DeleteServer(filler.hostname);
    });
  });

  describe("Bug #4 — addLowLevelServersIfNeeded saturated low-level rows & full-grid recursion guard", () => {
    test("terminates cleanly without RangeError when row 0 and rows 0..3 are saturated while low-level server counts are below threshold", () => {
      const movable = getAllMovableDarknetServers();
      expect(movable.length).toBeGreaterThan(0);

      // Saturate every cell in rows 0..3 using frozen high-depth server references so
      // serversConnectedToDarkweb.length <= 3 and lowLevelServers.length < 0.7 * 32,
      // while NO open slots exist in row 0 or rows 0..3.
      clearDarknet();
      const blocker = DnetServerBuilder({
        name: "dnet-bug4-blocker",
        password: "pw",
        modelId: ModelIds.NoPassword,
        staticPasswordHint: "h",
        depth: 5,
        leftOffset: 0,
        difficulty: 5,
        preventBlockedRam: true,
      });
      freezeServer(blocker);

      for (let x = 0; x <= 3; x++) {
        for (let y = 0; y < NET_WIDTH; y++) {
          DarknetState.Network[x][y] = blocker;
        }
      }

      expect(getAllDarknetServers().filter((s) => s.depth === 0).length).toStrictEqual(0);
      expect(getAllDarknetServers().filter((s) => s.depth <= 3).length).toBeLessThan(4 * NET_WIDTH * 0.7);
      expect(() => addLowLevelServersIfNeeded()).not.toThrow();

      // Also verify when the ENTIRE active grid (0..getNetDepth()-1) is saturated
      const netDepth = getNetDepth();
      for (let x = 0; x < netDepth; x++) {
        for (let y = 0; y < NET_WIDTH; y++) {
          DarknetState.Network[x][y] = blocker;
        }
      }
      expect(getAllOpenPositions(0, netDepth - 1)).toStrictEqual([]);
      expect(() => addLowLevelServersIfNeeded()).not.toThrow();
      expect(() => balanceDarknetServers()).not.toThrow();
    });

    test("terminates cleanly without RangeError when DarknetState.Network has no rows available", () => {
      clearDarknet();
      const originalNetwork = DarknetState.Network;
      try {
        DarknetState.Network = [];
        expect(getAllOpenPositions(0, 3)).toStrictEqual([]);
        expect(() => addLowLevelServersIfNeeded()).not.toThrow();
      } finally {
        DarknetState.Network = originalNetwork;
      }
    });

    test("still populates low-level servers normally when open slots exist", () => {
      clearDarknet();
      populateDarknet();
      const depthZeroCount = getAllDarknetServers().filter((s) => s.depth === 0).length;
      const lowLevelCount = getAllDarknetServers().filter((s) => s.depth <= 3).length;
      expect(depthZeroCount).toBeGreaterThan(3);
      expect(lowLevelCount / (4 * NET_WIDTH)).toBeGreaterThanOrEqual(0.7);
    });
  });

  describe("Bug #17 — generateDarknetServerName offlineServers hostname collision guard", () => {
    test("skips offlineServers hostname that collides with an existing purchased server and does not crash DnetServerBuilder or addRandomDarknetServers", () => {
      const collidingHost = "dnet-purchased-collision";
      purchaseServer(collidingHost, 8);
      expect(GetServer(collidingHost)).not.toBeNull();

      // Put an IP + ONLY the colliding hostname in offlineServers
      DarknetState.offlineServers = new Set<string>(["10.20.30.40", collidingHost]);

      // Bias Math.random() to enter the < 0.03 offline-reuse branch (both directly and after DnetServerBuilder's setup calls)
      let callIndex = 0;
      const randSpy = jest.spyOn(Math, "random").mockImplementation(() => {
        callIndex++;
        if (callIndex <= 8) {
          return 0.001;
        }
        return ((callIndex * 0.17) % 0.9) + 0.05;
      });

      try {
        const generated = generateDarknetServerName();
        expect(generated).not.toStrictEqual(collidingHost);
        expect(GetServer(generated)).toBeNull();

        // Reset sequence so DnetServerBuilder / addRandomDarknetServers also hits the offline-reuse collision path
        callIndex = 0;
        expect(() => addRandomDarknetServers(1, 0, true)).not.toThrow();
      } finally {
        randSpy.mockRestore();
      }
    });

    test("skips colliding offline hostname and reuses the next valid unused offline hostname with zero extra RNG calls", () => {
      const collidingHost = "dnet-owned-collision-2";
      purchaseServer(collidingHost, 8);
      expect(GetServer(collidingHost)).not.toBeNull();
      const validReusableHost = "dnet-reusable-offline-node";
      expect(GetServer(validReusableHost)).toBeNull();

      DarknetState.offlineServers = new Set<string>(["", "10.0.0.1", collidingHost, "10.0.0.2", validReusableHost]);

      const randSpy = jest.spyOn(Math, "random").mockReturnValue(0.0);
      try {
        const generated = generateDarknetServerName();
        expect(generated).toStrictEqual(validReusableHost);
        expect(randSpy).toHaveBeenCalledTimes(2);
      } finally {
        randSpy.mockRestore();
      }
    });

    test("preserves exact vanilla reuse and RNG call count (2 calls) when offline hostname does not collide", () => {
      const cleanOfflineHost = "dnet-clean-offline-reuse";
      expect(GetServer(cleanOfflineHost)).toBeNull();
      DarknetState.offlineServers = new Set<string>(["10.0.0.9", cleanOfflineHost]);

      const randSpy = jest.spyOn(Math, "random").mockReturnValue(0.01);
      try {
        const generated = generateDarknetServerName();
        expect(generated).toStrictEqual(cleanOfflineHost);
        expect(randSpy).toHaveBeenCalledTimes(2);
      } finally {
        randSpy.mockRestore();
      }
    });
  });
});
