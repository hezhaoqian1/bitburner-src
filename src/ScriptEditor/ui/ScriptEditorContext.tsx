import React, { useContext, useState } from "react";

import { RamCalculationErrorCode } from "../../Script/RamCalculationErrorCodes";
import { calculateRamUsage, type RamCalculationFailure } from "../../Script/RamCalculations";
import { BaseServer } from "../../Server/BaseServer";
import { Settings } from "../../Settings/Settings";
import { useBoolean } from "../../ui/React/hooks";
import { formatRam } from "../../ui/formatNumber";
import { roundToTwo } from "../../utils/helpers/roundToTwo";

import type { AST } from "../../utils/ScriptTransformer";
import type { Options } from "./Options";
import { type ScriptFilePath } from "../../Paths/ScriptFilePath";

export interface ScriptEditorContextShape {
  ram: string;
  ramCost: number | null;
  hasRAMError: boolean;
  hasDomRamEntry: boolean;
  ramEntries: string[][];
  showRAMError: (error?: RamCalculationFailure) => void;
  updateRAM: (ast: AST, path: ScriptFilePath, server: BaseServer) => void;

  isUpdatingRAM: boolean;
  startUpdatingRAM: () => void;
  finishUpdatingRAM: () => void;

  options: Options;
  saveOptions: (options: Options) => void;
}

const ScriptEditorContext = React.createContext({} as ScriptEditorContextShape);

export function ScriptEditorContextProvider({ children }: { children: React.ReactNode }) {
  const [ram, setRAM] = useState("RAM: ???");
  const [ramCost, setRamCost] = useState<number | null>(null);
  const [hasRAMError, setHasRAMError] = useState(false);
  const [hasDomRamEntry, setHasDomRamEntry] = useState(false);
  const [ramEntries, setRamEntries] = useState<string[][]>([["???", ""]]);

  const showRAMError: ScriptEditorContextShape["showRAMError"] = (error) => {
    if (!error) {
      setRAM("N/A");
      setRamCost(null);
      setHasRAMError(false);
      setHasDomRamEntry(false);
      setRamEntries([["N/A", ""]]);
      return;
    }
    let errorType;
    switch (error.errorCode) {
      case RamCalculationErrorCode.SyntaxError:
        errorType = "Syntax Error";
        break;
      case RamCalculationErrorCode.ImportError:
        errorType = "Import Error";
        break;
      case RamCalculationErrorCode.InvalidServer:
        errorType = "Invalid server";
        break;
      default:
        errorType = "Unknown Error";
        break;
    }
    setRAM(`RAM: ${errorType}`);
    setRamCost(null);
    setHasRAMError(true);
    setHasDomRamEntry(false);
    setRamEntries([[errorType, error.errorMessage ?? ""]]);
  };

  const updateRAM: ScriptEditorContextShape["updateRAM"] = (ast, path, server) => {
    const ramUsage = calculateRamUsage(ast, path, server.hostname, server.scripts);
    if (ramUsage.cost && ramUsage.cost > 0) {
      const roundedCost = roundToTwo(ramUsage.cost);
      const entries = ramUsage.entries?.sort((a, b) => b.cost - a.cost) ?? [];
      const entriesDisp = [];
      for (const entry of entries) {
        entriesDisp.push([`${entry.name} (${entry.type})`, formatRam(entry.cost)]);
      }

      setRAM("RAM: " + formatRam(roundedCost));
      setRamCost(roundedCost);
      setHasRAMError(false);
      setHasDomRamEntry(entries.some((entry) => entry.type === "dom"));
      setRamEntries(entriesDisp);
      return;
    }

    if (ramUsage.errorCode !== undefined) {
      showRAMError(ramUsage);
    } else {
      setRAM("RAM: Unknown Error");
      setRamCost(null);
      setHasRAMError(true);
      setHasDomRamEntry(false);
      setRamEntries([["Unknown Error", ""]]);
    }
  };

  const [isUpdatingRAM, { on: startUpdatingRAM, off: finishUpdatingRAM }] = useBoolean(false);

  const [options, setOptions] = useState<Options>({
    theme: Settings.MonacoTheme,
    insertSpaces: Settings.MonacoInsertSpaces,
    tabSize: Settings.MonacoTabSize,
    detectIndentation: Settings.MonacoDetectIndentation,
    fontFamily: Settings.MonacoFontFamily,
    fontSize: Settings.MonacoFontSize,
    fontLigatures: Settings.MonacoFontLigatures,
    wordWrap: Settings.MonacoWordWrap,
    cursorStyle: Settings.MonacoCursorStyle,
    cursorBlinking: Settings.MonacoCursorBlinking,
    beautifyOnSave: Settings.MonacoBeautifyOnSave,
    stickyScroll: Settings.MonacoStickyScroll,
    minimap: Settings.MonacoMinimap,
    autoSaveOnFocusChange: Settings.MonacoAutoSaveOnFocusChange,
  });

  function saveOptions(options: Options) {
    setOptions(options);
    Settings.MonacoTheme = options.theme;
    Settings.MonacoInsertSpaces = options.insertSpaces;
    Settings.MonacoTabSize = options.tabSize;
    Settings.MonacoDetectIndentation = options.detectIndentation;
    Settings.MonacoFontFamily = options.fontFamily;
    Settings.MonacoFontSize = options.fontSize;
    Settings.MonacoFontLigatures = options.fontLigatures;
    Settings.MonacoCursorStyle = options.cursorStyle;
    Settings.MonacoCursorBlinking = options.cursorBlinking;
    Settings.MonacoWordWrap = options.wordWrap;
    Settings.MonacoBeautifyOnSave = options.beautifyOnSave;
    Settings.MonacoStickyScroll = options.stickyScroll;
    Settings.MonacoMinimap = options.minimap;
    Settings.MonacoAutoSaveOnFocusChange = options.autoSaveOnFocusChange;
  }

  return (
    <ScriptEditorContext.Provider
      value={{
        ram,
        ramCost,
        hasRAMError,
        hasDomRamEntry,
        ramEntries,
        showRAMError,
        updateRAM,
        isUpdatingRAM,
        startUpdatingRAM,
        finishUpdatingRAM,
        options,
        saveOptions,
      }}
    >
      {children}
    </ScriptEditorContext.Provider>
  );
}

export const useScriptEditorContext = () => useContext(ScriptEditorContext);
