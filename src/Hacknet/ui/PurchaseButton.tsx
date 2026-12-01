import React from "react";

import { hasHacknetServers, hasMaxNumberHacknetServers } from "../HacknetHelpers";
import { Player } from "@player";
import { Money } from "../../ui/React/Money";

import Button from "@mui/material/Button";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";

interface IProps {
  multiplier: number | string;
  onClick: () => void;
  cost: number;
}

/** React Component for the button that is used to purchase new Hacknet Nodes */
export function PurchaseButton(props: IProps): React.ReactElement {
  const cost = props.cost;
  const isAtServerLimit = hasHacknetServers() && hasMaxNumberHacknetServers();
  const canAfford = Player.canAfford(cost);
  const disabled = isAtServerLimit || !canAfford;

  let text;
  if (hasHacknetServers()) {
    if (isAtServerLimit) {
      text = <>Hacknet Server limit reached</>;
    } else {
      text = (
        <>
          Purchase Hacknet Server -&nbsp;
          <Money money={cost} forPurchase={true} />
        </>
      );
    }
  } else {
    text = (
      <>
        Purchase Hacknet Node -&nbsp;
        <Money money={cost} forPurchase={true} />
      </>
    );
  }

  let disabledReason = "";
  if (isAtServerLimit) {
    disabledReason = "Maximum Hacknet Servers reached.";
  } else if (!canAfford) {
    disabledReason = "Not enough money.";
  }

  return (
    <Tooltip title={disabledReason ? <Typography>{disabledReason}</Typography> : ""}>
      <span>
        <Button disabled={disabled} onClick={props.onClick}>
          {text}
        </Button>
      </span>
    </Tooltip>
  );
}
