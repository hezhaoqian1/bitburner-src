import { Player } from "@player";
import { Generic_fromJSON, type IReviverValue } from "../../../utils/JSONReviver";
import { makeSerializable } from "../../../utils/GenericReviver";
import { isObject } from "../../../utils/TypeAssertion";
import { invalidWork } from "../../../Work/InvalidWork";
import { MAX_WORK_CYCLES, sanitizeNonNegativeWorkNumber } from "../../../Work/Work";
import { Sleeve } from "../Sleeve";
import { SleeveBaseWork, SleeveWorkType } from "./Work";
import { CONSTANTS } from "../../../Constants";

const infiltrateCycles = 60000 / CONSTANTS.MilliPerCycle;
const MAX_SLEEVE_INFILTRATE_LOOP_ITERATIONS = 10_000;

export const isSleeveInfiltrateWork = (w: SleeveBaseWork | null): w is SleeveInfiltrateWork =>
  w !== null && w.type === SleeveWorkType.INFILTRATE;

export class SleeveInfiltrateWork extends SleeveBaseWork {
  type: SleeveWorkType.INFILTRATE = SleeveWorkType.INFILTRATE;
  cyclesWorked = 0;

  cyclesNeeded(): number {
    return infiltrateCycles;
  }

  process(sleeve: Sleeve, cycles: number) {
    if (!Player.bladeburner) return sleeve.stopWork();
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
    let iterations = 0;
    while (this.cyclesWorked >= needed && iterations < MAX_SLEEVE_INFILTRATE_LOOP_ITERATIONS) {
      const prevCyclesWorked = this.cyclesWorked;
      const nextCyclesWorked = prevCyclesWorked - needed;
      Player.bladeburner.infiltrateSynthoidCommunities();
      this.resolveNextCompletion();
      iterations++;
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
      type: SleeveWorkType.INFILTRATE as const,
      cyclesWorked: this.cyclesWorked,
      cyclesNeeded: this.cyclesNeeded(),
      nextCompletion: this.nextCompletion,
    };
  }

  static jsonReviver(value: IReviverValue): SleeveInfiltrateWork {
    if (!isObject(value.data)) return invalidWork();
    const work = Generic_fromJSON(SleeveInfiltrateWork, value.data, SleeveInfiltrateWork.includedKeys);
    work.type = SleeveWorkType.INFILTRATE;
    work.cyclesWorked = sanitizeNonNegativeWorkNumber(work.cyclesWorked, MAX_WORK_CYCLES);
    return work;
  }

  static includedKeys = makeSerializable("SleeveInfiltrateWork", SleeveInfiltrateWork);
}
