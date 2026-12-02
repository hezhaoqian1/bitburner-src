import React from "react";
import { Modal } from "./Modal";

import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";

interface IProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  confirmationText: string | React.ReactNode;
  additionalButton?: React.ReactNode;
}

export function ConfirmationModal(props: IProps): React.ReactElement {
  return (
    <Modal open={props.open} onClose={props.onClose}>
      <>
        <Typography component={"div"}>{props.confirmationText}</Typography>
        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, mt: 1.5 }}>
          <Button
            onClick={() => {
              props.onConfirm();
            }}
          >
            Confirm
          </Button>
          {props.additionalButton ? <>{props.additionalButton}</> : <Button onClick={props.onClose}>Cancel</Button>}
        </Box>
      </>
    </Modal>
  );
}
