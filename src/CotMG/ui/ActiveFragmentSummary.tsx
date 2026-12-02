import React from "react";
import { ActiveFragment } from "../ActiveFragment";
import { StaneksGift } from "../StaneksGift";
import { FragmentTypeEnum, Effect } from "../FragmentType";
import { getAdjacentBoostersForFragment, isStatFragmentCharged } from "../stanekGuidance";
import { formatMultiplier, formatPercent } from "../../ui/formatNumber";

import Box from "@mui/material/Box";
import Paper from "@mui/material/Paper";
import Typography from "@mui/material/Typography";
import Table from "@mui/material/Table";
import { TableBody, TableCell, TableRow } from "@mui/material";
import type { FragmentType } from "@nsdefs";

interface IProps {
  gift: StaneksGift;
}

interface SummaryEntry {
  coordinate: { x: number; y: number }[];
  effect: number;
  type: FragmentType;
  chargedCount: number;
  totalCount: number;
  boosterCount: number;
  minBoostMultiplier: number;
  maxBoostMultiplier: number;
}

function formatEffect(effect: number, type: FragmentType): string {
  const safeEffect = Number.isFinite(effect) && effect > 0 ? effect : 1;
  if (Effect(type).includes("+x%")) {
    return Effect(type).replace(/-*x%/, formatPercent(safeEffect - 1));
  } else if (Effect(type).includes("-x%")) {
    const perc = formatPercent(1 - 1 / safeEffect);
    return Effect(type).replace(/-x%/, perc);
  } else {
    return Effect(type);
  }
}

export function ActiveFragmentSummary(props: IProps): React.ReactElement {
  const summary: SummaryEntry[] = [];
  // Iterate through Active Fragment
  props.gift.fragments.forEach((fragment: ActiveFragment) => {
    const f = fragment.fragment();
    // Discard Booster.
    if (f.type === FragmentTypeEnum.Booster) {
      return;
    }
    const rawEffect = props.gift.effect(fragment);
    const safeEffect = Number.isFinite(rawEffect) && rawEffect > 0 ? rawEffect : 1;
    const charged = isStatFragmentCharged(fragment);
    const boostInfo = getAdjacentBoostersForFragment(props.gift, fragment);

    // Check for an existing entry in summary for this fragment's type
    const entry = summary.find((e) => {
      return e.type === f.type;
    });
    if (entry) {
      // If there's one, update the existing entry
      entry.effect *= safeEffect;
      entry.coordinate.push({ x: fragment.x, y: fragment.y });
      entry.totalCount++;
      if (charged) entry.chargedCount++;
      entry.boosterCount += boostInfo.boosters.length;
      if (boostInfo.boostMultiplier < entry.minBoostMultiplier) {
        entry.minBoostMultiplier = boostInfo.boostMultiplier;
      }
      if (boostInfo.boostMultiplier > entry.maxBoostMultiplier) {
        entry.maxBoostMultiplier = boostInfo.boostMultiplier;
      }
    } else {
      // If there's none, create a new entry
      summary.push({
        coordinate: [{ x: fragment.x, y: fragment.y }],
        effect: safeEffect,
        type: f.type,
        chargedCount: charged ? 1 : 0,
        totalCount: 1,
        boosterCount: boostInfo.boosters.length,
        minBoostMultiplier: boostInfo.boostMultiplier,
        maxBoostMultiplier: boostInfo.boostMultiplier,
      });
    }
  });

  return (
    <Paper sx={{ mb: 1, p: 1.5 }}>
      <Typography variant="h5">Summary of active fragments:</Typography>
      {summary.length === 0 ? (
        <Typography variant="body2" color="secondary" sx={{ mt: 0.75 }}>
          No stat fragments placed yet. Select a Stat Fragment above, rotate with Q/E, place it on the grid, and charge
          it with ns.stanek.chargeFragment(x, y).
        </Typography>
      ) : (
        <Table sx={{ display: "table", width: "100%", mt: 0.5 }}>
          <TableBody>
            <TableRow>
              <TableCell sx={{ borderBottom: "none", p: 0, m: 0, pr: 1.5 }}>
                <Typography>Coordinate</Typography>
              </TableCell>

              <TableCell sx={{ borderBottom: "none", p: 0, m: 0, pr: 1.5 }}>
                <Typography>Effect</Typography>
              </TableCell>

              <TableCell sx={{ borderBottom: "none", p: 0, m: 0 }}>
                <Typography>Status</Typography>
              </TableCell>
            </TableRow>
            {summary.map((entry) => {
              const allCharged = entry.chargedCount === entry.totalCount;
              const noneCharged = entry.chargedCount === 0;
              return (
                <TableRow key={entry.type}>
                  <TableCell sx={{ borderBottom: "none", p: 0, m: 0, pr: 1.5 }}>
                    <Typography>{entry.coordinate.map((coord) => `[${coord.x},${coord.y}]`).join(", ")}</Typography>
                  </TableCell>

                  <TableCell sx={{ borderBottom: "none", p: 0, m: 0, pr: 1.5 }}>
                    <Typography>{formatEffect(entry.effect, entry.type)}</Typography>
                  </TableCell>

                  <TableCell sx={{ borderBottom: "none", p: 0, m: 0 }}>
                    <Typography variant="body2">
                      <Box
                        component="span"
                        sx={{ color: allCharged ? "success.main" : "warning.main", fontWeight: 600 }}
                      >
                        {noneCharged
                          ? "Uncharged (+0%)"
                          : allCharged
                          ? "Charged"
                          : `Partially charged (${entry.chargedCount}/${entry.totalCount})`}
                      </Box>
                      {entry.boosterCount > 0 && (
                        <Box component="span" sx={{ color: "info.main", ml: 1 }}>
                          {Math.abs(entry.minBoostMultiplier - entry.maxBoostMultiplier) > 1e-9 ? "up to " : ""}×
                          {formatMultiplier(entry.maxBoostMultiplier)} boosted
                        </Box>
                      )}
                    </Typography>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
    </Paper>
  );
}
