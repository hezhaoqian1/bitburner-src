import React from "react";
import { Box, Button, Container, Paper, Table, TableBody, Tooltip, Typography } from "@mui/material";

import { Player } from "@player";
import { AugmentationName, FactionWorkType, LocationName } from "@enums";

import { Money } from "./React/Money";
import { MoneyRate } from "./React/MoneyRate";
import { ProgressBar } from "./React/Progress";
import { Reputation } from "./React/Reputation";
import { ReputationRate } from "./React/ReputationRate";
import { StatsRow } from "./React/StatsRow";
import { useCycleRerender } from "./React/hooks";

import { Companies } from "../Company/Companies";
import { CompanyPositions } from "../Company/CompanyPositions";
import { CONSTANTS } from "../Constants";
import { getFactionAugmentationProgress } from "../Faction/FactionHelpers";
import { Locations } from "../Locations/Locations";
import { Settings } from "../Settings/Settings";
import { convertTimeMsToTimeElapsedString } from "../utils/StringHelperFunctions";
import { filterTruthy } from "../utils/helpers/ArrayHelpers";

import type { PlayerBaseWork } from "../Work/Work";
import { isCrimeWork } from "../Work/CrimeWork";
import { isClassWork } from "../Work/ClassWork";
import { WorkStats } from "../Work/WorkStats";
import { isCreateProgramWork } from "../Work/CreateProgramWork";
import { isGraftingWork } from "../Work/GraftingWork";
import { isFactionWork } from "../Work/FactionWork";
import { isCompanyWork } from "../Work/CompanyWork";
import { Page, Router } from "./Router";
import { formatExp, formatPercent } from "./formatNumber";

const CYCLES_PER_SEC = 1000 / CONSTANTS.MilliPerCycle;

function hasUnfocusedMultitaskingPenalty(work: PlayerBaseWork | null): boolean {
  if (work === null || Player.hasAugmentation(AugmentationName.NeuroreceptorManager, true)) {
    return false;
  }
  if (isClassWork(work)) {
    return false;
  }
  if (isCompanyWork(work)) {
    const job = Player.jobs[work.companyName];
    if (job && CompanyPositions[job]?.isPartTime) {
      return false;
    }
  }
  return true;
}

interface IWorkInfo {
  buttons: {
    cancel: () => void;
    unfocus?: () => void;
  };
  title: string | React.ReactElement;

  description?: string | React.ReactElement;
  gains?: React.ReactElement[];
  progress?: {
    elapsed?: number;
    remaining?: number;
    percentage?: number;
  };

  stopText: string;
  stopTooltip?: string | React.ReactElement;
}

function ExpRows(rate: WorkStats): React.ReactElement[] {
  return filterTruthy([
    rate.hackExp > 0 && (
      <StatsRow
        key="hack"
        name="Hacking Exp"
        color={Settings.theme.hack}
        data={{
          content: `${formatExp(rate.hackExp * CYCLES_PER_SEC)} / sec`,
        }}
      />
    ),
    rate.strExp > 0 && (
      <StatsRow
        key="str"
        name="Strength Exp"
        color={Settings.theme.combat}
        data={{
          content: `${formatExp(rate.strExp * CYCLES_PER_SEC)} / sec`,
        }}
      />
    ),
    rate.defExp > 0 && (
      <StatsRow
        key="def"
        name="Defense Exp"
        color={Settings.theme.combat}
        data={{
          content: `${formatExp(rate.defExp * CYCLES_PER_SEC)} / sec`,
        }}
      />
    ),
    rate.dexExp > 0 && (
      <StatsRow
        key="dex"
        name="Dexterity Exp"
        color={Settings.theme.combat}
        data={{
          content: `${formatExp(rate.dexExp * CYCLES_PER_SEC)} / sec`,
        }}
      />
    ),
    rate.agiExp > 0 && (
      <StatsRow
        key="agi"
        name="Agility Exp"
        color={Settings.theme.combat}
        data={{
          content: `${formatExp(rate.agiExp * CYCLES_PER_SEC)} / sec`,
        }}
      />
    ),
    rate.chaExp > 0 && (
      <StatsRow
        key="cha"
        name="Charisma Exp"
        color={Settings.theme.cha}
        data={{
          content: `${formatExp(rate.chaExp * CYCLES_PER_SEC)} / sec`,
        }}
      />
    ),
  ]);
}

/* Because crime exp is given all at once at the end, we don't care about the cycles per second. */
function CrimeExpRows(rate: WorkStats): React.ReactElement[] {
  return filterTruthy([
    rate.hackExp > 0 && (
      <StatsRow
        key="hack"
        name="Hacking Exp"
        color={Settings.theme.hack}
        data={{
          content: `${formatExp(rate.hackExp)}`,
        }}
      />
    ),
    rate.strExp > 0 && (
      <StatsRow
        key="str"
        name="Strength Exp"
        color={Settings.theme.combat}
        data={{
          content: `${formatExp(rate.strExp)}`,
        }}
      />
    ),
    rate.defExp > 0 && (
      <StatsRow
        key="def"
        name="Defense Exp"
        color={Settings.theme.combat}
        data={{
          content: `${formatExp(rate.defExp)}`,
        }}
      />
    ),
    rate.dexExp > 0 && (
      <StatsRow
        key="dex"
        name="Dexterity Exp"
        color={Settings.theme.combat}
        data={{
          content: `${formatExp(rate.dexExp)}`,
        }}
      />
    ),
    rate.agiExp > 0 && (
      <StatsRow
        key="agi"
        name="Agility Exp"
        color={Settings.theme.combat}
        data={{
          content: `${formatExp(rate.agiExp)}`,
        }}
      />
    ),
    rate.chaExp > 0 && (
      <StatsRow
        key="cha"
        name="Charisma Exp"
        color={Settings.theme.cha}
        data={{
          content: `${formatExp(rate.chaExp)}`,
        }}
      />
    ),
  ]);
}

export function WorkInProgressRoot(): React.ReactElement {
  useCycleRerender();

  let workInfo: IWorkInfo = {
    buttons: {
      cancel: () => undefined,
    },
    title: "",
    stopText: "",
  };

  if (Player.currentWork === null) {
    setTimeout(() => {
      /**
       * We must check again before routing to the Terminal page. The player might have started an action right before
       * the callback of setTimeout is called.
       */
      if (Player.currentWork === null) {
        Router.toPage(Page.Terminal);
      }
    });
    return <></>;
  }

  if (isCrimeWork(Player.currentWork)) {
    const crime = Player.currentWork.getCrime();
    const completion = (Player.currentWork.unitCompleted / crime.time) * 100;
    const gains = Player.currentWork.earnings();
    const rawChance = crime.successRate(Player);
    const successChance = Number.isFinite(rawChance) ? Math.max(0, Math.min(1, rawChance)) : 0;
    const rawExpectedMoneyPerSec =
      Number.isFinite(crime.time) && crime.time > 0 && Number.isFinite(gains.money) && gains.money > 0
        ? (successChance * gains.money) / (crime.time / 1000)
        : 0;
    const expectedMoneyPerSec = Number.isFinite(rawExpectedMoneyPerSec) ? rawExpectedMoneyPerSec : 0;
    workInfo = {
      buttons: {
        cancel: () => {
          Router.toPage(Page.Location, { location: Locations[LocationName.Slums] });
          Player.finishWork(true);
        },
        unfocus: () => {
          Router.toPage(Page.City);
        },
      },
      title: `You are attempting ${crime.workName}`,

      gains: [
        <tr key="header">
          <td>
            <Typography>
              Success chance: {formatPercent(successChance)} | Time: {convertTimeMsToTimeElapsedString(crime.time)} |
              Expected: <Money money={expectedMoneyPerSec} />
              /sec
            </Typography>
            <Typography>Gains (on success &mdash; 25% stat EXP on failure)</Typography>
          </td>
        </tr>,
        <StatsRow key="money" name="Money:" color={Settings.theme.money}>
          <Typography>
            <Money money={gains.money} />
          </Typography>
        </StatsRow>,
        ...CrimeExpRows(gains),
      ],
      progress: {
        remaining: crime.time - Player.currentWork.unitCompleted,
        percentage: completion,
      },

      stopText: "Stop committing crime",
    };
  }

  if (isClassWork(Player.currentWork)) {
    const classWork = Player.currentWork;

    let stopText = "";
    if (classWork.isGym()) {
      stopText = "Stop training at gym";
    } else {
      stopText = "Stop taking course";
    }

    const rates = classWork.calculateRates();
    workInfo = {
      buttons: {
        cancel: () => {
          Player.finishWork(true);
          Router.toPage(Page.Location, { location: Locations[classWork.location] });
        },
        unfocus: () => {
          Router.toPage(Page.Location, { location: Locations[classWork.location] });
        },
      },
      title: (
        <>
          You are currently <b>{classWork.getClass().youAreCurrently}</b>
        </>
      ),

      gains: [
        <StatsRow key="totalCost" name="Total Cost" color={Settings.theme.money}>
          <Typography>
            <Money money={classWork.earnings.money} /> (<MoneyRate money={rates.money * CYCLES_PER_SEC} />)
          </Typography>
        </StatsRow>,
        ...ExpRows(rates),
      ],
      progress: {
        elapsed: classWork.cyclesWorked * CONSTANTS.MilliPerCycle,
      },

      stopText: stopText,
    };
  }

  if (isCreateProgramWork(Player.currentWork)) {
    const create = Player.currentWork;
    const needed = create.unitNeeded();
    const completion = needed > 0 ? Math.min(100, Math.max(0, (create.unitCompleted / needed) * 100)) : 100;
    const rawRemaining =
      create.unitRate > 0
        ? Math.max(0, ((needed - create.unitCompleted) / create.unitRate) * CONSTANTS.MilliPerCycle)
        : undefined;
    const remainingTime = rawRemaining !== undefined && Number.isFinite(rawRemaining) ? rawRemaining : undefined;
    workInfo = {
      buttons: {
        cancel: () => {
          Player.finishWork(true);
          Router.toPage(Page.Terminal);
        },
        unfocus: () => {
          Router.toPage(Page.Terminal);
        },
      },
      title: (
        <>
          You are currently working on coding <b>{create.programName}</b>
        </>
      ),

      progress: {
        ...(remainingTime !== undefined ? { remaining: remainingTime } : {}),
        percentage: completion,
      },

      stopText: "Stop creating program",
      stopTooltip: "Your work will be saved and you can return to complete the program later.",
    };
  }

  if (isGraftingWork(Player.currentWork)) {
    const graftWork = Player.currentWork;
    const needed = graftWork.unitNeeded();
    const completion = needed > 0 ? Math.min(100, Math.max(0, (graftWork.unitCompleted / needed) * 100)) : 100;
    const rawRemaining =
      graftWork.unitRate > 0
        ? Math.max(0, ((needed - graftWork.unitCompleted) / graftWork.unitRate) * CONSTANTS.MilliPerCycle)
        : undefined;
    const remainingTime = rawRemaining !== undefined && Number.isFinite(rawRemaining) ? rawRemaining : undefined;
    workInfo = {
      buttons: {
        cancel: () => {
          Player.finishWork(true);
          Router.toPage(Page.Terminal);
        },
        unfocus: () => {
          Router.toPage(Page.Terminal);
        },
      },
      title: (
        <>
          You are currently working on grafting <b>{graftWork.augmentation}</b>
        </>
      ),

      progress: {
        ...(remainingTime !== undefined ? { remaining: remainingTime } : {}),
        percentage: completion,
      },

      stopText: "Stop grafting",
      stopTooltip: (
        <>
          If you cancel, your work will <b>not</b> be saved, and the money you spent will <b>not</b> be returned
        </>
      ),
    };
  }

  if (isFactionWork(Player.currentWork)) {
    const faction = Player.currentWork.getFaction();
    if (!faction) {
      workInfo = {
        buttons: {
          cancel: () => Router.toPage(Page.Factions),
        },
        title:
          `You have not joined ${Player.currentWork.factionName || "(Faction not found)"} at this time,` +
          " please try again if you think this should have worked",

        stopText: "Back to Factions",
      };
    } else {
      const description = {
        [FactionWorkType.hacking]: "carrying out hacking contracts",
        [FactionWorkType.field]: "carrying out field missions",
        [FactionWorkType.security]: "performing security detail",
      };

      const exp = Player.currentWork.getExpRates();

      const repRatePerSec = Player.currentWork.getReputationRate() * CYCLES_PER_SEC;
      const augProgress = getFactionAugmentationProgress(faction);
      let augTargetNode: React.ReactNode = null;
      if (augProgress.status === "locked") {
        const etaMs =
          Number.isFinite(repRatePerSec) && repRatePerSec > 0
            ? (augProgress.repRemaining / repRatePerSec) * 1000
            : Number.POSITIVE_INFINITY;
        const etaSuffix =
          Number.isFinite(etaMs) && etaMs > 0 && etaMs < 1e15 ? `, ~${convertTimeMsToTimeElapsedString(etaMs)}` : "";
        augTargetNode = (
          <Box component="span" sx={{ display: "block", mt: 0.5, color: Settings.theme.secondary }}>
            Next Augmentation: <b>{augProgress.name}</b> at <Reputation reputation={augProgress.repReq} /> rep (
            <Reputation reputation={augProgress.repRemaining} /> left{etaSuffix})
          </Box>
        );
      } else if (augProgress.status === "all_unlocked") {
        augTargetNode = (
          <Box component="span" sx={{ display: "block", mt: 0.5, color: Settings.theme.success }}>
            All {augProgress.unownedUniqueCount} remaining unique Augmentation
            {augProgress.unownedUniqueCount === 1 ? "" : "s"} unlocked — ready to purchase!
          </Box>
        );
      }

      workInfo = {
        buttons: {
          cancel: () => {
            Router.toPage(Page.Faction, { faction });
            Player.finishWork(true);
          },
          unfocus: () => {
            Router.toPage(Page.Faction, { faction });
          },
        },
        title: (
          <>
            You are currently {description[Player.currentWork.factionWorkType]} for <b>{faction.name}</b>
          </>
        ),

        description: (
          <>
            Current Faction Reputation: <Reputation reputation={faction.playerReputation} /> (
            <ReputationRate reputation={repRatePerSec} />){augTargetNode}
          </>
        ),
        gains: ExpRows(exp),
        progress: {
          elapsed: Player.currentWork.cyclesWorked * CONSTANTS.MilliPerCycle,
        },

        stopText: "Stop Faction work",
      };
    }
  }

  if (isCompanyWork(Player.currentWork)) {
    const comp = Companies[Player.currentWork.companyName];
    if (!comp) {
      workInfo = {
        buttons: {
          cancel: () => Router.toPage(Page.Terminal),
        },
        title:
          `You cannot work for ${Player.currentWork.companyName} at this time,` +
          " please try again if you think this should have worked",

        stopText: "Back to Terminal",
      };
    } else {
      const companyRep = comp.playerReputation;

      const position = Player.jobs[Player.currentWork.companyName];
      if (!position) return <></>;
      const gains = Player.currentWork.getGainRates(position);
      workInfo = {
        buttons: {
          cancel: () => {
            Player.finishWork(true);
            Router.toPage(Page.Job);
          },
          unfocus: () => {
            Router.toPage(Page.Job);
          },
        },
        title: (
          <>
            You are currently working as a <b>{position}</b> at <b>{Player.currentWork.companyName}</b>
          </>
        ),

        description: (
          <>
            Current Company Reputation: <Reputation reputation={companyRep} />
          </>
        ),
        gains: [
          <StatsRow key="money" name="Money" color={Settings.theme.money}>
            <Typography>
              <MoneyRate money={gains.money * CYCLES_PER_SEC} />
            </Typography>
          </StatsRow>,
          <StatsRow key="reputation" name="Company Reputation" color={Settings.theme.rep}>
            <Typography>
              <ReputationRate reputation={gains.reputation * CYCLES_PER_SEC} />
            </Typography>
          </StatsRow>,
          ...ExpRows(gains),
        ],
        progress: {
          elapsed: Player.currentWork.cyclesWorked * CONSTANTS.MilliPerCycle,
        },

        stopText: "Stop working",
      };
    }
  }

  if (workInfo.title === "") {
    return <></>;
  }

  const tooltipInfo =
    typeof workInfo.stopTooltip === "string" ? (
      <Typography>{workInfo.stopTooltip}</Typography>
    ) : (
      workInfo.stopTooltip || <></>
    );

  const multitaskingPenalized = hasUnfocusedMultitaskingPenalty(Player.currentWork);
  const multitaskingSpeedPct = Math.round(CONSTANTS.BaseFocusBonus * 100);
  const multitaskingPenaltyPct = 100 - multitaskingSpeedPct;
  const unfocusNote = !multitaskingPenalized
    ? "Multitasking runs work in the background at 100% speed (no multitasking penalty)."
    : isCrimeWork(Player.currentWork)
    ? `Multitasking keeps crime speed and money at 100%, while stat EXP and karma gain run at ${multitaskingSpeedPct}% (${multitaskingPenaltyPct}% penalty). Click Focus in the top-right Overview panel anytime to return to 100%.`
    : `Multitasking runs work in the background at ${multitaskingSpeedPct}% speed (${multitaskingPenaltyPct}% penalty). Click Focus in the top-right Overview panel anytime to return to 100%.`;

  return (
    <Container
      maxWidth="md"
      sx={{ display: "flex", flexDirection: "column", justifyContent: "center", height: "calc(100vh - 16px)" }}
    >
      <Paper sx={{ p: 1, mb: 1 }}>
        <Typography variant="h6">{workInfo.title}</Typography>
        <Typography>{workInfo.description}</Typography>
        {workInfo.gains && (
          <Table sx={{ mt: 1 }}>
            <TableBody>{workInfo.gains}</TableBody>
          </Table>
        )}
      </Paper>
      <Paper sx={{ mb: 1, p: 1 }}>
        {workInfo.progress !== undefined && (
          <Box sx={{ mb: 1 }}>
            <Box
              display="grid"
              sx={{
                gridTemplateColumns: `repeat(${Object.keys(workInfo.progress).length}, 1fr)`,
                width: "100%",
                justifyItems: "center",
                textAlign: "center",
              }}
            >
              {workInfo.progress.elapsed !== undefined && (
                <Typography>{convertTimeMsToTimeElapsedString(workInfo.progress.elapsed)} elapsed</Typography>
              )}
              {workInfo.progress.remaining !== undefined && (
                <Typography>{convertTimeMsToTimeElapsedString(workInfo.progress.remaining)} remaining</Typography>
              )}
              {workInfo.progress.percentage !== undefined && (
                <Typography>{workInfo.progress.percentage.toFixed(2)}% done</Typography>
              )}
            </Box>
            {workInfo.progress.percentage !== undefined && (
              <ProgressBar variant="determinate" value={workInfo.progress.percentage} color="primary" />
            )}
          </Box>
        )}

        <Box display="grid" sx={{ gridTemplateColumns: `repeat(${Object.keys(workInfo.buttons).length}, 1fr)` }}>
          {workInfo.stopTooltip ? (
            <Tooltip title={tooltipInfo}>
              <Button onClick={workInfo.buttons.cancel}>{workInfo.stopText}</Button>
            </Tooltip>
          ) : (
            <Button onClick={workInfo.buttons.cancel}>{workInfo.stopText}</Button>
          )}
          {workInfo.buttons.unfocus && (
            <Tooltip title={<Typography>{unfocusNote}</Typography>}>
              <Button onClick={workInfo.buttons.unfocus}>Do something else simultaneously</Button>
            </Tooltip>
          )}
        </Box>
        {workInfo.buttons.unfocus && (
          <Typography variant="body2" color="secondary" sx={{ mt: 1, textAlign: "center" }}>
            {unfocusNote}
          </Typography>
        )}
      </Paper>
    </Container>
  );
}
