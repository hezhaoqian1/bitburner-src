import { CodingContractName, CompletedProgramName } from "@enums";
import { Player } from "@player";
import { CodingContract, CodingContractResult, CodingContractRewardType } from "../../src/CodingContract/Contract";
import { clearDarknet, initDarkwebServer, populateDarknet } from "../../src/DarkNet/api/DarknetEngineApi";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import type { ContractFilePath } from "../../src/Paths/ContractFilePath";
import type { TextFilePath } from "../../src/Paths/TextFilePath";
import {
  AddToAllServers,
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
import { Terminal } from "../../src/Terminal";
import { help } from "../../src/Terminal/commands/help";
import { run } from "../../src/Terminal/commands/run";
import { wget } from "../../src/Terminal/commands/wget";
import { Output } from "../../src/Terminal/OutputTypes";
import { Cancellation } from "../../src/Terminal/TerminalAction";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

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

function getTerminalOutputs(): Output[] {
  return Terminal.outputHistory.filter((item): item is Output => item instanceof Output);
}

async function flushMicrotasks(turns = 8): Promise<void> {
  for (let i = 0; i < turns; i++) {
    await Promise.resolve();
  }
}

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

describe("Wave Q13-C: Terminal prototype safety, wget Darknet/in-flight races, and .cct runner invariants", () => {
  const originalFetch = globalThis.fetch;
  const originalTimestampsFormat = Settings.TimestampsFormat;

  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    prestigeWorkerScripts();
    cancelAllPendingSpawns();
    setupBasicTestingEnvironment();
    clearDarknet();
    Settings.TimestampsFormat = "";
    Terminal.action = null;
    Terminal.contractOpen = false;
    Terminal.prestige();
    Terminal.clear();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    Settings.TimestampsFormat = originalTimestampsFormat;
    Terminal.action = null;
    Terminal.contractOpen = false;
    Terminal.prestige();
    clearDarknet();
    prestigeWorkerScripts();
    cancelAllPendingSpawns();
    jest.restoreAllMocks();
  });

  test("Q13-7: Terminal command dispatch and help ignore Object.prototype keys without throwing or bricking Terminal", async () => {
    const prototypeKeys = [
      "constructor",
      "CONSTRUCTOR",
      "__proto__",
      "toString",
      "valueOf",
      "hasOwnProperty",
      "isPrototypeOf",
    ];

    for (const key of prototypeKeys) {
      Terminal.clear();
      let result: unknown = "sentinel";
      expect(() => {
        result = Terminal.executeCommand(key);
      }).not.toThrow();
      expect(result).toBeUndefined();
      expect(Terminal.action).toBeNull();
      const outputs = getTerminalOutputs();
      expect(outputs.some((o) => o.color === "error" && o.text.includes(`Command ${key} not found.`))).toBe(true);
    }

    // Executing constructor and __proto__ via executeCommands must never set a bogus action or brick subsequent commands
    Terminal.clear();
    await expect(Terminal.executeCommands("constructor")).resolves.toBeUndefined();
    expect(Terminal.action).toBeNull();

    await expect(Terminal.executeCommands("__proto__")).resolves.toBeUndefined();
    expect(Terminal.action).toBeNull();

    // Subsequent normal commands must still execute cleanly
    Terminal.clear();
    await expect(Terminal.executeCommands("hostname")).resolves.toBeUndefined();
    expect(Terminal.action).toBeNull();
    expect(getTerminalOutputs().some((o) => o.color === "primary" && o.text === SpecialServers.Home)).toBe(true);

    // help <prototypeKey> must print "No help topics match" instead of throwing TypeError
    for (const key of ["toString", "constructor", "__proto__", "valueOf", "hasOwnProperty", "toLocaleString"]) {
      Terminal.clear();
      expect(() => help([key])).not.toThrow();
      expect(getTerminalOutputs().some((o) => o.color === "error" && o.text === `No help topics match '${key}'`)).toBe(
        true,
      );

      Terminal.clear();
      expect(() => Terminal.executeCommand(`help ${key}`)).not.toThrow();
      expect(getTerminalOutputs().some((o) => o.color === "error" && o.text === `No help topics match '${key}'`)).toBe(
        true,
      );
    }

    // Valid help command continues to work cleanly
    Terminal.clear();
    expect(() => help(["ls"])).not.toThrow();
    expect(getTerminalOutputs().some((o) => o.color === "primary" && o.text.includes("Usage: ls"))).toBe(true);
  });

  test("Q13-9a: Terminal wget blocks unauthenticated and frozen Darknet servers before fetch and preserves valid flows", async () => {
    const home = Player.getHomeComputer();
    home.pushProgram(CompletedProgramName.darkscape);
    initDarkwebServer();
    populateDarknet();

    const dnet = getNonDarkwebDarknetServer();
    const fetchMock = jest.fn(() =>
      Promise.resolve({
        status: 200,
        text: () => Promise.resolve("payload-body"),
      } as Response),
    );
    globalThis.fetch = fetchMock as typeof fetch;

    // 1. Unauthenticated online Darknet server must be blocked before fetch is called
    dnet.hasAdminRights = false;
    Terminal.clear();
    const unauthAction = wget(["https://example.com/a.txt", "unauth.txt"], dnet);
    expect(unauthAction).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(dnet.getContentFile("unauth.txt" as TextFilePath)).toBeNull();
    expect(getTerminalOutputs().some((o) => o.color === "error" && o.text.includes("requires authentication"))).toBe(
      true,
    );

    // 2. Frozen (maxRam <= 0) authenticated Darknet server must be blocked before fetch is called
    dnet.hasAdminRights = true;
    const originalRam = dnet.maxRam;
    dnet.maxRam = 0;
    Terminal.clear();
    const frozenAction = wget(["https://example.com/b.txt", "frozen.txt"], dnet);
    expect(frozenAction).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(dnet.getContentFile("frozen.txt" as TextFilePath)).toBeNull();
    expect(getTerminalOutputs().some((o) => o.color === "error" && o.text.includes("frozen or offline"))).toBe(true);

    // 3. Authenticated online Darknet server succeeds cleanly (new file + overwrite)
    dnet.maxRam = originalRam;
    Terminal.clear();
    const okDnetAction = wget(["https://example.com/c.txt", "ok.txt"], dnet);
    expect(okDnetAction).toBeDefined();
    await expect(okDnetAction?.finished).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(dnet.getContentFile("ok.txt" as TextFilePath)?.content).toBe("payload-body");
    expect(getTerminalOutputs().some((o) => o.text.includes("to new file ok.txt"))).toBe(true);

    // 4. Normal home new file, overwrite, and HTTP non-200 handling preserved
    Terminal.clear();
    const homeNew = wget(["https://example.com/h.txt", "notes.txt"], home);
    await expect(homeNew?.finished).resolves.toBeUndefined();
    expect(home.getContentFile("notes.txt" as TextFilePath)?.content).toBe("payload-body");
    expect(getTerminalOutputs().some((o) => o.text.includes("to new file notes.txt"))).toBe(true);

    fetchMock.mockImplementationOnce(() =>
      Promise.resolve({
        status: 200,
        text: () => Promise.resolve("updated-body"),
      } as Response),
    );
    Terminal.clear();
    const homeOverwrite = wget(["https://example.com/h.txt", "notes.txt"], home);
    await expect(homeOverwrite?.finished).resolves.toBeUndefined();
    expect(home.getContentFile("notes.txt" as TextFilePath)?.content).toBe("updated-body");
    expect(getTerminalOutputs().some((o) => o.text.includes("overwrote notes.txt"))).toBe(true);

    fetchMock.mockImplementationOnce(() =>
      Promise.resolve({
        status: 404,
        text: () => Promise.resolve("not found"),
      } as Response),
    );
    Terminal.clear();
    const http404 = wget(["https://example.com/missing.txt", "missing.txt"], home);
    await expect(http404?.finished).resolves.toBeUndefined();
    expect(home.getContentFile("missing.txt" as TextFilePath)).toBeNull();
    expect(getTerminalOutputs().some((o) => o.color === "error" && o.text.includes("HTTP code: 404"))).toBe(true);
  });

  test("Q13-9b: Terminal wget re-validates live server, Darknet state, cancellation, and non-object errors across awaits", async () => {
    const home = Player.getHomeComputer();
    home.pushProgram(CompletedProgramName.darkscape);
    initDarkwebServer();
    populateDarknet();

    // 1. Server deleted/replaced while fetch is in-flight -> detached & replacement servers both untouched
    const originalN00dles = GetServer("n00dles");
    expect(originalN00dles).not.toBeNull();
    if (!originalN00dles) throw new Error("Missing n00dles");

    const fetchDeferred1 = createDeferred<Response>();
    globalThis.fetch = jest.fn(() => fetchDeferred1.promise) as typeof fetch;

    Terminal.clear();
    const replacedFetchAction = wget(["https://example.com/r.txt", "race.txt"], originalN00dles);
    expect(replacedFetchAction).toBeDefined();

    DeleteServer("n00dles");
    const replacementN00dles = new Server({
      hostname: "n00dles",
      ip: createUniqueRandomIp(),
      organizationName: "Noodle Bar",
      adminRights: true,
      maxRam: 4,
    });
    AddToAllServers(replacementN00dles);

    fetchDeferred1.resolve({
      status: 200,
      text: () => Promise.resolve("stale-write"),
    } as Response);
    await expect(replacedFetchAction?.finished).resolves.toBeUndefined();
    expect(originalN00dles.getContentFile("race.txt" as TextFilePath)).toBeNull();
    expect(replacementN00dles.getContentFile("race.txt" as TextFilePath)).toBeNull();
    expect(getTerminalOutputs().some((o) => o.color === "error")).toBe(true);

    // 2. Darknet server freezes during fetch AND loses auth during response.text() -> no writes
    const dnet = getNonDarkwebDarknetServer();
    dnet.hasAdminRights = true;
    const savedRam = dnet.maxRam;

    const freezeFetchDeferred = createDeferred<Response>();
    globalThis.fetch = jest.fn(() => freezeFetchDeferred.promise) as typeof fetch;
    Terminal.clear();
    const freezeInFlight = wget(["https://example.com/f.txt", "freeze-race.txt"], dnet);
    dnet.maxRam = 0;
    freezeFetchDeferred.resolve({
      status: 200,
      text: () => Promise.resolve("should-not-write"),
    } as Response);
    await expect(freezeInFlight?.finished).resolves.toBeUndefined();
    expect(dnet.getContentFile("freeze-race.txt" as TextFilePath)).toBeNull();
    expect(getTerminalOutputs().some((o) => o.color === "error" && o.text.includes("frozen or offline"))).toBe(true);

    dnet.maxRam = savedRam;
    dnet.hasAdminRights = true;
    const deauthTextDeferred = createDeferred<string>();
    globalThis.fetch = jest.fn(() =>
      Promise.resolve({
        status: 200,
        text: () => deauthTextDeferred.promise,
      } as Response),
    ) as typeof fetch;

    Terminal.clear();
    const deauthDuringText = wget(["https://example.com/d.txt", "deauth-race.txt"], dnet);
    await flushMicrotasks();
    dnet.hasAdminRights = false;
    deauthTextDeferred.resolve("should-not-write-either");
    await expect(deauthDuringText?.finished).resolves.toBeUndefined();
    expect(dnet.getContentFile("deauth-race.txt" as TextFilePath)).toBeNull();
    expect(getTerminalOutputs().some((o) => o.color === "error" && o.text.includes("requires authentication"))).toBe(
      true,
    );

    // 3. Cancellation after fetch resolves / during response.text() prevents writes and propagates Cancellation without double-logging
    const cancelTextDeferred = createDeferred<string>();
    globalThis.fetch = jest.fn(() =>
      Promise.resolve({
        status: 200,
        text: () => cancelTextDeferred.promise,
      } as Response),
    ) as typeof fetch;

    Terminal.clear();
    const cancelDuringText = wget(["https://example.com/c.txt", "cancel-text.txt"], home);
    await flushMicrotasks();
    cancelDuringText?.cancel();
    cancelTextDeferred.resolve("late-body-after-cancel");
    await expect(cancelDuringText?.finished).rejects.toBeInstanceOf(Cancellation);
    expect(home.getContentFile("cancel-text.txt" as TextFilePath)).toBeNull();
    expect(getTerminalOutputs().filter((o) => o.color === "error" && o.text.includes("wget failed"))).toHaveLength(0);

    // 4. Cancellation while fetch ignores abort.signal and resolves late still rejects with Cancellation and never writes
    const cancelLateFetchDeferred = createDeferred<Response>();
    globalThis.fetch = jest.fn(() => cancelLateFetchDeferred.promise) as typeof fetch;
    Terminal.clear();
    const cancelLateFetch = wget(["https://example.com/late.txt", "cancel-fetch.txt"], home);
    cancelLateFetch?.cancel();
    cancelLateFetchDeferred.resolve({
      status: 200,
      text: () => Promise.resolve("late-fetch-body"),
    } as Response);
    await expect(cancelLateFetch?.finished).rejects.toBeInstanceOf(Cancellation);
    expect(home.getContentFile("cancel-fetch.txt" as TextFilePath)).toBeNull();

    // 5. Non-object / null / undefined / Symbol / BigInt / null-proto / toJSON->undefined / circular rejections never throw
    const circularErr: Record<string, unknown> = { message: "loop" };
    circularErr.self = circularErr;
    const nullProtoErr: unknown = Object.create(null);
    const toJsonUndefinedErr = { toJSON: () => undefined };
    for (const reason of [
      null,
      undefined,
      "plain-error",
      503,
      Symbol("sym-err"),
      123n,
      nullProtoErr,
      toJsonUndefinedErr,
      circularErr,
    ]) {
      globalThis.fetch = jest.fn(() => Promise.reject(reason)) as typeof fetch;
      Terminal.clear();
      const errAction = wget(["https://example.com/err.txt", "err.txt"], home);
      await expect(errAction?.finished).resolves.toBeUndefined();
      expect(getTerminalOutputs().some((o) => o.color === "error" && o.text.includes("wget failed:"))).toBe(true);
    }

    // 6. Server replaced during response.text() prevents mutating either server
    const serverForTextRace = GetServer("n00dles");
    expect(serverForTextRace).not.toBeNull();
    if (!serverForTextRace) throw new Error("Missing n00dles for text race");
    const serverTextRaceDeferred = createDeferred<string>();
    globalThis.fetch = jest.fn(() =>
      Promise.resolve({
        status: 200,
        text: () => serverTextRaceDeferred.promise,
      } as Response),
    ) as typeof fetch;
    Terminal.clear();
    const replacedTextAction = wget(["https://example.com/t.txt", "text-race.txt"], serverForTextRace);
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
    serverTextRaceDeferred.resolve("stale-text-write");
    await expect(replacedTextAction?.finished).resolves.toBeUndefined();
    expect(serverForTextRace.getContentFile("text-race.txt" as TextFilePath)).toBeNull();
    expect(replacementN00dles2.getContentFile("text-race.txt" as TextFilePath)).toBeNull();
    expect(getTerminalOutputs().some((o) => o.color === "error" && o.text.includes("no longer active"))).toBe(true);

    // 7. Chained executeCommands("wget ...; hostname") stops chain cleanly when cancelled in-flight
    const chainFetchDeferred = createDeferred<Response>();
    globalThis.fetch = jest.fn(() => chainFetchDeferred.promise) as typeof fetch;
    Terminal.clear();
    const chainPromise = Terminal.executeCommands("wget https://example.com/chain.txt chain.txt; hostname");
    await flushMicrotasks();
    expect(Terminal.action).not.toBeNull();
    Terminal.action?.cancel();
    await expect(chainPromise).resolves.toBeUndefined();
    expect(Terminal.action).toBeNull();
    expect(home.getContentFile("chain.txt" as TextFilePath)).toBeNull();
    expect(getTerminalOutputs().some((o) => o.text === SpecialServers.Home)).toBe(false);

    // 8. Abort listener rejecting with null still logs safely and propagates Cancellation
    globalThis.fetch = jest.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(null);
          });
        }),
    ) as typeof fetch;
    Terminal.clear();
    const nullAbortAction = wget(["https://example.com/abort-null.txt", "abort-null.txt"], home);
    nullAbortAction?.cancel();
    await expect(nullAbortAction?.finished).rejects.toBeInstanceOf(Cancellation);
    expect(home.getContentFile("abort-null.txt" as TextFilePath)).toBeNull();
  });

  test("Q13-10: Terminal run <file>.cct releases contractOpen on rejection/prestige, guards stale prompts, and enforces server/contract identity", async () => {
    const home = Player.getHomeComputer();
    const consoleErrSpy = jest.spyOn(console, "error").mockImplementation(() => undefined);

    // 1. contract.prompt() rejection must release Terminal.contractOpen so future .cct runs do not deadlock
    const rejectContract = new CodingContract(
      "reject-test.cct",
      CodingContractName.FindLargestPrimeFactor,
      { type: CodingContractRewardType.Money },
      1,
    );
    home.contracts.push(rejectContract);
    jest.spyOn(rejectContract, "prompt").mockRejectedValueOnce(new Error("modal crashed"));

    Terminal.clear();
    run(["reject-test.cct"], home);
    expect(Terminal.contractOpen).toBe(true);
    await flushMicrotasks();
    expect(Terminal.contractOpen).toBe(false);
    expect(consoleErrSpy).toHaveBeenCalled();
    expect(getTerminalOutputs().some((o) => o.color === "error" && o.text.includes("Cannot run contract"))).toBe(true);

    // Subsequent run of another contract works immediately (no permanent deadlock)
    jest.spyOn(rejectContract, "prompt").mockResolvedValueOnce({ result: CodingContractResult.Cancelled });
    Terminal.clear();
    run(["reject-test.cct"], home);
    await flushMicrotasks();
    expect(Terminal.contractOpen).toBe(false);
    expect(getTerminalOutputs().some((o) => o.text === "Contract cancelled")).toBe(true);

    // 2. Terminal.prestige() resets contractOpen, and a stale pre-prestige prompt settling must NOT clear a newer post-prestige contractOpen
    type PromptOutcome = { result: CodingContractResult; message?: string };
    const stalePromptDeferred = createDeferred<PromptOutcome>();
    const staleContract = new CodingContract(
      "stale-prestige.cct",
      CodingContractName.FindLargestPrimeFactor,
      { type: CodingContractRewardType.Money },
      1,
    );
    home.contracts.push(staleContract);
    jest.spyOn(staleContract, "prompt").mockImplementationOnce(() => stalePromptDeferred.promise);

    const rewardSpy = jest.spyOn(Player, "gainCodingContractReward");
    run(["stale-prestige.cct"], home);
    expect(Terminal.contractOpen).toBe(true);

    Terminal.prestige();
    expect(Terminal.contractOpen).toBe(false);

    const newPromptDeferred = createDeferred<PromptOutcome>();
    const freshContract = new CodingContract(
      "post-prestige.cct",
      CodingContractName.FindLargestPrimeFactor,
      { type: CodingContractRewardType.Money },
      1,
    );
    home.contracts.push(freshContract);
    jest.spyOn(freshContract, "prompt").mockImplementationOnce(() => newPromptDeferred.promise);

    run(["post-prestige.cct"], home);
    expect(Terminal.contractOpen).toBe(true);

    // Stale pre-prestige prompt resolves with Success while new post-prestige prompt is open
    stalePromptDeferred.resolve({ result: CodingContractResult.Success });
    await flushMicrotasks();
    expect(Terminal.contractOpen).toBe(true);
    expect(rewardSpy).not.toHaveBeenCalled();
    expect(home.getContract("stale-prestige.cct" as ContractFilePath)).toBe(staleContract);

    // Finishing the post-prestige prompt closes contractOpen cleanly
    newPromptDeferred.resolve({ result: CodingContractResult.Cancelled });
    await flushMicrotasks();
    expect(Terminal.contractOpen).toBe(false);

    // 2b. Stale pre-prestige prompt REJECTING also must NOT clobber newer post-prestige contractOpen
    const staleRejectDeferred = createDeferred<PromptOutcome>();
    jest.spyOn(staleContract, "prompt").mockImplementationOnce(() => staleRejectDeferred.promise);
    run(["stale-prestige.cct"], home);
    expect(Terminal.contractOpen).toBe(true);
    Terminal.prestige();
    expect(Terminal.contractOpen).toBe(false);

    const newPromptDeferred2 = createDeferred<PromptOutcome>();
    jest.spyOn(freshContract, "prompt").mockImplementationOnce(() => newPromptDeferred2.promise);
    run(["post-prestige.cct"], home);
    expect(Terminal.contractOpen).toBe(true);
    staleRejectDeferred.reject(new Error("late stale reject"));
    await flushMicrotasks();
    expect(Terminal.contractOpen).toBe(true);
    newPromptDeferred2.resolve({ result: CodingContractResult.Cancelled });
    await flushMicrotasks();
    expect(Terminal.contractOpen).toBe(false);

    // 2c. Exception inside reward handling also releases Terminal.contractOpen
    jest.spyOn(freshContract, "prompt").mockResolvedValueOnce({ result: CodingContractResult.Success });
    rewardSpy.mockImplementationOnce(() => {
      throw new Error("reward calc failed");
    });
    run(["post-prestige.cct"], home);
    await flushMicrotasks();
    expect(Terminal.contractOpen).toBe(false);

    // 3. Same-filename replacement contract while prompt is open must NOT grant reward or delete the replacement contract
    const replacedPromptDeferred = createDeferred<PromptOutcome>();
    const originalContract = new CodingContract(
      "same-name.cct",
      CodingContractName.FindLargestPrimeFactor,
      { type: CodingContractRewardType.Money },
      1,
    );
    home.contracts.push(originalContract);
    jest.spyOn(originalContract, "prompt").mockImplementationOnce(() => replacedPromptDeferred.promise);

    rewardSpy.mockClear();
    Terminal.clear();
    run(["same-name.cct"], home);
    expect(Terminal.contractOpen).toBe(true);

    home.removeContract(originalContract);
    const replacementContract = new CodingContract(
      "same-name.cct",
      CodingContractName.FindLargestPrimeFactor,
      { type: CodingContractRewardType.Money },
      1,
    );
    home.contracts.push(replacementContract);

    replacedPromptDeferred.resolve({ result: CodingContractResult.Success });
    await flushMicrotasks();
    expect(Terminal.contractOpen).toBe(false);
    expect(rewardSpy).not.toHaveBeenCalled();
    expect(home.getContract("same-name.cct" as ContractFilePath)).toBe(replacementContract);
    expect(getTerminalOutputs().some((o) => o.color === "error" && o.text.includes("Contract no longer exists"))).toBe(
      true,
    );

    // 4. Server instance replaced while prompt is open must reject stale contract without reward or mutation
    const oldN00dles = GetServer("n00dles");
    expect(oldN00dles).not.toBeNull();
    if (!oldN00dles) throw new Error("Missing n00dles");
    Player.currentServer = "n00dles";

    const serverSwapPromptDeferred = createDeferred<PromptOutcome>();
    const serverContract = new CodingContract(
      "swap.cct",
      CodingContractName.FindLargestPrimeFactor,
      { type: CodingContractRewardType.Money },
      1,
    );
    oldN00dles.contracts.push(serverContract);
    jest.spyOn(serverContract, "prompt").mockImplementationOnce(() => serverSwapPromptDeferred.promise);

    rewardSpy.mockClear();
    Terminal.clear();
    run(["swap.cct"], oldN00dles);
    expect(Terminal.contractOpen).toBe(true);

    DeleteServer("n00dles");
    const newN00dles = new Server({
      hostname: "n00dles",
      ip: createUniqueRandomIp(),
      organizationName: "Noodle Bar",
      adminRights: true,
      maxRam: 4,
    });
    const newServerContract = new CodingContract(
      "swap.cct",
      CodingContractName.FindLargestPrimeFactor,
      { type: CodingContractRewardType.Money },
      1,
    );
    newN00dles.contracts.push(newServerContract);
    AddToAllServers(newN00dles);

    serverSwapPromptDeferred.resolve({ result: CodingContractResult.Success });
    await flushMicrotasks();
    expect(Terminal.contractOpen).toBe(false);
    expect(rewardSpy).not.toHaveBeenCalled();
    expect(newN00dles.getContract("swap.cct" as ContractFilePath)).toBe(newServerContract);
    expect(getTerminalOutputs().some((o) => o.color === "error" && o.text.includes("Contract no longer exists"))).toBe(
      true,
    );

    // 5. Normal flows preserved: InvalidFormat (no try consumed), Failure -> self-destruct, and Success (reward + removal)
    Player.currentServer = SpecialServers.Home;
    const normalContract = new CodingContract(
      "normal-flow.cct",
      CodingContractName.FindLargestPrimeFactor,
      { type: CodingContractRewardType.Money },
      1,
    );
    home.contracts.push(normalContract);

    // InvalidFormat: does not consume a try and leaves contract intact
    jest
      .spyOn(normalContract, "prompt")
      .mockResolvedValueOnce({ result: CodingContractResult.InvalidFormat, message: "bad format" });
    Terminal.clear();
    run(["normal-flow.cct"], home);
    await flushMicrotasks();
    expect(Terminal.contractOpen).toBe(false);
    expect(normalContract.tries).toBe(0);
    expect(home.getContract("normal-flow.cct" as ContractFilePath)).toBe(normalContract);
    expect(getTerminalOutputs().some((o) => o.color === "error" && o.text.includes("bad format"))).toBe(true);

    // Failure incrementing tries, then reaching max tries -> self-destructs and removes contract
    normalContract.tries = normalContract.getMaxNumTries() - 2;
    jest.spyOn(normalContract, "prompt").mockResolvedValueOnce({ result: CodingContractResult.Failure });
    Terminal.clear();
    run(["normal-flow.cct"], home);
    await flushMicrotasks();
    expect(normalContract.tries).toBe(normalContract.getMaxNumTries() - 1);
    expect(home.getContract("normal-flow.cct" as ContractFilePath)).toBe(normalContract);
    expect(getTerminalOutputs().some((o) => o.color === "error" && o.text.includes("1 tries remaining"))).toBe(true);

    jest.spyOn(normalContract, "prompt").mockResolvedValueOnce({ result: CodingContractResult.Failure });
    Terminal.clear();
    run(["normal-flow.cct"], home);
    await flushMicrotasks();
    expect(home.getContract("normal-flow.cct" as ContractFilePath)).toBeNull();
    expect(getTerminalOutputs().some((o) => o.color === "error" && o.text.includes("self-destructing"))).toBe(true);

    // Success: grants reward and removes contract
    const winContract = new CodingContract(
      "win.cct",
      CodingContractName.FindLargestPrimeFactor,
      { type: CodingContractRewardType.Money },
      1,
    );
    home.contracts.push(winContract);
    jest.spyOn(winContract, "prompt").mockResolvedValueOnce({ result: CodingContractResult.Success });
    rewardSpy.mockClear();
    Terminal.clear();
    run(["win.cct"], home);
    await flushMicrotasks();
    expect(Terminal.contractOpen).toBe(false);
    expect(rewardSpy).toHaveBeenCalledTimes(1);
    expect(home.getContract("win.cct" as ContractFilePath)).toBeNull();
    expect(getTerminalOutputs().some((o) => o.color === "primary" && o.text.includes("Contract SUCCESS -"))).toBe(true);
  });
});
