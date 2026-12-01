import { CompletedProgramName } from "@enums";
import { Player } from "@player";
import { clearDarknet, initDarkwebServer, populateDarknet } from "../../src/DarkNet/api/DarknetEngineApi";
import { addSessionToServer, freezeServer } from "../../src/DarkNet/api/DarknetNetscriptApi";
import { cleanupDarknetPidState } from "../../src/DarkNet/api/DarknetStateApi";
import { getRamCost, RamCostConstants } from "../../src/Netscript/RamCostGenerator";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { ScriptDeath } from "../../src/Netscript/ScriptDeath";
import { WorkerScript } from "../../src/Netscript/WorkerScript";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { killWorkerScript } from "../../src/Netscript/killWorkerScript";
import { NetscriptFunctions } from "../../src/NetscriptFunctions";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import type { ScriptFilePath } from "../../src/Paths/ScriptFilePath";
import type { TextFilePath } from "../../src/Paths/TextFilePath";
import { RunningScript } from "../../src/Script/RunningScript";
import type { Script } from "../../src/Script/Script";
import {
  AddToAllServers,
  connectServers,
  createUniqueRandomIp,
  DeleteServer,
  GetAllServers,
  GetReachableServer,
  GetServer,
} from "../../src/Server/AllServers";
import { DarknetServer } from "../../src/Server/DarknetServer";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Server } from "../../src/Server/Server";
import { Settings } from "../../src/Settings/Settings";
import { FormatsNeedToChange, formatBytes, formatMoney, formatRam } from "../../src/ui/formatNumber";
import { fixDoImportIssue, getNS, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function flushMicrotasks(turns = 8): Promise<void> {
  for (let i = 0; i < turns; i++) {
    await Promise.resolve();
  }
}

function getNonDarkwebDarknetServer(): DarknetServer {
  for (const s of GetAllServers(true)) {
    if (
      s instanceof DarknetServer &&
      s.hostname !== SpecialServers.DarkWeb &&
      !s.isStationary &&
      s.maxRam > 0 &&
      s.serversOnNetwork.length > 0 &&
      GetReachableServer(s.hostname) === s
    ) {
      return s;
    }
  }
  throw new Error("Expected at least one reachable non-darkweb online DarknetServer");
}

function createTestWorker(
  hostname = SpecialServers.Home,
  pid = 101,
): { ws: WorkerScript; runningScript: RunningScript } {
  const server = GetServer(hostname);
  if (!server) {
    throw new Error(`Missing server ${hostname}`);
  }
  const scriptPath = `q13d-worker-${pid}.js` as ScriptFilePath;
  server.writeToScriptFile(scriptPath, "export async function main(ns) {}");
  const script = server.scripts.get(scriptPath) as Script;
  const runningScript = new RunningScript(script, 2);
  runningScript.pid = pid;
  const ws = new WorkerScript(runningScript, pid, NetscriptFunctions);
  server.runScript(runningScript);
  workerScripts.set(ws.pid, ws);
  return { ws, runningScript };
}

describe("Wave Q13-D: getRamCost/disableLog prototype hardening, ns.wget Darknet/in-flight races, and formatNumber fixes", () => {
  const originalFetch = globalThis.fetch;
  const originalUseIEC = Settings.UseIEC60027_2;
  const originalHideTrailing = Settings.hideTrailingDecimalZeros;
  const originalCurrencySymbol = Settings.CurrencySymbol;
  const originalCurrencyAfter = Settings.CurrencySymbolAfterValue;
  const originalDisableSuffixes = Settings.disableSuffixes;
  const originalHideThousands = Settings.hideThousandsSeparator;

  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    prestigeWorkerScripts();
    cancelAllPendingSpawns();
    setupBasicTestingEnvironment();
    clearDarknet();
    Settings.UseIEC60027_2 = false;
    Settings.hideTrailingDecimalZeros = false;
    Settings.CurrencySymbol = "$";
    Settings.CurrencySymbolAfterValue = false;
    Settings.disableSuffixes = false;
    Settings.hideThousandsSeparator = false;
    FormatsNeedToChange.emit();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    Settings.UseIEC60027_2 = originalUseIEC;
    Settings.hideTrailingDecimalZeros = originalHideTrailing;
    Settings.CurrencySymbol = originalCurrencySymbol;
    Settings.CurrencySymbolAfterValue = originalCurrencyAfter;
    Settings.disableSuffixes = originalDisableSuffixes;
    Settings.hideThousandsSeparator = originalHideThousands;
    FormatsNeedToChange.emit();
    clearDarknet();
    prestigeWorkerScripts();
    cancelAllPendingSpawns();
    jest.restoreAllMocks();
  });

  test("Q13-8a: getRamCost and ns.getFunctionRamCost block prototype-chain traversal and trailing segments after leaf functions", () => {
    const ns = getNS();

    const prototypeInputs = [
      "toString",
      "constructor",
      "__proto__",
      "valueOf",
      "hasOwnProperty",
      "isPrototypeOf",
      "formulas.toString",
      "formulas.__proto__.toString",
      "singularity.constructor",
      "dnet.valueOf",
    ];
    for (const badName of prototypeInputs) {
      expect(() => ns.getFunctionRamCost(badName)).toThrow();
      expect(getRamCost(badName.split("."), false)).toBe(0);
    }

    const trailingAndEmptyInputs = [
      "hack.doesNotExist.garbage",
      "hack.toString",
      "hack.",
      ".hack",
      "",
      ".",
      "baseCost.extra",
      "formulas.hacking.hackTime.extra",
      "dnet.authenticate.extra",
    ];
    for (const badName of trailingAndEmptyInputs) {
      expect(() => ns.getFunctionRamCost(badName)).toThrow();
      expect(getRamCost(badName.split("."), false)).toBe(0);
    }

    // Namespace-only paths still throw invalid type
    expect(() => ns.getFunctionRamCost("formulas")).toThrow();
    expect(() => ns.getFunctionRamCost("singularity")).toThrow();

    // Valid functions and baseCost continue to return exact numeric RAM costs
    expect(ns.getFunctionRamCost("baseCost")).toBe(RamCostConstants.Base);
    expect(ns.getFunctionRamCost("hack")).toBe(0.1);
    expect(ns.getFunctionRamCost("formulas.hacking.hackTime")).toBe(0);
    expect(ns.getFunctionRamCost("dnet.authenticate")).toBe(0.4);
    expect(getRamCost(["getServerRam"], false)).toBe(0);
  });

  test("Q13-8b: ns.disableLog, ns.enableLog, and ns.isLogEnabled reject Object.prototype keys without mutating disableLogs", () => {
    const { ws } = createTestWorker(SpecialServers.Home, 201);
    const ns = ws.vars;
    if (!ns) throw new Error("Missing ws.vars");

    const prototypeKeys = ["toString", "constructor", "__proto__", "valueOf", "hasOwnProperty", "isPrototypeOf"];
    for (const key of prototypeKeys) {
      expect(() => ns.disableLog(key)).toThrow(`Invalid argument: ${key}.`);
      expect(() => ns.enableLog(key)).toThrow(`Invalid argument: ${key}.`);
      expect(() => ns.isLogEnabled(key)).toThrow(`Invalid argument: ${key}.`);
      expect(Object.hasOwn(ws.disableLogs, key)).toBe(false);
    }

    // Valid logging toggles continue to work normally
    expect(ns.isLogEnabled("hack")).toBe(true);
    ns.disableLog("hack");
    expect(ns.isLogEnabled("hack")).toBe(false);
    ns.enableLog("hack");
    expect(ns.isLogEnabled("hack")).toBe(true);

    ns.disableLog("ALL");
    expect(ns.isLogEnabled("hack")).toBe(false);
    ns.enableLog("ALL");
    expect(ns.isLogEnabled("hack")).toBe(true);
  });

  test("Q13-9a: ns.wget enforces Darknet auth, session, and freeze checks before fetch and preserves valid flows", async () => {
    const home = Player.getHomeComputer();
    const { ws } = createTestWorker(SpecialServers.Home, 301);
    const ns = ws.vars;
    if (!ns) throw new Error("Missing ws.vars");

    const fetchMock = jest.fn(() =>
      Promise.resolve({
        status: 200,
        text: () => Promise.resolve("ns-wget-body"),
      } as Response),
    );
    globalThis.fetch = fetchMock as typeof fetch;

    // 0. Normal home wget succeeds cleanly even without Darknet access
    await expect(ns.wget("https://example.com/home.txt", "home-ok.txt")).resolves.toBe(true);
    expect(home.getContentFile("home-ok.txt" as TextFilePath)?.content).toBe("ns-wget-body");
    fetchMock.mockClear();

    home.pushProgram(CompletedProgramName.darkscape);
    initDarkwebServer();
    populateDarknet();
    const darkweb = GetServer(SpecialServers.DarkWeb);
    if (darkweb) {
      connectServers(home, darkweb);
    }

    const dnet = getNonDarkwebDarknetServer();

    // 1. Unauthenticated Darknet server blocked before fetch
    dnet.hasAdminRights = false;
    await expect(ns.wget("https://example.com/a.txt", "unauth.txt", dnet.hostname)).resolves.toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(dnet.getContentFile("unauth.txt" as TextFilePath)).toBeNull();

    // 2. Authenticated Darknet server WITHOUT session blocked before fetch
    dnet.hasAdminRights = true;
    await expect(ns.wget("https://example.com/b.txt", "nosession.txt", dnet.hostname)).resolves.toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(dnet.getContentFile("nosession.txt" as TextFilePath)).toBeNull();

    // 3. Authenticated Darknet server WITH session, but FROZEN (maxRam === 0) blocked before fetch
    addSessionToServer(dnet, ws.pid);
    const originalRam = dnet.maxRam;
    freezeServer(dnet);
    await expect(ns.wget("https://example.com/c.txt", "frozen.txt", dnet.hostname)).resolves.toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(dnet.getContentFile("frozen.txt" as TextFilePath)).toBeNull();

    // 4. Authenticated online Darknet server WITH session succeeds cleanly (create + overwrite)
    dnet.maxRam = originalRam;
    dnet.isStationary = false;
    await expect(ns.wget("https://example.com/d.txt", "ok.txt", dnet.hostname)).resolves.toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(dnet.getContentFile("ok.txt" as TextFilePath)?.content).toBe("ns-wget-body");

    fetchMock.mockImplementationOnce(() =>
      Promise.resolve({
        status: 200,
        text: () => Promise.resolve("ns-wget-updated"),
      } as Response),
    );
    await expect(ns.wget("https://example.com/d.txt", "ok.txt", dnet.hostname)).resolves.toBe(true);
    expect(dnet.getContentFile("ok.txt" as TextFilePath)?.content).toBe("ns-wget-updated");

    // 5. DarkWeb hub remains accessible matching sibling Netscript file APIs
    if (darkweb) {
      await expect(ns.wget("https://example.com/dw.txt", "dw-ok.txt", SpecialServers.DarkWeb)).resolves.toBe(true);
      expect(darkweb.getContentFile("dw-ok.txt" as TextFilePath)?.content).toBe("ns-wget-body");
    }
  });

  test("Q13-9b: ns.wget re-validates live server & Darknet auth/session/freeze across awaits and safely formats non-object rejections", async () => {
    const home = Player.getHomeComputer();
    home.pushProgram(CompletedProgramName.darkscape);
    initDarkwebServer();
    populateDarknet();

    const { ws, runningScript } = createTestWorker(SpecialServers.Home, 401);
    const ns = ws.vars;
    if (!ns) throw new Error("Missing ws.vars");

    // 1. Server replaced while fetch is in-flight -> returns false and mutates neither server
    const oldN00dles = GetServer("n00dles");
    if (!oldN00dles) throw new Error("Missing n00dles");
    const fetchSwapDeferred = createDeferred<Response>();
    globalThis.fetch = jest.fn(() => fetchSwapDeferred.promise) as typeof fetch;

    const swapFetchPromise = ns.wget("https://example.com/swap1.txt", "swap1.txt", "n00dles");
    DeleteServer("n00dles");
    const replacementN00dles = new Server({
      hostname: "n00dles",
      ip: createUniqueRandomIp(),
      organizationName: "Noodle Bar",
      adminRights: true,
      maxRam: 4,
    });
    AddToAllServers(replacementN00dles);
    connectServers(home, replacementN00dles);

    fetchSwapDeferred.resolve({
      status: 200,
      text: () => Promise.resolve("stale-fetch-write"),
    } as Response);
    await expect(swapFetchPromise).resolves.toBe(false);
    expect(oldN00dles.getContentFile("swap1.txt" as TextFilePath)).toBeNull();
    expect(replacementN00dles.getContentFile("swap1.txt" as TextFilePath)).toBeNull();

    // 2. Server replaced while response.text() is in-flight -> returns false and mutates neither server
    const textSwapDeferred = createDeferred<string>();
    globalThis.fetch = jest.fn(() =>
      Promise.resolve({
        status: 200,
        text: () => textSwapDeferred.promise,
      } as Response),
    ) as typeof fetch;
    const swapTextPromise = ns.wget("https://example.com/swap2.txt", "swap2.txt", "n00dles");
    await flushMicrotasks();
    DeleteServer("n00dles");
    const replacementN00dles2 = new Server({
      hostname: "n00dles",
      ip: createUniqueRandomIp(),
      organizationName: "Noodle Bar",
      adminRights: true,
      maxRam: 4,
    });
    AddToAllServers(replacementN00dles2);
    connectServers(home, replacementN00dles2);

    textSwapDeferred.resolve("stale-text-write");
    await expect(swapTextPromise).resolves.toBe(false);
    expect(replacementN00dles.getContentFile("swap2.txt" as TextFilePath)).toBeNull();
    expect(replacementN00dles2.getContentFile("swap2.txt" as TextFilePath)).toBeNull();

    // 3. Darknet server freezes during fetch, loses admin rights during text(), or loses session during text() -> returns false & no write
    const dnet = getNonDarkwebDarknetServer();
    const savedRam = dnet.maxRam;
    dnet.hasAdminRights = true;
    addSessionToServer(dnet, ws.pid);

    const dnetFreezeDeferred = createDeferred<Response>();
    globalThis.fetch = jest.fn(() => dnetFreezeDeferred.promise) as typeof fetch;
    const freezePromise = ns.wget("https://example.com/df.txt", "df.txt", dnet.hostname);
    freezeServer(dnet);
    dnetFreezeDeferred.resolve({
      status: 200,
      text: () => Promise.resolve("freeze-write"),
    } as Response);
    await expect(freezePromise).resolves.toBe(false);
    expect(dnet.getContentFile("df.txt" as TextFilePath)).toBeNull();

    dnet.maxRam = savedRam;
    dnet.isStationary = false;
    dnet.hasAdminRights = true;
    const deauthTextDeferred = createDeferred<string>();
    globalThis.fetch = jest.fn(() =>
      Promise.resolve({
        status: 200,
        text: () => deauthTextDeferred.promise,
      } as Response),
    ) as typeof fetch;
    const deauthPromise = ns.wget("https://example.com/da.txt", "da.txt", dnet.hostname);
    await flushMicrotasks();
    dnet.hasAdminRights = false;
    deauthTextDeferred.resolve("deauth-write");
    await expect(deauthPromise).resolves.toBe(false);
    expect(dnet.getContentFile("da.txt" as TextFilePath)).toBeNull();

    dnet.hasAdminRights = true;
    const sessionLossDeferred = createDeferred<string>();
    globalThis.fetch = jest.fn(() =>
      Promise.resolve({
        status: 200,
        text: () => sessionLossDeferred.promise,
      } as Response),
    ) as typeof fetch;
    const sessionLossPromise = ns.wget("https://example.com/ds.txt", "ds.txt", dnet.hostname);
    await flushMicrotasks();
    cleanupDarknetPidState(ws.pid);
    sessionLossDeferred.resolve("session-loss-write");
    await expect(sessionLossPromise).resolves.toBe(false);
    expect(dnet.getContentFile("ds.txt" as TextFilePath)).toBeNull();

    // 4. Non-object / null / undefined / Symbol / BigInt / null-proto / toJSON->undefined / circular rejections in BOTH fetch & text()
    const circularErr: Record<string, unknown> = { message: "cycle" };
    circularErr.self = circularErr;
    const nullProtoErr: unknown = Object.create(null);
    const toJsonUndefinedErr = { toJSON: () => undefined };
    const exoticReasons: unknown[] = [
      null,
      undefined,
      "plain-failure",
      502,
      Symbol("wget-sym"),
      999n,
      nullProtoErr,
      toJsonUndefinedErr,
      circularErr,
    ];

    for (const reason of exoticReasons) {
      globalThis.fetch = jest.fn(() => Promise.reject(reason)) as typeof fetch;
      await expect(ns.wget("https://example.com/bad-fetch.txt", "bad-fetch.txt")).resolves.toBe(false);

      globalThis.fetch = jest.fn(() =>
        Promise.resolve({
          status: 200,
          text: () => Promise.reject(reason),
        } as Response),
      ) as typeof fetch;
      await expect(ns.wget("https://example.com/bad-text.txt", "bad-text.txt")).resolves.toBe(false);
    }

    // Standard Error rejection still logs JSON-serialized error details
    runningScript.logs = [];
    globalThis.fetch = jest.fn(() => Promise.reject(new TypeError("Connection reset"))) as typeof fetch;
    await expect(ns.wget("https://example.com/err.txt", "err.txt")).resolves.toBe(false);
    expect(runningScript.logs.some((line) => typeof line === "string" && line.includes("Connection reset"))).toBe(true);

    // Killing worker in-flight still propagates ScriptDeath cleanly
    const killFetchDeferred = createDeferred<Response>();
    globalThis.fetch = jest.fn(() => killFetchDeferred.promise) as typeof fetch;
    const killPromise = ns.wget("https://example.com/kill.txt", "kill.txt");
    killWorkerScript(ws);
    await expect(killPromise).rejects.toBeInstanceOf(ScriptDeath);
    expect(home.getContentFile("kill.txt" as TextFilePath)).toBeNull();
  });

  test("Q13-D3: formatRam, formatBytes, and formatMoney(n, true) handle negative numbers, huge finite values, and ±Infinity cleanly", () => {
    // SI (base 1000) mode
    Settings.UseIEC60027_2 = false;
    Settings.hideTrailingDecimalZeros = false;
    FormatsNeedToChange.emit();

    expect(formatRam(-500)).toBe("-500.00GB");
    expect(formatRam(-2000)).toBe("-2.00TB");
    expect(formatRam(-1e6)).toBe("-1.00PB");
    expect(formatRam(-1e9)).toBe("-1.00EB");
    expect(formatBytes(-2000)).toBe("-2.0KB");
    expect(formatBytes(-2000, 2)).toBe("-2.00KB");
    expect(formatBytes(-1e6, 2)).toBe("-1.00MB");

    const hugeRam = formatRam(1e306);
    expect(hugeRam.endsWith("EB")).toBe(true);
    expect(hugeRam).not.toContain("∞");
    expect(hugeRam).not.toContain("NaN");

    const hugeNegRam = formatRam(-1e306);
    expect(hugeNegRam.startsWith("-")).toBe(true);
    expect(hugeNegRam.endsWith("EB")).toBe(true);
    expect(hugeNegRam).not.toContain("∞");
    expect(hugeNegRam).not.toContain("NaN");
    expect(hugeNegRam).not.toContain("undefined");

    const maxRam = formatRam(Number.MAX_VALUE);
    expect(maxRam.endsWith("EB")).toBe(true);
    expect(maxRam).not.toContain("∞");

    // IEC (base 1024) mode
    Settings.UseIEC60027_2 = true;
    FormatsNeedToChange.emit();

    expect(formatRam(-500)).toBe("-500.00GiB");
    expect(formatRam(-2048)).toBe("-2.00TiB");
    expect(formatRam(-1048576)).toBe("-1.00PiB");
    expect(formatBytes(-2048, 2)).toBe("-2.00KiB");

    const hugeIecRam = formatRam(1e306);
    expect(hugeIecRam.endsWith("EiB")).toBe(true);
    expect(hugeIecRam).not.toContain("∞");

    // formatMoney(n, true)
    Settings.UseIEC60027_2 = false;
    Settings.CurrencySymbol = "$";
    Settings.CurrencySymbolAfterValue = false;
    FormatsNeedToChange.emit();

    expect(formatMoney(-5e6, true)).toBe("$-5.000m");
    expect(formatMoney(-100, true)).toBe("$-100.000");
    expect(formatMoney(-Infinity, true)).toBe("$-∞");
    expect(formatMoney(Infinity, true)).toBe("$∞");
    expect(formatMoney(Number.NaN, true)).toBe("$NaN");
    expect(formatMoney(-0.0005, true)).toBe("$-5.000e-4");
    expect(formatMoney(0.0005, true)).toBe("$5.000e-4");
    expect(formatMoney(-0.001, true)).toBe("$-0.001");
    expect(formatMoney(0, true)).toBe("$0.000");

    Settings.CurrencySymbolAfterValue = true;
    expect(formatMoney(-5e6, true)).toBe("-5.000m$");
    expect(formatMoney(-0.0005, true)).toBe("-5.000e-4$");
    expect(formatMoney(-Infinity, true)).toBe("-∞$");
  });
});
