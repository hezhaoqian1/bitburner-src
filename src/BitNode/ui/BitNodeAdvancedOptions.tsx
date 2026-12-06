import { type BitNodeBooleanOptions } from "@nsdefs";
import React from "react";
import {
  Box,
  Button,
  Collapse,
  ListItemButton,
  ListItemText,
  MenuItem,
  Paper,
  Select,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import { OptionSwitch } from "../../ui/React/OptionSwitch";
import { ButtonWithTooltip } from "../../ui/Components/ButtonWithTooltip";
import { ExpandLess, ExpandMore } from "@mui/icons-material";
import { JSONMap } from "../../Types/Jsonable";
import { Settings } from "../../Settings/Settings";
import { Player } from "@player";
import { BitNodes } from "../BitNode";

function formatSfLabel(sfNumber: number): string {
  const bn = BitNodes["BitNode" + sfNumber];
  return bn ? `SF-${sfNumber}: ${bn.name}` : `SF-${sfNumber}`;
}

interface SourceFileButtonRowProps {
  sfNumber: number;
  sfLevel: number;
  sfActiveLevel: number;
  callbacks: BitNodeAdvancedOptionsProps["callbacks"];
}

function SourceFileButtonRow({
  sfNumber,
  sfLevel,
  sfActiveLevel,
  callbacks,
}: SourceFileButtonRowProps): React.ReactElement {
  const title = formatSfLabel(sfNumber);
  const [draftValue, setDraftValue] = React.useState<string>(() => String(sfActiveLevel));

  React.useEffect(() => {
    setDraftValue(String(sfActiveLevel));
  }, [sfActiveLevel]);

  const commitDraft = (): void => {
    if (draftValue.trim() === "") {
      setDraftValue(String(sfActiveLevel));
    }
  };

  const sourceFileLevelTool =
    sfNumber !== 12 ? (
      [...Array(sfLevel + 1).keys()].map((level) => (
        <Button
          key={level}
          onClick={() => {
            callbacks.setSfActiveLevel(sfNumber, level);
          }}
          sx={{
            marginRight: "0.5rem !important",
            border: level === sfActiveLevel ? `1px solid ${Settings.theme.info}` : "",
            minWidth: "40px",
          }}
        >
          {level}
        </Button>
      ))
    ) : (
      // The usage of TextField instead of NumberInput is intentional.
      <TextField
        sx={{ maxWidth: "185px" }}
        value={draftValue}
        onChange={(event) => {
          const raw = event.target.value;
          if (raw === "") {
            setDraftValue("");
            return;
          }
          if (!/^\d+$/.test(raw)) {
            return;
          }
          const level = Number(raw);
          if (!Number.isSafeInteger(level) || level < 0 || level > sfLevel) {
            return;
          }
          setDraftValue(raw);
          callbacks.setSfActiveLevel(sfNumber, level);
        }}
        onBlur={commitDraft}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            commitDraft();
          }
        }}
      ></TextField>
    );
  const extraInfo =
    sfNumber === 12 ? (
      <td>
        <Typography marginLeft="1rem">Max level: {sfLevel}</Typography>
      </td>
    ) : null;

  return (
    <tr>
      <td>
        <Typography>{title}</Typography>
      </td>
      <td>{sourceFileLevelTool}</td>
      {extraInfo}
    </tr>
  );
}

function SourceFileOverrides({
  currentSourceFiles,
  sourceFileOverrides,
  callbacks,
  getSfLevel,
}: {
  currentSourceFiles: BitNodeAdvancedOptionsProps["currentSourceFiles"];
  sourceFileOverrides: BitNodeAdvancedOptionsProps["sourceFileOverrides"];
  callbacks: BitNodeAdvancedOptionsProps["callbacks"];
  getSfLevel: (sfNumber: number) => number;
}): React.ReactElement {
  const menuItemList = React.useMemo(
    () => [...currentSourceFiles.keys()].filter((sfNumber) => !sourceFileOverrides.has(sfNumber)),
    [currentSourceFiles, sourceFileOverrides],
  );
  const firstAvailableMenuItem = menuItemList[0] ?? null;
  const [selectElementValue, setSelectElementValue] = React.useState<number | null>(firstAvailableMenuItem);

  React.useEffect(() => {
    if (selectElementValue === null || !menuItemList.includes(selectElementValue)) {
      setSelectElementValue(firstAvailableMenuItem);
    }
  }, [selectElementValue, menuItemList, firstAvailableMenuItem]);

  const safeSelectValue =
    selectElementValue !== null && menuItemList.includes(selectElementValue) ? selectElementValue : "";

  const basicNote = `Changing the active level of a SF is temporary; you still permanently own that SF level. For example, if
  you enter BN 1.3 while having SF 1.2 but with the active level set to 0, you will not get the bonuses from SF
  1.1 or SF 1.2, but you will still earn SF 1.3 when destroying the BN.`;
  const note = currentSourceFiles.has(10) ? (
    <>
      <Typography>Note:</Typography>
      <ul style={{ marginTop: 0 }}>
        <li>{basicNote}</li>
        <li>
          Changing the active level of SF 10 does not affect your current sleeves or the maximum number of sleeves.
        </li>
      </ul>
    </>
  ) : (
    <>
      <Typography>Note: {basicNote}</Typography>
      <br />
    </>
  );

  return (
    <>
      <Typography>Override active level of Source-File:</Typography>
      <br />
      <Typography component="div">{note}</Typography>
      <div>
        <Select
          disabled={menuItemList.length === 0}
          value={safeSelectValue}
          onChange={(event) => {
            setSelectElementValue(Number(event.target.value));
          }}
          sx={{ minWidth: "80px" }}
        >
          {menuItemList.map((sfNumber) => (
            <MenuItem key={sfNumber} value={sfNumber}>
              {formatSfLabel(sfNumber)}
            </MenuItem>
          ))}
        </Select>
        <Button
          disabled={menuItemList.length === 0}
          onClick={() => {
            if (safeSelectValue === "") {
              return;
            }
            const newSfOverrides = new JSONMap(sourceFileOverrides);
            newSfOverrides.set(safeSelectValue, getSfLevel(safeSelectValue));
            const nextMenuItemList = [...currentSourceFiles.keys()].filter((sfNumber) => !newSfOverrides.has(sfNumber));
            setSelectElementValue(nextMenuItemList[0] ?? null);
            callbacks.setSfOverrides(newSfOverrides);
          }}
          sx={{ marginLeft: "1rem" }}
        >
          Add
        </Button>
        <ButtonWithTooltip
          normalTooltip="Remove all overridden SF"
          disabledTooltip={sourceFileOverrides.size === 0 ? "No overridden SF" : ""}
          onClick={() => {
            callbacks.setSfOverrides(new JSONMap());
          }}
          buttonProps={{ sx: { marginLeft: "1rem" } }}
        >
          Remove all
        </ButtonWithTooltip>
      </div>
      <br />
      {sourceFileOverrides.size > 0 && (
        <>
          <table>
            <tbody>
              <tr>
                <td>
                  <Tooltip title="Set active level for all chosen SF">
                    <Typography minWidth="7rem">Set all SF</Typography>
                  </Tooltip>
                </td>
                <td>
                  {[0, 1, 2, 3].map((level) => (
                    <ButtonWithTooltip
                      key={level}
                      onClick={() => {
                        const newSfOverrides = new JSONMap(sourceFileOverrides);
                        for (const [sfNumber] of newSfOverrides) {
                          newSfOverrides.set(sfNumber, Math.min(level, getSfLevel(sfNumber)));
                        }
                        callbacks.setSfOverrides(newSfOverrides);
                      }}
                      buttonProps={{ sx: { marginRight: "0.5rem", minWidth: "40px" } }}
                    >
                      {level}
                    </ButtonWithTooltip>
                  ))}
                </td>
              </tr>
              {[...sourceFileOverrides.keys()].map((sfNumber) => (
                <SourceFileButtonRow
                  key={sfNumber}
                  sfNumber={sfNumber}
                  sfLevel={getSfLevel(sfNumber)}
                  sfActiveLevel={sourceFileOverrides.get(sfNumber) ?? 0}
                  callbacks={callbacks}
                ></SourceFileButtonRow>
              ))}
            </tbody>
          </table>
          {(() => {
            const ownedEntries = [...currentSourceFiles.entries()].filter(([, lvl]) => Number.isFinite(lvl) && lvl > 0);
            const allZero =
              ownedEntries.length > 0 && ownedEntries.every(([sf, lvl]) => (sourceFileOverrides.get(sf) ?? lvl) <= 0);
            return allZero ? (
              <Typography
                data-testid="adv-options-all-sf-zero-warning"
                variant="body2"
                sx={{ color: "warning.main", mt: 1 }}
              >
                Warning: Setting all owned Source-Files to active level 0 disables crafting b1t_flum3.exe until you earn
                or restore an active Source-File.
              </Typography>
            ) : null;
          })()}
          <br />
        </>
      )}
    </>
  );
}

function IntelligenceOverride({
  intelligenceOverride,
  callbacks,
}: {
  intelligenceOverride: BitNodeAdvancedOptionsProps["intelligenceOverride"];
  callbacks: BitNodeAdvancedOptionsProps["callbacks"];
}): React.ReactElement {
  const isEnabled = intelligenceOverride !== undefined;
  const [lastValueOfIntelligenceOverride, setLastValueOfIntelligenceOverride] = React.useState<number>(() =>
    Math.max(0, Math.floor(Player.skills.intelligence)),
  );
  const [draftValue, setDraftValue] = React.useState<string>(() =>
    intelligenceOverride !== undefined ? String(intelligenceOverride) : "",
  );

  React.useEffect(() => {
    setDraftValue(intelligenceOverride !== undefined ? String(intelligenceOverride) : "");
  }, [intelligenceOverride]);

  const commitDraft = (): void => {
    if (draftValue.trim() === "") {
      setDraftValue(String(intelligenceOverride ?? 0));
    }
  };

  return (
    <OptionSwitch
      disabled={Player.skills.intelligence <= 0}
      checked={isEnabled}
      onChange={(value) => {
        if (!value) {
          // If this option is disabled, save last value and reset data.
          if (
            intelligenceOverride !== undefined &&
            Number.isInteger(intelligenceOverride) &&
            intelligenceOverride >= 0
          ) {
            setLastValueOfIntelligenceOverride(intelligenceOverride);
          }
          callbacks.setIntelligenceOverride(undefined);
          return;
        }
        // If this option is enabled, restore last saved value (minimum 0).
        const restored =
          Number.isInteger(lastValueOfIntelligenceOverride) && lastValueOfIntelligenceOverride >= 0
            ? lastValueOfIntelligenceOverride
            : Math.max(0, Math.floor(Player.skills.intelligence));
        callbacks.setIntelligenceOverride(restored);
      }}
      text={
        <Typography component="div" display="flex" gap="1rem" alignItems="center">
          <Typography component="span" display="flex" alignItems="center">
            Override Intelligence:
          </Typography>
          <Box
            component="span"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            sx={{ display: "inline-flex" }}
          >
            <TextField
              sx={{ maxWidth: "5rem" }}
              disabled={!isEnabled}
              inputProps={{ min: 0 }}
              value={isEnabled ? draftValue : ""}
              onChange={(event) => {
                const raw = event.target.value;
                if (raw === "") {
                  setDraftValue("");
                  return;
                }
                if (!/^\d+$/.test(raw)) {
                  return;
                }
                const parsed = Number(raw);
                if (!Number.isSafeInteger(parsed) || parsed < 0) {
                  return;
                }
                setDraftValue(raw);
                callbacks.setIntelligenceOverride(parsed);
              }}
              onBlur={commitDraft}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  commitDraft();
                }
              }}
            />
          </Box>
        </Typography>
      }
      tooltip={
        <>
          <Typography component="div">
            Your intelligence and your Sleeves' intelligence will be temporarily set to this value if it is lower than
            their current values. For example:
            <ul>
              <li>
                If your intelligence is 1000 and you set this value to 500, your intelligence will be temporarily set to
                500.
              </li>
              <li>
                If a Sleeve's intelligence is 200 and you set this value to 500, that Sleeve's intelligence is still
                200.
              </li>
            </ul>
          </Typography>
          <Typography>
            Note that you still gain intelligence experience as normal.
            <br />
            For example, suppose you have 1e6 intelligence exp (intelligence skill = 242) and set the intelligence
            override to 100. At the start of the BitNode, your intelligence skill will be set to 100 (equivalent to
            ~11255.318 intelligence exp).
            <br />
            If you gain 500e3 intelligence exp during the BitNode, your intelligence skill will increase to 220 (total
            intelligence exp = 11255 + 500e3 = 511255). After performing bitflume, the exp gained during the BitNode is
            added to your original exp. Your intelligence skill will then become 255 (total intelligence exp = 1e6 +
            500e3 = 1.5e6).
          </Typography>
          <br />
          <Typography>
            The overridden intelligence will be shown in the character overview. You can hover your mouse over it to see
            the original value.
          </Typography>
        </>
      }
    />
  );
}

interface BitNodeAdvancedOptionsProps {
  targetBitNode: number;
  currentSourceFiles: Map<number, number>;
  sourceFileOverrides: JSONMap<number, number>;
  intelligenceOverride: number | undefined;
  bitNodeBooleanOptions: BitNodeBooleanOptions;
  callbacks: {
    setSfOverrides: (value: JSONMap<number, number>) => void;
    setSfActiveLevel: (sfNumber: number, sfLevel: number) => void;
    setIntelligenceOverride: (value: number | undefined) => void;
    setBooleanOption: (key: keyof BitNodeBooleanOptions, value: boolean) => void;
  };
}

export function BitNodeAdvancedOptions({
  targetBitNode,
  currentSourceFiles,
  sourceFileOverrides,
  intelligenceOverride,
  bitNodeBooleanOptions,
  callbacks,
}: BitNodeAdvancedOptionsProps): React.ReactElement {
  const [open, setOpen] = React.useState(false);
  const getSfLevel = React.useCallback(
    (sfNumber: number): number => {
      return currentSourceFiles.get(sfNumber) ?? 0;
    },
    [currentSourceFiles],
  );

  const showDisableGang = getSfLevel(2) > 0 || targetBitNode === 2 || bitNodeBooleanOptions.disableGang;
  const showDisableCorp = getSfLevel(3) > 0 || targetBitNode === 3 || bitNodeBooleanOptions.disableCorporation;
  const showDisableBladeburner =
    getSfLevel(6) > 0 ||
    getSfLevel(7) > 0 ||
    targetBitNode === 6 ||
    targetBitNode === 7 ||
    bitNodeBooleanOptions.disableBladeburner;
  const showDisableHacknetServer =
    getSfLevel(9) > 0 || targetBitNode === 9 || bitNodeBooleanOptions.disableHacknetServer;
  const showDisableSleeve =
    getSfLevel(10) > 0 || targetBitNode === 10 || bitNodeBooleanOptions.disableSleeveExpAndAugmentation;

  let activeOptionsCount = 0;
  for (const val of Object.values(bitNodeBooleanOptions)) {
    if (val) activeOptionsCount++;
  }
  if (intelligenceOverride !== undefined) {
    activeOptionsCount++;
  }
  for (const [sfNum, overriddenLvl] of sourceFileOverrides.entries()) {
    if (overriddenLvl < getSfLevel(sfNum)) {
      activeOptionsCount++;
    }
  }

  return (
    <Box component={Paper} sx={{ mt: 1, p: 1 }}>
      <ListItemButton
        disableGutters
        aria-expanded={open}
        onClick={() => setOpen((old) => !old)}
        sx={{ padding: "4px 8px" }}
      >
        <ListItemText
          primary={
            <Typography variant="h6">
              Advanced options
              {activeOptionsCount > 0 && (
                <Box component="span" sx={{ ml: 1, fontSize: "0.75em", color: "warning.main", fontWeight: 700 }}>
                  ({activeOptionsCount} active)
                </Box>
              )}
            </Typography>
          }
        />
        {open ? <ExpandLess color="primary" /> : <ExpandMore color="primary" />}
      </ListItemButton>
      <Collapse in={open}>
        <Box sx={{ padding: "0 1rem" }}>
          <Typography>
            These options enable unique gameplay that is intended for experienced players. If you are a new player, you
            can safely ignore these options and come back to try them later.
          </Typography>
          <br />
          <OptionSwitch
            checked={bitNodeBooleanOptions.restrictHomePCUpgrade}
            onChange={(value) => {
              callbacks.setBooleanOption("restrictHomePCUpgrade", value);
            }}
            text="Restrict max RAM and core of Home PC"
            tooltip="The home computer's maximum RAM and number of cores are lower than normal. Max RAM: 128GB. Max core: 1."
          />
          {showDisableGang && (
            <OptionSwitch
              checked={bitNodeBooleanOptions.disableGang}
              onChange={(value) => {
                callbacks.setBooleanOption("disableGang", value);
              }}
              text="Disable Gang"
              tooltip="Disable Gang, regardless of BitNode and SF level"
            />
          )}
          {showDisableCorp && (
            <OptionSwitch
              checked={bitNodeBooleanOptions.disableCorporation}
              onChange={(value) => {
                callbacks.setBooleanOption("disableCorporation", value);
              }}
              text="Disable Corporation"
              tooltip="Disable Corporation, regardless of BitNode and SF level"
            />
          )}
          {showDisableBladeburner && (
            <OptionSwitch
              checked={bitNodeBooleanOptions.disableBladeburner}
              onChange={(value) => {
                callbacks.setBooleanOption("disableBladeburner", value);
              }}
              text="Disable Bladeburner"
              tooltip="Disable Bladeburner, regardless of BitNode and SF level"
            />
          )}
          <OptionSwitch
            checked={bitNodeBooleanOptions.disable4SData}
            onChange={(value) => {
              callbacks.setBooleanOption("disable4SData", value);
            }}
            text="Disable 4S Market Data"
            tooltip="Disable 4S Market Data, regardless of BitNode and SF level"
          />
          {showDisableHacknetServer && (
            <OptionSwitch
              checked={bitNodeBooleanOptions.disableHacknetServer}
              onChange={(value) => {
                callbacks.setBooleanOption("disableHacknetServer", value);
              }}
              text="Disable Hacknet Server"
              tooltip="Disable Hacknet Server, regardless of BitNode and SF level. Hacknet Node is re-enabled in place of Hacknet Server."
            />
          )}
          {showDisableSleeve && (
            <OptionSwitch
              checked={bitNodeBooleanOptions.disableSleeveExpAndAugmentation}
              onChange={(value) => {
                callbacks.setBooleanOption("disableSleeveExpAndAugmentation", value);
              }}
              text="Disable Sleeves' experience and augmentation"
              tooltip="Sleeves cannot gain experience or install augmentations"
            />
          )}
          {Player.skills.intelligence > 0 && (
            <IntelligenceOverride intelligenceOverride={intelligenceOverride} callbacks={callbacks} />
          )}
          <br />
          <SourceFileOverrides
            currentSourceFiles={currentSourceFiles}
            sourceFileOverrides={sourceFileOverrides}
            callbacks={callbacks}
            getSfLevel={getSfLevel}
          ></SourceFileOverrides>
        </Box>
      </Collapse>
    </Box>
  );
}
