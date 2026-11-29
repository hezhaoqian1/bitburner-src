import { ClassType, LocationName, UniversityClassType } from "@enums";
import { makeSerializable } from "../../../utils/GenericReviver";
import { Generic_fromJSON, type IReviverValue } from "../../../utils/JSONReviver";
import { applySleeveGains, SleeveBaseWork, SleeveWorkType } from "./Work";
import { Classes } from "../../../Work/ClassWork";
import { calculateClassEarnings } from "../../../Work/Formulas";
import { Sleeve } from "../Sleeve";
import { scaleWorkStats, WorkStats } from "../../../Work/WorkStats";
import { Locations } from "../../../Locations/Locations";
import { isMember } from "../../../utils/EnumHelper";
import { assertObject } from "../../../utils/TypeAssertion";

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
    assertObject(value.data);
    const work = Generic_fromJSON(SleeveClassWork, value.data, SleeveClassWork.includedKeys);
    if (typeof work.classType !== "string" || !Object.hasOwn(Classes, work.classType)) {
      work.classType = UniversityClassType.computerScience;
    }
    if (typeof work.location !== "string" || !Object.hasOwn(Locations, work.location)) {
      work.location = LocationName.Sector12RothmanUniversity;
    }
    return work;
  }

  static includedKeys = makeSerializable("SleeveClassWork", SleeveClassWork);
}
