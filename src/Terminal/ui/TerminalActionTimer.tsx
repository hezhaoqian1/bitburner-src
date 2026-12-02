import React from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";

import { useCycleRerender } from "../../ui/React/hooks";
import { Terminal } from "../../Terminal";

export function TerminalActionTimer(): React.ReactElement {
  useCycleRerender();

  if (Terminal.action === null) {
    return <></>;
  }

  return (
    <Box sx={{ display: "inline-flex", flexWrap: "wrap", alignItems: "center", gap: 1 }}>
      <Typography color="primary">{Terminal.getProgressText()}</Typography>
      <Button size="small" color="warning" onClick={() => Terminal.action?.cancel()}>
        Cancel (Ctrl+C)
      </Button>
    </Box>
  );
}
