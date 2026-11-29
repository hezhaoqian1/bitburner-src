import { jest } from "@jest/globals";
import {
  BladeburnerActionType,
  BladeburnerGeneralActionName,
  BladeburnerOperationName,
  CityName,
  CrimeType,
  LocationName,
  UniversityClassType,
} from "@enums";
import { Player, setPlayer } from "../../src/Player";
import { PlayerObject } from "../../src/PersonObjects/Player/PlayerObject";
import { AllGangs, resetGangs } from "../../src/Gang/AllGangs";
import { Gang } from "../../src/Gang/Gang";
import { GangMember } from "../../src/Gang/GangMember";
import { Bladeburner } from "../../src/Bladeburner/Bladeburner";
import { City } from "../../src/Bladeburner/City";
import { Sleeve } from "../../src/PersonObjects/Sleeve/Sleeve";
import { SleeveClassWork } from "../../src/PersonObjects/Sleeve/Work/SleeveClassWork";
import { SleeveCrimeWork } from "../../src/PersonObjects/Sleeve/Work/SleeveCrimeWork";
import { SleeveBladeburnerWork } from "../../src/PersonObjects/Sleeve/Work/SleeveBladeburnerWork";
import { AddToAllServers, GetServer, parseAllServersSave, prestigeAllServers } from "../../src/Server/AllServers";
import { Server } from "../../src/Server/Server";
import { HacknetServer } from "../../src/Hacknet/HacknetServer";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Script } from "../../src/Script/Script";
import type { ScriptFilePath } from "../../src/Paths/ScriptFilePath";
import type { IPAddress } from "../../src/Types/strings";
import { Factions, loadFactions } from "../../src/Faction/Factions";
import { getSaveData, loadGame } from "../../src/SaveObject";
import { Reviver, Replacer } from "../../src/utils/GenericReviver";
import { decodeSaveData, encodeJsonSaveString } from "../../src/utils/SaveDataUtils";
import { cancelAllPendingSpawns, registerPendingSpawn, scheduleSafeTimeout } from "../../src/Netscript/SafeTimeout";
import { LogBoxClearEvents } from "../../src/ui/React/LogBoxManager";

describe("Audit Wave Q1 — Old Save Import & Subsystem Reviver Hardening", () => {
  beforeEach(() => {
    resetGangs();
    setPlayer(new PlayerObject());
    Player.init();
    loadFactions("{}", Player);
    prestigeAllServers();
    const home = new Server({
      hostname: SpecialServers.Home,
      maxRam: 64,
      adminRights: true,
      purchasedByPlayer: true,
    });
    const n00dles = new Server({
      hostname: "n00dles",
      maxRam: 4,
      adminRights: true,
    });
    AddToAllServers(home);
    AddToAllServers(n00dles);
    Player.currentServer = SpecialServers.Home;
  });

  afterEach(() => {
    cancelAllPendingSpawns();
    jest.restoreAllMocks();
  });

  test("Q1-1: Gang.jsonReviver recovers invalid facName, corrupt members, null/0/negative respect & wanted, and NaN storedCycles", () => {
    const rawCorruptGang = JSON.stringify(
      {
        ctor: "Gang",
        data: {
          facName: "NotARealFaction",
          members: [null, {}, "bad", new GangMember("alice")],
          respect: null,
          wanted: null,
          storedCycles: null,
          storedTerritoryAndPowerCycles: "bad",
          territoryClashChance: 5,
          respectGainRate: null,
          wantedGainRate: null,
          moneyGainRate: null,
        },
      },
      Replacer,
    );

    const revived = JSON.parse(rawCorruptGang, Reviver) as Gang;
    expect(revived).toBeInstanceOf(Gang);
    expect(Object.hasOwn(AllGangs, revived.facName)).toBe(true);
    expect(() => revived.getPower()).not.toThrow();
    expect(() => revived.getTerritory()).not.toThrow();
    expect(Number.isFinite(revived.getPower())).toBe(true);
    expect(Number.isFinite(revived.getTerritory())).toBe(true);
    expect(revived.members).toHaveLength(1);
    expect(revived.members[0]).toBeInstanceOf(GangMember);
    expect(revived.members[0].name).toBe("alice");
    expect(revived.respect).toBeGreaterThanOrEqual(1);
    expect(revived.wanted).toBeGreaterThanOrEqual(1);
    expect(Number.isFinite(revived.getWantedPenalty())).toBe(true);
    expect(Number.isFinite(revived.getDiscount())).toBe(true);
    expect(revived.storedCycles).toBe(0);
    expect(revived.storedTerritoryAndPowerCycles).toBe(0);
    expect(revived.territoryClashChance).toBe(1);

    // 0/0, non-number/null, Infinity, and negative respect/wanted must not produce NaN or Infinity
    revived.respect = 0;
    revived.wanted = 0;
    expect(Number.isFinite(revived.getWantedPenalty())).toBe(true);
    revived.respect = null as unknown as number;
    revived.wanted = 10;
    expect(revived.getWantedPenalty()).toBe(0);
    revived.respect = Infinity;
    expect(Number.isFinite(revived.getDiscount())).toBe(true);
    revived.respect = -50;
    revived.wanted = 10;
    expect(Number.isFinite(revived.getDiscount())).toBe(true);
    AllGangs[revived.facName] = { power: Number.NaN, territory: Number.POSITIVE_INFINITY };
    expect(revived.getPower()).toBe(1);
    expect(revived.getTerritory()).toBe(0);
    resetGangs();

    // Process ticks cleanly without NaN poisoning
    revived.respect = 10;
    revived.wanted = 5;
    revived.members[0].task = "Mug People";
    expect(() => revived.process(10)).not.toThrow();
    expect(Number.isFinite(revived.respect)).toBe(true);
    expect(Number.isFinite(revived.wanted)).toBe(true);
    expect(Number.isFinite(Player.money)).toBe(true);
    expect(Number.isFinite(Factions[revived.facName].playerReputation)).toBe(true);
  });

  test("Q1-2: Bladeburner.jsonReviver migrates pre-v2.6.1 automateActionHigh/Low when idle, rejects bogus actions, and City.jsonReviver sanitizes null/NaN fields", () => {
    const rawPre261Idle = JSON.stringify({
      ctor: "Bladeburner",
      data: {
        action: null,
        automateEnabled: true,
        stamina: 100,
        maxStamina: 100,
        automateThreshHigh: 50,
        automateThreshLow: 10,
        automateActionHigh: {
          ctor: "ActionIdentifier",
          data: { type: 2, name: BladeburnerOperationName.Investigation },
        },
        automateActionLow: {
          ctor: "ActionIdentifier",
          data: { type: 0, name: BladeburnerGeneralActionName.FieldAnalysis },
        },
        cities: {
          [CityName.Sector12]: {
            ctor: "City",
            data: { name: "InvalidCity", pop: null, popEst: "bad", comms: -5, chaos: null },
          },
          [CityName.Volhaven]: {
            ctor: "City",
            data: { name: "InvalidCity", pop: 123, popEst: 123, comms: 5, chaos: 1 },
          },
        },
      },
    });

    const bb = JSON.parse(rawPre261Idle, Reviver) as Bladeburner;
    expect(bb.automateActionHigh).toStrictEqual({
      type: BladeburnerActionType.Operation,
      name: BladeburnerOperationName.Investigation,
    });
    expect(bb.automateActionLow).toStrictEqual({
      type: BladeburnerActionType.General,
      name: BladeburnerGeneralActionName.FieldAnalysis,
    });

    // City reviver must sanitize invalid name/fields and Bladeburner must reconcile city.name with its map key
    const sector12 = bb.cities[CityName.Sector12];
    expect(sector12).toBeInstanceOf(City);
    expect(sector12.name).toBe(CityName.Sector12);
    expect(bb.cities[CityName.Volhaven].name).toBe(CityName.Volhaven);
    expect(bb.cities[CityName.Volhaven].pop).toBe(123);
    expect(Number.isFinite(sector12.pop) && sector12.pop >= 0).toBe(true);
    expect(Number.isFinite(sector12.popEst) && sector12.popEst >= 0).toBe(true);
    expect(Number.isFinite(sector12.comms) && sector12.comms >= 0).toBe(true);
    expect(Number.isFinite(sector12.chaos) && sector12.chaos >= 0).toBe(true);

    // First process tick must NOT throw getAvailability on undefined
    bb.operations[BladeburnerOperationName.Investigation].count = 5;
    bb.storeCycles(5);
    expect(() => bb.process()).not.toThrow();

    // Bogus non-numeric action must be cleared to null so processAction does not throw
    const rawBogusAction = JSON.stringify({
      ctor: "Bladeburner",
      data: {
        action: { type: "InvalidType", name: "TotallyBogusAction" },
        stamina: 100,
        maxStamina: 100,
      },
    });
    const bbBogus = JSON.parse(rawBogusAction, Reviver) as Bladeburner;
    expect(bbBogus.action).toBeNull();
    bbBogus.storeCycles(5);
    expect(() => bbBogus.process()).not.toThrow();
  });

  test("Q1-3: parseAllServersSave requires home Server and loadGame falls back invalid/empty Player.currentServer to home", async () => {
    // 1. AllServersSave lacking "home", or clobbering "home" via duplicate hostname or IP, must be rejected atomically when requireHome=true (used by loadGame)
    const n00dlesOnly = JSON.stringify(
      { n00dles: new Server({ hostname: "n00dles", maxRam: 4, adminRights: true }) },
      Replacer,
    );
    expect(() => parseAllServersSave(n00dlesOnly, true)).toThrow(/home/i);

    const clobberByHostname = JSON.stringify(
      {
        home: new Server({ hostname: SpecialServers.Home, ip: "1.1.1.1" as IPAddress, maxRam: 64, adminRights: true }),
        evil: Object.assign(new HacknetServer({ hostname: "hacknet-0" }), {
          hostname: SpecialServers.Home,
          ip: "2.2.2.2" as IPAddress,
        }),
      },
      Replacer,
    );
    expect(() => parseAllServersSave(clobberByHostname, true)).toThrow(/home/i);

    const clobberByIp = JSON.stringify(
      {
        home: new Server({ hostname: SpecialServers.Home, ip: "1.1.1.1" as IPAddress, maxRam: 64, adminRights: true }),
        evil: Object.assign(new HacknetServer({ hostname: "hacknet-0" }), { ip: SpecialServers.Home }),
      },
      Replacer,
    );
    expect(() => parseAllServersSave(clobberByIp, true)).toThrow(/home/i);
    expect(GetServer(SpecialServers.Home)).not.toBeNull();

    // 2. Save with empty or non-existent Player.currentServer must fall back to "home"
    const baseSave = await getSaveData(true);
    const decoded = JSON.parse(await decodeSaveData(baseSave)) as {
      ctor: string;
      data: { PlayerSave: string; AllServersSave: string; VersionSave: string };
    };
    const parsedPlayer = JSON.parse(decoded.data.PlayerSave) as {
      ctor: string;
      data: Record<string, unknown>;
    };
    parsedPlayer.data.currentServer = "ghost-deleted-server";
    decoded.data.PlayerSave = JSON.stringify(parsedPlayer);

    const encodedGhost = await encodeJsonSaveString(JSON.stringify(decoded));
    expect(await loadGame(encodedGhost)).toBe(true);
    expect(Player.currentServer).toBe(SpecialServers.Home);
    expect(() => Player.getCurrentServer()).not.toThrow();
    expect(Player.getCurrentServer().hostname).toBe(SpecialServers.Home);

    // 3. Also verify omitted/empty currentServer falls back to "home"
    delete parsedPlayer.data.currentServer;
    decoded.data.PlayerSave = JSON.stringify(parsedPlayer);
    const encodedEmpty = await encodeJsonSaveString(JSON.stringify(decoded));
    expect(await loadGame(encodedEmpty)).toBe(true);
    expect(Player.currentServer).toBe(SpecialServers.Home);
    expect(() => Player.getCurrentServer()).not.toThrow();
  });

  test("Q1-4: SleeveClassWork, SleeveCrimeWork, and SleeveBladeburnerWork revivers block prototype-chain keys and non-sleeve Bladeburner actions", () => {
    const sleeve = new Sleeve();
    Player.bladeburner = new Bladeburner();
    Player.bladeburner.operations[BladeburnerOperationName.Investigation].count = 5;

    // 1. SleeveClassWork with prototype keys ("toString", "constructor")
    const classWork = JSON.parse(
      JSON.stringify({
        ctor: "SleeveClassWork",
        data: { classType: "toString", location: "constructor" },
      }),
      Reviver,
    ) as SleeveClassWork;
    expect(classWork).toBeInstanceOf(SleeveClassWork);
    expect(classWork.classType).toBe(UniversityClassType.computerScience);
    expect(classWork.location).toBe(LocationName.Sector12RothmanUniversity);
    expect(() => classWork.process(sleeve, 5)).not.toThrow();

    // 2. SleeveCrimeWork with prototype key ("toString") & NaN cyclesWorked
    const crimeWork = JSON.parse(
      JSON.stringify({
        ctor: "SleeveCrimeWork",
        data: { crimeType: "toString", cyclesWorked: null, tasksCompleted: -3 },
      }),
      Reviver,
    ) as SleeveCrimeWork;
    expect(crimeWork).toBeInstanceOf(SleeveCrimeWork);
    expect(crimeWork.crimeType).toBe(CrimeType.shoplift);
    expect(crimeWork.cyclesWorked).toBe(0);
    expect(crimeWork.tasksCompleted).toBe(0);
    expect(() => crimeWork.process(sleeve, 20)).not.toThrow();

    // 3. SleeveBladeburnerWork with Operation / BlackOp / InciteViolence must become null (invalidWork)
    for (const disallowedAction of [
      { type: BladeburnerActionType.Operation, name: BladeburnerOperationName.Investigation },
      { type: BladeburnerActionType.BlackOp, name: "Operation Typhoon" },
      { type: BladeburnerActionType.General, name: BladeburnerGeneralActionName.InciteViolence },
    ]) {
      const revivedWork = JSON.parse(
        JSON.stringify({
          ctor: "SleeveBladeburnerWork",
          data: { actionId: disallowedAction },
        }),
        Reviver,
      ) as SleeveBladeburnerWork | null;
      expect(revivedWork).toBeNull();
    }

    // Valid Sleeve Bladeburner action (Field Analysis / Contract) still revives cleanly
    const validBbWork = JSON.parse(
      JSON.stringify({
        ctor: "SleeveBladeburnerWork",
        data: {
          actionId: { type: BladeburnerActionType.General, name: BladeburnerGeneralActionName.FieldAnalysis },
          cyclesWorked: null,
          tasksCompleted: "bad",
        },
      }),
      Reviver,
    ) as SleeveBladeburnerWork;
    expect(validBbWork).toBeInstanceOf(SleeveBladeburnerWork);
    expect(validBbWork.cyclesWorked).toBe(0);
    expect(validBbWork.tasksCompleted).toBe(0);
  });

  test("Q1-5: Pre-v0.20.0 save with VersionSave: '' executes legacy migrations, and loadGame emits LogBoxClearEvents & cancels pending spawns", async () => {
    const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});

    // Set up a pending delayed spawn and a LogBoxClearEvents listener before loadGame
    let spawnFired = false;
    const handle = scheduleSafeTimeout(() => {
      spawnFired = true;
    }, 5000);
    registerPendingSpawn(handle.cancel, SpecialServers.Home);
    let logBoxCleared = 0;
    const unsubLogBox = LogBoxClearEvents.subscribe(() => {
      logBoxCleared++;
    });

    try {
      const home = GetServer(SpecialServers.Home);
      if (!home) throw new Error("Expected home server");
      const legacyScript = new Script(
        "legacy-stock.js" as ScriptFilePath,
        'export async function main(ns) { ns.tprint(getStockPrice("ECP")); }',
        SpecialServers.Home,
      );
      home.scripts.set(legacyScript.filename, legacyScript);

      const baseSave = await getSaveData(true);
      const decoded = JSON.parse(await decodeSaveData(baseSave)) as {
        ctor: string;
        data: { PlayerSave: string; VersionSave: string };
      };
      // Simulate pre-v0.20.0 save where VersionSave is empty string ""
      decoded.data.VersionSave = "";

      const encoded = await encodeJsonSaveString(JSON.stringify(decoded));
      expect(await loadGame(encoded)).toBe(true);

      // 1. Legacy ver < "0.58.0" migration must have converted getStockPrice -> stock.getPrice
      const reloadedHome = GetServer(SpecialServers.Home);
      const migratedScript = reloadedHome?.scripts.get("legacy-stock.js" as ScriptFilePath);
      expect(migratedScript).toBeDefined();
      expect(migratedScript?.code).toContain("stock.getPrice");

      // 2. loadGame must have emitted LogBoxClearEvents and cancelled pending spawns
      expect(logBoxCleared).toBeGreaterThanOrEqual(1);
      expect(handle.getTimeoutId()).toBeNull();
      expect(spawnFired).toBe(false);
    } finally {
      unsubLogBox();
      handle.cancel();
      errSpy.mockRestore();
      warnSpy.mockRestore();
    }
  });
});
