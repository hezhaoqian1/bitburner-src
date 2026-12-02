export const CASINO_WINNINGS_LIMIT = 10e9;

export interface CasinoCapStatus {
  winnings: number;
  limit: number;
  remaining: number;
  isBanned: boolean;
}

export interface ParsedCasinoBet {
  valid: boolean;
  value: number;
  clamped: boolean;
  reason: "ok" | "invalid" | "non_positive";
}

const STRICT_NUMERIC_PATTERN = /^[+-]?(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?$/i;

/**
 * Matches src/Casino/Game.ts:14 (`Player.getCasinoWinnings() > 10e9`) 1:1.
 * Strict `>` means exactly $10b is NOT banned, while $10b + $1 IS banned.
 */
export function getCasinoCapStatus(winnings: number): CasinoCapStatus {
  const safeWinnings = Number.isFinite(winnings) ? winnings : 0;
  const isBanned = safeWinnings > CASINO_WINNINGS_LIMIT;
  const remaining = Math.max(0, CASINO_WINNINGS_LIMIT - Math.max(0, safeWinnings));
  return {
    winnings: safeWinnings,
    limit: CASINO_WINNINGS_LIMIT,
    remaining,
    isBanned,
  };
}

/**
 * Strict casino bet parser: rejects blank, trailing junk ("100abc"), "Infinity",
 * NaN, and <= 0 while intentionally clamping valid large finite numbers to maxBet.
 */
export function parseCasinoBetInput(raw: string, maxBet: number): ParsedCasinoBet {
  const trimmed = raw.trim();
  if (!STRICT_NUMERIC_PATTERN.test(trimmed)) {
    return { valid: false, value: 0, clamped: false, reason: "invalid" };
  }

  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) {
    return { valid: false, value: 0, clamped: false, reason: "invalid" };
  }

  const rounded = Math.round(parsed);
  if (!Number.isFinite(rounded)) {
    return { valid: false, value: 0, clamped: false, reason: "invalid" };
  }

  if (rounded <= 0) {
    return { valid: false, value: 0, clamped: false, reason: "non_positive" };
  }

  const safeMax = Number.isFinite(maxBet) && maxBet > 0 ? Math.floor(maxBet) : 1;
  if (rounded > safeMax) {
    return { valid: true, value: safeMax, clamped: true, reason: "ok" };
  }

  return { valid: true, value: rounded, clamped: false, reason: "ok" };
}

/**
 * Finite-safe quick-bet calculator for Min (0), 10% (0.1), 50% (0.5), Max (1),
 * bounded strictly within [minBet, Math.min(maxBet, Math.max(minBet, Math.floor(safeMoney)))].
 */
export function computeQuickBetAmount(fraction: number, playerMoney: number, maxBet: number, minBet = 1): number {
  const safeMin = Number.isFinite(minBet) && minBet >= 1 ? Math.floor(minBet) : 1;
  const safeMax = Number.isFinite(maxBet) && maxBet >= safeMin ? Math.floor(maxBet) : safeMin;
  const safeFraction = Number.isFinite(fraction) ? Math.max(0, Math.min(1, fraction)) : 0;

  if (safeFraction <= 0) {
    return safeMin;
  }

  const safeMoney = Number.isFinite(playerMoney) && playerMoney > 0 ? Math.floor(playerMoney) : 0;
  const cap = Math.min(safeMax, Math.max(safeMin, safeMoney));
  const raw = safeFraction >= 1 ? cap : Math.floor(safeMoney * safeFraction);
  return Math.max(safeMin, Math.min(cap, raw));
}
