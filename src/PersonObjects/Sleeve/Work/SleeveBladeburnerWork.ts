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
import { assertObject } from "../../../utils/TypeAssertion";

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
    if (!Number.isFinite(this.cyclesWorked) || this.cyclesWorked < 0) {
      this.cyclesWorked = 0;
    }
    this.cyclesWorked += cycles;
    if (this.actionId.type === BladeburnerActionType.Contract) {
      const action = Player.bladeburner.getActionObject(this.actionId);
      if (action.count < 1) return sleeve.stopWork();
    }

    let needed = this.cyclesNeeded(sleeve);
    while (Number.isFinite(needed) && needed > 0 && this.cyclesWorked >= needed) {
      if (this.actionId.type === BladeburnerActionType.Contract) {
        const action = Player.bladeburner.getActionObject(this.actionId);
        if (action.count < 1) return sleeve.stopWork();
      }
      const retValue = Player.bladeburner.completeAction(sleeve, this.actionId, false);
      applySleeveGains(sleeve, scaleWorkStats(retValue, sleeve.shockBonus(), false));

      this.tasksCompleted++;
      this.cyclesWorked -= needed;
      this.resolveNextCompletion();
      needed = this.cyclesNeeded(sleeve);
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
    assertObject(value.data);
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
    work.actionId = validActionId;
    if (typeof work.cyclesWorked !== "number" || !Number.isFinite(work.cyclesWorked) || work.cyclesWorked < 0) {
      work.cyclesWorked = 0;
    }
    if (typeof work.tasksCompleted !== "number" || !Number.isFinite(work.tasksCompleted) || work.tasksCompleted < 0) {
      work.tasksCompleted = 0;
    }
    return work;
  }

  static includedKeys = makeSerializable("SleeveBladeburnerWork", SleeveBladeburnerWork);
}
