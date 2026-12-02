import JSZip from "jszip";

import { CompletedProgramName, LiteratureName, MessageFilename } from "@enums";
import { Player } from "@player";
import { clearDarknet, initDarkwebServer, populateDarknet } from "../../src/DarkNet/api/DarknetEngineApi";
import { freezeServer } from "../../src/DarkNet/api/DarknetNetscriptApi";
import * as LiteratureHelpers from "../../src/Literature/LiteratureHelpers";
import * as MessageHelpers from "../../src/Message/MessageHelpers";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import type { CacheFilePath } from "../../src/Paths/CacheFilePath";
import { root } from "../../src/Paths/Directory";
import type { ScriptFilePath } from "../../src/Paths/ScriptFilePath";
import type { TextFilePath } from "../../src/Paths/TextFilePath";
import { DeleteServer, GetAllServers, GetReachableServer, GetServerOrThrow } from "../../src/Server/AllServers";
import { DarknetServer } from "../../src/Server/DarknetServer";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Settings } from "../../src/Settings/Settings";
import { Terminal } from "../../src/Terminal";
import { cat } from "../../src/Terminal/commands/cat";
import { download, exportScripts } from "../../src/Terminal/commands/download";
import { grep } from "../../src/Terminal/commands/grep";
import { run as runTerminalCommand } from "../../src/Terminal/commands/run";
import { Output } from "../../src/Terminal/OutputTypes";
import * as DialogBox from "../../src/ui/React/DialogBox";
import * as FileUtils from "../../src/utils/FileUtils";
import { fixDoImportIssue, getNS, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function setupDarknetWorld(): { darkweb: DarknetServer; dnet: DarknetServer } {
  const home = Player.getHomeComputer();
  home.pushProgram(CompletedProgramName.darkscape);
  initDarkwebServer();
  populateDarknet();

  const darkweb = GetServerOrThrow(SpecialServers.DarkWeb);
  if (!(darkweb instanceof DarknetServer)) {
    throw new Error("Expected darkweb to be a DarknetServer");
  }

  for (const s of GetAllServers(true)) {
    if (
      s instanceof DarknetServer &&
      s.hostname !== SpecialServers.DarkWeb &&
      !s.isStationary &&
      s.maxRam > 0 &&
      s.serversOnNetwork.length > 0 &&
      GetReachableServer(s.hostname) === s
    ) {
      return { darkweb, dnet: s };
    }
  }
  throw new Error("Expected at least one reachable non-darkweb online DarknetServer");
}

function getTerminalOutputs(): Output[] {
  return Terminal.outputHistory.filter((item): item is Output => item instanceof Output);
}

async function flushMicrotasks(rounds = 6): Promise<void> {
  for (let i = 0; i < rounds; i++) {
    await Promise.resolve();
  }
}

describe("Wave Q17-A: Darknet Auth, Freeze & Stale-Server Parity (Q17-1..4)", () => {
  const originalTimestampsFormat = Settings.TimestampsFormat;

  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    jest.useRealTimers();
    prestigeWorkerScripts();
    workerScripts.clear();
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
    jest.clearAllTimers();
    jest.useRealTimers();
    Settings.TimestampsFormat = originalTimestampsFormat;
    Terminal.action = null;
    Terminal.contractOpen = false;
    Terminal.prestige();
    Terminal.setcwd(root);
    Player.currentServer = SpecialServers.Home;
    clearDarknet();
    prestigeWorkerScripts();
    workerScripts.clear();
    cancelAllPendingSpawns();
    jest.restoreAllMocks();
  });

  test("Q17-1: ns.singularity.installBackdoor rejects frozen Darknet servers pre-delay and mid-delay freeze/delete while allowing online authed targets", async () => {
    jest.useFakeTimers();
    Player.sourceFiles.set(4, 3);
    Player.skills.hacking = 10_000;
    Player.exp.hacking = 1e12;
    const { darkweb, dnet } = setupDarknetWorld();
    const ns = getNS();

    // 1. Pre-delay frozen authenticated non-darkweb Darknet server must reject immediately without scheduling delay
    dnet.hasAdminRights = true;
    dnet.backdoorInstalled = false;
    const savedRam = dnet.maxRam;
    freezeServer(dnet);
    Player.currentServer = dnet.hostname;

    const preFrozenPromise = ns.singularity.installBackdoor();
    const timersAfterPreFrozen = jest.getTimerCount();
    jest.runAllTimers();
    await expect(preFrozenPromise).rejects.toMatch(/frozen or offline/i);
    expect(timersAfterPreFrozen).toBe(0);
    expect(dnet.backdoorInstalled).toBe(false);

    // 2. Mid-delay freeze on online authenticated Darknet server must reject on completion
    dnet.maxRam = savedRam;
    dnet.hasAdminRights = true;
    dnet.backdoorInstalled = false;
    const midFreezePromise = ns.singularity.installBackdoor();
    freezeServer(dnet);
    jest.runAllTimers();
    await expect(midFreezePromise).rejects.toMatch(/admin rights or server connection were lost/i);
    expect(dnet.backdoorInstalled).toBe(false);

    // 3. Mid-delay delete/removal from AllServers must reject on completion
    dnet.maxRam = savedRam;
    dnet.hasAdminRights = true;
    dnet.backdoorInstalled = false;
    const midDeletePromise = ns.singularity.installBackdoor();
    DeleteServer(dnet.hostname);
    jest.runAllTimers();
    await expect(midDeletePromise).rejects.toMatch(/admin rights or server connection were lost/i);
    expect(dnet.backdoorInstalled).toBe(false);

    // 4. Positive control: online authenticated Darknet server & darkweb still install backdoor cleanly
    Player.currentServer = SpecialServers.Home;
    clearDarknet();
    const fresh = setupDarknetWorld();
    fresh.dnet.hasAdminRights = true;
    fresh.dnet.backdoorInstalled = false;
    Player.currentServer = fresh.dnet.hostname;
    const okPromise = ns.singularity.installBackdoor();
    jest.runAllTimers();
    await expect(okPromise).resolves.toBeUndefined();
    expect(fresh.dnet.backdoorInstalled).toBe(true);

    fresh.darkweb.hasAdminRights = true;
    fresh.darkweb.backdoorInstalled = false;
    Player.currentServer = darkweb.hostname;
    const darkwebPromise = ns.singularity.installBackdoor();
    jest.runAllTimers();
    await expect(darkwebPromise).resolves.toBeUndefined();
    expect(fresh.darkweb.backdoorInstalled).toBe(true);
  });

  test("Q17-2: Terminal run *.cache blocks unauthenticated/frozen Darknet servers pre-action and re-validates after 4s delay", async () => {
    jest.useFakeTimers();
    const { dnet } = setupDarknetWorld();
    const randomSpy = jest.spyOn(Math, "random").mockReturnValue(0.99);
    const cacheFile = "loot.cache" as CacheFilePath;
    dnet.caches = [cacheFile];
    const savedRam = dnet.maxRam;
    const moneyBefore = Player.money;
    const karmaBefore = Player.karma;

    // 1. Unauthenticated online Darknet server: blocked pre-action
    dnet.hasAdminRights = false;
    Terminal.clear();
    const unauthAction = runTerminalCommand([cacheFile], dnet);
    expect(unauthAction).toBeUndefined();
    expect(dnet.caches).toEqual([cacheFile]);
    expect(Player.money).toBe(moneyBefore);
    expect(Player.karma).toBe(karmaBefore);
    expect(getTerminalOutputs().some((o) => o.color === "error")).toBe(true);

    // 2. Frozen authenticated Darknet server: blocked pre-action
    dnet.hasAdminRights = true;
    freezeServer(dnet);
    Terminal.clear();
    const frozenAction = runTerminalCommand([cacheFile], dnet);
    expect(frozenAction).toBeUndefined();
    expect(dnet.caches).toEqual([cacheFile]);
    expect(Player.money).toBe(moneyBefore);
    expect(Player.karma).toBe(karmaBefore);
    expect(getTerminalOutputs().some((o) => o.color === "error")).toBe(true);

    // 3a. Mid-4s de-authentication: must fail without consuming cache or granting reward
    dnet.maxRam = savedRam;
    dnet.hasAdminRights = true;
    Terminal.clear();
    const midDeauthAction = runTerminalCommand([cacheFile], dnet);
    expect(midDeauthAction).toBeDefined();
    dnet.hasAdminRights = false;
    jest.advanceTimersByTime(4_000);
    await midDeauthAction?.finished;
    expect(dnet.caches).toEqual([cacheFile]);
    expect(Player.money).toBe(moneyBefore);
    expect(Player.karma).toBe(karmaBefore);
    expect(getTerminalOutputs().some((o) => o.color === "error")).toBe(true);

    // 3b. Mid-4s freeze: must fail without consuming cache or granting reward
    dnet.hasAdminRights = true;
    Terminal.clear();
    const midFreezeAction = runTerminalCommand([cacheFile], dnet);
    expect(midFreezeAction).toBeDefined();
    freezeServer(dnet);
    jest.advanceTimersByTime(4_000);
    await midFreezeAction?.finished;
    expect(dnet.caches).toEqual([cacheFile]);
    expect(Player.money).toBe(moneyBefore);
    expect(Player.karma).toBe(karmaBefore);
    expect(getTerminalOutputs().some((o) => o.color === "error")).toBe(true);

    // 3c. Mid-4s server deletion: must fail without consuming cache or granting reward
    dnet.maxRam = savedRam;
    dnet.hasAdminRights = true;
    Terminal.clear();
    const midDeleteAction = runTerminalCommand([cacheFile], dnet);
    expect(midDeleteAction).toBeDefined();
    DeleteServer(dnet.hostname);
    jest.advanceTimersByTime(4_000);
    await midDeleteAction?.finished;
    expect(dnet.caches).toEqual([cacheFile]);
    expect(Player.money).toBe(moneyBefore);
    expect(Player.karma).toBe(karmaBefore);
    expect(getTerminalOutputs().some((o) => o.color === "error")).toBe(true);

    // 4. Positive control: authenticated online Darknet server opens cache and consumes it
    randomSpy.mockRestore();
    clearDarknet();
    const fresh = setupDarknetWorld();
    jest.spyOn(Math, "random").mockReturnValue(0.99);
    fresh.dnet.hasAdminRights = true;
    fresh.dnet.caches = [cacheFile];
    const okAction = runTerminalCommand([cacheFile], fresh.dnet);
    expect(okAction).toBeDefined();
    jest.advanceTimersByTime(4_000);
    await okAction?.finished;
    expect(fresh.dnet.caches).toEqual([]);
    expect(Player.money).toBeGreaterThan(moneyBefore);
  });

  test("Q17-3: Terminal grep blocks file reads & -O writes on unauthenticated/frozen Darknet while keeping -h and pure -p working", () => {
    const { darkweb, dnet } = setupDarknetWorld();
    dnet.writeToContentFile("secret.txt" as TextFilePath, "top-secret-password");
    darkweb.writeToContentFile("dw.txt" as TextFilePath, "darkweb-note");
    const savedRam = dnet.maxRam;
    Player.currentServer = dnet.hostname;

    // 1. Unauthenticated Darknet: file search, -*, -p -O, and -p <file> must all be blocked
    dnet.hasAdminRights = false;
    Terminal.clear();
    Terminal.print("needle-in-terminal-buffer");

    grep(["top-secret", "secret.txt"], dnet);
    expect(getTerminalOutputs().some((o) => o.text.includes("password"))).toBe(false);
    expect(getTerminalOutputs().some((o) => o.color === "error")).toBe(true);

    Terminal.clear();
    grep(["-*", "top-secret"], dnet);
    expect(getTerminalOutputs().some((o) => o.text.includes("password"))).toBe(false);
    expect(getTerminalOutputs().some((o) => o.color === "error")).toBe(true);

    Terminal.clear();
    Terminal.print("needle-in-terminal-buffer");
    grep(["-p", "needle", "-O", "evil.txt"], dnet);
    expect(dnet.getContentFile("evil.txt" as TextFilePath)).toBeNull();
    expect(getTerminalOutputs().some((o) => o.color === "error")).toBe(true);

    Terminal.clear();
    Terminal.print("needle-in-terminal-buffer");
    grep(["-p", "needle", "secret.txt"], dnet);
    expect(getTerminalOutputs().some((o) => o.color === "error")).toBe(true);

    // Pure --help and pure -p (without -O or file args) still work on unauthenticated Darknet
    Terminal.clear();
    grep(["--help"], dnet);
    expect(getTerminalOutputs().length).toBeGreaterThan(0);
    expect(getTerminalOutputs().some((o) => o.color === "error")).toBe(false);

    Terminal.clear();
    Terminal.print("needle-in-terminal-buffer");
    grep(["-p", "needle"], dnet);
    expect(getTerminalOutputs().some((o) => o.color === "error")).toBe(false);
    expect(getTerminalOutputs().filter((o) => o.text.includes("needle")).length).toBeGreaterThanOrEqual(2);

    // 2. Frozen authenticated Darknet: file read & -O write blocked; -h & pure -p still work
    dnet.hasAdminRights = true;
    freezeServer(dnet);
    Terminal.clear();
    Terminal.print("needle-in-terminal-buffer");
    grep(["top-secret", "secret.txt"], dnet);
    expect(getTerminalOutputs().some((o) => o.text.includes("password"))).toBe(false);
    expect(getTerminalOutputs().some((o) => o.color === "error")).toBe(true);

    Terminal.clear();
    Terminal.print("needle-in-terminal-buffer");
    grep(["-p", "needle", "-O", "evil2.txt"], dnet);
    expect(dnet.getContentFile("evil2.txt" as TextFilePath)).toBeNull();
    expect(getTerminalOutputs().some((o) => o.color === "error")).toBe(true);

    Terminal.clear();
    Terminal.print("needle-in-terminal-buffer");
    grep(["-p", "needle"], dnet);
    expect(getTerminalOutputs().some((o) => o.color === "error")).toBe(false);

    // 3. Positive controls: authenticated online Darknet & darkweb allow read and -O write
    dnet.maxRam = savedRam;
    dnet.hasAdminRights = true;
    Terminal.clear();
    grep(["top-secret", "secret.txt"], dnet);
    expect(getTerminalOutputs().some((o) => o.color === "error")).toBe(false);
    expect(getTerminalOutputs().some((o) => o.text.includes("top-secret"))).toBe(true);

    Terminal.clear();
    Terminal.print("needle-saved-to-file");
    grep(["-p", "needle-saved", "-O", "saved.txt"], dnet);
    expect(dnet.getContentFile("saved.txt" as TextFilePath)?.content).toContain("needle-saved-to-file");

    Player.currentServer = darkweb.hostname;
    Terminal.clear();
    grep(["darkweb-note", "dw.txt"], darkweb);
    expect(getTerminalOutputs().some((o) => o.color === "error")).toBe(false);
    expect(getTerminalOutputs().some((o) => o.text.includes("darkweb-note"))).toBe(true);
  });

  test("Q17-4: Terminal cat, download, and async exportScripts enforce Darknet auth/freeze and mid-zip liveness", async () => {
    const dialogSpy = jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    const showMsgSpy = jest.spyOn(MessageHelpers, "showMessage").mockImplementation(() => {});
    const showLitSpy = jest.spyOn(LiteratureHelpers, "showLiterature").mockImplementation(() => {});
    const downloadFileSpy = jest.spyOn(FileUtils, "downloadContentAsFile").mockImplementation(() => {});

    const { darkweb, dnet } = setupDarknetWorld();
    const savedRam = dnet.maxRam;
    dnet.writeToContentFile("note.txt" as TextFilePath, "classified");
    dnet.writeToContentFile("tool.js" as ScriptFilePath, "export async function main() {}");
    dnet.messages.push(MessageFilename.CyberSecTest, LiteratureName.DarknetHandbook);
    darkweb.writeToContentFile("dw.txt" as TextFilePath, "darkweb-ok");

    // 1. Unauthenticated Darknet: cat, download, and direct exportScripts must all be blocked
    dnet.hasAdminRights = false;
    Terminal.clear();
    cat(["note.txt"], dnet);
    cat(["tool.js"], dnet);
    cat([MessageFilename.CyberSecTest], dnet);
    cat([LiteratureName.DarknetHandbook], dnet);
    download(["note.txt"], dnet);
    download(["*.txt"], dnet);
    expect(() => exportScripts("*.txt", dnet)).toThrow(/admin rights/i);
    await flushMicrotasks();

    expect(dialogSpy).not.toHaveBeenCalled();
    expect(showMsgSpy).not.toHaveBeenCalled();
    expect(showLitSpy).not.toHaveBeenCalled();
    expect(downloadFileSpy).not.toHaveBeenCalled();
    expect(getTerminalOutputs().filter((o) => o.color === "error").length).toBeGreaterThanOrEqual(6);

    // 2. Frozen authenticated Darknet: cat, download, and direct exportScripts must all be blocked
    dnet.hasAdminRights = true;
    freezeServer(dnet);
    Terminal.clear();
    cat(["note.txt"], dnet);
    download(["note.txt"], dnet);
    download(["*.txt"], dnet);
    expect(() => exportScripts("*.txt", dnet)).toThrow(/frozen or offline/i);
    await flushMicrotasks();

    expect(dialogSpy).not.toHaveBeenCalled();
    expect(downloadFileSpy).not.toHaveBeenCalled();
    expect(getTerminalOutputs().filter((o) => o.color === "error").length).toBeGreaterThanOrEqual(3);

    // 3. Async exportScripts mid-zip invalidation (de-auth, freeze, and server delete)
    // Stub JSZip.file so JSDOM's FileReader does not reject Node's native Blob before our deferred generateAsync runs.
    jest.spyOn(JSZip.prototype, "file").mockImplementation(function (this: JSZip, name: string | RegExp) {
      if (typeof name === "string") {
        this.files[name] = { name } as JSZip.JSZipObject;
      }
      return this;
    } as unknown as typeof JSZip.prototype.file);
    const zipSpy = jest.spyOn(JSZip.prototype, "generateAsync");
    const runMidZipCase = async (invalidate: () => void): Promise<void> => {
      let resolveBlob!: (blob: Blob) => void;
      zipSpy.mockImplementationOnce(
        () =>
          new Promise<Blob>((resolve) => {
            resolveBlob = resolve;
          }) as ReturnType<JSZip["generateAsync"]>,
      );
      dnet.maxRam = savedRam;
      dnet.hasAdminRights = true;
      downloadFileSpy.mockClear();
      Terminal.clear();

      download(["*.txt"], dnet);
      invalidate();
      resolveBlob(new Blob(["zip-bytes"]));
      await flushMicrotasks();

      expect(downloadFileSpy).not.toHaveBeenCalled();
      expect(getTerminalOutputs().some((o) => o.color === "error")).toBe(true);
    };

    await runMidZipCase(() => {
      dnet.hasAdminRights = false;
    });
    await runMidZipCase(() => {
      freezeServer(dnet);
    });
    await runMidZipCase(() => {
      DeleteServer(dnet.hostname);
    });

    // 4. Positive controls: authenticated online Darknet & darkweb allow cat, download, and async exportScripts
    clearDarknet();
    const fresh = setupDarknetWorld();
    fresh.dnet.hasAdminRights = true;
    fresh.dnet.writeToContentFile("note.txt" as TextFilePath, "authorized-content");
    fresh.darkweb.writeToContentFile("dw.txt" as TextFilePath, "darkweb-ok");

    let resolveOkBlob!: (blob: Blob) => void;
    zipSpy.mockImplementationOnce(
      () =>
        new Promise<Blob>((resolve) => {
          resolveOkBlob = resolve;
        }) as ReturnType<JSZip["generateAsync"]>,
    );

    dialogSpy.mockClear();
    downloadFileSpy.mockClear();
    Terminal.clear();

    cat(["note.txt"], fresh.dnet);
    expect(dialogSpy).toHaveBeenCalledWith("note.txt\n\nauthorized-content");

    download(["note.txt"], fresh.dnet);
    expect(downloadFileSpy).toHaveBeenCalledWith("authorized-content", "note.txt");

    download(["*.txt"], fresh.dnet);
    resolveOkBlob(new Blob(["ok-zip"]));
    await flushMicrotasks();
    expect(downloadFileSpy).toHaveBeenCalledTimes(2);

    dialogSpy.mockClear();
    downloadFileSpy.mockClear();
    cat(["dw.txt"], fresh.darkweb);
    download(["dw.txt"], fresh.darkweb);
    expect(dialogSpy).toHaveBeenCalledWith("dw.txt\n\ndarkweb-ok");
    expect(downloadFileSpy).toHaveBeenCalledWith("darkweb-ok", "dw.txt");
  });
});
