/**
 * React component for displaying all of the player's purchased (but not installed)
 * Augmentations on the Augmentations UI.
 */
import { List, ListItemText, Paper, Tooltip, Typography } from "@mui/material";
import * as React from "react";
import { Player } from "@player";
import { Augmentations } from "../Augmentations";
import type { PlayerOwnedAugmentation } from "../PlayerOwnedAugmentation";
import { AugmentationName } from "@enums";
import { romanNumeralEncoder } from "../../DarkNet/utils/romanNumeral";

export function PurchasedAugmentations(): React.ReactElement {
  const augs: React.ReactElement[] = [];
  const runningLevels = new Map<AugmentationName, number>();
  for (const installed of Player.augmentations) {
    if (!Augmentations[installed.name] || !Number.isInteger(installed.level) || installed.level < 1) continue;
    runningLevels.set(installed.name, Math.max(runningLevels.get(installed.name) ?? 0, installed.level));
  }
  const validQueued: PlayerOwnedAugmentation[] = [];
  for (const ownedAug of Player.queuedAugmentations) {
    if (!Augmentations[ownedAug.name]) continue;
    const isRepeatable =
      ownedAug.name === AugmentationName.NeuroFluxGovernor || ownedAug.name === AugmentationName.TheThread;
    const currentLevel = runningLevels.get(ownedAug.name) ?? 0;
    if (
      !Number.isInteger(ownedAug.level) ||
      ownedAug.level <= currentLevel ||
      (!isRepeatable && (currentLevel !== 0 || ownedAug.level !== 1))
    ) {
      continue;
    }
    runningLevels.set(ownedAug.name, ownedAug.level);
    validQueued.push(ownedAug);
  }

  // Only render the last NeuroFlux
  const nfgIndex = validQueued.findLastIndex((a) => a.name === AugmentationName.NeuroFluxGovernor);
  const queuedNfgCount = validQueued.filter((a) => a.name === AugmentationName.NeuroFluxGovernor).length;
  const threadIndex = validQueued.findLastIndex((a) => a.name === AugmentationName.TheThread);
  for (let i = 0; i < validQueued.length; i++) {
    const ownedAug = validQueued[i];
    let displayName: string = ownedAug.name;

    if (ownedAug.name === AugmentationName.NeuroFluxGovernor && i !== nfgIndex) continue;
    if (ownedAug.name === AugmentationName.TheThread && i !== threadIndex) continue;
    const aug = Augmentations[ownedAug.name];
    if (!aug) continue;

    let level = null;
    if (ownedAug.name === AugmentationName.NeuroFluxGovernor) {
      level = ownedAug.level;
      displayName += ` - Level ${level}${queuedNfgCount > 1 ? ` (+${queuedNfgCount} queued)` : ""}`;
    } else if (ownedAug.name === AugmentationName.TheThread) {
      displayName += ` ${romanNumeralEncoder(ownedAug.level)}`;
    }

    augs.push(
      <Tooltip
        title={
          <Typography whiteSpace={"pre-wrap"}>
            {(() => {
              const info = typeof aug.info === "string" ? <span>{aug.info}</span> : aug.info;
              const tooltip = (
                <>
                  {info}
                  <br />
                  <br />
                  {aug.stats}
                </>
              );
              return tooltip;
            })()}
          </Typography>
        }
        enterNextDelay={500}
        key={displayName}
      >
        <ListItemText sx={{ px: 2, py: 1 }} primary={displayName} />
      </Tooltip>,
    );
  }

  return (
    <Paper sx={{ py: 1, maxHeight: 400, overflowY: "auto" }}>
      <List disablePadding>{augs}</List>
    </Paper>
  );
}
