import React, { useEffect, useRef, useState } from "react";

import { Faction } from "../Faction";
import { getFactionAugmentationProgress } from "../FactionHelpers";
import { GameCycleEvents } from "../../GameCycleEvents";
import { Player } from "@player";
import { canDonate, donate, donationForRep, repFromDonation } from "../formulas/donation";
import { addRepToFavor, favorToRep, MaxFavor } from "../formulas/favor";
import { Favor } from "../../ui/React/Favor";
import { useRerender } from "../../ui/React/hooks";

import { Money } from "../../ui/React/Money";
import { Reputation } from "../../ui/React/Reputation";

import { dialogBoxCreate } from "../../ui/React/DialogBox";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import Paper from "@mui/material/Paper";
import Button from "@mui/material/Button";
import { NumberInput } from "../../ui/React/NumberInput";
import MathNotation from "../../Documentation/data/MathNotation.json";
import { MathNotationOutput } from "../../Documentation/ui/MathNotationOutput";

type DonateOptionProps = {
  faction: Faction;
  disabled: boolean;
  favorToDonate: number;
  rerender: () => void;
};

/** React component for a donate option on the Faction UI */
export function DonateOption({ faction, favorToDonate, disabled, rerender }: DonateOptionProps): React.ReactElement {
  const [donateInputText, setDonateInputText] = useState<string>("");
  const [donateAmt, setDonateAmt] = useState<number>(NaN);
  const localRerender = useRerender();

  const shouldWatchAffordability = !disabled && Number.isFinite(donateAmt) && donateAmt > 0;
  const affordabilitySig = shouldWatchAffordability
    ? `${canDonate(donateAmt) ? "1" : "0"}:${Player.money < donateAmt ? "1" : "0"}`
    : "";
  const latestAffordabilityRef = useRef({ donateAmt, affordabilitySig });
  latestAffordabilityRef.current = { donateAmt, affordabilitySig };

  useEffect(() => {
    if (!shouldWatchAffordability) return;
    return GameCycleEvents.subscribe(() => {
      const latest = latestAffordabilityRef.current;
      const nextSig = `${canDonate(latest.donateAmt) ? "1" : "0"}:${Player.money < latest.donateAmt ? "1" : "0"}`;
      if (nextSig !== latest.affordabilitySig) {
        latest.affordabilitySig = nextSig;
        localRerender();
      }
    });
  }, [shouldWatchAffordability, localRerender]);

  const previewRepGain = canDonate(donateAmt) ? repFromDonation(donateAmt, Player) : 0;
  const canSubmitDonation = !disabled && canDonate(donateAmt) && Number.isFinite(previewRepGain) && previewRepGain > 0;

  function onDonate(): void {
    if (!canSubmitDonation) {
      return;
    }
    const repGain = donate(donateAmt, faction);
    if (repGain > 0) {
      const donatedAmount = donateAmt;
      setDonateInputText("");
      setDonateAmt(NaN);
      dialogBoxCreate(
        <>
          You just donated <Money money={donatedAmount} /> to {faction.name} to gain <Reputation reputation={repGain} />{" "}
          reputation.
        </>,
      );
      rerender();
    }
  }

  function Status(): React.ReactElement {
    if (isNaN(donateAmt)) {
      if (donateInputText.trim() !== "") {
        return <Typography color="error">Invalid donate amount entered!</Typography>;
      }
      return <></>;
    }
    if (!canDonate(donateAmt)) {
      if (Number.isFinite(donateAmt) && donateAmt > 0 && Player.money < donateAmt) {
        return <Typography color="error">Insufficient funds</Typography>;
      }
      return <Typography color="error">Invalid donate amount entered!</Typography>;
    }
    if (!Number.isFinite(previewRepGain) || previewRepGain <= 0) {
      return (
        <Typography sx={{ color: "warning.main" }}>
          Donations currently grant 0 reputation (faction reputation gain multiplier is 0).
        </Typography>
      );
    }
    return (
      <Typography>
        This donation will grant +<Reputation reputation={previewRepGain} /> rep
      </Typography>
    );
  }

  const safeFavor = Number.isFinite(faction.favor) && faction.favor > 0 ? faction.favor : 0;
  const safeRep =
    (Number.isFinite(faction.playerReputation) || faction.playerReputation === Number.POSITIVE_INFINITY) &&
    faction.playerReputation > 0
      ? faction.playerReputation
      : 0;
  const projectedFavor = addRepToFavor(safeFavor, safeRep);
  const finiteThreshold = Number.isFinite(favorToDonate) && favorToDonate >= 0;
  const reachesThresholdOnInstall =
    finiteThreshold && Number.isFinite(projectedFavor) && projectedFavor >= favorToDonate;
  const targetRepForDonation = finiteThreshold && favorToDonate <= MaxFavor ? favorToRep(favorToDonate) : Infinity;
  const currentTotalRep = favorToRep(safeFavor) + safeRep;
  const repNeededForDonation = Math.max(0, targetRepForDonation - currentTotalRep);
  const hasFiniteRepNeeded =
    finiteThreshold &&
    favorToDonate <= MaxFavor &&
    Number.isFinite(targetRepForDonation) &&
    targetRepForDonation < Number.MAX_VALUE &&
    Number.isFinite(repNeededForDonation) &&
    repNeededForDonation < Number.MAX_VALUE;

  const augProgress = !disabled ? getFactionAugmentationProgress(faction) : null;
  const nextLockedDonationCost =
    augProgress &&
    augProgress.status === "locked" &&
    Number.isFinite(augProgress.repRemaining) &&
    augProgress.repRemaining > 0
      ? donationForRep(augProgress.repRemaining, Player)
      : NaN;
  const nextLockedFillAmount =
    Number.isFinite(nextLockedDonationCost) && nextLockedDonationCost > 0 ? Math.ceil(nextLockedDonationCost) : NaN;
  const canFillNextLocked = Number.isFinite(nextLockedFillAmount) && nextLockedFillAmount > 0;

  return (
    <Paper sx={{ my: 1, p: 1 }}>
      {disabled ? (
        finiteThreshold ? (
          <>
            <Typography>
              Unlock donations at <Favor favor={favorToDonate} /> favor with {faction.name}
            </Typography>
            <Typography variant="body2" color="secondary" sx={{ mt: 0.5 }}>
              Current: <Favor favor={safeFavor} /> / <Favor favor={favorToDonate} /> favor · After install:{" "}
              <Favor favor={projectedFavor} /> favor
            </Typography>
            {reachesThresholdOnInstall ? (
              <Typography variant="body2" sx={{ color: "success.main", mt: 0.5 }}>
                Installing Augmentations now will reach &gt;= <Favor favor={favorToDonate} /> favor and unlock donations
                next run.
              </Typography>
            ) : hasFiniteRepNeeded && repNeededForDonation > 0 ? (
              <Typography variant="body2" sx={{ color: "warning.main", mt: 0.5 }}>
                Need ~<Reputation reputation={repNeededForDonation} /> more rep this run to unlock donations on install.
              </Typography>
            ) : null}
          </>
        ) : (
          <Typography color="secondary">Donations are not available for {faction.name}.</Typography>
        )
      ) : (
        <>
          <Status />
          <NumberInput
            value={donateInputText}
            onTextChange={setDonateInputText}
            onChange={setDonateAmt}
            placeholder={"Donation amount"}
            disabled={disabled}
            InputProps={{
              endAdornment: (
                <Button onClick={onDonate} disabled={!canSubmitDonation}>
                  Donate
                </Button>
              ),
            }}
          />
          {augProgress && augProgress.status === "locked" && canFillNextLocked && (
            <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 1, my: 0.75 }}>
              <Typography variant="body2" color="secondary">
                Next locked Augmentation (<b>{augProgress.name}</b>): ~<Money money={nextLockedFillAmount} /> for{" "}
                <Reputation reputation={augProgress.repRemaining} /> rep
              </Typography>
              <Button
                size="small"
                disabled={!canFillNextLocked}
                onClick={() => {
                  setDonateInputText(String(nextLockedFillAmount));
                  setDonateAmt(nextLockedFillAmount);
                }}
              >
                Fill
              </Button>
            </Box>
          )}
          <MathNotationOutput notation={MathNotation.RepDonation} />
        </>
      )}
    </Paper>
  );
}
