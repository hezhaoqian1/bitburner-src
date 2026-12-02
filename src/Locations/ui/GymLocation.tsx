/**
 * React Subcomponent for displaying a location's UI, when that location is a gym
 *
 * This subcomponent renders all of the buttons for training at the gym
 */
import * as React from "react";
import { Box, Button, Tooltip, Typography } from "@mui/material";

import { Location } from "../Location";

import { CONSTANTS } from "../../Constants";
import { Player } from "@player";
import { isBackdoorInstalledInCompanyServer } from "../../Server/ServerHelpers";
import { formatExp } from "../../ui/formatNumber";
import { useCycleRerender } from "../../ui/React/hooks";
import { Money } from "../../ui/React/Money";
import { Page, Router } from "../../ui/Router";
import { ClassWork, Classes } from "../../Work/ClassWork";
import { calculateClassEarnings, calculateCost } from "../../Work/Formulas";
import { GymType } from "@enums";

const CYCLES_PER_SEC = 1000 / CONSTANTS.MilliPerCycle;

interface IProps {
  loc: Location;
}

interface GymEntry {
  type: GymType;
  label: string;
  statLabel: string;
  shortStat: string;
  expKey: "strExp" | "defExp" | "dexExp" | "agiExp";
}

const GYM_WORKOUTS: readonly GymEntry[] = [
  { type: GymType.strength, label: "Train Strength", statLabel: "strength", shortStat: "str", expKey: "strExp" },
  { type: GymType.defense, label: "Train Defense", statLabel: "defense", shortStat: "def", expKey: "defExp" },
  { type: GymType.dexterity, label: "Train Dexterity", statLabel: "dexterity", shortStat: "dex", expKey: "dexExp" },
  { type: GymType.agility, label: "Train Agility", statLabel: "agility", shortStat: "agi", expKey: "agiExp" },
];

export function GymLocation(props: IProps): React.ReactElement {
  useCycleRerender();

  function train(stat: GymType): void {
    Player.startWork(
      new ClassWork({
        classType: stat,
        location: props.loc.name,
        singularity: false,
      }),
    );
    Player.startFocusing();
    Router.toPage(Page.Work);
  }

  const backdoorInstalled = isBackdoorInstalledInCompanyServer(props.loc.name);

  return (
    <Box sx={{ pr: { md: "200px" } }}>
      <Typography variant="body2" color="secondary" sx={{ mt: 0.75, mb: 0.5, maxWidth: "70ch" }}>
        Gym training has a 0% multitasking penalty (full EXP rate even while unfocused). Paid workouts continue draining
        money — even into debt — until stopped.
      </Typography>
      {backdoorInstalled && (
        <Typography variant="body2" sx={{ color: "success.main", mb: 0.75 }}>
          10% backdoor cost discount active
        </Typography>
      )}
      <Box sx={{ display: "grid", width: "fit-content", maxWidth: "100%", gap: 0.75, mt: 1 }}>
        {GYM_WORKOUTS.map((workout) => {
          const cost = calculateCost(Classes[workout.type], props.loc);
          const earnings = calculateClassEarnings(Player, workout.type, props.loc.name);
          const rawExpPerSec = earnings[workout.expKey] * CYCLES_PER_SEC;
          const expPerSec = Number.isFinite(rawExpPerSec) && rawExpPerSec > 0 ? rawExpPerSec : 0;
          const expText = `+${formatExp(expPerSec)} ${workout.shortStat} exp/sec`;
          const costNode =
            cost === 0 ? (
              "free"
            ) : cost < 0 ? (
              <>
                -<Money money={Math.abs(cost)} forPurchase={true} /> / sec
              </>
            ) : (
              <>
                <Money money={cost} /> / sec
              </>
            );
          return (
            <Tooltip
              key={workout.type}
              title={
                <Typography variant="body2">
                  Gain +{formatExp(expPerSec)} {workout.statLabel} exp / sec (0% multitasking penalty).
                </Typography>
              }
            >
              <Button onClick={() => train(workout.type)} sx={{ justifyContent: "flex-start", textAlign: "left" }}>
                <Box component="span">
                  {workout.label} ({costNode} · {expText})
                </Box>
              </Button>
            </Tooltip>
          );
        })}
      </Box>
    </Box>
  );
}
