import React, { useState, useEffect } from "react";
import { Modal } from "../../ui/React/Modal";
import { Page, Router } from "../../ui/Router";
import { EventEmitter } from "../../utils/EventEmitter";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import { Player } from "@player";
import { CompletedProgramName } from "../../Enums";

export const BitFlumeEvent = new EventEmitter<[]>();

export function BitFlumeModal(): React.ReactElement {
  const [open, setOpen] = useState(false);
  function flume(): void {
    Router.toPage(Page.BitVerse, { flume: true, quick: false });
    setOpen(false);
  }

  useEffect(() => BitFlumeEvent.subscribe(() => setOpen(true)), []);

  const hasIntelligence = open && Number.isFinite(Player.skills.intelligence) && Player.skills.intelligence > 0;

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
      <Box
        data-testid="bitflume-keep-summary"
        sx={{
          mt: 1.5,
          pl: 1.5,
          borderLeft: "2px solid",
          borderColor: "success.main",
        }}
      >
        <Typography variant="body2">
          <Box component="span" sx={{ color: "success.main", fontWeight: 700 }}>
            You keep:
          </Box>{" "}
          All scripts on &apos;home&apos; and owned Source-Files
          {hasIntelligence ? ", plus Intelligence" : ""}.
        </Typography>
        <Typography variant="body2" color="secondary">
          No Source-File is awarded for leaving BitNode-{Player.bitNodeN} early.
        </Typography>
      </Box>
      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, mt: 2 }}>
        <Button onClick={flume}>Travel to the BitVerse</Button>
        <Button color="secondary" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </Box>
    </Modal>
  );
}
