import React, { useEffect } from "react";
import { Box, Grid, Paper, Table, TableBody, TableCell, TableRow, Typography } from "@mui/material";

import { Go, GoEvents } from "../Go";
import { getScore } from "../boardAnalysis/scoring";
import { GoGameboard } from "./GoGameboard";
import { boardStyles } from "../boardState/goStyles";
import { useRerender } from "../../ui/React/hooks";
import { getBonusText } from "../effects/effect";
import { GoScoreSummaryTable } from "./GoScoreSummaryTable";
import { getRecordKeys } from "../../Types/Record";
import { GoOpponent } from "@enums";

export const GoStatusPage = (): React.ReactElement => {
  const rerender = useRerender();
  useEffect(() => GoEvents.subscribe(rerender), [rerender]);

  const { classes } = boardStyles({});
  const score = getScore(Go.currentGame);
  const opponent = Go.currentGame.ai;
  const playedOpponentList = getRecordKeys(Go.stats).filter((o) => o !== GoOpponent.none);

  return (
    <Box sx={{ maxWidth: "100%" }}>
      <Grid container spacing={1}>
        <Grid item>
          <div className={classes.statusPageScore}>
            <Typography variant="h5">Current Subnet:</Typography>
            <GoScoreSummaryTable score={score} opponent={opponent} />
          </div>
        </Grid>
        <Grid item>
          <div className={classes.statusPageGameboard}>
            <GoGameboard
              boardState={Go.currentGame}
              traditional={false}
              clickHandler={(x, y) => ({ x, y })}
              hover={false}
            />
          </div>
        </Grid>
      </Grid>
      <br />
      <Typography variant="h5">Summary of All Subnet Boosts:</Typography>
      <br />
      {playedOpponentList.length === 0 ? (
        <Paper sx={{ p: 2, maxWidth: "68ch" }}>
          <Typography variant="body2" color="secondary">
            No faction subnet boosts yet. Complete a match against a faction on the IPvGO Subnet tab to earn passive
            stat multipliers.
          </Typography>
        </Paper>
      ) : (
        <Box sx={{ maxWidth: "100%", overflowX: "auto" }}>
          <Table sx={{ display: "table", mb: 1, width: "100%", maxWidth: "550px" }}>
            <TableBody>
              <TableRow>
                <TableCell className={classes.cellNone}>
                  <strong>Faction:</strong>
                </TableCell>
                <TableCell className={classes.cellNone}>
                  <strong>Effect:</strong>
                </TableCell>
              </TableRow>
              {playedOpponentList.map((faction) => {
                return (
                  <TableRow key={faction}>
                    <TableCell className={classes.cellNone}>
                      <br />
                      <span>{faction}:</span>
                    </TableCell>
                    <TableCell className={classes.cellNone}>
                      <br />
                      <strong className={classes.keyText}>{getBonusText(faction)}</strong>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Box>
      )}
    </Box>
  );
};
