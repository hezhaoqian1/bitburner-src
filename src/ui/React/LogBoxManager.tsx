import React, { useEffect, useRef, useCallback, useMemo, useState } from "react";
import { EventEmitter } from "../../utils/EventEmitter";
import { RunningScript } from "../../Script/RunningScript";
import { killWorkerScriptByPid } from "../../Netscript/killWorkerScript";

import Typography from "@mui/material/Typography";
import Box from "@mui/material/Box";
import Paper from "@mui/material/Paper";
import Tooltip from "@mui/material/Tooltip";

import Draggable, { DraggableEvent } from "react-draggable";
import { ResizableBox, ResizeCallbackData } from "react-resizable";
import IconButton from "@mui/material/IconButton";
import ArrowForwardIosIcon from "@mui/icons-material/ArrowForwardIos";
import CloseIcon from "@mui/icons-material/Close";
import CheckIcon from "@mui/icons-material/Check";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import DeleteSweepIcon from "@mui/icons-material/DeleteSweep";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import StopCircleIcon from "@mui/icons-material/StopCircle";
import PlayCircleIcon from "@mui/icons-material/PlayCircle";
import { workerScripts } from "../../Netscript/WorkerScripts";
import { startWorkerScript } from "../../NetscriptWorker";
import { GetServer } from "../../Server/AllServers";
import { findRunningScriptByPid } from "../../Script/ScriptHelpers";
import { debounce } from "lodash";
import { Settings } from "../../Settings/Settings";
import { ANSIITypography } from "./ANSIITypography";
import { useRerender } from "./hooks";
import { dialogBoxCreate } from "./DialogBox";
import { makeStyles } from "tss-react/mui";
import { logBoxBaseZIndex } from "./Constants";
import { clampNumber } from "../../utils/helpers/clampNumber";
import { roundToTwo } from "../../utils/helpers/roundToTwo";
import { formatRam, formatThreads } from "../formatNumber";
import { helpers } from "../../Netscript/NetscriptHelpers";

let layerCounter = 0;
let spawnCounter = 0;
let topLogBoxEl: HTMLDivElement | null = null;
const activeLogBoxContainers = new Set<HTMLDivElement>();
const MAX_LAYER_COUNTER = 900;
const MAX_LOGBOX_Z_INDEX = logBoxBaseZIndex + 999;

function resetCountersIfEmpty(): void {
  if (logs.length === 0) {
    spawnCounter = 0;
    layerCounter = 0;
    topLogBoxEl = null;
  }
}

function compactLayers(): void {
  const sorted = Array.from(activeLogBoxContainers).sort((a, b) => {
    const za = Number.parseInt(a.style.zIndex, 10) || logBoxBaseZIndex;
    const zb = Number.parseInt(b.style.zIndex, 10) || logBoxBaseZIndex;
    return za - zb;
  });
  sorted.forEach((el, idx) => {
    el.style.zIndex = String(Math.min(MAX_LOGBOX_Z_INDEX, logBoxBaseZIndex + idx));
  });
  layerCounter = sorted.length;
  topLogBoxEl = sorted.length > 0 ? sorted[sorted.length - 1] : null;
}

export const LogBoxEvents = new EventEmitter<[RunningScript]>();
export const LogBoxCloserEvents = new EventEmitter<[number]>();
export const LogBoxClearEvents = new EventEmitter<[]>();

// Min width/height of a log window
const minWindowSize: [number, number] = [150, 33];
const DEFAULT_LOGBOX_WIDTH = 500;
const DEFAULT_LOGBOX_HEIGHT = 500;
const CASCADE_CYCLE = 6;
const CASCADE_STEP_PX = 28;

/** Computes staggered default spawn coordinates clamped to the current viewport. */
export function computeDefaultLogBoxPosition(
  spawnIndex: number,
  viewportWidth = window.innerWidth,
  viewportHeight = window.innerHeight,
): { x: number; y: number } {
  const safeW = Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 1024;
  const safeH = Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : 768;
  const safeIdx = Number.isFinite(spawnIndex) && spawnIndex >= 0 ? Math.floor(spawnIndex) : 0;
  const step = safeIdx % CASCADE_CYCLE;
  const baseX = safeW * 0.4;
  const baseY = safeH * 0.3;
  const maxX = Math.max(0, safeW - DEFAULT_LOGBOX_WIDTH);
  const maxY = Math.max(0, safeH - DEFAULT_LOGBOX_HEIGHT);
  return {
    x: clampNumber(baseX + step * CASCADE_STEP_PX, 0, maxX),
    y: clampNumber(baseY + step * CASCADE_STEP_PX, 0, maxY),
  };
}

// Dynamic properties (size, position) bound to a specific rendered instance of a LogBox
export class LogBoxProperties {
  x: number;
  y: number;
  width = DEFAULT_LOGBOX_WIDTH;
  height = DEFAULT_LOGBOX_HEIGHT;
  fontSize: number | undefined = undefined;
  minimized = false;

  rerender: () => void;
  rootRef: React.RefObject<Draggable>;
  private pendingRafId: number | null = null;

  constructor(rerender: () => void, rootRef: React.RefObject<Draggable>, spawnIndex = 0) {
    const pos = computeDefaultLogBoxPosition(spawnIndex);
    this.x = pos.x;
    this.y = pos.y;
    this.rerender = rerender;
    this.rootRef = rootRef;
  }

  scheduleRender(): void {
    if (this.pendingRafId !== null) return;
    this.pendingRafId = window.requestAnimationFrame(() => {
      this.pendingRafId = null;
      this.rerender();
    });
  }

  cancelScheduledRender(): void {
    if (this.pendingRafId !== null) {
      window.cancelAnimationFrame(this.pendingRafId);
      this.pendingRafId = null;
    }
  }

  updateDOM(): void {
    if (!this.rootRef.current) return;
    const state = this.rootRef.current.state as { x: number; y: number };
    state.x = this.x;
    state.y = this.y;
  }

  setPosition(x: number, y: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    this.x = x;
    this.y = y;
    this.updateDOM();
    this.rerender();
  }

  setSize(width: number, height: number): void {
    if (!Number.isFinite(width) || !Number.isFinite(height)) return;
    this.width = clampNumber(width, minWindowSize[0]);
    this.height = clampNumber(height, minWindowSize[1]);
    this.rerender();
  }

  setFontSize(size?: number): void {
    if (size !== undefined && (!Number.isFinite(size) || size <= 0)) return;
    this.fontSize = size;
    this.rerender();
  }

  setMinimized(minimized: boolean): void {
    this.minimized = minimized;
    this.rerender();
  }

  isVisible(): boolean {
    return this.rootRef.current !== null;
  }
}

interface Log {
  id: number; // The PID of the script *when the window was first opened*
  script: RunningScript;
  spawnIndex: number;
}

let logs: Log[] = [];

export function LogBoxManager({ hidden }: { hidden: boolean }): React.ReactElement {
  const rerender = useRerender();

  //Close tail windows by their pid.
  const closePid = useCallback(
    (pid: number) => {
      logs = logs.filter((log) => log.script.pid !== pid);
      resetCountersIfEmpty();
      rerender();
    },
    [rerender],
  );

  useEffect(
    () =>
      LogBoxEvents.subscribe((script: RunningScript) => {
        if (logs.some((l) => l.script.pid === script.pid)) return;
        resetCountersIfEmpty();
        logs.push({
          id: script.pid,
          script,
          spawnIndex: spawnCounter++,
        });
        rerender();
      }),
    [rerender],
  );

  //Event used by ns.closeTail to close tail windows
  useEffect(
    () =>
      LogBoxCloserEvents.subscribe((pid: number) => {
        closePid(pid);
      }),
    [closePid],
  );

  useEffect(
    () =>
      LogBoxClearEvents.subscribe(() => {
        logs = [];
        resetCountersIfEmpty();
        rerender();
      }),
    [rerender],
  );

  //Close tail windows by their id
  function close(id: number): void {
    logs = logs.filter((l) => l.id !== id);
    resetCountersIfEmpty();
    rerender();
  }

  return (
    <>
      {logs.map((log) => (
        <LogWindow
          hidden={hidden}
          key={log.id}
          script={log.script}
          spawnIndex={log.spawnIndex}
          onClose={() => close(log.id)}
        />
      ))}
    </>
  );
}

interface LogWindowProps {
  script: RunningScript;
  spawnIndex: number;
  onClose: () => void;
  hidden: boolean;
}

const useStyles = makeStyles<{ borderColor: string }>()((_theme, { borderColor }) => ({
  logs: {
    overflowY: "auto",
    overflowX: "hidden",
    scrollbarWidth: "auto",
    flexDirection: "column-reverse",
    whiteSpace: "pre-wrap",
    wordWrap: "break-word",
    borderWidth: "0 1px 1px 1px",
  },
  titleButton: {
    borderWidth: "0 0 0 1px",
    borderColor,
    borderStyle: "solid",
    borderRadius: "0",
    padding: "0",
    height: "100%",
  },
}));

function isOnScreen(node: HTMLDivElement): boolean {
  const bounds = node.getBoundingClientRect();

  return !(bounds.right < 0 || bounds.bottom < 0 || bounds.left > innerWidth || bounds.top > innerHeight);
}

function LogWindow({ hidden, script, spawnIndex, onClose }: LogWindowProps): React.ReactElement {
  const draggableRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<Draggable>(null);
  const { classes } = useStyles({ borderColor: Settings.theme.welllight });
  const container = useRef<HTMLDivElement>(null);
  const textArea = useRef<HTMLDivElement>(null);
  const rerender = useRerender();
  const [copiedLogs, setCopiedLogs] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isMountedRef = useRef(true);
  const propsRef = useRef<LogBoxProperties | null>(null);
  if (propsRef.current === null) {
    propsRef.current = new LogBoxProperties(rerender, rootRef, spawnIndex);
  }
  const tailProps = propsRef.current;
  script.tailProps = tailProps;

  const isAlive = workerScripts.has(script.pid);
  const lastAliveRef = useRef(isAlive);
  lastAliveRef.current = isAlive;
  script.logUpd = false;

  const tailFontSize = tailProps.fontSize ?? Settings.styles.tailFontSize;
  const ansiStyles = useMemo(() => ({ fontSize: tailFontSize }), [tailFontSize]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    script.tailProps = tailProps;
    return () => {
      tailProps.cancelScheduledRender();
      if (script.tailProps === tailProps) {
        script.tailProps = null;
      }
    };
  }, [script, tailProps]);

  const rawPollInterval = Settings.TailRenderInterval;
  const pollInterval =
    Number.isFinite(rawPollInterval) && rawPollInterval > 0 ? Math.min(2_147_483_647, rawPollInterval) : 1000;
  const wasAliveRef = useRef(isAlive);
  useEffect(() => {
    if (!isAlive) {
      // Flush one coalesced frame after alive->dead transitions (or pending log updates) so
      // post-kill microtask logs ("main() terminated." / finally errors) are never dropped.
      if (wasAliveRef.current || script.logUpd) {
        wasAliveRef.current = false;
        tailProps.scheduleRender();
      }
      return;
    }
    wasAliveRef.current = true;
    const intervalId = window.setInterval(() => {
      const currentlyAlive = workerScripts.has(script.pid);
      if (script.logUpd || currentlyAlive !== lastAliveRef.current) {
        rerender();
      }
    }, pollInterval);
    return () => {
      window.clearInterval(intervalId);
    };
  }, [isAlive, pollInterval, rerender, script, tailProps]);

  const textAreaKeyDown = (e: React.KeyboardEvent) => {
    if (e.ctrlKey && e.key === "a") {
      if (!textArea.current) return; //Should never happen
      const r = new Range();
      r.setStartBefore(textArea.current);
      r.setEndAfter(textArea.current);
      document.getSelection()?.removeAllRanges();
      document.getSelection()?.addRange(r);
      e.preventDefault();
      e.stopPropagation();
    }
  };

  const onResize = (_: React.SyntheticEvent, { size }: ResizeCallbackData) => {
    tailProps.setSize(size.width, size.height);
  };

  const updateLayer = useCallback(() => {
    const c = container.current;
    if (c === null) return;
    activeLogBoxContainers.add(c);
    const currentZ = Number.parseInt(c.style.zIndex, 10);
    if (topLogBoxEl === c && Number.isFinite(currentZ) && currentZ >= logBoxBaseZIndex) {
      return;
    }
    if (layerCounter >= MAX_LAYER_COUNTER) {
      compactLayers();
    }
    c.style.zIndex = String(Math.min(MAX_LOGBOX_Z_INDEX, logBoxBaseZIndex + layerCounter));
    layerCounter++;
    topLogBoxEl = c;
  }, []);

  useEffect(() => {
    const c = container.current;
    if (c) {
      activeLogBoxContainers.add(c);
    }
    tailProps.updateDOM();
    updateLayer();
    // Flush Draggable DOM position after tailProps.updateDOM() on mount.
    rerender();
    return () => {
      if (c) {
        activeLogBoxContainers.delete(c);
        if (topLogBoxEl === c) {
          topLogBoxEl = null;
        }
      }
      if (activeLogBoxContainers.size === 0) {
        layerCounter = 0;
      }
    };
  }, [rerender, tailProps, updateLayer]);

  function kill(): void {
    killWorkerScriptByPid(script.pid);
    rerender();
  }

  function run(): void {
    const server = GetServer(script.server);
    if (server === null) return;
    const s = findRunningScriptByPid(script.pid);
    if (s === null) {
      if (!server.hasAdminRights) {
        return dialogBoxCreate(`Could not launch script. You do not have admin rights on ${server.hostname}.`);
      }
      const baseScript = server.scripts.get(script.filename);
      if (!baseScript) {
        return dialogBoxCreate(
          `Could not launch script. The script ${script.filename} no longer exists on the server ${server.hostname}.`,
        );
      }
      const ramUsage = baseScript.getRamUsage(server.scripts);
      if (!ramUsage) {
        return dialogBoxCreate(`Could not calculate ram usage for ${script.filename} on ${server.hostname}.`);
      }
      if (!Number.isInteger(script.threads) || script.threads < 1) {
        return dialogBoxCreate(`Could not launch script ${script.filename} with invalid thread count.`);
      }
      const totalRamNeeded = roundToTwo(ramUsage * script.threads);
      const ramAvailable = server.maxRam - server.ramUsed;
      if (!Number.isFinite(totalRamNeeded) || totalRamNeeded < 0 || totalRamNeeded > ramAvailable + 0.001) {
        return dialogBoxCreate(
          `Not enough RAM on ${server.hostname} to rerun ${script.filename} (${script.threads} thread${
            script.threads === 1 ? "" : "s"
          }): needs ${formatRam(totalRamNeeded)}, only ${formatRam(Math.max(0, ramAvailable))} free.`,
        );
      }
      // Snapshot stats before attempting launch so any failed start never wipes historical tail metrics
      const prevRamUsage = script.ramUsage;
      const prevDataMap = script.dataMap;
      const prevOnlineExpGained = script.onlineExpGained;
      const prevOnlineMoneyMade = script.onlineMoneyMade;
      const prevOnlineRunningTime = script.onlineRunningTime;

      // Reset some things, because we're reusing the RunningScript instance
      script.ramUsage = ramUsage;
      script.dataMap = new Map();
      script.onlineExpGained = 0;
      script.onlineMoneyMade = 0;
      script.onlineRunningTime = 0.01;

      const startedPid = startWorkerScript(script, server);
      if (startedPid === 0) {
        script.ramUsage = prevRamUsage;
        script.dataMap = prevDataMap;
        script.onlineExpGained = prevOnlineExpGained;
        script.onlineMoneyMade = prevOnlineMoneyMade;
        script.onlineRunningTime = prevOnlineRunningTime;
      }
      rerender();
    } else {
      console.warn(`Tried to rerun pid ${script.pid} that was already running!`);
    }
  }

  function title(): React.ReactElement {
    const displayTitle = script.title;
    const titleText = typeof displayTitle === "string" ? displayTitle : script.getDefaultTitle();
    const metadataLine = `Server: ${script.server} | PID: ${script.pid} | Threads: ${formatThreads(
      script.threads,
    )} | Status: ${isAlive ? "Running" : "Stopped"}`;
    return (
      <Tooltip
        placement="top-start"
        title={
          <>
            <Typography variant="body2">{titleText}</Typography>
            <Typography variant="body2" color="secondary">
              {metadataLine}
            </Typography>
          </>
        }
      >
        <Typography
          variant="h6"
          sx={{ textOverflow: "ellipsis", whiteSpace: "nowrap", overflow: "hidden", minWidth: 0 }}
          data-tail-metadata={metadataLine}
        >
          {displayTitle}
        </Typography>
      </Tooltip>
    );
  }

  const hasTextLogs = script.logs.some((line) => typeof line === "string");

  function copyLogs(): void {
    const textLines = script.logs.filter((line): line is string => typeof line === "string");
    if (textLines.length === 0) return;
    const text = textLines.join("\n");
    if (!navigator.clipboard || typeof navigator.clipboard.writeText !== "function") {
      return;
    }
    navigator.clipboard
      .writeText(text)
      .then(() => {
        if (!isMountedRef.current) return;
        setCopiedLogs(true);
        if (copyTimerRef.current !== null) {
          clearTimeout(copyTimerRef.current);
        }
        copyTimerRef.current = setTimeout(() => {
          copyTimerRef.current = null;
          if (isMountedRef.current) {
            setCopiedLogs(false);
          }
        }, 1500);
      })
      .catch(() => {
        // Clipboard write denied or unavailable; safely ignore without unhandled rejection
      });
  }

  function clearLogs(): void {
    script.clearLog();
    rerender();
  }

  function minimize(): void {
    tailProps.setMinimized(!tailProps.minimized);
  }

  function handleTitleDoubleClick(e: React.MouseEvent<HTMLDivElement>): void {
    const targetEl = e.target instanceof Element ? e.target : e.target instanceof Node ? e.target.parentElement : null;
    if (targetEl?.closest(".logbox-header-actions, button, a, input, select, textarea, label, [role='button']")) {
      return;
    }
    minimize();
  }

  const onWindowResize = useMemo(
    () =>
      debounce((): void => {
        const node = draggableRef.current;
        if (!node) return;

        if (!isOnScreen(node)) {
          tailProps.setPosition(0, 0);
        }
      }, 100),
    [tailProps],
  );

  // And trigger fakeDrag when the window is resized
  useEffect(() => {
    window.addEventListener("resize", onWindowResize);
    return () => {
      window.removeEventListener("resize", onWindowResize);
      onWindowResize.cancel();
    };
  }, [onWindowResize]);

  /**
   * The returned type of onDrag is a bit weird here. The Draggable component expects an onDrag that returns "void | false".
   * In that component's internal code, it checks for the explicit "false" value. If onDrag returns false, the component
   * cancels the dragging.
   *
   * That's why they use "void | false" as the returned type. However, in TypeScript, "void" is not supposed to be used
   * like that. ESLint will complain "void is not valid as a constituent in a union type". Please check its documentation
   * for the reason. In order to solve this problem, I changed the returned type to "undefined | false".
   */
  const onDrag = (e: DraggableEvent): undefined | false => {
    e.preventDefault();
    // bound to body
    if (
      e instanceof MouseEvent &&
      (e.clientX < 0 || e.clientY < 0 || e.clientX > innerWidth || e.clientY > innerHeight)
    ) {
      return false;
    }
    if (rootRef.current) {
      // We can set x,y directly. Calling setPosition will make unnecessary calls of updateDOM and rerender.
      const currentState = rootRef.current.state as { x: number; y: number };
      tailProps.x = currentState.x;
      tailProps.y = currentState.y;
    }
  };

  return (
    <Draggable handle=".drag" cancel=".logbox-header-actions" onDrag={onDrag} ref={rootRef} onMouseDown={updateLayer}>
      <Box
        display={hidden ? "none" : "flex"}
        sx={{
          flexFlow: "column",
          position: "fixed",
          zIndex: 1400,
          minWidth: `${minWindowSize[0]}px`,
          minHeight: `${minWindowSize[1]}px`,
          ...(tailProps.minimized && {
            border: "none",
            margin: 0,
            maxHeight: 0,
            padding: 0,
          }),
        }}
        ref={container}
      >
        <ResizableBox
          width={tailProps.width}
          height={tailProps.height}
          onResize={onResize}
          minConstraints={minWindowSize}
          handle={
            <span
              style={{
                position: "absolute",
                right: "-10px",
                bottom: "-16px",
                cursor: "nw-resize",
                display: tailProps.minimized ? "none" : "inline-block",
              }}
            >
              <ArrowForwardIosIcon color="primary" style={{ transform: "rotate(45deg)", fontSize: "1.75rem" }} />
            </span>
          }
        >
          <>
            <Paper
              className="drag"
              sx={{ display: "flex", alignItems: "center", cursor: "grab" }}
              ref={draggableRef}
              onDoubleClick={handleTitleDoubleClick}
            >
              <Box
                sx={{
                  display: "flex",
                  alignItems: "center",
                  gap: 0.75,
                  mr: "auto",
                  minWidth: 0,
                  overflow: "hidden",
                }}
              >
                {title()}
                {!isAlive && tailProps.width >= 260 && (
                  <Typography
                    component="span"
                    sx={{
                      color: "warning.main",
                      fontSize: "0.75rem",
                      fontWeight: 600,
                      px: 0.75,
                      flexShrink: 0,
                      border: "1px solid",
                      borderColor: "warning.main",
                      borderRadius: "4px",
                      lineHeight: 1.4,
                    }}
                  >
                    Stopped
                  </Typography>
                )}
              </Box>

              <span
                className="logbox-header-actions"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  minWidth: "fit-content",
                  height: `${minWindowSize[1]}px`,
                }}
              >
                {!isAlive ? (
                  <Tooltip title="Re-run script" describeChild>
                    <IconButton aria-label="Re-run script" className={classes.titleButton} onClick={run}>
                      <PlayCircleIcon />
                    </IconButton>
                  </Tooltip>
                ) : (
                  <Tooltip title="Stop script" describeChild>
                    <IconButton aria-label="Stop script" className={classes.titleButton} onClick={kill}>
                      <StopCircleIcon color="error" />
                    </IconButton>
                  </Tooltip>
                )}
                <Tooltip
                  title={copiedLogs ? "Copied logs!" : hasTextLogs ? "Copy logs" : "No text logs to copy"}
                  describeChild
                >
                  <span style={{ display: "inline-flex", height: "100%" }}>
                    <IconButton
                      aria-label="Copy logs"
                      className={classes.titleButton}
                      onClick={copyLogs}
                      disabled={!hasTextLogs}
                    >
                      {copiedLogs ? (
                        <CheckIcon fontSize="small" color="success" />
                      ) : (
                        <ContentCopyIcon fontSize="small" />
                      )}
                    </IconButton>
                  </span>
                </Tooltip>
                <Tooltip title="Clear logs" describeChild>
                  <IconButton aria-label="Clear logs" className={classes.titleButton} onClick={clearLogs}>
                    <DeleteSweepIcon fontSize="small" />
                  </IconButton>
                </Tooltip>
                <Tooltip title={tailProps.minimized ? "Expand" : "Minimize"} describeChild>
                  <IconButton
                    aria-label={tailProps.minimized ? "Expand" : "Minimize"}
                    className={classes.titleButton}
                    onClick={minimize}
                  >
                    {tailProps.minimized ? <ExpandMoreIcon /> : <ExpandLessIcon />}
                  </IconButton>
                </Tooltip>
                <Tooltip title="Close window" describeChild>
                  <IconButton aria-label="Close window" className={classes.titleButton} onClick={onClose}>
                    <CloseIcon />
                  </IconButton>
                </Tooltip>
              </span>
            </Paper>

            <Paper
              className={classes.logs}
              style={{
                height: `calc(100% - ${minWindowSize[1]}px)`,
                display: tailProps.minimized ? "none" : "flex",
              }}
              tabIndex={-1}
              ref={textArea}
              onKeyDown={textAreaKeyDown}
            >
              <div style={{ display: "flex", flexDirection: "column" }}>
                {script.logs.length === 0 ? (
                  <Typography variant="body2" color="secondary" sx={{ p: 1, fontStyle: "italic" }}>
                    No log output yet — use ns.print() to log here.
                  </Typography>
                ) : (
                  script.logs.map(
                    (line: React.ReactNode, i: number): React.ReactNode =>
                      typeof line !== "string" ? (
                        <React.Fragment key={i}>{line}</React.Fragment>
                      ) : (
                        <ANSIITypography key={i} text={line} color={helpers.getTextColor(line)} styles={ansiStyles} />
                      ),
                  )
                )}
              </div>
            </Paper>
          </>
        </ResizableBox>
      </Box>
    </Draggable>
  );
}
