import { DarknetState } from "../models/DarknetStateStore";
import { DarknetServer } from "../../Server/DarknetServer";
import { AIR_GAP_DEPTH, MS_PER_MUTATION_PER_ROW, NET_WIDTH } from "../Enums";
import { GetAllServers } from "../../Server/AllServers";
import { SpecialServers } from "../../Server/data/SpecialServers";
import { getLabyrinthDetails, getNetDepth } from "./darknetLabyrinthMeta";
import { CONSTANTS } from "../../Constants";
import { Player } from "@player";
import { isDarknetFlagEnabled } from "../DarknetFeatureFlags";
import {
  analyzeDarknetRelayBackboneInGraph,
  analyzeDarknetTopologyHealthInGraph,
  buildDarknetRelayBreakdownInGraph,
  computeDarknetRelayAuthBonusInGraph,
  computeDarknetRelayCacheBonusInGraph,
  computeDarknetRelayHeartbleedBonusInGraph,
  computeDarknetRelayLabyrinthBonusInGraph,
  computeDarknetRelayMigrationBonusInGraph,
  computeDarknetRelayOverlayStateInGraph,
  computeDarknetRelayPhishingBonusInGraph,
  computeDarknetRelayRamReallocBonusInGraph,
  computeDarknetRelayStasisBonusInGraph,
  computeDarknetRelayStatusInGraph,
  computeDarknetRelayStockPromoBonusInGraph,
  computeDarknetRelayStormShieldInGraph,
  computeDarknetSignalRelayBonusInGraph,
  findDarknetShortestPathInGraph,
  getDarknetRelayCoverageMapInGraph,
  getDarknetSignalRelayBackboneHostsInGraph,
  hasAnyDarknetRelayGameplayFlagEnabled,
  planDarknetRelayChainInGraph,
  planDarknetRelayExpansionInGraph,
  planDarknetRelayHardeningInGraph,
  planDarknetRelaySwapInGraph,
  recommendNextDarknetRelayAnchorInGraph,
  type DarknetPathOptions,
  type DarknetPathResult,
  type DarknetRelayAnchorOptions,
  type DarknetRelayAnchorRecommendation,
  type DarknetRelayAuthBonus,
  type DarknetRelayBackboneAnalysis,
  type DarknetRelayBreakdownSnapshot,
  type DarknetRelayCacheBonus,
  type DarknetRelayChainPlan,
  type DarknetRelayChainPlanOptions,
  type DarknetRelayCoverageMap,
  type DarknetRelayCoverageMapOptions,
  type DarknetRelayExpansionOptions,
  type DarknetRelayExpansionPlan,
  type DarknetRelayHardeningOptions,
  type DarknetRelayHardeningPlan,
  type DarknetRelayHeartbleedBonus,
  type DarknetRelayLabyrinthBonus,
  type DarknetRelayMigrationBonus,
  type DarknetRelayOverlayGraphState,
  type DarknetRelayPhishingBonus,
  type DarknetRelayRamReallocBonus,
  type DarknetRelayStasisBonus,
  type DarknetRelayStatusSnapshot,
  type DarknetRelayStockPromoBonus,
  type DarknetRelayStormShieldBonus,
  type DarknetRelaySwapOptions,
  type DarknetRelaySwapPlan,
  type DarknetSignalRelayBonus,
  type DarknetTopologyHealthSnapshot,
  type DarknetTopologyNode,
} from "./darknetPathfinding";

export {
  buildDarknetRelayBreakdownInGraph,
  classifyDarknetRelayOverlayEdge,
  computeDarknetRelayAuthBonusInGraph,
  computeDarknetRelayOverlayStateInGraph,
  formatDarknetRelayAuthDetail,
  formatDarknetRelayLabyrinthDetail,
  hasAnyDarknetRelayGameplayFlagEnabled,
} from "./darknetPathfinding";
export type { DarknetRelayBackboneNode, DarknetRelayChainStep } from "./darknetPathfinding";
export type {
  DarknetPathOptions,
  DarknetPathResult,
  DarknetRelayAnchorOptions,
  DarknetRelayAnchorRecommendation,
  DarknetRelayAuthBonus,
  DarknetRelayBackboneAnalysis,
  DarknetRelayBreakdownAuthStack,
  DarknetRelayBreakdownCategory,
  DarknetRelayBreakdownEffectRow,
  DarknetRelayBreakdownExemptionRow,
  DarknetRelayBreakdownNetworkSummary,
  DarknetRelayBreakdownNodeDetail,
  DarknetRelayBreakdownNodeRole,
  DarknetRelayBreakdownOptions,
  DarknetRelayBreakdownPillarRow,
  DarknetRelayBreakdownSnapshot,
  DarknetRelayCacheBonus,
  DarknetRelayChainPlan,
  DarknetRelayChainPlanOptions,
  DarknetRelayCoverageMap,
  DarknetRelayCoverageMapOptions,
  DarknetRelayCoverageNode,
  DarknetRelayCoverageRole,
  DarknetRelayEdgeVisualKind,
  DarknetRelayExpansionOptions,
  DarknetRelayExpansionPlan,
  DarknetRelayExpansionStep,
  DarknetRelayHardeningOptions,
  DarknetRelayHardeningPlan,
  DarknetRelayHardeningStep,
  DarknetRelayHeartbleedBonus,
  DarknetRelayLabyrinthBonus,
  DarknetRelayMigrationBonus,
  DarknetRelayOverlayGraphState,
  DarknetRelayPhishingBonus,
  DarknetRelayRamReallocBonus,
  DarknetRelayStasisBonus,
  DarknetRelayStatusSnapshot,
  DarknetRelayStockPromoBonus,
  DarknetRelayStormShieldBonus,
  DarknetRelaySwapOptions,
  DarknetRelaySwapPlan,
  DarknetSignalRelayBonus,
  DarknetTopologyHealthSnapshot,
  DarknetTopologyNode,
} from "./darknetPathfinding";

export const getDarknetCyclesPerMutation = () => {
  const depth = getNetDepth();
  const cycleRate = MS_PER_MUTATION_PER_ROW / CONSTANTS.MilliPerCycle;
  const rateMultiplier = Player.bitNodeN !== 15 ? 2 : 1;
  return (rateMultiplier * cycleRate) / depth;
};

export const hasDarknetBonusTime = () => DarknetState.storedCycles > getDarknetCyclesPerMutation() * 2;

export const getAllOpenPositions = (minDepth: number, maxDepth: number): [number, number][] => {
  if (!Number.isFinite(minDepth) || !Number.isFinite(maxDepth)) {
    return [];
  }
  const maxValidDepth = Math.min(getNetDepth(), DarknetState.Network.length) - 1;
  if (maxValidDepth < 0) {
    return [];
  }

  let min = Math.floor(minDepth);
  let max = Math.floor(maxDepth);

  if (min > maxValidDepth) {
    min = maxValidDepth;
  }
  if (max < 0) {
    max = 0;
  }
  if (min > max) {
    const mid = Math.floor((min + max) / 2);
    min = mid;
    max = mid;
  }

  min = Math.max(0, min);
  max = Math.min(maxValidDepth, max);

  for (let step = 0; step <= maxValidDepth; step++) {
    const positions: [number, number][] = [];
    for (let x = min; x <= max; x++) {
      const row = DarknetState.Network[x];
      if (!row || isOnAirGap(x)) {
        continue;
      }
      const rowWidth = Math.min(NET_WIDTH, row.length);
      for (let y = 0; y < rowWidth; y++) {
        if (!row[y]) {
          positions.push([x, y]);
        }
      }
    }
    if (positions.length > 0 || (min === 0 && max === maxValidDepth)) {
      return positions;
    }
    min = Math.max(0, min - 1);
    max = Math.min(maxValidDepth, max + 1);
  }
  return [];
};

export const getNeighborsOnRow = (x: number, y: number): DarknetServer[] => {
  const neighbors: DarknetServer[] = [];
  const leftNeighbor = DarknetState.Network[x]?.[y - 1];
  const rightNeighbor = DarknetState.Network[x]?.[y + 1];
  if (leftNeighbor) {
    neighbors.push(leftNeighbor);
  }
  if (rightNeighbor) {
    neighbors.push(rightNeighbor);
  }
  return neighbors.filter((n) => n.maxRam);
};

export const getServersOnRowBelow = (x: number, close = false, y?: number): DarknetServer[] => {
  const rowBelow = DarknetState.Network[x - 1]?.filter(notNull<DarknetServer>) ?? [];
  if (close) {
    if (isDarknetFlagEnabled("fixedDarknetGridAdjacencyMath")) {
      const col = y ?? x;
      return rowBelow.filter((server) => Boolean(server.maxRam) && Math.abs((server.leftOffset ?? 0) - col) <= 1);
    }
    return rowBelow.filter((server) => Math.abs(server.leftOffset ?? 0 - x) <= 1);
  }
  return rowBelow.filter((n) => n.maxRam);
};

export const getServersOnRowAbove = (x: number, close = false, y?: number): DarknetServer[] => {
  const rowAbove = DarknetState.Network[x + 1]?.filter(notNull<DarknetServer>) ?? [];
  if (close) {
    if (isDarknetFlagEnabled("fixedDarknetGridAdjacencyMath")) {
      const col = y ?? x;
      return rowAbove.filter((server) => Boolean(server.maxRam) && Math.abs((server.leftOffset ?? 0) - col) <= 1);
    }
    return rowAbove.filter((server) => Math.abs(server.leftOffset ?? 0 - x) <= 1);
  }
  return rowAbove.filter((n) => n.maxRam);
};

export const getAllDarknetServers = (): DarknetServer[] => {
  return GetAllServers(true).filter((server) => server instanceof DarknetServer);
};

export const getAllMovableDarknetServers = (): DarknetServer[] => {
  const movableDarknetServers = [];
  for (const server of GetAllServers(true)) {
    if (!(server instanceof DarknetServer) || server.isStationary || server.hasStasisLink) {
      continue;
    }
    movableDarknetServers.push(server);
  }
  return movableDarknetServers;
};

export const getAllAdjacentNeighbors = (x: number, y: number): DarknetServer[] => {
  const rowAbove = getServersOnRowAbove(x, true, y);
  const rowBelow = getServersOnRowBelow(x, true, y);
  const neighborsOnRow = getNeighborsOnRow(x, y);
  return [...rowAbove, ...rowBelow, ...neighborsOnRow];
};

export const getIslands = () => getAllMovableDarknetServers().filter((s) => !s.serversOnNetwork.length);

export const getBackdooredDarknetServers = (): DarknetServer[] =>
  getAllMovableDarknetServers().filter((s) => s.backdoorInstalled);

export const getNearbyNonEmptyPasswordServer = (server: DarknetServer, disconnected = false) => {
  return getAllAdjacentNeighbors(server.depth, server.leftOffset).find(
    (neighbor) =>
      !neighbor.hasAdminRights &&
      neighbor.password &&
      (!disconnected || !server.serversOnNetwork.includes(neighbor.hostname)),
  );
};

export const getStasisLinkServers = () => getAllDarknetServers().filter((s) => s.hasStasisLink);

export const buildDarknetTopologyNodeMap = (): Map<string, DarknetTopologyNode> => {
  const map = new Map<string, DarknetTopologyNode>();
  for (const server of GetAllServers(true)) {
    if (server instanceof DarknetServer) {
      map.set(server.hostname, {
        hostname: server.hostname,
        ip: server.ip,
        isDarknet: true,
        depth: server.depth,
        leftOffset: server.leftOffset,
        maxRam: server.maxRam,
        hasAdminRights: server.hasAdminRights,
        hasStasisLink: server.hasStasisLink,
        backdoorInstalled: server.backdoorInstalled,
        isStationary: server.isStationary,
        serversOnNetwork: server.serversOnNetwork,
      });
    } else if (server.hostname === SpecialServers.Home) {
      map.set(server.hostname, {
        hostname: server.hostname,
        ip: server.ip,
        isDarknet: false,
        depth: -1,
        leftOffset: -1,
        maxRam: server.maxRam,
        hasAdminRights: server.hasAdminRights,
        hasStasisLink: false,
        backdoorInstalled: false,
        isStationary: true,
        serversOnNetwork: server.serversOnNetwork,
      });
    }
  }
  return map;
};

export const findDarknetShortestPath = (
  fromHostname: string,
  toHostname: string,
  options?: DarknetPathOptions,
): DarknetPathResult =>
  findDarknetShortestPathInGraph(buildDarknetTopologyNodeMap(), fromHostname, toHostname, options);

export const analyzeDarknetTopologyHealth = (
  precomputedNodeMap?: ReadonlyMap<string, DarknetTopologyNode>,
): DarknetTopologyHealthSnapshot =>
  analyzeDarknetTopologyHealthInGraph(precomputedNodeMap ?? buildDarknetTopologyNodeMap(), {
    labyrinthHostname: getLabyrinthDetails().name || null,
  });

export const computeDarknetSignalRelayBonus = (
  targetHostname?: string,
  precomputedNodeMap?: ReadonlyMap<string, DarknetTopologyNode>,
): DarknetSignalRelayBonus => {
  if (!isDarknetFlagEnabled("darknetSignalRelay")) {
    return {
      active: false,
      relayHops: 0,
      relayBackboneSize: 0,
      authTimeMult: 1,
      timeoutReductionMult: 1,
    };
  }
  return computeDarknetSignalRelayBonusInGraph(precomputedNodeMap ?? buildDarknetTopologyNodeMap(), targetHostname);
};

export const computeDarknetRelayCacheBonus = (
  targetHostname: string,
  precomputedNodeMap?: ReadonlyMap<string, DarknetTopologyNode>,
): DarknetRelayCacheBonus => {
  if (!isDarknetFlagEnabled("darknetRelayCacheBoost")) {
    return {
      active: false,
      relayHops: 0,
      rewardMult: 1,
    };
  }
  return computeDarknetRelayCacheBonusInGraph(precomputedNodeMap ?? buildDarknetTopologyNodeMap(), targetHostname);
};

export const computeDarknetRelayPhishingBonus = (
  targetHostOrIp: string,
  prebuiltNodes?: ReadonlyMap<string, DarknetTopologyNode>,
): DarknetRelayPhishingBonus => {
  if (!isDarknetFlagEnabled("darknetRelayPhishingBoost")) {
    return {
      active: false,
      relayHops: 0,
      speedMult: 1,
      yieldMult: 1,
    };
  }
  return computeDarknetRelayPhishingBonusInGraph(prebuiltNodes ?? buildDarknetTopologyNodeMap(), targetHostOrIp);
};

export const computeDarknetRelayRamReallocBonus = (
  targetHostOrIp: string,
  prebuiltNodes?: ReadonlyMap<string, DarknetTopologyNode>,
): DarknetRelayRamReallocBonus => {
  if (!isDarknetFlagEnabled("darknetRelayRamReallocBoost")) {
    return {
      active: false,
      relayHops: 0,
      speedMult: 1,
      liberationMult: 1,
    };
  }
  return computeDarknetRelayRamReallocBonusInGraph(prebuiltNodes ?? buildDarknetTopologyNodeMap(), targetHostOrIp);
};

export const computeDarknetRelayMigrationBonus = (
  targetHostOrIp: string,
  prebuiltNodes?: ReadonlyMap<string, DarknetTopologyNode>,
): DarknetRelayMigrationBonus => {
  if (!isDarknetFlagEnabled("darknetRelayMigrationBoost")) {
    return {
      active: false,
      relayHops: 0,
      speedMult: 1,
      chargeMult: 1,
    };
  }
  return computeDarknetRelayMigrationBonusInGraph(prebuiltNodes ?? buildDarknetTopologyNodeMap(), targetHostOrIp);
};

export const computeDarknetRelayStockPromoBonus = (
  targetHostOrIp: string,
  prebuiltNodes?: ReadonlyMap<string, DarknetTopologyNode>,
): DarknetRelayStockPromoBonus => {
  if (!isDarknetFlagEnabled("darknetRelayStockPromoBoost")) {
    return {
      active: false,
      relayHops: 0,
      speedMult: 1,
      promoMult: 1,
    };
  }
  return computeDarknetRelayStockPromoBonusInGraph(prebuiltNodes ?? buildDarknetTopologyNodeMap(), targetHostOrIp);
};

export const computeDarknetRelayStasisBonus = (
  targetHostOrIp: string,
  prebuiltNodes?: ReadonlyMap<string, DarknetTopologyNode>,
): DarknetRelayStasisBonus => {
  if (!isDarknetFlagEnabled("darknetRelayStasisAccel")) {
    return {
      active: false,
      relayHops: 0,
      speedMult: 1,
    };
  }
  return computeDarknetRelayStasisBonusInGraph(prebuiltNodes ?? buildDarknetTopologyNodeMap(), targetHostOrIp);
};

export const computeDarknetRelayHeartbleedBonus = (
  targetHostOrIp: string,
  prebuiltNodesByHost?: ReadonlyMap<string, DarknetTopologyNode>,
): DarknetRelayHeartbleedBonus => {
  if (!isDarknetFlagEnabled("darknetRelayHeartbleedBoost")) {
    return {
      active: false,
      relayHops: 0,
      speedMult: 1,
      bonusLogs: 0,
    };
  }
  return computeDarknetRelayHeartbleedBonusInGraph(
    prebuiltNodesByHost ?? buildDarknetTopologyNodeMap(),
    targetHostOrIp,
  );
};

export const computeDarknetRelayStormShield = (
  targetHostOrIp: string,
  prebuiltNodesByHost?: ReadonlyMap<string, DarknetTopologyNode>,
): DarknetRelayStormShieldBonus => {
  if (!isDarknetFlagEnabled("darknetRelayStormShield")) {
    return {
      active: false,
      relayHops: 0,
      shieldChance: 0,
    };
  }
  return computeDarknetRelayStormShieldInGraph(prebuiltNodesByHost ?? buildDarknetTopologyNodeMap(), targetHostOrIp);
};

export const computeDarknetRelayLabyrinthBonus = (
  targetHostOrIp: string,
  prebuiltNodesByHost?: ReadonlyMap<string, DarknetTopologyNode>,
): DarknetRelayLabyrinthBonus => {
  if (!isDarknetFlagEnabled("darknetRelayLabyrinthBoost")) {
    return {
      active: false,
      relayHops: 0,
      speedMult: 1,
      bonusRadarRadius: 0,
    };
  }
  return computeDarknetRelayLabyrinthBonusInGraph(prebuiltNodesByHost ?? buildDarknetTopologyNodeMap(), targetHostOrIp);
};

export const computeDarknetRelayAuthBonus = (
  targetHostOrIp?: string,
  prebuiltNodesByHost?: ReadonlyMap<string, DarknetTopologyNode>,
): DarknetRelayAuthBonus => {
  if (!isDarknetFlagEnabled("darknetRelayAuthBonus")) {
    return {
      active: false,
      relayHops: 0,
      relayBackboneSize: 0,
      xpMult: 1,
      cacheChanceMult: 1,
      backdoorReliefMult: 1,
    };
  }
  return computeDarknetRelayAuthBonusInGraph(prebuiltNodesByHost ?? buildDarknetTopologyNodeMap(), targetHostOrIp);
};

export const computeDarknetRelayStatus = (
  targetHostOrIp: string,
  prebuiltNodes?: ReadonlyMap<string, DarknetTopologyNode>,
): DarknetRelayStatusSnapshot => {
  if (!hasAnyDarknetRelayGameplayFlagEnabled()) {
    return {
      signalRelayActive: false,
      signalRelayHops: 0,
      relayBackboneSize: 0,
      authTimeMult: 1,
      timeoutReductionMult: 1,
      cacheBoostActive: false,
      cacheRelayHops: 0,
      cacheRewardMult: 1,
      phishingBoostActive: false,
      phishingRelayHops: 0,
      phishingSpeedMult: 1,
      phishingYieldMult: 1,
      ramReallocBoostActive: false,
      ramReallocRelayHops: 0,
      ramReallocSpeedMult: 1,
      ramReallocLiberationMult: 1,
      migrationBoostActive: false,
      migrationRelayHops: 0,
      migrationSpeedMult: 1,
      migrationChargeMult: 1,
      stockPromoBoostActive: false,
      stockPromoRelayHops: 0,
      stockPromoSpeedMult: 1,
      stockPromoMult: 1,
      stasisAccelActive: false,
      stasisRelayHops: 0,
      stasisSpeedMult: 1,
      heartbleedBoostActive: false,
      heartbleedRelayHops: 0,
      heartbleedSpeedMult: 1,
      heartbleedBonusLogs: 0,
      stormShieldActive: false,
      stormShieldHops: 0,
      stormShieldChance: 0,
      labyrinthBoostActive: false,
      labyrinthRelayHops: 0,
      labyrinthSpeedMult: 1,
      labyrinthBonusRadarRadius: 0,
      authBonusActive: false,
      authRelayHops: 0,
      authXpMult: 1,
      authCacheChanceMult: 1,
      authBackdoorReliefMult: 1,
    };
  }
  return computeDarknetRelayStatusInGraph(prebuiltNodes ?? buildDarknetTopologyNodeMap(), targetHostOrIp);
};

export const recommendNextDarknetRelayAnchor = (
  options?: DarknetRelayAnchorOptions,
  prebuiltNodesByHost?: ReadonlyMap<string, DarknetTopologyNode>,
): DarknetRelayAnchorRecommendation =>
  recommendNextDarknetRelayAnchorInGraph(prebuiltNodesByHost ?? buildDarknetTopologyNodeMap(), options);

export const analyzeDarknetRelayBackbone = (
  prebuiltNodesByHost?: ReadonlyMap<string, DarknetTopologyNode>,
): DarknetRelayBackboneAnalysis =>
  analyzeDarknetRelayBackboneInGraph(prebuiltNodesByHost ?? buildDarknetTopologyNodeMap());

export const planDarknetRelayChain = (
  targetHostOrIp: string,
  options?: DarknetRelayChainPlanOptions,
  prebuiltNodesByHost?: ReadonlyMap<string, DarknetTopologyNode>,
): DarknetRelayChainPlan =>
  planDarknetRelayChainInGraph(prebuiltNodesByHost ?? buildDarknetTopologyNodeMap(), targetHostOrIp, options);

export const planDarknetRelaySwap = (
  options?: DarknetRelaySwapOptions,
  prebuiltNodesByHost?: ReadonlyMap<string, DarknetTopologyNode>,
): DarknetRelaySwapPlan => planDarknetRelaySwapInGraph(prebuiltNodesByHost ?? buildDarknetTopologyNodeMap(), options);

export const getDarknetRelayCoverageMap = (
  options?: DarknetRelayCoverageMapOptions,
  prebuiltNodesByHost?: ReadonlyMap<string, DarknetTopologyNode>,
): DarknetRelayCoverageMap =>
  getDarknetRelayCoverageMapInGraph(prebuiltNodesByHost ?? buildDarknetTopologyNodeMap(), options);

export const planDarknetRelayExpansion = (
  options?: DarknetRelayExpansionOptions,
  prebuiltNodesByHost?: ReadonlyMap<string, DarknetTopologyNode>,
): DarknetRelayExpansionPlan =>
  planDarknetRelayExpansionInGraph(prebuiltNodesByHost ?? buildDarknetTopologyNodeMap(), options);

export const planDarknetRelayHardening = (
  options?: DarknetRelayHardeningOptions,
  prebuiltNodesByHost?: ReadonlyMap<string, DarknetTopologyNode>,
): DarknetRelayHardeningPlan =>
  planDarknetRelayHardeningInGraph(prebuiltNodesByHost ?? buildDarknetTopologyNodeMap(), options);

export const getDarknetSignalRelayBackboneHosts = (): Set<string> =>
  !isDarknetFlagEnabled("darknetSignalRelay")
    ? new Set<string>()
    : getDarknetSignalRelayBackboneHostsInGraph(buildDarknetTopologyNodeMap());

export const getDarknetRelayOverlayState = (
  prebuiltNodesByHost?: ReadonlyMap<string, DarknetTopologyNode>,
): DarknetRelayOverlayGraphState =>
  computeDarknetRelayOverlayStateInGraph(prebuiltNodesByHost ?? buildDarknetTopologyNodeMap());

export const getDarknetRelayBreakdownSnapshot = (
  selectedHost?: string,
  prebuiltNodesByHost?: ReadonlyMap<string, DarknetTopologyNode>,
): DarknetRelayBreakdownSnapshot =>
  buildDarknetRelayBreakdownInGraph(prebuiltNodesByHost ?? buildDarknetTopologyNodeMap(), selectedHost, {
    netWidth: NET_WIDTH,
  });

const isOnAirGap = (x: number): boolean => !!x && !(x % AIR_GAP_DEPTH);

const notNull = <T>(value: T | null): value is T => value !== null;
