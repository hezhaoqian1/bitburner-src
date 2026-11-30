/**
 * Default-OFF experimental feature flags for Darknet convergence (DEC-027).
 *
 * Layer 0 leaf module: MUST remain dependency-free (zero imports) and MUST NOT
 * persist into save-file schemas.
 */
export const DARKNET_FLAG_DEFAULTS = Object.freeze({
  idempotentDarknetLoadPreserveTopology: false,
  strictDarknetTargetValidation: false,
  fixedDarknetGridAdjacencyMath: false,
  darknetDiagnostics: false,
  darknetSignalRelay: false,
  darknetRelayCacheBoost: false,
  darknetRelayPhishingBoost: false,
  darknetRelayRamReallocBoost: false,
  darknetRelayMigrationBoost: false,
  darknetRelayStockPromoBoost: false,
  darknetRelayStasisAccel: false,
  darknetRelayHeartbleedBoost: false,
  darknetRelayStormShield: false,
  darknetRelayLabyrinthBoost: false,
  darknetRelayTopologyOverlay: false,
  darknetRelayAuthBonus: false,
} as const);

export type DarknetFeatureFlag = keyof typeof DARKNET_FLAG_DEFAULTS;

const GLOBAL_FLAGS_KEY = "__DARKNET_FLAGS__";

interface DarknetGlobalFlagsHost {
  __DARKNET_FLAGS__?: unknown;
}

const runtimeOverrides = new Map<DarknetFeatureFlag, boolean>();

export function isDarknetFeatureFlag(key: string): key is DarknetFeatureFlag {
  return Object.hasOwn(DARKNET_FLAG_DEFAULTS, key);
}

function readGlobalDarknetFlag(flag: DarknetFeatureFlag): boolean | undefined {
  if (!Object.hasOwn(globalThis, GLOBAL_FLAGS_KEY)) {
    return undefined;
  }
  const hook: unknown = (globalThis as DarknetGlobalFlagsHost).__DARKNET_FLAGS__;
  if (hook === null || typeof hook !== "object" || !Object.hasOwn(hook, flag)) {
    return undefined;
  }
  const value: unknown = (hook as Readonly<Partial<Record<DarknetFeatureFlag, unknown>>>)[flag];
  return typeof value === "boolean" ? value : undefined;
}

export function isDarknetFlagEnabled(flag: DarknetFeatureFlag): boolean {
  if (!isDarknetFeatureFlag(flag)) {
    return false;
  }
  const runtimeValue = runtimeOverrides.get(flag);
  if (runtimeValue !== undefined) {
    return runtimeValue;
  }
  const globalValue = readGlobalDarknetFlag(flag);
  if (globalValue !== undefined) {
    return globalValue;
  }
  return DARKNET_FLAG_DEFAULTS[flag];
}

export function setDarknetFlag(flag: DarknetFeatureFlag, enabled: boolean): void {
  if (!isDarknetFeatureFlag(flag) || typeof enabled !== "boolean") {
    return;
  }
  runtimeOverrides.set(flag, enabled);
}

export function resetDarknetFlags(): void {
  runtimeOverrides.clear();
}

export function getAllDarknetFlags(): Record<DarknetFeatureFlag, boolean> {
  return {
    idempotentDarknetLoadPreserveTopology: isDarknetFlagEnabled("idempotentDarknetLoadPreserveTopology"),
    strictDarknetTargetValidation: isDarknetFlagEnabled("strictDarknetTargetValidation"),
    fixedDarknetGridAdjacencyMath: isDarknetFlagEnabled("fixedDarknetGridAdjacencyMath"),
    darknetDiagnostics: isDarknetFlagEnabled("darknetDiagnostics"),
    darknetSignalRelay: isDarknetFlagEnabled("darknetSignalRelay"),
    darknetRelayCacheBoost: isDarknetFlagEnabled("darknetRelayCacheBoost"),
    darknetRelayPhishingBoost: isDarknetFlagEnabled("darknetRelayPhishingBoost"),
    darknetRelayRamReallocBoost: isDarknetFlagEnabled("darknetRelayRamReallocBoost"),
    darknetRelayMigrationBoost: isDarknetFlagEnabled("darknetRelayMigrationBoost"),
    darknetRelayStockPromoBoost: isDarknetFlagEnabled("darknetRelayStockPromoBoost"),
    darknetRelayStasisAccel: isDarknetFlagEnabled("darknetRelayStasisAccel"),
    darknetRelayHeartbleedBoost: isDarknetFlagEnabled("darknetRelayHeartbleedBoost"),
    darknetRelayStormShield: isDarknetFlagEnabled("darknetRelayStormShield"),
    darknetRelayLabyrinthBoost: isDarknetFlagEnabled("darknetRelayLabyrinthBoost"),
    darknetRelayTopologyOverlay: isDarknetFlagEnabled("darknetRelayTopologyOverlay"),
    darknetRelayAuthBonus: isDarknetFlagEnabled("darknetRelayAuthBonus"),
  };
}

export function withDarknetFlag<T>(flag: DarknetFeatureFlag, enabled: boolean, fn: () => T): T {
  if (!isDarknetFeatureFlag(flag) || typeof enabled !== "boolean") {
    return fn();
  }
  const hadPrevious = runtimeOverrides.has(flag);
  const previousValue = runtimeOverrides.get(flag);
  runtimeOverrides.set(flag, enabled);
  try {
    return fn();
  } finally {
    if (hadPrevious && previousValue !== undefined) {
      runtimeOverrides.set(flag, previousValue);
    } else {
      runtimeOverrides.delete(flag);
    }
  }
}

export async function withDarknetFlagAsync<T>(
  flag: DarknetFeatureFlag,
  enabled: boolean,
  fn: () => Promise<T>,
): Promise<T> {
  if (!isDarknetFeatureFlag(flag) || typeof enabled !== "boolean") {
    return await fn();
  }
  const hadPrevious = runtimeOverrides.has(flag);
  const previousValue = runtimeOverrides.get(flag);
  runtimeOverrides.set(flag, enabled);
  try {
    return await fn();
  } finally {
    if (hadPrevious && previousValue !== undefined) {
      runtimeOverrides.set(flag, previousValue);
    } else {
      runtimeOverrides.delete(flag);
    }
  }
}
