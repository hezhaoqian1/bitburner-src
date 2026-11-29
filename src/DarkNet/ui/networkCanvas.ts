import { DarknetState } from "../models/DarknetStateStore";
import {
  DW_SERVER_GAP_LEFT,
  DW_SERVER_GAP_TOP,
  DW_SERVER_HEIGHT,
  DW_SERVER_WIDTH,
  MAP_BORDER_WIDTH,
} from "./dnetStyles";
import { SpecialServers } from "../../Server/data/SpecialServers";
import { getNetDepth, isLabyrinthServer } from "../utils/darknetLabyrinthMeta";
import { NET_WIDTH } from "../Enums";
import type { DarknetServer } from "../../Server/DarknetServer";
import { isDarknetFlagEnabled } from "../DarknetFeatureFlags";
import { getDarknetRelayOverlayState, getDarknetSignalRelayBackboneHosts } from "../utils/darknetNetworkUtils";
import { classifyDarknetRelayOverlayEdge, isDarknetSignalRelayEdge } from "../utils/darknetPathfinding";
import { getDarknetServer, hasAdminDarknetNeighbor } from "../utils/darknetServerUtils";

export const drawOnCanvas = (canvas: HTMLCanvasElement, netDisplayDepth: number, labDepth: number) => {
  const ctx = canvas?.getContext("2d");
  if (!ctx || !canvas) {
    console.error("Could not get canvas context");
    return;
  }
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const overlayEnabled = isDarknetFlagEnabled("darknetRelayTopologyOverlay");
  const overlayState = overlayEnabled ? getDarknetRelayOverlayState() : null;
  const relayBackboneHosts =
    !overlayEnabled && isDarknetFlagEnabled("darknetSignalRelay") ? getDarknetSignalRelayBackboneHosts() : null;

  for (const row of DarknetState.Network) {
    for (const server of row) {
      if (
        !server ||
        // Servers in DarknetState.Network are not labyrinth servers, so it's fine to check server.depth.
        server.depth >= netDisplayDepth ||
        (!server.hasAdminRights && !hasAdminDarknetNeighbor(server))
      ) {
        continue;
      }

      // Draw a line between each server and its connected servers
      for (const connectedServerName of server.serversOnNetwork) {
        const connectedServer = getDarknetServer(connectedServerName);
        if (!connectedServer) {
          continue;
        }
        // With labyrinth servers, server.depth is always -1, so we need to check labDepth.
        const connectedServerDepth = isLabyrinthServer(connectedServer.hostname) ? labDepth : connectedServer.depth;
        if (
          connectedServerDepth >= netDisplayDepth ||
          (!connectedServer.hasAdminRights && !hasAdminDarknetNeighbor(connectedServer))
        ) {
          continue;
        }
        // Deduplicate symmetric undirected edges between visible grid servers without dropping one-way/special edges.
        const isVisibleGridPeer =
          connectedServer.hostname !== SpecialServers.DarkWeb &&
          !isLabyrinthServer(connectedServer.hostname) &&
          connectedServer.depth >= 0 &&
          connectedServer.leftOffset >= 0 &&
          DarknetState.Network[connectedServer.depth]?.[connectedServer.leftOffset] === connectedServer;
        if (
          isVisibleGridPeer &&
          server.hostname > connectedServer.hostname &&
          (connectedServer.serversOnNetwork.includes(server.hostname) ||
            connectedServer.serversOnNetwork.includes(server.ip))
        ) {
          continue;
        }
        ctx.beginPath();
        const connectedColor = "green";
        const disconnectedColor = "grey";
        if (overlayState !== null) {
          const edgeKind = classifyDarknetRelayOverlayEdge(server.hostname, connectedServer.hostname, overlayState);
          if (edgeKind === "criticalBridge") {
            ctx.setLineDash?.([]);
            ctx.lineWidth = 3.5;
            ctx.strokeStyle = "#ff5252";
          } else if (edgeKind === "backbone") {
            ctx.setLineDash?.([]);
            ctx.lineWidth = 3;
            ctx.strokeStyle = "gold";
          } else if (edgeKind === "coverage") {
            ctx.setLineDash?.([6, 4]);
            ctx.lineWidth = 2;
            ctx.strokeStyle = "#00e5ff";
          } else {
            ctx.setLineDash?.([]);
            ctx.lineWidth = 1;
            ctx.strokeStyle =
              server.hasAdminRights || connectedServer.hasAdminRights ? connectedColor : disconnectedColor;
          }
        } else if (relayBackboneHosts !== null) {
          const isRelayEdge = isDarknetSignalRelayEdge(server.hostname, connectedServer.hostname, relayBackboneHosts);
          ctx.lineWidth = isRelayEdge ? 3 : 1;
          ctx.strokeStyle = isRelayEdge
            ? "gold"
            : server.hasAdminRights || connectedServer.hasAdminRights
            ? connectedColor
            : disconnectedColor;
        } else {
          ctx.strokeStyle =
            server.hasAdminRights || connectedServer.hasAdminRights ? connectedColor : disconnectedColor;
        }
        const startPosition = getPixelPosition(server, true);
        const endPosition = getPixelPosition(connectedServer, true);
        ctx.moveTo(startPosition.left, startPosition.top);
        ctx.lineTo(endPosition.left, endPosition.top);
        ctx.stroke();
      }
    }
  }

  if (overlayState !== null || relayBackboneHosts !== null) {
    ctx.lineWidth = 1;
    ctx.setLineDash?.([]);
  }
};

export const getPixelPosition = (server: DarknetServer, centered = false) => {
  return getPixelPositionFromCoords(server.hostname, server.leftOffset, server.depth, centered);
};

export const getPixelPositionFromCoords = (hostname: string, x: number, y: number, centered = false) => {
  if (hostname === SpecialServers.DarkWeb) {
    x = (NET_WIDTH - 1) * 0.5;
    y = -1;
  } else if (isLabyrinthServer(hostname)) {
    x = (NET_WIDTH - 1) * 0.5;
    y = getNetDepth() + 0.5;
  }
  const centeredOffsetHorizontal = centered ? DW_SERVER_WIDTH / 2 : 0;
  const centeredOffsetVertical = centered ? DW_SERVER_HEIGHT / 2 : 0;

  const widthOfServers = (DW_SERVER_GAP_LEFT + DW_SERVER_WIDTH) * x;
  const staggeredHorizontalOffset = y >= 0 && y < getNetDepth() && y % 2 ? DW_SERVER_WIDTH / 2 : 0;
  const heightOfServers = (DW_SERVER_GAP_TOP + DW_SERVER_HEIGHT) * y;

  return {
    top: heightOfServers + MAP_BORDER_WIDTH + centeredOffsetVertical,
    left: widthOfServers + MAP_BORDER_WIDTH + centeredOffsetHorizontal + staggeredHorizontalOffset,
  };
};
