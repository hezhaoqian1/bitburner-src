import { Player } from "@player";
import { clearDarknet, populateDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { encodeNumberInBaseN, parseBaseNNumberString } from "../../src/DarkNet/controllers/ServerGenerator";
import { prestigeDarknetState } from "../../src/DarkNet/models/DarknetStateStore";
import { addCacheToServer } from "../../src/DarkNet/utils/darknetCacheUtils";
import { LAB_CACHE_NAME } from "../../src/DarkNet/utils/darknetLabyrinthMeta";
import { getDarknetServerOrThrow } from "../../src/DarkNet/utils/darknetServerUtils";
import { resolveCacheFilePath } from "../../src/Paths/CacheFilePath";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import {
  fixDoImportIssue,
  getFirstDarknetServerAdjacentToDarkWeb,
  getNS,
  initGameEnvironment,
  setupBasicTestingEnvironment,
} from "../jest/Utilities";

fixDoImportIssue();

describe("Wave Q20-B: Darknet Base-N Exact Powers, ns.fileExists(.cache) & Cache Collision Retry", () => {
  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    prestigeDarknetState(true);
    setupBasicTestingEnvironment();
    Player.sourceFiles.set(15, 1);
    clearDarknet();
    populateDarknet();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    clearDarknet();
    prestigeDarknetState(true);
  });

  test("Q20-B1: encodeNumberInBaseN encodes exact integer and fractional powers without 1-ULP illegal digits while preserving fractional-base behavior", () => {
    // Classic IEEE-754 log(n)/log(base) 1-ULP underflow cases that previously emitted digits >= base (e.g. "300", "A00")
    expect(encodeNumberInBaseN(27, 3)).toBe("1000");
    expect(encodeNumberInBaseN(243, 3)).toBe("100000");
    expect(encodeNumberInBaseN(729, 9)).toBe("1000");
    expect(encodeNumberInBaseN(1000, 10)).toBe("1000");
    expect(encodeNumberInBaseN(1728, 12)).toBe("1000");
    expect(encodeNumberInBaseN(2197, 13)).toBe("1000");
    expect(encodeNumberInBaseN(125, 5)).toBe("1000");
    expect(encodeNumberInBaseN(343, 7)).toBe("1000");

    // Exhaustive sweep across every integer base 2..36 and exact powers up to 1e9
    const alphabet = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    for (let base = 2; base <= 36; base++) {
      let value = 1;
      for (let exp = 0; value <= 1e9; exp++) {
        const encoded = encodeNumberInBaseN(value, base);
        expect(encoded).toBe(`1${"0".repeat(exp)}`);
        for (const ch of encoded) {
          const digitVal = alphabet.indexOf(ch);
          expect(digitVal).toBeGreaterThanOrEqual(0);
          expect(digitVal).toBeLessThan(base);
        }
        expect(Number.parseInt(encoded, base)).toBe(value);
        value *= base;
      }
    }

    // Existing fractional-base assertions + exact fractional power boundary
    expect(encodeNumberInBaseN(15, 5.5)).toBe("24");
    expect(encodeNumberInBaseN(16, 5.5)).toBe("25");
    expect(encodeNumberInBaseN(17, 5.5)).toBe("30.24034");
    expect(encodeNumberInBaseN(264, 17.6)).toBe("EH.A9F");
    expect(encodeNumberInBaseN(1.5 ** 3, 1.5)).toBe("1000");

    const piEncoded = encodeNumberInBaseN(100, Math.PI);
    expect(Math.abs(parseBaseNNumberString(piEncoded, Math.PI) - 100)).toBeLessThan(0.01);

    // Non-positive, non-finite, and invalid base guards
    expect(encodeNumberInBaseN(0, 10)).toBe("0");
    expect(encodeNumberInBaseN(-27, 3)).toBe("0");
    expect(encodeNumberInBaseN(Number.NaN, 10)).toBe("0");
    expect(() => encodeNumberInBaseN(10, 1)).toThrow("Invalid base");
    expect(() => encodeNumberInBaseN(10, 37)).toThrow("Invalid base");
  });

  test("Q20-B2: ns.fileExists recognizes Darknet .cache and .d.cache files consistently with ns.ls", () => {
    const host = getFirstDarknetServerAdjacentToDarkWeb();
    const server = getDarknetServerOrThrow(host);
    server.caches = [];

    const normalRes = addCacheToServer(server, false, "probe");
    const phishingRes = addCacheToServer(server, true, "phish");
    expect(normalRes.success).toBe(true);
    expect(phishingRes.success).toBe(true);
    const normalCache = normalRes.cacheFilename;
    const phishingCache = phishingRes.cacheFilename;
    if (!normalCache || !phishingCache) {
      throw new Error("Expected cache filenames to be generated");
    }

    const nsHome = getNS(SpecialServers.Home);
    const nsOnDnet = getNS(host);

    expect(nsHome.ls(host)).toContain(normalCache);
    expect(nsHome.ls(host)).toContain(phishingCache);

    expect(nsHome.fileExists(normalCache, host)).toBe(true);
    expect(nsHome.fileExists(`/${normalCache}`, host)).toBe(true);
    expect(nsHome.fileExists(phishingCache, host)).toBe(true);
    expect(nsHome.fileExists(`/${phishingCache}`, host)).toBe(true);
    expect(nsOnDnet.fileExists(normalCache)).toBe(true);
    expect(nsOnDnet.fileExists(phishingCache)).toBe(true);

    // Missing cache files and non-DarknetServer hosts return false
    expect(nsHome.fileExists("missing_999.cache", host)).toBe(false);
    expect(nsHome.fileExists("missing_999.d.cache", host)).toBe(false);
    expect(nsHome.fileExists(normalCache, SpecialServers.Home)).toBe(false);

    // Removing a cache immediately reflects in ns.fileExists
    server.caches = server.caches.filter((c) => c !== normalCache);
    expect(nsHome.fileExists(normalCache, host)).toBe(false);
    expect(nsHome.fileExists(phishingCache, host)).toBe(true);
  });

  test("Q20-B3: addCacheToServer retries collisions and falls back to deterministic unique suffixes without losing drops while rejecting invalid prefixes", () => {
    const host = getFirstDarknetServerAdjacentToDarkWeb();
    const server = getDarknetServerOrThrow(host);
    server.caches = [];

    // Freeze Math.random to force 100% 3-digit random suffix collisions
    jest.spyOn(Math, "random").mockReturnValue(0.1234);

    // 1. BonusLab 3-cache drop with identical LAB_CACHE_NAME prefix must never drop caches on collision
    const labDrops: string[] = [];
    for (let i = 0; i < 3; i++) {
      const res = addCacheToServer(server, false, LAB_CACHE_NAME);
      expect(res.success).toBe(true);
      if (!res.cacheFilename) {
        throw new Error(`Expected cache filename on drop ${i}`);
      }
      expect(res.cacheFilename).toContain(LAB_CACHE_NAME);
      expect(res.cacheFilename.endsWith(".cache")).toBe(true);
      labDrops.push(res.cacheFilename);
    }
    expect(new Set(labDrops).size).toBe(3);
    expect(server.caches.length).toBe(3);

    // 2. Phishing .d.cache drops with default random prefix also resolve collisions cleanly
    const phish1 = addCacheToServer(server, true);
    const phish2 = addCacheToServer(server, true);
    expect(phish1.success).toBe(true);
    expect(phish2.success).toBe(true);
    expect(phish1.cacheFilename?.endsWith(".d.cache")).toBe(true);
    expect(phish2.cacheFilename?.endsWith(".d.cache")).toBe(true);
    expect(phish1.cacheFilename).not.toBe(phish2.cacheFilename);
    expect(server.caches.length).toBe(5);

    // 3. Deterministic fallback skips already-occupied counter slots
    for (let i = 0; i < 5; i++) {
      const occupied = resolveCacheFilePath(`exhaust_${String(i).padStart(3, "0")}.cache`);
      if (!occupied) {
        throw new Error("Failed to resolve fixture cache path");
      }
      server.caches.push(occupied);
    }
    jest.spyOn(Math, "random").mockReturnValue(0.002);
    const fallbackRes = addCacheToServer(server, false, "exhaust");
    expect(fallbackRes.success).toBe(true);
    expect(fallbackRes.cacheFilename).toBe("exhaust_005.cache");

    // 4. Invalid prefix where resolveCacheFilePath returns null still fails cleanly without mutating server.caches
    const countBeforeInvalid = server.caches.length;
    const invalidRes = addCacheToServer(server, false, "bad*prefix");
    expect(invalidRes.success).toBe(false);
    expect(invalidRes.message).toContain("Cannot generate path");
    expect(server.caches.length).toBe(countBeforeInvalid);
  });
});
