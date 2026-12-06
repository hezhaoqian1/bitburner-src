import { CityName, CorpUnlockName, IndustryType } from "@enums";
import { Player } from "@player";
import {
  createDivision,
  purchaseOffice,
  purchaseWarehouse,
  removeDivision,
  research,
} from "../../src/Corporation/Actions";
import { Corporation } from "../../src/Corporation/Corporation";
import * as corpConstants from "../../src/Corporation/data/Constants";
import { IndustryResearchTrees, resetIndustryResearchTrees } from "../../src/Corporation/data/IndustryData";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { fixDoImportIssue, getNS, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

describe("Wave Q23-B: Corporation Ghost Warehouse Guard & Division Removal Research Tree Reset", () => {
  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    jest.useRealTimers();
    prestigeWorkerScripts();
    workerScripts.clear();
    cancelAllPendingSpawns();
    setupBasicTestingEnvironment();
    Player.corporation = null;
    resetIndustryResearchTrees();
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    Player.corporation = null;
    resetIndustryResearchTrees();
    prestigeWorkerScripts();
    workerScripts.clear();
    cancelAllPendingSpawns();
    jest.restoreAllMocks();
  });

  test("Q23-3: purchaseWarehouse (Actions & NS API) rejects cities without an office without deducting funds or creating ghost warehouses, then succeeds once expanded", () => {
    Player.sourceFiles.set(3, 3);
    const corp = new Corporation({ name: "GuardCorp", seedFunded: false });
    corp.funds = 1e15;
    corp.unlocks.add(CorpUnlockName.WarehouseAPI);
    corp.unlocks.add(CorpUnlockName.OfficeAPI);
    Player.corporation = corp;

    createDivision(corp, IndustryType.Agriculture, "Agri");
    const agri = corp.divisions.get("Agri");
    if (!agri) {
      throw new Error("Expected Agri division to exist");
    }

    // Division starts with an office & warehouse in Sector-12 only, NOT in Aevum
    expect(agri.offices[CityName.Sector12]).toBeDefined();
    expect(agri.offices[CityName.Aevum]).toBeUndefined();
    expect(agri.warehouses[CityName.Aevum]).toBeUndefined();

    const fundsBeforeDirect = corp.funds;
    const countBeforeDirect = corp.numberOfOfficesAndWarehouses;

    // 1. Direct Action purchaseWarehouse in city without office -> no-op (no funds deducted, no ghost warehouse, no counter bump)
    purchaseWarehouse(corp, agri, CityName.Aevum);
    expect(corp.funds).toBe(fundsBeforeDirect);
    expect(agri.warehouses[CityName.Aevum]).toBeUndefined();
    expect(corp.numberOfOfficesAndWarehouses).toBe(countBeforeDirect);

    // 2. Netscript ns.corporation.purchaseWarehouse in city without office -> throws standard "has not expanded to" error
    const ns = getNS(SpecialServers.Home);
    expect(() => ns.corporation.purchaseWarehouse("Agri", CityName.Aevum)).toThrow(
      `Agri has not expanded to '${CityName.Aevum}'`,
    );
    expect(corp.funds).toBe(fundsBeforeDirect);
    expect(agri.warehouses[CityName.Aevum]).toBeUndefined();
    expect(corp.numberOfOfficesAndWarehouses).toBe(countBeforeDirect);

    // 3. Once an office IS opened in Aevum, purchaseWarehouse succeeds cleanly via NS API
    purchaseOffice(corp, agri, CityName.Aevum);
    expect(agri.offices[CityName.Aevum]).toBeDefined();
    expect(agri.warehouses[CityName.Aevum]).toBeUndefined();
    const fundsBeforeValidPurchase = corp.funds;
    const countBeforeValidPurchase = corp.numberOfOfficesAndWarehouses;

    ns.corporation.purchaseWarehouse("Agri", CityName.Aevum);
    expect(agri.warehouses[CityName.Aevum]).toBeDefined();
    expect(corp.funds).toBe(fundsBeforeValidPurchase - corpConstants.warehouseInitialCost);
    expect(corp.numberOfOfficesAndWarehouses).toBe(countBeforeValidPurchase + 1);

    // 4. Duplicate purchase in city that already owns a warehouse remains a clean no-op
    const fundsAfterValid = corp.funds;
    const countAfterValid = corp.numberOfOfficesAndWarehouses;
    ns.corporation.purchaseWarehouse("Agri", CityName.Aevum);
    expect(corp.funds).toBe(fundsAfterValid);
    expect(corp.numberOfOfficesAndWarehouses).toBe(countAfterValid);
  });

  test("Q23-4: removeDivision resets IndustryResearchTrees when removing the last division of an industry, and preserves research while a sibling division of the same industry remains", () => {
    const corp = new Corporation({ name: "ResearchCorp", seedFunded: false });
    corp.funds = 1e15;
    Player.corporation = corp;

    // 1. Single-division industry: research -> remove ONLY division -> recreate same industry starts with EMPTY research
    createDivision(corp, IndustryType.Agriculture, "AgriSolo");
    const agriSolo = corp.divisions.get("AgriSolo");
    if (!agriSolo) {
      throw new Error("Expected AgriSolo division");
    }
    agriSolo.researchPoints = 1e9;
    research(agriSolo, "Hi-Tech R&D Laboratory");
    expect(agriSolo.researched.has("Hi-Tech R&D Laboratory")).toBe(true);
    expect(IndustryResearchTrees[IndustryType.Agriculture].researched.has("Hi-Tech R&D Laboratory")).toBe(true);

    removeDivision(corp, "AgriSolo");
    expect(corp.divisions.has("AgriSolo")).toBe(false);
    expect(IndustryResearchTrees[IndustryType.Agriculture].researched.size).toBe(0);
    expect(IndustryResearchTrees[IndustryType.Agriculture].root.researched).toBe(false);

    createDivision(corp, IndustryType.Agriculture, "AgriFresh");
    const agriFresh = corp.divisions.get("AgriFresh");
    if (!agriFresh) {
      throw new Error("Expected AgriFresh division");
    }
    expect(agriFresh.researched.size).toBe(0);
    expect(agriFresh.researched.has("Hi-Tech R&D Laboratory")).toBe(false);

    // 2. Multi-division same-industry: removing ONE of TWO divisions MUST preserve IndustryResearchTrees & research
    createDivision(corp, IndustryType.Tobacco, "TobA");
    createDivision(corp, IndustryType.Tobacco, "TobB");
    const tobA = corp.divisions.get("TobA");
    const tobB = corp.divisions.get("TobB");
    if (!tobA || !tobB) {
      throw new Error("Expected TobA and TobB divisions");
    }
    tobA.researchPoints = 1e9;
    research(tobA, "Hi-Tech R&D Laboratory");
    expect(tobA.researched.has("Hi-Tech R&D Laboratory")).toBe(true);
    expect(tobB.researched.has("Hi-Tech R&D Laboratory")).toBe(true);
    expect(IndustryResearchTrees[IndustryType.Tobacco].researched.has("Hi-Tech R&D Laboratory")).toBe(true);

    // Remove TobA while TobB remains -> Tobacco research MUST be preserved
    removeDivision(corp, "TobA");
    expect(IndustryResearchTrees[IndustryType.Tobacco].researched.has("Hi-Tech R&D Laboratory")).toBe(true);
    expect(tobB.researched.has("Hi-Tech R&D Laboratory")).toBe(true);

    // Creating TobC while TobB still exists inherits the live industry research
    createDivision(corp, IndustryType.Tobacco, "TobC");
    const tobC = corp.divisions.get("TobC");
    if (!tobC) {
      throw new Error("Expected TobC division");
    }
    expect(tobC.researched.has("Hi-Tech R&D Laboratory")).toBe(true);

    // Removing BOTH remaining Tobacco divisions -> Tobacco tree MUST now reset
    removeDivision(corp, "TobB");
    expect(IndustryResearchTrees[IndustryType.Tobacco].researched.has("Hi-Tech R&D Laboratory")).toBe(true);
    removeDivision(corp, "TobC");
    expect(IndustryResearchTrees[IndustryType.Tobacco].researched.size).toBe(0);
    expect(IndustryResearchTrees[IndustryType.Tobacco].root.researched).toBe(false);
  });
});
