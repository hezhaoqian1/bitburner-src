/**
 * React Component for displaying all of the player's installed Augmentations and
 * Source-Files.
 *
 * It also contains 'configuration' buttons that allow you to change how the
 * Augs/SF's are displayed
 */
import { Box, ListItemButton, Paper, Typography } from "@mui/material";
import Button from "@mui/material/Button";
import List from "@mui/material/List";
import Tooltip from "@mui/material/Tooltip";
import TextField from "@mui/material/TextField";
import Search from "@mui/icons-material/Search";
import React, { useMemo, useState } from "react";
import { OwnedAugmentationsOrderSetting } from "../../Settings/SettingEnums";
import { Settings } from "../../Settings/Settings";
import { Player } from "@player";
import { Augmentations } from "../Augmentations";
import { AugmentationName } from "@enums";
import { useRerender } from "../../ui/React/hooks";
import type { PlayerOwnedAugmentation } from "../PlayerOwnedAugmentation";

export function buildInstalledAugmentationsSignature(): string {
  let sig = "";
  for (let i = 0; i < Player.augmentations.length; ++i) {
    const aug = Player.augmentations[i];
    sig += `${aug.name}:${aug.level};`;
  }
  return sig;
}

interface InstalledAugmentationsProps {
  installedSignature?: string;
}

function InstalledAugmentationsImpl(props: InstalledAugmentationsProps): React.ReactElement {
  const rerender = useRerender();
  const installedSig = props.installedSignature ?? buildInstalledAugmentationsSignature();
  const totalInstalledCount = Player.augmentations.length;
  const hasInstalledNfg = Player.augmentations.some(
    (aug) => aug.name === AugmentationName.NeuroFluxGovernor && Number.isInteger(aug.level) && aug.level >= 1,
  );
  const sourceAugs = useMemo(() => {
    if (installedSig.length === 0) {
      return [];
    }
    return Player.augmentations
      .slice()
      .filter((aug) => aug.name !== AugmentationName.NeuroFluxGovernor && Boolean(Augmentations[aug.name]));
  }, [installedSig]);

  const [selectedAug, setSelectedAug] = useState<PlayerOwnedAugmentation | undefined>(sourceAugs[0]);

  const [filterText, setFilterText] = useState("");
  const activeOrder = Settings.OwnedAugmentationsOrder;
  const isAlphabetical = activeOrder === OwnedAugmentationsOrderSetting.Alphabetically;
  const isAcquisitionTime = activeOrder === OwnedAugmentationsOrderSetting.AcquisitionTime;

  const filteredSourceAugs = useMemo(() => {
    const lowerFilter = filterText.toLowerCase();
    const filtered = sourceAugs.filter((aug) => {
      if (lowerFilter === "") {
        return true;
      }
      const augData = Augmentations[aug.name];
      const infoText = typeof augData.info === "string" ? augData.info : "";
      return (
        augData.name.toLowerCase().includes(lowerFilter) ||
        infoText.toLowerCase().includes(lowerFilter) ||
        augData.stats.toLowerCase().includes(lowerFilter)
      );
    });
    if (isAlphabetical) {
      filtered.sort((aug1, aug2) => aug1.name.localeCompare(aug2.name));
    }
    return filtered;
  }, [sourceAugs, filterText, isAlphabetical]);

  function sortByAcquisitionTime(): void {
    Settings.OwnedAugmentationsOrder = OwnedAugmentationsOrderSetting.AcquisitionTime;
    rerender();
  }

  function sortInOrder(): void {
    Settings.OwnedAugmentationsOrder = OwnedAugmentationsOrderSetting.Alphabetically;
    rerender();
  }

  const activeSortButtonSx = {
    borderColor: Settings.theme.primary,
    backgroundColor: Settings.theme.backgroundprimary,
    color: Settings.theme.primarylight,
    fontWeight: "bold",
  };

  const activeSelectedAug = selectedAug && sourceAugs.includes(selectedAug) ? selectedAug : sourceAugs[0];
  let selectedAugDetail;
  if (activeSelectedAug && Augmentations[activeSelectedAug.name]) {
    const aug = Augmentations[activeSelectedAug.name];
    selectedAugDetail = (
      <Box sx={{ m: 1 }}>
        <Typography variant="h6" sx={{ display: "flex", alignItems: "center", flexWrap: "wrap" }}>
          {activeSelectedAug.name}
        </Typography>
        <Typography sx={{ maxHeight: 350, overflowY: "auto", whiteSpace: "pre-wrap" }}>
          {typeof aug.info === "string" ? <span>{aug.info}</span> : aug.info}
          <br />
          <br />
          {aug.stats}
        </Typography>
      </Box>
    );
  }

  return (
    <Box sx={{ width: "100%" }}>
      <Paper sx={{ p: 1 }}>
        <Typography variant="h5">Installed Augmentations ({totalInstalledCount})</Typography>
        <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 0.5 }}>
          <Tooltip title={"Sorts the Augmentations alphabetically"}>
            <Button
              aria-pressed={isAlphabetical}
              sx={{ width: "100%", ...(isAlphabetical ? activeSortButtonSx : {}) }}
              onClick={sortInOrder}
            >
              Sort Alphabetically
            </Button>
          </Tooltip>
          <Tooltip title={"Sorts the Augmentations based on when you acquired them (same as default)"}>
            <Button
              aria-pressed={isAcquisitionTime}
              sx={{ width: "100%", ...(isAcquisitionTime ? activeSortButtonSx : {}) }}
              onClick={sortByAcquisitionTime}
            >
              Sort by Time of Acquisition
            </Button>
          </Tooltip>
        </Box>
      </Paper>
      {sourceAugs.length > 0 ? (
        <Paper sx={{ display: "grid", gridTemplateColumns: "1fr 3fr" }}>
          <Box>
            <TextField
              style={{ width: "100%" }}
              placeholder="Filter installed augmentations"
              value={filterText}
              onChange={(e) => {
                setFilterText(e.target.value);
              }}
              InputProps={{ startAdornment: <Search /> }}
            />
            <List sx={{ height: 400, overflowY: "auto", borderRight: `1px solid ${Settings.theme.welllight}` }}>
              {filteredSourceAugs.map((k, i) => (
                <ListItemButton key={i + 1} onClick={() => setSelectedAug(k)} selected={activeSelectedAug === k}>
                  <Typography>{k.name}</Typography>
                </ListItemButton>
              ))}
            </List>
          </Box>
          {selectedAugDetail}
        </Paper>
      ) : (
        <Paper sx={{ p: 1 }}>
          {hasInstalledNfg ? (
            <Typography color="secondary">Only NeuroFlux Governor is currently installed.</Typography>
          ) : (
            <Typography>No Augmentations have been installed yet</Typography>
          )}
        </Paper>
      )}
    </Box>
  );
}

export const InstalledAugmentations = React.memo(
  InstalledAugmentationsImpl,
  (prev, next) => prev.installedSignature !== undefined && prev.installedSignature === next.installedSignature,
);
