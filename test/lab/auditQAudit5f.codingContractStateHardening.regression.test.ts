import fs from "node:fs";
import { CodingContractName } from "@enums";
import { CodingContract, CodingContractResult } from "../../src/CodingContract/Contract";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { prestigeDarknetState } from "../../src/DarkNet/models/DarknetStateStore";
import * as db from "../../src/db";
import { clearRecentScripts } from "../../src/Netscript/RecentScripts";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { NetscriptPorts } from "../../src/NetscriptPort";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { getParsedSaveData, getSaveData, loadGame } from "../../src/SaveObject";
import { GetServerOrThrow } from "../../src/Server/AllServers";
import { Server } from "../../src/Server/Server";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import type { ScriptFilePath } from "../../src/Paths/ScriptFilePath";
import { Settings } from "../../src/Settings/Settings";
import { Terminal } from "../../src/Terminal";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import * as FileUtils from "../../src/utils/FileUtils";
import { Replacer, Reviver } from "../../src/utils/GenericReviver";
import { encodeJsonSaveString } from "../../src/utils/SaveDataUtils";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

interface SerializedEnvelope {
  ctor: string;
  data: Record<string, unknown>;
}

describe("Wave Q-Audit-5F — CodingContract Non-Object Data Guard (P1-1) & Exhaustive State Hardening (P1-2)", () => {
  let savedSettings: typeof Settings | null = null;
  let savedTerminalHistory: typeof Terminal.outputHistory = [];

  beforeAll(() => {
    savedSettings = structuredClone(Settings);
    savedTerminalHistory = Terminal.outputHistory.slice();
    initGameEnvironment();
  });

  beforeEach(() => {
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    setupBasicTestingEnvironment();
    prestigeWorkerScripts();
    clearRecentScripts();
    cancelAllPendingSpawns();
    NetscriptPorts.clear();
    Settings.SuppressLoadPopups = true;
    Settings.SuppressSavedGameToast = true;
    Settings.SuppressErrorModals = true;
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    jest.spyOn(SnackbarEvents, "emit").mockImplementation(() => {});
    jest.spyOn(db, "save").mockResolvedValue(undefined);
    jest.spyOn(db, "load").mockResolvedValue(new Uint8Array([1]));
    jest.spyOn(FileUtils, "downloadContentAsFile").mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
    prestigeWorkerScripts();
    clearRecentScripts();
    cancelAllPendingSpawns();
    NetscriptPorts.clear();
    clearDarknet();
    prestigeDarknetState(true);
    Terminal.outputHistory = savedTerminalHistory.slice();
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
  });

  test("P1-1: non-object CodingContract data revives to null, BaseServer drops corrupt entries while keeping valid siblings, and loadGame() succeeds", async () => {
    const badPayloads: readonly unknown[] = [null, [], "bad", 123];

    // 1. Direct Reviver must return null without throwing TypeAssertionError
    for (const badData of badPayloads) {
      let revived: unknown = "unset";
      expect(() => {
        revived = JSON.parse(JSON.stringify({ ctor: "CodingContract", data: badData }), Reviver);
      }).not.toThrow();
      expect(revived).toBeNull();
    }

    // 2. Inside Server.contracts JSON, corrupt CodingContract entries are dropped and valid siblings survive
    const validBefore = new CodingContract("keep-before.cct", CodingContractName.FindLargestPrimeFactor);
    const validAfter = new CodingContract("keep-after.cct", CodingContractName.TotalWaysToSum);
    const server = new Server({ hostname: "test-srv", ip: "10.0.0.42", organizationName: "Test" });
    const serverEnv = JSON.parse(JSON.stringify(server, Replacer)) as SerializedEnvelope;
    serverEnv.data.contracts = [
      JSON.parse(JSON.stringify(validBefore, Replacer)) as SerializedEnvelope,
      { ctor: "CodingContract", data: null },
      { ctor: "CodingContract", data: [] },
      { ctor: "CodingContract", data: "bad" },
      { ctor: "CodingContract", data: 123 },
      JSON.parse(JSON.stringify(validAfter, Replacer)) as SerializedEnvelope,
    ];

    let revivedServer: unknown = null;
    expect(() => {
      revivedServer = JSON.parse(JSON.stringify(serverEnv), Reviver);
    }).not.toThrow();
    expect(revivedServer).toBeInstanceOf(Server);
    const srv = revivedServer as Server;
    expect(srv.contracts).toHaveLength(2);
    expect(srv.contracts[0].fn).toStrictEqual(validBefore.fn);
    expect(srv.contracts[0].type).toStrictEqual(validBefore.type);
    expect(srv.contracts[0].state).toStrictEqual(validBefore.state);
    expect(srv.contracts[1].fn).toStrictEqual(validAfter.fn);
    expect(srv.contracts[1].type).toStrictEqual(validAfter.type);
    expect(srv.contracts[1].state).toStrictEqual(validAfter.state);

    // 3. End-to-end loadGame() with non-object CodingContract in home.contracts succeeds cleanly
    const homeBefore = GetServerOrThrow(SpecialServers.Home);
    const sibling = new CodingContract("home-sibling.cct", CodingContractName.SubarrayWithMaximumSum);
    homeBefore.contracts.push(sibling);
    const baseSave = await getSaveData(true);
    const parsed = await getParsedSaveData(baseSave);
    const serversMap = JSON.parse(String(parsed.data.AllServersSave)) as Record<string, SerializedEnvelope>;
    const homeContracts = serversMap.home.data.contracts as unknown[];
    homeContracts.push(
      { ctor: "CodingContract", data: null },
      { ctor: "CodingContract", data: [] },
      { ctor: "CodingContract", data: "bad" },
      { ctor: "CodingContract", data: 123 },
    );
    parsed.data.AllServersSave = JSON.stringify(serversMap);
    const corruptSave = await encodeJsonSaveString(JSON.stringify({ ctor: "BitburnerSaveObject", data: parsed.data }));

    jest.spyOn(db, "load").mockResolvedValue(structuredClone(corruptSave));
    await expect(loadGame(corruptSave)).resolves.toStrictEqual(true);

    const homeAfter = GetServerOrThrow(SpecialServers.Home);
    expect(homeAfter.contracts).toHaveLength(1);
    expect(homeAfter.contracts[0].fn).toStrictEqual(sibling.fn);
    expect(homeAfter.contracts[0].state).toStrictEqual(sibling.state);
  });

  test("P1-2: all verified RangeError/NaN/hang/unsolvable corrupt contract states are rejected and regenerated into valid solvable contracts", () => {
    const corruptStateCases: Array<{
      label: string;
      type: CodingContractName;
      state: unknown;
      sampleAnswer: unknown;
    }> = [
      // TotalWaysToSum
      { label: "TotalWaysToSum negative", type: CodingContractName.TotalWaysToSum, state: -5, sampleAnswer: 1 },
      { label: "TotalWaysToSum non-integer", type: CodingContractName.TotalWaysToSum, state: 1.5, sampleAnswer: 1 },
      { label: "TotalWaysToSum OOM cap", type: CodingContractName.TotalWaysToSum, state: 100_000, sampleAnswer: 1 },
      // TotalWaysToSumII
      {
        label: "TotalWaysToSumII negative target",
        type: CodingContractName.TotalWaysToSumII,
        state: [-2, [1, 2]],
        sampleAnswer: 1,
      },
      {
        label: "TotalWaysToSumII non-integer target",
        type: CodingContractName.TotalWaysToSumII,
        state: [1.5, [1, 2]],
        sampleAnswer: 1,
      },
      {
        label: "TotalWaysToSumII negative coin (NaN)",
        type: CodingContractName.TotalWaysToSumII,
        state: [10, [-1]],
        sampleAnswer: 1,
      },
      {
        label: "TotalWaysToSumII fractional coin (NaN)",
        type: CodingContractName.TotalWaysToSumII,
        state: [10, [0.5]],
        sampleAnswer: 1,
      },
      // UniquePathsInAGridI
      {
        label: "UniquePathsInAGridI fractional rows",
        type: CodingContractName.UniquePathsInAGridI,
        state: [1.5, 2],
        sampleAnswer: 1,
      },
      {
        label: "UniquePathsInAGridI OOM dims",
        type: CodingContractName.UniquePathsInAGridI,
        state: [5000, 5000],
        sampleAnswer: 1,
      },
      // TotalPrimesInRange
      {
        label: "TotalPrimesInRange reversed bounds",
        type: CodingContractName.TotalPrimesInRange,
        state: [10, 5],
        sampleAnswer: 0,
      },
      {
        label: "TotalPrimesInRange [0, 0]",
        type: CodingContractName.TotalPrimesInRange,
        state: [0, 0],
        sampleAnswer: 0,
      },
      {
        label: "TotalPrimesInRange [0, -1]",
        type: CodingContractName.TotalPrimesInRange,
        state: [0, -1],
        sampleAnswer: 0,
      },
      {
        label: "TotalPrimesInRange fractional low",
        type: CodingContractName.TotalPrimesInRange,
        state: [1.5, 5],
        sampleAnswer: 0,
      },
      {
        label: "TotalPrimesInRange OOM span",
        type: CodingContractName.TotalPrimesInRange,
        state: [0, 5e7],
        sampleAnswer: 0,
      },
      // AlgorithmicStockTraderIV
      {
        label: "AlgorithmicStockTraderIV negative k",
        type: CodingContractName.AlgorithmicStockTraderIV,
        state: [-2, [1, 2, 3]],
        sampleAnswer: 0,
      },
      {
        label: "AlgorithmicStockTraderIV fractional k",
        type: CodingContractName.AlgorithmicStockTraderIV,
        state: [1.5, [1, 2, 3]],
        sampleAnswer: 0,
      },
      // MinimumPathSumInATriangle
      {
        label: "MinimumPathSumInATriangle non-triangular (NaN)",
        type: CodingContractName.MinimumPathSumInATriangle,
        state: [[1, 2], [3]],
        sampleAnswer: 1,
      },
      // HammingCodesEncodedBinaryToInteger
      {
        label: "HammingDecode empty string (NaN)",
        type: CodingContractName.HammingCodesEncodedBinaryToInteger,
        state: "",
        sampleAnswer: 0,
      },
      {
        label: "HammingDecode too-short string (NaN)",
        type: CodingContractName.HammingCodesEncodedBinaryToInteger,
        state: "01",
        sampleAnswer: 0,
      },
      {
        label: "HammingDecode non-binary string (NaN)",
        type: CodingContractName.HammingCodesEncodedBinaryToInteger,
        state: "abc",
        sampleAnswer: 0,
      },
      // HammingCodesIntegerToEncodedBinary
      {
        label: "HammingEncode negative integer (NaN output)",
        type: CodingContractName.HammingCodesIntegerToEncodedBinary,
        state: -8,
        sampleAnswer: "0000",
      },
      {
        label: "HammingEncode fractional number (NaN output)",
        type: CodingContractName.HammingCodesIntegerToEncodedBinary,
        state: 1.5,
        sampleAnswer: "0000",
      },
      // FindLargestPrimeFactor
      {
        label: "FindLargestPrimeFactor 1e30 hang",
        type: CodingContractName.FindLargestPrimeFactor,
        state: 1e30,
        sampleAnswer: 2,
      },
      {
        label: "FindLargestPrimeFactor negative",
        type: CodingContractName.FindLargestPrimeFactor,
        state: -5,
        sampleAnswer: 2,
      },
      {
        label: "FindLargestPrimeFactor fractional",
        type: CodingContractName.FindLargestPrimeFactor,
        state: 1.5,
        sampleAnswer: 2,
      },
      // Additional audited contract holes
      {
        label: "Proper2ColoringOfAGraph 0 vertices",
        type: CodingContractName.Proper2ColoringOfAGraph,
        state: [0, []],
        sampleAnswer: [],
      },
      {
        label: "UniquePathsInAGridII non-binary cell",
        type: CodingContractName.UniquePathsInAGridII,
        state: [
          [0, 2],
          [0, 0],
        ],
        sampleAnswer: 1,
      },
      {
        label: "ShortestPathInAGrid non-binary cell",
        type: CodingContractName.ShortestPathInAGrid,
        state: [
          [0, 2],
          [0, 0],
        ],
        sampleAnswer: "RD",
      },
      {
        label: "LargestRectangleInAMatrix all-ones unsolvable",
        type: CodingContractName.LargestRectangleInAMatrix,
        state: [
          [1, 1],
          [1, 1],
        ],
        sampleAnswer: [
          [0, 0],
          [0, 0],
        ],
      },
      {
        label: "FindAllValidMathExpressions non-digit/exponential hang",
        type: CodingContractName.FindAllValidMathExpressions,
        state: ["12345678901234567890", 5],
        sampleAnswer: [],
      },
      {
        label: "SanitizeParenthesesInExpression exponential hang length",
        type: CodingContractName.SanitizeParenthesesInExpression,
        state: "(".repeat(40),
        sampleAnswer: [""],
      },
      {
        label: "EncryptionICaesarCipher fractional shift",
        type: CodingContractName.EncryptionICaesarCipher,
        state: ["HELLO", 1.5],
        sampleAnswer: "HELLO",
      },
      {
        label: "EncryptionICaesarCipher out-of-range shift",
        type: CodingContractName.EncryptionICaesarCipher,
        state: ["HELLO", 100],
        sampleAnswer: "HELLO",
      },
    ];

    for (const tc of corruptStateCases) {
      const revived: unknown = JSON.parse(
        JSON.stringify({ ctor: "CodingContract", data: { fn: "corrupt.cct", type: tc.type, state: tc.state } }),
        Reviver,
      );
      expect(revived).toBeInstanceOf(CodingContract);
      const contract = revived as CodingContract;
      expect(contract.type).toStrictEqual(tc.type);
      // Assert regeneration BEFORE invoking solver so hang payloads (e.g. 1e30) fail fast if unguarded
      expect(contract.state).not.toStrictEqual(tc.state);

      expect(() => contract.getData()).not.toThrow();
      expect(() => contract.getDescription()).not.toThrow();
      expect(() => contract.isSolution(tc.sampleAnswer)).not.toThrow();

      const answer = contract.getAnswer();
      if (answer !== null) {
        expect(contract.isSolution(answer).result).toStrictEqual(CodingContractResult.Success);
      }
    }
  });

  test("Property check: all 30 CodingContractName types x 20 generated instances (600 contracts) roundtrip through Reviver with 0 false regenerations", () => {
    const allTypes = Object.values(CodingContractName);
    expect(allTypes).toHaveLength(30);

    let totalChecked = 0;
    for (const type of allTypes) {
      for (let i = 0; i < 20; ++i) {
        const original = new CodingContract(`prop-${i}.cct`, type);
        const originalState = structuredClone(original.state);
        const revived: unknown = JSON.parse(JSON.stringify(original, Replacer), Reviver);

        expect(revived).toBeInstanceOf(CodingContract);
        const contract = revived as CodingContract;
        expect(contract.type).toStrictEqual(type);
        expect(contract.state).toStrictEqual(originalState);
        expect(() => contract.getData()).not.toThrow();
        expect(typeof contract.getDescription()).toStrictEqual("string");

        const answer = contract.getAnswer();
        if (answer !== null) {
          expect(contract.isSolution(answer).result).toStrictEqual(CodingContractResult.Success);
        } else if (type === CodingContractName.SquareRoot) {
          const srState = contract.state as [string, string];
          expect(contract.isSolution(srState[0]).result).toStrictEqual(CodingContractResult.Success);
        }
        ++totalChecked;
      }
    }
    expect(totalChecked).toStrictEqual(600);
  });

  test("Real legacy save (v3.0.1.gz) E2E: injecting null-data + hang/OOM/RangeError/NaN contracts loads cleanly & quickly with all valid data preserved", async () => {
    const rawBytes = new Uint8Array(fs.readFileSync("test/jest/save-files/v3.0.1.gz"));
    const parsed = await getParsedSaveData(rawBytes);
    const serversMap = JSON.parse(String(parsed.data.AllServersSave)) as Record<string, SerializedEnvelope>;
    const homeEnv = serversMap.home;
    const homeContracts: unknown[] = Array.isArray(homeEnv.data.contracts)
      ? (homeEnv.data.contracts as unknown[]).slice()
      : [];
    const preExistingCount = homeContracts.length;

    const validSibling = new CodingContract("valid-sibling.cct", CodingContractName.SubarrayWithMaximumSum);
    const validSiblingState = structuredClone(validSibling.state);

    const corruptPayloads = [
      {
        fn: "hang-prime.cct",
        type: CodingContractName.FindLargestPrimeFactor,
        badState: 1e30 as unknown,
      },
      {
        fn: "oom-sum.cct",
        type: CodingContractName.TotalWaysToSum,
        badState: 1e9 as unknown,
      },
      {
        fn: "range-primes.cct",
        type: CodingContractName.TotalPrimesInRange,
        badState: [10, 5] as unknown,
      },
      {
        fn: "nan-triangle.cct",
        type: CodingContractName.MinimumPathSumInATriangle,
        badState: [[1, 2], [3]] as unknown,
      },
    ];

    homeContracts.push(
      JSON.parse(JSON.stringify(validSibling, Replacer)) as SerializedEnvelope,
      { ctor: "CodingContract", data: null },
      ...corruptPayloads.map(({ fn, type, badState }) => ({
        ctor: "CodingContract",
        data: { fn, type, state: badState },
      })),
    );
    homeEnv.data.contracts = homeContracts;
    parsed.data.AllServersSave = JSON.stringify(serversMap);

    const mutatedSave = await encodeJsonSaveString(JSON.stringify({ ctor: "BitburnerSaveObject", data: parsed.data }));
    jest.spyOn(db, "load").mockResolvedValue(structuredClone(mutatedSave));

    const startMs = performance.now();
    await expect(loadGame(mutatedSave)).resolves.toStrictEqual(true);

    const homeAfter = GetServerOrThrow(SpecialServers.Home);
    // Existing v3.0.1.gz data survived intact
    expect(homeAfter.scripts.get("foo.js" as ScriptFilePath)?.code).toStrictEqual("foo");
    // data: null entry dropped; valid sibling + 4 regenerated corrupt-state contracts remain
    expect(homeAfter.contracts).toHaveLength(preExistingCount + 1 + corruptPayloads.length);

    const revivedSibling = homeAfter.contracts.find((c) => c.fn === validSibling.fn);
    expect(revivedSibling).toBeInstanceOf(CodingContract);
    expect(revivedSibling?.state).toStrictEqual(validSiblingState);

    for (const { fn, type, badState } of corruptPayloads) {
      const regenerated = homeAfter.contracts.find((c) => c.fn === fn);
      expect(regenerated).toBeInstanceOf(CodingContract);
      if (!regenerated) {
        throw new Error(`Expected regenerated contract ${fn}`);
      }
      expect(regenerated.type).toStrictEqual(type);
      expect(regenerated.state).not.toStrictEqual(badState);
      expect(() => regenerated.getData()).not.toThrow();
      expect(typeof regenerated.getDescription()).toStrictEqual("string");
      expect(() => regenerated.isSolution(0)).not.toThrow();
      const answer = regenerated.getAnswer();
      expect(answer).not.toBeNull();
      expect(regenerated.isSolution(answer).result).toStrictEqual(CodingContractResult.Success);
    }

    const elapsedMs = performance.now() - startMs;
    expect(elapsedMs).toBeLessThan(10_000);
  });
});
