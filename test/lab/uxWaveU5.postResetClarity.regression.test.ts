import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { TTheme } from "../../src/Themes/ui/Theme";
import { Player } from "@player";
import { AugmentationName, FactionDiscovery, FactionName } from "@enums";
import { Factions } from "../../src/Faction/Factions";
import { FactionsRoot } from "../../src/Faction/ui/FactionsRoot";
import { MilestonesRoot } from "../../src/Milestones/ui/MilestonesRoot";
import { installAugmentations } from "../../src/Augmentation/AugmentationHelpers";
import { PlayerOwnedAugmentation } from "../../src/Augmentation/PlayerOwnedAugmentation";
import { Terminal } from "../../src/Terminal";
import { currentNodeMults } from "../../src/BitNode/BitNodeMultipliers";
import { resolveScriptFilePath } from "../../src/Paths/ScriptFilePath";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function withTheme(node: React.ReactElement): React.ReactElement {
  return React.createElement(TTheme, null, node);
}

function getTerminalText(): string {
  return Terminal.outputHistory
    .map((o) => {
      const val: unknown = o.text;
      return typeof val === "string" ? val : "";
    })
    .join("\n");
}

describe("Wave U5 — Post-Reset Clarity (Saved Favor, Terminal Reset Summary & Milestones Quick Start)", () => {
  let host: HTMLDivElement;
  let savedTerminalHistory: typeof Terminal.outputHistory = [];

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
    savedTerminalHistory = Terminal.outputHistory.slice();
    setupBasicTestingEnvironment();
    Player.queuedAugmentations = [];
    Player.augmentations = [];
    Player.factions = [];
    Player.factionInvitations = [];
    Player.factionRumors.clear();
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
    Terminal.outputHistory = savedTerminalHistory.slice();
    jest.restoreAllMocks();
  });

  test("U5-1a: FactionsRoot displays Saved Favor (Previously Joined) section after reset without duplicating rumored entries", () => {
    const cybersec = Factions[FactionName.CyberSec];
    cybersec.setFavor(27.78);
    cybersec.isMember = false;
    cybersec.alreadyInvited = false;
    // Even if discovery is unknown and faction is still in rumors, saved favor renders its real name once cleanly
    cybersec.discovery = FactionDiscovery.unknown;
    Player.factionRumors.add(FactionName.CyberSec);

    act(() => {
      ReactDOM.render(withTheme(React.createElement(FactionsRoot)), host);
    });

    const savedSection = host.querySelector(".factions-saved-favor");
    expect(savedSection).not.toBeNull();
    expect(savedSection?.textContent).toContain("Saved Favor (Previously Joined)");
    expect(savedSection?.textContent).toContain("CyberSec");
    expect(savedSection?.textContent).toContain("27.780 favor");
    expect(savedSection?.textContent).toContain("+27.780% rep gain");
    expect(savedSection?.textContent).toContain("Augmentations left");

    // Must not duplicate CyberSec inside Rumors
    const rumorsSection = host.querySelector(".factions-rumors");
    expect(rumorsSection?.textContent ?? "").not.toContain("CyberSec");
  });

  test("U5-1b: FactionsRoot Saved Favor distinguishes Donations unlocked, banned factions, and non-work factions, and hides on fresh save", () => {
    // 1. Fresh save (no favor anywhere): section is hidden
    act(() => {
      ReactDOM.render(withTheme(React.createElement(FactionsRoot)), host);
    });
    expect(host.querySelector(".factions-saved-favor")).toBeNull();

    // 2. Populated saved favor edge cases:
    const cybersec = Factions[FactionName.CyberSec];
    cybersec.setFavor(160);
    const sector12 = Factions[FactionName.Sector12];
    sector12.setFavor(200);
    sector12.isBanned = true;
    const soa = Factions[FactionName.ShadowsOfAnarchy];
    soa.setFavor(200);

    act(() => {
      ReactDOM.render(withTheme(React.createElement(FactionsRoot)), host);
    });

    const cards = Array.from(host.querySelectorAll(".factions-saved-favor .MuiPaper-root"));
    expect(cards.length).toBe(3);

    const csecCard = cards.find((c) => c.textContent?.includes("CyberSec"));
    expect(csecCard?.textContent).toContain("160.000 favor");
    expect(csecCard?.textContent).toContain("Donations unlocked");

    const s12Card = cards.find((c) => c.textContent?.includes("Sector-12"));
    expect(s12Card?.textContent).toContain("200.000 favor");
    expect(s12Card?.textContent).toContain("Unavailable this run");
    expect(s12Card?.textContent).not.toContain("Donations unlocked");

    const soaCard = cards.find((c) => c.textContent?.includes("Shadows of Anarchy"));
    expect(soaCard?.textContent).toContain("200.000 favor");
    expect(soaCard?.textContent).not.toContain("Donations unlocked");
    expect(soaCard?.textContent).not.toContain("rep gain");
  });

  test("U5-2a: installAugmentations prints compact 4-line Terminal reset summary with permanent augs, favor deltas (capped at 3 + N more), kept home scripts, and quick start", () => {
    const home = Player.getHomeComputer();
    home.maxRam = 32;
    const script1 = resolveScriptFilePath("auto-hack.js");
    const script2 = resolveScriptFilePath("deploy.js");
    if (!script1 || !script2) {
      throw new Error("Expected starter script paths to resolve");
    }
    home.writeToScriptFile(script1, "export async function main(ns) { await ns.hack('n00dles'); }");
    home.writeToScriptFile(script2, "export async function main(ns) { ns.tprint('hi'); }");

    // Queue 2 augmentations & set CyberSec rep + 3 other factions with pre-existing favor to verify (+N more) capping
    Player.queuedAugmentations = [
      new PlayerOwnedAugmentation(AugmentationName.BitWire),
      new PlayerOwnedAugmentation(AugmentationName.NeuroFluxGovernor),
    ];
    Factions[FactionName.CyberSec].playerReputation = 15000;
    Factions[FactionName.NiteSec].setFavor(12);
    Factions[FactionName.Sector12].setFavor(8);
    Factions[FactionName.TianDiHui].setFavor(5);

    expect(installAugmentations()).toBe(true);

    const terminalText = getTerminalText();
    expect(terminalText).toContain("Augmentation reset complete — 2 permanent Augmentations active");
    expect(terminalText).toContain("Saved Faction Favor:");
    expect(terminalText).toContain("CyberSec");
    expect(terminalText).toContain("(+");
    expect(terminalText).toContain("(+1 more)");
    expect(terminalText).toContain("Kept 2 scripts and 32GB RAM on home");
    expect(terminalText).toContain("Type 'ls'");
    expect(terminalText).toContain("Rothman University");
  });

  test("U5-2b: Soft Reset with 0 augmentations, 0 favor, and 0 scripts prints honest Soft Reset guidance", () => {
    const home = Player.getHomeComputer();
    home.scripts.clear();
    home.maxRam = 8;

    expect(installAugmentations(true)).toBe(true);

    const terminalText = getTerminalText();
    expect(terminalText).toContain("Soft reset complete — stats, money, and remote servers have been reset.");
    expect(terminalText).not.toContain("Saved Faction Favor:");
    expect(terminalText).toContain("Kept your home computer (8GB RAM).");
    expect(terminalText).toContain("nano");
  });

  test("U5-3: MilestonesRoot hides post-reset panels on Run 1, then shows Permanent Progress & New Run Quick Start without spoiling unreached factions", () => {
    // 1. Fresh Run 1: no post-reset cards
    act(() => {
      ReactDOM.render(withTheme(React.createElement(MilestonesRoot)), host);
    });
    expect(host.textContent).toContain("Gain root access on CSEC");
    expect(host.textContent).not.toContain("Permanent Progress (Kept Across Resets)");
    expect(host.textContent).not.toContain("New Run Quick Start");

    // 2. Post-reset after installing BitWire + NFG with CyberSec favor (NiteSec/BlackHand/BitRunners still unreached)
    Player.augmentations = [
      new PlayerOwnedAugmentation(AugmentationName.BitWire),
      new PlayerOwnedAugmentation(AugmentationName.NeuroFluxGovernor),
    ];
    Factions[FactionName.CyberSec].setFavor(27.78);

    act(() => {
      ReactDOM.render(withTheme(React.createElement(MilestonesRoot)), host);
    });
    expect(host.textContent).toContain("Permanent Progress (Kept Across Resets)");
    expect(host.textContent).toContain("Installed Augmentations: 2");
    expect(host.textContent).toContain("Factions with saved Favor: 1");
    expect(host.textContent).toContain("CyberSec: 1 / 5 Augmentations installed (Saved Favor: 27.780)");
    // Must not spoil unreached later hacking factions (even though BitWire is shared with NiteSec!)
    expect(host.textContent).not.toContain("NiteSec:");
    expect(host.textContent).not.toContain("The Black Hand:");
    expect(host.textContent).not.toContain("BitRunners:");
    // Quick Start guidance includes donation threshold when finite
    expect(host.textContent).toContain("New Run Quick Start");
    expect(host.textContent).toContain("Rothman University");
    expect(host.textContent).toContain("150 Favor unlocks cash donations");

    // 3. Guard non-finite donation multiplier (never print "Infinity Favor")
    const origMult = currentNodeMults.FavorToDonateToFaction;
    try {
      currentNodeMults.FavorToDonateToFaction = Infinity;
      act(() => {
        ReactDOM.render(withTheme(React.createElement(MilestonesRoot)), host);
      });
      expect(host.textContent).not.toContain("Infinity Favor");
    } finally {
      currentNodeMults.FavorToDonateToFaction = origMult;
    }
  });
});
