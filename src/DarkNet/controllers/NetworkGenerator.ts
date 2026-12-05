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
  moveDarknetServer,
} from "./NetworkMovement";
import { addGuaranteedConnection, addServerToNetwork, movePlayerIfNeeded } from "./NetworkTopology";
import { SpecialServers } from "../../Server/data/SpecialServers";
import { Player } from "@player";
import {
  getLabyrinthChaRequirement,
  getLabyrinthDetails,
  getNetDepth,
  isLabyrinthServer,
  isSpecialStationaryDarknetServer,
} from "../utils/darknetLabyrinthMeta";
import { isDarknetFlagEnabled } from "../DarknetFeatureFlags";
import { DarknetServer, type DarknetServerConstructorParams } from "../../Server/DarknetServer";
import { MAX_NET_DEPTH, ModelIds, NET_WIDTH, SERVER_DENSITY } from "../Enums";
import { type DarknetServerOptions, DnetServerBuilder } from "../models/DarknetServerOptions";
import { getAllDarknetServers, getAllMovableDarknetServers } from "../utils/darknetNetworkUtils";
import { JSONMap } from "../../Types/Jsonable";
import type { CompletedProgramName, LiteratureName, MessageFilename } from "@enums";
import type { ProgramFilePath } from "../../Paths/ProgramFilePath";
import type { ScriptFilePath } from "../../Paths/ScriptFilePath";
import type { TextFilePath } from "../../Paths/TextFilePath";
import type { Script } from "../../Script/Script";
import type { CodingContract } from "../../CodingContract/Contract";
import type { TextFile } from "../../TextFile";

export { addRandomConnections, addServerToNetwork, movePlayerIfNeeded } from "./NetworkTopology";

export function initDarkwebServer(): void {
  const existingServer = GetServer(SpecialServers.DarkWeb);
  if (existingServer instanceof DarknetServer) {
    return;
  }
  let scripts = new JSONMap<ScriptFilePath, Script>();
  let contracts: CodingContract[] = [];
  let textFiles = new JSONMap<TextFilePath, TextFile>();
  let messages: (MessageFilename | LiteratureName)[] = [];
  let programs: (ProgramFilePath | CompletedProgramName)[] = [];
  const wasConnectedTo = existingServer
    ? existingServer.isConnectedTo || Player.currentServer === SpecialServers.DarkWeb
    : Player.currentServer === SpecialServers.DarkWeb;
  const savedScripts = existingServer?.savedScripts;
  const hasTOR = Player.hasTorRouter();
  if (existingServer) {
    scripts = existingServer.scripts;
    contracts = existingServer.contracts;
    textFiles = existingServer.textFiles;
    messages = existingServer.messages;
    programs = existingServer.programs;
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
  darkweb.textFiles = textFiles;
  darkweb.messages = messages;
  darkweb.programs = programs;
  darkweb.isConnectedTo = wasConnectedTo;
  darkweb.savedScripts = savedScripts;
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
  addRandomDarknetServers(Math.floor(getNetDepth() * NET_WIDTH * SERVER_DENSITY) - 10);
  const row0Count = DarknetState.Network[0].filter((s) => s !== null).length;
  const row1Count = DarknetState.Network[1].filter((s) => s !== null).length;
  addRandomDarknetServers(Math.max(0, 5 - row0Count), 0, true);
  addRandomDarknetServers(Math.max(0, 5 - row1Count), 1, true);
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
  for (const server of getAllDarknetServers()) {
    if (server.hostname === SpecialServers.DarkWeb) continue;
    deleteDarknetServer(server, true);
  }
  for (let i = 0; i < MAX_NET_DEPTH; i++) {
    for (let j = 0; j < NET_WIDTH; j++) {
      DarknetState.Network[i][j] = null;
    }
  }
  const darkwebRoot = GetServer(SpecialServers.DarkWeb);
  if (darkwebRoot) {
    darkwebRoot.serversOnNetwork = Player.hasTorRouter() ? [Player.getHomeComputer().hostname] : [];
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
  const unplacedServers: DarknetServer[] = [];
  for (const server of darkNetServers) {
    if (isLabyrinthServer(server.hostname) || server.hostname === SpecialServers.DarkWeb) {
      continue;
    }
    disconnectServer(server, true);
    const hasValidCoords =
      Number.isInteger(server.depth) &&
      server.depth >= 0 &&
      server.depth < DarknetState.Network.length &&
      Number.isInteger(server.leftOffset) &&
      server.leftOffset >= 0 &&
      server.leftOffset < DarknetState.Network[server.depth].length;
    if (!hasValidCoords || !addServerToNetwork(server, server.depth, server.leftOffset)) {
      unplacedServers.push(server);
    }
  }
  const relocatedServers: DarknetServer[] = [];
  for (const server of unplacedServers) {
    if (!server.isStationary && moveDarknetServer(server)) {
      relocatedServers.push(server);
    }
  }
  balanceDarknetServers();
  for (const server of relocatedServers) {
    if (server.serversOnNetwork.length === 0 && DarknetState.Network[server.depth]?.[server.leftOffset] === server) {
      addGuaranteedConnection(server);
    }
  }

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
