import { FactionName, GoColor, GoOpponent } from "@enums";
import { Player } from "@player";
import { BitNodeMultipliers, replaceCurrentNodeMults } from "../../src/BitNode/BitNodeMultipliers";
import { joinFaction } from "../../src/Faction/FactionHelpers";
import { Factions } from "../../src/Faction/Factions";
import { GangConstants } from "../../src/Gang/data/Constants";
import {
  calculateMoneyGain,
  calculateReputationGain,
  calculateRespectGain,
  calculateWantedLevelGain,
} from "../../src/Gang/formulas/formulas";
import { GangMember } from "../../src/Gang/GangMember";
import { GangMemberTask } from "../../src/Gang/GangMemberTask";
import { simpleBoardFromBoard } from "../../src/Go/boardAnalysis/boardAnalysis";
import { Go } from "../../src/Go/Go";
import { Flags } from "../../src/NetscriptFunctions/Flags";
import { NetscriptGo } from "../../src/NetscriptFunctions/Go";
import {
  fixDoImportIssue,
  getMockedNetscriptContext,
  getNS,
  initGameEnvironment,
  setupBasicTestingEnvironment,
} from "../jest/Utilities";

fixDoImportIssue();

describe("Wave Q14-D: IPvGO validation & 19x19 testing board, Gang formulas NaN/Infinity/null safety, and ns.flags hardening", () => {
  const mockCtx = getMockedNetscriptContext();

  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    setupBasicTestingEnvironment();
    replaceCurrentNodeMults(new BitNodeMultipliers());
    Go.prestigeSourceFile();
    Player.sourceFiles.set(2, 3);
  });

  afterEach(() => {
    replaceCurrentNodeMults(new BitNodeMultipliers());
    jest.restoreAllMocks();
  });

  test("Q14-10: IPvGO rejects falsy/sparse board rows and mismatched priorBoardState cleanly, and setTestingBoardState accepts 19x19", () => {
    const nsGo = NetscriptGo();
    const valid5x5 = [".....", ".....", ".....", ".....", "....."];
    const valid7x7 = Array.from({ length: 7 }, () => ".".repeat(7));
    const valid19x19 = Array.from({ length: 19 }, () => ".".repeat(19));

    // 1. Falsy non-string rows and sparse arrays must throw clean Netscript badType (not raw TypeError)
    const sparseBoard = new Array(5);
    const badTypeBoards: unknown[] = [
      [0, ".....", ".....", ".....", "....."],
      [null, ".....", ".....", ".....", "....."],
      [undefined, ".....", ".....", ".....", "....."],
      [false, ".....", ".....", ".....", "....."],
      [Number.NaN, ".....", ".....", ".....", "....."],
      sparseBoard,
    ];
    for (const badBoard of badTypeBoards) {
      expect(() => nsGo.analysis.getValidMoves(mockCtx, badBoard)).toThrow(
        "Invalid boardState: Board must be an array of strings",
      );
      expect(() => nsGo.analysis.getChains(mockCtx, badBoard)).toThrow(
        "Invalid boardState: Board must be an array of strings",
      );
    }

    // 2. Empty-string row ("") is falsy but typeof === "string" -> must throw clean badShape
    const emptyRowBoard = ["", ".....", ".....", ".....", "....."];
    expect(() => nsGo.analysis.getValidMoves(mockCtx, emptyRowBoard)).toThrow(
      "Invalid boardState: Board must be a square",
    );

    // 3. Mismatched priorBoardState size (5x5 vs 7x7) must throw clean badShape
    expect(() => nsGo.analysis.getValidMoves(mockCtx, valid5x5, valid7x7)).toThrow(
      "Invalid boardState: Board must be a square",
    );

    // 4. setTestingBoardState accepts valid 19x19 board and initializes it cleanly
    valid19x19[0] = "X" + ".".repeat(18);
    expect(() => nsGo.analysis.setTestingBoardState(mockCtx, valid19x19, 6.5, true)).not.toThrow();
    expect(Go.currentGame.board).toHaveLength(19);
    expect(simpleBoardFromBoard(Go.currentGame.board)).toStrictEqual(valid19x19);
    expect(Go.currentGame.ai).toBe(GoOpponent.none);
    expect(Go.currentGame.komiOverride).toBe(6.5);
    expect(Go.currentGame.previousPlayer).toBe(GoColor.black);

    // 5. resetBoardState("No AI", 19) must STILL reject size 19 (preserving NetscriptGo.test.ts)
    expect(() => nsGo.resetBoardState(mockCtx, GoOpponent.none, 19)).toThrow(
      "Invalid subnet size requested (19), size must be 5, 7, 9, or 13",
    );

    // 6. getValidMoves(false) and getValidMoves(true) boolean shorthand work on current board,
    //    while non-boolean scalars (0, "", 1, "1") and getChains(false) throw badType
    nsGo.resetBoardState(mockCtx, GoOpponent.none, 5);
    const defaultMoves = nsGo.analysis.getValidMoves(mockCtx);
    const whiteMovesExplicit = nsGo.analysis.getValidMoves(mockCtx, undefined, undefined, true);
    expect(nsGo.analysis.getValidMoves(mockCtx, false)).toStrictEqual(defaultMoves);
    expect(nsGo.analysis.getValidMoves(mockCtx, true)).toStrictEqual(whiteMovesExplicit);

    for (const invalidScalar of [0, "", 1, "1"] as unknown[]) {
      expect(() => nsGo.analysis.getValidMoves(mockCtx, invalidScalar as string[] | boolean)).toThrow(
        "Invalid boardState: Board must be an array of strings",
      );
    }
    expect(() => nsGo.analysis.getChains(mockCtx, false as unknown as string[])).toThrow(
      "Invalid boardState: Board must be an array of strings",
    );

    // 7. Huge sparse array (2^32 - 1) is rejected in O(1) even under Object.prototype[0] pollution
    const hugeSparseBoard = new Array<string>(2 ** 32 - 1);
    const objProto = Object.prototype as Record<number, unknown>;
    objProto[0] = ".....";
    try {
      const startMs = Date.now();
      expect(() => nsGo.analysis.getValidMoves(mockCtx, hugeSparseBoard)).toThrow(
        "Invalid boardState: Board must be an array of strings",
      );
      expect(() => nsGo.analysis.getChains(mockCtx, hugeSparseBoard)).toThrow(
        "Invalid boardState: Board must be an array of strings",
      );
      expect(() => nsGo.analysis.getValidMoves(mockCtx, sparseBoard)).toThrow(
        "Invalid boardState: Board must be an array of strings",
      );
      expect(Date.now() - startMs).toBeLessThan(1000);
    } finally {
      delete objProto[0];
    }
  });

  test("Q14-11: Gang formulas reject null task.territory cleanly, avoid Infinity/NaN respect & money, and clamp negative reputation", () => {
    Player.karma = GangConstants.GangKarmaRequirement;
    joinFaction(Factions[FactionName.SlumSnakes]);
    const ns = getNS();
    ns.singularity.purchaseTor();
    ns.singularity.purchaseProgram("Formulas.exe");
    ns.gang.createGang(FactionName.SlumSnakes);
    ns.gang.recruitMember("Alice");

    const gangInfo = ns.gang.getGangInformation();
    const memberInfo = ns.gang.getMemberInformation("Alice");
    memberInfo.str = 200;
    memberInfo.def = 200;
    memberInfo.dex = 200;
    memberInfo.agi = 200;
    const validTask = ns.gang.getTaskStats("Mug People");

    // 1. task.territory = null / malformed throws clean Netscript TYPE error via ns.formulas.gang.*
    const nullTerritoryTask = { ...validTask, territory: null } as unknown as GangMemberTask;
    const missingFieldTerritoryTask = {
      ...validTask,
      territory: { money: 1, respect: 1 },
    } as unknown as GangMemberTask;

    for (const badTask of [nullTerritoryTask, missingFieldTerritoryTask]) {
      expect(() => ns.formulas.gang.respectGain(gangInfo, memberInfo, badTask)).toThrow(/TYPE/);
      expect(() => ns.formulas.gang.moneyGain(gangInfo, memberInfo, badTask)).toThrow(/TYPE/);
      expect(() => ns.formulas.gang.wantedLevelGain(gangInfo, memberInfo, badTask)).toThrow(/TYPE/);
      expect(() => ns.formulas.gang.reputationGain(gangInfo, memberInfo, badTask, 0, 1)).toThrow(/TYPE/);
    }

    // 2. Direct formula functions return 0 on null territory, negative/NaN gang.territory, and respect = 0 (no Infinity/NaN/1)
    const member = new GangMember("Bob");
    member.str = 200;
    member.def = 200;
    member.dex = 200;
    member.agi = 200;
    const mugTask = new GangMemberTask("Mug People", "desc", false, true, {
      baseRespect: 0.00005,
      baseWanted: 0.00005,
      baseMoney: 3.6,
      difficulty: 1,
      strWeight: 25,
      defWeight: 25,
      dexWeight: 25,
      agiWeight: 25,
      territory: { money: 1, respect: 1, wanted: 1 },
    });

    expect(calculateRespectGain({ respect: 100, territory: 0.5, wantedLevel: 1 }, member, nullTerritoryTask)).toBe(0);
    expect(calculateMoneyGain({ respect: 100, territory: 0.5, wantedLevel: 1 }, member, nullTerritoryTask)).toBe(0);
    expect(calculateWantedLevelGain({ respect: 100, territory: 0.5, wantedLevel: 1 }, member, nullTerritoryTask)).toBe(
      0,
    );

    for (const badTerritory of [-10, -4, -0.01, Number.NaN, Number.POSITIVE_INFINITY]) {
      const badGang = { respect: 0, territory: badTerritory, wantedLevel: 1 };
      expect(calculateRespectGain(badGang, member, mugTask)).toBe(0);
      expect(calculateMoneyGain(badGang, member, mugTask)).toBe(0);
      expect(calculateWantedLevelGain(badGang, member, mugTask)).toBe(0);
    }

    // 3. calculateReputationGain clamps negative favor < -100 to 0 and rejects non-finite inputs
    expect(calculateReputationGain(100, -200, 1)).toBe(0);
    expect(calculateReputationGain(100, -100, 1)).toBe(0);
    expect(calculateReputationGain(100, Number.NaN, 1)).toBe(0);
    expect(calculateReputationGain(100, Number.POSITIVE_INFINITY, 1)).toBe(0);
    expect(calculateReputationGain(Number.NaN, 50, 1)).toBe(0);
    expect(calculateReputationGain(-10, 50, 1)).toBe(0);
    expect(calculateReputationGain(100, 50, -1)).toBe(0);

    // Valid negative favor (-50) still reduces rep smoothly without clamping to 0
    expect(calculateReputationGain(75, -50, 1)).toBeCloseTo(0.5, 10);

    // 4. Vigilante Justice (negative baseWanted) still yields negative wanted level gain
    const vigilanteTask = new GangMemberTask("Vigilante Justice", "desc", false, true, {
      baseRespect: 0,
      baseWanted: -0.001,
      baseMoney: 0,
      difficulty: 1,
      hackWeight: 20,
      strWeight: 20,
      defWeight: 20,
      dexWeight: 20,
      agiWeight: 20,
      territory: { money: 0.9, respect: 0.9, wanted: 0.9 },
    });
    const wantedDelta = calculateWantedLevelGain(
      { respect: 100, territory: 0.5, wantedLevel: 10 },
      member,
      vigilanteTask,
    );
    expect(wantedDelta).toBeLessThan(0);

    // 5. Normal positive Gang formulas remain valid and finite
    const normalGang = { respect: 1000, territory: 0.5, wantedLevel: 1 };
    expect(calculateRespectGain(normalGang, member, mugTask)).toBeGreaterThan(0);
    expect(calculateMoneyGain(normalGang, member, mugTask)).toBeGreaterThan(0);
    expect(calculateWantedLevelGain(normalGang, member, mugTask)).toBeGreaterThan(0);
  });

  test("Q14-12: ns.flags validates malformed/sparse schemas cleanly and defines __proto__ as an own property without mutating prototype", () => {
    const parseEmpty = Flags([], false);

    // 1. Malformed and sparse schemas throw "flags schema passed in is invalid." (zero raw TypeError)
    const sparseSchema = new Array(1);
    const sparseInner: unknown[] = ["flag"];
    sparseInner.length = 2;
    const badSchemas: unknown[] = [
      null,
      "not-array",
      [null],
      [undefined],
      [[123, "a"]],
      [["", "a"]],
      [["onlyKey"]],
      sparseSchema,
      [sparseInner],
    ];
    for (const badSchema of badSchemas) {
      expect(() => parseEmpty(badSchema)).toThrow("flags schema passed in is invalid.");
    }

    // 2. ["__proto__", ["a"]] default assignment must NOT mutate Object.getPrototypeOf(ret)
    const defaultProtoFlags = Flags([], false)([["__proto__", ["a"]]]);
    expect(Object.getPrototypeOf(defaultProtoFlags)).toBe(Object.prototype);
    expect(Object.hasOwn(defaultProtoFlags, "__proto__")).toBe(true);
    expect(Object.getOwnPropertyDescriptor(defaultProtoFlags, "__proto__")?.value).toStrictEqual(["a"]);

    // 3. --__proto__ CLI argument must ALSO define own property without mutating prototype
    const cliProtoFlags = Flags(["--__proto__", "cli-val"], false)([["__proto__", ["a"]]]);
    expect(Object.getPrototypeOf(cliProtoFlags)).toBe(Object.prototype);
    expect(Object.hasOwn(cliProtoFlags, "__proto__")).toBe(true);
    expect(Object.getOwnPropertyDescriptor(cliProtoFlags, "__proto__")?.value).toStrictEqual(["cli-val"]);

    // 4. Normal short, long, boolean, number, array, default, and permissive flags remain identical
    const normalFlags = Flags(
      ["-n", "42", "--flag", "--list", "x", "--list", "y", "pos1"],
      false,
    )([
      ["n", 1],
      ["flag", false],
      ["list", []],
      ["def", "fallback"],
    ]);
    expect(normalFlags.n).toBe(42);
    expect(normalFlags.flag).toBe(true);
    expect(normalFlags.list).toStrictEqual(["x", "y"]);
    expect(normalFlags.def).toBe("fallback");
    expect(normalFlags._).toStrictEqual(["pos1"]);

    const permissiveFlags = Flags(["--unknown", "extra", "-a", "hello"], true)([["a", "init"]]);
    expect(permissiveFlags.a).toBe("hello");
    expect(permissiveFlags._).toStrictEqual(["--unknown", "extra"]);

    // 5. Huge sparse schema (2^32 - 1) rejected in O(1) even under Object.prototype[0] pollution
    const hugeSparseSchema = new Array(2 ** 32 - 1);
    const objProto = Object.prototype as Record<number, unknown>;
    objProto[0] = ["polluted", "val"];
    try {
      const startMs = Date.now();
      expect(() => parseEmpty(hugeSparseSchema)).toThrow("flags schema passed in is invalid.");
      expect(() => parseEmpty(sparseSchema)).toThrow("flags schema passed in is invalid.");
      expect(Date.now() - startMs).toBeLessThan(1000);
    } finally {
      delete objProto[0];
    }

    // 6. Getter-trap TOCTOU: schema elements are read only once (snapshotted during validation)
    let getterReads = 0;
    const getterSchema: unknown[] = [];
    Object.defineProperty(getterSchema, 0, {
      enumerable: true,
      configurable: true,
      get: () => {
        getterReads += 1;
        return getterReads === 1 ? ["toctou", "ok"] : null;
      },
    });
    const toctouFlags = parseEmpty(getterSchema);
    expect(getterReads).toBe(1);
    expect(toctouFlags.toctou).toBe("ok");

    // 7. Dash-prefixed default flag names are applied after key stripping so defaults are not mutated
    const dashDefaultFlags = parseEmpty([["-dash", "fallback"]]);
    expect(Object.hasOwn(dashDefaultFlags, "-dash")).toBe(true);
    expect(dashDefaultFlags["-dash"]).toBe("fallback");
    expect(Object.hasOwn(dashDefaultFlags, "dash")).toBe(false);
  });
});
