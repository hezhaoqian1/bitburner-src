import React from "react";
import { CONSTANTS } from "../../Constants";
import { Money } from "../../ui/React/Money";
import { Modal } from "../../ui/React/Modal";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";

interface IProps {
  city: string;
  cityFactionBanned?: boolean;
  travel: () => void;

  open: boolean;
  onClose: () => void;
}

export function TravelConfirmationModal(props: IProps): React.ReactElement {
  function travel(): void {
    props.travel();
  }

  return (
    <Modal open={props.open} onClose={props.onClose}>
      <Typography>
        Would you like to travel to {props.city}? The trip will cost{" "}
        <Money money={CONSTANTS.TravelCost} forPurchase={true} />.
      </Typography>
      {props.cityFactionBanned && (
        <Typography variant="body2" sx={{ mt: 1, color: "warning.main" }}>
          Note: You can still visit locations in {props.city}, but its City Faction is unavailable until you install
          Augmentations.
        </Typography>
      )}
      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, mt: 2 }}>
        <Button onClick={travel}>Travel</Button>
        <Button color="secondary" onClick={() => props.onClose()}>
          Cancel
        </Button>
      </Box>
    </Modal>
  );
}
