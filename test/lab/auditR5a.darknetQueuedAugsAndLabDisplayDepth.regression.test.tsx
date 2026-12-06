import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { AugmentationName } from "@enums";
import { Player } from "@player";
import { PlayerOwnedAugmentation } from "../../src/Augmentation/PlayerOwnedAugmentation";
import { clearDarknet, populateDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import {
  calculateAuthenticationTime,
  getDarkscapeNavigator,
  getHeartbleedDuration,
  getStasisLinkLimit,
} from "../../src/DarkNet/effects/effects";
import { getLabyrinthDetails } from "../../src/DarkNet/effects/labyrinth";
import { DarknetState, getServerState, prestigeDarknetState } from "../../src/DarkNet/models/DarknetStateStore";
import * as networkCanvas from "../../src/DarkNet/ui/networkCanvas";
import { NetworkDisplayWrapper } from "../../src/DarkNet/ui/NetworkDisplayWrapper";
import { getAllMovableDarknetServers } from "../../src/DarkNet/utils/darknetNetworkUtils";
import { getDarknetServerOrThrow } from "../../src/DarkNet/utils/darknetServerUtils";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { Settings } from "../../src/Settings/Settings";
import { TTheme } from "../../src/Themes/ui/Theme";
import {
  fixDoImportIssue,
  getFirstDarknetServerAdjacentToDarkWeb,
  initGameEnvironment,
  setupBasicTestingEnvironment,
} from "../jest/Utilities";

fixDoImportIssue();

function withTheme(node: React.ReactElement): React.ReactElement {
  return React.createElement(TTheme, null, node);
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

describe("Wave R5-A — Darknet Queued Aug Exploit (R5-1) & Labyrinth Display Depth (R5-2)", () => {
  let host: HTMLDivElement;
  let savedSettings: typeof Settings | null = null;
  let origScrollToDescriptor: PropertyDescriptor | undefined;

  beforeAll(() => {
    savedSettings = structuredClone(Settings);
    origScrollToDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollTo");
    initGameEnvironment();
  });

  beforeEach(() => {
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    Object.defineProperty(HTMLElement.prototype, "scrollTo", {
      configurable: true,
      writable: true,
      value: jest.fn(),
    });
    DarknetState.offlineServers = new Set();
    DarknetState.showFullNetwork = false;
    setupBasicTestingEnvironment();
    Player.sourceFiles.set(15, 1);
    Player.augmentations = [];
    Player.queuedAugmentations = [];
    getDarkscapeNavigator();
    prestigeDarknetState(true);

    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    if (origScrollToDescriptor) {
      Object.defineProperty(HTMLElement.prototype, "scrollTo", origScrollToDescriptor);
    } else {
      Reflect.deleteProperty(HTMLElement.prototype, "scrollTo");
    }
    prestigeWorkerScripts();
    workerScripts.clear();
    cancelAllPendingSpawns();
    clearDarknet();
    prestigeDarknetState(true);
    Player.augmentations = [];
    Player.queuedAugmentations = [];
    DarknetState.showFullNetwork = false;
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
  });

  test("R5-1: queued (uninstalled) Labyrinth augmentations do not grant +1 Stasis Link limit or 0.8x auth/heartbleed speed until installed", () => {
    const target = getDarknetServerOrThrow(getFirstDarknetServerAdjacentToDarkWeb());
    Player.skills.charisma = 500;
    Player.skills.intelligence = 10;

    // 1. Baseline with zero Labyrinth augmentations
    const baselineStasisLimit = getStasisLinkLimit();
    const baselineAuthTime = calculateAuthenticationTime(target, Player, 1);
    const baselineHeartbleedMs = getHeartbleedDuration(target, 1, 0).durationMs;
    expect(baselineStasisLimit).toStrictEqual(1);

    // 2. Queue ALL 4 Labyrinth augmentations (uninstalled): MUST NOT grant bonuses!
    const labAugs = [
      AugmentationName.TheBoots,
      AugmentationName.TheBrokenWings,
      AugmentationName.TheHammer,
      AugmentationName.TheStaff,
    ];
    Player.queuedAugmentations = labAugs.map((aug) => new PlayerOwnedAugmentation(aug));
    Player.augmentations = [];

    expect(getStasisLinkLimit()).toStrictEqual(1);
    expect(calculateAuthenticationTime(target, Player, 1)).toBeCloseTo(baselineAuthTime, 10);
    expect(getHeartbleedDuration(target, 1, 0).durationMs).toBeCloseTo(baselineHeartbleedMs, 10);

    // 3. Install ALL 4 Labyrinth augmentations: MUST grant +3 stasis limit (total 4) & 0.8x auth/heartbleed time!
    Player.queuedAugmentations = [];
    Player.augmentations = labAugs.map((aug) => new PlayerOwnedAugmentation(aug));

    expect(getStasisLinkLimit()).toStrictEqual(4);
    expect(calculateAuthenticationTime(target, Player, 1)).toBeCloseTo(baselineAuthTime * 0.8, 10);
    expect(getHeartbleedDuration(target, 1, 0).durationMs).toBeCloseTo(baselineHeartbleedMs * 0.8, 10);
  });

  test("R5-2: NetworkDisplayWrapper uses labDepth (not lab.depth === -1) when Labyrinth has logs, revealing Labyrinth and passing labDepth + 3 to drawOnCanvas", () => {
    jest.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(createMockCanvasContext());
    const drawSpy = jest.spyOn(networkCanvas, "drawOnCanvas");

    populateDarknet();
    const { lab, depth: labDepth } = getLabyrinthDetails();
    if (!lab) {
      throw new Error("Expected Labyrinth server to be populated");
    }
    expect(lab.depth).toStrictEqual(-1);
    expect(labDepth).toBeGreaterThanOrEqual(7);

    // Ensure zero movable servers have admin rights (e.g. post-Webstorm / unrooted map)
    for (const s of getAllMovableDarknetServers()) {
      s.hasAdminRights = false;
    }

    // 1. With 0 lab logs: startingDepth stays 0 -> netDisplayDepth === 3, Labyrinth hidden
    const labState = getServerState(lab.hostname);
    labState.lastLogTime = new Date(Date.now() + 60 * 60 * 1000);
    labState.serverLogs = [];

    act(() => {
      ReactDOM.render(withTheme(React.createElement(NetworkDisplayWrapper, null)), host);
    });
    expect(drawSpy.mock.calls[drawSpy.mock.calls.length - 1]?.slice(1)).toStrictEqual([3, labDepth]);
    expect(host.textContent).not.toContain(lab.hostname);

    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });

    // 2. After logging an auth attempt on the Labyrinth: startingDepth === labDepth -> netDisplayDepth === labDepth + 3, Labyrinth visible!
    drawSpy.mockClear();
    labState.serverLogs = [{ message: "Auth attempt logged on labyrinth", pid: -1 }];

    act(() => {
      ReactDOM.render(withTheme(React.createElement(NetworkDisplayWrapper, null)), host);
    });
    expect(drawSpy.mock.calls[drawSpy.mock.calls.length - 1]?.slice(1)).toStrictEqual([labDepth + 3, labDepth]);
    expect(host.textContent).toContain(lab.hostname);
  });
});
