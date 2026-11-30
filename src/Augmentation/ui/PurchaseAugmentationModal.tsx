import React from "react";

import { Augmentation } from "../Augmentation";
import { Faction } from "../../Faction/Faction";
import { purchaseAugmentation } from "../../Faction/FactionHelpers";
import {
  getAugCost,
  getBaseAugmentationPriceMultiplier,
  isRepeatableAug,
  labAugmentationNames,
} from "../AugmentationHelpers";
import { FactionName } from "@enums";
import { Money } from "../../ui/React/Money";
import { Modal } from "../../ui/React/Modal";
import { Player } from "@player";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";

interface IProps {
  open: boolean;
  onClose: () => void;
  faction?: Faction;
  aug?: Augmentation;
}

export function PurchaseAugmentationModal({ aug, faction, onClose, open }: IProps): React.ReactElement {
  if (!aug || !faction || (!isRepeatableAug(aug) && Player.hasAugmentation(aug.name))) {
    return <></>;
  }

  const increasesGenericPriceMult =
    faction.name !== FactionName.ShadowsOfAnarchy && !labAugmentationNames.includes(aug.name);
  const perAugPct = Math.round((getBaseAugmentationPriceMultiplier() - 1) * 100);

  return (
    <Modal open={open} onClose={onClose}>
      <Typography variant="h4">{aug.name}</Typography>
      <Typography whiteSpace={"pre-wrap"}>
        {aug.info}
        <br />
        <br />
        {aug.stats}
        <br />
        <br />
        Would you like to purchase the {aug.name} Augmentation for&nbsp;
        <Money money={getAugCost(aug).moneyCost} />?
      </Typography>
      <Typography variant="body2" sx={{ color: "warning.main", my: 1.5 }}>
        {increasesGenericPriceMult
          ? `Note: Purchasing queues this Augmentation (install it on the Augmentations page to activate) and raises remaining Augmentation prices by +${perAugPct}% until you install.`
          : "Note: Purchasing queues this Augmentation — install it on the Augmentations page to activate its effects."}
      </Typography>
      <Button
        autoFocus
        onClick={() => {
          purchaseAugmentation(faction, aug);
          onClose();
        }}
      >
        Purchase
      </Button>
    </Modal>
  );
}
