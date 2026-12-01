import React from "react";

import { Augmentation } from "../Augmentation";
import { Faction } from "../../Faction/Faction";
import { getFactionAugmentationsFiltered, purchaseAugmentation } from "../../Faction/FactionHelpers";
import {
  getAugCost,
  getAugLevel,
  getBaseAugmentationPriceMultiplier,
  isRepeatableAug,
  labAugmentationNames,
} from "../AugmentationHelpers";
import { getOutOfOrderPurchaseWarning } from "../augmentationPlanning";
import { AugmentationName, FactionName } from "@enums";
import { CONSTANTS } from "../../Constants";
import { Money } from "../../ui/React/Money";
import { Modal } from "../../ui/React/Modal";
import { Player } from "@player";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";

interface IProps {
  open: boolean;
  onClose: () => void;
  faction?: Faction;
  aug?: Augmentation;
  allFactionAugs?: readonly AugmentationName[];
}

export function PurchaseAugmentationModal({ aug, faction, onClose, open, allFactionAugs }: IProps): React.ReactElement {
  if (!aug || !faction || (!isRepeatableAug(aug) && Player.hasAugmentation(aug.name))) {
    return <></>;
  }

  const isNfg = aug.name === AugmentationName.NeuroFluxGovernor;
  const nextNfgLevel = isNfg ? getAugLevel(aug) + 1 : 0;
  const cost = getAugCost(aug);
  const increasesGenericPriceMult =
    faction.name !== FactionName.ShadowsOfAnarchy && !labAugmentationNames.includes(aug.name);
  const perAugPct = Math.round((getBaseAugmentationPriceMultiplier() - 1) * 100);
  const showMoneyAfter = Number.isFinite(cost.moneyCost) && cost.moneyCost > 0 && Number.isFinite(Player.money);
  const moneyAfterPurchase = showMoneyAfter ? Math.max(0, Player.money - cost.moneyCost) : 0;

  const factionAugList = allFactionAugs ?? getFactionAugmentationsFiltered(faction);
  const outOfOrderWarning = getOutOfOrderPurchaseWarning(aug.name, faction, factionAugList, Player);
  const shownPricierNames = outOfOrderWarning ? outOfOrderWarning.pricierAugNames.slice(0, 3) : [];
  const hiddenPricierCount = outOfOrderWarning
    ? Math.max(0, outOfOrderWarning.pricierAugNames.length - shownPricierNames.length)
    : 0;

  const headingTitle = isNfg ? `${aug.name} - Level ${nextNfgLevel}` : aug.name;

  return (
    <Modal open={open} onClose={onClose}>
      <Typography variant="h4">{headingTitle}</Typography>
      <Typography whiteSpace={"pre-wrap"}>
        {aug.info}
        <br />
        <br />
        {aug.stats}
        <br />
        <br />
        Would you like to purchase the {headingTitle} Augmentation for&nbsp;
        <Money money={cost.moneyCost} />?
      </Typography>
      {showMoneyAfter && (
        <Typography variant="body2" color="secondary" sx={{ mt: 1 }}>
          Money after purchase: <Money money={moneyAfterPurchase} />
        </Typography>
      )}
      {outOfOrderWarning && (
        <Typography variant="body2" sx={{ color: "warning.main", mt: 1 }}>
          Warning: Buying this before more expensive unlocked Augmentation
          {outOfOrderWarning.pricierAugNames.length === 1 ? "" : "s"} ({shownPricierNames.join(", ")}
          {hiddenPricierCount > 0 ? ` +${hiddenPricierCount} more` : ""}) raises their prices
          {Number.isFinite(outOfOrderWarning.estimatedExtraCost) && outOfOrderWarning.estimatedExtraCost > 0 ? (
            <>
              {" "}
              (estimated extra cost: <Money money={outOfOrderWarning.estimatedExtraCost} />)
            </>
          ) : (
            ""
          )}
          .
        </Typography>
      )}
      <Typography variant="body2" sx={{ color: "warning.main", my: 1.5 }}>
        {isNfg
          ? `Note: Purchasing queues this Augmentation (install it on the Augmentations page to activate). Each level permanently scales NeuroFlux Governor cost and reputation by x${CONSTANTS.NeuroFluxGovernorLevelMult.toFixed(
              2,
            )}, and it raises remaining Augmentation prices by +${perAugPct}% until you install. Buy NeuroFlux Governor last after all unique Augmentations.`
          : increasesGenericPriceMult
          ? `Note: Purchasing queues this Augmentation (install it on the Augmentations page to activate) and raises remaining Augmentation prices by +${perAugPct}% until you install.`
          : "Note: Purchasing queues this Augmentation — install it on the Augmentations page to activate its effects."}
      </Typography>
      <Box sx={{ display: "flex", gap: 1 }}>
        <Button
          autoFocus
          onClick={() => {
            purchaseAugmentation(faction, aug);
            onClose();
          }}
        >
          Purchase
        </Button>
        <Button onClick={onClose}>Cancel</Button>
      </Box>
    </Modal>
  );
}
