/**
 * React Component for displaying a single WorkerScript's info as an
 * Accordion element
 */
import * as React from "react";

import { formatExp, formatThreads } from "../formatNumber";

import Table from "@mui/material/Table";
import TableCell from "@mui/material/TableCell";
import TableRow from "@mui/material/TableRow";
import TableBody from "@mui/material/TableBody";
import Box from "@mui/material/Box";
import Paper from "@mui/material/Paper";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import ListItemButton from "@mui/material/ListItemButton";
import ListItemText from "@mui/material/ListItemText";
import { makeStyles } from "tss-react/mui";
import Collapse from "@mui/material/Collapse";
import ExpandLess from "@mui/icons-material/ExpandLess";
import ExpandMore from "@mui/icons-material/ExpandMore";

import { convertTimeMsToTimeElapsedString } from "../../utils/StringHelperFunctions";
import { arrayToString } from "../../utils/helpers/ArrayHelpers";
import { Money } from "../React/Money";
import { MoneyRate } from "../React/MoneyRate";
import { RecentScript } from "../../Netscript/RecentScripts";
import { LogBoxEvents } from "../React/LogBoxManager";

const useStyles = makeStyles()({
  noborder: {
    borderBottom: "none",
  },
  anywhere: {
    overflowWrap: "anywhere",
  },
});

interface IProps {
  recentScript: RecentScript;
}

function safeNonNegFinite(val: number): number {
  return Number.isFinite(val) && val > 0 ? val : 0;
}

function safeFinite(val: number): number {
  return Number.isFinite(val) ? val : 0;
}

function formatArgsSafe(args: unknown[]): string {
  if (args.length === 0) {
    return "";
  }
  try {
    return ` ${JSON.stringify(args)}`;
  } catch {
    try {
      return ` ${arrayToString(args)}`;
    } catch {
      return " [unserializable args]";
    }
  }
}

function RecentScriptDetails({ recentScript }: IProps): React.ReactElement {
  const { classes } = useStyles();
  const runningScript = recentScript.runningScript;

  // Calculations for script stats
  const safeOnlineTime = safeNonNegFinite(runningScript.onlineRunningTime);
  const safeOfflineTime = safeNonNegFinite(runningScript.offlineRunningTime);
  const safeOnlineTimeMs = Number.isFinite(safeOnlineTime * 1e3) ? safeOnlineTime * 1e3 : 0;
  const safeOfflineTimeMs = Number.isFinite(safeOfflineTime * 1e3) ? safeOfflineTime * 1e3 : 0;
  const safeOnlineMoney = safeFinite(runningScript.onlineMoneyMade);
  const safeOnlineExp = safeFinite(runningScript.onlineExpGained);
  const safeOfflineMoney = safeFinite(runningScript.offlineMoneyMade);
  const safeOfflineExp = safeFinite(runningScript.offlineExpGained);
  const rawOnlineMps = safeOnlineTime > 0 ? safeOnlineMoney / safeOnlineTime : 0;
  const rawOnlineEps = safeOnlineTime > 0 ? safeOnlineExp / safeOnlineTime : 0;
  const onlineMps = Number.isFinite(rawOnlineMps) ? rawOnlineMps : 0;
  const onlineEps = Number.isFinite(rawOnlineEps) ? rawOnlineEps : 0;

  function logClickHandler(): void {
    LogBoxEvents.emit(runningScript);
  }

  return (
    <Box mx={6}>
      <Table padding="none" size="small">
        <TableBody>
          <TableRow>
            <TableCell className={classes.noborder}>
              <Typography>└ Threads:</Typography>
            </TableCell>
            <TableCell className={classes.noborder}>
              <Typography>{formatThreads(runningScript.threads)}</Typography>
            </TableCell>
          </TableRow>
          <TableRow>
            <TableCell className={classes.noborder} colSpan={2}>
              <Typography className={classes.anywhere}>
                └ Args: {formatArgsSafe(runningScript.args).trim() || "[]"}
              </Typography>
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
    </Box>
  );
}

export function RecentScriptAccordion(props: IProps): React.ReactElement {
  const { classes } = useStyles();
  const [open, setOpen] = React.useState(false);
  const recentScript = props.recentScript;
  const runningScript = recentScript.runningScript;
  const argsText = formatArgsSafe(runningScript.args);
  const deathTimeMs =
    recentScript.timeOfDeath instanceof Date && !Number.isNaN(recentScript.timeOfDeath.getTime())
      ? recentScript.timeOfDeath.getTime()
      : Date.now();
  const rawElapsed = Date.now() - deathTimeMs;
  const elapsedMs = Number.isFinite(rawElapsed) && rawElapsed > 0 ? rawElapsed : 0;

  return (
    <>
      <ListItemButton aria-expanded={open} onClick={() => setOpen((old) => !old)} component={Paper}>
        <ListItemText
          primary={
            <Typography className={classes.anywhere}>
              └ {runningScript.server}: {runningScript.filename} -t {formatThreads(runningScript.threads)}
              {argsText} (died {convertTimeMsToTimeElapsedString(elapsedMs)} ago)
            </Typography>
          }
        />
        {open ? <ExpandLess color="primary" /> : <ExpandMore color="primary" />}
      </ListItemButton>
      <Collapse in={open} timeout={0} unmountOnExit>
        {open && <RecentScriptDetails recentScript={recentScript} />}
      </Collapse>
    </>
  );
}
