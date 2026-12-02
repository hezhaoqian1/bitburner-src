import type { CompanyName } from "../../Enums";

import React from "react";

import Select, { SelectChangeEvent } from "@mui/material/Select";
import MenuItem from "@mui/material/MenuItem";
import Button from "@mui/material/Button";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { Companies } from "../../Company/Companies";
import { getRecordKeys } from "../../Types/Record";

interface IProps {
  purchase: () => void;
  canPurchase: boolean;
  onChange: (event: SelectChangeEvent<CompanyName>) => void;
  value: CompanyName;
  disabledReason?: string;
  buttonLabel?: string;
}

const sortedCompanies = getRecordKeys(Companies).sort((a, b) => a.localeCompare(b));

export function CompanyDropdown(props: IProps): React.ReactElement {
  const companies = [];
  for (const company of sortedCompanies) {
    companies.push(
      <MenuItem key={company} value={company}>
        {company}
      </MenuItem>,
    );
  }

  const tooltipText = !props.canPurchase && props.disabledReason ? props.disabledReason : "";

  return (
    <Select
      startAdornment={
        <Tooltip title={tooltipText ? <Typography>{tooltipText}</Typography> : ""}>
          <span>
            <Button onClick={props.purchase} disabled={!props.canPurchase}>
              {props.buttonLabel ?? "Buy"}
            </Button>
          </span>
        </Tooltip>
      }
      sx={{ mx: 1, mt: 0.5 }}
      value={props.value}
      onChange={props.onChange}
    >
      {companies}
    </Select>
  );
}
