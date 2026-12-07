/**
 * React Component for displaying a single WorkerScript's info as an
 * Accordion element
 */
import * as React from "react";

import { formatExp, formatThreads, formatRam } from "../formatNumber";

import Table from "@mui/material/Table";
import TableCell from "@mui/material/TableCell";
import TableRow from "@mui/material/TableRow";
import TableBody from "@mui/material/TableBody";
import Button from "@mui/material/Button";
import Box from "@mui/material/Box";
import Paper from "@mui/material/Paper";
import Typography from "@mui/material/Typography";
import Tooltip from "@mui/material/Tooltip";
import IconButton from "@mui/material/IconButton";
import DeleteIcon from "@mui/icons-material/Delete";
import ListItemButton from "@mui/material/ListItemButton";
import ListItemText from "@mui/material/ListItemText";
import { makeStyles } from "tss-react/mui";

import Collapse from "@mui/material/Collapse";
import ExpandLess from "@mui/icons-material/ExpandLess";
import ExpandMore from "@mui/icons-material/ExpandMore";

import { killWorkerScriptByPid } from "../../Netscript/killWorkerScript";
import type { WorkerScript } from "../../Netscript/WorkerScript";
import type { ScriptFilePath } from "../../Paths/ScriptFilePath";
import type { ScriptArg } from "@nsdefs";

import { dialogBoxCreate } from "../React/DialogBox";
import { LogBoxEvents } from "../React/LogBoxManager";
import { convertTimeMsToTimeElapsedString } from "../../utils/StringHelperFunctions";
import { arrayToString } from "../../utils/helpers/ArrayHelpers";
import { Money } from "../React/Money";
import { MoneyRate } from "../React/MoneyRate";
import { useRerender } from "../React/hooks";

const useStyles = makeStyles()({
  noborder: {
    borderBottom: "none",
  },
  breakWord: {
    overflowWrap: "break-word",
  },
  anywhere: {
    overflowWrap: "anywhere",
  },
});

interface IProps {
  workerScript: WorkerScript;
  pid?: number;
  filename: ScriptFilePath;
  ramUsage: number;
  threads: number;
  args: ScriptArg[];
}

function safeNonNegFinite(val: number): number {
  return Number.isFinite(val) && val > 0 ? val : 0;
}

function safeFinite(val: number): number {
  return Number.isFinite(val) ? val : 0;
}

function formatArgsSafe(args: unknown[]): string {
  if (args.length === 0) {
    return "[]";
  }
  try {
    return JSON.stringify(args);
  } catch {
    try {
      return arrayToString(args) || "[]";
    } catch {
      return "[unserializable args]";
    }
  }
}

function WorkerScriptDetails({ workerScript }: { workerScript: WorkerScript }): React.ReactElement {
  // Poll live script stats ONLY while this script accordion is expanded
  useRerender(400);
  const { classes } = useStyles();
  const scriptRef = workerScript.scriptRef;

  function logClickHandler(): void {
    LogBoxEvents.emit(scriptRef);
  }

  function killScriptClickHandler(): void {
    if (killWorkerScriptByPid(scriptRef.pid)) dialogBoxCreate("Killing script");
  }

  // Calculations for script stats
  const safeOnlineTime = safeNonNegFinite(scriptRef.onlineRunningTime);
  const safeOfflineTime = safeNonNegFinite(scriptRef.offlineRunningTime);
  const safeOnlineTimeMs = Number.isFinite(safeOnlineTime * 1e3) ? safeOnlineTime * 1e3 : 0;
  const safeOfflineTimeMs = Number.isFinite(safeOfflineTime * 1e3) ? safeOfflineTime * 1e3 : 0;
  const safeOnlineMoney = safeFinite(scriptRef.onlineMoneyMade);
  const safeOnlineExp = safeFinite(scriptRef.onlineExpGained);
  const safeOfflineMoney = safeFinite(scriptRef.offlineMoneyMade);
  const safeOfflineExp = safeFinite(scriptRef.offlineExpGained);
  const rawOnlineMps = safeOnlineTime > 0 ? safeOnlineMoney / safeOnlineTime : 0;
  const rawOnlineEps = safeOnlineTime > 0 ? safeOnlineExp / safeOnlineTime : 0;
  const onlineMps = Number.isFinite(rawOnlineMps) ? rawOnlineMps : 0;
  const onlineEps = Number.isFinite(rawOnlineEps) ? rawOnlineEps : 0;

  return (
    <Box mx={6}>
      <Table padding="none" size="small">
        <TableBody>
          <TableRow>
            <TableCell className={classes.noborder}>
              <Typography>└ PID:</Typography>
            </TableCell>
            <TableCell className={classes.noborder}>
              <Typography>{scriptRef.pid}</Typography>
            </TableCell>
          </TableRow>
          <TableRow>
            <TableCell className={classes.noborder}>
              <Typography>└ Threads:</Typography>
            </TableCell>
            <TableCell className={classes.noborder}>
              <Typography>
                {formatThreads(scriptRef.threads)} {`(${formatRam(scriptRef.ramUsage)} each)`}
              </Typography>
            </TableCell>
          </TableRow>
          <TableRow>
            <TableCell className={classes.noborder} colSpan={2}>
              <Typography className={classes.anywhere}>└ Args: {formatArgsSafe(scriptRef.args)}</Typography>
            </TableCell>
          </TableRow>
          <TableRow>
            <TableCell className={classes.noborder}>
              <Typography>└ Online Time:</Typography>
            </TableCell>
            <TableCell className={classes.noborder}>
              <Typography>{convertTimeMsToTimeElapsedString(safeOnlineTimeMs)}</Typography>
            </TableCell>
          </TableRow>
          <TableRow>
            <TableCell className={classes.noborder}>
              <Typography>└ Offline Time:</Typography>
            </TableCell>
            <TableCell className={classes.noborder}>
              <Typography>{convertTimeMsToTimeElapsedString(safeOfflineTimeMs)}</Typography>
            </TableCell>
          </TableRow>
          <TableRow>
            <TableCell className={classes.noborder}>
              <Typography>└ Total online production:</Typography>
            </TableCell>
            <TableCell className={classes.noborder} align="left">
              <Typography>
                <Money money={safeOnlineMoney} />
              </Typography>
            </TableCell>
          </TableRow>
          <TableRow>
            <TableCell className={classes.noborder} colSpan={1} />
            <TableCell className={classes.noborder} align="left">
              <Typography>&nbsp;{formatExp(safeOnlineExp) + " hacking exp"}</Typography>
            </TableCell>
          </TableRow>

          <TableRow>
            <TableCell className={classes.noborder}>
              <Typography>└ Online production rate:</Typography>
            </TableCell>
            <TableCell className={classes.noborder} align="left">
              <Typography>
                <MoneyRate money={onlineMps} />
              </Typography>
            </TableCell>
          </TableRow>
          <TableRow>
            <TableCell className={classes.noborder} colSpan={1} />
            <TableCell className={classes.noborder} align="left">
              <Typography>&nbsp;{formatExp(onlineEps) + " hacking exp / sec"}</Typography>
            </TableCell>
          </TableRow>

          <TableRow>
            <TableCell className={classes.noborder}>
              <Typography>└ Total offline production:</Typography>
            </TableCell>
            <TableCell className={classes.noborder} align="left">
              <Typography>
                <Money money={safeOfflineMoney} />
              </Typography>
            </TableCell>
          </TableRow>
          <TableRow>
            <TableCell className={classes.noborder} colSpan={1} />
            <TableCell className={classes.noborder} align="left">
              <Typography>&nbsp;{formatExp(safeOfflineExp) + " hacking exp"}</Typography>
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>

      <Button onClick={logClickHandler}>LOG</Button>
      <Tooltip title="Kill script">
        <IconButton aria-label="Kill script" onClick={killScriptClickHandler}>
          <DeleteIcon color="error" />
        </IconButton>
      </Tooltip>
    </Box>
  );
}

export const WorkerScriptAccordion = React.memo(function WorkerScriptAccordion({
  workerScript,
  pid,
  filename,
  ramUsage,
  threads,
  args,
}: IProps): React.ReactElement {
  const { classes } = useStyles();
  const [open, setOpen] = React.useState(false);

  const toggleOpen = React.useCallback(() => setOpen((old) => !old), []);
  const resolvedPid = pid ?? workerScript.pid;
  const headerText = React.useMemo(
    () =>
      `└ ${filename} -t ${formatThreads(threads)} (${formatRam(
        ramUsage * threads,
      )}) [PID ${resolvedPid}] ${formatArgsSafe(args)}`,
    [filename, ramUsage, threads, resolvedPid, args],
  );

  return (
    <>
      <ListItemButton aria-expanded={open} onClick={toggleOpen} component={Paper}>
        <ListItemText primary={<Typography className={classes.breakWord}>{headerText}</Typography>} />
        {open ? <ExpandLess color="primary" /> : <ExpandMore color="primary" />}
      </ListItemButton>
      <Collapse in={open} timeout={0} unmountOnExit>
        {open && <WorkerScriptDetails workerScript={workerScript} />}
      </Collapse>
    </>
  );
});
