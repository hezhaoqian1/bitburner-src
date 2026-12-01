/**
 * React component for a selectable option on the Faction UI. These options including working for the faction,
 * purchasing augmentations, etc.
 */
import * as React from "react";

import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import Paper from "@mui/material/Paper";
import Box from "@mui/material/Box";

interface IProps {
  buttonText: string;
  infoText: string;
  meta?: React.ReactNode;
  onClick: (e: React.MouseEvent<HTMLElement>) => void;
}

export function Option(props: IProps): React.ReactElement {
  return (
    <Box>
      <Paper sx={{ my: 1, p: 1 }}>
        <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 1.5, mb: 0.5 }}>
          <Button onClick={props.onClick}>{props.buttonText}</Button>
          {props.meta}
        </Box>
        <Typography>{props.infoText}</Typography>
      </Paper>
    </Box>
  );
}
