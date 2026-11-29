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
import { sleep } from "../../utils/Utility";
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
  let cancelLock: (() => void) | null = null;
  try {
    const cancelPromise = new Promise<void>((_res, rej) => {
      cancelLock = () => {
        if (DarknetState.mutationLock === cancelLock) {
          DarknetState.mutationLock = null;
          DarknetEvents.emit();
        }
        rej(cancelled);
      };
      DarknetState.mutationLock = cancelLock;
    });
    DarknetEvents.emit();
    const cancellableSleep = (ms: number) => Promise.race([sleep(ms), cancelPromise]);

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
