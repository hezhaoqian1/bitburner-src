import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { TTheme } from "../../src/Themes/ui/Theme";
import { Player } from "@player";
import { CityName } from "@enums";
import { GameCycleEvents } from "../../src/GameCycleEvents";
import { GraftingRoot } from "../../src/PersonObjects/Grafting/ui/GraftingRoot";
import { getGraftingAvailableAugs } from "../../src/PersonObjects/Grafting/GraftingHelpers";
import { Augmentations } from "../../src/Augmentation/Augmentations";
import { Sleeve } from "../../src/PersonObjects/Sleeve/Sleeve";
import { SleeveElem } from "../../src/PersonObjects/Sleeve/ui/SleeveElem";
import { SleeveAugmentationsModal } from "../../src/PersonObjects/Sleeve/ui/SleeveAugmentationsModal";
import { Blackjack } from "../../src/Casino/Blackjack";
import { SlotMachine } from "../../src/Casino/SlotMachine";
import { Roulette } from "../../src/Casino/Roulette";
import { CoinFlip } from "../../src/Casino/CoinFlip";
import * as CasinoUtils from "../../src/Casino/utils";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function withTheme(node: React.ReactElement): React.ReactElement {
  return React.createElement(TTheme, null, node);
}

function setNativeInputValue(input: HTMLInputElement, value: string): void {
  const descriptor = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value");
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("Audit Wave Q7-D — Grafting, Sleeves & Casino High-Frequency UI, Timer Leaks & Crashes", () => {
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
    Player.city = CityName.NewTokyo;
    Player.money = 1e12;
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test("Q7-11a: GraftingRoot uses lazy useState initializer and does not reconstruct GraftableAugmentation catalog on 5Hz ticks", () => {
    const origValues = Object.values;
    let catalogBuildCount = 0;
    jest.spyOn(Object, "values").mockImplementation((obj: unknown) => {
      if (obj === Augmentations) {
        catalogBuildCount++;
      }
      return origValues(obj as Record<string, unknown>);
    });

    act(() => {
      ReactDOM.render(withTheme(React.createElement(GraftingRoot)), host);
    });

    expect(catalogBuildCount).toBe(1);

    for (let i = 0; i < 10; i++) {
      act(() => {
        GameCycleEvents.emit();
      });
    }

    // Must not rebuild the entire catalog on subsequent 5Hz ticks
    expect(catalogBuildCount).toBe(1);
  });

  test("Q7-11b: GraftingRoot does not crash when all graftable augmentations are already owned or queued", () => {
    const allAvailable = getGraftingAvailableAugs();
    expect(allAvailable.length).toBeGreaterThan(0);
    for (const augName of allAvailable) {
      Player.augmentations.push({ name: augName, level: 1 });
    }
    expect(getGraftingAvailableAugs()).toHaveLength(0);

    expect(() => {
      act(() => {
        ReactDOM.render(withTheme(React.createElement(GraftingRoot)), host);
      });
    }).not.toThrow();

    expect(host.textContent).toContain("All augmentations owned");
  });

  test("Q7-11c: GraftingRoot recovers cleanly if the selected augmentation becomes owned mid-session", () => {
    const availableBefore = getGraftingAvailableAugs();
    expect(availableBefore.length).toBeGreaterThan(1);
    const firstAug = availableBefore[0];
    const secondAug = availableBefore[1];

    act(() => {
      ReactDOM.render(withTheme(React.createElement(GraftingRoot)), host);
    });
    expect(host.querySelector("h6")?.textContent?.trim()).toBe(firstAug);

    // Simulate script grafting/installing the currently selected augmentation
    Player.augmentations.push({ name: firstAug, level: 1 });
    act(() => {
      GameCycleEvents.emit();
    });

    // Must advance selection heading to an available augmentation (not keep stale owned aug selected)
    expect(host.querySelector("h6")?.textContent?.trim()).toBe(secondAug);
    const graftButton = Array.from(host.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("Graft Augmentation"),
    );
    expect(graftButton).toBeDefined();

    // Now own all remaining graftable augs and emit cycle — must cleanly show empty state without crashing
    for (const augName of getGraftingAvailableAugs()) {
      Player.augmentations.push({ name: augName, level: 1 });
    }
    expect(() => {
      act(() => {
        GameCycleEvents.emit();
      });
    }).not.toThrow();
    expect(host.textContent).toContain("All augmentations owned");
  });

  test("Q7-12: Closed SleeveAugmentationsModal and SleeveElem do not poll at 150ms or scan findPurchasableAugs", () => {
    jest.useFakeTimers();
    const sleeve = new Sleeve();
    sleeve.shock = 0;
    sleeve.stopWork();
    const findSpy = jest.spyOn(sleeve, "findPurchasableAugs");
    const setIntervalSpy = jest.spyOn(window, "setInterval");

    // 1. Standalone closed modal must not start a 150ms interval or scan purchasable augs
    act(() => {
      ReactDOM.render(
        withTheme(React.createElement(SleeveAugmentationsModal, { open: false, onClose: () => {}, sleeve })),
        host,
      );
    });

    act(() => {
      jest.advanceTimersByTime(1500);
    });

    expect(setIntervalSpy).not.toHaveBeenCalled();
    expect(findSpy).not.toHaveBeenCalled();

    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });

    // 2. SleeveElem with closed modals must not run background 150ms polling or scan purchasable augs
    setIntervalSpy.mockClear();
    findSpy.mockClear();

    act(() => {
      ReactDOM.render(withTheme(React.createElement(SleeveElem, { i: 0, sleeve, rerender: () => {} })), host);
    });

    act(() => {
      jest.advanceTimersByTime(1500);
    });

    expect(setIntervalSpy).not.toHaveBeenCalled();
    expect(findSpy).not.toHaveBeenCalled();

    // 3. Opening "Manage Augmentations" mounts the modal cleanly and scans purchasable augs
    const manageBtn = Array.from(host.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Manage Augmentations"),
    );
    expect(manageBtn).toBeDefined();
    expect(manageBtn?.disabled).toBe(false);

    act(() => {
      manageBtn?.click();
    });
    expect(findSpy.mock.calls.length).toBeGreaterThanOrEqual(1);
  });

  test("Q7-13a: BetInput clamping over maxBet keeps Blackjack Start button enabled and clears prior error helper text", () => {
    act(() => {
      ReactDOM.render(withTheme(React.createElement(Blackjack)), host);
    });

    const input = host.querySelector<HTMLInputElement>("input[type='number']");
    const getStartButton = (): HTMLButtonElement | undefined =>
      Array.from(host.querySelectorAll("button")).find((b) => b.textContent?.trim() === "Start");

    expect(input).not.toBeNull();
    if (!input) throw new Error("Expected wager input");
    expect(getStartButton()?.disabled).toBe(false);

    // First enter an invalid bet (-5) to set error helper text & disable Start
    act(() => {
      setNativeInputValue(input, "-5");
    });
    expect(getStartButton()?.disabled).toBe(true);
    expect(host.textContent).toContain("Must bet a positive amount");

    // Now type a huge number (> 100e6 maxBet) — should clamp to 100000000, re-enable Start, and clear error text
    act(() => {
      setNativeInputValue(input, "999999999");
    });
    expect(input.value).toBe("100000000");
    expect(getStartButton()?.disabled).toBe(false);
    expect(host.textContent).not.toContain("Must bet a positive amount");
  });

  test("Q7-13b: SlotMachine has zero 20Hz idle interval churn and cleans up mid-spin timeout on unmount", () => {
    jest.useFakeTimers();
    jest.spyOn(CasinoUtils, "trusted").mockImplementation((fn) => () => fn());
    const setIntervalSpy = jest.spyOn(window, "setInterval");
    const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});

    act(() => {
      ReactDOM.render(withTheme(React.createElement(SlotMachine)), host);
    });

    // Sitting idle for 1 second must not run or recreate any 50ms animation intervals
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(setIntervalSpy).not.toHaveBeenCalled();

    // $0 wager must not start a spin or drain/mutate state
    const input = host.querySelector<HTMLInputElement>("input[type='number']");
    const spinBtn = Array.from(host.querySelectorAll("button")).find((b) => b.textContent?.trim() === "Spin!");
    expect(input).not.toBeNull();
    if (!input) throw new Error("Expected slot wager input");
    expect(spinBtn).toBeDefined();

    act(() => {
      setNativeInputValue(input, "0");
    });
    const moneyBeforeZeroBet = Player.money;
    act(() => {
      spinBtn?.click();
    });
    expect(Player.money).toBe(moneyBeforeZeroBet);
    expect(setIntervalSpy).not.toHaveBeenCalled();

    // Valid spin starts animation; unmounting mid-spin clears timeout without React unmounted warnings
    act(() => {
      setNativeInputValue(input, "1000");
    });
    act(() => {
      spinBtn?.click();
    });
    expect(Player.money).toBe(moneyBeforeZeroBet - 1000);

    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    act(() => {
      jest.advanceTimersByTime(5000);
    });

    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });

  test("Q7-13c: Roulette has zero idle interval churn, blocks $0 bets, and clears pending payout timeout on unmount", () => {
    jest.useFakeTimers();
    jest.spyOn(CasinoUtils, "trusted").mockImplementation((fn) => () => fn());
    const setIntervalSpy = jest.spyOn(window, "setInterval");
    const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});

    Player.money = 1_000_000;

    act(() => {
      ReactDOM.render(withTheme(React.createElement(Roulette)), host);
    });

    // Idle roulette must not spin a 50ms interval
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(setIntervalSpy).not.toHaveBeenCalled();

    const input = host.querySelector<HTMLInputElement>("input[type='number']");
    const redBtn = Array.from(host.querySelectorAll("button")).find((b) => b.textContent?.trim() === "Red");
    expect(input).not.toBeNull();
    if (!input) throw new Error("Expected roulette wager input");
    expect(redBtn).toBeDefined();

    // $0 bet must not start a spin
    act(() => {
      setNativeInputValue(input, "0");
    });
    act(() => {
      redBtn?.click();
    });
    expect(setIntervalSpy).not.toHaveBeenCalled();

    // Start valid bet, then unmount BEFORE the 1600ms payout fires
    act(() => {
      setNativeInputValue(input, "5000");
    });
    act(() => {
      redBtn?.click();
    });

    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });

    // Advance past 1600ms — orphaned timeout must NOT mutate Player.money or log React unmounted warnings
    act(() => {
      jest.advanceTimersByTime(3000);
    });
    expect(Player.money).toBe(1_000_000);
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });

  test("Q7-13d: CoinFlip blocks $0 bets and clears playLock timeout on unmount", () => {
    jest.useFakeTimers();
    jest.spyOn(CasinoUtils, "trusted").mockImplementation((fn) => () => fn());
    const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});

    Player.money = 100_000;

    act(() => {
      ReactDOM.render(withTheme(React.createElement(CoinFlip)), host);
    });

    const input = host.querySelector<HTMLInputElement>("input[type='number']");
    const headBtn = Array.from(host.querySelectorAll("button")).find((b) => b.textContent?.trim() === "Head!");
    expect(input).not.toBeNull();
    if (!input) throw new Error("Expected coinflip wager input");
    expect(headBtn).toBeDefined();

    // $0 wager must not play or lock
    act(() => {
      setNativeInputValue(input, "0");
    });
    act(() => {
      headBtn?.click();
    });
    expect(headBtn?.disabled).toBe(false);

    // Valid wager locks button briefly, and unmounting within 250ms clears timer cleanly
    act(() => {
      setNativeInputValue(input, "1000");
    });
    act(() => {
      headBtn?.click();
    });
    expect(headBtn?.disabled).toBe(true);

    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });
});
