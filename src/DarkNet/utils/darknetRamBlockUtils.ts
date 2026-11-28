import type { DarknetServer } from "../../Server/DarknetServer";
import { roundToTwo } from "../../utils/helpers/roundToTwo";

/*
 * Sets the RAM used on movable Darknet servers to account for their blocked RAM.
 */
export const applyRamBlocksToDarknetServers = (servers: Iterable<DarknetServer>): void => {
  for (const server of servers) {
    if (server.isStationary || server.hasStasisLink) {
      continue;
    }
    server.updateRamUsed(server.blockedRam);
  }
};

/*
 * Determines a random amount of blocked RAM to assign to a Darknet server, based on its maximum RAM.
 */
export const getRamBlock = (maxRam: number): number => {
  if (maxRam === 16) {
    return [0, 1, 2][Math.floor(Math.random() * 2)];
  }
  if (maxRam <= 32) {
    return [0, 2, 4][Math.floor(Math.random() * 2)];
  }

  if (maxRam <= 64) {
    return roundToTwo([16, 32, maxRam - 8][Math.floor(Math.random() * 3)]);
  }

  return roundToTwo([maxRam, maxRam - 8, maxRam - 64, maxRam / 2][Math.floor(Math.random() * 4)]);
};
