import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { ComplexPage } from "@enums";
import type { ScriptArg } from "@nsdefs";
import { Player } from "@player";
import { ErrorState, type ErrorRecord } from "../../src/ErrorHandling/ErrorState";
import { RecentErrorsPage } from "../../src/ErrorHandling/RecentErrorsPage";
import { GameCycleEvents } from "../../src/GameCycleEvents";
import { killWorkerScriptByPid } from "../../src/Netscript/killWorkerScript";
import { generateNextPid } from "../../src/Netscript/Pid";
import { recentScripts } from "../../src/Netscript/RecentScripts";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { WorkerScript } from "../../src/Netscript/WorkerScript";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { NetscriptFunctions, type NSFull } from "../../src/NetscriptFunctions";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { resolveScriptFilePath } from "../../src/Paths/ScriptFilePath";
import { RunningScript } from "../../src/Script/RunningScript";
import { GetServer, GetServerOrThrow } from "../../src/Server/AllServers";
import { DarknetServer } from "../../src/Server/DarknetServer";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { TTheme } from "../../src/Themes/ui/Theme";
import { computeActiveFleetSummary } from "../../src/ui/ActiveScripts/activeScriptsHelpers";
import { ActiveScriptsPage } from "../../src/ui/ActiveScripts/ActiveScriptsPage";
import { ActiveScriptsRoot } from "../../src/ui/ActiveScripts/ActiveScriptsRoot";
import { RecentScriptsPage } from "../../src/ui/ActiveScripts/RecentScriptsPage";
import { ServerAccordion } from "../../src/ui/ActiveScripts/ServerAccordion";
import { formatThreads } from "../../src/ui/formatNumber";
import * as DialogBox from "../../src/ui/React/DialogBox";
import {
  computeDefaultLogBoxPosition,
  LogBoxClearEvents,
  LogBoxEvents,
  LogBoxManager,
} from "../../src/ui/React/LogBoxManager";
import { Router } from "../../src/ui/Router";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function withTheme(node: React.ReactElement): React.ReactElement {
  return React.createElement(TTheme, null, node);
}

function setInputValue(input: HTMLInputElement, value: string): void {
  const descriptor = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value");
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function findButtonByText(root: ParentNode, text: string): HTMLButtonElement | undefined {
  return Array.from(root.querySelectorAll("button")).find((btn) => btn.textContent?.trim() === text);
}

function spawnWorkerOnServer(
  hostname: string,
  filename: string,
  threads: number,
  args: ScriptArg[],
  ramPerThread = 2.4,
): { ws: WorkerScript; rs: RunningScript; ns: NSFull } {
  const server = GetServerOrThrow(hostname);
  const path = resolveScriptFilePath(filename);
  if (!path) {
    throw new Error(`Invalid script path: ${filename}`);
  }
  server.writeToScriptFile(path, "export async function main(ns) { await ns.sleep(60000); }");
  const script = server.scripts.get(path);
  if (!script) {
    throw new Error(`Script ${filename} missing on ${hostname}`);
  }
  const rs = new RunningScript(script, ramPerThread, args);
  rs.threads = threads;
  const pid = generateNextPid();
  const ws = new WorkerScript(rs, pid, NetscriptFunctions);
  workerScripts.set(pid, ws);
  server.runScript(rs);
  server.updateRamUsed(server.ramUsed + ramPerThread * threads);
  const ns = ws.vars;
  if (!ns) {
    throw new Error(`WorkerScript ${filename} failed to initialize NS`);
  }
  return { ws, rs, ns };
}

describe("Wave U9-B2 — Active Scripts Fleet Management, Recent Errors & Tail LogBox UX", () => {
  let host: HTMLDivElement;

  beforeAll(() => {
    initGameEnvironment();
    if (typeof window.matchMedia !== "function") {
      Object.defineProperty(window, "matchMedia", {
        writable: true,
        value: () => ({
          matches: false,
          media: "",
          onchange: null,
          addListener: () => {},
          removeListener: () => {},
          addEventListener: () => {},
          removeEventListener: () => {},
          dispatchEvent: () => false,
        }),
      });
    }
  });

  beforeEach(() => {
    setupBasicTestingEnvironment();
    prestigeWorkerScripts();
    cancelAllPendingSpawns();
    recentScripts.length = 0;
    ErrorState.Errors.length = 0;
    ErrorState.UnreadErrors = 0;
    ErrorState.ActiveError = null;
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    jest.spyOn(Router, "toPage").mockImplementation(() => {});

    const home = Player.getHomeComputer();
    home.maxRam = 64;
    home.ramUsed = 0;

    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => {
      LogBoxClearEvents.emit();
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    prestigeWorkerScripts();
    cancelAllPendingSpawns();
    recentScripts.length = 0;
    ErrorState.Errors.length = 0;
    ErrorState.UnreadErrors = 0;
    ErrorState.ActiveError = null;
    jest.restoreAllMocks();
  });

  test("U9-B2-1: ActiveScriptsRoot disables Kill All Scripts at 0 scripts and guards active fleet with ConfirmationModal (Cancel vs Confirm)", () => {
    // 0 running scripts: button is disabled
    act(() => {
      ReactDOM.render(withTheme(React.createElement(ActiveScriptsRoot, { page: ComplexPage.ActiveScripts })), host);
    });
    const killBtnInitial = findButtonByText(host, "Kill All Scripts");
    expect(killBtnInitial).toBeDefined();
    expect(killBtnInitial?.disabled).toBe(true);

    // Spawn 2 scripts and emit GameCycleEvents -> button becomes enabled
    const { ws: ws1 } = spawnWorkerOnServer(SpecialServers.Home, "mid-worker.js", 4, ["joesguns"]);
    const { ws: ws2 } = spawnWorkerOnServer(SpecialServers.Home, "deploy.js", 1, ["n00dles"]);
    act(() => {
      GameCycleEvents.emit();
    });
    const killBtnActive = findButtonByText(host, "Kill All Scripts");
    expect(killBtnActive?.disabled).toBe(false);

    // Clicking Kill All Scripts opens modal WITHOUT killing scripts yet
    act(() => {
      killBtnActive?.click();
    });
    expect(workerScripts.size).toBe(2);
    expect(document.body.textContent).toContain("Kill all 2 running scripts across all servers?");

    // Live modal count updates while open (2 -> 1), then auto-closes at 0 so it never shows "Kill all 0 running scripts"
    act(() => {
      killWorkerScriptByPid(ws1.pid);
      GameCycleEvents.emit();
    });
    expect(document.body.textContent).toContain("Kill all 1 running script across all servers?");

    act(() => {
      killWorkerScriptByPid(ws2.pid);
      GameCycleEvents.emit();
    });
    expect(workerScripts.size).toBe(0);
    expect(document.body.textContent).not.toContain("Kill all 0 running scripts");
    expect(findButtonByText(host, "Kill All Scripts")?.disabled).toBe(true);

    // Re-spawn 2 scripts to test Cancel preserves scripts and Confirm kills all scripts
    spawnWorkerOnServer(SpecialServers.Home, "mid-worker.js", 4, ["joesguns"]);
    spawnWorkerOnServer(SpecialServers.Home, "deploy.js", 1, ["n00dles"]);
    act(() => {
      GameCycleEvents.emit();
    });
    act(() => {
      findButtonByText(host, "Kill All Scripts")?.click();
    });
    expect(document.body.textContent).toContain("Kill all 2 running scripts across all servers?");

    // Clicking Cancel closes modal and preserves both scripts
    const cancelBtn = findButtonByText(document.body, "Cancel");
    expect(cancelBtn).toBeDefined();
    act(() => {
      cancelBtn?.click();
    });
    expect(workerScripts.size).toBe(2);

    // Re-open and Confirm kills all scripts cleanly and disables the button
    act(() => {
      findButtonByText(host, "Kill All Scripts")?.click();
    });
    const confirmBtn = findButtonByText(document.body, "Confirm");
    expect(confirmBtn).toBeDefined();
    act(() => {
      confirmBtn?.click();
    });
    expect(workerScripts.size).toBe(0);
    expect(findButtonByText(host, "Kill All Scripts")?.disabled).toBe(true);
  });

  test("U9-B2-2: ActiveScriptsPage supports case-insensitive arg search, fleet summary, server RAM/%/count headers (incl. maxRam=0 guard), and worker -t/PID/Kill aria-label", () => {
    const n00dles = GetServer("n00dles");
    if (!n00dles) throw new Error("Expected n00dles");
    n00dles.hasAdminRights = true;
    n00dles.maxRam = 16;
    n00dles.ramUsed = 0;

    // Two instances of same script+args on home + one different worker on n00dles
    const { ws: wsHome1 } = spawnWorkerOnServer(SpecialServers.Home, "mid-worker.js", 8, ["joesguns"], 2.4);
    spawnWorkerOnServer(SpecialServers.Home, "mid-worker.js", 4, ["joesguns"], 2.4);
    spawnWorkerOnServer("n00dles", "other-worker.js", 2, ["foodnstuff"], 2.0);

    act(() => {
      ReactDOM.render(withTheme(React.createElement(ActiveScriptsPage)), host);
    });

    // Search input has clear placeholder
    const searchInput = host.querySelector<HTMLInputElement>(
      'input[placeholder="Filter by server, script, or args..."]',
    );
    expect(searchInput).not.toBeNull();

    // Fleet summary shows 3 scripts across 2 servers and exact reachable RAM (64GB home + 16GB n00dles = 80GB, excluding pre-TOR darkweb!)
    expect(host.textContent).toContain("Active fleet: 3 scripts across 2 servers · 32.80GB / 80.00GB RAM used");

    // ServerAccordion header shows RAM used / maxRam (%) and accurate multi-PID script count (2 scripts on home)
    expect(host.textContent).toContain("28.80GB / 64.00GB (45.0%) · 2 scripts");
    expect(host.textContent).toContain("4.00GB / 16.00GB (25.0%) · 1 script");

    // Case-insensitive search by arg ("JOESGUNS") filters to home only
    act(() => {
      if (searchInput) setInputValue(searchInput, "JOESGUNS");
    });
    expect(host.textContent).toContain("home");
    expect(host.textContent).not.toContain("n00dles");

    // Expand home accordion -> worker header shows -t 8 and [PID X]
    const homeAccordionBtn = Array.from(host.querySelectorAll('[role="button"]')).find((el) =>
      el.textContent?.includes("28.80GB / 64.00GB"),
    );
    expect(homeAccordionBtn).toBeDefined();
    act(() => {
      (homeAccordionBtn as HTMLElement | undefined)?.click();
    });
    expect(host.textContent).toContain(`mid-worker.js -t 8 (19.20GB) [PID ${wsHome1.pid}] ["joesguns"]`);

    // Expand worker accordion -> PID row + accessible Kill script button
    const workerBtn = Array.from(host.querySelectorAll('[role="button"]')).find((el) =>
      el.textContent?.includes(`[PID ${wsHome1.pid}]`),
    );
    expect(workerBtn).toBeDefined();
    act(() => {
      (workerBtn as HTMLElement | undefined)?.click();
    });
    expect(host.textContent).toContain("└ PID:");
    const killScriptBtn = host.querySelector<HTMLButtonElement>('button[aria-label="Kill script"]');
    expect(killScriptBtn).not.toBeNull();

    // Zero-RAM server guard: ServerAccordion prints (0.0%) cleanly with no NaN/Infinity
    const zeroHost = document.createElement("div");
    document.body.appendChild(zeroHost);
    try {
      act(() => {
        ReactDOM.render(
          withTheme(
            React.createElement(ServerAccordion, {
              server: n00dles,
              ramUsed: 0,
              maxRam: 0,
              scriptCount: 1,
              filter: "",
              scriptsPerPage: 10,
              startOpen: false,
            }),
          ),
          zeroHost,
        );
      });
      expect(zeroHost.textContent).toContain("0.00GB / 0.00GB (0.0%) · 1 script");
      expect(zeroHost.textContent).not.toContain("NaN");
      expect(zeroHost.textContent).not.toContain("Infinity");
    } finally {
      act(() => {
        ReactDOM.unmountComponentAtNode(zeroHost);
      });
      zeroHost.remove();
    }
  });

  test("U9-B2-3: RecentScriptsPage & RecentErrorsPage show crisp empty states, server+args metadata, and Clear Errors action", () => {
    // 1. RecentScriptsPage empty state
    act(() => {
      ReactDOM.render(withTheme(React.createElement(RecentScriptsPage)), host);
    });
    expect(host.textContent).toContain("No recently killed scripts recorded yet.");

    // Populated RecentScriptAccordion includes server hostname, threads, and args
    const n00dles = GetServerOrThrow("n00dles");
    const path = resolveScriptFilePath("mid-worker.js");
    if (!path) throw new Error("Expected script path");
    n00dles.writeToScriptFile(path, "export async function main(ns) {}");
    const script = n00dles.scripts.get(path);
    if (!script) throw new Error("Expected script on n00dles");
    const rs = new RunningScript(script, 2.4, ["joesguns", 50]);
    rs.threads = 8;
    recentScripts.push({
      id: 1,
      runningScript: rs,
      timeOfDeath: new Date(Date.now() - 5000),
    });

    act(() => {
      ReactDOM.render(withTheme(React.createElement(RecentScriptsPage)), host);
    });
    expect(host.textContent).toContain('n00dles: mid-worker.js -t 8 ["joesguns",50]');

    // 2. RecentErrorsPage empty state
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
      ReactDOM.render(withTheme(React.createElement(RecentErrorsPage)), host);
    });
    expect(host.textContent).toContain("No recent script errors.");

    // Populated RecentErrorsPage shows inspect hint & Clear Errors button that empties ErrorState.Errors
    const errRecord: ErrorRecord = {
      id: 1,
      server: SpecialServers.Home,
      errorType: "RUNTIME ERROR",
      message: "hack: Target server does not exist",
      scriptName: "mid-worker.js",
      pid: 42,
      occurrences: 2,
      time: new Date(),
      unread: true,
      force: false,
    };
    ErrorState.Errors.push(errRecord);
    act(() => {
      ReactDOM.render(withTheme(React.createElement(RecentErrorsPage)), host);
    });
    expect(host.textContent).toContain("Click any error row to inspect its full stack trace.");
    expect(host.textContent).toContain("hack: Target server does not exist");

    const clearBtn = findButtonByText(host, "Clear Errors");
    expect(clearBtn).toBeDefined();
    act(() => {
      clearBtn?.click();
    });
    expect(ErrorState.Errors).toHaveLength(0);
    expect(host.textContent).toContain("No recent script errors.");
  });

  test("U9-B2-4: LogBoxManager cascades default spawn positions, respects moveTail override, shows empty log hint, clears logs via button, and preserves custom ReactNode title & metadata", () => {
    // Pure cascade helper clamps safely on tiny viewports and non-finite inputs
    expect(computeDefaultLogBoxPosition(0, 300, 300)).toEqual({ x: 0, y: 0 });
    expect(computeDefaultLogBoxPosition(Number.NaN, Number.NaN, Number.NaN).x).toBeGreaterThanOrEqual(0);
    const p0 = computeDefaultLogBoxPosition(0, 1440, 900);
    const p1 = computeDefaultLogBoxPosition(1, 1440, 900);
    const p2 = computeDefaultLogBoxPosition(2, 1440, 900);
    expect(p1.x - p0.x).toBe(28);
    expect(p1.y - p0.y).toBe(28);
    expect(p2.x - p1.x).toBe(28);
    expect(p2.y - p1.y).toBe(28);

    const { rs: rs1, ns: ns1 } = spawnWorkerOnServer(SpecialServers.Home, "tail-a.js", 1500, ["joesguns"], 0.01);
    const { rs: rs2 } = spawnWorkerOnServer(SpecialServers.Home, "tail-b.js", 2, ["n00dles"]);
    const { rs: rs3 } = spawnWorkerOnServer(SpecialServers.Home, "tail-c.js", 1, []);

    act(() => {
      ReactDOM.render(withTheme(React.createElement(LogBoxManager, { hidden: false })), host);
    });
    act(() => {
      LogBoxEvents.emit(rs1);
      LogBoxEvents.emit(rs2);
      LogBoxEvents.emit(rs3);
    });

    // All 3 windows spawn at distinct cascaded positions clamped to viewport
    expect(rs1.tailProps).not.toBeNull();
    expect(rs2.tailProps).not.toBeNull();
    expect(rs3.tailProps).not.toBeNull();
    expect(rs2.tailProps?.x).toBeGreaterThan(rs1.tailProps?.x ?? -1);
    expect(rs3.tailProps?.x).toBeGreaterThan(rs2.tailProps?.x ?? -1);

    // Explicit ns.ui.moveTail overrides cascaded coordinates 1:1
    act(() => {
      ns1.ui.moveTail(123, 234, rs1.pid);
    });
    expect(rs1.tailProps?.x).toBe(123);
    expect(rs1.tailProps?.y).toBe(234);

    // Empty log hint renders when logs.length === 0
    expect(host.textContent).toContain("No log output yet — use ns.print() to log here.");

    // Hover metadata encodes Server, PID, formatted Threads, and Status, while custom ReactNode title renders 1:1
    const formattedThreads = formatThreads(1500);
    const metaEl = host.querySelector(`[data-tail-metadata*="PID: ${rs1.pid}"]`);
    expect(metaEl?.getAttribute("data-tail-metadata")).toBe(
      `Server: home | PID: ${rs1.pid} | Threads: ${formattedThreads} | Status: Running`,
    );
    act(() => {
      ns1.ui.setTailTitle(React.createElement("span", { "data-custom-title": "yes" }, "Custom HUD Title"), rs1.pid);
    });
    expect(host.querySelector('[data-custom-title="yes"]')?.textContent).toBe("Custom HUD Title");

    // Logging output replaces empty hint, and clicking Clear logs calls clearLog() and restores empty hint
    act(() => {
      rs1.log("hello from tail-a");
      rs1.tailProps?.rerender();
    });
    expect(host.textContent).toContain("hello from tail-a");

    const clearButtons = host.querySelectorAll<HTMLButtonElement>('button[aria-label="Clear logs"]');
    expect(clearButtons.length).toBe(3);
    act(() => {
      clearButtons[0]?.click();
    });
    expect(rs1.logs).toHaveLength(0);
    expect(host.textContent).not.toContain("hello from tail-a");
    expect(host.textContent).toContain("No log output yet — use ns.print() to log here.");

    // Clicking Stop script updates metadata to Status: Stopped
    const stopButtons = host.querySelectorAll<HTMLButtonElement>('button[title="Stop script"]');
    expect(stopButtons.length).toBe(3);
    act(() => {
      stopButtons[0]?.click();
    });
    const stoppedMetaEl = host.querySelector(`[data-tail-metadata*="PID: ${rs1.pid}"]`);
    expect(stoppedMetaEl?.getAttribute("data-tail-metadata")).toBe(
      `Server: home | PID: ${rs1.pid} | Threads: ${formattedThreads} | Status: Stopped`,
    );
  });

  test("U9-B2-5: computeActiveFleetSummary excludes pre-TOR unreachable darkweb while including post-TOR darkweb and authenticated online Darknet nodes", () => {
    const home = Player.getHomeComputer();
    home.maxRam = 8;
    home.ramUsed = 0;

    // Pre-TOR darkweb: hasAdminRights=true, maxRam=16, purchasedByPlayer=false, serversOnNetwork=[]
    const darkweb = new DarknetServer();
    darkweb.hostname = SpecialServers.DarkWeb;
    darkweb.hasAdminRights = true;
    darkweb.purchasedByPlayer = false;
    darkweb.maxRam = 16;
    darkweb.ramUsed = 0;
    darkweb.serversOnNetwork = [];

    // Non-darkweb Darknet nodes: authenticated online, unauthenticated, and frozen
    const dnetAuthed = new DarknetServer();
    dnetAuthed.hostname = "dnet-authed";
    dnetAuthed.hasAdminRights = true;
    dnetAuthed.purchasedByPlayer = false;
    dnetAuthed.maxRam = 32;
    dnetAuthed.ramUsed = 8;
    dnetAuthed.serversOnNetwork = [];

    const dnetUnauthed = new DarknetServer();
    dnetUnauthed.hostname = "dnet-unauthed";
    dnetUnauthed.hasAdminRights = false;
    dnetUnauthed.purchasedByPlayer = false;
    dnetUnauthed.maxRam = 64;
    dnetUnauthed.ramUsed = 0;
    dnetUnauthed.serversOnNetwork = ["darkweb"];

    const dnetFrozen = new DarknetServer();
    dnetFrozen.hostname = "dnet-frozen";
    dnetFrozen.hasAdminRights = true;
    dnetFrozen.purchasedByPlayer = false;
    dnetFrozen.maxRam = 0;
    dnetFrozen.ramUsed = 0;
    dnetFrozen.serversOnNetwork = ["darkweb"];

    // 1. Fresh BN1 pre-TOR: only home (8GB), pre-TOR darkweb (16GB) MUST be excluded
    const preTor = computeActiveFleetSummary([home, darkweb], 0);
    expect(preTor.totalRam).toBe(8);
    expect(preTor.usedRam).toBe(0);

    // 2. Post-TOR darkweb (connected to home) MUST be included (+16GB -> 24GB)
    darkweb.serversOnNetwork = [SpecialServers.Home];
    const postTor = computeActiveFleetSummary([home, darkweb], 0);
    expect(postTor.totalRam).toBe(24);

    // 3. Authenticated online non-darkweb Darknet node included (+32GB -> 56GB), while unauthenticated & frozen excluded
    const withDarknet = computeActiveFleetSummary([home, darkweb, dnetAuthed, dnetUnauthed, dnetFrozen], 0);
    expect(withDarknet.totalRam).toBe(56);
    expect(withDarknet.usedRam).toBe(8);
  });
});
