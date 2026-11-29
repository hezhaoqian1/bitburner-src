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
export { getDarkscapeNavigator, getMultiplierFromCharisma } from "../effects/effects";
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
  computeDarknetRelayPhishingBonus,
  computeDarknetRelayRamReallocBonus,
  computeDarknetSignalRelayBonus,
  findDarknetShortestPath,
  getAllMovableDarknetServers,
  type DarknetPathOptions,
  type DarknetPathResult,
  type DarknetRelayCacheBonus,
  type DarknetRelayPhishingBonus,
  type DarknetRelayRamReallocBonus,
  type DarknetSignalRelayBonus,
  type DarknetTopologyHealthSnapshot,
} from "../utils/darknetNetworkUtils";
export {
  computeDarknetRelayPhishingBonusInGraph,
  computeDarknetRelayRamReallocBonusInGraph,
  formatDarknetRelayPhishingDetail,
  formatDarknetRelayRamReallocDetail,
} from "../utils/darknetPathfinding";
