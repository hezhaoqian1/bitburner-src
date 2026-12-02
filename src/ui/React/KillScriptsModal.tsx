import React from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import { Modal } from "./Modal";
import { workerScripts } from "../../Netscript/WorkerScripts";

interface IProps {
  open: boolean;
  onClose: () => void;
  killScripts: () => void;
}

export function KillScriptsModal(props: IProps): React.ReactElement {
  const activeScriptCount = props.open ? workerScripts.size : 0;

  function onClick(): void {
    props.killScripts();
    props.onClose();
  }

  return (
    <Modal open={props.open} onClose={props.onClose}>
      <Typography>
        Forcefully kill all running scripts ({activeScriptCount} active {activeScriptCount === 1 ? "script" : "scripts"}
        )? This will also save your game and reload the game.
      </Typography>
      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, mt: 1.5 }}>
        <Button color="error" onClick={onClick}>
          KILL
        </Button>
        <Button onClick={props.onClose}>Cancel</Button>
      </Box>
    </Modal>
  );
}
