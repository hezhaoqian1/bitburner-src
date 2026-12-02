import { GoColor, GoOpponent } from "@enums";
import { Go } from "../../src/Go/Go";
import { getGoSave, loadGo } from "../../src/Go/SaveLoad";
import type { SimpleBoard } from "../../src/Go/Types";
import {
  addPointHighlight,
  boardFromSimpleBoard,
  boardStateFromSimpleBoard,
  boardStringFromBoard,
  clearAllPointHighlights,
  simpleBoardFromBoard,
} from "../../src/Go/boardAnalysis/boardAnalysis";
import { resetAI, resetGoPromises } from "../../src/Go/boardAnalysis/goAI";
import { applyHandicap, getNewBoardState, getStateCopy, makeMove, passTurn } from "../../src/Go/boardState/boardState";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

const DO_NOT_FAKE_EXCEPT_DATE_AND_TIMEOUT = [
  "hrtime",
  "nextTick",
  "performance",
  "queueMicrotask",
  "requestAnimationFrame",
  "cancelAnimationFrame",
  "requestIdleCallback",
  "cancelIdleCallback",
  "setImmediate",
  "clearImmediate",
  "setInterval",
  "clearInterval",
] as const;

const EMPTY_5X5: SimpleBoard = [".....", ".....", ".....", ".....", "....."];
const EMPTY_7X7: SimpleBoard = [".......", ".......", ".......", ".......", ".......", ".......", "......."];
const VALID_5X5_CURRENT: SimpleBoard = ["X....", ".O...", "..X..", ".....", "....."];
const VALID_5X5_PRIOR_STRING = "X.....O.............".padEnd(25, ".");

function countColor(simpleBoard: SimpleBoard, symbol: "X" | "O" | "." | "#"): number {
  let count = 0;
  for (const col of simpleBoard) {
    for (const ch of col) {
      if (ch === symbol) {
        count++;
      }
    }
  }
  return count;
}

function resetGoState(): void {
  resetAI();
  Go.previousGame = null;
  Go.currentGame = getNewBoardState(7);
  Go.stats = {};
  Go.storedCycles = 0;
  Go.moveOrCheatViaApi = false;
  resetGoPromises();
}

describe("Audit Wave Q19-A — IPvGO Save Wipe, Deep-Copy Aliasing, Handicap Loop, Highlight Sizing & Save Validation", () => {
  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: [...DO_NOT_FAKE_EXCEPT_DATE_AND_TIMEOUT] });
    setupBasicTestingEnvironment();
    resetGoState();
  });

  afterEach(() => {
    resetGoState();
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  describe("Q19-A1: getNewBoardState preserves explicit boardToCopy (w0r1d_d43m0n save wipe & Illuminati handicap)", () => {
    test("saving and reloading an in-progress w0r1d_d43m0n game preserves exact board stones instead of wiping the board", () => {
      const wdGame = getNewBoardState(19, GoOpponent.w0r1d_d43m0n, false);
      // Find first empty intersection and place a black move
      let moved = false;
      for (let x = 0; x < wdGame.board.length && !moved; x++) {
        for (let y = 0; y < wdGame.board[x].length && !moved; y++) {
          if (wdGame.board[x][y]?.color === GoColor.empty) {
            moved = makeMove(wdGame, x, y, GoColor.black);
          }
        }
      }
      expect(moved).toBe(true);

      const expectedBoard = simpleBoardFromBoard(wdGame.board);
      const expectedPrevBoard = wdGame.previousBoards[0];
      expect(countColor(expectedBoard, "X")).toBe(1);
      expect(countColor(expectedBoard, "O")).toBe(7);

      Go.currentGame = wdGame;
      const serialized = JSON.stringify(getGoSave());

      resetGoState();
      expect(loadGo(serialized)).toBe(true);

      expect(Go.currentGame.ai).toBe(GoOpponent.w0r1d_d43m0n);
      expect(Go.currentGame.board).toHaveLength(19);
      expect(simpleBoardFromBoard(Go.currentGame.board)).toStrictEqual(expectedBoard);
      expect(Go.currentGame.previousBoards).toStrictEqual([expectedPrevBoard]);
    });

    test("explicit empty boardToCopy skips applyHandicap while fresh Illuminati and w0r1d_d43m0n games still apply handicap", () => {
      // Explicit empty 5x5 board passed to getNewBoardState / boardStateFromSimpleBoard must stay empty (0 white stones)
      const explicitCopy = getNewBoardState(5, GoOpponent.Illuminati, false, boardFromSimpleBoard(EMPTY_5X5));
      expect(simpleBoardFromBoard(explicitCopy.board)).toStrictEqual(EMPTY_5X5);
      expect(countColor(simpleBoardFromBoard(explicitCopy.board), "O")).toBe(0);

      const loadedFromSimple = boardStateFromSimpleBoard(EMPTY_5X5, GoOpponent.Illuminati, GoColor.white);
      expect(simpleBoardFromBoard(loadedFromSimple.board)).toStrictEqual(EMPTY_5X5);
      expect(countColor(simpleBoardFromBoard(loadedFromSimple.board), "O")).toBe(0);

      // Fresh games without boardToCopy MUST retain existing handicap & w0r1d_d43m0n 19x19 template behavior
      const freshIlluminati = getNewBoardState(5, GoOpponent.Illuminati, false);
      expect(freshIlluminati.board).toHaveLength(5);
      expect(countColor(simpleBoardFromBoard(freshIlluminati.board), "O")).toBe(1);

      const freshWd = getNewBoardState(5, GoOpponent.w0r1d_d43m0n, true);
      expect(freshWd.board).toHaveLength(19);
      expect(countColor(simpleBoardFromBoard(freshWd.board), "O")).toBe(7);
    });
  });

  describe("Q19-A2: getStateCopy previousBoards isolation & applyHandicap splice loop count", () => {
    test("getStateCopy creates a decoupled previousBoards copy so moves on copy never mutate original state", () => {
      const original = getNewBoardState(5, GoOpponent.Daedalus, false);
      const initialPrior = boardStringFromBoard(original.board);
      original.previousBoards = [initialPrior];

      const copy = getStateCopy(original);
      expect(copy.previousBoards).toStrictEqual([initialPrior]);
      expect(copy.previousBoards).not.toBe(original.previousBoards);

      expect(makeMove(copy, 1, 1, GoColor.black)).toBe(true);
      expect(copy.previousBoards).toHaveLength(2);
      expect(original.previousBoards).toStrictEqual([initialPrior]);
    });

    test("applyHandicap places all requested handicap stones up to available expansion options (not half due to splice)", () => {
      // An empty 7x7 board has 49 empty points (avoids 5x5 special branch) and 5x5 = 25 interior expansion options
      const board20 = boardFromSimpleBoard(EMPTY_7X7);
      applyHandicap(board20, 20);
      expect(countColor(simpleBoardFromBoard(board20), "O")).toBe(20);

      // Requesting more handicap stones than available expansion options (25) places all 25 cleanly without throwing
      const board30 = boardFromSimpleBoard(EMPTY_7X7);
      expect(() => applyHandicap(board30, 30)).not.toThrow();
      expect(countColor(simpleBoardFromBoard(board30), "O")).toBe(25);
    });
  });

  describe("Q19-A3: clearAllPointHighlights sizes highlightedPoints from passed board (not Go.currentGame)", () => {
    test("clearAllPointHighlights, makeMove, and passTurn preserve target board dimensions when Go.currentGame has a different size", () => {
      Go.currentGame = getNewBoardState(7, GoOpponent.Netburners, false);
      expect(Go.currentGame.board).toHaveLength(7);

      const board13 = getNewBoardState(13, GoOpponent.Daedalus, false);
      clearAllPointHighlights(board13);
      expect(board13.highlightedPoints).toHaveLength(13);
      expect(board13.highlightedPoints[12]).toHaveLength(13);

      // makeMove and passTurn invoke clearAllPointHighlights internally -> highlights must remain 13x13
      expect(makeMove(board13, 10, 10, GoColor.black)).toBe(true);
      expect(board13.highlightedPoints).toHaveLength(13);
      expect(board13.highlightedPoints[10]).toHaveLength(13);
      addPointHighlight(board13, 10, 10, "red", "!");
      expect(board13.highlightedPoints[10][10]).toStrictEqual({ color: "red", text: "!" });

      passTurn(board13, GoColor.white);
      expect(board13.highlightedPoints).toHaveLength(13);
      expect(board13.highlightedPoints[10][10]).toBeNull();

      // Smaller board (5x5) while Go.currentGame is 7x7 must also stay 5x5 (not expand to 7x7)
      const board5 = getNewBoardState(5, GoOpponent.Daedalus, false);
      clearAllPointHighlights(board5);
      expect(board5.highlightedPoints).toHaveLength(5);
      expect(board5.highlightedPoints[0]).toHaveLength(5);
    });
  });

  describe("Q19-A4: SaveLoad validates SimpleBoard characters and previousBoard format", () => {
    test("loadGo rejects currentGame.board and previousGame.board containing invalid characters outside [XO#.]", () => {
      const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        const badBoards: readonly SimpleBoard[] = [
          ["AAAAA", ".....", ".....", ".....", "....."],
          ["x....", ".....", ".....", ".....", "....."],
          ["o....", ".....", ".....", ".....", "....."],
          ["X... ", ".....", ".....", ".....", "....."],
          ["12345", ".....", ".....", ".....", "....."],
          ["X#O.?", ".....", ".....", ".....", "....."],
        ];

        for (const badBoard of badBoards) {
          const invalidCurrentSave = JSON.stringify({
            previousGame: null,
            currentGame: {
              ai: GoOpponent.Netburners,
              board: badBoard,
              previousBoard: "",
              previousPlayer: GoColor.white,
              cheatCount: 0,
              cheatCountForWhite: 0,
              passCount: 0,
            },
            stats: {},
            storedCycles: 0,
            moveOrCheatViaApi: false,
          });
          expect(loadGo(invalidCurrentSave)).toBe(false);
          expect(Go.currentGame.board).toHaveLength(7);

          const invalidPrevGameSave = JSON.stringify({
            previousGame: {
              ai: GoOpponent.Daedalus,
              board: badBoard,
              previousPlayer: null,
            },
            currentGame: {
              ai: GoOpponent.Netburners,
              board: VALID_5X5_CURRENT,
              previousBoard: "",
              previousPlayer: GoColor.white,
              cheatCount: 0,
              cheatCountForWhite: 0,
              passCount: 0,
            },
            stats: {},
            storedCycles: 0,
            moveOrCheatViaApi: false,
          });
          expect(loadGo(invalidPrevGameSave)).toBe(false);
          expect(Go.previousGame).toBeNull();
        }
      } finally {
        warnSpy.mockRestore();
        errSpy.mockRestore();
      }
    });

    test("loadCurrentGame drops invalid previousBoard strings while preserving valid N*N [XO#.] strings and ''/undefined", () => {
      // Valid 25-char [XO#.] previousBoard is preserved
      const validSave = JSON.stringify({
        previousGame: null,
        currentGame: {
          ai: GoOpponent.Netburners,
          board: VALID_5X5_CURRENT,
          previousBoard: VALID_5X5_PRIOR_STRING,
          previousPlayer: GoColor.white,
          cheatCount: 0,
          cheatCountForWhite: 0,
          passCount: 0,
        },
        stats: {},
        storedCycles: 0,
        moveOrCheatViaApi: false,
      });
      expect(loadGo(validSave)).toBe(true);
      expect(Go.currentGame.previousBoards).toStrictEqual([VALID_5X5_PRIOR_STRING]);

      // Empty string "" and omitted previousBoard resolve to []
      for (const emptyPrev of ["", undefined]) {
        const currentGame: Record<string, unknown> = {
          ai: GoOpponent.Netburners,
          board: VALID_5X5_CURRENT,
          previousPlayer: GoColor.white,
          cheatCount: 0,
          cheatCountForWhite: 0,
          passCount: 0,
        };
        if (emptyPrev !== undefined) {
          currentGame.previousBoard = emptyPrev;
        }
        expect(
          loadGo(
            JSON.stringify({
              previousGame: null,
              currentGame,
              stats: {},
              storedCycles: 0,
              moveOrCheatViaApi: false,
            }),
          ),
        ).toBe(true);
        expect(Go.currentGame.previousBoards).toStrictEqual([]);
      }

      // Corrupt/wrong-length/invalid-char previousBoard must NOT enter Go.currentGame.previousBoards
      const invalidPrevBoards: readonly unknown[] = [
        "corrupt",
        ".",
        ".".repeat(24),
        ".".repeat(26),
        ".".repeat(24) + "Z",
        ".".repeat(24) + " ",
        "x".repeat(25),
        12345,
        null,
        [],
      ];
      for (const badPrev of invalidPrevBoards) {
        const save = JSON.stringify({
          previousGame: null,
          currentGame: {
            ai: GoOpponent.Netburners,
            board: VALID_5X5_CURRENT,
            previousBoard: badPrev,
            previousPlayer: GoColor.white,
            cheatCount: 0,
            cheatCountForWhite: 0,
            passCount: 0,
          },
          stats: {},
          storedCycles: 0,
          moveOrCheatViaApi: false,
        });
        expect(loadGo(save)).toBe(true);
        expect(Go.currentGame.previousBoards).toStrictEqual([]);
        expect(simpleBoardFromBoard(Go.currentGame.board)).toStrictEqual(VALID_5X5_CURRENT);
      }
    });
  });
});
