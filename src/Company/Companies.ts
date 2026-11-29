// Constructs all CompanyPosition objects using the metadata in data/companypositions.ts
import { getCompaniesMetadata } from "./data/CompaniesMetadata";
import { Company } from "./Company";
import { Reviver } from "../utils/GenericReviver";
import { assertLoadingType, isObject } from "../utils/TypeAssertion";
import { CompanyName } from "./Enums";
import { PartialRecord, createEnumKeyedRecord } from "../Types/Record";
import { getEnumHelper } from "../utils/EnumHelper";
import { clampNumber } from "../utils/helpers/clampNumber";

export const Companies: Record<CompanyName, Company> = (() => {
  const metadata = getCompaniesMetadata();
  return createEnumKeyedRecord(CompanyName, (name) => new Company(metadata[name]));
})();

type SavegameCompany = { favor?: number; playerReputation?: number };

// Used to load Companies map from a save
export function loadCompanies(saveString: string): void {
  for (const companyName of getEnumHelper("CompanyName").valueArray) {
    Companies[companyName].prestigeSourceFile();
  }
  if (typeof saveString !== "string" || saveString.trim() === "") {
    return;
  }
  let loadedCompanies: unknown;
  try {
    loadedCompanies = JSON.parse(saveString, Reviver) as unknown;
  } catch (error) {
    console.error("Failed to parse CompaniesSave:", error);
    return;
  }
  // This loading method allows invalid data in player save, but just ignores anything invalid
  if (!isObject(loadedCompanies)) return;
  for (const [loadedCompanyName, loadedCompany] of Object.entries(loadedCompanies)) {
    if (!getEnumHelper("CompanyName").isMember(loadedCompanyName)) continue;
    if (!isObject(loadedCompany)) continue;
    const company = Companies[loadedCompanyName];
    assertLoadingType<SavegameCompany>(loadedCompany);
    const { playerReputation: loadedRep, favor: loadedFavor } = loadedCompany;
    if (typeof loadedRep === "number" && loadedRep >= 0) {
      // `playerReputation` must be in [0, Number.MAX_VALUE].
      company.playerReputation = clampNumber(loadedRep, 0);
    }
    if (typeof loadedFavor === "number" && loadedFavor >= 0) {
      // `favor` must be in [0, MaxFavor]. This rule will be enforced in the `setFavor` function.
      company.setFavor(loadedFavor);
    }
  }
}

// Most companies are usually at default values, so we'll only save the companies with non-default data
export function getCompaniesSave(): PartialRecord<CompanyName, SavegameCompany> {
  const save: PartialRecord<CompanyName, SavegameCompany> = {};
  for (const companyName of getEnumHelper("CompanyName").valueArray) {
    const { favor, playerReputation } = Companies[companyName];
    if (favor || playerReputation) {
      save[companyName] = { favor: favor || undefined, playerReputation: playerReputation || undefined };
    }
  }
  return save;
}
