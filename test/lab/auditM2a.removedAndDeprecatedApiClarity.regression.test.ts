import fs from "node:fs";
import path from "node:path";

import { Player } from "@player";
import { BitNodeMultipliers, replaceCurrentNodeMults } from "../../src/BitNode/BitNodeMultipliers";
import { staneksGift } from "../../src/CotMG/Helper";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { prestigeDarknetState } from "../../src/DarkNet/models/DarknetStateStore";
import { resetGoPromises } from "../../src/Go/boardAnalysis/goAI";
import { Go } from "../../src/Go/Go";
import { generateNextPid } from "../../src/Netscript/Pid";
import { getRamCost, RamCostConstants } from "../../src/Netscript/RamCostGenerator";
import { clearRecentScripts } from "../../src/Netscript/RecentScripts";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { WorkerScript } from "../../src/Netscript/WorkerScript";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { NetscriptFunctions, type NSFull } from "../../src/NetscriptFunctions";
import { NetscriptPorts } from "../../src/NetscriptPort";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { root } from "../../src/Paths/Directory";
import type { ScriptFilePath } from "../../src/Paths/ScriptFilePath";
import { getSaveData, loadGame } from "../../src/SaveObject";
import { calculateRamUsage } from "../../src/Script/RamCalculations";
import { RunningScript } from "../../src/Script/RunningScript";
import { GetAllServers, GetServerOrThrow } from "../../src/Server/AllServers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Settings } from "../../src/Settings/Settings";
import { initStockMarket } from "../../src/StockMarket/StockMarket";
import { Terminal } from "../../src/Terminal";
import { AlertEvents } from "../../src/ui/React/AlertManager";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import { UIEventEmitter, UIEventType } from "../../src/ui/UIEventEmitter";
import {
  deprecationWarning,
  formatDeprecationSource,
  resetDeprecationWarnings,
  setDeprecatedProperties,
} from "../../src/utils/DeprecationHelper";
import * as FileUtils from "../../src/utils/FileUtils";
import { decodeSaveData } from "../../src/utils/SaveDataUtils";
import * as V2Modal from "../../src/utils/V2Modal";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

const SAVE_FILES_DIR = path.resolve(__dirname, "../jest/save-files");

interface RawEnvelope {
  data: Record<string, unknown>;
}

function readSaveFixtureBytes(fixtureName: string): Uint8Array<ArrayBuffer> {
  const buf = fs.readFileSync(path.join(SAVE_FILES_DIR, fixtureName));
  return new Uint8Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
}

async function decodeFixtureExpectations(rawBytes: Uint8Array<ArrayBuffer>): Promise<{
  money: number;
  hacking: number;
  hasWseAccount: boolean;
  hasTixApiAccess: boolean;
  has4SData: boolean;
  has4SDataTixApi: boolean;
  serverCount: number;
  serverNames: string[];
}> {
  const jsonStr = await decodeSaveData(rawBytes);
  const outer = JSON.parse(jsonStr) as RawEnvelope;
  const player = (JSON.parse(String(outer.data.PlayerSave)) as RawEnvelope).data;
  const skills = player.skills as Record<string, unknown>;
  const servers = JSON.parse(String(outer.data.AllServersSave)) as Record<string, unknown>;
  const serverNames = Object.keys(servers);
  return {
    money: Number(player.money),
    hacking: Number(skills.hacking),
    hasWseAccount: Boolean(player.hasWseAccount),
    hasTixApiAccess: Boolean(player.hasTixApiAccess),
    has4SData: Boolean(player.has4SData),
    has4SDataTixApi: Boolean(player.has4SDataTixApi),
    serverCount: serverNames.length,
    serverNames,
  };
}

fixDoImportIssue();

function createNamedWorkerAndNS(
  filename: string,
  hostname: string = SpecialServers.Home,
): {
  ws: WorkerScript;
  ns: NSFull;
} {
  const server = GetServerOrThrow(hostname);
  const filePath = filename as ScriptFilePath;
  server.writeToScriptFile(filePath, "");
  const script = server.scripts.get(filePath);
  if (!script) {
    throw new Error(`Failed to create script ${filename} on ${hostname}`);
  }
  const runningScript = new RunningScript(script, 1024);
  const ws = new WorkerScript(runningScript, generateNextPid(), NetscriptFunctions);
  if (!ws.vars) {
    throw new Error(`Failed to initialize NS proxy for ${filename}`);
  }
  return { ws, ns: ws.vars };
}

function invokeRemovedMethod(container: object, methodName: string, ...args: unknown[]): string {
  const lookup = container as Record<string, unknown>;
  const fn = lookup[methodName];
  expect(typeof fn).toBe("function");
  let thrown: unknown = null;
  let didThrow = false;
  try {
    (fn as (...params: unknown[]) => unknown)(...args);
  } catch (error) {
    didThrow = true;
    thrown = error;
  }
  expect(didThrow).toBe(true);
  expect(thrown).not.toBeInstanceOf(TypeError);
  expect(typeof thrown).toBe("string");
  return thrown as string;
}

describe("Wave M2-A — Removed & Deprecated API Clarity, Caller Attribution, and Cross-Save Reset", () => {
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
    Settings.AutoexecScript = "";
    setupBasicTestingEnvironment();
    prestigeWorkerScripts();
    workerScripts.clear();
    NetscriptPorts.clear();
    clearRecentScripts();
    cancelAllPendingSpawns();
    Terminal.prestige();
    Terminal.setcwd(root);
    Terminal.commandHistory = [];
    Terminal.commandHistoryIndex = 0;
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
  });

  afterEach(() => {
    UIEventEmitter.emit(UIEventType.MainUILoaded);
    jest.restoreAllMocks();
    resetDeprecationWarnings();
    prestigeWorkerScripts();
    workerScripts.clear();
    NetscriptPorts.clear();
    clearRecentScripts();
    cancelAllPendingSpawns();
    Go.prestigeSourceFile();
    staneksGift.prestigeSourceFile();
    resetGoPromises();
    replaceCurrentNodeMults(new BitNodeMultipliers());
    clearDarknet();
    prestigeDarknetState(true);
    Terminal.prestige();
    Terminal.setcwd(root);
    Terminal.commandHistory = [];
    Terminal.commandHistoryIndex = 0;
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
  });

  describe("1. Removed StockMarket APIs (v2.0.0 buy/sell/short + v3.0.0 camelCase replacements) & zero RAM cost", () => {
    test.each([
      ["buy", "2.0.0", "ns.stock.buyStock()"],
      ["sell", "2.0.0", "ns.stock.sellStock()"],
      ["short", "2.0.0", "ns.stock.buyShort()"],
      ["hasWSEAccount", "3.0.0", "ns.stock.hasWseAccount()"],
      ["hasTIXAPIAccess", "3.0.0", "ns.stock.hasTixApiAccess()"],
      ["has4SDataTIXAPI", "3.0.0", "ns.stock.has4SDataTixApi()"],
    ])("ns.stock.%s throws actionable REMOVED FUNCTION error (%s -> %s)", (method, version, replacement) => {
      const { ns } = createNamedWorkerAndNS("trader.js");
      const message = invokeRemovedMethod(ns.stock, method, "ECP", 10);
      expect(message).toContain("REMOVED FUNCTION");
      expect(message).toContain(`Function removed in ${version}.`);
      expect(message).toContain(replacement);
      expect(message).not.toMatch(/Please use stock\./);
      expect(Object.keys(ns.stock)).not.toContain(method);
    });

    test("live camelCase ns.stock.has4SData remains callable and buy/sell/short incur zero RAM cost", () => {
      const { ns } = createNamedWorkerAndNS("trader.js");
      expect(typeof ns.stock.has4SData()).toBe("boolean");

      expect(getRamCost(["stock", "buy"], false)).toBe(0);
      expect(getRamCost(["stock", "sell"], false)).toBe(0);
      expect(getRamCost(["stock", "short"], false)).toBe(0);

      const plainWordsScript = `
        export async function main() {
          const buy = 1;
          const sell = 2;
          const short = 3;
          const broker = { buy: () => buy, sell: () => sell, short: () => short };
          return broker.buy() + broker.sell() + broker.short();
        }
      `;
      const plainWordsRam = calculateRamUsage(
        plainWordsScript,
        "plain-words.js" as ScriptFilePath,
        SpecialServers.Home,
        new Map(),
      );
      expect(plainWordsRam.errorMessage).toBeUndefined();
      expect(plainWordsRam.cost).toBe(RamCostConstants.Base);

      const legacyStockCallScript = `
        export async function main(ns) {
          ns.stock.buy("ECP", 1);
          ns.stock.sell("ECP", 1);
          ns.stock.short("ECP", 1);
        }
      `;
      const legacyStockRam = calculateRamUsage(
        legacyStockCallScript,
        "legacy-stock.js" as ScriptFilePath,
        SpecialServers.Home,
        new Map(),
      );
      expect(legacyStockRam.errorMessage).toBeUndefined();
      expect(legacyStockRam.cost).toBe(RamCostConstants.Base);
    });

    test("valid live stock APIs (hasWseAccount/hasTixApiAccess/has4SData/has4SDataTixApi/buyStock/sellStock/buyShort/sellShort) remain unaffected", () => {
      Player.money = 1e12;
      Player.hasWseAccount = true;
      Player.hasTixApiAccess = true;
      Player.has4SData = true;
      Player.has4SDataTixApi = true;
      Player.sourceFiles.set(8, 2);
      initStockMarket();

      const { ns } = createNamedWorkerAndNS("active-trader.js");
      expect(ns.stock.hasWseAccount()).toBe(true);
      expect(ns.stock.hasTixApiAccess()).toBe(true);
      expect(ns.stock.has4SData()).toBe(true);
      expect(ns.stock.has4SDataTixApi()).toBe(true);

      const symbols = ns.stock.getSymbols();
      expect(symbols).toContain("ECP");
      expect(ns.stock.getPrice("ECP")).toBeGreaterThan(0);

      // Removed v2.0.0 methods throw without mutating positions or cash
      const moneyBefore = Player.money;
      expect(invokeRemovedMethod(ns.stock, "buy", "ECP", 10)).toContain("ns.stock.buyStock()");
      expect(invokeRemovedMethod(ns.stock, "sell", "ECP", 10)).toContain("ns.stock.sellStock()");
      expect(invokeRemovedMethod(ns.stock, "short", "ECP", 10)).toContain("ns.stock.buyShort()");
      expect(Player.money).toBe(moneyBefore);
      expect(ns.stock.getPosition("ECP")).toEqual([0, 0, 0, 0]);

      // Valid v3 long & short trading round-trips remain exact
      const longPrice = ns.stock.buyStock("ECP", 10);
      expect(longPrice).toBeGreaterThan(0);
      expect(ns.stock.getPosition("ECP")[0]).toBe(10);
      expect(ns.stock.sellStock("ECP", 10)).toBeGreaterThan(0);
      expect(ns.stock.getPosition("ECP")[0]).toBe(0);

      const shortPrice = ns.stock.buyShort("ECP", 5);
      expect(shortPrice).toBeGreaterThan(0);
      expect(ns.stock.getPosition("ECP")[2]).toBe(5);
      expect(ns.stock.sellShort("ECP", 5)).toBeGreaterThan(0);
      expect(ns.stock.getPosition("ECP")[2]).toBe(0);
    });
  });

  describe("2. Upgraded ns.nFormat & normalized non-Darknet setRemovedFunctions messages", () => {
    test("ns.nFormat throws REMOVED FUNCTION error with concrete currency, RAM (GB vs bytes), and percent snippets", () => {
      const { ns } = createNamedWorkerAndNS("fmt.js");
      const message = invokeRemovedMethod(ns, "nFormat", 12345, "$0.00a");
      expect(message).toContain("REMOVED FUNCTION");
      expect(message).toContain("Function removed in 3.0.0.");
      expect(message).toContain('"$" + ns.format.number(val, 2)');
      expect(message).toContain("ns.format.ram(gb, 2)");
      expect(message).toContain("takes GB, not bytes!");
      expect(message).toContain("ns.format.percent(ratio, 2)");
    });

    test.each([
      ["ns", "getServerRam", "2.2.0", ["ns.getServerMaxRam()", "ns.getServerUsedRam()"]],
      ["corporation", "assignJob", "2.2.0", ["ns.corporation.setJobAssignment()"]],
      ["corporation", "getEmployee", "2.2.0", ["no longer being individual objects"]],
      ["corporation", "getExpandCityCost", "2.2.0", ["ns.corporation.getConstants().officeInitialCost"]],
      ["corporation", "getExpandIndustryCost", "2.2.0", ["ns.corporation.getIndustryData()"]],
      ["corporation", "getIndustryTypes", "2.2.0", ["ns.corporation.getConstants().industryNames"]],
      ["corporation", "getMaterialNames", "2.2.0", ["ns.corporation.getConstants().materialNames"]],
      ["corporation", "getPurchaseWarehouseCost", "2.2.0", ["ns.corporation.getConstants().warehouseInitialCost"]],
      ["corporation", "getResearchNames", "2.2.0", ["ns.corporation.getConstants().researchNames"]],
      ["corporation", "getUnlockables", "2.2.0", ["ns.corporation.getConstants().unlockNames"]],
      ["corporation", "getUpgradeNames", "2.2.0", ["ns.corporation.getConstants().upgradeNames"]],
      ["corporation", "setAutoJobAssignment", "3.0.0", ["ns.corporation.setJobAssignment()"]],
      ["formulas.work", "classGains", "2.2.0", ["ns.formulas.work.universityGains()", "ns.formulas.work.gymGains()"]],
      ["gang", "getOtherGangInformation", "3.0.0", ["ns.gang.getAllGangInformation()"]],
      [
        "singularity",
        "getAugmentationCost",
        "2.2.0",
        ["ns.singularity.getAugmentationPrice()", "ns.singularity.getAugmentationRepReq()"],
      ],
      ["sleeve", "getSleeveStats", "2.2.0", ["ns.sleeve.getSleeve()"]],
      ["sleeve", "getInformation", "2.2.0", ["ns.sleeve.getSleeve()"]],
    ])("%s.%s emits normalized ns.-prefixed replacement guidance", (namespace, method, version, expectedSnippets) => {
      const { ns } = createNamedWorkerAndNS("legacy.js");
      let container: object = ns;
      if (namespace === "corporation") container = ns.corporation;
      else if (namespace === "formulas.work") container = ns.formulas.work;
      else if (namespace === "gang") container = ns.gang;
      else if (namespace === "singularity") container = ns.singularity;
      else if (namespace === "sleeve") container = ns.sleeve;

      const message = invokeRemovedMethod(container, method);
      expect(message).toContain("REMOVED FUNCTION");
      expect(message).toContain(`Function removed in ${version}.`);
      for (const snippet of expectedSnippets) {
        expect(message).toContain(snippet);
      }
      expect(message).not.toMatch(
        /Please use (?:stock|corporation|formulas|gang|singularity|sleeve|getServerMaxRam)\b/,
      );
    });
  });

  describe("3. deprecationWarning() caller attribution, isProperty iteration-note gating, and dedup", () => {
    test("includes caller source and omits misleading object-iteration note when isProperty is false", () => {
      const warnSpy = jest.spyOn(Terminal, "warn").mockImplementation(() => {});
      const infoSpy = jest.spyOn(Terminal, "info").mockImplementation(() => {});

      deprecationWarning("ns.m2aFnProbe", "Use ns.m2aNewFn instead.", {
        source: "legacy.js@home (PID 42)",
        isProperty: false,
      });

      const warnText = warnSpy.mock.calls.map((args) => String(args[0])).join("\n");
      const infoText = infoSpy.mock.calls.map((args) => String(args[0])).join("\n");
      expect(warnText).toContain("ns.m2aFnProbe");
      expect(warnText).toContain("legacy.js@home (PID 42)");
      expect(warnText).toContain("Use ns.m2aNewFn instead.");
      expect(infoText).not.toContain("object's values are iterated");

      // Repeat call from same script (same PID or relaunched batcher PID) stays suppressed
      warnSpy.mockClear();
      infoSpy.mockClear();
      deprecationWarning("ns.m2aFnProbe", "Use ns.m2aNewFn instead.", {
        source: "legacy.js@home (PID 42)",
        isProperty: false,
      });
      deprecationWarning("ns.m2aFnProbe", "Use ns.m2aNewFn instead.", {
        source: "legacy.js@home (PID 43)",
        isProperty: false,
      });
      expect(warnSpy).not.toHaveBeenCalled();
      expect(infoSpy).not.toHaveBeenCalled();

      // A different script calling the same deprecated API still gets attributed and warned
      deprecationWarning("ns.m2aFnProbe", "Use ns.m2aNewFn instead.", {
        source: "other.js@home (PID 44)",
        isProperty: false,
      });
      const otherWarnText = warnSpy.mock.calls.map((args) => String(args[0])).join("\n");
      expect(otherWarnText).toContain("other.js@home (PID 44)");
    });

    test("preserves backward-compatible 2-argument deprecationWarning(identifier, message) without iteration note", () => {
      const warnSpy = jest.spyOn(Terminal, "warn").mockImplementation(() => {});
      const infoSpy = jest.spyOn(Terminal, "info").mockImplementation(() => {});

      deprecationWarning("ns.m2aTwoArgProbe", "Use ns.m2aTwoArgNew instead.");
      const warnText = warnSpy.mock.calls.map((args) => String(args[0])).join("\n");
      const infoText = infoSpy.mock.calls.map((args) => String(args[0])).join("\n");
      expect(warnText).toContain("ns.m2aTwoArgProbe");
      expect(warnText).toContain("Use ns.m2aTwoArgNew instead.");
      expect(warnText).not.toContain("called by");
      expect(infoText).not.toContain("object's values are iterated");

      warnSpy.mockClear();
      deprecationWarning("ns.m2aTwoArgProbe", "Use ns.m2aTwoArgNew instead.");
      expect(warnSpy).not.toHaveBeenCalled();
    });

    test("preserves object-iteration note for isProperty: true and setDeprecatedProperties getters", () => {
      const warnSpy = jest.spyOn(Terminal, "warn").mockImplementation(() => {});
      const infoSpy = jest.spyOn(Terminal, "info").mockImplementation(() => {});

      deprecationWarning("ns.m2aPropProbe", "Use ns.m2aNewProp instead.", {
        source: "reader.js@home (PID 9)",
        isProperty: true,
      });

      expect(warnSpy.mock.calls.map((args) => String(args[0])).join("\n")).toContain("reader.js@home (PID 9)");
      expect(infoSpy.mock.calls.map((args) => String(args[0])).join("\n")).toContain("object's values are iterated");

      warnSpy.mockClear();
      infoSpy.mockClear();

      const obj: { legacyProp?: string } = {};
      setDeprecatedProperties(
        obj,
        {
          legacyProp: {
            identifier: "ns.m2aGetterProbe().legacyProp",
            message: "Use newProp instead.",
            value: "ok",
          },
        },
        "getter.js@home (PID 12)",
      );
      expect(obj.legacyProp).toBe("ok");
      expect(warnSpy.mock.calls.map((args) => String(args[0])).join("\n")).toContain("getter.js@home (PID 12)");
      expect(infoSpy.mock.calls.map((args) => String(args[0])).join("\n")).toContain("object's values are iterated");
    });

    test("attributes live deprecated Netscript callers (ports, PortHandle, singularity.exportGameBonus) without iteration note", async () => {
      Player.sourceFiles.set(4, 3);
      const warnSpy = jest.spyOn(Terminal, "warn").mockImplementation(() => {});
      const infoSpy = jest.spyOn(Terminal, "info").mockImplementation(() => {});

      const { ws: wsA, ns: nsA } = createNamedWorkerAndNS("portA.js");
      const { ws: wsB, ns: nsB } = createNamedWorkerAndNS("portB.js");
      const sourceA = `portA.js@home (PID ${wsA.pid})`;

      nsA.peek(1);
      const aWarn = warnSpy.mock.calls.map((args) => String(args[0])).join("\n");
      const aInfo = infoSpy.mock.calls.map((args) => String(args[0])).join("\n");
      expect(aWarn).toContain("ns.peek");
      expect(aWarn).toContain(sourceA);
      expect(aInfo).not.toContain("object's values are iterated");

      warnSpy.mockClear();
      infoSpy.mockClear();
      nsB.peek(1);
      expect(warnSpy.mock.calls.map((args) => String(args[0])).join("\n")).toContain(`portB.js@home (PID ${wsB.pid})`);

      warnSpy.mockClear();
      infoSpy.mockClear();
      nsA.writePort(1, "a");
      nsA.tryWritePort(1, "b");
      nsA.isFullPort(1);
      nsA.isEmptyPort(1);
      nsA.readPort(1);
      nsA.clearPort(1);
      const nextPromise = nsA.nextPortWrite(1);
      nsA.port.write(1, "wake");
      await nextPromise;
      const handleA = nsA.getPortHandle(1);
      const portWarn = warnSpy.mock.calls.map((args) => String(args[0])).join("\n");
      const portInfo = infoSpy.mock.calls.map((args) => String(args[0])).join("\n");
      for (const apiName of [
        "ns.writePort",
        "ns.tryWritePort",
        "ns.isFullPort",
        "ns.isEmptyPort",
        "ns.readPort",
        "ns.clearPort",
        "ns.nextPortWrite",
        "ns.getPortHandle",
      ]) {
        expect(portWarn).toContain(`${apiName} (called by ${sourceA})`);
      }
      expect(portInfo).not.toContain("object's values are iterated");

      warnSpy.mockClear();
      infoSpy.mockClear();
      expect(handleA.full()).toBe(false);
      expect(handleA.empty()).toBe(false);
      const handleWarn = warnSpy.mock.calls.map((args) => String(args[0])).join("\n");
      const handleInfo = infoSpy.mock.calls.map((args) => String(args[0])).join("\n");
      expect(handleWarn).toContain(`portHandle.full (called by ${sourceA})`);
      expect(handleWarn).toContain(`portHandle.empty (called by ${sourceA})`);
      expect(handleInfo).not.toContain("object's values are iterated");

      warnSpy.mockClear();
      infoSpy.mockClear();
      nsA.singularity.exportGameBonus();
      const singWarn = warnSpy.mock.calls.map((args) => String(args[0])).join("\n");
      const singInfo = infoSpy.mock.calls.map((args) => String(args[0])).join("\n");
      expect(singWarn).toContain(`ns.singularity.exportGameBonus (called by ${sourceA})`);
      expect(singInfo).not.toContain("object's values are iterated");

      // Partial test mocks must never emit "undefined@undefined"
      expect(formatDeprecationSource(undefined)).toBeUndefined();
      expect(formatDeprecationSource({})).toBeUndefined();
      expect(formatDeprecationSource({ name: "", hostname: "home", pid: 1 })).toBeUndefined();
    });
  });

  describe("4. resetDeprecationWarnings() & loadGame() cross-save isolation", () => {
    test("resetDeprecationWarnings re-enables previously emitted warnings", () => {
      const warnSpy = jest.spyOn(Terminal, "warn").mockImplementation(() => {});

      deprecationWarning("ns.m2aResetProbe", "Use ns.m2aResetNew instead.", {
        source: "probe.js@home (PID 5)",
        isProperty: false,
      });
      expect(warnSpy).toHaveBeenCalled();

      warnSpy.mockClear();
      deprecationWarning("ns.m2aResetProbe", "Use ns.m2aResetNew instead.", {
        source: "probe.js@home (PID 5)",
        isProperty: false,
      });
      expect(warnSpy).not.toHaveBeenCalled();

      resetDeprecationWarnings();
      deprecationWarning("ns.m2aResetProbe", "Use ns.m2aResetNew instead.", {
        source: "probe.js@home (PID 5)",
        isProperty: false,
      });
      expect(warnSpy).toHaveBeenCalled();
    });

    test("loadGame() resets warnings after committing Save B, but preserves suppression when validation fails", async () => {
      Player.money = 333_333;
      const saveB = await getSaveData(true);

      setupBasicTestingEnvironment();
      Player.money = 111_111;

      const warnSpy = jest.spyOn(Terminal, "warn").mockImplementation(() => {});
      jest.spyOn(console, "error").mockImplementation(() => {});

      // Trigger warning once in Save A
      deprecationWarning("ns.m2aSaveLoadProbe", "Use ns.m2aSaveLoadNew instead.", {
        source: "saveA.js@home (PID 7)",
        isProperty: false,
      });
      expect(warnSpy).toHaveBeenCalled();

      // Confirm suppressed in Save A
      warnSpy.mockClear();
      deprecationWarning("ns.m2aSaveLoadProbe", "Use ns.m2aSaveLoadNew instead.", {
        source: "saveA.js@home (PID 7)",
        isProperty: false,
      });
      expect(warnSpy).not.toHaveBeenCalled();

      // Corrupt save JSON must fail validation WITHOUT resetting deprecation warnings
      await expect(loadGame("{not-valid-save-json")).rejects.toThrow();
      deprecationWarning("ns.m2aSaveLoadProbe", "Use ns.m2aSaveLoadNew instead.", {
        source: "saveA.js@home (PID 7)",
        isProperty: false,
      });
      expect(warnSpy).not.toHaveBeenCalled();

      // Valid Save B load commits state and resets deprecation warnings
      const loaded = await loadGame(saveB);
      expect(loaded).toBe(true);
      expect(Player.money).toBe(333_333);

      deprecationWarning("ns.m2aSaveLoadProbe", "Use ns.m2aSaveLoadNew instead.", {
        source: "saveA.js@home (PID 7)",
        isProperty: false,
      });
      expect(warnSpy).toHaveBeenCalled();
    });

    test("cross-save reset & exact numeric/stock/server fidelity across real legacy .gz fixtures (v2.8.1.gz -> corrupt -> v3.0.1.gz)", async () => {
      const v281Bytes = readSaveFixtureBytes("v2.8.1.gz");
      const v301Bytes = readSaveFixtureBytes("v3.0.1.gz");
      const v281Expected = await decodeFixtureExpectations(v281Bytes);
      const v301Expected = await decodeFixtureExpectations(v301Bytes);

      jest.spyOn(AlertEvents, "emit").mockImplementation(() => {});
      jest.spyOn(SnackbarEvents, "emit").mockImplementation(() => {});
      jest.spyOn(FileUtils, "downloadContentAsFile").mockImplementation(() => {});
      jest.spyOn(V2Modal, "openV2Modal").mockImplementation(() => {});
      jest.spyOn(console, "error").mockImplementation(() => {});
      jest.spyOn(console, "warn").mockImplementation(() => {});
      jest.spyOn(console, "info").mockImplementation(() => {});

      const scheduledTimers: ReturnType<typeof setTimeout>[] = [];
      const origSetTimeout = globalThis.setTimeout;
      jest.spyOn(globalThis, "setTimeout").mockImplementation(((
        fn: (...args: unknown[]) => void,
        ms?: number,
        ...args: unknown[]
      ) => {
        const id = origSetTimeout(fn, ms, ...args);
        scheduledTimers.push(id);
        return id;
      }) as typeof setTimeout);

      try {
        // 1. Load pre-v3 real save fixture (v2.8.1.gz) read-only in memory
        expect(await loadGame(v281Bytes)).toBe(true);
        Settings.SuppressLoadPopups = true;
        expect(Number.isFinite(Player.money)).toBe(true);
        expect(Player.money).toBe(v281Expected.money);
        expect(Number.isFinite(Player.skills.hacking)).toBe(true);
        expect(Player.skills.hacking).toBe(v281Expected.hacking);
        expect(Player.hasWseAccount).toBe(v281Expected.hasWseAccount);
        expect(Player.hasTixApiAccess).toBe(v281Expected.hasTixApiAccess);
        expect(Player.has4SData).toBe(v281Expected.has4SData);
        expect(Player.has4SDataTixApi).toBe(v281Expected.has4SDataTixApi);
        const v281Servers = GetAllServers(true);
        const v281Hostnames = new Set(v281Servers.map((s) => s.hostname));
        expect(v281Servers.length).toBeGreaterThanOrEqual(v281Expected.serverCount);
        for (const host of v281Expected.serverNames) {
          expect(v281Hostnames.has(host)).toBe(true);
        }
        expect(GetServerOrThrow(SpecialServers.Home).hostname).toBe(SpecialServers.Home);

        // 2. Emit deprecation warning in v2.8.1 save & verify suppression on repeat
        const warnSpy = jest.spyOn(Terminal, "warn").mockImplementation(() => {});
        deprecationWarning("ns.m2aRealLegacyProbe", "Use ns.m2aRealLegacyNew instead.", {
          source: "legacy.js@home (PID 11)",
          isProperty: false,
        });
        expect(warnSpy).toHaveBeenCalled();

        warnSpy.mockClear();
        deprecationWarning("ns.m2aRealLegacyProbe", "Use ns.m2aRealLegacyNew instead.", {
          source: "legacy.js@home (PID 11)",
          isProperty: false,
        });
        expect(warnSpy).not.toHaveBeenCalled();

        // 3. Failing corrupt save must NOT clear deprecation suppression or mutate loaded v2.8.1 state
        await expect(loadGame("{corrupt-legacy-save-json")).rejects.toThrow();
        expect(Player.money).toBe(v281Expected.money);
        deprecationWarning("ns.m2aRealLegacyProbe", "Use ns.m2aRealLegacyNew instead.", {
          source: "legacy.js@home (PID 11)",
          isProperty: false,
        });
        expect(warnSpy).not.toHaveBeenCalled();

        // 4. Load v3.0.1.gz read-only in memory & verify exact numeric, stock-access, and server-count fidelity
        expect(await loadGame(v301Bytes)).toBe(true);
        Settings.SuppressLoadPopups = true;
        expect(Number.isFinite(Player.money)).toBe(true);
        expect(Player.money).toBe(v301Expected.money);
        expect(Number.isFinite(Player.skills.hacking)).toBe(true);
        expect(Player.skills.hacking).toBe(v301Expected.hacking);
        expect(Player.hasWseAccount).toBe(v301Expected.hasWseAccount);
        expect(Player.hasTixApiAccess).toBe(v301Expected.hasTixApiAccess);
        expect(Player.has4SData).toBe(v301Expected.has4SData);
        expect(Player.has4SDataTixApi).toBe(v301Expected.has4SDataTixApi);
        const v301Servers = GetAllServers(true);
        const v301Hostnames = new Set(v301Servers.map((s) => s.hostname));
        // v3.0.1.gz stores 108 base servers in AllServersSave and 13 additional Darknet servers in DarknetSave (121 total).
        expect(v301Expected.serverCount).toBe(108);
        expect(v301Servers.length).toBeGreaterThanOrEqual(v301Expected.serverCount);
        for (const host of v301Expected.serverNames) {
          expect(v301Hostnames.has(host)).toBe(true);
        }
        expect(GetServerOrThrow(SpecialServers.Home).hostname).toBe(SpecialServers.Home);

        // 5. Same deprecation warning fires again cleanly in the newly loaded v3.0.1 save
        warnSpy.mockClear();
        deprecationWarning("ns.m2aRealLegacyProbe", "Use ns.m2aRealLegacyNew instead.", {
          source: "legacy.js@home (PID 11)",
          isProperty: false,
        });
        expect(warnSpy).toHaveBeenCalled();
      } finally {
        for (const id of scheduledTimers) {
          clearTimeout(id);
        }
      }
    });
  });
});
