import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import {
  BladeburnerActionType,
  BladeburnerContractName,
  CityName,
  FactionName,
  FactionWorkType,
  SpecialBladeburnerActionTypeForSleeve,
} from "@enums";
import { Player } from "@player";
import { joinFaction } from "../../src/Faction/FactionHelpers";
import { Factions } from "../../src/Faction/Factions";
import { Sleeve } from "../../src/PersonObjects/Sleeve/Sleeve";
import { SleeveElem } from "../../src/PersonObjects/Sleeve/ui/SleeveElem";
import {
  SleeveBladeburnerWork,
  isSleeveBladeburnerWork,
} from "../../src/PersonObjects/Sleeve/Work/SleeveBladeburnerWork";
import { isSleeveClassWork } from "../../src/PersonObjects/Sleeve/Work/SleeveClassWork";
import { isSleeveCompanyWork } from "../../src/PersonObjects/Sleeve/Work/SleeveCompanyWork";
import { isSleeveCrimeWork } from "../../src/PersonObjects/Sleeve/Work/SleeveCrimeWork";
import { SleeveFactionWork, isSleeveFactionWork } from "../../src/PersonObjects/Sleeve/Work/SleeveFactionWork";
import { SleeveRecoveryWork, isSleeveRecoveryWork } from "../../src/PersonObjects/Sleeve/Work/SleeveRecoveryWork";
import { SleeveSynchroWork, isSleeveSynchroWork } from "../../src/PersonObjects/Sleeve/Work/SleeveSynchroWork";
import { SleeveWorkType } from "../../src/PersonObjects/Sleeve/Work/Work";
import { TTheme } from "../../src/Themes/ui/Theme";
import { Replacer, Reviver } from "../../src/utils/GenericReviver";
import { TypeAssertionError } from "../../src/utils/TypeAssertion";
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

describe("Audit Wave Q18-D2 — Sleeve Work Revivers Part 2 (Q18-12)", () => {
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
    Factions[FactionName.ECorp].prestigeSourceFile();
    jest.restoreAllMocks();
  });

  describe("1. SleeveFactionWork.jsonReviver", () => {
    test("enforces SleeveWorkType.FACTION against corrupt or spoofed type values", () => {
      for (const badType of CORRUPT_WORK_TYPES) {
        if (badType === SleeveWorkType.FACTION) continue;

        const revived = revivePayload("SleeveFactionWork", {
          type: badType,
          factionName: FactionName.ECorp,
          factionWorkType: FactionWorkType.hacking,
        });
        expect(revived).toBeInstanceOf(SleeveFactionWork);
        if (!(revived instanceof SleeveFactionWork)) {
          throw new Error("Expected SleeveFactionWork instance");
        }
        expect(revived.type).toBe(SleeveWorkType.FACTION);
        expect(isSleeveFactionWork(revived)).toBe(true);
        expect(isSleeveCrimeWork(revived)).toBe(false);
        expect(isSleeveBladeburnerWork(revived)).toBe(false);
        expect(isSleeveClassWork(revived)).toBe(false);
        expect(isSleeveCompanyWork(revived)).toBe(false);
        expect(revived.factionName).toBe(FactionName.ECorp);
        expect(revived.factionWorkType).toBe(FactionWorkType.hacking);
      }
    });

    test("returns null instead of silently granting Illuminati/Sector-12 on invalid, missing, prototype, or non-workable factionName", () => {
      const invalidFactionNames: readonly unknown[] = [
        "BOGUS",
        "",
        null,
        123,
        true,
        {},
        [],
        "__proto__",
        "constructor",
        "toString",
        FactionName.Bladeburners,
        FactionName.ChurchOfTheMachineGod,
        FactionName.ShadowsOfAnarchy,
      ];

      for (const badFaction of invalidFactionNames) {
        expect(
          revivePayload("SleeveFactionWork", {
            type: SleeveWorkType.FACTION,
            factionName: badFaction,
            factionWorkType: FactionWorkType.hacking,
          }),
        ).toBeNull();
      }

      // Missing factionName must also return null (not silently invent Sector-12 or Illuminati work)
      expect(
        revivePayload("SleeveFactionWork", {
          type: SleeveWorkType.FACTION,
          factionWorkType: FactionWorkType.hacking,
        }),
      ).toBeNull();

      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        for (const nonObj of [null, 123, "bad", []]) {
          expect(() => revivePayload("SleeveFactionWork", nonObj)).toThrow(TypeAssertionError);
        }
      } finally {
        errSpy.mockRestore();
      }
    });

    test("preserves exact and fuzzy valid factionName/factionWorkType pairs and heals corrupt/unoffered factionWorkType to an offered type", () => {
      const fuzzyCases: readonly [string, string, FactionName, FactionWorkType][] = [
        ["ECorp", "hacking", FactionName.ECorp, FactionWorkType.hacking],
        ["ecorp", "SECURITY", FactionName.ECorp, FactionWorkType.security],
        ["slum-snakes", "FIELD", FactionName.SlumSnakes, FactionWorkType.field],
        ["sector 12", "Security", FactionName.Sector12, FactionWorkType.security],
        ["tian di hui", "Hacking", FactionName.TianDiHui, FactionWorkType.hacking],
      ];
      for (const [rawFaction, rawWorkType, expectedFaction, expectedWorkType] of fuzzyCases) {
        const revived = revivePayload("SleeveFactionWork", {
          type: SleeveWorkType.FACTION,
          factionName: rawFaction,
          factionWorkType: rawWorkType,
        });
        expect(revived).toBeInstanceOf(SleeveFactionWork);
        if (revived instanceof SleeveFactionWork) {
          expect(revived.factionName).toBe(expectedFaction);
          expect(revived.factionWorkType).toBe(expectedWorkType);
        }
      }

      // Slum Snakes offers field & security (NOT hacking) -> corrupt or unoffered work types heal to field
      for (const badWorkType of ["BOGUS", "", null, 123, "__proto__", FactionWorkType.hacking]) {
        const revived = revivePayload("SleeveFactionWork", {
          type: SleeveWorkType.FACTION,
          factionName: FactionName.SlumSnakes,
          factionWorkType: badWorkType,
        });
        expect(revived).toBeInstanceOf(SleeveFactionWork);
        if (revived instanceof SleeveFactionWork) {
          expect(revived.factionName).toBe(FactionName.SlumSnakes);
          expect(revived.factionWorkType).toBe(FactionWorkType.field);
        }
      }

      // CyberSec offers hacking ONLY -> unoffered security or corrupt work type heals to hacking
      for (const badWorkType of ["BOGUS", null, "__proto__", FactionWorkType.security, FactionWorkType.field]) {
        const revived = revivePayload("SleeveFactionWork", {
          type: SleeveWorkType.FACTION,
          factionName: FactionName.CyberSec,
          factionWorkType: badWorkType,
        });
        expect(revived).toBeInstanceOf(SleeveFactionWork);
        if (revived instanceof SleeveFactionWork) {
          expect(revived.factionName).toBe(FactionName.CyberSec);
          expect(revived.factionWorkType).toBe(FactionWorkType.hacking);
        }
      }
    });
  });

  describe("2. SleeveRecoveryWork.jsonReviver", () => {
    test("enforces SleeveWorkType.RECOVERY against corrupt or spoofed type values, ignores extra fields, and rejects non-object data", () => {
      for (const badType of CORRUPT_WORK_TYPES) {
        if (badType === SleeveWorkType.RECOVERY) continue;

        const revived = revivePayload("SleeveRecoveryWork", {
          type: badType,
          extraPoison: "should-not-copy",
        });
        expect(revived).toBeInstanceOf(SleeveRecoveryWork);
        if (!(revived instanceof SleeveRecoveryWork)) {
          throw new Error("Expected SleeveRecoveryWork instance");
        }
        expect(revived.type).toBe(SleeveWorkType.RECOVERY);
        expect(isSleeveRecoveryWork(revived)).toBe(true);
        expect(isSleeveSynchroWork(revived)).toBe(false);
        expect(isSleeveCrimeWork(revived)).toBe(false);
        expect(isSleeveBladeburnerWork(revived)).toBe(false);
        expect(isSleeveClassWork(revived)).toBe(false);
        expect(Object.hasOwn(revived, "extraPoison")).toBe(false);
      }

      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        for (const nonObj of [null, 123, "bad", []]) {
          expect(() => revivePayload("SleeveRecoveryWork", nonObj)).toThrow(TypeAssertionError);
        }
      } finally {
        errSpy.mockRestore();
      }
    });
  });

  describe("3. SleeveSynchroWork.jsonReviver", () => {
    test("enforces SleeveWorkType.SYNCHRO against corrupt or spoofed type values, ignores extra fields, and rejects non-object data", () => {
      for (const badType of CORRUPT_WORK_TYPES) {
        if (badType === SleeveWorkType.SYNCHRO) continue;

        const revived = revivePayload("SleeveSynchroWork", {
          type: badType,
          extraPoison: "should-not-copy",
        });
        expect(revived).toBeInstanceOf(SleeveSynchroWork);
        if (!(revived instanceof SleeveSynchroWork)) {
          throw new Error("Expected SleeveSynchroWork instance");
        }
        expect(revived.type).toBe(SleeveWorkType.SYNCHRO);
        expect(isSleeveSynchroWork(revived)).toBe(true);
        expect(isSleeveRecoveryWork(revived)).toBe(false);
        expect(isSleeveCrimeWork(revived)).toBe(false);
        expect(isSleeveBladeburnerWork(revived)).toBe(false);
        expect(isSleeveClassWork(revived)).toBe(false);
        expect(Object.hasOwn(revived, "extraPoison")).toBe(false);
      }

      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        for (const nonObj of [null, 123, "bad", []]) {
          expect(() => revivePayload("SleeveSynchroWork", nonObj)).toThrow(TypeAssertionError);
        }
      } finally {
        errSpy.mockRestore();
      }
    });
  });

  describe("4. End-to-End Sleeve Netscript Guards, UI Dispatch, and Zero-Drift Roundtrip Parity", () => {
    test("corrupt/spoofed Part-2 works on revived Sleeves cannot grant Illuminati work, bypass duplicate-faction guards, or crash Bladeburner/UI dispatch", () => {
      Player.bitNodeN = 10;
      Player.startBladeburner();
      joinFaction(Factions[FactionName.ECorp]);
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
      baseSleeve.shock = 50;
      baseSleeve.sync = 50;

      // 4a. Corrupt factionName on revived Sleeve clears currentWork to null instead of granting Illuminati
      const corruptFactionSleeve = reviveSleeveWithWork(baseSleeve, {
        ctor: "SleeveFactionWork",
        data: {
          type: SleeveWorkType.FACTION,
          factionName: "NotARealFaction",
          factionWorkType: FactionWorkType.hacking,
        },
      });
      expect(corruptFactionSleeve.currentWork).toBeNull();

      // 4b. Corrupt SleeveFactionWork.type = "BOGUS" must NOT bypass duplicate-faction guard
      const factionSleeve0 = reviveSleeveWithWork(baseSleeve, {
        ctor: "SleeveFactionWork",
        data: {
          type: "BOGUS",
          factionName: FactionName.ECorp,
          factionWorkType: FactionWorkType.hacking,
        },
      });
      Player.sleeves = [factionSleeve0, new Sleeve()];
      expect(() => ns.sleeve.setToFactionWork(1, FactionName.ECorp, FactionWorkType.hacking)).toThrow(
        /already working for them/i,
      );

      // 4c. Spoofed type = BLADEBURNER on Faction/Recovery/Synchro works must NOT crash setToBladeburnerAction
      const spoofedBladeburnerPayloads: readonly Record<string, unknown>[] = [
        {
          ctor: "SleeveFactionWork",
          data: {
            type: SleeveWorkType.BLADEBURNER,
            factionName: FactionName.ECorp,
            factionWorkType: FactionWorkType.hacking,
          },
        },
        {
          ctor: "SleeveRecoveryWork",
          data: { type: SleeveWorkType.BLADEBURNER },
        },
        {
          ctor: "SleeveSynchroWork",
          data: { type: SleeveWorkType.BLADEBURNER },
        },
      ];
      for (const rawWork of spoofedBladeburnerPayloads) {
        const sleeve0 = reviveSleeveWithWork(baseSleeve, rawWork);
        Player.sleeves = [sleeve0, new Sleeve()];
        expect(
          ns.sleeve.setToBladeburnerAction(
            1,
            SpecialBladeburnerActionTypeForSleeve.TakeOnContracts,
            BladeburnerContractName.Tracking,
          ),
        ).toBe(true);
        expect(Player.sleeves[1].currentWork).toBeInstanceOf(SleeveBladeburnerWork);
      }

      // 4d. Rendering <SleeveElem> for all 3 cross-type spoofed works succeeds with accurate descriptions
      const spoofedUiCases: readonly [Record<string, unknown>, string][] = [
        [
          {
            ctor: "SleeveFactionWork",
            data: {
              type: SleeveWorkType.CRIME,
              factionName: FactionName.ECorp,
              factionWorkType: FactionWorkType.hacking,
            },
          },
          "Hacking Contracts for ECorp",
        ],
        [
          {
            ctor: "SleeveRecoveryWork",
            data: { type: SleeveWorkType.BLADEBURNER },
          },
          "focus on shock recovery",
        ],
        [
          {
            ctor: "SleeveSynchroWork",
            data: { type: SleeveWorkType.CLASS },
          },
          "synchronize with the original consciousness",
        ],
      ];

      for (const [rawWork, expectedText] of spoofedUiCases) {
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
        new SleeveFactionWork({
          factionName: FactionName.ECorp,
          factionWorkType: FactionWorkType.hacking,
        }),
        new SleeveRecoveryWork(),
        new SleeveSynchroWork(),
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
