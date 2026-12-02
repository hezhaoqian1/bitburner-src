import type { BaseServer } from "../../Server/BaseServer";

import * as React from "react";

import { Box, Collapse, ListItemText, ListItemButton, Paper, Typography } from "@mui/material";
import { ExpandMore, ExpandLess } from "@mui/icons-material";

import { ServerAccordionContent } from "./ServerAccordionContent";
import { countServerRunningScripts } from "./activeScriptsHelpers";
import { formatRam } from "../formatNumber";

import { createProgressBarText } from "../../utils/helpers/createProgressBarText";

const LONGEST_HOSTNAME_LENGTH = 26;
const HEADER_TYPOGRAPHY_STYLE: React.CSSProperties = { whiteSpace: "pre-wrap" };

interface ServerAccordionProps {
  server: BaseServer;
  ramUsed: number;
  maxRam: number;
  scriptCount?: number;
  filter: string;
  scriptsPerPage: number;
  startOpen: boolean;
}

export const ServerAccordion = React.memo(function ServerAccordion({
  server,
  ramUsed,
  maxRam,
  scriptCount,
  filter,
  scriptsPerPage,
  startOpen,
}: ServerAccordionProps): React.ReactElement {
  const [open, setOpen] = React.useState(startOpen);

  // Accordion's header text — memoize UTF-16 hostname padding so it doesn't spread on every RAM tick
  const paddedName = React.useMemo(() => {
    // Use spread operator to get accurate length on servers with UTF-16 names
    const hostnameChars = [...server.hostname];
    return hostnameChars.length > LONGEST_HOSTNAME_LENGTH
      ? hostnameChars.slice(0, LONGEST_HOSTNAME_LENGTH - 3).join("") + "..."
      : server.hostname + " ".repeat(LONGEST_HOSTNAME_LENGTH - hostnameChars.length);
  }, [server.hostname]);

  const safeMaxRam = Number.isFinite(maxRam) && maxRam > 0 ? maxRam : 0;
  const safeRamUsed = Number.isFinite(ramUsed) && ramUsed > 0 ? ramUsed : 0;
  const progress = safeMaxRam > 0 ? Math.min(1, safeRamUsed / safeMaxRam) : 0;
  const rawPercent = safeMaxRam > 0 ? (safeRamUsed / safeMaxRam) * 100 : 0;
  const percentText = Number.isFinite(rawPercent) ? rawPercent.toFixed(1) : "0.0";
  const resolvedScriptCount = scriptCount ?? countServerRunningScripts(server);
  const scriptLabel = `${resolvedScriptCount} script${resolvedScriptCount === 1 ? "" : "s"}`;

  const progressBarText = createProgressBarText({
    progress,
    totalTicks: 20,
  });
  const statsText = `${formatRam(safeRamUsed)} / ${formatRam(safeMaxRam)} (${percentText}%) · ${scriptLabel}`;

  return (
    <Paper>
      <ListItemButton aria-expanded={open} onClick={() => setOpen((old) => !old)}>
        <ListItemText
          primary={
            <Typography style={HEADER_TYPOGRAPHY_STYLE}>
              {paddedName} {progressBarText}{" "}
              <Box component="span" sx={{ whiteSpace: "nowrap" }}>
                {statsText}
              </Box>
            </Typography>
          }
        />
        {open ? <ExpandLess color="primary" /> : <ExpandMore color="primary" />}
      </ListItemButton>
      <Box mx={2}>
        <Collapse in={open} timeout={0} unmountOnExit>
          {open && <ServerAccordionContent server={server} filter={filter} scriptsPerPage={scriptsPerPage} />}
        </Collapse>
      </Box>
    </Paper>
  );
});
