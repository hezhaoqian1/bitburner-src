import { Player } from "@player";
import type { Multipliers } from "@nsdefs";
import { AugmentationName, FactionName } from "@enums";
import { Fragment, FragmentById } from "./Fragment";
import { ActiveFragment } from "./ActiveFragment";
import { FragmentTypeEnum } from "./FragmentType";
import { BaseGift } from "./BaseGift";
import { Factions } from "../Faction/Factions";
import { CalculateEffect } from "./formulas/effect";
import { StaneksGiftEvents } from "./StaneksGiftEvents";
import { makeSerializable } from "../utils/GenericReviver";
import { Generic_fromJSON, type IReviverValue, isReviverObject } from "../utils/JSONReviver";
import { StanekConstants } from "./data/Constants";
import { currentNodeMults } from "../BitNode/BitNodeMultipliers";
import { defaultMultipliers, mergeMultipliers, scaleMultipliers } from "../PersonObjects/Multipliers";
import { Augmentations } from "../Augmentation/Augmentations";

function clampNonNegFinite(value: number): number {
  if (Number.isFinite(value)) {
    return value > 0 ? value : 0;
  }
  return value > 0 ? Number.MAX_VALUE : 0;
}

function addNonNegFiniteCap(a: number, b: number): number {
  const safeA = clampNonNegFinite(a);
  const safeB = clampNonNegFinite(b);
  const sum = safeA + safeB;
  return Number.isFinite(sum) ? sum : Number.MAX_VALUE;
}

export class StaneksGift extends BaseGift {
  isBonusCharging = false;
  justCharged = true;
  storedCycles = 0;

  baseSize(): number {
    return StanekConstants.BaseSize + currentNodeMults.StaneksGiftExtraSize + Player.activeSourceFileLvl(13);
  }

  width(): number {
    return Math.max(2, Math.min(Math.floor(this.baseSize() / 2 + 1), StanekConstants.MaxSize));
  }
  height(): number {
    return Math.max(3, Math.min(Math.floor(this.baseSize() / 2 + 0.6), StanekConstants.MaxSize));
  }

  charge(af: ActiveFragment, threads: number): void {
    if (!Number.isFinite(threads) || threads <= 0) return;
    const currentHighest = clampNonNegFinite(af.highestCharge);
    const currentNumCharge = clampNonNegFinite(af.numCharge);
    if (threads > currentHighest) {
      const rawProduct = currentHighest * currentNumCharge;
      const rawDirect = rawProduct / threads;
      const scaled =
        Number.isFinite(rawProduct) &&
        Number.isFinite(rawDirect) &&
        (rawProduct > 0 || currentHighest === 0 || currentNumCharge === 0)
          ? rawDirect
          : (currentHighest / threads) * currentNumCharge;
      af.numCharge = addNonNegFiniteCap(scaled, 1);
      af.highestCharge = threads;
    } else if (currentHighest > 0) {
      af.numCharge = addNonNegFiniteCap(currentNumCharge, threads / currentHighest);
      af.highestCharge = currentHighest;
    }

    const cotmg = Factions[FactionName.ChurchOfTheMachineGod];
    const repMult =
      Number.isFinite(Player.mults.faction_rep) && Player.mults.faction_rep > 0 ? Player.mults.faction_rep : 0;
    const favorTerm = Number.isFinite(cotmg.favor) && cotmg.favor > -100 ? cotmg.favor + 100 : 0;
    if (repMult > 0 && favorTerm > 0) {
      const threadPower = Math.pow(threads, 0.95);
      const rawRepGain = (repMult * (threadPower * favorTerm)) / 1000;
      const repGain = Number.isFinite(rawRepGain)
        ? rawRepGain
        : clampNonNegFinite(repMult * (threadPower / 1000) * favorTerm);
      const currentRep = Number.isFinite(cotmg.playerReputation) ? cotmg.playerReputation : 0;
      const nextRep = currentRep + repGain;
      cotmg.playerReputation = Number.isFinite(nextRep) ? nextRep : Number.MAX_VALUE;
    }
    this.justCharged = true;
  }

  inBonus(): boolean {
    return this.storedCycles >= 5;
  }

  process(numCycles = 1): void {
    if (!Player.hasAugmentation(AugmentationName.StaneksGift1)) return;
    if (!Number.isFinite(this.storedCycles) || this.storedCycles < 0) {
      this.storedCycles = 0;
    }
    if (Number.isFinite(numCycles) && numCycles > 0) {
      const usedCycles = this.isBonusCharging ? 5 : 1;
      this.isBonusCharging = false;
      const accumulated = Math.min(Number.MAX_SAFE_INTEGER, this.storedCycles + numCycles);
      this.storedCycles = Math.max(0, accumulated - usedCycles);
    }
    // Only update multipliers (slow) if there was charging done since last process tick.
    if (this.justCharged) {
      Player.applyEntropy(Player.entropy);
      this.justCharged = false;
    }
    StaneksGiftEvents.emit();
  }

  effect(fragment: ActiveFragment): number {
    // Find all the neighboring cells
    const cells = fragment.neighbors();
    // find the neighboring active fragments.
    const maybeFragments = cells.map((n) => this.fragmentAt(n[0], n[1]));

    // Filter out undefined with typescript "Type guard". Whatever
    let neighbors = maybeFragments.filter((v: ActiveFragment | undefined): v is ActiveFragment => !!v);

    neighbors = neighbors.filter((fragment) => fragment.fragment().type === FragmentTypeEnum.Booster);
    let boost = 1;

    neighbors = neighbors.filter((v, i, s) => s.indexOf(v) === i);
    for (const neighboor of neighbors) {
      boost *= neighboor.fragment().power;
    }
    return CalculateEffect(fragment.highestCharge, fragment.numCharge, fragment.fragment().power, boost);
  }

  canPlace(rootX: number, rootY: number, rotation: number, fragment: Fragment): boolean {
    if (!Number.isInteger(rootX) || !Number.isInteger(rootY)) return false;
    if (rootX < 0 || rootY < 0) return false;
    if (rootX + fragment.width(rotation) > this.width()) return false;
    if (rootY + fragment.height(rotation) > this.height()) return false;
    if (this.count(fragment) >= fragment.limit) return false;
    const newFrag = new ActiveFragment({ x: rootX, y: rootY, rotation: rotation, fragment: fragment });
    for (const aFrag of this.fragments) {
      if (aFrag.collide(newFrag)) return false;
    }
    return true;
  }

  private hasChargedFragment(): boolean {
    return this.fragments.some((f) => f.highestCharge > 0 || f.numCharge > 0);
  }

  place(rootX: number, rootY: number, rotation: number, fragment: Fragment): boolean {
    if (!this.canPlace(rootX, rootY, rotation, fragment)) return false;
    this.fragments.push(new ActiveFragment({ x: rootX, y: rootY, rotation: rotation, fragment: fragment }));
    if (fragment.type === FragmentTypeEnum.Booster && this.hasChargedFragment()) {
      this.justCharged = true;
    }
    return true;
  }

  findFragment(rootX: number, rootY: number): ActiveFragment | undefined {
    return this.fragments.find((f) => f.x === rootX && f.y === rootY);
  }

  count(fragment: Fragment): number {
    let amt = 0;
    for (const aFrag of this.fragments) {
      if (aFrag.fragment().id === fragment.id) amt++;
    }
    return amt;
  }

  delete(rootX: number, rootY: number): boolean {
    for (let i = 0; i < this.fragments.length; i++) {
      if (this.fragments[i].x === rootX && this.fragments[i].y === rootY) {
        const [removed] = this.fragments.splice(i, 1);
        if (
          removed.highestCharge > 0 ||
          removed.numCharge > 0 ||
          (removed.fragment().type === FragmentTypeEnum.Booster && this.hasChargedFragment())
        ) {
          this.justCharged = true;
        }
        return true;
      }
    }

    return false;
  }

  clear(): void {
    if (this.hasChargedFragment()) {
      this.justCharged = true;
    }
    this.fragments = [];
  }

  clearCharge(): void {
    if (this.hasChargedFragment()) {
      this.justCharged = true;
    }
    this.fragments.forEach((f) => {
      f.highestCharge = 0;
      f.numCharge = 0;
    });
  }

  calculateMults(): Multipliers {
    const mults = defaultMultipliers();
    for (const aFrag of this.fragments) {
      const fragment = aFrag.fragment();

      const power = this.effect(aFrag);
      switch (fragment.type) {
        case FragmentTypeEnum.HackingSpeed:
          mults.hacking_speed *= power;
          break;
        case FragmentTypeEnum.HackingMoney:
          mults.hacking_money *= power;
          break;
        case FragmentTypeEnum.HackingGrow:
          mults.hacking_grow *= power;
          break;
        case FragmentTypeEnum.Hacking:
          mults.hacking *= power;
          mults.hacking_exp *= power;
          break;
        case FragmentTypeEnum.Strength:
          mults.strength *= power;
          mults.strength_exp *= power;
          break;
        case FragmentTypeEnum.Defense:
          mults.defense *= power;
          mults.defense_exp *= power;
          break;
        case FragmentTypeEnum.Dexterity:
          mults.dexterity *= power;
          mults.dexterity_exp *= power;
          break;
        case FragmentTypeEnum.Agility:
          mults.agility *= power;
          mults.agility_exp *= power;
          break;
        case FragmentTypeEnum.Charisma:
          mults.charisma *= power;
          mults.charisma_exp *= power;
          break;
        case FragmentTypeEnum.HacknetMoney:
          mults.hacknet_node_money *= power;
          break;
        case FragmentTypeEnum.HacknetCost:
          mults.hacknet_node_purchase_cost /= power;
          mults.hacknet_node_ram_cost /= power;
          mults.hacknet_node_core_cost /= power;
          mults.hacknet_node_level_cost /= power;
          break;
        case FragmentTypeEnum.Rep:
          mults.company_rep *= power;
          mults.faction_rep *= power;
          break;
        case FragmentTypeEnum.WorkMoney:
          mults.work_money *= power;
          break;
        case FragmentTypeEnum.Crime:
          mults.crime_success *= power;
          mults.crime_money *= power;
          break;
        case FragmentTypeEnum.Bladeburner:
          mults.bladeburner_max_stamina *= power;
          mults.bladeburner_stamina_gain *= power;
          mults.bladeburner_analysis *= power;
          mults.bladeburner_success_chance *= power;
          break;
      }
    }
    return mults;
  }

  updateMults(): void {
    const mults = this.calculateMults();
    mergeMultipliers(Player.mults, mults);
    Player.updateSkillLevels();
    const zoeAmt = Player.sleeves.reduce((n, sleeve) => n + (sleeve.hasAugmentation(AugmentationName.ZOE) ? 1 : 0), 0);
    if (zoeAmt === 0) return;
    // Less powerful for each copy.
    const scaling = 3 / (zoeAmt + 2);
    scaleMultipliers(mults, scaling);
    for (const sleeve of Player.sleeves) {
      if (!sleeve.hasAugmentation(AugmentationName.ZOE)) continue;
      sleeve.resetMultipliers();
      //reapplying augmentation's multiplier
      for (let i = 0; i < sleeve.augmentations.length; ++i) {
        const aug = Augmentations[sleeve.augmentations[i].name];
        sleeve.applyAugmentation(aug);
      }
      //applying stanek multiplier
      mergeMultipliers(sleeve.mults, mults);
      sleeve.updateSkillLevels();
    }
  }

  prestigeAugmentation(): void {
    this.clearCharge();
  }

  prestigeSourceFile(): void {
    this.clear();
    this.storedCycles = 0;
  }

  static jsonReviver(value: IReviverValue): StaneksGift {
    if (!isReviverObject(value.data)) {
      return null as unknown as StaneksGift;
    }
    const gift = Generic_fromJSON(StaneksGift, value.data, StaneksGift.includedKeys);
    gift.justCharged = true;
    gift.isBonusCharging = typeof gift.isBonusCharging === "boolean" ? gift.isBonusCharging : false;
    gift.storedCycles =
      typeof gift.storedCycles === "number" && Number.isFinite(gift.storedCycles) && gift.storedCycles >= 0
        ? gift.storedCycles === 0
          ? 0
          : gift.storedCycles
        : 0;
    const rawFragments: unknown = gift.fragments;
    const sanitized: ActiveFragment[] = [];
    if (Array.isArray(rawFragments)) {
      const countsById = new Map<number, number>();
      for (const entry of rawFragments) {
        if (!(entry instanceof ActiveFragment)) {
          continue;
        }
        const frag = FragmentById(entry.id);
        if (frag === null) {
          continue;
        }
        if (
          !Number.isInteger(entry.x) ||
          !Number.isInteger(entry.y) ||
          entry.x < 0 ||
          entry.y < 0 ||
          entry.x + frag.width(entry.rotation) > StanekConstants.MaxSize ||
          entry.y + frag.height(entry.rotation) > StanekConstants.MaxSize
        ) {
          continue;
        }
        const currentCount = countsById.get(frag.id) ?? 0;
        if (currentCount >= frag.limit) {
          continue;
        }
        if (sanitized.some((existing) => existing.collide(entry))) {
          continue;
        }
        countsById.set(frag.id, currentCount + 1);
        sanitized.push(entry);
      }
    }
    gift.fragments = sanitized;
    return gift;
  }

  static includedKeys = makeSerializable("StaneksGift", StaneksGift, { removedKeys: ["justCharged"] });
}
