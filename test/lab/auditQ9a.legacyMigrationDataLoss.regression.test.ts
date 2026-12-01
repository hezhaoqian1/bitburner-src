import {
  AugmentationName,
  CompanyName,
  CompletedProgramName,
  GoOpponent,
  JobName,
  LiteratureName,
  MessageFilename,
} from "@enums";
import { Player, loadPlayer } from "@player";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import * as db from "../../src/db";
import { Go } from "../../src/Go/Go";
import { getGoSave } from "../../src/Go/SaveLoad";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { PlayerObject } from "../../src/PersonObjects/Player/PlayerObject";
import { Sleeve } from "../../src/PersonObjects/Sleeve/Sleeve";
import { getParsedSaveData, getSaveData, loadGame } from "../../src/SaveObject";
import type { SaveData } from "../../src/types";
import { encodeJsonSaveString } from "../../src/utils/SaveDataUtils";
import { GetAllServers, GetServer, loadAllServers } from "../../src/Server/AllServers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Settings } from "../../src/Settings/Settings";
import { JSONMap } from "../../src/Types/Jsonable";
import * as DialogBox from "../../src/ui/React/DialogBox";
import * as ExceptionAlert from "../../src/utils/helpers/exceptionAlert";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import * as FileUtils from "../../src/utils/FileUtils";
import { Replacer, Reviver } from "../../src/utils/GenericReviver";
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
  goSave?: string;
}): Promise<SaveData> {
  const baseBytes = await getSaveData();
  const parsed = await getParsedSaveData(baseBytes);

  const playerEnvelope = JSON.parse(String(parsed.data.PlayerSave)) as SerializedEnvelope;
  if (options.playerOverrides) {
    Object.assign(playerEnvelope.data, options.playerOverrides);
  }

  const serversRaw = JSON.parse(String(parsed.data.AllServersSave)) as Record<string, SerializedEnvelope>;
  if (options.homeOverrides && serversRaw.home) {
    Object.assign(serversRaw.home.data, options.homeOverrides);
  }

  const jsonSaveString = JSON.stringify({
    ctor: "BitburnerSaveObject",
    data: {
      ...parsed.data,
      PlayerSave: JSON.stringify(playerEnvelope),
      AllServersSave: JSON.stringify(serversRaw),
      VersionSave: options.versionSave,
      ...(options.goSave !== undefined ? { GoSave: options.goSave } : {}),
    },
  });
  return encodeJsonSaveString(jsonSaveString);
}

describe("Wave Q9-A: Legacy Save Migration Data Loss & Pre-Migration Sanitizer Regressions", () => {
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
    jest.spyOn(console, "warn").mockImplementation(() => {});
    jest.spyOn(console, "error").mockImplementation(() => {});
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

  describe("Q9-1: PlayerObject.jsonReviver preserves legacy migration keys until evaluateVersionCompatibility runs", () => {
    test("ver < 22 save preserves hacking_exp..intelligence_exp through loadGame() and updates skill levels", async () => {
      const sf5Map = JSON.parse(JSON.stringify(new JSONMap<number, number>([[5, 1]]), Replacer)) as unknown;
      const savePayload = await buildLegacySavePayload({
        versionSave: "21",
        playerOverrides: {
          exp: {
            hacking: 0,
            strength: 0,
            defense: 0,
            dexterity: 0,
            agility: 0,
            charisma: 0,
            intelligence: 0,
          },
          hacking_exp: 50_000,
          strength_exp: 12_000,
          defense_exp: 8_000,
          dexterity_exp: 6_000,
          agility_exp: 4_000,
          charisma_exp: 2_000,
          intelligence_exp: 9_000,
          sourceFiles: sf5Map,
        },
      });

      const ok = await loadGame(savePayload);
      expect(ok).toBe(true);
      expect(Player.exp.hacking).toBe(50_000);
      expect(Player.exp.strength).toBe(12_000);
      expect(Player.exp.defense).toBe(8_000);
      expect(Player.exp.dexterity).toBe(6_000);
      expect(Player.exp.agility).toBe(4_000);
      expect(Player.exp.charisma).toBe(2_000);
      expect(Player.exp.intelligence).toBe(9_000);
      expect(Player.persistentIntelligenceData.exp).toBe(9_000);
      expect(Player.skills.hacking).toBeGreaterThan(100);
      expect(Object.hasOwn(Player, "hacking_exp")).toBe(false);
      expect(Object.hasOwn(Player, "intelligence_exp")).toBe(false);
    });

    test("ver = 24 save merges legacy intelligence_exp into exp.intelligence", async () => {
      const sf5Map = JSON.parse(JSON.stringify(new JSONMap<number, number>([[5, 1]]), Replacer)) as unknown;
      const savePayload = await buildLegacySavePayload({
        versionSave: "24",
        playerOverrides: {
          exp: {
            hacking: 100,
            strength: 0,
            defense: 0,
            dexterity: 0,
            agility: 0,
            charisma: 0,
            intelligence: 1_500,
          },
          intelligence_exp: 2_500,
          sourceFiles: sf5Map,
        },
      });

      const ok = await loadGame(savePayload);
      expect(ok).toBe(true);
      expect(Player.exp.intelligence).toBe(4_000);
      expect(Player.persistentIntelligenceData.exp).toBe(4_000);
      expect(Object.hasOwn(Player, "intelligence_exp")).toBe(false);
    });

    test("ver < 38 save migrates legacy Player.go IPvGO stats into Go.stats and removes Player.go", async () => {
      const legacyGoStats = {
        wins: 7,
        losses: 2,
        nodes: 120,
        nodePower: 42,
        winStreak: 3,
        oldWinStreak: 1,
        highestWinStreak: 5,
        rep: 250,
      };
      const savePayload = await buildLegacySavePayload({
        versionSave: "37",
        goSave: "",
        playerOverrides: {
          go: {
            stats: {
              [GoOpponent.Netburners]: legacyGoStats,
            },
          },
        },
      });

      const ok = await loadGame(savePayload);
      expect(ok).toBe(true);
      expect("go" in Player).toBe(false);
      expect(Go.stats[GoOpponent.Netburners]).toStrictEqual(legacyGoStats);
      expect(getGoSave().stats[GoOpponent.Netburners]).toStrictEqual(legacyGoStats);
    });

    test("ver < 21 save preserves createProgramName and graftAugmentationName through loadGame()", async () => {
      const savePayload = await buildLegacySavePayload({
        versionSave: "20",
        playerOverrides: {
          createProgramName: CompletedProgramName.bruteSsh,
          graftAugmentationName: AugmentationName.BitWire,
          augmentations: [],
        },
      });

      const ok = await loadGame(savePayload);
      expect(ok).toBe(true);
      const home = GetServer(SpecialServers.Home);
      expect(home).not.toBeNull();
      expect(home?.programs).toContain(CompletedProgramName.bruteSsh);
      expect(Player.augmentations.some((aug) => aug.name === AugmentationName.BitWire)).toBe(true);
      expect(Object.hasOwn(Player, "createProgramName")).toBe(false);
      expect(Object.hasOwn(Player, "graftAugmentationName")).toBe(false);
    });

    test("ver < 0.43.0 save preserves legacy companyName and companyPosition and migrates them into Player.jobs", async () => {
      const savePayload = await buildLegacySavePayload({
        versionSave: JSON.stringify("0.41.0"),
        playerOverrides: {
          jobs: {},
          companyName: CompanyName.ECorp,
          companyPosition: { data: { positionName: JobName.software2 } },
        },
      });

      const ok = await loadGame(savePayload);
      expect(ok).toBe(true);
      expect(Player.jobs[CompanyName.ECorp]).toBe(JobName.software2);
      expect(Object.hasOwn(Player, "companyName")).toBe(false);
      expect(Object.hasOwn(Player, "companyPosition")).toBe(false);
    });

    test("PlayerObject.jsonReviver still blocks infiltration, arbitrary keys, prototype keys, and method overwrites, and Replacer never re-emits legacy keys", () => {
      const base = JSON.parse(JSON.stringify(new PlayerObject(), Replacer)) as SerializedEnvelope;
      const crafted = JSON.stringify({
        ctor: "PlayerObject",
        data: {
          ...base.data,
          infiltration: { forged: true },
          arbitraryJunk: "should-not-copy",
          calculateSkill: null,
          activeSourceFileLvl: 999,
          hacking_exp: 12_345,
          go: { stats: {} },
        },
      });
      const withProto = crafted.replace('"arbitraryJunk"', '"__proto__":{"polluted":true},"arbitraryJunk"');

      const revived = loadPlayer(withProto);
      expect(revived.infiltration).toBeNull();
      expect(Object.hasOwn(revived, "arbitraryJunk")).toBe(false);
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
      expect(typeof revived.calculateSkill).toBe("function");
      expect(typeof revived.activeSourceFileLvl).toBe("function");
      expect((revived as unknown as Record<string, unknown>).hacking_exp).toBe(12_345);
      expect((revived as unknown as Record<string, unknown>).go).toStrictEqual({ stats: {} });

      // Re-serialization must strictly follow PlayerObject.includedKeys and omit legacy migration keys
      const reserialized = JSON.parse(JSON.stringify(revived, Replacer)) as SerializedEnvelope;
      expect(Object.hasOwn(reserialized.data, "hacking_exp")).toBe(false);
      expect(Object.hasOwn(reserialized.data, "go")).toBe(false);
      expect(Object.hasOwn(reserialized.data, "infiltration")).toBe(false);
    });
  });

  describe("Q9-2: Pre-migration sanitizers normalize Graphene BranchiBlades typo and legacy Message objects instead of deleting them", () => {
    test("Player and Sleeve revivers normalize 'Graphene BranchiBlades Upgrade' to AugmentationName.GrapheneBrachiBlades while dropping invalid augs", async () => {
      const sleeveEnvelope = JSON.parse(JSON.stringify(new Sleeve(), Replacer)) as SerializedEnvelope;
      sleeveEnvelope.data.augmentations = [
        { name: "Graphene BranchiBlades Upgrade", level: 1 },
        { name: "NotARealAug", level: 1 },
      ];
      sleeveEnvelope.data.queuedAugmentations = [
        { name: "Graphene BranchiBlades Upgrade", level: 1 },
        { name: "AlsoFake", level: 1 },
      ];

      const savePayload = await buildLegacySavePayload({
        versionSave: JSON.stringify("0.55.0"),
        playerOverrides: {
          augmentations: [
            { name: "Graphene BranchiBlades Upgrade", level: 1 },
            { name: "BogusPlayerAug", level: 1 },
          ],
          queuedAugmentations: [
            { name: "Graphene BranchiBlades Upgrade", level: 1 },
            { name: "BogusQueuedAug", level: 1 },
          ],
          sleeves: [sleeveEnvelope],
        },
      });

      const ok = await loadGame(savePayload);
      expect(ok).toBe(true);
      expect(Player.augmentations.some((aug) => aug.name === AugmentationName.GrapheneBrachiBlades)).toBe(true);
      expect(Player.augmentations.some((aug) => (aug.name as string) === "BogusPlayerAug")).toBe(false);
      // Already-installed non-repeatable aug is dropped from queuedAugmentations by Q12-AP-1 cross-validation
      expect(Player.queuedAugmentations).toStrictEqual([]);

      // When not already installed, queued typo still normalizes cleanly to GrapheneBrachiBlades
      const queuedOnlySave = await buildLegacySavePayload({
        versionSave: JSON.stringify("0.55.0"),
        playerOverrides: {
          augmentations: [],
          queuedAugmentations: [
            { name: "Graphene BranchiBlades Upgrade", level: 1 },
            { name: "BogusQueuedAug", level: 1 },
          ],
          sleeves: [sleeveEnvelope],
        },
      });
      expect(await loadGame(queuedOnlySave)).toBe(true);
      expect(Player.queuedAugmentations).toStrictEqual([{ name: AugmentationName.GrapheneBrachiBlades, level: 1 }]);
      expect(Player.sleeves).toHaveLength(1);
      expect(Player.sleeves[0].augmentations).toStrictEqual([
        { name: AugmentationName.GrapheneBrachiBlades, level: 1 },
      ]);
      expect(Player.sleeves[0].queuedAugmentations).toStrictEqual([
        { name: AugmentationName.GrapheneBrachiBlades, level: 1 },
      ]);
    });

    test("BaseServer.fromJSONBase extracts filenames from legacy Message objects (wrapped ctor & unwrapped) while dropping garbage and duplicates", async () => {
      const legacyMessages = [
        { ctor: "Message", data: { filename: MessageFilename.CyberSecTest, msg: "Old wrapped message" } },
        { filename: MessageFilename.NiteSecTest, msg: "Already unwrapped message" },
        LiteratureName.HackersStartingHandbook,
        { ctor: "Message", data: { filename: MessageFilename.CyberSecTest, msg: "Duplicate wrapped message" } },
        null,
        42,
        {},
        { filename: "" },
        { filename: 123 },
      ];

      // 1. Direct Server revival via loadAllServers()
      const allServersPayload = JSON.stringify({
        home: {
          ctor: "Server",
          data: {
            hostname: "home",
            ip: "10.0.0.1",
            messages: legacyMessages,
          },
        },
      });
      loadAllServers(allServersPayload);
      const revivedHome = GetServer(SpecialServers.Home);
      expect(revivedHome?.messages).toStrictEqual([
        MessageFilename.CyberSecTest,
        MessageFilename.NiteSecTest,
        LiteratureName.HackersStartingHandbook,
      ]);

      // 2. Full end-to-end pre-0.56.1 loadGame()
      setupBasicTestingEnvironment();
      const savePayload = await buildLegacySavePayload({
        versionSave: JSON.stringify("0.55.0"),
        homeOverrides: {
          messages: legacyMessages,
        },
      });
      const ok = await loadGame(savePayload);
      expect(ok).toBe(true);
      const loadedHome = GetServer(SpecialServers.Home);
      expect(loadedHome?.messages).toStrictEqual([
        MessageFilename.CyberSecTest,
        MessageFilename.NiteSecTest,
        LiteratureName.HackersStartingHandbook,
      ]);

      // Direct Sleeve reviver also normalizes typo without needing full loadGame()
      const directSleeveJson = JSON.stringify({
        ctor: "Sleeve",
        data: {
          augmentations: [{ name: "Graphene BranchiBlades Upgrade", level: 1 }],
        },
      });
      const directSleeve = JSON.parse(directSleeveJson, Reviver) as Sleeve;
      expect(directSleeve.augmentations).toStrictEqual([{ name: AugmentationName.GrapheneBrachiBlades, level: 1 }]);
    });

    test("deduplicates coexisting typo + canonical GrapheneBrachiBlades and normalizes invalid levels on Player and Sleeve", () => {
      const basePlayer = JSON.parse(JSON.stringify(new PlayerObject(), Replacer)) as SerializedEnvelope;
      const baseSleeve = JSON.parse(JSON.stringify(new Sleeve(), Replacer)) as SerializedEnvelope;
      baseSleeve.data.augmentations = [
        { name: "Graphene BranchiBlades Upgrade", level: 0 },
        { name: AugmentationName.GrapheneBrachiBlades, level: 1 },
        { name: AugmentationName.NeuroFluxGovernor, level: 2 },
        { name: AugmentationName.NeuroFluxGovernor, level: 3 },
      ];
      baseSleeve.data.queuedAugmentations = [
        { name: AugmentationName.GrapheneBrachiBlades, level: 1 },
        { name: "Graphene BranchiBlades Upgrade", level: 2 },
      ];

      const craftedPlayerJson = JSON.stringify({
        ctor: "PlayerObject",
        data: {
          ...basePlayer.data,
          augmentations: [
            { name: "Graphene BranchiBlades Upgrade", level: null },
            { name: AugmentationName.GrapheneBrachiBlades, level: 1 },
            { name: AugmentationName.NeuroFluxGovernor, level: 4 },
            { name: AugmentationName.NeuroFluxGovernor, level: 5 },
          ],
          queuedAugmentations: [
            { name: AugmentationName.GrapheneBrachiBlades, level: 1 },
            { name: "Graphene BranchiBlades Upgrade", level: 99 },
          ],
          sleeves: [baseSleeve],
        },
      });

      const revived = loadPlayer(craftedPlayerJson);
      expect(revived.augmentations).toStrictEqual([
        { name: AugmentationName.GrapheneBrachiBlades, level: 1 },
        { name: AugmentationName.NeuroFluxGovernor, level: 5 },
      ]);
      // Overlapping already-installed non-repeatable augs are dropped from queuedAugmentations by Q12-AP-1
      expect(revived.queuedAugmentations).toStrictEqual([]);

      // Non-overlapping duplicate typo entries in queuedAugmentations still deduplicate to a single level-1 entry
      const queuedTypoOnlyJson = JSON.stringify({
        ctor: "PlayerObject",
        data: {
          ...basePlayer.data,
          augmentations: [],
          queuedAugmentations: [
            { name: AugmentationName.GrapheneBrachiBlades, level: 1 },
            { name: "Graphene BranchiBlades Upgrade", level: 99 },
          ],
        },
      });
      expect(loadPlayer(queuedTypoOnlyJson).queuedAugmentations).toStrictEqual([
        { name: AugmentationName.GrapheneBrachiBlades, level: 1 },
      ]);
      expect(revived.sleeves[0].augmentations).toStrictEqual([
        { name: AugmentationName.GrapheneBrachiBlades, level: 1 },
        { name: AugmentationName.NeuroFluxGovernor, level: 2 },
        { name: AugmentationName.NeuroFluxGovernor, level: 3 },
      ]);
      expect(revived.sleeves[0].queuedAugmentations).toStrictEqual([
        { name: AugmentationName.GrapheneBrachiBlades, level: 1 },
      ]);

      // Invalid levels on solo typo entry normalize cleanly to level 1
      for (const badLevel of [0, 2, null, "bad"]) {
        const soloJson = JSON.stringify({
          ctor: "Sleeve",
          data: { augmentations: [{ name: "Graphene BranchiBlades Upgrade", level: badLevel }] },
        });
        const solo = JSON.parse(soloJson, Reviver) as Sleeve;
        expect(solo.augmentations).toStrictEqual([{ name: AugmentationName.GrapheneBrachiBlades, level: 1 }]);
      }
    });
  });
});
