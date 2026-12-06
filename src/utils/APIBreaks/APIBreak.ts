// General reusable tools for API breaks

import type { ScriptFilePath } from "../../Paths/ScriptFilePath";
import type { Script } from "../../Script/Script";
import { Player } from "@player";
import { GetAllServers } from "../../Server/AllServers";
import { resolveTextFilePath } from "../../Paths/TextFilePath";
import { dialogBoxCreate as dialogBoxCreateOriginal } from "../../ui/React/DialogBox";
import { Terminal } from "../../Terminal";
import { pluralize } from "../I18nUtils";

// Temporary until fixing alerts manager to store alerts outside of react scope
const dialogBoxCreate = (text: string) =>
  setTimeout(() => {
    dialogBoxCreateOriginal(text, { html: false, canBeDismissedEasily: false });
  }, 2000);

/** For a single server, map of script filepath to an array of line numbers where impacted functions were detected */
type ScriptImpactMap = Map<ScriptFilePath, number[]>;

/** For an overall API break, map of server hostnames to an array of impacted scripts */
type ImpactMap = Map<string, ScriptImpactMap>;

export interface VersionBreakingChange {
  additionalText?: string;
  apiBreakingChanges: APIBreakInfo[];
}

type NormalMigration = {
  replaceValue: string;
  migrator?: never;
};

type MigrationWithCustomLogic = {
  replaceValue?: never;
  migrator: (line: string) => string;
};

export interface APIBreakInfo {
  /** The API functions impacted by the API break */
  brokenAPIs: {
    name: string;
    /** Optional custom line detector when word-bounded `name` fallback would false-positive on valid v3 syntax. */
    detector?: (line: string) => boolean;
    migration?: {
      /** We may need to use a custom search value instead of name */
      searchValue: string | RegExp;
    } & (NormalMigration | MigrationWithCustomLogic);
  }[];
  /** Info that should be shown to the player, alongside the list of impacted scripts */
  info: string;
  /** If broken APIs can be safely migrated, we can skip displaying the warning */
  showWarning: boolean;
  /**
   * With a new version with breaking changes, the "showAPIBreaks" function checks all breaking changes and does 2
   * things with changes that affect the player's scripts:
   * - Write info of changes to a log file.
   * - Show a warning per change.
   * Note that we skip changes that do not affect the player's scripts. This is problematic with some breaking changes.
   *
   * With each breaking change in "brokenAPIs", we try to detect the affected code by using "name" or
   * "migration.searchValue". However, with some breaking changes, we cannot detect the affected code reliably via
   * "brokenAPIs". In this case, instead of skipping them, we always "process" that change (i.e., write info to the log
   * file and optionally show a warning that notifies the player about this change).
   */
  doNotSkip?: boolean;
}

const IDENTIFIER_PATH_REGEX = /^[A-Za-z_$][A-Za-z0-9_$]*(?:\.[A-Za-z_$][A-Za-z0-9_$]*)*$/;
const MAX_TERMINAL_AFFECTED_FILES_PREVIEW = 5;

type BrokenAPI = APIBreakInfo["brokenAPIs"][number];
type APIBreakStatusTag = "[AUTO-MIGRATED]" | "[MANUAL ACTION REQUIRED]" | "[GENERAL NOTICE]";

interface CompiledBrokenAPI {
  brokenFunction: BrokenAPI;
  matches: (line: string) => boolean;
}

interface ScriptScanResult {
  impactedLines: number[];
  modifiedLines: number[];
  hasUnmigratedMatch: boolean;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildNameMatcher(name: string): (line: string) => boolean {
  if (!IDENTIFIER_PATH_REGEX.test(name) && !/^\w/.test(name) && !/\w$/.test(name)) {
    return (line: string) => line.includes(name);
  }
  const leadingBoundary = /^\w/.test(name) ? "\\b" : "";
  const trailingBoundary = /\w$/.test(name) ? "\\b" : "";
  const regex = new RegExp(`${leadingBoundary}${escapeRegExp(name)}${trailingBoundary}`);
  return (line: string) => regex.test(line);
}

function compileBrokenAPI(brokenFunction: BrokenAPI): CompiledBrokenAPI {
  if (brokenFunction.detector) {
    return {
      brokenFunction,
      matches: brokenFunction.detector,
    };
  }
  const matchesName = buildNameMatcher(brokenFunction.name);
  if (brokenFunction.migration) {
    const { searchValue } = brokenFunction.migration;
    const matchesSearch =
      typeof searchValue === "string"
        ? (line: string) => line.includes(searchValue)
        : (line: string) => line.search(searchValue) !== -1;
    // Retain word-bounded `name` fallback so unmigratable forms (e.g. function refs or optional calls) are
    // flagged as manual-review matches instead of silently dropped.
    return {
      brokenFunction,
      matches: (line: string) => matchesSearch(line) || matchesName(line),
    };
  }
  return {
    brokenFunction,
    matches: matchesName,
  };
}

function detectImpactAndMigrateLines(script: Script, compiledAPIs: CompiledBrokenAPI[]): ScriptScanResult | null {
  if (compiledAPIs.length === 0) {
    return null;
  }
  const impactedLines: number[] = [];
  const modifiedLines: number[] = [];
  const lines = script.content.split("\n");
  let modified = false;
  let hasUnmigratedMatch = false;
  for (let i = 0; i < lines.length; ++i) {
    let lineMatched = false;
    let lineModified = false;
    let lineHasUnmigratedMatch = false;
    for (const { brokenFunction, matches } of compiledAPIs) {
      if (!matches(lines[i])) {
        continue;
      }
      lineMatched = true;
      if (!brokenFunction.migration) {
        lineHasUnmigratedMatch = true;
        continue;
      }
      const { searchValue } = brokenFunction.migration;
      const updatedLine = brokenFunction.migration.migrator
        ? brokenFunction.migration.migrator(lines[i])
        : searchValue instanceof RegExp && !searchValue.global
        ? lines[i].replace(searchValue, brokenFunction.migration.replaceValue)
        : lines[i].replaceAll(searchValue, brokenFunction.migration.replaceValue);
      if (updatedLine !== lines[i]) {
        lines[i] = updatedLine;
        lineModified = true;
        modified = true;
        if (matches(updatedLine)) {
          lineHasUnmigratedMatch = true;
        }
      } else {
        lineHasUnmigratedMatch = true;
      }
    }
    if (lineMatched) {
      impactedLines.push(i + 1);
    }
    if (lineModified) {
      modifiedLines.push(i + 1);
    }
    if (lineHasUnmigratedMatch) {
      hasUnmigratedMatch = true;
    }
  }
  if (impactedLines.length === 0) {
    return null;
  }
  if (modified) {
    script.content = lines.join("\n");
  }
  return { impactedLines, modifiedLines, hasUnmigratedMatch };
}

/** Returns a map keyed by hostname */
function detectImpactAndMigrate(brokenFunctions: APIBreakInfo["brokenAPIs"]): {
  impactMap: ImpactMap;
  totalDetectedLines: number;
  modifiedScriptKeys: Set<string>;
  unmigratedScriptKeys: Set<string>;
  hasUnmigratedMatch: boolean;
} {
  const returnMap = new Map<string, ScriptImpactMap>();
  const modifiedScriptKeys = new Set<string>();
  const unmigratedScriptKeys = new Set<string>();
  let totalDetectedLines = 0;
  let hasUnmigratedMatch = false;
  if (brokenFunctions.length === 0) {
    return {
      impactMap: returnMap,
      totalDetectedLines,
      modifiedScriptKeys,
      unmigratedScriptKeys,
      hasUnmigratedMatch,
    };
  }
  const compiledAPIs = brokenFunctions.map(compileBrokenAPI);
  for (const server of GetAllServers(true)) {
    const impactedScripts = new Map<ScriptFilePath, number[]>();
    for (const [filename, script] of server.scripts) {
      const scan = detectImpactAndMigrateLines(script, compiledAPIs);
      if (scan) {
        totalDetectedLines += scan.impactedLines.length;
        impactedScripts.set(filename, scan.impactedLines);
        const scriptKey = `${server.hostname}\0${filename}`;
        if (scan.modifiedLines.length > 0) {
          modifiedScriptKeys.add(scriptKey);
        }
        if (scan.hasUnmigratedMatch) {
          unmigratedScriptKeys.add(scriptKey);
          hasUnmigratedMatch = true;
        }
      }
    }
    if (impactedScripts.size) {
      returnMap.set(server.hostname, impactedScripts);
    }
  }
  return {
    impactMap: returnMap,
    totalDetectedLines,
    modifiedScriptKeys,
    unmigratedScriptKeys,
    hasUnmigratedMatch,
  };
}

function formatAffectedFilesPreview(impactMap: ImpactMap, maxEntries = MAX_TERMINAL_AFFECTED_FILES_PREVIEW): string {
  const entries: string[] = [];
  let totalFiles = 0;
  for (const [hostname, scriptImpactMap] of impactMap) {
    for (const [filename, lineNumbers] of scriptImpactMap) {
      ++totalFiles;
      if (entries.length < maxEntries) {
        entries.push(`- ${filename}@${hostname} (L${lineNumbers.join(", L")})`);
      }
    }
  }
  if (entries.length === 0) {
    return "";
  }
  if (totalFiles > maxEntries) {
    entries.push(`... and ${totalFiles - maxEntries} more`);
  }
  return `\n${entries.join("\n")}`;
}

/** Show the player a dialog for their API breaks, and save an info file for the player to review later */
export function showAPIBreaks(version: string, { additionalText, apiBreakingChanges }: VersionBreakingChange) {
  const details: {
    apiBreakInfo: APIBreakInfo;
    statusTag: APIBreakStatusTag;
    text: string;
    impactMap: ImpactMap;
    totalDetectedLines: number;
    showWarning: boolean;
  }[] = [];
  const autoMigratedFiles = new Set<string>();
  const manualReviewFiles = new Set<string>();
  let generalNoticeCount = 0;
  let numberOfWarnings = 0;
  for (const breakInfo of apiBreakingChanges) {
    const scanResult = detectImpactAndMigrate(breakInfo.brokenAPIs);
    const impactMap = scanResult.impactMap;
    // Skip processing if we don't find any affected code and the breaking change does not enable the "doNotSkip" flag.
    if (impactMap.size === 0 && !breakInfo.doNotSkip) {
      continue;
    }
    let statusTag: APIBreakStatusTag;
    if (impactMap.size === 0) {
      statusTag = "[GENERAL NOTICE]";
      ++generalNoticeCount;
    } else if (!breakInfo.showWarning && !scanResult.hasUnmigratedMatch) {
      statusTag = "[AUTO-MIGRATED]";
    } else {
      statusTag = "[MANUAL ACTION REQUIRED]";
    }
    for (const scriptKey of scanResult.modifiedScriptKeys) {
      autoMigratedFiles.add(scriptKey);
    }
    if (breakInfo.showWarning) {
      for (const [hostname, scriptImpactMap] of impactMap) {
        for (const filename of scriptImpactMap.keys()) {
          manualReviewFiles.add(`${hostname}\0${filename}`);
        }
      }
    } else {
      for (const scriptKey of scanResult.unmigratedScriptKeys) {
        manualReviewFiles.add(scriptKey);
      }
    }
    let detailText = breakInfo.info;
    if (impactMap.size > 0) {
      detailText +=
        `\n\nUsage of the following functions may have been affected:\n${breakInfo.brokenAPIs
          .map((func) => func.name)
          .join("\n")}\n\n` +
        [...impactMap]
          .map(
            ([hostname, scriptImpactMap]) =>
              `Potentially affected files on server ${hostname} (with line numbers):\n` +
              [...scriptImpactMap]
                .map(
                  ([filename, lineNumbers]) =>
                    `${filename}: (${pluralize(lineNumbers.length, "Line number", undefined, true)}: ${lineNumbers.join(
                      ", ",
                    )})`,
                )
                .join("\n"),
          )
          .join("\n\n");
    }
    details.push({
      apiBreakInfo: breakInfo,
      statusTag,
      text: detailText,
      impactMap,
      totalDetectedLines: scanResult.totalDetectedLines,
      showWarning: breakInfo.showWarning,
    });
    if (breakInfo.showWarning) {
      ++numberOfWarnings;
    }
  }
  if (!details.length) {
    return;
  }
  const textFileName = resolveTextFilePath(`APIBreakInfo-${version}.txt`);
  if (!textFileName) {
    throw new Error("Version string created an invalid API break file name");
  }
  const autoMigratedCount = autoMigratedFiles.size;
  const manualReviewCount = manualReviewFiles.size;
  const manualNeedVerb = manualReviewCount === 1 ? "needs" : "need";
  const summaryLine =
    `Summary: ${pluralize(autoMigratedCount, "script")} auto-migrated, ` +
    `${pluralize(manualReviewCount, "script")} ${manualNeedVerb} manual review, ` +
    `${pluralize(generalNoticeCount, "general notice")}.`;

  Player.getHomeComputer().writeToTextFile(
    textFileName,
    `API BREAK INFO FOR ${version}\n${summaryLine}\n\n${details
      .map((detail) => `${detail.statusTag}\n${detail.text}`)
      .join("\n\n\n\n")}`,
  );

  if (manualReviewCount > 0) {
    Terminal.warn(
      `API break migration for version ${version}: ${pluralize(autoMigratedCount, "script")} auto-migrated, ` +
        `${pluralize(manualReviewCount, "script")} ${manualNeedVerb} manual review.`,
    );
  } else {
    Terminal.warn(
      `API migration summary for version ${version}: ${pluralize(autoMigratedCount, "script")} auto-migrated, ` +
        `0 scripts need manual review` +
        (generalNoticeCount > 0 ? `, ${pluralize(generalNoticeCount, "general notice")}` : "") +
        ".",
    );
  }
  Terminal.warn(`Run \`cat ${textFileName}\` on home to view the full report.`);

  const dialogLines: string[] = [];
  if (manualReviewCount > 0) {
    dialogLines.push(
      `Version ${version} API migration: ${pluralize(manualReviewCount, "script")} ${manualNeedVerb} manual review.`,
    );
  } else if (autoMigratedCount > 0) {
    dialogLines.push(
      `Version ${version} API migration complete: ${pluralize(autoMigratedCount, "script")} automatically migrated.`,
    );
  } else {
    dialogLines.push(`Version ${version} API update notices.`);
  }
  dialogLines.push(
    `Summary: ${pluralize(autoMigratedCount, "script")} auto-migrated, ` +
      `${pluralize(manualReviewCount, "script")} ${manualNeedVerb} manual review` +
      (generalNoticeCount > 0 ? `, ${pluralize(generalNoticeCount, "general notice")}` : "") +
      ".",
  );
  if (numberOfWarnings > 0) {
    dialogLines.push(`Detailed warnings (${numberOfWarnings}) have been printed to the Terminal.`);
  }
  dialogLines.push(`For the full report, run \`cat ${textFileName}\` on home.`);
  if (additionalText) {
    dialogLines.push(additionalText);
  }
  dialogBoxCreate(dialogLines.join("\n\n"));

  let warningIndex = 0;
  for (const detail of details) {
    if (!detail.showWarning) {
      continue;
    }
    const affectedSummary =
      detail.apiBreakInfo.brokenAPIs.length > 0
        ? `\n\nWe found ${pluralize(detail.totalDetectedLines, "affected line")}.${formatAffectedFilesPreview(
            detail.impactMap,
          )}`
        : "";
    Terminal.warn(
      `\nAPI BREAK VERSION ${version} DETAILS ${warningIndex + 1} of ${numberOfWarnings}\n\n${
        detail.apiBreakInfo.info
      }${affectedSummary}`,
    );
    ++warningIndex;
  }
}
