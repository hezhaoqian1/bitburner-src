import { jest } from "@jest/globals";
import { Player } from "@player";
import { AugmentationName, CodingContractName, FactionName } from "@enums";
import { currentNodeMults } from "../../src/BitNode/BitNodeMultipliers";
import { CodingContract, CodingContractRewardType } from "../../src/CodingContract/Contract";
import { CONSTANTS } from "../../src/Constants";
import { FragmentById } from "../../src/CotMG/Fragment";
import { staneksGift } from "../../src/CotMG/Helper";
import { Factions } from "../../src/Faction/Factions";
import { joinFaction } from "../../src/Faction/FactionHelpers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { fixDoImportIssue, getNS, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

describe("Audit Wave Q7-B — Coding Contracts (Q7-5, Q7-6) & Stanek's Gift (Q7-7)", () => {
  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    setupBasicTestingEnvironment();
    staneksGift.clear();
    staneksGift.storedCycles = 0;
    staneksGift.isBonusCharging = false;
    staneksGift.justCharged = false;
  });

  afterEach(() => {
    staneksGift.clear();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test("Q7-5a: ns.codingcontract.getContract().submit() rejects reuse after successful completion", () => {
    const home = Player.getHomeComputer();
    const contract = new CodingContract(
      "q7b-money.cct",
      CodingContractName.FindLargestPrimeFactor,
      { type: CodingContractRewardType.Money },
      1,
    );
    home.contracts.push(contract);

    const ns = getNS(SpecialServers.Home);
    const handle = ns.codingcontract.getContract(contract.fn, SpecialServers.Home);
    const answer = contract.getAnswer();
    expect(answer).not.toBeNull();
    const answerStr = String(answer);

    const moneyBefore = Player.money;
    const firstReward = handle.submit(answerStr);
    expect(firstReward).not.toBe("");
    const moneyAfterFirst = Player.money;
    expect(moneyAfterFirst).toBeGreaterThan(moneyBefore);
    expect(home.getContract(contract.fn)).toBeNull();
    expect(handle.numTriesRemaining()).toBe(0);

    // Second submit on the same handle must throw and must NOT grant extra money
    expect(() => handle.submit(answerStr)).toThrow(/Cannot find contract/);
    expect(Player.money).toBe(moneyAfterFirst);
    expect(handle.numTriesRemaining()).toBe(0);
  });

  test("Q7-5b: ns.codingcontract.getContract().submit() rejects submission after contract self-destructs or is replaced", () => {
    const home = Player.getHomeComputer();
    const contract = new CodingContract(
      "q7b-destruct.cct",
      CodingContractName.FindLargestPrimeFactor,
      { type: CodingContractRewardType.Money },
      1,
    );
    home.contracts.push(contract);

    const ns = getNS(SpecialServers.Home);
    const handle = ns.codingcontract.getContract(contract.fn, SpecialServers.Home);
    const maxTries = contract.getMaxNumTries();
    const answer = contract.getAnswer();
    const answerStr = String(answer);
    const wrongAnswerStr = String(typeof answer === "number" ? answer + 1 : 0);

    for (let i = 0; i < maxTries; i++) {
      expect(handle.submit(wrongAnswerStr)).toBe("");
    }
    expect(home.getContract(contract.fn)).toBeNull();
    expect(handle.numTriesRemaining()).toBe(0);

    const moneyBefore = Player.money;
    // Submitting the right answer after self-destruct must throw and pay $0
    expect(() => handle.submit(answerStr)).toThrow(/Cannot find contract/);
    expect(Player.money).toBe(moneyBefore);
    expect(handle.numTriesRemaining()).toBe(0);

    // Even if a new contract with the same filename is created later, the stale handle must still be rejected
    const replacement = new CodingContract(
      "q7b-destruct.cct",
      CodingContractName.FindLargestPrimeFactor,
      { type: CodingContractRewardType.Money },
      1,
    );
    home.contracts.push(replacement);
    expect(() => handle.submit(String(replacement.getAnswer()))).toThrow(/Cannot find contract/);
    expect(home.getContract(replacement.fn)).toBe(replacement);
    expect(Player.money).toBe(moneyBefore);
  });

  test("Q7-6: gainCodingContractReward does not double- or triple-divide rewardScaling on fallback paths", () => {
    Player.factions = [];
    Player.jobs = {};

    const difficulty = 5;
    const rewardScaling = 1;
    const expectedMoney =
      CONSTANTS.CodingContractBaseMoneyGain * difficulty * currentNodeMults.CodingContractMoney * (rewardScaling / 3);

    // 1. Direct Money baseline
    Player.money = 0;
    Player.gainCodingContractReward({ type: CodingContractRewardType.Money }, difficulty, rewardScaling);
    expect(Player.money).toBeCloseTo(expectedMoney, 6);

    // 2. FactionReputation -> Money fallback (1 hop) must yield exact expectedMoney (not 1/3 of it)
    Player.money = 0;
    Player.gainCodingContractReward({ type: CodingContractRewardType.FactionReputation }, difficulty, rewardScaling);
    expect(Player.money).toBeCloseTo(expectedMoney, 6);

    // 3. FactionReputationAll -> Money fallback (1 hop) must yield exact expectedMoney
    Player.money = 0;
    Player.gainCodingContractReward({ type: CodingContractRewardType.FactionReputationAll }, difficulty, rewardScaling);
    expect(Player.money).toBeCloseTo(expectedMoney, 6);

    // 4. CompanyReputation -> FactionReputation/All -> Money fallback (2 hops) must yield exact expectedMoney (not 1/9 of it)
    Player.money = 0;
    Player.gainCodingContractReward({ type: CodingContractRewardType.CompanyReputation }, difficulty, rewardScaling);
    expect(Player.money).toBeCloseTo(expectedMoney, 6);

    // 5. CompanyReputation -> FactionReputation fallback (1 hop) when player has a hacking-work faction
    const cyberSec = Factions[FactionName.CyberSec];
    joinFaction(cyberSec);
    const repBefore = cyberSec.playerReputation;
    const expectedRep = CONSTANTS.CodingContractBaseFactionRepGain * difficulty * (rewardScaling / 3);

    jest.spyOn(Math, "random").mockReturnValue(0.1);
    Player.gainCodingContractReward({ type: CodingContractRewardType.CompanyReputation }, difficulty, rewardScaling);
    expect(cyberSec.playerReputation - repBefore).toBeCloseTo(expectedRep, 6);
  });

  test("Q7-7a: StaneksGift and ns.stanek reject fractional coordinates without collision bypass or TypeError", () => {
    Player.augmentations.push({ name: AugmentationName.StaneksGift1, level: 1 });
    const frag0 = FragmentById(0);
    const frag1 = FragmentById(1);
    expect(frag0).not.toBeNull();
    expect(frag1).not.toBeNull();
    if (!frag0 || !frag1) throw new Error("Expected Stanek fragments 0 and 1");

    // Place a valid fragment at (0, 0)
    expect(staneksGift.place(0, 0, 0, frag0)).toBe(true);

    // Non-integer coordinates must be cleanly rejected (never bypass collide or throw TypeError)
    expect(() => staneksGift.canPlace(0.5, 0, 0, frag1)).not.toThrow();
    expect(staneksGift.canPlace(0.5, 0, 0, frag1)).toBe(false);
    expect(staneksGift.place(0.5, 0, 0, frag1)).toBe(false);

    expect(() => staneksGift.canPlace(0, 0.5, 0, frag1)).not.toThrow();
    expect(staneksGift.canPlace(0, 0.5, 0, frag1)).toBe(false);
    expect(staneksGift.place(0, 0.5, 0, frag1)).toBe(false);

    // Netscript API must reject fractional coordinates cleanly
    const ns = getNS(SpecialServers.Home);
    expect(() => ns.stanek.canPlaceFragment(0.5, 0, 0, 1)).toThrow();
    expect(() => ns.stanek.placeFragment(0.5, 0, 0, 1)).toThrow();
    expect(() => ns.stanek.placeFragment(0, 0.5, 0, 1)).toThrow();
    expect(staneksGift.fragments).toHaveLength(1);
  });

  test("Q7-7b: ns.stanek.chargeFragment does not charge or grant CotMG rep if fragment is removed before delay completes", async () => {
    jest.useFakeTimers();
    Player.augmentations.push({ name: AugmentationName.StaneksGift1, level: 1 });
    const cotmg = Factions[FactionName.ChurchOfTheMachineGod];
    joinFaction(cotmg);
    const frag0 = FragmentById(0);
    if (!frag0) throw new Error("Expected Stanek fragment 0");
    expect(staneksGift.place(0, 0, 0, frag0)).toBe(true);

    const ns = getNS(SpecialServers.Home);
    const repBefore = cotmg.playerReputation;

    const chargePromise = ns.stanek.chargeFragment(0, 0);
    // Remove fragment mid-charge (e.g. via UI or another script)
    expect(staneksGift.delete(0, 0)).toBe(true);

    jest.advanceTimersByTime(1500);
    await chargePromise;

    expect(cotmg.playerReputation).toBe(repBefore);
    expect(staneksGift.justCharged).toBe(false);
    expect(staneksGift.isBonusCharging).toBe(false);
  });
});
