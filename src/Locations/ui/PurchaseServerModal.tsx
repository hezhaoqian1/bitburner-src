import React, { useEffect, useState } from "react";
import { GetServer } from "../../Server/AllServers";
import { getCloudServerLimit, purchaseServer } from "../../Server/ServerPurchases";
import { isIPAddress } from "../../Types/strings";
import { formatMoney, formatRam } from "../../ui/formatNumber";
import { Money } from "../../ui/React/Money";
import { Modal } from "../../ui/React/Modal";
import { Player } from "@player";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import TextField from "@mui/material/TextField";
import Button from "@mui/material/Button";
import { KEY } from "../../utils/KeyboardEventKey";

interface IProps {
  open: boolean;
  onClose: () => void;
  ram: number;
  cost: number;
}

interface HostnameValidation {
  error: string | null;
  warning: string | null;
}

function validatePurchaseHostname(sanitized: string): HostnameValidation {
  if (sanitized === "") {
    return { error: null, warning: null };
  }
  if (isIPAddress(sanitized)) {
    return {
      error: `'${sanitized}' is an IP address — enter a hostname instead.`,
      warning: null,
    };
  }
  if (sanitized.startsWith("hacknet-node-") || sanitized.startsWith("hacknet-server-")) {
    return {
      error: `'${sanitized}' uses a reserved prefix ('hacknet-node-' / 'hacknet-server-').`,
      warning: null,
    };
  }
  if (GetServer(sanitized) != null) {
    let candidate = sanitized;
    if (candidate.slice(-2) !== "-0") {
      candidate = `${candidate}-0`;
    }
    let resolved: string | null = null;
    for (let i = 0; i < 200; ++i) {
      candidate = candidate.replace(/-[0-9]+$/, `-${i}`);
      if (GetServer(candidate) == null) {
        resolved = candidate;
        break;
      }
    }
    if (resolved === null) {
      return {
        error: "All auto-numbered variants up to -199 are already in use — choose a different name.",
        warning: null,
      };
    }
    return {
      error: null,
      warning: `Hostname '${sanitized}' is already in use — will be created as '${resolved}'.`,
    };
  }
  return { error: null, warning: null };
}

function findSuggestedHostname(): string | null {
  for (let i = 0; i < 200; ++i) {
    const candidate = `pserv-${i}`;
    if (GetServer(candidate) == null) {
      return candidate;
    }
  }
  return null;
}

/** React Component for the popup used to purchase a new server. */
export function PurchaseServerModal(props: IProps): React.ReactElement {
  const [hostname, setHostname] = useState("");

  useEffect(() => {
    if (!props.open) {
      setHostname("");
    }
  }, [props.open]);

  const sanitizedHostname = hostname.replace(/\s+/g, "");
  const { error: validationError, warning: collisionWarning } = validatePurchaseHostname(sanitizedHostname);
  const reachServerLimit = Player.purchasedServers.length >= getCloudServerLimit();
  const canAfford = Number.isFinite(props.cost) && Number.isFinite(Player.money) && Player.money >= props.cost;
  const deficit = props.cost - Player.money;
  const canBuy = sanitizedHostname !== "" && validationError === null && canAfford && !reachServerLimit;
  const suggestedName = hostname === "" ? findSuggestedHostname() : null;

  function handleClose(): void {
    setHostname("");
    props.onClose();
  }

  function tryToPurchaseServer(): void {
    if (!canBuy) {
      return;
    }
    purchaseServer(sanitizedHostname, props.ram);
    handleClose();
  }

  function onKeyUp(event: React.KeyboardEvent<HTMLInputElement>): void {
    if (event.key === KEY.ENTER) tryToPurchaseServer();
  }

  function onChange(event: React.ChangeEvent<HTMLInputElement>): void {
    // Players may accidentally include whitespace in the hostname and later wonder why they cannot use the cloud APIs.
    // For example, they intend the hostname to be "foobar", but type "foobar " or "foo bar" instead.
    setHostname(event.target.value.replace(/\s+/g, ""));
  }

  return (
    <Modal open={props.open} onClose={handleClose}>
      <Typography>
        Would you like to purchase a new cloud server with {formatRam(props.ram)} of RAM for{" "}
        <Money money={props.cost} forPurchase={true} />?
      </Typography>
      <br />
      <br />
      <Typography> Please enter the server hostname below:</Typography>
      <br />

      <TextField
        autoFocus
        value={hostname}
        onKeyUp={onKeyUp}
        onChange={onChange}
        type="text"
        placeholder="Unique Hostname"
        InputProps={{
          endAdornment: (
            <Button onClick={tryToPurchaseServer} disabled={!canBuy}>
              Buy
            </Button>
          ),
        }}
      />
      <Typography variant="body2" color="secondary" sx={{ mt: 1 }}>
        Spaces are removed automatically (e.g. pserv-0).
      </Typography>
      {validationError && (
        <Typography variant="body2" sx={{ color: "error.main", mt: 1 }}>
          {validationError}
        </Typography>
      )}
      {collisionWarning && (
        <Typography variant="body2" sx={{ color: "warning.main", mt: 1 }}>
          {collisionWarning}
        </Typography>
      )}
      {reachServerLimit && (
        <Typography variant="body2" sx={{ color: "warning.main", mt: 1 }}>
          Cloud server limit reached.
        </Typography>
      )}
      {!reachServerLimit && !canAfford && (
        <Typography variant="body2" sx={{ color: "warning.main", mt: 1 }}>
          {Number.isFinite(deficit) && deficit > 0
            ? `Not enough money (need ${formatMoney(deficit)} more)`
            : "Not enough money"}
        </Typography>
      )}
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, mt: 1.5, flexWrap: "wrap" }}>
        {suggestedName !== null && (
          <Button size="small" onClick={() => setHostname(suggestedName)}>
            Use {suggestedName}
          </Button>
        )}
        <Button size="small" onClick={handleClose}>
          Cancel
        </Button>
      </Box>
    </Modal>
  );
}
