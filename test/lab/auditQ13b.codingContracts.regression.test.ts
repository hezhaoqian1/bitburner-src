import { CodingContractName } from "@enums";
import { Player } from "@player";
import { CodingContract, CodingContractResult, CodingContractRewardType } from "../../src/CodingContract/Contract";
import { CodingContractTypes } from "../../src/CodingContract/ContractTypes";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { fixDoImportIssue, getNS, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

describe("Wave Q13-B — Coding Contracts Deep Fixes (Q13-4, Q13-5, Q13-6, Q13-B4)", () => {
  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    setupBasicTestingEnvironment();
  });

  describe("Q13-4: Proper 2-Coloring of a Graph enforces answer.length === data[0]", () => {
    const cct = CodingContractTypes[CodingContractName.Proper2ColoringOfAGraph];

    test("rejects truncated, empty-on-0-edge, and overlong arrays while accepting valid 2-colorings and [] on non-bipartite graphs", () => {
      const bipartite: [number, [number, number][]] = [
        4,
        [
          [0, 2],
          [0, 3],
          [1, 2],
          [1, 3],
        ],
      ];

      // Truncated & overlong arrays must be rejected
      expect(cct.solver(bipartite, [0, 0])).toBe(false);
      expect(cct.solver(bipartite, [0, 0, 1, 1, 0])).toBe(false);
      expect(cct.solver(bipartite, [])).toBe(false);

      // Valid full 2-colorings remain accepted
      expect(cct.solver(bipartite, [0, 0, 1, 1])).toBe(true);
      expect(cct.solver(bipartite, [1, 1, 0, 0])).toBe(true);

      // Zero-edge graph with 4 vertices must reject [] and accept full 4-vertex coloring
      const noEdges: [number, [number, number][]] = [4, []];
      expect(cct.solver(noEdges, [])).toBe(false);
      expect(cct.solver(noEdges, [0, 1])).toBe(false);
      expect(cct.solver(noEdges, [0, 1, 0, 1])).toBe(true);

      // Non-bipartite odd cycle still accepts [] and rejects non-empty arrays
      const triangle: [number, [number, number][]] = [
        3,
        [
          [0, 1],
          [0, 2],
          [1, 2],
        ],
      ];
      expect(cct.solver(triangle, [])).toBe(true);
      expect(cct.solver(triangle, [0, 1, 0])).toBe(false);

      // Sparse arrays with holes must fail BOTH validateAnswer and solver (JS .some() skips holes!)
      const sparseBipartite = [0, 0] as (0 | 1)[];
      sparseBipartite.length = 4;
      expect(cct.validateAnswer(sparseBipartite)).toBe(false);
      expect(cct.solver(bipartite, sparseBipartite)).toBe(false);

      const allHoles = new Array(4) as (0 | 1)[];
      expect(cct.validateAnswer(allHoles)).toBe(false);
      expect(cct.solver(noEdges, allHoles)).toBe(false);

      // Degenerate 0-vertex graph accepts [] and rejects [0]
      const emptyGraph: [number, [number, number][]] = [0, []];
      expect(cct.solver(emptyGraph, [])).toBe(true);
      expect(cct.solver(emptyGraph, [0])).toBe(false);
    });
  });

  describe("Q13-5: Largest Rectangle in a Matrix rejects non-integer & NaN coordinates", () => {
    const cct = CodingContractTypes[CodingContractName.LargestRectangleInAMatrix];

    test("rejects fractional crash, fractional area-cheat, and NaN/Infinity without throwing or burning tries", () => {
      // Matrix where max zero-rectangle area is 3 (row 1: [0, 0, 0])
      const matrix: (0 | 1)[][] = [
        [0, 1, 0],
        [0, 0, 0],
      ];

      // 1. Fractional row index: previously threw TypeError on state[0.5].slice(...)
      const fracRow: [[number, number], [number, number]] = [
        [0.5, 0],
        [1, 1],
      ];
      expect(cct.validateAnswer(fracRow)).toBe(false);
      expect(() => cct.solver(matrix, fracRow)).not.toThrow();
      expect(cct.solver(matrix, fracRow)).toBe(false);

      // 2. Fractional area-cheat: [[0,0],[1,0.5]] had slice(0, 1.5)->slice(0,1) (all 0s) and area 2*1.5 = 3!
      const areaCheat: [[number, number], [number, number]] = [
        [0, 0],
        [1, 0.5],
      ];
      expect(cct.validateAnswer(areaCheat)).toBe(false);
      expect(cct.solver(matrix, areaCheat)).toBe(false);

      // 3. NaN & Infinity coordinates
      const nanCoords: [[number, number], [number, number]] = [
        [Number.NaN, 0],
        [0, 0],
      ];
      const infCoords: [[number, number], [number, number]] = [
        [0, Infinity],
        [0, 0],
      ];
      expect(cct.validateAnswer(nanCoords)).toBe(false);
      expect(cct.validateAnswer(infCoords)).toBe(false);
      expect(cct.solver(matrix, nanCoords)).toBe(false);
      expect(cct.solver(matrix, infCoords)).toBe(false);

      // 4. Sparse arrays with holes must fail validateAnswer, solver (no throw), and isSolution (InvalidFormat, 0 tries)
      const sparseOuter = new Array(2) as unknown as [[number, number], [number, number]];
      const sparseInnerBoth = [new Array(2), new Array(2)] as unknown as [[number, number], [number, number]];
      const halfSparseRow = [0] as unknown as [number, number];
      halfSparseRow.length = 2;
      const halfSparse = [halfSparseRow, [1, 1]] as unknown as [[number, number], [number, number]];

      const contract = new CodingContract(
        "q13b-rect.cct",
        CodingContractName.LargestRectangleInAMatrix,
        { type: CodingContractRewardType.Money },
        1,
      );
      contract.state = matrix;
      Player.getHomeComputer().contracts.push(contract);
      const ns = getNS(SpecialServers.Home);

      for (const sparseAnswer of [sparseOuter, sparseInnerBoth, halfSparse]) {
        expect(cct.validateAnswer(sparseAnswer)).toBe(false);
        expect(() => cct.solver(matrix, sparseAnswer)).not.toThrow();
        expect(cct.solver(matrix, sparseAnswer)).toBe(false);
        expect(contract.isSolution(sparseAnswer).result).toBe(CodingContractResult.InvalidFormat);
      }

      // 5. End-to-end CodingContract & Netscript attempt: invalid format burns 0 tries; valid integer answer succeeds
      expect(contract.isSolution(areaCheat).result).toBe(CodingContractResult.InvalidFormat);
      expect(contract.isSolution(nanCoords).result).toBe(CodingContractResult.InvalidFormat);
      expect(() => ns.codingcontract.attempt(areaCheat, contract.fn, SpecialServers.Home)).toThrow(
        /not in the right format/,
      );
      expect(contract.tries).toBe(0);
      expect(
        contract.isSolution([
          [1, 0],
          [1, 2],
        ]).result,
      ).toBe(CodingContractResult.Success);
    });
  });

  describe("Q13-6: Contract.isValid rejects non-finite numbers & handles Symbol/null-proto; SquareRoot rejects blank strings", () => {
    test("numeric contracts reject NaN, ±Infinity, and non-numeric strings as InvalidFormat without burning tries, and survive Symbol/null-proto", () => {
      const home = Player.getHomeComputer();
      const contract = new CodingContract(
        "q13b-prime.cct",
        CodingContractName.FindLargestPrimeFactor,
        { type: CodingContractRewardType.Money },
        1,
      );
      home.contracts.push(contract);
      const ns = getNS(SpecialServers.Home);

      for (const badAnswer of [Number.NaN, Infinity, -Infinity, "not-a-number", ""]) {
        expect(contract.isValid(badAnswer).success).toBe(false);
        expect(contract.isSolution(badAnswer).result).toBe(CodingContractResult.InvalidFormat);
        expect(() => ns.codingcontract.attempt(badAnswer as never, contract.fn, SpecialServers.Home)).toThrow(
          /not in the right format/,
        );
      }
      expect(contract.tries).toBe(0);

      // Adversarial values that throw on template-literal coercion or Symbol.toStringTag must NOT crash isValid()
      const nullProto: unknown = Object.create(null);
      const throwingToString = {
        toString(): string {
          throw new Error("cannot stringify");
        },
      };
      const throwingValueOf = {
        toString: null,
        valueOf(): number {
          throw new Error("cannot valueOf");
        },
      };
      const throwingToStringTag = {
        toString(): string {
          throw new Error("cannot stringify");
        },
        get [Symbol.toStringTag](): string {
          throw new Error("cannot read toStringTag");
        },
      };
      for (const weirdVal of [Symbol("cct"), nullProto, throwingToString, throwingValueOf, throwingToStringTag, 42n]) {
        expect(() => contract.isValid(weirdVal)).not.toThrow();
        const res = contract.isValid(weirdVal);
        expect(res.success).toBe(false);
      }
      expect(contract.tries).toBe(0);

      // All 14 numeric contracts reject NaN and ±Infinity via Contract.isValid()
      const numericContracts = (Object.values(CodingContractName) as CodingContractName[]).filter((name) =>
        CodingContractTypes[name].validateAnswer(0),
      );
      expect(numericContracts.length).toBeGreaterThanOrEqual(14);
      for (const name of numericContracts) {
        const numericCct = new CodingContract("q13b-num.cct", name);
        for (const nonFinite of [Number.NaN, Infinity, -Infinity]) {
          expect(numericCct.isValid(nonFinite).success).toBe(false);
          expect(numericCct.isSolution(nonFinite).result).toBe(CodingContractResult.InvalidFormat);
        }
      }
    });

    test("SquareRoot rejects blank/whitespace and non-integer strings as InvalidFormat (0 tries burned) while preserving '0' and valid answers", () => {
      const home = Player.getHomeComputer();
      const contract = new CodingContract(
        "q13b-sqrt.cct",
        CodingContractName.SquareRoot,
        { type: CodingContractRewardType.Money },
        1,
      );
      contract.state = ["12345678901234567890", "0"];
      home.contracts.push(contract);
      const ns = getNS(SpecialServers.Home);

      const sqrtCct = CodingContractTypes[CodingContractName.SquareRoot];
      expect(sqrtCct.convertAnswer("")).toBeNull();
      expect(sqrtCct.convertAnswer("   \t\n ")).toBeNull();
      expect(sqrtCct.convertAnswer("0")).toBe(0n);

      for (const badStr of ["", "   ", "\t\n", "12.5", "abc"]) {
        expect(contract.isValid(badStr).success).toBe(false);
        expect(contract.isSolution(badStr).result).toBe(CodingContractResult.InvalidFormat);
        expect(() => ns.codingcontract.attempt(badStr, contract.fn, SpecialServers.Home)).toThrow(
          /not in the right format/,
        );
      }
      expect(contract.tries).toBe(0);

      // Valid padded string and BigInt succeed
      expect(contract.isSolution("  12345678901234567890  ").result).toBe(CodingContractResult.Success);
      expect(contract.isSolution(12345678901234567890n).result).toBe(CodingContractResult.Success);
    });
  });

  describe("Q13-B4: Compression I: RLE Compression accepts all valid minimum-length splits", () => {
    const cct = CodingContractTypes[CodingContractName.CompressionIRLECompression];

    test("accepts alternative minimal splits (e.g. 9z8z2z, 7z6z6z, 5z5z) and rejects non-minimal, invalid-digit, or mis-decoding answers", () => {
      const nineteenZs = "z".repeat(19);
      expect(cct.solver(nineteenZs, "9z9z1z")).toBe(true);
      expect(cct.solver(nineteenZs, "9z8z2z")).toBe(true);
      expect(cct.solver(nineteenZs, "7z6z6z")).toBe(true);

      // Non-minimal, wrong decode, invalid digit ('0', letter, fullwidth), odd length -> false
      expect(cct.solver(nineteenZs, "5z5z5z4z")).toBe(false);
      expect(cct.solver(nineteenZs, "9z9z2z")).toBe(false);
      expect(cct.solver(nineteenZs, "9z9z0z")).toBe(false);
      expect(cct.solver(nineteenZs, "az9z9z")).toBe(false);
      expect(cct.solver(nineteenZs, "9z9z1")).toBe(false);
      expect(cct.solver("a", "１a")).toBe(false);

      // 10-char run: both 9z1z and 5z5z valid; 0z9z rejected
      const tenZs = "z".repeat(10);
      expect(cct.solver(tenZs, "9z1z")).toBe(true);
      expect(cct.solver(tenZs, "5z5z")).toBe(true);
      expect(cct.solver(tenZs, "0z9z")).toBe(false);

      // Digits inside plaintext
      expect(cct.solver("111112333", "511233")).toBe(true);
      expect(cct.solver("111112333", "31211233")).toBe(false);

      // Empty plaintext
      expect(cct.solver("", "")).toBe(true);
      expect(cct.solver("", "0a")).toBe(false);
    });
  });
});
