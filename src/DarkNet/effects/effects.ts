import { Player } from "@player";
import type { Person as IPerson, DarknetServerDetails } from "@nsdefs";
import { AugmentationName, CompletedProgramName, type LiteratureName } from "@enums";
import {
  commonPasswordDictionary,
  notebookFileNames,
  packetSniffPhrases,
  passwordFileNames,
} from "../models/dictionaryData";
import { hintLiterature } from "../models/hintNotes";
import { resolveTextFilePath, type TextFilePath } from "../../Paths/TextFilePath";
import { moveDarknetServer } from "../controllers/NetworkMovement";
import { calculateIntelligenceBonus } from "../../PersonObjects/formulas/intelligence";
import { addSessionToServer } from "../models/DarknetState";
import { DarknetEvents, DarknetState, getMigrationProgress, setMigrationProgress } from "../models/DarknetStateStore";
import type { DarknetServer } from "../../Server/DarknetServer";
import { GenericResponseMessage, ModelIds, NET_WIDTH, ResponseCodeEnum } from "../Enums";
import { addCacheToServer } from "../utils/darknetCacheUtils";
import { populateDarknet } from "../controllers/NetworkGenerator";
import { type DarknetServerData, getDarknetServer } from "../utils/darknetServerUtils";
import {
  computeDarknetRelayAuthBonus,
  computeDarknetRelayHeartbleedBonus,
  computeDarknetRelayLabyrinthBonus,
  computeDarknetRelayMigrationBonus,
  computeDarknetRelayStasisBonus,
  computeDarknetRelayStockPromoBonus,
  computeDarknetSignalRelayBonus,
  getAllMovableDarknetServers,
  getBackdooredDarknetServers,
  getNearbyNonEmptyPasswordServer,
  getStasisLinkServers,
  hasDarknetBonusTime,
} from "../utils/darknetNetworkUtils";
import { isDarknetFlagEnabled } from "../DarknetFeatureFlags";
import { getTwoCharsInPassword } from "../utils/darknetAuthUtils";
import { getTorRouter } from "../../Server/ServerHelpers";
import { SpecialServers } from "../../Server/data/SpecialServers";
import { DarknetConstants } from "../Constants";
import { isLabyrinthServer } from "../utils/darknetLabyrinthMeta";
import type { NetscriptContext } from "../../Netscript/APIWrapper";
import { helpers } from "../../Netscript/NetscriptHelpers";

const calculateRelayBoostedAuthChaGain = (server: DarknetServer, threads: number, success: boolean): number => {
  const baseXp = calculatePasswordAttemptChaGain(server, threads, success);
  if (baseXp <= 0 || !isDarknetFlagEnabled("darknetRelayAuthBonus") || !isHeartbleedRelayTargetServer(server)) {
    return baseXp;
  }
  const bonus = computeDarknetRelayAuthBonus(server.hostname);
  if (bonus.active && bonus.relayHops > 0 && Number.isFinite(bonus.xpMult) && bonus.xpMult > 1) {
    const boosted = baseXp * bonus.xpMult;
    if (Number.isFinite(boosted) && boosted > baseXp) {
      return boosted;
    }
  }
  return baseXp;
};

export const handleSuccessfulAuth = (server: DarknetServer, threads: number, pid: number): number => {
  const xpGained = calculateRelayBoostedAuthChaGain(server, threads, true);
  Player.gainCharismaExp(xpGained);
  addSessionToServer(server, pid);

  if (server.hasAdminRights) return xpGained;

  server.hasAdminRights = true;
  addClue(server);

  const baseChance = 0.1 * 1.05 ** server?.difficulty;
  let chance = baseChance;
  if (
    !isLabyrinthServer(server.hostname) &&
    server.maxRam &&
    isDarknetFlagEnabled("darknetRelayAuthBonus") &&
    isHeartbleedRelayTargetServer(server)
  ) {
    const bonus = computeDarknetRelayAuthBonus(server.hostname);
    if (bonus.active && bonus.relayHops > 0 && Number.isFinite(bonus.cacheChanceMult) && bonus.cacheChanceMult > 1) {
      const boostedChance = baseChance * bonus.cacheChanceMult;
      if (Number.isFinite(boostedChance) && boostedChance > baseChance) {
        chance = Math.min(1, boostedChance);
      }
    }
  }
  if (Math.random() < chance && !isLabyrinthServer(server.hostname) && server.maxRam) {
    addCacheToServer(server, false);
  }
  DarknetEvents.emit();
  return xpGained;
};

export const handleFailedAuth = (server: DarknetServer, threads: number): number => {
  const xpGained = calculateRelayBoostedAuthChaGain(server, threads, false);
  Player.gainCharismaExp(xpGained);
  return xpGained;
};

/**
 * Returns the time it takes to authenticate on a server in milliseconds
 * @param darknetServerData - the target server to attempt a password on
 * @param person - the player's character
 * @param correctCharsInPassword - the number of correct characters in the password. Only used for TimingAttack servers, where it adds some small auth time delay per char
 * @param threads - the number of threads used for the password attempt (which speeds up the process)
 * @param linear - if true, the time scaling is linear with the number of threads instead of having diminishing returns
 */
export const calculateAuthenticationTime = (
  darknetServerData: DarknetServerData | DarknetServerDetails,
  person: IPerson = Player,
  threads = 1,
  correctCharsInPassword = 0,
  linear = false,
) => {
  const chaRequired = Number.isFinite(darknetServerData.requiredCharismaSkill)
    ? darknetServerData.requiredCharismaSkill
    : 0;
  const difficulty = Number.isFinite(darknetServerData.difficulty) ? darknetServerData.difficulty : 0;
  const safeThreads = Number.isFinite(threads) && threads > 0 ? threads : 1;
  const safeCharisma =
    Number.isFinite(person.skills.charisma) && person.skills.charisma >= 0 ? person.skills.charisma : 0;
  const safeIntelligence =
    Number.isFinite(person.skills.intelligence) && person.skills.intelligence >= 0 ? person.skills.intelligence : 0;
  const safeCorrectChars =
    Number.isFinite(correctCharsInPassword) && correctCharsInPassword >= 0 ? correctCharsInPassword : 0;

  const baseDiff = (difficulty + 1) * 100;
  const diffFactor = 5;
  const baseTime = 850;

  const threadsFactor = 1 / (linear ? safeThreads : 1 + 0.2 * (safeThreads - 1));
  const skillFactor = (diffFactor * chaRequired + baseDiff) / (safeCharisma + 150);
  const backdoorFactor = getBackdoorAuthTimeDebuff();
  const applyUnderleveledFactor = safeCharisma <= chaRequired && darknetServerData.depth > 1;
  const underleveledFactor = applyUnderleveledFactor ? 1.5 + (chaRequired + 50) / (safeCharisma + 50) : 1;
  const hasBootsFactor = Player.hasAugmentation(AugmentationName.TheBoots, true) ? 0.8 : 1;
  const hasSf15_2Factor = Player.activeSourceFileLvl(15) >= 2 ? 0.8 : 1;
  const intelligenceFactor = 1 / calculateIntelligenceBonus(safeIntelligence, 0.25);

  let time =
    baseTime *
    skillFactor *
    backdoorFactor *
    underleveledFactor *
    hasBootsFactor *
    hasSf15_2Factor *
    threadsFactor *
    intelligenceFactor;

  if (
    isDarknetFlagEnabled("darknetSignalRelay") &&
    "hostname" in darknetServerData &&
    typeof darknetServerData.hostname === "string" &&
    darknetServerData.hostname.length > 0
  ) {
    const relayBonus = computeDarknetSignalRelayBonus(darknetServerData.hostname);
    time *= relayBonus.authTimeMult;
  }

  // Add extra time for timing attack server, per correct character
  const sharedChars = darknetServerData.modelId === ModelIds.TimingAttack ? safeCorrectChars : 0;
  const sharedCharsExtraTime = sharedChars * 50 * threadsFactor;

  const totalTime = time + sharedCharsExtraTime;
  return Number.isFinite(totalTime) ? Math.max(0, totalTime) : Number.MAX_VALUE;
};

export const getBackdoorAuthTimeDebuff = () => {
  const backdooredServerCount = getBackdooredDarknetServers().length;
  const serverCount = getAllMovableDarknetServers().filter((s) => s.hasAdminRights).length;
  const safeBackdoors = Math.max(serverCount / (NET_WIDTH * 3), 2);
  const backdoorSurplus = Math.max(0, backdooredServerCount - safeBackdoors);
  const baseDebuff = 1.07 ** backdoorSurplus;

  if (backdoorSurplus <= 0 || !isDarknetFlagEnabled("darknetRelayAuthBonus")) {
    return baseDebuff;
  }

  const bonus = computeDarknetRelayAuthBonus();
  if (
    bonus.active &&
    Number.isFinite(bonus.backdoorReliefMult) &&
    bonus.backdoorReliefMult > 0 &&
    bonus.backdoorReliefMult < 1
  ) {
    const relieved = 1.07 ** (backdoorSurplus * bonus.backdoorReliefMult);
    if (Number.isFinite(relieved) && relieved >= 1 && relieved <= baseDebuff) {
      return relieved;
    }
  }

  return baseDebuff;
};

/**
 * Returns a small multiplier based on charisma.
 * With scalar at 1 it gives ~1.2 at 2000 charisma and ~1.6 at 10000 charisma. Caps at 2.1 at infinite cha
 */
export const getMultiplierFromCharisma = (scalar = 1) => {
  const rawCharisma = Player.skills.charisma;
  const charisma = Number.isNaN(rawCharisma) || rawCharisma < 0 ? 0 : rawCharisma;
  const safeScalar = Number.isFinite(scalar) && scalar > 0 ? scalar : 0;
  const growthRate = 0.0002; // Adjust this value to control the growth rate
  return (
    1 + (0.5 * (1 - Math.exp(-growthRate * charisma)) + 0.6 * (1 - Math.exp(-growthRate * 0.2 * charisma)) * safeScalar)
  );
};

export const calculatePasswordAttemptChaGain = (server: DarknetServerData, threads: number = 1, success = false) => {
  if (!server.maxRam || !Number.isFinite(threads) || threads <= 0) {
    return 0;
  }
  const safeDifficulty = Number.isFinite(server.difficulty) && server.difficulty >= 0 ? server.difficulty : 0;
  const baseXpGain = 2.5;
  const difficultyBase = 1.07;
  const xpGain = baseXpGain + difficultyBase ** safeDifficulty;
  const alreadyHackedMult = server.hasAdminRights ? 0.2 : 1;
  const successMult = success && !server.hasAdminRights ? 10 : 1;
  const bonusTimeMult = hasDarknetBonusTime() ? 1.5 : 1;
  const total = xpGain * alreadyHackedMult * successMult * bonusTimeMult * threads * Player.mults.charisma_exp;
  return Number.isFinite(total) && total > 0 ? total : 0;
};

export const addClue = (server: DarknetServer): string[] => {
  if (!server.maxRam) {
    return [];
  }
  const files = [];
  // Basic mechanics hints
  if ((Math.random() < 0.7 && server.difficulty <= 3) || Math.random() < 0.1) {
    const hint: LiteratureName = hintLiterature[Math.floor(Math.random() * hintLiterature.length)];
    if (hint && !server.messages.includes(hint)) {
      server.messages.push(hint);
      files.push(hint);
    }
  }

  // some entries from the common password dictionary
  if (Math.random() < 0.1) {
    const length = 15;
    const hintFileName = getClueFileName(passwordFileNames);
    const start = Math.floor(Math.random() * (commonPasswordDictionary.length - length));
    const commonPasswords = commonPasswordDictionary.slice(start, start + length).join(", ");
    server.writeToTextFile(hintFileName, `Some common passwords include ${commonPasswords}`);
    files.push(hintFileName);
    return files;
  }

  // connected neighboring server's password (does not include server name)
  if (Math.random() < 0.1) {
    const passwordHintName = getClueFileName(passwordFileNames);
    const neighboringServerName = server.serversOnNetwork.find((s) => {
      const server = getDarknetServer(s);
      return server && !server.hasAdminRights && server.password;
    });
    const neighboringServer = neighboringServerName ? getDarknetServer(neighboringServerName) : null;
    if (neighboringServer) {
      server.writeToTextFile(passwordHintName, `Remember this password: ${neighboringServer.password}`);
      files.push(passwordHintName);
      return files;
    }
  }

  // non-connected nearby server's password (includes server name)
  if (Math.random() < 0.1) {
    const hintFileName = getClueFileName(passwordFileNames);
    const targetServer = getNearbyNonEmptyPasswordServer(server, true);
    if (targetServer) {
      const contents = `Server: ${targetServer.hostname} Password: "${targetServer.password}"`;
      server.writeToTextFile(hintFileName, contents);
      files.push(hintFileName);
      return files;
    }
  }

  if (Math.random() < 0.4) {
    const hintFileName = getClueFileName(notebookFileNames);
    const loreNote = packetSniffPhrases[Math.floor(Math.random() * packetSniffPhrases.length)];
    server.writeToTextFile(hintFileName, loreNote);
    files.push(hintFileName);
    return files;
  }

  if (Math.random() < 0.7) {
    const hintFileName = getClueFileName(passwordFileNames);
    const targetServer = getNearbyNonEmptyPasswordServer(server);
    if (targetServer) {
      const [containedChar1, containedChar2] = getTwoCharsInPassword(targetServer.password);
      const hint = `The password for ${targetServer.hostname} contains ${containedChar1} and ${containedChar2}`;
      server.writeToTextFile(hintFileName, hint);
      files.push(hintFileName);
      return files;
    }
  }
  return files;
};

export const getClueFileName = (fileNameList: readonly string[]): TextFilePath => {
  const filePath = resolveTextFilePath(
    fileNameList[Math.floor(Math.random() * fileNameList.length)] + DarknetConstants.DataFileSuffix,
  );
  if (!filePath) {
    throw new Error(`Invalid clue file name. fileNameList: ${fileNameList}`);
  }
  return filePath;
};

export const getStasisLinkLimit = (): number => {
  const brokenWingLimitIncrease = Player.hasAugmentation(AugmentationName.TheBrokenWings, true) ? 1 : 0;
  const hammerLimitIncrease = Player.hasAugmentation(AugmentationName.TheHammer, true) ? 1 : 0;
  const staffLimitIncrease = Player.hasAugmentation(AugmentationName.TheStaff, true) ? 1 : 0;
  return 1 + brokenWingLimitIncrease + hammerLimitIncrease + staffLimitIncrease;
};

const isRunnableDarknetServer = (server: DarknetServer): boolean =>
  server.hostname !== SpecialServers.DarkWeb && server.maxRam > 0;

const isHeartbleedRelayTargetServer = (server: DarknetServer): boolean =>
  isRunnableDarknetServer(server) && !isLabyrinthServer(server.hostname) && server.depth >= 0;

export const getHeartbleedDuration = (
  server: DarknetServer,
  threads: number,
  additionalMsec = 0,
): { durationMs: number; boosted: boolean } => {
  const scaledAuthTime = calculateAuthenticationTime(server, Player, threads) * 1.5;
  const baseExtractMs = Number.isFinite(scaledAuthTime) ? scaledAuthTime : Number.MAX_VALUE;
  let extractMs = baseExtractMs;
  let boosted = false;
  if (isDarknetFlagEnabled("darknetRelayHeartbleedBoost") && isHeartbleedRelayTargetServer(server)) {
    const bonus = computeDarknetRelayHeartbleedBonus(server.hostname);
    if (bonus.active && Number.isFinite(bonus.speedMult) && bonus.speedMult > 0 && bonus.speedMult < 1) {
      const scaled = baseExtractMs * bonus.speedMult;
      if (Number.isFinite(scaled) && scaled > 0) {
        const candidate = Math.max(Math.min(baseExtractMs, 200), scaled);
        if (candidate < baseExtractMs) {
          extractMs = candidate;
          boosted = true;
        }
      }
    }
  }
  const safeAdd = Number.isFinite(additionalMsec) && additionalMsec > 0 ? additionalMsec : 0;
  const rawTotal = extractMs + safeAdd;
  return { durationMs: Number.isFinite(rawTotal) ? rawTotal : Number.MAX_VALUE, boosted };
};

export const getHeartbleedLogCaptureCount = (
  server: DarknetServer,
  requestedLogs: number,
): { totalLogs: number; bonusLogs: number } => {
  const safeRequested = Number.isInteger(requestedLogs) && requestedLogs > 0 ? requestedLogs : 0;
  if (
    safeRequested > 0 &&
    safeRequested < 200 &&
    isDarknetFlagEnabled("darknetRelayHeartbleedBoost") &&
    isHeartbleedRelayTargetServer(server)
  ) {
    const bonus = computeDarknetRelayHeartbleedBonus(server.hostname);
    if (bonus.active && Number.isInteger(bonus.bonusLogs) && bonus.bonusLogs > 0) {
      const totalLogs = Math.min(200, safeRequested + bonus.bonusLogs);
      return { totalLogs, bonusLogs: totalLogs - safeRequested };
    }
  }
  return { totalLogs: safeRequested, bonusLogs: 0 };
};

export const getLabyrinthReconDuration = (
  lab: DarknetServer,
  threads: number,
): { durationMs: number; boosted: boolean } => {
  const rawAuthTime = calculateAuthenticationTime(lab, Player, threads);
  const baseMs = Number.isFinite(rawAuthTime) ? rawAuthTime : Number.MAX_VALUE;
  let durationMs = baseMs;
  let boosted = false;
  if (isDarknetFlagEnabled("darknetRelayLabyrinthBoost") && isLabyrinthServer(lab.hostname)) {
    const bonus = computeDarknetRelayLabyrinthBonus(lab.hostname);
    if (bonus.active && Number.isFinite(bonus.speedMult) && bonus.speedMult > 0 && bonus.speedMult < 1) {
      const scaled = baseMs * bonus.speedMult;
      if (Number.isFinite(scaled) && scaled > 0) {
        const candidate = Math.max(Math.min(baseMs, 200), scaled);
        if (candidate < baseMs) {
          durationMs = candidate;
          boosted = true;
        }
      }
    }
  }
  return { durationMs, boosted };
};

export const getLabyrinthRadarRange = (lab: DarknetServer, baseRange = 3): { range: number; bonusRadius: number } => {
  const safeBase = Number.isInteger(baseRange) && baseRange >= 1 ? baseRange : 3;
  if (isDarknetFlagEnabled("darknetRelayLabyrinthBoost") && isLabyrinthServer(lab.hostname)) {
    const bonus = computeDarknetRelayLabyrinthBonus(lab.hostname);
    if (bonus.active && Number.isInteger(bonus.bonusRadarRadius) && bonus.bonusRadarRadius > 0) {
      const clampedBonus = Math.min(2, bonus.bonusRadarRadius);
      return { range: safeBase + clampedBonus, bonusRadius: clampedBonus };
    }
  }
  return { range: safeBase, bonusRadius: 0 };
};

export const getSetStasisLinkDuration = (server?: DarknetServer): number => {
  const safeCharisma =
    Number.isFinite(Player.skills.charisma) && Player.skills.charisma >= 0 ? Player.skills.charisma : 0;
  const baseDuration = (1000 / (safeCharisma + 1000)) * 30_000;
  if (server && isRunnableDarknetServer(server) && isDarknetFlagEnabled("darknetRelayStasisAccel")) {
    const bonus = computeDarknetRelayStasisBonus(server.hostname);
    if (bonus.active && Number.isFinite(bonus.speedMult) && bonus.speedMult > 0 && bonus.speedMult < 1) {
      const scaled = baseDuration * bonus.speedMult;
      if (Number.isFinite(scaled) && scaled > 0) {
        return Math.max(Math.min(baseDuration, 200), scaled);
      }
    }
  }
  return baseDuration;
};

export const setStasisLink = (ctx: NetscriptContext, server: DarknetServer, shouldLink: boolean) => {
  const stasisLinkCount = getStasisLinkServers().length;
  const stasisLinkLimit = getStasisLinkLimit();
  if (shouldLink && !server.hasStasisLink && stasisLinkCount >= stasisLinkLimit) {
    helpers.log(ctx, () => `Stasis link limit reached. (${stasisLinkCount}/${stasisLinkLimit})`);
    return {
      success: false,
      code: ResponseCodeEnum.StasisLinkLimitReached,
      message: GenericResponseMessage.StasisLinkLimitReached,
    };
  }

  const changed = server.hasStasisLink !== shouldLink || server.backdoorInstalled !== shouldLink;
  server.hasStasisLink = shouldLink;
  server.backdoorInstalled = shouldLink;
  if (changed) {
    DarknetEvents.emit();
  }
  const updatedStasisLinkCount = getStasisLinkServers().length;
  const message = `Stasis link ${shouldLink ? "applied to" : "removed from"} server ${server.hostname}.`;
  helpers.log(ctx, () => `${message} (${updatedStasisLinkCount}/${stasisLinkLimit} links in use)`);
  return {
    success: true,
    code: ResponseCodeEnum.Success,
    message: GenericResponseMessage.Success,
  };
};

export const getServerMigrationChargeValue = (
  darknetServerData: DarknetServerData | DarknetServerDetails,
  player: IPerson = Player,
  threads = 1,
) => {
  const safeCharisma =
    Number.isFinite(player.skills.charisma) && player.skills.charisma >= 0 ? player.skills.charisma : 0;
  const safeDifficulty =
    Number.isFinite(darknetServerData.difficulty) && darknetServerData.difficulty >= 0
      ? darknetServerData.difficulty
      : 0;
  const safeThreads = Number.isFinite(threads) && threads > 0 ? threads : 0;
  const chargeIncrease = ((safeCharisma + 500) / (safeDifficulty * 200 + 1000)) * 0.01 * safeThreads;

  return Number.isFinite(chargeIncrease) ? chargeIncrease : 0;
};

const isMovableMigrationTarget = (server: DarknetServer): boolean =>
  !server.isStationary &&
  !server.hasStasisLink &&
  !isLabyrinthServer(server.hostname) &&
  server.hostname !== SpecialServers.DarkWeb &&
  server.depth >= 0 &&
  server.maxRam > 0;

export const getMigrationInductionDuration = (server?: DarknetServer): number => {
  const baseDuration = 6000;
  if (server && isMovableMigrationTarget(server) && isDarknetFlagEnabled("darknetRelayMigrationBoost")) {
    const bonus = computeDarknetRelayMigrationBonus(server.hostname);
    if (bonus.active && Number.isFinite(bonus.speedMult) && bonus.speedMult > 0 && bonus.speedMult < 1) {
      const scaled = baseDuration * bonus.speedMult;
      return Math.max(200, Number.isFinite(scaled) ? scaled : baseDuration);
    }
  }
  return baseDuration;
};

export const chargeServerMigration = (server: DarknetServer, threads = 1) => {
  const safeThreads = Number.isFinite(threads) && threads > 0 ? threads : 0;
  const safeDifficulty = Number.isFinite(server.difficulty) && server.difficulty >= 0 ? server.difficulty : 0;
  const baseCharge = getServerMigrationChargeValue(server, Player, safeThreads);
  let chargeIncrease = baseCharge;
  if (baseCharge > 0 && isMovableMigrationTarget(server) && isDarknetFlagEnabled("darknetRelayMigrationBoost")) {
    const bonus = computeDarknetRelayMigrationBonus(server.hostname);
    if (bonus.active && Number.isFinite(bonus.chargeMult) && bonus.chargeMult > 1) {
      const boosted = baseCharge * bonus.chargeMult;
      if (Number.isFinite(boosted) && boosted > baseCharge) {
        chargeIncrease = boosted;
      }
    }
  }

  const rawXp = Player.mults.charisma_exp * 5 * safeThreads * safeDifficulty;
  const xpGained = Number.isFinite(rawXp) && rawXp > 0 ? rawXp : 0;
  Player.gainCharismaExp(xpGained);
  const rawCurrentCharge = getMigrationProgress(server.hostname);
  const currentCharge = Number.isFinite(rawCurrentCharge) && rawCurrentCharge > 0 ? rawCurrentCharge : 0;
  const newCharge = Math.min(currentCharge + chargeIncrease, 1);
  setMigrationProgress(server.hostname, newCharge);
  let migrated = false;
  if (newCharge >= 1) {
    const moved = moveDarknetServer(server, 2, 4);
    const stillAlive = getDarknetServer(server.hostname) === server;
    if (moved || !stillAlive) {
      migrated = true;
      setMigrationProgress(server.hostname, 0);
      DarknetEvents.emit();
    }
  }
  return {
    chargeIncrease,
    newCharge,
    xpGained,
    migrated,
  };
};

export const getStockPromotionSpeed = (server?: DarknetServer): number => {
  const safeCharisma =
    Number.isFinite(Player.skills.charisma) && Player.skills.charisma >= 0 ? Player.skills.charisma : 0;
  const baseDuration = 8000 * (600 / (600 + safeCharisma));
  let adjustedDuration = baseDuration;
  if (server && isRunnableDarknetServer(server) && isDarknetFlagEnabled("darknetRelayStockPromoBoost")) {
    const bonus = computeDarknetRelayStockPromoBonus(server.hostname);
    if (bonus.active && Number.isFinite(bonus.speedMult) && bonus.speedMult > 0 && bonus.speedMult < 1) {
      const scaled = baseDuration * bonus.speedMult;
      if (Number.isFinite(scaled)) {
        adjustedDuration = scaled;
      }
    }
  }
  return Math.max(adjustedDuration, 200);
};

export const calculateStockPromotionAmount = (
  server: DarknetServer,
  threads: number,
  charisma: number,
): { amount: number; boosted: boolean; promoMult: number } => {
  const safeThreads = Number.isFinite(threads) && threads > 0 ? threads : 0;
  const safeCharisma = Number.isFinite(charisma) && charisma >= 0 ? charisma : 0;
  const rawBase = safeThreads * ((500 + safeCharisma) / 500);
  const baseAmount = Number.isFinite(rawBase) && rawBase > 0 ? rawBase : 0;
  if (baseAmount > 0 && isRunnableDarknetServer(server) && isDarknetFlagEnabled("darknetRelayStockPromoBoost")) {
    const bonus = computeDarknetRelayStockPromoBonus(server.hostname);
    if (bonus.active && Number.isFinite(bonus.promoMult) && bonus.promoMult > 1) {
      const boostedRaw = baseAmount * bonus.promoMult;
      if (Number.isFinite(boostedRaw) && boostedRaw > baseAmount) {
        return { amount: boostedRaw, boosted: true, promoMult: bonus.promoMult };
      }
    }
  }
  return { amount: baseAmount, boosted: false, promoMult: 1 };
};

export const getDarkscapeNavigator = () => {
  if (!Player.hasTorRouter()) {
    getTorRouter();
  }
  const existingPrograms = Player.getHomeComputer().programs;
  if (!existingPrograms.includes(CompletedProgramName.darkscape)) {
    Player.getHomeComputer().pushProgram(CompletedProgramName.darkscape);
  }
  populateDarknet();
};

export const cctCooldownReached = () => {
  const timeSinceLastCCT = new Date().getTime() - DarknetState.lastCctRewardTime.getTime();
  return timeSinceLastCCT > 10 * 60 * 1000;
};

export { hasFullDarknetAccess } from "../utils/darknetAuthUtils";
export { getDarknetVolatilityMult, scaleDarknetVolatilityIncreases } from "../models/DarknetStateStore";
