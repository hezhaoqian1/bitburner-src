import type { DarknetServer } from "../../Server/DarknetServer";
import { resolveCacheFilePath } from "../../Paths/CacheFilePath";
import { cachePrefixes } from "../models/dictionaryData";

export const generateCacheFilename = (isPhishingCache: boolean, prefix?: string) => {
  const filenamePrefix = prefix ?? cachePrefixes[Math.floor(Math.random() * cachePrefixes.length)];
  const suffix = isPhishingCache ? ".d.cache" : ".cache";
  return resolveCacheFilePath(`${filenamePrefix}_${Math.random().toString().substring(2, 5)}${suffix}`);
};

export const addCacheToServer = (server: DarknetServer, isPhishingCache: boolean, prefix?: string) => {
  const cacheFilename = generateCacheFilename(isPhishingCache, prefix);
  if (!cacheFilename) {
    return { success: false, message: `Cannot generate path. prefix: ${prefix}` };
  }
  if (server.caches.includes(cacheFilename)) {
    return { success: false, message: `Duplicate cache file: ${cacheFilename}` };
  }
  server.caches.push(cacheFilename);
  return { success: true, cacheFilename };
};
