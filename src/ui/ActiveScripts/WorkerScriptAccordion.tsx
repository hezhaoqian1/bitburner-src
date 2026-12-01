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
  const hasOnlineTime = scriptRef.onlineRunningTime > 0 && Number.isFinite(scriptRef.onlineRunningTime);
  const onlineMps = hasOnlineTime ? scriptRef.onlineMoneyMade / scriptRef.onlineRunningTime : 0;
  const onlineEps = hasOnlineTime ? scriptRef.onlineExpGained / scriptRef.onlineRunningTime : 0;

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
              <Typography className={classes.anywhere}>└ Args: {arrayToString(scriptRef.args)}</Typography>
            </TableCell>
          </TableRow>
          <TableRow>
            <TableCell className={classes.noborder}>
              <Typography>└ Online Time:</Typography>
            </TableCell>
            <TableCell className={classes.noborder}>
              <Typography>{convertTimeMsToTimeElapsedString(scriptRef.onlineRunningTime * 1e3)}</Typography>
            </TableCell>
          </TableRow>
          <TableRow>
            <TableCell className={classes.noborder}>
              <Typography>└ Offline Time:</Typography>
            </TableCell>
            <TableCell className={classes.noborder}>
              <Typography>{convertTimeMsToTimeElapsedString(scriptRef.offlineRunningTime * 1e3)}</Typography>
            </TableCell>
          </TableRow>
          <TableRow>
            <TableCell className={classes.noborder}>
              <Typography>└ Total online production:</Typography>
            </TableCell>
            <TableCell className={classes.noborder} align="left">
              <Typography>
                <Money money={scriptRef.onlineMoneyMade} />
              </Typography>
            </TableCell>
          </TableRow>
          <TableRow>
            <TableCell className={classes.noborder} colSpan={1} />
            <TableCell className={classes.noborder} align="left">
              <Typography>&nbsp;{formatExp(scriptRef.onlineExpGained) + " hacking exp"}</Typography>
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
                <Money money={scriptRef.offlineMoneyMade} />
              </Typography>
            </TableCell>
          </TableRow>
          <TableRow>
            <TableCell className={classes.noborder} colSpan={1} />
            <TableCell className={classes.noborder} align="left">
              <Typography>&nbsp;{formatExp(scriptRef.offlineExpGained) + " hacking exp"}</Typography>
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
      )}) [PID ${resolvedPid}] ${JSON.stringify(args)}`,
    [filename, ramUsage, threads, resolvedPid, args],
  );

  return (
    <>
      <ListItemButton onClick={toggleOpen} component={Paper}>
        <ListItemText primary={<Typography className={classes.breakWord}>{headerText}</Typography>} />
        {open ? <ExpandLess color="primary" /> : <ExpandMore color="primary" />}
      </ListItemButton>
      <Collapse in={open} timeout={0} unmountOnExit>
        {open && <WorkerScriptDetails workerScript={workerScript} />}
      </Collapse>
    </>
  );
});
