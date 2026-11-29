import v8 from "node:v8";
import vm from "node:vm";
import {
  AugmentationName,
  BladeburnerMultName,
  CityName,
  CorpEmployeeJob,
  CrimeType,
  GangMemberUpgradeNameEnum,
  IndustryType,
} from "@enums";
import type { GangMemberUpgradeName } from "@nsdefs";
import { Player } from "@player";
import { Bladeburner } from "../../src/Bladeburner/Bladeburner";
import { Corporation } from "../../src/Corporation/Corporation";
import { Division } from "../../src/Corporation/Division";
import { Material } from "../../src/Corporation/Material";
import { Product } from "../../src/Corporation/Product";
import { resetIndustryResearchTrees } from "../../src/Corporation/data/IndustryData";
import { GangMember } from "../../src/Gang/GangMember";
import { killWorkerScript } from "../../src/Netscript/killWorkerScript";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { ScriptDeath } from "../../src/Netscript/ScriptDeath";
import { cancellableWorkerPromise } from "../../src/Netscript/WorkerPromise";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { PlayerObject } from "../../src/PersonObjects/Player/PlayerObject";
import { recalculateNumberOfOwnedSleeves } from "../../src/PersonObjects/Sleeve/SleeveCovenantPurchases";
import { GetServer } from "../../src/Server/AllServers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { Replacer, Reviver } from "../../src/utils/GenericReviver";
import {
  fixDoImportIssue,
  getWorkerScriptAndNS,
  initGameEnvironment,
  setupBasicTestingEnvironment,
} from "../jest/Utilities";

fixDoImportIssue();

type SettlementOutcome =
  | { settled: true; status: "resolved"; value: unknown }
  | { settled: true; status: "rejected"; reason: unknown }
  | { settled: false };

async function observeSettlement(promise: Promise<unknown>): Promise<SettlementOutcome> {
  let state: SettlementOutcome = { settled: false };
  promise.then(
    (value) => {
      state = { settled: true, status: "resolved", value };
    },
    (reason: unknown) => {
      state = { settled: true, status: "rejected", reason };
    },
  );
  for (let i = 0; i < 6; i++) {
    await Promise.resolve();
  }
  return state;
}

function createRegisteredWorker(hostname: string = SpecialServers.Home) {
  const { ws, ns } = getWorkerScriptAndNS(hostname);
  GetServer(hostname)?.runScript(ws.scriptRef);
  workerScripts.set(ws.pid, ws);
  return { ws, ns };
}

function triggerGarbageCollection(): void {
  v8.setFlagsFromString("--expose-gc");
  const gc = vm.runInNewContext("gc") as () => void;
  gc();
}

describe("Audit Wave R5A — Reviver Sanitization, Overflow Saturation & Force-Kill Safety (BUG-1,2,3,4,7a,9,10,11)", () => {
  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    setupBasicTestingEnvironment();
    prestigeWorkerScripts();
    workerScripts.clear();
    resetIndustryResearchTrees();
  });

  afterEach(() => {
    prestigeWorkerScripts();
    workerScripts.clear();
    cancelAllPendingSpawns();
    resetIndustryResearchTrees();
    jest.restoreAllMocks();
  });

  describe("BUG-1 — Material.jsonReviver numeric Export.amount coercion & Division EXPORT defensive formula eval", () => {
    test("Material.jsonReviver validates city, rejects non-finite numbers, and coerces finite numeric amount to string", () => {
      const mat = JSON.parse(
        JSON.stringify({
          ctor: "Material",
          data: {
            name: "Water",
            exports: [
              { division: "DivB", city: CityName.Sector12, amount: 10 },
              { division: "DivB", city: CityName.Sector12, amount: "EPROD" },
              { division: "DivB", city: "NotARealCity", amount: "5" },
              { division: "DivB", city: CityName.Sector12, amount: null },
              { division: "DivB", city: CityName.Sector12, amount: {} },
            ],
          },
        }),
        Reviver,
      ) as Material;

      // Also test non-finite numbers directly via jsonReviver (JSON.stringify turns NaN/Infinity into null)
      const matWithNonFinite = Material.jsonReviver({
        ctor: "Material",
        data: {
          name: "Water",
          exports: [
            { division: "DivB", city: CityName.Sector12, amount: 25 },
            { division: "DivB", city: CityName.Sector12, amount: Number.NaN },
            { division: "DivB", city: CityName.Sector12, amount: Number.POSITIVE_INFINITY },
            { division: "DivB", city: CityName.Sector12, amount: Number.NEGATIVE_INFINITY },
            { division: "DivB", city: "FakeCity", amount: 5 },
          ],
        },
      });

      expect(mat.exports).toStrictEqual([
        { division: "DivB", city: CityName.Sector12, amount: "10" },
        { division: "DivB", city: CityName.Sector12, amount: "EPROD" },
      ]);
      expect(typeof mat.exports[0].amount).toBe("string");

      expect(matWithNonFinite.exports).toStrictEqual([{ division: "DivB", city: CityName.Sector12, amount: "25" }]);
      expect(typeof matWithNonFinite.exports[0].amount).toBe("string");
    });

    test("Division.processMaterials EXPORT state evaluates numeric Export.amount without throwing or opening dialog", () => {
      const dialogSpy = jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => undefined);
      const corp = new Corporation({ name: "ExportCorp", seedFunded: true });
      const divA = new Division({ name: "DivA", corp, industry: IndustryType.Agriculture });
      const divB = new Division({ name: "DivB", corp, industry: IndustryType.Chemical });
      corp.divisions.set(divA.name, divA);
      corp.divisions.set(divB.name, divB);

      const whA = divA.warehouses[CityName.Sector12];
      const whB = divB.warehouses[CityName.Sector12];
      expect(whA).toBeDefined();
      expect(whB).toBeDefined();
      if (!whA || !whB) throw new Error("Expected Sector-12 warehouses");

      whA.size = 100;
      whB.size = 100;
      whA.materials.Plants.stored = 500;
      whB.materials.Plants.stored = 0;
      // Deliberately inject numeric amount directly (simulating legacy/uncoerced runtime Export)
      whA.materials.Plants.exports = [{ division: "DivB", city: CityName.Sector12, amount: 10 as unknown as string }];

      // Advance corp state to EXPORT (nextName === "EXPORT")
      while (corp.state.nextName !== "EXPORT") {
        corp.state.incrementState();
      }
      divA.processMaterials(1, corp);

      expect(dialogSpy).not.toHaveBeenCalled();
      expect(whA.materials.Plants.exportedLastCycle).toBeGreaterThan(0);
      expect(whB.materials.Plants.importAmount).toBeGreaterThan(0);
      expect(whB.materials.Plants.stored).toBeGreaterThan(0);
    });
  });

  describe("BUG-2 — Product.jsonReviver & finishProduct sanitization against unknown materials, partial maps, negative values", () => {
    test("Product.jsonReviver strips unknown/invalid requiredMaterials, rebuilds partial creationJobFactors & uiMarketPrice, clamps effectiveRating >= 0 and numeric fields", () => {
      const prod = Product.jsonReviver({
        ctor: "Product",
        data: {
          name: "BadProd",
          finished: true,
          developmentProgress: 150,
          designInvestment: -100,
          advertisingInvestment: -500,
          markup: -2,
          rating: -10,
          demand: Number.NaN,
          competition: -5,
          size: Number.POSITIVE_INFINITY,
          creationJobFactors: {
            [CorpEmployeeJob.Engineer]: 12,
          },
          requiredMaterials: {
            Plants: 2,
            "Spring Water": 5,
            NotAMaterial: 3,
            Water: -4,
            Ore: Number.NaN,
          },
          uiMarketPrice: {
            [CityName.Aevum]: 123.5,
            [CityName.Sector12]: -10,
          },
          cityData: {
            [CityName.Sector12]: {
              stored: 50,
              productionAmount: 1,
              actualSellAmount: 0,
              effectiveRating: -25,
              productionLimit: null,
              desiredSellAmount: "MAX",
              desiredSellPrice: "MP",
              productionCost: 10,
            },
          },
        },
      });

      expect(prod.requiredMaterials).toStrictEqual({ Plants: 2 });
      expect(Object.hasOwn(prod.requiredMaterials, "Spring Water")).toBe(false);
      expect(Object.hasOwn(prod.requiredMaterials, "NotAMaterial")).toBe(false);

      expect(prod.creationJobFactors).toStrictEqual({
        [CorpEmployeeJob.Operations]: 0,
        [CorpEmployeeJob.Engineer]: 12,
        [CorpEmployeeJob.Business]: 0,
        [CorpEmployeeJob.Management]: 0,
        [CorpEmployeeJob.RandD]: 0,
        total: 0,
      });

      for (const city of Object.values(CityName)) {
        expect(typeof prod.uiMarketPrice[city]).toBe("number");
        expect(Number.isFinite(prod.uiMarketPrice[city])).toBe(true);
        expect(prod.uiMarketPrice[city]).toBeGreaterThanOrEqual(0);
      }
      expect(prod.uiMarketPrice[CityName.Aevum]).toBe(123.5);
      expect(prod.uiMarketPrice[CityName.Sector12]).toBe(0);

      expect(prod.cityData[CityName.Sector12].effectiveRating).toBeGreaterThanOrEqual(0);
      expect(prod.designInvestment).toBe(0);
      expect(prod.advertisingInvestment).toBe(0);
      expect(prod.markup).toBeGreaterThan(0);
      expect(prod.rating).toBe(0);
      expect(prod.demand).toBe(0);
      expect(prod.competition).toBe(0);
      expect(prod.size).toBe(0);
      expect(prod.developmentProgress).toBe(100);

      // Verify Division.processSaleState does not crash on stripped requiredMaterials or produce NaN
      const corp = new Corporation({ name: "ProdCorp", seedFunded: true });
      const div = new Division({ name: "TobaccoDiv", corp, industry: IndustryType.Tobacco });
      const office = div.offices[CityName.Sector12];
      const wh = div.warehouses[CityName.Sector12];
      if (!office || !wh) throw new Error("Expected Sector-12 office & warehouse");
      const rev = div.processSaleState(1, prod, corp, office, wh);
      expect(Number.isFinite(rev)).toBe(true);
      expect(Number.isFinite(prod.cityData[CityName.Sector12].actualSellAmount)).toBe(true);

      // Verify partial creationJobFactors: {} does not cause NaN in createProduct
      const unfinished = Product.jsonReviver({
        ctor: "Product",
        data: {
          name: "InProgress",
          finished: false,
          developmentProgress: 25,
          markup: 0,
          creationJobFactors: {},
        },
      });
      expect(unfinished.markup).toBe(0);
      expect(unfinished.developmentProgress).toBe(25);
      unfinished.createProduct(1, {
        [CorpEmployeeJob.Operations]: 10,
        [CorpEmployeeJob.Engineer]: 10,
        [CorpEmployeeJob.Business]: 10,
        [CorpEmployeeJob.Management]: 10,
        [CorpEmployeeJob.RandD]: 10,
        total: 50,
      });
      for (const factorVal of Object.values(unfinished.creationJobFactors)) {
        expect(Number.isFinite(factorVal)).toBe(true);
      }
      expect(() => JSON.stringify(prod, Replacer)).not.toThrow();
    });

    test("Product.finishProduct guards negative advertisingInvestment and Division.processSaleState guards negative effectiveRating", () => {
      const corp = new Corporation({ name: "AdvCorp", seedFunded: true });
      const div = new Division({ name: "TobaccoDiv", corp, industry: IndustryType.Tobacco });
      div.awareness = 100;
      div.popularity = 80;

      const prod = new Product({
        name: "NegAdv",
        createCity: CityName.Sector12,
        designInvestment: 1e6,
        advertisingInvestment: -1000,
      });
      prod.creationJobFactors = {
        [CorpEmployeeJob.Operations]: 10,
        [CorpEmployeeJob.Engineer]: 10,
        [CorpEmployeeJob.Business]: 10,
        [CorpEmployeeJob.Management]: 10,
        [CorpEmployeeJob.RandD]: 10,
        total: 50,
      };
      prod.finishProduct(div);
      expect(Number.isFinite(prod.demand)).toBe(true);
      expect(Number.isFinite(prod.markup)).toBe(true);

      // Runtime negative effectiveRating directly in Division.processSaleState
      const office = div.offices[CityName.Sector12];
      const wh = div.warehouses[CityName.Sector12];
      if (!office || !wh) throw new Error("Expected Sector-12 office & warehouse");
      prod.cityData[CityName.Sector12].stored = 100;
      prod.cityData[CityName.Sector12].desiredSellAmount = "MAX";
      prod.cityData[CityName.Sector12].desiredSellPrice = "MP";
      prod.cityData[CityName.Sector12].effectiveRating = -10;
      const rev = div.processSaleState(1, prod, corp, office, wh);
      expect(Number.isFinite(rev)).toBe(true);
      expect(Number.isFinite(prod.cityData[CityName.Sector12].actualSellAmount)).toBe(true);
    });
  });

  describe("BUG-3 — Bladeburner.jsonReviver staminaBonus crash & stale global Player maxStamina calculation", () => {
    test("standalone Bladeburner.jsonReviver sanitizes malformed staminaBonus and numeric fields without throwing", () => {
      const bb = Bladeburner.jsonReviver({
        ctor: "Bladeburner",
        data: {
          staminaBonus: "not-a-number",
          stamina: null,
          maxStamina: 0,
          rank: -100,
          skillPoints: Number.NaN,
          storedCycles: -5,
        },
      });
      expect(bb).toBeInstanceOf(Bladeburner);
      expect(bb.staminaBonus).toBe(0);
      expect(bb.rank).toBe(0);
      expect(bb.skillPoints).toBe(0);
      expect(bb.storedCycles).toBe(0);
      expect(Number.isFinite(bb.maxStamina)).toBe(true);
      expect(bb.maxStamina).toBeGreaterThan(0);
      expect(Number.isFinite(bb.stamina)).toBe(true);
      expect(bb.stamina).toBeGreaterThanOrEqual(0);
      expect(bb.stamina).toBeLessThanOrEqual(bb.maxStamina);
    });

    test("PlayerObject.jsonReviver computes Bladeburner maxStamina from the loaded player instead of stale global Player", () => {
      // Pollute stale global Player with enormous agility and stamina multiplier
      Player.exp.agility = 1e12;
      Player.mults.agility = 100;
      Player.mults.bladeburner_max_stamina = 50;
      Player.updateSkillLevels();

      const savedPayload = JSON.stringify({
        ctor: "PlayerObject",
        data: {
          exp: {
            hacking: 0,
            strength: 0,
            defense: 0,
            dexterity: 0,
            agility: 1000,
            charisma: 0,
            intelligence: 0,
          },
          mults: {
            agility: 1,
            bladeburner_max_stamina: 2,
          },
          bladeburner: {
            ctor: "Bladeburner",
            data: {
              staminaBonus: 5,
              stamina: null,
              maxStamina: 0,
            },
          },
        },
      });

      const loadedPlayer = JSON.parse(savedPayload, Reviver) as PlayerObject;
      expect(loadedPlayer.bladeburner).toBeInstanceOf(Bladeburner);
      if (!loadedPlayer.bladeburner) throw new Error("Expected loadedPlayer.bladeburner");

      const expectedBase = Math.pow(loadedPlayer.skills.agility, 0.8);
      const expectedMaxStamina = (expectedBase + 5) * 2;
      const staleGlobalMaxStamina = (Math.pow(Player.skills.agility, 0.8) + 5) * 50;

      expect(loadedPlayer.bladeburner.maxStamina).toBeCloseTo(expectedMaxStamina, 10);
      expect(loadedPlayer.bladeburner.maxStamina).not.toBeCloseTo(staleGlobalMaxStamina, 2);
      expect(loadedPlayer.bladeburner.stamina).toBeCloseTo(expectedMaxStamina, 10);
    });

    test("Bladeburner.calculateMaxStamina guards Infinity * 0 === NaN and supports post-load BitNode recalculation hook", () => {
      const bb = new Bladeburner();
      bb.staminaBonus = Number.MAX_VALUE;
      bb.skillMultipliers[BladeburnerMultName.Stamina] = 2;
      const zeroMultPlayer = new PlayerObject();
      zeroMultPlayer.mults.bladeburner_max_stamina = 0;

      // (baseStamina + Number.MAX_VALUE) * 2 overflows to Infinity; multiplying by 0 must NOT yield NaN -> clampNumber throw
      expect(() => bb.calculateMaxStamina(zeroMultPlayer)).not.toThrow();
      expect(Number.isFinite(bb.maxStamina)).toBe(true);
      expect(bb.maxStamina).toBeGreaterThanOrEqual(1e-9);
      expect(Number.isFinite(bb.stamina)).toBe(true);

      // Post-load BitNode recalculation hook: missing stamina stays marked for post-load BitNode recalc
      const savedPayload = JSON.stringify({
        ctor: "PlayerObject",
        data: {
          exp: { hacking: 0, strength: 0, defense: 0, dexterity: 0, agility: 1000, charisma: 0, intelligence: 0 },
          mults: { agility: 1, bladeburner_max_stamina: 2 },
          bladeburner: {
            ctor: "Bladeburner",
            data: { staminaBonus: 5, stamina: null, maxStamina: 0 },
          },
        },
      });
      const loadedPlayer = JSON.parse(savedPayload, Reviver) as PlayerObject;
      if (!loadedPlayer.bladeburner) throw new Error("Expected loadedPlayer.bladeburner");
      expect(loadedPlayer.bladeburner.needsPostLoadStaminaRecalc()).toBe(true);

      // Simulate cross-BitNode multiplier update changing player's effective agility after reviver
      loadedPlayer.skills.agility = 1000;
      loadedPlayer.bladeburner.recalculatePostLoadStamina(loadedPlayer);
      const expectedPostLoadMax = (Math.pow(1000, 0.8) + 5) * 2;
      expect(loadedPlayer.bladeburner.maxStamina).toBeCloseTo(expectedPostLoadMax, 10);
      expect(loadedPlayer.bladeburner.stamina).toBeCloseTo(expectedPostLoadMax, 10);
      expect(loadedPlayer.bladeburner.needsPostLoadStaminaRecalc()).toBe(false);

      // Valid saved stamina/maxStamina must NOT be disturbed by recalculatePostLoadStamina
      const validBb = Bladeburner.jsonReviver({
        ctor: "Bladeburner",
        data: { staminaBonus: 0, stamina: 42, maxStamina: 100 },
      });
      expect(validBb.needsPostLoadStaminaRecalc()).toBe(false);
      validBb.recalculatePostLoadStamina(loadedPlayer);
      expect(validBb.stamina).toBe(42);
      expect(validBb.maxStamina).toBe(100);
    });
  });

  describe("BUG-4 — GangMember.jsonReviver & ascend() reject unknown/prototype keys in upgrades and augmentations", () => {
    test("GangMember.jsonReviver strips unknown and prototype keys so ascend() never crashes", () => {
      const member = JSON.parse(
        JSON.stringify({
          ctor: "GangMember",
          data: {
            name: "CorruptMember",
            upgrades: ["Baseball Bat", "Glock 18C", "NotARealUpgrade", "toString", "constructor"],
            augmentations: ["Bionic Arms", "NotARealAug", "toString", "constructor", "valueOf"],
          },
        }),
        Reviver,
      ) as GangMember;

      expect(member.upgrades).toStrictEqual(["Baseball Bat", GangMemberUpgradeNameEnum.Malorian]);
      expect(member.augmentations).toStrictEqual(["Bionic Arms"]);
      expect(() => member.ascend()).not.toThrow();
    });

    test("GangMember.ascend() defensively skips unknown/prototype augmentation keys mutated at runtime", () => {
      const member = new GangMember("RuntimeMember");
      member.augmentations.push(
        "Bionic Arms",
        "UnknownAug" as GangMemberUpgradeName,
        "toString" as GangMemberUpgradeName,
      );
      expect(() => member.ascend()).not.toThrow();
      expect(member.str_mult).toBeGreaterThan(1);
    });
  });

  describe("BUG-7a — Division revenue accumulation saturates at Number.MAX_VALUE instead of overflowing to Infinity", () => {
    test("Division.processMaterials, processProducts, and process saturate revenue at Number.MAX_VALUE when multiple items overflow", () => {
      const corp = new Corporation({ name: "OverflowCorp", seedFunded: true });
      const div = new Division({ name: "TobaccoDiv", corp, industry: IndustryType.Tobacco });
      const prod1 = new Product({
        name: "Prod1",
        createCity: CityName.Sector12,
        designInvestment: 1e6,
        advertisingInvestment: 1e6,
      });
      prod1.finished = true;
      const prod2 = new Product({
        name: "Prod2",
        createCity: CityName.Sector12,
        designInvestment: 1e6,
        advertisingInvestment: 1e6,
      });
      prod2.finished = true;
      div.products.set(prod1.name, prod1);
      div.products.set(prod2.name, prod2);

      // Put corp into SALE state
      while (corp.state.nextName !== "SALE") {
        corp.state.incrementState();
      }

      jest.spyOn(div, "processSaleState").mockReturnValue(Number.MAX_VALUE);

      const [matRev] = div.processMaterials(1, corp);
      expect(Number.isFinite(matRev)).toBe(true);
      expect(matRev).toBe(Number.MAX_VALUE);

      const [prodRev] = div.processProducts(1, corp);
      expect(Number.isFinite(prodRev)).toBe(true);
      expect(prodRev).toBe(Number.MAX_VALUE);

      div.thisCycleRevenue = Number.MAX_VALUE;
      div.process(1, corp);
      expect(Number.isFinite(div.thisCycleRevenue)).toBe(true);
      expect(div.thisCycleRevenue).toBe(Number.MAX_VALUE);
    });
  });

  describe("BUG-9 — Grafting.waitForOngoingGrafting, Singularity.getCurrentWork()?.nextCompletion, Sleeve.getTask(i)?.nextCompletion force-kill safety", () => {
    beforeEach(() => {
      Player.sourceFiles.set(4, 3);
      Player.sourceFiles.set(10, 3);
      Player.bitNodeN = 10;
      Player.sleevesFromCovenant = 0;
      recalculateNumberOfOwnedSleeves();
      Player.money = 1e15;
    });

    test("ns.grafting.waitForOngoingGrafting() rejects immediately with ScriptDeath on kill while surviving waiters still resolve", async () => {
      Player.city = CityName.NewTokyo;
      const { ws: wsA, ns: nsA } = createRegisteredWorker(SpecialServers.Home);
      const { ws: wsB, ns: nsB } = createRegisteredWorker(SpecialServers.Home);

      expect(nsA.grafting.graftAugmentation(AugmentationName.BitWire, false)).toBe(true);
      const pA = nsA.grafting.waitForOngoingGrafting();
      const pB = nsB.grafting.waitForOngoingGrafting();

      killWorkerScript(wsA);
      const outcomeA = await observeSettlement(pA);
      expect(outcomeA.settled).toBe(true);
      if (outcomeA.settled && outcomeA.status === "rejected") {
        expect(outcomeA.reason).toBeInstanceOf(ScriptDeath);
      } else {
        throw new Error(`Expected ScriptDeath for killed grafting waiter A, got ${JSON.stringify(outcomeA)}`);
      }
      expect(wsA.activeTimers?.size ?? 0).toBe(0);

      // Surviving waiter B stays pending until work finishes/cancels, then resolves cleanly
      expect((await observeSettlement(pB)).settled).toBe(false);
      Player.finishWork(true);
      const outcomeB = await observeSettlement(pB);
      expect(outcomeB).toStrictEqual({ settled: true, status: "resolved", value: undefined });
      expect(wsB.activeTimers?.size ?? 0).toBe(0);
      killWorkerScript(wsB);
    });

    test("ns.singularity.getCurrentWork()?.nextCompletion cancels lazily on kill without unhandled rejections when unread", async () => {
      const { ws: wsA, ns: nsA } = createRegisteredWorker(SpecialServers.Home);
      const { ws: wsB, ns: nsB } = createRegisteredWorker(SpecialServers.Home);
      const { ws: wsC, ns: nsC } = createRegisteredWorker(SpecialServers.Home);

      nsA.singularity.commitCrime(CrimeType.shoplift, false);

      const workA = nsA.singularity.getCurrentWork();
      const workB = nsB.singularity.getCurrentWork();
      const workC = nsC.singularity.getCurrentWork();
      expect(workA?.type).toBe("CRIME");
      expect(workC?.type).toBe("CRIME");

      // Worker C NEVER reads workC.nextCompletion -> zero active timers registered and no unhandled rejection on kill
      expect(wsC.activeTimers?.size ?? 0).toBe(0);
      const unhandledSpy = jest.fn();
      process.on("unhandledRejection", unhandledSpy);
      try {
        killWorkerScript(wsC);
        await new Promise((r) => setTimeout(r, 20));
        expect(unhandledSpy).not.toHaveBeenCalled();
      } finally {
        process.off("unhandledRejection", unhandledSpy);
      }

      // Worker A reads nextCompletion (verify cached referential equality too) and gets killed
      if (!workA || !workB) throw new Error("Expected active work copies");
      const pA = workA.nextCompletion;
      expect(workA.nextCompletion).toBe(pA);
      const pB = workB.nextCompletion;

      killWorkerScript(wsA);
      const outcomeA = await observeSettlement(pA);
      expect(outcomeA.settled).toBe(true);
      if (outcomeA.settled && outcomeA.status === "rejected") {
        expect(outcomeA.reason).toBeInstanceOf(ScriptDeath);
      } else {
        throw new Error(`Expected ScriptDeath for killed workA.nextCompletion, got ${JSON.stringify(outcomeA)}`);
      }
      expect(wsA.activeTimers?.size ?? 0).toBe(0);

      // Surviving worker B resolves when crime finishes/cancels
      expect((await observeSettlement(pB)).settled).toBe(false);
      Player.finishWork(true);
      const outcomeB = await observeSettlement(pB);
      expect(outcomeB).toStrictEqual({ settled: true, status: "resolved", value: undefined });
      expect(wsB.activeTimers?.size ?? 0).toBe(0);
      killWorkerScript(wsB);
    });

    test("ns.sleeve.getTask(0)?.nextCompletion cancels lazily on kill without unhandled rejections when unread", async () => {
      const { ws: wsA, ns: nsA } = createRegisteredWorker(SpecialServers.Home);
      const { ws: wsB, ns: nsB } = createRegisteredWorker(SpecialServers.Home);
      const { ws: wsC, ns: nsC } = createRegisteredWorker(SpecialServers.Home);

      expect(nsA.sleeve.setToCommitCrime(0, CrimeType.shoplift)).toBe(true);

      const taskA = nsA.sleeve.getTask(0);
      const taskB = nsB.sleeve.getTask(0);
      const taskC = nsC.sleeve.getTask(0);
      expect(taskA?.type).toBe("CRIME");
      expect(taskC?.type).toBe("CRIME");

      // Worker C NEVER reads taskC.nextCompletion -> zero timers and zero unhandled rejections on kill
      expect(wsC.activeTimers?.size ?? 0).toBe(0);
      const unhandledSpy = jest.fn();
      process.on("unhandledRejection", unhandledSpy);
      try {
        killWorkerScript(wsC);
        await new Promise((r) => setTimeout(r, 20));
        expect(unhandledSpy).not.toHaveBeenCalled();
      } finally {
        process.off("unhandledRejection", unhandledSpy);
      }

      if (!taskA || !taskB) throw new Error("Expected active sleeve tasks");
      const pA = taskA.nextCompletion;
      expect(taskA.nextCompletion).toBe(pA);
      const pB = taskB.nextCompletion;

      killWorkerScript(wsA);
      const outcomeA = await observeSettlement(pA);
      expect(outcomeA.settled).toBe(true);
      if (outcomeA.settled && outcomeA.status === "rejected") {
        expect(outcomeA.reason).toBeInstanceOf(ScriptDeath);
      } else {
        throw new Error(`Expected ScriptDeath for killed taskA.nextCompletion, got ${JSON.stringify(outcomeA)}`);
      }
      expect(wsA.activeTimers?.size ?? 0).toBe(0);

      // Surviving worker B resolves when sleeve task stops/completes
      expect((await observeSettlement(pB)).settled).toBe(false);
      Player.sleeves[0].stopWork();
      const outcomeB = await observeSettlement(pB);
      expect(outcomeB).toStrictEqual({ settled: true, status: "resolved", value: undefined });
      expect(wsB.activeTimers?.size ?? 0).toBe(0);
      killWorkerScript(wsB);
    });

    test("ns.tprint(work), JSON.stringify(work), { ...work }, and Object.entries(work) register 0 activeTimers and 0 unhandled rejections while await/Promise.race/Promise.all still cancel with ScriptDeath", async () => {
      const { ws: wsInspect, ns: nsInspect } = createRegisteredWorker(SpecialServers.Home);
      const { ws: wsAwait, ns: nsAwait } = createRegisteredWorker(SpecialServers.Home);
      const { ws: wsRace, ns: nsRace } = createRegisteredWorker(SpecialServers.Home);
      const { ws: wsAll, ns: nsAll } = createRegisteredWorker(SpecialServers.Home);
      const { ws: wsCatch, ns: nsCatch } = createRegisteredWorker(SpecialServers.Home);
      const { ws: wsFinally, ns: nsFinally } = createRegisteredWorker(SpecialServers.Home);

      nsInspect.singularity.commitCrime(CrimeType.shoplift, false);
      expect(nsInspect.sleeve.setToCommitCrime(0, CrimeType.shoplift)).toBe(true);

      let lastWork: ReturnType<typeof nsInspect.singularity.getCurrentWork> = null;
      let lastTask: ReturnType<typeof nsInspect.sleeve.getTask> = null;
      for (let i = 0; i < 50; i++) {
        const work = nsInspect.singularity.getCurrentWork();
        const task = nsInspect.sleeve.getTask(0);
        if (!work || !task) throw new Error("Expected active work and sleeve task");
        expect(work.nextCompletion).toBeInstanceOf(Promise);
        expect(work.nextCompletion).toBe(work.nextCompletion);
        expect(task.nextCompletion).toBeInstanceOf(Promise);
        expect(task.nextCompletion).toBe(task.nextCompletion);

        nsInspect.print(work);
        nsInspect.tprint(work);
        JSON.stringify(work);
        void { ...work };
        Object.entries(work);

        nsInspect.print(task);
        nsInspect.tprint(task);
        JSON.stringify(task);
        void { ...task };
        Object.entries(task);

        lastWork = work;
        lastTask = task;
      }

      // Inspecting/logging/cloning 50 times must leak ZERO activeTimers
      expect(wsInspect.activeTimers?.size ?? 0).toBe(0);

      const unhandledSpy = jest.fn();
      process.on("unhandledRejection", unhandledSpy);
      try {
        killWorkerScript(wsInspect);
        // Even inspecting on an already-dead worker's work/task copy must produce 0 unhandled rejections
        if (lastWork && lastTask) {
          JSON.stringify(lastWork);
          void { ...lastWork };
          JSON.stringify(lastTask);
          void { ...lastTask };
        }
        await new Promise((r) => setTimeout(r, 25));
        expect(unhandledSpy).not.toHaveBeenCalled();
      } finally {
        process.off("unhandledRejection", unhandledSpy);
      }

      // Actually awaiting / racing / chaining BEFORE kill must register and reject immediately with ScriptDeath on kill
      const workAwait = nsAwait.singularity.getCurrentWork();
      const workRace = nsRace.singularity.getCurrentWork();
      const taskAll = nsAll.sleeve.getTask(0);
      const workCatch = nsCatch.singularity.getCurrentWork();
      const taskFinally = nsFinally.sleeve.getTask(0);
      if (!workAwait || !workRace || !taskAll || !workCatch || !taskFinally) {
        throw new Error("Expected active work/task copies");
      }

      let awaitedError: unknown = null;
      const awaitPromise = (async () => {
        try {
          await workAwait.nextCompletion;
        } catch (err: unknown) {
          awaitedError = err;
        }
      })();
      const racePromise = Promise.race([workRace.nextCompletion]);
      const allPromise = Promise.all([taskAll.nextCompletion]);
      let finallyRan = false;
      const catchPromise = workCatch.nextCompletion.catch((err: unknown) => err);
      const finallyPromise = taskFinally.nextCompletion.finally(() => {
        finallyRan = true;
      });
      // Prevent any unhandled rejection if an assertion fails before observeSettlement attaches
      racePromise.catch(() => undefined);
      allPromise.catch(() => undefined);
      finallyPromise.catch(() => undefined);

      // Direct .catch() / .finally() bind synchronously
      expect(wsCatch.activeTimers?.size ?? 0).toBe(1);
      expect(wsFinally.activeTimers?.size ?? 0).toBe(1);

      // Yield once so PromiseResolveThenableJob invokes LazyCancellableWorkerPromise.prototype.then
      await Promise.resolve();

      expect(wsAwait.activeTimers?.size ?? 0).toBe(1);
      expect(wsRace.activeTimers?.size ?? 0).toBe(1);
      expect(wsAll.activeTimers?.size ?? 0).toBe(1);

      killWorkerScript(wsAwait);
      killWorkerScript(wsRace);
      killWorkerScript(wsAll);
      killWorkerScript(wsCatch);
      killWorkerScript(wsFinally);

      await awaitPromise;
      expect(awaitedError).toBeInstanceOf(ScriptDeath);
      expect(wsAwait.activeTimers?.size ?? 0).toBe(0);

      const raceOutcome = await observeSettlement(racePromise);
      expect(raceOutcome.settled).toBe(true);
      if (raceOutcome.settled && raceOutcome.status === "rejected") {
        expect(raceOutcome.reason).toBeInstanceOf(ScriptDeath);
      } else {
        throw new Error(`Expected ScriptDeath from Promise.race, got ${JSON.stringify(raceOutcome)}`);
      }
      expect(wsRace.activeTimers?.size ?? 0).toBe(0);

      const allOutcome = await observeSettlement(allPromise);
      expect(allOutcome.settled).toBe(true);
      if (allOutcome.settled && allOutcome.status === "rejected") {
        expect(allOutcome.reason).toBeInstanceOf(ScriptDeath);
      } else {
        throw new Error(`Expected ScriptDeath from Promise.all, got ${JSON.stringify(allOutcome)}`);
      }
      expect(wsAll.activeTimers?.size ?? 0).toBe(0);

      expect(await catchPromise).toBeInstanceOf(ScriptDeath);
      expect(wsCatch.activeTimers?.size ?? 0).toBe(0);

      const finallyOutcome = await observeSettlement(finallyPromise);
      expect(finallyRan).toBe(true);
      expect(finallyOutcome.settled).toBe(true);
      if (finallyOutcome.settled && finallyOutcome.status === "rejected") {
        expect(finallyOutcome.reason).toBeInstanceOf(ScriptDeath);
      } else {
        throw new Error(`Expected ScriptDeath from .finally(), got ${JSON.stringify(finallyOutcome)}`);
      }
      expect(wsFinally.activeTimers?.size ?? 0).toBe(0);

      Player.finishWork(true);
      Player.sleeves[0].stopWork();
    });
  });

  describe("BUG-10 — cancellableWorkerPromise releases dead WorkerScript closures on long-pending source promises", () => {
    test("killed worker is GC-eligible even while source promise remains pending forever", async () => {
      // Keep source alive for the entire test (simulating a long-pending singleton global promise)
      const neverSettlingSource = new Promise<number>(() => {});

      const createAndKillWrappedWorker = (): WeakRef<object> => {
        const fakeWorker = {
          stopFlag: false,
          exiting: false,
          activeTimers: new Set<() => void>(),
          payload: new Uint8Array(64 * 1024),
        };
        const ref = new WeakRef(fakeWorker);
        const wrapped = cancellableWorkerPromise(fakeWorker as never, neverSettlingSource);
        // Attach a rejection handler that does NOT retain fakeWorker or the ScriptDeath error
        wrapped.then(
          () => undefined,
          () => undefined,
        );
        const cancels = Array.from(fakeWorker.activeTimers);
        fakeWorker.activeTimers.clear();
        fakeWorker.stopFlag = true;
        for (const cancel of cancels) {
          cancel();
        }
        return ref;
      };

      const workerWeakRef = createAndKillWrappedWorker();

      // Drain microtasks and run GC multiple passes to allow collection of any unretained closures
      for (let i = 0; i < 6; i++) {
        await new Promise((r) => setImmediate(r));
        triggerGarbageCollection();
      }

      // Keep neverSettlingSource strongly referenced until AFTER the assertion
      expect(neverSettlingSource).toBeInstanceOf(Promise);
      expect(workerWeakRef.deref()).toBeUndefined();
    });
  });

  describe("BUG-11 — ns.wget() aborts fetch via AbortController and throws ScriptDeath without writing file on kill", () => {
    const originalFetch = globalThis.fetch;

    afterEach(() => {
      globalThis.fetch = originalFetch;
    });

    test("killing a worker awaiting ns.wget() aborts fetch signal, rejects with ScriptDeath, and never writes file", async () => {
      let capturedSignal: AbortSignal | undefined;
      globalThis.fetch = jest.fn((_input: RequestInfo | URL, init?: RequestInit) => {
        capturedSignal = init?.signal ?? undefined;
        return new Promise<Response>((_resolve, reject) => {
          capturedSignal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        });
      }) as typeof fetch;

      const { ws, ns } = createRegisteredWorker(SpecialServers.Home);
      const wgetPromise = ns.wget("https://example.com/test.txt", "wget-aborted.txt");

      expect(capturedSignal).toBeDefined();
      expect(capturedSignal?.aborted).toBe(false);

      killWorkerScript(ws);
      expect(capturedSignal?.aborted).toBe(true);

      const outcome = await observeSettlement(wgetPromise);
      expect(outcome.settled).toBe(true);
      if (outcome.settled && outcome.status === "rejected") {
        expect(outcome.reason).toBeInstanceOf(ScriptDeath);
      } else {
        throw new Error(`Expected ScriptDeath from killed ns.wget(), got ${JSON.stringify(outcome)}`);
      }
      expect(ws.activeTimers?.size ?? 0).toBe(0);
      expect(GetServer(SpecialServers.Home)?.getContentFile("wget-aborted.txt" as never)).toBeNull();
    });

    test("late-resolving fetch that ignores AbortSignal still rejects with ScriptDeath and never writes file after kill", async () => {
      const deferred: { resolve: ((res: Response) => void) | null } = { resolve: null };
      globalThis.fetch = jest.fn(() => {
        return new Promise<Response>((resolve) => {
          deferred.resolve = resolve;
        });
      }) as typeof fetch;

      const { ws, ns } = createRegisteredWorker(SpecialServers.Home);
      const wgetPromise = ns.wget("https://example.com/late.txt", "wget-late.txt");

      killWorkerScript(ws);
      deferred.resolve?.({
        status: 200,
        text: () => Promise.resolve("should-never-be-written"),
      } as Response);

      const outcome = await observeSettlement(wgetPromise);
      expect(outcome.settled).toBe(true);
      if (outcome.settled && outcome.status === "rejected") {
        expect(outcome.reason).toBeInstanceOf(ScriptDeath);
      } else {
        throw new Error(`Expected ScriptDeath for late-resolving wget, got ${JSON.stringify(outcome)}`);
      }
      expect(ws.activeTimers?.size ?? 0).toBe(0);
      expect(GetServer(SpecialServers.Home)?.getContentFile("wget-late.txt" as never)).toBeNull();
    });

    test("killing a worker while awaiting response.text() rejects with ScriptDeath and never writes file", async () => {
      const deferred: { resolve: ((text: string) => void) | null } = { resolve: null };
      globalThis.fetch = jest.fn(() =>
        Promise.resolve({
          status: 200,
          text: () =>
            new Promise<string>((resolve) => {
              deferred.resolve = resolve;
            }),
        } as Response),
      ) as typeof fetch;

      const { ws, ns } = createRegisteredWorker(SpecialServers.Home);
      const wgetPromise = ns.wget("https://example.com/body.txt", "wget-body.txt");

      for (let i = 0; i < 4; i++) {
        await Promise.resolve();
      }
      killWorkerScript(ws);
      deferred.resolve?.("body-after-kill");

      const outcome = await observeSettlement(wgetPromise);
      expect(outcome.settled).toBe(true);
      if (outcome.settled && outcome.status === "rejected") {
        expect(outcome.reason).toBeInstanceOf(ScriptDeath);
      } else {
        throw new Error(`Expected ScriptDeath during response.text(), got ${JSON.stringify(outcome)}`);
      }
      expect(ws.activeTimers?.size ?? 0).toBe(0);
      expect(GetServer(SpecialServers.Home)?.getContentFile("wget-body.txt" as never)).toBeNull();
    });

    test("normal network error returns false and normal 200 writes file and cleans activeTimers", async () => {
      const { ws, ns } = createRegisteredWorker(SpecialServers.Home);

      globalThis.fetch = jest.fn(() => Promise.reject(new TypeError("Network failure"))) as typeof fetch;
      await expect(ns.wget("https://example.com/fail.txt", "wget-fail.txt")).resolves.toBe(false);
      expect(ws.activeTimers?.size ?? 0).toBe(0);
      expect(GetServer(SpecialServers.Home)?.getContentFile("wget-fail.txt" as never)).toBeNull();

      globalThis.fetch = jest.fn(() =>
        Promise.resolve({
          status: 200,
          text: () => Promise.resolve("hello-wget"),
        } as Response),
      ) as typeof fetch;
      await expect(ns.wget("https://example.com/ok.txt", "wget-ok.txt")).resolves.toBe(true);
      expect(ws.activeTimers?.size ?? 0).toBe(0);
      expect(GetServer(SpecialServers.Home)?.getContentFile("wget-ok.txt" as never)?.content).toBe("hello-wget");

      killWorkerScript(ws);
    });
  });
});
