import { sanitizeExploits } from "./Exploits/Exploit";

import { Reviver } from "./utils/GenericReviver";

import type { PlayerObject } from "./PersonObjects/Player/PlayerObject";

export let Player: PlayerObject;

let playerObjectConstructor: (new () => PlayerObject) | null = null;

export function registerPlayerObjectConstructor(ctor: new () => PlayerObject): void {
  playerObjectConstructor = ctor;
}

export function setPlayer(playerObj: PlayerObject): void {
  Player = playerObj;
}

const DECIMAL_NUMBER_RE = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

export function sanitizePlayerMoney(raw: unknown): number {
  if (typeof raw === "number") {
    return Number.isFinite(raw) ? (raw === 0 ? 0 : raw) : 0;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!DECIMAL_NUMBER_RE.test(trimmed)) {
      return 0;
    }
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? (parsed === 0 ? 0 : parsed) : 0;
  }
  return 0;
}

export function loadPlayer(saveString: string): PlayerObject {
  /**
   * PlayerObject registers its constructor via registerPlayerObjectConstructor() when loaded, allowing us to perform a
   * real `instanceof` check without introducing a cyclic runtime import back to PlayerObject.ts.
   */
  const parsed: unknown = JSON.parse(saveString, Reviver);
  if (playerObjectConstructor === null || !(parsed instanceof playerObjectConstructor)) {
    throw new Error("Invalid player save data: expected a PlayerObject instance.");
  }
  parsed.money = sanitizePlayerMoney(parsed.money);
  parsed.exploits = sanitizeExploits(parsed.exploits);
  return parsed;
}
