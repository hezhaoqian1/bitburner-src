import { AugmentationName, FactionName } from "@enums";
import { Player } from "@player";
import { Augmentations } from "../../src/Augmentation/Augmentations";
import { getAugCost } from "../../src/Augmentation/AugmentationHelpers";
import { computeOptimalAugBatchPlan, getAugmentationBlockers } from "../../src/Augmentation/augmentationPlanning";
import { PlayerOwnedAugmentation } from "../../src/Augmentation/PlayerOwnedAugmentation";
import { BitNodeMultipliers, replaceCurrentNodeMults } from "../../src/BitNode/BitNodeMultipliers";
import { getDefaultBitNodeOptions } from "../../src/BitNode/BitNodeUtils";
import { CorpUpgrades } from "../../src/Corporation/data/CorporationUpgrades";
import { calculateMaxAffordableUpgrade, calculateUpgradeCost } from "../../src/Corporation/helpers";
import { Factions } from "../../src/Faction/Factions";
import { joinFaction } from "../../src/Faction/FactionHelpers";
import * as HacknetNodes from "../../src/Hacknet/formulas/HacknetNodes";
import * as HacknetServers from "../../src/Hacknet/formulas/HacknetServers";
import { enterBitNode } from "../../src/RedPill";
import type { PositiveInteger } from "../../src/types";
import { fixDoImportIssue, getNS, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

describe("Wave Q18-B: Augmentation 0*Infinity Cost Lockout, Corp MaxAffordable Precision & Hacknet 0*Infinity Guards (Q18-5..7)", () => {
  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    replaceCurrentNodeMults(new BitNodeMultipliers());
    setupBasicTestingEnvironment();
    Player.bitNodeN = 1;
    Player.sourceFiles.clear();
    Player.augmentations = [];
    Player.queuedAugmentations = [];
    Player.factions = [];
    for (const faction of Object.values(Factions)) {
      faction.prestigeSourceFile();
    }
  });

  afterEach(() => {
    replaceCurrentNodeMults(new BitNodeMultipliers());
    jest.restoreAllMocks();
  });

  test("Q18-5: $0 augmentations and 0-multiplier BitNodes never produce 0*Infinity = NaN in getAugCost or augmentationPlanning", () => {
    // Queue 1,110 normal augmentations so getGenericAugmentationPriceMultiplier() overflows to Infinity (1.9^1110 === Infinity)
    for (let i = 0; i < 1110; i++) {
      Player.queuedAugmentations.push(new PlayerOwnedAugmentation(AugmentationName.BitWire));
    }

    // 1. All $0 augmentations (The Red Pill, Stanek's Gift - Genesis, Labyrinth augs) must have moneyCost === 0 (never NaN)
    const zeroCostAugs = [
      AugmentationName.TheRedPill,
      AugmentationName.StaneksGift1,
      AugmentationName.TheBrokenWings,
      AugmentationName.TheBoots,
      AugmentationName.TheHammer,
    ];
    for (const augName of zeroCostAugs) {
      const aug = Augmentations[augName];
      const costs = getAugCost(aug);
      expect(costs.moneyCost).toBe(0);
      expect(Number.isFinite(costs.repCost)).toBe(true);
      expect(Player.canAfford(costs.moneyCost)).toBe(true);

      const blockers = getAugmentationBlockers(augName, undefined, Player);
      expect(blockers.missingMoney).toBe(0);
    }

    // Non-zero baseCost augs still overflow cleanly to Infinity (not NaN)
    const paidCost = getAugCost(Augmentations[AugmentationName.WiredReflexes]);
    expect(paidCost.moneyCost).toBe(Number.POSITIVE_INFINITY);

    // 2. computeOptimalAugBatchPlan with $0 The Red Pill when queued multiplier overflows must compute totalMoneyCost === 0 (not NaN)
    const daedalus = Factions[FactionName.Daedalus];
    joinFaction(daedalus);
    daedalus.playerReputation = 1e7;
    Player.money = 0;

    const trpPlan = computeOptimalAugBatchPlan([AugmentationName.TheRedPill], daedalus, Player);
    expect(trpPlan.count).toBe(1);
    expect(trpPlan.orderedNames).toStrictEqual([AugmentationName.TheRedPill]);
    expect(trpPlan.totalMoneyCost).toBe(0);
    expect(trpPlan.canAffordAll).toBe(true);
    expect(trpPlan.shortfall).toBe(0);

    // 3. BitNode with AugmentationMoneyCost === 0 / AugmentationRepCost === 0 never yields 0 * Infinity = NaN (including NFG)
    replaceCurrentNodeMults(
      new BitNodeMultipliers({
        AugmentationMoneyCost: 0,
        AugmentationRepCost: 0,
      }),
    );
    Player.augmentations.push({ name: AugmentationName.NeuroFluxGovernor, level: 10_000 });
    const nfgCosts = getAugCost(Augmentations[AugmentationName.NeuroFluxGovernor]);
    expect(nfgCosts.moneyCost).toBe(0);
    expect(nfgCosts.repCost).toBe(0);

    const normalCostsZeroMult = getAugCost(Augmentations[AugmentationName.QLink]);
    expect(normalCostsZeroMult.moneyCost).toBe(0);
    expect(normalCostsZeroMult.repCost).toBe(0);
  });

  test("Q18-6: calculateMaxAffordableUpgrade eliminates IEEE-754 overshoot/undershoot and rejects non-finite Infinity funds", () => {
    enterBitNode(true, Player.bitNodeN, 3, getDefaultBitNodeOptions());
    getNS().corporation.createCorporation("PrecisionCorp", false);
    const corp = Player.corporation;
    if (!corp) {
      throw new Error("Expected corporation to be created");
    }

    // FocusWires has basePrice = 1e9, priceMult = 1.06 (or construct explicit upgrade with exact parameters)
    const upgrade = {
      ...CorpUpgrades["FocusWires"],
      basePrice: 1e9,
      priceMult: 1.06,
    };
    corp.upgrades[upgrade.name].level = 0;

    // 1. Overshoot bug: 999,999,999.999999 < calculateUpgradeCost(1e9, 1.06, 0, 1) (1e9) must return 0, NOT 1
    const cost1 = calculateUpgradeCost(upgrade.basePrice, upgrade.priceMult, 0, 1 as PositiveInteger);
    expect(cost1).toBe(1e9);
    corp.funds = 999_999_999.999999;
    expect(calculateMaxAffordableUpgrade(corp, upgrade)).toBe(0);

    // 2. Undershoot bug: exact cost of 3 upgrades must return 3, NOT 2
    const cost3 = calculateUpgradeCost(upgrade.basePrice, upgrade.priceMult, 0, 3 as PositiveInteger);
    corp.funds = cost3;
    expect(calculateMaxAffordableUpgrade(corp, upgrade)).toBe(3);

    // Verify exact invariant across multiple upgrades & levels with exact cost and cost - epsilon
    for (const u of Object.values(CorpUpgrades)) {
      for (const lvl of [0, 5, 25]) {
        corp.upgrades[u.name].level = lvl;
        for (const target of [1, 2, 3, 10] as const) {
          const exactCost = calculateUpgradeCost(u.basePrice, u.priceMult, lvl, target as PositiveInteger);
          corp.funds = exactCost;
          const gotExact = calculateMaxAffordableUpgrade(corp, u);
          expect(gotExact).toBe(target);
          expect(calculateUpgradeCost(u.basePrice, u.priceMult, lvl, gotExact as PositiveInteger)).toBeLessThanOrEqual(
            corp.funds,
          );
        }
      }
    }

    // 3. Non-finite / invalid inputs must return 0 (never Infinity or NaN)
    corp.upgrades[upgrade.name].level = 0;
    for (const badFunds of [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NaN, 0, -100]) {
      corp.funds = badFunds;
      const res = calculateMaxAffordableUpgrade(corp, upgrade);
      expect(res).toBe(0);
      expect(Number.isInteger(res)).toBe(true);
    }

    // Extreme finite funds (1e308) still returns a finite integer satisfying calculateUpgradeCost(x) <= funds < calculateUpgradeCost(x+1)
    corp.funds = 1e308;
    const hugeRes = calculateMaxAffordableUpgrade(corp, upgrade);
    expect(Number.isInteger(hugeRes) && hugeRes > 0).toBe(true);
    expect(
      calculateUpgradeCost(upgrade.basePrice, upgrade.priceMult, 0, hugeRes as PositiveInteger),
    ).toBeLessThanOrEqual(corp.funds);
    expect(
      calculateUpgradeCost(upgrade.basePrice, upgrade.priceMult, 0, (hugeRes + 1) as PositiveInteger) <= corp.funds,
    ).toBe(false);
  });

  test("Q18-7: HacknetNodes and HacknetServers formulas never return NaN on 0*Infinity (zero mult, 100% RAM usage, or BN8)", () => {
    // 1. HacknetNodes.calculateNodeCost with huge n (1.85^1199 === Infinity) and mult === 0 must return 0 (not NaN)
    expect(HacknetNodes.calculateNodeCost(1200, 0)).toBe(0);
    expect(HacknetNodes.calculateNodeCost(1200, 1)).toBe(Number.POSITIVE_INFINITY);

    // 2. HacknetNodes.calculateMoneyGainRate in BN8 (HacknetNodeMoney === 0) with huge RAM / level must return 0 (not NaN)
    replaceCurrentNodeMults(new BitNodeMultipliers({ HacknetNodeMoney: 0 }));
    expect(HacknetNodes.calculateMoneyGainRate(1, 21_000, 1, 1)).toBe(0);
    expect(HacknetNodes.calculateMoneyGainRate(1e308, 1, 1, 10)).toBe(0);

    // 3. HacknetServers.calculateHashGainRate in BN8 (HacknetNodeMoney === 0) must return 0 (not NaN)
    expect(HacknetServers.calculateHashGainRate(1e308, 0, 1, 1e6, 1)).toBe(0);

    // 4. HacknetServers.calculateHashGainRate with 100% RAM used (ramRatio === 0) and huge level/cores must return 0 (not NaN)
    replaceCurrentNodeMults(new BitNodeMultipliers({ HacknetNodeMoney: 1 }));
    expect(HacknetServers.calculateHashGainRate(1e308, 1, 1, 1e6, 1)).toBe(0);
    expect(HacknetServers.calculateHashGainRate(1e308, 2, 1, 1e6, 1)).toBe(0);

    // 5. HacknetServers.calculateServerCost with mult === 0 returns 0 within MaxServers (and Infinity beyond MaxServers)
    expect(HacknetServers.calculateServerCost(10, 0)).toBe(0);
    expect(HacknetServers.calculateServerCost(100, 0)).toBe(Number.POSITIVE_INFINITY);

    // Positive controls remain unchanged
    expect(HacknetNodes.calculateMoneyGainRate(10, 4, 2, 1)).toBeGreaterThan(0);
    expect(HacknetServers.calculateHashGainRate(10, 0, 4, 2, 1)).toBeGreaterThan(0);
    expect(HacknetNodes.calculateNodeCost(1, 1)).toBeGreaterThan(0);
  });
});
