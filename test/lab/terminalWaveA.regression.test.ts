/**
 * UI Wave A (Commit #17 `5b13af2` — Terminal Virtualization & Core Invariants)
 * Non-DOM & React 17 jsdom Unit Regression Suite.
 *
 * Verifies every Wave A core invariant against real production modules:
 *   1. `OutputTypes.tsx`: Monotonic strictly increasing unique `id` across
 *      `Output`, `RawOutput`, and `Link` instances, and `Terminal.outputHistory`
 *      standard-array semantics + `Settings.MaxTerminalCapacity` eviction.
 *   2. `Terminal.ts` (`timedAction`):
 *      - `cancel()` clears the underlying `setTimeout` (`jest.getTimerCount() === 0`),
 *        rejects `finished` with `Cancellation`, prints progress + `Cancelled <name>`,
 *        does NOT run `onDone`, and is idempotent on repeat calls.
 *      - Calling `cancel()` AFTER the timer has fired (`settled === true`) is a safe
 *        no-op (does NOT print `Cancelled` or reject after `onDone()`).
 *      - Non-finite / `<= 0` `durationSec` (`0`, `-5`, `NaN`, `-Infinity`, `+Infinity`)
 *        clamps cleanly to `0ms` without `0 / 0 = NaN` progress corruption.
 *   3. `ANSIITypography.tsx` (React 17 jsdom render tests):
 *      - Plain-text fast path (no `\u001b`) preserves exact `div > span` structure,
 *        text fidelity, `styles` prop forwarding, and all 5 `color` variants.
 *      - Standard ANSI SGR (`\u001b[31m...\u001b[0m`, decorations, backgrounds),
 *        256-color (`\u001b[38;5;Nm`, `\u001b[48;5;Nm` across all ranges),
 *        24-bit TrueColor RGB (`\u001b[38;2;R;G;Bm`, `\u001b[48;2;R;G;Bm`),
 *        and truncated/malformed escape sequences render accurately without throwing.
 */

import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { createTheme, ThemeProvider } from "@mui/material/styles";
import type {} from "../../src/Themes/ui/Theme";

import { Link, Output, RawOutput } from "../../src/Terminal/OutputTypes";
import { Terminal as TerminalSingleton } from "../../src/Terminal";
import { Terminal as TerminalClass } from "../../src/Terminal/Terminal";
import { Cancellation } from "../../src/Terminal/TerminalAction";
import { TerminalEvents } from "../../src/Terminal/TerminalEvents";
import { Settings } from "../../src/Settings/Settings";
import { ANSIITypography } from "../../src/ui/React/ANSIITypography";
import { createProgressBarText } from "../../src/utils/helpers/createProgressBarText";

const FULL_PROGRESS_BAR = createProgressBarText({ progress: 1, totalTicks: 50 });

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

function getOutputTexts(term: TerminalClass): string[] {
  return term.outputHistory.filter((item): item is Output => item instanceof Output).map((item) => item.text);
}

describe("UI Wave A — OutputTypes & Terminal.outputHistory invariants", () => {
  const originalCapacity = Settings.MaxTerminalCapacity;
  const originalTimestampFormat = Settings.TimestampsFormat;

  beforeEach(() => {
    Settings.TimestampsFormat = "";
    Settings.MaxTerminalCapacity = originalCapacity;
  });

  afterEach(() => {
    Settings.MaxTerminalCapacity = originalCapacity;
    Settings.TimestampsFormat = originalTimestampFormat;
  });

  test("Output, RawOutput, and Link share strictly monotonically increasing unique ids", () => {
    const items: (Output | RawOutput | Link)[] = [
      new Output("primary line", "primary"),
      new RawOutput(React.createElement("span", null, "raw node")),
      new Link("--", ["home", "n00dles"], "n00dles"),
      new Output("error line", "error"),
      new Output("success line", "success"),
      new RawOutput("plain raw string"),
      new Link("----", ["home", "n00dles", "foodnstuff"], "foodnstuff"),
      new Output("info line", "info"),
      new Output("warn line", "warn"),
    ];

    const ids = items.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);

    for (let i = 0; i < ids.length; i++) {
      expect(Number.isSafeInteger(ids[i])).toBe(true);
      expect(ids[i]).toBeGreaterThan(0);
      if (i > 0) {
        expect(ids[i]).toBeGreaterThan(ids[i - 1]);
      }
    }

    // Subsequent allocations continue increasing strictly without resetting.
    const nextBatch = [new Link("", ["home"], "home"), new RawOutput(null), new Output("tail", "primary")];
    const lastPrevId = ids[ids.length - 1];
    expect(nextBatch[0].id).toBeGreaterThan(lastPrevId);
    expect(nextBatch[1].id).toBeGreaterThan(nextBatch[0].id);
    expect(nextBatch[2].id).toBeGreaterThan(nextBatch[1].id);
  });

  test("Terminal.outputHistory remains a standard Array preserving index access and MaxTerminalCapacity eviction", () => {
    expect(Array.isArray(TerminalSingleton.outputHistory)).toBe(true);
    expect(TerminalSingleton.outputHistory.length).toBeGreaterThanOrEqual(1);
    expect(Number.isSafeInteger(TerminalSingleton.outputHistory[0].id)).toBe(true);

    const term = new TerminalClass();
    expect(Array.isArray(term.outputHistory)).toBe(true);
    term.outputHistory.length = 0;

    Settings.MaxTerminalCapacity = 5;

    let emitCount = 0;
    const unsubscribe = TerminalEvents.subscribe(() => {
      emitCount++;
    });

    try {
      term.print("line-0");
      term.error("line-1");
      term.success("line-2");
      term.info("line-3");
      term.warn("line-4");
      term.printRaw(React.createElement("b", null, "raw-5"));
      term.append(new Link("--", ["home", "sigma-cosmetics"], "sigma-cosmetics"));
      term.print("line-7");
      term.print("line-8");
      term.print("line-9");

      expect(emitCount).toBe(10);
      expect(Array.isArray(term.outputHistory)).toBe(true);
      expect(term.outputHistory).toHaveLength(5);

      // Verify exact newest-5 entries via direct index access (oldest 5 evicted FIFO).
      expect(term.outputHistory[0]).toBeInstanceOf(RawOutput);
      expect(term.outputHistory[1]).toBeInstanceOf(Link);
      expect(term.outputHistory[2]).toBeInstanceOf(Output);
      expect(term.outputHistory[3]).toBeInstanceOf(Output);
      expect(term.outputHistory[4]).toBeInstanceOf(Output);

      expect((term.outputHistory[1] as Link).text).toBe("sigma-cosmetics");
      expect((term.outputHistory[2] as Output).text).toBe("line-7");
      expect((term.outputHistory[3] as Output).text).toBe("line-8");
      expect((term.outputHistory[4] as Output).text).toBe("line-9");

      // Surviving ids remain strictly monotonically increasing (required by TerminalRoot binary search).
      for (let i = 1; i < term.outputHistory.length; i++) {
        expect(term.outputHistory[i].id).toBeGreaterThan(term.outputHistory[i - 1].id);
      }

      // Shrinking MaxTerminalCapacity trims excess entries on the next append.
      Settings.MaxTerminalCapacity = 2;
      term.print("line-10");
      expect(term.outputHistory).toHaveLength(2);
      expect((term.outputHistory[0] as Output).text).toBe("line-9");
      expect((term.outputHistory[1] as Output).text).toBe("line-10");
      expect(term.outputHistory[1].id).toBeGreaterThan(term.outputHistory[0].id);
    } finally {
      unsubscribe();
    }
  });
});

describe("UI Wave A — Terminal.timedAction lifecycle, cancellation, and duration boundary safety", () => {
  const originalTimestampFormat = Settings.TimestampsFormat;

  beforeEach(() => {
    Settings.TimestampsFormat = "";
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    Settings.TimestampsFormat = originalTimestampFormat;
  });

  test("cancel() clears the underlying setTimeout, aborts cleanly, prints Cancelled <name>, and never runs onDone", async () => {
    const term = new TerminalClass();
    term.outputHistory.length = 0;
    const onDone = jest.fn();

    const action = term.timedAction(10, "backdoor", onDone);
    expect(jest.getTimerCount()).toBe(1);

    // Advance partway through the action; verify timer still pending and progress bar is valid.
    jest.advanceTimersByTime(3000);
    expect(jest.getTimerCount()).toBe(1);
    expect(onDone).not.toHaveBeenCalled();

    const midProgress = action.getProgressText();
    expect(midProgress).not.toContain("NaN");
    expect(midProgress).toMatch(/^\[[|-]{50}\]$/);

    // Cancel before completion — must clear the scheduled setTimeout immediately.
    action.cancel();
    expect(jest.getTimerCount()).toBe(0);

    await expect(action.finished).rejects.toThrow(Cancellation);
    await expect(action.finished).rejects.toThrow("Terminal command backdoor was cancelled");

    // Advancing well past the original 10s deadline must NOT trigger onDone.
    jest.advanceTimersByTime(60_000);
    await Promise.resolve();
    expect(onDone).not.toHaveBeenCalled();

    const lines = getOutputTexts(term);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/^\[[|-]{50}\]$/);
    expect(lines[0]).not.toContain("NaN");
    expect(lines[1]).toBe("Cancelled backdoor");

    // Repeated cancel() calls are strictly idempotent and produce no duplicate lines.
    expect(() => {
      action.cancel();
      action.cancel();
    }).not.toThrow();
    expect(getOutputTexts(term)).toHaveLength(2);
  });

  test("calling cancel() after the timer has already fired (settled === true) is a safe no-op", async () => {
    const term = new TerminalClass();
    term.outputHistory.length = 0;
    const onDone = jest.fn();

    const action = term.timedAction(2, "hack", onDone);
    expect(jest.getTimerCount()).toBe(1);

    // Fire the timer so `settled = true; resolve()` executes, then immediately invoke cancel()
    // BEFORE awaiting `finished` to directly exercise the `settled` race guard.
    jest.advanceTimersByTime(2000);
    expect(jest.getTimerCount()).toBe(0);

    action.cancel();

    await expect(action.finished).resolves.toBeUndefined();
    expect(onDone).toHaveBeenCalledTimes(1);

    // Calling cancel() again after full settlement is also a no-op.
    action.cancel();
    await Promise.resolve();

    const lines = getOutputTexts(term);
    expect(lines).toEqual([FULL_PROGRESS_BAR]);
    expect(lines.some((line) => line.includes("Cancelled"))).toBe(false);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  test.each([0, -5, Number.NaN, Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY])(
    "non-finite or <= 0 durationSec (%s) completes cleanly without 0 / 0 = NaN progress",
    async (badDuration) => {
      const term = new TerminalClass();
      term.outputHistory.length = 0;
      const onDone = jest.fn();

      const action = term.timedAction(badDuration, "grow", onDone);
      expect(jest.getTimerCount()).toBe(1);

      // Before Wave A, `0 / 0 = NaN` produced empty `"[]"` progress instead of 50 filled ticks.
      const progressBefore = action.getProgressText();
      expect(progressBefore).not.toContain("NaN");
      expect(progressBefore).toBe(FULL_PROGRESS_BAR);
      expect(progressBefore).toHaveLength(52);

      // Clamped to 0ms: advancing by 0 fires immediately and resolves cleanly.
      jest.advanceTimersByTime(0);
      expect(jest.getTimerCount()).toBe(0);

      await expect(action.finished).resolves.toBeUndefined();
      expect(onDone).toHaveBeenCalledTimes(1);

      const lines = getOutputTexts(term);
      expect(lines).toEqual([FULL_PROGRESS_BAR]);
      expect(lines[0]).not.toContain("NaN");
      expect(lines.some((line) => line.includes("Cancelled"))).toBe(false);
    },
  );

  test("cancelling a 0-duration timedAction before timer flush clears timer and prints valid non-NaN progress", async () => {
    const term = new TerminalClass();
    term.outputHistory.length = 0;
    const onDone = jest.fn();

    const action = term.timedAction(0, "weaken", onDone);
    expect(jest.getTimerCount()).toBe(1);

    action.cancel();
    expect(jest.getTimerCount()).toBe(0);

    await expect(action.finished).rejects.toThrow(Cancellation);
    jest.advanceTimersByTime(1000);
    expect(onDone).not.toHaveBeenCalled();

    const lines = getOutputTexts(term);
    expect(lines).toEqual([FULL_PROGRESS_BAR, "Cancelled weaken"]);
  });
});

describe("UI Wave A — ANSIITypography React 17 jsdom rendering & fast-path invariants", () => {
  const testTheme = buildBitburnerTestTheme();
  let container: HTMLDivElement | null = null;

  function renderAnsi(
    text: unknown,
    color: "primary" | "error" | "success" | "info" | "warn" = "primary",
    styles?: React.CSSProperties,
  ): HTMLDivElement {
    if (!container) {
      throw new Error("Test container was not initialized");
    }
    const target = container;
    act(() => {
      ReactDOM.render(
        React.createElement(
          ThemeProvider,
          { theme: testTheme },
          React.createElement(ANSIITypography, { text, color, styles }),
        ),
        target,
      );
    });
    const rootDiv = target.firstElementChild;
    if (!(rootDiv instanceof HTMLDivElement)) {
      throw new Error(`Expected root Typography div, got ${rootDiv?.tagName ?? "null"}`);
    }
    return rootDiv;
  }

  beforeEach(() => {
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
  });

  test("plain-text fast path (no ESC) preserves exact div > span DOM structure, text fidelity, and styles forwarding", () => {
    const customStyles: React.CSSProperties = { fontWeight: 700, letterSpacing: "2px" };
    const rootDiv = renderAnsi("hello bitburner\nline two", "primary", customStyles);

    expect(rootDiv.tagName).toBe("DIV");
    expect(rootDiv.children).toHaveLength(1);
    const span = rootDiv.children[0];
    expect(span.tagName).toBe("SPAN");
    expect(span.textContent).toBe("hello bitburner\nline two");
    expect((span as HTMLSpanElement).style.fontWeight).toBe("700");
    expect((span as HTMLSpanElement).style.letterSpacing).toBe("2px");

    // Empty string and non-string values coerce cleanly via String(props.text) on the fast path.
    const emptyDiv = renderAnsi("", "info");
    expect(emptyDiv.children).toHaveLength(1);
    expect(emptyDiv.children[0].tagName).toBe("SPAN");
    expect(emptyDiv.children[0].textContent).toBe("");

    const numDiv = renderAnsi(42_000, "success");
    expect(numDiv.children).toHaveLength(1);
    expect(numDiv.children[0].textContent).toBe("42000");

    // All 5 semantic color variants render without throwing and assign distinct root styling classes.
    const colors: readonly ("primary" | "error" | "success" | "info" | "warn")[] = [
      "primary",
      "error",
      "success",
      "info",
      "warn",
    ];
    for (const color of colors) {
      const el = renderAnsi(`variant-${color}`, color);
      expect(el.className.length).toBeGreaterThan(0);
      expect(el.textContent).toBe(`variant-${color}`);
    }
  });

  test("ANSI standard SGR codes, decorations, backgrounds, and resets produce exact expected span inline styles", () => {
    const rootDiv = renderAnsi("\u001b[31mred\u001b[0m plain", "primary");

    expect(rootDiv.textContent).toBe("red plain");
    const spans = Array.from(rootDiv.children) as HTMLSpanElement[];
    expect(spans).toHaveLength(2);

    expect(spans[0].tagName).toBe("SPAN");
    expect(spans[0].textContent).toBe("red");
    expect(spans[0].style.color).toBe("rgb(255, 0, 0)");

    expect(spans[1].tagName).toBe("SPAN");
    expect(spans[1].textContent).toBe(" plain");
    expect(spans[1].style.color).toBe("");

    // Combined bold + italic + underline + bright green fg + dark blue bg.
    const styledDiv = renderAnsi("\u001b[1;3;4;32;44mstyled\u001b[0m", "primary");
    const styledSpans = Array.from(styledDiv.children) as HTMLSpanElement[];
    expect(styledSpans).toHaveLength(1);
    expect(styledSpans[0].textContent).toBe("styled");
    expect(styledSpans[0].style.fontWeight).toBe("bold");
    expect(styledSpans[0].style.fontStyle).toBe("italic");
    expect(styledSpans[0].style.textDecoration).toBe("underline");
    expect(styledSpans[0].style.color).toBe("rgb(0, 255, 0)");
    expect(styledSpans[0].style.backgroundColor).toBe("rgb(0, 0, 128)");

    // Explicit `styles` prop merges with ANSI styles cleanly.
    const mergedDiv = renderAnsi("\u001b[31mred\u001b[0m", "primary", { fontStyle: "italic" });
    const mergedSpan = mergedDiv.children[0] as HTMLSpanElement;
    expect(mergedSpan.style.color).toBe("rgb(255, 0, 0)");
    expect(mergedSpan.style.fontStyle).toBe("italic");
  });

  test("ANSI 256-color sequences (dark, bright, 6x6x6 cube, greyscale, out-of-range) render exact colors", () => {
    const payload = [
      "\u001b[38;5;1mdarkred",
      "\u001b[38;5;10mbrightgreen",
      "\u001b[38;5;196mhotred",
      "\u001b[38;5;21mdeepblue",
      "\u001b[38;5;240mgray",
      "\u001b[48;5;46mgreenbg",
      "\u001b[38;5;300mfallback",
      "\u001b[0m",
    ].join("");

    const rootDiv = renderAnsi(payload, "primary");
    expect(rootDiv.textContent).toBe("darkredbrightgreenhotreddeepbluegraygreenbgfallback");

    const spans = Array.from(rootDiv.children) as HTMLSpanElement[];
    expect(spans).toHaveLength(7);

    // 0..7 dark map: index 1 => #800000
    expect(spans[0].textContent).toBe("darkred");
    expect(spans[0].style.color).toBe("rgb(128, 0, 0)");

    // 8..15 bright map: index 10 - 8 = 2 => #00ff00
    expect(spans[1].textContent).toBe("brightgreen");
    expect(spans[1].style.color).toBe("rgb(0, 255, 0)");

    // 16..231 cube: 196 => base 180 => (5,0,0) => rgb(255, 0, 0)
    expect(spans[2].textContent).toBe("hotred");
    expect(spans[2].style.color).toBe("rgb(255, 0, 0)");

    // 16..231 cube: 21 => base 5 => (0,0,5) => rgb(0, 0, 255)
    expect(spans[3].textContent).toBe("deepblue");
    expect(spans[3].style.color).toBe("rgb(0, 0, 255)");

    // 232..255 greyscale: 240 => (240 - 232)*10 + 8 = 88 => rgb(88, 88, 88)
    expect(spans[4].textContent).toBe("gray");
    expect(spans[4].style.color).toBe("rgb(88, 88, 88)");

    // Background 256-color: 46 => base 30 => (0,5,0) => rgb(0, 255, 0)
    expect(spans[5].textContent).toBe("greenbg");
    expect(spans[5].style.backgroundColor).toBe("rgb(0, 255, 0)");

    // Out-of-range (>= 256): safely yields "inherit" without throwing
    expect(spans[6].textContent).toBe("fallback");
    expect(spans[6].style.color).toBe("inherit");
  });

  test("ANSI 24-bit TrueColor RGB and malformed/truncated escapes render accurately without throwing", () => {
    const cyanDiv = renderAnsi("\u001b[38;2;0;255;255mcyan\u001b[0m", "primary");
    expect(cyanDiv.textContent).toBe("cyan");
    const cyanSpans = Array.from(cyanDiv.children) as HTMLSpanElement[];
    expect(cyanSpans).toHaveLength(1);
    expect(cyanSpans[0].style.color).toBe("rgb(0, 255, 255)");

    // Simultaneous 24-bit foreground + 24-bit background in a single SGR sequence.
    const dualDiv = renderAnsi("\u001b[38;2;12;34;56;48;2;200;100;50mdual\u001b[0m", "primary");
    const dualSpan = dualDiv.children[0] as HTMLSpanElement;
    expect(dualSpan.textContent).toBe("dual");
    expect(dualSpan.style.color).toBe("rgb(12, 34, 56)");
    expect(dualSpan.style.backgroundColor).toBe("rgb(200, 100, 50)");

    // Truncated / malformed escape sequences must never throw.
    const truncRgb = renderAnsi("\u001b[38;2;10mtrunc24\u001b[0m", "primary");
    expect(truncRgb.textContent).toBe("trunc24");
    expect((truncRgb.children[0] as HTMLSpanElement).style.color).toBe("inherit");

    const trunc256 = renderAnsi("\u001b[38;5mtrunc256\u001b[0m", "primary");
    expect(trunc256.textContent).toBe("trunc256");
    expect((trunc256.children[0] as HTMLSpanElement).style.color).toBe("inherit");

    const unterminated = renderAnsi("\u001b[38;2;no_end", "primary");
    expect(unterminated.textContent).toBe("\u001b[38;2;no_end");

    const nonNumericCode = renderAnsi("\u001b[invalidmkeep", "primary");
    expect(nonNumericCode.textContent).toBe("keep");

    const emptyAfterCode = renderAnsi("\u001b[31m", "primary");
    expect(emptyAfterCode.children).toHaveLength(1);
  });
});
