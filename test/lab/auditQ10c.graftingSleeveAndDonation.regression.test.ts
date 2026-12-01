import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { AugmentationName, CityName, FactionName } from "@enums";
import { Player } from "@player";
import { Augmentations } from "../../src/Augmentation/Augmentations";
import { getAugCost } from "../../src/Augmentation/AugmentationHelpers";
import { PlayerOwnedAugmentation } from "../../src/Augmentation/PlayerOwnedAugmentation";
import { currentNodeMults } from "../../src/BitNode/BitNodeMultipliers";
import { joinFaction } from "../../src/Faction/FactionHelpers";
import { Factions } from "../../src/Faction/Factions";
import {
  canDonate,
  donate,
  donationForRep,
  favorNeededToDonate,
  repFromDonation,
} from "../../src/Faction/formulas/donation";
import { GraftingRoot } from "../../src/PersonObjects/Grafting/ui/GraftingRoot";
import { recalculateNumberOfOwnedSleeves } from "../../src/PersonObjects/Sleeve/SleeveCovenantPurchases";
import { TTheme } from "../../src/Themes/ui/Theme";
import { GraftingWork, isGraftingWork } from "../../src/Work/GraftingWork";
import { fixDoImportIssue, getNS, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function withTheme(node: React.ReactElement): React.ReactElement {
  return React.createElement(TTheme, null, node);
}

describe("Wave Q10-C — Grafting, Sleeves & Faction Donations (Q10-7, Q10-8, Q10-9)", () => {
  let host: HTMLDivElement;
  let origAugRepCost: number;
  let origFactionWorkRepGain: number;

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
    origAugRepCost = currentNodeMults.AugmentationRepCost;
    origFactionWorkRepGain = currentNodeMults.FactionWorkRepGain;
    Player.sourceFiles.clear();
    Player.bitNodeOptions.sourceFileOverrides.clear();
    Player.augmentations = [];
    Player.queuedAugmentations = [];
    Player.currentWork = null;
    Player.entropy = 0;
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    currentNodeMults.AugmentationRepCost = origAugRepCost;
    currentNodeMults.FactionWorkRepGain = origFactionWorkRepGain;
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    jest.restoreAllMocks();
  });

  describe("Q10-7: Grafting duplicate-charge guard, Congruity warning parity & already-installed finish guard", () => {
    test("graftAugmentation and GraftingRoot block duplicate grafting without charging or wiping progress", () => {
      Player.bitNodeN = 10;
      Player.sourceFiles.set(10, 1);
      Player.city = CityName.NewTokyo;
      Player.money = 1e15;
      const ns = getNS();

      expect(ns.grafting.graftAugmentation(AugmentationName.BitWire, false)).toBe(true);
      expect(isGraftingWork(Player.currentWork)).toBe(true);
      if (!isGraftingWork(Player.currentWork)) {
        throw new Error("Expected active GraftingWork after graftAugmentation");
      }

      const moneyAfterFirst = Player.money;
      Player.currentWork.unitCompleted = 12_345;

      // Second call for the same aug must return false, charge $0, and keep existing progress
      expect(ns.grafting.graftAugmentation(AugmentationName.BitWire, false)).toBe(false);
      expect(Player.money).toBe(moneyAfterFirst);
      expect(isGraftingWork(Player.currentWork)).toBe(true);
      expect(Player.currentWork.unitCompleted).toBe(12_345);

      // GraftingRoot UI also disables the Graft button when the selected aug is already being grafted
      act(() => {
        ReactDOM.render(withTheme(React.createElement(GraftingRoot)), host);
      });
      const bitWireItem = Array.from(host.querySelectorAll<HTMLElement>('[role="button"]')).find(
        (el) => el.textContent?.trim() === AugmentationName.BitWire,
      );
      expect(bitWireItem).toBeDefined();
      act(() => {
        bitWireItem?.click();
      });
      const graftBtn = Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find((b) =>
        b.textContent?.includes("Graft Augmentation"),
      );
      expect(graftBtn).toBeDefined();
      expect(graftBtn?.disabled).toBe(true);
    });

    test("GraftingRoot shows Entropy warning when CongruityImplant is only queued, and hides it when installed", () => {
      Player.bitNodeN = 10;
      Player.sourceFiles.set(10, 1);
      Player.city = CityName.NewTokyo;
      Player.money = 1e15;

      // 1. CongruityImplant only QUEUED -> Entropy warning MUST appear
      Player.queuedAugmentations = [new PlayerOwnedAugmentation(AugmentationName.CongruityImplant)];
      Player.augmentations = [];

      act(() => {
        ReactDOM.render(withTheme(React.createElement(GraftingRoot)), host);
      });
      const bitWireQueued = Array.from(host.querySelectorAll<HTMLElement>('[role="button"]')).find(
        (el) => el.textContent?.trim() === AugmentationName.BitWire,
      );
      act(() => {
        bitWireQueued?.click();
      });
      const graftBtnQueued = Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find((b) =>
        b.textContent?.includes("Graft Augmentation"),
      );
      expect(graftBtnQueued).toBeDefined();
      expect(graftBtnQueued?.disabled).toBe(false);
      act(() => {
        graftBtnQueued?.click();
      });
      expect(document.body.textContent).toContain("increase the potency of the Entropy virus");

      // Unmount before re-testing installed state
      act(() => {
        ReactDOM.unmountComponentAtNode(host);
      });

      // 2. CongruityImplant INSTALLED -> Entropy warning MUST be hidden
      Player.queuedAugmentations = [];
      Player.augmentations = [new PlayerOwnedAugmentation(AugmentationName.CongruityImplant)];

      act(() => {
        ReactDOM.render(withTheme(React.createElement(GraftingRoot)), host);
      });
      const bitWireInstalled = Array.from(host.querySelectorAll<HTMLElement>('[role="button"]')).find(
        (el) => el.textContent?.trim() === AugmentationName.BitWire,
      );
      act(() => {
        bitWireInstalled?.click();
      });
      const graftBtnInstalled = Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find((b) =>
        b.textContent?.includes("Graft Augmentation"),
      );
      expect(graftBtnInstalled).toBeDefined();
      expect(graftBtnInstalled?.disabled).toBe(false);
      act(() => {
        graftBtnInstalled?.click();
      });
      expect(document.body.textContent).not.toContain("increase the potency of the Entropy virus");
    });

    test("GraftingWork.finish(false) on an already-installed aug finishes cleanly without throwing", () => {
      Player.money = 1e15;
      Player.entropy = 0;
      Player.augmentations = [new PlayerOwnedAugmentation(AugmentationName.BitWire)];

      const work = new GraftingWork({
        augmentation: AugmentationName.BitWire,
        singularity: true,
      });
      Player.currentWork = work;

      expect(() => Player.finishWork(false)).not.toThrow();
      expect(Player.currentWork).toBeNull();
      expect(Player.augmentations.filter((a) => a.name === AugmentationName.BitWire)).toHaveLength(1);
      expect(Player.entropy).toBe(0);
    });
  });

  describe("Q10-8: Sleeve findPurchasableAugs() uses >= for exact-rep and 0-rep augmentations", () => {
    test("allows Sleeve augmentation purchase at exact required rep and at 0 rep for 0-rep augs", () => {
      Player.bitNodeN = 10;
      Player.sourceFiles.set(10, 1);
      Player.sleevesFromCovenant = 0;
      recalculateNumberOfOwnedSleeves();

      const sleeve = Player.sleeves[0];
      sleeve.shock = 0;
      sleeve.augmentations = [];
      Player.money = 1e15;

      const cybersec = Factions[FactionName.CyberSec];
      joinFaction(cybersec);
      const bitWire = Augmentations[AugmentationName.BitWire];

      // 1. Exact non-zero repCost
      const exactRep = getAugCost(bitWire).repCost;
      expect(exactRep).toBeGreaterThan(0);
      cybersec.playerReputation = exactRep;
      expect(sleeve.findPurchasableAugs()).toContain(bitWire);
      expect(sleeve.purchaseAugmentation(bitWire).success).toBe(true);
      expect(sleeve.hasAugmentation(AugmentationName.BitWire)).toBe(true);

      // 2. Zero repCost with 0 faction rep
      sleeve.augmentations = [];
      currentNodeMults.AugmentationRepCost = 0;
      expect(getAugCost(bitWire).repCost).toBe(0);
      cybersec.playerReputation = 0;
      expect(sleeve.findPurchasableAugs()).toContain(bitWire);
      expect(sleeve.purchaseAugmentation(bitWire).success).toBe(true);
      expect(sleeve.hasAugmentation(AugmentationName.BitWire)).toBe(true);

      // 3. Non-finite rep must never satisfy >=
      sleeve.augmentations = [];
      cybersec.playerReputation = Number.NaN;
      expect(sleeve.findPurchasableAugs()).not.toContain(bitWire);
    });
  });

  describe("Q10-9: Faction donation Infinity/NaN rejection, zero-rep money drain & donationForRep 0/0 guard", () => {
    test("rejects Infinity/NaN donations even with Infinity money and avoids zero-rep money drain or NaN", () => {
      Player.bitNodeN = 4;
      Player.sourceFiles.set(4, 3);
      const cybersec = Factions[FactionName.CyberSec];
      joinFaction(cybersec);
      cybersec.setFavor(favorNeededToDonate() + 10);
      cybersec.playerReputation = 100;

      const ns = getNS();

      // 1. Infinity / NaN / <= 0 blocked even when Player.money === Infinity
      Player.money = Infinity;
      expect(canDonate(Infinity)).toBe(false);
      expect(canDonate(Number.NaN)).toBe(false);
      expect(canDonate(0)).toBe(false);
      expect(canDonate(-100)).toBe(false);
      expect(ns.singularity.donateToFaction(FactionName.CyberSec, Infinity)).toBe(false);
      expect(ns.singularity.donateToFaction(FactionName.CyberSec, -Infinity)).toBe(false);
      expect(() => ns.singularity.donateToFaction(FactionName.CyberSec, Number.NaN)).toThrow();
      expect(donate(Infinity, cybersec)).toBe(0);
      expect(donate(Number.NaN, cybersec)).toBe(0);
      expect(Number.isFinite(cybersec.playerReputation)).toBe(true);
      expect(cybersec.playerReputation).toBe(100);

      // 2. With FactionWorkRepGain = 0, donate() deducts $0 and donationForRep never yields NaN
      currentNodeMults.FactionWorkRepGain = 0;
      Player.money = 1e9;
      expect(donate(1e6, cybersec)).toBe(0);
      expect(ns.singularity.donateToFaction(FactionName.CyberSec, 1e6)).toBe(false);
      expect(Player.money).toBe(1e9);
      expect(cybersec.playerReputation).toBe(100);
      expect(donationForRep(0, Player)).toBe(0);
      expect(donationForRep(100, Player)).toBe(Infinity);
      expect(repFromDonation(Infinity, Player)).toBe(0);

      // 3. Overflow guard keeps faction.playerReputation finite without draining money
      currentNodeMults.FactionWorkRepGain = origFactionWorkRepGain;
      Player.mults.faction_rep = 1e9;
      Player.money = 1e305;
      cybersec.playerReputation = Number.MAX_VALUE;
      expect(donate(1e305, cybersec)).toBe(0);
      expect(Number.isFinite(cybersec.playerReputation)).toBe(true);
      expect(Player.money).toBe(1e305);
    });
  });
});
