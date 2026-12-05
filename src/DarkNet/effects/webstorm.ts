import { DarknetEvents, DarknetState, triggerNextUpdate } from "../models/DarknetStateStore";
import { sleep } from "../../utils/Utility";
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
  const abortController = new AbortController();
  let cancelLock: (() => void) | null = null;

  try {
    cancelLock = () => {
      isCancelled = true;
      if (!abortController.signal.aborted) {
        abortController.abort(cancelled);
      }
      if (DarknetState.mutationLock === cancelLock) {
        DarknetState.mutationLock = null;
        DarknetEvents.emit();
      }
    };
    DarknetState.mutationLock = cancelLock;
    DarknetEvents.emit();
    if (isCancelled) {
      return;
    }

    const cancellableSleep = async (ms: number): Promise<void> => {
      if (isCancelled) {
        throw cancelled;
      }
      try {
        await sleep(ms, abortController.signal);
      } catch (ex) {
        if (isCancelled) {
          throw cancelled;
        }
        throw ex;
      }
      if (isCancelled) {
        throw cancelled;
      }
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
    if (!abortController.signal.aborted) {
      abortController.abort(cancelled);
    }
    if (DarknetState.mutationLock === cancelLock) {
      DarknetState.mutationLock = null;
      DarknetEvents.emit();
    }
  }
};

export const handleStormSeed = (server: BaseServer): boolean => {
  if (DarknetState.mutationLock) {
    return false;
  }
  server.programs = server.programs.filter((p) => p !== CompletedProgramName.stormSeed);
  DarknetState.lastStormTime = new Date();
  launchWebstorm().catch((error) => console.error(error));
  return true;
};
