import { CityName } from "@enums";
import { CorpMaterialName } from "@nsdefs";
import { type IReviverValue, Generic_fromJSON, isReviverObject } from "../utils/JSONReviver";
import { makeSerializable } from "../utils/GenericReviver";
import { materialNames } from "./data/Constants";
import { Export } from "./Export";
import { MaterialInfo } from "./MaterialInfo";

interface IConstructorParams {
  name: CorpMaterialName;
}

export class Material {
  // Name of material
  name: CorpMaterialName;

  // Amount of material owned
  stored = 0;

  // Material's "quality". Unbounded
  quality = 1;

  // How much demand the Material has in the market, and the range of possible
  // values for this "demand"
  demand = 0;
  demandRange: number[] = [0, 0];

  // How much competition there is for this Material in the market, and the range
  // of possible values for this "competition"
  competition = 0;
  competitionRange: number[] = [0, 0];

  // Maximum volatility of this Materials stats
  maxVolatility = 0;

  // Markup. Determines how high of a price you can charge on the material
  // compared to the market price without suffering loss in # of sales
  // Quality is divided by this to determine markup limits
  // e,g, If mku is 10 and quality is 100 then you can markup prices by 100/10 = 10
  markup = 0;

  // How much of this material is being bought, sold, imported and produced every second
  buyAmount = 0;
  actualSellAmount = 0;
  productionAmount = 0;
  importAmount = 0;

  // Exports of this material to another warehouse/industry
  exports: Export[] = [];

  // Total amount of this material exported in the last cycle
  exportedLastCycle = 0;

  // Cost / sec to buy this material. AKA Market Price
  marketPrice = 0;

  // Average price paid for the material (accounted as marketPrice for produced/imported materials)
  averagePrice = 0;

  /** null if there is no limit set on production. 0 actually limits production to 0. */
  productionLimit: number | null = null;

  // Player inputs for sell price and amount.
  desiredSellAmount: string | number = 0;
  desiredSellPrice: string | number = "";

  // Flags that signal whether automatic sale pricing through Market TA is enabled
  marketTa1 = false;
  marketTa2 = false;
  uiMarketPrice = 0;

  constructor(params?: IConstructorParams) {
    this.name = params?.name ?? materialNames[0];
    this.demand = MaterialInfo[this.name].demandBase;
    this.demandRange = MaterialInfo[this.name].demandRange;
    this.competition = MaterialInfo[this.name].competitionBase;
    this.competitionRange = MaterialInfo[this.name].competitionRange;
    this.marketPrice = MaterialInfo[this.name].baseCost;
    this.averagePrice = this.marketPrice;
    this.maxVolatility = MaterialInfo[this.name].maxVolatility;
    this.markup = MaterialInfo[this.name].baseMarkup;
  }

  getMarkupLimit(): number {
    if (!Number.isFinite(this.quality) || !Number.isFinite(this.markup) || this.markup <= 0) {
      return 0;
    }
    const limit = this.quality / this.markup;
    return Number.isFinite(limit) ? limit : 0;
  }

  // Process change in demand, competition, and buy cost of this material
  processMarket(): void {
    // The price will change in accordance with demand and competition.
    // e.g. If demand goes up, then so does price. If competition goes up, price goes down
    const priceVolatility: number = (Math.random() * this.maxVolatility) / 300;
    const priceChange: number = 1 + priceVolatility;

    //This 1st random check determines whether competition increases or decreases
    const compVolatility: number = (Math.random() * this.maxVolatility) / 100;
    const compChange: number = 1 + compVolatility;
    if (Math.random() < 0.5) {
      this.competition *= compChange;
      if (this.competition > this.competitionRange[1]) {
        this.competition = this.competitionRange[1];
      }
      this.marketPrice *= 1 / priceChange; // Competition increases, so price goes down
    } else {
      this.competition *= 1 / compChange;
      if (this.competition < this.competitionRange[0]) {
        this.competition = this.competitionRange[0];
      }
      this.marketPrice *= priceChange; // Competition decreases, so price goes up
    }

    // This 2nd random check determines whether demand increases or decreases
    const dmdVolatility: number = (Math.random() * this.maxVolatility) / 100;
    const dmdChange: number = 1 + dmdVolatility;
    if (Math.random() < 0.5) {
      this.demand *= dmdChange;
      if (this.demand > this.demandRange[1]) {
        this.demand = this.demandRange[1];
      }
      this.marketPrice *= priceChange; // Demand increases, so price goes up
    } else {
      this.demand *= 1 / dmdChange;
      if (this.demand < this.demandRange[0]) {
        this.demand = this.demandRange[0];
      }
      this.marketPrice *= 1 / priceChange;
    }
  }

  // Custom load handling
  static jsonReviver(value: IReviverValue): Material {
    if (!isReviverObject(value.data)) {
      return null as unknown as Material;
    }
    const material = Generic_fromJSON(Material, value.data, Material.includedKeys);
    if (!materialNames.includes(material.name)) {
      material.name = materialNames[0];
    }
    const info = MaterialInfo[material.name];
    if (!Number.isFinite(material.quality) || material.quality < 0) {
      material.quality = 1;
    }
    if (!Number.isFinite(material.marketPrice) || material.marketPrice <= 0) {
      material.marketPrice = info.baseCost;
    }
    if (!Number.isFinite(material.markup) || material.markup <= 0) {
      material.markup = info.baseMarkup;
    }
    if (!Number.isFinite(material.demand) || material.demand < 0) {
      material.demand = info.demandBase;
    }
    if (!Number.isFinite(material.competition) || material.competition < 0) {
      material.competition = info.competitionBase;
    }
    if (!Number.isFinite(material.maxVolatility) || material.maxVolatility < 0) {
      material.maxVolatility = info.maxVolatility;
    }
    if (!Number.isFinite(material.stored) || material.stored < 0) {
      material.stored = 0;
    }
    if (
      !Array.isArray(material.demandRange) ||
      material.demandRange.length < 2 ||
      !Number.isFinite(material.demandRange[0]) ||
      !Number.isFinite(material.demandRange[1])
    ) {
      material.demandRange = [...info.demandRange];
    }
    if (
      !Array.isArray(material.competitionRange) ||
      material.competitionRange.length < 2 ||
      !Number.isFinite(material.competitionRange[0]) ||
      !Number.isFinite(material.competitionRange[1])
    ) {
      material.competitionRange = [...info.competitionRange];
    }
    if (!Array.isArray(material.exports)) {
      material.exports = [];
    } else {
      const validCities = Object.values(CityName);
      const sanitizedExports: Export[] = [];
      for (let i = 0; i < material.exports.length; ++i) {
        if (!(i in material.exports)) continue;
        const exp: unknown = material.exports[i];
        if (typeof exp !== "object" || exp === null || Array.isArray(exp)) continue;
        const rawExp = exp as Record<string, unknown>;
        if (typeof rawExp.division !== "string") continue;
        if (typeof rawExp.city !== "string" || !validCities.includes(rawExp.city as CityName)) continue;
        let amount: string;
        if (typeof rawExp.amount === "string") {
          amount = rawExp.amount;
        } else if (typeof rawExp.amount === "number" && Number.isFinite(rawExp.amount)) {
          amount = String(rawExp.amount);
        } else {
          continue;
        }
        sanitizedExports.push({
          division: rawExp.division,
          city: rawExp.city as CityName,
          amount,
        });
      }
      material.exports = sanitizedExports;
    }
    if (
      typeof material.productionLimit !== "number" ||
      !Number.isFinite(material.productionLimit) ||
      material.productionLimit < 0
    ) {
      material.productionLimit = null;
    }
    if (typeof material.buyAmount !== "number" || !Number.isFinite(material.buyAmount) || material.buyAmount < 0) {
      material.buyAmount = 0;
    }
    if (
      typeof material.actualSellAmount !== "number" ||
      !Number.isFinite(material.actualSellAmount) ||
      material.actualSellAmount < 0
    ) {
      material.actualSellAmount = 0;
    }
    if (typeof material.productionAmount !== "number" || !Number.isFinite(material.productionAmount)) {
      material.productionAmount = 0;
    }
    if (
      typeof material.importAmount !== "number" ||
      !Number.isFinite(material.importAmount) ||
      material.importAmount < 0
    ) {
      material.importAmount = 0;
    }
    if (
      typeof material.exportedLastCycle !== "number" ||
      !Number.isFinite(material.exportedLastCycle) ||
      material.exportedLastCycle < 0
    ) {
      material.exportedLastCycle = 0;
    }
    if (
      typeof material.uiMarketPrice !== "number" ||
      !Number.isFinite(material.uiMarketPrice) ||
      material.uiMarketPrice < 0
    ) {
      material.uiMarketPrice = 0;
    }
    if (
      typeof material.desiredSellAmount !== "string" &&
      (typeof material.desiredSellAmount !== "number" || !Number.isFinite(material.desiredSellAmount))
    ) {
      material.desiredSellAmount = 0;
    }
    if (
      typeof material.desiredSellPrice !== "string" &&
      (typeof material.desiredSellPrice !== "number" || !Number.isFinite(material.desiredSellPrice))
    ) {
      material.desiredSellPrice = "";
    }
    material.marketTa1 = Boolean(material.marketTa1);
    material.marketTa2 = Boolean(material.marketTa2);
    /**
     * averagePrice has not been calculated properly, so if it is an invalid value (Number.isFinite returns false) or <= 0
     * (wrong initial value), we set it to marketPrice.
     */
    if (
      typeof material.averagePrice !== "number" ||
      !Number.isFinite(material.averagePrice) ||
      material.averagePrice <= 0
    ) {
      material.averagePrice = material.marketPrice;
    }
    return material;
  }

  static includedKeys = makeSerializable("Material", Material);
}
