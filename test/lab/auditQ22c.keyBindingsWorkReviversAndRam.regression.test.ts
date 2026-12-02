import { FactionName, FactionWorkType, GymType, LocationName, UniversityClassType } from "@enums";
import { Player, setPlayer } from "@player";
import { Factions, loadFactions } from "../../src/Faction/Factions";
import { assertAndSanitizeKeyBindings } from "../../src/JsonSchema/JSONSchemaAssertion";
import { JsonSchemaValidator } from "../../src/JsonSchema/JsonSchemaValidator";
import { RamCostConstants } from "../../src/Netscript/RamCostGenerator";
import type { ScriptFilePath } from "../../src/Paths/ScriptFilePath";
import { PlayerObject } from "../../src/PersonObjects/Player/PlayerObject";
import { calculateRamUsage } from "../../src/Script/RamCalculations";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { Reviver } from "../../src/utils/GenericReviver";
import {
  DefaultKeyBindings,
  KeyBindingTypes,
  ScriptEditorAction,
  ScriptEditorActionBindingTypes,
} from "../../src/utils/KeyBindingUtils";
import { ClassWork } from "../../src/Work/ClassWork";
import { FactionWork } from "../../src/Work/FactionWork";
import { WorkType } from "../../src/Work/Work";

function reviveCtor(ctor: string, data: unknown): unknown {
  return JSON.parse(JSON.stringify({ ctor, data }), Reviver);
}

describe("Wave Q22-C: KeyBindings Schema, FactionWork/ClassWork Revivers & RAM Calculation Safety", () => {
  beforeEach(() => {
    setPlayer(new PlayerObject());
    loadFactions("", Player);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    loadFactions("", Player);
  });

  test("Q22-C1: ScriptEditorAction.Run is included in KeyBindingTypes/KeyBindingsSchema and preserved across sanitization", () => {
    expect(ScriptEditorActionBindingTypes).toContain(ScriptEditorAction.Run);
    expect(KeyBindingTypes).toContain(ScriptEditorAction.Run);

    const customRunBinding = {
      control: true,
      alt: true,
      shift: false,
      meta: false,
      key: "R",
    };
    const candidateBindings: Record<string, unknown> = {
      ...structuredClone(DefaultKeyBindings),
      [ScriptEditorAction.Run]: [customRunBinding, null],
      BogusUnknownAction: [customRunBinding, null],
    };

    assertAndSanitizeKeyBindings(candidateBindings);

    expect(candidateBindings[ScriptEditorAction.Run]).toStrictEqual([customRunBinding, null]);
    expect(candidateBindings.BogusUnknownAction).toBeUndefined();

    // Schema must actively validate ScriptEditor-Run entries rather than stripping/ignoring malformed ones
    const malformedRunBindings = {
      [ScriptEditorAction.Run]: [
        {
          control: true,
          alt: false,
          shift: false,
          meta: false,
        },
        null,
      ],
    };
    expect(JsonSchemaValidator.KeyBindingsSchema(malformedRunBindings)).toBe(false);
  });

  test("Q22-C2: FactionWork reviver rejects corrupt/non-work factions, normalizes unoffered work types, and process() stops gang work", async () => {
    // 1. Corrupt/unknown faction names must return null (never coerce to Illuminati)
    for (const badFaction of ["TotallyFakeFaction", "toString", "__proto__", null, 123, ""]) {
      const revived = reviveCtor("FactionWork", {
        type: WorkType.FACTION,
        factionName: badFaction,
        factionWorkType: FactionWorkType.hacking,
        cyclesWorked: 5,
        singularity: true,
      });
      expect(revived).toBeNull();
    }

    // 2. Non-object value.data must return null cleanly without throwing
    for (const nonObj of [null, [], "bad", 42]) {
      expect(reviveCtor("FactionWork", nonObj)).toBeNull();
    }

    // 3. Factions that do not offer work must return null
    for (const nonWorkFaction of [
      FactionName.ChurchOfTheMachineGod,
      FactionName.Bladeburners,
      FactionName.ShadowsOfAnarchy,
    ]) {
      const revived = reviveCtor("FactionWork", {
        type: WorkType.FACTION,
        factionName: nonWorkFaction,
        factionWorkType: FactionWorkType.hacking,
        cyclesWorked: 10,
        singularity: true,
      });
      expect(revived).toBeNull();
    }

    // 4. Unoffered or invalid factionWorkType falls back to the faction's first offered type (hacking -> field -> security)
    const slumSnakesWork = reviveCtor("FactionWork", {
      type: "BOGUS",
      factionName: "slum-snakes",
      factionWorkType: FactionWorkType.hacking, // Slum Snakes offers field & security, not hacking
      cyclesWorked: Number.NaN,
      singularity: "invalid",
    });
    expect(slumSnakesWork).toBeInstanceOf(FactionWork);
    if (!(slumSnakesWork instanceof FactionWork)) {
      throw new Error("Expected FactionWork instance for Slum Snakes");
    }
    expect(slumSnakesWork.type).toBe(WorkType.FACTION);
    expect(slumSnakesWork.factionName).toBe(FactionName.SlumSnakes);
    expect(slumSnakesWork.factionWorkType).toBe(FactionWorkType.field);
    expect(slumSnakesWork.cyclesWorked).toBe(0);
    expect(slumSnakesWork.singularity).toBe(true);

    const cyberSecWork = reviveCtor("FactionWork", {
      type: WorkType.FACTION,
      factionName: FactionName.CyberSec,
      factionWorkType: FactionWorkType.security, // CyberSec offers hacking only
      cyclesWorked: 3,
      singularity: false,
    });
    expect(cyberSecWork).toBeInstanceOf(FactionWork);
    if (!(cyberSecWork instanceof FactionWork)) {
      throw new Error("Expected FactionWork instance for CyberSec");
    }
    expect(cyberSecWork.factionWorkType).toBe(FactionWorkType.hacking);

    // 5. FactionWork.process() stops cleanly without dialog or rep gain if faction is the player's gang
    const dialogSpy = jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    Player.startGang(FactionName.SlumSnakes, false);
    Factions[FactionName.SlumSnakes].playerReputation = 100;
    const gangWork = new FactionWork({
      faction: FactionName.SlumSnakes,
      factionWorkType: FactionWorkType.field,
      singularity: false,
    });
    const completionPromise = gangWork.nextCompletion;
    Player.currentWork = gangWork;

    Player.processWork(10);

    await expect(completionPromise).resolves.toBeUndefined();
    expect(Player.currentWork).toBeNull();
    expect(Factions[FactionName.SlumSnakes].playerReputation).toBe(100);
    expect(gangWork.cyclesWorked).toBe(0);
    expect(dialogSpy).not.toHaveBeenCalled();
  });

  test("Q22-C3: ClassWork.jsonReviver rejects non-gym/non-university locations and falls back to valid training venues", () => {
    // 1. Gym class with University or non-training location falls back to Powerhouse Gym (exp > 0)
    for (const wrongGymLoc of [
      LocationName.Sector12RothmanUniversity,
      LocationName.AevumCasino,
      LocationName.Hospital,
    ]) {
      const revived = reviveCtor("ClassWork", {
        type: WorkType.CLASS,
        classType: GymType.strength,
        location: wrongGymLoc,
        cyclesWorked: 5,
        singularity: true,
      });
      expect(revived).toBeInstanceOf(ClassWork);
      if (!(revived instanceof ClassWork)) {
        throw new Error("Expected ClassWork instance for gym fallback");
      }
      expect(revived.classType).toBe(GymType.strength);
      expect(revived.location).toBe(LocationName.Sector12PowerhouseGym);
      expect(revived.calculateRates().strExp).toBeGreaterThan(0);
    }

    // 2. University class with Gym or non-training location falls back to Rothman University (exp > 0)
    for (const wrongUniLoc of [LocationName.Sector12PowerhouseGym, LocationName.AevumCasino, LocationName.Hospital]) {
      const revived = reviveCtor("ClassWork", {
        type: WorkType.CLASS,
        classType: UniversityClassType.algorithms,
        location: wrongUniLoc,
        cyclesWorked: 5,
        singularity: true,
      });
      expect(revived).toBeInstanceOf(ClassWork);
      if (!(revived instanceof ClassWork)) {
        throw new Error("Expected ClassWork instance for university fallback");
      }
      expect(revived.classType).toBe(UniversityClassType.algorithms);
      expect(revived.location).toBe(LocationName.Sector12RothmanUniversity);
      expect(revived.calculateRates().hackExp).toBeGreaterThan(0);
    }

    // 3. Valid Gym and University locations (including fuzzy casing) are preserved
    const validGym = reviveCtor("ClassWork", {
      classType: GymType.agility,
      location: "millenium fitness gym",
    });
    expect(validGym).toBeInstanceOf(ClassWork);
    if (validGym instanceof ClassWork) {
      expect(validGym.location).toBe(LocationName.VolhavenMilleniumFitnessGym);
    }

    const validUni = reviveCtor("ClassWork", {
      classType: UniversityClassType.leadership,
      location: "summit university",
    });
    expect(validUni).toBeInstanceOf(ClassWork);
    if (validUni instanceof ClassWork) {
      expect(validUni.location).toBe(LocationName.AevumSummitUniversity);
    }

    // 4. Non-object value.data returns null cleanly
    for (const nonObj of [null, [], "bad", 42]) {
      expect(reviveCtor("ClassWork", nonObj)).toBeNull();
    }
  });

  test("Q22-C4: RamCalculations guards ramOverride(1e307) Infinity overflow and handles prototype-property exports safely", () => {
    const server = "home";
    const scriptName = "q22c-ram-test.js" as ScriptFilePath;

    // 1. ramOverride(1e307) overflows roundToTwo(1e307) to Infinity — must be ignored so static cost stays finite
    const overflowResult = calculateRamUsage(
      "export async function main(ns) { ns.ramOverride(1e307); }",
      scriptName,
      server,
      new Map(),
    );
    expect(overflowResult.errorCode).toBeUndefined();
    expect(Number.isFinite(overflowResult.cost)).toBe(true);
    expect(overflowResult.cost).toBe(RamCostConstants.Base);

    // 2. Finite valid override (>= Base) still works, and sub-base override (< Base) is still ignored
    const validOverride = calculateRamUsage(
      "export async function main(ns) { ns.ramOverride(1024); }",
      scriptName,
      server,
      new Map(),
    );
    expect(validOverride.errorCode).toBeUndefined();
    expect(validOverride.cost).toBe(1024);

    const subBaseOverride = calculateRamUsage(
      "export async function main(ns) { ns.ramOverride(1.599); }",
      scriptName,
      server,
      new Map(),
    );
    expect(subBaseOverride.errorCode).toBeUndefined();
    expect(subBaseOverride.cost).toBe(RamCostConstants.Base);

    // 3. Valid JS exporting Object.prototype property names must not crash RAM calculation
    const protoExportScripts = [
      "const constructor = 1; export { constructor as c };",
      "const toString = 2; export { toString as s };",
      "const valueOf = 3; export { valueOf };",
      "const hasOwnProperty = 4; export { hasOwnProperty as h };",
    ];
    for (const code of protoExportScripts) {
      const result = calculateRamUsage(code, scriptName, server, new Map());
      expect(result.errorCode).toBeUndefined();
      expect(result.cost).toBe(RamCostConstants.Base);
    }
  });
});
