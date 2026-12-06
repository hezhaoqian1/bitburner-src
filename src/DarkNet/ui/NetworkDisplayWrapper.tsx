import React, {
  useEffect,
  useRef,
  useState,
  useMemo,
  useCallback,
  type PointerEventHandler,
  type WheelEventHandler,
} from "react";
import { Container, Paper, Typography, Button, Box, Tooltip } from "@mui/material";
import { MyLocation, ZoomIn, ZoomOut } from "@mui/icons-material";
import { throttle } from "lodash";
import { ServerStatusBox } from "./ServerStatusBox";
import { useRerender } from "../../ui/React/hooks";
import {
  DarknetEvents,
  DarknetState,
  getDarknetTopologyRevision,
  setNetworkViewport,
  setOpenServer,
  setZoomIndex,
} from "../models/DarknetStateStore";
import { SpecialServers } from "../../Server/data/SpecialServers";
import { drawOnCanvas, getPixelPosition } from "./networkCanvas";
import { dnetStyles, DWServerLogStyles } from "./dnetStyles";
import { getLabyrinthDetails, isLabyrinthServer } from "../utils/darknetLabyrinthMeta";
import type { DarknetServer } from "../../Server/DarknetServer";
import {
  analyzeDarknetTopologyHealth,
  buildDarknetTopologyNodeMap,
  computeDarknetSignalRelayBonus,
  getAllDarknetServers,
  type DarknetSignalRelayBonus,
  type DarknetTopologyHealthSnapshot,
} from "../utils/darknetNetworkUtils";
import { isDarknetFlagEnabled } from "../DarknetFeatureFlags";
import {
  formatDarknetSignalRelayHeader,
  formatDarknetTopologyHealthHeader,
  hasAnyDarknetRelayGameplayFlagEnabled,
} from "../utils/darknetPathfinding";
import { RelayBonusBreakdownModal } from "./RelayBonusBreakdownModal";
import { ServerDetailsModal } from "./ServerDetailsModal";
import { AutoCompleteSearchBox } from "../../ui/AutoCompleteSearchBox";
import { getDarknetServer, hasAdminDarknetNeighbor } from "../utils/darknetServerUtils";
import { getServerLogs } from "../models/packetSniffing";
import { getTimeoutChance } from "../effects/offlineServerHandling";
import { DocumentationLink } from "../../ui/React/DocumentationLink";
import { Settings } from "../../Settings/Settings";
import {
  computeDarknetGuidance,
  DarknetGuidanceEvents,
  isDarknetGuideHidden,
  setDarknetGuideDismissed,
  type DarknetAlertSeverity,
} from "./darknetGuidance";

const DW_NET_WIDTH = 6000;
const DW_NET_HEIGHT = 12000;
const initialSearchLabel = `Search:`;

export function NetworkDisplayWrapper(): React.ReactElement {
  const rerender = useRerender();
  const draggableBackground = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [zoomIndex, setZoomIndexState] = useState(DarknetState.zoomIndex);
  const [netDisplayDepth, setNetDisplayDepth] = useState<number>(1);
  const [searchLabel, setSearchLabel] = useState<string>(initialSearchLabel);
  const [searchNotice, setSearchNotice] = useState<string | null>(null);
  const [serverOpened, setServerOpened] = useState<DarknetServer | null>(null);
  const [breakdownOpen, setBreakdownOpen] = useState<boolean>(false);
  const zoomOptions = useMemo(() => [0.12, 0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.75, 1, 1.3], []);
  const { classes } = dnetStyles({});
  const topologyRev = getDarknetTopologyRevision();
  const darkWebRoot = getDarknetServer(SpecialServers.DarkWeb);
  const labDetails = getLabyrinthDetails();
  const labyrinth = labDetails.lab;
  const labDepth = labDetails.depth;

  const isWebstormLocked = Boolean(DarknetState.mutationLock);
  const relayEnabled = isDarknetFlagEnabled("darknetSignalRelay");
  const diagnosticsEnabled = isDarknetFlagEnabled("darknetDiagnostics");
  const overlayEnabled = isDarknetFlagEnabled("darknetRelayTopologyOverlay");
  const showBreakdownButton = !isWebstormLocked && hasAnyDarknetRelayGameplayFlagEnabled();
  const handleCloseBreakdown = useCallback(() => setBreakdownOpen(false), []);
  const handleCloseSearchModal = useCallback(() => {
    if (serverOpened && DarknetState.openServer === serverOpened) {
      setOpenServer(null);
    }
    setServerOpened(null);
  }, [serverOpened]);

  useEffect(() => {
    if (!serverOpened) {
      return;
    }
    return () => {
      if (DarknetState.openServer === serverOpened) {
        setOpenServer(null);
      }
    };
  }, [serverOpened]);

  useEffect(() => {
    if (!showBreakdownButton && breakdownOpen) {
      setBreakdownOpen(false);
    }
  }, [showBreakdownButton, breakdownOpen]);

  const headerStats = useMemo(() => {
    let nextInstability = 0;
    let nextBackdooredCount = 0;
    let nextFrozenCount = 0;
    let nextRelayBonus: DarknetSignalRelayBonus | null = null;
    let nextTopologyHealth: DarknetTopologyHealthSnapshot | null = null;

    if (!isWebstormLocked) {
      if (relayEnabled || diagnosticsEnabled) {
        const sharedNodeMap = buildDarknetTopologyNodeMap();
        for (const node of sharedNodeMap.values()) {
          if (!node.isDarknet) {
            continue;
          }
          if (!node.isStationary && !node.hasStasisLink && node.backdoorInstalled) {
            nextBackdooredCount++;
          }
          if (!node.maxRam) {
            nextFrozenCount++;
          }
        }
        if (relayEnabled) {
          nextRelayBonus = computeDarknetSignalRelayBonus(undefined, sharedNodeMap);
        }
        if (diagnosticsEnabled) {
          nextTopologyHealth = analyzeDarknetTopologyHealth(sharedNodeMap);
        }
      } else {
        for (const server of getAllDarknetServers()) {
          if (!server.isStationary && !server.hasStasisLink && server.backdoorInstalled) {
            nextBackdooredCount++;
          }
          if (!server.maxRam) {
            nextFrozenCount++;
          }
        }
      }
      nextInstability = getTimeoutChance({
        backdooredCount: nextBackdooredCount,
        frozenCount: nextFrozenCount,
        relayBonus: nextRelayBonus ?? undefined,
      });
    }

    return {
      rev: topologyRev,
      instability: nextInstability,
      backdooredCount: nextBackdooredCount,
      frozenCount: nextFrozenCount,
      relayBonus: nextRelayBonus,
      topologyHealth: nextTopologyHealth,
    };
  }, [topologyRev, isWebstormLocked, relayEnabled, diagnosticsEnabled]);

  const { instability, backdooredCount, frozenCount, relayBonus, topologyHealth } = headerStats;

  const guidanceEntry = useMemo(() => {
    let authenticatedNonRootCount = 0;
    let visibleNonRootCount = 0;
    let maxAuthedDepth = 0;
    let totalCaches = 0;
    let totalBlockedRam = 0;
    let stasisCount = 0;

    for (const row of DarknetState.Network.slice(0, netDisplayDepth)) {
      for (const server of row) {
        if (!server) {
          continue;
        }
        visibleNonRootCount++;
        if (server.hasAdminRights) {
          authenticatedNonRootCount++;
          if (server.depth + 1 > maxAuthedDepth) {
            maxAuthedDepth = server.depth + 1;
          }
          totalCaches += server.caches.length;
          if (Number.isFinite(server.blockedRam) && server.blockedRam > 0) {
            totalBlockedRam += server.blockedRam;
          }
          if (server.hasStasisLink) {
            stasisCount++;
          }
        }
      }
    }

    return {
      rev: topologyRev,
      snapshot: computeDarknetGuidance({
        authenticatedNonRootCount,
        visibleNonRootCount,
        maxAuthedDepth,
        totalCaches,
        totalBlockedRam,
        stasisCount,
        instability,
        backdooredCount,
        frozenCount,
        isWebstormLocked,
        storedCycles: DarknetState.storedCycles,
      }),
    };
  }, [topologyRev, netDisplayDepth, instability, backdooredCount, frozenCount, isWebstormLocked]);
  const guidanceSnapshot = guidanceEntry.snapshot;

  const guideHidden = isDarknetGuideHidden(guidanceSnapshot.autoCollapsed);
  const visibleGuidanceAlerts = guideHidden
    ? guidanceSnapshot.alerts.filter((alert) => alert.critical)
    : guidanceSnapshot.alerts;

  const alertColor = (severity: DarknetAlertSeverity): string => {
    switch (severity) {
      case "error":
        return "error.main";
      case "warning":
        return "warning.main";
      case "success":
        return "success.main";
      default:
        return "info.main";
    }
  };

  const instabilityText = instability > 0.01 ? `${(instability * 100).toFixed(1)}%` : "< 1%";
  const relayHeaderText = relayBonus !== null ? formatDarknetSignalRelayHeader(relayBonus) : null;
  const topologyHealthText = topologyHealth !== null ? formatDarknetTopologyHealthHeader(topologyHealth) : null;

  const scrollTo = useCallback(
    (top: number, left: number) => {
      setNetworkViewport(top, left);

      draggableBackground?.current?.scrollTo({
        top: top,
        left: left,
        behavior: "instant",
      });
    },
    [draggableBackground],
  );

  const updateDisplay = useCallback(() => {
    if (!canvas.current) {
      return;
    }
    const visibilityMargin = DarknetState.showFullNetwork ? 99 : 3;
    const lab = getLabyrinthDetails().lab;
    const startingDepth =
      lab && getServerLogs(lab, 1, true).length && Number.isFinite(labDepth) && labDepth > 0 ? labDepth : 0;
    let deepestServerDepth = startingDepth;
    for (const row of DarknetState.Network) {
      for (const server of row) {
        if (server?.hasAdminRights && server.depth > deepestServerDepth) {
          deepestServerDepth = server.depth;
        }
      }
    }
    setNetDisplayDepth(deepestServerDepth + visibilityMargin);
    rerender();
    drawOnCanvas(canvas.current, deepestServerDepth + visibilityMargin, labDepth);
  }, [rerender, labDepth]);

  useEffect(() => {
    const clearSubscription = DarknetEvents.subscribe(() => updateDisplay());
    const clearGuideSubscription = DarknetGuidanceEvents.subscribe(() => rerender());
    const bg = draggableBackground.current;
    const preventWheel = (e: WheelEvent) => e.preventDefault();
    bg?.addEventListener("wheel", preventWheel, { passive: false });
    scrollTo(DarknetState.netViewTopScroll, DarknetState.netViewLeftScroll);
    updateDisplay();

    return () => {
      clearSubscription();
      clearGuideSubscription();
      bg?.removeEventListener("wheel", preventWheel);
    };
  }, [updateDisplay, rerender, scrollTo]);

  const allowAuth = (server: DarknetServer | null) =>
    !!server && (server.hasAdminRights || hasAdminDarknetNeighbor(server));

  const handleDragStart: PointerEventHandler<HTMLDivElement> = (pointerEvent) => {
    const target = pointerEvent.target as HTMLDivElement;
    const background = draggableBackground.current;
    if (target.id === "draggableBackgroundTarget") {
      background?.setPointerCapture(pointerEvent.pointerId);
    }
  };

  const handleDragEnd: PointerEventHandler<HTMLDivElement> = (pointerEvent) => {
    const background = draggableBackground.current;
    if (typeof background?.hasPointerCapture === "function" && background.hasPointerCapture(pointerEvent.pointerId)) {
      background.releasePointerCapture(pointerEvent.pointerId);
    }
  };

  const handleDrag: PointerEventHandler<HTMLDivElement> = (pointerEvent) => {
    const background = draggableBackground.current;
    if (background?.hasPointerCapture(pointerEvent.pointerId)) {
      scrollTo(background?.scrollTop - pointerEvent.movementY, (background?.scrollLeft ?? 0) - pointerEvent.movementX);
    }
  };

  const changeZoom = useCallback(
    (out = true, mouseX?: number, mouseY?: number) => {
      if (out && zoomIndex <= 0) return;
      if (!out && zoomIndex >= zoomOptions.length - 1) return;
      const newZoomIndex = out ? zoomIndex - 1 : zoomIndex + 1;
      const oldZoom = zoomOptions[zoomIndex];
      const newZoom = zoomOptions[newZoomIndex];
      setZoomIndex(newZoomIndex);
      setZoomIndexState(newZoomIndex);
      const background = draggableBackground.current;
      const mx = mouseX ?? (background?.clientWidth ?? 0) / 2;
      const my = mouseY ?? (background?.clientHeight ?? 0) / 2;
      scrollTo(
        (((background?.scrollTop ?? 0) + my) / oldZoom) * newZoom - my,
        (((background?.scrollLeft ?? 0) + mx) / oldZoom) * newZoom - mx,
      );
    },
    [zoomIndex, setZoomIndexState, zoomOptions, scrollTo],
  );

  const zoom = useCallback(
    (wheelEvent: WheelEvent) => {
      if (!draggableBackground.current || DarknetState.openServer) return;
      const rect = draggableBackground.current.getBoundingClientRect();
      const mouseX = wheelEvent.clientX - rect.left;
      const mouseY = wheelEvent.clientY - rect.top;
      changeZoom(wheelEvent.deltaY > 0, mouseX, mouseY);
    },
    [draggableBackground, changeZoom],
  );

  const zoomRef = useRef(zoom);

  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);

  // creating throttled callback only once - on mount
  const throttledZoom = useMemo(() => {
    const func = (wheelEvent: WheelEvent) => {
      zoomRef.current?.(wheelEvent);
    };
    return throttle(func, 200);
  }, []);

  useEffect(() => () => throttledZoom.cancel(), [throttledZoom]);

  const handleZoom: WheelEventHandler<HTMLDivElement> = (wheelEvent) => {
    wheelEvent.stopPropagation();
    throttledZoom(wheelEvent as unknown as WheelEvent);
  };

  const centerOnDarkweb = useCallback(() => {
    if (!darkWebRoot) {
      return;
    }
    const position = getPixelPosition(darkWebRoot, true);
    const background = draggableBackground.current;
    scrollTo(
      Math.max(0, position.top * zoomOptions[zoomIndex] - ((background?.clientHeight ?? 0) / 2 - 100)),
      Math.max(0, position.left * zoomOptions[zoomIndex] - (background?.clientWidth ?? 0) / 2),
    );
  }, [darkWebRoot, zoomIndex, zoomOptions, scrollTo]);

  const search = (selection: string, options: string[], searchTerm: string) => {
    if (searchTerm.length < 2) {
      setSearchLabel(initialSearchLabel);
      setSearchNotice(null);
      return;
    }
    const servers = getAllDarknetServers();
    const foundServer =
      servers.find((s) => s.hostname.toLowerCase() === selection.toLowerCase()) ||
      servers.find((s) => s.hostname.toLowerCase() === options[0]?.toLowerCase());

    const isVisibleSearchTarget = (server: DarknetServer): boolean => {
      if (isLabyrinthServer(server.hostname)) {
        return server === labyrinth && netDisplayDepth > labDepth;
      }
      if (server.hostname === SpecialServers.DarkWeb) {
        return true;
      }
      return server.depth >= 0 && server.depth < netDisplayDepth;
    };

    if (!foundServer || !isVisibleSearchTarget(foundServer)) {
      setSearchLabel(`(No results)`);
      setSearchNotice(null);
      return;
    }
    setSearchLabel(initialSearchLabel);

    const position = getPixelPosition(foundServer, true);

    const background = draggableBackground.current;
    scrollTo(
      position.top * zoomOptions[zoomIndex] - ((background?.clientHeight ?? 0) / 2 - 100),
      position.left * zoomOptions[zoomIndex] - (background?.clientWidth ?? 0) / 2,
    );

    if (allowAuth(foundServer)) {
      setSearchNotice(null);
      setOpenServer(foundServer);
      setServerOpened(foundServer);
    } else {
      setSearchNotice(`Centered on ${foundServer.hostname} — authenticate an adjacent server first`);
    }
  };

  const getAutocompleteSuggestionList = (): string[] => {
    const servers = getAllDarknetServers()
      .filter(
        (s) =>
          !isLabyrinthServer(s.hostname) &&
          (s.hostname === SpecialServers.DarkWeb || (s.depth >= 0 && s.depth < netDisplayDepth)),
      )
      .map((s) => s.hostname);

    if (labyrinth && netDisplayDepth > labDepth) {
      return [...servers, labyrinth.hostname];
    }

    return servers;
  };

  const canZoomIn = zoomIndex < zoomOptions.length - 1;
  const canZoomOut = zoomIndex > 0;
  const zoomPercent = Math.round((zoomOptions[zoomIndex] ?? 1) * 100);

  return (
    <Container
      maxWidth={false}
      disableGutters
      sx={{
        display: "flex",
        flexDirection: "column",
        height: "calc(100vh - 16px)",
        minHeight: "520px",
        boxSizing: "border-box",
      }}
    >
      {serverOpened ? (
        <ServerDetailsModal
          open={!!serverOpened}
          onClose={handleCloseSearchModal}
          server={serverOpened}
          classes={classes}
        />
      ) : (
        ""
      )}
      {showBreakdownButton && breakdownOpen && (
        <RelayBonusBreakdownModal open={breakdownOpen} onClose={handleCloseBreakdown} />
      )}
      <Box sx={{ pr: { md: "200px" }, boxSizing: "border-box", flexShrink: 0 }}>
        {DarknetState.mutationLock ? (
          <Typography variant={"h5"} className={classes.gold}>
            [WEBSTORM WARNING]
          </Typography>
        ) : (
          <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 1 }}>
            <Typography
              variant={"h5"}
              sx={{ fontWeight: "bold", display: "flex", alignItems: "center", flexWrap: "wrap" }}
            >
              Dark Net
              {instability > 0 && (
                <Tooltip
                  title={
                    <>
                      If too many darknet servers are backdoored (without stasis links) or frozen, it will increase the
                      chance that authentication attempts return a 408 Request Timeout error even if the password is
                      correct.
                      <br />
                      Most servers will eventually restart or go offline, which removes backdoors over time.
                      <br />
                      Current backdoored servers: {backdooredCount}
                      <br />
                      Current frozen servers: {frozenCount}
                    </>
                  }
                >
                  <Typography component="span" sx={{ fontStyle: "italic", marginLeft: "10px" }}>
                    (Instability: {instabilityText})
                  </Typography>
                </Tooltip>
              )}
              {relayBonus !== null && relayHeaderText !== null && (
                <Tooltip
                  title={
                    <>
                      Authenticated Stasis/Backdoor backbone connected to darkweb reduces Darknet authentication
                      timeouts and accelerates adjacent authentications.
                      <br />
                      Backbone size: {relayBonus.relayBackboneSize}
                      <br />
                      Max relay depth: {relayBonus.relayHops}
                      <br />
                      Timeout reduction: -
                      {Number.isFinite(relayBonus.timeoutReductionMult)
                        ? Math.max(0, Math.min(100, (1 - relayBonus.timeoutReductionMult) * 100)).toFixed(1)
                        : "0.0"}
                      %
                    </>
                  }
                >
                  <Typography component="span" sx={{ fontStyle: "italic", marginLeft: "10px" }}>
                    {relayHeaderText}
                  </Typography>
                </Tooltip>
              )}
              {topologyHealth !== null && topologyHealthText !== null && (
                <Tooltip
                  title={
                    <>
                      Movable servers: {topologyHealth.movableServers}
                      <br />
                      Stasis-linked servers: {topologyHealth.stasisLinkedServers}
                      <br />
                      Backdoored servers: {topologyHealth.backdooredServers}
                      <br />
                      Frozen servers: {topologyHealth.frozenServers}
                      <br />
                      Dangling edges: {topologyHealth.danglingEdgeCount}
                      <br />
                      Self-loops: {topologyHealth.selfLoopCount}
                      <br />
                      Max reachable depth: {topologyHealth.maxReachableDepthFromDarkweb}
                    </>
                  }
                >
                  <Typography component="span" sx={{ fontStyle: "italic", marginLeft: "10px" }}>
                    {topologyHealthText}
                  </Typography>
                </Tooltip>
              )}
              {overlayEnabled && (
                <Typography component="span" sx={{ fontStyle: "italic", marginLeft: "10px", opacity: 0.8 }}>
                  (Overlay: Gold=Relay, Red=Bridge, Cyan=Coverage)
                </Typography>
              )}
            </Typography>
            {showBreakdownButton && (
              <Button size="small" variant="outlined" onClick={() => setBreakdownOpen(true)}>
                Relay Breakdown
              </Button>
            )}
          </Box>
        )}
        <Paper sx={{ p: 1.25, my: 0.75 }}>
          <Box
            sx={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 1 }}
          >
            <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", columnGap: 1.5, rowGap: 0.25 }}>
              <Typography variant="subtitle2" color="primary" sx={{ fontWeight: 600 }}>
                Darknet Quick-Start
              </Typography>
              <Typography variant="body2" color="secondary">
                {guidanceSnapshot.summaryLine}
              </Typography>
            </Box>
            <Button size="small" onClick={() => setDarknetGuideDismissed(!guideHidden)}>
              {guideHidden ? "Show Guide" : "Hide Guide"}
            </Button>
          </Box>
          {visibleGuidanceAlerts.length > 0 && (
            <Box sx={{ display: "flex", flexDirection: "column", gap: 0.5, mt: 0.75 }}>
              {visibleGuidanceAlerts.map((alert) => (
                <Typography key={alert.id} variant="body2" sx={{ color: alertColor(alert.severity), fontWeight: 600 }}>
                  {alert.text}
                </Typography>
              ))}
            </Box>
          )}
          {!guideHidden && (
            <>
              <Box
                sx={{
                  display: "grid",
                  gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" },
                  gap: 0.75,
                  mt: 0.75,
                }}
              >
                {guidanceSnapshot.coreLoopSteps.map((step) => (
                  <Box key={step.title}>
                    <Typography variant="body2" color="primary" sx={{ fontWeight: 600 }}>
                      {step.title}
                    </Typography>
                    <Typography variant="body2" color="secondary">
                      {step.detail}
                    </Typography>
                  </Box>
                ))}
              </Box>
              <Typography variant="caption" color="secondary" sx={{ display: "block", mt: 0.75 }}>
                {guidanceSnapshot.legendLine}
              </Typography>
            </>
          )}
        </Paper>
      </Box>

      <Box sx={{ position: "relative", flex: 1, minHeight: "360px", display: "flex" }}>
        <div
          className={classes.NetWrapper}
          ref={draggableBackground}
          onPointerDown={handleDragStart}
          onPointerUp={handleDragEnd}
          onPointerCancel={handleDragEnd}
          onPointerMove={handleDrag}
          onWheel={handleZoom}
        >
          <div
            style={{
              position: "relative",
              width: `${DW_NET_WIDTH}px`,
              height: `${DW_NET_HEIGHT}px`,
              zoom: zoomOptions[zoomIndex],
              cursor: "grab",
            }}
            id={"draggableBackgroundTarget"}
          >
            <canvas
              ref={canvas}
              width={DW_NET_WIDTH}
              height={DW_NET_HEIGHT}
              style={{ position: "absolute", zIndex: -1 }}
            ></canvas>
            {darkWebRoot && (
              <ServerStatusBox server={darkWebRoot} enableAuth={true} classes={classes} topologyRev={topologyRev} />
            )}
            {DarknetState.Network.slice(0, netDisplayDepth).map((row) =>
              row.map(
                (server) =>
                  !!server && (
                    <ServerStatusBox
                      server={server}
                      key={server.ip}
                      enableAuth={allowAuth(server)}
                      classes={classes}
                      topologyRev={topologyRev}
                    />
                  ),
              ),
            )}

            {labyrinth && netDisplayDepth > labDepth && (
              <ServerStatusBox
                server={labyrinth}
                enableAuth={allowAuth(labyrinth)}
                classes={classes}
                topologyRev={topologyRev}
              />
            )}
          </div>
        </div>
        <div className={classes.zoomContainer}>
          <Tooltip title={canZoomIn ? "Zoom in" : "Maximum zoom reached"}>
            <span>
              <Button
                aria-label="Zoom in"
                className={classes.button}
                disabled={!canZoomIn}
                onClick={() => changeZoom(false)}
              >
                <ZoomIn />
              </Button>
            </span>
          </Tooltip>
          <Typography variant="caption" color="secondary">
            {zoomPercent}%
          </Typography>
          <Tooltip title={canZoomOut ? "Zoom out" : "Minimum zoom reached"}>
            <span>
              <Button
                aria-label="Zoom out"
                className={classes.button}
                disabled={!canZoomOut}
                onClick={() => changeZoom()}
              >
                <ZoomOut />
              </Button>
            </span>
          </Tooltip>
          <Tooltip title={darkWebRoot ? "Center on darkweb" : "darkweb server unavailable"}>
            <span>
              <Button
                aria-label="Center on darkweb"
                className={classes.button}
                disabled={!darkWebRoot}
                onClick={centerOnDarkweb}
              >
                <MyLocation fontSize="small" />
              </Button>
            </span>
          </Tooltip>
        </div>
      </Box>

      <Box
        className={`${classes.inlineFlexBox}`}
        sx={{
          justifyContent: "flex-start",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "10px",
          flexShrink: 0,
          mt: 0.75,
        }}
      >
        <Typography component="div" display="flex" alignItems="center">
          <Typography display="flex" alignItems="center" paddingRight="1em">
            {searchLabel}
          </Typography>
          <AutoCompleteSearchBox
            placeholder="Search for server"
            maxSuggestions={6}
            suggestionList={getAutocompleteSuggestionList}
            ignoredTextRegex={/ /g}
            onSelection={(_, selection, options, searchValue) => {
              search(selection, options, searchValue);
            }}
            width={300}
          />
        </Typography>
        <DocumentationLink
          page="programming/darknet.md"
          style={{
            ...DWServerLogStyles,
            fontSize: "18px",
            padding: "2px 15px",
            backgroundColor: Settings.theme.well,
          }}
        >
          Darknet Docs
        </DocumentationLink>
        {searchNotice !== null && (
          <Typography variant="body2" sx={{ color: "warning.main" }}>
            {searchNotice}
          </Typography>
        )}
      </Box>
    </Container>
  );
}
