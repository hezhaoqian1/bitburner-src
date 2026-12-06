import React from "react";
import ReactDOM from "react-dom";
import { act, Simulate } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { CompletedProgramName, LocationName } from "@enums";
import { Player } from "@player";
import { TTheme } from "../../src/Themes/ui/Theme";
import { Locations } from "../../src/Locations/Locations";
import { TechVendorLocation } from "../../src/Locations/ui/TechVendorLocation";
import { MilestonesRoot } from "../../src/Milestones/ui/MilestonesRoot";
import { resolveScriptFilePath } from "../../src/Paths/ScriptFilePath";
import { NoOpenScripts } from "../../src/ScriptEditor/ui/NoOpenScripts";
import { DEFAULT_NEW_SCRIPT_TEMPLATE } from "../../src/ScriptEditor/ui/scriptEditorHelpers";
import { GetServer } from "../../src/Server/AllServers";
import { Server } from "../../src/Server/Server";
import { purchaseServer } from "../../src/Server/ServerPurchases";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { AlertEvents } from "../../src/ui/React/AlertManager";
import { Page, Router } from "../../src/ui/Router";
import { ITutorial } from "../../src/InteractiveTutorial";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function withTheme(node: React.ReactElement): React.ReactElement {
  return React.createElement(TTheme, null, node);
}

function must<T>(value: T | null | undefined, label: string): T {
  if (value === null || value === undefined) {
    throw new Error(`Expected ${label} to be present`);
  }
  return value;
}

function findButtonByText(root: ParentNode, match: string | RegExp): HTMLButtonElement | undefined {
  return Array.from(root.querySelectorAll<HTMLButtonElement>("button")).find((btn) => {
    const text = btn.textContent?.trim() ?? "";
    return typeof match === "string" ? text === match : match.test(text);
  });
}

function setReactInputValue(input: HTMLInputElement, value: string): void {
  input.value = value;
  Simulate.change(input);
}

describe("Wave U21 — New Player Minutes 15-45 ('After the Tutorial') Onboarding UX", () => {
  let host: HTMLDivElement;
  let origTutorialRunning: boolean;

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
    origTutorialRunning = ITutorial.isRunning;
    ITutorial.isRunning = false;
    Player.bitNodeN = 1;
    Player.sourceFiles.clear();
    Player.bitNodeOptions.sourceFileOverrides.clear();
    Player.money = 1000;

    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    ITutorial.isRunning = origTutorialRunning;
    jest.restoreAllMocks();
  });

  function render(node: React.ReactElement): void {
    act(() => {
      ReactDOM.render(withTheme(node), host);
    });
  }

  test("U21-1: MilestonesRoot guides first-time players through CSEC root (ports + BruteSSH.exe) and CSEC backdoor without spoiling future milestones", () => {
    const toPageSpy = jest.spyOn(Router, "toPage").mockImplementation(() => {});
    const csecRaw = must(GetServer("CSEC"), "CSEC server");
    if (!(csecRaw instanceof Server)) throw new Error("Expected CSEC to be a normal Server");
    csecRaw.hasAdminRights = false;
    csecRaw.backdoorInstalled = false;
    csecRaw.sshPortOpen = false;
    csecRaw.openPortCount = 0;

    const home = Player.getHomeComputer();
    home.programs = home.programs.filter(
      (prog) => prog !== CompletedProgramName.bruteSsh && prog !== CompletedProgramName.flight,
    );

    // 1. Fresh post-tutorial save: no cryptic "Completing fl1ght.exe", shows live 0/1 port progress + BruteSSH.exe + Create Program button
    render(<MilestonesRoot />);
    const freshText = host.textContent ?? "";
    expect(freshText).toContain("Progression Milestones");
    expect(freshText).not.toContain("Completing fl1ght.exe");
    expect(freshText).toContain(`0/${csecRaw.numOpenPortsRequired}`);
    expect(freshText).toContain("BruteSSH.exe");
    // Must not leak Milestone #2 (backdoor) or future factions/BN2+ spoilers
    expect(freshText).not.toContain("backdoor");
    expect(freshText).not.toContain("NiteSec");
    expect(freshText).not.toContain("BitNode");
    expect(freshText).not.toContain("Bladeburner");

    const createProgBtn = must(findButtonByText(host, "Create Program"), "Create Program shortcut button");
    act(() => {
      createProgBtn.click();
    });
    expect(toPageSpy).toHaveBeenCalledWith(Page.CreateProgram);

    // 2. Once player acquires BruteSSH.exe (still 0 open ports): gives scan-analyze 2 + run BruteSSH.exe + run NUKE.exe + Go to Terminal
    home.programs.push(CompletedProgramName.bruteSsh);
    toPageSpy.mockClear();
    render(<MilestonesRoot />);
    const hasSshText = host.textContent ?? "";
    expect(hasSshText).toContain("scan-analyze 2");
    expect(hasSshText).toContain("run BruteSSH.exe");
    expect(hasSshText).toContain("run NUKE.exe");
    const termBtn1 = must(findButtonByText(host, "Go to Terminal"), "Go to Terminal button for CSEC root");
    act(() => {
      termBtn1.click();
    });
    expect(toPageSpy).toHaveBeenCalledWith(Page.Terminal);

    // 3. Once CSEC is rooted (below required hacking skill): shows live Hacking X / req + backdoor command + Rothman University
    csecRaw.sshPortOpen = true;
    csecRaw.openPortCount = csecRaw.numOpenPortsRequired;
    csecRaw.hasAdminRights = true;
    Player.skills.hacking = Math.max(1, csecRaw.requiredHackingSkill - 15);
    render(<MilestonesRoot />);
    const rootedText = host.textContent ?? "";
    expect(rootedText).toContain(`${Player.skills.hacking} / ${csecRaw.requiredHackingSkill}`);
    expect(rootedText).toContain("backdoor");
    expect(rootedText).toContain("Rothman University");
    expect(rootedText).not.toContain("NiteSec");
    expect(rootedText).not.toContain("Corporation");

    // 4. Once Hacking meets requirement: shows Ready state
    Player.skills.hacking = csecRaw.requiredHackingSkill;
    render(<MilestonesRoot />);
    expect(host.textContent).toMatch(/ready/i);

    // 5. Once fl1ght.exe arrives, original heading appears cleanly
    home.programs.push(CompletedProgramName.flight);
    render(<MilestonesRoot />);
    expect(host.textContent).toContain("Completing fl1ght.exe");
  });

  test("U21-2: NoOpenScripts keeps Blank script as default and offers an optional 2.40GB weaken/grow/hack starter template (JS & TS) without overwriting existing files", () => {
    const onOpenFile = jest.fn();
    const home = Player.getHomeComputer();

    render(<NoOpenScripts onOpenFile={onOpenFile} />);

    const blankBtn = must(findButtonByText(host, /Blank script/i), "Blank script template button");
    const starterBtn = must(findButtonByText(host, /Starter hack\/grow\/weaken/i), "Starter template button");
    expect(blankBtn.getAttribute("aria-pressed")).toBe("true");
    expect(starterBtn.getAttribute("aria-pressed")).toBe("false");

    const input = must(host.querySelector<HTMLInputElement>("input[type='text'], input"), "new filename input");
    const createBtn = must(findButtonByText(host, "Create & Open"), "Create & Open button");

    // 1. Default Blank script creates DEFAULT_NEW_SCRIPT_TEMPLATE unchanged
    act(() => {
      setReactInputValue(input, "blank-check.js");
    });
    act(() => {
      createBtn.click();
    });
    const blankPath = must(resolveScriptFilePath("blank-check.js"), "blank-check.js path");
    expect(home.scripts.get(blankPath)?.content).toBe(DEFAULT_NEW_SCRIPT_TEMPLATE);

    // 2. Switching to Starter hack/grow/weaken creates canonical 2.40GB JS script
    act(() => {
      starterBtn.click();
    });
    expect(starterBtn.getAttribute("aria-pressed")).toBe("true");
    act(() => {
      setReactInputValue(input, "early-hack.js");
    });
    act(() => {
      createBtn.click();
    });
    const earlyJsPath = must(resolveScriptFilePath("early-hack.js"), "early-hack.js path");
    const earlyJs = must(home.scripts.get(earlyJsPath), "early-hack.js script");
    expect(earlyJs.content).toContain("ns.weaken");
    expect(earlyJs.content).toContain("ns.grow");
    expect(earlyJs.content).toContain("ns.hack");
    expect(earlyJs.content).toContain("ns.args[0]");
    expect(earlyJs.getRamUsage(home.scripts)).toBeCloseTo(2.4, 5);

    // 3. TS starter includes `ns: NS` and same 2.40GB RAM cost
    act(() => {
      setReactInputValue(input, "early-hack.ts");
    });
    act(() => {
      createBtn.click();
    });
    const earlyTsPath = must(resolveScriptFilePath("early-hack.ts"), "early-hack.ts path");
    const earlyTs = must(home.scripts.get(earlyTsPath), "early-hack.ts script");
    expect(earlyTs.content).toContain("ns: NS");
    expect(earlyTs.content).toContain("ns.weaken");
    expect(earlyTs.getRamUsage(home.scripts)).toBeCloseTo(2.4, 5);

    // 4. Existing file is NEVER overwritten even when Starter template is active
    const keepPath = must(resolveScriptFilePath("keep-me.js"), "keep-me.js path");
    const customCode = "export async function main(ns) { ns.tprint('custom'); }\n";
    home.writeToScriptFile(keepPath, customCode);
    onOpenFile.mockClear();
    act(() => {
      setReactInputValue(input, "keep-me.js");
    });
    act(() => {
      createBtn.click();
    });
    expect(home.scripts.get(keepPath)?.content).toBe(customCode);
    expect(onOpenFile).toHaveBeenCalledWith(SpecialServers.Home, keepPath, customCode);
  });

  test("U21-3: purchaseServer teaches -t <threads> & mem, and TechVendorLocation shows exact copyable deploy command for idle Cloud Servers (and hides when running)", () => {
    const toPageSpy = jest.spyOn(Router, "toPage").mockImplementation(() => {});
    const alerts: Array<string | JSX.Element> = [];
    const unsub = AlertEvents.subscribe((content) => {
      alerts.push(content);
    });

    const renderAlertText = (node: string | JSX.Element): string => {
      const box = document.createElement("div");
      act(() => {
        ReactDOM.render(withTheme(typeof node === "string" ? React.createElement("span", null, node) : node), box);
      });
      const text = box.textContent ?? "";
      act(() => {
        ReactDOM.unmountComponentAtNode(box);
      });
      return text;
    };

    try {
      Player.money = 2_000_000;
      purchaseServer("pserv-0", 8);
      expect(alerts).toHaveLength(1);
      const alertText = renderAlertText(alerts[0]);
      expect(alertText).toContain("Cloud server successfully purchased with hostname pserv-0");
      expect(alertText).toContain("-t <threads>");
      expect(alertText).toContain("mem");

      const home = Player.getHomeComputer();
      home.scripts.clear();
      const noodlesPath = must(resolveScriptFilePath("n00dles.js"), "n00dles.js path");
      home.writeToScriptFile(
        noodlesPath,
        'export async function main(ns) { while (true) { await ns.hack("n00dles"); } }\n',
      );

      const alpha = Locations[LocationName.Sector12AlphaEnterprises];
      render(<TechVendorLocation loc={alpha} />);
      const idleText = host.textContent ?? "";
      expect(idleText).toContain("Idle");
      expect(idleText).toContain("home; scp n00dles.js pserv-0; connect pserv-0; run n00dles.js -t 4");

      const termBtn = must(findButtonByText(host, "Terminal"), "Your Cloud Servers Terminal shortcut button");
      act(() => {
        termBtn.click();
      });
      expect(toPageSpy).toHaveBeenCalledWith(Page.Terminal);

      // Edge case: 2GB idle server when only script on home is 2.40GB -> must NOT recommend impossible `-t 1`!
      home.scripts.clear();
      const heavyPath = must(resolveScriptFilePath("heavy.js"), "heavy.js path");
      home.writeToScriptFile(
        heavyPath,
        `export async function main(ns) {
          ns.getServerMaxMoney("n00dles");
          ns.getServerMinSecurityLevel("n00dles");
          ns.getServerSecurityLevel("n00dles");
          ns.getServerMoneyAvailable("n00dles");
          await ns.weaken("n00dles");
          await ns.grow("n00dles");
          await ns.hack("n00dles");
        }\n`,
      );
      purchaseServer("tiny-0", 2);
      render(<TechVendorLocation loc={alpha} />);
      expect(host.textContent).not.toContain("connect tiny-0; run heavy.js -t");

      // Active server (ramUsed > 0) hides its Idle deploy command cleanly
      const pserv0 = must(GetServer("pserv-0"), "pserv-0 server");
      const tiny0 = must(GetServer("tiny-0"), "tiny-0 server");
      pserv0.ramUsed = 6.8;
      tiny0.ramUsed = 1.6;
      render(<TechVendorLocation loc={alpha} />);
      expect(host.textContent).not.toContain("Idle");
      expect(host.textContent).not.toContain("connect pserv-0; run");
    } finally {
      unsub();
    }
  });
});
