/**
 * React component for displaying a single augmentation for purchase through
 * the faction UI
 */
import { CheckCircle, NewReleases, Report } from "@mui/icons-material";
import { Box, Button, Container, Paper, Tooltip, Typography } from "@mui/material";
import React, { useCallback, useMemo, useRef, useState } from "react";
import { Faction } from "../../Faction/Faction";
import { Factions } from "../../Faction/Factions";
import { currentNodeMults } from "../../BitNode/BitNodeMultipliers";
import { Player } from "@player";
import { Settings } from "../../Settings/Settings";
import { formatMoney, formatReputation } from "../../ui/formatNumber";
import { Augmentation } from "../Augmentation";
import { AugmentationName, FactionDiscovery, FactionName } from "@enums";
import { Augmentations } from "../Augmentations";
import { PurchaseAugmentationModal } from "./PurchaseAugmentationModal";
import { getAugCost, getAugLevel } from "../AugmentationHelpers";
import {
  buildKnownFactionsByAugMap,
  getAugmentationBlockers,
  getKnownFactionsOfferingAug,
} from "../augmentationPlanning";
import { Requirement } from "../../ui/Components/Requirement";

interface IPreReqsProps {
  aug: Augmentation;
  factionName?: FactionName;
  knownFactionsByAug?: ReadonlyMap<AugmentationName, readonly FactionName[]>;
  prereqFulfilledKey?: string;
}

const PreReqs = React.memo(function PreReqs(props: IPreReqsProps): React.ReactElement {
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
            const knownFactions = fulfilled
              ? []
              : props.knownFactionsByAug
              ? props.knownFactionsByAug.get(preAug) ?? []
              : getKnownFactionsOfferingAug(preAug, Player, props.factionName);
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
});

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
  const purchaseRef = useRef(props.purchaseAugmentation);
  purchaseRef.current = props.purchaseAugmentation;
  const rerenderRef = useRef(props.rerender);
  rerenderRef.current = props.rerender;

  const handlePurchase = useCallback((aug: Augmentation, showModal: (open: boolean) => void): void => {
    purchaseRef.current(aug, showModal);
  }, []);
  const handleRerender = useCallback((): void => {
    rerenderRef.current();
  }, []);

  const isSleeve = Boolean(props.sleeveAugs);
  const factionName = props.faction?.name;
  let knownFactionsSignature = "";
  if (!isSleeve) {
    knownFactionsSignature = `${factionName ?? ""}|${Player.bitNodeN}|${Player.activeSourceFileLvl(
      Player.bitNodeN,
    )}|${Player.getGangName()}|${currentNodeMults.GangUniqueAugs}|`;
    for (const faction of Object.values(Factions)) {
      if (
        faction.isMember ||
        faction.alreadyInvited ||
        (Number.isFinite(faction.favor) && faction.favor > 0) ||
        faction.discovery === FactionDiscovery.known
      ) {
        knownFactionsSignature += `${faction.name}:${faction.isMember ? 1 : 0}:${faction.augmentations.length};`;
      }
    }
  }

  const knownFactionsByAug = useMemo(() => {
    if (isSleeve || !knownFactionsSignature) {
      return undefined;
    }
    return buildKnownFactionsByAugMap(Player, factionName);
  }, [isSleeve, factionName, knownFactionsSignature]);

  const installedSet = new Set<AugmentationName>();
  const queuedSet = new Set<AugmentationName>();
  if (!isSleeve) {
    for (let i = 0; i < Player.augmentations.length; ++i) {
      installedSet.add(Player.augmentations[i].name);
    }
    for (let i = 0; i < Player.queuedAugmentations.length; ++i) {
      queuedSet.add(Player.queuedAugmentations[i].name);
    }
  }
  const isAwareOfGang = Player.isAwareOfGang();
  const canAccessGrafting = Player.canAccessGrafting();
  const suppressConfirm = Settings.SuppressBuyAugmentationConfirmation;

  const renderRow = (augName: AugmentationName, owned: boolean): React.ReactElement | null => {
    const aug = Augmentations[augName];
    if (!aug) {
      return null;
    }
    const purchasable = !owned && props.canPurchase(aug);
    const isInstalled = !isSleeve && owned && installedSet.has(augName);
    const isQueued = !isSleeve && owned && !isInstalled && queuedSet.has(augName);
    const augLevel = getAugLevel(aug);
    const augCosts = getAugCost(aug);
    const cost = isSleeve ? aug.baseCost : augCosts.moneyCost;
    const repCost = augCosts.repCost;
    const canAffordMoney = cost === 0 || Player.money >= cost;
    const hasRep = props.rep !== undefined;
    const canAffordRep = props.rep !== undefined && props.rep >= repCost;
    const blockerMoney = !owned && !purchasable && !canAffordMoney ? Player.money : 0;
    const blockerRep = !owned && !purchasable && props.rep !== undefined && !canAffordRep ? props.rep : 0;
    let prereqFulfilledKey = "";
    if (!isSleeve && aug.prereqs.length > 0) {
      for (let i = 0; i < aug.prereqs.length; ++i) {
        const pre = aug.prereqs[i];
        prereqFulfilledKey += installedSet.has(pre) || queuedSet.has(pre) ? "1" : "0";
      }
    }

    return (
      <PurchasableAugmentationRow
        key={augName}
        augName={augName}
        owned={owned}
        isSleeve={isSleeve}
        purchasable={purchasable}
        isInstalled={isInstalled}
        isQueued={isQueued}
        augLevel={augLevel}
        cost={cost}
        repCost={repCost}
        canAffordMoney={canAffordMoney}
        hasRep={hasRep}
        canAffordRep={canAffordRep}
        blockerMoney={blockerMoney}
        blockerRep={blockerRep}
        prereqFulfilledKey={prereqFulfilledKey}
        isAwareOfGang={isAwareOfGang}
        canAccessGrafting={canAccessGrafting}
        suppressConfirm={suppressConfirm}
        knownFactionsByAug={knownFactionsByAug}
        faction={props.faction}
        allFactionAugs={props.allFactionAugs}
        onPurchase={handlePurchase}
        onRerender={handleRerender}
      />
    );
  };

  return (
    <Container
      maxWidth="lg"
      disableGutters
      sx={{ mx: 0, display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 0.75, width: "100%" }}
    >
      {props.augNames.map((augName) => renderRow(augName, false))}
      {props.ownedAugNames.map((augName) => renderRow(augName, true))}
    </Container>
  );
};

interface IPurchasableAugRowProps {
  augName: AugmentationName;
  owned: boolean;
  isSleeve: boolean;
  purchasable: boolean;
  isInstalled: boolean;
  isQueued: boolean;
  augLevel: number;
  cost: number;
  repCost: number;
  canAffordMoney: boolean;
  hasRep: boolean;
  canAffordRep: boolean;
  blockerMoney: number;
  blockerRep: number;
  prereqFulfilledKey: string;
  isAwareOfGang: boolean;
  canAccessGrafting: boolean;
  suppressConfirm: boolean;
  knownFactionsByAug?: ReadonlyMap<AugmentationName, readonly FactionName[]>;
  faction?: Faction;
  allFactionAugs?: readonly AugmentationName[];
  onPurchase: (aug: Augmentation, showModal: (open: boolean) => void) => void;
  onRerender: () => void;
}

const PurchasableAugmentationRow = React.memo(function PurchasableAugmentationRow(
  props: IPurchasableAugRowProps,
): React.ReactElement {
  const [open, setOpen] = useState(false);

  const aug = Augmentations[props.augName];
  if (!aug) return <></>;
  const {
    purchasable,
    isSleeve,
    isInstalled,
    isQueued,
    augLevel,
    cost,
    repCost,
    canAffordMoney,
    hasRep,
    canAffordRep,
  } = props;
  const buttonLabel = !props.owned
    ? "Buy"
    : isSleeve
    ? "Owned"
    : isQueued
    ? "Queued"
    : isInstalled
    ? "Installed"
    : "Owned";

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
    const blockers = getAugmentationBlockers(props.augName, props.faction, Player, isSleeve, props.knownFactionsByAug);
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
        props.onPurchase(aug, (isOpen): void => {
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
              {aug.prereqs.length > 0 && !isSleeve && (
                <PreReqs
                  aug={aug}
                  factionName={props.faction?.name}
                  knownFactionsByAug={props.knownFactionsByAug}
                  prereqFulfilledKey={props.prereqFulfilledKey}
                />
              )}
            </Box>
          </Box>
        </Box>

        {props.owned || (
          <Box sx={{ display: "grid", alignItems: "center", gridTemplateColumns: "1fr 1fr", gap: 0.5, minWidth: 0 }}>
            <Requirement
              fulfilled={canAffordMoney}
              value={formatMoney(cost)}
              color={Settings.theme.money}
              incompleteColor={Settings.theme.error}
            />
            {hasRep && (
              <Requirement
                fulfilled={canAffordRep}
                value={`${formatReputation(repCost)} rep`}
                color={Settings.theme.rep}
                incompleteColor={Settings.theme.error}
              />
            )}
          </Box>
        )}

        {open && !props.suppressConfirm && (
          <PurchaseAugmentationModal
            open={open}
            onClose={() => {
              setOpen(false);
              props.onRerender();
            }}
            faction={props.faction}
            aug={aug}
            allFactionAugs={props.allFactionAugs}
          />
        )}
      </>
    </Paper>
  );
});

interface IPurchasableAugProps {
  parent: IPurchasableAugsProps;
  augName: AugmentationName;
  owned: boolean;
}

export function PurchasableAugmentation(props: IPurchasableAugProps): React.ReactElement {
  const aug = Augmentations[props.augName];
  if (!aug) return <></>;
  const isSleeve = Boolean(props.parent.sleeveAugs);
  const purchasable = !props.owned && props.parent.canPurchase(aug);
  const isInstalled =
    !isSleeve && props.owned && Player.augmentations.some((ownedAug) => ownedAug.name === props.augName);
  const isQueued =
    !isSleeve &&
    props.owned &&
    !isInstalled &&
    Player.queuedAugmentations.some((queuedAug) => queuedAug.name === props.augName);
  const augLevel = getAugLevel(aug);
  const augCosts = getAugCost(aug);
  const cost = isSleeve ? aug.baseCost : augCosts.moneyCost;
  const repCost = augCosts.repCost;
  const canAffordMoney = cost === 0 || Player.money >= cost;
  const hasRep = props.parent.rep !== undefined;
  const canAffordRep = props.parent.rep !== undefined && props.parent.rep >= repCost;
  const blockerMoney = !props.owned && !purchasable && !canAffordMoney ? Player.money : 0;
  const blockerRep =
    !props.owned && !purchasable && props.parent.rep !== undefined && !canAffordRep ? props.parent.rep : 0;
  let prereqFulfilledKey = "";
  if (!isSleeve && aug.prereqs.length > 0) {
    for (let i = 0; i < aug.prereqs.length; ++i) {
      prereqFulfilledKey += Player.hasAugmentation(aug.prereqs[i]) ? "1" : "0";
    }
  }

  return (
    <PurchasableAugmentationRow
      augName={props.augName}
      owned={props.owned}
      isSleeve={isSleeve}
      purchasable={purchasable}
      isInstalled={isInstalled}
      isQueued={isQueued}
      augLevel={augLevel}
      cost={cost}
      repCost={repCost}
      canAffordMoney={canAffordMoney}
      hasRep={hasRep}
      canAffordRep={canAffordRep}
      blockerMoney={blockerMoney}
      blockerRep={blockerRep}
      prereqFulfilledKey={prereqFulfilledKey}
      isAwareOfGang={Player.isAwareOfGang()}
      canAccessGrafting={Player.canAccessGrafting()}
      suppressConfirm={Settings.SuppressBuyAugmentationConfirmation}
      faction={props.parent.faction}
      allFactionAugs={props.parent.allFactionAugs}
      onPurchase={props.parent.purchaseAugmentation}
      onRerender={props.parent.rerender}
    />
  );
}
