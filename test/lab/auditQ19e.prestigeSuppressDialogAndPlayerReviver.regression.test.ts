import { AugmentationName, CompanyName, CompletedProgramName, FactionName, FactionWorkType, JobName } from "@enums";
import { Player } from "@player";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { Factions } from "../../src/Faction/Factions";
import { InvitationsSeen } from "../../src/Faction/ui/FactionsRoot";
import { resetGangs } from "../../src/Gang/AllGangs";
import { PlayerObject } from "../../src/PersonObjects/Player/PlayerObject";
import { prestigeAugmentation, prestigeSourceFile } from "../../src/Prestige";
import { ProgramsSeen } from "../../src/Programs/ui/ProgramsRoot";
import { Terminal } from "../../src/Terminal";
import { CompanyWork } from "../../src/Work/CompanyWork";
import { FactionWork } from "../../src/Work/FactionWork";
import { GraftingWork } from "../../src/Work/GraftingWork";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { Replacer, Reviver } from "../../src/utils/GenericReviver";
import { fixDoImportIssue, getNS, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

interface SerializedPlayerEnvelope {
  ctor: string;
  data: Record<string, unknown>;
}

function serializePlayerWithOverrides(overrides: Record<string, unknown>): string {
  const base = JSON.parse(JSON.stringify(Player, Replacer)) as SerializedPlayerEnvelope;
  return JSON.stringify({
    ctor: base.ctor,
    data: {
      ...base.data,
      ...overrides,
    },
  });
}

describe("Wave Q19-E: Prestige Hygiene, suppressDialog Propagation, startGang Validation & PlayerObject Reviver", () => {
  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    setupBasicTestingEnvironment();
    ProgramsSeen.clear();
    InvitationsSeen.clear();
    Terminal.clear();
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    ProgramsSeen.clear();
    InvitationsSeen.clear();
    Player.gang = null;
    Player.currentWork = null;
    resetGangs();
    clearDarknet();
    Terminal.clear();
    jest.restoreAllMocks();
  });

  test("Q19-E1a: prestigeAugmentation survives invalid faction names while keeping keepOnInstall invites, and prestigeSourceFile clears ProgramsSeen & InvitationsSeen", () => {
    jest.useFakeTimers();
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});

    // 1. Corrupt/unknown faction names in Player.factions and Player.factionInvitations must not crash prestigeAugmentation
    Player.factions.push("BogusFaction" as FactionName, FactionName.ShadowsOfAnarchy);
    Player.factionInvitations.push("UnknownInvite" as FactionName);

    expect(() => prestigeAugmentation()).not.toThrow();
    expect(Player.factionInvitations).toContain(FactionName.ShadowsOfAnarchy);
    expect(Factions[FactionName.ShadowsOfAnarchy].alreadyInvited).toBe(true);

    // 2. prestigeSourceFile must clear both ProgramsSeen and InvitationsSeen (matching prestigeAugmentation)
    ProgramsSeen.add(CompletedProgramName.bruteSsh);
    InvitationsSeen.add(FactionName.CyberSec);
    expect(ProgramsSeen.size).toBe(1);
    expect(InvitationsSeen.size).toBe(1);

    prestigeSourceFile(true);

    expect(ProgramsSeen.size).toBe(0);
    expect(InvitationsSeen.size).toBe(0);
  });

  test("Q19-E1b: GraftingWork.finish honors suppressDialog during prestige/cancel and completion while preserving manual cancel dialog", () => {
    jest.useFakeTimers();
    const dialogSpy = jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    Player.money = 1e15;

    // 1. Cancelling non-singularity grafting with suppressDialog = true (e.g. during prestige) pops 0 dialogs
    Player.startWork(new GraftingWork({ augmentation: AugmentationName.BitWire, singularity: false }));
    Player.finishWork(true, true);
    expect(dialogSpy).toHaveBeenCalledTimes(0);

    // 2. End-to-end prestigeAugmentation while non-singularity grafting is active pops 0 cancel dialogs
    Player.startWork(new GraftingWork({ augmentation: AugmentationName.BitWire, singularity: false }));
    prestigeAugmentation();
    expect(dialogSpy).toHaveBeenCalledTimes(0);

    // 3. Completing grafting with suppressDialog = true installs augmentation cleanly with 0 dialogs
    Player.money = 1e15;
    Player.startWork(new GraftingWork({ augmentation: AugmentationName.BitWire, singularity: false }));
    Player.finishWork(false, true);
    expect(dialogSpy).toHaveBeenCalledTimes(0);
    expect(Player.hasAugmentation(AugmentationName.BitWire, true)).toBe(true);

    // 4. Manual cancellation (suppressDialog = false) still displays the cancellation dialog
    Player.startWork(new GraftingWork({ augmentation: AugmentationName.WiredReflexes, singularity: false }));
    Player.finishWork(true, false);
    expect(dialogSpy).toHaveBeenCalledTimes(1);
  });

  test("Q19-E1c: Player.quitJob and ns.singularity.quitJob forward suppressDialog to finishWork without popping blocking dialogs", () => {
    const dialogSpy = jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    Player.sourceFiles.set(4, 3);

    // 1. Direct Player.quitJob(company, true) suppresses CompanyWork finish dialog
    Player.jobs[CompanyName.ECorp] = JobName.software0;
    Player.startWork(new CompanyWork({ companyName: CompanyName.ECorp, singularity: false }));
    Player.quitJob(CompanyName.ECorp, true);
    expect(dialogSpy).toHaveBeenCalledTimes(0);
    expect(Player.currentWork).toBeNull();
    expect(Player.jobs[CompanyName.ECorp]).toBeUndefined();

    // 2. ns.singularity.quitJob suppresses CompanyWork finish dialog even when work started manually in UI
    Player.jobs[CompanyName.ECorp] = JobName.software0;
    Player.startWork(new CompanyWork({ companyName: CompanyName.ECorp, singularity: false }));
    const ns = getNS();
    ns.singularity.quitJob(CompanyName.ECorp);
    expect(dialogSpy).toHaveBeenCalledTimes(0);
    expect(Player.currentWork).toBeNull();
    expect(Player.jobs[CompanyName.ECorp]).toBeUndefined();

    // 3. Manual Player.quitJob without suppressDialog still displays the finish dialog
    Player.jobs[CompanyName.ECorp] = JobName.software0;
    Player.startWork(new CompanyWork({ companyName: CompanyName.ECorp, singularity: false }));
    Player.quitJob(CompanyName.ECorp);
    expect(dialogSpy).toHaveBeenCalledTimes(1);
  });

  test("Q19-E1d: Player.startGang validates faction before cancelling current work or mutating Player.gang", () => {
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    const invalidFaction = "NonExistentFaction" as FactionName;
    const activeWork = new FactionWork({
      faction: invalidFaction,
      factionWorkType: FactionWorkType.hacking,
      singularity: true,
    });
    Player.currentWork = activeWork;
    Player.gang = null;

    expect(() => Player.startGang(invalidFaction, false)).toThrow("Invalid faction name");
    expect(Player.gang).toBeNull();
    expect(Player.currentWork).toBe(activeWork);

    // Valid faction still starts gang cleanly, cancels matching FactionWork, and resets faction rep to 0
    Factions[FactionName.SlumSnakes].playerReputation = 5000;
    Player.currentWork = new FactionWork({
      faction: FactionName.SlumSnakes,
      factionWorkType: FactionWorkType.hacking,
      singularity: true,
    });
    Player.startGang(FactionName.SlumSnakes, false);
    expect(Player.gang).not.toBeNull();
    expect(Player.gang?.facName).toBe(FactionName.SlumSnakes);
    expect(Player.currentWork).toBeNull();
    expect(Factions[FactionName.SlumSnakes].playerReputation).toBe(0);
  });

  test("Q19-E2: PlayerObject.jsonReviver clamps hp.current <= hp.max (using max fallback) and deduplicates factions & factionInvitations", () => {
    // 1. hp.current > hp.max clamps to max (and updateSkillLevels preserves full HP ratio = 1)
    const overMax = JSON.parse(
      serializePlayerWithOverrides({ hp: { current: 500, max: 20 } }),
      Reviver,
    ) as PlayerObject;
    expect(overMax.hp.current).toBe(overMax.hp.max);
    expect(overMax.hp.current).toBeLessThanOrEqual(overMax.hp.max);

    // 2. Invalid hp.current with elevated hp.max falls back to max (full HP ratio = 1, instead of dropping to 10/max)
    const negWithLargeMax = JSON.parse(
      serializePlayerWithOverrides({ hp: { current: -5, max: 50 } }),
      Reviver,
    ) as PlayerObject;
    expect(negWithLargeMax.hp.current).toBe(negWithLargeMax.hp.max);

    const invalidWithLargeMax = JSON.parse(
      serializePlayerWithOverrides({ hp: { current: "corrupt", max: 42 } }),
      Reviver,
    ) as PlayerObject;
    expect(invalidWithLargeMax.hp.current).toBe(invalidWithLargeMax.hp.max);

    // 3. Valid 0 current HP is preserved
    const zeroCurrent = JSON.parse(
      serializePlayerWithOverrides({ hp: { current: 0, max: 20 } }),
      Reviver,
    ) as PlayerObject;
    expect(zeroCurrent.hp.current).toBe(0);
    expect(zeroCurrent.hp.max).toBeGreaterThanOrEqual(10);

    // 4. Duplicate & invalid entries in factions and factionInvitations are deduplicated preserving first-seen order
    const deduped = JSON.parse(
      serializePlayerWithOverrides({
        factions: [
          FactionName.CyberSec,
          null,
          FactionName.NiteSec,
          FactionName.CyberSec,
          "NotAFaction",
          FactionName.NiteSec,
          FactionName.BitRunners,
        ],
        factionInvitations: [
          FactionName.Daedalus,
          "Bogus",
          FactionName.Illuminati,
          FactionName.Daedalus,
          null,
          FactionName.Illuminati,
        ],
      }),
      Reviver,
    ) as PlayerObject;
    expect(deduped.factions).toStrictEqual([FactionName.CyberSec, FactionName.NiteSec, FactionName.BitRunners]);
    expect(deduped.factionInvitations).toStrictEqual([FactionName.Daedalus, FactionName.Illuminati]);
  });
});
