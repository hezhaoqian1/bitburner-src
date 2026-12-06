import React, { useState } from "react";

import { Box, Button, Tooltip, Typography } from "@mui/material";
import RestartAltIcon from "@mui/icons-material/RestartAlt";
import { CompletedProgramName } from "@enums";
import { Player } from "@player";
import { knowAboutBitverse } from "../../BitNode/BitNodeUtils";
import { getTotalOwnedSourceFileLevels } from "../../BitNode/bitnodeGuidance";
import { GetServer } from "../../Server/AllServers";
import { SpecialServers } from "../../Server/data/SpecialServers";
import { Server } from "../../Server/Server";
import { ConfirmationModal } from "./ConfirmationModal";

interface IProps {
  color?: "primary" | "warning" | "error";
  noConfirmation?: boolean;
  onTriggered: () => void;
}

export function SoftResetButton({
  color = "primary",
  noConfirmation = false,
  onTriggered,
}: IProps): React.ReactElement {
  const [modalOpened, setModalOpened] = useState(false);

  function handleButtonClick(): void {
    if (noConfirmation) {
      onTriggered();
    } else {
      setModalOpened(true);
    }
  }

  let confirmationContent: React.ReactElement | null = null;
  if (modalOpened) {
    const installedCount = Player.augmentations.length;
    const queuedCount = Player.queuedAugmentations.length;
    const hasOwnedSfs = getTotalOwnedSourceFileLevels(Player.sourceFiles) > 0;
    const knowsBitverse = knowAboutBitverse() || hasOwnedSfs;
    const home = GetServer(SpecialServers.Home);
    const hasBitFlume = home instanceof Server && home.programs.includes(CompletedProgramName.bitFlume);

    const stoppedMechanics = ["crime", "study", "company/faction work"];
    if (Player.bladeburner) {
      stoppedMechanics.push("Bladeburner action");
    }
    if (Player.canAccessGrafting()) {
      stoppedMechanics.push("Grafting task");
    }

    confirmationContent = (
      <Box sx={{ mb: 1.5 }}>
        <Typography sx={{ fontWeight: 700, mb: 1 }}>Soft Reset will:</Typography>
        <Box sx={{ pl: 1.5, borderLeft: "2px solid", borderColor: "success.main", mb: 1.25 }}>
          <Typography variant="body2" sx={{ color: "success.main", fontWeight: 700, mb: 0.25 }}>
            You will keep (permanent):
          </Typography>
          <Typography variant="body2">
            -{" "}
            {knowsBitverse
              ? `Stay in BitNode-${Player.bitNodeN} and keep all ${installedCount} installed Augmentation${
                  installedCount === 1 ? "" : "s"
                }`
              : `All ${installedCount} installed Augmentation${installedCount === 1 ? "" : "s"}`}
          </Typography>
          <Typography variant="body2">- Faction and Company Favor (accumulated from current reputation)</Typography>
          <Typography variant="body2">
            - All scripts on &apos;home&apos; (stopped, not deleted), &apos;home&apos; RAM &amp; CPU cores
          </Typography>
          {hasOwnedSfs && <Typography variant="body2">- All owned Source-Files</Typography>}
        </Box>
        <Box sx={{ pl: 1.5, borderLeft: "2px solid", borderColor: "secondary.main", mb: 1.25 }}>
          <Typography variant="body2" color="secondary" sx={{ fontWeight: 700, mb: 0.25 }}>
            Resets for the new run:
          </Typography>
          <Typography variant="body2" color="secondary">
            - Basic stats, money, stocks, recent scripts &amp; terminal
          </Typography>
          <Typography variant="body2" color="secondary">
            - Servers (except &apos;home&apos;) &amp; programs (besides NUKE.exe
            {hasBitFlume ? " and b1t_flum3.exe" : ""})
          </Typography>
          <Typography variant="body2" color="secondary">
            - Active tasks ({stoppedMechanics.join(", ")})
          </Typography>
        </Box>
        <Typography variant="body2" color={queuedCount > 0 ? "primary" : "secondary"} sx={{ mb: 1 }}>
          {queuedCount > 0
            ? `Also installs ${queuedCount} purchased Augmentation${
                queuedCount === 1 ? "" : "s"
              } currently in your queue.`
            : "No Augmentations are queued — Soft Reset banks Favor and restarts this run."}
        </Typography>
        <Typography>Are you sure?</Typography>
      </Box>
    );
  }

  return (
    <>
      <Tooltip title="Perform the same reset as when you install Augmentations. This can be used even when no Augmentations are queued. Installs any queued Augmentations.">
        <Button startIcon={<RestartAltIcon />} color={color} onClick={handleButtonClick}>
          Soft Reset
        </Button>
      </Tooltip>
      {modalOpened && confirmationContent && (
        <ConfirmationModal
          onConfirm={() => {
            setModalOpened(false);
            onTriggered();
          }}
          open={modalOpened}
          onClose={() => setModalOpened(false)}
          confirmationText={confirmationContent}
          additionalButton={<Button onClick={() => setModalOpened(false)}>Cancel</Button>}
        />
      )}
    </>
  );
}
