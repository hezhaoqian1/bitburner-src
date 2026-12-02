import React from "react";
import { Company } from "../Company";
import { Player } from "@player";
import { Modal } from "../../ui/React/Modal";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import { CompanyName } from "../Enums";

interface IProps {
  open: boolean;
  onClose: () => void;
  companyName: CompanyName;
  company: Company;
  onQuit: () => void;
}

export function QuitJobModal(props: IProps): React.ReactElement {
  function quit(): void {
    Player.quitJob(props.companyName);
    props.onQuit();
    props.onClose();
  }

  return (
    <Modal open={props.open} onClose={props.onClose}>
      <Typography>Would you like to quit your job at {props.company.name}?</Typography>
      <Typography variant="body2" color="secondary" sx={{ mt: 1, mb: 2 }}>
        Your accumulated company reputation and Company Favor are preserved — you can re-apply later without losing
        progress.
      </Typography>
      <Box sx={{ display: "flex", gap: 1 }}>
        <Button color="error" onClick={quit}>
          Quit
        </Button>
        <Button onClick={props.onClose}>Cancel</Button>
      </Box>
    </Modal>
  );
}
