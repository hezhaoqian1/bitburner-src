import React, { useState } from "react";

import { purchaseHashUpgrade } from "../HacknetHelpers";
import { HashManager } from "../HashManager";
import { HashUpgrade } from "../HashUpgrade";
import { getHashUpgradeDisabledReason } from "../hacknetGuidance";

import { ServerDropdown } from "../../ui/React/ServerDropdown";
import { CompanyDropdown } from "../../ui/React/CompanyDropdown";

import { dialogBoxCreate } from "../../ui/React/DialogBox";
import { CopyableText } from "../../ui/React/CopyableText";
import { Hashes } from "../../ui/React/Hashes";
import { Player } from "@player";
import { Companies } from "../../Company/Companies";
import { GetServer } from "../../Server/AllServers";
import { Server } from "../../Server/Server";
import { formatMoney, formatNumber } from "../../ui/formatNumber";

import Typography from "@mui/material/Typography";
import Paper from "@mui/material/Paper";
import Button from "@mui/material/Button";
import Tooltip from "@mui/material/Tooltip";
import { SelectChangeEvent } from "@mui/material/Select";
import { CompanyName, FactionName, HashUpgradeEnum } from "@enums";
import { PartialRecord } from "../../Types/Record";
import { isMember } from "../../utils/EnumHelper";
import { ServerOwnershipType } from "../../Server/ServerHelpers";

interface IProps {
  hashManager: HashManager;
  upg: HashUpgrade;
  count?: number;
  rerender: () => void;
}

// Key is the hash upgrade name
const serversMap: Record<string, string> = {};
const companiesMap: PartialRecord<string, CompanyName> = {};

export function HacknetUpgradeElem(props: IProps): React.ReactElement {
  const [selectedServer, setSelectedServer] = useState(
    serversMap[props.upg.name] ? serversMap[props.upg.name] : FactionName.ECorp.toLowerCase(),
  );
  function changeTargetServer(event: SelectChangeEvent): void {
    setSelectedServer(event.target.value);
    serversMap[props.upg.name] = event.target.value;
  }
  const [selectedCompany, setSelectedCompany] = useState(companiesMap[props.upg.name] ?? CompanyName.NoodleBar);
  function changeTargetCompany(event: SelectChangeEvent<CompanyName>): void {
    if (!isMember("CompanyName", event.target.value)) return;
    setSelectedCompany(event.target.value);
    companiesMap[props.upg.name] = event.target.value;
  }

  const hashManager = props.hashManager;
  const upg = props.upg;
  const purchaseCount =
    typeof props.count === "number" && Number.isInteger(props.count) && props.count > 0 ? props.count : 1;
  // Call getUpgradeCost strictly once per render (preserving Q6-7c 5Hz perf budget)
  const cost = hashManager.getUpgradeCost(upg.name, purchaseCount);
  const safeCost = Number.isFinite(cost) && cost >= 0 ? cost : Infinity;
  const level = hashManager.upgrades[upg.name] ?? 0;
  const effect = upg.effectText(level);

  const requiresCorporation =
    upg.name === HashUpgradeEnum.SellForCorporationFunds || upg.name === HashUpgradeEnum.ExchangeForCorporationResearch;
  const requiresBladeburner =
    upg.name === HashUpgradeEnum.ExchangeForBladeburnerRank || upg.name === HashUpgradeEnum.ExchangeForBladeburnerSP;

  const disableStatus = getHashUpgradeDisabledReason({
    cost: safeCost,
    hashes: hashManager.hashes,
    capacity: hashManager.capacity,
    hasCorporation: Player.corporation !== null,
    hasBladeburner: Player.bladeburner !== null,
    requiresCorporation,
    requiresBladeburner,
  });

  const safeCap = Number.isFinite(hashManager.capacity) ? Math.max(0, hashManager.capacity) : 0;
  const canPurchase = !disableStatus.disabled;
  const disabledReason =
    disableStatus.kind === "capacity"
      ? `Exceeds hash capacity (need ${formatNumber(safeCost, 2)} capacity — upgrade Hacknet Server Cache).`
      : disableStatus.kind === "insufficient"
      ? `Not enough hashes (need ${formatNumber(disableStatus.deficit, 2)} more).`
      : disableStatus.reason;
  const buyLabel = purchaseCount > 1 ? `Buy x${purchaseCount}` : "Buy";

  function purchase(): void {
    if (!canPurchase) {
      return;
    }
    const result = purchaseHashUpgrade(
      upg.name,
      upg.name === HashUpgradeEnum.CompanyFavor ? selectedCompany : selectedServer,
      purchaseCount,
    );
    if (!result.success) {
      dialogBoxCreate(`Failed to purchase upgrade. Reason: ${result.message} `);
    }
    props.rerender();
  }

  let targetPreview: string | null = null;
  if (upg.name === HashUpgradeEnum.ReduceMinimumSecurity) {
    const srv = GetServer(selectedServer);
    if (srv instanceof Server) {
      targetPreview = `Current min security on ${srv.hostname}: ${formatNumber(srv.minDifficulty, 2)} (floor: 1)`;
    }
  } else if (upg.name === HashUpgradeEnum.IncreaseMaximumMoney) {
    const srv = GetServer(selectedServer);
    if (srv instanceof Server) {
      targetPreview = `Current max money on ${srv.hostname}: ${formatMoney(srv.moneyMax)} (softcap: $10t)`;
    }
  } else if (upg.name === HashUpgradeEnum.CompanyFavor) {
    const comp = Companies[selectedCompany];
    if (comp) {
      targetPreview = `Current favor with ${selectedCompany}: ${formatNumber(comp.favor, 2)}`;
    }
  }

  return (
    <Paper sx={{ p: 1.25 }}>
      <CopyableText value={upg.name} />
      <Typography>
        Cost: {Number.isFinite(safeCost) ? <Hashes hashes={safeCost} /> : "Unavailable"}
        {purchaseCount > 1 ? ` (x${purchaseCount})` : ""}, Bought: {level} times
      </Typography>

      <Typography>{upg.desc}</Typography>
      {targetPreview !== null && (
        <Typography variant="body2" color="secondary" sx={{ mt: 0.25 }}>
          {targetPreview}
        </Typography>
      )}
      {disableStatus.kind === "capacity" && (
        <Typography variant="body2" sx={{ color: "warning.main", fontWeight: 600, mt: 0.25 }}>
          Exceeds hash capacity ({formatNumber(safeCap, 2)}) — upgrade Hacknet Server Cache to save enough hashes.
        </Typography>
      )}
      {!upg.hasTargetServer && !upg.hasTargetCompany && (
        <Tooltip title={!canPurchase && disabledReason ? <Typography>{disabledReason}</Typography> : ""}>
          <span>
            <Button onClick={purchase} disabled={!canPurchase} sx={{ mt: 0.5 }}>
              {buyLabel}
            </Button>
          </span>
        </Tooltip>
      )}
      {upg.hasTargetServer && (
        <ServerDropdown
          purchase={purchase}
          canPurchase={canPurchase}
          disabledReason={disabledReason}
          buttonLabel={buyLabel}
          value={selectedServer}
          serverType={ServerOwnershipType.Foreign}
          onChange={changeTargetServer}
        />
      )}
      {upg.hasTargetCompany && (
        <CompanyDropdown
          purchase={purchase}
          canPurchase={canPurchase}
          disabledReason={disabledReason}
          buttonLabel={buyLabel}
          value={selectedCompany}
          onChange={changeTargetCompany}
        />
      )}
      {level > 0 && effect && <Typography sx={{ mt: 0.5 }}>{effect}</Typography>}
    </Paper>
  );
}
