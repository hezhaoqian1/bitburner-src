import type { ToastVariant } from "@enums";

import React, { useEffect } from "react";
import { useSnackbar, SnackbarProvider as SB } from "notistack";
import { makeStyles } from "tss-react/mui";
import { EventEmitter } from "../../utils/EventEmitter";
import Alert from "@mui/material/Alert";
import Paper from "@mui/material/Paper";
import { logBoxBaseZIndex } from "./Constants";

interface IProps {
  children: React.ReactNode | React.ReactNode[];
}
const useStyles = makeStyles()({
  snackbar: {
    // Log popup z-index increments, so let's add a padding to be well above them.
    zIndex: `${logBoxBaseZIndex + 1000} !important`,

    "& .MuiAlert-icon": {
      alignSelf: "center",
    },
  },
});

export function SnackbarProvider(props: IProps): React.ReactElement {
  const { classes } = useStyles();
  return (
    <SB
      dense
      maxSnack={9}
      anchorOrigin={{ horizontal: "right", vertical: "bottom" }}
      classes={{ containerRoot: classes.snackbar }}
    >
      {props.children}
    </SB>
  );
}

export const SnackbarEvents = new EventEmitter<[string | React.ReactNode, ToastVariant, number | null]>();

const DEFAULT_SNACKBAR_DURATION_MS = 2000;
const MAX_TIMEOUT_MS = 2_147_483_647;

function normalizeSnackbarDuration(duration: number | null): number | null {
  if (duration === null || duration === Number.POSITIVE_INFINITY) {
    return null;
  }
  if (!Number.isFinite(duration) || duration < 0) {
    return DEFAULT_SNACKBAR_DURATION_MS;
  }
  return Math.min(MAX_TIMEOUT_MS, duration);
}

export function Snackbar({ hidden }: { hidden: boolean }): React.ReactElement {
  const { enqueueSnackbar, closeSnackbar } = useSnackbar();

  useEffect(() => {
    if (hidden) return;
    return SnackbarEvents.subscribe((s, variant, duration) => {
      enqueueSnackbar(<Alert severity={variant}>{s}</Alert>, {
        content: (k, m) => (
          <Paper
            key={k}
            sx={{ cursor: "pointer" }}
            onClick={(event) => {
              const selection = window.getSelection();
              if (selection && selection.toString().length > 0) {
                return;
              }
              const targetEl =
                event.target instanceof Element
                  ? event.target
                  : event.target instanceof Node
                  ? event.target.parentElement
                  : null;
              if (targetEl?.closest("button, a, input, select, textarea, label, [role='button']")) {
                return;
              }
              closeSnackbar(k);
            }}
          >
            {m}
          </Paper>
        ),
        variant: variant,
        autoHideDuration: normalizeSnackbarDuration(duration),
      });
    });
  }, [closeSnackbar, enqueueSnackbar, hidden]);
  return <></>;
}
