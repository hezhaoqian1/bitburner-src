import { generateContract } from "../../CodingContract/ContractGenerator";
import { Player } from "@player";
import { formatMoney } from "../../ui/formatNumber";
import { getLabAugReward, isLabyrinthServer, LAB_CACHE_NAME } from "../utils/darknetLabyrinthMeta";
import { SnackbarEvents } from "../../ui/React/Snackbar";
import { AugmentationName, CompletedProgramName, StockSymbol, ToastVariant } from "@enums";
import { currentNodeMults } from "../../BitNode/BitNodeMultipliers";
import { CreateProgramWork } from "../../Work/CreateProgramWork";
import { initStockMarket, isStockMarketInitialized, StockMarket } from "../../StockMarket/StockMarket";
import { Stock } from "../../StockMarket/Stock";
import type { DarknetServer } from "../../Server/DarknetServer";
import type { CacheResult, CacheReward } from "@nsdefs";
import { addClue, cctCooldownReached } from "./effects";
import { pluralize } from "../../utils/I18nUtils";
import { isDarknetFlagEnabled } from "../DarknetFeatureFlags";
import { DarknetState } from "../models/DarknetStateStore";
import { computeDarknetRelayCacheBonus } from "../utils/darknetNetworkUtils";

export { addCacheToServer, generateCacheFilename } from "../utils/darknetCacheUtils";

type InternalCacheReward = Partial<Omit<CacheResult, "success">> & Pick<CacheResult, "message">;

const defaultReward: CacheReward = {
  karmaLoss: 0,
  wseAccount: false,
  tixApiAccess: false,
  fourSigmaData: false,
} as const;

export const getRewardFromCache = (server: DarknetServer, cacheName: string, suppressToast = false): CacheResult => {
  const difficulty = server.difficulty;
  const karmaLoss = difficulty + 1;
  Player.karma -= karmaLoss;
  if (isLabyrinthServer(server.hostname) && cacheName.includes(LAB_CACHE_NAME)) {
    const labReward = getLabReward();
    return {
      success: true,
      ...defaultReward,
      karmaLoss: -karmaLoss,
      ...labReward,
    };
  }

  const rewards = [getProgramAndStockMarketRelatedRewards, getStockReward, getDataFileReward];
  if (cacheName.endsWith(".d.cache")) {
    // only include ccts from caches generated from phishing attacks
    rewards.push(getCCTReward);
  }
  if (currentNodeMults.DarknetMoneyMultiplier > 0) {
    // only include money reward if it is not disabled by the bn mults
    rewards.push(getMoneyReward);
  }
  const reward = rewards[Math.floor(Math.random() * rewards.length)];
  const result = reward(difficulty, server);

  if (!suppressToast) {
    SnackbarEvents.emit(
      // Karma is only useful in relation to gangs, so we only show the karma loss if the player has started unlocking gang
      // content. This is to avoid cluttering the UI with unnecessary info, and confusion before players discover karma.
      result.message + (Player.isAwareOfGang() ? ` Gained -${karmaLoss} karma.` : ""),
      ToastVariant.SUCCESS,
      4000,
    );
  }
  return {
    success: true,
    ...defaultReward,
    karmaLoss: -karmaLoss,
    ...result,
  };
};

export const getCCTReward = (difficulty: number, server: DarknetServer): InternalCacheReward => {
  if (!cctCooldownReached()) {
    return getMoneyReward(difficulty, server);
  }
  const contractCount = Math.min(Math.floor(Math.min(20, difficulty) * 0.1 - 1.5 + Math.random() * 3), 3);
  if (contractCount < 1) {
    return getMoneyReward(difficulty, server);
  }
  const contractFilePaths = [];
  for (let i = 0; i < contractCount; i++) {
    const contractFilePath = generateContract({ server: server.hostname, rewardScaling: 1 / 2 });
    if (contractFilePath === null) {
      continue;
    }
    contractFilePaths.push(contractFilePath);
  }
  if (contractFilePaths.length === 0) {
    return getMoneyReward(difficulty, server);
  }
  DarknetState.lastCctRewardTime = new Date();
  return { message: `New coding contracts are now available on the network!`, contractFilePaths };
};

export const getMoneyReward = (difficulty: number, server?: DarknetServer): InternalCacheReward => {
  const safeDifficulty = Number.isFinite(difficulty) && difficulty >= 0 ? difficulty : 0;
  const safeCharisma =
    Number.isFinite(Player.skills.charisma) && Player.skills.charisma >= 0 ? Player.skills.charisma : 0;
  const sf15_3Factor = Player.activeSourceFileLvl(15) >= 3 ? 1.5 : 1;
  const rawBaseReward =
    1.2 ** safeDifficulty *
    1e7 *
    ((200 + safeCharisma) / 200) *
    sf15_3Factor *
    Player.mults.crime_money *
    Player.mults.dnet_money *
    currentNodeMults.DarknetMoneyMultiplier; // TODO: adjust balance
  const baseReward = Number.isFinite(rawBaseReward)
    ? Math.max(0, rawBaseReward)
    : rawBaseReward > 0
    ? Number.MAX_VALUE
    : 0;
  let mult = 1;
  if (server && isDarknetFlagEnabled("darknetRelayCacheBoost")) {
    const cacheBonus = computeDarknetRelayCacheBonus(server.hostname);
    if (Number.isFinite(cacheBonus.rewardMult) && cacheBonus.rewardMult > 1) {
      mult = cacheBonus.rewardMult;
    }
  }
  const boosted = mult > 1 ? baseReward * mult : baseReward;
  const reward = Number.isFinite(boosted) && boosted >= 0 ? boosted : baseReward;
  Player.gainMoney(reward, "darknet");
  const resonanceSuffix = reward > baseReward ? ` (+${((mult - 1) * 100).toFixed(1)}% Relay Resonance)` : "";
  return { message: `You have discovered a cache with ${formatMoney(reward)}.${resonanceSuffix}`, money: reward };
};

export const getStockReward = (difficulty: number, server?: DarknetServer): InternalCacheReward => {
  if (!isStockMarketInitialized()) {
    initStockMarket();
  }
  const availableStocks: Stock[] = [];
  for (const key of Object.keys(StockSymbol)) {
    const candidate = Object.hasOwn(StockMarket, key) ? StockMarket[key] : undefined;
    if (candidate instanceof Stock) {
      availableStocks.push(candidate);
    }
  }
  if (availableStocks.length === 0) {
    return getMoneyReward(difficulty, server);
  }
  const stock = availableStocks[Math.floor(Math.random() * availableStocks.length)];
  const maxNewShares = stock.maxShares - stock.playerShares - stock.playerShortShares;
  if (!Number.isFinite(maxNewShares) || maxNewShares <= 0) {
    return getMoneyReward(difficulty, server);
  }
  let shareMult = 1;
  if (server && isDarknetFlagEnabled("darknetRelayCacheBoost")) {
    const cacheBonus = computeDarknetRelayCacheBonus(server.hostname);
    if (Number.isFinite(cacheBonus.rewardMult) && cacheBonus.rewardMult > 1) {
      shareMult = cacheBonus.rewardMult;
    }
  }
  const safeDifficulty = Number.isFinite(difficulty) && difficulty >= 0 ? difficulty : 0;
  const rawShares = 1 + safeDifficulty * 5 + Math.random() * 10;
  const safeRawShares = Number.isFinite(rawShares) && rawShares > 0 ? rawShares : 1;
  const baseShares = Math.max(0, Math.min(Math.floor(safeRawShares), maxNewShares));
  const boostedShares = shareMult > 1 ? safeRawShares * shareMult : safeRawShares;
  const shares = Math.max(
    0,
    Math.min(Math.floor(Number.isFinite(boostedShares) ? boostedShares : safeRawShares), maxNewShares),
  );
  if (shares > 0) {
    const origShares = Number.isFinite(stock.playerShares) && stock.playerShares > 0 ? stock.playerShares : 0;
    const origAvgPx = Number.isFinite(stock.playerAvgPx) && stock.playerAvgPx > 0 ? stock.playerAvgPx : 0;
    const newTotalShares = origShares + shares;
    stock.playerShares = newTotalShares;
    const origCost = origShares * origAvgPx;
    const dilutedAvgPx =
      origShares > 0
        ? Number.isFinite(origCost)
          ? origCost / newTotalShares
          : origAvgPx * (origShares / newTotalShares)
        : 0;
    stock.playerAvgPx = Number.isFinite(dilutedAvgPx) ? dilutedAvgPx : 0;
  }
  const resonanceSuffix = shares > baseShares ? ` (+${((shareMult - 1) * 100).toFixed(1)}% Relay Resonance)` : "";
  return {
    message: `You have discovered a stock option cache containing ${shares} shares of ${stock.symbol}!${resonanceSuffix}`,
    stockSymbol: stock.symbol,
    stockShares: shares,
  };
};

export const getDataFileReward = (difficulty: number, server: DarknetServer): InternalCacheReward => {
  const dataFiles = [...new Set([...addClue(server), ...addClue(server)])];
  if (dataFiles.length === 0) {
    return getMoneyReward(difficulty, server);
  }
  return {
    message: `You have discovered ${pluralize(dataFiles.length, "data file cache")}: ${dataFiles.join(", ")}.`,
    dataFilePaths: dataFiles,
  };
};

export const getProgramAndStockMarketRelatedRewards = (
  difficulty: number,
  server?: DarknetServer,
): InternalCacheReward => {
  const creatingProgram = Player.currentWork instanceof CreateProgramWork ? Player.currentWork.programName : null;
  const programs = [
    CompletedProgramName.serverProfiler,
    CompletedProgramName.bruteSsh,
    CompletedProgramName.deepScan1,
    CompletedProgramName.ftpCrack,
    CompletedProgramName.autoLink,
    CompletedProgramName.relaySmtp,
    CompletedProgramName.deepScan2,
    CompletedProgramName.httpWorm,
    CompletedProgramName.sqlInject,
    CompletedProgramName.formulas,
  ];

  for (const program of programs) {
    if (!Player.hasProgram(program) && creatingProgram !== program) {
      Player.getHomeComputer().pushProgram(program);
      return { message: `You have discovered the program ${program}.`, programName: program };
    }
  }
  if (!Player.hasWseAccount) {
    Player.hasWseAccount = true;
    if (!isStockMarketInitialized()) {
      initStockMarket();
    }
    return { message: `You have discovered a stolen WSE Account!`, wseAccount: true };
  }
  if (!Player.hasTixApiAccess) {
    Player.hasTixApiAccess = true;
    if (!isStockMarketInitialized()) {
      initStockMarket();
    }
    return { message: `You have discovered a stolen TIX API access point!`, tixApiAccess: true };
  }
  if (!Player.has4SData && Player.bitNodeN !== 8 && !Player.bitNodeOptions.disable4SData) {
    Player.has4SData = true;
    return { message: `You have discovered a cache of stolen 4S Data!`, fourSigmaData: true };
  }

  return getMoneyReward(difficulty, server);
};

const getLabReward = (): InternalCacheReward => {
  let reward = getLabAugReward();
  if (!reward || Player.hasAugmentation(reward)) {
    reward = AugmentationName.TheThread;
  }
  Player.queueAugmentation(reward);
  return {
    message: `You have discovered a cache with the augmentation ${reward}!`,
    augmentationName: reward,
  };
};
