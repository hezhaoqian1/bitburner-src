import { CodingContractName, CompletedProgramName } from "@enums";
import { Player } from "@player";
import { CodingContract, CodingContractResult, CodingContractRewardType } from "../../src/CodingContract/Contract";
import { clearDarknet, initDarkwebServer, populateDarknet } from "../../src/DarkNet/api/DarknetEngineApi";
import { freezeServer } from "../../src/DarkNet/api/DarknetNetscriptApi";
import { exampleDarknetServerDetails } from "../../src/DarkNet/Enums";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { root } from "../../src/Paths/Directory";
import { DeleteServer, GetAllServers, GetReachableServer, GetServer } from "../../src/Server/AllServers";
import { DarknetServer } from "../../src/Server/DarknetServer";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Settings } from "../../src/Settings/Settings";
import { Terminal } from "../../src/Terminal";
import { Output } from "../../src/Terminal/OutputTypes";
import { run } from "../../src/Terminal/commands/run";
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

async function flushMicrotasks(turns = 10): Promise<void> {
  for (let i = 0; i < turns; i++) {
    await Promise.resolve();
  }
}

function getTerminalOutputs(): Output[] {
  return Terminal.outputHistory.filter((item): item is Output => item instanceof Output);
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

function makeMoneyContract(filename: string): CodingContract {
  return new CodingContract(
    filename,
    CodingContractName.FindLargestPrimeFactor,
    { type: CodingContractRewardType.Money },
    1,
  );
}

describe("Wave DN-1 — DarkNet CodingContract Stale/Frozen/Unauth Guards & Formulas.dnet Formulas.exe Gate", () => {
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
    Terminal.setcwd(root);
    Terminal.clear();
  });

  afterEach(() => {
    Settings.TimestampsFormat = originalTimestampsFormat;
    Terminal.action = null;
    Terminal.contractOpen = false;
    Terminal.prestige();
    Terminal.setcwd(root);
    clearDarknet();
    prestigeWorkerScripts();
    cancelAllPendingSpawns();
    jest.restoreAllMocks();
  });

  test("P1-1A(stale): deleted DarkNet server invalidates held CodingContractObject handle without granting rewards", () => {
    const home = Player.getHomeComputer();
    home.pushProgram(CompletedProgramName.darkscape);
    initDarkwebServer();
    populateDarknet();

    const dnet = getNonDarkwebDarknetServer();
    dnet.hasAdminRights = true;
    const contract = makeMoneyContract("stale-deleted.cct");
    dnet.contracts.push(contract);
    const answer = contract.getAnswer();
    expect(answer).not.toBeNull();

    const ns = getNS(SpecialServers.Home);
    const handle = ns.codingcontract.getContract(contract.fn, dnet.hostname);
    expect(handle.numTriesRemaining()).toBeGreaterThan(0);

    // Delete the DarkNet server from AllServers (simulating offline migration / removal)
    DeleteServer(dnet.hostname);
    expect(GetServer(dnet.hostname)).toBeNull();

    const moneyBefore = Player.money;
    expect(handle.numTriesRemaining()).toBe(0);
    expect(() => handle.submit(answer as never)).toThrow(/Cannot find contract/);
    expect(Player.money).toBe(moneyBefore);
  });

  test("P1-1A+1B(frozen/unauth): frozen and unauthenticated non-darkweb DarknetServer block ns.codingcontract.* and Terminal run <fn>.cct (pre- and mid-prompt)", async () => {
    const home = Player.getHomeComputer();
    home.pushProgram(CompletedProgramName.darkscape);
    initDarkwebServer();
    populateDarknet();

    const dnet = getNonDarkwebDarknetServer();
    const savedRam = dnet.maxRam;
    const contract = makeMoneyContract("locked-dnet.cct");
    dnet.contracts.push(contract);
    const answer = contract.getAnswer();
    expect(answer).not.toBeNull();

    const ns = getNS(SpecialServers.Home);
    const promptSpy = jest.spyOn(contract, "prompt");

    // 1. Unauthenticated online Darknet server: all ns.codingcontract APIs & Terminal run must reject
    dnet.hasAdminRights = false;
    const moneyBeforeUnauth = Player.money;
    const contractsCountUnauth = dnet.contracts.length;

    expect(() => ns.codingcontract.getContractType(contract.fn, dnet.hostname)).toThrow(/authentication/i);
    expect(() => {
      ns.codingcontract.getData(contract.fn, dnet.hostname);
    }).toThrow(/authentication/i);
    expect(() => ns.codingcontract.getDescription(contract.fn, dnet.hostname)).toThrow(/authentication/i);
    expect(() => ns.codingcontract.getNumTriesRemaining(contract.fn, dnet.hostname)).toThrow(/authentication/i);
    expect(() => ns.codingcontract.getContract(contract.fn, dnet.hostname)).toThrow(/authentication/i);
    expect(() => ns.codingcontract.attempt(answer as never, contract.fn, dnet.hostname)).toThrow(/authentication/i);
    expect(() =>
      ns.codingcontract.createDummyContract(CodingContractName.FindLargestPrimeFactor, dnet.hostname),
    ).toThrow(/authentication/i);
    expect(Player.money).toBe(moneyBeforeUnauth);
    expect(dnet.contracts.length).toBe(contractsCountUnauth);

    Terminal.clear();
    run([contract.fn], dnet);
    await flushMicrotasks();
    expect(Terminal.contractOpen).toBe(false);
    expect(promptSpy).not.toHaveBeenCalled();
    expect(getTerminalOutputs().some((o) => o.color === "error" && /admin rights|authenticate/i.test(o.text))).toBe(
      true,
    );
    expect(Player.money).toBe(moneyBeforeUnauth);

    // 2. Frozen (maxRam === 0) authenticated Darknet server: all ns.codingcontract APIs & Terminal run must reject
    dnet.hasAdminRights = true;
    freezeServer(dnet);
    expect(dnet.maxRam).toBe(0);
    const moneyBeforeFrozen = Player.money;

    expect(() => ns.codingcontract.getContractType(contract.fn, dnet.hostname)).toThrow(/frozen|offline/i);
    expect(() => ns.codingcontract.getContract(contract.fn, dnet.hostname)).toThrow(/frozen|offline/i);
    expect(() => ns.codingcontract.attempt(answer as never, contract.fn, dnet.hostname)).toThrow(/frozen|offline/i);
    expect(() =>
      ns.codingcontract.createDummyContract(CodingContractName.FindLargestPrimeFactor, dnet.hostname),
    ).toThrow(/frozen|offline/i);
    expect(Player.money).toBe(moneyBeforeFrozen);
    expect(dnet.contracts.length).toBe(contractsCountUnauth);

    Terminal.clear();
    run([contract.fn], dnet);
    await flushMicrotasks();
    expect(Terminal.contractOpen).toBe(false);
    expect(promptSpy).not.toHaveBeenCalled();
    expect(getTerminalOutputs().some((o) => o.color === "error" && /frozen|offline/i.test(o.text))).toBe(true);
    expect(Player.money).toBe(moneyBeforeFrozen);

    // 3. Mid-prompt freeze race on Terminal run <fn>.cct: server freezes while prompt is open -> no reward, contract intact
    dnet.maxRam = savedRam;
    dnet.hasAdminRights = true;
    const freezeDeferred = createDeferred<{ result: CodingContractResult; message?: string }>();
    promptSpy.mockImplementationOnce(() => freezeDeferred.promise);

    Terminal.clear();
    run([contract.fn], dnet);
    expect(Terminal.contractOpen).toBe(true);

    freezeServer(dnet);
    freezeDeferred.resolve({ result: CodingContractResult.Success });
    await flushMicrotasks();
    expect(Terminal.contractOpen).toBe(false);
    expect(Player.money).toBe(moneyBeforeFrozen);
    expect(dnet.getContract(contract.fn)).toBe(contract);
    expect(getTerminalOutputs().some((o) => o.color === "error" && /frozen|offline/i.test(o.text))).toBe(true);

    // 4. Mid-prompt de-auth race on Terminal run <fn>.cct: server loses auth while prompt is open -> no reward, contract intact
    dnet.maxRam = savedRam;
    dnet.hasAdminRights = true;
    const deauthDeferred = createDeferred<{ result: CodingContractResult; message?: string }>();
    promptSpy.mockImplementationOnce(() => deauthDeferred.promise);

    Terminal.clear();
    run([contract.fn], dnet);
    expect(Terminal.contractOpen).toBe(true);

    dnet.hasAdminRights = false;
    deauthDeferred.resolve({ result: CodingContractResult.Success });
    await flushMicrotasks();
    expect(Terminal.contractOpen).toBe(false);
    expect(Player.money).toBe(moneyBeforeFrozen);
    expect(dnet.getContract(contract.fn)).toBe(contract);
    expect(getTerminalOutputs().some((o) => o.color === "error" && /admin rights|authenticate/i.test(o.text))).toBe(
      true,
    );
  });

  test("P1-1A(held handle): CodingContractObject obtained while online+authed is blocked if DarkNet server freezes or loses auth", () => {
    const home = Player.getHomeComputer();
    home.pushProgram(CompletedProgramName.darkscape);
    initDarkwebServer();
    populateDarknet();

    const dnet = getNonDarkwebDarknetServer();
    const savedRam = dnet.maxRam;
    dnet.hasAdminRights = true;
    const contract = makeMoneyContract("held-handle.cct");
    dnet.contracts.push(contract);
    const answer = contract.getAnswer();
    expect(answer).not.toBeNull();

    const ns = getNS(SpecialServers.Home);
    const handle = ns.codingcontract.getContract(contract.fn, dnet.hostname);
    expect(handle.numTriesRemaining()).toBeGreaterThan(0);

    // Freeze after handle acquired
    freezeServer(dnet);
    const moneyBefore = Player.money;
    expect(handle.numTriesRemaining()).toBe(0);
    expect(() => handle.submit(answer as never)).toThrow(/frozen|offline/i);
    expect(Player.money).toBe(moneyBefore);
    expect(contract.tries).toBe(0);

    // Restore RAM, drop admin rights after handle acquired
    dnet.maxRam = savedRam;
    dnet.hasAdminRights = false;
    expect(handle.numTriesRemaining()).toBe(0);
    expect(() => handle.submit(answer as never)).toThrow(/authentication/i);
    expect(Player.money).toBe(moneyBefore);
    expect(contract.tries).toBe(0);

    // Restore auth -> handle works again and grants reward cleanly
    dnet.hasAdminRights = true;
    expect(handle.numTriesRemaining()).toBeGreaterThan(0);
    const reward = handle.submit(answer as never);
    expect(reward).not.toBe("");
    expect(Player.money).toBeGreaterThan(moneyBefore);
    expect(dnet.getContract(contract.fn)).toBeNull();
  });

  test("P1-1(no false positives): normal unrooted non-DarkNet server (n00dles) and darkweb still allow CodingContract APIs and Terminal run", async () => {
    const home = Player.getHomeComputer();
    home.pushProgram(CompletedProgramName.darkscape);
    initDarkwebServer();
    populateDarknet();

    const n00dles = GetServer("n00dles");
    const darkweb = GetServer(SpecialServers.DarkWeb);
    expect(n00dles).not.toBeNull();
    expect(darkweb).not.toBeNull();
    if (!n00dles || !darkweb) throw new Error("Expected n00dles and darkweb servers");

    // n00dles without root access must still allow ns.codingcontract.* and Terminal run <fn>.cct
    n00dles.hasAdminRights = false;
    const ns = getNS(SpecialServers.Home);
    const n00dlesDummyFn = ns.codingcontract.createDummyContract(CodingContractName.FindLargestPrimeFactor, "n00dles");
    expect(n00dlesDummyFn).not.toBeNull();
    if (!n00dlesDummyFn) throw new Error("Expected dummy contract on n00dles");
    expect(ns.codingcontract.getContractType(n00dlesDummyFn, "n00dles")).toBe(
      CodingContractName.FindLargestPrimeFactor,
    );
    const n00dlesContract = n00dles.getContract(n00dlesDummyFn);
    if (!n00dlesContract) throw new Error("Missing n00dles contract");
    const n00dlesHandle = ns.codingcontract.getContract(n00dlesDummyFn, "n00dles");
    expect(n00dlesHandle.numTriesRemaining()).toBeGreaterThan(0);
    expect(n00dlesHandle.submit(n00dlesContract.getAnswer() as never)).not.toBe("");

    const n00dlesRunContract = makeMoneyContract("n00dles-run.cct");
    n00dles.contracts.push(n00dlesRunContract);
    jest.spyOn(n00dlesRunContract, "prompt").mockResolvedValueOnce({ result: CodingContractResult.Success });
    run([n00dlesRunContract.fn], n00dles);
    await flushMicrotasks();
    expect(n00dles.getContract(n00dlesRunContract.fn)).toBeNull();

    // darkweb (SpecialServers.DarkWeb) must also allow ns.codingcontract.* and Terminal run <fn>.cct
    const dwDummyFn = ns.codingcontract.createDummyContract(
      CodingContractName.FindLargestPrimeFactor,
      SpecialServers.DarkWeb,
    );
    expect(dwDummyFn).not.toBeNull();
    if (!dwDummyFn) throw new Error("Expected dummy contract on darkweb");
    const dwContract = darkweb.getContract(dwDummyFn);
    if (!dwContract) throw new Error("Missing darkweb contract");
    expect(ns.codingcontract.attempt(dwContract.getAnswer() as never, dwDummyFn, SpecialServers.DarkWeb)).not.toBe("");

    const dwRunContract = makeMoneyContract("dw-run.cct");
    darkweb.contracts.push(dwRunContract);
    jest.spyOn(dwRunContract, "prompt").mockResolvedValueOnce({ result: CodingContractResult.Success });
    run([dwRunContract.fn], darkweb);
    await flushMicrotasks();
    expect(darkweb.getContract(dwRunContract.fn)).toBeNull();
  });

  test("P1-2: all 4 ns.formulas.dnet.* methods require Formulas.exe and succeed when Formulas.exe is owned", () => {
    const home = Player.getHomeComputer();
    home.programs = home.programs.filter((p) => p !== CompletedProgramName.formulas);
    expect(Player.hasProgram(CompletedProgramName.formulas)).toBe(false);

    const ns = getNS(SpecialServers.Home);
    const details = {
      ...exampleDarknetServerDetails,
      depth: 2,
      difficulty: 5,
      requiredCharismaSkill: 10,
      blockedRam: 8,
    };

    // Without Formulas.exe: all 4 methods must throw "Requires Formulas.exe to run."
    expect(() => ns.formulas.dnet.getAuthenticateTime(details, 1, Player, 0)).toThrow(
      /Requires Formulas\.exe to run\./,
    );
    expect(() => ns.formulas.dnet.getHeartbleedTime(details, 1, Player)).toThrow(/Requires Formulas\.exe to run\./);
    expect(() => ns.formulas.dnet.getExpectedRamBlockRemoved(details, 1, Player)).toThrow(
      /Requires Formulas\.exe to run\./,
    );
    expect(() => ns.formulas.dnet.getExpectedMigrationCharge(details, Player, 1)).toThrow(
      /Requires Formulas\.exe to run\./,
    );

    // With Formulas.exe: all 4 methods succeed cleanly and return finite numbers
    home.pushProgram(CompletedProgramName.formulas);
    expect(Player.hasProgram(CompletedProgramName.formulas)).toBe(true);

    expect(Number.isFinite(ns.formulas.dnet.getAuthenticateTime(details, 1, Player, 0))).toBe(true);
    expect(Number.isFinite(ns.formulas.dnet.getHeartbleedTime(details, 1, Player))).toBe(true);
    expect(Number.isFinite(ns.formulas.dnet.getExpectedRamBlockRemoved(details, 1, Player))).toBe(true);
    expect(Number.isFinite(ns.formulas.dnet.getExpectedMigrationCharge(details, Player, 1))).toBe(true);
  });
});
