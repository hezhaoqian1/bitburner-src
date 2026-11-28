import React, { useEffect, useRef, useState } from "react";
import { Modal } from "../../ui/React/Modal";
import { Container, Card, SvgIcon, Typography, Tooltip } from "@mui/material";
import { getIcon } from "./ServerIcon";
import { DarknetEvents, getDarknetTopologyRevision, getServerState } from "../models/DarknetStateStore";
import { ServerSummary } from "./ServerSummary";
import { populateServerLogsWithNoise } from "../models/packetSniffing";
import { isLabyrinthServer } from "../utils/darknetLabyrinthMeta";
import { PasswordPrompt } from "./PasswordPrompt";
import { copyToClipboard, formatObjectWithColoredKeys, formatToMaxDigits } from "./uiUtilities";
import { useCycleRerender } from "../../ui/React/hooks";
import type { DarknetServer } from "../../Server/DarknetServer";
import { logBoxBaseZIndex } from "../../ui/React/Constants";
import { Settings } from "../../Settings/Settings";
import { isDarknetFlagEnabled } from "../DarknetFeatureFlags";
import { computeDarknetSignalRelayBonus } from "../utils/darknetNetworkUtils";
import { formatDarknetServerRelayDetail, type DarknetSignalRelayBonus } from "../utils/darknetPathfinding";

export type DWPasswordPromptModalProps = {
  open: boolean;
  onClose: () => void;
  server: DarknetServer;
  classes: {
    [key: string]: string;
  };
};

export const ServerDetailsModal = ({
  open,
  onClose,
  server,
  classes,
}: DWPasswordPromptModalProps): React.ReactElement => {
  const rerender = useCycleRerender();
  const [topologyRevision, setTopologyRevision] = useState(getDarknetTopologyRevision);

  useEffect(() => DarknetEvents.subscribe(() => setTopologyRevision(getDarknetTopologyRevision())), []);

  useEffect(() => {
    if (!open) {
      return;
    }
    const state = getServerState(server.hostname);
    const prevLen = state.serverLogs.length;
    const prevTime = state.lastLogTime?.getTime();
    populateServerLogsWithNoise(server);
    if (state.serverLogs.length !== prevLen || state.lastLogTime?.getTime() !== prevTime) {
      rerender();
    }
  });

  const icon = getIcon(server.modelId);
  const serverState = getServerState(server.hostname);
  const isLabServer = isLabyrinthServer(server.hostname);
  const recentLogs = serverState.serverLogs.slice(0, 5);
  const ramBlock = server.blockedRam;
  const blockedRamString = ramBlock ? formatToMaxDigits(ramBlock, 1) + "+" : "";
  const usedRamString = formatToMaxDigits(server.ramUsed - ramBlock, 1);
  const serverRamString = `RAM in use: ${blockedRamString}${usedRamString}/${server.maxRam} GB`;
  const relayCacheRef = useRef<{
    key: string;
    bonus: DarknetSignalRelayBonus | null;
  } | null>(null);
  const relayFlagEnabled = isDarknetFlagEnabled("darknetSignalRelay");
  const relayCacheKey = `${server.hostname}|${String(server.hasAdminRights)}|${String(server.hasStasisLink)}|${String(
    server.backdoorInstalled,
  )}|${server.maxRam}|${String(relayFlagEnabled)}|${topologyRevision}`;
  let serverRelay: DarknetSignalRelayBonus | null;
  if (relayCacheRef.current?.key === relayCacheKey) {
    serverRelay = relayCacheRef.current.bonus;
  } else {
    serverRelay = server.hasAdminRights && relayFlagEnabled ? computeDarknetSignalRelayBonus(server.hostname) : null;
    relayCacheRef.current = { key: relayCacheKey, bonus: serverRelay };
  }
  const relayDetail = serverRelay !== null ? formatDarknetServerRelayDetail(serverRelay) : null;

  const logContent = recentLogs.map((log, index) => (
    <pre
      key={index}
      color="secondary"
      style={{ borderLeft: "1px solid grey", paddingLeft: "3px", whiteSpace: "pre-wrap" }}
    >
      {typeof log.message === "string"
        ? log.message
        : formatObjectWithColoredKeys(log.message, [
            "message",
            "data",
            "passwordAttempted",
            "passwordExpected",
            "code",
          ])}
    </pre>
  ));

  const copyHostname = () => copyToClipboard(server.hostname);

  return (
    <Modal open={open} onClose={onClose} removeFocus={false} sx={{ zIndex: logBoxBaseZIndex - 1 }}>
      <>
        <Container sx={{ width: "calc(min(900px, 80vw))", minHeight: "500px" }}>
          <div className={classes.inlineFlexBox}>
            <Typography variant="h5" color={server.hasAdminRights ? "primary" : "secondary"} onClick={copyHostname}>
              {server.hostname}
            </Typography>
            <Tooltip title={`Server Model: ${server.modelId}`}>
              <SvgIcon component={icon} color="secondary" />
            </Tooltip>
          </div>
          <br />
          {server.hasAdminRights ? (
            <>
              <Typography>Password: "{server.password}"</Typography>
              <br />
              <Typography color="secondary">IP: {server.ip}</Typography>
              <Typography color="secondary">Required charisma: {server.requiredCharismaSkill}</Typography>
              <Tooltip
                title={`Ram blocked by server owner: ${ramBlock} GB. Ram in use by scripts: ${
                  server.ramUsed - ramBlock
                } GB.`}
              >
                <Typography color="secondary">{serverRamString}</Typography>
              </Tooltip>
              <Typography color="secondary">Model: {server.modelId}</Typography>
              {serverRelay !== null && relayDetail !== null && (
                <Tooltip
                  title={`Signal Relay backbone (${serverRelay.relayBackboneSize} ${
                    serverRelay.relayBackboneSize === 1 ? "anchor" : "anchors"
                  }) reduces authentication time on this server and adjacent targets.`}
                >
                  <Typography color="secondary">{relayDetail}</Typography>
                </Tooltip>
              )}
              <br />
              <div style={{ maxWidth: "300px" }}>
                <ServerSummary server={server} enableAuth={true} showDetails={true} classes={classes} />
              </div>
              <br />
              {isLabServer && (
                <>
                  <br />
                  <Typography>You have successfully navigated the labyrinth! Congratulations!</Typography>
                </>
              )}
            </>
          ) : (
            <PasswordPrompt server={server} onClose={onClose} />
          )}
          {!isLabServer && (
            <>
              <Card style={{ height: "250px", overflowY: "scroll" }}>
                <div style={{ color: Settings.theme.maplocation, paddingLeft: "10px" }}>{logContent}</div>
              </Card>
            </>
          )}
        </Container>
      </>
    </Modal>
  );
};
