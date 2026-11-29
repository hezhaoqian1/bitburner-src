import { Player } from "@player";
import { isDarknetFlagEnabled } from "../DarknetFeatureFlags";
import { DarknetState } from "../models/DarknetStateStore";
import { computeDarknetRelayPhishingBonus, hasDarknetBonusTime } from "../utils/darknetNetworkUtils";
import { formatMoney, formatNumber } from "../../ui/formatNumber";
import { currentNodeMults } from "../../BitNode/BitNodeMultipliers";
import type { NetscriptContext } from "../../Netscript/APIWrapper";
import { helpers } from "../../Netscript/NetscriptHelpers";
import { addCacheToServer } from "../utils/darknetCacheUtils";
import type { DarknetServer } from "../../Server/DarknetServer";
import { ResponseCodeEnum } from "../Enums";
import { isLabyrinthServer } from "../utils/darknetLabyrinthMeta";

export const getPhishingAttackSpeed = (server?: DarknetServer): number => {
  const safeCharisma =
    Number.isFinite(Player.skills.charisma) && Player.skills.charisma >= 0 ? Player.skills.charisma : 0;
  const baseDuration = 10000 * (400 / (400 + safeCharisma));
  let adjustedDuration = baseDuration;
  if (server && isDarknetFlagEnabled("darknetRelayPhishingBoost")) {
    const bonus = computeDarknetRelayPhishingBonus(server.hostname);
    if (bonus.active && Number.isFinite(bonus.speedMult) && bonus.speedMult > 0 && bonus.speedMult < 1) {
      const scaled = baseDuration * bonus.speedMult;
      if (Number.isFinite(scaled)) {
        adjustedDuration = scaled;
      }
    }
  }
  return Math.max(adjustedDuration, 200);
};

export const handlePhishingAttack = (ctx: NetscriptContext, server: DarknetServer) => {
  const rawThreads = ctx.workerScript.scriptRef.threads;
  const safeThreads = Number.isFinite(rawThreads) && rawThreads > 0 ? rawThreads : 0;
  const safeCharisma =
    Number.isFinite(Player.skills.charisma) && Player.skills.charisma >= 0 ? Player.skills.charisma : 0;
  const rawXpReward = Player.mults.charisma_exp * safeThreads * 50;
  const xpReward = Number.isFinite(rawXpReward) && rawXpReward > 0 ? rawXpReward : 0;

  const rewardCacheChance = 0.005 * Player.mults.crime_success * safeThreads * ((400 + safeCharisma) / 400);
  const moneyRewardChance = 0.05 * Player.mults.crime_success * ((200 + safeCharisma) / 200);
  const isLabServer = isLabyrinthServer(server.hostname);

  let yieldMult = 1;
  if (isDarknetFlagEnabled("darknetRelayPhishingBoost")) {
    const phishingBonus = computeDarknetRelayPhishingBonus(server.hostname);
    if (phishingBonus.active && Number.isFinite(phishingBonus.yieldMult) && phishingBonus.yieldMult > 1) {
      yieldMult = phishingBonus.yieldMult;
    }
  }
  const boostedCacheChance = yieldMult > 1 ? rewardCacheChance * yieldMult : rewardCacheChance;
  const effectiveRewardCacheChance = Number.isFinite(boostedCacheChance) ? boostedCacheChance : rewardCacheChance;
  const yieldSuffix = yieldMult > 1 ? ` (+${((yieldMult - 1) * 100).toFixed(1)}% Relay Phishing)` : "";

  if (phishingCacheCooldownReached() && Math.random() < effectiveRewardCacheChance && !isLabServer) {
    addCacheToServer(server, true);
    Player.gainCharismaExp(xpReward);
    DarknetState.lastPhishingCacheTime = new Date();
    const result = `Phishing attack succeeded! Found a cache file. (Gained ${formatNumber(
      xpReward,
      1,
    )} cha xp)${yieldSuffix}`;
    helpers.log(ctx, () => result);
    return {
      success: true,
      code: ResponseCodeEnum.Success,
      message: result,
    };
  } else if (Math.random() < moneyRewardChance) {
    const randomFactor = Math.random() * 0.3 + 0.9;
    const bonusTimeFactor = hasDarknetBonusTime() ? 1.3 : 1;
    const safeDepth = Number.isFinite(server.depth) ? Math.max(-1, server.depth) : 0;
    const depthFactor = 0.1 + safeDepth * 0.05;
    const rawBaseMoney =
      500 *
      Player.mults.crime_money *
      Player.mults.dnet_money *
      depthFactor *
      safeThreads *
      ((400 + safeCharisma) / 400) *
      bonusTimeFactor *
      randomFactor *
      currentNodeMults.DarknetMoneyMultiplier;
    const baseMoneyReward = Number.isFinite(rawBaseMoney)
      ? Math.max(0, rawBaseMoney)
      : rawBaseMoney > 0
      ? Number.MAX_VALUE
      : 0;
    const boostedMoney = yieldMult > 1 ? baseMoneyReward * yieldMult : baseMoneyReward;
    const moneyReward = Number.isFinite(boostedMoney) && boostedMoney >= 0 ? boostedMoney : baseMoneyReward;
    const moneySuffix = moneyReward > baseMoneyReward ? yieldSuffix : "";
    Player.gainMoney(moneyReward, "darknet");
    Player.gainCharismaExp(xpReward);
    const result = `Phishing attack succeeded! ${formatMoney(moneyReward)} retrieved. (Gained ${formatNumber(
      xpReward,
      1,
    )} cha xp)${moneySuffix}`;
    helpers.log(ctx, () => result);
    return {
      success: true,
      code: ResponseCodeEnum.Success,
      message: result,
    };
  }
  Player.gainCharismaExp(xpReward / 4);
  const result = `There were no takers on that phishing attempt. (Gained ${formatNumber(xpReward / 4, 1)} cha xp)`;
  helpers.log(ctx, () => result);
  return {
    success: false,
    code: ResponseCodeEnum.PhishingFailed,
    message: result,
  };
};

const phishingCacheCooldownReached = () => {
  const timeSinceLastRewardCache = new Date().getTime() - DarknetState.lastPhishingCacheTime.getTime();
  return timeSinceLastRewardCache > 3 * 60 * 1000; // 3 minutes;
};
