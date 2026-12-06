import { CorpMaterialName, CorpResearchName, CorpStateName } from "@nsdefs";
import { CityName, CorpEmployeeJob, IndustryType } from "@enums";
import type { IReviverValue } from "../utils/JSONReviver";
import { makeSerializable } from "../utils/GenericReviver";
import { IndustryResearchTrees, IndustriesData } from "./data/IndustryData";
import * as corpConstants from "./data/Constants";
import { getRandomIntInclusive } from "../utils/helpers/getRandomIntInclusive";
import { calculateEffectWithFactors } from "../utils/calculateEffectWithFactors";
import { OfficeSpace } from "./OfficeSpace";
import { Product } from "./Product";
import { dialogBoxCreate } from "../ui/React/DialogBox";
import { MaterialInfo } from "./MaterialInfo";
import { Warehouse } from "./Warehouse";
import { Corporation } from "./Corporation";
import { JSONMap, JSONSet } from "../Types/Jsonable";
import { PartialRecord, getRecordEntries, getRecordKeys, getRecordValues } from "../Types/Record";
import { Material } from "./Material";
import { calculateMarkupMultiplier, evaluateCorpFormula, weightedAverageFinite } from "./helpers";
import { exceptionAlert } from "../utils/helpers/exceptionAlert";
import { throwIfReachable } from "../utils/helpers/throwIfReachable";
import { isObject } from "../utils/TypeAssertion";
import { isMember } from "../utils/EnumHelper";

const FORBIDDEN_DIVISION_REVIVER_KEYS = new Set([
  "__proto__",
  "constructor",
  "prototype",
  "jsonReplacer",
  "toJSON",
  "maxProducts",
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

const addFiniteCap = (a: number, b: number): number => {
  const sum = a + b;
  if (Number.isFinite(sum)) {
    return sum;
  }
  if (Number.isNaN(sum)) {
    return Number.isFinite(a) ? a : Number.isFinite(b) ? b : 0;
  }
  return sum >= 0 ? Number.MAX_VALUE : -Number.MAX_VALUE;
};

function getMaxFiniteProducible(
  requiredMaterials: PartialRecord<CorpMaterialName, number>,
  warehouse: Warehouse,
  cycleSeconds: number,
): number {
  let maxFromInputs = Number.POSITIVE_INFINITY;
  for (const [reqMatName, reqQty] of getRecordEntries(requiredMaterials)) {
    if (reqQty > 0) {
      const available = warehouse.materials[reqMatName].stored;
      const cap = Number.isFinite(available) && available > 0 ? available / reqQty : 0;
      maxFromInputs = Math.min(maxFromInputs, cap);
    }
  }
  if (Number.isFinite(maxFromInputs)) {
    return Math.max(0, maxFromInputs);
  }
  return Number.MAX_VALUE / Math.max(1, cycleSeconds);
}

function sanitizeFiniteProduction(
  prod: number,
  requiredMaterials: PartialRecord<CorpMaterialName, number>,
  warehouse: Warehouse,
  cycleSeconds: number,
): number {
  if (Number.isNaN(prod) || prod < 0) {
    return 0;
  }
  if (!Number.isFinite(prod)) {
    return getMaxFiniteProducible(requiredMaterials, warehouse, cycleSeconds);
  }
  for (const [, reqQty] of getRecordEntries(requiredMaterials)) {
    if (reqQty > 0 && !Number.isFinite(reqQty * prod)) {
      return Math.min(prod, getMaxFiniteProducible(requiredMaterials, warehouse, cycleSeconds));
    }
  }
  return prod;
}

function isAllowedIndustry(value: unknown): value is IndustryType {
  // Preserve legacy pre-v3.0 "Spring Water" so ver < 44 migration can refund and delete it.
  return isMember("IndustryType", value) || value === "Spring Water";
}

function sanitizeOffices(raw: unknown): PartialRecord<CityName, OfficeSpace> {
  const sanitized: PartialRecord<CityName, OfficeSpace> = {};
  if (!isPlainObject(raw)) {
    return sanitized;
  }
  for (const [city, office] of Object.entries(raw)) {
    if (isMember("CityName", city) && office instanceof OfficeSpace) {
      sanitized[city] = office;
    }
  }
  return sanitized;
}

function sanitizeWarehouses(raw: unknown): PartialRecord<CityName, Warehouse> {
  const sanitized: PartialRecord<CityName, Warehouse> = {};
  if (!isPlainObject(raw)) {
    return sanitized;
  }
  for (const [city, warehouse] of Object.entries(raw)) {
    if (isMember("CityName", city) && warehouse instanceof Warehouse) {
      sanitized[city] = warehouse;
    }
  }
  return sanitized;
}

function sanitizeProducts(raw: unknown): JSONMap<string, Product> {
  if (raw instanceof JSONMap) {
    let hasInvalid = false;
    for (const [key, product] of raw.entries()) {
      if (typeof key !== "string" || !(product instanceof Product)) {
        hasInvalid = true;
        break;
      }
    }
    if (!hasInvalid) {
      return raw as JSONMap<string, Product>;
    }
    const sanitized = new JSONMap<string, Product>();
    for (const [key, product] of raw.entries()) {
      if (typeof key === "string" && product instanceof Product) {
        sanitized.set(key, product);
      }
    }
    return sanitized;
  }
  if (raw instanceof Map) {
    const sanitized = new JSONMap<string, Product>();
    for (const [key, product] of raw.entries()) {
      if (typeof key === "string" && product instanceof Product) {
        sanitized.set(key, product);
      }
    }
    return sanitized;
  }
  return new JSONMap<string, Product>();
}

function sanitizeResearched(raw: unknown): JSONSet<CorpResearchName> {
  if (raw instanceof JSONSet) {
    let hasInvalid = false;
    for (const entry of raw) {
      if (!isMember("CorpResearchName", entry)) {
        hasInvalid = true;
        break;
      }
    }
    if (!hasInvalid) {
      return raw as JSONSet<CorpResearchName>;
    }
    const sanitized = new JSONSet<CorpResearchName>();
    for (const entry of raw) {
      if (isMember("CorpResearchName", entry)) {
        sanitized.add(entry);
      }
    }
    return sanitized;
  }
  if (raw instanceof Set) {
    const sanitized = new JSONSet<CorpResearchName>();
    for (const entry of raw) {
      if (isMember("CorpResearchName", entry)) {
        sanitized.add(entry);
      }
    }
    return sanitized;
  }
  return new JSONSet<CorpResearchName>();
}

function sanitizeRequiredMaterials(raw: unknown): PartialRecord<CorpMaterialName, number> {
  const sanitized: PartialRecord<CorpMaterialName, number> = {};
  if (!isPlainObject(raw)) {
    return sanitized;
  }
  for (const [matName, qty] of Object.entries(raw)) {
    if (isMember("CorpMaterialName", matName) && typeof qty === "number" && Number.isFinite(qty) && qty >= 0) {
      sanitized[matName] = qty;
    }
  }
  return sanitized;
}

function sanitizeProducedMaterials(raw: unknown): CorpMaterialName[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  let allValid = true;
  for (let i = 0; i < raw.length; ++i) {
    if (!isMember("CorpMaterialName", raw[i])) {
      allValid = false;
      break;
    }
  }
  if (allValid) {
    return raw as CorpMaterialName[];
  }
  return raw.filter((entry): entry is CorpMaterialName => isMember("CorpMaterialName", entry));
}

interface DivisionParams {
  name: string;
  corp: Corporation;
  industry: IndustryType;
}

export class Division {
  name = "DefaultDivisionName";
  industry = IndustryType.Agriculture;
  researchPoints = 0;
  researched = new JSONSet<CorpResearchName>();
  requiredMaterials: PartialRecord<CorpMaterialName, number> = {};

  // Not included in save file. Just used for tracking whether research tree has been updated since game load.
  treeInitialized = false;

  /** An array of the name of materials being produced */
  producedMaterials: CorpMaterialName[] = [];

  products = new JSONMap<string, Product>();
  makesProducts = false;
  get maxProducts() {
    if (!this.makesProducts) return 0;

    // Calculate additional number of allowed products from Research/Upgrades
    let additional = 0;
    if (this.hasResearch("uPgrade: Capacity.I")) ++additional;
    if (this.hasResearch("uPgrade: Capacity.II")) ++additional;

    return corpConstants.maxProductsBase + additional;
  }

  awareness = 0;
  popularity = 0;
  startingCost = 0;

  /* The following are factors for how much production/other things are increased by
       different factors. The production increase always has diminishing returns,
       and they are all represented by exponentials of < 1 (e.g x ^ 0.5, x ^ 0.8)
       The number for these represent the exponential. A lower number means more
       diminishing returns */
  realEstateFactor = 0;
  researchFactor = 0;
  hardwareFactor = 0;
  robotFactor = 0;
  aiCoreFactor = 0;
  advertisingFactor = 0;

  productionMult = 1; //Production multiplier

  //Financials
  lastCycleRevenue = 0;
  lastCycleExpenses = 0;
  thisCycleRevenue = 0;
  thisCycleExpenses = 0;

  newInd = true;

  // Sector 12 office and warehouse are added by default, these entries are added in the constructor.
  warehouses: PartialRecord<CityName, Warehouse> = {};
  offices: PartialRecord<CityName, OfficeSpace> = {};

  numAdVerts = 0;

  constructor(params: DivisionParams | null = null) {
    if (!params) return;
    // Must be initialized inside the constructor because it references the industry
    this.industry = params.industry;
    this.name = params.name;
    // Add default starting
    this.warehouses[CityName.Sector12] = new Warehouse({
      loc: CityName.Sector12,
      division: this,
      size: corpConstants.warehouseInitialSize,
    });
    this.offices[CityName.Sector12] = new OfficeSpace({
      city: CityName.Sector12,
      size: corpConstants.officeInitialSize,
    });

    // Loading data based on this division's industry type
    const data = IndustriesData[this.industry];
    this.startingCost = data.startingCost;
    this.makesProducts = data.makesProducts;
    this.realEstateFactor = data.realEstateFactor ?? 0;
    this.researchFactor = data.scienceFactor ?? 0;
    this.hardwareFactor = data.hardwareFactor ?? 0;
    this.robotFactor = data.robotFactor ?? 0;
    this.aiCoreFactor = data.aiCoreFactor ?? 0;
    this.advertisingFactor = data.advertisingFactor ?? 0;
    this.requiredMaterials = data.requiredMaterials;
    this.producedMaterials = data.producedMaterials ?? [];
  }

  hasMaximumNumberProducts(): boolean {
    return this.products.size >= this.maxProducts;
  }

  //Calculates the values that factor into the production and properties of
  //materials/products (such as quality, etc.)
  calculateProductionFactors(): void {
    let multSum = 0;
    for (const warehouse of getRecordValues(this.warehouses)) {
      const materials = warehouse.materials;

      const cityMult =
        Math.pow(0.002 * materials["Real Estate"].stored + 1, this.realEstateFactor) *
        Math.pow(0.002 * materials.Hardware.stored + 1, this.hardwareFactor) *
        Math.pow(0.002 * materials.Robots.stored + 1, this.robotFactor) *
        Math.pow(0.002 * materials["AI Cores"].stored + 1, this.aiCoreFactor);
      multSum += Math.pow(cityMult, 0.73);
    }

    multSum < 1 ? (this.productionMult = 1) : (this.productionMult = multSum);
  }

  calculateRecoupableValue(): number {
    let price = this.startingCost;
    for (const city of getRecordKeys(this.offices)) {
      if (city === CityName.Sector12) continue;
      price += corpConstants.officeInitialCost;
      if (this.warehouses[city]) price += corpConstants.warehouseInitialCost;
    }
    price /= 2;
    return price;
  }

  updateWarehouseSizeUsed(warehouse: Warehouse): void {
    warehouse.updateMaterialSizeUsed();

    for (const prod of this.products.values()) {
      warehouse.sizeUsed += prod.cityData[warehouse.city].stored * prod.size;
    }
  }

  process(marketCycles = 1, corporation: Corporation): void {
    if (!Number.isFinite(marketCycles) || marketCycles <= 0) {
      return;
    }
    const state = corporation.state.nextName;
    //At the start of a cycle, store and reset revenue/expenses
    //Then calculate salaries and process the markets
    if (state === "START") {
      if (isNaN(this.thisCycleRevenue) || isNaN(this.thisCycleExpenses)) {
        exceptionAlert(
          new Error(
            `Invalid revenue/expenses. thisCycleRevenue: ${this.thisCycleRevenue}. thisCycleExpenses: ${this.thisCycleExpenses}`,
          ),
          true,
        );
        this.thisCycleRevenue = 0;
        this.thisCycleExpenses = 0;
      }
      this.lastCycleRevenue = this.thisCycleRevenue / (marketCycles * corpConstants.secondsPerMarketCycle);
      this.lastCycleExpenses = this.thisCycleExpenses / (marketCycles * corpConstants.secondsPerMarketCycle);
      this.thisCycleRevenue = 0;
      this.thisCycleExpenses = 0;

      // Once you start making revenue, the player should no longer be
      // considered new, and therefore no longer needs the 'tutorial' UI elements
      if (this.lastCycleRevenue > 0) {
        this.newInd = false;
      }

      // Process offices (and the employees in them)
      let employeeSalary = 0;
      for (const officeLoc of Object.values(CityName)) {
        const office = this.offices[officeLoc];
        if (office) employeeSalary = addFiniteCap(employeeSalary, office.process(marketCycles, corporation, this));
      }
      this.thisCycleExpenses = addFiniteCap(this.thisCycleExpenses, employeeSalary);

      // Process change in demand/competition of materials/products
      this.processMaterialMarket();
      this.processProductMarket(marketCycles);

      return;
    }

    // Process production, purchase, and import/export of materials
    let res = this.processMaterials(marketCycles, corporation);
    if (Array.isArray(res)) {
      this.thisCycleRevenue = addFiniteCap(this.thisCycleRevenue, res[0]);
      this.thisCycleExpenses = addFiniteCap(this.thisCycleExpenses, res[1]);
    }

    // Process creation, production & sale of products
    res = this.processProducts(marketCycles, corporation);
    if (Array.isArray(res)) {
      this.thisCycleRevenue = addFiniteCap(this.thisCycleRevenue, res[0]);
      this.thisCycleExpenses = addFiniteCap(this.thisCycleExpenses, res[1]);
    }
  }

  // Process demand, competition, and market price changes for this division's materials
  processMaterialMarket(): void {
    // Relevant materials:
    // - All materials this division requires or produces
    // - Boost materials
    const materials = new Set([
      ...getRecordKeys(this.requiredMaterials),
      ...this.producedMaterials,
      ...corpConstants.boostMaterials,
    ]);

    for (const city of Object.values(CityName)) {
      const warehouse = this.warehouses[city];
      // If this division has a warehouse in this city, process the relevant materials
      if (warehouse == null) {
        continue;
      }
      for (const materialName of materials) {
        warehouse.materials[materialName].processMarket();
      }
    }
  }

  // Process change in demand and competition for this industry's products
  processProductMarket(marketCycles = 1): void {
    // Demand gradually decreases, and competition gradually increases
    for (const product of this.products.values()) {
      let change = getRandomIntInclusive(0, 3) * 0.0004;
      if (change === 0) continue;

      if (
        this.industry === IndustryType.Pharmaceutical ||
        this.industry === IndustryType.Software ||
        this.industry === IndustryType.Robotics
      ) {
        change *= 3;
      }
      change *= marketCycles;
      product.demand -= change;
      product.competition += change;
      product.competition = Math.min(product.competition, 99.99);
      product.demand = Math.max(product.demand, 0.001);
    }
  }

  processSaleState(
    marketCycles: number,
    item: Material | Product,
    corporation: Corporation,
    office: OfficeSpace,
    warehouse: Warehouse,
  ): number {
    let revenue = 0;
    const city = office.city;
    const isMaterial = item instanceof Material;

    if (isMaterial) {
      if ((typeof item.desiredSellPrice === "number" && item.desiredSellPrice < 0) || item.desiredSellAmount === 0) {
        item.actualSellAmount = 0;
        return 0;
      }
    } else {
      item.cityData[city].productionCost = 0;
      for (const [reqMatName, reqQty] of getRecordEntries(item.requiredMaterials)) {
        item.cityData[city].productionCost += reqQty * warehouse.materials[reqMatName].marketPrice;
      }
      // With products, the production cost is increased for labor
      item.cityData[city].productionCost *= corpConstants.baseProductProfitMult;
    }

    let stored;
    let desiredSellAmount;
    let desiredSellPrice;
    let productionAmount;
    let name;
    let marketTa1;
    let marketTa2;
    let marketPrice;
    let markupLimit;
    let qualityAndEffectiveRatingFactor;
    if (isMaterial) {
      stored = item.stored;
      desiredSellAmount = item.desiredSellAmount;
      desiredSellPrice = item.desiredSellPrice;
      productionAmount = item.productionAmount;
      name = item.name;
      marketTa1 = item.marketTa1;
      marketTa2 = item.marketTa2;
      marketPrice = item.marketPrice;
      markupLimit = item.getMarkupLimit();
      qualityAndEffectiveRatingFactor = item.quality + 0.001;
    } else {
      stored = item.cityData[city].stored;
      desiredSellAmount = item.cityData[city].desiredSellAmount;
      desiredSellPrice = item.cityData[city].desiredSellPrice;
      productionAmount = item.cityData[city].productionAmount;
      name = item.name;
      marketTa1 = item.marketTa1;
      marketTa2 = item.marketTa2;
      marketPrice = item.cityData[city].productionCost;
      if (!Number.isFinite(item.markup) || item.markup <= 0) {
        if (item.markup === 0) {
          exceptionAlert(new Error(`Markup of product ${item.name} is 0`));
        }
        item.markup = 1;
      }
      const safeEffectiveRating =
        Number.isFinite(item.cityData[city].effectiveRating) && item.cityData[city].effectiveRating >= 0
          ? item.cityData[city].effectiveRating
          : 0;
      markupLimit = Math.max(safeEffectiveRating, 0.001) / item.markup;
      qualityAndEffectiveRatingFactor = 0.5 * Math.pow(safeEffectiveRating, 0.65);
    }

    // Sale multipliers
    const businessFactor = this.getBusinessFactor(office); // Business employee productivity
    const advertisingFactor = this.getAdvertisingFactors()[0]; // Awareness + popularity
    const marketFactor = this.getMarketFactor(item); // Competition + demand

    // Parse player sell-amount input (needed for TA.II and selling)
    let sellAmt: number;
    // The amount gets re-multiplied later, so this is the correct
    // amount to calculate with for "MAX".
    const adjustedQty = stored / (corpConstants.secondsPerMarketCycle * marketCycles);
    /**
     * desiredSellAmount is usually a string, but it also can be a number in old versions.
     */
    try {
      sellAmt = evaluateCorpFormula(String(desiredSellAmount), {
        MAX: adjustedQty,
        PROD: productionAmount,
        INV: stored,
      });
    } catch (error) {
      dialogBoxCreate(
        `Error evaluating your sell amount for ${name} in ${this.name}'s ${city} office. Error: ${error}.`,
      );
      return 0;
    }
    // sellAmt must be a non-negative finite number.
    if (!Number.isFinite(sellAmt) || sellAmt < 0) {
      sellAmt = 0;
    }

    const corpSalesMult = corporation.getSalesMult();
    const divSalesMult = this.getSalesMultiplier();
    const allSalesFactorsPositive =
      Number.isFinite(qualityAndEffectiveRatingFactor) &&
      qualityAndEffectiveRatingFactor > 0 &&
      Number.isFinite(marketFactor) &&
      marketFactor > 0 &&
      Number.isFinite(businessFactor) &&
      businessFactor > 0 &&
      Number.isFinite(corpSalesMult) &&
      corpSalesMult > 0 &&
      Number.isFinite(advertisingFactor) &&
      advertisingFactor > 0 &&
      Number.isFinite(divSalesMult) &&
      divSalesMult > 0;

    // Calculate Sale Cost (sCost), which could be dynamically evaluated
    let sCost: number;
    if (marketTa2) {
      // Reverse engineer the 'maxSell' formula
      // 1. Set 'maxSell' = sellAmt
      // 2. Substitute formula for 'markup'
      // 3. Solve for 'sCost'
      const sqrtDenominator =
        qualityAndEffectiveRatingFactor *
        marketFactor *
        businessFactor *
        corpSalesMult *
        advertisingFactor *
        divSalesMult;
      const denominator = Math.sqrt(sellAmt / sqrtDenominator);
      let optimalPrice: number;
      if (sellAmt === 0) {
        optimalPrice = 0; // Nothing to sell
      } else if (
        Number.isFinite(sqrtDenominator) &&
        sqrtDenominator > 0 &&
        Number.isFinite(denominator) &&
        denominator > 0
      ) {
        optimalPrice = markupLimit / denominator + marketPrice;
        if (!Number.isFinite(optimalPrice) || optimalPrice < 0) {
          const fallbackPrice = marketPrice + markupLimit;
          optimalPrice = Number.isFinite(fallbackPrice) ? fallbackPrice : Number.MAX_VALUE;
        }
      } else if (allSalesFactorsPositive) {
        // Recover in log-space when the product of finite sales factors overflows to Infinity or ratio underflows to 0
        const logSqrtDenom =
          Math.log(qualityAndEffectiveRatingFactor) +
          Math.log(marketFactor) +
          Math.log(businessFactor) +
          Math.log(corpSalesMult) +
          Math.log(advertisingFactor) +
          Math.log(divSalesMult);
        const logInvDenom = 0.5 * (logSqrtDenom - Math.log(sellAmt));
        if (Number.isFinite(markupLimit) && markupLimit > 0) {
          const candidate = Math.exp(Math.log(markupLimit) + logInvDenom) + marketPrice;
          optimalPrice = Number.isFinite(candidate) && candidate >= 0 ? candidate : Number.MAX_VALUE;
        } else {
          optimalPrice = Number.isFinite(marketPrice) && marketPrice >= 0 ? marketPrice : 0;
        }
      } else {
        optimalPrice = marketPrice + markupLimit;
        console.warn(`In Corporation, found illegal 0s when trying to calculate MarketTA2 sale cost`);
      }

      // Store this "optimal price" in a property so we don't have to re-calculate it for the UI.
      sCost = optimalPrice;
    } else if (marketTa1) {
      sCost = marketPrice + markupLimit;
    } else {
      // If the player does not set the price, desiredSellPrice will be an empty string.
      if (desiredSellPrice === "") {
        return 0;
      }
      /**
       * desiredSellPrice is usually a string, but it also can be a number in old versions.
       */
      try {
        sCost = evaluateCorpFormula(String(desiredSellPrice), { MP: marketPrice });
      } catch (error) {
        dialogBoxCreate(
          `Error evaluating your sell price for ${name} in ${this.name}'s ${city} office. ` +
            `The sell amount is being set to zero. Error: ${error}`,
        );
        return 0;
      }
    }
    const safeUiPrice = Number.isFinite(sCost) ? sCost : 0;
    if (isMaterial) {
      item.uiMarketPrice = safeUiPrice;
    } else {
      item.uiMarketPrice[city] = safeUiPrice;
    }

    const markupMultiplier = calculateMarkupMultiplier(sCost, marketPrice, markupLimit);

    // Calculate how much of the material sells (per second)
    let rawMaxSellPerSecond =
      qualityAndEffectiveRatingFactor *
      marketFactor *
      markupMultiplier *
      businessFactor *
      corpSalesMult *
      advertisingFactor *
      divSalesMult;
    if (
      allSalesFactorsPositive &&
      Number.isFinite(sCost) &&
      Number.isFinite(marketPrice) &&
      sCost > marketPrice + markupLimit &&
      Number.isFinite(markupLimit) &&
      markupLimit > 0 &&
      sCost - marketPrice > 0 &&
      (markupMultiplier < 1e-300 || !Number.isFinite(rawMaxSellPerSecond))
    ) {
      const logSqrtDenom =
        Math.log(qualityAndEffectiveRatingFactor) +
        Math.log(marketFactor) +
        Math.log(businessFactor) +
        Math.log(corpSalesMult) +
        Math.log(advertisingFactor) +
        Math.log(divSalesMult);
      const logSpaceMaxSell = Math.exp(logSqrtDenom + 2 * (Math.log(markupLimit) - Math.log(sCost - marketPrice)));
      rawMaxSellPerSecond = Number.isFinite(logSpaceMaxSell) ? logSpaceMaxSell : Number.MAX_VALUE;
    }
    const maxSellPerSecond = Number.isNaN(rawMaxSellPerSecond) || rawMaxSellPerSecond < 0 ? 0 : rawMaxSellPerSecond;

    sellAmt = Math.min(maxSellPerSecond, sellAmt);
    sellAmt = sellAmt * corpConstants.secondsPerMarketCycle * marketCycles;
    sellAmt = Math.min(stored, sellAmt);
    const setActualSellAmount = (value: number) => {
      if (isMaterial) {
        item.actualSellAmount = value;
      } else {
        item.cityData[city].actualSellAmount = value;
      }
    };
    if (!Number.isFinite(sellAmt) || sellAmt < 0) {
      console.error(`sellAmt calculated to be negative for ${name} in ${this.name}'s ${city}`);
      setActualSellAmount(0);
      return 0;
    }
    if (sellAmt && Number.isFinite(sCost) && sCost >= 0) {
      if (isMaterial) {
        item.stored -= sellAmt;
      } else {
        item.cityData[city].stored -= sellAmt;
      }
      const saleRevenue = sellAmt * sCost;
      revenue += Number.isFinite(saleRevenue) ? saleRevenue : Number.MAX_VALUE;
      setActualSellAmount(sellAmt / (corpConstants.secondsPerMarketCycle * marketCycles));
    } else {
      setActualSellAmount(0);
    }
    return revenue;
  }

  //Process production, purchase, and import/export of materials
  processMaterials(marketCycles = 1, corporation: Corporation): [number, number] {
    if (!Number.isFinite(marketCycles) || marketCycles <= 0) {
      return [0, 0];
    }
    const state = corporation.state.nextName;
    let revenue = 0;
    let expenses = 0;
    this.calculateProductionFactors();

    for (const [city, office] of getRecordEntries(this.offices)) {
      // Research points can be created even without a warehouse
      this.researchPoints +=
        // Todo: add constant for magic number
        0.004 *
        Math.pow(office.employeeProductionByJob[CorpEmployeeJob.RandD], 0.5) *
        corporation.getScientificResearchMult() *
        this.getScientificResearchMultiplier();

      // Employee pay is an expense even with no warehouse.
      expenses = addFiniteCap(expenses, office.totalSalary);

      const warehouse = this.warehouses[city];
      if (!warehouse) continue;

      switch (state) {
        case "PURCHASE": {
          const smartBuy: PartialRecord<CorpMaterialName, [buyAmt: number, reqMat: number]> = {};

          /* Process purchase of materials, not from smart supply */
          for (const [matName, mat] of getRecordEntries(warehouse.materials)) {
            const reqMat = this.requiredMaterials[matName];
            if (warehouse.smartSupplyEnabled && reqMat) {
              // Smart supply
              mat.buyAmount = reqMat * warehouse.smartSupplyStore;
              let buyAmt = mat.buyAmount * corpConstants.secondsPerMarketCycle * marketCycles;
              const maxAmt = Math.floor((warehouse.size - warehouse.sizeUsed) / MaterialInfo[matName].size);
              buyAmt = Math.min(buyAmt, maxAmt);
              if (buyAmt > 0) smartBuy[matName] = [buyAmt, reqMat];
            } else {
              // Not smart supply
              let buyAmt = 0;
              let maxAmt = 0;

              buyAmt = mat.buyAmount * corpConstants.secondsPerMarketCycle * marketCycles;

              maxAmt = Math.floor((warehouse.size - warehouse.sizeUsed) / MaterialInfo[matName].size);

              buyAmt = Math.min(buyAmt, maxAmt);
              if (buyAmt > 0) {
                mat.quality = Math.max(0.1, weightedAverageFinite(mat.quality, mat.stored, 1, buyAmt));
                mat.averagePrice = weightedAverageFinite(mat.averagePrice, mat.stored, mat.marketPrice, buyAmt);
                mat.stored += buyAmt;
                expenses = addFiniteCap(expenses, buyAmt * mat.marketPrice);
              }
              this.updateWarehouseSizeUsed(warehouse);
            }
          } //End process purchase of materials

          // Find which material were trying to create the least amount of product with.
          let worseAmt = Infinity;
          for (const [buyAmt, reqMat] of Object.values(smartBuy)) {
            const amt = buyAmt / reqMat;
            if (amt < worseAmt) worseAmt = amt;
          }

          // Align all the materials to the smallest amount.
          if (Number.isFinite(worseAmt)) {
            for (const buyArray of Object.values(smartBuy)) {
              buyArray[0] = worseAmt * buyArray[1];
            }
          }

          // Calculate the total size of all things were trying to buy
          let totalSize = 0;
          for (const [matName, [buyAmt]] of getRecordEntries(smartBuy)) {
            if (buyAmt === undefined) throw new Error(`Somehow smartbuy matname is undefined`);
            totalSize += buyAmt * MaterialInfo[matName].size;
          }

          // Shrink to the size of available space.
          const freeSpace = Math.max(0, warehouse.size - warehouse.sizeUsed);
          if (totalSize > freeSpace) {
            // Multiplier applied to buy amounts to not overfill warehouse
            const buyMult = freeSpace / totalSize;
            for (const buyArray of Object.values(smartBuy)) {
              buyArray[0] = Math.max(0, Math.floor(buyArray[0] * buyMult));
            }
          }

          // Use the materials already in the warehouse if the option is on.
          for (const [matName, buyArray] of getRecordEntries(smartBuy)) {
            if (warehouse.smartSupplyOptions[matName] === "none") continue;
            const mat = warehouse.materials[matName];
            if (warehouse.smartSupplyOptions[matName] === "leftovers") {
              buyArray[0] = Math.max(0, buyArray[0] - mat.stored);
            } else {
              buyArray[0] = Math.max(
                0,
                buyArray[0] - mat.importAmount * corpConstants.secondsPerMarketCycle * marketCycles,
              );
            }
          }

          // buy them
          for (const [matName, [buyAmt]] of getRecordEntries(smartBuy)) {
            const mat = warehouse.materials[matName];
            if (!Number.isFinite(buyAmt) || buyAmt <= 0) {
              mat.buyAmount = 0;
              continue;
            }
            mat.quality = weightedAverageFinite(mat.quality, mat.stored, 1, buyAmt);
            mat.averagePrice = weightedAverageFinite(mat.averagePrice, mat.stored, mat.marketPrice, buyAmt);
            mat.stored += buyAmt;
            mat.buyAmount = buyAmt / (corpConstants.secondsPerMarketCycle * marketCycles);
            expenses = addFiniteCap(expenses, buyAmt * mat.marketPrice);
          }
          break;
        }
        case "PRODUCTION":
          warehouse.smartSupplyStore = 0; //Reset smart supply amount

          /* Process production of materials */
          if (this.producedMaterials.length > 0) {
            //Calculate the maximum production of this material based
            //on the office's productivity
            const maxProd =
              this.getOfficeProductivity(office) *
              this.productionMult * // Multiplier from boost materials
              corporation.getProductionMultiplier() *
              this.getProductionMultiplier(); // Multiplier from Research

            // Convert production from per second to per market cycle
            let prod = maxProd * corpConstants.secondsPerMarketCycle * marketCycles;

            // Calculate net change in warehouse storage making the produced materials will cost
            let totalMatSize = 0;
            for (let tmp = 0; tmp < this.producedMaterials.length; ++tmp) {
              totalMatSize += MaterialInfo[this.producedMaterials[tmp]].size;
            }
            for (const [reqMatName, reqQty] of getRecordEntries(this.requiredMaterials)) {
              totalMatSize -= MaterialInfo[reqMatName].size * reqQty;
            }
            // If not enough space in warehouse, limit the amount of produced materials
            if (totalMatSize > 0) {
              const maxAmt = Math.floor((warehouse.size - warehouse.sizeUsed) / totalMatSize);
              prod = Math.min(maxAmt, prod);
            }

            const cycleSeconds = corpConstants.secondsPerMarketCycle * marketCycles;
            prod = sanitizeFiniteProduction(prod, this.requiredMaterials, warehouse, cycleSeconds);

            // Keep track of production for smart supply (/s)
            const smartSupplyDelta = prod / cycleSeconds;
            if (Number.isFinite(smartSupplyDelta) && smartSupplyDelta > 0) {
              warehouse.smartSupplyStore = addFiniteCap(warehouse.smartSupplyStore, smartSupplyDelta);
            }

            // Make sure we have enough resource to make our materials
            let producibleFrac = 1;
            for (const [reqMatName, reqMat] of getRecordEntries(this.requiredMaterials)) {
              const req = reqMat * prod;
              if (warehouse.materials[reqMatName].stored < req) {
                producibleFrac = Math.min(producibleFrac, warehouse.materials[reqMatName].stored / req);
              }
            }
            if (producibleFrac <= 0) {
              producibleFrac = 0;
              prod = 0;
            }

            // Make our materials if they are producible
            if (producibleFrac > 0 && prod > 0) {
              const requiredMatsEntries = getRecordEntries(this.requiredMaterials);
              let avgQlt = 0;
              const divider = requiredMatsEntries.length;
              for (const [reqMatName, reqMat] of requiredMatsEntries) {
                const reqMatQtyNeeded = reqMat * prod * producibleFrac;
                // producibleFrac already takes into account that we have enough stored
                // Math.max is used here to avoid stored becoming negative (which can lead to NaNs)
                /**
                 * material.stored can become negative due to floating-point inaccuracy.
                 *
                 * Let's check this situation: Tobacco: 1 Plants -> 1 Product. In this situation, we have:
                 * - reqQty = 1
                 * - producableFrac = material.stored / prod
                 * - reqMatQtyNeeded = prod * material.stored / prod
                 *
                 * Due to floating-point inaccuracy, "prod * material.stored / prod" may be slightly greater than
                 * "material.stored". Example numbers from a real test run:
                 * - warehouse.materials[reqMatName].stored: 942118
                 * - prod: 176915618.50773352
                 * - producableFrac: 0.005325239274783516
                 * - reqMatQtyNeeded: 942118.0000000001
                 */
                warehouse.materials[reqMatName].stored = Math.max(
                  0,
                  warehouse.materials[reqMatName].stored - reqMatQtyNeeded,
                );
                warehouse.materials[reqMatName].productionAmount = 0;
                warehouse.materials[reqMatName].productionAmount -=
                  reqMatQtyNeeded / (corpConstants.secondsPerMarketCycle * marketCycles);

                avgQlt += warehouse.materials[reqMatName].quality / divider;
              }
              avgQlt = Math.max(avgQlt, 1);
              for (let j = 0; j < this.producedMaterials.length; ++j) {
                const producedMat = warehouse.materials[this.producedMaterials[j]];
                let outputAmount = prod * producibleFrac;
                const productionLimit = producedMat.productionLimit;
                if (productionLimit !== null) {
                  // productionLimit is per second, so we need to convert it to per market cycle.
                  const effectiveLimitValue = productionLimit * corpConstants.secondsPerMarketCycle * marketCycles;
                  outputAmount = Math.min(outputAmount, effectiveLimitValue);
                }
                if (!Number.isFinite(outputAmount) || outputAmount <= 0) {
                  producedMat.productionAmount = 0;
                  continue;
                }

                let tempQlt =
                  office.employeeProductionByJob[CorpEmployeeJob.Engineer] / 90 +
                  Math.pow(Math.max(0, this.researchPoints), this.researchFactor) +
                  Math.pow(Math.max(0, warehouse.materials["AI Cores"].stored), this.aiCoreFactor) / 10e3;
                const logQlt = Math.max(Math.pow(tempQlt, 0.5), 1);
                tempQlt = Math.min(tempQlt, avgQlt * logQlt);
                producedMat.quality = Math.max(
                  1,
                  weightedAverageFinite(producedMat.quality, producedMat.stored, tempQlt, outputAmount),
                );
                producedMat.averagePrice = weightedAverageFinite(
                  producedMat.averagePrice,
                  producedMat.stored,
                  producedMat.marketPrice,
                  outputAmount,
                );

                producedMat.stored += outputAmount;
                producedMat.productionAmount = outputAmount / (corpConstants.secondsPerMarketCycle * marketCycles);
              }
            } else {
              for (const reqMatName of getRecordKeys(this.requiredMaterials)) {
                warehouse.materials[reqMatName].productionAmount = 0;
              }
              for (const prodMatName of this.producedMaterials) {
                warehouse.materials[prodMatName].productionAmount = 0;
              }
            }
          } else {
            //If this doesn't produce any materials, then it only creates
            //Products. Creating products will consume materials. The
            //Production of all consumed materials must be set to 0
            for (const reqMatName of getRecordKeys(this.requiredMaterials)) {
              warehouse.materials[reqMatName].productionAmount = 0;
            }
          }
          break;

        case "SALE":
          /* Process sale of materials */
          for (const material of getRecordValues(warehouse.materials)) {
            revenue = addFiniteCap(
              revenue,
              this.processSaleState(marketCycles, material, corporation, office, warehouse),
            );
          }
          break;

        case "EXPORT":
          for (const matName of Object.values(corpConstants.materialNames)) {
            if (Object.hasOwn(warehouse.materials, matName)) {
              const mat = warehouse.materials[matName];
              mat.exportedLastCycle = 0; //Reset export
              for (let expI = 0; expI < mat.exports.length; ++expI) {
                const exp = mat.exports[expI];

                const expIndustry = corporation.divisions.get(exp.division);
                if (!expIndustry) {
                  console.error(`Invalid export! ${exp.division}`);
                  continue;
                }
                const expWarehouse = expIndustry.warehouses[exp.city];
                if (!expWarehouse) {
                  console.error(`Invalid export! ${expIndustry.name} ${exp.city}`);
                  continue;
                }
                const tempMaterial = expWarehouse.materials[matName];

                let amt = 0;
                try {
                  amt = evaluateCorpFormula(String(exp.amount), {
                    MAX: mat.stored / (corpConstants.secondsPerMarketCycle * marketCycles),
                    EPROD: mat.productionAmount,
                    IPROD: tempMaterial.productionAmount,
                    EINV: mat.stored,
                    IINV: tempMaterial.stored,
                  });
                } catch (e) {
                  dialogBoxCreate(
                    `Calculating export for ${mat.name} in ${this.name}'s ${city} division failed with error: ${e}`,
                  );
                  continue;
                }
                amt = amt * corpConstants.secondsPerMarketCycle * marketCycles;
                if (!Number.isFinite(amt) && !(amt > 0)) {
                  continue;
                }

                if (mat.stored < amt) {
                  amt = mat.stored;
                }

                // Make sure there's enough space in warehouse
                if (expWarehouse.sizeUsed >= expWarehouse.size) {
                  // Warehouse at capacity. Exporting doesn't
                  // affect revenue so just return 0's
                  continue;
                } else {
                  const maxAmt = Math.floor((expWarehouse.size - expWarehouse.sizeUsed) / MaterialInfo[matName].size);
                  amt = Math.min(maxAmt, amt);
                }
                if (!Number.isFinite(amt) || amt <= 0) {
                  continue;
                }
                const targetMat = expWarehouse.materials[matName];
                targetMat.importAmount += amt / (corpConstants.secondsPerMarketCycle * marketCycles);

                //Pretty sure this can cause some issues if there are multiple sources importing same material to same warehouse
                //but this will do for now
                targetMat.quality = Math.max(
                  0.1,
                  weightedAverageFinite(targetMat.quality, targetMat.stored, mat.quality, amt),
                );

                targetMat.averagePrice = weightedAverageFinite(
                  targetMat.averagePrice,
                  targetMat.stored,
                  targetMat.marketPrice,
                  amt,
                );
                targetMat.stored += amt;
                mat.stored -= amt;
                mat.exportedLastCycle += amt;
                expIndustry.updateWarehouseSizeUsed(expWarehouse);
              }
              //totalExp should be per second
              mat.exportedLastCycle /= corpConstants.secondsPerMarketCycle * marketCycles;
            }
          }

          break;

        case "START":
          break;
        default:
          throwIfReachable(state);
      } //End switch(this.state)
      this.updateWarehouseSizeUsed(warehouse);
    }
    return [revenue, expenses];
  }

  /** Process product development and production/sale */
  processProducts(marketCycles = 1, corporation: Corporation): [number, number] {
    if (!Number.isFinite(marketCycles) || marketCycles <= 0) {
      return [0, 0];
    }
    const state = corporation.state.nextName;
    let revenue = 0;
    const expenses = 0;
    let developedOne = false;

    //Create products
    for (const [name, product] of this.products) {
      if (!product.finished) {
        // Product still under development; advance at most one unfinished product per cycle
        if (state !== "PRODUCTION" || developedOne) continue;
        const city = product.creationCity;
        const office = this.offices[city];
        if (!office) {
          console.error(`Product ${name} being created in a city without an office. This is a bug.`);
          continue;
        }
        product.createProduct(marketCycles, office.employeeProductionByJob);
        if (product.developmentProgress >= 100) {
          product.finishProduct(this);
        }
        developedOne = true;
        continue;
      } else {
        revenue = addFiniteCap(revenue, this.processProduct(marketCycles, product, corporation));
      }
    }
    return [revenue, expenses];
  }

  //Processes FINISHED products
  processProduct(marketCycles = 1, product: Product, corporation: Corporation): number {
    if (!Number.isFinite(marketCycles) || marketCycles <= 0) {
      return 0;
    }
    const state = corporation.state.nextName;
    let totalProfit = 0;
    for (const [city, office] of getRecordEntries(this.offices)) {
      const warehouse = this.warehouses[city];
      if (!warehouse) continue;
      switch (state) {
        case "PRODUCTION": {
          //Calculate the maximum production of this product based
          //on the office's productivity
          const maxProd =
            this.getOfficeProductivity(office, { forProduct: true }) *
            corporation.getProductionMultiplier() *
            this.productionMult * // Multiplier from boost materials
            this.getProductionMultiplier() * // Multiplier from research
            this.getProductProductionMultiplier(); // Multiplier from research
          let prod;

          const productionLimit = product.cityData[city].productionLimit;
          //Account for whether production is manually limited
          if (productionLimit !== null) {
            prod = Math.min(maxProd, productionLimit);
          } else {
            prod = maxProd;
          }
          prod *= corpConstants.secondsPerMarketCycle * marketCycles;

          // The "netStorageSize" check is redundant, but retained in case the product size calculation changes.
          //Calculate net change in warehouse storage making the Products will cost
          let netStorageSize = product.size;
          for (const [reqMatName, reqQty] of getRecordEntries(product.requiredMaterials)) {
            netStorageSize -= MaterialInfo[reqMatName].size * reqQty;
          }
          //If there's not enough space in warehouse, limit the amount of Product
          if (netStorageSize > 0) {
            const maxAmt = Math.max(0, Math.floor((warehouse.size - warehouse.sizeUsed) / netStorageSize));
            prod = Math.min(maxAmt, prod);
          }

          const cycleSeconds = corpConstants.secondsPerMarketCycle * marketCycles;
          prod = sanitizeFiniteProduction(prod, product.requiredMaterials, warehouse, cycleSeconds);

          if (prod > 0) {
            const smartSupplyDelta = prod / cycleSeconds;
            if (Number.isFinite(smartSupplyDelta) && smartSupplyDelta > 0) {
              warehouse.smartSupplyStore = addFiniteCap(warehouse.smartSupplyStore, smartSupplyDelta);
            }
          }

          //Make sure we have enough resources to make our products
          let producibleFrac = 1;
          for (const [reqMatName, reqQty] of getRecordEntries(product.requiredMaterials)) {
            const req = reqQty * prod;
            if (req > 0 && warehouse.materials[reqMatName].stored < req) {
              producibleFrac = Math.min(producibleFrac, warehouse.materials[reqMatName].stored / req);
            }
          }
          if (!Number.isFinite(producibleFrac) || producibleFrac < 0) {
            producibleFrac = 0;
          }

          // Make our products if they are producible
          if (producibleFrac > 0 && prod > 0) {
            let avgQlt = 1;
            for (const [reqMatName, reqQty] of getRecordEntries(product.requiredMaterials)) {
              const reqMatQtyNeeded = reqQty * prod * producibleFrac;
              // producibleFrac already takes into account that we have enough stored
              // Math.max is used here to avoid stored becoming negative (which can lead to NaNs)
              /**
               * material.stored can become negative due to floating-point inaccuracy.
               *
               * Let's check this situation: Tobacco: 1 Plants -> 1 Product. In this situation, we have:
               * - reqQty = 1
               * - producableFrac = material.stored / prod
               * - reqMatQtyNeeded = prod * material.stored / prod
               *
               * Due to floating-point inaccuracy, "prod * material.stored / prod" may be slightly greater than
               * "material.stored". Example numbers from a real test run:
               * - warehouse.materials[reqMatName].stored: 942118
               * - prod: 176915618.50773352
               * - producableFrac: 0.005325239274783516
               * - reqMatQtyNeeded: 942118.0000000001
               */
              warehouse.materials[reqMatName].stored = Math.max(
                0,
                warehouse.materials[reqMatName].stored - reqMatQtyNeeded,
              );
              warehouse.materials[reqMatName].productionAmount -=
                reqMatQtyNeeded / (corpConstants.secondsPerMarketCycle * marketCycles);
              avgQlt += warehouse.materials[reqMatName].quality;
            }
            const reqMatCount = Object.keys(product.requiredMaterials).length;
            if (reqMatCount > 0) {
              avgQlt /= reqMatCount;
            }
            const tempEffRat = Math.min(product.rating, avgQlt * Math.pow(product.rating, 0.5));
            const produced = prod * producibleFrac;
            const totalStored = product.cityData[city].stored + produced;
            //Effective Rating
            if (totalStored > 0) {
              product.cityData[city].effectiveRating = weightedAverageFinite(
                product.cityData[city].effectiveRating,
                product.cityData[city].stored,
                tempEffRat,
                produced,
              );
            }
            //Quantity
            product.cityData[city].stored += produced;
          }

          //Keep track of production Per second
          product.cityData[city].productionAmount =
            (prod * producibleFrac) / (corpConstants.secondsPerMarketCycle * marketCycles);
          break;
        }
        case "SALE":
          totalProfit = addFiniteCap(
            totalProfit,
            this.processSaleState(marketCycles, product, corporation, office, warehouse),
          );
          break;
        case "START":
        case "PURCHASE":
        case "EXPORT":
          break;
        default:
          throwIfReachable(state);
      } //End switch(this.state)
      this.updateWarehouseSizeUsed(warehouse);
    }
    return totalProfit;
  }

  resetImports(state: CorpStateName): void {
    //At the start of the export state, set the imports of everything to 0
    if (state === "EXPORT") {
      for (const warehouse of getRecordValues(this.warehouses)) {
        for (const material of getRecordValues(warehouse.materials)) {
          material.importAmount = 0;
        }
      }
    }
  }

  discontinueProduct(productName: string): void {
    this.products.delete(productName);
  }

  getAdVertCost(): number {
    return 1e9 * Math.pow(1.06, this.numAdVerts);
  }

  applyAdVert(corporation: Corporation): void {
    const advMult = corporation.getAdvertisingMultiplier() * this.getAdvertisingMultiplier();
    const awareness = (this.awareness + 3 * advMult) * (1.005 * advMult);
    this.awareness = Math.min(awareness, Number.MAX_VALUE);

    const popularity = (this.popularity + 1 * advMult) * ((1 + getRandomIntInclusive(1, 3) / 200) * advMult);
    this.popularity = Math.min(popularity, Number.MAX_VALUE);

    ++this.numAdVerts;
  }

  // Returns how much of a material can be produced based of office productivity (employee stats)
  getOfficeProductivity(office: OfficeSpace, params: { forProduct?: boolean } = {}): number {
    const opProd = office.employeeProductionByJob[CorpEmployeeJob.Operations];
    const engrProd = office.employeeProductionByJob[CorpEmployeeJob.Engineer];
    const mgmtProd = office.employeeProductionByJob[CorpEmployeeJob.Management];
    const total = opProd + engrProd + mgmtProd;

    if (total <= 0) return 0;

    // Management is a multiplier for the production from Operations and Engineers
    const mgmtFactor = 1 + mgmtProd / (1.2 * total);

    // For production, Operations is slightly more important than engineering
    // Both Engineering and Operations have diminishing returns
    const prod = (Math.pow(opProd, 0.4) + Math.pow(engrProd, 0.3)) * mgmtFactor;

    // Generic multiplier for the production. Used for game-balancing purposes
    const balancingMult = 0.05;

    if (params && params.forProduct) {
      // Products are harder to create and therefore have less production
      return 0.5 * balancingMult * prod;
    } else {
      return balancingMult * prod;
    }
  }

  // Returns a multiplier based on the office' 'Business' employees that affects sales
  getBusinessFactor(office: OfficeSpace): number {
    const businessProd = 1 + office.employeeProductionByJob[CorpEmployeeJob.Business];

    return calculateEffectWithFactors(businessProd, 0.26, 10e3);
  }

  //Returns a set of multipliers based on the Industry's awareness, popularity, and advFac. This
  //multiplier affects sales. The result is:
  //  [Total sales mult, total awareness mult, total pop mult, awareness/pop ratio mult]
  getAdvertisingFactors(): [
    totalFactor: number,
    awarenessFactor: number,
    popularityFactor: number,
    ratioFactor: number,
  ] {
    const safeAwareness = Number.isFinite(this.awareness) && this.awareness > 0 ? this.awareness : 0;
    const safePopularity = Number.isFinite(this.popularity) && this.popularity > 0 ? this.popularity : 0;
    const safeAdvFactor =
      Number.isFinite(this.advertisingFactor) && this.advertisingFactor >= 0 ? this.advertisingFactor : 0;
    const awarenessFac = Math.pow(safeAwareness + 1, safeAdvFactor);
    const popularityFac = Math.pow(safePopularity + 1, safeAdvFactor);
    const ratioFac = safeAwareness === 0 ? 0.01 : Math.max((safePopularity + 0.001) / safeAwareness, 0.01);
    const totalFac = Math.pow(awarenessFac * popularityFac * ratioFac, 0.85);
    return [totalFac, awarenessFac, popularityFac, ratioFac];
  }

  //Returns a multiplier based on a materials demand and competition that affects sales
  getMarketFactor(item: Material | Product): number {
    return Math.max(0.1, (item.demand * (100 - item.competition)) / 100);
  }

  // Returns a boolean indicating whether this Industry has the specified Research
  hasResearch(name: CorpResearchName): boolean {
    return this.researched.has(name);
  }

  updateResearchTree(): void {
    if (this.treeInitialized) return;
    const researchTree = IndustryResearchTrees[this.industry];
    if (!researchTree) {
      this.treeInitialized = true;
      return;
    }
    // Need to populate the tree in case we are loading a game.
    for (const research of this.researched) researchTree.research(research);
    // Also need to load researches from the tree in case we are making a new division.
    for (const research of researchTree.researched) this.researched.add(research);
    this.treeInitialized = true;
  }

  // Get multipliers from Research
  getAdvertisingMultiplier(): number {
    const researchTree = IndustryResearchTrees[this.industry];
    if (!researchTree) return 1;
    this.updateResearchTree();
    return researchTree.getAdvertisingMultiplier();
  }

  getEmployeeChaMultiplier(): number {
    const researchTree = IndustryResearchTrees[this.industry];
    if (!researchTree) return 1;
    this.updateResearchTree();
    return researchTree.getEmployeeChaMultiplier();
  }

  getEmployeeCreMultiplier(): number {
    const researchTree = IndustryResearchTrees[this.industry];
    if (!researchTree) return 1;
    this.updateResearchTree();
    return researchTree.getEmployeeCreMultiplier();
  }

  getEmployeeEffMultiplier(): number {
    const researchTree = IndustryResearchTrees[this.industry];
    if (!researchTree) return 1;
    this.updateResearchTree();
    return researchTree.getEmployeeEffMultiplier();
  }

  getEmployeeIntMultiplier(): number {
    const researchTree = IndustryResearchTrees[this.industry];
    if (!researchTree) return 1;
    this.updateResearchTree();
    return researchTree.getEmployeeIntMultiplier();
  }

  getProductionMultiplier(): number {
    const researchTree = IndustryResearchTrees[this.industry];
    if (!researchTree) return 1;
    this.updateResearchTree();
    return researchTree.getProductionMultiplier();
  }

  getProductProductionMultiplier(): number {
    const researchTree = IndustryResearchTrees[this.industry];
    if (!researchTree) return 1;
    this.updateResearchTree();
    return researchTree.getProductProductionMultiplier();
  }

  getSalesMultiplier(): number {
    const researchTree = IndustryResearchTrees[this.industry];
    if (!researchTree) return 1;
    this.updateResearchTree();
    return researchTree.getSalesMultiplier();
  }

  getScientificResearchMultiplier(): number {
    const researchTree = IndustryResearchTrees[this.industry];
    if (!researchTree) return 1;
    this.updateResearchTree();
    return researchTree.getScientificResearchMultiplier();
  }

  getStorageMultiplier(): number {
    const researchTree = IndustryResearchTrees[this.industry];
    if (!researchTree) return 1;
    this.updateResearchTree();
    return researchTree.getStorageMultiplier();
  }

  /** Custom load handling */
  static jsonReviver(value: IReviverValue): Division {
    if (!isObject(value.data)) {
      return null as unknown as Division;
    }
    const data = value.data;
    const division = new Division();
    const divisionRecord = division as unknown as Record<string, unknown>;
    const allowedKeys = Division.includedKeys ?? Object.keys(division);
    for (const key of allowedKeys) {
      if (
        FORBIDDEN_DIVISION_REVIVER_KEYS.has(key) ||
        typeof divisionRecord[key] === "function" ||
        !Object.hasOwn(data, key)
      ) {
        continue;
      }
      const val = data[key];
      if (val !== undefined) {
        divisionRecord[key] = val;
      }
    }
    // division.type was renamed to division.industry in v3.0.0.
    if (Object.hasOwn(data, "type") && isAllowedIndustry(data.type)) {
      division.industry = data.type;
    }
    if (!isAllowedIndustry(division.industry)) {
      division.industry = IndustryType.Agriculture;
    }

    division.offices = sanitizeOffices(division.offices);
    division.warehouses = sanitizeWarehouses(division.warehouses);
    division.products = sanitizeProducts(division.products);
    division.researched = sanitizeResearched(division.researched);
    division.requiredMaterials = sanitizeRequiredMaterials(division.requiredMaterials);
    division.producedMaterials = sanitizeProducedMaterials(division.producedMaterials);

    if (typeof division.name !== "string") {
      division.name = "DefaultDivisionName";
    }
    if (typeof division.makesProducts !== "boolean") {
      division.makesProducts = false;
    }
    if (typeof division.newInd !== "boolean") {
      division.newInd = true;
    }
    if (
      typeof division.researchPoints !== "number" ||
      !Number.isFinite(division.researchPoints) ||
      division.researchPoints < 0
    ) {
      division.researchPoints = 0;
    }
    if (typeof division.awareness !== "number" || !Number.isFinite(division.awareness) || division.awareness < 0) {
      division.awareness = 0;
    }
    if (typeof division.popularity !== "number" || !Number.isFinite(division.popularity) || division.popularity < 0) {
      division.popularity = 0;
    }
    if (
      typeof division.startingCost !== "number" ||
      !Number.isFinite(division.startingCost) ||
      division.startingCost < 0
    ) {
      division.startingCost = 0;
    }
    if (
      typeof division.realEstateFactor !== "number" ||
      !Number.isFinite(division.realEstateFactor) ||
      division.realEstateFactor < 0
    ) {
      division.realEstateFactor = 0;
    }
    if (
      typeof division.researchFactor !== "number" ||
      !Number.isFinite(division.researchFactor) ||
      division.researchFactor < 0
    ) {
      division.researchFactor = 0;
    }
    if (
      typeof division.hardwareFactor !== "number" ||
      !Number.isFinite(division.hardwareFactor) ||
      division.hardwareFactor < 0
    ) {
      division.hardwareFactor = 0;
    }
    if (
      typeof division.robotFactor !== "number" ||
      !Number.isFinite(division.robotFactor) ||
      division.robotFactor < 0
    ) {
      division.robotFactor = 0;
    }
    if (
      typeof division.aiCoreFactor !== "number" ||
      !Number.isFinite(division.aiCoreFactor) ||
      division.aiCoreFactor < 0
    ) {
      division.aiCoreFactor = 0;
    }
    if (
      typeof division.advertisingFactor !== "number" ||
      !Number.isFinite(division.advertisingFactor) ||
      division.advertisingFactor < 0
    ) {
      division.advertisingFactor = 0;
    }
    if (
      typeof division.productionMult !== "number" ||
      !Number.isFinite(division.productionMult) ||
      division.productionMult <= 0
    ) {
      division.productionMult = 1;
    }
    if (typeof division.lastCycleRevenue !== "number" || !Number.isFinite(division.lastCycleRevenue)) {
      division.lastCycleRevenue = 0;
    }
    if (typeof division.lastCycleExpenses !== "number" || !Number.isFinite(division.lastCycleExpenses)) {
      division.lastCycleExpenses = 0;
    }
    if (typeof division.thisCycleRevenue !== "number" || !Number.isFinite(division.thisCycleRevenue)) {
      division.thisCycleRevenue = 0;
    }
    if (typeof division.thisCycleExpenses !== "number" || !Number.isFinite(division.thisCycleExpenses)) {
      division.thisCycleExpenses = 0;
    }
    if (typeof division.numAdVerts !== "number" || !Number.isFinite(division.numAdVerts) || division.numAdVerts < 0) {
      division.numAdVerts = 0;
    }
    return division;
  }

  static includedKeys = makeSerializable("Division", Division, { removedKeys: ["treeInitialized"] });
}
