import type { PasswordResponse } from "../models/DarknetServerOptions";
import { addSessionToServer } from "../models/DarknetState";
import { DarknetEvents, DarknetState } from "../models/DarknetStateStore";
import { calculatePasswordAttemptChaGain } from "./effects";
import { Player } from "@player";
import { SpecialServers } from "../../Server/data/SpecialServers";
import { AugmentationName } from "@enums";
import type { DarknetServer } from "../../Server/DarknetServer";
import { ResponseCodeEnum } from "../Enums";
import { addCacheToServer } from "../utils/darknetCacheUtils";
import { getLabyrinthDetails, LAB_CACHE_NAME, type LocationStatus } from "../utils/darknetLabyrinthMeta";
import type { SuccessResult } from "@nsdefs";

export {
  assertLocationStatus,
  getLabAugReward,
  getLabyrinthChaRequirement,
  getLabyrinthDetails,
  getLabyrinthServerNames,
  getNetDepth,
  isLabyrinthServer,
  isLocationStatus,
  LAB_CACHE_NAME,
  labData,
} from "../utils/darknetLabyrinthMeta";
export type { LocationStatus } from "../utils/darknetLabyrinthMeta";

const NORTH = [0, -1];
const EAST = [1, 0];
const SOUTH = [0, 1];
const WEST = [-1, 0];

const WALL = "█";
const PATH = " ";

const MULTI_MAZE_THRESHOLD = 5;

/**
 * Generates a maze using the stack-based iterative backtracking algorithm.
 * This builds the maze by moving in random directions, removing walls as it goes through unvisited nodes.
 * If it hits a dead end with only visited nodes, it backtracks to the last node with unvisited neighbors.
 * @param width - the width of the maze
 * @param height - the height of the maze
 * @returns a 2D char array representing the maze, where "█" is a wall, " " is a path, "S" is the start, and "E" is the end
 */
export const generateMaze = (width: number = 41, height: number = 29): string[] => {
  const safeWidth = Number.isFinite(width) ? Math.max(3, Math.floor(width)) : 41;
  const safeHeight = Number.isFinite(height) ? Math.max(3, Math.floor(height)) : 29;
  // Make a simple maze below the threshold
  if (safeWidth < MULTI_MAZE_THRESHOLD || safeHeight < MULTI_MAZE_THRESHOLD) {
    return mazeMaker(safeWidth, safeHeight).map((row) => row.join(""));
  }

  // Stitch together 4 mazes for more interesting geometry

  const halfWidth = Math.ceil(safeWidth / 2);
  const halfHeight = Math.ceil(safeHeight / 2);

  // Above the threshold, join together 4 mazes and make some breaks in the walls
  const maze1 = mazeMaker(halfWidth, halfHeight);
  const maze2 = mazeMaker(halfWidth, halfHeight);
  const maze3 = mazeMaker(halfWidth, halfHeight);
  const maze4 = mazeMaker(halfWidth, halfHeight);

  const resultingMazeTopHalf = maze1.map((row, y) => row.slice(0, -1).concat(maze2[y]));
  const resultingMazeBottomHalf = maze3.map((row, y) => row.slice(0, -1).concat(maze4[y]));
  const resultingMaze = resultingMazeTopHalf.slice(0, -1).concat(resultingMazeBottomHalf);

  const subWidth = maze1[0].length - 1;
  const subHeight = maze1.length - 1;

  // Add gaps in the walls between the mazes
  const randomTopGap = Math.floor((Math.random() * halfHeight) / 4) * 2 + 1;
  resultingMaze[randomTopGap][subWidth] = PATH;

  const randomLeftGap = Math.floor((Math.random() * halfWidth) / 4) * 2 + 1;
  resultingMaze[subHeight][randomLeftGap] = PATH;

  const randomBottomGap = Math.floor((Math.random() * halfHeight) / 4) * 2 + 1;
  resultingMaze[resultingMaze.length - randomBottomGap - 1][subWidth] = PATH;

  const randomRightGap = Math.floor((Math.random() * halfWidth) / 4) * 2 + 1;
  resultingMaze[subHeight][resultingMaze[0].length - randomRightGap - 1] = PATH;

  return resultingMaze.map((row) => row.join(""));
};

const mazeMaker = (setWidth: number, setHeight: number): string[][] => {
  const clampedWidth = Math.max(3, Math.floor(setWidth));
  const clampedHeight = Math.max(3, Math.floor(setHeight));
  const width = clampedWidth % 2 === 0 ? clampedWidth + 1 : clampedWidth;
  const height = clampedHeight % 2 === 0 ? clampedHeight + 1 : clampedHeight;
  const maze: string[][] = Array.from({ length: height }, () => Array<string>(width).fill(WALL));
  const stack: [number, number][] = [];
  stack.push([1, 1]);
  const directions = [NORTH, EAST, SOUTH, WEST];
  while (stack.length > 0) {
    const node = stack.pop();
    if (!node?.[0] || !node[1]) throw new Error("Invalid stack pop");
    const [x, y] = node;

    const neighbors = directions
      .map(([dx, dy]) => [x + dx * 2, y + dy * 2])
      .filter(([nx, ny]) => nx > 0 && nx < width && ny > 0 && ny < height && maze[ny][nx] === WALL);

    if (neighbors.length > 0) {
      stack.push([x, y]);
      const [nx, ny] = neighbors[Math.floor(Math.random() * neighbors.length)];
      maze[(y + ny) / 2][(x + nx) / 2] = PATH;
      maze[ny][nx] = PATH;
      stack.push([nx, ny]);
    }
  }

  maze[1][1] = PATH;
  return maze;
};

export const getSurroundingsVisualized = (
  maze: string[],
  x: number,
  y: number,
  range = 1,
  showPlayer = false,
  showEnd = false,
): string => {
  const result: string[] = [];
  const [endpointY, endpointX] = DarknetState.labEndpoint ?? [maze[0].length - 2, maze.length - 2];
  for (let i = y - range; i <= y + range; i++) {
    let row = "";
    for (let j = x - range; j <= x + range; j++) {
      if (i === y && j === x && showPlayer) {
        row += "@";
        continue;
      }
      if (i === endpointX && j === endpointY && showEnd) {
        row += "X";
        continue;
      }
      row += maze[i]?.[j] ?? PATH;
    }
    result.push(row);
  }

  return result.join("\n");
};

const getLocationStatus = (pid: number, createIfMissing = true): LocationStatus => {
  const [initialX, initialY] = getPositionInLab(pid, createIfMissing);
  const surroundings = getSurroundingsVisualized(getLabMaze(), initialX, initialY).split("\n");
  return {
    coords: [initialX, initialY],
    north: surroundings[0][1] === PATH,
    east: surroundings[1][2] === PATH,
    south: surroundings[2][1] === PATH,
    west: surroundings[1][0] === PATH,
  };
};

export const getLabyrinthLocationReport = (pid: number, createIfMissing = true): SuccessResult<LocationStatus> => {
  return {
    ...getLocationStatus(pid, createIfMissing),
    success: true,
  };
};

export const handleLabyrinthPassword = (
  attemptedPassword: string,
  server: DarknetServer,
  pid: number,
): PasswordResponse => {
  const labDetails = getLabyrinthDetails();

  if (Player.skills.charisma < labDetails.cha) {
    const failureMessages = [
      `You find yourself lost and confused. You need to be more charismatic to navigate the labyrinth.`,
      `You stumble in the dark. You need more moxie to find your way.`,
      `You feel the walls closing in. You need to be more charming to escape.`,
      `You are unable to make any progress. You need more charisma to find the secret.`,
    ];
    return {
      passwordAttempted: attemptedPassword,
      code: ResponseCodeEnum.NotEnoughCharisma,
      message: failureMessages[Math.floor(Math.random() * failureMessages.length)],
    };
  }

  const maze = getLabMaze();
  const [initialX, initialY] = getPositionInLab(pid);
  const end = DarknetState.labEndpoint ?? [maze[0].length - 2, maze.length - 2];
  const [dx, dy] = getDirectionFromInput(attemptedPassword);
  const newLocation: [number, number] = [initialX + dx * 2, initialY + dy * 2];

  const labServer = labDetails.lab;
  if (!labServer) {
    throw new Error("Labyrinth server is missing!");
  }

  if (labServer.hasAdminRights) {
    addSessionToServer(labServer, pid);
    return {
      passwordAttempted: attemptedPassword,
      code: ResponseCodeEnum.Success,
      message: "You have discovered the end of the labyrinth.",
      data: labServer.password,
    };
  }

  if (!labServer.hasAdminRights && attemptedPassword === labServer.password) {
    return {
      passwordAttempted: attemptedPassword,
      code: ResponseCodeEnum.AuthFailure,
      message: `You have decided, after some deliberation, that the best way to beat a maze is to find the end, and not to try and skip it.`,
    };
  }
  const initialSurroundings = getSurroundingsVisualized(maze, initialX, initialY, 1, true, false);

  const potentialWall: [number, number] = [initialX + dx, initialY + dy];
  if (maze[potentialWall[1]]?.[potentialWall[0]] !== PATH) {
    return {
      passwordAttempted: attemptedPassword,
      code: ResponseCodeEnum.AuthFailure,
      message: `You cannot go that way. You are still at ${initialX},${initialY}.`,
      data: initialSurroundings,
    };
  }

  if (!dx && !dy) {
    return {
      passwordAttempted: attemptedPassword,
      code: ResponseCodeEnum.AuthFailure,
      message: `You don't know how to do that. Try a command such as "go north"`,
      data: initialSurroundings,
    };
  }

  DarknetState.labLocations[pid] = newLocation;

  if (newLocation[0] == end[0] && newLocation[1] == end[1]) {
    const gainedAdminRights = !server.hasAdminRights;
    Player.gainCharismaExp(calculatePasswordAttemptChaGain(server, 32, true));
    server.hasAdminRights = true;
    for (let i = 0; i < getCacheCount(); i++) {
      addCacheToServer(server, false, LAB_CACHE_NAME);
    }
    addSessionToServer(labServer, pid);
    if (gainedAdminRights) {
      DarknetEvents.emit();
    }

    return {
      passwordAttempted: attemptedPassword,
      code: ResponseCodeEnum.Success,
      message: "You have successfully navigated the labyrinth! Congratulations",
      data: labServer.password,
    };
  }

  const newSurroundings = getSurroundingsVisualized(maze, newLocation[0], newLocation[1], 1, true, false);
  return {
    passwordAttempted: attemptedPassword,
    code: ResponseCodeEnum.AuthFailure,
    message: `You have moved to ${newLocation[0]},${newLocation[1]}.`,
    data: newSurroundings,
  };
};

function installedThreadLevel(): number {
  return Player.augmentations.find((aug) => aug.name === AugmentationName.TheThread)?.level ?? 0;
}

const getCacheCount = (): number => {
  if (getLabyrinthDetails().name !== SpecialServers.BonusLab) {
    return 1;
  }
  // For first three completions, award 3 levels of The Thread
  if (installedThreadLevel() < 9) {
    return 3;
  }
  // For the next three completions, award 2 levels of The Thread
  if (installedThreadLevel() < 15) {
    return 2;
  }
  // After that, reward only 1
  return 1;
};

export const getPositionInLab = (pid: number, createIfMissing = true): [number, number] => {
  if (!createIfMissing) {
    return DarknetState.labLocations[pid] ?? [1, 1];
  }
  const [offsetX, offsetY] = getRandomOffset();
  DarknetState.labLocations[pid] ??= [1 + offsetX, 1 + offsetY];
  return DarknetState.labLocations[pid];
};

const getDirectionFromInput = (input: string): number[] => {
  const direction = input
    .split(" ")
    .map((word) => getOrdinalInput(word))
    .filter((d) => d);
  return direction[0] ?? [0, 0];
};

const getOrdinalInput = (input: string): number[] | null => {
  if (["n", "north", "up"].find((i) => input.toLowerCase().trim() === i)) {
    return NORTH;
  }
  if (["e", "east", "right"].find((i) => input.toLowerCase().trim() === i)) {
    return EAST;
  }
  if (["s", "south", "down"].find((i) => input.toLowerCase().trim() === i)) {
    return SOUTH;
  }
  if (["w", "west", "left"].find((i) => input.toLowerCase().trim() === i)) {
    return WEST;
  }
  return null;
};

export const getLabMaze = (): string[] => {
  if (!DarknetState.labyrinth) {
    const { mazeWidth, mazeHeight } = getLabyrinthDetails();
    const bonusSize = Math.min(installedThreadLevel() * 4, 900);
    DarknetState.labyrinth = generateMaze(mazeWidth + bonusSize, mazeHeight + bonusSize);
    const [offsetX, offsetY] = getRandomOffset();
    DarknetState.labEndpoint = [
      DarknetState.labyrinth[0].length - 2 - offsetX,
      DarknetState.labyrinth.length - 2 - offsetY,
    ];
  }
  return DarknetState.labyrinth;
};

const getRandomOffset = () => {
  if (!getLabyrinthDetails().offsetStartAndEnd) {
    return [0, 0];
  }
  const maxOffset = Math.min(3 + installedThreadLevel() / 3, (DarknetState.labyrinth?.length ?? 30) / 4);
  const offsetX = Math.floor(Math.random() * maxOffset) * 2;
  const offsetY = Math.floor(Math.random() * maxOffset) * 2;
  return [offsetX, offsetY];
};
