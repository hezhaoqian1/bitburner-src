/**
 * React component for the Stock Market UI. This component displays
 * general information about the stock market, buttons for the various purchases,
 * and a link to the documentation (Investopedia)
 */
import React, { useState } from "react";

import {
  canAffordStockMarketCost,
  getStockMarket4SDataCost,
  getStockMarket4STixApiCost,
  getStockMarketTixApiCost,
  getStockMarketWseCost,
} from "../StockMarketCosts";

import { StockMarketConstants } from "../data/Constants";
import { Player } from "@player";
import { getTotalOwnedSourceFileLevels } from "../../BitNode/bitnodeGuidance";
import { formatMoney } from "../../ui/formatNumber";
import { Money } from "../../ui/React/Money";
import { initStockMarket, isStockMarketInitialized } from "../StockMarket";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import Tooltip from "@mui/material/Tooltip";
import IconButton from "@mui/material/IconButton";
import HelpIcon from "@mui/icons-material/Help";
import CheckIcon from "@mui/icons-material/Check";
import { StaticModal } from "../../ui/React/StaticModal";
import { FactionName } from "@enums";

interface IProps {
  rerender: () => void;
}

function getInsufficientMoneyTooltip(cost: number): string {
  if (typeof Player.money === "number" && Number.isFinite(Player.money) && Number.isFinite(cost) && cost >= 0) {
    const deficit = Math.max(0, cost - Player.money);
    if (Number.isFinite(deficit) && deficit > 0) {
      return `You do not have enough money (Need ${formatMoney(deficit)} more)`;
    }
  }
  return "You do not have enough money";
}

function StockMarketPurchaseCost(props: { cost: number }): React.ReactElement {
  if (!Number.isFinite(props.cost) || props.cost < 0 || typeof Player.money !== "number") {
    return <span>{formatMoney(props.cost)}</span>;
  }
  return <Money money={props.cost} forPurchase={true} />;
}

function Purchase4SMarketDataTixApiAccessButton(props: IProps): React.ReactElement {
  function purchase4SMarketDataTixApiAccess(): void {
    if (Player.has4SDataTixApi) {
      return;
    }
    if (Player.bitNodeOptions.disable4SData) {
      return;
    }
    if (!Player.hasTixApiAccess) {
      return;
    }
    const cost = getStockMarket4STixApiCost();
    if (!canAffordStockMarketCost(cost)) {
      return;
    }
    Player.has4SDataTixApi = true;
    Player.loseMoney(cost, "stock");
    props.rerender();
  }

  if (Player.has4SDataTixApi) {
    return (
      <Typography>
        4S Market Data TIX API Access <CheckIcon />
      </Typography>
    );
  }
  const cost = getStockMarket4STixApiCost();
  const canAfford = canAffordStockMarketCost(cost);
  let tooltipTitle = "Lets you access 4S Market Data through Netscript";
  if (Player.bitNodeOptions.disable4SData) {
    tooltipTitle = "4S Market Data is disabled in advanced BitNode options";
  } else if (!Player.hasTixApiAccess) {
    tooltipTitle = "Requires TIX API Access";
  } else if (!canAfford) {
    tooltipTitle = getInsufficientMoneyTooltip(cost);
  }
  return (
    <Tooltip title={<Typography>{tooltipTitle}</Typography>}>
      <span>
        <Button
          disabled={Player.bitNodeOptions.disable4SData || !Player.hasTixApiAccess || !canAfford}
          onClick={purchase4SMarketDataTixApiAccess}
        >
          Buy 4S Market Data TIX API Access -&nbsp;
          <StockMarketPurchaseCost cost={cost} />
        </Button>
      </span>
    </Tooltip>
  );
}

function PurchaseWseAccountButton(props: IProps): React.ReactElement {
  if (Player.hasWseAccount) {
    return (
      <Typography>
        WSE Account <CheckIcon />
      </Typography>
    );
  }
  function purchaseWseAccount(): void {
    if (Player.hasWseAccount) {
      return;
    }
    const cost = getStockMarketWseCost();
    if (!canAffordStockMarketCost(cost)) {
      return;
    }
    Player.hasWseAccount = true;
    if (!isStockMarketInitialized()) {
      initStockMarket();
    }
    Player.loseMoney(cost, "stock");
    props.rerender();
  }

  const cost = getStockMarketWseCost();
  const canAfford = canAffordStockMarketCost(cost);
  let tooltipTitle = "Lets you trade stock via UI";
  if (!canAfford) {
    tooltipTitle = getInsufficientMoneyTooltip(cost);
  }
  return (
    <>
      <Typography>If you want to trade via Stock Market dashboard (UI), you must purchase a WSE account.</Typography>
      <Tooltip title={<Typography>{tooltipTitle}</Typography>}>
        <span>
          <Button disabled={!canAfford} onClick={purchaseWseAccount}>
            Buy WSE Account -&nbsp;
            <StockMarketPurchaseCost cost={cost} />
          </Button>
        </span>
      </Tooltip>
    </>
  );
}

function PurchaseTixApiAccessButton(props: IProps): React.ReactElement {
  function purchaseTixApiAccess(): void {
    if (Player.hasTixApiAccess) {
      return;
    }
    const cost = getStockMarketTixApiCost();
    if (!canAffordStockMarketCost(cost)) {
      return;
    }
    Player.hasTixApiAccess = true;
    if (!isStockMarketInitialized()) {
      initStockMarket();
    }
    Player.loseMoney(cost, "stock");
    props.rerender();
  }

  if (Player.hasTixApiAccess) {
    return (
      <Typography>
        TIX API Access <CheckIcon />
      </Typography>
    );
  }
  const cost = getStockMarketTixApiCost();
  const canAfford = canAffordStockMarketCost(cost);
  let tooltipTitle = "Lets you trade stock via NS APIs";
  if (!canAfford) {
    tooltipTitle = getInsufficientMoneyTooltip(cost);
  }
  return (
    <>
      <Typography>
        TIX, short for Trade Information eXchange, is the communications protocol used by the WSE. Purchasing access to
        the TIX API lets you write code to create your own algorithmic/automated trading strategies.
      </Typography>
      <Typography>If you want to trade via NS APIs, you must purchase TIX API access.</Typography>
      <Tooltip title={<Typography>{tooltipTitle}</Typography>}>
        <span>
          <Button disabled={!canAfford} onClick={purchaseTixApiAccess}>
            Buy Trade Information eXchange (TIX) API Access -&nbsp;
            <StockMarketPurchaseCost cost={cost} />
          </Button>
        </span>
      </Tooltip>
    </>
  );
}

function Purchase4SMarketDataButton(props: IProps): React.ReactElement {
  function purchase4SMarketData(): void {
    if (Player.has4SData) {
      return;
    }
    if (Player.bitNodeOptions.disable4SData) {
      return;
    }
    if (!Player.hasWseAccount) {
      return;
    }
    const cost = getStockMarket4SDataCost();
    if (!canAffordStockMarketCost(cost)) {
      return;
    }
    Player.has4SData = true;
    Player.loseMoney(cost, "stock");
    props.rerender();
  }
  if (Player.has4SData) {
    return (
      <Typography>
        4S Market Data UI Access <CheckIcon />
      </Typography>
    );
  }
  const cost = getStockMarket4SDataCost();
  const canAfford = canAffordStockMarketCost(cost);
  let tooltipTitle = "Lets you view additional pricing and volatility information about stocks";
  if (Player.bitNodeOptions.disable4SData) {
    tooltipTitle = "4S Market Data is disabled in advanced BitNode options";
  } else if (!Player.hasWseAccount) {
    tooltipTitle = "Requires WSE Account";
  } else if (!canAfford) {
    tooltipTitle = getInsufficientMoneyTooltip(cost);
  }
  return (
    <Tooltip title={<Typography>{tooltipTitle}</Typography>}>
      <span>
        <Button
          disabled={Player.bitNodeOptions.disable4SData || !Player.hasWseAccount || !canAfford}
          onClick={purchase4SMarketData}
        >
          Buy 4S Market Data Access -&nbsp;
          <StockMarketPurchaseCost cost={cost} />
        </Button>
      </span>
    </Tooltip>
  );
}

export function InfoAndPurchases(props: IProps): React.ReactElement {
  const [helpOpen, setHelpOpen] = useState(false);
  const commission = StockMarketConstants.StockMarketCommission;
  const roundTripCommission = commission * 2;
  const fourSDataCost = getStockMarket4SDataCost();
  const fourSCostSuffix =
    Number.isFinite(fourSDataCost) && fourSDataCost >= 0 ? ` (${formatMoney(fourSDataCost)})` : "";
  const hasActiveSf8 = Player.activeSourceFileLvl(8) > 0;
  const ownsSf8 = Player.sourceFileLvl(8) > 0;
  const knowsBitverse =
    hasActiveSf8 ||
    ownsSf8 ||
    Array.from(Player.activeSourceFiles.values()).some((lvl) => lvl > 0) ||
    getTotalOwnedSourceFileLevels(Player.sourceFiles) > 0;
  return (
    <>
      <Typography variant="h4">Welcome to the World Stock Exchange (WSE)!</Typography>

      <Typography variant="h5" color="primary">
        WSE Account
      </Typography>
      <PurchaseWseAccountButton {...props} />

      <Typography variant="h5" color="primary">
        Trade Information eXchange (TIX) API
      </Typography>
      <PurchaseTixApiAccessButton {...props} />

      <Typography variant="h5" color="primary">
        {FactionName.FourSigma} (4S) Market Data Feed
      </Typography>
      <Typography>
        {FactionName.FourSigma}'s (4S) Market Data Feed provides information about stocks that will help your trading
        strategies.
        <IconButton onClick={() => setHelpOpen(true)}>
          <HelpIcon />
        </IconButton>
      </Typography>
      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, my: 0.5 }}>
        <Purchase4SMarketDataButton {...props} />
        <Purchase4SMarketDataTixApiAccessButton {...props} />
      </Box>

      <Typography>
        Commission Fees: Every transaction you make has a{" "}
        <Money money={StockMarketConstants.StockMarketCommission} forPurchase={true} /> commission fee.
      </Typography>
      <Typography variant="body2" sx={{ mt: 0.75, maxWidth: "75ch", color: "warning.main" }}>
        Tip: Commission is {formatMoney(commission)} on every buy AND every sell ({formatMoney(roundTripCommission)}{" "}
        round-trip) plus the Bid-Ask spread. Avoid tiny trades — keep spare trading capital well above commission costs.
      </Typography>
      {!Player.has4SData && !Player.bitNodeOptions.disable4SData && (
        <Typography variant="body2" color="secondary" sx={{ mt: 0.5, maxWidth: "75ch" }}>
          Without 4S Market Data, the WSE Account only shows prices (no Forecast or Volatility). Consider waiting until
          you have spare capital or 4S Market Data UI{fourSCostSuffix}; 4S TIX API is only needed for automated trading
          scripts.
        </Typography>
      )}
      <br />
      <Typography>
        WARNING: When you reset after installing Augmentations, the Stock Market is reset. You will retain your WSE
        Account, access to the TIX API, and 4S Market Data access. However, all of your stock positions are lost, so
        make sure to sell your stocks before installing Augmentations!
        {hasActiveSf8
          ? " (Changing BitNodes resets 4S Market Data access, while SF-8 keeps WSE Account & TIX API.)"
          : ownsSf8
          ? " (Changing BitNodes resets 4S Market Data access; WSE Account & TIX API are kept whenever SF-8 is active.)"
          : knowsBitverse
          ? " (Changing BitNodes resets WSE/TIX/4S access as well.)"
          : ""}
      </Typography>
      <StaticModal open={helpOpen} onClose={() => setHelpOpen(false)}>
        <Typography>
          Access to the 4S Market Data feed will display two additional pieces of information about each stock: Price
          Forecast & Volatility
          <br />
          <br />
          Price Forecast indicates the probability the stock has of increasing or decreasing. A '+' forecast means the
          stock has a higher chance of increasing than decreasing, and a '-' means the opposite. The number of '+/-'
          symbols is used to illustrate the magnitude of these probabilities. For example, '+++' means that the stock
          has a significantly higher chance of increasing than decreasing, while '+' means that the stock only has a
          slightly higher chance of increasing than decreasing.
          <br />
          <br />
          Volatility represents the maximum percentage by which a stock's price can change every tick (a tick occurs
          every few seconds while the game is running).
          <br />
          <br />A stock's price forecast can change over time. This is also affected by volatility. The more volatile a
          stock is, the more its price forecast will change.
        </Typography>
      </StaticModal>
    </>
  );
}
