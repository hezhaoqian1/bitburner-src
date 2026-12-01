import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { TTheme } from "../../src/Themes/ui/Theme";

import { CityName, FactionName } from "@enums";
import { Player } from "@player";
import { Factions } from "../../src/Faction/Factions";
import { joinFaction } from "../../src/Faction/FactionHelpers";
import { HacknetNode } from "../../src/Hacknet/HacknetNode";
import { formatHacknetPayback } from "../../src/Hacknet/ui/HacknetNodeElem";
import { HacknetRoot } from "../../src/Hacknet/ui/HacknetRoot";
import { PlayerInfo } from "../../src/Hacknet/ui/PlayerInfo";
import { TravelAgencyRoot } from "../../src/Locations/ui/TravelAgencyRoot";
import { TravelConfirmationModal } from "../../src/Locations/ui/TravelConfirmationModal";
import { Settings } from "../../src/Settings/Settings";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function withTheme(node: React.ReactElement): React.ReactElement {
  return React.createElement(TTheme, null, node);
}

describe("Wave U8-A: Hacknet Nodes ROI/Reset Clarity & Travel City Faction Exclusivity", () => {
  let host: HTMLDivElement;
  let origDisableAscii: boolean;

  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    setupBasicTestingEnvironment();
    origDisableAscii = Settings.DisableASCIIArt;
    Settings.DisableASCIIArt = false;
    Player.sourceFiles.clear();
    Player.bitNodeOptions.sourceFileOverrides.clear();
    Player.bitNodeN = 1;
    Player.bitNodeOptions.disableHacknetServer = false;
    Player.city = CityName.Sector12;
    Player.money = 1000;
    Player.hacknetNodes = [];
    Player.moneySourceA.hacknet_expenses = 0;
    Player.moneySourceA.hacknet = 0;
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    Settings.DisableASCIIArt = origDisableAscii;
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    jest.restoreAllMocks();
  });

  function render(node: React.ReactElement): void {
    act(() => {
      ReactDOM.render(withTheme(node), host);
    });
  }

  test("U8A-1: formatHacknetPayback computes exact payback duration and guards zero/NaN/Infinity/overflow", () => {
    // $300 cost / $1.5/s = 200 seconds = 3 minutes 20 seconds
    expect(formatHacknetPayback(300, 1.5)).toBe("3 minutes 20 seconds");
    expect(formatHacknetPayback(0, 1.5)).toBeNull();
    expect(formatHacknetPayback(300, 0)).toBeNull();
    expect(formatHacknetPayback(-50, 1.5)).toBeNull();
    expect(formatHacknetPayback(Number.NaN, 1.5)).toBeNull();
    expect(formatHacknetPayback(300, Number.POSITIVE_INFINITY)).toBeNull();
    expect(formatHacknetPayback(1e30, 1)).toBeNull();
  });

  test("U8A-2: HacknetRoot & PlayerInfo explain passive-only/Augment-reset rules on BN1 (no Hash spoilers) and show Break-even status", () => {
    Player.hacknetNodes = [new HacknetNode("hacknet-node-0", 1)];
    Player.moneySourceA.hacknet_expenses = -600;
    Player.moneySourceA.hacknet = 150;

    render(<HacknetRoot />);
    const text = host.textContent ?? "";
    expect(text).toContain("contribute their resources to the Hacknet network");
    expect(text).not.toContain("resoures");
    expect(text).toContain("generate passive cash only (they cannot run scripts");
    expect(text).toContain("wiped when you install Augmentations");
    expect(text).toContain("check its payback time");
    expect(text).not.toContain("Hashes");
    expect(text).toContain("Break-even:");
    expect(text).toContain("~5 minutes");

    // Once produced >= spent, shows "Broken even!"
    Player.moneySourceA.hacknet = 800;
    render(<PlayerInfo totalProduction={1.5} />);
    expect(host.textContent).toContain("Broken even!");

    // In BN9 (Hacknet Servers mode), shows accurate Hacknet Server reset note
    Player.bitNodeN = 9;
    Player.hacknetNodes = [];
    render(<HacknetRoot />);
    expect(host.textContent).toContain(
      "Hacknet Servers, unspent Hashes, and Hash upgrades are reset when you install Augmentations.",
    );
  });

  test("U8A-3: TravelAgencyRoot shows city exclusivity groups, legend, unaffordable disables & banned faction warnings", () => {
    render(<TravelAgencyRoot />);
    const asciiText = host.textContent ?? "";
    expect(asciiText).toContain("Visiting any city has no penalty");
    expect(asciiText).toContain("{Sector-12, Aevum} vs {Chongqing, New Tokyo, Ishima} vs {Volhaven}");
    expect(asciiText).toContain("S Sector-12 (here)");
    expect(asciiText).toContain("A Aevum");
    expect(asciiText).toContain("V Volhaven");

    // DisableASCIIArt mode: buttons disabled when unaffordable ($1k < $200k)
    Settings.DisableASCIIArt = true;
    joinFaction(Factions[FactionName.Sector12]);
    render(<TravelAgencyRoot />);
    const buttons = Array.from(host.querySelectorAll("button"));
    expect(buttons.length).toBeGreaterThanOrEqual(5);
    for (const btn of buttons) {
      expect(btn.disabled).toBe(true);
    }
    expect(host.textContent).toContain("Travel to Volhaven (City Faction unavailable this run)");
    expect(host.textContent).not.toContain("Travel to Aevum (City Faction unavailable this run)");

    // Enabled once player can afford $200k
    Player.money = 500e3;
    render(<TravelAgencyRoot />);
    for (const btn of Array.from(host.querySelectorAll("button"))) {
      expect(btn.disabled).toBe(false);
    }
  });

  test("U8A-4: TravelConfirmationModal displays banned City Faction warning only when destination faction is banned", () => {
    render(
      <TravelConfirmationModal
        city={CityName.Volhaven}
        cityFactionBanned={true}
        travel={() => {}}
        open={true}
        onClose={() => {}}
      />,
    );
    expect(document.body.textContent).toContain(
      "You can still visit locations in Volhaven, but its City Faction is unavailable until you install Augmentations.",
    );

    render(
      <TravelConfirmationModal
        city={CityName.Aevum}
        cityFactionBanned={false}
        travel={() => {}}
        open={true}
        onClose={() => {}}
      />,
    );
    expect(document.body.textContent).not.toContain("its City Faction is unavailable");
  });
});
