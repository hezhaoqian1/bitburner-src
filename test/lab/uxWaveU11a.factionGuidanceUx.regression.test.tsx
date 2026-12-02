import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { AugmentationName, CityName, FactionDiscovery, FactionName } from "@enums";
import { Player } from "@player";
import { Augmentations } from "../../src/Augmentation/Augmentations";
import { getAugCost } from "../../src/Augmentation/AugmentationHelpers";
import { PlayerOwnedAugmentation } from "../../src/Augmentation/PlayerOwnedAugmentation";
import { BitNodeMultipliers, replaceCurrentNodeMults } from "../../src/BitNode/BitNodeMultipliers";
import {
  formatRepRange,
  getFactionAugmentationGuidance,
  getFactionJoinProgress,
  isFactionInfoRevealed,
  matchesFactionFocusFilter,
} from "../../src/Faction/factionGuidance";
import { getFactionAugmentationsFiltered, inviteToFaction, joinFaction } from "../../src/Faction/FactionHelpers";
import type { PlayerCondition } from "../../src/Faction/FactionJoinCondition";
import { Factions } from "../../src/Faction/Factions";
import { FactionInvitationEvents, FactionInvitationManager } from "../../src/Faction/ui/FactionInvitationManager";
import { FactionsRoot } from "../../src/Faction/ui/FactionsRoot";
import { TravelAgencyRoot } from "../../src/Locations/ui/TravelAgencyRoot";
import { GetServer } from "../../src/Server/AllServers";
import { Server } from "../../src/Server/Server";
import { Settings } from "../../src/Settings/Settings";
import { TTheme } from "../../src/Themes/ui/Theme";
import { formatReputation } from "../../src/ui/formatNumber";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function withTheme(node: React.ReactElement): React.ReactElement {
  return React.createElement(TTheme, null, node);
}

function findButtonByText(root: ParentNode, text: string): HTMLButtonElement | undefined {
  return Array.from(root.querySelectorAll("button")).find((btn) => btn.textContent?.trim() === text);
}

describe("Wave U11-A — Mid-Game Faction Choice, Exclusive Augs, Focus Filters & Join Guidance", () => {
  let host: HTMLDivElement;
  let savedSettings: typeof Settings | null = null;

  beforeAll(() => {
    savedSettings = structuredClone(Settings);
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
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    Settings.SuppressLoadPopups = true;
    Settings.SuppressFactionInvites = false;
    replaceCurrentNodeMults(new BitNodeMultipliers());
    setupBasicTestingEnvironment();
    Player.city = CityName.Sector12;
    Player.money = 1000;
    Player.skills.hacking = 10;
    Player.factions = [];
    Player.factionInvitations = [];
    Player.factionRumors.clear();
    Player.augmentations = [];
    Player.queuedAugmentations = [];
    for (const faction of Object.values(Factions)) {
      faction.prestigeSourceFile();
      faction.discovery = FactionDiscovery.unknown;
    }
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => {
      FactionInvitationEvents.emit({ type: "ClearAll" });
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    replaceCurrentNodeMults(new BitNodeMultipliers());
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    jest.restoreAllMocks();
  });

  test("U11A-1: factionGuidance pure helper classifies focus tags, exclusive counts (Gang-safe), rep ranges, reveal gating, and join progress safely", () => {
    // 1. CyberSec: Hacking focus, excludes NFG/TheThread & owned/queued augs
    const csecAugs = getFactionAugmentationsFiltered(Factions[FactionName.CyberSec]);
    const csecAll = getFactionAugmentationGuidance({
      factionName: FactionName.CyberSec,
      availableAugs: [...csecAugs, AugmentationName.TheThread],
      augmentations: Augmentations,
      getRepCost: (aug) => getAugCost(aug).repCost,
      ownedOrQueuedAugs: new Set<AugmentationName>(),
    });
    expect(csecAll.unownedCount).toBe(
      csecAugs.filter((a) => a !== AugmentationName.NeuroFluxGovernor && a !== AugmentationName.TheThread).length,
    );
    expect(csecAll.focusTags).toContain("Hacking");
    if (csecAll.minRep === null || csecAll.maxRep === null) {
      throw new Error("Expected finite CyberSec min/max rep");
    }
    expect(csecAll.minRep).toBeLessThanOrEqual(csecAll.maxRep);

    // Owning/queuing an aug decreases unownedCount
    const firstUnique = csecAugs.find((a) => a !== AugmentationName.NeuroFluxGovernor);
    if (!firstUnique) throw new Error("Expected unique CyberSec aug");
    const csecMinusOne = getFactionAugmentationGuidance({
      factionName: FactionName.CyberSec,
      availableAugs: csecAugs,
      augmentations: Augmentations,
      getRepCost: (aug) => getAugCost(aug).repCost,
      ownedOrQueuedAugs: new Set<AugmentationName>([firstUnique]),
    });
    expect(csecMinusOne.unownedCount).toBe(csecAll.unownedCount - 1);

    // 2. Netburners: cost mults (< 1) classify "Hacknet"
    const netburnersGuidance = getFactionAugmentationGuidance({
      factionName: FactionName.Netburners,
      availableAugs: getFactionAugmentationsFiltered(Factions[FactionName.Netburners]),
      augmentations: Augmentations,
      getRepCost: (aug) => getAugCost(aug).repCost,
      ownedOrQueuedAugs: new Set<AugmentationName>(),
    });
    expect(netburnersGuidance.focusTags).toContain("Hacknet");
    expect(matchesFactionFocusFilter(netburnersGuidance, "other")).toBe(true);

    // 3. Sector-12: top-3 focus ranking + exclusiveCount >= 1, and CashRootStarterKit classifies "Starter"
    const s12Guidance = getFactionAugmentationGuidance({
      factionName: FactionName.Sector12,
      availableAugs: getFactionAugmentationsFiltered(Factions[FactionName.Sector12]),
      augmentations: Augmentations,
      getRepCost: (aug) => getAugCost(aug).repCost,
      ownedOrQueuedAugs: new Set<AugmentationName>(),
    });
    expect(s12Guidance.focusTags.length).toBeLessThanOrEqual(3);
    expect(s12Guidance.exclusiveCount).toBeGreaterThanOrEqual(1);

    const starterGuidance = getFactionAugmentationGuidance({
      factionName: FactionName.Sector12,
      availableAugs: [AugmentationName.CashRoot],
      augmentations: Augmentations,
      getRepCost: (aug) => getAugCost(aug).repCost,
      ownedOrQueuedAugs: new Set<AugmentationName>(),
    });
    expect(starterGuidance.focusTags).toContain("Starter");
    expect(starterGuidance.exclusiveCount).toBe(1);

    // 4. Gang-safe exclusive check: a BitRunners-exclusive aug listed under SlumSnakes MUST NOT count as SlumSnakes exclusive
    const bitRunnersExclusive = Object.values(Augmentations).find(
      (a) => a.factions.length === 1 && a.factions[0] === FactionName.BitRunners,
    );
    if (!bitRunnersExclusive) throw new Error("Expected BitRunners-exclusive aug");
    const gangCrossCheck = getFactionAugmentationGuidance({
      factionName: FactionName.SlumSnakes,
      availableAugs: [bitRunnersExclusive.name],
      augmentations: Augmentations,
      getRepCost: (aug) => getAugCost(aug).repCost,
      ownedOrQueuedAugs: new Set<AugmentationName>(),
    });
    expect(gangCrossCheck.unownedCount).toBe(1);
    expect(gangCrossCheck.exclusiveCount).toBe(0);

    // 5. Special 0-mult aug (TheRedPill alone): unowned=1, exclusive=1, focusTags=[]
    const redPillOnly = getFactionAugmentationGuidance({
      factionName: FactionName.Daedalus,
      availableAugs: [AugmentationName.TheRedPill],
      augmentations: Augmentations,
      getRepCost: (aug) => getAugCost(aug).repCost,
      ownedOrQueuedAugs: new Set<AugmentationName>(),
    });
    expect(redPillOnly.unownedCount).toBe(1);
    expect(redPillOnly.exclusiveCount).toBe(1);
    expect(redPillOnly.focusTags).toStrictEqual([]);

    // 6. Shadows of Anarchy -> Infiltration; Bladeburners -> Bladeburner (never leaked to non-Bladeburners)
    const soaGuidance = getFactionAugmentationGuidance({
      factionName: FactionName.ShadowsOfAnarchy,
      availableAugs: getFactionAugmentationsFiltered(Factions[FactionName.ShadowsOfAnarchy]),
      augmentations: Augmentations,
      getRepCost: (aug) => getAugCost(aug).repCost,
      ownedOrQueuedAugs: new Set<AugmentationName>(),
    });
    expect(soaGuidance.focusTags).toContain("Infiltration");
    expect(csecAll.focusTags).not.toContain("Bladeburner");

    // 7. formatRepRange collapses equal bounds and guards null/non-finite
    expect(formatRepRange(2500, 2500, formatReputation)).toBe(formatReputation(2500));
    expect(formatRepRange(2500, 18750, formatReputation)).toBe(`${formatReputation(2500)}–${formatReputation(18750)}`);
    expect(formatRepRange(null, 1000, formatReputation)).toBeNull();
    expect(formatRepRange(Number.NaN, 1000, formatReputation)).toBeNull();

    // 8. isFactionInfoRevealed strictly gates unknown & rumored-only
    expect(
      isFactionInfoRevealed({
        isMember: false,
        alreadyInvited: false,
        discovery: FactionDiscovery.unknown,
        favor: 0,
      }),
    ).toBe(false);
    expect(
      isFactionInfoRevealed({
        isMember: false,
        alreadyInvited: false,
        discovery: FactionDiscovery.rumored,
        favor: 0,
      }),
    ).toBe(false);
    expect(
      isFactionInfoRevealed({
        isMember: false,
        alreadyInvited: false,
        discovery: FactionDiscovery.rumored,
        favor: Number.NaN,
      }),
    ).toBe(false);
    expect(
      isFactionInfoRevealed({
        isMember: false,
        alreadyInvited: false,
        discovery: FactionDiscovery.known,
        favor: 0,
      }),
    ).toBe(true);
    expect(
      isFactionInfoRevealed({
        isMember: false,
        alreadyInvited: false,
        discovery: FactionDiscovery.unknown,
        favor: 12.5,
      }),
    ).toBe(true);

    // 9. getFactionJoinProgress skips "(unsatisfiable)", catches throwing conditions, and preserves Karma flavor text
    const throwingCond = {
      isSatisfied: () => {
        throw new Error("missing server");
      },
      toString: () => "Backdoor access to missing-host",
      toJSON: () => ({ type: "someCondition" as const, conditions: [] }),
    } as unknown as PlayerCondition;
    const unsatCond = {
      isSatisfied: () => false,
      toString: () => "(unsatisfiable)",
      toJSON: () => ({ type: "someCondition" as const, conditions: [] }),
    } as unknown as PlayerCondition;
    const metCond = {
      isSatisfied: () => true,
      toString: () => "Hacking level 10",
      toJSON: () => ({ type: "someCondition" as const, conditions: [] }),
    } as unknown as PlayerCondition;
    const progress = getFactionJoinProgress([unsatCond, metCond, throwingCond], Player);
    expect(progress).toStrictEqual({
      metCount: 1,
      totalCount: 2,
      allMet: false,
      missingLabels: ["Backdoor access to missing-host"],
    });
    expect(getFactionJoinProgress([unsatCond], Player).allMet).toBe(false);

    // Karma flavor text ("Street cred") preserved without leaking raw karma keyword or numeric threshold
    const slumProgress = getFactionJoinProgress(Factions[FactionName.SlumSnakes].getInfo().inviteReqs, Player);
    expect(slumProgress.missingLabels).toContain("Street cred");
    expect(slumProgress.missingLabels.join(" ")).not.toMatch(/karma|-9/i);
  });

  test("U11A-2: FactionsRoot displays focus tags, exclusive counts, rep ranges, rivalry reassurance, inline join progress, and zero-spoiler rumors", () => {
    const cybersec = Factions[FactionName.CyberSec];
    const nitesec = Factions[FactionName.NiteSec];
    const sector12 = Factions[FactionName.Sector12];
    const chongqing = Factions[FactionName.Chongqing];
    const bitrunners = Factions[FactionName.BitRunners];
    const daedalus = Factions[FactionName.Daedalus];

    // Joined CyberSec
    joinFaction(cybersec);
    // Pending non-rival invite (NiteSec) + pending rival invite (Sector-12, with Chongqing known & others unknown)
    chongqing.discovery = FactionDiscovery.known;
    inviteToFaction(nitesec);
    inviteToFaction(sector12);
    // Saved Favor unjoined known faction (BitRunners) with unmet join reqs
    bitrunners.setFavor(30);
    bitrunners.discovery = FactionDiscovery.known;
    // Unrevealed rumored faction (Daedalus) — MUST NOT leak focus, aug count, rep range, join progress, or "The Red Pill"
    Player.factionRumors.add(FactionName.Daedalus);
    daedalus.discovery = FactionDiscovery.rumored;

    act(() => {
      ReactDOM.render(withTheme(React.createElement(FactionsRoot)), host);
    });

    const joinedSection = host.querySelector(".factions-joined")?.textContent ?? "";
    expect(joinedSection).toContain("CyberSec");
    expect(joinedSection).toContain("Focus: Hacking");
    expect(joinedSection).toContain("Rep needed:");

    const invitesSection = host.querySelector(".factions-invites")?.textContent ?? "";
    expect(invitesSection).toContain("NiteSec");
    expect(invitesSection).toContain("Safe to join (no rivals)");
    expect(invitesSection).toContain("Sector-12");
    expect(invitesSection).toContain("Locks out: Chongqing (+3 other rival factions)");
    expect(invitesSection).toContain("exclusive");

    const savedFavorSection = host.querySelector(".factions-saved-favor")?.textContent ?? "";
    expect(savedFavorSection).toContain("BitRunners");
    expect(savedFavorSection).toContain("Focus: Hacking");
    expect(savedFavorSection).toContain("Join (0/1 met) · Missing:");

    // Known non-current city Chongqing shows BOTH location AND cash threshold (not just Located in Chongqing!)
    const knownSection = host.querySelector(".factions-known")?.textContent ?? "";
    expect(knownSection).toContain("Chongqing");
    expect(knownSection).toContain("Missing:");
    expect(knownSection).toContain("Located in Chongqing");
    expect(knownSection).toContain("$20.000m");

    // Rumored-only Daedalus stays 100% spoiler-free
    const rumorsSection = host.querySelector(".factions-rumors")?.textContent ?? "";
    expect(rumorsSection).not.toContain("Focus:");
    expect(rumorsSection).not.toContain("Rep needed:");
    expect(rumorsSection).not.toContain("exclusive");
    expect(rumorsSection).not.toContain("Join (");
    expect(rumorsSection).not.toContain("The Red Pill");

    // When all join reqs for BitRunners are met -> green "Join requirements met — invitation pending!"
    const run4theh111z = GetServer("run4theh111z");
    if (run4theh111z instanceof Server) {
      run4theh111z.hasAdminRights = true;
      run4theh111z.backdoorInstalled = true;
    }
    // Ban rival faction Chongqing -> shows "Locked out this run (rival joined)"
    chongqing.isBanned = true;
    // Ban non-rival faction ChurchOfTheMachineGod -> MUST show "Unavailable this run" and NOT "(rival joined)"
    const cotmg = Factions[FactionName.ChurchOfTheMachineGod];
    cotmg.discovery = FactionDiscovery.known;
    cotmg.isBanned = true;
    // Also mark SlumSnakes known with 3+ unmet conditions -> verifies "(+N more)" truncation
    const slumSnakes = Factions[FactionName.SlumSnakes];
    slumSnakes.discovery = FactionDiscovery.known;

    act(() => {
      ReactDOM.render(withTheme(React.createElement(FactionsRoot)), host);
    });
    expect(host.querySelector(".factions-saved-favor")?.textContent).toContain(
      "Join requirements met — invitation pending!",
    );
    const updatedKnown = host.querySelector(".factions-known");
    expect(updatedKnown?.textContent).toContain("Locked out this run (rival joined)");
    expect(updatedKnown?.textContent).toContain("more)");

    const cotmgCard = Array.from(updatedKnown?.querySelectorAll(".MuiPaper-root") ?? []).find((el) =>
      el.textContent?.includes(FactionName.ChurchOfTheMachineGod),
    );
    expect(cotmgCard?.textContent).toContain("Unavailable this run");
    expect(cotmgCard?.textContent).not.toContain("rival joined");
  });

  test("U11A-3: FactionsRoot focus filter bar appears at >= 3 revealed factions, filters sections cleanly, hides rumors when active, and supports Reset filter", () => {
    const cybersec = Factions[FactionName.CyberSec];
    const slumSnakes = Factions[FactionName.SlumSnakes];
    const netburners = Factions[FactionName.Netburners];
    const daedalus = Factions[FactionName.Daedalus];

    // With only 2 revealed factions, filter bar stays hidden
    joinFaction(cybersec);
    joinFaction(slumSnakes);
    act(() => {
      ReactDOM.render(withTheme(React.createElement(FactionsRoot)), host);
    });
    expect(host.querySelector('[aria-label="Filter factions by focus"]')).toBeNull();

    // Add 3rd revealed faction (Netburners) + rumored Daedalus -> filter bar appears
    netburners.discovery = FactionDiscovery.known;
    Player.factionRumors.add(FactionName.Daedalus);
    daedalus.discovery = FactionDiscovery.rumored;

    // Own all CyberSec unique augs to test "Has unowned augs" filter
    for (const augName of getFactionAugmentationsFiltered(cybersec)) {
      if (augName !== AugmentationName.NeuroFluxGovernor) {
        Player.augmentations.push(new PlayerOwnedAugmentation(augName));
      }
    }

    act(() => {
      ReactDOM.render(withTheme(React.createElement(FactionsRoot)), host);
    });
    expect(host.querySelector('[aria-label="Filter factions by focus"]')).not.toBeNull();
    expect(host.querySelector(".factions-rumors")?.textContent).not.toBe("");

    // Click "Combat" -> keeps Slum Snakes, hides Netburners, hides unrevealed Rumors
    const combatBtn = findButtonByText(host, "Combat");
    expect(combatBtn).toBeDefined();
    act(() => {
      combatBtn?.click();
    });
    expect(combatBtn?.getAttribute("aria-pressed")).toBe("true");
    expect(host.textContent).toContain("Slum Snakes");
    expect(host.textContent).not.toContain("Netburners");
    expect(host.querySelector(".factions-rumors")?.textContent).toBe("");

    // Click "Has unowned augs" -> excludes CyberSec (all unique augs owned), keeps Slum Snakes & Netburners
    const unownedBtn = findButtonByText(host, "Has unowned augs");
    act(() => {
      unownedBtn?.click();
    });
    expect(host.textContent).not.toContain("CyberSec");
    expect(host.textContent).toContain("Slum Snakes");
    expect(host.textContent).toContain("Netburners");

    // Click "Hacking" (CyberSec has 0 unowned augs, Slum Snakes is Combat/Charisma/Crime, Netburners is Hacknet -> 0 matches)
    const hackingBtn = findButtonByText(host, "Hacking");
    act(() => {
      hackingBtn?.click();
    });
    expect(host.textContent).toContain("No factions match this filter.");
    const resetBtn = findButtonByText(host, "Reset filter");
    expect(resetBtn).toBeDefined();
    act(() => {
      resetBtn?.click();
    });
    expect(host.textContent).toContain("CyberSec");
    expect(host.textContent).toContain("Netburners");
  });

  test("U11A-4: FactionInvitationManager shows focus tags, exclusive count, rep range, no-rival reassurance, and spoiler-safe rival metadata", () => {
    const cybersec = Factions[FactionName.CyberSec];
    const sector12 = Factions[FactionName.Sector12];
    const chongqing = Factions[FactionName.Chongqing];
    const volhaven = Factions[FactionName.Volhaven];

    chongqing.discovery = FactionDiscovery.known;
    volhaven.discovery = FactionDiscovery.unknown;

    act(() => {
      ReactDOM.render(withTheme(React.createElement(FactionInvitationManager, { hidden: false })), host);
    });

    // 1. Non-rival invite (CyberSec) shows safe-to-join reassurance, focus tags, and rep range
    act(() => {
      inviteToFaction(cybersec);
    });
    const csecModalText = document.body.querySelector(".MuiModal-root")?.textContent ?? "";
    expect(csecModalText).toContain("Focus: Hacking");
    expect(csecModalText).toContain("Rep range:");
    expect(csecModalText).toContain("No rival lockouts — safe to join anytime.");

    // Advance to Sector-12 rival invite
    act(() => {
      inviteToFaction(sector12);
    });
    const laterBtn = findButtonByText(document.body, "Decide later");
    act(() => {
      laterBtn?.click();
    });

    const s12ModalText = document.body.querySelector(".MuiModal-root")?.textContent ?? "";
    const expectedS12Augs = getFactionAugmentationsFiltered(sector12).filter(
      (a) => a !== AugmentationName.NeuroFluxGovernor,
    ).length;
    const expectedChongqingAugs = getFactionAugmentationsFiltered(chongqing).filter(
      (a) => a !== AugmentationName.NeuroFluxGovernor,
    ).length;
    expect(s12ModalText).toContain(`Unowned Augmentations: ${expectedS12Augs}`);
    expect(s12ModalText).toContain("exclusive)");
    expect(s12ModalText).toContain("Focus:");
    expect(s12ModalText).toContain(`Chongqing (${expectedChongqingAugs} unowned augs)`);
    expect(s12ModalText).toContain("Volhaven");
    expect(s12ModalText).not.toMatch(/Volhaven\s*\(/);
  });

  test("U11A-5: TravelAgencyRoot City Faction Status stays spoiler-free for unexplored cities and shows live Joined/Invited/Locked/Available details for revealed cities", () => {
    // 1. Fresh BN1: all 6 city factions unknown -> ZERO spoilers (no focus tags, no aug counts, no money thresholds)
    act(() => {
      ReactDOM.render(withTheme(React.createElement(TravelAgencyRoot)), host);
    });
    const freshText = host.textContent ?? "";
    expect(freshText).toContain("City Faction Status (This Run)");
    expect(freshText).toContain("Available (unexplored)");
    expect(freshText).not.toContain("Focus:");
    expect(freshText).not.toContain("unowned aug");
    expect(freshText).not.toContain("$15m");
    expect(freshText).not.toContain("$40m");
    expect(freshText).not.toContain("$50m");

    // 2. Revealed unjoined non-banned city (Ishima from Sector-12 at $1k) shows aug count, focus, AND ALL unmet reqs (location + cash)
    const ishima = Factions[FactionName.Ishima];
    ishima.discovery = FactionDiscovery.known;
    act(() => {
      ReactDOM.render(withTheme(React.createElement(TravelAgencyRoot)), host);
    });
    expect(host.textContent).toContain("Ishima");
    expect(host.textContent).toContain("Available ·");
    expect(host.textContent).toContain("Focus:");
    expect(host.textContent).toContain("Needs:");
    expect(host.textContent).toContain("Located in Ishima");
    expect(host.textContent).toContain("$30.000m");

    // 3. Join Sector-12 and invite Aevum -> Sector-12 Joined, Aevum Invited, rival Volhaven Locked out this run
    joinFaction(Factions[FactionName.Sector12]);
    inviteToFaction(Factions[FactionName.Aevum]);
    act(() => {
      ReactDOM.render(withTheme(React.createElement(TravelAgencyRoot)), host);
    });
    const midGameText = host.textContent ?? "";
    expect(midGameText).toContain("Joined ·");
    expect(midGameText).toContain("Invited ·");
    expect(midGameText).toContain("Locked out this run");
  });
});
