import { resetIndustryResearchTrees } from "../../src/Corporation/data/IndustryData";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { DarknetState, prestigeDarknetState } from "../../src/DarkNet/models/DarknetStateStore";
import { clearRecentScripts } from "../../src/Netscript/RecentScripts";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { NetscriptPorts } from "../../src/NetscriptPort";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import type { ScriptFilePath } from "../../src/Paths/ScriptFilePath";
import type { TextFilePath } from "../../src/Paths/TextFilePath";
import { GetAllServers, GetServerOrThrow } from "../../src/Server/AllServers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Settings } from "../../src/Settings/Settings";
import { Terminal } from "../../src/Terminal";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { breakingChanges300 } from "../../src/utils/APIBreaks/3.0.0";
import { breakingChanges301 } from "../../src/utils/APIBreaks/3.0.1";
import { breakingChanges302 } from "../../src/utils/APIBreaks/3.0.2";
import { showAPIBreaks } from "../../src/utils/APIBreaks/APIBreak";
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

describe("Wave M1-A2 — APIBreak F1 (Unmigrated Fallback & Balanced createDummyContract) + F2 (TS/Comment Declarations)", () => {
  let savedSettings: typeof Settings | null = null;
  let savedTerminalHistory: typeof Terminal.outputHistory = [];
  let dialogMessages: string[] = [];
  let terminalWarns: string[] = [];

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
    DarknetState.offlineServers = new Set();
    setupBasicTestingEnvironment();
    resetIndustryResearchTrees();
    prestigeDarknetState(true);
    prestigeWorkerScripts();
    workerScripts.clear();
    clearRecentScripts();
    cancelAllPendingSpawns();
    NetscriptPorts.clear();

    Settings.SuppressLoadPopups = true;
    Settings.SuppressSavedGameToast = true;
    Settings.SuppressErrorModals = true;

    dialogMessages = [];
    terminalWarns = [];

    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation((text) => {
      dialogMessages.push(typeof text === "string" ? text : String(text));
    });
    jest.spyOn(Terminal, "warn").mockImplementation((text) => {
      terminalWarns.push(text);
    });
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
    prestigeWorkerScripts();
    workerScripts.clear();
    clearRecentScripts();
    cancelAllPendingSpawns();
    NetscriptPorts.clear();
    if (GetAllServers(true).length > 0) {
      try {
        clearDarknet();
      } catch {
        // Ignore when darknet is uninitialized
      }
    }
    prestigeDarknetState(true);
    resetIndustryResearchTrees();
    Terminal.outputHistory = savedTerminalHistory.slice();
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
  });

  describe("1. F1 — ns.getTimeSinceLastAug spacing migration, unmigrated fallback detection, and lookalike safety", () => {
    test("auto-migrates ns.getTimeSinceLastAug( ) while flagging reference and optional-call forms under [MANUAL ACTION REQUIRED]", () => {
      const home = GetServerOrThrow(SpecialServers.Home);

      const spacedPath = "spaced-aug.js" as ScriptFilePath;
      home.writeToScriptFile(spacedPath, `export async function main(ns) {\n  return ns.getTimeSinceLastAug( );\n}`);

      const refPath = "ref-aug.js" as ScriptFilePath;
      const refCode = [
        `export async function main(ns) {`,
        `  const fn = ns.getTimeSinceLastAug;`,
        `  const val = ns.getTimeSinceLastAug?.();`,
        `  return [fn, val];`,
        `}`,
      ].join("\n");
      home.writeToScriptFile(refPath, refCode);

      const mixedPath = "mixed-aug.js" as ScriptFilePath;
      home.writeToScriptFile(
        mixedPath,
        `export async function main(ns) {\n  return ns.getTimeSinceLastAug() + (ns.getTimeSinceLastAug?.() ?? 0);\n}`,
      );

      showAPIBreaks("3.0.0", breakingChanges300);
      jest.advanceTimersByTime(2500);

      // Spaced call auto-migrated cleanly
      const spacedCode = home.scripts.get(spacedPath)?.code ?? "";
      expect(spacedCode).toContain("(Date.now() - ns.getResetInfo().lastAugReset)");
      expect(spacedCode).not.toContain("getTimeSinceLastAug");

      // Reference & optional-call script left intact and reported as [MANUAL ACTION REQUIRED]
      expect(home.scripts.get(refPath)?.code).toBe(refCode);

      // Mixed line migrated the plain call AND flagged the leftover optional call for manual review
      const mixedCode = home.scripts.get(mixedPath)?.code ?? "";
      expect(mixedCode).toContain("(Date.now() - ns.getResetInfo().lastAugReset)");
      expect(mixedCode).toContain("ns.getTimeSinceLastAug?.()");

      const report = home.textFiles.get("APIBreakInfo-3.0.0.txt" as TextFilePath)?.text ?? "";
      expect(report).toContain("[MANUAL ACTION REQUIRED]");
      expect(report).toContain("ref-aug.js: (Line numbers: 2, 3)");
      expect(report).toContain("mixed-aug.js: (Line number: 2)");
      expect(report).toContain("2 scripts auto-migrated, 2 scripts need manual review");

      expect(terminalWarns.join("\n")).toContain("2 scripts need manual review");
      expect(dialogMessages[0]).toContain("2 scripts need manual review");
    });

    test("preserves zero false positives on lookalike identifiers across 3.0.0, 3.0.1, and 3.0.2", () => {
      const home = GetServerOrThrow(SpecialServers.Home);
      const safePath = "lookalikes.js" as ScriptFilePath;
      const safeCode = [
        `export async function main(ns) {`,
        `  ns.tailLog();`,
        `  const dividendTaxRate = 0.2;`,
        `  const mygetServerAuthDetails = () => null;`,
        `  const fmt2 = ns.formatNumberExtra(10);`,
        `  const exportGameBonusExtra = () => false;`,
        `  const getTimeSinceLastAugExtra = () => 0;`,
        `  return [dividendTaxRate, mygetServerAuthDetails, fmt2, exportGameBonusExtra, getTimeSinceLastAugExtra];`,
        `}`,
      ].join("\n");
      home.writeToScriptFile(safePath, safeCode);

      showAPIBreaks("3.0.0", breakingChanges300);
      showAPIBreaks("3.0.1", breakingChanges301);
      showAPIBreaks("3.0.2", breakingChanges302);

      expect(home.scripts.get(safePath)?.code).toBe(safeCode);
      expect(home.textFiles.get("APIBreakInfo-3.0.0.txt" as TextFilePath)?.text ?? "").not.toContain(safePath);
      expect(home.textFiles.get("APIBreakInfo-3.0.1.txt" as TextFilePath)?.text ?? "").not.toContain(safePath);
      expect(home.textFiles.get("APIBreakInfo-3.0.2.txt" as TextFilePath)?.text ?? "").not.toContain(safePath);
    });
  });

  describe("2. F1 — createDummyContract nested parens, strings with commas/parens, ternaries, multiline, and 0/2-arg safety", () => {
    test("auto-migrates nested parens, string literals with commas/parens, and ternary calls while leaving 0-arg and 2-arg calls untouched", () => {
      const home = GetServerOrThrow(SpecialServers.Home);

      const migratePath = "dummy-migrate.js" as ScriptFilePath;
      home.writeToScriptFile(
        migratePath,
        [
          `export async function main(ns) {`,
          `  ns.codingcontract.createDummyContract(getType());`,
          `  ns.codingcontract.createDummyContract(chooseType("a", "b"));`,
          `  ns.codingcontract.createDummyContract("Find (A, B)");`,
          `  const res = flag ? ns.codingcontract.createDummyContract(type) : null;`,
          `  const res2 = flag ? createDummyContract(type) : null;`,
          `  return [res, res2];`,
          `}`,
        ].join("\n"),
      );

      const safeCallsPath = "dummy-safe-calls.js" as ScriptFilePath;
      const safeCallsCode = [
        `export async function main(ns) {`,
        `  ns.codingcontract.createDummyContract();`,
        `  ns.codingcontract.createDummyContract(type, "home");`,
        `  ns.codingcontract.createDummyContract(getType(), targetHost);`,
        `  ns.codingcontract.createDummyContract("Find (A, B)", "n00dles");`,
        `}`,
      ].join("\n");
      home.writeToScriptFile(safeCallsPath, safeCallsCode);

      showAPIBreaks("3.0.0", breakingChanges300);

      const migrated = home.scripts.get(migratePath)?.code ?? "";
      expect(migrated).toContain(`ns.codingcontract.createDummyContract(getType(), "home");`);
      expect(migrated).toContain(`ns.codingcontract.createDummyContract(chooseType("a", "b"), "home");`);
      expect(migrated).toContain(`ns.codingcontract.createDummyContract("Find (A, B)", "home");`);
      expect(migrated).toContain(`const res = flag ? ns.codingcontract.createDummyContract(type, "home") : null;`);
      expect(migrated).toContain(`const res2 = flag ? createDummyContract(type, "home") : null;`);

      expect(home.scripts.get(safeCallsPath)?.code).toBe(safeCallsCode);
      const report = home.textFiles.get("APIBreakInfo-3.0.0.txt" as TextFilePath)?.text ?? "";
      expect(report).toContain("[AUTO-MIGRATED]");
      expect(report).not.toContain("[MANUAL ACTION REQUIRED]");
      expect(report).not.toContain(safeCallsPath);
    });

    test("flags multiline createDummyContract( without corrupting syntax", () => {
      const home = GetServerOrThrow(SpecialServers.Home);
      const multiPath = "dummy-multiline.js" as ScriptFilePath;
      const multiCode = [
        `export async function main(ns) {`,
        `  ns.codingcontract.createDummyContract(`,
        `    type`,
        `  );`,
        `}`,
      ].join("\n");
      home.writeToScriptFile(multiPath, multiCode);

      showAPIBreaks("3.0.0", breakingChanges300);
      jest.advanceTimersByTime(2500);

      expect(home.scripts.get(multiPath)?.code).toBe(multiCode);
      const report = home.textFiles.get("APIBreakInfo-3.0.0.txt" as TextFilePath)?.text ?? "";
      expect(report).toContain("[MANUAL ACTION REQUIRED]");
      expect(report).toContain("dummy-multiline.js: (Line number: 2)");
      expect(report).toContain("0 scripts auto-migrated, 1 script needs manual review");
      expect(terminalWarns.join("\n")).toContain("1 script needs manual review");
      expect(dialogMessages[0]).toContain("1 script needs manual review");
    });
  });

  describe("3. F2 — TypeScript method/interface/abstract declarations and JS block-comment methods stay untouched and unflagged", () => {
    test("does not corrupt or falsely flag class, interface, abstract, block-comment method, or function declarations", () => {
      const home = GetServerOrThrow(SpecialServers.Home);
      const declPath = "dummy-declarations.ts" as ScriptFilePath;
      const declCode = [
        `class Helper { createDummyContract(type: string): string { return type; } }`,
        `interface Api { createDummyContract(type: string): string | null; }`,
        `interface UntypedApi { createDummyContract(type): string; }`,
        `abstract class Base { abstract createDummyContract(type: string): void; }`,
        `const obj = { createDummyContract(type) /* note */ { return type; } };`,
        `function createDummyContract(type) { return type; }`,
        `async function createDummyContract(type) { return type; }`,
        `// ns.codingcontract.createDummyContract(type)`,
      ].join("\n");
      home.writeToScriptFile(declPath, declCode);

      showAPIBreaks("3.0.0", breakingChanges300);

      expect(home.scripts.get(declPath)?.code).toBe(declCode);
      const report = home.textFiles.get("APIBreakInfo-3.0.0.txt" as TextFilePath)?.text ?? "";
      expect(report).not.toContain(declPath);
      expect(report).not.toContain("[MANUAL ACTION REQUIRED]");
    });
  });
});
