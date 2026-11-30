/**
 * Pure 0-SCC Darknet tactical pathfinding, topology health diagnostics, and
 * signal relay chain math.
 *
 * Architectural invariant: MUST import ONLY `../DarknetFeatureFlags`,
 * `../../Server/data/SpecialServers`, and `import type` so this module stays
 * strictly outside every SCC in the full repository graph.
 */
import { isDarknetFlagEnabled, type DarknetFeatureFlag } from "../DarknetFeatureFlags";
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
  extraAnchors?: ReadonlySet<string>,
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
        const isEffectiveAnchor =
          next !== undefined &&
          (isRelayAnchor(next) ||
            (extraAnchors !== undefined && extraAnchors.has(next.hostname) && isStandardActiveDarknetGridNode(next)));
        if (!next || next.hostname === curr.hostname || !isEffectiveAnchor || relayDepthByHost.has(next.hostname)) {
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

export type DarknetRelayEdgeVisualKind = "none" | "coverage" | "backbone" | "criticalBridge";

export interface DarknetRelayOverlayGraphState {
  backboneHosts: ReadonlySet<string>;
  criticalBridgeHosts: ReadonlySet<string>;
  coveredTargetHosts: ReadonlySet<string>;
}

function sanitizeRelayGraph(
  nodesByHost: ReadonlyMap<string, DarknetTopologyNode>,
): ReadonlyMap<string, DarknetTopologyNode> {
  let sanitizedGraph: Map<string, DarknetTopologyNode> | null = null;
  for (const [host, node] of nodesByHost.entries()) {
    if (
      (LABYRINTH_HOSTNAMES.has(host) || LABYRINTH_HOSTNAMES.has(node.hostname)) &&
      (node.hasStasisLink || node.backdoorInstalled)
    ) {
      if (sanitizedGraph === null) {
        sanitizedGraph = new Map<string, DarknetTopologyNode>(nodesByHost);
      }
      sanitizedGraph.set(host, {
        ...node,
        hasStasisLink: false,
        backdoorInstalled: false,
      });
    }
  }
  return sanitizedGraph ?? nodesByHost;
}

export function computeDarknetRelayOverlayStateInGraph(
  nodesByHost: ReadonlyMap<string, DarknetTopologyNode>,
): DarknetRelayOverlayGraphState {
  const effectiveGraph = sanitizeRelayGraph(nodesByHost);
  const backboneAnalysis = analyzeDarknetRelayBackboneInGraph(effectiveGraph);
  const coverageMap = getDarknetRelayCoverageMapInGraph(effectiveGraph, {
    coveredOnly: true,
    includeFrozen: false,
    includeLabyrinth: true,
  });

  const backboneHosts = new Set<string>(backboneAnalysis.nodes.map((node) => node.hostname));
  const criticalBridgeHosts = new Set<string>(backboneAnalysis.criticalBridgeHostnames);
  const coveredTargetHosts = new Set<string>();
  for (const node of coverageMap.nodes) {
    if (
      (node.role === "covered" || (node.role === "labyrinth" && node.relayHops >= 1)) &&
      !backboneHosts.has(node.hostname)
    ) {
      coveredTargetHosts.add(node.hostname);
    }
  }

  return {
    backboneHosts,
    criticalBridgeHosts,
    coveredTargetHosts,
  };
}

export function classifyDarknetRelayOverlayEdge(
  hostA: string,
  hostB: string,
  state: DarknetRelayOverlayGraphState,
): DarknetRelayEdgeVisualKind {
  if (hostA === hostB) {
    return "none";
  }
  if (isDarknetSignalRelayEdge(hostA, hostB, state.backboneHosts)) {
    if (state.criticalBridgeHosts.has(hostA) || state.criticalBridgeHosts.has(hostB)) {
      return "criticalBridge";
    }
    return "backbone";
  }
  if (
    (state.backboneHosts.has(hostA) && state.coveredTargetHosts.has(hostB)) ||
    (state.backboneHosts.has(hostB) && state.coveredTargetHosts.has(hostA))
  ) {
    return "coverage";
  }
  return "none";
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

function isMovableDarknetTarget(node: DarknetTopologyNode | undefined): node is DarknetTopologyNode {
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

function isStormShieldRelayTarget(node: DarknetTopologyNode | undefined): node is DarknetTopologyNode {
  return isMovableDarknetTarget(node) && node.hasAdminRights;
}

export interface DarknetRelayStormShieldBonus {
  active: boolean;
  relayHops: number;
  shieldChance: number;
}

export function computeDarknetRelayStormShieldInGraph(
  nodesByHost: ReadonlyMap<string, DarknetTopologyNode>,
  targetHostOrIp: string,
): DarknetRelayStormShieldBonus {
  if (!isDarknetFlagEnabled("darknetRelayStormShield")) {
    return {
      active: false,
      relayHops: 0,
      shieldChance: 0,
    };
  }

  const ipToHost = buildIpToHostMap(nodesByHost);
  const targetNode = resolveNode(nodesByHost, ipToHost, targetHostOrIp);
  if (!isStormShieldRelayTarget(targetNode)) {
    return {
      active: false,
      relayHops: 0,
      shieldChance: 0,
    };
  }

  const relayDepthByHost = computeRelayDepthMapInGraph(nodesByHost, ipToHost);
  const relayHops = resolveRelayHopsForTarget(nodesByHost, ipToHost, relayDepthByHost, targetHostOrIp);
  if (relayHops <= 0) {
    return {
      active: false,
      relayHops: 0,
      shieldChance: 0,
    };
  }

  const saturation = 1 - 1 / (1 + 0.35 * relayHops);
  const shieldChance = Math.min(0.75, Math.max(0, 0.75 * saturation));

  return {
    active: true,
    relayHops,
    shieldChance,
  };
}

export function formatDarknetRelayStormShieldDetail(bonus: DarknetRelayStormShieldBonus): string | null {
  if (
    !bonus.active ||
    !Number.isInteger(bonus.relayHops) ||
    bonus.relayHops <= 0 ||
    !Number.isFinite(bonus.shieldChance) ||
    bonus.shieldChance <= 0 ||
    bonus.shieldChance > 0.75
  ) {
    return null;
  }
  const resistPct = Math.min(75, Math.max(0, bonus.shieldChance * 100)).toFixed(1);
  if (resistPct === "0.0") {
    return null;
  }
  return `Relay Storm Shield: depth ${bonus.relayHops} (${resistPct}% storm/drift resist)`;
}

function isLabyrinthRelayTarget(node: DarknetTopologyNode | undefined): node is DarknetTopologyNode {
  return node !== undefined && node.isDarknet && LABYRINTH_HOSTNAMES.has(node.hostname);
}

export interface DarknetRelayLabyrinthBonus {
  active: boolean;
  relayHops: number;
  speedMult: number;
  bonusRadarRadius: number;
}

export function computeDarknetRelayLabyrinthBonusInGraph(
  nodesByHost: ReadonlyMap<string, DarknetTopologyNode>,
  targetHostOrIp: string,
): DarknetRelayLabyrinthBonus {
  if (!isDarknetFlagEnabled("darknetRelayLabyrinthBoost")) {
    return {
      active: false,
      relayHops: 0,
      speedMult: 1,
      bonusRadarRadius: 0,
    };
  }

  const ipToHost = buildIpToHostMap(nodesByHost);
  const targetNode = resolveNode(nodesByHost, ipToHost, targetHostOrIp);
  if (!isLabyrinthRelayTarget(targetNode)) {
    return {
      active: false,
      relayHops: 0,
      speedMult: 1,
      bonusRadarRadius: 0,
    };
  }

  const relayDepthByHost = computeRelayDepthMapInGraph(nodesByHost, ipToHost);
  const relayHops = resolveRelayHopsForTarget(nodesByHost, ipToHost, relayDepthByHost, targetHostOrIp);
  if (relayHops <= 0) {
    return {
      active: false,
      relayHops: 0,
      speedMult: 1,
      bonusRadarRadius: 0,
    };
  }

  const saturation = 1 - 1 / (1 + 0.35 * relayHops);
  const speedMult = Math.max(0.7, 1 - 0.3 * saturation);
  const bonusRadarRadius = relayHops >= 3 ? 2 : 1;

  return {
    active: true,
    relayHops,
    speedMult,
    bonusRadarRadius,
  };
}

export function formatDarknetRelayLabyrinthDetail(bonus: DarknetRelayLabyrinthBonus): string | null {
  if (
    !bonus.active ||
    !Number.isInteger(bonus.relayHops) ||
    bonus.relayHops <= 0 ||
    !Number.isFinite(bonus.speedMult) ||
    bonus.speedMult <= 0 ||
    bonus.speedMult >= 1 ||
    !Number.isInteger(bonus.bonusRadarRadius) ||
    bonus.bonusRadarRadius <= 0 ||
    bonus.bonusRadarRadius > 2
  ) {
    return null;
  }
  const speedPct = Math.min(30, Math.max(0, (1 - bonus.speedMult) * 100)).toFixed(1);
  if (speedPct === "0.0") {
    return null;
  }
  return `Relay Labyrinth Resonance: depth ${bonus.relayHops} (-${speedPct}% recon time, +${bonus.bonusRadarRadius} radar)`;
}

export interface DarknetRelayAuthBonus {
  active: boolean;
  relayHops: number;
  relayBackboneSize: number;
  xpMult: number;
  cacheChanceMult: number;
  backdoorReliefMult: number;
}

export function computeDarknetRelayAuthBonusInGraph(
  nodesByHost: ReadonlyMap<string, DarknetTopologyNode>,
  targetHostOrIp?: string,
): DarknetRelayAuthBonus {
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

  const ipToHost = buildIpToHostMap(nodesByHost);
  const relayDepthByHost = computeRelayDepthMapInGraph(nodesByHost, ipToHost);
  const relayBackboneSize = relayDepthByHost.size;
  const backdoorReliefMult =
    relayBackboneSize > 0 ? Math.max(0.5, 1 - 0.5 * (1 - 1 / (1 + 0.35 * relayBackboneSize))) : 1;

  let relayHops = 0;
  let xpMult = 1;
  let cacheChanceMult = 1;

  if (targetHostOrIp !== undefined) {
    const targetNode = resolveNode(nodesByHost, ipToHost, targetHostOrIp);
    if (isStandardActiveDarknetGridNode(targetNode)) {
      const targetHops = resolveRelayHopsForTarget(nodesByHost, ipToHost, relayDepthByHost, targetHostOrIp);
      if (targetHops > 0) {
        relayHops = targetHops;
        const saturation = 1 - 1 / (1 + 0.35 * relayHops);
        xpMult = Math.min(1.35, 1 + 0.35 * saturation);
        cacheChanceMult = Math.min(1.5, 1 + 0.5 * saturation);
      }
    }
  }

  return {
    active: relayBackboneSize > 0,
    relayHops,
    relayBackboneSize,
    xpMult,
    cacheChanceMult,
    backdoorReliefMult,
  };
}

export function formatDarknetRelayAuthDetail(bonus: DarknetRelayAuthBonus): string | null {
  if (
    !bonus.active ||
    !Number.isInteger(bonus.relayHops) ||
    bonus.relayHops <= 0 ||
    !Number.isFinite(bonus.xpMult) ||
    bonus.xpMult <= 1 ||
    !Number.isFinite(bonus.cacheChanceMult) ||
    bonus.cacheChanceMult <= 1
  ) {
    return null;
  }
  const xpPct = Math.min(35, Math.max(0, (bonus.xpMult - 1) * 100));
  const cachePct = Math.min(50, Math.max(0, (bonus.cacheChanceMult - 1) * 100));
  const xpText = xpPct.toFixed(1);
  const cacheText = cachePct.toFixed(1);
  if (xpText === "0.0" || cacheText === "0.0") {
    return null;
  }
  return `Relay Breach Synergy: depth ${bonus.relayHops} (+${xpText}% auth XP, +${cacheText}% breach cache)`;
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
  stormShieldActive: boolean;
  stormShieldHops: number;
  stormShieldChance: number;
  labyrinthBoostActive: boolean;
  labyrinthRelayHops: number;
  labyrinthSpeedMult: number;
  labyrinthBonusRadarRadius: number;
  authBonusActive: boolean;
  authRelayHops: number;
  authXpMult: number;
  authCacheChanceMult: number;
  authBackdoorReliefMult: number;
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
  const stormShieldEnabled = isDarknetFlagEnabled("darknetRelayStormShield");
  const labyrinthEnabled = isDarknetFlagEnabled("darknetRelayLabyrinthBoost");
  const authBonusEnabled = isDarknetFlagEnabled("darknetRelayAuthBonus");

  if (
    !signalEnabled &&
    !cacheEnabled &&
    !phishingEnabled &&
    !ramReallocEnabled &&
    !migrationEnabled &&
    !stockPromoEnabled &&
    !stasisEnabled &&
    !heartbleedEnabled &&
    !stormShieldEnabled &&
    !labyrinthEnabled &&
    !authBonusEnabled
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

  const stormShieldActive = stormShieldEnabled && targetHops > 0 && isStormShieldRelayTarget(targetNode);
  const stormShieldHops = stormShieldActive ? targetHops : 0;
  const stormShieldChance = stormShieldActive ? Math.min(0.75, Math.max(0, 0.75 * targetSaturation)) : 0;

  const labyrinthBoostActive = labyrinthEnabled && targetHops > 0 && isLabyrinthRelayTarget(targetNode);
  const labyrinthRelayHops = labyrinthBoostActive ? targetHops : 0;
  const labyrinthSpeedMult = labyrinthBoostActive ? Math.max(0.7, 1 - 0.3 * targetSaturation) : 1;
  const labyrinthBonusRadarRadius = labyrinthBoostActive ? (targetHops >= 3 ? 2 : 1) : 0;

  const authBonusTargetEligible = authBonusEnabled && targetHops > 0 && isStandardActiveDarknetGridNode(targetNode);
  const authBonusActive = authBonusEnabled && backboneSize > 0;
  const authRelayHops = authBonusTargetEligible ? targetHops : 0;
  const authXpMult = authBonusTargetEligible ? Math.min(1.35, 1 + 0.35 * targetSaturation) : 1;
  const authCacheChanceMult = authBonusTargetEligible ? Math.min(1.5, 1 + 0.5 * targetSaturation) : 1;
  const authBackdoorReliefMult =
    authBonusEnabled && backboneSize > 0 ? Math.max(0.5, 1 - 0.5 * (1 - 1 / (1 + 0.35 * backboneSize))) : 1;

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
    stormShieldActive,
    stormShieldHops,
    stormShieldChance,
    labyrinthBoostActive,
    labyrinthRelayHops,
    labyrinthSpeedMult,
    labyrinthBonusRadarRadius,
    authBonusActive,
    authRelayHops,
    authXpMult,
    authCacheChanceMult,
    authBackdoorReliefMult,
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

export interface DarknetRelayChainPlanOptions {
  requireAuthenticated?: boolean;
  maxNewAnchors?: number;
  anchorTarget?: boolean;
}

export interface DarknetRelayChainStep {
  hostname: string;
  depth: number;
  isAuthenticated: boolean;
  requiresAuthentication: boolean;
  resultingRelayDepth: number;
  parentHostname: string;
}

export interface DarknetRelayChainPlan {
  found: boolean;
  targetHostname: string | null;
  alreadyCovered: boolean;
  currentRelayHops: number;
  projectedRelayHops: number;
  anchorsNeeded: number;
  anchorRootHostname: string | null;
  steps: DarknetRelayChainStep[];
}

interface RelayChainSearchState {
  host: string;
  cost: number;
  effectiveRootDepth: number;
  unauthCount: number;
  hopLen: number;
  path: string[];
}

function compareRelayChainSearchStates(a: RelayChainSearchState, b: RelayChainSearchState): number {
  if (a.cost !== b.cost) {
    return a.cost - b.cost;
  }
  if (a.effectiveRootDepth !== b.effectiveRootDepth) {
    return b.effectiveRootDepth - a.effectiveRootDepth;
  }
  if (a.unauthCount !== b.unauthCount) {
    return a.unauthCount - b.unauthCount;
  }
  if (a.hopLen !== b.hopLen) {
    return a.hopLen - b.hopLen;
  }
  return comparePathsLex(a.path, b.path);
}

interface EvaluatedRelayChainCandidate {
  plan: DarknetRelayChainPlan;
  unauthCount: number;
  hopLen: number;
  stepHostnames: string[];
}

function isBetterEvaluatedRelayChain(
  candidate: EvaluatedRelayChainCandidate,
  best: EvaluatedRelayChainCandidate,
): boolean {
  if (candidate.plan.anchorsNeeded !== best.plan.anchorsNeeded) {
    return candidate.plan.anchorsNeeded < best.plan.anchorsNeeded;
  }
  if (candidate.plan.projectedRelayHops !== best.plan.projectedRelayHops) {
    return candidate.plan.projectedRelayHops > best.plan.projectedRelayHops;
  }
  if (candidate.unauthCount !== best.unauthCount) {
    return candidate.unauthCount < best.unauthCount;
  }
  if (candidate.hopLen !== best.hopLen) {
    return candidate.hopLen < best.hopLen;
  }
  return comparePathsLex(candidate.stepHostnames, best.stepHostnames) < 0;
}

export function planDarknetRelayChainInGraph(
  nodesByHost: ReadonlyMap<string, DarknetTopologyNode>,
  targetHostOrIp: string,
  options: DarknetRelayChainPlanOptions = {},
): DarknetRelayChainPlan {
  const ipToHost = buildIpToHostMap(nodesByHost);
  const target = resolveNode(nodesByHost, ipToHost, targetHostOrIp);
  if (!target) {
    return {
      found: false,
      targetHostname: null,
      alreadyCovered: false,
      currentRelayHops: 0,
      projectedRelayHops: 0,
      anchorsNeeded: 0,
      anchorRootHostname: null,
      steps: [],
    };
  }

  const darkweb = nodesByHost.get(SpecialServers.DarkWeb);
  if (!darkweb) {
    return {
      found: false,
      targetHostname: target.hostname,
      alreadyCovered: false,
      currentRelayHops: 0,
      projectedRelayHops: 0,
      anchorsNeeded: 0,
      anchorRootHostname: null,
      steps: [],
    };
  }

  const relayDepthByHost = computeRelayDepthMapInGraph(nodesByHost, ipToHost);
  const currentRelayHops = resolveRelayHopsForTarget(nodesByHost, ipToHost, relayDepthByHost, target.hostname);
  const requireAuthenticated = options.requireAuthenticated === true;
  const anchorTarget = options.anchorTarget === true;

  let maxNewAnchorsLimit: number | undefined;
  if (options.maxNewAnchors !== undefined) {
    if (Number.isNaN(options.maxNewAnchors) || options.maxNewAnchors < 0) {
      maxNewAnchorsLimit = 0;
    } else if (Number.isFinite(options.maxNewAnchors)) {
      maxNewAnchorsLimit = Math.floor(options.maxNewAnchors);
    }
  }

  const alreadyCovered = anchorTarget ? relayDepthByHost.has(target.hostname) : currentRelayHops > 0;
  if (alreadyCovered) {
    return {
      found: true,
      targetHostname: target.hostname,
      alreadyCovered: true,
      currentRelayHops,
      projectedRelayHops: currentRelayHops,
      anchorsNeeded: 0,
      anchorRootHostname: null,
      steps: [],
    };
  }

  if (maxNewAnchorsLimit === 0) {
    return {
      found: false,
      targetHostname: target.hostname,
      alreadyCovered: false,
      currentRelayHops,
      projectedRelayHops: currentRelayHops,
      anchorsNeeded: 0,
      anchorRootHostname: null,
      steps: [],
    };
  }

  const isEligibleNewAnchor = (node: DarknetTopologyNode | undefined): node is DarknetTopologyNode =>
    isStandardActiveDarknetGridNode(node) &&
    !relayDepthByHost.has(node.hostname) &&
    !isRelayAnchor(node) &&
    (!requireAuthenticated || node.hasAdminRights);

  const canTraverseOrEnd = (node: DarknetTopologyNode | undefined): node is DarknetTopologyNode =>
    node !== undefined && !relayDepthByHost.has(node.hostname) && (isRelayAnchor(node) || isEligibleNewAnchor(node));

  const goalAnchors = new Set<string>();
  if (canTraverseOrEnd(target)) {
    goalAnchors.add(target.hostname);
  }
  if (!anchorTarget) {
    for (const rawNeighbor of target.serversOnNetwork) {
      const neighbor = resolveNode(nodesByHost, ipToHost, rawNeighbor);
      if (neighbor && neighbor.hostname !== target.hostname && canTraverseOrEnd(neighbor)) {
        goalAnchors.add(neighbor.hostname);
      }
    }
  }

  if (goalAnchors.size === 0) {
    return {
      found: false,
      targetHostname: target.hostname,
      alreadyCovered: false,
      currentRelayHops,
      projectedRelayHops: currentRelayHops,
      anchorsNeeded: 0,
      anchorRootHostname: null,
      steps: [],
    };
  }

  // Precompute each frontier candidate's true minimum active parent depth (shortcut-to-darkweb theorem).
  const activeSourceDepthByHost = new Map<string, number>([[darkweb.hostname, 0]]);
  for (const [host, depth] of relayDepthByHost.entries()) {
    activeSourceDepthByHost.set(host, depth);
  }

  const minActiveParentDepth = new Map<string, number>();
  for (const [sourceHost, sourceDepth] of activeSourceDepthByHost.entries()) {
    const sourceNode = nodesByHost.get(sourceHost);
    if (!sourceNode) {
      continue;
    }
    for (const rawNeighbor of sourceNode.serversOnNetwork) {
      const next = resolveNode(nodesByHost, ipToHost, rawNeighbor);
      if (!next || next.hostname === sourceNode.hostname || !canTraverseOrEnd(next)) {
        continue;
      }
      const prev = minActiveParentDepth.get(next.hostname);
      if (prev === undefined || sourceDepth < prev) {
        minActiveParentDepth.set(next.hostname, sourceDepth);
      }
    }
  }

  const bestByHost = new Map<string, RelayChainSearchState>();
  const settled = new Set<string>();
  for (const [sourceHost, sourceDepth] of activeSourceDepthByHost.entries()) {
    bestByHost.set(sourceHost, {
      host: sourceHost,
      cost: 0,
      effectiveRootDepth: sourceDepth,
      unauthCount: 0,
      hopLen: 0,
      path: [sourceHost],
    });
  }

  while (settled.size < bestByHost.size) {
    let curr: RelayChainSearchState | null = null;
    for (const state of bestByHost.values()) {
      if (settled.has(state.host)) {
        continue;
      }
      if (curr === null || compareRelayChainSearchStates(state, curr) < 0) {
        curr = state;
      }
    }
    if (curr === null) {
      break;
    }
    if (maxNewAnchorsLimit !== undefined && curr.cost > maxNewAnchorsLimit) {
      break;
    }
    settled.add(curr.host);

    const currNode = nodesByHost.get(curr.host);
    if (!currNode) {
      continue;
    }

    for (const rawNeighbor of currNode.serversOnNetwork) {
      const next = resolveNode(nodesByHost, ipToHost, rawNeighbor);
      if (!next || next.hostname === currNode.hostname || !canTraverseOrEnd(next) || settled.has(next.hostname)) {
        continue;
      }
      const stepCost = isRelayAnchor(next) ? 0 : 1;
      const nextCost = curr.cost + stepCost;
      if (maxNewAnchorsLimit !== undefined && nextCost > maxNewAnchorsLimit) {
        continue;
      }
      const nextEffectiveRootDepth =
        curr.hopLen === 0
          ? minActiveParentDepth.get(next.hostname) ?? curr.effectiveRootDepth
          : curr.effectiveRootDepth;
      const nextUnauthCount = curr.unauthCount + (stepCost === 1 && !next.hasAdminRights ? 1 : 0);
      const candidate: RelayChainSearchState = {
        host: next.hostname,
        cost: nextCost,
        effectiveRootDepth: nextEffectiveRootDepth,
        unauthCount: nextUnauthCount,
        hopLen: curr.hopLen + 1,
        path: [...curr.path, next.hostname],
      };

      const existing = bestByHost.get(next.hostname);
      if (!existing || compareRelayChainSearchStates(candidate, existing) < 0) {
        bestByHost.set(next.hostname, candidate);
      }
    }
  }

  let minGoalCost: number | null = null;
  for (const goalHost of goalAnchors) {
    const state = bestByHost.get(goalHost);
    if (!state) {
      continue;
    }
    if (minGoalCost === null || state.cost < minGoalCost) {
      minGoalCost = state.cost;
    }
  }

  if (minGoalCost === null) {
    return {
      found: false,
      targetHostname: target.hostname,
      alreadyCovered: false,
      currentRelayHops,
      projectedRelayHops: currentRelayHops,
      anchorsNeeded: 0,
      anchorRootHostname: null,
      steps: [],
    };
  }

  const findExactStepParent = (
    prevDepths: ReadonlyMap<string, number>,
    stepHost: string,
    targetParentDepth: number,
  ): string => {
    let bestParent: string | null = null;
    if (targetParentDepth === 0) {
      for (const rawNeighbor of darkweb.serversOnNetwork) {
        const nb = resolveNode(nodesByHost, ipToHost, rawNeighbor);
        if (nb && nb.hostname === stepHost) {
          return darkweb.hostname;
        }
      }
    }
    for (const [parentHost, parentDepth] of prevDepths.entries()) {
      if (parentDepth !== targetParentDepth) {
        continue;
      }
      const parentNode = nodesByHost.get(parentHost);
      if (!parentNode) {
        continue;
      }
      for (const rawNeighbor of parentNode.serversOnNetwork) {
        const nb = resolveNode(nodesByHost, ipToHost, rawNeighbor);
        if (nb && nb.hostname === stepHost) {
          if (bestParent === null || compareStringsLex(parentHost, bestParent) < 0) {
            bestParent = parentHost;
          }
          break;
        }
      }
    }
    return bestParent ?? darkweb.hostname;
  };

  let bestEvaluated: EvaluatedRelayChainCandidate | null = null;
  for (const goalHost of goalAnchors) {
    const state = bestByHost.get(goalHost);
    if (!state || state.cost !== minGoalCost) {
      continue;
    }

    const stepHosts: string[] = [];
    for (let i = 1; i < state.path.length; i++) {
      const node = nodesByHost.get(state.path[i]);
      if (node && !isRelayAnchor(node)) {
        stepHosts.push(node.hostname);
      }
    }

    const simulatedExtraAnchors = new Set<string>();
    let prevDepths = relayDepthByHost;
    const steps: DarknetRelayChainStep[] = [];
    for (const stepHost of stepHosts) {
      const stepNode = nodesByHost.get(stepHost);
      if (!stepNode) {
        continue;
      }
      simulatedExtraAnchors.add(stepHost);
      const nextDepths = computeRelayDepthMapInGraph(nodesByHost, ipToHost, simulatedExtraAnchors);
      const resultingRelayDepth = nextDepths.get(stepHost) ?? 0;
      const parentHostname = findExactStepParent(prevDepths, stepHost, Math.max(0, resultingRelayDepth - 1));
      steps.push({
        hostname: stepHost,
        depth: stepNode.depth,
        isAuthenticated: stepNode.hasAdminRights,
        requiresAuthentication: !stepNode.hasAdminRights,
        resultingRelayDepth,
        parentHostname,
      });
      prevDepths = nextDepths;
    }

    const projectedRelayHops = resolveRelayHopsForTarget(nodesByHost, ipToHost, prevDepths, target.hostname);
    const anchorRootHostname = steps.length > 0 ? steps[0].parentHostname : null;
    const evaluated: EvaluatedRelayChainCandidate = {
      plan: {
        found: true,
        targetHostname: target.hostname,
        alreadyCovered: false,
        currentRelayHops,
        projectedRelayHops,
        anchorsNeeded: steps.length,
        anchorRootHostname,
        steps,
      },
      unauthCount: state.unauthCount,
      hopLen: state.hopLen,
      stepHostnames: stepHosts,
    };

    if (bestEvaluated === null || isBetterEvaluatedRelayChain(evaluated, bestEvaluated)) {
      bestEvaluated = evaluated;
    }
  }

  return (
    bestEvaluated?.plan ?? {
      found: false,
      targetHostname: target.hostname,
      alreadyCovered: false,
      currentRelayHops,
      projectedRelayHops: currentRelayHops,
      anchorsNeeded: 0,
      anchorRootHostname: null,
      steps: [],
    }
  );
}

export interface DarknetRelaySwapOptions {
  targetHost?: string;
  includeUnauthenticated?: boolean;
  allowBackboneShrink?: boolean;
}

export interface DarknetRelaySwapPlan {
  found: boolean;
  removeHostname: string | null;
  addHostname: string | null;
  removeWasDisconnected: boolean;
  beforeBackboneSize: number;
  afterBackboneSize: number;
  backboneSizeDelta: number;
  beforeCoveredCount: number;
  afterCoveredCount: number;
  coveredCountDelta: number;
  beforeMaxRelayDepth: number;
  afterMaxRelayDepth: number;
  addResultingRelayDepth: number;
  targetHostname: string | null;
  beforeTargetRelayHops: number;
  afterTargetRelayHops: number;
  evaluatedSwapCount: number;
}

interface EvaluatedRelaySwapCandidate {
  removeHostname: string;
  addHostname: string;
  removeWasDisconnected: boolean;
  afterBackboneSize: number;
  backboneSizeDelta: number;
  afterCoveredCount: number;
  coveredCountDelta: number;
  afterMaxRelayDepth: number;
  addResultingRelayDepth: number;
  afterTargetRelayHops: number;
  afterTargetDist: number;
}

function getMaxRelayDepth(depthMap: ReadonlyMap<string, number>): number {
  let maxDepth = 0;
  for (const depth of depthMap.values()) {
    if (depth > maxDepth) {
      maxDepth = depth;
    }
  }
  return maxDepth;
}

function countCoveredDarknetNodes(
  nodesByHost: ReadonlyMap<string, DarknetTopologyNode>,
  ipToHost: ReadonlyMap<string, string>,
  depthMap: ReadonlyMap<string, number>,
): number {
  let covered = 0;
  for (const node of nodesByHost.values()) {
    if (
      node.isDarknet &&
      node.hostname !== SpecialServers.DarkWeb &&
      node.maxRam > 0 &&
      resolveRelayHopsForTarget(nodesByHost, ipToHost, depthMap, node.hostname) > 0
    ) {
      covered++;
    }
  }
  return covered;
}

function computeShortestDistanceFromBackboneToTarget(
  nodesByHost: ReadonlyMap<string, DarknetTopologyNode>,
  ipToHost: ReadonlyMap<string, string>,
  depthMap: ReadonlyMap<string, number>,
  targetHostname: string,
): number {
  if (targetHostname === SpecialServers.DarkWeb) {
    return 0;
  }
  const visited = new Set<string>();
  const queue: Array<{ node: DarknetTopologyNode; dist: number }> = [];

  const darkweb = nodesByHost.get(SpecialServers.DarkWeb);
  if (darkweb) {
    visited.add(darkweb.hostname);
    queue.push({ node: darkweb, dist: 0 });
  }
  for (const host of depthMap.keys()) {
    if (host === targetHostname) {
      return 0;
    }
    if (visited.has(host)) {
      continue;
    }
    const node = nodesByHost.get(host);
    if (node) {
      visited.add(host);
      queue.push({ node, dist: 0 });
    }
  }

  let head = 0;
  while (head < queue.length) {
    const { node: curr, dist } = queue[head++];
    for (const rawNeighbor of curr.serversOnNetwork) {
      const next = resolveNode(nodesByHost, ipToHost, rawNeighbor);
      if (!next || next.hostname === curr.hostname || visited.has(next.hostname)) {
        continue;
      }
      if (next.hostname === targetHostname) {
        return dist + 1;
      }
      if (!isStandardActiveDarknetGridNode(next)) {
        continue;
      }
      visited.add(next.hostname);
      queue.push({ node: next, dist: dist + 1 });
    }
  }

  return Number.POSITIVE_INFINITY;
}

function isBetterRelaySwapCandidate(
  candidate: EvaluatedRelaySwapCandidate,
  best: EvaluatedRelaySwapCandidate,
  hasTarget: boolean,
): boolean {
  if (hasTarget) {
    const candidateCovers = candidate.afterTargetRelayHops > 0;
    const bestCovers = best.afterTargetRelayHops > 0;
    if (candidateCovers !== bestCovers) {
      return candidateCovers;
    }
    if (candidateCovers) {
      if (candidate.afterTargetRelayHops !== best.afterTargetRelayHops) {
        return candidate.afterTargetRelayHops > best.afterTargetRelayHops;
      }
    } else if (candidate.afterTargetDist !== best.afterTargetDist) {
      return candidate.afterTargetDist < best.afterTargetDist;
    }
  }
  if (candidate.backboneSizeDelta !== best.backboneSizeDelta) {
    return candidate.backboneSizeDelta > best.backboneSizeDelta;
  }
  if (candidate.coveredCountDelta !== best.coveredCountDelta) {
    return candidate.coveredCountDelta > best.coveredCountDelta;
  }
  if (candidate.afterMaxRelayDepth !== best.afterMaxRelayDepth) {
    return candidate.afterMaxRelayDepth > best.afterMaxRelayDepth;
  }
  if (candidate.addResultingRelayDepth !== best.addResultingRelayDepth) {
    return candidate.addResultingRelayDepth > best.addResultingRelayDepth;
  }
  const remCmp = compareStringsLex(candidate.removeHostname, best.removeHostname);
  if (remCmp !== 0) {
    return remCmp < 0;
  }
  return compareStringsLex(candidate.addHostname, best.addHostname) < 0;
}

export function planDarknetRelaySwapInGraph(
  nodesByHost: ReadonlyMap<string, DarknetTopologyNode>,
  options: DarknetRelaySwapOptions = {},
): DarknetRelaySwapPlan {
  const ipToHost = buildIpToHostMap(nodesByHost);
  const beforeDepthMap = computeRelayDepthMapInGraph(nodesByHost, ipToHost);
  const beforeBackboneSize = beforeDepthMap.size;
  const beforeMaxRelayDepth = getMaxRelayDepth(beforeDepthMap);
  const beforeCoveredCount = countCoveredDarknetNodes(nodesByHost, ipToHost, beforeDepthMap);

  const makeNotFound = (targetHostname: string | null, beforeTargetRelayHops: number): DarknetRelaySwapPlan => ({
    found: false,
    removeHostname: null,
    addHostname: null,
    removeWasDisconnected: false,
    beforeBackboneSize,
    afterBackboneSize: beforeBackboneSize,
    backboneSizeDelta: 0,
    beforeCoveredCount,
    afterCoveredCount: beforeCoveredCount,
    coveredCountDelta: 0,
    beforeMaxRelayDepth,
    afterMaxRelayDepth: beforeMaxRelayDepth,
    addResultingRelayDepth: 0,
    targetHostname,
    beforeTargetRelayHops,
    afterTargetRelayHops: beforeTargetRelayHops,
    evaluatedSwapCount: 0,
  });

  let targetHostname: string | null = null;
  let beforeTargetRelayHops = 0;
  if (options.targetHost !== undefined && options.targetHost.length > 0) {
    const targetNode = resolveNode(nodesByHost, ipToHost, options.targetHost);
    if (!targetNode || !targetNode.isDarknet) {
      return makeNotFound(null, 0);
    }
    targetHostname = targetNode.hostname;
    beforeTargetRelayHops = resolveRelayHopsForTarget(nodesByHost, ipToHost, beforeDepthMap, targetHostname);
  }

  const includeUnauthenticated = options.includeUnauthenticated === true;
  const allowBackboneShrink = options.allowBackboneShrink === true;

  const removeCandidates: DarknetTopologyNode[] = [];
  const addCandidates: DarknetTopologyNode[] = [];
  for (const node of nodesByHost.values()) {
    if (!node.isDarknet || node.hostname === SpecialServers.DarkWeb) {
      continue;
    }
    if (node.hasStasisLink) {
      removeCandidates.push(node);
    } else if (isStandardActiveDarknetGridNode(node) && (includeUnauthenticated || node.hasAdminRights)) {
      addCandidates.push(node);
    }
  }

  if (removeCandidates.length === 0 || addCandidates.length === 0) {
    return makeNotFound(targetHostname, beforeTargetRelayHops);
  }

  removeCandidates.sort((a, b) => compareStringsLex(a.hostname, b.hostname));
  addCandidates.sort((a, b) => compareStringsLex(a.hostname, b.hostname));

  const simGraph = new Map<string, DarknetTopologyNode>(nodesByHost);
  const hasTarget = targetHostname !== null;
  let evaluatedSwapCount = 0;
  let best: EvaluatedRelaySwapCandidate | null = null;

  for (const rem of removeCandidates) {
    const remSim: DarknetTopologyNode = { ...rem, hasStasisLink: false, backdoorInstalled: false };
    const removeWasDisconnected = !beforeDepthMap.has(rem.hostname);
    for (const add of addCandidates) {
      if (rem.hostname === add.hostname) {
        continue;
      }
      const addSim: DarknetTopologyNode = {
        ...add,
        hasStasisLink: true,
        backdoorInstalled: true,
        hasAdminRights: true,
      };
      simGraph.set(rem.hostname, remSim);
      simGraph.set(add.hostname, addSim);
      try {
        const afterDepthMap = computeRelayDepthMapInGraph(simGraph, ipToHost);
        const addResultingRelayDepth = afterDepthMap.get(add.hostname) ?? 0;
        if (addResultingRelayDepth < 1) {
          continue;
        }
        const afterBackboneSize = afterDepthMap.size;
        const backboneSizeDelta = afterBackboneSize - beforeBackboneSize;
        if (!allowBackboneShrink && backboneSizeDelta < 0) {
          continue;
        }

        evaluatedSwapCount++;

        const afterCoveredCount = countCoveredDarknetNodes(simGraph, ipToHost, afterDepthMap);
        const coveredCountDelta = afterCoveredCount - beforeCoveredCount;
        const afterMaxRelayDepth = getMaxRelayDepth(afterDepthMap);
        let afterTargetRelayHops = 0;
        let afterTargetDist = Number.POSITIVE_INFINITY;
        if (targetHostname !== null) {
          afterTargetRelayHops = resolveRelayHopsForTarget(simGraph, ipToHost, afterDepthMap, targetHostname);
          afterTargetDist =
            afterTargetRelayHops > 0
              ? 0
              : computeShortestDistanceFromBackboneToTarget(simGraph, ipToHost, afterDepthMap, targetHostname);
        }

        const candidate: EvaluatedRelaySwapCandidate = {
          removeHostname: rem.hostname,
          addHostname: add.hostname,
          removeWasDisconnected,
          afterBackboneSize,
          backboneSizeDelta,
          afterCoveredCount,
          coveredCountDelta,
          afterMaxRelayDepth,
          addResultingRelayDepth,
          afterTargetRelayHops,
          afterTargetDist,
        };

        if (best === null || isBetterRelaySwapCandidate(candidate, best, hasTarget)) {
          best = candidate;
        }
      } finally {
        simGraph.set(rem.hostname, rem);
        simGraph.set(add.hostname, add);
      }
    }
  }

  if (best === null || evaluatedSwapCount === 0) {
    return makeNotFound(targetHostname, beforeTargetRelayHops);
  }

  return {
    found: true,
    removeHostname: best.removeHostname,
    addHostname: best.addHostname,
    removeWasDisconnected: best.removeWasDisconnected,
    beforeBackboneSize,
    afterBackboneSize: best.afterBackboneSize,
    backboneSizeDelta: best.backboneSizeDelta,
    beforeCoveredCount,
    afterCoveredCount: best.afterCoveredCount,
    coveredCountDelta: best.coveredCountDelta,
    beforeMaxRelayDepth,
    afterMaxRelayDepth: best.afterMaxRelayDepth,
    addResultingRelayDepth: best.addResultingRelayDepth,
    targetHostname,
    beforeTargetRelayHops,
    afterTargetRelayHops: best.afterTargetRelayHops,
    evaluatedSwapCount,
  };
}

export type DarknetRelayCoverageRole = "anchor" | "covered" | "uncovered" | "labyrinth" | "frozen";

export interface DarknetRelayCoverageMapOptions {
  coveredOnly?: boolean;
  authenticatedOnly?: boolean;
  includeFrozen?: boolean;
  includeLabyrinth?: boolean;
}

export interface DarknetRelayCoverageNode {
  hostname: string;
  depth: number;
  role: DarknetRelayCoverageRole;
  relayHops: number;
  isAuthenticated: boolean;
  isMovable: boolean;
  hasStasisLink: boolean;
  backdoorInstalled: boolean;
  adjacentAnchorHostnames: string[];
}

export interface DarknetRelayCoverageMap {
  backboneSize: number;
  maxRelayDepth: number;
  totalServers: number;
  coveredStandardServers: number;
  uncoveredStandardServers: number;
  coveredLabyrinthServers: number;
  nodes: DarknetRelayCoverageNode[];
}

const RELAY_COVERAGE_ROLE_PRIORITY: Readonly<Record<DarknetRelayCoverageRole, number>> = {
  anchor: 0,
  labyrinth: 1,
  covered: 2,
  uncovered: 3,
  frozen: 4,
};

export function getDarknetRelayCoverageMapInGraph(
  nodesByHost: ReadonlyMap<string, DarknetTopologyNode>,
  options: DarknetRelayCoverageMapOptions = {},
): DarknetRelayCoverageMap {
  const ipToHost = buildIpToHostMap(nodesByHost);
  const relayDepthByHost = computeRelayDepthMapInGraph(nodesByHost, ipToHost);
  const backboneSize = relayDepthByHost.size;
  const maxRelayDepth = getMaxRelayDepth(relayDepthByHost);

  const coveredOnly = options.coveredOnly === true;
  const authenticatedOnly = options.authenticatedOnly === true;
  const includeFrozen = options.includeFrozen === true;
  const includeLabyrinth = options.includeLabyrinth !== false;

  let totalServers = 0;
  let coveredStandardServers = 0;
  let uncoveredStandardServers = 0;
  let coveredLabyrinthServers = 0;
  const nodes: DarknetRelayCoverageNode[] = [];

  for (const node of nodesByHost.values()) {
    if (!node.isDarknet || node.hostname === SpecialServers.DarkWeb) {
      continue;
    }
    totalServers++;

    const isLab = LABYRINTH_HOSTNAMES.has(node.hostname);
    const isFrozen = !isLab && !(node.maxRam > 0);
    const relayHops = isFrozen ? 0 : resolveRelayHopsForTarget(nodesByHost, ipToHost, relayDepthByHost, node.hostname);

    let role: DarknetRelayCoverageRole;
    if (isLab) {
      role = "labyrinth";
    } else if (isFrozen) {
      role = "frozen";
    } else if (relayDepthByHost.has(node.hostname)) {
      role = "anchor";
    } else if (relayHops >= 1) {
      role = "covered";
    } else {
      role = "uncovered";
    }

    if (role === "labyrinth") {
      if (relayHops >= 1) {
        coveredLabyrinthServers++;
      }
    } else if (role !== "frozen") {
      if (relayHops >= 1) {
        coveredStandardServers++;
      } else {
        uncoveredStandardServers++;
      }
    }

    if (role === "frozen" && !includeFrozen) {
      continue;
    }
    if (role === "labyrinth" && !includeLabyrinth) {
      continue;
    }
    if (coveredOnly && relayHops <= 0) {
      continue;
    }
    if (authenticatedOnly && !node.hasAdminRights) {
      continue;
    }

    const adjacentAnchors = new Set<string>();
    for (const rawNeighbor of node.serversOnNetwork) {
      const neighbor = resolveNode(nodesByHost, ipToHost, rawNeighbor);
      if (!neighbor || neighbor.hostname === node.hostname || !relayDepthByHost.has(neighbor.hostname)) {
        continue;
      }
      adjacentAnchors.add(neighbor.hostname);
    }
    const adjacentAnchorHostnames = [...adjacentAnchors].sort(compareStringsLex);

    nodes.push({
      hostname: node.hostname,
      depth: node.depth,
      role,
      relayHops,
      isAuthenticated: node.hasAdminRights,
      isMovable: isMovableDarknetTarget(node),
      hasStasisLink: node.hasStasisLink,
      backdoorInstalled: node.backdoorInstalled,
      adjacentAnchorHostnames,
    });
  }

  nodes.sort(
    (a, b) =>
      b.relayHops - a.relayHops ||
      RELAY_COVERAGE_ROLE_PRIORITY[a.role] - RELAY_COVERAGE_ROLE_PRIORITY[b.role] ||
      compareStringsLex(a.hostname, b.hostname),
  );

  return {
    backboneSize,
    maxRelayDepth,
    totalServers,
    coveredStandardServers,
    uncoveredStandardServers,
    coveredLabyrinthServers,
    nodes,
  };
}

export interface DarknetRelayExpansionOptions {
  maxNewAnchors?: number;
  targetHost?: string;
  preferLabyrinth?: boolean;
  includeUnauthenticated?: boolean;
}

export interface DarknetRelayExpansionStep {
  step: number;
  hostname: string;
  parentHostname: string;
  resultingRelayDepth: number;
  requiresAuthentication: boolean;
  backboneGain: number;
  newlyCoveredStandard: number;
  newlyCoveredLabyrinth: number;
}

export interface DarknetRelayExpansionPlan {
  found: boolean;
  requestedBudget: number;
  plannedAnchorCount: number;
  beforeBackboneSize: number;
  afterBackboneSize: number;
  backboneSizeDelta: number;
  beforeCoveredStandardServers: number;
  afterCoveredStandardServers: number;
  coveredStandardDelta: number;
  beforeCoveredLabyrinthServers: number;
  afterCoveredLabyrinthServers: number;
  coveredLabyrinthDelta: number;
  beforeMaxRelayDepth: number;
  afterMaxRelayDepth: number;
  targetHostname: string | null;
  beforeTargetRelayHops: number;
  afterTargetRelayHops: number;
  steps: DarknetRelayExpansionStep[];
}

export function planDarknetRelayExpansionInGraph(
  nodesByHost: ReadonlyMap<string, DarknetTopologyNode>,
  options: DarknetRelayExpansionOptions = {},
): DarknetRelayExpansionPlan {
  const rawBudget = options.maxNewAnchors ?? 1;
  const requestedBudget = !Number.isFinite(rawBudget) || rawBudget < 0 ? 0 : Math.floor(rawBudget);

  const ipToHost = buildIpToHostMap(nodesByHost);
  const beforeMap = getDarknetRelayCoverageMapInGraph(nodesByHost);
  const beforeDepthMap = computeRelayDepthMapInGraph(nodesByHost, ipToHost);

  const makeEmptyPlan = (targetHostname: string | null, beforeTargetRelayHops: number): DarknetRelayExpansionPlan => ({
    found: false,
    requestedBudget,
    plannedAnchorCount: 0,
    beforeBackboneSize: beforeMap.backboneSize,
    afterBackboneSize: beforeMap.backboneSize,
    backboneSizeDelta: 0,
    beforeCoveredStandardServers: beforeMap.coveredStandardServers,
    afterCoveredStandardServers: beforeMap.coveredStandardServers,
    coveredStandardDelta: 0,
    beforeCoveredLabyrinthServers: beforeMap.coveredLabyrinthServers,
    afterCoveredLabyrinthServers: beforeMap.coveredLabyrinthServers,
    coveredLabyrinthDelta: 0,
    beforeMaxRelayDepth: beforeMap.maxRelayDepth,
    afterMaxRelayDepth: beforeMap.maxRelayDepth,
    targetHostname,
    beforeTargetRelayHops,
    afterTargetRelayHops: beforeTargetRelayHops,
    steps: [],
  });

  let targetHostname: string | null = null;
  let beforeTargetRelayHops = 0;
  if (options.targetHost !== undefined) {
    const targetNode = resolveNode(nodesByHost, ipToHost, options.targetHost);
    if (!targetNode || !targetNode.isDarknet) {
      return makeEmptyPlan(null, 0);
    }
    targetHostname = targetNode.hostname;
    beforeTargetRelayHops = resolveRelayHopsForTarget(nodesByHost, ipToHost, beforeDepthMap, targetHostname);
  }

  if (requestedBudget === 0) {
    return makeEmptyPlan(targetHostname, beforeTargetRelayHops);
  }

  const preferLabyrinth = options.preferLabyrinth === true;
  const requireAuthenticated = options.includeUnauthenticated !== true;
  const simGraph = new Map<string, DarknetTopologyNode>(nodesByHost);
  const maxSteps = Math.min(requestedBudget, nodesByHost.size);
  const steps: DarknetRelayExpansionStep[] = [];

  let currentMap = beforeMap;
  let currentDepthMap = beforeDepthMap;

  for (let step = 1; step <= maxSteps; step++) {
    let stepTargetHost: string | undefined;
    if (targetHostname !== null) {
      if (resolveRelayHopsForTarget(simGraph, ipToHost, currentDepthMap, targetHostname) <= 0) {
        stepTargetHost = targetHostname;
      }
    } else if (preferLabyrinth && currentMap.coveredLabyrinthServers === 0) {
      let bestLabHost: string | undefined;
      let bestLabDist = Number.POSITIVE_INFINITY;
      for (const node of simGraph.values()) {
        if (!node.isDarknet || !LABYRINTH_HOSTNAMES.has(node.hostname)) {
          continue;
        }
        const dist = computeShortestDistanceFromBackboneToTarget(simGraph, ipToHost, currentDepthMap, node.hostname);
        if (!Number.isFinite(dist)) {
          continue;
        }
        if (
          dist < bestLabDist ||
          (dist === bestLabDist && (bestLabHost === undefined || compareStringsLex(node.hostname, bestLabHost) < 0))
        ) {
          bestLabDist = dist;
          bestLabHost = node.hostname;
        }
      }
      stepTargetHost = bestLabHost;
    }

    let rec: DarknetRelayAnchorRecommendation;
    const stepTargetNode = stepTargetHost !== undefined ? simGraph.get(stepTargetHost) : undefined;
    const needsLabTargetRamGuard =
      stepTargetHost !== undefined &&
      stepTargetNode !== undefined &&
      LABYRINTH_HOSTNAMES.has(stepTargetHost) &&
      !(stepTargetNode.maxRam > 0) &&
      !stepTargetNode.hasStasisLink &&
      !stepTargetNode.backdoorInstalled;

    if (needsLabTargetRamGuard && stepTargetHost !== undefined && stepTargetNode !== undefined) {
      simGraph.set(stepTargetHost, { ...stepTargetNode, maxRam: 1 });
      try {
        rec = recommendNextDarknetRelayAnchorInGraph(simGraph, {
          targetHost: stepTargetHost,
          requireAuthenticated,
        });
      } finally {
        simGraph.set(stepTargetHost, stepTargetNode);
      }
    } else {
      rec = recommendNextDarknetRelayAnchorInGraph(simGraph, {
        targetHost: stepTargetHost,
        requireAuthenticated,
      });
    }

    if (!rec.found || rec.hostname === null || rec.parentHostname === null) {
      break;
    }

    const chosen = simGraph.get(rec.hostname);
    if (!chosen) {
      break;
    }

    simGraph.set(rec.hostname, {
      ...chosen,
      hasStasisLink: true,
      backdoorInstalled: true,
      hasAdminRights: true,
    });

    const nextMap = getDarknetRelayCoverageMapInGraph(simGraph);
    const nextDepthMap = computeRelayDepthMapInGraph(simGraph, ipToHost);

    steps.push({
      step,
      hostname: rec.hostname,
      parentHostname: rec.parentHostname,
      resultingRelayDepth: nextDepthMap.get(rec.hostname) ?? rec.resultingRelayDepth,
      requiresAuthentication: !rec.hasAdminRights,
      backboneGain: nextMap.backboneSize - currentMap.backboneSize,
      newlyCoveredStandard: nextMap.coveredStandardServers - currentMap.coveredStandardServers,
      newlyCoveredLabyrinth: nextMap.coveredLabyrinthServers - currentMap.coveredLabyrinthServers,
    });

    currentMap = nextMap;
    currentDepthMap = nextDepthMap;
  }

  const afterTargetRelayHops =
    targetHostname !== null ? resolveRelayHopsForTarget(simGraph, ipToHost, currentDepthMap, targetHostname) : 0;

  return {
    found: steps.length > 0,
    requestedBudget,
    plannedAnchorCount: steps.length,
    beforeBackboneSize: beforeMap.backboneSize,
    afterBackboneSize: currentMap.backboneSize,
    backboneSizeDelta: currentMap.backboneSize - beforeMap.backboneSize,
    beforeCoveredStandardServers: beforeMap.coveredStandardServers,
    afterCoveredStandardServers: currentMap.coveredStandardServers,
    coveredStandardDelta: currentMap.coveredStandardServers - beforeMap.coveredStandardServers,
    beforeCoveredLabyrinthServers: beforeMap.coveredLabyrinthServers,
    afterCoveredLabyrinthServers: currentMap.coveredLabyrinthServers,
    coveredLabyrinthDelta: currentMap.coveredLabyrinthServers - beforeMap.coveredLabyrinthServers,
    beforeMaxRelayDepth: beforeMap.maxRelayDepth,
    afterMaxRelayDepth: currentMap.maxRelayDepth,
    targetHostname,
    beforeTargetRelayHops,
    afterTargetRelayHops,
    steps,
  };
}

export interface DarknetRelayHardeningOptions {
  maxNewAnchors?: number;
  targetBridge?: string;
  requireAdminRights?: boolean;
}

export interface DarknetRelayHardeningStep {
  stepIndex: number;
  hostname: string;
  hasAdminRights: boolean;
  eliminatedBridges: string[];
  introducedBridges: string[];
  projectedCriticalBridgeCount: number;
  projectedBackboneSize: number;
  projectedCoverageCount: number;
}

export interface DarknetRelayHardeningPlan {
  found: boolean;
  alreadyHardened: boolean;
  budget: number;
  targetBridge: string | null;
  targetBridgeEliminated: boolean;
  baselineCriticalBridgeHostnames: string[];
  projectedCriticalBridgeHostnames: string[];
  eliminatedBridgeHostnames: string[];
  introducedBridgeHostnames: string[];
  netBridgesReduced: number;
  baselineBackboneSize: number;
  projectedBackboneSize: number;
  baselineCoverageCount: number;
  projectedCoverageCount: number;
  steps: DarknetRelayHardeningStep[];
}

interface EvaluatedSingleHardeningCandidate {
  hostname: string;
  hasAdminRights: boolean;
  netReduced: number;
  eliminatedCount: number;
  introducedCount: number;
  coverageCount: number;
  backboneSize: number;
}

interface EvaluatedMultiHopHardeningCandidate {
  chain: string[];
  adminCount: number;
  netReduced: number;
  eliminatedCount: number;
  introducedCount: number;
  coverageCount: number;
  backboneSize: number;
}

const MAX_MULTIHOP_HARDENING_CHAINS = 256;

function computeRelayHardeningCoverageCount(graph: ReadonlyMap<string, DarknetTopologyNode>): number {
  const coverage = getDarknetRelayCoverageMapInGraph(graph);
  return coverage.coveredStandardServers + coverage.coveredLabyrinthServers;
}

function isBetterSingleHardeningCandidate(
  candidate: EvaluatedSingleHardeningCandidate,
  best: EvaluatedSingleHardeningCandidate,
): boolean {
  if (candidate.netReduced !== best.netReduced) {
    return candidate.netReduced > best.netReduced;
  }
  if (candidate.eliminatedCount !== best.eliminatedCount) {
    return candidate.eliminatedCount > best.eliminatedCount;
  }
  if (candidate.introducedCount !== best.introducedCount) {
    return candidate.introducedCount < best.introducedCount;
  }
  if (candidate.coverageCount !== best.coverageCount) {
    return candidate.coverageCount > best.coverageCount;
  }
  if (candidate.backboneSize !== best.backboneSize) {
    return candidate.backboneSize > best.backboneSize;
  }
  if (candidate.hasAdminRights !== best.hasAdminRights) {
    return candidate.hasAdminRights;
  }
  return compareStringsLex(candidate.hostname, best.hostname) < 0;
}

function isBetterMultiHopHardeningCandidate(
  candidate: EvaluatedMultiHopHardeningCandidate,
  best: EvaluatedMultiHopHardeningCandidate,
): boolean {
  if (candidate.chain.length !== best.chain.length) {
    return candidate.chain.length < best.chain.length;
  }
  if (candidate.netReduced !== best.netReduced) {
    return candidate.netReduced > best.netReduced;
  }
  if (candidate.eliminatedCount !== best.eliminatedCount) {
    return candidate.eliminatedCount > best.eliminatedCount;
  }
  if (candidate.introducedCount !== best.introducedCount) {
    return candidate.introducedCount < best.introducedCount;
  }
  if (candidate.coverageCount !== best.coverageCount) {
    return candidate.coverageCount > best.coverageCount;
  }
  if (candidate.backboneSize !== best.backboneSize) {
    return candidate.backboneSize > best.backboneSize;
  }
  if (candidate.adminCount !== best.adminCount) {
    return candidate.adminCount > best.adminCount;
  }
  return comparePathsLex(candidate.chain, best.chain) < 0;
}

function findShortestMultiHopBypassChainsForBridge(
  workingGraph: Map<string, DarknetTopologyNode>,
  ipToHost: ReadonlyMap<string, string>,
  bridgeHost: string,
  currentBackboneSet: ReadonlySet<string>,
  eligibleSet: ReadonlySet<string>,
  maxDepth: number,
): string[][] {
  const bridgeNode = workingGraph.get(bridgeHost);
  if (!bridgeNode || maxDepth < 2) {
    return [];
  }

  let upstreamDepthMap: Map<string, number>;
  workingGraph.set(bridgeHost, { ...bridgeNode, hasStasisLink: false, backdoorInstalled: false });
  try {
    upstreamDepthMap = computeRelayDepthMapInGraph(workingGraph, ipToHost);
  } finally {
    workingGraph.set(bridgeHost, bridgeNode);
  }

  const upstream = new Set<string>(upstreamDepthMap.keys());
  if (workingGraph.has(SpecialServers.DarkWeb)) {
    upstream.add(SpecialServers.DarkWeb);
  }

  const downstream = new Set<string>();
  for (const host of currentBackboneSet) {
    if (host !== bridgeHost && !upstream.has(host)) {
      downstream.add(host);
    }
  }
  if (downstream.size === 0 || upstream.size === 0) {
    return [];
  }

  const distByHost = new Map<string, number>();
  const parentsByHost = new Map<string, string[]>();
  const terminalPrevSet = new Set<string>();
  let frontier = [...upstream].sort(compareStringsLex);
  let kMinFound: number | null = null;

  for (let depth = 0; depth <= maxDepth && frontier.length > 0 && kMinFound === null; depth++) {
    const nextFrontierSet = new Set<string>();
    for (const currHost of frontier) {
      const currNode = workingGraph.get(currHost);
      if (!currNode) {
        continue;
      }
      const resolvedNeighbors = new Set<string>();
      for (const rawNeighbor of currNode.serversOnNetwork) {
        const nextNode = resolveNode(workingGraph, ipToHost, rawNeighbor);
        if (nextNode && nextNode.hostname !== currHost) {
          resolvedNeighbors.add(nextNode.hostname);
        }
      }
      const sortedNeighbors = [...resolvedNeighbors].sort(compareStringsLex);

      for (const nextHost of sortedNeighbors) {
        if (depth >= 2 && downstream.has(nextHost)) {
          kMinFound = depth;
          terminalPrevSet.add(currHost);
          continue;
        }
        if (depth < maxDepth && kMinFound === null && eligibleSet.has(nextHost)) {
          const nextDepth = depth + 1;
          const prevDist = distByHost.get(nextHost);
          if (prevDist === undefined) {
            distByHost.set(nextHost, nextDepth);
            parentsByHost.set(nextHost, [currHost]);
            nextFrontierSet.add(nextHost);
          } else if (prevDist === nextDepth) {
            const parents = parentsByHost.get(nextHost);
            if (parents) {
              parents.push(currHost);
            }
          }
        }
      }
    }
    if (kMinFound !== null) {
      break;
    }
    frontier = [...nextFrontierSet].sort(compareStringsLex);
  }

  if (kMinFound === null || terminalPrevSet.size === 0) {
    return [];
  }

  const chains: string[][] = [];
  const reversedAcc: string[] = [];

  const collectChains = (host: string, remDist: number): void => {
    if (chains.length >= MAX_MULTIHOP_HARDENING_CHAINS) {
      return;
    }
    reversedAcc.push(host);
    if (remDist === 1) {
      chains.push([...reversedAcc].reverse());
    } else {
      const parents = parentsByHost.get(host);
      if (parents) {
        for (const parent of parents) {
          if (chains.length >= MAX_MULTIHOP_HARDENING_CHAINS) {
            break;
          }
          collectChains(parent, remDist - 1);
        }
      }
    }
    reversedAcc.pop();
  };

  for (const endHost of [...terminalPrevSet].sort(compareStringsLex)) {
    if (chains.length >= MAX_MULTIHOP_HARDENING_CHAINS) {
      break;
    }
    collectChains(endHost, kMinFound);
  }

  return chains;
}

export function planDarknetRelayHardeningInGraph(
  nodesByHost: ReadonlyMap<string, DarknetTopologyNode>,
  options: DarknetRelayHardeningOptions = {},
): DarknetRelayHardeningPlan {
  const rawBudget = options.maxNewAnchors ?? 1;
  const budget = !Number.isFinite(rawBudget) || rawBudget < 0 ? 0 : Math.floor(rawBudget);
  const requireAdminRights = options.requireAdminRights === true;

  const effectiveGraph = sanitizeRelayGraph(nodesByHost);
  const ipToHost = buildIpToHostMap(effectiveGraph);
  const baseAnalysis = analyzeDarknetRelayBackboneInGraph(effectiveGraph);
  const baseBridges = [...baseAnalysis.criticalBridgeHostnames];
  const baseBridgeSet = new Set<string>(baseBridges);
  const baselineCoverageCount = computeRelayHardeningCoverageCount(effectiveGraph);

  let resolvedTargetBridge: string | null = null;
  if (options.targetBridge !== undefined && options.targetBridge.length > 0) {
    const resolvedNode = resolveNode(effectiveGraph, ipToHost, options.targetBridge);
    if (resolvedNode && resolvedNode.isDarknet) {
      resolvedTargetBridge = resolvedNode.hostname;
    }
  }

  const makeEarlyPlan = (alreadyHardened: boolean): DarknetRelayHardeningPlan => ({
    found: false,
    alreadyHardened,
    budget,
    targetBridge: resolvedTargetBridge,
    targetBridgeEliminated: false,
    baselineCriticalBridgeHostnames: [...baseBridges],
    projectedCriticalBridgeHostnames: [...baseBridges],
    eliminatedBridgeHostnames: [],
    introducedBridgeHostnames: [],
    netBridgesReduced: 0,
    baselineBackboneSize: baseAnalysis.backboneSize,
    projectedBackboneSize: baseAnalysis.backboneSize,
    baselineCoverageCount,
    projectedCoverageCount: baselineCoverageCount,
    steps: [],
  });

  if (baseBridges.length === 0) {
    return makeEarlyPlan(true);
  }
  if (
    options.targetBridge !== undefined &&
    (resolvedTargetBridge === null || !baseBridgeSet.has(resolvedTargetBridge))
  ) {
    return makeEarlyPlan(false);
  }
  if (budget <= 0) {
    return makeEarlyPlan(false);
  }

  const workingGraph = new Map<string, DarknetTopologyNode>(effectiveGraph);
  let currentAnalysis = baseAnalysis;
  let currentBridges = [...baseBridges];
  let currentBridgeSet = new Set<string>(currentBridges);
  let currentBackboneSet = new Set<string>(currentAnalysis.nodes.map((n) => n.hostname));
  let currentCoverageCount = baselineCoverageCount;
  let remainingBudget = budget;
  const steps: DarknetRelayHardeningStep[] = [];

  const applyAnchorStep = (hostname: string): void => {
    const origNode = workingGraph.get(hostname);
    if (!origNode) {
      return;
    }
    const prevBridges = currentBridges;
    const prevBridgeSet = currentBridgeSet;
    const origHasAdminRights = origNode.hasAdminRights;

    workingGraph.set(hostname, {
      ...origNode,
      hasAdminRights: true,
      hasStasisLink: true,
      backdoorInstalled: true,
    });

    const nextAnalysis = analyzeDarknetRelayBackboneInGraph(workingGraph);
    const nextBridges = [...nextAnalysis.criticalBridgeHostnames];
    const nextBridgeSet = new Set<string>(nextBridges);
    const nextCoverageCount = computeRelayHardeningCoverageCount(workingGraph);

    const eliminatedBridges = prevBridges.filter((h) => !nextBridgeSet.has(h)).sort(compareStringsLex);
    const introducedBridges = nextBridges.filter((h) => !prevBridgeSet.has(h)).sort(compareStringsLex);

    steps.push({
      stepIndex: steps.length + 1,
      hostname,
      hasAdminRights: origHasAdminRights,
      eliminatedBridges,
      introducedBridges,
      projectedCriticalBridgeCount: nextBridges.length,
      projectedBackboneSize: nextAnalysis.backboneSize,
      projectedCoverageCount: nextCoverageCount,
    });

    currentAnalysis = nextAnalysis;
    currentBridges = nextBridges;
    currentBridgeSet = nextBridgeSet;
    currentBackboneSet = new Set<string>(nextAnalysis.nodes.map((n) => n.hostname));
    currentCoverageCount = nextCoverageCount;
    remainingBudget--;
  };

  while (remainingBudget > 0 && currentBridges.length > 0) {
    if (resolvedTargetBridge !== null && !currentBridgeSet.has(resolvedTargetBridge)) {
      break;
    }

    const eligibleNodes: DarknetTopologyNode[] = [];
    for (const node of workingGraph.values()) {
      if (
        isStandardActiveDarknetGridNode(node) &&
        !isRelayAnchor(node) &&
        !currentBackboneSet.has(node.hostname) &&
        (!requireAdminRights || node.hasAdminRights)
      ) {
        eligibleNodes.push(node);
      }
    }
    if (eligibleNodes.length === 0) {
      break;
    }
    eligibleNodes.sort((a, b) => compareStringsLex(a.hostname, b.hostname));

    // Phase A: Exhaustive 1-anchor bypass
    let bestSingle: EvaluatedSingleHardeningCandidate | null = null;
    for (const cand of eligibleNodes) {
      workingGraph.set(cand.hostname, {
        ...cand,
        hasAdminRights: true,
        hasStasisLink: true,
        backdoorInstalled: true,
      });
      try {
        const simAnalysis = analyzeDarknetRelayBackboneInGraph(workingGraph);
        const simBridges = simAnalysis.criticalBridgeHostnames;
        const netReduced = currentBridges.length - simBridges.length;
        if (netReduced <= 0) {
          continue;
        }
        const simBridgeSet = new Set<string>(simBridges);
        if (resolvedTargetBridge !== null && simBridgeSet.has(resolvedTargetBridge)) {
          continue;
        }
        let eliminatedCount = 0;
        for (const h of currentBridges) {
          if (!simBridgeSet.has(h)) {
            eliminatedCount++;
          }
        }
        let introducedCount = 0;
        for (const h of simBridges) {
          if (!currentBridgeSet.has(h)) {
            introducedCount++;
          }
        }
        const simCoverageCount = computeRelayHardeningCoverageCount(workingGraph);
        const evaluated: EvaluatedSingleHardeningCandidate = {
          hostname: cand.hostname,
          hasAdminRights: cand.hasAdminRights,
          netReduced,
          eliminatedCount,
          introducedCount,
          coverageCount: simCoverageCount,
          backboneSize: simAnalysis.backboneSize,
        };
        if (bestSingle === null || isBetterSingleHardeningCandidate(evaluated, bestSingle)) {
          bestSingle = evaluated;
        }
      } finally {
        workingGraph.set(cand.hostname, cand);
      }
    }

    if (bestSingle !== null) {
      applyAnchorStep(bestSingle.hostname);
      continue;
    }

    // Phase B: Multi-hop bypass detour (only when Phase A found none and remainingBudget >= 2)
    if (remainingBudget < 2) {
      break;
    }

    const eligibleSet = new Set<string>(eligibleNodes.map((n) => n.hostname));
    const maxSearchDepth = Math.min(remainingBudget, workingGraph.size);
    const bridgesToInspect =
      resolvedTargetBridge !== null ? [resolvedTargetBridge] : [...currentBridges].sort(compareStringsLex);
    const seenChains = new Set<string>();
    let bestMulti: EvaluatedMultiHopHardeningCandidate | null = null;

    for (const bridgeHost of bridgesToInspect) {
      const candidateChains = findShortestMultiHopBypassChainsForBridge(
        workingGraph,
        ipToHost,
        bridgeHost,
        currentBackboneSet,
        eligibleSet,
        maxSearchDepth,
      );
      for (const chain of candidateChains) {
        const key = chain.join("\0");
        if (seenChains.has(key)) {
          continue;
        }
        seenChains.add(key);

        const savedOriginals: Array<[string, DarknetTopologyNode]> = [];
        let adminCount = 0;
        for (const hopHost of chain) {
          const orig = workingGraph.get(hopHost);
          if (!orig) {
            continue;
          }
          savedOriginals.push([hopHost, orig]);
          if (orig.hasAdminRights) {
            adminCount++;
          }
          workingGraph.set(hopHost, {
            ...orig,
            hasAdminRights: true,
            hasStasisLink: true,
            backdoorInstalled: true,
          });
        }
        try {
          if (savedOriginals.length !== chain.length) {
            continue;
          }
          const simAnalysis = analyzeDarknetRelayBackboneInGraph(workingGraph);
          const simBridges = simAnalysis.criticalBridgeHostnames;
          const netReduced = currentBridges.length - simBridges.length;
          if (netReduced <= 0) {
            continue;
          }
          const simBridgeSet = new Set<string>(simBridges);
          if (resolvedTargetBridge !== null && simBridgeSet.has(resolvedTargetBridge)) {
            continue;
          }
          let eliminatedCount = 0;
          for (const h of currentBridges) {
            if (!simBridgeSet.has(h)) {
              eliminatedCount++;
            }
          }
          let introducedCount = 0;
          for (const h of simBridges) {
            if (!currentBridgeSet.has(h)) {
              introducedCount++;
            }
          }
          const simCoverageCount = computeRelayHardeningCoverageCount(workingGraph);
          const evaluated: EvaluatedMultiHopHardeningCandidate = {
            chain,
            adminCount,
            netReduced,
            eliminatedCount,
            introducedCount,
            coverageCount: simCoverageCount,
            backboneSize: simAnalysis.backboneSize,
          };
          if (bestMulti === null || isBetterMultiHopHardeningCandidate(evaluated, bestMulti)) {
            bestMulti = evaluated;
          }
        } finally {
          for (const [hopHost, orig] of savedOriginals) {
            workingGraph.set(hopHost, orig);
          }
        }
      }
    }

    if (bestMulti === null) {
      break;
    }

    for (const hopHost of bestMulti.chain) {
      applyAnchorStep(hopHost);
    }
  }

  const projectedBridges = [...currentBridges];
  const projectedBridgeSet = new Set<string>(projectedBridges);
  const eliminatedBridgeHostnames = baseBridges.filter((h) => !projectedBridgeSet.has(h)).sort(compareStringsLex);
  const introducedBridgeHostnames = projectedBridges.filter((h) => !baseBridgeSet.has(h)).sort(compareStringsLex);
  const targetBridgeEliminated =
    resolvedTargetBridge !== null &&
    baseBridgeSet.has(resolvedTargetBridge) &&
    !projectedBridgeSet.has(resolvedTargetBridge);

  return {
    found: steps.length > 0,
    alreadyHardened: false,
    budget,
    targetBridge: resolvedTargetBridge,
    targetBridgeEliminated,
    baselineCriticalBridgeHostnames: [...baseBridges],
    projectedCriticalBridgeHostnames: projectedBridges,
    eliminatedBridgeHostnames,
    introducedBridgeHostnames,
    netBridgesReduced: baseBridges.length - projectedBridges.length,
    baselineBackboneSize: baseAnalysis.backboneSize,
    projectedBackboneSize: currentAnalysis.backboneSize,
    baselineCoverageCount,
    projectedCoverageCount: currentCoverageCount,
    steps,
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

const DARKNET_RELAY_GAMEPLAY_FLAGS: readonly DarknetFeatureFlag[] = [
  "darknetSignalRelay",
  "darknetRelayCacheBoost",
  "darknetRelayPhishingBoost",
  "darknetRelayRamReallocBoost",
  "darknetRelayMigrationBoost",
  "darknetRelayStockPromoBoost",
  "darknetRelayStasisAccel",
  "darknetRelayHeartbleedBoost",
  "darknetRelayStormShield",
  "darknetRelayLabyrinthBoost",
  "darknetRelayAuthBonus",
];

export function hasAnyDarknetRelayGameplayFlagEnabled(): boolean {
  for (const flag of DARKNET_RELAY_GAMEPLAY_FLAGS) {
    if (isDarknetFlagEnabled(flag)) {
      return true;
    }
  }
  return false;
}

export type DarknetRelayBreakdownCategory = "Auth & Defense" | "Yield & Actions" | "Topology & Recon";

export type DarknetRelayBreakdownNodeRole = "anchor" | "covered" | "uncovered" | "labyrinth" | "frozen" | "darkweb";

export interface DarknetRelayBreakdownOptions {
  netWidth?: number;
}

export interface DarknetRelayBreakdownPillarRow {
  id: string;
  flag: DarknetFeatureFlag;
  label: string;
  category: DarknetRelayBreakdownCategory;
  enabled: boolean;
  coveredNodeCount: number;
  maxLiveSummary: string;
  hardCapSummary: string;
}

export interface DarknetRelayBreakdownAuthStack {
  backdoorBaseDebuff: number;
  backdoorEffectiveDebuff: number;
  signalRelayAuthMult: number;
  netAuthTimeMult: number;
}

export interface DarknetRelayBreakdownEffectRow {
  pillarId: string;
  label: string;
  summary: string;
  hardCap: string;
}

export interface DarknetRelayBreakdownExemptionRow {
  pillarId: string;
  label: string;
  reason: string;
}

export interface DarknetRelayBreakdownNodeDetail {
  hostname: string;
  role: DarknetRelayBreakdownNodeRole;
  hasAdminRights: boolean;
  relayHops: number;
  adjacentAnchorHostnames: string[];
  authTimeStack: DarknetRelayBreakdownAuthStack;
  activeEffects: DarknetRelayBreakdownEffectRow[];
  exemptions: DarknetRelayBreakdownExemptionRow[];
}

export interface DarknetRelayBreakdownNetworkSummary {
  backboneSize: number;
  maxRelayDepth: number;
  criticalBridgeCount: number;
  criticalBridgeHostnames: string[];
  timeoutBaseChance: number;
  timeoutEffectiveChance: number;
  timeoutReductionMult: number;
  backdoorSurplus: number;
  backdoorBaseDebuff: number;
  backdoorEffectiveDebuff: number;
  backdoorReliefMult: number;
}

export interface DarknetRelayBreakdownSnapshot {
  network: DarknetRelayBreakdownNetworkSummary;
  pillars: DarknetRelayBreakdownPillarRow[];
  selectableHostnames: string[];
  selectedNode: DarknetRelayBreakdownNodeDetail | null;
}

interface RelayBreakdownPillarSpec {
  readonly id: string;
  readonly flag: DarknetFeatureFlag;
  readonly label: string;
  readonly category: DarknetRelayBreakdownCategory;
  readonly hardCapSummary: string;
  readonly isEligible: (node: DarknetTopologyNode) => boolean;
  readonly getStructuralExemption: (node: DarknetTopologyNode) => string | null;
  readonly formatAtHops: (hops: number) => string;
}

function getStandardGridExemption(node: DarknetTopologyNode): string | null {
  if (node.hostname === SpecialServers.DarkWeb) {
    return "DarkWeb hub";
  }
  if (LABYRINTH_HOSTNAMES.has(node.hostname)) {
    return "Grid-only (exempt on Labyrinth)";
  }
  if (!(node.maxRam > 0)) {
    return "Frozen (0 GB RAM)";
  }
  if (node.depth < 0) {
    return "Grid-only (exempt on Labyrinth)";
  }
  return null;
}

function getRunnableExemption(node: DarknetTopologyNode): string | null {
  if (node.hostname === SpecialServers.DarkWeb) {
    return "DarkWeb hub";
  }
  if (!(node.maxRam > 0)) {
    return "Frozen (0 GB RAM)";
  }
  return null;
}

function getMovableExemption(node: DarknetTopologyNode): string | null {
  const gridExemption = getStandardGridExemption(node);
  if (gridExemption !== null) {
    return gridExemption;
  }
  if (node.isStationary || node.hasStasisLink) {
    return "Stationary or Stasis-linked";
  }
  return null;
}

function getStormShieldExemption(node: DarknetTopologyNode): string | null {
  const movableExemption = getMovableExemption(node);
  if (movableExemption !== null) {
    return movableExemption;
  }
  if (!node.hasAdminRights) {
    return "Unauthenticated";
  }
  return null;
}

function computeRelaySaturation(hops: number): number {
  return hops > 0 ? 1 - 1 / (1 + 0.35 * hops) : 0;
}

const RELAY_BREAKDOWN_PILLAR_SPECS: readonly RelayBreakdownPillarSpec[] = [
  {
    id: "signalRelay",
    flag: "darknetSignalRelay",
    label: "Signal Relay",
    category: "Auth & Defense",
    hardCapSummary: "-25.0% auth / -40.0% timeout",
    isEligible: () => true,
    getStructuralExemption: () => null,
    formatAtHops: (hops) => {
      const mult = Math.max(0.75, 1 - 0.25 * computeRelaySaturation(hops));
      return `-${Math.min(25, Math.max(0, (1 - mult) * 100)).toFixed(1)}% auth time`;
    },
  },
  {
    id: "authBonus",
    flag: "darknetRelayAuthBonus",
    label: "Breach Synergy",
    category: "Auth & Defense",
    hardCapSummary: "+35.0% XP / +50.0% cache / -50.0% debuff",
    isEligible: (node) => isStandardActiveDarknetGridNode(node),
    getStructuralExemption: getStandardGridExemption,
    formatAtHops: (hops) => {
      const sat = computeRelaySaturation(hops);
      const xpMult = Math.min(1.35, 1 + 0.35 * sat);
      const cacheMult = Math.min(1.5, 1 + 0.5 * sat);
      return `+${Math.min(35, Math.max(0, (xpMult - 1) * 100)).toFixed(1)}% XP, +${Math.min(
        50,
        Math.max(0, (cacheMult - 1) * 100),
      ).toFixed(1)}% cache`;
    },
  },
  {
    id: "stormShield",
    flag: "darknetRelayStormShield",
    label: "Storm Shield",
    category: "Auth & Defense",
    hardCapSummary: "<75.0% resist",
    isEligible: (node) => isStormShieldRelayTarget(node),
    getStructuralExemption: getStormShieldExemption,
    formatAtHops: (hops) => {
      const chance = Math.min(0.75, Math.max(0, 0.75 * computeRelaySaturation(hops)));
      return `${Math.min(75, Math.max(0, chance * 100)).toFixed(1)}% resist`;
    },
  },
  {
    id: "cacheBoost",
    flag: "darknetRelayCacheBoost",
    label: "Cache Resonance",
    category: "Yield & Actions",
    hardCapSummary: "+50.0% payout",
    isEligible: () => true,
    getStructuralExemption: () => null,
    formatAtHops: (hops) => {
      const mult = Math.min(1.5, 1 + 0.5 * computeRelaySaturation(hops));
      return `+${Math.min(50, Math.max(0, (mult - 1) * 100)).toFixed(1)}% payout`;
    },
  },
  {
    id: "phishingBoost",
    flag: "darknetRelayPhishingBoost",
    label: "Phishing Synergy",
    category: "Yield & Actions",
    hardCapSummary: "-20.0% time / +35.0% yield",
    isEligible: () => true,
    getStructuralExemption: () => null,
    formatAtHops: (hops) => {
      const sat = computeRelaySaturation(hops);
      const speedMult = Math.max(0.8, 1 - 0.2 * sat);
      const yieldMult = Math.min(1.35, 1 + 0.35 * sat);
      return `-${Math.min(20, Math.max(0, (1 - speedMult) * 100)).toFixed(1)}% time, +${Math.min(
        35,
        Math.max(0, (yieldMult - 1) * 100),
      ).toFixed(1)}% yield`;
    },
  },
  {
    id: "ramReallocBoost",
    flag: "darknetRelayRamReallocBoost",
    label: "RAM Liberation",
    category: "Yield & Actions",
    hardCapSummary: "-20.0% time / +40.0% RAM",
    isEligible: () => true,
    getStructuralExemption: () => null,
    formatAtHops: (hops) => {
      const sat = computeRelaySaturation(hops);
      const speedMult = Math.max(0.8, 1 - 0.2 * sat);
      const libMult = Math.min(1.4, 1 + 0.4 * sat);
      return `-${Math.min(20, Math.max(0, (1 - speedMult) * 100)).toFixed(1)}% time, +${Math.min(
        40,
        Math.max(0, (libMult - 1) * 100),
      ).toFixed(1)}% RAM`;
    },
  },
  {
    id: "stockPromoBoost",
    flag: "darknetRelayStockPromoBoost",
    label: "Stock Propaganda",
    category: "Yield & Actions",
    hardCapSummary: "-20.0% time / +45.0% promo",
    isEligible: (node) => isRunnableDarknetTarget(node),
    getStructuralExemption: getRunnableExemption,
    formatAtHops: (hops) => {
      const sat = computeRelaySaturation(hops);
      const speedMult = Math.max(0.8, 1 - 0.2 * sat);
      const promoMult = Math.min(1.45, 1 + 0.45 * sat);
      return `-${Math.min(20, Math.max(0, (1 - speedMult) * 100)).toFixed(1)}% time, +${Math.min(
        45,
        Math.max(0, (promoMult - 1) * 100),
      ).toFixed(1)}% promo`;
    },
  },
  {
    id: "migrationBoost",
    flag: "darknetRelayMigrationBoost",
    label: "Migration Surge",
    category: "Topology & Recon",
    hardCapSummary: "-20.0% time / +50.0% charge",
    isEligible: (node) => isMovableDarknetTarget(node),
    getStructuralExemption: getMovableExemption,
    formatAtHops: (hops) => {
      const sat = computeRelaySaturation(hops);
      const speedMult = Math.max(0.8, 1 - 0.2 * sat);
      const chargeMult = Math.min(1.5, 1 + 0.5 * sat);
      return `-${Math.min(20, Math.max(0, (1 - speedMult) * 100)).toFixed(1)}% time, +${Math.min(
        50,
        Math.max(0, (chargeMult - 1) * 100),
      ).toFixed(1)}% charge`;
    },
  },
  {
    id: "stasisAccel",
    flag: "darknetRelayStasisAccel",
    label: "Stasis Sync",
    category: "Topology & Recon",
    hardCapSummary: "-35.0% stasis time",
    isEligible: (node) => isRunnableDarknetTarget(node),
    getStructuralExemption: getRunnableExemption,
    formatAtHops: (hops) => {
      const speedMult = Math.max(0.65, 1 - 0.35 * computeRelaySaturation(hops));
      return `-${Math.min(35, Math.max(0, (1 - speedMult) * 100)).toFixed(1)}% stasis time`;
    },
  },
  {
    id: "heartbleedBoost",
    flag: "darknetRelayHeartbleedBoost",
    label: "Heartbleed Synergy",
    category: "Topology & Recon",
    hardCapSummary: "-25.0% time / +2 logs",
    isEligible: (node) => isStandardActiveDarknetGridNode(node),
    getStructuralExemption: getStandardGridExemption,
    formatAtHops: (hops) => {
      const speedMult = Math.max(0.75, 1 - 0.25 * computeRelaySaturation(hops));
      const bonusLogs = hops >= 3 ? 2 : 1;
      const logWord = bonusLogs === 1 ? "log" : "logs";
      return `-${Math.min(25, Math.max(0, (1 - speedMult) * 100)).toFixed(1)}% time, +${bonusLogs} ${logWord}`;
    },
  },
  {
    id: "labyrinthBoost",
    flag: "darknetRelayLabyrinthBoost",
    label: "Labyrinth Resonance",
    category: "Topology & Recon",
    hardCapSummary: "-30.0% recon / +2 radar",
    isEligible: (node) => isLabyrinthRelayTarget(node),
    getStructuralExemption: (node) => (isLabyrinthRelayTarget(node) ? null : "Labyrinth-only"),
    formatAtHops: (hops) => {
      const speedMult = Math.max(0.7, 1 - 0.3 * computeRelaySaturation(hops));
      const bonusRadar = hops >= 3 ? 2 : 1;
      return `-${Math.min(30, Math.max(0, (1 - speedMult) * 100)).toFixed(1)}% recon, +${bonusRadar} radar`;
    },
  },
];

export function buildDarknetRelayBreakdownInGraph(
  nodesByHost: ReadonlyMap<string, DarknetTopologyNode>,
  selectedHost?: string,
  options: DarknetRelayBreakdownOptions = {},
): DarknetRelayBreakdownSnapshot {
  const effectiveGraph = sanitizeRelayGraph(nodesByHost);
  const ipToHost = buildIpToHostMap(effectiveGraph);
  const backboneAnalysis = analyzeDarknetRelayBackboneInGraph(effectiveGraph);
  const relayDepthByHost = new Map<string, number>();
  for (const bNode of backboneAnalysis.nodes) {
    relayDepthByHost.set(bNode.hostname, bNode.relayDepth);
  }

  const backboneSize = backboneAnalysis.backboneSize;
  const maxRelayDepth = backboneAnalysis.maxRelayDepth;
  const criticalBridgeHostnames = [...backboneAnalysis.criticalBridgeHostnames];
  const criticalBridgeCount = criticalBridgeHostnames.length;

  const netWidth =
    options.netWidth !== undefined && Number.isFinite(options.netWidth) && options.netWidth > 0 ? options.netWidth : 8;

  const enabledByIndex = RELAY_BREAKDOWN_PILLAR_SPECS.map((spec) => isDarknetFlagEnabled(spec.flag));
  const coveredCountByIndex = new Array<number>(RELAY_BREAKDOWN_PILLAR_SPECS.length).fill(0);
  const maxHopsByIndex = new Array<number>(RELAY_BREAKDOWN_PILLAR_SPECS.length).fill(0);

  let backdooredMovableCount = 0;
  let authedMovableCount = 0;
  let frozenCount = 0;
  let hasDarkweb = false;

  const nonDarkwebSelectable: Array<{ hostname: string; sortHops: number }> = [];

  for (const node of effectiveGraph.values()) {
    if (!node.isDarknet) {
      continue;
    }

    if (!node.maxRam) {
      frozenCount++;
    }

    const isDarkweb = node.hostname === SpecialServers.DarkWeb;
    if (isDarkweb) {
      hasDarkweb = true;
      continue;
    }

    if (!node.isStationary && !node.hasStasisLink) {
      if (node.backdoorInstalled) {
        backdooredMovableCount++;
      }
      if (node.hasAdminRights) {
        authedMovableCount++;
      }
    }

    const nodeHops = resolveRelayHopsForTarget(effectiveGraph, ipToHost, relayDepthByHost, node.hostname);
    const isLab = LABYRINTH_HOSTNAMES.has(node.hostname);
    const isFrozen = !isLab && !(node.maxRam > 0);
    nonDarkwebSelectable.push({
      hostname: node.hostname,
      sortHops: isFrozen ? 0 : nodeHops,
    });

    if (nodeHops > 0) {
      for (let i = 0; i < RELAY_BREAKDOWN_PILLAR_SPECS.length; i++) {
        if (!enabledByIndex[i]) {
          continue;
        }
        if (RELAY_BREAKDOWN_PILLAR_SPECS[i].isEligible(node)) {
          coveredCountByIndex[i]++;
          if (nodeHops > maxHopsByIndex[i]) {
            maxHopsByIndex[i] = nodeHops;
          }
        }
      }
    }
  }

  const signalEnabled = enabledByIndex[0];
  const authBonusEnabled = enabledByIndex[1];

  const serversAddingToInstability = frozenCount + Math.max(backdooredMovableCount - 2, 0);
  const timeoutBaseChance = Math.min(0.5, Math.max(0, serversAddingToInstability * 0.03));
  const timeoutReductionMult =
    signalEnabled && backboneSize > 0 ? Math.max(0.6, 1 - 0.4 * computeRelaySaturation(backboneSize)) : 1;
  const timeoutEffectiveChance = signalEnabled
    ? Math.min(0.5, Math.max(0, timeoutBaseChance * timeoutReductionMult))
    : timeoutBaseChance;

  const safeBackdoors = Math.max(authedMovableCount / (netWidth * 3), 2);
  const backdoorSurplus = Math.max(0, backdooredMovableCount - safeBackdoors);
  const rawBaseDebuff = 1.07 ** backdoorSurplus;
  const backdoorBaseDebuff = Number.isFinite(rawBaseDebuff) && rawBaseDebuff >= 1 ? rawBaseDebuff : Number.MAX_VALUE;
  const backdoorReliefMult =
    authBonusEnabled && backboneSize > 0 ? Math.max(0.5, 1 - 0.5 * computeRelaySaturation(backboneSize)) : 1;
  let backdoorEffectiveDebuff = backdoorBaseDebuff;
  if (
    backdoorSurplus > 0 &&
    authBonusEnabled &&
    backboneSize > 0 &&
    Number.isFinite(backdoorReliefMult) &&
    backdoorReliefMult > 0 &&
    backdoorReliefMult < 1
  ) {
    const relieved = 1.07 ** (backdoorSurplus * backdoorReliefMult);
    if (Number.isFinite(relieved) && relieved >= 1 && relieved <= backdoorBaseDebuff) {
      backdoorEffectiveDebuff = relieved;
    }
  }

  const pillars: DarknetRelayBreakdownPillarRow[] = RELAY_BREAKDOWN_PILLAR_SPECS.map((spec, idx) => {
    const enabled = enabledByIndex[idx];
    const coveredNodeCount = enabled ? coveredCountByIndex[idx] : 0;
    const maxHops = enabled ? maxHopsByIndex[idx] : 0;
    return {
      id: spec.id,
      flag: spec.flag,
      label: spec.label,
      category: spec.category,
      enabled,
      coveredNodeCount,
      maxLiveSummary: enabled && maxHops > 0 ? spec.formatAtHops(maxHops) : "None",
      hardCapSummary: spec.hardCapSummary,
    };
  });

  nonDarkwebSelectable.sort((a, b) => b.sortHops - a.sortHops || compareStringsLex(a.hostname, b.hostname));
  const selectableHostnames = nonDarkwebSelectable.map((entry) => entry.hostname);
  if (hasDarkweb) {
    selectableHostnames.push(SpecialServers.DarkWeb);
  }

  let targetNode: DarknetTopologyNode | undefined;
  if (selectedHost !== undefined && selectedHost.length > 0) {
    const resolved = resolveNode(effectiveGraph, ipToHost, selectedHost);
    if (resolved && resolved.isDarknet) {
      targetNode = resolved;
    }
  }
  if (!targetNode && selectableHostnames.length > 0) {
    targetNode = effectiveGraph.get(selectableHostnames[0]);
  }

  let selectedNode: DarknetRelayBreakdownNodeDetail | null = null;
  if (targetNode) {
    const targetHops = resolveRelayHopsForTarget(effectiveGraph, ipToHost, relayDepthByHost, targetNode.hostname);
    const isDarkweb = targetNode.hostname === SpecialServers.DarkWeb;
    const isLab = LABYRINTH_HOSTNAMES.has(targetNode.hostname);
    const isFrozen = !isDarkweb && !isLab && !(targetNode.maxRam > 0);

    let role: DarknetRelayBreakdownNodeRole;
    if (isDarkweb) {
      role = "darkweb";
    } else if (isLab) {
      role = "labyrinth";
    } else if (isFrozen) {
      role = "frozen";
    } else if (relayDepthByHost.has(targetNode.hostname)) {
      role = "anchor";
    } else if (targetHops > 0) {
      role = "covered";
    } else {
      role = "uncovered";
    }

    const adjacentAnchors = new Set<string>();
    for (const rawNeighbor of targetNode.serversOnNetwork) {
      const neighbor = resolveNode(effectiveGraph, ipToHost, rawNeighbor);
      if (!neighbor || neighbor.hostname === targetNode.hostname || !relayDepthByHost.has(neighbor.hostname)) {
        continue;
      }
      adjacentAnchors.add(neighbor.hostname);
    }
    const adjacentAnchorHostnames = [...adjacentAnchors].sort(compareStringsLex);

    const signalRelayAuthMult =
      signalEnabled && targetHops > 0 ? Math.max(0.75, 1 - 0.25 * computeRelaySaturation(targetHops)) : 1;
    const rawNetAuthMult = backdoorEffectiveDebuff * signalRelayAuthMult;
    const netAuthTimeMult =
      Number.isFinite(rawNetAuthMult) && rawNetAuthMult > 0 ? rawNetAuthMult : backdoorEffectiveDebuff;

    const activeEffects: DarknetRelayBreakdownEffectRow[] = [];
    const exemptions: DarknetRelayBreakdownExemptionRow[] = [];

    for (let i = 0; i < RELAY_BREAKDOWN_PILLAR_SPECS.length; i++) {
      if (!enabledByIndex[i]) {
        continue;
      }
      const spec = RELAY_BREAKDOWN_PILLAR_SPECS[i];
      const structuralExemption = spec.getStructuralExemption(targetNode);
      if (structuralExemption !== null) {
        exemptions.push({
          pillarId: spec.id,
          label: spec.label,
          reason: structuralExemption,
        });
      } else if (targetHops <= 0) {
        exemptions.push({
          pillarId: spec.id,
          label: spec.label,
          reason: "Out of relay range",
        });
      } else {
        activeEffects.push({
          pillarId: spec.id,
          label: spec.label,
          summary: spec.formatAtHops(targetHops),
          hardCap: spec.hardCapSummary,
        });
      }
    }

    selectedNode = {
      hostname: targetNode.hostname,
      role,
      hasAdminRights: targetNode.hasAdminRights,
      relayHops: targetHops,
      adjacentAnchorHostnames,
      authTimeStack: {
        backdoorBaseDebuff,
        backdoorEffectiveDebuff,
        signalRelayAuthMult,
        netAuthTimeMult,
      },
      activeEffects,
      exemptions,
    };
  }

  return {
    network: {
      backboneSize,
      maxRelayDepth,
      criticalBridgeCount,
      criticalBridgeHostnames,
      timeoutBaseChance,
      timeoutEffectiveChance,
      timeoutReductionMult,
      backdoorSurplus,
      backdoorBaseDebuff,
      backdoorEffectiveDebuff,
      backdoorReliefMult,
    },
    pillars,
    selectableHostnames,
    selectedNode,
  };
}
