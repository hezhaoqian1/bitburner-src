/**
 * React Component for the Hacknet Node UI.
 * This Component displays the panel for a single Hacknet Node
 */
import React from "react";

import { HacknetNodeConstants } from "../data/Constants";
import {
  getMaxNumberLevelUpgrades,
  getMaxNumberRamUpgrades,
  getMaxNumberCoreUpgrades,
  purchaseLevelUpgrade,
  purchaseRamUpgrade,
  purchaseCoreUpgrade,
} from "../HacknetHelpers";

import { Player } from "@player";
import { HacknetNode } from "../HacknetNode";

import { Money } from "../../ui/React/Money";
import { MoneyRate } from "../../ui/React/MoneyRate";

import Typography from "@mui/material/Typography";
import Grid from "@mui/material/Grid";
import Paper from "@mui/material/Paper";
import Button from "@mui/material/Button";
import { TableCell } from "../../ui/React/Table";
import TableBody from "@mui/material/TableBody";
import Table from "@mui/material/Table";
import TableRow from "@mui/material/TableRow";
import Tooltip from "@mui/material/Tooltip";
import { formatMoney, formatRam } from "../../ui/formatNumber";
import { calculateMoneyGainRate } from "../formulas/HacknetNodes";
import { convertTimeMsToTimeElapsedString } from "../../utils/StringHelperFunctions";

const MAX_DISPLAY_PAYBACK_MS = 1e15;

export function formatHacknetPayback(cost: number, rateIncrease: number): string | null {
  if (!Number.isFinite(cost) || !Number.isFinite(rateIncrease) || cost <= 0 || rateIncrease <= 0) {
    return null;
  }
  const paybackMs = (cost / rateIncrease) * 1000;
  if (!Number.isFinite(paybackMs) || paybackMs <= 0 || paybackMs > MAX_DISPLAY_PAYBACK_MS) {
    return null;
  }
  return convertTimeMsToTimeElapsedString(paybackMs);
}

function formatUnaffordableNote(cost: number): string {
  const deficit = cost - Player.money;
  if (Number.isFinite(deficit) && deficit > 0) {
    return `Not enough money (need ${formatMoney(deficit)} more)`;
  }
  return "Not enough money";
}

interface IProps {
  node: HacknetNode;
  purchaseMultiplier: number | "MAX";
  rerender: () => void;
  cardSignature?: string;
}

export function computeHacknetNodeCardSignature(
  node: HacknetNode,
  purchaseMult: number | "MAX",
): { immediate: string; slow: string; cardSignature: string } {
  const hasFiniteMoney = Number.isFinite(Player.money) && Player.money > 0;
  let lvlState: string;
  if (node.level >= HacknetNodeConstants.MaxLevel) {
    lvlState = "M";
  } else if (purchaseMult === "MAX") {
    lvlState = String(hasFiniteMoney ? getMaxNumberLevelUpgrades(node, HacknetNodeConstants.MaxLevel) : 0);
  } else {
    const count = Math.max(1, Math.min(HacknetNodeConstants.MaxLevel - node.level, purchaseMult));
    const cost = node.calculateLevelUpgradeCost(count, Player.mults.hacknet_node_level_cost);
    lvlState = Player.canAfford(cost) ? "1" : "0";
  }

  let ramState: string;
  if (node.ram >= HacknetNodeConstants.MaxRam) {
    ramState = "M";
  } else if (purchaseMult === "MAX") {
    ramState = String(hasFiniteMoney ? getMaxNumberRamUpgrades(node, HacknetNodeConstants.MaxRam) : 0);
  } else {
    const levelsToMax = Math.round(Math.log2(HacknetNodeConstants.MaxRam / node.ram));
    const count = Math.max(1, Math.min(levelsToMax, purchaseMult));
    const cost = node.calculateRamUpgradeCost(count, Player.mults.hacknet_node_ram_cost);
    ramState = Player.canAfford(cost) ? "1" : "0";
  }

  let coreState: string;
  if (node.cores >= HacknetNodeConstants.MaxCores) {
    coreState = "M";
  } else if (purchaseMult === "MAX") {
    coreState = String(hasFiniteMoney ? getMaxNumberCoreUpgrades(node, HacknetNodeConstants.MaxCores) : 0);
  } else {
    const count = Math.max(1, Math.min(HacknetNodeConstants.MaxCores - node.cores, purchaseMult));
    const cost = node.calculateCoreUpgradeCost(count, Player.mults.hacknet_node_core_cost);
    coreState = Player.canAfford(cost) ? "1" : "0";
  }

  const immediate =
    `${node.name}:${node.level}:${node.ram}:${node.cores}:${node.moneyGainRatePerSecond}:${purchaseMult}:` +
    `${Player.mults.hacknet_node_money}:${Player.mults.hacknet_node_level_cost}:` +
    `${Player.mults.hacknet_node_ram_cost}:${Player.mults.hacknet_node_core_cost}:` +
    `${lvlState}:${ramState}:${coreState}`;
  const slow = `${Math.floor(node.totalMoneyGenerated)}`;
  return { immediate, slow, cardSignature: `${immediate}|${slow}` };
}

function HacknetNodeElemImpl(props: IProps): React.ReactElement {
  const node = props.node;
  const purchaseMult = props.purchaseMultiplier;
  const rerender = props.rerender;
  const hasFiniteMoney = Number.isFinite(Player.money) && Player.money > 0;

  // Upgrade Level Button
  let upgradeLevelButton;
  if (node.level >= HacknetNodeConstants.MaxLevel) {
    upgradeLevelButton = <Button disabled>MAX LEVEL</Button>;
  } else {
    let displayCount = 1;
    let isUnaffordable = false;
    if (purchaseMult === "MAX") {
      const maxUpgrades = hasFiniteMoney ? getMaxNumberLevelUpgrades(node, HacknetNodeConstants.MaxLevel) : 0;
      if (maxUpgrades <= 0) {
        displayCount = 1;
        isUnaffordable = true;
      } else {
        displayCount = maxUpgrades;
      }
    } else {
      const levelsToMax = HacknetNodeConstants.MaxLevel - node.level;
      displayCount = Math.max(1, Math.min(levelsToMax, purchaseMult));
    }

    const increase =
      calculateMoneyGainRate(node.level + displayCount, node.ram, node.cores, Player.mults.hacknet_node_money) -
      node.moneyGainRatePerSecond;
    const upgradeLevelCost = node.calculateLevelUpgradeCost(displayCount, Player.mults.hacknet_node_level_cost);
    const disabled = isUnaffordable || !Player.canAfford(upgradeLevelCost);
    const levelPayback = formatHacknetPayback(upgradeLevelCost, increase);
    upgradeLevelButton = (
      <Tooltip
        title={
          <Typography component="div">
            +<MoneyRate money={increase} />
            {levelPayback ? ` (Payback: ~${levelPayback})` : ""}
            {disabled && (
              <>
                <br />
                {formatUnaffordableNote(upgradeLevelCost)}
              </>
            )}
          </Typography>
        }
      >
        <span>
          <Button disabled={disabled} onClick={upgradeLevelOnClick}>
            +{displayCount} -&nbsp;
            <Money money={upgradeLevelCost} forPurchase={true} />
          </Button>
        </span>
      </Tooltip>
    );
  }
  function upgradeLevelOnClick(): void {
    const numUpgrades =
      purchaseMult === "MAX"
        ? hasFiniteMoney
          ? getMaxNumberLevelUpgrades(node, HacknetNodeConstants.MaxLevel)
          : 0
        : purchaseMult;
    if (numUpgrades <= 0) return;
    purchaseLevelUpgrade(node, numUpgrades);
    rerender();
  }

  let upgradeRAMButton;
  if (node.ram >= HacknetNodeConstants.MaxRam) {
    upgradeRAMButton = <Button disabled>MAX RAM</Button>;
  } else {
    let displayCount = 1;
    let isUnaffordable = false;
    if (purchaseMult === "MAX") {
      const maxUpgrades = hasFiniteMoney ? getMaxNumberRamUpgrades(node, HacknetNodeConstants.MaxRam) : 0;
      if (maxUpgrades <= 0) {
        displayCount = 1;
        isUnaffordable = true;
      } else {
        displayCount = maxUpgrades;
      }
    } else {
      const levelsToMax = Math.round(Math.log2(HacknetNodeConstants.MaxRam / node.ram));
      displayCount = Math.max(1, Math.min(levelsToMax, purchaseMult));
    }

    const increase =
      calculateMoneyGainRate(
        node.level,
        node.ram * Math.pow(2, displayCount),
        node.cores,
        Player.mults.hacknet_node_money,
      ) - node.moneyGainRatePerSecond;
    const upgradeRamCost = node.calculateRamUpgradeCost(displayCount, Player.mults.hacknet_node_ram_cost);
    const disabled = isUnaffordable || !Player.canAfford(upgradeRamCost);
    const ramPayback = formatHacknetPayback(upgradeRamCost, increase);
    upgradeRAMButton = (
      <Tooltip
        title={
          <Typography component="div">
            +<MoneyRate money={increase} />
            {ramPayback ? ` (Payback: ~${ramPayback})` : ""}
            {disabled && (
              <>
                <br />
                {formatUnaffordableNote(upgradeRamCost)}
              </>
            )}
          </Typography>
        }
      >
        <span>
          <Button disabled={disabled} onClick={upgradeRamOnClick}>
            +{displayCount} -&nbsp;
            <Money money={upgradeRamCost} forPurchase={true} />
          </Button>
        </span>
      </Tooltip>
    );
  }
  function upgradeRamOnClick(): void {
    const numUpgrades =
      purchaseMult === "MAX"
        ? hasFiniteMoney
          ? getMaxNumberRamUpgrades(node, HacknetNodeConstants.MaxRam)
          : 0
        : purchaseMult;
    if (numUpgrades <= 0) return;
    purchaseRamUpgrade(node, numUpgrades);
    rerender();
  }

  function upgradeCoresOnClick(): void {
    const numUpgrades =
      purchaseMult === "MAX"
        ? hasFiniteMoney
          ? getMaxNumberCoreUpgrades(node, HacknetNodeConstants.MaxCores)
          : 0
        : purchaseMult;
    if (numUpgrades <= 0) return;
    purchaseCoreUpgrade(node, numUpgrades);
    rerender();
  }
  let upgradeCoresButton;
  if (node.cores >= HacknetNodeConstants.MaxCores) {
    upgradeCoresButton = <Button disabled>MAX CORES</Button>;
  } else {
    let displayCount = 1;
    let isUnaffordable = false;
    if (purchaseMult === "MAX") {
      const maxUpgrades = hasFiniteMoney ? getMaxNumberCoreUpgrades(node, HacknetNodeConstants.MaxCores) : 0;
      if (maxUpgrades <= 0) {
        displayCount = 1;
        isUnaffordable = true;
      } else {
        displayCount = maxUpgrades;
      }
    } else {
      const levelsToMax = HacknetNodeConstants.MaxCores - node.cores;
      displayCount = Math.max(1, Math.min(levelsToMax, purchaseMult));
    }

    const increase =
      calculateMoneyGainRate(node.level, node.ram, node.cores + displayCount, Player.mults.hacknet_node_money) -
      node.moneyGainRatePerSecond;
    const upgradeCoreCost = node.calculateCoreUpgradeCost(displayCount, Player.mults.hacknet_node_core_cost);
    const disabled = isUnaffordable || !Player.canAfford(upgradeCoreCost);
    const corePayback = formatHacknetPayback(upgradeCoreCost, increase);
    upgradeCoresButton = (
      <Tooltip
        title={
          <Typography component="div">
            +<MoneyRate money={increase} />
            {corePayback ? ` (Payback: ~${corePayback})` : ""}
            {disabled && (
              <>
                <br />
                {formatUnaffordableNote(upgradeCoreCost)}
              </>
            )}
          </Typography>
        }
      >
        <span>
          <Button disabled={disabled} onClick={upgradeCoresOnClick}>
            +{displayCount} -&nbsp;
            <Money money={upgradeCoreCost} forPurchase={true} />
          </Button>
        </span>
      </Tooltip>
    );
  }

  return (
    <Grid item component={Paper} p={1}>
      <Table size="small" sx={{ whiteSpace: "nowrap" }}>
        <TableBody>
          <TableRow>
            <TableCell colSpan={3}>
              <Typography>{node.name}</Typography>
            </TableCell>
          </TableRow>
          <TableRow>
            <TableCell>
              <Typography>Production:</Typography>
            </TableCell>
            <TableCell colSpan={2}>
              <Typography>
                <Money money={node.totalMoneyGenerated} /> (
                <MoneyRate money={node.moneyGainRatePerSecond} />)
              </Typography>
            </TableCell>
          </TableRow>
          <TableRow>
            <TableCell>
              <Typography>Level:</Typography>
            </TableCell>
            <TableCell>
              <Typography>{node.level}</Typography>
            </TableCell>
            <TableCell>{upgradeLevelButton}</TableCell>
          </TableRow>
          <TableRow>
            <TableCell>
              <Typography>RAM:</Typography>
            </TableCell>
            <TableCell>
              <Typography>{formatRam(node.ram)}</Typography>
            </TableCell>
            <TableCell>{upgradeRAMButton}</TableCell>
          </TableRow>
          <TableRow>
            <TableCell>
              <Typography>Cores:</Typography>
            </TableCell>
            <TableCell>
              <Typography>{node.cores}</Typography>
            </TableCell>
            <TableCell>{upgradeCoresButton}</TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </Grid>
  );
}

export const HacknetNodeElem = React.memo(
  HacknetNodeElemImpl,
  (prev, next) =>
    prev.cardSignature !== undefined &&
    prev.cardSignature === next.cardSignature &&
    prev.node === next.node &&
    prev.purchaseMultiplier === next.purchaseMultiplier &&
    prev.rerender === next.rerender,
);
