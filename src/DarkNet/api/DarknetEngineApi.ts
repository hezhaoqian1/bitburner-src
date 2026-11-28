/**
 * Engine, Save/Load, Prestige, and Achievements public facade for Darknet (Layer 4).
 */
export { clearDarknet, initDarkwebServer, populateDarknet } from "../controllers/NetworkGenerator";
export {
  getDarknetNetworkDiagnostics,
  processDarknet,
  type DarknetNetworkDiagnosticsReport,
} from "../controllers/NetworkMovement";
export { getDarkscapeNavigator } from "../effects/effects";
export { getDarkNetSave, loadDarkNet, type DarknetSaveFormat } from "../effects/SaveLoad";
export { hasUsedHeartbleed, prestigeDarknetState, storeDarknetCycles } from "../models/DarknetStateStore";
export { hasDarknetAccess } from "../utils/darknetAuthUtils";
export { getAllMovableDarknetServers } from "../utils/darknetNetworkUtils";
