import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { TTheme } from "../../src/Themes/ui/Theme";
import { Player } from "@player";
import { ToastVariant } from "@enums";
import { HacknetNode } from "../../src/Hacknet/HacknetNode";
import { ITutorial, iTutorialSteps } from "../../src/InteractiveTutorial";
import { InteractiveTutorialRoot } from "../../src/ui/InteractiveTutorial/InteractiveTutorialRoot";
import { launchScriptFromEditor, validateTutorialN00dlesScript } from "../../src/ScriptEditor/ui/scriptEditorHelpers";
import { resolveScriptFilePath } from "../../src/Paths/ScriptFilePath";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import { AlertEvents } from "../../src/ui/React/AlertManager";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function withTheme(node: React.ReactElement): React.ReactElement {
  return React.createElement(TTheme, null, node);
}

describe("Wave U3 — Tutorial Editor Overlap, Resilient Validation, Editor Run Feedback & Honest Hacknet Step", () => {
  let host: HTMLDivElement;
  let origTutorialStep: iTutorialSteps;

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
    origTutorialStep = ITutorial.currStep;
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    prestigeWorkerScripts();
    ITutorial.currStep = origTutorialStep;
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
  });

  test("U3-1a: InteractiveTutorialRoot uses compact side-docked layout on ScriptEditorEditAndSave & WorldDescription and explicitly names Save + Ctrl+A", () => {
    // Save-schema stability: tutorial enum indices must remain unchanged
    expect(iTutorialSteps.ScriptEditorEditAndSave).toBe(17);
    expect(iTutorialSteps.HacknetNodesGoToWorldPage).toBe(26);
    expect(iTutorialSteps.WorldDescription).toBe(27);

    ITutorial.currStep = iTutorialSteps.ScriptEditorEditAndSave;
    act(() => {
      ReactDOM.render(withTheme(React.createElement(InteractiveTutorialRoot)), host);
    });

    const paper = host.querySelector('[data-testid="tutorial-panel"]');
    expect(paper).not.toBeNull();
    expect(paper?.getAttribute("data-layout")).toBe("compact");
    expect(host.textContent).toContain("Ctrl+A");
    expect(host.textContent).toContain("Save");
    expect(host.textContent).not.toContain("press the button at the bottom");

    ITutorial.currStep = iTutorialSteps.WorldDescription;
    act(() => {
      ReactDOM.render(withTheme(React.createElement(InteractiveTutorialRoot)), host);
    });
    const worldPaper = host.querySelector('[data-testid="tutorial-panel"]');
    expect(worldPaper?.getAttribute("data-layout")).toBe("compact");
  });

  test("U3-1b: validateTutorialN00dlesScript accepts valid hand-typed variants and rejects syntax errors or missing await", () => {
    // 1. Exact copy-paste from tutorial
    expect(
      validateTutorialN00dlesScript(`/** @param {NS} ns */
export async function main(ns) {
  while (true) {
    await ns.hack("n00dles");
  }
}`),
    ).toEqual({ ok: true });

    // 2. Single quotes, no JSDoc comment, no trailing semicolon
    expect(
      validateTutorialN00dlesScript(`export async function main(ns) {
  while (true) {
    await ns.hack('n00dles')
  }
}`),
    ).toEqual({ ok: true });

    // 3. Template literal & braceless while body
    expect(
      validateTutorialN00dlesScript("export async function main(ns) { while (true) await ns.hack(`n00dles`); }"),
    ).toEqual({
      ok: true,
    });

    // 4. Pasted inside default stub leaving stray closing brace -> caught as syntax error (previously slipped past .includes()!)
    const brokenPaste = validateTutorialN00dlesScript(`/** @param {NS} ns */
export async function main(ns) {
  while (true) {
    await ns.hack("n00dles");
  }
}
}`);
    expect(brokenPaste.ok).toBe(false);
    if (!brokenPaste.ok) {
      expect(brokenPaste.message).toContain("syntax error");
      expect(brokenPaste.message).toContain("Ctrl+A");
    }

    // 5. Missing `await` gives specific concurrency hint
    const missingAwait = validateTutorialN00dlesScript(`export async function main(ns) {
  while (true) {
    ns.hack("n00dles");
  }
}`);
    expect(missingAwait.ok).toBe(false);
    if (!missingAwait.ok) {
      expect(missingAwait.message).toContain("await");
      expect(missingAwait.message).toContain("concurrency");
    }

    // 6. Unchanged default stub or wrong server target rejected cleanly
    const emptyStub = validateTutorialN00dlesScript(`/** @param {NS} ns */\nexport async function main(ns) {\n}`);
    expect(emptyStub.ok).toBe(false);

    const wrongTarget = validateTutorialN00dlesScript(
      `export async function main(ns) { while (true) { await ns.hack("foodnstuff"); } }`,
    );
    expect(wrongTarget.ok).toBe(false);

    // 7. Non-async main rejected cleanly
    const nonAsync = validateTutorialN00dlesScript(`export function main(ns) { while (true) {} }`);
    expect(nonAsync.ok).toBe(false);
  });

  test("U3-2: launchScriptFromEditor emits clear non-blocking Snackbar confirmation with PID & -t tip on success, and Alert on error", () => {
    const home = Player.getHomeComputer();
    const scriptPath = resolveScriptFilePath("u3-run-test.js");
    if (!scriptPath) throw new Error("Failed to resolve script path");

    home.writeToScriptFile(
      scriptPath,
      `export async function main(ns) {
  await ns.sleep(60000);
}`,
    );

    const toasts: Array<{ msg: string; variant: ToastVariant }> = [];
    const alerts: (string | JSX.Element)[] = [];
    const unsubSnack = SnackbarEvents.subscribe((msg, variant) => {
      toasts.push({ msg: typeof msg === "string" ? msg : "", variant });
    });
    const unsubAlert = AlertEvents.subscribe((content) => {
      alerts.push(content);
    });

    try {
      const pid = launchScriptFromEditor(home, scriptPath);
      expect(pid).toBeGreaterThan(0);
      expect(alerts).toHaveLength(0);
      expect(toasts).toHaveLength(1);
      expect(toasts[0].variant).toBe(ToastVariant.SUCCESS);
      expect(toasts[0].msg).toContain("u3-run-test.js");
      expect(toasts[0].msg).toContain(`PID ${pid}`);
      expect(toasts[0].msg).toContain("1 thread");
      expect(toasts[0].msg).toContain("-t <N>");

      // Missing script emits alert dialog and zero additional toasts
      const missingPath = resolveScriptFilePath("does-not-exist-u3.js");
      if (!missingPath) throw new Error("Failed to resolve missing path");
      const failedPid = launchScriptFromEditor(home, missingPath);
      expect(failedPid).toBe(0);
      expect(toasts).toHaveLength(1);
      expect(alerts).toHaveLength(1);
    } finally {
      unsubSnack();
      unsubAlert();
    }
  });

  test("U3-3a: HacknetNodesGoToWorldPage does not falsely congratulate buying a Hacknet Node when Player owns 0 nodes", () => {
    Player.hacknetNodes = [];
    ITutorial.currStep = iTutorialSteps.HacknetNodesGoToWorldPage;
    act(() => {
      ReactDOM.render(withTheme(React.createElement(InteractiveTutorialRoot)), host);
    });

    expect(host.textContent).not.toContain("You just purchased a Hacknet Node!");
    expect(host.textContent).toContain("Hacknet Nodes passively earn you money");

    // When Player actually owns a Hacknet Node, preserve the congratulatory copy
    Player.hacknetNodes = [new HacknetNode("hacknet-node-0")];
    act(() => {
      ReactDOM.render(withTheme(React.createElement(InteractiveTutorialRoot)), host);
    });
    expect(host.textContent).toContain("You just purchased a Hacknet Node!");
  });

  test("U3-3b: TerminalTailOutcome mentions closing or moving the floating log window so it doesn't obscure later screens", () => {
    ITutorial.currStep = iTutorialSteps.TerminalTailOutcome;
    act(() => {
      ReactDOM.render(withTheme(React.createElement(InteractiveTutorialRoot)), host);
    });

    expect(host.textContent).toContain("drag");
    expect(host.textContent).toContain("close the log window");
  });
});
