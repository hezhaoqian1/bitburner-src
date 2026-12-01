import fs from "node:fs";
import path from "node:path";
import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { createTheme, ThemeProvider } from "@mui/material/styles";
import ts from "typescript";
import type {} from "../../src/Themes/ui/Theme";

import { AugmentationName, CompletedProgramName } from "@enums";
import { Player } from "@player";
import { achievements } from "../../src/Achievements/Achievements";
import { PlayerOwnedAugmentation } from "../../src/Augmentation/PlayerOwnedAugmentation";
import { finishBitNode } from "../../src/BitNode/BitNodeUtils";
import * as DarknetEngineApi from "../../src/DarkNet/api/DarknetEngineApi";
import * as DarknetNetscriptApi from "../../src/DarkNet/api/DarknetNetscriptApi";
import * as DarknetStateApi from "../../src/DarkNet/api/DarknetStateApi";
import * as DarknetFeatureFlags from "../../src/DarkNet/DarknetFeatureFlags";
import {
  addRandomConnections as addRandomConnectionsFromGenerator,
  addServerToNetwork as addServerToNetworkFromGenerator,
  clearDarknet,
  movePlayerIfNeeded as movePlayerIfNeededFromGenerator,
  populateDarknet,
} from "../../src/DarkNet/controllers/NetworkGenerator";
import {
  addGuaranteedConnection as addGuaranteedConnectionFromMovement,
  disconnectServer,
  processDarknet,
} from "../../src/DarkNet/controllers/NetworkMovement";
import {
  addGuaranteedConnection,
  addRandomConnections,
  addServerToNetwork,
  movePlayerIfNeeded,
} from "../../src/DarkNet/controllers/NetworkTopology";
import {
  getPacketSnifferConfig,
  romanNumeralEncoder as romanNumeralEncoderFromServerGenerator,
  serverFactory,
} from "../../src/DarkNet/controllers/ServerGenerator";
import { isAuthenticated as isAuthenticatedFromAuth } from "../../src/DarkNet/effects/authentication";
import {
  addCacheToServer as addCacheToServerFromEffects,
  generateCacheFilename as generateCacheFilenameFromEffects,
  getRewardFromCache,
} from "../../src/DarkNet/effects/cacheFiles";
import {
  calculateStockPromotionAmount,
  getDarknetVolatilityMult as getDarknetVolatilityMultFromEffects,
  getDarkscapeNavigator,
  getHeartbleedDuration,
  getHeartbleedLogCaptureCount,
  getLabyrinthRadarRange,
  getLabyrinthReconDuration,
  getMigrationInductionDuration,
  getMultiplierFromCharisma,
  getServerMigrationChargeValue,
  getSetStasisLinkDuration,
  getStockPromotionSpeed,
  scaleDarknetVolatilityIncreases as scaleDarknetVolatilityIncreasesFromEffects,
} from "../../src/DarkNet/effects/effects";
import { getLabyrinthDetails, getLabyrinthServerNames } from "../../src/DarkNet/effects/labyrinth";
import {
  applyRamBlocks,
  getRamBlock as getRamBlockFromEffects,
  getRamBlockRemoved,
  getRamReallocationSpeed,
} from "../../src/DarkNet/effects/ramblock";
import { getDarkNetSave, loadDarkNet } from "../../src/DarkNet/effects/SaveLoad";
import { handleStormSeed } from "../../src/DarkNet/effects/webstorm";
import { romanNumeralEncoder } from "../../src/DarkNet/utils/romanNumeral";
import {
  DarknetEvents as DarknetEventsFromState,
  DarknetState as DarknetStateFromState,
  getServerState as getServerStateFromState,
  prestigeDarknetState as prestigeDarknetStateFromState,
  storeDarknetCycles as storeDarknetCyclesFromState,
  triggerNextUpdate as triggerNextUpdateFromState,
} from "../../src/DarkNet/models/DarknetState";
import {
  addStockPromotion,
  DarknetEvents,
  DarknetState,
  getDarknetVolatilityMult,
  getMigrationProgress,
  getNextMutationPromise,
  getServerState,
  getShowFullNetwork,
  hasUsedHeartbleed,
  isAuthenticated,
  isDarknetServerOffline,
  markHeartbleedUsed,
  prestigeDarknetState,
  scaleDarknetVolatilityIncreases,
  setMigrationProgress,
  setNetworkViewport,
  setOpenServer,
  setShowFullNetwork,
  setZoomIndex,
  storeDarknetCycles,
  triggerNextUpdate,
} from "../../src/DarkNet/models/DarknetStateStore";
import { getServerLogs, populateServerLogsWithNoise } from "../../src/DarkNet/models/packetSniffing";
import { LabyrinthSummary } from "../../src/DarkNet/ui/LabyrinthSummary";
import { NetworkDisplayWrapper } from "../../src/DarkNet/ui/NetworkDisplayWrapper";
import { drawOnCanvas } from "../../src/DarkNet/ui/networkCanvas";
import { ServerStatusBox } from "../../src/DarkNet/ui/ServerStatusBox";
import { hasDarknetAccess } from "../../src/DarkNet/utils/darknetAuthUtils";
import { addCacheToServer, generateCacheFilename } from "../../src/DarkNet/utils/darknetCacheUtils";
import {
  analyzeDarknetRelayBackbone,
  analyzeDarknetTopologyHealth,
  computeDarknetRelayAuthBonus,
  computeDarknetRelayCacheBonus,
  computeDarknetRelayHeartbleedBonus,
  computeDarknetRelayLabyrinthBonus,
  computeDarknetRelayMigrationBonus,
  computeDarknetRelayPhishingBonus,
  computeDarknetRelayRamReallocBonus,
  computeDarknetRelayStasisBonus,
  computeDarknetRelayStatus,
  computeDarknetRelayStockPromoBonus,
  computeDarknetRelayStormShield,
  computeDarknetSignalRelayBonus,
  findDarknetShortestPath,
  getAllMovableDarknetServers,
  getDarknetRelayBreakdownSnapshot,
  getDarknetRelayCoverageMap,
  getDarknetRelayOverlayState,
  hasDarknetBonusTime,
  planDarknetRelayChain,
  planDarknetRelayExpansion,
  planDarknetRelayHardening,
  planDarknetRelaySwap,
  recommendNextDarknetRelayAnchor,
} from "../../src/DarkNet/utils/darknetNetworkUtils";
import {
  analyzeDarknetRelayBackboneInGraph,
  buildDarknetRelayBreakdownInGraph,
  classifyDarknetRelayOverlayEdge,
  computeDarknetRelayAuthBonusInGraph,
  computeDarknetRelayHeartbleedBonusInGraph,
  computeDarknetRelayLabyrinthBonusInGraph,
  computeDarknetRelayMigrationBonusInGraph,
  computeDarknetRelayOverlayStateInGraph,
  computeDarknetRelayPhishingBonusInGraph,
  computeDarknetRelayRamReallocBonusInGraph,
  computeDarknetRelayStasisBonusInGraph,
  computeDarknetRelayStatusInGraph,
  computeDarknetRelayStockPromoBonusInGraph,
  computeDarknetRelayStormShieldInGraph,
  formatDarknetRelayAuthDetail,
  formatDarknetRelayHeartbleedDetail,
  formatDarknetRelayLabyrinthDetail,
  formatDarknetRelayMigrationDetail,
  formatDarknetRelayPhishingDetail,
  formatDarknetRelayRamReallocDetail,
  formatDarknetRelayStasisDetail,
  formatDarknetRelayStockPromoDetail,
  formatDarknetRelayStormShieldDetail,
  getDarknetRelayCoverageMapInGraph,
  hasAnyDarknetRelayGameplayFlagEnabled,
  planDarknetRelayChainInGraph,
  planDarknetRelayExpansionInGraph,
  planDarknetRelayHardeningInGraph,
  planDarknetRelaySwapInGraph,
  recommendNextDarknetRelayAnchorInGraph,
} from "../../src/DarkNet/utils/darknetPathfinding";
import { applyRamBlocksToDarknetServers, getRamBlock } from "../../src/DarkNet/utils/darknetRamBlockUtils";
import {
  getDarknetServer,
  getDarknetServerOrThrow,
  hasAdminDarknetNeighbor,
} from "../../src/DarkNet/utils/darknetServerUtils";
import { DarknetDev } from "../../src/DevMenu/ui/DarknetDev";
import { helpers } from "../../src/Netscript/NetscriptHelpers";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { NetscriptPorts } from "../../src/NetscriptPort";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { connectServers, DeleteServer, GetServer, loadAllServers, saveAllServers } from "../../src/Server/AllServers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Settings } from "../../src/Settings/Settings";
import { AutoExpandContext } from "../../src/ui/AutoExpand/AutoExpandContext";
import {
  fixDoImportIssue,
  getFirstDarknetServerAdjacentToDarkWeb,
  getMockedNetscriptContext,
  getWorkerScriptAndNS,
  initGameEnvironment,
  setupBasicTestingEnvironment,
} from "../jest/Utilities";

fixDoImportIssue();

function buildTestTheme() {
  return createTheme({
    colors: {
      hp: Settings.theme.hp,
      money: Settings.theme.money,
      hack: Settings.theme.hack,
      combat: Settings.theme.combat,
      cha: Settings.theme.cha,
      int: Settings.theme.int,
      rep: Settings.theme.rep,
      backgroundprimary: Settings.theme.backgroundprimary,
      backgroundsecondary: Settings.theme.backgroundsecondary,
      button: Settings.theme.button,
      successlight: Settings.theme.successlight,
      success: Settings.theme.success,
      successdark: Settings.theme.successdark,
      white: Settings.theme.white,
      black: Settings.theme.black,
      maplocation: Settings.theme.maplocation,
      disabled: Settings.theme.disabled,
      primary: Settings.theme.primary,
      secondary: Settings.theme.secondary,
      well: Settings.theme.well,
    },
    palette: {
      primary: {
        light: Settings.theme.primarylight,
        main: Settings.theme.primary,
        dark: Settings.theme.primarydark,
      },
      error: {
        light: Settings.theme.errorlight,
        main: Settings.theme.error,
        dark: Settings.theme.errordark,
      },
      warning: {
        light: Settings.theme.warninglight,
        main: Settings.theme.warning,
        dark: Settings.theme.warningdark,
      },
      info: {
        light: Settings.theme.infolight,
        main: Settings.theme.info,
        dark: Settings.theme.infodark,
      },
    },
  });
}

interface MockCanvas2D {
  clearRect: jest.Mock;
  beginPath: jest.Mock;
  moveTo: jest.Mock;
  lineTo: jest.Mock;
  stroke: jest.Mock;
  strokeStyle: string;
  strokeStyles: string[];
}

function createMockCanvasContext(): MockCanvas2D {
  const ctx: MockCanvas2D = {
    clearRect: jest.fn(),
    beginPath: jest.fn(),
    moveTo: jest.fn(),
    lineTo: jest.fn(),
    stroke: jest.fn(),
    strokeStyle: "",
    strokeStyles: [],
  };
  ctx.stroke.mockImplementation(() => {
    ctx.strokeStyles.push(ctx.strokeStyle);
  });
  return ctx;
}

function normalizePath(filePath: string): string {
  return path.resolve(filePath).replace(/\\/g, "/");
}

function collectSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectSourceFiles(fullPath));
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith(".d.ts")) {
      out.push(normalizePath(fullPath));
    }
  }
  return out;
}

interface EmittedImportInfo {
  specifiers: string[];
  bindingsByModule: Map<string, Set<string>>;
}

function collectRuntimeImportInfoFromEmittedJs(code: string, fileName: string): EmittedImportInfo {
  const sf = ts.createSourceFile(fileName, code, ts.ScriptTarget.ESNext, true, ts.ScriptKind.JS);
  const specifiers: string[] = [];
  const bindingsByModule = new Map<string, Set<string>>();
  const ensureBindings = (mod: string): Set<string> => {
    let set = bindingsByModule.get(mod);
    if (!set) {
      set = new Set<string>();
      bindingsByModule.set(mod, set);
    }
    return set;
  };
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const mod = node.moduleSpecifier.text;
      specifiers.push(mod);
      const bindings = ensureBindings(mod);
      const ic = node.importClause;
      if (ic?.name) {
        bindings.add(`default:${ic.name.text}`);
      }
      if (ic?.namedBindings) {
        if (ts.isNamedImports(ic.namedBindings)) {
          for (const el of ic.namedBindings.elements) {
            bindings.add(el.name.text);
          }
        } else if (ts.isNamespaceImport(ic.namedBindings)) {
          bindings.add(`*:${ic.namedBindings.name.text}`);
        }
      }
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      specifiers.push(node.moduleSpecifier.text);
    } else if (
      ts.isCallExpression(node) &&
      node.arguments.length === 1 &&
      ts.isStringLiteral(node.arguments[0]) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === "require"))
    ) {
      specifiers.push(node.arguments[0].text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return { specifiers, bindingsByModule };
}

interface FullRepoRuntimeGraphAnalysis {
  totalSrcFiles: number;
  darknetInternalSccs: string[][];
  dynamicImportsTouchingDarknet: Array<[string, string]>;
  requireCallsTouchingDarknet: Array<[string, string]>;
  fullRepoSccsTouchingDarknet: string[][];
  darknetFilesInFullRepoSccs: string[];
  extToDarknetEdgesInFullRepoSccs: string[];
}

interface StaticGraphAnalyzer {
  resolveRuntimeDeps: (filePath: string) => Set<string>;
  getTransitiveClosure: (startFile: string) => Set<string>;
  findElidedNonTypeImports: (files: readonly string[]) => string[];
  findNonTypeMarkedTypeExports: (files: readonly string[]) => string[];
  analyzeFullRepoRuntimeGraph: () => FullRepoRuntimeGraphAnalysis;
}

function createStaticGraphAnalyzer(rootDir: string, extraRootNames: readonly string[] = []): StaticGraphAnalyzer {
  const tsconfigPath = path.join(rootDir, "tsconfig.json");
  const configFile = ts.readConfigFile(tsconfigPath, (p) => ts.sys.readFile(p));
  if (configFile.error) {
    throw new Error(
      `Failed to read tsconfig.json: ${ts.flattenDiagnosticMessageText(configFile.error.messageText, "\n")}`,
    );
  }
  const parsedConfig = ts.parseJsonConfigFileContent(configFile.config, ts.sys, rootDir);
  const compilerOptions: ts.CompilerOptions = {
    ...parsedConfig.options,
    noEmit: false,
    sourceMap: false,
    declaration: false,
    declarationMap: false,
    module: ts.ModuleKind.Preserve,
  };
  const host = ts.createCompilerHost(compilerOptions, true);
  const rootNames = [...new Set([...parsedConfig.fileNames, ...extraRootNames])];
  const program = ts.createProgram({
    rootNames,
    options: compilerOptions,
    host,
  });
  const checker = program.getTypeChecker();

  const emittedInfoCache = new Map<string, EmittedImportInfo>();
  const getEmittedInfo = (filePath: string): EmittedImportInfo => {
    const normalized = normalizePath(filePath);
    const cached = emittedInfoCache.get(normalized);
    if (cached) {
      return cached;
    }
    const sf = program.getSourceFile(normalized) ?? program.getSourceFile(path.resolve(filePath));
    if (!sf) {
      const empty: EmittedImportInfo = { specifiers: [], bindingsByModule: new Map() };
      emittedInfoCache.set(normalized, empty);
      return empty;
    }
    let emittedCode = "";
    program.emit(
      sf,
      (outFileName, text) => {
        if (/\.(m?js|jsx)$/.test(outFileName)) {
          emittedCode = text;
        }
      },
      undefined,
      false,
    );
    const info = collectRuntimeImportInfoFromEmittedJs(emittedCode, `${normalized}.js`);
    emittedInfoCache.set(normalized, info);
    return info;
  };

  const depCache = new Map<string, Set<string>>();
  const resolveRuntimeDeps = (filePath: string): Set<string> => {
    const normalized = normalizePath(filePath);
    const cached = depCache.get(normalized);
    if (cached) {
      return cached;
    }
    const deps = new Set<string>();
    depCache.set(normalized, deps);

    for (const specifier of getEmittedInfo(normalized).specifiers) {
      const resolved = ts.resolveModuleName(specifier, normalized, compilerOptions, host).resolvedModule;
      if (!resolved || resolved.isExternalLibraryImport) {
        continue;
      }
      const target = normalizePath(resolved.resolvedFileName);
      if (target.endsWith(".d.ts")) {
        continue;
      }
      deps.add(target);
    }
    return deps;
  };

  const getTransitiveClosure = (startFile: string): Set<string> => {
    const start = normalizePath(startFile);
    const visited = new Set<string>();
    const stack: string[] = [start];
    while (stack.length > 0) {
      const current = stack.pop();
      if (current === undefined) {
        break;
      }
      for (const next of resolveRuntimeDeps(current)) {
        if (!visited.has(next)) {
          visited.add(next);
          stack.push(next);
        }
      }
    }
    return visited;
  };

  const findElidedNonTypeImports = (files: readonly string[]): string[] => {
    const findings: string[] = [];
    for (const file of files) {
      const normalized = normalizePath(file);
      const sf = program.getSourceFile(normalized) ?? program.getSourceFile(path.resolve(file));
      if (!sf) {
        continue;
      }
      const emittedInfo = getEmittedInfo(normalized);
      for (const stmt of sf.statements) {
        if (ts.isImportDeclaration(stmt) && ts.isStringLiteral(stmt.moduleSpecifier)) {
          const ic = stmt.importClause;
          if (!ic || ic.isTypeOnly) {
            continue;
          }
          const mod = stmt.moduleSpecifier.text;
          const emittedBindings = emittedInfo.bindingsByModule.get(mod) ?? new Set<string>();
          if (ic.name && !emittedBindings.has(`default:${ic.name.text}`)) {
            findings.push(`${path.relative(rootDir, normalized)} -> default ${ic.name.text} from ${mod}`);
          }
          if (ic.namedBindings) {
            if (ts.isNamespaceImport(ic.namedBindings)) {
              if (!emittedBindings.has(`*:${ic.namedBindings.name.text}`)) {
                findings.push(
                  `${path.relative(rootDir, normalized)} -> * as ${ic.namedBindings.name.text} from ${mod}`,
                );
              }
            } else {
              for (const el of ic.namedBindings.elements) {
                if (!el.isTypeOnly && !emittedBindings.has(el.name.text)) {
                  findings.push(`${path.relative(rootDir, normalized)} -> ${el.name.text} from ${mod}`);
                }
              }
            }
          }
        }
      }
    }
    return findings;
  };

  const findNonTypeMarkedTypeExports = (files: readonly string[]): string[] => {
    const findings: string[] = [];
    for (const file of files) {
      const normalized = normalizePath(file);
      const sf = program.getSourceFile(normalized) ?? program.getSourceFile(path.resolve(file));
      if (!sf) {
        continue;
      }
      for (const stmt of sf.statements) {
        if (
          ts.isExportDeclaration(stmt) &&
          !stmt.isTypeOnly &&
          stmt.exportClause &&
          ts.isNamedExports(stmt.exportClause)
        ) {
          for (const el of stmt.exportClause.elements) {
            if (el.isTypeOnly) {
              continue;
            }
            const sym = checker.getSymbolAtLocation(el.name);
            if (!sym) {
              continue;
            }
            const aliased = sym.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(sym) : sym;
            if (!(aliased.flags & ts.SymbolFlags.Value)) {
              findings.push(`${path.relative(rootDir, normalized)} -> export ${el.name.text}`);
            }
          }
        }
      }
    }
    return findings;
  };

  const analyzeFullRepoRuntimeGraph = (): FullRepoRuntimeGraphAnalysis => {
    const srcRoot = `${normalizePath(path.join(rootDir, "src"))}/`;
    const dnetRoot = `${normalizePath(path.join(rootDir, "src", "DarkNet"))}/`;
    const adj = new Map<string, Set<string>>();
    const nodes: string[] = [];
    const nodeSet = new Set<string>();
    const dynamicImportsTouchingDarknet: Array<[string, string]> = [];
    const requireCallsTouchingDarknet: Array<[string, string]> = [];

    const resolveSrcSpec = (fromFile: string, specifier: string): string | null => {
      const resolved = ts.resolveModuleName(specifier, fromFile, compilerOptions, host).resolvedModule;
      if (!resolved || resolved.isExternalLibraryImport) {
        return null;
      }
      const target = normalizePath(resolved.resolvedFileName);
      if (!target.startsWith(srcRoot) || target.endsWith(".d.ts")) {
        return null;
      }
      return target;
    };

    const hasRuntimeBinding = (node: ts.ImportDeclaration | ts.ExportDeclaration): boolean => {
      if (ts.isImportDeclaration(node)) {
        if (!node.importClause) {
          return true;
        }
        if (node.importClause.isTypeOnly) {
          return false;
        }
        const ids: ts.Identifier[] = [];
        if (node.importClause.name) {
          ids.push(node.importClause.name);
        }
        if (node.importClause.namedBindings) {
          if (ts.isNamespaceImport(node.importClause.namedBindings)) {
            return true;
          }
          for (const el of node.importClause.namedBindings.elements) {
            if (!el.isTypeOnly) {
              ids.push(el.name);
            }
          }
        }
        return ids.some((id) => {
          const sym = checker.getSymbolAtLocation(id);
          if (!sym) {
            return true;
          }
          const aliased = sym.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(sym) : sym;
          return Boolean(aliased.flags & (ts.SymbolFlags.Value | ts.SymbolFlags.ExportValue));
        });
      }
      if (node.isTypeOnly) {
        return false;
      }
      if (!node.exportClause || ts.isNamespaceExport(node.exportClause)) {
        return true;
      }
      return node.exportClause.elements.some((el) => {
        if (el.isTypeOnly) {
          return false;
        }
        const sym = checker.getSymbolAtLocation(el.name);
        if (!sym) {
          return true;
        }
        const aliased = sym.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(sym) : sym;
        return Boolean(aliased.flags & (ts.SymbolFlags.Value | ts.SymbolFlags.ExportValue));
      });
    };

    for (const sf of program.getSourceFiles()) {
      const f = normalizePath(sf.fileName);
      if (!f.startsWith(srcRoot) || f.endsWith(".d.ts")) {
        continue;
      }
      if (!nodeSet.has(f)) {
        nodeSet.add(f);
        nodes.push(f);
      }
      let out = adj.get(f);
      if (!out) {
        out = new Set<string>();
        adj.set(f, out);
      }
      const visit = (n: ts.Node): void => {
        if (
          (ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) &&
          n.moduleSpecifier &&
          ts.isStringLiteral(n.moduleSpecifier)
        ) {
          if (hasRuntimeBinding(n)) {
            const target = resolveSrcSpec(f, n.moduleSpecifier.text);
            if (target && target !== f) {
              out.add(target);
            }
          }
        } else if (ts.isCallExpression(n) && n.arguments.length > 0 && ts.isStringLiteral(n.arguments[0])) {
          if (n.expression.kind === ts.SyntaxKind.ImportKeyword) {
            const target = resolveSrcSpec(f, n.arguments[0].text);
            if (target) {
              out.add(target);
              if (f.startsWith(dnetRoot) || target.startsWith(dnetRoot)) {
                dynamicImportsTouchingDarknet.push([f.slice(srcRoot.length), target.slice(srcRoot.length)]);
              }
            }
          } else if (ts.isIdentifier(n.expression) && n.expression.text === "require") {
            const target = resolveSrcSpec(f, n.arguments[0].text);
            if (target) {
              out.add(target);
              if (f.startsWith(dnetRoot) || target.startsWith(dnetRoot)) {
                requireCallsTouchingDarknet.push([f.slice(srcRoot.length), target.slice(srcRoot.length)]);
              }
            }
          }
        }
        ts.forEachChild(n, visit);
      };
      visit(sf);
    }

    const dnetNodes = nodes.filter((f) => f.startsWith(dnetRoot));
    const darknetInternalSccs = findStronglyConnectedComponents(dnetNodes, adj).map((comp) =>
      comp.map((f) => f.slice(srcRoot.length)).sort(),
    );

    const fullRepoSccsTouchingDarknet = findStronglyConnectedComponents(nodes, adj)
      .map((comp) => comp.map((f) => f.slice(srcRoot.length)).sort())
      .filter((comp) => comp.some((f) => f.startsWith("DarkNet/")));

    const darknetFilesInFullRepoSccs = [
      ...new Set(fullRepoSccsTouchingDarknet.flatMap((comp) => comp.filter((f) => f.startsWith("DarkNet/")))),
    ].sort();

    const extToDarknetEdgesInFullRepoSccs: string[] = [];
    for (const comp of fullRepoSccsTouchingDarknet) {
      const compSet = new Set(comp);
      for (const relFrom of comp) {
        if (relFrom.startsWith("DarkNet/")) {
          continue;
        }
        for (const fullTo of adj.get(`${srcRoot}${relFrom}`) ?? []) {
          const relTo = fullTo.slice(srcRoot.length);
          if (relTo.startsWith("DarkNet/") && compSet.has(relTo)) {
            extToDarknetEdgesInFullRepoSccs.push(`${relFrom} -> ${relTo}`);
          }
        }
      }
    }
    extToDarknetEdgesInFullRepoSccs.sort();

    return {
      totalSrcFiles: nodes.length,
      darknetInternalSccs,
      dynamicImportsTouchingDarknet,
      requireCallsTouchingDarknet,
      fullRepoSccsTouchingDarknet,
      darknetFilesInFullRepoSccs,
      extToDarknetEdgesInFullRepoSccs,
    };
  };

  return {
    resolveRuntimeDeps,
    getTransitiveClosure,
    findElidedNonTypeImports,
    findNonTypeMarkedTypeExports,
    analyzeFullRepoRuntimeGraph,
  };
}

function findStronglyConnectedComponents(nodes: readonly string[], graph: Map<string, Set<string>>): string[][] {
  const nodeSet = new Set(nodes);
  let index = 0;
  const indices = new Map<string, number>();
  const lowlink = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const sccs: string[][] = [];

  const strongConnect = (v: string): void => {
    indices.set(v, index);
    lowlink.set(v, index);
    index += 1;
    stack.push(v);
    onStack.add(v);

    for (const w of graph.get(v) ?? []) {
      if (!nodeSet.has(w)) {
        continue;
      }
      if (!indices.has(w)) {
        strongConnect(w);
        lowlink.set(v, Math.min(lowlink.get(v) ?? 0, lowlink.get(w) ?? 0));
      } else if (onStack.has(w)) {
        lowlink.set(v, Math.min(lowlink.get(v) ?? 0, indices.get(w) ?? 0));
      }
    }

    if (lowlink.get(v) === indices.get(v)) {
      const component: string[] = [];
      let w = "";
      do {
        const popped = stack.pop();
        if (popped === undefined) {
          break;
        }
        w = popped;
        onStack.delete(w);
        component.push(w);
      } while (w !== v);

      if (component.length > 1 || (component.length === 1 && (graph.get(v)?.has(v) ?? false))) {
        sccs.push(component.sort());
      }
    }
  };

  for (const node of nodes) {
    if (!indices.has(node)) {
      strongConnect(node);
    }
  }
  return sccs;
}

describe("Darknet Convergence PR-D2 — Dangling-Neighbor Fixes (Sites #1-#5), Acyclic Facade & 0-SCC Proof", () => {
  let container: HTMLDivElement | null = null;
  let originalScrollToDescriptor: PropertyDescriptor | undefined;

  beforeAll(() => {
    initGameEnvironment();
    originalScrollToDescriptor = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTo");
  });

  beforeEach(() => {
    setupBasicTestingEnvironment();
    prestigeDarknetState(true);
    DarknetState.showFullNetwork = false;
    Player.sourceFiles.set(15, 1);
    getDarkscapeNavigator();
    Player.getHomeComputer().programs.push(CompletedProgramName.formulas);
    Player.mults.charisma = 1e10;
    Player.gainCharismaExp(1e100);
    Object.defineProperty(Element.prototype, "scrollTo", {
      value: jest.fn(),
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    if (container) {
      act(() => {
        if (container) {
          ReactDOM.unmountComponentAtNode(container);
        }
      });
      container.remove();
      container = null;
    }
    if (originalScrollToDescriptor) {
      Object.defineProperty(Element.prototype, "scrollTo", originalScrollToDescriptor);
    } else {
      Reflect.deleteProperty(Element.prototype, "scrollTo");
    }
    DarknetState.mutationLock?.();
    DarknetState.showFullNetwork = false;
    prestigeWorkerScripts();
    workerScripts.clear();
    cancelAllPendingSpawns();
    NetscriptPorts.clear();
    for (const labName of getLabyrinthServerNames()) {
      const labServer = GetServer(labName);
      if (labServer && !labServer.maxRam) {
        labServer.maxRam = 128;
      }
    }
    const darkwebServer = GetServer(SpecialServers.DarkWeb);
    if (darkwebServer) {
      darkwebServer.hasAdminRights = true;
      if (!darkwebServer.maxRam) {
        darkwebServer.maxRam = 16;
      }
    }
    if (GetServer(Player.currentServer) !== null) {
      clearDarknet();
    }
    prestigeDarknetState(true);
    DarknetFeatureFlags.resetDarknetFlags();
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  function renderInTheme(element: React.ReactElement): HTMLDivElement {
    const host = document.createElement("div");
    document.body.appendChild(host);
    container = host;
    const theme = buildTestTheme();
    act(() => {
      ReactDOM.render(React.createElement(ThemeProvider, { theme }, element), host);
    });
    return host;
  }

  describe("Site #1 — NetworkMovement.disconnectServer dangling-neighbor resilience", () => {
    test("disconnectServer(server, false) prunes duplicate/single dangling neighbors, disconnects movable peers, and preserves darkweb & lab", () => {
      const darkweb = getDarknetServerOrThrow(SpecialServers.DarkWeb);
      const lab = getLabyrinthDetails().lab;
      if (!lab) {
        throw new Error("Expected labyrinth server to exist");
      }
      const targetHost = getFirstDarknetServerAdjacentToDarkWeb();
      const target = getDarknetServerOrThrow(targetHost);
      const peer = getAllMovableDarknetServers().find((s) => s.hostname !== target.hostname);
      if (!peer) {
        throw new Error("Expected at least two movable darknet servers");
      }
      connectServers(target, peer);
      connectServers(target, lab);
      target.serversOnNetwork.push("ghost-dangling-node", "ghost-dangling-node");

      expect(() => disconnectServer(target, false)).not.toThrow();
      expect(target.serversOnNetwork).not.toContain("ghost-dangling-node");
      expect(target.serversOnNetwork).not.toContain(peer.hostname);
      expect(peer.serversOnNetwork).not.toContain(target.hostname);
      expect(target.serversOnNetwork).toContain(darkweb.hostname);
      expect(darkweb.serversOnNetwork).toContain(target.hostname);
      expect(target.serversOnNetwork).toContain(lab.hostname);
      expect(lab.serversOnNetwork).toContain(target.hostname);
    });

    test("disconnectServer(server, true) prunes dangling neighbors and disconnects all valid neighbors including darkweb and stasis-linked servers", () => {
      const darkweb = getDarknetServerOrThrow(SpecialServers.DarkWeb);
      const targetHost = getFirstDarknetServerAdjacentToDarkWeb();
      const target = getDarknetServerOrThrow(targetHost);
      target.hasStasisLink = true;
      target.serversOnNetwork.push("ghost-dangling-force");

      // Immutable server with force=false returns early without disconnecting
      expect(() => disconnectServer(target, false)).not.toThrow();
      expect(target.serversOnNetwork).toContain("ghost-dangling-force");

      // force=true disconnects everything and prunes dangling neighbor
      expect(() => disconnectServer(target, true)).not.toThrow();
      expect(target.serversOnNetwork).toStrictEqual([]);
      expect(darkweb.serversOnNetwork).not.toContain(target.hostname);
    });

    test("disconnectServer handles IP-referenced neighbors safely (protects labyrinth on force=false, prunes peer IP on force=true)", () => {
      const lab = getLabyrinthDetails().lab;
      if (!lab) {
        throw new Error("Expected labyrinth server to exist");
      }
      const movableServers = getAllMovableDarknetServers();
      expect(movableServers.length).toBeGreaterThanOrEqual(2);
      const target = movableServers[0];
      const peer = movableServers[1];

      // Connect bidirectionally, then simulate IP-based neighbor entries on target
      connectServers(target, lab);
      connectServers(target, peer);
      target.serversOnNetwork = [lab.ip, peer.ip];

      // force=false MUST keep labyrinth protected even when referenced by IP, while disconnecting peer
      expect(() => disconnectServer(target, false)).not.toThrow();
      expect(target.serversOnNetwork).toStrictEqual([lab.ip]);
      expect(lab.serversOnNetwork).toContain(target.hostname);
      expect(peer.serversOnNetwork).not.toContain(target.hostname);

      // force=true disconnects lab and leaves no stale IP entries behind
      expect(() => disconnectServer(target, true)).not.toThrow();
      expect(target.serversOnNetwork).toStrictEqual([]);
      expect(lab.serversOnNetwork).not.toContain(target.hostname);
    });
  });

  describe("Site #2 — packetSniffing.addPacketSnifferNoise dangling & non-darknet neighbor resilience", () => {
    test("falls back to logging own passcode when selected neighbor is dangling or non-Darknet, and preserves valid neighbor logging", () => {
      const sniffer = serverFactory(getPacketSnifferConfig, 1, 0, 0);
      const peerHost = getFirstDarknetServerAdjacentToDarkWeb();
      const peer = getDarknetServerOrThrow(peerHost);

      const randomSpy = jest.spyOn(Math, "random").mockReturnValue(0.5);
      try {
        // Dangling neighbor
        sniffer.serversOnNetwork = ["ghost-sniffer-neighbor"];
        getServerState(sniffer.hostname).lastLogTime = undefined;
        expect(() => populateServerLogsWithNoise(sniffer)).not.toThrow();
        const danglingLogs = getServerLogs(sniffer, 2, true);
        expect(danglingLogs.length).toBeGreaterThan(0);
        expect(danglingLogs[0].message).toStrictEqual(`Logging in with passcode: ${sniffer.password} ...`);

        // Non-Darknet neighbor ("home")
        sniffer.serversOnNetwork = [SpecialServers.Home];
        getServerState(sniffer.hostname).lastLogTime = undefined;
        expect(() => populateServerLogsWithNoise(sniffer)).not.toThrow();
        const homeLogs = getServerLogs(sniffer, 2, true);
        expect(homeLogs[0].message).toStrictEqual(`Logging in with passcode: ${sniffer.password} ...`);

        // Valid Darknet neighbor preserves exact behavior and RNG call count
        sniffer.serversOnNetwork = [peer.hostname];
        getServerState(sniffer.hostname).lastLogTime = undefined;
        randomSpy.mockClear();
        expect(() => populateServerLogsWithNoise(sniffer)).not.toThrow();
        const validLogs = getServerLogs(sniffer, 2, true);
        expect(validLogs[0].message).toStrictEqual(`Connecting to ${peer.hostname}:${peer.password} ...`);
        // 2 initial noise logs * (7 checks in getLogNoise + 2 in addPacketSnifferNoise) = 18 Math.random calls
        expect(randomSpy).toHaveBeenCalledTimes(18);
      } finally {
        randomSpy.mockRestore();
      }
    });
  });

  describe("Site #3 — networkCanvas.drawOnCanvas dangling neighbor & unrooted darkweb resilience", () => {
    test("drawOnCanvas skips dangling neighbors, handles darkweb.hasAdminRights = false (with home neighbor), and still draws valid edges", () => {
      const canvas = document.createElement("canvas");
      canvas.width = 1000;
      canvas.height = 1000;
      const mockCtx = createMockCanvasContext();
      jest.spyOn(canvas, "getContext").mockReturnValue(mockCtx as unknown as CanvasRenderingContext2D);

      const darkweb = getDarknetServerOrThrow(SpecialServers.DarkWeb);
      const depth0Host = getFirstDarknetServerAdjacentToDarkWeb();
      const depth0Server = getDarknetServerOrThrow(depth0Host);

      // Case A: unrooted depth-0 server with dangling neighbor first, then rooted darkweb
      depth0Server.hasAdminRights = false;
      depth0Server.serversOnNetwork = ["ghost-canvas-neighbor", SpecialServers.DarkWeb];
      expect(() => drawOnCanvas(canvas, 5, 10)).not.toThrow();
      expect(mockCtx.stroke).toHaveBeenCalled();
      expect(mockCtx.strokeStyles).toContain("green");

      // Case B: darkweb.hasAdminRights = false while darkweb.serversOnNetwork contains "home"
      mockCtx.stroke.mockClear();
      mockCtx.strokeStyles.length = 0;
      darkweb.hasAdminRights = false;
      depth0Server.hasAdminRights = true;
      expect(darkweb.serversOnNetwork).toContain(SpecialServers.Home);
      expect(() => drawOnCanvas(canvas, 5, 10)).not.toThrow();
      expect(mockCtx.stroke).toHaveBeenCalled();
      expect(mockCtx.strokeStyles).toContain("green");

      // Case C: isolated unrooted server with only dangling + non-darknet neighbors does not throw or draw
      for (const s of getAllMovableDarknetServers()) {
        s.hasAdminRights = false;
        s.serversOnNetwork = ["ghost-only", SpecialServers.Home];
      }
      mockCtx.stroke.mockClear();
      expect(() => drawOnCanvas(canvas, 5, 10)).not.toThrow();
      expect(mockCtx.stroke).not.toHaveBeenCalled();

      // Case D: IP-referenced labyrinth edge respects labDepth (must NOT draw when labDepth >= netDisplayDepth)
      const lab = getLabyrinthDetails().lab;
      if (!lab) {
        throw new Error("Expected labyrinth server to exist");
      }
      depth0Server.hasAdminRights = true;
      depth0Server.serversOnNetwork = [lab.ip];
      lab.serversOnNetwork = [depth0Server.hostname];
      mockCtx.stroke.mockClear();
      expect(() => drawOnCanvas(canvas, 5, 10)).not.toThrow();
      expect(mockCtx.stroke).not.toHaveBeenCalled();
    });
  });

  describe("Site #4 — NetworkDisplayWrapper & ServerStatusBox dangling neighbor, missing darkweb & state mutators", () => {
    test("NetworkDisplayWrapper renders cleanly with dangling neighbors (depth-0 & lab), persists non-zero viewport & zoom, and handles missing darkweb", () => {
      const mockCtx = createMockCanvasContext();
      jest
        .spyOn(HTMLCanvasElement.prototype, "getContext")
        .mockReturnValue(mockCtx as unknown as CanvasRenderingContext2D);

      const depth0Host = getFirstDarknetServerAdjacentToDarkWeb();
      const depth0Server = getDarknetServerOrThrow(depth0Host);
      depth0Server.hasAdminRights = false;
      depth0Server.serversOnNetwork = ["ghost-wrapper-neighbor", ...depth0Server.serversOnNetwork];

      const lab = getLabyrinthDetails().lab;
      if (lab) {
        lab.hasAdminRights = false;
        lab.serversOnNetwork = ["ghost-lab-neighbor", ...lab.serversOnNetwork];
      }

      const host = renderInTheme(React.createElement(NetworkDisplayWrapper));
      expect(host.textContent).toContain("Dark Net");

      // Give the scrollable viewport non-zero geometry so ZoomIn / ZoomOut exercise setNetworkViewport with non-zero coords
      const dragTarget = host.querySelector("#draggableBackgroundTarget");
      const scrollWrapper = dragTarget?.parentElement;
      expect(scrollWrapper).not.toBeNull();
      if (scrollWrapper) {
        Object.defineProperty(scrollWrapper, "clientWidth", { value: 800, configurable: true });
        Object.defineProperty(scrollWrapper, "clientHeight", { value: 600, configurable: true });
        scrollWrapper.scrollTop = 200;
        scrollWrapper.scrollLeft = 300;
      }

      // Clicking ZoomIn & ZoomOut updates zoomIndex and non-zero viewport scroll via DarknetStateStore mutators
      const zoomButtons = host.querySelectorAll("button");
      const zoomBefore = DarknetState.zoomIndex;
      const zoomInButton = Array.from(zoomButtons).find((btn) => btn.querySelector('[data-testid="ZoomInIcon"]'));
      const zoomOutButton = Array.from(zoomButtons).find((btn) => btn.querySelector('[data-testid="ZoomOutIcon"]'));
      expect(zoomInButton).toBeDefined();
      expect(zoomOutButton).toBeDefined();
      if (zoomInButton && zoomOutButton) {
        act(() => {
          zoomInButton.click();
        });
        expect(DarknetState.zoomIndex).toStrictEqual(zoomBefore + 1);
        expect(DarknetState.netViewTopScroll).toBeGreaterThan(200);
        expect(DarknetState.netViewLeftScroll).toBeGreaterThan(300);

        act(() => {
          zoomOutButton.click();
        });
        expect(DarknetState.zoomIndex).toStrictEqual(zoomBefore);
      }

      // Unmount before testing missing darkweb
      if (container) {
        act(() => {
          if (container) {
            ReactDOM.unmountComponentAtNode(container);
          }
        });
        container.remove();
        container = null;
      }

      DeleteServer(SpecialServers.DarkWeb);
      expect(getDarknetServer(SpecialServers.DarkWeb)).toBeNull();
      expect(() => renderInTheme(React.createElement(NetworkDisplayWrapper))).not.toThrow();
    });

    test("ServerStatusBox updates DarknetState.openServer on open, close, and unmount while open", () => {
      const depth0Host = getFirstDarknetServerAdjacentToDarkWeb();
      const depth0Server = getDarknetServerOrThrow(depth0Host);
      expect(DarknetState.openServer).toBeNull();

      const host = renderInTheme(
        React.createElement(ServerStatusBox, {
          server: depth0Server,
          enableAuth: true,
          classes: {},
        }),
      );
      const button = host.querySelector("button");
      expect(button).not.toBeNull();
      if (button) {
        act(() => {
          button.click();
        });
      }
      expect(DarknetState.openServer).toBe(depth0Server);

      // Closing the modal via Escape triggers handleClose -> setOpenServer(null)
      const modalRoot = document.body.querySelector('[role="presentation"]');
      expect(modalRoot).not.toBeNull();
      if (modalRoot) {
        act(() => {
          modalRoot.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        });
      }
      expect(DarknetState.openServer).toBeNull();

      // Re-open, then unmount without closing -> unmount cleanup MUST clear DarknetState.openServer
      if (button) {
        act(() => {
          button.click();
        });
      }
      expect(DarknetState.openServer).toBe(depth0Server);
      act(() => {
        ReactDOM.unmountComponentAtNode(host);
      });
      host.remove();
      container = null;
      expect(DarknetState.openServer).toBeNull();
    });
  });

  describe("Site #5 — LabyrinthSummary deleted script server resilience", () => {
    test("LabyrinthSummary renders cleanly when a script in DarknetState.labLocations runs on a deleted server and preserves valid connected/unconnected items", () => {
      const labDetails = getLabyrinthDetails();
      expect(labDetails.manual).toStrictEqual(true);
      const lab = labDetails.lab;
      if (!lab) {
        throw new Error("Expected labyrinth server to exist");
      }

      const movableServers = getAllMovableDarknetServers();
      expect(movableServers.length).toBeGreaterThanOrEqual(2);
      const deletedServerHost = movableServers[0].hostname;
      const connectedServer = movableServers[1];
      connectServers(connectedServer, lab);

      const { ws: deletedWs } = getWorkerScriptAndNS(deletedServerHost);
      const { ws: connectedWs } = getWorkerScriptAndNS(connectedServer.hostname);
      workerScripts.set(deletedWs.pid, deletedWs);
      workerScripts.set(connectedWs.pid, connectedWs);
      DarknetState.labLocations[deletedWs.pid] = [1, 1];
      DarknetState.labLocations[connectedWs.pid] = [1, 1];

      try {
        DeleteServer(deletedServerHost);
        expect(GetServer(deletedServerHost)).toBeNull();

        const rendered = renderInTheme(React.createElement(LabyrinthSummary, { isAuthenticating: false }));
        expect(rendered.textContent).toContain("Current Coordinates:");

        // Open the perspective Select menu and verify deleted server is disabled with "(Not connected to lab)"
        // while connected server is enabled with its script filename.
        const selectTrigger = rendered.querySelector('[role="combobox"]');
        expect(selectTrigger).not.toBeNull();
        if (selectTrigger) {
          act(() => {
            selectTrigger.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
          });
          const options = Array.from(document.body.querySelectorAll('li[role="option"]'));
          const deletedItem = options.find((el) => el.textContent?.includes(`PID ${deletedWs.pid}:`));
          const connectedItem = options.find((el) => el.textContent?.includes(`PID ${connectedWs.pid}:`));
          expect(deletedItem?.textContent).toContain("(Not connected to lab)");
          expect(deletedItem?.getAttribute("aria-disabled")).toStrictEqual("true");
          expect(connectedItem?.textContent).toContain(connectedWs.scriptRef.filename);
          expect(connectedItem?.getAttribute("aria-disabled")).not.toStrictEqual("true");
        }
      } finally {
        workerScripts.delete(deletedWs.pid);
        workerScripts.delete(connectedWs.pid);
      }
    });

    test("LabyrinthSummary renders cleanly on a non-manual labyrinth when the only script runs on a deleted server", () => {
      Player.augmentations.push(
        new PlayerOwnedAugmentation(AugmentationName.TheBrokenWings),
        new PlayerOwnedAugmentation(AugmentationName.TheBoots),
      );
      clearDarknet();
      populateDarknet();
      const labDetails = getLabyrinthDetails();
      expect(labDetails.manual).toStrictEqual(false);
      expect(labDetails.name).toStrictEqual(SpecialServers.MercilessLab);

      const movableServers = getAllMovableDarknetServers();
      expect(movableServers.length).toBeGreaterThanOrEqual(1);
      const deletedHost = movableServers[0].hostname;
      const { ws: deletedWs } = getWorkerScriptAndNS(deletedHost);
      workerScripts.set(deletedWs.pid, deletedWs);
      DarknetState.labLocations[deletedWs.pid] = [1, 1];

      try {
        DeleteServer(deletedHost);
        expect(GetServer(deletedHost)).toBeNull();
        const rendered = renderInTheme(React.createElement(LabyrinthSummary, { isAuthenticating: false }));
        expect(rendered.textContent).toContain("Current Coordinates:");
        expect(rendered.textContent).toContain(`PID ${deletedWs.pid}: ${deletedHost} - (Not connected to lab)`);
      } finally {
        workerScripts.delete(deletedWs.pid);
      }
    });
  });

  describe("Shared helpers, state mutators, downward re-exports & Layer-4 facade parity", () => {
    test("hasAdminDarknetNeighbor safely handles empty, dangling, non-darknet, unrooted, and rooted neighbors", () => {
      const darkweb = getDarknetServerOrThrow(SpecialServers.DarkWeb);
      const targetHost = getFirstDarknetServerAdjacentToDarkWeb();
      const target = getDarknetServerOrThrow(targetHost);
      const peer = getAllMovableDarknetServers().find((s) => s.hostname !== target.hostname);
      if (!peer) {
        throw new Error("Expected peer darknet server");
      }

      target.serversOnNetwork = [];
      expect(hasAdminDarknetNeighbor(target)).toStrictEqual(false);

      target.serversOnNetwork = ["ghost-missing", SpecialServers.Home];
      expect(hasAdminDarknetNeighbor(target)).toStrictEqual(false);

      peer.hasAdminRights = false;
      target.serversOnNetwork = ["ghost-missing", SpecialServers.Home, peer.hostname];
      expect(hasAdminDarknetNeighbor(target)).toStrictEqual(false);

      darkweb.hasAdminRights = true;
      target.serversOnNetwork = ["ghost-missing", SpecialServers.Home, darkweb.hostname];
      expect(hasAdminDarknetNeighbor(target)).toStrictEqual(true);
    });

    test("DarknetStateStore mutators and getters operate cleanly with event emission and prototype safety", async () => {
      const darkweb = getDarknetServerOrThrow(SpecialServers.DarkWeb);
      const targetHost = getFirstDarknetServerAdjacentToDarkWeb();
      const target = getDarknetServerOrThrow(targetHost);

      // Offline server check
      expect(isDarknetServerOffline("offline-test-host")).toStrictEqual(false);
      DarknetState.offlineServers.add("offline-test-host");
      expect(isDarknetServerOffline("offline-test-host")).toStrictEqual(true);

      // Heartbleed tracking
      expect(hasUsedHeartbleed()).toStrictEqual(false);
      markHeartbleedUsed();
      expect(hasUsedHeartbleed()).toStrictEqual(true);

      // Next mutation promise resolves when triggerNextUpdate is called
      const pending = getNextMutationPromise();
      let resolved = false;
      const waiter = pending.then(() => {
        resolved = true;
      });
      triggerNextUpdate();
      await waiter;
      expect(resolved).toStrictEqual(true);
      expect(getNextMutationPromise()).not.toBe(pending);

      // Migration progress
      expect(getMigrationProgress(target.hostname)).toStrictEqual(0);
      setMigrationProgress(target.hostname, 0.45);
      expect(getMigrationProgress(target.hostname)).toStrictEqual(0.45);

      // Stock promotions + volatility multiplier + prototype key safety + NaN/negative resilience
      addStockPromotion("ECP", 250);
      addStockPromotion("ECP", 250);
      expect(DarknetState.stockPromotions["ECP"]).toStrictEqual(500);
      expect(getDarknetVolatilityMult("ECP")).toBeGreaterThan(1);
      addStockPromotion("ECP", Number.NaN);
      expect(DarknetState.stockPromotions["ECP"]).toStrictEqual(500);
      addStockPromotion("ECP", Number.POSITIVE_INFINITY);
      expect(DarknetState.stockPromotions["ECP"]).toStrictEqual(500);
      addStockPromotion("ECP", Number.NEGATIVE_INFINITY);
      expect(DarknetState.stockPromotions["ECP"]).toStrictEqual(500);
      addStockPromotion("ECP", 0);
      expect(DarknetState.stockPromotions["ECP"]).toStrictEqual(500);
      addStockPromotion("ECP", -100);
      expect(DarknetState.stockPromotions["ECP"]).toStrictEqual(500);
      addStockPromotion("__proto__", 100);
      expect(Object.getPrototypeOf(DarknetState.stockPromotions)).toBe(Object.prototype);
      expect(getDarknetVolatilityMult("toString")).toStrictEqual(1);
      scaleDarknetVolatilityIncreases(Number.NaN);
      expect(DarknetState.stockPromotions["ECP"]).toStrictEqual(500);
      scaleDarknetVolatilityIncreases(Number.POSITIVE_INFINITY);
      expect(DarknetState.stockPromotions["ECP"]).toStrictEqual(500);
      scaleDarknetVolatilityIncreases(-0.5);
      expect(DarknetState.stockPromotions["ECP"]).toStrictEqual(500);
      scaleDarknetVolatilityIncreases(0.5);
      expect(DarknetState.stockPromotions["ECP"]).toStrictEqual(250);
      expect(Object.getPrototypeOf(DarknetState.stockPromotions)).toBe(Object.prototype);

      // Corrupted negative promotion recovers cleanly on subsequent positive promotion
      DarknetState.stockPromotions["ECP"] = -1e6;
      expect(getDarknetVolatilityMult("ECP")).toStrictEqual(1);
      addStockPromotion("ECP", 250);
      expect(DarknetState.stockPromotions["ECP"]).toStrictEqual(250);
      expect(getDarknetVolatilityMult("ECP")).toBeGreaterThan(1);

      // Show full network emits DarknetEvents
      const listener = jest.fn();
      const unsub = DarknetEvents.subscribe(listener);
      try {
        expect(getShowFullNetwork()).toStrictEqual(false);
        setShowFullNetwork(true);
        expect(getShowFullNetwork()).toStrictEqual(true);
        expect(listener).toHaveBeenCalledTimes(1);
        setShowFullNetwork(false);
        expect(getShowFullNetwork()).toStrictEqual(false);
        expect(listener).toHaveBeenCalledTimes(2);
      } finally {
        unsub();
      }

      // Open server, viewport & zoom mutators
      setOpenServer(target);
      expect(DarknetState.openServer).toBe(target);
      setOpenServer(null);
      expect(DarknetState.openServer).toBeNull();
      setNetworkViewport(120, 340);
      expect(DarknetState.netViewTopScroll).toStrictEqual(120);
      expect(DarknetState.netViewLeftScroll).toStrictEqual(340);
      setZoomIndex(4);
      expect(DarknetState.zoomIndex).toStrictEqual(4);

      // isAuthenticated behavior
      target.hasAdminRights = false;
      expect(isAuthenticated(target, 99)).toStrictEqual(false);
      target.hasAdminRights = true;
      expect(isAuthenticated(target, 99)).toStrictEqual(false);
      getServerState(target.hostname).authenticatedPIDs.push(99);
      expect(isAuthenticated(target, 99)).toStrictEqual(true);
      expect(isAuthenticated(darkweb, 12345)).toStrictEqual(true);

      // hasDarknetBonusTime in darknetNetworkUtils
      DarknetState.storedCycles = 0;
      expect(hasDarknetBonusTime()).toStrictEqual(false);
      DarknetState.storedCycles = 1e6;
      expect(hasDarknetBonusTime()).toStrictEqual(true);
    });

    test("applyRamBlocksToDarknetServers applies blockedRam to non-stationary darknet servers including stasis-linked servers", () => {
      const darkweb = getDarknetServerOrThrow(SpecialServers.DarkWeb);
      const movableServers = getAllMovableDarknetServers();
      expect(movableServers.length).toBeGreaterThanOrEqual(2);
      const movable = movableServers[0];
      const stasis = movableServers[1];

      darkweb.blockedRam = 4;
      darkweb.updateRamUsed(0);
      movable.blockedRam = 8;
      movable.updateRamUsed(0);
      stasis.hasStasisLink = true;
      stasis.blockedRam = 8;
      stasis.updateRamUsed(0);

      applyRamBlocksToDarknetServers([darkweb, movable, stasis]);
      expect(darkweb.ramUsed).toStrictEqual(0);
      expect(movable.ramUsed).toStrictEqual(8);
      expect(stasis.ramUsed).toStrictEqual(8);

      movable.updateRamUsed(0);
      stasis.updateRamUsed(0);
      applyRamBlocks();
      expect(movable.ramUsed).toStrictEqual(8);
      expect(stasis.ramUsed).toStrictEqual(8);
    });

    test("downward re-exports and Layer-4 public facades preserve exact symbol identity", () => {
      // DarknetState.ts downward re-exports
      expect(DarknetEventsFromState).toBe(DarknetEvents);
      expect(DarknetStateFromState).toBe(DarknetState);
      expect(getServerStateFromState).toBe(getServerState);
      expect(prestigeDarknetStateFromState).toBe(prestigeDarknetState);
      expect(storeDarknetCyclesFromState).toBe(storeDarknetCycles);
      expect(triggerNextUpdateFromState).toBe(triggerNextUpdate);

      // Effects & controllers downward re-exports
      expect(romanNumeralEncoderFromServerGenerator).toBe(romanNumeralEncoder);
      expect(romanNumeralEncoder(0)).toStrictEqual("nulla");
      expect(romanNumeralEncoder(1994)).toStrictEqual("MCMXCIV");
      expect(getRamBlockFromEffects).toBe(getRamBlock);
      expect(generateCacheFilenameFromEffects).toBe(generateCacheFilename);
      expect(addCacheToServerFromEffects).toBe(addCacheToServer);
      expect(getDarknetVolatilityMultFromEffects).toBe(getDarknetVolatilityMult);
      expect(scaleDarknetVolatilityIncreasesFromEffects).toBe(scaleDarknetVolatilityIncreases);
      expect(isAuthenticatedFromAuth).toBe(isAuthenticated);
      expect(addGuaranteedConnectionFromMovement).toBe(addGuaranteedConnection);
      expect(addRandomConnectionsFromGenerator).toBe(addRandomConnections);
      expect(addServerToNetworkFromGenerator).toBe(addServerToNetwork);
      expect(movePlayerIfNeededFromGenerator).toBe(movePlayerIfNeeded);

      // Layer-4 DarknetStateApi parity
      expect(DarknetStateApi.isDarknetServerOffline).toBe(isDarknetServerOffline);
      expect(DarknetStateApi.getDarknetVolatilityMult).toBe(getDarknetVolatilityMult);
      expect(DarknetStateApi.scaleDarknetVolatilityIncreases).toBe(scaleDarknetVolatilityIncreases);
      expect(DarknetStateApi.getShowFullNetwork).toBe(getShowFullNetwork);
      expect(DarknetStateApi.setShowFullNetwork).toBe(setShowFullNetwork);
      expect(DarknetStateApi.isDarknetFlagEnabled).toBe(DarknetFeatureFlags.isDarknetFlagEnabled);
      expect(DarknetStateApi.DARKNET_FLAG_DEFAULTS).toBe(DarknetFeatureFlags.DARKNET_FLAG_DEFAULTS);

      // Layer-4 DarknetEngineApi parity
      expect(DarknetEngineApi.getDarkNetSave).toBe(getDarkNetSave);
      expect(DarknetEngineApi.loadDarkNet).toBe(loadDarkNet);
      expect(DarknetEngineApi.prestigeDarknetState).toBe(prestigeDarknetState);
      expect(DarknetEngineApi.storeDarknetCycles).toBe(storeDarknetCycles);
      expect(DarknetEngineApi.processDarknet).toBe(processDarknet);
      expect(DarknetEngineApi.populateDarknet).toBe(populateDarknet);
      expect(DarknetEngineApi.getDarkscapeNavigator).toBe(getDarkscapeNavigator);
      expect(DarknetEngineApi.getMultiplierFromCharisma).toBe(getMultiplierFromCharisma);
      expect(DarknetEngineApi.getRewardFromCache).toBe(getRewardFromCache);
      expect(DarknetEngineApi.handleStormSeed).toBe(handleStormSeed);
      expect(DarknetEngineApi.hasDarknetAccess).toBe(hasDarknetAccess);
      expect(DarknetEngineApi.hasUsedHeartbleed).toBe(hasUsedHeartbleed);
      expect(DarknetEngineApi.getAllMovableDarknetServers).toBe(getAllMovableDarknetServers);
      expect(DarknetEngineApi.findDarknetShortestPath).toBe(findDarknetShortestPath);
      expect(DarknetEngineApi.analyzeDarknetTopologyHealth).toBe(analyzeDarknetTopologyHealth);
      expect(DarknetEngineApi.computeDarknetRelayCacheBonus).toBe(computeDarknetRelayCacheBonus);
      expect(DarknetEngineApi.computeDarknetRelayPhishingBonus).toBe(computeDarknetRelayPhishingBonus);
      expect(DarknetEngineApi.computeDarknetRelayPhishingBonusInGraph).toBe(computeDarknetRelayPhishingBonusInGraph);
      expect(DarknetEngineApi.formatDarknetRelayPhishingDetail).toBe(formatDarknetRelayPhishingDetail);
      expect(DarknetEngineApi.computeDarknetRelayRamReallocBonus).toBe(computeDarknetRelayRamReallocBonus);
      expect(DarknetEngineApi.computeDarknetRelayRamReallocBonusInGraph).toBe(
        computeDarknetRelayRamReallocBonusInGraph,
      );
      expect(DarknetEngineApi.formatDarknetRelayRamReallocDetail).toBe(formatDarknetRelayRamReallocDetail);
      expect(DarknetEngineApi.computeDarknetRelayMigrationBonus).toBe(computeDarknetRelayMigrationBonus);
      expect(DarknetEngineApi.computeDarknetRelayMigrationBonusInGraph).toBe(computeDarknetRelayMigrationBonusInGraph);
      expect(DarknetEngineApi.formatDarknetRelayMigrationDetail).toBe(formatDarknetRelayMigrationDetail);
      expect(DarknetEngineApi.getMigrationInductionDuration).toBe(getMigrationInductionDuration);
      expect(DarknetEngineApi.computeDarknetRelayStockPromoBonus).toBe(computeDarknetRelayStockPromoBonus);
      expect(DarknetEngineApi.computeDarknetRelayStockPromoBonusInGraph).toBe(
        computeDarknetRelayStockPromoBonusInGraph,
      );
      expect(DarknetEngineApi.formatDarknetRelayStockPromoDetail).toBe(formatDarknetRelayStockPromoDetail);
      expect(DarknetEngineApi.getStockPromotionSpeed).toBe(getStockPromotionSpeed);
      expect(DarknetEngineApi.calculateStockPromotionAmount).toBe(calculateStockPromotionAmount);
      expect(DarknetEngineApi.computeDarknetRelayStasisBonus).toBe(computeDarknetRelayStasisBonus);
      expect(DarknetEngineApi.computeDarknetRelayStasisBonusInGraph).toBe(computeDarknetRelayStasisBonusInGraph);
      expect(DarknetEngineApi.formatDarknetRelayStasisDetail).toBe(formatDarknetRelayStasisDetail);
      expect(DarknetEngineApi.getSetStasisLinkDuration).toBe(getSetStasisLinkDuration);
      expect(DarknetEngineApi.computeDarknetRelayHeartbleedBonus).toBe(computeDarknetRelayHeartbleedBonus);
      expect(DarknetEngineApi.computeDarknetRelayHeartbleedBonusInGraph).toBe(
        computeDarknetRelayHeartbleedBonusInGraph,
      );
      expect(DarknetEngineApi.formatDarknetRelayHeartbleedDetail).toBe(formatDarknetRelayHeartbleedDetail);
      expect(DarknetEngineApi.getHeartbleedDuration).toBe(getHeartbleedDuration);
      expect(DarknetEngineApi.getHeartbleedLogCaptureCount).toBe(getHeartbleedLogCaptureCount);
      expect(DarknetEngineApi.computeDarknetRelayStormShield).toBe(computeDarknetRelayStormShield);
      expect(DarknetEngineApi.computeDarknetRelayStormShieldInGraph).toBe(computeDarknetRelayStormShieldInGraph);
      expect(DarknetEngineApi.formatDarknetRelayStormShieldDetail).toBe(formatDarknetRelayStormShieldDetail);
      expect(DarknetEngineApi.computeDarknetRelayLabyrinthBonus).toBe(computeDarknetRelayLabyrinthBonus);
      expect(DarknetEngineApi.computeDarknetRelayLabyrinthBonusInGraph).toBe(computeDarknetRelayLabyrinthBonusInGraph);
      expect(DarknetEngineApi.formatDarknetRelayLabyrinthDetail).toBe(formatDarknetRelayLabyrinthDetail);
      expect(DarknetEngineApi.computeDarknetRelayAuthBonus).toBe(computeDarknetRelayAuthBonus);
      expect(DarknetEngineApi.computeDarknetRelayAuthBonusInGraph).toBe(computeDarknetRelayAuthBonusInGraph);
      expect(DarknetEngineApi.formatDarknetRelayAuthDetail).toBe(formatDarknetRelayAuthDetail);
      expect(DarknetEngineApi.getLabyrinthReconDuration).toBe(getLabyrinthReconDuration);
      expect(DarknetEngineApi.getLabyrinthRadarRange).toBe(getLabyrinthRadarRange);
      expect(DarknetEngineApi.computeDarknetRelayStatus).toBe(computeDarknetRelayStatus);
      expect(DarknetEngineApi.computeDarknetRelayStatusInGraph).toBe(computeDarknetRelayStatusInGraph);
      expect(DarknetEngineApi.recommendNextDarknetRelayAnchor).toBe(recommendNextDarknetRelayAnchor);
      expect(DarknetEngineApi.recommendNextDarknetRelayAnchorInGraph).toBe(recommendNextDarknetRelayAnchorInGraph);
      expect(DarknetEngineApi.analyzeDarknetRelayBackbone).toBe(analyzeDarknetRelayBackbone);
      expect(DarknetEngineApi.analyzeDarknetRelayBackboneInGraph).toBe(analyzeDarknetRelayBackboneInGraph);
      expect(DarknetEngineApi.planDarknetRelayChain).toBe(planDarknetRelayChain);
      expect(DarknetEngineApi.planDarknetRelayChainInGraph).toBe(planDarknetRelayChainInGraph);
      expect(DarknetEngineApi.planDarknetRelaySwap).toBe(planDarknetRelaySwap);
      expect(DarknetEngineApi.planDarknetRelaySwapInGraph).toBe(planDarknetRelaySwapInGraph);
      expect(DarknetEngineApi.getDarknetRelayCoverageMap).toBe(getDarknetRelayCoverageMap);
      expect(DarknetEngineApi.getDarknetRelayCoverageMapInGraph).toBe(getDarknetRelayCoverageMapInGraph);
      expect(DarknetEngineApi.planDarknetRelayExpansion).toBe(planDarknetRelayExpansion);
      expect(DarknetEngineApi.planDarknetRelayExpansionInGraph).toBe(planDarknetRelayExpansionInGraph);
      expect(DarknetEngineApi.planDarknetRelayHardening).toBe(planDarknetRelayHardening);
      expect(DarknetEngineApi.planDarknetRelayHardeningInGraph).toBe(planDarknetRelayHardeningInGraph);
      expect(DarknetEngineApi.getDarknetRelayBreakdownSnapshot).toBe(getDarknetRelayBreakdownSnapshot);
      expect(DarknetEngineApi.buildDarknetRelayBreakdownInGraph).toBe(buildDarknetRelayBreakdownInGraph);
      expect(DarknetEngineApi.hasAnyDarknetRelayGameplayFlagEnabled).toBe(hasAnyDarknetRelayGameplayFlagEnabled);
      expect(DarknetEngineApi.getDarknetRelayOverlayState).toBe(getDarknetRelayOverlayState);
      expect(DarknetEngineApi.computeDarknetRelayOverlayStateInGraph).toBe(computeDarknetRelayOverlayStateInGraph);
      expect(DarknetEngineApi.classifyDarknetRelayOverlayEdge).toBe(classifyDarknetRelayOverlayEdge);
      expect(DarknetEngineApi.getRamReallocationSpeed).toBe(getRamReallocationSpeed);
      expect(DarknetEngineApi.computeDarknetSignalRelayBonus).toBe(computeDarknetSignalRelayBonus);

      // Layer-4 DarknetNetscriptApi parity
      expect(DarknetNetscriptApi.isAuthenticated).toBe(isAuthenticated);
      expect(DarknetNetscriptApi.markHeartbleedUsed).toBe(markHeartbleedUsed);
      expect(DarknetNetscriptApi.getMigrationProgress).toBe(getMigrationProgress);
      expect(DarknetNetscriptApi.getServerMigrationChargeValue).toBe(getServerMigrationChargeValue);
      expect(DarknetNetscriptApi.getRamBlockRemoved).toBe(getRamBlockRemoved);
      expect(DarknetNetscriptApi.getRamReallocationSpeed).toBe(getRamReallocationSpeed);
      expect(DarknetNetscriptApi.addStockPromotion).toBe(addStockPromotion);
      expect(DarknetNetscriptApi.getNextMutationPromise).toBe(getNextMutationPromise);
      expect(DarknetNetscriptApi.getDarknetServer).toBe(getDarknetServer);
      expect(DarknetNetscriptApi.findDarknetShortestPath).toBe(findDarknetShortestPath);
      expect(DarknetNetscriptApi.analyzeDarknetTopologyHealth).toBe(analyzeDarknetTopologyHealth);
      expect(DarknetNetscriptApi.computeDarknetRelayCacheBonus).toBe(computeDarknetRelayCacheBonus);
      expect(DarknetNetscriptApi.computeDarknetRelayPhishingBonus).toBe(computeDarknetRelayPhishingBonus);
      expect(DarknetNetscriptApi.computeDarknetRelayPhishingBonusInGraph).toBe(computeDarknetRelayPhishingBonusInGraph);
      expect(DarknetNetscriptApi.formatDarknetRelayPhishingDetail).toBe(formatDarknetRelayPhishingDetail);
      expect(DarknetNetscriptApi.computeDarknetRelayRamReallocBonus).toBe(computeDarknetRelayRamReallocBonus);
      expect(DarknetNetscriptApi.computeDarknetRelayRamReallocBonusInGraph).toBe(
        computeDarknetRelayRamReallocBonusInGraph,
      );
      expect(DarknetNetscriptApi.formatDarknetRelayRamReallocDetail).toBe(formatDarknetRelayRamReallocDetail);
      expect(DarknetNetscriptApi.computeDarknetRelayMigrationBonus).toBe(computeDarknetRelayMigrationBonus);
      expect(DarknetNetscriptApi.computeDarknetRelayMigrationBonusInGraph).toBe(
        computeDarknetRelayMigrationBonusInGraph,
      );
      expect(DarknetNetscriptApi.formatDarknetRelayMigrationDetail).toBe(formatDarknetRelayMigrationDetail);
      expect(DarknetNetscriptApi.getMigrationInductionDuration).toBe(getMigrationInductionDuration);
      expect(DarknetNetscriptApi.computeDarknetRelayStockPromoBonus).toBe(computeDarknetRelayStockPromoBonus);
      expect(DarknetNetscriptApi.computeDarknetRelayStockPromoBonusInGraph).toBe(
        computeDarknetRelayStockPromoBonusInGraph,
      );
      expect(DarknetNetscriptApi.formatDarknetRelayStockPromoDetail).toBe(formatDarknetRelayStockPromoDetail);
      expect(DarknetNetscriptApi.getStockPromotionSpeed).toBe(getStockPromotionSpeed);
      expect(DarknetNetscriptApi.calculateStockPromotionAmount).toBe(calculateStockPromotionAmount);
      expect(DarknetNetscriptApi.computeDarknetRelayStasisBonus).toBe(computeDarknetRelayStasisBonus);
      expect(DarknetNetscriptApi.computeDarknetRelayStasisBonusInGraph).toBe(computeDarknetRelayStasisBonusInGraph);
      expect(DarknetNetscriptApi.formatDarknetRelayStasisDetail).toBe(formatDarknetRelayStasisDetail);
      expect(DarknetNetscriptApi.getSetStasisLinkDuration).toBe(getSetStasisLinkDuration);
      expect(DarknetNetscriptApi.computeDarknetRelayHeartbleedBonus).toBe(computeDarknetRelayHeartbleedBonus);
      expect(DarknetNetscriptApi.computeDarknetRelayHeartbleedBonusInGraph).toBe(
        computeDarknetRelayHeartbleedBonusInGraph,
      );
      expect(DarknetNetscriptApi.formatDarknetRelayHeartbleedDetail).toBe(formatDarknetRelayHeartbleedDetail);
      expect(DarknetNetscriptApi.getHeartbleedDuration).toBe(getHeartbleedDuration);
      expect(DarknetNetscriptApi.getHeartbleedLogCaptureCount).toBe(getHeartbleedLogCaptureCount);
      expect(DarknetNetscriptApi.computeDarknetRelayStormShield).toBe(computeDarknetRelayStormShield);
      expect(DarknetNetscriptApi.computeDarknetRelayStormShieldInGraph).toBe(computeDarknetRelayStormShieldInGraph);
      expect(DarknetNetscriptApi.formatDarknetRelayStormShieldDetail).toBe(formatDarknetRelayStormShieldDetail);
      expect(DarknetNetscriptApi.computeDarknetRelayLabyrinthBonus).toBe(computeDarknetRelayLabyrinthBonus);
      expect(DarknetNetscriptApi.computeDarknetRelayLabyrinthBonusInGraph).toBe(
        computeDarknetRelayLabyrinthBonusInGraph,
      );
      expect(DarknetNetscriptApi.formatDarknetRelayLabyrinthDetail).toBe(formatDarknetRelayLabyrinthDetail);
      expect(DarknetNetscriptApi.computeDarknetRelayAuthBonus).toBe(computeDarknetRelayAuthBonus);
      expect(DarknetNetscriptApi.computeDarknetRelayAuthBonusInGraph).toBe(computeDarknetRelayAuthBonusInGraph);
      expect(DarknetNetscriptApi.formatDarknetRelayAuthDetail).toBe(formatDarknetRelayAuthDetail);
      expect(DarknetNetscriptApi.getLabyrinthReconDuration).toBe(getLabyrinthReconDuration);
      expect(DarknetNetscriptApi.getLabyrinthRadarRange).toBe(getLabyrinthRadarRange);
      expect(DarknetNetscriptApi.computeDarknetRelayStatus).toBe(computeDarknetRelayStatus);
      expect(DarknetNetscriptApi.computeDarknetRelayStatusInGraph).toBe(computeDarknetRelayStatusInGraph);
      expect(DarknetNetscriptApi.recommendNextDarknetRelayAnchor).toBe(recommendNextDarknetRelayAnchor);
      expect(DarknetNetscriptApi.recommendNextDarknetRelayAnchorInGraph).toBe(recommendNextDarknetRelayAnchorInGraph);
      expect(DarknetNetscriptApi.analyzeDarknetRelayBackbone).toBe(analyzeDarknetRelayBackbone);
      expect(DarknetNetscriptApi.analyzeDarknetRelayBackboneInGraph).toBe(analyzeDarknetRelayBackboneInGraph);
      expect(DarknetNetscriptApi.planDarknetRelayChain).toBe(planDarknetRelayChain);
      expect(DarknetNetscriptApi.planDarknetRelayChainInGraph).toBe(planDarknetRelayChainInGraph);
      expect(DarknetNetscriptApi.planDarknetRelaySwap).toBe(planDarknetRelaySwap);
      expect(DarknetNetscriptApi.planDarknetRelaySwapInGraph).toBe(planDarknetRelaySwapInGraph);
      expect(DarknetNetscriptApi.getDarknetRelayCoverageMap).toBe(getDarknetRelayCoverageMap);
      expect(DarknetNetscriptApi.getDarknetRelayCoverageMapInGraph).toBe(getDarknetRelayCoverageMapInGraph);
      expect(DarknetNetscriptApi.planDarknetRelayExpansion).toBe(planDarknetRelayExpansion);
      expect(DarknetNetscriptApi.planDarknetRelayExpansionInGraph).toBe(planDarknetRelayExpansionInGraph);
      expect(DarknetNetscriptApi.planDarknetRelayHardening).toBe(planDarknetRelayHardening);
      expect(DarknetNetscriptApi.planDarknetRelayHardeningInGraph).toBe(planDarknetRelayHardeningInGraph);
      expect(DarknetNetscriptApi.computeDarknetSignalRelayBonus).toBe(computeDarknetSignalRelayBonus);
    });

    test("converged external callers work end-to-end (DarknetDev switch, AllServers loadAllServers, NetscriptHelpers offline check, Achievements CHALLENGE_BN15)", () => {
      // 1. DarknetDev "Show Full Network" OptionSwitch uses DarknetStateApi.getShowFullNetwork / setShowFullNetwork
      const listener = jest.fn();
      const unsub = DarknetEvents.subscribe(listener);
      try {
        const autoExpandValue = {
          data: { DEVMENU_DarknetDev: true },
          set: jest.fn(),
        };
        const host = renderInTheme(
          React.createElement(AutoExpandContext.Provider, { value: autoExpandValue }, React.createElement(DarknetDev)),
        );
        const toggleInput = host.querySelector<HTMLInputElement>('input[type="checkbox"]');
        expect(toggleInput).not.toBeNull();
        expect(toggleInput?.checked).toStrictEqual(false);
        expect(getShowFullNetwork()).toStrictEqual(false);
        if (toggleInput) {
          act(() => {
            toggleInput.click();
          });
          expect(getShowFullNetwork()).toStrictEqual(true);
          expect(listener).toHaveBeenCalledTimes(1);

          act(() => {
            toggleInput.click();
          });
          expect(getShowFullNetwork()).toStrictEqual(false);
          expect(listener).toHaveBeenCalledTimes(2);
        }
      } finally {
        unsub();
      }

      // 2. AllServers.loadAllServers applies blockedRam via darknetRamBlockUtils to non-stationary darknet servers (including stasis-linked)
      const darkweb = getDarknetServerOrThrow(SpecialServers.DarkWeb);
      const movableServers = getAllMovableDarknetServers();
      expect(movableServers.length).toBeGreaterThanOrEqual(2);
      const movableHost = movableServers[0].hostname;
      const stasisHost = movableServers[1].hostname;
      darkweb.blockedRam = 4;
      darkweb.updateRamUsed(0);
      movableServers[0].blockedRam = 8;
      movableServers[0].updateRamUsed(0);
      movableServers[1].hasStasisLink = true;
      movableServers[1].blockedRam = 8;
      movableServers[1].updateRamUsed(0);

      const serialized = saveAllServers(true);
      loadAllServers(serialized);
      expect(getDarknetServerOrThrow(SpecialServers.DarkWeb).ramUsed).toStrictEqual(0);
      expect(getDarknetServerOrThrow(movableHost).ramUsed).toStrictEqual(8);
      expect(getDarknetServerOrThrow(stasisHost).ramUsed).toStrictEqual(8);

      // 3. NetscriptHelpers.getServer reports offline darknet servers cleanly via DarknetStateApi.isDarknetServerOffline
      DarknetState.offlineServers.add("offline-dnet-node");
      const ctx = getMockedNetscriptContext();
      expect(helpers.getServer(ctx, "offline-dnet-node")).toStrictEqual([null, "offline-dnet-node"]);

      // 4. Achievements.CHALLENGE_BN15 reflects DarknetEngineApi.hasUsedHeartbleed
      const prevBitNode = Player.bitNodeN;
      try {
        Player.bitNodeN = 15;
        finishBitNode();
        expect(achievements.CHALLENGE_BN15.Condition()).toStrictEqual(true);
        markHeartbleedUsed();
        expect(achievements.CHALLENGE_BN15.Condition()).toStrictEqual(false);
      } finally {
        Player.bitNodeN = prevBitNode;
      }
    });
  });

  describe("Static TypeScript elision-aware 0-SCC & acyclic boundary proof", () => {
    const repoRoot = path.resolve(__dirname, "../..");
    const darknetDir = path.join(repoRoot, "src", "DarkNet");
    const darknetFiles = collectSourceFiles(darknetDir);
    const allServersFile = normalizePath(path.join(repoRoot, "src", "Server", "AllServers.ts"));
    const serverHelpersFile = normalizePath(path.join(repoRoot, "src", "Server", "ServerHelpers.ts"));
    const netscriptHelpersFile = normalizePath(path.join(repoRoot, "src", "Netscript", "NetscriptHelpers.tsx"));
    const stockMarketFile = normalizePath(path.join(repoRoot, "src", "StockMarket", "StockMarket.ts"));
    const darknetDevFile = normalizePath(path.join(repoRoot, "src", "DevMenu", "ui", "DarknetDev.tsx"));
    const engineFile = normalizePath(path.join(repoRoot, "src", "engine.tsx"));
    const saveObjectFile = normalizePath(path.join(repoRoot, "src", "SaveObject.ts"));
    const prestigeFile = normalizePath(path.join(repoRoot, "src", "Prestige.ts"));
    const achievementsFile = normalizePath(path.join(repoRoot, "src", "Achievements", "Achievements.ts"));
    const netscriptDarknetFile = normalizePath(path.join(repoRoot, "src", "NetscriptFunctions", "Darknet.ts"));
    const netscriptFunctionsFile = normalizePath(path.join(repoRoot, "src", "NetscriptFunctions.ts"));
    const ramBlockUtilsFile = normalizePath(path.join(repoRoot, "src", "DarkNet", "utils", "darknetRamBlockUtils.ts"));
    const stateApiFile = normalizePath(path.join(repoRoot, "src", "DarkNet", "api", "DarknetStateApi.ts"));
    const engineApiFile = normalizePath(path.join(repoRoot, "src", "DarkNet", "api", "DarknetEngineApi.ts"));
    const netscriptApiFile = normalizePath(path.join(repoRoot, "src", "DarkNet", "api", "DarknetNetscriptApi.ts"));
    const darknetStateStoreFile = normalizePath(
      path.join(repoRoot, "src", "DarkNet", "models", "DarknetStateStore.ts"),
    );
    const darknetStateFile = normalizePath(path.join(repoRoot, "src", "DarkNet", "models", "DarknetState.ts"));
    const darknetNetworkUtilsFile = normalizePath(
      path.join(repoRoot, "src", "DarkNet", "utils", "darknetNetworkUtils.ts"),
    );
    const networkGeneratorFile = normalizePath(
      path.join(repoRoot, "src", "DarkNet", "controllers", "NetworkGenerator.ts"),
    );
    const enumsFile = normalizePath(path.join(repoRoot, "src", "DarkNet", "Enums.ts"));
    const specialServersFile = normalizePath(path.join(repoRoot, "src", "Server", "data", "SpecialServers.ts"));
    const eventEmitterFile = normalizePath(path.join(repoRoot, "src", "utils", "EventEmitter.ts"));
    const featureFlagsFile = normalizePath(path.join(repoRoot, "src", "DarkNet", "DarknetFeatureFlags.ts"));
    const romanNumeralFile = normalizePath(path.join(repoRoot, "src", "DarkNet", "utils", "romanNumeral.ts"));
    const augmentationHelpersFile = normalizePath(path.join(repoRoot, "src", "Augmentation", "AugmentationHelpers.ts"));
    const purchasedAugsFile = normalizePath(
      path.join(repoRoot, "src", "Augmentation", "ui", "PurchasedAugmentations.tsx"),
    );
    const netscriptStockMarketFile = normalizePath(path.join(repoRoot, "src", "NetscriptFunctions", "StockMarket.ts"));
    const stockTickerHeaderFile = normalizePath(
      path.join(repoRoot, "src", "StockMarket", "ui", "StockTickerHeaderText.tsx"),
    );
    const netscriptFormulasFile = normalizePath(path.join(repoRoot, "src", "NetscriptFunctions", "Formulas.ts"));
    const netscriptSingularityFile = normalizePath(path.join(repoRoot, "src", "NetscriptFunctions", "Singularity.ts"));
    const darkWebFile = normalizePath(path.join(repoRoot, "src", "DarkWeb", "DarkWeb.tsx"));
    const programsFile = normalizePath(path.join(repoRoot, "src", "Programs", "Programs.ts"));
    const terminalRunFile = normalizePath(path.join(repoRoot, "src", "Terminal", "commands", "run.ts"));
    const saveDataMigrationFile = normalizePath(path.join(repoRoot, "src", "utils", "SaveDataMigrationUtils.ts"));
    const workFormulasFile = normalizePath(path.join(repoRoot, "src", "Work", "Formulas.ts"));

    let analyzer: StaticGraphAnalyzer;
    let fullRepoAnalysis: FullRepoRuntimeGraphAnalysis;

    beforeAll(() => {
      analyzer = createStaticGraphAnalyzer(repoRoot, [...darknetFiles]);
      fullRepoAnalysis = analyzer.analyzeFullRepoRuntimeGraph();
    });

    test("Tarjan SCC count inside src/DarkNet/** is strictly 0 and zero value-syntax imports or exports are elided/type-only", () => {
      expect(darknetFiles.length).toBeGreaterThanOrEqual(40);
      const graph = new Map<string, Set<string>>();
      for (const file of darknetFiles) {
        graph.set(file, analyzer.resolveRuntimeDeps(file));
      }
      const sccs = findStronglyConnectedComponents(darknetFiles, graph);
      expect(sccs).toStrictEqual([]);

      const elidedNonTypeImports = analyzer.findElidedNonTypeImports(darknetFiles);
      expect(elidedNonTypeImports).toStrictEqual([]);

      const nonTypeExports = analyzer.findNonTypeMarkedTypeExports(darknetFiles);
      expect(nonTypeExports).toStrictEqual([]);
    });

    test("Layer 4 (src/DarkNet/api/**) is never imported by Layers 0-3 or UI inside src/DarkNet/**", () => {
      const apiPrefix = `${normalizePath(path.join(darknetDir, "api"))}/`;
      const violations: string[] = [];
      for (const file of darknetFiles) {
        if (file.startsWith(apiPrefix)) {
          continue;
        }
        for (const dep of analyzer.resolveRuntimeDeps(file)) {
          if (dep.startsWith(apiPrefix)) {
            violations.push(`${path.relative(repoRoot, file)} -> ${path.relative(repoRoot, dep)}`);
          }
        }
      }
      expect(violations).toStrictEqual([]);
    });

    test("AllServers -> darknetRamBlockUtils, NetscriptHelpers/StockMarket/DarknetDev -> DarknetStateApi, and DarknetStateStore/NetworkGenerator boundaries are strictly cycle-free", () => {
      // AllServers -> darknetRamBlockUtils
      const allServersDeps = analyzer.resolveRuntimeDeps(allServersFile);
      expect(allServersDeps.has(ramBlockUtilsFile)).toStrictEqual(true);
      const ramBlockClosure = analyzer.getTransitiveClosure(ramBlockUtilsFile);
      expect(ramBlockClosure.has(allServersFile)).toStrictEqual(false);
      for (const dep of ramBlockClosure) {
        expect(dep.includes("/src/Server/")).toStrictEqual(false);
        expect(dep.includes("/src/DarkNet/")).toStrictEqual(false);
      }

      // DarknetStateStore imports ONLY EventEmitter, Enums, and SpecialServers at runtime
      expect([...analyzer.resolveRuntimeDeps(darknetStateStoreFile)].sort()).toStrictEqual(
        [enumsFile, specialServersFile, eventEmitterFile].sort(),
      );

      // DarknetState never imports darknetNetworkUtils; NetworkGenerator never imports ServerHelpers
      expect(analyzer.resolveRuntimeDeps(darknetStateFile).has(darknetNetworkUtilsFile)).toStrictEqual(false);
      expect(analyzer.resolveRuntimeDeps(networkGeneratorFile).has(serverHelpersFile)).toStrictEqual(false);

      // DarknetStateApi imports ONLY DarknetStateStore and DarknetFeatureFlags
      const stateApiDirectDeps = [...analyzer.resolveRuntimeDeps(stateApiFile)].sort();
      expect(stateApiDirectDeps).toStrictEqual([featureFlagsFile, darknetStateStoreFile].sort());

      // NetscriptHelpers / StockMarket / DarknetDev -> DarknetStateApi do not form cycles
      expect(analyzer.resolveRuntimeDeps(netscriptHelpersFile).has(stateApiFile)).toStrictEqual(true);
      expect(analyzer.resolveRuntimeDeps(stockMarketFile).has(stateApiFile)).toStrictEqual(true);
      const darknetDevDeps = analyzer.resolveRuntimeDeps(darknetDevFile);
      expect(darknetDevDeps.has(stateApiFile)).toStrictEqual(true);
      expect(darknetDevDeps.has(darknetStateFile)).toStrictEqual(false);
      expect(darknetDevDeps.has(darknetStateStoreFile)).toStrictEqual(false);
      const stateApiClosure = analyzer.getTransitiveClosure(stateApiFile);
      expect(stateApiClosure.has(allServersFile)).toStrictEqual(false);
      expect(stateApiClosure.has(netscriptHelpersFile)).toStrictEqual(false);
      expect(stateApiClosure.has(stockMarketFile)).toStrictEqual(false);
      expect(stateApiClosure.has(darknetDevFile)).toStrictEqual(false);
    });

    test("External engine/save/prestige/achievements, Netscript, and gameplay callers converge onto Layer-4 DarkNet facades and 0-import utilities", () => {
      const darknetPrefix = `${normalizePath(darknetDir)}/`;
      const darknetDepsOf = (file: string): string[] =>
        [...analyzer.resolveRuntimeDeps(file)].filter((dep) => dep.startsWith(darknetPrefix)).sort();

      expect(darknetDepsOf(engineFile)).toStrictEqual([engineApiFile]);
      expect(darknetDepsOf(saveObjectFile)).toStrictEqual([engineApiFile]);
      expect(darknetDepsOf(prestigeFile)).toStrictEqual([engineApiFile]);
      expect(darknetDepsOf(achievementsFile)).toStrictEqual([engineApiFile]);
      expect(darknetDepsOf(darkWebFile)).toStrictEqual([engineApiFile]);
      expect(darknetDepsOf(netscriptSingularityFile)).toStrictEqual([engineApiFile]);
      expect(darknetDepsOf(programsFile)).toStrictEqual([engineApiFile]);
      expect(darknetDepsOf(serverHelpersFile)).toStrictEqual([engineApiFile]);
      expect(darknetDepsOf(terminalRunFile)).toStrictEqual([engineApiFile]);
      expect(darknetDepsOf(saveDataMigrationFile)).toStrictEqual([engineApiFile]);
      expect(darknetDepsOf(workFormulasFile)).toStrictEqual([engineApiFile]);
      expect(darknetDepsOf(netscriptDarknetFile)).toStrictEqual([netscriptApiFile]);
      expect(darknetDepsOf(netscriptFunctionsFile)).toStrictEqual([netscriptApiFile]);
      expect(darknetDepsOf(netscriptFormulasFile)).toStrictEqual([netscriptApiFile]);
      expect(darknetDepsOf(netscriptStockMarketFile)).toStrictEqual([stateApiFile]);
      expect(darknetDepsOf(stockTickerHeaderFile)).toStrictEqual([stateApiFile]);
      expect(darknetDepsOf(augmentationHelpersFile)).toStrictEqual([romanNumeralFile]);
      expect(darknetDepsOf(purchasedAugsFile)).toStrictEqual([romanNumeralFile]);

      // romanNumeral leaf module has strictly 0 runtime imports
      expect([...analyzer.resolveRuntimeDeps(romanNumeralFile)]).toStrictEqual([]);
    });

    test("Full-repo src/** runtime graph preserves 0 internal DarkNet SCCs, 0 dynamic imports/requires, protected leaf/state/UI non-SCC membership, and 0 bypassing core-SCC edges", () => {
      expect(fullRepoAnalysis.totalSrcFiles).toBeGreaterThanOrEqual(900);
      expect(fullRepoAnalysis.darknetInternalSccs).toStrictEqual([]);
      expect(fullRepoAnalysis.dynamicImportsTouchingDarknet).toStrictEqual([]);
      expect(fullRepoAnalysis.requireCallsTouchingDarknet).toStrictEqual([]);

      // Protected leaf, state, save/load, utility, and UI DarkNet modules MUST NEVER enter any full-repo SCC
      const sccDarknetSet = new Set(fullRepoAnalysis.darknetFilesInFullRepoSccs);
      const protectedNonSccFiles = [
        "DarkNet/DarknetFeatureFlags.ts",
        "DarkNet/models/DarknetStateStore.ts",
        "DarkNet/api/DarknetStateApi.ts",
        "DarkNet/effects/SaveLoad.ts",
        "DarkNet/utils/darknetRamBlockUtils.ts",
        "DarkNet/utils/darknetCacheUtils.ts",
        "DarkNet/utils/darknetPathfinding.ts",
        "DarkNet/utils/romanNumeral.ts",
        "DarkNet/DWRoot.tsx",
      ];
      for (const relPath of protectedNonSccFiles) {
        expect(sccDarknetSet.has(relPath)).toStrictEqual(false);
      }

      // NO src/DarkNet/ui/* file may belong to any full-repo SCC
      const uiFilesInScc = fullRepoAnalysis.darknetFilesInFullRepoSccs.filter((f) => f.startsWith("DarkNet/ui/"));
      expect(uiFilesInScc).toStrictEqual([]);

      // RelayBonusBreakdownModal.tsx & NetworkDisplayWrapper.tsx have 0 Player / GameCycleEvents runtime imports
      const breakdownModalFile = normalizePath(path.join(darknetDir, "ui", "RelayBonusBreakdownModal.tsx"));
      const networkDisplayWrapperFile = normalizePath(path.join(darknetDir, "ui", "NetworkDisplayWrapper.tsx"));
      const playerFile = normalizePath(path.join(repoRoot, "src", "Player.ts"));
      const gameCycleEventsFile = normalizePath(path.join(repoRoot, "src", "GameCycleEvents.ts"));
      expect(analyzer.resolveRuntimeDeps(breakdownModalFile).has(playerFile)).toStrictEqual(false);
      expect(analyzer.resolveRuntimeDeps(breakdownModalFile).has(gameCycleEventsFile)).toStrictEqual(false);
      expect(analyzer.resolveRuntimeDeps(networkDisplayWrapperFile).has(playerFile)).toStrictEqual(false);
      expect(sccDarknetSet.has("DarkNet/ui/RelayBonusBreakdownModal.tsx")).toStrictEqual(false);

      // Ratchet guard: DarkNet files inside any full-repo SCC must not grow beyond baseline (21)
      expect(fullRepoAnalysis.darknetFilesInFullRepoSccs.length).toBeLessThanOrEqual(21);

      // Every external-to-DarkNet runtime edge inside any full-repo SCC MUST converge onto Layer-4 API facades
      // (0 direct internal DarkNet/{controllers,effects,models,utils} imports from the core repo SCC!)
      const allowedApiTargets = new Set(["DarkNet/api/DarknetEngineApi.ts", "DarkNet/api/DarknetNetscriptApi.ts"]);
      const bypassingCoreSccEdges = fullRepoAnalysis.extToDarknetEdgesInFullRepoSccs.filter((edge) => {
        const target = edge.split(" -> ")[1];
        return !allowedApiTargets.has(target);
      });
      expect(bypassingCoreSccEdges).toStrictEqual([]);
      expect(fullRepoAnalysis.extToDarknetEdgesInFullRepoSccs.length).toBeLessThanOrEqual(14);
    });
  });
});
