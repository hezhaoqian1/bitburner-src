import { Player } from "@player";
import { sellShares } from "../../src/Corporation/Actions";
import { Corporation, resetCorporationPromise } from "../../src/Corporation/Corporation";
import * as corpConstants from "../../src/Corporation/data/Constants";
import { issueNewSharesFailureReason, sellSharesFailureReason } from "../../src/Corporation/helpers";
import { Replacer, Reviver } from "../../src/utils/GenericReviver";

function createPublicCorporation(): Corporation {
  const corp = new Corporation({ name: "Q21D Test Corp" });
  corp.public = true;
  corp.sharePrice = 100;
  corp.totalShares = corpConstants.initialShares;
  corp.numShares = corpConstants.initialShares;
  corp.issuedShares = 0;
  return corp;
}

describe("Wave Q21-D: Corporation negative shareSaleCooldown lockout and process() cooldown clamping", () => {
  let savedMoney: number;
  let savedSourceACorp: number;
  let savedSourceATotal: number;
  let savedSourceBCorp: number;
  let savedSourceBTotal: number;

  beforeEach(() => {
    savedMoney = Player.money;
    savedSourceACorp = Player.moneySourceA.corporation;
    savedSourceATotal = Player.moneySourceA.total;
    savedSourceBCorp = Player.moneySourceB.corporation;
    savedSourceBTotal = Player.moneySourceB.total;
  });

  afterEach(() => {
    Player.money = savedMoney;
    Player.moneySourceA.corporation = savedSourceACorp;
    Player.moneySourceA.total = savedSourceATotal;
    Player.moneySourceB.corporation = savedSourceBCorp;
    Player.moneySourceB.total = savedSourceBTotal;
    resetCorporationPromise();
    jest.restoreAllMocks();
  });

  test("Q21-D1a: negative shareSaleCooldown does not lock out share sales while positive blocks", () => {
    const corp = createPublicCorporation();
    Player.money = 1000;

    // Legacy negative cooldown values (e.g. from pre-fix tick-down or loaded saves) must not block share sales
    corp.shareSaleCooldown = -5;
    expect(sellSharesFailureReason(corp, 1000)).toBe("");

    corp.shareSaleCooldown = -25;
    expect(sellSharesFailureReason(corp, 1000)).toBe("");

    corp.shareSaleCooldown = 0;
    expect(sellSharesFailureReason(corp, 1000)).toBe("");

    // End-to-end sellShares succeeds when shareSaleCooldown is negative and resets cooldown to sellSharesCooldown
    corp.shareSaleCooldown = -5;
    const profit = sellShares(corp, 1000);
    expect(profit).toBe(100_000);
    expect(corp.numShares).toBe(corpConstants.initialShares - 1000);
    expect(corp.issuedShares).toBe(1000);
    expect(corp.shareSaleCooldown).toBe(corpConstants.sellSharesCooldown);
    expect(Player.money).toBe(101_000);

    // Positive cooldown still blocks share sales
    corp.shareSaleCooldown = 50;
    expect(sellSharesFailureReason(corp, 1000)).toBe("Cannot sell shares for another 10 second(s).");
    expect(() => sellShares(corp, 1000)).toThrow("Cannot sell shares for another 10 second(s).");

    // Parity check with issueNewSharesFailureReason
    corp.issueNewSharesCooldown = -10;
    expect(issueNewSharesFailureReason(corp, 10e6)).toBe("");
    corp.issueNewSharesCooldown = 50;
    expect(issueNewSharesFailureReason(corp, 10e6)).toBe("Cannot issue new shares for another 10 second(s).");
  });

  test("Q21-D1b: Corporation.process() clamps cooldowns at 0 while preserving reviver roundtrip", () => {
    const corp = createPublicCorporation();
    const step = corpConstants.gameCyclesPerCorpStateCycle;
    expect(step).toBeGreaterThan(5);

    // Small positive cooldowns (< gameCyclesPerCorpStateCycle) must clamp at 0 instead of going negative
    corp.shareSaleCooldown = 5;
    corp.issueNewSharesCooldown = 3;
    corp.storeCycles(step);
    corp.process();

    expect(corp.shareSaleCooldown).toBe(0);
    expect(corp.issueNewSharesCooldown).toBe(0);
    expect(sellSharesFailureReason(corp, 1000)).toBe("");
    expect(issueNewSharesFailureReason(corp, 10e6)).toBe("");

    // Legacy negative cooldowns still roundtrip byte-for-byte through Corporation.jsonReviver
    corp.shareSaleCooldown = -25;
    corp.issueNewSharesCooldown = -10;
    const firstJson = JSON.stringify(corp, Replacer);
    const revived = JSON.parse(firstJson, Reviver) as Corporation;
    expect(revived).toBeInstanceOf(Corporation);
    expect(revived.shareSaleCooldown).toBe(-25);
    expect(revived.issueNewSharesCooldown).toBe(-10);
    expect(JSON.stringify(revived, Replacer)).toBe(firstJson);

    // Immediately after loading a legacy save with negative cooldowns, selling shares is allowed
    expect(sellSharesFailureReason(revived, 1000)).toBe("");
    expect(issueNewSharesFailureReason(revived, 10e6)).toBe("");

    // On the next process() tick, pre-existing negative cooldowns self-heal to 0
    revived.storeCycles(step);
    revived.process();
    expect(revived.shareSaleCooldown).toBe(0);
    expect(revived.issueNewSharesCooldown).toBe(0);

    // Cooldowns larger than one state cycle still decrement by exactly gameCyclesPerCorpStateCycle
    revived.shareSaleCooldown = step + 15;
    revived.issueNewSharesCooldown = step + 25;
    revived.storeCycles(step);
    revived.process();
    expect(revived.shareSaleCooldown).toBe(15);
    expect(revived.issueNewSharesCooldown).toBe(25);

    // Non-finite cooldown values (+Infinity, -Infinity, NaN) self-heal to 0 on process()
    for (const badCooldown of [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NaN]) {
      revived.shareSaleCooldown = badCooldown;
      revived.issueNewSharesCooldown = badCooldown;
      revived.storeCycles(step);
      revived.process();
      expect(revived.shareSaleCooldown).toBe(0);
      expect(revived.issueNewSharesCooldown).toBe(0);
    }
  });
});
