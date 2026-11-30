import { Player } from "@player";
import { makeSerializable } from "../../../utils/GenericReviver";
import { type IReviverValue } from "../../../utils/JSONReviver";
import { assertObject } from "../../../utils/TypeAssertion";
import { SleeveBaseWork, SleeveWorkType } from "./Work";

export const isSleeveSupportWork = (w: SleeveBaseWork | null): w is SleeveSupportWork =>
  w !== null && w.type === SleeveWorkType.SUPPORT;

export class SleeveSupportWork extends SleeveBaseWork {
  type: SleeveWorkType.SUPPORT = SleeveWorkType.SUPPORT;
  constructor(registerSupport = true) {
    super();
    if (registerSupport) {
      Player.bladeburner?.sleeveSupport(true);
    }
  }

  process(): void {}

  finish(): void {
    Player.bladeburner?.sleeveSupport(false);
    super.resolveNextCompletion();
  }

  APICopy() {
    return {
      type: SleeveWorkType.SUPPORT as const,
      nextCompletion: this.nextCompletion,
    };
  }

  static jsonReviver(value: IReviverValue): SleeveSupportWork {
    assertObject(value.data);
    // Saved Bladeburner._teamSize already includes supporting sleeves; do not mutate live Player on deserialize.
    return new SleeveSupportWork(false);
  }

  static includedKeys = makeSerializable("SleeveSupportWork", SleeveSupportWork);
}
