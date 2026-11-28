import { assertObject } from "../utils/TypeAssertion";
import { InfiltrationState, InfiltrationStateDefault, MaxValidTimestamp } from "./formulas/game";

export function loadInfiltrations(saveString: unknown): void {
  if (saveString == null || typeof saveString !== "string" || saveString === "") {
    Object.assign(InfiltrationState, InfiltrationStateDefault);
    return;
  }
  try {
    // Doesn't need Reviver because InfiltrationState is serialized as a plain JSON object.
    const parsedData: unknown = JSON.parse(saveString);
    assertObject(parsedData);
    const floors = Object.hasOwn(parsedData, "floors") ? parsedData.floors : undefined;
    const lastChangeTimestamp = Object.hasOwn(parsedData, "lastChangeTimestamp")
      ? parsedData.lastChangeTimestamp
      : undefined;
    if (typeof floors !== "number" || !Number.isFinite(floors) || floors < 0) {
      throw new Error("Invalid parsedData.floors");
    }
    if (
      typeof lastChangeTimestamp !== "number" ||
      !Number.isFinite(lastChangeTimestamp) ||
      lastChangeTimestamp < 0 ||
      lastChangeTimestamp > MaxValidTimestamp
    ) {
      throw new Error("Invalid parsedData.lastChangeTimestamp");
    }
    InfiltrationState.floors = floors === 0 ? 0 : floors;
    InfiltrationState.lastChangeTimestamp = lastChangeTimestamp === 0 ? 0 : lastChangeTimestamp;
  } catch (error) {
    console.error(error);
    console.error("Invalid recent infiltrations:", saveString);
    Object.assign(InfiltrationState, InfiltrationStateDefault);
  }
}
