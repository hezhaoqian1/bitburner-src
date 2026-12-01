/**
 * React component for general information about the faction. This includes the
 * factions "motto", reputation, favor, and gameplay instructions
 */
import React from "react";

import { Faction } from "../Faction";
import { FactionInfo } from "../FactionInfo";
import { addRepToFavor } from "../formulas/favor";
import { Player } from "@player";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { formatFavor } from "../../ui/formatNumber";
import { useCycleRerender } from "../../ui/React/hooks";
import { ReputationInfo } from "../../ui/React/ReputationInfo";
import { FavorInfo } from "../../ui/React/FavorInfo";
import Tooltip from "@mui/material/Tooltip";
import InfoIcon from "@mui/icons-material/Info";
import Grade from "@mui/icons-material/Grade";

interface IProps {
  faction: Faction;
  factionInfo: FactionInfo;
}

export function Info(props: IProps): React.ReactElement {
  useCycleRerender();

  const safeFavor = Number.isFinite(props.faction.favor) && props.faction.favor > 0 ? props.faction.favor : 0;
  const safeRep =
    (Number.isFinite(props.faction.playerReputation) || props.faction.playerReputation === Number.POSITIVE_INFINITY) &&
    props.faction.playerReputation > 0
      ? props.faction.playerReputation
      : 0;
  const projectedFavor = addRepToFavor(safeFavor, safeRep);
  const favorGain = Number.isFinite(projectedFavor) ? Math.max(0, projectedFavor - safeFavor) : 0;
  const hasProjectedGain = Number.isFinite(projectedFavor) && favorGain > 1e-6;
  const showRepGainBonus = safeFavor > 0 && props.factionInfo.offersWork() && !Player.hasGangWith(props.faction.name);

  return (
    <>
      <Typography sx={{ whiteSpace: "pre-wrap" }}>{props.factionInfo.infoText}</Typography>
      {props.factionInfo.enemies.length > 0 && (
        <Typography component="div">
          <br />
          This faction is enemies with: {props.factionInfo.enemies.join(", ")}.
        </Typography>
      )}
      <Typography>-------------------------</Typography>
      <ReputationInfo favor={props.faction.favor} playerReputation={props.faction.playerReputation} />
      <Typography>-------------------------</Typography>
      <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", columnGap: 1.5, rowGap: 0.5 }}>
        <FavorInfo favor={props.faction.favor} />
        {(showRepGainBonus || hasProjectedGain) && (
          <Typography variant="body2" color="secondary">
            {showRepGainBonus && `+${formatFavor(safeFavor)}% rep gain`}
            {showRepGainBonus && hasProjectedGain && " · "}
            {hasProjectedGain && `-> ${formatFavor(projectedFavor)} after install (+${formatFavor(favorGain)})`}
          </Typography>
        )}
      </Box>
      <Typography>-------------------------</Typography>
      <Typography variant="h5" style={{ display: "flex", alignItems: "center" }}>
        <Grade style={{ fontSize: "1.1em", marginRight: "10px" }} />
        Special Campaign
        <Tooltip
          title={
            <>
              Some factions are developing special campaigns for researching breakthrough technology or executing
              initiatives. Some campaigns may be complete, while others remain unfinished. Explore them now, and return
              later if a campaign is not yet complete to see what unfolds.
            </>
          }
        >
          <InfoIcon sx={{ fontSize: "0.8em", marginLeft: "10px" }} />
        </Tooltip>
      </Typography>
      {props.factionInfo.campaign ? props.factionInfo.campaign() : <Typography>None</Typography>}
      <Typography>-------------------------</Typography>
    </>
  );
}
