import { Player } from "@player";
import { Generic_fromJSON, type IReviverValue } from "../../../utils/JSONReviver";
import { makeSerializable } from "../../../utils/GenericReviver";
import { Sleeve } from "../Sleeve";
import { applySleeveGains, SleeveBaseWork, SleeveWorkType } from "./Work";
import { CrimeType } from "@enums";
import { Crimes } from "../../../Crime/Crimes";
import { Crime } from "../../../Crime/Crime";
import { scaleWorkStats, WorkStats } from "../../../Work/WorkStats";
import { CONSTANTS } from "../../../Constants";
import { calculateCrimeWorkStats } from "../../../Work/Formulas";

export const isSleeveCrimeWork = (w: SleeveBaseWork | null): w is SleeveCrimeWork =>
  w !== null && w.type === SleeveWorkType.CRIME;

export class SleeveCrimeWork extends SleeveBaseWork {
  type: SleeveWorkType.CRIME = SleeveWorkType.CRIME;
  crimeType: CrimeType;
  tasksCompleted = 0;
  cyclesWorked = 0;
  constructor(crimeType?: CrimeType) {
    super();
    this.crimeType = crimeType ?? CrimeType.shoplift;
  }

  getCrime(): Crime {
    return Crimes[this.crimeType];
  }

  getExp(sleeve: Sleeve): WorkStats {
    return scaleWorkStats(calculateCrimeWorkStats(sleeve, this.getCrime()), sleeve.shockBonus(), false);
  }

  cyclesNeeded(): number {
    const crime = this.getCrime();
    return crime ? crime.time / CONSTANTS.MilliPerCycle : Infinity;
  }

  process(sleeve: Sleeve, cycles: number) {
    if (!Number.isFinite(cycles) || cycles <= 0) return;
    cycles = Math.min(cycles, 12960000);
    const needed = this.cyclesNeeded();
    if (!Number.isFinite(needed) || needed <= 0) return;
    if (!Number.isFinite(this.cyclesWorked) || this.cyclesWorked < 0) {
      this.cyclesWorked = 0;
    }
    this.cyclesWorked += cycles;
    if (this.cyclesWorked < needed) return;

    while (this.cyclesWorked >= needed) {
      const crime = this.getCrime();
      if (!crime) return;
      const gains = this.getExp(sleeve);
      const success = Math.random() < crime.successRate(sleeve);
      if (success) {
        Player.karma -= crime.karma * sleeve.syncBonus();
        Player.numPeopleKilled += crime.kills;
      } else gains.money = 0;
      applySleeveGains(sleeve, gains, success ? 1 : 0.25);
      this.tasksCompleted++;
      this.cyclesWorked -= needed;
      this.resolveNextCompletion();
    }
  }

  APICopy() {
    return {
      type: SleeveWorkType.CRIME as const,
      crimeType: this.crimeType,
      tasksCompleted: this.tasksCompleted,
      cyclesWorked: this.cyclesWorked,
      cyclesNeeded: this.cyclesNeeded(),
      nextCompletion: this.nextCompletion,
    };
  }

  /** Custom load handling */
  static jsonReviver(value: IReviverValue): SleeveCrimeWork {
    const crimeWork = Generic_fromJSON(SleeveCrimeWork, value.data, SleeveCrimeWork.includedKeys);
    if (typeof crimeWork.crimeType !== "string" || !Object.hasOwn(Crimes, crimeWork.crimeType)) {
      crimeWork.crimeType = CrimeType.shoplift;
    }
    if (
      typeof crimeWork.cyclesWorked !== "number" ||
      !Number.isFinite(crimeWork.cyclesWorked) ||
      crimeWork.cyclesWorked < 0
    ) {
      crimeWork.cyclesWorked = 0;
    }
    if (
      typeof crimeWork.tasksCompleted !== "number" ||
      !Number.isFinite(crimeWork.tasksCompleted) ||
      crimeWork.tasksCompleted < 0
    ) {
      crimeWork.tasksCompleted = 0;
    }
    return crimeWork;
  }

  static includedKeys = makeSerializable("SleeveCrimeWork", SleeveCrimeWork);
}
