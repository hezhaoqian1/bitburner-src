import React, { useEffect, useMemo, useRef, useState } from "react";

import { Typography, Link, Button, ButtonGroup, Tooltip, Box, Paper, TextField } from "@mui/material";
import { Settings } from "../../Settings/Settings";
import { IndexedDBVersionError, load } from "../../db";
import { Page, Router } from "../Router";
import { type CrashReport, newIssueUrl, getCrashReport, isSaveDataFromNewerVersions } from "../../utils/ErrorHelper";
import { DeleteGameButton } from "./DeleteGameButton";
import { SoftResetButton } from "./SoftResetButton";

import DirectionsRunIcon from "@mui/icons-material/DirectionsRun";
import GitHubIcon from "@mui/icons-material/GitHub";
import { isBinaryFormat } from "../../../electron/saveDataBinaryFormat";
import { InvalidSaveData, UnsupportedSaveData } from "../../utils/SaveDataUtils";
import { downloadContentAsFile } from "../../utils/FileUtils";
import { debounce } from "lodash";
import { Engine } from "../../engine";
import { JSONReviverError } from "../../utils/GenericReviver";
import { getSaveWriteBlockedReason, loadedSaveObjectMiniDump, setSaveWriteBlocked } from "../../SaveObject";
import { GetServer } from "../../Server/AllServers";
import { SpecialServers } from "../../Server/data/SpecialServers";
import { Server } from "../../Server/Server";
import { CONSTANTS } from "../../Constants";

export let RecoveryMode = false;
let sourceError: unknown;

export function ActivateRecoveryMode(error: unknown): void {
  RecoveryMode = true;
  sourceError = error;
  if (getSaveWriteBlockedReason() === null) {
    setSaveWriteBlocked("recovery");
  }
}

export function deactivateRecoveryMode(): void {
  RecoveryMode = false;
  sourceError = undefined;
  if (getSaveWriteBlockedReason() === "recovery") {
    setSaveWriteBlocked(null);
  }
}

interface IProps {
  softReset: () => void;
  crashReport?: CrashReport;
  resetError?: () => void;
}

function exportSaveFile(): void {
  load(true)
    .then((saveData) => {
      if (saveData === undefined) {
        console.error("There is no save data, but the recovery mode was activated.");
        return;
      }
      const extension = isBinaryFormat(saveData) ? "json.gz" : "json";
      const filename = `RECOVERY_BITBURNER_${Date.now()}.${extension}`;
      downloadContentAsFile(saveData, filename);
    })
    .catch((err) => {
      console.error(err);
    });
}

function exportCrashReport(crashReportBody: string): void {
  downloadContentAsFile(crashReportBody, `CRASH_REPORT_BITBURNER_${Date.now()}.txt`);
}

/**
 * The recovery screen can be activated in 2 ways:
 * - Call ActivateRecoveryMode() [1].
 *   - Before loading the save data: An error is thrown in src\ui\LoadingScreen.tsx (e.g., cannot load SWC wasm files,
 * cannot access IndexedDB and load the save data, Engine.load() throws an error).
 *   - isBitNodeFinished() throws an error in src\ui\GameRoot.tsx.
 * - ErrorBoundary [2]: After loading the save data and GameRoot is rendered, an error is thrown anywhere else.
 *
 * [1]: crashReport is undefined and sourceError, which is the error thrown in LoadingScreen.tsx, is set via ActivateRecoveryMode().
 * [2]: RecoveryRoot is rendered twice with 2 different crashReport. For more information, please check the comment in
 * src\ui\ErrorBoundary.tsx.
 */
export function RecoveryRoot({ softReset, crashReport, resetError }: IProps): React.ReactElement {
  const [copiedReport, setCopiedReport] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isMountedRef = useRef(true);

  const debouncedExportSaveFile = useMemo(() => debounce(exportSaveFile, 1000), []);
  const debouncedExportCrashReport = useMemo(() => debounce(exportCrashReport, 2000), []);

  useEffect(() => {
    Settings.AutosaveInterval = 0;
    if (getSaveWriteBlockedReason() === null) {
      setSaveWriteBlocked("recovery");
    }
    return () => {
      if (!RecoveryMode && getSaveWriteBlockedReason() === "recovery") {
        setSaveWriteBlocked(null);
      }
    };
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      debouncedExportSaveFile.cancel();
      debouncedExportCrashReport.cancel();
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, [debouncedExportSaveFile, debouncedExportCrashReport]);

  function recover(): void {
    if (resetError) resetError();
    deactivateRecoveryMode();
    Router.toPage(Page.Terminal);
  }

  function copyBugReport(reportBody: string): void {
    const clipboard = navigator.clipboard;
    if (!clipboard || !("writeText" in clipboard)) {
      setCopyError("Clipboard API is unavailable in this environment.");
      return;
    }
    setCopyError(null);
    try {
      void Promise.resolve(clipboard.writeText(reportBody)).then(
        () => {
          if (!isMountedRef.current) {
            return;
          }
          setCopiedReport(true);
          if (copyTimerRef.current !== null) {
            clearTimeout(copyTimerRef.current);
          }
          copyTimerRef.current = setTimeout(() => {
            if (!isMountedRef.current) {
              return;
            }
            setCopiedReport(false);
            copyTimerRef.current = null;
          }, 2000);
        },
        () => {
          if (isMountedRef.current) {
            setCopyError("Failed to copy bug report to clipboard.");
          }
        },
      );
    } catch {
      setCopyError("Failed to copy bug report to clipboard.");
    }
  }

  // This happens in [1] mentioned above. crashReport is undefined, so we need to parse sourceError to get crashReport.
  if (crashReport == null && sourceError) {
    crashReport = getCrashReport(sourceError, undefined, Page.LoadingScreen);
  }

  useEffect(() => {
    // This hook is called twice in [2], so we need to debounce exportSaveFile().
    debouncedExportSaveFile();

    /**
     * This hook can be called with 3 types of crashReport:
     * - In [1]: crashReport.metadata.page is Page.LoadingScreen
     * - In [2]:
     *   - First render: crashReport.metadata.reactErrorInfo is undefined
     *   - Second render: crashReport.metadata.reactErrorInfo contains componentStack
     *
     * The following check makes sure that we do not write the crash report in the "first render" of [2].
     */
    if (crashReport && (crashReport.metadata.reactErrorInfo || crashReport.metadata.page === Page.LoadingScreen)) {
      debouncedExportCrashReport(crashReport.body);
    }
  }, [crashReport, debouncedExportSaveFile, debouncedExportCrashReport]);

  let instructions;
  if (sourceError instanceof UnsupportedSaveData) {
    // This specifically is thrown only from needing CompressionStream and not having it.
    instructions = (
      <Typography variant="h4" color={Settings.theme.warning}>
        Please update your browser.
      </Typography>
    );
  } else if (
    isSaveDataFromNewerVersions(loadedSaveObjectMiniDump.VersionSave) ||
    sourceError instanceof IndexedDBVersionError
  ) {
    // We check broadly for the version being mismatched. If the version is
    // newer than we expect, an unknown/unanticipated change to the save
    // format may have occurred, which could result in almost any error type.
    instructions = (
      <Typography variant="h5" color={Settings.theme.warning}>
        {loadedSaveObjectMiniDump.VersionSave !== undefined && (
          <>
            Your save data is from a newer version (Version number: {loadedSaveObjectMiniDump.VersionSave}). The current
            version number is {CONSTANTS.VersionNumber}.
            <br />
          </>
        )}
        Please check if you are using the correct build. This may happen when you load the save data of the dev build
        (Steam Beta or https://bitburner-official.github.io/bitburner-src) on the stable build.
      </Typography>
    );
  } else if (sourceError instanceof InvalidSaveData || sourceError instanceof JSONReviverError) {
    // These error types are mostly already covered by the version check above.
    // If they occur while on the same version, it indicates bad save editing.
    instructions = (
      <Typography variant="h4" color={Settings.theme.warning}>
        Your save data is invalid. Please import a valid backup save file.
      </Typography>
    );
  } else {
    // If we get this far, we don't know what's going on.
    instructions = (
      <Box>
        <Typography>It is recommended to alert a developer.</Typography>
        <Typography>
          <Link href={crashReport?.issueUrl ?? newIssueUrl} target="_blank">
            File an issue on github
          </Link>
        </Typography>
        <Typography>
          <Link href={CONSTANTS.DiscordURL} target="_blank">
            Post in the #bug-report channel on Discord.
          </Link>
        </Typography>
        <Typography>
          <Link href="https://www.reddit.com/r/Bitburner/" target="_blank">
            Make a reddit post
          </Link>
        </Typography>
        <Typography variant="h4" color={Settings.theme.warning}>
          Please include your save file and the crash report.
        </Typography>
      </Box>
    );
  }

  /**
   * If Engine.isRunning is false, it means that the loading process in src\ui\LoadingScreen.tsx failed, and the loaded
   * data is either empty or corrupted (partially or fully). In this case, there is no reason to allow the player to
   * disable the recovery mode and go back to the main UI.
   */
  const canDisableRecoveryMode = Engine.isRunning;
  const canSoftResetInRecovery = canDisableRecoveryMode && GetServer(SpecialServers.Home) instanceof Server;

  return (
    <Box sx={{ padding: "8px 16px", minHeight: "100vh", boxSizing: "border-box" }}>
      <Typography variant="h3">RECOVERY MODE ACTIVATED</Typography>
      <Typography>
        There was an error with your save file and the game went into recovery mode. In this mode, saving is disabled
        and the game will automatically export your save file to prevent corruption.
      </Typography>
      <br />
      {sourceError && (
        <Box>
          <Typography variant="h6" color={Settings.theme.error}>
            Error: {String(sourceError)}
          </Typography>
          <br />
        </Box>
      )}
      {instructions}
      <div>
        <Button onClick={exportSaveFile}>Export save file</Button>
        {crashReport && (
          <Button onClick={() => exportCrashReport(crashReport.body)} style={{ marginLeft: "20px" }}>
            Export crash report
          </Button>
        )}
      </div>
      <br />
      {canDisableRecoveryMode && (
        <Typography>
          You can disable the recovery mode, but the game may not work correctly, and your save data may be corrupted.
        </Typography>
      )}
      <ButtonGroup sx={{ my: 2 }}>
        {canDisableRecoveryMode && (
          <Tooltip title="Disable the recovery mode and attempt to head back to the terminal page. This may or may not work. Ensure you saved the recovery file.">
            <Button onClick={recover} startIcon={<DirectionsRunIcon />}>
              Disable Recovery Mode
            </Button>
          </Tooltip>
        )}
        {canSoftResetInRecovery && <SoftResetButton color="warning" onTriggered={softReset} />}
        <DeleteGameButton color="error" />
      </ButtonGroup>

      {crashReport && (
        <>
          {crashReport.metadata.error.stack && (
            <Paper>
              <TextField
                label="Stack Trace"
                value={crashReport.metadata.error.stack}
                variant="outlined"
                multiline
                fullWidth
                spellCheck={false}
                InputProps={{ readOnly: true }}
              />
            </Paper>
          )}
          <Typography variant="h4" color={Settings.theme.warning}>
            Do NOT take a screenshot of this screen. You must post the bug report text below.
          </Typography>
          <Paper sx={{ px: 2, pt: 1, pb: 2, mt: 2 }}>
            <Typography variant="h5">{crashReport.title}</Typography>
            <Box sx={{ my: 2 }}>
              <TextField
                label={<Typography sx={{ fontSize: "20px" }}>Bug Report Text</Typography>}
                value={crashReport.body}
                variant="outlined"
                color="secondary"
                multiline
                fullWidth
                rows={40}
                spellCheck={false}
                InputProps={{ readOnly: true }}
                sx={{
                  "& .MuiOutlinedInput-root": { color: Settings.theme.secondary },
                  "& .MuiOutlinedInput-input": { scrollbarWidth: "thin" },
                }}
              />
            </Box>
            {copyError !== null && (
              <Typography variant="body2" sx={{ color: "warning.main", mb: 1 }}>
                {copyError}
              </Typography>
            )}
            <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
              <Button onClick={() => copyBugReport(crashReport.body)}>
                {copiedReport ? "Copied!" : "Copy Bug Report"}
              </Button>
              <Tooltip title="Submitting an issue to GitHub really helps us improve the game!">
                <Button
                  component={Link}
                  startIcon={<GitHubIcon />}
                  color="info"
                  sx={{ px: 2 }}
                  href={crashReport.issueUrl ?? newIssueUrl}
                  target={"_blank"}
                >
                  Submit Issue to GitHub
                </Button>
              </Tooltip>
            </Box>
          </Paper>
        </>
      )}
    </Box>
  );
}
