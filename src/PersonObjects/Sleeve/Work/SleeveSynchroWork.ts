import { Player } from "@player";
import { makeSerializable } from "../../../utils/GenericReviver";
import type { IReviverValue } from "../../../utils/JSONReviver";
import { isObject } from "../../../utils/TypeAssertion";
import { invalidWork } from "../../../Work/InvalidWork";
import { Sleeve } from "../Sleeve";
import { SleeveBaseWork, SleeveWorkType } from "./Work";
import { calculateIntelligenceBonus } from "../../formulas/intelligence";

export const isSleeveSynchroWork = (w: SleeveBaseWork | null): w is SleeveSynchroWork =>
  w !== null && w.type === SleeveWorkType.SYNCHRO;

export class SleeveSynchroWork extends SleeveBaseWork {
  type: SleeveWorkType.SYNCHRO = SleeveWorkType.SYNCHRO;

  process(sleeve: Sleeve, cycles: number) {
    sleeve.sync = Math.min(
      100,
      sleeve.sync + calculateIntelligenceBonus(Player.skills.intelligence, 0.5) * 0.0002 * cycles,
    );
    if (sleeve.sync >= 100) sleeve.stopWork();
  }

  APICopy() {
    return {
      type: SleeveWorkType.SYNCHRO as const,
      nextCompletion: this.nextCompletion,
    };
  }

  /** Custom load handling */
  static jsonReviver(value: IReviverValue): SleeveSynchroWork {
    if (!isObject(value.data)) return invalidWork();
    return new SleeveSynchroWork();
  }

  static includedKeys = makeSerializable("SleeveSynchroWork", SleeveSynchroWork);
}
