import { DarknetState, prestigeDarknetState } from "../models/DarknetStateStore";
import { assertObject } from "../../utils/TypeAssertion";
import { Reviver } from "../../utils/GenericReviver";

export type DarknetSaveFormat = {
  storedCycles: number;
  hasUsedHeartbleed: boolean;
};

export function getDarkNetSave(): DarknetSaveFormat {
  const storedCycles =
    Number.isFinite(DarknetState.storedCycles) && DarknetState.storedCycles > 0
      ? Math.floor(DarknetState.storedCycles)
      : 0;
  return {
    storedCycles,
    hasUsedHeartbleed: DarknetState.hasUsedHeartbleed,
  };
}

export function loadDarkNet(saveString: unknown): void {
  prestigeDarknetState(true);
  if (saveString == null || typeof saveString !== "string" || saveString === "") {
    return;
  }
  try {
    const parsedData: unknown = JSON.parse(saveString, Reviver);
    assertObject(parsedData);
    const { storedCycles, hasUsedHeartbleed } = parsedData;
    if (typeof storedCycles !== "number" || !Number.isFinite(storedCycles)) {
      throw new Error(`Invalid storedCycles: ${storedCycles}`);
    }
    DarknetState.storedCycles = storedCycles <= 0 ? 0 : storedCycles;
    DarknetState.hasUsedHeartbleed = Boolean(hasUsedHeartbleed);
  } catch (error) {
    console.error(error);
    console.error("Invalid DarkNet data:", saveString);
  }
}
