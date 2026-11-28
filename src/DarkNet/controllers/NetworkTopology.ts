import { Player } from "@player";
import { connectServers, GetServer } from "../../Server/AllServers";
import { DarknetServer } from "../../Server/DarknetServer";
import { SpecialServers } from "../../Server/data/SpecialServers";
import { Terminal } from "../../Terminal";
import { exceptionAlert } from "../../utils/helpers/exceptionAlert";
import { isDarknetFlagEnabled } from "../DarknetFeatureFlags";
import { HORIZONTAL_CONNECTION_CHANCE, VERTICAL_CONNECTION_CHANCE } from "../Enums";
import { DarknetState } from "../models/DarknetStateStore";
import { getLabyrinthDetails, getNetDepth, isLabyrinthServer } from "../utils/darknetLabyrinthMeta";
import {
  getAllAdjacentNeighbors,
  getNeighborsOnRow,
  getServersOnRowAbove,
  getServersOnRowBelow,
} from "../utils/darknetNetworkUtils";

export const movePlayerIfNeeded = (server?: DarknetServer) => {
  const connectedServer = Player.getCurrentServer();
  if ((!server && connectedServer instanceof DarknetServer) || server?.hostname === connectedServer.hostname) {
    Terminal.print(`Something seems to have happened to '${connectedServer.hostname}'...`);
    Terminal.connectToServer(SpecialServers.Home);
  }
};

export const addGuaranteedConnection = (server: DarknetServer): void => {
  if (isLabyrinthServer(server.hostname)) {
    return;
  }

  const neighbors = getAllAdjacentNeighbors(server.depth, server.leftOffset);
  if (neighbors.length === 0) {
    return;
  }
  const neighbor = neighbors[Math.floor(Math.random() * neighbors.length)];
  connectServers(server, neighbor);
};

export const addRandomConnections = (server: DarknetServer) => {
  if (isLabyrinthServer(server.hostname)) {
    return;
  }
  const x = server.depth;
  const y = server.leftOffset;
  const horizontalNeighbors = getNeighborsOnRow(x, y);
  const lateralConnectionChance = HORIZONTAL_CONNECTION_CHANCE * (1.1 - server.depth * 0.01);
  horizontalNeighbors.forEach((neighbor) => {
    if (Math.random() < lateralConnectionChance) {
      connectServers(server, neighbor);
    }
  });

  const serversAbove = getServersOnRowAbove(x);
  const serversBelow = getServersOnRowBelow(x);
  const verticalConnectionChance = VERTICAL_CONNECTION_CHANCE * (1.1 - server.depth * 0.01);
  const useFixedAdjacency = isDarknetFlagEnabled("fixedDarknetGridAdjacencyMath");
  [...serversAbove, ...serversBelow].forEach((neighbor) => {
    const distance = useFixedAdjacency
      ? Math.abs((neighbor.leftOffset ?? y) - y) + 1
      : Math.abs(neighbor.depth ?? x - x) + 1;
    if (Math.random() < verticalConnectionChance / distance) {
      connectServers(server, neighbor);
    }
  });
};

export const addServerToNetwork = (server: DarknetServer, x: number, y: number): boolean => {
  if (
    !Number.isInteger(x) ||
    x < 0 ||
    x >= DarknetState.Network.length ||
    !Number.isInteger(y) ||
    y < 0 ||
    y >= DarknetState.Network[x].length
  ) {
    console.error(`Invalid Darknet network coordinate for server '${server.hostname}': (${x}, ${y})`);
    return false;
  }
  if (DarknetState.Network[x][y]?.hostname) {
    exceptionAlert(
      `Server already exists at this coordinate. Hostname: ${DarknetState.Network[x][y].hostname}. Coordinate: ${x}-${y}`,
      true,
    );
    return false;
  }

  DarknetState.Network[x][y] = server;
  server.depth = x;
  server.leftOffset = y;

  addRandomConnections(server);
  addGuaranteedConnection(server);

  if (server.depth === 0) {
    const darkWebRoot = GetServer(SpecialServers.DarkWeb);
    if (darkWebRoot) {
      connectServers(server, darkWebRoot);
    }
  }
  const maxDepth = getNetDepth();
  if (server.depth === maxDepth - 1) {
    const labyrinth = getLabyrinthDetails().lab;
    if (labyrinth) {
      connectServers(server, labyrinth);
    }
  }
  return true;
};
