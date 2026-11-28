import { BaseServer } from "./BaseServer";
import type { IReviverValue } from "../utils/JSONReviver";
import { makeSerializable } from "../utils/GenericReviver";
import { MAX_NET_DEPTH, NET_WIDTH, exampleDarknetServerData } from "../DarkNet/Enums";
import { createRandomIp } from "../utils/IPAddress";
import type { CacheFilePath } from "../Paths/CacheFilePath";
import type { IPAddress } from "../Types/strings";
import type { DarknetServerData } from "../DarkNet/utils/darknetServerUtils";
import { assertObject } from "../utils/TypeAssertion";

export interface DarknetServerConstructorParams {
  // Properties of BaseServer
  hostname: string;
  ip: IPAddress;
  maxRam: number;
  // Properties of DarknetServer
  password: string;
  modelId: string;
  staticPasswordHint: string;
  passwordHintData: string;
  difficulty: number;
  depth: number;
  leftOffset: number;
  hasStasisLink: boolean;
  blockedRam: number;
  logTrafficInterval: number;
  requiredCharismaSkill: number;
  isStationary: boolean;
}

export class DarknetServer extends BaseServer implements DarknetServerData {
  // Override the optional "backdoorInstalled" property in BaseServer
  backdoorInstalled: boolean = false;

  /** Random reward caches on this server */
  caches: CacheFilePath[] = [];
  /** The password for the server, used for authentication */
  password: string;
  /** The model of the server. Similar models have similar vulnerabilities. */
  modelId: string;
  /** The generic password prompt for the server */
  staticPasswordHint: string;
  /** Data associated with the password hint */
  passwordHintData: string;
  /** The difficulty rating of the server, associated with its original depth in the net */
  difficulty: number;
  /** The depth of the server in the net */
  depth: number;
  /** The left offset of the server in the net */
  leftOffset: number;
  /** If the server has a stasis link applied */
  hasStasisLink: boolean;
  /** The amount of ram blocked by the server owner */
  blockedRam: number;
  /** The interval at which the server logs traffic */
  logTrafficInterval: number;
  /** The charisma skill required to heartbleed the server */
  requiredCharismaSkill: number;
  /** If this darknet server cannot be moved. True for fixed/story servers. */
  isStationary: boolean;
  /** The number of CPU cores on the server. Included to make sure that grow etc on the server work as expected */
  cpuCores: number = 1;

  constructor(
    params: DarknetServerConstructorParams = {
      ...exampleDarknetServerData,
      ip: createRandomIp(),
      password: "",
      leftOffset: 0,
      isStationary: false,
    },
  ) {
    super(params);
    this.password = params.password;
    this.modelId = params.modelId;
    this.maxRam = params.maxRam;
    this.staticPasswordHint = params.staticPasswordHint;
    this.passwordHintData = params.passwordHintData;
    this.difficulty = params.difficulty;
    this.depth = params.depth;
    this.leftOffset = params.leftOffset;
    this.hasStasisLink = params.hasStasisLink;
    this.blockedRam = params.blockedRam;
    this.logTrafficInterval = params.logTrafficInterval;
    this.requiredCharismaSkill = params.requiredCharismaSkill;
    this.isStationary = params.isStationary;
  }

  jsonReplacer(excludeRunningScripts?: boolean): IReviverValue {
    return this.toJSONBase("DarknetServer", DarknetServer.includedKeys, excludeRunningScripts);
  }

  static jsonReviver(value: IReviverValue): DarknetServer {
    const server = BaseServer.fromJSONBase(value, DarknetServer, DarknetServer.includedKeys);
    assertObject(value.data);
    const data = value.data;

    // Remove duplicate .cache files and drop null/non-string entries.
    const rawCaches: unknown = server.caches;
    if (!Array.isArray(rawCaches)) {
      server.caches = [];
    } else {
      const seenCaches = new Set<string>();
      const sanitizedCaches: CacheFilePath[] = [];
      let hasDuplicates = false;
      let hasInvalid = false;
      for (let i = 0; i < rawCaches.length; ++i) {
        if (!(i in rawCaches)) {
          hasInvalid = true;
          continue;
        }
        const entry: unknown = rawCaches[i];
        if (typeof entry !== "string") {
          hasInvalid = true;
          continue;
        }
        if (seenCaches.has(entry)) {
          hasDuplicates = true;
          continue;
        }
        seenCaches.add(entry);
        sanitizedCaches.push(entry as CacheFilePath);
      }
      if (hasDuplicates) {
        console.warn("Found duplicate cache files in ", server.caches);
      }
      if (hasDuplicates || hasInvalid) {
        server.caches = sanitizedCaches;
      }
    }

    // Validate grid coordinate pair: either both are valid in-bounds integer grid coordinates,
    // or the server is stationary/unplaced and both coordinates are normalized to (-1, -1).
    const validGridDepth = Number.isInteger(server.depth) && server.depth >= 0 && server.depth < MAX_NET_DEPTH;
    const rawLeftOffset =
      Object.hasOwn(data, "leftOffset") && data.leftOffset !== undefined ? data.leftOffset : server.leftOffset;
    const validGridLeftOffset =
      typeof rawLeftOffset === "number" &&
      Number.isInteger(rawLeftOffset) &&
      rawLeftOffset >= 0 &&
      rawLeftOffset < NET_WIDTH;
    if (!validGridDepth || !validGridLeftOffset) {
      server.depth = -1;
      server.leftOffset = -1;
    }

    // Clamp blockedRam to [0, maxRam] and guard non-negative stats and logTrafficInterval.
    if (server.blockedRam < 0) {
      server.blockedRam = 0;
    } else if (server.blockedRam > server.maxRam) {
      server.blockedRam = server.maxRam;
    }
    if (server.difficulty < 0) {
      server.difficulty = 0;
    }
    if (server.requiredCharismaSkill < 0) {
      server.requiredCharismaSkill = 0;
    }
    if (server.logTrafficInterval !== -1 && server.logTrafficInterval <= 0) {
      server.logTrafficInterval = -1;
    }

    return server;
  }

  static includedKeys = BaseServer.getIncludedKeys(DarknetServer);
}

makeSerializable("DarknetServer", DarknetServer);
