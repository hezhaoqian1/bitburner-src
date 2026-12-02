import React from "react";
import { dialogBoxCreate } from "../../../ui/React/DialogBox";
import { formatPercent, formatShares } from "../../../ui/formatNumber";
import { Modal } from "../../../ui/React/Modal";
import { Money } from "../../../ui/React/Money";
import { useCorporation } from "../Context";
import { acceptInvestmentOffer } from "../../Actions";
import * as corpConstants from "../../data/Constants";

import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";

interface IProps {
  open: boolean;
  onClose: () => void;
  rerender: () => void;
}

// Create a popup that lets the player manage investment offers
export function FindInvestorsModal(props: IProps): React.ReactElement {
  const corp = useCorporation();
  const { funds, shares } = corp.getInvestmentOffer();
  const totalRounds = corpConstants.fundingRoundShares.length;
  const hasOffer = shares > 0 && corp.fundingRound < totalRounds && !corp.public;
  const currentRound = corp.fundingRound + 1;
  const netProfit = corp.revenue - corp.expenses;
  const notProfitable = !Number.isFinite(netProfit) || netProfit <= 0;

  function findInvestors(): void {
    if (!hasOffer) return;
    try {
      acceptInvestmentOffer(corp);
      dialogBoxCreate(
        <>
          <Typography>You accepted the investment offer.</Typography>
          <Typography>
            <b>{corp.name}</b> received <Money money={funds} />.
          </Typography>
          <Typography>
            Your remaining equity is <b>{formatPercent(corp.numShares / corp.totalShares, 1)}</b>.
          </Typography>
        </>,
      );
      props.onClose();
      props.rerender();
    } catch (error) {
      dialogBoxCreate(String(error));
    }
  }

  return (
    <Modal open={props.open} onClose={props.onClose}>
      {!hasOffer ? (
        <>
          <Typography sx={{ mb: 2 }}>No further private funding rounds are available.</Typography>
          <Button onClick={props.onClose}>Close</Button>
        </>
      ) : (
        <>
          <Typography variant="h6" color="primary" sx={{ mb: 1 }}>
            Funding Round {currentRound} of {totalRounds}
          </Typography>
          {notProfitable && (
            <Typography variant="body2" sx={{ color: "warning.main", mb: 1.5 }}>
              Your corporation is not profitable yet — offers scale strongly with profit, so consider setting up
              production &amp; sales before accepting an early investor offer.
            </Typography>
          )}
          <Typography>
            An investment firm has offered to buy {formatShares(shares)} shares of stock (a{" "}
            <b>{formatPercent(shares / corp.totalShares, 1)}</b> stake in the company).
            <br />
            <br />
            <b>{corp.name}</b> will receive <Money money={funds} />.
            <br />
            Your equity will fall to <b>{formatPercent((corp.numShares - shares) / corp.totalShares, 1)}</b>.
            <br />
            <br />
            <b>Hint</b>: Investment firms will offer more money if your Corporation is turning a profit.
            <br />
            <br />
            Do you accept this offer?
          </Typography>
          <br />
          <Button onClick={findInvestors}>Accept</Button> <Button onClick={props.onClose}>Ignore</Button>
        </>
      )}
    </Modal>
  );
}
