import { CityName } from "@enums";
import { Player } from "@player";
import { resetIndustryResearchTrees } from "../../src/Corporation/data/IndustryData";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { DarknetState, prestigeDarknetState } from "../../src/DarkNet/models/DarknetStateStore";
import * as db from "../../src/db";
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
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import { breakingChanges300 } from "../../src/utils/APIBreaks/3.0.0";
import { breakingChanges301 } from "../../src/utils/APIBreaks/3.0.1";
import { breakingChanges302 } from "../../src/utils/APIBreaks/3.0.2";
import { showAPIBreaks, type VersionBreakingChange } from "../../src/utils/APIBreaks/APIBreak";
import * as FileUtils from "../../src/utils/FileUtils";
import { evaluateVersionCompatibility } from "../../src/utils/SaveDataMigrationUtils";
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

describe("Wave M1-A — APIBreak Accuracy, Word-Boundary Safety, and Actionable Migration Prompts", () => {
  let savedSettings: typeof Settings | null = null;
  let savedTerminalHistory: typeof Terminal.outputHistory = [];
  let dialogMessages: string[] = [];
  let terminalWarns: string[] = [];
  let terminalErrors: string[] = [];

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
    terminalErrors = [];

    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation((text) => {
      dialogMessages.push(typeof text === "string" ? text : String(text));
    });
    jest.spyOn(Terminal, "warn").mockImplementation((text) => {
      terminalWarns.push(text);
    });
    jest.spyOn(Terminal, "error").mockImplementation((text) => {
      terminalErrors.push(text);
    });
    jest.spyOn(SnackbarEvents, "emit").mockImplementation(() => {});
    jest.spyOn(db, "save").mockResolvedValue(undefined);
    jest.spyOn(db, "load").mockResolvedValue(new Uint8Array([1]));
    jest.spyOn(FileUtils, "downloadContentAsFile").mockImplementation(() => {});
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

  test("deduplicates multiple matched APIs on the same line, prints exact filename@host (L...) preview, and truncates >5 affected files", () => {
    const home = GetServerOrThrow(SpecialServers.Home);
    const portsPath = "ports.js" as ScriptFilePath;
    home.writeToScriptFile(
      portsPath,
      [
        `export async function main(ns) {`,
        `  ns.brutessh("n00dles"); ns.ftpcrack("n00dles"); ns.nuke("n00dles");`,
        `}`,
      ].join("\n"),
    );

    showAPIBreaks("3.0.0", breakingChanges300);

    const reportText = home.textFiles.get("APIBreakInfo-3.0.0.txt" as TextFilePath)?.text ?? "";
    expect(reportText).toContain("ports.js: (Line number: 2)");
    expect(reportText).not.toContain("2, 2");

    const allWarns = terminalWarns.join("\n");
    expect(allWarns).toContain("cat APIBreakInfo-3.0.0.txt");
    expect(allWarns).toContain("We found 1 affected line.");
    expect(allWarns).not.toContain("We found 3 affected lines.");
    expect(allWarns).toContain("ports.js@home (L2)");

    // Also verify truncation to first 5 affected files + "... and 2 more" when 7 scripts match
    terminalWarns = [];
    for (let i = 1; i <= 7; ++i) {
      home.writeToScriptFile(
        `batch-${i}.js` as ScriptFilePath,
        `export async function main(ns) {\n  ns.customLegacyApi(${i});\n}`,
      );
    }
    const sevenFileBreak: VersionBreakingChange = {
      apiBreakingChanges: [
        {
          brokenAPIs: [{ name: "ns.customLegacyApi" }],
          info: "ns.customLegacyApi changed.",
          showWarning: true,
        },
      ],
    };
    showAPIBreaks("3.9.9", sevenFileBreak);

    const sevenWarns = terminalWarns.join("\n");
    expect(sevenWarns).toContain("We found 7 affected lines.");
    expect(sevenWarns).toContain("batch-1.js@home (L2)");
    expect(sevenWarns).toContain("batch-5.js@home (L2)");
    expect(sevenWarns).not.toContain("batch-6.js@home");
    expect(sevenWarns).toContain("... and 2 more");
  });

  test("modal drops false dialog-box promise, separates auto-migrated vs manual-review counts, uses calm wording when manual review is 0, and tags APIBreakInfo sections + ns.nFormat examples", () => {
    const home = GetServerOrThrow(SpecialServers.Home);

    // Subcase A: auto-migrated only (+ general doNotSkip notices), 0 manual-review scripts
    home.writeToScriptFile("auto-only.js" as ScriptFilePath, `export async function main(ns) {\n  ns.tail();\n}`);
    showAPIBreaks("3.0.0", breakingChanges300);
    jest.advanceTimersByTime(2500);

    expect(dialogMessages).toHaveLength(1);
    const calmModal = dialogMessages[0];
    expect(calmModal).not.toContain("The following dialog boxes");
    expect(calmModal).not.toContain("SOME OF YOUR SCRIPTS HAVE POTENTIALLY BEEN IMPACTED");
    expect(calmModal).toContain("1 script auto-migrated");
    expect(calmModal).toContain("0 scripts need manual review");
    expect(calmModal).toContain("Terminal");
    expect(calmModal).toContain("cat APIBreakInfo-3.0.0.txt");

    const autoOnlyReport = home.textFiles.get("APIBreakInfo-3.0.0.txt" as TextFilePath)?.text ?? "";
    expect(autoOnlyReport).toContain("API BREAK INFO FOR 3.0.0");
    expect(autoOnlyReport).toContain(
      "Summary: 1 script auto-migrated, 0 scripts need manual review, 3 general notices.",
    );
    expect(autoOnlyReport).toContain("[AUTO-MIGRATED]");
    expect(autoOnlyReport).toContain("[GENERAL NOTICE]");
    expect(autoOnlyReport).not.toContain("[MANUAL ACTION REQUIRED]");

    // Subcase B: mixed auto-migrated + manual review (ns.nFormat)
    dialogMessages = [];
    terminalWarns = [];
    home.scripts.clear();
    home.textFiles.clear();
    home.writeToScriptFile("auto-tail.js" as ScriptFilePath, `export async function main(ns) {\n  ns.tail();\n}`);
    home.writeToScriptFile(
      "manual-nformat.js" as ScriptFilePath,
      `export async function main(ns) {\n  ns.tprint(ns.nFormat(1e6, "$0.00a"));\n}`,
    );

    showAPIBreaks("3.0.0", breakingChanges300);
    jest.advanceTimersByTime(2500);

    expect(dialogMessages).toHaveLength(1);
    const mixedModal = dialogMessages[0];
    expect(mixedModal).not.toContain("The following dialog boxes");
    expect(mixedModal).toContain("1 script auto-migrated");
    expect(mixedModal).toContain("1 script needs manual review");
    expect(mixedModal).toContain("Terminal");
    expect(mixedModal).toContain("cat APIBreakInfo-3.0.0.txt");

    const mixedReport = home.textFiles.get("APIBreakInfo-3.0.0.txt" as TextFilePath)?.text ?? "";
    expect(mixedReport).toContain("Summary: 1 script auto-migrated, 1 script needs manual review, 3 general notices.");
    expect(mixedReport).toContain("[AUTO-MIGRATED]");
    expect(mixedReport).toContain("[MANUAL ACTION REQUIRED]");
    expect(mixedReport).toContain("[GENERAL NOTICE]");

    // Concrete ns.nFormat before -> after guidance including GB-vs-bytes warning
    expect(mixedReport).toContain('ns.nFormat(val, "$0.00a") -> "$" + ns.format.number(val, 2)');
    expect(mixedReport).toContain('ns.nFormat(gb * 1e9, "0.00b") -> ns.format.ram(gb, 2) (takes GB, not bytes!)');
    expect(mixedReport).toContain('ns.nFormat(val, "0.0%") -> ns.format.percent(val, 1)');
    expect(terminalWarns.join("\n")).toContain("ns.format.ram(gb, 2) (takes GB, not bytes!)");
  });

  test("word-boundary safety protects lookalike identifiers and createDummyContract edge cases while migrating genuine v3.0.0/3.0.1/3.0.2 calls", () => {
    const initialTime = 1_650_000_000_000;
    const migrationTime = 1_720_000_000_000;
    jest.setSystemTime(initialTime);

    const home = GetServerOrThrow(SpecialServers.Home);
    const safePath = "safe-identifiers.js" as ScriptFilePath;
    const safeCode = [
      `export async function main(ns) {`,
      `  ns.tailLog();`,
      `  ns.tailProperties();`,
      `  const dividendTaxRate = 0.15;`,
      `  const mygetServerAuthDetails = () => null;`,
      `  const getServerAuthDetailsV2 = () => null;`,
      `  const exportGameBonusExtra = () => false;`,
      `  const fmt2 = ns.formatNumberExtra(10);`,
      `  ns.stock.purchase4SMarketDataTixApi();`,
      `  ns.codingcontract.createDummyContract();`,
      `  ns.codingcontract.createDummyContract("Find Largest Prime Factor", "n00dles");`,
      `  return [dividendTaxRate, mygetServerAuthDetails, getServerAuthDetailsV2, exportGameBonusExtra, fmt2];`,
      `}`,
      `function createDummyContract(type) { return type; }`,
      `async function createDummyContract(type) { return type; }`,
    ].join("\n");

    const legacyPath = "genuine-legacy.js" as ScriptFilePath;
    const legacyCode = [
      `export async function main(ns) {`,
      `  ns.tail();`,
      `  const tax = ns.corporation.getCorporation().dividendTax;`,
      `  const fmt = ns.formatNumber(1234);`,
      `  const auth = ns.dnet.getServerAuthDetails("darkweb");`,
      `  const bonus = ns.singularity.exportGameBonus();`,
      `  ns.codingcontract.createDummyContract("Find Largest Prime Factor");`,
      `  return [tax, fmt, auth, bonus];`,
      `}`,
    ].join("\n");

    home.writeToScriptFile(safePath, safeCode);
    home.writeToScriptFile(legacyPath, legacyCode);

    const safeScript = home.scripts.get(safePath);
    if (!safeScript) {
      throw new Error("Expected safe-identifiers.js to exist");
    }
    safeScript.ramUsage = 2.4;

    jest.setSystemTime(migrationTime);
    showAPIBreaks("3.0.0", breakingChanges300);
    showAPIBreaks("3.0.1", breakingChanges301);
    showAPIBreaks("3.0.2", breakingChanges302);

    // Safe script must be 100% untouched (content, mtime, ramUsage, and absent from all APIBreak reports)
    expect(safeScript.code).toBe(safeCode);
    expect(safeScript.metadata.mtime).toBe(initialTime);
    expect(safeScript.ramUsage).toBe(2.4);
    expect(home.textFiles.get("APIBreakInfo-3.0.0.txt" as TextFilePath)?.text ?? "").not.toContain(safePath);
    expect(home.textFiles.get("APIBreakInfo-3.0.1.txt" as TextFilePath)?.text ?? "").not.toContain(safePath);
    expect(home.textFiles.get("APIBreakInfo-3.0.2.txt" as TextFilePath)?.text ?? "").not.toContain(safePath);

    // Genuine legacy calls must all be migrated cleanly
    const migratedCode = home.scripts.get(legacyPath)?.code ?? "";
    expect(migratedCode).toContain("ns.ui.openTail();");
    expect(migratedCode).not.toContain("ns.tail();");
    expect(migratedCode).toContain("ns.corporation.getCorporation().tributeModifier;");
    expect(migratedCode).not.toContain(".dividendTax");
    expect(migratedCode).toContain("ns.format.number(1234);");
    expect(migratedCode).not.toContain("ns.formatNumber");
    expect(migratedCode).toContain('ns.dnet.getServerDetails("darkweb");');
    expect(migratedCode).not.toContain("getServerAuthDetails");
    expect(migratedCode).toContain("ns.singularity.hasExportGameBonus();");
    expect(migratedCode).not.toContain("ns.singularity.exportGameBonus");
    expect(migratedCode).toContain('ns.codingcontract.createDummyContract("Find Largest Prime Factor", "home");');
  });

  test("SaveDataMigrationUtils prints actionable v2.3.0, v2.3.1, and whitespace-rename Terminal prompts with exact file counts", async () => {
    const consoleWarnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
    const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});

    // 1. Pre-v2.3.0 (ver = 30): stopped scripts + legacy corporation reset prompts
    Player.sourceFiles.set(3, 3);
    Reflect.set(Player, "corporation", {
      name: "LegacyCorp",
      valuation: 1e12,
      revenue: 1e9,
      seedFunded: true,
      shareSaleCooldown: 0,
      divisions: [{ name: "OldAgri" }],
    });

    await evaluateVersionCompatibility(30);

    const v23Warns = terminalWarns.join("\n");
    expect(v23Warns).toContain(
      "Migrating save to v2.3.0: saved running scripts were stopped due to directory/file path changes. Check v2.3FileChanges/ on your servers if any paths were moved, then restart your scripts.",
    );
    expect(v23Warns).toContain(
      "Migrating corporation from pre-v2.3.0: Corporation was reset to the v2.3+ format, and its estimated valuation has been refunded to Corporation funds.",
    );

    // 2. Pre-v2.3.1 (ver = 31): invalid corporation material export removal prompt
    terminalWarns = [];
    terminalErrors = [];
    setupBasicTestingEnvironment();
    Player.sourceFiles.set(3, 3);
    Player.money = 1e18;
    const ns = getNS();
    expect(ns.corporation.createCorporation("ExportCorp", true)).toBe(true);
    const corp = Player.corporation;
    if (!corp) {
      throw new Error("Expected corporation to be initialized");
    }
    corp.funds = 1e18;
    ns.corporation.purchaseUnlock("Export");
    ns.corporation.expandIndustry("Agriculture", "AgriDiv");
    const agriDiv = corp.divisions.get("AgriDiv");
    const sectorWarehouse = agriDiv?.warehouses[CityName.Sector12];
    if (!sectorWarehouse) {
      throw new Error("Expected Sector-12 warehouse");
    }
    sectorWarehouse.materials.Plants.exports = [{ division: "MissingDivision", city: CityName.Sector12, amount: "10" }];

    await evaluateVersionCompatibility(31);

    expect(terminalErrors.join("\n")).toContain(
      "Some corporation material exports failed to validate while loading and were removed. Re-check export routes in Corporation -> Warehouse (open DevTools console for the removed entries).",
    );

    // 3. Pre-v2.6+ (ver = 41): whitespace rename exact count prompt (2 scripts + 1 text file = 3 files)
    terminalWarns = [];
    terminalErrors = [];
    setupBasicTestingEnvironment();
    const home = GetServerOrThrow(SpecialServers.Home);
    home.writeToScriptFile("bad\tscript1.js" as ScriptFilePath, `export async function main() {}`);
    home.writeToScriptFile("bad\nscript2.js" as ScriptFilePath, `export async function main() {}`);
    home.writeToTextFile("bad\tnote.txt" as TextFilePath, "hello");

    await evaluateVersionCompatibility(41);

    expect(terminalErrors.join("\n")).toContain(
      "Renamed 3 script/text file(s) containing whitespace (replaced whitespace with '-'). Update any scripts that reference the old filenames; see DevTools console for the full rename list.",
    );
    expect(consoleWarnSpy).toHaveBeenCalled();
    expect(consoleErrorSpy).toHaveBeenCalled();
  });
});
