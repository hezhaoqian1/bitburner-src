import React, { useState, useEffect } from "react";
import { Augmentations } from "../../Augmentation/Augmentations";
import { getAugCost } from "../../Augmentation/AugmentationHelpers";
import { formatRepRange, getFactionAugmentationGuidance, isFactionInfoRevealed } from "../factionGuidance";
import { getFactionAugmentationsFiltered, joinFaction } from "../FactionHelpers";
import { Modal } from "../../ui/React/Modal";
import { EventEmitter } from "../../utils/EventEmitter";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import { Report } from "@mui/icons-material";
import { Settings } from "../../Settings/Settings";
import { AugmentationName, FactionName, ToastVariant } from "@enums";
import { Player } from "@player";
import { Factions } from "../Factions";
import { Favor } from "../../ui/React/Favor";
import { SnackbarEvents } from "../../ui/React/Snackbar";
import { formatFavor, formatReputation } from "../../ui/formatNumber";

type NewInvitation = {
  type: "New";
  factionName: FactionName;
};

type ClearAllInvitations = {
  type: "ClearAll";
};

type FactionInvitationEvent = NewInvitation | ClearAllInvitations;

export const FactionInvitationEvents = new EventEmitter<[FactionInvitationEvent]>();

interface InvitationQueueState {
  factions: FactionName[];
  shownIndex: number;
  batchTotal: number;
}

const EMPTY_QUEUE: InvitationQueueState = {
  factions: [],
  shownIndex: 1,
  batchTotal: 0,
};

export function FactionInvitationManager({ hidden }: { hidden: boolean }): React.ReactElement {
  const [queue, setQueue] = useState<InvitationQueueState>(EMPTY_QUEUE);

  useEffect(
    () =>
      FactionInvitationEvents.subscribe((event) => {
        if (event.type === "ClearAll") {
          setQueue(EMPTY_QUEUE);
          return;
        }
        setQueue((current) => {
          if (current.factions.includes(event.factionName)) {
            return current;
          }
          if (current.factions.length === 0) {
            return {
              factions: [event.factionName],
              shownIndex: 1,
              batchTotal: 1,
            };
          }
          return {
            factions: [...current.factions, event.factionName],
            shownIndex: current.shownIndex,
            batchTotal: current.batchTotal + 1,
          };
        });
      }),
    [],
  );

  function close(): void {
    setQueue((current) => {
      const remainingBeforeBanFilter = current.factions.slice(1);
      const remaining = remainingBeforeBanFilter.filter((name) => !Factions[name].isBanned);
      if (remaining.length === 0) {
        return EMPTY_QUEUE;
      }
      const removedBannedCount = remainingBeforeBanFilter.length - remaining.length;
      const nextShownIndex = current.shownIndex + 1;
      const nextBatchTotal = Math.max(nextShownIndex + remaining.length - 1, current.batchTotal - removedBannedCount);
      return {
        factions: remaining,
        shownIndex: nextShownIndex,
        batchTotal: nextBatchTotal,
      };
    });
  }

  const faction = queue.factions.length > 0 ? Factions[queue.factions[0]] : null;
  const factionInfo = faction?.getInfo();
  const enemies = factionInfo?.enemies ?? [];

  const totalInvitations = queue.batchTotal;
  const currentInvitationIdx = queue.shownIndex;

  const ownedOrQueuedAugs = new Set<AugmentationName>();
  if (faction) {
    for (const aug of Player.augmentations) {
      ownedOrQueuedAugs.add(aug.name);
    }
    for (const aug of Player.queuedAugmentations) {
      ownedOrQueuedAugs.add(aug.name);
    }
  }

  const guidance = faction
    ? getFactionAugmentationGuidance({
        factionName: faction.name,
        availableAugs: getFactionAugmentationsFiltered(faction),
        augmentations: Augmentations,
        getRepCost: (aug) => getAugCost(aug).repCost,
        ownedOrQueuedAugs,
      })
    : null;
  const unownedUniqueAugs = guidance?.unownedCount ?? 0;
  const exclusiveAugs = guidance?.exclusiveCount ?? 0;
  const repRange =
    guidance && guidance.unownedCount > 0 ? formatRepRange(guidance.minRep, guidance.maxRep, formatReputation) : null;

  const workTypes: string[] = [];
  if (factionInfo?.offerHackingWork) workTypes.push("Hacking");
  if (factionInfo?.offerFieldWork) workTypes.push("Field");
  if (factionInfo?.offerSecurityWork) workTypes.push("Security");

  const isFirstTimePlayer =
    faction !== null &&
    Player.bitNodeN === 1 &&
    Player.sourceFiles.size === 0 &&
    Player.factions.length === 0 &&
    Player.augmentations.length === 0 &&
    Player.queuedAugmentations.length === 0 &&
    !Object.values(Factions).some((entry) => Number.isFinite(entry.favor) && entry.favor > 0);
  const showFirstTimeWorkHint = isFirstTimePlayer && Boolean(factionInfo?.offersWork());

  function join(event: React.MouseEvent<HTMLButtonElement>): void {
    if (!event.isTrusted || faction === null || !faction.alreadyInvited || faction.isBanned) {
      return;
    }
    const showJoinedToast = showFirstTimeWorkHint;
    const joinedName = faction.name;
    joinFaction(faction);
    if (showJoinedToast) {
      SnackbarEvents.emit(`Joined ${joinedName} — open Factions to earn rep & augs.`, ToastVariant.SUCCESS, 4000);
    }
    close();
  }

  return (
    <Modal open={!hidden && faction !== null} onClose={close}>
      {totalInvitations > 1 && (
        <Typography variant="body2" color="secondary" sx={{ mb: 0.5 }}>
          Invitation {currentInvitationIdx} of {totalInvitations}
        </Typography>
      )}
      <Typography variant="h4">You received a faction invitation.</Typography>
      <Typography>
        Would you like to join <b>{faction?.name}</b>?
      </Typography>
      {showFirstTimeWorkHint && (
        <Typography variant="body2" color="secondary" sx={{ mt: 0.5 }}>
          Factions let you work for Reputation to unlock permanent Augmentations.
        </Typography>
      )}
      {faction && factionInfo && (
        <Box sx={{ mt: 1 }}>
          <Typography variant="body2" color="secondary">
            {unownedUniqueAugs > 0
              ? `Unowned Augmentations: ${unownedUniqueAugs}${exclusiveAugs > 0 ? ` (${exclusiveAugs} exclusive)` : ""}`
              : "All unique Augmentations already owned"}
          </Typography>
          {guidance && guidance.focusTags.length > 0 && (
            <Typography variant="body2" color="secondary">
              Focus: {guidance.focusTags.join(" · ")}
            </Typography>
          )}
          {repRange !== null && (
            <Typography variant="body2" color="secondary">
              Rep range: {repRange}
            </Typography>
          )}
          {Number.isFinite(faction.favor) && faction.favor > 0 && (
            <Typography variant="body2" color="secondary">
              Saved Favor: <Favor favor={faction.favor} />
              {factionInfo.offersWork() ? ` (+${formatFavor(faction.favor)}% rep gain)` : ""}
            </Typography>
          )}
          {workTypes.length > 0 && (
            <Typography variant="body2" color="secondary">
              Work types: {workTypes.join(", ")}
            </Typography>
          )}
          {enemies.length === 0 && (
            <Typography variant="body2" sx={{ color: "success.main", mt: 0.5 }}>
              No rival lockouts — safe to join anytime.
            </Typography>
          )}
        </Box>
      )}
      {enemies.length > 0 && (
        <Typography component="div">
          <br />
          Joining this faction will prevent you from joining its enemies until you next install augmentations.
          <br />
          {faction?.name} is enemies with:
          {enemies.map((enemy) => {
            const enemyFaction = Factions[enemy];
            const isKnownEnemy = Boolean(enemyFaction && isFactionInfoRevealed(enemyFaction));
            const enemyGuidance =
              isKnownEnemy && enemyFaction
                ? getFactionAugmentationGuidance({
                    factionName: enemyFaction.name,
                    availableAugs: getFactionAugmentationsFiltered(enemyFaction),
                    augmentations: Augmentations,
                    getRepCost: (aug) => getAugCost(aug).repCost,
                    ownedOrQueuedAugs,
                  })
                : null;
            return (
              <Typography key={enemy} sx={{ display: "flex", alignItems: "center", flexWrap: "wrap" }}>
                <Report sx={{ marginLeft: 2, marginRight: 1, color: Settings.theme.error }} />
                {enemy}
                {isKnownEnemy && enemyGuidance && enemyGuidance.unownedCount > 0 && (
                  <>
                    {" "}
                    <Box component="span" sx={{ color: "secondary.main", ml: 0.75, fontSize: "0.9em" }}>
                      ({enemyGuidance.unownedCount} unowned {enemyGuidance.unownedCount === 1 ? "aug" : "augs"})
                      {enemyGuidance.exclusiveCount > 0 ? `, ${enemyGuidance.exclusiveCount} exclusive` : ""}
                      {enemyGuidance.focusTags.length > 0 ? ` · ${enemyGuidance.focusTags.join(" · ")}` : ""}
                    </Box>
                  </>
                )}
              </Typography>
            );
          })}
        </Typography>
      )}
      <br />
      <Button onClick={join} sx={{ marginRight: 1 }}>
        Join
      </Button>
      <Button onClick={close}>Decide later</Button>
      <Typography variant="caption" color="secondary" sx={{ display: "block", mt: 1 }}>
        &apos;Decide later&apos; keeps this invitation pending on the Factions page.
      </Typography>
    </Modal>
  );
}
