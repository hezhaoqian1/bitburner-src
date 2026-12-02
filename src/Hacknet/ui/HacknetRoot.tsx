import React, { useCallback, useEffect, useState } from "react";

import { GeneralInfo } from "./GeneralInfo";
import { HacknetNodeElem } from "./HacknetNodeElem";
import { HacknetServerElem } from "./HacknetServerElem";
import { HacknetNode } from "../HacknetNode";
import { HacknetServer } from "../HacknetServer";
import { HashUpgradeModal } from "./HashUpgradeModal";
import { MultiplierButtons } from "./MultiplierButtons";
import { PlayerInfo } from "./PlayerInfo";
import { PurchaseButton } from "./PurchaseButton";
import { PurchaseMultipliers } from "../data/Constants";
import { getHashCapacityStatus } from "../hacknetGuidance";

import {
  getCostOfNextHacknetNode,
  getCostOfNextHacknetServer,
  hasHacknetServers,
  purchaseHacknet,
} from "../HacknetHelpers";

import { Player } from "@player";
import { GetServer } from "../../Server/AllServers";

import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import { Box } from "@mui/material";
import { useCycleRerender } from "../../ui/React/hooks";
import { formatNumber } from "../../ui/formatNumber";

/** Root React Component for the Hacknet Node UI */
export function HacknetRoot(): React.ReactElement {
  const [open, setOpen] = useState(false);
  const rerender = useCycleRerender();
  const [purchaseMultiplier, setPurchaseMultiplier] = useState<number | "MAX">(PurchaseMultipliers.x1);
  const hasServers = hasHacknetServers();
  const handleCloseModal = useCallback(() => setOpen(false), []);

  useEffect(() => {
    if (!hasServers && open) {
      setOpen(false);
    }
  }, [hasServers, open]);

  let totalProduction = 0;
  for (let i = 0; i < Player.hacknetNodes.length; ++i) {
    const node = Player.hacknetNodes[i];
    if (hasServers) {
      if (node instanceof HacknetNode) throw new Error("node was hacknet node"); // should never happen
      const hserver = GetServer(node);
      if (!(hserver instanceof HacknetServer)) throw new Error("node was not hacknet server"); // should never happen
      if (hserver) {
        if (Number.isFinite(hserver.hashRate) && hserver.hashRate > 0) {
          totalProduction += hserver.hashRate;
        }
      } else {
        console.warn(`Could not find Hacknet Server object in AllServers map (i=${i})`);
      }
    } else {
      if (typeof node === "string") throw new Error("node was ip string"); // should never happen
      if (Number.isFinite(node.moneyGainRatePerSecond) && node.moneyGainRatePerSecond > 0) {
        totalProduction += node.moneyGainRatePerSecond;
      }
    }
  }

  function handlePurchaseButtonClick(): void {
    purchaseHacknet();
    rerender();
  }

  // Cost to purchase a new Hacknet Node / Server
  const purchaseCost = hasServers ? getCostOfNextHacknetServer() : getCostOfNextHacknetNode();

  // onClick event handlers for purchase multiplier buttons
  const purchaseMultiplierOnClicks = [
    () => setPurchaseMultiplier(PurchaseMultipliers.x1),
    () => setPurchaseMultiplier(PurchaseMultipliers.x5),
    () => setPurchaseMultiplier(PurchaseMultipliers.x10),
    () => setPurchaseMultiplier(PurchaseMultipliers.MAX),
  ];

  // HacknetNode components
  const nodes = Player.hacknetNodes.map((node: string | HacknetNode) => {
    if (hasServers) {
      if (node instanceof HacknetNode) throw new Error("node was hacknet node"); // should never happen
      const hserver = GetServer(node);
      if (hserver == null) {
        throw new Error(`Could not find Hacknet Server object in AllServers map for IP: ${node}`);
      }
      if (!(hserver instanceof HacknetServer)) throw new Error("node was not hacknet server"); // should never happen
      return (
        <HacknetServerElem
          key={hserver.hostname}
          node={hserver}
          purchaseMultiplier={purchaseMultiplier}
          rerender={rerender}
        />
      );
    } else {
      if (typeof node === "string") throw new Error("node was ip string"); // should never happen
      return (
        <HacknetNodeElem key={node.name} node={node} purchaseMultiplier={purchaseMultiplier} rerender={rerender} />
      );
    }
  });

  const hashStatus = hasServers
    ? getHashCapacityStatus(Player.hashManager.hashes, Player.hashManager.capacity, totalProduction)
    : null;

  return (
    <Box sx={{ pr: { md: "200px" }, boxSizing: "border-box" }}>
      <Typography variant="h4">Hacknet {hasServers ? "Servers" : "Nodes"}</Typography>
      <GeneralInfo hasHacknetServers={hasServers} />

      <br />

      <PlayerInfo totalProduction={totalProduction} />

      <br />

      {hasServers && hashStatus !== null && (
        <Box sx={{ mb: 1.5 }}>
          {/*
          The usage of focusRipple in this button is intentional. Without it, after closing the modal by pressing the
          Esc button, this button has a weird ripple effect (only on Chrome).
          The documentation says that focusRipple is false by default, but I have to explicitly set it to false to fix
          this weird ripple effect.
          */}
          <Button focusRipple={false} onClick={() => setOpen(true)}>
            Spend Hashes on Upgrades ({formatNumber(hashStatus.hashes, 2)} / {formatNumber(hashStatus.capacity, 2)}
            {hashStatus.isFull ? " · Full" : ""})
          </Button>
        </Box>
      )}

      <Box
        sx={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 1.5,
          my: 1.5,
        }}
      >
        <PurchaseButton cost={purchaseCost} multiplier={purchaseMultiplier} onClick={handlePurchaseButtonClick} />
        <MultiplierButtons onClicks={purchaseMultiplierOnClicks} purchaseMultiplier={purchaseMultiplier} />
      </Box>

      <Box
        sx={{
          display: "grid",
          width: "100%",
          gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 28em), 1fr))",
          gap: 1.5,
        }}
      >
        {nodes}
      </Box>
      {hasServers && open && <HashUpgradeModal open={open} onClose={handleCloseModal} />}
    </Box>
  );
}
