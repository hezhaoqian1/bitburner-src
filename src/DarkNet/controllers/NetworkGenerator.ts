import { DarknetState } from "../models/DarknetStateStore";
import {
  AddToAllServers,
  connectServers,
  createUniqueRandomIp,
  DeleteServer,
  disconnectServers,
  GetServer,
} from "../../Server/AllServers";
import {
  addRandomDarknetServers,
  balanceDarknetServers,
  deleteDarknetServer,
  disconnectServer,
} from "./NetworkMovement";
import { addGuaranteedConnection, addServerToNetwork, movePlayerIfNeeded } from "./NetworkTopology";
import { SpecialServers } from "../../Server/data/SpecialServers";
import { Player } from "@player";
import {
  getLabyrinthChaRequirement,
  getLabyrinthDetails,
  getLabyrinthServerNames,
  getNetDepth,
  isLabyrinthServer,
  isSpecialStationaryDarknetServer,
} from "../utils/darknetLabyrinthMeta";
import { isDarknetFlagEnabled } from "../DarknetFeatureFlags";
import { DarknetServer, type DarknetServerConstructorParams } from "../../Server/DarknetServer";
import { MAX_NET_DEPTH, ModelIds, NET_WIDTH, SERVER_DENSITY } from "../Enums";
import { type DarknetServerOptions, DnetServerBuilder } from "../models/DarknetServerOptions";
import { getAllDarknetServers, getAllMovableDarknetServers } from "../utils/darknetNetworkUtils";
import { getDarknetServer } from "../utils/darknetServerUtils";
import { JSONMap } from "../../Types/Jsonable";
import type { ScriptFilePath } from "../../Paths/ScriptFilePath";
import type { Script } from "../../Script/Script";
import type { CodingContract } from "../../CodingContract/Contract";

export { addRandomConnections, addServerToNetwork, movePlayerIfNeeded } from "./NetworkTopology";

export function initDarkwebServer(): void {
  const existingServer = GetServer(SpecialServers.DarkWeb);
  if (existingServer instanceof DarknetServer) {
    return;
  }
  let scripts = new JSONMap<ScriptFilePath, Script>();
  let contracts: CodingContract[] = [];
  const hasTOR = Player.hasTorRouter();
  if (existingServer) {
    scripts = existingServer.scripts;
    contracts = existingServer.contracts;
    // Remove legacy darkweb server, so it can be made into a darknet server
    disconnectServers(existingServer, Player.getHomeComputer());
    DeleteServer(existingServer.hostname);
  }

  const data: DarknetServerOptions = {
    password: "",
    modelId: ModelIds.NoPassword,
    staticPasswordHint: "There is no password",
    leftOffset: -1,
    depth: -1,
    difficulty: 0,
    name: SpecialServers.DarkWeb,
    preventBlockedRam: true,
  };

  const darkweb = DnetServerBuilder(data);
  darkweb.isStationary = true;
  darkweb.hasAdminRights = true;
  darkweb.blockedRam = 0;
  darkweb.maxRam = 16;
  darkweb.scripts = scripts;
  darkweb.contracts = contracts;
  if (hasTOR) {
    connectServers(Player.getHomeComputer(), darkweb);
  }
}

export const populateDarknet = () => {
  initDarkwebServer();

  const hasSavedServers = isDarknetFlagEnabled("idempotentDarknetLoadPreserveTopology")
    ? getAllDarknetServers().some((s) => !isSpecialStationaryDarknetServer(s))
    : getAllMovableDarknetServers().length > 0;
  if (hasSavedServers) {
    loadDarknet();
    return;
  }

  clearDarknet();
  addLabyrinth();
  addRandomDarknetServers(getNetDepth() * NET_WIDTH * SERVER_DENSITY - 10);
  addRandomDarknetServers(5 - DarknetState.Network[0].length);
  addRandomDarknetServers(5 - DarknetState.Network[1].length);
  balanceDarknetServers();

  const updatedServers = getAllMovableDarknetServers();
  if (updatedServers.length > 0) {
    for (let i = 0; i < getNetDepth(); i++) {
      const server = updatedServers[Math.floor(Math.random() * updatedServers.length)];
      addGuaranteedConnection(server);
    }
  }
};

export const clearDarknet = () => {
  movePlayerIfNeeded();
  for (let i = 0; i < MAX_NET_DEPTH; i++) {
    for (let j = 0; j < NET_WIDTH; j++) {
      const server = DarknetState.Network[i]?.[j];
      if (!server) continue;
      deleteDarknetServer(server, true);
      DarknetState.Network[i][j] = null;
    }
  }
  const darkwebRoot = GetServer(SpecialServers.DarkWeb);
  if (darkwebRoot) {
    darkwebRoot.serversOnNetwork = Player.hasTorRouter() ? [Player.getHomeComputer().hostname] : [];
  }

  for (const lab of getLabyrinthServerNames()) {
    const labyrinth = getDarknetServer(lab);
    if (!labyrinth) continue;
    deleteDarknetServer(labyrinth, true);
  }

  DarknetState.labyrinth = null;
  DarknetState.labEndpoint = null;
  DarknetState.labLocations = {};
  DarknetState.zoomIndex = 7;
  DarknetState.netViewLeftScroll = 0;
  DarknetState.netViewTopScroll = 0;
  DarknetState.mutationLock?.();
  DarknetState.openServer = null;
  DarknetState.stockPromotions = {};
  DarknetState.migrationInductionServers = new Map();
  DarknetState.serverState = new Map();
};

const loadDarknetPreservingTopology = (): void => {
  if (DarknetState.Network.some((row) => row.some((cell) => cell !== null))) {
    return;
  }

  const darkNetServers = getAllDarknetServers();
  const placedServers: DarknetServer[] = [];

  for (const server of darkNetServers) {
    if (isSpecialStationaryDarknetServer(server)) {
      continue;
    }
    const { depth, leftOffset } = server;
    if (
      !Number.isInteger(depth) ||
      depth < 0 ||
      depth >= MAX_NET_DEPTH ||
      depth >= DarknetState.Network.length ||
      !Number.isInteger(leftOffset) ||
      leftOffset < 0 ||
      leftOffset >= NET_WIDTH ||
      leftOffset >= DarknetState.Network[depth].length
    ) {
      console.error(`Invalid Darknet network coordinate for server '${server.hostname}': (${depth}, ${leftOffset})`);
      continue;
    }
    const existing = DarknetState.Network[depth][leftOffset];
    if (existing !== null) {
      console.error(
        `Darknet coordinate collision at (${depth}, ${leftOffset}): '${existing.hostname}' already occupies cell; skipping '${server.hostname}'`,
      );
      continue;
    }
    DarknetState.Network[depth][leftOffset] = server;
    placedServers.push(server);
  }

  for (const server of darkNetServers) {
    const seen = new Set<string>();
    const sanitizedNeighbors: string[] = [];
    for (const neighborHostname of server.serversOnNetwork) {
      const neighbor = GetServer(neighborHostname);
      if (!neighbor || neighbor === server) {
        continue;
      }
      if (!seen.has(neighbor.hostname)) {
        seen.add(neighbor.hostname);
        sanitizedNeighbors.push(neighbor.hostname);
      }
    }
    server.serversOnNetwork = sanitizedNeighbors;
  }

  for (const server of darkNetServers) {
    for (const neighborHostname of server.serversOnNetwork) {
      const neighbor = GetServer(neighborHostname);
      if (neighbor && !neighbor.serversOnNetwork.includes(server.hostname)) {
        neighbor.serversOnNetwork.push(server.hostname);
      }
    }
  }

  const darkweb = GetServer(SpecialServers.DarkWeb);
  const bottomDepth = getNetDepth() - 1;
  const labyrinth = getLabyrinthDetails().lab;
  for (const server of placedServers) {
    if (server.depth === 0 && darkweb) {
      connectServers(server, darkweb);
    }
    if (server.depth === bottomDepth && labyrinth) {
      connectServers(server, labyrinth);
    }
  }
};

/**
 * Loads all the darknet servers into DarknetState.Network, if it is not already populated
 */
export const loadDarknet = () => {
  if (isDarknetFlagEnabled("idempotentDarknetLoadPreserveTopology")) {
    loadDarknetPreservingTopology();
    return;
  }

  const currentServers = DarknetState.Network.flat().filter((s) => s !== null && !s.isStationary);
  if (currentServers.length) {
    return;
  }

  const darkNetServers = getAllDarknetServers();
  for (const server of darkNetServers) {
    if (isLabyrinthServer(server.hostname) || server.hostname === SpecialServers.DarkWeb) {
      continue;
    }
    disconnectServer(server, true);
    addServerToNetwork(server, server.depth, server.leftOffset);
  }
  balanceDarknetServers();

  const updatedServers = getAllMovableDarknetServers();
  if (updatedServers.length > 0) {
    for (let i = 0; i < getNetDepth(); i++) {
      const server = updatedServers[Math.floor(Math.random() * updatedServers.length)];
      addGuaranteedConnection(server);
    }
  }
};

// Creates all the special servers for use at the bottom of the dark net
export const addLabyrinth = () => {
  const commonData: Omit<DarknetServerConstructorParams, "hostname" | "ip" | "password" | "requiredCharismaSkill"> = {
    maxRam: 128,
    modelId: ModelIds.labyrinth,
    staticPasswordHint: "You have discovered a dark, mysterious maze. Your footsteps echo eerily in the silence.",
    passwordHintData: "",
    difficulty: 10,
    depth: -1,
    leftOffset: -1,
    hasStasisLink: false,
    blockedRam: 0,
    logTrafficInterval: Number.MAX_SAFE_INTEGER,
    isStationary: true,
  };

  const hostname = getLabyrinthDetails().name;
  if (hostname) {
    const passwordSalt = Math.floor(Math.random() * 10000);
    const server = new DarknetServer({
      ...commonData,
      hostname: hostname,
      ip: createUniqueRandomIp(),
      password: `!!the:masterwork:of:daedalus<${passwordSalt}>!!`,
      requiredCharismaSkill: getLabyrinthChaRequirement(hostname),
    });
    AddToAllServers(server);
  }
};
