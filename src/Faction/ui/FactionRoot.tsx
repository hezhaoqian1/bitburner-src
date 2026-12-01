/**
 * Root React Component for displaying a Faction's UI.
 * This is the component for displaying a single faction's UI, not the list of all
 * accessible factions
 */
import React from "react";

import { DonateOption } from "./DonateOption";
import { Info } from "./Info";
import { Option } from "./Option";

import { Faction } from "../Faction";

import { Page, Router } from "../../ui/Router";
import { Player } from "@player";
import { Box, Typography, Button } from "@mui/material";

import { FactionWorkType } from "@enums";
import { CONSTANTS } from "../../Constants";
import { Settings } from "../../Settings/Settings";
import { FactionWork } from "../../Work/FactionWork";
import { calculateFactionRep } from "../../Work/Formulas";
import { getFactionAugmentationProgress } from "../FactionHelpers";
import { Reputation } from "../../ui/React/Reputation";
import { ReputationRate } from "../../ui/React/ReputationRate";
import { useCycleRerender } from "../../ui/React/hooks";
import { favorNeededToDonate } from "../formulas/donation";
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

interface IMainProps {
  faction: Faction;
  rerender: () => void;
  onAugmentations: () => void;
}

function MainPage({ faction, rerender, onAugmentations }: IMainProps): React.ReactElement {
  const factionInfo = faction.getInfo();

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

  // We have a special flag for whether this faction is the player's
  // gang faction because if the player has a gang, they cannot do any other action
  const isPlayersGang = Player.gang && Player.getGangName() === faction.name;

  // Flags for whether special options (gang, sleeve purchases, donate, etc.)
  // should be shown
  const favorToDonate = favorNeededToDonate();
  const canDonate = Number.isFinite(favorToDonate) && favorToDonate >= 0 && faction.favor >= favorToDonate;

  const hackingRepPerSec = factionInfo.offerHackingWork
    ? calculateFactionRep(Player, FactionWorkType.hacking, faction.favor) * CYCLES_PER_SEC
    : null;
  const fieldRepPerSec = factionInfo.offerFieldWork
    ? calculateFactionRep(Player, FactionWorkType.field, faction.favor) * CYCLES_PER_SEC
    : null;
  const securityRepPerSec = factionInfo.offerSecurityWork
    ? calculateFactionRep(Player, FactionWorkType.security, faction.favor) * CYCLES_PER_SEC
    : null;

  const offeredRates = [hackingRepPerSec, fieldRepPerSec, securityRepPerSec].filter(
    (rate): rate is number => rate !== null && Number.isFinite(rate),
  );
  const bestOfferedRate = offeredRates.length > 1 ? Math.max(...offeredRates) : -1;
  const augProgress = getFactionAugmentationProgress(faction);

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
              {knowAboutBitverse() && <>Note that the passive reputation gain is disabled in some BitNodes. </>}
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
  const rerender = useCycleRerender();

  if (!Player.factions.includes(faction.name)) {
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
      onAugmentations={() => Router.toPage(Page.FactionAugmentations, { faction })}
    />
  );
}
