import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { TTheme } from "../../src/Themes/ui/Theme";
import { Player } from "@player";
import { GameCycleEvents } from "../../src/GameCycleEvents";
import { HacknetRoot } from "../../src/Hacknet/ui/HacknetRoot";
import { HashUpgradeModal } from "../../src/Hacknet/ui/HashUpgradeModal";
import { ServerDropdown } from "../../src/ui/React/ServerDropdown";
import { CorruptibleText } from "../../src/ui/React/CorruptibleText";
import { Settings } from "../../src/Settings/Settings";
import { AddToAllServers, DeleteServer, createUniqueRandomIp } from "../../src/Server/AllServers";
import { Server } from "../../src/Server/Server";
import { ServerOwnershipType } from "../../src/Server/ServerHelpers";
import { HashUpgradeEnum } from "@enums";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function withTheme(node: React.ReactElement): React.ReactElement {
  return React.createElement(TTheme, null, node);
}

describe("Audit Wave Q6-D — High-Frequency UI Re-render Stutter (Q6-7) & Unbounded Timer Leak (Q6-8)", () => {
  let host: HTMLDivElement;
  let savedDisableTextEffects: boolean;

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
    savedDisableTextEffects = Settings.DisableTextEffects;
    Settings.DisableTextEffects = false;
    setupBasicTestingEnvironment();
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    Settings.DisableTextEffects = savedDisableTextEffects;
    DeleteServer("aaa-q6d-test-foreign");
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test("Q6-7a: HacknetRoot does not mount HashUpgradeModal or add a duplicate GameCycleEvents subscriber while closed", () => {
    // Case 1: Hacknet Servers NOT unlocked (BN1, no SF9)
    Player.bitNodeN = 1;
    Player.sourceFiles.clear();
    Player.bitNodeOptions.disableHacknetServer = false;

    const subscribeSpy = jest.spyOn(GameCycleEvents, "subscribe");
    const getUpgradeCostSpy = jest.spyOn(Player.hashManager, "getUpgradeCost");

    act(() => {
      ReactDOM.render(withTheme(React.createElement(HacknetRoot)), host);
    });

    // Only HacknetRoot itself should subscribe (not a hidden closed HashUpgradeModal)
    expect(subscribeSpy).toHaveBeenCalledTimes(1);
    expect(getUpgradeCostSpy).toHaveBeenCalledTimes(0);

    for (let i = 0; i < 10; i++) {
      act(() => {
        GameCycleEvents.emit();
      });
    }
    expect(getUpgradeCostSpy).toHaveBeenCalledTimes(0);

    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });

    // Case 2: Hacknet Servers unlocked (BN9), modal closed by default
    Player.bitNodeN = 9;
    subscribeSpy.mockClear();
    getUpgradeCostSpy.mockClear();

    act(() => {
      ReactDOM.render(withTheme(React.createElement(HacknetRoot)), host);
    });

    expect(subscribeSpy).toHaveBeenCalledTimes(1);
    expect(getUpgradeCostSpy).toHaveBeenCalledTimes(0);

    for (let i = 0; i < 10; i++) {
      act(() => {
        GameCycleEvents.emit();
      });
    }
    expect(subscribeSpy).toHaveBeenCalledTimes(1);
    expect(getUpgradeCostSpy).toHaveBeenCalledTimes(0);
  });

  test("Q6-7b: Standalone HashUpgradeModal with open={false} subscribes 0 GameCycleEvents listeners and skips 5Hz re-renders", () => {
    const subscribeSpy = jest.spyOn(GameCycleEvents, "subscribe");
    const getUpgradeCostSpy = jest.spyOn(Player.hashManager, "getUpgradeCost");
    let modalRenders = 0;

    act(() => {
      ReactDOM.render(
        withTheme(
          React.createElement(
            React.Profiler,
            {
              id: "hash-upgrade-modal-closed",
              onRender: () => {
                modalRenders++;
              },
            },
            React.createElement(HashUpgradeModal, { open: false, onClose: () => {} }),
          ),
        ),
        host,
      );
    });

    const baselineRenders = modalRenders;
    expect(baselineRenders).toBeGreaterThanOrEqual(1);
    expect(subscribeSpy).toHaveBeenCalledTimes(0);
    expect(getUpgradeCostSpy).toHaveBeenCalledTimes(0);

    for (let i = 0; i < 15; i++) {
      act(() => {
        GameCycleEvents.emit();
      });
    }
    expect(modalRenders).toBe(baselineRenders);
    expect(getUpgradeCostSpy).toHaveBeenCalledTimes(0);
  });

  test("Q6-7c: Open HashUpgradeModal updates at 5Hz (1x/tick, no 10Hz double render), skips redundant sorts, buys upgrades, and unsubscribes on close or losing Hacknet Servers", () => {
    Player.bitNodeN = 9;
    Player.bitNodeOptions.disableHacknetServer = false;
    Player.hashManager.capacity = 1000;
    Player.hashManager.hashes = 100;

    const subscribeSpy = jest.spyOn(GameCycleEvents, "subscribe");
    const getUpgradeCostSpy = jest.spyOn(Player.hashManager, "getUpgradeCost");

    act(() => {
      ReactDOM.render(withTheme(React.createElement(HacknetRoot)), host);
    });
    expect(subscribeSpy).toHaveBeenCalledTimes(1);

    const openBtn = Array.from(host.querySelectorAll("button")).find((btn) =>
      /spend hashes on upgrades/i.test(btn.textContent ?? ""),
    );
    if (!openBtn) {
      throw new Error("Expected 'Spend Hashes on Upgrades' button in HacknetRoot");
    }

    const localeCompareSpy = jest.spyOn(String.prototype, "localeCompare");
    act(() => {
      openBtn.click();
    });

    // Modal is open, subscribed once, and rendered all 11 upgrade rows once
    expect(subscribeSpy).toHaveBeenCalledTimes(2);
    expect(document.body.textContent).toContain("Spend your hashes on a variety of different upgrades");
    expect(getUpgradeCostSpy).toHaveBeenCalledTimes(11);
    expect(localeCompareSpy).toHaveBeenCalled();

    // Emit unbatched GameCycleEvents ticks (matching real React 17 game loop outside synthetic events)
    // Suppress React 17's act() warning strictly for this unbatched double-render check
    const origConsoleError = console.error;
    const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
      const first = typeof args[0] === "string" ? args[0] : "";
      if (first.includes("not wrapped in act")) {
        return;
      }
      origConsoleError(...args);
    });

    getUpgradeCostSpy.mockClear();
    localeCompareSpy.mockClear();

    Player.hashManager.hashes = 250;
    for (let i = 0; i < 5; i++) {
      GameCycleEvents.emit();
    }
    // Flush the final tick's passive Modal useEffect (in production this runs after paint between 200ms ticks)
    act(() => {});
    consoleErrorSpy.mockRestore();

    // 5 ticks * 11 upgrade rows = 55 (5Hz = 1 render/tick), NOT 110 (10Hz double renders!)
    expect(getUpgradeCostSpy).toHaveBeenCalledTimes(55);
    // ServerDropdown memoization skips all full-network localeCompare sorts when servers are unchanged
    expect(localeCompareSpy).toHaveBeenCalledTimes(0);
    // Live hashes updated in DOM
    expect(document.body.textContent).toContain("250.000");

    // Purchasing an upgrade ("Sell for Money", first row) still works and updates state immediately
    const sellForMoneyBefore = Player.hashManager.upgrades[HashUpgradeEnum.SellForMoney];
    const modalBuyButtons = Array.from(document.body.querySelectorAll("button")).filter(
      (btn) => btn.textContent?.trim() === "Buy" && !btn.disabled,
    );
    expect(modalBuyButtons.length).toBeGreaterThan(0);
    act(() => {
      modalBuyButtons[0].click();
    });
    expect(Player.hashManager.upgrades[HashUpgradeEnum.SellForMoney]).toBe(sellForMoneyBefore + 1);
    expect(Player.hashManager.hashes).toBeLessThan(250);

    // Closing the modal unmounts HashUpgradeModal and stops its 5Hz renders completely
    const closeBtn = document.body.querySelector('[data-testid="CloseIcon"]')?.closest("button");
    if (!closeBtn) {
      throw new Error("Expected modal Close button");
    }
    act(() => {
      closeBtn.click();
    });
    expect(document.body.textContent).not.toContain("Spend your hashes on a variety of different upgrades");

    getUpgradeCostSpy.mockClear();
    for (let i = 0; i < 5; i++) {
      act(() => {
        GameCycleEvents.emit();
      });
    }
    expect(getUpgradeCostSpy).toHaveBeenCalledTimes(0);

    // Opening again and then losing Hacknet Servers must safely close & reset open state
    act(() => {
      openBtn.click();
    });
    expect(document.body.textContent).toContain("Spend your hashes on a variety of different upgrades");

    act(() => {
      Player.bitNodeOptions.disableHacknetServer = true;
      GameCycleEvents.emit();
    });
    expect(document.body.textContent).not.toContain("Spend your hashes on a variety of different upgrades");

    // Re-enabling Hacknet Servers must NOT unexpectedly pop the modal back open
    act(() => {
      Player.bitNodeOptions.disableHacknetServer = false;
      GameCycleEvents.emit();
    });
    expect(document.body.textContent).not.toContain("Spend your hashes on a variety of different upgrades");
  });

  test("Q6-7d: ServerDropdown memoizes sorted server options across unchanged renders and invalidates immediately on server add/delete", () => {
    const localeCompareSpy = jest.spyOn(String.prototype, "localeCompare");
    const noop = () => {};

    act(() => {
      ReactDOM.render(
        withTheme(
          React.createElement(ServerDropdown, {
            purchase: noop,
            canPurchase: true,
            serverType: ServerOwnershipType.Foreign,
            value: "ecorp",
            onChange: noop,
          }),
        ),
        host,
      );
    });
    expect(localeCompareSpy.mock.calls.length).toBeGreaterThan(0);

    // 10 consecutive re-renders with unchanged server set must perform ZERO sort passes
    localeCompareSpy.mockClear();
    for (let i = 0; i < 10; i++) {
      act(() => {
        ReactDOM.render(
          withTheme(
            React.createElement(ServerDropdown, {
              purchase: noop,
              canPurchase: i % 2 === 0,
              serverType: ServerOwnershipType.Foreign,
              value: "ecorp",
              onChange: noop,
            }),
          ),
          host,
        );
      });
    }
    expect(localeCompareSpy).toHaveBeenCalledTimes(0);

    // Adding a new foreign server invalidates the cache and picks up the new server immediately
    const newServer = new Server({
      hostname: "aaa-q6d-test-foreign",
      ip: createUniqueRandomIp(),
      organizationName: "Test Org",
      isConnectedTo: false,
      adminRights: false,
      purchasedByPlayer: false,
      maxRam: 8,
    });
    AddToAllServers(newServer);

    localeCompareSpy.mockClear();
    act(() => {
      ReactDOM.render(
        withTheme(
          React.createElement(ServerDropdown, {
            purchase: noop,
            canPurchase: true,
            serverType: ServerOwnershipType.Foreign,
            value: "aaa-q6d-test-foreign",
            onChange: noop,
          }),
        ),
        host,
      );
    });
    expect(localeCompareSpy.mock.calls.length).toBeGreaterThan(0);
    expect(host.textContent).toContain("aaa-q6d-test-foreign");

    // Subsequent unchanged re-render hits cache again (0 sorts)
    localeCompareSpy.mockClear();
    act(() => {
      ReactDOM.render(
        withTheme(
          React.createElement(ServerDropdown, {
            purchase: noop,
            canPurchase: false,
            serverType: ServerOwnershipType.Foreign,
            value: "aaa-q6d-test-foreign",
            onChange: noop,
          }),
        ),
        host,
      );
    });
    expect(localeCompareSpy).toHaveBeenCalledTimes(0);

    // Deleting the server invalidates the cache and re-sorts
    DeleteServer("aaa-q6d-test-foreign");
    localeCompareSpy.mockClear();
    act(() => {
      ReactDOM.render(
        withTheme(
          React.createElement(ServerDropdown, {
            purchase: noop,
            canPurchase: true,
            serverType: ServerOwnershipType.Foreign,
            value: "ecorp",
            onChange: noop,
          }),
        ),
        host,
      );
    });
    expect(localeCompareSpy.mock.calls.length).toBeGreaterThan(0);
    expect(host.textContent).not.toContain("aaa-q6d-test-foreign");
  });

  test("Q6-8a: CorruptibleText avoids 50Hz (20ms) polling, prunes completed timeouts (O(1) active timers), keeps exact length, and leaks 0 timers on unmount", () => {
    jest.useFakeTimers();
    Settings.DisableTextEffects = false;

    const setIntervalSpy = jest.spyOn(window, "setInterval");
    const clearTimeoutSpy = jest.spyOn(window, "clearTimeout");

    const text = "Daedalus";
    act(() => {
      ReactDOM.render(React.createElement(CorruptibleText, { content: text, spoiler: false }), host);
    });

    // Must NOT schedule a 50Hz (20ms) interval
    const scheduledIntervals = setIntervalSpy.mock.calls.map((call) => Number(call[1]));
    for (const delayMs of scheduledIntervals) {
      expect(delayMs).toBeGreaterThanOrEqual(100);
    }

    // Advance 60 seconds (simulating long-lived FactionsRoot page) and sample text length
    let sawGlitch = false;
    for (let step = 0; step < 600; step++) {
      act(() => {
        jest.advanceTimersByTime(100);
      });
      const currentText = host.textContent ?? "";
      expect(currentText.length).toBe(text.length);
      if (currentText !== text) {
        sawGlitch = true;
      }
    }
    expect(sawGlitch).toBe(true);

    // Active timer count after 60s must stay strictly O(1) bounded (1 interval + <= 5 restore timeouts)
    expect(jest.getTimerCount()).toBeLessThanOrEqual(6);

    // Unmount must only clear currently pending timers (O(1)), NOT ~1000 stale historical IDs
    clearTimeoutSpy.mockClear();
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    expect(clearTimeoutSpy.mock.calls.length).toBeLessThanOrEqual(5);
    expect(jest.getTimerCount()).toBe(0);

    // Advancing timers post-unmount triggers zero errors or lingering callbacks
    const consoleErrorSpy = jest.spyOn(console, "error");
    act(() => {
      jest.advanceTimersByTime(5000);
    });
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });

  test("Q6-8b: CorruptibleText guards empty content and Settings.DisableTextEffects (0 timers) and never overflows string length at Math.random() upper bound", () => {
    jest.useFakeTimers();

    // 1. Empty content must start 0 intervals / 0 timers and remain empty string
    Settings.DisableTextEffects = false;
    act(() => {
      ReactDOM.render(React.createElement(CorruptibleText, { content: "", spoiler: false }), host);
    });
    expect(jest.getTimerCount()).toBe(0);
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(host.textContent).toBe("");
    expect(jest.getTimerCount()).toBe(0);

    // 2. Settings.DisableTextEffects = true must start 0 intervals / 0 timers for both spoiler=false and spoiler=true
    Settings.DisableTextEffects = true;
    act(() => {
      ReactDOM.render(React.createElement(CorruptibleText, { content: "SecretID", spoiler: false }), host);
    });
    expect(jest.getTimerCount()).toBe(0);
    expect(host.textContent).toBe("SecretID");

    act(() => {
      ReactDOM.render(React.createElement(CorruptibleText, { content: "SecretID", spoiler: true }), host);
    });
    expect(jest.getTimerCount()).toBe(0);
    expect((host.textContent ?? "").length).toBe("SecretID".length);

    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });

    // 3. Math.random() at upper bound (0.9999999) must keep exact string length (no off-by-one append)
    Settings.DisableTextEffects = false;
    jest.spyOn(Math, "random").mockReturnValue(0.9999999);
    act(() => {
      ReactDOM.render(React.createElement(CorruptibleText, { content: "ABC", spoiler: false }), host);
    });
    for (let i = 0; i < 10; i++) {
      act(() => {
        jest.advanceTimersByTime(100);
      });
      expect((host.textContent ?? "").length).toBe(3);
    }
  });
});
