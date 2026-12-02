import React from "react";

import { Typography, Table, TableBody, TableCell, TableRow, Tooltip } from "@mui/material";

import { Player } from "@player";

import { CONSTANTS } from "../../../Constants";

import {
  formatExp,
  formatHp,
  formatSleeveMemory,
  formatSleeveShock,
  formatSleeveSynchro,
} from "../../../ui/formatNumber";
import { Settings } from "../../../Settings/Settings";
import { StatsRow } from "../../../ui/React/StatsRow";
import { useStyles } from "../../../ui/React/CharacterOverview";
import { Money } from "../../../ui/React/Money";
import { MoneyRate } from "../../../ui/React/MoneyRate";
import { ReputationRate } from "../../../ui/React/ReputationRate";

import { Sleeve } from "../Sleeve";
import { isSleeveClassWork } from "../Work/SleeveClassWork";
import { isSleeveFactionWork } from "../Work/SleeveFactionWork";
import { isSleeveCompanyWork } from "../Work/SleeveCompanyWork";
import { isSleeveCrimeWork } from "../Work/SleeveCrimeWork";
import { getKeyFromReactElements } from "../../../utils/StringHelperFunctions";

const CYCLES_PER_SEC = 1000 / CONSTANTS.MilliPerCycle;

interface IProps {
  sleeve: Sleeve;
}

export function StatsElement(props: IProps): React.ReactElement {
  const { classes } = useStyles();

  const shockValue = Number.isFinite(props.sleeve.shock) ? props.sleeve.shock : 100;
  const shockColor =
    shockValue > 50 ? Settings.theme.error : shockValue > 0 ? Settings.theme.warning : Settings.theme.success;

  const syncValue = Number.isFinite(props.sleeve.sync) ? props.sleeve.sync : 0;
  const syncColor =
    syncValue < 50 ? Settings.theme.warning : syncValue >= 100 ? Settings.theme.success : Settings.theme.primary;

  const disableSleeveExpAndAugmentation = Boolean(Player.bitNodeOptions.disableSleeveExpAndAugmentation);
  const shockTooltip = disableSleeveExpAndAugmentation
    ? "Shock cuts this sleeve's Faction and Company Reputation gain by Shock% (Money gain is not reduced). Idle sleeves do NOT passively recover Shock; Shock Recovery is 3x faster than passive work and auto-stops at 0."
    : "Shock cuts this sleeve's EXP and Faction/Company Reputation gain by Shock% (Money gain is not reduced) and blocks Sleeve Augmentations until 0. Idle sleeves do NOT passively recover Shock; Shock Recovery is 3x faster than passive work and auto-stops at 0.";
  const syncTooltip =
    "Synchronization controls the percentage of EXP earned by this sleeve that is shared with you (Sync%) and with your other sleeves (Sync% scaled by each receiving sleeve's Shock). Synchronize auto-stops at 100.";
  const memoryTooltip = "Minimum starting Sync when Sleeves reset.";

  return (
    <Table sx={{ display: "table", mb: 1, width: "100%" }}>
      <TableBody>
        <StatsRow name="City" color={Settings.theme.primary} data={{ content: props.sleeve.city }} />
        <StatsRow
          name="HP"
          color={Settings.theme.hp}
          data={{
            content: `${formatHp(props.sleeve.hp.current)} / ${formatHp(props.sleeve.hp.max)}`,
          }}
        />
        <StatsRow
          name="Hacking"
          color={Settings.theme.hack}
          data={{ level: props.sleeve.skills.hacking, exp: props.sleeve.exp.hacking }}
        />
        <StatsRow
          name="Strength"
          color={Settings.theme.combat}
          data={{ level: props.sleeve.skills.strength, exp: props.sleeve.exp.strength }}
        />
        <StatsRow
          name="Defense"
          color={Settings.theme.combat}
          data={{ level: props.sleeve.skills.defense, exp: props.sleeve.exp.defense }}
        />
        <StatsRow
          name="Dexterity"
          color={Settings.theme.combat}
          data={{ level: props.sleeve.skills.dexterity, exp: props.sleeve.exp.dexterity }}
        />
        <StatsRow
          name="Agility"
          color={Settings.theme.combat}
          data={{ level: props.sleeve.skills.agility, exp: props.sleeve.exp.agility }}
        />
        <StatsRow
          name="Charisma"
          color={Settings.theme.cha}
          data={{ level: props.sleeve.skills.charisma, exp: props.sleeve.exp.charisma }}
        />
        {props.sleeve.skills.intelligence > 0 && (
          <StatsRow
            name="Intelligence"
            color={Settings.theme.int}
            data={{ level: props.sleeve.skills.intelligence, exp: props.sleeve.exp.intelligence }}
          />
        )}
        <TableRow>
          <TableCell classes={{ root: classes.cellNone }}>
            <br />
          </TableCell>
        </TableRow>
        <StatsRow
          name={
            <Tooltip title={<Typography>{shockTooltip}</Typography>}>
              <span style={{ textDecoration: "underline dotted", cursor: "help" }}>Shock</span>
            </Tooltip>
          }
          color={shockColor}
          data={{ content: formatSleeveShock(props.sleeve.shock) }}
        />
        <StatsRow
          name={
            <Tooltip title={<Typography>{syncTooltip}</Typography>}>
              <span style={{ textDecoration: "underline dotted", cursor: "help" }}>Sync</span>
            </Tooltip>
          }
          color={syncColor}
          data={{ content: formatSleeveSynchro(props.sleeve.sync) }}
        />
        <StatsRow
          name={
            <Tooltip title={<Typography>{memoryTooltip}</Typography>}>
              <span style={{ textDecoration: "underline dotted", cursor: "help" }}>Memory</span>
            </Tooltip>
          }
          color={Settings.theme.primary}
          data={{ content: formatSleeveMemory(props.sleeve.memory) }}
        />
      </TableBody>
    </Table>
  );
}

export function EarningsElement(props: IProps): React.ReactElement {
  const { classes } = useStyles();

  let data: [string, string | JSX.Element][] = [];
  if (isSleeveCrimeWork(props.sleeve.currentWork)) {
    const gains = props.sleeve.currentWork.getExp(props.sleeve);
    data = [
      [`Money:`, <Money key="money" money={gains.money} />],
      [`Hacking Exp:`, `${formatExp(gains.hackExp)}`],
      [`Strength Exp:`, `${formatExp(gains.strExp)}`],
      [`Defense Exp:`, `${formatExp(gains.defExp)}`],
      [`Dexterity Exp:`, `${formatExp(gains.dexExp)}`],
      [`Agility Exp:`, `${formatExp(gains.agiExp)}`],
      [`Charisma Exp:`, `${formatExp(gains.chaExp)}`],
    ];
  }
  if (isSleeveClassWork(props.sleeve.currentWork)) {
    const rates = props.sleeve.currentWork.calculateRates(props.sleeve);
    data = [
      [`Money:`, <MoneyRate key="money-rate" money={CYCLES_PER_SEC * rates.money} />],
      [`Hacking Exp:`, `${formatExp(CYCLES_PER_SEC * rates.hackExp)} / sec`],
      [`Strength Exp:`, `${formatExp(CYCLES_PER_SEC * rates.strExp)} / sec`],
      [`Defense Exp:`, `${formatExp(CYCLES_PER_SEC * rates.defExp)} / sec`],
      [`Dexterity Exp:`, `${formatExp(CYCLES_PER_SEC * rates.dexExp)} / sec`],
      [`Agility Exp:`, `${formatExp(CYCLES_PER_SEC * rates.agiExp)} / sec`],
      [`Charisma Exp:`, `${formatExp(CYCLES_PER_SEC * rates.chaExp)} / sec`],
    ];
  }
  if (isSleeveFactionWork(props.sleeve.currentWork)) {
    const rates = props.sleeve.currentWork.getExpRates(props.sleeve);
    const repGain = props.sleeve.currentWork.getReputationRate(props.sleeve);
    data = [
      [`Hacking Exp:`, `${formatExp(CYCLES_PER_SEC * rates.hackExp)} / sec`],
      [`Strength Exp:`, `${formatExp(CYCLES_PER_SEC * rates.strExp)} / sec`],
      [`Defense Exp:`, `${formatExp(CYCLES_PER_SEC * rates.defExp)} / sec`],
      [`Dexterity Exp:`, `${formatExp(CYCLES_PER_SEC * rates.dexExp)} / sec`],
      [`Agility Exp:`, `${formatExp(CYCLES_PER_SEC * rates.agiExp)} / sec`],
      [`Charisma Exp:`, `${formatExp(CYCLES_PER_SEC * rates.chaExp)} / sec`],
      [`Reputation:`, <ReputationRate key="reputation-rate" reputation={CYCLES_PER_SEC * repGain} />],
    ];
  }

  if (isSleeveCompanyWork(props.sleeve.currentWork)) {
    const job = Player.jobs[props.sleeve.currentWork.companyName];
    if (job) {
      const rates = props.sleeve.currentWork.getGainRates(props.sleeve, job);
      data = [
        [`Money:`, <MoneyRate key="money-rate" money={CYCLES_PER_SEC * rates.money} />],
        [`Hacking Exp:`, `${formatExp(CYCLES_PER_SEC * rates.hackExp)} / sec`],
        [`Strength Exp:`, `${formatExp(CYCLES_PER_SEC * rates.strExp)} / sec`],
        [`Defense Exp:`, `${formatExp(CYCLES_PER_SEC * rates.defExp)} / sec`],
        [`Dexterity Exp:`, `${formatExp(CYCLES_PER_SEC * rates.dexExp)} / sec`],
        [`Agility Exp:`, `${formatExp(CYCLES_PER_SEC * rates.agiExp)} / sec`],
        [`Charisma Exp:`, `${formatExp(CYCLES_PER_SEC * rates.chaExp)} / sec`],
        [`Reputation:`, <ReputationRate key="reputation-rate" reputation={CYCLES_PER_SEC * rates.reputation} />],
      ];
    }
  }

  return (
    <>
      <Typography variant="h6">Earnings {props.sleeve.storedCycles > 50 ? "(boosted by bonus time)" : ""}</Typography>
      <Table sx={{ display: "table", mb: 1, width: "100%", lineHeight: 0 }}>
        <TableBody>
          {data.map(([a, b]) => (
            <TableRow key={getKeyFromReactElements(a, b)}>
              <TableCell classes={{ root: classes.cellNone }}>
                <Typography>{a}</Typography>
              </TableCell>
              <TableCell align="right" classes={{ root: classes.cellNone }}>
                <Typography>{b}</Typography>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </>
  );
}
