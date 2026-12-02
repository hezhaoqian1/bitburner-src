/**
 * React Component for displaying Player info and stats on the Hacknet Node UI.
 * This includes:
 * - Player's money
 * - Player's production from Hacknet Nodes
 */
import React from "react";

import { hasHacknetServers } from "../HacknetHelpers";
import { HacknetServerConstants } from "../data/Constants";
import { getHashCapacityStatus } from "../hacknetGuidance";
import { Player } from "@player";
import { Money } from "../../ui/React/Money";
import { MoneyRate } from "../../ui/React/MoneyRate";
import { HashRate } from "../../ui/React/HashRate";
import { Hashes } from "../../ui/React/Hashes";
import { Paper, Tooltip, Typography } from "@mui/material";
import { StatsTable } from "../../ui/React/StatsTable";
import { convertTimeMsToTimeElapsedString } from "../../utils/StringHelperFunctions";

const MAX_DISPLAY_PAYBACK_MS = 1e15;

interface IProps {
  totalProduction: number;
}

export function PlayerInfo(props: IProps): React.ReactElement {
  const hasServers = hasHacknetServers();
  const rawSpent = -Player.moneySourceA.hacknet_expenses;
  const moneySpent = Number.isFinite(rawSpent) && rawSpent > 0 ? rawSpent : 0;
  const rawProduced = Player.moneySourceA.hacknet;
  const moneyProduced = Number.isFinite(rawProduced) ? rawProduced : 0;
  const safeProduction =
    Number.isFinite(props.totalProduction) && props.totalProduction > 0 ? props.totalProduction : 0;

  const rows: React.ReactNode[][] = [];
  if (hasServers) {
    rows.push(["Servers:", `${Player.hacknetNodes.length} / ${HacknetServerConstants.MaxServers}`]);
  } else {
    rows.push(["Nodes:", `${Player.hacknetNodes.length}`]);
  }
  rows.push(["Money Spent:", <Money key="money" money={moneySpent} />]);
  rows.push(["Money Produced:", <Money key="moneyProduced" money={moneyProduced} />]);

  let showOverflowBanner = false;
  if (hasServers) {
    const hashStatus = getHashCapacityStatus(Player.hashManager.hashes, Player.hashManager.capacity, safeProduction);
    showOverflowBanner = hashStatus.isFull;
    const fillPct = Math.round(hashStatus.fillRatio * 100);
    const timeToFullText =
      hashStatus.secondsToFull !== null && hashStatus.secondsToFull * 1000 <= MAX_DISPLAY_PAYBACK_MS
        ? ` · full in ~${convertTimeMsToTimeElapsedString(hashStatus.secondsToFull * 1000)}`
        : "";

    rows.push([
      "Hashes:",
      <span key="hashes">
        <Hashes hashes={hashStatus.hashes} /> / <Hashes hashes={hashStatus.capacity} />
        {hashStatus.capacity > 0 && (
          <Typography component="span" variant="body2" color="secondary" sx={{ ml: 0.75 }}>
            ({fillPct}%{timeToFullText})
          </Typography>
        )}
      </span>,
    ]);
    rows.push([
      "Hash Rate:",
      <Tooltip
        key="moneyRate"
        title={
          <Typography>
            <MoneyRate money={hashStatus.cashPerSecEquivalent} /> if sold for money
          </Typography>
        }
      >
        <span>
          <HashRate key="hashRate" hashes={safeProduction} />
          <Typography component="span" variant="body2" color="secondary" sx={{ ml: 0.75 }}>
            (≈ <MoneyRate money={hashStatus.cashPerSecEquivalent} /> as Sell for Money)
          </Typography>
        </span>
      </Tooltip>,
    ]);
  } else {
    rows.push(["Production Rate:", <MoneyRate key="moneyRate" money={safeProduction} />]);
    if (moneySpent > 0) {
      if (moneyProduced >= moneySpent) {
        rows.push([
          "Break-even:",
          <Typography key="breakeven" component="span" sx={{ color: "success.main" }}>
            Broken even!
          </Typography>,
        ]);
      } else if (safeProduction > 0) {
        const remainingMs = ((moneySpent - moneyProduced) / safeProduction) * 1000;
        if (Number.isFinite(remainingMs) && remainingMs > 0 && remainingMs <= MAX_DISPLAY_PAYBACK_MS) {
          rows.push(["Break-even:", <span key="breakeven">~{convertTimeMsToTimeElapsedString(remainingMs)}</span>]);
        }
      }
    }
  }

  return (
    <Paper sx={{ display: "inline-block", padding: "0.5em 1em", margin: "0.5em 0", maxWidth: "100%" }}>
      <Typography variant="h6">Hacknet Summary</Typography>
      <StatsTable rows={rows} textAlign="left" />
      {showOverflowBanner && (
        <Typography variant="body2" sx={{ color: "warning.main", fontWeight: 600, mt: 0.75 }}>
          Full — overflow auto-selling for money; upgrade Cache to save for pricier upgrades.
        </Typography>
      )}
    </Paper>
  );
}
