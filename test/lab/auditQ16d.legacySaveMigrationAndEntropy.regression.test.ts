import { AugmentationName, CompletedProgramName, FactionName } from "@enums";
import { Player } from "@player";
import { BitNodeMultipliers, replaceCurrentNodeMults } from "../../src/BitNode/BitNodeMultipliers";
import { CONSTANTS } from "../../src/Constants";
import * as db from "../../src/db";
import * as ExportBonus from "../../src/ExportBonus";
import { joinFaction } from "../../src/Faction/FactionHelpers";
import { Factions } from "../../src/Faction/Factions";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import type { ScriptFilePath } from "../../src/Paths/ScriptFilePath";
import type { TextFilePath } from "../../src/Paths/TextFilePath";
import * as SaveObject from "../../src/SaveObject";
import { GetServerOrThrow, loadAllServers } from "../../src/Server/AllServers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Settings } from "../../src/Settings/Settings";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import * as FileUtils from "../../src/utils/FileUtils";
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
  playerOverrides?: Record<string, unknown>;
  homeOverrides?: Record<string, unknown>;
  factionsSave?: string;
}): Promise<Awaited<ReturnType<typeof SaveObject.getSaveData>>> {
  const baseBytes = await SaveObject.getSaveData(true);
  const parsed = await SaveObject.getParsedSaveData(baseBytes);
  const parsedData = parsed.data as unknown as SaveObject.BitburnerSaveObjectType;

  const playerEnvelope = JSON.parse(parsedData.PlayerSave) as SerializedEnvelope;
  if (options.playerOverrides) {
    Object.assign(playerEnvelope.data, options.playerOverrides);
  }

  const serversRaw = JSON.parse(parsedData.AllServersSave) as Record<string, SerializedEnvelope>;
  if (options.homeOverrides && serversRaw.home) {
    Object.assign(serversRaw.home.data, options.homeOverrides);
  }

  const jsonSaveString = JSON.stringify({
    ctor: "BitburnerSaveObject",
    data: {
      ...parsedData,
      PlayerSave: JSON.stringify(playerEnvelope),
      AllServersSave: JSON.stringify(serversRaw),
      VersionSave: options.versionSave,
      ...(options.factionsSave !== undefined ? { FactionsSave: options.factionsSave } : {}),
    },
  });
  return encodeJsonSaveString(jsonSaveString);
}

describe("Wave Q16-D: Legacy Save Migration Data Loss, v2APIBreak Side Effects, BaseServer Collisions & applyEntropy Guards (Q16-9..12)", () => {
  let savedSettings: typeof Settings | null = null;

  beforeAll(() => {
    savedSettings = structuredClone(Settings);
    initGameEnvironment();
  });

  beforeEach(() => {
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    Settings.SuppressLoadPopups = true;
    Settings.SuppressSavedGameToast = true;
    Settings.SuppressErrorModals = true;
    replaceCurrentNodeMults(new BitNodeMultipliers());
    setupBasicTestingEnvironment();
    prestigeWorkerScripts();
    workerScripts.clear();
    cancelAllPendingSpawns();
    ExportBonus.setLastExportBonus(0);

    jest.spyOn(db, "load").mockImplementation(() => Promise.resolve(undefined));
    jest.spyOn(db, "save").mockImplementation(() => Promise.resolve());
    jest.spyOn(FileUtils, "downloadContentAsFile").mockImplementation(() => {});
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    jest.spyOn(SnackbarEvents, "emit").mockImplementation(() => {});
    jest.spyOn(ExceptionAlert, "exceptionAlert").mockImplementation(() => {});
    jest.spyOn(V2Modal, "openV2Modal").mockImplementation(() => {});
    jest.spyOn(console, "error").mockImplementation(() => {});
    jest.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    prestigeWorkerScripts();
    workerScripts.clear();
    cancelAllPendingSpawns();
    ExportBonus.setLastExportBonus(0);
    replaceCurrentNodeMults(new BitNodeMultipliers());
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    jest.restoreAllMocks();
  });

  test("Q16-9: v2APIBreak does not call exportGame/giveExportBonus mid-migration and matches ns.getScriptIncome()", async () => {
    const home = GetServerOrThrow(SpecialServers.Home);
    const scriptPath = "income-check.js" as ScriptFilePath;
    home.writeToScriptFile(scriptPath, `export async function main(ns) { ns.tprint(ns.getScriptIncome()); }`);

    const sector12 = Factions[FactionName.Sector12];
    joinFaction(sector12);
    sector12.setFavor(10);
    ExportBonus.setLastExportBonus(0);

    const savePayload = await buildLegacySavePayload({
      versionSave: JSON.stringify(20),
    });

    const exportGameSpy = jest.spyOn(SaveObject, "exportGame");
    const giveExportBonusSpy = jest.spyOn(ExportBonus, "giveExportBonus");
    const downloadSpy = jest.spyOn(FileUtils, "downloadContentAsFile").mockImplementation(() => {});

    expect(await SaveObject.loadGame(savePayload)).toBe(true);

    // Q16-9a: Must NOT invoke exportGame() or mutate faction favor / LastExportBonus mid-migration
    expect(exportGameSpy).not.toHaveBeenCalled();
    expect(giveExportBonusSpy).not.toHaveBeenCalled();
    expect(downloadSpy).not.toHaveBeenCalled();
    expect(Factions[FactionName.Sector12].favor).toBe(10);
    expect(ExportBonus.LastExportBonus).toBe(0);

    // Q16-9b: V2_0_0_API_BREAK.txt must match ns.getScriptIncome() (not copy-pasted getScriptExpGain)
    const report = GetServerOrThrow(SpecialServers.Home).textFiles.get("V2_0_0_API_BREAK.txt" as TextFilePath)?.text;
    expect(report).toBeDefined();
    expect(report).toContain("/ns\\.getScriptIncome/g");
    expect(report).toContain("income-check.js");
  });

  test("Q16-10a: Pre-v17 stacked NFG entries sum cleanly across loadGame while modern saves keep Math.max dedup", async () => {
    // 1. Pre-v17 save (ver = 16) with 3 stacked NFG level 1 entries -> 3 (summed) + 10 (ver < 21 AwardNFG) = 13
    const legacyPayload = await buildLegacySavePayload({
      versionSave: JSON.stringify(16),
      playerOverrides: {
        augmentations: [
          { name: AugmentationName.NeuroFluxGovernor, level: 1 },
          { name: AugmentationName.NeuroFluxGovernor, level: 1 },
          { name: AugmentationName.NeuroFluxGovernor, level: 1 },
        ],
      },
    });

    expect(await SaveObject.loadGame(legacyPayload)).toBe(true);
    const legacyNfgs = Player.augmentations.filter((aug) => aug.name === AugmentationName.NeuroFluxGovernor);
    expect(legacyNfgs).toHaveLength(1);
    expect(legacyNfgs[0].level).toBe(13);

    // 2. Modern save (ver = current VersionNumber) with duplicate NFGs still keeps Math.max (5, not 7)
    const modernPayload = await buildLegacySavePayload({
      versionSave: JSON.stringify(CONSTANTS.VersionNumber),
      playerOverrides: {
        augmentations: [
          { name: AugmentationName.NeuroFluxGovernor, level: 2 },
          { name: AugmentationName.NeuroFluxGovernor, level: 5 },
        ],
      },
    });

    expect(await SaveObject.loadGame(modernPayload)).toBe(true);
    const modernNfgs = Player.augmentations.filter((aug) => aug.name === AugmentationName.NeuroFluxGovernor);
    expect(modernNfgs).toHaveLength(1);
    expect(modernNfgs[0].level).toBe(5);
  });

  test("Q16-10b: Pre-v21 migration increments repeatable grafted aug without duplicate, reapplies multipliers, and validates createProgramName", async () => {
    // 1. ver = 20 with repeatable graftAugmentationName (NFG) + bogus createProgramName
    const payloadBadProgram = await buildLegacySavePayload({
      versionSave: JSON.stringify(20),
      playerOverrides: {
        augmentations: [],
        graftAugmentationName: AugmentationName.NeuroFluxGovernor,
        createProgramName: "evil-not-a-program.exe",
      },
    });

    expect(await SaveObject.loadGame(payloadBadProgram)).toBe(true);
    const nfgs = Player.augmentations.filter((aug) => aug.name === AugmentationName.NeuroFluxGovernor);
    expect(nfgs).toHaveLength(1);
    expect(nfgs[0].level).toBe(11); // AwardNFG(10) + 1 grafted NFG
    expect(Player.mults.hacking).toBeGreaterThan(1);
    expect(GetServerOrThrow(SpecialServers.Home).programs).not.toContain("evil-not-a-program.exe");

    // 2. ver = 20 with valid createProgramName (BruteSSH.exe) still grants the program
    const payloadValidProgram = await buildLegacySavePayload({
      versionSave: JSON.stringify(20),
      playerOverrides: {
        augmentations: [],
        createProgramName: CompletedProgramName.bruteSsh,
      },
    });

    expect(await SaveObject.loadGame(payloadValidProgram)).toBe(true);
    expect(GetServerOrThrow(SpecialServers.Home).programs).toContain(CompletedProgramName.bruteSsh);
  });

  test("Q16-11: BaseServer legacy script/text migration avoids key collisions and writes actual original path header for invalid textFiles", () => {
    const legacyServersJson = JSON.stringify({
      home: {
        ctor: "Server",
        data: {
          hostname: "home",
          ip: "10.0.0.1",
          hasAdminRights: true,
          isConnectedTo: true,
          maxRam: 32,
          purchasedByPlayer: true,
          serversOnNetwork: [],
          scripts: [
            { ctor: "Script", data: { filename: "foo.ns", code: "from-ns", server: "home" } },
            { ctor: "Script", data: { filename: "foo.ns.js", code: "from-ns-js", server: "home" } },
            {
              ctor: "Script",
              data: { filename: "v2.3FileChanges/script1.js", code: "existing-script1", server: "home" },
            },
            { ctor: "Script", data: { filename: "bad path!.js", code: "invalid-script-body", server: "home" } },
          ],
          textFiles: [
            { ctor: "TextFile", data: { fn: "notes.txt", text: "notes-a" } },
            { ctor: "TextFile", data: { fn: "notes.txt", text: "notes-b" } },
            { ctor: "TextFile", data: { fn: "v2.3FileChanges/text1.txt", text: "existing-text1" } },
            { ctor: "TextFile", data: { fn: "bad path!.txt", text: "invalid-text-body" } },
          ],
        },
      },
    });

    loadAllServers(legacyServersJson);
    const home = GetServerOrThrow(SpecialServers.Home);

    // All 4 scripts preserved without overwriting collisions
    expect(home.scripts.size).toBe(4);
    expect(home.scripts.get("foo.ns.js" as ScriptFilePath)?.code).toBe("from-ns");
    expect(home.scripts.get("foo.ns-1.js" as ScriptFilePath)?.code).toBe("from-ns-js");
    expect(home.scripts.get("v2.3FileChanges/script1.js" as ScriptFilePath)?.code).toBe("existing-script1");
    const migratedInvalidScript = home.scripts.get("v2.3FileChanges/script2.js" as ScriptFilePath);
    expect(migratedInvalidScript?.code).toContain("// Original path: bad path!.js. Path was no longer valid\n");
    expect(migratedInvalidScript?.code).toContain("invalid-script-body");

    // All 4 textFiles preserved without overwriting collisions, with real original path header (NOT default.txt)
    expect(home.textFiles.size).toBe(4);
    expect(home.textFiles.get("notes.txt" as TextFilePath)?.text).toBe("notes-a");
    expect(home.textFiles.get("notes-1.txt" as TextFilePath)?.text).toBe("notes-b");
    expect(home.textFiles.get("v2.3FileChanges/text1.txt" as TextFilePath)?.text).toBe("existing-text1");
    const migratedInvalidText = home.textFiles.get("v2.3FileChanges/text2.txt" as TextFilePath);
    expect(migratedInvalidText?.text).toContain("// Original path: bad path!.txt. Path was no longer valid\n");
    expect(migratedInvalidText?.text).not.toContain("Original path: default.txt");
    expect(migratedInvalidText?.text).toContain("invalid-text-body");
  });

  test("Q16-12: Player.applyEntropy guards hp.max <= 0 and non-finite/negative stacks while preserving valid HP ratio", () => {
    // 1. hp = { current: 0, max: 0 } must NOT poison hp.current to NaN
    Player.hp = { current: 0, max: 0 };
    Player.applyEntropy(0);
    expect(Number.isFinite(Player.hp.current)).toBe(true);
    expect(Player.hp.current).toBeGreaterThanOrEqual(0);
    expect(Player.hp.current).toBe(Player.hp.max);

    // 2. Non-finite and negative stacks must NOT poison mults or grant free buff
    for (const badStacks of [Number.NaN, -10, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      Player.hp = { current: 5, max: 10 };
      Player.applyEntropy(badStacks);
      expect(Number.isFinite(Player.hp.current)).toBe(true);
      expect(Player.hp.current).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(Player.mults.hacking)).toBe(true);
      expect(Player.mults.hacking).toBeCloseTo(1, 10);
      expect(Number.isFinite(Player.mults.hacknet_node_purchase_cost)).toBe(true);
      expect(Player.mults.hacknet_node_purchase_cost).toBeCloseTo(1, 10);
    }

    // 3. Valid hp.max > 0 preserves exact HP ratio and positive stacks apply exact entropy penalty
    Player.hp = { current: 5, max: 10 };
    Player.applyEntropy(2);
    expect(Player.hp.current).toBe(Math.round(Player.hp.max * 0.5));
    expect(Player.mults.hacking).toBeCloseTo(CONSTANTS.EntropyEffect ** 2, 10);
  });
});
