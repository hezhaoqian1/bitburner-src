import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { AugmentationName, CityName, FactionDiscovery, FactionName } from "@enums";
import { Player } from "@player";
import * as AugmentationPlanning from "../../src/Augmentation/augmentationPlanning";
import { BitNodeMultipliers, replaceCurrentNodeMults } from "../../src/BitNode/BitNodeMultipliers";
import * as FactionGuidance from "../../src/Faction/factionGuidance";
import * as FactionHelpers from "../../src/Faction/FactionHelpers";
import { Factions } from "../../src/Faction/Factions";
import { AugmentationsPage } from "../../src/Faction/ui/AugmentationsPage";
import { FactionsRoot } from "../../src/Faction/ui/FactionsRoot";
import { GameCycleEvents } from "../../src/GameCycleEvents";
import { TTheme } from "../../src/Themes/ui/Theme";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function withTheme(node: React.ReactElement): React.ReactElement {
  return <TTheme>{node}</TTheme>;
}

describe("Q-Audit-2 Spot-Check Fixes: High-Frequency UI Memoization on FactionsRoot & AugmentationsPage/PurchasableAugmentations (Findings 5 & 6)", () => {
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
    replaceCurrentNodeMults(new BitNodeMultipliers());
    Player.factions = [];
    Player.factionInvitations = [];
    Player.factionRumors.clear();
    Player.augmentations = [];
    Player.queuedAugmentations = [];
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
    jest.clearAllTimers();
    jest.useRealTimers();
    for (const faction of Object.values(Factions)) {
      faction.prestigeSourceFile();
      faction.discovery = FactionDiscovery.unknown;
    }
    replaceCurrentNodeMults(new BitNodeMultipliers());
    jest.restoreAllMocks();
  });

  test("Finding 5a: FactionsRoot performs 0 redundant guidance/join-progress scans across steady-state and rep-ticking 5Hz cycles", () => {
    FactionHelpers.joinFaction(Factions[FactionName.CyberSec]);
    FactionHelpers.joinFaction(Factions[FactionName.Sector12]);
    Factions[FactionName.Sector12].playerReputation = 1000;
    FactionHelpers.inviteToFaction(Factions[FactionName.TianDiHui]);
    Factions[FactionName.NiteSec].setFavor(50);
    for (const facName of [
      FactionName.TheBlackHand,
      FactionName.BitRunners,
      FactionName.Aevum,
      FactionName.Chongqing,
      FactionName.NewTokyo,
      FactionName.Ishima,
    ]) {
      Factions[facName].discovery = FactionDiscovery.known;
    }

    const filteredAugsSpy = jest.spyOn(FactionHelpers, "getFactionAugmentationsFiltered");
    const guidanceSpy = jest.spyOn(FactionGuidance, "getFactionAugmentationGuidance");
    const joinProgressSpy = jest.spyOn(FactionGuidance, "getFactionJoinProgress");

    act(() => {
      ReactDOM.render(withTheme(<FactionsRoot />), host);
    });
    expect(host.textContent).toContain("Sector-12");
    expect(host.textContent).toContain("1.000k rep");
    expect(filteredAugsSpy.mock.calls.length).toBeGreaterThan(0);
    expect(guidanceSpy.mock.calls.length).toBeGreaterThan(0);
    expect(joinProgressSpy.mock.calls.length).toBeGreaterThan(0);

    // Steady-state 5Hz ticks must execute 0 redundant guidance/join scans
    filteredAugsSpy.mockClear();
    guidanceSpy.mockClear();
    joinProgressSpy.mockClear();

    for (let i = 0; i < 10; ++i) {
      act(() => {
        GameCycleEvents.emit();
      });
    }
    expect(filteredAugsSpy).toHaveBeenCalledTimes(0);
    expect(guidanceSpy).toHaveBeenCalledTimes(0);
    expect(joinProgressSpy).toHaveBeenCalledTimes(0);

    // Live faction reputation ticking must update displayed rep immediately while keeping guidance & join progress cached
    for (let step = 1; step <= 5; ++step) {
      Factions[FactionName.Sector12].playerReputation = 1000 + step * 800;
      act(() => {
        GameCycleEvents.emit();
      });
    }
    expect(host.textContent).toContain("5.000k rep");
    expect(filteredAugsSpy).toHaveBeenCalledTimes(0);
    expect(guidanceSpy).toHaveBeenCalledTimes(0);
    expect(joinProgressSpy).toHaveBeenCalledTimes(0);
  });

  test("Finding 5b: FactionsRoot updates immediately when player money, queued augs, or newly revealed factions change", () => {
    FactionHelpers.joinFaction(Factions[FactionName.CyberSec]);
    Factions[FactionName.Sector12].discovery = FactionDiscovery.known;
    Player.city = CityName.Sector12;
    Player.money = 0;

    const filteredAugsSpy = jest.spyOn(FactionHelpers, "getFactionAugmentationsFiltered");

    act(() => {
      ReactDOM.render(withTheme(<FactionsRoot />), host);
    });

    const initialCyberSecUniqueCount = FactionHelpers.getFactionAugmentationsFiltered(
      Factions[FactionName.CyberSec],
    ).filter((aug) => aug !== AugmentationName.NeuroFluxGovernor && aug !== AugmentationName.TheThread).length;
    expect(host.textContent).toContain(`${initialCyberSecUniqueCount} Augmentations left`);
    expect(host.textContent).not.toContain("Join requirements met — invitation pending!");

    filteredAugsSpy.mockClear();

    // 1. Player money crosses Sector-12 $15m requirement -> join progress updates immediately without rescanning aug guidance
    Player.money = 20_000_000;
    act(() => {
      GameCycleEvents.emit();
    });
    expect(host.textContent).toContain("Join requirements met — invitation pending!");
    expect(filteredAugsSpy).toHaveBeenCalledTimes(0);

    // 2. Queuing a CyberSec augmentation immediately decrements CyberSec's unowned augmentation count
    Player.queueAugmentation(AugmentationName.BitWire);
    act(() => {
      GameCycleEvents.emit();
    });
    const remainingCount = initialCyberSecUniqueCount - 1;
    expect(host.textContent).toContain(`${remainingCount} Augmentation${remainingCount === 1 ? "" : "s"} left`);

    // 3. Newly revealed faction appears immediately with augmentation guidance
    Factions[FactionName.Daedalus].discovery = FactionDiscovery.known;
    act(() => {
      GameCycleEvents.emit();
    });
    expect(host.textContent).toContain(FactionName.Daedalus);
  });

  test("Finding 5c: FactionsRoot invalidates joinProgressByFaction immediately when DaedalusAugsRequirement, Player.factions, or Player.factionInvitations change", () => {
    // 1. Daedalus join checklist reacts immediately to currentNodeMults.DaedalusAugsRequirement
    Factions[FactionName.Daedalus].discovery = FactionDiscovery.known;
    Player.money = 100e9;
    Player.skills.hacking = 2500;
    const defaultMults = new BitNodeMultipliers();
    defaultMults.DaedalusAugsRequirement = 30;
    replaceCurrentNodeMults(defaultMults);

    const joinProgressSpy = jest.spyOn(FactionGuidance, "getFactionJoinProgress");

    act(() => {
      ReactDOM.render(withTheme(<FactionsRoot />), host);
    });
    expect(host.textContent).toContain(FactionName.Daedalus);
    expect(host.textContent).not.toContain("Join requirements met — invitation pending!");

    joinProgressSpy.mockClear();
    const relaxedMults = new BitNodeMultipliers();
    relaxedMults.DaedalusAugsRequirement = 0;
    replaceCurrentNodeMults(relaxedMults);
    act(() => {
      GameCycleEvents.emit();
    });
    expect(joinProgressSpy).toHaveBeenCalled();
    expect(host.textContent).toContain("Join requirements met — invitation pending!");

    // Reset Daedalus out of the DOM and verify ShadowsOfAnarchy reacts to Player.factionInvitations
    Factions[FactionName.Daedalus].discovery = FactionDiscovery.unknown;
    Factions[FactionName.ShadowsOfAnarchy].discovery = FactionDiscovery.known;
    act(() => {
      GameCycleEvents.emit();
    });
    expect(host.textContent).toContain(FactionName.ShadowsOfAnarchy);
    expect(host.textContent).not.toContain("Join requirements met — invitation pending!");

    joinProgressSpy.mockClear();
    Player.factionInvitations.push(FactionName.ShadowsOfAnarchy);
    act(() => {
      GameCycleEvents.emit();
    });
    expect(joinProgressSpy).toHaveBeenCalled();
    expect(host.textContent).toContain("Join requirements met — invitation pending!");

    // Reset ShadowsOfAnarchy and verify ChurchOfTheMachineGod reacts to Player.factions
    Factions[FactionName.ShadowsOfAnarchy].discovery = FactionDiscovery.unknown;
    Player.factionInvitations = [];
    Player.sourceFiles.set(13, 1);
    Factions[FactionName.ChurchOfTheMachineGod].discovery = FactionDiscovery.known;
    act(() => {
      GameCycleEvents.emit();
    });
    expect(host.textContent).toContain(FactionName.ChurchOfTheMachineGod);
    expect(host.textContent).not.toContain("Join requirements met — invitation pending!");

    joinProgressSpy.mockClear();
    Player.factions.push(FactionName.ChurchOfTheMachineGod);
    act(() => {
      GameCycleEvents.emit();
    });
    expect(joinProgressSpy).toHaveBeenCalled();
    expect(host.textContent).toContain("Join requirements met — invitation pending!");
  });

  test("Finding 6a: AugmentationsPage & PurchasableAugmentations use a single inverted index and perform 0 redundant planner/faction scans on steady-state 400ms ticks", () => {
    jest.useFakeTimers();

    const knownFactionNames: FactionName[] = [
      FactionName.CyberSec,
      FactionName.NiteSec,
      FactionName.TheBlackHand,
      FactionName.BitRunners,
      FactionName.Sector12,
      FactionName.Aevum,
      FactionName.Volhaven,
      FactionName.TianDiHui,
      FactionName.Netburners,
      FactionName.SlumSnakes,
      FactionName.Tetrads,
      FactionName.TheSyndicate,
      FactionName.TheDarkArmy,
      FactionName.Daedalus,
      FactionName.Illuminati,
    ];
    for (const facName of knownFactionNames) {
      Factions[facName].discovery = FactionDiscovery.known;
    }
    FactionHelpers.joinFaction(Factions[FactionName.BitRunners]);
    Factions[FactionName.BitRunners].playerReputation = 1000;
    Player.money = 1_000_000;

    const batchPlanSpy = jest.spyOn(AugmentationPlanning, "computeOptimalAugBatchPlan");
    const knownOfferingSpy = jest.spyOn(AugmentationPlanning, "getKnownFactionsOfferingAug");
    const filteredAugsSpy = jest.spyOn(FactionHelpers, "getFactionAugmentationsFiltered");
    const blockersSpy = jest.spyOn(AugmentationPlanning, "getAugmentationBlockers");

    act(() => {
      ReactDOM.render(withTheme(<AugmentationsPage faction={Factions[FactionName.BitRunners]} />), host);
    });

    // Initial mount builds the inverted map once (at most 1 scan per known faction + 1 for factionAugs)
    expect(batchPlanSpy).toHaveBeenCalledTimes(1);
    expect(knownOfferingSpy).toHaveBeenCalledTimes(0);
    expect(filteredAugsSpy.mock.calls.length).toBeLessThanOrEqual(knownFactionNames.length + 1);

    // Steady-state 400ms ticks must execute 0 redundant planner/blocker/faction scans
    batchPlanSpy.mockClear();
    knownOfferingSpy.mockClear();
    filteredAugsSpy.mockClear();
    blockersSpy.mockClear();

    for (let i = 0; i < 10; ++i) {
      act(() => {
        jest.advanceTimersByTime(400);
      });
    }

    expect(batchPlanSpy).toHaveBeenCalledTimes(0);
    expect(knownOfferingSpy).toHaveBeenCalledTimes(0);
    expect(filteredAugsSpy).toHaveBeenCalledTimes(0);
    expect(blockersSpy).toHaveBeenCalledTimes(0);
  });

  test("Finding 6b: AugmentationsPage updates immediately on money, rep, queued aug, and known-faction changes while preserving backwards-compatible getAugmentationBlockers", () => {
    jest.useFakeTimers();

    FactionHelpers.joinFaction(Factions[FactionName.NiteSec]);
    Factions[FactionName.CyberSec].discovery = FactionDiscovery.known;
    Factions[FactionName.NiteSec].playerReputation = 15_000;
    Player.money = 1_000_000;

    const batchPlanSpy = jest.spyOn(AugmentationPlanning, "computeOptimalAugBatchPlan");
    const knownOfferingSpy = jest.spyOn(AugmentationPlanning, "getKnownFactionsOfferingAug");
    const filteredAugsSpy = jest.spyOn(FactionHelpers, "getFactionAugmentationsFiltered");

    act(() => {
      ReactDOM.render(withTheme(<AugmentationsPage faction={Factions[FactionName.NiteSec]} />), host);
    });

    const initialText = host.textContent ?? "";
    expect(initialText).toContain("Batch plan (");
    expect(initialText).toContain("Need ");
    const initialCountMatch = initialText.match(/Batch plan \((\d+) unlocked unique augs/);
    expect(initialCountMatch).not.toBeNull();
    const initialUnlockedCount = Number(initialCountMatch?.[1] ?? 0);
    expect(initialUnlockedCount).toBeGreaterThanOrEqual(2);

    batchPlanSpy.mockClear();
    knownOfferingSpy.mockClear();
    filteredAugsSpy.mockClear();

    // 1. Player money increases -> batch plan recomputes once, updates to "Can afford all!", 0 faction rescans
    Player.money = 1e15;
    act(() => {
      jest.advanceTimersByTime(400);
    });
    expect(batchPlanSpy).toHaveBeenCalledTimes(1);
    expect(host.textContent).toContain("Can afford all!");
    expect(knownOfferingSpy).toHaveBeenCalledTimes(0);
    expect(filteredAugsSpy).toHaveBeenCalledTimes(0);

    batchPlanSpy.mockClear();

    // 2. Faction reputation increases -> batch plan recomputes once with more unlocked augs, 0 faction rescans
    Factions[FactionName.NiteSec].playerReputation = 100_000;
    act(() => {
      jest.advanceTimersByTime(400);
    });
    expect(batchPlanSpy).toHaveBeenCalledTimes(1);
    const higherCountMatch = (host.textContent ?? "").match(/Batch plan \((\d+) unlocked unique augs/);
    expect(higherCountMatch).not.toBeNull();
    expect(Number(higherCountMatch?.[1] ?? 0)).toBeGreaterThan(initialUnlockedCount);
    expect(knownOfferingSpy).toHaveBeenCalledTimes(0);
    expect(filteredAugsSpy).toHaveBeenCalledTimes(0);

    batchPlanSpy.mockClear();

    // 3. Queuing CranialSignalProcessorsG1 immediately recomputes batch plan and updates button label to "Queued"
    Player.queueAugmentation(AugmentationName.CranialSignalProcessorsG1);
    act(() => {
      jest.advanceTimersByTime(400);
    });
    expect(batchPlanSpy).toHaveBeenCalledTimes(1);
    expect(host.textContent).toContain("Queued");
    expect(knownOfferingSpy).toHaveBeenCalledTimes(0);
    expect(filteredAugsSpy).toHaveBeenCalledTimes(0);

    // 4. Newly known faction triggers a single inverted-index rebuild (never per-card getKnownFactionsOfferingAug)
    Factions[FactionName.TheBlackHand].discovery = FactionDiscovery.known;
    act(() => {
      jest.advanceTimersByTime(400);
    });
    expect(filteredAugsSpy.mock.calls.length).toBeGreaterThan(0);
    expect(filteredAugsSpy.mock.calls.length).toBeLessThanOrEqual(Object.keys(Factions).length);
    expect(knownOfferingSpy).toHaveBeenCalledTimes(0);

    // 5. Backwards-compatible 4-arg getAugmentationBlockers call (without precomputed map) still resolves knownFactions
    const blockers = AugmentationPlanning.getAugmentationBlockers(
      AugmentationName.CranialSignalProcessorsG3,
      Factions[FactionName.BitRunners],
      Player,
      false,
    );
    const missingG2 = blockers.missingPrereqs.find((p) => p.name === AugmentationName.CranialSignalProcessorsG2);
    expect(missingG2).toBeDefined();
    expect(missingG2?.knownFactions).toContain(FactionName.NiteSec);
    expect(missingG2?.knownFactions).toContain(FactionName.CyberSec);
  });
});
