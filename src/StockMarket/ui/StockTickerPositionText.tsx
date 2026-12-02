/**
 * React Component for the text on a stock ticker that display's information
 * about the player's position in that stock
 */
import * as React from "react";

import { Stock } from "../Stock";
import { StockMarketConstants } from "../data/Constants";
import { computeStockPositionSummary, type StockPositionSummary } from "../stockGuidance";

import { Player } from "@player";
import { formatMoney, formatPercent, formatShares } from "../../ui/formatNumber";
import { Money } from "../../ui/React/Money";
import Typography from "@mui/material/Typography";
import Tooltip from "@mui/material/Tooltip";
import Box from "@mui/material/Box";

interface IProps {
  stock: Stock;
}

interface IPositionProps {
  stock: Stock;
  summary: StockPositionSummary;
}

function formatSignedMoney(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `${safe < 0 ? "-" : ""}${formatMoney(Math.abs(safe))}`;
}

function formatNetPnlSummary(netPnl: number, costBasis: number, netPnlPct: number): string {
  const safePnl = Number.isFinite(netPnl) ? netPnl : 0;
  const signedMoney = `${safePnl < 0 ? "-" : "+"}${formatMoney(Math.abs(safePnl))}`;
  if (costBasis > 0) {
    const signedPct = `${netPnlPct >= 0 ? "+" : ""}${formatPercent(netPnlPct, 2)}`;
    return `${signedMoney} / ${signedPct} net`;
  }
  return `${signedMoney} net`;
}

function LongPosition(props: IPositionProps): React.ReactElement {
  const { stock, summary } = props;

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
        Profit:{" "}
        <Box component="span" sx={{ color: gains >= 0 ? "success.main" : "error.main", fontWeight: 600 }}>
          {formatSignedMoney(gains)} ({formatPercent(percentageGains)})
        </Box>
      </Typography>
      {summary.hasLong && (
        <Typography variant="body2">
          Net if sold now:{" "}
          <Box
            component="span"
            sx={{ color: summary.longNetLiquidation <= 0 ? "warning.main" : undefined, fontWeight: 600 }}
          >
            {summary.longNetLiquidation < 0 ? (
              formatSignedMoney(summary.longNetLiquidation)
            ) : (
              <Money money={summary.longNetLiquidation} />
            )}
          </Box>{" "}
          (
          <Box
            component="span"
            sx={{ color: summary.longNetPnl >= 0 ? "success.main" : "error.main", fontWeight: 600 }}
          >
            {formatNetPnlSummary(summary.longNetPnl, summary.longCostBasis, summary.longNetPnlPct)}
          </Box>
          , after {formatMoney(StockMarketConstants.StockMarketCommission)} fee)
          {summary.longNetLiquidation < 0 && (
            <Box component="span" sx={{ color: "error.main", fontWeight: 600 }}>
              {" "}
              (net loss after commission!)
            </Box>
          )}
          {summary.longNetLiquidation === 0 && (
            <Box component="span" sx={{ color: "warning.main", fontWeight: 600 }}>
              {" "}
              ($0 net after commission!)
            </Box>
          )}
        </Typography>
      )}
    </>
  );
}

function ShortPosition(props: IPositionProps): React.ReactElement {
  const { stock, summary } = props;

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
          Profit:{" "}
          <Box component="span" sx={{ color: gains >= 0 ? "success.main" : "error.main", fontWeight: 600 }}>
            {formatSignedMoney(gains)} ({formatPercent(percentageGains)})
          </Box>
        </Typography>
        {summary.hasShort && (
          <Typography variant="body2">
            Net if covered now:{" "}
            <Box
              component="span"
              sx={{ color: summary.shortNetLiquidation <= 0 ? "warning.main" : undefined, fontWeight: 600 }}
            >
              {summary.shortNetLiquidation < 0 ? (
                formatSignedMoney(summary.shortNetLiquidation)
              ) : (
                <Money money={summary.shortNetLiquidation} />
              )}
            </Box>{" "}
            (
            <Box
              component="span"
              sx={{ color: summary.shortNetPnl >= 0 ? "success.main" : "error.main", fontWeight: 600 }}
            >
              {formatNetPnlSummary(summary.shortNetPnl, summary.shortCostBasis, summary.shortNetPnlPct)}
            </Box>
            , after {formatMoney(StockMarketConstants.StockMarketCommission)} fee)
            {summary.shortNetLiquidation < 0 && (
              <Box component="span" sx={{ color: "error.main", fontWeight: 600 }}>
                {" "}
                (net loss after commission!)
              </Box>
            )}
            {summary.shortNetLiquidation === 0 && (
              <Box component="span" sx={{ color: "warning.main", fontWeight: 600 }}>
                {" "}
                ($0 net after commission!)
              </Box>
            )}
          </Typography>
        )}
      </>
    );
  } else {
    return <></>;
  }
}

export function StockTickerPositionText(props: IProps): React.ReactElement {
  const stock = props.stock;
  const canShort = Player.bitNodeN === 8 || Player.activeSourceFileLvl(8) >= 2;
  const summary = computeStockPositionSummary(stock);
  const safeSpreadPerc = Number.isFinite(stock.spreadPerc) && stock.spreadPerc >= 0 ? stock.spreadPerc : 0;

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
      <Typography variant="body2" color="secondary" sx={{ mb: 0.75 }}>
        Spread: ±{formatPercent(safeSpreadPerc / 100, 2)}
      </Typography>
      <LongPosition stock={stock} summary={summary} />
      <ShortPosition stock={stock} summary={summary} />
    </>
  );
}
