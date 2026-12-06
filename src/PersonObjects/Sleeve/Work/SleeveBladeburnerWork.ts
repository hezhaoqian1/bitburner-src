import type { Sleeve } from "../Sleeve";
import type { ActionIdFor } from "../../../Bladeburner/Types";
import type { GeneralAction } from "../../../Bladeburner/Actions/GeneralAction";
import type { Contract } from "../../../Bladeburner/Actions/Contract";
import { Player } from "@player";
import { BladeburnerActionType, BladeburnerGeneralActionName } from "@enums";
import { Generic_fromJSON, type IReviverValue } from "../../../utils/JSONReviver";
import { makeSerializable } from "../../../utils/GenericReviver";
import { applySleeveGains, SleeveBaseWork, SleeveWorkType } from "./Work";
import { CONSTANTS } from "../../../Constants";
import { scaleWorkStats } from "../../../Work/WorkStats";
import { loadActionIdentifier } from "../../../Bladeburner/utils/loadActionIdentifier";
import { invalidWork } from "../../../Work/InvalidWork";
import { MAX_WORK_CYCLES, sanitizeNonNegativeWorkNumber } from "../../../Work/Work";
import { isObject } from "../../../utils/TypeAssertion";

const MAX_SLEEVE_BLADEBURNER_LOOP_ITERATIONS = 10_000;

interface SleeveBladeburnerWorkParams {
  actionId:
    | (ActionIdFor<GeneralAction> & {
        name: Exclude<BladeburnerGeneralActionName, BladeburnerGeneralActionName.InciteViolence>;
      })
    | ActionIdFor<Contract>;
}

export const isSleeveBladeburnerWork = (w: SleeveBaseWork | null): w is SleeveBladeburnerWork =>
  w?.type === SleeveWorkType.BLADEBURNER;

export class SleeveBladeburnerWork extends SleeveBaseWork {
  type: SleeveWorkType.BLADEBURNER = SleeveWorkType.BLADEBURNER;
  tasksCompleted = 0;
  cyclesWorked = 0;
  actionId:
    | (ActionIdFor<GeneralAction> & {
        name: Exclude<BladeburnerGeneralActionName, BladeburnerGeneralActionName.InciteViolence>;
      })
    | ActionIdFor<Contract>;

  constructor(params?: SleeveBladeburnerWorkParams) {
    super();
    this.actionId = params?.actionId ?? {
      type: BladeburnerActionType.General,
      name: BladeburnerGeneralActionName.FieldAnalysis,
    };
  }

  cyclesNeeded(sleeve: Sleeve): number {
    if (!Player.bladeburner) return Infinity;
    const action = Player.bladeburner.getActionObject(this.actionId);
    const timeInMs = action.getActionTime(Player.bladeburner, sleeve) * 1000;
    return timeInMs / CONSTANTS.MilliPerCycle;
  }

  process(sleeve: Sleeve, cycles: number) {
    if (!Player.bladeburner) return sleeve.stopWork();
    if (!Number.isFinite(cycles) || cycles <= 0) return;
    cycles = Math.min(cycles, MAX_WORK_CYCLES);
    if (!Number.isFinite(this.cyclesWorked) || this.cyclesWorked < 0) {
      this.cyclesWorked = 0;
    }
    this.cyclesWorked += cycles;
    if (!Number.isFinite(this.cyclesWorked)) {
      this.cyclesWorked = 0;
      return;
    }
    if (this.actionId.type === BladeburnerActionType.Contract) {
      const action = Player.bladeburner.getActionObject(this.actionId);
      if (action.count < 1) return sleeve.stopWork();
    }

    let needed = this.cyclesNeeded(sleeve);
    let iterations = 0;
    while (
      Number.isFinite(needed) &&
      needed > 0 &&
      this.cyclesWorked >= needed &&
      iterations < MAX_SLEEVE_BLADEBURNER_LOOP_ITERATIONS
    ) {
      if (this.actionId.type === BladeburnerActionType.Contract) {
        const action = Player.bladeburner.getActionObject(this.actionId);
        if (action.count < 1) return sleeve.stopWork();
      }
      const prevCyclesWorked = this.cyclesWorked;
      const retValue = Player.bladeburner.completeAction(sleeve, this.actionId, false);
      applySleeveGains(sleeve, scaleWorkStats(retValue, sleeve.shockBonus(), false));

      this.tasksCompleted++;
      const nextCyclesWorked = prevCyclesWorked - needed;
      iterations++;
      this.resolveNextCompletion();
      if (!Number.isFinite(nextCyclesWorked) || nextCyclesWorked >= prevCyclesWorked) {
        this.cyclesWorked = 0;
        break;
      }
      this.cyclesWorked = nextCyclesWorked;
      needed = this.cyclesNeeded(sleeve);
    }
    if (Number.isFinite(needed) && needed > 0 && this.cyclesWorked >= needed) {
      const remainder = this.cyclesWorked % needed;
      this.cyclesWorked = Number.isFinite(remainder) && remainder >= 0 ? remainder : 0;
    }
  }

  APICopy(sleeve: Sleeve) {
    return {
      type: SleeveWorkType.BLADEBURNER as const,
      actionType: this.actionId.type,
      actionName: this.actionId.name,
      tasksCompleted: this.tasksCompleted,
      cyclesWorked: this.cyclesWorked,
      cyclesNeeded: this.cyclesNeeded(sleeve),
      nextCompletion: this.nextCompletion,
    };
  }

  /** Custom load handling */
  static jsonReviver(value: IReviverValue): SleeveBladeburnerWork {
    if (!isObject(value.data)) return invalidWork();
    let actionId = loadActionIdentifier(value.data?.actionId);
    if (!actionId) {
      /**
       * In pre-v2.6.1 versions, "name" and "type" of actionId are saved directly in "actionName" and "actionType", not
       * in the actionId object.
       */
      if (!value.data["actionName"]) {
        return invalidWork();
      }
      actionId = loadActionIdentifier({ name: value.data["actionName"], type: value.data["actionType"] });
      if (!actionId) {
        return invalidWork();
      }
    }
    let validActionId: SleeveBladeburnerWork["actionId"];
    if (actionId.type === BladeburnerActionType.Contract) {
      validActionId = actionId;
    } else if (
      actionId.type === BladeburnerActionType.General &&
      actionId.name !== BladeburnerGeneralActionName.InciteViolence
    ) {
      validActionId = { type: actionId.type, name: actionId.name };
    } else {
      return invalidWork();
    }
    const work = Generic_fromJSON(SleeveBladeburnerWork, value.data, SleeveBladeburnerWork.includedKeys);
    work.type = SleeveWorkType.BLADEBURNER;
    work.actionId = validActionId;
    work.cyclesWorked = sanitizeNonNegativeWorkNumber(work.cyclesWorked, MAX_WORK_CYCLES);
    work.tasksCompleted = sanitizeNonNegativeWorkNumber(work.tasksCompleted);
    return work;
  }

  static includedKeys = makeSerializable("SleeveBladeburnerWork", SleeveBladeburnerWork);
}
