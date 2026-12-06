import { Fragment, FragmentById } from "./Fragment";
import { normalizeFragmentRotation } from "./Helper";
import { makeSerializable } from "../utils/GenericReviver";
import { Generic_fromJSON, type IReviverValue, isReviverObject } from "../utils/JSONReviver";

export interface IActiveFragmentParams {
  x: number;
  y: number;
  rotation: number;
  fragment: Fragment;
}

export class ActiveFragment {
  id: number;
  highestCharge: number;
  numCharge: number;
  rotation: number;
  x: number;
  y: number;

  constructor(params?: IActiveFragmentParams) {
    if (params) {
      this.id = params.fragment.id;
      this.x = params.x;
      this.y = params.y;
      this.highestCharge = 0;
      this.numCharge = 0;
      this.rotation = params.rotation;
    } else {
      this.id = -1;
      this.x = -1;
      this.y = -1;
      this.highestCharge = 0;
      this.numCharge = 0;
      this.rotation = 0;
    }
  }

  collide(other: ActiveFragment): boolean {
    const thisFragment = this.fragment();
    const otherFragment = other.fragment();
    // These 2 variables converts 'this' local coordinates to world to other local.
    const dx: number = other.x - this.x;
    const dy: number = other.y - this.y;
    const fragSize = Math.max(thisFragment.shape.length, thisFragment.shape[0].length);
    for (let j = 0; j < fragSize; j++) {
      for (let i = 0; i < fragSize; i++) {
        if (thisFragment.fullAt(i, j, this.rotation) && otherFragment.fullAt(i - dx, j - dy, other.rotation))
          return true;
      }
    }

    return false;
  }

  fragment(): Fragment {
    const fragment = FragmentById(this.id);
    if (fragment === null) throw new Error("ActiveFragment id refers to unknown Fragment.");
    return fragment;
  }

  fullAt(worldX: number, worldY: number): boolean {
    return this.fragment().fullAt(worldX - this.x, worldY - this.y, this.rotation);
  }

  neighbors(): number[][] {
    return this.fragment()
      .neighbors(this.rotation)
      .map((cell) => [this.x + cell[0], this.y + cell[1]]);
  }

  copy(): ActiveFragment {
    return Object.assign({}, this);
  }

  static jsonReviver(value: IReviverValue): ActiveFragment {
    if (!isReviverObject(value.data)) {
      return null as unknown as ActiveFragment;
    }
    const af = Generic_fromJSON(ActiveFragment, value.data, ActiveFragment.includedKeys);
    af.id = typeof af.id === "number" && Number.isInteger(af.id) ? (af.id === 0 ? 0 : af.id) : -1;
    af.x = typeof af.x === "number" && Number.isInteger(af.x) ? (af.x === 0 ? 0 : af.x) : -1;
    af.y = typeof af.y === "number" && Number.isInteger(af.y) ? (af.y === 0 ? 0 : af.y) : -1;
    af.rotation = normalizeFragmentRotation(af.rotation);
    af.highestCharge =
      typeof af.highestCharge === "number" && Number.isFinite(af.highestCharge) && af.highestCharge >= 0
        ? af.highestCharge === 0
          ? 0
          : af.highestCharge
        : 0;
    af.numCharge =
      typeof af.numCharge === "number" && Number.isFinite(af.numCharge) && af.numCharge >= 0
        ? af.numCharge === 0
          ? 0
          : af.numCharge
        : 0;
    return af;
  }

  static includedKeys = makeSerializable("ActiveFragment", ActiveFragment);
}
