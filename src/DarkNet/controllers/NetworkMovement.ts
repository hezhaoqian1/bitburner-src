import { DeleteServer, disconnectServers, GetServer } from "../../Server/AllServers";
import {
  DarknetEvents,
  DarknetState,
  getServerState,
  storeDarknetCycles,
  triggerNextUpdate,
} from "../models/DarknetStateStore";
import { createDarknetServer } from "./ServerGenerator";
import { addGuaranteedConnection, addServerToNetwork, movePlayerIfNeeded } from "./NetworkTopology";
import { killServerScripts } from "../../Netscript/killWorkerScript";
import { SpecialServers } from "../../Server/data/SpecialServers";
import { getNetDepth, isLabyrinthServer } from "../utils/darknetLabyrinthMeta";
import { LOW_LEVEL_SERVER_DENSITY, MAX_NET_DEPTH, NET_WIDTH, SERVER_DENSITY } from "../Enums";
import {
  computeDarknetRelayStormShield,
  getAllDarknetServers,
  getAllMovableDarknetServers,
  getAllOpenPositions,
  getBackdooredDarknetServers,
  getDarknetCyclesPerMutation,
  getIslands,
} from "../utils/darknetNetworkUtils";
import { DarknetConstants } from "../Constants";
import type { DarknetServer } from "../../Server/DarknetServer";
import { exceptionAlert } from "../../utils/helpers/exceptionAlert";
import { isDarknetFlagEnabled } from "../DarknetFeatureFlags";

export { addGuaranteedConnection } from "./NetworkTopology";

export const processDarknet = (cycles: number): void => {
  storeDarknetCycles(cycles);

  if (DarknetState.storedCycles < DarknetConstants.MinCyclesToProcess) {
    return;
  }

  const cyclesToProcess = Math.min(DarknetState.storedCycles, DarknetConstants.MaxCyclesToProcess);
  DarknetState.storedCycles -= cyclesToProcess;

  const cyclesPerMutation = getDarknetCyclesPerMutation();
  if (DarknetState.cyclesSinceLastMutation > cyclesPerMutation) {
    DarknetState.cyclesSinceLastMutation = 0;
    mutateDarknet();
  }
};

export const mutateDarknet = (): void => {
  if (DarknetState.mutationLock) {
    return;
  }
  const servers = getAllMovableDarknetServers();
  if (servers.length === 0) {
    return;
  }

  // resolve pending update promise, and create a new one
  triggerNextUpdate();

  // Limit mutation speed based on size of net
  const depth = getNetDepth();
  const depthSpeedFactor = 16 / depth;
  if (Math.random() > depthSpeedFactor) {
    return;
  }

  if (Math.random() < 0.3) {
    const islands = getIslands();
    const island = islands[Math.floor(Math.random() * islands.length)];
    if (island) {
      moveDarknetServer(island);
    }
  }

  if (Math.random() < 0.3) {
    // Ensure good density of low level servers for early progression
    addLowLevelServersIfNeeded();
  }

  if (Math.random() < 0.1) {
    // remove some servers
    deleteRandomDarknetServers(Math.random() * 3 + 1);
  }

  const finishMutation = (): void => {
    validateDarknetNetwork();
    DarknetEvents.emit();
  };

  if (Math.random() < 0.1) {
    // Add some servers
    const serversToAdd = Math.random() * 3 + 1;
    for (let i = 0; i < serversToAdd; i++) {
      addRandomDarknetServers();
    }
    finishMutation();
    return;
  }

  if (Math.random() < 0.1) {
    const backdooredServers = getBackdooredDarknetServers();
    const server = backdooredServers[Math.floor(Math.random() * backdooredServers.length)];
    if (server) {
      if (!shouldShieldFromRandomDisruption(server)) {
        restartServer(server);
      }
      finishMutation();
      return;
    }
  }

  if (Math.random() < 0.05) {
    const backdooredServers = getBackdooredDarknetServers();
    const server = backdooredServers[Math.floor(Math.random() * backdooredServers.length)];
    if (server) {
      if (!shouldShieldFromRandomDisruption(server)) {
        deleteDarknetServer(server);
      }
      finishMutation();
      return;
    }
  }

  if (Math.random() < 0.2) {
    // restart a server
    restartRandomServer();
  }

  if (Math.random() < 0.3) {
    moveRandomDarknetServers(3);
  }

  if (Math.random() < 0.5) {
    addConnectionsToRandomServer();
    finishMutation();
    return;
  }

  if (Math.random() < 0.5) {
    // unlink all connections from a server
    disconnectRandomServer();
  }

  if (Math.random() < 0.1) {
    // balance network to stay at a certain density
    balanceDarknetServers();
  }
  finishMutation();
};

export const restartAllDarknetServers = (): void => {
  const servers = getAllMovableDarknetServers();
  for (const server of servers) {
    if (shouldShieldFromRandomDisruption(server)) {
      continue;
    }
    restartServer(server);
  }
};

export const moveRandomDarknetServers = (count = 1): void => {
  for (let i = 0; i < count; i++) {
    const servers = getAllMovableDarknetServers();
    if (servers.length === 0) {
      break;
    }
    const server = servers[Math.floor(Math.random() * servers.length)];
    if (shouldShieldFromRandomDisruption(server)) {
      continue;
    }
    moveDarknetServer(server);
  }
};

export const deleteRandomDarknetServers = (count = 1): void => {
  for (let i = 0; i < count; i++) {
    const servers = getAllMovableDarknetServers();
    if (servers.length === 0) {
      break;
    }
    const serverToDelete = servers[Math.floor(Math.random() * servers.length)];
    if (shouldShieldFromRandomDisruption(serverToDelete)) {
      continue;
    }
    deleteDarknetServer(serverToDelete);
  }
};

export const deleteDarknetServer = (server: DarknetServer, force = false): void => {
  if (server.hostname === SpecialServers.DarkWeb) {
    exceptionAlert(new Error("Something is trying to delete darkweb"), true);
    return;
  }
  if (isImmutable(server) && !force) {
    return;
  }
  const isLabyrinth = isLabyrinthServer(server.hostname);
  movePlayerIfNeeded(server);
  killServerScripts(server, "Server shut down.");
  disconnectServer(server, true);
  if (DarknetState.Network[server.depth]?.[server.leftOffset] === server) {
    DarknetState.Network[server.depth][server.leftOffset] = null;
  }
  if (!isLabyrinth) {
    // Adding the ip first is an optimization to improve the random distribution
    // of reused hostnames slightly. See the comment in generateDarknetServerName.
    DarknetState.offlineServers.add(server.ip);
    DarknetState.offlineServers.add(server.hostname);
  }
  DeleteServer(server.hostname);
  DarknetState.serverState.delete(server.hostname);
  DarknetState.migrationInductionServers.delete(server.hostname);
  if (DarknetState.openServer === server) {
    DarknetState.openServer = null;
  }
};

export const addRandomDarknetServers = (count = 1, difficulty?: number, fixedDepth?: boolean): void => {
  for (let i = 0; i < count; i++) {
    const diff = difficulty ?? Math.floor(Math.random() * getNetDepth());
    const newServer = createDarknetServer(diff, -1, -1);
    const range = fixedDepth ? 0 : 3;
    moveDarknetServer(newServer, range, range);
  }
};

const MAX_LOW_LEVEL_SERVER_CALLS = 64;

const addLowLevelServersRecursive = (budget: { remaining: number }): void => {
  if (budget.remaining <= 0) {
    return;
  }
  budget.remaining--;
  const darknetServers = getAllDarknetServers();
  const lowLevelServers = darknetServers.filter((s) => s.depth >= 0 && s.depth <= 3);
  const serversConnectedToDarkweb = darknetServers.filter((s) => s.depth === 0);
  if (serversConnectedToDarkweb.length <= 3 && getAllOpenPositions(0, 0).some(([depth]) => depth === 0)) {
    addRandomDarknetServers(2, 0, true);
    addLowLevelServersRecursive(budget);
    return;
  }
  if (
    lowLevelServers.length / (4 * NET_WIDTH) < LOW_LEVEL_SERVER_DENSITY &&
    getAllOpenPositions(0, 3).some(([depth]) => depth <= 3)
  ) {
    addRandomDarknetServers(2, Math.floor(Math.random() * 4));
    addLowLevelServersRecursive(budget);
  }
};

export const addLowLevelServersIfNeeded = (): void => {
  addLowLevelServersRecursive({ remaining: MAX_LOW_LEVEL_SERVER_CALLS });
};

export const balanceDarknetServers = (): void => {
  const movableServers = getAllMovableDarknetServers();
  const netDepth = getNetDepth();
  if (movableServers.length > netDepth * NET_WIDTH * SERVER_DENSITY) {
    const serversToRemove = movableServers.length - netDepth * NET_WIDTH * SERVER_DENSITY;
    deleteRandomDarknetServers(serversToRemove);
  } else {
    const serversToAdd = netDepth * NET_WIDTH * SERVER_DENSITY - movableServers.length;
    addRandomDarknetServers(serversToAdd);
  }
  addLowLevelServersIfNeeded();
};

const isImmutable = (server: DarknetServer): boolean =>
  server === DarknetState.openServer || server.isConnectedTo || server.hasStasisLink || !server.maxRam;

const shouldShieldFromRandomDisruption = (server: DarknetServer): boolean => {
  if (!isDarknetFlagEnabled("darknetRelayStormShield")) {
    return false;
  }
  if (
    isImmutable(server) ||
    server.isStationary ||
    !server.hasAdminRights ||
    server.hostname === SpecialServers.DarkWeb ||
    isLabyrinthServer(server.hostname) ||
    server.depth < 0
  ) {
    return false;
  }
  const bonus = computeDarknetRelayStormShield(server.hostname);
  if (!bonus.active || !Number.isFinite(bonus.shieldChance) || bonus.shieldChance <= 0) {
    return false;
  }
  return Math.random() < bonus.shieldChance;
};

export const moveDarknetServer = (
  server: DarknetServer,
  maxDepthDecrease = 3,
  maxDepthIncrease = 3,
  startingDepth = server.difficulty,
): boolean => {
  if (server.hostname === SpecialServers.DarkWeb) {
    exceptionAlert(new Error("Something is trying to move darkweb"), true);
    return false;
  }
  if (isImmutable(server)) {
    // Do not try to move the server that is frozen, stasis locked, or open in the UI or the terminal
    return false;
  }

  const positionOptions = getAllOpenPositions(startingDepth - maxDepthDecrease, startingDepth + maxDepthIncrease);
  if (positionOptions.length === 0) {
    // If server cannot be moved, do not leave it disconnected and floating
    deleteDarknetServer(server);
    return false;
  }

  const [newX, newY] = positionOptions[Math.floor(Math.random() * positionOptions.length)];
  disconnectServer(server, true);

  if (DarknetState.Network[server.depth]?.[server.leftOffset] === server) {
    DarknetState.Network[server.depth][server.leftOffset] = null;
  }
  addServerToNetwork(server, newX, newY);
  return true;
};

const disconnectRandomServer = (): void => {
  const servers = getAllMovableDarknetServers();
  if (servers.length === 0) {
    return;
  }
  const server = servers[Math.floor(Math.random() * servers.length)];
  if (shouldShieldFromRandomDisruption(server)) {
    return;
  }
  disconnectServer(server);
};

/**
 * By default, this function disconnects the specified server from its neighbors, unless the neighbor is darkweb or a
 * labyrinth server. Use the second parameter to ignore the exception.
 * We added this exception to improve the stability of the servers directly connected to darkweb or labyrinth servers.
 */
export const disconnectServer = (server: DarknetServer, force = false): void => {
  if (server.hostname === SpecialServers.DarkWeb) {
    exceptionAlert(new Error("Something is trying to disconnect darkweb"), true);
    return;
  }
  if (isImmutable(server) && !force) {
    return;
  }
  for (const neighbor of [...server.serversOnNetwork]) {
    const connectedServer = GetServer(neighbor);
    if (!connectedServer) {
      server.serversOnNetwork = server.serversOnNetwork.filter((conn) => conn !== neighbor);
      continue;
    }
    const isOkToDisconnect =
      force || (connectedServer.hostname !== SpecialServers.DarkWeb && !isLabyrinthServer(connectedServer.hostname));
    if (isOkToDisconnect) {
      disconnectServers(server, connectedServer);
      if (neighbor !== connectedServer.hostname) {
        server.serversOnNetwork = server.serversOnNetwork.filter((conn) => conn !== neighbor);
      }
    }
  }
};

const restartRandomServer = (): void => {
  const servers = getAllMovableDarknetServers();
  if (servers.length === 0) {
    return;
  }
  const server = servers[Math.floor(Math.random() * servers.length)];
  if (shouldShieldFromRandomDisruption(server)) {
    return;
  }
  restartServer(server);
};

export const restartServer = (server: DarknetServer): void => {
  if (isImmutable(server)) {
    return;
  }
  killServerScripts(server, "Server restarted.");
  const serverState = getServerState(server.hostname);
  serverState.authenticatedPIDs = [];
  serverState.serverLogs.length = 0;
  serverState.serverLogs.push({ pid: -1, message: "Server restarting, terminating scripts..." });
  server.backdoorInstalled = false;
  disconnectServer(server);
  addGuaranteedConnection(server);
};

const addConnectionsToRandomServer = (): void => {
  const servers = getAllMovableDarknetServers();
  if (servers.length === 0) {
    return;
  }
  const server = servers[Math.floor(Math.random() * servers.length)];
  addGuaranteedConnection(server);
};

export const validateDarknetNetwork = (): void => {
  const servers = getAllDarknetServers();
  // The darknet should have at least darkweb and labyrinth servers.
  if (servers.length < 2) {
    exceptionAlert(new Error(`There are too few darknet servers. servers.length: ${servers.length}`), true);
  }
  for (const server of servers) {
    if (server.depth !== -1 && DarknetState.Network[server.depth]?.[server.leftOffset]?.hostname !== server.hostname) {
      exceptionAlert(
        new Error(
          `${server.hostname} does not exist in DarknetState.Network at [${server.depth}][${server.leftOffset}]`,
        ),
        true,
      );
    }
    for (const neighborHostname of server.serversOnNetwork) {
      const neighbor = GetServer(neighborHostname);
      if (!neighbor) {
        exceptionAlert(
          new Error(
            `Found invalid neighbor dnet server. hostname: ${server.hostname}. neighbor: ${neighborHostname}. ` +
              `serversOnNetwork: ${server.serversOnNetwork}`,
          ),
          true,
        );
        continue;
      }
      if (!neighbor.serversOnNetwork.includes(server.hostname)) {
        exceptionAlert(
          new Error(
            `The connection between ${server.hostname} and ${neighbor.hostname} is unidirectional. ` +
              `server.serversOnNetwork: ${server.serversOnNetwork}. neighbor.serversOnNetwork: ${neighbor.serversOnNetwork}`,
          ),
          true,
        );
      }
    }
    if (server.depth === 0 && !server.serversOnNetwork.includes(SpecialServers.DarkWeb)) {
      exceptionAlert(
        new Error(
          `${server.hostname} at depth 0 does not have a connection to ${SpecialServers.DarkWeb}. ` +
            `server.serversOnNetwork: ${server.serversOnNetwork}`,
        ),
        true,
      );
    }
  }
  for (let i = 0; i < MAX_NET_DEPTH; i++) {
    for (let j = 0; j < NET_WIDTH; j++) {
      const serverInNetwork = DarknetState.Network[i]?.[j];
      if (!serverInNetwork) {
        continue;
      }
      const server = GetServer(serverInNetwork.hostname);
      if (server == null) {
        exceptionAlert(new Error(`${serverInNetwork.hostname} at [${i}][${j}] does not exist in AllServers`), true);
      }
      if (serverInNetwork !== server) {
        exceptionAlert(new Error(`Invalid darknet server instance detected at [${i}][${j}]`), true);
      }
    }
  }
};

export interface DarknetNetworkDiagnosticsReport {
  enabled: boolean;
  ok: boolean;
  serverCount: number;
  gridOccupiedCount: number;
  tooFewServers: boolean;
  gridMismatches: Array<{ hostname: string; depth: number; leftOffset: number }>;
  danglingNeighbors: Array<{ hostname: string; neighbor: string }>;
  unidirectionalEdges: Array<{ hostname: string; neighbor: string }>;
  disconnectedDepthZero: string[];
  staleGridCells: Array<{ depth: number; leftOffset: number; hostname: string }>;
  instanceMismatches: Array<{ depth: number; leftOffset: number; hostname: string }>;
}

export const getDarknetNetworkDiagnostics = (): DarknetNetworkDiagnosticsReport => {
  if (!isDarknetFlagEnabled("darknetDiagnostics")) {
    return {
      enabled: false,
      ok: true,
      serverCount: 0,
      gridOccupiedCount: 0,
      tooFewServers: false,
      gridMismatches: [],
      danglingNeighbors: [],
      unidirectionalEdges: [],
      disconnectedDepthZero: [],
      staleGridCells: [],
      instanceMismatches: [],
    };
  }

  const servers = getAllDarknetServers();
  const tooFewServers = servers.length < 2;
  const gridMismatches: Array<{ hostname: string; depth: number; leftOffset: number }> = [];
  const danglingNeighbors: Array<{ hostname: string; neighbor: string }> = [];
  const unidirectionalEdges: Array<{ hostname: string; neighbor: string }> = [];
  const disconnectedDepthZero: string[] = [];
  const staleGridCells: Array<{ depth: number; leftOffset: number; hostname: string }> = [];
  const instanceMismatches: Array<{ depth: number; leftOffset: number; hostname: string }> = [];

  for (const server of servers) {
    if (server.depth !== -1 && DarknetState.Network[server.depth]?.[server.leftOffset]?.hostname !== server.hostname) {
      gridMismatches.push({ hostname: server.hostname, depth: server.depth, leftOffset: server.leftOffset });
    }
    for (const neighborHostname of server.serversOnNetwork) {
      const neighbor = GetServer(neighborHostname);
      if (!neighbor) {
        danglingNeighbors.push({ hostname: server.hostname, neighbor: neighborHostname });
        continue;
      }
      if (!neighbor.serversOnNetwork.includes(server.hostname)) {
        unidirectionalEdges.push({ hostname: server.hostname, neighbor: neighbor.hostname });
      }
    }
    if (server.depth === 0 && !server.serversOnNetwork.includes(SpecialServers.DarkWeb)) {
      disconnectedDepthZero.push(server.hostname);
    }
  }

  let gridOccupiedCount = 0;
  for (let i = 0; i < MAX_NET_DEPTH; i++) {
    for (let j = 0; j < NET_WIDTH; j++) {
      const serverInNetwork = DarknetState.Network[i]?.[j];
      if (!serverInNetwork) {
        continue;
      }
      gridOccupiedCount++;
      const server = GetServer(serverInNetwork.hostname);
      if (server == null) {
        staleGridCells.push({ depth: i, leftOffset: j, hostname: serverInNetwork.hostname });
      } else if (serverInNetwork !== server) {
        instanceMismatches.push({ depth: i, leftOffset: j, hostname: serverInNetwork.hostname });
      }
    }
  }

  const ok =
    !tooFewServers &&
    gridMismatches.length === 0 &&
    danglingNeighbors.length === 0 &&
    unidirectionalEdges.length === 0 &&
    disconnectedDepthZero.length === 0 &&
    staleGridCells.length === 0 &&
    instanceMismatches.length === 0;

  return {
    enabled: true,
    ok,
    serverCount: servers.length,
    gridOccupiedCount,
    tooFewServers,
    gridMismatches,
    danglingNeighbors,
    unidirectionalEdges,
    disconnectedDepthZero,
    staleGridCells,
    instanceMismatches,
  };
};

export const freezeServer = (server: DarknetServer): void => {
  const changed =
    server.maxRam !== 0 ||
    server.blockedRam !== 0 ||
    server.ramUsed !== 0 ||
    !server.isStationary ||
    server.hasStasisLink;
  killServerScripts(server, "Server was frozen.");
  server.maxRam = 0;
  server.blockedRam = 0;
  // When blockedRam is non-zero, server.ramUsed is equal to blockedRam. When scripts are running, server.ramUsed is
  // equal to totalRAMCost + blockedRam. After all scripts are killed, server.ramUsed resets to blockedRam.
  // When a server is frozen, its maxRam is 0, so blockedRam should naturally also be 0. Therefore, we need to manually
  // set ramUsed to 0.
  server.updateRamUsed(0);
  server.isStationary = true;
  server.hasStasisLink = false;
  if (changed) {
    DarknetEvents.emit();
  }
};
