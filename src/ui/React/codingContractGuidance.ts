export interface ContractTryStatus {
  severity: "error" | "warning" | "info";
  remaining: number;
  maxTries: number;
  label: string;
  warningText: string | null;
}

export interface ContractFormatValidator {
  isValid(answer: unknown): boolean | { success: boolean; message?: string };
}

export interface ContractFormatCheckResult {
  valid: boolean;
  message: string;
}

/**
 * BigInt-safe serializer for Coding Contract data (e.g., Square Root contracts hold bigint data).
 * Never calls any solver/answer method.
 */
export function serializeContractDataForCopy(data: unknown): string {
  if (data === undefined) {
    return "";
  }
  if (typeof data === "bigint") {
    return data.toString();
  }
  if (typeof data === "string") {
    return data;
  }
  try {
    const serialized = JSON.stringify(data, (_key, value: unknown) =>
      typeof value === "bigint" ? value.toString() : value,
    );
    return serialized ?? String(data);
  } catch {
    return String(data);
  }
}

export function getContractTryStatus(remaining: number, maxTries: number): ContractTryStatus {
  const safeMax = Number.isFinite(maxTries) && maxTries > 0 ? Math.floor(maxTries) : 1;
  const safeRemaining = Number.isFinite(remaining) ? Math.max(0, Math.floor(remaining)) : 0;
  const label = `${safeRemaining} / ${safeMax} ${safeRemaining === 1 ? "try" : "tries"} remaining`;

  if (safeRemaining <= 1) {
    return {
      severity: "error",
      remaining: safeRemaining,
      maxTries: safeMax,
      label,
      warningText: "Final try — a wrong answer self-destructs this contract!",
    };
  }
  if (safeRemaining === 2) {
    return {
      severity: "warning",
      remaining: safeRemaining,
      maxTries: safeMax,
      label,
      warningText: "Only 2 tries remaining — double-check your answer before submitting.",
    };
  }
  return {
    severity: "info",
    remaining: safeRemaining,
    maxTries: safeMax,
    label,
    warningText: null,
  };
}

/**
 * On-demand format check wrapping `contract.isValid(rawAnswer)` ONLY.
 * Never calls getAnswer(), isSolution(), or solver().
 */
export function checkContractAnswerFormat(
  contract: ContractFormatValidator,
  rawAnswer: string,
): ContractFormatCheckResult {
  const result = contract.isValid(rawAnswer);
  const valid = typeof result === "boolean" ? result : Boolean(result?.success);
  if (valid) {
    return {
      valid: true,
      message: "Format matches expected answer type (checks syntax/type only, not correctness).",
    };
  }
  const detail =
    typeof result === "object" && result !== null && typeof result.message === "string" && result.message.length > 0
      ? result.message
      : "Answer format does not match the expected type for this contract.";
  return {
    valid: false,
    message: `${detail} Invalid formatting does not consume a try.`,
  };
}
