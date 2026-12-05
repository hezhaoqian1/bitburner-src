import React, { Profiler } from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { AugmentationName } from "@enums";
import { Player } from "@player";
import { Augmentations } from "../../src/Augmentation/Augmentations";
import { PlayerOwnedAugmentation } from "../../src/Augmentation/PlayerOwnedAugmentation";
import { AugmentationsRoot } from "../../src/Augmentation/ui/AugmentationsRoot";
import { Bladeburner } from "../../src/Bladeburner/Bladeburner";
import * as BladeburnerGuidance from "../../src/Bladeburner/bladeburnerGuidance";
import { BladeburnerRoot } from "../../src/Bladeburner/ui/BladeburnerRoot";
import { GameCycleEvents } from "../../src/GameCycleEvents";
import { HacknetNode } from "../../src/Hacknet/HacknetNode";
import { HacknetServer } from "../../src/Hacknet/HacknetServer";
import { HashManager } from "../../src/Hacknet/HashManager";
import { HacknetRoot } from "../../src/Hacknet/ui/HacknetRoot";
import { AddToAllServers, DeleteServer, GetServer } from "../../src/Server/AllServers";
import { OwnedAugmentationsOrderSetting } from "../../src/Settings/SettingEnums";
import { Settings } from "../../src/Settings/Settings";
import { TTheme } from "../../src/Themes/ui/Theme";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function withTheme(node: React.ReactElement): React.ReactElement {
  return React.createElement(TTheme, null, node);
}

function findButtonByText(root: ParentNode, label: string): HTMLButtonElement | undefined {
  return Array.from(root.querySelectorAll<HTMLButtonElement>("button")).find(
    (btn) => btn.textContent?.trim() === label,
  );
}

describe("Wave Q-Audit-3C: Hacknet, Augmentations & Bladeburner High-Frequency UI Re-Render Performance", () => {
  let host: HTMLDivElement;
  let savedAugOrder: OwnedAugmentationsOrderSetting;
  let savedSuppressAugConfirm: boolean;
  const createdServerHostnames: string[] = [];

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
    savedAugOrder = Settings.OwnedAugmentationsOrder;
    savedSuppressAugConfirm = Settings.SuppressBuyAugmentationConfirmation;
    createdServerHostnames.length = 0;
    BladeburnerGuidance.resetBladeburnerGuideDismissal();
    Player.bitNodeN = 1;
    Player.sourceFiles.clear();
    Player.bitNodeOptions.sourceFileOverrides.clear();
    Player.bitNodeOptions.disableHacknetServer = false;
    Player.hacknetNodes = [];
    Player.hashManager = new HashManager();
    Player.bladeburner = null;
    Player.augmentations = [];
    Player.queuedAugmentations = [];
    Player.money = 0;
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    for (const hostname of createdServerHostnames) {
      if (GetServer(hostname)) {
        DeleteServer(hostname);
      }
    }
    createdServerHostnames.length = 0;
    Settings.OwnedAugmentationsOrder = savedAugOrder;
    Settings.SuppressBuyAugmentationConfirmation = savedSuppressAugConfirm;
    BladeburnerGuidance.resetBladeburnerGuideDismissal();
    Player.bladeburner = null;
    Player.hacknetNodes = [];
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test("Bug 4C: HacknetRoot skips idle 5Hz renders, throttles routine production to 1Hz, and updates immediately on affordability/structural changes", () => {
    const nodes: HacknetNode[] = [];
    for (let i = 0; i < 20; ++i) {
      const n = new HacknetNode(`hacknet-node-${i}`);
      n.updateMoneyGainRate(Player.mults.hacknet_node_money);
      nodes.push(n);
    }
    Player.hacknetNodes = nodes;
    Player.money = 0;

    let hacknetCommits = 0;
    const onHacknetRender = (): void => {
      hacknetCommits += 1;
    };

    act(() => {
      ReactDOM.render(
        withTheme(
          <Profiler id="hacknet-root" onRender={onHacknetRender}>
            <HacknetRoot />
          </Profiler>,
        ),
        host,
      );
    });

    // 1. 20 completely idle 5Hz ticks trigger 0 HacknetRoot re-renders
    hacknetCommits = 0;
    for (let i = 0; i < 20; ++i) {
      act(() => {
        GameCycleEvents.emit();
      });
    }
    expect(hacknetCommits).toBe(0);

    // 2. 20 routine production-accumulation ticks (below any upgrade cost) throttle from 5Hz (20) down to 1Hz (4)
    hacknetCommits = 0;
    for (let i = 0; i < 20; ++i) {
      act(() => {
        nodes[0].totalMoneyGenerated += 5;
        Player.moneySourceA.hacknet += 5;
        GameCycleEvents.emit();
      });
    }
    expect(hacknetCommits).toBe(4);

    // 3. Crossing an upgrade affordability threshold updates immediately on a single cycle
    const levelCost = nodes[0].calculateLevelUpgradeCost(1, Player.mults.hacknet_node_level_cost);
    const findFirstLevelBtn = (): HTMLButtonElement | undefined =>
      Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find((btn) =>
        btn.textContent?.trim().startsWith("+1 -"),
      );
    expect(findFirstLevelBtn()?.disabled).toBe(true);

    hacknetCommits = 0;
    Player.money = levelCost + 10;
    act(() => {
      GameCycleEvents.emit();
    });
    expect(hacknetCommits).toBeGreaterThanOrEqual(1);
    const enabledLevelBtn = findFirstLevelBtn();
    expect(enabledLevelBtn?.disabled).toBe(false);

    // Clicking the upgrade button upgrades node 0 immediately
    act(() => {
      enabledLevelBtn?.click();
    });
    expect(nodes[0].level).toBe(2);

    // 4. Hacknet Server mode: crossing hash capacity full status or disabling servers triggers immediate refresh
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    Player.bitNodeN = 9;
    const hServer = new HacknetServer({ hostname: "hacknet-server-0", ip: "10.9.0.1" });
    AddToAllServers(hServer);
    createdServerHostnames.push(hServer.hostname);
    Player.hacknetNodes = [hServer.hostname];
    Player.hashManager.capacity = 64;
    Player.hashManager.hashes = 10;

    hacknetCommits = 0;
    act(() => {
      ReactDOM.render(
        withTheme(
          <Profiler id="hacknet-root-srv" onRender={onHacknetRender}>
            <HacknetRoot />
          </Profiler>,
        ),
        host,
      );
    });
    expect(host.textContent).not.toContain("· Full");

    hacknetCommits = 0;
    Player.hashManager.hashes = 64;
    act(() => {
      GameCycleEvents.emit();
    });
    expect(hacknetCommits).toBeGreaterThanOrEqual(1);
    expect(host.textContent).toContain("· Full");

    hacknetCommits = 0;
    Player.bitNodeOptions.disableHacknetServer = true;
    Player.hacknetNodes = [];
    act(() => {
      GameCycleEvents.emit();
    });
    expect(hacknetCommits).toBeGreaterThanOrEqual(1);
    expect(host.textContent).toContain("Hacknet Nodes");
  });

  test("Bug 4D: AugmentationsRoot skips idle 5Hz renders and InstalledAugmentations avoids redundant localeCompare sorts", () => {
    Settings.OwnedAugmentationsOrder = OwnedAugmentationsOrderSetting.Alphabetically;
    Settings.SuppressBuyAugmentationConfirmation = false;

    const allAugNames = Object.keys(Augmentations)
      .filter((name) => name !== AugmentationName.NeuroFluxGovernor)
      .slice(0, 30) as AugmentationName[];
    Player.augmentations = allAugNames.map((name) => new PlayerOwnedAugmentation(name));
    Player.queuedAugmentations = [];
    Player.money = 1e6;

    let augCommits = 0;
    const onAugRender = (): void => {
      augCommits += 1;
    };

    const localeCompareSpy = jest.spyOn(String.prototype, "localeCompare");

    act(() => {
      ReactDOM.render(
        withTheme(
          <Profiler id="aug-root" onRender={onAugRender}>
            <AugmentationsRoot exportGameFn={() => {}} installAugmentationsFn={() => {}} />
          </Profiler>,
        ),
        host,
      );
    });
    expect(localeCompareSpy).toHaveBeenCalled();

    // 1. 20 idle 5Hz ticks (including Player.money changes while Install modal is closed) trigger 0 commits & 0 localeCompare calls
    augCommits = 0;
    localeCompareSpy.mockClear();

    for (let i = 0; i < 20; ++i) {
      act(() => {
        Player.money += 1000;
        GameCycleEvents.emit();
      });
    }
    expect(augCommits).toBe(0);
    expect(localeCompareSpy).not.toHaveBeenCalled();

    // 2. Purchasing/queueing an aug re-renders AugmentationsRoot immediately while React.memo skips re-sorting InstalledAugmentations
    const nextAugName = Object.keys(Augmentations).find(
      (name) => name !== AugmentationName.NeuroFluxGovernor && !allAugNames.includes(name as AugmentationName),
    ) as AugmentationName;
    Player.queuedAugmentations.push(new PlayerOwnedAugmentation(nextAugName));

    act(() => {
      GameCycleEvents.emit();
    });
    expect(augCommits).toBeGreaterThanOrEqual(1);
    expect(localeCompareSpy).not.toHaveBeenCalled();

    const installBtn = findButtonByText(host, "Install Augmentations");
    expect(installBtn?.disabled).toBe(false);

    // 3. Opening Install modal works cleanly and adding a newly installed augmentation updates InstalledAugmentations immediately
    act(() => {
      installBtn?.click();
    });
    expect(document.body.textContent).toContain("Installing 1 Augmentation");

    const cancelBtn = findButtonByText(document.body, "Cancel");
    act(() => {
      cancelBtn?.click();
    });

    Player.augmentations.push(new PlayerOwnedAugmentation(nextAugName));
    act(() => {
      GameCycleEvents.emit();
    });
    expect(host.textContent).toContain(`Installed Augmentations (${allAugNames.length + 1})`);
  });

  test("Bug 4E: BladeburnerRoot skips idle 5Hz ticks and Stats/Console create 0 duplicate 1Hz intervals while updating live on real state changes", () => {
    jest.useFakeTimers();
    const setIntervalSpy = jest.spyOn(globalThis, "setInterval");

    const bb = new Bladeburner();
    bb.init();
    Player.bladeburner = bb;
    Player.sourceFiles.set(7, 3);

    let bbCommits = 0;
    const onBbRender = (): void => {
      bbCommits += 1;
    };

    act(() => {
      ReactDOM.render(
        withTheme(
          <Profiler id="bb-root" onRender={onBbRender}>
            <BladeburnerRoot />
          </Profiler>,
        ),
        host,
      );
    });

    // 1. Neither Stats nor Console registers duplicate 1Hz setInterval timers
    expect(setIntervalSpy).not.toHaveBeenCalled();

    bbCommits = 0;
    act(() => {
      jest.advanceTimersByTime(5000);
    });
    expect(bbCommits).toBe(0);

    // 2. 20 idle 5Hz ticks stepping storedCycles 0..4 between 1Hz bb.process() ticks trigger 0 full-tree renders
    for (let i = 0; i < 20; ++i) {
      act(() => {
        bb.storedCycles = i % 5;
        GameCycleEvents.emit();
      });
    }
    expect(bbCommits).toBe(0);

    // 3. Crossing the bonus-time threshold (15 -> 16 cycles = >3s) triggers an immediate render
    bb.storedCycles = 15;
    act(() => {
      GameCycleEvents.emit();
    });
    expect(bbCommits).toBe(0);

    bb.storedCycles = 16;
    act(() => {
      GameCycleEvents.emit();
    });
    expect(bbCommits).toBeGreaterThanOrEqual(1);
    expect(host.textContent).toContain("Bonus time:");

    // 4. Real Bladeburner state mutations (rank, stamina, console log, city chaos) update immediately on next cycle
    bb.storedCycles = 0;
    act(() => {
      GameCycleEvents.emit();
    });

    bbCommits = 0;
    bb.rank += 250;
    act(() => {
      GameCycleEvents.emit();
    });
    expect(bbCommits).toBeGreaterThanOrEqual(1);

    bbCommits = 0;
    bb.stamina = Math.max(0, bb.stamina - 5);
    act(() => {
      GameCycleEvents.emit();
    });
    expect(bbCommits).toBeGreaterThanOrEqual(1);

    bbCommits = 0;
    bb.postToConsole("QAudit3C live console message");
    act(() => {
      GameCycleEvents.emit();
    });
    expect(bbCommits).toBeGreaterThanOrEqual(1);
    expect(host.textContent).toContain("QAudit3C live console message");

    bbCommits = 0;
    bb.getCurrentCity().chaos += 100;
    act(() => {
      GameCycleEvents.emit();
    });
    expect(bbCommits).toBeGreaterThanOrEqual(1);
  });
});
