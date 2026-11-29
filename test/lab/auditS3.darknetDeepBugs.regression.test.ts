import { jest } from "@jest/globals";
import { StockSymbol } from "@enums";
import { Player } from "@player";
import { currentNodeMults } from "../../src/BitNode/BitNodeMultipliers";
import { ResponseCodeEnum } from "../../src/DarkNet/Enums";
import { resetDarknetFlags } from "../../src/DarkNet/DarknetFeatureFlags";
import { clearDarknet, populateDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import * as NetworkMovement from "../../src/DarkNet/controllers/NetworkMovement";
import { deleteDarknetServer, freezeServer } from "../../src/DarkNet/controllers/NetworkMovement";
import { getRewardFromCache, getStockReward } from "../../src/DarkNet/effects/cacheFiles";
import { getDarkscapeNavigator } from "../../src/DarkNet/effects/effects";
import { getLabyrinthServerNames } from "../../src/DarkNet/effects/labyrinth";
import { handlePhishingAttack } from "../../src/DarkNet/effects/phishing";
import { launchWebstorm } from "../../src/DarkNet/effects/webstorm";
import {
  DarknetEvents,
  DarknetState,
  getServerState,
  prestigeDarknetState,
} from "../../src/DarkNet/models/DarknetStateStore";
import { getAllMovableDarknetServers, getStasisLinkServers } from "../../src/DarkNet/utils/darknetNetworkUtils";
import { getDarknetServerOrThrow } from "../../src/DarkNet/utils/darknetServerUtils";
import type { NetscriptContext } from "../../src/Netscript/APIWrapper";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { NetscriptPorts } from "../../src/NetscriptPort";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import type { CacheFilePath } from "../../src/Paths/CacheFilePath";
import { disconnectServers, GetServer } from "../../src/Server/AllServers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { initStockMarket, StockMarket } from "../../src/StockMarket/StockMarket";
import { Stock } from "../../src/StockMarket/Stock";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import * as ExceptionAlert from "../../src/utils/helpers/exceptionAlert";
import {
  fixDoImportIssue,
  getFirstDarknetServerAdjacentToDarkWeb,
  getNS,
  getWorkerScriptAndNS,
  initGameEnvironment,
  setupBasicTestingEnvironment,
} from "../jest/Utilities";

fixDoImportIssue();

describe("Wave S3 — 4 Confirmed Real Darknet Bugs (C1–C4)", () => {
  let savedDarknetMoneyMult: number;

  beforeAll(() => {
    initGameEnvironment();
    savedDarknetMoneyMult = currentNodeMults.DarknetMoneyMultiplier;
  });

  beforeEach(() => {
    resetDarknetFlags();
    setupBasicTestingEnvironment();
    prestigeDarknetState(true);
    currentNodeMults.DarknetMoneyMultiplier = savedDarknetMoneyMult || 1;
    Player.bitNodeN = 1;
    Player.sourceFiles.set(15, 1);
    getDarkscapeNavigator();
    initStockMarket();
  });

  afterEach(() => {
    DarknetState.mutationLock?.();
    currentNodeMults.DarknetMoneyMultiplier = savedDarknetMoneyMult || 1;
    prestigeWorkerScripts();
    workerScripts.clear();
    cancelAllPendingSpawns();
    NetscriptPorts.clear();
    for (const labName of getLabyrinthServerNames()) {
      const labServer = GetServer(labName);
      if (labServer && !labServer.maxRam) {
        labServer.maxRam = 128;
      }
    }
    const darkwebServer = GetServer(SpecialServers.DarkWeb);
    if (darkwebServer && !darkwebServer.maxRam) {
      darkwebServer.maxRam = 16;
    }
    if (GetServer(Player.currentServer) !== null) {
      clearDarknet();
    }
    prestigeDarknetState(true);
    resetDarknetFlags();
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  describe("[C1] launchWebstorm move count double-subtraction & mutationLock DarknetEvents emissions", () => {
    test("moves ~60% of remaining movable servers instead of double-subtracting serversToDelete", async () => {
      clearDarknet();
      populateDarknet();
      expect(getAllMovableDarknetServers().length).toBeGreaterThanOrEqual(20);

      jest.spyOn(ExceptionAlert, "exceptionAlert").mockImplementation(() => {});
      // Set ONLY the serversToDelete jitter roll (line 49) so post-storm addRandomDarknetServers keeps real RNG
      jest.spyOn(Math, "random").mockReturnValueOnce(0.9);

      let remainingAfterDelete = -1;
      const origDelete = NetworkMovement.deleteRandomDarknetServers;
      jest.spyOn(NetworkMovement, "deleteRandomDarknetServers").mockImplementation((count?: number) => {
        origDelete(count);
        remainingAfterDelete = getAllMovableDarknetServers().length;
      });
      const moveSpy = jest.spyOn(NetworkMovement, "moveRandomDarknetServers");

      jest.useFakeTimers();
      const stormPromise = launchWebstorm(true);
      await jest.runAllTimersAsync();
      await stormPromise;

      expect(remainingAfterDelete).toBeGreaterThan(0);
      expect(moveSpy).toHaveBeenCalledTimes(1);
      const passedMoveCount = moveSpy.mock.calls[0][0];
      expect(passedMoveCount).toBeCloseTo(remainingAfterDelete * 0.6, 6);
      expect(passedMoveCount).toBeGreaterThan(0);
    });

    test("emits DarknetEvents on mutationLock acquire and AFTER mutationLock is cleared on completion or cancellation", async () => {
      clearDarknet();
      populateDarknet();
      jest.spyOn(ExceptionAlert, "exceptionAlert").mockImplementation(() => {});

      const lockStatesOnEmit: boolean[] = [];
      const unsub = DarknetEvents.subscribe(() => {
        lockStatesOnEmit.push(Boolean(DarknetState.mutationLock));
      });

      try {
        // 1. Normal completion: immediate emit on lock acquire, final emit with lock === null
        jest.useFakeTimers();
        const stormPromise = launchWebstorm(true);
        expect(DarknetState.mutationLock).not.toBeNull();
        expect(lockStatesOnEmit.length).toBeGreaterThanOrEqual(1);
        expect(lockStatesOnEmit[0]).toBe(true);

        await jest.runAllTimersAsync();
        await stormPromise;

        expect(DarknetState.mutationLock).toBeNull();
        expect(lockStatesOnEmit[lockStatesOnEmit.length - 1]).toBe(false);

        // 2. External cancellation via DarknetState.mutationLock?.() emits with lock === null and does not double-emit
        lockStatesOnEmit.length = 0;
        const cancelStormPromise = launchWebstorm(true);
        expect(lockStatesOnEmit).toStrictEqual([true]);
        expect(DarknetState.mutationLock).not.toBeNull();

        DarknetState.mutationLock?.();
        await cancelStormPromise;

        expect(DarknetState.mutationLock).toBeNull();
        expect(lockStatesOnEmit).toStrictEqual([true, false]);
      } finally {
        unsub();
      }
    });
  });

  describe("[C2] Cache stock avgPx dilution, missing StockMarket guard, openCache atomicity & currentNodeMults", () => {
    test("getStockReward dilutes playerAvgPx to preserve total cost basis on existing long positions and sets 0 on fresh positions", () => {
      const stockKeys = Object.keys(StockSymbol);
      const firstKey = stockKeys[0];
      const stock = StockMarket[firstKey];
      if (!(stock instanceof Stock)) {
        throw new Error(`Expected Stock instance for ${firstKey}`);
      }

      // 1. Existing long position: 100 shares @ $10,000 ($1,000,000 cost basis)
      stock.playerShares = 100;
      stock.playerAvgPx = 10_000;
      stock.playerShortShares = 0;

      // Math.random = 0 -> selects stockKeys[0], rawShares = 1 + 10*5 + 0 = 51
      jest.spyOn(Math, "random").mockReturnValue(0);
      const reward = getStockReward(10);
      expect(reward.stockSymbol).toBe(stock.symbol);
      expect(reward.stockShares).toBe(51);
      expect(stock.playerShares).toBe(151);
      // Total cost basis MUST remain $1,000,000 (100 * 10,000 / 151)
      expect(stock.playerAvgPx).toBeCloseTo((100 * 10_000) / 151, 8);
      expect(stock.playerShares * stock.playerAvgPx).toBeCloseTo(1_000_000, 4);

      // 2. Fresh position (0 shares, dirty playerAvgPx = 5_000): free shares -> avgPx becomes 0
      stock.playerShares = 0;
      stock.playerAvgPx = 5_000;
      const freshReward = getStockReward(4);
      expect(freshReward.stockShares).toBe(21);
      expect(stock.playerShares).toBe(21);
      expect(stock.playerAvgPx).toBe(0);
    });

    test("getStockReward avoids Infinity overflow on huge cost basis and falls back to money on non-finite maxNewShares", () => {
      const stockKeys = Object.keys(StockSymbol);
      const firstKey = stockKeys[0];
      const stock = StockMarket[firstKey];
      if (!(stock instanceof Stock)) {
        throw new Error(`Expected Stock instance for ${firstKey}`);
      }

      // 1. Huge position where origShares * origAvgPx overflows to Infinity (1e10 * 1e300 = Infinity):
      // divide-first fallback must keep stock.playerAvgPx strictly finite (~9.99999995e299)
      Object.defineProperty(stock, "maxShares", { value: 1e12, writable: true, configurable: true });
      stock.playerShares = 1e10;
      stock.playerAvgPx = 1e300;
      stock.playerShortShares = 0;
      jest.spyOn(Math, "random").mockReturnValue(0);
      // rawShares = 1 + 9.8 * 5 + 0 = 50 shares
      const hugeReward = getStockReward(9.8);
      expect(hugeReward.stockShares).toBe(50);
      expect(stock.playerShares).toBe(1e10 + 50);
      expect(Number.isFinite(stock.playerAvgPx)).toBe(true);
      expect(stock.playerAvgPx).toBeCloseTo(1e300 * (1e10 / (1e10 + 50)), -290);

      // 2. Corrupt non-finite playerShortShares = NaN makes maxNewShares = NaN ->
      // MUST fall back to getMoneyReward instead of granting "NaN shares"
      stock.playerShares = 0;
      stock.playerAvgPx = 0;
      stock.playerShortShares = Number.NaN;
      const moneyBefore = Player.money;
      const nanFallback = getStockReward(5);
      expect(nanFallback.stockShares).toBeUndefined();
      expect(nanFallback.message).not.toMatch(/NaN/i);
      expect(nanFallback.money).toBeGreaterThan(0);
      expect(Player.money).toBeGreaterThan(moneyBefore);
    });

    test("getStockReward skips missing StockMarket keys and falls back to money when all stocks are missing", () => {
      const stockKeys = Object.keys(StockSymbol);
      const missingKey = stockKeys[0];
      Reflect.deleteProperty(StockMarket, missingKey);

      // Force index 0: previously crashed with TypeError on undefined StockMarket[missingKey]
      jest.spyOn(Math, "random").mockReturnValue(0);
      const validFallback = getStockReward(5);
      expect(validFallback.stockSymbol).toBeDefined();
      expect(validFallback.stockShares).toBeGreaterThan(0);

      // Delete ALL StockSymbol keys while keeping market initialized via a non-enum Stock entry ->
      // availableStocks is empty so getStockReward gracefully falls back to getMoneyReward without throwing
      const orphanStock = StockMarket[stockKeys[1]];
      for (const key of stockKeys) {
        Reflect.deleteProperty(StockMarket, key);
      }
      StockMarket["__NON_ENUM_STOCK__"] = orphanStock;
      const moneyBefore = Player.money;
      const moneyFallback = getStockReward(5);
      expect(moneyFallback.money).toBeGreaterThan(0);
      expect(Player.money).toBeGreaterThan(moneyBefore);
      Reflect.deleteProperty(StockMarket, "__NON_ENUM_STOCK__");
    });

    test("openCache preserves cache file if getRewardFromCache throws, and getRewardFromCache respects currentNodeMults.DarknetMoneyMultiplier", () => {
      const host = getFirstDarknetServerAdjacentToDarkWeb();
      const server = getDarknetServerOrThrow(host);
      server.hasAdminRights = true;
      const cacheName = "test-atomic.cache" as CacheFilePath;
      server.caches = [cacheName];

      // 1. If getRewardFromCache throws (simulated via SnackbarEvents.emit throwing), cache file MUST NOT be destroyed!
      jest.spyOn(SnackbarEvents, "emit").mockImplementation(() => {
        throw new Error("Simulated toast failure");
      });
      const nsOnServer = getNS(host);
      expect(() => nsOnServer.dnet.openCache(cacheName, false)).toThrow("Simulated toast failure");
      expect(server.caches).toContain(cacheName);
      jest.restoreAllMocks();

      // 2. getRewardFromCache uses currentNodeMults.DarknetMoneyMultiplier (NOT hardcoded getBitNodeMultipliers(bitNodeN, 1))
      // On bitNodeN = 1, getBitNodeMultipliers(1, 1).DarknetMoneyMultiplier is 1,
      // but setting currentNodeMults.DarknetMoneyMultiplier = 0 MUST exclude getMoneyReward from the rewards table!
      // Non-.d.cache rewards without money (len 3): [programs, stock, dataFile] -> Math.floor(0.6 * 3) = 1 (getStockReward).
      // If money were wrongly included (len 4): Math.floor(0.6 * 4) = 2 (getDataFileReward, NOT getStockReward).
      Player.bitNodeN = 1;
      currentNodeMults.DarknetMoneyMultiplier = 0;
      jest.spyOn(Math, "random").mockReturnValue(0.6);
      const resNoMoney = getRewardFromCache(server, cacheName, true);
      expect(resNoMoney.money).toBeUndefined();
      expect(resNoMoney.stockShares).toBeGreaterThan(0);
      expect(resNoMoney.stockSymbol).toBeDefined();
    });
  });

  describe("[C3] Post-delay server re-validation in setStasisLink, promoteStock, and phishingAttack", () => {
    test("setStasisLink rejects deleted/offline and frozen servers post-delay, allows unlinking frozen stasis, and enforces concurrent cap", async () => {
      const darkweb = getDarknetServerOrThrow(SpecialServers.DarkWeb);
      const adjacentHosts = darkweb.serversOnNetwork.filter((h) => h !== SpecialServers.Home);
      expect(adjacentHosts.length).toBeGreaterThanOrEqual(3);

      const deletedHost = adjacentHosts[0];
      const deletedServer = getDarknetServerOrThrow(deletedHost);
      deletedServer.hasAdminRights = true;

      const frozenHost = adjacentHosts[1];
      const frozenServer = getDarknetServerOrThrow(frozenHost);
      frozenServer.hasAdminRights = true;

      const thirdHost = adjacentHosts[2];
      const thirdServer = getDarknetServerOrThrow(thirdHost);
      thirdServer.hasAdminRights = true;

      jest.useFakeTimers();

      // 1. Server deleted mid-delay -> fails with ServiceUnavailable, does NOT mutate deleted server
      const nsDeleted = getNS(deletedHost);
      const pDeleted = nsDeleted.dnet.setStasisLink(true);
      deleteDarknetServer(deletedServer, true);
      await jest.advanceTimersByTimeAsync(60_000);
      const resDeleted = await pDeleted;
      expect(resDeleted.success).toBe(false);
      expect(resDeleted.code).toBe(ResponseCodeEnum.ServiceUnavailable);
      expect(deletedServer.hasStasisLink).toBe(false);
      expect(deletedServer.backdoorInstalled).toBe(false);

      // 2. Server frozen mid-delay during setStasisLink(true) -> fails with ServiceUnavailable, does NOT link
      const nsFrozen = getNS(frozenHost);
      const pFrozen = nsFrozen.dnet.setStasisLink(true);
      freezeServer(frozenServer);
      await jest.advanceTimersByTimeAsync(60_000);
      const resFrozen = await pFrozen;
      expect(resFrozen.success).toBe(false);
      expect(resFrozen.code).toBe(ResponseCodeEnum.ServiceUnavailable);
      expect(frozenServer.hasStasisLink).toBe(false);
      expect(frozenServer.backdoorInstalled).toBe(false);

      // 3. Unlinking (shouldLink === false) on a stasis-linked server that gets frozen mid-delay STILL succeeds to reclaim slot!
      thirdServer.hasStasisLink = true;
      thirdServer.backdoorInstalled = true;
      const nsThird = getNS(thirdHost);
      const pUnlinkFrozen = nsThird.dnet.setStasisLink(false);
      freezeServer(thirdServer);
      await jest.advanceTimersByTimeAsync(60_000);
      const resUnlinkFrozen = await pUnlinkFrozen;
      expect(resUnlinkFrozen.success).toBe(true);
      expect(thirdServer.hasStasisLink).toBe(false);
      expect(thirdServer.backdoorInstalled).toBe(false);

      // 4. Two concurrent setStasisLink(true) calls at limit === 1 cannot exceed limit!
      const livePair = getAllMovableDarknetServers().filter((s) => s.maxRam > 0 && !s.hasStasisLink);
      expect(livePair.length).toBeGreaterThanOrEqual(2);
      const [sA, sB] = livePair;
      sA.hasAdminRights = true;
      sB.hasAdminRights = true;
      const pA = getNS(sA.hostname).dnet.setStasisLink(true);
      const pB = getNS(sB.hostname).dnet.setStasisLink(true);
      await jest.advanceTimersByTimeAsync(60_000);
      const [rA, rB] = await Promise.all([pA, pB]);
      expect(rA.success).toBe(true);
      expect(rB.success).toBe(false);
      expect(rB.code).toBe(ResponseCodeEnum.StasisLinkLimitReached);
      expect(getStasisLinkServers().length).toBe(1);
    });

    test("promoteStock and phishingAttack reject deleted/offline and frozen servers post-delay without awarding rewards or XP", async () => {
      Player.hasTixApiAccess = true;
      Player.hasWseAccount = true;
      const darkweb = getDarknetServerOrThrow(SpecialServers.DarkWeb);
      const adjacentHosts = darkweb.serversOnNetwork.filter((h) => h !== SpecialServers.Home);
      expect(adjacentHosts.length).toBeGreaterThanOrEqual(4);

      const [promoDelHost, promoFreezeHost, phishDelHost, phishFreezeHost] = adjacentHosts;
      const promoDelSrv = getDarknetServerOrThrow(promoDelHost);
      const promoFreezeSrv = getDarknetServerOrThrow(promoFreezeHost);
      const phishDelSrv = getDarknetServerOrThrow(phishDelHost);
      const phishFreezeSrv = getDarknetServerOrThrow(phishFreezeHost);
      promoDelSrv.hasAdminRights = true;
      promoFreezeSrv.hasAdminRights = true;
      phishDelSrv.hasAdminRights = true;
      phishFreezeSrv.hasAdminRights = true;

      const symbol = StockSymbol.ECorp;
      const xpSpy = jest.spyOn(Player, "gainCharismaExp");
      const moneySpy = jest.spyOn(Player, "gainMoney");

      jest.useFakeTimers();

      // 1. promoteStock on deleted server
      const pPromoDel = getNS(promoDelHost).dnet.promoteStock(symbol);
      deleteDarknetServer(promoDelSrv, true);
      await jest.advanceTimersByTimeAsync(60_000);
      const rPromoDel = await pPromoDel;
      expect(rPromoDel.success).toBe(false);
      expect(rPromoDel.code).toBe(ResponseCodeEnum.ServiceUnavailable);
      expect(DarknetState.stockPromotions[symbol] ?? 0).toBe(0);
      expect(xpSpy).not.toHaveBeenCalled();

      // 2. promoteStock on frozen server
      const pPromoFreeze = getNS(promoFreezeHost).dnet.promoteStock(symbol);
      freezeServer(promoFreezeSrv);
      await jest.advanceTimersByTimeAsync(60_000);
      const rPromoFreeze = await pPromoFreeze;
      expect(rPromoFreeze.success).toBe(false);
      expect(rPromoFreeze.code).toBe(ResponseCodeEnum.ServiceUnavailable);
      expect(DarknetState.stockPromotions[symbol] ?? 0).toBe(0);
      expect(xpSpy).not.toHaveBeenCalled();

      // 3. phishingAttack on deleted server
      const pPhishDel = getNS(phishDelHost).dnet.phishingAttack();
      deleteDarknetServer(phishDelSrv, true);
      await jest.advanceTimersByTimeAsync(60_000);
      const rPhishDel = await pPhishDel;
      expect(rPhishDel.success).toBe(false);
      expect(rPhishDel.code).toBe(ResponseCodeEnum.ServiceUnavailable);
      expect(xpSpy).not.toHaveBeenCalled();
      expect(moneySpy).not.toHaveBeenCalled();

      // 4. phishingAttack on frozen server
      const pPhishFreeze = getNS(phishFreezeHost).dnet.phishingAttack();
      freezeServer(phishFreezeSrv);
      await jest.advanceTimersByTimeAsync(60_000);
      const rPhishFreeze = await pPhishFreeze;
      expect(rPhishFreeze.success).toBe(false);
      expect(rPhishFreeze.code).toBe(ResponseCodeEnum.ServiceUnavailable);
      expect(xpSpy).not.toHaveBeenCalled();
      expect(moneySpy).not.toHaveBeenCalled();
    });
  });

  describe("[C4] heartbleed post-delay XP gating + Infinity/NaN XP sanitization in heartbleed & phishing", () => {
    test("heartbleed grants 0 charisma XP when post-delay checkDarknetServer fails, and sanitizes Infinity/NaN charisma_exp on success", async () => {
      const darkweb = getDarknetServerOrThrow(SpecialServers.DarkWeb);
      const targetHost = getFirstDarknetServerAdjacentToDarkWeb();
      const target = getDarknetServerOrThrow(targetHost);
      target.requiredCharismaSkill = 1;
      getServerState(targetHost).serverLogs.push({ pid: 1, message: "secret-log-entry" });

      const nsDarkweb = getNS(SpecialServers.DarkWeb);
      const xpSpy = jest.spyOn(Player, "gainCharismaExp");

      jest.useFakeTimers();

      // 1. Disconnect target during delay -> post-delay checkDarknetServer fails -> 0 XP granted!
      const xpBeforeFail = Player.exp.charisma;
      const failPromise = nsDarkweb.dnet.heartbleed(targetHost);
      disconnectServers(darkweb, target);
      await jest.advanceTimersByTimeAsync(60_000);
      const failRes = await failPromise;
      expect(failRes.success).toBe(false);
      expect(failRes.code).toBe(ResponseCodeEnum.DirectConnectionRequired);
      expect(xpSpy).not.toHaveBeenCalled();
      expect(Player.exp.charisma).toBe(xpBeforeFail);

      // Reconnect for finite-XP sanitization tests
      darkweb.serversOnNetwork.push(targetHost);
      target.serversOnNetwork.push(SpecialServers.DarkWeb);

      // 2. Non-finite Player.mults.charisma_exp (Infinity & NaN) MUST clamp xpGained to 0 (never poison Player.exp.charisma)
      for (const badMult of [Number.POSITIVE_INFINITY, Number.NaN]) {
        xpSpy.mockClear();
        Player.mults.charisma_exp = badMult;
        const expBefore = Player.exp.charisma;
        const okPromise = nsDarkweb.dnet.heartbleed(targetHost, { peek: true });
        await jest.advanceTimersByTimeAsync(60_000);
        const okRes = await okPromise;
        expect(okRes.success).toBe(true);
        expect(xpSpy).toHaveBeenCalledWith(0);
        expect(Number.isFinite(Player.exp.charisma)).toBe(true);
        expect(Player.exp.charisma).toBe(expBefore);
      }
    });

    test("handlePhishingAttack sanitizes Infinity/NaN XP across cache, money, and no-taker branches", () => {
      const targetHost = getFirstDarknetServerAdjacentToDarkWeb();
      const target = getDarknetServerOrThrow(targetHost);
      target.hasAdminRights = true;

      const { ws } = getWorkerScriptAndNS(targetHost);
      const ctx = {
        workerScript: ws,
        function: "phishingAttack",
        functionPath: "dnet.phishingAttack",
      } as unknown as NetscriptContext;

      const xpSpy = jest.spyOn(Player, "gainCharismaExp");

      for (const badMult of [Number.POSITIVE_INFINITY, Number.NaN]) {
        Player.mults.charisma_exp = badMult;

        // Branch 1: cache discovery (Math.random -> 0, cooldown elapsed)
        target.caches = [];
        DarknetState.lastPhishingCacheTime = new Date(0);
        jest.spyOn(Math, "random").mockReturnValue(0);
        xpSpy.mockClear();
        const cacheRes = handlePhishingAttack(ctx, target);
        expect(cacheRes.success).toBe(true);
        expect(xpSpy).toHaveBeenCalledWith(0);
        expect(cacheRes.message).not.toMatch(/∞|Infinity|NaN/i);
        expect(Number.isFinite(Player.exp.charisma)).toBe(true);

        // Branch 2: money reward (cooldown active so branch 1 skipped, Math.random -> 0 hits moneyRewardChance)
        DarknetState.lastPhishingCacheTime = new Date();
        xpSpy.mockClear();
        const moneyRes = handlePhishingAttack(ctx, target);
        expect(moneyRes.success).toBe(true);
        expect(xpSpy).toHaveBeenCalledWith(0);
        expect(moneyRes.message).not.toMatch(/∞|Infinity|NaN/i);
        expect(Number.isFinite(Player.exp.charisma)).toBe(true);

        // Branch 3: no takers (Math.random -> 0.999)
        jest.spyOn(Math, "random").mockReturnValue(0.999);
        xpSpy.mockClear();
        const failRes = handlePhishingAttack(ctx, target);
        expect(failRes.success).toBe(false);
        expect(xpSpy).toHaveBeenCalledWith(0);
        expect(failRes.message).not.toMatch(/∞|Infinity|NaN/i);
        expect(Number.isFinite(Player.exp.charisma)).toBe(true);
      }
    });
  });
});
