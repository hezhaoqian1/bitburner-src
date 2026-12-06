import { Paper, Table, TableBody, Box, Button, IconButton, Typography, Container, Tooltip } from "@mui/material";
import { MoreHoriz, Info } from "@mui/icons-material";
import React, { useEffect, useRef, useState } from "react";
import { BitNodes } from "../BitNode/BitNode";
import { currentNodeMults } from "../BitNode/BitNodeMultipliers";
import { BitNodeMultipliersDisplay } from "../BitNode/ui/BitnodeMultipliersDescription";
import { GameCycleEvents } from "../GameCycleEvents";
import { HacknetServerConstants } from "../Hacknet/data/Constants";
import { GetServer } from "../Server/AllServers";
import { SpecialServers } from "../Server/data/SpecialServers";
import { Server } from "../Server/Server";
import { getCloudServerLimit } from "../Server/ServerPurchases";
import { Settings } from "../Settings/Settings";
import { getRecordKeys } from "../Types/Record";
import { MoneySourceTracker } from "../utils/MoneySourceTracker";
import { convertTimeMsToTimeElapsedString } from "../utils/StringHelperFunctions";
import { CompletedProgramName } from "@enums";
import { Player } from "@player";
import { formatExp, formatMoney, formatPercent, formatNumber } from "./formatNumber";
import { Modal } from "./React/Modal";
import { Money } from "./React/Money";
import { StatsRow } from "./React/StatsRow";
import { StatsTable } from "./React/StatsTable";
import { useRerender } from "./React/hooks";
import { getMaxRep } from "../Go/effects/effect";
import { canAccessBitNodeFeature, getBitNodeLevel, knowAboutBitverse } from "../BitNode/BitNodeUtils";
import { getTotalOwnedSourceFileLevels } from "../BitNode/bitnodeGuidance";
import { hasDarknetAccess } from "../DarkNet/api/DarknetEngineApi";
import { formatSourceFileBadge, getActiveBitNodeOptionLabels } from "../SourceFile/sourceFileEffects";
import { Page, Router } from "./Router";

function formatSafePlaytime(ms: number): string {
  return Number.isFinite(ms) && ms >= 0 ? convertTimeMsToTimeElapsedString(ms) : "Unknown";
}

function buildCharacterStatsSignature(moneyOpen: boolean, employersOpen: boolean): string {
  const knowsBitverse = knowAboutBitverse();
  const canAccessSf5 = canAccessBitNodeFeature(5);
  const canAccessSf9 = canAccessBitNodeFeature(9);
  const canAccessSf14 = canAccessBitNodeFeature(14);
  const skills = Player.skills;
  const exp = Player.exp;

  let jobsSig = "";
  if (Player.jobs) {
    for (const [company, title] of Object.entries(Player.jobs)) {
      jobsSig += `${company}:${title};`;
    }
  }

  let sfSig = "";
  for (const [n, lvl] of Player.sourceFiles) {
    sfSig += `${n}:${lvl};`;
  }
  sfSig += "/";
  for (const [n, lvl] of Player.bitNodeOptions.sourceFileOverrides) {
    sfSig += `${n}:${lvl};`;
  }
  const bnOpts = Player.bitNodeOptions;
  const home = GetServer(SpecialServers.Home);
  const hasBitFlumeProg =
    knowsBitverse && home instanceof Server && home.programs.includes(CompletedProgramName.bitFlume);
  sfSig +=
    `/${bnOpts.restrictHomePCUpgrade ? 1 : 0}${bnOpts.disableGang ? 1 : 0}${bnOpts.disableCorporation ? 1 : 0}` +
    `${bnOpts.disableBladeburner ? 1 : 0}${bnOpts.disable4SData ? 1 : 0}${bnOpts.disableHacknetServer ? 1 : 0}` +
    `${bnOpts.disableSleeveExpAndAugmentation ? 1 : 0}:${bnOpts.intelligenceOverride ?? ""}:${hasBitFlumeProg ? 1 : 0}`;

  let multsSig = "";
  for (const val of Object.values(Player.mults)) {
    multsSig += `${val},`;
  }
  let nodeMultsSig = "";
  for (const val of Object.values(currentNodeMults)) {
    nodeMultsSig += `${val},`;
  }

  let moneySourcesSig = "";
  if (moneyOpen) {
    for (const val of Object.values(Player.moneySourceA)) {
      moneySourcesSig += `${val},`;
    }
    if (knowsBitverse) {
      moneySourcesSig += "/";
      for (const val of Object.values(Player.moneySourceB)) {
        moneySourcesSig += `${val},`;
      }
    }
  }

  return (
    `${Player.city}|${formatMoney(Player.money)}:${Player.money < 0 ? 1 : 0}|${jobsSig}|` +
    `${Player.purchasedServers.length}:${getCloudServerLimit()}|` +
    `${Player.hacknetNodes.length}:${canAccessSf9 ? 1 : 0}|` +
    `${Player.augmentations.length}|${formatNumber(Player.karma, 3)}|` +
    `${skills.hacking}:${formatExp(exp.hacking)}|${skills.strength}:${formatExp(exp.strength)}|` +
    `${skills.defense}:${formatExp(exp.defense)}|${skills.dexterity}:${formatExp(exp.dexterity)}|` +
    `${skills.agility}:${formatExp(exp.agility)}|${skills.charisma}:${formatExp(exp.charisma)}|` +
    `${skills.intelligence}:${formatExp(exp.intelligence)}|` +
    `${canAccessSf5 ? 1 : 0}|${canAccessSf14 ? 1 : 0}|${Player.activeSourceFileLvl(14)}|` +
    `${canAccessSf14 ? getMaxRep() : 0}|${hasDarknetAccess() ? 1 : 0}|${Player.canAccessBladeburner() ? 1 : 0}|` +
    `${knowsBitverse ? 1 : 0}|${Player.bitNodeN}|${knowsBitverse ? getBitNodeLevel() : 0}|${sfSig}|` +
    `${formatSafePlaytime(Player.playtimeSinceLastAug)}|` +
    `${knowsBitverse ? formatSafePlaytime(Player.playtimeSinceLastBitnode) : ""}|` +
    `${formatSafePlaytime(Player.totalPlaytime)}|` +
    `${Settings.disableSuffixes ? 1 : 0}:${Settings.useEngineeringNotation ? 1 : 0}:${Settings.fractionalDigits}:${
      Settings.CurrencySymbol
    }:${Settings.CurrencySymbolAfterValue ? 1 : 0}|` +
    `${moneyOpen ? 1 : 0}:${employersOpen ? 1 : 0}|${multsSig}|${nodeMultsSig}|${moneySourcesSig}`
  );
}

interface EmployersModalProps {
  open: boolean;
  onClose: () => void;
}

const EmployersModal = ({ open, onClose }: EmployersModalProps): React.ReactElement => {
  const companies = getRecordKeys(Player.jobs);
  return (
    <Modal open={open} onClose={onClose}>
      <>
        <Typography variant="h5">All Employers</Typography>
        <ul>
          {companies.map((company) => (
            <li key={company}>
              <Typography component="span">
                <b>{company}</b> — {Player.jobs[company]}
              </Typography>
            </li>
          ))}
        </ul>
        <Box sx={{ display: "flex", justifyContent: "flex-end", mt: 1.5 }}>
          <Button onClick={onClose}>Close</Button>
        </Box>
      </>
    </Modal>
  );
};

interface IMultRow {
  // The name of the multiplier
  mult: string;

  // The player's raw multiplier value
  value: number;

  // The player's effective multiplier value, affected by BitNode mults
  effValue?: number;

  // The text color for the row
  color?: string;

  // Whether to format as percent or scalar
  isNumber?: boolean;

  // If specified, adds an Info icon with tooltip text
  tooltipText?: string;
}

interface MultTableProps {
  rows: IMultRow[];
  color: string;
  noMargin?: boolean;
}

function MultiplierTable(props: MultTableProps): React.ReactElement {
  return (
    <Table sx={{ display: "table", width: "100%", mb: props.noMargin ? 0 : 2 }}>
      <TableBody>
        {props.rows.map((data) => {
          const { mult, value, effValue = null, color = props.color, tooltipText } = data;

          const multText = tooltipText ? (
            <Tooltip title={<span>{tooltipText}</span>}>
              <span>
                {mult}
                <Info sx={{ ml: 1, fontSize: "1.25rem", verticalAlign: "middle" }} color="info" />
              </span>
            </Tooltip>
          ) : (
            mult
          );

          const safeValue = Number.isFinite(value) ? value : 0;
          const safeEffValue = effValue !== null && Number.isFinite(effValue) ? effValue : null;

          if (safeEffValue !== null && safeEffValue !== safeValue && canAccessBitNodeFeature(5)) {
            return (
              <StatsRow key={mult} name={multText} color={color} data={{}}>
                <>
                  <Typography color={color}>
                    {data.isNumber ? (
                      formatNumber(safeValue, 0)
                    ) : (
                      <>
                        <span style={{ opacity: 0.5 }}>{formatPercent(safeValue)}</span> {formatPercent(safeEffValue)}
                      </>
                    )}
                  </Typography>
                </>
              </StatsRow>
            );
          }
          return (
            <StatsRow
              key={mult}
              name={multText}
              color={color}
              data={{ content: data.isNumber ? formatNumber(safeValue, 0) : formatPercent(safeValue) }}
            />
          );
        })}
      </TableBody>
    </Table>
  );
}

function CurrentBitNode(): React.ReactElement {
  const ownedSfs = Array.from(Player.sourceFiles.entries())
    .filter(([, lvl]) => Number.isFinite(lvl) && lvl > 0)
    .sort((a, b) => a[0] - b[0]);
  if (knowAboutBitverse() || ownedSfs.length > 0) {
    const bn = BitNodes["BitNode" + Player.bitNodeN];
    if (!bn) {
      return <></>;
    }
    const sfBadges = ownedSfs.map(([n, lvl]) => formatSourceFileBadge(n, lvl, Player.activeSourceFileLvl(n)));
    const hasOverride = ownedSfs.some(([n, lvl]) => Player.activeSourceFileLvl(n) < lvl);
    const activeOptionLabels = getActiveBitNodeOptionLabels(Player.bitNodeOptions);
    const showEarlyFlumeTip = knowAboutBitverse() && getTotalOwnedSourceFileLevels(Player.sourceFiles) <= 2;
    const home = GetServer(SpecialServers.Home);
    const hasBitFlumeProg =
      showEarlyFlumeTip && home instanceof Server && home.programs.includes(CompletedProgramName.bitFlume);

    return (
      <Paper sx={{ mb: 1, p: 1 }}>
        <Typography variant="h5">
          BitNode {Player.bitNodeN}: {bn.name} (Level {getBitNodeLevel()})
        </Typography>
        <Box
          data-testid="stats-source-files-strip"
          sx={{
            mt: 1,
            mb: 1.5,
            pl: 1.5,
            py: 0.5,
            borderLeft: "2px solid",
            borderColor: hasOverride || activeOptionLabels.length > 0 ? "warning.main" : "success.main",
          }}
        >
          <Box
            sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 1 }}
          >
            <Typography variant="body2">
              <Box component="span" sx={{ color: hasOverride ? "warning.main" : "success.main", fontWeight: 700 }}>
                Source-Files:
              </Box>{" "}
              {sfBadges.length > 0 ? sfBadges.join(", ") : "None owned yet"}
            </Typography>
            <Button size="small" onClick={() => Router.toPage(Page.Augmentations)}>
              View Source-Files
            </Button>
          </Box>
          {activeOptionLabels.length > 0 && (
            <Typography variant="body2" sx={{ color: "warning.main", mt: 0.25 }}>
              Active BitNode options: {activeOptionLabels.join(", ")}
            </Typography>
          )}
          {showEarlyFlumeTip && (
            <Typography variant="body2" color="secondary" sx={{ mt: 0.25 }}>
              {hasBitFlumeProg
                ? "Need a different BitNode? Run b1t_flum3.exe in Terminal to return to the BitVerse."
                : "Need a different BitNode? Craft b1t_flum3.exe (Create Program, 15s) to return to the BitVerse."}
            </Typography>
          )}
        </Box>
        <Typography component="div" sx={{ whiteSpace: "pre-wrap", overflowWrap: "break-word" }}>
          {bn.info}
        </Typography>
      </Paper>
    );
  }

  return <></>;
}

interface IMoneyModalProps {
  open: boolean;
  onClose: () => void;
}

function MoneyModal({ open, onClose }: IMoneyModalProps): React.ReactElement {
  function convertMoneySourceTrackerToString(src: MoneySourceTracker): React.ReactElement {
    const parts: [string, JSX.Element][] = [[`Total:`, <Money key="total" money={src.total} />]];
    if (src.augmentations) {
      parts.push([`Augmentations:`, <Money key="aug" money={src.augmentations} />]);
    }
    if (src.bladeburner) {
      parts.push([`Bladeburner:`, <Money key="blade" money={src.bladeburner} />]);
    }
    if (src.casino) {
      parts.push([`Casino:`, <Money key="casino" money={src.casino} />]);
    }
    if (src.codingcontract) {
      parts.push([`Coding Contracts:`, <Money key="coding-contract" money={src.codingcontract} />]);
    }
    if (src.work) {
      parts.push([`Company Work:`, <Money key="company-work" money={src.work} />]);
    }
    if (src.class) {
      parts.push([`Class:`, <Money key="class" money={src.class} />]);
    }
    if (src.corporation) {
      parts.push([`Corporation:`, <Money key="corp" money={src.corporation} />]);
    }
    if (src.crime) {
      parts.push([`Crimes:`, <Money key="crime" money={src.crime} />]);
    }
    if (src.darknet) {
      parts.push([`Darknet:`, <Money key="darknet" money={src.darknet} />]);
    }
    if (src.gang) {
      parts.push([`Gang:`, <Money key="gang" money={src.gang} />]);
    }
    if (src.gang_expenses) {
      parts.push([`Gang Expenses:`, <Money key="gang-expenses" money={src.gang_expenses} />]);
    }
    if (src.hacking) {
      parts.push([`Hacking:`, <Money key="hacking" money={src.hacking} />]);
    }
    if (src.hacknet) {
      parts.push([`Hacknet:`, <Money key="hacknet" money={src.hacknet} />]);
    }
    if (src.hacknet_expenses) {
      parts.push([`Hacknet Expenses:`, <Money key="hacknet-expenses" money={src.hacknet_expenses} />]);
    }
    if (src.hospitalization) {
      parts.push([`Hospitalization:`, <Money key="hospital" money={src.hospitalization} />]);
    }
    if (src.infiltration) {
      parts.push([`Infiltration:`, <Money key="infiltration" money={src.infiltration} />]);
    }
    if (src.servers) {
      parts.push([`Servers:`, <Money key="servers" money={src.servers} />]);
    }
    if (src.stock) {
      parts.push([`Stock Market:`, <Money key="market" money={src.stock} />]);
    }
    if (src.sleeves) {
      parts.push([`Sleeves:`, <Money key="sleeves" money={src.sleeves} />]);
    }
    if (src.other) {
      parts.push([`Other:`, <Money key="other" money={src.other} />]);
    }

    return <StatsTable rows={parts} wide />;
  }

  let content = (
    <>
      <Typography variant="h6" color="primary">
        Money earned since you last installed Augmentations
      </Typography>
      <br />
      {convertMoneySourceTrackerToString(Player.moneySourceA)}
    </>
  );
  if (knowAboutBitverse()) {
    content = (
      <>
        {content}
        <br />
        <br />
        <Typography variant="h6" color="primary">
          Money earned in this BitNode
        </Typography>
        <br />
        {convertMoneySourceTrackerToString(Player.moneySourceB)}
      </>
    );
  }

  return (
    <Modal open={open} onClose={onClose}>
      {content}
      <Box sx={{ display: "flex", justifyContent: "flex-end", mt: 1.5 }}>
        <Button onClick={onClose}>Close</Button>
      </Box>
    </Modal>
  );
}

export function CharacterStats(): React.ReactElement {
  const [moneyOpen, setMoneyOpen] = useState(false);
  const [employersOpen, setEmployersOpen] = useState(false);
  const rerender = useRerender();

  const moneyOpenRef = useRef<boolean>(moneyOpen);
  const employersOpenRef = useRef<boolean>(employersOpen);
  moneyOpenRef.current = moneyOpen;
  employersOpenRef.current = employersOpen;

  const lastSigRef = useRef<string>("");
  lastSigRef.current = buildCharacterStatsSignature(moneyOpen, employersOpen);

  useEffect(() => {
    return GameCycleEvents.subscribe(() => {
      const nextSig = buildCharacterStatsSignature(moneyOpenRef.current, employersOpenRef.current);
      if (nextSig !== lastSigRef.current) {
        lastSigRef.current = nextSig;
        rerender();
      }
    });
  }, [rerender]);

  const timeRows = [["Since last Augmentation installation", formatSafePlaytime(Player.playtimeSinceLastAug)]];
  if (knowAboutBitverse()) {
    timeRows.push(["Since last Bitnode destroyed", formatSafePlaytime(Player.playtimeSinceLastBitnode)]);
  }
  timeRows.push(["Total", formatSafePlaytime(Player.totalPlaytime)]);

  return (
    <Container maxWidth="lg" disableGutters sx={{ mx: 0, pr: { md: "200px" }, boxSizing: "border-box" }}>
      <Typography variant="h4">Stats</Typography>
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" },
          minWidth: 0,
          mb: 1,
          gap: 1,
        }}
      >
        <Paper sx={{ p: 1 }}>
          <Typography variant="h5">General</Typography>
          <Table>
            <TableBody>
              <StatsRow name="Current City" color={Settings.theme.primary} data={{ content: Player.city }} />
              <StatsRow name="Money" color={Settings.theme.money} data={{}}>
                <>
                  <Money money={Player.money} />
                  <Tooltip title="View money sources breakdown">
                    <IconButton
                      aria-label="View money sources breakdown"
                      onClick={() => setMoneyOpen(true)}
                      sx={{ p: 0 }}
                    >
                      <MoreHoriz color="info" />
                    </IconButton>
                  </Tooltip>
                </>
              </StatsRow>

              {Player.jobs && Object.keys(Player.jobs).length !== 0 ? (
                <StatsRow name="All Employers" color={Settings.theme.primary} data={{}}>
                  <>
                    <span style={{ color: Settings.theme.primary }}>{Object.keys(Player.jobs).length} total</span>
                    <Tooltip title="View all employers">
                      <IconButton aria-label="View all employers" onClick={() => setEmployersOpen(true)} sx={{ p: 0 }}>
                        <MoreHoriz color="info" />
                      </IconButton>
                    </Tooltip>
                  </>
                </StatsRow>
              ) : (
                <></>
              )}
              <StatsRow
                name="Cloud Servers"
                color={Settings.theme.primary}
                data={{ content: `${Player.purchasedServers.length} / ${getCloudServerLimit()}` }}
              />
              <StatsRow
                name={`Hacknet ${canAccessBitNodeFeature(9) ? "Servers" : "Nodes"}`}
                color={Settings.theme.primary}
                data={{
                  content: `${Player.hacknetNodes.length}${
                    canAccessBitNodeFeature(9) ? ` / ${HacknetServerConstants.MaxServers}` : ""
                  }`,
                }}
              />
              <StatsRow
                name="Augmentations Installed"
                color={Settings.theme.primary}
                data={{ content: String(Player.augmentations.length) }}
              />
              <StatsRow name="Karma" color={Settings.theme.primary} data={{ content: formatNumber(Player.karma, 3) }} />
            </TableBody>
          </Table>
        </Paper>
        <Paper sx={{ p: 1 }}>
          <Typography variant="h5">Skills</Typography>
          <Table>
            <TableBody>
              <StatsRow
                name="Hacking"
                color={Settings.theme.hack}
                data={{ level: Player.skills.hacking, exp: Player.exp.hacking }}
              />
              <StatsRow
                name="Strength"
                color={Settings.theme.combat}
                data={{ level: Player.skills.strength, exp: Player.exp.strength }}
              />
              <StatsRow
                name="Defense"
                color={Settings.theme.combat}
                data={{ level: Player.skills.defense, exp: Player.exp.defense }}
              />
              <StatsRow
                name="Dexterity"
                color={Settings.theme.combat}
                data={{ level: Player.skills.dexterity, exp: Player.exp.dexterity }}
              />
              <StatsRow
                name="Agility"
                color={Settings.theme.combat}
                data={{ level: Player.skills.agility, exp: Player.exp.agility }}
              />
              <StatsRow
                name="Charisma"
                color={Settings.theme.cha}
                data={{ level: Player.skills.charisma, exp: Player.exp.charisma }}
              />
              {Player.skills.intelligence > 0 && canAccessBitNodeFeature(5) && (
                <StatsRow
                  name="Intelligence"
                  color={Settings.theme.int}
                  data={{ level: Player.skills.intelligence, exp: Player.exp.intelligence }}
                />
              )}
            </TableBody>
          </Table>
        </Paper>
      </Box>

      <Paper sx={{ p: 1, mb: 1 }}>
        <Typography variant="h5" color="primary" sx={{ display: "flex", alignItems: "center", flexWrap: "wrap" }}>
          Multipliers
          {canAccessBitNodeFeature(5) && (
            <Tooltip
              title={
                <Typography>
                  Displays your current multipliers.
                  <br />
                  <br />
                  When there is a dim number next to a multiplier, that means that the multiplier in question is being
                  affected by BitNode multipliers.
                  <br />
                  <br />
                  The dim number is the raw multiplier, and the undimmed number is the effective multiplier, as dictated
                  by the BitNode.
                </Typography>
              }
            >
              <Info sx={{ ml: 1, mb: 0.5 }} color="info" />
            </Tooltip>
          )}
        </Typography>
        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: 1 }}>
          <Box>
            <MultiplierTable
              rows={[
                {
                  mult: "Hacking Speed",
                  value: Player.mults.hacking_speed,
                  effValue: Player.mults.hacking_speed * currentNodeMults.HackingSpeedMultiplier,
                  tooltipText: "Affects hack(), grow() and weaken()",
                },
                {
                  mult: "Hack Success Chance",
                  value: Player.mults.hacking_chance,
                },
                {
                  mult: "Hack Power",
                  value: Player.mults.hacking_money,
                  effValue: Player.mults.hacking_money * currentNodeMults.ScriptHackMoney,
                },
                {
                  mult: "Grow Power",
                  value: Player.mults.hacking_grow,
                  effValue: Player.mults.hacking_grow * currentNodeMults.ServerGrowthRate,
                },
              ]}
              color={Settings.theme.hack}
            />
            <MultiplierTable
              rows={[
                {
                  mult: "Hacking Level",
                  value: Player.mults.hacking,
                  effValue: Player.mults.hacking * currentNodeMults.HackingLevelMultiplier,
                },
                {
                  mult: "Hacking Experience",
                  value: Player.mults.hacking_exp,
                  effValue: Player.mults.hacking_exp * currentNodeMults.HackExpGain,
                },
              ]}
              color={Settings.theme.hack}
            />
            <MultiplierTable
              rows={[
                {
                  mult: "Strength Level",
                  value: Player.mults.strength,
                  effValue: Player.mults.strength * currentNodeMults.StrengthLevelMultiplier,
                },
                {
                  mult: "Strength Experience",
                  value: Player.mults.strength_exp,
                },
              ]}
              color={Settings.theme.combat}
            />
            <MultiplierTable
              rows={[
                {
                  mult: "Defense Level",
                  value: Player.mults.defense,
                  effValue: Player.mults.defense * currentNodeMults.DefenseLevelMultiplier,
                },
                {
                  mult: "Defense Experience",
                  value: Player.mults.defense_exp,
                },
              ]}
              color={Settings.theme.combat}
            />
            <MultiplierTable
              rows={[
                {
                  mult: "Dexterity Level",
                  value: Player.mults.dexterity,
                  effValue: Player.mults.dexterity * currentNodeMults.DexterityLevelMultiplier,
                },
                {
                  mult: "Dexterity Experience",
                  value: Player.mults.dexterity_exp,
                },
              ]}
              color={Settings.theme.combat}
            />
            <MultiplierTable
              rows={[
                {
                  mult: "Agility Level",
                  value: Player.mults.agility,
                  effValue: Player.mults.agility * currentNodeMults.AgilityLevelMultiplier,
                },
                {
                  mult: "Agility Experience",
                  value: Player.mults.agility_exp,
                },
              ]}
              color={Settings.theme.combat}
            />
            <MultiplierTable
              rows={[
                {
                  mult: "Charisma Level",
                  value: Player.mults.charisma,
                  effValue: Player.mults.charisma * currentNodeMults.CharismaLevelMultiplier,
                },
                {
                  mult: "Charisma Experience",
                  value: Player.mults.charisma_exp,
                },
              ]}
              color={Settings.theme.cha}
              noMargin
            />
          </Box>

          <Box>
            <MultiplierTable
              rows={[
                {
                  mult: "Hacknet Production",
                  value: Player.mults.hacknet_node_money,
                  effValue: Player.mults.hacknet_node_money * currentNodeMults.HacknetNodeMoney,
                },
                {
                  mult: "Hacknet Purchase Cost",
                  value: Player.mults.hacknet_node_purchase_cost,
                },
                {
                  mult: "Hacknet RAM Upgrade Cost",
                  value: Player.mults.hacknet_node_ram_cost,
                },
                {
                  mult: "Hacknet Core Purchase Cost",
                  value: Player.mults.hacknet_node_core_cost,
                },
                {
                  mult: "Hacknet Level Upgrade Cost",
                  value: Player.mults.hacknet_node_level_cost,
                },
              ]}
              color={Settings.theme.primary}
            />
            <MultiplierTable
              rows={[
                {
                  mult: "Company Reputation Gain",
                  value: Player.mults.company_rep,
                  effValue: Player.mults.company_rep * currentNodeMults.CompanyWorkRepGain,
                  color: Settings.theme.rep,
                },
                {
                  mult: "Faction Reputation Gain",
                  value: Player.mults.faction_rep,
                  effValue: Player.mults.faction_rep * currentNodeMults.FactionWorkRepGain,
                  color: Settings.theme.rep,
                },
                {
                  mult: "Salary",
                  value: Player.mults.work_money,
                  effValue: Player.mults.work_money * currentNodeMults.CompanyWorkMoney,
                  color: Settings.theme.money,
                },
              ]}
              color={Settings.theme.money}
            />
            <MultiplierTable
              rows={[
                {
                  mult: "Crime Success Chance",
                  value: Player.mults.crime_success,
                  effValue: Player.mults.crime_success * currentNodeMults.CrimeSuccessRate,
                },
                {
                  mult: "Crime Money",
                  value: Player.mults.crime_money,
                  effValue: Player.mults.crime_money * currentNodeMults.CrimeMoney,
                  color: Settings.theme.money,
                },
              ]}
              color={Settings.theme.combat}
            />
            {hasDarknetAccess() && (
              <MultiplierTable
                rows={[
                  {
                    mult: "Darknet Money",
                    value: Player.mults.dnet_money,
                    effValue: Player.mults.dnet_money * currentNodeMults.DarknetMoneyMultiplier,
                  },
                ]}
                color={Settings.theme.money}
              />
            )}
            {Player.canAccessBladeburner() && currentNodeMults.BladeburnerRank > 0 && (
              <MultiplierTable
                rows={[
                  {
                    mult: "Bladeburner Success Chance",
                    value: Player.mults.bladeburner_success_chance,
                  },
                  {
                    mult: "Bladeburner Max Stamina",
                    value: Player.mults.bladeburner_max_stamina,
                  },
                  {
                    mult: "Bladeburner Stamina Gain",
                    value: Player.mults.bladeburner_stamina_gain,
                  },
                  {
                    mult: "Bladeburner Field Analysis Effectiveness",
                    value: Player.mults.bladeburner_analysis,
                  },
                ]}
                color={Settings.theme.primary}
                noMargin={!canAccessBitNodeFeature(14)}
              />
            )}
            {canAccessBitNodeFeature(14) && (
              <MultiplierTable
                rows={[
                  {
                    mult: "IPvGO Node Power Bonus",
                    value: Player.activeSourceFileLvl(14) ? 2 * currentNodeMults.GoPower : currentNodeMults.GoPower,
                  },
                  {
                    mult: "IPvGO Max Rep Converted to Favor",
                    value: getMaxRep(),
                    isNumber: true,
                    tooltipText: `IPvGO winstreaks award favor by giving reputation that's immediately converted to favor.
                    Max Rep Converted To Favor limits how much converted rep you can gain for a single faction, and determines
                    converted rep gained per winstreak bonus.`,
                  },
                ]}
                color={Settings.theme.combat}
                noMargin
              />
            )}
          </Box>
        </Box>
      </Paper>

      <Paper sx={{ p: 1, mb: 1 }}>
        <Typography variant="h5">Time Played</Typography>
        <Table>
          <TableBody>
            {timeRows.map(([name, content]) => (
              <StatsRow key={name} name={name} color={Settings.theme.primary} data={{ content: content }} />
            ))}
          </TableBody>
        </Table>
      </Paper>

      <CurrentBitNode />

      {canAccessBitNodeFeature(5) && (
        <Paper sx={{ p: 1, mb: 1 }}>
          <Typography variant="h5">BitNode Multipliers</Typography>
          {Player.bitNodeN === 1 ? (
            <Typography variant="body2" color="secondary" sx={{ mt: 0.5 }}>
              Standard 100% multipliers (no BitNode penalties in BitNode-1).
            </Typography>
          ) : (
            <BitNodeMultipliersDisplay n={Player.bitNodeN} hideMultsIfCannotAccessFeature={true} />
          )}
        </Paper>
      )}

      {moneyOpen && <MoneyModal open={moneyOpen} onClose={() => setMoneyOpen(false)} />}
      {employersOpen && <EmployersModal open={employersOpen} onClose={() => setEmployersOpen(false)} />}
    </Container>
  );
}
