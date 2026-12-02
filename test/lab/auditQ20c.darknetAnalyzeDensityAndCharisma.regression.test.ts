import { CompanyName, JobName } from "@enums";
import { Player } from "@player";
import { Companies } from "../../src/Company/Companies";
import { CompanyPositions } from "../../src/Company/CompanyPositions";
import { LOW_LEVEL_SERVER_DENSITY, ModelIds, NET_WIDTH } from "../../src/DarkNet/Enums";
import {
  addLabyrinth,
  clearDarknet,
  initDarkwebServer,
  populateDarknet,
} from "../../src/DarkNet/controllers/NetworkGenerator";
import { addLowLevelServersIfNeeded } from "../../src/DarkNet/controllers/NetworkMovement";
import { addServerToNetwork } from "../../src/DarkNet/controllers/NetworkTopology";
import { getMultiplierFromCharisma } from "../../src/DarkNet/effects/effects";
import { prestigeDarknetState } from "../../src/DarkNet/models/DarknetStateStore";
import { getAllDarknetServers } from "../../src/DarkNet/utils/darknetNetworkUtils";
import { getDarknetServerOrThrow } from "../../src/DarkNet/utils/darknetServerUtils";
import { AddToAllServers, createUniqueRandomIp } from "../../src/Server/AllServers";
import { DarknetServer } from "../../src/Server/DarknetServer";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Terminal } from "../../src/Terminal";
import { Output } from "../../src/Terminal/OutputTypes";
import { analyze } from "../../src/Terminal/commands/analyze";
import { calculateCompanyWorkStats } from "../../src/Work/Formulas";
import {
  fixDoImportIssue,
  getFirstDarknetServerAdjacentToDarkWeb,
  initGameEnvironment,
  setupBasicTestingEnvironment,
} from "../jest/Utilities";

fixDoImportIssue();

function makeGridDarknetServer(hostname: string, depth: number, leftOffset: number): DarknetServer {
  return new DarknetServer({
    hostname,
    ip: createUniqueRandomIp(),
    maxRam: 16,
    password: "pw",
    modelId: ModelIds.NoPassword,
    staticPasswordHint: "hint",
    passwordHintData: "",
    difficulty: depth,
    depth,
    leftOffset,
    hasStasisLink: false,
    blockedRam: 0,
    logTrafficInterval: 60000,
    requiredCharismaSkill: 10,
    isStationary: false,
  });
}

describe("Wave Q20-C: Darknet analyze() Status Lines, Low-Level Density Accounting & Charisma Multiplier Guards", () => {
  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    prestigeDarknetState(true);
    setupBasicTestingEnvironment();
    Player.sourceFiles.set(15, 1);
    clearDarknet();
    populateDarknet();
    Terminal.clear();
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    Terminal.clear();
    Player.currentServer = SpecialServers.Home;
    clearDarknet();
    prestigeDarknetState(true);
    jest.restoreAllMocks();
  });

  test("Q20-C1: analyze prints Stasis link and Backdoor status on Darknet servers even when blockedRam is 0", async () => {
    jest.useFakeTimers();
    const host = getFirstDarknetServerAdjacentToDarkWeb();
    const server = getDarknetServerOrThrow(host);
    Player.currentServer = host;

    // 1. blockedRam === 0 -> MUST still report Stasis link and Backdoor status without printing blocked RAM line
    server.blockedRam = 0;
    server.hasStasisLink = true;
    server.backdoorInstalled = true;
    Terminal.clear();

    const actionUnblocked = analyze([]);
    expect(actionUnblocked).toBeDefined();
    jest.advanceTimersByTime(1000);
    await actionUnblocked?.finished;

    const unblockedLines = Terminal.outputHistory.map((entry) => (entry instanceof Output ? entry.text : ""));
    expect(unblockedLines).toContain("Stasis link: YES");
    expect(unblockedLines).toContain("Backdoor: YES");
    expect(unblockedLines.some((line) => line.startsWith("RAM blocked by owner:"))).toBe(false);

    // 2. blockedRam === 0 with false flags -> prints NO accurately
    server.hasStasisLink = false;
    server.backdoorInstalled = false;
    Terminal.clear();

    const actionFalseFlags = analyze([]);
    expect(actionFalseFlags).toBeDefined();
    jest.advanceTimersByTime(1000);
    await actionFalseFlags?.finished;

    const falseFlagLines = Terminal.outputHistory.map((entry) => (entry instanceof Output ? entry.text : ""));
    expect(falseFlagLines).toContain("Stasis link: NO");
    expect(falseFlagLines).toContain("Backdoor: NO");

    // 3. blockedRam > 0 -> prints RAM blocked by owner alongside Stasis link and Backdoor status
    server.blockedRam = 8;
    server.hasStasisLink = true;
    server.backdoorInstalled = false;
    Terminal.clear();

    const actionBlocked = analyze([]);
    expect(actionBlocked).toBeDefined();
    jest.advanceTimersByTime(1000);
    await actionBlocked?.finished;

    const blockedLines = Terminal.outputHistory.map((entry) => (entry instanceof Output ? entry.text : ""));
    expect(blockedLines.some((line) => line.startsWith("RAM blocked by owner:"))).toBe(true);
    expect(blockedLines).toContain("Stasis link: YES");
    expect(blockedLines).toContain("Backdoor: NO");
  });

  test("Q20-C2: addLowLevelServersIfNeeded excludes depth -1 stationary servers from rows 0..3 density and does not over-spawn on stale recursive snapshots", () => {
    // Part 1: Exclude depth === -1 stationary servers (darkweb + Labyrinth) from rows 0..3 density
    initDarkwebServer();
    clearDarknet();
    addLabyrinth();

    // Place 21 real servers in rows 0..3 (row 0 has 4 so row-0 branch does not run).
    // 21 / 32 = 0.65625 < 0.7 (LOW_LEVEL_SERVER_DENSITY), whereas erroneously counting darkweb + Lab gives 23 / 32 >= 0.7.
    let placed = 0;
    for (let depth = 0; depth <= 3 && placed < 21; depth++) {
      const cols = depth === 0 ? 4 : NET_WIDTH;
      for (let col = 0; col < cols && placed < 21; col++) {
        const srv = makeGridDarknetServer(`dnet-low-${depth}-${col}`, depth, col);
        AddToAllServers(srv);
        addServerToNetwork(srv, depth, col);
        placed++;
      }
    }
    const stationaryNeg1Count = getAllDarknetServers().filter((s) => s.depth < 0).length;
    expect(stationaryNeg1Count).toBeGreaterThanOrEqual(2);

    addLowLevelServersIfNeeded();

    const realLowLevelCount = getAllDarknetServers().filter((s) => s.depth >= 0 && s.depth <= 3).length;
    expect(realLowLevelCount / (4 * NET_WIDTH)).toBeGreaterThanOrEqual(LOW_LEVEL_SERVER_DENSITY);

    // Part 2: No stale-snapshot double-spawning when row-0 recursion already satisfies rows 0..3 density
    clearDarknet();
    addLabyrinth();

    // Place 19 real servers on rows 1..3 and 0 on row 0.
    // Row-0 branch spawns 2 + 2 = 4 servers on row 0 -> reaching 23 real servers (23/32 >= 0.7) -> must stop at exactly 23.
    let placedStale = 0;
    for (let depth = 1; depth <= 3 && placedStale < 19; depth++) {
      for (let col = 0; col < NET_WIDTH && placedStale < 19; col++) {
        const srv = makeGridDarknetServer(`dnet-stale-${depth}-${col}`, depth, col);
        AddToAllServers(srv);
        addServerToNetwork(srv, depth, col);
        placedStale++;
      }
    }

    addLowLevelServersIfNeeded();

    const allGridServers = getAllDarknetServers().filter((s) => s.depth >= 0);
    const row0Servers = allGridServers.filter((s) => s.depth === 0);
    expect(row0Servers.length).toBe(4);
    expect(allGridServers.length).toBe(23);
  });

  test("Q20-C3: getMultiplierFromCharisma guards NaN/negative charisma and invalid scalars while preserving finite and +Infinity behavior", () => {
    const origCharisma = Player.skills.charisma;
    try {
      // 1. Finite positive parity (unchanged bit-for-bit)
      Player.skills.charisma = 2000;
      const expected2000 = 1 + (0.5 * (1 - Math.exp(-0.0002 * 2000)) + 0.6 * (1 - Math.exp(-0.0002 * 0.2 * 2000)) * 1);
      expect(getMultiplierFromCharisma()).toBe(expected2000);
      expect(getMultiplierFromCharisma(1.5)).toBe(
        1 + (0.5 * (1 - Math.exp(-0.0002 * 2000)) + 0.6 * (1 - Math.exp(-0.0002 * 0.2 * 2000)) * 1.5),
      );

      // 2. +Infinity charisma preserves docstring cap (2.1 at scalar = 1)
      Player.skills.charisma = Number.POSITIVE_INFINITY;
      expect(getMultiplierFromCharisma(1)).toBeCloseTo(2.1, 10);

      // 3. NaN / negative / -Infinity charisma clamp cleanly to 0 -> multiplier 1
      for (const badCha of [Number.NaN, -100, -10000, Number.NEGATIVE_INFINITY]) {
        Player.skills.charisma = badCha;
        const mult = getMultiplierFromCharisma(1.5);
        expect(Number.isFinite(mult)).toBe(true);
        expect(mult).toBe(1);
      }

      // 4. Invalid scalars (NaN, <= 0, +/-Infinity) clamp cleanly to 0 (no NaN, no negative, no 0 * Infinity)
      Player.skills.charisma = 2000;
      const baseOnly2000 = 1 + 0.5 * (1 - Math.exp(-0.0002 * 2000));
      for (const badScalar of [Number.NaN, -5, 0, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
        const mult = getMultiplierFromCharisma(badScalar);
        expect(Number.isFinite(mult)).toBe(true);
        expect(mult).toBe(baseOnly2000);
      }
      Player.skills.charisma = 0;
      expect(getMultiplierFromCharisma(Number.POSITIVE_INFINITY)).toBe(1);

      // 5. Downstream Work/Formulas calculateCompanyWorkStats stays finite when SF15 >= 2 and charisma is NaN
      Player.sourceFiles.set(15, 2);
      Player.skills.charisma = Number.NaN;
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        const stats = calculateCompanyWorkStats(
          Player,
          Companies[CompanyName.ECorp],
          CompanyPositions[JobName.software0],
          0,
        );
        expect(Number.isFinite(stats.money)).toBe(true);
        expect(stats.money).toBeGreaterThan(0);
      } finally {
        errSpy.mockRestore();
      }
    } finally {
      Player.skills.charisma = origCharisma;
    }
  });
});
