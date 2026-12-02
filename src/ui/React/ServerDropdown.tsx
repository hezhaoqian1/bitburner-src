/**
 * Creates a dropdown (select HTML element) with server hostnames as options
 *
 * Configurable to only contain certain types of servers
 */
import React, { useRef } from "react";
import { GetAllServers } from "../../Server/AllServers";
import Select, { SelectChangeEvent } from "@mui/material/Select";
import MenuItem from "@mui/material/MenuItem";
import Button from "@mui/material/Button";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { checkServerOwnership, ServerOwnershipType } from "../../Server/ServerHelpers";

interface IProps {
  purchase: () => void;
  canPurchase: boolean;
  serverType: ServerOwnershipType;
  onChange: (event: SelectChangeEvent) => void;
  value: string;
  disabledReason?: string;
  buttonLabel?: string;
}

interface CachedServerOptions {
  serverType: ServerOwnershipType;
  rawHostnames: string[];
  sortedHostnames: string[];
  menuItems: React.ReactElement[];
}

export function ServerDropdown(props: IProps): React.ReactElement {
  const cacheRef = useRef<CachedServerOptions | null>(null);
  const allServers = GetAllServers();

  let menuItems: React.ReactElement[] | null = null;
  let sortedHostnames: string[] = [];
  const cached = cacheRef.current;
  if (cached !== null && cached.serverType === props.serverType) {
    let matchIndex = 0;
    let isSame = true;
    for (const server of allServers) {
      if (!checkServerOwnership(server, props.serverType)) {
        continue;
      }
      if (matchIndex >= cached.rawHostnames.length || cached.rawHostnames[matchIndex] !== server.hostname) {
        isSame = false;
        break;
      }
      matchIndex++;
    }
    if (isSame && matchIndex === cached.rawHostnames.length) {
      menuItems = cached.menuItems;
      sortedHostnames = cached.sortedHostnames;
    }
  }

  if (menuItems === null) {
    const rawHostnames: string[] = [];
    for (const server of allServers) {
      if (checkServerOwnership(server, props.serverType)) {
        rawHostnames.push(server.hostname);
      }
    }
    sortedHostnames = [...rawHostnames].sort((a, b) => a.localeCompare(b));
    menuItems = sortedHostnames.map((hostname) => (
      <MenuItem key={hostname} value={hostname}>
        {hostname}
      </MenuItem>
    ));
    cacheRef.current = { serverType: props.serverType, rawHostnames, sortedHostnames, menuItems };
  }

  const safeValue = sortedHostnames.includes(props.value) ? props.value : sortedHostnames[0] ?? "";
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
      value={safeValue}
      onChange={props.onChange}
    >
      {menuItems}
    </Select>
  );
}
