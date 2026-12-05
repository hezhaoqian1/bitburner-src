import { Player } from "@player";
import { isDarknetFlagEnabled } from "../DarknetFeatureFlags";
import { addClue } from "./effects";
import { formatNumber, formatRam } from "../../ui/formatNumber";
import { logger } from "./offlineServerHandling";
import type { NetscriptContext } from "../../Netscript/APIWrapper";
import type { DarknetServer } from "../../Server/DarknetServer";
import { addCacheToServer } from "../utils/darknetCacheUtils";
import { DarknetState } from "../models/DarknetStateStore";
import {
  computeDarknetRelayRamReallocBonus,
  getAllDarknetServers,
  getAllMovableDarknetServers,
} from "../utils/darknetNetworkUtils";
import { CompletedProgramName } from "@enums";
import type { Person as IPerson, DarknetServerDetails } from "@nsdefs";
import { clampNumber } from "../../utils/helpers/clampNumber";
import { ResponseCodeEnum } from "../Enums";
import { isLabyrinthServer } from "../utils/darknetLabyrinthMeta";
import { roundToTwo } from "../../utils/helpers/roundToTwo";
import type { DarknetServerData } from "../utils/darknetServerUtils";
import { applyRamBlocksToDarknetServers } from "../utils/darknetRamBlockUtils";

export { getRamBlock } from "../utils/darknetRamBlockUtils";

export const getRamReallocationSpeed = (server?: DarknetServer): number => {
  const safeCharisma =
    Number.isFinite(Player.skills.charisma) && Player.skills.charisma >= 0 ? Player.skills.charisma : 0;
  const baseDuration = 8000 * (500 / (500 + safeCharisma));
  let adjustedDuration = baseDuration;
  if (server && isDarknetFlagEnabled("darknetRelayRamReallocBoost")) {
    const bonus = computeDarknetRelayRamReallocBonus(server.hostname);
    if (bonus.active && Number.isFinite(bonus.speedMult) && bonus.speedMult > 0 && bonus.speedMult < 1) {
      const scaled = baseDuration * bonus.speedMult;
      if (Number.isFinite(scaled)) {
        adjustedDuration = scaled;
      }
    }
  }
  return Math.max(adjustedDuration, 200);
};

/*
 * Handles the effects of removing some blocked RAM from a Darknet server.
 */
export const handleRamBlockRemoved = (ctx: NetscriptContext, server: DarknetServer) => {
  const threads = ctx.workerScript.scriptRef.threads;
  const safeDifficulty = Number.isFinite(server.difficulty) && server.difficulty >= 0 ? server.difficulty : 0;
  const difficulty = safeDifficulty + 1;

  const baseRamBlockRemoved = getRamBlockRemoved(server, threads);
  let liberationMult = 1;
  if (isDarknetFlagEnabled("darknetRelayRamReallocBoost")) {
    const ramBonus = computeDarknetRelayRamReallocBonus(server.hostname);
    if (ramBonus.active && Number.isFinite(ramBonus.liberationMult) && ramBonus.liberationMult > 1) {
      liberationMult = ramBonus.liberationMult;
    }
  }
  const remainingRamBlock = Number.isFinite(server.blockedRam) && server.blockedRam > 0 ? server.blockedRam : 0;
  const boostedRaw = liberationMult > 1 ? baseRamBlockRemoved * liberationMult : baseRamBlockRemoved;
  const ramBlockRemoved =
    liberationMult > 1
      ? Math.max(
          baseRamBlockRemoved,
          roundToTwo(clampNumber(Number.isFinite(boostedRaw) ? boostedRaw : remainingRamBlock, 0, remainingRamBlock)),
        )
      : baseRamBlockRemoved;
  const boostSuffix =
    ramBlockRemoved > baseRamBlockRemoved ? ` (+${((liberationMult - 1) * 100).toFixed(1)}% Relay RAM)` : "";

  server.blockedRam = roundToTwo(server.blockedRam - ramBlockRemoved);
  server.updateRamUsed(server.ramUsed - ramBlockRemoved);

  if (server.blockedRam <= 0) {
    handleRamBlockClearedRewards(server);
  }
  const rawXp = Player.mults.charisma_exp * threads * 10 * 1.1 ** difficulty;
  const xpGained = Number.isFinite(rawXp) && rawXp > 0 ? rawXp : 0;
  Player.gainCharismaExp(xpGained);

  const result = `Liberated ${formatRam(
    ramBlockRemoved,
    4,
  )} of RAM from the server owner's processes. (Gained ${formatNumber(xpGained, 1)} cha xp.)${boostSuffix}`;
  logger(ctx)(result);
  return {
    success: true,
    code: ResponseCodeEnum.Success,
    message: result,
  };
};

/*
 * Handles the rewards for fully clearing a Darknet server's RAM block.
 */
export const handleRamBlockClearedRewards = (server: DarknetServer) => {
  if (!isLabyrinthServer(server.hostname)) {
    addCacheToServer(server, false);
  }
  if (Math.random() < 0.3) {
    addClue(server);
  }

  const stormSeedChance = 0.15;
  const timeSinceLastStorm = Date.now() - DarknetState.lastStormTime.getTime();
  const stormFileExists = getAllMovableDarknetServers().some((s) =>
    s.programs.includes(CompletedProgramName.stormSeed),
  );
  if (timeSinceLastStorm > 30 * 60 * 1000 && !stormFileExists && Math.random() < stormSeedChance) {
    server.programs.push(CompletedProgramName.stormSeed);
  }
};

/*
 * Calculates the amount of RAM block that is removed from a Darknet server, based on the number of threads and the player's charisma.
 */
export const getRamBlockRemoved = (
  darknetServerData: DarknetServerData | DarknetServerDetails,
  threads = 1,
  player: IPerson = Player,
) => {
  const difficulty = Number.isFinite(darknetServerData.difficulty) ? Math.max(0, darknetServerData.difficulty) : 0;
  const remainingRamBlock =
    Number.isFinite(darknetServerData.blockedRam) && darknetServerData.blockedRam > 0
      ? darknetServerData.blockedRam
      : 0;
  const safeCharisma =
    Number.isFinite(player.skills.charisma) && player.skills.charisma >= 0 ? player.skills.charisma : 0;
  const charismaFactor = 1 + safeCharisma / 100;
  const difficultyFactor = 2 * 0.92 ** (difficulty + 1);
  const baseAmount = 0.02;
  if (Number.isNaN(threads) || threads <= 0 || difficultyFactor <= 0) {
    return 0;
  }
  const rawAmount = baseAmount * difficultyFactor * threads * charismaFactor;
  if (!Number.isFinite(rawAmount)) {
    const roundedRemaining = roundToTwo(remainingRamBlock);
    return roundedRemaining === 0 && remainingRamBlock > 0 ? Math.min(remainingRamBlock, 0.01) : roundedRemaining;
  }
  const rounded = roundToTwo(clampNumber(rawAmount, 0, remainingRamBlock));
  if (rounded === 0 && rawAmount > 0 && remainingRamBlock > 0) {
    return Math.min(remainingRamBlock, 0.01);
  }
  return rounded;
};

/*
 * Sets the RAM used on all Darknet servers to account for any changes in their RAM blocks.
 */
export const applyRamBlocks = () => {
  applyRamBlocksToDarknetServers(getAllDarknetServers());
};
