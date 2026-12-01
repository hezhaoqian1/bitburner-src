import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { AugmentationName, CompletedProgramName, FactionName } from "@enums";
import { Player } from "@player";
import { applyAugmentation, installAugmentations } from "../../src/Augmentation/AugmentationHelpers";
import { PlayerOwnedAugmentation } from "../../src/Augmentation/PlayerOwnedAugmentation";
import { BitNodeMultipliers, replaceCurrentNodeMults } from "../../src/BitNode/BitNodeMultipliers";
import { CONSTANTS } from "../../src/Constants";
import { inviteToFaction, joinFaction } from "../../src/Faction/FactionHelpers";
import { Factions, getFactionsSave, loadFactions } from "../../src/Faction/Factions";
import { addRepToFavor, favorToRep, MaxFavor, repToFavor } from "../../src/Faction/formulas/favor";
import { AugmentationsPage } from "../../src/Faction/ui/AugmentationsPage";
import { FactionInvitationEvents } from "../../src/Faction/ui/FactionInvitationManager";
import { prestigeAugmentation } from "../../src/Prestige";
import { PurchaseAugmentationsOrderSetting } from "../../src/Settings/SettingEnums";
import { Settings } from "../../src/Settings/Settings";
import { TTheme } from "../../src/Themes/ui/Theme";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { formatBigNumber } from "../../src/ui/formatNumber";
import { fixDoImportIssue, getNS, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function withTheme(node: React.ReactElement): React.ReactElement {
  return React.createElement(TTheme, null, node);
}

function setInputValue(input: HTMLInputElement, value: string): void {
  const descriptor = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value");
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("Wave Q12-B — Banned Faction Guards, Favor/Rep NaN Safety, and AugmentationsPage Sorting/SoA Mults", () => {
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
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    replaceCurrentNodeMults(new BitNodeMultipliers());
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  describe("Q12-CF-1: Banned faction join bypass & banned invite leaks", () => {
    test("Q12-CF-1a: inviteToFaction, joinFaction, and ns.singularity.joinFaction block banned factions and clear enemy invites", () => {
      Player.sourceFiles.set(5, 1);
      const ns = getNS();
      const emitSpy = jest.spyOn(FactionInvitationEvents, "emit");

      const sector12 = Factions[FactionName.Sector12];
      const volhaven = Factions[FactionName.Volhaven];

      // Invite both mutual enemies, then join Sector-12
      inviteToFaction(sector12);
      inviteToFaction(volhaven);
      expect(volhaven.alreadyInvited).toBe(true);
      expect(Player.factionInvitations).toContain(FactionName.Volhaven);

      joinFaction(sector12);
      expect(sector12.isMember).toBe(true);
      expect(volhaven.isBanned).toBe(true);
      expect(volhaven.alreadyInvited).toBe(false);
      expect(Player.factionInvitations).not.toContain(FactionName.Volhaven);

      // Re-inviting a banned faction must be a complete no-op (no alreadyInvited flip, no event)
      emitSpy.mockClear();
      inviteToFaction(volhaven);
      expect(volhaven.alreadyInvited).toBe(false);
      expect(Player.factionInvitations).not.toContain(FactionName.Volhaven);
      expect(emitSpy).not.toHaveBeenCalled();

      // Direct joinFaction on a banned faction must be blocked
      joinFaction(volhaven);
      expect(volhaven.isMember).toBe(false);
      expect(Player.factions).not.toContain(FactionName.Volhaven);

      // Even if a banned faction leaked into factionInvitations, ns.singularity.joinFaction must reject it with 0 Int XP
      Player.factionInvitations.push(FactionName.Volhaven);
      const intExpBefore = Player.exp.intelligence;
      expect(ns.singularity.joinFaction(FactionName.Volhaven)).toBe(false);
      expect(volhaven.isMember).toBe(false);
      expect(Player.factions).not.toContain(FactionName.Volhaven);
      expect(Player.exp.intelligence).toBe(intExpBefore);
    });

    test("Q12-CF-1b: CotMG ban clears stale invites across queue/apply/prestige/loadFactions without breaking StaneksGift1 reinstall", () => {
      const cotmg = Factions[FactionName.ChurchOfTheMachineGod];

      // 1. queueAugmentation bans CotMG and removes any stale CotMG invitation
      Player.factionInvitations.push(FactionName.ChurchOfTheMachineGod);
      cotmg.alreadyInvited = true;
      Player.queueAugmentation(AugmentationName.BitWire);
      expect(cotmg.isBanned).toBe(true);
      expect(cotmg.alreadyInvited).toBe(false);
      expect(Player.factionInvitations).not.toContain(FactionName.ChurchOfTheMachineGod);

      // 2. applyAugmentation bans CotMG and removes any stale CotMG invitation
      setupBasicTestingEnvironment();
      Player.factionInvitations.push(FactionName.ChurchOfTheMachineGod);
      Factions[FactionName.ChurchOfTheMachineGod].alreadyInvited = true;
      applyAugmentation(new PlayerOwnedAugmentation(AugmentationName.BitWire));
      expect(Factions[FactionName.ChurchOfTheMachineGod].isBanned).toBe(true);
      expect(Factions[FactionName.ChurchOfTheMachineGod].alreadyInvited).toBe(false);
      expect(Player.factionInvitations).not.toContain(FactionName.ChurchOfTheMachineGod);

      // 3. prestigeAugmentation with non-NFG aug (no StaneksGift1) bans CotMG and strips kept CotMG invite
      setupBasicTestingEnvironment();
      Player.augmentations.push(new PlayerOwnedAugmentation(AugmentationName.BitWire));
      Player.factionInvitations.push(FactionName.ChurchOfTheMachineGod);
      Factions[FactionName.ChurchOfTheMachineGod].alreadyInvited = true;
      prestigeAugmentation();
      expect(Factions[FactionName.ChurchOfTheMachineGod].isBanned).toBe(true);
      expect(Factions[FactionName.ChurchOfTheMachineGod].alreadyInvited).toBe(false);
      expect(Player.factionInvitations).not.toContain(FactionName.ChurchOfTheMachineGod);

      // 4. Installing augs when player ALREADY owns StaneksGift1 must NOT falsely ban CotMG and MUST rejoin CotMG
      setupBasicTestingEnvironment();
      Player.sourceFiles.set(13, 1);
      const ns = getNS();
      expect(ns.stanek.acceptGift()).toBe(true);
      expect(Factions[FactionName.ChurchOfTheMachineGod].isMember).toBe(true);
      Player.queueAugmentation(AugmentationName.BitWire);
      expect(installAugmentations()).toBe(true);
      expect(Factions[FactionName.ChurchOfTheMachineGod].isBanned).toBe(false);
      expect(Factions[FactionName.ChurchOfTheMachineGod].isMember).toBe(true);
      expect(Player.factions).toContain(FactionName.ChurchOfTheMachineGod);

      // 5. loadFactions restores CotMG ban & drops joined/banned invites BEFORE setting alreadyInvited
      setupBasicTestingEnvironment();
      joinFaction(Factions[FactionName.Sector12]);
      Player.augmentations.push(new PlayerOwnedAugmentation(AugmentationName.BitWire));
      // Inject stale invitations: enemy (Volhaven), already-member (Sector-12), banned CotMG, and valid CyberSec
      Player.factionInvitations = [
        FactionName.Volhaven,
        FactionName.Sector12,
        FactionName.ChurchOfTheMachineGod,
        FactionName.CyberSec,
      ];
      loadFactions(JSON.stringify(getFactionsSave()), Player);

      expect(Factions[FactionName.Volhaven].isBanned).toBe(true);
      expect(Factions[FactionName.Volhaven].alreadyInvited).toBe(false);
      expect(Factions[FactionName.ChurchOfTheMachineGod].isBanned).toBe(true);
      expect(Factions[FactionName.ChurchOfTheMachineGod].alreadyInvited).toBe(false);
      expect(Factions[FactionName.CyberSec].alreadyInvited).toBe(true);
      expect(Player.factionInvitations).toStrictEqual([FactionName.CyberSec]);

      // 6. loadFactions does NOT ban CotMG when only NeuroFluxGovernor is owned/queued
      setupBasicTestingEnvironment();
      Player.augmentations.push(new PlayerOwnedAugmentation(AugmentationName.NeuroFluxGovernor));
      loadFactions(JSON.stringify(getFactionsSave()), Player);
      expect(Factions[FactionName.ChurchOfTheMachineGod].isBanned).toBe(false);
    });
  });

  describe("Q12-CF-2: favorToRep / repToFavor / addRepToFavor NaN and negative-domain safety", () => {
    test("favor/rep formulas return 0 on NaN and negative inputs without throwing clampNumber NaN error", () => {
      Player.getHomeComputer().pushProgram(CompletedProgramName.formulas);
      const ns = getNS();

      // Direct formula calls with NaN & negative inputs must not throw
      expect(() => favorToRep(Number.NaN)).not.toThrow();
      expect(favorToRep(Number.NaN)).toBe(0);
      expect(favorToRep(-50)).toBe(0);
      expect(favorToRep(-Infinity)).toBe(0);
      expect(favorToRep(0)).toBe(0);

      expect(() => repToFavor(Number.NaN)).not.toThrow();
      expect(repToFavor(Number.NaN)).toBe(0);
      expect(() => repToFavor(-30000)).not.toThrow();
      expect(repToFavor(-30000)).toBe(0);
      expect(repToFavor(-25000)).toBe(0);
      expect(repToFavor(-Infinity)).toBe(0);
      expect(repToFavor(0)).toBe(0);

      // addRepToFavor handles NaN and large negative rep safely
      expect(() => addRepToFavor(Number.NaN, 1000)).not.toThrow();
      expect(addRepToFavor(Number.NaN, 1000)).toBe(repToFavor(1000));
      expect(() => addRepToFavor(50, Number.NaN)).not.toThrow();
      expect(addRepToFavor(50, Number.NaN)).toBeCloseTo(50, 10);
      expect(() => addRepToFavor(0, -30000)).not.toThrow();
      expect(addRepToFavor(0, -30000)).toBe(0);
      expect(addRepToFavor(Number.NaN, Number.NaN)).toBe(0);

      // Netscript Formulas API with negative values must not throw uncaught clampNumber NaN
      expect(() => ns.formulas.reputation.calculateRepToFavor(-30000)).not.toThrow();
      expect(ns.formulas.reputation.calculateRepToFavor(-30000)).toBe(0);
      expect(ns.formulas.reputation.calculateFavorToRep(-50)).toBe(0);

      // Valid non-negative & Infinity values remain exact
      expect(favorToRep(Infinity)).toBe(Number.MAX_VALUE);
      expect(repToFavor(Infinity)).toBe(MaxFavor);
      const rep150 = favorToRep(150);
      expect(rep150).toBeGreaterThan(0);
      expect(repToFavor(rep150)).toBeCloseTo(150, 10);
    });
  });

  describe("Q12-CF-3: AugmentationsPage Sort by Purchasable handles free augmentations", () => {
    test("The Red Pill ($0) sorts into the purchasable section when reputation and prereqs are met", () => {
      const daedalus = Factions[FactionName.Daedalus];
      joinFaction(daedalus);
      daedalus.playerReputation = 3e6; // Exceeds The Red Pill's 2.5M rep requirement
      Player.money = 0; // Only free augmentations ($0) are purchasable
      Settings.PurchaseAugmentationsOrder = PurchaseAugmentationsOrderSetting.Purchasable;

      act(() => {
        ReactDOM.render(withTheme(React.createElement(AugmentationsPage, { faction: daedalus })), host);
      });

      const fullText = host.textContent ?? "";
      const trpIdx = fullText.indexOf(AugmentationName.TheRedPill);
      const nfgIdx = fullText.indexOf(AugmentationName.NeuroFluxGovernor);
      expect(trpIdx).toBeGreaterThan(-1);
      expect(nfgIdx).toBeGreaterThan(-1);
      // The Red Pill is purchasable ($0, rep met), whereas NeuroFlux Governor is unpurchasable ($750k > $0)
      expect(trpIdx).toBeLessThan(nfgIdx);

      // Even with plenty of money (multiple purchasable augs), $0 The Red Pill still sorts before paid augs
      act(() => {
        ReactDOM.unmountComponentAtNode(host);
      });
      Player.money = 1e15;
      act(() => {
        ReactDOM.render(withTheme(React.createElement(AugmentationsPage, { faction: daedalus })), host);
      });

      const richText = host.textContent ?? "";
      expect(richText.indexOf(AugmentationName.TheRedPill)).toBeLessThan(
        richText.indexOf(AugmentationName.NeuroFluxGovernor),
      );
    });
  });

  describe("Q12-CF-4: AugmentationsPage SoA multipliers stay invariant under search filtering", () => {
    test("Shadows of Anarchy Price & Reputation multipliers do not reset to x 1.000 when search filter excludes owned augs", () => {
      const soa = Factions[FactionName.ShadowsOfAnarchy];
      joinFaction(soa);
      Player.augmentations.push(
        new PlayerOwnedAugmentation(AugmentationName.BeautyOfAphrodite),
        new PlayerOwnedAugmentation(AugmentationName.ChaosOfDionysus),
      );

      const expectedPriceMult = `Price multiplier: x ${formatBigNumber(Math.pow(CONSTANTS.SoACostMult, 2))}`;
      const expectedRepMult = `Reputation multiplier: x ${formatBigNumber(Math.pow(CONSTANTS.SoARepMult, 2))}`;

      act(() => {
        ReactDOM.render(withTheme(React.createElement(AugmentationsPage, { faction: soa })), host);
      });

      expect(host.textContent).toContain(expectedPriceMult);
      expect(host.textContent).toContain(expectedRepMult);

      // Type a filter that excludes both owned augs (Beauty of Aphrodite & Chaos of Dionysus)
      const searchInput = host.querySelector<HTMLInputElement>('input[placeholder="Filter augmentations"]');
      if (!searchInput) {
        throw new Error("Expected augmentation filter input");
      }
      act(() => {
        setInputValue(searchInput, "Wisdom");
      });

      expect(host.textContent).toContain(expectedPriceMult);
      expect(host.textContent).toContain(expectedRepMult);
      expect(host.textContent).not.toContain("Price multiplier: x 1.000");
      expect(host.textContent).not.toContain("Reputation multiplier: x 1.000");
    });
  });
});
