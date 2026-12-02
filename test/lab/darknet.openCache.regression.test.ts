import { AugmentationName, CompletedProgramName } from "@enums";
import { Player } from "@player";
import { Aliases, GlobalAliases } from "../../src/Alias";
import { resetIndustryResearchTrees } from "../../src/Corporation/data/IndustryData";
import { staneksGift } from "../../src/CotMG/Helper";
import { clearDarknet, populateDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { addCacheToServer } from "../../src/DarkNet/effects/cacheFiles";
import { getDarkscapeNavigator } from "../../src/DarkNet/effects/effects";
import { getLabyrinthDetails, LAB_CACHE_NAME } from "../../src/DarkNet/effects/labyrinth";
import { DarknetState, prestigeDarknetState } from "../../src/DarkNet/models/DarknetState";
import { getDarknetServerOrThrow } from "../../src/DarkNet/utils/darknetServerUtils";
import { resetGangs } from "../../src/Gang/AllGangs";
import { resetGoPromises } from "../../src/Go/boardAnalysis/goAI";
import { generateNextPid } from "../../src/Netscript/Pid";
import { recentScripts } from "../../src/Netscript/RecentScripts";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { WorkerScript } from "../../src/Netscript/WorkerScript";
import { NetscriptFunctions, type NSFull } from "../../src/NetscriptFunctions";
import { NetscriptPorts } from "../../src/NetscriptPort";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import type { CacheFilePath } from "../../src/Paths/CacheFilePath";
import type { Directory } from "../../src/Paths/Directory";
import type { ScriptFilePath } from "../../src/Paths/ScriptFilePath";
import { PlayerOwnedAugmentation } from "../../src/Augmentation/PlayerOwnedAugmentation";
import { RunningScript } from "../../src/Script/RunningScript";
import { GetAllServers, GetServerOrThrow } from "../../src/Server/AllServers";
import type { DarknetServer } from "../../src/Server/DarknetServer";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Settings } from "../../src/Settings/Settings";
import { deleteStockMarket } from "../../src/StockMarket/StockMarket";
import { Terminal } from "../../src/Terminal";
import { run as runTerminalCommand } from "../../src/Terminal/commands/run";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import {
  fixDoImportIssue,
  getFirstDarknetServerAdjacentToDarkWeb,
  getNS,
  getWorkerScriptAndNS,
  initGameEnvironment,
  setupBasicTestingEnvironment,
} from "../jest/Utilities";

fixDoImportIssue();

const DO_NOT_FAKE_EXCEPT_TIMEOUT = [
  "Date",
  "hrtime",
  "nextTick",
  "performance",
  "queueMicrotask",
  "requestAnimationFrame",
  "cancelAnimationFrame",
  "requestIdleCallback",
  "cancelIdleCallback",
  "setImmediate",
  "clearImmediate",
  "setInterval",
  "clearInterval",
] as const;

function addCacheOrThrow(server: DarknetServer, isPhishingCache: boolean, prefix: string): CacheFilePath {
  for (let attempt = 0; attempt < 20; attempt++) {
    const added = addCacheToServer(server, isPhishingCache, prefix);
    if (added.success && added.cacheFilename) {
      return added.cacheFilename;
    }
    if (!added.message?.startsWith("Duplicate cache file")) {
      throw new Error(`Failed to add cache (${prefix}) to ${server.hostname}: ${added.message ?? "unknown"}`);
    }
  }
  throw new Error(`Failed to generate unique cache (${prefix}) on ${server.hostname} after 20 attempts`);
}

function getNSAtScriptPath(hostname: string, scriptPath: ScriptFilePath): NSFull {
  const server = GetServerOrThrow(hostname);
  server.maxRam = 1024;
  server.writeToScriptFile(scriptPath, "");
  const script = server.scripts.get(scriptPath);
  if (!script) {
    throw new Error(`Failed to create script ${scriptPath} on ${hostname}`);
  }
  const runningScript = new RunningScript(script, 1024);
  const workerScript = new WorkerScript(runningScript, generateNextPid(), NetscriptFunctions);
  const ns = workerScript.vars;
  if (!ns) {
    throw new Error(`Failed to create NS for ${scriptPath} on ${hostname}`);
  }
  return ns;
}

describe("Darknet Bug #10 Regression Suite — ns.dnet.openCache() Path Normalization & Atomic Consumption", () => {
  let savedSettings: typeof Settings | null = null;
  let savedTerminalHistory: typeof Terminal.outputHistory = [];
  let savedTerminalCurrDir: Directory = "" as Directory;
  let snackbarSpy: jest.SpyInstance;

  function resetSingletons(): void {
    prestigeWorkerScripts();
    cancelAllPendingSpawns();
    NetscriptPorts.clear();
    if (GetAllServers(true).length > 0) {
      try {
        clearDarknet();
      } catch {
        // Ignore when Player.currentServer is unavailable during teardown
      }
    }
    prestigeDarknetState(true);
    resetGangs();
    deleteStockMarket();
    resetIndustryResearchTrees();
    resetGoPromises();
    staneksGift.fragments.length = 0;
    Aliases.clear();
    GlobalAliases.clear();
    recentScripts.length = 0;
  }

  beforeAll(() => {
    savedSettings = structuredClone(Settings);
    savedTerminalHistory = Terminal.outputHistory.slice();
    savedTerminalCurrDir = Terminal.currDir;
    initGameEnvironment();
  });

  beforeEach(() => {
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    Terminal.currDir = "" as Directory;
    resetSingletons();
    setupBasicTestingEnvironment();
    Player.sourceFiles.set(15, 1);
    getDarkscapeNavigator();
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    snackbarSpy = jest.spyOn(SnackbarEvents, "emit").mockImplementation(() => {});
  });

  afterEach(() => {
    jest.useRealTimers();
    resetSingletons();
    Terminal.outputHistory = savedTerminalHistory.slice();
    Terminal.currDir = savedTerminalCurrDir;
    jest.restoreAllMocks();
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
  });

  test("opening a cache with a leading slash consumes it atomically and blocks infinite reward farming", () => {
    const host = getFirstDarknetServerAdjacentToDarkWeb();
    const server = getDarknetServerOrThrow(host);
    server.caches = [];
    const cacheFile = addCacheOrThrow(server, false, "loot");
    const ns = getNS(host);

    // Rewards array has 4 entries for non-.d.cache when DarknetMoneyMultiplier != 0:
    // [program/stock, stock, dataFile, money] -> 0.99 deterministically picks money reward.
    jest.spyOn(Math, "random").mockReturnValue(0.99);

    const moneyBefore = Player.money;
    const karmaBefore = Player.karma;
    const expectedKarmaLoss = server.difficulty + 1;

    const first = ns.dnet.openCache(`/${cacheFile}`, true);
    expect(first.success).toBe(true);
    expect(first.money).toBeDefined();
    expect(first.money ?? 0).toBeGreaterThan(0);
    expect(first.karmaLoss).toBe(-expectedKarmaLoss);
    expect(Player.money).toBe(moneyBefore + (first.money ?? 0));
    expect(Player.karma).toBe(karmaBefore - expectedKarmaLoss);

    // Cache MUST be removed from both server.caches and ns.ls()
    expect(server.caches).toStrictEqual([]);
    expect(ns.ls(host, ".cache")).toStrictEqual([]);

    // Re-opening via leading slash or canonical path MUST throw and grant nothing
    const moneyAfterFirst = Player.money;
    const karmaAfterFirst = Player.karma;
    expect(() => ns.dnet.openCache(`/${cacheFile}`, true)).toThrow("Cache file not found");
    expect(() => ns.dnet.openCache(cacheFile, true)).toThrow("Cache file not found");
    expect(Player.money).toBe(moneyAfterFirst);
    expect(Player.karma).toBe(karmaAfterFirst);
  });

  test("opening a Labyrinth cache with a leading slash consumes it once and prevents infinite augmentation / The Thread exploit", () => {
    const lab = getLabyrinthDetails().lab;
    if (!lab) {
      throw new Error("Expected active Labyrinth server in Darknet");
    }
    expect(lab.hostname).toBe(SpecialServers.NormalLab);
    lab.caches = [];
    const labCache = addCacheOrThrow(lab, false, LAB_CACHE_NAME);
    const ns = getNS(lab.hostname);

    expect(Player.queuedAugmentations).toStrictEqual([]);

    const first = ns.dnet.openCache(`/${labCache}`, true);
    expect(first.success).toBe(true);
    expect(first.augmentationName).toBe(AugmentationName.TheBrokenWings);
    expect(lab.caches).toStrictEqual([]);
    expect(Player.queuedAugmentations.map((aug) => aug.name)).toStrictEqual([AugmentationName.TheBrokenWings]);

    // Previously, a second call with "/the_great_work_..." succeeded infinitely and queued unlimited The Thread levels
    expect(() => ns.dnet.openCache(`/${labCache}`, true)).toThrow("Cache file not found");
    expect(() => ns.dnet.openCache(labCache, true)).toThrow("Cache file not found");
    expect(Player.queuedAugmentations.map((aug) => aug.name)).toStrictEqual([AugmentationName.TheBrokenWings]);
    expect(Player.queuedAugmentations.some((aug) => aug.name === AugmentationName.TheThread)).toBe(false);
  });

  test("opening genuine BonusLab The Thread caches with normalized path variants grants one level per cache, never infinite levels", () => {
    const prerequisiteAugs: readonly AugmentationName[] = [
      AugmentationName.TheBrokenWings,
      AugmentationName.TheBoots,
      AugmentationName.TheHammer,
      AugmentationName.TheStaff,
      AugmentationName.TheLaw,
      AugmentationName.TheSword,
      AugmentationName.TheRedPill,
    ];
    for (const aug of prerequisiteAugs) {
      Player.augmentations.push(new PlayerOwnedAugmentation(aug));
    }

    // Rebuild Darknet so SpecialServers.BonusLab is actually spawned (do not fall back to NormalLab)
    clearDarknet();
    populateDarknet();

    const lab = getLabyrinthDetails().lab;
    if (!lab) {
      throw new Error("Expected active BonusLab server after repopulating Darknet");
    }
    expect(lab.hostname).toBe(SpecialServers.BonusLab);
    lab.caches = [];

    // BonusLab spawns 3 The Thread caches when installedThreadLevel < 9
    const cache1 = addCacheOrThrow(lab, false, LAB_CACHE_NAME);
    const cache2 = addCacheOrThrow(lab, false, LAB_CACHE_NAME);
    const cache3 = addCacheOrThrow(lab, false, LAB_CACHE_NAME);
    const ns = getNS(lab.hostname);

    const open1 = ns.dnet.openCache(`/${cache1}`, true);
    expect(open1.success).toBe(true);
    expect(open1.augmentationName).toBe(AugmentationName.TheThread);
    expect(lab.caches).toStrictEqual([cache2, cache3]);

    // Re-opening cache1 repeatedly must fail and never grant extra levels
    for (let i = 0; i < 5; i++) {
      expect(() => ns.dnet.openCache(`/${cache1}`, true)).toThrow("Cache file not found");
    }
    expect(
      Player.queuedAugmentations.filter((aug) => aug.name === AugmentationName.TheThread).map((aug) => aug.level),
    ).toStrictEqual([1]);

    // Remaining BonusLab caches still consume cleanly once each via ./ and canonical paths
    const open2 = ns.dnet.openCache(`./${cache2}`, true);
    const open3 = ns.dnet.openCache(cache3, true);
    expect(open2.augmentationName).toBe(AugmentationName.TheThread);
    expect(open3.augmentationName).toBe(AugmentationName.TheThread);
    expect(lab.caches).toStrictEqual([]);
    expect(
      Player.queuedAugmentations.filter((aug) => aug.name === AugmentationName.TheThread).map((aug) => aug.level),
    ).toStrictEqual([1, 2, 3]);

    expect(() => ns.dnet.openCache(`/${cache2}`, true)).toThrow("Cache file not found");
    expect(() => ns.dnet.openCache(`/${cache3}`, true)).toThrow("Cache file not found");
  });

  test.each([
    ["leading slash", (f: string) => `/${f}`],
    ["dot-slash relative", (f: string) => `./${f}`],
    ["nested dot-slash relative", (f: string) => `././${f}`],
    ["single parent traversal", (f: string) => `sub/../${f}`],
    ["nested parent traversal", (f: string) => `a/b/../../${f}`],
  ])("normalized variant (%s) consumes cache atomically and rejects re-opening", (_label, formatInput) => {
    const host = getFirstDarknetServerAdjacentToDarkWeb();
    const server = getDarknetServerOrThrow(host);
    server.caches = [];
    const cacheFile = addCacheOrThrow(server, false, "variant");
    const ns = getNS(host);
    const inputPath = formatInput(cacheFile);

    const result = ns.dnet.openCache(inputPath, true);
    expect(result.success).toBe(true);
    expect(server.caches).toStrictEqual([]);

    expect(() => ns.dnet.openCache(inputPath, true)).toThrow("Cache file not found");
    expect(() => ns.dnet.openCache(cacheFile, true)).toThrow("Cache file not found");
  });

  test("path traversal containing LAB_CACHE_NAME cannot spoof a Labyrinth augmentation reward for a non-lab cache", () => {
    const lab = getLabyrinthDetails().lab;
    if (!lab) {
      throw new Error("Expected active Labyrinth server in Darknet");
    }
    lab.caches = [];
    const normalCache = addCacheOrThrow(lab, false, "decoy");
    const ns = getNS(lab.hostname);

    // Deterministic money reward when non-lab cache is evaluated using its canonical path
    jest.spyOn(Math, "random").mockReturnValue(0.99);

    const spoofedPath = `${LAB_CACHE_NAME}/../${normalCache}`;
    const result = ns.dnet.openCache(spoofedPath, true);

    expect(result.success).toBe(true);
    expect(result.augmentationName).toBeUndefined();
    expect(result.money ?? 0).toBeGreaterThan(0);
    expect(Player.queuedAugmentations).toStrictEqual([]);
    expect(lab.caches).toStrictEqual([]);
    expect(() => ns.dnet.openCache(spoofedPath, true)).toThrow("Cache file not found");
    expect(() => ns.dnet.openCache(normalCache, true)).toThrow("Cache file not found");
  });

  test("phishing cache (*.d.cache) opened with leading slash retains CCT eligibility and is consumed atomically", () => {
    const host = getFirstDarknetServerAdjacentToDarkWeb();
    const server = getDarknetServerOrThrow(host);
    server.caches = [];
    server.difficulty = 20;
    DarknetState.lastCctRewardTime = new Date(0);

    const phishingCache = addCacheOrThrow(server, true, "phish");
    expect(phishingCache.endsWith(".d.cache")).toBe(true);
    const ns = getNS(host);

    // For .d.cache with DarknetMoneyMultiplier != 0, rewards has 5 entries:
    // [program/stock, stock, dataFile, cct, money] -> 0.65 picks index 3 (getCCTReward)
    // and inside getCCTReward yields floor(20*0.1 - 1.5 + 0.65*3) = 2 contracts.
    jest.spyOn(Math, "random").mockReturnValue(0.65);

    const result = ns.dnet.openCache(`/${phishingCache}`, true);
    expect(result.success).toBe(true);
    expect(result.contractFilePaths).toBeDefined();
    expect(result.contractFilePaths?.length ?? 0).toBeGreaterThanOrEqual(1);
    expect(server.caches).toStrictEqual([]);

    const contractsAfterFirst = GetAllServers(true).reduce((sum, s) => sum + s.contracts.length, 0);
    expect(() => ns.dnet.openCache(`/${phishingCache}`, true)).toThrow("Cache file not found");
    const contractsAfterSecond = GetAllServers(true).reduce((sum, s) => sum + s.contracts.length, 0);
    expect(contractsAfterSecond).toBe(contractsAfterFirst);
  });

  test("selective removal preserves sibling caches and logs canonical path", () => {
    const host = getFirstDarknetServerAdjacentToDarkWeb();
    const server = getDarknetServerOrThrow(host);
    server.caches = [];
    const cacheA = addCacheOrThrow(server, false, "alpha");
    const cacheB = addCacheOrThrow(server, false, "beta");

    const { ws, ns } = getWorkerScriptAndNS(host);

    const resA = ns.dnet.openCache(`/${cacheA}`, true);
    expect(resA.success).toBe(true);
    expect(server.caches).toStrictEqual([cacheB]);
    expect(
      ws.scriptRef.logs.some((line) => typeof line === "string" && line.includes(`Data file ${cacheA} opened.`)),
    ).toBe(true);

    expect(() => ns.dnet.openCache(`/${cacheA}`, true)).toThrow("Cache file not found");
    expect(server.caches).toStrictEqual([cacheB]);

    const resB = ns.dnet.openCache(cacheB, true);
    expect(resB.success).toBe(true);
    expect(server.caches).toStrictEqual([]);
    expect(() => ns.dnet.openCache(cacheB, true)).toThrow("Cache file not found");
  });

  test("duplicate slashes, malformed paths, and missing caches throw without mutating caches or player state", () => {
    const host = getFirstDarknetServerAdjacentToDarkWeb();
    const server = getDarknetServerOrThrow(host);
    server.caches = [];
    const existing = addCacheOrThrow(server, false, "keep");
    const ns = getNS(host);

    const moneyBefore = Player.money;
    const karmaBefore = Player.karma;

    const invalidPaths = [
      `//${existing}`,
      `///${existing}`,
      `/./${existing}`,
      `../${existing}`,
      "",
      "/",
      "//",
      ".cache",
      "/.cache",
      "plain.txt",
      "fake.cache.txt",
      `${existing}/`,
      "wild*.cache",
      ` ${existing}`,
      `${existing} `,
    ];
    for (const bad of invalidPaths) {
      expect(() => ns.dnet.openCache(bad, true)).toThrow("Invalid cache file");
    }

    const missingPaths = ["missing_123.cache", "/missing_123.cache", "./missing_123.cache", "a/../missing_123.cache"];
    for (const missing of missingPaths) {
      expect(() => ns.dnet.openCache(missing, true)).toThrow("Cache file not found");
    }

    expect(server.caches).toStrictEqual([existing]);
    expect(Player.money).toBe(moneyBefore);
    expect(Player.karma).toBe(karmaBefore);
  });

  test("prototype keys and non-string arguments are handled safely without false hits or crashes", () => {
    const host = getFirstDarknetServerAdjacentToDarkWeb();
    const server = getDarknetServerOrThrow(host);
    server.caches = [];
    const ns = getNS(host);

    const protoKeys = [
      "__proto__.cache",
      "/__proto__.cache",
      "constructor.cache",
      "/constructor.cache",
      "toString.cache",
      "/toString.cache",
      "valueOf.cache",
      "hasOwnProperty.cache",
    ];
    for (const key of protoKeys) {
      expect(() => ns.dnet.openCache(key, true)).toThrow("Cache file not found");
    }

    // Genuine cache whose prefix matches a prototype key still opens and deletes cleanly
    const protoCache = addCacheOrThrow(server, false, "__proto__");
    const protoRes = ns.dnet.openCache(`/${protoCache}`, true);
    expect(protoRes.success).toBe(true);
    expect(server.caches).toStrictEqual([]);
    expect(() => ns.dnet.openCache(`/${protoCache}`, true)).toThrow("Cache file not found");

    // Non-string arguments
    const dnetRaw = ns.dnet as unknown as { openCache: (fileName: unknown, suppressToast?: unknown) => unknown };
    expect(() => dnetRaw.openCache(null)).toThrow("fileName");
    expect(() => dnetRaw.openCache(undefined)).toThrow("fileName");
    expect(() => dnetRaw.openCache({})).toThrow("fileName");
    expect(() => dnetRaw.openCache(["foo.cache"])).toThrow("fileName");
    expect(() => dnetRaw.openCache(true)).toThrow("fileName");
    // helpers.string coerces numbers to string, which fails .cache extension validation
    expect(() => dnetRaw.openCache(123)).toThrow("Invalid cache file");
  });

  test("suppressToast flag controls snackbar emission and host/access preconditions are enforced", () => {
    const host = getFirstDarknetServerAdjacentToDarkWeb();
    const server = getDarknetServerOrThrow(host);
    server.caches = [];
    const cache1 = addCacheOrThrow(server, false, "toast1");
    const cache2 = addCacheOrThrow(server, false, "toast2");
    const ns = getNS(host);

    ns.dnet.openCache(`/${cache1}`, false);
    expect(snackbarSpy).toHaveBeenCalledTimes(1);

    ns.dnet.openCache(`/${cache2}`, true);
    expect(snackbarSpy).toHaveBeenCalledTimes(1);

    // Non-darknet server precondition
    const nsHome = getNS(SpecialServers.Home);
    expect(() => nsHome.dnet.openCache("/anything.cache", true)).toThrow(
      "This API can only be used on a darknet server",
    );

    // Darknet access precondition (remove SF15 and DarkscapeNavigator.exe)
    Player.sourceFiles.delete(15);
    const home = Player.getHomeComputer();
    home.programs = home.programs.filter((p) => p !== CompletedProgramName.darkscape);
    const cache3 = addCacheOrThrow(server, false, "locked");
    expect(() => ns.dnet.openCache(`/${cache3}`, true)).toThrow("You do not have access to the dnet api");
    expect(server.caches).toStrictEqual([cache3]);
  });

  test("subdirectory script resolves root caches consistently and consumes them atomically", () => {
    const host = getFirstDarknetServerAdjacentToDarkWeb();
    const server = getDarknetServerOrThrow(host);
    server.caches = [];
    const c1 = addCacheOrThrow(server, false, "sub1");
    const c2 = addCacheOrThrow(server, false, "sub2");
    const c3 = addCacheOrThrow(server, false, "sub3");
    const c4 = addCacheOrThrow(server, false, "sub4");

    const nsSub = getNSAtScriptPath(host, "sub/looter.js" as ScriptFilePath);

    expect(nsSub.dnet.openCache(`/${c1}`, true).success).toBe(true);
    expect(nsSub.dnet.openCache(`./${c2}`, true).success).toBe(true);
    expect(nsSub.dnet.openCache(c3, true).success).toBe(true);
    expect(server.caches).toStrictEqual([c4]);

    expect(() => nsSub.dnet.openCache(`/${c1}`, true)).toThrow("Cache file not found");
    expect(() => nsSub.dnet.openCache(`./${c2}`, true)).toThrow("Cache file not found");
    expect(() => nsSub.dnet.openCache(c3, true)).toThrow("Cache file not found");

    // Cache resolution intentionally uses root base "", so escaping above root fails without mutating caches
    expect(() => nsSub.dnet.openCache(`../${c4}`, true)).toThrow("Invalid cache file");
    expect(server.caches).toStrictEqual([c4]);
  });

  test("duplicate canonical cache entries in server.caches are all cleared atomically on first open", () => {
    const host = getFirstDarknetServerAdjacentToDarkWeb();
    const server = getDarknetServerOrThrow(host);
    server.caches = [];
    const cacheA = addCacheOrThrow(server, false, "dupA");
    const cacheB = addCacheOrThrow(server, false, "dupB");
    server.caches = [cacheA, cacheA, cacheB];

    const ns = getNS(host);
    const result = ns.dnet.openCache(`/${cacheA}`, true);
    expect(result.success).toBe(true);
    expect(server.caches).toStrictEqual([cacheB]);
    expect(() => ns.dnet.openCache(`/${cacheA}`, true)).toThrow("Cache file not found");
    expect(() => ns.dnet.openCache(cacheA, true)).toThrow("Cache file not found");
  });

  test("Terminal run /cache and subdirectory ../cache consume atomically and block subsequent openCache", async () => {
    jest.useFakeTimers({ doNotFake: [...DO_NOT_FAKE_EXCEPT_TIMEOUT] });
    const host = getFirstDarknetServerAdjacentToDarkWeb();
    const server = getDarknetServerOrThrow(host);
    server.hasAdminRights = true;
    server.caches = [];
    const cache1 = addCacheOrThrow(server, false, "term1");
    const cache2 = addCacheOrThrow(server, false, "term2");
    const ns = getNS(host);

    jest.spyOn(Math, "random").mockReturnValue(0.99);

    // 1. Terminal `run /cache1` from root
    const action1 = runTerminalCommand([`/${cache1}`], server);
    expect(action1).toBeDefined();
    jest.advanceTimersByTime(4000);
    await action1?.finished;
    expect(server.caches).toStrictEqual([cache2]);
    expect(() => ns.dnet.openCache(`/${cache1}`, true)).toThrow("Cache file not found");

    // 2. Terminal `run ../cache2` from subdirectory
    Terminal.currDir = "sub/" as Directory;
    const action2 = runTerminalCommand([`../${cache2}`], server);
    expect(action2).toBeDefined();
    jest.advanceTimersByTime(4000);
    await action2?.finished;
    expect(server.caches).toStrictEqual([]);
    expect(() => ns.dnet.openCache(`/${cache2}`, true)).toThrow("Cache file not found");
  });

  test("race between Terminal run /cache and ns.dnet.openCache('/...') grants exactly one reward", async () => {
    jest.useFakeTimers({ doNotFake: [...DO_NOT_FAKE_EXCEPT_TIMEOUT] });
    const host = getFirstDarknetServerAdjacentToDarkWeb();
    const server = getDarknetServerOrThrow(host);
    server.hasAdminRights = true;
    server.caches = [];
    const cache = addCacheOrThrow(server, false, "race");
    const ns = getNS(host);

    jest.spyOn(Math, "random").mockReturnValue(0.99);
    const errorSpy = jest.spyOn(Terminal, "error");
    const moneyBefore = Player.money;
    const karmaBefore = Player.karma;
    const expectedKarmaLoss = server.difficulty + 1;

    // Start Terminal 4s timedAction for `run /cache`
    const terminalAction = runTerminalCommand([`/${cache}`], server);
    expect(terminalAction).toBeDefined();

    // Mid-flight, script consumes the cache via leading-slash openCache
    const scriptResult = ns.dnet.openCache(`/${cache}`, true);
    expect(scriptResult.success).toBe(true);
    expect(scriptResult.money ?? 0).toBeGreaterThan(0);
    expect(server.caches).toStrictEqual([]);

    const moneyAfterScript = Player.money;
    const karmaAfterScript = Player.karma;
    expect(moneyAfterScript).toBe(moneyBefore + (scriptResult.money ?? 0));
    expect(karmaAfterScript).toBe(karmaBefore - expectedKarmaLoss);

    // When Terminal's 4s timer completes, it must see the cache is already gone and grant nothing
    jest.advanceTimersByTime(4000);
    await terminalAction?.finished;

    expect(errorSpy).toHaveBeenCalledWith(`Cache file not found: ${cache} on server ${server.hostname}`);
    expect(Player.money).toBe(moneyAfterScript);
    expect(Player.karma).toBe(karmaAfterScript);
    expect(server.caches).toStrictEqual([]);
  });
});
