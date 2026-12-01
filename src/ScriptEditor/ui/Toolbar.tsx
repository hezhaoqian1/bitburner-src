import React, { useEffect, useRef, useState } from "react";
import * as monaco from "monaco-editor";
import type { ScriptArg } from "@nsdefs";

import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Table from "@mui/material/Table";
import TableCell from "@mui/material/TableCell";
import TableRow from "@mui/material/TableRow";
import TableBody from "@mui/material/TableBody";
import TextField from "@mui/material/TextField";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";

import SettingsIcon from "@mui/icons-material/Settings";

import { makeTheme } from "./themes";

import { ITutorial, iTutorialSteps } from "../../InteractiveTutorial";
import { hasScriptExtension, isLegacyScript } from "../../Paths/ScriptFilePath";
import { GetServer } from "../../Server/AllServers";
import { Modal } from "../../ui/React/Modal";
import { Page, Router } from "../../ui/Router";
import { useBoolean } from "../../ui/React/hooks";
import { formatRam } from "../../ui/formatNumber";
import { roundToTwo } from "../../utils/helpers/roundToTwo";
import { Settings } from "../../Settings/Settings";
import { OptionsModal, OptionsModalProps } from "./OptionsModal";
import type { OpenScript } from "./OpenScript";
import { useScriptEditorContext } from "./ScriptEditorContext";
import { formatEditorRunCommand, parseEditorRunArgs } from "./scriptEditorHelpers";
import { CurrentKeyBindings, parseKeyCombinationsToString, ScriptEditorAction } from "../../utils/KeyBindingUtils";
import { DocumentationAutocomplete } from "../../Documentation/ui/DocumentationAutocomplete";
import { openDocumentationPopUp } from "../../Documentation/root";
import { defaultNsApiPage, openDocExternally } from "../../ui/React/Documentation";
import { DocumentationLink } from "../../ui/React/DocumentationLink";

type IStandaloneCodeEditor = monaco.editor.IStandaloneCodeEditor;

interface IProps {
  editor: IStandaloneCodeEditor | null;
  currentScript?: OpenScript | null;
  onSave: () => Promise<void>;
  onRun: (threads?: number, args?: ScriptArg[]) => Promise<void>;
  onBeautify: () => Promise<void>;
}

export function Toolbar({ editor, currentScript = null, onSave, onRun, onBeautify }: IProps) {
  const [ramInfoOpen, { on: openRAMInfo, off: closeRAMInfo }] = useBoolean(false);
  const [optionsOpen, { on: openOptions, off: closeOptions }] = useBoolean(false);
  const [runOptionsOpen, { on: openRunOptions, off: closeRunOptions }] = useBoolean(false);
  const [threadsInput, setThreadsInput] = useState("1");
  const [argsInput, setArgsInput] = useState("");
  const [runError, setRunError] = useState("");
  const optionsTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (optionsTimeoutRef.current !== null) {
        clearTimeout(optionsTimeoutRef.current);
        optionsTimeoutRef.current = null;
      }
    };
  }, []);

  const { ram, ramCost, hasRAMError, hasDomRamEntry, ramEntries, isUpdatingRAM, options, saveOptions } =
    useScriptEditorContext();

  const onOptionChange: OptionsModalProps["onOptionChange"] = (option, value) => {
    const newOptions = { ...options, [option]: value };
    saveOptions(newOptions);
    // delaying editor options update to avoid an issue
    // where switching between vim and regular modes causes some settings to be reset
    if (optionsTimeoutRef.current !== null) {
      clearTimeout(optionsTimeoutRef.current);
    }
    optionsTimeoutRef.current = setTimeout(() => {
      optionsTimeoutRef.current = null;
      editor?.updateOptions(newOptions);
    }, 100);
  };

  const onThemeChange = () => {
    monaco.editor.defineTheme("customTheme", makeTheme(Settings.EditorTheme));
  };

  const isScriptFile =
    currentScript !== null && hasScriptExtension(currentScript.path) && !isLegacyScript(currentScript.path);
  const isTutorialEditStep = ITutorial.isRunning && ITutorial.currStep === iTutorialSteps.ScriptEditorEditAndSave;
  const canRunCustom = isScriptFile && !isTutorialEditStep;

  const scriptServer = currentScript ? GetServer(currentScript.hostname) : null;
  const fallbackSavedRam =
    !hasRAMError && ramCost === null && scriptServer && currentScript && hasScriptExtension(currentScript.path)
      ? scriptServer.scripts.get(currentScript.path)?.getRamUsage(scriptServer.scripts) ?? null
      : null;
  const rawEffectiveRam =
    ramCost !== null && Number.isFinite(ramCost) && ramCost > 0
      ? ramCost
      : fallbackSavedRam !== null && Number.isFinite(fallbackSavedRam) && fallbackSavedRam > 0
      ? fallbackSavedRam
      : null;
  const roundedEffectiveRam = rawEffectiveRam !== null ? roundToTwo(rawEffectiveRam) : null;
  const effectiveRam =
    roundedEffectiveRam !== null && Number.isFinite(roundedEffectiveRam) && roundedEffectiveRam > 0
      ? roundedEffectiveRam
      : null;

  const serverMaxRam = scriptServer && Number.isFinite(scriptServer.maxRam) ? scriptServer.maxRam : 0;
  const serverRamUsed = scriptServer && Number.isFinite(scriptServer.ramUsed) ? scriptServer.ramUsed : 0;
  const serverFreeRam = Math.max(0, serverMaxRam - serverRamUsed);
  const freeThreads =
    effectiveRam !== null && Number.isFinite(effectiveRam) && effectiveRam > 0 && serverFreeRam > 0
      ? Math.floor((serverFreeRam + 1e-9) / effectiveRam)
      : 0;
  const maxThreads =
    effectiveRam !== null && Number.isFinite(effectiveRam) && effectiveRam > 0 && serverMaxRam > 0
      ? Math.floor((serverMaxRam + 1e-9) / effectiveRam)
      : 0;

  const showsDomWarning = hasDomRamEntry || ramEntries.some(([label]) => label.includes("(dom)"));

  const trimmedThreads = threadsInput.trim();
  const parsedThreads = Number(trimmedThreads);
  const isValidThreads =
    trimmedThreads !== "" &&
    Number.isInteger(parsedThreads) &&
    parsedThreads >= 1 &&
    Number.isSafeInteger(parsedThreads);
  const parsedArgs = parseEditorRunArgs(argsInput);
  const requiredRunRam = effectiveRam !== null && isValidThreads ? roundToTwo(effectiveRam * parsedThreads) : null;
  const hasEnoughFreeRam = requiredRunRam === null || requiredRunRam <= serverFreeRam + 1e-9;
  const runPreviewCommand = currentScript
    ? formatEditorRunCommand(currentScript.path, isValidThreads ? parsedThreads : 1, parsedArgs)
    : "";

  function handleOpenRunOptions(): void {
    setThreadsInput("1");
    setArgsInput("");
    setRunError("");
    openRunOptions();
  }

  function handleCustomRun(): void {
    if (!isValidThreads) {
      setRunError("Threads must be a positive integer.");
      return;
    }
    closeRunOptions();
    onRun(parsedThreads, parsedArgs).catch((error) => console.error(error));
  }

  const runShortcut = parseKeyCombinationsToString(CurrentKeyBindings[ScriptEditorAction.Run]);

  return (
    <>
      <Box display="flex" flexDirection="row" flexWrap="wrap" sx={{ m: 1, gap: 1 }} alignItems="center">
        <Button startIcon={<SettingsIcon />} onClick={openOptions}>
          Options
        </Button>
        <Button
          onClick={() => {
            onBeautify().catch((error) => console.error(error));
          }}
        >
          Beautify
        </Button>
        <Tooltip title="Click to inspect RAM breakdown & thread capacity">
          <Button
            color={hasRAMError ? "error" : isUpdatingRAM ? "secondary" : "primary"}
            sx={{ whiteSpace: "nowrap" }}
            onClick={openRAMInfo}
          >
            {ram}
          </Button>
        </Tooltip>
        <Tooltip title={parseKeyCombinationsToString(CurrentKeyBindings[ScriptEditorAction.Save])}>
          <Button
            onClick={() => {
              onSave().catch((error) => console.error(error));
            }}
          >
            Save
          </Button>
        </Tooltip>
        <Tooltip title={parseKeyCombinationsToString(CurrentKeyBindings[ScriptEditorAction.GoToTerminal])}>
          <Button onClick={() => Router.toPage(Page.Terminal)}>Terminal</Button>
        </Tooltip>
        <Tooltip title={`${runShortcut} — Run 1 thread (use Run... for custom threads & arguments)`}>
          <Button
            onClick={() => {
              onRun().catch((error) => console.error(error));
            }}
          >
            Run
          </Button>
        </Tooltip>
        <Tooltip
          title={
            isTutorialEditStep
              ? "Save n00dles.js first to continue the tutorial"
              : !isScriptFile
              ? "Only JavaScript/TypeScript scripts can be run"
              : "Run with custom threads (-t) and arguments"
          }
        >
          <span>
            <Button disabled={!canRunCustom} onClick={handleOpenRunOptions}>
              Run...
            </Button>
          </span>
        </Tooltip>
        <DocumentationAutocomplete
          onChange={(path, external) => {
            if (external) {
              openDocExternally(path);
              return;
            }
            openDocumentationPopUp(path);
          }}
          width={350}
        />
        <Typography>
          <DocumentationLink
            page={defaultNsApiPage}
            fontSize="1.2rem"
            sx={{
              textDecorationThickness: "3px",
              textUnderlineOffset: "5px",
            }}
          >
            NS API documentation
          </DocumentationLink>
        </Typography>
      </Box>
      <OptionsModal
        open={optionsOpen}
        options={options}
        onClose={closeOptions}
        onOptionChange={onOptionChange}
        onThemeChange={onThemeChange}
      />
      <Modal open={ramInfoOpen} onClose={closeRAMInfo}>
        <Typography variant="h5" color="primary" sx={{ mb: 0.5 }}>
          RAM Breakdown{currentScript ? ` — ${currentScript.hostname}:/${currentScript.path}` : ""}
        </Typography>
        <Typography variant="body2" color="secondary" sx={{ mb: 1.5 }}>
          Static RAM is calculated from referenced NS APIs. Dynamic RAM overrides apply at runtime (calling{" "}
          <code>ns.ramOverride()</code> with a constant number as the first statement overrides this value).
        </Typography>
        {showsDomWarning && (
          <Typography variant="body2" sx={{ color: "warning.main", mb: 1 }}>
            Warning: Referencing &apos;window&apos; or &apos;document&apos; adds 25.00GB static RAM per thread each.
          </Typography>
        )}
        <Table>
          <TableBody>
            {ramEntries.map(([n, r], idx) => (
              <TableRow key={`${n}-${r}-${idx}`}>
                <TableCell sx={{ color: Settings.theme.primary }}>{n}</TableCell>
                <TableCell align="right" sx={{ color: Settings.theme.primary }}>
                  {r}
                </TableCell>
              </TableRow>
            ))}
            {effectiveRam !== null && (
              <TableRow>
                <TableCell sx={{ color: Settings.theme.primary, fontWeight: "bold" }}>Total RAM</TableCell>
                <TableCell align="right" sx={{ color: Settings.theme.primary, fontWeight: "bold" }}>
                  {formatRam(effectiveRam)}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
        {scriptServer !== null && effectiveRam !== null && serverMaxRam > 0 && (
          <Typography variant="body2" color="secondary" sx={{ mt: 1.5 }}>
            Server <b>{scriptServer.hostname}</b>: {formatRam(serverFreeRam)} free / {formatRam(serverMaxRam)} max -&gt;
            fits <b>{freeThreads}</b> {freeThreads === 1 ? "thread" : "threads"} now ({maxThreads} max)
          </Typography>
        )}
        <Button sx={{ mt: 1.5 }} onClick={closeRAMInfo}>
          Close
        </Button>
      </Modal>
      <Modal open={runOptionsOpen} onClose={closeRunOptions}>
        <Typography variant="h5" color="primary" sx={{ mb: 1 }}>
          Run Script{currentScript ? ` — ${currentScript.path}` : ""}
        </Typography>
        <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 1, mb: 1.5 }}>
          <TextField
            label="Threads (-t)"
            value={threadsInput}
            onChange={(e) => {
              setThreadsInput(e.target.value);
              if (runError) setRunError("");
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleCustomRun();
              }
            }}
            size="small"
            sx={{ width: 160 }}
            InputProps={{ spellCheck: false }}
          />
          <Button
            size="small"
            disabled={freeThreads < 1}
            onClick={() => {
              setThreadsInput(String(freeThreads));
              setRunError("");
            }}
          >
            Max ({freeThreads})
          </Button>
          {requiredRunRam !== null && (
            <Typography variant="body2" sx={{ color: hasEnoughFreeRam ? "secondary.main" : "warning.main" }}>
              Required RAM: {formatRam(requiredRunRam)} / {formatRam(serverFreeRam)} free
            </Typography>
          )}
        </Box>
        <TextField
          label="Arguments"
          value={argsInput}
          onChange={(e) => setArgsInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              handleCustomRun();
            }
          }}
          placeholder='e.g. joesguns 100 "my arg"'
          fullWidth
          size="small"
          sx={{
            mb: 1.25,
            "& .MuiInputBase-input": {
              color: Settings.theme.primary,
              "&::placeholder": {
                color: Settings.theme.secondary,
                opacity: 0.85,
              },
            },
          }}
          InputProps={{ spellCheck: false }}
        />
        {runPreviewCommand && (
          <Typography variant="body2" color="secondary" sx={{ mb: 1 }}>
            Preview: <code>{runPreviewCommand}</code>
          </Typography>
        )}
        {runError && (
          <Typography variant="body2" color="error" sx={{ mb: 1 }}>
            {runError}
          </Typography>
        )}
        <Box sx={{ display: "flex", gap: 1 }}>
          <Button disabled={!isValidThreads} onClick={handleCustomRun}>
            Run
          </Button>
          <Button onClick={closeRunOptions}>Cancel</Button>
        </Box>
      </Modal>
    </>
  );
}
