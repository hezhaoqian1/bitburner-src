import { setRemovedFunctions, type InternalAPI, type NetscriptContext } from "../Netscript/APIWrapper";
import type { CacheResult, Darknet as DarknetAPI, DarknetResult } from "@nsdefs";
import { helpers } from "../Netscript/NetscriptHelpers";
import { cancellableWorkerPromise } from "../Netscript/WorkerPromise";
import {
  addSessionToServer,
  addStockPromotion,
  analyzeDarknetRelayBackbone,
  analyzeDarknetTopologyHealth,
  calculateAuthenticationTime,
  calculateStockPromotionAmount,
  chargeServerMigration,
  checkDarknetServer,
  checkPassword,
  computeDarknetRelayStatus,
  type DarknetPathOptions,
  type DarknetRelayAnchorOptions,
  type DarknetRelayChainPlanOptions,
  type DarknetRelayCoverageMapOptions,
  type DarknetRelayExpansionOptions,
  type DarknetRelayHardeningOptions,
  type DarknetRelaySwapOptions,
  type DarknetServerData,
  exampleDarknetServerDetails,
  expectDarknetAccess,
  expectRunningOnDarknetServer,
  findDarknetShortestPath,
  freezeServer,
  GenericResponseMessage,
  getAuthResult,
  getBackdoorAuthTimeDebuff,
  getDarknetRelayCoverageMap,
  getDarknetServer,
  getHeartbleedDuration,
  getHeartbleedLogCaptureCount,
  getLabMaze,
  getLabyrinthDetails,
  getLabyrinthLocationReport,
  getLabyrinthRadarRange,
  getLabyrinthReconDuration,
  getMigrationInductionDuration,
  getMigrationProgress,
  getNextMutationPromise,
  getPasswordType,
  getPhishingAttackSpeed,
  getPositionInLab,
  getRamReallocationSpeed,
  getRewardFromCache,
  getServerLogs,
  getSetStasisLinkDuration,
  getSharedChars,
  getStasisLinkLimit,
  getStasisLinkServers,
  getStockPromotionSpeed,
  getSurroundingsVisualized,
  getTimeoutChance,
  handlePhishingAttack,
  handleRamBlockRemoved,
  handleStormSeed,
  isAuthenticated,
  isDarknetFlagEnabled,
  isDirectConnected,
  isLabyrinthServer,
  labData,
  logger,
  markHeartbleedUsed,
  MAX_PASSWORD_LENGTH,
  planDarknetRelayChain,
  planDarknetRelayExpansion,
  planDarknetRelayHardening,
  planDarknetRelaySwap,
  recommendNextDarknetRelayAnchor,
  ResponseCodeEnum,
  setStasisLink,
} from "../DarkNet/api/DarknetNetscriptApi";
import { Player } from "@player";
import { formatNumber } from "../ui/formatNumber";
import { GetServer } from "../Server/AllServers";
import { getStockFromSymbol } from "./StockMarket";
import { CompletedProgramName } from "@enums";
import { DarknetServer } from "../Server/DarknetServer";
import { SpecialServers } from "../Server/data/SpecialServers";
import { CONSTANTS } from "../Constants";
import { resolveCacheFilePath } from "../Paths/CacheFilePath";
import { shuffle } from "lodash";

type CompleteHeartbleedOptions = {
  peek: boolean;
  logsToCapture: number;
  additionalMsec: number;
};

function heartbleedOptions(ctx: NetscriptContext, opts: unknown): CompleteHeartbleedOptions {
  const defaults = {
    peek: false,
    logsToCapture: 1,
    additionalMsec: 0,
  };
  if (opts == null) {
    return defaults;
  }
  if (typeof opts !== "object") {
    throw helpers.errorMessage(ctx, `Invalid arguments: "options" is not an object`);
  }
  const options = {
    ...defaults,
    ...opts,
  };
  const peek = helpers.boolean(ctx, "options.peek", options.peek);
  const logsToCapture = helpers.positiveInteger(ctx, "options.logsToCapture", options.logsToCapture);
  const additionalMsec = helpers.integer(ctx, "options.additionalMsec", options.additionalMsec);
  if (additionalMsec < 0) {
    throw helpers.errorMessage(
      ctx,
      `Invalid arguments: "options.additionalMsec" (${options.additionalMsec}) must be a non-negative integer`,
    );
  }
  return {
    peek,
    logsToCapture,
    additionalMsec,
  };
}

function parseDarknetPathOptions(ctx: NetscriptContext, opts: unknown): DarknetPathOptions {
  if (opts == null) {
    return {};
  }
  if (typeof opts !== "object" || Array.isArray(opts)) {
    throw helpers.errorMessage(ctx, `Invalid arguments: "options" is not an object`);
  }
  const raw = opts as Record<string, unknown>;
  const parsed: DarknetPathOptions = {};
  if (Object.hasOwn(raw, "avoidOffline") && raw.avoidOffline !== undefined) {
    parsed.avoidOffline = helpers.boolean(ctx, "options.avoidOffline", raw.avoidOffline);
  }
  if (Object.hasOwn(raw, "avoidUnauthenticated") && raw.avoidUnauthenticated !== undefined) {
    parsed.avoidUnauthenticated = helpers.boolean(ctx, "options.avoidUnauthenticated", raw.avoidUnauthenticated);
  }
  if (Object.hasOwn(raw, "preferStasis") && raw.preferStasis !== undefined) {
    parsed.preferStasis = helpers.boolean(ctx, "options.preferStasis", raw.preferStasis);
  }
  if (Object.hasOwn(raw, "maxHops") && raw.maxHops !== undefined) {
    const maxHops = helpers.number(ctx, "options.maxHops", raw.maxHops);
    if (!Number.isInteger(maxHops) || maxHops < 0) {
      throw helpers.errorMessage(
        ctx,
        `Invalid arguments: "options.maxHops" (${maxHops}) must be a non-negative integer`,
      );
    }
    parsed.maxHops = maxHops;
  }
  return parsed;
}

function parseDarknetRelayAnchorOptions(ctx: NetscriptContext, opts: unknown): DarknetRelayAnchorOptions {
  if (opts == null) {
    return {};
  }
  if (typeof opts !== "object" || Array.isArray(opts)) {
    throw helpers.errorMessage(ctx, `Invalid arguments: "options" is not an object`);
  }
  const raw = opts as Record<string, unknown>;
  const parsed: DarknetRelayAnchorOptions = {};
  if (Object.hasOwn(raw, "requireAuthenticated") && raw.requireAuthenticated !== undefined) {
    parsed.requireAuthenticated = helpers.boolean(ctx, "options.requireAuthenticated", raw.requireAuthenticated);
  }
  if (Object.hasOwn(raw, "targetHost") && raw.targetHost !== undefined) {
    if (typeof raw.targetHost !== "string") {
      throw helpers.errorMessage(ctx, `Invalid arguments: "options.targetHost" expected to be a string.`, "TYPE");
    }
    parsed.targetHost = helpers.string(ctx, "options.targetHost", raw.targetHost);
  }
  return parsed;
}

function parseDarknetRelayChainPlanOptions(ctx: NetscriptContext, opts: unknown): DarknetRelayChainPlanOptions {
  if (opts == null) {
    return {};
  }
  if (typeof opts !== "object" || Array.isArray(opts)) {
    throw helpers.errorMessage(ctx, `Invalid arguments: "options" is not an object`);
  }
  const raw = opts as Record<string, unknown>;
  const parsed: DarknetRelayChainPlanOptions = {};
  if (Object.hasOwn(raw, "requireAuthenticated") && raw.requireAuthenticated !== undefined) {
    parsed.requireAuthenticated = helpers.boolean(ctx, "options.requireAuthenticated", raw.requireAuthenticated);
  }
  if (Object.hasOwn(raw, "anchorTarget") && raw.anchorTarget !== undefined) {
    parsed.anchorTarget = helpers.boolean(ctx, "options.anchorTarget", raw.anchorTarget);
  }
  if (Object.hasOwn(raw, "maxNewAnchors") && raw.maxNewAnchors !== undefined) {
    const maxNewAnchors = helpers.number(ctx, "options.maxNewAnchors", raw.maxNewAnchors);
    if (!Number.isInteger(maxNewAnchors) || maxNewAnchors < 0) {
      throw helpers.errorMessage(
        ctx,
        `Invalid arguments: "options.maxNewAnchors" (${maxNewAnchors}) must be a non-negative integer`,
      );
    }
    parsed.maxNewAnchors = maxNewAnchors;
  }
  return parsed;
}

function parseDarknetRelaySwapOptions(ctx: NetscriptContext, opts: unknown): DarknetRelaySwapOptions {
  if (opts == null) {
    return {};
  }
  if (typeof opts !== "object" || Object.prototype.toString.call(opts) !== "[object Object]") {
    throw helpers.errorMessage(ctx, `Invalid arguments: "options" is not an object`);
  }
  const raw = opts as Record<string, unknown>;
  const parsed: DarknetRelaySwapOptions = {};
  if (Object.hasOwn(raw, "targetHost") && raw.targetHost !== undefined) {
    if (typeof raw.targetHost !== "string") {
      throw helpers.errorMessage(ctx, `Invalid arguments: "options.targetHost" expected to be a string.`, "TYPE");
    }
    parsed.targetHost = helpers.string(ctx, "options.targetHost", raw.targetHost);
  }
  if (Object.hasOwn(raw, "includeUnauthenticated") && raw.includeUnauthenticated !== undefined) {
    parsed.includeUnauthenticated = helpers.boolean(ctx, "options.includeUnauthenticated", raw.includeUnauthenticated);
  }
  if (Object.hasOwn(raw, "allowBackboneShrink") && raw.allowBackboneShrink !== undefined) {
    parsed.allowBackboneShrink = helpers.boolean(ctx, "options.allowBackboneShrink", raw.allowBackboneShrink);
  }
  return parsed;
}

function parseDarknetRelayCoverageMapOptions(ctx: NetscriptContext, opts: unknown): DarknetRelayCoverageMapOptions {
  if (opts == null) {
    return {};
  }
  if (typeof opts !== "object" || Object.prototype.toString.call(opts) !== "[object Object]") {
    throw helpers.errorMessage(ctx, `Invalid arguments: "options" is not an object`);
  }
  const raw = opts as Record<string, unknown>;
  const parsed: DarknetRelayCoverageMapOptions = {};
  if (Object.hasOwn(raw, "coveredOnly") && raw.coveredOnly !== undefined) {
    parsed.coveredOnly = helpers.boolean(ctx, "options.coveredOnly", raw.coveredOnly);
  }
  if (Object.hasOwn(raw, "authenticatedOnly") && raw.authenticatedOnly !== undefined) {
    parsed.authenticatedOnly = helpers.boolean(ctx, "options.authenticatedOnly", raw.authenticatedOnly);
  }
  if (Object.hasOwn(raw, "includeFrozen") && raw.includeFrozen !== undefined) {
    parsed.includeFrozen = helpers.boolean(ctx, "options.includeFrozen", raw.includeFrozen);
  }
  if (Object.hasOwn(raw, "includeLabyrinth") && raw.includeLabyrinth !== undefined) {
    parsed.includeLabyrinth = helpers.boolean(ctx, "options.includeLabyrinth", raw.includeLabyrinth);
  }
  return parsed;
}

function parseDarknetRelayExpansionOptions(ctx: NetscriptContext, opts: unknown): DarknetRelayExpansionOptions {
  const defaultBudget = Math.max(0, getStasisLinkLimit() - getStasisLinkServers().length);
  if (opts == null) {
    return { maxNewAnchors: defaultBudget };
  }
  if (typeof opts !== "object" || Object.prototype.toString.call(opts) !== "[object Object]") {
    throw helpers.errorMessage(ctx, `Invalid arguments: "options" is not an object`);
  }
  const raw = opts as Record<string, unknown>;
  const parsed: DarknetRelayExpansionOptions = {};
  if (Object.hasOwn(raw, "maxNewAnchors") && raw.maxNewAnchors !== undefined) {
    if (typeof raw.maxNewAnchors !== "number") {
      throw helpers.errorMessage(
        ctx,
        `Invalid arguments: "options.maxNewAnchors" expected to be a non-negative integer.`,
        "TYPE",
      );
    }
    if (!Number.isInteger(raw.maxNewAnchors) || raw.maxNewAnchors < 0) {
      throw helpers.errorMessage(
        ctx,
        `Invalid arguments: "options.maxNewAnchors" (${raw.maxNewAnchors}) must be a non-negative integer.`,
        "VALUE",
      );
    }
    parsed.maxNewAnchors = raw.maxNewAnchors;
  } else {
    parsed.maxNewAnchors = defaultBudget;
  }
  if (Object.hasOwn(raw, "targetHost") && raw.targetHost !== undefined) {
    if (typeof raw.targetHost !== "string") {
      throw helpers.errorMessage(ctx, `Invalid arguments: "options.targetHost" expected to be a string.`, "TYPE");
    }
    parsed.targetHost = helpers.string(ctx, "options.targetHost", raw.targetHost);
  }
  if (Object.hasOwn(raw, "preferLabyrinth") && raw.preferLabyrinth !== undefined) {
    parsed.preferLabyrinth = helpers.boolean(ctx, "options.preferLabyrinth", raw.preferLabyrinth);
  }
  if (Object.hasOwn(raw, "includeUnauthenticated") && raw.includeUnauthenticated !== undefined) {
    parsed.includeUnauthenticated = helpers.boolean(ctx, "options.includeUnauthenticated", raw.includeUnauthenticated);
  }
  return parsed;
}

function parseDarknetRelayHardeningOptions(ctx: NetscriptContext, opts: unknown): DarknetRelayHardeningOptions {
  const defaultBudget = Math.max(0, getStasisLinkLimit() - getStasisLinkServers().length);
  if (opts == null) {
    return { maxNewAnchors: defaultBudget };
  }
  if (typeof opts !== "object" || Object.prototype.toString.call(opts) !== "[object Object]") {
    throw helpers.errorMessage(ctx, `Invalid arguments: "options" is not an object`);
  }
  const raw = opts as Record<string, unknown>;
  const parsed: DarknetRelayHardeningOptions = {};
  if (Object.hasOwn(raw, "maxNewAnchors") && raw.maxNewAnchors !== undefined) {
    if (typeof raw.maxNewAnchors !== "number") {
      throw helpers.errorMessage(
        ctx,
        `Invalid arguments: "options.maxNewAnchors" expected to be a non-negative integer.`,
        "TYPE",
      );
    }
    if (!Number.isInteger(raw.maxNewAnchors) || raw.maxNewAnchors < 0) {
      throw helpers.errorMessage(
        ctx,
        `Invalid arguments: "options.maxNewAnchors" (${raw.maxNewAnchors}) must be a non-negative integer.`,
        "VALUE",
      );
    }
    parsed.maxNewAnchors = raw.maxNewAnchors;
  } else {
    parsed.maxNewAnchors = defaultBudget;
  }
  if (Object.hasOwn(raw, "targetBridge") && raw.targetBridge !== undefined) {
    if (typeof raw.targetBridge !== "string") {
      throw helpers.errorMessage(ctx, `Invalid arguments: "options.targetBridge" expected to be a string.`, "TYPE");
    }
    if (raw.targetBridge.trim().length === 0) {
      throw helpers.errorMessage(ctx, `Invalid arguments: "options.targetBridge" must be a non-empty string.`, "VALUE");
    }
    parsed.targetBridge = helpers.string(ctx, "options.targetBridge", raw.targetBridge);
  }
  if (Object.hasOwn(raw, "requireAdminRights") && raw.requireAdminRights !== undefined) {
    parsed.requireAdminRights = helpers.boolean(ctx, "options.requireAdminRights", raw.requireAdminRights);
  }
  return parsed;
}

export function NetscriptDarknet(): InternalAPI<DarknetAPI> {
  const darknetFunctions: InternalAPI<DarknetAPI> = {
    authenticate: (ctx: NetscriptContext, _host, _password, _additionalMsec): Promise<DarknetResult> => {
      const targetHost = helpers.string(ctx, "host", _host);
      const password = helpers.string(ctx, "password", _password);
      const additionalMsec = helpers.number(ctx, "additionalMsec", _additionalMsec ?? 0);
      if (!Number.isFinite(additionalMsec) || additionalMsec < 0) {
        throw helpers.errorMessage(ctx, `Invalid arguments: "additionalMsec" is not a positive integer`);
      }
      if (password.length > MAX_PASSWORD_LENGTH * 2) {
        // No password will ever be this long, and this prevents extremely long password attempts from causing performance issues,
        // or feedback loops where longer and longer passwords are attempted due to player script bugs.
        throw helpers.errorMessage(
          ctx,
          `Invalid arguments: "password" is too long. Attempted length: ${
            password.length
          }. Attempted password starts with ${password.slice(0, 100)} `,
        );
      }
      const serverCheck = checkDarknetServer(ctx, targetHost, {
        requireDirectConnection: true,
      });
      if (!serverCheck.success) {
        return helpers.netscriptDelay(ctx, 100).then(() => ({
          success: false,
          code: serverCheck.code,
          message: serverCheck.message,
        }));
      }
      const server = serverCheck.server;

      const threads = ctx.workerScript.scriptRef.threads;
      const sharedChars = getSharedChars(server.password, password);
      const networkDelay = calculateAuthenticationTime(server, Player, threads, sharedChars) + additionalMsec;

      logger(ctx)(
        `Connecting to ${server.hostname} with password '${password}'... (Est: ${formatNumber(
          networkDelay / 1000,
          1,
        )}s)`,
      );

      return helpers.netscriptDelay(ctx, networkDelay).then(() => {
        const serverCheck = checkDarknetServer(ctx, targetHost, { requireDirectConnection: true });
        if (!serverCheck.success) {
          return helpers.netscriptDelay(ctx, 100).then(() => ({
            success: false,
            code: serverCheck.code,
            message: serverCheck.message,
          }));
        }

        const server = serverCheck.server;
        // Authentication has a chance to timeout based on darknet instability
        if (Math.random() < getTimeoutChance()) {
          logger(ctx)(`Authentication to ${server.hostname} timed out due to network instability. Please try again.`);
          return {
            success: false,
            code: ResponseCodeEnum.RequestTimeOut,
            message: GenericResponseMessage.RequestTimeOut,
          };
        }

        const authResult = getAuthResult(server, password, threads, networkDelay, ctx.workerScript.pid);
        const success = authResult.result.success;
        const xp = formatNumber(authResult.xpGained, 1);
        logger(ctx)(`Authentication on ${server.hostname} ${success ? "succeeded" : "failed"}. (Gained ${xp} cha xp)`);

        if (isLabyrinthServer(server.hostname)) {
          return {
            success: success,
            code: authResult.response.code,
            message: authResult.response.message,
            data: authResult.response.data,
          };
        }

        return {
          success: success,
          code: authResult.result.code,
          message: authResult.result.message,
        };
      });
    },
    connectToSession: (ctx: NetscriptContext, _host, _password): DarknetResult => {
      const targetHost = helpers.string(ctx, "host", _host);
      const token = helpers.string(ctx, "password", _password);
      if (token.length > 100) {
        throw helpers.errorMessage(
          ctx,
          `Invalid arguments: "password" is too long. Attempted length: ${
            token.length
          }. Attempted password starts with ${token.slice(0, 100)} `,
        );
      }
      const serverCheck = checkDarknetServer(ctx, targetHost, {
        requireAdminRights: true,
      });
      if (!serverCheck.success) {
        return {
          success: false,
          code: serverCheck.code,
          message: serverCheck.message,
        };
      }
      const server = serverCheck.server;

      const result = checkPassword(server, token, ctx.workerScript.pid, 0);
      if (result.code !== ResponseCodeEnum.Success) {
        logger(ctx)(
          `${server.hostname} does not recognise that password. Use ns.dnet.authenticate() to create a session.`,
        );
        return {
          success: false,
          code: ResponseCodeEnum.AuthFailure,
          message: GenericResponseMessage.AuthFailure,
        };
      }
      addSessionToServer(server, ctx.workerScript.pid);
      logger(ctx)(`Authentication on ${server.hostname} succeeded.`);
      return {
        success: true,
        code: ResponseCodeEnum.Success,
        message: GenericResponseMessage.Success,
      };
    },
    freezeServer: (ctx: NetscriptContext, _host) => {
      const targetHost = helpers.string(ctx, "host", _host);
      const serverCheck = checkDarknetServer(ctx, targetHost, {
        preventUseOnStationaryServers: "nonFrozen",
        requireDirectConnection: true,
      });
      if (!serverCheck.success) {
        return {
          success: false,
          code: serverCheck.code,
          message: serverCheck.message,
        };
      }
      const server = serverCheck.server;
      freezeServer(server);
      logger(ctx)(`Froze ${server.hostname}`);
      return {
        success: true,
        code: ResponseCodeEnum.Success,
        message: GenericResponseMessage.Success,
      };
    },
    heartbleed: (ctx: NetscriptContext, _host, _opts): Promise<DarknetResult & { logs: string[] }> => {
      const targetHost = helpers.string(ctx, "host", _host ?? ctx.workerScript.hostname);
      const options = heartbleedOptions(ctx, _opts);
      const serverCheck = checkDarknetServer(ctx, targetHost, {
        requireDirectConnection: true,
      });
      if (!serverCheck.success) {
        return helpers.netscriptDelay(ctx, 100).then(() => ({
          success: false,
          code: serverCheck.code,
          message: serverCheck.message,
          logs: [],
        }));
      }
      const server = serverCheck.server;
      if (server.hostname !== SpecialServers.DarkWeb && !(server.maxRam > 0)) {
        logger(ctx)(`${server.hostname} is frozen or offline.`);
        return helpers.netscriptDelay(ctx, 100).then(() => ({
          success: false,
          code: ResponseCodeEnum.ServiceUnavailable,
          message: GenericResponseMessage.ServiceUnavailable,
          logs: [],
        }));
      }
      const { durationMs: networkDelay } = getHeartbleedDuration(
        server,
        ctx.workerScript.scriptRef.threads,
        options.additionalMsec ?? 0,
      );
      logger(ctx)(
        `Attempting to extract data from ${server.hostname}... (Est: ${formatNumber(networkDelay / 1000, 1)}s)`,
      );
      const strictValidation = isDarknetFlagEnabled("strictDarknetTargetValidation");
      if (!strictValidation) {
        markHeartbleedUsed();
      }

      if (Player.skills.charisma < server.requiredCharismaSkill) {
        logger(ctx)(
          `You need a higher charisma level to extract data from ${server.hostname}. (${server.requiredCharismaSkill} required)`,
        );
        return helpers.netscriptDelay(ctx, 100).then(() => ({
          success: false,
          code: ResponseCodeEnum.NotEnoughCharisma,
          message: GenericResponseMessage.NotEnoughCharisma,
          logs: [],
        }));
      }

      if (strictValidation) {
        markHeartbleedUsed();
      }

      return helpers.netscriptDelay(ctx, networkDelay).then(() => {
        const serverCheck = checkDarknetServer(ctx, targetHost, { requireDirectConnection: true });
        if (!serverCheck.success) {
          return {
            success: false,
            code: serverCheck.code,
            message: serverCheck.message,
            logs: [],
          };
        }
        const refreshedServer = serverCheck.server;
        if (refreshedServer.hostname !== SpecialServers.DarkWeb && !(refreshedServer.maxRam > 0)) {
          logger(ctx)(`${refreshedServer.hostname} is frozen or offline.`);
          return {
            success: false,
            code: ResponseCodeEnum.ServiceUnavailable,
            message: GenericResponseMessage.ServiceUnavailable,
            logs: [],
          };
        }
        const safeCharisma =
          Number.isFinite(Player.skills.charisma) && Player.skills.charisma >= 0 ? Player.skills.charisma : 0;
        const rawXpGained = Player.mults.charisma_exp * 50 * ((500 + safeCharisma) / 500);
        const xpGained = Number.isFinite(rawXpGained) && rawXpGained > 0 ? rawXpGained : 0;
        Player.gainCharismaExp(xpGained);

        const { totalLogs, bonusLogs } = getHeartbleedLogCaptureCount(refreshedServer, options.logsToCapture);
        const capturedLogs = getServerLogs(refreshedServer, totalLogs, options.peek);
        const extraExtracted = Math.max(0, capturedLogs.length - options.logsToCapture);
        const relayLogSuffix =
          bonusLogs > 0 && extraExtracted > 0
            ? ` (+${extraExtracted} Relay ${extraExtracted === 1 ? "log" : "logs"})`
            : "";
        logger(ctx)(
          `Extracted log data from ${refreshedServer.hostname}... (Gained ${formatNumber(
            xpGained,
            1,
          )} cha xp)${relayLogSuffix}`,
        );

        return {
          success: true,
          code: ResponseCodeEnum.Success,
          message: GenericResponseMessage.Success,
          logs: capturedLogs.map((log) =>
            typeof log.message === "string" ? log.message : JSON.stringify(log.message),
          ),
        };
      });
    },
    openCache: (ctx: NetscriptContext, _fileName, _suppressToast): CacheResult => {
      const fileName = helpers.string(ctx, "fileName", _fileName);
      const suppressToast = helpers.boolean(ctx, "suppressToast", _suppressToast ?? false);
      const server = expectRunningOnDarknetServer(ctx);
      expectDarknetAccess(ctx);

      const path = resolveCacheFilePath(fileName);
      if (!path) {
        throw helpers.errorMessage(ctx, `Invalid cache file. (File must end in .cache) : ${fileName}`);
      }
      const hasCacheFile = server.caches.includes(path);
      if (!hasCacheFile) {
        throw helpers.errorMessage(ctx, `Cache file not found: ${fileName} on server ${server.hostname}`);
      }

      const result = getRewardFromCache(server, path, suppressToast);
      server.caches = server.caches.filter((cache) => cache !== path);
      logger(ctx)(`Data file ${path} opened. ${result.message}.`);
      return result;
    },
    probe: (ctx: NetscriptContext, _returnByIp): string[] => {
      const returnByIP = helpers.boolean(ctx, "returnByIP", _returnByIp ?? false);
      expectDarknetAccess(ctx);
      const server = ctx.workerScript.getServer();
      const out = [];
      for (const neighbor of server.serversOnNetwork) {
        const neighborServer = GetServer(neighbor);
        if (!(neighborServer instanceof DarknetServer)) {
          continue;
        }
        const entry = helpers.returnServerID(neighborServer, { returnByIP });
        if (entry) {
          out.push(entry);
        }
      }
      helpers.log(ctx, () => `Returned ${out.length} connections for ${server.hostname}`);
      // The order of results is shuffled. This is to avoid clues to the network structure
      // like there are in the standard network's scan results order.
      return shuffle(out);
    },
    setStasisLink: (ctx: NetscriptContext, _shouldLink): Promise<DarknetResult> => {
      const shouldLink = helpers.boolean(ctx, "shouldLink", _shouldLink ?? true);
      const targetHost = ctx.workerScript.getServer().hostname;
      const serverCheck = checkDarknetServer(ctx, targetHost);
      if (!serverCheck.success) {
        return helpers.netscriptDelay(ctx, 100).then(() => ({
          success: false,
          code: serverCheck.code,
          message: serverCheck.message,
        }));
      }
      const server = serverCheck.server;
      const stasisLinkCount = getStasisLinkServers().length;
      const stasisLinkLimit = getStasisLinkLimit();
      if (shouldLink && !server.hasStasisLink && stasisLinkCount >= stasisLinkLimit) {
        helpers.log(ctx, () => `Stasis link limit reached. (${stasisLinkCount}/${stasisLinkLimit})`);
        return helpers.netscriptDelay(ctx, 100).then(() => ({
          success: false,
          code: ResponseCodeEnum.StasisLinkLimitReached,
          message: GenericResponseMessage.StasisLinkLimitReached,
        }));
      }
      const baseDuration = getSetStasisLinkDuration();
      const durationMs = getSetStasisLinkDuration(server);
      helpers.log(ctx, () =>
        durationMs < baseDuration
          ? `Beginning stasis ${shouldLink ? "" : "removal "}procedure on ${server.hostname}... (Est: ${formatNumber(
              durationMs / 1000,
              1,
            )}s, Relay Sync)`
          : `Beginning stasis ${shouldLink ? "" : "removal "}procedure on ${server.hostname}... (Est: 30s)`,
      );
      return helpers.netscriptDelay(ctx, durationMs).then(() => {
        const postCheck = checkDarknetServer(ctx, targetHost);
        if (!postCheck.success) {
          return {
            success: false,
            code: postCheck.code,
            message: postCheck.message,
          };
        }
        const postServer = postCheck.server;
        if (shouldLink && postServer.maxRam <= 0) {
          return {
            success: false,
            code: ResponseCodeEnum.ServiceUnavailable,
            message: GenericResponseMessage.ServiceUnavailable,
          };
        }
        return setStasisLink(ctx, postServer, shouldLink);
      });
    },
    getStasisLinkLimit: (ctx: NetscriptContext): number => {
      expectDarknetAccess(ctx);
      const limit = getStasisLinkLimit();
      logger(ctx)(`Stasis link limit: ${limit}`);
      return limit;
    },
    getStasisLinkedServers: (ctx: NetscriptContext, _returnByIP): string[] => {
      const returnByIp = helpers.boolean(ctx, "returnByIP", _returnByIP ?? false);
      expectDarknetAccess(ctx);
      const servers = getStasisLinkServers();
      const serverNames = servers.map((s) => (returnByIp ? s.ip : s.hostname));
      logger(ctx)(`Stasis linked servers: ${serverNames}`);
      return serverNames;
    },
    getServerDetails: (ctx, _host) => {
      const targetHost = helpers.string(ctx, "host", _host ?? ctx.workerScript.hostname);
      const serverCheck = checkDarknetServer(ctx, targetHost);
      if (!serverCheck.success) {
        logger(ctx)(serverCheck.message);
        return {
          ...exampleDarknetServerDetails,
          isOnline: false,
        } satisfies ReturnType<DarknetAPI["getServerDetails"]>;
      }
      const targetServer = serverCheck.server;
      const localServer = ctx.workerScript.getServer();
      const isConnected = isDirectConnected(localServer, targetServer);
      const hasSession = isAuthenticated(targetServer, ctx.workerScript.pid);
      const depth = isLabyrinthServer(targetServer.hostname)
        ? labData[targetServer.hostname].depth
        : targetServer.depth;
      return {
        isOnline: true,
        isConnectedToCurrentServer: isConnected,
        hasSession,
        modelId: targetServer.modelId,
        passwordHint: targetServer.staticPasswordHint,
        data: targetServer.passwordHintData ?? "",
        logTrafficInterval: targetServer.logTrafficInterval,
        passwordLength: targetServer.password.length,
        passwordFormat: getPasswordType(targetServer.password),
        blockedRam: targetServer.blockedRam,
        difficulty: targetServer.difficulty,
        requiredCharismaSkill: targetServer.requiredCharismaSkill,
        depth: depth,
        isStationary: targetServer.isStationary,
      } satisfies ReturnType<DarknetAPI["getServerDetails"]>;
    },
    induceServerMigration: (ctx, _host): Promise<DarknetResult & { progress: number }> => {
      const targetHost = helpers.string(ctx, "host", _host);
      const progressKey = isDarknetFlagEnabled("strictDarknetTargetValidation")
        ? getDarknetServer(targetHost)?.hostname ?? targetHost
        : targetHost;
      const currentProgress = getMigrationProgress(progressKey);
      const serverCheck = checkDarknetServer(ctx, targetHost, {
        requireDirectConnection: true,
        preventUseOnStationaryServers: true,
      });
      if (!serverCheck.success) {
        return helpers.netscriptDelay(ctx, 100).then(() => ({
          success: false,
          code: serverCheck.code,
          message: serverCheck.message,
          progress: currentProgress,
        }));
      }
      if (serverCheck.server.hostname === ctx.workerScript.hostname) {
        const message = `Cannot induce migration on a script's own server. induceServerMigration must target a neighboring connected server.`;
        logger(ctx)(message);
        return helpers.netscriptDelay(ctx, 100).then(() => ({
          success: false,
          code: ResponseCodeEnum.DirectConnectionRequired,
          message: message,
          progress: currentProgress,
        }));
      }
      const server = serverCheck.server;
      if (server.hasStasisLink || !(server.maxRam > 0)) {
        const message = server.hasStasisLink
          ? `Cannot induce migration on '${server.hostname}' because it has an active stasis link.`
          : `Cannot induce migration on '${server.hostname}' because it is frozen or offline.`;
        logger(ctx)(message);
        return helpers.netscriptDelay(ctx, 100).then(() => ({
          success: false,
          code: ResponseCodeEnum.Forbidden,
          message,
          progress: currentProgress,
        }));
      }
      const durationMs = getMigrationInductionDuration(server);
      logger(ctx)(
        durationMs < 6000
          ? `Inducing server migration of ${server.hostname}... (Est: ${formatNumber(
              durationMs / 1000,
              1,
            )}s, Relay Boost)`
          : `Inducing server migration of ${server.hostname}... (Est: 6s)`,
      );

      // induceServerMigration's delay is normally 6s (or shorter with darknetRelayMigrationBoost). We should skip this delay in Jest tests.
      return helpers.netscriptDelay(ctx, !CONSTANTS.isInTestEnvironment ? durationMs : 0).then(() => {
        const serverCheck = checkDarknetServer(ctx, targetHost, {
          requireDirectConnection: true,
          preventUseOnStationaryServers: true,
        });
        if (!serverCheck.success) {
          const postDelayProgressKey = isDarknetFlagEnabled("strictDarknetTargetValidation")
            ? getDarknetServer(targetHost)?.hostname ?? progressKey
            : targetHost;
          return helpers.netscriptDelay(ctx, 100).then(() => ({
            success: false,
            code: serverCheck.code,
            message: serverCheck.message,
            progress: getMigrationProgress(postDelayProgressKey),
          }));
        }
        const server = serverCheck.server;
        if (server.hasStasisLink || !(server.maxRam > 0)) {
          const message = server.hasStasisLink
            ? `Cannot induce migration on '${server.hostname}' because it has an active stasis link.`
            : `Cannot induce migration on '${server.hostname}' because it is frozen or offline.`;
          logger(ctx)(message);
          return helpers.netscriptDelay(ctx, 100).then(() => ({
            success: false,
            code: ResponseCodeEnum.Forbidden,
            message,
            progress: getMigrationProgress(server.hostname),
          }));
        }
        const result = chargeServerMigration(server, ctx.workerScript.scriptRef.threads);

        logger(ctx)(
          `Induced ${formatNumber(result.chargeIncrease * 100)}%. Migration prep is now at ${formatNumber(
            result.newCharge * 100,
          )}%. (Gained ${formatNumber(result.xpGained)} cha xp)`,
        );
        if (result.newCharge >= 1) {
          if (result.migrated) {
            logger(ctx)(`${server.hostname} has been migrated!`);
          } else {
            const blockedMessage = `${server.hostname} migration is charged to 100%, but migration is currently blocked while the server is open or connected.`;
            logger(ctx)(blockedMessage);
            return {
              success: false,
              code: ResponseCodeEnum.Forbidden,
              message: blockedMessage,
              progress: result.newCharge,
            };
          }
        }
        return {
          success: true,
          code: ResponseCodeEnum.Success,
          message: GenericResponseMessage.Success,
          progress: result.newCharge,
        };
      });
    },
    unleashStormSeed: (ctx): DarknetResult => {
      expectDarknetAccess(ctx);
      const server = ctx.workerScript.getServer();
      if (server instanceof DarknetServer && server.hostname !== SpecialServers.DarkWeb && !(server.maxRam > 0)) {
        const result = `${server.hostname} is frozen or offline.`;
        logger(ctx)(result);
        return {
          success: false,
          code: ResponseCodeEnum.ServiceUnavailable,
          message: result,
        };
      }
      const hasStormSeed = server.programs.includes(CompletedProgramName.stormSeed);
      if (!hasStormSeed) {
        const result = `${CompletedProgramName.stormSeed} not found on ${server.hostname}`;
        logger(ctx)(result);
        return {
          success: false,
          code: ResponseCodeEnum.NotFound,
          message: GenericResponseMessage.NotFound,
        };
      }

      if (!handleStormSeed(server)) {
        const result = "A Darknet webstorm is already in progress.";
        logger(ctx)(result);
        return {
          success: false,
          code: ResponseCodeEnum.ServiceUnavailable,
          message: result,
        };
      }
      const result = `The webstorm has been unleashed...`;
      logger(ctx)(result);
      return {
        success: true,
        code: ResponseCodeEnum.Success,
        message: GenericResponseMessage.Success,
      };
    },
    isDarknetServer: (ctx, _host) => {
      const targetHost = helpers.string(ctx, "host", _host ?? ctx.workerScript.hostname);
      return getDarknetServer(targetHost) !== null;
    },
    memoryReallocation: (ctx, _host): Promise<DarknetResult> => {
      const targetHost = helpers.string(ctx, "host", _host ?? ctx.workerScript.hostname);
      const serverCheck = checkDarknetServer(ctx, targetHost, {
        requireDirectConnection: true,
        requireAdminRights: true,
      });
      if (!serverCheck.success) {
        return helpers.netscriptDelay(ctx, 100).then(() => ({
          success: false,
          code: serverCheck.code,
          message: serverCheck.message,
        }));
      }
      const server = serverCheck.server;

      if (server.blockedRam <= 0) {
        logger(ctx)(`Server ${server.hostname} has no host-owned ram left to reallocate.`);
        return helpers.netscriptDelay(ctx, 100).then(() => ({
          success: false,
          code: ResponseCodeEnum.NoBlockRAM,
          message: GenericResponseMessage.NoBlockRAM,
        }));
      }

      logger(ctx)(`Attempting to liberate RAM from '${server.hostname}'s owner ...`);
      const delayTime = getRamReallocationSpeed(server);

      return helpers.netscriptDelay(ctx, delayTime).then(() => {
        const serverCheck = checkDarknetServer(ctx, targetHost, {
          requireDirectConnection: true,
          requireAdminRights: true,
        });
        if (!serverCheck.success) {
          return helpers.netscriptDelay(ctx, 100).then(() => ({
            success: false,
            code: serverCheck.code,
            message: serverCheck.message,
          }));
        }
        const server = serverCheck.server;
        if (server.blockedRam <= 0) {
          logger(ctx)(`Server ${server.hostname} has no host-owned ram left to reallocate.`);
          return {
            success: false,
            code: ResponseCodeEnum.NoBlockRAM,
            message: GenericResponseMessage.NoBlockRAM,
          };
        }
        return handleRamBlockRemoved(ctx, server);
      });
    },
    getBlockedRam: (ctx, _host): number => {
      const targetHost = helpers.string(ctx, "host", _host ?? ctx.workerScript.hostname);
      const serverCheck = checkDarknetServer(ctx, targetHost);
      if (!serverCheck.success) {
        return 0;
      }
      return serverCheck.server.blockedRam;
    },
    getDepth: (ctx, _host): number => {
      const targetHost = helpers.string(ctx, "host", _host ?? ctx.workerScript.hostname);
      const serverCheck = checkDarknetServer(ctx, targetHost);
      if (!serverCheck.success) {
        return -1;
      }
      const server = serverCheck.server;
      if (isDarknetFlagEnabled("strictDarknetTargetValidation") && isLabyrinthServer(server.hostname)) {
        return labData[server.hostname].depth;
      }
      return server.depth;
    },
    promoteStock: (ctx: NetscriptContext, _symbol): Promise<DarknetResult> => {
      if (!Player.hasTixApiAccess) {
        throw helpers.errorMessage(ctx, `You don't have TIX API Access! Cannot use ${ctx.function}()`);
      }
      const symbol = helpers.string(ctx, "symbol", _symbol);
      const stock = getStockFromSymbol(ctx, symbol);
      const server = expectRunningOnDarknetServer(ctx);
      expectDarknetAccess(ctx);
      const targetHost = server.hostname;

      const waitTime = getStockPromotionSpeed(server);
      logger(ctx)(
        `Spreading ${stock.name} stock propaganda to raise volatility... (Est: ${formatNumber(waitTime / 1000, 1)}s)`,
      );

      return helpers.netscriptDelay(ctx, waitTime).then(() => {
        const postCheck = checkDarknetServer(ctx, targetHost);
        if (!postCheck.success) {
          return {
            success: false,
            code: postCheck.code,
            message: postCheck.message,
          };
        }
        const postServer = postCheck.server;
        if (postServer.maxRam <= 0) {
          return {
            success: false,
            code: ResponseCodeEnum.ServiceUnavailable,
            message: GenericResponseMessage.ServiceUnavailable,
          };
        }
        const threads = ctx.workerScript.scriptRef.threads;
        const safePostCharisma =
          Number.isFinite(Player.skills.charisma) && Player.skills.charisma >= 0 ? Player.skills.charisma : 0;
        const {
          amount: promotionAmount,
          boosted,
          promoMult,
        } = calculateStockPromotionAmount(postServer, threads, safePostCharisma);
        addStockPromotion(symbol, promotionAmount);

        const rawChaXp = Player.mults.charisma_exp * threads * 10 * ((200 + safePostCharisma) / 200);
        const chaXp = Number.isFinite(rawChaXp) && rawChaXp > 0 ? rawChaXp : 0;
        Player.gainCharismaExp(chaXp);

        const boostSuffix = boosted ? ` (+${((promoMult - 1) * 100).toFixed(1)}% Relay Promo)` : "";
        logger(ctx)(`Spread promotion for ${stock.name}. (Gained ${formatNumber(chaXp, 1)} cha xp)${boostSuffix}`);
        return {
          success: true,
          code: ResponseCodeEnum.Success,
          message: GenericResponseMessage.Success,
        };
      });
    },
    phishingAttack: (ctx: NetscriptContext): Promise<DarknetResult> => {
      const server = expectRunningOnDarknetServer(ctx);
      expectDarknetAccess(ctx);
      const targetHost = server.hostname;
      const waitTime = getPhishingAttackSpeed(server);

      return helpers.netscriptDelay(ctx, waitTime).then(() => {
        const postCheck = checkDarknetServer(ctx, targetHost);
        if (!postCheck.success) {
          return {
            success: false,
            code: postCheck.code,
            message: postCheck.message,
          };
        }
        const postServer = postCheck.server;
        if (postServer.maxRam <= 0) {
          return {
            success: false,
            code: ResponseCodeEnum.ServiceUnavailable,
            message: GenericResponseMessage.ServiceUnavailable,
          };
        }
        return handlePhishingAttack(ctx, postServer);
      });
    },
    getDarknetInstability: (ctx) => {
      expectDarknetAccess(ctx);
      return {
        authenticationDurationMultiplier: getBackdoorAuthTimeDebuff(),
        authenticationTimeoutChance: getTimeoutChance(),
      };
    },
    nextMutation: (ctx) => {
      expectDarknetAccess(ctx);
      return cancellableWorkerPromise(ctx.workerScript, getNextMutationPromise());
    },
    getServerRequiredCharismaLevel: (ctx, _host): number => {
      const targetHost = helpers.string(ctx, "host", _host);
      const serverCheck = checkDarknetServer(ctx, targetHost);
      if (!serverCheck.success) {
        return -1;
      }
      return serverCheck.server.requiredCharismaSkill;
    },
    labreport: async (ctx) => {
      expectDarknetAccess(ctx);
      const currentServer = expectRunningOnDarknetServer(ctx);

      const lab = getLabyrinthDetails().lab;
      if (!lab) {
        const status = "You feel lost...";
        logger(ctx)(status);
        return {
          success: false,
          message: status,
        };
      }

      if (!isDirectConnected(currentServer, lab)) {
        const status = "You feel disconnected...";
        logger(ctx)(status);
        return {
          success: false,
          message: status,
        };
      }

      const pid = ctx.workerScript.pid;
      const { durationMs: authenticationTime } = getLabyrinthReconDuration(lab, ctx.workerScript.scriptRef.threads);
      await helpers.netscriptDelay(ctx, authenticationTime);

      const postDelayLab = getLabyrinthDetails().lab;
      if (!postDelayLab) {
        const status = "You feel lost...";
        logger(ctx)(status);
        return {
          success: false,
          message: status,
        };
      }

      if (!isDirectConnected(currentServer, postDelayLab)) {
        const status = "You feel disconnected...";
        logger(ctx)(status);
        return {
          success: false,
          message: status,
        };
      }

      return getLabyrinthLocationReport(pid);
    },
    labradar: async (ctx) => {
      expectDarknetAccess(ctx);
      const currentServer = expectRunningOnDarknetServer(ctx);

      const lab = getLabyrinthDetails().lab;
      if (!lab) {
        const status = "You feel blind...";
        logger(ctx)(status);
        return {
          success: false,
          message: status,
        };
      }

      if (!isDirectConnected(currentServer, lab)) {
        const status = "You feel disconnected...";
        logger(ctx)(status);
        return {
          success: false,
          message: status,
        };
      }

      const pid = ctx.workerScript.pid;
      const { durationMs: authenticationTime } = getLabyrinthReconDuration(lab, ctx.workerScript.scriptRef.threads);
      await helpers.netscriptDelay(ctx, authenticationTime);

      const postDelayLab = getLabyrinthDetails().lab;
      if (!postDelayLab) {
        const status = "You feel blind...";
        logger(ctx)(status);
        return {
          success: false,
          message: status,
        };
      }

      if (!isDirectConnected(currentServer, postDelayLab)) {
        const status = "You feel disconnected...";
        logger(ctx)(status);
        return {
          success: false,
          message: status,
        };
      }

      const { range } = getLabyrinthRadarRange(postDelayLab, 3);
      const [x, y] = getPositionInLab(pid);
      return {
        success: true,
        message: getSurroundingsVisualized(getLabMaze(), x, y, range, true, true),
      };
    },
    findShortestPath: (ctx: NetscriptContext, _target, _from, _options) => {
      expectDarknetAccess(ctx);
      const target = helpers.string(ctx, "target", _target);
      const from = _from == null ? ctx.workerScript.hostname : helpers.string(ctx, "from", _from);
      const options = parseDarknetPathOptions(ctx, _options);
      const result = findDarknetShortestPath(from, target, options);
      logger(ctx)(
        result.reachable
          ? `Found shortest darknet path from ${from} to ${target} (${result.hops} hops): ${result.path.join(" -> ")}`
          : `No darknet path found from ${from} to ${target}`,
      );
      return {
        reachable: result.reachable,
        path: [...result.path],
        hops: result.hops,
        stasisAnchorsOnPath: result.stasisAnchorsOnPath,
        unauthenticatedHops: result.unauthenticatedHops,
      };
    },
    getTopologyHealth: (ctx: NetscriptContext) => {
      expectDarknetAccess(ctx);
      const health = analyzeDarknetTopologyHealth();
      logger(ctx)(
        `Darknet topology health: ${health.totalDarknetServers} servers (${health.authenticatedServers} auth, ${health.stasisLinkedServers} stasis, ${health.islandHostnames.length} islands, max depth ${health.maxReachableDepthFromDarkweb})`,
      );
      return {
        ...health,
        islandHostnames: [...health.islandHostnames],
      };
    },
    getRelayStatus: (ctx: NetscriptContext, _host) => {
      expectDarknetAccess(ctx);
      if (_host != null && typeof _host !== "string") {
        throw helpers.errorMessage(ctx, `Invalid arguments: "host" expected to be a string.`, "TYPE");
      }
      const targetHost = _host ?? ctx.workerScript.hostname;
      const status = computeDarknetRelayStatus(targetHost);
      logger(ctx)(
        `Darknet relay status for ${targetHost}: signal=${status.signalRelayHops} (backbone ${
          status.relayBackboneSize
        }), cache=${status.cacheRewardMult.toFixed(2)}x, phishing=${status.phishingYieldMult.toFixed(
          2,
        )}x, ramRealloc=${status.ramReallocLiberationMult.toFixed(2)}x, migration=${status.migrationChargeMult.toFixed(
          2,
        )}x, stockPromo=${status.stockPromoMult.toFixed(2)}x, stasis=${status.stasisSpeedMult.toFixed(
          2,
        )}x, heartbleed=${status.heartbleedSpeedMult.toFixed(2)}x, stormShield=${(
          status.stormShieldChance * 100
        ).toFixed(1)}%, labyrinth=${status.labyrinthSpeedMult.toFixed(2)}x, authBonus=${status.authXpMult.toFixed(2)}x`,
      );
      return { ...status };
    },
    recommendNextRelayAnchor: (ctx: NetscriptContext, _options) => {
      expectDarknetAccess(ctx);
      const options = parseDarknetRelayAnchorOptions(ctx, _options);
      const rec = recommendNextDarknetRelayAnchor(options);
      logger(ctx)(
        rec.found
          ? `Recommended next relay anchor: ${rec.hostname} (parent=${rec.parentHostname}, depth=${rec.resultingRelayDepth}, +${rec.newlyCoveredNeighbors} covered, candidates=${rec.frontierCandidateCount})`
          : `No relay anchor frontier candidates available (backbone=${rec.currentBackboneSize})`,
      );
      return { ...rec };
    },
    analyzeRelayBackbone: (ctx: NetscriptContext) => {
      expectDarknetAccess(ctx);
      const analysis = analyzeDarknetRelayBackbone();
      logger(ctx)(
        `Darknet relay backbone: ${analysis.backboneSize} active (max depth ${analysis.maxRelayDepth}, ${analysis.criticalBridgeHostnames.length} critical bridges, ${analysis.safeToRelocateHostnames.length} safe to relocate, ${analysis.disconnectedAnchorHostnames.length} disconnected)`,
      );
      return {
        backboneSize: analysis.backboneSize,
        maxRelayDepth: analysis.maxRelayDepth,
        nodes: analysis.nodes.map((node) => ({ ...node })),
        criticalBridgeHostnames: [...analysis.criticalBridgeHostnames],
        safeToRelocateHostnames: [...analysis.safeToRelocateHostnames],
        disconnectedAnchorHostnames: [...analysis.disconnectedAnchorHostnames],
      };
    },
    planRelayChain: (ctx: NetscriptContext, _target, _options) => {
      expectDarknetAccess(ctx);
      if (typeof _target !== "string") {
        throw helpers.errorMessage(ctx, `Invalid arguments: "target" expected to be a string.`, "TYPE");
      }
      const target = helpers.string(ctx, "target", _target);
      const options = parseDarknetRelayChainPlanOptions(ctx, _options);
      const plan = planDarknetRelayChain(target, options);
      logger(ctx)(
        plan.found
          ? plan.alreadyCovered
            ? `Darknet relay chain for ${plan.targetHostname}: already covered at depth ${plan.currentRelayHops} (0 new anchors needed)`
            : `Planned darknet relay chain for ${plan.targetHostname}: ${plan.anchorsNeeded} new anchor(s) from ${
                plan.anchorRootHostname
              } -> depth ${plan.projectedRelayHops} (${plan.steps.map((s) => s.hostname).join(" -> ")})`
          : `No darknet relay chain plan found for ${target}`,
      );
      return {
        found: plan.found,
        targetHostname: plan.targetHostname,
        alreadyCovered: plan.alreadyCovered,
        currentRelayHops: plan.currentRelayHops,
        projectedRelayHops: plan.projectedRelayHops,
        anchorsNeeded: plan.anchorsNeeded,
        anchorRootHostname: plan.anchorRootHostname,
        steps: plan.steps.map((step) => ({ ...step })),
      };
    },
    planRelaySwap: (ctx: NetscriptContext, _options) => {
      expectDarknetAccess(ctx);
      const options = parseDarknetRelaySwapOptions(ctx, _options);
      const plan = planDarknetRelaySwap(options);
      logger(ctx)(
        plan.found
          ? `Planned darknet relay swap: remove ${plan.removeHostname} -> add ${plan.addHostname} (backbone ${plan.beforeBackboneSize}->${plan.afterBackboneSize}, covered ${plan.beforeCoveredCount}->${plan.afterCoveredCount}, maxDepth ${plan.beforeMaxRelayDepth}->${plan.afterMaxRelayDepth}, evaluated=${plan.evaluatedSwapCount})`
          : `No feasible darknet relay swap found (backbone=${plan.beforeBackboneSize}, evaluated=${plan.evaluatedSwapCount})`,
      );
      return { ...plan };
    },
    getRelayCoverageMap: (ctx: NetscriptContext, _options) => {
      expectDarknetAccess(ctx);
      const options = parseDarknetRelayCoverageMapOptions(ctx, _options);
      const coverageMap = getDarknetRelayCoverageMap(options);
      logger(ctx)(
        `Darknet relay coverage map: backbone=${coverageMap.backboneSize}, maxDepth=${
          coverageMap.maxRelayDepth
        }, coveredStd=${coverageMap.coveredStandardServers}/${
          coverageMap.coveredStandardServers + coverageMap.uncoveredStandardServers
        }, coveredLab=${coverageMap.coveredLabyrinthServers}, returned=${coverageMap.nodes.length}/${
          coverageMap.totalServers
        }`,
      );
      return {
        backboneSize: coverageMap.backboneSize,
        maxRelayDepth: coverageMap.maxRelayDepth,
        totalServers: coverageMap.totalServers,
        coveredStandardServers: coverageMap.coveredStandardServers,
        uncoveredStandardServers: coverageMap.uncoveredStandardServers,
        coveredLabyrinthServers: coverageMap.coveredLabyrinthServers,
        nodes: coverageMap.nodes.map((node) => ({
          ...node,
          adjacentAnchorHostnames: [...node.adjacentAnchorHostnames],
        })),
      };
    },
    planRelayExpansion: (ctx: NetscriptContext, _options) => {
      expectDarknetAccess(ctx);
      const options = parseDarknetRelayExpansionOptions(ctx, _options);
      const plan = planDarknetRelayExpansion(options);
      logger(ctx)(
        plan.found
          ? `Planned darknet relay expansion (${plan.plannedAnchorCount}/${plan.requestedBudget} anchors): ${plan.steps
              .map((s) => s.hostname)
              .join(" -> ")} (backbone ${plan.beforeBackboneSize}->${plan.afterBackboneSize}, coveredStd ${
              plan.beforeCoveredStandardServers
            }->${plan.afterCoveredStandardServers}, coveredLab ${plan.beforeCoveredLabyrinthServers}->${
              plan.afterCoveredLabyrinthServers
            }, maxDepth ${plan.beforeMaxRelayDepth}->${plan.afterMaxRelayDepth})`
          : `No darknet relay expansion steps planned (budget=${plan.requestedBudget}, backbone=${plan.beforeBackboneSize})`,
      );
      return {
        ...plan,
        steps: plan.steps.map((step) => ({ ...step })),
      };
    },
    planRelayHardening: (ctx: NetscriptContext, _options) => {
      expectDarknetAccess(ctx);
      const options = parseDarknetRelayHardeningOptions(ctx, _options);
      const plan = planDarknetRelayHardening(options);
      logger(ctx)(
        plan.found
          ? `Planned darknet relay hardening (${plan.steps.length}/${plan.budget} anchors): ${plan.steps
              .map((s) => s.hostname)
              .join(" -> ")} (bridges ${plan.baselineCriticalBridgeHostnames.length}->${
              plan.projectedCriticalBridgeHostnames.length
            }, backbone ${plan.baselineBackboneSize}->${plan.projectedBackboneSize}, coverage ${
              plan.baselineCoverageCount
            }->${plan.projectedCoverageCount})`
          : plan.alreadyHardened
          ? `Darknet relay backbone is already hardened (0 critical bridges, backbone=${plan.baselineBackboneSize})`
          : `No net-reducing darknet relay hardening plan found (budget=${plan.budget}, bridges=${plan.baselineCriticalBridgeHostnames.length})`,
      );
      return {
        ...plan,
        baselineCriticalBridgeHostnames: [...plan.baselineCriticalBridgeHostnames],
        projectedCriticalBridgeHostnames: [...plan.projectedCriticalBridgeHostnames],
        eliminatedBridgeHostnames: [...plan.eliminatedBridgeHostnames],
        introducedBridgeHostnames: [...plan.introducedBridgeHostnames],
        steps: plan.steps.map((step) => ({
          ...step,
          eliminatedBridges: [...step.eliminatedBridges],
          introducedBridges: [...step.introducedBridges],
        })),
      };
    },
  };

  setRemovedFunctions(darknetFunctions, {
    getServerAuthDetails: { version: "3.0.1", replacement: "ns.dnet.getServerDetails()" },
  });

  return darknetFunctions;
}

export const getDarknetPropertiesForDeprecationSupport = (dnetServer: DarknetServerData) => ({
  depth: {
    identifier: "ns.getServer().depth",
    message: "Use ns.dnet.getServerDetails().depth instead.",
    value: isLabyrinthServer(dnetServer.hostname) ? labData[dnetServer.hostname].depth : dnetServer.depth,
  },
  modelId: {
    identifier: "ns.getServer().modelId",
    message: "Use ns.dnet.getServerDetails().modelId instead.",
    value: dnetServer.modelId,
  },
  hasStasisLink: {
    identifier: "ns.getServer().hasStasisLink",
    message: "Use ns.dnet.getServerDetails().hasStasisLink instead.",
    value: dnetServer.hasStasisLink,
  },
  blockedRam: {
    identifier: "ns.getServer().blockedRam",
    message: "Use ns.dnet.getServerDetails().blockedRam instead.",
    value: dnetServer.blockedRam,
  },
  staticPasswordHint: {
    identifier: "ns.getServer().staticPasswordHint",
    message: "Use ns.dnet.getServerDetails().staticPasswordHint instead.",
    value: dnetServer.staticPasswordHint,
  },
  passwordHintData: {
    identifier: "ns.getServer().passwordHintData",
    message: "Use ns.dnet.getServerDetails().passwordHintData instead.",
    value: dnetServer.passwordHintData,
  },
  difficulty: {
    identifier: "ns.getServer().difficulty",
    message: "Use ns.dnet.getServerDetails().difficulty instead.",
    value: dnetServer.difficulty,
  },
  requiredCharismaSkill: {
    identifier: "ns.getServer().requiredCharismaSkill",
    message: "Use ns.dnet.getServerDetails().requiredCharismaSkill instead.",
    value: dnetServer.requiredCharismaSkill,
  },
  logTrafficInterval: {
    identifier: "ns.getServer().logTrafficInterval",
    message: "Use ns.dnet.getServerDetails().logTrafficInterval instead.",
    value: dnetServer.logTrafficInterval,
  },
  isStationary: {
    identifier: "ns.getServer().isStationary",
    message: "Use ns.dnet.getServerDetails().isStationary instead.",
    value: dnetServer.isStationary,
  },
});
