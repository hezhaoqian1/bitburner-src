import { FactionName } from "@enums";
import { Player } from "@player";
import { validBitNodes } from "../../src/BitNode/Constants";
import * as corpConstants from "../../src/Corporation/data/Constants";
import { resetIndustryResearchTrees } from "../../src/Corporation/data/IndustryData";
import { ModelIds } from "../../src/DarkNet/Enums";
import { addServerToNetwork, clearDarknet, loadDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { DarknetState } from "../../src/DarkNet/models/DarknetState";
import { DnetServerBuilder } from "../../src/DarkNet/models/DarknetServerOptions";
import { joinFaction } from "../../src/Faction/FactionHelpers";
import { Factions } from "../../src/Faction/Factions";
import { AllGangs, resetGangs } from "../../src/Gang/AllGangs";
import { GangConstants } from "../../src/Gang/data/Constants";
import { recentScripts } from "../../src/Netscript/RecentScripts";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { NetscriptPorts } from "../../src/NetscriptPort";
import { prestigeWorkerScripts, startWorkerScript } from "../../src/NetscriptWorker";
import { FileMetadata } from "../../src/Paths/FileMetadata";
import type { ScriptFilePath } from "../../src/Paths/ScriptFilePath";
import type { TextFilePath } from "../../src/Paths/TextFilePath";
import { PlayerObject } from "../../src/PersonObjects/Player/PlayerObject";
import { RunningScript } from "../../src/Script/RunningScript";
import { Script } from "../../src/Script/Script";
import { DeleteServer, GetAllServers, GetServerOrThrow, saveAllServers } from "../../src/Server/AllServers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Settings } from "../../src/Settings/Settings";
import { deleteStockMarket } from "../../src/StockMarket/StockMarket";
import { TextFile } from "../../src/TextFile";
import { JSONMap } from "../../src/Types/Jsonable";
import * as db from "../../src/db";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import { Replacer, Reviver } from "../../src/utils/GenericReviver";
import * as ExceptionAlert from "../../src/utils/helpers/exceptionAlert";
import { fixDoImportIssue, getNS, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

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

describe("PR #5B Regression Suite (DEC-021 Findings 1.1-1.3 Save-Import Crashes & 2.1-2.3 Div-by-Zero NaN)", () => {
  let savedSettings: typeof Settings | null = null;

  beforeAll(() => {
    savedSettings = structuredClone(Settings);
    initGameEnvironment();
  });

  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: [...DO_NOT_FAKE_EXCEPT_DATE_AND_TIMEOUT] });
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    prestigeWorkerScripts();
    cancelAllPendingSpawns();
    NetscriptPorts.clear();
    resetGangs();
    deleteStockMarket();
    resetIndustryResearchTrees();
    setupBasicTestingEnvironment();
    for (const sf of validBitNodes) {
      Player.sourceFiles.set(sf, 3);
    }
    const nsInit = getNS();
    nsInit.singularity.b1tflum3(1);
    resetIndustryResearchTrees();
    Player.money = 1e18;
    Player.karma = -100_000;
    Settings.AutosaveInterval = 999_999;
    Settings.SuppressLoadPopups = true;
    Settings.SuppressSavedGameToast = true;
    Settings.SuppressErrorModals = true;
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    jest.spyOn(SnackbarEvents, "emit").mockImplementation(() => {});
    jest.spyOn(ExceptionAlert, "exceptionAlert").mockImplementation(() => {});
    jest.spyOn(db, "save").mockResolvedValue(undefined);
    jest.spyOn(db, "load").mockResolvedValue(undefined);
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
    recentScripts.length = 0;
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
  });

  describe("Finding 1.1 — Wave C BaseServer.serializeFileMetadata null crash & Script/TextFile metadata self-healing", () => {
    test("reviving Script and TextFile with null metadata self-heals metadata for content read/write and saveAllServers()", () => {
      const scriptPayload = JSON.stringify({
        ctor: "Script",
        data: {
          code: "export async function main() {}",
          filename: "corrupt-meta.js",
          server: "home",
          metadata: null,
        },
      });
      const textPayload = JSON.stringify({
        ctor: "TextFile",
        data: {
          text: "legacy note",
          filename: "corrupt-meta.txt",
          metadata: null,
        },
      });

      const revivedScript = JSON.parse(scriptPayload, Reviver) as Script;
      const revivedText = JSON.parse(textPayload, Reviver) as TextFile;

      expect(revivedScript).toBeInstanceOf(Script);
      expect(revivedText).toBeInstanceOf(TextFile);
      expect(revivedScript.metadata).toBeInstanceOf(FileMetadata);
      expect(revivedText.metadata).toBeInstanceOf(FileMetadata);

      expect(revivedScript.content).toBe("export async function main() {}");
      expect(revivedText.content).toBe("legacy note");

      const home = GetServerOrThrow(SpecialServers.Home);
      home.scripts.set("corrupt-meta.js" as ScriptFilePath, revivedScript);
      home.textFiles.set("corrupt-meta.txt" as TextFilePath, revivedText);

      expect(() => saveAllServers()).not.toThrow();
    });

    test("saveAllServers() does NOT throw TypeError even if an in-memory Script or TextFile has metadata forced to null", () => {
      const home = GetServerOrThrow(SpecialServers.Home);
      const sPath = "inmem-null.js" as ScriptFilePath;
      const tPath = "inmem-null.txt" as TextFilePath;
      home.writeToScriptFile(sPath, "export async function main() {}");
      home.writeToTextFile(tPath, "hello");
      const script = home.scripts.get(sPath);
      const txt = home.textFiles.get(tPath);
      if (!script || !txt) throw new Error("Expected files missing");

      Reflect.set(script, "metadata", null);
      Reflect.set(txt, "metadata", null);

      expect(() => saveAllServers()).not.toThrow();
      expect(script.content).toBe("export async function main() {}");
      expect(txt.content).toBe("hello");
      expect(script.metadata).toBeInstanceOf(FileMetadata);
      expect(txt.metadata).toBeInstanceOf(FileMetadata);
    });
  });

  describe("Finding 1.2 — PlayerObject.jsonReviver partial bitNodeOptions & null-field crash guards", () => {
    test("partial bitNodeOptions missing sourceFileOverrides and null bitNodeOptions never crash activeSourceFiles", () => {
      const baseSave = JSON.parse(JSON.stringify(Player, Replacer)) as {
        ctor: string;
        data: Record<string, unknown>;
      };

      // Legacy save: partial bitNodeOptions without sourceFileOverrides
      const partialPayload = JSON.stringify({
        ctor: baseSave.ctor,
        data: {
          ...baseSave.data,
          bitNodeOptions: { restrictHomePCUpgrade: true },
        },
      });
      const revivedPartial = JSON.parse(partialPayload, Reviver) as PlayerObject;
      expect(revivedPartial).toBeInstanceOf(PlayerObject);
      expect(revivedPartial.bitNodeOptions.restrictHomePCUpgrade).toBe(true);
      expect(revivedPartial.bitNodeOptions.sourceFileOverrides).toBeInstanceOf(JSONMap);
      expect(() => revivedPartial.activeSourceFiles).not.toThrow();
      expect(revivedPartial.activeSourceFiles).toBeInstanceOf(JSONMap);

      // Corrupt save: null bitNodeOptions
      const nullPayload = JSON.stringify({
        ctor: baseSave.ctor,
        data: {
          ...baseSave.data,
          bitNodeOptions: null,
        },
      });
      const revivedNull = JSON.parse(nullPayload, Reviver) as PlayerObject;
      expect(revivedNull.bitNodeOptions.sourceFileOverrides).toBeInstanceOf(JSONMap);
      expect(() => revivedNull.activeSourceFiles).not.toThrow();
    });

    test("null augmentations, queuedAugmentations, sourceFiles, jobs, and currentServer do not crash PlayerObject.jsonReviver", () => {
      const baseSave = JSON.parse(JSON.stringify(Player, Replacer)) as {
        ctor: string;
        data: Record<string, unknown>;
      };

      const corruptPayload = JSON.stringify({
        ctor: baseSave.ctor,
        data: {
          ...baseSave.data,
          augmentations: null,
          queuedAugmentations: null,
          sourceFiles: null,
          jobs: null,
          currentServer: null,
        },
      });

      const revived = JSON.parse(corruptPayload, Reviver) as PlayerObject;
      expect(revived).toBeInstanceOf(PlayerObject);
      expect(revived.augmentations).toStrictEqual([]);
      expect(revived.queuedAugmentations).toStrictEqual([]);
      expect(revived.sourceFiles).toBeInstanceOf(JSONMap);
      expect(revived.jobs).toStrictEqual({});
      expect(revived.currentServer).toBe(SpecialServers.Home);
      expect(() => revived.activeSourceFiles).not.toThrow();
    });
  });

  describe("Finding 1.3 — DarkNet NetworkGenerator.addServerToNetwork & loadDarknet OOB coordinate crash guard", () => {
    test("out-of-bounds, negative, or NaN Darknet coordinates return false instead of throwing TypeError during loadDarknet()", () => {
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        clearDarknet();
        const oobServer = DnetServerBuilder({
          name: "dnet-oob-corrupt",
          password: "pw",
          modelId: ModelIds.NoPassword,
          staticPasswordHint: "hint",
          leftOffset: -1,
          depth: -1,
          difficulty: 1,
          preventBlockedRam: true,
        });

        expect(() => addServerToNetwork(oobServer, -1, -1)).not.toThrow();
        expect(addServerToNetwork(oobServer, -1, -1)).toBe(false);
        expect(addServerToNetwork(oobServer, DarknetState.Network.length + 5, 0)).toBe(false);
        expect(addServerToNetwork(oobServer, 0, DarknetState.Network[0].length + 5)).toBe(false);
        expect(addServerToNetwork(oobServer, Number.NaN, 0)).toBe(false);

        // loadDarknet() iterating over saved servers containing OOB depth/leftOffset must NOT throw
        expect(() => loadDarknet()).not.toThrow();
      } finally {
        DeleteServer("dnet-oob-corrupt");
        errSpy.mockRestore();
      }
    });
  });

  describe("Finding 2.1 — Gang.processTerritoryAndPowerGains 0/0 & negative power NaN territory poisoning", () => {
    test("zero or negative gang power during a territory clash never poisons territory to NaN", () => {
      const ns = getNS();
      joinFaction(Factions[FactionName.SlumSnakes]);
      expect(ns.gang.createGang(FactionName.SlumSnakes)).toBe(true);
      const gang = Player.gang;
      if (!gang) throw new Error("Gang failed to initialize");

      for (const name of GangConstants.Names) {
        AllGangs[name].territory = 0;
        AllGangs[name].power = 0;
      }
      AllGangs[FactionName.SlumSnakes].territory = 0.5;
      AllGangs[FactionName.SlumSnakes].power = 0;
      AllGangs[FactionName.Tetrads].territory = 0.5;
      AllGangs[FactionName.Tetrads].power = 0;
      gang.territoryWarfareEngaged = true;

      // Returning 0.1 keeps NPC multiplicative power gain at 0 * 0.005 = 0 and triggers clashes with 0/0 power
      const randSpy = jest.spyOn(Math, "random").mockReturnValue(0.1);
      try {
        gang.processTerritoryAndPowerGains(GangConstants.CyclesPerTerritoryAndPowerUpdate);

        expect(Number.isFinite(AllGangs[FactionName.SlumSnakes].territory)).toBe(true);
        expect(Number.isFinite(AllGangs[FactionName.Tetrads].territory)).toBe(true);
        expect(AllGangs[FactionName.SlumSnakes].territory).toBeGreaterThanOrEqual(0);
        expect(AllGangs[FactionName.Tetrads].territory).toBeGreaterThanOrEqual(0);
        expect(AllGangs[FactionName.SlumSnakes].territory + AllGangs[FactionName.Tetrads].territory).toBeCloseTo(1, 5);

        // Also test negative power (Math.log(negative) -> NaN without guard)
        AllGangs[FactionName.SlumSnakes].power = -10;
        AllGangs[FactionName.Tetrads].power = 5;
        gang.processTerritoryAndPowerGains(GangConstants.CyclesPerTerritoryAndPowerUpdate);
        expect(Number.isFinite(AllGangs[FactionName.SlumSnakes].territory)).toBe(true);
        expect(Number.isFinite(AllGangs[FactionName.Tetrads].territory)).toBe(true);
      } finally {
        randSpy.mockRestore();
      }
    });
  });

  describe("Finding 2.2 — Corporation NaN ??= dead guard, NaN division revenue/expenses, and totalShares <= 0", () => {
    test("NaN totalAssets/revenue/expenses and zero totalShares never poison valuation, funds, or share price", () => {
      const ns = getNS();
      expect(ns.corporation.createCorporation("SafeCorp", true)).toBe(true);
      const corp = Player.corporation;
      if (!corp) throw new Error("Corporation failed to initialize");

      ns.corporation.expandIndustry("Agriculture", "Agri");
      ns.corporation.expandIndustry("Tobacco", "HealthyDiv");
      const div = corp.divisions.get("Agri");
      const healthyDiv = corp.divisions.get("HealthyDiv");
      if (!div || !healthyDiv) throw new Error("Division missing");

      // 1) Dead `assetDelta ??=` guard on NaN totalAssets (both public and private modes!)
      corp.revenue = 1e9;
      corp.expenses = 2e8;
      corp.totalAssets = Number.NaN;
      corp.previousTotalAssets = Number.NaN;
      corp.public = true;
      const publicVal = corp.determineCycleValuation();
      expect(Number.isFinite(publicVal)).toBe(true);
      expect(publicVal).toBeGreaterThan(0);
      corp.public = false;
      const privateVal = corp.determineCycleValuation();
      expect(Number.isFinite(privateVal)).toBe(true);
      expect(privateVal).toBeGreaterThan(0);

      // 2) NaN division lastCycleRevenue / lastCycleExpenses must not poison corp totals in START cycle
      // Mock div.process once so NaN reaches Corporation.ts:145,148 directly without Division.process resetting it first
      corp.funds = 1e12;
      while (corp.getNextState() !== "START") {
        corp.state.incrementState();
      }
      div.lastCycleRevenue = Number.NaN;
      div.lastCycleExpenses = Number.NaN;
      healthyDiv.lastCycleRevenue = 500;
      healthyDiv.lastCycleExpenses = 100;
      jest.spyOn(div, "process").mockImplementationOnce(() => {});
      jest.spyOn(healthyDiv, "process").mockImplementationOnce(() => {});
      corp.storeCycles(corpConstants.gameCyclesPerCorpStateCycle);
      corp.process();
      expect(corp.revenue).toBe(500);
      expect(corp.expenses).toBe(100);
      expect(Number.isFinite(corp.funds)).toBe(true);

      // 3) Zero totalShares must not produce NaN/Infinity in getTargetSharePrice() or calculateShareSale()
      corp.totalShares = 0;
      corp.numShares = 0;
      const targetPrice = corp.getTargetSharePrice();
      expect(targetPrice).toBe(0);
      expect(Number.isFinite(targetPrice)).toBe(true);
      const sale = corp.calculateShareSale(100);
      expect(sale).toStrictEqual([0, 0, 0]);
    });
  });

  describe("Finding 2.3 — Script income/exp APIs & RunningScript.jsonReviver onlineRunningTime <= 0 div-by-zero", () => {
    test("RunningScript.jsonReviver heals zero, negative, and null onlineRunningTime to 0.01 while preserving valid values", () => {
      const reviveWithRuntime = (val: unknown): RunningScript => {
        const json = JSON.stringify({
          ctor: "RunningScript",
          data: {
            args: [],
            dataMap: {},
            filename: "worker.js",
            offlineExpGained: 0,
            offlineMoneyMade: 0,
            offlineRunningTime: 0,
            onlineExpGained: 10,
            onlineMoneyMade: 100,
            onlineRunningTime: val,
            ramUsage: 1.6,
            server: "home",
            threads: 1,
            temporary: false,
          },
        });
        return JSON.parse(json, Reviver) as RunningScript;
      };

      expect(reviveWithRuntime(0).onlineRunningTime).toBe(0.01);
      expect(reviveWithRuntime(-5).onlineRunningTime).toBe(0.01);
      expect(reviveWithRuntime(null).onlineRunningTime).toBe(0.01);
      expect(reviveWithRuntime(42.5).onlineRunningTime).toBe(42.5);
    });

    test("ns.getScriptIncome, getTotalScriptIncome, getScriptExpGain, and getTotalScriptExpGain never return NaN when onlineRunningTime === 0", () => {
      const home = GetServerOrThrow(SpecialServers.Home);
      home.maxRam = 1024;
      const goodPath = "good-income.js" as ScriptFilePath;
      const zeroPath = "zero-runtime.js" as ScriptFilePath;
      const idleCode = `export async function main() { await new Promise(() => {}); }`;
      home.writeToScriptFile(goodPath, idleCode);
      home.writeToScriptFile(zeroPath, idleCode);
      const goodScript = home.scripts.get(goodPath);
      const zeroScript = home.scripts.get(zeroPath);
      if (!goodScript || !zeroScript) throw new Error("Expected scripts missing");

      const rsGood = new RunningScript(goodScript, 1.6, []);
      rsGood.onlineRunningTime = 10;
      rsGood.onlineMoneyMade = 500;
      rsGood.onlineExpGained = 200;

      const rsZero = new RunningScript(zeroScript, 1.6, []);
      rsZero.onlineRunningTime = 0;
      rsZero.onlineMoneyMade = 0;
      rsZero.onlineExpGained = 0;

      const pidGood = startWorkerScript(rsGood, home);
      const pidZero = startWorkerScript(rsZero, home);
      expect(pidGood).toBeGreaterThan(0);
      expect(pidZero).toBeGreaterThan(0);

      // Force zero runtime in-memory on live WorkerScript to exercise NetscriptFunctions guards directly
      const wsZero = workerScripts.get(pidZero);
      if (!wsZero) throw new Error("Zero worker missing");
      wsZero.scriptRef.onlineRunningTime = 0;

      const ns = getNS();
      expect(ns.getScriptIncome(zeroPath, SpecialServers.Home)).toBe(0);
      expect(ns.getScriptExpGain(zeroPath, SpecialServers.Home)).toBe(0);
      expect(ns.getTotalScriptIncome()[0]).toBeCloseTo(50, 8);
      expect(ns.getTotalScriptExpGain()).toBeCloseTo(20, 8);
      expect(Number.isFinite(ns.getTotalScriptIncome()[0])).toBe(true);
      expect(Number.isFinite(ns.getTotalScriptExpGain())).toBe(true);
    });
  });
});
