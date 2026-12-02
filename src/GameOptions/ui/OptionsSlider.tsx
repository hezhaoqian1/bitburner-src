import { Slider, Tooltip, Typography, Box } from "@mui/material";
import React, { useEffect, useState } from "react";

interface IProps {
  initialValue: number;
  callback: (event: Event | React.SyntheticEvent, newValue: number | number[]) => void;
  step: number;
  min: number;
  max: number;
  tooltip: React.ReactElement;
  label: string;
  marks?: boolean;
  formatValue?: (value: number) => string;
}

export const OptionsSlider = (props: IProps): React.ReactElement => {
  const [value, setValue] = useState(props.initialValue);

  useEffect(() => {
    setValue(props.initialValue);
  }, [props.initialValue]);

  const onChange = (_evt: Event, newValue: number | number[]): void => {
    if (typeof newValue === "number") setValue(newValue);
  };

  const displayValue = props.formatValue ? props.formatValue(value) : String(value);

  return (
    <Box>
      <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 1 }}>
        <Tooltip title={<Typography>{props.tooltip}</Typography>}>
          <Typography>{props.label}</Typography>
        </Tooltip>
        <Typography variant="body2" color="secondary">
          {displayValue}
        </Typography>
      </Box>
      <Slider
        value={value}
        onChange={onChange}
        onChangeCommitted={props.callback}
        step={props.step}
        min={props.min}
        max={props.max}
        valueLabelDisplay="auto"
        sx={{
          "& .MuiSlider-thumb": {
            height: "12px",
            width: "12px",
          },
        }}
        marks={props.marks}
      />
    </Box>
  );
};
