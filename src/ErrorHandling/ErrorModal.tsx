import React, { useEffect, useRef, useState } from "react";
import { makeStyles } from "tss-react/mui";
import { Modal } from "../ui/React/Modal";
import { Box, Button, Tooltip, Typography } from "@mui/material/";
import { errorModalsAreSuppressed, type ErrorRecord, ErrorState, toggleSuppressErrorModals } from "./ErrorState";
import { Router } from "../ui/Router";
import { SimplePage, ToastVariant } from "@enums";
import { useRerender } from "../ui/React/hooks";
import { OptionSwitch } from "../ui/React/OptionSwitch";
import { LogBoxEvents } from "../ui/React/LogBoxManager";
import { recentScripts } from "../Netscript/RecentScripts";
import { workerScripts } from "../Netscript/WorkerScripts";
import { SnackbarEvents } from "../ui/React/Snackbar";
import { Settings } from "../Settings/Settings";

export function ErrorModal(): React.ReactElement {
  const { classes } = useStyles();
  const rerender = useRerender();
  const [error, setError] = useState<ErrorRecord | null>(ErrorState.ActiveError);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    setCopied(false);
    setCopyError(null);
  }, [error]);

  useEffect(() => {
    const listener = (newError: ErrorRecord) => {
      if (newError.force || (Router.page() !== SimplePage.RecentErrors && !errorModalsAreSuppressed())) {
        setError(newError);
        rerender();
      } else {
        ErrorState.ActiveError = null;
        setError(null);
      }
    };
    return ErrorState.ErrorUpdate.subscribe(listener);
  }, [rerender]);

  const onClose = (force = false): void => {
    ErrorState.ActiveError && (ErrorState.ActiveError.unread = false);

    if (force || errorModalsAreSuppressed()) {
      ErrorState.ActiveError = null;
      setError(null);
    } else {
      const nextError = ErrorState.Errors.find((e) => e.unread) ?? null;
      ErrorState.ActiveError = nextError;
      setError(nextError);
    }
    ErrorState.UnreadErrors = ErrorState.Errors.filter((e) => e.unread).length;
  };

  const viewLogs = (): void => {
    if (error === null) {
      return;
    }
    const matchesErrorTarget = (script: { filename: string; server: string }): boolean =>
      (!error.scriptName || script.filename === error.scriptName) && (!error.server || script.server === error.server);
    const activeCandidate = error.pid !== undefined ? workerScripts.get(error.pid)?.scriptRef : undefined;
    const activeScript = activeCandidate && matchesErrorTarget(activeCandidate) ? activeCandidate : undefined;
    const targetScript =
      activeScript ??
      recentScripts.find((script) => script.runningScript.pid === error.pid && matchesErrorTarget(script.runningScript))
        ?.runningScript;
    if (!targetScript) {
      SnackbarEvents.emit(`No active or recent script found with pid ${error.pid}`, ToastVariant.INFO, 2000);
      return;
    }
    onClose();
    LogBoxEvents.emit(targetScript);
  };

  const goToErrorPage = () => {
    onClose(true);
    Router.toPage(SimplePage.RecentErrors);
  };

  const copyErrorDetails = (): void => {
    if (error === null) {
      return;
    }
    const clipboard = navigator.clipboard;
    if (!clipboard || !("writeText" in clipboard)) {
      setCopyError("Clipboard API is unavailable in this environment.");
      return;
    }
    setCopyError(null);
    const payload = [
      `${error.errorType} ERROR${error.occurrences > 1 ? ` (×${error.occurrences})` : ""}`,
      `Script: ${error.scriptName}`,
      `Server: ${error.server}`,
      `PID: ${error.pid ?? "N/A"}`,
      "",
      error.message,
    ].join("\n");
    try {
      void Promise.resolve(clipboard.writeText(payload)).then(
        () => {
          if (!isMountedRef.current) {
            return;
          }
          setCopied(true);
          if (copyTimerRef.current !== null) {
            clearTimeout(copyTimerRef.current);
          }
          copyTimerRef.current = setTimeout(() => {
            if (!isMountedRef.current) {
              return;
            }
            setCopied(false);
            copyTimerRef.current = null;
          }, 2000);
        },
        () => {
          if (isMountedRef.current) {
            setCopyError("Failed to copy error details to clipboard.");
          }
        },
      );
    } catch {
      setCopyError("Failed to copy error details to clipboard.");
    }
  };

  return (
    <Modal open={!!error} onClose={() => onClose()}>
      {error && (
        <>
          <Typography component="div">
            <h2>
              {error.errorType} ERROR
              {error.occurrences > 1 && (
                <Typography component="span" sx={{ color: "warning.main", ml: 1, fontSize: "0.75em" }}>
                  (×{error.occurrences})
                </Typography>
              )}
            </h2>
            {/* Add a zero-width space after each slash to allow clean wrapping. */}
            <p style={{ whiteSpace: "pre-wrap" }}>{error.message.replaceAll("/", "/\u200B")}</p>
            <p>
              Script: {error.scriptName}
              <br />
              Server: {error.server}
              <br />
              PID: {error.pid ?? "N/A"}
            </p>
            {!Settings.SuppressErrorModals && (
              <OptionSwitch
                checked={errorModalsAreSuppressed()}
                onChange={(newValue) => {
                  toggleSuppressErrorModals(newValue);
                  rerender();
                }}
                text="Suppress error modals (5 min)"
                tooltip={
                  <>
                    If this is set, no error modals will be shown for the next five minutes, and only log errors to the
                    Recent Errors page.
                  </>
                }
              />
            )}
          </Typography>
          {copyError !== null && (
            <Typography variant="body2" sx={{ color: "warning.main", mt: 1 }}>
              {copyError}
            </Typography>
          )}
          <Box className={classes.inlineFlexBox} sx={{ gap: 1, flexWrap: "wrap", mt: 1.5 }}>
            <Button onClick={() => onClose()}>Close</Button>
            <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
              <Button onClick={copyErrorDetails}>{copied ? "Copied!" : "Copy Error"}</Button>
              <Tooltip
                title={error.pid === undefined ? <Typography>No script PID associated with this error</Typography> : ""}
              >
                <span>
                  <Button disabled={error.pid === undefined} onClick={viewLogs}>
                    View Script Logs
                  </Button>
                </span>
              </Tooltip>
              <Button onClick={goToErrorPage}>Errors Page</Button>
            </Box>
          </Box>
        </>
      )}
    </Modal>
  );
}

const useStyles = makeStyles()(() => ({
  inlineFlexBox: {
    display: "inline-flex",
    flexDirection: "row",
    width: "100%",
    justifyContent: "space-between",
  },
}));
