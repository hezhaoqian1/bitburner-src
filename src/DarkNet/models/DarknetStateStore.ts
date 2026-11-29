import { EventEmitter } from "../../utils/EventEmitter";
import { MAX_NET_DEPTH, NET_WIDTH } from "../Enums";
import { SpecialServers } from "../../Server/data/SpecialServers";
import type { BaseServer } from "../../Server/BaseServer";
import type { DarknetServer } from "../../Server/DarknetServer";
import type { PasswordResponse } from "./DarknetServerOptions";

let darknetTopologyRevision = 0;

export const getDarknetTopologyRevision = (): number => darknetTopologyRevision;

class DarknetEventEmitter extends EventEmitter<[]> {
  override emit(): void {
    darknetTopologyRevision++;
    super.emit();
  }
}

/** Event emitter to allow the UI to subscribe to Darknet gameplay updates in order to trigger rerenders properly */
export const DarknetEvents: EventEmitter<[]> = new DarknetEventEmitter();

export type ServerState = {
  lastLogTime?: Date;
  serverLogs: LogEntry[];
  authenticatedPIDs: number[];
};

export type LogEntry = {
  pid: number;
  message: string | PasswordResponse;
};

/**
 * If you add a new property to this global state, you must check if you need to reset it in prestigeDarknetState.
 */
export const DarknetState = {
  // If this is null, network mutation is allowed. If this is a function,
  // mutation is frozen and calling the function releases the lock.
  // *Only* the lock function may reset this to null.
  mutationLock: null as (() => void) | null,
  openServer: null as BaseServer | null,
  nextMutation: Promise.resolve(),
  nextMutationResolver: null as (() => void) | null,
  storedCycles: 0,
  hasUsedHeartbleed: false,
  cyclesSinceLastMutation: 0,

  Network: new Array(MAX_NET_DEPTH).fill(null).map(() => new Array<DarknetServer | null>(NET_WIDTH).fill(null)),

  labyrinth: null as string[] | null,
  labEndpoint: null as [number, number] | null,
  /**
   * This property may contain data of dead PIDs. Call cleanUpLabyrinthLocations before using this property if you
   * want to get data of alive PIDs.
   */
  labLocations: {} as Record<number, [number, number] | undefined>,

  lastPhishingCacheTime: new Date(),
  lastCctRewardTime: new Date(),
  lastStormTime: new Date(),

  stockPromotions: {} as Record<string, number>,
  migrationInductionServers: new Map<string, number>(),

  /**
   * Do NOT access the server state directly via this property. You must call getServerState.
   */
  serverState: new Map<string, ServerState>(),
  /**
   * Much like AllServers, this contains both hostnames and IP addresses in a single set.
   *
   * A note about memory use: On Chrome 144.0.7559.133, memory tests indicate that a
   * dense array takes ~4 bytes/entry. A Set takes ~10.24 bytes/entry. And the
   * strings we are storing inside take 14 + length bytes each. Random IPs
   * average (10+90*2+156*3)*4/256+3 = 13.28 chars, so 27.28 bytes. The
   * hostnames I don't know how to estimate, but same ballpark.
   *
   * There's two points to this:
   * 1. Most of the cost comes from the strings, so using an array won't save
   *    much compared to a Set. It's better to use a Set for fast lookups.
   * 2. The size of this Set can grow without bound over time, so it's
   *    important that servers not get deleted too aggressively. A
   *    conservative estimate is 80 bytes/server, since there are two entries.
   */
  offlineServers: new Set<string>(),
  showFullNetwork: false,
  zoomIndex: 7,
  netViewTopScroll: 0,
  netViewLeftScroll: 0,
};

export function prestigeDarknetState(prestigeSourceFile: boolean): void {
  DarknetState.mutationLock?.();
  DarknetState.openServer = null;
  DarknetState.storedCycles = 0;
  if (prestigeSourceFile) {
    DarknetState.hasUsedHeartbleed = false;
  }
  DarknetState.cyclesSinceLastMutation = 0;
  DarknetState.Network = new Array(MAX_NET_DEPTH).fill(null).map(() => new Array<null>(NET_WIDTH).fill(null));
  DarknetState.labyrinth = null;
  DarknetState.labEndpoint = null;
  DarknetState.labLocations = {};
  DarknetState.lastPhishingCacheTime = new Date();
  DarknetState.lastCctRewardTime = new Date();
  DarknetState.lastStormTime = new Date();
  DarknetState.stockPromotions = {};
  DarknetState.migrationInductionServers.clear();
  DarknetState.serverState.clear();
  DarknetState.offlineServers.clear();
  DarknetState.zoomIndex = 7;
  DarknetState.netViewTopScroll = 0;
  DarknetState.netViewLeftScroll = 0;
  DarknetState.nextMutationResolver = null;
  DarknetState.nextMutation = new Promise((resolve) => {
    DarknetState.nextMutationResolver = resolve;
  });
  darknetTopologyRevision++;
}

export const cleanupDarknetPidState = (pid: number): void => {
  if (!Number.isInteger(pid) || pid < 0) {
    return;
  }
  if (Object.hasOwn(DarknetState.labLocations, pid)) {
    Reflect.deleteProperty(DarknetState.labLocations, pid);
  }
  for (const state of DarknetState.serverState.values()) {
    const pids = state.authenticatedPIDs;
    if (pids.length === 0 || !pids.includes(pid)) {
      continue;
    }
    state.authenticatedPIDs = pids.filter((authPid) => authPid !== pid);
  }
};

/**
 * Get the server state. It will initialize the state if it does not exist in DarknetState.serverState.
 */
export const getServerState = (hostname: string): ServerState => {
  const currentState = DarknetState.serverState.get(hostname);
  if (currentState) {
    return currentState;
  }
  const newState = {
    serverLogs: [],
    lastLogTime: undefined,
    authenticatedPIDs: [],
  };
  DarknetState.serverState.set(hostname, newState);
  return newState;
};

export const storeDarknetCycles = (cycles: number): void => {
  if (!Number.isFinite(DarknetState.storedCycles) || DarknetState.storedCycles < 0) {
    DarknetState.storedCycles = 0;
  }
  if (!Number.isFinite(DarknetState.cyclesSinceLastMutation) || DarknetState.cyclesSinceLastMutation < 0) {
    DarknetState.cyclesSinceLastMutation = 0;
  }
  if (!Number.isFinite(cycles) || cycles <= 0) {
    return;
  }

  DarknetState.storedCycles += cycles;
  DarknetState.cyclesSinceLastMutation += cycles;
};

export const triggerNextUpdate = (): void => {
  DarknetState.nextMutationResolver?.();
  DarknetState.nextMutation = new Promise((resolve) => {
    DarknetState.nextMutationResolver = resolve;
  });
};

export const isAuthenticated = (server: DarknetServer, pid: number): boolean => {
  if (!server.hasAdminRights) {
    return false;
  }
  const serverState = getServerState(server.hostname);
  return serverState.authenticatedPIDs.includes(pid) || server.hostname === SpecialServers.DarkWeb;
};

export const isDarknetServerOffline = (host: string): boolean => DarknetState.offlineServers.has(host);

export const markHeartbleedUsed = (): void => {
  DarknetState.hasUsedHeartbleed = true;
};

export const hasUsedHeartbleed = (): boolean => DarknetState.hasUsedHeartbleed;

export const getNextMutationPromise = (): Promise<void> => DarknetState.nextMutation;

export const getMigrationProgress = (host: string): number => DarknetState.migrationInductionServers.get(host) ?? 0;

export const setMigrationProgress = (host: string, progress: number): void => {
  DarknetState.migrationInductionServers.set(host, progress);
};

export const addStockPromotion = (symbol: string, amount: number): void => {
  if (!Number.isFinite(amount) || amount <= 0) {
    return;
  }
  const promotions = DarknetState.stockPromotions ?? (DarknetState.stockPromotions = {});
  const rawCurrent: unknown = Object.hasOwn(promotions, symbol) ? promotions[symbol] : 0;
  const current = typeof rawCurrent === "number" && Number.isFinite(rawCurrent) && rawCurrent > 0 ? rawCurrent : 0;
  Object.defineProperty(promotions, symbol, {
    value: current + amount,
    writable: true,
    enumerable: true,
    configurable: true,
  });
};

export const getDarknetVolatilityMult = (symbol: string): number => {
  const promotions = DarknetState.stockPromotions;
  const rawCharges: unknown = promotions != null && Object.hasOwn(promotions, symbol) ? promotions[symbol] : 0;
  const charges = typeof rawCharges === "number" && Number.isFinite(rawCharges) && rawCharges > 0 ? rawCharges : 0;
  const growthRate = 0.001;
  return 1 + (1 - Math.exp(-growthRate * charges) + 2 * (1 - Math.exp(-growthRate * 0.15 * charges)));
};

export const scaleDarknetVolatilityIncreases = (scalar: number): void => {
  const promotions = DarknetState.stockPromotions;
  if (promotions == null || !Number.isFinite(scalar) || scalar < 0) {
    return;
  }
  for (const symbol of Object.keys(promotions)) {
    const current = promotions[symbol];
    if (typeof current === "number" && Number.isFinite(current) && current > 0) {
      promotions[symbol] = current * scalar;
    }
  }
};

export const getShowFullNetwork = (): boolean => DarknetState.showFullNetwork;

export const setShowFullNetwork = (showFullNetwork: boolean): void => {
  DarknetState.showFullNetwork = showFullNetwork;
  DarknetEvents.emit();
};

export const notifyDarknetStateChanged = (): void => {
  DarknetEvents.emit();
};

export const setOpenServer = (server: BaseServer | null): void => {
  DarknetState.openServer = server;
};

export const setNetworkViewport = (top: number, left: number): void => {
  DarknetState.netViewTopScroll = top;
  DarknetState.netViewLeftScroll = left;
};

export const setZoomIndex = (zoomIndex: number): void => {
  DarknetState.zoomIndex = zoomIndex;
};

// Set up initial promises
triggerNextUpdate();
