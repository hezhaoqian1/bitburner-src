import { currentNodeMults } from "../BitNode/BitNodeMultipliers";
import { Crime } from "../Crime/Crime";
import { newWorkStats, WorkStats } from "./WorkStats";
import { Person as IPerson } from "@nsdefs";
import { CONSTANTS } from "../Constants";
import { ClassType, FactionWorkType, LocationName } from "@enums";
import {
  getFactionFieldWorkRepGain,
  getFactionSecurityWorkRepGain,
  getHackingWorkRepGain,
} from "../PersonObjects/formulas/reputation";
import { Locations } from "../Locations/Locations";
import { Location } from "../Locations/Location";
import { Player } from "@player";
import { Class, Classes } from "./ClassWork";
import { Server } from "../Server/Server";
import { GetServer } from "../Server/AllServers";
import { serverMetadata } from "../Server/data/servers";
import { Company } from "../Company/Company";
import { CompanyPosition } from "../Company/CompanyPosition";
import { isMember } from "../utils/EnumHelper";
import { getMultiplierFromCharisma } from "../DarkNet/api/DarknetEngineApi";

function safeNonNegFactor(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function finalizeNonNeg(raw: number): number {
  if (Number.isNaN(raw) || raw <= 0) {
    return 0;
  }
  return Number.isFinite(raw) ? raw : Number.MAX_VALUE;
}

function safeScaledStat(first: number, second: number, third: number): number {
  const safeFirst = safeNonNegFactor(first);
  const safeSecond = safeNonNegFactor(second);
  const safeThird = safeNonNegFactor(third);
  if (safeFirst === 0 || safeSecond === 0 || safeThird === 0) {
    return 0;
  }
  return finalizeNonNeg(safeFirst * safeSecond * safeThird);
}

export function processWorkStats(person: IPerson, workStats: WorkStats): WorkStats {
  // "person" can be a normal object that the player passes to NS APIs, so we cannot use `person instanceof Sleeve`.
  if (Player.bitNodeOptions.disableSleeveExpAndAugmentation && "shock" in person) {
    workStats.hackExp = 0;
    workStats.strExp = 0;
    workStats.defExp = 0;
    workStats.dexExp = 0;
    workStats.agiExp = 0;
    workStats.chaExp = 0;
    workStats.intExp = 0;
  }
  return workStats;
}

const gameCPS = 1000 / CONSTANTS.MilliPerCycle; // 5 cycles per second
export const FactionWorkStats: Record<FactionWorkType, WorkStats> = {
  [FactionWorkType.hacking]: newWorkStats({ hackExp: 2 }),
  [FactionWorkType.field]: newWorkStats({
    hackExp: 1,
    strExp: 1,
    defExp: 1,
    dexExp: 1,
    agiExp: 1,
    chaExp: 1,
  }),
  [FactionWorkType.security]: newWorkStats({
    hackExp: 0.5,
    strExp: 1.5,
    defExp: 1.5,
    dexExp: 1.5,
    agiExp: 1.5,
  }),
};

export function calculateCrimeWorkStats(person: IPerson, crime: Crime): WorkStats {
  const crimeBaseMoney = safeNonNegFactor(crime.money);
  const crimeMoneyMult = safeNonNegFactor(person.mults.crime_money);
  const nodeMoneyMult = safeNonNegFactor(currentNodeMults.CrimeMoney);
  const money =
    crimeBaseMoney > 0 && crimeMoneyMult > 0 && nodeMoneyMult > 0
      ? finalizeNonNeg(crimeBaseMoney * (crimeMoneyMult * nodeMoneyMult))
      : 0;
  const expScale = safeNonNegFactor(currentNodeMults.CrimeExpGain);
  const gains = newWorkStats({
    money,
    hackExp: safeScaledStat(crime.hacking_exp, person.mults.hacking_exp, expScale),
    strExp: safeScaledStat(crime.strength_exp, person.mults.strength_exp, expScale),
    defExp: safeScaledStat(crime.defense_exp, person.mults.defense_exp, expScale),
    dexExp: safeScaledStat(crime.dexterity_exp, person.mults.dexterity_exp, expScale),
    agiExp: safeScaledStat(crime.agility_exp, person.mults.agility_exp, expScale),
    chaExp: safeScaledStat(crime.charisma_exp, person.mults.charisma_exp, expScale),
    intExp: safeScaledStat(crime.intelligence_exp, 1, expScale),
  });
  return processWorkStats(person, gains);
}

/** @returns faction rep rate per cycle */
export const calculateFactionRep = (person: IPerson, type: FactionWorkType, favor: number): number => {
  const repFormulas = {
    [FactionWorkType.hacking]: getHackingWorkRepGain,
    [FactionWorkType.field]: getFactionFieldWorkRepGain,
    [FactionWorkType.security]: getFactionSecurityWorkRepGain,
  };
  return repFormulas[type](person, favor);
};

/** @returns per-cycle WorkStats */
export function calculateFactionExp(person: IPerson, type: FactionWorkType): WorkStats {
  const base = FactionWorkStats[type];
  const nodeExpGain = safeNonNegFactor(currentNodeMults.FactionWorkExpGain);
  const expScale = nodeExpGain > 0 ? nodeExpGain / gameCPS : 0;
  return processWorkStats(
    person,
    newWorkStats({
      hackExp: safeScaledStat(base.hackExp, person.mults.hacking_exp, expScale),
      strExp: safeScaledStat(base.strExp, person.mults.strength_exp, expScale),
      defExp: safeScaledStat(base.defExp, person.mults.defense_exp, expScale),
      dexExp: safeScaledStat(base.dexExp, person.mults.dexterity_exp, expScale),
      agiExp: safeScaledStat(base.agiExp, person.mults.agility_exp, expScale),
      chaExp: safeScaledStat(base.chaExp, person.mults.charisma_exp, expScale),
      intExp: safeScaledStat(base.intExp, 1, expScale),
    }),
  );
}

/** Calculate cost for a class */
export function calculateCost(classInfo: Class, location: Location): number {
  const serverMeta = serverMetadata.find((s) => s.specialName === location.name);
  const server = GetServer(serverMeta ? serverMeta.hostname : "");
  const discount = (server as Server)?.backdoorInstalled ? 0.9 : 1;
  return classInfo.earnings.money * location.costMult * discount;
}

/** @returns per-cycle WorkStats */
export function calculateClassEarnings(person: IPerson, type: ClassType, locationName: LocationName): WorkStats {
  const hashManager = Player.hashManager;
  const classInfo = Classes[type];
  const location = Locations[locationName];

  const hashMult = isMember("GymType", type) ? hashManager.getTrainingMult() : hashManager.getStudyMult();
  const locExpMult = safeNonNegFactor(location.expMult);
  const safeHashMult = safeNonNegFactor(hashMult);
  const expScale = locExpMult > 0 && safeHashMult > 0 ? finalizeNonNeg((locExpMult / gameCPS) * safeHashMult) : 0;

  const base = classInfo.earnings;
  const earnings = newWorkStats({
    money: calculateCost(classInfo, location) / gameCPS,
    hackExp: safeScaledStat(base.hackExp, expScale, person.mults.hacking_exp),
    strExp: safeScaledStat(base.strExp, expScale, person.mults.strength_exp),
    defExp: safeScaledStat(base.defExp, expScale, person.mults.defense_exp),
    dexExp: safeScaledStat(base.dexExp, expScale, person.mults.dexterity_exp),
    agiExp: safeScaledStat(base.agiExp, expScale, person.mults.agility_exp),
    chaExp: safeScaledStat(base.chaExp, expScale, person.mults.charisma_exp),
    intExp: safeScaledStat(base.intExp, expScale, 1),
  });
  return processWorkStats(person, earnings);
}

/** @returns per-cycle WorkStats */
export const calculateCompanyWorkStats = (
  worker: IPerson,
  company: Company,
  companyPosition: CompanyPosition,
  favor: number,
): WorkStats => {
  // If player has SF-11, calculate salary multiplier from favor
  const favorMult = !Number.isFinite(favor) ? 1 : Math.max(0, 1 + favor / 100);
  const bn11Mult = Player.activeSourceFileLvl(11) > 0 ? favorMult : 1;
  const sf15Mult = Player.activeSourceFileLvl(15) > 1 ? getMultiplierFromCharisma(1.5) : 1;

  const baseSalary = safeNonNegFactor(companyPosition.baseSalary);
  const salaryMult = safeNonNegFactor(company.salaryMultiplier);
  const safeBn11Mult = safeNonNegFactor(bn11Mult);
  const nodeMoneyMult = safeNonNegFactor(currentNodeMults.CompanyWorkMoney);
  const workMoneyMult = safeNonNegFactor(worker.mults.work_money);
  const safeSf15Mult = safeNonNegFactor(sf15Mult);
  const money =
    baseSalary > 0 && salaryMult > 0 && safeBn11Mult > 0 && nodeMoneyMult > 0 && workMoneyMult > 0 && safeSf15Mult > 0
      ? finalizeNonNeg(baseSalary * salaryMult * safeBn11Mult * nodeMoneyMult * (workMoneyMult * safeSf15Mult))
      : 0;

  const companyExpMult = safeNonNegFactor(company.expMultiplier);
  const nodeExpMult = safeNonNegFactor(currentNodeMults.CompanyWorkExpGain);
  const expScale = companyExpMult > 0 && nodeExpMult > 0 ? finalizeNonNeg(companyExpMult * nodeExpMult) : 0;

  const jobPerformance = safeNonNegFactor(companyPosition.calculateJobPerformance(worker));
  const companyRepMult = safeNonNegFactor(worker.mults.company_rep);
  const safeFavorMult = safeNonNegFactor(favorMult);
  const nodeRepMult = safeNonNegFactor(currentNodeMults.CompanyWorkRepGain);
  const reputation =
    jobPerformance > 0 && companyRepMult > 0 && safeFavorMult > 0 && nodeRepMult > 0 && safeSf15Mult > 0
      ? finalizeNonNeg(jobPerformance * companyRepMult * safeFavorMult * nodeRepMult * safeSf15Mult)
      : 0;

  const gains = newWorkStats({
    money,
    reputation,
    hackExp: safeScaledStat(companyPosition.hackingExpGain, worker.mults.hacking_exp, expScale),
    strExp: safeScaledStat(companyPosition.strengthExpGain, worker.mults.strength_exp, expScale),
    defExp: safeScaledStat(companyPosition.defenseExpGain, worker.mults.defense_exp, expScale),
    dexExp: safeScaledStat(companyPosition.dexterityExpGain, worker.mults.dexterity_exp, expScale),
    agiExp: safeScaledStat(companyPosition.agilityExpGain, worker.mults.agility_exp, expScale),
    chaExp: safeScaledStat(companyPosition.charismaExpGain, worker.mults.charisma_exp, expScale),
  });

  return processWorkStats(worker, gains);
};
