import React from "react";
import { ActiveFragment } from "../ActiveFragment";
import { StaneksGift } from "../StaneksGift";
import { FragmentTypeEnum, Effect } from "../FragmentType";
import {
  getAdjacentBoostersForFragment,
  getBoostedStatFragmentsForBooster,
  isStatFragmentCharged,
} from "../stanekGuidance";
import {
  formatMultiplier,
  formatPercent,
  formatStaneksGiftCharge,
  formatStaneksGiftPower,
} from "../../ui/formatNumber";

import Box from "@mui/material/Box";
import Paper from "@mui/material/Paper";
import Typography from "@mui/material/Typography";

interface IProps {
  gift: StaneksGift;
  fragment: ActiveFragment | undefined;
  x: number;
  y: number;
}

export function FragmentInspector(props: IProps): React.ReactElement {
  if (props.fragment === undefined) {
    return (
      <Paper sx={{ flexGrow: 1, p: 1.5, minWidth: 240 }}>
        <Typography>
          [X, Y] {props.x}, {props.y}
          <br />
          <br />
          ID: N/A
          <br />
          Effect: N/A
          <br />
          Base Power: N/A
          <br />
          Charge: N/A
          <br />
          Highest Charge: N/A
          <br />
          root [X, Y] N/A
        </Typography>
        <Typography variant="body2" color="secondary" sx={{ mt: 1 }}>
          Empty cell — click any placed fragment on the grid to inspect its power, boost, and root coordinates.
        </Typography>
      </Paper>
    );
  }
  const f = props.fragment.fragment();
  const isBooster = f.type === FragmentTypeEnum.Booster;

  const rawTotalCharge = props.fragment.highestCharge * props.fragment.numCharge;
  const safeTotalCharge = Number.isFinite(rawTotalCharge) && rawTotalCharge >= 0 ? rawTotalCharge : 0;
  const safeHighestCharge =
    Number.isFinite(props.fragment.highestCharge) && props.fragment.highestCharge >= 0
      ? props.fragment.highestCharge
      : 0;

  let charge = formatStaneksGiftCharge(safeTotalCharge);
  let highestCharge = formatStaneksGiftCharge(safeHighestCharge);
  let effect = "N/A";

  // Boosters cannot be charged.
  if (isBooster) {
    charge = "N/A";
    highestCharge = "N/A";
    effect = `${f.power}x adjacent fragment power`;
  } else {
    const rawEffectAmt = props.gift.effect(props.fragment);
    const safeEffectAmt = Number.isFinite(rawEffectAmt) && rawEffectAmt > 0 ? rawEffectAmt : 1;
    if (Effect(f.type).includes("+x%")) {
      effect = Effect(f.type).replace(/-*x%/, formatPercent(safeEffectAmt - 1));
    } else if (Effect(f.type).includes("-x%")) {
      const perc = formatPercent(1 - 1 / safeEffectAmt);
      effect = Effect(f.type).replace(/-x%/, perc);
    }
  }

  const boostInfo = isBooster ? null : getAdjacentBoostersForFragment(props.gift, props.fragment);
  const boostedStats = isBooster ? getBoostedStatFragmentsForBooster(props.gift, props.fragment) : null;
  const charged = !isBooster && isStatFragmentCharged(props.fragment);

  return (
    <Paper sx={{ flexGrow: 1, p: 1.5, minWidth: 240 }}>
      <Typography>
        [X, Y] {props.x}, {props.y}
        <br />
        <br />
        ID: {props.fragment.id}
        <br />
        Effect: {effect}
        <br />
        Base Power: {formatStaneksGiftPower(f.power)}
        <br />
        Charge: {charge}
        <br />
        Highest Charge: {highestCharge}
        <br />
        root [X, Y] {props.fragment.x}, {props.fragment.y}
      </Typography>

      {isBooster && boostedStats !== null ? (
        <Box sx={{ mt: 1 }}>
          <Typography
            variant="body2"
            sx={{ color: boostedStats.length > 0 ? "success.main" : "warning.main", fontWeight: 600 }}
          >
            Boosting: {boostedStats.length} stat fragment{boostedStats.length === 1 ? "" : "s"}
            {boostedStats.length === 0 ? " — Not touching any Stat Fragment orthogonally" : ""}
          </Typography>
          <Typography variant="body2" color="secondary" sx={{ mt: 0.5 }}>
            Boosters cannot be charged.
          </Typography>
        </Box>
      ) : (
        boostInfo !== null && (
          <Box sx={{ mt: 1 }}>
            <Typography
              variant="body2"
              color={boostInfo.boosters.length > 0 ? undefined : "secondary"}
              sx={boostInfo.boosters.length > 0 ? { color: "success.main", fontWeight: 600 } : undefined}
            >
              Adjacent Boosters: {boostInfo.boosters.length} (×{formatMultiplier(boostInfo.boostMultiplier)})
            </Typography>
            {!charged && (
              <Typography variant="body2" sx={{ color: "warning.main", mt: 0.5, fontWeight: 600 }}>
                Uncharged (+0% bonus)
              </Typography>
            )}
            <Typography variant="body2" color="secondary" sx={{ mt: 0.5, fontFamily: "monospace" }}>
              ns.stanek.chargeFragment({props.fragment.x}, {props.fragment.y})
            </Typography>
          </Box>
        )
      )}
    </Paper>
  );
}
