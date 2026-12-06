import React from "react";
import Button from "@mui/material/Button";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";

import { Player } from "@player";
import { GetServer } from "../../Server/AllServers";
import { SpecialServers } from "../../Server/data/SpecialServers";
import { Server } from "../../Server/Server";
import { purchaseRamForHomeComputer } from "../../Server/ServerPurchases";

import { Money } from "../../ui/React/Money";
import { formatRam } from "../../ui/formatNumber";

import { currentNodeMults } from "../../BitNode/BitNodeMultipliers";
import { ServerConstants } from "../../Server/data/Constants";
import MathNotation from "../../Documentation/data/MathNotation.json";
import { MathNotationOutput } from "../../Documentation/ui/MathNotationOutput";

interface IProps {
  rerender: () => void;
}

export function RamButton(props: IProps): React.ReactElement {
  const home = GetServer(SpecialServers.Home);
  if (!(home instanceof Server)) {
    return <></>;
  }
  const homeComputer = home;
  const reachMaxRam =
    (Player.bitNodeOptions.restrictHomePCUpgrade && homeComputer.maxRam >= 128) ||
    homeComputer.maxRam >= ServerConstants.HomeComputerMaxRam;

  const cost = Player.getUpgradeHomeRamCost();

  function buy(): void {
    purchaseRamForHomeComputer();
    props.rerender();
  }

  let tooltipLead = "Doubles 'home' RAM and persists across Augmentation installs.";
  if (reachMaxRam) {
    tooltipLead = "Maximum 'home' RAM reached.";
  } else if (!Player.canAfford(cost)) {
    tooltipLead = "Not enough money. Doubles 'home' RAM and persists across Augmentation installs.";
  }

  return (
    <>
      <br />
      <Typography>
        <i>"More RAM means more scripts on 'home'"</i>
      </Typography>
      <Typography variant="body2" color="secondary" sx={{ mb: 0.75, maxWidth: "75ch" }}>
        Kept across Augmentation installs. More 'home' RAM lets you run heavier scripts and more threads on one
        permanent server.
      </Typography>
      <Tooltip
        title={
          <>
            <Typography>{tooltipLead}</Typography>
            <Typography>HomeRamCostMult = {currentNodeMults.HomeComputerRamCost}</Typography>
            <MathNotationOutput notation={MathNotation.HomeRAMCost} />
          </>
        }
      >
        <span>
          <Button disabled={!Player.canAfford(cost) || reachMaxRam} onClick={buy}>
            Upgrade 'home' RAM&nbsp;
            {reachMaxRam ? (
              "- Max"
            ) : (
              <>
                ({formatRam(homeComputer.maxRam)} -&gt; {formatRam(homeComputer.maxRam * 2)}) -&nbsp;
                <Money money={cost} forPurchase={true} />
              </>
            )}
          </Button>
        </span>
      </Tooltip>
    </>
  );
}
