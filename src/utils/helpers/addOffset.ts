/**
 * Adds a random offset to a number within a certain percentage
 * @example
 * // Returns between 95-105
 * addOffset(100, 5);
 * @example
 * // Returns between 63-77
 * addOffSet(70, 10);
 * @param midpoint The number to be the midpoint of the offset range
 * @param percentage The percentage (in a range of 0-100) to offset
 */
export function addOffset(midpoint: number, percentage: number): number {
  const maxPercent = 100;
  if (!Number.isFinite(midpoint) || !Number.isFinite(percentage) || percentage <= 0 || percentage > maxPercent) {
    return midpoint;
  }

  const factor = 1 + (Math.random() * 2 - 1) * (percentage / maxPercent);
  const result = midpoint * factor;
  if (!Number.isFinite(result)) {
    return midpoint >= 0 ? Number.MAX_VALUE : -Number.MAX_VALUE;
  }
  return result;
}
