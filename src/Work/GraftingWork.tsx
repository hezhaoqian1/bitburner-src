import React from "react";
import { CONSTANTS } from "../Constants";
import { AugmentationName } from "@enums";
import { GraftableAugmentations } from "../PersonObjects/Grafting/ui/GraftingRoot";
import { Player } from "@player";
import { PlayerBaseWork, WorkType, sanitizeNonNegativeWorkNumber, sanitizePlayerBaseWork } from "./Work";
import { invalidWork } from "./InvalidWork";
import { graftingIntBonus } from "../PersonObjects/Grafting/GraftingHelpers";
import { applyAugmentation } from "../Augmentation/AugmentationHelpers";
import { dialogBoxCreate } from "../ui/React/DialogBox";
import { makeSerializable } from "../utils/GenericReviver";
import { Generic_fromJSON, type IReviverValue } from "../utils/JSONReviver";
import { isMember } from "../utils/EnumHelper";
import { isObject } from "../utils/TypeAssertion";
import { GraftableAugmentation } from "../PersonObjects/Grafting/GraftableAugmentation";
import { Augmentations } from "../Augmentation/Augmentations";

export const isGraftingWork = (w: PlayerBaseWork | null): w is GraftingWork =>
  w !== null && w.type === WorkType.GRAFTING;

interface GraftingWorkParams {
  augmentation: AugmentationName;
  singularity: boolean;
}

export class GraftingWork extends PlayerBaseWork {
  augmentation: AugmentationName;
  unitCompleted: number;
  unitRate: number;

  constructor(params?: GraftingWorkParams) {
    super(WorkType.GRAFTING, params?.singularity ?? true);
    this.unitCompleted = 0;
    this.unitRate = 0;
    this.augmentation = params?.augmentation ?? AugmentationName.Targeting1;
    const gAugs = GraftableAugmentations();
    if (params) Player.loseMoney(gAugs[this.augmentation].cost, "augmentations");
  }

  unitNeeded(): number {
    return new GraftableAugmentation(Augmentations[this.augmentation]).time;
  }

  process(cycles: number): boolean {
    if (!Number.isFinite(cycles) || cycles <= 0) {
      return false;
    }
    if (!Number.isFinite(this.cyclesWorked) || this.cyclesWorked < 0) {
      this.cyclesWorked = 0;
    }
    if (!Number.isFinite(this.unitCompleted) || this.unitCompleted < 0) {
      this.unitCompleted = 0;
    }
    const focusBonus = Player.focusPenalty();
    const rawRate = CONSTANTS.MilliPerCycle * graftingIntBonus() * focusBonus;
    this.unitRate = Number.isFinite(rawRate) && rawRate > 0 ? rawRate : 0;
    const needed = this.unitNeeded();
    let effectiveCycles = cycles;
    if (this.unitRate > 0 && Number.isFinite(needed)) {
      const remainingUnits = Math.max(0, needed - this.unitCompleted);
      const cyclesToComplete = Math.ceil(remainingUnits / this.unitRate);
      if (Number.isFinite(cyclesToComplete)) {
        effectiveCycles = Math.min(cycles, cyclesToComplete);
        // Handle 1-ULP IEEE-754 underflow when player had spare offline cycles:
        if (effectiveCycles < cycles && this.unitCompleted + this.unitRate * effectiveCycles < needed) {
          effectiveCycles += 1;
        }
      }
    }
    this.cyclesWorked = Math.min(Number.MAX_SAFE_INTEGER, this.cyclesWorked + effectiveCycles);
    const addedUnits = this.unitRate * effectiveCycles;
    if (Number.isFinite(addedUnits) && addedUnits > 0) {
      this.unitCompleted = Math.min(Number.MAX_VALUE, this.unitCompleted + addedUnits);
    } else if (!Number.isFinite(addedUnits) && this.unitRate > 0) {
      this.unitCompleted = Number.MAX_VALUE;
    }
    return this.unitCompleted >= needed;
  }

  finish(cancelled: boolean, suppressDialog?: boolean): void {
    const augName = this.augmentation;
    if (!cancelled) {
      const alreadyInstalled = Player.hasAugmentation(augName, true);
      if (!alreadyInstalled) {
        applyAugmentation({ name: augName, level: 1 });
      }

      // Remove this augmentation from the list of queued augmentations.
      for (let i = 0; i < Player.queuedAugmentations.length; ++i) {
        if (Player.queuedAugmentations[i].name === augName) {
          Player.queuedAugmentations.splice(i, 1);
          break;
        }
      }

      if (!alreadyInstalled && !Player.hasAugmentation(AugmentationName.CongruityImplant, true)) {
        Player.entropy += 1;
        Player.applyEntropy(Player.entropy);
      }

      if (!alreadyInstalled && !this.singularity && !suppressDialog) {
        dialogBoxCreate(
          <>
            You've finished grafting {augName}.<br />
            The augmentation has been applied to your body
            {Player.hasAugmentation(AugmentationName.CongruityImplant, true) ? "." : ", but you feel a bit off."}
          </>,
        );
      }
    } else if (cancelled && !this.singularity && !suppressDialog) {
      dialogBoxCreate(
        <>
          You cancelled the grafting of {augName}.
          <br />
          Your money was not returned to you.
        </>,
      );
    }

    // Intelligence gain
    if (!cancelled) {
      Player.gainIntelligenceExp(
        (CONSTANTS.IntelligenceGraftBaseExpGain * this.cyclesWorked * CONSTANTS.MilliPerCycle) / 10000,
      );
    }

    this.resolveNextCompletion();
  }

  APICopy() {
    return {
      type: WorkType.GRAFTING as const,
      cyclesWorked: this.cyclesWorked,
      augmentation: this.augmentation,
      nextCompletion: this.nextCompletion,
    };
  }

  /** Custom load handling */
  static jsonReviver(value: IReviverValue): GraftingWork {
    if (!isObject(value.data)) return invalidWork();
    const work = Generic_fromJSON(GraftingWork, value.data, GraftingWork.includedKeys);
    if (!isMember("AugmentationName", work.augmentation) || !Object.hasOwn(Augmentations, work.augmentation)) {
      return invalidWork();
    }
    sanitizePlayerBaseWork(work, WorkType.GRAFTING, true);
    work.unitCompleted = sanitizeNonNegativeWorkNumber(work.unitCompleted);
    work.unitRate = sanitizeNonNegativeWorkNumber(work.unitRate);
    return work;
  }

  static includedKeys = makeSerializable("GraftingWork", GraftingWork);
}
