import React, { useEffect, useMemo, useState } from "react";
import { Box, Button, Container, MenuItem, Select, Typography, type SelectChangeEvent } from "@mui/material";
import { Modal } from "../../ui/React/Modal";
import { logBoxBaseZIndex } from "../../ui/React/Constants";
import { DarknetEvents, getDarknetTopologyRevision } from "../models/DarknetStateStore";
import { getDarknetRelayBreakdownSnapshot, type DarknetRelayBreakdownCategory } from "../utils/darknetNetworkUtils";

export interface RelayBonusBreakdownModalProps {
  open: boolean;
  onClose: () => void;
  initialHostname?: string;
}

const PILLAR_CATEGORIES: readonly DarknetRelayBreakdownCategory[] = [
  "Auth & Defense",
  "Yield & Actions",
  "Topology & Recon",
];

function formatPercent(value: number): string {
  return Number.isFinite(value) ? `${(value * 100).toFixed(1)}%` : "0.0%";
}

function formatMultiplier(value: number): string {
  return Number.isFinite(value) ? `${value.toFixed(2)}x` : "1.00x";
}

export function RelayBonusBreakdownModal({
  open,
  onClose,
  initialHostname,
}: RelayBonusBreakdownModalProps): React.ReactElement {
  const [topologyRevision, setTopologyRevision] = useState<number>(getDarknetTopologyRevision);
  const [selectedHost, setSelectedHost] = useState<string>(initialHostname ?? "");
  const [showDisabled, setShowDisabled] = useState<boolean>(false);

  useEffect(() => {
    if (!open) {
      return;
    }
    setTopologyRevision(getDarknetTopologyRevision());
    return DarknetEvents.subscribe(() => {
      setTopologyRevision(getDarknetTopologyRevision());
    });
  }, [open]);

  useEffect(() => {
    if (open && initialHostname) {
      setSelectedHost(initialHostname);
    }
  }, [open, initialHostname]);

  const snapshotEntry = useMemo(() => {
    if (!open) {
      return null;
    }
    return {
      rev: topologyRevision,
      snapshot: getDarknetRelayBreakdownSnapshot(selectedHost || undefined),
    };
  }, [open, selectedHost, topologyRevision]);

  const snapshot = snapshotEntry?.snapshot ?? null;

  if (!open || !snapshot) {
    return (
      <Modal open={false} onClose={onClose} removeFocus={false} sx={{ zIndex: logBoxBaseZIndex - 1 }}>
        <></>
      </Modal>
    );
  }

  const { network, pillars, selectableHostnames, selectedNode } = snapshot;
  const enabledPillars = pillars.filter((p) => p.enabled);
  const disabledPillars = pillars.filter((p) => !p.enabled);
  const effectiveSelectedHost = selectedNode?.hostname ?? "";
  const timeoutReductionPct = Number.isFinite(network.timeoutReductionMult)
    ? Math.max(0, Math.min(40, (1 - network.timeoutReductionMult) * 100))
    : 0;
  const backdoorReliefPct = Number.isFinite(network.backdoorReliefMult)
    ? Math.max(0, Math.min(50, (1 - network.backdoorReliefMult) * 100))
    : 0;
  const safeBackdoorSurplus = Number.isFinite(network.backdoorSurplus) ? network.backdoorSurplus : 0;

  const handleSelectChange = (event: SelectChangeEvent<string>): void => {
    setSelectedHost(event.target.value);
  };

  return (
    <Modal open={open} onClose={onClose} removeFocus={false} sx={{ zIndex: logBoxBaseZIndex - 1 }}>
      <Container maxWidth="md" disableGutters sx={{ width: "min(760px, 75vw)", maxWidth: "100%" }}>
        <Typography variant="h6" sx={{ fontWeight: "bold", mb: 1 }}>
          Darknet Relay Bonus Breakdown
        </Typography>

        <Box sx={{ mb: 2 }}>
          <Typography variant="subtitle1" sx={{ fontWeight: "bold" }}>
            Network-Wide Backbone &amp; Penalty Relief
          </Typography>
          <Typography variant="body2">
            Backbone: {network.backboneSize} active {network.backboneSize === 1 ? "anchor" : "anchors"}, max depth{" "}
            {network.maxRelayDepth}, {network.criticalBridgeCount} critical{" "}
            {network.criticalBridgeCount === 1 ? "bridge" : "bridges"}
            {network.criticalBridgeHostnames.length > 0 ? ` (${network.criticalBridgeHostnames.join(", ")})` : ""}
          </Typography>
          <Typography variant="body2">
            Instability Timeout: {formatPercent(network.timeoutBaseChance)} -&gt;{" "}
            {formatPercent(network.timeoutEffectiveChance)} (-{timeoutReductionPct.toFixed(1)}%, cap -40.0%)
          </Typography>
          <Typography variant="body2">
            Backdoor Auth Debuff: {formatMultiplier(network.backdoorBaseDebuff)} -&gt;{" "}
            {formatMultiplier(network.backdoorEffectiveDebuff)} (surplus {safeBackdoorSurplus.toFixed(1)}, -
            {backdoorReliefPct.toFixed(1)}% surplus, cap -50.0%)
          </Typography>
        </Box>

        <Box sx={{ mb: 2 }}>
          <Typography variant="subtitle1" sx={{ fontWeight: "bold" }}>
            Active Pillars ({enabledPillars.length}/{pillars.length})
          </Typography>
          {enabledPillars.length === 0 ? (
            <Typography variant="body2">None</Typography>
          ) : (
            PILLAR_CATEGORIES.map((category) => {
              const rows = enabledPillars.filter((p) => p.category === category);
              if (rows.length === 0) {
                return null;
              }
              return (
                <Box key={category} sx={{ mt: 0.5 }}>
                  <Typography variant="body2" sx={{ fontWeight: "bold" }}>
                    {category}
                  </Typography>
                  {rows.map((row) => (
                    <Typography key={row.id} variant="body2" sx={{ pl: 1.5 }}>
                      {row.label}: {row.coveredNodeCount} covered | max: {row.maxLiveSummary} | cap:{" "}
                      {row.hardCapSummary}
                    </Typography>
                  ))}
                </Box>
              );
            })
          )}
          {disabledPillars.length > 0 && (
            <Box sx={{ mt: 1 }}>
              <Button size="small" variant="text" onClick={() => setShowDisabled((prev) => !prev)}>
                {showDisabled
                  ? "Hide disabled pillars"
                  : `Show ${disabledPillars.length} disabled ${disabledPillars.length === 1 ? "pillar" : "pillars"}`}
              </Button>
              {showDisabled && (
                <Box sx={{ pl: 1.5 }}>
                  {disabledPillars.map((row) => (
                    <Typography key={row.id} variant="body2" sx={{ opacity: 0.75 }}>
                      [{row.category}] {row.label} (OFF) | cap: {row.hardCapSummary}
                    </Typography>
                  ))}
                </Box>
              )}
            </Box>
          )}
        </Box>

        <Box>
          <Typography variant="subtitle1" sx={{ fontWeight: "bold" }}>
            Per-Node Stack Inspector
          </Typography>
          {selectableHostnames.length === 0 || !selectedNode ? (
            <Typography variant="body2">No Darknet servers available.</Typography>
          ) : (
            <>
              <Box sx={{ my: 1 }}>
                <Select
                  size="small"
                  value={effectiveSelectedHost}
                  onChange={handleSelectChange}
                  inputProps={{ "aria-label": "Inspect Darknet Server" }}
                >
                  {selectableHostnames.map((hostname) => (
                    <MenuItem key={hostname} value={hostname}>
                      {hostname}
                    </MenuItem>
                  ))}
                </Select>
              </Box>
              <Typography variant="body2">
                {selectedNode.hostname} — role: {selectedNode.role},{" "}
                {selectedNode.hasAdminRights ? "authenticated" : "unauthenticated"}, depth {selectedNode.relayHops}
                {selectedNode.adjacentAnchorHostnames.length > 0
                  ? ` (adjacent anchors: ${selectedNode.adjacentAnchorHostnames.join(", ")})`
                  : ""}
              </Typography>
              <Typography variant="body2">
                Auth Time Stack: {formatMultiplier(selectedNode.authTimeStack.backdoorEffectiveDebuff)} backdoor x{" "}
                {formatMultiplier(selectedNode.authTimeStack.signalRelayAuthMult)} relay ={" "}
                {formatMultiplier(selectedNode.authTimeStack.netAuthTimeMult)} (vs{" "}
                {formatMultiplier(selectedNode.authTimeStack.backdoorBaseDebuff)} vanilla)
              </Typography>
              <Box sx={{ mt: 0.75 }}>
                <Typography variant="body2" sx={{ fontWeight: "bold" }}>
                  Active Effects ({selectedNode.activeEffects.length})
                </Typography>
                {selectedNode.activeEffects.length === 0 ? (
                  <Typography variant="body2" sx={{ pl: 1.5 }}>
                    None
                  </Typography>
                ) : (
                  selectedNode.activeEffects.map((effect) => (
                    <Typography key={effect.pillarId} variant="body2" sx={{ pl: 1.5 }}>
                      {effect.label}: {effect.summary} (cap: {effect.hardCap})
                    </Typography>
                  ))
                )}
              </Box>
              <Box sx={{ mt: 0.75 }}>
                <Typography variant="body2" sx={{ fontWeight: "bold" }}>
                  Exemptions ({selectedNode.exemptions.length})
                </Typography>
                {selectedNode.exemptions.length === 0 ? (
                  <Typography variant="body2" sx={{ pl: 1.5 }}>
                    None
                  </Typography>
                ) : (
                  selectedNode.exemptions.map((exemption) => (
                    <Typography key={exemption.pillarId} variant="body2" sx={{ pl: 1.5 }}>
                      {exemption.label}: {exemption.reason}
                    </Typography>
                  ))
                )}
              </Box>
            </>
          )}
        </Box>
        <Box sx={{ display: "flex", justifyContent: "flex-end", mt: 2 }}>
          <Button onClick={onClose}>Close</Button>
        </Box>
      </Container>
    </Modal>
  );
}
