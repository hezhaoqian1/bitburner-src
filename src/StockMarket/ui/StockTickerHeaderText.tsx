/**
 * React Component for the text on a stock ticker's header. This text displays
 * general information on the stock such as the name, symbol, price, and
 * 4S Market Data
 */
import * as React from "react";

import { Stock } from "../Stock";
import { TickerHeaderFormatData } from "../data/TickerHeaderFormatData";

import { Player } from "@player";
import { Settings } from "../../Settings/Settings";
import { formatMoney, formatPercent } from "../../ui/formatNumber";
import Typography from "@mui/material/Typography";
import { getDarknetVolatilityMult } from "../../DarkNet/api/DarknetStateApi";
import { clampNumber } from "../../utils/helpers/clampNumber";

interface IProps {
  stock: Stock;
}

const localesWithLongPriceFormat = ["cs", "lv", "pl", "ru"];
const MaxForecastOtlkMag = 50;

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

  return (
    <Typography style={{ whiteSpace: "pre" }} color={color}>
      {hdrText}
    </Typography>
  );
}
