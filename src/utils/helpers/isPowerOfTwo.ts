/**
 * Determines if the number is a power of 2
 * @param n The number to check.
 */
export function isPowerOfTwo(n: number): boolean {
  if (!Number.isInteger(n) || n <= 0) {
    return false;
  }

  const exp = Math.round(Math.log2(n));
  return exp >= 0 && exp <= 1023 && 2 ** exp === n;
}
