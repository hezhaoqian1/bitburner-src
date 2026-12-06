import { CodingContractName } from "@enums";
import { Player } from "@player";
import { CodingContract, CodingContractResult } from "../../src/CodingContract/Contract";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { prestigeDarknetState } from "../../src/DarkNet/models/DarknetStateStore";
import * as db from "../../src/db";
import { clearRecentScripts } from "../../src/Netscript/RecentScripts";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { NetscriptPorts } from "../../src/NetscriptPort";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { getParsedSaveData, getSaveData, loadGame } from "../../src/SaveObject";
import { Settings } from "../../src/Settings/Settings";
import { Terminal } from "../../src/Terminal";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import * as FileUtils from "../../src/utils/FileUtils";
import { Reviver } from "../../src/utils/GenericReviver";
import { encodeJsonSaveString } from "../../src/utils/SaveDataUtils";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

interface SerializedEnvelope {
  ctor: string;
  data: Record<string, unknown>;
}

describe("Wave Q-Audit-5D — CodingContract State Validation (5D-1) & Work Reviver Non-Object Guards (5D-2)", () => {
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

  test("Audit-5D-1: CodingContract.jsonReviver regenerates corrupt/mismatched state or legacy data while preserving valid contract states verbatim", () => {
    const corruptCases: Array<{
      label: string;
      payload: Record<string, unknown>;
      sampleAnswer: unknown;
    }> = [
      {
        label: "SquareRoot with non-BigInt string tuple",
        payload: { fn: "sr-bad.cct", type: CodingContractName.SquareRoot, state: ["not-a-bigint", "0"] },
        sampleAnswer: "1",
      },
      {
        label: "SquareRoot with numeric legacy data",
        payload: { fn: "sr-legacy.cct", type: CodingContractName.SquareRoot, data: 123 },
        sampleAnswer: "1",
      },
      {
        label: "ShortestPathInAGrid with string state",
        payload: { fn: "grid-str.cct", type: CodingContractName.ShortestPathInAGrid, state: "bad" },
        sampleAnswer: "R",
      },
      {
        label: "ShortestPathInAGrid with empty array state",
        payload: { fn: "grid-empty.cct", type: CodingContractName.ShortestPathInAGrid, state: [] },
        sampleAnswer: "R",
      },
      {
        label: "EncryptionIIVigenereCipher with non-string elements",
        payload: { fn: "vig-bad.cct", type: CodingContractName.EncryptionIIVigenereCipher, state: [123, null] },
        sampleAnswer: "ABC",
      },
      {
        label: "EncryptionIIVigenereCipher with empty keyword",
        payload: { fn: "vig-empty-key.cct", type: CodingContractName.EncryptionIIVigenereCipher, state: ["HELLO", ""] },
        sampleAnswer: "ABC",
      },
    ];

    for (const tc of corruptCases) {
      const revived: unknown = JSON.parse(JSON.stringify({ ctor: "CodingContract", data: tc.payload }), Reviver);
      expect(revived).toBeInstanceOf(CodingContract);
      const contract = revived as CodingContract;
      expect(contract.type).toStrictEqual(tc.payload.type);
      expect(() => contract.getData()).not.toThrow();
      let desc = "";
      expect(() => {
        desc = contract.getDescription();
      }).not.toThrow();
      expect(typeof desc).toStrictEqual("string");
      expect(desc.length).toBeGreaterThan(0);
      expect(() => contract.isSolution(tc.sampleAnswer)).not.toThrow();
    }

    // Valid contract states MUST be preserved verbatim
    const validSquareRoot = JSON.parse(
      JSON.stringify({
        ctor: "CodingContract",
        data: { fn: "sr-ok.cct", type: CodingContractName.SquareRoot, state: ["4", "0"] },
      }),
      Reviver,
    ) as CodingContract;
    expect(validSquareRoot.state).toStrictEqual(["4", "0"]);
    expect(validSquareRoot.getData()).toStrictEqual(16n);
    expect(validSquareRoot.isSolution("4").result).toStrictEqual(CodingContractResult.Success);

    const validGrid = JSON.parse(
      JSON.stringify({
        ctor: "CodingContract",
        data: {
          fn: "grid-ok.cct",
          type: CodingContractName.ShortestPathInAGrid,
          state: [
            [0, 0],
            [0, 0],
          ],
        },
      }),
      Reviver,
    ) as CodingContract;
    expect(validGrid.state).toStrictEqual([
      [0, 0],
      [0, 0],
    ]);
    expect(validGrid.isSolution("RD").result).toStrictEqual(CodingContractResult.Success);

    const validVigenere = JSON.parse(
      JSON.stringify({
        ctor: "CodingContract",
        data: {
          fn: "vig-ok.cct",
          type: CodingContractName.EncryptionIIVigenereCipher,
          state: ["DASHBOARD", "LINUX"],
        },
      }),
      Reviver,
    ) as CodingContract;
    expect(validVigenere.state).toStrictEqual(["DASHBOARD", "LINUX"]);
    expect(validVigenere.isSolution("OIFBYZIEX").result).toStrictEqual(CodingContractResult.Success);
  });

  test("Audit-5D-2: CompanyWork, GraftingWork, and CreateProgramWork revivers return null on non-object data and never abort loadGame()", async () => {
    const workCtors = ["CompanyWork", "GraftingWork", "CreateProgramWork"] as const;
    const badPayloads: readonly unknown[] = [null, 42, "bad", []];

    for (const ctor of workCtors) {
      for (const data of badPayloads) {
        let revived: unknown = "unset";
        expect(() => {
          revived = JSON.parse(JSON.stringify({ ctor, data }), Reviver);
        }).not.toThrow();
        expect(revived).toBeNull();
      }
    }

    // End-to-end loadGame() with corrupt non-object currentWork data succeeds cleanly with Player.currentWork === null
    for (const [ctor, badData] of [
      ["CompanyWork", null],
      ["GraftingWork", []],
      ["CreateProgramWork", 123],
    ] as const) {
      const baseSave = await getSaveData(true);
      const parsed = await getParsedSaveData(baseSave);
      const playerEnv = JSON.parse(String(parsed.data.PlayerSave)) as SerializedEnvelope;
      playerEnv.data.currentWork = { ctor, data: badData };
      parsed.data.PlayerSave = JSON.stringify(playerEnv);
      const corruptSave = await encodeJsonSaveString(
        JSON.stringify({ ctor: "BitburnerSaveObject", data: parsed.data }),
      );

      jest.spyOn(db, "load").mockResolvedValue(structuredClone(corruptSave));
      await expect(loadGame(corruptSave)).resolves.toStrictEqual(true);
      expect(Player.currentWork).toBeNull();
    }
  });
});
