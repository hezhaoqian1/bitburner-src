import React from "react";
import Typography from "@mui/material/Typography";
import Tooltip from "@mui/material/Tooltip";
import InfoIcon from "@mui/icons-material/Info";
import {
  isValidPriceHistoryEntry,
  StockPriceHistoryMaxLength,
  type IStockPriceHistoryEntry,
  type Stock,
} from "../Stock";
import { useCycleRerender } from "../../ui/React/hooks";
import { Settings } from "../../Settings/Settings";
import { Money } from "../../ui/React/Money";

export function PriceHistoryChart({
  stock,
  width = 720,
  height = 280,
}: {
  stock: Stock;
  width?: number;
  height?: number;
}) {
  const [hoveredDataPoint, setHoveredDataPoint] = React.useState<Stock["priceHistory"][number] | null>(null);

  useCycleRerender();

  const priceHistory: IStockPriceHistoryEntry[] = [];
  if (Array.isArray(stock.priceHistory)) {
    for (let i = stock.priceHistory.length - 1; i >= 0 && priceHistory.length < StockPriceHistoryMaxLength; --i) {
      const entry: unknown = stock.priceHistory[i];
      if (isValidPriceHistoryEntry(entry)) {
        priceHistory.push(entry);
      }
    }
    priceHistory.reverse();
  }
  const prices = priceHistory.map((v) => v.price);
  const padding = 20;

  let minPrice = 0;
  let maxPrice = 0;
  if (prices.length > 0) {
    minPrice = prices[0];
    maxPrice = prices[0];
    for (let i = 1; i < prices.length; ++i) {
      if (prices[i] < minPrice) minPrice = prices[i];
      if (prices[i] > maxPrice) maxPrice = prices[i];
    }
  }
  const range = Math.max(maxPrice - minPrice, Number.EPSILON);

  const points = priceHistory.map((entry, index) => {
    const x = padding + (index / Math.max(prices.length - 1, 1)) * (width - padding * 2);
    const y = height - padding - ((entry.price - minPrice) / range) * (height - padding * 2);
    return { x, y };
  });

  return (
    <div>
      <Tooltip
        title={
          <Typography>
            The price history contains at most 10 data points.
            <br />
            Hover over the chart to view details for the nearest data point.
          </Typography>
        }
      >
        <Typography sx={{ display: "flex", alignItems: "center" }}>
          Price history
          <InfoIcon sx={{ fontSize: "1.2em", marginLeft: "10px" }} />
        </Typography>
      </Tooltip>
      <div
        style={{
          position: "relative",
        }}
      >
        <svg
          viewBox={`0 0 ${width} ${height}`}
          style={{
            background: Settings.theme.backgroundprimary,
          }}
          onMouseLeave={() => setHoveredDataPoint(null)}
        >
          <polyline
            points={points.map(({ x, y }) => `${x},${y}`).join(" ")}
            fill="none"
            stroke={Settings.theme.primary}
            strokeWidth={2}
          />

          {/* Wide invisible hit area that snaps the cursor to the nearest data point. */}
          <polyline
            points={points.map(({ x, y }) => `${x},${y}`).join(" ")}
            fill="none"
            stroke="transparent"
            strokeWidth={20}
            onMouseMove={(event) => {
              if (prices.length === 0) {
                return;
              }
              const svg = event.currentTarget.ownerSVGElement;
              if (svg == null) {
                return;
              }

              const rect = svg.getBoundingClientRect();
              if (rect.width <= 0 || width <= padding * 2) {
                return;
              }
              const mouseX = ((event.clientX - rect.left) / rect.width) * width;
              const index = Math.round(((mouseX - padding) / (width - padding * 2)) * (prices.length - 1));
              if (index >= 0 && index < priceHistory.length) {
                setHoveredDataPoint(priceHistory[index]);
              }
            }}
          />

          {points.map(({ x, y }, index) => {
            const entry = priceHistory[index];
            return (
              <Tooltip
                key={index}
                open={hoveredDataPoint === entry}
                title={
                  <>
                    <div>{new Date(entry.timeMs).toLocaleTimeString()}</div>
                    <div>
                      <Money money={entry.price} />
                    </div>
                  </>
                }
                placement="right"
              >
                <circle
                  stroke={Settings.theme.primary}
                  cx={x}
                  cy={y}
                  r={10}
                  onMouseEnter={() => setHoveredDataPoint(entry)}
                />
              </Tooltip>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
