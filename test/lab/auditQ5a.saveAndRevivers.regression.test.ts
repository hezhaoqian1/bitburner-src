import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import {
  BladeburnerActionType,
  BladeburnerBlackOpName,
  BladeburnerContractName,
  BladeburnerGeneralActionName,
  BladeburnerOperationName,
  CrimeType,
} from "@enums";
import { Player, setPlayer } from "@player";
import { Bladeburner } from "../../src/Bladeburner/Bladeburner";
import { BlackOperation } from "../../src/Bladeburner/Actions/BlackOperation";
import { Operation } from "../../src/Bladeburner/Actions/Operation";
import { ActionHeader } from "../../src/Bladeburner/ui/ActionHeader";
import { Crimes } from "../../src/Crime/Crimes";
import { loadFactions } from "../../src/Faction/Factions";
import { resetGangs } from "../../src/Gang/AllGangs";
import { HacknetServer } from "../../src/Hacknet/HacknetServer";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import {
  calculateCurrentShareBonus,
  clearPendingUIShareJobs,
  pendingUIShareJobIds,
  registerPendingUIShareJob,
  ShareBonusTime,
  startSharing,
} from "../../src/NetworkShare/Share";
import { PlayerObject } from "../../src/PersonObjects/Player/PlayerObject";
import { Sleeve } from "../../src/PersonObjects/Sleeve/Sleeve";
import { SleeveBladeburnerWork } from "../../src/PersonObjects/Sleeve/Work/SleeveBladeburnerWork";
import { SleeveCrimeWork } from "../../src/PersonObjects/Sleeve/Work/SleeveCrimeWork";
import { getSaveData, loadGame } from "../../src/SaveObject";
import {
  AddToAllServers,
  commitAllServers,
  GetServer,
  parseAllServersSave,
  prestigeAllServers,
} from "../../src/Server/AllServers";
import { Server } from "../../src/Server/Server";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Settings } from "../../src/Settings/Settings";
import { TTheme } from "../../src/Themes/ui/Theme";
import type { IPAddress } from "../../src/Types/strings";
import { CrimeWork } from "../../src/Work/CrimeWork";
import { FormatsNeedToChange } from "../../src/ui/formatNumber";
import { Replacer, Reviver } from "../../src/utils/GenericReviver";
import { decodeSaveData, encodeJsonSaveString } from "../../src/utils/SaveDataUtils";
import { createProgressBarText } from "../../src/utils/helpers/createProgressBarText";

const THIRTY_DAYS_CYCLES = 12_960_000;
const THIRTY_DAYS_MS = THIRTY_DAYS_CYCLES * 200;

describe("Audit Wave Q5A — Save & Reviver Regression Suite", () => {
  beforeAll(() => {
    FormatsNeedToChange.emit();
    if (typeof window !== "undefined" && typeof window.matchMedia !== "function") {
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
    clearPendingUIShareJobs();
    resetGangs();
    setPlayer(new PlayerObject());
    Player.init();
    loadFactions("{}", Player);
    prestigeAllServers();
    const home = new Server({
      hostname: SpecialServers.Home,
      ip: "10.0.0.1" as IPAddress,
      maxRam: 64,
      adminRights: true,
      purchasedByPlayer: true,
      isConnectedTo: true,
    });
    const n00dles = new Server({
      hostname: "n00dles",
      ip: "10.0.0.2" as IPAddress,
      maxRam: 4,
      adminRights: true,
      isConnectedTo: false,
    });
    AddToAllServers(home);
    AddToAllServers(n00dles);
    Player.currentServer = SpecialServers.Home;
    Settings.SuppressLoadPopups = true;
  });

  afterEach(() => {
    clearPendingUIShareJobs();
    cancelAllPendingSpawns();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  describe("Bug #1 [P0] — Unbounded cyclesWorked / unitCompleted ULP absorption infinite loop", () => {
    test("SleeveBladeburnerWork.jsonReviver caps huge cyclesWorked and process() clamps cycles and breaks on ULP absorption", () => {
      Player.startBladeburner();
      const bb = Player.bladeburner;
      if (!bb) throw new Error("Expected Bladeburner");
      const sleeve = new Sleeve();
      sleeve.shock = 0;
      sleeve.sync = 100;

      // 1. Reviver caps 1e20 and Number.MAX_VALUE to sane 30-day ceiling while preserving normal values
      for (const extreme of [1e20, Number.MAX_VALUE]) {
        const revived = JSON.parse(
          JSON.stringify({
            ctor: "SleeveBladeburnerWork",
            data: {
              actionId: { type: BladeburnerActionType.General, name: BladeburnerGeneralActionName.FieldAnalysis },
              cyclesWorked: extreme,
              tasksCompleted: 0,
            },
          }),
          Reviver,
        ) as SleeveBladeburnerWork;
        expect(revived).toBeInstanceOf(SleeveBladeburnerWork);
        expect(Number.isFinite(revived.cyclesWorked)).toBe(true);
        expect(revived.cyclesWorked).toBeLessThanOrEqual(THIRTY_DAYS_CYCLES);
        expect(revived.cyclesWorked).toBeGreaterThanOrEqual(0);
      }

      const normalRevived = JSON.parse(
        JSON.stringify({
          ctor: "SleeveBladeburnerWork",
          data: {
            actionId: { type: BladeburnerActionType.General, name: BladeburnerGeneralActionName.FieldAnalysis },
            cyclesWorked: 120,
            tasksCompleted: 7,
          },
        }),
        Reviver,
      ) as SleeveBladeburnerWork;
      expect(normalRevived.cyclesWorked).toBe(120);
      expect(normalRevived.tasksCompleted).toBe(7);

      // 2. Runtime ULP absorption (cyclesWorked = 1e20) must break immediately instead of looping infinitely
      const ulpWork = new SleeveBladeburnerWork({
        actionId: { type: BladeburnerActionType.General, name: BladeburnerGeneralActionName.FieldAnalysis },
      });
      ulpWork.cyclesWorked = 1e20;
      const origComplete = bb.completeAction.bind(bb);
      let ulpCalls = 0;
      const completeSpy = jest.spyOn(bb, "completeAction").mockImplementation((person, actionIdent, isPlayer) => {
        ulpCalls++;
        if (ulpCalls > 5) {
          throw new Error("INFINITE_LOOP_DETECTED");
        }
        return origComplete(person, actionIdent, isPlayer);
      });
      try {
        expect(() => ulpWork.process(sleeve, 5)).not.toThrow();
        expect(ulpCalls).toBe(1);
        expect(ulpWork.cyclesWorked).toBe(0);
      } finally {
        completeSpy.mockRestore();
      }

      // 3. Unclamped incoming cycles (1e20) must be clamped and never enter ULP infinite loop
      const hugeCyclesWork = new SleeveBladeburnerWork({
        actionId: { type: BladeburnerActionType.General, name: BladeburnerGeneralActionName.Training },
      });
      let hugeCalls = 0;
      const completeSpy2 = jest.spyOn(bb, "completeAction").mockImplementation((person, actionIdent, isPlayer) => {
        hugeCalls++;
        if (hugeCalls > 20_000) {
          throw new Error("INFINITE_LOOP_DETECTED");
        }
        return origComplete(person, actionIdent, isPlayer);
      });
      try {
        expect(() => hugeCyclesWork.process(sleeve, 1e20)).not.toThrow();
        expect(hugeCalls).toBeGreaterThan(0);
        expect(hugeCalls).toBeLessThanOrEqual(20_000);
        expect(hugeCyclesWork.cyclesWorked).toBeLessThan(hugeCyclesWork.cyclesNeeded(sleeve));
      } finally {
        completeSpy2.mockRestore();
      }

      // 4. Normal multi-completion tick remains accurate (600 cycles / 150 cycles per Training = 4 completions)
      const normalWork = new SleeveBladeburnerWork({
        actionId: { type: BladeburnerActionType.General, name: BladeburnerGeneralActionName.Training },
      });
      normalWork.process(sleeve, 600);
      expect(normalWork.tasksCompleted).toBe(4);
      expect(normalWork.cyclesWorked).toBe(0);
    });

    test("SleeveCrimeWork.jsonReviver caps huge cyclesWorked and process() breaks on ULP absorption", () => {
      const sleeve = new Sleeve();
      sleeve.shock = 0;
      sleeve.sync = 100;

      for (const extreme of [1e20, Number.MAX_VALUE]) {
        const revived = JSON.parse(
          JSON.stringify({
            ctor: "SleeveCrimeWork",
            data: {
              crimeType: CrimeType.heist,
              cyclesWorked: extreme,
              tasksCompleted: 0,
            },
          }),
          Reviver,
        ) as SleeveCrimeWork;
        expect(revived).toBeInstanceOf(SleeveCrimeWork);
        expect(Number.isFinite(revived.cyclesWorked)).toBe(true);
        expect(revived.cyclesWorked).toBeLessThanOrEqual(THIRTY_DAYS_CYCLES);
      }

      // Normal 7-day progress preserved on revive
      const sevenDaysCycles = 5 * 3600 * 24 * 7;
      const normalRevived = JSON.parse(
        JSON.stringify({
          ctor: "SleeveCrimeWork",
          data: {
            crimeType: CrimeType.mug,
            cyclesWorked: sevenDaysCycles,
            tasksCompleted: 3,
          },
        }),
        Reviver,
      ) as SleeveCrimeWork;
      expect(normalRevived.cyclesWorked).toBe(sevenDaysCycles);

      // Runtime ULP absorption (cyclesWorked = 1e20) must break immediately on iteration 1
      const ulpCrime = new SleeveCrimeWork(CrimeType.shoplift);
      ulpCrime.cyclesWorked = 1e20;
      const origSuccessRate = Crimes[CrimeType.shoplift].successRate.bind(Crimes[CrimeType.shoplift]);
      let crimeCalls = 0;
      const rateSpy = jest.spyOn(Crimes[CrimeType.shoplift], "successRate").mockImplementation((p) => {
        crimeCalls++;
        if (crimeCalls > 5) {
          throw new Error("INFINITE_LOOP_DETECTED");
        }
        return origSuccessRate(p);
      });
      try {
        expect(() => ulpCrime.process(sleeve, 1)).not.toThrow();
        expect(crimeCalls).toBe(1);
        expect(ulpCrime.cyclesWorked).toBe(0);
      } finally {
        rateSpy.mockRestore();
      }

      // Normal multi-completion tick remains accurate (100 cycles / 10 cycles per Shoplift = 10 completions)
      const normalCrime = new SleeveCrimeWork(CrimeType.shoplift);
      normalCrime.process(sleeve, 100);
      expect(normalCrime.tasksCompleted).toBe(10);
      expect(normalCrime.cyclesWorked).toBe(0);
    });

    test("CrimeWork.jsonReviver caps huge unitCompleted and process() breaks on ULP absorption", () => {
      for (const extreme of [1e20, Number.MAX_VALUE]) {
        const revived = JSON.parse(
          JSON.stringify({
            ctor: "CrimeWork",
            data: {
              crimeType: CrimeType.heist,
              unitCompleted: extreme,
              cyclesWorked: 100,
              singularity: true,
            },
          }),
          Reviver,
        ) as CrimeWork;
        expect(revived).toBeInstanceOf(CrimeWork);
        expect(Number.isFinite(revived.unitCompleted)).toBe(true);
        expect(revived.unitCompleted).toBeLessThanOrEqual(THIRTY_DAYS_MS);
      }

      // Normal progress preserved on revive
      const normalRevived = JSON.parse(
        JSON.stringify({
          ctor: "CrimeWork",
          data: {
            crimeType: CrimeType.heist,
            unitCompleted: 300_000,
            cyclesWorked: 1500,
            singularity: true,
          },
        }),
        Reviver,
      ) as CrimeWork;
      expect(normalRevived.unitCompleted).toBe(300_000);

      // Runtime ULP absorption (unitCompleted = 1e20) must break immediately on iteration 1
      const ulpWork = new CrimeWork({ crimeType: CrimeType.shoplift, singularity: true });
      ulpWork.unitCompleted = 1e20;
      const origCommit = ulpWork.commit.bind(ulpWork);
      let commitCalls = 0;
      const commitSpy = jest.spyOn(ulpWork, "commit").mockImplementation(() => {
        commitCalls++;
        if (commitCalls > 5) {
          throw new Error("INFINITE_LOOP_DETECTED");
        }
        origCommit();
      });
      try {
        expect(() => ulpWork.process(1)).not.toThrow();
        expect(commitCalls).toBe(1);
        expect(ulpWork.unitCompleted).toBe(0);
      } finally {
        commitSpy.mockRestore();
      }

      // Normal multi-completion offline tick remains accurate (500 cycles * 200ms / 2000ms = 50 completions)
      const normalWork = new CrimeWork({ crimeType: CrimeType.shoplift, singularity: true });
      const normalCommitSpy = jest.spyOn(normalWork, "commit");
      normalWork.process(500);
      expect(normalCommitSpy).toHaveBeenCalledTimes(50);
      expect(normalWork.unitCompleted).toBe(0);
    });
  });

  describe("Bug #2 [P1] — Bladeburner.jsonReviver actionTimeToComplete <= 0, unsanitized numeric fields, ActionHeader & createProgressBarText", () => {
    test("Bladeburner.jsonReviver resets active action to idle when actionTimeToComplete is <= 0, NaN, null, or non-number (prevents free 0s BlackOp completion)", () => {
      const badDurations: readonly unknown[] = [0, -10, null, "bad", undefined];
      for (const badDuration of badDurations) {
        const bb = JSON.parse(
          JSON.stringify({
            ctor: "Bladeburner",
            data: {
              action: {
                type: BladeburnerActionType.BlackOp,
                name: BladeburnerBlackOpName.OperationTyphoon,
              },
              actionTimeCurrent: 0,
              actionTimeToComplete: badDuration,
              actionTimeOverflow: 0,
              rank: 500_000,
              stamina: 100,
              maxStamina: 100,
              numBlackOpsComplete: 0,
            },
          }),
          Reviver,
        ) as Bladeburner;

        expect(bb.action).toBeNull();
        expect(bb.actionTimeCurrent).toBe(0);
        expect(bb.actionTimeToComplete).toBe(0);
        expect(bb.actionTimeOverflow).toBe(0);

        // Processing must NOT grant a free 0s BlackOp completion
        bb.processAction(1);
        expect(bb.numBlackOpsComplete).toBe(0);
      }

      // Direct non-finite NaN/Infinity via jsonReviver also resets active action to idle
      for (const nonFinite of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
        const bb = Bladeburner.jsonReviver({
          ctor: "Bladeburner",
          data: {
            action: {
              type: BladeburnerActionType.General,
              name: BladeburnerGeneralActionName.Training,
            },
            actionTimeCurrent: 5,
            actionTimeToComplete: nonFinite,
            stamina: 100,
            maxStamina: 100,
          },
        });
        expect(bb.action).toBeNull();
        expect(bb.actionTimeToComplete).toBe(0);
      }

      // Valid positive actionTimeToComplete preserves active action
      const validBb = JSON.parse(
        JSON.stringify({
          ctor: "Bladeburner",
          data: {
            action: {
              type: BladeburnerActionType.General,
              name: BladeburnerGeneralActionName.Training,
            },
            actionTimeCurrent: 10,
            actionTimeToComplete: 30,
            stamina: 100,
            maxStamina: 100,
          },
        }),
        Reviver,
      ) as Bladeburner;
      expect(validBb.action).toStrictEqual({
        type: BladeburnerActionType.General,
        name: BladeburnerGeneralActionName.Training,
      });
      expect(validBb.actionTimeToComplete).toBe(30);
      expect(validBb.actionTimeCurrent).toBe(10);
    });

    test("Bladeburner.jsonReviver sanitizes maxRank, totalSkillPoints, numBlackOpsComplete, randomEventCounter, _teamSize, teamLost, and automateThreshHigh/Low", () => {
      const bb = Bladeburner.jsonReviver({
        ctor: "Bladeburner",
        data: {
          rank: 500_000,
          maxRank: Number.NaN,
          totalSkillPoints: "bad",
          numBlackOpsComplete: Number.NaN,
          randomEventCounter: "bad",
          _teamSize: "bad",
          teamLost: -42,
          automateThreshHigh: Number.NaN,
          automateThreshLow: -10,
          stamina: 100,
          maxStamina: 100,
          operations: {
            [BladeburnerOperationName.Investigation]: Object.assign(new Operation(), { teamCount: 25 }),
          },
          blackOperations: {
            [BladeburnerBlackOpName.OperationTyphoon]: Object.assign(new BlackOperation(), { teamCount: 25 }),
          },
        },
      });

      // maxRank must be finite and >= rank; changeRank must not poison maxRank to NaN
      expect(Number.isFinite(bb.maxRank)).toBe(true);
      expect(bb.maxRank).toBe(500_000);
      expect(() => bb.changeRank(Player, 10)).not.toThrow();
      expect(Number.isFinite(bb.maxRank)).toBe(true);
      expect(bb.maxRank).toBe(500_010);

      // totalSkillPoints must be non-negative finite integer
      expect(Number.isInteger(bb.totalSkillPoints)).toBe(true);
      expect(bb.totalSkillPoints).toBeGreaterThanOrEqual(0);

      // numBlackOpsComplete must be 0 (not NaN -> must NOT unlock Operation Daedalus!)
      expect(bb.numBlackOpsComplete).toBe(0);
      const daedalus = bb.blackOperations[BladeburnerBlackOpName.OperationDaedalus];
      expect(daedalus.getAvailability(bb).available).toBeFalsy();

      // randomEventCounter must be finite and within [0, 600]
      expect(Number.isFinite(bb.randomEventCounter)).toBe(true);
      expect(bb.randomEventCounter).toBeGreaterThanOrEqual(0);
      expect(bb.randomEventCounter).toBeLessThanOrEqual(600);

      // _teamSize must be sanitized to 0 and clamp operation/blackOp teamCount <= teamSize
      expect(bb.teamSize).toBe(0);
      expect(bb.operations[BladeburnerOperationName.Investigation].teamCount).toBe(0);
      expect(bb.blackOperations[BladeburnerBlackOpName.OperationTyphoon].teamCount).toBe(0);

      // teamLost must be non-negative integer
      expect(bb.teamLost).toBe(0);

      // automate thresholds must be non-negative finite numbers
      expect(Number.isFinite(bb.automateThreshHigh) && bb.automateThreshHigh >= 0).toBe(true);
      expect(Number.isFinite(bb.automateThreshLow) && bb.automateThreshLow >= 0).toBe(true);

      // Out-of-range numeric bounds: numBlackOpsComplete > max, negative randomEventCounter, float _teamSize, negative maxRank
      const bb2 = Bladeburner.jsonReviver({
        ctor: "Bladeburner",
        data: {
          rank: 1000,
          maxRank: -50,
          totalSkillPoints: 12.9,
          numBlackOpsComplete: 999,
          randomEventCounter: -10_000,
          _teamSize: 5.8,
          teamLost: 7.9,
          automateThreshHigh: 2500,
          automateThreshLow: 500,
          stamina: 100,
          maxStamina: 100,
          operations: {
            [BladeburnerOperationName.Assassination]: Object.assign(new Operation(), { teamCount: 99 }),
          },
          blackOperations: {
            [BladeburnerBlackOpName.OperationTyphoon]: Object.assign(new BlackOperation(), { teamCount: 99 }),
          },
        },
      });
      expect(bb2.maxRank).toBe(1000);
      // Valid non-negative maxRank < rank (as in upstream v3.0.1.gz saves) must be preserved without save drift
      const bbPreserve = Bladeburner.jsonReviver({
        ctor: "Bladeburner",
        data: {
          rank: 1000,
          maxRank: 0,
          stamina: 100,
          maxStamina: 100,
        },
      });
      expect(bbPreserve.maxRank).toBe(0);
      expect(bb2.totalSkillPoints).toBe(12);
      expect(bb2.numBlackOpsComplete).toBe(Object.keys(bb2.blackOperations).length);
      expect(bb2.randomEventCounter).toBeGreaterThanOrEqual(0);
      expect(bb2.randomEventCounter).toBeLessThanOrEqual(600);
      expect(bb2.teamSize).toBe(5);
      expect(bb2.operations[BladeburnerOperationName.Assassination].teamCount).toBe(5);
      expect(bb2.blackOperations[BladeburnerBlackOpName.OperationTyphoon].teamCount).toBe(5);
      expect(bb2.teamLost).toBe(7);
      // Stamina automation thresholds > 100 must be preserved (they are stamina values, not percentages)
      expect(bb2.automateThreshHigh).toBe(2500);
      expect(bb2.automateThreshLow).toBe(500);
    });

    test("createProgressBarText guards NaN/Infinity and ActionHeader never renders broken '[]' when actionTimeToComplete <= 0", () => {
      expect(createProgressBarText({ progress: Number.NaN })).toBe("[|-------------------]");
      expect(createProgressBarText({ progress: Number.POSITIVE_INFINITY })).toBe("[||||||||||||||||||||]");
      expect(createProgressBarText({ progress: Number.NEGATIVE_INFINITY })).toBe("[|-------------------]");
      expect(createProgressBarText({ progress: undefined })).toBe("[|-------------------]");
      expect(createProgressBarText({ progress: 0.5, totalTicks: 20 })).toBe("[||||||||||----------]");

      const bb = new Bladeburner();
      bb.action = { type: BladeburnerActionType.Contract, name: BladeburnerContractName.Tracking };
      bb.actionTimeCurrent = 0;
      bb.actionTimeOverflow = 0;
      bb.actionTimeToComplete = 0;
      const contract = bb.contracts[BladeburnerContractName.Tracking];

      const host = document.createElement("div");
      document.body.appendChild(host);
      try {
        act(() => {
          ReactDOM.render(
            React.createElement(
              TTheme,
              null,
              React.createElement(ActionHeader, { bladeburner: bb, action: contract, rerender: () => {} }),
            ),
            host,
          );
        });
        expect(host.textContent).not.toContain("[]");
        expect(host.textContent).toContain("[|-------------------]");
      } finally {
        act(() => {
          ReactDOM.unmountComponentAtNode(host);
        });
        host.remove();
      }
    });
  });

  describe("Bug #3 [P1] — parseAllServersSave home spoofing / clobbering & missing/null hostname safety", () => {
    test("rejects headless saves, non-home entries claiming hostname/ip 'home' (before or after real home), and never clobbers real home", () => {
      // 1. Headless save with non-home key whose data.hostname is null / missing / non-string
      for (const badData of [{ hostname: null, maxRam: 4 }, { maxRam: 4 }, { hostname: 123, maxRam: 4 }]) {
        const headlessNull = JSON.stringify({
          n00dles: { ctor: "Server", data: badData },
        });
        expect(() => parseAllServersSave(headlessNull, true)).toThrow(/home/i);
      }

      // 2. Headless save with non-home key masquerading as hostname "home"
      const masqueradeHome = JSON.stringify({
        n00dles: {
          ctor: "Server",
          data: { hostname: SpecialServers.Home, ip: "10.0.0.2", maxRam: 4 },
        },
      });
      expect(() => parseAllServersSave(masqueradeHome, true)).toThrow(/home/i);

      // 3. Valid "home" followed by second Server ("n00dles") claiming hostname "home" must be rejected (must NOT clobber real home!)
      const duplicateHomeAfter = JSON.stringify({
        home: {
          ctor: "Server",
          data: { hostname: SpecialServers.Home, ip: "10.0.0.1", maxRam: 64, hasAdminRights: true },
        },
        n00dles: {
          ctor: "Server",
          data: { hostname: SpecialServers.Home, ip: "10.0.0.2", maxRam: 4 },
        },
      });
      expect(() => parseAllServersSave(duplicateHomeAfter, true)).toThrow(/home/i);

      // 4. Non-home entry claiming hostname "home" or ip "home" appearing BEFORE valid "home" must also be rejected
      const evilBeforeByHostname = JSON.stringify(
        {
          evil: Object.assign(new HacknetServer({ hostname: "hacknet-0" }), {
            hostname: SpecialServers.Home,
            ip: "10.0.0.9" as IPAddress,
          }),
          home: new Server({ hostname: SpecialServers.Home, ip: "10.0.0.1" as IPAddress, maxRam: 64 }),
        },
        Replacer,
      );
      expect(() => parseAllServersSave(evilBeforeByHostname, true)).toThrow(/home/i);

      const evilBeforeByIp = JSON.stringify({
        evil: {
          ctor: "Server",
          data: { hostname: "n00dles", ip: SpecialServers.Home, maxRam: 4 },
        },
        home: {
          ctor: "Server",
          data: { hostname: SpecialServers.Home, ip: "10.0.0.1", maxRam: 64 },
        },
      });
      expect(() => parseAllServersSave(evilBeforeByIp, true)).toThrow(/home/i);

      // 5. Valid "home" alongside non-home entry with null/missing/non-string hostname keeps real "home" intact
      const homePlusCorruptN00dles = JSON.stringify({
        home: {
          ctor: "Server",
          data: { hostname: SpecialServers.Home, ip: "10.0.0.1", maxRam: 128, hasAdminRights: true },
        },
        n00dles: {
          ctor: "Server",
          data: { hostname: null, ip: "10.0.0.2", maxRam: 4 },
        },
      });
      const validated = parseAllServersSave(homePlusCorruptN00dles, true);
      commitAllServers(validated);
      const committedHome = GetServer(SpecialServers.Home);
      expect(committedHome).toBeInstanceOf(Server);
      expect(committedHome?.maxRam).toBe(128);
      expect(committedHome?.hostname).toBe(SpecialServers.Home);
    });
  });

  describe("Bug #4 [P2] — SaveObject.loadGame home fallback isConnectedTo & clearPendingUIShareJobs()", () => {
    test("loadGame sets isConnectedTo = true on fallback home server (clearing stale flags) and cancels pending UI share jobs", async () => {
      jest.useFakeTimers();

      // Prepare save where player was on a dangling server while home.isConnectedTo is false and n00dles.isConnectedTo is stale true
      const home = GetServer(SpecialServers.Home);
      const n00dles = GetServer("n00dles");
      if (!home || !n00dles) throw new Error("Expected home and n00dles");
      home.isConnectedTo = false;
      n00dles.isConnectedTo = true;

      const baseSave = await getSaveData(true);
      const decoded = JSON.parse(await decodeSaveData(baseSave)) as {
        ctor: string;
        data: { PlayerSave: string; AllServersSave: string };
      };
      const parsedPlayer = JSON.parse(decoded.data.PlayerSave) as {
        ctor: string;
        data: Record<string, unknown>;
      };
      parsedPlayer.data.currentServer = "deleted-dangling-server";
      decoded.data.PlayerSave = JSON.stringify(parsedPlayer);
      const danglingSave = await encodeJsonSaveString(JSON.stringify(decoded));

      // Simulate an active UI share job from the previous session
      const endSharing = startSharing(16, 1);
      let timerFired = false;
      const jobId = window.setTimeout(() => {
        timerFired = true;
        endSharing();
      }, ShareBonusTime);
      registerPendingUIShareJob(jobId, () => {
        window.clearTimeout(jobId);
        endSharing();
      });
      expect(pendingUIShareJobIds).toHaveLength(1);
      expect(calculateCurrentShareBonus()).toBeGreaterThan(1);

      // Load the new save
      expect(await loadGame(danglingSave)).toBe(true);

      // 1. Player fell back to "home", home.isConnectedTo MUST be true, and stale n00dles.isConnectedTo MUST be false
      expect(Player.currentServer).toBe(SpecialServers.Home);
      expect(GetServer(SpecialServers.Home)?.isConnectedTo).toBe(true);
      expect(GetServer("n00dles")?.isConnectedTo).toBe(false);

      // 2. Pending UI share job from previous session MUST be cleared and share bonus reset to 1
      expect(pendingUIShareJobIds).toHaveLength(0);
      expect(calculateCurrentShareBonus()).toBe(1);
      jest.advanceTimersByTime(ShareBonusTime + 100);
      expect(timerFired).toBe(false);
    });

    test("failed loadGame does NOT cancel an active UI share job when save validation rejects atomically", async () => {
      jest.useFakeTimers();

      const baseSave = await getSaveData(true);
      const decoded = JSON.parse(await decodeSaveData(baseSave)) as {
        ctor: string;
        data: { AllServersSave: string };
      };
      decoded.data.AllServersSave = "{}";
      const badSave = await encodeJsonSaveString(JSON.stringify(decoded));

      const endSharing = startSharing(8, 1);
      const jobId = window.setTimeout(() => {
        endSharing();
      }, ShareBonusTime);
      registerPendingUIShareJob(jobId, () => {
        window.clearTimeout(jobId);
        endSharing();
      });

      await expect(loadGame(badSave)).rejects.toThrow("Server list is empty.");
      expect(pendingUIShareJobIds).toHaveLength(1);
      expect(calculateCurrentShareBonus()).toBeGreaterThan(1);
    });
  });
});
