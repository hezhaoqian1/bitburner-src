/** Augmentation-related methods for the Player class (PlayerObject) */
import { calculateEntropy } from "../Grafting/EntropyAccumulation";
import { staneksGift } from "../../CotMG/Helper";
import { updateGoMults } from "../../Go/effects/effect";

import type { PlayerObject } from "./PlayerObject";

export function applyEntropy(this: PlayerObject, stacks = 1): void {
  // Save the current HP ratio.
  const rawRatio = this.hp.max > 0 ? this.hp.current / this.hp.max : 1;
  const currentHpRatio = Number.isFinite(rawRatio) && rawRatio >= 0 ? Math.min(rawRatio, 1) : 1;
  const safeStacks = Number.isFinite(stacks) && stacks >= 0 ? stacks : 0;

  // Re-apply all multipliers
  this.reapplyAllAugmentations();
  this.reapplyAllSourceFiles();

  this.mults = calculateEntropy(safeStacks);
  staneksGift.updateMults();
  updateGoMults();

  /**
   * The ratio of (hp.current / hp.max) may be wrong after multiple function calls above. We need to recalculate
   * hp.current based on the saved value.
   */
  const nextHp = this.hp.max > 0 ? Math.round(this.hp.max * currentHpRatio) : 0;
  this.hp.current = Number.isFinite(nextHp) && nextHp >= 0 ? nextHp : 0;
}
