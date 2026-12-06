import type { Corporation } from "./Corporation";
import type { Division } from "./Division";

import { Player } from "@player";
import { CorpMaterialName, CorpSmartSupplyOption } from "@nsdefs";
import { CityName, CorpUnlockName } from "@enums";
import { Material } from "./Material";
import { MaterialInfo } from "./MaterialInfo";
import { type IReviverValue, Generic_fromJSON, isReviverObject } from "../utils/JSONReviver";
import { makeSerializable } from "../utils/GenericReviver";
import { materialNames } from "./data/Constants";
import { createFullRecordFromEntries, getRecordEntries } from "../Types/Record";

interface IConstructorParams {
  division: Division;
  loc: CityName;
  size: number;
}

export class Warehouse {
  // Warehouse's level, which affects its maximum size
  level = 1;

  // City that this Warehouse is in
  city = CityName.Sector12;

  // Map of Materials held by this Warehouse
  materials = createFullRecordFromEntries(materialNames.map((matName) => [matName, new Material({ name: matName })]));

  // Maximum amount warehouse can hold
  size = 0;

  // Amount of space currently used by warehouse
  sizeUsed = 0;

  // Whether Smart Supply is enabled for this Industry (the Industry that this Warehouse is for)
  smartSupplyEnabled = false;

  // Decide if smart supply should use the amount of materials imported into account when deciding on the amount to buy.
  smartSupplyOptions = createFullRecordFromEntries<CorpMaterialName, CorpSmartSupplyOption>(
    materialNames.map((matName) => [matName, "leftovers"]),
  );

  // Stores the amount of product to be produced. Used for Smart Supply unlock.
  // The production tracked by smart supply is always based on the previous cycle,
  // so it will always trail the "true" production by 1 cycle
  smartSupplyStore = 0;

  constructor(params: IConstructorParams | null = null) {
    const corp = Player.corporation;
    if (!corp || params === null) return;
    this.city = params.loc;
    this.size = params.size;
    this.updateSize(corp, params.division);

    // Default smart supply to being enabled if the upgrade is unlocked
    if (corp.unlocks.has(CorpUnlockName.SmartSupply)) {
      this.smartSupplyEnabled = true;
    }
  }

  // Re-calculate how much space is being used by this Warehouse
  updateMaterialSizeUsed(): void {
    this.sizeUsed = 0;
    for (const [matName, mat] of getRecordEntries(this.materials)) {
      this.sizeUsed += mat.stored * MaterialInfo[matName].size;
    }
    if (this.sizeUsed > this.size) {
      console.warn(
        `Warehouse size used greater than capacity, something went wrong. sizeUsed: ${this.sizeUsed}. size: ${this.size}`,
        this,
      );
    }
  }

  updateSize(corporation: Corporation, division: Division): void {
    this.size = this.level * 100 * corporation.getStorageMultiplier() * division.getStorageMultiplier();
  }

  static jsonReviver(value: IReviverValue): Warehouse {
    if (!isReviverObject(value.data)) {
      return null as unknown as Warehouse;
    }
    const warehouse = Generic_fromJSON(Warehouse, value.data, Warehouse.includedKeys);
    const isRecord = (candidate: unknown): candidate is Record<string, unknown> =>
      typeof candidate === "object" && candidate !== null && !Array.isArray(candidate);
    const finiteOr = (candidate: unknown, fallback: number, min?: number): number => {
      if (typeof candidate !== "number" || !Number.isFinite(candidate)) {
        return fallback;
      }
      return min !== undefined && candidate < min ? min : candidate;
    };

    if (!Object.values(CityName).includes(warehouse.city)) {
      warehouse.city = CityName.Sector12;
    }
    warehouse.level = Math.floor(finiteOr(warehouse.level, 1, 1));
    warehouse.size = finiteOr(warehouse.size, 0, 0);
    warehouse.sizeUsed = finiteOr(warehouse.sizeUsed, 0, 0);
    warehouse.smartSupplyStore = finiteOr(warehouse.smartSupplyStore, 0, 0);
    warehouse.smartSupplyEnabled = Boolean(warehouse.smartSupplyEnabled);

    const rawMaterials: unknown = warehouse.materials;
    warehouse.materials = createFullRecordFromEntries(
      materialNames.map((matName) => {
        const existing = isRecord(rawMaterials) && Object.hasOwn(rawMaterials, matName) ? rawMaterials[matName] : null;
        return [matName, existing instanceof Material ? existing : new Material({ name: matName })];
      }),
    );

    const rawSmartOpts: unknown = warehouse.smartSupplyOptions;
    warehouse.smartSupplyOptions = createFullRecordFromEntries<CorpMaterialName, CorpSmartSupplyOption>(
      materialNames.map((matName) => {
        const existing = isRecord(rawSmartOpts) && Object.hasOwn(rawSmartOpts, matName) ? rawSmartOpts[matName] : null;
        const opt: CorpSmartSupplyOption =
          existing === "leftovers" || existing === "imports" || existing === "none" ? existing : "leftovers";
        return [matName, opt];
      }),
    );

    return warehouse;
  }

  static includedKeys = makeSerializable("Warehouse", Warehouse);
}
