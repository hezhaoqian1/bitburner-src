/**
 * React Component for displaying the total production and production rate
 * of scripts on the 'Active Scripts' UI page
 */
import * as React from "react";

import { Money } from "../React/Money";
import { MoneyRate } from "../React/MoneyRate";
import { formatRam } from "../formatNumber";
import { Player } from "@player";
import { workerScripts } from "../../Netscript/WorkerScripts";
import { GetAllServers } from "../../Server/AllServers";
import { computeActiveFleetSummary, type ActiveFleetSummary } from "./activeScriptsHelpers";

import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";

import { Theme } from "@mui/material/styles";
import { makeStyles } from "tss-react/mui";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableRow from "@mui/material/TableRow";

const useStyles = makeStyles()((theme: Theme) => ({
  cell: {
    borderBottom: "none",
    padding: theme.spacing(1),
    margin: theme.spacing(1),
    whiteSpace: "nowrap",
  },
  size: {
    width: "1px",
  },
}));

interface ScriptProductionProps {
  fleetSummary?: ActiveFleetSummary;
}

export function ScriptProduction({ fleetSummary }: ScriptProductionProps = {}): React.ReactElement {
  const { classes } = useStyles();
  let prodRateSinceLastAug = Player.scriptProdSinceLastAug / (Player.playtimeSinceLastAug / 1000);
  if (!Number.isFinite(prodRateSinceLastAug)) {
    prodRateSinceLastAug = 0;
  }
  const summary = fleetSummary ?? computeActiveFleetSummary(GetAllServers(true), workerScripts.size);

  return (
    <>
      <Table size="small" classes={{ root: classes.size }}>
        <TableBody>
          <TableRow>
            <TableCell component="th" scope="row" classes={{ root: classes.cell }}>
              <Tooltip title="Run-wide average rate calculated from total script income divided by total playtime since your last Augmentation reset (not instantaneous income).">
                <Typography
                  variant="body2"
                  sx={{ cursor: "help", textDecoration: "underline dotted", textUnderlineOffset: "3px" }}
                >
                  Total production since last Augment Installation:
                </Typography>
              </Tooltip>
            </TableCell>
            <TableCell align="left" classes={{ root: classes.cell }}>
              <Typography variant="body2">
                <Money money={Player.scriptProdSinceLastAug} />
              </Typography>
            </TableCell>
            <TableCell align="left" classes={{ root: classes.cell }}>
              <Typography variant="body2">
                (<MoneyRate money={prodRateSinceLastAug} />)
              </Typography>
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>
      <Typography variant="body2" color="secondary" sx={{ px: 1, pb: 0.75 }}>
        Active fleet: <b>{summary.activeScriptCount}</b> script{summary.activeScriptCount === 1 ? "" : "s"} across{" "}
        <b>{summary.activeServerCount}</b> server{summary.activeServerCount === 1 ? "" : "s"} ·{" "}
        {formatRam(summary.usedRam)} / {formatRam(summary.totalRam)} RAM used
      </Typography>
    </>
  );
}
