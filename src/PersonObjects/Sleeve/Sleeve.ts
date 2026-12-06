/**
 * Sleeves are bodies that contain the player's cloned consciousness.
 * The player can use these bodies to perform different tasks synchronously.
 *
 * Each sleeve is its own individual, meaning it has its own stats/exp
 *
 * Sleeves are unlocked in BitNode-10.
 */

import type { Result, SleevePerson, Multipliers } from "@nsdefs";
import type { Augmentation } from "../../Augmentation/Augmentation";
import type { PlayerOwnedAugmentation } from "../../Augmentation/PlayerOwnedAugmentation";
import type { HP } from "../HP";
import type { Skills } from "../Skills";
import { SleeveBaseWork, type SleeveWork } from "./Work/Work";

import { Player } from "@player";
import { Person } from "../Person";

import { CONSTANTS } from "../../Constants";
import {
  ClassType,
  CityName,
  CrimeType,
  FactionWorkType,
  GymType,
  LocationName,
  UniversityClassType,
  CompanyName,
  FactionName,
  BladeburnerActionType,
  BladeburnerGeneralActionName,
  AugmentationName,
  SpecialBladeburnerActionTypeForSleeve,
} from "@enums";

import { Factions } from "../../Faction/Factions";

import type { IReviverValue } from "../../utils/JSONReviver";
import { makeSerializable } from "../../utils/GenericReviver";
import { isObject } from "../../utils/TypeAssertion";
import { SleeveClassWork } from "./Work/SleeveClassWork";
import { SleeveSynchroWork } from "./Work/SleeveSynchroWork";
import { SleeveRecoveryWork } from "./Work/SleeveRecoveryWork";
import { SleeveFactionWork } from "./Work/SleeveFactionWork";
import { SleeveCompanyWork } from "./Work/SleeveCompanyWork";
import { SleeveInfiltrateWork } from "./Work/SleeveInfiltrateWork";
import { SleeveSupportWork } from "./Work/SleeveSupportWork";
import { SleeveBladeburnerWork } from "./Work/SleeveBladeburnerWork";
import { SleeveCrimeWork } from "./Work/SleeveCrimeWork";
import { calculateIntelligenceBonus } from "../formulas/intelligence";
import { getEnumHelper } from "../../utils/EnumHelper";
import { defaultMultipliers, mergeMultipliers } from "../Multipliers";
import { getFactionAugmentationsFiltered } from "../../Faction/FactionHelpers";
import { Augmentations } from "../../Augmentation/Augmentations";
import { getAugCost } from "../../Augmentation/AugmentationHelpers";
import type { MoneySource } from "../../utils/MoneySourceTracker";
import { formatMoney, formatSleeveShock } from "../../ui/formatNumber";

const SLEEVE_SKILL_KEYS = [
  "hacking",
  "strength",
  "defense",
  "dexterity",
  "agility",
  "charisma",
  "intelligence",
] as const;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function sanitizeSleeveExp(raw: unknown): Skills {
  const result: Skills = {
    hacking: 0,
    strength: 0,
    defense: 0,
    dexterity: 0,
    agility: 0,
    charisma: 0,
    intelligence: 0,
  };
  if (!isPlainObject(raw)) {
    return result;
  }
  for (const key of SLEEVE_SKILL_KEYS) {
    const val = raw[key];
    if (typeof val === "number" && Number.isFinite(val) && val >= 0) {
      result[key] = val === 0 ? 0 : val;
    }
  }
  return result;
}

function sanitizeSleeveSkills(raw: unknown): Skills {
  const result: Skills = {
    hacking: 1,
    strength: 1,
    defense: 1,
    dexterity: 1,
    agility: 1,
    charisma: 1,
    intelligence: 0,
  };
  if (!isPlainObject(raw)) {
    return result;
  }
  for (const key of SLEEVE_SKILL_KEYS) {
    const val = raw[key];
    const min = key === "intelligence" ? 0 : 1;
    if (typeof val === "number" && Number.isFinite(val) && val >= min) {
      result[key] = val === 0 ? 0 : val;
    }
  }
  return result;
}

function sanitizeSleeveMultipliers(raw: unknown): Multipliers {
  const result = defaultMultipliers();
  if (!isPlainObject(raw)) {
    return result;
  }
  const keys = Object.keys(result) as (keyof Multipliers)[];
  for (const key of keys) {
    const val = raw[key];
    if (typeof val === "number" && Number.isFinite(val) && val > 0) {
      result[key] = val;
    }
  }
  return result;
}

function sanitizeSleeveHp(raw: unknown): HP {
  if (
    isPlainObject(raw) &&
    typeof raw.current === "number" &&
    Number.isFinite(raw.current) &&
    raw.current > 0 &&
    typeof raw.max === "number" &&
    Number.isFinite(raw.max) &&
    raw.max > 0
  ) {
    return { current: Math.min(raw.current, raw.max), max: raw.max };
  }
  return { current: 10, max: 10 };
}

function sanitizeSleevePersistentIntelligenceData(raw: unknown): { exp: number } {
  if (isPlainObject(raw) && typeof raw.exp === "number" && Number.isFinite(raw.exp) && raw.exp >= 0) {
    return { exp: raw.exp === 0 ? 0 : raw.exp };
  }
  return { exp: 0 };
}

function isValidSleeveAugmentationLevel(name: AugmentationName, level: unknown): level is number {
  if (typeof level !== "number" || !Number.isInteger(level) || level < 1) {
    return false;
  }
  if (name !== AugmentationName.NeuroFluxGovernor && name !== AugmentationName.TheThread) {
    return level === 1;
  }
  return true;
}

const LEGACY_AUGMENTATION_NAME_TYPO = "Graphene BranchiBlades Upgrade";

function normalizeSleeveAugmentationName(rawName: unknown): AugmentationName | null {
  if (typeof rawName !== "string") {
    return null;
  }
  if (rawName === LEGACY_AUGMENTATION_NAME_TYPO) {
    return AugmentationName.GrapheneBrachiBlades;
  }
  const augHelper = getEnumHelper("AugmentationName");
  return augHelper.isMember(rawName) ? rawName : null;
}

function sanitizeSleeveAugmentations(raw: unknown): PlayerOwnedAugmentation[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const result: PlayerOwnedAugmentation[] = [];
  const seenNonRepeatable = new Set<AugmentationName>();
  for (const entry of raw) {
    if (!isPlainObject(entry) || !Object.hasOwn(entry, "name")) {
      continue;
    }
    const normalizedName = normalizeSleeveAugmentationName(entry.name);
    if (normalizedName === null) {
      continue;
    }
    const isRepeatable =
      normalizedName === AugmentationName.NeuroFluxGovernor || normalizedName === AugmentationName.TheThread;
    if (!isRepeatable) {
      if (seenNonRepeatable.has(normalizedName)) {
        continue;
      }
      seenNonRepeatable.add(normalizedName);
    }
    const rawLevel: unknown = Object.hasOwn(entry, "level") ? entry.level : undefined;
    if (normalizedName === entry.name && isValidSleeveAugmentationLevel(normalizedName, rawLevel)) {
      result.push(entry as unknown as PlayerOwnedAugmentation);
    } else {
      const level = isValidSleeveAugmentationLevel(normalizedName, rawLevel) ? rawLevel : 1;
      result.push({ name: normalizedName, level });
    }
  }
  return result;
}

export class Sleeve extends Person implements SleevePerson {
  currentWork: SleeveWork | null = null;

  /** Clone retains 'memory' synchronization (and maybe exp?) upon prestige/installing Augs */
  memory = 1;

  /**
   * Sleeve shock. Number between 0 and 100
   * Trauma/shock that comes with being in a sleeve. Experience earned
   * is multiplied by shock%. This gets applied before synchronization
   *
   * Reputation earned is also multiplied by shock%
   */
  shock = 100;

  /** Stored number of game "loop" cycles */
  storedCycles = 0;

  /**
   * Synchronization. Number between 0 and 100
   * When experience is earned  by sleeve, both the player and the sleeve get
   * sync% of the experience earned.
   */
  sync = 1;

  constructor() {
    super();
    this.shockRecovery();
  }

  /** Updates this object's multipliers for the given augmentation */
  applyAugmentation(aug: Augmentation): void {
    mergeMultipliers(this.mults, aug.mults);
  }

  /** Resets and reapplies all valid installed augmentation multipliers without double-applying duplicates. */
  reapplyAllAugmentations(): void {
    this.resetMultipliers();
    if (!Array.isArray(this.augmentations)) {
      return;
    }
    const appliedNonRepeatable = new Set<AugmentationName>();
    for (const ownedAug of this.augmentations) {
      if (ownedAug == null || typeof ownedAug !== "object") {
        continue;
      }
      const normalizedName = normalizeSleeveAugmentationName(ownedAug.name);
      if (normalizedName === null || !Object.hasOwn(Augmentations, normalizedName)) {
        continue;
      }
      const isRepeatable =
        normalizedName === AugmentationName.NeuroFluxGovernor || normalizedName === AugmentationName.TheThread;
      if (!isRepeatable) {
        if (appliedNonRepeatable.has(normalizedName)) {
          continue;
        }
        appliedNonRepeatable.add(normalizedName);
      }
      const aug = Augmentations[normalizedName];
      if (aug) {
        this.applyAugmentation(aug);
      }
    }
  }

  findPurchasableAugs(): Augmentation[] {
    // You can only purchase Augmentations that are actually available from
    // your factions. I.e. you must be in a faction that has the Augmentation
    // and you must also have enough rep in that faction in order to purchase it.

    const ownedAugNames = this.augmentations.map((e) => e.name);
    const availableAugs: Augmentation[] = [];

    // Helper function that helps filter out augs that are already owned
    // and augs that aren't allowed for sleeves
    function isAvailableForSleeve(aug: Augmentation): boolean {
      if (ownedAugNames.includes(aug.name)) return false;
      if (availableAugs.includes(aug)) return false;
      if (aug.isSpecial) return false;

      type MultKey = keyof Multipliers;
      const validMults: MultKey[] = [
        "hacking",
        "strength",
        "defense",
        "dexterity",
        "agility",
        "charisma",
        "hacking_exp",
        "strength_exp",
        "defense_exp",
        "dexterity_exp",
        "agility_exp",
        "charisma_exp",
        "company_rep",
        "faction_rep",
        "crime_money",
        "crime_success",
        "work_money",
      ];
      for (const mult of validMults) {
        if (aug.mults[mult] !== 1) return true;
      }

      return false;
    }

    // If player is in a gang, then we return all augs that the player
    // has enough reputation for (since that gang offers all augs)
    if (Player.gang) {
      const fac = Player.getGangFaction();
      const gangAugs = getFactionAugmentationsFiltered(fac);

      for (const augName of gangAugs) {
        const aug = Augmentations[augName];
        if (!isAvailableForSleeve(aug)) continue;

        const repCost = getAugCost(aug).repCost;
        if (Number.isFinite(fac.playerReputation) && Number.isFinite(repCost) && fac.playerReputation >= repCost) {
          availableAugs.push(aug);
        }
      }
    }

    for (const facName of Player.factions) {
      if (facName === FactionName.Bladeburners) continue;
      if (facName === FactionName.Netburners) continue;
      const fac = Factions[facName];
      if (!fac) continue;

      for (const augName of fac.augmentations) {
        const aug = Augmentations[augName];
        if (!isAvailableForSleeve(aug)) continue;

        const repCost = getAugCost(aug).repCost;
        if (Number.isFinite(fac.playerReputation) && Number.isFinite(repCost) && fac.playerReputation >= repCost) {
          availableAugs.push(aug);
        }
      }
    }

    // Add the stanek sleeve aug
    if (!ownedAugNames.includes(AugmentationName.ZOE) && Player.factions.includes(FactionName.ChurchOfTheMachineGod)) {
      const aug = Augmentations[AugmentationName.ZOE];
      availableAugs.push(aug);
    }

    return availableAugs;
  }

  shockBonus(): number {
    return (100 - this.shock) / 100;
  }

  syncBonus(): number {
    return this.sync / 100;
  }

  startWork(w: SleeveWork): void {
    if (this.currentWork) this.currentWork.finish();
    this.currentWork = w;
  }

  stopWork(): void {
    if (this.currentWork) this.currentWork.finish();
    this.currentWork = null;
  }

  /** Commit crimes */
  commitCrime(type: CrimeType) {
    this.startWork(new SleeveCrimeWork(type));
    return true;
  }

  /** Returns the cost of upgrading this sleeve's memory by a certain amount */
  getMemoryUpgradeCost(n: number): number {
    if (!Number.isInteger(n) || n < 0 || this.memory + n > 100) {
      return Infinity;
    }

    const mult = 1.02;
    const baseCost = 1e12;
    let currCost = 0;
    let currMemory = this.memory - 1;
    for (let i = 0; i < n; ++i) {
      currCost += Math.pow(mult, currMemory);
      ++currMemory;
    }

    return currCost * baseCost;
  }

  installAugmentation(aug: Augmentation): void {
    this.exp.hacking = 0;
    this.exp.strength = 0;
    this.exp.defense = 0;
    this.exp.dexterity = 0;
    this.exp.agility = 0;
    this.exp.charisma = 0;
    this.applyAugmentation(aug);
    this.augmentations.push({ name: aug.name, level: 1 });
    this.updateSkillLevels();
    if (aug.name === AugmentationName.ZOE && Player && Player.sleeves.includes(this)) {
      Player.applyEntropy(Player.entropy);
    }
  }

  /** Called on every sleeve for a Source File Prestige */
  prestige(): void {
    // Reset augs and multipliers
    this.augmentations = [];
    this.resetMultipliers();

    // Reset exp
    this.exp.hacking = 0;
    this.exp.strength = 0;
    this.exp.defense = 0;
    this.exp.dexterity = 0;
    this.exp.agility = 0;
    this.exp.charisma = 0;
    this.updateSkillLevels();
    this.hp.current = this.hp.max;

    // Reset task-related stuff
    this.stopWork();
    this.shockRecovery();

    // Reset Location
    this.city = CityName.Sector12;

    // Reset sleeve-related stats
    this.shock = 100;
    this.storedCycles = 0;
    this.sync = Math.max(this.memory, 1);

    this.overrideIntelligence();
  }

  /**
   * Process loop
   * Returns an object containing the amount of experience that should be
   * transferred to all other sleeves
   */
  process(numCycles = 1): void {
    if (!Number.isFinite(this.storedCycles) || this.storedCycles < 0) {
      this.storedCycles = 0;
    }
    if (!Number.isFinite(numCycles) || numCycles <= 0) {
      return;
    }
    // Only process once every second (5 cycles)
    const CyclesPerSecond = 1000 / CONSTANTS.MilliPerCycle;
    this.storedCycles = Math.min(Number.MAX_SAFE_INTEGER, this.storedCycles + numCycles);
    if (this.storedCycles < CyclesPerSecond || !this.currentWork) return;
    const cyclesUsed = Math.min(this.storedCycles, 15);
    this.shock = Math.max(
      0,
      this.shock - 0.0001 * calculateIntelligenceBonus(this.skills.intelligence, 0.75) * cyclesUsed,
    );
    this.currentWork.process(this, cyclesUsed);
    this.storedCycles = Math.max(0, this.storedCycles - cyclesUsed);
  }

  shockRecovery(): boolean {
    this.startWork(new SleeveRecoveryWork());
    return true;
  }

  synchronize(): boolean {
    this.startWork(new SleeveSynchroWork());
    return true;
  }

  /** Take a course at a university */
  takeUniversityCourse(universityName: string, className: UniversityClassType): boolean {
    // Set exp/money multipliers based on which university.
    // Also check that the sleeve is in the right city
    let loc: LocationName | undefined;
    switch (universityName) {
      case LocationName.AevumSummitUniversity: {
        if (this.city !== CityName.Aevum) return false;
        loc = LocationName.AevumSummitUniversity;
        break;
      }
      case LocationName.Sector12RothmanUniversity: {
        if (this.city !== CityName.Sector12) return false;
        loc = LocationName.Sector12RothmanUniversity;
        break;
      }
      case LocationName.VolhavenZBInstituteOfTechnology: {
        if (this.city !== CityName.Volhaven) return false;
        loc = LocationName.VolhavenZBInstituteOfTechnology;
        break;
      }
    }
    if (!loc) return false;

    // Set experience/money gains based on class
    let classType: ClassType | undefined;
    switch (className) {
      case ClassType.computerScience:
        classType = UniversityClassType.computerScience;
        break;
      case ClassType.dataStructures:
        classType = UniversityClassType.dataStructures;
        break;
      case ClassType.networks:
        classType = UniversityClassType.networks;
        break;
      case ClassType.algorithms:
        classType = UniversityClassType.algorithms;
        break;
      case ClassType.management:
        classType = UniversityClassType.management;
        break;
      case ClassType.leadership:
        classType = UniversityClassType.leadership;
        break;
    }
    if (!classType) return false;

    this.startWork(
      new SleeveClassWork({
        classType: classType,
        location: loc,
      }),
    );
    return true;
  }

  /**
   * This function is only used in UI code for checking whether the "Manage Augmentations" button can be enabled. If you
   * want to check if the player can purchase a specific augmentation, you need to call canPurchaseAugmentation.
   */
  checkPreconditionsOfPurchasingAugmentations(): Result {
    if (Player.bitNodeOptions.disableSleeveExpAndAugmentation) {
      return {
        success: false,
        message: `The "Disable Sleeves' experience and augmentation" option was enabled. You cannot purchase augmentations for your sleeves.`,
      };
    }

    if (this.shock > 0) {
      return {
        success: false,
        message: `You must reduce the sleeve shock to 0. The current shock is ${formatSleeveShock(this.shock)}.`,
      };
    }

    return { success: true };
  }

  canPurchaseAugmentation(aug: Augmentation): Result {
    const checkingPreconditions = this.checkPreconditionsOfPurchasingAugmentations();
    if (!checkingPreconditions.success) {
      return checkingPreconditions;
    }

    if (!Player.canAfford(aug.baseCost)) {
      return {
        success: false,
        message: `You must have at least ${formatMoney(aug.baseCost)}.`,
      };
    }

    // Verify that this sleeve does not already have that augmentation.
    if (this.hasAugmentation(aug.name)) {
      return { success: false, message: `This sleeve already has "${aug.name}" augmentation.` };
    }

    // Verify that the augmentation is available for purchase.
    if (!this.findPurchasableAugs().includes(aug)) {
      return { success: false, message: `"${aug.name}" is not in the list of purchasable augmentations.` };
    }

    return { success: true };
  }

  purchaseAugmentation(aug: Augmentation): Result {
    const validationResult = this.canPurchaseAugmentation(aug);
    if (!validationResult.success) {
      return validationResult;
    }
    Player.loseMoney(aug.baseCost, "sleeves");
    this.installAugmentation(aug);
    return { success: true };
  }

  upgradeMemory(n: number): void {
    this.memory = Math.min(100, Math.round(this.memory + n));
  }

  /**
   * Start work for one of the player's companies
   * Returns boolean indicating success
   */
  workForCompany(companyName: CompanyName): boolean {
    const companyPositionName = Player.jobs[companyName];
    if (!companyPositionName) return false;

    this.startWork(new SleeveCompanyWork(companyName));
    return true;
  }

  workForFaction(factionName: FactionName, workType: FactionWorkType): boolean {
    const faction = Factions[factionName];
    const factionInfo = faction.getInfo();

    switch (workType) {
      case FactionWorkType.field:
        if (!factionInfo.offerFieldWork) return false;
        break;
      case FactionWorkType.hacking:
        if (!factionInfo.offerHackingWork) return false;
        break;
      case FactionWorkType.security:
        if (!factionInfo.offerSecurityWork) return false;
        break;
    }

    this.startWork(
      new SleeveFactionWork({
        factionWorkType: workType,
        factionName: factionName,
      }),
    );

    return true;
  }

  /** Begin a gym workout task */
  workoutAtGym(gymName: string, stat: GymType): boolean {
    // Check that the sleeve is in the right city
    let loc: LocationName | undefined;
    switch (gymName) {
      case LocationName.AevumCrushFitnessGym: {
        if (this.city !== CityName.Aevum) return false;
        loc = LocationName.AevumCrushFitnessGym;
        break;
      }
      case LocationName.AevumSnapFitnessGym: {
        if (this.city !== CityName.Aevum) return false;
        loc = LocationName.AevumSnapFitnessGym;
        break;
      }
      case LocationName.Sector12IronGym: {
        if (this.city !== CityName.Sector12) return false;
        loc = LocationName.Sector12IronGym;
        break;
      }
      case LocationName.Sector12PowerhouseGym: {
        if (this.city !== CityName.Sector12) return false;
        loc = LocationName.Sector12PowerhouseGym;
        break;
      }
      case LocationName.VolhavenMilleniumFitnessGym: {
        if (this.city !== CityName.Volhaven) return false;
        loc = LocationName.VolhavenMilleniumFitnessGym;
        break;
      }
    }
    if (!loc) return false;

    this.startWork(
      new SleeveClassWork({
        classType: stat,
        location: loc,
      }),
    );

    return true;
  }

  /** Begin a bladeburner task */
  bladeburner(action: string, contract?: string): boolean {
    if (!Player.bladeburner) return false;
    switch (action) {
      case BladeburnerGeneralActionName.Training:
        this.startWork(
          new SleeveBladeburnerWork({
            actionId: { type: BladeburnerActionType.General, name: BladeburnerGeneralActionName.Training },
          }),
        );
        return true;
      case BladeburnerGeneralActionName.FieldAnalysis:
        this.startWork(
          new SleeveBladeburnerWork({
            actionId: { type: BladeburnerActionType.General, name: BladeburnerGeneralActionName.FieldAnalysis },
          }),
        );
        return true;
      case BladeburnerGeneralActionName.Recruitment:
        this.startWork(
          new SleeveBladeburnerWork({
            actionId: { type: BladeburnerActionType.General, name: BladeburnerGeneralActionName.Recruitment },
          }),
        );
        return true;
      case BladeburnerGeneralActionName.Diplomacy:
        this.startWork(
          new SleeveBladeburnerWork({
            actionId: { type: BladeburnerActionType.General, name: BladeburnerGeneralActionName.Diplomacy },
          }),
        );
        return true;
      case BladeburnerGeneralActionName.HyperbolicRegen:
        this.startWork(
          new SleeveBladeburnerWork({
            actionId: { type: BladeburnerActionType.General, name: BladeburnerGeneralActionName.HyperbolicRegen },
          }),
        );
        return true;
      case SpecialBladeburnerActionTypeForSleeve.InfiltrateSynthoids:
        this.startWork(new SleeveInfiltrateWork());
        return true;
      case SpecialBladeburnerActionTypeForSleeve.SupportMainSleeve:
        this.startWork(new SleeveSupportWork());
        return true;
      case SpecialBladeburnerActionTypeForSleeve.TakeOnContracts:
        if (!getEnumHelper("BladeburnerContractName").isMember(contract)) return false;
        this.startWork(
          new SleeveBladeburnerWork({ actionId: { type: BladeburnerActionType.Contract, name: contract } }),
        );
        return true;
    }
    return false;
  }

  travel(cityName: CityName): boolean {
    if (!super.travel(cityName)) {
      return false;
    }
    this.stopWork();
    return true;
  }

  travelCostMoneySource(): MoneySource {
    return "sleeves";
  }

  /** Sleeves are immortal, but we damage them for max hp so they get shocked */
  kill() {
    return this.takeDamage(this.hp.max);
  }

  takeDamage(amt: number): boolean {
    if (typeof amt !== "number" || Number.isNaN(amt) || amt < 0) {
      console.warn(`Sleeve.takeDamage() called with invalid argument: ${amt}`);
      return false;
    }

    this.hp.current -= amt;
    if (this.hp.current <= 0) {
      this.shock = Math.min(100, this.shock + 0.5);
      this.hp.current = this.hp.max;
      return true;
    } else {
      return false;
    }
  }

  whoAmI(): string {
    return "Sleeve";
  }

  /** Custom load handling */
  static jsonReviver(value: IReviverValue): Sleeve {
    if (!isObject(value.data)) {
      return null as unknown as Sleeve;
    }
    const sleeve = new Sleeve();
    const sleeveRecord = sleeve as unknown as Record<string, unknown>;
    for (const [key, val] of Object.entries(value.data)) {
      if (
        val === undefined ||
        key === "__proto__" ||
        key === "constructor" ||
        key === "prototype" ||
        key === "jsonReplacer" ||
        key === "toJSON" ||
        typeof sleeveRecord[key] === "function"
      ) {
        continue;
      }
      sleeveRecord[key] = val;
    }
    sleeve.hp = sanitizeSleeveHp(sleeve.hp);
    sleeve.exp = sanitizeSleeveExp(sleeve.exp);
    sleeve.skills = sanitizeSleeveSkills(sleeve.skills);
    sleeve.mults = sanitizeSleeveMultipliers(sleeve.mults);
    sleeve.persistentIntelligenceData = sanitizeSleevePersistentIntelligenceData(sleeve.persistentIntelligenceData);

    if (!getEnumHelper("CityName").isMember(sleeve.city)) {
      sleeve.city = CityName.Sector12;
    }
    if (
      typeof sleeve.memory !== "number" ||
      !Number.isFinite(sleeve.memory) ||
      sleeve.memory < 1 ||
      sleeve.memory > 100
    ) {
      sleeve.memory = 1;
    }
    if (typeof sleeve.shock !== "number" || !Number.isFinite(sleeve.shock) || sleeve.shock < 0 || sleeve.shock > 100) {
      sleeve.shock = 100;
    } else if (sleeve.shock === 0) {
      sleeve.shock = 0;
    }
    if (typeof sleeve.sync !== "number" || !Number.isFinite(sleeve.sync) || sleeve.sync < 0 || sleeve.sync > 100) {
      sleeve.sync = 1;
    } else if (sleeve.sync === 0) {
      sleeve.sync = 0;
    }
    if (typeof sleeve.storedCycles !== "number" || !Number.isFinite(sleeve.storedCycles) || sleeve.storedCycles < 0) {
      sleeve.storedCycles = 0;
    } else if (sleeve.storedCycles === 0) {
      sleeve.storedCycles = 0;
    }

    if (sleeve.currentWork !== null && !(sleeve.currentWork instanceof SleeveBaseWork)) {
      sleeve.currentWork = null;
    }

    // Remove any invalid aug names or corrupt entries on game load
    sleeve.augmentations = sanitizeSleeveAugmentations(sleeve.augmentations);
    sleeve.queuedAugmentations = sanitizeSleeveAugmentations(sleeve.queuedAugmentations);

    return sleeve;
  }

  static includedKeys = makeSerializable("Sleeve", Sleeve);
}
