import { FactionName } from "@enums";
import { Player } from "@player";
import { GangTaskNameEnum } from "../../src/Gang/Enums";
import { GangMember } from "../../src/Gang/GangMember";
import { Reviver } from "../../src/utils/GenericReviver";
import {
  fixDoImportIssue,
  getNS,
  getWorkerScriptAndNS,
  initGameEnvironment,
  setupBasicTestingEnvironment,
} from "../jest/Utilities";

fixDoImportIssue();

describe("Wave Q10-A: Gang setMemberTask, getRecruitsAvailable, Respect Infinity-Infinity NaN, GangMember Reviver & getInstallResult", () => {
  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    setupBasicTestingEnvironment();
    Player.sourceFiles.set(2, 3);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test("Q10-1: ns.gang.setMemberTask returns false for mismatched gang-type tasks and logs success for valid 'Unassigned'", () => {
    Player.startGang(FactionName.NiteSec, true); // Hacking gang
    const { ws, ns } = getWorkerScriptAndNS();
    expect(ns.gang.recruitMember("m1")).toBe(true);

    // Mismatched combat task ("Mug People") in a hacking gang must return false and unassign member
    ws.scriptRef.logs.length = 0;
    expect(ns.gang.setMemberTask("m1", GangTaskNameEnum.MugPeople)).toBe(false);
    expect(ns.gang.getMemberInformation("m1").task).toBe(GangTaskNameEnum.Unassigned);
    expect(ws.scriptRef.logs.some((l) => String(l).includes("Failed to assign"))).toBe(true);

    // Valid hacking task returns true
    expect(ns.gang.setMemberTask("m1", GangTaskNameEnum.Ransomware)).toBe(true);
    expect(ns.gang.getMemberInformation("m1").task).toBe(GangTaskNameEnum.Ransomware);

    // Valid "Unassigned" (returned by ns.gang.getTaskNames()) must return true WITHOUT logging an error
    ws.scriptRef.logs.length = 0;
    expect(ns.gang.getTaskNames()).toContain(GangTaskNameEnum.Unassigned);
    expect(ns.gang.setMemberTask("m1", GangTaskNameEnum.Unassigned)).toBe(true);
    expect(ns.gang.getMemberInformation("m1").task).toBe(GangTaskNameEnum.Unassigned);
    expect(ws.scriptRef.logs.some((l) => String(l).includes("Failed to assign"))).toBe(false);
  });

  test("Q10-2: Gang.getRecruitsAvailable never returns negative numbers and matches canRecruitMember at exact powers of 5", () => {
    Player.startGang(FactionName.SlumSnakes, false);
    const gang = Player.gang;
    if (!gang) throw new Error("Expected gang to be initialized");

    // 1. Exact power-of-5 thresholds: 5^3 = 125 (6th member), 5^6 = 15625 (9th member), 5^9 = 1953125 (12th member)
    gang.respect = 1e9;
    for (let i = 0; i < 5; i++) {
      expect(gang.recruitMember(`m${i}`)).toBe("Success");
    }
    gang.respect = 125; // exact 5^3 threshold for 6th member
    expect(gang.respectForNextRecruit()).toBe(125);
    expect(gang.canRecruitMember()).toBe("Success");
    expect(gang.getRecruitsAvailable()).toBe(1);

    // 2. After recruiting 6th member and dropping respect back to 1, recruits available must be 0 (not -3)
    expect(gang.recruitMember("m5")).toBe("Success");
    gang.respect = 1;
    expect(gang.getRecruitsAvailable()).toBe(0);

    // 3. Exact 5^6 = 15625 for 9th member (currently 6 members -> 3 recruits: 7th @ 5^4, 8th @ 5^5, 9th @ 5^6)
    gang.respect = 15625;
    expect(gang.getRecruitsAvailable()).toBe(3);

    // 4. Exact 5^9 = 1953125 for 12th member (currently 6 members -> 6 recruits up to max 12)
    gang.respect = 1953125;
    expect(gang.getRecruitsAvailable()).toBe(6);
  });

  test("Q10-3: ascendMember/killMember avoid Infinity-Infinity NaN, GangMember.jsonReviver sanitizes corrupt fields, and getInstallResult works after ascension", () => {
    Player.startGang(FactionName.SlumSnakes, false);
    const gang = Player.gang;
    if (!gang) throw new Error("Expected gang to be initialized");
    gang.notifyMemberDeath = false;

    expect(gang.recruitMember("a1")).toBe("Success");
    expect(gang.recruitMember("a2")).toBe("Success");
    const m1 = gang.members[0];
    const m2 = gang.members[1];

    // 1. Infinity respect - Infinity earnedRespect must not corrupt gang.respect to NaN
    gang.respect = Infinity;
    m1.earnedRespect = Infinity;
    m1.str_exp = 10_000;
    gang.ascendMember(m1);
    expect(Number.isFinite(gang.respect)).toBe(true);
    expect(gang.respect).toBeGreaterThanOrEqual(1);

    gang.respect = Infinity;
    m2.earnedRespect = Infinity;
    gang.killMember(m2);
    expect(Number.isFinite(gang.respect)).toBe(true);
    expect(gang.respect).toBeGreaterThanOrEqual(1);

    // 2. GangMember.jsonReviver sanitizes null/NaN/negative/bogus fields cleanly
    const corruptPayload = JSON.stringify({
      ctor: "GangMember",
      data: {
        name: 123,
        task: "NotARealTask",
        earnedRespect: null,
        hack: null,
        str: -50,
        def: null,
        dex: null,
        agi: null,
        cha: null,
        hack_exp: null,
        str_exp: -10,
        hack_mult: -5,
        str_mult: null,
        hack_asc_points: null,
        upgrades: ["Baseball Bat", "BogusEquip", 42],
        augmentations: ["Bionic Arms", "BogusAug"],
      },
    });
    const revived: unknown = JSON.parse(corruptPayload, Reviver);
    expect(revived).toBeInstanceOf(GangMember);
    if (!(revived instanceof GangMember)) throw new Error("Expected GangMember instance");
    expect(revived.name).toBe("");
    expect(revived.task).toBe(GangTaskNameEnum.Unassigned);
    expect(revived.earnedRespect).toBe(0);
    expect(revived.hack_exp).toBe(0);
    expect(revived.str_exp).toBe(0);
    expect(revived.hack_mult).toBe(1);
    expect(revived.str_mult).toBe(1);
    expect(revived.hack_asc_points).toBe(0);
    expect(revived.hack).toBeGreaterThanOrEqual(1);
    expect(revived.str).toBeGreaterThanOrEqual(1);
    expect(Number.isFinite(revived.calculatePower())).toBe(true);

    // 3. ns.gang.getInstallResult returns the real install penalty even right after ascension (exp = 0, asc_points > 0)
    const ns = getNS();
    m1.hack_exp = 0;
    m1.str_exp = 0;
    m1.def_exp = 0;
    m1.dex_exp = 0;
    m1.agi_exp = 0;
    m1.cha_exp = 0;
    m1.hack_asc_points = 1e6;
    expect(m1.canAscend()).toBe(false);
    const installRes = ns.gang.getInstallResult("a1");
    expect(installRes).toBeDefined();
    expect(installRes?.hack).toBeLessThan(1);
    expect(installRes?.hack).toBeGreaterThan(0);
  });
});
