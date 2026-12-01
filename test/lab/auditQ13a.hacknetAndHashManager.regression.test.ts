import { jest } from "@jest/globals";
import { CompletedProgramName } from "@enums";
import type { HacknetServerHashUpgrade } from "@nsdefs";
import { Player } from "@player";
import { HashUpgradeEnum } from "../../src/Hacknet/Enums";
import { purchaseHacknet } from "../../src/Hacknet/HacknetHelpers";
import { HashManager } from "../../src/Hacknet/HashManager";
import { HashUpgrade } from "../../src/Hacknet/HashUpgrade";
import { HashUpgrades } from "../../src/Hacknet/HashUpgrades";
import { fixDoImportIssue, getNS, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

describe("Wave Q13-A — Hacknet & HashManager Deep Fixes (Q13-1, Q13-2, Q13-3)", () => {
  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    setupBasicTestingEnvironment();
    Player.money = 1e15;
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe("Q13-1: Object.prototype key bypass in getHashUpgradeLevel and HashManager", () => {
    test("ns.hacknet.getHashUpgradeLevel rejects Object.prototype keys with Invalid Hash Upgrade error", () => {
      const ns = getNS();
      for (const protoKey of ["toString", "constructor", "valueOf", "__proto__", "hasOwnProperty"]) {
        expect(() => ns.hacknet.getHashUpgradeLevel(protoKey as HacknetServerHashUpgrade)).toThrow(
          `Invalid Hash Upgrade: ${protoKey}`,
        );
      }

      // Valid upgrade key still returns numeric level
      expect(ns.hacknet.getHashUpgradeLevel(HashUpgradeEnum.SellForMoney)).toBe(0);
    });

    test("HashManager methods guard HashUpgrades and this.upgrades with Object.hasOwn", () => {
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        const hm = new HashManager();
        hm.updateCapacity(1e6);
        hm.hashes = 1e5;

        for (const protoKey of ["toString", "constructor", "valueOf", "__proto__", "hasOwnProperty"]) {
          const badKey = protoKey as HacknetServerHashUpgrade;
          expect(hm.getUpgrade(badKey)).toBeNull();
          expect(hm.getMult(badKey)).toBe(1);
          expect(hm.getUpgradeCost(badKey, 1)).toBe(Infinity);
          expect(hm.upgrade(badKey, 1).success).toBe(false);
          expect(() => hm.refundUpgrade(badKey, 1)).not.toThrow();
        }
        expect(hm.hashes).toBe(1e5);
      } finally {
        errSpy.mockRestore();
      }
    });
  });

  describe("Q13-2: Fractional node index rejected cleanly across all 9 Hacknet node-index APIs", () => {
    test("fractional index 0.5 throws clean Netscript integer error on Hacknet Nodes and Hacknet Servers while -1 keeps out-of-bounds message", () => {
      // 1. Standard Hacknet Nodes (no SF9)
      Player.sourceFiles.delete(9);
      Player.bitNodeN = 1;
      expect(purchaseHacknet()).toBe(0);
      const nsNode = getNS();

      expect(() => nsNode.hacknet.getNodeStats(0.5)).toThrow(/must be an integer/);
      expect(() => nsNode.hacknet.upgradeLevel(0.5, 1)).toThrow(/must be an integer/);
      expect(() => nsNode.hacknet.upgradeRam(0.5, 1)).toThrow(/must be an integer/);
      expect(() => nsNode.hacknet.upgradeCore(0.5, 1)).toThrow(/must be an integer/);
      expect(() => nsNode.hacknet.upgradeCache(0.5, 1)).toThrow(/must be an integer/);
      expect(() => nsNode.hacknet.getLevelUpgradeCost(0.5, 1)).toThrow(/must be an integer/);
      expect(() => nsNode.hacknet.getRamUpgradeCost(0.5, 1)).toThrow(/must be an integer/);
      expect(() => nsNode.hacknet.getCoreUpgradeCost(0.5, 1)).toThrow(/must be an integer/);
      expect(() => nsNode.hacknet.getCacheUpgradeCost(0.5, 1)).toThrow(/must be an integer/);

      // Non-finite / NaN indices also throw cleanly via helpers.integer
      for (const badIdx of [Number.NaN, Infinity, -Infinity]) {
        expect(() => nsNode.hacknet.getNodeStats(badIdx)).toThrow();
        expect(() => nsNode.hacknet.upgradeLevel(badIdx, 1)).toThrow();
      }

      // Negative integer -1 and >= length (1) preserve exact out-of-bounds error message
      expect(() => nsNode.hacknet.getNodeStats(-1)).toThrow("Index specified for Hacknet Node is out-of-bounds: -1");
      expect(() => nsNode.hacknet.getNodeStats(1)).toThrow("Index specified for Hacknet Node is out-of-bounds: 1");
      // Valid index 0 still works
      expect(nsNode.hacknet.getNodeStats(0).level).toBe(1);

      // 2. Hacknet Servers (SF9 active)
      setupBasicTestingEnvironment({ purchaseCloudServer: false, purchaseHacknetServer: true });
      const nsServer = getNS();

      expect(() => nsServer.hacknet.getNodeStats(0.5)).toThrow(/must be an integer/);
      expect(() => nsServer.hacknet.upgradeCache(0.5, 1)).toThrow(/must be an integer/);
      expect(() => nsServer.hacknet.getCacheUpgradeCost(0.5, 1)).toThrow(/must be an integer/);
      expect(() => nsServer.hacknet.getNodeStats(-1)).toThrow("Index specified for Hacknet Node is out-of-bounds: -1");
      expect(nsServer.hacknet.getNodeStats(0).level).toBe(1);
    });
  });

  describe("Q13-3: HashUpgrade.getCost negative/non-finite guards and HashManager integer count checks", () => {
    test("HashUpgrade.getCost handles negative/NaN/Infinity currentLevel and count for both flat and scaling upgrades", () => {
      const flatUpg = HashUpgrades[HashUpgradeEnum.SellForMoney]; // flat cost = 4
      const scalingUpg = HashUpgrades[HashUpgradeEnum.ReduceMinimumSecurity]; // costPerLevel = 50

      for (const upg of [flatUpg, scalingUpg]) {
        // Invalid currentLevel (< 0, NaN, Infinity, -Infinity) -> Infinity
        expect(upg.getCost(-1, 1)).toBe(Infinity);
        expect(upg.getCost(-10, 1)).toBe(Infinity);
        expect(upg.getCost(Number.NaN, 1)).toBe(Infinity);
        expect(upg.getCost(Infinity, 1)).toBe(Infinity);
        expect(upg.getCost(-Infinity, 1)).toBe(Infinity);

        // Invalid count (<= 0, NaN, -Infinity) -> 0
        expect(upg.getCost(0, 0)).toBe(0);
        expect(upg.getCost(0, -1)).toBe(0);
        expect(upg.getCost(0, -5)).toBe(0);
        expect(upg.getCost(0, Number.NaN)).toBe(0);
        expect(upg.getCost(0, -Infinity)).toBe(0);

        // +Infinity count -> Infinity
        expect(upg.getCost(0, Infinity)).toBe(Infinity);
      }

      // Valid non-negative level and positive count preserve exact formulas
      expect(flatUpg.getCost(0, 3)).toBe(12);
      expect(scalingUpg.getCost(0, 1)).toBe(50);
      expect(scalingUpg.getCost(2, 3)).toBe(50 * (3 + 4 + 5));

      // IEEE-754 extreme boundaries: no 0 * Infinity = NaN escape, no -0
      const extremeSmallCountCost = scalingUpg.getCost(1e308, Number.MIN_VALUE);
      expect(Number.isNaN(extremeSmallCountCost)).toBe(false);
      expect(Number.isFinite(extremeSmallCountCost)).toBe(true);
      expect(scalingUpg.getCost(0, 1e200)).toBe(Infinity);
      expect(Object.is(scalingUpg.getCost(0, -0), 0)).toBe(true);
      expect(scalingUpg.getCost(-1, 0)).toBe(Infinity);

      // Zero-cost upgrades never produce 0 * Infinity = NaN on huge finite count
      const zeroScalingUpg = new HashUpgrade({
        name: HashUpgradeEnum.ImproveStudying,
        costPerLevel: 0,
        desc: "",
        value: 0,
      });
      expect(zeroScalingUpg.getCost(0, 1e200)).toBe(0);
      const zeroFlatUpg = new HashUpgrade({
        name: HashUpgradeEnum.SellForMoney,
        cost: 0,
        costPerLevel: 0,
        desc: "",
        value: 0,
      });
      expect(zeroFlatUpg.getCost(0, 1e200)).toBe(0);

      // Netscript hashCost, spendHashes, & formulas.hacknetServers.hashUpgradeCost reflect guards cleanly
      setupBasicTestingEnvironment({ purchaseCloudServer: false, purchaseHacknetServer: true });
      Player.getHomeComputer().pushProgram(CompletedProgramName.formulas);
      Player.hashManager.updateCapacity(1000);
      Player.hashManager.hashes = 100;
      const ns = getNS();
      expect(ns.hacknet.hashCost(HashUpgradeEnum.SellForMoney, -5)).toBe(0);
      expect(ns.hacknet.hashCost(HashUpgradeEnum.ReduceMinimumSecurity, -5)).toBe(0);
      expect(ns.hacknet.hashCost(HashUpgradeEnum.ImproveStudying, 0)).toBe(0);
      expect(ns.formulas.hacknetServers.hashUpgradeCost(HashUpgradeEnum.ReduceMinimumSecurity, -5)).toBe(Infinity);
      expect(ns.formulas.hacknetServers.hashUpgradeCost(HashUpgradeEnum.SellForMoney, -1)).toBe(Infinity);

      // spendHashes boundary behavior
      for (const badCount of [0.5, Number.NaN, Infinity, -1]) {
        expect(() => ns.hacknet.spendHashes(HashUpgradeEnum.SellForMoney, "", badCount)).toThrow();
      }
      expect(ns.hacknet.spendHashes(HashUpgradeEnum.SellForMoney, "", 0)).toBe(false);
      expect(Player.hashManager.hashes).toBe(100);
      expect(Player.hashManager.upgrades[HashUpgradeEnum.SellForMoney]).toBe(0);
      expect(ns.hacknet.spendHashes(HashUpgradeEnum.SellForMoney, "", 1)).toBe(true);
      expect(Player.hashManager.upgrades[HashUpgradeEnum.SellForMoney]).toBe(1);
      expect(Player.hashManager.hashes).toBe(96);
    });

    test("HashManager.upgrade and HashManager.refundUpgrade reject non-integer counts", () => {
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        const hm = new HashManager();
        hm.updateCapacity(1e6);
        hm.hashes = 1e4;

        // Fractional / non-positive / non-finite counts rejected on upgrade()
        for (const badCount of [0.5, 1.5, 0, -2, Number.NaN, Infinity, -Infinity]) {
          expect(hm.upgrade(HashUpgradeEnum.SellForMoney, badCount).success).toBe(false);
        }
        expect(hm.upgrades[HashUpgradeEnum.SellForMoney]).toBe(0);
        expect(hm.hashes).toBe(1e4);

        // Valid integer upgrade succeeds, then fractional refundUpgrade is rejected cleanly
        expect(hm.upgrade(HashUpgradeEnum.SellForMoney, 2).success).toBe(true);
        expect(hm.upgrades[HashUpgradeEnum.SellForMoney]).toBe(2);
        const hashesAfterBuy = hm.hashes;

        for (const badCount of [0.5, 1.5, 0, -1, Number.NaN, Infinity]) {
          hm.refundUpgrade(HashUpgradeEnum.SellForMoney, badCount);
        }
        expect(hm.upgrades[HashUpgradeEnum.SellForMoney]).toBe(2);
        expect(hm.hashes).toBe(hashesAfterBuy);

        // Valid integer refund succeeds
        hm.refundUpgrade(HashUpgradeEnum.SellForMoney, 1);
        expect(hm.upgrades[HashUpgradeEnum.SellForMoney]).toBe(1);
        expect(hm.hashes).toBeGreaterThan(hashesAfterBuy);
      } finally {
        errSpy.mockRestore();
      }
    });
  });
});
