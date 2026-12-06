import React, { useEffect, useRef, useState } from "react";
import { Modal } from "../../ui/React/Modal";
import { Container, Card, SvgIcon, Typography, Tooltip } from "@mui/material";
import { getIcon } from "./ServerIcon";
import { DarknetEvents, getDarknetTopologyRevision, getServerState } from "../models/DarknetStateStore";
import { ServerSummary } from "./ServerSummary";
import { populateServerLogsWithNoise } from "../models/packetSniffing";
import { isLabyrinthServer } from "../utils/darknetLabyrinthMeta";
import { getDarknetServer } from "../utils/darknetServerUtils";
import { PasswordPrompt } from "./PasswordPrompt";
import { copyToClipboard, formatObjectWithColoredKeys, formatToMaxDigits } from "./uiUtilities";
import { useRerender } from "../../ui/React/hooks";
import { GameCycleEvents } from "../../GameCycleEvents";
import type { DarknetServer } from "../../Server/DarknetServer";
import { SpecialServers } from "../../Server/data/SpecialServers";
import { logBoxBaseZIndex } from "../../ui/React/Constants";
import { Settings } from "../../Settings/Settings";
import { isDarknetFlagEnabled } from "../DarknetFeatureFlags";
import {
  buildDarknetTopologyNodeMap,
  computeDarknetRelayAuthBonus,
  computeDarknetRelayCacheBonus,
  computeDarknetRelayHeartbleedBonus,
  computeDarknetRelayLabyrinthBonus,
  computeDarknetRelayMigrationBonus,
  computeDarknetRelayPhishingBonus,
  computeDarknetRelayRamReallocBonus,
  computeDarknetRelayStasisBonus,
  computeDarknetRelayStatus,
  computeDarknetRelayStockPromoBonus,
  computeDarknetRelayStormShield,
  computeDarknetSignalRelayBonus,
} from "../utils/darknetNetworkUtils";
import {
  formatDarknetRelayAuthDetail,
  formatDarknetRelayCacheDetail,
  formatDarknetRelayHeartbleedDetail,
  formatDarknetRelayLabyrinthDetail,
  formatDarknetRelayMigrationDetail,
  formatDarknetRelayPhishingDetail,
  formatDarknetRelayRamReallocDetail,
  formatDarknetRelayStasisDetail,
  formatDarknetRelayStockPromoDetail,
  formatDarknetRelayStormShieldDetail,
  formatDarknetServerRelayDetail,
  type DarknetRelayAuthBonus,
  type DarknetRelayCacheBonus,
  type DarknetRelayHeartbleedBonus,
  type DarknetRelayLabyrinthBonus,
  type DarknetRelayMigrationBonus,
  type DarknetRelayPhishingBonus,
  type DarknetRelayRamReallocBonus,
  type DarknetRelayStasisBonus,
  type DarknetRelayStockPromoBonus,
  type DarknetRelayStormShieldBonus,
  type DarknetSignalRelayBonus,
} from "../utils/darknetPathfinding";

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
  const rerender = useRerender();
  const [topologyRevision, setTopologyRevision] = useState(getDarknetTopologyRevision);
  const relayCacheRef = useRef<{
    key: string;
    relayBonus: DarknetSignalRelayBonus | null;
    cacheBonus: DarknetRelayCacheBonus | null;
    phishingBonus: DarknetRelayPhishingBonus | null;
    ramReallocBonus: DarknetRelayRamReallocBonus | null;
    migrationBonus: DarknetRelayMigrationBonus | null;
    stockPromoBonus: DarknetRelayStockPromoBonus | null;
    stasisAccelBonus: DarknetRelayStasisBonus | null;
    heartbleedBonus: DarknetRelayHeartbleedBonus | null;
    stormShieldBonus: DarknetRelayStormShieldBonus | null;
    labyrinthBonus: DarknetRelayLabyrinthBonus | null;
    authBonus: DarknetRelayAuthBonus | null;
  } | null>(null);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(
    () =>
      DarknetEvents.subscribe(() => {
        if (open && getDarknetServer(server.hostname) !== server) {
          onCloseRef.current();
          return;
        }
        setTopologyRevision(getDarknetTopologyRevision());
      }),
    [open, server],
  );

  useEffect(() => {
    if (!open) {
      return;
    }
    if (getDarknetServer(server.hostname) !== server) {
      onCloseRef.current();
      return;
    }
    const refreshLogsAndRerender = (): void => {
      if (getDarknetServer(server.hostname) !== server) {
        onCloseRef.current();
        return;
      }
      populateServerLogsWithNoise(server);
      rerender();
    };
    const state = getServerState(server.hostname);
    const prevLen = state.serverLogs.length;
    const prevTime = state.lastLogTime?.getTime();
    populateServerLogsWithNoise(server);
    if (state.serverLogs.length !== prevLen || state.lastLogTime?.getTime() !== prevTime) {
      rerender();
    }
    return GameCycleEvents.subscribe(refreshLogsAndRerender);
  }, [open, server, rerender]);

  if (!open || getDarknetServer(server.hostname) !== server) {
    return (
      <Modal open={false} onClose={onClose} removeFocus={false} sx={{ zIndex: logBoxBaseZIndex - 1 }}>
        <></>
      </Modal>
    );
  }

  const icon = getIcon(server.modelId);
  const serverState = getServerState(server.hostname);
  const isLabServer = isLabyrinthServer(server.hostname);
  const recentLogs = serverState.serverLogs.slice(0, 5);
  const ramBlock = Number.isFinite(server.blockedRam) && server.blockedRam > 0 ? server.blockedRam : 0;
  const scriptRamUsed = Number.isFinite(server.ramUsed) ? Math.max(0, server.ramUsed - ramBlock) : 0;
  const formattedBlockedRam = formatToMaxDigits(ramBlock, 2);
  const formattedScriptRam = formatToMaxDigits(scriptRamUsed, 2);
  const blockedRamString = ramBlock > 0 ? formatToMaxDigits(ramBlock, 1) + "+" : "";
  const usedRamString = formatToMaxDigits(scriptRamUsed, 1);
  const serverRamString = `RAM in use: ${blockedRamString}${usedRamString}/${server.maxRam} GB`;
  const relayFlagEnabled = isDarknetFlagEnabled("darknetSignalRelay");
  const cacheBoostFlagEnabled = isDarknetFlagEnabled("darknetRelayCacheBoost");
  const phishingBoostFlagEnabled = isDarknetFlagEnabled("darknetRelayPhishingBoost");
  const ramReallocBoostFlagEnabled = isDarknetFlagEnabled("darknetRelayRamReallocBoost");
  const migrationBoostFlagEnabled = isDarknetFlagEnabled("darknetRelayMigrationBoost");
  const stockPromoBoostFlagEnabled = isDarknetFlagEnabled("darknetRelayStockPromoBoost");
  const stasisAccelFlagEnabled = isDarknetFlagEnabled("darknetRelayStasisAccel");
  const heartbleedBoostFlagEnabled = isDarknetFlagEnabled("darknetRelayHeartbleedBoost");
  const stormShieldFlagEnabled = isDarknetFlagEnabled("darknetRelayStormShield");
  const labyrinthBoostFlagEnabled = isDarknetFlagEnabled("darknetRelayLabyrinthBoost");
  const authBonusFlagEnabled = isDarknetFlagEnabled("darknetRelayAuthBonus");
  const hasCaches = server.caches.length > 0;
  const hasBlockedRam = ramBlock > 0;
  const isMovableServer =
    !server.isStationary &&
    !server.hasStasisLink &&
    !isLabServer &&
    server.hostname !== SpecialServers.DarkWeb &&
    server.depth >= 0 &&
    server.maxRam > 0;
  const isRunnableServer = server.hostname !== SpecialServers.DarkWeb && server.maxRam > 0;
  const canRelayHeartbleed = isRunnableServer && !isLabServer && server.depth >= 0;
  const relayCacheKey = `${server.hostname}|${String(server.hasAdminRights)}|${String(server.hasStasisLink)}|${String(
    server.isStationary,
  )}|${String(isLabServer)}|${String(isMovableServer)}|${String(isRunnableServer)}|${String(
    canRelayHeartbleed,
  )}|${String(server.backdoorInstalled)}|${server.maxRam}|${String(hasCaches)}|${String(hasBlockedRam)}|${String(
    relayFlagEnabled,
  )}|${String(cacheBoostFlagEnabled)}|${String(phishingBoostFlagEnabled)}|${String(
    ramReallocBoostFlagEnabled,
  )}|${String(migrationBoostFlagEnabled)}|${String(stockPromoBoostFlagEnabled)}|${String(
    stasisAccelFlagEnabled,
  )}|${String(heartbleedBoostFlagEnabled)}|${String(stormShieldFlagEnabled)}|${String(
    labyrinthBoostFlagEnabled,
  )}|${String(authBonusFlagEnabled)}|${topologyRevision}`;
  let serverRelay: DarknetSignalRelayBonus | null;
  let cacheBoost: DarknetRelayCacheBonus | null;
  let phishingBoost: DarknetRelayPhishingBonus | null;
  let ramReallocBoost: DarknetRelayRamReallocBonus | null;
  let migrationBoost: DarknetRelayMigrationBonus | null;
  let stockPromoBoost: DarknetRelayStockPromoBonus | null;
  let stasisAccel: DarknetRelayStasisBonus | null;
  let heartbleedBoost: DarknetRelayHeartbleedBonus | null;
  let stormShieldBonus: DarknetRelayStormShieldBonus | null;
  let labyrinthBonus: DarknetRelayLabyrinthBonus | null;
  let authBonus: DarknetRelayAuthBonus | null;
  if (relayCacheRef.current?.key === relayCacheKey) {
    serverRelay = relayCacheRef.current.relayBonus;
    cacheBoost = relayCacheRef.current.cacheBonus;
    phishingBoost = relayCacheRef.current.phishingBonus;
    ramReallocBoost = relayCacheRef.current.ramReallocBonus;
    migrationBoost = relayCacheRef.current.migrationBonus;
    stockPromoBoost = relayCacheRef.current.stockPromoBonus;
    stasisAccel = relayCacheRef.current.stasisAccelBonus;
    heartbleedBoost = relayCacheRef.current.heartbleedBonus;
    stormShieldBonus = relayCacheRef.current.stormShieldBonus;
    labyrinthBonus = relayCacheRef.current.labyrinthBonus;
    authBonus = relayCacheRef.current.authBonus;
  } else {
    const needRelay = server.hasAdminRights && relayFlagEnabled;
    const needCacheBoost = server.hasAdminRights && hasCaches && cacheBoostFlagEnabled;
    const needPhishingBoost = server.hasAdminRights && phishingBoostFlagEnabled;
    const needRamReallocBoost = server.hasAdminRights && hasBlockedRam && ramReallocBoostFlagEnabled;
    const needMigrationBoost = server.hasAdminRights && isMovableServer && migrationBoostFlagEnabled;
    const needStockPromoBoost = server.hasAdminRights && isRunnableServer && stockPromoBoostFlagEnabled;
    const needStasisAccel = server.hasAdminRights && isRunnableServer && stasisAccelFlagEnabled;
    const needHeartbleedBoost = server.hasAdminRights && canRelayHeartbleed && heartbleedBoostFlagEnabled;
    const needStormShield = server.hasAdminRights && isMovableServer && stormShieldFlagEnabled;
    const needLabyrinthBoost = isLabServer && labyrinthBoostFlagEnabled;
    const needAuthBonus = canRelayHeartbleed && authBonusFlagEnabled;
    const activeFlagCount =
      Number(needRelay) +
      Number(needCacheBoost) +
      Number(needPhishingBoost) +
      Number(needRamReallocBoost) +
      Number(needMigrationBoost) +
      Number(needStockPromoBoost) +
      Number(needStasisAccel) +
      Number(needHeartbleedBoost) +
      Number(needStormShield) +
      Number(needLabyrinthBoost) +
      Number(needAuthBonus);
    if (activeFlagCount >= 2) {
      const status = computeDarknetRelayStatus(server.hostname, buildDarknetTopologyNodeMap());
      serverRelay = needRelay
        ? {
            active: status.signalRelayActive,
            relayHops: status.signalRelayHops,
            relayBackboneSize: status.relayBackboneSize,
            authTimeMult: status.authTimeMult,
            timeoutReductionMult: status.timeoutReductionMult,
          }
        : null;
      cacheBoost = needCacheBoost
        ? {
            active: status.cacheBoostActive,
            relayHops: status.cacheRelayHops,
            rewardMult: status.cacheRewardMult,
          }
        : null;
      phishingBoost = needPhishingBoost
        ? {
            active: status.phishingBoostActive,
            relayHops: status.phishingRelayHops,
            speedMult: status.phishingSpeedMult,
            yieldMult: status.phishingYieldMult,
          }
        : null;
      ramReallocBoost = needRamReallocBoost
        ? {
            active: status.ramReallocBoostActive,
            relayHops: status.ramReallocRelayHops,
            speedMult: status.ramReallocSpeedMult,
            liberationMult: status.ramReallocLiberationMult,
          }
        : null;
      migrationBoost = needMigrationBoost
        ? {
            active: status.migrationBoostActive,
            relayHops: status.migrationRelayHops,
            speedMult: status.migrationSpeedMult,
            chargeMult: status.migrationChargeMult,
          }
        : null;
      stockPromoBoost = needStockPromoBoost
        ? {
            active: status.stockPromoBoostActive,
            relayHops: status.stockPromoRelayHops,
            speedMult: status.stockPromoSpeedMult,
            promoMult: status.stockPromoMult,
          }
        : null;
      stasisAccel = needStasisAccel
        ? {
            active: status.stasisAccelActive,
            relayHops: status.stasisRelayHops,
            speedMult: status.stasisSpeedMult,
          }
        : null;
      heartbleedBoost = needHeartbleedBoost
        ? {
            active: status.heartbleedBoostActive,
            relayHops: status.heartbleedRelayHops,
            speedMult: status.heartbleedSpeedMult,
            bonusLogs: status.heartbleedBonusLogs,
          }
        : null;
      stormShieldBonus = needStormShield
        ? {
            active: status.stormShieldActive,
            relayHops: status.stormShieldHops,
            shieldChance: status.stormShieldChance,
          }
        : null;
      labyrinthBonus = needLabyrinthBoost
        ? {
            active: status.labyrinthBoostActive,
            relayHops: status.labyrinthRelayHops,
            speedMult: status.labyrinthSpeedMult,
            bonusRadarRadius: status.labyrinthBonusRadarRadius,
          }
        : null;
      authBonus = needAuthBonus
        ? {
            active: status.authBonusActive,
            relayHops: status.authRelayHops,
            relayBackboneSize: status.relayBackboneSize,
            xpMult: status.authXpMult,
            cacheChanceMult: status.authCacheChanceMult,
            backdoorReliefMult: status.authBackdoorReliefMult,
          }
        : null;
    } else {
      serverRelay = needRelay ? computeDarknetSignalRelayBonus(server.hostname) : null;
      cacheBoost = needCacheBoost ? computeDarknetRelayCacheBonus(server.hostname) : null;
      phishingBoost = needPhishingBoost ? computeDarknetRelayPhishingBonus(server.hostname) : null;
      ramReallocBoost = needRamReallocBoost ? computeDarknetRelayRamReallocBonus(server.hostname) : null;
      migrationBoost = needMigrationBoost ? computeDarknetRelayMigrationBonus(server.hostname) : null;
      stockPromoBoost = needStockPromoBoost ? computeDarknetRelayStockPromoBonus(server.hostname) : null;
      stasisAccel = needStasisAccel ? computeDarknetRelayStasisBonus(server.hostname) : null;
      heartbleedBoost = needHeartbleedBoost ? computeDarknetRelayHeartbleedBonus(server.hostname) : null;
      stormShieldBonus = needStormShield ? computeDarknetRelayStormShield(server.hostname) : null;
      labyrinthBonus = needLabyrinthBoost ? computeDarknetRelayLabyrinthBonus(server.hostname) : null;
      authBonus = needAuthBonus ? computeDarknetRelayAuthBonus(server.hostname) : null;
    }
    relayCacheRef.current = {
      key: relayCacheKey,
      relayBonus: serverRelay,
      cacheBonus: cacheBoost,
      phishingBonus: phishingBoost,
      ramReallocBonus: ramReallocBoost,
      migrationBonus: migrationBoost,
      stockPromoBonus: stockPromoBoost,
      stasisAccelBonus: stasisAccel,
      heartbleedBonus: heartbleedBoost,
      stormShieldBonus,
      labyrinthBonus,
      authBonus,
    };
  }
  const relayDetail = serverRelay !== null ? formatDarknetServerRelayDetail(serverRelay) : null;
  const cacheBoostDetail = cacheBoost !== null ? formatDarknetRelayCacheDetail(cacheBoost) : null;
  const phishingBoostDetail = phishingBoost !== null ? formatDarknetRelayPhishingDetail(phishingBoost) : null;
  const ramReallocBoostDetail = ramReallocBoost !== null ? formatDarknetRelayRamReallocDetail(ramReallocBoost) : null;
  const migrationBoostDetail = migrationBoost !== null ? formatDarknetRelayMigrationDetail(migrationBoost) : null;
  const stockPromoBoostDetail = stockPromoBoost !== null ? formatDarknetRelayStockPromoDetail(stockPromoBoost) : null;
  const stasisAccelDetail = stasisAccel !== null ? formatDarknetRelayStasisDetail(stasisAccel) : null;
  const heartbleedBoostDetail = heartbleedBoost !== null ? formatDarknetRelayHeartbleedDetail(heartbleedBoost) : null;
  const stormShieldDetail = stormShieldBonus !== null ? formatDarknetRelayStormShieldDetail(stormShieldBonus) : null;
  const labyrinthBoostDetail = labyrinthBonus !== null ? formatDarknetRelayLabyrinthDetail(labyrinthBonus) : null;
  const authBonusDetail = authBonus !== null ? formatDarknetRelayAuthDetail(authBonus) : null;

  const logContent = recentLogs.map((log, index) => (
    <pre
      key={index}
      style={{
        borderLeft: "1px solid grey",
        paddingLeft: "3px",
        whiteSpace: "pre-wrap",
      }}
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
        <Container sx={{ width: "min(860px, 74vw)", maxWidth: "100%", minHeight: "500px" }}>
          <div className={classes.inlineFlexBox}>
            <Tooltip title="Click to copy hostname">
              <Typography
                variant="h5"
                color={server.hasAdminRights ? "primary" : "secondary"}
                onClick={copyHostname}
                sx={{ cursor: "pointer" }}
              >
                {server.hostname}
              </Typography>
            </Tooltip>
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
                title={`Ram blocked by server owner: ${formattedBlockedRam} GB. Ram in use by scripts: ${formattedScriptRam} GB.`}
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
              {cacheBoost !== null && cacheBoostDetail !== null && (
                <Tooltip
                  title={`Relay Cache Resonance (depth ${cacheBoost.relayHops}) boosts money and stock option cache payouts opened on this server.`}
                >
                  <Typography color="secondary">{cacheBoostDetail}</Typography>
                </Tooltip>
              )}
              {phishingBoost !== null && phishingBoostDetail !== null && (
                <Tooltip
                  title={`Relay Phishing Synergy (depth ${phishingBoost.relayHops}) accelerates phishing attacks and increases cache discovery chance and money payouts on this server.`}
                >
                  <Typography color="secondary">{phishingBoostDetail}</Typography>
                </Tooltip>
              )}
              {ramReallocBoost !== null && ramReallocBoostDetail !== null && (
                <Tooltip
                  title={`Relay RAM Liberation (depth ${ramReallocBoost.relayHops}) accelerates RAM reallocation and liberates more blocked RAM per cycle on this server.`}
                >
                  <Typography color="secondary">{ramReallocBoostDetail}</Typography>
                </Tooltip>
              )}
              {migrationBoost !== null && migrationBoostDetail !== null && (
                <Tooltip
                  title={`Relay Migration Surge (depth ${migrationBoost.relayHops}) accelerates server migration induction and increases migration charge gained per cycle on this server.`}
                >
                  <Typography color="secondary">{migrationBoostDetail}</Typography>
                </Tooltip>
              )}
              {stockPromoBoost !== null && stockPromoBoostDetail !== null && (
                <Tooltip
                  title={`Relay Stock Propaganda (depth ${stockPromoBoost.relayHops}) accelerates stock promotion campaigns and increases stock volatility boost gained per cycle on this server.`}
                >
                  <Typography color="secondary">{stockPromoBoostDetail}</Typography>
                </Tooltip>
              )}
              {stasisAccel !== null && stasisAccelDetail !== null && (
                <Tooltip
                  title={`Relay Stasis Sync (depth ${stasisAccel.relayHops}) accelerates stasis link deployment and removal on this server.`}
                >
                  <Typography color="secondary">{stasisAccelDetail}</Typography>
                </Tooltip>
              )}
              {heartbleedBoost !== null && heartbleedBoostDetail !== null && (
                <Tooltip
                  title={`Relay Heartbleed Synergy (depth ${heartbleedBoost.relayHops}) accelerates Heartbleed extraction and captures additional server logs per cycle on this server.`}
                >
                  <Typography color="secondary">{heartbleedBoostDetail}</Typography>
                </Tooltip>
              )}
              {stormShieldBonus !== null && stormShieldDetail !== null && (
                <Tooltip
                  title={`Relay Storm Shield (depth ${stormShieldBonus.relayHops}) shields this authenticated movable server against random darknet mutations and Webstorm disruptions.`}
                >
                  <Typography color="secondary">{stormShieldDetail}</Typography>
                </Tooltip>
              )}
              {labyrinthBonus !== null && labyrinthBoostDetail !== null && (
                <Tooltip
                  title={`Relay Labyrinth Resonance (depth ${labyrinthBonus.relayHops}) accelerates Labyrinth recon (labreport/labradar) and expands labradar scan radius on this Labyrinth server.`}
                >
                  <Typography color="secondary">{labyrinthBoostDetail}</Typography>
                </Tooltip>
              )}
              {authBonus !== null && authBonusDetail !== null && (
                <Tooltip
                  title={`Relay Breach Synergy (depth ${authBonus.relayHops}) boosts authentication Charisma XP, increases first-breach cache discovery chance on this server, and relieves network-wide backdoor authentication slowdown.`}
                >
                  <Typography color="secondary">{authBonusDetail}</Typography>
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
            <>
              {isLabServer && labyrinthBonus !== null && labyrinthBoostDetail !== null && (
                <Tooltip
                  title={`Relay Labyrinth Resonance (depth ${labyrinthBonus.relayHops}) accelerates Labyrinth recon (labreport/labradar) and expands labradar scan radius on this Labyrinth server.`}
                >
                  <Typography color="secondary">{labyrinthBoostDetail}</Typography>
                </Tooltip>
              )}
              {canRelayHeartbleed && authBonus !== null && authBonusDetail !== null && (
                <Tooltip
                  title={`Relay Breach Synergy (depth ${authBonus.relayHops}) boosts authentication Charisma XP, increases first-breach cache discovery chance on this server, and relieves network-wide backdoor authentication slowdown.`}
                >
                  <Typography color="secondary">{authBonusDetail}</Typography>
                </Tooltip>
              )}
              <PasswordPrompt server={server} onClose={onClose} />
            </>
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
