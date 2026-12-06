import React, { useEffect, useMemo, useRef, useState } from "react";
import type { Corporation } from "../../Corporation";
import { dialogBoxCreate } from "../../../ui/React/DialogBox";
import { GameCycleEvents } from "../../../GameCycleEvents";
import { useRerender } from "../../../ui/React/hooks";
import { Modal } from "../../../ui/React/Modal";
import { Money } from "../../../ui/React/Money";
import { formatShares } from "../../../ui/formatNumber";
import { useCorporation } from "../Context";
import Typography from "@mui/material/Typography";
import { ButtonWithTooltip } from "../../../ui/Components/ButtonWithTooltip";
import { NumberInput } from "../../../ui/React/NumberInput";
import { buyBackShares } from "../../Actions";
import { KEY } from "../../../utils/KeyboardEventKey";
import { isPositiveInteger } from "../../../types";
import { buybackSharesFailureReason, MAX_SHARES_PER_TRANSACTION } from "../../helpers";

interface IProps {
  open: boolean;
  onClose: () => void;
  rerender: () => void;
}

function buildBuybackCalcKey(corp: Corporation, shares: number): string {
  return [
    corp.sharePrice,
    corp.numShares,
    corp.totalShares,
    corp.shareSalesUntilPriceUpdate,
    corp.valuation,
    shares,
  ].join("\0");
}

function buildBuybackRenderKey(corp: Corporation, shares: number): string {
  return `${corp.name}\0${corp.public ? "1" : "0"}\0${corp.issuedShares}\0${buildBuybackCalcKey(corp, shares)}`;
}

// Create a popup that lets the player buyback shares
// This is created when the player clicks the "Buyback Shares" button in the overview panel
export function BuybackSharesModal(props: IProps): React.ReactElement {
  const corp = useCorporation();
  const [shares, setShares] = useState<number>(NaN);
  const rerender = useRerender();

  const currentSharePrice = corp.sharePrice;
  const canPreview =
    props.open &&
    corp.public &&
    isPositiveInteger(shares) &&
    shares <= corp.issuedShares &&
    shares <= MAX_SHARES_PER_TRANSACTION;
  const calcInputsKey = canPreview ? buildBuybackCalcKey(corp, shares) : "";
  const [cost, sharePrice] = useMemo<[number, number]>(() => {
    if (!canPreview || !calcInputsKey) return [0, currentSharePrice];
    const [computedCost, computedSharePrice] = corp.calculateShareBuyback(shares);
    return [computedCost, computedSharePrice];
  }, [canPreview, calcInputsKey, corp, currentSharePrice, shares]);
  const disabledText = props.open ? buybackSharesFailureReason(corp, shares, canPreview ? cost : undefined) : "";

  const renderKey = props.open ? buildBuybackRenderKey(corp, shares) : "";
  const latestRef = useRef({
    corp,
    shares,
    canPreview,
    cost,
    renderKey,
    disabledText,
  });
  latestRef.current = {
    corp,
    shares,
    canPreview,
    cost,
    renderKey,
    disabledText,
  };

  useEffect(() => {
    if (!props.open) return;
    return GameCycleEvents.subscribe(() => {
      const latest = latestRef.current;
      const nextRenderKey = buildBuybackRenderKey(latest.corp, latest.shares);
      if (nextRenderKey !== latest.renderKey) {
        latest.renderKey = nextRenderKey;
        rerender();
        return;
      }
      // Safe O(1) affordability check: renderKey matches, so canPreview and cached cost are still valid.
      const nextDisabledText = buybackSharesFailureReason(
        latest.corp,
        latest.shares,
        latest.canPreview ? latest.cost : undefined,
      );
      if (nextDisabledText !== latest.disabledText) {
        latest.disabledText = nextDisabledText;
        rerender();
      }
    });
  }, [props.open, rerender]);

  function buy(): void {
    if (!props.open || disabledText) return;
    try {
      buyBackShares(corp, shares);
      dialogBoxCreate(
        <>
          <Typography>
            You bought {formatShares(shares)} shares for <Money money={cost} />.
          </Typography>
          <Typography>
            <b>{corp.name}</b>'s stock price rose to <Money money={sharePrice} /> per share.
          </Typography>
        </>,
      );
      props.onClose();
      props.rerender();
      setShares(NaN);
    } catch (error) {
      dialogBoxCreate(String(error));
    }
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>): void {
    if (event.key === KEY.ENTER) buy();
  }

  return (
    <Modal open={props.open} onClose={props.onClose}>
      <Typography component="div">
        Enter the number of outstanding shares you would like to buy back.
        <ul>
          <li>Buying back shares will cause the stock price to rise due to market forces.</li>
          <li>These shares must be bought at a 10% premium over the market price.</li>
          <li>You purchase these shares with your own money (NOT your Corporation's funds).</li>
        </ul>
        <b>{corp.name}</b> currently has {formatShares(corp.issuedShares)} outstanding stock shares, valued at{" "}
        <Money money={corp.sharePrice} /> per share.
      </Typography>
      <br />
      <NumberInput
        defaultValue={shares || ""}
        autoFocus={true}
        placeholder="Shares to buyback"
        onChange={setShares}
        onKeyDown={onKeyDown}
      />
      <ButtonWithTooltip disabledTooltip={disabledText} onClick={buy}>
        Buy shares
        {cost > 0 ? (
          <>
            &nbsp;-&nbsp;
            <Money money={cost} forPurchase={true} />{" "}
          </>
        ) : (
          <></>
        )}
      </ButtonWithTooltip>
      <br />
      <Typography sx={{ minHeight: "1.5em" }}>
        {!shares ? null : disabledText ? (
          disabledText
        ) : (
          <>
            <b>{corp.name}</b>'s stock price will settle at <Money money={sharePrice} /> per share.
          </>
        )}
      </Typography>
    </Modal>
  );
}
