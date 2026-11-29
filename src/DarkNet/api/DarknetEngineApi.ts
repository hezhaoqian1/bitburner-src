/**
 * Engine, Save/Load, Prestige, and Achievements public facade for Darknet (Layer 4).
 */
export { clearDarknet, initDarkwebServer, populateDarknet } from "../controllers/NetworkGenerator";
export {
  getDarknetNetworkDiagnostics,
  processDarknet,
  type DarknetNetworkDiagnosticsReport,
} from "../controllers/NetworkMovement";
export { getRewardFromCache } from "../effects/cacheFiles";
export {
  calculateStockPromotionAmount,
  getDarkscapeNavigator,
  getMigrationInductionDuration,
  getMultiplierFromCharisma,
  getSetStasisLinkDuration,
  getStockPromotionSpeed,
} from "../effects/effects";
export { getRamReallocationSpeed } from "../effects/ramblock";
export { getDarkNetSave, loadDarkNet, type DarknetSaveFormat } from "../effects/SaveLoad";
export { handleStormSeed } from "../effects/webstorm";
export {
  hasUsedHeartbleed,
  notifyDarknetStateChanged,
  prestigeDarknetState,
  storeDarknetCycles,
} from "../models/DarknetStateStore";
export { hasDarknetAccess } from "../utils/darknetAuthUtils";
export {
  analyzeDarknetTopologyHealth,
  computeDarknetRelayCacheBonus,
  computeDarknetRelayMigrationBonus,
  computeDarknetRelayPhishingBonus,
  computeDarknetRelayRamReallocBonus,
  computeDarknetRelayStasisBonus,
  computeDarknetRelayStatus,
  computeDarknetRelayStockPromoBonus,
  computeDarknetSignalRelayBonus,
  findDarknetShortestPath,
  getAllMovableDarknetServers,
  type DarknetPathOptions,
  type DarknetPathResult,
  type DarknetRelayCacheBonus,
  type DarknetRelayMigrationBonus,
  type DarknetRelayPhishingBonus,
  type DarknetRelayRamReallocBonus,
  type DarknetRelayStasisBonus,
  type DarknetRelayStatusSnapshot,
  type DarknetRelayStockPromoBonus,
  type DarknetSignalRelayBonus,
  type DarknetTopologyHealthSnapshot,
} from "../utils/darknetNetworkUtils";
export {
  computeDarknetRelayMigrationBonusInGraph,
  computeDarknetRelayPhishingBonusInGraph,
  computeDarknetRelayRamReallocBonusInGraph,
  computeDarknetRelayStasisBonusInGraph,
  computeDarknetRelayStatusInGraph,
  computeDarknetRelayStockPromoBonusInGraph,
  formatDarknetRelayMigrationDetail,
  formatDarknetRelayPhishingDetail,
  formatDarknetRelayRamReallocDetail,
  formatDarknetRelayStasisDetail,
  formatDarknetRelayStockPromoDetail,
} from "../utils/darknetPathfinding";
