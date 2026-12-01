/**
 * React component for displaying a single augmentation for purchase through
 * the faction UI
 */
import { CheckCircle, NewReleases, Report } from "@mui/icons-material";
import { Box, Button, Container, Paper, Tooltip, Typography } from "@mui/material";
import React, { useState } from "react";
import { Faction } from "../../Faction/Faction";
import { Player } from "@player";
import { Settings } from "../../Settings/Settings";
import { formatMoney, formatReputation } from "../../ui/formatNumber";
import { Augmentation } from "../Augmentation";
import { AugmentationName, FactionName } from "@enums";
import { Augmentations } from "../Augmentations";
import { PurchaseAugmentationModal } from "./PurchaseAugmentationModal";
import { getAugCost, getAugLevel } from "../AugmentationHelpers";
import { getAugmentationBlockers, getKnownFactionsOfferingAug } from "../augmentationPlanning";
import { Requirement } from "../../ui/Components/Requirement";

interface IPreReqsProps {
  aug: Augmentation;
  factionName?: FactionName;
}

const PreReqs = (props: IPreReqsProps): React.ReactElement => {
  const ownedPreReqs = props.aug.prereqs.filter((aug) => Player.hasAugmentation(aug));
  const missingCount = props.aug.prereqs.length - ownedPreReqs.length;
  const hasPreReqs = props.aug.prereqs.length > 0 && missingCount === 0;

  return (
    <Tooltip
      title={
        <>
          <Typography sx={{ color: Settings.theme.money }}>
            This Augmentation has the following prerequisite{props.aug.prereqs.length === 1 ? "" : "s"}:
          </Typography>
          <Typography variant="body2" color="secondary" sx={{ mb: 0.5 }}>
            Queued prerequisites already count.
          </Typography>
          {props.aug.prereqs.map((preAug) => {
            const fulfilled = Player.hasAugmentation(preAug);
            const knownFactions = fulfilled ? [] : getKnownFactionsOfferingAug(preAug, Player, props.factionName);
            const label =
              !fulfilled && knownFactions.length > 0
                ? `${preAug} (available from ${knownFactions.join(", ")})`
                : preAug;
            return (
              <Requirement
                fulfilled={fulfilled}
                value={label}
                color={Settings.theme.money}
                incompleteColor={Settings.theme.error}
                key={preAug}
              />
            );
          })}
        </>
      }
    >
      <Typography
        sx={{
          ml: 1,
          fontSize: "0.9rem",
          display: "flex",
          alignItems: "center",
          whiteSpace: "nowrap",
          color: hasPreReqs ? Settings.theme.successlight : Settings.theme.error,
        }}
      >
        {hasPreReqs ? (
          <>
            <CheckCircle fontSize="small" sx={{ mr: 0.75 }} />
            Prerequisites Owned
          </>
        ) : (
          <>
            <Report fontSize="small" sx={{ mr: 0.75 }} />
            Missing {missingCount} prerequisite{missingCount === 1 ? "" : "s"}
          </>
        )}
      </Typography>
    </Tooltip>
  );
};

interface IExclusiveProps {
  aug: Augmentation;
}

const Exclusive = (props: IExclusiveProps): React.ReactElement => {
  return (
    <Tooltip
      title={
        <>
          <Typography sx={{ color: Settings.theme.money }}>
            This Augmentation can only be acquired from the following source(s):
          </Typography>
          <ul>
            <Typography sx={{ color: Settings.theme.money }}>
              <li>
                <b>{props.aug.factions[0]}</b> faction
              </li>
              {Player.isAwareOfGang() && !props.aug.isSpecial && (
                <li>
                  Certain <b>gangs</b>
                </li>
              )}
              {Player.canAccessGrafting() &&
                (!props.aug.isSpecial || props.aug.factions.includes(FactionName.Bladeburners)) &&
                props.aug.name !== AugmentationName.TheRedPill && (
                  <li>
                    <b>Grafting</b>
                  </li>
                )}
            </Typography>
          </ul>
        </>
      }
    >
      <NewReleases
        fontSize="small"
        sx={{ ml: 1, color: Settings.theme.money, transform: "rotate(180deg)", gridArea: "exclusive" }}
      />
    </Tooltip>
  );
};

interface IPurchasableAugsProps {
  augNames: AugmentationName[];
  ownedAugNames: AugmentationName[];
  allFactionAugs?: readonly AugmentationName[];

  canPurchase: (aug: Augmentation) => boolean;
  purchaseAugmentation: (aug: Augmentation, showModal: (open: boolean) => void) => void;
  rerender: () => void;

  rep?: number;
  sleeveAugs?: boolean;
  faction?: Faction;
}

export const PurchasableAugmentations = (props: IPurchasableAugsProps): React.ReactElement => {
  return (
    <Container
      maxWidth="lg"
      disableGutters
      sx={{ mx: 0, display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 0.75, width: "100%" }}
    >
      {props.augNames.map((augName) => (
        <PurchasableAugmentation key={augName} parent={props} augName={augName} owned={false} />
      ))}
      {props.ownedAugNames.map((augName) => (
        <PurchasableAugmentation key={augName} parent={props} augName={augName} owned={true} />
      ))}
    </Container>
  );
};

interface IPurchasableAugProps {
  parent: IPurchasableAugsProps;
  augName: AugmentationName;
  owned: boolean;
}

export function PurchasableAugmentation(props: IPurchasableAugProps): React.ReactElement {
  const [open, setOpen] = useState(false);

  const aug = Augmentations[props.augName];
  if (!aug) return <></>;
  const purchasable = !props.owned && props.parent.canPurchase(aug);
  const isSleeve = Boolean(props.parent.sleeveAugs);
  const isInstalled =
    !isSleeve && props.owned && Player.augmentations.some((ownedAug) => ownedAug.name === props.augName);
  const isQueued =
    !isSleeve &&
    props.owned &&
    !isInstalled &&
    Player.queuedAugmentations.some((queuedAug) => queuedAug.name === props.augName);
  const buttonLabel = !props.owned
    ? "Buy"
    : isSleeve
    ? "Owned"
    : isQueued
    ? "Queued"
    : isInstalled
    ? "Installed"
    : "Owned";

  const augLevel = getAugLevel(aug);
  const augCosts = getAugCost(aug);
  const cost = isSleeve ? aug.baseCost : augCosts.moneyCost;
  const repCost = augCosts.repCost;
  const info = typeof aug.info === "string" ? <span>{aug.info}</span> : aug.info;
  const description = (
    <>
      {info}
      {aug.stats && (
        <>
          <br />
          <br />
          {aug.stats}
        </>
      )}
    </>
  );

  const blockerLines: string[] = [];
  if (!props.owned && !purchasable) {
    const blockers = getAugmentationBlockers(props.augName, props.parent.faction, Player, isSleeve);
    if (blockers.missingMoney > 0) {
      blockerLines.push(
        Number.isFinite(blockers.missingMoney)
          ? `Need ${formatMoney(blockers.missingMoney)} more`
          : "Insufficient money",
      );
    }
    if (blockers.missingRep > 0) {
      blockerLines.push(
        Number.isFinite(blockers.missingRep)
          ? `Need ${formatReputation(blockers.missingRep)} more rep`
          : "Insufficient faction reputation",
      );
    }
    for (const pre of blockers.missingPrereqs) {
      const fromText = pre.knownFactions.length > 0 ? ` (available from ${pre.knownFactions.join(", ")})` : "";
      blockerLines.push(`Missing prerequisite: ${pre.name}${fromText}`);
    }
    if (blockerLines.length === 0) {
      blockerLines.push("Cannot purchase right now");
    }
  }

  const actionButton = (
    <Button
      onClick={() =>
        props.parent.purchaseAugmentation(aug, (isOpen): void => {
          setOpen(isOpen);
        })
      }
      disabled={!purchasable}
      sx={{
        minWidth: "84px",
        height: "36px",
        flexShrink: 0,
        mr: 1,
        ...(isQueued ? { "&.Mui-disabled": { color: Settings.theme.warning } } : {}),
      }}
    >
      {buttonLabel}
    </Button>
  );

  const wrappedActionButton =
    !props.owned && !purchasable ? (
      <Tooltip
        title={
          <>
            {blockerLines.map((line) => (
              <Typography key={line} variant="body2">
                {line}
              </Typography>
            ))}
          </>
        }
      >
        <span>{actionButton}</span>
      </Tooltip>
    ) : isQueued ? (
      <Tooltip title={<Typography variant="body2">Queued — install on the Augmentations page to activate.</Typography>}>
        <span>{actionButton}</span>
      </Tooltip>
    ) : (
      actionButton
    );

  return (
    <Paper
      sx={{
        p: 0.75,
        display: "grid",
        gridTemplateColumns: props.owned
          ? "minmax(0, 1fr)"
          : { xs: "minmax(0, 1fr)", sm: "minmax(0, 3fr) minmax(220px, 1.4fr)" },
        alignItems: "center",
        gap: 1,
        opacity: isQueued ? 0.9 : props.owned ? 0.75 : 1,
        width: "100%",
        minWidth: 0,
      }}
    >
      <>
        <Box sx={{ display: "flex", alignItems: "center", minWidth: 0 }}>
          {wrappedActionButton}

          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", rowGap: 0.25, minWidth: 0 }}>
              <Tooltip
                title={
                  <>
                    <Typography variant="h5">
                      {aug.name}
                      {aug.name === AugmentationName.NeuroFluxGovernor && ` - Level ${augLevel + 1}`}
                    </Typography>
                    <Typography whiteSpace={"pre-wrap"}>{description}</Typography>
                  </>
                }
              >
                <Typography
                  sx={{
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    maxWidth: "100%",
                    color: isQueued
                      ? Settings.theme.warning
                      : !purchasable
                      ? Settings.theme.disabled
                      : Settings.theme.primary,
                  }}
                >
                  {aug.name}
                  {aug.name === AugmentationName.NeuroFluxGovernor && ` - Level ${augLevel + 1}`}
                </Typography>
              </Tooltip>

              {aug.factions.length === 1 && !isSleeve && <Exclusive aug={aug} />}
              {aug.prereqs.length > 0 && !isSleeve && <PreReqs aug={aug} factionName={props.parent.faction?.name} />}
            </Box>
          </Box>
        </Box>

        {props.owned || (
          <Box sx={{ display: "grid", alignItems: "center", gridTemplateColumns: "1fr 1fr", gap: 0.5, minWidth: 0 }}>
            <Requirement
              fulfilled={cost === 0 || Player.money >= cost}
              value={formatMoney(cost)}
              color={Settings.theme.money}
              incompleteColor={Settings.theme.error}
            />
            {props.parent.rep !== undefined && (
              <Requirement
                fulfilled={props.parent.rep >= repCost}
                value={`${formatReputation(repCost)} rep`}
                color={Settings.theme.rep}
                incompleteColor={Settings.theme.error}
              />
            )}
          </Box>
        )}

        {open && !Settings.SuppressBuyAugmentationConfirmation && (
          <PurchaseAugmentationModal
            open={open}
            onClose={() => {
              setOpen(false);
              props.parent.rerender();
            }}
            faction={props.parent.faction}
            aug={aug}
            allFactionAugs={props.parent.allFactionAugs}
          />
        )}
      </>
    </Paper>
  );
}
