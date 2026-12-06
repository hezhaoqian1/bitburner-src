/**
 * Implements functions for purchasing servers or purchasing more RAM for
 * the home computer
 */
import { AddToAllServers, createUniqueRandomIp, GetServer, renameServer } from "./AllServers";
import { safelyCreateUniqueServer } from "./ServerHelpers";

import { currentNodeMults } from "../BitNode/BitNodeMultipliers";
import { ServerConstants } from "./data/Constants";
import { Player } from "@player";

import { dialogBoxCreate } from "../ui/React/DialogBox";
import { isPowerOfTwo } from "../utils/helpers/isPowerOfTwo";
import { isIPAddress } from "../Types/strings";
import { renamePendingSpawnsServer } from "../Netscript/SafeTimeout";

// Returns the cost of purchasing a server with the given RAM
// Returns Infinity for invalid 'ram' arguments
/**
 * @param ram Amount of RAM on cloud server (GB)
 * @returns Cost of purchasing the given server. Returns infinity for invalid arguments
 */
export function getCloudServerCost(ram: number): number {
  if (!isPowerOfTwo(ram) || ram > getCloudServerMaxRam()) {
    return Infinity;
  }

  const upg = Math.max(0, Math.log(ram) / Math.log(2) - 6);

  return (
    ram *
    ServerConstants.BaseCostFor1GBOfRamServer *
    currentNodeMults.CloudServerCost *
    Math.pow(currentNodeMults.CloudServerSoftcap, upg)
  );
}

export const getCloudServerUpgradeCost = (hostname: string, ram: number): number => {
  const server = GetServer(hostname);
  if (!server) throw new Error(`Server '${hostname}' not found.`);
  if (!Player.purchasedServers.includes(server.hostname))
    throw new Error(`Server '${hostname}' is not a cloud server.`);
  if (isNaN(ram) || !isPowerOfTwo(ram) || !(Math.sign(ram) === 1))
    throw new Error(`${ram} is not a positive power of 2`);
  if (server.maxRam >= ram)
    throw new Error(`The new ram of '${hostname}' (${ram}) must be bigger than its current ram (${server.maxRam}).`);
  const targetCost = getCloudServerCost(ram);
  if (!Number.isFinite(targetCost)) {
    return Infinity;
  }
  const currentCost = getCloudServerCost(server.maxRam);
  if (!Number.isFinite(currentCost)) {
    return Infinity;
  }
  return Math.max(0, targetCost - currentCost);
};

export const upgradeCloudServer = (hostname: string, ram: number): void => {
  const server = GetServer(hostname);
  if (!server) throw new Error(`Server '${hostname}' not found.`);
  const cost = getCloudServerUpgradeCost(hostname, ram);
  if (!Player.canAfford(cost)) throw new Error(`You don't have enough money to upgrade '${hostname}'.`);
  Player.loseMoney(cost, "servers");
  server.maxRam = ram;
};

export const renameCloudServer = (hostname: string, newName: string): void => {
  if (isIPAddress(hostname)) throw new Error(`${hostname} is an IP address, not a hostname.`);
  const server = GetServer(hostname);
  if (!server) throw new Error(`Server '${hostname}' doesn't exists.`);
  if (newName == "" || isIPAddress(newName)) throw new Error(`${newName} is an invalid hostname.`);
  if (GetServer(newName)) throw new Error(`Server '${newName}' already exists.`);
  if (!Player.purchasedServers.includes(hostname)) throw new Error(`Server '${hostname}' is not a cloud server.`);
  if (newName.startsWith("hacknet-node-") || newName.startsWith("hacknet-server-")) {
    throw new Error(`'${newName}' is a reserved hostname.`);
  }
  const replace = (arr: string[], old: string, next: string): string[] => {
    return arr.map((v) => (v === old ? next : v));
  };
  Player.purchasedServers = replace(Player.purchasedServers, hostname, newName);
  if (Player.currentServer === hostname) Player.currentServer = newName;
  const home = Player.getHomeComputer();
  home.serversOnNetwork = replace(home.serversOnNetwork, hostname, newName);
  server.serversOnNetwork = replace(server.serversOnNetwork, hostname, newName);
  for (const byPid of server.runningScriptMap.values()) {
    for (const r of byPid.values()) {
      r.server = newName;
    }
  }
  server.scripts.forEach((r) => (r.server = newName));
  server.hostname = newName;
  renameServer(hostname, newName);
  renamePendingSpawnsServer(hostname, newName);
};

export function getCloudServerLimit(): number {
  return Math.round(ServerConstants.CloudServerLimit * currentNodeMults.CloudServerLimit);
}

export function getCloudServerMaxRam(): number {
  const ram = Math.round(ServerConstants.CloudServerMaxRam * currentNodeMults.CloudServerMaxRam);
  if (!Number.isFinite(ram) || ram < 1) {
    return 0;
  }

  // Round down to the largest power of 2 <= ram without 32-bit shift or IEEE-754 log2 rounding overflow
  let maxRam = 2 ** Math.min(1023, Math.floor(Math.log2(ram)));
  while (maxRam > ram) {
    maxRam /= 2;
  }
  while (maxRam * 2 <= ram) {
    maxRam *= 2;
  }
  return maxRam;
}

// Manually purchase a server (NOT through Netscript)
export function purchaseServer(hostname: string, ram: number): void {
  const cost = getCloudServerCost(ram);
  if (!Number.isFinite(cost)) {
    return;
  }

  //Check if player has enough money
  if (!Player.canAfford(cost)) {
    dialogBoxCreate("You don't have enough money to purchase this server!");
    return;
  }

  //Maximum server limit
  if (Player.purchasedServers.length >= getCloudServerLimit()) {
    dialogBoxCreate(
      "You have reached the maximum limit of " +
        getCloudServerLimit() +
        " cloud servers. " +
        "You cannot purchase any more. You can " +
        "delete some of your cloud servers using the cloud.deleteServer() Netscript function in a script",
    );
    return;
  }

  if (hostname == "") {
    dialogBoxCreate("You must enter a hostname for your new server!");
    return;
  }

  if (isIPAddress(hostname)) {
    dialogBoxCreate(`'${hostname}' is an IP address, not a valid hostname.`);
    return;
  }

  if (hostname.startsWith("hacknet-node-") || hostname.startsWith("hacknet-server-")) {
    dialogBoxCreate(`'${hostname}' is a reserved hostname, please try again.`);
    return;
  }

  // Create server
  const newServ = safelyCreateUniqueServer({
    adminRights: true,
    hostname: hostname,
    ip: createUniqueRandomIp(),
    isConnectedTo: false,
    maxRam: ram,
    organizationName: "",
    purchasedByPlayer: true,
  });
  AddToAllServers(newServ);

  // Add to Player's purchasedServers array
  Player.purchasedServers.push(newServ.hostname);

  // Connect new server to home computer
  const homeComputer = Player.getHomeComputer();
  homeComputer.serversOnNetwork.push(newServ.hostname);
  newServ.serversOnNetwork.push(homeComputer.hostname);

  Player.loseMoney(cost, "servers");

  dialogBoxCreate(
    `Cloud server successfully purchased with hostname ${newServ.hostname}.\n` +
      `It is connected to 'home' with root access.\n` +
      `Run a script on it from Terminal:\n` +
      `  scp <script.js> ${newServ.hostname}\n` +
      `  connect ${newServ.hostname}\n` +
      `  run <script.js> -t <threads>  (check RAM with 'mem <script.js>')`,
  );
}

// Manually upgrade RAM on home computer (NOT through Netscript)
export function purchaseRamForHomeComputer(): void {
  const cost = Player.getUpgradeHomeRamCost();
  if (!Player.canAfford(cost)) {
    dialogBoxCreate("You do not have enough money to purchase additional RAM for your home computer");
    return;
  }

  const homeComputer = Player.getHomeComputer();
  if (
    (Player.bitNodeOptions.restrictHomePCUpgrade && homeComputer.maxRam >= 128) ||
    homeComputer.maxRam >= ServerConstants.HomeComputerMaxRam
  ) {
    dialogBoxCreate(`You cannot upgrade your home computer RAM because it is at its maximum possible value`);
    return;
  }

  homeComputer.maxRam *= 2;
  Player.loseMoney(cost, "servers");
}
