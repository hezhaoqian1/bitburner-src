import React, { useEffect } from "react";

import { hasHacknetServers, hasMaxNumberHacknetServers } from "../HacknetHelpers";
import { HacknetServerConstants } from "../data/Constants";
import { calculateMoneyGainRate } from "../formulas/HacknetNodes";
import { calculateHashGainRate } from "../formulas/HacknetServers";
import { ITutorial, iTutorialSteps } from "../../InteractiveTutorial";
import { ITutorialEvents } from "../../ui/InteractiveTutorial/ITutorialEvents";
import { useRerender } from "../../ui/React/hooks";
import { Player } from "@player";
import { Money } from "../../ui/React/Money";
import { formatMoney, formatNumber } from "../../ui/formatNumber";
import { convertTimeMsToTimeElapsedString } from "../../utils/StringHelperFunctions";

import Button from "@mui/material/Button";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";

const MAX_DISPLAY_PAYBACK_MS = 1e15;

interface IProps {
  multiplier: number | string;
  onClick: () => void;
  cost: number;
}

/** React Component for the button that is used to purchase new Hacknet Nodes */
export function PurchaseButton(props: IProps): React.ReactElement {
  const rerender = useRerender();
  useEffect(() => {
    return ITutorialEvents.subscribe(rerender);
  }, [rerender]);

  const hasServers = hasHacknetServers();
  const safeCost = Number.isFinite(props.cost) && props.cost >= 0 ? props.cost : Infinity;
  const isAtServerLimit = hasServers && hasMaxNumberHacknetServers();
  const canAfford = Number.isFinite(safeCost) && Player.canAfford(safeCost);
  const blockedByTutorial = ITutorial.isRunning && ITutorial.currStep !== iTutorialSteps.HacknetNodesIntroduction;
  const disabled = blockedByTutorial || isAtServerLimit || !canAfford;

  let text;
  if (hasServers) {
    if (isAtServerLimit) {
      text = <>Hacknet Server limit reached</>;
    } else if (!Number.isFinite(safeCost)) {
      text = <>Purchase Hacknet Server (unavailable)</>;
    } else {
      text = (
        <>
          Purchase Hacknet Server -&nbsp;
          <Money money={safeCost} forPurchase={true} />
        </>
      );
    }
  } else if (!Number.isFinite(safeCost)) {
    text = <>Purchase Hacknet Node (unavailable)</>;
  } else {
    text = (
      <>
        Purchase Hacknet Node -&nbsp;
        <Money money={safeCost} forPurchase={true} />
      </>
    );
  }

  let tooltipText = "";
  if (blockedByTutorial) {
    tooltipText = `Finish or advance the current tutorial step (or click Exit Tutorial) to purchase ${
      hasServers ? "Hacknet Servers" : "Hacknet Nodes"
    }.`;
  } else if (isAtServerLimit) {
    tooltipText = "Maximum Hacknet Servers reached.";
  } else if (!Number.isFinite(safeCost)) {
    tooltipText = "Cost is currently unavailable.";
  } else if (!canAfford) {
    const deficit = Number.isFinite(Player.money) ? safeCost - Player.money : Number.NaN;
    tooltipText =
      Number.isFinite(deficit) && deficit > 0
        ? `Not enough money (need ${formatMoney(deficit)} more).`
        : "Not enough money.";
  } else if (hasServers) {
    const baseHashRate = calculateHashGainRate(1, 0, 1, 1, Player.mults.hacknet_node_money);
    tooltipText = `Base production: ${formatNumber(baseHashRate, 3)} h/s · +64 hash capacity · Fleet: ${
      Player.hacknetNodes.length
    } / ${HacknetServerConstants.MaxServers}`;
  } else {
    const baseMoneyRate = calculateMoneyGainRate(1, 1, 1, Player.mults.hacknet_node_money);
    let paybackSuffix = "";
    if (Number.isFinite(baseMoneyRate) && baseMoneyRate > 0 && safeCost > 0) {
      const paybackMs = (safeCost / baseMoneyRate) * 1000;
      if (Number.isFinite(paybackMs) && paybackMs > 0 && paybackMs <= MAX_DISPLAY_PAYBACK_MS) {
        paybackSuffix = ` · Base payback: ~${convertTimeMsToTimeElapsedString(paybackMs)}`;
      }
    }
    tooltipText = `Base production: ${formatMoney(baseMoneyRate)}/s${paybackSuffix}`;
  }

  return (
    <Tooltip title={tooltipText ? <Typography>{tooltipText}</Typography> : ""}>
      <span>
        <Button disabled={disabled} onClick={props.onClick}>
          {text}
        </Button>
      </span>
    </Tooltip>
  );
}
