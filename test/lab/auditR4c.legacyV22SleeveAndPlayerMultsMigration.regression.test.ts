import { AugmentationName } from "@enums";
import { Player } from "@player";
import { Augmentations } from "../../src/Augmentation/Augmentations";
import { PlayerOwnedAugmentation } from "../../src/Augmentation/PlayerOwnedAugmentation";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { prestigeDarknetState } from "../../src/DarkNet/models/DarknetStateStore";
import * as db from "../../src/db";
import { clearRecentScripts } from "../../src/Netscript/RecentScripts";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { NetscriptPorts } from "../../src/NetscriptPort";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { calculateSkill } from "../../src/PersonObjects/formulas/skill";
import { defaultMultipliers, mergeMultipliers } from "../../src/PersonObjects/Multipliers";
import { Sleeve } from "../../src/PersonObjects/Sleeve/Sleeve";
import { getParsedSaveData, getSaveData, loadGame } from "../../src/SaveObject";
import { Settings } from "../../src/Settings/Settings";
import { Terminal } from "../../src/Terminal";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import * as FileUtils from "../../src/utils/FileUtils";
import { evaluateVersionCompatibility } from "../../src/utils/SaveDataMigrationUtils";
import { encodeJsonSaveString } from "../../src/utils/SaveDataUtils";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

interface SerializedEnvelope {
  ctor: string;
  data: Record<string, unknown>;
}

function asRecord(target: object): Record<string, unknown> {
  return target as unknown as Record<string, unknown>;
}

describe("Wave R4-C — R4-4: Pre-v2.0 (ver < 22) Sleeve & ver === 21 Player Multiplier Reapplication", () => {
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

  async function buildLegacyPreV22Save(versionValue: number | string): Promise<Uint8Array | string> {
    const baseSave = await getSaveData(true);
    const parsed = await getParsedSaveData(baseSave);
    const playerEnv = JSON.parse(String(parsed.data.PlayerSave)) as SerializedEnvelope;

    // Strip nested `.mults` and inject pre-v2.0 flat `*_mult` + `*_exp` fields on Player & Sleeve
    Reflect.deleteProperty(playerEnv.data, "mults");
    playerEnv.data.hacking_mult = 1.5;
    playerEnv.data.strength_mult = 1.5;
    playerEnv.data.hacking_exp = 50_000;
    playerEnv.data.strength_exp = 40_000;

    const sleevesRaw = playerEnv.data.sleeves as SerializedEnvelope[];
    if (Array.isArray(sleevesRaw)) {
      for (const sleeveEnv of sleevesRaw) {
        Reflect.deleteProperty(sleeveEnv.data, "mults");
        sleeveEnv.data.hacking_mult = 1.5;
        sleeveEnv.data.strength_mult = 1.5;
        sleeveEnv.data.hacking_exp = 50_000;
        sleeveEnv.data.strength_exp = 40_000;
        if (Array.isArray(sleeveEnv.data.augmentations)) {
          sleeveEnv.data.augmentations.push(
            { name: "NonExistentCorruptAug", level: 1 },
            { name: AugmentationName.BionicArms, level: 1 },
          );
        }
      }
    }

    parsed.data.PlayerSave = JSON.stringify(playerEnv);
    parsed.data.VersionSave = JSON.stringify(versionValue);
    return encodeJsonSaveString(JSON.stringify({ ctor: "BitburnerSaveObject", data: parsed.data }));
  }

  test("ver < 22 (ver = 16, '1.7.0', and ver = 20) reapplies non-ZOE Sleeve augmentation multipliers, removes legacy *_mult, and recalculates skills", async () => {
    const aug1 = Augmentations[AugmentationName.CranialSignalProcessorsG1];
    const aug2 = Augmentations[AugmentationName.BionicArms];
    const expectedMults = defaultMultipliers();
    mergeMultipliers(expectedMults, aug1.mults);
    mergeMultipliers(expectedMults, aug2.mults);

    for (const versionValue of [16, "1.7.0", 20] as const) {
      setupBasicTestingEnvironment();
      const sleeve = new Sleeve();
      sleeve.augmentations = [
        { name: AugmentationName.CranialSignalProcessorsG1, level: 1 },
        { name: AugmentationName.BionicArms, level: 1 },
      ];
      Player.sleeves = [sleeve];

      const legacySave = await buildLegacyPreV22Save(versionValue);
      jest.spyOn(db, "load").mockResolvedValue(structuredClone(legacySave));

      const ok = await loadGame(legacySave);
      expect(ok).toStrictEqual(true);
      expect(Player.sleeves).toHaveLength(1);

      const migratedSleeve = Player.sleeves[0];
      expect(migratedSleeve.mults.hacking).toBeCloseTo(expectedMults.hacking, 10);
      expect(migratedSleeve.mults.hacking_speed).toBeCloseTo(expectedMults.hacking_speed, 10);
      expect(migratedSleeve.mults.strength).toBeCloseTo(expectedMults.strength, 10);
      expect(migratedSleeve.mults.dexterity).toBeCloseTo(expectedMults.dexterity, 10);
      expect(migratedSleeve.mults.hacking).toBeGreaterThan(1);
      expect(migratedSleeve.mults.strength).toBeGreaterThan(1);

      // Legacy flat *_mult and *_exp fields must be deleted
      expect(Object.hasOwn(migratedSleeve, "hacking_mult")).toStrictEqual(false);
      expect(Object.hasOwn(migratedSleeve, "strength_mult")).toStrictEqual(false);
      expect(Object.hasOwn(migratedSleeve, "hacking_exp")).toStrictEqual(false);
      expect(Object.hasOwn(migratedSleeve, "strength_exp")).toStrictEqual(false);

      // Skills must reflect BOTH migrated exp AND restored augmentation multipliers
      expect(migratedSleeve.skills.hacking).toStrictEqual(calculateSkill(50_000, migratedSleeve.mults.hacking));
      expect(migratedSleeve.skills.strength).toStrictEqual(calculateSkill(40_000, migratedSleeve.mults.strength));
      expect(migratedSleeve.skills.hacking).toBeGreaterThan(calculateSkill(50_000, 1));
      expect(migratedSleeve.skills.strength).toBeGreaterThan(calculateSkill(40_000, 1));
    }
  });

  test("ver === 21 reapplies Player augmentation and Source File multipliers and recalculates Player skills", async () => {
    Player.sourceFiles.set(1, 3);
    Player.augmentations = [
      new PlayerOwnedAugmentation(AugmentationName.CranialSignalProcessorsG1),
      new PlayerOwnedAugmentation(AugmentationName.BionicArms),
    ];

    // Capture exact expected Player.mults after fresh reapply on baseline
    Player.reapplyAllAugmentations();
    Player.reapplyAllSourceFiles();
    const expectedHackingMult = Player.mults.hacking;
    const expectedStrengthMult = Player.mults.strength;
    expect(expectedHackingMult).toBeGreaterThan(1);
    expect(expectedStrengthMult).toBeGreaterThan(1);

    const legacyV21Save = await buildLegacyPreV22Save(21);
    jest.spyOn(db, "load").mockResolvedValue(structuredClone(legacyV21Save));

    const ok = await loadGame(legacyV21Save);
    expect(ok).toStrictEqual(true);

    expect(Player.mults.hacking).toBeCloseTo(expectedHackingMult, 10);
    expect(Player.mults.strength).toBeCloseTo(expectedStrengthMult, 10);
    expect(Player.skills.hacking).toStrictEqual(calculateSkill(50_000, Player.mults.hacking));
    expect(Player.skills.strength).toStrictEqual(calculateSkill(40_000, Player.mults.strength));
    expect(Player.skills.hacking).toBeGreaterThan(calculateSkill(50_000, 1));
    expect(Player.skills.strength).toBeGreaterThan(calculateSkill(40_000, 1));
    expect(Object.hasOwn(Player, "hacking_mult")).toStrictEqual(false);
    expect(Object.hasOwn(Player, "strength_mult")).toStrictEqual(false);
  });

  test("empty-augmentations Sleeve preserves custom mults untouched, corrupt sleeve.mults recovers cleanly, and updateSkillLevels runs once", async () => {
    const customSleeve = new Sleeve();
    customSleeve.augmentations = [];
    customSleeve.mults.hacking = 2.5;
    customSleeve.exp.hacking = 20_000;

    const corruptMultsSleeve = new Sleeve();
    corruptMultsSleeve.augmentations = [
      { name: AugmentationName.CranialSignalProcessorsG1, level: 1 },
      { name: "NonExistentAug" as AugmentationName, level: 1 },
    ];
    corruptMultsSleeve.exp.hacking = 20_000;
    asRecord(corruptMultsSleeve).mults = null;

    Player.sleeves = [customSleeve, corruptMultsSleeve];

    const customUpdateSpy = jest.spyOn(customSleeve, "updateSkillLevels");
    const corruptUpdateSpy = jest.spyOn(corruptMultsSleeve, "updateSkillLevels");

    await expect(evaluateVersionCompatibility(20)).resolves.toBeUndefined();

    expect(customSleeve.mults.hacking).toStrictEqual(2.5);
    expect(customUpdateSpy).toHaveBeenCalledTimes(1);

    const expectedGen1 = Augmentations[AugmentationName.CranialSignalProcessorsG1].mults.hacking ?? 1;
    expect(corruptMultsSleeve.mults.hacking).toBeCloseTo(expectedGen1, 10);
    expect(corruptUpdateSpy).toHaveBeenCalledTimes(1);
  });
});
