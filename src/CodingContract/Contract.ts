import { CodingContractName } from "@enums";
import { CodingContractTypes } from "./ContractTypes";

import { type IReviverValue } from "../utils/JSONReviver";
import { makeSerializable } from "../utils/GenericReviver";
import { ContractFilePath, resolveContractFilePath } from "../Paths/ContractFilePath";
import { assertObject, isObject } from "../utils/TypeAssertion";
import type { Result } from "@nsdefs";
import { CodingContractEventEmitter } from "./CodingContractEventEmitter";

// Numeric enum
/** Enum representing the different types of rewards a Coding Contract can give */
export enum CodingContractRewardType {
  FactionReputation,
  FactionReputationAll,
  CompanyReputation,
  Money,
}

// Numeric enum
/** Enum representing the result when trying to solve the Contract */
export enum CodingContractResult {
  Success,
  Failure,
  Cancelled,
  InvalidFormat,
}

/** A class that represents the type of reward a contract gives */
export type ICodingContractReward =
  | {
      type: CodingContractRewardType.Money;
    }
  | {
      type: CodingContractRewardType.FactionReputationAll;
    }
  | {
      type: CodingContractRewardType.CompanyReputation;
    }
  | {
      type: CodingContractRewardType.FactionReputation;
    };

function formatInvalidAnswer(answer: unknown): string {
  if (typeof answer === "symbol") {
    return answer.toString();
  }
  try {
    return String(answer);
  } catch {
    try {
      return Object.prototype.toString.call(answer);
    } catch {
      return `[unprintable ${typeof answer}]`;
    }
  }
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isFiniteNumberArray(value: unknown): value is number[] {
  return Array.isArray(value) && value.length > 0 && value.every(isFiniteNumber);
}

function isRectangularNumberMatrix(value: unknown): boolean {
  if (!Array.isArray(value) || value.length === 0) {
    return false;
  }
  const firstRow: unknown = value[0];
  if (!isFiniteNumberArray(firstRow)) {
    return false;
  }
  const width = firstRow.length;
  for (let i = 1; i < value.length; ++i) {
    const row: unknown = value[i];
    if (!isFiniteNumberArray(row) || row.length !== width) {
      return false;
    }
  }
  return true;
}

function isValidContractState(type: CodingContractName, state: unknown): boolean {
  switch (type) {
    case CodingContractName.FindLargestPrimeFactor:
    case CodingContractName.TotalWaysToSum:
    case CodingContractName.HammingCodesIntegerToEncodedBinary:
      return isFiniteNumber(state);
    case CodingContractName.GenerateIPAddresses:
    case CodingContractName.SanitizeParenthesesInExpression:
    case CodingContractName.HammingCodesEncodedBinaryToInteger:
    case CodingContractName.CompressionIRLECompression:
    case CodingContractName.CompressionIILZDecompression:
    case CodingContractName.CompressionIIILZCompression:
      return typeof state === "string";
    case CodingContractName.SubarrayWithMaximumSum:
    case CodingContractName.ArrayJumpingGame:
    case CodingContractName.ArrayJumpingGameII:
    case CodingContractName.AlgorithmicStockTraderI:
    case CodingContractName.AlgorithmicStockTraderII:
    case CodingContractName.AlgorithmicStockTraderIII:
      return isFiniteNumberArray(state);
    case CodingContractName.UniquePathsInAGridI:
      return (
        Array.isArray(state) &&
        state.length === 2 &&
        isFiniteNumber(state[0]) &&
        isFiniteNumber(state[1]) &&
        state[0] >= 1 &&
        state[1] >= 1
      );
    case CodingContractName.TotalPrimesInRange:
      return Array.isArray(state) && state.length === 2 && isFiniteNumber(state[0]) && isFiniteNumber(state[1]);
    case CodingContractName.TotalWaysToSumII:
    case CodingContractName.AlgorithmicStockTraderIV:
      return Array.isArray(state) && state.length === 2 && isFiniteNumber(state[0]) && isFiniteNumberArray(state[1]);
    case CodingContractName.FindAllValidMathExpressions:
    case CodingContractName.EncryptionICaesarCipher:
      return Array.isArray(state) && state.length === 2 && typeof state[0] === "string" && isFiniteNumber(state[1]);
    case CodingContractName.EncryptionIIVigenereCipher:
      return (
        Array.isArray(state) &&
        state.length === 2 &&
        typeof state[0] === "string" &&
        typeof state[1] === "string" &&
        state[1].length > 0
      );
    case CodingContractName.SquareRoot:
      return (
        Array.isArray(state) &&
        state.length >= 2 &&
        typeof state[0] === "string" &&
        typeof state[1] === "string" &&
        state[0].trim().length > 0 &&
        state[1].trim().length > 0
      );
    case CodingContractName.SpiralizeMatrix:
    case CodingContractName.UniquePathsInAGridII:
    case CodingContractName.ShortestPathInAGrid:
    case CodingContractName.LargestRectangleInAMatrix:
      return isRectangularNumberMatrix(state);
    case CodingContractName.MinimumPathSumInATriangle:
      return Array.isArray(state) && state.length > 0 && state.every(isFiniteNumberArray);
    case CodingContractName.MergeOverlappingIntervals:
      return (
        Array.isArray(state) &&
        state.length > 0 &&
        state.every(
          (pair: unknown) =>
            Array.isArray(pair) && pair.length === 2 && isFiniteNumber(pair[0]) && isFiniteNumber(pair[1]),
        )
      );
    case CodingContractName.Proper2ColoringOfAGraph: {
      if (!Array.isArray(state) || state.length !== 2) {
        return false;
      }
      const vertexCount: unknown = state[0];
      const edges: unknown = state[1];
      if (
        typeof vertexCount !== "number" ||
        !Number.isInteger(vertexCount) ||
        vertexCount < 0 ||
        !Array.isArray(edges)
      ) {
        return false;
      }
      return edges.every(
        (edge: unknown) =>
          Array.isArray(edge) &&
          edge.length === 2 &&
          typeof edge[0] === "number" &&
          typeof edge[1] === "number" &&
          Number.isInteger(edge[0]) &&
          Number.isInteger(edge[1]) &&
          edge[0] >= 0 &&
          edge[0] < vertexCount &&
          edge[1] >= 0 &&
          edge[1] < vertexCount,
      );
    }
    default: {
      const _exhaustive: never = type;
      return Boolean(_exhaustive);
    }
  }
}

/**
 * A Coding Contract is a file that poses a programming-related problem to the Player.
 * The player receives a reward if the problem is solved correctly
 */
export class CodingContract {
  /* Relevant state for the contract's problem */
  state: unknown;

  /* Contract's filename */
  fn: ContractFilePath;

  /* Describes the reward given if this Contract is solved. The reward is actually
       processed outside of this file */
  reward: ICodingContractReward | null;

  /* Scalar for the reward, used to generate lower-value CCTs more frequently */
  rewardScaling: number = 1;

  /* Number of times the Contract has been attempted */
  tries = 0;

  /* String representing the contract's type. Must match type in ContractTypes */
  type: CodingContractName;

  constructor(
    fn = "default.cct",
    type = CodingContractName.FindLargestPrimeFactor,
    reward: ICodingContractReward | null = null,
    rewardScaling: number = 1,
  ) {
    const path = resolveContractFilePath(fn);
    if (!path) {
      throw new Error(`Bad file path while creating a coding contract: ${fn}`);
    }
    if (!CodingContractTypes[type]) {
      throw new Error(`Error: invalid contract type: ${type} please contact developer`);
    }

    this.fn = path;
    this.type = type;
    this.state = CodingContractTypes[type].generate();
    this.reward = reward;
    this.rewardScaling = rewardScaling;
  }

  getAnswer() {
    return CodingContractTypes[this.type].getAnswer(this.state);
  }

  getData(): unknown {
    const func = CodingContractTypes[this.type].getData;
    return func ? func(this.state) : this.state;
  }

  getDescription(): string {
    return CodingContractTypes[this.type].desc(this.getData());
  }

  getDifficulty(): number {
    return CodingContractTypes[this.type].difficulty;
  }

  getMaxNumTries(): number {
    return CodingContractTypes[this.type].numTries ?? 10;
  }

  getType(): CodingContractName {
    return this.type;
  }

  /** Checks if the answer is in the correct format. */
  isValid(answer: unknown): Result<{ answer: unknown }> {
    if (typeof answer === "string") {
      try {
        answer = CodingContractTypes[this.type].convertAnswer(answer);
      } catch (error) {
        return {
          success: false,
          message: `The answer is not in the right format for contract '${this.type}'. Reason: ${
            error instanceof Error ? error.message : formatInvalidAnswer(error)
          }`,
        };
      }
    }
    const isNonFiniteNumber = typeof answer === "number" && !Number.isFinite(answer);
    const result = !isNonFiniteNumber && CodingContractTypes[this.type].validateAnswer(answer);
    if (!result) {
      return {
        success: false,
        message: `The answer is not in the right format for contract '${this.type}'. Got: ${formatInvalidAnswer(
          answer,
        )}`,
      };
    }
    return { success: true, answer };
  }

  isSolution(solution: unknown): {
    result: Exclude<CodingContractResult, CodingContractResult.Cancelled>;
    message?: string;
  } {
    const validationResult = this.isValid(solution);
    if (!validationResult.success) {
      return { result: CodingContractResult.InvalidFormat, message: validationResult.message };
    }
    /**
     * We sometimes need to convert the given solution by calling CodingContractType.convertAnswer() (e.g., Square Root
     * contract) before using it. The conversion is done in CodingContract.isValid().
     */
    solution = validationResult.answer;
    return {
      result: CodingContractTypes[this.type].solver(this.state, solution)
        ? CodingContractResult.Success
        : CodingContractResult.Failure,
    };
  }

  /** Creates a popup to prompt the player to solve the problem */
  async prompt(): Promise<{ result: CodingContractResult; message?: string }> {
    return new Promise((resolve) => {
      CodingContractEventEmitter.emit({
        type: "run",
        data: {
          codingContract: this,
          onClose: () => {
            resolve({ result: CodingContractResult.Cancelled });
          },
          onAttempt: (val: string) => {
            resolve(this.isSolution(val));
          },
        },
      });
    });
  }

  /** Custom load handling */
  static jsonReviver(value: IReviverValue): CodingContract {
    assertObject(value.data);
    const raw = value.data;
    const contract = new CodingContract();

    const rawFn = Object.hasOwn(raw, "fn") ? raw.fn : undefined;
    if (typeof rawFn === "string" && rawFn.length > 0) {
      contract.fn = resolveContractFilePath(rawFn) ?? ("default.cct" as ContractFilePath);
    }

    const rawType = Object.hasOwn(raw, "type") ? raw.type : undefined;
    const normalizedType =
      rawType === "HammingCodes: Integer to encoded Binary"
        ? CodingContractName.HammingCodesIntegerToEncodedBinary
        : rawType;
    const hasValidType = typeof normalizedType === "string" && Object.hasOwn(CodingContractTypes, normalizedType);
    contract.type = hasValidType ? (normalizedType as CodingContractName) : CodingContractName.FindLargestPrimeFactor;

    // In previous versions, there was a data field instead of a state field.
    const rawState = Object.hasOwn(raw, "state") ? raw.state : Object.hasOwn(raw, "data") ? raw.data : undefined;
    let stateValid = false;
    if (hasValidType && rawState !== undefined && rawState !== null && isValidContractState(contract.type, rawState)) {
      contract.state = rawState;
      try {
        contract.getData();
        const desc = contract.getDescription();
        stateValid = typeof desc === "string";
      } catch {
        stateValid = false;
      }
    }
    if (!stateValid) {
      contract.state = CodingContractTypes[contract.type].generate();
    }

    const rawReward = Object.hasOwn(raw, "reward") ? raw.reward : null;
    if (
      isObject(rawReward) &&
      (rawReward.type === CodingContractRewardType.FactionReputation ||
        rawReward.type === CodingContractRewardType.FactionReputationAll ||
        rawReward.type === CodingContractRewardType.CompanyReputation ||
        rawReward.type === CodingContractRewardType.Money)
    ) {
      contract.reward = { type: rawReward.type };
    } else {
      contract.reward = null;
    }

    const rawRewardScaling = Object.hasOwn(raw, "rewardScaling") ? raw.rewardScaling : undefined;
    contract.rewardScaling =
      typeof rawRewardScaling === "number" && Number.isFinite(rawRewardScaling) && rawRewardScaling > 0
        ? rawRewardScaling
        : 1;

    const rawTries = Object.hasOwn(raw, "tries") ? raw.tries : undefined;
    const flooredTries =
      typeof rawTries === "number" && Number.isFinite(rawTries) && rawTries >= 0 ? Math.floor(rawTries) : 0;
    contract.tries = flooredTries === 0 ? 0 : flooredTries;

    return contract;
  }

  static includedKeys = makeSerializable("CodingContract", CodingContract);
}
