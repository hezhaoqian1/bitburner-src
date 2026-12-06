import React from "react";
import Button from "@mui/material/Button";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";

import { dialogBoxCreate } from "../../ui/React/DialogBox";

import { CONSTANTS } from "../../Constants";
import { Player } from "@player";

import { Money } from "../../ui/React/Money";
import { GetServer } from "../../Server/AllServers";
import { SpecialServers } from "../../Server/data/SpecialServers";
import { Server } from "../../Server/Server";
import { getTorRouter } from "../../Server/ServerHelpers";

/** Attempt to purchase a TOR router using the button. */
export function purchaseTorRouter(): void {
  const home = GetServer(SpecialServers.Home);
  if (!(home instanceof Server)) {
    dialogBoxCreate("Home server is unavailable.");
    return;
  }
  if (home.serversOnNetwork.includes(SpecialServers.DarkWeb)) {
    dialogBoxCreate(`You already have a TOR Router!`);
    return;
  }
  if (!Player.canAfford(CONSTANTS.TorRouterCost)) {
    dialogBoxCreate("You cannot afford to purchase the TOR router!");
    return;
  }
  Player.loseMoney(CONSTANTS.TorRouterCost, "other");

  getTorRouter();
  dialogBoxCreate(
    "You have purchased a TOR router!\n" +
      "You now have access to the dark web from any server in Terminal:\n" +
      `  buy -l             List available Dark Web programs & prices\n` +
      `  buy BruteSSH.exe   Purchase a specific program (e.g. port opener)\n` +
      `  buy -a             Purchase all affordable unowned programs`,
  );
}

interface IProps {
  rerender: () => void;
}

export function TorButton(props: IProps): React.ReactElement {
  function buy(): void {
    purchaseTorRouter();
    props.rerender();
  }

  const home = GetServer(SpecialServers.Home);
  const hasHome = home instanceof Server;
  const hasTorRouter = hasHome && home.serversOnNetwork.includes(SpecialServers.DarkWeb);
  let tooltipText =
    "Unlocks Dark Web program purchases in Terminal ('buy -l' / 'buy BruteSSH.exe'). Resets on Augmentation install.";
  if (hasTorRouter) {
    tooltipText = "TOR router already purchased for this run. Use 'buy -l' in Terminal to buy Dark Web programs.";
  } else if (!hasHome) {
    tooltipText = "Home server is unavailable.";
  } else if (!Player.canAfford(CONSTANTS.TorRouterCost)) {
    tooltipText =
      "Not enough money. Unlocks Dark Web program purchases in Terminal ('buy -l' / 'buy BruteSSH.exe'). Resets on Augmentation install.";
  }

  return (
    <Tooltip title={<Typography>{tooltipText}</Typography>}>
      <span>
        <Button disabled={!hasHome || !Player.canAfford(CONSTANTS.TorRouterCost) || hasTorRouter} onClick={buy}>
          Purchase TOR router -&nbsp;
          {hasTorRouter ? "Purchased" : <Money money={CONSTANTS.TorRouterCost} forPurchase={true} />}
        </Button>
      </span>
    </Tooltip>
  );
}
