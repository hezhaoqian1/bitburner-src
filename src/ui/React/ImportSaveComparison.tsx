import React, { useCallback, useEffect, useRef, useState } from "react";

import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonGroup from "@mui/material/ButtonGroup";
import Collapse from "@mui/material/Collapse";
import IconButton from "@mui/material/IconButton";
import Paper from "@mui/material/Paper";
import Table from "@mui/material/Table";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import TableBody from "@mui/material/TableBody";
import TableContainer from "@mui/material/TableContainer";
import TableCell from "@mui/material/TableCell";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";

import { makeStyles } from "tss-react/mui";
import { Theme } from "@mui/material/styles";

import WarningIcon from "@mui/icons-material/Warning";
import DirectionsRunIcon from "@mui/icons-material/DirectionsRun";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import KeyboardArrowDownIcon from "@mui/icons-material/KeyboardArrowDown";
import KeyboardArrowUpIcon from "@mui/icons-material/KeyboardArrowUp";
import ThumbUpAlt from "@mui/icons-material/ThumbUpAlt";
import ThumbDownAlt from "@mui/icons-material/ThumbDownAlt";

import { Skills } from "@nsdefs";

import { ImportData, getSaveData, getImportDataFromSaveData, importGame } from "../../SaveObject";
import { Settings } from "../../Settings/Settings";
import { convertTimeMsToTimeElapsedString } from "../../utils/StringHelperFunctions";
import { formatMoney, formatNumberNoSuffix } from "../formatNumber";
import { Modal } from "./Modal";
import { pushImportResult } from "../../Electron";
import { Page, Router } from "../Router";
import { useBoolean } from "./hooks";

import { SaveData } from "../../types";
import { handleGetSaveDataInfoError } from "../../utils/ErrorHandler";
import { OptionSwitch } from "./OptionSwitch";

const ComparisonIcon = ({ isBetter }: { isBetter: boolean }): JSX.Element => {
  const title = isBetter ? "Imported value is larger!" : "Imported value is smaller!";
  const icon = isBetter ? <ThumbUpAlt color="success" /> : <ThumbDownAlt color="error" />;

  return <Tooltip title={title}>{icon}</Tooltip>;
};

const useStyles = makeStyles()((theme: Theme) => ({
  root: {
    padding: theme.spacing(2),
    maxWidth: "1000px",

    "& .MuiTable-root": {
      "& .MuiTableCell-root": {
        borderBottom: `1px solid ${Settings.theme.welllight}`,
        width: "30%",
      },
      "& .MuiTableCell-root:last-child": {
        width: "10%",
      },

      "& .MuiTableHead-root .MuiTableRow-root": {
        backgroundColor: Settings.theme.backgroundsecondary,

        "& .MuiTableCell-root": {
          color: Settings.theme.primary,
          fontWeight: "bold",
        },
      },

      "& .MuiTableBody-root": {
        "& .MuiTableRow-root:nth-of-type(odd)": {
          backgroundColor: Settings.theme.well,

          "& .MuiTableCell-root": {
            color: Settings.theme.primarylight,
          },
        },
        "& .MuiTableRow-root:nth-of-type(even)": {
          backgroundColor: Settings.theme.backgroundsecondary,

          "& .MuiTableCell-root": {
            color: Settings.theme.primarylight,
          },
        },
      },
    },
  },

  skillTitle: {
    textTransform: "capitalize",
  },
}));

// TODO: move to game constants and/or extract as an enum
const playerSkills: (keyof Skills)[] = ["hacking", "strength", "defense", "dexterity", "agility", "charisma"];

function isFiniteNonNeg(val: number | undefined): val is number {
  return typeof val === "number" && Number.isFinite(val) && val >= 0;
}

function isValidSavedTimestamp(ts: number | undefined): ts is number {
  return isFiniteNonNeg(ts) && (ts === 0 || !Number.isNaN(new Date(ts).getTime()));
}

function safePositiveInt(val: number | undefined, fallback = 1): number {
  return typeof val === "number" && Number.isFinite(val) && val >= 1 ? Math.floor(val) : fallback;
}

function formatPlaytime(ms: number | undefined): string {
  if (ms === undefined) {
    return convertTimeMsToTimeElapsedString(0);
  }
  if (!Number.isFinite(ms) || ms < 0) {
    return "Unknown";
  }
  return convertTimeMsToTimeElapsedString(ms);
}

function formatSavedOn(timestamp: number | undefined): string {
  if (timestamp === undefined || timestamp === 0) {
    return "n/a";
  }
  if (!Number.isFinite(timestamp) || timestamp < 0) {
    return "Unknown";
  }
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) {
    return "Unknown";
  }
  return date.toLocaleString();
}

function formatSafeMoney(money: number | undefined): string {
  if (money === undefined) {
    return formatMoney(0);
  }
  if (!Number.isFinite(money)) {
    return "Unknown";
  }
  return formatMoney(money);
}

function formatSafeSkill(val: number | undefined): string {
  if (val === undefined) {
    return formatNumberNoSuffix(0, 0);
  }
  if (!Number.isFinite(val)) {
    return "Unknown";
  }
  return formatNumberNoSuffix(val, 0);
}

let activeComparisonCount = 0;
let savedAutosaveInterval: number | null = null;

export const ImportSaveComparison = (props: { saveData: SaveData; automatic: boolean }): JSX.Element => {
  const { classes } = useStyles();
  const [importData, setImportData] = useState<ImportData | undefined>();
  const [currentData, setCurrentData] = useState<ImportData | undefined>();
  const [isImportModalOpen, { on: openImportModal, off: closeImportModal }] = useBoolean(false);
  const [isSkillsExpanded, { toggle: toggleSkillsExpand }] = useBoolean(true);
  const [isOthersExpanded, { toggle: toggleOthersExpand }] = useBoolean(true);
  const [headBack, setHeadBack] = useState(false);
  const [syncSteamAchievements, setSyncSteamAchievements] = useState(true);
  const [isImporting, setIsImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const hasAutosaveLockRef = useRef(false);
  const isImportingRef = useRef(false);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const releaseAutosaveLock = useCallback((): void => {
    if (!hasAutosaveLockRef.current) {
      return;
    }
    hasAutosaveLockRef.current = false;
    activeComparisonCount = Math.max(0, activeComparisonCount - 1);
    if (activeComparisonCount === 0) {
      if (savedAutosaveInterval !== null) {
        Settings.AutosaveInterval = savedAutosaveInterval;
        savedAutosaveInterval = null;
      }
      Router.allowRouting(true);
    }
  }, []);

  const handleGoBack = useCallback((): void => {
    if (isImportingRef.current) {
      return;
    }
    const hadLock = hasAutosaveLockRef.current;
    releaseAutosaveLock();
    pushImportResult(false);
    if (!hadLock && activeComparisonCount === 0) {
      Router.allowRouting(true);
    }
    setHeadBack(true);
  }, [releaseAutosaveLock]);

  const handleImport = async (): Promise<void> => {
    if (isImportingRef.current) {
      return;
    }
    isImportingRef.current = true;
    setIsImporting(true);
    setImportError(null);
    try {
      let overrideSettings = undefined;
      if (syncSteamAchievements !== importData?.playerData?.syncSteamAchievements) {
        overrideSettings = {
          SyncSteamAchievements: syncSteamAchievements,
        };
      }
      await importGame(props.saveData, overrideSettings, true);
    } catch (error: unknown) {
      if (isMountedRef.current) {
        const msg = error instanceof Error ? error.message : String(error);
        setImportError(`Failed to import save: ${msg}`);
        closeImportModal();
      }
    } finally {
      isImportingRef.current = false;
      if (isMountedRef.current) {
        setIsImporting(false);
      }
    }
  };

  useEffect(() => {
    // We want to disable autosave while we're in this mode
    if (!hasAutosaveLockRef.current) {
      if (activeComparisonCount === 0) {
        const previousAutosave = Settings.AutosaveInterval;
        Router.allowRouting(false);
        savedAutosaveInterval = previousAutosave;
        Settings.AutosaveInterval = 0;
      }
      hasAutosaveLockRef.current = true;
      activeComparisonCount++;
    }
    return () => {
      releaseAutosaveLock();
    };
  }, [releaseAutosaveLock]);

  useEffect(() => {
    if (headBack) {
      Router.toPage(Page.Terminal);
    }
  }, [headBack]);

  useEffect(() => {
    let cancelled = false;
    async function fetchData(): Promise<void> {
      const dataBeingImported = await getImportDataFromSaveData(props.saveData);
      const dataCurrentlyInGame = await getImportDataFromSaveData(await getSaveData(true));
      if (cancelled) {
        return;
      }

      setImportData(dataBeingImported);
      setCurrentData(dataCurrentlyInGame);
      setSyncSteamAchievements(dataBeingImported.playerData?.syncSteamAchievements ?? true);
    }
    if (props.saveData) {
      fetchData().catch((error) => {
        if (cancelled) {
          return;
        }
        handleGoBack();
        // Intentionally outlives the unmount triggered by handleGoBack(): we cannot show dialog boxes on
        // this screen (due to "withPopups = false"), so we wait 1 second for Page.Terminal to mount first.
        setTimeout(() => {
          handleGetSaveDataInfoError(error);
        }, 1000);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [props.saveData, handleGoBack]);

  if (!importData || !currentData) {
    return (
      <Box className={classes.root}>
        <Typography variant="h4" sx={{ mb: 2 }}>
          Import Save Comparison
        </Typography>
        <Typography sx={{ mb: 2 }}>Loading save comparison...</Typography>
        <Button onClick={handleGoBack} startIcon={<ArrowBackIcon />} color="secondary">
          Take me back!
        </Button>
      </Box>
    );
  }

  const currentPlaytime = currentData.playerData?.totalPlaytime;
  const importPlaytime = importData.playerData?.totalPlaytime;
  const currentLastSave = currentData.playerData?.lastSave;
  const importLastSave = importData.playerData?.lastSave;
  const currentMoney = currentData.playerData?.money;
  const importMoney = importData.playerData?.money;

  const currentSourceFiles = isFiniteNonNeg(currentData.playerData?.sourceFiles)
    ? currentData.playerData.sourceFiles
    : 0;
  const importSourceFiles = isFiniteNonNeg(importData.playerData?.sourceFiles) ? importData.playerData.sourceFiles : 0;
  const currentBitNode = safePositiveInt(currentData.playerData?.bitNode, 1);
  const importBitNode = safePositiveInt(importData.playerData?.bitNode, 1);
  const currentBitNodeLevel = safePositiveInt(currentData.playerData?.bitNodeLevel, 1);
  const importBitNodeLevel = safePositiveInt(importData.playerData?.bitNodeLevel, 1);
  const showBitNodeProgress = !(
    currentSourceFiles === 0 &&
    importSourceFiles === 0 &&
    currentBitNode === 1 &&
    importBitNode === 1 &&
    currentBitNodeLevel === 1 &&
    importBitNodeLevel === 1
  );

  const currentExploits = isFiniteNonNeg(currentData.playerData?.exploits) ? currentData.playerData.exploits : 0;
  const importExploits = isFiniteNonNeg(importData.playerData?.exploits) ? importData.playerData.exploits : 0;
  const showExploits = currentExploits > 0 || importExploits > 0;

  return (
    <Box className={classes.root}>
      <Typography variant="h4" sx={{ mb: 2 }}>
        Import Save Comparison
      </Typography>
      {props.automatic && (
        <Typography sx={{ mb: 2 }}>
          We've found a <b>NEWER save</b> that you may want to use instead.
        </Typography>
      )}
      <Typography variant="body1" sx={{ mb: 2 }}>
        Your current game's data is on the left and the data that will be imported is on the right.
        <br />
        Please double check everything is fine before proceeding!
      </Typography>
      <TableContainer component={Paper}>
        <Table>
          <TableHead>
            <TableRow>
              <TableCell></TableCell>
              <TableCell>Current Game</TableCell>
              <TableCell>Being Imported</TableCell>
              <TableCell></TableCell>
            </TableRow>
          </TableHead>

          <TableBody>
            <TableRow>
              <TableCell>Game Identifier</TableCell>
              <TableCell>{currentData.playerData?.identifier ?? "n/a"}</TableCell>
              <TableCell>{importData.playerData?.identifier ?? "n/a"}</TableCell>
              <TableCell>
                {importData.playerData?.identifier !== currentData.playerData?.identifier && (
                  <Tooltip title="These are two different games!">
                    <WarningIcon color="warning" />
                  </Tooltip>
                )}
              </TableCell>
            </TableRow>
            <TableRow>
              <TableCell>Playtime</TableCell>
              <TableCell>{formatPlaytime(currentPlaytime)}</TableCell>
              <TableCell>{formatPlaytime(importPlaytime)}</TableCell>
              <TableCell>
                {isFiniteNonNeg(currentPlaytime) &&
                  isFiniteNonNeg(importPlaytime) &&
                  importPlaytime !== currentPlaytime && <ComparisonIcon isBetter={importPlaytime > currentPlaytime} />}
              </TableCell>
            </TableRow>

            <TableRow>
              <TableCell>Saved On</TableCell>
              <TableCell>{formatSavedOn(currentLastSave)}</TableCell>
              <TableCell>{formatSavedOn(importLastSave)}</TableCell>
              <TableCell>
                {isValidSavedTimestamp(currentLastSave) &&
                  isValidSavedTimestamp(importLastSave) &&
                  importLastSave !== currentLastSave && <ComparisonIcon isBetter={importLastSave > currentLastSave} />}
              </TableCell>
            </TableRow>

            <TableRow>
              <TableCell>Money</TableCell>
              <TableCell>{formatSafeMoney(currentMoney)}</TableCell>
              <TableCell>{formatSafeMoney(importMoney)}</TableCell>
              <TableCell>
                {typeof currentMoney === "number" &&
                  Number.isFinite(currentMoney) &&
                  typeof importMoney === "number" &&
                  Number.isFinite(importMoney) &&
                  importMoney !== currentMoney && <ComparisonIcon isBetter={importMoney > currentMoney} />}
              </TableCell>
            </TableRow>

            <TableRow>
              <TableCell colSpan={4}>
                <IconButton aria-label="expand row" size="small" onClick={toggleSkillsExpand}>
                  {isSkillsExpanded ? <KeyboardArrowUpIcon /> : <KeyboardArrowDownIcon />}
                </IconButton>
                Skills
              </TableCell>
            </TableRow>
            <TableRow>
              <TableCell colSpan={4} padding="none">
                <Collapse in={isSkillsExpanded}>
                  <Table>
                    <TableBody>
                      <TableRow>{/* empty row to keep even/odd coloring */}</TableRow>
                      {playerSkills.map((skill) => {
                        const rawCurrentSkill = currentData.playerData?.skills[skill];
                        const rawImportSkill = importData.playerData?.skills[skill];
                        const currentSkillFinite =
                          typeof rawCurrentSkill === "number" && Number.isFinite(rawCurrentSkill)
                            ? rawCurrentSkill
                            : rawCurrentSkill === undefined
                            ? 0
                            : null;
                        const importSkillFinite =
                          typeof rawImportSkill === "number" && Number.isFinite(rawImportSkill)
                            ? rawImportSkill
                            : rawImportSkill === undefined
                            ? 0
                            : null;
                        return (
                          <TableRow key={skill}>
                            <TableCell className={classes.skillTitle}>{skill}</TableCell>
                            <TableCell>{formatSafeSkill(rawCurrentSkill)}</TableCell>
                            <TableCell>{formatSafeSkill(rawImportSkill)}</TableCell>
                            <TableCell>
                              {currentSkillFinite !== null &&
                                importSkillFinite !== null &&
                                currentSkillFinite !== importSkillFinite && (
                                  <ComparisonIcon isBetter={importSkillFinite > currentSkillFinite} />
                                )}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                      {playerSkills.length % 2 === 1 && (
                        <TableRow>{/* empty row to keep even/odd coloring */}</TableRow>
                      )}
                    </TableBody>
                  </Table>
                </Collapse>
              </TableCell>
            </TableRow>
            <TableRow>{/* empty row to keep even/odd coloring */}</TableRow>

            <TableRow>
              <TableCell colSpan={4}>
                <IconButton aria-label="expand row" size="small" onClick={toggleOthersExpand}>
                  {isOthersExpanded ? <KeyboardArrowUpIcon /> : <KeyboardArrowDownIcon />}
                </IconButton>
                Others
              </TableCell>
            </TableRow>
            <TableRow>
              <TableCell colSpan={4} padding="none">
                <Collapse in={isOthersExpanded}>
                  <Table>
                    <TableBody>
                      <TableRow>
                        <TableCell>Augmentations</TableCell>
                        <TableCell>{currentData.playerData?.augmentations}</TableCell>
                        <TableCell>{importData.playerData?.augmentations}</TableCell>
                        <TableCell>
                          {importData.playerData?.augmentations !== currentData.playerData?.augmentations && (
                            <ComparisonIcon
                              isBetter={
                                (importData.playerData?.augmentations ?? 0) >
                                (currentData.playerData?.augmentations ?? 0)
                              }
                            />
                          )}
                        </TableCell>
                      </TableRow>

                      <TableRow>
                        <TableCell>Factions</TableCell>
                        <TableCell>{currentData.playerData?.factions}</TableCell>
                        <TableCell>{importData.playerData?.factions}</TableCell>
                        <TableCell>
                          {importData.playerData?.factions !== currentData.playerData?.factions && (
                            <ComparisonIcon
                              isBetter={
                                (importData.playerData?.factions ?? 0) > (currentData.playerData?.factions ?? 0)
                              }
                            />
                          )}
                        </TableCell>
                      </TableRow>
                      <TableRow>
                        <TableCell>Achievements</TableCell>
                        <TableCell>{currentData.playerData?.achievements}</TableCell>
                        <TableCell>{importData.playerData?.achievements}</TableCell>
                        <TableCell>
                          {importData.playerData?.achievements !== currentData.playerData?.achievements && (
                            <ComparisonIcon
                              isBetter={
                                (importData.playerData?.achievements ?? 0) > (currentData.playerData?.achievements ?? 0)
                              }
                            />
                          )}
                        </TableCell>
                      </TableRow>

                      {showBitNodeProgress && (
                        <TableRow>
                          <Tooltip title="The total SF levels owned, except for SF-1 Exploit levels.">
                            <TableCell>Source File Levels</TableCell>
                          </Tooltip>
                          <TableCell>{currentSourceFiles}</TableCell>
                          <TableCell>{importSourceFiles}</TableCell>
                          <TableCell>
                            {importSourceFiles !== currentSourceFiles && (
                              <ComparisonIcon isBetter={importSourceFiles > currentSourceFiles} />
                            )}
                          </TableCell>
                        </TableRow>
                      )}

                      {showExploits && (
                        <TableRow>
                          <Tooltip title="Number of exploits owned.">
                            <TableCell>Exploits</TableCell>
                          </Tooltip>
                          <TableCell>{currentExploits}</TableCell>
                          <TableCell>{importExploits}</TableCell>
                          <TableCell>
                            {importExploits !== currentExploits && (
                              <ComparisonIcon isBetter={importExploits > currentExploits} />
                            )}
                          </TableCell>
                        </TableRow>
                      )}

                      {showBitNodeProgress && (
                        <TableRow>
                          <Tooltip title="The player's current BitNode.">
                            <TableCell>BitNode</TableCell>
                          </Tooltip>
                          <TableCell>
                            {currentBitNode}-{currentBitNodeLevel}
                          </TableCell>
                          <TableCell>
                            {importBitNode}-{importBitNodeLevel}
                          </TableCell>
                          <TableCell></TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                </Collapse>
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </TableContainer>

      <br />
      <OptionSwitch
        checked={syncSteamAchievements}
        onChange={(newValue) => setSyncSteamAchievements(newValue)}
        text="Sync Steam achievements"
        tooltip={
          <>
            This setting is only used in the Steam app. If this setting is enabled, the game will automatically sync
            your unlocked Steam achievements to Steam Cloud.
          </>
        }
      />

      {importError !== null && (
        <Typography sx={{ color: "error.main", fontWeight: 600, mt: 1.5 }}>{importError}</Typography>
      )}

      <Box sx={{ display: "flex", justifyContent: "flex-end" }}>
        <ButtonGroup>
          <Tooltip title={isImporting ? "Import in progress..." : "Continue with current save"}>
            <span>
              <Button
                disabled={isImporting}
                onClick={handleGoBack}
                sx={{ my: 2 }}
                startIcon={<ArrowBackIcon />}
                color="secondary"
              >
                Take me back!
              </Button>
            </span>
          </Tooltip>
          <Tooltip title={props.automatic ? "Import newer save and reload" : "Import selected save and reload"}>
            <span>
              <Button
                disabled={isImporting}
                onClick={openImportModal}
                sx={{ my: 2 }}
                startIcon={<DirectionsRunIcon />}
                color="warning"
              >
                {isImporting ? "Importing..." : "Proceed with import"}
              </Button>
            </span>
          </Tooltip>
        </ButtonGroup>
        <Modal
          open={isImportModalOpen}
          onClose={() => {
            if (!isImportingRef.current) {
              closeImportModal();
            }
          }}
          canBeDismissedEasily={!isImporting}
        >
          <>
            <Typography component="div">
              Importing new save game data will <strong>completely wipe</strong> the current game data!
              <br />
            </Typography>
            <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, mt: 1.5 }}>
              <Tooltip title={isImporting ? "Importing save..." : "Confirm save import"}>
                <span>
                  <Button
                    disabled={isImporting}
                    onClick={() => {
                      void handleImport();
                    }}
                  >
                    {isImporting ? "Importing..." : "Confirm"}
                  </Button>
                </span>
              </Tooltip>
              <Button disabled={isImporting} onClick={closeImportModal}>
                Cancel
              </Button>
            </Box>
          </>
        </Modal>
      </Box>
    </Box>
  );
};
