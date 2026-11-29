import { CodingContractName, CompletedProgramName, LiteratureName } from "@enums";
import { CodingContract } from "../../src/CodingContract/Contract";
import { MAX_NET_DEPTH, ModelIds, NET_WIDTH } from "../../src/DarkNet/Enums";
import { clearDarknet, loadDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { validateDarknetNetwork } from "../../src/DarkNet/controllers/NetworkMovement";
import { getAuthResult } from "../../src/DarkNet/effects/authentication";
import { applyRamBlocks } from "../../src/DarkNet/effects/ramblock";
import { getServerState } from "../../src/DarkNet/models/DarknetState";
import { populateServerLogsWithNoise } from "../../src/DarkNet/models/packetSniffing";
import { HacknetServer } from "../../src/Hacknet/HacknetServer";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { loadAllRunningScripts, prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { root } from "../../src/Paths/Directory";
import { removeDirectoryFromPath } from "../../src/Paths/FilePath";
import type { CacheFilePath } from "../../src/Paths/CacheFilePath";
import type { ProgramFilePath } from "../../src/Paths/ProgramFilePath";
import type { ScriptFilePath } from "../../src/Paths/ScriptFilePath";
import type { TextFilePath } from "../../src/Paths/TextFilePath";
import { RunningScript } from "../../src/Script/RunningScript";
import { Script } from "../../src/Script/Script";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import {
  GetAllServers,
  GetReachableServer,
  GetServerOrThrow,
  connectServers,
  disconnectServers,
  loadAllServers,
  saveAllServers,
} from "../../src/Server/AllServers";
import { BaseServer } from "../../src/Server/BaseServer";
import { DarknetServer } from "../../src/Server/DarknetServer";
import { Server } from "../../src/Server/Server";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Settings } from "../../src/Settings/Settings";
import { TextFile } from "../../src/TextFile";
import { JSONMap } from "../../src/Types/Jsonable";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import { UIEventEmitter, UIEventType } from "../../src/ui/UIEventEmitter";
import { Reviver } from "../../src/utils/GenericReviver";
import type { IReviverValue } from "../../src/utils/JSONReviver";
import * as ExceptionAlert from "../../src/utils/helpers/exceptionAlert";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function reviveServer(dataOverrides: Record<string, unknown>): Server {
  const payload = JSON.stringify({
    ctor: "Server",
    data: {
      hostname: "home",
      ip: "10.0.0.1",
      maxRam: 32,
      hasAdminRights: true,
      purchasedByPlayer: true,
      ...dataOverrides,
    },
  });
  const revived: unknown = JSON.parse(payload, Reviver);
  if (!(revived instanceof Server)) {
    throw new Error("Expected revived value to be a Server");
  }
  return revived;
}

function reviveDarknetServer(dataOverrides: Record<string, unknown>): DarknetServer {
  const payload = JSON.stringify({
    ctor: "DarknetServer",
    data: {
      hostname: "dnet-test-0",
      ip: "10.1.0.1",
      maxRam: 32,
      password: "secret",
      modelId: ModelIds.NoPassword,
      staticPasswordHint: "hint",
      passwordHintData: "",
      difficulty: 2,
      depth: 1,
      leftOffset: 2,
      hasStasisLink: false,
      blockedRam: 4,
      logTrafficInterval: 1000,
      requiredCharismaSkill: 5,
      isStationary: false,
      ...dataOverrides,
    },
  });
  const revived: unknown = JSON.parse(payload, Reviver);
  if (!(revived instanceof DarknetServer)) {
    throw new Error("Expected revived value to be a DarknetServer");
  }
  return revived;
}

function reviveHacknetServer(dataOverrides: Record<string, unknown>): HacknetServer {
  const payload = JSON.stringify({
    ctor: "HacknetServer",
    data: {
      hostname: "hacknet-server-0",
      ip: "10.2.0.1",
      ...dataOverrides,
    },
  });
  const revived: unknown = JSON.parse(payload, Reviver);
  if (!(revived instanceof HacknetServer)) {
    throw new Error("Expected revived value to be a HacknetServer");
  }
  return revived;
}

function makeSerializedScript(
  filename: string,
  code = "export async function main() {}",
  server = "home",
): IReviverValue {
  return {
    ctor: "Script",
    data: {
      code,
      filename,
      server,
    },
  };
}

function makeSerializedTextFile(filename: string, text = "hello"): IReviverValue {
  return {
    ctor: "TextFile",
    data: {
      filename,
      text,
    },
  };
}

function makeSerializedRunningScript(filename: string, server = "home"): IReviverValue {
  return {
    ctor: "RunningScript",
    data: {
      args: [],
      dataMap: {},
      filename,
      offlineExpGained: 0,
      offlineMoneyMade: 0,
      offlineRunningTime: 0.01,
      onlineExpGained: 0,
      onlineMoneyMade: 0,
      onlineRunningTime: 1,
      ramUsage: 1.6,
      server,
      threads: 1,
      temporary: false,
    },
  };
}

describe("BaseServer & DarknetServer Null-Field Save-Reviver Crash Regressions (#18)", () => {
  let savedSettings: typeof Settings | null = null;

  beforeAll(() => {
    savedSettings = structuredClone(Settings);
    initGameEnvironment();
  });

  beforeEach(() => {
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    prestigeWorkerScripts();
    cancelAllPendingSpawns();
    setupBasicTestingEnvironment();
    Settings.SuppressLoadPopups = true;
    Settings.SuppressSavedGameToast = true;
    Settings.SuppressErrorModals = true;
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    jest.spyOn(SnackbarEvents, "emit").mockImplementation(() => {});
    jest.spyOn(ExceptionAlert, "exceptionAlert").mockImplementation(() => {});
  });

  afterEach(() => {
    prestigeWorkerScripts();
    cancelAllPendingSpawns();
    if (GetAllServers(true).length > 0) {
      try {
        clearDarknet();
      } catch {
        // Ignore when currentServer is unavailable after minimal loadAllServers payloads
      }
    }
    jest.restoreAllMocks();
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
  });

  describe("BaseServer.fromJSONBase — null, non-array, and mixed-type array containers", () => {
    test("handles messages as null, non-iterable primitives/objects, raw string, and mixed-type/duplicate arrays", () => {
      const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});

      expect(reviveServer({ messages: null }).messages).toStrictEqual([]);
      expect(reviveServer({ messages: 123 }).messages).toStrictEqual([]);
      expect(reviveServer({ messages: {} }).messages).toStrictEqual([]);
      expect(reviveServer({ messages: true }).messages).toStrictEqual([]);
      // A string is iterable in JS; must NOT be split into individual characters!
      expect(reviveServer({ messages: LiteratureName.HackersStartingHandbook }).messages).toStrictEqual([]);

      const mixed = reviveServer({
        messages: [
          LiteratureName.HackersStartingHandbook,
          null,
          42,
          {},
          LiteratureName.HackersStartingHandbook,
          "alpha.msg",
        ],
      });
      expect(mixed.messages).toStrictEqual([LiteratureName.HackersStartingHandbook, "alpha.msg"]);
      expect(warnSpy).toHaveBeenCalledTimes(1);
    });

    test("handles serversOnNetwork as null, non-array, or containing null/non-string entries across loadAllServers()", () => {
      expect(reviveServer({ serversOnNetwork: null }).serversOnNetwork).toStrictEqual([]);
      expect(reviveServer({ serversOnNetwork: 42 }).serversOnNetwork).toStrictEqual([]);
      expect(reviveServer({ serversOnNetwork: {} }).serversOnNetwork).toStrictEqual([]);
      expect(reviveServer({ serversOnNetwork: "n00dles" }).serversOnNetwork).toStrictEqual([]);
      expect(
        reviveServer({ serversOnNetwork: ["n00dles", null, 99, {}, "foodnstuff"] }).serversOnNetwork,
      ).toStrictEqual(["n00dles", "foodnstuff"]);

      // End-to-end loadAllServers() calls serversOnNetwork.entries() and value.toWellFormed()
      const allServersPayload = JSON.stringify({
        home: {
          ctor: "Server",
          data: {
            hostname: "home",
            ip: "10.0.0.1",
            serversOnNetwork: null,
          },
        },
        n00dles: {
          ctor: "Server",
          data: {
            hostname: "n00dles",
            ip: "10.0.0.2",
            serversOnNetwork: ["home", null, 123, {}],
          },
        },
      });
      expect(() => loadAllServers(allServersPayload)).not.toThrow();

      const home = GetServerOrThrow(SpecialServers.Home);
      const n00dles = GetServerOrThrow("n00dles");
      expect(home.serversOnNetwork).toStrictEqual([]);
      expect(n00dles.serversOnNetwork).toStrictEqual(["home"]);
      expect(GetReachableServer("home")).toBeNull();
      expect(GetReachableServer("n00dles")).toBe(n00dles);

      connectServers(home, n00dles);
      expect(home.serversOnNetwork).toStrictEqual(["n00dles"]);
      disconnectServers(home, n00dles);
      expect(home.serversOnNetwork).toStrictEqual([]);
      expect(() => saveAllServers()).not.toThrow();
    });

    test("handles contracts as null, non-array, or containing null/non-CodingContract entries", () => {
      const validContract = new CodingContract("valid.cct", CodingContractName.FindLargestPrimeFactor);
      const serializedContract: IReviverValue = { ctor: "CodingContract", data: { ...validContract } };

      for (const badValue of [null, 123, {}, "valid.cct", true]) {
        const srv = reviveServer({ contracts: badValue });
        expect(srv.contracts).toStrictEqual([]);
        expect(srv.getContract("valid.cct")).toBeNull();
        expect(() => srv.removeContract("valid.cct")).not.toThrow();
        expect(() => srv.jsonReplacer()).not.toThrow();
      }

      const mixed = reviveServer({
        contracts: [serializedContract, null, "bad.cct", 42, { fn: "plain-object.cct" }],
      });
      expect(mixed.contracts).toHaveLength(1);
      expect(mixed.contracts[0]).toBeInstanceOf(CodingContract);
      expect(mixed.getContract("valid.cct")).toBe(mixed.contracts[0]);
      expect(() => mixed.jsonReplacer()).not.toThrow();
      mixed.removeContract("valid.cct");
      expect(mixed.contracts).toStrictEqual([]);
    });

    test("handles programs as null, non-array, or containing null/non-string entries", () => {
      for (const badValue of [null, 123, {}, CompletedProgramName.nuke, true]) {
        const srv = reviveServer({ programs: badValue });
        expect(srv.programs).toStrictEqual([]);
        expect(() => srv.pushProgram(CompletedProgramName.bruteSsh)).not.toThrow();
        expect(srv.programs).toStrictEqual([CompletedProgramName.bruteSsh]);
      }

      const mixed = reviveServer({
        programs: [CompletedProgramName.nuke, null, 42, {}, "BruteSSH.exe-10%-INC"],
      });
      expect(mixed.programs).toStrictEqual([CompletedProgramName.nuke, "BruteSSH.exe-10%-INC"]);
      // pushProgram calls p.startsWith(program) on every entry; must not throw!
      expect(() => mixed.pushProgram(CompletedProgramName.bruteSsh)).not.toThrow();
      expect(mixed.programs).toStrictEqual([CompletedProgramName.nuke, CompletedProgramName.bruteSsh]);
      expect(mixed.removeFile(CompletedProgramName.nuke as ProgramFilePath).res).toBe(true);
    });
  });

  describe("BaseServer.fromJSONBase — corrupt scripts, textFiles, legacy 2.3 migration, and runningScripts", () => {
    test("heals scripts and textFiles when null, plain object, or primitive, and strips corrupt map entries", () => {
      for (const badValue of [null, {}, 123, "bad", true]) {
        const srv = reviveServer({ scripts: badValue, textFiles: badValue });
        expect(srv.scripts).toBeInstanceOf(JSONMap);
        expect(srv.textFiles).toBeInstanceOf(JSONMap);
        expect(srv.scripts.size).toBe(0);
        expect(srv.textFiles.size).toBe(0);
        expect(srv.getContentFile("missing.js" as ScriptFilePath)).toBeNull();
        expect(srv.getContentFile("missing.txt" as TextFilePath)).toBeNull();
        srv.writeToScriptFile("ok.js" as ScriptFilePath, "export async function main() {}");
        srv.writeToTextFile("ok.txt" as TextFilePath, "notes");
        expect(() => srv.jsonReplacer()).not.toThrow();
      }

      const mixedMaps = reviveServer({
        scripts: {
          ctor: "JSONMap",
          data: [
            ["good.js", makeSerializedScript("good.js")],
            ["null-val.js", null],
            ["plain-obj.js", { filename: "plain-obj.js", code: "x" }],
            [null, makeSerializedScript("null-key.js")],
            [42, makeSerializedScript("num-key.js")],
          ],
        },
        textFiles: {
          ctor: "JSONMap",
          data: [
            ["good.txt", makeSerializedTextFile("good.txt", "kept")],
            ["null-val.txt", null],
            ["plain-obj.txt", { filename: "plain-obj.txt", text: "x" }],
            [null, makeSerializedTextFile("null-key.txt")],
            [42, makeSerializedTextFile("num-key.txt")],
          ],
        },
      });

      expect(mixedMaps.scripts).toBeInstanceOf(JSONMap);
      expect(mixedMaps.textFiles).toBeInstanceOf(JSONMap);
      expect([...mixedMaps.scripts.keys()]).toStrictEqual(["good.js"]);
      expect([...mixedMaps.textFiles.keys()]).toStrictEqual(["good.txt"]);
      expect(mixedMaps.scripts.get("good.js" as ScriptFilePath)).toBeInstanceOf(Script);
      expect(mixedMaps.textFiles.get("good.txt" as TextFilePath)).toBeInstanceOf(TextFile);
      expect(() => mixedMaps.jsonReplacer()).not.toThrow();
    });

    test("safely handles legacy 2.3 array migration when scripts/textFiles contain null, non-instances, or non-string filenames", () => {
      // Legacy textFiles array paired with null/non-map scripts (previously threw TypeError on server.scripts.values)
      const legacyNullScripts = reviveServer({
        scripts: null,
        textFiles: [
          { ctor: "TextFile", data: { fn: "legacy.txt", text: "old note" } },
          null,
          42,
          { fn: "plain.txt", text: "not a TextFile instance" },
          { ctor: "TextFile", data: { filename: null, text: "null filename" } },
        ],
      });
      expect(legacyNullScripts.scripts).toBeInstanceOf(JSONMap);
      expect(legacyNullScripts.textFiles).toBeInstanceOf(JSONMap);
      expect(legacyNullScripts.textFiles.get("legacy.txt" as TextFilePath)?.text).toBe("old note");
      expect(legacyNullScripts.textFiles.get("v2.3FileChanges/text1.txt" as TextFilePath)).toBeInstanceOf(TextFile);
      expect(() => legacyNullScripts.jsonReplacer()).not.toThrow();

      // Legacy textFiles array paired with legacy scripts array containing corrupt entries
      const legacyMixedArrays = reviveServer({
        scripts: [
          makeSerializedScript("old.ns", "ns.tprint(1);"),
          null,
          "bad",
          { filename: "plain.js", code: "x" },
          { ctor: "Script", data: { filename: null, code: "orphan", server: "home" } },
        ],
        textFiles: [makeSerializedTextFile("note.txt", "abc"), null],
      });
      expect(legacyMixedArrays.scripts).toBeInstanceOf(JSONMap);
      expect(legacyMixedArrays.scripts.get("old.ns.js" as ScriptFilePath)).toBeInstanceOf(Script);
      expect(legacyMixedArrays.scripts.get("v2.3FileChanges/script1.js" as ScriptFilePath)).toBeInstanceOf(Script);
      expect(legacyMixedArrays.textFiles).toBeInstanceOf(JSONMap);
      expect(legacyMixedArrays.textFiles.get("note.txt" as TextFilePath)?.text).toBe("abc");
      expect(legacyMixedArrays.savedScripts).toStrictEqual([]);
      expect(() => legacyMixedArrays.jsonReplacer()).not.toThrow();

      // Half-migrated: scripts is an array while textFiles is null or JSONMap
      const halfMigrated = reviveServer({
        scripts: [makeSerializedScript("half.js"), null, 123],
        textFiles: null,
      });
      expect(halfMigrated.scripts).toBeInstanceOf(JSONMap);
      expect(halfMigrated.scripts.get("half.js" as ScriptFilePath)).toBeInstanceOf(Script);
      expect(halfMigrated.textFiles).toBeInstanceOf(JSONMap);
      expect(() => halfMigrated.jsonReplacer()).not.toThrow();
    });

    test("handles runningScripts when null, non-array (including JSONMap), or array with null/non-RunningScript entries", () => {
      expect(reviveServer({ runningScripts: null }).savedScripts).toBeUndefined();
      expect(reviveServer({ runningScripts: {} }).savedScripts).toBeUndefined();
      expect(reviveServer({ runningScripts: 123 }).savedScripts).toBeUndefined();
      expect(reviveServer({ runningScripts: { ctor: "JSONMap", data: [] } }).savedScripts).toBeUndefined();

      const mixed = reviveServer({
        runningScripts: [makeSerializedRunningScript("worker.js"), null, 42, "bad", { filename: "plain.js" }],
      });
      expect(mixed.savedScripts).toHaveLength(1);
      expect(mixed.savedScripts?.[0]).toBeInstanceOf(RunningScript);
      expect(mixed.savedScripts?.[0].filename).toBe("worker.js");

      // End-to-end loadAllServers + loadAllRunningScripts with ill-formed hostname and mixed corrupt runningScripts
      const payload = JSON.stringify({
        home: {
          ctor: "Server",
          data: {
            hostname: "home",
            ip: "10.0.0.1",
            maxRam: 32,
            hasAdminRights: true,
            scripts: {
              ctor: "JSONMap",
              data: [["worker.js", makeSerializedScript("worker.js", "export async function main() {}")]],
            },
            runningScripts: [makeSerializedRunningScript("worker.js", "home"), null, {}, "bad"],
          },
        },
        "bad-host": {
          ctor: "Server",
          data: {
            hostname: "bad-\uD800host",
            ip: "10.0.0.2",
            scripts: null,
            runningScripts: [makeSerializedRunningScript("ghost.js", "bad-\uD800host"), null, 99],
          },
        },
      });
      expect(() => loadAllServers(payload)).not.toThrow();
      loadAllRunningScripts();
      expect(() => UIEventEmitter.emit(UIEventType.MainUILoaded)).not.toThrow();
      expect(() => saveAllServers()).not.toThrow();
    });
  });

  describe("BaseServer.fromJSONBase — null/corrupt primitive fields across Server & HacknetServer", () => {
    test("heals null, non-finite, and negative Server primitive fields and survives loadAllServers()/saveAllServers()", () => {
      const corrupt = reviveServer({
        hostname: null,
        ip: null,
        organizationName: null,
        maxRam: null,
        cpuCores: null,
        hasAdminRights: null,
        purchasedByPlayer: null,
        backdoorInstalled: null,
        baseDifficulty: null,
        hackDifficulty: null,
        minDifficulty: null,
        moneyAvailable: null,
        moneyMax: null,
        numOpenPortsRequired: null,
        openPortCount: null,
        requiredHackingSkill: null,
        serverGrowth: null,
      });

      expect(corrupt.hostname).toBe("");
      expect(typeof corrupt.ip).toBe("string");
      expect(corrupt.ip.length).toBeGreaterThan(0);
      expect(corrupt.organizationName).toBe("");
      expect(corrupt.maxRam).toBe(0);
      expect(corrupt.cpuCores).toBe(1);
      expect(corrupt.hasAdminRights).toBe(false);
      expect(corrupt.purchasedByPlayer).toBe(false);
      expect(corrupt.backdoorInstalled).toBe(false);
      expect(corrupt.baseDifficulty).toBe(1);
      expect(corrupt.hackDifficulty).toBe(1);
      expect(corrupt.minDifficulty).toBe(1);
      expect(corrupt.moneyAvailable).toBe(0);
      expect(corrupt.moneyMax).toBe(0);
      expect(corrupt.numOpenPortsRequired).toBe(5);
      expect(corrupt.openPortCount).toBe(0);
      expect(corrupt.requiredHackingSkill).toBe(1);
      expect(corrupt.serverGrowth).toBe(1);

      // Empty-string IP must heal to constructor's valid random IP so GetAllServers() never duplicates entries
      const emptyIp = reviveServer({ ip: "" });
      expect(typeof emptyIp.ip).toBe("string");
      expect(emptyIp.ip.length).toBeGreaterThan(0);

      // Negative maxRam and non-positive cpuCores
      const negativeNums = reviveServer({ maxRam: -64, cpuCores: 0 });
      expect(negativeNums.maxRam).toBe(0);
      expect(negativeNums.cpuCores).toBe(1);
      const negativeCores = reviveServer({ maxRam: -1, cpuCores: -4 });
      expect(negativeCores.maxRam).toBe(0);
      expect(negativeCores.cpuCores).toBe(1);

      // Direct fromJSONBase call with raw NaN / Infinity values (not expressible via JSON.stringify without becoming null)
      const nonFinite = BaseServer.fromJSONBase(
        {
          ctor: "Server",
          data: {
            hostname: "nan-srv",
            maxRam: Number.NaN,
            cpuCores: Number.POSITIVE_INFINITY,
            moneyAvailable: Number.NEGATIVE_INFINITY,
            hackDifficulty: Number.NaN,
          },
        },
        Server,
        Server.includedKeys,
      );
      expect(nonFinite.maxRam).toBe(0);
      expect(nonFinite.cpuCores).toBe(1);
      expect(nonFinite.moneyAvailable).toBe(0);
      expect(nonFinite.hackDifficulty).toBe(1);

      // loadAllServers() calls server.hostname.isWellFormed() — null hostname on a server must NOT throw
      const loadPayload = JSON.stringify({
        home: {
          ctor: "Server",
          data: {
            hostname: "home",
            ip: "10.0.0.1",
            maxRam: 64,
            hasAdminRights: true,
            purchasedByPlayer: true,
          },
        },
        corruptNode: {
          ctor: "Server",
          data: {
            hostname: null,
            ip: null,
            messages: null,
            serversOnNetwork: null,
            contracts: null,
            programs: null,
            scripts: null,
            textFiles: null,
            runningScripts: null,
          },
        },
      });
      expect(() => loadAllServers(loadPayload)).not.toThrow();
      expect(() => saveAllServers()).not.toThrow();
    });

    test("heals null fields on HacknetServer while preserving HacknetServer constructor defaults", () => {
      const hn = reviveHacknetServer({
        messages: null,
        serversOnNetwork: null,
        contracts: null,
        programs: null,
        scripts: null,
        textFiles: null,
        maxRam: null,
        cpuCores: null,
        purchasedByPlayer: null,
        level: null,
        cores: null,
        cache: null,
        hashCapacity: null,
        hashRate: null,
      });

      expect(hn).toBeInstanceOf(HacknetServer);
      expect(hn.maxRam).toBe(1);
      expect(hn.cpuCores).toBe(1);
      expect(hn.purchasedByPlayer).toBe(true);
      expect(hn.isHacknetServer).toBe(true);
      expect(hn.level).toBe(1);
      expect(hn.cores).toBe(1);
      expect(hn.cache).toBe(1);
      expect(hn.hashCapacity).toBe(64);
      expect(hn.hashRate).toBe(0);
      expect(hn.messages).toStrictEqual([]);
      expect(hn.scripts).toBeInstanceOf(JSONMap);
      expect(hn.textFiles).toBeInstanceOf(JSONMap);
      expect(() => hn.jsonReplacer()).not.toThrow();
    });
  });

  describe("DarknetServer.jsonReviver — null/corrupt caches, coordinates, RAM, and string/numeric fields", () => {
    test("handles caches as null, non-iterable primitives/objects, raw string, and mixed-type/duplicate arrays", () => {
      const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});

      expect(reviveDarknetServer({ caches: null }).caches).toStrictEqual([]);
      expect(reviveDarknetServer({ caches: 123 }).caches).toStrictEqual([]);
      expect(reviveDarknetServer({ caches: {} }).caches).toStrictEqual([]);
      expect(reviveDarknetServer({ caches: true }).caches).toStrictEqual([]);
      // String is iterable; must NOT be split into individual characters!
      expect(reviveDarknetServer({ caches: "loot_123.cache" }).caches).toStrictEqual([]);

      const mixed = reviveDarknetServer({
        caches: ["loot_123.cache" as CacheFilePath, null, 42, {}, "loot_123.cache", "phish_456.d.cache"],
      });
      expect(mixed.caches).toStrictEqual(["loot_123.cache", "phish_456.d.cache"]);
      expect(warnSpy).toHaveBeenCalledTimes(1);
    });

    test("sanitizes corrupt depth and leftOffset while preserving valid stationary (-1,-1) and grid coordinates", () => {
      // Null coordinates
      const nullCoords = reviveDarknetServer({ depth: null, leftOffset: null });
      expect(nullCoords.depth).toBe(-1);
      expect(nullCoords.leftOffset).toBe(-1);

      // Valid depth with null leftOffset (or vice versa) must normalize BOTH coords to (-1, -1)
      // so loadDarknet() + validateDarknetNetwork() never leave a ghost coordinate (2, -1) triggering exceptionAlert
      const halfNullLeft = reviveDarknetServer({ depth: 2, leftOffset: null });
      expect(halfNullLeft.depth).toBe(-1);
      expect(halfNullLeft.leftOffset).toBe(-1);

      const halfNullDepth = reviveDarknetServer({ depth: null, leftOffset: 3 });
      expect(halfNullDepth.depth).toBe(-1);
      expect(halfNullDepth.leftOffset).toBe(-1);

      const halfSentinelLeft = reviveDarknetServer({ depth: 0, leftOffset: -1 });
      expect(halfSentinelLeft.depth).toBe(-1);
      expect(halfSentinelLeft.leftOffset).toBe(-1);

      const halfSentinelDepth = reviveDarknetServer({ depth: -1, leftOffset: 4 });
      expect(halfSentinelDepth.depth).toBe(-1);
      expect(halfSentinelDepth.leftOffset).toBe(-1);

      // Verify end-to-end loadAllServers -> loadDarknet -> validateDarknetNetwork fires ZERO exceptionAlerts
      const alertSpy = jest.spyOn(ExceptionAlert, "exceptionAlert");
      alertSpy.mockClear();
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      const halfCoordSave = JSON.stringify({
        home: {
          ctor: "Server",
          data: { hostname: "home", ip: "10.0.0.1", maxRam: 32 },
        },
        [SpecialServers.DarkWeb]: {
          ctor: "DarknetServer",
          data: {
            hostname: SpecialServers.DarkWeb,
            ip: "10.1.0.1",
            maxRam: 16,
            depth: -1,
            leftOffset: -1,
            isStationary: true,
          },
        },
        "dnet-half-null": {
          ctor: "DarknetServer",
          data: {
            hostname: "dnet-half-null",
            ip: "10.1.0.2",
            maxRam: 32,
            depth: 0,
            leftOffset: null,
            isStationary: false,
          },
        },
      });
      loadAllServers(halfCoordSave);
      loadDarknet();
      validateDarknetNetwork();
      expect(alertSpy).not.toHaveBeenCalled();
      errSpy.mockRestore();

      // Non-integer floats, negative OOB, upper OOB, wrong types
      const floatCoords = reviveDarknetServer({ depth: 1.5, leftOffset: 2.75 });
      expect(floatCoords.depth).toBe(-1);
      expect(floatCoords.leftOffset).toBe(-1);

      const negOob = reviveDarknetServer({ depth: -2, leftOffset: -5 });
      expect(negOob.depth).toBe(-1);
      expect(negOob.leftOffset).toBe(-1);

      const highOob = reviveDarknetServer({ depth: MAX_NET_DEPTH, leftOffset: NET_WIDTH });
      expect(highOob.depth).toBe(-1);
      expect(highOob.leftOffset).toBe(-1);

      const wrongTypes = reviveDarknetServer({ depth: "2", leftOffset: {} });
      expect(wrongTypes.depth).toBe(-1);
      expect(wrongTypes.leftOffset).toBe(-1);

      // Direct non-finite values
      const nanCoords = DarknetServer.jsonReviver({
        ctor: "DarknetServer",
        data: {
          hostname: "dnet-nan",
          depth: Number.NaN,
          leftOffset: Number.POSITIVE_INFINITY,
        },
      });
      expect(nanCoords.depth).toBe(-1);
      expect(nanCoords.leftOffset).toBe(-1);

      // Valid stationary (-1, -1) and valid grid boundaries (0, 0) and (MAX_NET_DEPTH - 1, NET_WIDTH - 1) preserved
      const stationary = reviveDarknetServer({ depth: -1, leftOffset: -1, isStationary: true });
      expect(stationary.depth).toBe(-1);
      expect(stationary.leftOffset).toBe(-1);

      const minGrid = reviveDarknetServer({ depth: 0, leftOffset: 0 });
      expect(minGrid.depth).toBe(0);
      expect(minGrid.leftOffset).toBe(0);

      const maxGrid = reviveDarknetServer({ depth: MAX_NET_DEPTH - 1, leftOffset: NET_WIDTH - 1 });
      expect(maxGrid.depth).toBe(MAX_NET_DEPTH - 1);
      expect(maxGrid.leftOffset).toBe(NET_WIDTH - 1);
    });

    test("sanitizes corrupt maxRam, blockedRam, difficulty, requiredCharismaSkill, logTrafficInterval, and string/boolean fields", () => {
      const nullFields = reviveDarknetServer({
        maxRam: null,
        blockedRam: null,
        difficulty: null,
        requiredCharismaSkill: null,
        logTrafficInterval: null,
        password: null,
        modelId: null,
        staticPasswordHint: null,
        passwordHintData: null,
        hasStasisLink: null,
        isStationary: null,
        backdoorInstalled: null,
      });

      expect(nullFields.maxRam).toBe(0);
      expect(nullFields.blockedRam).toBe(0);
      expect(nullFields.difficulty).toBe(0);
      expect(nullFields.requiredCharismaSkill).toBe(0);
      expect(nullFields.logTrafficInterval).toBe(-1);
      expect(nullFields.password).toBe("");
      expect(nullFields.modelId).toBe("");
      expect(nullFields.staticPasswordHint).toBe("");
      expect(nullFields.passwordHintData).toBe("");
      expect(nullFields.hasStasisLink).toBe(false);
      expect(nullFields.isStationary).toBe(false);
      expect(nullFields.backdoorInstalled).toBe(false);

      // getAuthResult accesses server.password and server.modelId — must not crash
      expect(() => getAuthResult(nullFields, "guess", 1)).not.toThrow();

      // blockedRam clamped to [0, maxRam]
      expect(reviveDarknetServer({ maxRam: 32, blockedRam: -8 }).blockedRam).toBe(0);
      expect(reviveDarknetServer({ maxRam: 32, blockedRam: 128 }).blockedRam).toBe(32);
      const negMaxRam = reviveDarknetServer({ maxRam: -16, blockedRam: 8 });
      expect(negMaxRam.maxRam).toBe(0);
      expect(negMaxRam.blockedRam).toBe(0);

      // Negative difficulty & requiredCharismaSkill healed to 0
      const negStats = reviveDarknetServer({ difficulty: -3, requiredCharismaSkill: -50 });
      expect(negStats.difficulty).toBe(0);
      expect(negStats.requiredCharismaSkill).toBe(0);

      // Valid logTrafficInterval values (-1 and MAX_SAFE_INTEGER for labyrinth) are preserved,
      // while 0 or negative values other than -1 heal to -1 so populateServerLogsWithNoise never divides by zero -> NaN Date
      expect(reviveDarknetServer({ logTrafficInterval: -1 }).logTrafficInterval).toBe(-1);
      expect(reviveDarknetServer({ logTrafficInterval: Number.MAX_SAFE_INTEGER }).logTrafficInterval).toBe(
        Number.MAX_SAFE_INTEGER,
      );
      const zeroInterval = reviveDarknetServer({ hostname: "dnet-zero-interval", logTrafficInterval: 0 });
      expect(zeroInterval.logTrafficInterval).toBe(-1);
      expect(reviveDarknetServer({ logTrafficInterval: -5 }).logTrafficInterval).toBe(-1);

      const nowSpy = jest.spyOn(Date, "now").mockReturnValue(1_700_000_000_000);
      populateServerLogsWithNoise(zeroInterval);
      nowSpy.mockReturnValue(1_700_000_010_000);
      populateServerLogsWithNoise(zeroInterval);
      const state = getServerState("dnet-zero-interval");
      expect(state.lastLogTime === undefined || Number.isFinite(state.lastLogTime.getTime())).toBe(true);
      nowSpy.mockRestore();

      // End-to-end loadAllServers() + applyRamBlocks() + loadDarknet() + saveAllServers() with corrupt DarknetServer
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      const allServersPayload = JSON.stringify({
        home: {
          ctor: "Server",
          data: {
            hostname: "home",
            ip: "10.0.0.1",
            maxRam: 32,
          },
        },
        "dnet-corrupt": {
          ctor: "DarknetServer",
          data: {
            hostname: "dnet-corrupt",
            ip: "10.1.0.9",
            caches: null,
            messages: null,
            serversOnNetwork: null,
            contracts: null,
            programs: null,
            scripts: null,
            textFiles: null,
            depth: null,
            leftOffset: 99,
            maxRam: -16,
            blockedRam: 64,
            password: null,
          },
        },
      });
      expect(() => loadAllServers(allServersPayload)).not.toThrow();
      expect(() => applyRamBlocks()).not.toThrow();
      expect(() => loadDarknet()).not.toThrow();
      expect(() => saveAllServers()).not.toThrow();
      errSpy.mockRestore();
    });
  });

  describe("Prototype-method overwrite protection, includedKeys, and serialization parity", () => {
    test("ignores __proto__, constructor, prototype, prototype methods, and excluded runtime keys during revival", () => {
      const hostileJson = (ctor: "Server" | "DarknetServer" | "HacknetServer", hostname: string): string =>
        `{"ctor":"${ctor}","data":{` +
        `"hostname":"${hostname}",` +
        `"ip":"10.9.0.1",` +
        `"__proto__":{"polluted":true,"isRunning":"pwned"},` +
        `"constructor":{"prototype":{"polluted":true}},` +
        `"prototype":{"polluted":true},` +
        `"jsonReplacer":"corrupted",` +
        `"toJSONBase":null,` +
        `"isRunning":123,` +
        `"writeToScriptFile":null,` +
        `"addContract":null,` +
        `"pushProgram":null,` +
        `"runningScriptMap":null,` +
        `"savedScripts":"corrupted",` +
        `"ramUsed":"corrupted",` +
        `"isHacknetServer":false` +
        `}}`;

      const srv = JSON.parse(hostileJson("Server", "srv-safe"), Reviver) as Server;
      const dnet = JSON.parse(hostileJson("DarknetServer", "dnet-safe"), Reviver) as DarknetServer;
      const hn = JSON.parse(hostileJson("HacknetServer", "hacknet-server-0"), Reviver) as HacknetServer;

      expect("polluted" in Object.prototype).toBe(false);
      expect(Object.getPrototypeOf(srv)).toBe(Server.prototype);
      expect(Object.getPrototypeOf(dnet)).toBe(DarknetServer.prototype);
      expect(Object.getPrototypeOf(hn)).toBe(HacknetServer.prototype);
      expect(hn.isHacknetServer).toBe(true);

      for (const instance of [srv, dnet, hn]) {
        expect(typeof instance.jsonReplacer).toBe("function");
        expect(typeof instance.toJSONBase).toBe("function");
        expect(typeof instance.isRunning).toBe("function");
        expect(typeof instance.writeToScriptFile).toBe("function");
        expect(typeof instance.addContract).toBe("function");
        expect(typeof instance.pushProgram).toBe("function");
        expect(instance.runningScriptMap).toBeInstanceOf(Map);
        expect(instance.savedScripts).toBeUndefined();
        expect(instance.ramUsed).toBe(0);
        expect(() => instance.jsonReplacer()).not.toThrow();
      }
    });

    test("BaseServer.fromJSONBase blocks prototype/method overwrite and heals runningScriptMap even with hostile keys list", () => {
      const hostileData: Record<string, unknown> = JSON.parse(
        `{"hostname":"direct-safe","__proto__":{"polluted":true},"constructor":"evil","prototype":"evil","jsonReplacer":"evil","toJSONBase":null,"isRunning":null,"runningScriptMap":null}`,
      ) as Record<string, unknown>;

      const revived = BaseServer.fromJSONBase({ ctor: "Server", data: hostileData }, Server, [
        "__proto__",
        "constructor",
        "prototype",
        "jsonReplacer",
        "toJSONBase",
        "isRunning",
        "runningScriptMap",
        "hostname",
      ]);

      expect("polluted" in Object.prototype).toBe(false);
      expect(revived.hostname).toBe("direct-safe");
      expect(revived.constructor).toBe(Server);
      expect(typeof revived.jsonReplacer).toBe("function");
      expect(typeof revived.toJSONBase).toBe("function");
      expect(typeof revived.isRunning).toBe("function");
      expect(revived.runningScriptMap).toBeInstanceOf(Map);
      expect(() => revived.jsonReplacer()).not.toThrow();
    });

    test("BaseServer.fromJSONBase blocks excluded runtime keys (savedScripts, runningScriptMap, ramUsed, isHacknetServer) even when passed in custom keys", () => {
      const corruptRunningScriptMap = new Map<string, unknown>([["bad-key", "not-a-pid-map"]]);
      const hn = BaseServer.fromJSONBase(
        {
          ctor: "HacknetServer",
          data: {
            hostname: "hacknet-server-0",
            savedScripts: "corrupted-string",
            runningScriptMap: corruptRunningScriptMap,
            ramUsed: -999,
            isHacknetServer: false,
          },
        },
        HacknetServer,
        ["hostname", "savedScripts", "runningScriptMap", "ramUsed", "isHacknetServer"],
      );

      expect(hn.hostname).toBe("hacknet-server-0");
      expect(hn.savedScripts).toBeUndefined();
      expect(hn.runningScriptMap).toBeInstanceOf(Map);
      expect(hn.runningScriptMap.size).toBe(0);
      expect(hn.ramUsed).toBe(0);
      expect(hn.isHacknetServer).toBe(true);
      expect(() => hn.jsonReplacer(false)).not.toThrow();
    });

    test("drops non-CodingContract/RunningScript junk, heals corrupt CodingContract/Script/TextFile fields, and compacts sparse arrays", () => {
      // 1) CodingContract.jsonReviver heals null/empty fn & null type into valid contracts while BaseServer drops non-contract junk
      const corruptContractSrv = reviveServer({
        contracts: [
          null,
          { fn: null, type: null },
          { ctor: "CodingContract", data: { fn: null, type: null, tries: null, rewardScaling: null } },
          { ctor: "CodingContract", data: { fn: "", type: CodingContractName.FindLargestPrimeFactor } },
          {
            ctor: "CodingContract",
            data: { ...new CodingContract("keep.cct", CodingContractName.FindLargestPrimeFactor) },
          },
        ],
      });
      expect(corruptContractSrv.contracts).toHaveLength(3);
      expect(corruptContractSrv.contracts.map((c) => c.fn)).toStrictEqual(["default.cct", "default.cct", "keep.cct"]);
      for (const contract of corruptContractSrv.contracts) {
        expect(typeof contract.fn).toBe("string");
        expect(contract.fn.endsWith(".cct")).toBe(true);
        expect(() => removeDirectoryFromPath(root, contract.fn)).not.toThrow();
      }

      // 2) Modern JSONMap Script / TextFile with null filename/code/server/text must be healed to strings
      const corruptFilesSrv = reviveServer({
        hostname: "healed-host",
        scripts: {
          ctor: "JSONMap",
          data: [["broken.js", { ctor: "Script", data: { filename: null, code: null, server: null } }]],
        },
        textFiles: {
          ctor: "JSONMap",
          data: [["broken.txt", { ctor: "TextFile", data: { filename: null, text: null } }]],
        },
      });
      const healedScript = corruptFilesSrv.scripts.get("broken.js" as ScriptFilePath);
      const healedText = corruptFilesSrv.textFiles.get("broken.txt" as TextFilePath);
      expect(healedScript).toBeInstanceOf(Script);
      expect(healedScript?.filename).toBe("broken.js");
      expect(healedScript?.code).toBe("");
      expect(healedScript?.server).toBe("healed-host");
      expect(() => healedScript?.updateRamUsage(corruptFilesSrv.scripts)).not.toThrow();
      expect(healedScript?.deleteFromServer(corruptFilesSrv)).toBe(true);

      expect(healedText).toBeInstanceOf(TextFile);
      expect(healedText?.filename).toBe("broken.txt");
      expect(healedText?.text).toBe("");
      expect(healedText?.deleteFromServer(corruptFilesSrv)).toBe(true);

      // 3) Legacy 2.3 array migration heals null code/server/text without writing literal "null"
      const legacyNullContent = reviveServer({
        hostname: "legacy-host",
        scripts: [
          { ctor: "Script", data: { filename: "ok.js", code: null, server: null } },
          { ctor: "Script", data: { filename: "bad path", code: null, server: null } },
        ],
        textFiles: [
          { ctor: "TextFile", data: { filename: "ok.txt", text: null } },
          { ctor: "TextFile", data: { filename: "bad path", text: null } },
        ],
      });
      const legacyOkScript = legacyNullContent.scripts.get("ok.js" as ScriptFilePath);
      const legacyBadScript = legacyNullContent.scripts.get("v2.3FileChanges/script1.js" as ScriptFilePath);
      expect(legacyOkScript?.code).toBe("");
      expect(legacyOkScript?.server).toBe("legacy-host");
      expect(legacyBadScript?.code).toBe("// Original path: bad path. Path was no longer valid\n");
      expect(legacyBadScript?.server).toBe("legacy-host");

      const legacyOkTxt = legacyNullContent.textFiles.get("ok.txt" as TextFilePath);
      const legacyBadTxt = legacyNullContent.textFiles.get("v2.3FileChanges/text1.txt" as TextFilePath);
      expect(legacyOkTxt?.text).toBe("");
      expect(legacyBadTxt?.text).toBe("// Original path: bad path. Path was no longer valid\n");

      // 4) RunningScript with null/invalid ramUsage or threads must be rejected so loadAllRunningScripts never spawns 0-RAM corrupt workers
      const badRsPayload = JSON.stringify({
        home: {
          ctor: "Server",
          data: {
            hostname: "home",
            ip: "10.0.0.1",
            maxRam: 32,
            hasAdminRights: true,
            scripts: {
              ctor: "JSONMap",
              data: [["worker.js", makeSerializedScript("worker.js", "export async function main() {}")]],
            },
            runningScripts: [
              {
                ctor: "RunningScript",
                data: {
                  args: [],
                  dataMap: {},
                  filename: "worker.js",
                  offlineExpGained: 0,
                  offlineMoneyMade: 0,
                  offlineRunningTime: 0,
                  onlineExpGained: 0,
                  onlineMoneyMade: 0,
                  onlineRunningTime: 1,
                  ramUsage: null,
                  server: "home",
                  threads: null,
                  temporary: false,
                },
              },
              {
                ctor: "RunningScript",
                data: {
                  args: [],
                  dataMap: {},
                  filename: "worker.js",
                  offlineExpGained: 0,
                  offlineMoneyMade: 0,
                  offlineRunningTime: 0,
                  onlineExpGained: 0,
                  onlineMoneyMade: 0,
                  onlineRunningTime: 1,
                  ramUsage: 1.6,
                  server: "home",
                  threads: 0,
                  temporary: false,
                },
              },
            ],
          },
        },
      });
      loadAllServers(badRsPayload);
      const homeAfterBadRs = GetServerOrThrow(SpecialServers.Home);
      expect(homeAfterBadRs.savedScripts).toStrictEqual([]);
      loadAllRunningScripts();
      UIEventEmitter.emit(UIEventType.MainUILoaded);
      expect(workerScripts.size).toBe(0);

      // 5) Sparse arrays on contracts, programs, and serversOnNetwork must have holes stripped
      const sparseServers: unknown[] = [];
      sparseServers[1] = "n00dles";
      const sparsePrograms: unknown[] = [];
      sparsePrograms[1] = CompletedProgramName.nuke;
      const sparseContracts: unknown[] = [];
      sparseContracts[1] = new CodingContract("sparse.cct", CodingContractName.FindLargestPrimeFactor);

      const sparseRevived = BaseServer.fromJSONBase(
        {
          ctor: "Server",
          data: {
            hostname: "sparse-srv",
            serversOnNetwork: sparseServers,
            programs: sparsePrograms,
            contracts: sparseContracts,
          },
        },
        Server,
        Server.includedKeys,
      );
      expect(sparseRevived.serversOnNetwork).toStrictEqual(["n00dles"]);
      expect(sparseRevived.programs).toStrictEqual([CompletedProgramName.nuke]);
      expect(sparseRevived.contracts).toHaveLength(1);
      expect(sparseRevived.contracts[0].fn).toBe("sparse.cct");
      expect(() => sparseRevived.pushProgram(CompletedProgramName.bruteSsh)).not.toThrow();

      // Sparse caches array on DarknetServer must have holes stripped
      const sparseCaches: unknown[] = [];
      sparseCaches[1] = "loot_sparse.cache";
      const sparseDnet = DarknetServer.jsonReviver({
        ctor: "DarknetServer",
        data: {
          hostname: "dnet-sparse",
          caches: sparseCaches,
        },
      });
      expect(sparseDnet.caches).toStrictEqual(["loot_sparse.cache"]);
    });

    test("preserves exact Server and DarknetServer JSON serialization roundtrip and legitimate '__proto__' hostname", () => {
      const protoPayload = JSON.stringify({
        home: {
          ctor: "Server",
          data: {
            hostname: "home",
            ip: "10.0.0.1",
            maxRam: 16,
            serversOnNetwork: ["__proto__"],
          },
        },
        ["__proto__"]: {
          ctor: "Server",
          data: {
            hostname: "__proto__",
            ip: "10.0.0.2",
            maxRam: 4,
            serversOnNetwork: ["home"],
          },
        },
        "dnet-clean": {
          ctor: "DarknetServer",
          data: {
            hostname: "dnet-clean",
            ip: "10.1.0.5",
            maxRam: 64,
            caches: ["alpha_101.cache"],
            password: "pw",
            modelId: ModelIds.NoPassword,
            staticPasswordHint: "hint",
            passwordHintData: "",
            difficulty: 3,
            depth: 2,
            leftOffset: 4,
            hasStasisLink: false,
            blockedRam: 16,
            logTrafficInterval: 500,
            requiredCharismaSkill: 10,
            isStationary: false,
            serversOnNetwork: ["home"],
          },
        },
      });

      // Avoid JSON.stringify collapsing literal "__proto__" key in object literal above
      const serversObj: Record<string, unknown> = JSON.parse(protoPayload) as Record<string, unknown>;
      Object.defineProperty(serversObj, "__proto__", {
        value: {
          ctor: "Server",
          data: {
            hostname: "__proto__",
            ip: "10.0.0.2",
            maxRam: 4,
            serversOnNetwork: ["home"],
          },
        },
        enumerable: true,
        writable: true,
        configurable: true,
      });

      loadAllServers(JSON.stringify(serversObj));
      const firstSave = saveAllServers(true);
      loadAllServers(firstSave);
      const secondSave = saveAllServers(true);

      expect(secondSave).toBe(firstSave);
      expect(GetServerOrThrow("__proto__").hostname).toBe("__proto__");
      const revivedDnet = GetServerOrThrow("dnet-clean");
      expect(revivedDnet).toBeInstanceOf(DarknetServer);
      if (revivedDnet instanceof DarknetServer) {
        expect(revivedDnet.caches).toStrictEqual(["alpha_101.cache"]);
        expect(revivedDnet.depth).toBe(2);
        expect(revivedDnet.leftOffset).toBe(4);
        expect(revivedDnet.blockedRam).toBe(16);
      }
    });
  });
});
