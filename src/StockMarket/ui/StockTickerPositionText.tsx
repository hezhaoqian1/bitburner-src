/**
 * React Component for the text on a stock ticker that display's information
 * about the player's position in that stock
 */
import * as React from "react";

import { Stock } from "../Stock";

import { Player } from "@player";
import { formatPercent, formatShares } from "../../ui/formatNumber";
import { Money } from "../../ui/React/Money";
import Typography from "@mui/material/Typography";
import Tooltip from "@mui/material/Tooltip";
import Box from "@mui/material/Box";

interface IProps {
  stock: Stock;
}

function LongPosition(props: IProps): React.ReactElement {
  const stock = props.stock;

  // Calculate total returns
  const shares = Number.isFinite(stock.playerShares) && stock.playerShares > 0 ? stock.playerShares : 0;
  const avgPx = shares > 0 && Number.isFinite(stock.playerAvgPx) ? stock.playerAvgPx : 0;
  const rawTotalCost = shares * avgPx;
  const totalCost = Number.isFinite(rawTotalCost) ? rawTotalCost : 0;
  const rawGains = (stock.getBidPrice() - avgPx) * shares;
  const gains = Number.isFinite(rawGains) ? rawGains : 0;
  let percentageGains = gains / totalCost;
  if (!Number.isFinite(percentageGains)) {
    percentageGains = 0;
  }

  return (
    <>
      <Box display="flex">
        <Tooltip
          title={
            <Typography>
              Shares in the long position will increase in value if the price of the corresponding stock increases
            </Typography>
          }
        >
          <Typography variant="h5" color="primary">
            Long Position:
          </Typography>
        </Tooltip>
      </Box>
      <Typography>Shares: {formatShares(shares)}</Typography>
      <Typography>
        Average Price: <Money money={avgPx} /> (Total Cost: <Money money={totalCost} />)
      </Typography>
      <Typography>
        Profit: <Money money={gains} /> ({formatPercent(percentageGains)})
      </Typography>
    </>
  );
}

function ShortPosition(props: IProps): React.ReactElement {
  const stock = props.stock;

  // Calculate total returns
  const shares = Number.isFinite(stock.playerShortShares) && stock.playerShortShares > 0 ? stock.playerShortShares : 0;
  const avgShortPx = shares > 0 && Number.isFinite(stock.playerAvgShortPx) ? stock.playerAvgShortPx : 0;
  const rawTotalCost = shares * avgShortPx;
  const totalCost = Number.isFinite(rawTotalCost) ? rawTotalCost : 0;
  const rawGains = (avgShortPx - stock.getAskPrice()) * shares;
  const gains = Number.isFinite(rawGains) ? rawGains : 0;
  let percentageGains = gains / totalCost;
  if (!Number.isFinite(percentageGains)) {
    percentageGains = 0;
  }

  if (Player.bitNodeN === 8 || Player.activeSourceFileLvl(8) >= 2) {
    return (
      <>
        <Box display="flex">
          <Tooltip
            title={
              <Typography>
                Shares in the short position will increase in value if the price of the corresponding stock decreases
              </Typography>
            }
          >
            <Typography variant="h5" color="primary">
              Short Position:
            </Typography>
          </Tooltip>
        </Box>

        <Typography>Shares: {formatShares(shares)}</Typography>
        <Typography>
          Average Price: <Money money={avgShortPx} /> (Total Cost: <Money money={totalCost} />)
        </Typography>
        <Typography>
          Profit: <Money money={gains} /> ({formatPercent(percentageGains)})
        </Typography>
      </>
    );
  } else {
    return <></>;
  }
}

export function StockTickerPositionText(props: IProps): React.ReactElement {
  const stock = props.stock;
  const canShort = Player.bitNodeN === 8 || Player.activeSourceFileLvl(8) >= 2;

  return (
    <>
      <Typography>Max Shares: {formatShares(stock.maxShares)}</Typography>
      <Box display="flex">
        <Tooltip
          title={
            <Typography>
              Price paid to buy Long shares{canShort ? " (or close a Short position)" : ""}. Higher than Bid Price due
              to the market spread.
            </Typography>
          }
        >
          <Typography>
            Ask Price: <Money money={stock.getAskPrice()} />
          </Typography>
        </Tooltip>
      </Box>
      <br />
      <Box display="flex">
        <Tooltip
          title={
            <Typography>
              Price received when selling Long shares{canShort ? " (or opening a Short position)" : ""}. Because Long
              Profit values shares at Bid Price while you bought at Ask Price, a new position starts slightly negative.
            </Typography>
          }
        >
          <Typography>
            Bid Price: <Money money={stock.getBidPrice()} />
          </Typography>
        </Tooltip>
      </Box>
      <LongPosition {...props} />
      <ShortPosition {...props} />
    </>
  );
}
