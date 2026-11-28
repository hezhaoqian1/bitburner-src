import { findRunningScriptByPid } from "../../Script/ScriptHelpers";
import type { DarknetServer } from "../../Server/DarknetServer";
import { assertFiniteNumber, assertNonNullish } from "../../utils/TypeAssertion";
import { DarknetState, getServerState } from "./DarknetStateStore";

export * from "./DarknetStateStore";
export { hasDarknetBonusTime } from "../utils/darknetNetworkUtils";

/**
 * Clean data of dead PIDs in DarknetState.labLocations.
 */
export const cleanUpLabyrinthLocations = (): void => {
  for (const [pidAsString, location] of Object.entries(DarknetState.labLocations)) {
    const pid = Number(pidAsString);
    assertFiniteNumber(pid);
    assertNonNullish(location);
    // PID -1 is the manual mode.
    if (pid === -1) {
      continue;
    }
    if (!findRunningScriptByPid(pid)) {
      // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
      delete DarknetState.labLocations[pid];
    }
  }
};

export const addSessionToServer = (server: DarknetServer, pid: number) => {
  const serverState = getServerState(server.hostname);
  removeExpiredSessions(server);
  if (serverState.authenticatedPIDs.includes(pid)) return;
  serverState.authenticatedPIDs.push(pid);
};

const removeExpiredSessions = (server: DarknetServer) => {
  const serverState = getServerState(server.hostname);
  serverState.authenticatedPIDs = serverState.authenticatedPIDs.filter((pid) => findRunningScriptByPid(pid));
};
