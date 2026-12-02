import { CONSTANTS } from "../Constants";
import { Player } from "@player";
import { BaseServer } from "../Server/BaseServer";
import { Server } from "../Server/Server";
import { RunningScript } from "./RunningScript";
import { getWeakenEffect, processSingleServerGrowth } from "../Server/ServerHelpers";
import { GetServer } from "../Server/AllServers";
import { formatPercent } from "../ui/formatNumber";
import { workerScripts } from "../Netscript/WorkerScripts";
import { scriptKey } from "../utils/helpers/scriptKey";

import type { ScriptFilePath } from "../Paths/ScriptFilePath";

function addNonNegativeSaturated(current: number, delta: number): number {
  const safeCurrent = Number.isFinite(current) && current >= 0 ? current : 0;
  const safeDelta = Number.isFinite(delta) && delta > 0 ? delta : 0;
  const sum = safeCurrent + safeDelta;
  return Number.isFinite(sum) ? sum : Number.MAX_VALUE;
}

export function scriptCalculateOfflineProduction(
  runningScript: RunningScript,
  playerLastUpdate: number,
  playerPlaytimeSinceLastAug: number,
): void {
  //The Player object stores the last update time from when we were online
  const thisUpdate = new Date().getTime();
  const lastUpdate = playerLastUpdate;
  const rawTimePassed = (thisUpdate - lastUpdate) / 1000;
  const timePassed = Number.isFinite(rawTimePassed) && rawTimePassed > 0 ? rawTimePassed : 0; //Seconds

  const hasValidOnlineTime = Number.isFinite(runningScript.onlineRunningTime) && runningScript.onlineRunningTime > 0;

  // EXP GAIN
  //Calculate the "confidence" rating of the script's true exp production. This is based
  //entirely off of time. We will arbitrarily say that if a script has been running for
  //4 hours (14400 sec) then we are completely confident in its ability
  let expGain = 0;
  if (hasValidOnlineTime) {
    let confidence = runningScript.onlineRunningTime / 14400;
    if (confidence >= 1) {
      confidence = 1;
    }
    const rawExpGain = confidence * (runningScript.onlineExpGained / runningScript.onlineRunningTime) * timePassed;
    if (Number.isFinite(rawExpGain) && rawExpGain > 0) {
      expGain = rawExpGain;
    }
  }
  Player.gainHackingExp(expGain);

  // MONEY GAIN
  // Money for offline script production is given to the player during engine load. In
  // this script we just update production records both of running scripts and in the
  // player data.
  const timePassedMs = timePassed * 1000;
  let moneyGain =
    Number.isFinite(playerPlaytimeSinceLastAug) && playerPlaytimeSinceLastAug > 0
      ? (runningScript.onlineMoneyMade / playerPlaytimeSinceLastAug) * timePassedMs * CONSTANTS.OfflineHackingIncome
      : 0;
  if (!Number.isFinite(moneyGain) || moneyGain <= 0) {
    moneyGain = 0;
  }
  Player.scriptProdSinceLastAug = addNonNegativeSaturated(Player.scriptProdSinceLastAug, moneyGain);

  // Update script stats
  runningScript.offlineRunningTime = addNonNegativeSaturated(runningScript.offlineRunningTime, timePassed);
  runningScript.offlineExpGained = addNonNegativeSaturated(runningScript.offlineExpGained, expGain);
  runningScript.offlineMoneyMade = addNonNegativeSaturated(runningScript.offlineMoneyMade, moneyGain);

  if (!hasValidOnlineTime) {
    return;
  }

  const host = GetServer(runningScript.server);
  if (host === null) {
    return;
  }

  // dataMap entry schema: [MoneyStolen, NumTimesHacked, NumTimesGrown, NumTimesWeaken]
  // GROW
  for (const [hostname, [, , growCount]] of runningScript.dataMap.entries()) {
    if (!Number.isFinite(growCount) || growCount <= 0) {
      continue;
    }
    const server = GetServer(hostname);
    if (!(server instanceof Server)) {
      continue;
    }
    const rawTimesGrown = Math.round(((0.5 * growCount) / runningScript.onlineRunningTime) * timePassed);
    const timesGrown = Number.isFinite(rawTimesGrown) && rawTimesGrown >= 0 ? rawTimesGrown : 0;
    runningScript.log(`Called on ${server.hostname} ${timesGrown} times while offline`);
    const growth = processSingleServerGrowth(server, timesGrown, host.cpuCores);
    runningScript.log(`'${server.hostname}' grown by ${formatPercent(growth - 1, 6)} while offline`);
  }

  // WEAKEN
  for (const [hostname, [, , , weakenCount]] of runningScript.dataMap.entries()) {
    if (!Number.isFinite(weakenCount) || weakenCount <= 0) {
      continue;
    }
    const serv = GetServer(hostname);
    if (!(serv instanceof Server)) {
      continue;
    }
    const rawTimesWeakened = Math.round(((0.5 * weakenCount) / runningScript.onlineRunningTime) * timePassed);
    const timesWeakened = Number.isFinite(rawTimesWeakened) && rawTimesWeakened >= 0 ? rawTimesWeakened : 0;
    runningScript.log(`Called weaken() on ${serv.hostname} ${timesWeakened} times while offline`);
    const weakenAmount = getWeakenEffect(timesWeakened, host.cpuCores);
    serv.weaken(weakenAmount);
  }
}

//Returns a RunningScript map containing scripts matching the filename and
//arguments on the designated server, or null if none were found
export function findRunningScripts(
  path: ScriptFilePath,
  args: (string | number | boolean)[],
  server: BaseServer,
): Map<number, RunningScript> | null {
  return server.runningScriptMap.get(scriptKey(path, args)) ?? null;
}

//Returns a RunningScript object with the given pid, or null
export function findRunningScriptByPid(pid: number): RunningScript | null {
  const ws = workerScripts.get(pid);
  if (!ws) return null;
  return ws.scriptRef;
}
