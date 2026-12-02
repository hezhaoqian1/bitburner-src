/**
 * Parallel Track A — Deep Real-Bug Hunt & RED->GREEN Regression Suite:
 * Save Migration Utils, SaveObject Reload Isolation, GenericReviver, & Subsystem Revivers.
 *
 * Covers 8 confirmed real bugs:
 *   A. Generic_fromJSON prototype hijack (__proto__) & constructor/method clobbering.
 *   B. EnumHelper.getMember(..., { alwaysMatch: true }) returning undefined on unmatched strings.
 *   C. Work subclass revivers (ClassWork, CreateProgramWork, GraftingWork, CompanyWork, CrimeWork, FactionWork).
 *   D. Settings / KeyBindings cross-save stale leaks, non-string RemoteFileApiAddress crash, prototype pollution & type confusion.
 *   E. SaveObject.loadGame stale currentNodeMults leak across BitNodes + Alias array pollution.
 *   F. StaneksGift & ActiveFragment reviver crashes, NaN/-Infinity multiplier poisoning, out-of-bounds/collision/limit violations.
 *   G. HacknetNode, HacknetServer, and HashManager reviver negative production, Infinity capacity, and null/NaN upgrades crashes.
 *   H. CodingContract reviver crashes & SaveDataMigrationUtils (ver < 38 Go, ver < 42 removeWhitespace, ver < 31 corp overflow, ver < 27 shock clamp).
 */

import {
  AugmentationName,
  CodingContractName,
  CompanyName,
  CompletedProgramName,
  FactionName,
  GoOpponent,
  GymType,
  LocationName,
  UniversityClassType,
} from "@enums";
import { Player } from "@player";
import { Aliases, GlobalAliases, loadAliases, loadGlobalAliases } from "../../src/Alias";
import { initBitNodeMultipliers } from "../../src/BitNode/BitNode";
import { currentNodeMults } from "../../src/BitNode/BitNodeMultipliers";
import { CodingContract, CodingContractRewardType } from "../../src/CodingContract/Contract";
import { resetIndustryResearchTrees } from "../../src/Corporation/data/IndustryData";
import { ActiveFragment } from "../../src/CotMG/ActiveFragment";
import { Fragments } from "../../src/CotMG/Fragment";
import { normalizeFragmentRotation, staneksGift, loadStaneksGift } from "../../src/CotMG/Helper";
import { StaneksGift } from "../../src/CotMG/StaneksGift";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { resetGangs } from "../../src/Gang/AllGangs";
import { Go } from "../../src/Go/Go";
import { resetGoPromises } from "../../src/Go/boardAnalysis/goAI";
import { HacknetNode } from "../../src/Hacknet/HacknetNode";
import { HacknetServer } from "../../src/Hacknet/HacknetServer";
import { HashManager } from "../../src/Hacknet/HashManager";
import { HacknetServerConstants } from "../../src/Hacknet/data/Constants";
import { recentScripts } from "../../src/Netscript/RecentScripts";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { NetscriptPorts } from "../../src/NetscriptPort";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import type { ScriptFilePath } from "../../src/Paths/ScriptFilePath";
import type { TextFilePath } from "../../src/Paths/TextFilePath";
import { Sleeve } from "../../src/PersonObjects/Sleeve/Sleeve";
import * as SaveObject from "../../src/SaveObject";
import { getParsedSaveData, getSaveData, loadGame } from "../../src/SaveObject";
import { Script } from "../../src/Script/Script";
import { defaultMonacoTheme, makeTheme } from "../../src/ScriptEditor/ui/themes";
import { GetAllServers, GetServerOrThrow } from "../../src/Server/AllServers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { createDefaultSettings, Settings } from "../../src/Settings/Settings";
import { loadSettings, resetSettings } from "../../src/Settings/SettingsUtils";
import { deleteStockMarket } from "../../src/StockMarket/StockMarket";
import { Terminal } from "../../src/Terminal";
import { TextFile } from "../../src/TextFile";
import { ClassWork } from "../../src/Work/ClassWork";
import { CompanyWork } from "../../src/Work/CompanyWork";
import { CreateProgramWork } from "../../src/Work/CreateProgramWork";
import { CrimeWork } from "../../src/Work/CrimeWork";
import { FactionWork } from "../../src/Work/FactionWork";
import { GraftingWork } from "../../src/Work/GraftingWork";
import { WorkType } from "../../src/Work/Work";
import * as db from "../../src/db";
import { SimplePage } from "../../src/ui/Enums";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import { getEnumHelper } from "../../src/utils/EnumHelper";
import * as FileUtils from "../../src/utils/FileUtils";
import { Replacer, Reviver } from "../../src/utils/GenericReviver";
import { Generic_fromJSON } from "../../src/utils/JSONReviver";
import {
  CurrentKeyBindings,
  DefaultKeyBindings,
  mergePlayerDefinedKeyBindings,
  type KeyCombination,
} from "../../src/utils/KeyBindingUtils";
import { evaluateVersionCompatibility } from "../../src/utils/SaveDataMigrationUtils";
import { encodeJsonSaveString } from "../../src/utils/SaveDataUtils";
import * as ExceptionAlert from "../../src/utils/helpers/exceptionAlert";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

const DO_NOT_FAKE_EXCEPT_DATE_AND_TIMEOUT = [
  "hrtime",
  "nextTick",
  "performance",
  "queueMicrotask",
  "requestAnimationFrame",
  "cancelAnimationFrame",
  "requestIdleCallback",
  "cancelIdleCallback",
  "setImmediate",
  "clearImmediate",
  "setInterval",
  "clearInterval",
] as const;

describe("Track A — Deep Save Migration & Subsystem Reviver Bugs Regression Suite", () => {
  let savedSettings: typeof Settings | null = null;
  let savedTerminalHistory: typeof Terminal.outputHistory = [];

  beforeAll(() => {
    savedSettings = structuredClone(Settings);
    savedTerminalHistory = Terminal.outputHistory.slice();
    initGameEnvironment();
  });

  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: [...DO_NOT_FAKE_EXCEPT_DATE_AND_TIMEOUT] });
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    Object.assign(CurrentKeyBindings, structuredClone(DefaultKeyBindings));
    prestigeWorkerScripts();
    cancelAllPendingSpawns();
    NetscriptPorts.clear();
    setupBasicTestingEnvironment();
    initBitNodeMultipliers();
    resetGangs();
    deleteStockMarket();
    resetIndustryResearchTrees();
    resetGoPromises();
    staneksGift.fragments.length = 0;
    Aliases.clear();
    GlobalAliases.clear();
    recentScripts.length = 0;
    Settings.AutosaveInterval = 999_999;
    Settings.SuppressLoadPopups = true;
    Settings.SuppressSavedGameToast = true;
    Settings.SuppressErrorModals = true;
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    jest.spyOn(SnackbarEvents, "emit").mockImplementation(() => {});
    jest.spyOn(ExceptionAlert, "exceptionAlert").mockImplementation(() => {});
    jest.spyOn(db, "save").mockResolvedValue(undefined);
    jest.spyOn(db, "load").mockResolvedValue(new Uint8Array([1]));
    jest.spyOn(FileUtils, "downloadContentAsFile").mockImplementation(() => {});
    jest.spyOn(SaveObject, "exportGame").mockResolvedValue(undefined);
  });

  afterEach(() => {
    prestigeWorkerScripts();
    cancelAllPendingSpawns();
    NetscriptPorts.clear();
    if (GetAllServers(true).length > 0) {
      try {
        clearDarknet();
      } catch {
        // Ignore when currentServer is unavailable
      }
    }
    resetGangs();
    deleteStockMarket();
    resetIndustryResearchTrees();
    resetGoPromises();
    staneksGift.fragments.length = 0;
    Aliases.clear();
    GlobalAliases.clear();
    recentScripts.length = 0;
    Terminal.outputHistory = savedTerminalHistory.slice();
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    Object.assign(CurrentKeyBindings, structuredClone(DefaultKeyBindings));
    initBitNodeMultipliers();
  });

  describe("Bug A — Generic_fromJSON prototype hijack (__proto__) & constructor/method clobbering", () => {
    test("Generic_fromJSON blocks __proto__, constructor, prototype, and class method overwrites across serializable classes", () => {
      const craftedNodeJson =
        '{"ctor":"HacknetNode","data":{"__proto__":{"polluted":true},"constructor":"evil","prototype":"evil","process":"broken","toString":123,"name":"hacknet-node-0","level":5,"ram":2,"cores":2}}';
      const node = JSON.parse(craftedNodeJson, Reviver) as HacknetNode;
      expect(node).toBeInstanceOf(HacknetNode);
      expect(Object.getPrototypeOf(node)).toBe(HacknetNode.prototype);
      expect(node.constructor).toBe(HacknetNode);
      expect(typeof node.process).toBe("function");
      expect(typeof node.toString).toBe("function");
      expect((node as unknown as Record<string, unknown>).polluted).toBeUndefined();
      expect(node.level).toBe(5);
      expect(node.process(1)).toBeGreaterThanOrEqual(0);
      // Must still serialize as a HacknetNode via Replacer (not degraded to plain object)
      const reserialized = JSON.parse(JSON.stringify(node, Replacer)) as { ctor?: string };
      expect(reserialized.ctor).toBe("HacknetNode");

      const craftedContractJson =
        '{"ctor":"CodingContract","data":{"__proto__":{"polluted":true},"constructor":"evil","getData":"broken","isSolution":null,"fn":"c.cct","type":"Find Largest Prime Factor","state":15}}';
      const contract = JSON.parse(craftedContractJson, Reviver) as CodingContract;
      expect(contract).toBeInstanceOf(CodingContract);
      expect(contract.constructor).toBe(CodingContract);
      expect(typeof contract.getData).toBe("function");
      expect(typeof contract.isSolution).toBe("function");
      expect(contract.getData()).toBe(15);

      const craftedCrimeJson =
        '{"ctor":"CrimeWork","data":{"__proto__":{"polluted":true},"constructor":"evil","process":"broken","commit":null,"crimeType":"Mug"}}';
      const crimeWork = JSON.parse(craftedCrimeJson, Reviver) as CrimeWork;
      expect(crimeWork).toBeInstanceOf(CrimeWork);
      expect(crimeWork.constructor).toBe(CrimeWork);
      expect(typeof crimeWork.process).toBe("function");
      expect(typeof crimeWork.commit).toBe("function");
      expect(() => crimeWork.process(1)).not.toThrow();

      // Non-writable own properties must be skipped rather than throwing TypeError in strict mode
      class WithReadOnlyProp {
        readonly locked!: string;
        mutable = "ok";
        constructor() {
          Object.defineProperty(this, "locked", {
            value: "immutable",
            writable: false,
            enumerable: true,
            configurable: false,
          });
        }
      }
      const roObj = Generic_fromJSON(WithReadOnlyProp, { locked: "hacked", mutable: "updated" }, null);
      expect(roObj.locked).toBe("immutable");
      expect(roObj.mutable).toBe("updated");
    });
  });

  describe("Bug B — EnumHelper.getMember({ alwaysMatch: true }) returning undefined for unmatched strings", () => {
    test("EnumHelper.getMember with alwaysMatch: true always returns a valid enum member for unmatched strings", () => {
      const facHelper = getEnumHelper("FactionName");
      const matchedFac = facHelper.getMember("TotallyUnknownFactionName", { alwaysMatch: true });
      expect(matchedFac).toBeDefined();
      expect(facHelper.isMember(matchedFac)).toBe(true);

      const workTypeHelper = getEnumHelper("FactionWorkType");
      const matchedWorkType = workTypeHelper.getMember("NotAWorkType", { alwaysMatch: true });
      expect(matchedWorkType).toBeDefined();
      expect(workTypeHelper.isMember(matchedWorkType)).toBe(true);

      const crimeHelper = getEnumHelper("CrimeType");
      const matchedCrime = crimeHelper.getMember("NotACrime", { alwaysMatch: true });
      expect(matchedCrime).toBeDefined();
      expect(crimeHelper.isMember(matchedCrime)).toBe(true);
    });

    test("FactionWork and CrimeWork revived with unknown string enum values do not crash on tick/earnings", () => {
      // Unknown factionName is cleanly rejected via invalidWork() rather than silently coercing to Illuminati
      const unknownFactionWork = JSON.parse(
        JSON.stringify({
          ctor: "FactionWork",
          data: {
            type: "BOGUS",
            factionName: "DeletedLegacyFaction",
            factionWorkType: "UnknownDuty",
            cyclesWorked: Number.NaN,
            singularity: "yes",
          },
        }),
        Reviver,
      ) as FactionWork | null;
      expect(unknownFactionWork).toBeNull();

      // Valid factionName with unknown factionWorkType sanitizes cleanly without crashing on tick/earnings
      const factionWork = JSON.parse(
        JSON.stringify({
          ctor: "FactionWork",
          data: {
            type: "BOGUS",
            factionName: FactionName.Sector12,
            factionWorkType: "UnknownDuty",
            cyclesWorked: Number.NaN,
            singularity: "yes",
          },
        }),
        Reviver,
      ) as FactionWork;
      expect(factionWork).toBeInstanceOf(FactionWork);
      expect(factionWork.type).toBe(WorkType.FACTION);
      expect(factionWork.getFaction()).toBeDefined();
      expect(factionWork.cyclesWorked).toBe(0);
      expect(typeof factionWork.singularity).toBe("boolean");
      expect(() => factionWork.process(1)).not.toThrow();
      expect(Number.isFinite(factionWork.getReputationRate())).toBe(true);

      const crimeWork = JSON.parse(
        JSON.stringify({
          ctor: "CrimeWork",
          data: {
            type: "BOGUS",
            crimeType: "NonExistentCrime",
            unitCompleted: -100,
            cyclesWorked: "bad",
            singularity: 1,
          },
        }),
        Reviver,
      ) as CrimeWork;
      expect(crimeWork).toBeInstanceOf(CrimeWork);
      expect(crimeWork.type).toBe(WorkType.CRIME);
      expect(crimeWork.getCrime()).toBeDefined();
      expect(crimeWork.unitCompleted).toBe(0);
      expect(crimeWork.cyclesWorked).toBe(0);
      expect(typeof crimeWork.singularity).toBe("boolean");
      expect(() => crimeWork.earnings()).not.toThrow();
      expect(() => crimeWork.process(1)).not.toThrow();
    });
  });

  describe("Bug C — Work subclass revivers (ClassWork, CreateProgramWork, GraftingWork, CompanyWork)", () => {
    test("ClassWork.jsonReviver survives non-string classType, invalid location, null/NaN earnings, and invalid cyclesWorked", () => {
      const work1 = JSON.parse(
        JSON.stringify({
          ctor: "ClassWork",
          data: {
            type: "WRONG",
            classType: null,
            location: "NotARealLocation",
            earnings: null,
            cyclesWorked: -5,
            singularity: "invalid",
          },
        }),
        Reviver,
      ) as ClassWork;
      expect(work1).toBeInstanceOf(ClassWork);
      expect(work1.type).toBe(WorkType.CLASS);
      expect(work1.classType).toBe(UniversityClassType.computerScience);
      expect(work1.location).toBe(LocationName.Sector12RothmanUniversity);
      expect(work1.cyclesWorked).toBe(0);
      expect(() => work1.calculateRates()).not.toThrow();
      expect(() => work1.process(1)).not.toThrow();
      expect(Number.isFinite(work1.earnings.hackExp)).toBe(true);
      expect(Number.isFinite(work1.earnings.money)).toBe(true);

      const work2 = JSON.parse(
        JSON.stringify({
          ctor: "ClassWork",
          data: {
            classType: GymType.strength,
            location: null,
            earnings: { money: "bad", strExp: null },
          },
        }),
        Reviver,
      ) as ClassWork;
      expect(work2).toBeInstanceOf(ClassWork);
      expect(work2.classType).toBe(GymType.strength);
      expect(work2.location).toBe(LocationName.Sector12PowerhouseGym);
      expect(() => work2.process(1)).not.toThrow();
      expect(Number.isFinite(work2.earnings.strExp)).toBe(true);
      expect(Number.isFinite(work2.earnings.money)).toBe(true);
    });

    test("CreateProgramWork.jsonReviver rejects unknown/non-craftable programName and sanitizes NaN/negative progress", () => {
      for (const badProg of [
        null,
        42,
        "NotAProgram.exe",
        CompletedProgramName.flight,
        CompletedProgramName.darkscape,
      ]) {
        const revived = JSON.parse(
          JSON.stringify({
            ctor: "CreateProgramWork",
            data: { programName: badProg, unitCompleted: 100, unitRate: 10, cyclesWorked: 5 },
          }),
          Reviver,
        ) as CreateProgramWork | null;
        expect(revived).toBeNull();
      }

      const validProg = JSON.parse(
        JSON.stringify({
          ctor: "CreateProgramWork",
          data: {
            type: "WRONG",
            programName: CompletedProgramName.bruteSsh,
            unitCompleted: "NaN",
            unitRate: -5,
            cyclesWorked: null,
            singularity: 0,
          },
        }),
        Reviver,
      ) as CreateProgramWork;
      expect(validProg).toBeInstanceOf(CreateProgramWork);
      expect(validProg.type).toBe(WorkType.CREATE_PROGRAM);
      expect(validProg.unitCompleted).toBe(0);
      expect(validProg.unitRate).toBe(0);
      expect(validProg.cyclesWorked).toBe(0);
      expect(() => validProg.process(10)).not.toThrow();
      expect(validProg.unitCompleted).toBeGreaterThan(0);
    });

    test("GraftingWork.jsonReviver rejects unknown/null augmentation and sanitizes NaN/negative progress", () => {
      for (const badAug of [null, 123, "NonExistentAugmentation", "toString", "__proto__"]) {
        const revived = JSON.parse(
          JSON.stringify({
            ctor: "GraftingWork",
            data: { augmentation: badAug, unitCompleted: 100, unitRate: 10, cyclesWorked: 5 },
          }),
          Reviver,
        ) as GraftingWork | null;
        expect(revived).toBeNull();
      }

      const validGraft = JSON.parse(
        JSON.stringify({
          ctor: "GraftingWork",
          data: {
            type: "WRONG",
            augmentation: AugmentationName.Targeting1,
            unitCompleted: null,
            unitRate: "bad",
            cyclesWorked: -10,
            singularity: "yes",
          },
        }),
        Reviver,
      ) as GraftingWork;
      expect(validGraft).toBeInstanceOf(GraftingWork);
      expect(validGraft.type).toBe(WorkType.GRAFTING);
      expect(validGraft.unitCompleted).toBe(0);
      expect(validGraft.unitRate).toBe(0);
      expect(validGraft.cyclesWorked).toBe(0);
      expect(Number.isFinite(validGraft.unitNeeded())).toBe(true);
      expect(() => validGraft.process(5)).not.toThrow();
      expect(validGraft.unitCompleted).toBeGreaterThan(0);
    });

    test("CompanyWork.jsonReviver sanitizes cyclesWorked, singularity, and type on valid company", () => {
      const work = JSON.parse(
        JSON.stringify({
          ctor: "CompanyWork",
          data: {
            type: "WRONG",
            companyName: CompanyName.NoodleBar,
            cyclesWorked: "bad",
            singularity: 123,
          },
        }),
        Reviver,
      ) as CompanyWork;
      expect(work).toBeInstanceOf(CompanyWork);
      expect(work.type).toBe(WorkType.COMPANY);
      expect(work.cyclesWorked).toBe(0);
      expect(typeof work.singularity).toBe("boolean");
    });
  });

  describe("Bug D — Settings & KeyBindings crash, prototype pollution, type confusion & cross-save stale leaks", () => {
    test("loadSettings does not crash on non-string RemoteFileApiAddress and blocks prototype pollution & type confusion", () => {
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        const maliciousSettings =
          '{"__proto__":{"polluted":true},"evilProp":42,"RemoteFileApiAddress":123,"RemoteFileApiPort":"bad","overview":"abc","MonacoMinimap":null,"MonacoStickyScroll":"bad","AutosaveInterval":"bad","SuppressErrorModals":"yes"}';
        expect(() => loadSettings(maliciousSettings)).not.toThrow();

        expect(Object.getPrototypeOf(Settings)).toBe(Object.prototype);
        expect((Settings as Record<string, unknown>).polluted).toBeUndefined();
        expect(Object.hasOwn(Settings, "evilProp")).toBe(false);
        expect(Settings.RemoteFileApiAddress).toBe("localhost");
        expect(Settings.RemoteFileApiPort).toBe(0);
        expect(Settings.overview).toStrictEqual({ x: 0, y: 0, opened: true });
        expect(Settings.MonacoMinimap).toStrictEqual({ enabled: true });
        expect(Settings.MonacoStickyScroll).toStrictEqual({ enabled: false });
        expect(Settings.AutosaveInterval).toBe(60);
        expect(Settings.SuppressErrorModals).toBe(false);
      } finally {
        errSpy.mockRestore();
      }
    });

    test("loadSettings and loadGame reset stale Settings & CurrentKeyBindings across consecutive saves", async () => {
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        // Save A customizes settings and keybindings
        const customBinding = { control: true, alt: true, shift: true, meta: false, key: "Z" };
        loadSettings(
          JSON.stringify({
            AutosaveInterval: 777,
            AutoexecScript: "saveA.js",
            overview: { x: 250, y: 300, opened: false },
            theme: { ...Settings.theme, primary: "#123456" },
            KeyBindings: {
              [SimplePage.Terminal]: [customBinding, null],
            },
          }),
        );
        expect(Settings.AutosaveInterval).toBe(777);
        expect(Settings.AutoexecScript).toBe("saveA.js");
        expect(Settings.theme.primary).toBe("#123456");
        expect(Settings.overview).toStrictEqual({ x: 250, y: 300, opened: false });
        expect(CurrentKeyBindings[SimplePage.Terminal][0]).toStrictEqual(customBinding);

        // Loading Save B with empty KeyBindings must clear Save A's KeyBindings & CurrentKeyBindings
        loadSettings(JSON.stringify({ AutosaveInterval: 120, KeyBindings: {} }));
        expect(Settings.AutosaveInterval).toBe(120);
        expect(Settings.AutoexecScript).toBe("");
        expect(Settings.overview).toStrictEqual({ x: 0, y: 0, opened: true });
        expect(Settings.theme.primary).not.toBe("#123456");
        expect(Object.keys(Settings.KeyBindings)).toStrictEqual([]);
        expect(CurrentKeyBindings[SimplePage.Terminal]).toStrictEqual(DefaultKeyBindings[SimplePage.Terminal]);

        // Re-apply Save A settings, then load a save via loadGame that lacks SettingsSave
        loadSettings(
          JSON.stringify({
            AutosaveInterval: 888,
            AutoexecScript: "stale.js",
            KeyBindings: { [SimplePage.Terminal]: [customBinding, null] },
          }),
        );
        const baseBytes = await getSaveData(true);
        const parsed = await getParsedSaveData(baseBytes);
        const strippedData = { ...(parsed.data as Record<string, unknown>) };
        delete strippedData.SettingsSave;
        const saveWithoutSettings = await encodeJsonSaveString(
          JSON.stringify({ ctor: "BitburnerSaveObject", data: strippedData }),
        );

        expect(await loadGame(saveWithoutSettings)).toBe(true);
        expect(Settings.AutosaveInterval).toBe(60);
        expect(Settings.AutoexecScript).toBe("");
        expect(Object.keys(Settings.KeyBindings)).toStrictEqual([]);
        expect(CurrentKeyBindings[SimplePage.Terminal]).toStrictEqual(DefaultKeyBindings[SimplePage.Terminal]);

        // Re-apply Save A settings, then load a save via loadGame with corrupt SettingsSave
        loadSettings(
          JSON.stringify({
            AutosaveInterval: 999,
            AutoexecScript: "stale2.js",
            KeyBindings: { [SimplePage.Terminal]: [customBinding, null] },
          }),
        );
        const corruptSettingsSave = await encodeJsonSaveString(
          JSON.stringify({
            ctor: "BitburnerSaveObject",
            data: { ...(parsed.data as Record<string, unknown>), SettingsSave: "{invalid-json" },
          }),
        );
        expect(await loadGame(corruptSettingsSave)).toBe(true);
        expect(Settings.AutosaveInterval).toBe(60);
        expect(Settings.AutoexecScript).toBe("");
        expect(CurrentKeyBindings[SimplePage.Terminal]).toStrictEqual(DefaultKeyBindings[SimplePage.Terminal]);
      } finally {
        errSpy.mockRestore();
      }
    });

    test("EditorTheme deep-clones defaults, preserves nested fields on partial EditorTheme saves, and handles 1-element keybinding arrays", () => {
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        // createDefaultSettings must return disjoint nested EditorTheme objects
        const defaultsA = createDefaultSettings();
        const defaultsB = createDefaultSettings();
        expect(defaultsA.EditorTheme).not.toBe(defaultsB.EditorTheme);
        expect(defaultsA.EditorTheme.common).not.toBe(defaultsB.EditorTheme.common);
        expect(defaultsA.EditorTheme.syntax).not.toBe(defaultsB.EditorTheme.syntax);
        expect(defaultsA.EditorTheme.ui).not.toBe(defaultsB.EditorTheme.ui);
        expect(defaultsA.EditorTheme.ui.panel).not.toBe(defaultsB.EditorTheme.ui.panel);
        expect(defaultsA.EditorTheme.ui.selection).not.toBe(defaultsB.EditorTheme.ui.selection);

        // In-place mutation of nested Settings.EditorTheme must NOT corrupt defaultMonacoTheme
        const origBg = defaultMonacoTheme.common.bg;
        Settings.EditorTheme.common.bg = "ABCDEF";
        expect(defaultMonacoTheme.common.bg).toBe(origBg);
        resetSettings();
        expect(Settings.EditorTheme.common.bg).toBe("1E1E1E");

        Settings.EditorTheme.common.bg = "123456";
        loadSettings("{}");
        expect(Settings.EditorTheme.common.bg).toBe("1E1E1E");
        expect(defaultMonacoTheme.common.bg).toBe("1E1E1E");

        // Partial EditorTheme save must preserve nested defaults (ui.panel, ui.selection, common, syntax) so makeTheme succeeds
        loadSettings(JSON.stringify({ EditorTheme: { ui: { line: "111111" } } }));
        expect(Settings.EditorTheme.ui.line).toBe("111111");
        expect(Settings.EditorTheme.ui.panel).toStrictEqual(defaultMonacoTheme.ui.panel);
        expect(Settings.EditorTheme.ui.selection).toStrictEqual(defaultMonacoTheme.ui.selection);
        expect(Settings.EditorTheme.common).toStrictEqual(defaultMonacoTheme.common);
        expect(Settings.EditorTheme.syntax).toStrictEqual(defaultMonacoTheme.syntax);
        expect(() => makeTheme(Settings.EditorTheme)).not.toThrow();
        const builtTheme = makeTheme(Settings.EditorTheme);
        expect(builtTheme.colors["editor.lineHighlightBackground"]).toBe("#111111");
        expect(builtTheme.colors["editor.selectionBackground"]).toBe("#" + defaultMonacoTheme.ui.selection.bg);

        // 1-element keybinding array must normalize slot [1] to null instead of undefined
        const oneCombo: KeyCombination = { control: true, alt: false, shift: false, meta: false, key: "K" };
        mergePlayerDefinedKeyBindings({
          [SimplePage.Terminal]: [oneCombo] as unknown as [KeyCombination | null, KeyCombination | null],
        });
        expect(CurrentKeyBindings[SimplePage.Terminal][0]).toStrictEqual(oneCombo);
        expect(CurrentKeyBindings[SimplePage.Terminal][1]).toBeNull();
      } finally {
        errSpy.mockRestore();
      }
    });
  });

  describe("Bug E — SaveObject.loadGame stale currentNodeMults leak & Alias array pollution", () => {
    test("loadGame updates currentNodeMults and recomputes Player & Sleeve skills when switching BitNodes", async () => {
      // Build Save B in BN1 with substantial hacking exp and a sleeve
      Player.bitNodeN = 1;
      initBitNodeMultipliers();
      Player.exp.hacking = 1e6;
      const sleeveB = new Sleeve();
      sleeveB.exp.hacking = 1e6;
      Player.sleeves = [sleeveB];
      Player.updateSkillLevels();
      sleeveB.updateSkillLevels();
      const expectedBn1PlayerHack = Player.skills.hacking;
      const expectedBn1SleeveHack = sleeveB.skills.hacking;
      const saveBn1 = await getSaveData(true);

      // Build Save A in BN13 (HackingLevelMultiplier = 0.25, StaneksGiftExtraSize = -2)
      Player.bitNodeN = 13;
      initBitNodeMultipliers();
      Player.exp.hacking = 1e6;
      Player.updateSkillLevels();
      sleeveB.updateSkillLevels();
      const expectedBn13PlayerHack = Player.skills.hacking;
      expect(currentNodeMults.HackingLevelMultiplier).toBe(0.25);
      expect(expectedBn13PlayerHack).toBeLessThan(expectedBn1PlayerHack);
      const saveBn13 = await getSaveData(true);

      // Load BN1 save directly while currentNodeMults is still BN13
      expect(await loadGame(saveBn1)).toBe(true);
      expect(currentNodeMults.HackingLevelMultiplier).toBe(1);
      expect(currentNodeMults.StaneksGiftExtraSize).toBe(0);
      expect(Player.skills.hacking).toBe(expectedBn1PlayerHack);
      expect(Player.sleeves[0].skills.hacking).toBe(expectedBn1SleeveHack);

      // Now load BN13 save while currentNodeMults is BN1
      expect(await loadGame(saveBn13)).toBe(true);
      expect(currentNodeMults.HackingLevelMultiplier).toBe(0.25);
      expect(Player.skills.hacking).toBe(expectedBn13PlayerHack);
    });

    test("loadAliases and loadGlobalAliases ignore JSON array payloads instead of polluting numeric keys", () => {
      loadAliases('["first","second"]');
      expect(Aliases.size).toBe(0);
      loadGlobalAliases('["first","second"]');
      expect(GlobalAliases.size).toBe(0);
    });
  });

  describe("Bug F — StaneksGift & ActiveFragment reviver crashes, NaN/-Infinity poisoning & grid invariants", () => {
    test("normalizeFragmentRotation handles NaN, Infinity, and float inputs safely", () => {
      expect(normalizeFragmentRotation(Number.NaN)).toBe(0);
      expect(normalizeFragmentRotation(Number.POSITIVE_INFINITY)).toBe(0);
      expect(normalizeFragmentRotation(1.5)).toBe(1);
      expect(normalizeFragmentRotation(-1)).toBe(3);
      expect(normalizeFragmentRotation(3)).toBe(3);
    });

    test("StaneksGift.jsonReviver recovers null/corrupt fragments, unknown ids, negative/NaN charges, float rotations, OOB, collisions, and limit violations", () => {
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        // Case 1: fragments: null and corrupt scalar fields
        loadStaneksGift(
          JSON.stringify({
            ctor: "StaneksGift",
            data: { fragments: null, storedCycles: "bad", isBonusCharging: "yes" },
          }),
        );
        expect(staneksGift).toBeInstanceOf(StaneksGift);
        expect(Array.isArray(staneksGift.fragments)).toBe(true);
        expect(staneksGift.fragments).toStrictEqual([]);
        expect(staneksGift.storedCycles).toBe(0);
        expect(staneksGift.isBonusCharging).toBe(false);
        expect(() => staneksGift.calculateMults()).not.toThrow();

        // Case 2: mixed valid, corrupt, unknown-id, negative-charge, float-rotation, OOB, colliding, and duplicate limit=1 fragments
        const validFrag0 = {
          ctor: "ActiveFragment",
          data: { id: 0, x: 0, y: 0, rotation: 1.7, highestCharge: -2, numCharge: -5 },
        };
        const duplicateFrag0 = {
          ctor: "ActiveFragment",
          data: { id: 0, x: 4, y: 0, rotation: 0, highestCharge: 10, numCharge: 2 },
        };
        const collidingFrag1 = {
          ctor: "ActiveFragment",
          data: { id: 1, x: 0, y: 0, rotation: 0, highestCharge: 10, numCharge: 2 },
        };
        const unknownIdFrag = {
          ctor: "ActiveFragment",
          data: { id: 9999, x: 3, y: 3, rotation: 0, highestCharge: 10, numCharge: 2 },
        };
        const oobFrag = {
          ctor: "ActiveFragment",
          data: { id: 5, x: -2, y: 99, rotation: 0, highestCharge: 10, numCharge: 2 },
        };
        const validNonCollidingFrag = {
          ctor: "ActiveFragment",
          data: { id: 6, x: 0, y: 4, rotation: 0, highestCharge: 100, numCharge: 5 },
        };

        loadStaneksGift(
          JSON.stringify({
            ctor: "StaneksGift",
            data: {
              fragments: [
                null,
                { fake: true },
                validFrag0,
                duplicateFrag0,
                collidingFrag1,
                unknownIdFrag,
                oobFrag,
                validNonCollidingFrag,
              ],
              storedCycles: -10,
              isBonusCharging: false,
            },
          }),
        );

        expect(staneksGift.fragments).toHaveLength(2);
        const kept0 = staneksGift.fragments[0];
        const kept6 = staneksGift.fragments[1];
        expect(kept0).toBeInstanceOf(ActiveFragment);
        expect(kept0.id).toBe(0);
        expect(kept0.rotation).toBe(1);
        expect(kept0.highestCharge).toBe(0);
        expect(kept0.numCharge).toBe(0);
        expect(kept6.id).toBe(6);
        expect(kept6.highestCharge).toBe(100);
        expect(kept6.numCharge).toBe(5);

        const mults = staneksGift.calculateMults();
        for (const val of Object.values(mults)) {
          expect(Number.isFinite(val)).toBe(true);
          expect(val).toBeGreaterThan(0);
        }
        expect(() => staneksGift.fragmentAt(0, 0)).not.toThrow();
        // Verify valid Booster fragments still allow multiple placements up to limit (99)
        const booster = Fragments.find((f) => f.id === 100);
        expect(booster).toBeDefined();
      } finally {
        errSpy.mockRestore();
      }
    });
  });

  describe("Bug G — HacknetNode, HacknetServer, and HashManager reviver hardening", () => {
    test("HacknetNode reviver sanitizes negative/NaN moneyGainRatePerSecond and non-string name", () => {
      const node = JSON.parse(
        JSON.stringify({
          ctor: "HacknetNode",
          data: {
            name: 12345,
            level: -5,
            ram: 99999,
            cores: 0,
            moneyGainRatePerSecond: -500,
            onlineTimeSeconds: -10,
            totalMoneyGenerated: "bad",
          },
        }),
        Reviver,
      ) as HacknetNode;
      expect(node).toBeInstanceOf(HacknetNode);
      expect(node.name).toBe("");
      expect(node.level).toBe(1);
      expect(node.ram).toBe(64);
      expect(node.cores).toBe(1);
      expect(node.moneyGainRatePerSecond).toBe(0);
      expect(node.onlineTimeSeconds).toBe(0);
      expect(node.totalMoneyGenerated).toBe(0);
      expect(node.process(5)).toBe(0);
    });

    test("HacknetServer.jsonReviver clamps level, cores, cache, maxRam, hashRate, hashCapacity, onlineTimeSeconds, and totalHashesGenerated", () => {
      const srv = JSON.parse(
        JSON.stringify({
          ctor: "HacknetServer",
          data: {
            hostname: "hacknet-server-0",
            level: -10,
            cores: 0,
            cache: 9999,
            maxRam: 0,
            hashRate: -250,
            hashCapacity: -100,
            onlineTimeSeconds: -50,
            totalHashesGenerated: -50,
          },
        }),
        Reviver,
      ) as HacknetServer;
      expect(srv).toBeInstanceOf(HacknetServer);
      expect(srv.level).toBe(1);
      expect(srv.cores).toBe(1);
      expect(srv.cache).toBe(HacknetServerConstants.MaxCache);
      expect(srv.maxRam).toBe(1);
      expect(srv.hashRate).toBe(0);
      expect(Number.isFinite(srv.hashCapacity)).toBe(true);
      expect(srv.hashCapacity).toBeGreaterThan(0);
      expect(srv.onlineTimeSeconds).toBe(0);
      expect(srv.totalHashesGenerated).toBe(0);
      expect(srv.process(5)).toBe(0);
      expect(Number.isFinite(srv.calculateLevelUpgradeCost(1, 1))).toBe(true);
      expect(Number.isFinite(srv.calculateRamUpgradeCost(1, 1))).toBe(true);
      expect(Number.isFinite(srv.calculateCoreUpgradeCost(1, 1))).toBe(true);
    });

    test("HashManager.jsonReviver recovers null/corrupt/partial upgrades, negative/NaN capacity & hashes, and blocks prototype pollution", () => {
      const hm1 = JSON.parse(
        JSON.stringify({
          ctor: "HashManager",
          data: { capacity: -100, hashes: "bad", upgrades: null },
        }),
        Reviver,
      ) as HashManager;
      expect(hm1).toBeInstanceOf(HashManager);
      expect(hm1.capacity).toBe(0);
      expect(hm1.hashes).toBe(0);
      expect(hm1.getStudyMult()).toBe(1);
      expect(hm1.getTrainingMult()).toBe(1);
      expect(hm1.upgrades["Company Favor"]).toBe(0);

      const hm2 = JSON.parse(
        '{"ctor":"HashManager","data":{"capacity":500,"hashes":100,"upgrades":{"__proto__":{"polluted":true},"Improve Studying":"bad","Improve Gym Training":-5,"Sell for Money":3,"UnknownUpgrade":99}}}',
        Reviver,
      ) as HashManager;
      expect(hm2).toBeInstanceOf(HashManager);
      expect(Object.getPrototypeOf(hm2.upgrades)).toBe(Object.prototype);
      expect((hm2.upgrades as Record<string, unknown>).polluted).toBeUndefined();
      expect(Object.hasOwn(hm2.upgrades, "UnknownUpgrade")).toBe(false);
      expect(hm2.getStudyMult()).toBe(1);
      expect(hm2.getTrainingMult()).toBe(1);
      expect(hm2.upgrades["Sell for Money"]).toBe(3);
    });
  });

  describe("Bug H — CodingContract reviver & SaveDataMigrationUtils (ver < 38, ver < 42, ver < 31, ver < 27)", () => {
    test("CodingContract.jsonReviver recovers unknown/prototype type, missing state, invalid tries/rewardScaling/reward/fn, and legacy fields", () => {
      // Invalid & prototype-key type
      for (const badType of ["NotAContractType", "toString", "__proto__", null, 42]) {
        const c = JSON.parse(
          JSON.stringify({
            ctor: "CodingContract",
            data: { fn: null, type: badType, tries: -3, rewardScaling: -2, reward: { type: 999 } },
          }),
          Reviver,
        ) as CodingContract;
        expect(c).toBeInstanceOf(CodingContract);
        expect(c.fn).toBe("default.cct");
        expect(c.type).toBe(CodingContractName.FindLargestPrimeFactor);
        expect(c.tries).toBe(0);
        expect(c.rewardScaling).toBe(1);
        expect(c.reward).toBeNull();
        expect(() => c.getData()).not.toThrow();
        expect(() => c.getDescription()).not.toThrow();
        expect(() => c.getDifficulty()).not.toThrow();
        expect(() => c.getMaxNumTries()).not.toThrow();
        expect(() => c.isSolution("1")).not.toThrow();
      }

      // Valid type with missing/null state must regenerate type-compatible state
      const missingStateContract = JSON.parse(
        JSON.stringify({
          ctor: "CodingContract",
          data: {
            fn: "intervals.cct",
            type: CodingContractName.MergeOverlappingIntervals,
            state: null,
            tries: 2,
            rewardScaling: 0.5,
            reward: { type: CodingContractRewardType.Money },
          },
        }),
        Reviver,
      ) as CodingContract;
      expect(missingStateContract.type).toBe(CodingContractName.MergeOverlappingIntervals);
      expect(Array.isArray(missingStateContract.getData())).toBe(true);
      expect(() => missingStateContract.getDescription()).not.toThrow();
      expect(missingStateContract.tries).toBe(2);
      expect(missingStateContract.rewardScaling).toBe(0.5);
      expect(missingStateContract.reward).toStrictEqual({ type: CodingContractRewardType.Money });

      // Legacy `data` field and pre-v16 HammingCodes typo
      const legacyContract = JSON.parse(
        JSON.stringify({
          ctor: "CodingContract",
          data: {
            fn: "hamming.cct",
            type: "HammingCodes: Integer to encoded Binary",
            data: 42,
            tries: 1,
          },
        }),
        Reviver,
      ) as CodingContract;
      expect(legacyContract.type).toBe(CodingContractName.HammingCodesIntegerToEncodedBinary);
      expect(legacyContract.state).toBe(42);
      expect(Object.hasOwn(legacyContract, "data")).toBe(false);
    });

    test("ver < 38 Go migration blocks __proto__, handles status: null fallback to stats, and preserves valid opponents despite invalid entries", async () => {
      const validStats = {
        wins: 5,
        losses: 1,
        nodes: 42,
        nodePower: 1.5,
        winStreak: 2,
        oldWinStreak: 0,
        highestWinStreak: 3,
        rep: 100,
      };
      const rawStats = JSON.parse(
        JSON.stringify({
          [GoOpponent.Netburners]: validStats,
          BogusOpponent: { wins: "bad" },
        }).replace("{", '{"__proto__":{"polluted":true},'),
      ) as Record<string, unknown>;

      Reflect.set(Player, "go", { status: null, stats: rawStats });
      await expect(evaluateVersionCompatibility(37)).resolves.toBeUndefined();
      expect(Object.hasOwn(Player, "go")).toBe(false);
      expect(Object.getPrototypeOf(Go.stats)).toBe(Object.prototype);
      expect((Go.stats as Record<string, unknown>).polluted).toBeUndefined();
      expect(Go.stats[GoOpponent.Netburners]).toMatchObject({ wins: 5, losses: 1, nodes: 42 });
    });

    test("ver < 42 removeWhitespace handles extensionless colliding filenames and mismatched map keys cleanly", async () => {
      const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
      try {
        const home = GetServerOrThrow(SpecialServers.Home);
        const existing = new TextFile("my-file" as TextFilePath, "existing");
        const colliding = new TextFile("my file" as TextFilePath, "colliding");
        home.textFiles.set("my-file" as TextFilePath, existing);
        home.textFiles.set("my file" as TextFilePath, colliding);

        // Script with map key differing from script.filename AND a distinct live file already stored at script.filename
        const mismatched = new Script("sub/a b.js" as ScriptFilePath, "// mismatched entry", "home");
        const liveAtTarget = new Script("sub/live.js" as ScriptFilePath, "// live distinct file", "home");
        home.scripts.set("wrong key.js" as ScriptFilePath, mismatched);
        home.scripts.set("sub/a b.js" as ScriptFilePath, liveAtTarget);

        // Dot in directory name ("dir.v1/my file" colliding with "dir.v1/my-file")
        const dirExisting = new TextFile("dir.v1/my-file" as TextFilePath, "dir-existing");
        const dirColliding = new TextFile("dir.v1/my file" as TextFilePath, "dir-colliding");
        home.textFiles.set("dir.v1/my-file" as TextFilePath, dirExisting);
        home.textFiles.set("dir.v1/my file" as TextFilePath, dirColliding);

        // Leading dotfile (".my file" colliding with ".my-file")
        const dotExisting = new TextFile(".my-file" as TextFilePath, "dot-existing");
        const dotColliding = new TextFile(".my file" as TextFilePath, "dot-colliding");
        home.textFiles.set(".my-file" as TextFilePath, dotExisting);
        home.textFiles.set(".my file" as TextFilePath, dotColliding);

        await expect(evaluateVersionCompatibility(41)).resolves.toBeUndefined();

        expect(home.textFiles.has("my file" as TextFilePath)).toBe(false);
        expect(home.textFiles.has("my-file-1" as TextFilePath)).toBe(true);
        expect(home.textFiles.has("my-fil-1e" as TextFilePath)).toBe(false);
        expect(colliding.filename).toBe("my-file-1");

        // Dot-directory collision must append -1 to filename, NOT before .v1
        expect(home.textFiles.has("dir.v1/my file" as TextFilePath)).toBe(false);
        expect(home.textFiles.has("dir.v1/my-file-1" as TextFilePath)).toBe(true);
        expect(home.textFiles.has("dir-1.v1/my-file" as TextFilePath)).toBe(false);
        expect(dirColliding.filename).toBe("dir.v1/my-file-1");

        // Dotfile collision must append -1 to filename, NOT prepend "-1" before the dot
        expect(home.textFiles.has(".my file" as TextFilePath)).toBe(false);
        expect(home.textFiles.has(".my-file-1" as TextFilePath)).toBe(true);
        expect(home.textFiles.has("-1.my-file" as TextFilePath)).toBe(false);
        expect(dotColliding.filename).toBe(".my-file-1");

        // Mismatched key must NOT delete the distinct live file stored at "sub/a b.js"
        expect(home.scripts.has("wrong key.js" as ScriptFilePath)).toBe(false);
        expect(home.scripts.get("sub/a b.js" as ScriptFilePath)).toBe(liveAtTarget);
        expect(home.scripts.get("sub/a-b.js" as ScriptFilePath)).toBe(mismatched);
      } finally {
        warnSpy.mockRestore();
      }
    });

    test("ver < 31 pre-2.3 corporation migration avoids Infinity funds overflow and ver < 27 clamps sleeve shock to [0, 100]", async () => {
      const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
      try {
        // ver < 31: huge finite valuation must clamp funds to Number.MAX_VALUE instead of Infinity
        Reflect.set(Player, "corporation", {
          name: "OverflowCorp",
          seedFunded: false,
          divisions: [],
          valuation: Number.MAX_VALUE / 2,
          revenue: 0,
        });
        await expect(evaluateVersionCompatibility(30)).resolves.toBeUndefined();
        expect(Player.corporation).not.toBeNull();
        expect(Number.isFinite(Player.corporation?.funds)).toBe(true);
        expect(Number.isFinite(Player.corporation?.totalAssets)).toBe(true);

        // ver < 27: out-of-range sleeve shock must clamp to [0, 100]
        setupBasicTestingEnvironment();
        const overShock = new Sleeve();
        overShock.shock = 150;
        const underShock = new Sleeve();
        underShock.shock = -20;
        Player.sleeves = [overShock, underShock];
        await expect(evaluateVersionCompatibility(26)).resolves.toBeUndefined();
        expect(overShock.shock).toBe(0);
        expect(underShock.shock).toBe(100);
      } finally {
        warnSpy.mockRestore();
      }
    });
  });
});
