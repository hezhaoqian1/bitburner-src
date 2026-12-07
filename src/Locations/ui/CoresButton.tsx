import React from "react";
import Button from "@mui/material/Button";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";

import { Player } from "@player";
import { GetServer } from "../../Server/AllServers";
import { SpecialServers } from "../../Server/data/SpecialServers";
import { Server } from "../../Server/Server";

import { Money } from "../../ui/React/Money";
import MathNotation from "../../Documentation/data/MathNotation.json";
import { MathNotationOutput } from "../../Documentation/ui/MathNotationOutput";

interface IProps {
  rerender: () => void;
}

export function CoresButton(props: IProps): React.ReactElement {
  const home = GetServer(SpecialServers.Home);
  if (!(home instanceof Server)) {
    return <></>;
  }
  const homeComputer = home;
  const reachMaxCore = Player.bitNodeOptions.restrictHomePCUpgrade || homeComputer.cpuCores >= 8;

  const cost = Player.getUpgradeHomeCoresCost();

  function buy(): void {
    // Do NOT reuse reachMaxCore - it is cached (and possibly stale) at button creation time
    if (Player.bitNodeOptions.restrictHomePCUpgrade || homeComputer.cpuCores >= 8) {
      return;
    }
    if (!Player.canAfford(cost)) {
      return;
    }
    Player.loseMoney(cost, "servers");
    homeComputer.cpuCores++;
    props.rerender();
  }

  let tooltipLead =
    "Adds +6.25% effectiveness to grow(), weaken(), and share() running on 'home' only. Persists across Augmentation installs.";
  if (Player.bitNodeOptions.restrictHomePCUpgrade) {
    tooltipLead = "Home CPU core upgrades are restricted in this BitNode.";
  } else if (reachMaxCore) {
    tooltipLead = "Maximum 'home' CPU cores (8) reached (+43.75% grow/weaken/share bonus on 'home').";
  } else if (!Player.canAfford(cost)) {
    tooltipLead =
      "Not enough money. Adds +6.25% effectiveness to grow(), weaken(), and share() running on 'home' only. Persists across Augmentation installs.";
  }

  return (
    <>
      <br />
      <Typography>
        <i>"Cores increase the effectiveness of grow(), weaken(), and share() on a server"</i>
      </Typography>
      <Typography variant="body2" color="secondary" sx={{ mb: 0.75, maxWidth: "75ch" }}>
        Kept across Augmentation installs. Each extra core adds +6.25% to grow(), weaken(), and share() running ON
        'home' only (max 8 cores = +43.75%) — does not boost hack() or other servers. Expensive ($7.5b+); prioritize
        'home' RAM early.
      </Typography>
      <Tooltip
        title={
          <>
            <Typography>{tooltipLead}</Typography>
            <MathNotationOutput notation={MathNotation.CoreCost} />
          </>
        }
      >
        <span>
          <Button disabled={!Player.canAfford(cost) || reachMaxCore} onClick={buy}>
            Upgrade 'home' cores&nbsp;
            {reachMaxCore ? (
              "- Max"
            ) : (
              <>
                ({homeComputer.cpuCores} -&gt; {homeComputer.cpuCores + 1}) -&nbsp;
                <Money money={cost} forPurchase={true} />
              </>
            )}
          </Button>
        </span>
      </Tooltip>
    </>
  );
}
