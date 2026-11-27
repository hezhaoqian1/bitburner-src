import type { BaseServer } from "../../Server/BaseServer";

import * as React from "react";

import { Box, Collapse, ListItemText, ListItemButton, Paper, Typography } from "@mui/material";
import { ExpandMore, ExpandLess } from "@mui/icons-material";

import { ServerAccordionContent } from "./ServerAccordionContent";

import { createProgressBarText } from "../../utils/helpers/createProgressBarText";

const LONGEST_HOSTNAME_LENGTH = 26;
const HEADER_TYPOGRAPHY_STYLE: React.CSSProperties = { whiteSpace: "pre-wrap" };

interface ServerAccordionProps {
  server: BaseServer;
  ramUsed: number;
  maxRam: number;
  filter: string;
  scriptsPerPage: number;
  startOpen: boolean;
}

export const ServerAccordion = React.memo(function ServerAccordion({
  server,
  ramUsed,
  maxRam,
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

  const progress = maxRam > 0 ? ramUsed / maxRam : 0;
  const headerTxt = `${paddedName} ${createProgressBarText({
    progress,
    totalTicks: 30,
  })}`;

  return (
    <Paper>
      <ListItemButton onClick={() => setOpen((old) => !old)}>
        <ListItemText primary={<Typography style={HEADER_TYPOGRAPHY_STYLE}>{headerTxt}</Typography>} />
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
