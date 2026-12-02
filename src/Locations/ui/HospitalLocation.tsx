/**
 * React Subcomponent for displaying a location's UI, when that location is a hospital
 *
 * This subcomponent renders all of the buttons for hospital options
 */
import * as React from "react";
import { Box, Button, Tooltip, Typography } from "@mui/material";

import { CONSTANTS } from "../../Constants";
import { Player } from "@player";
import { getHospitalizationCost } from "../../Hospital/Hospital";

import { formatMoney } from "../../ui/formatNumber";
import { Money } from "../../ui/React/Money";

import { dialogBoxCreate } from "../../ui/React/DialogBox";
import { useCycleRerender } from "../../ui/React/hooks";

export function HospitalLocation(): React.ReactElement {
  const rerender = useCycleRerender();

  const maxHp = Number.isFinite(Player.hp.max) && Player.hp.max > 0 ? Player.hp.max : 0;
  const rawCurrentHp = Number.isFinite(Player.hp.current) ? Player.hp.current : 0;
  const displayHp = Math.max(0, Math.min(maxHp, rawCurrentHp));
  const isFullHp = rawCurrentHp >= maxHp;
  const missingHp = Math.max(0, maxHp - displayHp);
  const rawCost =
    !Number.isFinite(Player.money) || Player.money < 0
      ? 0
      : Math.min(Player.money * 0.1, missingHp * CONSTANTS.HospitalCostPerHp);
  const displayCost = isFullHp || !Number.isFinite(rawCost) || rawCost < 0 ? 0 : rawCost;

  function getHealed(e: React.MouseEvent<HTMLElement>): void {
    if (!e.isTrusted) {
      return;
    }

    if (Player.hp.current < 0) {
      Player.hp.current = 0;
    }
    if (Player.hp.current >= Player.hp.max) {
      return;
    }

    const cost = getHospitalizationCost();
    Player.loseMoney(cost, "hospitalization");
    Player.hp.current = Player.hp.max;

    // This just forces a re-render to update the cost
    rerender();

    dialogBoxCreate(
      <>
        You were healed to full health! The hospital billed you for <Money money={cost} />
      </>,
    );
  }

  return (
    <Box sx={{ pr: { md: "200px" }, mt: 1 }}>
      <Typography variant="body1" sx={{ color: isFullHp ? "success.main" : "warning.main", mb: 0.5 }}>
        Current HP: {displayHp} / {maxHp}
      </Typography>
      <Typography variant="body2" color="secondary" sx={{ mb: 1.25, maxWidth: "70ch" }}>
        Treatment costs {formatMoney(CONSTANTS.HospitalCostPerHp)} per missing HP, capped at 10% of your money (free if
        you are in debt).
      </Typography>
      <Tooltip title={isFullHp ? <Typography variant="body2">Already at full health</Typography> : ""}>
        <span>
          <Button onClick={getHealed} disabled={isFullHp}>
            <Box component="span">
              {isFullHp ? (
                "Already at full health"
              ) : displayCost === 0 ? (
                "Get treatment for wounds - Free"
              ) : (
                <>
                  Get treatment for wounds - <Money money={displayCost} forPurchase={true} />
                </>
              )}
            </Box>
          </Button>
        </span>
      </Tooltip>
    </Box>
  );
}
