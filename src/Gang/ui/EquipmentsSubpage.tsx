import React, { useState } from "react";
import { useGang } from "./Context";

import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import Tooltip from "@mui/material/Tooltip";
import Box from "@mui/material/Box";
import Paper from "@mui/material/Paper";
import Select, { SelectChangeEvent } from "@mui/material/Select";
import { MenuItem, Table, TableBody, TextField } from "@mui/material";
import SearchIcon from "@mui/icons-material/Search";

import { formatMoney, formatMultiplier, formatPercent } from "../../ui/formatNumber";
import { GangMemberUpgrades } from "../GangMemberUpgrades";
import { GangMemberUpgrade } from "../GangMemberUpgrade";
import { Money } from "../../ui/React/Money";
import { GangMember } from "../GangMember";
import { UpgradeType } from "../data/upgrades";
import { Player } from "@player";
import { Settings } from "../../Settings/Settings";
import { StatsRow } from "../../ui/React/StatsRow";
import { useRerender } from "../../ui/React/hooks";
import type { GangMemberUpgradeName } from "@nsdefs";
import { getRecordKeys } from "../../Types/Record";
import type { Gang } from "../Gang";

const UPGRADE_CATEGORY_NAMES = ["Weapons", "Armor", "Vehicles", "Rootkits", "Augmentations"] as const;
type UpgradeCategoryName = (typeof UPGRADE_CATEGORY_NAMES)[number];

const CATEGORY_TO_UPGRADE_TYPE: Record<UpgradeCategoryName, UpgradeType> = {
  Weapons: UpgradeType.Weapon,
  Armor: UpgradeType.Armor,
  Vehicles: UpgradeType.Vehicle,
  Rootkits: UpgradeType.Rootkit,
  Augmentations: UpgradeType.Augmentation,
};

const UPGRADES_BY_TYPE: Record<UpgradeType, GangMemberUpgrade[]> = {
  [UpgradeType.Weapon]: [],
  [UpgradeType.Armor]: [],
  [UpgradeType.Vehicle]: [],
  [UpgradeType.Rootkit]: [],
  [UpgradeType.Augmentation]: [],
};

const ALL_GANG_UPGRADES: GangMemberUpgrade[] = [];
for (const upgName of getRecordKeys(GangMemberUpgrades)) {
  const upg = GangMemberUpgrades[upgName];
  UPGRADES_BY_TYPE[upg.type].push(upg);
  ALL_GANG_UPGRADES.push(upg);
}

/** Compact signature of which equipment/aug upgrades are currently affordable for the gang. */
export function getEquipmentAffordabilitySignature(gang: Gang): string {
  const money = Player.money;
  if (!Number.isFinite(money)) {
    return "NaN";
  }
  let sig = "";
  for (let i = 0; i < ALL_GANG_UPGRADES.length; ++i) {
    const cost = gang.getUpgradeCost(ALL_GANG_UPGRADES[i]);
    sig += Number.isFinite(cost) && money >= cost ? "1" : "0";
  }
  return sig;
}

const PurchasedUpgrade = React.memo(function PurchasedUpgrade({
  upgName,
}: {
  upgName: GangMemberUpgradeName;
}): React.ReactElement {
  const upg = GangMemberUpgrades[upgName];
  return (
    <Paper sx={{ p: 1 }}>
      <Tooltip title={<Typography dangerouslySetInnerHTML={{ __html: upg.desc }} />}>
        <Typography>{upg.name}</Typography>
      </Tooltip>
    </Paper>
  );
});

interface IUpgradeButtonProps {
  upg: GangMemberUpgrade;
  rerender: () => void;
  member: GangMember;
}

function UpgradeButton(props: IUpgradeButtonProps): React.ReactElement {
  const gang = useGang();
  const upgradeCost = gang.getUpgradeCost(props.upg);
  const isUpgradable = Number.isFinite(upgradeCost) && Number.isFinite(Player.money) && Player.money >= upgradeCost;
  const deficit = upgradeCost - Player.money;
  function onClick(): void {
    if (!isUpgradable) return;
    props.member.buyUpgrade(props.upg);
    props.rerender();
  }
  return (
    <Tooltip
      title={
        <Box>
          <Typography dangerouslySetInnerHTML={{ __html: props.upg.desc }} />
          {!isUpgradable && (
            <Typography variant="body2" sx={{ color: "warning.main", mt: 0.5 }}>
              {Number.isFinite(deficit) && deficit > 0 ? `Need ${formatMoney(deficit)} more` : "Not enough money"}
            </Typography>
          )}
        </Box>
      }
    >
      <span>
        <Button
          disabled={!isUpgradable}
          onClick={onClick}
          sx={{ display: "flex", flexDirection: "column", width: "100%", height: "100%" }}
        >
          <Typography component="span" sx={{ display: "block" }}>
            {props.upg.name}
          </Typography>
          <Money money={upgradeCost} forPurchase />
        </Button>
      </span>
    </Tooltip>
  );
}

interface IPanelProps {
  member: GangMember;
}

function GangMemberUpgradePanel(props: IPanelProps): React.ReactElement {
  const rerender = useRerender();
  const [currentCategory, setCurrentCategory] = useState<UpgradeCategoryName>("Weapons");

  const onChange = (event: SelectChangeEvent): void => {
    const next = event.target.value;
    if (next in CATEGORY_TO_UPGRADE_TYPE) {
      setCurrentCategory(next as UpgradeCategoryName);
    }
  };

  const activeType = CATEGORY_TO_UPGRADE_TYPE[currentCategory];
  const ownedList = activeType === UpgradeType.Augmentation ? props.member.augmentations : props.member.upgrades;
  const ownedSet = new Set<GangMemberUpgradeName>(ownedList);
  const availableUpgrades = UPGRADES_BY_TYPE[activeType].filter((upg) => !ownedSet.has(upg.name));

  const asc = {
    hack: props.member.calculateAscensionMult(props.member.hack_asc_points),
    str: props.member.calculateAscensionMult(props.member.str_asc_points),
    def: props.member.calculateAscensionMult(props.member.def_asc_points),
    dex: props.member.calculateAscensionMult(props.member.dex_asc_points),
    agi: props.member.calculateAscensionMult(props.member.agi_asc_points),
    cha: props.member.calculateAscensionMult(props.member.cha_asc_points),
  };
  return (
    <Paper>
      <Box display="grid" sx={{ gridTemplateColumns: "1fr 1fr", m: 1, gap: 1 }}>
        <span>
          <Typography variant="h5" color="primary">
            {props.member.name} ({props.member.task})
          </Typography>
          <Tooltip
            title={
              <Typography>
                Hk: x{formatMultiplier(props.member.hack_mult * asc.hack)}(x
                {formatMultiplier(props.member.hack_mult)} Eq, x{formatMultiplier(asc.hack)} Asc)
                <br />
                St: x{formatMultiplier(props.member.str_mult * asc.str)}
                (x{formatMultiplier(props.member.str_mult)} Eq, x{formatMultiplier(asc.str)} Asc)
                <br />
                Df: x{formatMultiplier(props.member.def_mult * asc.def)}
                (x{formatMultiplier(props.member.def_mult)} Eq, x{formatMultiplier(asc.def)} Asc)
                <br />
                Dx: x{formatMultiplier(props.member.dex_mult * asc.dex)}
                (x{formatMultiplier(props.member.dex_mult)} Eq, x{formatMultiplier(asc.dex)} Asc)
                <br />
                Ag: x{formatMultiplier(props.member.agi_mult * asc.agi)}
                (x{formatMultiplier(props.member.agi_mult)} Eq, x{formatMultiplier(asc.agi)} Asc)
                <br />
                Ch: x{formatMultiplier(props.member.cha_mult * asc.cha)}
                (x{formatMultiplier(props.member.cha_mult)} Eq, x{formatMultiplier(asc.cha)} Asc)
              </Typography>
            }
          >
            <Table>
              <TableBody>
                <StatsRow
                  name="Hacking"
                  color={Settings.theme.hack}
                  data={{ level: props.member.hack, exp: props.member.hack_exp }}
                />
                <StatsRow
                  name="Strength"
                  color={Settings.theme.combat}
                  data={{ level: props.member.str, exp: props.member.str_exp }}
                />
                <StatsRow
                  name="Defense"
                  color={Settings.theme.combat}
                  data={{ level: props.member.def, exp: props.member.def_exp }}
                />
                <StatsRow
                  name="Dexterity"
                  color={Settings.theme.combat}
                  data={{ level: props.member.dex, exp: props.member.dex_exp }}
                />
                <StatsRow
                  name="Agility"
                  color={Settings.theme.combat}
                  data={{ level: props.member.agi, exp: props.member.agi_exp }}
                />
                <StatsRow
                  name="Charisma"
                  color={Settings.theme.cha}
                  data={{ level: props.member.cha, exp: props.member.cha_exp }}
                />
              </TableBody>
            </Table>
          </Tooltip>
        </span>

        <span>
          <Select onChange={onChange} value={currentCategory} sx={{ width: "100%", mb: 1 }}>
            {UPGRADE_CATEGORY_NAMES.map((k, i) => (
              <MenuItem key={i + 1} value={k}>
                <Typography variant="h6">{k}</Typography>
              </MenuItem>
            ))}
          </Select>

          <Box sx={{ width: "100%" }}>
            {availableUpgrades.length === 0 && <Typography>All upgrades owned!</Typography>}
            <Box display="grid" sx={{ gridTemplateColumns: "1fr 1fr" }}>
              {availableUpgrades.map((upg) => (
                <UpgradeButton key={upg.name} rerender={rerender} member={props.member} upg={upg} />
              ))}
            </Box>
          </Box>
        </span>
      </Box>

      <Typography sx={{ mx: 1 }}>Purchased Upgrades: </Typography>
      <Box display="grid" sx={{ gridTemplateColumns: "repeat(4, 1fr)", m: 1 }}>
        {props.member.upgrades.map((upg) => (
          <PurchasedUpgrade key={upg} upgName={upg} />
        ))}
        {props.member.augmentations.map((upg) => (
          <PurchasedUpgrade key={upg} upgName={upg} />
        ))}
      </Box>
    </Paper>
  );
}

/** React Component for the popup that manages gang members upgrades */
export function EquipmentsSubpage(): React.ReactElement {
  const gang = useGang();
  const [filter, setFilter] = useState("");

  const handleFilterChange = (event: React.ChangeEvent<HTMLInputElement>): void => {
    setFilter(event.target.value);
  };

  const trimmedFilter = filter.trim();
  const lowerFilter = trimmedFilter.toLowerCase();
  const members = gang.members.filter(
    (member) => member && (lowerFilter === "" || member.name.toLowerCase().includes(lowerFilter)),
  );

  return (
    <>
      <Tooltip
        title={
          <Typography>
            A discount on equipment and upgrades based on your gang's respect and power. More respect and power leads to
            more discounts.
          </Typography>
        }
      >
        <Typography sx={{ m: 1 }}>Discount: {formatPercent(1 - 1 / gang.getDiscount())}</Typography>
      </Tooltip>
      <Typography variant="body2" color="secondary" sx={{ mx: 1, mb: 1 }}>
        Non-Augmentation Equipment is lost on Ascension; Gang Augmentations persist across Ascension.
      </Typography>

      <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 1, m: 1 }}>
        <TextField
          value={filter}
          onChange={handleFilterChange}
          onKeyDown={(event) => {
            if (event.key === "Escape" && filter !== "") {
              setFilter("");
            }
          }}
          autoFocus
          InputProps={{
            startAdornment: <SearchIcon />,
            endAdornment:
              filter !== "" ? (
                <Button
                  size="small"
                  tabIndex={-1}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setFilter("")}
                  sx={{ minWidth: "auto", px: 1 }}
                >
                  Clear
                </Button>
              ) : undefined,
            spellCheck: false,
          }}
          placeholder="Filter by member name"
          sx={{ minWidth: { xs: "240px", sm: "280px" }, width: "25%" }}
        />
        {trimmedFilter.length > 0 && (
          <Typography variant="body2" color="secondary">
            Showing {members.length} of {gang.members.length}
          </Typography>
        )}
      </Box>

      {gang.members.length > 0 && members.length === 0 ? (
        <Paper sx={{ p: 1.5, m: 1 }}>
          <Typography color="secondary" sx={{ mb: 1 }}>
            No gang members match &quot;{trimmedFilter}&quot;.
          </Typography>
          <Button size="small" onClick={() => setFilter("")}>
            Clear filter
          </Button>
        </Paper>
      ) : (
        <Box display="grid" sx={{ gridTemplateColumns: { xs: "1fr", lg: "1fr 1fr" }, gap: 1, width: "100%" }}>
          {members.map((member: GangMember) => (
            <GangMemberUpgradePanel key={member.name} member={member} />
          ))}
        </Box>
      )}
    </>
  );
}
