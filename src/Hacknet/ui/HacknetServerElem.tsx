/**
 * React Component for the Hacknet Node UI.
 * This Component displays the panel for a single Hacknet Node
 */
import React from "react";

import { HacknetServerConstants } from "../data/Constants";
import {
  getMaxNumberLevelUpgrades,
  getMaxNumberRamUpgrades,
  getMaxNumberCoreUpgrades,
  getMaxNumberCacheUpgrades,
  purchaseLevelUpgrade,
  purchaseRamUpgrade,
  purchaseCoreUpgrade,
  purchaseCacheUpgrade,
  updateHashManagerCapacity,
} from "../HacknetHelpers";

import { Player } from "@player";
import { HacknetServer } from "../HacknetServer";

import { Money } from "../../ui/React/Money";
import { Hashes } from "../../ui/React/Hashes";
import { HashRate } from "../../ui/React/HashRate";
import Typography from "@mui/material/Typography";
import Grid from "@mui/material/Grid";
import Paper from "@mui/material/Paper";
import Button from "@mui/material/Button";
import { TableCell } from "../../ui/React/Table";
import TableBody from "@mui/material/TableBody";
import Table from "@mui/material/Table";
import TableRow from "@mui/material/TableRow";
import { formatMoney, formatRam } from "../../ui/formatNumber";
import { calculateHashGainRate } from "../formulas/HacknetServers";
import Tooltip from "@mui/material/Tooltip";

function formatUnaffordableNote(cost: number): string {
  const deficit = cost - Player.money;
  if (Number.isFinite(deficit) && deficit > 0) {
    return `Not enough money (need ${formatMoney(deficit)} more)`;
  }
  return "Not enough money";
}

interface IProps {
  node: HacknetServer;
  purchaseMultiplier: number | string;
  rerender: () => void;
  cardSignature?: string;
}

export function computeHacknetServerCardSignature(
  node: HacknetServer,
  purchaseMult: number | "MAX",
): { immediate: string; slow: string; cardSignature: string } {
  const numericMult = typeof purchaseMult === "number" ? purchaseMult : 1;
  const hasFiniteMoney = Number.isFinite(Player.money) && Player.money > 0;

  let lvlState: string;
  if (node.level >= HacknetServerConstants.MaxLevel) {
    lvlState = "M";
  } else if (purchaseMult === "MAX") {
    lvlState = String(hasFiniteMoney ? getMaxNumberLevelUpgrades(node, HacknetServerConstants.MaxLevel) : 0);
  } else {
    const count = Math.max(1, Math.min(HacknetServerConstants.MaxLevel - node.level, numericMult));
    const cost = node.calculateLevelUpgradeCost(count, Player.mults.hacknet_node_level_cost);
    lvlState = Player.canAfford(cost) ? "1" : "0";
  }

  let ramState: string;
  if (node.maxRam >= HacknetServerConstants.MaxRam) {
    ramState = "M";
  } else if (purchaseMult === "MAX") {
    ramState = String(hasFiniteMoney ? getMaxNumberRamUpgrades(node, HacknetServerConstants.MaxRam) : 0);
  } else {
    const levelsToMax = Math.round(Math.log2(HacknetServerConstants.MaxRam / node.maxRam));
    const count = Math.max(1, Math.min(levelsToMax, numericMult));
    const cost = node.calculateRamUpgradeCost(count, Player.mults.hacknet_node_ram_cost);
    ramState = Player.canAfford(cost) ? "1" : "0";
  }

  let coreState: string;
  if (node.cores >= HacknetServerConstants.MaxCores) {
    coreState = "M";
  } else if (purchaseMult === "MAX") {
    coreState = String(hasFiniteMoney ? getMaxNumberCoreUpgrades(node, HacknetServerConstants.MaxCores) : 0);
  } else {
    const count = Math.max(1, Math.min(HacknetServerConstants.MaxCores - node.cores, numericMult));
    const cost = node.calculateCoreUpgradeCost(count, Player.mults.hacknet_node_core_cost);
    coreState = Player.canAfford(cost) ? "1" : "0";
  }

  let cacheState: string;
  if (node.cache >= HacknetServerConstants.MaxCache) {
    cacheState = "M";
  } else if (purchaseMult === "MAX") {
    cacheState = String(hasFiniteMoney ? getMaxNumberCacheUpgrades(node, HacknetServerConstants.MaxCache) : 0);
  } else {
    const count = Math.max(1, Math.min(HacknetServerConstants.MaxCache - node.cache, numericMult));
    const cost = node.calculateCacheUpgradeCost(count);
    cacheState = Player.canAfford(cost) ? "1" : "0";
  }

  const immediate =
    `${node.hostname}:${node.level}:${node.maxRam}:${node.ramUsed}:${node.cores}:${node.cache}:` +
    `${node.hashRate}:${node.hashCapacity}:${purchaseMult}:` +
    `${Player.mults.hacknet_node_money}:${Player.mults.hacknet_node_level_cost}:` +
    `${Player.mults.hacknet_node_ram_cost}:${Player.mults.hacknet_node_core_cost}:` +
    `${lvlState}:${ramState}:${coreState}:${cacheState}`;
  const slow = `${Math.floor(node.totalHashesGenerated * 100)}`;
  return { immediate, slow, cardSignature: `${immediate}|${slow}` };
}

function HacknetServerElemImpl(props: IProps): React.ReactElement {
  const node = props.node;
  const purchaseMult = props.purchaseMultiplier;
  const numericMult = typeof purchaseMult === "number" ? purchaseMult : 1;
  const rerender = props.rerender;
  const hasFiniteMoney = Number.isFinite(Player.money) && Player.money > 0;

  // Upgrade Level Button
  let upgradeLevelButton;
  if (node.level >= HacknetServerConstants.MaxLevel) {
    upgradeLevelButton = <Button disabled>MAX LEVEL</Button>;
  } else {
    let displayCount = 1;
    let isUnaffordable = false;
    if (purchaseMult === "MAX") {
      const maxUpgrades = hasFiniteMoney ? getMaxNumberLevelUpgrades(node, HacknetServerConstants.MaxLevel) : 0;
      if (maxUpgrades <= 0) {
        displayCount = 1;
        isUnaffordable = true;
      } else {
        displayCount = maxUpgrades;
      }
    } else {
      const levelsToMax = HacknetServerConstants.MaxLevel - node.level;
      displayCount = Math.max(1, Math.min(levelsToMax, numericMult));
    }

    const base_increase =
      calculateHashGainRate(node.level + displayCount, 0, node.maxRam, node.cores, Player.mults.hacknet_node_money) -
      calculateHashGainRate(node.level, 0, node.maxRam, node.cores, Player.mults.hacknet_node_money);
    const modded_increase = node.maxRam > 0 ? (base_increase * (node.maxRam - node.ramUsed)) / node.maxRam : 0;

    const upgradeLevelCost = node.calculateLevelUpgradeCost(displayCount, Player.mults.hacknet_node_level_cost);
    const disabled = isUnaffordable || !Player.canAfford(upgradeLevelCost);
    upgradeLevelButton = (
      <Tooltip
        title={
          <Typography component="div">
            +<HashRate hashes={modded_increase} /> (effective increase, taking current RAM usage into account)
            <br />
            <span style={{ opacity: 0.5 }}>
              +<HashRate hashes={base_increase} />
            </span>{" "}
            (base increase, attained when no script is running)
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
            +{displayCount}&nbsp;-&nbsp;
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
          ? getMaxNumberLevelUpgrades(node, HacknetServerConstants.MaxLevel)
          : 0
        : numericMult;
    if (numUpgrades <= 0) return;
    purchaseLevelUpgrade(node, numUpgrades);
    rerender();
  }

  function upgradeRamOnClick(): void {
    const numUpgrades =
      purchaseMult === "MAX"
        ? hasFiniteMoney
          ? getMaxNumberRamUpgrades(node, HacknetServerConstants.MaxRam)
          : 0
        : numericMult;
    if (numUpgrades <= 0) return;
    purchaseRamUpgrade(node, numUpgrades);
    rerender();
  }
  // Upgrade RAM Button
  let upgradeRamButton;
  if (node.maxRam >= HacknetServerConstants.MaxRam) {
    upgradeRamButton = <Button disabled>MAX RAM</Button>;
  } else {
    let displayCount = 1;
    let isUnaffordable = false;
    if (purchaseMult === "MAX") {
      const maxUpgrades = hasFiniteMoney ? getMaxNumberRamUpgrades(node, HacknetServerConstants.MaxRam) : 0;
      if (maxUpgrades <= 0) {
        displayCount = 1;
        isUnaffordable = true;
      } else {
        displayCount = maxUpgrades;
      }
    } else {
      const levelsToMax = Math.round(Math.log2(HacknetServerConstants.MaxRam / node.maxRam));
      displayCount = Math.max(1, Math.min(levelsToMax, numericMult));
    }

    const base_increase =
      calculateHashGainRate(
        node.level,
        0,
        node.maxRam * Math.pow(2, displayCount),
        node.cores,
        Player.mults.hacknet_node_money,
      ) - calculateHashGainRate(node.level, 0, node.maxRam, node.cores, Player.mults.hacknet_node_money);

    const modded_increase =
      calculateHashGainRate(
        node.level,
        node.ramUsed,
        node.maxRam * Math.pow(2, displayCount),
        node.cores,
        Player.mults.hacknet_node_money,
      ) - calculateHashGainRate(node.level, node.ramUsed, node.maxRam, node.cores, Player.mults.hacknet_node_money);

    const upgradeRamCost = node.calculateRamUpgradeCost(displayCount, Player.mults.hacknet_node_ram_cost);
    const disabled = isUnaffordable || !Player.canAfford(upgradeRamCost);
    upgradeRamButton = (
      <Tooltip
        title={
          <Typography component="div">
            +<HashRate hashes={modded_increase} /> (effective increase, taking current RAM usage into account)
            <br />
            <span style={{ opacity: 0.5 }}>
              +<HashRate hashes={base_increase} />
            </span>{" "}
            (base increase, attained when no script is running)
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
            +{displayCount}&nbsp;-&nbsp;
            <Money money={upgradeRamCost} forPurchase={true} />
          </Button>
        </span>
      </Tooltip>
    );
  }

  function upgradeCoresOnClick(): void {
    const numUpgrades =
      purchaseMult === "MAX"
        ? hasFiniteMoney
          ? getMaxNumberCoreUpgrades(node, HacknetServerConstants.MaxCores)
          : 0
        : numericMult;
    if (numUpgrades <= 0) return;
    purchaseCoreUpgrade(node, numUpgrades);
    rerender();
  }
  // Upgrade Cores Button
  let upgradeCoresButton;
  if (node.cores >= HacknetServerConstants.MaxCores) {
    upgradeCoresButton = <Button disabled>MAX CORES</Button>;
  } else {
    let displayCount = 1;
    let isUnaffordable = false;
    if (purchaseMult === "MAX") {
      const maxUpgrades = hasFiniteMoney ? getMaxNumberCoreUpgrades(node, HacknetServerConstants.MaxCores) : 0;
      if (maxUpgrades <= 0) {
        displayCount = 1;
        isUnaffordable = true;
      } else {
        displayCount = maxUpgrades;
      }
    } else {
      const levelsToMax = HacknetServerConstants.MaxCores - node.cores;
      displayCount = Math.max(1, Math.min(levelsToMax, numericMult));
    }

    const base_increase =
      calculateHashGainRate(node.level, 0, node.maxRam, node.cores + displayCount, Player.mults.hacknet_node_money) -
      calculateHashGainRate(node.level, 0, node.maxRam, node.cores, Player.mults.hacknet_node_money);
    const modded_increase = node.maxRam > 0 ? (base_increase * (node.maxRam - node.ramUsed)) / node.maxRam : 0;

    const upgradeCoreCost = node.calculateCoreUpgradeCost(displayCount, Player.mults.hacknet_node_core_cost);
    const disabled = isUnaffordable || !Player.canAfford(upgradeCoreCost);
    upgradeCoresButton = (
      <Tooltip
        title={
          <Typography component="div">
            +<HashRate hashes={modded_increase} /> (effective increase, taking current RAM usage into account)
            <br />
            <span style={{ opacity: 0.5 }}>
              +<HashRate hashes={base_increase} />
            </span>{" "}
            (base increase, attained when no script is running)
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
            +{displayCount}&nbsp;-&nbsp;
            <Money money={upgradeCoreCost} forPurchase={true} />
          </Button>
        </span>
      </Tooltip>
    );
  }

  // Upgrade Cache button
  let upgradeCacheButton;
  if (node.cache >= HacknetServerConstants.MaxCache) {
    upgradeCacheButton = <Button disabled>MAX CACHE</Button>;
  } else {
    let displayCount = 1;
    let isUnaffordable = false;
    if (purchaseMult === "MAX") {
      const maxUpgrades = hasFiniteMoney ? getMaxNumberCacheUpgrades(node, HacknetServerConstants.MaxCache) : 0;
      if (maxUpgrades <= 0) {
        displayCount = 1;
        isUnaffordable = true;
      } else {
        displayCount = maxUpgrades;
      }
    } else {
      const levelsToMax = HacknetServerConstants.MaxCache - node.cache;
      displayCount = Math.max(1, Math.min(levelsToMax, numericMult));
    }

    const increase = 32 * Math.pow(2, node.cache + displayCount) - node.hashCapacity;
    const upgradeCacheCost = node.calculateCacheUpgradeCost(displayCount);
    const disabled = isUnaffordable || !Player.canAfford(upgradeCacheCost);
    upgradeCacheButton = (
      <Tooltip
        title={
          <Typography component="div">
            +<Hashes hashes={increase} /> hashes
            {disabled && (
              <>
                <br />
                {formatUnaffordableNote(upgradeCacheCost)}
              </>
            )}
          </Typography>
        }
      >
        <span>
          <Button disabled={disabled} onClick={upgradeCacheOnClick}>
            +{displayCount}&nbsp;-&nbsp;
            <Money money={upgradeCacheCost} forPurchase={true} />
          </Button>
        </span>
      </Tooltip>
    );
  }
  function upgradeCacheOnClick(): void {
    const numUpgrades =
      purchaseMult === "MAX"
        ? hasFiniteMoney
          ? getMaxNumberCacheUpgrades(node, HacknetServerConstants.MaxCache)
          : 0
        : numericMult;
    if (numUpgrades <= 0) return;
    purchaseCacheUpgrade(node, numUpgrades);
    rerender();
    updateHashManagerCapacity();
  }

  return (
    <Grid item component={Paper} p={1}>
      <Table size="small" sx={{ whiteSpace: "nowrap" }}>
        <TableBody>
          <TableRow>
            <TableCell colSpan={3}>
              <Typography>{node.hostname}</Typography>
            </TableCell>
          </TableRow>
          <TableRow>
            <TableCell>
              <Typography>Production:</Typography>
            </TableCell>
            <TableCell colSpan={2}>
              <Tooltip
                title={
                  <Typography>
                    <Hashes hashes={node.totalHashesGenerated} /> hashes produced by this server since last augment
                    installation.
                    <br />
                    <HashRate hashes={node.hashRate} /> current production rate.
                    <br />
                    <span style={{ opacity: 0.5 }}>
                      <HashRate
                        hashes={calculateHashGainRate(
                          node.level,
                          0,
                          node.maxRam,
                          node.cores,
                          Player.mults.hacknet_node_money,
                        )}
                      />
                    </span>{" "}
                    max production rate. (achieved when 100% RAM is allocated to it)
                    <br />
                    {formatRam(node.ramUsed)} / {formatRam(node.maxRam)} (
                    {Math.round((100 * node.ramUsed) / node.maxRam)}%) RAM allocated to script.
                    <br />
                    {formatRam(node.maxRam - node.ramUsed)} / {formatRam(node.maxRam)} (
                    {Math.round((100 * (node.maxRam - node.ramUsed)) / node.maxRam)}%) RAM allocated to hash production.
                  </Typography>
                }
              >
                <Typography>
                  <Hashes hashes={node.totalHashesGenerated} /> (<HashRate hashes={node.hashRate} />)
                </Typography>
              </Tooltip>
            </TableCell>
          </TableRow>
          <TableRow>
            <TableCell>
              <Typography>Hash Capacity:</Typography>
            </TableCell>
            <TableCell colSpan={2}>
              <Typography>
                <Hashes hashes={node.hashCapacity} />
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
              <Typography>{formatRam(node.maxRam)}</Typography>
            </TableCell>
            <TableCell>{upgradeRamButton}</TableCell>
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
          <TableRow>
            <TableCell>
              <Typography>Cache Level:</Typography>
            </TableCell>
            <TableCell>
              <Typography>{node.cache}</Typography>
            </TableCell>
            <TableCell>{upgradeCacheButton}</TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </Grid>
  );
}

export const HacknetServerElem = React.memo(
  HacknetServerElemImpl,
  (prev, next) =>
    prev.cardSignature !== undefined &&
    prev.cardSignature === next.cardSignature &&
    prev.node === next.node &&
    prev.purchaseMultiplier === next.purchaseMultiplier &&
    prev.rerender === next.rerender,
);
