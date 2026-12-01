import { BladeburnerMultName, BladeburnerSkillName } from "@enums";
import { Player } from "@player";
import { jest } from "@jest/globals";
import { Aliases, GlobalAliases } from "../../src/Alias";
import { BitNodeMultipliers, replaceCurrentNodeMults } from "../../src/BitNode/BitNodeMultipliers";
import { Bladeburner } from "../../src/Bladeburner/Bladeburner";
import { CONSTANTS } from "../../src/Constants";
import { HacknetServer } from "../../src/Hacknet/HacknetServer";
import { JsonSchemaValidator } from "../../src/JsonSchema/JsonSchemaValidator";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { PlayerObject } from "../../src/PersonObjects/Player/PlayerObject";
import { assertBitburnerSaveObjectType, getSaveData, loadGame } from "../../src/SaveObject";
import { AddToAllServers, GetServerOrThrow } from "../../src/Server/AllServers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Server } from "../../src/Server/Server";
import { Settings } from "../../src/Settings/Settings";
import { loadSettings } from "../../src/Settings/SettingsUtils";
import { defaultStyles } from "../../src/Themes/Styles";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { Replacer, Reviver } from "../../src/utils/GenericReviver";
import { decodeSaveData, encodeJsonSaveString } from "../../src/utils/SaveDataUtils";
import { fixDoImportIssue, getNS, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

interface RawSaveEnvelope {
  ctor: string;
  data: Record<string, unknown>;
}

async function createMutableSaveEnvelope(): Promise<RawSaveEnvelope> {
  const raw = await getSaveData(true);
  const decoded = await decodeSaveData(raw);
  return JSON.parse(decoded) as RawSaveEnvelope;
}

describe("Wave Q15-2: Legacy Save Import Crashes & Reviver Sanitization (C1-1, C1-2, C1-4, C1-5)", () => {
  let savedSettings: typeof Settings | null = null;

  beforeAll(() => {
    savedSettings = structuredClone(Settings);
    initGameEnvironment();
  });

  beforeEach(() => {
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    Settings.SuppressLoadPopups = true;
    replaceCurrentNodeMults(new BitNodeMultipliers());
    setupBasicTestingEnvironment();
    prestigeWorkerScripts();
    workerScripts.clear();
    cancelAllPendingSpawns();
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
  });

  afterEach(() => {
    prestigeWorkerScripts();
    workerScripts.clear();
    cancelAllPendingSpawns();
    replaceCurrentNodeMults(new BitNodeMultipliers());
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    jest.restoreAllMocks();
  });

  test("C1-1: Pre-v0.25.0 legacy saves missing GlobalAliasesSave or AliasesSave load cleanly while non-string values still throw", async () => {
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});

    // 1. Raw unrevived save data object (e.g. getParsedSaveData().data) missing GlobalAliasesSave / AliasesSave
    const legacyNoGlobal = await createMutableSaveEnvelope();
    delete legacyNoGlobal.data.GlobalAliasesSave;
    legacyNoGlobal.data.VersionSave = JSON.stringify(CONSTANTS.VersionNumber);
    expect(() => assertBitburnerSaveObjectType({ ...legacyNoGlobal.data })).not.toThrow();

    // Plain legacy base64 save without ctor wrapper and missing GlobalAliasesSave (pre-v0.25.0)
    Aliases.set("staleLocal", "ls");
    GlobalAliases.set("staleGlobal", "ps");
    const plainNoGlobalB64 = Buffer.from(JSON.stringify(legacyNoGlobal.data), "utf-8").toString("base64");
    const loadedPlainNoGlobal = await loadGame(plainNoGlobalB64);
    expect(loadedPlainNoGlobal).toBe(true);
    expect(GlobalAliases.size).toBe(0);

    // 2. Plain legacy base64 save missing BOTH AliasesSave and GlobalAliasesSave
    const legacyNoAliases = await createMutableSaveEnvelope();
    delete legacyNoAliases.data.AliasesSave;
    delete legacyNoAliases.data.GlobalAliasesSave;
    legacyNoAliases.data.VersionSave = JSON.stringify(CONSTANTS.VersionNumber);
    expect(() => assertBitburnerSaveObjectType({ ...legacyNoAliases.data })).not.toThrow();

    Aliases.set("staleLocal2", "ls");
    GlobalAliases.set("staleGlobal2", "ps");

    const plainNoAliasesB64 = Buffer.from(JSON.stringify(legacyNoAliases.data), "utf-8").toString("base64");
    const loadedPlainNoAliases = await loadGame(plainNoAliasesB64);
    expect(loadedPlainNoAliases).toBe(true);
    expect(Aliases.size).toBe(0);
    expect(GlobalAliases.size).toBe(0);

    // 3. BitburnerSaveObject envelope missing both keys also loads cleanly
    const loadedEnvelopeNoAliases = await loadGame(await encodeJsonSaveString(JSON.stringify(legacyNoAliases)));
    expect(loadedEnvelopeNoAliases).toBe(true);

    // 4. Present non-string AliasesSave / GlobalAliasesSave must STILL be rejected
    for (const key of ["AliasesSave", "GlobalAliasesSave"] as const) {
      for (const badVal of [123, null, {}]) {
        const badSaveObj: Record<string, unknown> = {
          PlayerSave: "",
          AllServersSave: "",
          CompaniesSave: "",
          FactionsSave: "",
          AliasesSave: "",
          GlobalAliasesSave: "",
          StaneksGiftSave: "",
          StockMarketSave: "",
        };
        badSaveObj[key] = badVal;
        expect(() => assertBitburnerSaveObjectType(badSaveObj)).toThrow(
          `Save data contains invalid data. Value of ${key} is not a string.`,
        );
      }
    }

    expect(warnSpy).toHaveBeenCalled();
  });

  test("C1-2: Player.purchasedServers normalizes unpaired UTF-16 surrogates, deduplicates, and reconciles against AllServers on load", async () => {
    // 1. Direct PlayerObject.jsonReviver normalization (.toWellFormed + order-preserving dedup)
    const rawPlayerJson = JSON.stringify(Player, Replacer);
    const parsedPlayer = JSON.parse(rawPlayerJson) as { ctor: string; data: Record<string, unknown> };
    parsedPlayer.data.purchasedServers = ["pserv-\ud800", "pserv-\ufffd", "pserv-ok", "pserv-ok", 42, null];
    const revivedPlayer = JSON.parse(JSON.stringify(parsedPlayer), Reviver) as PlayerObject;
    expect(revivedPlayer.purchasedServers).toStrictEqual(["pserv-\ufffd", "pserv-ok"]);

    // 2. Full loadGame() reconciliation: ghost, IP alias, home, NPC server, HacknetServer, and unpaired surrogate
    Player.money = 1e12;
    const nsBefore = getNS();
    const goodName = nsBefore.cloud.purchaseServer("pserv-good", 16);
    expect(goodName).toBe("pserv-good");
    const goodServer = GetServerOrThrow("pserv-good");
    const goodIp = goodServer.ip;

    // Add a purchased server with unpaired UTF-16 surrogate (like legacy saves before commitAllServers normalization)
    const illFormedName = "pserv-\ud800";
    const illFormedServer = new Server({
      hostname: illFormedName,
      maxRam: 16,
      purchasedByPlayer: true,
      adminRights: true,
    });
    AddToAllServers(illFormedServer);
    const home = GetServerOrThrow(SpecialServers.Home);
    home.serversOnNetwork.push(illFormedName);
    illFormedServer.serversOnNetwork.push(SpecialServers.Home);

    // Add a real HacknetServer so we verify it is NOT kept in Player.purchasedServers
    const hacknetServer = new HacknetServer({ hostname: "hacknet-server-0", adminRights: true });
    AddToAllServers(hacknetServer);

    const envelope = await createMutableSaveEnvelope();
    envelope.data.VersionSave = JSON.stringify(CONSTANTS.VersionNumber);
    const playerSave = JSON.parse(envelope.data.PlayerSave as string) as {
      ctor: string;
      data: Record<string, unknown>;
    };
    playerSave.data.purchasedServers = [
      "pserv-deleted-ghost",
      goodIp,
      "pserv-good",
      SpecialServers.Home,
      "n00dles",
      "hacknet-server-0",
      illFormedName,
      "pserv-\ufffd",
    ];
    envelope.data.PlayerSave = JSON.stringify(playerSave);

    const loaded = await loadGame(await encodeJsonSaveString(JSON.stringify(envelope)));
    expect(loaded).toBe(true);

    // Ghost, home, n00dles, HacknetServer dropped; IP canonicalized to hostname; unpaired surrogate normalized; deduped
    expect(Player.purchasedServers).toStrictEqual(["pserv-good", "pserv-\ufffd"]);

    const nsAfter = getNS();
    expect(() => nsAfter.cloud.getServerNames()).not.toThrow();
    expect(nsAfter.cloud.getServerNames()).toStrictEqual(["pserv-good", "pserv-\ufffd"]);
  });

  test("C1-4: StylesSchema rejects zero and negative lineHeight/fontSize/tailFontSize and loadSettings falls back to defaultStyles", () => {
    const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});

    for (const key of ["lineHeight", "fontSize", "tailFontSize"] as const) {
      for (const badVal of [0, -0, -0.01, -14]) {
        const candidate = { ...defaultStyles, [key]: badVal };
        expect(JsonSchemaValidator.Styles(candidate)).toBe(false);
      }
    }

    // Valid positive styles remain accepted
    expect(JsonSchemaValidator.Styles({ lineHeight: 0.5, fontSize: 1, tailFontSize: 1 })).toBe(true);
    expect(JsonSchemaValidator.Styles({ ...defaultStyles })).toBe(true);

    // Corrupted settings save falls back cleanly to defaultStyles
    loadSettings(
      JSON.stringify({
        styles: {
          lineHeight: 0,
          fontSize: -14,
          tailFontSize: 0,
          fontFamily: "monospace",
        },
      }),
    );
    expect(Settings.styles).toStrictEqual(defaultStyles);
    expect(errSpy).toHaveBeenCalled();
  });

  test("C1-5: Bladeburner.jsonReviver floors fractional skills, drops <= 0, and caps levels at skill.maxLvl", async () => {
    const bb = new Bladeburner();
    const rawBb = JSON.parse(JSON.stringify(bb, Replacer)) as { ctor: string; data: Record<string, unknown> };
    rawBb.data.skills = {
      [BladeburnerSkillName.Overclock]: 150,
      [BladeburnerSkillName.Cloak]: 2.9,
      [BladeburnerSkillName.Tracer]: 0.5,
      [BladeburnerSkillName.BladesIntuition]: 1000,
      [BladeburnerSkillName.Hyperdrive]: 500.7,
      [BladeburnerSkillName.Reaper]: -10,
      [BladeburnerSkillName.ShortCircuit]: 0,
    };

    const revived = JSON.parse(JSON.stringify(rawBb), Reviver) as Bladeburner;
    expect(revived.skills[BladeburnerSkillName.Overclock]).toBe(90);
    expect(revived.skills[BladeburnerSkillName.Cloak]).toBe(2);
    expect(Object.hasOwn(revived.skills, BladeburnerSkillName.Tracer)).toBe(false);
    expect(revived.skills[BladeburnerSkillName.BladesIntuition]).toBe(1000);
    expect(revived.skills[BladeburnerSkillName.Hyperdrive]).toBe(500);
    expect(Object.hasOwn(revived.skills, BladeburnerSkillName.Reaper)).toBe(false);
    expect(Object.hasOwn(revived.skills, BladeburnerSkillName.ShortCircuit)).toBe(false);

    // Overclock clamped to 90 keeps ActionTime multiplier strictly positive (0.1), never <= 0
    expect(revived.getSkillMult(BladeburnerMultName.ActionTime)).toBeCloseTo(0.1, 10);

    // Verify full save/load round-trip preserves clamped skills cleanly
    Player.startBladeburner();
    const envelope = await createMutableSaveEnvelope();
    envelope.data.VersionSave = JSON.stringify(CONSTANTS.VersionNumber);
    const playerSave = JSON.parse(envelope.data.PlayerSave as string) as {
      ctor: string;
      data: Record<string, unknown>;
    };
    playerSave.data.bladeburner = rawBb;
    envelope.data.PlayerSave = JSON.stringify(playerSave);

    const loaded = await loadGame(await encodeJsonSaveString(JSON.stringify(envelope)));
    expect(loaded).toBe(true);
    expect(Player.bladeburner?.skills[BladeburnerSkillName.Overclock]).toBe(90);
    expect(Player.bladeburner?.getSkillMult(BladeburnerMultName.ActionTime)).toBeCloseTo(0.1, 10);
  });
});
