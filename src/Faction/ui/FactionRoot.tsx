/**
 * Root React Component for displaying a Faction's UI.
 * This is the component for displaying a single faction's UI, not the list of all
 * accessible factions
 */
import React, { useEffect, useRef } from "react";

import { DonateOption } from "./DonateOption";
import { Info } from "./Info";
import { Option } from "./Option";

import { Faction } from "../Faction";
import type { FactionInfo } from "../FactionInfo";

import { GameCycleEvents } from "../../GameCycleEvents";
import { Page, Router } from "../../ui/Router";
import { Player } from "@player";
import { Box, Typography, Button } from "@mui/material";

import { FactionWorkType } from "@enums";
import { CONSTANTS } from "../../Constants";
import { Settings } from "../../Settings/Settings";
import { FactionWork, isFactionWork } from "../../Work/FactionWork";
import { calculateFactionRep } from "../../Work/Formulas";
import { type FactionAugmentationProgress, getFactionAugmentationProgress } from "../FactionHelpers";
import { formatFavor, formatMoney, formatReputation } from "../../ui/formatNumber";
import { Reputation } from "../../ui/React/Reputation";
import { ReputationRate } from "../../ui/React/ReputationRate";
import { useRerender } from "../../ui/React/hooks";
import { donationForRep, favorNeededToDonate, repFromDonation } from "../formulas/donation";
import { addRepToFavor, favorToRep, MaxFavor } from "../formulas/favor";
import { knowAboutBitverse } from "../../BitNode/BitNodeUtils";

const CYCLES_PER_SEC = 1000 / CONSTANTS.MilliPerCycle;

type FactionRootProps = {
  faction: Faction;
};

// Info text for all options on the UI
const hackingContractsInfo =
  "Complete hacking contracts for your faction. " +
  "Your effectiveness, which determines how much " +
  "reputation you gain for this faction, is based completely on your hacking skill. " +
  "You will gain hacking exp.";
const fieldWorkInfo =
  "Carry out field missions for your faction. " +
  "Your effectiveness, which determines how much " +
  "reputation you gain for this faction, is based on all of your stats equally. " +
  "You will gain exp for all stats.";
const securityWorkInfo =
  "Serve in a security detail for your faction. " +
  "Your effectiveness, which determines how much " +
  "reputation you gain for this faction, is based on your combat stats and your hacking skill. " +
  "You will gain exp for all combat stats and hacking.";
const augmentationsInfo =
  "As your reputation with this faction rises, you will " +
  "unlock augmentations, which you can purchase to enhance " +
  "your abilities.";

interface JoinedFactionSnapshot {
  isMember: true;
  factionInfo: FactionInfo;
  isPlayersGang: boolean;
  knowsBitverse: boolean;
  favorToDonate: number;
  canDonate: boolean;
  hackingRepPerSec: number | null;
  fieldRepPerSec: number | null;
  securityRepPerSec: number | null;
  bestOfferedRate: number;
  augProgress: FactionAugmentationProgress;
  rootSig: string;
}

type FactionRootSnapshot = { isMember: false; rootSig: string } | JoinedFactionSnapshot;

function computeFactionRootSnapshot(faction: Faction): FactionRootSnapshot {
  if (!Player.factions.includes(faction.name)) {
    return { isMember: false, rootSig: `unjoined\0${faction.name}` };
  }

  const factionInfo = faction.getInfo();
  const gangName = Player.gang ? Player.getGangName() : "";
  const isPlayersGang = gangName === faction.name;
  const knowsBitverse = knowAboutBitverse();

  const safeFavor = Number.isFinite(faction.favor) && faction.favor > 0 ? faction.favor : 0;
  const safeRep =
    (Number.isFinite(faction.playerReputation) || faction.playerReputation === Number.POSITIVE_INFINITY) &&
    faction.playerReputation > 0
      ? faction.playerReputation
      : 0;
  const projectedFavor = addRepToFavor(safeFavor, safeRep);
  const favorGain = Number.isFinite(projectedFavor) ? Math.max(0, projectedFavor - safeFavor) : 0;
  const hasProjectedGain = Number.isFinite(projectedFavor) && favorGain > 1e-6;
  const showRepGainBonus = safeFavor > 0 && factionInfo.offersWork() && !Player.hasGangWith(faction.name);

  const favorToDonate = favorNeededToDonate();
  const finiteThreshold = Number.isFinite(favorToDonate) && favorToDonate >= 0;
  const canDonate = finiteThreshold && faction.favor >= favorToDonate;

  const hackingRepPerSec =
    !isPlayersGang && factionInfo.offerHackingWork
      ? calculateFactionRep(Player, FactionWorkType.hacking, faction.favor) * CYCLES_PER_SEC
      : null;
  const fieldRepPerSec =
    !isPlayersGang && factionInfo.offerFieldWork
      ? calculateFactionRep(Player, FactionWorkType.field, faction.favor) * CYCLES_PER_SEC
      : null;
  const securityRepPerSec =
    !isPlayersGang && factionInfo.offerSecurityWork
      ? calculateFactionRep(Player, FactionWorkType.security, faction.favor) * CYCLES_PER_SEC
      : null;

  const offeredRates = [hackingRepPerSec, fieldRepPerSec, securityRepPerSec].filter(
    (rate): rate is number => rate !== null && Number.isFinite(rate),
  );
  const bestOfferedRate = offeredRates.length > 1 ? Math.max(...offeredRates) : -1;
  const formatRateSig = (rate: number | null): string => {
    if (rate === null || !Number.isFinite(rate)) return "";
    const isBest = bestOfferedRate > 0 && rate >= bestOfferedRate - 1e-9;
    return `${formatReputation(rate)}:${isBest ? "1" : "0"}`;
  };

  const augProgress = getFactionAugmentationProgress(faction);
  const augSig =
    augProgress.status === "locked"
      ? `L:${augProgress.name}:${formatReputation(augProgress.repReq)}:${formatReputation(augProgress.repRemaining)}`
      : augProgress.status === "all_unlocked"
      ? `U:${augProgress.unownedUniqueCount}`
      : "O";

  let donateSig = "";
  if (!isPlayersGang && factionInfo.offersWork()) {
    if (!canDonate) {
      if (finiteThreshold) {
        const reachesThresholdOnInstall = Number.isFinite(projectedFavor) && projectedFavor >= favorToDonate;
        const targetRepForDonation = favorToDonate <= MaxFavor ? favorToRep(favorToDonate) : Infinity;
        const repNeededForDonation = Math.max(0, targetRepForDonation - (favorToRep(safeFavor) + safeRep));
        const hasFiniteRepNeeded =
          favorToDonate <= MaxFavor &&
          Number.isFinite(targetRepForDonation) &&
          targetRepForDonation < Number.MAX_VALUE &&
          Number.isFinite(repNeededForDonation) &&
          repNeededForDonation < Number.MAX_VALUE;
        donateSig = `D0:${formatFavor(favorToDonate)}:${reachesThresholdOnInstall ? "1" : "0"}:${
          hasFiniteRepNeeded && repNeededForDonation > 0 ? formatReputation(repNeededForDonation) : ""
        }`;
      } else {
        donateSig = "D-";
      }
    } else {
      const nextLockedCost =
        augProgress.status === "locked" && Number.isFinite(augProgress.repRemaining) && augProgress.repRemaining > 0
          ? donationForRep(augProgress.repRemaining, Player)
          : NaN;
      const nextLockedFill = Number.isFinite(nextLockedCost) && nextLockedCost > 0 ? Math.ceil(nextLockedCost) : NaN;
      donateSig = `D1:${
        Number.isFinite(nextLockedFill) && nextLockedFill > 0 ? formatMoney(nextLockedFill) : ""
      }:${repFromDonation(1, Player)}`;
    }
  }

  let campaignSig = "";
  if (factionInfo.campaign) {
    if (Player.gang) {
      campaignSig = `G:${gangName}`;
    } else if (knowsBitverse) {
      const gangAccess = Player.canAccessGang();
      campaignSig = `C:${Player.bitNodeN}:${gangAccess.success ? "1" : "0"}:${
        gangAccess.success ? "" : gangAccess.message
      }`;
    } else {
      campaignSig = `C:${Player.bitNodeN}`;
    }
  }

  const work = Player.currentWork;
  const workSig =
    isFactionWork(work) && work.factionName === faction.name
      ? `W:${work.factionWorkType}:${Player.focus ? "1" : "0"}`
      : "W0";

  const rootSig = [
    faction.name,
    faction.isBanned ? "1" : "0",
    faction.alreadyInvited ? "1" : "0",
    isPlayersGang ? "1" : "0",
    knowsBitverse ? "1" : "0",
    formatReputation(faction.playerReputation),
    formatFavor(faction.favor),
    formatFavor(safeFavor),
    formatFavor(projectedFavor),
    formatFavor(favorGain),
    formatFavor(addRepToFavor(faction.favor, faction.playerReputation)),
    showRepGainBonus ? "1" : "0",
    hasProjectedGain ? "1" : "0",
    canDonate ? "1" : "0",
    formatRateSig(hackingRepPerSec),
    formatRateSig(fieldRepPerSec),
    formatRateSig(securityRepPerSec),
    augSig,
    donateSig,
    campaignSig,
    workSig,
  ].join("\0");

  return {
    isMember: true,
    factionInfo,
    isPlayersGang,
    knowsBitverse,
    favorToDonate,
    canDonate,
    hackingRepPerSec,
    fieldRepPerSec,
    securityRepPerSec,
    bestOfferedRate,
    augProgress,
    rootSig,
  };
}

interface IMainProps {
  faction: Faction;
  snapshot: JoinedFactionSnapshot;
  rerender: () => void;
  onAugmentations: () => void;
}

function MainPage({ faction, snapshot, rerender, onAugmentations }: IMainProps): React.ReactElement {
  const {
    factionInfo,
    isPlayersGang,
    knowsBitverse,
    favorToDonate,
    canDonate,
    hackingRepPerSec,
    fieldRepPerSec,
    securityRepPerSec,
    bestOfferedRate,
    augProgress,
  } = snapshot;

  function startWork(): void {
    Player.startFocusing();
    Router.toPage(Page.Work);
  }

  function startFieldWork(faction: Faction): void {
    Player.startWork(
      new FactionWork({
        singularity: false,
        faction: faction.name,
        factionWorkType: FactionWorkType.field,
      }),
    );
    startWork();
  }

  function startHackingContracts(faction: Faction): void {
    Player.startWork(
      new FactionWork({
        singularity: false,
        faction: faction.name,
        factionWorkType: FactionWorkType.hacking,
      }),
    );
    startWork();
  }

  function startSecurityWork(faction: Faction): void {
    Player.startWork(
      new FactionWork({
        singularity: false,
        faction: faction.name,
        factionWorkType: FactionWorkType.security,
      }),
    );
    startWork();
  }

  const renderWorkRateMeta = (ratePerSec: number | null): React.ReactNode => {
    if (ratePerSec === null || !Number.isFinite(ratePerSec)) {
      return null;
    }
    const isBest = bestOfferedRate > 0 && ratePerSec >= bestOfferedRate - 1e-9;
    return (
      <Typography variant="body2" sx={{ color: Settings.theme.rep }}>
        Est. <ReputationRate reputation={ratePerSec} /> (focused)
        {isBest && (
          <Box component="span" sx={{ color: Settings.theme.success, ml: 1 }}>
            (Best for your current stats)
          </Box>
        )}
      </Typography>
    );
  };

  const augProgressMeta =
    augProgress.status === "locked" ? (
      <Typography variant="body2" color="secondary">
        Next locked Augmentation: <b>{augProgress.name}</b> at <Reputation reputation={augProgress.repReq} /> rep (
        <Reputation reputation={augProgress.repRemaining} /> more needed)
      </Typography>
    ) : augProgress.status === "all_unlocked" ? (
      <Typography variant="body2" sx={{ color: Settings.theme.success }}>
        All {augProgress.unownedUniqueCount} remaining unique Augmentation
        {augProgress.unownedUniqueCount === 1 ? "" : "s"} unlocked — ready to purchase!
      </Typography>
    ) : null;

  return (
    <Box sx={{ pr: { md: "200px" } }}>
      <Button onClick={() => Router.toPage(Page.Factions)}>Back</Button>
      <Typography variant="h4" color="primary">
        {faction.name}
      </Typography>
      <Info faction={faction} factionInfo={factionInfo} />
      {!isPlayersGang && (
        <>
          {factionInfo.offersWork() && (
            <Typography>
              Perform work/carry out assignments for your faction to help further its cause! By doing so, you will earn
              reputation for your faction. You will also gain reputation passively over time, although at a very slow
              rate.&nbsp;
              {knowsBitverse && <>Note that the passive reputation gain is disabled in some BitNodes. </>}
              Earning reputation will allow you to purchase augmentations through this faction, which are powerful
              upgrades that enhance your abilities.
            </Typography>
          )}
          {factionInfo.offerHackingWork && (
            <Option
              buttonText={"Hacking Contracts"}
              infoText={hackingContractsInfo}
              meta={renderWorkRateMeta(hackingRepPerSec)}
              onClick={() => startHackingContracts(faction)}
            />
          )}
          {factionInfo.offerFieldWork && (
            <Option
              buttonText={"Field Work"}
              infoText={fieldWorkInfo}
              meta={renderWorkRateMeta(fieldRepPerSec)}
              onClick={() => startFieldWork(faction)}
            />
          )}
          {factionInfo.offerSecurityWork && (
            <Option
              buttonText={"Security Work"}
              infoText={securityWorkInfo}
              meta={renderWorkRateMeta(securityRepPerSec)}
              onClick={() => startSecurityWork(faction)}
            />
          )}
          {factionInfo.offersWork() && (
            <DonateOption faction={faction} rerender={rerender} favorToDonate={favorToDonate} disabled={!canDonate} />
          )}
        </>
      )}
      <Option
        buttonText={"Purchase Augmentations"}
        infoText={augmentationsInfo}
        meta={augProgressMeta}
        onClick={onAugmentations}
      />
    </Box>
  );
}

export function FactionRoot({ faction }: FactionRootProps): React.ReactElement {
  const rerender = useRerender();
  const snapshot = computeFactionRootSnapshot(faction);
  const factionRef = useRef<Faction>(faction);
  const lastSigRef = useRef<string>(snapshot.rootSig);
  factionRef.current = faction;
  lastSigRef.current = snapshot.rootSig;

  useEffect(() => {
    return GameCycleEvents.subscribe(() => {
      const nextSig = computeFactionRootSnapshot(factionRef.current).rootSig;
      if (nextSig !== lastSigRef.current) {
        lastSigRef.current = nextSig;
        rerender();
      }
    });
  }, [rerender]);

  if (!snapshot.isMember) {
    return (
      <>
        <Typography variant="h4" color="primary">
          You have not joined {faction.name} yet!
        </Typography>
        <Button onClick={() => Router.toPage(Page.Factions)}>Back to Factions</Button>
      </>
    );
  }

  return (
    <MainPage
      rerender={rerender}
      faction={faction}
      snapshot={snapshot}
      onAugmentations={() => Router.toPage(Page.FactionAugmentations, { faction })}
    />
  );
}
