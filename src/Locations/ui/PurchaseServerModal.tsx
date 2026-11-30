import React, { useEffect, useState } from "react";
import { getCloudServerLimit, purchaseServer } from "../../Server/ServerPurchases";
import { formatRam } from "../../ui/formatNumber";
import { Money } from "../../ui/React/Money";
import { Modal } from "../../ui/React/Modal";
import { Player } from "@player";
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

/** React Component for the popup used to purchase a new server. */
export function PurchaseServerModal(props: IProps): React.ReactElement {
  const [hostname, setHostname] = useState("");

  useEffect(() => {
    if (!props.open) {
      setHostname("");
    }
  }, [props.open]);

  const reachServerLimit = Player.purchasedServers.length >= getCloudServerLimit();
  const canBuy = hostname !== "" && Player.canAfford(props.cost) && !reachServerLimit;

  function handleClose(): void {
    setHostname("");
    props.onClose();
  }

  function tryToPurchaseServer(): void {
    const sanitizedHostname = hostname.replace(/\s+/g, "");
    if (sanitizedHostname === "" || !Player.canAfford(props.cost) || reachServerLimit) {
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
    </Modal>
  );
}
