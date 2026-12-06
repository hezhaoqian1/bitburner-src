import React, { useState, useEffect, useLayoutEffect, useRef, useCallback } from "react";
import { Box, Button, Typography } from "@mui/material";
import { Theme } from "@mui/material/styles";
import { makeStyles } from "tss-react/mui";

import { Output, Link, RawOutput } from "../OutputTypes";
import { Terminal } from "../../Terminal";
import { TerminalInput } from "./TerminalInput";
import { TerminalEvents, TerminalClearEvents } from "../TerminalEvents";
import { BitFlumeModal } from "../../BitNode/ui/BitFlumeModal";
import { CodingContractModal } from "../../ui/React/CodingContractModal";

import { ANSIITypography } from "../../ui/React/ANSIITypography";
import { useRerender } from "../../ui/React/hooks";
import { TerminalActionTimer } from "./TerminalActionTimer";
import { ConnectLink } from "./ConnectLink";
import { TerminalPostResetRecoveryBanner } from "../../Milestones/ui/PostResetRecoveryBanner";
import { Player } from "@player";
import { Settings } from "../../Settings/Settings";

type TerminalItem = Output | Link | RawOutput;

const VIRTUALIZE_THRESHOLD = 250;
const OVERSCAN_COUNT = 40;
const MAX_SELECTION_PIN_ROWS = 2000;
const BOTTOM_PIN_TOLERANCE_PX = 32;
const DEFAULT_VIEWPORT_HEIGHT_PX = 600;
const DEFAULT_LINE_HEIGHT_PX = 24;

function findIndexById(items: TerminalItem[], targetId: number): number {
  let lo = 0;
  let hi = items.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const midId = items[mid].id;
    if (midId === targetId) return mid;
    if (midId < targetId) lo = mid + 1;
    else hi = mid - 1;
  }
  return -1;
}

function getRowIdForNode(node: Node | null, container: HTMLElement): number | null {
  if (!node || !container.contains(node)) return null;
  let curr: Node | null = node;
  while (curr && curr !== container) {
    if (curr instanceof Element) {
      const attr = curr.getAttribute("data-terminal-row-id");
      if (attr !== null) {
        const parsed = Number(attr);
        return Number.isFinite(parsed) ? parsed : null;
      }
    }
    curr = curr.parentNode;
  }
  return null;
}

function getEstimatedLineHeightPx(): number {
  const fontSize = Settings.styles.fontSize;
  const lineHeight = Settings.styles.lineHeight;
  const computed = fontSize * lineHeight;
  return Number.isFinite(computed) && computed > 4 ? computed : DEFAULT_LINE_HEIGHT_PX;
}

function countTextLines(text: string): number {
  let lines = 1;
  let idx = text.indexOf("\n");
  while (idx !== -1) {
    lines++;
    idx = text.indexOf("\n", idx + 1);
  }
  return lines;
}

function getEstimatedLines(item: TerminalItem, cache: Map<number, number>): number {
  const cached = cache.get(item.id);
  if (cached !== undefined) return cached;
  const lines = item instanceof Output ? countTextLines(item.text) : 1;
  cache.set(item.id, lines);
  return lines;
}

function getItemHeight(
  item: TerminalItem,
  measuredHeights: Map<number, number>,
  estimatedLines: Map<number, number>,
  lineHeightPx: number,
): number {
  const measured = measuredHeights.get(item.id);
  if (measured !== undefined) return measured;
  return getEstimatedLines(item, estimatedLines) * lineHeightPx;
}

interface TerminalRowProps {
  item: TerminalItem;
  preformattedClass: string;
}

const TerminalRow = React.memo(function TerminalRow({ item, preformattedClass }: TerminalRowProps): React.ReactElement {
  return (
    <li data-terminal-row-id={item.id}>
      {item instanceof Output && <ANSIITypography text={item.text} color={item.color} />}
      {item instanceof RawOutput && (
        <Typography component="div" classes={{ root: preformattedClass }} paragraph={false}>
          {item.raw}
        </Typography>
      )}
      {item instanceof Link && (
        <Typography component="div" classes={{ root: preformattedClass }}>
          {item.dashes}
          <ConnectLink path={item.path} text={item.text} />
        </Typography>
      )}
    </li>
  );
});

const useStyles = makeStyles()((theme: Theme) => ({
  container: {
    display: "flex",
    flexDirection: "column",
    height: "calc(100vh - 16px)",
    position: "relative",
  },
  entries: {
    padding: 0,
    overflowY: "auto",
    overflowX: "hidden",
    flex: "0 1 auto",
    margin: "auto 0 0",
    contain: "layout style",
  },
  preformatted: {
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
    margin: theme.spacing(0),
    width: "100%",
  },
}));

export function TerminalRoot(): React.ReactElement {
  const scrollHook = useRef<HTMLUListElement>(null);
  const rerender = useRerender();
  const [key, setKey] = useState(0);
  const [isScrolledUp, setIsScrolledUp] = useState(false);

  // Virtualization & scroll-anchoring refs (mutated imperatively to avoid extra React state loops)
  const measuredHeightsRef = useRef<Map<number, number>>(new Map());
  const estimatedLinesRef = useRef<Map<number, number>>(new Map());
  const isAtBottomRef = useRef(true);
  const forceScrollToBottomRef = useRef(true);
  const scrollTopRef = useRef(0);
  const viewportHeightRef = useRef(DEFAULT_VIEWPORT_HEIGHT_PX);
  const lastContainerWidthRef = useRef(0);
  const lastLineHeightRef = useRef<number | null>(null);
  const lastFontSizeRef = useRef<number | null>(null);
  const lastFontFamilyRef = useRef<string | null>(null);
  const prevFirstIdRef = useRef<number | null>(null);
  const pendingScrollDeltaRef = useRef(0);
  const scrollRafRef = useRef<number | null>(null);
  const selectionAnchorIdRef = useRef<number | null>(null);
  const isPointerDownRef = useRef(false);

  // Coalesce high-frequency TerminalEvents bursts into at most one React render per animation frame
  useEffect(() => {
    let rafId: number | null = null;
    const scheduleRender = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        rerender();
      });
    };
    const unsubscribe = TerminalEvents.subscribe(scheduleRender);
    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      unsubscribe();
    };
  }, [rerender]);

  useEffect(() => {
    let rafId: number | null = null;
    const scheduleClear = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        measuredHeightsRef.current.clear();
        estimatedLinesRef.current.clear();
        isAtBottomRef.current = true;
        forceScrollToBottomRef.current = true;
        scrollTopRef.current = 0;
        prevFirstIdRef.current = null;
        pendingScrollDeltaRef.current = 0;
        selectionAnchorIdRef.current = null;
        setIsScrolledUp(false);
        setKey((k) => k + 1);
      });
    };
    const unsubscribe = TerminalClearEvents.subscribe(scheduleClear);
    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      unsubscribe();
    };
  }, []);

  // Observe container resize to keep viewport height accurate and invalidate wrapped-line heights on width change
  useEffect(() => {
    const el = scrollHook.current;
    if (!el) return;
    if (el.clientHeight > 0) {
      viewportHeightRef.current = el.clientHeight;
    }
    if (el.clientWidth > 0) {
      lastContainerWidthRef.current = el.clientWidth;
    }
    if (typeof ResizeObserver === "undefined") return;

    let rafId: number | null = null;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const newWidth = entry.contentRect.width;
      const newHeight = entry.contentRect.height;
      let changed = false;
      if (newWidth > 0 && Math.abs(newWidth - lastContainerWidthRef.current) > 1) {
        lastContainerWidthRef.current = newWidth;
        measuredHeightsRef.current.clear();
        changed = true;
      }
      if (newHeight > 0 && Math.abs(newHeight - viewportHeightRef.current) > 1) {
        viewportHeightRef.current = newHeight;
        changed = true;
      }
      if (changed && rafId === null) {
        rafId = window.requestAnimationFrame(() => {
          rafId = null;
          rerender();
        });
      }
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [key, rerender]);

  // Cleanup any pending scroll animation frame on unmount
  useEffect(() => {
    return () => {
      if (scrollRafRef.current !== null) {
        window.cancelAnimationFrame(scrollRafRef.current);
        scrollRafRef.current = null;
      }
    };
  }, []);

  // Track active text selection anchor inside #terminal so dragging/extending selection
  // offscreen never unmounts the anchor row and breaks browser Selection/copy-paste.
  useEffect(() => {
    const handleSelectionChange = () => {
      const el = scrollHook.current;
      const sel = window.getSelection();
      if (!el || !sel || sel.rangeCount === 0 || (!isPointerDownRef.current && sel.isCollapsed)) {
        selectionAnchorIdRef.current = null;
        return;
      }
      const anchorId = getRowIdForNode(sel.anchorNode, el);
      if (anchorId !== null) {
        selectionAnchorIdRef.current = anchorId;
      } else if (sel.isCollapsed) {
        selectionAnchorIdRef.current = null;
      } else {
        selectionAnchorIdRef.current = getRowIdForNode(sel.focusNode, el);
      }
    };
    const handleMouseUp = () => {
      if (!isPointerDownRef.current) return;
      isPointerDownRef.current = false;
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) {
        selectionAnchorIdRef.current = null;
      }
    };
    document.addEventListener("selectionchange", handleSelectionChange);
    window.addEventListener("mouseup", handleMouseUp);
    return () => {
      document.removeEventListener("selectionchange", handleSelectionChange);
      window.removeEventListener("mouseup", handleMouseUp);
    };
  }, []);

  const handleMouseDown = useCallback((event: React.MouseEvent<HTMLUListElement>) => {
    if (event.button !== 0) return;
    const el = scrollHook.current;
    if (!el) return;
    isPointerDownRef.current = true;
    selectionAnchorIdRef.current = getRowIdForNode(event.target as Node | null, el);
  }, []);

  const handleScroll = useCallback(() => {
    const el = scrollHook.current;
    if (!el) return;
    const prevScrollTop = scrollTopRef.current;
    const nextScrollTop = el.scrollTop;
    const distFromBottom = el.scrollHeight - nextScrollTop - el.clientHeight;
    const nextIsAtBottom = distFromBottom <= BOTTOM_PIN_TOLERANCE_PX;
    const wasAtBottom = isAtBottomRef.current;
    scrollTopRef.current = nextScrollTop;
    isAtBottomRef.current = nextIsAtBottom;
    if (wasAtBottom !== nextIsAtBottom) {
      setIsScrolledUp(!nextIsAtBottom);
    }
    // Skip redundant re-render when programmatic scroll anchoring leaves scroll position unchanged
    if (
      (wasAtBottom && nextIsAtBottom) ||
      (wasAtBottom === nextIsAtBottom && Math.abs(nextScrollTop - prevScrollTop) < 0.5)
    ) {
      return;
    }
    if (Terminal.outputHistory.length > VIRTUALIZE_THRESHOLD && scrollRafRef.current === null) {
      scrollRafRef.current = window.requestAnimationFrame(() => {
        scrollRafRef.current = null;
        rerender();
      });
    }
  }, [rerender]);

  const handleCommandSubmit = useCallback(() => {
    isAtBottomRef.current = true;
    forceScrollToBottomRef.current = true;
    setIsScrolledUp(false);
  }, []);

  const handleJumpToBottom = useCallback(() => {
    const el = scrollHook.current;
    isAtBottomRef.current = true;
    forceScrollToBottomRef.current = true;
    setIsScrolledUp(false);
    if (el) {
      el.scrollTop = el.scrollHeight;
      scrollTopRef.current = el.scrollTop;
    }
    rerender();
  }, [rerender]);

  const items = Terminal.outputHistory;
  const totalItems = items.length;
  const lineHeightPx = getEstimatedLineHeightPx();
  const measuredHeights = measuredHeightsRef.current;
  const estimatedLines = estimatedLinesRef.current;
  const currentFontSize = Settings.styles.fontSize;
  const currentFontFamily = Settings.styles.fontFamily;
  if (lastLineHeightRef.current === null) {
    lastLineHeightRef.current = lineHeightPx;
    lastFontSizeRef.current = currentFontSize;
    lastFontFamilyRef.current = currentFontFamily;
  } else if (
    Math.abs(lineHeightPx - lastLineHeightRef.current) > 0.01 ||
    !Object.is(currentFontSize, lastFontSizeRef.current) ||
    currentFontFamily !== lastFontFamilyRef.current
  ) {
    measuredHeights.clear();
    lastLineHeightRef.current = lineHeightPx;
    lastFontSizeRef.current = currentFontSize;
    lastFontFamilyRef.current = currentFontFamily;
  }

  // Adjust scroll anchor if old items were evicted from the front while user is reading older history,
  // and amortize-prune evicted IDs from the height caches.
  if (totalItems > 0) {
    const firstId = items[0].id;
    const prevFirstId = prevFirstIdRef.current;
    if (prevFirstId !== null && firstId > prevFirstId) {
      if (!isAtBottomRef.current && totalItems > VIRTUALIZE_THRESHOLD) {
        let evictedHeight = 0;
        const evictedRange = firstId - prevFirstId;
        if (evictedRange < estimatedLines.size) {
          for (let id = prevFirstId; id < firstId; ++id) {
            const lines = estimatedLines.get(id);
            if (lines !== undefined) {
              evictedHeight += measuredHeights.get(id) ?? lines * lineHeightPx;
            }
          }
        } else {
          for (const [id, lines] of estimatedLines) {
            if (id >= prevFirstId && id < firstId) {
              evictedHeight += measuredHeights.get(id) ?? lines * lineHeightPx;
            }
          }
        }
        if (evictedHeight > 0) {
          scrollTopRef.current = Math.max(0, scrollTopRef.current - evictedHeight);
          pendingScrollDeltaRef.current -= evictedHeight;
        }
      }
      if (measuredHeights.size > totalItems + 256) {
        for (const id of measuredHeights.keys()) {
          if (id < firstId) measuredHeights.delete(id);
        }
      }
      if (estimatedLines.size > totalItems + 256) {
        for (const id of estimatedLines.keys()) {
          if (id < firstId) estimatedLines.delete(id);
        }
      }
    }
    prevFirstIdRef.current = firstId;
  } else {
    prevFirstIdRef.current = null;
  }

  const isVirtualized = totalItems > VIRTUALIZE_THRESHOLD;
  let startIndex = 0;
  let endIndex = totalItems;
  let topSpacerPx = 0;
  let bottomSpacerPx = 0;

  if (isVirtualized) {
    const viewportHeight = viewportHeightRef.current > 0 ? viewportHeightRef.current : DEFAULT_VIEWPORT_HEIGHT_PX;
    if (isAtBottomRef.current || forceScrollToBottomRef.current) {
      // Bottom-anchored fast path: walk backward to fill viewport + overscan, bottomSpacerPx === 0.
      endIndex = totalItems;
      let visibleHeight = 0;
      let firstVisible = totalItems - 1;
      for (let i = totalItems - 1; i >= 0; --i) {
        visibleHeight += getItemHeight(items[i], measuredHeights, estimatedLines, lineHeightPx);
        firstVisible = i;
        if (visibleHeight >= viewportHeight) {
          break;
        }
      }
      startIndex = Math.max(0, firstVisible - OVERSCAN_COUNT);
    } else {
      const targetTop = scrollTopRef.current;
      const targetBottom = targetTop + viewportHeight;
      let y = 0;
      let firstVisible = -1;
      let lastVisible = totalItems;
      for (let i = 0; i < totalItems; ++i) {
        const h = getItemHeight(items[i], measuredHeights, estimatedLines, lineHeightPx);
        if (firstVisible === -1 && y + h > targetTop) {
          firstVisible = i;
        }
        y += h;
        if (firstVisible !== -1 && y >= targetBottom) {
          lastVisible = i + 1;
          break;
        }
      }
      if (firstVisible === -1) {
        firstVisible = Math.max(0, totalItems - 1);
      }
      startIndex = Math.max(0, firstVisible - OVERSCAN_COUNT);
      endIndex = Math.min(totalItems, Math.max(firstVisible + 1, lastVisible) + OVERSCAN_COUNT);
    }

    // Keep the selection anchor row mounted while user drags/extends selection across screens
    if (selectionAnchorIdRef.current !== null) {
      const anchorIdx = findIndexById(items, selectionAnchorIdRef.current);
      if (anchorIdx === -1) {
        selectionAnchorIdRef.current = null;
      } else if (anchorIdx < startIndex) {
        if (endIndex - anchorIdx <= MAX_SELECTION_PIN_ROWS) {
          startIndex = anchorIdx;
        }
      } else if (anchorIdx >= endIndex) {
        if (anchorIdx + 1 - startIndex <= MAX_SELECTION_PIN_ROWS) {
          endIndex = anchorIdx + 1;
        }
      }
    }

    for (let i = 0; i < startIndex; ++i) {
      topSpacerPx += getItemHeight(items[i], measuredHeights, estimatedLines, lineHeightPx);
    }
    for (let i = endIndex; i < totalItems; ++i) {
      bottomSpacerPx += getItemHeight(items[i], measuredHeights, estimatedLines, lineHeightPx);
    }
  }

  // Synchronously measure rendered rows and apply pixel-locked scroll anchoring before paint
  const layoutRerenderCountRef = useRef(0);
  useLayoutEffect(() => {
    const el = scrollHook.current;
    if (!el) return;
    let needsViewportRerender = false;
    if (el.clientHeight > 0 && Math.abs(el.clientHeight - viewportHeightRef.current) > 1) {
      viewportHeightRef.current = el.clientHeight;
      if (isVirtualized) {
        needsViewportRerender = true;
      }
    }

    let aboveViewportDelta = 0;
    if (isVirtualized) {
      let elTop: number | null = null;
      const children = el.children;
      for (let i = 0; i < children.length; ++i) {
        const child = children[i];
        const idAttr = child.getAttribute("data-terminal-row-id");
        if (idAttr === null) continue;
        const id = Number(idAttr);
        if (measuredHeights.has(id)) continue;
        const rect = child.getBoundingClientRect();
        if (rect.height <= 0) continue;
        const prevH = (estimatedLines.get(id) ?? 1) * lineHeightPx;
        measuredHeights.set(id, rect.height);
        const delta = rect.height - prevH;
        if (!isAtBottomRef.current && Math.abs(delta) > 0.5) {
          if (elTop === null) {
            elTop = el.getBoundingClientRect().top;
          }
          if (rect.bottom <= elTop + 1) {
            aboveViewportDelta += delta;
          }
        }
      }
    }

    if (forceScrollToBottomRef.current || isAtBottomRef.current) {
      forceScrollToBottomRef.current = false;
      isAtBottomRef.current = true;
      pendingScrollDeltaRef.current = 0;
      const maxScrollTop = Math.max(0, el.scrollHeight - el.clientHeight);
      if (el.scrollTop < maxScrollTop - 0.5) {
        el.scrollTop = el.scrollHeight;
      }
      scrollTopRef.current = el.scrollTop;
    } else {
      const totalDelta = pendingScrollDeltaRef.current + aboveViewportDelta;
      pendingScrollDeltaRef.current = 0;
      if (totalDelta !== 0) {
        el.scrollTop = Math.max(0, el.scrollTop + totalDelta);
        scrollTopRef.current = el.scrollTop;
      }
    }

    if (needsViewportRerender) {
      if (layoutRerenderCountRef.current < 2) {
        layoutRerenderCountRef.current += 1;
        rerender();
      } else if (scrollRafRef.current === null) {
        scrollRafRef.current = window.requestAnimationFrame(() => {
          scrollRafRef.current = null;
          layoutRerenderCountRef.current = 0;
          rerender();
        });
      }
    } else {
      layoutRerenderCountRef.current = 0;
    }
  });

  const { classes } = useStyles();
  const visibleItems = isVirtualized ? items.slice(startIndex, endIndex) : items;
  const actionActive = Terminal.action !== null;

  return (
    <div className={classes.container}>
      <TerminalPostResetRecoveryBanner />
      <ul
        key={key}
        id="terminal"
        className={classes.entries}
        ref={scrollHook}
        onScroll={handleScroll}
        onMouseDown={handleMouseDown}
      >
        {isVirtualized && topSpacerPx > 0 && (
          <li
            key="__virtual_top__"
            aria-hidden="true"
            style={{ height: `${topSpacerPx}px`, listStyle: "none", padding: 0, margin: 0, pointerEvents: "none" }}
          />
        )}
        {visibleItems.map((item) => (
          <TerminalRow key={item.id} item={item} preformattedClass={classes.preformatted} />
        ))}
        {isVirtualized && bottomSpacerPx > 0 && (
          <li
            key="__virtual_bottom__"
            aria-hidden="true"
            style={{ height: `${bottomSpacerPx}px`, listStyle: "none", padding: 0, margin: 0, pointerEvents: "none" }}
          />
        )}

        {actionActive && (
          <li key="__terminal_action__">
            <TerminalActionTimer />{" "}
          </li>
        )}
      </ul>
      {isScrolledUp && (
        <Box sx={{ position: "relative", height: 0, pointerEvents: "none" }}>
          <Button
            size="small"
            onClick={handleJumpToBottom}
            sx={{ position: "absolute", right: 24, bottom: 8, zIndex: 10, pointerEvents: "auto" }}
          >
            Jump to bottom
          </Button>
        </Box>
      )}
      <TerminalInput
        hostname={Player.getCurrentServer().hostname}
        cwd={Terminal.cwd()}
        actionActive={actionActive}
        onCommandSubmit={handleCommandSubmit}
      />
      <BitFlumeModal />
      <CodingContractModal />
    </div>
  );
}
