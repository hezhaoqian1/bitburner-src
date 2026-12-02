import React from "react";
import { type IReviverValue, Generic_fromJSON } from "../utils/JSONReviver";
import { makeSerializable } from "../utils/GenericReviver";
import { CONSTANTS } from "../Constants";
import { formatExp } from "../ui/formatNumber";
import { ClassType, GymType, LocationName, LocationType, UniversityClassType } from "@enums";
import { dialogBoxCreate } from "../ui/React/DialogBox";
import { Money } from "../ui/React/Money";
import { convertTimeMsToTimeElapsedString } from "../utils/StringHelperFunctions";
import { Player } from "@player";
import { calculateClassEarnings as calculateClassEarningsRate } from "./Formulas";
import { PlayerBaseWork, WorkType, sanitizePlayerBaseWork } from "./Work";
import { applyWorkStats, newWorkStats, sumWorkStats, WorkStats } from "./WorkStats";
import { findEnumMember } from "../utils/helpers/enum";
import { getEnumHelper, isMember } from "../utils/EnumHelper";
import { isObject } from "../utils/TypeAssertion";
import { Locations } from "../Locations/Locations";
import { invalidWork } from "./InvalidWork";

export interface Class {
  type: ClassType;
  youAreCurrently: string;
  earnings: WorkStats;
}

export const Classes: Record<ClassType, Class> = {
  [UniversityClassType.computerScience]: {
    type: UniversityClassType.computerScience,
    youAreCurrently: `studying Computer Science`,
    earnings: newWorkStats({ hackExp: 0.5, intExp: 0.01 }),
  },
  [UniversityClassType.dataStructures]: {
    type: UniversityClassType.dataStructures,
    youAreCurrently: "taking a Data Structures course",
    earnings: newWorkStats({ money: -40, hackExp: 1, intExp: 0.01 }),
  },
  [UniversityClassType.networks]: {
    type: UniversityClassType.networks,
    youAreCurrently: "taking a Networks course",
    earnings: newWorkStats({ money: -80, hackExp: 2, intExp: 0.01 }),
  },
  [UniversityClassType.algorithms]: {
    type: UniversityClassType.algorithms,
    youAreCurrently: "taking an Algorithms course",
    earnings: newWorkStats({ money: -320, hackExp: 4, intExp: 0.01 }),
  },
  [UniversityClassType.management]: {
    type: UniversityClassType.management,
    youAreCurrently: "taking a Management course",
    earnings: newWorkStats({ money: -160, chaExp: 2, intExp: 0.01 }),
  },
  [UniversityClassType.leadership]: {
    type: UniversityClassType.leadership,
    youAreCurrently: "taking a Leadership course",
    earnings: newWorkStats({ money: -320, chaExp: 4, intExp: 0.01 }),
  },
  [GymType.strength]: {
    type: GymType.strength,
    youAreCurrently: "training your strength at a gym",
    earnings: newWorkStats({ money: -120, strExp: 1 }),
  },
  [GymType.defense]: {
    type: GymType.defense,
    youAreCurrently: "training your defense at a gym",
    earnings: newWorkStats({ money: -120, defExp: 1 }),
  },
  [GymType.dexterity]: {
    type: GymType.dexterity,
    youAreCurrently: "training your dexterity at a gym",
    earnings: newWorkStats({ money: -120, dexExp: 1 }),
  },
  [GymType.agility]: {
    type: GymType.agility,
    youAreCurrently: "training your agility at a gym",
    earnings: newWorkStats({ money: -120, agiExp: 1 }),
  },
};

interface ClassWorkParams {
  classType: ClassType;
  location: LocationName;
  singularity: boolean;
}

export const isClassWork = (w: PlayerBaseWork | null): w is ClassWork => w !== null && w.type === WorkType.CLASS;
export class ClassWork extends PlayerBaseWork {
  classType: ClassType;
  location: LocationName;
  earnings = newWorkStats();

  constructor(params?: ClassWorkParams) {
    super(WorkType.CLASS, params?.singularity ?? true);
    this.classType = params?.classType ?? UniversityClassType.computerScience;
    this.location = params?.location ?? LocationName.Sector12RothmanUniversity;
  }

  isGym(): boolean {
    return isMember("GymType", this.classType);
  }

  getClass(): Class {
    return Classes[this.classType];
  }

  calculateRates(): WorkStats {
    return calculateClassEarningsRate(Player, this.classType, this.location);
  }

  process(cycles: number): boolean {
    if (!Number.isFinite(cycles) || cycles <= 0) {
      return false;
    }
    if (!Number.isFinite(this.cyclesWorked) || this.cyclesWorked < 0) {
      this.cyclesWorked = 0;
    }
    this.cyclesWorked = Math.min(Number.MAX_SAFE_INTEGER, this.cyclesWorked + cycles);
    const rate = this.calculateRates();
    const earnings = applyWorkStats(Player, rate, cycles, "class");
    const nextEarnings = sumWorkStats(this.earnings, earnings);
    for (const key of Object.keys(nextEarnings) as (keyof WorkStats)[]) {
      if (!Number.isFinite(nextEarnings[key])) {
        nextEarnings[key] =
          nextEarnings[key] === Number.POSITIVE_INFINITY
            ? Number.MAX_VALUE
            : nextEarnings[key] === Number.NEGATIVE_INFINITY
            ? -Number.MAX_VALUE
            : 0;
      }
    }
    this.earnings = nextEarnings;
    return false;
  }

  finish(__cancelled: boolean, suppressDialog?: boolean): void {
    if (!this.singularity && !suppressDialog) {
      dialogBoxCreate(
        <>
          After {this.getClass().youAreCurrently} for{" "}
          {convertTimeMsToTimeElapsedString(this.cyclesWorked * CONSTANTS.MilliPerCycle)}, <br />
          you spent a total of <Money money={-this.earnings.money} />. <br />
          <br />
          You earned a total of: <br />
          {formatExp(this.earnings.hackExp)} hacking exp <br />
          {formatExp(this.earnings.strExp)} strength exp <br />
          {formatExp(this.earnings.defExp)} defense exp <br />
          {formatExp(this.earnings.dexExp)} dexterity exp <br />
          {formatExp(this.earnings.agiExp)} agility exp <br />
          {formatExp(this.earnings.chaExp)} charisma exp
          <br />
        </>,
      );
    }
    this.resolveNextCompletion();
  }

  APICopy() {
    return {
      type: WorkType.CLASS as const,
      cyclesWorked: this.cyclesWorked,
      classType: this.classType,
      location: this.location,
      nextCompletion: this.nextCompletion,
    };
  }

  /** Custom load handling */
  static jsonReviver(value: IReviverValue): ClassWork {
    if (!isObject(value.data)) {
      return invalidWork();
    }
    const classWork = Generic_fromJSON(ClassWork, value.data, ClassWork.includedKeys);
    sanitizePlayerBaseWork(classWork, WorkType.CLASS, true);
    const rawClassType: unknown = classWork.classType;
    classWork.classType =
      typeof rawClassType === "string"
        ? findEnumMember(UniversityClassType, rawClassType) ??
          findEnumMember(GymType, rawClassType) ??
          UniversityClassType.computerScience
        : UniversityClassType.computerScience;
    const requiredLocationType = classWork.isGym() ? LocationType.Gym : LocationType.University;
    const resolvedLocation = getEnumHelper("LocationName").getMember(classWork.location, { fuzzy: true });
    if (
      resolvedLocation !== undefined &&
      Object.hasOwn(Locations, resolvedLocation) &&
      Locations[resolvedLocation].types.includes(requiredLocationType)
    ) {
      classWork.location = resolvedLocation;
    } else {
      classWork.location = classWork.isGym()
        ? LocationName.Sector12PowerhouseGym
        : LocationName.Sector12RothmanUniversity;
    }
    const rawEarnings: unknown = classWork.earnings;
    const sanitizedEarnings = newWorkStats();
    if (isObject(rawEarnings)) {
      for (const statKey of Object.keys(sanitizedEarnings) as (keyof WorkStats)[]) {
        const val = Object.hasOwn(rawEarnings, statKey) ? rawEarnings[statKey] : undefined;
        if (typeof val === "number" && Number.isFinite(val)) {
          sanitizedEarnings[statKey] = val === 0 ? 0 : val;
        }
      }
    }
    classWork.earnings = sanitizedEarnings;
    return classWork;
  }

  static includedKeys = makeSerializable("ClassWork", ClassWork);
}
