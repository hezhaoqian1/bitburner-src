import React, { useEffect, useRef } from "react";

import { InfoAndPurchases } from "./InfoAndPurchases";
import { StockTickers } from "./StockTickers";

import { IStockMarket } from "../IStockMarket";
import { Order } from "../Order";
import { Stock } from "../Stock";
import { StockMarketConstants } from "../data/Constants";
import {
  canAffordStockMarketCost,
  getStockMarket4SDataCost,
  getStockMarket4STixApiCost,
  getStockMarketTixApiCost,
  getStockMarketWseCost,
} from "../StockMarketCosts";
import {
  computeStockMarketGuidance,
  isStockGuideHidden,
  setStockGuideDismissed,
  STOCK_LOW_CAPITAL_THRESHOLD,
  StockGuidanceEvents,
  type StockMarketAlert,
} from "../stockGuidance";

import { Player } from "@player";
import { getDarknetVolatilityMult } from "../../DarkNet/api/DarknetStateApi";
import { GameCycleEvents } from "../../GameCycleEvents";
import { formatMoney, formatPercent } from "../../ui/formatNumber";
import { Money } from "../../ui/React/Money";
import { useRerender } from "../../ui/React/hooks";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Container from "@mui/material/Container";
import Paper from "@mui/material/Paper";
import Typography from "@mui/material/Typography";

interface IProps {
  stockMarket: IStockMarket;
}

function alertColor(severity: StockMarketAlert["severity"]): string {
  switch (severity) {
    case "error":
      return "error.main";
    case "warning":
      return "warning.main";
    case "success":
      return "success.main";
    case "info":
      return "info.main";
  }
}

function formatSignedMoney(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const prefix = safe < 0 ? "-" : "+";
  return `${prefix}${formatMoney(Math.abs(safe))}`;
}

function formatNetLiquidation(amount: number): React.ReactElement {
  const safe = Number.isFinite(amount) ? amount : 0;
  if (safe < 0) {
    return (
      <Box component="span" sx={{ color: "error.main", fontWeight: 600 }}>
        -{formatMoney(Math.abs(safe))}
      </Box>
    );
  }
  return <Money money={safe} />;
}

function getStockMarketUiFingerprint(stockMarket: IStockMarket): string {
  const parts: string[] = [
    String(stockMarket.lastUpdate),
    String(Player.hasWseAccount),
    String(Player.hasTixApiAccess),
    String(Player.has4SData),
    String(Player.has4SDataTixApi),
    String(Player.bitNodeOptions.disable4SData),
    String(Player.bitNodeN),
    String(Player.activeSourceFileLvl(8)),
    String(!Player.hasWseAccount && canAffordStockMarketCost(getStockMarketWseCost())),
    String(!Player.hasTixApiAccess && canAffordStockMarketCost(getStockMarketTixApiCost())),
    String(!Player.has4SData && canAffordStockMarketCost(getStockMarket4SDataCost())),
    String(!Player.has4SDataTixApi && canAffordStockMarketCost(getStockMarket4STixApiCost())),
    String(canAffordStockMarketCost(StockMarketConstants.StockMarketCommission)),
    String(Player.hasWseAccount && canAffordStockMarketCost(STOCK_LOW_CAPITAL_THRESHOLD)),
  ];

  if (Player.hasWseAccount) {
    const orderBook = stockMarket.Orders;
    for (const key of Object.keys(stockMarket)) {
      const val = stockMarket[key];
      if (!(val instanceof Stock)) {
        continue;
      }
      const histLen = Array.isArray(val.priceHistory) ? val.priceHistory.length : 0;
      const lastHist = histLen > 0 ? val.priceHistory[histLen - 1] : undefined;
      const darknetVolMult =
        Player.has4SData && typeof val.symbol === "string" ? getDarknetVolatilityMult(val.symbol) : 1;
      parts.push(
        `${val.symbol}:${val.price}:${val.lastPrice}:${val.playerShares}:${val.playerAvgPx}:${val.playerShortShares}:${
          val.playerAvgShortPx
        }:${val.mv}:${val.b}:${val.otlkMag}:${darknetVolMult}:${histLen}:${lastHist?.timeMs ?? 0}:${
          lastHist?.price ?? 0
        }`,
      );
      const rawOrders: unknown =
        orderBook != null &&
        typeof orderBook === "object" &&
        !Array.isArray(orderBook) &&
        typeof val.symbol === "string" &&
        Object.hasOwn(orderBook, val.symbol)
          ? orderBook[val.symbol]
          : undefined;
      if (Array.isArray(rawOrders) && rawOrders.length > 0) {
        for (const order of rawOrders) {
          if (order instanceof Order) {
            parts.push(`O:${val.symbol}:${order.shares}:${order.price}:${order.type}:${order.pos}`);
          }
        }
      }
    }
  }

  return parts.join("|");
}

/** Root React component for the Stock Market UI */
export function StockMarketRoot(props: IProps): React.ReactElement {
  const rerender = useRerender();
  const fingerprintRef = useRef<string>("");
  fingerprintRef.current = getStockMarketUiFingerprint(props.stockMarket);

  useEffect(() => {
    return GameCycleEvents.subscribe(() => {
      const next = getStockMarketUiFingerprint(props.stockMarket);
      if (next !== fingerprintRef.current) {
        fingerprintRef.current = next;
        rerender();
      }
    });
  }, [props.stockMarket, rerender]);

  useEffect(() => StockGuidanceEvents.subscribe(rerender), [rerender]);

  const stocks: Stock[] = [];
  if (props.stockMarket != null && typeof props.stockMarket === "object") {
    for (const key of Object.keys(props.stockMarket)) {
      const val = props.stockMarket[key];
      if (val instanceof Stock) {
        stocks.push(val);
      }
    }
  }

  const canShort = Player.bitNodeN === 8 || Player.activeSourceFileLvl(8) >= 2;
  const canPlaceOrders = Player.bitNodeN === 8 || Player.activeSourceFileLvl(8) >= 3;
  const guidance = computeStockMarketGuidance(stocks, props.stockMarket?.Orders, {
    hasWseAccount: Player.hasWseAccount,
    hasTixApiAccess: Player.hasTixApiAccess,
    has4SData: Player.has4SData,
    has4SDataTixApi: Player.has4SDataTixApi,
    disable4SData: Boolean(Player.bitNodeOptions.disable4SData),
    canShort,
    canPlaceOrders,
    playerMoney: typeof Player.money === "number" ? Player.money : Number.NaN,
  });

  const guideHidden = isStockGuideHidden(guidance.autoCollapsed);
  const visibleAlerts = guideHidden ? guidance.alerts.filter((alert) => alert.critical) : guidance.alerts;
  const showPortfolioSummary =
    Player.hasWseAccount && (guidance.heldPositionsCount > 0 || guidance.activeOrdersCount > 0);

  return (
    <Container disableGutters maxWidth="lg" sx={{ mx: 0, pr: { md: "180px" } }}>
      <InfoAndPurchases rerender={rerender} />
      <Paper sx={{ p: 1.5, mt: 1.5, mb: 1.5 }}>
        <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 1 }}>
          <Box sx={{ display: "flex", alignItems: "baseline", flexWrap: "wrap", gap: 1 }}>
            <Typography variant="h6" color="primary">
              Stock Market Quick-Start &amp; Portfolio Summary
            </Typography>
            <Typography variant="body2" color="secondary">
              {!Player.hasWseAccount
                ? "WSE Account required for manual trading"
                : showPortfolioSummary
                ? `${guidance.heldPositionsCount} held · ${guidance.activeOrdersCount} active order${
                    guidance.activeOrdersCount === 1 ? "" : "s"
                  }`
                : "No open positions"}
            </Typography>
          </Box>
          <Button size="small" onClick={() => setStockGuideDismissed(!guideHidden)}>
            {guideHidden ? "Show Guide" : "Hide Guide"}
          </Button>
        </Box>

        {showPortfolioSummary && (
          <Box
            sx={{
              display: "flex",
              flexWrap: "wrap",
              columnGap: 2,
              rowGap: 0.5,
              mt: 1,
              pt: 1,
              borderTop: "1px solid",
              borderColor: "divider",
            }}
          >
            <Typography variant="body2">
              <b>Cost Basis:</b> <Money money={guidance.totalCostBasis} />
            </Typography>
            <Typography variant="body2">
              <b>Net Liquidation</b> (after $100k/leg fee): {formatNetLiquidation(guidance.totalNetLiquidation)}
            </Typography>
            <Typography variant="body2">
              <b>Net P&amp;L:</b>{" "}
              <Box
                component="span"
                sx={{ color: guidance.totalNetPnl >= 0 ? "success.main" : "error.main", fontWeight: 600 }}
              >
                {formatSignedMoney(guidance.totalNetPnl)}
                {guidance.totalCostBasis > 0
                  ? ` (${guidance.totalNetPnlPct >= 0 ? "+" : ""}${formatPercent(guidance.totalNetPnlPct, 2)})`
                  : ""}
              </Box>
            </Typography>
            <Typography variant="body2">
              <b>Active Orders:</b> {guidance.activeOrdersCount}
            </Typography>
          </Box>
        )}

        {visibleAlerts.length > 0 && (
          <Box sx={{ mt: 1, display: "flex", flexDirection: "column", gap: 0.5 }}>
            {visibleAlerts.map((alert) => (
              <Typography key={alert.id} variant="body2" sx={{ color: alertColor(alert.severity) }}>
                • {alert.message}
              </Typography>
            ))}
          </Box>
        )}

        {!guideHidden && (
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: { xs: "1fr", md: "repeat(2, 1fr)" },
              gap: 1,
              mt: 1.25,
            }}
          >
            {guidance.coreLoopSteps.map((step) => (
              <Box key={step.id} sx={{ p: 1, border: "1px solid", borderColor: "divider" }}>
                <Typography variant="body2" color="primary" sx={{ fontWeight: 600 }}>
                  {step.title}
                </Typography>
                <Typography variant="body2" color="secondary">
                  {step.detail}
                </Typography>
              </Box>
            ))}
          </Box>
        )}
      </Paper>
      {Player.hasWseAccount && <StockTickers stockMarket={props.stockMarket} onPortfolioChange={rerender} />}
    </Container>
  );
}
