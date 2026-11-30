import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { TTheme } from "../../src/Themes/ui/Theme";
import { Player } from "@player";
import { SpecialBladeburnerActionTypeForSleeve } from "@enums";
import { Bladeburner } from "../../src/Bladeburner/Bladeburner";
import { Console } from "../../src/Bladeburner/ui/Console";
import { Sleeve } from "../../src/PersonObjects/Sleeve/Sleeve";
import { SleeveInfiltrateWork } from "../../src/PersonObjects/Sleeve/Work/SleeveInfiltrateWork";
import { SleeveSupportWork } from "../../src/PersonObjects/Sleeve/Work/SleeveSupportWork";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Replacer, Reviver } from "../../src/utils/GenericReviver";
import { MAX_WORK_CYCLES } from "../../src/Work/Work";
import { fixDoImportIssue, getNS, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function withTheme(node: React.ReactElement): React.ReactElement {
  return React.createElement(TTheme, null, node);
}

function setNativeInputValue(input: HTMLInputElement, value: string): void {
  const descriptor = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value");
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("Audit Wave Q7-C — Sleeves & Bladeburner Save-Import, Hang & Input Bugs", () => {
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

  test("Q7-8: Deserializing SleeveSupportWork during save preview does not mutate live Player.bladeburner.teamSize", () => {
    const bb = new Bladeburner();
    bb.init();
    Player.bladeburner = bb;
    Player.sleeves = [new Sleeve(), new Sleeve()];

    expect(Player.sleeves[0].bladeburner(SpecialBladeburnerActionTypeForSleeve.SupportMainSleeve)).toBe(true);
    expect(Player.sleeves[1].bladeburner(SpecialBladeburnerActionTypeForSleeve.SupportMainSleeve)).toBe(true);
    expect(bb.teamSize).toBe(2);

    const serialized = JSON.stringify(Player, Replacer);

    // Simulates Import Save Comparison previewing a save and then cancelling ("Take me back!")
    const previewParsed: unknown = JSON.parse(serialized, Reviver);
    expect(previewParsed).toBeDefined();
    expect(bb.teamSize).toBe(2);

    // Repeated save previews must never inflate live teamSize
    JSON.parse(serialized, Reviver);
    JSON.parse(serialized, Reviver);
    expect(bb.teamSize).toBe(2);

    // Direct construction still registers support, and stopping sleeves cleanly returns teamSize to 0
    Player.sleeves[0].stopWork();
    Player.sleeves[1].stopWork();
    expect(bb.teamSize).toBe(0);

    const work = new SleeveSupportWork();
    expect(bb.teamSize).toBe(1);
    work.finish();
    expect(bb.teamSize).toBe(0);
  });

  test("Q7-9: SleeveInfiltrateWork jsonReviver clamps corrupt cyclesWorked and process() caps iterations against freeze/OOM", () => {
    const bb = new Bladeburner();
    bb.init();
    Player.bladeburner = bb;
    const sleeve = new Sleeve();
    const infiltrateSpy = jest.spyOn(bb, "infiltrateSynthoidCommunities").mockImplementation(() => {});

    // 1. Corrupt/huge cyclesWorked in save must be clamped by jsonReviver
    const corruptPayload = JSON.stringify({
      ctor: "SleeveInfiltrateWork",
      data: { type: "INFILTRATE", cyclesWorked: 1e25 },
    });
    const revived: unknown = JSON.parse(corruptPayload, Reviver);
    expect(revived).toBeInstanceOf(SleeveInfiltrateWork);
    if (!(revived instanceof SleeveInfiltrateWork)) throw new Error("Expected SleeveInfiltrateWork");
    expect(revived.cyclesWorked).toBeLessThanOrEqual(MAX_WORK_CYCLES);

    // Negative / NaN / non-number cyclesWorked must sanitize to 0
    for (const badVal of [-50, null, "corrupt"]) {
      const badRevived: unknown = JSON.parse(
        JSON.stringify({ ctor: "SleeveInfiltrateWork", data: { type: "INFILTRATE", cyclesWorked: badVal } }),
        Reviver,
      );
      expect(badRevived).toBeInstanceOf(SleeveInfiltrateWork);
      if (badRevived instanceof SleeveInfiltrateWork) {
        expect(badRevived.cyclesWorked).toBe(0);
      }
    }

    // 2. Huge cycles passed to process() must remain strictly bounded (no millions-of-iterations sync hang)
    const work = new SleeveInfiltrateWork();
    work.process(sleeve, 1e7);
    expect(infiltrateSpy.mock.calls.length).toBeLessThanOrEqual(10_000);
    expect(Number.isFinite(work.cyclesWorked)).toBe(true);
    expect(work.cyclesWorked).toBeLessThan(work.cyclesNeeded());

    // 3. Even direct in-memory float-precision-loss cyclesWorked (>= 1e19) exits without hanging
    const extremeWork = new SleeveInfiltrateWork();
    extremeWork.cyclesWorked = 1e25;
    extremeWork.process(sleeve, 15);
    expect(extremeWork.cyclesWorked).toBe(0);
  });

  test("Q7-10a: ns.bladeburner.getActionEstimatedSuccessChance rejects fractional sleeve indices cleanly", () => {
    const bb = new Bladeburner();
    bb.init();
    Player.bladeburner = bb;
    Player.sourceFiles.set(7, 1);
    Player.sourceFiles.set(10, 1);
    Player.sleeves = [new Sleeve()];

    const ns = getNS(SpecialServers.Home);

    // Valid integer index works
    const [minChance, maxChance] = ns.bladeburner.getActionEstimatedSuccessChance("Contracts", "Tracking", 0);
    expect(Number.isFinite(minChance)).toBe(true);
    expect(Number.isFinite(maxChance)).toBe(true);

    // Fractional index must throw a Netscript integer validation error (NOT an uncaught TypeError)
    let caught: unknown = null;
    try {
      ns.bladeburner.getActionEstimatedSuccessChance("Contracts", "Tracking", 0.5);
    } catch (err) {
      caught = err;
    }
    expect(caught).not.toBeNull();
    expect(caught).not.toBeInstanceOf(TypeError);
    expect(String(caught)).toMatch(/integer/i);
  });

  test("Q7-10b: Bladeburner Console clears controlled input on ArrowDown at end and handles shrunk consoleHistory on ArrowUp", () => {
    const bb = new Bladeburner();
    bb.init();
    Player.bladeburner = bb;
    bb.consoleHistory = ["help", "status"];

    act(() => {
      ReactDOM.render(withTheme(React.createElement(Console, { bladeburner: bb })), host);
    });

    const input = host.querySelector<HTMLInputElement>("input[type='text']");
    expect(input).not.toBeNull();
    if (!input) throw new Error("Expected Bladeburner console input");

    // ArrowUp moves to "status"
    act(() => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    });
    expect(input.value).toBe("status");

    // ArrowDown from the latest command must clear BOTH DOM value AND React controlled command state
    act(() => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    });
    expect(input.value).toBe("");

    // Now simulate history shrinking externally while consoleHistoryIndex > len, then ArrowUp + Enter
    bb.consoleHistory = ["help"];
    act(() => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    });
    expect(input.value).toBe("help");

    // Typing and submitting must still work without undefined crash
    act(() => {
      setNativeInputValue(input, "help");
    });
    expect(() => {
      act(() => {
        input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      });
    }).not.toThrow();
  });
});
