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
export { getDarkNetSave, loadDarkNet, type DarknetSaveFormat } from "../effects/SaveLoad";
export { handleStormSeed } from "../effects/webstorm";
export { hasUsedHeartbleed, prestigeDarknetState, storeDarknetCycles } from "../models/DarknetStateStore";
export { hasDarknetAccess } from "../utils/darknetAuthUtils";
export {
  analyzeDarknetTopologyHealth,
  computeDarknetRelayCacheBonus,
  computeDarknetRelayPhishingBonus,
  computeDarknetSignalRelayBonus,
  findDarknetShortestPath,
  getAllMovableDarknetServers,
  type DarknetPathOptions,
  type DarknetPathResult,
  type DarknetRelayCacheBonus,
  type DarknetRelayPhishingBonus,
  type DarknetSignalRelayBonus,
  type DarknetTopologyHealthSnapshot,
} from "../utils/darknetNetworkUtils";
export { computeDarknetRelayPhishingBonusInGraph, formatDarknetRelayPhishingDetail } from "../utils/darknetPathfinding";
