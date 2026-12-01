// Function that returns the next Company Position in the "ladder"
// i.e. the next position to get promoted to
import type { Company } from "./Company";
import type { CompanyPosition } from "./CompanyPosition";
import { CompanyPositions } from "./CompanyPositions";

export function getNextCompanyPositionHelper(currPos: CompanyPosition | null): CompanyPosition | null {
  if (!currPos) return null;

  const nextPosName = currPos.nextPosition;
  if (!nextPosName) return null;

  return CompanyPositions[nextPosName];
}

export function getNextOfferedCompanyPosition(
  company: Company,
  currPos: CompanyPosition | null,
): CompanyPosition | null {
  if (!currPos) return null;

  const visited = new Set<string>([currPos.name]);
  let nextPos = getNextCompanyPositionHelper(currPos);
  while (nextPos !== null) {
    if (visited.has(nextPos.name)) {
      return null;
    }
    visited.add(nextPos.name);
    if (company.hasPosition(nextPos)) {
      return nextPos;
    }
    nextPos = getNextCompanyPositionHelper(nextPos);
  }
  return null;
}
