import { Container, Typography, Paper } from "@mui/material";
import React from "react";
import { PurchasableAugmentations } from "../../../Augmentation/ui/PurchasableAugmentations";
import { Modal } from "../../../ui/React/Modal";
import { Sleeve } from "../Sleeve";
import { Player } from "@player";
import { useRerender } from "../../../ui/React/hooks";
import { dialogBoxCreate } from "../../../ui/React/DialogBox";

interface IProps {
  open: boolean;
  onClose: () => void;
  sleeve: Sleeve;
}

export function SleeveAugmentationsModal(props: IProps): React.ReactElement {
  const rerender = useRerender(props.open ? 600 : undefined);

  if (!props.open) {
    return <></>;
  }

  // Array of all owned Augmentations. Names only
  const ownedAugNames = props.sleeve.augmentations.map((e) => e.name);
  const ownedAugSet = new Set(ownedAugNames);

  // Compute purchasable set & preconditions once per render instead of re-scanning O(N^2) per row
  const preconditionsOk = props.sleeve.checkPreconditionsOfPurchasingAugmentations().success;
  const availableAugs = props.sleeve.findPurchasableAugs();
  const availableAugSet = new Set(availableAugs.map((aug) => aug.name));

  return (
    <Modal open={props.open} onClose={props.onClose}>
      <Container component={Paper} disableGutters maxWidth="lg" sx={{ mx: 0, mb: 1, p: 1 }}>
        <Typography>
          You can purchase augmentations for your Sleeves. These augmentations have the same effect as they would for
          you. You can only purchase augmentations that you unlocked through factions. If an augmentation is useless for
          Sleeves, it will not be available. Sleeves can install an augmentation without its prerequisites.
          <br />
          <br />
          When purchasing an augmentation for a Sleeve, it is immediately installed. This means that the Sleeve will
          immediately lose all of its stat experience.
          <br />
          <br />
          Augmentations will appear below as they become available.
        </Typography>
      </Container>
      <PurchasableAugmentations
        augNames={availableAugs.map((aug) => aug.name)}
        ownedAugNames={ownedAugNames}
        canPurchase={(aug) =>
          preconditionsOk &&
          Player.canAfford(aug.baseCost) &&
          !ownedAugSet.has(aug.name) &&
          availableAugSet.has(aug.name)
        }
        purchaseAugmentation={(aug) => {
          const result = props.sleeve.purchaseAugmentation(aug);
          if (!result.success) {
            dialogBoxCreate(result.message);
            return;
          }
          rerender();
        }}
        rerender={rerender}
        sleeveAugs
      />
    </Modal>
  );
}
