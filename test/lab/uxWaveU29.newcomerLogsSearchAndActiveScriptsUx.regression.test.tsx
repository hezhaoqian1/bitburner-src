import React from "react";
import ReactDOM from "react-dom";
import { act, Simulate } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { ToastVariant } from "@enums";
import { Player } from "@player";
import { ErrorModal } from "../../src/ErrorHandling/ErrorModal";
import { ErrorState, type ErrorRecord } from "../../src/ErrorHandling/ErrorState";
import { generateNextPid } from "../../src/Netscript/Pid";
import { recentScripts } from "../../src/Netscript/RecentScripts";
import { WorkerScript } from "../../src/Netscript/WorkerScript";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { NetscriptFunctions } from "../../src/NetscriptFunctions";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { resolveScriptFilePath } from "../../src/Paths/ScriptFilePath";
import { RunningScript } from "../../src/Script/RunningScript";
import { Settings } from "../../src/Settings/Settings";
import { TTheme } from "../../src/Themes/ui/Theme";
import { WorkerScriptAccordion } from "../../src/ui/ActiveScripts/WorkerScriptAccordion";
import { AutoCompleteSearchBox } from "../../src/ui/AutoCompleteSearchBox";
import { LogBoxEvents } from "../../src/ui/React/LogBoxManager";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function withTheme(node: React.ReactElement): React.ReactElement {
  return React.createElement(TTheme, null, node);
}

function must<T>(value: T | null | undefined, label: string): T {
  if (value === null || value === undefined) {
    throw new Error(`Expected ${label} to be present`);
  }
  return value;
}

function findButtonByText(root: ParentNode, match: string | RegExp): HTMLButtonElement | undefined {
  return Array.from(root.querySelectorAll<HTMLButtonElement>("button")).find((btn) => {
    const text = btn.textContent?.trim() ?? "";
    return typeof match === "string" ? text === match : match.test(text);
  });
}

describe("Wave U29 — BN1 First-30-Min Newcomer Fixes: ErrorModal Live Logs, NS API Search Spoiler Leak & WorkerScriptAccordion Safety", () => {
  let host: HTMLDivElement;
  let origSuppressErrorModals: boolean;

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
    recentScripts.length = 0;
    origSuppressErrorModals = Settings.SuppressErrorModals;
    Settings.SuppressErrorModals = false;
    ErrorState.ActiveError = null;
    ErrorState.Errors = [];
    ErrorState.UnreadErrors = 0;

    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    prestigeWorkerScripts();
    recentScripts.length = 0;
    Settings.SuppressErrorModals = origSuppressErrorModals;
    ErrorState.ActiveError = null;
    ErrorState.Errors = [];
    ErrorState.UnreadErrors = 0;
    jest.restoreAllMocks();
  });

  function render(node: React.ReactElement): void {
    act(() => {
      ReactDOM.render(withTheme(node), host);
    });
  }

  test("U29-1: ErrorModal View Script Logs opens logs for still-running workerScripts (not only recentScripts) and falls back cleanly", () => {
    const logSpy = jest.spyOn(LogBoxEvents, "emit").mockImplementation(() => {});
    const snackSpy = jest.spyOn(SnackbarEvents, "emit").mockImplementation(() => {});

    const home = Player.getHomeComputer();
    const path = must(resolveScriptFilePath("live-err.js"), "live-err.js path");
    home.writeToContentFile(path, "export async function main(ns) { await ns.sleep(60000); }");
    const scriptObj = must(home.scripts.get(path), "live-err script");
    const rs = new RunningScript(scriptObj, 1, []);
    const pid = generateNextPid();
    rs.pid = pid;
    const ws = new WorkerScript(rs, pid, NetscriptFunctions);
    workerScripts.set(pid, ws);
    home.runScript(rs);

    const errRecord: ErrorRecord = {
      id: 101,
      server: "home",
      errorType: "RUNTIME",
      message: "Unhandled rejection in live script",
      scriptName: "live-err.js",
      pid,
      occurrences: 1,
      time: new Date(),
      unread: true,
      force: true,
    };
    ErrorState.ActiveError = errRecord;
    ErrorState.Errors = [errRecord];
    ErrorState.UnreadErrors = 1;

    // 1. Script is still alive in workerScripts (recentScripts is empty) -> View Script Logs MUST open its LogBox!
    render(<ErrorModal />);
    act(() => {
      must(findButtonByText(document.body, "View Script Logs"), "View Script Logs button").click();
    });
    expect(logSpy).toHaveBeenCalledTimes(1);
    expect(logSpy).toHaveBeenCalledWith(ws.scriptRef);
    expect(snackSpy).not.toHaveBeenCalled();

    // 2. Reused PID for a DIFFERENT script after soft-reset MUST NOT hijack the wrong live script's logs
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    logSpy.mockClear();
    snackSpy.mockClear();
    const staleReusedPidErr: ErrorRecord = {
      ...errRecord,
      id: 103,
      scriptName: "old-pre-reset.js",
      pid,
      unread: true,
    };
    ErrorState.ActiveError = staleReusedPidErr;
    ErrorState.Errors = [staleReusedPidErr];
    render(<ErrorModal />);
    act(() => {
      must(findButtonByText(document.body, "View Script Logs"), "View Script Logs (reused PID)").click();
    });
    expect(logSpy).not.toHaveBeenCalled();
    expect(snackSpy).toHaveBeenCalledWith(`No active or recent script found with pid ${pid}`, ToastVariant.INFO, 2000);

    // 3. When neither active nor recent -> shows accurate info toast without throwing
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    logSpy.mockClear();
    snackSpy.mockClear();
    workerScripts.delete(pid);
    const missingErr: ErrorRecord = { ...errRecord, id: 102, pid: 99999, unread: true };
    ErrorState.ActiveError = missingErr;
    ErrorState.Errors = [missingErr];
    render(<ErrorModal />);
    act(() => {
      must(findButtonByText(document.body, "View Script Logs"), "View Script Logs (missing)").click();
    });
    expect(logSpy).not.toHaveBeenCalled();
    expect(snackSpy).toHaveBeenCalledWith("No active or recent script found with pid 99999", ToastVariant.INFO, 2000);
  });

  test("U29-2: AutoCompleteSearchBox trims queries, blocks 0-score Stanek spoiler leaks on whitespace/unmatched text, preserves fuzzy match, and keeps Clear tabIndex=-1", () => {
    const suggestions = [
      "bitburner._valueof.md",
      "bitburner.activefragment.id.md",
      "bitburner.activefragment.x.md",
      "bitburner.ns.hack.md",
      "bitburner.ns.weaken.md",
      "bitburner.ns.grow.md",
    ];
    const onSelection = jest.fn();

    render(
      <AutoCompleteSearchBox
        placeholder="Search NS API"
        maxSuggestions={10}
        suggestionList={() => suggestions}
        ignoredTextRegex={/^bitburner\.|\.md$/g}
        onSelection={onSelection}
      />,
    );
    const input = must(
      host.querySelector<HTMLInputElement>('input[placeholder="Search NS API"]'),
      "Search NS API input",
    );

    // 1. Whitespace-only ("   ") MUST NOT produce Stanek / _valueof options
    act(() => {
      input.value = "   ";
      Simulate.change(input);
    });
    const clearBtn = must(
      host.querySelector<HTMLButtonElement>('button[aria-label="Clear search"]'),
      "Clear search btn",
    );
    expect(clearBtn.tabIndex).toBe(-1);
    act(() => {
      Simulate.keyDown(input, { key: "Enter" });
    });
    expect((onSelection.mock.calls[0]?.[2] as string[] | undefined) ?? []).toEqual([]);

    // 2. Completely unmatched ("zzzzz") MUST return [] (zero Stanek spoiler leaks!)
    onSelection.mockClear();
    act(() => {
      input.value = "zzzzz";
      Simulate.change(input);
    });
    act(() => {
      Simulate.keyDown(input, { key: "Enter" });
    });
    expect((onSelection.mock.calls[0]?.[2] as string[] | undefined) ?? []).toEqual([]);

    // 3. Padded exact match ("  hack  ") trims and puts bitburner.ns.hack.md first (and drops 0-score unrelated items)
    onSelection.mockClear();
    act(() => {
      input.value = "  hack  ";
      Simulate.change(input);
    });
    act(() => {
      Simulate.keyDown(input, { key: "Enter" });
    });
    const hackOpts = (onSelection.mock.calls[0]?.[2] as string[] | undefined) ?? [];
    expect(hackOpts[0]).toBe("bitburner.ns.hack.md");
    expect(hackOpts).not.toContain("bitburner._valueof.md");
    expect(hackOpts).not.toContain("bitburner.ns.grow.md");

    // 4. Fuzzy typo ("weken") still suggests bitburner.ns.weaken.md (score > 0)
    onSelection.mockClear();
    act(() => {
      input.value = "weken";
      Simulate.change(input);
    });
    act(() => {
      Simulate.keyDown(input, { key: "Enter" });
    });
    const fuzzyOpts = (onSelection.mock.calls[0]?.[2] as string[] | undefined) ?? [];
    expect(fuzzyOpts).toContain("bitburner.ns.weaken.md");
    expect(fuzzyOpts).not.toContain("bitburner._valueof.md");
  });

  test("U29-3: WorkerScriptAccordion exposes aria-expanded, handles BigInt/empty args cleanly, and guards NaN/Infinity/tiny-time stats", () => {
    const home = Player.getHomeComputer();
    const path = must(resolveScriptFilePath("starter.js"), "starter.js path");
    home.writeToContentFile(path, "export async function main(ns) { await ns.sleep(60000); }");
    const scriptObj = must(home.scripts.get(path), "starter script");

    // 1. Empty args: aria-expanded toggles and expanded panel shows "└ Args: []" (not truncated "└ Args: ")
    const emptyRs = new RunningScript(scriptObj, 1, []);
    emptyRs.pid = generateNextPid();
    emptyRs.onlineRunningTime = 1e-320; // would overflow onlineMps to Infinity if unguarded!
    emptyRs.onlineMoneyMade = 1e100;
    emptyRs.onlineExpGained = Number.NaN;
    emptyRs.offlineRunningTime = Number.POSITIVE_INFINITY;
    emptyRs.offlineMoneyMade = Number.NaN;
    emptyRs.offlineExpGained = Number.NEGATIVE_INFINITY;
    const emptyWs = new WorkerScript(emptyRs, emptyRs.pid, NetscriptFunctions);

    render(
      <WorkerScriptAccordion
        workerScript={emptyWs}
        pid={emptyWs.pid}
        filename={emptyWs.name}
        ramUsage={emptyRs.ramUsage}
        threads={emptyRs.threads}
        args={emptyRs.args}
      />,
    );
    const header = must(host.querySelector<HTMLElement>("[aria-expanded]"), "WorkerScriptAccordion header");
    expect(header.getAttribute("aria-expanded")).toBe("false");
    act(() => {
      header.click();
    });
    expect(header.getAttribute("aria-expanded")).toBe("true");
    expect(host.textContent).toContain("└ Args: []");
    expect(host.textContent).not.toContain("NaN");
    expect(host.textContent).not.toContain("Infinity");

    // 2. BigInt args MUST NOT crash JSON.stringify
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    const bigRs = new RunningScript(scriptObj, 1, []);
    (bigRs.args as unknown[]).push(BigInt("9007199254740993"));
    bigRs.pid = generateNextPid();
    const bigWs = new WorkerScript(bigRs, bigRs.pid, NetscriptFunctions);

    expect(() =>
      render(
        <WorkerScriptAccordion
          workerScript={bigWs}
          pid={bigWs.pid}
          filename={bigWs.name}
          ramUsage={bigRs.ramUsage}
          threads={bigRs.threads}
          args={bigRs.args}
        />,
      ),
    ).not.toThrow();
    expect(host.textContent).toContain("9007199254740993");
  });
});
