import React from "react";

import { Player } from "@player";
import { type BitNodeBooleanOptions } from "@nsdefs";
import { enterBitNode } from "../../RedPill";
import { BitNodes, getBitNodeMultipliers } from "../BitNode";
import { Modal } from "../../ui/React/Modal";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import { BitNodeMultiplierDescription } from "./BitnodeMultipliersDescription";
import { BitNodeAdvancedOptions } from "./BitNodeAdvancedOptions";
import { JSONMap } from "../../Types/Jsonable";
import { getBitNodeLevel } from "../BitNodeUtils";
import {
  formatSourceFileMaxLevel,
  getBitNodeGuidance,
  getBitNodeTierColor,
  getEffectiveSourceFileLevel,
  getNotableBitNodeHighlights,
  getPendingSourceFileReward,
  getStartingHomeRamGb,
  getTotalOwnedSourceFileLevels,
} from "../bitnodeGuidance";

interface IProps {
  open: boolean;
  onClose: () => void;
  n: number;
  level: number;
  destroyedBitNode: number;
  flume: boolean;
}

export function PortalModal(props: IProps): React.ReactElement {
  const [sourceFileOverrides, setSourceFileOverrides] = React.useState<JSONMap<number, number>>(new JSONMap());
  const [intelligenceOverride, setIntelligenceOverride] = React.useState<number | undefined>();
  const [bitNodeBooleanOptions, setBitNodeBooleanOptions] = React.useState<BitNodeBooleanOptions>({
    restrictHomePCUpgrade: false,
    disableGang: false,
    disableCorporation: false,
    disableBladeburner: false,
    disable4SData: false,
    disableHacknetServer: false,
    disableSleeveExpAndAugmentation: false,
  });

  const bitNodeKey = "BitNode" + props.n;
  const bitNode = BitNodes[bitNodeKey];
  if (bitNode == null) throw new Error(`Could not find BitNode object for number: ${props.n}`);
  const maxSourceFileLevel = formatSourceFileMaxLevel(props.n);
  const newLevel = getBitNodeLevel(props.n, props.level);

  let currentSourceFiles = new Map(Player.sourceFiles);
  if (!props.flume) {
    const currentSourceFileLevel = Player.sourceFileLvl(props.destroyedBitNode);
    if (currentSourceFileLevel < 3 || props.destroyedBitNode === 12) {
      currentSourceFiles.set(props.destroyedBitNode, currentSourceFileLevel + 1);
    }
  }
  currentSourceFiles = new Map([...currentSourceFiles].sort((a, b) => a[0] - b[0]));

  const baseTargetSfLvl = Number.isFinite(props.level) && props.level > 0 ? Math.floor(props.level) : 0;
  // Matches `initBitNodeMultipliers()` (`Player.activeSourceFileLvl(bn) + 1`), keeping BN12 multiplier previews
  // accurate when SF-12's active level is overridden in Advanced Options.
  const effectiveTargetSfLvl = sourceFileOverrides.has(props.n)
    ? getEffectiveSourceFileLevel(props.n, currentSourceFiles, sourceFileOverrides)
    : baseTargetSfLvl;
  const multiplierPreviewLevel = effectiveTargetSfLvl + 1;
  const isOverriddenBn12 = props.n === 12 && sourceFileOverrides.has(12) && effectiveTargetSfLvl !== baseTargetSfLvl;

  const guidance = getBitNodeGuidance(props.n);
  const previewMults = getBitNodeMultipliers(props.n, multiplierPreviewLevel);
  const notableHighlights = getNotableBitNodeHighlights(props.n, previewMults, 4);
  const isTargetMaxed = props.n !== 12 && baseTargetSfLvl >= 3;
  const startingHomeRamGb = getStartingHomeRamGb(currentSourceFiles, sourceFileOverrides);
  const pendingReward = getPendingSourceFileReward(
    props.destroyedBitNode,
    Player.sourceFileLvl(props.destroyedBitNode),
    props.flume,
  );
  const hasOwnedSourceFiles = getTotalOwnedSourceFileLevels(Player.sourceFiles) > 0;
  const hasOtherOwnedSourceFiles = Array.from(Player.sourceFiles.entries()).some(
    ([sf, lvl]) => sf !== pendingReward.sfNumber && Number.isFinite(lvl) && lvl > 0,
  );
  const hasIntelligence = Number.isFinite(Player.skills.intelligence) && Player.skills.intelligence > 0;

  const callbacks = {
    setSfOverrides: (value: JSONMap<number, number>) => {
      setSourceFileOverrides(value);
    },
    setSfActiveLevel: (sfNumber: number, sfLevel: number) => {
      setSourceFileOverrides((old) => {
        const newValue = new JSONMap(old);
        newValue.set(sfNumber, sfLevel);
        return newValue;
      });
    },
    setIntelligenceOverride: (value: number | undefined) => {
      setIntelligenceOverride(value);
    },
    setBooleanOption: (key: keyof BitNodeBooleanOptions, value: boolean) => {
      if (!(key in bitNodeBooleanOptions)) {
        throw new Error(`Invalid key of booleanOptions: ${key}`);
      }
      setBitNodeBooleanOptions((old) => {
        return {
          ...old,
          [key]: value,
        };
      });
    },
  };

  function onClose() {
    setSourceFileOverrides(new JSONMap());
    setIntelligenceOverride(undefined);
    setBitNodeBooleanOptions({
      restrictHomePCUpgrade: false,
      disableGang: false,
      disableCorporation: false,
      disableBladeburner: false,
      disable4SData: false,
      disableHacknetServer: false,
      disableSleeveExpAndAugmentation: false,
    });
    props.onClose();
  }

  return (
    <Modal open={props.open} onClose={onClose}>
      <Typography variant="h4">
        BitNode-{props.n}: {bitNode.name}
      </Typography>
      <Typography variant="h5">{bitNode.tagline}</Typography>
      <Typography sx={{ mt: 0.75, mb: 1 }}>
        Source-File Level: {props.level} / {maxSourceFileLevel}
      </Typography>
      {(guidance !== null || notableHighlights.length > 0 || isTargetMaxed) && (
        <Box
          data-testid="portal-modal-guidance"
          sx={{
            pl: 1.5,
            py: 0.5,
            mb: 1.5,
            borderLeft: "2px solid",
            borderColor: guidance ? getBitNodeTierColor(guidance.tier) : "secondary.main",
          }}
        >
          {guidance && (
            <Typography variant="body2" sx={{ mb: notableHighlights.length > 0 || isTargetMaxed ? 0.25 : 0 }}>
              <Box component="span" sx={{ color: getBitNodeTierColor(guidance.tier), fontWeight: 700 }}>
                {guidance.tier}
              </Box>
              {" · "}
              <Box component="span" sx={{ color: "secondary.main" }}>
                {guidance.shortUnlock}
              </Box>
            </Typography>
          )}
          {notableHighlights.length > 0 && (
            <Typography variant="body2" color="secondary">
              Key modifiers{isOverriddenBn12 ? ` (BN12.${multiplierPreviewLevel} override)` : ""}:{" "}
              {notableHighlights.join(" · ")}
            </Typography>
          )}
          {isTargetMaxed && (
            <Typography variant="body2" sx={{ color: "warning.main", mt: 0.25 }}>
              Source-File {props.n} is already at max level (3/3) — clearing again grants no extra SF level.
            </Typography>
          )}
        </Box>
      )}
      <Typography component="div">{bitNode.info}</Typography>
      <BitNodeMultiplierDescription n={props.n} level={multiplierPreviewLevel} hideMultsIfCannotAccessFeature={false} />
      <BitNodeAdvancedOptions
        targetBitNode={props.n}
        currentSourceFiles={currentSourceFiles}
        sourceFileOverrides={sourceFileOverrides}
        intelligenceOverride={intelligenceOverride}
        bitNodeBooleanOptions={bitNodeBooleanOptions}
        callbacks={callbacks}
      ></BitNodeAdvancedOptions>
      <Box
        data-testid="portal-modal-guidance"
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" },
          gap: 1.5,
          mt: 1.5,
        }}
      >
        <Box sx={{ pl: 1.5, borderLeft: "2px solid", borderColor: "success.main" }}>
          <Typography variant="body2" sx={{ color: "success.main", fontWeight: 700, mb: 0.25 }}>
            You will keep (permanent):
          </Typography>
          <Typography variant="body2">
            -{" "}
            {pendingReward.status === "awarded" ? (
              <>
                Source-File {pendingReward.sfNumber}.{pendingReward.newLevel} (
                {pendingReward.upgraded ? "upgraded" : "awarded"} on entry)
                {hasOtherOwnedSourceFiles ? " & other owned Source-Files" : ""}
              </>
            ) : pendingReward.status === "maxed" ? (
              <>All owned Source-Files (SF-{pendingReward.sfNumber} maxed at 3/3)</>
            ) : (
              <>
                {hasOwnedSourceFiles ? "All owned Source-Files" : "No Source-Files owned yet"} (no Source-File awarded
                for BitNode-{pendingReward.sfNumber})
              </>
            )}
          </Typography>
          <Typography variant="body2">- All scripts on &apos;home&apos;</Typography>
          {hasIntelligence && <Typography variant="body2">- Intelligence level and experience</Typography>}
        </Box>
        <Box sx={{ pl: 1.5, borderLeft: "2px solid", borderColor: "secondary.main" }}>
          <Typography variant="body2" color="secondary" sx={{ fontWeight: 700, mb: 0.25 }}>
            Resets on entering BitNode-{props.n}:
          </Typography>
          <Typography variant="body2" color="secondary">
            - Installed Augmentations &amp; Faction Favor
          </Typography>
          <Typography variant="body2" color="secondary">
            - Money{props.n === 8 ? " (starts at $250m in BN8)" : ""}, stocks, skills, servers &amp; programs (besides
            NUKE.exe)
          </Typography>
          <Typography variant="body2" color="secondary">
            - &apos;home&apos; RAM -&gt; {startingHomeRamGb}GB (1 core)
          </Typography>
        </Box>
      </Box>
      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, mt: 2 }}>
        <Button
          aria-label={`enter-bitnode-${bitNode.number.toString()}`}
          onClick={() => {
            const bitNodeOptions = {
              sourceFileOverrides,
              intelligenceOverride,
              ...bitNodeBooleanOptions,
            };
            enterBitNode(props.flume, props.destroyedBitNode, props.n, bitNodeOptions);
            props.onClose();
          }}
        >
          Enter BN{props.n}.{newLevel}
        </Button>
        <Button color="secondary" onClick={onClose}>
          Cancel
        </Button>
      </Box>
    </Modal>
  );
}
