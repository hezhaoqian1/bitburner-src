import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import {
  BladeburnerActionType,
  BladeburnerBlackOpName,
  BladeburnerContractName,
  BladeburnerGeneralActionName,
  BladeburnerOperationName,
  CityName,
  CompanyName,
  CrimeType,
  GymType,
  JobName,
  LocationName,
  SpecialBladeburnerActionTypeForSleeve,
  UniversityClassType,
} from "@enums";
import { Player } from "@player";
import { Sleeve } from "../../src/PersonObjects/Sleeve/Sleeve";
import { SleeveElem } from "../../src/PersonObjects/Sleeve/ui/SleeveElem";
import {
  SleeveBladeburnerWork,
  isSleeveBladeburnerWork,
} from "../../src/PersonObjects/Sleeve/Work/SleeveBladeburnerWork";
import { SleeveClassWork, isSleeveClassWork } from "../../src/PersonObjects/Sleeve/Work/SleeveClassWork";
import { SleeveCompanyWork, isSleeveCompanyWork } from "../../src/PersonObjects/Sleeve/Work/SleeveCompanyWork";
import { SleeveCrimeWork, isSleeveCrimeWork } from "../../src/PersonObjects/Sleeve/Work/SleeveCrimeWork";
import { SleeveWorkType } from "../../src/PersonObjects/Sleeve/Work/Work";
import { TTheme } from "../../src/Themes/ui/Theme";
import { Replacer, Reviver } from "../../src/utils/GenericReviver";
import { TypeAssertionError } from "../../src/utils/TypeAssertion";
import { MAX_WORK_CYCLES } from "../../src/Work/Work";
import { fixDoImportIssue, getNS, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

interface SerializedEnvelope {
  ctor: string;
  data: Record<string, unknown>;
}

const CORRUPT_WORK_TYPES: readonly unknown[] = [
  "BOGUS",
  "",
  null,
  123,
  true,
  {},
  [],
  SleeveWorkType.COMPANY,
  SleeveWorkType.FACTION,
  SleeveWorkType.CRIME,
  SleeveWorkType.CLASS,
  SleeveWorkType.RECOVERY,
  SleeveWorkType.SYNCHRO,
  SleeveWorkType.BLADEBURNER,
  SleeveWorkType.INFILTRATE,
  SleeveWorkType.SUPPORT,
];

function revivePayload(ctor: string, data: unknown): unknown {
  return JSON.parse(JSON.stringify({ ctor, data }), Reviver) as unknown;
}

function reviveSleeveWithWork(baseSleeve: Sleeve, currentWork: unknown): Sleeve {
  const envelope = JSON.parse(JSON.stringify(baseSleeve, Replacer)) as SerializedEnvelope;
  return JSON.parse(
    JSON.stringify({
      ctor: envelope.ctor,
      data: {
        ...envelope.data,
        currentWork,
      },
    }),
    Reviver,
  ) as Sleeve;
}

function withTheme(node: React.ReactElement): React.ReactElement {
  return React.createElement(TTheme, null, node);
}

describe("Audit Wave Q18-D1 — Sleeve Work Revivers Part 1 (Q18-11)", () => {
  let host: HTMLDivElement;

  beforeAll(() => {
    initGameEnvironment();
    if (typeof window.matchMedia !== "function") {
      Object.defineProperty(window, "matchMedia", {
        writable: true,
        value: () => ({
          matches: false,
          media: "",
          onchange: null,
          addListener: () => {},
          removeListener: () => {},
          addEventListener: () => {},
          removeEventListener: () => {},
          dispatchEvent: () => false,
        }),
      });
    }
  });

  beforeEach(() => {
    setupBasicTestingEnvironment();
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    Player.sleeves = [];
    Player.bladeburner = null;
    Player.jobs = {};
    jest.restoreAllMocks();
  });

  describe("1. SleeveBladeburnerWork.jsonReviver", () => {
    test("enforces SleeveWorkType.BLADEBURNER against corrupt or spoofed type in both modern and legacy pre-v2.6.1 saves", () => {
      for (const badType of CORRUPT_WORK_TYPES) {
        if (badType === SleeveWorkType.BLADEBURNER) continue;

        const modern = revivePayload("SleeveBladeburnerWork", {
          type: badType,
          actionId: {
            type: BladeburnerActionType.General,
            name: BladeburnerGeneralActionName.Training,
          },
          cyclesWorked: 12,
          tasksCompleted: 3,
        });
        expect(modern).toBeInstanceOf(SleeveBladeburnerWork);
        if (!(modern instanceof SleeveBladeburnerWork)) {
          throw new Error("Expected SleeveBladeburnerWork instance");
        }
        expect(modern.type).toBe(SleeveWorkType.BLADEBURNER);
        expect(isSleeveBladeburnerWork(modern)).toBe(true);
        expect(isSleeveCrimeWork(modern)).toBe(false);
        expect(isSleeveClassWork(modern)).toBe(false);
        expect(isSleeveCompanyWork(modern)).toBe(false);
        expect(modern.actionId).toStrictEqual({
          type: BladeburnerActionType.General,
          name: BladeburnerGeneralActionName.Training,
        });
        expect(modern.cyclesWorked).toBe(12);
        expect(modern.tasksCompleted).toBe(3);

        const legacy = revivePayload("SleeveBladeburnerWork", {
          type: badType,
          actionName: BladeburnerContractName.Tracking,
          actionType: BladeburnerActionType.Contract,
          cyclesWorked: 8,
          tasksCompleted: 1,
        });
        expect(legacy).toBeInstanceOf(SleeveBladeburnerWork);
        if (!(legacy instanceof SleeveBladeburnerWork)) {
          throw new Error("Expected legacy SleeveBladeburnerWork instance");
        }
        expect(legacy.type).toBe(SleeveWorkType.BLADEBURNER);
        expect(isSleeveBladeburnerWork(legacy)).toBe(true);
        expect(legacy.actionId).toStrictEqual({
          type: BladeburnerActionType.Contract,
          name: BladeburnerContractName.Tracking,
        });
      }
    });

    test("validates actionId, rejects disallowed/unknown actions, sanitizes numeric fields, and rejects non-object data", () => {
      // Mismatched actionId.type is canonicalized from valid contract name
      const canonicalized = revivePayload("SleeveBladeburnerWork", {
        type: SleeveWorkType.BLADEBURNER,
        actionId: { type: BladeburnerActionType.General, name: BladeburnerContractName.BountyHunter },
        cyclesWorked: 1e25,
        tasksCompleted: -5,
      });
      expect(canonicalized).toBeInstanceOf(SleeveBladeburnerWork);
      if (!(canonicalized instanceof SleeveBladeburnerWork)) {
        throw new Error("Expected SleeveBladeburnerWork instance");
      }
      expect(canonicalized.actionId).toStrictEqual({
        type: BladeburnerActionType.Contract,
        name: BladeburnerContractName.BountyHunter,
      });
      expect(canonicalized.cyclesWorked).toBe(MAX_WORK_CYCLES);
      expect(Object.is(canonicalized.tasksCompleted, 0)).toBe(true);

      // Invalid/negative/-0 numeric fields normalize cleanly to +0
      for (const badNum of [-10, -0, null, "bad", {}, []]) {
        const sanitized = revivePayload("SleeveBladeburnerWork", {
          type: SleeveWorkType.BLADEBURNER,
          actionId: { type: BladeburnerActionType.General, name: BladeburnerGeneralActionName.FieldAnalysis },
          cyclesWorked: badNum,
          tasksCompleted: badNum,
        });
        expect(sanitized).toBeInstanceOf(SleeveBladeburnerWork);
        if (sanitized instanceof SleeveBladeburnerWork) {
          expect(Object.is(sanitized.cyclesWorked, 0)).toBe(true);
          expect(Object.is(sanitized.tasksCompleted, 0)).toBe(true);
        }
      }

      // Disallowed Sleeve Bladeburner actions (InciteViolence, Operations, BlackOps, invalid/prototype keys) -> null
      const disallowedPayloads: readonly Record<string, unknown>[] = [
        { actionId: { type: BladeburnerActionType.General, name: BladeburnerGeneralActionName.InciteViolence } },
        { actionId: { type: BladeburnerActionType.Operation, name: BladeburnerOperationName.Investigation } },
        { actionId: { type: BladeburnerActionType.BlackOp, name: BladeburnerBlackOpName.OperationTyphoon } },
        { actionId: { type: BladeburnerActionType.General, name: "NotAnAction" } },
        { actionId: { type: BladeburnerActionType.General, name: "__proto__" } },
        { actionId: null },
        {},
      ];
      for (const payload of disallowedPayloads) {
        expect(revivePayload("SleeveBladeburnerWork", payload)).toBeNull();
      }

      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        for (const nonObj of [null, 123, "bad", []]) {
          expect(() => revivePayload("SleeveBladeburnerWork", nonObj)).toThrow(TypeAssertionError);
        }
      } finally {
        errSpy.mockRestore();
      }
    });
  });

  describe("2. SleeveClassWork.jsonReviver", () => {
    test("enforces SleeveWorkType.CLASS against corrupt or spoofed type values", () => {
      for (const badType of CORRUPT_WORK_TYPES) {
        if (badType === SleeveWorkType.CLASS) continue;

        const revived = revivePayload("SleeveClassWork", {
          type: badType,
          classType: UniversityClassType.algorithms,
          location: LocationName.AevumSummitUniversity,
        });
        expect(revived).toBeInstanceOf(SleeveClassWork);
        if (!(revived instanceof SleeveClassWork)) {
          throw new Error("Expected SleeveClassWork instance");
        }
        expect(revived.type).toBe(SleeveWorkType.CLASS);
        expect(isSleeveClassWork(revived)).toBe(true);
        expect(isSleeveCrimeWork(revived)).toBe(false);
        expect(isSleeveBladeburnerWork(revived)).toBe(false);
        expect(isSleeveCompanyWork(revived)).toBe(false);
        expect(revived.classType).toBe(UniversityClassType.algorithms);
        expect(revived.location).toBe(LocationName.AevumSummitUniversity);
      }
    });

    test("heals invalid, missing, or wrong-category location to matching Gym vs University default", () => {
      const sleeve = new Sleeve();
      sleeve.shock = 0;

      // Gym classType with invalid, non-gym, or university location must heal to Powerhouse Gym (NOT Rothman University!)
      const badGymLocations: readonly unknown[] = [
        null,
        123,
        "NonExistentGym",
        "__proto__",
        LocationName.Slums,
        LocationName.Hospital,
        LocationName.AevumECorp,
        LocationName.Sector12RothmanUniversity,
      ];
      for (const badLoc of badGymLocations) {
        const gymWork = revivePayload("SleeveClassWork", {
          type: SleeveWorkType.CLASS,
          classType: GymType.strength,
          location: badLoc,
        });
        expect(gymWork).toBeInstanceOf(SleeveClassWork);
        if (!(gymWork instanceof SleeveClassWork)) {
          throw new Error("Expected SleeveClassWork instance");
        }
        expect(gymWork.type).toBe(SleeveWorkType.CLASS);
        expect(gymWork.isGym()).toBe(true);
        expect(gymWork.location).toBe(LocationName.Sector12PowerhouseGym);
        const rates = gymWork.calculateRates(sleeve);
        expect(Number.isFinite(rates.strExp)).toBe(true);
        expect(rates.strExp).toBeGreaterThan(0);
      }

      // University classType with invalid, non-university, or gym location must heal to Rothman University
      const badUniLocations: readonly unknown[] = [
        null,
        42,
        "NonExistentUni",
        "constructor",
        LocationName.Slums,
        LocationName.Hospital,
        LocationName.Sector12PowerhouseGym,
      ];
      for (const badLoc of badUniLocations) {
        const uniWork = revivePayload("SleeveClassWork", {
          type: SleeveWorkType.CLASS,
          classType: UniversityClassType.dataStructures,
          location: badLoc,
        });
        expect(uniWork).toBeInstanceOf(SleeveClassWork);
        if (!(uniWork instanceof SleeveClassWork)) {
          throw new Error("Expected SleeveClassWork instance");
        }
        expect(uniWork.type).toBe(SleeveWorkType.CLASS);
        expect(uniWork.isGym()).toBe(false);
        expect(uniWork.location).toBe(LocationName.Sector12RothmanUniversity);
        const rates = uniWork.calculateRates(sleeve);
        expect(Number.isFinite(rates.hackExp)).toBe(true);
        expect(rates.hackExp).toBeGreaterThan(0);
      }
    });

    test("preserves exact and fuzzy valid classType/location pairs while rejecting prototype keys and substring traps", () => {
      // Exact valid university and gym pairs remain untouched
      const validPairs: readonly [UniversityClassType | GymType, LocationName][] = [
        [UniversityClassType.computerScience, LocationName.Sector12RothmanUniversity],
        [UniversityClassType.networks, LocationName.AevumSummitUniversity],
        [UniversityClassType.leadership, LocationName.VolhavenZBInstituteOfTechnology],
        [GymType.strength, LocationName.Sector12IronGym],
        [GymType.defense, LocationName.Sector12PowerhouseGym],
        [GymType.dexterity, LocationName.AevumCrushFitnessGym],
        [GymType.agility, LocationName.AevumSnapFitnessGym],
        [GymType.strength, LocationName.VolhavenMilleniumFitnessGym],
      ];
      for (const [classType, location] of validPairs) {
        const revived = revivePayload("SleeveClassWork", { type: SleeveWorkType.CLASS, classType, location });
        expect(revived).toBeInstanceOf(SleeveClassWork);
        if (revived instanceof SleeveClassWork) {
          expect(revived.classType).toBe(classType);
          expect(revived.location).toBe(location);
        }
      }

      // Fuzzy valid enum matches are canonicalized
      const fuzzyUni = revivePayload("SleeveClassWork", {
        type: SleeveWorkType.CLASS,
        classType: "data-structures",
        location: "summit university",
      });
      expect(fuzzyUni).toBeInstanceOf(SleeveClassWork);
      if (fuzzyUni instanceof SleeveClassWork) {
        expect(fuzzyUni.classType).toBe(UniversityClassType.dataStructures);
        expect(fuzzyUni.location).toBe(LocationName.AevumSummitUniversity);
      }

      const fuzzyGym = revivePayload("SleeveClassWork", {
        type: SleeveWorkType.CLASS,
        classType: "STR",
        location: "iron gym",
      });
      expect(fuzzyGym).toBeInstanceOf(SleeveClassWork);
      if (fuzzyGym instanceof SleeveClassWork) {
        expect(fuzzyGym.classType).toBe(GymType.strength);
        expect(fuzzyGym.location).toBe(LocationName.Sector12IronGym);
      }

      // Corrupt/prototype/substring-trap classType ("destroy" contains "str", "undefined" contains "def", "magic" contains "agi")
      for (const badClassType of [
        null,
        123,
        "",
        "BOGUS",
        "destroy",
        "undefined",
        "magic",
        "__proto__",
        "constructor",
      ]) {
        const revived = revivePayload("SleeveClassWork", {
          type: SleeveWorkType.CLASS,
          classType: badClassType,
          location: LocationName.Sector12PowerhouseGym,
        });
        expect(revived).toBeInstanceOf(SleeveClassWork);
        if (revived instanceof SleeveClassWork) {
          expect(revived.classType).toBe(UniversityClassType.computerScience);
          expect(revived.isGym()).toBe(false);
          // Because classType fell back to a university class, gym location also heals to Rothman University
          expect(revived.location).toBe(LocationName.Sector12RothmanUniversity);
        }
      }
    });
  });

  describe("3. SleeveCompanyWork.jsonReviver", () => {
    test("enforces SleeveWorkType.COMPANY against corrupt or spoofed type values while preserving valid companyName", () => {
      for (const badType of CORRUPT_WORK_TYPES) {
        if (badType === SleeveWorkType.COMPANY) continue;

        const revived = revivePayload("SleeveCompanyWork", {
          type: badType,
          companyName: CompanyName.ECorp,
        });
        expect(revived).toBeInstanceOf(SleeveCompanyWork);
        if (!(revived instanceof SleeveCompanyWork)) {
          throw new Error("Expected SleeveCompanyWork instance");
        }
        expect(revived.type).toBe(SleeveWorkType.COMPANY);
        expect(isSleeveCompanyWork(revived)).toBe(true);
        expect(isSleeveCrimeWork(revived)).toBe(false);
        expect(isSleeveClassWork(revived)).toBe(false);
        expect(isSleeveBladeburnerWork(revived)).toBe(false);
        expect(revived.companyName).toBe(CompanyName.ECorp);
      }
    });

    test("returns null for invalid/prototype companyName and rejects non-object data", () => {
      for (const badCompany of ["BOGUS", "", null, 123, {}, [], "__proto__", "constructor", "toString"]) {
        expect(
          revivePayload("SleeveCompanyWork", {
            type: SleeveWorkType.COMPANY,
            companyName: badCompany,
          }),
        ).toBeNull();
      }

      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        for (const nonObj of [null, 123, "bad", []]) {
          expect(() => revivePayload("SleeveCompanyWork", nonObj)).toThrow(TypeAssertionError);
        }
      } finally {
        errSpy.mockRestore();
      }
    });
  });

  describe("4. SleeveCrimeWork.jsonReviver", () => {
    test("enforces SleeveWorkType.CRIME against corrupt or spoofed type values", () => {
      for (const badType of CORRUPT_WORK_TYPES) {
        if (badType === SleeveWorkType.CRIME) continue;

        const revived = revivePayload("SleeveCrimeWork", {
          type: badType,
          crimeType: CrimeType.homicide,
          cyclesWorked: 10,
          tasksCompleted: 4,
        });
        expect(revived).toBeInstanceOf(SleeveCrimeWork);
        if (!(revived instanceof SleeveCrimeWork)) {
          throw new Error("Expected SleeveCrimeWork instance");
        }
        expect(revived.type).toBe(SleeveWorkType.CRIME);
        expect(isSleeveCrimeWork(revived)).toBe(true);
        expect(isSleeveBladeburnerWork(revived)).toBe(false);
        expect(isSleeveClassWork(revived)).toBe(false);
        expect(isSleeveCompanyWork(revived)).toBe(false);
        expect(revived.crimeType).toBe(CrimeType.homicide);
        expect(revived.cyclesWorked).toBe(10);
        expect(revived.tasksCompleted).toBe(4);
      }
    });

    test("preserves exact and fuzzy legacy crimeType matches, sanitizes invalid/prototype values and numeric counters", () => {
      const fuzzyCases: readonly [string, CrimeType][] = [
        ["Homicide", CrimeType.homicide],
        ["homicide", CrimeType.homicide],
        ["rob store", CrimeType.robStore],
        ["rob-store", CrimeType.robStore],
        ["grand theft auto", CrimeType.grandTheftAuto],
        ["TRAFFICK ARMS", CrimeType.traffickArms],
      ];
      for (const [rawCrime, expected] of fuzzyCases) {
        const revived = revivePayload("SleeveCrimeWork", {
          type: SleeveWorkType.CRIME,
          crimeType: rawCrime,
          cyclesWorked: 5,
          tasksCompleted: 2,
        });
        expect(revived).toBeInstanceOf(SleeveCrimeWork);
        if (revived instanceof SleeveCrimeWork) {
          expect(revived.crimeType).toBe(expected);
          expect(revived.cyclesWorked).toBe(5);
          expect(revived.tasksCompleted).toBe(2);
        }
      }

      for (const badCrime of ["BOGUS", "", null, 123, {}, "__proto__", "constructor", "toString"]) {
        const revived = revivePayload("SleeveCrimeWork", {
          type: SleeveWorkType.CRIME,
          crimeType: badCrime,
          cyclesWorked: 1e25,
          tasksCompleted: -3,
        });
        expect(revived).toBeInstanceOf(SleeveCrimeWork);
        if (revived instanceof SleeveCrimeWork) {
          expect(revived.crimeType).toBe(CrimeType.shoplift);
          expect(revived.cyclesWorked).toBe(MAX_WORK_CYCLES);
          expect(Object.is(revived.tasksCompleted, 0)).toBe(true);
        }
      }

      for (const badNum of [-5, -0, null, "bad", {}]) {
        const revived = revivePayload("SleeveCrimeWork", {
          type: SleeveWorkType.CRIME,
          crimeType: CrimeType.mug,
          cyclesWorked: badNum,
          tasksCompleted: badNum,
        });
        expect(revived).toBeInstanceOf(SleeveCrimeWork);
        if (revived instanceof SleeveCrimeWork) {
          expect(Object.is(revived.cyclesWorked, 0)).toBe(true);
          expect(Object.is(revived.tasksCompleted, 0)).toBe(true);
        }
      }
    });
  });

  describe("5. End-to-End Sleeve Netscript Guards, UI Dispatch, and Zero-Drift Roundtrip Parity", () => {
    test("corrupt/spoofed currentWork.type on revived Sleeves cannot bypass ns.sleeve duplicate guards or crash Bladeburner/UI dispatch", () => {
      Player.bitNodeN = 10;
      Player.startBladeburner();
      Player.jobs[CompanyName.JoesGuns] = JobName.employee;
      const bb = Player.bladeburner;
      if (!bb) {
        throw new Error("Expected Player.bladeburner to be initialized");
      }
      bb.getActionObject({
        type: BladeburnerActionType.Contract,
        name: BladeburnerContractName.Tracking,
      }).count = 5;

      const ns = getNS();
      const baseSleeve = new Sleeve();
      baseSleeve.city = CityName.Sector12;

      // 5a. Corrupt SleeveCompanyWork.type = "BOGUS" must NOT bypass duplicate-company protection
      const companySleeve0 = reviveSleeveWithWork(baseSleeve, {
        ctor: "SleeveCompanyWork",
        data: { type: "BOGUS", companyName: CompanyName.JoesGuns },
      });
      const idleSleeve1 = new Sleeve();
      Player.sleeves = [companySleeve0, idleSleeve1];
      expect(() => ns.sleeve.setToCompanyWork(1, CompanyName.JoesGuns)).toThrow(/already working for them/i);

      // 5b. Spoofed SleeveCompanyWork.type = "BLADEBURNER" must NOT crash setToBladeburnerAction with TypeError
      const spoofedCompanySleeve0 = reviveSleeveWithWork(baseSleeve, {
        ctor: "SleeveCompanyWork",
        data: { type: SleeveWorkType.BLADEBURNER, companyName: CompanyName.JoesGuns },
      });
      Player.sleeves = [spoofedCompanySleeve0, new Sleeve()];
      expect(
        ns.sleeve.setToBladeburnerAction(
          1,
          SpecialBladeburnerActionTypeForSleeve.TakeOnContracts,
          BladeburnerContractName.Tracking,
        ),
      ).toBe(true);

      // 5c. Corrupt SleeveBladeburnerWork.type = "BOGUS" must NOT bypass duplicate-contract protection
      const bbSleeve0 = reviveSleeveWithWork(baseSleeve, {
        ctor: "SleeveBladeburnerWork",
        data: {
          type: "BOGUS",
          actionId: { type: BladeburnerActionType.Contract, name: BladeburnerContractName.Tracking },
          cyclesWorked: 0,
          tasksCompleted: 0,
        },
      });
      Player.sleeves = [bbSleeve0, new Sleeve()];
      expect(() =>
        ns.sleeve.setToBladeburnerAction(
          1,
          SpecialBladeburnerActionTypeForSleeve.TakeOnContracts,
          BladeburnerContractName.Tracking,
        ),
      ).toThrow(/already performing that action/i);

      // 5d. Rendering <SleeveElem> for all 4 cross-type spoofed works succeeds with accurate descriptions
      const spoofedCases: readonly [Record<string, unknown>, string][] = [
        [
          {
            ctor: "SleeveBladeburnerWork",
            data: {
              type: SleeveWorkType.CRIME,
              actionId: { type: BladeburnerActionType.General, name: BladeburnerGeneralActionName.Training },
              cyclesWorked: 0,
              tasksCompleted: 0,
            },
          },
          "Training",
        ],
        [
          {
            ctor: "SleeveClassWork",
            data: {
              type: SleeveWorkType.BLADEBURNER,
              classType: GymType.strength,
              location: LocationName.Sector12PowerhouseGym,
            },
          },
          "working out at Powerhouse Gym",
        ],
        [
          {
            ctor: "SleeveCompanyWork",
            data: {
              type: SleeveWorkType.CLASS,
              companyName: CompanyName.JoesGuns,
            },
          },
          "working your job at Joe's Guns",
        ],
        [
          {
            ctor: "SleeveCrimeWork",
            data: {
              type: SleeveWorkType.BLADEBURNER,
              crimeType: CrimeType.homicide,
              cyclesWorked: 0,
              tasksCompleted: 0,
            },
          },
          "attempting homicide",
        ],
      ];

      for (const [rawWork, expectedText] of spoofedCases) {
        const revivedSleeve = reviveSleeveWithWork(baseSleeve, rawWork);
        Player.sleeves = [revivedSleeve];
        expect(() => {
          act(() => {
            ReactDOM.render(
              withTheme(React.createElement(SleeveElem, { sleeve: revivedSleeve, rerender: () => {} })),
              host,
            );
          });
        }).not.toThrow();
        expect(host.textContent).toContain(expectedText);
        act(() => {
          ReactDOM.unmountComponentAtNode(host);
        });
      }
    });

    test("valid Replacer -> Reviver -> Replacer roundtrips produce identical serialized JSON envelopes (0% schema drift)", () => {
      const works = [
        new SleeveBladeburnerWork({
          actionId: { type: BladeburnerActionType.General, name: BladeburnerGeneralActionName.Training },
        }),
        new SleeveClassWork({
          classType: UniversityClassType.computerScience,
          location: LocationName.Sector12RothmanUniversity,
        }),
        new SleeveClassWork({
          classType: GymType.dexterity,
          location: LocationName.Sector12PowerhouseGym,
        }),
        new SleeveCompanyWork(CompanyName.NoodleBar),
        new SleeveCrimeWork(CrimeType.homicide),
      ];

      for (const work of works) {
        const firstJson = JSON.stringify(work, Replacer);
        const revived = JSON.parse(firstJson, Reviver) as unknown;
        const secondJson = JSON.stringify(revived, Replacer);
        expect(secondJson).toBe(firstJson);
      }
    });
  });
});
