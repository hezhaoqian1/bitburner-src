import type { DarknetPathOptions, DarknetPathResult, DarknetTopologyHealth, NS } from "@nsdefs";
import { Player } from "@player";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { freezeServer } from "../../src/DarkNet/controllers/NetworkMovement";
import { getDarkscapeNavigator } from "../../src/DarkNet/effects/effects";
import { getDarkNetSave } from "../../src/DarkNet/effects/SaveLoad";
import { prestigeDarknetState } from "../../src/DarkNet/models/DarknetStateStore";
import {
  analyzeDarknetTopologyHealth,
  getAllDarknetServers,
  getAllMovableDarknetServers,
} from "../../src/DarkNet/utils/darknetNetworkUtils";
import { getDarknetServerOrThrow } from "../../src/DarkNet/utils/darknetServerUtils";
import { RamCostConstants } from "../../src/Netscript/RamCostGenerator";
import type { ScriptFilePath } from "../../src/Paths/ScriptFilePath";
import { calculateRamUsage } from "../../src/Script/RamCalculations";
import { connectServers, GetAllServers, GetServer } from "../../src/Server/AllServers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import type { DarknetServer } from "../../src/Server/DarknetServer";
import {
  fixDoImportIssue,
  getFirstDarknetServerAdjacentToDarkWeb,
  getNS,
  initGameEnvironment,
  setupBasicTestingEnvironment,
} from "../jest/Utilities";

fixDoImportIssue();

function isolateServers(targets: readonly DarknetServer[]): void {
  const targetSet = new Set(targets.map((s) => s.hostname));
  for (const server of GetAllServers(true)) {
    if (targetSet.has(server.hostname)) {
      server.serversOnNetwork = [];
    } else if (server.serversOnNetwork.some((neighbor) => targetSet.has(neighbor))) {
      server.serversOnNetwork = server.serversOnNetwork.filter((neighbor) => !targetSet.has(neighbor));
    }
  }
}

function callFindShortestPathRaw(ns: Pick<NS, "dnet">, ...args: unknown[]): unknown {
  return (ns.dnet.findShortestPath as unknown as (...rawArgs: unknown[]) => unknown)(...args);
}

describe("Darknet PR-D12 — Read-Only ns.dnet Tactical Routing & Topology Health Query API", () => {
  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    setupBasicTestingEnvironment();
    prestigeDarknetState(true);
    Player.sourceFiles.set(15, 1);
    getDarkscapeNavigator();
  });

  afterEach(() => {
    if (GetServer(Player.currentServer) !== null) {
      clearDarknet();
    }
    prestigeDarknetState(true);
  });

  test("Access gate: throws without Darknet access and succeeds once unlocked", () => {
    Player.sourceFiles.delete(15);
    Player.getHomeComputer().programs = [];

    const nsHome = getNS(SpecialServers.Home);
    expect(() => nsHome.dnet.findShortestPath(SpecialServers.DarkWeb)).toThrow(
      /You do not have access to the dnet api/,
    );
    expect(() => nsHome.dnet.getTopologyHealth()).toThrow(/You do not have access to the dnet api/);

    getDarkscapeNavigator();
    const pathRes: DarknetPathResult = nsHome.dnet.findShortestPath(SpecialServers.DarkWeb);
    expect(pathRes.reachable).toStrictEqual(true);
    expect(pathRes.path).toStrictEqual([SpecialServers.Home, SpecialServers.DarkWeb]);
    expect(pathRes.hops).toStrictEqual(1);

    const health: DarknetTopologyHealth = nsHome.dnet.getTopologyHealth();
    expect(health.totalDarknetServers).toBeGreaterThan(0);
  });

  test("ns.dnet.findShortestPath: default from, explicit from (hostname & IP), unreachable, and defensive clone", () => {
    const adjacentHost = getFirstDarknetServerAdjacentToDarkWeb();
    const adjacent = getDarknetServerOrThrow(adjacentHost);
    const nsDarkweb = getNS(SpecialServers.DarkWeb);
    const nsAdjacent = getNS(adjacent.hostname);

    // Default `from` resolves to ctx.workerScript.hostname (supports hostname and IP target)
    const fromDefaultByHost = nsDarkweb.dnet.findShortestPath(adjacent.hostname);
    expect(fromDefaultByHost.reachable).toStrictEqual(true);
    expect(fromDefaultByHost.path).toStrictEqual([SpecialServers.DarkWeb, adjacent.hostname]);
    expect(fromDefaultByHost.hops).toStrictEqual(1);

    const fromDefaultByIp = nsDarkweb.dnet.findShortestPath(adjacent.ip);
    expect(fromDefaultByIp).toStrictEqual(fromDefaultByHost);

    // Explicit `from` as undefined or null falls back to ctx.workerScript.hostname
    const fromUndefined = nsAdjacent.dnet.findShortestPath(SpecialServers.DarkWeb, undefined);
    expect(fromUndefined.path).toStrictEqual([adjacent.hostname, SpecialServers.DarkWeb]);
    expect(fromUndefined.hops).toStrictEqual(1);

    const fromNull = callFindShortestPathRaw(nsAdjacent, SpecialServers.DarkWeb, null) as DarknetPathResult;
    expect(fromNull).toStrictEqual(fromUndefined);

    // Explicit multi-hop chain with deterministic isolated servers (tested by hostname and IP)
    const movable = getAllMovableDarknetServers().filter((s) => s.hostname !== adjacent.hostname);
    expect(movable.length).toBeGreaterThanOrEqual(4);
    const [a, b, c, isolated] = movable;
    isolateServers([a, b, c, isolated]);
    a.maxRam = 32;
    b.maxRam = 32;
    c.maxRam = 32;
    isolated.maxRam = 32;
    connectServers(a, b);
    connectServers(b, c);

    const explicitHost = nsDarkweb.dnet.findShortestPath(c.hostname, a.hostname);
    expect(explicitHost).toStrictEqual({
      reachable: true,
      path: [a.hostname, b.hostname, c.hostname],
      hops: 2,
      stasisAnchorsOnPath: 0,
      unauthenticatedHops: 2,
    });

    const explicitIp = nsDarkweb.dnet.findShortestPath(c.ip, a.ip);
    expect(explicitIp).toStrictEqual(explicitHost);

    // Unreachable target (isolated island and nonexistent host)
    const unreachableIsland = nsDarkweb.dnet.findShortestPath(isolated.hostname, a.hostname);
    expect(unreachableIsland).toStrictEqual({
      reachable: false,
      path: [],
      hops: -1,
      stasisAnchorsOnPath: 0,
      unauthenticatedHops: 0,
    });

    const missingHost = nsDarkweb.dnet.findShortestPath("does-not-exist-darknet-host");
    expect(missingHost).toStrictEqual({
      reachable: false,
      path: [],
      hops: -1,
      stasisAnchorsOnPath: 0,
      unauthenticatedHops: 0,
    });

    // Defensive clone: mutating returned path does not affect subsequent queries or underlying topology
    const beforeNeighbors = [...a.serversOnNetwork];
    explicitHost.path.push("hacked");
    const repeat = nsDarkweb.dnet.findShortestPath(c.hostname, a.hostname);
    expect(repeat.path).toStrictEqual([a.hostname, b.hostname, c.hostname]);
    expect(a.serversOnNetwork).toStrictEqual(beforeNeighbors);
  });

  test("ns.dnet.findShortestPath: options avoidOffline, avoidUnauthenticated, preferStasis, maxHops, and null/undefined", () => {
    const movable = getAllMovableDarknetServers();
    expect(movable.length).toBeGreaterThanOrEqual(6);
    const [start, midEarlyRaw, midLateRaw, detour1, detour2, target] = movable;
    // Sort the two equal-hop diamond intermediates so midEarly < midLate lexicographically
    const [midEarly, midLate] =
      midEarlyRaw.hostname < midLateRaw.hostname ? [midEarlyRaw, midLateRaw] : [midLateRaw, midEarlyRaw];

    isolateServers([start, midEarly, midLate, detour1, detour2, target]);
    for (const srv of [start, midEarly, midLate, detour1, detour2, target]) {
      srv.maxRam = 32;
      srv.hasAdminRights = true;
      srv.hasStasisLink = false;
      srv.backdoorInstalled = false;
    }

    // Build diamond: start -> midEarly -> target (2 hops) and start -> midLate -> target (2 hops)
    // Plus longer authenticated online detour: start -> detour1 -> detour2 -> target (3 hops)
    connectServers(start, midEarly);
    connectServers(midEarly, target);
    connectServers(start, midLate);
    connectServers(midLate, target);
    connectServers(start, detour1);
    connectServers(detour1, detour2);
    connectServers(detour2, target);

    const ns = getNS(start.hostname);

    // 1. preferStasis breaks equal-hop tie in favor of lexicographically later stasis anchor
    midLate.hasStasisLink = true;
    const lexDefault = ns.dnet.findShortestPath(target.hostname, start.hostname);
    expect(lexDefault.path).toStrictEqual([start.hostname, midEarly.hostname, target.hostname]);
    expect(lexDefault.stasisAnchorsOnPath).toStrictEqual(0);

    const preferStasisOpts: DarknetPathOptions = { preferStasis: true };
    const stasisPreferred = ns.dnet.findShortestPath(target.hostname, start.hostname, preferStasisOpts);
    expect(stasisPreferred.reachable).toStrictEqual(true);
    expect(stasisPreferred.hops).toStrictEqual(2);
    expect(stasisPreferred.path).toStrictEqual([start.hostname, midLate.hostname, target.hostname]);
    expect(stasisPreferred.stasisAnchorsOnPath).toStrictEqual(1);

    // 2. avoidOffline skips frozen intermediates and uses 3-hop online detour
    midEarly.maxRam = 0;
    midLate.maxRam = 0;
    const allowOffline = ns.dnet.findShortestPath(target.hostname, start.hostname, { avoidOffline: false });
    expect(allowOffline.hops).toStrictEqual(2);

    const avoidOffline = ns.dnet.findShortestPath(target.hostname, start.hostname, { avoidOffline: true });
    expect(avoidOffline.reachable).toStrictEqual(true);
    expect(avoidOffline.hops).toStrictEqual(3);
    expect(avoidOffline.path).toStrictEqual([start.hostname, detour1.hostname, detour2.hostname, target.hostname]);

    // Offline target is rejected under avoidOffline: true
    target.maxRam = 0;
    expect(ns.dnet.findShortestPath(target.hostname, start.hostname, { avoidOffline: true }).reachable).toStrictEqual(
      false,
    );
    target.maxRam = 32;
    midEarly.maxRam = 32;
    midLate.maxRam = 32;

    // 3. avoidUnauthenticated skips unauthenticated transit hops while still allowing unauthenticated destination
    midEarly.hasAdminRights = false;
    midLate.hasAdminRights = false;
    target.hasAdminRights = false;
    const avoidUnauth = ns.dnet.findShortestPath(target.hostname, start.hostname, { avoidUnauthenticated: true });
    expect(avoidUnauth.reachable).toStrictEqual(true);
    expect(avoidUnauth.hops).toStrictEqual(3);
    expect(avoidUnauth.path).toStrictEqual([start.hostname, detour1.hostname, detour2.hostname, target.hostname]);
    expect(avoidUnauth.unauthenticatedHops).toStrictEqual(1);

    // 4. maxHops exact match succeeds, maxHops - 1 returns unreachable, maxHops 0 works only for start === target
    expect(
      ns.dnet.findShortestPath(target.hostname, start.hostname, { avoidUnauthenticated: true, maxHops: 3 }).reachable,
    ).toStrictEqual(true);
    const exceeded = ns.dnet.findShortestPath(target.hostname, start.hostname, {
      avoidUnauthenticated: true,
      maxHops: 2,
    });
    expect(exceeded).toStrictEqual({
      reachable: false,
      path: [],
      hops: -1,
      stasisAnchorsOnPath: 0,
      unauthenticatedHops: 0,
    });

    const zeroSelf = ns.dnet.findShortestPath(start.hostname, start.hostname, { maxHops: 0 });
    expect(zeroSelf.reachable).toStrictEqual(true);
    expect(zeroSelf.hops).toStrictEqual(0);
    expect(zeroSelf.path).toStrictEqual([start.hostname]);

    const zeroOther = ns.dnet.findShortestPath(target.hostname, start.hostname, { maxHops: 0 });
    expect(zeroOther.reachable).toStrictEqual(false);

    // 5. null / undefined / explicit undefined option properties default cleanly
    const withNullOpts = callFindShortestPathRaw(ns, target.hostname, start.hostname, null) as DarknetPathResult;
    const withUndefOpts = ns.dnet.findShortestPath(target.hostname, start.hostname, undefined);
    const withUndefProps = ns.dnet.findShortestPath(target.hostname, start.hostname, {
      avoidOffline: undefined,
      avoidUnauthenticated: undefined,
      preferStasis: undefined,
      maxHops: undefined,
    });
    expect(withNullOpts).toStrictEqual(withUndefOpts);
    expect(withUndefProps).toStrictEqual(withUndefOpts);
  });

  test("ns.dnet.findShortestPath: rejects hostile arguments and ignores prototype-inherited options", () => {
    const ns = getNS(SpecialServers.DarkWeb);
    const target = getFirstDarknetServerAdjacentToDarkWeb();

    // Non-string target
    expect(() => callFindShortestPathRaw(ns, undefined)).toThrow(/target.*string/i);
    expect(() => callFindShortestPathRaw(ns, null)).toThrow(/target.*string/i);
    expect(() => callFindShortestPathRaw(ns, {})).toThrow(/target.*string/i);
    expect(() => callFindShortestPathRaw(ns, [])).toThrow(/target.*string/i);
    expect(() => callFindShortestPathRaw(ns, true)).toThrow(/target.*string/i);

    // Non-string explicit from
    expect(() => callFindShortestPathRaw(ns, target, {})).toThrow(/from.*string/i);
    expect(() => callFindShortestPathRaw(ns, target, [])).toThrow(/from.*string/i);
    expect(() => callFindShortestPathRaw(ns, target, false)).toThrow(/from.*string/i);

    // Non-object / array options
    expect(() => callFindShortestPathRaw(ns, target, SpecialServers.DarkWeb, "invalid")).toThrow(
      /options.*not an object/i,
    );
    expect(() => callFindShortestPathRaw(ns, target, SpecialServers.DarkWeb, 42)).toThrow(/options.*not an object/i);
    expect(() => callFindShortestPathRaw(ns, target, SpecialServers.DarkWeb, true)).toThrow(/options.*not an object/i);
    expect(() => callFindShortestPathRaw(ns, target, SpecialServers.DarkWeb, [])).toThrow(/options.*not an object/i);

    // Non-boolean option flags
    expect(() => callFindShortestPathRaw(ns, target, SpecialServers.DarkWeb, { avoidOffline: "true" })).toThrow(
      /avoidOffline.*boolean/i,
    );
    expect(() => callFindShortestPathRaw(ns, target, SpecialServers.DarkWeb, { avoidUnauthenticated: 1 })).toThrow(
      /avoidUnauthenticated.*boolean/i,
    );
    expect(() => callFindShortestPathRaw(ns, target, SpecialServers.DarkWeb, { preferStasis: null })).toThrow(
      /preferStasis.*boolean/i,
    );

    // Invalid maxHops (NaN, Infinity, -Infinity, negative, fractional, non-number)
    expect(() => callFindShortestPathRaw(ns, target, SpecialServers.DarkWeb, { maxHops: Number.NaN })).toThrow(
      /maxHops.*NaN/i,
    );
    expect(() =>
      callFindShortestPathRaw(ns, target, SpecialServers.DarkWeb, { maxHops: Number.POSITIVE_INFINITY }),
    ).toThrow(/maxHops.*non-negative integer/i);
    expect(() =>
      callFindShortestPathRaw(ns, target, SpecialServers.DarkWeb, { maxHops: Number.NEGATIVE_INFINITY }),
    ).toThrow(/maxHops.*non-negative integer/i);
    expect(() => callFindShortestPathRaw(ns, target, SpecialServers.DarkWeb, { maxHops: -1 })).toThrow(
      /maxHops.*non-negative integer/i,
    );
    expect(() => callFindShortestPathRaw(ns, target, SpecialServers.DarkWeb, { maxHops: 1.5 })).toThrow(
      /maxHops.*non-negative integer/i,
    );
    expect(() => callFindShortestPathRaw(ns, target, SpecialServers.DarkWeb, { maxHops: "abc" })).toThrow(
      /maxHops.*number/i,
    );
    expect(() => callFindShortestPathRaw(ns, target, SpecialServers.DarkWeb, { maxHops: null })).toThrow(
      /maxHops.*number/i,
    );
    expect(() => callFindShortestPathRaw(ns, target, SpecialServers.DarkWeb, { maxHops: {} })).toThrow(
      /maxHops.*number/i,
    );

    // Prototype-inherited options MUST be ignored (own properties only via Object.hasOwn)
    const proto = {
      avoidOffline: "not-a-boolean",
      avoidUnauthenticated: 123,
      preferStasis: {},
      maxHops: 0,
    };
    const inheritedOpts = Object.create(proto) as DarknetPathOptions;
    const res = ns.dnet.findShortestPath(target, SpecialServers.DarkWeb, inheritedOpts);
    expect(res.reachable).toStrictEqual(true);
    expect(res.hops).toStrictEqual(1);
    expect(res.path).toStrictEqual([SpecialServers.DarkWeb, target]);
  });

  test("ns.dnet.getTopologyHealth: matches live snapshot 1:1, clones defensively, and reflects topology mutations", () => {
    const ns = getNS(SpecialServers.DarkWeb);

    const initial = ns.dnet.getTopologyHealth();
    const expectedInitial = analyzeDarknetTopologyHealth();
    expect(initial).toStrictEqual(expectedInitial);

    // Defensive clone on islandHostnames
    const origIslands = [...initial.islandHostnames];
    initial.islandHostnames.push("fake-island-host");
    const afterMutate = ns.dnet.getTopologyHealth();
    expect(afterMutate.islandHostnames).toStrictEqual(origIslands);

    // Live mutations: stasis link, backdoor, freeze, island creation, authentication
    const movable = getAllMovableDarknetServers().filter(
      (s) => !s.hasAdminRights && !s.hasStasisLink && !s.backdoorInstalled && s.maxRam > 0 && s.depth >= 0,
    );
    expect(movable.length).toBeGreaterThanOrEqual(4);
    const [stasisSrv, backdoorSrv, freezeSrv, islandSrv] = movable;

    stasisSrv.hasStasisLink = true;
    stasisSrv.hasAdminRights = true;
    backdoorSrv.backdoorInstalled = true;
    freezeServer(freezeSrv);
    isolateServers([islandSrv]);

    const updated = ns.dnet.getTopologyHealth();
    expect(updated).toStrictEqual(analyzeDarknetTopologyHealth());
    expect(updated.stasisLinkedServers).toStrictEqual(initial.stasisLinkedServers + 1);
    expect(updated.authenticatedServers).toStrictEqual(initial.authenticatedServers + 1);
    expect(updated.backdooredServers).toStrictEqual(initial.backdooredServers + 1);
    expect(updated.frozenServers).toStrictEqual(initial.frozenServers + 1);
    expect(updated.islandHostnames).toContain(islandSrv.hostname);
  });

  test("RAM calculation parity and zero side effects / zero save-schema drift", () => {
    const ns = getNS(SpecialServers.DarkWeb);

    // Exact RAM costs for new read-only query APIs
    expect(ns.getFunctionRamCost("dnet.findShortestPath")).toStrictEqual(0.5);
    expect(ns.getFunctionRamCost("dnet.getTopologyHealth")).toStrictEqual(0.5);

    // Existing dnet RAM costs remain completely unchanged
    expect(ns.getFunctionRamCost("dnet.authenticate")).toStrictEqual(0.4);
    expect(ns.getFunctionRamCost("dnet.probe")).toStrictEqual(RamCostConstants.Scan);
    expect(ns.getFunctionRamCost("dnet.setStasisLink")).toStrictEqual(12);
    expect(ns.getFunctionRamCost("dnet.getDarknetInstability")).toStrictEqual(0);
    expect(ns.getFunctionRamCost("dnet.getServerDetails")).toStrictEqual(RamCostConstants.GetServer);

    // Static RAM calculation for a script using both APIs equals baseCost + 0.5 + 0.5
    const scriptCode = `
      export async function main(ns) {
        const path = ns.dnet.findShortestPath("darkweb");
        const health = ns.dnet.getTopologyHealth();
        return { path, health };
      }
    `;
    const staticRam = calculateRamUsage(scriptCode, "tactical-query.js" as ScriptFilePath, "home", new Map());
    expect(staticRam.errorMessage).toBeUndefined();
    expect(staticRam.cost).toBeCloseTo(RamCostConstants.Base + 0.5 + 0.5, 6);

    // Zero side effects & zero save-schema drift
    const saveBefore = JSON.stringify(getDarkNetSave());
    const serverSnapshotBefore = getAllDarknetServers().map((s) => ({
      hostname: s.hostname,
      hasAdminRights: s.hasAdminRights,
      hasStasisLink: s.hasStasisLink,
      backdoorInstalled: s.backdoorInstalled,
      maxRam: s.maxRam,
      neighbors: [...s.serversOnNetwork],
    }));

    const target = getFirstDarknetServerAdjacentToDarkWeb();
    for (let i = 0; i < 5; i++) {
      ns.dnet.findShortestPath(target, SpecialServers.DarkWeb, {
        avoidOffline: true,
        avoidUnauthenticated: true,
        preferStasis: true,
        maxHops: 4,
      });
      ns.dnet.getTopologyHealth();
    }

    expect(JSON.stringify(getDarkNetSave())).toStrictEqual(saveBefore);
    const serverSnapshotAfter = getAllDarknetServers().map((s) => ({
      hostname: s.hostname,
      hasAdminRights: s.hasAdminRights,
      hasStasisLink: s.hasStasisLink,
      backdoorInstalled: s.backdoorInstalled,
      maxRam: s.maxRam,
      neighbors: [...s.serversOnNetwork],
    }));
    expect(serverSnapshotAfter).toStrictEqual(serverSnapshotBefore);
  });
});
