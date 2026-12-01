import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import type { editor as MonacoEditorNS } from "monaco-editor";

const mockVimDispose = jest.fn();
const mockInitVimMode = jest.fn((...__args: unknown[]) => ({ dispose: mockVimDispose }));
const mockDefineEx = jest.fn();
const mockMapCommand = jest.fn();
const mockDefineAction = jest.fn();

// Note: jest.config.js maps both "^monaco-editor$" and "^monaco-vim$" to test/__mocks__/NullMock.js,
// so register a single combined mock factory that serves both modules cleanly.
const mockDecorationsSet = jest.fn();
const mockDecorationsClear = jest.fn();
const mockCreateDecorationsCollection = jest.fn(() => ({
  set: mockDecorationsSet,
  clear: mockDecorationsClear,
}));
const mockGetModelMarkers = jest.fn(() => [{ code: "2792" }]);
const mockEditorDispose = jest.fn();
const mockContentSubDispose = jest.fn();
const mockBlurSubDispose = jest.fn();
let capturedOnChangeCallback: (() => void) | null = null;
let mockModelValue = "";
let mockModelDisposed = false;

const mockModel = {
  uri: { toString: () => "file:///home/leak-test.js" },
  isDisposed: () => mockModelDisposed,
  dispose: jest.fn(() => {
    mockModelDisposed = true;
  }),
  getValue: () => mockModelValue,
  setValue: jest.fn((v: string) => {
    mockModelValue = v;
  }),
};

const mockEditorInstance = {
  createDecorationsCollection: mockCreateDecorationsCollection,
  setModel: jest.fn(),
  getModel: jest.fn(() => mockModel),
  setPosition: jest.fn(),
  getPosition: jest.fn(() => ({ lineNumber: 1, column: 1 })),
  revealLineInCenter: jest.fn(),
  focus: jest.fn(),
  getValue: () => mockModelValue,
  getContainerDomNode: () => document.createElement("div"),
  onDidChangeModelContent: jest.fn((cb: () => void) => {
    capturedOnChangeCallback = cb;
    return { dispose: mockContentSubDispose };
  }),
  onDidBlurEditorWidget: jest.fn(() => ({ dispose: mockBlurSubDispose })),
  dispose: mockEditorDispose,
};

jest.mock("monaco-editor", () => ({
  __esModule: true,
  initVimMode: (...args: unknown[]) => mockInitVimMode(...args),
  VimMode: {
    Vim: {
      defineEx: () => mockDefineEx(),
      mapCommand: () => mockMapCommand(),
      defineAction: () => mockDefineAction(),
    },
  },
  Position: class Position {
    lineNumber: number;
    column: number;
    constructor(lineNumber: number, column: number) {
      this.lineNumber = lineNumber;
      this.column = column;
    }
  },
  Uri: {
    file: (p: string) => ({ path: p, toString: () => `file://${p}` }),
    from: (o: { scheme?: string; path?: string }) => ({
      path: o.path ?? "",
      toString: () => `${o.scheme ?? "memory"}://${o.path ?? ""}`,
    }),
  },
  editor: {
    create: jest.fn(() => mockEditorInstance),
    createModel: jest.fn((code: string) => {
      mockModelValue = code;
      mockModelDisposed = false;
      return mockModel;
    }),
    getModel: jest.fn(() => null),
    getModels: jest.fn(() => [mockModel]),
    getModelMarkers: () => mockGetModelMarkers(),
  },
}));

jest.mock("../../src/ScriptEditor/ScriptEditor", () => ({
  scriptEditor: {
    initialize: jest.fn(),
  },
}));

import { TTheme } from "../../src/Themes/ui/Theme";
import { Player } from "@player";
import { AugmentationName, FactionName } from "@enums";
import { Augmentations } from "../../src/Augmentation/Augmentations";
import { Factions } from "../../src/Faction/Factions";
import { PurchasableAugmentations } from "../../src/Augmentation/ui/PurchasableAugmentations";
import { SleeveAugmentationsModal } from "../../src/PersonObjects/Sleeve/ui/SleeveAugmentationsModal";
import { Sleeve } from "../../src/PersonObjects/Sleeve/Sleeve";
import { useVimEditor } from "../../src/ScriptEditor/ui/useVimEditor";
import { ScriptEditorRoot } from "../../src/ScriptEditor/ui/ScriptEditorRoot";
import { openScripts } from "../../src/ScriptEditor/EditorData";
import { resolveScriptFilePath } from "../../src/Paths/ScriptFilePath";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function withTheme(node: React.ReactElement): React.ReactElement {
  return React.createElement(TTheme, null, node);
}

describe("Wave Q8-B — Augmentation Shop Timer Storm, Sleeve O(N^2) Scan & Monaco/Vim Leaks", () => {
  let host: HTMLDivElement;

  beforeAll(() => {
    initGameEnvironment();
    if (typeof Element.prototype.scrollIntoView !== "function") {
      Element.prototype.scrollIntoView = () => {};
    }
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
    Player.money = 1e12;
    Player.factions = [];
    openScripts.length = 0;
    capturedOnChangeCallback = null;
    mockModelValue = "";
    mockModelDisposed = false;
    mockVimDispose.mockClear();
    mockInitVimMode.mockClear();
    mockDefineEx.mockClear();
    mockMapCommand.mockClear();
    mockDefineAction.mockClear();
    mockDecorationsSet.mockClear();
    mockDecorationsClear.mockClear();
    mockCreateDecorationsCollection.mockClear();
    mockGetModelMarkers.mockClear();
    mockEditorDispose.mockClear();
    mockContentSubDispose.mockClear();
    mockBlurSubDispose.mockClear();
    mockModel.setValue.mockClear();
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    openScripts.length = 0;
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test("Q8-2a: PurchasableAugmentations creates 0 per-row setInterval timers for 45 augs and evaluates canPurchase once per row", () => {
    const setIntervalSpy = jest.spyOn(globalThis, "setInterval");
    const augNames = Object.keys(Augmentations)
      .filter((k): k is AugmentationName => k in Augmentations)
      .slice(0, 45);
    expect(augNames.length).toBe(45);

    const canPurchase = jest.fn(() => true);
    const purchaseAugmentation = jest.fn();
    const rerender = jest.fn();

    act(() => {
      ReactDOM.render(
        withTheme(
          React.createElement(PurchasableAugmentations, {
            augNames,
            ownedAugNames: [],
            canPurchase,
            purchaseAugmentation,
            rerender,
            faction: Factions[FactionName.CyberSec],
            rep: 1e9,
          }),
        ),
        host,
      );
    });

    // Previously spawned 45 independent setInterval(600) timers and called canPurchase 90 times
    expect(setIntervalSpy).not.toHaveBeenCalled();
    expect(canPurchase).toHaveBeenCalledTimes(45);
  });

  test("Q8-2b: SleeveAugmentationsModal calls findPurchasableAugs exactly once per render (O(1) per row) and matches preconditions", () => {
    const sleeve = new Sleeve();
    sleeve.shock = 0;
    for (const fname of [FactionName.CyberSec, FactionName.NiteSec, FactionName.Sector12]) {
      Player.factions.push(fname);
      Factions[fname].isMember = true;
      Factions[fname].playerReputation = 1e7;
    }

    const findSpy = jest.spyOn(sleeve, "findPurchasableAugs");
    const canBuySpy = jest.spyOn(sleeve, "canPurchaseAugmentation");

    act(() => {
      ReactDOM.render(
        withTheme(React.createElement(SleeveAugmentationsModal, { open: true, onClose: jest.fn(), sleeve })),
        host,
      );
    });

    expect(findSpy).toHaveBeenCalledTimes(1);
    expect(canBuySpy).not.toHaveBeenCalled();

    // When shock > 0, all Buy buttons must be disabled (matching checkPreconditionsOfPurchasingAugmentations)
    findSpy.mockClear();
    sleeve.shock = 25;
    act(() => {
      ReactDOM.render(
        withTheme(React.createElement(SleeveAugmentationsModal, { open: true, onClose: jest.fn(), sleeve })),
        host,
      );
    });
    expect(findSpy).toHaveBeenCalledTimes(1);
    const buyButtons = Array.from(document.querySelectorAll<HTMLButtonElement>("button")).filter(
      (b) => b.textContent?.trim() === "Buy",
    );
    expect(buyButtons.length).toBeGreaterThan(5);
    for (const btn of buyButtons) {
      expect(btn.disabled).toBe(true);
    }
  });

  test("Q8-3a: useVimEditor disposes monaco-vim exactly once and synchronously clears statusBarRef on disable/unmount", () => {
    const fakeEditor = { focus: jest.fn() } as unknown as MonacoEditorNS.IStandaloneCodeEditor;
    let latestStatusBar: React.ReactElement | null = null;
    mockInitVimMode.mockImplementation((_ed: unknown, sbRef: unknown) => {
      if (sbRef && typeof sbRef === "object" && "current" in sbRef) {
        (sbRef as { current: React.ReactElement | null }).current = React.createElement(
          "div",
          { "data-testid": "vim-status" },
          "-- NORMAL --",
        );
      }
      return { dispose: mockVimDispose };
    });

    function Harness({ vim, ed }: { vim: boolean; ed: MonacoEditorNS.IStandaloneCodeEditor | null }) {
      const { statusBarRef } = useVimEditor({
        vim,
        editor: ed,
        onOpenNextTab: () => {},
        onOpenPreviousTab: () => {},
        onCloseCurrentTab: () => {},
        onSave: () => Promise.resolve(),
      });
      latestStatusBar = statusBarRef.current;
      return React.createElement("div", null, statusBarRef.current);
    }

    // 1. Mount with vim=true -> initialized once, 0 disposes, statusBar populated
    act(() => {
      ReactDOM.render(React.createElement(Harness, { vim: true, ed: fakeEditor }), host);
    });
    expect(mockInitVimMode).toHaveBeenCalledTimes(1);
    expect(mockVimDispose).toHaveBeenCalledTimes(0);

    // Trigger re-render while vim=true so statusBar is visible in DOM
    act(() => {
      ReactDOM.render(React.createElement(Harness, { vim: true, ed: fakeEditor }), host);
    });
    expect(host.textContent).toContain("-- NORMAL --");

    // 2. Toggle vim=false -> disposed EXACTLY ONCE AND stale statusBar immediately removed from DOM on that render!
    act(() => {
      ReactDOM.render(React.createElement(Harness, { vim: false, ed: fakeEditor }), host);
    });
    expect(mockVimDispose).toHaveBeenCalledTimes(1);
    expect(latestStatusBar).toBeNull();
    expect(host.textContent).not.toContain("-- NORMAL --");

    // 3. Toggle vim=true again, then unmount -> disposed EXACTLY ONCE more (total 2)
    act(() => {
      ReactDOM.render(React.createElement(Harness, { vim: true, ed: fakeEditor }), host);
    });
    expect(mockInitVimMode).toHaveBeenCalledTimes(2);
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    expect(mockVimDispose).toHaveBeenCalledTimes(2);
  });

  test("Q8-3b: ScriptEditorRoot reuses a single Monaco decorations collection across edits and cancels debounces & disposes blur listener on unmount", () => {
    jest.useFakeTimers();
    const scriptPath = resolveScriptFilePath("leak-test.js");
    if (!scriptPath) throw new Error("Failed to resolve test script path");
    const files = new Map([[scriptPath, "export async function main(ns) { while (true) {} }"]]);

    act(() => {
      ReactDOM.render(withTheme(React.createElement(ScriptEditorRoot, { files, hostname: "home", vim: false })), host);
    });

    // First debounced parse (300ms) creates the decorations collection ONCE
    act(() => {
      jest.advanceTimersByTime(350);
    });
    expect(mockCreateDecorationsCollection).toHaveBeenCalledTimes(1);
    expect(mockDecorationsSet).toHaveBeenCalledTimes(1);

    // Second edit triggers re-render + another debounced parse -> MUST reuse same collection (still 1!)
    mockModelValue = "export async function main(ns) { while (true) { /* edited */ } }";
    act(() => {
      capturedOnChangeCallback?.();
      jest.advanceTimersByTime(350);
    });
    expect(mockCreateDecorationsCollection).toHaveBeenCalledTimes(1);
    expect(mockDecorationsSet).toHaveBeenCalledTimes(2);

    // Third edit schedules BOTH 300ms parse & 2000ms reload timers, then immediately unmount editor!
    mockCreateDecorationsCollection.mockClear();
    mockDecorationsSet.mockClear();
    mockGetModelMarkers.mockClear();
    mockModel.setValue.mockClear();

    mockModelValue = "export async function main(ns) { while (true) { /* before unmount */ } }";
    act(() => {
      capturedOnChangeCallback?.();
    });
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });

    // Blur subscription & content subscription & decorations must be cleaned up on unmount
    expect(mockContentSubDispose).toHaveBeenCalledTimes(1);
    expect(mockBlurSubDispose).toHaveBeenCalledTimes(1);
    expect(mockEditorDispose).toHaveBeenCalledTimes(1);
    expect(mockDecorationsClear).toHaveBeenCalled();

    // Advancing 5s after unmount MUST NOT fire cancelled debounces against disposed Monaco!
    act(() => {
      jest.advanceTimersByTime(5000);
    });
    expect(mockCreateDecorationsCollection).not.toHaveBeenCalled();
    expect(mockDecorationsSet).not.toHaveBeenCalled();
    expect(mockGetModelMarkers).not.toHaveBeenCalled();
    expect(mockModel.setValue).not.toHaveBeenCalled();
  });
});
