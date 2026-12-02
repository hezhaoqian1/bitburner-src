import { Settings } from "../../src/Settings/Settings";
import {
  FormatsNeedToChange,
  formatBytes,
  formatMoney,
  formatNumber,
  formatPercent,
  formatRam,
} from "../../src/ui/formatNumber";
import { fixDoImportIssue, getNS, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function expectNetscriptFormatError(fn: () => unknown): void {
  let caught: unknown;
  let threw = false;
  try {
    fn();
  } catch (err) {
    threw = true;
    caught = err;
  }
  expect(threw).toBe(true);
  expect(caught).not.toBeInstanceOf(RangeError);
  expect(typeof caught).toBe("string");
  expect(String(caught)).toMatch(/fractionalDigits/i);
}

describe("Wave Q18-A: formatNumber Boundary/Rollover, formatPercent Overflow & Netscript fractionalDigits Validation (Q18-1..4)", () => {
  let savedSettings: typeof Settings | null = null;

  beforeAll(() => {
    savedSettings = structuredClone(Settings);
    initGameEnvironment();
  });

  beforeEach(() => {
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    Settings.Locale = "en";
    Settings.fractionalDigits = 3;
    Settings.hideTrailingDecimalZeros = false;
    Settings.hideThousandsSeparator = false;
    Settings.disableSuffixes = false;
    Settings.useEngineeringNotation = false;
    Settings.UseIEC60027_2 = false;
    Settings.CurrencySymbol = "$";
    Settings.CurrencySymbolAfterValue = false;
    FormatsNeedToChange.emit();
    setupBasicTestingEnvironment();
  });

  afterEach(() => {
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    FormatsNeedToChange.emit();
    jest.restoreAllMocks();
  });

  test("Q18-1: formatNumber near 1e33 never produces NaNundefined or 1,000.000n and transitions cleanly to 1.000e33", () => {
    // IEEE-754 Math.log10(9.999999999999998e32) === 33 -> suffixIndex 11 out of bounds previously returned "NaNundefined"
    expect(formatNumber(9.999999999999998e32)).toBe("1.000e33");
    expect(formatNumber(-9.999999999999998e32)).toBe("-1.000e33");

    // 999.9999e30 rounds to 1000n -> previously stayed "1,000.000n" when suffixIndex + 1 was out of bounds
    expect(formatNumber(999.9999e30)).toBe("1.000e33");
    expect(formatNumber(-999.9999e30)).toBe("-1.000e33");

    // Zero-decimal rollover at the top "n" suffix also rolls cleanly into 1.000e33 (not "1,000n")
    expect(formatNumber(999.9e30, 0)).toBe("1.000e33");
    expect(formatNumber(-999.9e30, 0)).toBe("-1.000e33");

    // Values safely below rollover still use the "n" suffix cleanly
    expect(formatNumber(999.9994e30)).toBe("999.999n");
    expect(formatNumber(-999.9994e30)).toBe("-999.999n");
    expect(formatNumber(1e33)).toBe("1.000e33");
    expect(formatNumber(-1e33)).toBe("-1.000e33");
  });

  test("Q18-2: formatNumber with fractionalDigits = 0 rolls 999,999 up to 1m instead of 1,000k", () => {
    expect(formatNumber(999_999, 0)).toBe("1m");
    expect(formatNumber(-999_999, 0)).toBe("-1m");
    expect(formatNumber(999_500, 0)).toBe("1m");
    expect(formatNumber(-999_500, 0)).toBe("-1m");

    // Values that round to 999k must not roll over prematurely
    expect(formatNumber(999_499, 0)).toBe("999k");
    expect(formatNumber(-999_499, 0)).toBe("-999k");

    // Higher suffix zero-decimal rollover
    expect(formatNumber(999_999_999, 0)).toBe("1b");
    expect(formatNumber(-999_999_999, 0)).toBe("-1b");
  });

  test("Q18-3: formatPercent handles huge finite values (>= multStart) in x-form instead of overflowing to ∞%", () => {
    expect(formatPercent(1e307)).toBe("x1.000e307");
    expect(formatPercent(-1e307)).toBe("x-1.000e307");
    expect(formatPercent(Number.MAX_VALUE)).toBe("x1.798e308");
    expect(formatPercent(-Number.MAX_VALUE)).toBe("x-1.798e308");

    // True infinities and NaN retain exact special formatting
    expect(formatPercent(Number.POSITIVE_INFINITY)).toBe("∞%");
    expect(formatPercent(Number.NEGATIVE_INFINITY)).toBe("-∞%");
    expect(formatPercent(Number.NaN)).toBe("NaN%");

    // Explicit multStart = Infinity still guards finite * 100 overflow cleanly
    expect(formatPercent(1e307, 2, Number.POSITIVE_INFINITY)).toBe("∞%");
    expect(formatPercent(-1e307, 2, Number.POSITIVE_INFINITY)).toBe("-∞%");

    // Existing normal & mult-form controls remain unchanged
    expect(formatPercent(1234.56789)).toBe("123,456.79%");
    expect(formatPercent(-1234.56789)).toBe("-123,456.79%");
    expect(formatPercent(1e6)).toBe("x1.00m");
    expect(formatPercent(-1e6)).toBe("x-1.00m");
  });

  test("Q18-4: ns.format.* rejects invalid fractionalDigits with clean Netscript errors while direct format* defensively clamps [0, 20]", () => {
    const ns = getNS();

    // 1. Netscript APIs reject out-of-range, non-integer, and non-finite fractionalDigits with clean Netscript errors (never raw RangeError)
    for (const badDigits of [-1, 21, 1.5, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expectNetscriptFormatError(() => ns.format.number(1234, badDigits));
      expectNetscriptFormatError(() => ns.format.ram(8, badDigits));
      expectNetscriptFormatError(() => ns.format.percent(0.5, badDigits));
    }

    // Valid boundary integers (0 and 20) still succeed cleanly via Netscript
    expect(ns.format.number(1234, 0)).toBe("1k");
    expect(ns.format.number(1, 20)).toBe("1.00000000000000000000");
    expect(ns.format.ram(8, 0)).toBe("8GB");
    expect(ns.format.ram(8, 20)).toBe("8.00000000000000000000GB");
    expect(ns.format.percent(0.5, 0)).toBe("50%");
    expect(ns.format.percent(0.5, 20)).toBe("50.00000000000000000000%");

    // 2. Direct internal UI calls defensively sanitize out-of-range / non-integer / non-finite fractionalDigits without throwing RangeError
    expect(formatNumber(1234, -1)).toBe("1k");
    expect(formatNumber(1234, 21)).toBe("1.23400000000000000000k");
    expect(formatNumber(1234, 1.5)).toBe("1.2k");
    expect(formatNumber(1234, Number.NaN)).toBe("1.234k");
    expect(formatNumber(1234, Number.POSITIVE_INFINITY)).toBe("1.234k");

    expect(formatRam(8, -1)).toBe("8GB");
    expect(formatRam(8, 21)).toBe("8.00000000000000000000GB");
    expect(formatRam(8, 1.5)).toBe("8.0GB");
    expect(formatRam(8, Number.POSITIVE_INFINITY)).toBe("8.00GB");

    expect(formatBytes(512, -5)).toBe("512B");
    expect(formatBytes(512, Number.NaN)).toBe("512.0B");

    expect(formatPercent(0.5, -1)).toBe("50%");
    expect(formatPercent(0.5, 21)).toBe("50.00000000000000000000%");
    expect(formatPercent(0.5, 1.5)).toBe("50.0%");
    expect(formatPercent(0.5, Number.POSITIVE_INFINITY)).toBe("50.00%");

    // Corrupted Settings.fractionalDigits still formats money safely without throwing RangeError
    Settings.fractionalDigits = 99;
    expect(formatMoney(1234)).toBe("$1.23400000000000000000k");
    Settings.fractionalDigits = -5;
    expect(formatMoney(1234)).toBe("$1k");
    Settings.fractionalDigits = Number.NaN;
    expect(formatMoney(1234)).toBe("$1.234k");
  });
});
