/**
 * Root React Component for the "Active Scripts" UI page. This page displays
 * and provides information about all of the player's scripts that are currently running
 */
import React from "react";
import Box from "@mui/material/Box";
import Paper from "@mui/material/Paper";
import Typography from "@mui/material/Typography";

import { recentScripts } from "../../Netscript/RecentScripts";
import { RecentScriptAccordion } from "./RecentScriptAccordion";
import { useRerender } from "../React/hooks";

export function RecentScriptsPage(): React.ReactElement {
  useRerender(400);
  return (
    <Box sx={{ pr: { md: "200px" } }}>
      <Typography>List of all recently killed scripts.</Typography>
      {recentScripts.length === 0 ? (
        <Paper sx={{ p: 1.5, my: 1.5 }}>
          <Typography color="secondary">No recently killed scripts recorded yet.</Typography>
        </Paper>
      ) : (
        recentScripts.map((r) => <RecentScriptAccordion key={r.id} recentScript={r} />)
      )}
    </Box>
  );
}
