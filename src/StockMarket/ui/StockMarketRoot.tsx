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

import { Player } from "@player";
import { getDarknetVolatilityMult } from "../../DarkNet/api/DarknetStateApi";
import { GameCycleEvents } from "../../GameCycleEvents";
import { useRerender } from "../../ui/React/hooks";
import Container from "@mui/material/Container";

interface IProps {
  stockMarket: IStockMarket;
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

  return (
    <Container disableGutters maxWidth="lg" sx={{ mx: 0, pr: { md: "180px" } }}>
      <InfoAndPurchases rerender={rerender} />
      {Player.hasWseAccount && <StockTickers stockMarket={props.stockMarket} />}
    </Container>
  );
}
