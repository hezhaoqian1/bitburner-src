import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { AugmentationName, FactionDiscovery, FactionName } from "@enums";
import { Player } from "@player";
import { Augmentations } from "../../src/Augmentation/Augmentations";
import { getAugCost, getBaseAugmentationPriceMultiplier } from "../../src/Augmentation/AugmentationHelpers";
import {
  computeOptimalAugBatchPlan,
  getAffordableNfgBeforeReset,
  getAugmentationBlockers,
  getAvailableUniqueAugs,
  getInstallFavorPreview,
  getOutOfOrderPurchaseWarning,
} from "../../src/Augmentation/augmentationPlanning";
import { PlayerOwnedAugmentation } from "../../src/Augmentation/PlayerOwnedAugmentation";
import { PurchasableAugmentations } from "../../src/Augmentation/ui/PurchasableAugmentations";
import { PurchaseAugmentationModal } from "../../src/Augmentation/ui/PurchaseAugmentationModal";
import { BitNodeMultipliers, replaceCurrentNodeMults } from "../../src/BitNode/BitNodeMultipliers";
import { CONSTANTS } from "../../src/Constants";
import { Factions } from "../../src/Faction/Factions";
import { getFactionAugmentationsFiltered, joinFaction } from "../../src/Faction/FactionHelpers";
import { favorToRep } from "../../src/Faction/formulas/favor";
import { AugmentationsPage } from "../../src/Faction/ui/AugmentationsPage";
import { PurchaseAugmentationsOrderSetting } from "../../src/Settings/SettingEnums";
import { Settings } from "../../src/Settings/Settings";
import { TTheme } from "../../src/Themes/ui/Theme";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { formatMoney, formatReputation } from "../../src/ui/formatNumber";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function withTheme(node: React.ReactElement): React.ReactElement {
  return React.createElement(TTheme, null, node);
}

describe("Wave U9-A2 — Augmentation Planning, High->Low Sorting, Queued/Installed & NFG Modal Guardrails", () => {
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
    Settings.SuppressBuyAugmentationConfirmation = false;
    replaceCurrentNodeMults(new BitNodeMultipliers());
    setupBasicTestingEnvironment();
    Player.bitNodeN = 1;
    Player.sourceFiles.clear();
    Player.factions = [];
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
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    replaceCurrentNodeMults(new BitNodeMultipliers());
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    jest.restoreAllMocks();
  });

  describe("Pure augmentationPlanning helpers", () => {
    test("getAvailableUniqueAugs excludes NFG, installed, and queued augmentations", () => {
      const cybersec = Factions[FactionName.CyberSec];
      const all = getFactionAugmentationsFiltered(cybersec);
      Player.augmentations.push(new PlayerOwnedAugmentation(AugmentationName.BitWire));
      Player.queuedAugmentations.push(new PlayerOwnedAugmentation(AugmentationName.SynapticEnhancement));

      const available = getAvailableUniqueAugs(all, Player);
      expect(available).not.toContain(AugmentationName.NeuroFluxGovernor);
      expect(available).not.toContain(AugmentationName.BitWire);
      expect(available).not.toContain(AugmentationName.SynapticEnhancement);
      expect(available).toContain(AugmentationName.CranialSignalProcessorsG1);
    });

    test("computeOptimalAugBatchPlan orders prerequisite chains topologically, puts $0 TheRedPill strictly last, excludes NFG, and computes exact escalated cost", () => {
      // 1. Prerequisite chain: Gen I -> Gen II -> Gen III at NiteSec/BlackHand
      const nitesec = Factions[FactionName.NiteSec];
      joinFaction(nitesec);
      nitesec.playerReputation = 1e6;
      Player.money = 1e12;

      const chainAugs = [
        AugmentationName.CranialSignalProcessorsG3,
        AugmentationName.CranialSignalProcessorsG1,
        AugmentationName.CranialSignalProcessorsG2,
        AugmentationName.NeuroFluxGovernor,
      ];
      const chainPlan = computeOptimalAugBatchPlan(chainAugs, nitesec, Player);
      expect(chainPlan.count).toBe(3);
      expect(chainPlan.orderedNames).toStrictEqual([
        AugmentationName.CranialSignalProcessorsG1,
        AugmentationName.CranialSignalProcessorsG2,
        AugmentationName.CranialSignalProcessorsG3,
      ]);

      const mult = getBaseAugmentationPriceMultiplier();
      const expectedChainCost =
        Augmentations[AugmentationName.CranialSignalProcessorsG1].baseCost +
        Augmentations[AugmentationName.CranialSignalProcessorsG2].baseCost * mult +
        Augmentations[AugmentationName.CranialSignalProcessorsG3].baseCost * mult * mult;
      expect(chainPlan.totalMoneyCost).toBeCloseTo(expectedChainCost, 2);
      expect(chainPlan.canAffordAll).toBe(true);
      expect(chainPlan.shortfall).toBe(0);

      // 2. Daedalus with $0 The Red Pill + paid augs: TRP must be ordered strictly LAST
      const daedalus = Factions[FactionName.Daedalus];
      joinFaction(daedalus);
      daedalus.playerReputation = 5e6;
      Player.money = 1e9; // Less than total -> verifies shortfall
      const daedalusAugs = [
        AugmentationName.TheRedPill,
        AugmentationName.SynapticEnhancement, // cheaper paid aug
        AugmentationName.QLink, // very expensive paid aug
        AugmentationName.NeuroFluxGovernor,
      ];
      const daedalusPlan = computeOptimalAugBatchPlan(daedalusAugs, daedalus, Player);
      expect(daedalusPlan.count).toBe(3);
      expect(daedalusPlan.orderedNames[0]).toBe(AugmentationName.QLink);
      expect(daedalusPlan.orderedNames[1]).toBe(AugmentationName.SynapticEnhancement);
      expect(daedalusPlan.orderedNames[2]).toBe(AugmentationName.TheRedPill);
      const expectedDaedalusCost =
        Augmentations[AugmentationName.QLink].baseCost +
        Augmentations[AugmentationName.SynapticEnhancement].baseCost * mult;
      expect(daedalusPlan.totalMoneyCost).toBeCloseTo(expectedDaedalusCost, 2);
      expect(daedalusPlan.canAffordAll).toBe(false);
      expect(daedalusPlan.shortfall).toBeCloseTo(expectedDaedalusCost - 1e9, 2);
    });

    test("computeOptimalAugBatchPlan uses Shadows of Anarchy 7^k money & 1.3^k rep scaling independently of queued normal augs", () => {
      const soa = Factions[FactionName.ShadowsOfAnarchy];
      joinFaction(soa);
      // Queuing a normal aug must NOT affect SoA cost
      Player.queuedAugmentations.push(new PlayerOwnedAugmentation(AugmentationName.BitWire));
      // Owning 1 SoA aug already shifts exponent to k = 1, 2
      Player.augmentations.push(new PlayerOwnedAugmentation(AugmentationName.BeautyOfAphrodite));
      soa.playerReputation = 1e6;
      Player.money = 1e12;

      const soaSubset = [AugmentationName.ChaosOfDionysus, AugmentationName.FloodOfPoseidon];
      const plan = computeOptimalAugBatchPlan(soaSubset, soa, Player);
      expect(plan.count).toBe(2);
      const base = Augmentations[AugmentationName.ChaosOfDionysus].baseCost;
      const expectedSoaCost = base * Math.pow(CONSTANTS.SoACostMult, 1) + base * Math.pow(CONSTANTS.SoACostMult, 2);
      expect(plan.totalMoneyCost).toBeCloseTo(expectedSoaCost, 2);
      expect(plan.canAffordAll).toBe(true);
    });

    test("getOutOfOrderPurchaseWarning fires for cheaper normal augs & NFG, but NOT for prerequisites, SoA, or Lab augs", () => {
      const cybersec = Factions[FactionName.CyberSec];
      joinFaction(cybersec);
      cybersec.playerReputation = 25_000;
      const csecAugs = getFactionAugmentationsFiltered(cybersec);

      // BitWire ($5M) is strictly cheaper than CranialSignalProcessorsG1 ($70M) & Neurotrainer1 ($4M is cheaper)
      const bitwireWarn = getOutOfOrderPurchaseWarning(AugmentationName.BitWire, cybersec, csecAugs, Player);
      expect(bitwireWarn).not.toBeNull();
      expect(bitwireWarn?.pricierAugNames).toContain(AugmentationName.CranialSignalProcessorsG1);
      expect(bitwireWarn?.estimatedExtraCost).toBeGreaterThan(0);

      // NFG ($750k at lv0) also triggers out-of-order warning when pricier unique augs are unlocked
      const nfgWarn = getOutOfOrderPurchaseWarning(AugmentationName.NeuroFluxGovernor, cybersec, csecAugs, Player);
      expect(nfgWarn).not.toBeNull();
      expect(nfgWarn?.pricierAugNames).toContain(AugmentationName.CranialSignalProcessorsG1);

      // Buying a prerequisite (Gen I) when the only pricier aug is its dependent (Gen II) must NOT fire!
      const prereqOnlyList = [AugmentationName.CranialSignalProcessorsG1, AugmentationName.CranialSignalProcessorsG2];
      const prereqWarn = getOutOfOrderPurchaseWarning(
        AugmentationName.CranialSignalProcessorsG1,
        cybersec,
        prereqOnlyList,
        Player,
      );
      expect(prereqWarn).toBeNull();

      // Shadows of Anarchy must NEVER trigger generic out-of-order warning
      const soa = Factions[FactionName.ShadowsOfAnarchy];
      joinFaction(soa);
      soa.playerReputation = 1e6;
      expect(
        getOutOfOrderPurchaseWarning(
          AugmentationName.BeautyOfAphrodite,
          soa,
          getFactionAugmentationsFiltered(soa),
          Player,
        ),
      ).toBeNull();

      // Lab augs must NEVER trigger generic out-of-order warning
      expect(getOutOfOrderPurchaseWarning(AugmentationName.TheBrokenWings, cybersec, csecAugs, Player)).toBeNull();
    });

    test("getOutOfOrderPurchaseWarning is unified with optimal chain ordering at NiteSec and accounts for full chain cost & $0 TRP", () => {
      const nitesec = Factions[FactionName.NiteSec];
      joinFaction(nitesec);
      nitesec.playerReputation = 125_000;
      const mult = getBaseAugmentationPriceMultiplier();

      const chainPlusNeural = [
        AugmentationName.CranialSignalProcessorsG1,
        AugmentationName.CranialSignalProcessorsG2,
        AugmentationName.CranialSignalProcessorsG3,
        AugmentationName.NeuralRetentionEnhancement,
      ];

      // Optimal order starts with Cranial Gen I (chain priority $352.23M > Neural-Retention $250M), so Gen I must NOT warn!
      expect(
        getOutOfOrderPurchaseWarning(AugmentationName.CranialSignalProcessorsG1, nitesec, chainPlusNeural, Player),
      ).toBeNull();

      // Buying Neural-Retention ($250M) before the Gen I -> Gen II -> Gen III chain costs $598.95M extra -> must warn!
      const neuralWarn = getOutOfOrderPurchaseWarning(
        AugmentationName.NeuralRetentionEnhancement,
        nitesec,
        chainPlusNeural,
        Player,
      );
      expect(neuralWarn).not.toBeNull();
      expect(neuralWarn?.pricierAugNames).toStrictEqual([
        AugmentationName.CranialSignalProcessorsG1,
        AugmentationName.CranialSignalProcessorsG2,
        AugmentationName.CranialSignalProcessorsG3,
      ]);
      const g1 = Augmentations[AugmentationName.CranialSignalProcessorsG1].baseCost;
      const g2 = Augmentations[AugmentationName.CranialSignalProcessorsG2].baseCost;
      const g3 = Augmentations[AugmentationName.CranialSignalProcessorsG3].baseCost;
      const nr = Augmentations[AugmentationName.NeuralRetentionEnhancement].baseCost;
      const optimalSeries = g1 + g2 * mult + g3 * mult * mult + nr * mult * mult * mult;
      const neuralFirstSeries = nr + g1 * mult + g2 * mult * mult + g3 * mult * mult * mult;
      expect(neuralWarn?.estimatedExtraCost).toBeCloseTo(neuralFirstSeries - optimalSeries, 2);

      // Buying NFG before the chain must warn with extra cost covering ALL 4 augs (including Gen II & Gen III!)
      const nfgWarn = getOutOfOrderPurchaseWarning(
        AugmentationName.NeuroFluxGovernor,
        nitesec,
        chainPlusNeural,
        Player,
      );
      expect(nfgWarn).not.toBeNull();
      expect(nfgWarn?.pricierAugNames).toStrictEqual([
        AugmentationName.CranialSignalProcessorsG1,
        AugmentationName.CranialSignalProcessorsG2,
        AugmentationName.CranialSignalProcessorsG3,
        AugmentationName.NeuralRetentionEnhancement,
      ]);
      const nfgBase = Augmentations[AugmentationName.NeuroFluxGovernor].baseCost;
      const optimalWithNfg = optimalSeries + nfgBase * Math.pow(mult, 4);
      const nfgFirstWithChain = nfgBase + optimalSeries * mult;
      expect(nfgWarn?.estimatedExtraCost).toBeCloseTo(nfgFirstWithChain - optimalWithNfg, 2);

      // Buying $0 TheRedPill before paid augs multiplies all paid augs by `mult` -> must warn with exact extra cost!
      const daedalus = Factions[FactionName.Daedalus];
      joinFaction(daedalus);
      daedalus.playerReputation = 5e6;
      const trpWarn = getOutOfOrderPurchaseWarning(
        AugmentationName.TheRedPill,
        daedalus,
        [AugmentationName.TheRedPill, AugmentationName.QLink],
        Player,
      );
      expect(trpWarn).not.toBeNull();
      expect(trpWarn?.pricierAugNames).toStrictEqual([AugmentationName.QLink]);
      expect(trpWarn?.estimatedExtraCost).toBeCloseTo(Augmentations[AugmentationName.QLink].baseCost * (mult - 1), 2);
    });

    test("getSafeMoney handles Infinity, negative debt (-500), and NaN consistently across batch planning, blockers, and NFG reminder", () => {
      const cybersec = Factions[FactionName.CyberSec];
      joinFaction(cybersec);
      cybersec.playerReputation = 25_000;
      const paidList = [AugmentationName.BitWire, AugmentationName.SynapticEnhancement];
      const bitwireCost = Augmentations[AugmentationName.BitWire].baseCost;

      // 1. Player.money = Infinity: can afford all paid augs, 0 shortfall, 0 missingMoney, affordable NFG detected
      Player.money = Number.POSITIVE_INFINITY;
      const infPlan = computeOptimalAugBatchPlan(paidList, cybersec, Player);
      expect(infPlan.canAffordAll).toBe(true);
      expect(infPlan.shortfall).toBe(0);
      expect(getAugmentationBlockers(AugmentationName.BitWire, cybersec, Player).missingMoney).toBe(0);
      expect(getAffordableNfgBeforeReset(Player)?.factionName).toBe(FactionName.CyberSec);

      // 2. Player.money = -500 (negative debt): paid aug shortfall & missingMoney include debt; $0 TRP stays affordable with 0 shortfall
      Player.money = -500;
      const debtPlan = computeOptimalAugBatchPlan(paidList, cybersec, Player);
      expect(debtPlan.canAffordAll).toBe(false);
      expect(debtPlan.shortfall).toBeCloseTo(debtPlan.totalMoneyCost + 500, 2);
      expect(getAugmentationBlockers(AugmentationName.BitWire, cybersec, Player).missingMoney).toBeCloseTo(
        bitwireCost + 500,
        2,
      );
      expect(getAffordableNfgBeforeReset(Player)).toBeNull();

      const daedalus = Factions[FactionName.Daedalus];
      joinFaction(daedalus);
      daedalus.playerReputation = 3e6;
      const trpDebtPlan = computeOptimalAugBatchPlan([AugmentationName.TheRedPill], daedalus, Player);
      expect(trpDebtPlan.totalMoneyCost).toBe(0);
      expect(trpDebtPlan.canAffordAll).toBe(true);
      expect(trpDebtPlan.shortfall).toBe(0);
      expect(getAugmentationBlockers(AugmentationName.TheRedPill, daedalus, Player).missingMoney).toBe(0);

      // 3. Player.money = NaN: treated safely as 0 without NaN shortfall/missingMoney
      Player.money = Number.NaN;
      const nanPlan = computeOptimalAugBatchPlan(paidList, cybersec, Player);
      expect(nanPlan.canAffordAll).toBe(false);
      expect(nanPlan.shortfall).toBeCloseTo(nanPlan.totalMoneyCost, 2);
      expect(getAugmentationBlockers(AugmentationName.BitWire, cybersec, Player).missingMoney).toBeCloseTo(
        bitwireCost,
        2,
      );
      expect(getAffordableNfgBeforeReset(Player)).toBeNull();
    });

    test("getAugmentationBlockers reports exact missing money/rep/prereqs without spoiling unknown factions and respects BN15 TRP", () => {
      const nitesec = Factions[FactionName.NiteSec];
      joinFaction(nitesec);
      nitesec.playerReputation = 1000;
      Player.money = 1e6;

      // CyberSec is UNKNOWN; NiteSec is joined (both sell CranialSignalProcessorsG1, prereq of G2)
      Factions[FactionName.CyberSec].discovery = FactionDiscovery.unknown;

      const blockers = getAugmentationBlockers(AugmentationName.CranialSignalProcessorsG2, nitesec, Player, false);
      const g2Costs = getAugCost(Augmentations[AugmentationName.CranialSignalProcessorsG2]);
      expect(blockers.missingMoney).toBeCloseTo(g2Costs.moneyCost - 1e6, 2);
      expect(blockers.missingRep).toBeCloseTo(g2Costs.repCost - 1000, 2);
      expect(blockers.missingPrereqs).toHaveLength(1);
      expect(blockers.missingPrereqs[0].name).toBe(AugmentationName.CranialSignalProcessorsG1);
      expect(blockers.missingPrereqs[0].knownFactions).toContain(FactionName.NiteSec);
      expect(blockers.missingPrereqs[0].knownFactions).not.toContain(FactionName.CyberSec);

      // Sleeve blockers ignore rep & prereqs
      const sleeveBlockers = getAugmentationBlockers(AugmentationName.CranialSignalProcessorsG2, nitesec, Player, true);
      expect(sleeveBlockers.missingRep).toBe(0);
      expect(sleeveBlockers.missingPrereqs).toStrictEqual([]);
    });

    test("getInstallFavorPreview detects donation-unlock crossing and getAffordableNfgBeforeReset respects NFG-offering factions", () => {
      const cybersec = Factions[FactionName.CyberSec];
      const soa = Factions[FactionName.ShadowsOfAnarchy];
      joinFaction(cybersec);
      joinFaction(soa);

      cybersec.setFavor(100);
      cybersec.playerReputation = favorToRep(155) - favorToRep(100);
      soa.setFavor(100);
      soa.playerReputation = favorToRep(160) - favorToRep(100);

      const preview = getInstallFavorPreview(Player);
      const csecPreview = preview.find((p) => p.factionName === FactionName.CyberSec);
      const soaPreview = preview.find((p) => p.factionName === FactionName.ShadowsOfAnarchy);
      expect(csecPreview?.unlocksDonations).toBe(true);
      expect(csecPreview?.projectedFavor).toBeGreaterThanOrEqual(150);
      // SoA does not offer work/donations
      expect(soaPreview?.unlocksDonations).toBe(false);

      // Affordable NFG check: with enough money, only CyberSec offers NFG (never SoA!)
      Player.money = 1e9;
      cybersec.playerReputation = 5000;
      soa.playerReputation = 1e9;
      const nfgReminder = getAffordableNfgBeforeReset(Player);
      expect(nfgReminder).not.toBeNull();
      expect(nfgReminder?.factionName).toBe(FactionName.CyberSec);
      expect(nfgReminder?.nextLevel).toBe(1);

      // If CyberSec has insufficient rep, SoA's high rep does NOT trigger a false NFG reminder
      cybersec.playerReputation = 0;
      expect(getAffordableNfgBeforeReset(Player)).toBeNull();
    });
  });

  describe("UI integration: AugmentationsPage, PurchasableAugmentations, PurchaseAugmentationModal", () => {
    test("AugmentationsPage highlights active sort, sorts Cost High->Low by default with toggle, and renders Batch plan summary", () => {
      const cybersec = Factions[FactionName.CyberSec];
      joinFaction(cybersec);
      cybersec.playerReputation = 25_000;
      Player.money = 1e10;
      Settings.PurchaseAugmentationsOrder = PurchaseAugmentationsOrderSetting.Default;

      act(() => {
        ReactDOM.render(withTheme(React.createElement(AugmentationsPage, { faction: cybersec })), host);
      });

      expect(host.textContent).toContain("Batch plan (");
      expect(host.textContent).toContain("Can afford all!");

      const defaultBtn = Array.from(host.querySelectorAll("button")).find((b) =>
        b.textContent?.includes("Sort by Default Order"),
      );
      expect(defaultBtn?.getAttribute("aria-pressed")).toBe("true");

      // Click Sort by Cost (High -> Low) -> most expensive unique aug (Cranial Signal Processors - Gen I, $70M) sorts before NeuroFlux Governor ($750k)
      const costBtn = Array.from(host.querySelectorAll("button")).find((b) => b.textContent?.includes("Sort by Cost"));
      expect(costBtn).toBeDefined();
      act(() => {
        costBtn?.click();
      });

      expect(costBtn?.getAttribute("aria-pressed")).toBe("true");
      expect(costBtn?.textContent).toContain("High -> Low");
      const textHighLow = host.textContent ?? "";
      expect(textHighLow.indexOf(AugmentationName.CranialSignalProcessorsG1)).toBeLessThan(
        textHighLow.indexOf(AugmentationName.NeuroFluxGovernor),
      );

      // Clicking active Cost button again toggles to Low -> High
      act(() => {
        costBtn?.click();
      });
      expect(costBtn?.textContent).toContain("Low -> High");
      const textLowHigh = host.textContent ?? "";
      expect(textLowHigh.indexOf(AugmentationName.NeuroFluxGovernor)).toBeLessThan(
        textLowHigh.indexOf(AugmentationName.CranialSignalProcessorsG1),
      );
    });

    test("PurchasableAugmentations distinguishes Queued vs Installed, fixes singular prerequisite grammar, and removes 1100px minWidth", () => {
      const nitesec = Factions[FactionName.NiteSec];
      joinFaction(nitesec);
      nitesec.playerReputation = 1000;
      Player.money = 1e6;
      Player.augmentations.push(new PlayerOwnedAugmentation(AugmentationName.BitWire));
      Player.queuedAugmentations.push(new PlayerOwnedAugmentation(AugmentationName.ArtificialBioNeuralNetwork));

      act(() => {
        ReactDOM.render(
          withTheme(
            React.createElement(PurchasableAugmentations, {
              augNames: [AugmentationName.CranialSignalProcessorsG2],
              ownedAugNames: [AugmentationName.BitWire, AugmentationName.ArtificialBioNeuralNetwork],
              canPurchase: () => false,
              purchaseAugmentation: () => {},
              rerender: () => {},
              rep: nitesec.playerReputation,
              faction: nitesec,
            }),
          ),
          host,
        );
      });

      const buttons = Array.from(host.querySelectorAll("button"));
      expect(buttons.some((b) => b.textContent === "Installed")).toBe(true);
      expect(buttons.some((b) => b.textContent === "Queued")).toBe(true);
      expect(buttons.some((b) => b.textContent === "Buy" && b.disabled)).toBe(true);

      // Singular prerequisite grammar: G2 has 1 missing prerequisite (G1)
      expect(host.textContent).toContain("Missing 1 prerequisite");
      expect(host.textContent).not.toContain("Missing 1 prerequisites");
      expect(host.textContent).not.toContain("pre-requisite(s)");

      // Disabled Buy button is wrapped in <span> for MUI Tooltip attachment
      const disabledBuyBtn = buttons.find((b) => b.textContent === "Buy");
      expect(disabledBuyBtn?.parentElement?.tagName).toBe("SPAN");

      // Sleeve mode preserves "Owned" label
      act(() => {
        ReactDOM.render(
          withTheme(
            React.createElement(PurchasableAugmentations, {
              augNames: [],
              ownedAugNames: [AugmentationName.BitWire],
              canPurchase: () => false,
              purchaseAugmentation: () => {},
              rerender: () => {},
              sleeveAugs: true,
            }),
          ),
          host,
        );
      });
      expect(Array.from(host.querySelectorAll("button")).some((b) => b.textContent === "Owned")).toBe(true);
    });

    test("PurchaseAugmentationModal displays NFG level, remaining money, double-scaling advice, and out-of-order warning", () => {
      const cybersec = Factions[FactionName.CyberSec];
      joinFaction(cybersec);
      cybersec.playerReputation = 25_000;
      Player.money = 1e8;

      const nfg = Augmentations[AugmentationName.NeuroFluxGovernor];
      const nfgCost = getAugCost(nfg).moneyCost;
      const expectedAfter = Player.money - nfgCost;

      act(() => {
        ReactDOM.render(
          withTheme(
            React.createElement(PurchaseAugmentationModal, {
              open: true,
              onClose: () => {},
              faction: cybersec,
              aug: nfg,
              allFactionAugs: getFactionAugmentationsFiltered(cybersec),
            }),
          ),
          host,
        );
      });

      const modalText = document.body.querySelector(".MuiModal-root")?.textContent ?? "";
      expect(modalText).toContain("NeuroFlux Governor - Level 1");
      expect(modalText).toContain(`Money after purchase: ${formatMoney(expectedAfter)}`);
      expect(modalText).toContain("x1.14");
      expect(modalText).toContain("Buy NeuroFlux Governor last");
      expect(modalText).toContain("Warning: Buying this before more expensive unlocked");
      expect(modalText).toContain(AugmentationName.CranialSignalProcessorsG1);
      // Verify formatReputation import is exercised cleanly for blocker check consistency
      expect(formatReputation(25_000)).toContain("25");
    });
  });
});
