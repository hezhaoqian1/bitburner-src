import { AugmentationName, CompletedProgramName, FactionName } from "@enums";
import { Player } from "@player";
import { PlayerOwnedAugmentation } from "../../src/Augmentation/PlayerOwnedAugmentation";
import { BitNodeMultipliers, replaceCurrentNodeMults } from "../../src/BitNode/BitNodeMultipliers";
import { Factions } from "../../src/Faction/Factions";
import { helpers } from "../../src/Netscript/NetscriptHelpers";
import { debugType, userFriendlyString } from "../../src/Netscript/TypeAssertion";
import { Programs } from "../../src/Programs/Programs";
import { Terminal } from "../../src/Terminal";
import {
  fixDoImportIssue,
  getWorkerScriptAndNS,
  initGameEnvironment,
  setupBasicTestingEnvironment,
} from "../jest/Utilities";

fixDoImportIssue();

function makeInstalledAugs(count: number): PlayerOwnedAugmentation[] {
  const augs: PlayerOwnedAugmentation[] = [];
  for (let i = 0; i < count; i++) {
    augs.push(new PlayerOwnedAugmentation(AugmentationName.BitWire));
  }
  return augs;
}

describe("Audit Wave Q18-E — Netscript BigInt/Circular Stringification (Q18-13) & fl1ght.exe Daedalus Parity (Q18-14)", () => {
  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    setupBasicTestingEnvironment();
    replaceCurrentNodeMults(new BitNodeMultipliers());
  });

  afterEach(() => {
    replaceCurrentNodeMults(new BitNodeMultipliers());
    Player.augmentations = [];
    jest.restoreAllMocks();
  });

  describe("Q18-13a: TypeAssertion.userFriendlyString & debugType BigInt/Circular/Throwing Resilience", () => {
    test("formats top-level BigInt, boxed BigInt, nested BigInt, circular objects/arrays, and throwing getters without TypeError", () => {
      // Top-level BigInt and boxed BigInt
      expect(() => userFriendlyString(42n)).not.toThrow();
      expect(userFriendlyString(42n)).toContain("42");
      expect(() => userFriendlyString(Object(42n))).not.toThrow();
      expect(userFriendlyString(Object(42n))).toContain("42");
      expect(userFriendlyString(12345678901234567890n).length).toBeLessThanOrEqual(15);

      // Nested BigInt in object and array
      expect(() => userFriendlyString({ id: 99n })).not.toThrow();
      expect(userFriendlyString({ id: 99n })).toContain("99");
      expect(() => userFriendlyString([1n, 2n])).not.toThrow();
      expect(userFriendlyString([1n, 2n])).toContain("1");

      // Circular object & circular array
      const circObj: Record<string, unknown> = { a: 1 };
      circObj.self = circObj;
      expect(() => userFriendlyString(circObj)).not.toThrow();
      expect(userFriendlyString(circObj).length).toBeLessThanOrEqual(15);

      const circArr: unknown[] = [1];
      circArr.push(circArr);
      expect(() => userFriendlyString(circArr)).not.toThrow();
      expect(userFriendlyString(circArr).length).toBeLessThanOrEqual(15);

      // Circular null-prototype object & throwing toJSON / toString trap
      const circNullProto = Object.create(null) as Record<string, unknown>;
      circNullProto.self = circNullProto;
      expect(() => userFriendlyString(circNullProto)).not.toThrow();

      const throwingObj = {
        toJSON(): never {
          throw new Error("boom toJSON");
        },
        toString(): never {
          throw new Error("boom toString");
        },
      };
      expect(() => userFriendlyString(throwingObj)).not.toThrow();

      // debugType on BigInt & circular object produces readable diagnostic without throwing
      expect(debugType(42n)).toContain("bigint");
      expect(debugType(42n)).toContain("42");
      expect(debugType(circObj)).toContain("object");
    });

    test("preserves 100% existing stringification parity for primitives, normal objects, shared non-circular refs, functions, and symbols", () => {
      expect(userFriendlyString(42)).toBe("42");
      expect(userFriendlyString("")).toBe("'' (empty string)");
      expect(userFriendlyString("hello")).toBe("'hello'");
      expect(userFriendlyString("a very long string here")).toBe("'a very long ...'");
      expect(userFriendlyString(true)).toBe("true");
      expect(userFriendlyString(null)).toBe("null");
      expect(userFriendlyString(undefined)).toBe("undefined");
      expect(userFriendlyString(() => {})).toBe("(function)");
      expect(userFriendlyString(Symbol("x"))).toBe("Symbol(x)");
      expect(userFriendlyString({ a: 1 })).toBe('{"a":1}');
      expect(userFriendlyString([1, 2, 3])).toBe("[1,2,3]");

      // Shared non-circular DAG reference must NOT be mislabeled as [Circular]
      const shared = { x: 1 };
      const dag = { a: shared, b: shared };
      expect(userFriendlyString(dag)).toBe('{"a":{"x":1}...');
    });

    test("Netscript argument validation throws clean TYPE ERROR string (never uncaught TypeError) for BigInt and circular arguments", () => {
      const { ns } = getWorkerScriptAndNS();
      const circObj: Record<string, unknown> = {};
      circObj.self = circObj;

      for (const badArg of [42n, { n: 7n }, circObj]) {
        let caught: unknown = null;
        try {
          ns.getServer(badArg as unknown as string);
        } catch (err) {
          caught = err;
        }
        expect(typeof caught).toBe("string");
        expect(String(caught)).toContain("TYPE ERROR");

        let caughtNum: unknown = null;
        try {
          ns.hackAnalyzeSecurity(badArg as unknown as number);
        } catch (err) {
          caughtNum = err;
        }
        expect(typeof caughtNum).toBe("string");
        expect(String(caughtNum)).toContain("TYPE ERROR");
      }
    });
  });

  describe("Q18-13b: NetscriptHelpers.argsToString, ns.print, and ns.tprint BigInt/Circular Resilience", () => {
    test("argsToString handles nested BigInt, boxed BigInt, circular objects/arrays, Symbol/null-proto Maps & Sets, and throwing getters", () => {
      // Nested BigInt in objects and arrays + boxed BigInt
      expect(() => helpers.argsToString([{ id: 123n }])).not.toThrow();
      expect(helpers.argsToString([{ id: 123n }])).toContain("123");
      expect(() => helpers.argsToString([[1n, 2n]])).not.toThrow();
      expect(helpers.argsToString([[1n, 2n]])).toContain("1");
      expect(() => helpers.argsToString([Object(99n)])).not.toThrow();
      expect(helpers.argsToString([Object(99n)])).toContain("99");

      // Circular objects (self-cycle and mutual cycle) and circular arrays
      const selfObj: Record<string, unknown> = { name: "loop" };
      selfObj.self = selfObj;
      expect(() => helpers.argsToString([selfObj])).not.toThrow();
      expect(helpers.argsToString([selfObj])).toContain("loop");
      expect(helpers.argsToString([selfObj])).toContain("[Circular]");

      const nodeA: Record<string, unknown> = { id: "A" };
      const nodeB: Record<string, unknown> = { id: "B", a: nodeA };
      nodeA.b = nodeB;
      expect(() => helpers.argsToString([nodeA])).not.toThrow();
      expect(helpers.argsToString([nodeA])).toContain("[Circular]");

      const circArr: unknown[] = ["head"];
      circArr.push(circArr);
      expect(() => helpers.argsToString([circArr])).not.toThrow();
      expect(helpers.argsToString([circArr])).toContain("head");
      expect(helpers.argsToString([circArr])).toContain("[Circular]");

      // Set with Symbol / null-prototype object and Map with null-prototype object
      const nullProto = Object.create(null) as Record<string, unknown>;
      expect(() => helpers.argsToString([new Set<unknown>([Symbol("sym"), nullProto])])).not.toThrow();
      expect(helpers.argsToString([new Set<unknown>([Symbol("sym")])])).toContain("Symbol(sym)");
      expect(() => helpers.argsToString([new Map<unknown, unknown>([[nullProto, 1]])])).not.toThrow();

      // Object with throwing getter / toJSON / toString
      const trap = {
        get bad(): never {
          throw new Error("getter boom");
        },
        toString(): never {
          throw new Error("toString boom");
        },
      };
      expect(() => helpers.argsToString([trap])).not.toThrow();
    });

    test("argsToString preserves exact formatting parity for primitives, normal objects, shared DAG refs, Maps, Sets, Errors, and Promises", () => {
      expect(helpers.argsToString([null, " ", undefined, " ", 42, " ", true, " ", 7n])).toBe(
        "null undefined 42 true 7",
      );
      expect(helpers.argsToString([{ a: 1, b: [2, 3] }])).toBe('{"a":1,"b":[2,3]}');
      expect(helpers.argsToString([new Map<unknown, unknown>([["k", 1]])])).toBe("< Map: k => 1 >");
      expect(helpers.argsToString([new Set<unknown>(["a", "b"])])).toBe("< Set: a; b >");
      expect(helpers.argsToString([new Error("oops")])).toBe('"Error: oops"');
      expect(helpers.argsToString([Promise.resolve(1)])).toBe('"[object Promise]"');
      expect(helpers.argsToString([Symbol("tag")])).toBe("Symbol(tag)");

      // Shared non-circular object must serialize in full at both keys (NOT [Circular])
      const shared = { x: 1 };
      expect(helpers.argsToString([{ first: shared, second: shared }])).toBe('{"first":{"x":1},"second":{"x":1}}');
    });

    test("ns.print and ns.tprint log BigInt-bearing and circular objects cleanly without throwing", () => {
      const terminalSpy = jest.spyOn(Terminal, "print").mockImplementation(() => {});
      const { ws, ns } = getWorkerScriptAndNS();

      const circ: Record<string, unknown> = { big: 9007199254740993n };
      circ.self = circ;

      expect(() => ns.print("value=", circ)).not.toThrow();
      expect(() => ns.tprint("value=", circ)).not.toThrow();

      expect(ws.scriptRef.logs.some((entry) => String(entry).includes("9007199254740993"))).toBe(true);
      expect(ws.scriptRef.logs.some((entry) => String(entry).includes("[Circular]"))).toBe(true);
      expect(terminalSpy).toHaveBeenCalled();
      const printedText = terminalSpy.mock.calls.map((c) => String(c[0])).join("\n");
      expect(printedText).toContain("9007199254740993");
      expect(printedText).toContain("[Circular]");
    });
  });

  describe("Q18-14: fl1ght.exe Daedalus Invite Requirement Parity", () => {
    function runFlightAndCapture(): string[] {
      const lines: string[] = [];
      const spy = jest.spyOn(Terminal, "print").mockImplementation((msg: unknown) => {
        lines.push(String(msg));
      });
      try {
        Programs[CompletedProgramName.flight].run([], Player.getHomeComputer());
      } finally {
        spy.mockRestore();
      }
      return lines;
    }

    test("passes and contacts player when combat skills >= 1500 satisfy Daedalus even with hacking < 2500", () => {
      Player.augmentations = makeInstalledAugs(30);
      Player.money = 100e9;
      Player.skills.hacking = 100;
      Player.skills.strength = 1500;
      Player.skills.defense = 1500;
      Player.skills.dexterity = 1500;
      Player.skills.agility = 1500;

      // Ground truth from FactionInfo.tsx
      expect(Factions[FactionName.Daedalus].getInfo().inviteReqs.isSatisfied(Player)).toBe(true);

      const lines = runFlightAndCapture();
      expect(lines).toContain("We will contact you.");
      expect(lines).toContain(`-- ${FactionName.Daedalus} --`);
    });

    test("passes when hacking >= 2500 satisfies Daedalus with low combat skills, and respects BitNode-scaled DaedalusAugsRequirement", () => {
      replaceCurrentNodeMults(new BitNodeMultipliers({ DaedalusAugsRequirement: 40 }));
      Player.augmentations = makeInstalledAugs(35);
      Player.money = 100e9;
      Player.skills.hacking = 2500;
      Player.skills.strength = 1;
      Player.skills.defense = 1;
      Player.skills.dexterity = 1;
      Player.skills.agility = 1;

      expect(Factions[FactionName.Daedalus].getInfo().inviteReqs.isSatisfied(Player)).toBe(false);
      const shortAugLines = runFlightAndCapture();
      expect(shortAugLines.join("\n")).toContain("[ ] Augmentations: 35 / 40");
      expect(shortAugLines.join("\n")).toContain("[x] Hacking skill: 2500 / 2500");

      Player.augmentations = makeInstalledAugs(40);
      expect(Factions[FactionName.Daedalus].getInfo().inviteReqs.isSatisfied(Player)).toBe(true);
      const passLines = runFlightAndCapture();
      expect(passLines).toContain("We will contact you.");
      expect(passLines).toContain(`-- ${FactionName.Daedalus} --`);
    });

    test("displays combat-skill alternative when skills are unmet (including 3/4 combat >= 1500) and checks off combat skills when met but money/augs unmet", () => {
      // Only 3 of 4 combat stats >= 1500 (agility = 1499) -> NOT fulfilled, must show combat alternative
      Player.augmentations = makeInstalledAugs(30);
      Player.money = 100e9;
      Player.skills.hacking = 500;
      Player.skills.strength = 1500;
      Player.skills.defense = 1500;
      Player.skills.dexterity = 1500;
      Player.skills.agility = 1499;

      expect(Factions[FactionName.Daedalus].getInfo().inviteReqs.isSatisfied(Player)).toBe(false);
      const partialCombatOutput = runFlightAndCapture().join("\n");
      expect(partialCombatOutput).not.toContain("We will contact you.");
      expect(partialCombatOutput).toContain("[ ] Hacking skill: 500 / 2500");
      expect(partialCombatOutput).toMatch(/combat/i);
      expect(partialCombatOutput).toContain("1500");
      expect(partialCombatOutput).toContain("1499");

      // All 4 combat stats >= 1500, but money < $100b -> skill check shows [x] (satisfied via combat!)
      Player.money = 50e9;
      Player.skills.agility = 1500;
      expect(Factions[FactionName.Daedalus].getInfo().inviteReqs.isSatisfied(Player)).toBe(false);
      const combatMetNoMoneyOutput = runFlightAndCapture().join("\n");
      expect(combatMetNoMoneyOutput).not.toContain("We will contact you.");
      expect(combatMetNoMoneyOutput).toContain("[ ] Money:");
      expect(combatMetNoMoneyOutput).toMatch(/\[x\].*combat/i);
      expect(combatMetNoMoneyOutput).not.toContain("[ ] Hacking skill:");
    });
  });
});
