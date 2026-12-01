import { TextField, StandardTextFieldProps } from "@mui/material";
import type { SxProps, Theme } from "@mui/material/styles";
import type { SystemStyleObject } from "@mui/system";
import React from "react";
import { Settings } from "../../Settings/Settings";
import { parseBigNumber } from "../formatNumber";

type SxItem = boolean | SystemStyleObject<Theme> | ((theme: Theme) => SystemStyleObject<Theme>);

function isSxArray(sx: SxProps<Theme>): sx is readonly SxItem[] {
  return Array.isArray(sx);
}

interface IProps extends Omit<StandardTextFieldProps, "onChange" | "value"> {
  onChange: (v: number) => void;
  value?: string | number;
  onTextChange?: (raw: string) => void;
}

export function NumberInput({ onChange, onTextChange, sx, ...rest }: IProps): React.ReactElement {
  const baseSx: SystemStyleObject<Theme> = {
    "& .MuiInputBase-input": {
      color: Settings.theme.primary,
      "&::placeholder": {
        color: Settings.theme.secondary,
        opacity: 0.85,
      },
    },
  };
  const mergedSx: SxProps<Theme> = !sx ? baseSx : isSxArray(sx) ? [baseSx, ...sx] : [baseSx, sx];

  return (
    <TextField
      {...rest}
      sx={mergedSx}
      onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
        const raw = event.target.value;
        onTextChange?.(raw);
        const amt = parseBigNumber(raw);
        if (raw === "" || isNaN(amt)) onChange(NaN);
        else onChange(amt);
      }}
    />
  );
}
