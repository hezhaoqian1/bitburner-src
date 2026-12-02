/**
 * React Component for the Stock Market UI. This is the container for all
 * of the stock tickers. It also contains the configuration for the
 * stock ticker UI (watchlist filter, portfolio vs all mode, etc.)
 */
import React, { useState } from "react";

import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Paper from "@mui/material/Paper";
import Typography from "@mui/material/Typography";

import { StockTicker } from "./StockTicker";
import { StockTickersConfig, TickerDisplayMode } from "./StockTickersConfig";

import { IStockMarket } from "../IStockMarket";
import { Order } from "../Order";
import { Stock } from "../Stock";
import { useRerender } from "../../ui/React/hooks";

interface IProps {
  stockMarket: IStockMarket;
  onPortfolioChange?: () => void;
}

export function StockTickers(props: IProps): React.ReactElement {
  const rerender = useRerender();
  const [tickerDisplayMode, setTickerDisplayMode] = useState(TickerDisplayMode.AllStocks);
  const [filterText, setFilterText] = useState("");

  function handleTickerMutation(): void {
    rerender();
    props.onPortfolioChange?.();
  }

  function changeDisplayMode(): void {
    if (tickerDisplayMode === TickerDisplayMode.AllStocks) {
      setTickerDisplayMode(TickerDisplayMode.Portfolio);
    } else {
      setTickerDisplayMode(TickerDisplayMode.AllStocks);
    }
  }

  function handleFilterChange(e: React.ChangeEvent<HTMLInputElement>): void {
    setFilterText(e.target.value);
  }

  function handleClearFilter(): void {
    setFilterText("");
  }

  const filterTokens = filterText
    .split(",")
    .map((token) => token.trim().toLowerCase())
    .filter((token) => token.length > 0);

  const orderBook = props.stockMarket.Orders;
  const tickers: React.ReactElement[] = [];
  let totalCount = 0;
  let portfolioCount = 0;

  for (const stockMarketProp of Object.keys(props.stockMarket)) {
    const val = props.stockMarket[stockMarketProp];
    if (val instanceof Stock) {
      totalCount++;

      const rawOrders: unknown =
        orderBook != null &&
        typeof orderBook === "object" &&
        !Array.isArray(orderBook) &&
        typeof val.symbol === "string" &&
        Object.hasOwn(orderBook, val.symbol)
          ? orderBook[val.symbol]
          : undefined;
      const orders = Array.isArray(rawOrders) ? rawOrders.filter((o): o is Order => o instanceof Order) : [];

      const hasPortfolioPresence = val.playerShares > 0 || val.playerShortShares > 0 || orders.length > 0;
      if (hasPortfolioPresence) {
        portfolioCount++;
      }

      // Skip if we're in portfolio mode and the player doesn't own this or have any active orders
      if (tickerDisplayMode === TickerDisplayMode.Portfolio && !hasPortfolioPresence) {
        continue;
      }

      // Skip if there's a filter and neither symbol nor company name matches any token
      if (filterTokens.length > 0) {
        const symbolLower = typeof val.symbol === "string" ? val.symbol.toLowerCase() : "";
        const nameLower = typeof val.name === "string" ? val.name.toLowerCase() : "";
        const matched = filterTokens.some((token) => symbolLower.includes(token) || nameLower.includes(token));
        if (!matched) {
          continue;
        }
      }

      tickers.push(
        <StockTicker key={val.symbol} orders={orders} rerenderAllTickers={handleTickerMutation} stock={val} />,
      );
    }
  }

  return (
    <>
      <StockTickersConfig
        changeDisplayMode={changeDisplayMode}
        filterText={filterText}
        onFilterChange={handleFilterChange}
        onClearFilter={handleClearFilter}
        portfolioCount={portfolioCount}
        shownCount={tickers.length}
        totalCount={totalCount}
        tickerDisplayMode={tickerDisplayMode}
      />

      {tickers.length > 0 ? (
        tickers
      ) : tickerDisplayMode === TickerDisplayMode.Portfolio && portfolioCount === 0 ? (
        <Paper sx={{ p: 2, mt: 1 }}>
          <Typography color="secondary">You do not have any open positions or active orders yet.</Typography>
          <Button sx={{ mt: 1 }} onClick={() => setTickerDisplayMode(TickerDisplayMode.AllStocks)}>
            Switch to 'All Stocks' Mode
          </Button>
        </Paper>
      ) : filterTokens.length > 0 ? (
        <Paper sx={{ p: 2, mt: 1 }}>
          <Typography color="secondary">No stocks match &quot;{filterText.trim()}&quot;.</Typography>
          <Box sx={{ display: "flex", gap: 1, mt: 1, flexWrap: "wrap" }}>
            <Button onClick={handleClearFilter}>Clear Filter</Button>
            {tickerDisplayMode === TickerDisplayMode.Portfolio && (
              <Button onClick={() => setTickerDisplayMode(TickerDisplayMode.AllStocks)}>
                Switch to 'All Stocks' Mode
              </Button>
            )}
          </Box>
        </Paper>
      ) : null}
    </>
  );
}
