import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { createTheme, ThemeProvider } from "@mui/material/styles";
import type {} from "../../src/Themes/ui/Theme";

import { Player } from "@player";
import { root } from "../../src/Paths/Directory";
import type { TextFilePath } from "../../src/Paths/TextFilePath";
import { Settings } from "../../src/Settings/Settings";
import { Terminal } from "../../src/Terminal";
import { Cancellation } from "../../src/Terminal/TerminalAction";
import { Output } from "../../src/Terminal/OutputTypes";
import { rm } from "../../src/Terminal/commands/rm";
import { upload } from "../../src/Terminal/commands/upload";
import { PromptDismissEvent, PromptEvent, PromptManager } from "../../src/ui/React/PromptManager";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

type SettlementOutcome =
  | { settled: true; status: "resolved"; value: unknown }
  | { settled: true; status: "rejected"; reason: unknown }
  | { settled: false };

async function observeSettlement(promise: Promise<unknown>, turns = 10): Promise<SettlementOutcome> {
  let state: SettlementOutcome = { settled: false };
  promise.then(
    (value) => {
      state = { settled: true, status: "resolved", value };
    },
    (reason: unknown) => {
      state = { settled: true, status: "rejected", reason };
    },
  );
  for (let i = 0; i < turns; i++) {
    await Promise.resolve();
  }
  return state;
}

async function flushMicrotasks(turns = 10): Promise<void> {
  for (let i = 0; i < turns; i++) {
    await Promise.resolve();
  }
}

async function waitForModalFadeExit(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 250));
  });
}

function getTerminalOutputs(): Output[] {
  return Terminal.outputHistory.filter((item): item is Output => item instanceof Output);
}

interface MockUploadFile {
  webkitRelativePath: string;
  text: () => Promise<string>;
}

interface MockFileInputController {
  triggerSelect: (files: MockUploadFile[]) => void;
  triggerSavedOnChange: (files: MockUploadFile[]) => void;
  triggerCancel: () => void;
  getInputOnChange: () => (() => void) | null;
  getInputOnCancel: () => (() => void) | null;
  restore: () => void;
}

function mockDirectoryPicker(): MockFileInputController {
  const realCreateElement = document.createElement.bind(document);
  let savedOnChange: (() => void) | null = null;
  let currentInput: {
    type: string;
    webkitdirectory: boolean;
    files: FileList | null;
    onchange: (() => void) | null;
    oncancel: (() => void) | null;
    click: () => void;
  } | null = null;

  const spy = jest.spyOn(document, "createElement").mockImplementation(((tagName: string) => {
    if (tagName.toLowerCase() === "input") {
      const fakeInput = {
        type: "",
        webkitdirectory: false,
        files: null as FileList | null,
        onchange: null as (() => void) | null,
        oncancel: null as (() => void) | null,
        click: () => {
          savedOnChange = fakeInput.onchange;
        },
      };
      currentInput = fakeInput;
      return fakeInput as unknown as HTMLInputElement;
    }
    return realCreateElement(tagName);
  }) as typeof document.createElement);

  return {
    triggerSelect: (files: MockUploadFile[]) => {
      if (!currentInput) throw new Error("Expected upload to create file input");
      currentInput.files = files as unknown as FileList;
      currentInput.onchange?.();
    },
    triggerSavedOnChange: (files: MockUploadFile[]) => {
      if (!currentInput) throw new Error("Expected upload to create file input");
      currentInput.files = files as unknown as FileList;
      savedOnChange?.();
    },
    triggerCancel: () => {
      if (!currentInput) throw new Error("Expected upload to create file input");
      currentInput.oncancel?.();
    },
    getInputOnChange: () => currentInput?.onchange ?? null,
    getInputOnCancel: () => currentInput?.oncancel ?? null,
    restore: () => {
      spy.mockRestore();
    },
  };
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

describe("Wave Q-Audit-6C — Terminal upload cancellation & PromptManager cross-reset dismissal", () => {
  const originalTimestampsFormat = Settings.TimestampsFormat;
  const testTheme = buildBitburnerTestTheme();
  let container: HTMLDivElement | null = null;

  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    setupBasicTestingEnvironment();
    Settings.TimestampsFormat = "";
    Terminal.action = null;
    Terminal.contractOpen = false;
    Terminal.nsPromptApiOpen = false;
    Terminal.setcwd(root);
    Terminal.clear();
    container = document.createElement("div");
    document.body.appendChild(container);
  });

  afterEach(() => {
    if (container) {
      act(() => {
        if (container) {
          ReactDOM.unmountComponentAtNode(container);
        }
      });
      container.remove();
      container = null;
    }
    Terminal.action = null;
    Terminal.contractOpen = false;
    Terminal.nsPromptApiOpen = false;
    Terminal.setcwd(root);
    Settings.TimestampsFormat = originalTimestampsFormat;
    jest.restoreAllMocks();
  });

  function mountPromptManager(): void {
    if (!container) throw new Error("Missing test DOM container");
    const target = container;
    act(() => {
      ReactDOM.render(
        React.createElement(ThemeProvider, { theme: testTheme }, React.createElement(PromptManager, { hidden: false })),
        target,
      );
    });
  }

  test("P1-1a: cancelling upload while pickDirectory is pending rejects with Cancellation, unblocks Terminal, and ignores late onchange", async () => {
    const home = Player.getHomeComputer();
    const picker = mockDirectoryPicker();
    const promptSpy = jest.fn();
    const unsubPrompt = PromptEvent.subscribe(promptSpy);

    try {
      // 1. Direct upload() action cancel while file picker never fires oncancel
      const action = upload(["."], home);
      expect(action).toBeDefined();
      if (!action) throw new Error("Expected TerminalAction from upload");

      action.cancel();
      const outcome = await observeSettlement(action.finished);
      expect(outcome.settled).toBe(true);
      expect(outcome.settled && outcome.status === "rejected" ? outcome.reason : null).toBeInstanceOf(Cancellation);
      expect(picker.getInputOnChange()).toBeNull();
      expect(picker.getInputOnCancel()).toBeNull();

      // Late onchange (both via input property and saved handler reference) must do nothing
      picker.triggerSelect([{ webkitRelativePath: "dir/late1.txt", text: () => Promise.resolve("nope") }]);
      picker.triggerSavedOnChange([{ webkitRelativePath: "dir/late2.txt", text: () => Promise.resolve("nope") }]);
      await flushMicrotasks();
      expect(promptSpy).not.toHaveBeenCalled();
      expect(home.getContentFile("late1.txt" as TextFilePath)).toBeNull();
      expect(home.getContentFile("late2.txt" as TextFilePath)).toBeNull();

      // 2. Through Terminal.executeCommands("upload ."): cancelling clears Terminal.action and unblocks subsequent commands
      const runPromise = Terminal.executeCommands("upload .");
      expect(Terminal.action).not.toBeNull();
      Terminal.action?.cancel();

      const runOutcome = await observeSettlement(runPromise);
      expect(runOutcome).toEqual({ settled: true, status: "resolved", value: undefined });
      expect(Terminal.action).toBeNull();

      // Subsequent command executes cleanly without throwing "action is in progress"
      Terminal.clear();
      await Terminal.executeCommands("hostname");
      expect(getTerminalOutputs().some((o) => o.text === home.hostname)).toBe(true);
    } finally {
      unsubPrompt();
      picker.restore();
    }
  });

  test("P1-1b: cancelling upload during confirmation modal dismisses only upload's modal without writing or closing unrelated prompts", async () => {
    const home = Player.getHomeComputer();
    mountPromptManager();
    const picker = mockDirectoryPicker();

    try {
      const action = upload(["."], home);
      if (!action) throw new Error("Expected TerminalAction from upload");

      await act(async () => {
        picker.triggerSelect([
          { webkitRelativePath: "dir/cancel-confirm.txt", text: () => Promise.resolve("blocked") },
        ]);
        await flushMicrotasks();
      });

      expect(Terminal.nsPromptApiOpen).toBe(true);
      expect(document.body.textContent).toContain("Upload files to /?");

      act(() => {
        action.cancel();
      });

      const outcome = await observeSettlement(action.finished);
      expect(outcome.settled).toBe(true);
      expect(outcome.settled && outcome.status === "rejected" ? outcome.reason : null).toBeInstanceOf(Cancellation);
      expect(Terminal.nsPromptApiOpen).toBe(false);
      expect(document.querySelector("[inert]")).not.toBeNull();
      await waitForModalFadeExit();
      expect(document.body.textContent).not.toContain("Upload files to /?");
      expect(home.getContentFile("cancel-confirm.txt" as TextFilePath)).toBeNull();

      // Unrelated prompt isolation: if another prompt replaces upload's prompt or is open during cancel,
      // neither upload.cancel() nor a non-matching PromptDismissEvent token may close the unrelated prompt.
      const replacedUpload = upload(["."], home);
      if (!replacedUpload) throw new Error("Expected replaced TerminalAction from upload");
      await act(async () => {
        picker.triggerSelect([{ webkitRelativePath: "dir/replaced.txt", text: () => Promise.resolve("blocked") }]);
        await flushMicrotasks();
      });
      expect(document.body.textContent).toContain("Upload files to /?");

      const unrelatedPrompt = createDeferred<boolean | string>();
      act(() => {
        PromptEvent.emit({
          txt: "Unrelated confirmation must remain open",
          resolve: unrelatedPrompt.resolve,
        });
      });
      const replacedOutcome = await observeSettlement(replacedUpload.finished);
      expect(replacedOutcome).toEqual({ settled: true, status: "resolved", value: undefined });
      expect(home.getContentFile("replaced.txt" as TextFilePath)).toBeNull();
      expect(Terminal.nsPromptApiOpen).toBe(true);
      expect(document.body.textContent).toContain("Unrelated confirmation must remain open");

      act(() => {
        replacedUpload.cancel();
        PromptDismissEvent.emit(Symbol("non-matching-upload-token"));
      });
      expect(Terminal.nsPromptApiOpen).toBe(true);
      expect(document.body.textContent).toContain("Unrelated confirmation must remain open");

      const secondUpload = upload(["."], home);
      if (!secondUpload) throw new Error("Expected second TerminalAction from upload");
      act(() => {
        secondUpload.cancel();
      });
      const secondOutcome = await observeSettlement(secondUpload.finished);
      expect(secondOutcome.settled).toBe(true);
      expect(secondOutcome.settled && secondOutcome.status === "rejected" ? secondOutcome.reason : null).toBeInstanceOf(
        Cancellation,
      );
      expect(Terminal.nsPromptApiOpen).toBe(true);
      expect(document.body.textContent).toContain("Unrelated confirmation must remain open");
    } finally {
      picker.restore();
    }
  });

  test("P1-1c: cancelling upload mid-file-read rejects immediately with Cancellation and prevents writing remaining files", async () => {
    const home = Player.getHomeComputer();
    const picker = mockDirectoryPicker();
    let confirmResolve: ((value: string | boolean) => void) | null = null;
    const unsubPrompt = PromptEvent.subscribe((event) => {
      confirmResolve = event.resolve;
    });

    try {
      const firstFileText = createDeferred<string>();
      const secondFileReadSpy = jest.fn(() => Promise.resolve("second-body"));
      const action = upload(["."], home);
      if (!action) throw new Error("Expected TerminalAction from upload");

      picker.triggerSelect([
        { webkitRelativePath: "dir/first.txt", text: () => firstFileText.promise },
        { webkitRelativePath: "dir/second.txt", text: secondFileReadSpy },
      ]);
      await flushMicrotasks();
      expect(confirmResolve).not.toBeNull();
      confirmResolve?.(true);
      await flushMicrotasks();

      // Cancel while awaiting firstFileText.promise
      action.cancel();
      const outcome = await observeSettlement(action.finished);
      expect(outcome.settled).toBe(true);
      expect(outcome.settled && outcome.status === "rejected" ? outcome.reason : null).toBeInstanceOf(Cancellation);

      // Even if the in-flight file read later resolves, neither file may be written and success must not print
      firstFileText.resolve("late-first-body");
      await flushMicrotasks();
      expect(home.getContentFile("first.txt" as TextFilePath)).toBeNull();
      expect(home.getContentFile("second.txt" as TextFilePath)).toBeNull();
      expect(secondFileReadSpy).not.toHaveBeenCalled();
      expect(getTerminalOutputs().some((o) => o.text.includes("Successfully uploaded"))).toBe(false);
    } finally {
      unsubPrompt();
      picker.restore();
    }
  });

  test("P1-1d: idempotent cancel() after upload completes succeeds cleanly without throwing", async () => {
    const home = Player.getHomeComputer();
    const picker = mockDirectoryPicker();
    const unsubPrompt = PromptEvent.subscribe((event) => {
      event.resolve(true);
    });

    try {
      const action = upload(["."], home);
      if (!action) throw new Error("Expected TerminalAction from upload");

      picker.triggerSelect([{ webkitRelativePath: "dir/ok.txt", text: () => Promise.resolve("hello-upload") }]);
      await action.finished;

      expect(home.getContentFile("ok.txt" as TextFilePath)?.content).toBe("hello-upload");
      expect(getTerminalOutputs().some((o) => o.text.includes("Successfully uploaded"))).toBe(true);
      expect(() => {
        action.cancel();
        action.cancel();
      }).not.toThrow();
    } finally {
      unsubPrompt();
      picker.restore();
    }
  });

  test("P1-2: Terminal.prestige() and Terminal.resetForSaveLoad() dismiss unscoped prompts, reset nsPromptApiOpen, and resolve safely", async () => {
    const home = Player.getHomeComputer();
    mountPromptManager();

    // 1. rm multi-file confirmation modal (pid: undefined) dismissed by Terminal.prestige() without deleting files
    const keepA = "keep-a.txt" as TextFilePath;
    const keepB = "keep-b.txt" as TextFilePath;
    home.writeToContentFile(keepA, "alpha");
    home.writeToContentFile(keepB, "beta");

    act(() => {
      rm(["keep-a.txt", "keep-b.txt"], home);
    });
    expect(Terminal.nsPromptApiOpen).toBe(true);
    expect(document.body.textContent).toContain("Are you sure you want to delete these files?");

    act(() => {
      Terminal.prestige();
    });
    expect(Terminal.nsPromptApiOpen).toBe(false);
    expect(document.querySelector("[inert]")).not.toBeNull();
    // Even if a click fires on the fading-out Yes button before CSS transition ends, rm must NOT delete anything
    const staleYesButton = Array.from(document.querySelectorAll("button")).find((btn) => btn.textContent === "Yes");
    act(() => {
      staleYesButton?.click();
    });
    await waitForModalFadeExit();
    expect(document.body.textContent).not.toContain("Are you sure you want to delete these files?");
    expect(home.getContentFile(keepA)?.content).toBe("alpha");
    expect(home.getContentFile(keepB)?.content).toBe("beta");

    // 2. Generic boolean prompt (pid: undefined) dismissed by Terminal.resetForSaveLoad() resolving to false
    let boolResult: boolean | string | undefined = undefined;
    act(() => {
      PromptEvent.emit({
        txt: "Boolean prompt across save load?",
        resolve: (val) => {
          boolResult = val;
        },
      });
    });
    expect(Terminal.nsPromptApiOpen).toBe(true);
    expect(document.body.textContent).toContain("Boolean prompt across save load?");

    act(() => {
      Terminal.resetForSaveLoad();
    });
    expect(Terminal.nsPromptApiOpen).toBe(false);
    expect(boolResult).toBe(false);
    await waitForModalFadeExit();
    expect(document.body.textContent).not.toContain("Boolean prompt across save load?");

    // 3. Text prompt (pid: undefined) dismissed by Terminal.resetForSaveLoad() and Terminal.prestige() resolving to ""
    let textResultSaveLoad: boolean | string | undefined = undefined;
    act(() => {
      PromptEvent.emit({
        txt: "Text prompt across save load?",
        options: { type: "text" },
        resolve: (val) => {
          textResultSaveLoad = val;
        },
      });
    });
    expect(Terminal.nsPromptApiOpen).toBe(true);
    expect(document.body.textContent).toContain("Text prompt across save load?");

    act(() => {
      Terminal.resetForSaveLoad();
    });
    expect(Terminal.nsPromptApiOpen).toBe(false);
    expect(textResultSaveLoad).toBe("");
    await waitForModalFadeExit();
    expect(document.body.textContent).not.toContain("Text prompt across save load?");

    let textResultPrestige: boolean | string | undefined = undefined;
    act(() => {
      PromptEvent.emit({
        txt: "Text prompt across prestige?",
        options: { type: "text" },
        resolve: (val) => {
          textResultPrestige = val;
        },
      });
    });
    expect(Terminal.nsPromptApiOpen).toBe(true);

    act(() => {
      Terminal.prestige();
    });
    expect(Terminal.nsPromptApiOpen).toBe(false);
    expect(textResultPrestige).toBe("");
    await waitForModalFadeExit();
    expect(document.body.textContent).not.toContain("Text prompt across prestige?");
  });
});
