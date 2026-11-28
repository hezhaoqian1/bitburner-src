/**
 * PR #5C (`DEC-021` Findings 3.1, 3.2, 4.1, 4.2) — Red-Before-Fix Regression Suite (`DEC-022`).
 *
 * Reproduces EVERY PR #5C force-kill leak & UI stability/perf hazard using only public/exported APIs:
 *   1. Finding 3.1 (`ns.prompt()` force-kill leak & `<PromptManager />` lifecycle):
 *      - Killing a worker awaiting `ns.prompt()` rejects its promise immediately with `ScriptDeath`
 *        (never hangs forever) and makes post-kill `resolve()` a safe no-op.
 *      - `<PromptManager />` closes the orphan modal and resets `Terminal.nsPromptApiOpen = false`
 *        when the owning script is killed, AND resets `Terminal.nsPromptApiOpen = false` on unmount.
 *      - Normal (non-killed) `ns.prompt()` resolves cleanly and unregisters its cleanup hook.
 *   2. Finding 3.2a (`PortHandle.nextWrite()` / `ns.port.nextWrite()` / `ns.nextPortWrite()` kill leak):
 *      - Force-killing a worker awaiting `ns.nextPortWrite()` or `ns.getPortHandle().nextWrite()`
 *        rejects the promise immediately with `ScriptDeath` and evicts the empty port from `NetscriptPorts`.
 *      - Multi-waiter isolation: killing waiter A rejects ONLY waiter A, keeps the port alive for
 *        waiter B, resolves waiter B on write, and evicts the empty port after read.
 *      - Direct non-worker `new PortHandle(n).nextWrite()` preserves existing resolver & resolution semantics.
 *   3. Finding 3.2b & 4.1 (`LogBoxManager.tsx` & `UserInterface.tsx` leaks, numeric safety, render perf):
 *      - `LogBoxProperties.setPosition`, `setSize`, and `setFontSize` reject `NaN`/`Infinity`/`<= 0`.
 *      - Closing `<LogBoxManager />` tail window clears `rs.tailProps = null` and cancels any pending
 *        `window` `resize` debounce timer (`jest.getTimerCount() === 0`).
 *      - Idle `<LogWindow>` interval ticks do NOT re-render when `rs.logUpd === false` and alive state is
 *        unchanged, while new logs and `ns.clearLog()` render on the next tick; burst `ns.ui.renderTail()`
 *        calls coalesce via rAF.
 *   4. Finding 4.2 (`TerminalRoot` row measurement caching & live style invalidation):
 *      - Virtualized `<TerminalRoot />` skips re-measuring already-measured rows on incremental appends.
 *      - Updating `Settings.styles` (`fontSize`, `lineHeight`, or `fontFamily`) invalidates cached heights
 *        so visible rows are re-measured cleanly.
 */

import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { createTheme, ThemeProvider } from "@mui/material/styles";
import type {} from "../../src/Themes/ui/Theme";

import { Terminal } from "../../src/Terminal";
import { TerminalRoot } from "../../src/Terminal/ui/TerminalRoot";
import { generateNextPid } from "../../src/Netscript/Pid";
import { recentScripts } from "../../src/Netscript/RecentScripts";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { ScriptDeath } from "../../src/Netscript/ScriptDeath";
import { WorkerScript } from "../../src/Netscript/WorkerScript";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { killWorkerScriptByPid } from "../../src/Netscript/killWorkerScript";
import { NetscriptFunctions, ns as InternalNetscriptFunctions, type NSFull } from "../../src/NetscriptFunctions";
import { NetscriptPorts, PortHandle, type PortNumber } from "../../src/NetscriptPort";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import type { ScriptFilePath } from "../../src/Paths/ScriptFilePath";
import { RunningScript } from "../../src/Script/RunningScript";
import { GetServerOrThrow } from "../../src/Server/AllServers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Settings } from "../../src/Settings/Settings";
import * as DialogBox from "../../src/ui/React/DialogBox";
import {
  LogBoxClearEvents,
  LogBoxCloserEvents,
  LogBoxEvents,
  LogBoxManager,
  LogBoxProperties,
} from "../../src/ui/React/LogBoxManager";
import { PromptEvent, PromptManager } from "../../src/ui/React/PromptManager";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

type SettlementOutcome =
  | { settled: true; status: "resolved"; value: unknown }
  | { settled: true; status: "rejected"; reason: unknown }
  | { settled: false };

async function observeSettlement(promise: Promise<unknown>): Promise<SettlementOutcome> {
  let state: SettlementOutcome = { settled: false };
  promise.then(
    (value) => {
      state = { settled: true, status: "resolved", value };
    },
    (reason: unknown) => {
      state = { settled: true, status: "rejected", reason };
    },
  );
  for (let i = 0; i < 6; i++) {
    await Promise.resolve();
  }
  return state;
}

function buildBitburnerTestTheme() {
  return createTheme({
    colors: {
      hp: Settings.theme.hp,
      money: Settings.theme.money,
      hack: Settings.theme.hack,
      combat: Settings.theme.combat,
      cha: Settings.theme.cha,
      int: Settings.theme.int,
      rep: Settings.theme.rep,
      backgroundprimary: Settings.theme.backgroundprimary,
      backgroundsecondary: Settings.theme.backgroundsecondary,
      button: Settings.theme.button,
      successlight: Settings.theme.successlight,
      success: Settings.theme.success,
      successdark: Settings.theme.successdark,
      white: Settings.theme.white,
      black: Settings.theme.black,
      maplocation: Settings.theme.maplocation,
      disabled: Settings.theme.disabled,
      primary: Settings.theme.primary,
      secondary: Settings.theme.secondary,
      well: Settings.theme.well,
    },
    palette: {
      primary: {
        light: Settings.theme.primarylight,
        main: Settings.theme.primary,
        dark: Settings.theme.primarydark,
      },
      error: {
        light: Settings.theme.errorlight,
        main: Settings.theme.error,
        dark: Settings.theme.errordark,
      },
      warning: {
        light: Settings.theme.warninglight,
        main: Settings.theme.warning,
        dark: Settings.theme.warningdark,
      },
      info: {
        light: Settings.theme.infolight,
        main: Settings.theme.info,
        dark: Settings.theme.infodark,
      },
    },
  });
}

function spawnRegisteredWorker(filename: string): { ws: WorkerScript; rs: RunningScript; ns: NSFull } {
  const home = GetServerOrThrow(SpecialServers.Home);
  home.maxRam = 1_048_576;
  const path = filename as ScriptFilePath;
  home.writeToScriptFile(path, "export async function main() {}");
  const script = home.scripts.get(path);
  if (!script) {
    throw new Error(`Script ${filename} missing on home`);
  }
  const rs = new RunningScript(script, 1024, []);
  const pid = generateNextPid();
  const ws = new WorkerScript(rs, pid, NetscriptFunctions);
  workerScripts.set(pid, ws);
  home.runScript(rs);
  home.updateRamUsed(home.ramUsed + rs.ramUsage);
  const ns = ws.vars;
  if (!ns) {
    throw new Error(`WorkerScript ${filename} failed to initialize NS`);
  }
  return { ws, rs, ns };
}

describe("PR #5C Regression Suite (Force-Kill Leaks, Port Waiter Eviction, LogBox Leaks & Render Perf)", () => {
  const testTheme = buildBitburnerTestTheme();
  let savedSettings: typeof Settings | null = null;
  let container: HTMLDivElement | null = null;

  beforeAll(() => {
    savedSettings = structuredClone(Settings);
    initGameEnvironment();
  });

  beforeEach(() => {
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    prestigeWorkerScripts();
    cancelAllPendingSpawns();
    NetscriptPorts.clear();
    setupBasicTestingEnvironment();
    Terminal.nsPromptApiOpen = false;
    recentScripts.length = 0;
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    jest.spyOn(SnackbarEvents, "emit").mockImplementation(() => {});
    container = document.createElement("div");
    document.body.appendChild(container);
  });

  afterEach(() => {
    if (container) {
      act(() => {
        LogBoxClearEvents.emit();
        if (container) {
          ReactDOM.unmountComponentAtNode(container);
        }
      });
      container.remove();
      container = null;
    }
    prestigeWorkerScripts();
    cancelAllPendingSpawns();
    NetscriptPorts.clear();
    Terminal.nsPromptApiOpen = false;
    recentScripts.length = 0;
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
  });

  describe("1. Finding 3.1 — ns.prompt() force-kill leak & PromptManager lifecycle", () => {
    test("killing a worker awaiting ns.prompt() rejects immediately with ScriptDeath and makes post-kill resolve a no-op", async () => {
      const { ws, ns } = spawnRegisteredWorker("prompt-kill.js");

      let capturedResolve: ((result: boolean | string) => void) | null = null;
      const unsubscribe = PromptEvent.subscribe((promptObj) => {
        capturedResolve = promptObj.resolve;
      });

      try {
        const promptPromise = ns.prompt("confirm?");
        expect(capturedResolve).not.toBeNull();

        expect(killWorkerScriptByPid(ws.pid)).toBe(true);

        const outcome = await observeSettlement(promptPromise);
        expect(outcome.settled).toBe(true);
        if (!outcome.settled || outcome.status !== "rejected") {
          throw new Error(`Expected ns.prompt() to reject with ScriptDeath on kill, got: ${JSON.stringify(outcome)}`);
        }
        expect(outcome.reason).toBeInstanceOf(ScriptDeath);

        // Calling captured resolve AFTER kill must be a safe no-op
        expect(() => {
          capturedResolve?.(true);
        }).not.toThrow();
      } finally {
        unsubscribe();
      }
    });

    test("PromptManager closes orphan modal and resets Terminal.nsPromptApiOpen when owning script is killed or on unmount", async () => {
      if (!container) throw new Error("Container missing");
      const target = container;

      act(() => {
        ReactDOM.render(
          React.createElement(
            ThemeProvider,
            { theme: testTheme },
            React.createElement(PromptManager, { hidden: false }),
          ),
          target,
        );
      });
      expect(Terminal.nsPromptApiOpen).toBe(false);

      const { ws, ns } = spawnRegisteredWorker("prompt-modal-kill.js");
      let promptPromise: Promise<boolean | string> = Promise.resolve(false);
      act(() => {
        promptPromise = ns.prompt("Kill-safe modal?");
      });
      expect(Terminal.nsPromptApiOpen).toBe(true);
      expect(document.body.textContent).toContain("Kill-safe modal?");

      act(() => {
        killWorkerScriptByPid(ws.pid);
      });

      const outcome = await observeSettlement(promptPromise);
      expect(outcome.settled).toBe(true);
      if (!outcome.settled || outcome.status !== "rejected") {
        throw new Error(`Expected rejection with ScriptDeath, got: ${JSON.stringify(outcome)}`);
      }
      expect(outcome.reason).toBeInstanceOf(ScriptDeath);
      expect(Terminal.nsPromptApiOpen).toBe(false);

      // Unmounting PromptManager while a prompt is open must also reset Terminal.nsPromptApiOpen = false
      const { ws: ws2, ns: ns2 } = spawnRegisteredWorker("prompt-modal-unmount.js");
      let unmountPromptPromise: Promise<boolean | string> = Promise.resolve(false);
      act(() => {
        unmountPromptPromise = ns2.prompt("Unmount cleanup?");
      });
      expect(Terminal.nsPromptApiOpen).toBe(true);

      act(() => {
        ReactDOM.unmountComponentAtNode(target);
      });
      expect(Terminal.nsPromptApiOpen).toBe(false);

      // Clean up ws2 without unhandled rejection
      unmountPromptPromise.catch(() => {});
      killWorkerScriptByPid(ws2.pid);
    });

    test("normal non-killed ns.prompt() resolves cleanly and unregisters its worker cleanup hook", async () => {
      if (!container) throw new Error("Container missing");
      const target = container;

      act(() => {
        ReactDOM.render(
          React.createElement(
            ThemeProvider,
            { theme: testTheme },
            React.createElement(PromptManager, { hidden: false }),
          ),
          target,
        );
      });

      const { ws, ns } = spawnRegisteredWorker("prompt-normal.js");
      let promptPromise: Promise<boolean | string> = Promise.resolve(false);
      act(() => {
        promptPromise = ns.prompt("Accept normal prompt?");
      });
      expect(Terminal.nsPromptApiOpen).toBe(true);

      const yesBtn = Array.from(document.body.querySelectorAll("button")).find((btn) => btn.textContent === "Yes");
      expect(yesBtn).toBeDefined();
      act(() => {
        yesBtn?.click();
      });

      const answer = await promptPromise;
      expect(answer).toBe(true);
      expect(Terminal.nsPromptApiOpen).toBe(false);
      expect(ws.activeTimers?.size ?? 0).toBe(0);
    });

    test("calling internal prompt when ws.stopFlag is already true rejects with ScriptDeath without emitting PromptEvent", async () => {
      const { ws } = spawnRegisteredWorker("prompt-already-stopped.js");
      ws.stopFlag = true;

      let emitted = 0;
      const unsubscribe = PromptEvent.subscribe(() => {
        emitted++;
      });

      try {
        const promptPromise = InternalNetscriptFunctions.prompt(
          { workerScript: ws, function: "prompt", functionPath: "prompt" },
          "Should never show",
          undefined,
        );
        const outcome = await observeSettlement(promptPromise);
        expect(outcome.settled).toBe(true);
        if (!outcome.settled || outcome.status !== "rejected") {
          throw new Error(`Expected ScriptDeath rejection when stopFlag is set, got: ${JSON.stringify(outcome)}`);
        }
        expect(outcome.reason).toBeInstanceOf(ScriptDeath);
        expect(emitted).toBe(0);
        expect(ws.activeTimers?.size ?? 0).toBe(0);
      } finally {
        unsubscribe();
      }
    });
  });

  describe("2. Finding 3.2a — PortHandle.nextWrite() / ns.nextPortWrite() force-kill leak & multi-waiter isolation", () => {
    test("killing a worker awaiting ns.nextPortWrite(42) and ns.getPortHandle(43).nextWrite() rejects with ScriptDeath and evicts empty ports", async () => {
      const { ws, ns } = spawnRegisteredWorker("port-wait-kill.js");

      const p1 = ns.nextPortWrite(42);
      const p2 = ns.getPortHandle(43).nextWrite();
      expect(NetscriptPorts.has(42 as PortNumber)).toBe(true);
      expect(NetscriptPorts.has(43 as PortNumber)).toBe(true);

      expect(killWorkerScriptByPid(ws.pid)).toBe(true);

      const out1 = await observeSettlement(p1);
      const out2 = await observeSettlement(p2);

      expect(out1.settled).toBe(true);
      if (!out1.settled || out1.status !== "rejected") {
        throw new Error(`Expected ns.nextPortWrite(42) to reject with ScriptDeath, got: ${JSON.stringify(out1)}`);
      }
      expect(out1.reason).toBeInstanceOf(ScriptDeath);

      expect(out2.settled).toBe(true);
      if (!out2.settled || out2.status !== "rejected") {
        throw new Error(
          `Expected getPortHandle(43).nextWrite() to reject with ScriptDeath, got: ${JSON.stringify(out2)}`,
        );
      }
      expect(out2.reason).toBeInstanceOf(ScriptDeath);

      // Empty ports must be cleanly evicted (no pinned resolvers or leaked Map entries)
      expect(NetscriptPorts.has(42 as PortNumber)).toBe(false);
      expect(NetscriptPorts.has(43 as PortNumber)).toBe(false);
    });

    test("multi-waiter isolation: killing waiter A rejects only A, keeps port alive for B, resolves B on write, and evicts after read", async () => {
      const { ws: wsA, ns: nsA } = spawnRegisteredWorker("port-waiter-a.js");
      const { ws: wsB, ns: nsB } = spawnRegisteredWorker("port-waiter-b.js");

      const waitA = nsA.port.nextWrite(44);
      const waitB = nsB.port.nextWrite(44);
      expect(NetscriptPorts.has(44 as PortNumber)).toBe(true);

      // Kill ONLY worker A
      expect(killWorkerScriptByPid(wsA.pid)).toBe(true);

      const outA = await observeSettlement(waitA);
      const outBWhileWaiting = await observeSettlement(waitB);

      expect(outA.settled).toBe(true);
      if (!outA.settled || outA.status !== "rejected") {
        throw new Error(`Expected waiter A to reject with ScriptDeath, got: ${JSON.stringify(outA)}`);
      }
      expect(outA.reason).toBeInstanceOf(ScriptDeath);

      // Waiter B must stay pending and port 44 must remain registered
      expect(outBWhileWaiting.settled).toBe(false);
      expect(NetscriptPorts.has(44 as PortNumber)).toBe(true);

      // Writing to port 44 resolves waiter B cleanly
      const writer = new PortHandle(44 as PortNumber);
      writer.write("hello-waiter-B");
      const outBAfterWrite = await observeSettlement(waitB);
      expect(outBAfterWrite).toEqual({ settled: true, status: "resolved", value: undefined });

      // Reading the single message drains & evicts port 44 cleanly
      expect(writer.read()).toBe("hello-waiter-B");
      expect(NetscriptPorts.has(44 as PortNumber)).toBe(false);
      expect(wsB.activeTimers?.size ?? 0).toBe(0);
    });

    test("direct non-worker PortHandle(45).nextWrite() preserves resolver presence and resolves on write", async () => {
      const handle = new PortHandle(45 as PortNumber);
      const waitPromise = handle.nextWrite();

      expect(NetscriptPorts.has(45 as PortNumber)).toBe(true);
      expect(NetscriptPorts.get(45 as PortNumber)?.resolver).not.toBeNull();

      handle.write("direct-payload");
      const outcome = await observeSettlement(waitPromise);
      expect(outcome).toEqual({ settled: true, status: "resolved", value: undefined });

      expect(handle.read()).toBe("direct-payload");
      expect(NetscriptPorts.has(45 as PortNumber)).toBe(false);
    });

    test("worker-bound PortHandle hides WorkerScript from JSON.stringify, structuredClone, Object.keys, and ns.print", () => {
      const { ns, rs } = spawnRegisteredWorker("port-handle-encapsulation.js");
      const handle = ns.getPortHandle(46);

      expect(Object.keys(handle)).toEqual(["n"]);
      expect(Reflect.ownKeys(handle)).toEqual(["n"]);
      expect(JSON.stringify(handle)).toBe('{"n":46}');
      expect(structuredClone(handle)).toEqual({ n: 46 });
      expect(() => ns.print(handle)).not.toThrow();
      expect(rs.logs.at(-1)).toContain('{"n":46}');
    });

    test("repeated same-worker nextWrite() calls reuse O(1) promise identity without leaking activeTimers", async () => {
      const { ws, ns } = spawnRegisteredWorker("port-repeat-waiter.js");
      const handle = ns.getPortHandle(47);

      const first = handle.nextWrite();
      for (let i = 0; i < 100; i++) {
        expect(handle.nextWrite()).toBe(first);
        expect(ns.port.nextWrite(47)).toBe(first);
      }
      expect(ws.activeTimers?.size).toBe(1);

      const writer = new PortHandle(47 as PortNumber);
      writer.write("single-msg");
      expect(await observeSettlement(first)).toEqual({ settled: true, status: "resolved", value: undefined });
      expect(ws.activeTimers?.size ?? 0).toBe(0);
      expect(writer.read()).toBe("single-msg");
      expect(NetscriptPorts.has(47 as PortNumber)).toBe(false);
    });

    test("ns.prompt() called inside atExit rejects cleanly without clobbering another live script's active prompt", async () => {
      if (!container) throw new Error("Container missing");
      const target = container;
      act(() => {
        ReactDOM.render(
          React.createElement(
            ThemeProvider,
            { theme: testTheme },
            React.createElement(PromptManager, { hidden: false }),
          ),
          target,
        );
      });

      const { ws: wsA, ns: nsA } = spawnRegisteredWorker("prompt-live-a.js");
      const { ws: wsB, ns: nsB } = spawnRegisteredWorker("prompt-atexit-b.js");

      let promptA!: Promise<boolean | string>;
      act(() => {
        promptA = nsA.prompt("Live A modal?");
      });
      expect(Terminal.nsPromptApiOpen).toBe(true);
      expect(document.body.textContent).toContain("Live A modal?");

      let atExitPrompt: Promise<boolean | string> | null = null;
      nsB.atExit(() => {
        atExitPrompt = nsB.prompt("Exiting B modal?");
      });

      act(() => {
        killWorkerScriptByPid(wsB.pid);
      });

      expect(atExitPrompt).not.toBeNull();
      if (!atExitPrompt) throw new Error("Expected atExitPrompt");
      const outB = await observeSettlement(atExitPrompt);
      if (!outB.settled || outB.status !== "rejected") {
        throw new Error(`Expected atExit prompt to reject with ScriptDeath, got: ${JSON.stringify(outB)}`);
      }
      expect(outB.reason).toBeInstanceOf(ScriptDeath);

      // Live script A's modal must remain open & unresolved!
      expect(Terminal.nsPromptApiOpen).toBe(true);
      expect(document.body.textContent).toContain("Live A modal?");
      expect((await observeSettlement(promptA)).settled).toBe(false);

      act(() => {
        killWorkerScriptByPid(wsA.pid);
      });
      await observeSettlement(promptA);
    });
  });

  describe("3. Finding 3.2b & 4.1 — LogBoxProperties numeric safety, LogBoxManager unmount cleanup & render performance", () => {
    test("LogBoxProperties setPosition, setSize, and setFontSize reject NaN, Infinity, and non-positive values", () => {
      const rerender = jest.fn();
      const props = new LogBoxProperties(rerender, React.createRef());

      const validX = props.x;
      const validY = props.y;
      props.setPosition(Number.NaN, Number.POSITIVE_INFINITY);
      expect(Number.isFinite(props.x)).toBe(true);
      expect(Number.isFinite(props.y)).toBe(true);
      expect(props.x).toBe(validX);
      expect(props.y).toBe(validY);

      props.setPosition(120, 240);
      expect(props.x).toBe(120);
      expect(props.y).toBe(240);

      props.setSize(Number.NaN, -10);
      expect(Number.isFinite(props.width)).toBe(true);
      expect(props.width).toBeGreaterThanOrEqual(150);
      expect(Number.isFinite(props.height)).toBe(true);
      expect(props.height).toBeGreaterThanOrEqual(33);

      props.setSize(Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY);
      expect(Number.isFinite(props.width)).toBe(true);
      expect(Number.isFinite(props.height)).toBe(true);

      props.setFontSize(14);
      expect(props.fontSize).toBe(14);
      props.setFontSize(Number.NaN);
      props.setFontSize(-5);
      props.setFontSize(0);
      props.setFontSize(Number.POSITIVE_INFINITY);
      expect(props.fontSize).toBe(14);

      props.setFontSize(undefined);
      expect(props.fontSize).toBeUndefined();
    });

    test("closing LogWindow clears rs.tailProps = null and cancels pending window resize debounce timer", () => {
      jest.useFakeTimers();
      if (!container) throw new Error("Container missing");
      const target = container;

      const rectSpy = jest.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
        left: -500,
        right: -100,
        top: -500,
        bottom: -100,
        width: 400,
        height: 400,
        x: -500,
        y: -500,
        toJSON: () => ({}),
      });

      try {
        const { rs, ns } = spawnRegisteredWorker("logbox-cleanup.js");
        rs.log("initial line");

        act(() => {
          ReactDOM.render(
            React.createElement(
              ThemeProvider,
              { theme: testTheme },
              React.createElement(LogBoxManager, { hidden: false }),
            ),
            target,
          );
        });

        act(() => {
          LogBoxEvents.emit(rs);
        });
        // Flush React 17 scheduler's 0ms fallback timers so only LogWindow's polling setInterval remains
        act(() => {
          jest.advanceTimersByTime(0);
        });
        expect(rs.tailProps).not.toBeNull();
        expect(jest.getTimerCount()).toBe(1);
        const propsInstance = rs.tailProps;
        if (!propsInstance) throw new Error("Expected tailProps to be attached");
        const setPosSpy = jest.spyOn(propsInstance, "setPosition");
        const rerenderSpy = jest.spyOn(propsInstance, "rerender");

        // Trigger window resize (100ms debounce) AND ns.ui.renderTail (16ms rAF) alongside polling setInterval
        act(() => {
          window.dispatchEvent(new Event("resize"));
          ns.ui.renderTail(rs.pid);
        });
        expect(jest.getTimerCount()).toBe(3);

        // Close tail window BEFORE either the 16ms rAF or the 100ms debounce timer fires
        act(() => {
          LogBoxCloserEvents.emit(rs.pid);
        });
        expect(rs.tailProps).toBeNull();

        // Flush only 1 animation frame (20ms) so react-draggable's two unmount scheduleRemoveUserSelectStyles
        // rAF callbacks (16ms) settle while remaining well before the 100ms resize debounce and 1000ms interval.
        act(() => {
          jest.advanceTimersByTime(20);
        });

        // Must have cancelled polling interval, pending rAF renderTail, AND pending 100ms resize debounce timer
        expect(jest.getTimerCount()).toBe(0);
        expect(rerenderSpy).not.toHaveBeenCalled();

        act(() => {
          jest.advanceTimersByTime(300);
        });
        expect(setPosSpy).not.toHaveBeenCalled();
      } finally {
        rectSpy.mockRestore();
      }
    });

    test("idle LogWindow ticks skip redundant re-renders when rs.logUpd is false, and burst ns.ui.renderTail() coalesces via rAF", () => {
      jest.useFakeTimers();
      if (!container) throw new Error("Container missing");
      const target = container;

      Settings.TailRenderInterval = 200;
      const { rs, ns } = spawnRegisteredWorker("logbox-perf.js");
      rs.log("line-0");
      rs.log("line-1");
      rs.log("line-2");

      let commitCount = 0;
      const onRender: React.ProfilerOnRenderCallback = () => {
        commitCount++;
      };

      act(() => {
        ReactDOM.render(
          React.createElement(
            ThemeProvider,
            { theme: testTheme },
            React.createElement(
              React.Profiler,
              { id: "logbox-perf", onRender },
              React.createElement(LogBoxManager, { hidden: false }),
            ),
          ),
          target,
        );
      });

      act(() => {
        LogBoxEvents.emit(rs);
      });
      // Advance 1 initial tick so initial logUpd flushes cleanly
      act(() => {
        jest.advanceTimersByTime(Settings.TailRenderInterval);
      });
      rs.logUpd = false;
      commitCount = 0;

      // 5 idle interval ticks with NO new logs and unchanged alive state -> MUST NOT re-render!
      act(() => {
        jest.advanceTimersByTime(Settings.TailRenderInterval * 5);
      });
      expect(commitCount).toBe(0);

      // Adding a new log line sets rs.logUpd = true -> renders cleanly on next interval tick
      rs.log("fresh-line-3");
      act(() => {
        jest.advanceTimersByTime(Settings.TailRenderInterval);
      });
      expect(commitCount).toBeGreaterThanOrEqual(1);
      expect(target.textContent).toContain("fresh-line-3");
      expect(rs.logUpd).toBe(false);

      // Calling ns.clearLog() must set rs.logUpd = true and clear rendered log text on the next tick
      commitCount = 0;
      ns.clearLog();
      expect(rs.logUpd).toBe(true);
      act(() => {
        jest.advanceTimersByTime(Settings.TailRenderInterval);
      });
      expect(commitCount).toBeGreaterThanOrEqual(1);
      expect(rs.logUpd).toBe(false);
      expect(target.textContent).not.toContain("fresh-line-3");
      expect(target.textContent).not.toContain("line-0");

      // Burst of 50 ns.ui.renderTail() calls in a single frame must coalesce via rAF (not 50 commits!)
      commitCount = 0;
      for (let i = 0; i < 50; i++) {
        act(() => {
          ns.ui.renderTail(rs.pid);
        });
      }
      expect(commitCount).toBe(0);

      // Advancing 1 animation frame (~20ms) flushes the single coalesced render
      act(() => {
        jest.advanceTimersByTime(20);
      });
      expect(commitCount).toBe(1);

      // Killing the script must render dead state on next tick, flush 1 post-death rAF, and stop polling
      commitCount = 0;
      killWorkerScriptByPid(rs.pid);
      act(() => {
        jest.advanceTimersByTime(Settings.TailRenderInterval);
      });
      expect(commitCount).toBeGreaterThanOrEqual(1);
      expect(target.querySelector('button[title="Re-run script"]')).not.toBeNull();
      act(() => {
        jest.advanceTimersByTime(20);
      });
      expect(jest.getTimerCount()).toBe(0);
    });

    test("clicking Stop button in LogWindow flushes post-kill microtask logs (e.g., main() terminated.) and leaves 0 timers", () => {
      jest.useFakeTimers();
      if (!container) throw new Error("Container missing");
      const target = container;

      Settings.TailRenderInterval = 200;
      const { rs } = spawnRegisteredWorker("logbox-stop-microtask.js");
      rs.log("running-line");

      act(() => {
        ReactDOM.render(
          React.createElement(
            ThemeProvider,
            { theme: testTheme },
            React.createElement(LogBoxManager, { hidden: false }),
          ),
          target,
        );
      });
      act(() => {
        LogBoxEvents.emit(rs);
      });
      act(() => {
        jest.advanceTimersByTime(20);
      });

      const stopBtn = target.querySelector('button[title="Stop script"]');
      expect(stopBtn).not.toBeNull();
      if (!(stopBtn instanceof HTMLButtonElement)) throw new Error("Stop button missing");

      // Click Stop -> synchronous render sees isAlive=false, then microtask appends "main() terminated."
      act(() => {
        stopBtn.click();
      });
      rs.log("main() terminated.");
      expect(rs.logUpd).toBe(true);

      // Advancing 1 animation frame flushes the coalesced post-death render without persistent polling
      act(() => {
        jest.advanceTimersByTime(20);
      });
      expect(target.textContent).toContain("main() terminated.");
      expect(rs.logUpd).toBe(false);
      expect(jest.getTimerCount()).toBe(0);
    });

    test("LogWindow clamps non-positive or non-finite Settings.TailRenderInterval instead of busy-looping at 0ms", () => {
      jest.useFakeTimers();
      if (!container) throw new Error("Container missing");
      const target = container;

      const setIntervalSpy = jest.spyOn(window, "setInterval");
      try {
        for (const badInterval of [0, -100, Number.NaN, Number.POSITIVE_INFINITY]) {
          setIntervalSpy.mockClear();
          Settings.TailRenderInterval = badInterval;
          const { rs } = spawnRegisteredWorker(`logbox-bad-interval-${String(badInterval)}.js`);
          act(() => {
            ReactDOM.render(
              React.createElement(
                ThemeProvider,
                { theme: testTheme },
                React.createElement(LogBoxManager, { hidden: false }),
              ),
              target,
            );
          });
          act(() => {
            LogBoxEvents.emit(rs);
          });
          const delays = setIntervalSpy.mock.calls.map((call) => call[1]);
          expect(delays.length).toBeGreaterThanOrEqual(1);
          for (const delay of delays) {
            expect(delay).toBe(1000);
          }
          act(() => {
            LogBoxClearEvents.emit();
            ReactDOM.unmountComponentAtNode(target);
          });
        }
      } finally {
        setIntervalSpy.mockRestore();
      }
    });
  });

  describe("4. Finding 4.2 — TerminalRoot row measurement caching & live style invalidation", () => {
    test("skips re-measuring cached virtualized rows on append, and invalidates cached heights when styles change", () => {
      jest.useFakeTimers();
      if (!container) throw new Error("Container missing");
      const target = container;

      const savedHistory = Terminal.outputHistory.slice();
      Settings.MaxTerminalCapacity = 1000;
      Settings.TimestampsFormat = "";

      const measuredRowIds: number[] = [];
      const rectSpy = jest
        .spyOn(HTMLElement.prototype, "getBoundingClientRect")
        .mockImplementation(function (this: HTMLElement) {
          const rowId = this.getAttribute("data-terminal-row-id");
          if (rowId !== null) {
            measuredRowIds.push(Number(rowId));
          }
          const h = Settings.styles.fontSize * Settings.styles.lineHeight;
          return {
            left: 0,
            right: 800,
            top: 0,
            bottom: h,
            width: 800,
            height: h,
            x: 0,
            y: 0,
            toJSON: () => ({}),
          };
        });

      try {
        Terminal.outputHistory.length = 0;
        for (let i = 0; i < 270; i++) {
          Terminal.print(`virtual-row-${i}`);
        }

        const renderTerminal = (): void => {
          act(() => {
            ReactDOM.render(
              React.createElement(ThemeProvider, { theme: testTheme }, React.createElement(TerminalRoot)),
              target,
            );
          });
        };

        renderTerminal();
        const initialMeasuredCount = measuredRowIds.length;
        expect(initialMeasuredCount).toBeGreaterThan(20);

        // Appending 1 new line should measure ONLY the newly rendered row, skipping cached rows
        measuredRowIds.length = 0;
        Terminal.print("virtual-row-270");
        act(() => {
          jest.advanceTimersByTime(20);
        });
        expect(measuredRowIds).toHaveLength(1);

        // Changing fontSize/lineHeight (as via ns.ui.setStyles) must invalidate measuredHeights
        measuredRowIds.length = 0;
        Settings.styles.fontSize = Settings.styles.fontSize + 6;
        renderTerminal();
        expect(measuredRowIds.length).toBeGreaterThan(10);

        // Changing fontSize and lineHeight inversely (same product, different fontSize) must still invalidate
        measuredRowIds.length = 0;
        const prevProduct = Settings.styles.fontSize * Settings.styles.lineHeight;
        Settings.styles.fontSize = Settings.styles.fontSize + 4;
        Settings.styles.lineHeight = prevProduct / Settings.styles.fontSize;
        renderTerminal();
        expect(measuredRowIds.length).toBeGreaterThan(10);

        // Changing fontFamily must also invalidate cached row heights
        measuredRowIds.length = 0;
        Settings.styles.fontFamily = "monospace";
        renderTerminal();
        expect(measuredRowIds.length).toBeGreaterThan(10);

        // Incremental sub-threshold lineHeight steps (each < 0.01px) must still invalidate once cumulative drift > 0.01px
        measuredRowIds.length = 0;
        for (let step = 0; step < 20; step++) {
          Settings.styles.lineHeight += 0.0002;
          renderTerminal();
        }
        expect(measuredRowIds.length).toBeGreaterThan(10);

        // Subsequent re-render with unchanged styles skips re-measurement again
        measuredRowIds.length = 0;
        renderTerminal();
        expect(measuredRowIds).toHaveLength(0);
      } finally {
        act(() => {
          ReactDOM.unmountComponentAtNode(target);
        });
        rectSpy.mockRestore();
        Terminal.outputHistory.length = 0;
        Terminal.outputHistory.push(...savedHistory);
      }
    });
  });
});
