import { CompletedProgramName } from "@enums";
import { Player } from "@player";
import { clearDarknet, initDarkwebServer, populateDarknet } from "../../src/DarkNet/api/DarknetEngineApi";
import { freezeServer } from "../../src/DarkNet/api/DarknetNetscriptApi";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { directoryExistsOnServer, resolveDirectory, root, type Directory } from "../../src/Paths/Directory";
import { getGlobbedFileMap } from "../../src/Paths/GlobbedFiles";
import type { ScriptFilePath } from "../../src/Paths/ScriptFilePath";
import type { TextFilePath } from "../../src/Paths/TextFilePath";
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
import { getCloudServerCost, purchaseServer } from "../../src/Server/ServerPurchases";
import { Settings } from "../../src/Settings/Settings";
import { Terminal } from "../../src/Terminal";
import { cd } from "../../src/Terminal/commands/cd";
import { ls } from "../../src/Terminal/commands/ls";
import { upload } from "../../src/Terminal/commands/upload";
import { Output } from "../../src/Terminal/OutputTypes";
import { AlertEvents } from "../../src/ui/React/AlertManager";
import { PromptEvent } from "../../src/ui/React/PromptManager";
import { isPowerOfTwo } from "../../src/utils/helpers/isPowerOfTwo";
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

function getTerminalOutputs(): Output[] {
  return Terminal.outputHistory.filter((item): item is Output => item instanceof Output);
}

interface MockUploadFile {
  webkitRelativePath: string;
  text: () => Promise<string>;
}

interface MockFileInputController {
  triggerSelect: (files: MockUploadFile[]) => void;
  triggerCancel: () => void;
  clickCount: () => number;
}

function mockDirectoryPicker(): MockFileInputController {
  const realCreateElement = document.createElement.bind(document);
  let clicks = 0;
  let currentInput: {
    type: string;
    webkitdirectory: boolean;
    files: FileList | null;
    onchange: (() => void) | null;
    oncancel: (() => void) | null;
    click: () => void;
  } | null = null;

  jest.spyOn(document, "createElement").mockImplementation(((tagName: string) => {
    if (tagName.toLowerCase() === "input") {
      const fakeInput = {
        type: "",
        webkitdirectory: false,
        files: null as FileList | null,
        onchange: null as (() => void) | null,
        oncancel: null as (() => void) | null,
        click: () => {
          clicks++;
        },
      };
      currentInput = fakeInput;
      return fakeInput as unknown as HTMLInputElement;
    }
    return realCreateElement(tagName);
  }) as typeof document.createElement);

  return {
    triggerSelect: (files: MockUploadFile[]) => {
      if (!currentInput) throw new Error("Expected upload to create file input");
      currentInput.files = files as unknown as FileList;
      currentInput.onchange?.();
    },
    triggerCancel: () => {
      if (!currentInput) throw new Error("Expected upload to create file input");
      currentInput.oncancel?.();
    },
    clickCount: () => clicks,
  };
}

describe("Wave Q14-C: isPowerOfTwo/Cloud RAM & IP-hostname guards, empty-root Directory, ReDoS-safe globbing, and upload Darknet guards", () => {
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

  test("Q14-6: isPowerOfTwo rejects floats/32-bit-overflow/negatives, ServerPurchases blocks float RAM exploits and UI IP hostnames", () => {
    // 1. Exact integer power-of-2 boundary checks
    const validPowers = [1, 2, 4, 8, 1024, 1048576, 2 ** 31, 2 ** 32, 2 ** 53, 2 ** 100, 2 ** 1023];
    for (const val of validPowers) {
      expect(isPowerOfTwo(val)).toBe(true);
    }

    const invalidPowers = [
      2.49,
      1.5,
      0.5,
      1048576.49,
      0,
      -0,
      -1,
      -2,
      -2147483648,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      3,
      4294967297,
      3 * 2 ** 32,
      2 ** 53 + 2,
      Number.MAX_VALUE,
    ];
    for (const val of invalidPowers) {
      expect(isPowerOfTwo(val)).toBe(false);
    }

    // 2. getCloudServerCost rejects float RAM and over-cap floats without rounding
    expect(getCloudServerCost(2.49)).toBe(Infinity);
    expect(getCloudServerCost(1.5)).toBe(Infinity);
    expect(getCloudServerCost(1048576.49)).toBe(Infinity);
    expect(Number.isFinite(getCloudServerCost(8))).toBe(true);

    // 3. ns.cloud blocks float purchases and $0 float upgrades while preserving valid power-of-2 flows
    Player.money = 1e12;
    const ns = getNS();
    expect(ns.cloud.purchaseServer("float-s1", 2.49)).toBe("");
    expect(ns.cloud.purchaseServer("float-s2", 1.5)).toBe("");
    expect(GetServer("float-s1")).toBeNull();
    expect(GetServer("float-s2")).toBeNull();

    const purchasedName = ns.cloud.purchaseServer("p0", 2);
    expect(purchasedName).toBe("p0");
    const p0 = GetServer("p0");
    if (!p0) throw new Error("Expected p0 cloud server");
    const moneyAfterPurchase = Player.money;

    expect(ns.cloud.upgradeServer("p0", 2.49)).toBe(false);
    expect(p0.maxRam).toBe(2);
    expect(Player.money).toBe(moneyAfterPurchase);

    expect(ns.cloud.upgradeServer("p0", 4)).toBe(true);
    expect(p0.maxRam).toBe(4);
    expect(Player.money).toBeLessThan(moneyAfterPurchase);

    // 4. UI purchaseServer rejects IP-address hostnames cleanly without creating server or charging money
    const alertSpy = jest.fn();
    const unsubAlert = AlertEvents.subscribe(alertSpy);
    try {
      const moneyBeforeIp = Player.money;
      const purchasedBeforeIp = Player.purchasedServers.slice();

      purchaseServer("1.2.3.4", 8);

      expect(alertSpy).toHaveBeenCalledTimes(1);
      expect(Player.purchasedServers).toStrictEqual(purchasedBeforeIp);
      expect(Player.money).toBe(moneyBeforeIp);
      expect(GetServer("1.2.3.4")).toBeNull();

      // Valid UI purchase still works cleanly
      alertSpy.mockClear();
      purchaseServer("valid-ui-cloud", 8);
      expect(GetServer("valid-ui-cloud")).not.toBeNull();
      expect(Player.purchasedServers).toContain("valid-ui-cloud");
    } finally {
      unsubAlert();
    }
  });

  test("Q14-7: directoryExistsOnServer always recognizes root on empty servers so cd / cd .. / ls / succeed", () => {
    const emptyServer = new Server({
      hostname: "empty-box",
      ip: createUniqueRandomIp(),
      organizationName: "Empty Org",
      adminRights: true,
      maxRam: 8,
    });
    AddToAllServers(emptyServer);

    expect(emptyServer.scripts.size).toBe(0);
    expect(emptyServer.textFiles.size).toBe(0);
    expect(directoryExistsOnServer(root, emptyServer)).toBe(true);

    const missingSub = resolveDirectory("nonexistent/");
    expect(missingSub).not.toBeNull();
    if (missingSub) {
      expect(directoryExistsOnServer(missingSub, emptyServer)).toBe(false);
    }

    // cd, cd /, cd .. from deleted subdir, and ls / all succeed cleanly without error
    Terminal.setcwd("sub/" as Directory);
    Terminal.clear();
    cd([".."], emptyServer);
    expect(Terminal.cwd()).toBe(root);
    expect(getTerminalOutputs().some((o) => o.color === "error")).toBe(false);

    Terminal.setcwd("sub/" as Directory);
    Terminal.clear();
    cd(["/"], emptyServer);
    expect(Terminal.cwd()).toBe(root);
    expect(getTerminalOutputs().some((o) => o.color === "error")).toBe(false);

    Terminal.setcwd("sub/" as Directory);
    Terminal.clear();
    cd([], emptyServer);
    expect(Terminal.cwd()).toBe(root);
    expect(getTerminalOutputs().some((o) => o.color === "error")).toBe(false);

    Terminal.clear();
    ls(["/"], emptyServer);
    expect(getTerminalOutputs().some((o) => o.color === "error")).toBe(false);
  });

  test("Q14-8: getGlobbedFileMap resists catastrophic ReDoS while preserving exact glob and literal regex metacharacter matching", () => {
    const home = Player.getHomeComputer();
    const longName = `${"a".repeat(24)}.js` as ScriptFilePath;
    const veryLongName = `${"a".repeat(60)}.js` as ScriptFilePath;
    home.writeToContentFile(longName, "export async function main() {}");
    home.writeToContentFile(veryLongName, "export async function main() {}");
    home.writeToContentFile("dir/a+b(1){2}$^.txt" as TextFilePath, "meta1");
    home.writeToContentFile("dir/file1.js" as ScriptFilePath, "export async function main() {}");
    home.writeToContentFile("dir/file22.js" as ScriptFilePath, "export async function main() {}");
    home.writeToContentFile("other/top.js" as ScriptFilePath, "export async function main() {}");

    // 1. Adversarial ReDoS patterns (12 and 20 repeating *a segments against long non-matching filenames) complete in < 50ms
    for (const redosPattern of [`${"*a".repeat(12)}*b`, `${"*a".repeat(20)}*b`]) {
      const start = performance.now();
      const redosResult = getGlobbedFileMap(redosPattern, home);
      const elapsedMs = performance.now() - start;
      expect(redosResult.size).toBe(0);
      expect(elapsedMs).toBeLessThan(50);
    }

    // 2. Exact *, ?, literal regex metacharacters, leading /, and currentDir semantics preserved
    const dir = "dir/" as Directory;
    const singleChar = getGlobbedFileMap("file?.js", home, dir);
    expect([...singleChar.keys()]).toStrictEqual(["dir/file1.js"]);

    const multiChar = getGlobbedFileMap("file*.js", home, dir);
    expect([...multiChar.keys()].sort()).toStrictEqual(["dir/file1.js", "dir/file22.js"]);

    const literalMeta = getGlobbedFileMap("a+b(1){2}$^.txt", home, dir);
    expect([...literalMeta.keys()]).toStrictEqual(["dir/a+b(1){2}$^.txt"]);

    const rootAnchored = getGlobbedFileMap("/other/*.js", home, dir);
    expect([...rootAnchored.keys()]).toStrictEqual(["other/top.js"]);

    const allInDir = getGlobbedFileMap("*", home, dir);
    expect([...allInDir.keys()].sort()).toStrictEqual(["dir/a+b(1){2}$^.txt", "dir/file1.js", "dir/file22.js"]);
  });

  test("Q14-9: Terminal upload blocks unauthenticated/frozen Darknet servers and re-validates live server across every await", async () => {
    const home = Player.getHomeComputer();
    home.pushProgram(CompletedProgramName.darkscape);
    initDarkwebServer();
    populateDarknet();

    const picker = mockDirectoryPicker();
    const capturedPrompts: Array<(value: string | boolean) => void> = [];
    const unsubPrompt = PromptEvent.subscribe((event) => {
      capturedPrompts.push(event.resolve);
    });
    const popPrompt = (): ((value: string | boolean) => void) => {
      const fn = capturedPrompts.pop();
      if (!fn) throw new Error("Expected upload confirmation prompt");
      return fn;
    };

    try {
      const dnet = getNonDarkwebDarknetServer();
      const savedRam = dnet.maxRam;

      // 1. Pre-picker: unauthenticated and frozen Darknet servers are rejected without opening picker
      dnet.hasAdminRights = false;
      Terminal.clear();
      const unauthAction = upload(["."], dnet);
      expect(unauthAction).toBeUndefined();
      expect(picker.clickCount()).toBe(0);
      expect(getTerminalOutputs().some((o) => o.color === "error" && o.text.includes("requires authentication"))).toBe(
        true,
      );

      dnet.hasAdminRights = true;
      freezeServer(dnet);
      Terminal.clear();
      const frozenAction = upload(["."], dnet);
      expect(frozenAction).toBeUndefined();
      expect(picker.clickCount()).toBe(0);
      expect(getTerminalOutputs().some((o) => o.color === "error" && o.text.includes("frozen or offline"))).toBe(true);

      // 2. Race during pickDirectory(): server freezes while picker is open -> aborts before askConfirm
      dnet.maxRam = savedRam;
      dnet.isStationary = false;
      dnet.hasAdminRights = true;
      capturedPrompts.length = 0;
      Terminal.clear();
      const racePickAction = upload(["."], dnet);
      expect(racePickAction).toBeDefined();
      freezeServer(dnet);
      picker.triggerSelect([{ webkitRelativePath: "dir/p1.txt", text: () => Promise.resolve("nope") }]);
      await racePickAction?.finished;
      expect(capturedPrompts).toHaveLength(0);
      expect(dnet.getContentFile("p1.txt" as TextFilePath)).toBeNull();
      expect(getTerminalOutputs().some((o) => o.color === "error" && o.text.includes("frozen or offline"))).toBe(true);
      expect(getTerminalOutputs().some((o) => o.text.includes("Successfully uploaded"))).toBe(false);

      // 3. Race during askConfirm(): Darknet loses auth while confirm modal is open -> aborts before reading/writing
      dnet.maxRam = savedRam;
      dnet.isStationary = false;
      dnet.hasAdminRights = true;
      capturedPrompts.length = 0;
      Terminal.clear();
      const readSpy = jest.fn(() => Promise.resolve("should-not-read"));
      const raceConfirmAction = upload(["."], dnet);
      picker.triggerSelect([{ webkitRelativePath: "dir/p2.txt", text: readSpy }]);
      await flushMicrotasks();
      const confirmDeauth = popPrompt();
      dnet.hasAdminRights = false;
      confirmDeauth(true);
      await raceConfirmAction?.finished;
      expect(readSpy).not.toHaveBeenCalled();
      expect(dnet.getContentFile("p2.txt" as TextFilePath)).toBeNull();
      expect(getTerminalOutputs().some((o) => o.color === "error" && o.text.includes("requires authentication"))).toBe(
        true,
      );
      expect(getTerminalOutputs().some((o) => o.text.includes("Successfully uploaded"))).toBe(false);

      // 4. Race during item.file.text(): server deleted/replaced while reading file -> neither server written
      const oldN00dles = GetServer("n00dles");
      if (!oldN00dles) throw new Error("Missing n00dles");
      capturedPrompts.length = 0;
      Terminal.clear();
      const textDeferred = createDeferred<string>();
      const raceTextAction = upload(["."], oldN00dles);
      picker.triggerSelect([{ webkitRelativePath: "dir/p3.txt", text: () => textDeferred.promise }]);
      await flushMicrotasks();
      const confirmSwap = popPrompt();
      confirmSwap(true);
      await flushMicrotasks();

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

      textDeferred.resolve("stale-upload");
      await raceTextAction?.finished;
      expect(oldN00dles.getContentFile("p3.txt" as TextFilePath)).toBeNull();
      expect(replacementN00dles.getContentFile("p3.txt" as TextFilePath)).toBeNull();
      expect(getTerminalOutputs().some((o) => o.color === "error" && o.text.includes("no longer active"))).toBe(true);
      expect(getTerminalOutputs().some((o) => o.text.includes("Successfully uploaded"))).toBe(false);

      // 5. Valid upload succeeds on home, SpecialServers.DarkWeb, and authenticated online Darknet server
      dnet.maxRam = savedRam;
      dnet.isStationary = false;
      dnet.hasAdminRights = true;

      for (const [targetServer, fname] of [
        [home, "ok-home.txt"],
        [dnet, "ok-dnet.txt"],
      ] as const) {
        capturedPrompts.length = 0;
        Terminal.clear();
        const okAction = upload(["."], targetServer);
        expect(okAction).toBeDefined();
        picker.triggerSelect([{ webkitRelativePath: `dir/${fname}`, text: () => Promise.resolve(`body-${fname}`) }]);
        await flushMicrotasks();
        const confirmOk = popPrompt();
        confirmOk(true);
        await okAction?.finished;
        expect(targetServer.getContentFile(fname as TextFilePath)?.content).toBe(`body-${fname}`);
        expect(getTerminalOutputs().some((o) => o.text.includes("Successfully uploaded"))).toBe(true);
      }

      const darkweb = GetServer(SpecialServers.DarkWeb);
      if (darkweb) {
        capturedPrompts.length = 0;
        Terminal.clear();
        const dwAction = upload(["."], darkweb);
        expect(dwAction).toBeDefined();
        picker.triggerSelect([{ webkitRelativePath: "dir/ok-dw.txt", text: () => Promise.resolve("body-dw") }]);
        await flushMicrotasks();
        const confirmDw = popPrompt();
        confirmDw(true);
        await dwAction?.finished;
        expect(darkweb.getContentFile("ok-dw.txt" as TextFilePath)?.content).toBe("body-dw");
      }
    } finally {
      unsubPrompt();
    }
  });
});
