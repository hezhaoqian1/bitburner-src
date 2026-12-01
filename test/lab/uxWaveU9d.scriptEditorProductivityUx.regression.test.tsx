import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import type { editor as MonacoEditorNS, Position } from "monaco-editor";
import { AugmentationName, ToastVariant } from "@enums";
import { Player } from "@player";
import { Augmentations } from "../../src/Augmentation/Augmentations";
import { getAllPrereqsInSet } from "../../src/Augmentation/augmentationPlanning";
import { ITutorial, iTutorialSteps } from "../../src/InteractiveTutorial";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { resolveScriptFilePath } from "../../src/Paths/ScriptFilePath";
import { resolveTextFilePath } from "../../src/Paths/TextFilePath";
import { RamCalculationErrorCode } from "../../src/Script/RamCalculationErrorCodes";
import { openScripts } from "../../src/ScriptEditor/EditorData";
import { NoOpenScripts } from "../../src/ScriptEditor/ui/NoOpenScripts";
import { OpenScript } from "../../src/ScriptEditor/ui/OpenScript";
import { ScriptEditorContextProvider, useScriptEditorContext } from "../../src/ScriptEditor/ui/ScriptEditorContext";
import { getEditorServerAccessError, resolveEditorTargetServer } from "../../src/ScriptEditor/ui/ScriptEditorRoot";
import {
  DEFAULT_NEW_SCRIPT_TEMPLATE,
  DEFAULT_NEW_TS_SCRIPT_TEMPLATE,
  formatEditorRunCommand,
  launchScriptFromEditor,
  parseEditorRunArgs,
} from "../../src/ScriptEditor/ui/scriptEditorHelpers";
import { StatusBar } from "../../src/ScriptEditor/ui/StatusBar";
import { Toolbar } from "../../src/ScriptEditor/ui/Toolbar";
import { AddToAllServers, DeleteServer, GetServer } from "../../src/Server/AllServers";
import { DarknetServer } from "../../src/Server/DarknetServer";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Settings } from "../../src/Settings/Settings";
import { TTheme } from "../../src/Themes/ui/Theme";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import { Page, Router } from "../../src/ui/Router";
import { roundToTwo } from "../../src/utils/helpers/roundToTwo";
import { FileType, parseAST } from "../../src/utils/ScriptTransformer";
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

function makeOpenScript(hostname: string, filename: string, code: string): OpenScript {
  const path = resolveScriptFilePath(filename) ?? resolveTextFilePath(filename);
  if (!path) {
    throw new Error(`Invalid test path: ${filename}`);
  }
  return new OpenScript(
    path,
    code,
    hostname,
    { lineNumber: 1, column: 1 } as Position,
    {} as MonacoEditorNS.ITextModel,
    false,
  );
}

interface ToolbarHarnessProps {
  currentScript: OpenScript | null;
  onRun: (threads?: number, args?: (string | number | boolean)[]) => Promise<void>;
  setupContext?: (ctx: ReturnType<typeof useScriptEditorContext>) => void;
}

function ToolbarContextSeeder({
  setupContext,
  children,
}: {
  setupContext?: (ctx: ReturnType<typeof useScriptEditorContext>) => void;
  children: React.ReactNode;
}): React.ReactElement {
  const ctx = useScriptEditorContext();
  const seededRef = React.useRef(false);
  React.useEffect(() => {
    if (!seededRef.current && setupContext) {
      seededRef.current = true;
      setupContext(ctx);
    }
  }, [ctx, setupContext]);
  return <>{children}</>;
}

function ToolbarHarness({ currentScript, onRun, setupContext }: ToolbarHarnessProps): React.ReactElement {
  return (
    <ScriptEditorContextProvider>
      <ToolbarContextSeeder setupContext={setupContext}>
        <Toolbar
          editor={null}
          currentScript={currentScript}
          onSave={() => Promise.resolve()}
          onRun={onRun}
          onBeautify={() => Promise.resolve()}
        />
      </ToolbarContextSeeder>
    </ScriptEditorContextProvider>
  );
}

describe("Wave U9-B1 — Script Editor Productivity, Empty Hub, RAM Breakdown, Run..., StatusBar Cleanup & Cycle Guard", () => {
  let host: HTMLDivElement;
  let origTutorialStep: iTutorialSteps;
  let origTutorialRunning: boolean;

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
    origTutorialStep = ITutorial.currStep;
    origTutorialRunning = ITutorial.isRunning;
    ITutorial.isRunning = false;
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    prestigeWorkerScripts();
    ITutorial.currStep = origTutorialStep;
    ITutorial.isRunning = origTutorialRunning;
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test("getAllPrereqsInSet terminates cleanly when external prerequisite nodes outside inSet form a cycle", () => {
    const augA = Augmentations[AugmentationName.BitWire];
    const augB = Augmentations[AugmentationName.SynapticEnhancement];
    const augC = Augmentations[AugmentationName.WiredReflexes];
    const origA = augA.prereqs.slice();
    const origB = augB.prereqs.slice();
    const origC = augC.prereqs.slice();
    try {
      // Create external cycle outside inSet: BitWire -> SynapticEnhancement -> WiredReflexes -> SynapticEnhancement
      augA.prereqs = [AugmentationName.SynapticEnhancement];
      augB.prereqs = [AugmentationName.WiredReflexes];
      augC.prereqs = [AugmentationName.SynapticEnhancement];

      const inSet = new Set<AugmentationName>([AugmentationName.BitWire]);
      const prereqs = getAllPrereqsInSet(AugmentationName.BitWire, inSet);
      expect(prereqs.size).toBe(0);
    } finally {
      augA.prereqs = origA;
      augB.prereqs = origB;
      augC.prereqs = origC;
    }
  });

  test("NoOpenScripts lists home & remote scripts, opens on click, creates & seeds new scripts, guards invalid/existing filenames, and navigates to Terminal", () => {
    const home = Player.getHomeComputer();
    const existingPath = resolveScriptFilePath("existing-helper.js");
    const remotePath = resolveScriptFilePath("remote-worker.js");
    if (!existingPath || !remotePath) {
      throw new Error("Expected script paths to resolve");
    }
    const existingCustomCode = 'export async function main(ns) { ns.tprint("keep-me"); }';
    home.writeToScriptFile(existingPath, existingCustomCode);

    // Connect to n00dles with a remote script so remote section appears cleanly
    const n00dles = GetServer("n00dles");
    if (!n00dles) {
      throw new Error("Expected n00dles server");
    }
    n00dles.writeToScriptFile(remotePath, "export async function main(ns) { await ns.sleep(1000); }");
    Player.currentServer = "n00dles";

    const openSpy = jest.fn();
    const routerSpy = jest.spyOn(Router, "toPage").mockImplementation(() => {});

    act(() => {
      ReactDOM.render(withTheme(React.createElement(NoOpenScripts, { onOpenFile: openSpy })), host);
    });

    // Lists existing home script with RAM + remote server script clearly labeled
    expect(host.textContent).toContain("existing-helper.js");
    expect(host.textContent).toContain("1.60GB");
    expect(host.textContent).toContain("Scripts on n00dles");
    expect(host.textContent).toContain("remote-worker.js");

    // Clicking existing home script opens via callback (never calls Router.toPage)
    const homeRow = Array.from(host.querySelectorAll('[role="button"]')).find((el) =>
      el.textContent?.includes("existing-helper.js"),
    );
    expect(homeRow).toBeDefined();
    act(() => {
      (homeRow as HTMLElement | undefined)?.click();
    });
    expect(openSpy).toHaveBeenCalledWith(SpecialServers.Home, existingPath);
    expect(routerSpy).not.toHaveBeenCalled();

    // Invalid filename shows inline error and does not open
    openSpy.mockClear();
    const input = host.querySelector<HTMLInputElement>('input[placeholder="e.g. hack-manager.js"]');
    const createBtn = Array.from(host.querySelectorAll("button")).find((b) => b.textContent === "Create & Open");
    expect(input).not.toBeNull();
    expect(createBtn).toBeDefined();

    act(() => {
      if (input) setInputValue(input, "bad-no-ext");
    });
    act(() => {
      createBtn?.click();
    });
    expect(host.textContent).toContain("Invalid filename or extension");
    expect(openSpy).not.toHaveBeenCalled();

    // Legacy .script file is rejected cleanly with deprecation message
    act(() => {
      if (input) setInputValue(input, "old-legacy.script");
    });
    act(() => {
      createBtn?.click();
    });
    expect(host.textContent).toContain("Legacy .script files are deprecated");
    expect(openSpy).not.toHaveBeenCalled();

    // Typing an already-existing filename opens it WITHOUT wiping its existing content
    act(() => {
      if (input) setInputValue(input, "existing-helper.js");
    });
    act(() => {
      createBtn?.click();
    });
    expect(home.scripts.get(existingPath)?.code).toBe(existingCustomCode);
    expect(openSpy).toHaveBeenCalledWith(SpecialServers.Home, existingPath, existingCustomCode);

    // Creating a brand-new .js script writes DEFAULT_NEW_SCRIPT_TEMPLATE and opens via callback
    openSpy.mockClear();
    act(() => {
      if (input) setInputValue(input, "brand-new.js");
    });
    act(() => {
      createBtn?.click();
    });
    const newPath = resolveScriptFilePath("brand-new.js");
    if (!newPath) throw new Error("Expected new path");
    expect(home.scripts.get(newPath)?.code).toBe(DEFAULT_NEW_SCRIPT_TEMPLATE);
    expect(openSpy).toHaveBeenCalledWith(SpecialServers.Home, newPath, DEFAULT_NEW_SCRIPT_TEMPLATE);

    // Creating a brand-new .ts script writes typed TypeScript template (`ns: NS`) and supports Enter-key submission
    openSpy.mockClear();
    act(() => {
      if (input) setInputValue(input, "typed-manager.ts");
    });
    act(() => {
      input?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    const tsPath = resolveScriptFilePath("typed-manager.ts");
    if (!tsPath) throw new Error("Expected typed-manager.ts path");
    expect(home.scripts.get(tsPath)?.code).toBe(DEFAULT_NEW_TS_SCRIPT_TEMPLATE);
    expect(home.scripts.get(tsPath)?.code).toContain("export async function main(ns: NS)");
    expect(openSpy).toHaveBeenCalledWith(SpecialServers.Home, tsPath, DEFAULT_NEW_TS_SCRIPT_TEMPLATE);

    // Creating a .txt file creates an empty text file (not JS template) and opens via callback
    openSpy.mockClear();
    act(() => {
      if (input) setInputValue(input, "notes.txt");
    });
    act(() => {
      createBtn?.click();
    });
    const txtPath = resolveTextFilePath("notes.txt");
    if (!txtPath) throw new Error("Expected notes.txt path");
    expect(home.textFiles.get(txtPath)?.text).toBe("");
    expect(openSpy).toHaveBeenCalledWith(SpecialServers.Home, txtPath, "");

    // Go to Terminal navigates cleanly
    const terminalBtn = Array.from(host.querySelectorAll("button")).find((b) => b.textContent === "Go to Terminal");
    expect(terminalBtn).toBeDefined();
    act(() => {
      terminalBtn?.click();
    });
    expect(routerSpy).toHaveBeenCalledWith(Page.Terminal);
  });

  test("parseEditorRunArgs, formatEditorRunCommand, and launchScriptFromEditor support custom threads & args while preserving default 1-thread compatibility", () => {
    expect(parseEditorRunArgs("")).toStrictEqual([]);
    expect(parseEditorRunArgs("   ")).toStrictEqual([]);
    expect(parseEditorRunArgs('joesguns 100 true false "my arg" \'two words\' "42"')).toStrictEqual([
      "joesguns",
      100,
      true,
      false,
      "my arg",
      "two words",
      "42",
    ]);
    expect(formatEditorRunCommand("hack.js", 8, ["joesguns", 100, "my arg", "42", "true", "a;b"])).toBe(
      'run hack.js -t 8 joesguns 100 "my arg" "42" "true" "a;b"',
    );

    const home = Player.getHomeComputer();
    home.maxRam = 32;
    home.ramUsed = 0;
    const scriptPath = resolveScriptFilePath("u9-custom-run.js");
    if (!scriptPath) throw new Error("Expected script path");
    home.writeToScriptFile(scriptPath, "export async function main(ns) { await ns.sleep(60000); }");
    const singleRamUsage = home.scripts.get(scriptPath)?.getRamUsage(home.scripts) ?? 0;
    expect(singleRamUsage).toBeGreaterThan(0);

    const toasts: Array<{ msg: string; variant: ToastVariant }> = [];
    const unsub = SnackbarEvents.subscribe((msg, variant) => {
      toasts.push({ msg: typeof msg === "string" ? msg : "", variant });
    });

    try {
      // Custom threads + args: verify real runningScript.threads === 4, args, AND reserved server RAM === roundToTwo(4 * singleRamUsage)!
      const pidCustom = launchScriptFromEditor(home, scriptPath, 4, ["joesguns", 50]);
      expect(pidCustom).toBeGreaterThan(0);
      const launchedWorker = workerScripts.get(pidCustom);
      expect(launchedWorker).toBeDefined();
      expect(launchedWorker?.scriptRef.threads).toBe(4);
      expect(launchedWorker?.scriptRef.args).toStrictEqual(["joesguns", 50]);
      expect(home.ramUsed).toBeCloseTo(roundToTwo(4 * singleRamUsage), 5);
      expect(toasts).toHaveLength(1);
      expect(toasts[0].variant).toBe(ToastVariant.SUCCESS);
      expect(toasts[0].msg).toContain("4 threads");
      expect(toasts[0].msg).toContain('["joesguns",50]');

      // Backward-compatible 2-arg default call
      const pidDefault = launchScriptFromEditor(home, scriptPath);
      expect(pidDefault).toBeGreaterThan(0);
      expect(workerScripts.get(pidDefault)?.scriptRef.threads).toBe(1);
      expect(home.ramUsed).toBeCloseTo(roundToTwo(5 * singleRamUsage), 5);
      expect(toasts[1].msg).toContain("1 thread");
      expect(toasts[1].msg).toContain("-t <N>");

      // Invalid threads (0 or negative) rejected cleanly
      expect(launchScriptFromEditor(home, scriptPath, 0, [])).toBe(0);
    } finally {
      unsub();
    }
  });

  test("Toolbar RAM button uses error color on syntax error, RAM Breakdown modal shows Total RAM + thread capacity + 25GB dom warning without table-blocking tooltip", () => {
    const home = Player.getHomeComputer();
    home.maxRam = 64;
    home.ramUsed = 12;
    const domPath = resolveScriptFilePath("dom-check.js");
    if (!domPath) throw new Error("Expected dom-check.js path");
    const domCode = "export async function main(ns) { const d = document; await ns.hack('n00dles'); }";
    home.writeToScriptFile(domPath, domCode);
    const openScript = makeOpenScript(SpecialServers.Home, "dom-check.js", domCode);

    // 1. Real RAM calculation with `document` (25GB dom spike)
    act(() => {
      ReactDOM.render(
        withTheme(
          React.createElement(ToolbarHarness, {
            currentScript: openScript,
            onRun: () => Promise.resolve(),
            setupContext: (ctx) => {
              const ast = parseAST(domPath, SpecialServers.Home, domCode, FileType.JS);
              ctx.updateRAM(ast, domPath, home);
            },
          }),
        ),
        host,
      );
    });

    const ramBtn = Array.from(host.querySelectorAll("button")).find((b) => b.textContent?.startsWith("RAM:"));
    expect(ramBtn).toBeDefined();
    expect(ramBtn?.textContent).toContain("26.70GB");

    act(() => {
      ramBtn?.click();
    });

    const modal = document.body.querySelector(".MuiModal-root");
    expect(modal).not.toBeNull();
    const modalText = modal?.textContent ?? "";
    expect(modalText).toContain("RAM Breakdown — home:/dom-check.js");
    expect(modalText).toContain("Total RAM");
    expect(modalText).toContain("26.70GB");
    expect(modalText).toContain("Warning: Referencing 'window' or 'document' adds 25.00GB static RAM per thread each.");
    // Free RAM = 52GB / 26.70GB = 1 thread now; max RAM = 64GB / 26.70GB = 2 threads max
    expect(modalText).toContain("Server home: 52.00GB free / 64.00GB max -> fits 1 thread now (2 max)");
    // Table is NOT wrapped in a tooltip (no aria-label / data-mui-internal-clone-element tooltip wrapper on <table>)
    const table = modal?.querySelector("table");
    expect(table?.getAttribute("aria-label")).toBeNull();

    // 2. Syntax error styles RAM button with MUI error color class
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    act(() => {
      ReactDOM.render(
        withTheme(
          React.createElement(ToolbarHarness, {
            currentScript: openScript,
            onRun: () => Promise.resolve(),
            setupContext: (ctx) => {
              ctx.showRAMError({
                errorCode: RamCalculationErrorCode.SyntaxError,
                errorMessage: "Unexpected token",
              });
            },
          }),
        ),
        host,
      );
    });

    const errRamBtn = Array.from(host.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("RAM: Syntax Error"),
    );
    expect(errRamBtn).toBeDefined();
    expect(errRamBtn?.className).toContain("MuiButton-textError");
  });

  test("Toolbar Run... modal supports Max threads, custom arguments, live preview, Cancel, Launch, and Tutorial Step 17 guard", () => {
    const home = Player.getHomeComputer();
    home.maxRam = 16;
    home.ramUsed = 0;
    const scriptPath = resolveScriptFilePath("manager.js");
    if (!scriptPath) throw new Error("Expected manager.js path");
    const code = "export async function main(ns) { await ns.sleep(1000); }";
    home.writeToScriptFile(scriptPath, code);
    const openScript = makeOpenScript(SpecialServers.Home, "manager.js", code);
    const onRunSpy = jest.fn(() => Promise.resolve());

    act(() => {
      ReactDOM.render(
        withTheme(
          React.createElement(ToolbarHarness, {
            currentScript: openScript,
            onRun: onRunSpy,
            setupContext: (ctx) => {
              const ast = parseAST(scriptPath, SpecialServers.Home, code, FileType.JS);
              ctx.updateRAM(ast, scriptPath, home);
            },
          }),
        ),
        host,
      );
    });

    // Click Run... to open custom run modal
    const runEllipsisBtn = Array.from(host.querySelectorAll("button")).find((b) => b.textContent === "Run...");
    expect(runEllipsisBtn).toBeDefined();
    expect(runEllipsisBtn?.disabled).toBe(false);

    act(() => {
      runEllipsisBtn?.click();
    });

    const modal = document.body.querySelector(".MuiModal-root");
    expect(modal).not.toBeNull();
    // 16GB / 1.60GB = 10 max threads
    const maxBtn = Array.from(modal?.querySelectorAll("button") ?? []).find((b) => b.textContent === "Max (10)");
    expect(maxBtn).toBeDefined();
    expect(maxBtn?.disabled).toBe(false);

    act(() => {
      maxBtn?.click();
    });

    const argsInput = modal?.querySelector<HTMLInputElement>('input[placeholder*="joesguns"]');
    expect(argsInput).not.toBeNull();
    act(() => {
      if (argsInput) setInputValue(argsInput, 'joesguns 100 "my arg"');
    });

    expect(modal?.textContent).toContain('Preview: run manager.js -t 10 joesguns 100 "my arg"');

    // Click Run inside modal -> invokes onRun(10, ["joesguns", 100, "my arg"])
    const modalRunBtn = Array.from(modal?.querySelectorAll("button") ?? []).find((b) => b.textContent === "Run");
    expect(modalRunBtn?.disabled).toBe(false);
    act(() => {
      modalRunBtn?.click();
    });
    expect(onRunSpy).toHaveBeenCalledWith(10, ["joesguns", 100, "my arg"]);

    // During Tutorial Step 17, Run... is disabled cleanly
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    ITutorial.isRunning = true;
    ITutorial.currStep = iTutorialSteps.ScriptEditorEditAndSave;
    act(() => {
      ReactDOM.render(
        withTheme(
          React.createElement(ToolbarHarness, {
            currentScript: openScript,
            onRun: onRunSpy,
          }),
        ),
        host,
      );
    });
    const tutorialRunEllipsis = Array.from(host.querySelectorAll("button")).find((b) => b.textContent === "Run...");
    expect(tutorialRunEllipsis?.disabled).toBe(true);

    // Non-script file (.txt) also disables Run...
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    ITutorial.isRunning = false;
    const txtScript = makeOpenScript(SpecialServers.Home, "notes.txt", "hello");
    act(() => {
      ReactDOM.render(
        withTheme(
          React.createElement(ToolbarHarness, {
            currentScript: txtScript,
            onRun: onRunSpy,
          }),
        ),
        host,
      );
    });
    const txtRunEllipsis = Array.from(host.querySelectorAll("button")).find((b) => b.textContent === "Run...");
    expect(txtRunEllipsis?.disabled).toBe(true);
    expect(Settings.theme.primary).toBeDefined();
  });

  test("Toolbar & ScriptEditorContext round IEEE-754 RAM accurately (2.00GB on 16GB -> 8 threads; 1.60GB on 4.80GB free -> Max (3))", () => {
    const home = Player.getHomeComputer();

    // 1. Real 2.00GB script (1.6 + 0.1 + 0.15 + 0.15 = 2.0000000000000004 in IEEE-754) on 16GB -> MUST fit 8 threads now (8 max) and Max (8)!
    home.maxRam = 16;
    home.ramUsed = 0;
    const hgwPath = resolveScriptFilePath("hgw-ieee.js");
    if (!hgwPath) throw new Error("Expected hgw-ieee.js path");
    const hgwCode =
      'export async function main(ns) { await ns.hack("n00dles"); await ns.grow("n00dles"); await ns.weaken("n00dles"); }';
    home.writeToScriptFile(hgwPath, hgwCode);
    const hgwScript = makeOpenScript(SpecialServers.Home, "hgw-ieee.js", hgwCode);

    act(() => {
      ReactDOM.render(
        withTheme(
          React.createElement(ToolbarHarness, {
            currentScript: hgwScript,
            onRun: () => Promise.resolve(),
            setupContext: (ctx) => {
              const ast = parseAST(hgwPath, SpecialServers.Home, hgwCode, FileType.JS);
              ctx.updateRAM(ast, hgwPath, home);
            },
          }),
        ),
        host,
      );
    });

    const ramBtn = Array.from(host.querySelectorAll("button")).find((b) => b.textContent?.startsWith("RAM:"));
    act(() => {
      ramBtn?.click();
    });
    const ramModalText = document.body.querySelector(".MuiModal-root")?.textContent ?? "";
    expect(ramModalText).toContain("Server home: 16.00GB free / 16.00GB max -> fits 8 threads now (8 max)");
    const closeRamBtn = Array.from(document.body.querySelectorAll(".MuiModal-root button")).find(
      (b) => b.textContent === "Close",
    );
    act(() => {
      (closeRamBtn as HTMLButtonElement | undefined)?.click();
    });

    const runEllipsisBtn = Array.from(host.querySelectorAll("button")).find((b) => b.textContent === "Run...");
    act(() => {
      runEllipsisBtn?.click();
    });
    expect(document.body.textContent).toContain("Max (8)");

    // 2. 1.60GB script with 4.80GB free RAM (16 - 11.2 = 4.8; 4.8 / 1.6 = 2.9999999999999996 in IEEE-754) -> MUST offer Max (3)!
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    home.maxRam = 16;
    home.ramUsed = 11.2;
    const basePath = resolveScriptFilePath("base-ieee.js");
    if (!basePath) throw new Error("Expected base-ieee.js path");
    const baseCode = "export async function main(ns) { await ns.sleep(1000); }";
    home.writeToScriptFile(basePath, baseCode);
    const baseScript = makeOpenScript(SpecialServers.Home, "base-ieee.js", baseCode);

    act(() => {
      ReactDOM.render(
        withTheme(
          React.createElement(ToolbarHarness, {
            currentScript: baseScript,
            onRun: () => Promise.resolve(),
            setupContext: (ctx) => {
              const ast = parseAST(basePath, SpecialServers.Home, baseCode, FileType.JS);
              ctx.updateRAM(ast, basePath, home);
            },
          }),
        ),
        host,
      );
    });

    const runEllipsisBtn2 = Array.from(host.querySelectorAll("button")).find((b) => b.textContent === "Run...");
    act(() => {
      runEllipsisBtn2?.click();
    });
    const max3Btn = Array.from(document.body.querySelectorAll(".MuiModal-root button")).find(
      (b) => b.textContent === "Max (3)",
    );
    expect(max3Btn).toBeDefined();
    expect((max3Btn as HTMLButtonElement | undefined)?.disabled).toBe(false);
  });

  test("Vim StatusBar replaces pending notification timers and clears timer on clear() without firing rerender after unmount", () => {
    jest.useFakeTimers();
    const nodeRef: React.MutableRefObject<React.ReactElement | null> = { current: null };
    const fakeEditor = { focus: jest.fn() } as unknown as MonacoEditorNS.IStandaloneCodeEditor;
    const rerenderSpy = jest.fn();

    const statusBar = new StatusBar(nodeRef, fakeEditor, rerenderSpy);
    rerenderSpy.mockClear();

    const firstEl = document.createElement("span");
    firstEl.innerText = "First notification";
    statusBar.showNotification(firstEl);
    expect(rerenderSpy).toHaveBeenCalledTimes(1);

    // Second notification after 2s cancels the first timer (so advancing 3s must NOT clear the second notification!)
    jest.advanceTimersByTime(2000);
    const secondEl = document.createElement("span");
    secondEl.innerText = "Second notification";
    statusBar.showNotification(secondEl);
    expect(rerenderSpy).toHaveBeenCalledTimes(2);

    jest.advanceTimersByTime(3000);
    expect(statusBar.notification).toBe("Second notification");
    expect(rerenderSpy).toHaveBeenCalledTimes(2);

    // Clearing statusBar cancels pending timeout so advancing 10s fires 0 extra rerenders
    statusBar.clear();
    expect(nodeRef.current).toBeNull();
    jest.advanceTimersByTime(10000);
    expect(rerenderSpy).toHaveBeenCalledTimes(2);
  });

  test("Darknet auth/freeze guard: NoOpenScripts & editor server guard block unauthenticated/frozen non-darkweb Darknet servers and missing servers while allowing authenticated Darknet & darkweb", () => {
    const dialogSpy = jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    const openSpy = jest.fn();

    const dnet = new DarknetServer();
    dnet.hostname = "dnet-u9b1-guard";
    dnet.maxRam = 16;
    dnet.hasAdminRights = false;
    const secretPath = resolveScriptFilePath("dnet-secret.js");
    const darkwebPath = resolveScriptFilePath("darkweb-note.js");
    if (!secretPath || !darkwebPath) {
      throw new Error("Expected script paths to resolve");
    }
    dnet.writeToScriptFile(secretPath, "export async function main(ns) { ns.tprint('secret'); }");

    const hadDarkweb = GetServer(SpecialServers.DarkWeb);
    const darkweb = hadDarkweb instanceof DarknetServer ? hadDarkweb : new DarknetServer();
    if (!(hadDarkweb instanceof DarknetServer)) {
      darkweb.hostname = SpecialServers.DarkWeb;
      darkweb.maxRam = 0;
      darkweb.hasAdminRights = false;
      AddToAllServers(darkweb);
    }
    darkweb.writeToScriptFile(darkwebPath, "export async function main(ns) { ns.tprint('darkweb'); }");

    AddToAllServers(dnet);
    const savedOpenCount = openScripts.length;

    try {
      // 1. Unauthenticated non-darkweb DarknetServer: NoOpenScripts hides scripts, server guard blocks opening
      Player.currentServer = dnet.hostname;
      act(() => {
        ReactDOM.render(withTheme(React.createElement(NoOpenScripts, { onOpenFile: openSpy })), host);
      });
      expect(host.textContent).not.toContain(`Scripts on ${dnet.hostname}`);
      expect(host.textContent).not.toContain("dnet-secret.js");

      dialogSpy.mockClear();
      expect(getEditorServerAccessError(dnet, dnet.hostname)).toBe(
        `Darknet server '${dnet.hostname}' requires authentication first.`,
      );
      expect(resolveEditorTargetServer(dnet.hostname)).toBeNull();
      expect(dialogSpy).toHaveBeenCalledWith(`Darknet server '${dnet.hostname}' requires authentication first.`);
      expect(openScripts).toHaveLength(savedOpenCount);

      // 2. Frozen non-darkweb DarknetServer (hasAdminRights=true, maxRam=0): NoOpenScripts hides scripts, guard blocks opening
      dnet.hasAdminRights = true;
      dnet.maxRam = 0;
      act(() => {
        ReactDOM.render(withTheme(React.createElement(NoOpenScripts, { onOpenFile: openSpy })), host);
      });
      expect(host.textContent).not.toContain(`Scripts on ${dnet.hostname}`);
      expect(host.textContent).not.toContain("dnet-secret.js");

      dialogSpy.mockClear();
      expect(getEditorServerAccessError(dnet, dnet.hostname)).toBe(
        `Darknet server '${dnet.hostname}' is frozen or offline.`,
      );
      expect(resolveEditorTargetServer(dnet.hostname)).toBeNull();
      expect(dialogSpy).toHaveBeenCalledWith(`Darknet server '${dnet.hostname}' is frozen or offline.`);
      expect(openScripts).toHaveLength(savedOpenCount);

      // 3. Authenticated online DarknetServer (hasAdminRights=true, maxRam=16): listed and openable normally
      dnet.maxRam = 16;
      act(() => {
        ReactDOM.render(withTheme(React.createElement(NoOpenScripts, { onOpenFile: openSpy })), host);
      });
      expect(host.textContent).toContain(`Scripts on ${dnet.hostname}`);
      expect(host.textContent).toContain("dnet-secret.js");

      dialogSpy.mockClear();
      expect(getEditorServerAccessError(dnet, dnet.hostname)).toBeNull();
      expect(resolveEditorTargetServer(dnet.hostname)).toBe(dnet);
      expect(dialogSpy).not.toHaveBeenCalled();

      const dnetRow = Array.from(host.querySelectorAll('[role="button"]')).find((el) =>
        el.textContent?.includes("dnet-secret.js"),
      );
      expect(dnetRow).toBeDefined();
      act(() => {
        (dnetRow as HTMLElement | undefined)?.click();
      });
      expect(openSpy).toHaveBeenCalledWith(dnet.hostname, secretPath);

      // 4. SpecialServers.DarkWeb (darkweb): exempted from non-darkweb Darknet auth/freeze block
      openSpy.mockClear();
      Player.currentServer = SpecialServers.DarkWeb;
      act(() => {
        ReactDOM.render(withTheme(React.createElement(NoOpenScripts, { onOpenFile: openSpy })), host);
      });
      expect(host.textContent).toContain(`Scripts on ${SpecialServers.DarkWeb}`);
      expect(host.textContent).toContain("darkweb-note.js");

      dialogSpy.mockClear();
      expect(getEditorServerAccessError(darkweb, SpecialServers.DarkWeb)).toBeNull();
      expect(resolveEditorTargetServer(SpecialServers.DarkWeb)).toBe(darkweb);
      expect(dialogSpy).not.toHaveBeenCalled();

      // 5. Missing server (server === null): rejected cleanly without opening a tab
      dialogSpy.mockClear();
      expect(getEditorServerAccessError(null, "ghost-server")).toBe("Server ghost-server does not exist.");
      expect(resolveEditorTargetServer("ghost-server")).toBeNull();
      expect(dialogSpy).toHaveBeenCalledWith("Server ghost-server does not exist.");
      expect(openScripts).toHaveLength(savedOpenCount);
    } finally {
      Player.currentServer = SpecialServers.Home;
      DeleteServer(dnet.hostname);
      if (!(hadDarkweb instanceof DarknetServer)) {
        DeleteServer(SpecialServers.DarkWeb);
      } else {
        darkweb.scripts.delete(darkwebPath);
      }
    }
  });
});
