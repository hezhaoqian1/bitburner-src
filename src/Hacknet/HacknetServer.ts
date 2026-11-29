import { CONSTANTS } from "../Constants";

import { IHacknetNode } from "./IHacknetNode";

import { BaseServer } from "../Server/BaseServer";
import { HacknetServerConstants } from "./data/Constants";
import {
  calculateHashGainRate,
  calculateLevelUpgradeCost,
  calculateRamUpgradeCost,
  calculateCoreUpgradeCost,
  calculateCacheUpgradeCost,
} from "./formulas/HacknetServers";

import { IPAddress } from "../Types/strings";
import { createRandomIp } from "../utils/IPAddress";

import { type IReviverValue } from "../utils/JSONReviver";
import { makeSerializable } from "../utils/GenericReviver";
import { Player } from "@player";

interface HacknetServerConstructorParams {
  adminRights?: boolean;
  hostname: string;
  ip?: IPAddress;
  isConnectedTo?: boolean;
  maxRam?: number;
  organizationName?: string;
}

/** Hacknet Servers - Reworked Hacknet Node mechanic for BitNode-9 */
export class HacknetServer extends BaseServer implements IHacknetNode {
  // Cache level. Affects hash Capacity
  cache = 1;

  // Number of cores. Improves hash production
  cores = 1;

  // Number of hashes that can be stored by this Hacknet Server
  hashCapacity = 0;

  // Hashes produced per second
  hashRate = 0;

  // Similar to Node level. Improves hash production
  level = 1;

  // How long this HacknetServer has existed, in seconds
  onlineTimeSeconds = 0;

  // Total number of hashes earned by this server
  totalHashesGenerated = 0;

  // Flag indicating whether this is a server owned by the player (e.g., home, cloud servers, hacknet servers)
  purchasedByPlayer = true;

  isHacknetServer = true;

  constructor(params: HacknetServerConstructorParams = { hostname: "", ip: createRandomIp() }) {
    super(params);

    this.maxRam = 1;
    this.updateHashCapacity();
  }

  calculateCacheUpgradeCost(levels: number): number {
    return calculateCacheUpgradeCost(this.cache, levels);
  }

  calculateCoreUpgradeCost(levels: number, costMult: number): number {
    return calculateCoreUpgradeCost(this.cores, levels, costMult);
  }

  calculateLevelUpgradeCost(levels: number, costMult: number): number {
    return calculateLevelUpgradeCost(this.level, levels, costMult);
  }

  calculateRamUpgradeCost(levels: number, costMult: number): number {
    return calculateRamUpgradeCost(this.maxRam, levels, costMult);
  }

  // Process this Hacknet Server in the game loop. Returns the number of hashes generated
  process(numCycles = 1): number {
    if (!Number.isFinite(numCycles) || numCycles <= 0) {
      return 0;
    }
    const seconds = (numCycles * CONSTANTS.MilliPerCycle) / 1000;
    this.onlineTimeSeconds += seconds;

    let hashes = this.hashRate * seconds;
    if (!Number.isFinite(hashes)) {
      console.error(`Hacknet Server ${this.hostname} calculated earnings of NaN`);
      hashes = 0;
    }
    this.totalHashesGenerated += hashes;

    return hashes;
  }

  upgradeCache(levels: number): void {
    if (!Number.isFinite(levels) || levels <= 0) {
      return;
    }
    this.cache = Math.min(HacknetServerConstants.MaxCache, Math.round(this.cache + levels));
    this.updateHashCapacity();
  }

  upgradeCore(levels: number, prodMult: number): void {
    if (!Number.isFinite(levels) || levels <= 0) {
      return;
    }
    this.cores = Math.min(HacknetServerConstants.MaxCores, Math.round(this.cores + levels));
    this.updateHashRate(prodMult);
    this.cpuCores = this.cores;
  }

  upgradeLevel(levels: number, prodMult: number): void {
    if (!Number.isFinite(levels) || levels <= 0) {
      return;
    }
    this.level = Math.min(HacknetServerConstants.MaxLevel, Math.round(this.level + levels));
    this.updateHashRate(prodMult);
  }

  upgradeRam(levels: number, prodMult: number): boolean {
    if (!Number.isFinite(levels) || levels <= 0) {
      return false;
    }
    this.maxRam = Math.min(HacknetServerConstants.MaxRam, Math.round(this.maxRam * Math.pow(2, levels)));
    this.updateHashRate(prodMult);

    return true;
  }

  updateRamUsed(ram: number): void {
    super.updateRamUsed(ram);
    this.updateHashRate(Player.mults.hacknet_node_money);
  }

  updateHashCapacity(): void {
    this.hashCapacity = 32 * Math.pow(2, this.cache);
  }

  updateHashRate(prodMult: number): void {
    this.hashRate = calculateHashGainRate(this.level, this.ramUsed, this.maxRam, this.cores, prodMult);

    if (!Number.isFinite(this.hashRate)) {
      this.hashRate = 0;
      console.error(
        `Error calculating Hacknet Server hash production. This is a bug. Please report to game dev`,
        false,
      );
    }
  }

  // Custom save handling
  jsonReplacer(excludeRunningScripts?: boolean): IReviverValue {
    return this.toJSONBase("HacknetServer", HacknetServer.includedKeys, excludeRunningScripts);
  }

  // Custom load handling
  static jsonReviver(value: IReviverValue): HacknetServer {
    const server = BaseServer.fromJSONBase(value, HacknetServer, HacknetServer.includedKeys);
    server.level =
      typeof server.level === "number" && Number.isFinite(server.level)
        ? Math.min(HacknetServerConstants.MaxLevel, Math.max(1, server.level))
        : 1;
    server.cores =
      typeof server.cores === "number" && Number.isFinite(server.cores)
        ? Math.min(HacknetServerConstants.MaxCores, Math.max(1, server.cores))
        : 1;
    const rawCache = server.cache;
    const clampedCache =
      typeof rawCache === "number" && Number.isFinite(rawCache)
        ? Math.min(HacknetServerConstants.MaxCache, Math.max(1, rawCache))
        : 1;
    const cacheWasOutOfRange = clampedCache !== rawCache;
    server.cache = clampedCache;
    server.maxRam =
      typeof server.maxRam === "number" && Number.isFinite(server.maxRam)
        ? Math.min(HacknetServerConstants.MaxRam, Math.max(1, server.maxRam))
        : 1;
    server.hashRate =
      typeof server.hashRate === "number" && Number.isFinite(server.hashRate) && server.hashRate >= 0
        ? server.hashRate === 0
          ? 0
          : server.hashRate
        : 0;
    if (
      cacheWasOutOfRange ||
      typeof server.hashCapacity !== "number" ||
      !Number.isFinite(server.hashCapacity) ||
      server.hashCapacity < 0
    ) {
      server.updateHashCapacity();
    } else if (server.hashCapacity === 0) {
      server.hashCapacity = 0;
    }
    server.onlineTimeSeconds =
      typeof server.onlineTimeSeconds === "number" &&
      Number.isFinite(server.onlineTimeSeconds) &&
      server.onlineTimeSeconds >= 0
        ? server.onlineTimeSeconds === 0
          ? 0
          : server.onlineTimeSeconds
        : 0;
    server.totalHashesGenerated =
      typeof server.totalHashesGenerated === "number" &&
      Number.isFinite(server.totalHashesGenerated) &&
      server.totalHashesGenerated >= 0
        ? server.totalHashesGenerated === 0
          ? 0
          : server.totalHashesGenerated
        : 0;
    return server;
  }

  static includedKeys = BaseServer.getIncludedKeys(HacknetServer);
}

makeSerializable("HacknetServer", HacknetServer);
