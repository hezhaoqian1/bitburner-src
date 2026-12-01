import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import type { editor, Position } from "monaco-editor";
import { Player } from "@player";
import { resolveScriptFilePath } from "../../src/Paths/ScriptFilePath";
import { OpenScript } from "../../src/ScriptEditor/ui/OpenScript";
import { Tabs } from "../../src/ScriptEditor/ui/Tabs";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { TTheme } from "../../src/Themes/ui/Theme";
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

function createOpenScript(filename: string, editorCode: string, savedCode: string): OpenScript {
  const path = resolveScriptFilePath(filename);
  if (!path) {
    throw new Error(`Failed to resolve script path: ${filename}`);
  }
  Player.getHomeComputer().writeToContentFile(path, savedCode);
  return new OpenScript(
    path,
    editorCode,
    SpecialServers.Home,
    { lineNumber: 1, column: 1 } as Position,
    {} as editor.ITextModel,
    false,
  );
}

function openSearchAndFilter(host: HTMLElement, query: string): void {
  const searchBtn = host.querySelector<HTMLButtonElement>("button");
  if (!searchBtn) {
    throw new Error("Expected search toggle button in Tabs");
  }
  act(() => {
    searchBtn.click();
  });
  const input = host.querySelector<HTMLInputElement>("input");
  if (!input) {
    throw new Error("Expected filter input in Tabs after expanding search");
  }
  act(() => {
    setInputValue(input, query);
  });
}

describe("Wave U9 — Script Editor Tabs: Filtered Unsaved Indicator Index Bug & Case-Insensitive Filtering", () => {
  let host: HTMLDivElement;
  let origScrollIntoView: PropertyDescriptor | undefined;

  beforeAll(() => {
    initGameEnvironment();
    origScrollIntoView = Object.getOwnPropertyDescriptor(Element.prototype, "scrollIntoView");
    Object.defineProperty(Element.prototype, "scrollIntoView", {
      writable: true,
      configurable: true,
      value: () => {},
    });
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

  afterAll(() => {
    if (origScrollIntoView) {
      Object.defineProperty(Element.prototype, "scrollIntoView", origScrollIntoView);
    } else {
      Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    }
  });

  beforeEach(() => {
    setupBasicTestingEnvironment();
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    jest.restoreAllMocks();
  });

  test("filtering to dirty script[1] when script[0] is clean still shows unsaved '*' indicator on script[1]", () => {
    const cleanScript = createOpenScript(
      "alpha-clean.js",
      "export async function main() {}",
      "export async function main() {}",
    );
    const dirtyScript = createOpenScript(
      "BetaDirty.js",
      "export async function main() { // modified }",
      "export async function main() {}",
    );
    const scripts = [cleanScript, dirtyScript];

    act(() => {
      ReactDOM.render(
        withTheme(
          React.createElement(Tabs, {
            scripts,
            currentScript: dirtyScript,
            onTabClick: () => {},
            onTabClose: () => {},
            onTabUpdate: () => {},
          }),
        ),
        host,
      );
    });

    // Exact-case filter isolates dirty script[1] at filtered index 0 — must check originalIndex (1), not filtered index (0)
    openSearchAndFilter(host, "BetaDirty");

    expect(host.textContent).not.toContain("home:/alpha-clean.js");
    expect(host.textContent).toContain("* home:/BetaDirty.js");
  });

  test("filtering to clean script[1] when script[0] is dirty does NOT falsely mark script[1] as unsaved", () => {
    const dirtyScript = createOpenScript(
      "alpha-dirty.js",
      "export async function main() { // dirty }",
      "export async function main() {}",
    );
    const cleanScript = createOpenScript(
      "GammaClean.js",
      "export async function main() {}",
      "export async function main() {}",
    );
    const scripts = [dirtyScript, cleanScript];

    act(() => {
      ReactDOM.render(
        withTheme(
          React.createElement(Tabs, {
            scripts,
            currentScript: cleanScript,
            onTabClick: () => {},
            onTabClose: () => {},
            onTabUpdate: () => {},
          }),
        ),
        host,
      );
    });

    // Exact-case filter isolates clean script[1] at filtered index 0 — must NOT inherit dirty state from script[0]
    openSearchAndFilter(host, "GammaClean");

    expect(host.textContent).not.toContain("home:/alpha-dirty.js");
    expect(host.textContent).toContain("home:/GammaClean.js");
    expect(host.textContent).not.toContain("* home:/GammaClean.js");
  });

  test("case-insensitive filter matches path and hostname while preserving unsaved indicator on originalIndex", () => {
    const scriptA = createOpenScript("DeployHelper.js", "const a = 1;", "const a = 1;");
    const scriptB = createOpenScript("HackTarget.js", "const b = 2; // dirty", "const b = 2;");
    const scripts = [scriptA, scriptB];

    act(() => {
      ReactDOM.render(
        withTheme(
          React.createElement(Tabs, {
            scripts,
            currentScript: scriptA,
            onTabClick: () => {},
            onTabClose: () => {},
            onTabUpdate: () => {},
          }),
        ),
        host,
      );
    });

    openSearchAndFilter(host, "hacktarget");
    expect(host.textContent).not.toContain("home:/DeployHelper.js");
    expect(host.textContent).toContain("* home:/HackTarget.js");

    const input = host.querySelector<HTMLInputElement>("input");
    if (!input) {
      throw new Error("Expected filter input");
    }
    act(() => {
      setInputValue(input, "DEPLOYHELPER");
    });
    expect(host.textContent).toContain("home:/DeployHelper.js");
    expect(host.textContent).not.toContain("* home:/DeployHelper.js");
    expect(host.textContent).not.toContain("home:/HackTarget.js");

    // Hostname uppercase filter matches both home scripts
    act(() => {
      setInputValue(input, "HOME");
    });
    expect(host.textContent).toContain("home:/DeployHelper.js");
    expect(host.textContent).toContain("* home:/HackTarget.js");
  });
});
