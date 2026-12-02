import type { Bladeburner } from "../Bladeburner";
import type { Action } from "../Types";

import React from "react";

import { Player } from "@player";
import { formatPercent } from "../../ui/formatNumber";
import { StealthIcon } from "./StealthIcon";
import { KillIcon } from "./KillIcon";
import InfoIcon from "@mui/icons-material/Info";
import { Tooltip, Typography } from "@mui/material";

interface SuccessChanceProps {
  bladeburner: Bladeburner;
  action: Action;
}

export function SuccessChance({ bladeburner, action }: SuccessChanceProps): React.ReactElement {
  const [minChance, maxChance] = action.getSuccessRange(bladeburner, Player);
  const isUncertainRange = minChance !== maxChance;

  const chance = formatPercent(minChance, 1) + (isUncertainRange ? ` ~ ${formatPercent(maxChance, 1)}` : "");
  const uncertainNote =
    "Range reflects estimated Synthoid population uncertainty — run Field Analysis (General) to narrow it.";
  const tooltipTitle =
    action.successScaling && isUncertainRange ? (
      <Typography component="div">
        <Typography>{action.successScaling}</Typography>
        <Typography variant="body2" sx={{ mt: 0.75 }}>
          {uncertainNote}
        </Typography>
      </Typography>
    ) : action.successScaling ? (
      <Typography>{action.successScaling}</Typography>
    ) : isUncertainRange ? (
      <Typography variant="body2">{uncertainNote}</Typography>
    ) : (
      ""
    );

  return (
    <>
      <Tooltip title={tooltipTitle}>
        <Typography component="span" sx={{ marginRight: "15px" }}>
          Estimated success chance: {chance}
          {(action.successScaling || isUncertainRange) && <InfoIcon sx={{ fontSize: "1.1em", marginLeft: "10px" }} />}
        </Typography>
      </Tooltip>
      {action.isStealth ? <StealthIcon /> : <></>}
      {action.isKill ? <KillIcon /> : <></>}
    </>
  );
}
