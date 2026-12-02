import React, { useState, useEffect } from "react";
import { Modal } from "../../ui/React/Modal";
import { Page, Router } from "../../ui/Router";
import { EventEmitter } from "../../utils/EventEmitter";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import { CompletedProgramName } from "../../Enums";

export const BitFlumeEvent = new EventEmitter<[]>();

export function BitFlumeModal(): React.ReactElement {
  const [open, setOpen] = useState(false);
  function flume(): void {
    Router.toPage(Page.BitVerse, { flume: true, quick: false });
    setOpen(false);
  }

  useEffect(() => BitFlumeEvent.subscribe(() => setOpen(true)), []);

  return (
    <Modal open={open} onClose={() => setOpen(false)}>
      <Typography sx={{ color: "warning.main", fontWeight: 600, mb: 2 }}>
        WARNING: USING THIS PROGRAM WILL CAUSE YOU TO LOSE ALL OF YOUR PROGRESS ON THE CURRENT BITNODE.
      </Typography>
      <Typography>
        Do you want to travel to the BitNode Nexus? This allows you to reset the current BitNode and select a new one.
        <br />
        <br />
        You can use the "-q" option when running {CompletedProgramName.bitFlume} to skip this confirmation dialog.
      </Typography>
      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, mt: 2 }}>
        <Button onClick={flume}>Travel to the BitVerse</Button>
        <Button color="secondary" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </Box>
    </Modal>
  );
}
