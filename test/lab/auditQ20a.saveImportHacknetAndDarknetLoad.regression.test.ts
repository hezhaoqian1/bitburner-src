import { CodingContractName, CompletedProgramName, LiteratureName, MessageFilename } from "@enums";
import { Player } from "@player";
import { CodingContract } from "../../src/CodingContract/Contract";
import { ModelIds, NET_WIDTH } from "../../src/DarkNet/Enums";
import { clearDarknet, initDarkwebServer, loadDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { DarknetState } from "../../src/DarkNet/models/DarknetStateStore";
import { getNetDepth } from "../../src/DarkNet/utils/darknetLabyrinthMeta";
import * as Electron from "../../src/Electron";
import {
  hasHacknetServers,
  processHacknetEarnings,
  purchaseHacknet,
  reconcilePlayerHacknetNodes,
} from "../../src/Hacknet/HacknetHelpers";
import { HacknetServer } from "../../src/Hacknet/HacknetServer";
import { resolveProgramFilePath } from "../../src/Paths/ProgramFilePath";
import { resolveScriptFilePath } from "../../src/Paths/ScriptFilePath";
import { resolveTextFilePath } from "../../src/Paths/TextFilePath";
import { getImportDataFromSaveData, getSaveData, importGame, loadGame } from "../../src/SaveObject";
import { Script } from "../../src/Script/Script";
import {
  AddToAllServers,
  DeleteServer,
  GetServer,
  connectServers,
  createUniqueRandomIp,
  disconnectServers,
} from "../../src/Server/AllServers";
import { DarknetServer } from "../../src/Server/DarknetServer";
import { Server } from "../../src/Server/Server";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Settings } from "../../src/Settings/Settings";
import { TextFile } from "../../src/TextFile";
import * as db from "../../src/db";
import type { SaveData } from "../../src/types";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { Reviver } from "../../src/utils/GenericReviver";
import { decodeSaveData, encodeJsonSaveString } from "../../src/utils/SaveDataUtils";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

const DO_NOT_FAKE_EXCEPT_DATE_AND_TIMEOUT = [
  "hrtime",
  "nextTick",
  "performance",
  "queueMicrotask",
  "requestAnimationFrame",
  "cancelAnimationFrame",
  "requestIdleCallback",
  "cancelIdleCallback",
  "setImmediate",
  "clearImmediate",
  "setInterval",
  "clearInterval",
] as const;

describe("Wave Q20-A: Save Import Validation, Hacknet Capacity Load Sync & Darknet Migration/Orphan Relocation", () => {
  let originalSuppressLoadPopups = false;

  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    originalSuppressLoadPopups = Settings.SuppressLoadPopups;
    Settings.SuppressLoadPopups = true;
    setupBasicTestingEnvironment();
    clearDarknet();
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    clearDarknet();
    Settings.SuppressLoadPopups = originalSuppressLoadPopups;
    jest.restoreAllMocks();
  });

  test("Q20-A1: getImportDataFromSaveData and importGame reject corrupt saves before writing IndexedDB (with and without overrideSettings)", async () => {
    jest.useFakeTimers({ doNotFake: [...DO_NOT_FAKE_EXCEPT_DATE_AND_TIMEOUT] });
    const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const saveSpy = jest.spyOn(db, "save").mockImplementation((__data: SaveData) => Promise.resolve());
    const pushImportSpy = jest.spyOn(Electron, "pushImportResult").mockImplementation(() => {});
    const dialogSpy = jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});

    try {
      const validSave = await getSaveData(true);
      const decodedValid = JSON.parse(await decodeSaveData(validSave)) as {
        ctor: string;
        data: Record<string, unknown>;
      };

      const makeCorruptSave = async (overrides: Record<string, unknown>): Promise<SaveData> =>
        encodeJsonSaveString(
          JSON.stringify({
            ctor: "BitburnerSaveObject",
            data: { ...structuredClone(decodedValid.data), ...overrides },
          }),
        );

      const corruptVariants: readonly [string, SaveData][] = [
        ["raw garbage string", "not-a-valid-bitburner-save"],
        ["corrupt AllServersSave JSON", await makeCorruptSave({ AllServersSave: "{bad-servers-json" })],
        ["AllServersSave missing home", await makeCorruptSave({ AllServersSave: JSON.stringify({}) })],
        ["non-string CompaniesSave", await makeCorruptSave({ CompaniesSave: 12345 })],
        ["corrupt PlayerSave JSON", await makeCorruptSave({ PlayerSave: "{bad-player-json" })],
      ];

      for (const [__label, corruptSave] of corruptVariants) {
        await expect(getImportDataFromSaveData(corruptSave)).rejects.toThrow();

        // Direct import without overrideSettings MUST NOT overwrite IndexedDB or signal import success
        saveSpy.mockClear();
        pushImportSpy.mockClear();
        dialogSpy.mockClear();
        await importGame(corruptSave);
        expect(saveSpy).toHaveBeenCalledTimes(0);
        expect(pushImportSpy).toHaveBeenCalledTimes(0);
        expect(dialogSpy).toHaveBeenCalledTimes(1);

        // Import with overrideSettings MUST ALSO reject corrupt payloads without overwriting IndexedDB
        saveSpy.mockClear();
        pushImportSpy.mockClear();
        dialogSpy.mockClear();
        await importGame(corruptSave, { SyncSteamAchievements: false });
        expect(saveSpy).toHaveBeenCalledTimes(0);
        expect(pushImportSpy).toHaveBeenCalledTimes(0);
        expect(dialogSpy).toHaveBeenCalledTimes(1);
      }

      // Valid save still imports cleanly without overrideSettings
      saveSpy.mockClear();
      pushImportSpy.mockClear();
      dialogSpy.mockClear();
      await importGame(validSave);
      expect(saveSpy).toHaveBeenCalledTimes(1);
      expect(pushImportSpy).toHaveBeenCalledTimes(1);
      expect(pushImportSpy).toHaveBeenCalledWith(true);
      expect(dialogSpy).toHaveBeenCalledTimes(0);

      // Legacy save with malformed SettingsSave + overrideSettings remains importable (auditS1 A1c contract)
      saveSpy.mockClear();
      pushImportSpy.mockClear();
      dialogSpy.mockClear();
      const legacyBadSettingsSave = await makeCorruptSave({ SettingsSave: "{not-json" });
      await importGame(legacyBadSettingsSave, { SyncSteamAchievements: false });
      expect(saveSpy).toHaveBeenCalledTimes(1);
      expect(pushImportSpy).toHaveBeenCalledTimes(1);
      expect(dialogSpy).toHaveBeenCalledTimes(0);
    } finally {
      errSpy.mockRestore();
    }
  });

  test("Q20-A2: reconcilePlayerHacknetNodes syncs out-of-sync HashManager.capacity on load while preserving Save.test.ts elevated capacity contract", async () => {
    Player.sourceFiles.set(9, 1);
    Player.bitNodeOptions.disableHacknetServer = false;
    Player.money = 1e15;
    expect(hasHacknetServers()).toBe(true);

    const purchasedIndex = purchaseHacknet();
    expect(purchasedIndex).toBe(0);
    const hserver = GetServer("hacknet-server-0");
    expect(hserver).toBeInstanceOf(HacknetServer);
    if (!(hserver instanceof HacknetServer)) {
      throw new Error("Expected hacknet-server-0 to be a HacknetServer");
    }

    hserver.upgradeCache(2);
    expect(hserver.hashCapacity).toBe(256);

    // 1. Valid hacknetNodes list with corrupted/zero capacity -> restored to 256 so hashes accrue instead of being discarded
    Player.hashManager.capacity = 0;
    Player.hashManager.hashes = 0;
    reconcilePlayerHacknetNodes();
    expect(Player.hashManager.capacity).toBe(256);
    processHacknetEarnings(50);
    expect(Player.hashManager.hashes).toBeGreaterThan(0);

    // 2. Inflated capacity beyond MaxCache upper bound -> clamped back to actual server capacity
    Player.hashManager.capacity = 1e30;
    reconcilePlayerHacknetNodes();
    expect(Player.hashManager.capacity).toBe(256);

    // 3. End-to-end loadGame with sanitized null capacity in PlayerSave (while hacknetNodes list is valid) -> synced on load
    const rawSave = await getSaveData(true);
    const decoded = JSON.parse(await decodeSaveData(rawSave)) as { ctor: string; data: Record<string, unknown> };
    const parsedPlayer = JSON.parse(decoded.data.PlayerSave as string) as {
      ctor: string;
      data: { hashManager: { ctor: string; data: Record<string, unknown> } };
    };
    parsedPlayer.data.hashManager.data.capacity = null;
    decoded.data.PlayerSave = JSON.stringify(parsedPlayer);
    const corruptedCapSave = await encodeJsonSaveString(JSON.stringify(decoded));
    expect(await loadGame(corruptedCapSave)).toBe(true);
    expect(Player.hashManager.capacity).toBe(256);

    // 4. Stale non-zero capacity with zero owned HacknetServers -> reset to 0
    Player.hacknetNodes = [];
    Player.hashManager.capacity = 500;
    reconcilePlayerHacknetNodes();
    expect(Player.hashManager.capacity).toBe(0);

    // 5. Preserve upstream Save.test.ts:286,359 capacity contract (1 SF9.3 server cache=5 -> hashCapacity=1024, saved capacity=1000)
    const reloadedServer = GetServer("hacknet-server-0");
    if (!(reloadedServer instanceof HacknetServer)) {
      throw new Error("Expected reloaded hacknet-server-0 to be a HacknetServer");
    }
    reloadedServer.cache = 5;
    reloadedServer.updateHashCapacity();
    expect(reloadedServer.hashCapacity).toBe(1024);
    Player.hacknetNodes = [reloadedServer.hostname];
    Player.hashManager.capacity = 1000;
    reconcilePlayerHacknetNodes();
    expect(Player.hashManager.capacity).toBe(1000);
  });

  test("Q20-A3: initDarkwebServer preserves textFiles, messages, and programs alongside scripts and contracts during pre-v3 legacy darkweb migration", () => {
    const existing = GetServer(SpecialServers.DarkWeb);
    if (existing) {
      disconnectServers(existing, Player.getHomeComputer());
      DeleteServer(SpecialServers.DarkWeb);
    }

    const legacyDarkweb = new Server({
      hostname: SpecialServers.DarkWeb,
      maxRam: 16,
      adminRights: true,
    });

    const scriptPath = resolveScriptFilePath("legacy-darkweb.js");
    const textPath = resolveTextFilePath("legacy-notes.txt");
    const customProgram = resolveProgramFilePath("custom-tool.exe");
    if (!scriptPath || !textPath || !customProgram) {
      throw new Error("Failed to resolve fixture file paths");
    }

    legacyDarkweb.scripts.set(
      scriptPath,
      new Script(scriptPath, "export async function main() {}", SpecialServers.DarkWeb),
    );
    legacyDarkweb.contracts.push(new CodingContract("legacy-contract.cct", CodingContractName.FindLargestPrimeFactor));
    legacyDarkweb.textFiles.set(textPath, new TextFile(textPath, "preserved legacy notes"));
    legacyDarkweb.messages.push(LiteratureName.TheHiddenWorld, MessageFilename.TruthGazer);
    legacyDarkweb.programs.push(CompletedProgramName.bruteSsh, customProgram);

    AddToAllServers(legacyDarkweb);
    connectServers(Player.getHomeComputer(), legacyDarkweb);
    expect(Player.hasTorRouter()).toBe(true);

    initDarkwebServer();

    const migrated = GetServer(SpecialServers.DarkWeb);
    expect(migrated).toBeInstanceOf(DarknetServer);
    expect(migrated?.scripts.get(scriptPath)?.code).toBe("export async function main() {}");
    expect(migrated?.contracts.map((contract) => contract.fn)).toContain("legacy-contract.cct");
    expect(migrated?.textFiles.get(textPath)?.text).toBe("preserved legacy notes");
    expect(migrated?.messages).toEqual([LiteratureName.TheHiddenWorld, MessageFilename.TruthGazer]);
    expect(migrated?.programs).toEqual([CompletedProgramName.bruteSsh, customProgram]);
    expect(migrated?.serversOnNetwork).toContain(SpecialServers.Home);
  });

  test("Q20-A4: loadDarknet relocates reviver-normalized (-1, -1) non-stationary Darknet servers without overwriting valid saved grid coordinates", () => {
    const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      initDarkwebServer();
      clearDarknet();

      // Revive a corrupted non-stationary DarknetServer with out-of-range coords -> jsonReviver normalizes to (-1, -1)
      const revivedOrphan: unknown = JSON.parse(
        JSON.stringify({
          ctor: "DarknetServer",
          data: {
            hostname: "dnet-corrupt-orphan",
            ip: createUniqueRandomIp(),
            maxRam: 16,
            password: "pw",
            modelId: ModelIds.NoPassword,
            staticPasswordHint: "hint",
            passwordHintData: "",
            difficulty: 2,
            depth: -5,
            leftOffset: 999,
            hasStasisLink: false,
            blockedRam: 0,
            logTrafficInterval: 60000,
            requiredCharismaSkill: 10,
            isStationary: false,
          },
        }),
        Reviver,
      );
      expect(revivedOrphan).toBeInstanceOf(DarknetServer);
      if (!(revivedOrphan instanceof DarknetServer)) {
        throw new Error("Expected revived server to be a DarknetServer");
      }
      expect(revivedOrphan.depth).toBe(-1);
      expect(revivedOrphan.leftOffset).toBe(-1);

      const validSaved = new DarknetServer({
        hostname: "dnet-valid-saved",
        ip: createUniqueRandomIp(),
        maxRam: 16,
        password: "pw",
        modelId: ModelIds.NoPassword,
        staticPasswordHint: "hint",
        passwordHintData: "",
        difficulty: 2,
        depth: 2,
        leftOffset: 3,
        hasStasisLink: false,
        blockedRam: 0,
        logTrafficInterval: 60000,
        requiredCharismaSkill: 10,
        isStationary: false,
      });

      const stationarySpecial = new DarknetServer({
        hostname: "dnet-stationary-special",
        ip: createUniqueRandomIp(),
        maxRam: 16,
        password: "pw",
        modelId: ModelIds.NoPassword,
        staticPasswordHint: "hint",
        passwordHintData: "",
        difficulty: 2,
        depth: -1,
        leftOffset: -1,
        hasStasisLink: false,
        blockedRam: 0,
        logTrafficInterval: 60000,
        requiredCharismaSkill: 10,
        isStationary: true,
      });

      // Register orphan BEFORE validSaved so two-pass placement is proven not to steal (2, 3)
      AddToAllServers(revivedOrphan);
      AddToAllServers(validSaved);
      AddToAllServers(stationarySpecial);

      loadDarknet();

      // Valid saved server keeps its exact grid cell
      expect(validSaved.depth).toBe(2);
      expect(validSaved.leftOffset).toBe(3);
      expect(DarknetState.Network[2][3]).toBe(validSaved);

      // Corrupted (-1, -1) non-stationary server is relocated onto a valid in-bounds grid cell
      expect(GetServer(revivedOrphan.hostname)).toBe(revivedOrphan);
      expect(revivedOrphan.depth).toBeGreaterThanOrEqual(0);
      expect(revivedOrphan.depth).toBeLessThan(getNetDepth());
      expect(revivedOrphan.leftOffset).toBeGreaterThanOrEqual(0);
      expect(revivedOrphan.leftOffset).toBeLessThan(NET_WIDTH);
      expect(DarknetState.Network[revivedOrphan.depth][revivedOrphan.leftOffset]).toBe(revivedOrphan);

      // Stationary (-1, -1) special server is not relocated onto the movable grid
      expect(stationarySpecial.depth).toBe(-1);
      expect(stationarySpecial.leftOffset).toBe(-1);
    } finally {
      errSpy.mockRestore();
    }
  });
});
