/**
 * React Component for the text on a stock ticker's header. This text displays
 * general information on the stock such as the name, symbol, price, and
 * 4S Market Data
 */
import * as React from "react";

import { Stock } from "../Stock";
import { TickerHeaderFormatData } from "../data/TickerHeaderFormatData";
import { computeStockPositionSummary } from "../stockGuidance";

import { Player } from "@player";
import { Settings } from "../../Settings/Settings";
import { formatMoney, formatPercent, formatShares } from "../../ui/formatNumber";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { getDarknetVolatilityMult } from "../../DarkNet/api/DarknetStateApi";
import { clampNumber } from "../../utils/helpers/clampNumber";

interface IProps {
  stock: Stock;
  orderCount?: number;
}

const localesWithLongPriceFormat = ["cs", "lv", "pl", "ru"];
const MaxForecastOtlkMag = 50;

function formatLegDelta(netPnl: number, costBasis: number, netPnlPct: number): string {
  if (costBasis > 0) {
    const sign = netPnlPct >= 0 ? "+" : "";
    return `(${sign}${formatPercent(netPnlPct, 2)} net)`;
  }
  const sign = netPnl < 0 ? "-" : "+";
  return `(${sign}${formatMoney(Math.abs(netPnl))} net)`;
}

export function StockTickerHeaderText(props: IProps): React.ReactElement {
  const stock = props.stock;
  const stockName = typeof stock.name === "string" ? stock.name : "";
  const stockSymbol = typeof stock.symbol === "string" ? stock.symbol : "";

  const stockPriceFormat = formatMoney(stock.price);
  const spacesAllottedForStockPrice = localesWithLongPriceFormat.includes(Settings.Locale) ? 15 : 12;
  const spacesAfterStockName = " ".repeat(
    Math.max(
      1,
      1 +
        TickerHeaderFormatData.longestName -
        stockName.length +
        (TickerHeaderFormatData.longestSymbol - stockSymbol.length),
    ),
  );
  const spacesBeforePrice = " ".repeat(clampNumber(spacesAllottedForStockPrice - stockPriceFormat.length, 0));

  let hdrText = `${stockName}${spacesAfterStockName}${stockSymbol} -${spacesBeforePrice}${stockPriceFormat}`;
  if (Player.has4SData) {
    const volatility = stock.mv * getDarknetVolatilityMult(stockSymbol);
    hdrText += ` - Volatility: ${formatPercent(volatility / 100)} - Price Forecast: `;
    const rawOtlkMag = Number.isFinite(stock.otlkMag) ? stock.otlkMag : 0;
    let plusOrMinus = stock.b; // True for "+", false for "-"
    if (rawOtlkMag < 0) {
      plusOrMinus = !plusOrMinus;
    }
    const clampedMag = Math.min(Math.abs(rawOtlkMag), MaxForecastOtlkMag);
    hdrText += (plusOrMinus ? "+" : "-").repeat(Math.floor(clampedMag / 10) + 1);
  }

  let color = Settings.theme.success;
  if (stock.lastPrice === stock.price) {
    color = Settings.theme.secondary;
  } else if (stock.lastPrice > stock.price) {
    color = Settings.theme.error;
  }

  const pos = computeStockPositionSummary(stock);
  const activeOrders =
    typeof props.orderCount === "number" && Number.isFinite(props.orderCount) && props.orderCount > 0
      ? Math.floor(props.orderCount)
      : 0;

  if (!pos.hasLong && !pos.hasShort && activeOrders === 0) {
    return (
      <Typography style={{ whiteSpace: "pre" }} color={color}>
        {hdrText}
      </Typography>
    );
  }

  return (
    <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", columnGap: 1.5, rowGap: 0.25 }}>
      <Typography style={{ whiteSpace: "pre" }} color={color}>
        {hdrText}
      </Typography>
      {pos.hasLong && (
        <Typography
          component="span"
          variant="body2"
          sx={{ color: pos.longNetPnl >= 0 ? "success.main" : "error.main", fontWeight: 600 }}
        >
          Long: {formatShares(stock.playerShares)}{" "}
          {formatLegDelta(pos.longNetPnl, pos.longCostBasis, pos.longNetPnlPct)}
        </Typography>
      )}
      {pos.hasShort && (
        <Typography
          component="span"
          variant="body2"
          sx={{ color: pos.shortNetPnl >= 0 ? "success.main" : "error.main", fontWeight: 600 }}
        >
          Short: {formatShares(stock.playerShortShares)}{" "}
          {formatLegDelta(pos.shortNetPnl, pos.shortCostBasis, pos.shortNetPnlPct)}
        </Typography>
      )}
      {activeOrders > 0 && (
        <Typography component="span" variant="body2" sx={{ color: "info.main", fontWeight: 600 }}>
          {activeOrders} order{activeOrders === 1 ? "" : "s"}
        </Typography>
      )}
    </Box>
  );
}
