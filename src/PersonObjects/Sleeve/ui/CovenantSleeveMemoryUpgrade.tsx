/**
 * React component for a panel that lets you purchase upgrades for a Duplicate
 * Sleeve's Memory (through The Covenant)
 */
import React, { useEffect, useRef, useState } from "react";

import { Player } from "@player";
import { GameCycleEvents } from "../../../GameCycleEvents";
import { Sleeve } from "../Sleeve";

import { formatSleeveMemory } from "../../../ui/formatNumber";
import { useRerender } from "../../../ui/React/hooks";
import { Money } from "../../../ui/React/Money";

import Typography from "@mui/material/Typography";
import TextField from "@mui/material/TextField";
import Button from "@mui/material/Button";
import Box from "@mui/material/Box";
import Paper from "@mui/material/Paper";
import { canPurchaseMemoryUpgrade, purchaseSleeveMemoryUpgrade } from "../SleeveCovenantPurchases";
import { dialogBoxCreate } from "../../../ui/React/DialogBox";

interface IProps {
  index: number;
  openRef?: React.RefObject<boolean>;
  rerender: () => void;
  sleeve: Sleeve;
}

function buildMemoryUpgradeSignature(sleeve: Sleeve, amt: number): string {
  const cost = sleeve.getMemoryUpgradeCost(amt);
  const canBuy = canPurchaseMemoryUpgrade(sleeve, amt).success;
  const canAffordCost = !Number.isNaN(cost) && Player.canAfford(cost);
  return `${sleeve.memory}\0${amt}\0${cost}\0${canBuy ? "1" : "0"}\0${canAffordCost ? "1" : "0"}`;
}

export function CovenantSleeveMemoryUpgrade(props: IProps): React.ReactElement {
  const [amt, setAmt] = useState(1);
  const localRerender = useRerender();

  const upgradeCost = props.sleeve.getMemoryUpgradeCost(amt);
  const canBuyUpgrade = canPurchaseMemoryUpgrade(props.sleeve, amt).success;
  const canAffordCost = !Number.isNaN(upgradeCost) && Player.canAfford(upgradeCost);
  const sig = `${props.sleeve.memory}\0${amt}\0${upgradeCost}\0${canBuyUpgrade ? "1" : "0"}\0${
    canAffordCost ? "1" : "0"
  }`;
  const latestRef = useRef({ openRef: props.openRef, sleeve: props.sleeve, amt, sig });
  latestRef.current = { openRef: props.openRef, sleeve: props.sleeve, amt, sig };

  useEffect(() => {
    return GameCycleEvents.subscribe(() => {
      const latest = latestRef.current;
      // Modal freezes exiting children during its Fade transition; skip ticks immediately once closed.
      if (latest.openRef && !latest.openRef.current) return;
      const nextSig = buildMemoryUpgradeSignature(latest.sleeve, latest.amt);
      if (nextSig !== latest.sig) {
        latest.sig = nextSig;
        localRerender();
      }
    });
  }, [localRerender]);

  function changePurchaseAmount(e: React.ChangeEvent<HTMLInputElement>): void {
    let n = parseInt(e.target.value);

    if (!Number.isInteger(n)) {
      n = 1;
    }
    const maxAmount = 100 - props.sleeve.memory;
    if (n > maxAmount) {
      n = maxAmount;
    }
    if (n < 1) {
      n = 1;
    }

    setAmt(n);
  }

  function purchaseMemory(): void {
    const result = purchaseSleeveMemoryUpgrade(props.sleeve, amt);
    if (!result.success) {
      dialogBoxCreate(result.message);
      return;
    }
    props.rerender();
  }

  return (
    <Paper sx={{ my: 1, p: 1 }}>
      <Typography variant="h6" color="primary">
        Upgrade Memory of Sleeve {props.index}
      </Typography>
      <Typography>
        Purchase a memory upgrade for your sleeve. Note that a sleeve's max memory is 100 (current:{" "}
        {formatSleeveMemory(props.sleeve.memory)})
      </Typography>

      <Box display="flex" flexDirection="row" alignItems="center">
        <Typography>Amount of memory to purchase (must be an integer):&nbsp;</Typography>
        <TextField onChange={changePurchaseAmount} type={"number"} value={amt} />
      </Box>
      <br />
      <Button disabled={!canBuyUpgrade} onClick={purchaseMemory}>
        Purchase {amt} memory&nbsp;-&nbsp;
        <Money money={upgradeCost} forPurchase={true} />
      </Button>
    </Paper>
  );
}
