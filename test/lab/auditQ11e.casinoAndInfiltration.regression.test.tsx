import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { LocationName } from "@enums";
import { Player } from "@player";
import { TTheme } from "../../src/Themes/ui/Theme";
import { Blackjack } from "../../src/Casino/Blackjack";
import { Card, Suit } from "../../src/Casino/CardDeck/Card";
import { Deck } from "../../src/Casino/CardDeck/Deck";
import { WHRNG } from "../../src/Casino/RNG";
import { Roulette } from "../../src/Casino/Roulette";
import { SlotMachine } from "../../src/Casino/SlotMachine";
import * as CasinoUtils from "../../src/Casino/utils";
import { Infiltration } from "../../src/Infiltration/Infiltration";
import type { KeyboardLikeEvent } from "../../src/Infiltration/InfiltrationStage";
import { BackwardModel } from "../../src/Infiltration/model/BackwardModel";
import { BribeModel } from "../../src/Infiltration/model/BribeModel";
import { CheatCodeModel } from "../../src/Infiltration/model/CheatCodeModel";
import {
  downArrowSymbol,
  getArrow,
  leftArrowSymbol,
  rightArrowSymbol,
  upArrowSymbol,
} from "../../src/Infiltration/utils";
import { Locations } from "../../src/Locations/Locations";
import { PlayerEvents, PlayerEventType } from "../../src/PersonObjects/Player/PlayerEvents";
import { getSaveData, loadGame } from "../../src/SaveObject";
import { Settings } from "../../src/Settings/Settings";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function withTheme(node: React.ReactElement): React.ReactElement {
  return <TTheme>{node}</TTheme>;
}

function setNativeInputValue(input: HTMLInputElement, value: string): void {
  const descriptor = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value");
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function makeKeyEvent(
  key: string,
  mods: Partial<Pick<KeyboardLikeEvent, "altKey" | "ctrlKey" | "metaKey" | "shiftKey">> = {},
): KeyboardLikeEvent {
  return {
    key,
    altKey: mods.altKey ?? false,
    ctrlKey: mods.ctrlKey ?? false,
    metaKey: mods.metaKey ?? false,
    shiftKey: mods.shiftKey ?? false,
    preventDefault: () => {},
  };
}

describe("Audit Wave Q11-E — Casino & Infiltration Deep Fixes (CA-1..CA-3, IN-1..IN-2)", () => {
  let host: HTMLDivElement;
  let savedSuppressLoadPopups = false;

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
    savedSuppressLoadPopups = Settings.SuppressLoadPopups;
    Settings.SuppressLoadPopups = true;
    Player.money = 1e12;
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    Player.infiltration?.cleanup();
    Player.infiltration = null;
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    Settings.SuppressLoadPopups = savedSuppressLoadPopups;
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test("CA-1: WHRNG avoids zero/negative degeneracy and Roulette cheat re-roll terminates deterministically on degenerate RNG", () => {
    // 1. WHRNG(0) and WHRNG(30_000_000) must not emit constant 0
    for (const zeroSeed of [0, 30_000_000, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      const rng = new WHRNG(zeroSeed);
      const samples = [rng.random(), rng.random(), rng.random(), rng.random(), rng.random()];
      for (const s of samples) {
        expect(Number.isFinite(s)).toBe(true);
        expect(s).toBeGreaterThanOrEqual(0);
        expect(s).toBeLessThan(1);
      }
      expect(samples.some((s) => s > 0)).toBe(true);
    }

    // 2. Negative seed must produce non-negative [0, 1) values
    const negRng = new WHRNG(-5000);
    for (let i = 0; i < 10; i++) {
      const val = negRng.random();
      expect(val).toBeGreaterThanOrEqual(0);
      expect(val).toBeLessThan(1);
    }

    // 3. Valid positive seed keeps exact initial state
    const validRng = new WHRNG(1_234_567);
    expect(validRng.s1).toBe((1_234_567 / 1000) % 30000);
    expect(validRng.s2).toBe(validRng.s1);
    expect(validRng.s3).toBe(validRng.s1);

    // 4. Roulette cheat re-roll loop must terminate on degenerate RNG without hanging infinitely
    jest.useFakeTimers();
    jest.spyOn(CasinoUtils, "trusted").mockImplementation((fn) => () => fn());
    jest.spyOn(Math, "random").mockReturnValue(0.95); // Always triggers cheat re-roll (> 0.9)
    let rngCalls = 0;
    jest.spyOn(WHRNG.prototype, "random").mockImplementation(() => {
      rngCalls++;
      if (rngCalls > 150) {
        throw new Error("Roulette cheat loop exceeded 100 attempts (infinite loop)");
      }
      return 0; // Degenerate RNG always returning 0
    });

    const startMoney = Player.money;
    act(() => {
      ReactDOM.render(withTheme(<Roulette />), host);
    });

    const zeroBtn = Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find(
      (b) => b.textContent?.trim() === "0",
    );
    if (!zeroBtn) throw new Error("Expected Roulette '0' button");

    act(() => {
      zeroBtn.click();
    });
    expect(() => {
      act(() => {
        jest.advanceTimersByTime(1600);
      });
    }).not.toThrow();

    expect(rngCalls).toBeLessThanOrEqual(101);
    expect(Player.money).toBe(startMoney - 1000);
    expect(host.textContent).toContain("1R");
    expect(host.textContent).toContain("lost");
  });

  test("CA-2: Blackjack blocks synchronous double-start and double-stay/double-payout re-entry", () => {
    const bjRef = React.createRef<Blackjack>();
    const BlackjackComponent = Blackjack as unknown as React.ComponentType<React.RefAttributes<Blackjack>>;
    act(() => {
      ReactDOM.render(withTheme(<BlackjackComponent ref={bjRef} />), host);
    });
    const bj = bjRef.current;
    if (!bj) throw new Error("Expected Blackjack instance");

    // Deterministic cards: Round 1 => Player 10+9=19, Dealer 10+8=18 (Player wins on Stay)
    // Round 2 => Player A+K=21 (Immediate Blackjack), Dealer 10+8=18
    const cardQueue = [
      new Card(10, Suit.Spades),
      new Card(9, Suit.Hearts),
      new Card(10, Suit.Clubs),
      new Card(8, Suit.Diamonds),
      new Card(1, Suit.Spades),
      new Card(13, Suit.Hearts),
      new Card(10, Suit.Diamonds),
      new Card(8, Suit.Clubs),
    ];
    jest.spyOn(Deck.prototype, "safeDrawCard").mockImplementation(() => {
      const next = cardQueue.shift();
      if (!next) throw new Error("Ran out of mock cards");
      return next;
    });

    const moneyStart = Player.money;

    // 1. Synchronous double-start before React commits must charge wager ONLY ONCE
    act(() => {
      bj.startGame();
      bj.startGame();
    });
    expect(Player.money).toBe(moneyStart - 1e6);

    // 2. Synchronous double-stay before React commits must pay out ONLY ONCE
    const trustedClick = { isTrusted: true } as React.MouseEvent;
    act(() => {
      bj.playerStay(trustedClick);
      bj.playerStay(trustedClick);
    });
    expect(Player.money).toBe(moneyStart + 1e6);
    expect(bj.state.gains).toBe(1e6);

    // 3. Immediate Blackjack deal settles cleanly and resets roundActive so future rounds still work
    act(() => {
      bj.startGame();
    });
    expect(Player.money).toBe(moneyStart + 2.5e6);
    expect(bj.state.gameInProgress).toBe(false);
    expect(bj.state.gains).toBe(2.5e6);
  });

  test("CA-3: SlotMachine prevents rapid double-charge, resolves locks===index without soft-lock, and pays all paylines in one win() call", () => {
    jest.useFakeTimers();
    jest.spyOn(CasinoUtils, "trusted").mockImplementation((fn) => () => fn());
    const dialogSpy = jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});

    // 1. Rapid double-click on Spin! before React re-renders must charge wager ONLY ONCE
    // Lock delay = 0.3375 * 2000 + 1000 = 1675ms => 33 reel ticks (1650ms) wrap index back to [0,0,0,0,0],
    // then 5 lock rolls return 0 => locks = [0,0,0,0,0] === index!
    // At index [0,0,0,0,0], 3 paylines win: 5x '?' (150x) + 5x 'D' (30x) + 5x 'C' (20x) = 200x total!
    const rngSequence = [0.3375, 0, 0, 0, 0, 0];
    let rngIdx = 0;
    jest.spyOn(WHRNG.prototype, "random").mockImplementation(() => rngSequence[rngIdx++] ?? 0);

    // Place casino winnings right below $10B cap so payline 1 ($150M) crosses $10B while paylines 2+3 ($30M+$20M) would be forfeited if split
    Player.moneySourceA.casino = 9.95e9;
    const startMoney = Player.money;

    act(() => {
      ReactDOM.render(withTheme(<SlotMachine />), host);
    });

    const input = host.querySelector<HTMLInputElement>("input[type='number']");
    const getSpinBtn = (): HTMLButtonElement => {
      const btn = Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find(
        (b) => b.textContent?.trim() === "Spin!",
      );
      if (!btn) throw new Error("Expected Spin! button");
      return btn;
    };
    if (!input) throw new Error("Expected slot wager input");

    // Set max bet ($1,000,000)
    act(() => {
      setNativeInputValue(input, "1000000");
    });

    // Double-click Spin! synchronously in same act() before disabled prop re-renders
    const spinBtn = getSpinBtn();
    act(() => {
      spinBtn.click();
      spinBtn.click();
    });
    // Must only deduct $1,000,000 ONCE (not $2,000,000)
    expect(Player.money).toBe(startMoney - 1e6);

    // Step 33 x 50ms ticks (1650ms) so React commits index wrapping all the way back to [0,0,0,0,0]
    for (let tick = 0; tick < 33; tick++) {
      act(() => {
        jest.advanceTimersByTime(50);
      });
    }
    // Advance 25ms to 1675ms so lock() fires and React commits locks = [0,0,0,0,0] === index
    act(() => {
      jest.advanceTimersByTime(25);
    });
    // Next 50ms tick runs step() with index === locks === [0,0,0,0,0] (stoppedOne === false soft-lock trigger)
    act(() => {
      jest.advanceTimersByTime(50);
    });

    // Must NOT soft-lock: Spin! button re-enabled and full 200x ($200M) paid in ONE win() call with 0 cheater dialogs
    expect(getSpinBtn().disabled).toBe(false);
    expect(Player.money).toBe(startMoney - 1e6 + 200e6);
    const cheaterDialogs = dialogSpy.mock.calls.filter((call) => String(call[0]).includes("cheater"));
    expect(cheaterDialogs).toHaveLength(0);
  });

  test("IN-1: Infiltration cleans up PlayerEvents subscriptions and timers on initInfiltration, prestige, loadGame, and setTimeSequence completion", async () => {
    const dialogSpy = jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    const loc = Locations[LocationName.Sector12JoesGuns];
    if (!loc) throw new Error("Expected Joe's Guns location");

    // Prepare a valid save BEFORE activating fake timers (getSaveData/loadGame use async compression)
    const saveData = await getSaveData(false);

    // 1. loadGame mid-infiltration cleans up abandoned infiltration's subscription & stage timer
    Player.initInfiltration(loc);
    const preLoadInfil = Player.infiltration;
    if (!preLoadInfil) throw new Error("Expected pre-load infiltration");
    const preLoadFailSpy = jest.spyOn(preLoadInfil, "onFailure");
    preLoadInfil.setStageTime(preLoadInfil.stage, 50);

    const loaded = await loadGame(saveData);
    expect(loaded).toBe(true);

    // Emitting Hospitalized must NOT trigger the abandoned pre-load infiltration's listener
    dialogSpy.mockClear();
    PlayerEvents.emit(PlayerEventType.Hospitalized);
    const infilCancelDialogs = dialogSpy.mock.calls.filter((call) =>
      String(call[0]).includes("Infiltration was cancelled"),
    );
    expect(infilCancelDialogs).toHaveLength(0);

    // Wait past the 50ms stage timer to ensure abandoned timer never fires onFailure on loaded player
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(preLoadFailSpy).not.toHaveBeenCalled();

    // Now test initInfiltration replacement, prestige, and setTimeSequence deterministically under fake timers
    jest.useFakeTimers();

    // 2. Calling initInfiltration twice cleans up the first infiltration
    Player.initInfiltration(loc);
    const first = Player.infiltration;
    if (!first) throw new Error("Expected first infiltration");
    const firstFailSpy = jest.spyOn(first, "onFailure");
    first.setStageTime(first.stage, 5000);

    Player.initInfiltration(loc);
    const second = Player.infiltration;
    if (!second) throw new Error("Expected second infiltration");

    dialogSpy.mockClear();
    PlayerEvents.emit(PlayerEventType.Hospitalized);
    const cancelCalls = dialogSpy.mock.calls.filter((call) => String(call[0]).includes("Infiltration was cancelled"));
    expect(cancelCalls).toHaveLength(1);

    jest.advanceTimersByTime(6000);
    expect(firstFailSpy).not.toHaveBeenCalled();

    // 3. prestigeAugmentation & prestigeSourceFile clean up active infiltration
    Player.initInfiltration(loc);
    const augInfil = Player.infiltration;
    if (!augInfil) throw new Error("Expected aug infiltration");
    const augFailSpy = jest.spyOn(augInfil, "onFailure");
    augInfil.setStageTime(augInfil.stage, 3000);
    Player.prestigeAugmentation();
    expect(Player.infiltration).toBeNull();
    dialogSpy.mockClear();
    PlayerEvents.emit(PlayerEventType.Hospitalized);
    expect(dialogSpy.mock.calls.filter((c) => String(c[0]).includes("Infiltration was cancelled"))).toHaveLength(0);
    jest.advanceTimersByTime(4000);
    expect(augFailSpy).not.toHaveBeenCalled();

    Player.initInfiltration(loc);
    const sfInfil = Player.infiltration;
    if (!sfInfil) throw new Error("Expected SF infiltration");
    const sfFailSpy = jest.spyOn(sfInfil, "onFailure");
    sfInfil.setStageTime(sfInfil.stage, 3000);
    Player.prestigeSourceFile();
    expect(Player.infiltration).toBeNull();
    jest.advanceTimersByTime(4000);
    expect(sfFailSpy).not.toHaveBeenCalled();

    // 4. setTimeSequence clears timeoutIds after final callback (fixes i >= durations.length off-by-one)
    const seqInfil = new Infiltration(loc);
    const seqHits: number[] = [];
    seqInfil.setTimeSequence(seqInfil.stage, [100, 100], (idx) => seqHits.push(idx));
    jest.advanceTimersByTime(250);
    expect(seqHits).toEqual([0, 1]);
    expect(seqInfil.timeoutIds).toHaveLength(0);
    seqInfil.cleanup();
  });

  test("IN-2: BackwardModel, CheatCodeModel, BribeModel, and getArrow handle CapsLock, modifier keys, and uppercase WASD cleanly", () => {
    const loc = Locations[LocationName.Sector12JoesGuns];
    if (!loc) throw new Error("Expected Joe's Guns location");
    const infil = new Infiltration(loc);
    const failSpy = jest.spyOn(infil, "onFailure").mockImplementation(() => {});
    const successSpy = jest.spyOn(infil, "onSuccess").mockImplementation(() => {});

    try {
      // 1. BackwardModel ignores CapsLock, Meta, Shift, Tab, Escape, Backspace, Ctrl/Alt/Meta combos
      const backward = new BackwardModel(infil);
      backward.answer = "CAT";
      for (const evt of [
        makeKeyEvent("CapsLock"),
        makeKeyEvent("Meta"),
        makeKeyEvent("Shift", { shiftKey: false }),
        makeKeyEvent("Tab"),
        makeKeyEvent("Escape"),
        makeKeyEvent("Backspace"),
        makeKeyEvent("a", { ctrlKey: true }),
        makeKeyEvent("a", { altKey: true }),
        makeKeyEvent("a", { metaKey: true }),
      ]) {
        backward.onKey(evt);
      }
      expect(failSpy).not.toHaveBeenCalled();
      expect(backward.guess).toBe("");

      backward.onKey(makeKeyEvent("c"));
      backward.onKey(makeKeyEvent("A"));
      backward.onKey(makeKeyEvent("t"));
      expect(successSpy).toHaveBeenCalledTimes(1);

      // Wrong printable single character still fails
      const backwardFail = new BackwardModel(infil);
      backwardFail.answer = "CAT";
      backwardFail.onKey(makeKeyEvent("x"));
      expect(failSpy).toHaveBeenCalledTimes(1);

      // 2. getArrow handles uppercase WASD and HJKL under CapsLock
      expect(getArrow(makeKeyEvent("W"))).toBe(upArrowSymbol);
      expect(getArrow(makeKeyEvent("A"))).toBe(leftArrowSymbol);
      expect(getArrow(makeKeyEvent("S"))).toBe(downArrowSymbol);
      expect(getArrow(makeKeyEvent("D"))).toBe(rightArrowSymbol);
      expect(getArrow(makeKeyEvent("K"))).toBe(upArrowSymbol);
      expect(getArrow(makeKeyEvent("H"))).toBe(leftArrowSymbol);
      expect(getArrow(makeKeyEvent("J"))).toBe(downArrowSymbol);
      expect(getArrow(makeKeyEvent("L"))).toBe(rightArrowSymbol);
      expect(getArrow(makeKeyEvent("ArrowUp"))).toBe(upArrowSymbol);

      // 3. BribeModel handles uppercase WASD navigation cleanly
      const bribe = new BribeModel(infil);
      bribe.index = 0;
      bribe.onKey(makeKeyEvent("W"));
      expect(bribe.index).toBe(1);
      bribe.onKey(makeKeyEvent("D"));
      expect(bribe.index).toBe(2);
      bribe.onKey(makeKeyEvent("S"));
      expect(bribe.index).toBe(1);
      bribe.onKey(makeKeyEvent("A"));
      expect(bribe.index).toBe(0);

      // 4. CheatCodeModel ignores CapsLock/modifier keys, accepts uppercase WASD, and fails on wrong non-modifier keys
      failSpy.mockClear();
      successSpy.mockClear();
      const cheat = new CheatCodeModel(infil);
      cheat.code = [upArrowSymbol, leftArrowSymbol];
      for (const evt of [
        makeKeyEvent("CapsLock"),
        makeKeyEvent("Shift"),
        makeKeyEvent("Control"),
        makeKeyEvent("Alt"),
        makeKeyEvent("Meta"),
        makeKeyEvent("w", { ctrlKey: true }),
      ]) {
        cheat.onKey(evt);
      }
      expect(failSpy).not.toHaveBeenCalled();
      expect(cheat.index).toBe(0);

      cheat.onKey(makeKeyEvent("W"));
      expect(cheat.index).toBe(1);
      cheat.onKey(makeKeyEvent("A"));
      expect(successSpy).toHaveBeenCalledTimes(1);

      const cheatFail = new CheatCodeModel(infil);
      cheatFail.code = [upArrowSymbol];
      cheatFail.onKey(makeKeyEvent("x"));
      expect(failSpy).toHaveBeenCalledTimes(1);
    } finally {
      infil.cleanup();
    }
  });
});
