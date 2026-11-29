/**
 * Lightweight zero-cycle Darknet state & feature-flag public facade (Layer 4).
 *
 * MUST import ONLY `../models/DarknetStateStore` and `../DarknetFeatureFlags`
 * so back-edged subsystems (NetscriptHelpers, StockMarket, DevMenu) never form
 * cross-subsystem dependency cycles.
 */
export {
  addStockPromotion,
  cleanupDarknetPidState,
  getDarknetVolatilityMult,
  getMigrationProgress,
  getNextMutationPromise,
  getShowFullNetwork,
  hasUsedHeartbleed,
  isAuthenticated,
  isDarknetServerOffline,
  markHeartbleedUsed,
  notifyDarknetStateChanged,
  scaleDarknetVolatilityIncreases,
  setMigrationProgress,
  setNetworkViewport,
  setOpenServer,
  setShowFullNetwork,
  setZoomIndex,
  storeDarknetCycles,
} from "../models/DarknetStateStore";

export {
  DARKNET_FLAG_DEFAULTS,
  getAllDarknetFlags,
  isDarknetFeatureFlag,
  isDarknetFlagEnabled,
  resetDarknetFlags,
  setDarknetFlag,
  withDarknetFlag,
  withDarknetFlagAsync,
  type DarknetFeatureFlag,
} from "../DarknetFeatureFlags";
