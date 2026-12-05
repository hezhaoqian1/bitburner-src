import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { GeneralInfo } from "./GeneralInfo";
import { computeHacknetNodeCardSignature, HacknetNodeElem } from "./HacknetNodeElem";
import { computeHacknetServerCardSignature, HacknetServerElem } from "./HacknetServerElem";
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
import { useRerender } from "../../ui/React/hooks";
import { GameCycleEvents } from "../../GameCycleEvents";
import { formatNumber } from "../../ui/formatNumber";

const ROUTINE_REFRESH_CYCLE_INTERVAL = 5; // 1 Hz for accumulating money/hash counters

interface HacknetUiSnapshot {
  immediateSig: string;
  slowSig: string;
  cardSignatures: string[];
}

function computeHacknetUiSnapshot(purchaseMultiplier: number | "MAX"): HacknetUiSnapshot {
  const hasServers = hasHacknetServers();
  const purchaseCost = hasServers ? getCostOfNextHacknetServer() : getCostOfNextHacknetNode();
  const canAffordNext = Number.isFinite(purchaseCost) && Player.canAfford(purchaseCost);
  const hashCap = Player.hashManager.capacity;
  const hashAmt = Player.hashManager.hashes;
  const isFull =
    hasServers && Number.isFinite(hashCap) && hashCap > 0 && Number.isFinite(hashAmt) && hashAmt >= hashCap;

  let immediateSig =
    `${hasServers ? 1 : 0}|${Player.hacknetNodes.length}|${purchaseMultiplier}|${canAffordNext ? 1 : 0}|` +
    `${hashCap}|${isFull ? 1 : 0}|${Player.mults.hacknet_node_money}|${Player.mults.hacknet_node_purchase_cost}`;
  let slowSig = `${Math.floor(Player.moneySourceA.hacknet)}|${Math.floor(Player.moneySourceA.hacknet_expenses)}|${
    hasServers ? Math.floor(hashAmt * 100) : 0
  }`;
  const cardSignatures: string[] = [];

  for (let i = 0; i < Player.hacknetNodes.length; ++i) {
    const node = Player.hacknetNodes[i];
    if (hasServers) {
      if (typeof node !== "string") continue;
      const hserver = GetServer(node);
      if (!(hserver instanceof HacknetServer)) continue;
      const sig = computeHacknetServerCardSignature(hserver, purchaseMultiplier);
      immediateSig += `|${sig.immediate}`;
      slowSig += `|${sig.slow}`;
      cardSignatures.push(sig.cardSignature);
    } else {
      if (typeof node === "string") continue;
      const sig = computeHacknetNodeCardSignature(node, purchaseMultiplier);
      immediateSig += `|${sig.immediate}`;
      slowSig += `|${sig.slow}`;
      cardSignatures.push(sig.cardSignature);
    }
  }

  return { immediateSig, slowSig, cardSignatures };
}

/** Root React Component for the Hacknet Node UI */
export function HacknetRoot(): React.ReactElement {
  const [open, setOpen] = useState(false);
  const rerender = useRerender();
  const [purchaseMultiplier, setPurchaseMultiplier] = useState<number | "MAX">(PurchaseMultipliers.x1);
  const hasServers = hasHacknetServers();
  const handleCloseModal = useCallback(() => setOpen(false), []);

  const purchaseMultiplierRef = useRef<number | "MAX">(purchaseMultiplier);
  purchaseMultiplierRef.current = purchaseMultiplier;

  const snapshot = computeHacknetUiSnapshot(purchaseMultiplier);
  const lastImmediateSigRef = useRef<string>(snapshot.immediateSig);
  const lastSlowSigRef = useRef<string>(snapshot.slowSig);
  const slowTicksRef = useRef<number>(0);
  lastImmediateSigRef.current = snapshot.immediateSig;
  lastSlowSigRef.current = snapshot.slowSig;

  useEffect(() => {
    return GameCycleEvents.subscribe(() => {
      const next = computeHacknetUiSnapshot(purchaseMultiplierRef.current);
      if (next.immediateSig !== lastImmediateSigRef.current) {
        lastImmediateSigRef.current = next.immediateSig;
        lastSlowSigRef.current = next.slowSig;
        slowTicksRef.current = 0;
        rerender();
        return;
      }
      if (next.slowSig !== lastSlowSigRef.current) {
        slowTicksRef.current += 1;
        if (slowTicksRef.current >= ROUTINE_REFRESH_CYCLE_INTERVAL) {
          lastSlowSigRef.current = next.slowSig;
          slowTicksRef.current = 0;
          rerender();
        }
      }
    });
  }, [rerender]);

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

  const handlePurchaseButtonClick = useCallback((): void => {
    purchaseHacknet();
    rerender();
  }, [rerender]);

  // Cost to purchase a new Hacknet Node / Server
  const purchaseCost = hasServers ? getCostOfNextHacknetServer() : getCostOfNextHacknetNode();

  // Stable onClick event handlers for purchase multiplier buttons
  const purchaseMultiplierOnClicks = useMemo(
    () => [
      () => setPurchaseMultiplier(PurchaseMultipliers.x1),
      () => setPurchaseMultiplier(PurchaseMultipliers.x5),
      () => setPurchaseMultiplier(PurchaseMultipliers.x10),
      () => setPurchaseMultiplier(PurchaseMultipliers.MAX),
    ],
    [],
  );

  // HacknetNode components
  const nodes = Player.hacknetNodes.map((node: string | HacknetNode, index: number) => {
    const cardSignature = snapshot.cardSignatures[index];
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
          cardSignature={cardSignature}
        />
      );
    } else {
      if (typeof node === "string") throw new Error("node was ip string"); // should never happen
      return (
        <HacknetNodeElem
          key={node.name}
          node={node}
          purchaseMultiplier={purchaseMultiplier}
          rerender={rerender}
          cardSignature={cardSignature}
        />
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
