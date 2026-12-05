import React, { useEffect, useState } from "react";
import { makeStyles } from "tss-react/mui";
import { type ErrorRecord, ErrorState } from "./ErrorState";
import { useRerender } from "../ui/React/hooks";
import { Box, Button, Paper, TextField, Tooltip, Typography } from "@mui/material";
import { Theme } from "@mui/material/styles";

function formatErrorTime(time: Date): string {
  return time instanceof Date && !Number.isNaN(time.getTime()) ? time.toLocaleString() : "Unknown";
}

export function RecentErrorsPage(): React.ReactElement {
  const rerender = useRerender();
  const [filter, setFilter] = useState("");

  React.useEffect(() => {
    const clearSubscription = ErrorState.ErrorUpdate.subscribe(rerender);
    ErrorState.UnreadErrors = 0;
    return () => {
      clearSubscription();
      ErrorState.UnreadErrors = 0;
    };
  }, [rerender]);

  useEffect(() => {
    ErrorState.Errors.forEach((error) => {
      error.unread = false; // Mark all errors as read when the page is loaded
    });
  }, []);

  const { classes } = useStyles();

  const showError = (error: ErrorRecord): void => {
    ErrorState.ErrorUpdate.emit({ ...error, force: true });
  };

  const clearErrors = (): void => {
    ErrorState.Errors.length = 0;
    ErrorState.UnreadErrors = 0;
    ErrorState.ActiveError = null;
    rerender();
  };

  const formatMessage = (message: string): string => {
    /**
     * - Add a zero-width space after each slash to allow clean wrapping.
     * - Replace 2+ newline characters with only 1 newline character to reduce the number of empty lines.
     */
    return message.replaceAll("/", "/\u200B").replaceAll(/\n{2,}/g, "\n");
  };

  const normalizedFilter = filter.trim().toLowerCase();
  const filteredErrors =
    normalizedFilter === ""
      ? ErrorState.Errors
      : ErrorState.Errors.filter(
          (e) =>
            e.message.toLowerCase().includes(normalizedFilter) ||
            e.scriptName.toLowerCase().includes(normalizedFilter) ||
            e.server.toLowerCase().includes(normalizedFilter) ||
            e.errorType.toLowerCase().includes(normalizedFilter),
        );

  return (
    <Box sx={{ pr: { md: "200px" }, mt: 1, boxSizing: "border-box" }}>
      {ErrorState.Errors.length === 0 ? (
        <Paper sx={{ p: 1.5, my: 1 }}>
          <Typography color="secondary">No recent script errors.</Typography>
        </Paper>
      ) : (
        <>
          <Box
            sx={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: 1,
              mb: 1,
            }}
          >
            <Typography variant="body2" color="secondary">
              Click any error row to inspect its full stack trace.
            </Typography>
            <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 1 }}>
              <TextField
                size="small"
                placeholder="Filter by message, script, server, or type..."
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                sx={{ minWidth: 280 }}
                InputProps={{
                  spellCheck: false,
                  endAdornment:
                    filter !== "" ? (
                      <Button size="small" onClick={() => setFilter("")}>
                        Clear
                      </Button>
                    ) : undefined,
                }}
              />
              <Button size="small" color="error" onClick={clearErrors}>
                Clear Errors
              </Button>
            </Box>
          </Box>
          {filteredErrors.length === 0 ? (
            <Paper sx={{ p: 1.5, my: 1 }}>
              <Typography color="secondary">No errors match &quot;{filter}&quot;.</Typography>
            </Paper>
          ) : (
            <Typography
              component="div"
              sx={{ maxHeight: "calc(100vh - 160px)", overflowY: "auto", scrollbarWidth: "thin" }}
            >
              <table className={classes.errorTable}>
                <thead>
                  <tr>
                    <th className={classes.cellText}>Count</th>
                    <th className={classes.cellText}>Type</th>
                    <th className={classes.cellText}>Message</th>
                    <th className={classes.cellText}>Script</th>
                    <th className={classes.cellText}>Server</th>
                    <th className={classes.cellText}>Time</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredErrors.map((e) => (
                    <tr
                      key={e.id}
                      className={classes.errorRow}
                      tabIndex={0}
                      onClick={() => showError(e)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          showError(e);
                        }
                      }}
                    >
                      <td className={classes.cellText}>
                        <div className={classes.xsmall}>{e.occurrences}</div>
                      </td>
                      <td className={classes.cellText}>
                        <div className={classes.xsmall}>{e.errorType}</div>
                      </td>
                      <td>
                        <div className={classes.errorText}>{formatMessage(e.message)}</div>
                      </td>
                      <td className={classes.cellText}>
                        <div className={classes.small}>
                          <Tooltip title={<>{formatMessage(e.scriptName)}</>}>
                            <div style={{ textOverflow: "ellipsis", overflow: "hidden", whiteSpace: "nowrap" }}>
                              {formatMessage(e.scriptName)}
                            </div>
                          </Tooltip>
                        </div>
                      </td>
                      <td className={classes.cellText}>
                        <div className={classes.xsmall}>{e.server || "unknown"}</div>
                      </td>
                      <td className={classes.cellText}>
                        <div className={classes.xsmall}>{formatErrorTime(e.time)}</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Typography>
          )}
        </>
      )}
    </Box>
  );
}

const useStyles = makeStyles()((theme: Theme) => ({
  errorTable: {
    width: "100%",
    maxWidth: "100%",
    borderCollapse: "collapse",
  },
  errorRow: {
    cursor: "pointer",
    borderTop: `1px solid ${theme.colors.button}`,
    "&:hover": {
      backgroundColor: theme.colors.button,
    },
  },
  cellText: {
    verticalAlign: "top",
    padding: "4px",
    textAlign: "left",
  },
  errorText: {
    margin: "4px",
    color: theme.colors.primary,
    textOverflow: "ellipsis",
    whiteSpace: "pre-wrap",
    lineHeight: 1.1,
    // The unprefixed line-clamp property currently requires players to use experimental browser flags.
    lineClamp: "6",
    // Use the prefixed properties for compatibility.
    display: "-webkit-box",
    WebkitLineClamp: 6,
    WebkitBoxOrient: "vertical",
    overflow: "hidden",
  },
  xsmall: {
    maxWidth: "110px",
    fontSize: "14px",
    lineHeight: 1.2,
  },
  small: {
    maxWidth: "200px",
  },
}));
