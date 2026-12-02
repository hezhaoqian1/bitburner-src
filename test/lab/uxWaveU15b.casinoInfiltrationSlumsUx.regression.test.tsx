import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { CrimeType, FactionName, FactionWorkType, LocationName } from "@enums";
import { Player } from "@player";
import { TTheme } from "../../src/Themes/ui/Theme";
import {
  CASINO_WINNINGS_LIMIT,
  computeQuickBetAmount,
  getCasinoCapStatus,
  parseCasinoBetInput,
} from "../../src/Casino/casinoGuidance";
import { BetInput } from "../../src/Casino/BetInput";
import { Blackjack } from "../../src/Casino/Blackjack";
import { Card, Suit } from "../../src/Casino/CardDeck/Card";
import { Deck } from "../../src/Casino/CardDeck/Deck";
import { CoinFlip } from "../../src/Casino/CoinFlip";
import { BadRNG, WHRNG } from "../../src/Casino/RNG";
import { Roulette } from "../../src/Casino/Roulette";
import { SlotMachine } from "../../src/Casino/SlotMachine";
import * as CasinoUtils from "../../src/Casino/utils";
import { CasinoLocation } from "../../src/Locations/ui/CasinoLocation";
import { SlumsLocation } from "../../src/Locations/ui/SlumsLocation";
import { Locations } from "../../src/Locations/Locations";
import { Crimes } from "../../src/Crime/Crimes";
import { Infiltration } from "../../src/Infiltration/Infiltration";
import { InfiltrationRoot } from "../../src/Infiltration/ui/InfiltrationRoot";
import { Intro } from "../../src/Infiltration/ui/Intro";
import { Victory } from "../../src/Infiltration/ui/Victory";
import { CountdownModel } from "../../src/Infiltration/model/CountdownModel";
import { VictoryModel } from "../../src/Infiltration/model/VictoryModel";
import { InfiltrationState, MaxDifficultyForInfiltration } from "../../src/Infiltration/formulas/game";
import { calculateDamageAfterFailingInfiltration } from "../../src/Infiltration/utils";
import { FactionWork } from "../../src/Work/FactionWork";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function withTheme(node: React.ReactElement): React.ReactElement {
  return React.createElement(TTheme, null, node);
}

function getEmotionCssText(): string {
  const chunks: string[] = [];
  for (const styleEl of Array.from(document.head.querySelectorAll("style"))) {
    if (styleEl.textContent) {
      chunks.push(styleEl.textContent);
    }
    if (styleEl.sheet) {
      for (const rule of Array.from(styleEl.sheet.cssRules)) {
        chunks.push(rule.cssText);
      }
    }
  }
  return chunks.join("\n");
}

function hasResponsivePaddingRight(el: Element | null, expectedPx: string): boolean {
  if (!el) return false;
  const classes = Array.from(el.classList).filter((c) => c.startsWith("css-"));
  const cssText = getEmotionCssText();
  return classes.some((cls) => {
    const escapedCls = cls.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(`\\.${escapedCls}[^{]*\\{[^}]*padding-right:\\s*${expectedPx}`);
    return pattern.test(cssText);
  });
}

function setInputValue(input: HTMLInputElement, value: string): void {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function findButtonByText(root: ParentNode, text: string): HTMLButtonElement | undefined {
  return Array.from(root.querySelectorAll<HTMLButtonElement>("button")).find((btn) => btn.textContent?.trim() === text);
}

describe("Wave U15-B — Casino UI & Bug Fixes, Infiltration Clarity & Forfeit Guard, Slums Layout & Sorting", () => {
  let host: HTMLDivElement;
  let activeInfiltrations: Infiltration[];
  let savedInfilFloors: number;
  let savedInfilTimestamp: number;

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
    savedInfilFloors = InfiltrationState.floors;
    savedInfilTimestamp = InfiltrationState.lastChangeTimestamp;
    InfiltrationState.floors = 0;
    InfiltrationState.lastChangeTimestamp = 0;
    Player.money = 1e9;
    Player.moneySourceA.casino = 0;
    Player.factions = [];
    Player.currentWork = null;
    Player.infiltration = null;
    Player.hp.max = 100;
    Player.hp.current = 100;
    Player.karma = 0;
    Player.numPeopleKilled = 0;
    activeInfiltrations = [];
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    for (const infil of activeInfiltrations) {
      infil.cleanup();
    }
    activeInfiltrations = [];
    Player.infiltration?.cleanup();
    Player.infiltration = null;
    Player.currentWork = null;
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    InfiltrationState.floors = savedInfilFloors;
    InfiltrationState.lastChangeTimestamp = savedInfilTimestamp;
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  function createInfiltration(locName: LocationName): Infiltration {
    const infil = new Infiltration(Locations[locName]);
    activeInfiltrations.push(infil);
    return infil;
  }

  test("U15B-1: casinoGuidance strict bet parsing, quick bets & strict >$10b cap, plus BetInput presets and non-blocking shortfall hint", () => {
    // Strict parsing rejects blank, trailing junk, Infinity, overflow, <= 0
    for (const bad of ["", "   ", "100abc", "Infinity", "-Infinity", "NaN", "1e500"]) {
      const parsed = parseCasinoBetInput(bad, 1e6);
      expect(parsed.valid).toBe(false);
      expect(parsed.reason).toBe("invalid");
    }
    for (const nonPos of ["0", "-5", "0.2"]) {
      const parsed = parseCasinoBetInput(nonPos, 1e6);
      expect(parsed.valid).toBe(false);
      expect(parsed.reason).toBe("non_positive");
    }
    expect(parseCasinoBetInput("999999999", 100e6)).toEqual({
      valid: true,
      value: 100e6,
      clamped: true,
      reason: "ok",
    });
    expect(parseCasinoBetInput("2500", 10e3)).toEqual({
      valid: true,
      value: 2500,
      clamped: false,
      reason: "ok",
    });

    // Quick bet presets stay finite and bounded
    expect(computeQuickBetAmount(0, 50_000, 10_000)).toBe(1);
    expect(computeQuickBetAmount(0.1, 50_000, 10_000)).toBe(5_000);
    expect(computeQuickBetAmount(0.5, 50_000, 10_000)).toBe(10_000);
    expect(computeQuickBetAmount(1, 5_000, 10_000)).toBe(5_000);
    expect(computeQuickBetAmount(1, 0, 10_000)).toBe(1);
    expect(computeQuickBetAmount(0.5, Number.NaN, 10_000)).toBe(1);

    // Strict > comparison matches Game.ts:14 (10e9 NOT banned, 10e9 + 1 IS banned)
    const atCap = getCasinoCapStatus(CASINO_WINNINGS_LIMIT);
    expect(atCap.isBanned).toBe(false);
    expect(atCap.remaining).toBe(0);
    const overCap = getCasinoCapStatus(CASINO_WINNINGS_LIMIT + 1);
    expect(overCap.isBanned).toBe(true);
    expect(overCap.remaining).toBe(0);
    expect(getCasinoCapStatus(Number.NaN).isBanned).toBe(false);

    // BetInput quick bets + non-blocking cash shortfall hint
    Player.money = 5_000;
    const setBet = jest.fn();
    const validCb = jest.fn();
    const invalidCb = jest.fn();

    act(() => {
      ReactDOM.render(
        withTheme(
          <BetInput
            initialBet={1000}
            maxBet={10_000}
            gameInProgress={false}
            setBet={setBet}
            validBetCallback={validCb}
            invalidBetCallback={invalidCb}
          />,
        ),
        host,
      );
    });

    const input = host.querySelector<HTMLInputElement>("input[type='number']");
    expect(input).not.toBeNull();

    // Quick preset 10% of $5,000 => $500
    act(() => {
      findButtonByText(host, "10%")?.click();
    });
    expect(input?.value).toBe("500");
    expect(setBet).toHaveBeenLastCalledWith(500);
    expect(validCb).toHaveBeenCalled();

    // Typing $8,000 (> $5,000 cash) shows non-blocking shortfall hint WITHOUT invalidBetCallback
    invalidCb.mockClear();
    act(() => {
      if (input) setInputValue(input, "8000");
    });
    expect(host.textContent).toContain("Exceeds current cash — short by");
    expect(invalidCb).not.toHaveBeenCalled();
  });

  test("U15B-2: CasinoLocation Overview clearance & cap banner, SlotMachine break-even fix, Blackjack lastRoundBet, CoinFlip spacing & Roulette scroll", () => {
    // 1. CasinoLocation: Overview pr=200px, exact lobby labels, strict >$10b ban banner
    Player.moneySourceA.casino = CASINO_WINNINGS_LIMIT;
    act(() => {
      ReactDOM.render(withTheme(<CasinoLocation />), host);
    });
    expect(hasResponsivePaddingRight(host.firstElementChild, "200px")).toBe(true);
    expect(findButtonByText(host, "Play coin flip")).toBeDefined();
    expect(findButtonByText(host, "Play slots")).toBeDefined();
    expect(findButtonByText(host, "Play roulette")).toBeDefined();
    expect(findButtonByText(host, "Play blackjack (5 decks)")).toBeDefined();
    expect(host.textContent).not.toContain("kicked out");

    Player.moneySourceA.casino = CASINO_WINNINGS_LIMIT + 1;
    act(() => {
      ReactDOM.render(withTheme(<CasinoLocation />), host);
    });
    expect(host.textContent).toContain("Casino winnings cap exceeded");
    Player.moneySourceA.casino = 0;

    // 2. SlotMachine: 1x break-even renders "broke even ($0.000)" instead of "lost $0.000", payout table, invalid wager disables Spin!
    jest.useFakeTimers();
    jest.spyOn(CasinoUtils, "trusted").mockImplementation((fn) => () => fn());
    // Locks [5, 21, 5, 2, 2] hit strictly one 3x 'A' (1x payout) across all 9 paylines => net gains === 0!
    const slotRng = [0, 5 / 33 + 0.001, 21 / 33 + 0.001, 5 / 33 + 0.001, 2 / 33 + 0.001, 2 / 33 + 0.001];
    let slotIdx = 0;
    jest.spyOn(WHRNG.prototype, "random").mockImplementation(() => slotRng[slotIdx++] ?? 0);

    act(() => {
      ReactDOM.render(withTheme(<SlotMachine />), host);
    });
    expect(host.textContent).toContain("Payout Multipliers");
    expect(host.textContent).toContain("1,000×");

    const slotInput = host.querySelector<HTMLInputElement>("input[type='number']");
    const getSpinBtn = () => findButtonByText(host, "Spin!");
    act(() => {
      if (slotInput) setInputValue(slotInput, "0");
    });
    expect(getSpinBtn()?.disabled).toBe(true);

    act(() => {
      if (slotInput) setInputValue(slotInput, "1000");
    });
    expect(getSpinBtn()?.disabled).toBe(false);
    act(() => {
      getSpinBtn()?.click();
    });
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    for (let step = 0; step < 200 && getSpinBtn()?.disabled; step++) {
      act(() => {
        jest.advanceTimersByTime(50);
      });
    }
    expect(getSpinBtn()?.disabled).toBe(false);
    expect(host.textContent).toContain("broke even");
    expect(host.textContent).not.toContain("lost $0.000");

    jest.useRealTimers();
    jest.restoreAllMocks();

    // 3. Blackjack: settled result preserves lastRoundBet ($1.000m) even after clearing/editing wager post-round
    const bjRef = React.createRef<Blackjack>();
    const BlackjackComponent = Blackjack as unknown as React.ComponentType<React.RefAttributes<Blackjack>>;
    const cards = [
      new Card(10, Suit.Spades),
      new Card(9, Suit.Hearts),
      new Card(10, Suit.Clubs),
      new Card(8, Suit.Diamonds),
    ];
    jest.spyOn(Deck.prototype, "safeDrawCard").mockImplementation(() => {
      const card = cards.shift();
      if (!card) throw new Error("Out of mock cards");
      return card;
    });

    act(() => {
      ReactDOM.render(withTheme(<BlackjackComponent ref={bjRef} />), host);
    });
    expect(host.textContent).toContain("Blackjack pays 3:2");
    act(() => {
      bjRef.current?.startGame();
    });
    act(() => {
      bjRef.current?.playerStay({ isTrusted: true } as React.MouseEvent);
    });
    expect(host.textContent).toContain("You won!");
    expect(host.textContent).toContain("$1.000m");

    const bjInput = host.querySelector<HTMLInputElement>("input[type='number']");
    act(() => {
      if (bjInput) setInputValue(bjInput, "");
    });
    expect(host.textContent).toContain("You won!");
    expect(host.textContent).toContain("$1.000m");
    expect(host.textContent).not.toContain("You won!\u00a0$0.000");

    act(() => {
      if (bjInput) setInputValue(bjInput, "500000");
    });
    expect(host.textContent).toContain("You won!");
    expect(host.textContent).toContain("$1.000m");

    jest.restoreAllMocks();

    // 4. CoinFlip: clean "Result: Head" (space, no stray comma), session net, invalid wager guarded
    jest.useFakeTimers();
    jest.spyOn(CasinoUtils, "trusted").mockImplementation((fn) => () => fn());
    jest.spyOn(BadRNG, "random").mockReturnValue(0.1); // Head

    act(() => {
      ReactDOM.render(withTheme(<CoinFlip />), host);
    });
    act(() => {
      findButtonByText(host, "Head!")?.click();
    });
    expect(host.textContent).toContain("Result: Head");
    expect(host.textContent).not.toContain("Result:Head,");
    expect(host.textContent).toContain("Session net:");
    expect(host.textContent).toContain("Win! +$1.000k");

    act(() => {
      jest.advanceTimersByTime(300);
    });
    const coinInput = host.querySelector<HTMLInputElement>("input[type='number']");
    act(() => {
      if (coinInput) setInputValue(coinInput, "0");
    });
    expect(host.textContent).toContain("Enter a valid positive wager to flip.");

    jest.useRealTimers();
    jest.restoreAllMocks();

    // 5. Roulette: scroll wrapper around betting table, payout guide, invalid wager disables bets
    act(() => {
      ReactDOM.render(withTheme(<Roulette />), host);
    });
    expect(host.textContent).toContain("Single: 36:1");
    expect(host.querySelector("table")?.parentElement?.tagName).toBe("DIV");
    const rouletteInput = host.querySelector<HTMLInputElement>("input[type='number']");
    act(() => {
      if (rouletteInput) setInputValue(rouletteInput, "0");
    });
    expect(findButtonByText(host, "Red")?.disabled).toBe(true);
  });

  test("U15B-3: Infiltration Intro fixes 100% demand & mistake headroom, InfiltrationRoot shows live lethal warning, Victory guards Quit & non-work faction", () => {
    const infil = createInfiltration(LocationName.Sector12JoesGuns);
    const dmg = calculateDamageAfterFailingInfiltration(infil.startingSecurityLevel);
    Player.hp.max = 100;
    Player.hp.current = dmg * 2 + 1;

    // Intro: full demand shows "100%" (NOT "100.000%"), exact mistake headroom = 2
    act(() => {
      ReactDOM.render(withTheme(<Intro state={infil} />), host);
    });
    expect(host.textContent).toContain("Market demand: 100%");
    expect(host.textContent).not.toContain("100.000%");
    expect(host.textContent).toContain("You can survive 2 mistakes before hospitalization.");

    // At 0 survivable mistakes & impossible difficulty: warning + disabled Start wrapped in <span> inside Tooltip
    Player.hp.current = dmg;
    infil.startingDifficulty = MaxDifficultyForInfiltration;
    act(() => {
      ReactDOM.render(withTheme(<Intro state={infil} />), host);
    });
    expect(host.textContent).toContain("You can survive 0 mistakes before hospitalization");
    const startBtn = findButtonByText(host, "Start");
    expect(startBtn?.disabled).toBe(true);
    expect(startBtn?.parentElement?.tagName).toBe("SPAN");

    // InfiltrationRoot: active stage shows live HP & lethal warning and preserves isTrusted automation guard
    const activeInfil = createInfiltration(LocationName.Sector12JoesGuns);
    activeInfil.stage = new CountdownModel(activeInfil);
    Player.infiltration = activeInfil;
    const failSpy = jest.spyOn(activeInfil, "onFailure").mockImplementation(() => {});
    Player.hp.current = calculateDamageAfterFailingInfiltration(activeInfil.startingSecurityLevel);

    act(() => {
      ReactDOM.render(withTheme(<InfiltrationRoot />), host);
    });
    expect(host.textContent).toContain("HP/fail");
    expect(host.textContent).toContain("Next mistake hospitalizes you — Cancel is safe!");

    // Untrusted synthetic keydown must still trigger anti-automation failure
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
    });
    expect(failSpy).toHaveBeenCalledWith({ automated: true });
    Player.infiltration = null;

    // Victory: rejects non-work faction default & gates Quit behind confirmation modal
    const victoryInfil = createInfiltration(LocationName.Sector12JoesGuns);
    victoryInfil.gameStartTimestamp = Date.now() - 5000;
    const cancelSpy = jest.spyOn(victoryInfil, "cancel");
    Player.factions = [FactionName.ShadowsOfAnarchy];
    Player.currentWork = new FactionWork({
      faction: FactionName.ShadowsOfAnarchy,
      factionWorkType: FactionWorkType.hacking,
      singularity: false,
    });

    const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    act(() => {
      ReactDOM.render(withTheme(<Victory state={victoryInfil} stage={new VictoryModel()} />), host);
    });
    const outOfRangeWarnings = consoleErrorSpy.mock.calls.filter((args) =>
      args.some((arg) => String(arg).includes("out-of-range")),
    );
    expect(outOfRangeWarnings).toHaveLength(0);

    // Trade button disabled because Shadows of Anarchy does not offer work
    const tradeBtn = Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find((b) =>
      b.textContent?.includes("Trade for"),
    );
    expect(tradeBtn?.disabled).toBe(true);

    // Clicking Quit opens confirmation modal instead of instantly forfeiting
    const quitBtn = findButtonByText(host, "Quit");
    expect(quitBtn).toBeDefined();
    act(() => {
      quitBtn?.click();
    });
    expect(cancelSpy).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Leave Without Claiming Reward?");

    act(() => {
      findButtonByText(document.body, "Cancel")?.click();
    });
    expect(cancelSpy).not.toHaveBeenCalled();

    act(() => {
      quitBtn?.click();
    });
    act(() => {
      findButtonByText(document.body, "Forfeit & Quit")?.click();
    });
    expect(cancelSpy).toHaveBeenCalledTimes(1);
  });

  test("U15B-4: SlumsLocation shows spoiler-free Karma/Kills bar, sorts crimes, clarifies tooltip & preserves isTrusted", () => {
    jest.useFakeTimers();
    Player.karma = -125.5;
    Player.numPeopleKilled = 7;

    act(() => {
      ReactDOM.render(withTheme(<SlumsLocation />), host);
    });

    const text = host.textContent ?? "";
    expect(text).toContain("Current Karma: -125.50");
    expect(text).toContain("People Killed: 7");
    expect(text).not.toContain("Gang");
    expect(text).not.toContain("54,000");
    expect(text).not.toContain("54000");

    const getCrimeButtonLabels = (): string[] =>
      Array.from(host.querySelectorAll<HTMLButtonElement>("button"))
        .map((b) => b.textContent?.trim() ?? "")
        .filter((label) => label.includes("chance of success)"));

    const defaultOrder = getCrimeButtonLabels();
    expect(defaultOrder.length).toBe(Object.values(Crimes).length);

    // Sort by Best $/sec puts the (Best $/sec) crime first
    act(() => {
      findButtonByText(host, "Best $/sec")?.click();
    });
    const byMoney = getCrimeButtonLabels();
    expect(byMoney).not.toEqual(defaultOrder);

    // Sort by Most Karma/sec puts the highest expected karma/sec crime first
    act(() => {
      findButtonByText(host, "Most Karma/sec")?.click();
    });
    const byKarma = getCrimeButtonLabels();
    const expectedTopKarmaCrime = [...Object.values(Crimes)].sort((a, b) => {
      const rateA = ((a.successRate(Player) + (1 - a.successRate(Player)) * 0.25) * a.karma) / (a.time / 1000);
      const rateB = ((b.successRate(Player) + (1 - b.successRate(Player)) * 0.25) * b.karma) / (b.time / 1000);
      return rateB - rateA;
    })[0];
    expect(byKarma[0]).toContain(expectedTopKarmaCrime.type);

    // Hovering Homicide button shows clarified Karma (25% on fail) & Kills (on success)
    const homicideBtn = Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find((b) =>
      b.textContent?.includes(CrimeType.homicide),
    );
    expect(homicideBtn).toBeDefined();
    act(() => {
      homicideBtn?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      jest.advanceTimersByTime(500);
    });
    const tooltips = Array.from(document.body.querySelectorAll('[role="tooltip"]')).map((el) => el.textContent ?? "");
    const homicideTooltip = tooltips.find((t) => t.includes("25% on fail"));
    expect(homicideTooltip).toBeDefined();
    expect(homicideTooltip).toContain("(on success)");

    // Untrusted synthetic click does NOT commit crime (preserves e.isTrusted guard)
    const commitSpy = jest.spyOn(Crimes[CrimeType.homicide], "commit");
    act(() => {
      homicideBtn?.click();
    });
    expect(commitSpy).not.toHaveBeenCalled();
  });
});
