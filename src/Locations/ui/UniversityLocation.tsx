/**
 * React Subcomponent for displaying a location's UI, when that location is a university
 *
 * This subcomponent renders all of the buttons for studying/taking courses
 */
import * as React from "react";
import { Box, Button, Tooltip, Typography } from "@mui/material";

import { Location } from "../Location";

import { CONSTANTS } from "../../Constants";
import { isBackdoorInstalledInCompanyServer } from "../../Server/ServerHelpers";
import { formatExp } from "../../ui/formatNumber";
import { useCycleRerender } from "../../ui/React/hooks";
import { Money } from "../../ui/React/Money";
import { Page, Router } from "../../ui/Router";
import { Player } from "@player";

import { ClassWork, Classes } from "../../Work/ClassWork";
import { calculateClassEarnings, calculateCost } from "../../Work/Formulas";
import { UniversityClassType } from "@enums";

const CYCLES_PER_SEC = 1000 / CONSTANTS.MilliPerCycle;

interface IProps {
  loc: Location;
}

interface CourseEntry {
  type: UniversityClassType;
  label: string;
  statLabel: "hacking" | "charisma";
  shortStat: "hack" | "cha";
}

const UNIVERSITY_COURSES: readonly CourseEntry[] = [
  {
    type: UniversityClassType.computerScience,
    label: "Study Computer Science",
    statLabel: "hacking",
    shortStat: "hack",
  },
  {
    type: UniversityClassType.dataStructures,
    label: "Take Data Structures course",
    statLabel: "hacking",
    shortStat: "hack",
  },
  { type: UniversityClassType.networks, label: "Take Networks course", statLabel: "hacking", shortStat: "hack" },
  { type: UniversityClassType.algorithms, label: "Take Algorithms course", statLabel: "hacking", shortStat: "hack" },
  { type: UniversityClassType.management, label: "Take Management course", statLabel: "charisma", shortStat: "cha" },
  { type: UniversityClassType.leadership, label: "Take Leadership course", statLabel: "charisma", shortStat: "cha" },
];

export function UniversityLocation(props: IProps): React.ReactElement {
  useCycleRerender();

  function take(classType: UniversityClassType): void {
    Player.startWork(
      new ClassWork({
        classType: classType,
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
        University courses have a 0% multitasking penalty (full EXP rate even while unfocused). Paid courses continue
        draining money — even into debt — until stopped.
      </Typography>
      {backdoorInstalled && (
        <Typography variant="body2" sx={{ color: "success.main", mb: 0.75 }}>
          10% backdoor cost discount active
        </Typography>
      )}
      <Box sx={{ display: "grid", width: "fit-content", maxWidth: "100%", gap: 0.75, mt: 1 }}>
        {UNIVERSITY_COURSES.map((course) => {
          const cost = calculateCost(Classes[course.type], props.loc);
          const earnings = calculateClassEarnings(Player, course.type, props.loc.name);
          const rawExpPerSec = (course.statLabel === "hacking" ? earnings.hackExp : earnings.chaExp) * CYCLES_PER_SEC;
          const expPerSec = Number.isFinite(rawExpPerSec) && rawExpPerSec > 0 ? rawExpPerSec : 0;
          const expText = `+${formatExp(expPerSec)} ${course.shortStat} exp/sec`;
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
              key={course.type}
              title={
                <Typography variant="body2">
                  Gain +{formatExp(expPerSec)} {course.statLabel} exp / sec (0% multitasking penalty).
                </Typography>
              }
            >
              <Button onClick={() => take(course.type)} sx={{ justifyContent: "flex-start", textAlign: "left" }}>
                <Box component="span">
                  {course.label} ({costNode} · {expText})
                </Box>
              </Button>
            </Tooltip>
          );
        })}
      </Box>
    </Box>
  );
}
