import { Paper, Typography } from "@mui/material";
import React from "react";
import type { Infiltration } from "../Infiltration";
import type { BribeModel } from "../model/BribeModel";
import { AugmentationName } from "@enums";
import { Player } from "@player";
import { Settings } from "../../Settings/Settings";
import { downArrowSymbol, upArrowSymbol } from "../utils";

interface IProps {
  state: Infiltration;
  stage: BribeModel;
}

export function BribeGame({ stage }: IProps): React.ReactElement {
  const currentChoice = stage.choices[stage.index];
  const defaultColor = Settings.theme.primary;
  const disabledColor = Settings.theme.disabled;
  let upColor = defaultColor;
  let downColor = defaultColor;
  let choiceColor = defaultColor;
  const hasAugment = Player.hasAugmentation(AugmentationName.BeautyOfAphrodite, true);

  if (hasAugment && stage.choices.length > 0) {
    const n = stage.choices.length;
    const upIndex = (stage.index + 1) % n;
    const upDistance = (stage.correctIndex - upIndex + n) % n;

    const downIndex = (stage.index - 1 + n) % n;
    const downDistance = (downIndex - stage.correctIndex + n) % n;

    const onCorrectIndex = stage.correctIndex === stage.index;

    upColor = upDistance <= downDistance && !onCorrectIndex ? upColor : disabledColor;
    downColor = upDistance >= downDistance && !onCorrectIndex ? downColor : disabledColor;
    choiceColor = onCorrectIndex ? defaultColor : disabledColor;
  }

  return (
    <>
      <Paper sx={{ display: "grid", justifyItems: "center" }}>
        <Typography variant="h4">Say something nice about the guard</Typography>
        <Typography variant="h5" color={upColor}>
          {upArrowSymbol}
        </Typography>
        <Typography variant="h5" color={choiceColor}>
          {currentChoice}
        </Typography>
        <Typography variant="h5" color={downColor}>
          {downArrowSymbol}
        </Typography>
      </Paper>
    </>
  );
}
