import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";

import { CityName, CorpUnlockName, IndustryType } from "@enums";
import { Player } from "@player";
import { createDivision } from "../../src/Corporation/Actions";
import { Corporation } from "../../src/Corporation/Corporation";
import { Division } from "../../src/Corporation/Division";
import { resetIndustryResearchTrees } from "../../src/Corporation/data/IndustryData";
import { Product } from "../../src/Corporation/Product";
import { Context } from "../../src/Corporation/ui/Context";
import { IndustryDescription } from "../../src/Corporation/ui/IndustryDescription";
import { MakeProductModal } from "../../src/Corporation/ui/modals/MakeProductModal";
import { clearDarknet } from "../../src/DarkNet/api/DarknetEngineApi";
import * as db from "../../src/db";
import { GangMember } from "../../src/Gang/GangMember";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { getParsedSaveData, getSaveData, loadGame } from "../../src/SaveObject";
import { GetAllServers } from "../../src/Server/AllServers";
import { Settings } from "../../src/Settings/Settings";
import { TTheme } from "../../src/Themes/ui/Theme";
import type { SaveData } from "../../src/types";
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

async function buildLegacyCorpSave(versionSave: string): Promise<{ payload: SaveData; initialFunds: number }> {
  const corp = new Corporation({ name: "LegacyInvariantCorp", seedFunded: false });
  const initialFunds = 1e14;
  corp.funds = initialFunds;
  Player.corporation = corp;

  createDivision(corp, IndustryType.Agriculture, "AgriKeep");
  createDivision(corp, IndustryType.Agriculture, "SpringLegacy");
  const agriKeep = corp.divisions.get("AgriKeep");
  const springLegacy = corp.divisions.get("SpringLegacy");
  if (!agriKeep || !springLegacy) {
    throw new Error("Expected AgriKeep and SpringLegacy divisions");
  }
  Reflect.set(springLegacy, "industry", "Spring Water");

  const agriWarehouse = agriKeep.warehouses[CityName.Sector12];
  if (!agriWarehouse) {
    throw new Error("Expected AgriKeep Sector-12 warehouse");
  }
  agriWarehouse.materials.Food.exports.push({
    division: "SpringLegacy",
    city: CityName.Sector12,
    amount: "10",
  });

  Reflect.set(corp.upgrades, "DreamSense", { level: 1, value: 1 });
  (corp.unlocks as Set<string>).add("VeChain");

  const fundsAfterSetup = corp.funds;
  const baseBytes = await getSaveData(false);
  const parsed = await getParsedSaveData(baseBytes);

  const jsonSaveString = JSON.stringify({
    ctor: "BitburnerSaveObject",
    data: {
      ...parsed.data,
      VersionSave: versionSave,
    },
  });
  return { payload: await encodeJsonSaveString(jsonSaveString), initialFunds: fundsAfterSetup };
}

describe("Wave Q-Audit-4B: Legacy Corp Post-Migration Invariant & Gang Ascension Infinity/NaN Guard", () => {
  let savedSettings: typeof Settings | null = null;
  let host: HTMLDivElement;

  beforeAll(() => {
    savedSettings = structuredClone(Settings);
    initGameEnvironment();
  });

  beforeEach(() => {
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    host = document.createElement("div");
    document.body.appendChild(host);
    prestigeWorkerScripts();
    workerScripts.clear();
    cancelAllPendingSpawns();
    setupBasicTestingEnvironment();
    Player.corporation = null;
    resetIndustryResearchTrees();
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
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    Player.corporation = null;
    resetIndustryResearchTrees();
    prestigeWorkerScripts();
    workerScripts.clear();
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

  test("F-2: loadGame strips legacy Spring Water/DreamSense/VeChain on ver>=44 and malformed VersionSave while preserving ver<44 refunds and defensive IndustriesData guards", async () => {
    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    jest.spyOn(console, "warn").mockImplementation(() => {});

    // 1. VersionSave: "44" (bypasses ver < 44 migration) -> post-migration invariant strips all legacy artifacts
    const saveV44 = await buildLegacyCorpSave("44");
    jest.spyOn(db, "load").mockResolvedValue(structuredClone(saveV44.payload));
    expect(await loadGame(saveV44.payload)).toBe(true);
    expect(Player.corporation).not.toBeNull();
    if (!Player.corporation) throw new Error("Expected loaded corporation");
    expect(Player.corporation.divisions.has("SpringLegacy")).toBe(false);
    expect(Player.corporation.divisions.has("AgriKeep")).toBe(true);
    expect(Player.corporation.numberOfOfficesAndWarehouses).toBe(2);
    expect(Object.hasOwn(Player.corporation.upgrades, "DreamSense")).toBe(false);
    expect((Player.corporation.unlocks as Set<string>).has("VeChain")).toBe(false);
    const agriV44 = Player.corporation.divisions.get("AgriKeep");
    expect(agriV44?.warehouses[CityName.Sector12]?.materials.Food.exports).toHaveLength(0);

    // 2. Malformed VersionSave: "null" (evaluateVersionCompatibility skipped in catch) -> post-migration invariant STILL cleans up
    const saveBadVer = await buildLegacyCorpSave("null");
    jest.spyOn(db, "load").mockResolvedValue(structuredClone(saveBadVer.payload));
    expect(await loadGame(saveBadVer.payload)).toBe(true);
    expect(Player.corporation).not.toBeNull();
    if (!Player.corporation) throw new Error("Expected loaded corporation");
    expect(Player.corporation.divisions.has("SpringLegacy")).toBe(false);
    expect(Player.corporation.divisions.has("AgriKeep")).toBe(true);
    expect(Player.corporation.numberOfOfficesAndWarehouses).toBe(2);
    expect(Object.hasOwn(Player.corporation.upgrades, "DreamSense")).toBe(false);
    expect((Player.corporation.unlocks as Set<string>).has("VeChain")).toBe(false);
    const agriBadVer = Player.corporation.divisions.get("AgriKeep");
    expect(agriBadVer?.warehouses[CityName.Sector12]?.materials.Food.exports).toHaveLength(0);

    // 3. Authentic ver < 44 ("43") STILL executes full legacy refund migration BEFORE post-migration cleanup
    const saveV43 = await buildLegacyCorpSave("43");
    jest.spyOn(db, "load").mockResolvedValue(structuredClone(saveV43.payload));
    expect(await loadGame(saveV43.payload)).toBe(true);
    expect(Player.corporation).not.toBeNull();
    if (!Player.corporation) throw new Error("Expected loaded corporation");
    expect(Player.corporation.divisions.has("SpringLegacy")).toBe(false);
    expect(Player.corporation.divisions.has("AgriKeep")).toBe(true);
    expect(Object.hasOwn(Player.corporation.upgrades, "DreamSense")).toBe(false);
    expect((Player.corporation.unlocks as Set<string>).has("VeChain")).toBe(false);
    // Refund: 10e9 (Spring Water) + 4e9 (DreamSense level 1) + 10e9 (VeChain) = 24e9
    expect(Player.corporation.funds).toBeGreaterThanOrEqual(saveV43.initialFunds + 24e9 - 1);

    // 4. Defensive IndustriesData guards on Product.calculateRating, IndustryDescription, and MakeProductModal never throw TypeError
    const corp = new Corporation({ name: "GuardCorp", seedFunded: false });
    const corruptDiv = new Division({ name: "CorruptSpring", corp, industry: IndustryType.Agriculture });
    Reflect.set(corruptDiv, "industry", "Spring Water");
    const prod = new Product({
      name: "P1",
      createCity: CityName.Sector12,
      designInvestment: 1e6,
      advertisingInvestment: 1e6,
    });
    expect(() => prod.calculateRating(corruptDiv)).not.toThrow();
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("Could not find product rating weights"));

    expect(() => {
      act(() => {
        ReactDOM.render(
          React.createElement(
            TTheme,
            null,
            React.createElement(IndustryDescription, {
              industry: "Spring Water" as IndustryType,
              corp,
            }),
          ),
          host,
        );
      });
    }).not.toThrow();

    expect(() => {
      act(() => {
        ReactDOM.render(
          React.createElement(
            TTheme,
            null,
            React.createElement(
              Context.Corporation.Provider,
              { value: corp },
              React.createElement(
                Context.Division.Provider,
                { value: corruptDiv },
                React.createElement(MakeProductModal, { open: true, onClose: jest.fn() }),
              ),
            ),
          ),
          host,
        );
      });
    }).not.toThrow();

    // Verify valid unlocks are preserved by post-migration cleanup
    const validCorp = Player.corporation;
    validCorp.unlocks.add(CorpUnlockName.SmartSupply);
    const validSave = await getSaveData(false);
    const parsedValid = await getParsedSaveData(validSave);
    const playerEnv = JSON.parse(String(parsedValid.data.PlayerSave)) as SerializedEnvelope;
    expect(playerEnv.ctor).toBe("PlayerObject");
    jest.spyOn(db, "load").mockResolvedValue(structuredClone(validSave));
    expect(await loadGame(validSave)).toBe(true);
    expect(Player.corporation?.unlocks.has(CorpUnlockName.SmartSupply)).toBe(true);
  });

  test("F-3: GangMember.getAscensionResults and ascend never produce NaN on Infinity/Infinity or corrupt ascension multipliers", () => {
    const member = new GangMember("OverflowMember");
    member.hack_asc_points = Number.POSITIVE_INFINITY;
    member.hack_exp = 1e6;
    member.str_asc_points = 1000;
    member.str_exp = 1e6;

    const results = member.getAscensionResults();
    expect(results.hack).toBe(1);
    expect(Number.isNaN(results.hack)).toBe(false);
    expect(Number.isFinite(results.str) && results.str > 1).toBe(true);

    // Finite asc_points + finite gain near MAX_VALUE clamps at Number.MAX_VALUE instead of overflowing to Infinity
    member.def_asc_points = Number.MAX_VALUE;
    member.def_exp = Number.MAX_VALUE;
    const preDef = member.getCurrentAscensionMults().def;
    const postDef = member.getAscensionMultsAfterAscend().def;
    expect(Number.isFinite(preDef) && preDef > 0).toBe(true);
    expect(Number.isFinite(postDef) && postDef === preDef).toBe(true);
    expect(member.getAscensionResults().def).toBe(1);

    // ascend() also returns clean non-NaN results and keeps def_asc_points/def finite (not bricked to 1)
    const ascendRes = member.ascend();
    expect(ascendRes.hack).toBe(1);
    expect(Number.isNaN(ascendRes.hack)).toBe(false);
    expect(Number.isFinite(ascendRes.str) && ascendRes.str > 1).toBe(true);
    expect(ascendRes.def).toBe(1);
    expect(member.def_asc_points).toBe(Number.MAX_VALUE);
    expect(Number.isFinite(member.def) && member.def > 1).toBe(true);

    // Corrupt pre <= 0 / NaN / post NaN / finite-to-Infinity ratio guard
    const corruptMember = new GangMember("CorruptMember");
    jest.spyOn(corruptMember, "getCurrentAscensionMults").mockReturnValue({
      hack: 0,
      str: -5,
      def: Number.NaN,
      dex: Number.POSITIVE_INFINITY,
      agi: 10,
      cha: 10,
    });
    jest.spyOn(corruptMember, "getAscensionMultsAfterAscend").mockReturnValue({
      hack: 0,
      str: 10,
      def: 10,
      dex: Number.POSITIVE_INFINITY,
      agi: Number.NaN,
      cha: Number.POSITIVE_INFINITY,
    });
    const corruptResults = corruptMember.getAscensionResults();
    expect(corruptResults).toEqual({
      hack: 1,
      str: 1,
      def: 1,
      dex: 1,
      agi: 1,
      cha: Number.POSITIVE_INFINITY,
    });
  });
});
