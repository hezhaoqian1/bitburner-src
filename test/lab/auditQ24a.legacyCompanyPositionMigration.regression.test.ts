import { CompanyName, JobName } from "@enums";
import { Player } from "@player";
import { clearDarknet } from "../../src/DarkNet/api/DarknetEngineApi";
import * as db from "../../src/db";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { getParsedSaveData, getSaveData, loadGame } from "../../src/SaveObject";
import { GetAllServers } from "../../src/Server/AllServers";
import { Settings } from "../../src/Settings/Settings";
import type { SaveData } from "../../src/types";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import * as FileUtils from "../../src/utils/FileUtils";
import { JSONReviverError, Reviver } from "../../src/utils/GenericReviver";
import * as ExceptionAlert from "../../src/utils/helpers/exceptionAlert";
import { encodeJsonSaveString } from "../../src/utils/SaveDataUtils";
import * as V2Modal from "../../src/utils/V2Modal";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

interface SerializedEnvelope {
  ctor: string;
  data: Record<string, unknown>;
}

async function buildLegacySavePayload(options: {
  versionSave: string;
  playerOverrides: Record<string, unknown>;
}): Promise<SaveData> {
  const baseBytes = await getSaveData();
  const parsed = await getParsedSaveData(baseBytes);

  const playerEnvelope = JSON.parse(String(parsed.data.PlayerSave)) as SerializedEnvelope;
  Object.assign(playerEnvelope.data, options.playerOverrides);

  const jsonSaveString = JSON.stringify({
    ctor: "BitburnerSaveObject",
    data: {
      ...parsed.data,
      PlayerSave: JSON.stringify(playerEnvelope),
      VersionSave: options.versionSave,
    },
  });
  return encodeJsonSaveString(jsonSaveString);
}

describe("Wave Q24-Save: Legacy pre-v0.41.2 CompanyPosition Save Reviver & Migration", () => {
  let savedSettings: typeof Settings | null = null;

  beforeAll(() => {
    savedSettings = structuredClone(Settings);
    initGameEnvironment();
  });

  beforeEach(() => {
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    prestigeWorkerScripts();
    cancelAllPendingSpawns();
    setupBasicTestingEnvironment();
    Settings.SuppressLoadPopups = true;
    Settings.SuppressSavedGameToast = true;
    Settings.SuppressErrorModals = true;
    jest.spyOn(db, "load").mockImplementation(() => Promise.resolve(undefined));
    jest.spyOn(db, "save").mockImplementation(() => Promise.resolve());
    jest.spyOn(FileUtils, "downloadContentAsFile").mockImplementation(() => {});
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    jest.spyOn(SnackbarEvents, "emit").mockImplementation(() => {});
    jest.spyOn(ExceptionAlert, "exceptionAlert").mockImplementation(() => {});
    jest.spyOn(V2Modal, "openV2Modal").mockImplementation(() => {});
  });

  afterEach(() => {
    prestigeWorkerScripts();
    cancelAllPendingSpawns();
    if (GetAllServers(true).length > 0) {
      try {
        clearDarknet();
      } catch {
        // Ignore when darknet is uninitialized
      }
    }
    jest.restoreAllMocks();
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
  });

  test("Q24-Save1a: Reviver converts legacy CompanyPosition ctor to its data payload while still rejecting unknown ctors", () => {
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});

    const revived: unknown = JSON.parse(
      JSON.stringify({
        ctor: "CompanyPosition",
        data: { positionName: JobName.software2, baseSalary: 100 },
      }),
      Reviver,
    );
    expect(revived).toEqual({ positionName: JobName.software2, baseSalary: 100 });
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("Legacy load type CompanyPosition"));

    const revivedNull: unknown = JSON.parse(
      JSON.stringify({
        ctor: "CompanyPosition",
        data: null,
      }),
      Reviver,
    );
    expect(revivedNull).toBeNull();

    let caught: unknown;
    try {
      JSON.parse(JSON.stringify({ ctor: "FakeExploitCtor", data: {} }), Reviver);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(JSONReviverError);
    if (caught instanceof JSONReviverError) {
      expect(caught.ctor).toBe("FakeExploitCtor");
    }
  });

  test("Q24-Save1b: loadGame migrates authentic pre-v0.41.2 CompanyPosition ctor saves, wrapped raw shapes, and malformed payloads cleanly", async () => {
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const loadLegacySave = async (payload: SaveData): Promise<boolean> => {
      jest.spyOn(db, "load").mockResolvedValue(structuredClone(payload));
      return loadGame(payload);
    };

    // 1. Authentic pre-v0.41.2 save (0.41.0) with { ctor: "CompanyPosition", data: { positionName } }
    const authenticV0410 = await buildLegacySavePayload({
      versionSave: JSON.stringify("0.41.0"),
      playerOverrides: {
        jobs: {},
        companyName: CompanyName.MegaCorp,
        companyPosition: {
          ctor: "CompanyPosition",
          data: { positionName: JobName.software2 },
        },
      },
    });
    expect(await loadLegacySave(authenticV0410)).toBe(true);
    expect(Player.jobs[CompanyName.MegaCorp]).toBe(JobName.software2);
    expect(Object.hasOwn(Player, "companyPosition")).toBe(false);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("Legacy load type CompanyPosition"));

    // 2. Exact boundary 0.41.2 save with { ctor: "CompanyPosition", data: { positionName } }
    const authenticV0412 = await buildLegacySavePayload({
      versionSave: JSON.stringify("0.41.2"),
      playerOverrides: {
        jobs: {},
        companyName: CompanyName.ECorp,
        companyPosition: {
          ctor: "CompanyPosition",
          data: { positionName: JobName.software7 },
        },
      },
    });
    expect(await loadLegacySave(authenticV0412)).toBe(true);
    expect(Player.jobs[CompanyName.ECorp]).toBe(JobName.software7);
    expect(Object.hasOwn(Player, "companyPosition")).toBe(false);

    // 3. Backward-compatible raw wrapped shape { data: { positionName } } without ctor
    const wrappedRaw = await buildLegacySavePayload({
      versionSave: JSON.stringify("0.41.0"),
      playerOverrides: {
        jobs: {},
        companyName: CompanyName.ECorp,
        companyPosition: {
          data: { positionName: JobName.software7 },
        },
      },
    });
    expect(await loadLegacySave(wrappedRaw)).toBe(true);
    expect(Player.jobs[CompanyName.ECorp]).toBe(JobName.software7);
    expect(Object.hasOwn(Player, "companyPosition")).toBe(false);

    // 4. Malformed data: null and non-string positionName do not throw or corrupt Player.jobs
    const malformedNullData = await buildLegacySavePayload({
      versionSave: JSON.stringify("0.41.0"),
      playerOverrides: {
        jobs: {},
        companyName: CompanyName.MegaCorp,
        companyPosition: {
          ctor: "CompanyPosition",
          data: null,
        },
      },
    });
    expect(await loadLegacySave(malformedNullData)).toBe(true);
    expect(Player.jobs[CompanyName.MegaCorp]).toBeUndefined();
    expect(Object.hasOwn(Player, "companyPosition")).toBe(false);

    const malformedNonStringPos = await buildLegacySavePayload({
      versionSave: JSON.stringify("0.41.0"),
      playerOverrides: {
        jobs: {},
        companyName: CompanyName.MegaCorp,
        companyPosition: {
          ctor: "CompanyPosition",
          data: { positionName: 12345 },
        },
      },
    });
    expect(await loadLegacySave(malformedNonStringPos)).toBe(true);
    expect(Player.jobs[CompanyName.MegaCorp]).toBeUndefined();
    expect(Object.hasOwn(Player, "companyPosition")).toBe(false);

    expect(errorSpy).not.toHaveBeenCalled();
  });
});
