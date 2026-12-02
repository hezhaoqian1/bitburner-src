import React, { useEffect, useState } from "react";

import { Modal } from "../../ui/React/Modal";
import { Money } from "../../ui/React/Money";
import Box from "@mui/material/Box";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import TextField from "@mui/material/TextField";
import Button from "@mui/material/Button";
import { KEY } from "../../utils/KeyboardEventKey";

interface IProps {
  open: boolean;
  onClose: () => void;
  text: string;
  placeText: string;
  place: (price: number) => void;
  currentPrice?: number;
  triggerDescription?: string;
}

export function PlaceOrderModal(props: IProps): React.ReactElement {
  const [priceInput, setPriceInput] = useState("");

  useEffect(() => {
    if (!props.open) {
      setPriceInput("");
    }
  }, [props.open]);

  const trimmed = priceInput.trim();
  const parsedPrice = trimmed !== "" ? Number(trimmed) : Number.NaN;
  const isValidPrice = Number.isFinite(parsedPrice) && parsedPrice > 0;
  const showInvalidError = trimmed !== "" && !isValidPrice;
  const currentPrice =
    typeof props.currentPrice === "number" && Number.isFinite(props.currentPrice) && props.currentPrice > 0
      ? props.currentPrice
      : null;

  function handleClose(): void {
    setPriceInput("");
    props.onClose();
  }

  function submitOrder(): void {
    if (!isValidPrice) return;
    props.place(parsedPrice);
    handleClose();
  }

  function onChange(event: React.ChangeEvent<HTMLInputElement>): void {
    setPriceInput(event.target.value);
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>): void {
    if (event.key === KEY.ENTER) {
      event.preventDefault();
      submitOrder();
    }
  }

  return (
    <Modal open={props.open} onClose={handleClose}>
      <Typography>{props.text}</Typography>
      {currentPrice !== null && (
        <Typography variant="body2" color="secondary" sx={{ mt: 0.75 }}>
          Current Price: <Money money={currentPrice} />
        </Typography>
      )}
      {props.triggerDescription && (
        <Typography variant="body2" color="secondary" sx={{ mt: 0.5, mb: 1 }}>
          {props.triggerDescription}
        </Typography>
      )}
      <TextField
        autoFocus
        type="number"
        value={priceInput}
        onChange={onChange}
        onKeyDown={onKeyDown}
        placeholder="price"
        sx={{ mt: 0.75, width: "100%" }}
        InputProps={{
          endAdornment: (
            <Tooltip title={!isValidPrice ? <Typography>Enter a positive target price</Typography> : ""}>
              <span>
                <Button disabled={!isValidPrice} onClick={submitOrder} sx={{ whiteSpace: "nowrap" }}>
                  {props.placeText}
                </Button>
              </span>
            </Tooltip>
          ),
        }}
      />
      {showInvalidError && (
        <Typography variant="body2" sx={{ color: "error.main", mt: 0.75 }}>
          Price must be a positive number.
        </Typography>
      )}
      <Box sx={{ display: "flex", justifyContent: "flex-end", mt: 1.25 }}>
        <Button size="small" onClick={handleClose}>
          Cancel
        </Button>
      </Box>
    </Modal>
  );
}
