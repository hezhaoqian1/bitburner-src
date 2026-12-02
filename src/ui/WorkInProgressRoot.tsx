import React, { useEffect, useState } from "react";
import { Box, Button, Container, Paper, Table, TableBody, Tooltip, Typography } from "@mui/material";

import { Player } from "@player";
import { AugmentationName, CompanyName, FactionWorkType, LocationName } from "@enums";

import { ConfirmationModal } from "./React/ConfirmationModal";
import { Money } from "./React/Money";
import { MoneyRate } from "./React/MoneyRate";
import { ProgressBar } from "./React/Progress";
import { Reputation } from "./React/Reputation";
import { ReputationRate } from "./React/ReputationRate";
import { StatsRow } from "./React/StatsRow";
import { useCycleRerender } from "./React/hooks";

import { Companies } from "../Company/Companies";
import type { CompanyPosition } from "../Company/CompanyPosition";
import { CompanyPositions } from "../Company/CompanyPositions";
import { getNextOfferedCompanyPosition } from "../Company/GetNextCompanyPosition";
import { calculateEffectiveRequiredReputation } from "../Company/utils";
import { CONSTANTS } from "../Constants";
import { Factions } from "../Faction/Factions";
import { getFactionAugmentationProgress } from "../Faction/FactionHelpers";
import { Locations } from "../Locations/Locations";
import { GetServer } from "../Server/AllServers";
import { SpecialServers } from "../Server/data/SpecialServers";
import { isBackdoorInstalled, isBackdoorInstalledInCompanyServer } from "../Server/ServerHelpers";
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
import { formatExp, formatPercent, formatReputation } from "./formatNumber";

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

function safeNonNegFinite(val: number): number {
  return Number.isFinite(val) && val > 0 ? val : 0;
}

function safeRatePerSec(val: number): number {
  if (!Number.isFinite(val) || val <= 0) {
    return 0;
  }
  const perSec = val * CYCLES_PER_SEC;
  return Number.isFinite(perSec) && perSec > 0 ? perSec : 0;
}

function ExpRows(rate: WorkStats): React.ReactElement[] {
  const hackPerSec = safeRatePerSec(rate.hackExp);
  const strPerSec = safeRatePerSec(rate.strExp);
  const defPerSec = safeRatePerSec(rate.defExp);
  const dexPerSec = safeRatePerSec(rate.dexExp);
  const agiPerSec = safeRatePerSec(rate.agiExp);
  const chaPerSec = safeRatePerSec(rate.chaExp);
  return filterTruthy([
    hackPerSec > 0 && (
      <StatsRow
        key="hack"
        name="Hacking Exp"
        color={Settings.theme.hack}
        data={{
          content: `${formatExp(hackPerSec)} / sec`,
        }}
      />
    ),
    strPerSec > 0 && (
      <StatsRow
        key="str"
        name="Strength Exp"
        color={Settings.theme.combat}
        data={{
          content: `${formatExp(strPerSec)} / sec`,
        }}
      />
    ),
    defPerSec > 0 && (
      <StatsRow
        key="def"
        name="Defense Exp"
        color={Settings.theme.combat}
        data={{
          content: `${formatExp(defPerSec)} / sec`,
        }}
      />
    ),
    dexPerSec > 0 && (
      <StatsRow
        key="dex"
        name="Dexterity Exp"
        color={Settings.theme.combat}
        data={{
          content: `${formatExp(dexPerSec)} / sec`,
        }}
      />
    ),
    agiPerSec > 0 && (
      <StatsRow
        key="agi"
        name="Agility Exp"
        color={Settings.theme.combat}
        data={{
          content: `${formatExp(agiPerSec)} / sec`,
        }}
      />
    ),
    chaPerSec > 0 && (
      <StatsRow
        key="cha"
        name="Charisma Exp"
        color={Settings.theme.cha}
        data={{
          content: `${formatExp(chaPerSec)} / sec`,
        }}
      />
    ),
  ]);
}

/* Because crime exp is given all at once at the end, we don't care about the cycles per second. */
function CrimeExpRows(rate: WorkStats): React.ReactElement[] {
  const hackExp = safeNonNegFinite(rate.hackExp);
  const strExp = safeNonNegFinite(rate.strExp);
  const defExp = safeNonNegFinite(rate.defExp);
  const dexExp = safeNonNegFinite(rate.dexExp);
  const agiExp = safeNonNegFinite(rate.agiExp);
  const chaExp = safeNonNegFinite(rate.chaExp);
  return filterTruthy([
    hackExp > 0 && (
      <StatsRow
        key="hack"
        name="Hacking Exp"
        color={Settings.theme.hack}
        data={{
          content: `${formatExp(hackExp)}`,
        }}
      />
    ),
    strExp > 0 && (
      <StatsRow
        key="str"
        name="Strength Exp"
        color={Settings.theme.combat}
        data={{
          content: `${formatExp(strExp)}`,
        }}
      />
    ),
    defExp > 0 && (
      <StatsRow
        key="def"
        name="Defense Exp"
        color={Settings.theme.combat}
        data={{
          content: `${formatExp(defExp)}`,
        }}
      />
    ),
    dexExp > 0 && (
      <StatsRow
        key="dex"
        name="Dexterity Exp"
        color={Settings.theme.combat}
        data={{
          content: `${formatExp(dexExp)}`,
        }}
      />
    ),
    agiExp > 0 && (
      <StatsRow
        key="agi"
        name="Agility Exp"
        color={Settings.theme.combat}
        data={{
          content: `${formatExp(agiExp)}`,
        }}
      />
    ),
    chaExp > 0 && (
      <StatsRow
        key="cha"
        name="Charisma Exp"
        color={Settings.theme.cha}
        data={{
          content: `${formatExp(chaExp)}`,
        }}
      />
    ),
  ]);
}

export function WorkInProgressRoot(): React.ReactElement {
  useCycleRerender();
  const [confirmCancelGraftOpen, setConfirmCancelGraftOpen] = useState(false);

  const currentWork = Player.currentWork;
  const activeGraftAugName = isGraftingWork(currentWork) ? currentWork.augmentation : null;

  useEffect(() => {
    if (currentWork !== null) {
      return;
    }
    const timerId = setTimeout(() => {
      /**
       * We must check again before routing to the Terminal page. The player might have started an action right before
       * the callback of setTimeout is called.
       */
      if (Player.currentWork === null) {
        Router.toPage(Page.Terminal);
      }
    }, 0);
    return () => clearTimeout(timerId);
  }, [currentWork]);

  useEffect(() => {
    setConfirmCancelGraftOpen(false);
  }, [activeGraftAugName]);

  let workInfo: IWorkInfo = {
    buttons: {
      cancel: () => undefined,
    },
    title: "",
    stopText: "",
  };

  if (currentWork === null) {
    return <></>;
  }

  let graftCancelModal: React.ReactElement | null = null;

  if (isCrimeWork(currentWork)) {
    const crime = currentWork.getCrime();
    const safeCrimeTime = safeNonNegFinite(crime.time);
    const safeUnitCompleted = safeNonNegFinite(currentWork.unitCompleted);
    const rawCompletion = safeCrimeTime > 0 ? (safeUnitCompleted / safeCrimeTime) * 100 : 100;
    const completion = Number.isFinite(rawCompletion) ? Math.min(100, Math.max(0, rawCompletion)) : 0;
    const remaining = Math.max(0, safeCrimeTime - safeUnitCompleted);
    const gains = currentWork.earnings();
    const safeMoneyGain = Number.isFinite(gains.money) ? gains.money : 0;
    const rawChance = crime.successRate(Player);
    const successChance = Number.isFinite(rawChance) ? Math.max(0, Math.min(1, rawChance)) : 0;
    const rawExpectedMoneyPerSec =
      safeCrimeTime > 0 && safeMoneyGain > 0 ? (successChance * safeMoneyGain) / (safeCrimeTime / 1000) : 0;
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
          <td colSpan={2}>
            <Typography>
              Success chance: {formatPercent(successChance)} | Time: {convertTimeMsToTimeElapsedString(safeCrimeTime)} |
              Expected: <Money money={expectedMoneyPerSec} />
              /sec
            </Typography>
            <Typography>Gains (on success &mdash; 25% stat EXP on failure)</Typography>
          </td>
        </tr>,
        <StatsRow key="money" name="Money:" color={Settings.theme.money}>
          <Typography>
            <Money money={safeMoneyGain} />
          </Typography>
        </StatsRow>,
        ...CrimeExpRows(gains),
      ],
      progress: {
        remaining,
        percentage: completion,
      },

      stopText: "Stop committing crime",
    };
  }

  if (isClassWork(currentWork)) {
    const classWork = currentWork;

    let stopText = "";
    if (classWork.isGym()) {
      stopText = "Stop training at gym";
    } else {
      stopText = "Stop taking course";
    }

    const rates = classWork.calculateRates();
    const safeEarnedMoney = Number.isFinite(classWork.earnings.money) ? classWork.earnings.money : 0;
    const rawMoneyRate = rates.money * CYCLES_PER_SEC;
    const safeMoneyRate = Number.isFinite(rawMoneyRate) ? rawMoneyRate : 0;
    const safeElapsed = safeNonNegFinite(classWork.cyclesWorked * CONSTANTS.MilliPerCycle);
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
            <Money money={safeEarnedMoney} /> (<MoneyRate money={safeMoneyRate} />)
          </Typography>
        </StatsRow>,
        ...ExpRows(rates),
      ],
      progress: {
        elapsed: safeElapsed,
      },

      stopText: stopText,
    };
  }

  if (isCreateProgramWork(currentWork)) {
    const create = currentWork;
    const rawNeeded = create.unitNeeded();
    const safeNeeded = safeNonNegFinite(rawNeeded);
    const safeCompleted = safeNonNegFinite(create.unitCompleted);
    const rawCompletion = safeNeeded > 0 ? (safeCompleted / safeNeeded) * 100 : 100;
    const completion = Number.isFinite(rawCompletion) ? Math.min(100, Math.max(0, rawCompletion)) : 0;
    const safeRate = safeNonNegFinite(create.unitRate);
    const rawRemaining =
      safeRate > 0 ? Math.max(0, ((safeNeeded - safeCompleted) / safeRate) * CONSTANTS.MilliPerCycle) : undefined;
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

  if (isGraftingWork(currentWork)) {
    const graftWork = currentWork;
    const rawNeeded = graftWork.unitNeeded();
    const safeNeeded = safeNonNegFinite(rawNeeded);
    const safeCompleted = safeNonNegFinite(graftWork.unitCompleted);
    const rawCompletion = safeNeeded > 0 ? (safeCompleted / safeNeeded) * 100 : 100;
    const completion = Number.isFinite(rawCompletion) ? Math.min(100, Math.max(0, rawCompletion)) : 0;
    const safeRate = safeNonNegFinite(graftWork.unitRate);
    const rawRemaining =
      safeRate > 0 ? Math.max(0, ((safeNeeded - safeCompleted) / safeRate) * CONSTANTS.MilliPerCycle) : undefined;
    const remainingTime = rawRemaining !== undefined && Number.isFinite(rawRemaining) ? rawRemaining : undefined;
    workInfo = {
      buttons: {
        cancel: () => {
          setConfirmCancelGraftOpen(true);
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
    graftCancelModal = (
      <ConfirmationModal
        open={confirmCancelGraftOpen}
        onClose={() => setConfirmCancelGraftOpen(false)}
        onConfirm={() => {
          setConfirmCancelGraftOpen(false);
          if (!isGraftingWork(Player.currentWork)) {
            return;
          }
          Player.finishWork(true);
          Router.toPage(Page.Terminal);
        }}
        confirmationText={
          <Typography component="div">
            Stop grafting <b>{graftWork.augmentation}</b> ({completion.toFixed(2)}% progress will be lost)?
            <br />
            <br />
            <Typography component="span" sx={{ color: "warning.main", fontWeight: 600 }}>
              Progress will not be saved and the grafting cost will not be refunded.
            </Typography>
          </Typography>
        }
      />
    );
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
          elapsed: safeNonNegFinite(Player.currentWork.cyclesWorked * CONSTANTS.MilliPerCycle),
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
      const repRatePerSec = gains.reputation * CYCLES_PER_SEC;
      const safeCompanyRep = Number.isFinite(companyRep) && companyRep > 0 ? companyRep : 0;
      const formatCompanyRepEta = (repRemaining: number): string => {
        if (
          !Number.isFinite(repRemaining) ||
          repRemaining <= 0 ||
          !Number.isFinite(repRatePerSec) ||
          repRatePerSec <= 0
        ) {
          return "";
        }
        const etaMs = (repRemaining / repRatePerSec) * 1000;
        if (!Number.isFinite(etaMs) || etaMs <= 0 || etaMs >= 1e15) {
          return "";
        }
        return `, ~${convertTimeMsToTimeElapsedString(etaMs)}`;
      };

      const currentPosObj = CompanyPositions[position];
      const immediateNextPos = getNextOfferedCompanyPosition(comp, currentPosObj);
      let promotionTargetNode: React.ReactNode = null;
      if (immediateNextPos !== null) {
        if (Player.isQualified(comp, immediateNextPos)) {
          let promoted: CompanyPosition = immediateNextPos;
          const visited = new Set([promoted.name]);
          let candidate = getNextOfferedCompanyPosition(comp, promoted);
          while (candidate !== null && !visited.has(candidate.name)) {
            if (!Player.isQualified(comp, candidate)) break;
            visited.add(candidate.name);
            promoted = candidate;
            candidate = getNextOfferedCompanyPosition(comp, promoted);
          }
          promotionTargetNode = (
            <Box component="span" sx={{ display: "block", mt: 0.5, color: Settings.theme.success }}>
              Promotion ready! Visit Company / Jobs to claim <b>{promoted.name}</b>.
            </Box>
          );
        } else {
          const effectivePromoRep = calculateEffectiveRequiredReputation(
            comp.name,
            immediateNextPos.requiredReputation,
          );
          const promoRepLeft = Math.max(0, effectivePromoRep - safeCompanyRep);
          const reqSkills = immediateNextPos.requiredSkills(comp.jobStatReqOffset);
          const missingSkills: string[] = [];
          for (const [skillName, reqVal] of Object.entries(reqSkills) as [keyof typeof reqSkills, number][]) {
            if (reqVal > 0 && !(Player.skills[skillName] >= reqVal)) {
              const label = `${skillName.charAt(0).toUpperCase()}${skillName.slice(1)}`;
              missingSkills.push(`${label} ${reqVal}`);
            }
          }
          const parts: string[] = [];
          if (promoRepLeft > 0) {
            parts.push(`${formatReputation(promoRepLeft)} rep left${formatCompanyRepEta(promoRepLeft)}`);
          }
          if (missingSkills.length > 0) {
            parts.push(`needs ${missingSkills.join(", ")}`);
          }
          promotionTargetNode = (
            <Box component="span" sx={{ display: "block", mt: 0.5, color: Settings.theme.secondary }}>
              Next promotion: <b>{immediateNextPos.name}</b>
              {parts.length > 0 ? ` (${parts.join("; ")})` : ""}
            </Box>
          );
        }
      }

      let corpFactionNode: React.ReactNode = null;
      if (comp.relatedFaction) {
        const relatedFac = Factions[comp.relatedFaction];
        if (relatedFac && !relatedFac.isMember && !relatedFac.isBanned) {
          if (relatedFac.alreadyInvited) {
            corpFactionNode = (
              <Box component="span" sx={{ display: "block", mt: 0.5, color: Settings.theme.success }}>
                Faction invitation received — check Factions to join!
              </Box>
            );
          } else {
            const effectiveCorpRep = calculateEffectiveRequiredReputation(
              comp.name,
              CONSTANTS.CorpFactionRepRequirement,
            );
            const corpRepLeft = Math.max(0, effectiveCorpRep - safeCompanyRep);
            const serverBackdoored = isBackdoorInstalledInCompanyServer(comp.name);
            const fulcrumSecretServer =
              comp.name === CompanyName.FulcrumTechnologies
                ? GetServer(SpecialServers.FulcrumSecretTechnologies)
                : null;
            const needsFulcrumSecretBackdoor =
              comp.name === CompanyName.FulcrumTechnologies &&
              !(fulcrumSecretServer !== null && isBackdoorInstalled(fulcrumSecretServer));
            if (corpRepLeft <= 0) {
              corpFactionNode = (
                <Box
                  component="span"
                  sx={{
                    display: "block",
                    mt: 0.5,
                    color: needsFulcrumSecretBackdoor ? Settings.theme.warning : Settings.theme.success,
                  }}
                >
                  {needsFulcrumSecretBackdoor
                    ? `Faction invitation reputation met (${formatReputation(
                        effectiveCorpRep,
                      )} rep) — also requires backdooring Fulcrum's hidden server.`
                    : `Faction invitation reputation met (${formatReputation(effectiveCorpRep)} rep)!`}
                </Box>
              );
            } else {
              corpFactionNode = (
                <Box component="span" sx={{ display: "block", mt: 0.5, color: Settings.theme.secondary }}>
                  Faction invitation at <Reputation reputation={effectiveCorpRep} /> rep
                  {serverBackdoored ? " (25% backdoor discount)" : ""} (<Reputation reputation={corpRepLeft} /> left
                  {formatCompanyRepEta(corpRepLeft)})
                </Box>
              );
            }
          }
        }
      }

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
            {promotionTargetNode}
            {corpFactionNode}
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
          elapsed: safeNonNegFinite(Player.currentWork.cyclesWorked * CONSTANTS.MilliPerCycle),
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

  const progressPct =
    workInfo.progress?.percentage !== undefined && Number.isFinite(workInfo.progress.percentage)
      ? Math.min(100, Math.max(0, workInfo.progress.percentage))
      : undefined;

  return (
    <Container
      maxWidth="md"
      sx={{
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        minHeight: "calc(100vh - 16px)",
        py: 2,
        pr: { md: "200px" },
        boxSizing: "border-box",
      }}
    >
      <Paper sx={{ p: 1, mb: 1 }}>
        <Typography variant="h6">{workInfo.title}</Typography>
        {workInfo.description && <Typography component="div">{workInfo.description}</Typography>}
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
              {progressPct !== undefined && <Typography>{progressPct.toFixed(2)}% done</Typography>}
            </Box>
            {progressPct !== undefined && <ProgressBar variant="determinate" value={progressPct} color="primary" />}
          </Box>
        )}

        <Box
          display="grid"
          sx={{ gridTemplateColumns: `repeat(${Object.keys(workInfo.buttons).length}, 1fr)`, gap: 1.5 }}
        >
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
      {graftCancelModal}
    </Container>
  );
}
