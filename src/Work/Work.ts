import type { PromisePair } from "../Types/Promises";
import type { Task } from "@nsdefs";
import { CONSTANTS } from "../Constants";

/**
 * Maximum cycles accepted in a single loop-based work tick or on revive (30 days at 200ms/cycle).
 */
export const MAX_WORK_CYCLES = 12_960_000;
export const MAX_WORK_MS = MAX_WORK_CYCLES * CONSTANTS.MilliPerCycle;

export abstract class BaseWork {
  // Make this field private to ensure it's not included in the save data.
  #nextCompletionPromisePair: PromisePair<void> = { promise: null, resolve: null };

  get nextCompletion(): Promise<void> {
    if (!this.#nextCompletionPromisePair.promise) {
      this.#nextCompletionPromisePair.promise = new Promise((r) => (this.#nextCompletionPromisePair.resolve = r));
    }
    return this.#nextCompletionPromisePair.promise;
  }

  resolveNextCompletion(): void {
    if (this.#nextCompletionPromisePair.resolve) {
      this.#nextCompletionPromisePair.resolve();
      this.#nextCompletionPromisePair.resolve = null;
      this.#nextCompletionPromisePair.promise = null;
    }
  }
}

export abstract class PlayerBaseWork extends BaseWork {
  type: WorkType;
  singularity: boolean;
  cyclesWorked: number;
  constructor(type: WorkType, singularity: boolean) {
    super();
    this.type = type;
    this.singularity = singularity;
    this.cyclesWorked = 0;
  }

  abstract process(cycles: number): boolean;
  /**
   * Child classes that override this function must call `this.resolveNextCompletion()` when appropriate to ensure the
   * completion promise is resolved.
   */
  finish(__cancelled: boolean, __suppressDialog?: boolean): void {
    this.resolveNextCompletion();
  }
  abstract APICopy(): Task;
}

export enum WorkType {
  CRIME = "CRIME",
  CLASS = "CLASS",
  CREATE_PROGRAM = "CREATE_PROGRAM",
  GRAFTING = "GRAFTING",
  FACTION = "FACTION",
  COMPANY = "COMPANY",
}

export function sanitizeNonNegativeWorkNumber(value: unknown, max?: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return 0;
  }
  if (value === 0) {
    return 0;
  }
  return max !== undefined && Number.isFinite(max) && max >= 0 ? Math.min(value, max) : value;
}

export function sanitizePlayerBaseWork(
  work: PlayerBaseWork,
  expectedType: WorkType,
  defaultSingularity: boolean,
): void {
  work.type = expectedType;
  work.cyclesWorked = sanitizeNonNegativeWorkNumber(work.cyclesWorked);
  if (typeof work.singularity !== "boolean") {
    work.singularity = defaultSingularity;
  }
}
