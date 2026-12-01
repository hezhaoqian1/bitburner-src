import React, { useEffect, useRef, useState } from "react";
import CloseIcon from "@mui/icons-material/Close";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import Paper from "@mui/material/Paper";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";

import { SimplePage } from "@enums";
import { GameCycleEvents } from "../../GameCycleEvents";
import { Settings } from "../../Settings/Settings";
import { useRerender } from "../../ui/React/hooks";
import { Router } from "../../ui/Router";
import {
  dismissPostResetBanner,
  getPostResetRecoveryState,
  navigateToRecoveryAction,
  PostResetRecoveryEvents,
  type PostResetRecoveryStep,
} from "../postResetRecovery";

export interface PostResetRecoveryBannerProps {
  variant: "terminal" | "milestones";
}

function StepRow({ step }: { step: PostResetRecoveryStep }): React.ReactElement {
  return (
    <Box
      sx={{
        display: "flex",
        alignItems: "flex-start",
        justifyContent: "space-between",
        gap: 1,
        py: 0.5,
        borderTop: `1px solid ${Settings.theme.welllight}`,
      }}
    >
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Typography
          variant="body2"
          sx={{
            color: step.completed ? "success.main" : "primary.main",
            fontWeight: step.completed ? "normal" : "bold",
          }}
        >
          [{step.completed ? "x" : " "}] {step.title}
        </Typography>
        <Typography variant="body2" color="secondary" sx={{ ml: 2.5 }}>
          {step.detail}
        </Typography>
      </Box>
      <Button
        size="small"
        sx={{ flexShrink: 0, whiteSpace: "nowrap" }}
        onClick={() => navigateToRecoveryAction(step.action)}
      >
        {step.action.label}
      </Button>
    </Box>
  );
}

export function PostResetRecoveryBanner({ variant }: PostResetRecoveryBannerProps): React.ReactElement | null {
  const rerender = useRerender();
  const [terminalExpanded, setTerminalExpanded] = useState(false);
  const [milestonesManualExpanded, setMilestonesManualExpanded] = useState<boolean | null>(null);

  const state = getPostResetRecoveryState();
  const lastFingerprintRef = useRef(state.fingerprint);
  lastFingerprintRef.current = state.fingerprint;

  useEffect(() => {
    const checkForUpdate = (): void => {
      const nextFingerprint = getPostResetRecoveryState().fingerprint;
      if (nextFingerprint !== lastFingerprintRef.current) {
        lastFingerprintRef.current = nextFingerprint;
        rerender();
      }
    };
    const unsubscribeCycle = GameCycleEvents.subscribe(checkForUpdate);
    const unsubscribeRecovery = PostResetRecoveryEvents.subscribe(() => {
      setTerminalExpanded(false);
      setMilestonesManualExpanded(null);
      lastFingerprintRef.current = getPostResetRecoveryState().fingerprint;
      rerender();
    });
    return () => {
      unsubscribeCycle();
      unsubscribeRecovery();
    };
  }, [rerender]);

  if (variant === "terminal") {
    if (!state.showTerminalBanner) {
      return null;
    }

    const reassuranceText =
      state.installedAugCount > 0
        ? `${state.installedAugCount} permanent Aug${state.installedAugCount === 1 ? "" : "s"} active`
        : `${state.savedFavorCount} Saved Favor faction${state.savedFavorCount === 1 ? "" : "s"}`;

    return (
      <Paper
        component="section"
        aria-label="New Run Recovery"
        sx={{
          flexShrink: 0,
          mb: 0.75,
          px: 1.25,
          py: 0.5,
          mr: { md: "200px" },
          borderColor: Settings.theme.primarydark,
        }}
      >
        <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", columnGap: 1.25, rowGap: 0.5 }}>
          <Typography variant="body2" color="primary" sx={{ fontWeight: "bold", whiteSpace: "nowrap" }}>
            New Run Recovery ({state.completedCount}/{state.totalSteps})
          </Typography>
          <Typography variant="body2" color="secondary" sx={{ whiteSpace: "nowrap" }}>
            {reassuranceText}
          </Typography>
          {state.nextStep && (
            <Typography variant="body2" sx={{ color: "warning.main" }}>
              Next: {state.nextStep.title}
            </Typography>
          )}
          <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, ml: "auto" }}>
            {state.nextStep && (
              <Button
                size="small"
                sx={{ py: 0.25 }}
                onClick={() => {
                  if (state.nextStep) {
                    navigateToRecoveryAction(state.nextStep.action);
                  }
                }}
              >
                {state.nextStep.action.label}
              </Button>
            )}
            <Button
              size="small"
              sx={{ py: 0.25 }}
              aria-expanded={terminalExpanded}
              onClick={() => setTerminalExpanded((prev) => !prev)}
            >
              {terminalExpanded ? "Hide" : "Steps"}
            </Button>
            <Tooltip title="Dismiss for this reset">
              <IconButton
                size="small"
                aria-label="Dismiss for this reset"
                onClick={dismissPostResetBanner}
                sx={{ p: 0.25 }}
              >
                <CloseIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          </Box>
        </Box>
        {terminalExpanded && (
          <Box sx={{ mt: 0.75 }}>
            {state.steps.map((step) => (
              <StepRow key={step.id} step={step} />
            ))}
          </Box>
        )}
      </Paper>
    );
  }

  // variant === "milestones"
  if (!state.hasProgress) {
    return null;
  }

  const isExpanded = state.allComplete ? milestonesManualExpanded === true : milestonesManualExpanded !== false;

  return (
    <Paper sx={{ p: 1.5, my: 2 }}>
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 1 }}>
        <Typography variant="h6" sx={{ color: state.allComplete ? "success.main" : "primary.main" }}>
          {state.allComplete
            ? `New Run Quick Start — Complete (${state.completedCount}/${state.totalSteps})`
            : `New Run Quick Start (${state.completedCount}/${state.totalSteps})`}
        </Typography>
        <Box sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
          <Button size="small" onClick={() => Router.toPage(SimplePage.Terminal)}>
            Terminal
          </Button>
          <Button size="small" aria-expanded={isExpanded} onClick={() => setMilestonesManualExpanded(!isExpanded)}>
            {isExpanded ? "Hide" : "Show"}
          </Button>
        </Box>
      </Box>
      {isExpanded && (
        <Box sx={{ mt: 1 }}>
          {state.steps.map((step) => (
            <StepRow key={step.id} step={step} />
          ))}
        </Box>
      )}
    </Paper>
  );
}

/** Memoized wrapper so Terminal output updates never cause unnecessary recovery banner renders. */
export const TerminalPostResetRecoveryBanner = React.memo(
  function TerminalPostResetRecoveryBanner(): React.ReactElement | null {
    return <PostResetRecoveryBanner variant="terminal" />;
  },
);
