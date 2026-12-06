/**
 * TODO unplanned
 * Add police clashes
 * balance point to keep them from running out of control
 */
import type { PromisePair } from "../Types/Promises";

import { Factions } from "../Faction/Factions";

import { dialogBoxCreate } from "../ui/React/DialogBox";
import { makeSerializable } from "../utils/GenericReviver";
import { Generic_fromJSON, type IReviverValue } from "../utils/JSONReviver";
import { isObject } from "../utils/TypeAssertion";

import { exceptionAlert } from "../utils/helpers/exceptionAlert";
import { getRandomIntInclusive } from "../utils/helpers/getRandomIntInclusive";

import { GangMemberUpgrade } from "./GangMemberUpgrade";
import { GangConstants } from "./data/Constants";
import { GangMemberTasks } from "./GangMemberTasks";
import { IAscensionResult } from "./IAscensionResult";

import { AllGangs, getClashWinChance, getDefaultAllGangs, sanitizeAllGangsData } from "./AllGangs";
import { GangMember } from "./GangMember";

import { WorkerScript } from "../Netscript/WorkerScript";
import { Player } from "@player";
import { PowerMultiplier } from "./data/power";
import { FactionName, GangTaskNameEnum } from "@enums";
import { CONSTANTS } from "../Constants";
import { calculateReputationGain } from "./formulas/formulas";
import type { GangTaskName } from "@nsdefs";
import { getRecordKeys } from "../Types/Record";

export enum RecruitmentResult {
  Success = "Success",
  EmptyName = "Member name cannot be an empty string",
  DuplicatedName = "This name was used",
  ExceedMaxNumber = "Your gang recruited maximum number of members",
  NotEnoughRespect = "Your gang does not have enough respect to recruit more members",
}

export const GangPromise: PromisePair<number> = { promise: null, resolve: null };

export function resetGangPromise(): void {
  GangPromise.promise = null;
  GangPromise.resolve = null;
}

export class Gang {
  facName: FactionName;
  members: GangMember[];
  wanted: number;
  respect: number;

  isHackingGang: boolean;

  /** Respect gain rate, per cycle */
  respectGainRate: number;
  /** Wanted level gain rate, per cycle */
  wantedGainRate: number;
  /** Money gain rate, per cycle */
  moneyGainRate: number;

  storedCycles: number;

  storedTerritoryAndPowerCycles: number;

  territoryClashChance: number;
  territoryWarfareEngaged: boolean;

  notifyMemberDeath: boolean;

  constructor(facName = FactionName.SlumSnakes, hacking = false) {
    this.facName = facName;
    this.members = [];
    this.wanted = 1;
    this.respect = 1;

    this.isHackingGang = hacking;

    this.respectGainRate = 0;
    this.wantedGainRate = 0;
    this.moneyGainRate = 0;

    // When processing gains, this stores the number of cycles until some
    // limit is reached, and then calculates and applies the gains only at that limit
    this.storedCycles = 0;

    // Separate variable to keep track of cycles for Territory + Power gang, which
    // happens on a slower "clock" than normal processing
    this.storedTerritoryAndPowerCycles = 0;

    this.territoryClashChance = 0;
    this.territoryWarfareEngaged = false;

    this.notifyMemberDeath = true;
  }

  getPower(): number {
    const entry = Object.hasOwn(AllGangs, this.facName) ? AllGangs[this.facName] : undefined;
    const power = entry?.power;
    return typeof power === "number" && Number.isFinite(power) && power >= 0 ? power : 1;
  }

  getTerritory(): number {
    const entry = Object.hasOwn(AllGangs, this.facName) ? AllGangs[this.facName] : undefined;
    const territory = entry?.territory;
    return typeof territory === "number" && Number.isFinite(territory) && territory >= 0 ? territory : 0;
  }

  /** Main process function called by the engine loop every game cycle */
  process(numCycles = 1): void {
    if (!Number.isFinite(numCycles) || numCycles <= 0) return;
    if (!Number.isFinite(this.storedCycles) || this.storedCycles < 0) {
      this.storedCycles = 0;
    }
    this.storedCycles += numCycles;
    if (this.storedCycles < GangConstants.minCyclesToProcess) return;

    // Calculate how many cycles to actually process.
    const cycles = Math.min(this.storedCycles, GangConstants.maxCyclesToProcess);

    try {
      this.processGains(cycles);
      this.processExperienceGains(cycles);
      this.processTerritoryAndPowerGains(cycles);
      this.storedCycles -= cycles;
    } catch (e: unknown) {
      exceptionAlert(e, true);
    }

    // Handle "nextUpdate" resolver after this update
    if (GangPromise.resolve) {
      GangPromise.resolve(cycles * CONSTANTS.MilliPerCycle);
      GangPromise.resolve = null;
      GangPromise.promise = null;
    }
  }

  /** Process respect/wanted/money gains
   * @param numCycles The number of cycles to process. */
  processGains(numCycles: number): void {
    let moneyGainPerCycle = 0;
    let wantedLevelGainPerCycle = 0;
    let respectGainsTotal = 0;
    /** Number of members performing actions that lower wanted level */
    let justice = 0;

    for (const member of this.members) {
      respectGainsTotal += member.earnRespect(numCycles, this);
      moneyGainPerCycle += member.calculateMoneyGain(this);
      wantedLevelGainPerCycle += member.calculateWantedLevelGain(this);
      if (member.getTask().baseWanted < 0) justice++;
    }

    this.respectGainRate = respectGainsTotal / numCycles;
    this.wantedGainRate = wantedLevelGainPerCycle;
    this.moneyGainRate = moneyGainPerCycle;
    this.respect += respectGainsTotal;

    // Faction reputation gains is respect gain divided by some constant
    const gangFaction = Factions[this.facName];
    if (!gangFaction) {
      dialogBoxCreate(
        "ERROR: Could not get Faction associates with your gang. This is a bug, please report to game dev",
      );
      throw new Error("Could not find the faction associated with this gang.");
    }

    gangFaction.playerReputation += calculateReputationGain(
      respectGainsTotal,
      gangFaction.favor,
      Player.mults.faction_rep,
    );

    if (this.wanted !== 1 || wantedLevelGainPerCycle >= 0) {
      const oldWanted = this.wanted;
      const newWanted = oldWanted + wantedLevelGainPerCycle * numCycles;
      // Allows recovery when wanted / respect ratio is too high
      this.wanted = newWanted * (1 - justice * 0.001);
      this.wantedGainRate = (this.wanted - oldWanted) / numCycles;
      // Prevent overflow
      if (this.wanted < 1 || (wantedLevelGainPerCycle <= 0 && this.wanted > oldWanted)) {
        this.wanted = 1;
      }
    }
    Player.gainMoney(moneyGainPerCycle * numCycles, "gang");
  }

  /** Process Territory and Power
   * @param numCycles The number of cycles to process. */
  processTerritoryAndPowerGains(numCycles: number): void {
    function calculateTerritoryGain(winGang: string, loseGang: string): number {
      const winPower = AllGangs[winGang].power;
      const losePower = AllGangs[loseGang].power;
      let powerBonus = 1;
      if (Number.isFinite(winPower) && Number.isFinite(losePower) && winPower > 0 && losePower > 0) {
        powerBonus = Math.max(1, 1 + Math.log(winPower / losePower) / Math.log(50));
      }
      const gains = Math.min(AllGangs[loseGang].territory, powerBonus * 0.0001 * (Math.random() + 0.5));
      return Number.isFinite(gains) && gains > 0 ? gains : 0;
    }

    this.storedTerritoryAndPowerCycles += numCycles;
    if (this.storedTerritoryAndPowerCycles < GangConstants.CyclesPerTerritoryAndPowerUpdate) return;
    this.storedTerritoryAndPowerCycles -= GangConstants.CyclesPerTerritoryAndPowerUpdate;

    // Process power first
    const gangName = this.facName;
    for (const name of Object.keys(AllGangs)) {
      if (Object.hasOwn(AllGangs, name)) {
        if (!Number.isFinite(AllGangs[name].power) || AllGangs[name].power < 0) {
          AllGangs[name].power = 0;
        }
        if (name == gangName) {
          const playerPowerGain = this.calculatePower();
          if (Number.isFinite(playerPowerGain) && playerPowerGain > 0) {
            AllGangs[name].power += playerPowerGain;
          }
        } else {
          // All NPC gangs get random power gains
          const gainRoll = Math.random();
          if (gainRoll < 0.5) {
            // Multiplicative gain (50% chance)
            // This is capped per cycle, to prevent it from getting out of control
            const multiplicativeGain = AllGangs[name].power * 0.005;
            AllGangs[name].power += Math.min(0.85, Math.max(0, multiplicativeGain));
          } else {
            // Additive gain (50% chance)
            const powerMult = PowerMultiplier[name];
            if (powerMult === undefined) throw new Error("Should not be undefined");
            const clampedTerritory = Number.isFinite(AllGangs[name].territory)
              ? Math.min(1, Math.max(0, AllGangs[name].territory))
              : 0;
            const additiveGain = 0.75 * gainRoll * clampedTerritory * powerMult;
            AllGangs[name].power += additiveGain;
          }
        }
      }
    }

    // Determine if territory should be processed
    if (this.territoryWarfareEngaged) {
      this.territoryClashChance = 1;
    } else if (this.territoryClashChance > 0) {
      // Engagement turned off, but still a positive clash chance. So there's
      // still a chance of clashing but it slowly goes down over time
      this.territoryClashChance = Math.max(0, this.territoryClashChance - 0.01);
    }

    // Heal corrupted out-of-bounds or non-positive total territory before territory clash processing
    const preClashEntries = Object.values(AllGangs);
    let preClashTotal = 0;
    let hasCorruptTerritory = false;
    for (const g of preClashEntries) {
      if (!Number.isFinite(g.territory) || g.territory < 0 || g.territory > 1) {
        hasCorruptTerritory = true;
        break;
      }
      preClashTotal += g.territory;
    }
    if (hasCorruptTerritory || !Number.isFinite(preClashTotal) || preClashTotal <= 0) {
      sanitizeAllGangsData(AllGangs);
    }

    // Then process territory
    const gangs = GangConstants.Names.filter((g) => AllGangs[g].territory > 0 || g === gangName);
    if (gangs.length > 1) {
      for (let i = 0; i < gangs.length; ++i) {
        const others = gangs.filter((e) => {
          return e !== gangs[i];
        });
        const other = getRandomIntInclusive(0, others.length - 1);

        const thisGang = gangs[i];
        const otherGang = others[other];

        // If either of the gangs involved in this clash is the player, determine
        // whether to skip or process it using the clash chance
        if (thisGang === gangName || otherGang === gangName) {
          if (!(Math.random() < this.territoryClashChance)) continue;
        }

        if (Math.random() < getClashWinChance(thisGang, otherGang)) {
          if (AllGangs[otherGang].territory <= 0) continue;
          const territoryGain = calculateTerritoryGain(thisGang, otherGang);
          AllGangs[thisGang].territory += territoryGain;
          AllGangs[otherGang].territory -= territoryGain;
          if (thisGang === gangName) {
            this.clash(true); // Player won
            AllGangs[otherGang].power *= 1 / 1.01;
          } else if (otherGang === gangName) {
            this.clash(false); // Player lost
          } else {
            AllGangs[otherGang].power *= 1 / 1.01;
          }
        } else {
          if (AllGangs[thisGang].territory <= 0) continue;
          const territoryGain = calculateTerritoryGain(otherGang, thisGang);
          AllGangs[thisGang].territory -= territoryGain;
          AllGangs[otherGang].territory += territoryGain;
          if (thisGang === gangName) {
            this.clash(false); // Player lost
          } else if (otherGang === gangName) {
            this.clash(true); // Player won
            AllGangs[thisGang].power *= 1 / 1.01;
          } else {
            AllGangs[thisGang].power *= 1 / 1.01;
          }
        }

        const allGangEntries = Object.values(AllGangs);
        let total = 0;
        for (const g of allGangEntries) {
          if (!Number.isFinite(g.territory) || g.territory < 0) {
            g.territory = 0;
          }
          total += g.territory;
        }
        if (Number.isFinite(total) && total > 0) {
          for (const g of allGangEntries) {
            g.territory /= total;
          }
        } else if (allGangEntries.length > 0) {
          const uniform = 1 / allGangEntries.length;
          for (const g of allGangEntries) {
            g.territory = uniform;
          }
        }
      }
    }
  }

  /** Process member experience gain
   * @param numCycles The number of cycles to process. */
  processExperienceGains(numCycles: number): void {
    for (const member of this.members) {
      member.gainExperience(numCycles);
      member.updateSkillLevels();
    }
  }

  clash(won = false): void {
    // Determine if a gang member should die
    let baseDeathChance = 0.01;
    if (won) baseDeathChance /= 2;
    // If the clash was lost, the player loses a small percentage of power
    else AllGangs[this.facName].power *= 1 / 1.008;

    // Deaths can only occur during X% of clashes
    if (Math.random() < 0.65) return;

    for (let i = this.members.length - 1; i >= 0; --i) {
      const member = this.members[i];

      // Only members assigned to Territory Warfare can die
      if (member.task !== GangTaskNameEnum.TerritoryWarfare) continue;

      // Chance to die is decreased based on defense
      const modifiedDeathChance = baseDeathChance / Math.pow(member.def, 0.6);
      if (Math.random() < modifiedDeathChance) {
        this.killMember(member);
      }
    }
  }

  canRecruitMember(): RecruitmentResult {
    if (this.members.length >= GangConstants.MaximumGangMembers) {
      return RecruitmentResult.ExceedMaxNumber;
    }
    if (this.respect < this.respectForNextRecruit()) {
      return RecruitmentResult.NotEnoughRespect;
    }
    return RecruitmentResult.Success;
  }

  /** @returns The respect threshold needed for the next member recruitment. Infinity if already at or above max members. */
  respectForNextRecruit(): number {
    if (this.members.length < GangConstants.numFreeMembers) return 0;
    if (this.members.length >= GangConstants.MaximumGangMembers) {
      return Infinity;
    }
    const exponent = this.members.length - GangConstants.numFreeMembers + 1;
    return Math.pow(GangConstants.recruitThresholdBase, exponent);
  }

  getRecruitsAvailable(): number {
    if (this.members.length >= GangConstants.MaximumGangMembers) {
      return 0;
    }
    const respect = Number.isNaN(this.respect) || this.respect < 0 ? 0 : this.respect;
    let recruits = 0;
    for (let nextIndex = this.members.length; nextIndex < GangConstants.MaximumGangMembers; nextIndex++) {
      const threshold =
        nextIndex < GangConstants.numFreeMembers
          ? 0
          : Math.pow(GangConstants.recruitThresholdBase, nextIndex - GangConstants.numFreeMembers + 1);
      if (respect >= threshold) {
        recruits++;
      } else {
        break;
      }
    }
    return recruits;
  }

  recruitMember(name: string): RecruitmentResult {
    if (name === "") {
      return RecruitmentResult.EmptyName;
    }

    const resultOfCheckingIfGangCanRecruitMember = this.canRecruitMember();
    if (resultOfCheckingIfGangCanRecruitMember !== RecruitmentResult.Success) {
      return resultOfCheckingIfGangCanRecruitMember;
    }

    // Check for already-existing names
    if (this.members.some((m) => m.name === name)) {
      return RecruitmentResult.DuplicatedName;
    }

    const member = new GangMember(name);
    this.members.push(member);
    return RecruitmentResult.Success;
  }

  // Money and Respect gains multiplied by this number (< 1)
  getWantedPenalty(): number {
    const rawRespect: unknown = this.respect;
    const rawWanted: unknown = this.wanted;
    const respect = typeof rawRespect === "number" && !Number.isNaN(rawRespect) && rawRespect >= 0 ? rawRespect : 0;
    const wanted = typeof rawWanted === "number" && !Number.isNaN(rawWanted) && rawWanted >= 0 ? rawWanted : 0;
    if (!Number.isFinite(respect)) {
      return Number.isFinite(wanted) ? 1 : 0.5;
    }
    if (!Number.isFinite(wanted)) {
      return 0;
    }
    const denom = respect + wanted;
    if (denom <= 0) {
      return 0;
    }
    if (!Number.isFinite(denom)) {
      const halfRespect = respect / 2;
      const halfWanted = wanted / 2;
      const halfDenom = halfRespect + halfWanted;
      return halfDenom > 0 && Number.isFinite(halfDenom) ? halfRespect / halfDenom : 0.5;
    }
    return respect / denom;
  }

  //Calculates power GAIN, which is added onto the Gang's existing power
  calculatePower(): number {
    let memberTotal = 0;
    for (let i = 0; i < this.members.length; ++i) {
      if (this.members[i].task !== GangTaskNameEnum.TerritoryWarfare) continue;
      memberTotal += this.members[i].calculatePower();
    }
    return 0.015 * Math.max(0.002, this.getTerritory()) * memberTotal;
  }

  private subtractRespect(lostRespect: number): void {
    const totalRespect = this.respect;
    if (Number.isNaN(totalRespect) || totalRespect <= 1) {
      this.respect = 1;
      return;
    }
    if (Number.isNaN(lostRespect) || lostRespect <= 0) {
      return;
    }
    if (!Number.isFinite(lostRespect)) {
      this.respect = 1;
      return;
    }
    const nextRespect = totalRespect - lostRespect;
    this.respect = Number.isNaN(nextRespect) ? 1 : Math.max(1, nextRespect);
  }

  killMember(member: GangMember): void {
    // Player loses a percentage of total respect, plus whatever respect that member has earned
    const totalRespect = this.respect;
    const lostRespect = 0.05 * totalRespect + member.earnedRespect;
    this.subtractRespect(lostRespect);

    for (let i = 0; i < this.members.length; ++i) {
      if (member.name === this.members[i].name) {
        this.members.splice(i, 1);
        break;
      }
    }

    // Notify of death
    if (this.notifyMemberDeath) {
      dialogBoxCreate(`${member.name} was killed in a gang clash! You lost ${lostRespect} respect`);
    }
  }

  ascendMember(member: GangMember, workerScript?: WorkerScript): IAscensionResult {
    try {
      const res = member.ascend();
      this.subtractRespect(res.respect);
      if (workerScript) {
        workerScript.log("gang.ascendMember", () => `Ascended Gang member ${member.name}`);
      }
      return res;
    } catch (e: unknown) {
      if (workerScript == null) {
        exceptionAlert(e);
      }
      throw e; // Re-throw, will be caught in the Netscript Function
    }
  }

  // Cost of upgrade gets cheaper as gang increases in respect + power
  getDiscount(): number {
    const rawPower = this.getPower();
    const rawRespect: unknown = this.respect;
    const power = typeof rawPower === "number" && Number.isFinite(rawPower) && rawPower >= 0 ? rawPower : 0;
    const respect = typeof rawRespect === "number" && Number.isFinite(rawRespect) && rawRespect >= 0 ? rawRespect : 0;

    const respectLinearFac = 5e6;
    const powerLinearFac = 1e6;
    const discount =
      Math.pow(respect, 0.01) + respect / respectLinearFac + Math.pow(power, 0.01) + power / powerLinearFac - 1;
    return Number.isFinite(discount) ? Math.max(1, discount) : 1;
  }

  /** Returns only valid tasks for this gang. Excludes 'Unassigned' */
  getAllTaskNames(): GangTaskName[] {
    return getRecordKeys(GangMemberTasks).filter((taskName) => {
      const task = GangMemberTasks[taskName];
      if (task === null) return false;
      // yes you need both checks
      return this.isHackingGang === task.isHacking || !this.isHackingGang === task.isCombat;
    });
  }

  getUpgradeCost(upg: GangMemberUpgrade | null): number {
    if (upg == null) {
      return Infinity;
    }
    return upg.cost / this.getDiscount();
  }

  static jsonReviver(value: IReviverValue): Gang {
    if (!isObject(value.data)) {
      return null as unknown as Gang;
    }
    const gang = Generic_fromJSON(Gang, value.data, Gang.includedKeys);
    const validFactions = getDefaultAllGangs();
    if (typeof gang.facName !== "string" || !Object.hasOwn(validFactions, gang.facName)) {
      gang.facName = FactionName.SlumSnakes;
    }
    const rawMembers: unknown = gang.members;
    gang.members = Array.isArray(rawMembers)
      ? rawMembers.filter((member): member is GangMember => member instanceof GangMember)
      : [];
    if (typeof gang.respect !== "number" || !Number.isFinite(gang.respect) || gang.respect < 1) {
      gang.respect = 1;
    }
    if (typeof gang.wanted !== "number" || !Number.isFinite(gang.wanted) || gang.wanted < 1) {
      gang.wanted = 1;
    }
    if (typeof gang.isHackingGang !== "boolean") {
      gang.isHackingGang = gang.facName === FactionName.NiteSec || gang.facName === FactionName.TheBlackHand;
    }
    if (typeof gang.respectGainRate !== "number" || !Number.isFinite(gang.respectGainRate)) {
      gang.respectGainRate = 0;
    }
    if (typeof gang.wantedGainRate !== "number" || !Number.isFinite(gang.wantedGainRate)) {
      gang.wantedGainRate = 0;
    }
    if (typeof gang.moneyGainRate !== "number" || !Number.isFinite(gang.moneyGainRate)) {
      gang.moneyGainRate = 0;
    }
    if (typeof gang.storedCycles !== "number" || !Number.isFinite(gang.storedCycles) || gang.storedCycles < 0) {
      gang.storedCycles = 0;
    }
    if (
      typeof gang.storedTerritoryAndPowerCycles !== "number" ||
      !Number.isFinite(gang.storedTerritoryAndPowerCycles) ||
      gang.storedTerritoryAndPowerCycles < 0
    ) {
      gang.storedTerritoryAndPowerCycles = 0;
    }
    if (typeof gang.territoryClashChance !== "number" || !Number.isFinite(gang.territoryClashChance)) {
      gang.territoryClashChance = 0;
    } else {
      gang.territoryClashChance = Math.min(1, Math.max(0, gang.territoryClashChance));
    }
    if (typeof gang.territoryWarfareEngaged !== "boolean") {
      gang.territoryWarfareEngaged = false;
    }
    if (typeof gang.notifyMemberDeath !== "boolean") {
      gang.notifyMemberDeath = true;
    }
    return gang;
  }

  static includedKeys = makeSerializable("Gang", Gang);
}
