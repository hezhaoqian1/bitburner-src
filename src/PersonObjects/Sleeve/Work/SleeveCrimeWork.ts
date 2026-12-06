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
import { MAX_WORK_CYCLES, sanitizeNonNegativeWorkNumber } from "../../../Work/Work";
import { getEnumHelper } from "../../../utils/EnumHelper";
import { isObject } from "../../../utils/TypeAssertion";
import { invalidWork } from "../../../Work/InvalidWork";

const MAX_SLEEVE_CRIME_LOOP_ITERATIONS = 1_296_000;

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
    cycles = Math.min(cycles, MAX_WORK_CYCLES);
    const needed = this.cyclesNeeded();
    if (!Number.isFinite(needed) || needed <= 0) return;
    if (!Number.isFinite(this.cyclesWorked) || this.cyclesWorked < 0) {
      this.cyclesWorked = 0;
    }
    this.cyclesWorked += cycles;
    if (!Number.isFinite(this.cyclesWorked)) {
      this.cyclesWorked = 0;
      return;
    }
    if (this.cyclesWorked < needed) return;

    const maxIterations = Math.min(
      MAX_SLEEVE_CRIME_LOOP_ITERATIONS,
      Math.max(1, Math.ceil((MAX_WORK_CYCLES + needed) / needed)),
    );
    let iterations = 0;
    while (this.cyclesWorked >= needed && iterations < maxIterations) {
      const crime = this.getCrime();
      if (!crime) return;
      const prevCyclesWorked = this.cyclesWorked;
      const gains = this.getExp(sleeve);
      const success = Math.random() < crime.successRate(sleeve);
      if (success) {
        Player.karma -= crime.karma * sleeve.syncBonus();
        Player.numPeopleKilled += crime.kills;
      } else gains.money = 0;
      applySleeveGains(sleeve, gains, success ? 1 : 0.25);
      this.tasksCompleted++;
      const nextCyclesWorked = prevCyclesWorked - needed;
      iterations++;
      this.resolveNextCompletion();
      if (!Number.isFinite(nextCyclesWorked) || nextCyclesWorked >= prevCyclesWorked) {
        this.cyclesWorked = 0;
        break;
      }
      this.cyclesWorked = nextCyclesWorked;
    }
    if (this.cyclesWorked >= needed) {
      const remainder = this.cyclesWorked % needed;
      this.cyclesWorked = Number.isFinite(remainder) && remainder >= 0 ? remainder : 0;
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
    if (!isObject(value.data)) return invalidWork();
    const crimeWork = Generic_fromJSON(SleeveCrimeWork, value.data, SleeveCrimeWork.includedKeys);
    crimeWork.type = SleeveWorkType.CRIME;
    const resolvedCrime = getEnumHelper("CrimeType").getMember(crimeWork.crimeType, { alwaysMatch: true });
    crimeWork.crimeType = Object.hasOwn(Crimes, resolvedCrime) ? resolvedCrime : CrimeType.shoplift;
    crimeWork.cyclesWorked = sanitizeNonNegativeWorkNumber(crimeWork.cyclesWorked, MAX_WORK_CYCLES);
    crimeWork.tasksCompleted = sanitizeNonNegativeWorkNumber(crimeWork.tasksCompleted);
    return crimeWork;
  }

  static includedKeys = makeSerializable("SleeveCrimeWork", SleeveCrimeWork);
}
