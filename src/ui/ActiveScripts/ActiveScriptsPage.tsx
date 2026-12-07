import type { BaseServer } from "../../Server/BaseServer";

import React, { useCallback, useEffect, useRef, useState } from "react";

import {
  Box,
  Button,
  IconButton,
  List,
  MenuItem,
  Paper,
  Select,
  SelectChangeEvent,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import { FirstPage, KeyboardArrowLeft, KeyboardArrowRight, LastPage, Search } from "@mui/icons-material";

import { ScriptProduction } from "./ScriptProduction";
import { ServerAccordion } from "./ServerAccordion";
import { computeActiveFleetSummary, countServerRunningScripts, matchesScriptArgs } from "./activeScriptsHelpers";

import { hasPostResetProgress } from "../../Milestones/postResetRecovery";
import { workerScripts } from "../../Netscript/WorkerScripts";
import { GetAllServers, GetServer } from "../../Server/AllServers";
import { Settings } from "../../Settings/Settings";
import { isPositiveInteger } from "../../types";
import { SpecialServers } from "../../Server/data/SpecialServers";
import { formatRam } from "../formatNumber";
import { Page, Router } from "../Router";
import { useRerender } from "../React/hooks";

interface IProps {
  serverName?: string;
}

interface PaginationControlsProps {
  firstServerNumber: number;
  lastServerNumber: number;
  totalServers: number;
  page: number;
  lastPage: number;
  onChangePage: (n: number) => void;
}

const PaginationControls = React.memo(function PaginationControls({
  firstServerNumber,
  lastServerNumber,
  totalServers,
  page,
  lastPage,
  onChangePage,
}: PaginationControlsProps): React.ReactElement {
  return (
    <>
      <Typography marginRight="1em">{`${firstServerNumber}-${lastServerNumber} of ${totalServers}`}</Typography>
      <Tooltip title="First page">
        <span>
          <IconButton aria-label="First page" onClick={() => onChangePage(0)} disabled={page === 0}>
            <FirstPage />
          </IconButton>
        </span>
      </Tooltip>
      <Tooltip title="Previous page">
        <span>
          <IconButton aria-label="Previous page" onClick={() => onChangePage(page - 1)} disabled={page === 0}>
            <KeyboardArrowLeft />
          </IconButton>
        </span>
      </Tooltip>
      <Tooltip title="Next page">
        <span>
          <IconButton aria-label="Next page" onClick={() => onChangePage(page + 1)} disabled={page === lastPage}>
            <KeyboardArrowRight />
          </IconButton>
        </span>
      </Tooltip>
      <Tooltip title="Last page">
        <span>
          <IconButton aria-label="Last page" onClick={() => onChangePage(lastPage)} disabled={page === lastPage}>
            <LastPage />
          </IconButton>
        </span>
      </Tooltip>
    </>
  );
});

function compareServers(serverA: BaseServer, serverB: BaseServer): number {
  if (serverA === serverB) return 0;
  // Servers not owned by the player are equal for sorting. Earliest return because it is the most common comparison.
  if (!serverA.purchasedByPlayer && !serverB.purchasedByPlayer) return 0;
  // Servers owned by the player come earlier in the sorting
  if (serverA.purchasedByPlayer && !serverB.purchasedByPlayer) return -1;
  if (!serverA.purchasedByPlayer && serverB.purchasedByPlayer) return 1;
  // If we have reached this point, then both servers are player owned
  // Home is at the top
  if (serverA.hostname === SpecialServers.Home) return -1;
  if (serverB.hostname === SpecialServers.Home) return 1;
  // Hacknet servers shown after home
  if (serverA.isHacknetServer && !serverB.isHacknetServer) return -1;
  if (!serverA.isHacknetServer && serverB.isHacknetServer) return 1;
  // Sorting for hacknet servers is based on the numbered suffix
  if (serverA.isHacknetServer) {
    if (serverA.hostname.length < serverB.hostname.length) return -1;
    if (serverA.hostname.length > serverB.hostname.length) return 1;
    // Get the numbered suffix from the end of the server names
    const numA = Math.abs(parseInt(serverA.hostname.slice(-2)));
    const numB = Math.abs(parseInt(serverB.hostname.slice(-2)));
    if (numA < numB) return -1;
    if (numA > numB) return 1;
    return 0;
  }
  // Sorting for other cloud servers is lexicographical (same order as Array.prototype.sort without allocating).
  if (serverA.hostname < serverB.hostname) return -1;
  if (serverA.hostname > serverB.hostname) return 1;
  return 0;
}

export function ActiveScriptsPage(props: IProps): React.ReactElement {
  useRerender(400);
  const [scriptsPerPage, setScriptsPerPage] = useState(Settings.ActiveScriptsScriptPageSize);
  const [serversPerPage, setServersPerPage] = useState(Settings.ActiveScriptsServerPageSize);
  const [filter, setFilter] = useState(props.serverName ?? "");
  const [page, setPage] = useState(0);

  const changeScriptsPerPage = useCallback((e: SelectChangeEvent<number>) => {
    const n = parseInt(e.target.value as string);
    if (!isPositiveInteger(n)) return;
    Settings.ActiveScriptsScriptPageSize = n;
    setScriptsPerPage(n);
  }, []);

  const changeServersPerPage = useCallback((e: SelectChangeEvent<number>) => {
    const n = parseInt(e.target.value as string);
    if (!isPositiveInteger(n)) return;
    Settings.ActiveScriptsServerPageSize = n;
    setServersPerPage(n);
  }, []);

  // Build sorted list of servers with active scripts without scanning all workers when unfiltered
  // and without allocating per-server script arrays for collapsed or off-page servers.
  const allServers = GetAllServers(true);
  const fleetSummary = computeActiveFleetSummary(allServers, workerScripts.size);
  const trimmedFilter = filter.trim();
  const serverData: BaseServer[] = (() => {
    const servers: BaseServer[] = [];
    if (trimmedFilter !== "") {
      const lowerFilter = trimmedFilter.toLowerCase();
      const matchedHostnames = new Set<string>();
      for (const ws of workerScripts.values()) {
        if (matchedHostnames.has(ws.hostname)) continue;
        if (
          ws.hostname.toLowerCase().includes(lowerFilter) ||
          ws.scriptRef.filename.toLowerCase().includes(lowerFilter) ||
          matchesScriptArgs(ws.scriptRef.args, lowerFilter)
        ) {
          matchedHostnames.add(ws.hostname);
        }
      }
      for (const hostname of matchedHostnames) {
        const server = GetServer(hostname);
        if (server !== null) {
          servers.push(server);
        }
      }
    } else {
      for (const server of allServers) {
        if (server.runningScriptMap.size > 0) {
          servers.push(server);
        }
      }
    }
    return servers.sort(compareServers);
  })();

  const lastPage = Math.max(Math.ceil(serverData.length / serversPerPage) - 1, 0);
  const lastPageRef = useRef(lastPage);
  lastPageRef.current = lastPage;

  const changePage = useCallback((n: number) => {
    if (!Number.isInteger(n) || n > lastPageRef.current || n < 0) return;
    setPage(n);
  }, []);

  const safePage = Math.min(page, lastPage);
  useEffect(() => {
    if (page > lastPage) {
      setPage(lastPage);
    }
  }, [page, lastPage]);

  const adjustedIndex = safePage * serversPerPage;
  const dataToShow = serverData.slice(adjustedIndex, adjustedIndex + serversPerPage);
  const firstServerNumber = serverData.length === 0 ? 0 : adjustedIndex + 1;
  const lastServerNumber = serverData.length === 0 ? 0 : adjustedIndex + dataToShow.length;

  const homeServer = serverData.length === 0 && trimmedFilter === "" ? GetServer(SpecialServers.Home) : null;
  const homeScriptsCount = homeServer?.scripts.size ?? 0;
  const homeMaxRam = homeServer && Number.isFinite(homeServer.maxRam) && homeServer.maxRam > 0 ? homeServer.maxRam : 0;
  const showPostResetEmpty =
    serverData.length === 0 && trimmedFilter === "" && hasPostResetProgress() && homeScriptsCount > 0;

  return (
    <>
      <Box sx={{ pr: { md: "200px" } }}>
        <Typography>
          This page displays a list of all of your scripts that are currently running across every machine. It also
          provides information about each script&apos;s production. The scripts are categorized by the hostnames of the
          servers on which they are running.
        </Typography>

        <ScriptProduction fleetSummary={fleetSummary} />
      </Box>
      <Box
        sx={{
          width: "100%",
          boxSizing: "border-box",
          display: "flex",
          alignItems: "center",
          flexWrap: "wrap",
          rowGap: 1,
          pr: { md: "200px" },
        }}
      >
        <PaginationControls
          firstServerNumber={firstServerNumber}
          lastServerNumber={lastServerNumber}
          totalServers={serverData.length}
          page={safePage}
          lastPage={lastPage}
          onChangePage={changePage}
        />
        <Typography marginLeft="2em">Servers/page:</Typography>
        <Select value={serversPerPage} onChange={changeServersPerPage}>
          <MenuItem value={10}>10</MenuItem>
          <MenuItem value={15}>15</MenuItem>
          <MenuItem value={20}>20</MenuItem>
          <MenuItem value={100}>100</MenuItem>
        </Select>
        <Typography marginLeft="2em">Scripts/page:</Typography>
        <Select value={scriptsPerPage} onChange={changeScriptsPerPage}>
          <MenuItem value={10}>10</MenuItem>
          <MenuItem value={15}>15</MenuItem>
          <MenuItem value={20}>20</MenuItem>
          <MenuItem value={100}>100</MenuItem>
        </Select>
        <TextField
          sx={{
            marginLeft: "2em",
            minWidth: 260,
            "& .MuiInputBase-input": {
              color: Settings.theme.primary,
              "&::placeholder": {
                color: Settings.theme.secondary,
                opacity: 0.85,
              },
            },
          }}
          placeholder="Filter by server, script, or args..."
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape" && filter !== "") {
              setFilter("");
            }
          }}
          autoFocus
          InputProps={{
            startAdornment: <Search />,
            endAdornment:
              filter !== "" ? (
                <Button
                  size="small"
                  tabIndex={-1}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setFilter("")}
                  sx={{ minWidth: "auto", px: 1 }}
                >
                  Clear
                </Button>
              ) : undefined,
            spellCheck: false,
          }}
          size="small"
        />
      </Box>
      {serverData.length === 0 ? (
        <Paper sx={{ p: 1.5, my: 1.5, mr: { md: "200px" } }}>
          {trimmedFilter !== "" ? (
            <>
              <Typography>No active scripts match &quot;{trimmedFilter}&quot;.</Typography>
              <Button sx={{ mt: 1 }} onClick={() => setFilter("")}>
                Clear filter
              </Button>
            </>
          ) : (
            <>
              <Typography>
                {showPostResetEmpty
                  ? `No scripts are currently running. Installing Augmentations stops active scripts, but your ${homeScriptsCount} script${
                      homeScriptsCount === 1 ? "" : "s"
                    } and ${formatRam(homeMaxRam)} on 'home' were preserved.`
                  : "No scripts are currently running. Open the Script Editor or Terminal to create and run a script."}
              </Typography>
              <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, mt: 1 }}>
                <Button
                  onClick={() =>
                    Router.toPage(Page.ScriptEditor, {
                      files: new Map(),
                      options: { vim: Settings.MonacoDefaultToVim, hostname: SpecialServers.Home },
                    })
                  }
                >
                  Open Script Editor
                </Button>
                <Button onClick={() => Router.toPage(Page.Terminal)}>Go to Terminal</Button>
              </Box>
            </>
          )}
        </Paper>
      ) : (
        <List dense={true} sx={{ pr: { md: "200px" } }}>
          {dataToShow.map((server) => (
            <ServerAccordion
              key={server.hostname}
              server={server}
              ramUsed={server.ramUsed}
              maxRam={server.maxRam}
              scriptCount={countServerRunningScripts(server)}
              filter={trimmedFilter}
              scriptsPerPage={scriptsPerPage}
              startOpen={!!props.serverName}
            />
          ))}
        </List>
      )}
      <div style={{ display: "flex", alignItems: "center" }}>
        {serversPerPage <= serverData.length && (
          <PaginationControls
            firstServerNumber={firstServerNumber}
            lastServerNumber={lastServerNumber}
            totalServers={serverData.length}
            page={safePage}
            lastPage={lastPage}
            onChangePage={changePage}
          />
        )}
      </div>
    </>
  );
}
