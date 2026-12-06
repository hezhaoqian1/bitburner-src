import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { AugmentationName, FactionDiscovery, FactionName } from "@enums";
import { Player } from "@player";
import { PlayerOwnedAugmentation } from "../../src/Augmentation/PlayerOwnedAugmentation";
import { AugmentationsRoot } from "../../src/Augmentation/ui/AugmentationsRoot";
import { Factions } from "../../src/Faction/Factions";
import { joinFaction } from "../../src/Faction/FactionHelpers";
import { ServerConstants } from "../../src/Server/data/Constants";
import { Settings } from "../../src/Settings/Settings";
import { TTheme } from "../../src/Themes/ui/Theme";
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

describe("Wave U22-C — First Augmentation Install & Pre-Reset Prep (Capped <= 2 Tips)", () => {
  let host: HTMLDivElement;
  let origSuppressConfirm: boolean;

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
    origSuppressConfirm = Settings.SuppressBuyAugmentationConfirmation;
    Settings.SuppressBuyAugmentationConfirmation = false;
    Player.bitNodeN = 1;
    Player.sourceFiles.clear();
    Player.bitNodeOptions.sourceFileOverrides.clear();
    Player.bitNodeOptions.restrictHomePCUpgrade = false;
    Player.factions = [];
    Player.factionInvitations = [];
    Player.factionRumors.clear();
    Player.augmentations = [];
    Player.queuedAugmentations = [];
    Player.money = 1000;
    for (const faction of Object.values(Factions)) {
      faction.prestigeSourceFile();
      faction.discovery = FactionDiscovery.unknown;
    }

    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    Settings.SuppressBuyAugmentationConfirmation = origSuppressConfirm;
    jest.restoreAllMocks();
  });

  function render(): void {
    act(() => {
      ReactDOM.render(withTheme(<AugmentationsRoot exportGameFn={() => {}} installAugmentationsFn={() => {}} />), host);
    });
  }

  test("U22C-1: Empty purchased queue keeps legacy text and adds Go to Factions jump only when Factions is accessible", () => {
    const toPageSpy = jest.spyOn(Router, "toPage").mockImplementation(() => {});

    // No factions/invitations/rumors/favor yet -> do not show dead Go to Factions button
    render();
    expect(host.textContent).toContain("No Augmentations have been purchased yet");
    expect(findButtonByText(host, "Go to Factions")).toBeUndefined();

    // Joined CyberSec -> shows concise 1-line guide + Go to Factions button
    joinFaction(Factions[FactionName.CyberSec]);
    render();
    expect(host.textContent).toContain("No Augmentations have been purchased yet");
    const goFacBtn = must(findButtonByText(host, "Go to Factions"), "Go to Factions button");
    act(() => {
      goFacBtn.click();
    });
    expect(toPageSpy).toHaveBeenCalledWith(Page.Factions);
  });

  test("U22C-2: Install modal aligns complete reset list, highlights affordable permanent home RAM (city-agnostic), caps tips strictly to <= 2, and stays quiet on veteran/max-RAM saves", () => {
    const csec = Factions[FactionName.CyberSec];
    joinFaction(csec);
    Player.queuedAugmentations = [new PlayerOwnedAugmentation(AugmentationName.BitWire)];

    const home = Player.getHomeComputer();
    home.maxRam = 8;
    const ramCost = Player.getUpgradeHomeRamCost();

    // 1. Run #1, 1 queued aug, enough cash for permanent home RAM upgrade, rep=0 (cannot afford NFG) -> 2 tips: home RAM + First reset tip
    csec.playerReputation = 0;
    Player.money = ramCost + 10_000;
    render();
    const installBtn = must(findButtonByText(host, "Install Augmentations"), "Install Augmentations button");
    act(() => {
      installBtn.click();
    });

    const modalText1 = document.body.textContent ?? "";
    expect(modalText1).toContain("You will keep (permanent):");
    expect(modalText1.indexOf("You will keep (permanent):")).toBeLessThan(
      modalText1.indexOf("Resets for the new run:"),
    );
    expect(modalText1).toMatch(/Cloud servers/i);
    expect(modalText1).toMatch(/TOR router/i);
    expect(modalText1).toMatch(/Hacknet/i);
    expect(modalText1).toMatch(/stocks/i);
    expect(modalText1).toContain("16.00GB");
    expect(modalText1).toMatch(/Tech Vendor/i);
    expect(modalText1).not.toContain("Alpha Enterprises");
    expect(modalText1).toMatch(/First reset tip/i);
    expect(document.body.querySelectorAll('[data-testid="install-modal-tip"]')).toHaveLength(2);

    // 2. When NFG + home RAM + single-aug ALL qualify simultaneously, hard cap keeps strictly 2 tips (NFG + home RAM, dropping 3rd tip!)
    csec.playerReputation = 50_000;
    Player.money = 1e8;
    render();
    const cappedTips = document.body.querySelectorAll('[data-testid="install-modal-tip"]');
    expect(cappedTips).toHaveLength(2);
    const modalText2 = document.body.textContent ?? "";
    expect(modalText2).toContain("NeuroFlux Governor");
    expect(modalText2).toContain("16.00GB");
    expect(modalText2).not.toMatch(/First reset tip/i);

    // 3. Max / restricted home RAM hides home RAM tip
    Player.bitNodeOptions.restrictHomePCUpgrade = true;
    home.maxRam = 128;
    render();
    expect(document.body.textContent ?? "").not.toContain("256.00GB");

    Player.bitNodeOptions.restrictHomePCUpgrade = false;
    home.maxRam = ServerConstants.HomeComputerMaxRam;
    render();
    expect(document.body.textContent ?? "").not.toMatch(/permanent 'home' RAM upgrade/i);

    // 4. Veteran save (installed augs + low cash) shows 0 tips
    home.maxRam = 8;
    Player.augmentations = [new PlayerOwnedAugmentation(AugmentationName.SynapticEnhancement)];
    Player.money = 100;
    csec.playerReputation = 0;
    render();
    expect(document.body.querySelectorAll('[data-testid="install-modal-tip"]')).toHaveLength(0);
  });
});
