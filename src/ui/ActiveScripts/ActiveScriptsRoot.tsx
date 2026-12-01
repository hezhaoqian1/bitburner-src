/**
 * Root React Component for the "Active Scripts" UI page. This page displays
 * and provides information about all of the player's scripts that are currently running
 */
import React, { useEffect, useRef, useState } from "react";
import { Box, Button, Tab, Tabs, Tooltip, Typography } from "@mui/material";

import { ActiveScriptsPage } from "./ActiveScriptsPage";
import { RecentScriptsPage } from "./RecentScriptsPage";
import { RecentErrorsPage } from "../../ErrorHandling/RecentErrorsPage";
import { useRerender } from "../React/hooks";
import { GameCycleEvents } from "../../GameCycleEvents";
import { errorModalsAreSuppressed, ErrorState, toggleSuppressErrorModals } from "../../ErrorHandling/ErrorState";
import { ConfirmationModal } from "../React/ConfirmationModal";
import { OptionSwitch } from "../React/OptionSwitch";
import { killAllScripts } from "../../Netscript/killWorkerScript";
import { workerScripts } from "../../Netscript/WorkerScripts";
import { ComplexPage, SimplePage } from "@enums";
import { Router } from "../Router";
import { Settings } from "../../Settings/Settings";

type ActiveScriptsTab = ComplexPage.ActiveScripts | SimplePage.RecentlyKilledScripts | SimplePage.RecentErrors;

export type ComponentProps = {
  page: ActiveScriptsTab;
  serverName?: string;
};

function getHeaderFingerprint(trackScriptCount: boolean): string {
  const suppressSetting = Settings.SuppressErrorModals ? 1 : 0;
  const suppressed = !Settings.SuppressErrorModals && errorModalsAreSuppressed() ? 1 : 0;
  const preventUntilMs = ErrorState.PreventModalsUntil.getTime();
  const runningState = trackScriptCount ? workerScripts.size : workerScripts.size > 0 ? 1 : 0;
  return `${ErrorState.UnreadErrors}|${suppressSetting}|${suppressed}|${preventUntilMs}|${runningState}`;
}

export function ActiveScriptsRoot({ page, serverName }: ComponentProps): React.ReactElement {
  const [tab, setTab] = useState<ActiveScriptsTab>(page);
  const [killAllOpen, setKillAllOpen] = useState(false);
  const rerender = useRerender();

  const suppressed = !Settings.SuppressErrorModals && errorModalsAreSuppressed();
  const preventUntilMs = suppressed ? ErrorState.PreventModalsUntil.getTime() : 0;
  const killAllOpenRef = useRef(killAllOpen);
  killAllOpenRef.current = killAllOpen;
  const headerFingerprint = getHeaderFingerprint(killAllOpen);
  const lastFingerprintRef = useRef(headerFingerprint);
  lastFingerprintRef.current = headerFingerprint;

  useEffect(() => {
    if (ErrorState.UnreadErrors > 0) {
      setTab(SimplePage.RecentErrors);
      Router.toPage(SimplePage.RecentErrors);
    }
  }, []);

  useEffect(() => {
    const checkForUpdate = (): void => {
      if (killAllOpenRef.current && workerScripts.size === 0) {
        setKillAllOpen(false);
      }
      const nextFingerprint = getHeaderFingerprint(killAllOpenRef.current);
      if (nextFingerprint !== lastFingerprintRef.current) {
        lastFingerprintRef.current = nextFingerprint;
        rerender();
      }
    };
    const unsubscribeError = ErrorState.ErrorUpdate.subscribe(rerender);
    const unsubscribeCycle = GameCycleEvents.subscribe(checkForUpdate);
    checkForUpdate();
    return () => {
      unsubscribeError();
      unsubscribeCycle();
    };
  }, [rerender]);

  const runningScriptCount = workerScripts.size;
  const hasRunningScripts = runningScriptCount > 0;

  useEffect(() => {
    if (killAllOpen && runningScriptCount === 0) {
      setKillAllOpen(false);
    }
  }, [killAllOpen, runningScriptCount]);

  useEffect(() => {
    if (!suppressed) return;
    const remainingMs = preventUntilMs - Date.now();
    if (remainingMs <= 0) {
      rerender();
      return;
    }
    if (remainingMs > 0x7fffffff) return;
    const timeoutId = setTimeout(rerender, remainingMs + 50);
    return () => clearTimeout(timeoutId);
  }, [suppressed, preventUntilMs, rerender]);

  function handleChange(
    __event: React.SyntheticEvent | null,
    tab: ComplexPage.ActiveScripts | SimplePage.RecentlyKilledScripts | SimplePage.RecentErrors,
  ): void {
    setTab(tab);
    if (tab === ComplexPage.ActiveScripts) {
      Router.toPage(tab, {});
    } else {
      Router.toPage(tab);
    }
  }

  function errorTabText(): string {
    if (!ErrorState.UnreadErrors || tab === SimplePage.RecentErrors) {
      return "Recent Errors";
    }
    return `Recent Errors (${ErrorState.UnreadErrors})`;
  }

  return (
    <>
      <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 1, pr: { md: "200px" } }}>
        <Tabs
          value={tab}
          onChange={handleChange}
          sx={{
            minHeight: "fit-content",
            "& .MuiButtonBase-root.MuiTab-root": {
              margin: 0,
              padding: "10px",
              whiteSpace: "pre",
              minHeight: "40px",
            },
          }}
        >
          <Tab label={"Active"} value={ComplexPage.ActiveScripts} />
          <Tab label={"Recently Killed"} value={SimplePage.RecentlyKilledScripts} />
          <Tab label={errorTabText()} value={SimplePage.RecentErrors} />
        </Tabs>
        {Settings.SuppressErrorModals ? (
          <div style={{ width: "15%" }}></div>
        ) : (
          <OptionSwitch
            checked={suppressed}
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
            wrapperStyles={{ marginLeft: "20px" }}
          />
        )}
        <Tooltip
          title={hasRunningScripts ? "Stop all running scripts across all servers" : "No scripts are currently running"}
        >
          <span>
            <Button color="error" disabled={!hasRunningScripts} onClick={() => setKillAllOpen(true)} sx={{ margin: 0 }}>
              Kill All Scripts
            </Button>
          </span>
        </Tooltip>
      </Box>

      <ConfirmationModal
        open={killAllOpen}
        onClose={() => setKillAllOpen(false)}
        onConfirm={() => {
          setKillAllOpen(false);
          killAllScripts();
          rerender();
        }}
        confirmationText={
          <Typography sx={{ mb: 1.5 }}>
            Kill all <b>{runningScriptCount}</b> running script{runningScriptCount === 1 ? "" : "s"} across all servers?
            This stops all active scripts immediately.
          </Typography>
        }
        additionalButton={
          <Button sx={{ ml: 1 }} onClick={() => setKillAllOpen(false)}>
            Cancel
          </Button>
        }
      />

      {tab === ComplexPage.ActiveScripts && <ActiveScriptsPage serverName={serverName} />}
      {tab === SimplePage.RecentlyKilledScripts && <RecentScriptsPage />}
      {tab === SimplePage.RecentErrors && <RecentErrorsPage />}
    </>
  );
}
