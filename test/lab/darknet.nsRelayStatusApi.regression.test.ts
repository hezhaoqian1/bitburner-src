import type { DarknetRelayStatus, NS } from "@nsdefs";
import { Player } from "@player";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { resetDarknetFlags, setDarknetFlag } from "../../src/DarkNet/DarknetFeatureFlags";
import { getDarkscapeNavigator } from "../../src/DarkNet/effects/effects";
import { getLabyrinthDetails } from "../../src/DarkNet/effects/labyrinth";
import { getDarkNetSave } from "../../src/DarkNet/effects/SaveLoad";
import { prestigeDarknetState } from "../../src/DarkNet/models/DarknetStateStore";
import {
  buildDarknetTopologyNodeMap,
  computeDarknetRelayAuthBonus,
  computeDarknetRelayCacheBonus,
  computeDarknetRelayHeartbleedBonus,
  computeDarknetRelayLabyrinthBonus,
  computeDarknetRelayMigrationBonus,
  computeDarknetRelayPhishingBonus,
  computeDarknetRelayRamReallocBonus,
  computeDarknetRelayStasisBonus,
  computeDarknetRelayStatus,
  computeDarknetRelayStockPromoBonus,
  computeDarknetRelayStormShield,
  computeDarknetSignalRelayBonus,
  getAllDarknetServers,
  getAllMovableDarknetServers,
} from "../../src/DarkNet/utils/darknetNetworkUtils";
import { getDarknetServerOrThrow } from "../../src/DarkNet/utils/darknetServerUtils";
import { RamCostConstants } from "../../src/Netscript/RamCostGenerator";
import type { ScriptFilePath } from "../../src/Paths/ScriptFilePath";
import { calculateRamUsage } from "../../src/Script/RamCalculations";
import * as AllServersModule from "../../src/Server/AllServers";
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

const NEUTRAL_RELAY_STATUS: DarknetRelayStatus = {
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

function callGetRelayStatusRaw(ns: Pick<NS, "dnet">, ...args: unknown[]): unknown {
  return (ns.dnet.getRelayStatus as unknown as (...rawArgs: unknown[]) => unknown)(...args);
}

/**
 * Sets up a deterministic 2-anchor relay chain `darkweb <-> r1 <-> r2 <-> leaf` plus an
 * isolated Darknet server, clearing any non-chain anchors or stray edges so every depth
 * and freeze transition is 100% deterministic across random Darknet seeds.
 */
function setupDeterministicRelayChain(): {
  r1: DarknetServer;
  r2: DarknetServer;
  leaf: DarknetServer;
  isolated: DarknetServer;
} {
  for (const server of getAllDarknetServers()) {
    if (server.hostname === SpecialServers.DarkWeb) {
      continue;
    }
    server.hasStasisLink = false;
    server.backdoorInstalled = false;
    server.hasAdminRights = false;
  }

  const r1Host = getFirstDarknetServerAdjacentToDarkWeb();
  const r1 = getDarknetServerOrThrow(r1Host);
  const movable = getAllMovableDarknetServers().filter((s) => s.hostname !== r1.hostname);
  expect(movable.length).toBeGreaterThanOrEqual(3);
  const [r2, leaf, isolated] = movable;

  isolateServers([r2, leaf, isolated]);

  r1.maxRam = 32;
  r1.hasAdminRights = true;
  r1.hasStasisLink = true;

  r2.maxRam = 32;
  r2.hasAdminRights = true;
  r2.backdoorInstalled = true;

  leaf.maxRam = 32;
  leaf.hasAdminRights = true;

  isolated.maxRam = 32;
  isolated.hasAdminRights = true;

  connectServers(r1, r2);
  connectServers(r2, leaf);

  return { r1, r2, leaf, isolated };
}

describe("Darknet PR-D13 — Read-Only ns.dnet.getRelayStatus(host?) API", () => {
  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    resetDarknetFlags();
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
    resetDarknetFlags();
    jest.restoreAllMocks();
  });

  test("Access gate and argument validation: throws without Darknet access, rejects non-string host, and defaults omitted/null/undefined host", () => {
    Player.sourceFiles.delete(15);
    Player.getHomeComputer().programs = [];

    const nsHome = getNS(SpecialServers.Home);
    expect(() => nsHome.dnet.getRelayStatus()).toThrow(/You do not have access to the dnet api/);

    getDarkscapeNavigator();
    const { leaf } = setupDeterministicRelayChain();
    setDarknetFlag("darknetSignalRelay", true);

    const nsLeaf = getNS(leaf.hostname);

    // Rejects non-string host values (including numbers, objects, arrays, booleans)
    expect(() => callGetRelayStatusRaw(nsLeaf, 123)).toThrow(/host.*string/i);
    expect(() => callGetRelayStatusRaw(nsLeaf, {})).toThrow(/host.*string/i);
    expect(() => callGetRelayStatusRaw(nsLeaf, [])).toThrow(/host.*string/i);
    expect(() => callGetRelayStatusRaw(nsLeaf, true)).toThrow(/host.*string/i);

    // Accepts omitted, undefined, and null host, defaulting to ctx.workerScript.hostname
    const omitted = nsLeaf.dnet.getRelayStatus();
    const withUndefined = nsLeaf.dnet.getRelayStatus(undefined);
    const withNull = callGetRelayStatusRaw(nsLeaf, null) as DarknetRelayStatus;
    const explicit = nsLeaf.dnet.getRelayStatus(leaf.hostname);

    expect(omitted.signalRelayActive).toStrictEqual(true);
    expect(omitted.signalRelayHops).toStrictEqual(2);
    expect(withUndefined).toStrictEqual(omitted);
    expect(withNull).toStrictEqual(omitted);
    expect(explicit).toStrictEqual(omitted);
  });

  test("All 4 flags OFF: returns exact neutral snapshot with 0 GetAllServers scans", () => {
    const { leaf } = setupDeterministicRelayChain();
    const ns = getNS(leaf.hostname);

    const getAllServersSpy = jest.spyOn(AllServersModule, "GetAllServers");
    try {
      const status = ns.dnet.getRelayStatus(leaf.hostname);
      expect(status).toStrictEqual(NEUTRAL_RELAY_STATUS);
      expect(getAllServersSpy).not.toHaveBeenCalled();

      const statusDefaultHost = ns.dnet.getRelayStatus();
      expect(statusDefaultHost).toStrictEqual(NEUTRAL_RELAY_STATUS);
      expect(getAllServersSpy).not.toHaveBeenCalled();
    } finally {
      getAllServersSpy.mockRestore();
    }
  });

  test("Standalone toggle matrix: each of the 10 flags activates strictly its own pillar and matches individual helpers bit-for-bit", () => {
    const { r2, leaf } = setupDeterministicRelayChain();
    const ns = getNS(SpecialServers.DarkWeb);

    // 1. darknetSignalRelay only
    resetDarknetFlags();
    setDarknetFlag("darknetSignalRelay", true);
    const signalExpected = computeDarknetSignalRelayBonus(leaf.hostname);
    expect(signalExpected.active).toStrictEqual(true);
    expect(ns.dnet.getRelayStatus(leaf.hostname)).toStrictEqual({
      ...NEUTRAL_RELAY_STATUS,
      signalRelayActive: signalExpected.active,
      signalRelayHops: signalExpected.relayHops,
      relayBackboneSize: signalExpected.relayBackboneSize,
      authTimeMult: signalExpected.authTimeMult,
      timeoutReductionMult: signalExpected.timeoutReductionMult,
    });

    // 2. darknetRelayCacheBoost only
    resetDarknetFlags();
    setDarknetFlag("darknetRelayCacheBoost", true);
    const cacheExpected = computeDarknetRelayCacheBonus(leaf.hostname);
    expect(cacheExpected.active).toStrictEqual(true);
    expect(ns.dnet.getRelayStatus(leaf.hostname)).toStrictEqual({
      ...NEUTRAL_RELAY_STATUS,
      cacheBoostActive: cacheExpected.active,
      cacheRelayHops: cacheExpected.relayHops,
      cacheRewardMult: cacheExpected.rewardMult,
    });

    // 3. darknetRelayPhishingBoost only
    resetDarknetFlags();
    setDarknetFlag("darknetRelayPhishingBoost", true);
    const phishingExpected = computeDarknetRelayPhishingBonus(leaf.hostname);
    expect(phishingExpected.active).toStrictEqual(true);
    expect(ns.dnet.getRelayStatus(leaf.hostname)).toStrictEqual({
      ...NEUTRAL_RELAY_STATUS,
      phishingBoostActive: phishingExpected.active,
      phishingRelayHops: phishingExpected.relayHops,
      phishingSpeedMult: phishingExpected.speedMult,
      phishingYieldMult: phishingExpected.yieldMult,
    });

    // 4. darknetRelayRamReallocBoost only
    resetDarknetFlags();
    setDarknetFlag("darknetRelayRamReallocBoost", true);
    const ramReallocExpected = computeDarknetRelayRamReallocBonus(leaf.hostname);
    expect(ramReallocExpected.active).toStrictEqual(true);
    expect(ns.dnet.getRelayStatus(leaf.hostname)).toStrictEqual({
      ...NEUTRAL_RELAY_STATUS,
      ramReallocBoostActive: ramReallocExpected.active,
      ramReallocRelayHops: ramReallocExpected.relayHops,
      ramReallocSpeedMult: ramReallocExpected.speedMult,
      ramReallocLiberationMult: ramReallocExpected.liberationMult,
    });

    // 5. darknetRelayMigrationBoost only
    resetDarknetFlags();
    setDarknetFlag("darknetRelayMigrationBoost", true);
    const migrationExpected = computeDarknetRelayMigrationBonus(leaf.hostname);
    expect(migrationExpected.active).toStrictEqual(true);
    expect(ns.dnet.getRelayStatus(leaf.hostname)).toStrictEqual({
      ...NEUTRAL_RELAY_STATUS,
      migrationBoostActive: migrationExpected.active,
      migrationRelayHops: migrationExpected.relayHops,
      migrationSpeedMult: migrationExpected.speedMult,
      migrationChargeMult: migrationExpected.chargeMult,
    });

    // 6. darknetRelayStockPromoBoost only
    resetDarknetFlags();
    setDarknetFlag("darknetRelayStockPromoBoost", true);
    const stockPromoExpected = computeDarknetRelayStockPromoBonus(leaf.hostname);
    expect(stockPromoExpected.active).toStrictEqual(true);
    expect(ns.dnet.getRelayStatus(leaf.hostname)).toStrictEqual({
      ...NEUTRAL_RELAY_STATUS,
      stockPromoBoostActive: stockPromoExpected.active,
      stockPromoRelayHops: stockPromoExpected.relayHops,
      stockPromoSpeedMult: stockPromoExpected.speedMult,
      stockPromoMult: stockPromoExpected.promoMult,
    });

    // 7. darknetRelayStasisAccel only
    resetDarknetFlags();
    setDarknetFlag("darknetRelayStasisAccel", true);
    const stasisExpected = computeDarknetRelayStasisBonus(leaf.hostname);
    expect(stasisExpected.active).toStrictEqual(true);
    expect(ns.dnet.getRelayStatus(leaf.hostname)).toStrictEqual({
      ...NEUTRAL_RELAY_STATUS,
      stasisAccelActive: stasisExpected.active,
      stasisRelayHops: stasisExpected.relayHops,
      stasisSpeedMult: stasisExpected.speedMult,
    });

    // 8. darknetRelayHeartbleedBoost only
    resetDarknetFlags();
    setDarknetFlag("darknetRelayHeartbleedBoost", true);
    const heartbleedExpected = computeDarknetRelayHeartbleedBonus(leaf.hostname);
    expect(heartbleedExpected.active).toStrictEqual(true);
    expect(ns.dnet.getRelayStatus(leaf.hostname)).toStrictEqual({
      ...NEUTRAL_RELAY_STATUS,
      heartbleedBoostActive: heartbleedExpected.active,
      heartbleedRelayHops: heartbleedExpected.relayHops,
      heartbleedSpeedMult: heartbleedExpected.speedMult,
      heartbleedBonusLogs: heartbleedExpected.bonusLogs,
    });

    // 9. darknetRelayStormShield only
    resetDarknetFlags();
    setDarknetFlag("darknetRelayStormShield", true);
    const stormShieldExpected = computeDarknetRelayStormShield(leaf.hostname);
    expect(stormShieldExpected.active).toStrictEqual(true);
    expect(ns.dnet.getRelayStatus(leaf.hostname)).toStrictEqual({
      ...NEUTRAL_RELAY_STATUS,
      stormShieldActive: stormShieldExpected.active,
      stormShieldHops: stormShieldExpected.relayHops,
      stormShieldChance: stormShieldExpected.shieldChance,
    });

    // 10. darknetRelayLabyrinthBoost only (neutral on grid leaf, active on Labyrinth adjacent to backbone)
    resetDarknetFlags();
    setDarknetFlag("darknetRelayLabyrinthBoost", true);
    expect(ns.dnet.getRelayStatus(leaf.hostname)).toStrictEqual(NEUTRAL_RELAY_STATUS);
    const lab = getLabyrinthDetails().lab;
    if (lab) {
      connectServers(r2, lab);
      const labExpected = computeDarknetRelayLabyrinthBonus(lab.hostname);
      expect(labExpected.active).toStrictEqual(true);
      expect(ns.dnet.getRelayStatus(lab.hostname)).toStrictEqual({
        ...NEUTRAL_RELAY_STATUS,
        labyrinthBoostActive: labExpected.active,
        labyrinthRelayHops: labExpected.relayHops,
        labyrinthSpeedMult: labExpected.speedMult,
        labyrinthBonusRadarRadius: labExpected.bonusRadarRadius,
      });
    }

    // 11. darknetRelayAuthBonus only
    resetDarknetFlags();
    setDarknetFlag("darknetRelayAuthBonus", true);
    const authExpected = computeDarknetRelayAuthBonus(leaf.hostname);
    expect(authExpected.active).toStrictEqual(true);
    expect(ns.dnet.getRelayStatus(leaf.hostname)).toStrictEqual({
      ...NEUTRAL_RELAY_STATUS,
      authBonusActive: authExpected.active,
      authRelayHops: authExpected.relayHops,
      authXpMult: authExpected.xpMult,
      authCacheChanceMult: authExpected.cacheChanceMult,
      authBackdoorReliefMult: authExpected.backdoorReliefMult,
    });
  });

  test("All 11 flags ON simultaneously: strictly 1 topology scan, hostname/IP parity, bit-for-bit helper parity, isolated/non-darknet/unknown handling, and clean freeze revert", () => {
    const { r1, r2, leaf, isolated } = setupDeterministicRelayChain();
    const ns = getNS(SpecialServers.DarkWeb);

    setDarknetFlag("darknetSignalRelay", true);
    setDarknetFlag("darknetRelayCacheBoost", true);
    setDarknetFlag("darknetRelayPhishingBoost", true);
    setDarknetFlag("darknetRelayRamReallocBoost", true);
    setDarknetFlag("darknetRelayMigrationBoost", true);
    setDarknetFlag("darknetRelayStockPromoBoost", true);
    setDarknetFlag("darknetRelayStasisAccel", true);
    setDarknetFlag("darknetRelayHeartbleedBoost", true);
    setDarknetFlag("darknetRelayStormShield", true);
    setDarknetFlag("darknetRelayLabyrinthBoost", true);
    setDarknetFlag("darknetRelayAuthBonus", true);

    const expectedSignal = computeDarknetSignalRelayBonus(leaf.hostname);
    const expectedCache = computeDarknetRelayCacheBonus(leaf.hostname);
    const expectedPhishing = computeDarknetRelayPhishingBonus(leaf.hostname);
    const expectedRamRealloc = computeDarknetRelayRamReallocBonus(leaf.hostname);
    const expectedMigration = computeDarknetRelayMigrationBonus(leaf.hostname);
    const expectedStockPromo = computeDarknetRelayStockPromoBonus(leaf.hostname);
    const expectedStasis = computeDarknetRelayStasisBonus(leaf.hostname);
    const expectedHeartbleed = computeDarknetRelayHeartbleedBonus(leaf.hostname);
    const expectedStormShield = computeDarknetRelayStormShield(leaf.hostname);
    const expectedLabyrinth = computeDarknetRelayLabyrinthBonus(leaf.hostname);
    const expectedAuthBonus = computeDarknetRelayAuthBonus(leaf.hostname);

    const expectedCombined: DarknetRelayStatus = {
      signalRelayActive: expectedSignal.active,
      signalRelayHops: expectedSignal.relayHops,
      relayBackboneSize: expectedSignal.relayBackboneSize,
      authTimeMult: expectedSignal.authTimeMult,
      timeoutReductionMult: expectedSignal.timeoutReductionMult,
      cacheBoostActive: expectedCache.active,
      cacheRelayHops: expectedCache.relayHops,
      cacheRewardMult: expectedCache.rewardMult,
      phishingBoostActive: expectedPhishing.active,
      phishingRelayHops: expectedPhishing.relayHops,
      phishingSpeedMult: expectedPhishing.speedMult,
      phishingYieldMult: expectedPhishing.yieldMult,
      ramReallocBoostActive: expectedRamRealloc.active,
      ramReallocRelayHops: expectedRamRealloc.relayHops,
      ramReallocSpeedMult: expectedRamRealloc.speedMult,
      ramReallocLiberationMult: expectedRamRealloc.liberationMult,
      migrationBoostActive: expectedMigration.active,
      migrationRelayHops: expectedMigration.relayHops,
      migrationSpeedMult: expectedMigration.speedMult,
      migrationChargeMult: expectedMigration.chargeMult,
      stockPromoBoostActive: expectedStockPromo.active,
      stockPromoRelayHops: expectedStockPromo.relayHops,
      stockPromoSpeedMult: expectedStockPromo.speedMult,
      stockPromoMult: expectedStockPromo.promoMult,
      stasisAccelActive: expectedStasis.active,
      stasisRelayHops: expectedStasis.relayHops,
      stasisSpeedMult: expectedStasis.speedMult,
      heartbleedBoostActive: expectedHeartbleed.active,
      heartbleedRelayHops: expectedHeartbleed.relayHops,
      heartbleedSpeedMult: expectedHeartbleed.speedMult,
      heartbleedBonusLogs: expectedHeartbleed.bonusLogs,
      stormShieldActive: expectedStormShield.active,
      stormShieldHops: expectedStormShield.relayHops,
      stormShieldChance: expectedStormShield.shieldChance,
      labyrinthBoostActive: expectedLabyrinth.active,
      labyrinthRelayHops: expectedLabyrinth.relayHops,
      labyrinthSpeedMult: expectedLabyrinth.speedMult,
      labyrinthBonusRadarRadius: expectedLabyrinth.bonusRadarRadius,
      authBonusActive: expectedAuthBonus.active,
      authRelayHops: expectedAuthBonus.relayHops,
      authXpMult: expectedAuthBonus.xpMult,
      authCacheChanceMult: expectedAuthBonus.cacheChanceMult,
      authBackdoorReliefMult: expectedAuthBonus.backdoorReliefMult,
    };

    const getAllServersSpy = jest.spyOn(AllServersModule, "GetAllServers");
    try {
      // Strictly 1 GetAllServers scan when all 4 flags are ON
      const byHost = ns.dnet.getRelayStatus(leaf.hostname);
      expect(getAllServersSpy).toHaveBeenCalledTimes(1);
      expect(byHost).toStrictEqual(expectedCombined);
      expect(byHost.signalRelayHops).toStrictEqual(2);
      expect(byHost.relayBackboneSize).toStrictEqual(2);
      expect(byHost.authTimeMult).toBeLessThan(1);
      expect(byHost.timeoutReductionMult).toBeLessThan(1);
      expect(byHost.cacheRewardMult).toBeGreaterThan(1);
      expect(byHost.phishingSpeedMult).toBeLessThan(1);
      expect(byHost.phishingYieldMult).toBeGreaterThan(1);
      expect(byHost.ramReallocSpeedMult).toBeLessThan(1);
      expect(byHost.ramReallocLiberationMult).toBeGreaterThan(1);

      // IP resolves identically to hostname in strictly 1 scan
      getAllServersSpy.mockClear();
      const byIp = ns.dnet.getRelayStatus(leaf.ip);
      expect(getAllServersSpy).toHaveBeenCalledTimes(1);
      expect(byIp).toStrictEqual(byHost);

      // Prebuilt node map performs 0 GetAllServers scans
      const prebuilt = buildDarknetTopologyNodeMap();
      getAllServersSpy.mockClear();
      expect(computeDarknetRelayStatus(leaf.hostname, prebuilt)).toStrictEqual(byHost);
      expect(getAllServersSpy).not.toHaveBeenCalled();
    } finally {
      getAllServersSpy.mockRestore();
    }

    // Isolated Darknet server, non-darknet host ("n00dles"), and nonexistent host have neutral per-target boosts
    for (const nonChainHost of [isolated.hostname, "n00dles", "nonexistent-darknet-host"]) {
      const res = ns.dnet.getRelayStatus(nonChainHost);
      const sigForHost = computeDarknetSignalRelayBonus(nonChainHost);
      const authForHost = computeDarknetRelayAuthBonus(nonChainHost);
      expect(res).toStrictEqual({
        ...NEUTRAL_RELAY_STATUS,
        signalRelayActive: sigForHost.active,
        relayBackboneSize: sigForHost.relayBackboneSize,
        timeoutReductionMult: sigForHost.timeoutReductionMult,
        authBonusActive: authForHost.active,
        authBackdoorReliefMult: authForHost.backdoorReliefMult,
      });
      expect(res.signalRelayHops).toStrictEqual(0);
      expect(res.authTimeMult).toStrictEqual(1);
      expect(res.cacheBoostActive).toStrictEqual(false);
      expect(res.phishingBoostActive).toStrictEqual(false);
      expect(res.ramReallocBoostActive).toStrictEqual(false);
      expect(res.migrationBoostActive).toStrictEqual(false);
    }

    // Stasis-linked anchor r1 keeps Signal/Cache/Phishing/RAM-Realloc active but reports neutral migration fields;
    // movable backdoored r2 reports active migration fields matching computeDarknetRelayMigrationBonus bit-for-bit
    const r1Status = ns.dnet.getRelayStatus(r1.hostname);
    expect(r1Status.signalRelayActive).toStrictEqual(true);
    expect(r1Status.cacheBoostActive).toStrictEqual(true);
    expect(r1Status.phishingBoostActive).toStrictEqual(true);
    expect(r1Status.ramReallocBoostActive).toStrictEqual(true);
    expect(r1Status.migrationBoostActive).toStrictEqual(false);
    expect(r1Status.migrationRelayHops).toStrictEqual(0);
    expect(r1Status.migrationSpeedMult).toStrictEqual(1);
    expect(r1Status.migrationChargeMult).toStrictEqual(1);
    expect(computeDarknetRelayMigrationBonus(r1.hostname)).toStrictEqual({
      active: false,
      relayHops: 0,
      speedMult: 1,
      chargeMult: 1,
    });

    const r2MigrationExpected = computeDarknetRelayMigrationBonus(r2.hostname);
    const r2Status = ns.dnet.getRelayStatus(r2.hostname);
    expect(r2MigrationExpected.active).toStrictEqual(true);
    expect(r2Status.migrationBoostActive).toStrictEqual(r2MigrationExpected.active);
    expect(r2Status.migrationRelayHops).toStrictEqual(r2MigrationExpected.relayHops);
    expect(r2Status.migrationSpeedMult).toStrictEqual(r2MigrationExpected.speedMult);
    expect(r2Status.migrationChargeMult).toStrictEqual(r2MigrationExpected.chargeMult);

    // Labyrinth server with mutated depth >= 0 and isStationary = false stays excluded for BOTH Heartbleed and Migration
    const lab = getLabyrinthDetails().lab;
    if (lab) {
      connectServers(r1, lab);
      const origLabRam = lab.maxRam;
      const origLabDepth = lab.depth;
      const origLabStationary = lab.isStationary;
      try {
        lab.maxRam = 128;
        lab.depth = 7;
        lab.isStationary = false;
        const labStatus = ns.dnet.getRelayStatus(lab.hostname);
        expect(labStatus.heartbleedBoostActive).toStrictEqual(false);
        expect(labStatus.heartbleedRelayHops).toStrictEqual(0);
        expect(labStatus.heartbleedSpeedMult).toStrictEqual(1);
        expect(labStatus.heartbleedBonusLogs).toStrictEqual(0);
        expect(labStatus.migrationBoostActive).toStrictEqual(false);
        expect(labStatus.migrationRelayHops).toStrictEqual(0);
        expect(labStatus.migrationSpeedMult).toStrictEqual(1);
        expect(labStatus.migrationChargeMult).toStrictEqual(1);
        expect(computeDarknetRelayHeartbleedBonus(lab.hostname)).toStrictEqual({
          active: false,
          relayHops: 0,
          speedMult: 1,
          bonusLogs: 0,
        });
        expect(computeDarknetRelayMigrationBonus(lab.hostname)).toStrictEqual({
          active: false,
          relayHops: 0,
          speedMult: 1,
          chargeMult: 1,
        });
      } finally {
        lab.maxRam = origLabRam;
        lab.depth = origLabDepth;
        lab.isStationary = origLabStationary;
      }
    }

    // Freezing middle anchor r2 immediately breaks leaf's relay boost (while r1 remains depth 1)
    r2.maxRam = 0;
    const leafAfterR2Freeze = ns.dnet.getRelayStatus(leaf.hostname);
    expect(leafAfterR2Freeze.signalRelayHops).toStrictEqual(0);
    expect(leafAfterR2Freeze.relayBackboneSize).toStrictEqual(1);
    expect(leafAfterR2Freeze.authTimeMult).toStrictEqual(1);
    expect(leafAfterR2Freeze.cacheBoostActive).toStrictEqual(false);
    expect(leafAfterR2Freeze.cacheRelayHops).toStrictEqual(0);
    expect(leafAfterR2Freeze.cacheRewardMult).toStrictEqual(1);
    expect(leafAfterR2Freeze.phishingBoostActive).toStrictEqual(false);
    expect(leafAfterR2Freeze.phishingRelayHops).toStrictEqual(0);
    expect(leafAfterR2Freeze.phishingSpeedMult).toStrictEqual(1);
    expect(leafAfterR2Freeze.phishingYieldMult).toStrictEqual(1);
    expect(leafAfterR2Freeze.ramReallocBoostActive).toStrictEqual(false);
    expect(leafAfterR2Freeze.ramReallocRelayHops).toStrictEqual(0);
    expect(leafAfterR2Freeze.ramReallocSpeedMult).toStrictEqual(1);
    expect(leafAfterR2Freeze.ramReallocLiberationMult).toStrictEqual(1);
    expect(leafAfterR2Freeze.migrationBoostActive).toStrictEqual(false);
    expect(leafAfterR2Freeze.migrationRelayHops).toStrictEqual(0);
    expect(leafAfterR2Freeze.migrationSpeedMult).toStrictEqual(1);
    expect(leafAfterR2Freeze.migrationChargeMult).toStrictEqual(1);
    expect(leafAfterR2Freeze.stockPromoBoostActive).toStrictEqual(false);
    expect(leafAfterR2Freeze.stockPromoRelayHops).toStrictEqual(0);
    expect(leafAfterR2Freeze.stockPromoSpeedMult).toStrictEqual(1);
    expect(leafAfterR2Freeze.stockPromoMult).toStrictEqual(1);
    expect(leafAfterR2Freeze.stasisAccelActive).toStrictEqual(false);
    expect(leafAfterR2Freeze.stasisRelayHops).toStrictEqual(0);
    expect(leafAfterR2Freeze.stasisSpeedMult).toStrictEqual(1);
    expect(leafAfterR2Freeze.heartbleedBoostActive).toStrictEqual(false);
    expect(leafAfterR2Freeze.heartbleedRelayHops).toStrictEqual(0);
    expect(leafAfterR2Freeze.heartbleedSpeedMult).toStrictEqual(1);
    expect(leafAfterR2Freeze.heartbleedBonusLogs).toStrictEqual(0);
    expect(leafAfterR2Freeze.stormShieldActive).toStrictEqual(false);
    expect(leafAfterR2Freeze.stormShieldHops).toStrictEqual(0);
    expect(leafAfterR2Freeze.stormShieldChance).toStrictEqual(0);

    // Freezing r1 removes the entire backbone -> all 34 fields (including n00dles / nonexistent / leaf) revert to exact neutral
    r1.maxRam = 0;
    expect(ns.dnet.getRelayStatus(leaf.hostname)).toStrictEqual(NEUTRAL_RELAY_STATUS);
    expect(ns.dnet.getRelayStatus("n00dles")).toStrictEqual(NEUTRAL_RELAY_STATUS);
    expect(ns.dnet.getRelayStatus("nonexistent-darknet-host")).toStrictEqual(NEUTRAL_RELAY_STATUS);
    expect(ns.dnet.getRelayStatus(isolated.hostname)).toStrictEqual(NEUTRAL_RELAY_STATUS);
  });

  test("Defensive immutability: mutating returned object does not corrupt subsequent calls", () => {
    const { leaf } = setupDeterministicRelayChain();
    const ns = getNS(leaf.hostname);
    setDarknetFlag("darknetSignalRelay", true);
    setDarknetFlag("darknetRelayCacheBoost", true);
    setDarknetFlag("darknetRelayPhishingBoost", true);
    setDarknetFlag("darknetRelayRamReallocBoost", true);
    setDarknetFlag("darknetRelayMigrationBoost", true);
    setDarknetFlag("darknetRelayStockPromoBoost", true);
    setDarknetFlag("darknetRelayStasisAccel", true);
    setDarknetFlag("darknetRelayHeartbleedBoost", true);
    setDarknetFlag("darknetRelayStormShield", true);
    setDarknetFlag("darknetRelayLabyrinthBoost", true);
    setDarknetFlag("darknetRelayAuthBonus", true);

    const first = ns.dnet.getRelayStatus();
    const snapshot = { ...first };

    first.signalRelayActive = false;
    first.signalRelayHops = 999;
    first.relayBackboneSize = -5;
    first.authTimeMult = 0;
    first.timeoutReductionMult = 0;
    first.cacheBoostActive = false;
    first.cacheRelayHops = 999;
    first.cacheRewardMult = 999;
    first.phishingBoostActive = false;
    first.phishingRelayHops = 999;
    first.phishingSpeedMult = 999;
    first.phishingYieldMult = 999;
    first.ramReallocBoostActive = false;
    first.ramReallocRelayHops = 999;
    first.ramReallocSpeedMult = 999;
    first.ramReallocLiberationMult = 999;
    first.migrationBoostActive = false;
    first.migrationRelayHops = 999;
    first.migrationSpeedMult = 999;
    first.migrationChargeMult = 999;
    first.stockPromoBoostActive = false;
    first.stockPromoRelayHops = 999;
    first.stockPromoSpeedMult = 999;
    first.stockPromoMult = 999;
    first.stasisAccelActive = false;
    first.stasisRelayHops = 999;
    first.stasisSpeedMult = 999;
    first.heartbleedBoostActive = false;
    first.heartbleedRelayHops = 999;
    first.heartbleedSpeedMult = 999;
    first.heartbleedBonusLogs = 999;
    first.stormShieldActive = false;
    first.stormShieldHops = 999;
    first.stormShieldChance = 999;
    first.labyrinthBoostActive = false;
    first.labyrinthRelayHops = 999;
    first.labyrinthSpeedMult = 999;
    first.labyrinthBonusRadarRadius = 999;
    first.authBonusActive = false;
    first.authRelayHops = 999;
    first.authXpMult = 999;
    first.authCacheChanceMult = 999;
    first.authBackdoorReliefMult = 999;

    const second = ns.dnet.getRelayStatus();
    expect(second).toStrictEqual(snapshot);
    expect(second).not.toBe(first);
  });

  test("RAM parity and zero side effects / zero save-schema drift", () => {
    const { leaf } = setupDeterministicRelayChain();
    const ns = getNS(SpecialServers.DarkWeb);

    // Exact RAM cost for getRelayStatus + unchanged existing costs
    expect(ns.getFunctionRamCost("dnet.getRelayStatus")).toStrictEqual(0.25);
    expect(ns.getFunctionRamCost("dnet.findShortestPath")).toStrictEqual(0.5);
    expect(ns.getFunctionRamCost("dnet.getTopologyHealth")).toStrictEqual(0.5);
    expect(ns.getFunctionRamCost("dnet.authenticate")).toStrictEqual(0.4);
    expect(ns.getFunctionRamCost("dnet.probe")).toStrictEqual(RamCostConstants.Scan);
    expect(ns.getFunctionRamCost("dnet.setStasisLink")).toStrictEqual(12);

    // Static RAM calculation: Base (1.6) + 0.25 = 1.85 GB
    const scriptCode = `
      export async function main(ns) {
        return ns.dnet.getRelayStatus();
      }
    `;
    const staticRam = calculateRamUsage(scriptCode, "relay-status.js" as ScriptFilePath, "home", new Map());
    expect(staticRam.errorMessage).toBeUndefined();
    expect(staticRam.cost).toBeCloseTo(RamCostConstants.Base + 0.25, 6);

    // Zero side effects & zero save-schema drift with all 9 flags ON
    setDarknetFlag("darknetSignalRelay", true);
    setDarknetFlag("darknetRelayCacheBoost", true);
    setDarknetFlag("darknetRelayPhishingBoost", true);
    setDarknetFlag("darknetRelayRamReallocBoost", true);
    setDarknetFlag("darknetRelayMigrationBoost", true);
    setDarknetFlag("darknetRelayStockPromoBoost", true);
    setDarknetFlag("darknetRelayStasisAccel", true);
    setDarknetFlag("darknetRelayHeartbleedBoost", true);
    setDarknetFlag("darknetRelayStormShield", true);
    setDarknetFlag("darknetRelayLabyrinthBoost", true);
    setDarknetFlag("darknetRelayAuthBonus", true);

    const saveBefore = JSON.stringify(getDarkNetSave());
    const serverSnapshotBefore = getAllDarknetServers().map((s) => ({
      hostname: s.hostname,
      hasAdminRights: s.hasAdminRights,
      hasStasisLink: s.hasStasisLink,
      backdoorInstalled: s.backdoorInstalled,
      maxRam: s.maxRam,
      neighbors: [...s.serversOnNetwork],
    }));

    for (let i = 0; i < 5; i++) {
      ns.dnet.getRelayStatus(leaf.hostname);
      ns.dnet.getRelayStatus(leaf.ip);
      ns.dnet.getRelayStatus();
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
