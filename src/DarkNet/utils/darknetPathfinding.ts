/**
 * Pure 0-SCC Darknet tactical pathfinding, topology health diagnostics, and
 * signal relay chain math.
 *
 * Architectural invariant: MUST import ONLY `../DarknetFeatureFlags`,
 * `../../Server/data/SpecialServers`, and `import type` so this module stays
 * strictly outside every SCC in the full repository graph.
 */
import { isDarknetFlagEnabled } from "../DarknetFeatureFlags";
import { SpecialServers } from "../../Server/data/SpecialServers";

export interface DarknetTopologyNode {
  readonly hostname: string;
  readonly ip?: string;
  readonly isDarknet: boolean;
  readonly depth: number;
  readonly leftOffset: number;
  readonly maxRam: number;
  readonly hasAdminRights: boolean;
  readonly hasStasisLink: boolean;
  readonly backdoorInstalled: boolean;
  readonly isStationary: boolean;
  readonly serversOnNetwork: readonly string[];
}

export interface DarknetPathOptions {
  avoidUnauthenticated?: boolean;
  avoidOffline?: boolean;
  preferStasis?: boolean;
  maxHops?: number;
}

export interface DarknetPathResult {
  reachable: boolean;
  path: string[];
  hops: number;
  stasisAnchorsOnPath: number;
  unauthenticatedHops: number;
}

export interface DarknetTopologyHealthSnapshot {
  totalDarknetServers: number;
  movableServers: number;
  authenticatedServers: number;
  stasisLinkedServers: number;
  backdooredServers: number;
  frozenServers: number;
  islandHostnames: string[];
  danglingEdgeCount: number;
  selfLoopCount: number;
  maxReachableDepthFromDarkweb: number;
  labyrinthReachable: boolean;
  labyrinthShortestHops: number | null;
}

export interface DarknetSignalRelayBonus {
  active: boolean;
  relayHops: number;
  relayBackboneSize: number;
  authTimeMult: number;
  timeoutReductionMult: number;
}

function buildIpToHostMap(nodesByHost: ReadonlyMap<string, DarknetTopologyNode>): Map<string, string> {
  const ipToHost = new Map<string, string>();
  for (const node of nodesByHost.values()) {
    if (typeof node.ip === "string" && node.ip.length > 0 && !ipToHost.has(node.ip)) {
      ipToHost.set(node.ip, node.hostname);
    }
  }
  return ipToHost;
}

function resolveNode(
  nodesByHost: ReadonlyMap<string, DarknetTopologyNode>,
  ipToHost: ReadonlyMap<string, string>,
  id: string,
): DarknetTopologyNode | undefined {
  const direct = nodesByHost.get(id);
  if (direct) {
    return direct;
  }
  const hostByIp = ipToHost.get(id);
  return hostByIp !== undefined ? nodesByHost.get(hostByIp) : undefined;
}

function isOfflineDarknetNode(node: DarknetTopologyNode): boolean {
  return node.isDarknet && node.hostname !== SpecialServers.DarkWeb && !(node.maxRam > 0);
}

function isRelayAnchor(node: DarknetTopologyNode): boolean {
  return (
    node.isDarknet &&
    node.hostname !== SpecialServers.DarkWeb &&
    node.maxRam > 0 &&
    node.hasAdminRights &&
    (node.hasStasisLink || node.backdoorInstalled)
  );
}

function comparePathsLex(a: readonly string[], b: readonly string[]): number {
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    if (a[i] < b[i]) {
      return -1;
    }
    if (a[i] > b[i]) {
      return 1;
    }
  }
  return a.length - b.length;
}

function createUnreachablePathResult(): DarknetPathResult {
  return {
    reachable: false,
    path: [],
    hops: -1,
    stasisAnchorsOnPath: 0,
    unauthenticatedHops: 0,
  };
}

/**
 * Finds the shortest deterministic path between two nodes in a Darknet topology graph.
 *
 * - Always minimizes `hops` first.
 * - When `avoidOffline` is true, darknet nodes with `maxRam <= 0` are excluded (never excluding `darkweb`).
 * - When `avoidUnauthenticated` is true, unauthenticated darknet intermediate transit hops are excluded
 *   (allowing `fromHostname`, `darkweb`, and the destination `toHostname` itself so players can route
 *   through authenticated nodes up to their next hack target).
 * - When `preferStasis` is true, equal-minimum-hop paths maximize `stasisAnchorsOnPath`, with
 *   deterministic lexicographic hostname tie-breaking.
 */
export function findDarknetShortestPathInGraph(
  nodesByHost: ReadonlyMap<string, DarknetTopologyNode>,
  fromHostname: string,
  toHostname: string,
  options: DarknetPathOptions = {},
): DarknetPathResult {
  const ipToHost = buildIpToHostMap(nodesByHost);
  const start = resolveNode(nodesByHost, ipToHost, fromHostname);
  const target = resolveNode(nodesByHost, ipToHost, toHostname);
  if (!start || !target) {
    return createUnreachablePathResult();
  }

  const avoidOffline = options.avoidOffline === true;
  const avoidUnauthenticated = options.avoidUnauthenticated === true;
  const preferStasis = options.preferStasis === true;
  const rawMaxHops = options.maxHops;
  let maxHopsLimit: number | undefined;
  if (rawMaxHops !== undefined) {
    if (Number.isNaN(rawMaxHops) || rawMaxHops < 0) {
      return createUnreachablePathResult();
    }
    if (Number.isFinite(rawMaxHops)) {
      maxHopsLimit = Math.floor(rawMaxHops);
    }
    // rawMaxHops === Number.POSITIVE_INFINITY remains unbounded (undefined)
  }

  if (avoidOffline && (isOfflineDarknetNode(start) || isOfflineDarknetNode(target))) {
    return createUnreachablePathResult();
  }

  if (start.hostname === target.hostname) {
    return {
      reachable: true,
      path: [start.hostname],
      hops: 0,
      stasisAnchorsOnPath: start.hasStasisLink ? 1 : 0,
      unauthenticatedHops: 0,
    };
  }

  if (maxHopsLimit === 0) {
    return createUnreachablePathResult();
  }

  const bestDist = new Map<string, number>([[start.hostname, 0]]);
  const bestStasis = new Map<string, number>([[start.hostname, start.hasStasisLink ? 1 : 0]]);
  const bestPath = new Map<string, string[]>([[start.hostname, [start.hostname]]]);

  let frontier: string[] = [start.hostname];
  let dist = 0;

  while (frontier.length > 0) {
    if (bestPath.has(target.hostname)) {
      break;
    }
    if (maxHopsLimit !== undefined && dist >= maxHopsLimit) {
      break;
    }

    const nextFrontier = new Set<string>();
    const nextDist = dist + 1;

    for (const currentHost of frontier) {
      const currentNode = nodesByHost.get(currentHost);
      const currentPath = bestPath.get(currentHost);
      const currentStasis = bestStasis.get(currentHost);
      if (!currentNode || !currentPath || currentStasis === undefined) {
        continue;
      }

      for (const rawNeighbor of currentNode.serversOnNetwork) {
        const neighbor = resolveNode(nodesByHost, ipToHost, rawNeighbor);
        if (!neighbor || neighbor.hostname === currentNode.hostname) {
          continue;
        }
        if (avoidOffline && isOfflineDarknetNode(neighbor)) {
          continue;
        }
        if (
          avoidUnauthenticated &&
          neighbor.hostname !== target.hostname &&
          neighbor.hostname !== SpecialServers.DarkWeb &&
          neighbor.hostname !== start.hostname &&
          neighbor.isDarknet &&
          !neighbor.hasAdminRights
        ) {
          continue;
        }

        const prevDist = bestDist.get(neighbor.hostname);
        if (prevDist !== undefined && prevDist < nextDist) {
          continue;
        }

        const candidateStasis = currentStasis + (neighbor.hasStasisLink ? 1 : 0);
        const candidatePath = [...currentPath, neighbor.hostname];

        let shouldReplace = prevDist === undefined;
        if (!shouldReplace && prevDist === nextDist) {
          const existingStasis = bestStasis.get(neighbor.hostname) ?? -1;
          const existingPath = bestPath.get(neighbor.hostname);
          if (preferStasis && candidateStasis !== existingStasis) {
            shouldReplace = candidateStasis > existingStasis;
          } else if (existingPath) {
            shouldReplace = comparePathsLex(candidatePath, existingPath) < 0;
          }
        }

        if (shouldReplace) {
          bestDist.set(neighbor.hostname, nextDist);
          bestStasis.set(neighbor.hostname, candidateStasis);
          bestPath.set(neighbor.hostname, candidatePath);
          nextFrontier.add(neighbor.hostname);
        }
      }
    }

    frontier = [...nextFrontier].sort();
    dist = nextDist;
  }

  const finalPath = bestPath.get(target.hostname);
  if (!finalPath) {
    return createUnreachablePathResult();
  }

  let unauthenticatedHops = 0;
  for (let i = 1; i < finalPath.length; i++) {
    const hopNode = nodesByHost.get(finalPath[i]);
    if (hopNode && hopNode.isDarknet && hopNode.hostname !== SpecialServers.DarkWeb && !hopNode.hasAdminRights) {
      unauthenticatedHops++;
    }
  }

  return {
    reachable: true,
    path: finalPath,
    hops: finalPath.length - 1,
    stasisAnchorsOnPath: bestStasis.get(target.hostname) ?? 0,
    unauthenticatedHops,
  };
}

export function analyzeDarknetTopologyHealthInGraph(
  nodesByHost: ReadonlyMap<string, DarknetTopologyNode>,
  options: { labyrinthHostname?: string | null } = {},
): DarknetTopologyHealthSnapshot {
  const ipToHost = buildIpToHostMap(nodesByHost);

  let totalDarknetServers = 0;
  let movableServers = 0;
  let authenticatedServers = 0;
  let stasisLinkedServers = 0;
  let backdooredServers = 0;
  let frozenServers = 0;
  let danglingEdgeCount = 0;
  let selfLoopCount = 0;
  const islandHostnames: string[] = [];

  for (const node of nodesByHost.values()) {
    if (!node.isDarknet) {
      continue;
    }
    totalDarknetServers++;
    const isMovable = !node.isStationary && !node.hasStasisLink;
    if (isMovable) {
      movableServers++;
    }
    if (node.hasAdminRights) {
      authenticatedServers++;
    }
    if (node.hasStasisLink) {
      stasisLinkedServers++;
    }
    if (node.backdoorInstalled) {
      backdooredServers++;
    }
    // Frozen servers have non-positive/NaN maxRam on grid rows (depth >= 0), excluding darkweb and special labyrinth servers (depth === -1).
    if (node.hostname !== SpecialServers.DarkWeb && node.depth >= 0 && !(node.maxRam > 0)) {
      frozenServers++;
    }

    let validNonSelfNeighbors = 0;
    for (const rawNeighbor of node.serversOnNetwork) {
      const resolved = resolveNode(nodesByHost, ipToHost, rawNeighbor);
      if (!resolved) {
        if (node.hostname === SpecialServers.DarkWeb && rawNeighbor === SpecialServers.Home) {
          continue;
        }
        danglingEdgeCount++;
        continue;
      }
      if (resolved.hostname === node.hostname) {
        selfLoopCount++;
        continue;
      }
      validNonSelfNeighbors++;
    }

    if (isMovable && validNonSelfNeighbors === 0) {
      islandHostnames.push(node.hostname);
    }
  }

  islandHostnames.sort();

  // BFS from darkweb over darknet nodes to compute maxReachableDepthFromDarkweb
  let maxReachableDepthFromDarkweb = -1;
  const darkweb = nodesByHost.get(SpecialServers.DarkWeb);
  if (darkweb) {
    const visited = new Set<string>([darkweb.hostname]);
    const queue: DarknetTopologyNode[] = [darkweb];
    let head = 0;
    while (head < queue.length) {
      const curr = queue[head++];
      if (curr.isDarknet && curr.depth > maxReachableDepthFromDarkweb) {
        maxReachableDepthFromDarkweb = curr.depth;
      }
      for (const rawNeighbor of curr.serversOnNetwork) {
        const next = resolveNode(nodesByHost, ipToHost, rawNeighbor);
        if (!next || !next.isDarknet || visited.has(next.hostname)) {
          continue;
        }
        visited.add(next.hostname);
        queue.push(next);
      }
    }
  }

  const labyrinthHostname = options.labyrinthHostname ?? null;
  let labyrinthReachable = false;
  let labyrinthShortestHops: number | null = null;
  if (labyrinthHostname && darkweb && nodesByHost.has(labyrinthHostname)) {
    const labPath = findDarknetShortestPathInGraph(nodesByHost, SpecialServers.DarkWeb, labyrinthHostname);
    labyrinthReachable = labPath.reachable;
    labyrinthShortestHops = labPath.reachable ? labPath.hops : null;
  }

  return {
    totalDarknetServers,
    movableServers,
    authenticatedServers,
    stasisLinkedServers,
    backdooredServers,
    frozenServers,
    islandHostnames,
    danglingEdgeCount,
    selfLoopCount,
    maxReachableDepthFromDarkweb,
    labyrinthReachable,
    labyrinthShortestHops,
  };
}

function computeRelayDepthMapInGraph(
  nodesByHost: ReadonlyMap<string, DarknetTopologyNode>,
  ipToHost: ReadonlyMap<string, string> = buildIpToHostMap(nodesByHost),
): Map<string, number> {
  const relayDepthByHost = new Map<string, number>();
  const darkweb = nodesByHost.get(SpecialServers.DarkWeb);

  if (darkweb) {
    const queue: Array<{ node: DarknetTopologyNode; depth: number }> = [{ node: darkweb, depth: 0 }];
    let head = 0;
    while (head < queue.length) {
      const { node: curr, depth: currDepth } = queue[head++];
      for (const rawNeighbor of curr.serversOnNetwork) {
        const next = resolveNode(nodesByHost, ipToHost, rawNeighbor);
        if (!next || next.hostname === curr.hostname || !isRelayAnchor(next) || relayDepthByHost.has(next.hostname)) {
          continue;
        }
        const nextDepth = currDepth + 1;
        relayDepthByHost.set(next.hostname, nextDepth);
        queue.push({ node: next, depth: nextDepth });
      }
    }
  }

  return relayDepthByHost;
}

export function getDarknetSignalRelayBackboneHostsInGraph(
  nodesByHost: ReadonlyMap<string, DarknetTopologyNode>,
): Set<string> {
  if (!isDarknetFlagEnabled("darknetSignalRelay")) {
    return new Set<string>();
  }
  return new Set(computeRelayDepthMapInGraph(nodesByHost).keys());
}

export function isDarknetSignalRelayEdge(
  hostA: string,
  hostB: string,
  relayBackboneHosts: ReadonlySet<string>,
): boolean {
  if (relayBackboneHosts.size === 0 || hostA === hostB) {
    return false;
  }
  const aInChain = hostA === SpecialServers.DarkWeb || relayBackboneHosts.has(hostA);
  const bInChain = hostB === SpecialServers.DarkWeb || relayBackboneHosts.has(hostB);
  return aInChain && bInChain;
}

export interface DarknetRelayCacheBonus {
  active: boolean;
  relayHops: number;
  rewardMult: number;
}

function resolveRelayHopsForTarget(
  nodesByHost: ReadonlyMap<string, DarknetTopologyNode>,
  ipToHost: ReadonlyMap<string, string>,
  relayDepthByHost: ReadonlyMap<string, number>,
  targetHostname?: string,
): number {
  let relayHops = 0;

  if (targetHostname !== undefined) {
    const target = resolveNode(nodesByHost, ipToHost, targetHostname);
    if (target) {
      relayHops = relayDepthByHost.get(target.hostname) ?? 0;
      for (const rawNeighbor of target.serversOnNetwork) {
        const neighbor = resolveNode(nodesByHost, ipToHost, rawNeighbor);
        if (!neighbor) {
          continue;
        }
        const neighborDepth = relayDepthByHost.get(neighbor.hostname);
        if (neighborDepth !== undefined && neighborDepth > relayHops) {
          relayHops = neighborDepth;
        }
      }
    }
  } else {
    for (const depth of relayDepthByHost.values()) {
      if (depth > relayHops) {
        relayHops = depth;
      }
    }
  }

  return relayHops;
}

export function computeDarknetSignalRelayBonusInGraph(
  nodesByHost: ReadonlyMap<string, DarknetTopologyNode>,
  targetHostname?: string,
): DarknetSignalRelayBonus {
  if (!isDarknetFlagEnabled("darknetSignalRelay")) {
    return {
      active: false,
      relayHops: 0,
      relayBackboneSize: 0,
      authTimeMult: 1,
      timeoutReductionMult: 1,
    };
  }

  const ipToHost = buildIpToHostMap(nodesByHost);
  const relayDepthByHost = computeRelayDepthMapInGraph(nodesByHost, ipToHost);

  const relayBackboneSize = relayDepthByHost.size;
  const relayHops = resolveRelayHopsForTarget(nodesByHost, ipToHost, relayDepthByHost, targetHostname);

  const authTimeMult = relayHops > 0 ? Math.max(0.75, 1 - 0.25 * (1 - 1 / (1 + 0.35 * relayHops))) : 1;
  const timeoutReductionMult =
    relayBackboneSize > 0 ? Math.max(0.6, 1 - 0.4 * (1 - 1 / (1 + 0.35 * relayBackboneSize))) : 1;
  const active = relayHops > 0 || relayBackboneSize > 0;

  return {
    active,
    relayHops,
    relayBackboneSize,
    authTimeMult,
    timeoutReductionMult,
  };
}

export function computeDarknetRelayCacheBonusInGraph(
  nodesByHost: ReadonlyMap<string, DarknetTopologyNode>,
  targetHostname: string,
): DarknetRelayCacheBonus {
  if (!isDarknetFlagEnabled("darknetRelayCacheBoost")) {
    return {
      active: false,
      relayHops: 0,
      rewardMult: 1,
    };
  }

  const ipToHost = buildIpToHostMap(nodesByHost);
  const relayDepthByHost = computeRelayDepthMapInGraph(nodesByHost, ipToHost);
  const relayHops = resolveRelayHopsForTarget(nodesByHost, ipToHost, relayDepthByHost, targetHostname);
  const rewardMult = relayHops > 0 ? Math.min(1.5, 1 + 0.5 * (1 - 1 / (1 + 0.35 * relayHops))) : 1;

  return {
    active: relayHops > 0,
    relayHops,
    rewardMult,
  };
}

export function formatDarknetRelayCacheDetail(bonus: DarknetRelayCacheBonus): string | null {
  if (!bonus.active || !Number.isFinite(bonus.relayHops) || !Number.isFinite(bonus.rewardMult)) {
    return null;
  }
  const relayHops = Math.floor(bonus.relayHops);
  if (!(relayHops > 0) || !(bonus.rewardMult > 1)) {
    return null;
  }
  const boostPct = Math.max(0, Math.min(50, (bonus.rewardMult - 1) * 100));
  return `Relay Cache Resonance: depth ${relayHops} (+${boostPct.toFixed(1)}% cache payout)`;
}

export interface DarknetRelayPhishingBonus {
  active: boolean;
  relayHops: number;
  speedMult: number;
  yieldMult: number;
}

export function computeDarknetRelayPhishingBonusInGraph(
  nodesByHost: ReadonlyMap<string, DarknetTopologyNode>,
  targetHostOrIp: string,
): DarknetRelayPhishingBonus {
  if (!isDarknetFlagEnabled("darknetRelayPhishingBoost")) {
    return {
      active: false,
      relayHops: 0,
      speedMult: 1,
      yieldMult: 1,
    };
  }

  const ipToHost = buildIpToHostMap(nodesByHost);
  const relayDepthByHost = computeRelayDepthMapInGraph(nodesByHost, ipToHost);
  const relayHops = resolveRelayHopsForTarget(nodesByHost, ipToHost, relayDepthByHost, targetHostOrIp);
  if (relayHops <= 0) {
    return {
      active: false,
      relayHops: 0,
      speedMult: 1,
      yieldMult: 1,
    };
  }

  const saturation = 1 - 1 / (1 + 0.35 * relayHops);
  const speedMult = Math.max(0.8, 1 - 0.2 * saturation);
  const yieldMult = Math.min(1.35, 1 + 0.35 * saturation);

  return {
    active: true,
    relayHops,
    speedMult,
    yieldMult,
  };
}

export function formatDarknetRelayPhishingDetail(bonus: DarknetRelayPhishingBonus): string | null {
  if (
    !bonus.active ||
    !Number.isInteger(bonus.relayHops) ||
    bonus.relayHops <= 0 ||
    !Number.isFinite(bonus.speedMult) ||
    bonus.speedMult >= 1 ||
    bonus.speedMult <= 0 ||
    !Number.isFinite(bonus.yieldMult) ||
    bonus.yieldMult <= 1
  ) {
    return null;
  }
  const speedPct = Math.min(20, Math.max(0, (1 - bonus.speedMult) * 100)).toFixed(1);
  const yieldPct = Math.min(35, Math.max(0, (bonus.yieldMult - 1) * 100)).toFixed(1);
  return `Relay Phishing Synergy: depth ${bonus.relayHops} (-${speedPct}% time, +${yieldPct}% yield)`;
}

export interface DarknetRelayRamReallocBonus {
  active: boolean;
  relayHops: number;
  speedMult: number;
  liberationMult: number;
}

export function computeDarknetRelayRamReallocBonusInGraph(
  nodesByHost: ReadonlyMap<string, DarknetTopologyNode>,
  targetHostOrIp: string,
): DarknetRelayRamReallocBonus {
  if (!isDarknetFlagEnabled("darknetRelayRamReallocBoost")) {
    return {
      active: false,
      relayHops: 0,
      speedMult: 1,
      liberationMult: 1,
    };
  }

  const ipToHost = buildIpToHostMap(nodesByHost);
  const relayDepthByHost = computeRelayDepthMapInGraph(nodesByHost, ipToHost);
  const relayHops = resolveRelayHopsForTarget(nodesByHost, ipToHost, relayDepthByHost, targetHostOrIp);
  if (relayHops <= 0) {
    return {
      active: false,
      relayHops: 0,
      speedMult: 1,
      liberationMult: 1,
    };
  }

  const saturation = 1 - 1 / (1 + 0.35 * relayHops);
  const speedMult = Math.max(0.8, 1 - 0.2 * saturation);
  const liberationMult = Math.min(1.4, 1 + 0.4 * saturation);

  return {
    active: true,
    relayHops,
    speedMult,
    liberationMult,
  };
}

export function formatDarknetRelayRamReallocDetail(bonus: DarknetRelayRamReallocBonus): string | null {
  if (
    !bonus.active ||
    !Number.isInteger(bonus.relayHops) ||
    bonus.relayHops <= 0 ||
    !Number.isFinite(bonus.speedMult) ||
    bonus.speedMult >= 1 ||
    bonus.speedMult <= 0 ||
    !Number.isFinite(bonus.liberationMult) ||
    bonus.liberationMult <= 1
  ) {
    return null;
  }
  const speedPct = Math.min(20, Math.max(0, (1 - bonus.speedMult) * 100)).toFixed(1);
  const ramPct = Math.min(40, Math.max(0, (bonus.liberationMult - 1) * 100)).toFixed(1);
  return `Relay RAM Liberation: depth ${bonus.relayHops} (-${speedPct}% time, +${ramPct}% RAM)`;
}

export interface DarknetRelayMigrationBonus {
  active: boolean;
  relayHops: number;
  speedMult: number;
  chargeMult: number;
}

const LABYRINTH_HOSTNAMES: ReadonlySet<string> = new Set([
  SpecialServers.NormalLab,
  SpecialServers.CruelLab,
  SpecialServers.MercilessLab,
  SpecialServers.UberLab,
  SpecialServers.EternalLab,
  SpecialServers.EndlessLab,
  SpecialServers.FinalLab,
  SpecialServers.BonusLab,
]);

function isMovableDarknetTarget(node: DarknetTopologyNode | undefined): boolean {
  return (
    node !== undefined &&
    node.isDarknet &&
    node.hostname !== SpecialServers.DarkWeb &&
    !LABYRINTH_HOSTNAMES.has(node.hostname) &&
    !node.isStationary &&
    !node.hasStasisLink &&
    node.depth >= 0 &&
    node.maxRam > 0
  );
}

export function computeDarknetRelayMigrationBonusInGraph(
  nodesByHost: ReadonlyMap<string, DarknetTopologyNode>,
  targetHostOrIp: string,
): DarknetRelayMigrationBonus {
  if (!isDarknetFlagEnabled("darknetRelayMigrationBoost")) {
    return {
      active: false,
      relayHops: 0,
      speedMult: 1,
      chargeMult: 1,
    };
  }

  const ipToHost = buildIpToHostMap(nodesByHost);
  const targetNode = resolveNode(nodesByHost, ipToHost, targetHostOrIp);
  if (!isMovableDarknetTarget(targetNode)) {
    return {
      active: false,
      relayHops: 0,
      speedMult: 1,
      chargeMult: 1,
    };
  }

  const relayDepthByHost = computeRelayDepthMapInGraph(nodesByHost, ipToHost);
  const relayHops = resolveRelayHopsForTarget(nodesByHost, ipToHost, relayDepthByHost, targetHostOrIp);
  if (relayHops <= 0) {
    return {
      active: false,
      relayHops: 0,
      speedMult: 1,
      chargeMult: 1,
    };
  }

  const saturation = 1 - 1 / (1 + 0.35 * relayHops);
  const speedMult = Math.max(0.8, 1 - 0.2 * saturation);
  const chargeMult = Math.min(1.5, 1 + 0.5 * saturation);

  return {
    active: true,
    relayHops,
    speedMult,
    chargeMult,
  };
}

export function formatDarknetRelayMigrationDetail(bonus: DarknetRelayMigrationBonus): string | null {
  if (
    !bonus.active ||
    !Number.isInteger(bonus.relayHops) ||
    bonus.relayHops <= 0 ||
    !Number.isFinite(bonus.speedMult) ||
    bonus.speedMult >= 1 ||
    bonus.speedMult <= 0 ||
    !Number.isFinite(bonus.chargeMult) ||
    bonus.chargeMult <= 1
  ) {
    return null;
  }
  const speedPct = Math.min(20, Math.max(0, (1 - bonus.speedMult) * 100)).toFixed(1);
  const chargePct = Math.min(50, Math.max(0, (bonus.chargeMult - 1) * 100)).toFixed(1);
  if (speedPct === "0.0" || chargePct === "0.0") {
    return null;
  }
  return `Relay Migration Surge: depth ${bonus.relayHops} (-${speedPct}% time, +${chargePct}% charge)`;
}

export interface DarknetRelayStockPromoBonus {
  active: boolean;
  relayHops: number;
  speedMult: number;
  promoMult: number;
}

function isRunnableDarknetTarget(node: DarknetTopologyNode | undefined): boolean {
  return node !== undefined && node.isDarknet && node.hostname !== SpecialServers.DarkWeb && node.maxRam > 0;
}

export function computeDarknetRelayStockPromoBonusInGraph(
  nodesByHost: ReadonlyMap<string, DarknetTopologyNode>,
  targetHostOrIp: string,
): DarknetRelayStockPromoBonus {
  if (!isDarknetFlagEnabled("darknetRelayStockPromoBoost")) {
    return {
      active: false,
      relayHops: 0,
      speedMult: 1,
      promoMult: 1,
    };
  }

  const ipToHost = buildIpToHostMap(nodesByHost);
  const targetNode = resolveNode(nodesByHost, ipToHost, targetHostOrIp);
  if (!isRunnableDarknetTarget(targetNode)) {
    return {
      active: false,
      relayHops: 0,
      speedMult: 1,
      promoMult: 1,
    };
  }

  const relayDepthByHost = computeRelayDepthMapInGraph(nodesByHost, ipToHost);
  const relayHops = resolveRelayHopsForTarget(nodesByHost, ipToHost, relayDepthByHost, targetHostOrIp);
  if (relayHops <= 0) {
    return {
      active: false,
      relayHops: 0,
      speedMult: 1,
      promoMult: 1,
    };
  }

  const saturation = 1 - 1 / (1 + 0.35 * relayHops);
  const speedMult = Math.max(0.8, 1 - 0.2 * saturation);
  const promoMult = Math.min(1.45, 1 + 0.45 * saturation);

  return {
    active: true,
    relayHops,
    speedMult,
    promoMult,
  };
}

export function formatDarknetRelayStockPromoDetail(bonus: DarknetRelayStockPromoBonus): string | null {
  if (
    !bonus.active ||
    !Number.isInteger(bonus.relayHops) ||
    bonus.relayHops <= 0 ||
    !Number.isFinite(bonus.speedMult) ||
    bonus.speedMult >= 1 ||
    bonus.speedMult <= 0 ||
    !Number.isFinite(bonus.promoMult) ||
    bonus.promoMult <= 1
  ) {
    return null;
  }
  const speedPct = Math.min(20, Math.max(0, (1 - bonus.speedMult) * 100)).toFixed(1);
  const promoPct = Math.min(45, Math.max(0, (bonus.promoMult - 1) * 100)).toFixed(1);
  if (speedPct === "0.0" || promoPct === "0.0") {
    return null;
  }
  return `Relay Stock Propaganda: depth ${bonus.relayHops} (-${speedPct}% time, +${promoPct}% promo)`;
}

export interface DarknetRelayStasisBonus {
  active: boolean;
  relayHops: number;
  speedMult: number;
}

export function computeDarknetRelayStasisBonusInGraph(
  nodesByHost: ReadonlyMap<string, DarknetTopologyNode>,
  targetHostOrIp: string,
): DarknetRelayStasisBonus {
  if (!isDarknetFlagEnabled("darknetRelayStasisAccel")) {
    return {
      active: false,
      relayHops: 0,
      speedMult: 1,
    };
  }

  const ipToHost = buildIpToHostMap(nodesByHost);
  const targetNode = resolveNode(nodesByHost, ipToHost, targetHostOrIp);
  if (!isRunnableDarknetTarget(targetNode)) {
    return {
      active: false,
      relayHops: 0,
      speedMult: 1,
    };
  }

  const relayDepthByHost = computeRelayDepthMapInGraph(nodesByHost, ipToHost);
  const relayHops = resolveRelayHopsForTarget(nodesByHost, ipToHost, relayDepthByHost, targetHostOrIp);
  if (relayHops <= 0) {
    return {
      active: false,
      relayHops: 0,
      speedMult: 1,
    };
  }

  const saturation = 1 - 1 / (1 + 0.35 * relayHops);
  const speedMult = Math.max(0.65, 1 - 0.35 * saturation);

  return {
    active: true,
    relayHops,
    speedMult,
  };
}

export function formatDarknetRelayStasisDetail(bonus: DarknetRelayStasisBonus): string | null {
  if (
    !bonus.active ||
    !Number.isInteger(bonus.relayHops) ||
    bonus.relayHops <= 0 ||
    !Number.isFinite(bonus.speedMult) ||
    bonus.speedMult >= 1 ||
    bonus.speedMult <= 0
  ) {
    return null;
  }
  const speedPct = Math.min(35, Math.max(0, (1 - bonus.speedMult) * 100)).toFixed(1);
  if (speedPct === "0.0") {
    return null;
  }
  return `Relay Stasis Sync: depth ${bonus.relayHops} (-${speedPct}% stasis time)`;
}

function isStandardActiveDarknetGridNode(node: DarknetTopologyNode | undefined): node is DarknetTopologyNode {
  return (
    node !== undefined &&
    node.isDarknet &&
    node.hostname !== SpecialServers.DarkWeb &&
    !LABYRINTH_HOSTNAMES.has(node.hostname) &&
    node.depth >= 0 &&
    node.maxRam > 0
  );
}

export interface DarknetRelayHeartbleedBonus {
  active: boolean;
  relayHops: number;
  speedMult: number;
  bonusLogs: number;
}

export function computeDarknetRelayHeartbleedBonusInGraph(
  nodesByHost: ReadonlyMap<string, DarknetTopologyNode>,
  targetHostOrIp: string,
): DarknetRelayHeartbleedBonus {
  if (!isDarknetFlagEnabled("darknetRelayHeartbleedBoost")) {
    return {
      active: false,
      relayHops: 0,
      speedMult: 1,
      bonusLogs: 0,
    };
  }

  const ipToHost = buildIpToHostMap(nodesByHost);
  const targetNode = resolveNode(nodesByHost, ipToHost, targetHostOrIp);
  if (!isStandardActiveDarknetGridNode(targetNode)) {
    return {
      active: false,
      relayHops: 0,
      speedMult: 1,
      bonusLogs: 0,
    };
  }

  const relayDepthByHost = computeRelayDepthMapInGraph(nodesByHost, ipToHost);
  const relayHops = resolveRelayHopsForTarget(nodesByHost, ipToHost, relayDepthByHost, targetHostOrIp);
  if (relayHops <= 0) {
    return {
      active: false,
      relayHops: 0,
      speedMult: 1,
      bonusLogs: 0,
    };
  }

  const saturation = 1 - 1 / (1 + 0.35 * relayHops);
  const speedMult = Math.max(0.75, 1 - 0.25 * saturation);
  const bonusLogs = relayHops >= 3 ? 2 : 1;

  return {
    active: true,
    relayHops,
    speedMult,
    bonusLogs,
  };
}

export function formatDarknetRelayHeartbleedDetail(bonus: DarknetRelayHeartbleedBonus): string | null {
  if (
    !bonus.active ||
    !Number.isInteger(bonus.relayHops) ||
    bonus.relayHops <= 0 ||
    !Number.isFinite(bonus.speedMult) ||
    bonus.speedMult >= 1 ||
    bonus.speedMult <= 0 ||
    !Number.isInteger(bonus.bonusLogs) ||
    bonus.bonusLogs <= 0
  ) {
    return null;
  }
  const speedPct = Math.min(25, Math.max(0, (1 - bonus.speedMult) * 100)).toFixed(1);
  if (speedPct === "0.0") {
    return null;
  }
  const clampedBonusLogs = Math.min(2, bonus.bonusLogs);
  const logWord = clampedBonusLogs === 1 ? "log" : "logs";
  return `Relay Heartbleed Synergy: depth ${bonus.relayHops} (-${speedPct}% time, +${clampedBonusLogs} ${logWord})`;
}

export interface DarknetRelayStatusSnapshot {
  signalRelayActive: boolean;
  signalRelayHops: number;
  relayBackboneSize: number;
  authTimeMult: number;
  timeoutReductionMult: number;
  cacheBoostActive: boolean;
  cacheRelayHops: number;
  cacheRewardMult: number;
  phishingBoostActive: boolean;
  phishingRelayHops: number;
  phishingSpeedMult: number;
  phishingYieldMult: number;
  ramReallocBoostActive: boolean;
  ramReallocRelayHops: number;
  ramReallocSpeedMult: number;
  ramReallocLiberationMult: number;
  migrationBoostActive: boolean;
  migrationRelayHops: number;
  migrationSpeedMult: number;
  migrationChargeMult: number;
  stockPromoBoostActive: boolean;
  stockPromoRelayHops: number;
  stockPromoSpeedMult: number;
  stockPromoMult: number;
  stasisAccelActive: boolean;
  stasisRelayHops: number;
  stasisSpeedMult: number;
  heartbleedBoostActive: boolean;
  heartbleedRelayHops: number;
  heartbleedSpeedMult: number;
  heartbleedBonusLogs: number;
}

function createNeutralDarknetRelayStatusSnapshot(): DarknetRelayStatusSnapshot {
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
  };
}

export function computeDarknetRelayStatusInGraph(
  nodesByHost: ReadonlyMap<string, DarknetTopologyNode>,
  targetHostOrIp: string,
): DarknetRelayStatusSnapshot {
  const signalEnabled = isDarknetFlagEnabled("darknetSignalRelay");
  const cacheEnabled = isDarknetFlagEnabled("darknetRelayCacheBoost");
  const phishingEnabled = isDarknetFlagEnabled("darknetRelayPhishingBoost");
  const ramReallocEnabled = isDarknetFlagEnabled("darknetRelayRamReallocBoost");
  const migrationEnabled = isDarknetFlagEnabled("darknetRelayMigrationBoost");
  const stockPromoEnabled = isDarknetFlagEnabled("darknetRelayStockPromoBoost");
  const stasisEnabled = isDarknetFlagEnabled("darknetRelayStasisAccel");
  const heartbleedEnabled = isDarknetFlagEnabled("darknetRelayHeartbleedBoost");

  if (
    !signalEnabled &&
    !cacheEnabled &&
    !phishingEnabled &&
    !ramReallocEnabled &&
    !migrationEnabled &&
    !stockPromoEnabled &&
    !stasisEnabled &&
    !heartbleedEnabled
  ) {
    return createNeutralDarknetRelayStatusSnapshot();
  }

  const ipToHost = buildIpToHostMap(nodesByHost);
  const targetNode = resolveNode(nodesByHost, ipToHost, targetHostOrIp);
  const relayDepthByHost = computeRelayDepthMapInGraph(nodesByHost, ipToHost);
  const backboneSize = relayDepthByHost.size;
  const targetHops = resolveRelayHopsForTarget(nodesByHost, ipToHost, relayDepthByHost, targetHostOrIp);
  const targetSaturation = targetHops > 0 ? 1 - 1 / (1 + 0.35 * targetHops) : 0;

  const signalRelayHops = signalEnabled ? targetHops : 0;
  const relayBackboneSize = signalEnabled ? backboneSize : 0;
  const authTimeMult = signalEnabled && targetHops > 0 ? Math.max(0.75, 1 - 0.25 * targetSaturation) : 1;
  const timeoutReductionMult =
    signalEnabled && backboneSize > 0 ? Math.max(0.6, 1 - 0.4 * (1 - 1 / (1 + 0.35 * backboneSize))) : 1;
  const signalRelayActive = signalEnabled && (targetHops > 0 || backboneSize > 0);

  const cacheBoostActive = cacheEnabled && targetHops > 0;
  const cacheRelayHops = cacheEnabled ? targetHops : 0;
  const cacheRewardMult = cacheBoostActive ? Math.min(1.5, 1 + 0.5 * targetSaturation) : 1;

  const phishingBoostActive = phishingEnabled && targetHops > 0;
  const phishingRelayHops = phishingBoostActive ? targetHops : 0;
  const phishingSpeedMult = phishingBoostActive ? Math.max(0.8, 1 - 0.2 * targetSaturation) : 1;
  const phishingYieldMult = phishingBoostActive ? Math.min(1.35, 1 + 0.35 * targetSaturation) : 1;

  const ramReallocBoostActive = ramReallocEnabled && targetHops > 0;
  const ramReallocRelayHops = ramReallocBoostActive ? targetHops : 0;
  const ramReallocSpeedMult = ramReallocBoostActive ? Math.max(0.8, 1 - 0.2 * targetSaturation) : 1;
  const ramReallocLiberationMult = ramReallocBoostActive ? Math.min(1.4, 1 + 0.4 * targetSaturation) : 1;

  const migrationBoostActive = migrationEnabled && targetHops > 0 && isMovableDarknetTarget(targetNode);
  const migrationRelayHops = migrationBoostActive ? targetHops : 0;
  const migrationSpeedMult = migrationBoostActive ? Math.max(0.8, 1 - 0.2 * targetSaturation) : 1;
  const migrationChargeMult = migrationBoostActive ? Math.min(1.5, 1 + 0.5 * targetSaturation) : 1;

  const stockPromoBoostActive = stockPromoEnabled && targetHops > 0 && isRunnableDarknetTarget(targetNode);
  const stockPromoRelayHops = stockPromoBoostActive ? targetHops : 0;
  const stockPromoSpeedMult = stockPromoBoostActive ? Math.max(0.8, 1 - 0.2 * targetSaturation) : 1;
  const stockPromoMult = stockPromoBoostActive ? Math.min(1.45, 1 + 0.45 * targetSaturation) : 1;

  const stasisAccelActive = stasisEnabled && targetHops > 0 && isRunnableDarknetTarget(targetNode);
  const stasisRelayHops = stasisAccelActive ? targetHops : 0;
  const stasisSpeedMult = stasisAccelActive ? Math.max(0.65, 1 - 0.35 * targetSaturation) : 1;

  const heartbleedBoostActive = heartbleedEnabled && targetHops > 0 && isStandardActiveDarknetGridNode(targetNode);
  const heartbleedRelayHops = heartbleedBoostActive ? targetHops : 0;
  const heartbleedSpeedMult = heartbleedBoostActive ? Math.max(0.75, 1 - 0.25 * targetSaturation) : 1;
  const heartbleedBonusLogs = heartbleedBoostActive ? (targetHops >= 3 ? 2 : 1) : 0;

  return {
    signalRelayActive,
    signalRelayHops,
    relayBackboneSize,
    authTimeMult,
    timeoutReductionMult,
    cacheBoostActive,
    cacheRelayHops,
    cacheRewardMult,
    phishingBoostActive,
    phishingRelayHops,
    phishingSpeedMult,
    phishingYieldMult,
    ramReallocBoostActive,
    ramReallocRelayHops,
    ramReallocSpeedMult,
    ramReallocLiberationMult,
    migrationBoostActive,
    migrationRelayHops,
    migrationSpeedMult,
    migrationChargeMult,
    stockPromoBoostActive,
    stockPromoRelayHops,
    stockPromoSpeedMult,
    stockPromoMult,
    stasisAccelActive,
    stasisRelayHops,
    stasisSpeedMult,
    heartbleedBoostActive,
    heartbleedRelayHops,
    heartbleedSpeedMult,
    heartbleedBonusLogs,
  };
}

function compareStringsLex(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function collectInboundGridNeighbors(
  nodesByHost: ReadonlyMap<string, DarknetTopologyNode>,
  ipToHost: ReadonlyMap<string, string>,
  relayDepthByHost: ReadonlyMap<string, number>,
): {
  oldHopsByHost: Map<string, number>;
  inboundGridNeighborsByHost: Map<string, Set<string>>;
} {
  const oldHopsByHost = new Map<string, number>();
  const inboundGridNeighborsByHost = new Map<string, Set<string>>();
  for (const node of nodesByHost.values()) {
    if (!isStandardActiveDarknetGridNode(node)) {
      continue;
    }
    let oldHops = relayDepthByHost.get(node.hostname) ?? 0;
    for (const rawNeighbor of node.serversOnNetwork) {
      const neighbor = resolveNode(nodesByHost, ipToHost, rawNeighbor);
      if (!neighbor || neighbor.hostname === node.hostname) {
        continue;
      }
      const neighborDepth = relayDepthByHost.get(neighbor.hostname);
      if (neighborDepth !== undefined && neighborDepth > oldHops) {
        oldHops = neighborDepth;
      }
      let inbound = inboundGridNeighborsByHost.get(neighbor.hostname);
      if (!inbound) {
        inbound = new Set<string>();
        inboundGridNeighborsByHost.set(neighbor.hostname, inbound);
      }
      inbound.add(node.hostname);
    }
    oldHopsByHost.set(node.hostname, oldHops);
  }
  return { oldHopsByHost, inboundGridNeighborsByHost };
}

export interface DarknetRelayAnchorOptions {
  requireAuthenticated?: boolean;
  targetHost?: string;
}

export interface DarknetRelayAnchorRecommendation {
  found: boolean;
  hostname: string | null;
  parentHostname: string | null;
  resultingRelayDepth: number;
  newlyCoveredNeighbors: number;
  hasAdminRights: boolean;
  hopsToTarget: number | null;
  currentBackboneSize: number;
  frontierCandidateCount: number;
}

interface RelayAnchorCandidate {
  hostname: string;
  parentHostname: string;
  resultingRelayDepth: number;
  newlyCoveredNeighbors: number;
  hasAdminRights: boolean;
  hopsToTarget: number | null;
}

function isBetterRelayAnchorCandidate(
  candidate: RelayAnchorCandidate,
  best: RelayAnchorCandidate,
  requireAuthenticated: boolean,
): boolean {
  if (candidate.hopsToTarget !== best.hopsToTarget) {
    if (candidate.hopsToTarget !== null && best.hopsToTarget === null) {
      return true;
    }
    if (candidate.hopsToTarget === null && best.hopsToTarget !== null) {
      return false;
    }
    if (candidate.hopsToTarget !== null && best.hopsToTarget !== null) {
      return candidate.hopsToTarget < best.hopsToTarget;
    }
  }
  if (candidate.resultingRelayDepth !== best.resultingRelayDepth) {
    return candidate.resultingRelayDepth > best.resultingRelayDepth;
  }
  if (candidate.newlyCoveredNeighbors !== best.newlyCoveredNeighbors) {
    return candidate.newlyCoveredNeighbors > best.newlyCoveredNeighbors;
  }
  if (!requireAuthenticated && candidate.hasAdminRights !== best.hasAdminRights) {
    return candidate.hasAdminRights;
  }
  return candidate.hostname < best.hostname;
}

export function recommendNextDarknetRelayAnchorInGraph(
  nodesByHost: ReadonlyMap<string, DarknetTopologyNode>,
  options: DarknetRelayAnchorOptions = {},
): DarknetRelayAnchorRecommendation {
  const ipToHost = buildIpToHostMap(nodesByHost);
  const darkweb = nodesByHost.get(SpecialServers.DarkWeb);
  if (!darkweb) {
    return {
      found: false,
      hostname: null,
      parentHostname: null,
      resultingRelayDepth: 0,
      newlyCoveredNeighbors: 0,
      hasAdminRights: false,
      hopsToTarget: null,
      currentBackboneSize: 0,
      frontierCandidateCount: 0,
    };
  }

  const relayDepthByHost = computeRelayDepthMapInGraph(nodesByHost, ipToHost);
  const currentBackboneSize = relayDepthByHost.size;
  const requireAuthenticated = options.requireAuthenticated !== false;

  const isEligibleRelayCandidate = (node: DarknetTopologyNode | undefined): node is DarknetTopologyNode =>
    isStandardActiveDarknetGridNode(node) &&
    !relayDepthByHost.has(node.hostname) &&
    (!requireAuthenticated || node.hasAdminRights);

  const activeParents: Array<{ node: DarknetTopologyNode; depth: number }> = [{ node: darkweb, depth: 0 }];
  for (const [host, depth] of relayDepthByHost.entries()) {
    const parentNode = nodesByHost.get(host);
    if (parentNode) {
      activeParents.push({ node: parentNode, depth });
    }
  }

  const bestParentByCandidate = new Map<string, { depth: number; parentHostname: string }>();
  for (const { node: parentNode, depth: parentDepth } of activeParents) {
    for (const rawNeighbor of parentNode.serversOnNetwork) {
      const candidate = resolveNode(nodesByHost, ipToHost, rawNeighbor);
      if (!candidate || candidate.hostname === parentNode.hostname || !isEligibleRelayCandidate(candidate)) {
        continue;
      }
      const candidateDepth = parentDepth + 1;
      const existing = bestParentByCandidate.get(candidate.hostname);
      if (
        !existing ||
        candidateDepth < existing.depth ||
        (candidateDepth === existing.depth && parentNode.hostname < existing.parentHostname)
      ) {
        bestParentByCandidate.set(candidate.hostname, {
          depth: candidateDepth,
          parentHostname: parentNode.hostname,
        });
      }
    }
  }

  const frontierCandidateCount = bestParentByCandidate.size;
  if (frontierCandidateCount === 0) {
    return {
      found: false,
      hostname: null,
      parentHostname: null,
      resultingRelayDepth: 0,
      newlyCoveredNeighbors: 0,
      hasAdminRights: false,
      hopsToTarget: null,
      currentBackboneSize,
      frontierCandidateCount: 0,
    };
  }

  const { oldHopsByHost, inboundGridNeighborsByHost } = collectInboundGridNeighbors(
    nodesByHost,
    ipToHost,
    relayDepthByHost,
  );

  const targetNode =
    typeof options.targetHost === "string" && options.targetHost.length > 0
      ? resolveNode(nodesByHost, ipToHost, options.targetHost)
      : undefined;

  let bestCandidate: RelayAnchorCandidate | null = null;
  for (const [candHost, parentInfo] of bestParentByCandidate.entries()) {
    const candNode = nodesByHost.get(candHost);
    if (!candNode) {
      continue;
    }
    const resultingRelayDepth = parentInfo.depth;
    let newlyCoveredNeighbors = 0;
    const inboundSet = inboundGridNeighborsByHost.get(candHost);
    if (inboundSet) {
      for (const neighborHost of inboundSet) {
        if (neighborHost !== candHost && resultingRelayDepth > (oldHopsByHost.get(neighborHost) ?? 0)) {
          newlyCoveredNeighbors++;
        }
      }
    }

    let hopsToTarget: number | null = null;
    if (targetNode) {
      const pathRes = findDarknetShortestPathInGraph(nodesByHost, candHost, targetNode.hostname, {
        avoidOffline: true,
      });
      hopsToTarget = pathRes.reachable ? pathRes.hops : null;
    }

    const candidate: RelayAnchorCandidate = {
      hostname: candHost,
      parentHostname: parentInfo.parentHostname,
      resultingRelayDepth,
      newlyCoveredNeighbors,
      hasAdminRights: candNode.hasAdminRights,
      hopsToTarget,
    };

    if (!bestCandidate || isBetterRelayAnchorCandidate(candidate, bestCandidate, requireAuthenticated)) {
      bestCandidate = candidate;
    }
  }

  if (!bestCandidate) {
    return {
      found: false,
      hostname: null,
      parentHostname: null,
      resultingRelayDepth: 0,
      newlyCoveredNeighbors: 0,
      hasAdminRights: false,
      hopsToTarget: null,
      currentBackboneSize,
      frontierCandidateCount: 0,
    };
  }

  return {
    found: true,
    hostname: bestCandidate.hostname,
    parentHostname: bestCandidate.parentHostname,
    resultingRelayDepth: bestCandidate.resultingRelayDepth,
    newlyCoveredNeighbors: bestCandidate.newlyCoveredNeighbors,
    hasAdminRights: bestCandidate.hasAdminRights,
    hopsToTarget: bestCandidate.hopsToTarget,
    currentBackboneSize,
    frontierCandidateCount,
  };
}

export interface DarknetRelayBackboneNode {
  hostname: string;
  relayDepth: number;
  hasStasisLink: boolean;
  backdoorInstalled: boolean;
  isCriticalBridge: boolean;
  dependentBackboneCount: number;
  coveredGridNeighbors: number;
}

export interface DarknetRelayBackboneAnalysis {
  backboneSize: number;
  maxRelayDepth: number;
  nodes: DarknetRelayBackboneNode[];
  criticalBridgeHostnames: string[];
  safeToRelocateHostnames: string[];
  disconnectedAnchorHostnames: string[];
}

export function analyzeDarknetRelayBackboneInGraph(
  nodesByHost: ReadonlyMap<string, DarknetTopologyNode>,
): DarknetRelayBackboneAnalysis {
  const ipToHost = buildIpToHostMap(nodesByHost);
  const relayDepthByHost = computeRelayDepthMapInGraph(nodesByHost, ipToHost);

  const disconnectedAnchorHostnames: string[] = [];
  for (const node of nodesByHost.values()) {
    if (isRelayAnchor(node) && !relayDepthByHost.has(node.hostname)) {
      disconnectedAnchorHostnames.push(node.hostname);
    }
  }
  disconnectedAnchorHostnames.sort(compareStringsLex);

  const darkweb = nodesByHost.get(SpecialServers.DarkWeb);
  const backboneSize = relayDepthByHost.size;
  if (!darkweb || backboneSize === 0) {
    return {
      backboneSize: 0,
      maxRelayDepth: 0,
      nodes: [],
      criticalBridgeHostnames: [],
      safeToRelocateHostnames: [],
      disconnectedAnchorHostnames,
    };
  }

  const { inboundGridNeighborsByHost } = collectInboundGridNeighbors(nodesByHost, ipToHost, relayDepthByHost);

  const nodes: DarknetRelayBackboneNode[] = [];
  let maxRelayDepth = 0;

  for (const [excludedHost, relayDepth] of relayDepthByHost.entries()) {
    const anchorNode = nodesByHost.get(excludedHost);
    if (!anchorNode) {
      continue;
    }
    if (relayDepth > maxRelayDepth) {
      maxRelayDepth = relayDepth;
    }

    const visited = new Set<string>();
    const queue: DarknetTopologyNode[] = [darkweb];
    let head = 0;
    while (head < queue.length) {
      const curr = queue[head++];
      for (const rawNeighbor of curr.serversOnNetwork) {
        const next = resolveNode(nodesByHost, ipToHost, rawNeighbor);
        if (
          !next ||
          next.hostname === curr.hostname ||
          next.hostname === excludedHost ||
          !relayDepthByHost.has(next.hostname) ||
          visited.has(next.hostname)
        ) {
          continue;
        }
        visited.add(next.hostname);
        queue.push(next);
      }
    }

    const dependentBackboneCount = Math.max(0, backboneSize - 1 - visited.size);
    const coveredGridNeighbors = inboundGridNeighborsByHost.get(excludedHost)?.size ?? 0;

    nodes.push({
      hostname: excludedHost,
      relayDepth,
      hasStasisLink: anchorNode.hasStasisLink,
      backdoorInstalled: anchorNode.backdoorInstalled,
      isCriticalBridge: dependentBackboneCount > 0,
      dependentBackboneCount,
      coveredGridNeighbors,
    });
  }

  nodes.sort((a, b) => a.relayDepth - b.relayDepth || compareStringsLex(a.hostname, b.hostname));

  const criticalBridgeHostnames = nodes
    .filter((node) => node.dependentBackboneCount > 0)
    .sort((a, b) => b.dependentBackboneCount - a.dependentBackboneCount || compareStringsLex(a.hostname, b.hostname))
    .map((node) => node.hostname);

  const safeToRelocateHostnames = nodes
    .filter((node) => node.dependentBackboneCount === 0)
    .sort(
      (a, b) =>
        a.coveredGridNeighbors - b.coveredGridNeighbors ||
        a.relayDepth - b.relayDepth ||
        compareStringsLex(a.hostname, b.hostname),
    )
    .map((node) => node.hostname);

  return {
    backboneSize,
    maxRelayDepth,
    nodes,
    criticalBridgeHostnames,
    safeToRelocateHostnames,
    disconnectedAnchorHostnames,
  };
}

export function formatDarknetSignalRelayHeader(bonus: DarknetSignalRelayBonus): string | null {
  if (!bonus.active || !Number.isFinite(bonus.relayBackboneSize)) {
    return null;
  }
  const backboneSize = Math.floor(bonus.relayBackboneSize);
  if (!(backboneSize > 0)) {
    return null;
  }
  const reductionPct = Number.isFinite(bonus.timeoutReductionMult)
    ? Math.max(0, Math.min(100, (1 - bonus.timeoutReductionMult) * 100))
    : 0;
  const nodeWord = backboneSize === 1 ? "node" : "nodes";
  return `(Relay: ${backboneSize} ${nodeWord}, -${reductionPct.toFixed(1)}% timeout)`;
}

export function formatDarknetServerRelayDetail(bonus: DarknetSignalRelayBonus): string | null {
  if (!bonus.active || !Number.isFinite(bonus.relayHops)) {
    return null;
  }
  const relayHops = Math.floor(bonus.relayHops);
  if (!(relayHops > 0)) {
    return null;
  }
  const speedPct = Number.isFinite(bonus.authTimeMult) ? Math.max(0, Math.min(100, (1 - bonus.authTimeMult) * 100)) : 0;
  return `Signal Relay: depth ${relayHops} (-${speedPct.toFixed(1)}% auth time)`;
}

export function formatDarknetTopologyHealthHeader(health: DarknetTopologyHealthSnapshot): string {
  const authed = Number.isFinite(health.authenticatedServers)
    ? Math.max(0, Math.floor(health.authenticatedServers))
    : 0;
  const total = Number.isFinite(health.totalDarknetServers) ? Math.max(0, Math.floor(health.totalDarknetServers)) : 0;
  const islandCount = health.islandHostnames.length;
  const labText =
    health.labyrinthReachable &&
    health.labyrinthShortestHops !== null &&
    Number.isFinite(health.labyrinthShortestHops) &&
    health.labyrinthShortestHops >= 0
      ? `${Math.floor(health.labyrinthShortestHops)} hops`
      : "unreachable";
  const islandWord = islandCount === 1 ? "island" : "islands";
  return `(Health: ${authed}/${total} authed, ${islandCount} ${islandWord}, Lab: ${labText})`;
}
