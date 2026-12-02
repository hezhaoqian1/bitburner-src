import { Box, Button, Paper, Tooltip, Typography } from "@mui/material";
import React, { useEffect, useState } from "react";
import { BladeburnerActionType, FactionWorkType, GymType, SpecialBladeburnerActionTypeForSleeve } from "@enums";
import { CONSTANTS } from "../../../Constants";
import { Player } from "@player";
import { formatMoney, formatPercent, formatInt } from "../../../ui/formatNumber";
import { ProgressBar } from "../../../ui/React/Progress";
import { Sleeve } from "../Sleeve";
import { MoreStatsModal } from "./MoreStatsModal";
import { SleeveAugmentationsModal } from "./SleeveAugmentationsModal";
import { EarningsElement, StatsElement } from "./StatsElement";
import { TaskSelector } from "./TaskSelector";
import { TravelModal } from "./TravelModal";
import { type SleeveWork, SleeveWorkType } from "../Work/Work";
import { getEnumHelper } from "../../../utils/EnumHelper";
import { getRecordEntries } from "../../../Types/Record";

const factionWorkTypeDescriptions = {
  [FactionWorkType.field]: "Field Work",
  [FactionWorkType.hacking]: "Hacking Contracts",
  [FactionWorkType.security]: "Security Work",
};

const gymTypeDescriptions: Record<GymType, string> = {
  [GymType.strength]: "Train Strength",
  [GymType.defense]: "Train Defense",
  [GymType.dexterity]: "Train Dexterity",
  [GymType.agility]: "Train Agility",
};

function getWorkDescription(sleeve: Sleeve, progress: number): string {
  const work = sleeve.currentWork;
  if (!work) return "This sleeve is currently idle.";
  switch (work.type) {
    case SleeveWorkType.COMPANY:
      return `This sleeve is currently working your job at ${work.companyName}`;
    case SleeveWorkType.SUPPORT:
      return "This sleeve is currently supporting you in your bladeburner activities.";
    case SleeveWorkType.CLASS:
      return `This sleeve is currently ${work.isGym() ? "working out" : "studying"} at ${work.location}`;
    case SleeveWorkType.RECOVERY:
      return "This sleeve is currently set to focus on shock recovery. This causes the Sleeve's shock to decrease at a faster rate.";
    case SleeveWorkType.SYNCHRO:
      return "This sleeve is currently set to synchronize with the original consciousness. This causes the Sleeve's synchronization to increase.";
    case SleeveWorkType.BLADEBURNER: {
      const bladeburner = Player.bladeburner;
      let estimatedSuccessChance;
      if (bladeburner) {
        const action = bladeburner.getActionFromTypeAndName(work.actionId.type, work.actionId.name);
        if (action) {
          const [minChance, maxChance] = action.getSuccessRange(bladeburner, sleeve);
          estimatedSuccessChance =
            formatPercent(minChance, 1) + (minChance === maxChance ? "" : ` ~ ${formatPercent(maxChance, 1)}`);
        }
      }
      return (
        `This sleeve is currently attempting to perform ${work.actionId.name}.\n\n` +
        (estimatedSuccessChance ? `Estimated success chance: ${estimatedSuccessChance}\n\n` : "") +
        `Tasks Completed: ${formatInt(work.tasksCompleted)}\n \n` +
        `Progress: ${formatPercent(progress)}`
      );
    }
    case SleeveWorkType.CRIME: {
      const crime = work.getCrime();
      return (
        `This sleeve is currently attempting ${crime.workName} (Success Rate: ${formatPercent(
          crime.successRate(sleeve),
        )}).\n\nTasks Completed: ${formatInt(work.tasksCompleted)} 
		\n` + `Progress: ${formatPercent(progress)}`
      );
    }
    case SleeveWorkType.FACTION: {
      return `This sleeve is currently doing ${factionWorkTypeDescriptions[work.factionWorkType]} for ${
        work.factionName
      }.`;
    }
    case SleeveWorkType.INFILTRATE:
      return (
        "This sleeve is currently attempting to infiltrate synthoid communities to generate additional contracts and operations.\nThis activity is less efficient the more sleeves are assigned to it.\n\n" +
        `Progress: ${formatPercent(progress)}`
      );
  }
}

function calculateABC(work: SleeveWork | null): [string, string, string] {
  if (work === null) {
    return ["Idle", "------", "------"];
  }
  switch (work.type) {
    case SleeveWorkType.COMPANY:
      return ["Work for Company", work.companyName, "------"];
    case SleeveWorkType.FACTION: {
      return ["Work for Faction", work.factionName, factionWorkTypeDescriptions[work.factionWorkType]];
    }
    case SleeveWorkType.BLADEBURNER:
      if (work.actionId.type === BladeburnerActionType.Contract) {
        return [
          "Perform Bladeburner Actions",
          SpecialBladeburnerActionTypeForSleeve.TakeOnContracts,
          work.actionId.name,
        ];
      }
      return ["Perform Bladeburner Actions", work.actionId.name, "------"];
    case SleeveWorkType.CLASS: {
      if (!work.isGym()) {
        return ["Take University Course", work.classType, work.location];
      }
      return ["Workout at Gym", gymTypeDescriptions[work.classType as GymType], work.location];
    }
    case SleeveWorkType.CRIME:
      return ["Commit Crime", getEnumHelper("CrimeType").getMember(work.crimeType, { alwaysMatch: true }), "------"];
    case SleeveWorkType.SUPPORT:
      return ["Perform Bladeburner Actions", SpecialBladeburnerActionTypeForSleeve.SupportMainSleeve, "------"];
    case SleeveWorkType.INFILTRATE:
      return ["Perform Bladeburner Actions", SpecialBladeburnerActionTypeForSleeve.InfiltrateSynthoids, "------"];
    case SleeveWorkType.RECOVERY:
      return ["Shock Recovery", "------", "------"];
    case SleeveWorkType.SYNCHRO:
      return ["Synchronize", "------", "------"];
  }
}

interface SleeveElemProps {
  sleeve: Sleeve;
  rerender: () => void;
  index?: number;
}
export function SleeveElem(props: SleeveElemProps): React.ReactElement {
  const [statsOpen, setStatsOpen] = useState(false);
  const [travelOpen, setTravelOpen] = useState(false);
  const [augmentationsOpen, setAugmentationsOpen] = useState(false);

  /**
   * "abc" contains values of 3 dropdown inputs. It will be set when:
   * - The player selects a task and its options.
   * - The sleeve's current task is set by non-UI things (e.g., NS API).
   */
  const [abc, setABC] = useState(calculateABC(props.sleeve.currentWork));

  /**
   * Update abc if the sleeve's current task is set by non-UI things.
   */
  useEffect(() => {
    setABC(calculateABC(props.sleeve.currentWork));
  }, [props.sleeve.currentWork]);

  function setTask(): void {
    switch (abc[0]) {
      case "Idle":
        props.sleeve.stopWork();
        break;
      case "Work for Company":
        if (getEnumHelper("CompanyName").isMember(abc[1])) {
          props.sleeve.workForCompany(abc[1]);
        } else {
          console.error(`Invalid company name in setSleeveTask: ${abc[1]}`);
        }
        break;
      case "Work for Faction":
        if (getEnumHelper("FactionName").isMember(abc[1])) {
          for (const [factionWorkType, description] of getRecordEntries(factionWorkTypeDescriptions)) {
            if (description === abc[2]) {
              props.sleeve.workForFaction(abc[1], factionWorkType);
              break;
            }
          }
        } else {
          console.error(`Invalid faction name in setSleeveTask: ${abc[1]}`);
        }
        break;
      case "Commit Crime":
        if (getEnumHelper("CrimeType").isMember(abc[1])) {
          props.sleeve.commitCrime(abc[1]);
        }
        break;
      case "Take University Course":
        if (getEnumHelper("UniversityClassType").isMember(abc[1])) {
          props.sleeve.takeUniversityCourse(abc[2], abc[1]);
        }
        break;
      case "Workout at Gym":
        for (const [gymType, description] of getRecordEntries(gymTypeDescriptions)) {
          if (description === abc[1]) {
            props.sleeve.workoutAtGym(abc[2], gymType);
            break;
          }
        }
        break;
      case "Perform Bladeburner Actions":
        props.sleeve.bladeburner(abc[1], abc[2]);
        break;
      case "Shock Recovery":
        props.sleeve.shockRecovery();
        break;
      case "Synchronize":
        props.sleeve.synchronize();
        break;
      default:
        console.error(`Invalid/Unrecognized taskValue in setSleeveTask(): ${abc[0]}`);
    }
    props.rerender();
  }
  let progress = 0;
  let percentBar = <></>;
  const work = props.sleeve.currentWork;
  if (work) {
    switch (work.type) {
      case SleeveWorkType.BLADEBURNER:
      case SleeveWorkType.CRIME:
      case SleeveWorkType.INFILTRATE:
        progress = work.cyclesWorked / work.cyclesNeeded(props.sleeve);
        percentBar = <ProgressBar variant="determinate" value={progress * 100} color="primary" />;
    }
  }
  const desc = getWorkDescription(props.sleeve, progress);
  const checkingPreconditionsResult = props.sleeve.checkPreconditionsOfPurchasingAugmentations();
  const canAffordTravel = !Number.isNaN(Player.money) && Player.money >= CONSTANTS.TravelCost;
  const travelDeficit = Number.isFinite(Player.money)
    ? Math.max(0, CONSTANTS.TravelCost - Player.money)
    : CONSTANTS.TravelCost;
  const travelTooltipTitle = canAffordTravel ? (
    ""
  ) : (
    <Typography>
      Need {formatMoney(travelDeficit)} more ({formatMoney(CONSTANTS.TravelCost)} required)
    </Typography>
  );

  const safeShock = Number.isFinite(props.sleeve.shock) ? props.sleeve.shock : 0;
  const safeSync = Number.isFinite(props.sleeve.sync) ? props.sleeve.sync : 100;
  const showQuickRecovery = safeShock > 0 && work?.type !== SleeveWorkType.RECOVERY;
  const showQuickSync = !showQuickRecovery && safeShock <= 0 && safeSync < 100 && work?.type !== SleeveWorkType.SYNCHRO;
  const installedAugCount = props.sleeve.augmentations.length;
  const augButtonLabel =
    checkingPreconditionsResult.success && installedAugCount > 0
      ? `Manage Augmentations (${installedAugCount} installed)`
      : "Manage Augmentations";

  function handleQuickShockRecovery(): void {
    props.sleeve.shockRecovery();
    setABC(["Shock Recovery", "------", "------"]);
    props.rerender();
  }

  function handleQuickSynchronize(): void {
    props.sleeve.synchronize();
    setABC(["Synchronize", "------", "------"]);
    props.rerender();
  }

  return (
    <>
      <Paper sx={{ p: 1, display: "grid", gridTemplateColumns: "1fr 1fr", width: "auto", gap: 1 }}>
        <Box
          sx={{
            gridColumn: "1 / -1",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 1,
            pb: 0.5,
            borderBottom: "1px solid",
            borderColor: "divider",
          }}
        >
          <Typography variant="subtitle1" color="primary" sx={{ fontWeight: 600 }}>
            {props.index !== undefined ? `Sleeve #${props.index + 1}` : "Sleeve"}
          </Typography>
          <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
            {work === null && (
              <Typography variant="body2" sx={{ color: "warning.main", fontWeight: 600 }}>
                Idle
              </Typography>
            )}
            {checkingPreconditionsResult.success && (
              <Typography variant="body2" sx={{ color: "success.main", fontWeight: 600 }}>
                Augs Ready
              </Typography>
            )}
          </Box>
        </Box>
        <Box sx={{ minWidth: 0 }}>
          <StatsElement sleeve={props.sleeve} />
          <Box display="grid" sx={{ gridTemplateColumns: "1fr 1fr", width: "100%", gap: 0.5 }}>
            <Button onClick={() => setStatsOpen(true)}>More Stats</Button>
            <Tooltip title={travelTooltipTitle}>
              <span>
                <Button
                  onClick={() => setTravelOpen(true)}
                  disabled={!canAffordTravel}
                  sx={{ width: "100%", height: "100%" }}
                >
                  Travel
                </Button>
              </span>
            </Tooltip>
            <Tooltip
              title={
                !checkingPreconditionsResult.success && <Typography>{checkingPreconditionsResult.message}</Typography>
              }
            >
              <span style={{ gridColumn: "1 / -1" }}>
                <Button
                  onClick={() => setAugmentationsOpen(true)}
                  disabled={!checkingPreconditionsResult.success}
                  sx={{ width: "100%", height: "100%" }}
                >
                  {augButtonLabel}
                </Button>
              </span>
            </Tooltip>
            {showQuickRecovery && (
              <Button
                color="warning"
                onClick={handleQuickShockRecovery}
                sx={{ gridColumn: "1 / -1", width: "100%", height: "100%" }}
              >
                Shock Recovery
              </Button>
            )}
            {showQuickSync && (
              <Button
                color="info"
                onClick={handleQuickSynchronize}
                sx={{ gridColumn: "1 / -1", width: "100%", height: "100%" }}
              >
                Synchronize
              </Button>
            )}
          </Box>
        </Box>
        <Box sx={{ minWidth: 0 }}>
          <EarningsElement sleeve={props.sleeve} />
          <TaskSelector sleeve={props.sleeve} abc={abc} setABC={setABC} />
          <Button onClick={setTask} sx={{ width: "100%" }}>
            Set Task
          </Button>
          <Typography whiteSpace={"pre-wrap"}>{desc}</Typography>
          {percentBar}
        </Box>
      </Paper>
      {statsOpen && <MoreStatsModal open={statsOpen} onClose={() => setStatsOpen(false)} sleeve={props.sleeve} />}
      {travelOpen && (
        <TravelModal
          open={travelOpen}
          onClose={() => setTravelOpen(false)}
          sleeve={props.sleeve}
          rerender={props.rerender}
        />
      )}
      {augmentationsOpen && (
        <SleeveAugmentationsModal
          open={augmentationsOpen}
          onClose={() => setAugmentationsOpen(false)}
          sleeve={props.sleeve}
        />
      )}
    </>
  );
}
