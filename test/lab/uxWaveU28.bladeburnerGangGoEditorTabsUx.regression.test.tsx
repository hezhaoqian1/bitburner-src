import React from "react";
import ReactDOM from "react-dom";
import { act, Simulate } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import type { editor, Position } from "monaco-editor";
import { FactionName, GoOpponent } from "@enums";
import { Player } from "@player";
import { Bladeburner } from "../../src/Bladeburner/Bladeburner";
import { Stats as BladeburnerStats } from "../../src/Bladeburner/ui/Stats";
import { Factions } from "../../src/Faction/Factions";
import { joinFaction } from "../../src/Faction/FactionHelpers";
import { resetGangs } from "../../src/Gang/AllGangs";
import { Context } from "../../src/Gang/ui/Context";
import { EquipmentsSubpage } from "../../src/Gang/ui/EquipmentsSubpage";
import { GangMemberList } from "../../src/Gang/ui/GangMemberList";
import { Go } from "../../src/Go/Go";
import { newOpponentStats } from "../../src/Go/Constants";
import { getMaxRep } from "../../src/Go/effects/effect";
import { GoHistoryPage } from "../../src/Go/ui/GoHistoryPage";
import { resolveScriptFilePath } from "../../src/Paths/ScriptFilePath";
import { OpenScript } from "../../src/ScriptEditor/ui/OpenScript";
import { Tabs } from "../../src/ScriptEditor/ui/Tabs";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { TTheme } from "../../src/Themes/ui/Theme";
import { formatNumber } from "../../src/ui/formatNumber";
import { Page, Router } from "../../src/ui/Router";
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

describe("Wave U28 — Bladeburner Faction Bug, Gang DOM/Filter/Empty States, Go History Clarity & ScriptEditor Tabs", () => {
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
    resetGangs();
    Player.sourceFiles.set(2, 3);
    Player.gang = null;
    Player.money = 1e9;
    Factions[FactionName.Bladeburners].isMember = false;
    Factions[FactionName.Bladeburners].isBanned = false;
    Go.previousGame = null;
    Go.stats = {};

    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    resetGangs();
    Factions[FactionName.Bladeburners].isMember = false;
    Factions[FactionName.Bladeburners].isBanned = false;
    Go.previousGame = null;
    Go.stats = {};
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  function render(node: React.ReactElement): void {
    act(() => {
      ReactDOM.render(withTheme(node), host);
    });
  }

  test("U28-1: Bladeburner Stats keeps Faction enabled for members below rank 25, disables & blocks routing when banned, and checks Attempt.success instead of truthy object", () => {
    jest.useFakeTimers();
    const toPageSpy = jest.spyOn(Router, "toPage").mockImplementation(() => {});
    const bb = new Bladeburner();

    // 1. Already a Bladeburners member whose rank dropped below 25 -> button MUST stay enabled & navigate to Faction page
    joinFaction(Factions[FactionName.Bladeburners]);
    bb.rank = 10;
    render(<BladeburnerStats bladeburner={bb} />);
    const memberBtn = must(findButtonByText(host, "Faction"), "Member Faction button");
    expect(memberBtn.disabled).toBe(false);
    act(() => {
      memberBtn.click();
    });
    expect(toPageSpy).toHaveBeenCalledWith(Page.Faction, { faction: Factions[FactionName.Bladeburners] });

    // 2. Banned at rank 50 -> button MUST be disabled with unavailable tooltip and must not route
    toPageSpy.mockClear();
    Factions[FactionName.Bladeburners].isMember = false;
    Factions[FactionName.Bladeburners].isBanned = true;
    bb.rank = 50;
    render(<BladeburnerStats bladeburner={bb} />);
    const bannedBtn = must(findButtonByText(host, "Faction"), "Banned Faction button");
    expect(bannedBtn.disabled).toBe(true);
    act(() => {
      bannedBtn.parentElement?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      jest.advanceTimersByTime(500);
    });
    expect(document.body.textContent).toContain("Bladeburners faction is unavailable this run.");

    // 3. Unjoined & not banned at rank 25: if joinFaction returns failed Attempt ({ message }), must NOT navigate!
    Factions[FactionName.Bladeburners].isBanned = false;
    bb.rank = 25;
    jest.spyOn(bb, "joinFaction").mockReturnValue({ message: "Insufficient rank" });
    render(<BladeburnerStats bladeburner={bb} />);
    const joinBtn = must(findButtonByText(host, "Faction (Join)"), "Join Faction button");
    expect(joinBtn.disabled).toBe(false);
    act(() => {
      joinBtn.click();
    });
    expect(toPageSpy).not.toHaveBeenCalled();
  });

  test("U28-2: Gang EquipmentsSubpage eliminates <button><p> nesting, preserves casing & trims filter, shows count/inline Clear, and renders empty-filter recovery", () => {
    Player.startGang(FactionName.SlumSnakes, false);
    const gang = must(Player.gang, "Player gang");
    gang.recruitMember("Alpha");
    gang.recruitMember("Bravo");

    render(
      <Context.Gang.Provider value={gang}>
        <EquipmentsSubpage />
      </Context.Gang.Provider>,
    );

    // 1. Zero invalid <button><p> HTML nesting
    expect(host.querySelectorAll("button p").length).toBe(0);

    // 2. Preserves typed casing and trims whitespace when matching
    const input = must(
      host.querySelector<HTMLInputElement>('input[placeholder="Filter by member name"]'),
      "Equipments filter input",
    );
    act(() => {
      input.value = "  Alpha  ";
      Simulate.change(input);
    });
    expect(input.value).toBe("  Alpha  ");
    expect(host.textContent).toContain("Alpha");
    expect(host.textContent).not.toContain("Bravo");
    expect(host.textContent).toContain("Showing 1 of 2");
    expect(findButtonByText(host, "Clear")).toBeDefined();

    // 3. 0-match empty state with trimmed query & Clear filter recovery
    act(() => {
      input.value = "  zzznomatch  ";
      Simulate.change(input);
    });
    expect(host.textContent).toContain("Showing 0 of 2");
    expect(host.textContent).toContain('No gang members match "zzznomatch".');
    act(() => {
      must(findButtonByText(host, "Clear filter"), "Equipments Clear filter button").click();
    });
    expect(input.value).toBe("");
    expect(host.textContent).toContain("Alpha");
    expect(host.textContent).toContain("Bravo");
  });

  test("U28-3: GangMemberList preserves casing & trims filter, adds count/Clear, and shows actionable empty state for 0 ascendable members or 0 filter matches", () => {
    Player.startGang(FactionName.SlumSnakes, false);
    const gang = must(Player.gang, "Player gang");
    gang.recruitMember("Alpha");
    gang.recruitMember("Bravo");

    render(
      <Context.Gang.Provider value={gang}>
        <GangMemberList />
      </Context.Gang.Provider>,
    );

    // 1. Padded mixed-case query preserves casing, matches Alpha, shows count & Clear
    const input = must(
      host.querySelector<HTMLInputElement>('input[placeholder="Filter by member name"]'),
      "Member list filter input",
    );
    act(() => {
      input.value = "  Alpha  ";
      Simulate.change(input);
    });
    expect(input.value).toBe("  Alpha  ");
    expect(host.textContent).toContain("Showing 1 of 2");
    act(() => {
      must(findButtonByText(host, "Clear"), "Member list inline Clear button").click();
    });
    expect(input.value).toBe("");

    // 2. Toggle "Show only ascendable" when no member can ascend -> explicit empty state + Reset filters
    const checkbox = must(
      host.querySelector<HTMLInputElement>('input[type="checkbox"]'),
      "Show only ascendable switch",
    );
    act(() => {
      checkbox.click();
    });
    expect(host.textContent).toContain("No gang members are ready to ascend yet.");
    act(() => {
      must(findButtonByText(host, "Reset filters"), "Reset filters button").click();
    });
    expect(host.textContent).toContain("Alpha");
    expect(host.textContent).toContain("Bravo");
  });

  test("U28-4: GoHistoryPage references IPvGO Subnet tab in empty state, omits fake favor/blank bonus for No AI practice board, and formats maxRep tooltip numbers", () => {
    jest.useFakeTimers();

    // 1. Empty state names the real "IPvGO Subnet" tab (not "Play tab")
    render(<GoHistoryPage />);
    expect(host.textContent).toContain("IPvGO Subnet tab");
    expect(host.textContent).not.toContain("Play tab");

    // 2. "No AI" practice record omits Rep converted to favor row & explains Practice board bonus clearly
    Go.stats[GoOpponent.none] = {
      ...newOpponentStats(),
      wins: 2,
      losses: 1,
      winStreak: 1,
      highestWinStreak: 2,
      nodes: 30,
      nodePower: 0,
      rep: 0,
    };
    render(<GoHistoryPage />);
    expect(host.textContent).toContain(GoOpponent.none);
    expect(host.textContent).not.toContain("Rep converted to favor");
    expect(host.textContent).toContain("Practice board (no stat bonus or faction favor)");

    // 3. Faction opponent shows formatted maxRep values in tooltip
    Go.stats = {
      [GoOpponent.Netburners]: {
        ...newOpponentStats(),
        wins: 3,
        losses: 0,
        winStreak: 3,
        highestWinStreak: 3,
        nodes: 50,
        nodePower: 100,
        rep: 500,
      },
    };
    render(<GoHistoryPage />);
    const repLabelCell = Array.from(host.querySelectorAll("td")).find((td) =>
      td.textContent?.includes("Rep converted to favor"),
    );
    const repRow = must(repLabelCell?.closest("tr"), "Rep converted to favor table row");
    act(() => {
      repRow.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      jest.advanceTimersByTime(500);
    });
    const maxRep = getMaxRep();
    const tooltipText = document.body.querySelector('[role="tooltip"]')?.textContent ?? "";
    expect(tooltipText).toContain(formatNumber(maxRep, 0));
  });

  test("U28-5: ScriptEditor Tabs exposes Search open scripts aria-label, trims filter whitespace, and shows inline empty-filter feedback + Clear", () => {
    const scriptPath = must(resolveScriptFilePath("n00dles.js"), "n00dles.js path");
    Player.getHomeComputer().writeToContentFile(scriptPath, "export async function main() {}");
    const openScript = new OpenScript(
      scriptPath,
      "export async function main() {}",
      SpecialServers.Home,
      { lineNumber: 1, column: 1 } as Position,
      {} as editor.ITextModel,
      false,
    );

    render(
      <Tabs
        scripts={[openScript]}
        currentScript={openScript}
        onTabClick={() => {}}
        onTabClose={() => {}}
        onTabUpdate={() => {}}
      />,
    );

    // 1. Collapsed search toggle has accessible aria-label
    const searchBtn = must(
      host.querySelector<HTMLButtonElement>('button[aria-label="Search open scripts"]'),
      "Search open scripts button",
    );
    act(() => {
      searchBtn.click();
    });

    // 2. Padded query still matches n00dles.js tab
    const input = must(
      host.querySelector<HTMLInputElement>('input[placeholder="Filter tabs..."]'),
      "Filter tabs input",
    );
    act(() => {
      input.value = "  n00dles.js  ";
      Simulate.change(input);
    });
    expect(host.textContent).toContain("n00dles.js");

    // 3. 0-match query renders inline feedback + Clear instead of blank bar
    act(() => {
      input.value = "  zzznomatch  ";
      Simulate.change(input);
    });
    expect(host.textContent).toContain('No tabs match "zzznomatch"');
    act(() => {
      must(findButtonByText(host, "Clear"), "Tabs empty-filter Clear button").click();
    });
    expect(input.value).toBe("");
    expect(host.textContent).toContain("n00dles.js");
  });
});
