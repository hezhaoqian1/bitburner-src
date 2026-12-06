import { BladeburnerActionType, BladeburnerGeneralActionName, FactionName } from "@enums";
import { Player } from "@player";
import { Bladeburner } from "../../src/Bladeburner/Bladeburner";
import { Factions } from "../../src/Faction/Factions";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { root } from "../../src/Paths/Directory";
import { Settings } from "../../src/Settings/Settings";
import { Terminal } from "../../src/Terminal";
import type { TerminalAction } from "../../src/Terminal/TerminalAction";
import { Page, Router } from "../../src/ui/Router";
import { addOffset } from "../../src/utils/helpers/addOffset";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

describe("Wave Q-Audit-5A — Terminal Chained Command Isolation (5A-1), addOffset & Bladeburner.changeRank Overflow (5A-2), and Idle Stamina-0 Log Spam (Q23-7)", () => {
  let savedSettings: typeof Settings | null = null;
  let savedTerminalHistory: typeof Terminal.outputHistory = [];

  beforeAll(() => {
    savedSettings = structuredClone(Settings);
    savedTerminalHistory = Terminal.outputHistory.slice();
    initGameEnvironment();
  });

  beforeEach(() => {
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    setupBasicTestingEnvironment();
    cancelAllPendingSpawns();
    Terminal.prestige();
    Terminal.setcwd(root);
    Terminal.commandHistory = [];
    Terminal.commandHistoryIndex = 0;
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    cancelAllPendingSpawns();
    Terminal.prestige();
    Terminal.setcwd(root);
    Terminal.commandHistory = [];
    Terminal.commandHistoryIndex = 0;
    Terminal.outputHistory = savedTerminalHistory.slice();
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
  });

  test("Audit-5A-1: Terminal.executeCommands('cmd1; cmd2') aborts cmd2 after resetForSaveLoad() or prestige() even when cmd1 settled or is non-cancellable, while normal chains still execute both", async () => {
    jest.useFakeTimers();

    const cmd2Spy = jest.fn();
    const onDone1 = jest.fn();
    let resolveNonCancellable: (() => void) | null = null;

    jest.spyOn(Terminal, "executeCommand").mockImplementation((cmd: string): TerminalAction | undefined => {
      if (cmd === "cmd1") {
        return Terminal.timedAction(1, "cmd1-action", onDone1);
      }
      if (cmd === "upload-cmd") {
        const finished = new Promise<void>((resolve) => {
          resolveNonCancellable = resolve;
        });
        return {
          cancel: () => {
            // Non-cancellable action (like Terminal upload)
          },
          finished,
          getProgressText: () => "",
        };
      }
      if (cmd === "cmd2") {
        cmd2Spy();
        return undefined;
      }
      return undefined;
    });

    // 1. Settled timedAction + resetForSaveLoad before microtasks drain -> cmd2 must NOT execute
    const p1 = Terminal.executeCommands("cmd1; cmd2");
    jest.advanceTimersByTime(1_000); // marks settled = true and queues promise resolution
    Terminal.resetForSaveLoad([]);
    await p1;
    expect(cmd2Spy).not.toHaveBeenCalled();

    // 2. Settled timedAction + prestige before microtasks drain -> cmd2 must NOT execute
    const p2 = Terminal.executeCommands("cmd1; cmd2");
    jest.advanceTimersByTime(1_000);
    Terminal.prestige();
    await p2;
    expect(cmd2Spy).not.toHaveBeenCalled();

    // 3. Non-cancellable action (like upload) + resetForSaveLoad -> cmd2 must NOT execute when action resolves
    resolveNonCancellable = null;
    const p3 = Terminal.executeCommands("upload-cmd; cmd2");
    Terminal.resetForSaveLoad([]);
    expect(resolveNonCancellable).not.toBeNull();
    (resolveNonCancellable as (() => void) | null)?.();
    await p3;
    expect(cmd2Spy).not.toHaveBeenCalled();

    // 4. Positive baseline: normal chained execution without reset/prestige still runs cmd1 and cmd2
    const pNormal = Terminal.executeCommands("cmd1; cmd2");
    jest.advanceTimersByTime(1_000);
    await pNormal;
    expect(cmd2Spy).toHaveBeenCalledTimes(1);
  });

  test("Audit-5A-2: addOffset never returns NaN on Infinity/MAX_VALUE/NaN-percentage, and Bladeburner.changeRank caps finite overflow without wiping rank or producing Infinity SP/rep", () => {
    // 1. addOffset guards
    expect(addOffset(Number.POSITIVE_INFINITY, 10)).toStrictEqual(Number.POSITIVE_INFINITY);
    expect(addOffset(Number.NEGATIVE_INFINITY, 10)).toStrictEqual(Number.NEGATIVE_INFINITY);
    expect(Number.isNaN(addOffset(Number.POSITIVE_INFINITY, 10))).toStrictEqual(false);
    expect(addOffset(100, Number.NaN)).toStrictEqual(100);
    expect(addOffset(100, 0)).toStrictEqual(100);
    expect(addOffset(100, -5)).toStrictEqual(100);
    expect(addOffset(100, 150)).toStrictEqual(100);

    const randomSpy = jest.spyOn(Math, "random");
    randomSpy.mockReturnValue(0);
    expect(addOffset(1e308, 100)).toStrictEqual(0);
    randomSpy.mockReturnValue(0.5);
    expect(addOffset(1e308, 100)).toStrictEqual(1e308);
    randomSpy.mockReturnValue(1);
    const maxOffset = addOffset(1e308, 100);
    expect(Number.isFinite(maxOffset)).toStrictEqual(true);
    expect(maxOffset).toStrictEqual(Number.MAX_VALUE);
    randomSpy.mockRestore();

    // 2. Bladeburner.changeRank overflow clamping (never wipes rank/maxRank/totalSkillPoints to 0 or produces Infinity SP/rep)
    const bb = new Bladeburner();
    Player.bladeburner = bb;
    const bbFaction = Factions[FactionName.Bladeburners];
    bbFaction.isMember = true;
    bbFaction.playerReputation = 0;

    bb.changeRank(Player, 1e308);
    bb.changeRank(Player, 1e308);
    bb.changeRank(Player, 1);

    expect(Number.isFinite(bb.rank)).toStrictEqual(true);
    expect(bb.rank).toBeGreaterThanOrEqual(1e308);
    expect(Number.isFinite(bb.maxRank)).toStrictEqual(true);
    expect(bb.maxRank).toBeGreaterThanOrEqual(1e308);
    expect(Number.isFinite(bb.skillPoints)).toStrictEqual(true);
    expect(bb.skillPoints).toBeGreaterThan(0);
    expect(Number.isFinite(bb.totalSkillPoints)).toStrictEqual(true);
    expect(bb.totalSkillPoints).toBeGreaterThan(0);
    expect(Number.isFinite(bbFaction.playerReputation)).toStrictEqual(true);
    expect(bbFaction.playerReputation).toBeGreaterThan(0);

    // NaN still throws for upstream contract compatibility
    expect(() => bb.changeRank(Player, Number.NaN)).toThrow("NaN passed into Bladeburner.changeRank()");
  });

  test("Q23-7: Bladeburner.process() logs stamina-zero cancellation only when an action is active and never spams logs while idle", () => {
    jest.spyOn(Router, "page").mockReturnValue(Page.Terminal);
    const bb = new Bladeburner();
    Player.bladeburner = bb;
    bb.clearConsole();

    // 1. Active action with stamina === 0 cancels & logs ONCE across 4 consecutive process() cycles
    bb.startAction({ type: BladeburnerActionType.General, name: BladeburnerGeneralActionName.Training });
    expect(bb.action).not.toBeNull();
    bb.stamina = 0;
    bb.storedCycles = 0;

    for (let i = 0; i < 4; i++) {
      bb.process();
    }

    const cancelMsg = "Your Bladeburner action was cancelled because your stamina hit 0";
    const cancelLogs1 = bb.consoleLogs.filter((entry) => entry.includes(cancelMsg));
    expect(bb.action).toBeNull();
    expect(cancelLogs1).toHaveLength(1);

    // 2. Idle (bb.action === null) with stamina === 0 logs 0 cancellation messages across 4 cycles
    bb.clearConsole();
    bb.stamina = 0;
    bb.storedCycles = 0;
    for (let i = 0; i < 4; i++) {
      bb.process();
    }

    const cancelLogs2 = bb.consoleLogs.filter((entry) => entry.includes(cancelMsg));
    expect(cancelLogs2).toHaveLength(0);
  });
});
