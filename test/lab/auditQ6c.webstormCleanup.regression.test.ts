import { jest } from "@jest/globals";
import { Player } from "@player";
import { resetDarknetFlags } from "../../src/DarkNet/DarknetFeatureFlags";
import { clearDarknet, populateDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import * as NetworkMovement from "../../src/DarkNet/controllers/NetworkMovement";
import { getDarkscapeNavigator } from "../../src/DarkNet/effects/effects";
import { getLabyrinthServerNames } from "../../src/DarkNet/effects/labyrinth";
import { launchWebstorm } from "../../src/DarkNet/effects/webstorm";
import { DarknetEvents, DarknetState, prestigeDarknetState } from "../../src/DarkNet/models/DarknetStateStore";
import { getAllMovableDarknetServers } from "../../src/DarkNet/utils/darknetNetworkUtils";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { NetscriptPorts } from "../../src/NetscriptPort";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { GetServer } from "../../src/Server/AllServers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import * as ExceptionAlert from "../../src/utils/helpers/exceptionAlert";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

describe("Wave Q6-6 — launchWebstorm() timer cleanup & cancellation race regression", () => {
  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    resetDarknetFlags();
    setupBasicTestingEnvironment();
    prestigeDarknetState(true);
    Player.bitNodeN = 1;
    Player.sourceFiles.set(15, 1);
    getDarkscapeNavigator();
    clearDarknet();
    populateDarknet();
    jest.spyOn(ExceptionAlert, "exceptionAlert").mockImplementation(() => {});
  });

  afterEach(() => {
    DarknetState.mutationLock?.();
    prestigeWorkerScripts();
    workerScripts.clear();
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
    prestigeDarknetState(true);
    resetDarknetFlags();
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test("cancelling mutationLock clears active sleep setTimeout immediately (0 leaked timers) across initial and mid-storm phases", async () => {
    jest.useFakeTimers();

    // 1. Cancel during initial 5000ms approach wait
    const p1 = launchWebstorm(true);
    expect(DarknetState.mutationLock).not.toBeNull();
    expect(jest.getTimerCount()).toBe(1);

    const savedLock = DarknetState.mutationLock;
    DarknetState.mutationLock?.();
    await p1;

    expect(DarknetState.mutationLock).toBeNull();
    expect(jest.getTimerCount()).toBe(0);

    // Idempotent second call on stale lock reference must not throw or emit extra events
    const extraEmitSpy = jest.fn();
    const unsubExtra = DarknetEvents.subscribe(extraEmitSpy);
    try {
      savedLock?.();
      expect(extraEmitSpy).not.toHaveBeenCalled();
    } finally {
      unsubExtra();
    }

    // 2. Cancel mid-storm after phase 1 completes (during first 4000ms wave wait)
    const addSpy = jest.spyOn(NetworkMovement, "addRandomDarknetServers");
    const balanceSpy = jest.spyOn(NetworkMovement, "balanceDarknetServers");
    const p2 = launchWebstorm(true);
    await jest.advanceTimersByTimeAsync(5000);
    expect(DarknetState.mutationLock).not.toBeNull();
    expect(jest.getTimerCount()).toBe(1);
    expect(addSpy).not.toHaveBeenCalled();

    // Cancel via prestigeDarknetState() (real caller path)
    prestigeDarknetState(false);
    await p2;

    expect(DarknetState.mutationLock).toBeNull();
    expect(jest.getTimerCount()).toBe(0);
    expect(addSpy).not.toHaveBeenCalled();
    expect(balanceSpy).not.toHaveBeenCalled();
  });

  test("synchronous DarknetEvents cancellation during launchWebstorm emits 0 unhandled rejections, skips post-cancel toast, and leaves 0 pending timers", async () => {
    const unhandledRejections: unknown[] = [];
    const onUnhandledRejection = (reason: unknown): void => {
      unhandledRejections.push(reason);
    };
    process.on("unhandledRejection", onUnhandledRejection);

    const toastSpy = jest.fn();
    const unsubToast = SnackbarEvents.subscribe(toastSpy);
    let cancelCount = 0;
    const unsubCancel = DarknetEvents.subscribe(() => {
      if (cancelCount === 0 && DarknetState.mutationLock) {
        cancelCount += 1;
        DarknetState.mutationLock();
      }
    });

    try {
      // 1. One-shot listener cancels mutationLock synchronously on acquire (suppressToast = true)
      jest.useFakeTimers();
      const p = launchWebstorm(true);
      await p;

      expect(cancelCount).toBe(1);
      expect(DarknetState.mutationLock).toBeNull();
      expect(jest.getTimerCount()).toBe(0);

      // 2. Same synchronous cancellation with suppressToast = false must NOT fire post-cancel toast or leak timers
      cancelCount = 0;
      const pWithToast = launchWebstorm(false);
      await pWithToast;

      expect(cancelCount).toBe(1);
      expect(DarknetState.mutationLock).toBeNull();
      expect(toastSpy).not.toHaveBeenCalled();
      expect(jest.getTimerCount()).toBe(0);

      // 3. Even if a second DarknetEvents listener throws right after the first listener cancelled mutationLock,
      // launchWebstorm rejects ONLY with the listener error and NEVER creates an orphaned Symbol(cancelled) rejection!
      cancelCount = 0;
      const unsubThrow = DarknetEvents.subscribe(() => {
        throw new Error("listener-boom");
      });
      try {
        await expect(launchWebstorm(true)).rejects.toThrow("listener-boom");
      } finally {
        unsubThrow();
      }

      expect(DarknetState.mutationLock).toBeNull();
      expect(jest.getTimerCount()).toBe(0);

      // 4. Cancelling during an active sleep when a DarknetEvents listener throws still settles launchWebstorm (no hang!) and clears the timer
      unsubCancel();
      const activeStorm = launchWebstorm(true);
      expect(jest.getTimerCount()).toBe(1);
      const unsubCancelThrow = DarknetEvents.subscribe(() => {
        throw new Error("cancel-listener-boom");
      });
      try {
        expect(() => DarknetState.mutationLock?.()).toThrow("cancel-listener-boom");
      } finally {
        unsubCancelThrow();
      }
      await activeStorm;
      expect(DarknetState.mutationLock).toBeNull();
      expect(jest.getTimerCount()).toBe(0);

      jest.useRealTimers();
      await new Promise<void>((resolve) => {
        setImmediate(resolve);
      });
      expect(unhandledRejections).toStrictEqual([]);
    } finally {
      unsubCancel();
      unsubToast();
      process.off("unhandledRejection", onUnhandledRejection);
    }
  });

  test("normal uncancelled launchWebstorm completes cleanly, moves servers, emits acquire/release DarknetEvents, and leaves 0 pending timers", async () => {
    expect(getAllMovableDarknetServers().length).toBeGreaterThanOrEqual(20);
    const moveSpy = jest.spyOn(NetworkMovement, "moveRandomDarknetServers");
    const balanceSpy = jest.spyOn(NetworkMovement, "balanceDarknetServers");
    const lockStatesOnEmit: boolean[] = [];
    const unsub = DarknetEvents.subscribe(() => {
      lockStatesOnEmit.push(Boolean(DarknetState.mutationLock));
    });

    try {
      jest.useFakeTimers();
      const stormPromise = launchWebstorm(true);
      expect(DarknetState.mutationLock).not.toBeNull();
      expect(lockStatesOnEmit[0]).toBe(true);
      expect(jest.getTimerCount()).toBe(1);

      await jest.runAllTimersAsync();
      await stormPromise;

      expect(DarknetState.mutationLock).toBeNull();
      expect(lockStatesOnEmit[lockStatesOnEmit.length - 1]).toBe(false);
      expect(lockStatesOnEmit.length).toBeGreaterThanOrEqual(7);
      expect(moveSpy).toHaveBeenCalledTimes(1);
      expect(moveSpy.mock.calls[0][0]).toBeGreaterThan(0);
      expect(balanceSpy).toHaveBeenCalledTimes(1);
      expect(jest.getTimerCount()).toBe(0);
    } finally {
      unsub();
    }
  });
});
