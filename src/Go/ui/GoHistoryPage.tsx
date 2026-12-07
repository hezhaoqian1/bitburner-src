import React, { useEffect } from "react";
import { Box, Grid, Paper, Table, TableBody, TableCell, TableRow, Tooltip, Typography } from "@mui/material";

import { GoOpponent } from "@enums";
import { Go, GoEvents } from "../Go";
import { getOpponentStats, getScore } from "../boardAnalysis/scoring";
import { GoGameboard } from "./GoGameboard";
import { boardStyles } from "../boardState/goStyles";
import { useRerender } from "../../ui/React/hooks";
import { getBonusText, getMaxRep } from "../effects/effect";
import { formatNumber } from "../../ui/formatNumber";
import { GoScoreSummaryTable } from "./GoScoreSummaryTable";
import { CorruptibleText } from "../../ui/React/CorruptibleText";
import { getRecordKeys } from "../../Types/Record";

export const GoHistoryPage = (): React.ReactElement => {
  const rerender = useRerender();
  useEffect(() => GoEvents.subscribe(rerender), [rerender]);

  const { classes } = boardStyles({});
  const priorBoard = Go.previousGame;
  const opponentsToShow = getRecordKeys(Go.stats);
  const maxRep = getMaxRep();

  return (
    <Box sx={{ maxWidth: "100%" }}>
      {priorBoard === null ? (
        <Paper sx={{ p: 2, my: 1.5, maxWidth: "68ch" }}>
          <Typography variant="h6" sx={{ mb: 0.5 }}>
            Previous Subnet
          </Typography>
          <Typography variant="body2" color="secondary">
            No completed IPvGO games yet. Finish a subnet match on the IPvGO Subnet tab to review the final board and
            faction records here.
          </Typography>
        </Paper>
      ) : (
        <Box sx={{ maxWidth: "100%", overflowX: "auto" }}>
          <Grid container spacing={1}>
            <Grid item>
              <div className={classes.statusPageScore}>
                <Typography variant="h5">Previous Subnet:</Typography>
                <GoScoreSummaryTable score={getScore(priorBoard)} opponent={priorBoard.ai} />
              </div>
            </Grid>
            <Grid item>
              <div className={`${classes.historyPageGameboard} ${classes.translucent}`}>
                <GoGameboard
                  boardState={priorBoard}
                  traditional={false}
                  clickHandler={(x, y) => ({ x, y })}
                  hover={false}
                />
              </div>
            </Grid>
          </Grid>
        </Box>
      )}
      <br />
      <Typography variant="h5">Faction Stats:</Typography>
      {opponentsToShow.length === 0 ? (
        <Paper sx={{ p: 2, mt: 1, maxWidth: "68ch" }}>
          <Typography variant="body2" color="secondary">
            No faction match records yet. Win or finish matches against factions to track streaks, Node Power, and bonus
            multipliers here.
          </Typography>
        </Paper>
      ) : (
        <Box sx={{ maxWidth: "100%", overflowX: "auto" }}>
          <Grid container sx={{ maxWidth: "100%" }}>
            {opponentsToShow.map((faction) => {
              const data = getOpponentStats(faction);
              const convertedRep = data.rep ?? 0;
              const isPracticeBoard = faction === GoOpponent.none;
              return (
                <Grid item key={faction} className={classes.factionStatus}>
                  <Typography>
                    {" "}
                    <strong className={classes.keyText}>
                      {faction === GoOpponent.w0r1d_d43m0n ? (
                        <CorruptibleText content="????????????" spoiler={false} />
                      ) : (
                        faction
                      )}
                    </strong>
                  </Typography>
                  <Table sx={{ display: "table", mb: 1, width: "100%" }}>
                    <TableBody>
                      <TableRow>
                        <TableCell className={classes.cellNone}>
                          Wins:{faction === GoOpponent.none ? " (Black / White)" : ""}
                        </TableCell>
                        <TableCell className={classes.cellNone}>
                          {data.wins} / {data.losses + data.wins}
                        </TableCell>
                      </TableRow>
                      <TableRow>
                        <TableCell className={classes.cellNone}>
                          Current winstreak{faction === GoOpponent.none ? " for black" : ""}:
                        </TableCell>
                        <TableCell className={classes.cellNone}>{data.winStreak}</TableCell>
                      </TableRow>
                      <TableRow>
                        <TableCell className={`${classes.cellNone} ${classes.cellBottomPadding}`}>
                          Highest winstreak{faction === GoOpponent.none ? " for black" : ""}:
                        </TableCell>
                        <TableCell className={`${classes.cellNone} ${classes.cellBottomPadding}`}>
                          {data.highestWinStreak}
                        </TableCell>
                      </TableRow>
                      <Tooltip
                        title={
                          <>
                            The total number of empty points and routers <br /> you took control of, across all subnets
                          </>
                        }
                      >
                        <TableRow>
                          <TableCell className={classes.cellNone}>Captured nodes:</TableCell>
                          <TableCell className={classes.cellNone}>{data.nodes}</TableCell>
                        </TableRow>
                      </Tooltip>
                      <Tooltip
                        title={
                          <>
                            Node power is what stat bonuses scale from, and is gained on each completed subnet. <br />
                            It is calculated from the number of nodes you control, multiplied by modifiers for the{" "}
                            <br />
                            opponent difficulty, if you won or lost, and your current winstreak.
                          </>
                        }
                      >
                        <TableRow>
                          <TableCell className={`${classes.cellNone} ${classes.cellBottomPadding}`}>
                            Node power:
                          </TableCell>
                          <TableCell className={`${classes.cellNone} ${classes.cellBottomPadding}`}>
                            {formatNumber(data.nodePower, 2)}
                          </TableCell>
                        </TableRow>
                      </Tooltip>
                      {!isPracticeBoard && (
                        <Tooltip
                          title={
                            <>
                              Two wins in a row against an opponent will give you {formatNumber(maxRep / 200, 0)}{" "}
                              reputation converted to favor with that faction (up to a max of {formatNumber(maxRep, 0)}{" "}
                              reputation), if you are a member of that faction.
                              <br />
                              The reputation is immediately applied as favor, meaning it will increase reputation gain
                              right away without needing an install.
                            </>
                          }
                        >
                          <TableRow>
                            <TableCell className={classes.cellNone}>
                              Rep converted to favor
                              <br />
                              from winstreaks:
                            </TableCell>
                            <TableCell className={classes.cellNone}>
                              {convertedRep} {convertedRep >= maxRep ? "(max)" : ""}
                            </TableCell>
                          </TableRow>
                        </Tooltip>
                      )}
                    </TableBody>
                  </Table>
                  <br />
                  {isPracticeBoard ? (
                    <Typography variant="body2" color="secondary">
                      <strong className={classes.keyText}>Bonus:</strong>
                      <br />
                      Practice board (no stat bonus or faction favor)
                    </Typography>
                  ) : (
                    <Tooltip title={<>The total stat multiplier gained via your current node power.</>}>
                      <Typography>
                        <strong className={classes.keyText}>Bonus:</strong>
                        <br />
                        <strong className={classes.keyText}>{getBonusText(faction)}</strong>
                      </Typography>
                    </Tooltip>
                  )}
                </Grid>
              );
            })}
          </Grid>
        </Box>
      )}
    </Box>
  );
};
