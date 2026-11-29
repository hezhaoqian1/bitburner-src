import React, { useEffect, useState } from "react";

import { Modal } from "../../ui/React/Modal";
import Typography from "@mui/material/Typography";
import TextField from "@mui/material/TextField";
import Button from "@mui/material/Button";

interface IProps {
  open: boolean;
  onClose: () => void;
  text: string;
  placeText: string;
  place: (price: number) => void;
}

export function PlaceOrderModal(props: IProps): React.ReactElement {
  const [priceInput, setPriceInput] = useState("");

  useEffect(() => {
    if (!props.open) {
      setPriceInput("");
    }
  }, [props.open]);

  function handleClose(): void {
    setPriceInput("");
    props.onClose();
  }

  function onClick(): void {
    if (priceInput.trim() === "") return;
    const price = parseFloat(priceInput);
    if (!Number.isFinite(price) || price <= 0) return;
    props.place(price);
    handleClose();
  }

  function onChange(event: React.ChangeEvent<HTMLInputElement>): void {
    setPriceInput(event.target.value);
  }
  return (
    <Modal open={props.open} onClose={handleClose}>
      <Typography>{props.text}</Typography>
      <TextField
        autoFocus
        type="number"
        value={priceInput}
        onChange={onChange}
        placeholder="price"
        InputProps={{
          endAdornment: <Button onClick={onClick}>{props.placeText}</Button>,
        }}
      />
    </Modal>
  );
}
