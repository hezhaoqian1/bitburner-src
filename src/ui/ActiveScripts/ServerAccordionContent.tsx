// TODO: Probably roll this into the ServerAccordion component, no real need for a separate component

import React, { useEffect, useState } from "react";
import type { BaseServer } from "../../Server/BaseServer";
import type { WorkerScript } from "../../Netscript/WorkerScript";
import { workerScripts } from "../../Netscript/WorkerScripts";
import { WorkerScriptAccordion } from "./WorkerScriptAccordion";
import { matchesScriptArgs } from "./activeScriptsHelpers";
import { IconButton, List, Tooltip, Typography } from "@mui/material";
import { FirstPage, KeyboardArrowLeft, KeyboardArrowRight, LastPage } from "@mui/icons-material";
import { useRerender } from "../React/hooks";

interface ServerActiveScriptsProps {
  server: BaseServer;
  filter: string;
  scriptsPerPage: number;
}

export function ServerAccordionContent({
  server,
  filter,
  scriptsPerPage,
}: ServerActiveScriptsProps): React.ReactElement {
  // Poll active scripts ONLY while this server accordion is expanded
  useRerender(400);
  const [page, setPage] = useState(0);

  // Lazily collect live WorkerScripts for THIS open server only
  const scripts: WorkerScript[] = [];
  const lowerFilter = filter.toLowerCase();
  const hostnameMatches = lowerFilter === "" || server.hostname.toLowerCase().includes(lowerFilter);
  for (const byPid of server.runningScriptMap.values()) {
    for (const rs of byPid.values()) {
      if (
        !hostnameMatches &&
        !rs.filename.toLowerCase().includes(lowerFilter) &&
        !matchesScriptArgs(rs.args, lowerFilter)
      ) {
        continue;
      }
      const ws = workerScripts.get(rs.pid);
      if (ws) {
        scripts.push(ws);
      }
    }
  }

  const lastPage = Math.max(Math.ceil(scripts.length / scriptsPerPage) - 1, 0);
  const safePage = Math.min(page, lastPage);

  useEffect(() => {
    if (page > lastPage) {
      setPage(lastPage);
    }
  }, [page, lastPage]);

  if (scripts.length === 0) {
    return <></>;
  }

  function changePage(n: number) {
    if (!Number.isInteger(n) || n > lastPage || n < 0) return;
    setPage(n);
  }

  const firstScriptNumber = safePage * scriptsPerPage + 1;
  const lastScriptNumber = Math.min((safePage + 1) * scriptsPerPage, scripts.length);
  const pageScripts = scripts.slice(safePage * scriptsPerPage, safePage * scriptsPerPage + scriptsPerPage);

  return (
    <>
      <div style={{ width: "100%", display: "flex", alignItems: "center" }}>
        <Typography
          component="span"
          marginRight="auto"
        >{`Displaying scripts ${firstScriptNumber}-${lastScriptNumber} of ${scripts.length}`}</Typography>
        <Tooltip title="First page">
          <span>
            <IconButton aria-label="First page" onClick={() => changePage(0)} disabled={safePage === 0}>
              <FirstPage />
            </IconButton>
          </span>
        </Tooltip>
        <Tooltip title="Previous page">
          <span>
            <IconButton aria-label="Previous page" onClick={() => changePage(safePage - 1)} disabled={safePage === 0}>
              <KeyboardArrowLeft />
            </IconButton>
          </span>
        </Tooltip>
        <Tooltip title="Next page">
          <span>
            <IconButton
              aria-label="Next page"
              onClick={() => changePage(safePage + 1)}
              disabled={safePage === lastPage}
            >
              <KeyboardArrowRight />
            </IconButton>
          </span>
        </Tooltip>
        <Tooltip title="Last page">
          <span>
            <IconButton aria-label="Last page" onClick={() => changePage(lastPage)} disabled={safePage === lastPage}>
              <LastPage />
            </IconButton>
          </span>
        </Tooltip>
      </div>
      <List dense disablePadding>
        {pageScripts.map((ws) => (
          <WorkerScriptAccordion
            key={ws.pid}
            workerScript={ws}
            pid={ws.pid}
            filename={ws.name}
            ramUsage={ws.scriptRef.ramUsage}
            threads={ws.scriptRef.threads}
            args={ws.scriptRef.args}
          />
        ))}
      </List>
    </>
  );
}
