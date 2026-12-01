import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { createTheme, ThemeProvider } from "@mui/material/styles";
import type {} from "../../src/Themes/ui/Theme";

import { CompletedProgramName } from "@enums";
import { Player } from "@player";
import { clearDarknet, populateDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { deleteDarknetServer, freezeServer } from "../../src/DarkNet/controllers/NetworkMovement";
import { getDarkscapeNavigator } from "../../src/DarkNet/effects/effects";
import { getLabyrinthDetails, getLabyrinthServerNames } from "../../src/DarkNet/effects/labyrinth";
import { applyRamBlocks } from "../../src/DarkNet/effects/ramblock";
import {
  DarknetEvents,
  DarknetState,
  prestigeDarknetState,
  setOpenServer,
} from "../../src/DarkNet/models/DarknetStateStore";
import { NetworkDisplayWrapper } from "../../src/DarkNet/ui/NetworkDisplayWrapper";
import { getAllMovableDarknetServers, getStasisLinkServers } from "../../src/DarkNet/utils/darknetNetworkUtils";
import { applyRamBlocksToDarknetServers } from "../../src/DarkNet/utils/darknetRamBlockUtils";
import { getDarknetServerOrThrow } from "../../src/DarkNet/utils/darknetServerUtils";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { NetscriptPorts } from "../../src/NetscriptPort";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import {
  AddToAllServers,
  connectServers,
  DeleteServer,
  GetServer,
  loadAllServers,
  saveAllServers,
} from "../../src/Server/AllServers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { DarknetServer } from "../../src/Server/DarknetServer";
import { Settings } from "../../src/Settings/Settings";
import type { IPAddress } from "../../src/Types/strings";
import {
  fixDoImportIssue,
  getFirstDarknetServerAdjacentToDarkWeb,
  getNS,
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

function createMockCanvasContext(): CanvasRenderingContext2D {
  return {
    clearRect: jest.fn(),
    beginPath: jest.fn(),
    moveTo: jest.fn(),
    lineTo: jest.fn(),
    stroke: jest.fn(),
    strokeStyle: "",
    lineWidth: 1,
    setLineDash: jest.fn(),
  } as unknown as CanvasRenderingContext2D;
}

function setReactInputValue(input: HTMLInputElement, value: string): void {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function submitSearchText(host: HTMLDivElement, text: string): void {
  const input = host.querySelector<HTMLInputElement>('input[placeholder="Search for server"]');
  expect(input).not.toBeNull();
  if (!input) {
    return;
  }
  act(() => {
    setReactInputValue(input, text);
  });
  act(() => {
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true }));
  });
}

describe("Wave Q9-D — Stasis blockedRam reload (Q9-4), freezeServer stasis leak (Q9-7), and Search openServer/Labyrinth gating (Q9-8)", () => {
  const mountedContainers: HTMLDivElement[] = [];
  const customHostsToCleanup: string[] = [];
  let originalScrollToDescriptor: PropertyDescriptor | undefined;
  let scrollToMock: jest.Mock;

  beforeAll(() => {
    initGameEnvironment();
    originalScrollToDescriptor = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTo");
  });

  beforeEach(() => {
    setupBasicTestingEnvironment();
    prestigeDarknetState(true);
    DarknetState.showFullNetwork = false;
    setOpenServer(null);
    Player.sourceFiles.set(15, 1);
    getDarkscapeNavigator();
    Player.getHomeComputer().programs.push(CompletedProgramName.formulas);
    scrollToMock = jest.fn();
    Object.defineProperty(Element.prototype, "scrollTo", {
      value: scrollToMock,
      configurable: true,
      writable: true,
    });
    jest.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(createMockCanvasContext());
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
    while (customHostsToCleanup.length > 0) {
      const host = customHostsToCleanup.pop();
      if (host && GetServer(host) !== null) {
        DeleteServer(host);
      }
    }
    if (originalScrollToDescriptor) {
      Object.defineProperty(Element.prototype, "scrollTo", originalScrollToDescriptor);
    } else {
      Reflect.deleteProperty(Element.prototype, "scrollTo");
    }
    DarknetState.mutationLock?.();
    setOpenServer(null);
    DarknetState.showFullNetwork = false;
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

  function unmountContainer(host: HTMLDivElement): void {
    const idx = mountedContainers.indexOf(host);
    if (idx !== -1) {
      mountedContainers.splice(idx, 1);
    }
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
  }

  describe("[Q9-4] applyRamBlocksToDarknetServers applies & clamps blockedRam on stasis-linked servers", () => {
    test("applies finite clamped [0, maxRam] blockedRam to stasis-linked non-stationary servers while skipping stationary servers", () => {
      const darkweb = getDarknetServerOrThrow(SpecialServers.DarkWeb);
      darkweb.isStationary = true;
      darkweb.maxRam = 16;
      darkweb.blockedRam = 4;
      darkweb.updateRamUsed(0);

      const makeSynthetic = (
        hostname: string,
        maxRam: number,
        blockedRam: number,
        hasStasisLink: boolean,
        isStationary = false,
      ): DarknetServer => {
        const srv = new DarknetServer();
        srv.hostname = hostname;
        srv.maxRam = maxRam;
        srv.blockedRam = blockedRam;
        srv.hasStasisLink = hasStasisLink;
        srv.isStationary = isStationary;
        srv.updateRamUsed(0);
        return srv;
      };

      const movable = makeSynthetic("q9-movable", 64, 16, false);
      const stasis = makeSynthetic("q9-stasis", 64, 32, true);
      const overClamped = makeSynthetic("q9-over", 16, 128, true);
      const nanBlocked = makeSynthetic("q9-nan", 32, Number.NaN, true);
      const negBlocked = makeSynthetic("q9-neg", 32, -8, true);
      const infBlocked = makeSynthetic("q9-inf", 32, Number.POSITIVE_INFINITY, true);
      const zeroRam = makeSynthetic("q9-zero", 0, 8, false, false);

      applyRamBlocksToDarknetServers([
        darkweb,
        movable,
        stasis,
        overClamped,
        nanBlocked,
        negBlocked,
        infBlocked,
        zeroRam,
      ]);

      expect(darkweb.ramUsed).toBe(0);
      expect(movable.ramUsed).toBe(16);
      expect(stasis.ramUsed).toBe(32);
      expect(overClamped.ramUsed).toBe(16);
      expect(nanBlocked.ramUsed).toBe(0);
      expect(negBlocked.ramUsed).toBe(0);
      expect(infBlocked.ramUsed).toBe(0);
      expect(zeroRam.ramUsed).toBe(0);
    });

    test("saveAllServers -> loadAllServers and applyRamBlocks restore blockedRam onto stasis-linked servers (no free-RAM / negative script RAM bug)", () => {
      const movableServers = getAllMovableDarknetServers();
      expect(movableServers.length).toBeGreaterThanOrEqual(2);
      const regular = movableServers[0];
      const stasis = movableServers[1];

      regular.maxRam = 64;
      regular.blockedRam = 16;
      regular.updateRamUsed(0);

      stasis.maxRam = 64;
      stasis.hasStasisLink = true;
      stasis.blockedRam = 32;
      stasis.updateRamUsed(0);

      const serialized = saveAllServers(true);
      loadAllServers(serialized);

      const reloadedRegular = getDarknetServerOrThrow(regular.hostname);
      const reloadedStasis = getDarknetServerOrThrow(stasis.hostname);
      expect(reloadedRegular.ramUsed).toBe(16);
      expect(reloadedStasis.hasStasisLink).toBe(true);
      expect(reloadedStasis.ramUsed).toBe(32);
      expect(reloadedStasis.ramUsed - reloadedStasis.blockedRam).toBe(0);

      // Direct applyRamBlocks() also restores stasis-linked servers
      reloadedStasis.updateRamUsed(0);
      applyRamBlocks();
      expect(reloadedStasis.ramUsed).toBe(32);
    });
  });

  describe("[Q9-7] freezeServer clears hasStasisLink and frees Stasis Link slots", () => {
    test("freezeServer and ns.dnet.freezeServer clear hasStasisLink, emit DarknetEvents, and decrement getStasisLinkServers()", () => {
      const targetHost = getFirstDarknetServerAdjacentToDarkWeb();
      const target = getDarknetServerOrThrow(targetHost);
      target.hasAdminRights = true;
      target.hasStasisLink = true;
      target.maxRam = 32;
      target.blockedRam = 8;
      target.updateRamUsed(8);
      target.isStationary = false;

      expect(getStasisLinkServers().map((s) => s.hostname)).toContain(targetHost);

      const nsDarkweb = getNS(SpecialServers.DarkWeb);
      const res = nsDarkweb.dnet.freezeServer(targetHost);
      expect(res.success).toBe(true);
      expect(target.maxRam).toBe(0);
      expect(target.blockedRam).toBe(0);
      expect(target.ramUsed).toBe(0);
      expect(target.isStationary).toBe(true);
      expect(target.hasStasisLink).toBe(false);
      expect(getStasisLinkServers().map((s) => s.hostname)).not.toContain(targetHost);

      // Edge case: already-frozen stationary server with stale hasStasisLink === true still clears it AND emits DarknetEvents
      target.hasStasisLink = true;
      const emitSpy = jest.fn();
      const unsub = DarknetEvents.subscribe(emitSpy);
      try {
        freezeServer(target);
        expect(target.hasStasisLink).toBe(false);
        expect(emitSpy).toHaveBeenCalledTimes(1);
      } finally {
        unsub();
      }
    });
  });

  describe("[Q9-8] NetworkDisplayWrapper Search box manages DarknetState.openServer and gates hidden Labyrinth/negative-depth servers", () => {
    test("rejects hidden Labyrinth before netDisplayDepth > labDepth and rejects negative-depth non-special servers, then allows Labyrinth once revealed", () => {
      clearDarknet();
      populateDarknet();

      const labDetails = getLabyrinthDetails();
      const lab = labDetails.lab;
      expect(lab).not.toBeNull();
      if (!lab) {
        return;
      }
      expect(lab.depth).toBe(-1);
      expect(labDetails.depth).toBeGreaterThanOrEqual(4);
      lab.hasAdminRights = true;

      // Also create a synthetic non-special server with depth === -1
      const negNonSpecial = new DarknetServer();
      negNonSpecial.hostname = "q9-neg-depth";
      negNonSpecial.ip = "10.98.0.1" as IPAddress;
      negNonSpecial.depth = -1;
      negNonSpecial.maxRam = 16;
      negNonSpecial.hasAdminRights = true;
      AddToAllServers(negNonSpecial);
      customHostsToCleanup.push(negNonSpecial.hostname);

      const host = renderInTheme(React.createElement(NetworkDisplayWrapper));
      scrollToMock.mockClear();

      // 1. Searching hidden Labyrinth before netDisplayDepth > labDepth MUST return (No results), NOT scroll, NOT open!
      submitSearchText(host, lab.hostname);
      expect(host.textContent).toContain("(No results)");
      expect(DarknetState.openServer).toBeNull();
      expect(document.body.textContent).not.toContain("(The Labyrinth)");
      expect(scrollToMock).not.toHaveBeenCalled();

      // 2. Searching non-special server with depth < 0 MUST return (No results)
      submitSearchText(host, negNonSpecial.hostname);
      expect(host.textContent).toContain("(No results)");
      expect(DarknetState.openServer).toBeNull();
      expect(scrollToMock).not.toHaveBeenCalled();

      // 3. Once full network reveals Labyrinth (netDisplayDepth > labDepth), searching Labyrinth opens it and sets DarknetState.openServer
      DarknetState.showFullNetwork = true;
      act(() => {
        DarknetEvents.emit();
      });
      submitSearchText(host, lab.hostname);
      expect(DarknetState.openServer).toBe(lab);
      expect(document.body.textContent).toContain("(The Labyrinth)");
    });

    test("opening a server via Search sets DarknetState.openServer (immutability + blocks canvas zoom), clears on close & unmount, and does not clobber another server's openServer", () => {
      const targetHost = getFirstDarknetServerAdjacentToDarkWeb();
      const target = getDarknetServerOrThrow(targetHost);
      target.hasAdminRights = true;
      target.hasStasisLink = false;
      target.isStationary = false;

      const movable = getAllMovableDarknetServers().filter((s) => s.hostname !== targetHost);
      expect(movable.length).toBeGreaterThanOrEqual(1);
      const otherServer = movable[0];
      otherServer.hasAdminRights = true;
      connectServers(target, otherServer);

      jest.useFakeTimers();
      const host = renderInTheme(React.createElement(NetworkDisplayWrapper));

      // 1. Search opens target and sets DarknetState.openServer === target
      submitSearchText(host, targetHost);
      expect(DarknetState.openServer).toBe(target);
      expect(document.body.textContent).toContain(`Model: ${target.modelId}`);

      // 2. While open via Search, target is immutable -> deleteDarknetServer refuses to delete it
      deleteDarknetServer(target);
      expect(GetServer(targetHost)).toBe(target);

      // 3. Background canvas wheel-zoom is blocked while Search modal is open
      const initialZoomIndex = DarknetState.zoomIndex;
      const dragTarget = host.querySelector("#draggableBackgroundTarget");
      const scrollWrapper = dragTarget?.parentElement;
      expect(scrollWrapper).not.toBeNull();
      if (scrollWrapper) {
        act(() => {
          scrollWrapper.dispatchEvent(new WheelEvent("wheel", { deltaY: -100, bubbles: true }));
          jest.advanceTimersByTime(250);
        });
      }
      expect(DarknetState.zoomIndex).toBe(initialZoomIndex);

      // 4. Closing modal clears DarknetState.openServer back to null
      const closeBtn = document.body
        .querySelector<HTMLButtonElement>('button svg[data-testid="CloseIcon"]')
        ?.closest("button");
      expect(closeBtn).not.toBeNull();
      act(() => {
        closeBtn?.click();
      });
      expect(DarknetState.openServer).toBeNull();

      // 5. Re-open via Search, then unmount NetworkDisplayWrapper -> cleanup clears DarknetState.openServer
      submitSearchText(host, targetHost);
      expect(DarknetState.openServer).toBe(target);
      unmountContainer(host);
      expect(DarknetState.openServer).toBeNull();

      // 6. Re-mount, open target via Search, overwrite DarknetState.openServer with otherServer, unmount -> MUST NOT clobber otherServer
      const host2 = renderInTheme(React.createElement(NetworkDisplayWrapper));
      submitSearchText(host2, targetHost);
      expect(DarknetState.openServer).toBe(target);
      setOpenServer(otherServer);
      unmountContainer(host2);
      expect(DarknetState.openServer).toBe(otherServer);
    });
  });
});
