import type { TextFilePath } from "../../src/Paths/TextFilePath";
import { FileMetadata } from "../../src/Paths/FileMetadata";
import { Script } from "../../src/Script/Script";
import { GetServer, loadAllServers } from "../../src/Server/AllServers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Server } from "../../src/Server/Server";
import { TextFile } from "../../src/TextFile";
import { Replacer, Reviver } from "../../src/utils/GenericReviver";
import { fixDoImportIssue, getNS, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

describe("Wave Q19-D: Server Security NaN/Bounds & FileMetadata/Script/TextFile Save Revivers (Q19-D1, D3a-c)", () => {
  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    setupBasicTestingEnvironment();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test("Q19-D1: Server fortify/weaken/capDifficulty/changeMinimumSecurity guard NaN/Infinity and [1, 100] bounds, and Server.jsonReviver clamps upper & min<=hack bounds", () => {
    const server = new Server({ hostname: "sec-test", hackDifficulty: 30 });
    expect(server.minDifficulty).toBe(10);
    expect(server.hackDifficulty).toBe(30);

    // 1. fortify(NaN) & weaken(NaN) must NOT poison hackDifficulty to NaN or drop it to minDifficulty
    server.fortify(Number.NaN);
    expect(server.hackDifficulty).toBe(30);
    server.weaken(Number.NaN);
    expect(server.hackDifficulty).toBe(30);

    // 2. capDifficulty() heals pre-existing NaN hackDifficulty and clamps Infinity / -Infinity
    server.hackDifficulty = Number.NaN;
    server.capDifficulty();
    expect(server.hackDifficulty).toBe(10);

    server.fortify(Number.POSITIVE_INFINITY);
    expect(server.hackDifficulty).toBe(100);
    server.weaken(Number.POSITIVE_INFINITY);
    expect(server.hackDifficulty).toBe(10);

    // 3. changeMinimumSecurity rejects NaN / +-Infinity and clamps to [1, 100] while maintaining hackDifficulty >= minDifficulty
    server.hackDifficulty = 30;
    server.changeMinimumSecurity(Number.NaN);
    expect(server.minDifficulty).toBe(10);
    server.changeMinimumSecurity(Number.NaN, true);
    expect(server.minDifficulty).toBe(10);
    server.changeMinimumSecurity(Number.POSITIVE_INFINITY);
    expect(server.minDifficulty).toBe(10);
    server.changeMinimumSecurity(Number.POSITIVE_INFINITY, true);
    expect(server.minDifficulty).toBe(10);
    server.changeMinimumSecurity(Number.NEGATIVE_INFINITY);
    expect(server.minDifficulty).toBe(10);

    // Positive overflow clamps to 100 and keeps hackDifficulty >= minDifficulty
    server.changeMinimumSecurity(500);
    expect(server.minDifficulty).toBe(100);
    expect(server.hackDifficulty).toBe(100);

    server.minDifficulty = 10;
    server.hackDifficulty = 20;
    server.changeMinimumSecurity(100, true);
    expect(server.minDifficulty).toBe(100);
    expect(server.hackDifficulty).toBe(100);

    // Negative delta clamps to 1; normal Hacknet percentage reduction (0.98) works bit-for-bit
    server.minDifficulty = 10;
    server.hackDifficulty = 20;
    server.changeMinimumSecurity(0.98, true);
    expect(server.minDifficulty).toBe(10 * 0.98);
    expect(server.hackDifficulty).toBe(20);

    server.changeMinimumSecurity(-500);
    expect(server.minDifficulty).toBe(1);

    // 4. Server.jsonReviver enforces 1 <= minDifficulty <= hackDifficulty <= 100 and 1 <= baseDifficulty <= 100
    const overMaxServer = JSON.parse(
      JSON.stringify({
        ctor: "Server",
        data: {
          hostname: "over-max",
          ip: "10.0.0.2",
          minDifficulty: 500,
          baseDifficulty: 250,
          hackDifficulty: 999,
        },
      }),
      Reviver,
    ) as Server;
    expect(overMaxServer.minDifficulty).toBe(100);
    expect(overMaxServer.baseDifficulty).toBe(100);
    expect(overMaxServer.hackDifficulty).toBe(100);

    const belowMinServer = JSON.parse(
      JSON.stringify({
        ctor: "Server",
        data: {
          hostname: "below-min",
          ip: "10.0.0.3",
          minDifficulty: 30,
          baseDifficulty: 40,
          hackDifficulty: 5,
        },
      }),
      Reviver,
    ) as Server;
    expect(belowMinServer.minDifficulty).toBe(30);
    expect(belowMinServer.baseDifficulty).toBe(40);
    expect(belowMinServer.hackDifficulty).toBe(30);

    const belowOneServer = JSON.parse(
      JSON.stringify({
        ctor: "Server",
        data: {
          hostname: "below-one",
          ip: "10.0.0.4",
          minDifficulty: -10,
          baseDifficulty: 0,
          hackDifficulty: -5,
        },
      }),
      Reviver,
    ) as Server;
    expect(belowOneServer.minDifficulty).toBe(1);
    expect(belowOneServer.baseDifficulty).toBe(1);
    expect(belowOneServer.hackDifficulty).toBe(1);

    // Valid normal server security values remain bit-for-bit intact
    const normalServer = JSON.parse(
      JSON.stringify({
        ctor: "Server",
        data: {
          hostname: "normal-sec",
          ip: "10.0.0.5",
          minDifficulty: 15,
          baseDifficulty: 45,
          hackDifficulty: 32.5,
        },
      }),
      Reviver,
    ) as Server;
    expect(normalServer.minDifficulty).toBe(15);
    expect(normalServer.baseDifficulty).toBe(45);
    expect(normalServer.hackDifficulty).toBe(32.5);
  });

  test("Q19-D3a: FileMetadata.jsonReviver sanitizes non-numeric/NaN/Infinity/negative timestamps, drops unknown keys, and preserves valid snapshots", () => {
    const fixedNow = 1_700_000_000_000;
    jest.useFakeTimers();
    jest.setSystemTime(fixedNow);

    // 1. JSON.parse with corrupted string/null/negative timestamps and unknown own keys
    const revivedFromJson = JSON.parse(
      JSON.stringify({
        ctor: "FileMetadata",
        data: {
          atime: "bad",
          mtime: null,
          btime: -50,
          extraJunk: 123,
        },
      }),
      Reviver,
    ) as FileMetadata;
    expect(revivedFromJson).toBeInstanceOf(FileMetadata);
    expect(revivedFromJson.atime).toBe(fixedNow);
    expect(revivedFromJson.mtime).toBe(fixedNow);
    expect(revivedFromJson.btime).toBe(fixedNow);
    expect(Object.hasOwn(revivedFromJson, "extraJunk")).toBe(false);
    expect(revivedFromJson.plain()).toStrictEqual({
      atime: fixedNow,
      mtime: fixedNow,
      btime: fixedNow,
    });

    // 2. Direct Reviver invocation with NaN, Infinity, and -0
    const revivedDirect = Reviver("", {
      ctor: "FileMetadata",
      data: {
        atime: Number.NaN,
        mtime: Number.POSITIVE_INFINITY,
        btime: -0,
      },
    }) as FileMetadata;
    expect(revivedDirect).toBeInstanceOf(FileMetadata);
    expect(revivedDirect.atime).toBe(fixedNow);
    expect(revivedDirect.mtime).toBe(fixedNow);
    expect(Object.is(revivedDirect.btime, 0)).toBe(true);

    // 3. Valid timestamps and Replacer key order remain bit-for-bit identical
    const validMeta = JSON.parse(
      JSON.stringify({
        ctor: "FileMetadata",
        data: {
          atime: 123456789000,
          mtime: 946684800000,
          btime: 0,
        },
      }),
      Reviver,
    ) as FileMetadata;
    expect(validMeta.atime).toBe(123456789000);
    expect(validMeta.mtime).toBe(946684800000);
    expect(validMeta.btime).toBe(0);
    const reserialized = JSON.parse(JSON.stringify(validMeta, Replacer)) as {
      ctor: string;
      data: Record<string, unknown>;
    };
    expect(reserialized.ctor).toBe("FileMetadata");
    expect(Object.keys(reserialized.data)).toStrictEqual(["atime", "mtime", "btime"]);

    // 4. ns.getFileMetadata returns finite timestamps after loading a server with corrupt FileMetadata
    loadAllServers(
      JSON.stringify({
        home: {
          ctor: "Server",
          data: {
            hostname: "home",
            ip: "10.0.0.1",
            maxRam: 32,
            hasAdminRights: true,
            serversOnNetwork: ["n00dles"],
            textFiles: {
              ctor: "JSONMap",
              data: [
                [
                  "meta.txt",
                  {
                    ctor: "TextFile",
                    data: {
                      filename: "meta.txt",
                      text: "hello",
                      metadata: {
                        ctor: "FileMetadata",
                        data: { atime: "corrupt", mtime: null, btime: -999 },
                      },
                    },
                  },
                ],
              ],
            },
          },
        },
        n00dles: {
          ctor: "Server",
          data: {
            hostname: "n00dles",
            ip: "10.0.0.2",
            serversOnNetwork: ["home"],
          },
        },
      }),
    );
    const ns = getNS();
    const meta = ns.getFileMetadata("meta.txt", SpecialServers.Home);
    expect(meta).not.toBeNull();
    if (!meta) {
      throw new Error("Expected metadata for meta.txt");
    }
    expect(Number.isFinite(meta.atime) && meta.atime >= 0).toBe(true);
    expect(Number.isFinite(meta.mtime) && meta.mtime >= 0).toBe(true);
    expect(Number.isFinite(meta.btime) && meta.btime >= 0).toBe(true);
  });

  test("Q19-D3b: Script.jsonReviver coerces non-string code/filename/server and repairs invalid metadata", () => {
    const corruptScript = JSON.parse(
      JSON.stringify({
        ctor: "Script",
        data: {
          code: null,
          filename: 123,
          server: { bad: 1 },
          metadata: "corrupt",
          extraJunk: true,
        },
      }),
      Reviver,
    ) as Script;
    expect(corruptScript).toBeInstanceOf(Script);
    expect(corruptScript.code).toBe("");
    expect(corruptScript.filename).toBe("");
    expect(corruptScript.server).toBe("");
    expect(corruptScript.metadata).toBeInstanceOf(FileMetadata);
    expect(Object.hasOwn(corruptScript, "extraJunk")).toBe(false);
    expect(corruptScript.content).toBe("");
    expect(corruptScript.getSize()).toBe(0);
    expect(() => corruptScript.filename.endsWith(".js")).not.toThrow();

    // Additional non-string primitive types
    const primitiveBadScript = JSON.parse(
      JSON.stringify({
        ctor: "Script",
        data: {
          code: 42,
          filename: null,
          server: false,
        },
      }),
      Reviver,
    ) as Script;
    expect(primitiveBadScript.code).toBe("");
    expect(primitiveBadScript.filename).toBe("");
    expect(primitiveBadScript.server).toBe("");

    // Valid Script round-trips cleanly
    const validScript = JSON.parse(
      JSON.stringify({
        ctor: "Script",
        data: {
          code: "export async function main() {}",
          filename: "worker.js",
          server: "home",
          metadata: {
            ctor: "FileMetadata",
            data: { atime: 1000, mtime: 2000, btime: 3000 },
          },
        },
      }),
      Reviver,
    ) as Script;
    expect(validScript.code).toBe("export async function main() {}");
    expect(validScript.filename).toBe("worker.js");
    expect(validScript.server).toBe("home");
    expect(validScript.metadata.btime).toBe(3000);
  });

  test("Q19-D3c: TextFile.jsonReviver coerces non-string filename/text, drops invalid fn/extra keys, and preserves legacy pre-v2.3 fn migration", () => {
    const corruptTextFile = JSON.parse(
      JSON.stringify({
        ctor: "TextFile",
        data: {
          filename: 123,
          text: null,
          fn: { bad: 1 },
          metadata: "corrupt",
          extraJunk: true,
        },
      }),
      Reviver,
    ) as TextFile;
    expect(corruptTextFile).toBeInstanceOf(TextFile);
    expect(corruptTextFile.filename).toBe("");
    expect(corruptTextFile.text).toBe("");
    expect(corruptTextFile.metadata).toBeInstanceOf(FileMetadata);
    expect(Object.hasOwn(corruptTextFile, "fn")).toBe(false);
    expect(Object.hasOwn(corruptTextFile, "extraJunk")).toBe(false);
    expect(corruptTextFile.content).toBe("");
    expect(corruptTextFile.getSize()).toBe(0);

    // Legacy pre-v2.3 TextFile with valid string `fn` still migrates end-to-end through loadAllServers()
    loadAllServers(
      JSON.stringify({
        home: {
          ctor: "Server",
          data: {
            hostname: "home",
            ip: "10.0.0.1",
            maxRam: 32,
            hasAdminRights: true,
            scripts: [],
            textFiles: [
              {
                ctor: "TextFile",
                data: {
                  fn: "legacy-note.txt",
                  text: "hello legacy",
                },
              },
            ],
          },
        },
      }),
    );
    const home = GetServer(SpecialServers.Home);
    const migrated = home?.textFiles.get("legacy-note.txt" as TextFilePath);
    expect(migrated).toBeInstanceOf(TextFile);
    expect(migrated?.filename).toBe("legacy-note.txt");
    expect(migrated?.text).toBe("hello legacy");
    expect(migrated != null && Object.hasOwn(migrated, "fn")).toBe(false);

    // Modern TextFile preserves exact serialized own-key order ["metadata", "filename", "text"]
    const modern = new TextFile("notes.txt" as TextFilePath, "content");
    const serialized = JSON.parse(JSON.stringify(modern, Replacer)) as {
      ctor: string;
      data: Record<string, unknown>;
    };
    expect(serialized.ctor).toBe("TextFile");
    expect(Object.keys(serialized.data)).toStrictEqual(["metadata", "filename", "text"]);
  });
});
