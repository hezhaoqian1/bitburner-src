import { CodingContractName } from "@enums";
import { CodingContract, CodingContractResult } from "../../src/CodingContract/Contract";
import { CodingContractTypes } from "../../src/CodingContract/ContractTypes";
import { fixDoImportIssue } from "../jest/Utilities";

fixDoImportIssue();

describe("Wave Q14-A: Coding Contracts sparse-array crash & non-finite validator hardening", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  test("Q14-1: MergeOverlappingIntervals rejects sparse arrays and non-finite bounds without crashing or burning tries", () => {
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    const def = CodingContractTypes[CodingContractName.MergeOverlappingIntervals];
    const contract = new CodingContract("q14a-merge.cct", CodingContractName.MergeOverlappingIntervals);
    const sampleData: [number, number][] = [
      [1, 3],
      [2, 5],
    ];
    contract.state = sampleData;

    const outerSparse = new Array(1);
    const trailingSparse: unknown[] = [[1, 5]];
    trailingSparse.length = 2;
    const innerSparse = [new Array(2)];
    const innerPartialSparse = [[1]];
    innerPartialSparse[0].length = 2;

    const badInputs: unknown[] = [
      outerSparse,
      trailingSparse,
      innerSparse,
      innerPartialSparse,
      [[Number.NaN, 5]],
      [[1, Number.NaN]],
      [[1, Number.POSITIVE_INFINITY]],
      [[Number.NEGATIVE_INFINITY, 5]],
      [[1, 5, 6]],
      [[]],
      null,
      "not-an-array",
    ];

    for (const bad of badInputs) {
      expect(def.validateAnswer(bad)).toBe(false);
      // Previously outerSparse passed validateAnswer and threw uncaught TypeError in solver!
      expect(() => contract.isSolution(bad)).not.toThrow();
      expect(contract.isSolution(bad).result).toBe(CodingContractResult.InvalidFormat);
      expect(() => def.solver(sampleData, bad as [number, number][])).not.toThrow();
      expect(def.solver(sampleData, bad as [number, number][])).toBe(false);
    }

    // Valid solutions and empty array validation remain intact
    expect(def.validateAnswer([])).toBe(true);
    expect(def.convertAnswer("")).toStrictEqual([]);
    expect(def.convertAnswer("[]")).toStrictEqual([]);
    expect(def.validateAnswer([[1, 5]])).toBe(true);
    expect(contract.isSolution([[1, 5]]).result).toBe(CodingContractResult.Success);
    expect(contract.isSolution([[1, 4]]).result).toBe(CodingContractResult.Failure);
  });

  test("Q14-2: SpiralizeMatrix rejects sparse arrays and non-finite numbers while preserving finite floats", () => {
    const def = CodingContractTypes[CodingContractName.SpiralizeMatrix];
    const contract = new CodingContract("q14a-spiral.cct", CodingContractName.SpiralizeMatrix);
    const sampleMatrix = [
      [1, 2],
      [3, 4],
    ];
    contract.state = sampleMatrix;

    const fullSparse = new Array(4);
    const holeSparse: unknown[] = [1, 2];
    holeSparse.length = 4;
    const midHole = [1, undefined, 4, 3];
    delete midHole[1];

    const badInputs: unknown[] = [
      fullSparse,
      holeSparse,
      midHole,
      [1, Number.NaN, 4, 3],
      [1, 2, Number.POSITIVE_INFINITY, 3],
      [Number.NEGATIVE_INFINITY, 2, 4, 3],
      null,
      123,
    ];

    for (const bad of badInputs) {
      expect(def.validateAnswer(bad)).toBe(false);
      expect(contract.isSolution(bad).result).toBe(CodingContractResult.InvalidFormat);
      expect(() => def.solver(sampleMatrix, bad as number[])).not.toThrow();
      expect(def.solver(sampleMatrix, bad as number[])).toBe(false);
    }

    // Must preserve finite float conversion tested by AnswerConversion.test.ts:120
    expect(def.validateAnswer([12.34])).toBe(true);
    expect(def.convertAnswer("12.34")).toStrictEqual([12.34]);
    expect(def.validateAnswer([])).toBe(true);
    expect(contract.isSolution([1, 2, 4, 3]).result).toBe(CodingContractResult.Success);
    expect(contract.isSolution([1, 2, 3, 4]).result).toBe(CodingContractResult.Failure);
  });

  test("Q14-3: FindAllValidMathExpressions, GenerateIPAddresses, and SanitizeParenthesesInExpression reject sparse arrays cleanly", () => {
    // 1. FindAllValidMathExpressions
    const mathDef = CodingContractTypes[CodingContractName.FindAllValidMathExpressions];
    const mathContract = new CodingContract("q14a-math.cct", CodingContractName.FindAllValidMathExpressions);
    const mathData: [string, number] = ["123", 6];
    mathContract.state = mathData;

    const mathSparseFull = new Array(2);
    const mathSparseHole: unknown[] = ["1+2+3"];
    mathSparseHole.length = 2;

    for (const bad of [mathSparseFull, mathSparseHole, [123], null]) {
      expect(mathDef.validateAnswer(bad)).toBe(false);
      expect(mathContract.isSolution(bad).result).toBe(CodingContractResult.InvalidFormat);
      expect(() => mathDef.solver(mathData, bad as string[])).not.toThrow();
      expect(mathDef.solver(mathData, bad as string[])).toBe(false);
    }
    expect(mathDef.validateAnswer([])).toBe(true);
    expect(mathContract.isSolution(["1+2+3", "1*2*3"]).result).toBe(CodingContractResult.Success);
    expect(mathContract.isSolution(["1+2+3"]).result).toBe(CodingContractResult.Failure);

    // 2. GenerateIPAddresses
    const ipDef = CodingContractTypes[CodingContractName.GenerateIPAddresses];
    const ipContract = new CodingContract("q14a-ip.cct", CodingContractName.GenerateIPAddresses);
    const ipData = "25525511135";
    ipContract.state = ipData;

    const ipSparseFull = new Array(2);
    const ipSparseHole: unknown[] = ["255.255.11.135"];
    ipSparseHole.length = 2;

    for (const bad of [ipSparseFull, ipSparseHole, [255], undefined]) {
      expect(ipDef.validateAnswer(bad)).toBe(false);
      expect(ipContract.isSolution(bad).result).toBe(CodingContractResult.InvalidFormat);
      expect(() => ipDef.solver(ipData, bad as string[])).not.toThrow();
      expect(ipDef.solver(ipData, bad as string[])).toBe(false);
    }
    expect(ipDef.validateAnswer([])).toBe(true);
    expect(ipContract.isSolution(["255.255.11.135", "255.255.111.35"]).result).toBe(CodingContractResult.Success);
    expect(ipContract.isSolution(["255.255.11.135"]).result).toBe(CodingContractResult.Failure);

    // 3. SanitizeParenthesesInExpression
    const parenDef = CodingContractTypes[CodingContractName.SanitizeParenthesesInExpression];
    const parenContract = new CodingContract("q14a-paren.cct", CodingContractName.SanitizeParenthesesInExpression);
    const parenData = "()())()";
    parenContract.state = parenData;

    const parenSparseFull = new Array(2);
    const parenSparseHole: unknown[] = ["()()()"];
    parenSparseHole.length = 2;

    for (const bad of [parenSparseFull, parenSparseHole, [null], {}]) {
      expect(parenDef.validateAnswer(bad)).toBe(false);
      expect(parenContract.isSolution(bad).result).toBe(CodingContractResult.InvalidFormat);
      expect(() => parenDef.solver(parenData, bad as string[])).not.toThrow();
      expect(parenDef.solver(parenData, bad as string[])).toBe(false);
    }
    expect(parenDef.validateAnswer([])).toBe(true);
    expect(parenDef.validateAnswer([""])).toBe(true);
    expect(parenContract.isSolution(["()()()", "(())()"]).result).toBe(CodingContractResult.Success);
    expect(parenContract.isSolution(["()()()"]).result).toBe(CodingContractResult.Failure);
  });
});
