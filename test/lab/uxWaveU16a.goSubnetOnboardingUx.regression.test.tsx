import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { AugmentationName, FactionName, GoColor, GoOpponent } from "@enums";
import { Player } from "@player";
import { TTheme } from "../../src/Themes/ui/Theme";
import { Go, GoEvents } from "../../src/Go/Go";
import { getNewBoardState } from "../../src/Go/boardState/boardState";
import { newOpponentStats } from "../../src/Go/Constants";
import { getDifficultyMultiplier, getMaxRep } from "../../src/Go/effects/effect";
import {
  computeGoGuidance,
  GoGuidanceEvents,
  isGoGuideDismissed,
  isGoGuideHidden,
  resetGoGuideDismissal,
  setGoGuideDismissed,
  type GoGuidanceInput,
} from "../../src/Go/goGuidance";
import { GoRoot } from "../../src/Go/ui/GoRoot";
import { GoGameboardWrapper } from "../../src/Go/ui/GoGameboardWrapper";
import { GoSubnetSearch } from "../../src/Go/ui/GoSubnetSearch";
import { GoScoreModal } from "../../src/Go/ui/GoScoreModal";
import { GoScorePowerSummary } from "../../src/Go/ui/GoScorePowerSummary";
import { GoStatusPage } from "../../src/Go/ui/GoStatusPage";
import { GoHistoryPage } from "../../src/Go/ui/GoHistoryPage";
import { Settings } from "../../src/Settings/Settings";
import { formatNumber } from "../../src/ui/formatNumber";
import { PlayerOwnedAugmentation } from "../../src/Augmentation/PlayerOwnedAugmentation";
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

function findButtonByText(root: ParentNode, text: string): HTMLButtonElement | undefined {
  return Array.from(root.querySelectorAll<HTMLButtonElement>("button")).find((btn) => btn.textContent?.trim() === text);
}

function makeBaseGuidanceInput(overrides: Partial<GoGuidanceInput> = {}): GoGuidanceInput {
  return {
    opponent: GoOpponent.Netburners,
    boardSize: 7,
    komi: 1.5,
    blackScore: { pieces: 4, territory: 2, sum: 6 },
    whiteScore: { pieces: 3, territory: 1, komi: 1.5, sum: 5.5 },
    previousPlayer: GoColor.white,
    passCount: 0,
    gameOver: false,
    hasLegalMove: true,
    aiThinking: false,
    totalWins: 0,
    storedCycles: 0,
    ...overrides,
  };
}

describe("Wave U16-A — IPvGO Subnet Onboarding & 7 Real UI Bug Fixes", () => {
  let host: HTMLDivElement;
  let savedTraditionalStyle: boolean;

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
    savedTraditionalStyle = Settings.GoTraditionalStyle;
    Settings.GoTraditionalStyle = false;
    Go.prestigeSourceFile();
    Go.currentGame = getNewBoardState(7, GoOpponent.Netburners, false);
    Go.previousGame = null;
    Go.stats = {};
    Go.storedCycles = 0;
    Player.augmentations = [];
    Player.factions = [];
    Player.sourceFiles.clear();
    Player.bitNodeOptions.sourceFileOverrides.clear();
    resetGoGuideDismissal();
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    Go.prestigeSourceFile();
    Go.currentGame = getNewBoardState(7, GoOpponent.Netburners, false);
    Go.previousGame = null;
    Go.stats = {};
    Go.storedCycles = 0;
    Settings.GoTraditionalStyle = savedTraditionalStyle;
    Player.augmentations = [];
    Player.factions = [];
    Player.sourceFiles.clear();
    Player.bitNodeOptions.sourceFileOverrides.clear();
    resetGoGuideDismissal();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test("U16A-1: goGuidance prioritizes critical alerts, auto-collapses at 5+ wins, manages dismissal & contains zero spoilers", () => {
    const firstGame = computeGoGuidance(makeBaseGuidanceInput({ totalWins: 0 }));
    expect(firstGame.autoCollapsed).toBe(false);
    expect(firstGame.alerts.some((a) => a.id === "first-game" && !a.critical)).toBe(true);
    expect(firstGame.coreLoopSteps).toHaveLength(4);

    // Opponent passed (White passed last turn) -> critical alert; NOT fired when Black passed waiting on AI
    const oppPassed = computeGoGuidance(
      makeBaseGuidanceInput({ passCount: 1, previousPlayer: GoColor.white, totalWins: 2 }),
    );
    expect(oppPassed.alerts.some((a) => a.id === "opponent-passed" && a.critical)).toBe(true);
    const playerPassed = computeGoGuidance(
      makeBaseGuidanceInput({ passCount: 1, previousPlayer: GoColor.black, aiThinking: true, totalWins: 2 }),
    );
    expect(playerPassed.alerts.some((a) => a.id === "opponent-passed")).toBe(false);

    // No legal moves, game complete, practice mode, bonus time
    const noMoves = computeGoGuidance(makeBaseGuidanceInput({ hasLegalMove: false, totalWins: 1 }));
    expect(noMoves.alerts.some((a) => a.id === "no-legal-moves" && a.critical)).toBe(true);

    const complete = computeGoGuidance(makeBaseGuidanceInput({ gameOver: true, previousPlayer: null, totalWins: 5 }));
    expect(complete.autoCollapsed).toBe(true);
    expect(complete.alerts.some((a) => a.id === "game-complete" && a.critical)).toBe(true);

    const practiceBonus = computeGoGuidance(
      makeBaseGuidanceInput({ opponent: GoOpponent.none, storedCycles: 120, totalWins: 0 }),
    );
    expect(practiceBonus.alerts.some((a) => a.id === "practice-mode")).toBe(true);
    expect(practiceBonus.alerts.some((a) => a.id === "bonus-time")).toBe(true);

    // Manual dismissal & event emitter
    const listener = jest.fn();
    const unsub = GoGuidanceEvents.subscribe(listener);
    expect(isGoGuideHidden(false)).toBe(false);
    expect(isGoGuideHidden(true)).toBe(true);
    setGoGuideDismissed(true);
    expect(isGoGuideDismissed()).toBe(true);
    expect(isGoGuideHidden(false)).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);
    setGoGuideDismissed(false);
    expect(isGoGuideHidden(true)).toBe(false);
    resetGoGuideDismissal();
    expect(isGoGuideHidden(true)).toBe(true);
    unsub();

    // Zero-spoiler audit across all generated text
    const allGeneratedText = [firstGame, oppPassed, noMoves, complete, practiceBonus]
      .flatMap((snap) => [
        snap.summaryLine,
        ...snap.alerts.map((a) => a.text),
        ...snap.coreLoopSteps.flatMap((s) => [s.title, s.detail]),
      ])
      .join("\n");
    expect(allGeneratedText).not.toMatch(
      /w0r1d_d43m0n|\?\?\?\?|red pill|bitnode|source-file|bn14|sf14|illuminati|daedalus|black hand|slum snakes|netburners|tetrads|speakers for the dead|sleeve|gang|corporation|bladeburner|stanek|intelligence/i,
    );
  });

  test("U16A-2: GoRoot clears Overview (pr=200px), GoGameboardWrapper preserves #goGameboard, keeps critical alerts on Hide Guide & wraps disabled Pass button", () => {
    Go.currentGame = getNewBoardState(7, GoOpponent.Netburners, false);
    Go.currentGame.previousPlayer = GoColor.white;
    Go.currentGame.passCount = 1;

    act(() => {
      ReactDOM.render(withTheme(<GoRoot />), host);
    });

    expect(hasResponsivePaddingRight(host.firstElementChild, "200px")).toBe(true);
    expect(host.querySelector("#goGameboard")).not.toBeNull();
    expect(host.textContent).toContain("IPvGO Quick-Start");
    expect(host.textContent).toContain("7×7 · Komi");
    expect(host.textContent).toContain("1. Surround Nodes & Protect Liberties");
    expect(host.textContent).toContain("Opponent passed last turn");

    // Hiding guide hides 4-step grid & non-critical first-game tip, but preserves critical opponent-passed alert
    const hideBtn = findButtonByText(host, "Hide Guide");
    expect(hideBtn).toBeDefined();
    act(() => {
      hideBtn?.click();
    });
    expect(host.textContent).not.toContain("1. Surround Nodes & Protect Liberties");
    expect(host.textContent).not.toContain("First match tip:");
    expect(host.textContent).toContain("Opponent passed last turn");

    // Waiting on AI disables Pass button and wraps it in <span> inside <Tooltip>
    Go.currentGame.previousPlayer = GoColor.black;
    Go.currentGame.passCount = 0;
    act(() => {
      ReactDOM.render(withTheme(<GoGameboardWrapper showInstructions={jest.fn()} />), host);
    });
    const waitingBtn = findButtonByText(host, "Waiting for opponent");
    expect(waitingBtn).toBeDefined();
    expect(waitingBtn?.disabled).toBe(true);
    expect(waitingBtn?.parentElement?.tagName).toBe("SPAN");
  });

  test("U16A-3: GoSubnetSearch syncs on reopen, warns on active match forfeit & avoids mutating GoTraditionalStyle on preview Cancel", () => {
    const onSearch = jest.fn();
    const onCancel = jest.fn();
    const onInstructions = jest.fn();

    Go.currentGame = getNewBoardState(7, GoOpponent.Netburners, false);
    act(() => {
      ReactDOM.render(
        withTheme(<GoSubnetSearch open={true} search={onSearch} cancel={onCancel} showInstructions={onInstructions} />),
        host,
      );
    });
    expect(document.body.textContent).toContain("Netburners");
    expect(findButtonByText(document.body, "Search for Subnet")).toBeDefined();

    // Close, externally switch currentGame to active 13x13 Tetrads match with winStreak=3, then reopen
    act(() => {
      ReactDOM.render(
        withTheme(
          <GoSubnetSearch open={false} search={onSearch} cancel={onCancel} showInstructions={onInstructions} />,
        ),
        host,
      );
    });

    const activeBoard = getNewBoardState(13, GoOpponent.Tetrads, false);
    activeBoard.previousPlayer = GoColor.white;
    activeBoard.previousBoards = [".".repeat(13 * 13)];
    Go.currentGame = activeBoard;
    Go.stats[GoOpponent.Tetrads] = { ...newOpponentStats(), winStreak: 3 };

    act(() => {
      ReactDOM.render(
        withTheme(<GoSubnetSearch open={true} search={onSearch} cancel={onCancel} showInstructions={onInstructions} />),
        host,
      );
    });

    expect(document.body.textContent).toContain("Tetrads");
    expect(document.body.textContent).toContain("13x13");
    expect(document.body.textContent).toContain("forfeits your active match");
    expect(document.body.textContent).toContain("current win streak: 3");
    expect(findButtonByText(document.body, "Forfeit & Start New Subnet")).toBeDefined();

    // Previewing w0r1d_d43m0n and clicking Cancel MUST NOT mutate Settings.GoTraditionalStyle!
    Player.augmentations = [new PlayerOwnedAugmentation(AugmentationName.TheRedPill)];
    Player.sourceFiles.set(1, 1);
    Settings.GoTraditionalStyle = true;

    act(() => {
      ReactDOM.render(
        withTheme(<GoSubnetSearch open={true} search={onSearch} cancel={onCancel} showInstructions={onInstructions} />),
        host,
      );
    });

    const selectTrigger = document.body.querySelector<HTMLElement>('[aria-haspopup="listbox"]');
    expect(selectTrigger).not.toBeNull();
    act(() => {
      selectTrigger?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    });
    const wdMenuItem = Array.from(document.body.querySelectorAll<HTMLElement>('[role="option"]')).find(
      (opt) => opt.getAttribute("data-value") === GoOpponent.w0r1d_d43m0n,
    );
    expect(wdMenuItem).toBeDefined();
    act(() => {
      wdMenuItem?.click();
    });
    // Preview alone must NOT have mutated GoTraditionalStyle
    expect(Settings.GoTraditionalStyle).toBe(true);

    // Clicking Cancel leaves Settings.GoTraditionalStyle === true
    act(() => {
      findButtonByText(document.body, "Cancel")?.click();
    });
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(Settings.GoTraditionalStyle).toBe(true);

    // Confirming search on w0r1d_d43m0n applies GoTraditionalStyle = false
    act(() => {
      findButtonByText(document.body, "Forfeit & Start New Subnet")?.click();
    });
    expect(onSearch).toHaveBeenCalledWith(19, GoOpponent.w0r1d_d43m0n);
    expect(Settings.GoTraditionalStyle).toBe(false);
  });

  test("U16A-4: GoScoreModal awards exact ties to Black/player & GoScorePowerSummary uses oldWinStreak for 3.00x comeback multiplier", () => {
    const tieScore = {
      [GoColor.black]: { pieces: 10, territory: 5, komi: 0, sum: 15 },
      [GoColor.white]: { pieces: 7, territory: 6.5, komi: 1.5, sum: 15 },
    };

    act(() => {
      ReactDOM.render(
        withTheme(
          <GoScoreModal
            open={true}
            onClose={jest.fn()}
            newSubnet={jest.fn()}
            showScoreExplanation={jest.fn()}
            finalScore={tieScore}
            opponent={GoOpponent.SlumSnakes}
          />,
        ),
        host,
      );
    });
    expect(document.body.textContent).toContain("You win!");
    expect(document.body.textContent).not.toContain("Winner: Slum Snakes");

    // Comeback after -4 dry streak (oldWinStreak = -4, winStreak = 1) => 1 + 0.5 * 4 = 3.00x (NOT 1.25x!)
    Go.currentGame = getNewBoardState(7, GoOpponent.SlumSnakes, false);
    Go.stats[GoOpponent.SlumSnakes] = {
      ...newOpponentStats(),
      wins: 1,
      losses: 4,
      oldWinStreak: -4,
      winStreak: 1,
      nodePower: 120,
      rep: 0,
    };

    const expectedDiffMult = getDifficultyMultiplier(tieScore[GoColor.white].komi, 7);
    const expectedGain = formatNumber(tieScore[GoColor.black].sum * expectedDiffMult * 3, 2);

    act(() => {
      ReactDOM.render(withTheme(<GoScorePowerSummary finalScore={tieScore} opponent={GoOpponent.SlumSnakes} />), host);
    });

    expect(host.textContent).toContain("3.00x");
    expect(host.textContent).not.toContain("1.25x");
    expect(host.textContent).toContain(expectedGain);

    // Even win streak for joined faction shows favor cap progress
    Player.factions = [FactionName.SlumSnakes];
    Go.stats[GoOpponent.SlumSnakes] = {
      ...newOpponentStats(),
      wins: 2,
      oldWinStreak: 1,
      winStreak: 2,
      nodePower: 200,
      rep: 500,
    };
    act(() => {
      ReactDOM.render(withTheme(<GoScorePowerSummary finalScore={tieScore} opponent={GoOpponent.SlumSnakes} />), host);
    });
    expect(host.textContent).toContain("reputation converted to favor");
    expect(host.textContent).toContain("cap)");
  });

  test("U16A-5: GoStatusPage & GoHistoryPage eliminate 400ms setInterval polling, render clean empty state, fix nested Tooltip & handle rep >= maxRep", () => {
    const setIntervalSpy = jest.spyOn(window, "setInterval");
    const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});

    // 1. GoStatusPage: 0 setInterval timers, clean empty boosts state, reacts to GoEvents
    act(() => {
      ReactDOM.render(withTheme(<GoStatusPage />), host);
    });
    expect(setIntervalSpy).not.toHaveBeenCalled();
    expect(host.textContent).toContain("No faction subnet boosts yet.");

    Go.stats[GoOpponent.Netburners] = {
      ...newOpponentStats(),
      wins: 1,
      nodePower: 50,
      nodes: 20,
    };
    act(() => {
      GoEvents.emit();
    });
    expect(host.textContent).toContain("Netburners:");

    // 2. GoHistoryPage with previousGame === null: 0 setInterval timers & friendly empty state (no random board)
    Go.previousGame = null;
    Go.stats = {};
    act(() => {
      ReactDOM.render(withTheme(<GoHistoryPage />), host);
    });
    expect(setIntervalSpy).not.toHaveBeenCalled();
    expect(host.textContent).toContain("No completed IPvGO games yet.");
    expect(host.querySelector("#goGameboard")).toBeNull();

    // 3. GoHistoryPage with faction stats where rep > getMaxRep(): zero React/MUI console errors & shows "(max)"
    const maxRep = getMaxRep();
    Go.stats[GoOpponent.SlumSnakes] = {
      ...newOpponentStats(),
      wins: 4,
      losses: 1,
      winStreak: 2,
      highestWinStreak: 2,
      nodes: 80,
      nodePower: 150,
      rep: maxRep + 500,
    };
    act(() => {
      GoEvents.emit();
    });

    expect(host.textContent).toContain("Slum Snakes");
    expect(host.textContent).toContain(`${maxRep + 500} (max)`);
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });
});
