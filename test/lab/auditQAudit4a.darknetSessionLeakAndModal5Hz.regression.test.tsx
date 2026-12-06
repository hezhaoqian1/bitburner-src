import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";

import { CompletedProgramName } from "@enums";
import { Player } from "@player";
import { clearDarknet, initDarkwebServer, populateDarknet } from "../../src/DarkNet/api/DarknetEngineApi";
import { isDarknetFlagEnabled, resetDarknetFlags } from "../../src/DarkNet/DarknetFeatureFlags";
import * as AuthenticationModule from "../../src/DarkNet/effects/authentication";
import { DarknetState, getServerState } from "../../src/DarkNet/models/DarknetStateStore";
import { ServerDetailsModal } from "../../src/DarkNet/ui/ServerDetailsModal";
import { getLabyrinthDetails } from "../../src/DarkNet/utils/darknetLabyrinthMeta";
import { GameCycleEvents } from "../../src/GameCycleEvents";
import { killWorkerScript } from "../../src/Netscript/killWorkerScript";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { GetAllServers, GetReachableServer } from "../../src/Server/AllServers";
import { DarknetServer } from "../../src/Server/DarknetServer";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { TTheme } from "../../src/Themes/ui/Theme";
import type { PositiveInteger } from "../../src/types";
import {
  fixDoImportIssue,
  getWorkerScriptAndNS,
  initGameEnvironment,
  setupBasicTestingEnvironment,
} from "../jest/Utilities";

fixDoImportIssue();

function withTheme(element: React.ReactElement): React.ReactElement {
  return <TTheme>{element}</TTheme>;
}

function setupPopulatedDarknet(): DarknetServer {
  Player.sourceFiles.set(15, 1);
  const home = Player.getHomeComputer();
  home.pushProgram(CompletedProgramName.darkscape);
  initDarkwebServer();
  populateDarknet();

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

describe("Wave Q-Audit-4A: Darknet connectToSession PID Isolation & ServerDetailsModal 5Hz Signature Gate", () => {
  let host: HTMLDivElement;

  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    jest.useRealTimers();
    host = document.createElement("div");
    document.body.appendChild(host);
    resetDarknetFlags();
    prestigeWorkerScripts();
    workerScripts.clear();
    cancelAllPendingSpawns();
    setupBasicTestingEnvironment();
    clearDarknet();
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    DarknetState.mutationLock?.();
    DarknetState.openServer = null;
    jest.clearAllTimers();
    jest.useRealTimers();
    resetDarknetFlags();
    clearDarknet();
    prestigeWorkerScripts();
    workerScripts.clear();
    cancelAllPendingSpawns();
    jest.restoreAllMocks();
  });

  test("F-1: connectToSession under default flags isolates Labyrinth sessions to ws.pid, passes responseTime=0, and leaves zero leak after forced kill", () => {
    Player.skills.charisma = 1e6;
    Player.exp.charisma = 1e12;
    setupPopulatedDarknet();
    expect(isDarknetFlagEnabled("strictDarknetTargetValidation")).toBe(false);

    const lab = getLabyrinthDetails().lab;
    if (!lab) {
      throw new Error("Expected active Labyrinth server");
    }
    lab.hasAdminRights = true;
    getServerState(lab.hostname).authenticatedPIDs = [];
    DarknetState.labLocations = {};

    const home = Player.getHomeComputer();
    const { ws: victimWs } = getWorkerScriptAndNS(SpecialServers.Home);
    const { ws, ns } = getWorkerScriptAndNS(SpecialServers.Home);
    home.runScript(victimWs.scriptRef);
    home.runScript(ws.scriptRef);
    workerScripts.set(victimWs.pid, victimWs);
    workerScripts.set(ws.pid, ws);
    expect(victimWs.pid).not.toBe(ws.pid);
    ws.scriptRef.threads = victimWs.pid as PositiveInteger;

    const checkPasswordSpy = jest.spyOn(AuthenticationModule, "checkPassword");

    const connectResult = ns.dnet.connectToSession(lab.hostname, lab.password);
    expect(connectResult.success).toBe(true);
    expect(checkPasswordSpy).toHaveBeenCalledWith(lab, lab.password, ws.pid, 0);

    // Zero cross-PID spoofing onto unrelated victimWs.pid (whose PID equals ws.threads)
    expect(DarknetState.labLocations[victimWs.pid]).toBeUndefined();
    expect(DarknetState.labLocations[ws.pid]).toBeDefined();
    expect(getServerState(lab.hostname).authenticatedPIDs).toStrictEqual([ws.pid]);

    // Force-kill ws -> cleanupDarknetPidState(ws.pid) removes 100% of ws's session state with zero orphan leak
    killWorkerScript(ws);
    expect(DarknetState.labLocations[victimWs.pid]).toBeUndefined();
    expect(DarknetState.labLocations[ws.pid]).toBeUndefined();
    expect(getServerState(lab.hostname).authenticatedPIDs).not.toContain(victimWs.pid);
    expect(getServerState(lab.hostname).authenticatedPIDs).not.toContain(ws.pid);
  });

  test("F-4: ServerDetailsModal skips idle 5Hz GameCycleEvents re-renders and updates immediately on live RAM, stasis, or log mutations", () => {
    const dnet = setupPopulatedDarknet();
    dnet.hasAdminRights = true;
    dnet.maxRam = 16;
    dnet.blockedRam = 4;
    dnet.ramUsed = 4;
    dnet.hasStasisLink = false;
    // Prevent random noise generation during idle ticks while still running real populateServerLogsWithNoise
    dnet.logTrafficInterval = 1e9;
    const state = getServerState(dnet.hostname);
    state.serverLogs = [];
    state.lastLogTime = new Date();

    let renderCommits = 0;
    const onRender: React.ProfilerOnRenderCallback = () => {
      renderCommits += 1;
    };

    act(() => {
      ReactDOM.render(
        withTheme(
          <React.Profiler id="server-details-modal" onRender={onRender}>
            <ServerDetailsModal open={true} onClose={jest.fn()} server={dnet} classes={{}} />
          </React.Profiler>,
        ),
        host,
      );
    });
    expect(renderCommits).toBeGreaterThanOrEqual(1);
    expect(document.body.textContent).toContain("RAM in use: 4+0/16 GB");

    // 1. 10 idle 5Hz GameCycleEvents ticks MUST cause 0 wasted re-renders
    renderCommits = 0;
    for (let i = 0; i < 10; i++) {
      act(() => {
        GameCycleEvents.emit();
      });
    }
    expect(renderCommits).toBe(0);

    // 2. Live ramUsed mutation re-renders immediately on next cycle
    dnet.ramUsed = 8;
    act(() => {
      GameCycleEvents.emit();
    });
    expect(renderCommits).toBeGreaterThanOrEqual(1);
    expect(document.body.textContent).toContain("RAM in use: 4+4/16 GB");

    // 3. Live blockedRam mutation re-renders immediately on next cycle
    renderCommits = 0;
    dnet.blockedRam = 2;
    dnet.ramUsed = 6;
    act(() => {
      GameCycleEvents.emit();
    });
    expect(renderCommits).toBeGreaterThanOrEqual(1);
    expect(document.body.textContent).toContain("RAM in use: 2+4/16 GB");

    // 4. Live hasStasisLink mutation re-renders immediately on next cycle
    renderCommits = 0;
    dnet.hasStasisLink = true;
    act(() => {
      GameCycleEvents.emit();
    });
    expect(renderCommits).toBeGreaterThanOrEqual(1);

    // 5. Live server log addition re-renders immediately and displays the new log entry
    renderCommits = 0;
    state.serverLogs.unshift({ pid: -1, message: "live-audit-log-entry" });
    act(() => {
      GameCycleEvents.emit();
    });
    expect(renderCommits).toBeGreaterThanOrEqual(1);
    expect(document.body.textContent).toContain("live-audit-log-entry");

    // 6. Subsequent idle ticks return to 0 wasted re-renders
    renderCommits = 0;
    for (let i = 0; i < 5; i++) {
      act(() => {
        GameCycleEvents.emit();
      });
    }
    expect(renderCommits).toBe(0);

    // 7. Live Player.skills.charisma threshold crossing updates PasswordPrompt while non-threshold changes stay at 0 re-renders
    dnet.hasAdminRights = false;
    dnet.depth = 2;
    dnet.requiredCharismaSkill = 50;
    Player.skills.charisma = 20;
    act(() => {
      GameCycleEvents.emit();
    });
    expect(document.body.textContent).toContain("(below recommended charisma)");

    renderCommits = 0;
    Player.skills.charisma = 35; // Still <= 50 -> no threshold crossed -> 0 re-renders
    for (let i = 0; i < 3; i++) {
      act(() => {
        GameCycleEvents.emit();
      });
    }
    expect(renderCommits).toBe(0);

    Player.skills.charisma = 60; // Crosses > 50 threshold -> updates immediately
    act(() => {
      GameCycleEvents.emit();
    });
    expect(renderCommits).toBeGreaterThanOrEqual(1);
    expect(document.body.textContent).not.toContain("(below recommended charisma)");

    // 8. Labyrinth: dead-PID eviction triggers on GameCycleEvents.emit(), then settles back to 0 idle re-renders;
    //    Labyrinth charisma threshold crossing also updates live
    const lab = getLabyrinthDetails().lab;
    if (!lab) {
      throw new Error("Expected active Labyrinth server");
    }
    lab.hasAdminRights = false;
    lab.logTrafficInterval = 1e9;
    const labState = getServerState(lab.hostname);
    labState.serverLogs = [];
    labState.lastLogTime = new Date();

    const { ws: labWs } = getWorkerScriptAndNS(SpecialServers.Home);
    Player.getHomeComputer().runScript(labWs.scriptRef);
    workerScripts.set(labWs.pid, labWs);
    DarknetState.labLocations = { [labWs.pid]: [3, 3] };

    // Start below lab charisma threshold
    const labDetails = getLabyrinthDetails();
    Player.skills.charisma = Math.max(0, labDetails.cha - 10);
    renderCommits = 0;
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
      ReactDOM.render(
        withTheme(
          <React.Profiler id="server-details-modal-lab" onRender={onRender}>
            <ServerDetailsModal open={true} onClose={jest.fn()} server={lab} classes={{}} />
          </React.Profiler>,
        ),
        host,
      );
    });
    expect(document.body.textContent).toContain("wits needed to attempt the labyrinth");

    // Non-threshold charisma bump stays 0 re-renders
    renderCommits = 0;
    Player.skills.charisma = Math.max(0, labDetails.cha - 5);
    act(() => {
      GameCycleEvents.emit();
    });
    expect(renderCommits).toBe(0);

    // Crossing >= lab.cha unlocks LabyrinthSummary live
    Player.skills.charisma = labDetails.cha + 10;
    act(() => {
      GameCycleEvents.emit();
    });
    expect(renderCommits).toBeGreaterThanOrEqual(1);
    expect(document.body.textContent).not.toContain("wits needed to attempt the labyrinth");
    expect(DarknetState.labLocations[labWs.pid]).toEqual([3, 3]);

    // Kill labWs -> GameCycleEvents.emit() detects dead PID, evicts it from labLocations, then settles to 0 idle re-renders
    workerScripts.delete(labWs.pid);
    act(() => {
      GameCycleEvents.emit();
    });
    expect(DarknetState.labLocations[labWs.pid]).toBeUndefined();
    expect(Object.hasOwn(DarknetState.labLocations, String(labWs.pid))).toBe(false);

    // One more tick settles lastSigRef after cleanup, then subsequent idle ticks must stay strictly 0
    act(() => {
      GameCycleEvents.emit();
    });
    renderCommits = 0;
    for (let i = 0; i < 5; i++) {
      act(() => {
        GameCycleEvents.emit();
      });
    }
    expect(renderCommits).toBe(0);
  });
});
