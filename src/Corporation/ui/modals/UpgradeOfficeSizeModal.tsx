import React from "react";
import { formatMoney } from "../../../ui/formatNumber";
import * as corpConstants from "../../data/Constants";
import { OfficeSpace } from "../../OfficeSpace";
import { Corporation } from "../../Corporation";
import { upgradeOfficeSize } from "../../Actions";
import { Modal } from "../../../ui/React/Modal";
import { useCorporation } from "../Context";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import Tooltip from "@mui/material/Tooltip";
import Box from "@mui/material/Box";
import { calculateOfficeSizeUpgradeCost } from "../../helpers";
import { PositiveInteger } from "../../../types";

interface IUpgradeButton {
  cost: number;
  size: number;
  corp: Corporation;
  office: OfficeSpace;
  onClose: () => void;
  rerender: () => void;
}

function UpgradeSizeButton(props: IUpgradeButton): React.ReactElement {
  const corp = useCorporation();
  function upgradeSize(cost: number, increase: PositiveInteger): void {
    if (corp.funds < cost) {
      return;
    }

    upgradeOfficeSize(corp, props.office, increase);
    props.rerender();
    props.onClose();
  }
  return (
    <Tooltip title={formatMoney(props.cost)}>
      <span>
        <Button
          disabled={corp.funds < props.cost}
          onClick={() => upgradeSize(props.cost, props.size as PositiveInteger)}
        >
          +{props.size}
        </Button>
      </span>
    </Tooltip>
  );
}

interface IProps {
  open: boolean;
  onClose: () => void;
  office: OfficeSpace;
  rerender: () => void;
}

export function UpgradeOfficeSizeModal(props: IProps): React.ReactElement {
  const corp = useCorporation();

  // appears as +3 office size upgrade
  const upgradeSizeBase = corpConstants.officeInitialSize as PositiveInteger;
  const upgradeCostBase = calculateOfficeSizeUpgradeCost(props.office.size, upgradeSizeBase);

  // appears as +15 office size upgrade
  const upgradeSize5x = (5 * corpConstants.officeInitialSize) as PositiveInteger;
  const upgradeCost5x = calculateOfficeSizeUpgradeCost(props.office.size, upgradeSize5x);

  // optionally appears as largest affordable office size upgrade (up to +150)
  let upgradeSizeMax = 0;
  let upgradeCostMax = Infinity;
  for (let candidateSize = 150; candidateSize > 0; candidateSize -= corpConstants.officeInitialSize) {
    const candidateCost = calculateOfficeSizeUpgradeCost(props.office.size, candidateSize as PositiveInteger);
    if (Number.isFinite(candidateCost) && corp.funds >= candidateCost) {
      upgradeSizeMax = candidateSize;
      upgradeCostMax = candidateCost;
      break;
    }
  }

  return (
    <Modal open={props.open} onClose={props.onClose}>
      <Typography>Increase the size of your office space to fit additional employees!</Typography>
      <Box display="flex" alignItems="center">
        <Typography>Upgrade size: </Typography>
        <UpgradeSizeButton
          onClose={props.onClose}
          rerender={props.rerender}
          office={props.office}
          corp={corp}
          cost={upgradeCostBase}
          size={upgradeSizeBase}
        />
        <UpgradeSizeButton
          onClose={props.onClose}
          rerender={props.rerender}
          office={props.office}
          corp={corp}
          cost={upgradeCost5x}
          size={upgradeSize5x}
        />
        {upgradeSizeMax > 0 &&
          upgradeCostMax < Infinity &&
          upgradeSizeMax !== upgradeSizeBase &&
          upgradeSizeMax !== upgradeSize5x && (
            <UpgradeSizeButton
              onClose={props.onClose}
              rerender={props.rerender}
              office={props.office}
              corp={corp}
              cost={upgradeCostMax}
              size={upgradeSizeMax}
            />
          )}
      </Box>
    </Modal>
  );
}
