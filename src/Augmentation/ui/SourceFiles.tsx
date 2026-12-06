import { ListItemButton, ListItemText, Paper } from "@mui/material";
import Box from "@mui/material/Box";
import List from "@mui/material/List";
import Typography from "@mui/material/Typography";
import React, { useState } from "react";
import { Exploit, ExploitDescription } from "../../Exploits/Exploit";
import { Player } from "@player";
import { currentNodeMults } from "../../BitNode/BitNodeMultipliers";
import { OwnedAugmentationsOrderSetting } from "../../Settings/SettingEnums";
import { Settings } from "../../Settings/Settings";
import { SourceFiles } from "../../SourceFile/SourceFiles";
import { formatSourceFileMaxLevel, getSourceFileActiveSummary } from "../../SourceFile/sourceFileEffects";

interface SourceFileData {
  n: number;
  level: number;
  maxLevelLabel: string;
  activeLevel: number;
  name: string;
  info: JSX.Element;
}

const getSourceFileData = (sfNumber: number): SourceFileData | null => {
  const sourceFile = SourceFiles["SourceFile" + sfNumber];
  if (sourceFile === undefined) {
    console.error(`Invalid source file number: ${sfNumber}`);
    return null;
  }
  const level = Player.sourceFileLvl(sfNumber);
  if (!Number.isFinite(level) || level <= 0) {
    return null;
  }
  return {
    n: sfNumber,
    level: level,
    maxLevelLabel: formatSourceFileMaxLevel(sfNumber, Object.keys(Exploit).length),
    activeLevel: Player.activeSourceFileLvl(sfNumber),
    name: sourceFile.name,
    info: sourceFile.info,
  };
};

export function SourceFilesElement(): React.ReactElement {
  const sourceFileList: SourceFileData[] = [];

  const exploits = Player.exploits;
  // Create a fake SF for -1, if "owned"
  if (exploits.length > 0) {
    sourceFileList.push({
      n: -1,
      level: Player.exploits.length,
      maxLevelLabel: formatSourceFileMaxLevel(-1, Object.keys(Exploit).length),
      activeLevel: Player.exploits.length,
      name: "Source-File -1: Exploits in the BitNodes",
      info: (
        <>
          This Source-File can only be acquired with obscure knowledge of the game, Javascript, and the web ecosystem.
          <br />
          <br />
          It increases all of the player's multipliers by 0.1%
          <br />
          <br />
          You have found the following exploits:
          <ul>
            {Player.exploits.map((c) => (
              <li key={c}>
                {c}: {ExploitDescription[c]}
              </li>
            ))}
          </ul>
        </>
      ),
    });
  }
  for (const sfNumber of Player.sourceFiles.keys()) {
    const sourceFileData = getSourceFileData(sfNumber);
    if (!sourceFileData) {
      continue;
    }
    sourceFileList.push(sourceFileData);
  }

  if (Settings.OwnedAugmentationsOrder === OwnedAugmentationsOrderSetting.Alphabetically) {
    sourceFileList.sort((a, b) => a.n - b.n);
  }

  const [selectedSfNumber, setSelectedSfNumber] = useState<number | null>(null);

  if (sourceFileList.length === 0) {
    return <></>;
  }

  const selectedSfData = sourceFileList.find((sf) => sf.n === selectedSfNumber) ?? sourceFileList[0];
  const overriddenCount = sourceFileList.filter((sf) => sf.n !== -1 && sf.activeLevel < sf.level).length;
  const activeCount = sourceFileList.filter((sf) => sf.activeLevel > 0).length;
  const activeSummary = getSourceFileActiveSummary(selectedSfData.n, selectedSfData.level, selectedSfData.activeLevel, {
    bitNodeN: Player.bitNodeN,
    bitNodeOptions: Player.bitNodeOptions,
    nodeMults: currentNodeMults,
  });

  return (
    <Box sx={{ width: "100%", mt: 1 }}>
      <Paper
        sx={{
          p: 1,
          display: "flex",
          flexWrap: "wrap",
          alignItems: "baseline",
          justifyContent: "space-between",
          gap: 1,
        }}
      >
        <Typography variant="h5">Source Files</Typography>
        <Typography data-testid="source-files-summary" variant="body2" color="secondary">
          {sourceFileList.length} Source-File{sourceFileList.length === 1 ? "" : "s"} owned (
          {overriddenCount > 0 ? `${activeCount} active, ${overriddenCount} overridden` : `${activeCount} active`})
        </Typography>
      </Paper>
      <Paper sx={{ display: "grid", gridTemplateColumns: "1fr 3fr" }}>
        <Box>
          <List
            sx={{ height: 400, overflowY: "scroll", borderRight: `1px solid ${Settings.theme.welllight}` }}
            disablePadding
          >
            {sourceFileList.map((sourceFileData) => {
              return (
                <ListItemButton
                  key={sourceFileData.n}
                  onClick={() => setSelectedSfNumber(sourceFileData.n)}
                  selected={selectedSfData.n === sourceFileData.n}
                  sx={{ py: 0.5 }}
                >
                  <ListItemText
                    disableTypography
                    primary={<Typography>{sourceFileData.name}</Typography>}
                    secondary={
                      <>
                        <Typography variant="body2" color="secondary">
                          Level: {sourceFileData.level} / {sourceFileData.maxLevelLabel}
                        </Typography>
                        {sourceFileData.activeLevel < sourceFileData.level && (
                          <Typography variant="body2" sx={{ color: "warning.main" }}>
                            Active level: {sourceFileData.activeLevel}
                          </Typography>
                        )}
                      </>
                    }
                  />
                </ListItemButton>
              );
            })}
          </List>
        </Box>
        <Box sx={{ m: 1 }}>
          <Typography variant="h6" sx={{ display: "flex", alignItems: "center", flexWrap: "wrap" }}>
            {selectedSfData.name}
          </Typography>
          <Typography component="div" sx={{ maxHeight: 350, overflowY: "scroll" }}>
            Level: {selectedSfData.level} / {selectedSfData.maxLevelLabel}
            <br />
            {selectedSfData.activeLevel < selectedSfData.level && (
              <>
                <Box component="span" sx={{ color: "warning.main" }}>
                  Active level: {selectedSfData.activeLevel}
                </Box>
                <br />
              </>
            )}
            <Box
              data-testid="source-file-active-summary"
              sx={{
                mt: 1,
                mb: 1.5,
                pl: 1.5,
                py: 0.5,
                borderLeft: "2px solid",
                borderColor: activeSummary.status === "active" ? "success.main" : "warning.main",
              }}
            >
              <Typography
                variant="body2"
                sx={{
                  fontWeight: 700,
                  color: activeSummary.status === "active" ? "success.main" : "warning.main",
                  mb: 0.25,
                }}
              >
                Active right now (BitNode-{Player.bitNodeN}) — {activeSummary.statusLabel}
              </Typography>
              {activeSummary.activeLines.map((line) => (
                <Typography key={line} variant="body2">
                  - {line}
                </Typography>
              ))}
              {activeSummary.note && (
                <Typography
                  variant="body2"
                  sx={{
                    mt: 0.25,
                    color:
                      activeSummary.status === "feature-disabled" || activeSummary.status === "overridden-paused"
                        ? "warning.main"
                        : "secondary.main",
                  }}
                >
                  {activeSummary.note}
                </Typography>
              )}
            </Box>
            {selectedSfData.info}
          </Typography>
        </Box>
      </Paper>
    </Box>
  );
}
