import React, { useState, useMemo } from "react";
import { Box, Button, Typography, Paper, Container, TextField } from "@mui/material";
import SearchIcon from "@mui/icons-material/Search";

import { Augmentations } from "../../Augmentation/Augmentations";
import { computeOptimalAugBatchPlan, type OptimalAugBatchPlan } from "../../Augmentation/augmentationPlanning";
import { currentNodeMults } from "../../BitNode/BitNodeMultipliers";
import {
  getAugCost,
  getBaseAugmentationPriceMultiplier,
  getGenericAugmentationPriceMultiplier,
  soaAugmentationNames,
} from "../../Augmentation/AugmentationHelpers";
import { AugmentationName, FactionName } from "@enums";
import { PurchasableAugmentations } from "../../Augmentation/ui/PurchasableAugmentations";
import { PurchaseAugmentationsOrderSetting } from "../../Settings/SettingEnums";
import { Settings } from "../../Settings/Settings";
import { Player } from "@player";
import { formatBigNumber } from "../../ui/formatNumber";
import { Page, Router } from "../../ui/Router";
import { Faction } from "../Faction";
import { getFactionAugmentationsFiltered, hasAugmentationPrereqs, purchaseAugmentation } from "../FactionHelpers";
import { CONSTANTS } from "../../Constants";
import { useRerender } from "../../ui/React/hooks";
import { ReputationInfo } from "../../ui/React/ReputationInfo";
import { FavorInfo } from "../../ui/React/FavorInfo";
import { Money } from "../../ui/React/Money";

/** Root React Component for displaying a faction's "Purchase Augmentations" page */
export function AugmentationsPage({ faction }: { faction: Faction }): React.ReactElement {
  const rerender = useRerender(400);
  const [filterText, setFilterText] = useState("");
  const [costDescending, setCostDescending] = useState(true);

  const trimmedFilter = filterText.trim();
  const matches = (s1: string, s2: string) => s1.toLowerCase().includes(s2.toLowerCase());
  const factionAugs = useMemo(() => getFactionAugmentationsFiltered(faction), [faction]);
  const filteredFactionAugs = useMemo(
    () =>
      factionAugs.filter(
        (aug: AugmentationName) =>
          !trimmedFilter ||
          matches(Augmentations[aug].name, trimmedFilter) ||
          matches(Augmentations[aug].info, trimmedFilter) ||
          matches(Augmentations[aug].stats, trimmedFilter),
      ),
    [trimmedFilter, factionAugs],
  );

  function getAugs(): AugmentationName[] {
    // filteredFactionAugs contains augs in the default order. We need to return a copy here so callers cannot
    // accidentally mutate it.
    // Using slice is enough because the array contains only strings.
    return filteredFactionAugs.slice();
  }

  function getAugsSorted(): AugmentationName[] {
    switch (Settings.PurchaseAugmentationsOrder) {
      case PurchaseAugmentationsOrderSetting.Cost: {
        return getAugsSortedByCost();
      }
      case PurchaseAugmentationsOrderSetting.Reputation: {
        return getAugsSortedByReputation();
      }
      case PurchaseAugmentationsOrderSetting.Purchasable: {
        return getAugsSortedByPurchasable();
      }
      default:
        return getAugsSortedByDefault();
    }
  }

  function compareNumbers(a: number, b: number, descending: boolean): number {
    if (a === b) return 0;
    if (Number.isNaN(a) && Number.isNaN(b)) return 0;
    if (Number.isNaN(a)) return 1;
    if (Number.isNaN(b)) return -1;
    return descending ? (b > a ? 1 : -1) : a > b ? 1 : -1;
  }

  function getAugsSortedByCost(): AugmentationName[] {
    const augs = getAugs();
    augs.sort((augName1, augName2) => {
      const aug1 = Augmentations[augName1],
        aug2 = Augmentations[augName2];
      if (aug1 == null || aug2 == null) {
        throw new Error("Invalid Augmentation Names");
      }

      const cost1 = getAugCost(aug1);
      const cost2 = getAugCost(aug2);
      const costDiff = compareNumbers(cost1.moneyCost, cost2.moneyCost, costDescending);
      if (costDiff !== 0) {
        return costDiff;
      }
      return compareNumbers(cost1.repCost, cost2.repCost, true) || augName1.localeCompare(augName2);
    });

    return augs;
  }

  function getAugsSortedByPurchasable(): AugmentationName[] {
    const augs = getAugs();
    function canBuy(augName: AugmentationName): boolean {
      const aug = Augmentations[augName];
      const augCosts = getAugCost(aug);
      const repCost = augCosts.repCost;
      const hasReq = faction.playerReputation >= repCost;
      const hasRep = hasAugmentationPrereqs(aug);
      const hasCost = augCosts.moneyCost === 0 || Player.money >= augCosts.moneyCost;
      return hasCost && hasReq && hasRep;
    }
    const buy = augs.filter(canBuy).sort((augName1, augName2) => {
      const aug1 = Augmentations[augName1],
        aug2 = Augmentations[augName2];
      if (aug1 == null || aug2 == null) {
        throw new Error("Invalid Augmentation Names");
      }

      return getAugCost(aug1).moneyCost - getAugCost(aug2).moneyCost;
    });
    const cantBuy = augs
      .filter((aug) => !canBuy(aug))
      .sort((augName1, augName2) => {
        const aug1 = Augmentations[augName1],
          aug2 = Augmentations[augName2];
        if (aug1 == null || aug2 == null) {
          throw new Error("Invalid Augmentation Names");
        }
        return getAugCost(aug1).repCost - getAugCost(aug2).repCost;
      });

    return buy.concat(cantBuy);
  }

  function getAugsSortedByReputation(): AugmentationName[] {
    const augs = getAugs();
    augs.sort((augName1, augName2) => {
      const aug1 = Augmentations[augName1],
        aug2 = Augmentations[augName2];
      if (aug1 == null || aug2 == null) {
        throw new Error("Invalid Augmentation Names");
      }
      return getAugCost(aug1).repCost - getAugCost(aug2).repCost;
    });

    return augs;
  }

  function getAugsSortedByDefault(): AugmentationName[] {
    return getAugs();
  }

  function switchSortOrder(newOrder: PurchaseAugmentationsOrderSetting): void {
    if (
      newOrder === PurchaseAugmentationsOrderSetting.Cost &&
      Settings.PurchaseAugmentationsOrder === PurchaseAugmentationsOrderSetting.Cost
    ) {
      setCostDescending((prev) => !prev);
      return;
    }
    if (newOrder === PurchaseAugmentationsOrderSetting.Cost) {
      setCostDescending(true);
    }
    Settings.PurchaseAugmentationsOrder = newOrder;
    rerender();
  }

  function handleFilterChange(event: React.ChangeEvent<HTMLInputElement>): void {
    setFilterText(event.target.value);
  }

  const augs = getAugsSorted();
  const purchasable = augs.filter(
    (aug: string) =>
      aug === AugmentationName.NeuroFluxGovernor ||
      (!Player.augmentations.some((a) => a.name === aug) && !Player.queuedAugmentations.some((a) => a.name === aug)),
  );
  const owned = augs.filter((aug) => !purchasable.includes(aug));

  const queuedCount = Player.queuedAugmentations.length;
  const perAugMult = getBaseAugmentationPriceMultiplier();
  const perAugPct = Math.round((perAugMult - 1) * 100);
  let ownedAugsSig = "";
  for (let i = 0; i < Player.augmentations.length; ++i) {
    const a = Player.augmentations[i];
    ownedAugsSig += `${a.name}:${a.level};`;
  }
  ownedAugsSig += "|";
  for (let i = 0; i < Player.queuedAugmentations.length; ++i) {
    const a = Player.queuedAugmentations[i];
    ownedAugsSig += `${a.name}:${a.level};`;
  }
  const batchPlanSignature = `${faction.name}|${faction.playerReputation}|${Player.money}|${Player.activeSourceFileLvl(
    11,
  )}|${currentNodeMults.AugmentationMoneyCost}|${currentNodeMults.AugmentationRepCost}|${ownedAugsSig}`;
  const batchPlan: OptimalAugBatchPlan = useMemo(
    () =>
      batchPlanSignature
        ? computeOptimalAugBatchPlan(factionAugs, faction, Player)
        : { count: 0, orderedNames: [], totalMoneyCost: 0, canAffordAll: true, shortfall: 0 },
    [factionAugs, faction, batchPlanSignature],
  );
  const activeOrder = Settings.PurchaseAugmentationsOrder;
  const getSortButtonSx = (order: PurchaseAugmentationsOrderSetting) =>
    activeOrder === order
      ? {
          borderColor: Settings.theme.primary,
          backgroundColor: Settings.theme.backgroundprimary,
          color: Settings.theme.primarylight,
          fontWeight: "bold",
        }
      : undefined;

  let multiplierDescription;
  let multiplierComponent;
  if (faction.name !== FactionName.ShadowsOfAnarchy) {
    multiplierDescription = (
      <>
        <Typography>
          Each queued Augmentation multiplies remaining Augmentation prices by <b>x{perAugMult.toFixed(2)}</b> (+
          {perAugPct}%), and the multiplier resets when you install them.
        </Typography>
        <Typography variant="body2" sx={{ color: "warning.main", mt: 0.5 }}>
          Tip: Buy the most expensive Augmentations first to save money. Purchased Augmentations do not take effect
          until you install them on the Augmentations page.
        </Typography>
      </>
    );
    multiplierComponent = (
      <Typography>
        <b>Price multiplier:</b> x {formatBigNumber(getGenericAugmentationPriceMultiplier())}
      </Typography>
    );
  } else {
    multiplierDescription = (
      <Typography>
        This price multiplier increases for each {FactionName.ShadowsOfAnarchy} augmentation already purchased. The
        multiplier is NOT reset when installing augmentations.
      </Typography>
    );
    const ownedSoaAugCount = soaAugmentationNames.filter((augmentationName) =>
      Player.hasAugmentation(augmentationName),
    ).length;
    multiplierComponent = (
      <Typography>
        <b>Price multiplier:</b> x {formatBigNumber(Math.pow(CONSTANTS.SoACostMult, ownedSoaAugCount))}
        <br />
        <b>Reputation multiplier:</b> x {formatBigNumber(Math.pow(CONSTANTS.SoARepMult, ownedSoaAugCount))}
      </Typography>
    );
  }

  return (
    <Box sx={{ pr: { md: "180px" } }}>
      <Container disableGutters maxWidth="lg" sx={{ mx: 0 }}>
        <Button onClick={() => Router.back()}>Back</Button>
        <Typography variant="h4">Faction Augmentations - {faction.name}</Typography>
        <Paper sx={{ p: 1, mb: 1 }}>
          <Box>
            <Typography>
              These are all of the Augmentations that are available to purchase from <b>{faction.name}</b>.
              Augmentations are powerful upgrades that will enhance your abilities.
            </Typography>
            <br />
            {multiplierDescription}
            {batchPlan.count >= 2 && Number.isFinite(batchPlan.totalMoneyCost) && (
              <Typography
                variant="body2"
                sx={{ color: batchPlan.canAffordAll ? "success.main" : "warning.main", mt: 0.75 }}
              >
                Batch plan ({batchPlan.count} unlocked unique augs, optimal order): Total{" "}
                <Money money={batchPlan.totalMoneyCost} /> —{" "}
                {batchPlan.canAffordAll ? (
                  "Can afford all!"
                ) : (
                  <>
                    Need <Money money={batchPlan.shortfall} /> more
                  </>
                )}
              </Typography>
            )}
            <Box
              sx={{
                display: "grid",
                gridTemplateColumns: `repeat(${faction.name === FactionName.ShadowsOfAnarchy ? "2" : "3"}, 1fr)`,
                justifyItems: "center",
                alignItems: "center",
                my: 1,
              }}
            >
              {multiplierComponent}
              <Box>
                <ReputationInfo favor={faction.favor} playerReputation={faction.playerReputation} boldLabel={true} />
                <FavorInfo favor={faction.favor} boldLabel={true} />
              </Box>
              {faction.name !== FactionName.ShadowsOfAnarchy && (
                <Box sx={{ textAlign: "center" }}>
                  <Typography>
                    <b>Queued to install:</b> {queuedCount}
                  </Typography>
                  {queuedCount > 0 && (
                    <Button size="small" sx={{ mt: 0.5 }} onClick={() => Router.toPage(Page.Augmentations)}>
                      Review &amp; Install ({queuedCount})
                    </Button>
                  )}
                </Box>
              )}
            </Box>
          </Box>
          <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr 1fr", md: "repeat(4, 1fr)" }, gap: 0.5 }}>
            <Button
              aria-pressed={activeOrder === PurchaseAugmentationsOrderSetting.Cost}
              sx={getSortButtonSx(PurchaseAugmentationsOrderSetting.Cost)}
              onClick={() => switchSortOrder(PurchaseAugmentationsOrderSetting.Cost)}
            >
              {activeOrder === PurchaseAugmentationsOrderSetting.Cost && !costDescending
                ? "Sort by Cost (Low -> High)"
                : "Sort by Cost (High -> Low)"}
            </Button>
            <Button
              aria-pressed={activeOrder === PurchaseAugmentationsOrderSetting.Reputation}
              sx={getSortButtonSx(PurchaseAugmentationsOrderSetting.Reputation)}
              onClick={() => switchSortOrder(PurchaseAugmentationsOrderSetting.Reputation)}
            >
              Sort by Reputation
            </Button>
            <Button
              aria-pressed={activeOrder === PurchaseAugmentationsOrderSetting.Default}
              sx={getSortButtonSx(PurchaseAugmentationsOrderSetting.Default)}
              onClick={() => switchSortOrder(PurchaseAugmentationsOrderSetting.Default)}
            >
              Sort by Default Order
            </Button>
            <Button
              aria-pressed={activeOrder === PurchaseAugmentationsOrderSetting.Purchasable}
              sx={getSortButtonSx(PurchaseAugmentationsOrderSetting.Purchasable)}
              onClick={() => switchSortOrder(PurchaseAugmentationsOrderSetting.Purchasable)}
            >
              Sort by Purchasable
            </Button>
          </Box>
          <TextField
            value={filterText}
            onChange={handleFilterChange}
            onKeyDown={(event) => {
              if (event.key === "Escape" && filterText !== "") {
                setFilterText("");
              }
            }}
            autoFocus
            placeholder="Filter augmentations"
            InputProps={{
              startAdornment: <SearchIcon />,
              endAdornment:
                filterText !== "" ? (
                  <Button
                    size="small"
                    tabIndex={-1}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => setFilterText("")}
                    sx={{ minWidth: "auto", px: 1 }}
                  >
                    Clear
                  </Button>
                ) : undefined,
              spellCheck: false,
            }}
            sx={{ pt: 1, minWidth: 280 }}
          />
          {trimmedFilter.length > 0 && (
            <Typography variant="body2" color="secondary" sx={{ mt: 0.75 }}>
              Showing {filteredFactionAugs.length} of {factionAugs.length}
            </Typography>
          )}
        </Paper>
      </Container>

      {trimmedFilter.length > 0 && filteredFactionAugs.length === 0 ? (
        <Container disableGutters maxWidth="lg" sx={{ mx: 0 }}>
          <Paper sx={{ p: 1.5, my: 1 }}>
            <Typography color="secondary" sx={{ mb: 1 }}>
              No augmentations match &quot;{trimmedFilter}&quot;.
            </Typography>
            <Button size="small" onClick={() => setFilterText("")}>
              Clear filter
            </Button>
          </Paper>
        </Container>
      ) : (
        <PurchasableAugmentations
          augNames={purchasable}
          ownedAugNames={owned}
          allFactionAugs={factionAugs}
          canPurchase={(aug) => {
            const costs = getAugCost(aug);
            return (
              hasAugmentationPrereqs(aug) &&
              faction.playerReputation >= costs.repCost &&
              (costs.moneyCost === 0 || Player.money >= costs.moneyCost)
            );
          }}
          purchaseAugmentation={(aug, showModal) => {
            if (!Settings.SuppressBuyAugmentationConfirmation) {
              showModal(true);
            } else {
              purchaseAugmentation(faction, aug);
              rerender();
            }
          }}
          rerender={rerender}
          rep={faction.playerReputation}
          faction={faction}
        />
      )}
    </Box>
  );
}
