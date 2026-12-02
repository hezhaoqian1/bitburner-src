import type { DarknetServer } from "../../Server/DarknetServer";
import { resolveCacheFilePath } from "../../Paths/CacheFilePath";
import { cachePrefixes } from "../models/dictionaryData";

export const generateCacheFilename = (isPhishingCache: boolean, prefix?: string) => {
  const filenamePrefix = prefix ?? cachePrefixes[Math.floor(Math.random() * cachePrefixes.length)];
  const suffix = isPhishingCache ? ".d.cache" : ".cache";
  return resolveCacheFilePath(`${filenamePrefix}_${Math.random().toString().substring(2, 5)}${suffix}`);
};

const MAX_RANDOM_CACHE_ATTEMPTS = 16;

export const addCacheToServer = (server: DarknetServer, isPhishingCache: boolean, prefix?: string) => {
  const existingCaches = new Set<string>(server.caches);
  for (let attempt = 0; attempt < MAX_RANDOM_CACHE_ATTEMPTS; attempt++) {
    const cacheFilename = generateCacheFilename(isPhishingCache, prefix);
    if (!cacheFilename) {
      return { success: false, message: `Cannot generate path. prefix: ${prefix}` };
    }
    if (!existingCaches.has(cacheFilename)) {
      server.caches.push(cacheFilename);
      return { success: true, cacheFilename };
    }
  }

  const fallbackPrefix = prefix ?? cachePrefixes[0];
  const suffix = isPhishingCache ? ".d.cache" : ".cache";
  for (let counter = 0; counter <= existingCaches.size; counter++) {
    const candidate = resolveCacheFilePath(`${fallbackPrefix}_${String(counter).padStart(3, "0")}${suffix}`);
    if (!candidate) {
      return { success: false, message: `Cannot generate path. prefix: ${prefix}` };
    }
    if (!existingCaches.has(candidate)) {
      server.caches.push(candidate);
      return { success: true, cacheFilename: candidate };
    }
  }

  return { success: false, message: `Cannot generate unique cache path. prefix: ${prefix}` };
};
