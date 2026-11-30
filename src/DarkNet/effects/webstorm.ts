import { DarknetEvents, DarknetState, triggerNextUpdate } from "../models/DarknetStateStore";
import { SnackbarEvents } from "../../ui/React/Snackbar";
import { CompletedProgramName, ToastVariant } from "@enums";
import {
  addRandomDarknetServers,
  balanceDarknetServers,
  deleteDarknetServer,
  deleteRandomDarknetServers,
  moveRandomDarknetServers,
  restartAllDarknetServers,
  validateDarknetNetwork,
} from "../controllers/NetworkMovement";
import type { BaseServer } from "../../Server/BaseServer";
import { getNetDepth, isSpecialStationaryDarknetServer } from "../utils/darknetLabyrinthMeta";
import { NET_WIDTH } from "../Enums";
import { getAllDarknetServers, getAllMovableDarknetServers } from "../utils/darknetNetworkUtils";

const validateDarknetNetworkAndEmitDarknetEvent = (): void => {
  validateDarknetNetwork();
  DarknetEvents.emit();
};

const cancelled = Symbol("cancelled");

export const launchWebstorm = async (suppressToast = false) => {
  if (DarknetState.mutationLock) {
    return;
  }
  let isCancelled = false;
  let activeTimer: ReturnType<typeof setTimeout> | null = null;
  let activeReject: ((reason: unknown) => void) | null = null;
  let cancelLock: (() => void) | null = null;

  const clearActiveSleep = (): void => {
    if (activeTimer !== null) {
      clearTimeout(activeTimer);
      activeTimer = null;
    }
    activeReject = null;
  };

  try {
    cancelLock = () => {
      isCancelled = true;
      const rejectActive = activeReject;
      clearActiveSleep();
      try {
        if (DarknetState.mutationLock === cancelLock) {
          DarknetState.mutationLock = null;
          DarknetEvents.emit();
        }
      } finally {
        rejectActive?.(cancelled);
      }
    };
    DarknetState.mutationLock = cancelLock;
    DarknetEvents.emit();
    if (isCancelled) {
      return;
    }

    const cancellableSleep = (ms: number): Promise<void> => {
      if (isCancelled) {
        return Promise.reject(cancelled);
      }
      return new Promise<void>((resolve, reject) => {
        activeReject = reject;
        activeTimer = setTimeout(() => {
          activeTimer = null;
          activeReject = null;
          resolve();
        }, ms);
      });
    };

    if (!suppressToast) {
      SnackbarEvents.emit(`DARKNET WEBSTORM APPROACHING`, ToastVariant.ERROR, 5000);
    }
    await cancellableSleep(5000);

    for (const frozenServer of getAllDarknetServers().filter(
      (s) => !s.maxRam && !isSpecialStationaryDarknetServer(s),
    )) {
      deleteDarknetServer(frozenServer, true);
    }
    const serversToDelete = getAllMovableDarknetServers().length * 0.6 + (Math.random() * getNetDepth() - 6);
    deleteRandomDarknetServers(serversToDelete);
    moveRandomDarknetServers(getAllMovableDarknetServers().length * 0.6);
    restartAllDarknetServers();
    validateDarknetNetworkAndEmitDarknetEvent();
    triggerNextUpdate();

    await cancellableSleep(4000);
    addRandomDarknetServers(NET_WIDTH);
    validateDarknetNetworkAndEmitDarknetEvent();
    triggerNextUpdate();

    await cancellableSleep(4000);
    addRandomDarknetServers(NET_WIDTH * 2);
    validateDarknetNetworkAndEmitDarknetEvent();
    triggerNextUpdate();

    await cancellableSleep(4000);
    addRandomDarknetServers(NET_WIDTH * 2);
    validateDarknetNetworkAndEmitDarknetEvent();
    triggerNextUpdate();

    await cancellableSleep(8000);
    balanceDarknetServers();
    validateDarknetNetworkAndEmitDarknetEvent();
    triggerNextUpdate();

    await cancellableSleep(5000);
  } catch (ex) {
    if (ex !== cancelled) throw ex;
  } finally {
    clearActiveSleep();
    if (DarknetState.mutationLock === cancelLock) {
      DarknetState.mutationLock = null;
      DarknetEvents.emit();
    }
  }
};

export const handleStormSeed = (server: BaseServer) => {
  server.programs = server.programs.filter((p) => p !== CompletedProgramName.stormSeed);
  DarknetState.lastStormTime = new Date();
  launchWebstorm().catch((error) => console.error(error));
};
