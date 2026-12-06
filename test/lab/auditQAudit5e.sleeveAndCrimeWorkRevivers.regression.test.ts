import {
  BladeburnerActionType,
  BladeburnerGeneralActionName,
  CompanyName,
  CrimeType,
  FactionName,
  FactionWorkType,
  LocationName,
  UniversityClassType,
} from "@enums";
import { Player } from "@player";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { prestigeDarknetState } from "../../src/DarkNet/models/DarknetStateStore";
import * as db from "../../src/db";
import { clearRecentScripts } from "../../src/Netscript/RecentScripts";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { NetscriptPorts } from "../../src/NetscriptPort";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { Sleeve } from "../../src/PersonObjects/Sleeve/Sleeve";
import { SleeveBladeburnerWork } from "../../src/PersonObjects/Sleeve/Work/SleeveBladeburnerWork";
import { SleeveClassWork } from "../../src/PersonObjects/Sleeve/Work/SleeveClassWork";
import { SleeveCompanyWork } from "../../src/PersonObjects/Sleeve/Work/SleeveCompanyWork";
import { SleeveCrimeWork } from "../../src/PersonObjects/Sleeve/Work/SleeveCrimeWork";
import { SleeveFactionWork } from "../../src/PersonObjects/Sleeve/Work/SleeveFactionWork";
import { SleeveInfiltrateWork } from "../../src/PersonObjects/Sleeve/Work/SleeveInfiltrateWork";
import { SleeveRecoveryWork } from "../../src/PersonObjects/Sleeve/Work/SleeveRecoveryWork";
import { SleeveSupportWork } from "../../src/PersonObjects/Sleeve/Work/SleeveSupportWork";
import { SleeveSynchroWork } from "../../src/PersonObjects/Sleeve/Work/SleeveSynchroWork";
import { getParsedSaveData, getSaveData, loadGame } from "../../src/SaveObject";
import { Settings } from "../../src/Settings/Settings";
import { Terminal } from "../../src/Terminal";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import * as FileUtils from "../../src/utils/FileUtils";
import { Reviver } from "../../src/utils/GenericReviver";
import { encodeJsonSaveString } from "../../src/utils/SaveDataUtils";
import { CrimeWork } from "../../src/Work/CrimeWork";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

interface SerializedEnvelope {
  ctor: string;
  data: Record<string, unknown>;
}

const SLEEVE_WORK_CTORS = [
  "SleeveBladeburnerWork",
  "SleeveClassWork",
  "SleeveCompanyWork",
  "SleeveCrimeWork",
  "SleeveFactionWork",
  "SleeveInfiltrateWork",
  "SleeveRecoveryWork",
  "SleeveSupportWork",
  "SleeveSynchroWork",
] as const;

const ALL_TARGET_CTORS = ["CrimeWork", ...SLEEVE_WORK_CTORS] as const;
const NON_OBJECT_DATA: readonly unknown[] = [null, 42, "bad", []];

describe("Wave Q-Audit-5E — Repo-Wide CrimeWork & All 9 SleeveWork Non-Object Reviver Parity", () => {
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

  test("direct Reviver returns null (invalidWork) without throwing for CrimeWork and all 9 SleeveWork ctors on non-object data", () => {
    for (const ctor of ALL_TARGET_CTORS) {
      for (const data of NON_OBJECT_DATA) {
        let revived: unknown = "unset";
        expect(() => {
          revived = JSON.parse(JSON.stringify({ ctor, data }), Reviver);
        }).not.toThrow();
        expect(revived).toBeNull();
      }
    }
  });

  test("loadGame() succeeds cleanly when Player.currentWork and Sleeve currentWork entries hold non-object payloads, while valid payloads still revive", async () => {
    // 1. Corrupt non-object currentWork on Player + all 9 Sleeves in a single full save
    Player.sleeves = SLEEVE_WORK_CTORS.map(() => new Sleeve());
    const baseSave = await getSaveData(true);
    const parsed = await getParsedSaveData(baseSave);
    const playerEnv = JSON.parse(String(parsed.data.PlayerSave)) as SerializedEnvelope;

    playerEnv.data.currentWork = { ctor: "CrimeWork", data: null };
    const sleevesRaw = playerEnv.data.sleeves as SerializedEnvelope[];
    expect(sleevesRaw).toHaveLength(SLEEVE_WORK_CTORS.length);
    for (let i = 0; i < SLEEVE_WORK_CTORS.length; ++i) {
      sleevesRaw[i].data.currentWork = {
        ctor: SLEEVE_WORK_CTORS[i],
        data: NON_OBJECT_DATA[i % NON_OBJECT_DATA.length],
      };
    }

    parsed.data.PlayerSave = JSON.stringify(playerEnv);
    const corruptSave = await encodeJsonSaveString(JSON.stringify({ ctor: "BitburnerSaveObject", data: parsed.data }));
    jest.spyOn(db, "load").mockResolvedValue(structuredClone(corruptSave));

    await expect(loadGame(corruptSave)).resolves.toStrictEqual(true);
    expect(Player.currentWork).toBeNull();
    expect(Player.sleeves).toHaveLength(SLEEVE_WORK_CTORS.length);
    for (const sleeve of Player.sleeves) {
      expect(sleeve.currentWork).toBeNull();
    }

    // 2. Valid payloads still revive cleanly to their respective Work classes
    const validCases: Array<{
      ctor: string;
      data: Record<string, unknown>;
      expectedCtor: new (...args: never[]) => unknown;
    }> = [
      {
        ctor: "CrimeWork",
        data: { crimeType: CrimeType.mug, cyclesWorked: 5, unitCompleted: 100 },
        expectedCtor: CrimeWork,
      },
      {
        ctor: "SleeveBladeburnerWork",
        data: {
          actionId: { type: BladeburnerActionType.General, name: BladeburnerGeneralActionName.Training },
          cyclesWorked: 2,
          tasksCompleted: 0,
        },
        expectedCtor: SleeveBladeburnerWork,
      },
      {
        ctor: "SleeveClassWork",
        data: { classType: UniversityClassType.computerScience, location: LocationName.Sector12RothmanUniversity },
        expectedCtor: SleeveClassWork,
      },
      { ctor: "SleeveCompanyWork", data: { companyName: CompanyName.ECorp }, expectedCtor: SleeveCompanyWork },
      {
        ctor: "SleeveCrimeWork",
        data: { crimeType: CrimeType.mug, cyclesWorked: 3, tasksCompleted: 1 },
        expectedCtor: SleeveCrimeWork,
      },
      {
        ctor: "SleeveFactionWork",
        data: { factionName: FactionName.ECorp, factionWorkType: FactionWorkType.hacking },
        expectedCtor: SleeveFactionWork,
      },
      { ctor: "SleeveInfiltrateWork", data: { cyclesWorked: 4 }, expectedCtor: SleeveInfiltrateWork },
      { ctor: "SleeveRecoveryWork", data: {}, expectedCtor: SleeveRecoveryWork },
      { ctor: "SleeveSupportWork", data: {}, expectedCtor: SleeveSupportWork },
      { ctor: "SleeveSynchroWork", data: {}, expectedCtor: SleeveSynchroWork },
    ];

    for (const tc of validCases) {
      const revived: unknown = JSON.parse(JSON.stringify({ ctor: tc.ctor, data: tc.data }), Reviver);
      expect(revived).toBeInstanceOf(tc.expectedCtor);
    }
  });
});
