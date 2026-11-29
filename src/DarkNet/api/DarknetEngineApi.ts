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
  getHeartbleedDuration,
  getHeartbleedLogCaptureCount,
  getLabyrinthRadarRange,
  getLabyrinthReconDuration,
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
  analyzeDarknetRelayBackbone,
  analyzeDarknetTopologyHealth,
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
  findDarknetShortestPath,
  getAllMovableDarknetServers,
  planDarknetRelayChain,
  planDarknetRelaySwap,
  recommendNextDarknetRelayAnchor,
  type DarknetPathOptions,
  type DarknetPathResult,
  type DarknetRelayAnchorOptions,
  type DarknetRelayAnchorRecommendation,
  type DarknetRelayBackboneAnalysis,
  type DarknetRelayBackboneNode,
  type DarknetRelayCacheBonus,
  type DarknetRelayChainPlan,
  type DarknetRelayChainPlanOptions,
  type DarknetRelayChainStep,
  type DarknetRelayHeartbleedBonus,
  type DarknetRelayLabyrinthBonus,
  type DarknetRelayMigrationBonus,
  type DarknetRelayPhishingBonus,
  type DarknetRelayRamReallocBonus,
  type DarknetRelayStasisBonus,
  type DarknetRelayStatusSnapshot,
  type DarknetRelayStockPromoBonus,
  type DarknetRelayStormShieldBonus,
  type DarknetRelaySwapOptions,
  type DarknetRelaySwapPlan,
  type DarknetSignalRelayBonus,
  type DarknetTopologyHealthSnapshot,
} from "../utils/darknetNetworkUtils";
export {
  analyzeDarknetRelayBackboneInGraph,
  computeDarknetRelayHeartbleedBonusInGraph,
  computeDarknetRelayLabyrinthBonusInGraph,
  computeDarknetRelayMigrationBonusInGraph,
  computeDarknetRelayPhishingBonusInGraph,
  computeDarknetRelayRamReallocBonusInGraph,
  computeDarknetRelayStasisBonusInGraph,
  computeDarknetRelayStatusInGraph,
  computeDarknetRelayStockPromoBonusInGraph,
  computeDarknetRelayStormShieldInGraph,
  formatDarknetRelayHeartbleedDetail,
  formatDarknetRelayLabyrinthDetail,
  formatDarknetRelayMigrationDetail,
  formatDarknetRelayPhishingDetail,
  formatDarknetRelayRamReallocDetail,
  formatDarknetRelayStasisDetail,
  formatDarknetRelayStockPromoDetail,
  formatDarknetRelayStormShieldDetail,
  planDarknetRelayChainInGraph,
  planDarknetRelaySwapInGraph,
  recommendNextDarknetRelayAnchorInGraph,
} from "../utils/darknetPathfinding";
