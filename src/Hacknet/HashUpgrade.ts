import type { ReactNode } from "react";
import type { HacknetServerHashUpgrade } from "@nsdefs";

/** Object representing an upgrade that can be purchased with hashes */
export interface HashUpgradeParams {
  cost?: number;
  costPerLevel: number;
  desc: ReactNode;
  hasTargetServer?: boolean;
  hasTargetCompany?: boolean;
  name: HacknetServerHashUpgrade;
  value: number;
  effectText?: (level: number) => JSX.Element | null;
}

export class HashUpgrade {
  /**
   * If the upgrade has a flat cost (never increases), it goes here
   * Otherwise, this property should be undefined
   *
   * This property overrides the 'costPerLevel' property
   */
  cost?: number;

  /**
   * Base cost for this upgrade. Every time the upgrade is purchased,
   * its cost increases by this same amount (so its 1x, 2x, 3x, 4x, etc.)
   */
  costPerLevel = 0;

  /** Description of what the upgrade does */
  desc: ReactNode = "";

  /**
   * Boolean indicating that this upgrade's effect affects a single server,
   * the "target" server
   */
  hasTargetServer = false;

  /**
   * Boolean indicating that this upgrade's effect affects a single company,
   * the "target" company
   */
  hasTargetCompany = false;

  /** Name of upgrade */
  name: HacknetServerHashUpgrade;

  // Generic value used to indicate the potency/amount of this upgrade's effect
  // The meaning varies between different upgrades
  value = 0;

  constructor(p: HashUpgradeParams) {
    if (p.cost != null) {
      this.cost = p.cost;
    }
    if (p.effectText != null) {
      this.effectText = p.effectText;
    }

    this.costPerLevel = p.costPerLevel;
    this.desc = p.desc;
    this.hasTargetServer = p.hasTargetServer ? p.hasTargetServer : false;
    this.hasTargetCompany = p.hasTargetCompany ? p.hasTargetCompany : false;
    this.name = p.name;
    this.value = p.value;
  }

  // Functions that returns the UI element to display the effect of this upgrade.
  effectText: (level: number) => JSX.Element | null = () => null;

  getCost(currentLevel: number, count = 1): number {
    if (!Number.isFinite(currentLevel) || currentLevel < 0) {
      return Infinity;
    }
    if (Number.isNaN(count) || count <= 0) {
      return 0;
    }
    if (!Number.isFinite(count)) {
      return Infinity;
    }
    if (typeof this.cost === "number") {
      if (!Number.isFinite(this.cost) || this.cost < 0) {
        return Infinity;
      }
      return this.cost === 0 ? 0 : this.cost * count;
    }
    if (!Number.isFinite(this.costPerLevel) || this.costPerLevel < 0) {
      return Infinity;
    }
    if (this.costPerLevel === 0) {
      return 0;
    }

    // This formula is equivalent to
    // (currentLevel + 1) * this.costPerLevel
    // being performed repeatedly
    const collapsedSum = count * (currentLevel + (0.5 * count + 0.5));
    return this.costPerLevel * collapsedSum;
  }
}
