/**
 * Wave Q9-C (Q9-5 & Q9-6) — Settings Validation + RunningScript & MoneySourceTracker Reviver Hardening.
 *
 * Reproduces and verifies:
 *   Q9-5 (P1): `loadSettings()` accepting invalid `Locale`, out-of-range `fractionalDigits`,
 *              negative `AutosaveInterval` (5Hz IndexedDB storm + `engine.tsx` `=== 0` check),
 *              and invalid numeric capacity/page/font/interval bounds.
 *   Q9-6 (P1): `RunningScript.jsonReviver` leaking non-string `title`, invalid `args` entries,
 *              non-finite money/exp/offlineRunningTime, and non-boolean `temporary` (while preserving
 *              `BaseServer` rejection of invalid `ramUsage`/`threads`); plus `MoneySourceTracker`
 *              missing `jsonReviver` and `record()` NaN/Infinity poisoning.
 */

import { Engine } from "../../src/engine";
import * as SaveObjectModule from "../../src/SaveObject";
import { RunningScript } from "../../src/Script/RunningScript";
import { GetServer, loadAllServers } from "../../src/Server/AllServers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { createDefaultSettings, Settings } from "../../src/Settings/Settings";
import { loadSettings, resetSettings } from "../../src/Settings/SettingsUtils";
import { FormatsNeedToChange, formatNumber } from "../../src/ui/formatNumber";
import { Replacer, Reviver } from "../../src/utils/GenericReviver";
import { MoneySourceTracker } from "../../src/utils/MoneySourceTracker";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

describe("Wave Q9-C — Settings Validation (Q9-5) & RunningScript / MoneySourceTracker Hardening (Q9-6)", () => {
  beforeAll(() => {
    initGameEnvironment();
    FormatsNeedToChange.emit();
  });

  beforeEach(() => {
    setupBasicTestingEnvironment();
    resetSettings();
    FormatsNeedToChange.emit();
    jest.spyOn(SnackbarEvents, "emit").mockImplementation(() => {});
    jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    resetSettings();
    FormatsNeedToChange.emit();
    jest.restoreAllMocks();
  });

  describe("[Q9-5] loadSettings() validation & Engine autosave guard", () => {
    test("rejects invalid Settings.Locale and out-of-range Settings.fractionalDigits so FormatsNeedToChange & formatNumber never throw RangeError", () => {
      for (const badLocale of ["not_a_valid_locale!!!", "", "   ", "12345"]) {
        loadSettings(JSON.stringify({ Locale: badLocale }));
        expect(Settings.Locale).toBe("en");
        expect(() => FormatsNeedToChange.emit()).not.toThrow();
        expect(() => formatNumber(1234.56)).not.toThrow();
      }

      // Valid locales are preserved
      loadSettings(JSON.stringify({ Locale: "de-DE" }));
      expect(Settings.Locale).toBe("de-DE");
      expect(() => FormatsNeedToChange.emit()).not.toThrow();
      expect(() => formatNumber(1234.56)).not.toThrow();

      // Out-of-range or non-integer fractionalDigits reset to default (3)
      for (const badDigits of [-1, 21, 999, 1.5, -0.5]) {
        loadSettings(JSON.stringify({ fractionalDigits: badDigits }));
        expect(Settings.fractionalDigits).toBe(3);
        expect(() => FormatsNeedToChange.emit()).not.toThrow();
        expect(() => formatNumber(1234.56)).not.toThrow();
      }

      // Valid integer bounds [0, 20] are preserved
      for (const goodDigits of [0, 3, 20]) {
        loadSettings(JSON.stringify({ fractionalDigits: goodDigits }));
        expect(Settings.fractionalDigits).toBe(goodDigits);
        expect(() => FormatsNeedToChange.emit()).not.toThrow();
        expect(() => formatNumber(1234.56)).not.toThrow();
      }
    });

    test("resets negative AutosaveInterval to default 60, preserves 0 and 777, and Engine.updateGame treats <= 0 as disabled & heals non-finite", () => {
      for (const negInterval of [-5, -60, -0.1]) {
        loadSettings(JSON.stringify({ AutosaveInterval: negInterval }));
        expect(Settings.AutosaveInterval).toBe(60);
      }

      // 0 (disabled) and custom > 600 (777) MUST remain untouched
      loadSettings(JSON.stringify({ AutosaveInterval: 0 }));
      expect(Settings.AutosaveInterval).toBe(0);

      loadSettings(JSON.stringify({ AutosaveInterval: 777 }));
      expect(Settings.AutosaveInterval).toBe(777);

      // Engine.updateGame autosave counter block: runtime-mutated negative AutosaveInterval must NOT trigger saveGame() storm
      const saveSpy = jest.spyOn(SaveObjectModule, "saveGame").mockResolvedValue(undefined);
      Engine.Counters.autoSaveCounter = 0;
      Settings.SuppressAutosaveDisabledWarnings = true;
      Settings.AutosaveInterval = -5;
      Engine.updateGame(1);
      expect(saveSpy).not.toHaveBeenCalled();
      expect(Engine.Counters.autoSaveCounter).toBe(60 * 5);

      // Runtime-mutated NaN / Infinity AutosaveInterval heals to 60 and schedules 60 * 5 ticks
      for (const badRuntime of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
        saveSpy.mockClear();
        Engine.Counters.autoSaveCounter = 0;
        Settings.AutosaveInterval = badRuntime;
        Engine.updateGame(1);
        expect(Settings.AutosaveInterval).toBe(60);
        expect(Engine.Counters.autoSaveCounter).toBe(60 * 5);
        expect(saveSpy).toHaveBeenCalledTimes(1);
      }
    });

    test("validates numeric capacity, pagination, tail interval, Monaco, and RFA delay bounds while preserving valid boundary values", () => {
      const defaults = createDefaultSettings();
      loadSettings(
        JSON.stringify({
          MaxRecentScriptsCapacity: -1,
          MaxLogCapacity: -10,
          MaxPortCapacity: 0,
          MaxTerminalCapacity: 0,
          ActiveScriptsServerPageSize: 0,
          ActiveScriptsScriptPageSize: 2.5,
          TailRenderInterval: 50,
          MonacoFontSize: 0,
          MonacoTabSize: 1.5,
          RemoteFileApiReconnectionDelay: -5,
        }),
      );
      expect(Settings.MaxRecentScriptsCapacity).toBe(defaults.MaxRecentScriptsCapacity);
      expect(Settings.MaxLogCapacity).toBe(defaults.MaxLogCapacity);
      expect(Settings.MaxPortCapacity).toBe(defaults.MaxPortCapacity);
      expect(Settings.MaxTerminalCapacity).toBe(defaults.MaxTerminalCapacity);
      expect(Settings.ActiveScriptsServerPageSize).toBe(defaults.ActiveScriptsServerPageSize);
      expect(Settings.ActiveScriptsScriptPageSize).toBe(defaults.ActiveScriptsScriptPageSize);
      expect(Settings.TailRenderInterval).toBe(defaults.TailRenderInterval);
      expect(Settings.MonacoFontSize).toBe(defaults.MonacoFontSize);
      expect(Settings.MonacoTabSize).toBe(defaults.MonacoTabSize);
      expect(Settings.RemoteFileApiReconnectionDelay).toBe(defaults.RemoteFileApiReconnectionDelay);

      // Non-integer MaxRecentScriptsCapacity & MonacoTabSize also reset
      loadSettings(JSON.stringify({ MaxRecentScriptsCapacity: 3.5, MonacoTabSize: 0 }));
      expect(Settings.MaxRecentScriptsCapacity).toBe(defaults.MaxRecentScriptsCapacity);
      expect(Settings.MonacoTabSize).toBe(defaults.MonacoTabSize);

      // Valid boundary values preserved cleanly
      loadSettings(
        JSON.stringify({
          MaxRecentScriptsCapacity: 0,
          MaxLogCapacity: 0,
          MaxPortCapacity: 1,
          MaxTerminalCapacity: 1,
          ActiveScriptsServerPageSize: 1,
          ActiveScriptsScriptPageSize: 1,
          TailRenderInterval: 100,
          MonacoFontSize: 1,
          MonacoTabSize: 1,
          RemoteFileApiReconnectionDelay: 0,
        }),
      );
      expect(Settings.MaxRecentScriptsCapacity).toBe(0);
      expect(Settings.MaxLogCapacity).toBe(0);
      expect(Settings.MaxPortCapacity).toBe(1);
      expect(Settings.MaxTerminalCapacity).toBe(1);
      expect(Settings.ActiveScriptsServerPageSize).toBe(1);
      expect(Settings.ActiveScriptsScriptPageSize).toBe(1);
      expect(Settings.TailRenderInterval).toBe(100);
      expect(Settings.MonacoFontSize).toBe(1);
      expect(Settings.MonacoTabSize).toBe(1);
      expect(Settings.RemoteFileApiReconnectionDelay).toBe(0);
    });
  });

  describe("[Q9-6] RunningScript.jsonReviver & MoneySourceTracker hardening", () => {
    test("RunningScript.jsonReviver sanitizes non-string title, invalid args, non-finite money/exp/offlineRunningTime, and non-boolean temporary without masking invalid ramUsage/threads", () => {
      const corruptRunningScriptJson = JSON.stringify({
        ctor: "RunningScript",
        data: {
          args: ["ok", 42, -0, true, null, { bad: 1 }, [1, 2], "end"],
          dataMap: {},
          filename: "worker.js",
          offlineExpGained: null,
          offlineMoneyMade: "bad",
          offlineRunningTime: -12,
          onlineExpGained: null,
          onlineMoneyMade: null,
          onlineRunningTime: 5,
          ramUsage: 1.6,
          server: "home",
          title: { malicious: "react-child-crash" },
          threads: 2,
          temporary: "yes",
        },
      });

      const revived = JSON.parse(corruptRunningScriptJson, Reviver) as RunningScript;
      expect(revived).toBeInstanceOf(RunningScript);
      expect(revived.title_).toBeNull();
      expect(revived.title).toBe("worker.js ok 42 0 true end");
      expect(revived.args).toStrictEqual(["ok", 42, 0, true, "end"]);
      expect(Object.is(revived.args[2], 0)).toBe(true);
      expect(revived.onlineMoneyMade).toBe(0);
      expect(revived.offlineMoneyMade).toBe(0);
      expect(revived.onlineExpGained).toBe(0);
      expect(revived.offlineExpGained).toBe(0);
      expect(revived.offlineRunningTime).toBe(0.01);
      expect(revived.onlineRunningTime).toBe(5);
      expect(revived.temporary).toBe(false);

      // Direct reviver call with NaN/Infinity/-0 values & valid string title / temporary: true
      const directRevived = RunningScript.jsonReviver({
        ctor: "RunningScript",
        data: {
          args: [Number.NaN, Number.POSITIVE_INFINITY, -0, "keep"],
          dataMap: {},
          filename: "keep.js",
          offlineExpGained: -0,
          offlineMoneyMade: Number.POSITIVE_INFINITY,
          offlineRunningTime: -0,
          onlineExpGained: Number.NaN,
          onlineMoneyMade: -0,
          onlineRunningTime: 10,
          ramUsage: 2,
          server: "home",
          title: "Custom Title",
          threads: 1,
          temporary: true,
        },
      });
      expect(directRevived.title_).toBe("Custom Title");
      expect(directRevived.title).toBe("Custom Title");
      expect(directRevived.args).toStrictEqual([0, "keep"]);
      expect(Object.is(directRevived.args[0], 0)).toBe(true);
      expect(Object.is(directRevived.offlineExpGained, 0)).toBe(true);
      expect(directRevived.offlineMoneyMade).toBe(0);
      expect(Object.is(directRevived.offlineRunningTime, 0)).toBe(true);
      expect(directRevived.onlineExpGained).toBe(0);
      expect(Object.is(directRevived.onlineMoneyMade, 0)).toBe(true);
      expect(directRevived.temporary).toBe(true);

      // CRITICAL CONTRACT: RunningScript with ramUsage: null or threads: 0 MUST still be rejected by loadAllServers()
      const badRamAndThreadsPayload = JSON.stringify({
        home: {
          ctor: "Server",
          data: {
            hostname: "home",
            ip: "10.0.0.1",
            maxRam: 32,
            hasAdminRights: true,
            runningScripts: [
              {
                ctor: "RunningScript",
                data: {
                  args: [],
                  dataMap: {},
                  filename: "bad1.js",
                  offlineExpGained: 0,
                  offlineMoneyMade: 0,
                  offlineRunningTime: 0,
                  onlineExpGained: 0,
                  onlineMoneyMade: 0,
                  onlineRunningTime: 1,
                  ramUsage: null,
                  server: "home",
                  threads: 1,
                  temporary: false,
                },
              },
              {
                ctor: "RunningScript",
                data: {
                  args: [],
                  dataMap: {},
                  filename: "bad2.js",
                  offlineExpGained: 0,
                  offlineMoneyMade: 0,
                  offlineRunningTime: 0,
                  onlineExpGained: 0,
                  onlineMoneyMade: 0,
                  onlineRunningTime: 1,
                  ramUsage: 1.6,
                  server: "home",
                  threads: 0,
                  temporary: false,
                },
              },
            ],
          },
        },
      });
      loadAllServers(badRamAndThreadsPayload);
      const home = GetServer(SpecialServers.Home);
      expect(home?.savedScripts).toStrictEqual([]);
    });

    test("MoneySourceTracker.jsonReviver sanitizes null/NaN/Infinity/string/prototype-pollution fields and record() blocks NaN/Infinity poisoning", () => {
      const poisonedJson =
        '{"ctor":"MoneySourceTracker","data":{"__proto__":{"polluted":true},"constructor":"evil","record":"boom","casino":null,"hacking":"bad","work":5000,"servers":-250,"stock":-0,"total":4750,"extraUnknown":999}}';

      const revived: unknown = JSON.parse(poisonedJson, Reviver);
      expect(revived).toBeInstanceOf(MoneySourceTracker);
      if (!(revived instanceof MoneySourceTracker)) {
        return;
      }
      expect(Object.getPrototypeOf(revived)).toBe(MoneySourceTracker.prototype);
      expect(revived.constructor).toBe(MoneySourceTracker);
      expect(typeof revived.record).toBe("function");
      expect(Object.hasOwn(revived, "extraUnknown")).toBe(false);
      expect((revived as unknown as Record<string, unknown>).polluted).toBeUndefined();
      expect(revived.casino).toBe(0);
      expect(revived.hacking).toBe(0);
      expect(revived.work).toBe(5000);
      expect(revived.servers).toBe(-250);
      expect(Object.is(revived.stock, 0)).toBe(true);
      expect(revived.total).toBe(4750);

      // Direct jsonReviver with NaN / Infinity / -Infinity
      const directRevived = MoneySourceTracker.jsonReviver({
        ctor: "MoneySourceTracker",
        data: {
          casino: Number.NaN,
          hacking: Number.POSITIVE_INFINITY,
          crime: Number.NEGATIVE_INFINITY,
          gang: 1200,
          total: 1200,
        },
      });
      expect(directRevived.casino).toBe(0);
      expect(directRevived.hacking).toBe(0);
      expect(directRevived.crime).toBe(0);
      expect(directRevived.gang).toBe(1200);
      expect(directRevived.total).toBe(1200);

      // record() rejects NaN, +Infinity, -Infinity without poisoning source or total
      revived.record(Number.NaN, "work");
      revived.record(Number.POSITIVE_INFINITY, "work");
      revived.record(Number.NEGATIVE_INFINITY, "work");
      expect(revived.work).toBe(5000);
      expect(revived.total).toBe(4750);

      // record() heals pre-existing runtime NaN before accumulating finite amounts
      revived.casino = Number.NaN;
      revived.total = Number.NaN;
      revived.record(250, "casino");
      expect(revived.casino).toBe(250);
      expect(revived.total).toBe(250);

      // Save round-trip preserves exact MoneySourceTracker schema with 0 drift
      const roundTripped = JSON.parse(JSON.stringify(revived, Replacer), Reviver) as MoneySourceTracker;
      expect(roundTripped).toBeInstanceOf(MoneySourceTracker);
      expect(roundTripped.work).toBe(5000);
      expect(roundTripped.servers).toBe(-250);
      expect(roundTripped.casino).toBe(250);
      expect(roundTripped.total).toBe(250);
    });
  });
});
