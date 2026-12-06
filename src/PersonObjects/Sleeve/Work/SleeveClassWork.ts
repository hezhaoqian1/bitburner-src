import { ClassType, LocationName, LocationType, UniversityClassType } from "@enums";
import { makeSerializable } from "../../../utils/GenericReviver";
import { Generic_fromJSON, type IReviverValue } from "../../../utils/JSONReviver";
import { applySleeveGains, SleeveBaseWork, SleeveWorkType } from "./Work";
import { Classes } from "../../../Work/ClassWork";
import { calculateClassEarnings } from "../../../Work/Formulas";
import { Sleeve } from "../Sleeve";
import { scaleWorkStats, WorkStats } from "../../../Work/WorkStats";
import { Locations } from "../../../Locations/Locations";
import { getEnumHelper, isMember } from "../../../utils/EnumHelper";
import { isObject } from "../../../utils/TypeAssertion";
import { invalidWork } from "../../../Work/InvalidWork";

export const isSleeveClassWork = (w: SleeveBaseWork | null): w is SleeveClassWork =>
  w !== null && w.type === SleeveWorkType.CLASS;

interface ClassWorkParams {
  classType: ClassType;
  location: LocationName;
}

export class SleeveClassWork extends SleeveBaseWork {
  type: SleeveWorkType.CLASS = SleeveWorkType.CLASS;
  classType: ClassType;
  location: LocationName;

  constructor(params?: ClassWorkParams) {
    super();
    this.classType = params?.classType ?? UniversityClassType.computerScience;
    this.location = params?.location ?? LocationName.Sector12RothmanUniversity;
  }

  calculateRates(sleeve: Sleeve): WorkStats {
    return scaleWorkStats(calculateClassEarnings(sleeve, this.classType, this.location), sleeve.shockBonus(), false);
  }

  isGym(): boolean {
    return isMember("GymType", this.classType);
  }

  process(sleeve: Sleeve, cycles: number) {
    const rate = this.calculateRates(sleeve);
    applySleeveGains(sleeve, rate, cycles);
  }

  APICopy() {
    return {
      type: SleeveWorkType.CLASS as const,
      classType: this.classType,
      location: this.location,
      nextCompletion: this.nextCompletion,
    };
  }
  /** Custom load handling */
  static jsonReviver(value: IReviverValue): SleeveClassWork {
    if (!isObject(value.data)) return invalidWork();
    const work = Generic_fromJSON(SleeveClassWork, value.data, SleeveClassWork.includedKeys);
    work.type = SleeveWorkType.CLASS;
    const rawClassType: unknown = work.classType;
    const resolvedClassType =
      typeof rawClassType === "string"
        ? getEnumHelper("UniversityClassType").getMember(rawClassType, { fuzzy: true }) ??
          getEnumHelper("GymType").getMember(rawClassType, { fuzzy: true })
        : undefined;
    work.classType =
      resolvedClassType !== undefined && Object.hasOwn(Classes, resolvedClassType)
        ? resolvedClassType
        : UniversityClassType.computerScience;
    const requiredLocationType = work.isGym() ? LocationType.Gym : LocationType.University;
    const resolvedLocation = getEnumHelper("LocationName").getMember(work.location, { fuzzy: true });
    if (
      resolvedLocation !== undefined &&
      Object.hasOwn(Locations, resolvedLocation) &&
      Locations[resolvedLocation].types.includes(requiredLocationType)
    ) {
      work.location = resolvedLocation;
    } else {
      work.location = work.isGym() ? LocationName.Sector12PowerhouseGym : LocationName.Sector12RothmanUniversity;
    }
    return work;
  }

  static includedKeys = makeSerializable("SleeveClassWork", SleeveClassWork);
}
