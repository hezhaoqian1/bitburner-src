/**
 * React Subcomponent for displaying a location's UI, when that location is a tech vendor
 *
 * This subcomponent renders all of the buttons for purchasing things from tech vendors
 */
import React, { useState } from "react";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import Tooltip from "@mui/material/Tooltip";

import { Location } from "../Location";
import { RamButton } from "./RamButton";
import { TorButton } from "./TorButton";
import { CoresButton } from "./CoresButton";

import { getCloudServerCost, getCloudServerLimit, getCloudServerMaxRam } from "../../Server/ServerPurchases";

import { Money } from "../../ui/React/Money";
import { Player } from "@player";
import { PurchaseServerModal } from "./PurchaseServerModal";
import { formatRam } from "../../ui/formatNumber";
import { Box } from "@mui/material";
import { useCycleRerender } from "../../ui/React/hooks";

function ServerButton(props: { ram: number; rerender: () => void }): React.ReactElement {
  const [open, setOpen] = useState(false);
  const cost = getCloudServerCost(props.ram);
  const reachLimitOfPrivateServer = Player.purchasedServers.length >= getCloudServerLimit();
  let disabledReason = "";
  if (reachLimitOfPrivateServer) {
    disabledReason = "Cloud server limit reached";
  } else if (!Player.canAfford(cost)) {
    disabledReason = "Not enough money";
  }
  return (
    <>
      <Tooltip title={disabledReason ? <Typography>{disabledReason}</Typography> : ""}>
        <span>
          <Button onClick={() => setOpen(true)} disabled={!Player.canAfford(cost) || reachLimitOfPrivateServer}>
            Purchase {formatRam(props.ram)} Cloud Server -&nbsp;
            {reachLimitOfPrivateServer ? "Max" : <Money money={cost} forPurchase={true} />}
          </Button>
        </span>
      </Tooltip>
      <PurchaseServerModal
        open={open}
        onClose={() => {
          setOpen(false);
          props.rerender();
        }}
        ram={props.ram}
        cost={cost}
      />
    </>
  );
}

export function TechVendorLocation(props: { loc: Location }): React.ReactElement {
  const rerender = useCycleRerender();
  const maxCloudRam = getCloudServerMaxRam();
  const serverLimit = getCloudServerLimit();
  const ownedServers = Player.purchasedServers.length;
  const offersStarter2GbServer = props.loc.techVendorMinRam <= 2 && maxCloudRam >= props.loc.techVendorMinRam;
  const homeComputer = Player.getHomeComputer();
  const cores = Number.isFinite(homeComputer.cpuCores) && homeComputer.cpuCores >= 1 ? homeComputer.cpuCores : 1;
  const coreBonusPct = ((cores - 1) / 16) * 100;

  const purchaseServerButtons: React.ReactNode[] = [];
  for (let ram = props.loc.techVendorMinRam; ram <= props.loc.techVendorMaxRam; ram *= 2) {
    if (ram > maxCloudRam) {
      break;
    }
    purchaseServerButtons.push(<ServerButton key={ram} ram={ram} rerender={rerender} />);
  }

  return (
    <Box sx={{ pr: { md: "180px" } }}>
      <Typography variant="body2" sx={{ mt: 1, mb: 1, maxWidth: "75ch", color: "warning.main" }}>
        Upgrade guide: TOR router ($200k) -&gt; 'home' RAM (kept across Augmentation resets) -&gt; Cloud Servers (wiped
        on Augmentation resets); 'home' CPU Cores ($7.5b+) are a late-game upgrade.
      </Typography>
      <Typography variant="h6">
        Cloud Servers ({ownedServers} / {serverLimit})
      </Typography>
      <Typography variant="body2" color="secondary" sx={{ mb: 1, maxWidth: "75ch" }}>
        Cloud servers are private machines connected to 'home' that run your hacking scripts (unlike Hacknet Nodes,
        which only generate passive income). Note: Cloud servers are wiped when you install Augmentations.
      </Typography>
      {offersStarter2GbServer && (
        <Typography variant="body2" sx={{ mb: 1, maxWidth: "75ch", color: "warning.main" }}>
          Tip: A 2.00GB server only fits minimal scripts. For a full hack/grow/weaken script (~2.60GB) or multiple
          threads, consider 4.00GB+ or upgrading 'home' RAM below.
        </Typography>
      )}
      <Box sx={{ display: "grid", width: "fit-content" }}>{purchaseServerButtons}</Box>
      <br />
      <Typography>
        <i>"You can order bigger cloud servers via scripts. We don't take custom orders in person."</i>
      </Typography>
      <Typography variant="h6" sx={{ mt: 2 }}>
        Home Computer &amp; Dark Web Access
      </Typography>
      <Typography variant="body2" color="secondary" sx={{ mb: 1, maxWidth: "75ch" }}>
        Current 'home': {formatRam(homeComputer.maxRam)} RAM | {cores} / 8 CPU Cores (+{coreBonusPct.toFixed(2)}%
        grow/weaken/share bonus on 'home'). 'home' RAM and CPU Cores carry over across Augmentation installs; the TOR
        router resets on Augmentation install.
      </Typography>
      <TorButton rerender={rerender} />
      <br />
      <RamButton rerender={rerender} />
      <br />
      <CoresButton rerender={rerender} />
    </Box>
  );
}
