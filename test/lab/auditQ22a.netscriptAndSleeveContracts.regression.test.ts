import { fixDoImportIssue, getNS, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";
import { AugmentationName } from "@enums";
import { Player } from "@player";
import { Augmentations } from "../../src/Augmentation/Augmentations";
import { getBitNodeMultipliers } from "../../src/BitNode/BitNode";
import { FragmentById } from "../../src/CotMG/Fragment";
import { staneksGift } from "../../src/CotMG/Helper";
import { clearDarknet, initDarkwebServer } from "../../src/DarkNet/controllers/NetworkGenerator";
import { defaultMultipliers, scaleMultipliers } from "../../src/PersonObjects/Multipliers";
import { Sleeve } from "../../src/PersonObjects/Sleeve/Sleeve";
import { recalculateNumberOfOwnedSleeves } from "../../src/PersonObjects/Sleeve/SleeveCovenantPurchases";
import {
  AddToAllServers,
  DeleteServer,
  GetServer,
  connectServers,
  disconnectServers,
} from "../../src/Server/AllServers";
import { DarknetServer } from "../../src/Server/DarknetServer";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import type { IPAddress } from "../../src/Types/strings";

fixDoImportIssue();

describe("Wave Q22-A: Sleeve API Access, getBitNodeMultipliers Default Level, Pre-TOR darkweb & ZOE Stanek Sync", () => {
  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    setupBasicTestingEnvironment();
    staneksGift.fragments.length = 0;
    staneksGift.justCharged = false;
    staneksGift.isBonusCharging = false;
    staneksGift.storedCycles = 0;
    Player.bitNodeN = 1;
    Player.sourceFiles.clear();
    Player.activeSourceFiles.clear();
    Player.bitNodeOptions.sourceFileOverrides.clear();
    Player.augmentations = [];
    Player.queuedAugmentations = [];
    Player.sleeves = [];
    Player.sleevesFromCovenant = 0;
    Player.entropy = 0;
  });

  afterEach(() => {
    DeleteServer("q22a-island-dnet");
    staneksGift.fragments.length = 0;
    staneksGift.justCharged = false;
    clearDarknet();
    Player.sourceFiles.clear();
    Player.activeSourceFiles.clear();
    Player.bitNodeOptions.sourceFileOverrides.clear();
    Player.sleeves = [];
    jest.restoreAllMocks();
  });

  test("Q22-A1: ns.sleeve.* remains accessible when SF10 is owned permanently even if sourceFileOverrides disables SF10", () => {
    Player.bitNodeN = 1;
    Player.sourceFiles.set(10, 3);
    Player.bitNodeOptions.sourceFileOverrides.set(10, 0);
    Player.activeSourceFiles.set(10, 0);
    recalculateNumberOfOwnedSleeves();
    expect(Player.sleeves.length).toBeGreaterThan(0);

    const ns = getNS();
    expect(ns.sleeve.getNumSleeves()).toBe(Player.sleeves.length);
    expect(ns.sleeve.getSleeve(0).memory).toBe(Player.sleeves[0].memory);
    expect(() => ns.sleeve.setToIdle(0)).not.toThrow();
    expect(ns.sleeve.getTask(0)).toBeNull();
    expect(ns.sleeve.getSleeveAugmentations(0)).toEqual([]);
    expect(ns.sleeve.getSleeveCost()).toBeGreaterThan(0);
    expect(ns.sleeve.setToShockRecovery(0)).toBe(true);

    // BN10-only Covenant purchase APIs still require being in BitNode 10
    expect(() => ns.sleeve.purchaseSleeve()).toThrow("You must be in BitNode 10");
    expect(() => ns.sleeve.upgradeMemory(0, 1)).toThrow("You must be in BitNode 10");

    // Without BN10 or permanent SF10, Sleeve API access is still rejected
    Player.sourceFiles.delete(10);
    Player.activeSourceFiles.delete(10);
    expect(() => ns.sleeve.getNumSleeves()).toThrow("do not currently have access to the Sleeve API");
  });

  test("Q22-A2: ns.getBitNodeMultipliers(n) defaults lvl using activeSourceFileLvl(n) + 1 instead of Player.bitNodeN", () => {
    Player.bitNodeN = 1;
    Player.sourceFiles.set(5, 1);
    Player.activeSourceFiles.set(5, 1);
    Player.sourceFiles.set(1, 3);
    Player.activeSourceFiles.set(1, 3);
    Player.sourceFiles.set(12, 1);
    Player.activeSourceFiles.set(12, 1);

    const ns = getNS();

    // Querying BN12 with omitted lvl must use activeSourceFileLvl(12) + 1 = 2, NOT activeSourceFileLvl(1) + 1 = 4
    const expectedBn12Lvl2 = Object.assign({}, getBitNodeMultipliers(12, 2));
    const wrongBn12Lvl4 = Object.assign({}, getBitNodeMultipliers(12, 4));
    expect(expectedBn12Lvl2).not.toEqual(wrongBn12Lvl4);
    expect(ns.getBitNodeMultipliers(12)).toEqual(expectedBn12Lvl2);

    // Explicit lvl override and no-arg current-BitNode default continue to match
    expect(ns.getBitNodeMultipliers(12, 3)).toEqual(Object.assign({}, getBitNodeMultipliers(12, 3)));
    expect(ns.getBitNodeMultipliers()).toEqual(Object.assign({}, getBitNodeMultipliers(1, 4)));

    // Validation still rejects invalid BitNodes and invalid levels
    expect(() => ns.getBitNodeMultipliers(99)).toThrow("Invalid BitNode: 99");
    expect(() => ns.getBitNodeMultipliers(12, 0)).toThrow();
    expect(() => ns.getBitNodeMultipliers(12, 1.5)).toThrow();
  });

  test("Q22-A3: ns.serverExists('darkweb') returns false pre-TOR (matching getServer) and true post-TOR or for dnet islands", () => {
    const home = Player.getHomeComputer();
    home.programs = home.programs.filter((p) => p !== "DarkscapeNavigator.exe");
    const existingDarkweb = GetServer(SpecialServers.DarkWeb);
    if (existingDarkweb) {
      disconnectServers(home, existingDarkweb);
    }
    initDarkwebServer();

    const darkweb = GetServer(SpecialServers.DarkWeb);
    if (!(darkweb instanceof DarknetServer)) {
      throw new Error("Expected darkweb to be a DarknetServer");
    }
    disconnectServers(home, darkweb);
    expect(darkweb.serversOnNetwork).toHaveLength(0);

    const ns = getNS();

    // Pre-TOR isolated darkweb must return false for both hostname and IP, matching ns.getServer throwing
    expect(ns.serverExists(SpecialServers.DarkWeb)).toBe(false);
    expect(ns.serverExists(darkweb.ip)).toBe(false);
    expect(() => ns.getServer(SpecialServers.DarkWeb)).toThrow("Invalid host");

    // Post-TOR connected darkweb returns true and ns.getServer succeeds
    connectServers(home, darkweb);
    expect(ns.serverExists(SpecialServers.DarkWeb)).toBe(true);
    expect(ns.serverExists(darkweb.ip)).toBe(true);
    expect(ns.getServer(SpecialServers.DarkWeb).hostname).toBe(SpecialServers.DarkWeb);

    // Disconnected non-darkweb DarknetServer island still returns true (matching helpers.getServer)
    const island = new DarknetServer({
      hostname: "q22a-island-dnet",
      ip: "198.51.100.42" as IPAddress,
      maxRam: 16,
      depth: 2,
      leftOffset: 3,
    });
    AddToAllServers(island);
    expect(island.serversOnNetwork).toHaveLength(0);
    expect(ns.serverExists(island.hostname)).toBe(true);
    expect(ns.serverExists(island.ip)).toBe(true);
    expect(ns.getServer(island.hostname).hostname).toBe(island.hostname);
  });

  test("Q22-A4: Sleeve.installAugmentation(ZOE) immediately recalculates Stanek's Gift sleeve multipliers across all ZOE sleeves", () => {
    Player.bitNodeN = 10;
    Player.sourceFiles.set(10, 3);
    Player.activeSourceFiles.set(10, 3);
    Player.sourceFiles.set(13, 3);
    Player.activeSourceFiles.set(13, 3);
    Player.augmentations.push({ name: AugmentationName.StaneksGift1, level: 1 });
    Player.applyEntropy(Player.entropy);
    const baselinePlayerHackingMult = Player.mults.hacking;
    recalculateNumberOfOwnedSleeves();
    expect(Player.sleeves.length).toBeGreaterThanOrEqual(2);

    const frag0 = FragmentById(0);
    if (!frag0) {
      throw new Error("Expected Stanek Fragment 0");
    }
    expect(staneksGift.place(0, 0, 0, frag0)).toBe(true);
    const activeFrag = staneksGift.findFragment(0, 0);
    if (!activeFrag) {
      throw new Error("Expected placed Fragment 0 at (0, 0)");
    }
    staneksGift.charge(activeFrag, 500);
    staneksGift.process(1);

    const playerMultBefore = Player.mults.hacking;
    expect(playerMultBefore).toBeGreaterThan(baselinePlayerHackingMult);

    const [sleeve0, sleeve1] = Player.sleeves;
    expect(sleeve0.mults.hacking).toBe(1);
    expect(sleeve1.mults.hacking).toBe(1);

    const expectedOneZoeMults = staneksGift.calculateMults();
    scaleMultipliers(expectedOneZoeMults, 3 / (1 + 2));
    const expectedTwoZoeMults = staneksGift.calculateMults();
    scaleMultipliers(expectedTwoZoeMults, 3 / (2 + 2));
    expect(expectedOneZoeMults.hacking).toBeGreaterThan(expectedTwoZoeMults.hacking);
    expect(expectedTwoZoeMults.hacking).toBeGreaterThan(1);

    // 1. Installing ZOE on sleeve0 immediately applies 1-ZOE Stanek scaling without double-multiplying Player
    sleeve0.installAugmentation(Augmentations[AugmentationName.ZOE]);
    expect(sleeve0.mults.hacking).toBeCloseTo(expectedOneZoeMults.hacking, 10);
    expect(sleeve1.mults.hacking).toBe(1);
    expect(Player.mults.hacking).toBeCloseTo(playerMultBefore, 10);

    // 2. Installing ZOE on sleeve1 immediately re-scales BOTH sleeve0 and sleeve1 to 3 / (2 + 2) = 0.75
    sleeve1.installAugmentation(Augmentations[AugmentationName.ZOE]);
    expect(sleeve0.mults.hacking).toBeCloseTo(expectedTwoZoeMults.hacking, 10);
    expect(sleeve1.mults.hacking).toBeCloseTo(expectedTwoZoeMults.hacking, 10);
    expect(Player.mults.hacking).toBeCloseTo(playerMultBefore, 10);

    // 3. Installing ZOE on a detached Sleeve not in Player.sleeves does not throw or alter Player multipliers
    const detached = new Sleeve();
    detached.mults = defaultMultipliers();
    expect(() => detached.installAugmentation(Augmentations[AugmentationName.ZOE])).not.toThrow();
    expect(Player.mults.hacking).toBeCloseTo(playerMultBefore, 10);
  });
});
