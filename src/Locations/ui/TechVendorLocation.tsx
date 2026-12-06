/**
 * React Subcomponent for displaying a location's UI, when that location is a tech vendor
 *
 * This subcomponent renders all of the buttons for purchasing things from tech vendors
 */
import React, { useState } from "react";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import Tooltip from "@mui/material/Tooltip";
import Paper from "@mui/material/Paper";

import { Location } from "../Location";
import { RamButton } from "./RamButton";
import { TorButton } from "./TorButton";
import { CoresButton } from "./CoresButton";

import { GetServer } from "../../Server/AllServers";
import type { BaseServer } from "../../Server/BaseServer";
import { SpecialServers } from "../../Server/data/SpecialServers";
import { Server } from "../../Server/Server";
import {
  getCloudServerCost,
  getCloudServerLimit,
  getCloudServerMaxRam,
  getCloudServerUpgradeCost,
  upgradeCloudServer,
} from "../../Server/ServerPurchases";

import { CopyableText } from "../../ui/React/CopyableText";
import { dialogBoxCreate } from "../../ui/React/DialogBox";
import { Money } from "../../ui/React/Money";
import { Player } from "@player";
import { PurchaseServerModal } from "./PurchaseServerModal";
import { formatMoney, formatRam } from "../../ui/formatNumber";
import { Box } from "@mui/material";
import { useCycleRerender } from "../../ui/React/hooks";
import { Page, Router } from "../../ui/Router";
import { isLegacyScript } from "../../Paths/ScriptFilePath";
import { isPowerOfTwo } from "../../utils/helpers/isPowerOfTwo";

interface IdleDeployGuidance {
  command: string | null;
  note: string;
}

function quoteTerminalToken(token: string): string {
  return /[\s;"']/.test(token) ? JSON.stringify(token) : token;
}

interface HomeScriptCandidate {
  filename: string;
  ram: number;
}

function getSortedHomeScriptCandidates(home: BaseServer): HomeScriptCandidate[] {
  const candidates: HomeScriptCandidate[] = [];
  for (const script of home.scripts.values()) {
    if (isLegacyScript(script.filename)) continue;
    // Skip scripts with cached parse/RAM errors so 5Hz rerenders never re-parse broken ASTs.
    if (script.ramUsage === null && script.ramCalculationError !== null) continue;
    const ram = script.getRamUsage(home.scripts);
    if (ram !== null && Number.isFinite(ram) && ram > 0) {
      candidates.push({ filename: script.filename, ram });
    }
  }
  candidates.sort((a, b) => {
    if (a.filename === "n00dles.js" && b.filename !== "n00dles.js") return -1;
    if (b.filename === "n00dles.js" && a.filename !== "n00dles.js") return 1;
    return a.filename.localeCompare(b.filename);
  });
  return candidates;
}

function isIdleCloudServer(server: BaseServer): boolean {
  return Number.isFinite(server.ramUsed) && server.ramUsed === 0 && Number.isFinite(server.maxRam) && server.maxRam > 0;
}

function buildIdleDeployGuidance(server: BaseServer, candidates: readonly HomeScriptCandidate[]): IdleDeployGuidance {
  const safeHost = quoteTerminalToken(server.hostname);

  if (candidates.length === 0) {
    return {
      command: `home; scp <script.js> ${safeHost}; connect ${safeHost}; run <script.js> -t <threads>`,
      note: "Deploy from Terminal (click to copy):",
    };
  }

  const fitting = candidates.find((entry) => entry.ram <= server.maxRam + 1e-9);
  if (fitting) {
    const safeFile = quoteTerminalToken(fitting.filename);
    const threads = Math.max(1, Math.floor((server.maxRam + 1e-9) / fitting.ram));
    return {
      command: `home; scp ${safeFile} ${safeHost}; connect ${safeHost}; run ${safeFile} -t ${threads}`,
      note: `Deploy (${formatRam(fitting.ram)}/thread, click to copy):`,
    };
  }

  const smallest = candidates.reduce((best, entry) => (entry.ram < best.ram ? entry : best), candidates[0]);
  return {
    command: null,
    note: `No script on 'home' fits in ${formatRam(server.maxRam)} yet (smallest is ${smallest.filename} at ${formatRam(
      smallest.ram,
    )}). Upgrade RAM or write a smaller script.`,
  };
}

function formatDeficitNote(cost: number): string {
  const deficit = cost - Player.money;
  if (Number.isFinite(deficit) && deficit > 0) {
    return `Not enough money (need ${formatMoney(deficit)} more)`;
  }
  return "Not enough money";
}

function ServerButton(props: { ram: number; rerender: () => void }): React.ReactElement {
  const [open, setOpen] = useState(false);
  const cost = getCloudServerCost(props.ram);
  const reachLimitOfPrivateServer = Player.purchasedServers.length >= getCloudServerLimit();
  const canAfford = Number.isFinite(cost) && Number.isFinite(Player.money) && Player.money >= cost;
  let disabledReason = "";
  if (reachLimitOfPrivateServer) {
    disabledReason = "Cloud server limit reached";
  } else if (!canAfford) {
    disabledReason = formatDeficitNote(cost);
  }
  return (
    <>
      <Tooltip title={disabledReason ? <Typography>{disabledReason}</Typography> : ""}>
        <span>
          <Button onClick={() => setOpen(true)} disabled={!canAfford || reachLimitOfPrivateServer}>
            <Box component="span">
              Purchase {formatRam(props.ram)} Cloud Server -&nbsp;
              {reachLimitOfPrivateServer ? "Max" : <Money money={cost} forPurchase={true} />}
            </Box>
          </Button>
        </span>
      </Tooltip>
      <PurchaseServerModal
        open={open}
        onClose={() => {
          setOpen(false);
          props.rerender();
        }}
        ram={props.ram}
        cost={cost}
      />
    </>
  );
}

export function TechVendorLocation(props: { loc: Location }): React.ReactElement {
  const rerender = useCycleRerender();
  const [showBulkDeployCommands, setShowBulkDeployCommands] = useState(false);
  const maxCloudRam = getCloudServerMaxRam();
  const serverLimit = getCloudServerLimit();
  const ownedServers = Player.purchasedServers.length;
  const offersStarter2GbServer =
    serverLimit > 0 && props.loc.techVendorMinRam <= 2 && maxCloudRam >= props.loc.techVendorMinRam;
  const rawHome = GetServer(SpecialServers.Home);
  const homeComputer = rawHome instanceof Server ? rawHome : null;
  const cores =
    homeComputer !== null && Number.isFinite(homeComputer.cpuCores) && homeComputer.cpuCores >= 1
      ? homeComputer.cpuCores
      : 1;
  const coreBonusPct = ((cores - 1) / 16) * 100;
  const cloudServersDisabled = serverLimit <= 0 || maxCloudRam <= 0;

  const purchaseServerButtons: React.ReactNode[] = [];
  if (!cloudServersDisabled) {
    for (let ram = props.loc.techVendorMinRam; ram <= props.loc.techVendorMaxRam; ram *= 2) {
      if (ram > maxCloudRam) {
        break;
      }
      purchaseServerButtons.push(<ServerButton key={ram} ram={ram} rerender={rerender} />);
    }
  }

  const ownedServerObjs = Player.purchasedServers
    .map((hostname) => GetServer(hostname))
    .filter((server): server is BaseServer => server !== null);
  const totalUsedRam = ownedServerObjs.reduce(
    (sum, s) => sum + (Number.isFinite(s.ramUsed) && s.ramUsed > 0 ? s.ramUsed : 0),
    0,
  );
  const totalMaxRam = ownedServerObjs.reduce(
    (sum, s) => sum + (Number.isFinite(s.maxRam) && s.maxRam > 0 ? s.maxRam : 0),
    0,
  );
  const vendorMaxRam = Math.min(props.loc.techVendorMaxRam, maxCloudRam);
  const idleCloudServerCount = ownedServerObjs.reduce((count, s) => count + (isIdleCloudServer(s) ? 1 : 0), 0);
  const shouldShowDeployCommands = idleCloudServerCount > 0 && (idleCloudServerCount <= 3 || showBulkDeployCommands);
  const homeScriptCandidates =
    shouldShowDeployCommands && homeComputer !== null ? getSortedHomeScriptCandidates(homeComputer) : [];

  return (
    <Box sx={{ pr: { md: "180px" } }}>
      <Typography variant="body2" sx={{ mt: 1, mb: 1, maxWidth: "75ch", color: "warning.main" }}>
        Upgrade guide: TOR router ($200k) -&gt; 'home' RAM (kept across Augmentation resets) -&gt; Cloud Servers (wiped
        on Augmentation resets); 'home' CPU Cores ($7.5b+) are a late-game upgrade.
      </Typography>
      <Typography variant="h6">
        Cloud Servers ({ownedServers} / {serverLimit})
      </Typography>
      <Typography variant="body2" color="secondary" sx={{ mb: 1, maxWidth: "75ch" }}>
        Cloud servers are private machines connected to 'home' that run your hacking scripts (unlike Hacknet Nodes,
        which only generate passive income). Note: Cloud servers are wiped when you install Augmentations.
      </Typography>
      {cloudServersDisabled ? (
        <Typography variant="body2" sx={{ mb: 1, maxWidth: "75ch", color: "warning.main" }}>
          Cloud servers are disabled in this BitNode.
        </Typography>
      ) : purchaseServerButtons.length === 0 ? (
        <Typography variant="body2" color="secondary" sx={{ mb: 1, maxWidth: "75ch" }}>
          This BitNode caps Cloud Servers at {formatRam(maxCloudRam)}, below {props.loc.name}&apos;s{" "}
          {formatRam(props.loc.techVendorMinRam)} minimum. Visit a lower-tier Tech Vendor to purchase smaller servers.
        </Typography>
      ) : (
        <>
          {offersStarter2GbServer && (
            <Typography variant="body2" sx={{ mb: 1, maxWidth: "75ch", color: "warning.main" }}>
              Tip: A 2.00GB server only fits minimal scripts. For a full hack/grow/weaken script (2.40–2.60GB) or
              multiple threads, consider 4.00GB+ or upgrading 'home' RAM below.
            </Typography>
          )}
          <Box sx={{ display: "grid", width: "fit-content", gap: 0.5 }}>{purchaseServerButtons}</Box>
        </>
      )}
      {ownedServerObjs.length > 0 && (
        <Paper sx={{ p: 1.25, mt: 1.5, maxWidth: "75ch" }}>
          <Box
            sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 1 }}
          >
            <Typography variant="subtitle1" color="primary">
              Your Cloud Servers ({ownedServers} / {serverLimit} · {formatRam(totalUsedRam)} / {formatRam(totalMaxRam)}{" "}
              RAM used)
            </Typography>
            <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, flexWrap: "wrap" }}>
              {idleCloudServerCount > 3 && (
                <Button size="small" color="secondary" onClick={() => setShowBulkDeployCommands((prev) => !prev)}>
                  {showBulkDeployCommands
                    ? "Hide deploy commands"
                    : `Show deploy commands (${idleCloudServerCount} idle)`}
                </Button>
              )}
              <Button size="small" onClick={() => Router.toPage(Page.Terminal)}>
                Terminal
              </Button>
            </Box>
          </Box>
          <Typography variant="body2" color="secondary" sx={{ mb: 1 }}>
            Upgrading in-place only pays the RAM cost difference and keeps running scripts intact.
          </Typography>
          <Box sx={{ maxHeight: "260px", overflowY: "auto", display: "grid", gap: 0.75 }}>
            {ownedServerObjs.map((server) => {
              let actionNode: React.ReactNode;
              if (!Number.isFinite(server.maxRam) || server.maxRam <= 0 || !isPowerOfTwo(server.maxRam)) {
                actionNode = (
                  <Typography variant="body2" color="secondary">
                    Custom RAM
                  </Typography>
                );
              } else if (server.maxRam >= maxCloudRam) {
                actionNode = (
                  <Typography variant="body2" sx={{ color: "success.main" }}>
                    Max RAM
                  </Typography>
                );
              } else if (server.maxRam >= vendorMaxRam) {
                actionNode = (
                  <Typography variant="body2" color="secondary">
                    At vendor limit ({formatRam(vendorMaxRam)}) — visit a higher-tier Tech Vendor or use
                    ns.cloud.upgradeServer().
                  </Typography>
                );
              } else {
                const nextRam = server.maxRam * 2;
                let upgradeCost = Infinity;
                try {
                  upgradeCost = getCloudServerUpgradeCost(server.hostname, nextRam);
                } catch {
                  upgradeCost = Infinity;
                }
                if (!Number.isFinite(upgradeCost)) {
                  actionNode = (
                    <Typography variant="body2" color="secondary">
                      Upgrade unavailable
                    </Typography>
                  );
                } else {
                  const canAfford = Number.isFinite(Player.money) && Player.money >= upgradeCost;
                  const tooltipTitle = canAfford
                    ? `Upgrade ${server.hostname} in-place to ${formatRam(nextRam)} without stopping running scripts`
                    : formatDeficitNote(upgradeCost);
                  actionNode = (
                    <Tooltip title={<Typography variant="body2">{tooltipTitle}</Typography>}>
                      <span>
                        <Button
                          size="small"
                          disabled={!canAfford}
                          onClick={() => {
                            try {
                              upgradeCloudServer(server.hostname, nextRam);
                              rerender();
                            } catch (error) {
                              dialogBoxCreate(String(error));
                            }
                          }}
                        >
                          <Box component="span">
                            Upgrade -&gt; {formatRam(nextRam)} (<Money money={upgradeCost} forPurchase={true} />)
                          </Box>
                        </Button>
                      </span>
                    </Tooltip>
                  );
                }
              }

              const isIdle = isIdleCloudServer(server);
              const idleGuidance =
                isIdle && shouldShowDeployCommands ? buildIdleDeployGuidance(server, homeScriptCandidates) : null;

              return (
                <Box key={server.hostname} sx={{ display: "grid", gap: 0.35 }}>
                  <Box
                    sx={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      flexWrap: "wrap",
                      gap: 1,
                    }}
                  >
                    <Typography variant="body2">
                      <b>{server.hostname}</b> — {formatRam(server.ramUsed)} / {formatRam(server.maxRam)}
                      {isIdle && (
                        <Box component="span" sx={{ color: "warning.main", ml: 0.75 }}>
                          · Idle
                        </Box>
                      )}
                    </Typography>
                    {actionNode}
                  </Box>
                  {idleGuidance && (
                    <Box sx={{ pl: 1.25, borderLeft: "2px solid", borderColor: "secondary.main" }}>
                      <Typography variant="caption" color="secondary" sx={{ display: "block" }}>
                        {idleGuidance.note}
                      </Typography>
                      {idleGuidance.command && (
                        <CopyableText value={idleGuidance.command} variant="body2" color="primary" />
                      )}
                    </Box>
                  )}
                </Box>
              );
            })}
          </Box>
        </Paper>
      )}
      <br />
      <Typography>
        <i>"You can order bigger cloud servers via scripts. We don't take custom orders in person."</i>
      </Typography>
      <Typography variant="h6" sx={{ mt: 2 }}>
        Home Computer &amp; Dark Web Access
      </Typography>
      {homeComputer !== null ? (
        <Typography variant="body2" color="secondary" sx={{ mb: 1, maxWidth: "75ch" }}>
          Current &apos;home&apos;: {formatRam(homeComputer.maxRam)} RAM | {cores} / 8 CPU Cores (+
          {coreBonusPct.toFixed(2)}% grow/weaken/share bonus on &apos;home&apos;). &apos;home&apos; RAM and CPU Cores
          carry over across Augmentation installs; the TOR router resets on Augmentation install.
        </Typography>
      ) : (
        <Typography variant="body2" color="secondary" sx={{ mb: 1, maxWidth: "75ch" }}>
          Home server is currently unavailable.
        </Typography>
      )}
      <TorButton rerender={rerender} />
      <br />
      <RamButton rerender={rerender} />
      <br />
      <CoresButton rerender={rerender} />
    </Box>
  );
}
