import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { TTheme } from "../../src/Themes/ui/Theme";
import { Player } from "@player";
import { RunningScript } from "../../src/Script/RunningScript";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { GetServer } from "../../src/Server/AllServers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { DarknetServer } from "../../src/Server/DarknetServer";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { getDarkscapeNavigator } from "../../src/DarkNet/effects/effects";
import { prestigeDarknetState } from "../../src/DarkNet/models/DarknetStateStore";
import { LogBoxEvents, LogBoxManager } from "../../src/ui/React/LogBoxManager";
import * as DialogBoxModule from "../../src/ui/React/DialogBox";
import * as NetscriptWorkerModule from "../../src/NetscriptWorker";
import { resolveScriptFilePath } from "../../src/Paths/ScriptFilePath";
import {
  fixDoImportIssue,
  getFirstDarknetServerAdjacentToDarkWeb,
  getNS,
  initGameEnvironment,
  setupBasicTestingEnvironment,
} from "../jest/Utilities";

fixDoImportIssue();

describe("Wave Q8-A — P0 Singularity.installBackdoor Darknet Auth Bypass & Tail Re-run Auth/Stats Protection", () => {
  let host: HTMLDivElement;

  beforeAll(() => {
    initGameEnvironment();
    if (typeof window.matchMedia !== "function") {
      Object.defineProperty(window, "matchMedia", {
        writable: true,
        value: () => ({
          matches: false,
          media: "",
          onchange: null,
          addListener: () => {},
          removeListener: () => {},
          addEventListener: () => {},
          removeEventListener: () => {},
          dispatchEvent: () => false,
        }),
      });
    }
  });

  beforeEach(() => {
    setupBasicTestingEnvironment();
    prestigeDarknetState(true);
    Player.sourceFiles.set(4, 3);
    Player.sourceFiles.set(15, 1);
    Player.skills.hacking = 500;
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    prestigeWorkerScripts();
    workerScripts.clear();
    cancelAllPendingSpawns();
    if (GetServer(Player.currentServer) !== null) {
      clearDarknet();
    }
    prestigeDarknetState(true);
    jest.restoreAllMocks();
  });

  test("Q8-1a: Singularity.installBackdoor rejects unauthenticated, player-owned, or under-leveled DarknetServer", async () => {
    getDarkscapeNavigator();
    const targetName = getFirstDarknetServerAdjacentToDarkWeb();
    const dnet = GetServer(targetName);
    if (!(dnet instanceof DarknetServer)) {
      throw new Error("Expected DarknetServer adjacent to darkweb");
    }

    Player.currentServer = dnet.hostname;
    const ns = getNS(SpecialServers.Home);

    // 1. Unauthenticated DarknetServer MUST throw and NOT install backdoor
    dnet.hasAdminRights = false;
    dnet.backdoorInstalled = false;
    await expect(ns.singularity.installBackdoor()).rejects.toMatch(/do not have admin rights/i);
    expect(dnet.backdoorInstalled).toBe(false);

    // 2. purchasedByPlayer guard on DarknetServer
    dnet.hasAdminRights = true;
    dnet.purchasedByPlayer = true;
    await expect(ns.singularity.installBackdoor()).rejects.toMatch(/your server/i);
    expect(dnet.backdoorInstalled).toBe(false);
    dnet.purchasedByPlayer = false;

    // 3. requiredHackingSkill guard on DarknetServer
    dnet.requiredHackingSkill = 9999;
    Player.skills.hacking = 100;
    await expect(ns.singularity.installBackdoor()).rejects.toMatch(/not high enough/i);
    expect(dnet.backdoorInstalled).toBe(false);
  });

  test("Q8-1b: Singularity.installBackdoor aborts if DarknetServer loses admin rights mid-delay and succeeds when still authenticated", async () => {
    jest.useFakeTimers();
    try {
      getDarkscapeNavigator();
      const targetName = getFirstDarknetServerAdjacentToDarkWeb();
      const dnet = GetServer(targetName);
      if (!(dnet instanceof DarknetServer)) {
        throw new Error("Expected DarknetServer adjacent to darkweb");
      }

      Player.currentServer = dnet.hostname;
      dnet.hasAdminRights = true;
      dnet.backdoorInstalled = false;
      dnet.requiredHackingSkill = 1;
      const ns = getNS(SpecialServers.Home);

      // Revoke admin rights mid-delay (simulating Webstorm/reset TOCTOU) -> must reject without setting backdoorInstalled
      const pending = ns.singularity.installBackdoor();
      dnet.hasAdminRights = false;
      jest.runAllTimers();
      await expect(pending).rejects.toMatch(/admin rights or server connection were lost/i);
      expect(dnet.backdoorInstalled).toBe(false);

      // Authentic still-authenticated DarknetServer -> succeeds cleanly
      dnet.hasAdminRights = true;
      const okPending = ns.singularity.installBackdoor();
      jest.runAllTimers();
      await expect(okPending).resolves.toBeUndefined();
      expect(dnet.backdoorInstalled).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });

  test("Q8-10: LogBoxManager Tail Re-run enforces server.hasAdminRights and preserves stats when RAM is insufficient or launch fails", () => {
    const dialogSpy = jest.spyOn(DialogBoxModule, "dialogBoxCreate").mockImplementation(() => {});
    const startSpy = jest.spyOn(NetscriptWorkerModule, "startWorkerScript");

    const target = GetServer("n00dles");
    if (!target) throw new Error("Expected n00dles server");
    const filename = resolveScriptFilePath("tail-rerun-test.js");
    if (!filename) throw new Error("Expected resolved script path");
    target.writeToScriptFile(filename, "export async function main(ns) { await ns.hack('n00dles'); }");
    const baseScript = target.scripts.get(filename);
    if (!baseScript) throw new Error("Expected baseScript on n00dles");

    const running = new RunningScript(baseScript, 2, []);
    running.pid = 777;
    running.threads = 2;
    running.onlineMoneyMade = 12345;
    running.onlineExpGained = 678;
    running.onlineRunningTime = 42;
    running.dataMap.set("k", "v");

    act(() => {
      ReactDOM.render(React.createElement(TTheme, null, React.createElement(LogBoxManager)), host);
    });
    act(() => {
      LogBoxEvents.emit(running);
    });

    const getRerunButton = (): HTMLButtonElement => {
      const btn = host.querySelector<HTMLButtonElement>('button[title="Re-run script"]');
      if (!btn) throw new Error("Expected Re-run script button in LogBox");
      return btn;
    };

    // 1. Without admin rights -> blocks launch, shows dialog, preserves all historical stats
    target.hasAdminRights = false;
    act(() => {
      getRerunButton().click();
    });
    expect(startSpy).not.toHaveBeenCalled();
    expect(dialogSpy).toHaveBeenCalledWith(expect.stringMatching(/do not have admin rights/i));
    expect(running.onlineMoneyMade).toBe(12345);
    expect(running.onlineExpGained).toBe(678);
    expect(running.onlineRunningTime).toBe(42);
    expect(running.dataMap.get("k")).toBe("v");

    // 2. With admin rights but insufficient RAM (needs 3.4GB for 2 threads, only 1GB free) -> blocks & preserves stats
    dialogSpy.mockClear();
    target.hasAdminRights = true;
    target.maxRam = 4;
    target.ramUsed = 3;
    act(() => {
      getRerunButton().click();
    });
    expect(startSpy).not.toHaveBeenCalled();
    expect(dialogSpy).toHaveBeenCalledWith(expect.stringMatching(/Not enough RAM/i));
    expect(running.onlineMoneyMade).toBe(12345);
    expect(running.onlineExpGained).toBe(678);
    expect(running.onlineRunningTime).toBe(42);
    expect(running.dataMap.get("k")).toBe("v");

    // 3. Even if startWorkerScript fails (returns 0, e.g., PID exhaustion) -> restores previous stats cleanly!
    dialogSpy.mockClear();
    target.ramUsed = 0;
    startSpy.mockReturnValueOnce(0);
    act(() => {
      getRerunButton().click();
    });
    expect(startSpy).toHaveBeenCalledTimes(1);
    expect(running.onlineMoneyMade).toBe(12345);
    expect(running.onlineExpGained).toBe(678);
    expect(running.onlineRunningTime).toBe(42);
    expect(running.dataMap.get("k")).toBe("v");
  });
});
