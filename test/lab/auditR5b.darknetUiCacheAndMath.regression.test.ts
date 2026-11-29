import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { createTheme, ThemeProvider } from "@mui/material/styles";
import type {} from "../../src/Themes/ui/Theme";

import { CompletedProgramName, StockSymbol } from "@enums";
import { Player } from "@player";
import { resetDarknetFlags, setDarknetFlag } from "../../src/DarkNet/DarknetFeatureFlags";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { freezeServer, mutateDarknet } from "../../src/DarkNet/controllers/NetworkMovement";
import { getAuthResult } from "../../src/DarkNet/effects/authentication";
import { getMoneyReward, getStockReward } from "../../src/DarkNet/effects/cacheFiles";
import {
  chargeServerMigration,
  getDarkscapeNavigator,
  getSetStasisLinkDuration,
  handleSuccessfulAuth,
  setStasisLink,
} from "../../src/DarkNet/effects/effects";
import { getLabMaze, getLabyrinthDetails, getLabyrinthServerNames } from "../../src/DarkNet/effects/labyrinth";
import { getPhishingAttackSpeed, handlePhishingAttack } from "../../src/DarkNet/effects/phishing";
import { getRamReallocationSpeed } from "../../src/DarkNet/effects/ramblock";
import {
  DarknetEvents,
  DarknetState,
  getDarknetTopologyRevision,
  prestigeDarknetState,
} from "../../src/DarkNet/models/DarknetStateStore";
import { NetworkDisplayWrapper } from "../../src/DarkNet/ui/NetworkDisplayWrapper";
import { ServerDetailsModal } from "../../src/DarkNet/ui/ServerDetailsModal";
import * as darknetNetworkUtils from "../../src/DarkNet/utils/darknetNetworkUtils";
import { getDarknetServerOrThrow } from "../../src/DarkNet/utils/darknetServerUtils";
import { GameCycleEvents } from "../../src/GameCycleEvents";
import type { NetscriptContext } from "../../src/Netscript/APIWrapper";
import { helpers } from "../../src/Netscript/NetscriptHelpers";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { NetscriptPorts } from "../../src/NetscriptPort";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { connectServers, GetServer } from "../../src/Server/AllServers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Settings } from "../../src/Settings/Settings";
import { initStockMarket, StockMarket, SymbolToStockMap } from "../../src/StockMarket/StockMarket";
import * as UtilityModule from "../../src/utils/Utility";
import {
  fixDoImportIssue,
  getFirstDarknetServerAdjacentToDarkWeb,
  getWorkerScriptAndNS,
  initGameEnvironment,
  setupBasicTestingEnvironment,
} from "../jest/Utilities";

fixDoImportIssue();

function buildTestTheme() {
  return createTheme({
    colors: {
      hp: Settings.theme.hp,
      money: Settings.theme.money,
      hack: Settings.theme.hack,
      combat: Settings.theme.combat,
      cha: Settings.theme.cha,
      int: Settings.theme.int,
      rep: Settings.theme.rep,
      backgroundprimary: Settings.theme.backgroundprimary,
      backgroundsecondary: Settings.theme.backgroundsecondary,
      button: Settings.theme.button,
      successlight: Settings.theme.successlight,
      success: Settings.theme.success,
      successdark: Settings.theme.successdark,
      white: Settings.theme.white,
      black: Settings.theme.black,
      maplocation: Settings.theme.maplocation,
      disabled: Settings.theme.disabled,
      primary: Settings.theme.primary,
      secondary: Settings.theme.secondary,
      well: Settings.theme.well,
    },
    palette: {
      primary: {
        light: Settings.theme.primarylight,
        main: Settings.theme.primary,
        dark: Settings.theme.primarydark,
      },
      error: {
        light: Settings.theme.errorlight,
        main: Settings.theme.error,
        dark: Settings.theme.errordark,
      },
      warning: {
        light: Settings.theme.warninglight,
        main: Settings.theme.warning,
        dark: Settings.theme.warningdark,
      },
      info: {
        light: Settings.theme.infolight,
        main: Settings.theme.info,
        dark: Settings.theme.infodark,
      },
    },
  });
}

function createWorkerCtx(hostname: string): NetscriptContext {
  const { ws } = getWorkerScriptAndNS(hostname);
  GetServer(hostname)?.runScript(ws.scriptRef);
  workerScripts.set(ws.pid, ws);
  return {
    function: "dnet.test",
    functionPath: "dnet.test",
    workerScript: ws,
  };
}

describe("Audit Wave R5B — Darknet UI Cache Invalidation, Memoization & Math Guards (RED -> GREEN)", () => {
  const mountedContainers: HTMLDivElement[] = [];
  let originalScrollToDescriptor: PropertyDescriptor | undefined;

  beforeAll(() => {
    initGameEnvironment();
    originalScrollToDescriptor = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTo");
  });

  beforeEach(() => {
    resetDarknetFlags();
    setupBasicTestingEnvironment();
    prestigeDarknetState(true);
    Player.sourceFiles.set(15, 1);
    getDarkscapeNavigator();
    Player.getHomeComputer().programs.push(CompletedProgramName.formulas);
    Player.mults.charisma = 1e6;
    Player.gainCharismaExp(1e100);
    Object.defineProperty(Element.prototype, "scrollTo", {
      value: jest.fn(),
      configurable: true,
      writable: true,
    });
    jest.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      clearRect: jest.fn(),
      beginPath: jest.fn(),
      moveTo: jest.fn(),
      lineTo: jest.fn(),
      stroke: jest.fn(),
      strokeStyle: "",
      lineWidth: 1,
    } as unknown as CanvasRenderingContext2D);
  });

  afterEach(() => {
    while (mountedContainers.length > 0) {
      const node = mountedContainers.pop();
      if (node) {
        act(() => {
          ReactDOM.unmountComponentAtNode(node);
        });
        node.remove();
      }
    }
    if (originalScrollToDescriptor) {
      Object.defineProperty(Element.prototype, "scrollTo", originalScrollToDescriptor);
    } else {
      Reflect.deleteProperty(Element.prototype, "scrollTo");
    }
    DarknetState.mutationLock?.();
    prestigeWorkerScripts();
    workerScripts.clear();
    cancelAllPendingSpawns();
    NetscriptPorts.clear();
    for (const labName of getLabyrinthServerNames()) {
      const labServer = GetServer(labName);
      if (labServer && !labServer.maxRam) {
        labServer.maxRam = 128;
      }
    }
    const darkwebServer = GetServer(SpecialServers.DarkWeb);
    if (darkwebServer) {
      darkwebServer.hasAdminRights = true;
      if (!darkwebServer.maxRam) {
        darkwebServer.maxRam = 16;
      }
    }
    if (GetServer(Player.currentServer) !== null) {
      clearDarknet();
    }
    prestigeDarknetState(true);
    resetDarknetFlags();
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  function renderInTheme(element: React.ReactElement): HTMLDivElement {
    const host = document.createElement("div");
    document.body.appendChild(host);
    mountedContainers.push(host);
    const theme = buildTestTheme();
    act(() => {
      ReactDOM.render(React.createElement(ThemeProvider, { theme }, element), host);
    });
    return host;
  }

  test("BUG-12: setStasisLink, freezeServer, handleSuccessfulAuth, chargeServerMigration, and mutateDarknet early-return branches emit DarknetEvents so ServerDetailsModal never goes stale", () => {
    const hostA = getFirstDarknetServerAdjacentToDarkWeb();
    const nodeA = getDarknetServerOrThrow(hostA);
    const movable = darknetNetworkUtils.getAllMovableDarknetServers().filter((s) => s.hostname !== nodeA.hostname);
    expect(movable.length).toBeGreaterThanOrEqual(2);
    const nodeB = movable[0];
    const nodeC = movable[1];

    nodeA.hasAdminRights = true;
    nodeA.hasStasisLink = false;
    nodeA.backdoorInstalled = false;
    nodeA.maxRam = 32;
    nodeB.hasAdminRights = true;
    nodeB.hasStasisLink = false;
    nodeB.backdoorInstalled = false;
    nodeB.maxRam = 32;
    connectServers(nodeA, nodeB);

    setDarknetFlag("darknetSignalRelay", true);
    renderInTheme(
      React.createElement(ServerDetailsModal, {
        open: true,
        onClose: jest.fn(),
        server: nodeB,
        classes: {},
      }),
    );
    expect(document.body.textContent).not.toContain("Signal Relay:");

    // 1. setStasisLink(ctx, nodeA, true) MUST bump topologyRevision and update ServerDetailsModal on nodeB live
    const revBeforeLink = getDarknetTopologyRevision();
    const ctxA = createWorkerCtx(nodeA.hostname);
    act(() => {
      const res = setStasisLink(ctxA, nodeA, true);
      expect(res.success).toStrictEqual(true);
    });
    expect(getDarknetTopologyRevision()).toBeGreaterThan(revBeforeLink);
    expect(document.body.textContent).toContain("Signal Relay: depth 1");

    // 2. freezeServer(nodeA) MUST bump topologyRevision and clear stale Signal Relay on nodeB live
    const revBeforeFreeze = getDarknetTopologyRevision();
    act(() => {
      freezeServer(nodeA);
      GameCycleEvents.emit();
    });
    expect(getDarknetTopologyRevision()).toBeGreaterThan(revBeforeFreeze);
    expect(document.body.textContent).not.toContain("Signal Relay:");

    // 3. handleSuccessfulAuth flipping hasAdminRights false -> true MUST bump topologyRevision
    nodeC.hasAdminRights = false;
    const revBeforeAuth = getDarknetTopologyRevision();
    act(() => {
      handleSuccessfulAuth(nodeC, 1, -1);
    });
    expect(nodeC.hasAdminRights).toStrictEqual(true);
    expect(getDarknetTopologyRevision()).toBeGreaterThan(revBeforeAuth);

    // 4. chargeServerMigration reaching >= 1 MUST bump topologyRevision
    const revBeforeMig = getDarknetTopologyRevision();
    act(() => {
      const migRes = chargeServerMigration(nodeC, 10);
      expect(migRes.newCharge).toStrictEqual(1);
    });
    expect(getDarknetTopologyRevision()).toBeGreaterThan(revBeforeMig);

    // 5. mutateDarknet early-return branches (addRandomDarknetServers, restartServer, addConnectionsToRandomServer) MUST bump topologyRevision
    // Branch: addRandomDarknetServers (depthSpeedFactor pass, skip 3 checks >= 0.3 / 0.3 / 0.1, hit < 0.1 at 4th branch)
    const origRandom = Math.random.bind(Math);
    const revBeforeAddBranch = getDarknetTopologyRevision();
    const addRolls = [0.01, 0.5, 0.5, 0.5, 0.01];
    const randAddSpy = jest.spyOn(Math, "random").mockImplementation(() => addRolls.shift() ?? origRandom());
    try {
      act(() => {
        mutateDarknet();
      });
    } finally {
      randAddSpy.mockRestore();
    }
    expect(getDarknetTopologyRevision()).toBeGreaterThan(revBeforeAddBranch);

    // Branch: backdoored restartServer early return
    const backdoorTarget = darknetNetworkUtils.getAllMovableDarknetServers()[0];
    expect(backdoorTarget).toBeDefined();
    backdoorTarget.backdoorInstalled = true;
    const revBeforeRestartBranch = getDarknetTopologyRevision();
    const restartRolls = [0.01, 0.5, 0.5, 0.5, 0.5, 0.01, 0.01];
    const randRestartSpy = jest.spyOn(Math, "random").mockImplementation(() => restartRolls.shift() ?? origRandom());
    try {
      act(() => {
        mutateDarknet();
      });
    } finally {
      randRestartSpy.mockRestore();
    }
    expect(getDarknetTopologyRevision()).toBeGreaterThan(revBeforeRestartBranch);
  });

  test("BUG-13: NetworkDisplayWrapper memoizes nodeMap + dual BFS across zoom/UI re-renders when topologyRev is unchanged and recomputes on DarknetEvents.emit()", () => {
    const r1Host = getFirstDarknetServerAdjacentToDarkWeb();
    const r1 = getDarknetServerOrThrow(r1Host);
    r1.hasAdminRights = true;
    r1.hasStasisLink = true;

    setDarknetFlag("darknetSignalRelay", true);
    setDarknetFlag("darknetDiagnostics", true);

    const buildMapSpy = jest.spyOn(darknetNetworkUtils, "buildDarknetTopologyNodeMap");
    const healthSpy = jest.spyOn(darknetNetworkUtils, "analyzeDarknetTopologyHealth");

    const host = renderInTheme(React.createElement(NetworkDisplayWrapper));
    expect(buildMapSpy).toHaveBeenCalledTimes(1);
    expect(healthSpy).toHaveBeenCalledTimes(1);

    // Trigger ZoomIn and ZoomOut UI re-renders -> topologyRev unchanged -> MUST NOT rebuild nodeMap or re-run BFS!
    const zoomInBtn = Array.from(host.querySelectorAll("button")).find((btn) =>
      btn.querySelector('[data-testid="ZoomInIcon"]'),
    );
    const zoomOutBtn = Array.from(host.querySelectorAll("button")).find((btn) =>
      btn.querySelector('[data-testid="ZoomOutIcon"]'),
    );
    expect(zoomInBtn).toBeDefined();
    expect(zoomOutBtn).toBeDefined();

    buildMapSpy.mockClear();
    healthSpy.mockClear();
    act(() => {
      zoomInBtn?.click();
      zoomOutBtn?.click();
    });
    expect(buildMapSpy).toHaveBeenCalledTimes(0);
    expect(healthSpy).toHaveBeenCalledTimes(0);

    // Emit DarknetEvents -> bumps topologyRev -> MUST recompute strictly once!
    act(() => {
      DarknetEvents.emit();
    });
    expect(buildMapSpy).toHaveBeenCalledTimes(1);
    expect(healthSpy).toHaveBeenCalledTimes(1);
  });

  test("BUG-7b: formulas.dnet.getHeartbleedTime and ns.dnet.heartbleed cap Number.MAX_VALUE * 1.5 + additionalMsec to finite Number.MAX_VALUE instead of Infinity", async () => {
    const targetHost = getFirstDarknetServerAdjacentToDarkWeb();
    const targetServer = getDarknetServerOrThrow(targetHost);
    const { ws, ns } = getWorkerScriptAndNS(SpecialServers.DarkWeb);
    GetServer(SpecialServers.DarkWeb)?.runScript(ws.scriptRef);
    workerScripts.set(ws.pid, ws);

    // 1. ns.formulas.dnet.getHeartbleedTime with extreme server difficulty -> finite Number.MAX_VALUE, NOT Infinity
    const details = ns.dnet.getServerDetails(targetHost);
    details.difficulty = Number.MAX_VALUE;
    const formulaTime = ns.formulas.dnet.getHeartbleedTime(details, 1, Player);
    expect(Number.isFinite(formulaTime)).toStrictEqual(true);
    expect(formulaTime).toStrictEqual(Number.MAX_VALUE);

    // 2. ns.dnet.heartbleed with extreme difficulty + additionalMsec passes finite Number.MAX_VALUE to netscriptDelay
    targetServer.difficulty = Number.MAX_VALUE;
    targetServer.requiredCharismaSkill = 1;
    const delaySpy = jest.spyOn(helpers, "netscriptDelay").mockResolvedValue(undefined);
    try {
      const hbRes = await ns.dnet.heartbleed(targetHost, { logsToCapture: 1, peek: true, additionalMsec: 5000 });
      expect(hbRes.success).toStrictEqual(true);
      expect(delaySpy).toHaveBeenCalled();
      const passedDelay = delaySpy.mock.calls[0][1];
      expect(Number.isFinite(passedDelay)).toStrictEqual(true);
      expect(passedDelay).toStrictEqual(Number.MAX_VALUE);
    } finally {
      delaySpy.mockRestore();
    }
  });

  test("BUG-8: charisma div-by-zero/NaN and invalid difficulty/depth guards in phishing, ramblock, promoteStock, setStasisLinkDuration, and cache rewards", async () => {
    const host = getFirstDarknetServerAdjacentToDarkWeb();
    const server = getDarknetServerOrThrow(host);
    server.hasAdminRights = true;
    server.maxRam = 32;

    // 1. Speed & duration helpers never return Infinity or NaN on pathological charisma (-400, -500, -600, -1000, NaN)
    const savedCha = Player.skills.charisma;
    try {
      Player.skills.charisma = -400;
      expect(Number.isFinite(getPhishingAttackSpeed(server))).toStrictEqual(true);
      expect(getPhishingAttackSpeed(server)).toStrictEqual(10000);
      Player.skills.charisma = Number.NaN;
      expect(Number.isFinite(getPhishingAttackSpeed(server))).toStrictEqual(true);
      expect(getPhishingAttackSpeed(server)).toStrictEqual(10000);

      Player.skills.charisma = -500;
      expect(Number.isFinite(getRamReallocationSpeed(server))).toStrictEqual(true);
      expect(getRamReallocationSpeed(server)).toStrictEqual(8000);
      Player.skills.charisma = Number.NaN;
      expect(Number.isFinite(getRamReallocationSpeed(server))).toStrictEqual(true);
      expect(getRamReallocationSpeed(server)).toStrictEqual(8000);

      Player.skills.charisma = -1000;
      expect(Number.isFinite(getSetStasisLinkDuration())).toStrictEqual(true);
      expect(getSetStasisLinkDuration()).toStrictEqual(30_000);
      Player.skills.charisma = Number.NaN;
      expect(Number.isFinite(getSetStasisLinkDuration())).toStrictEqual(true);
      expect(getSetStasisLinkDuration()).toStrictEqual(30_000);

      // promoteStock with charisma = -600 must pass finite waitTime (8000ms), NOT Infinity
      Player.hasTixApiAccess = true;
      initStockMarket();
      const { ws, ns } = getWorkerScriptAndNS(host);
      server.runScript(ws.scriptRef);
      workerScripts.set(ws.pid, ws);
      const delaySpy = jest.spyOn(helpers, "netscriptDelay").mockResolvedValue(undefined);
      try {
        Player.skills.charisma = -600;
        const promoRes = await ns.dnet.promoteStock("ECP");
        expect(promoRes.success).toStrictEqual(true);
        const promoDelay = delaySpy.mock.calls[0][1];
        expect(Number.isFinite(promoDelay)).toStrictEqual(true);
        expect(promoDelay).toStrictEqual(8000);
      } finally {
        delaySpy.mockRestore();
      }

      // handlePhishingAttack with negative depth (-100) and NaN charisma must produce finite non-negative money
      Player.money = 1000;
      Player.skills.charisma = Number.NaN;
      server.depth = -100;
      DarknetState.lastPhishingCacheTime = new Date();
      const ctx = createWorkerCtx(host);
      const randSpy = jest.spyOn(Math, "random").mockReturnValueOnce(0.01).mockReturnValueOnce(0.5);
      try {
        const phishRes = handlePhishingAttack(ctx, server);
        expect(phishRes.success).toStrictEqual(true);
        expect(Number.isFinite(Player.money)).toStrictEqual(true);
        expect(Player.money).toBeGreaterThan(1000);
      } finally {
        randSpy.mockRestore();
      }

      // getMoneyReward with overflow difficulty (5000) and NaN difficulty/charisma must stay finite >= 0
      Player.skills.charisma = Number.NaN;
      Player.money = 0;
      const overflowMoney = getMoneyReward(5000, server);
      expect(Number.isFinite(overflowMoney.money)).toStrictEqual(true);
      expect(overflowMoney.money).toStrictEqual(Number.MAX_VALUE);
      expect(Number.isFinite(Player.money)).toStrictEqual(true);

      const nanMoney = getMoneyReward(Number.NaN, server);
      expect(Number.isFinite(nanMoney.money)).toStrictEqual(true);
      expect(nanMoney.money ?? 0).toBeGreaterThan(0);

      // getStockReward with negative or NaN difficulty must NEVER subtract shares or poison playerShares to NaN
      initStockMarket();
      for (const sym of Object.keys(StockSymbol)) {
        StockMarket[sym].playerShares = 100;
        StockMarket[sym].playerShortShares = 0;
      }
      const negStock = getStockReward(-100, server);
      expect(Number.isFinite(negStock.stockShares)).toStrictEqual(true);
      expect(negStock.stockShares ?? 0).toBeGreaterThanOrEqual(1);
      if (negStock.stockSymbol) {
        expect(SymbolToStockMap[negStock.stockSymbol].playerShares).toBeGreaterThan(100);
      }

      const nanStock = getStockReward(Number.NaN, server);
      expect(Number.isFinite(nanStock.stockShares)).toStrictEqual(true);
      expect(nanStock.stockShares ?? 0).toBeGreaterThanOrEqual(1);
      if (nanStock.stockSymbol) {
        expect(Number.isFinite(SymbolToStockMap[nanStock.stockSymbol].playerShares)).toStrictEqual(true);
      }
    } finally {
      Player.skills.charisma = savedCha;
    }
  });

  test("BUG-12 (Red-Team React 17 fix): manual PasswordPrompt login inside ServerDetailsModal emits DarknetEvents strictly once with 0 React unmounted setState warnings", async () => {
    const host = getFirstDarknetServerAdjacentToDarkWeb();
    const server = getDarknetServerOrThrow(host);
    server.hasAdminRights = false;
    server.password = "secret123";
    server.maxRam = 32;

    const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const sleepSpy = jest.spyOn(UtilityModule, "sleep").mockResolvedValue(undefined);
    const eventsListener = jest.fn();
    const unsub = DarknetEvents.subscribe(eventsListener);
    try {
      renderInTheme(
        React.createElement(ServerDetailsModal, {
          open: true,
          onClose: jest.fn(),
          server,
          classes: {},
        }),
      );

      const input = document.body.querySelector<HTMLInputElement>('input[type="text"]');
      expect(input).not.toBeNull();
      const submitBtn = Array.from(document.body.querySelectorAll("button")).find((btn) =>
        btn.textContent?.includes("Submit Password"),
      );
      expect(submitBtn).toBeDefined();

      if (input) {
        act(() => {
          Reflect.set(HTMLInputElement.prototype, "value", "secret123", input);
          input.dispatchEvent(new Event("input", { bubbles: true }));
        });
      }

      eventsListener.mockClear();
      await act(async () => {
        submitBtn?.click();
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(server.hasAdminRights).toStrictEqual(true);
      expect(document.body.textContent).toContain('Password: "secret123"');
      expect(eventsListener).toHaveBeenCalledTimes(1);
      expect(consoleErrorSpy).not.toHaveBeenCalled();
    } finally {
      unsub();
      sleepSpy.mockRestore();
      consoleErrorSpy.mockRestore();
    }
  });

  test("BUG-12 (edge cases): scripted Labyrinth auth completion emits DarknetEvents once and repeated freezeServer emits strictly once", () => {
    // 1. Scripted Labyrinth completion via getAuthResult flips hasAdminRights false -> true and emits DarknetEvents strictly once
    const lab = getLabyrinthDetails().lab;
    if (!lab) {
      throw new Error("Expected active Labyrinth server");
    }
    lab.hasAdminRights = false;
    const maze = getLabMaze();
    const [endX, endY] = DarknetState.labEndpoint ?? [maze[0].length - 2, maze.length - 2];

    const candidates: Array<{ start: [number, number]; wall: [number, number]; cmd: string }> = [
      { start: [endX, endY + 2], wall: [endX, endY + 1], cmd: "north" },
      { start: [endX - 2, endY], wall: [endX - 1, endY], cmd: "east" },
      { start: [endX, endY - 2], wall: [endX, endY - 1], cmd: "south" },
      { start: [endX + 2, endY], wall: [endX + 1, endY], cmd: "west" },
    ];
    const winningMove = candidates.find((c) => maze[c.wall[1]]?.[c.wall[0]] === " ");
    expect(winningMove).toBeDefined();
    if (!winningMove) {
      throw new Error("Expected an open path leading into labyrinth endpoint");
    }

    const labPid = 4242;
    DarknetState.labLocations[labPid] = winningMove.start;
    const revBeforeLab = getDarknetTopologyRevision();
    const labListener = jest.fn();
    const unsubLab = DarknetEvents.subscribe(labListener);
    try {
      const authRes = getAuthResult(lab, winningMove.cmd, 1, 0, labPid);
      expect(authRes.result.success).toStrictEqual(true);
      expect(lab.hasAdminRights).toStrictEqual(true);
      expect(labListener).toHaveBeenCalledTimes(1);
      expect(getDarknetTopologyRevision()).toStrictEqual(revBeforeLab + 1);
    } finally {
      unsubLab();
    }

    // 2. Repeated freezeServer calls on the same server emit DarknetEvents strictly once
    const freezeTarget = darknetNetworkUtils.getAllMovableDarknetServers().find((s) => s.maxRam > 0);
    expect(freezeTarget).toBeDefined();
    if (!freezeTarget) {
      throw new Error("Expected unfrozen movable darknet server");
    }
    const freezeListener = jest.fn();
    const unsubFreeze = DarknetEvents.subscribe(freezeListener);
    try {
      freezeServer(freezeTarget);
      freezeServer(freezeTarget);
      expect(freezeTarget.maxRam).toStrictEqual(0);
      expect(freezeTarget.isStationary).toStrictEqual(true);
      expect(freezeListener).toHaveBeenCalledTimes(1);
    } finally {
      unsubFreeze();
    }
  });
});
