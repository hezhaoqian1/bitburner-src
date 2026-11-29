import { IndustryType } from "@enums";
import { Player } from "@player";
import { initBitNodeMultipliers } from "../../src/BitNode/BitNode";
import { Bladeburner, BladeburnerPromise } from "../../src/Bladeburner/Bladeburner";
import { Corporation, CorporationPromise } from "../../src/Corporation/Corporation";
import { Division } from "../../src/Corporation/Division";
import { IndustryResearchTrees, resetIndustryResearchTrees } from "../../src/Corporation/data/IndustryData";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { getDarkscapeNavigator } from "../../src/DarkNet/effects/effects";
import {
  DarknetEvents,
  getDarknetTopologyRevision,
  prestigeDarknetState,
} from "../../src/DarkNet/models/DarknetStateStore";
import { getDarknetServerOrThrow } from "../../src/DarkNet/utils/darknetServerUtils";
import { GangPromise } from "../../src/Gang/Gang";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { NetscriptPorts } from "../../src/NetscriptPort";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { getSaveData, loadGame } from "../../src/SaveObject";
import { decodeSaveData, encodeJsonSaveString } from "../../src/utils/SaveDataUtils";
import { GetServer } from "../../src/Server/AllServers";
import { backdoor } from "../../src/Terminal/commands/backdoor";
import {
  fixDoImportIssue,
  getFirstDarknetServerAdjacentToDarkWeb,
  getWorkerScriptAndNS,
  initGameEnvironment,
  setupBasicTestingEnvironment,
} from "../jest/Utilities";

fixDoImportIssue();

describe("Audit Wave R5C — SaveObject loadGame atomicity, promise resets, cross-BN Bladeburner stamina, and Darknet backdoor emit", () => {
  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    setupBasicTestingEnvironment();
    resetIndustryResearchTrees();
    prestigeDarknetState(true);
  });

  afterEach(() => {
    prestigeWorkerScripts();
    workerScripts.clear();
    cancelAllPendingSpawns();
    NetscriptPorts.clear();
    resetIndustryResearchTrees();
    if (GetServer(Player.currentServer) !== null) {
      clearDarknet();
    }
    prestigeDarknetState(true);
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test("BUG-5a: loadGame with invalid AllServersSave rejects atomically without mutating global Player or IndustryResearchTrees", async () => {
    Player.money = 1234567;
    const savedPlayerRef = Player;
    IndustryResearchTrees[IndustryType.Agriculture].research("Hi-Tech R&D Laboratory");
    expect(IndustryResearchTrees[IndustryType.Agriculture].researched.has("Hi-Tech R&D Laboratory")).toStrictEqual(
      true,
    );

    const rawSave = await decodeSaveData(await getSaveData(true));
    const parsedSave = JSON.parse(rawSave) as {
      ctor: string;
      data: { PlayerSave: string; AllServersSave: string };
    };
    const parsedPlayerSave = JSON.parse(parsedSave.data.PlayerSave) as { data: { money: number } };
    parsedPlayerSave.data.money = 99999999;
    parsedSave.data.PlayerSave = JSON.stringify(parsedPlayerSave);
    parsedSave.data.AllServersSave = "{}";

    await expect(loadGame(await encodeJsonSaveString(JSON.stringify(parsedSave)))).rejects.toThrow(
      "Server list is empty.",
    );

    // Global Player and IndustryResearchTrees MUST remain untouched from Save A!
    expect(Player === savedPlayerRef).toStrictEqual(true);
    expect(Player.money).toStrictEqual(1234567);
    expect(IndustryResearchTrees[IndustryType.Agriculture].researched.has("Hi-Tech R&D Laboratory")).toStrictEqual(
      true,
    );

    // Also verify corrupt PlayerSave does NOT wipe live corporation IndustryResearchTrees when treeInitialized === true
    const liveCorp = new Corporation({ name: "LiveCorp", seedFunded: true });
    const liveDiv = new Division({ name: "AgriLive", corp: liveCorp, industry: IndustryType.Agriculture });
    liveDiv.researched.add("Hi-Tech R&D Laboratory");
    liveDiv.researched.add("Drones");
    liveDiv.researched.add("Drones - Assembly");
    liveCorp.divisions.set(liveDiv.name, liveDiv);
    Player.corporation = liveCorp;
    resetIndustryResearchTrees();
    const expectedProdMult = liveDiv.getProductionMultiplier();
    expect(expectedProdMult).toBeGreaterThan(1);
    expect(IndustryResearchTrees[IndustryType.Agriculture].researched.has("Drones - Assembly")).toStrictEqual(true);

    const corruptPlayerSaveRaw = await decodeSaveData(await getSaveData(true));
    const corruptPlayerSave = JSON.parse(corruptPlayerSaveRaw) as {
      ctor: string;
      data: { PlayerSave: string; AllServersSave: string };
    };
    corruptPlayerSave.data.PlayerSave = '{"ctor":"NotAPlayer","data":{}}';

    await expect(loadGame(await encodeJsonSaveString(JSON.stringify(corruptPlayerSave)))).rejects.toThrow();

    expect(Player === savedPlayerRef).toStrictEqual(true);
    expect(IndustryResearchTrees[IndustryType.Agriculture].researched.has("Drones - Assembly")).toStrictEqual(true);
    expect(liveDiv.getProductionMultiplier()).toStrictEqual(expectedProdMult);
  });

  test("BUG-5b: loadGame resets stale CorporationPromise, GangPromise, and BladeburnerPromise across reloads", async () => {
    const encodedSave = await getSaveData(true);

    const staleCorp = new Promise<never>(() => undefined);
    const staleGang = new Promise<never>(() => undefined);
    const staleBb = new Promise<never>(() => undefined);
    CorporationPromise.promise = staleCorp;
    CorporationPromise.resolve = jest.fn();
    GangPromise.promise = staleGang;
    GangPromise.resolve = jest.fn();
    BladeburnerPromise.promise = staleBb;
    BladeburnerPromise.resolve = jest.fn();

    await loadGame(encodedSave);

    expect(CorporationPromise.promise).toBeNull();
    expect(CorporationPromise.resolve).toBeNull();
    expect(GangPromise.promise).toBeNull();
    expect(GangPromise.resolve).toBeNull();
    expect(BladeburnerPromise.promise).toBeNull();
    expect(BladeburnerPromise.resolve).toBeNull();
  });

  test("BUG-3 cross-BN: loadGame from BN13 into BN1 recalculates missing Bladeburner stamina using BN1 multipliers", async () => {
    Player.bitNodeN = 1;
    Player.sourceFiles.set(7, 3);
    initBitNodeMultipliers();
    Player.exp.agility = 1e6;
    Player.updateSkillLevels();
    const bn1Bladeburner = new Bladeburner();
    bn1Bladeburner.calculateMaxStamina(Player);
    const expectedBn1MaxStamina = bn1Bladeburner.maxStamina;
    Player.bladeburner = bn1Bladeburner;

    const rawSave = await decodeSaveData(await getSaveData(true));
    const parsedSave = JSON.parse(rawSave) as { ctor: string; data: { PlayerSave: string } };
    const parsedPlayer = JSON.parse(parsedSave.data.PlayerSave) as {
      data: { bladeburner: { data: { stamina: unknown; maxStamina: unknown } } };
    };
    parsedPlayer.data.bladeburner.data.stamina = null;
    parsedPlayer.data.bladeburner.data.maxStamina = 0;
    parsedSave.data.PlayerSave = JSON.stringify(parsedPlayer);
    const bn1Serialized = await encodeJsonSaveString(JSON.stringify(parsedSave));

    // Switch live environment to BN13 (AgilityLevelMultiplier = 0.25) before loading BN1 save
    Player.bitNodeN = 13;
    initBitNodeMultipliers();
    Player.updateSkillLevels();

    await loadGame(bn1Serialized);

    expect(Player.bitNodeN).toStrictEqual(1);
    expect(Player.bladeburner).not.toBeNull();
    expect(Player.bladeburner?.maxStamina).toBeCloseTo(expectedBn1MaxStamina, 6);
    expect(Player.bladeburner?.stamina).toBeCloseTo(expectedBn1MaxStamina, 6);
  });

  test("BUG-12 backdoor: Singularity installBackdoor and Terminal backdoor on DarknetServer emit DarknetEvents once on false -> true", async () => {
    Player.sourceFiles.set(4, 3);
    Player.sourceFiles.set(15, 1);
    getDarkscapeNavigator();

    const targetHost = getFirstDarknetServerAdjacentToDarkWeb();
    const target = getDarknetServerOrThrow(targetHost);
    target.hasAdminRights = true;
    target.backdoorInstalled = false;
    target.requiredHackingSkill = 1;
    Player.exp.hacking = 1e9;
    Player.updateSkillLevels();
    Player.currentServer = target.hostname;

    const listener = jest.fn();
    const unsub = DarknetEvents.subscribe(listener);
    try {
      // 1. Singularity installBackdoor() on DarknetServer emits once and bumps topologyRevision
      const revBeforeSingularity = getDarknetTopologyRevision();
      const { ws, ns } = getWorkerScriptAndNS(target.hostname);
      target.runScript(ws.scriptRef);
      workerScripts.set(ws.pid, ws);
      jest.useFakeTimers();
      const installPromise = ns.singularity.installBackdoor();
      jest.runAllTimers();
      await installPromise;
      jest.useRealTimers();

      expect(target.backdoorInstalled).toStrictEqual(true);
      expect(getDarknetTopologyRevision()).toStrictEqual(revBeforeSingularity + 1);
      expect(listener).toHaveBeenCalledTimes(1);

      // Re-installing backdoor when already installed does not spuriously emit again
      jest.useFakeTimers();
      const repeatPromise = ns.singularity.installBackdoor();
      jest.runAllTimers();
      await repeatPromise;
      jest.useRealTimers();
      expect(listener).toHaveBeenCalledTimes(1);

      // 2. Terminal `backdoor` command on DarknetServer emits once on false -> true
      target.backdoorInstalled = false;
      const revBeforeTerm = getDarknetTopologyRevision();
      jest.useFakeTimers();
      const action = backdoor([], target);
      expect(action).toBeDefined();
      jest.runAllTimers();
      await action?.finished;
      jest.useRealTimers();
      expect(target.backdoorInstalled).toStrictEqual(true);
      expect(getDarknetTopologyRevision()).toStrictEqual(revBeforeTerm + 1);
      expect(listener).toHaveBeenCalledTimes(2);
    } finally {
      unsub();
    }
  });
});
