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
import { Player } from "@player";
import { TTheme } from "../../src/Themes/ui/Theme";
import { Bladeburner } from "../../src/Bladeburner/Bladeburner";
import { BlackOperation } from "../../src/Bladeburner/Actions/BlackOperation";
import { Contract } from "../../src/Bladeburner/Actions/Contract";
import { GeneralAction } from "../../src/Bladeburner/Actions/GeneralAction";
import { Operation } from "../../src/Bladeburner/Actions/Operation";
import { TeamSizeButton } from "../../src/Bladeburner/ui/TeamSizeButton";
import { TeamSizeModal } from "../../src/Bladeburner/ui/TeamSizeModal";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Replacer, Reviver } from "../../src/utils/GenericReviver";
import { CrimeWork } from "../../src/Work/CrimeWork";
import { fixDoImportIssue, getNS, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function withTheme(node: React.ReactElement): React.ReactElement {
  return <TTheme>{node}</TTheme>;
}

function setNativeInputValue(input: HTMLInputElement, value: string): void {
  const descriptor = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value");
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("Audit Wave Q11-A — Bladeburner Deep Fixes (BB-1 through BB-4)", () => {
  let host: HTMLDivElement;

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
    Player.augmentations = [];
    Player.currentWork = null;
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    Player.currentWork = null;
    jest.restoreAllMocks();
  });

  test("BB-1a: getActionFromTypeAndName rejects Object.prototype keys across all 4 action types and Netscript APIs reject them cleanly", () => {
    const bb = new Bladeburner();
    bb.init();
    Player.bladeburner = bb;
    Player.sourceFiles.set(7, 1);

    const protoKeys = ["toString", "constructor", "valueOf", "__proto__", "hasOwnProperty"];
    const actionTypes = [
      BladeburnerActionType.General,
      BladeburnerActionType.Contract,
      BladeburnerActionType.Operation,
      BladeburnerActionType.BlackOp,
    ];

    for (const type of actionTypes) {
      for (const key of protoKeys) {
        expect(bb.getActionFromTypeAndName(type, key)).toBeUndefined();
      }
    }

    // Valid actions still resolve cleanly
    expect(
      bb.getActionFromTypeAndName(BladeburnerActionType.General, BladeburnerGeneralActionName.Training),
    ).toBeDefined();
    expect(bb.getActionFromTypeAndName(BladeburnerActionType.Contract, BladeburnerContractName.Tracking)).toBeDefined();
    expect(
      bb.getActionFromTypeAndName(BladeburnerActionType.Operation, BladeburnerOperationName.Investigation),
    ).toBeDefined();
    expect(
      bb.getActionFromTypeAndName(BladeburnerActionType.BlackOp, BladeburnerBlackOpName.OperationTyphoon),
    ).toBeDefined();

    // Start an active action so we can verify invalid prototype keys do NOT silently stop it
    const trainingId = GeneralAction.createId(BladeburnerGeneralActionName.Training);
    expect(bb.startAction(trainingId).success).toBe(true);
    expect(bb.action).toEqual(trainingId);

    const ns = getNS(SpecialServers.Home);

    const expectNetscriptInvalidAction = (fn: () => unknown): void => {
      let caught: unknown = null;
      try {
        fn();
      } catch (err) {
        caught = err;
      }
      expect(caught).not.toBeNull();
      expect(caught).not.toBeInstanceOf(TypeError);
      expect(String(caught)).toMatch(/Invalid action/i);
    };

    type ActionNameArg = Parameters<typeof ns.bladeburner.startAction>[1];

    expectNetscriptInvalidAction(() => ns.bladeburner.startAction("General", "toString" as unknown as ActionNameArg));
    expect(bb.action).toEqual(trainingId);

    expectNetscriptInvalidAction(() =>
      ns.bladeburner.startAction("Contracts", "constructor" as unknown as ActionNameArg),
    );
    expect(bb.action).toEqual(trainingId);

    expectNetscriptInvalidAction(() => ns.bladeburner.getActionTime("General", "toString" as unknown as ActionNameArg));
    expectNetscriptInvalidAction(() =>
      ns.bladeburner.getActionEstimatedSuccessChance("Operations", "valueOf" as unknown as ActionNameArg),
    );
    expectNetscriptInvalidAction(() =>
      ns.bladeburner.getActionCountRemaining("Black Operations", "__proto__" as unknown as ActionNameArg),
    );
  });

  test("BB-1b: executeHelpConsoleCommand ignores Object.prototype keys instead of throwing TypeError", () => {
    const bb = new Bladeburner();
    bb.init();
    bb.clearConsole();

    expect(() => bb.executeHelpConsoleCommand(["help", "toString"])).not.toThrow();
    expect(() => bb.executeConsoleCommand("help toString")).not.toThrow();
    expect(() => bb.executeConsoleCommand("help constructor valueOf __proto__ hasOwnProperty")).not.toThrow();
    expect(bb.consoleLogs).toHaveLength(0);

    // Valid help commands still work identically
    bb.executeConsoleCommand("help start");
    expect(bb.consoleLogs.length).toBeGreaterThan(0);
    expect(bb.consoleLogs.some((line) => line.includes("Usage: start"))).toBe(true);
  });

  test("BB-2a: failed startAction does not cancel Player.currentWork when Blade's Simulacrum is absent", () => {
    const bb = new Bladeburner();
    bb.init();
    Player.bladeburner = bb;

    const crimeWork = new CrimeWork({ crimeType: CrimeType.mug, singularity: false });
    Player.startWork(crimeWork);
    expect(Player.currentWork).toBe(crimeWork);

    // 1. BlackOp with insufficient rank
    bb.rank = 0;
    const blackOpAttempt = bb.startAction(BlackOperation.createId(BladeburnerBlackOpName.OperationTyphoon));
    expect(blackOpAttempt.success).toBeFalsy();
    expect(Player.currentWork).toBe(crimeWork);

    // 2. Contract with count 0
    bb.contracts[BladeburnerContractName.Tracking].count = 0;
    const contractAttempt = bb.startAction(Contract.createId(BladeburnerContractName.Tracking));
    expect(contractAttempt.success).toBeFalsy();
    expect(Player.currentWork).toBe(crimeWork);

    // 3. Raid with 0 communities in current city
    bb.operations[BladeburnerOperationName.Raid].count = 5;
    bb.getCurrentCity().comms = 0;
    const raidAttempt = bb.startAction(Operation.createId(BladeburnerOperationName.Raid));
    expect(raidAttempt.success).toBeFalsy();
    expect(Player.currentWork).toBe(crimeWork);

    // 4. Successful startAction still cancels Player.currentWork immediately
    const trainingAttempt = bb.startAction(GeneralAction.createId(BladeburnerGeneralActionName.Training));
    expect(trainingAttempt.success).toBe(true);
    expect(Player.currentWork).toBeNull();
  });

  test("BB-2b: failed repeat in processAction resets stale actionTimeCurrent/Overflow so count recovery cannot instantly complete", () => {
    const bb = new Bladeburner();
    bb.init();
    Player.bladeburner = bb;
    bb.stamina = bb.maxStamina;

    const tracking = bb.contracts[BladeburnerContractName.Tracking];
    tracking.count = 1.5;
    jest.spyOn(tracking, "getSuccessChance").mockReturnValue(1);

    const startAttempt = bb.startAction(tracking.id);
    expect(startAttempt.success).toBe(true);
    const expectedDuration = bb.actionTimeToComplete;
    expect(expectedDuration).toBeGreaterThanOrEqual(5);

    // Complete the 1st run with 2 seconds of overflow; count drops from 1.5 to 0.5 so repeat fails
    bb.processAction(expectedDuration + 2);
    expect(tracking.successes).toBe(1);
    expect(tracking.count).toBeCloseTo(0.5, 6);
    expect(bb.actionTimeCurrent).toBe(0);
    expect(bb.actionTimeOverflow).toBe(0);
    // Keep actionTimeToComplete intact until the next tick's availability check for existing Actions.test.ts compatibility
    expect(bb.actionTimeToComplete).toBe(expectedDuration);

    // Simulate count recovering to >= 1 before the next 1-second tick
    tracking.count = 1.2;
    bb.processAction(1);

    // Must NOT instantly complete a second contract on a 1-second tick
    expect(tracking.successes).toBe(1);
    expect(tracking.failures).toBe(0);
    expect(tracking.count).toBeCloseTo(1.2, 6);
    expect(bb.actionTimeCurrent).toBe(1);
    expect(bb.actionTimeOverflow).toBe(0);

    // Control: when count is sufficient to repeat, overflow still carries into the next run normally
    tracking.count = 3;
    bb.startAction(tracking.id);
    bb.processAction(expectedDuration + 2);
    expect(tracking.successes).toBe(2);
    expect(bb.actionTimeCurrent).toBe(0);
    expect(bb.actionTimeOverflow).toBe(2);
  });

  test("BB-3: LevelableAction, Operation, and BlackOperation loadData handle malformed, NaN, and Infinity save fields safely", () => {
    const bb = new Bladeburner();
    bb.init();
    const rawSerialized = JSON.parse(JSON.stringify(bb, Replacer)) as {
      ctor: string;
      data: {
        contracts: Record<string, { ctor: string; data: Record<string, unknown> }>;
        operations: Record<string, { ctor: string; data: Record<string, unknown> }>;
        blackOperations: Record<string, { ctor: string; data: Record<string, unknown> }>;
      };
    };

    rawSerialized.data.contracts[BladeburnerContractName.Tracking].data = {
      maxLevel: "corrupt",
      level: {},
      count: null,
      autoLevel: true,
      successes: "NaN",
      failures: [],
    };
    rawSerialized.data.operations[BladeburnerOperationName.Investigation].data = {
      maxLevel: null,
      level: "bad",
      count: {},
      autoLevel: false,
      successes: undefined,
      failures: "corrupt",
      teamCount: "corrupt",
    };
    rawSerialized.data.blackOperations[BladeburnerBlackOpName.OperationTyphoon].data = {
      teamCount: "corrupt",
    };

    let revived: unknown;
    expect(() => {
      revived = JSON.parse(JSON.stringify(rawSerialized), Reviver);
    }).not.toThrow();
    expect(revived).toBeInstanceOf(Bladeburner);
    if (!(revived instanceof Bladeburner)) throw new Error("Expected Bladeburner");

    const loadedContract = revived.contracts[BladeburnerContractName.Tracking];
    expect(loadedContract.maxLevel).toBe(1);
    expect(loadedContract.level).toBe(1);
    expect(loadedContract.count).toBe(0);
    expect(loadedContract.successes).toBe(0);
    expect(loadedContract.failures).toBe(0);

    const loadedOp = revived.operations[BladeburnerOperationName.Investigation];
    expect(loadedOp.maxLevel).toBe(1);
    expect(loadedOp.level).toBe(1);
    expect(loadedOp.count).toBe(0);
    expect(loadedOp.successes).toBe(0);
    expect(loadedOp.failures).toBe(0);
    expect(loadedOp.teamCount).toBe(0);

    const loadedBlackOp = revived.blackOperations[BladeburnerBlackOpName.OperationTyphoon];
    expect(loadedBlackOp.teamCount).toBe(0);

    // Direct loadData with in-memory NaN, Infinity, -Infinity, null, undefined, objects, and strings
    const badValues: unknown[] = [
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      "corrupt",
      {},
      null,
      undefined,
    ];
    for (const bad of badValues) {
      const targetContract = new Contract();
      const corruptContract = new Contract();
      Object.assign(corruptContract, {
        maxLevel: bad,
        level: bad,
        count: bad,
        successes: bad,
        failures: bad,
      });
      expect(() => targetContract.loadData(corruptContract)).not.toThrow();
      expect(targetContract.maxLevel).toBe(1);
      expect(targetContract.level).toBe(1);
      expect(targetContract.count).toBe(0);
      expect(targetContract.successes).toBe(0);
      expect(targetContract.failures).toBe(0);

      const targetOp = new Operation();
      const corruptOp = new Operation();
      Object.assign(corruptOp, {
        maxLevel: bad,
        level: bad,
        count: bad,
        successes: bad,
        failures: bad,
        teamCount: bad,
      });
      expect(() => targetOp.loadData(corruptOp)).not.toThrow();
      expect(targetOp.maxLevel).toBe(1);
      expect(targetOp.level).toBe(1);
      expect(targetOp.count).toBe(0);
      expect(targetOp.successes).toBe(0);
      expect(targetOp.failures).toBe(0);
      expect(targetOp.teamCount).toBe(0);

      const targetBlackOp = new BlackOperation();
      const corruptBlackOp = new BlackOperation();
      Object.assign(corruptBlackOp, { teamCount: bad });
      expect(() => targetBlackOp.loadData(corruptBlackOp)).not.toThrow();
      expect(targetBlackOp.teamCount).toBe(0);
    }

    // Control: valid finite values still load and clamp properly
    const validOp = new Operation();
    const sourceOp = new Operation();
    sourceOp.maxLevel = 5;
    sourceOp.level = 12;
    sourceOp.count = 14.6;
    sourceOp.successes = 20;
    sourceOp.failures = -3;
    sourceOp.teamCount = 7;
    validOp.loadData(sourceOp);
    expect(validOp.maxLevel).toBe(5);
    expect(validOp.level).toBe(5);
    expect(validOp.count).toBe(15);
    expect(validOp.successes).toBe(20);
    expect(validOp.failures).toBe(0);
    expect(validOp.teamCount).toBe(7);
  });

  test("BB-4a: TeamSizeModal syncs stale teamSize on reopen and clamps teamCount <= bladeburner.teamSize on submit", () => {
    const bb = new Bladeburner();
    bb.init();
    bb.teamSize = 10;
    const op = bb.operations[BladeburnerOperationName.Investigation];

    // 1. Mount TeamSizeButton (keeps TeamSizeModal mounted across open/close cycles)
    act(() => {
      ReactDOM.render(withTheme(<TeamSizeButton bladeburner={bb} action={op} />), host);
    });

    const getOpenButton = (): HTMLButtonElement => {
      const btn = host.querySelector<HTMLButtonElement>("button");
      if (!btn) throw new Error("Expected Set Team Size button");
      return btn;
    };

    const getModalInputAndForm = (): { input: HTMLInputElement; form: HTMLFormElement } => {
      const form = document.body.querySelector<HTMLFormElement>("form");
      const input = form?.querySelector<HTMLInputElement>("input[type='number']") ?? null;
      if (!form || !input) throw new Error("Expected TeamSizeModal form and number input");
      return { input, form };
    };

    // Open modal, set teamSize to 10, confirm
    act(() => {
      getOpenButton().click();
    });
    let modal = getModalInputAndForm();
    act(() => {
      setNativeInputValue(modal.input, "10");
    });
    act(() => {
      modal.form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(op.teamCount).toBe(10);

    // Casualties shrink bladeburner.teamSize from 10 to 3 (setter reduces op.teamCount to 3)
    bb.teamSize = 3;
    expect(op.teamCount).toBe(3);

    // Reopen modal: input MUST sync to 3 (not stale 10) and confirming MUST NOT restore phantom 10
    act(() => {
      getOpenButton().click();
    });
    modal = getModalInputAndForm();
    expect(modal.input.value).toBe("3");
    act(() => {
      modal.form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(op.teamCount).toBe(3);

    // 2. Casualties while modal is ALREADY open: typing 10 then dropping teamSize to 2 before Confirm must clamp to 2
    bb.teamSize = 10;
    act(() => {
      getOpenButton().click();
    });
    modal = getModalInputAndForm();
    act(() => {
      setNativeInputValue(modal.input, "10");
    });
    bb.teamSize = 2;
    act(() => {
      modal.form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(op.teamCount).toBe(2);

    // 3. Direct TeamSizeModal on a BlackOperation clamps huge input cleanly
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    bb.teamSize = 4;
    const blackOp = bb.blackOperations[BladeburnerBlackOpName.OperationTyphoon];
    const onClose = jest.fn();
    act(() => {
      ReactDOM.render(
        withTheme(<TeamSizeModal bladeburner={bb} action={blackOp} open={true} onClose={onClose} />),
        host,
      );
    });
    modal = getModalInputAndForm();
    act(() => {
      setNativeInputValue(modal.input, "999999");
    });
    act(() => {
      modal.form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(blackOp.teamCount).toBe(4);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test("BB-4b: executeAutomateConsoleCommand rejects non-finite, trailing-garbage, negative, and empty stamina thresholds", () => {
    const bb = new Bladeburner();
    bb.init();
    bb.clearConsole();

    // Baseline valid thresholds
    bb.executeConsoleCommand("automate stamina 100 high");
    bb.executeConsoleCommand("automate stamina 50 low");
    expect(bb.automateThreshHigh).toBe(100);
    expect(bb.automateThreshLow).toBe(50);

    const invalidInputs = ["50%", "100abc", "Infinity", "-Infinity", "-10", "NaN", "abc", "", "   "];
    for (const bad of invalidInputs) {
      bb.clearConsole();
      bb.executeAutomateConsoleCommand(["automate", "stamina", bad, "high"]);
      expect(bb.automateThreshHigh).toBe(100);
      expect(Number.isFinite(bb.automateThreshHigh)).toBe(true);
      expect(bb.consoleLogs.some((line) => line.includes("Invalid value specified for stamina threshold"))).toBe(true);

      bb.clearConsole();
      bb.executeAutomateConsoleCommand(["automate", "stamina", bad, "low"]);
      expect(bb.automateThreshLow).toBe(50);
      expect(Number.isFinite(bb.automateThreshLow)).toBe(true);
      expect(bb.consoleLogs.some((line) => line.includes("Invalid value specified for stamina threshold"))).toBe(true);
    }

    // Console command parsing paths for trailing garbage and quoted empty string
    bb.executeConsoleCommand("automate stamina 50% high");
    bb.executeConsoleCommand('automate stamina "" low');
    expect(bb.automateThreshHigh).toBe(100);
    expect(bb.automateThreshLow).toBe(50);

    // Valid edge values still work
    bb.executeConsoleCommand("automate stamina 0 low");
    bb.executeConsoleCommand("automate stamina 125.5 high");
    expect(bb.automateThreshLow).toBe(0);
    expect(bb.automateThreshHigh).toBe(125.5);
  });
});
