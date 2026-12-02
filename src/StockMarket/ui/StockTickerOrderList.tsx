/**
 * React component for displaying a stock's order list in the Stock Market UI.
 * This component resides in the stock ticker
 */
import * as React from "react";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";

import { StockTickerOrder } from "./StockTickerOrder";

import { Order } from "../Order";
import { Stock } from "../Stock";

interface IProps {
  orders: Order[];
  stock: Stock;
  rerenderAllTickers?: () => void;
}

export function StockTickerOrderList(props: IProps): React.ReactElement {
  if (!Array.isArray(props.orders)) {
    return <></>;
  }
  const validOrders = props.orders.filter((o): o is Order => o instanceof Order);
  if (validOrders.length === 0) {
    return <></>;
  }

  return (
    <Box sx={{ mt: 1 }}>
      <Typography variant="subtitle2" color="primary" sx={{ fontWeight: 600 }}>
        Active Orders ({validOrders.length}):
      </Typography>
      {validOrders.map((o, i) => (
        <StockTickerOrder order={o} key={i} onCancel={props.rerenderAllTickers} />
      ))}
    </Box>
  );
}
