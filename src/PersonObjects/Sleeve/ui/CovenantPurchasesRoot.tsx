/**
 * Root React component for the popup that lets player purchase Duplicate
 * Sleeves and Sleeve-related upgrades from The Covenant
 */
import React, { useEffect, useRef } from "react";

import { CovenantSleeveMemoryUpgrade } from "./CovenantSleeveMemoryUpgrade";

import { MaxSleevesFromCovenant, canPurchaseSleeve, getSleeveCost, purchaseSleeve } from "../SleeveCovenantPurchases";
import type { Sleeve } from "../Sleeve";

import { GameCycleEvents } from "../../../GameCycleEvents";
import { Money } from "../../../ui/React/Money";
import { Modal } from "../../../ui/React/Modal";
import { Player } from "@player";

import { dialogBoxCreate } from "../../../ui/React/DialogBox";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import { FactionName } from "@enums";
import { useRerender } from "../../../ui/React/hooks";

interface IProps {
  open: boolean;
  onClose: () => void;
}

function buildCovenantPurchasesSignature(): string {
  const fromCovenant = Player.sleevesFromCovenant;
  const canBuyMore = fromCovenant < MaxSleevesFromCovenant;
  const sleeveCost = canBuyMore ? getSleeveCost(fromCovenant) : Infinity;
  const sleeveResult = canBuyMore ? canPurchaseSleeve() : null;
  const canBuySleeve = sleeveResult?.success ?? false;
  const canAffordSleeve = canBuyMore && !Number.isNaN(sleeveCost) ? Player.canAfford(sleeveCost) : false;
  let sleevesSig = `${Player.sleeves.length}`;
  for (let i = 0; i < Player.sleeves.length; ++i) {
    sleevesSig += `:${Player.sleeves[i].memory}`;
  }
  return [
    fromCovenant,
    canBuyMore ? "1" : "0",
    sleeveCost,
    canBuySleeve ? "1" : "0",
    canAffordSleeve ? "1" : "0",
    sleevesSig,
  ].join("\0");
}

function sameSleeveRefs(prev: readonly Sleeve[], next: readonly Sleeve[]): boolean {
  if (prev.length !== next.length) return false;
  for (let i = 0; i < prev.length; ++i) {
    if (prev[i] !== next[i]) return false;
  }
  return true;
}

export function CovenantPurchasesRoot(props: IProps): React.ReactElement {
  const rerender = useRerender();
  const openRef = useRef(props.open);
  openRef.current = props.open;
  const sig = props.open ? buildCovenantPurchasesSignature() : "";
  const latestRef = useRef<{ sig: string; sleeves: Sleeve[] }>({
    sig,
    sleeves: props.open ? Player.sleeves.slice() : [],
  });
  latestRef.current.sig = sig;
  latestRef.current.sleeves = props.open ? Player.sleeves.slice() : [];

  useEffect(() => {
    if (!props.open) return;
    return GameCycleEvents.subscribe(() => {
      const nextSig = buildCovenantPurchasesSignature();
      if (nextSig !== latestRef.current.sig || !sameSleeveRefs(latestRef.current.sleeves, Player.sleeves)) {
        latestRef.current.sig = nextSig;
        latestRef.current.sleeves = Player.sleeves.slice();
        rerender();
      }
    });
  }, [props.open, rerender]);

  function purchaseOnClick(): void {
    const result = purchaseSleeve();
    if (!result.success) {
      dialogBoxCreate(result.message);
      return;
    }
    rerender();
  }

  // Purchasing Upgrades for Sleeves (only instantiated while modal is open)
  const upgradePanels = [];
  if (props.open) {
    for (let i = 0; i < Player.sleeves.length; ++i) {
      const sleeve = Player.sleeves[i];
      upgradePanels.push(
        <CovenantSleeveMemoryUpgrade key={i} index={i} openRef={openRef} rerender={rerender} sleeve={sleeve} />,
      );
    }
  }

  return (
    <Modal open={props.open} onClose={props.onClose}>
      <>
        {Player.sleevesFromCovenant < MaxSleevesFromCovenant && (
          <>
            <Typography>
              Purchase an additional Sleeve. These Duplicate Sleeves are permanent (they persist through BitNodes). You
              can purchase a total of {MaxSleevesFromCovenant} from {FactionName.TheCovenant}.
            </Typography>
            <Button disabled={!canPurchaseSleeve().success} onClick={purchaseOnClick}>
              Purchase -&nbsp;
              <Money money={getSleeveCost(Player.sleevesFromCovenant)} forPurchase={true} />
            </Button>
            <br />
            <br />
          </>
        )}
        <Typography>You can also purchase upgrades for your Sleeves. These upgrades are also permanent.</Typography>
        {upgradePanels}
      </>
    </Modal>
  );
}
