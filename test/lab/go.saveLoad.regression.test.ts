import fs from "node:fs";
import { GoColor, GoOpponent, GoPlayType } from "@enums";
import { Player } from "@player";
import { Aliases, GlobalAliases } from "../../src/Alias";
import { resetIndustryResearchTrees } from "../../src/Corporation/data/IndustryData";
import { staneksGift } from "../../src/CotMG/Helper";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { prestigeDarknetState } from "../../src/DarkNet/models/DarknetState";
import { resetGangs } from "../../src/Gang/AllGangs";
import { Go, GoEvents } from "../../src/Go/Go";
import { getGoSave, loadGo } from "../../src/Go/SaveLoad";
import type { OpponentStats, SimpleBoard } from "../../src/Go/Types";
import { boardStateFromSimpleBoard, simpleBoardFromBoard } from "../../src/Go/boardAnalysis/boardAnalysis";
import { getNextTurn, resetAI, resetGoPromises } from "../../src/Go/boardAnalysis/goAI";
import { endGoGame } from "../../src/Go/boardAnalysis/scoring";
import { getNewBoardState } from "../../src/Go/boardState/boardState";
import { getMaxRep } from "../../src/Go/effects/effect";
import { recentScripts } from "../../src/Netscript/RecentScripts";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { NetscriptPorts } from "../../src/NetscriptPort";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { assertBitburnerSaveObjectType, getParsedSaveData, getSaveData, loadGame } from "../../src/SaveObject";
import { GetAllServers } from "../../src/Server/AllServers";
import { Settings } from "../../src/Settings/Settings";
import { deleteStockMarket } from "../../src/StockMarket/StockMarket";
import { Terminal } from "../../src/Terminal";
import * as db from "../../src/db";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import * as FileUtils from "../../src/utils/FileUtils";
import { evaluateVersionCompatibility } from "../../src/utils/SaveDataMigrationUtils";
import { encodeJsonSaveString } from "../../src/utils/SaveDataUtils";
import * as ExceptionAlert from "../../src/utils/helpers/exceptionAlert";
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

const V301_FIXTURE = "test/jest/save-files/v3.0.1.gz";
const V281_FIXTURE = "test/jest/save-files/v2.8.1.gz";

const EMPTY_5X5: SimpleBoard = [".....", ".....", ".....", ".....", "....."];
const SAMPLE_5X5_CURRENT: SimpleBoard = ["X....", ".O...", "..X..", ".....", "....."];
const SAMPLE_5X5_PREVIOUS: SimpleBoard = ["O....", ".X...", "..O..", ".....", "....."];
const EMPTY_7X7: SimpleBoard = [".......", ".......", ".......", ".......", ".......", ".......", "......."];

function makeOpponentStats(overrides?: Partial<OpponentStats>): OpponentStats {
  return {
    wins: 4,
    losses: 1,
    nodes: 120,
    nodePower: 85.5,
    winStreak: 3,
    oldWinStreak: 1,
    highestWinStreak: 4,
    rep: 1500,
    ...overrides,
  };
}

function makeSerializedGoSave(overrides?: {
  previousGame?: { ai: GoOpponent; board: SimpleBoard; previousPlayer: GoColor | null } | null;
  currentGame?: {
    ai: GoOpponent;
    board: SimpleBoard;
    previousBoard?: string;
    previousPlayer: GoColor | null;
    cheatCount: number;
    cheatCountForWhite: number;
    passCount: number;
  };
  stats?: Partial<Record<GoOpponent, OpponentStats>>;
  storedCycles?: unknown;
  moveOrCheatViaApi?: unknown;
  omitMoveOrCheatViaApi?: boolean;
}): string {
  const payload: Record<string, unknown> = {
    previousGame:
      overrides && "previousGame" in overrides
        ? overrides.previousGame
        : {
            ai: GoOpponent.Daedalus,
            board: SAMPLE_5X5_PREVIOUS,
            previousPlayer: null,
          },
    currentGame: overrides?.currentGame ?? {
      ai: GoOpponent.Netburners,
      board: EMPTY_5X5,
      previousBoard: "",
      previousPlayer: GoColor.white,
      cheatCount: 0,
      cheatCountForWhite: 0,
      passCount: 0,
    },
    stats: overrides?.stats ?? {},
    storedCycles: overrides && "storedCycles" in overrides ? overrides.storedCycles : 0,
  };
  if (!overrides?.omitMoveOrCheatViaApi) {
    payload.moveOrCheatViaApi = overrides && "moveOrCheatViaApi" in overrides ? overrides.moveOrCheatViaApi : false;
  }
  return JSON.stringify(payload);
}

describe("Go SaveLoad Bug #2.4A Regression Suite — cheatCountForWhite Corruption, storedCycles Reload Doubling/Leak & Validation Bypass", () => {
  let savedSettings: typeof Settings | null = null;
  let savedTerminalHistory: typeof Terminal.outputHistory = [];
  let caughtExceptionAlerts: string[] = [];

  beforeAll(() => {
    savedSettings = structuredClone(Settings);
    savedTerminalHistory = Terminal.outputHistory.slice();
    initGameEnvironment();
  });

  function resetGoSingleton(): void {
    resetAI();
    Go.previousGame = null;
    Go.currentGame = getNewBoardState(7);
    Go.stats = {};
    Go.storedCycles = 0;
    Go.moveOrCheatViaApi = false;
    resetGoPromises();
  }

  function resetSingletons(): void {
    prestigeWorkerScripts();
    cancelAllPendingSpawns();
    NetscriptPorts.clear();
    if (GetAllServers(true).length > 0) {
      try {
        clearDarknet();
      } catch {
        // Ignore when Player.currentServer is unavailable during teardown
      }
    }
    prestigeDarknetState(true);
    resetGangs();
    deleteStockMarket();
    resetIndustryResearchTrees();
    resetGoSingleton();
    staneksGift.fragments.length = 0;
    Aliases.clear();
    GlobalAliases.clear();
    recentScripts.length = 0;
  }

  function installTestMocks(): void {
    Settings.AutosaveInterval = 999_999;
    Settings.SuppressLoadPopups = true;
    Settings.SuppressSavedGameToast = true;
    Settings.SuppressErrorModals = true;
    Settings.SuppressFactionInvites = true;
    Settings.SuppressTravelConfirmation = true;
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    jest.spyOn(SnackbarEvents, "emit").mockImplementation(() => {});
    jest.spyOn(FileUtils, "downloadContentAsFile").mockImplementation(() => {});
    jest.spyOn(db, "save").mockResolvedValue(undefined);
    jest.spyOn(db, "load").mockResolvedValue(new Uint8Array([1]));
    jest.spyOn(ExceptionAlert, "exceptionAlert").mockImplementation((err: unknown) => {
      caughtExceptionAlerts.push(err instanceof Error ? err.message : String(err));
    });
  }

  function poisonSessionAGoState(): void {
    const current = boardStateFromSimpleBoard(SAMPLE_5X5_CURRENT, GoOpponent.Illuminati, GoColor.white);
    current.cheatCount = 4;
    current.cheatCountForWhite = 9;
    current.passCount = 1;
    current.previousBoards = [EMPTY_5X5.join("")];

    const previous = boardStateFromSimpleBoard(SAMPLE_5X5_PREVIOUS, GoOpponent.Daedalus);
    previous.previousPlayer = null;

    Go.currentGame = current;
    Go.previousGame = previous;
    Go.stats = {
      [GoOpponent.Daedalus]: makeOpponentStats({ wins: 7, rep: 3000 }),
      [GoOpponent.Illuminati]: makeOpponentStats({ wins: 2, losses: 3, winStreak: -2, oldWinStreak: 1, rep: 500 }),
    };
    Go.storedCycles = 500;
    Go.moveOrCheatViaApi = true;
    resetGoPromises();
  }

  function expectDefaultGoState(): void {
    expect(Go.previousGame).toBeNull();
    expect(Go.currentGame.ai).toBe(GoOpponent.Netburners);
    expect(simpleBoardFromBoard(Go.currentGame.board)).toStrictEqual(EMPTY_7X7);
    expect(Go.currentGame.previousPlayer).toBe(GoColor.white);
    expect(Go.currentGame.previousBoards).toStrictEqual([]);
    expect(Go.currentGame.cheatCount).toBe(0);
    expect(Go.currentGame.cheatCountForWhite).toBe(0);
    expect(Go.currentGame.passCount).toBe(0);
    expect(Go.stats).toStrictEqual({});
    expect(Object.is(Go.storedCycles, 0)).toBe(true);
    expect(Go.moveOrCheatViaApi).toBe(false);
  }

  beforeEach(() => {
    caughtExceptionAlerts = [];
    jest.useFakeTimers({ doNotFake: [...DO_NOT_FAKE_EXCEPT_DATE_AND_TIMEOUT] });
    jest.setSystemTime(1_720_000_000_000);
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    resetSingletons();
    setupBasicTestingEnvironment();
    installTestMocks();
  });

  afterEach(() => {
    resetSingletons();
    Terminal.outputHistory = savedTerminalHistory.slice();
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
  });

  describe("Bug 1 — getGoSave() cheatCountForWhite preservation and storedCycles sanitization", () => {
    test.each([
      { label: "distinct non-zero counts (black=3, white=7)", black: 3, white: 7 },
      { label: "white-only cheats on practice board (black=0, white=5)", black: 0, white: 5 },
      { label: "black-only cheats (black=6, white=0)", black: 6, white: 0 },
    ])("getGoSave() -> loadGo() roundtrip preserves $label", ({ black, white }) => {
      const board = boardStateFromSimpleBoard(SAMPLE_5X5_CURRENT, GoOpponent.none, GoColor.white);
      board.cheatCount = black;
      board.cheatCountForWhite = white;
      Go.currentGame = board;

      const saved = getGoSave();
      expect(saved.currentGame.cheatCount).toBe(black);
      expect(saved.currentGame.cheatCountForWhite).toBe(white);

      resetGoSingleton();
      const loaded = loadGo(JSON.stringify(saved));
      expect(loaded).toBe(true);
      expect(Go.currentGame.cheatCount).toBe(black);
      expect(Go.currentGame.cheatCountForWhite).toBe(white);
    });

    test("full getSaveData() -> loadGame() roundtrip preserves distinct cheatCount and cheatCountForWhite", async () => {
      const board = boardStateFromSimpleBoard(SAMPLE_5X5_CURRENT, GoOpponent.none, GoColor.white);
      board.cheatCount = 2;
      board.cheatCountForWhite = 11;
      Go.currentGame = board;

      const saveBytes = await getSaveData();
      resetGoSingleton();

      const loaded = await loadGame(saveBytes);
      expect(loaded).toBe(true);
      expect(Go.currentGame.cheatCount).toBe(2);
      expect(Go.currentGame.cheatCountForWhite).toBe(11);
      expect(caughtExceptionAlerts).toStrictEqual([]);
    });

    test("getGoSave() sanitizes negative, -0, NaN, and infinite Go.storedCycles to +0 while preserving valid positive values", () => {
      const badValues = [-1, -50, -0.5, -0, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];
      for (const bad of badValues) {
        Go.storedCycles = bad;
        const saved = getGoSave();
        expect(Object.is(saved.storedCycles, 0)).toBe(true);

        const loaded = loadGo(JSON.stringify(saved));
        expect(loaded).toBe(true);
        expect(Object.is(Go.storedCycles, 0)).toBe(true);
      }

      for (const good of [0, 1, 42, 500, 12.5]) {
        Go.storedCycles = good;
        const saved = getGoSave();
        expect(Object.is(saved.storedCycles, good)).toBe(true);
      }
    });
  });

  describe("Bug 2a — loadGo() must not double or accumulate storedCycles on in-session reload when previousGame != null", () => {
    test("reloading the same save with previousGame != null multiple times keeps storedCycles exact instead of doubling", () => {
      poisonSessionAGoState();
      const serialized = JSON.stringify(getGoSave());

      expect(Go.storedCycles).toBe(500);
      expect(loadGo(serialized)).toBe(true);
      expect(Go.storedCycles).toBe(500);

      expect(loadGo(serialized)).toBe(true);
      expect(Go.storedCycles).toBe(500);

      expect(loadGo(serialized)).toBe(true);
      expect(Go.storedCycles).toBe(500);
    });

    test("loading Save B (previousGame != null, storedCycles=120) after Session A (storedCycles=500) replaces rather than sums storedCycles", () => {
      poisonSessionAGoState();
      expect(Go.storedCycles).toBe(500);

      const saveB = makeSerializedGoSave({
        previousGame: {
          ai: GoOpponent.SlumSnakes,
          board: EMPTY_5X5,
          previousPlayer: null,
        },
        currentGame: {
          ai: GoOpponent.Tetrads,
          board: EMPTY_5X5,
          previousBoard: "",
          previousPlayer: GoColor.white,
          cheatCount: 1,
          cheatCountForWhite: 2,
          passCount: 0,
        },
        stats: { [GoOpponent.Tetrads]: makeOpponentStats({ wins: 1, losses: 0, rep: 250 }) },
        storedCycles: 120,
        moveOrCheatViaApi: false,
      });

      expect(loadGo(saveB)).toBe(true);
      expect(Go.storedCycles).toBe(120);
      expect(Go.currentGame.ai).toBe(GoOpponent.Tetrads);
      expect(Go.currentGame.cheatCount).toBe(1);
      expect(Go.currentGame.cheatCountForWhite).toBe(2);
      expect(Go.previousGame?.ai).toBe(GoOpponent.SlumSnakes);
      expect(Object.keys(Go.stats)).toStrictEqual([GoOpponent.Tetrads]);
      expect(Go.moveOrCheatViaApi).toBe(false);
    });

    test("full loadGame() in-session reload with previousGame != null does not double Go.storedCycles", async () => {
      poisonSessionAGoState();
      const saveBytes = await getSaveData();

      expect(await loadGame(saveBytes)).toBe(true);
      expect(Go.storedCycles).toBe(500);

      expect(await loadGame(saveBytes)).toBe(true);
      expect(Go.storedCycles).toBe(500);
      expect(caughtExceptionAlerts).toStrictEqual([]);
    });
  });

  describe("Bug 2b — loadGo() must not leak stale Session A Go state on previousGame == null, legacy saves, or blank/invalid saveData", () => {
    test("loading a save with previousGame == null and storedCycles == 0 clears stale Session A storedCycles, previousGame, stats, and moveOrCheatViaApi", () => {
      poisonSessionAGoState();

      const saveB = makeSerializedGoSave({
        previousGame: null,
        currentGame: {
          ai: GoOpponent.Netburners,
          board: EMPTY_7X7,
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

      expect(loadGo(saveB)).toBe(true);
      expectDefaultGoState();
    });

    test("loading a save with previousGame == null and positive storedCycles == 250 (e.g. post-prestigeSourceFile) restores 250 without leaking Session A's 500", () => {
      poisonSessionAGoState();
      expect(Go.storedCycles).toBe(500);

      const postPrestigeSave = makeSerializedGoSave({
        previousGame: null,
        storedCycles: 250,
        moveOrCheatViaApi: false,
      });

      expect(loadGo(postPrestigeSave)).toBe(true);
      expect(Go.previousGame).toBeNull();
      expect(Go.storedCycles).toBe(250);
      expect(Go.moveOrCheatViaApi).toBe(false);
    });

    test("loading a save omitting moveOrCheatViaApi (including legacy v2.8.1.gz) resets stale Session A moveOrCheatViaApi and storedCycles", async () => {
      poisonSessionAGoState();

      const legacyNoFlag = makeSerializedGoSave({
        previousGame: null,
        storedCycles: 0,
        omitMoveOrCheatViaApi: true,
      });
      expect(loadGo(legacyNoFlag)).toBe(true);
      expect(Go.moveOrCheatViaApi).toBe(false);
      expect(Object.is(Go.storedCycles, 0)).toBe(true);
      expect(Go.previousGame).toBeNull();
      expect(Go.stats).toStrictEqual({});

      // Also verify real upstream v2.8.1.gz fixture (which omits moveOrCheatViaApi and has previousGame: null)
      poisonSessionAGoState();
      const loaded = await loadGame(new Uint8Array(fs.readFileSync(V281_FIXTURE)));
      expect(loaded).toBe(true);
      expectDefaultGoState();
      expect(caughtExceptionAlerts).toStrictEqual([]);
    });

    test("loadGo() with blank, missing, non-string, malformed, or invalid saveData returns false, resets Go to clean defaults, and settles prior promises", async () => {
      const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        const invalidPayloads: unknown[] = [
          undefined,
          null,
          "",
          12345,
          {},
          "{not-valid-json",
          "null",
          "[]",
          JSON.stringify({ previousGame: null, currentGame: null, stats: {}, storedCycles: 0 }),
          JSON.stringify({
            previousGame: { ai: "NotAnOpponent", board: EMPTY_5X5, previousPlayer: null },
            currentGame: {
              ai: GoOpponent.Netburners,
              board: EMPTY_5X5,
              previousBoard: "",
              previousPlayer: GoColor.white,
              cheatCount: 0,
              cheatCountForWhite: 0,
              passCount: 0,
            },
            stats: {},
            storedCycles: 0,
          }),
          JSON.stringify({
            previousGame: null,
            currentGame: {
              ai: GoOpponent.Netburners,
              board: EMPTY_5X5,
              previousBoard: "",
              previousPlayer: GoColor.white,
              cheatCount: 0,
              cheatCountForWhite: 0,
              passCount: 0,
            },
            stats: { NotAnOpponent: makeOpponentStats() },
            storedCycles: 0,
          }),
        ];

        for (const payload of invalidPayloads) {
          poisonSessionAGoState();
          const pendingWhiteTurn = getNextTurn(GoColor.white);

          const result = loadGo(payload);
          expect(result).toBe(false);
          expectDefaultGoState();

          const settled = await pendingWhiteTurn;
          expect(settled).toStrictEqual({ type: GoPlayType.gameOver, x: null, y: null });
        }
      } finally {
        warnSpy.mockRestore();
        errSpy.mockRestore();
      }
    });

    test("full loadGame() with blank or missing GoSave resets poisoned Session A Go state", async () => {
      const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        const baseSaveBytes = await getSaveData();

        // Case 1: GoSave explicitly blank string ""
        const parsedBlank = await getParsedSaveData(baseSaveBytes);
        assertBitburnerSaveObjectType(parsedBlank.data);
        parsedBlank.data.GoSave = "";
        const blankGoSaveBytes = await encodeJsonSaveString(JSON.stringify(parsedBlank));

        poisonSessionAGoState();
        expect(await loadGame(blankGoSaveBytes)).toBe(true);
        expectDefaultGoState();

        // Case 2: GoSave omitted completely (pre-v2.6 save shape)
        const parsedMissing = await getParsedSaveData(baseSaveBytes);
        assertBitburnerSaveObjectType(parsedMissing.data);
        const mutableData: Record<string, unknown> = { ...parsedMissing.data };
        delete mutableData.GoSave;
        const missingGoSaveBytes = await encodeJsonSaveString(
          JSON.stringify({ ctor: "BitburnerSaveObject", data: mutableData }),
        );

        poisonSessionAGoState();
        expect(await loadGame(missingGoSaveBytes)).toBe(true);
        expectDefaultGoState();
        expect(caughtExceptionAlerts).toStrictEqual([]);
      } finally {
        warnSpy.mockRestore();
        errSpy.mockRestore();
      }
    });
  });

  describe("Bug 3 — loadStoredCycles() validation rejects negative, -0, NaN, Infinity, booleans, strings, arrays, and objects", () => {
    test.each([
      { label: "negative integer -50", rawJsonValue: "-50" },
      { label: "negative fraction -0.5", rawJsonValue: "-0.5" },
      { label: "overflow positive Infinity (1e309)", rawJsonValue: "1e309" },
      { label: "overflow negative Infinity (-1e309)", rawJsonValue: "-1e309" },
      { label: "string 'Infinity'", rawJsonValue: '"Infinity"' },
      { label: "string '-Infinity'", rawJsonValue: '"-Infinity"' },
      { label: "boolean true (+true === 1 bypass)", rawJsonValue: "true" },
      { label: "numeric string '500'", rawJsonValue: '"500"' },
      { label: "single-element number array [500]", rawJsonValue: "[500]" },
    ])(
      "from clean Go.storedCycles=0, loadGo() rejects $label to +0 (independent of reload accumulation)",
      ({ rawJsonValue }) => {
        resetGoSingleton();
        expect(Go.storedCycles).toBe(0);
        const rawJson = `{"previousGame":{"ai":"Daedalus","board":["O....",".X...","..O..",".....","....."],"previousPlayer":null},"currentGame":{"ai":"Netburners","board":[".....",".....",".....",".....","....."],"previousBoard":"","previousPlayer":"White","cheatCount":0,"cheatCountForWhite":0,"passCount":0},"stats":{},"storedCycles":${rawJsonValue},"moveOrCheatViaApi":false}`;
        expect(loadGo(rawJson)).toBe(true);
        expect(Object.is(Go.storedCycles, 0)).toBe(true);
      },
    );

    test("invalid storedCycles payloads in GoSave JSON all clamp to +0 (never bypassing validation or leaking Session A cycles)", () => {
      const invalidCases: readonly { label: string; rawJsonValue: string }[] = [
        { label: "negative integer -50", rawJsonValue: "-50" },
        { label: "negative fraction -0.5", rawJsonValue: "-0.5" },
        { label: "negative zero -0", rawJsonValue: "-0" },
        { label: "overflow positive Infinity (1e309)", rawJsonValue: "1e309" },
        { label: "overflow negative Infinity (-1e309)", rawJsonValue: "-1e309" },
        { label: "string 'Infinity'", rawJsonValue: '"Infinity"' },
        { label: "string '-Infinity'", rawJsonValue: '"-Infinity"' },
        { label: "string 'NaN'", rawJsonValue: '"NaN"' },
        { label: "null (JSON serialization of NaN/Infinity)", rawJsonValue: "null" },
        { label: "boolean true (+true === 1 bypass)", rawJsonValue: "true" },
        { label: "boolean false", rawJsonValue: "false" },
        { label: "numeric string '500'", rawJsonValue: '"500"' },
        { label: "numeric string '1'", rawJsonValue: '"1"' },
        { label: "empty string ''", rawJsonValue: '""' },
        { label: "single-element number array [500]", rawJsonValue: "[500]" },
        { label: "empty array []", rawJsonValue: "[]" },
        { label: "plain object {}", rawJsonValue: "{}" },
      ];

      for (const { label, rawJsonValue } of invalidCases) {
        poisonSessionAGoState();
        expect(Go.storedCycles).toBe(500);

        const rawJson = `{"previousGame":{"ai":"Daedalus","board":["O....",".X...","..O..",".....","....."],"previousPlayer":null},"currentGame":{"ai":"Netburners","board":[".....",".....",".....",".....","....."],"previousBoard":"","previousPlayer":"White","cheatCount":0,"cheatCountForWhite":0,"passCount":0},"stats":{},"storedCycles":${rawJsonValue},"moveOrCheatViaApi":false}`;
        const loaded = loadGo(rawJson);
        expect({
          label,
          loaded,
          storedCycles: Go.storedCycles,
          isPositiveZero: Object.is(Go.storedCycles, 0),
        }).toStrictEqual({
          label,
          loaded: true,
          storedCycles: 0,
          isPositiveZero: true,
        });
      }

      // Also verify omitted storedCycles (undefined) clamps to +0 instead of leaking Session A cycles
      poisonSessionAGoState();
      const rawOmitted =
        '{"previousGame":{"ai":"Daedalus","board":["O....",".X...","..O..",".....","....."],"previousPlayer":null},"currentGame":{"ai":"Netburners","board":[".....",".....",".....",".....","....."],"previousBoard":"","previousPlayer":"White","cheatCount":0,"cheatCountForWhite":0,"passCount":0},"stats":{},"moveOrCheatViaApi":false}';
      expect(loadGo(rawOmitted)).toBe(true);
      expect(Object.is(Go.storedCycles, 0)).toBe(true);
    });

    test("valid positive finite storedCycles values load accurately", () => {
      for (const valid of [0, 1, 42, 500, 12.5, 1_000_000]) {
        poisonSessionAGoState();
        const save = makeSerializedGoSave({ storedCycles: valid });
        expect(loadGo(save)).toBe(true);
        expect(Object.is(Go.storedCycles, valid)).toBe(true);
      }
    });
  });

  describe("Legacy v3.0.1.gz GoSave Parity", () => {
    test("loading v3.0.1.gz after poisoning Session A restores exact GoSave fields with 0% serialization drift", async () => {
      const rawBytes = new Uint8Array(fs.readFileSync(V301_FIXTURE));
      const parsedFixture = await getParsedSaveData(rawBytes);
      assertBitburnerSaveObjectType(parsedFixture.data);
      const fixtureGoSave = parsedFixture.data.GoSave;
      expect(typeof fixtureGoSave).toBe("string");

      poisonSessionAGoState();
      expect(await loadGame(rawBytes)).toBe(true);

      expect(Go.previousGame).toBeNull();
      expect(Go.currentGame.ai).toBe(GoOpponent.Netburners);
      expect(Go.currentGame.cheatCount).toBe(1000);
      expect(Go.currentGame.cheatCountForWhite).toBe(1000);
      expect(Go.stats).toStrictEqual({});
      expect(Object.is(Go.storedCycles, 0)).toBe(true);
      expect(Go.moveOrCheatViaApi).toBe(false);

      // Re-serialized GoSave must be 100% byte-for-byte identical to v3.0.1.gz's GoSave
      expect(JSON.stringify(getGoSave())).toBe(fixtureGoSave);
      expect(caughtExceptionAlerts).toStrictEqual([]);
    });
  });

  describe("Adversarial Edge Cases — Finished-Game Promise Deadlock, loadStats/loadGame Validation Bypasses, Stats Aliasing & Pre-v2.6 Migration", () => {
    test("loading a finished game (previousPlayer === null) resolves post-load getNextTurn() immediately with gameOver and emits GoEvents", async () => {
      // Capture a genuine finished game via endGoGame()
      const finishedBoard = boardStateFromSimpleBoard(SAMPLE_5X5_CURRENT, GoOpponent.Daedalus, GoColor.white);
      finishedBoard.cheatCount = 2;
      finishedBoard.cheatCountForWhite = 6;
      finishedBoard.passCount = 2;
      endGoGame(finishedBoard);
      expect(Go.currentGame.previousPlayer).toBeNull();
      Go.storedCycles = 80;
      const finishedSaveJson = JSON.stringify(getGoSave());

      // Poison Session A with an active in-progress game & pending turn promise
      poisonSessionAGoState();
      const sessionAPendingWhite = getNextTurn(GoColor.white);

      const onGoEvent = jest.fn();
      const unsubscribe = GoEvents.subscribe(onGoEvent);
      try {
        expect(loadGo(finishedSaveJson)).toBe(true);
      } finally {
        unsubscribe();
      }

      expect(Go.currentGame.previousPlayer).toBeNull();
      expect(Go.currentGame.cheatCount).toBe(2);
      expect(Go.currentGame.cheatCountForWhite).toBe(6);
      expect(Go.storedCycles).toBe(80);
      // UI subscribers must be notified when loading a finished board
      expect(onGoEvent).toHaveBeenCalledTimes(1);

      // Session A's pending promise must settle with gameOver
      await expect(sessionAPendingWhite).resolves.toStrictEqual({
        type: GoPlayType.gameOver,
        x: null,
        y: null,
      });

      // Post-load getNextTurn() for both colors must resolve immediately with gameOver (never deadlock)
      const pendingSentinel = Symbol("pending");
      const blackOutcome = await Promise.race([
        getNextTurn(GoColor.black),
        Promise.resolve().then(() => pendingSentinel),
      ]);
      const whiteOutcome = await Promise.race([
        getNextTurn(GoColor.white),
        Promise.resolve().then(() => pendingSentinel),
      ]);
      expect(blackOutcome).toStrictEqual({ type: GoPlayType.gameOver, x: null, y: null });
      expect(whiteOutcome).toStrictEqual({ type: GoPlayType.gameOver, x: null, y: null });
    });

    test("loadStats() rejects non-object stats ([]) and non-finite/non-number nodePower (Infinity, booleans, null, strings, arrays) without corrupting Go.stats", () => {
      const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        const badNodePowerPayloads: readonly { label: string; rawStatsJson: string }[] = [
          { label: "top-level array stats []", rawStatsJson: "[]" },
          {
            label: "nodePower overflow Infinity (1e309)",
            rawStatsJson:
              '{"Netburners":{"wins":1,"losses":0,"nodes":10,"nodePower":1e309,"winStreak":1,"oldWinStreak":0,"highestWinStreak":1,"rep":0}}',
          },
          {
            label: "nodePower string 'Infinity'",
            rawStatsJson:
              '{"Netburners":{"wins":1,"losses":0,"nodes":10,"nodePower":"Infinity","winStreak":1,"oldWinStreak":0,"highestWinStreak":1,"rep":0}}',
          },
          {
            label: "nodePower boolean true",
            rawStatsJson:
              '{"Netburners":{"wins":1,"losses":0,"nodes":10,"nodePower":true,"winStreak":1,"oldWinStreak":0,"highestWinStreak":1,"rep":0}}',
          },
          {
            label: "nodePower boolean false",
            rawStatsJson:
              '{"Netburners":{"wins":1,"losses":0,"nodes":10,"nodePower":false,"winStreak":1,"oldWinStreak":0,"highestWinStreak":1,"rep":0}}',
          },
          {
            label: "nodePower null",
            rawStatsJson:
              '{"Netburners":{"wins":1,"losses":0,"nodes":10,"nodePower":null,"winStreak":1,"oldWinStreak":0,"highestWinStreak":1,"rep":0}}',
          },
          {
            label: "nodePower empty string ''",
            rawStatsJson:
              '{"Netburners":{"wins":1,"losses":0,"nodes":10,"nodePower":"","winStreak":1,"oldWinStreak":0,"highestWinStreak":1,"rep":0}}',
          },
          {
            label: "nodePower numeric string '50'",
            rawStatsJson:
              '{"Netburners":{"wins":1,"losses":0,"nodes":10,"nodePower":"50","winStreak":1,"oldWinStreak":0,"highestWinStreak":1,"rep":0}}',
          },
          {
            label: "nodePower empty array []",
            rawStatsJson:
              '{"Netburners":{"wins":1,"losses":0,"nodes":10,"nodePower":[],"winStreak":1,"oldWinStreak":0,"highestWinStreak":1,"rep":0}}',
          },
        ];

        for (const { label, rawStatsJson } of badNodePowerPayloads) {
          poisonSessionAGoState();
          const rawJson = `{"previousGame":null,"currentGame":{"ai":"Netburners","board":[".....",".....",".....",".....","....."],"previousBoard":"","previousPlayer":"White","cheatCount":0,"cheatCountForWhite":0,"passCount":0},"stats":${rawStatsJson},"storedCycles":0,"moveOrCheatViaApi":false}`;
          const loaded = loadGo(rawJson);
          expect({ label, loaded }).toStrictEqual({ label, loaded: false });
          expectDefaultGoState();
        }
      } finally {
        warnSpy.mockRestore();
        errSpy.mockRestore();
      }
    });

    test("loadCurrentGame() / loadPreviousGame() / loadStats() reject non-object game payloads, sanitize previousPlayer 'Empty' to null, and normalize -0 fields to +0", () => {
      const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        // Non-object previousGame values (including falsy false, 0, "" and truthy [], 123) must fail cleanly
        for (const badPrev of ["false", "0", '""', "[]", "123"]) {
          poisonSessionAGoState();
          const rawJson = `{"previousGame":${badPrev},"currentGame":{"ai":"Netburners","board":[".....",".....",".....",".....","....."],"previousBoard":"","previousPlayer":"White","cheatCount":0,"cheatCountForWhite":0,"passCount":0},"stats":{},"storedCycles":0,"moveOrCheatViaApi":false}`;
          expect({ badPrev, loaded: loadGo(rawJson) }).toStrictEqual({ badPrev, loaded: false });
          expectDefaultGoState();
        }

        // Non-object currentGame values must fail cleanly
        for (const badCurr of ["123", '"Netburners"', "[]", "true"]) {
          poisonSessionAGoState();
          const rawJson = `{"previousGame":null,"currentGame":${badCurr},"stats":{},"storedCycles":0,"moveOrCheatViaApi":false}`;
          expect({ badCurr, loaded: loadGo(rawJson) }).toStrictEqual({ badCurr, loaded: false });
          expectDefaultGoState();
        }
      } finally {
        warnSpy.mockRestore();
        errSpy.mockRestore();
      }

      // previousPlayer: "Empty" must NOT survive as GoColor.empty, and -0 numeric fields must normalize to +0
      poisonSessionAGoState();
      const negZeroAndEmptyPlayer =
        '{"previousGame":{"ai":"Daedalus","board":["O....",".X...","..O..",".....","....."],"previousPlayer":"Empty"},"currentGame":{"ai":"Netburners","board":[".....",".....",".....",".....","....."],"previousBoard":"","previousPlayer":"Empty","cheatCount":-0,"cheatCountForWhite":-0,"passCount":-0},"stats":{"Netburners":{"wins":-0,"losses":-0,"nodes":-0,"nodePower":-0,"winStreak":-0,"oldWinStreak":-0,"highestWinStreak":-0,"rep":-0}},"storedCycles":-0,"moveOrCheatViaApi":false}';
      expect(loadGo(negZeroAndEmptyPlayer)).toBe(true);
      expect(Go.currentGame.previousPlayer).toBeNull();
      expect(Go.previousGame?.previousPlayer).toBeNull();
      expect(Object.is(Go.currentGame.cheatCount, 0)).toBe(true);
      expect(Object.is(Go.currentGame.cheatCountForWhite, 0)).toBe(true);
      expect(Object.is(Go.currentGame.passCount, 0)).toBe(true);
      expect(Object.is(Go.storedCycles, 0)).toBe(true);
      const netStats = Go.stats[GoOpponent.Netburners];
      expect(netStats).toBeDefined();
      if (netStats) {
        expect(Object.is(netStats.wins, 0)).toBe(true);
        expect(Object.is(netStats.losses, 0)).toBe(true);
        expect(Object.is(netStats.nodes, 0)).toBe(true);
        expect(Object.is(netStats.nodePower, 0)).toBe(true);
        expect(Object.is(netStats.winStreak, 0)).toBe(true);
        expect(Object.is(netStats.oldWinStreak, 0)).toBe(true);
        expect(Object.is(netStats.highestWinStreak, 0)).toBe(true);
        expect(Object.is(netStats.rep, 0)).toBe(true);
      }
    });

    test("getGoSave() returns an isolated copy of stats and sanitizes corrupted in-memory cheatCount/cheatCountForWhite", () => {
      Go.stats = { [GoOpponent.Netburners]: makeOpponentStats({ wins: 3, rep: 500 }) };
      Go.currentGame.cheatCount = -5;
      Go.currentGame.cheatCountForWhite = Number.NaN;

      const saved = getGoSave();
      expect(Object.is(saved.currentGame.cheatCount, 0)).toBe(true);
      expect(Object.is(saved.currentGame.cheatCountForWhite, 0)).toBe(true);

      // Mutating returned save.stats (as SaveDataMigrationUtils.v2_60 does) must NOT mutate live Go.stats
      saved.stats[GoOpponent.Illuminati] = makeOpponentStats({ wins: 99, rep: 9999 });
      expect(Go.stats[GoOpponent.Illuminati]).toBeUndefined();
      expect(Go.stats[GoOpponent.Netburners]?.wins).toBe(3);
    });

    test("pre-v2.6 SaveDataMigrationUtils v2_60 migration (ver=37, missing GoSave, Player.go.stats) starts from clean reset Go state without leaking Session A or corrupting on bad stats", async () => {
      const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        // Case 1: Valid legacy Player.go.stats with favor -> rep migration after missing GoSave
        poisonSessionAGoState();
        expect(loadGo(undefined)).toBe(false);
        expectDefaultGoState();

        Object.assign(Player, {
          go: {
            stats: {
              [GoOpponent.Netburners]: {
                wins: 3,
                losses: 1,
                nodes: 40,
                nodePower: 25.5,
                winStreak: 2,
                oldWinStreak: 1,
                highestWinStreak: 2,
                favor: 2,
              },
            },
          },
        });

        await evaluateVersionCompatibility(37);
        expect("go" in Player).toBe(false);
        expect(Go.previousGame).toBeNull();
        expect(Object.is(Go.storedCycles, 0)).toBe(true);
        expect(Go.moveOrCheatViaApi).toBe(false);
        expect(Object.keys(Go.stats)).toStrictEqual([GoOpponent.Netburners]);
        expect(Go.stats[GoOpponent.Netburners]).toStrictEqual({
          wins: 3,
          losses: 1,
          nodes: 40,
          nodePower: 25.5,
          winStreak: 2,
          oldWinStreak: 1,
          highestWinStreak: 2,
          rep: 2 * (getMaxRep() / 200),
        });

        // Case 2: Corrupted legacy Player.go.stats (nodePower: Infinity) fails cleanly to empty Go.stats
        poisonSessionAGoState();
        expect(loadGo(undefined)).toBe(false);
        Object.assign(Player, {
          go: {
            stats: {
              [GoOpponent.Netburners]: {
                wins: 1,
                losses: 0,
                nodes: 10,
                nodePower: Number.POSITIVE_INFINITY,
                winStreak: 1,
                oldWinStreak: 0,
                highestWinStreak: 1,
                favor: 1,
              },
            },
          },
        });

        await evaluateVersionCompatibility(37);
        expect("go" in Player).toBe(false);
        expectDefaultGoState();
        expect(caughtExceptionAlerts).toStrictEqual([]);
      } finally {
        warnSpy.mockRestore();
        errSpy.mockRestore();
      }
    });

    test("reloading an in-progress White-turn practice board (ai=none, previousPlayer=Black) preserves storedCycles and cheatCountForWhite", () => {
      poisonSessionAGoState();
      const practiceSave = makeSerializedGoSave({
        previousGame: {
          ai: GoOpponent.none,
          board: SAMPLE_5X5_PREVIOUS,
          previousPlayer: null,
        },
        currentGame: {
          ai: GoOpponent.none,
          board: SAMPLE_5X5_CURRENT,
          previousBoard: EMPTY_5X5.join(""),
          previousPlayer: GoColor.black,
          cheatCount: 1,
          cheatCountForWhite: 4,
          passCount: 0,
        },
        storedCycles: 120,
        moveOrCheatViaApi: true,
      });

      expect(loadGo(practiceSave)).toBe(true);
      expect(Go.currentGame.previousPlayer).toBe(GoColor.black);
      expect(Go.currentGame.cheatCount).toBe(1);
      expect(Go.currentGame.cheatCountForWhite).toBe(4);
      expect(Go.storedCycles).toBe(120);
      expect(Go.moveOrCheatViaApi).toBe(true);

      // Reloading a second time must not double storedCycles
      expect(loadGo(practiceSave)).toBe(true);
      expect(Go.storedCycles).toBe(120);
      expect(Go.currentGame.cheatCountForWhite).toBe(4);
    });
  });
});
