import type { Augmentation } from "../../../Augmentation/Augmentation";

import { Player } from "@player";
import { AugmentationName, CityName } from "@enums";

import React, { useEffect, useState } from "react";
import { CheckBox, CheckBoxOutlineBlank, Construction, Search } from "@mui/icons-material";
import { Box, Button, Container, List, ListItemButton, Paper, TextField, Typography } from "@mui/material";
import Tooltip from "@mui/material/Tooltip";

import { GraftingWork, isGraftingWork } from "../../../Work/GraftingWork";
import { Augmentations } from "../../../Augmentation/Augmentations";
import { CONSTANTS } from "../../../Constants";
import { PurchaseAugmentationsOrderSetting } from "../../../Settings/SettingEnums";
import { Settings } from "../../../Settings/Settings";
import { Page, Router } from "../../../ui/Router";
import { ConfirmationModal } from "../../../ui/React/ConfirmationModal";
import { Money } from "../../../ui/React/Money";
import { formatMoney, formatNumberNoSuffix } from "../../../ui/formatNumber";
import { convertTimeMsToTimeElapsedString } from "../../../utils/StringHelperFunctions";
import { GraftableAugmentation } from "../GraftableAugmentation";
import { calculateGraftingTimeWithBonus, getGraftingAvailableAugs } from "../GraftingHelpers";
import {
  compareGraftCosts,
  getEntropyPenaltyPercent,
  getGraftDisabledReason,
  getSafeEntropy,
} from "../graftingGuidance";
import { useCycleRerender } from "../../../ui/React/hooks";
import type { Result } from "@nsdefs";
import { dialogBoxCreate } from "../../../ui/React/DialogBox";

export const GraftableAugmentations = (): Record<string, GraftableAugmentation> => {
  const gAugs: Record<string, GraftableAugmentation> = {};
  for (const aug of Object.values(Augmentations)) {
    const name = aug.name;
    const graftableAug = new GraftableAugmentation(aug);
    gAugs[name] = graftableAug;
  }
  return gAugs;
};

const canGraft = (aug: GraftableAugmentation | undefined): Result => {
  const missingPrereqs = aug ? aug.augmentation.prereqs.filter((preAug) => !Player.hasAugmentation(preAug)) : [];
  const check = getGraftDisabledReason({
    hasSelection: aug !== undefined,
    alreadyOwned: aug !== undefined && Player.hasAugmentation(aug.augmentation.name),
    alreadyGrafting:
      aug !== undefined &&
      isGraftingWork(Player.currentWork) &&
      Player.currentWork.augmentation === aug.augmentation.name,
    city: Player.city,
    cost: aug ? aug.cost : Number.NaN,
    money: Player.money,
    missingPrereqs,
    formatMoneyFn: formatMoney,
  });
  if (!check.canGraft) {
    return { success: false, message: check.reason };
  }
  return { success: true };
};

interface IProps {
  aug: Augmentation;
}

const AugPreReqsChecklist = (props: IProps): React.ReactElement => {
  const aug = props.aug;

  return (
    <Typography component="div" sx={{ mt: 1 }}>
      <b>Prerequisites:</b>
      {aug.prereqs.map((preAug) => {
        const hasPreAug = Player.hasAugmentation(preAug);
        return (
          <Box
            key={preAug}
            sx={{
              display: "flex",
              alignItems: "center",
              color: hasPreAug ? "success.main" : "warning.main",
            }}
          >
            {hasPreAug ? <CheckBox sx={{ mr: 1 }} /> : <CheckBoxOutlineBlank sx={{ mr: 1 }} />}
            <span>{preAug}</span>
          </Box>
        );
      })}
    </Typography>
  );
};

export const GraftingRoot = (): React.ReactElement => {
  const [graftableAugmentations] = useState(GraftableAugmentations);

  const [selectedAug, setSelectedAug] = useState<AugmentationName | undefined>(() => getGraftingAvailableAugs()[0]);
  const [pendingGraftAug, setPendingGraftAug] = useState<AugmentationName | null>(null);
  const [filterText, setFilterText] = useState("");
  const rerender = useCycleRerender();

  const availableAugs = getGraftingAvailableAugs();
  const effectiveSelectedAug =
    selectedAug !== undefined && availableAugs.includes(selectedAug) ? selectedAug : availableAugs[0];

  const matches = (s1: unknown, s2: string): boolean =>
    typeof s1 === "string" && s1.toLowerCase().includes(s2.toLowerCase());
  const isCostOrder = Settings.PurchaseAugmentationsOrder === PurchaseAugmentationsOrderSetting.Cost;
  const isDefaultOrder = !isCostOrder;

  const filteredAugs: AugmentationName[] = (() => {
    const augs = [...availableAugs];
    if (isCostOrder) {
      augs.sort((a, b) => compareGraftCosts(graftableAugmentations[a].cost, graftableAugmentations[b].cost));
    }
    if (filterText !== "") {
      return augs.filter(
        (aug: AugmentationName) =>
          matches(Augmentations[aug].name, filterText) ||
          matches(Augmentations[aug].info, filterText) ||
          matches(Augmentations[aug].stats, filterText),
      );
    }
    return augs;
  })();

  const displayedAug =
    effectiveSelectedAug !== undefined && filteredAugs.includes(effectiveSelectedAug)
      ? effectiveSelectedAug
      : filteredAugs[0];
  const selectedGraftableAug = displayedAug !== undefined ? graftableAugmentations[displayedAug] : undefined;
  const selectedAugmentation = displayedAug !== undefined ? Augmentations[displayedAug] : undefined;
  const pendingAugAvailable = pendingGraftAug !== null && availableAugs.includes(pendingGraftAug);
  const pendingGraftableAug = pendingGraftAug !== null ? graftableAugmentations[pendingGraftAug] : undefined;

  useEffect(() => {
    if (pendingGraftAug !== null && (!pendingAugAvailable || displayedAug !== pendingGraftAug)) {
      setPendingGraftAug(null);
    }
  }, [pendingGraftAug, pendingAugAvailable, displayedAug]);

  const switchSortOrder = (newOrder: PurchaseAugmentationsOrderSetting): void => {
    Settings.PurchaseAugmentationsOrder = newOrder;
    rerender();
  };

  const checkResult = canGraft(selectedGraftableAug);
  const activeGraftAug =
    pendingGraftAug !== null &&
    isGraftingWork(Player.currentWork) &&
    Player.currentWork.augmentation !== pendingGraftAug
      ? Player.currentWork.augmentation
      : null;

  const graftTimeMs = selectedGraftableAug ? calculateGraftingTimeWithBonus(selectedGraftableAug) : Number.NaN;
  const graftTimeText =
    Number.isFinite(graftTimeMs) && graftTimeMs >= 0 ? convertTimeMsToTimeElapsedString(graftTimeMs) : "Unknown";

  const safeEntropy = getSafeEntropy(Player.entropy);
  const entropyPenaltyPercent = getEntropyPenaltyPercent(safeEntropy, CONSTANTS.EntropyEffect);
  const hasInstalledCongruity = Player.hasAugmentation(AugmentationName.CongruityImplant, true);

  const activeSortButtonSx = {
    width: "100%",
    borderColor: "primary.main",
    color: "primary.main",
    fontWeight: 700,
  };

  return (
    <Container disableGutters maxWidth="lg" sx={{ mx: 0, pr: { md: "200px" }, boxSizing: "border-box" }}>
      <Button onClick={() => Router.back()}>Back</Button>
      <Typography variant="h4">Grafting Laboratory</Typography>
      {Player.city !== CityName.NewTokyo && (
        <Paper
          sx={{
            p: 1.25,
            my: 1.5,
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 1,
          }}
        >
          <Typography sx={{ color: "warning.main", fontWeight: 600 }}>
            You must be in New Tokyo to begin grafting an augmentation.
          </Typography>
          <Button size="small" onClick={() => Router.toPage(Page.Travel)}>
            Go to Travel Agency
          </Button>
        </Paper>
      )}
      <Typography>
        You find yourself in a secret laboratory, owned by a mysterious researcher.
        <br />
        <br />
        The scientist explains that they've been studying augmentation grafting, the process of applying augmentations
        without requiring a body reset.
        <br />
        <br />
        Through legally questionable connections, the scientist has access to a vast array of augmentation blueprints,
        even private designs. They offer to build and graft the augmentations to you, in exchange for both a hefty sum
        of money, and being a lab rat.
        <br />
        <br />
        When grafting augmentations, prerequisites work the same way as usual. If an augmentation has prerequisites, you
        must buy, install or graft those prerequisites before you can graft the augmentation.
      </Typography>

      <Box sx={{ my: 3 }}>
        <Paper sx={{ p: 1 }}>
          <Typography variant="h5">Graft Augmentations</Typography>
          <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 1, mt: 1 }}>
            <Button
              aria-pressed={isCostOrder}
              sx={isCostOrder ? activeSortButtonSx : { width: "100%" }}
              onClick={() => switchSortOrder(PurchaseAugmentationsOrderSetting.Cost)}
            >
              Sort by Cost
            </Button>
            <Button
              aria-pressed={isDefaultOrder}
              sx={isDefaultOrder ? activeSortButtonSx : { width: "100%" }}
              onClick={() => switchSortOrder(PurchaseAugmentationsOrderSetting.Default)}
            >
              Sort by Default Order
            </Button>
          </Box>
        </Paper>
        {availableAugs.length > 0 ? (
          <Paper
            sx={{
              mb: 1,
              width: "100%",
              display: "grid",
              gridTemplateColumns: { xs: "1fr", md: "minmax(240px, 1fr) 2fr" },
            }}
          >
            <Box>
              <TextField
                fullWidth
                placeholder="Search augmentations by name or effect..."
                value={filterText}
                onChange={(e) => {
                  setFilterText(e.target.value);
                }}
                InputProps={{
                  startAdornment: <Search sx={{ mr: 0.5 }} />,
                  endAdornment:
                    filterText !== "" ? (
                      <Button size="small" onClick={() => setFilterText("")}>
                        Clear
                      </Button>
                    ) : undefined,
                }}
              />
              <Typography variant="caption" color="secondary" sx={{ display: "block", px: 1, py: 0.5 }}>
                Showing {filteredAugs.length} / {availableAugs.length}
              </Typography>
              <List
                sx={{
                  height: 400,
                  overflowY: "auto",
                  borderRight: { md: `1px solid ${Settings.theme.welllight}` },
                }}
              >
                {filteredAugs.length > 0 ? (
                  filteredAugs.map((k) => (
                    <ListItemButton key={k} onClick={() => setSelectedAug(k)} selected={displayedAug === k}>
                      <Typography
                        sx={{
                          color: canGraft(graftableAugmentations[k]).success
                            ? Settings.theme.primary
                            : Settings.theme.disabled,
                        }}
                      >
                        {k}
                      </Typography>
                    </ListItemButton>
                  ))
                ) : (
                  <Typography variant="body2" color="secondary" sx={{ p: 1.5 }}>
                    No augmentations match "{filterText}".
                  </Typography>
                )}
              </List>
            </Box>
            <Box sx={{ m: 1.5 }}>
              {displayedAug !== undefined && selectedGraftableAug && selectedAugmentation ? (
                <>
                  <Typography variant="h6" sx={{ display: "flex", alignItems: "center", flexWrap: "wrap" }}>
                    <Construction sx={{ mr: 1 }} /> {displayedAug}
                  </Typography>
                  <Tooltip title={checkResult.success ? "" : checkResult.message}>
                    <span>
                      <Button
                        onClick={() => setPendingGraftAug(displayedAug)}
                        sx={{ width: "100%" }}
                        disabled={!checkResult.success}
                      >
                        Graft Augmentation (
                        <Box component="span" sx={{ display: "inline" }}>
                          <Money money={selectedGraftableAug.cost} forPurchase={true} />
                        </Box>
                        )
                      </Button>
                    </span>
                  </Tooltip>
                  <ConfirmationModal
                    open={pendingGraftAug !== null}
                    onClose={() => setPendingGraftAug(null)}
                    onConfirm={() => {
                      if (pendingGraftAug === null) return;
                      const confirmCheck = canGraft(pendingGraftableAug);
                      if (!confirmCheck.success) {
                        setPendingGraftAug(null);
                        dialogBoxCreate(confirmCheck.message);
                        return;
                      }
                      Player.startWork(
                        new GraftingWork({
                          augmentation: pendingGraftAug,
                          singularity: false,
                        }),
                      );
                      setPendingGraftAug(null);
                      Player.startFocusing();
                      Router.toPage(Page.Work);
                    }}
                    confirmationText={
                      <Typography component="div" paddingBottom="1rem">
                        {pendingGraftAug !== null && (
                          <Typography sx={{ fontWeight: 600, mb: 1.5 }}>
                            Are you sure you want to graft {pendingGraftAug}?
                          </Typography>
                        )}
                        {activeGraftAug !== null && (
                          <Typography sx={{ color: "warning.main", fontWeight: 600, mb: 1.5 }}>
                            Warning: You are currently grafting {activeGraftAug}. Starting a new graft will cancel{" "}
                            {activeGraftAug} without saving progress or refunding its cost.
                          </Typography>
                        )}
                        Cancelling grafting will <b>not</b> save grafting progress, and the money you spend will{" "}
                        <b>not</b> be returned.
                        {!hasInstalledCongruity && pendingGraftAug !== AugmentationName.CongruityImplant && (
                          <>
                            <br />
                            <br />
                            Additionally, grafting an augmentation will increase the potency of the Entropy virus.
                          </>
                        )}
                      </Typography>
                    }
                  />
                  <Box sx={{ maxHeight: 330, overflowY: "auto", mt: 1 }}>
                    <Typography color={Settings.theme.info}>
                      <b>Time to Graft:</b> {graftTimeText}
                      {/* Use formula so the displayed creation time is accurate to player bonus */}
                    </Typography>

                    {selectedAugmentation.prereqs.length > 0 && <AugPreReqsChecklist aug={selectedAugmentation} />}

                    <br />

                    <Typography component="div" sx={{ whiteSpace: "pre-wrap" }}>
                      {(() => {
                        const info =
                          typeof selectedAugmentation.info === "string" ? (
                            <span>{selectedAugmentation.info}</span>
                          ) : (
                            selectedAugmentation.info
                          );
                        const tooltip = (
                          <>
                            {info}
                            <br />
                            <br />
                            {selectedAugmentation.stats}
                          </>
                        );
                        return tooltip;
                      })()}
                    </Typography>
                  </Box>
                </>
              ) : (
                <Typography variant="body2" color="secondary">
                  No augmentations match "{filterText}". Clear the search to view available augmentations.
                </Typography>
              )}
            </Box>
          </Paper>
        ) : (
          <Typography>All augmentations owned</Typography>
        )}
      </Box>

      <Box sx={{ my: 3 }}>
        <Typography variant="h5">Entropy Virus</Typography>

        <Paper sx={{ my: 1, p: 1, width: "fit-content" }}>
          <Typography>
            <b>Entropy strength:</b> {safeEntropy}
            <br />
            <b>All multipliers decreased by:</b> {formatNumberNoSuffix(entropyPenaltyPercent, 3)}% (multiplicative)
          </Typography>
          {hasInstalledCongruity && (
            <Typography sx={{ color: "success.main", mt: 1 }}>
              Protected by violet congruity implant — future grafts will not increase Entropy.
            </Typography>
          )}
        </Paper>

        <Typography>
          When installed on an unconscious individual, augmentations are scanned by the body on awakening, eliminating
          hidden malware. However, grafted augmentations do not provide this security measure.
          <br />
          <br />
          Individuals who tested augmentation grafting have reported symptoms of an unknown virus, which persists even
          after a body reset. They've dubbed it "Entropy". This virus seems to grow more potent with each grafted
          augmentation...
        </Typography>
      </Box>
    </Container>
  );
};
