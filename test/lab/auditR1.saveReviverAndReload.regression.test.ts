import {
  BladeburnerSkillName,
  CityName,
  CompanyName,
  FactionDiscovery,
  FactionName,
  GangMemberUpgradeNameEnum,
  IndustryType,
} from "@enums";
import { Player } from "@player";
import { Bladeburner } from "../../src/Bladeburner/Bladeburner";
import { Companies, loadCompanies } from "../../src/Company/Companies";
import { Corporation } from "../../src/Corporation/Corporation";
import { Division } from "../../src/Corporation/Division";
import { Product } from "../../src/Corporation/Product";
import { IndustryResearchTrees, resetIndustryResearchTrees } from "../../src/Corporation/data/IndustryData";
import { Factions, loadFactions } from "../../src/Faction/Factions";
import { GangMember } from "../../src/Gang/GangMember";
import { PlayerObject } from "../../src/PersonObjects/Player/PlayerObject";
import { getSaveData, loadGame } from "../../src/SaveObject";
import { GetServer, loadAllServers } from "../../src/Server/AllServers";
import { Server } from "../../src/Server/Server";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { JSONReviverError, Replacer, Reviver } from "../../src/utils/GenericReviver";
import { initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

describe("Retrospective Quality Audit Wave R1A — Save/Reviver & Reload Safety (1.1, 1.2, 1.3, 1.5)", () => {
  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    setupBasicTestingEnvironment();
    resetIndustryResearchTrees();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    resetIndustryResearchTrees();
  });

  describe("Bug 1.1 — Cross-save reload state leaks in loadFactions, loadCompanies, and IndustryResearchTrees", () => {
    test("loadFactions resets prior faction membership, rep, favor, invited, banned, and discovery state", () => {
      const cybersec = Factions[FactionName.CyberSec];
      cybersec.isMember = true;
      cybersec.alreadyInvited = true;
      cybersec.isBanned = true;
      cybersec.playerReputation = 50_000;
      cybersec.setFavor(25);
      cybersec.discovery = FactionDiscovery.known;

      const freshPlayer = new PlayerObject();
      loadFactions("{}", freshPlayer);

      expect(cybersec.isMember).toBe(false);
      expect(cybersec.alreadyInvited).toBe(false);
      expect(cybersec.isBanned).toBe(false);
      expect(cybersec.playerReputation).toBe(0);
      expect(cybersec.favor).toBe(0);
      expect(cybersec.discovery).toBe(FactionDiscovery.unknown);
    });

    test("loadCompanies resets prior company reputation and favor before applying incoming save", () => {
      const megacorp = Companies[CompanyName.MegaCorp];
      megacorp.playerReputation = 40_000;
      megacorp.setFavor(100);

      loadCompanies("{}");

      expect(megacorp.playerReputation).toBe(0);
      expect(megacorp.favor).toBe(0);
    });

    test("loadGame resets global IndustryResearchTrees so Save A researches do not leak into Save B divisions", async () => {
      const corpB = new Corporation({ name: "FreshCorp", seedFunded: true });
      const divB = new Division({ name: "AgriB", corp: corpB, industry: IndustryType.Agriculture });
      corpB.divisions.set(divB.name, divB);
      Player.corporation = corpB;
      const saveBBytes = await getSaveData(true);

      // Simulate Save A having researched "Hi-Tech R&D Laboratory" in the global singleton tree
      IndustryResearchTrees[IndustryType.Agriculture].research("Hi-Tech R&D Laboratory");
      expect(IndustryResearchTrees[IndustryType.Agriculture].researched.has("Hi-Tech R&D Laboratory")).toBe(true);

      // Loading Save B must clear stale Save A global research tree state
      expect(await loadGame(saveBBytes)).toBe(true);
      const reloadedDiv = Player.corporation?.divisions.get("AgriB");
      expect(reloadedDiv).toBeInstanceOf(Division);
      reloadedDiv?.updateResearchTree();
      expect(reloadedDiv?.researched.has("Hi-Tech R&D Laboratory")).toBe(false);
      expect(reloadedDiv?.researched.size).toBe(0);
    });
  });

  describe("Bug 1.2 — Prototype-key ctor crash in GenericReviver.Reviver", () => {
    test("prototype keys like toString, constructor, and valueOf throw JSONReviverError instead of TypeError", () => {
      for (const protoKey of ["toString", "constructor", "valueOf", "hasOwnProperty", "__proto__"]) {
        const raw = JSON.stringify({ ctor: protoKey, data: {} });
        let caught: unknown;
        try {
          JSON.parse(raw, Reviver);
        } catch (err) {
          caught = err;
        }
        expect(caught).toBeInstanceOf(JSONReviverError);
      }
    });
  });

  describe("Bug 1.3 — Null-field reviver crashes in Product, GangMember, and Bladeburner", () => {
    test("Product.jsonReviver survives null cityData, null per-city entry, and null nested containers", () => {
      const p1 = JSON.parse(JSON.stringify({ ctor: "Product", data: { cityData: null } }), Reviver) as Product;
      expect(p1).toBeInstanceOf(Product);
      for (const city of Object.values(CityName)) {
        expect(p1.cityData[city]).toBeDefined();
        expect(Number.isFinite(p1.cityData[city].effectiveRating)).toBe(true);
      }

      const p2 = JSON.parse(
        JSON.stringify({
          ctor: "Product",
          data: {
            cityData: { [CityName.Sector12]: null, [CityName.Aevum]: { effectiveRating: "bad" } },
            stats: null,
            creationJobFactors: null,
            requiredMaterials: null,
            uiMarketPrice: null,
          },
        }),
        Reviver,
      ) as Product;
      expect(p2).toBeInstanceOf(Product);
      expect(p2.cityData[CityName.Sector12]).toBeDefined();
      expect(Number.isFinite(p2.cityData[CityName.Sector12].effectiveRating)).toBe(true);
      expect(p2.cityData[CityName.Aevum].effectiveRating).toBe(0.001);
      expect(p2.stats).toBeDefined();
      expect(p2.creationJobFactors).toBeDefined();
      expect(p2.requiredMaterials).toBeDefined();
      expect(p2.uiMarketPrice).toBeDefined();
      expect(() => JSON.stringify(p2, Replacer)).not.toThrow();
    });

    test("GangMember.jsonReviver survives null or non-array upgrades and augmentations", () => {
      const m1 = JSON.parse(
        JSON.stringify({ ctor: "GangMember", data: { name: "G1", upgrades: null, augmentations: null } }),
        Reviver,
      ) as GangMember;
      expect(m1).toBeInstanceOf(GangMember);
      expect(Array.isArray(m1.upgrades)).toBe(true);
      expect(Array.isArray(m1.augmentations)).toBe(true);

      const m2 = JSON.parse(
        JSON.stringify({
          ctor: "GangMember",
          data: {
            name: "G2",
            upgrades: [null, 42, "Baseball Bat", "Glock 18C"],
            augmentations: [null, "Bionic Arms"],
          },
        }),
        Reviver,
      ) as GangMember;
      expect(m2.upgrades).toEqual(["Baseball Bat", GangMemberUpgradeNameEnum.Malorian]);
      expect(m2.augmentations).toEqual(["Bionic Arms"]);
    });

    test("Bladeburner.jsonReviver survives null skills/cities/logging/logs and non-numeric skill values without throwing", () => {
      const b1 = JSON.parse(
        JSON.stringify({
          ctor: "Bladeburner",
          data: {
            skills: null,
            cities: null,
            city: "NotARealCity",
            logging: null,
            consoleLogs: null,
            consoleHistory: null,
          },
        }),
        Reviver,
      ) as Bladeburner;
      expect(b1).toBeInstanceOf(Bladeburner);
      expect(b1.skills).toBeDefined();
      expect(b1.cities[b1.city]).toBeDefined();
      expect(typeof b1.logging.ops).toBe("boolean");
      expect(Array.isArray(b1.consoleLogs)).toBe(true);
      expect(Array.isArray(b1.consoleHistory)).toBe(true);

      const b2 = JSON.parse(
        JSON.stringify({
          ctor: "Bladeburner",
          data: {
            skills: {
              "Blade's Intuition": "bad",
              Cloak: -5,
              "Short-Circuit": null,
              "Digital Observer": 3,
            },
          },
        }),
        Reviver,
      ) as Bladeburner;
      expect(b2).toBeInstanceOf(Bladeburner);
      expect(b2.getSkillLevel(BladeburnerSkillName.BladesIntuition)).toBe(0);
      expect(b2.getSkillLevel(BladeburnerSkillName.Cloak)).toBe(0);
      expect(b2.getSkillLevel(BladeburnerSkillName.DigitalObserver)).toBe(3);
      for (const mult of Object.values(b2.skillMultipliers)) {
        expect(Number.isFinite(mult)).toBe(true);
      }
    });
  });

  describe("Bug 1.5 — loadAllServers preserves existing AllServers when incoming save contains invalid entry", () => {
    test("failed loadAllServers does not wipe previously valid servers", () => {
      const existingHome = GetServer(SpecialServers.Home);
      const existingN00dles = GetServer("n00dles");
      expect(existingHome).not.toBeNull();
      expect(existingN00dles).not.toBeNull();

      const corruptPayload = JSON.stringify(
        {
          home: new Server({ hostname: "home" }),
          corruptNode: { notAServer: true },
        },
        Replacer,
      );

      expect(() => loadAllServers(corruptPayload)).toThrow();
      expect(GetServer(SpecialServers.Home)).toBe(existingHome);
      expect(GetServer("n00dles")).toBe(existingN00dles);
    });
  });
});
