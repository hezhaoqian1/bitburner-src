import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { CompanyName, FactionDiscovery, FactionName } from "@enums";
import { Player } from "@player";
import { Companies } from "../../src/Company/Companies";
import { Factions } from "../../src/Faction/Factions";
import { FactionsRoot } from "../../src/Faction/ui/FactionsRoot";
import { GameCycleEvents } from "../../src/GameCycleEvents";
import { GangMember } from "../../src/Gang/GangMember";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { root } from "../../src/Paths/Directory";
import { GetServer } from "../../src/Server/AllServers";
import { Settings } from "../../src/Settings/Settings";
import { Terminal } from "../../src/Terminal";
import { Output } from "../../src/Terminal/OutputTypes";
import { TTheme } from "../../src/Themes/ui/Theme";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function withTheme(node: React.ReactElement): React.ReactElement {
  return React.createElement(TTheme, null, node);
}

function getTerminalTexts(): string[] {
  return Terminal.outputHistory.filter((item): item is Output => item instanceof Output).map((item) => item.text);
}

describe("Wave Q-Audit-4D — Post-Landing Audit Hardening (Terminal Race, FactionsRoot 5Hz Churn, Gang Ascension Overflow)", () => {
  let host: HTMLDivElement;
  let savedSettings: typeof Settings | null = null;

  beforeAll(() => {
    savedSettings = structuredClone(Settings);
    initGameEnvironment();
  });

  beforeEach(() => {
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    setupBasicTestingEnvironment();
    cancelAllPendingSpawns();
    Terminal.prestige();
    Terminal.setcwd(root);
    Terminal.commandHistory = [];
    Terminal.commandHistoryIndex = 0;

    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    cancelAllPendingSpawns();
    Terminal.prestige();
    Terminal.setcwd(root);
    Terminal.commandHistory = [];
    Terminal.commandHistoryIndex = 0;
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
  });

  test("Audit-4D-1: async executeCommands finally after resetForSaveLoad/prestige does not cancel Save B action or leak stale 'Cancelled ...' output, while manual cancel still prints", async () => {
    const onDone1 = jest.fn();
    const onDone2 = jest.fn();
    const onDoneManual = jest.fn();

    let action1Ref: ReturnType<typeof Terminal.timedAction> | null = null;
    let action2Ref: ReturnType<typeof Terminal.timedAction> | null = null;
    let manualActionRef: ReturnType<typeof Terminal.timedAction> | null = null;

    jest.spyOn(Terminal, "executeCommand").mockImplementation((cmd: string) => {
      if (cmd === "save-a-cmd") {
        action1Ref = Terminal.timedAction(60, "save-a-action", onDone1);
        return action1Ref;
      }
      if (cmd === "save-b-cmd") {
        action2Ref = Terminal.timedAction(60, "save-b-action", onDone2);
        return action2Ref;
      }
      if (cmd === "manual-cmd") {
        manualActionRef = Terminal.timedAction(60, "manual-action", onDoneManual);
        return manualActionRef;
      }
      return undefined;
    });

    // 1. Start Save A command, then reload via resetForSaveLoad and immediately start Save B command
    const p1 = Terminal.executeCommands("save-a-cmd");
    expect(action1Ref).not.toBeNull();
    expect(Terminal.action).toBe(action1Ref);

    Terminal.resetForSaveLoad([]);
    expect(Terminal.action).toBeNull();

    const p2 = Terminal.executeCommands("save-b-cmd");
    expect(action2Ref).not.toBeNull();
    expect(Terminal.action).toBe(action2Ref);

    // Wait for Save A's executeCommands to settle its async catch/finally
    await p1;
    await Promise.resolve();
    await Promise.resolve();

    // Save B's newly started Terminal.action MUST remain active and uncancelled!
    expect(Terminal.action).toBe(action2Ref);
    expect(getTerminalTexts().some((t) => t.includes("Cancelled save-a-action"))).toStrictEqual(false);
    expect(onDone1).not.toHaveBeenCalled();

    // 2. prestige() must likewise suppress stale async "Cancelled ..." output from action2
    Terminal.prestige();
    await p2;
    await Promise.resolve();
    await Promise.resolve();
    expect(Terminal.action).toBeNull();
    expect(getTerminalTexts().some((t) => t.includes("Cancelled save-b-action"))).toStrictEqual(false);
    expect(onDone2).not.toHaveBeenCalled();

    // 3. Normal manual Ctrl+C cancel MUST still print progress + "Cancelled manual-action"
    const pManual = Terminal.executeCommands("manual-cmd");
    expect(manualActionRef).not.toBeNull();
    expect(Terminal.action).toBe(manualActionRef);
    Terminal.action?.cancel();
    await pManual;
    await Promise.resolve();
    expect(Terminal.action).toBeNull();
    expect(getTerminalTexts().some((t) => t.includes("Cancelled manual-action"))).toStrictEqual(true);
    expect(onDoneManual).not.toHaveBeenCalled();
  });

  test("Audit-4D-2: FactionsRoot skips 5Hz re-renders on sub-threshold companyRep/karma/formatted-rep ticks and updates immediately on threshold or display changes", () => {
    const cybersec = Factions[FactionName.CyberSec];
    cybersec.isMember = true;
    cybersec.discovery = FactionDiscovery.known;
    cybersec.playerReputation = 10_000;
    Player.factions = [FactionName.CyberSec];

    const megaCorpFac = Factions[FactionName.MegaCorp];
    megaCorpFac.isMember = false;
    megaCorpFac.alreadyInvited = false;
    megaCorpFac.isBanned = false;
    megaCorpFac.discovery = FactionDiscovery.known;
    Companies[CompanyName.MegaCorp].playerReputation = 1_000;

    const slumSnakes = Factions[FactionName.SlumSnakes];
    slumSnakes.isMember = false;
    slumSnakes.alreadyInvited = false;
    slumSnakes.isBanned = false;
    slumSnakes.discovery = FactionDiscovery.known;
    Player.karma = -1;

    let commits = 0;
    const onRender: React.ProfilerOnRenderCallback = () => {
      commits += 1;
    };

    act(() => {
      ReactDOM.render(
        withTheme(
          <React.Profiler id="factions-root-4d2" onRender={onRender}>
            <FactionsRoot />
          </React.Profiler>,
        ),
        host,
      );
    });
    expect(commits).toBeGreaterThanOrEqual(1);
    expect(host.textContent).toContain("10.000k rep");
    expect(host.textContent).toContain("400.000k reputation with MegaCorp");

    // 1. 10 5Hz ticks incrementing sub-threshold companyRep, karma, and same-formatted faction rep -> 0 wasted commits
    commits = 0;
    for (let i = 0; i < 10; i++) {
      Companies[CompanyName.MegaCorp].playerReputation += 0.1;
      Player.karma -= 0.1;
      cybersec.playerReputation += 0.0001;
      act(() => {
        GameCycleEvents.emit();
      });
    }
    expect(commits).toBe(0);

    // 2. Crossing company rep threshold (400k) triggers immediate re-render and removes missing rep item
    Companies[CompanyName.MegaCorp].playerReputation = 400_000;
    act(() => {
      GameCycleEvents.emit();
    });
    expect(commits).toBeGreaterThanOrEqual(1);
    expect(host.textContent).not.toContain("400.000k reputation with MegaCorp");

    // 3. Backdooring MegaCorp lowers effective threshold to 300k; rep at 350k satisfies after backdoor
    commits = 0;
    Companies[CompanyName.MegaCorp].playerReputation = 350_000;
    act(() => {
      GameCycleEvents.emit();
    });
    expect(commits).toBeGreaterThanOrEqual(1);
    expect(host.textContent).toContain("400.000k reputation with MegaCorp");

    commits = 0;
    const megaServer = GetServer("megacorp");
    if (megaServer) {
      megaServer.backdoorInstalled = true;
      act(() => {
        GameCycleEvents.emit();
      });
      expect(commits).toBeGreaterThanOrEqual(1);
      expect(host.textContent).not.toContain("300.000k reputation with MegaCorp");
    }

    // 4. Crossing karma threshold (-9 for Slum Snakes) triggers immediate re-render
    commits = 0;
    Player.karma = -10;
    act(() => {
      GameCycleEvents.emit();
    });
    expect(commits).toBeGreaterThanOrEqual(1);

    // 5. Changing displayed formatted faction rep (10_000 -> 10_100) triggers immediate re-render & DOM update
    commits = 0;
    cybersec.playerReputation = 10_100;
    act(() => {
      GameCycleEvents.emit();
    });
    expect(commits).toBeGreaterThanOrEqual(1);
    expect(host.textContent).toContain("10.100k rep");
  });

  test("Audit-4D-3: GangMember ascension clamps finite asc_points + gain at Number.MAX_VALUE so skills are never bricked to 1 and asc_points survive save/load", () => {
    const member = new GangMember("MaxPointsMember");
    member.hack_asc_points = 1e308;
    member.hack_exp = 1e308;

    const preview = member.getAscensionResults();
    expect(Number.isFinite(preview.hack)).toStrictEqual(true);
    expect(preview.hack).toBeGreaterThan(1);

    const ascRes = member.ascend();
    expect(Number.isFinite(ascRes.hack)).toStrictEqual(true);
    expect(ascRes.hack).toStrictEqual(preview.hack);
    expect(Number.isFinite(member.hack_asc_points)).toStrictEqual(true);
    expect(member.hack_asc_points).toStrictEqual(Number.MAX_VALUE);
    expect(member.hack).toBeGreaterThan(1);
    expect(Number.isFinite(member.hack)).toStrictEqual(true);
    expect(JSON.stringify(member.hack_asc_points)).not.toStrictEqual("null");
  });
});
