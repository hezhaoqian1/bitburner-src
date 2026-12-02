import { CityName, CorpEmployeeJob, CorpUnlockName, IndustryType } from "@enums";
import type { CorpIndustryData, CorpMaterialName } from "@nsdefs";
import { EventEmitter } from "../utils/EventEmitter";
import type { Corporation } from "./Corporation";
import type { Division } from "./Division";

export const CorpGuidanceEvents = new EventEmitter<[]>();

/**
 * Session-only UI preference for the Corporation Setup Guide banner.
 * `null` follows the automatic collapse rule (`corp.public || corp.fundingRound >= 2`);
 * `true` forces hidden; `false` forces expanded.
 */
let corpGuideDismissed: boolean | null = null;

export function isCorpGuideDismissed(): boolean {
  return corpGuideDismissed === true;
}

export function getCorpGuideManualState(): boolean | null {
  return corpGuideDismissed;
}

export function isCorpGuideHidden(autoCollapsed: boolean): boolean {
  return corpGuideDismissed !== null ? corpGuideDismissed : autoCollapsed;
}

export function setCorpGuideDismissed(dismissed: boolean): void {
  if (corpGuideDismissed === dismissed) return;
  corpGuideDismissed = dismissed;
  CorpGuidanceEvents.emit();
}

export function resetCorpGuideDismissal(): void {
  if (corpGuideDismissed === null) return;
  corpGuideDismissed = null;
  CorpGuidanceEvents.emit();
}

export function isSellAmountActive(amount: string | number): boolean {
  if (typeof amount === "number") {
    return Number.isFinite(amount) && amount > 0;
  }
  const trimmed = amount.trim();
  if (trimmed === "") return false;
  const parsed = Number(trimmed);
  if (!Number.isNaN(parsed)) {
    return Number.isFinite(parsed) && parsed > 0;
  }
  return true;
}

export function isSellPriceDiscarding(price: string | number): boolean {
  if (typeof price === "number") {
    return price === 0;
  }
  const trimmed = price.trim();
  if (trimmed === "") return false;
  const parsed = Number(trimmed);
  return !Number.isNaN(parsed) && parsed === 0;
}

export function isSellPriceMissingOrZero(price: string | number): boolean {
  if (typeof price === "number") {
    return !Number.isFinite(price) || price <= 0;
  }
  const trimmed = price.trim();
  if (trimmed === "") return true;
  const parsed = Number(trimmed);
  if (!Number.isNaN(parsed)) {
    return !Number.isFinite(parsed) || parsed <= 0;
  }
  return false;
}

export interface CorpOnboardingStep {
  id: string;
  label: string;
  done: boolean;
  detail: string;
}

export interface CorpOnboardingChecklist {
  steps: CorpOnboardingStep[];
  completedCount: number;
  totalCount: number;
  autoCollapsed: boolean;
  nextStep: CorpOnboardingStep | null;
}

export function getCorporationOnboardingChecklist(
  corp: Corporation,
  industriesData: Partial<Record<IndustryType, CorpIndustryData>>,
): CorpOnboardingChecklist {
  const divisions = [...corp.divisions.values()];
  const hasDivision = divisions.length > 0;

  let hasAnyEmployee = false;
  let hasAssignedEmployee = false;
  let hasOutputSellOrder = false;
  let activeOfficeCount = 0;
  let allActiveOfficesHealthy = true;

  for (const division of divisions) {
    for (const office of Object.values(division.offices)) {
      if (!office) continue;
      if (office.numEmployees > 0) {
        hasAnyEmployee = true;
        activeOfficeCount++;
        if (
          !Number.isFinite(office.avgEnergy) ||
          !Number.isFinite(office.avgMorale) ||
          office.avgEnergy < 90 ||
          office.avgMorale < 90
        ) {
          allActiveOfficesHealthy = false;
        }
        const assignedCount = Object.entries(office.employeeNextJobs).reduce((acc, [job, count]) => {
          if (job === CorpEmployeeJob.Unassigned) return acc;
          return acc + (Number.isFinite(count) && count > 0 ? count : 0);
        }, 0);
        if (assignedCount > 0) {
          hasAssignedEmployee = true;
        }
      }
    }

    const producedMaterials = industriesData[division.industry]?.producedMaterials ?? division.producedMaterials;
    if (producedMaterials.length > 0) {
      for (const warehouse of Object.values(division.warehouses)) {
        if (!warehouse) continue;
        for (const matName of producedMaterials) {
          const mat = warehouse.materials[matName];
          if (!mat) continue;
          const activeAmt = isSellAmountActive(mat.desiredSellAmount);
          const hasRevenuePrice = mat.marketTa1 || mat.marketTa2 || !isSellPriceMissingOrZero(mat.desiredSellPrice);
          if (activeAmt && hasRevenuePrice) {
            hasOutputSellOrder = true;
          }
        }
      }
    }

    if (!hasOutputSellOrder && division.makesProducts) {
      for (const product of division.products.values()) {
        for (const cityData of Object.values(product.cityData)) {
          if (!cityData) continue;
          const activeAmt = isSellAmountActive(cityData.desiredSellAmount);
          const hasRevenuePrice =
            product.marketTa1 || product.marketTa2 || !isSellPriceMissingOrZero(cityData.desiredSellPrice);
          if (activeAmt && hasRevenuePrice) {
            hasOutputSellOrder = true;
          }
        }
      }
    }
  }

  const hasSmartSupply = corp.unlocks.has(CorpUnlockName.SmartSupply);
  const officesHealthy = activeOfficeCount > 0 && allActiveOfficesHealthy;
  const smartSupplyOrHealthyDone = hasSmartSupply || officesHealthy;

  const netProfit = corp.revenue - corp.expenses;
  const isProfitable = Number.isFinite(netProfit) && netProfit > 0;
  const profitStepDone = isProfitable || corp.fundingRound >= 1 || corp.public;

  const steps: CorpOnboardingStep[] = [
    {
      id: "create-division",
      label: "Create your first division",
      done: hasDivision,
      detail: hasDivision
        ? `${divisions.length} division${divisions.length === 1 ? "" : "s"} active.`
        : "Pick a recommended starter industry (Agriculture, Refinery, or Restaurant) to begin generating revenue.",
    },
    {
      id: "hire-assign",
      label: "Hire & assign employees",
      done: hasAssignedEmployee,
      detail: hasAssignedEmployee
        ? "Employees hired and assigned to office roles."
        : hasAnyEmployee
        ? "Assign Unassigned employees to Operations, Engineer, Business, Management, or R&D in the Office panel."
        : "Each new division starts with 3 empty office slots in Sector-12 — hire employees and assign them to jobs.",
    },
    {
      id: "set-sell-orders",
      label: "Set Sell orders for produced materials",
      done: hasOutputSellOrder,
      detail: hasOutputSellOrder
        ? "Active revenue-earning Sell order configured."
        : "In your division's Warehouse, click Sell on produced outputs and use 'Set MAX / MP' (avoid price 0, which discards items for free).",
    },
    {
      id: "smart-supply-morale",
      label: "Unlock Smart Supply & keep Energy / Morale high",
      done: smartSupplyOrHealthyDone,
      detail:
        hasSmartSupply && officesHealthy
          ? "Smart Supply unlocked and office Energy & Morale are 90+."
          : hasSmartSupply
          ? "Smart Supply unlocked! Keep office Energy & Morale at 90+ (Buy Tea / Throw Party) for full productivity."
          : officesHealthy
          ? "Office Energy & Morale are 90+! Unlock Smart Supply ($25b in Unlocks) to auto-buy exact input amounts."
          : "Unlock Smart Supply ($25b in Unlocks) to prevent warehouse stalls, and keep office Energy & Morale at 90+ (Buy Tea / Throw Party).",
    },
    {
      id: "positive-profit",
      label: "Reach positive profit before Round 1 Investors / Going Public",
      done: profitStepDone,
      detail: corp.public
        ? "Corporation is publicly traded."
        : corp.fundingRound >= 1
        ? `Funding Round ${corp.fundingRound} completed — grow profit further before later rounds or going public.`
        : isProfitable
        ? "Turning a profit! Investor offers scale strongly with profit — check Find Investors when ready."
        : "Let production and sales reach positive Total Profit before accepting Round 1 Investors or Going Public.",
    },
  ];

  const completedCount = steps.filter((s) => s.done).length;
  const autoCollapsed = corp.public || corp.fundingRound >= 2;
  const nextStep = steps.find((s) => !s.done) ?? null;

  return {
    steps,
    completedCount,
    totalCount: steps.length,
    autoCollapsed,
    nextStep,
  };
}

export interface DivisionDiagnostics {
  warehouseFull: boolean;
  smartSupplyUnlockedButOff: boolean;
  unassignedCount: number;
  lowEnergy: boolean;
  lowMorale: boolean;
  missingSellOutputs: CorpMaterialName[];
  discardingOutputs: CorpMaterialName[];
}

export function getDivisionDiagnostics(
  corp: Corporation,
  division: Division,
  city: CityName,
  industriesData: Partial<Record<IndustryType, CorpIndustryData>>,
): DivisionDiagnostics {
  const warehouse = division.warehouses[city];
  const office = division.offices[city];

  const warehouseFull = Boolean(
    warehouse && Number.isFinite(warehouse.size) && warehouse.size > 0 && warehouse.sizeUsed >= warehouse.size,
  );
  const smartSupplyUnlockedButOff = Boolean(
    warehouse && corp.unlocks.has(CorpUnlockName.SmartSupply) && !warehouse.smartSupplyEnabled,
  );
  const rawUnassigned = office ? office.employeeNextJobs[CorpEmployeeJob.Unassigned] : 0;
  const unassignedCount = Number.isFinite(rawUnassigned) && rawUnassigned > 0 ? rawUnassigned : 0;
  const lowEnergy = Boolean(
    office && office.numEmployees > 0 && Number.isFinite(office.avgEnergy) && office.avgEnergy < 90,
  );
  const lowMorale = Boolean(
    office && office.numEmployees > 0 && Number.isFinite(office.avgMorale) && office.avgMorale < 90,
  );

  const missingSellOutputs: CorpMaterialName[] = [];
  const discardingOutputs: CorpMaterialName[] = [];

  if (warehouse) {
    const producedMaterials = industriesData[division.industry]?.producedMaterials ?? division.producedMaterials;
    for (const matName of producedMaterials) {
      const mat = warehouse.materials[matName];
      if (!mat) continue;
      const activeAmt = isSellAmountActive(mat.desiredSellAmount);
      const taOverride = mat.marketTa1 || mat.marketTa2;
      if (!activeAmt) {
        missingSellOutputs.push(matName);
      } else if (!taOverride && isSellPriceDiscarding(mat.desiredSellPrice)) {
        discardingOutputs.push(matName);
      } else if (!taOverride && isSellPriceMissingOrZero(mat.desiredSellPrice)) {
        missingSellOutputs.push(matName);
      }
    }
  }

  return {
    warehouseFull,
    smartSupplyUnlockedButOff,
    unassignedCount,
    lowEnergy,
    lowMorale,
    missingSellOutputs,
    discardingOutputs,
  };
}
