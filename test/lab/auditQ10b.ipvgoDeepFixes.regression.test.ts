import { GoColor, GoOpponent, GoPlayType, GoValidity } from "@enums";
import { Player } from "@player";
import { Go } from "../../src/Go/Go";
import { getGoSave, loadGo } from "../../src/Go/SaveLoad";
import {
  addPointHighlight,
  boardStateFromSimpleBoard,
  clearPointHighlight,
  evaluateIfMoveIsValid,
} from "../../src/Go/boardAnalysis/boardAnalysis";
import { getMove, resetAI } from "../../src/Go/boardAnalysis/goAI";
import { endGoGame } from "../../src/Go/boardAnalysis/scoring";
import { makeMove } from "../../src/Go/boardState/boardState";
import { CalculateEffect, getDifficultyMultiplier } from "../../src/Go/effects/effect";
import {
  cheatDestroyNode,
  cheatPlayTwoMoves,
  cheatRemoveRouter,
  cheatRepairOfflineNode,
  makePlayerMove,
  setTestingBoardState,
  validateMove,
} from "../../src/Go/effects/netscriptGoImplementation";
import { NetscriptGo } from "../../src/NetscriptFunctions/Go";
import {
  fixDoImportIssue,
  getMockedNetscriptContext,
  initGameEnvironment,
  setupBasicTestingEnvironment,
} from "../jest/Utilities";

fixDoImportIssue();

describe("Wave Q10-B — IPvGO Deep P0 Fixes (Q10-4, Q10-5, Q10-6)", () => {
  const mockCtx = getMockedNetscriptContext();

  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    setupBasicTestingEnvironment();
    Go.prestigeSourceFile();
    Player.sourceFiles.clear();
    Player.bitNodeOptions.sourceFileOverrides.clear();
  });

  describe("Q10-4: AI getMove() must compare evaluateIfMoveIsValid() === GoValidity.valid", () => {
    test("passes when all empty points are suicide, even if fallback moveOptions gets an illegal move", async () => {
      // Only (0,0) and (0,4) are empty; Black chain has both liberties so either White play is suicide.
      const board = [".X#X.", "OXXXX", "XX###", "#####", "#####"];
      const boardState = boardStateFromSimpleBoard(board, GoOpponent.Netburners, GoColor.black);

      expect(evaluateIfMoveIsValid(boardState, 0, 0, GoColor.white, false)).toBe(GoValidity.noSuicide);
      expect(evaluateIfMoveIsValid(boardState, 0, 4, GoColor.white, false)).toBe(GoValidity.noSuicide);

      const cleanMove = await getMove(boardState, GoColor.white, GoOpponent.Netburners, false, 1000);
      expect(cleanMove).toEqual({ type: GoPlayType.pass, x: null, y: null });

      // Simulate a stale liberty list on White stone (1,0) so shortcut=true lets (0,0) enter moveOptions
      // while shortcut=false catches GoValidity.noSuicide (truthy non-empty string).
      const whitePoint = boardState.board[1]?.[0];
      const p00 = boardState.board[0]?.[0];
      const p04 = boardState.board[0]?.[4];
      if (!whitePoint || !p00 || !p04) {
        throw new Error("Expected test board points to exist");
      }
      whitePoint.liberties = [p00, p04];

      // Test multiple seeds to cover both priorityMove and fallback moveOptions paths.
      for (const seed of [1000, 5000, 9999]) {
        const move = await getMove(boardState, GoColor.white, GoOpponent.Netburners, false, seed);
        expect(move).toEqual({ type: GoPlayType.pass, x: null, y: null });
      }
    });

    test("passes when all candidate moves (including Illuminati corner move) violate superko", async () => {
      const empty5x5 = [".....", ".....", ".....", ".....", "....."];
      // Use Daedalus (0 handicap) to build a truly empty 5x5 board, then query Illuminati AI (which tries corner 2,2).
      const boardState = boardStateFromSimpleBoard(empty5x5, GoOpponent.Daedalus, GoColor.black);

      // Mark every single-White-stone board as a prior board state (superko).
      for (let i = 0; i < 25; i++) {
        boardState.previousBoards.push(".".repeat(i) + "O" + ".".repeat(24 - i));
      }

      expect(evaluateIfMoveIsValid(boardState, 2, 2, GoColor.white, false)).toBe(GoValidity.boardRepeated);

      const move = await getMove(boardState, GoColor.white, GoOpponent.Illuminati, false, 1000);
      expect(move).toEqual({ type: GoPlayType.pass, x: null, y: null });
    });
  });

  describe("Q10-5: Non-finite / negative komi must not corrupt GoSave or wipe opponent stats on reload", () => {
    test("setTestingBoardState rejects Infinity, -Infinity, NaN, and negative komi without corrupting Go.stats", () => {
      const nsGo = NetscriptGo();
      const board5x5 = ["X....", ".....", ".....", ".....", "....."];

      // Seed existing valid opponent stats that must survive save/reload intact.
      Go.stats[GoOpponent.Netburners] = {
        wins: 3,
        losses: 1,
        nodes: 45,
        nodePower: 75.5,
        winStreak: 2,
        oldWinStreak: 1,
        highestWinStreak: 3,
        rep: 500,
      };

      for (const badKomi of [Infinity, -Infinity, Number.NaN, -1, -5.5]) {
        expect(() => nsGo.analysis.setTestingBoardState(mockCtx, board5x5, badKomi)).toThrow();
        const freshState = boardStateFromSimpleBoard(board5x5, GoOpponent.none, GoColor.white);
        expect(() => setTestingBoardState(mockCtx, freshState, badKomi)).toThrow();
      }

      // Even if komiOverride is manually corrupted on a BoardState, endGoGame() + save/load preserves all stats.
      const corruptedKomiState = boardStateFromSimpleBoard(board5x5, GoOpponent.none, GoColor.white);
      corruptedKomiState.komiOverride = -100;
      endGoGame(corruptedKomiState);

      const corruptedInfState = boardStateFromSimpleBoard(board5x5, GoOpponent.none, GoColor.white);
      corruptedInfState.komiOverride = Infinity;
      endGoGame(corruptedInfState);

      const noneStats = Go.stats[GoOpponent.none];
      expect(noneStats).toBeDefined();
      expect(Number.isFinite(noneStats?.nodePower)).toBe(true);
      expect(noneStats?.nodePower).toBeGreaterThanOrEqual(0);

      const serialized = JSON.stringify(getGoSave());
      Go.prestigeSourceFile();
      expect(loadGo(serialized)).toBe(true);
      expect(Go.stats[GoOpponent.Netburners]).toEqual({
        wins: 3,
        losses: 1,
        nodes: 45,
        nodePower: 75.5,
        winStreak: 2,
        oldWinStreak: 1,
        highestWinStreak: 3,
        rep: 500,
      });
    });

    test("CalculateEffect and getDifficultyMultiplier return safe finite non-negative values on bad inputs", () => {
      for (const badNodes of [Number.NaN, -10, -Infinity, Infinity, 0]) {
        const effect = CalculateEffect(badNodes, GoOpponent.Netburners);
        expect(Number.isFinite(effect)).toBe(true);
        expect(effect).toBe(1);
      }

      const normalEffect = CalculateEffect(100, GoOpponent.Netburners);
      expect(Number.isFinite(normalEffect)).toBe(true);
      expect(normalEffect).toBeGreaterThan(1);

      for (const badKomi of [Number.NaN, -1, -100, Infinity, -Infinity]) {
        const diff = getDifficultyMultiplier(badKomi, 7);
        expect(Number.isFinite(diff)).toBe(true);
        expect(diff).toBe(0);
      }
    });
  });

  describe("Q10-6: NaN/float/OOB coords, duplicate playTwoMoves, and prestigeSourceFile storedCycles reset", () => {
    test("validateMove, makeMove, makePlayerMove & cheats reject NaN/float/OOB coords safely", () => {
      const board = ["X....", ".....", ".....", ".....", "....#"];
      Go.currentGame = boardStateFromSimpleBoard(board, GoOpponent.Daedalus, GoColor.white);
      resetAI();

      const invalidPairs: ReadonlyArray<readonly [number, number]> = [
        [Number.NaN, 0],
        [0, Number.NaN],
        [1.5, 0],
        [0, 1.5],
        [-1, 0],
        [0, -1],
        [99, 0],
        [0, 99],
        [Infinity, 0],
      ];

      for (const [x, y] of invalidPairs) {
        expect(() => validateMove(mockCtx, x, y, "makeMove")).toThrow(/Invalid (column|row) number/);
        expect(() =>
          validateMove(mockCtx, x, y, "repairOfflineNode", {
            emptyNode: false,
            repeat: false,
            onlineNode: false,
            requireOfflineNode: true,
            suicide: false,
          }),
        ).toThrow(/Invalid (column|row) number/);

        expect(makeMove(Go.currentGame, x, y, GoColor.black)).toBe(false);
        expect(() => makePlayerMove(mockCtx, x, y)).toThrow(/Invalid move/);
        expect(() => cheatRepairOfflineNode(mockCtx, x, y, 0, 0)).toThrow(/Invalid (column|row) number/);
        expect(() => cheatRemoveRouter(mockCtx, x, y, 0, 0)).toThrow(/Invalid (column|row) number/);
        expect(() => cheatDestroyNode(mockCtx, x, y, 0, 0)).toThrow(/Invalid (column|row) number/);
      }

      // Verify board columns were NOT polluted with sparse indices or float keys like "1.5"
      expect(Go.currentGame.board).toHaveLength(5);
      for (const col of Go.currentGame.board) {
        expect(col).toHaveLength(5);
        expect(Object.hasOwn(col, "1.5")).toBe(false);
        expect(Object.hasOwn(col, "NaN")).toBe(false);
        expect(Object.hasOwn(col, "99")).toBe(false);
      }
    });

    test("addPointHighlight and clearPointHighlight safely ignore NaN/float/OOB coords", () => {
      const board = [".....", ".....", ".....", ".....", "....."];
      const state = boardStateFromSimpleBoard(board, GoOpponent.Daedalus, GoColor.white);

      const invalidPairs: ReadonlyArray<readonly [number, number]> = [
        [Number.NaN, 0],
        [0, Number.NaN],
        [1.5, 0],
        [0, 1.5],
        [-1, 0],
        [0, -1],
        [99, 0],
        [0, 99],
      ];

      for (const [x, y] of invalidPairs) {
        expect(() => addPointHighlight(state, x, y, "red", "X")).not.toThrow();
        expect(() => clearPointHighlight(state, x, y)).not.toThrow();
      }

      expect(state.highlightedPoints).toHaveLength(5);
      for (const col of state.highlightedPoints) {
        expect(col).toHaveLength(5);
        expect(Object.hasOwn(col, "1.5")).toBe(false);
        expect(Object.hasOwn(col, "NaN")).toBe(false);
        expect(Object.hasOwn(col, "99")).toBe(false);
      }

      // Valid highlight and clear still work normally
      addPointHighlight(state, 2, 3, "green", "A");
      expect(state.highlightedPoints[2][3]).toEqual({ color: "green", text: "A" });
      clearPointHighlight(state, 2, 3);
      expect(state.highlightedPoints[2][3]).toBeNull();
    });

    test("playTwoMoves rejects duplicate coordinates via both Netscript API and direct cheatPlayTwoMoves", () => {
      const board = [".....", ".....", ".....", ".....", "....."];
      Go.currentGame = boardStateFromSimpleBoard(board, GoOpponent.Daedalus, GoColor.white);
      resetAI();
      Player.sourceFiles.set(14, 2);

      const nsGo = NetscriptGo();
      expect(() => nsGo.cheat.playTwoMoves(mockCtx, 0, 0, 0, 0)).toThrow(/same point/);
      expect(() => cheatPlayTwoMoves(mockCtx, 0, 0, 0, 0, 0, 0)).toThrow(/same point/);
    });

    test("Go.prestigeSourceFile() resets Go.storedCycles to 0", () => {
      Go.storedCycles = 1234;
      expect(Go.storedCycles).toBe(1234);

      Go.prestigeSourceFile();
      expect(Go.storedCycles).toBe(0);
    });
  });
});
