import React, { useEffect, useState } from "react";

import { StockTickerHeaderText } from "./StockTickerHeaderText";
import { StockTickerOrderList } from "./StockTickerOrderList";
import { StockTickerPositionText } from "./StockTickerPositionText";
import { StockTickerTxButton } from "./StockTickerTxButton";
import { PlaceOrderModal } from "./PlaceOrderModal";

import { Order } from "../Order";
import { Stock } from "../Stock";
import { StockMarketConstants } from "../data/Constants";
import { getBuyTransactionCost, getSellTransactionGain, calculateBuyMaxAmount } from "../StockMarketHelpers";
import { getTradeCommissionWarning } from "../stockGuidance";
import { PositionType, OrderType } from "@enums";
import { placeOrder } from "../StockMarket";
import { buyStock, shortStock, sellStock, sellShort } from "../BuyingAndSelling";

import { Player } from "@player";
import { formatMoney, formatShares } from "../../ui/formatNumber";
import { Money } from "../../ui/React/Money";

import { dialogBoxCreate } from "../../ui/React/DialogBox";
import Box from "@mui/material/Box";
import TextField from "@mui/material/TextField";
import MenuItem from "@mui/material/MenuItem";
import Select, { SelectChangeEvent } from "@mui/material/Select";
import Typography from "@mui/material/Typography";

import ListItemButton from "@mui/material/ListItemButton";
import ListItemText from "@mui/material/ListItemText";
import Paper from "@mui/material/Paper";
import Collapse from "@mui/material/Collapse";
import ExpandMore from "@mui/icons-material/ExpandMore";
import ExpandLess from "@mui/icons-material/ExpandLess";
import { PriceHistoryChart } from "./PriceHistoryChart";

enum SelectorOrderType {
  Market = "Market Order",
  Limit = "Limit Order",
  Stop = "Stop Order",
}

interface IProps {
  orders: Order[];
  rerenderAllTickers: () => void;
  stock: Stock;
}

function parseShareQuantity(raw: string): number {
  const trimmed = raw.trim().replace(/,/g, "");
  if (trimmed === "") {
    return Number.NaN;
  }
  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?$/i.test(trimmed)) {
    return Number.NaN;
  }
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) {
    return Number.NaN;
  }
  return Math.round(parsed);
}

/** Matches OrderProcessing.tsx:57-92 shouldExecuteOrder() 1:1 */
function getOrderTriggerDescription(orderType: OrderType, pos: PositionType): string {
  switch (orderType) {
    case OrderType.LimitBuy:
      return pos === PositionType.Long
        ? "Triggers when stock price falls to or below your target price (<= target)."
        : "Triggers when stock price rises to or above your target price (>= target).";
    case OrderType.LimitSell:
      return pos === PositionType.Long
        ? "Triggers when stock price rises to or above your target price (>= target)."
        : "Triggers when stock price falls to or below your target price (<= target).";
    case OrderType.StopBuy:
      return pos === PositionType.Long
        ? "Triggers when stock price rises to or above your target price (>= target)."
        : "Triggers when stock price falls to or below your target price (<= target).";
    case OrderType.StopSell:
      return pos === PositionType.Long
        ? "Triggers when stock price falls to or below your target price (<= target)."
        : "Triggers when stock price rises to or above your target price (>= target).";
  }
}

/** React Component for a single stock ticker in the Stock Market UI */
export function StockTicker(props: IProps): React.ReactElement {
  const [orderType, setOrderType] = useState(SelectorOrderType.Market);
  const [position, setPosition] = useState(PositionType.Long);
  const [qty, setQty] = useState("");
  const [open, setOpen] = useState(false);
  const [tickerOpen, setTicketOpen] = useState(false);

  const [modalProps, setModalProps] = useState<{
    text: string;
    placeText: string;
    triggerDescription: string;
    place: (n: number) => boolean;
  }>({
    text: "",
    placeText: "",
    triggerDescription: "",
    place: () => false,
  });

  // Whether the player has access to orders besides market orders (limit/stop)
  const canPlaceOrders = Player.bitNodeN === 8 || Player.activeSourceFileLvl(8) >= 3;
  // Whether the player has access to shorting stocks
  const canShort = Player.bitNodeN === 8 || Player.activeSourceFileLvl(8) >= 2;

  const safePosition = !canShort && position === PositionType.Short ? PositionType.Long : position;
  const safeOrderType =
    !canPlaceOrders && orderType !== SelectorOrderType.Market ? SelectorOrderType.Market : orderType;

  useEffect(() => {
    if (safePosition !== position) {
      setPosition(safePosition);
    }
  }, [safePosition, position]);

  useEffect(() => {
    if (safeOrderType !== orderType) {
      setOrderType(safeOrderType);
    }
  }, [safeOrderType, orderType]);

  function getQuantity(): number {
    return parseShareQuantity(qty);
  }

  const stock = props.stock;
  const commission = StockMarketConstants.StockMarketCommission;
  const posLabel = safePosition === PositionType.Long ? "Long" : "Short";
  const parsedQty = getQuantity();
  const validQty = Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : null;
  const hasInvalidQtyInput = qty.trim() !== "" && validQty === null;

  const safeMaxShares = Number.isFinite(stock.maxShares) && stock.maxShares > 0 ? Math.floor(stock.maxShares) : 0;
  const safeLongShares = Number.isFinite(stock.playerShares) && stock.playerShares > 0 ? stock.playerShares : 0;
  const safeShortShares =
    Number.isFinite(stock.playerShortShares) && stock.playerShortShares > 0 ? stock.playerShortShares : 0;
  const ownedSharesInPos = safePosition === PositionType.Long ? safeLongShares : safeShortShares;

  const isMarketOrder = safeOrderType === SelectorOrderType.Market;
  const remainingCapacity = Math.max(0, Math.floor(safeMaxShares - safeLongShares - safeShortShares));
  const buyShareCap = isMarketOrder ? remainingCapacity : safeMaxShares;
  const exceedsBuyCap = validQty !== null && validQty > buyShareCap;

  const buyUnitPrice = safePosition === PositionType.Long ? stock.getAskPrice() : stock.getBidPrice();
  const buyCost = validQty !== null && !exceedsBuyCap ? getBuyTransactionCost(stock, validQty, safePosition) : null;
  const buyCommissionWarning =
    validQty !== null && !exceedsBuyCap ? getTradeCommissionWarning(validQty, buyUnitPrice, false) : null;
  const validOrderCount = Array.isArray(props.orders) ? props.orders.filter((o) => o instanceof Order).length : 0;

  const sellGain =
    validQty !== null && validQty <= ownedSharesInPos ? getSellTransactionGain(stock, validQty, safePosition) : null;
  const sellCommissionWarning =
    validQty !== null && sellGain != null && sellGain > 0
      ? getTradeCommissionWarning(validQty, (sellGain + commission) / validQty, true)
      : null;

  const buyMaxShares = Math.min(calculateBuyMaxAmount(stock, safePosition, Player.money), remainingCapacity);
  const buyMaxCost =
    Number.isFinite(buyMaxShares) && buyMaxShares > 0 ? getBuyTransactionCost(stock, buyMaxShares, safePosition) : null;
  const buyMaxDisabled = !isMarketOrder || !Number.isFinite(buyMaxShares) || buyMaxShares <= 0;

  const sellAllDisabled = !isMarketOrder || ownedSharesInPos <= 0;
  const sellAllGain = ownedSharesInPos > 0 ? getSellTransactionGain(stock, ownedSharesInPos, safePosition) : null;

  function getBuyTransactionCostContent(): JSX.Element | null {
    if (validQty === null) {
      return hasInvalidQtyInput ? <>Enter a valid positive share quantity.</> : null;
    }
    if (exceedsBuyCap) {
      return <>Exceeds share limit ({formatShares(buyShareCap)} max available)</>;
    }
    if (buyCost == null) {
      return null;
    }

    return (
      <>
        Purchasing {formatShares(validQty)} shares ({posLabel}) will cost <Money money={buyCost} />.
        {buyCommissionWarning !== null && (
          <>
            <br />
            {buyCommissionWarning.message}
          </>
        )}
      </>
    );
  }

  function getSellTransactionCostContent(): JSX.Element | null {
    if (validQty === null) {
      return hasInvalidQtyInput ? <>Enter a valid positive share quantity.</> : null;
    }

    if (validQty > ownedSharesInPos) {
      return <>You do not have this many shares in the {posLabel} position</>;
    }

    if (sellGain == null) {
      return null;
    }

    if (sellGain < 0) {
      return (
        <>
          Selling {formatShares(validQty)} shares ({posLabel}) will result in a NET LOSS of{" "}
          {formatMoney(Math.abs(sellGain))} after the {formatMoney(commission)} commission fee!
        </>
      );
    }

    if (sellGain === 0) {
      return (
        <>
          Selling {formatShares(validQty)} shares ({posLabel}) will yield {formatMoney(0)} net — the{" "}
          {formatMoney(commission)} commission fee eats the entire sale!
        </>
      );
    }

    return (
      <>
        Selling {formatShares(validQty)} shares ({posLabel}) will yield <Money money={sellGain} /> after the{" "}
        {formatMoney(commission)} commission fee.
        {sellCommissionWarning !== null && (
          <>
            <br />
            {sellCommissionWarning.message}
          </>
        )}
      </>
    );
  }

  function getBuyMaxTooltipContent(): JSX.Element {
    if (!isMarketOrder) {
      return <>Only available for Market orders</>;
    }
    if (remainingCapacity <= 0) {
      return <>Maximum shares reached ({formatShares(safeMaxShares)} max)</>;
    }
    if (!Number.isFinite(buyMaxShares) || buyMaxShares <= 0 || buyMaxCost == null) {
      return <>Need more cash to buy at least 1 share (includes {formatMoney(commission)} commission)</>;
    }
    return (
      <>
        Buy {formatShares(buyMaxShares)} shares ({posLabel}) for <Money money={buyMaxCost} /> (includes{" "}
        {formatMoney(commission)} commission).
      </>
    );
  }

  function getSellAllTooltipContent(): JSX.Element {
    if (!isMarketOrder) {
      return <>Only available for Market orders</>;
    }
    if (ownedSharesInPos <= 0) {
      return <>You do not own any {posLabel} shares to sell</>;
    }
    if (sellAllGain == null) {
      return <>Sell all {formatShares(ownedSharesInPos)} shares</>;
    }
    if (sellAllGain < 0) {
      return (
        <>
          Selling all {formatShares(ownedSharesInPos)} shares ({posLabel}) will result in a NET LOSS of{" "}
          {formatMoney(Math.abs(sellAllGain))} after the {formatMoney(commission)} commission fee!
        </>
      );
    }
    if (sellAllGain === 0) {
      return (
        <>
          Selling all {formatShares(ownedSharesInPos)} shares ({posLabel}) will yield {formatMoney(0)} net — the{" "}
          {formatMoney(commission)} commission fee eats the entire sale!
        </>
      );
    }
    return (
      <>
        Sell all {formatShares(ownedSharesInPos)} shares ({posLabel}) for <Money money={sellAllGain} /> net (after{" "}
        {formatMoney(commission)} commission).
      </>
    );
  }

  function handleBuyButtonClick(): void {
    const shares = getQuantity();
    if (!Number.isFinite(shares) || shares <= 0) {
      dialogBoxCreate(`Invalid input for quantity (number of shares): ${qty}`);
      return;
    }

    switch (safeOrderType) {
      case SelectorOrderType.Market: {
        if (safePosition === PositionType.Short) {
          shortStock(props.stock, shares);
        } else {
          buyStock(props.stock, shares);
        }
        props.rerenderAllTickers();
        break;
      }
      case SelectorOrderType.Limit: {
        setOpen(true);
        setModalProps({
          text: "Enter the price for your Limit Order",
          placeText: "Place Buy Limit Order",
          triggerDescription: getOrderTriggerDescription(OrderType.LimitBuy, safePosition),
          place: (price: number) => {
            const placed = placeOrder(props.stock, shares, price, OrderType.LimitBuy, safePosition);
            props.rerenderAllTickers();
            return placed;
          },
        });
        break;
      }
      case SelectorOrderType.Stop: {
        setOpen(true);
        setModalProps({
          text: "Enter the price for your Stop Order",
          placeText: "Place Buy Stop Order",
          triggerDescription: getOrderTriggerDescription(OrderType.StopBuy, safePosition),
          place: (price: number) => {
            const placed = placeOrder(props.stock, shares, price, OrderType.StopBuy, safePosition);
            props.rerenderAllTickers();
            return placed;
          },
        });
        break;
      }
      default:
        break;
    }
  }

  function handleBuyMaxButtonClick(): void {
    const playerMoney: number = Player.money;

    const currentStock = props.stock;
    const maxCap =
      Number.isFinite(currentStock.maxShares) && currentStock.maxShares > 0 ? Math.floor(currentStock.maxShares) : 0;
    const curLong =
      Number.isFinite(currentStock.playerShares) && currentStock.playerShares > 0 ? currentStock.playerShares : 0;
    const curShort =
      Number.isFinite(currentStock.playerShortShares) && currentStock.playerShortShares > 0
        ? currentStock.playerShortShares
        : 0;
    const cap = Math.max(0, Math.floor(maxCap - curLong - curShort));
    let maxShares = calculateBuyMaxAmount(currentStock, safePosition, playerMoney);
    maxShares = Math.min(maxShares, cap);

    switch (safeOrderType) {
      case SelectorOrderType.Market: {
        if (!Number.isFinite(maxShares) || maxShares <= 0) {
          return;
        }
        if (safePosition === PositionType.Short) {
          shortStock(currentStock, maxShares);
        } else {
          buyStock(currentStock, maxShares);
        }
        props.rerenderAllTickers();
        break;
      }
      default: {
        dialogBoxCreate(`ERROR: 'Buy Max' only works for Market Orders`);
        break;
      }
    }
  }

  function handleOrderTypeChange(e: SelectChangeEvent): void {
    const val = e.target.value;

    // The select value returns a string. Afaik TypeScript doesn't make it easy
    // to convert that string back to an enum type so we'll just do this for now
    switch (val) {
      case SelectorOrderType.Limit:
        setOrderType(SelectorOrderType.Limit);
        break;
      case SelectorOrderType.Stop:
        setOrderType(SelectorOrderType.Stop);
        break;
      case SelectorOrderType.Market:
      default:
        setOrderType(SelectorOrderType.Market);
    }
  }

  function handlePositionTypeChange(e: SelectChangeEvent): void {
    const val = e.target.value;

    if (val === PositionType.Short) {
      setPosition(PositionType.Short);
    } else {
      setPosition(PositionType.Long);
    }
  }

  function handleQuantityChange(e: React.ChangeEvent<HTMLInputElement>): void {
    setQty(e.target.value);
  }

  function handleSellButtonClick(): void {
    const shares = getQuantity();
    if (!Number.isFinite(shares) || shares <= 0) {
      dialogBoxCreate(`Invalid input for quantity (number of shares): ${qty}`);
      return;
    }

    switch (safeOrderType) {
      case SelectorOrderType.Market: {
        if (safePosition === PositionType.Short) {
          sellShort(props.stock, shares);
        } else {
          sellStock(props.stock, shares);
        }
        props.rerenderAllTickers();
        break;
      }
      case SelectorOrderType.Limit: {
        setOpen(true);
        setModalProps({
          text: "Enter the price for your Limit Order",
          placeText: "Place Sell Limit Order",
          triggerDescription: getOrderTriggerDescription(OrderType.LimitSell, safePosition),
          place: (price: number) => {
            const placed = placeOrder(props.stock, shares, price, OrderType.LimitSell, safePosition);
            props.rerenderAllTickers();
            return placed;
          },
        });
        break;
      }
      case SelectorOrderType.Stop: {
        setOpen(true);
        setModalProps({
          text: "Enter the price for your Stop Order",
          placeText: "Place Sell Stop Order",
          triggerDescription: getOrderTriggerDescription(OrderType.StopSell, safePosition),
          place: (price: number) => {
            const placed = placeOrder(props.stock, shares, price, OrderType.StopSell, safePosition);
            props.rerenderAllTickers();
            return placed;
          },
        });
        break;
      }
      default:
        break;
    }
  }

  function handleSellAllButtonClick(): void {
    const currentStock = props.stock;

    switch (safeOrderType) {
      case SelectorOrderType.Market: {
        if (safePosition === PositionType.Short) {
          sellShort(currentStock, currentStock.playerShortShares);
        } else {
          sellStock(currentStock, currentStock.playerShares);
        }
        props.rerenderAllTickers();
        break;
      }
      default: {
        dialogBoxCreate(`ERROR: 'Sell All' only works for Market Orders`);
        break;
      }
    }
  }

  return (
    <Box component={Paper}>
      <ListItemButton onClick={() => setTicketOpen((old) => !old)}>
        <ListItemText primary={<StockTickerHeaderText stock={props.stock} orderCount={validOrderCount} />} />
        {tickerOpen ? <ExpandLess color="primary" /> : <ExpandMore color="primary" />}
      </ListItemButton>
      <Collapse in={tickerOpen} unmountOnExit>
        <Box sx={{ mx: 4, pb: 1.5 }}>
          <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 0.75, mt: 0.5 }}>
            <TextField onChange={handleQuantityChange} placeholder="Quantity (Shares)" value={qty} />
            <Select onChange={handlePositionTypeChange} value={safePosition}>
              <MenuItem value={PositionType.Long}>Long</MenuItem>
              {canShort && <MenuItem value={PositionType.Short}>Short</MenuItem>}
            </Select>
            <Select onChange={handleOrderTypeChange} value={safeOrderType}>
              <MenuItem value={SelectorOrderType.Market}>{SelectorOrderType.Market}</MenuItem>
              {canPlaceOrders && <MenuItem value={SelectorOrderType.Limit}>{SelectorOrderType.Limit}</MenuItem>}
              {canPlaceOrders && <MenuItem value={SelectorOrderType.Stop}>{SelectorOrderType.Stop}</MenuItem>}
            </Select>

            <StockTickerTxButton onClick={handleBuyButtonClick} text={"Buy"} tooltip={getBuyTransactionCostContent()} />
            <StockTickerTxButton
              onClick={handleSellButtonClick}
              text={"Sell"}
              tooltip={getSellTransactionCostContent()}
            />
            <StockTickerTxButton
              disabled={buyMaxDisabled}
              onClick={handleBuyMaxButtonClick}
              text={"Buy MAX"}
              tooltip={getBuyMaxTooltipContent()}
            />
            <StockTickerTxButton
              disabled={sellAllDisabled}
              onClick={handleSellAllButtonClick}
              text={"Sell ALL"}
              tooltip={getSellAllTooltipContent()}
            />
          </Box>

          {hasInvalidQtyInput && (
            <Typography variant="body2" sx={{ color: "error.main", mt: 0.5 }}>
              Enter a valid positive number of shares.
            </Typography>
          )}

          {validQty !== null && (exceedsBuyCap || buyCost != null || sellGain != null) && (
            <Box sx={{ mt: 0.5, mb: 0.5, display: "flex", flexDirection: "column", gap: 0.25 }}>
              {exceedsBuyCap ? (
                <Typography variant="body2" sx={{ color: "warning.main" }}>
                  Buy limit ({posLabel}): Exceeds share limit ({formatShares(buyShareCap)} max available).
                </Typography>
              ) : (
                buyCost != null && (
                  <Typography variant="body2" color="secondary">
                    Buy preview ({formatShares(validQty)} {posLabel}): <Money money={buyCost} />
                    {buyCommissionWarning !== null && (
                      <Box component="span" sx={{ color: "warning.main", ml: 1 }}>
                        — {buyCommissionWarning.message}
                      </Box>
                    )}
                  </Typography>
                )
              )}
              {sellGain != null &&
                (sellGain < 0 ? (
                  <Typography variant="body2" sx={{ color: "error.main", fontWeight: 600 }}>
                    Sell warning ({formatShares(validQty)} {posLabel}): NET LOSS of {formatMoney(Math.abs(sellGain))}{" "}
                    after {formatMoney(commission)} commission!
                  </Typography>
                ) : sellGain === 0 ? (
                  <Typography variant="body2" sx={{ color: "warning.main", fontWeight: 600 }}>
                    Sell warning ({formatShares(validQty)} {posLabel}): yields {formatMoney(0)} net — the{" "}
                    {formatMoney(commission)} commission fee eats the entire sale!
                  </Typography>
                ) : (
                  <Typography variant="body2" color="secondary">
                    Sell preview ({formatShares(validQty)} {posLabel}): <Money money={sellGain} /> net
                    {sellCommissionWarning !== null && (
                      <Box component="span" sx={{ color: "warning.main", ml: 1 }}>
                        — {sellCommissionWarning.message}
                      </Box>
                    )}
                  </Typography>
                ))}
            </Box>
          )}

          <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, mt: 0.75 }}>
            <Box>
              <StockTickerPositionText stock={props.stock} />
              <StockTickerOrderList
                orders={props.orders}
                rerenderAllTickers={props.rerenderAllTickers}
                stock={props.stock}
              />
            </Box>
            <Box sx={{ flex: "1 1 450px" }}>
              <PriceHistoryChart stock={props.stock} />
            </Box>
          </Box>

          <PlaceOrderModal
            currentPrice={props.stock.price}
            triggerDescription={modalProps.triggerDescription}
            text={modalProps.text}
            placeText={modalProps.placeText}
            place={modalProps.place}
            open={open}
            onClose={() => setOpen(false)}
          />
        </Box>
      </Collapse>
    </Box>
  );
}
