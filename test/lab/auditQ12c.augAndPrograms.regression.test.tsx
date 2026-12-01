import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { AugmentationName, CompletedProgramName, FactionName } from "@enums";
import { Player } from "@player";
import { Augmentations } from "../../src/Augmentation/Augmentations";
import { getAugLevel, installAugmentations, updateMultipliers } from "../../src/Augmentation/AugmentationHelpers";
import { PlayerOwnedAugmentation } from "../../src/Augmentation/PlayerOwnedAugmentation";
import { PlayerMultipliers } from "../../src/Augmentation/ui/PlayerMultipliers";
import { PurchasedAugmentations } from "../../src/Augmentation/ui/PurchasedAugmentations";
import { buyDarkwebItem } from "../../src/DarkWeb/DarkWeb";
import { asProgramFilePath, type ProgramFilePath } from "../../src/Paths/ProgramFilePath";
import { defaultMultipliers } from "../../src/PersonObjects/Multipliers";
import { PlayerObject } from "../../src/PersonObjects/Player/PlayerObject";
import { ProgramsRoot } from "../../src/Programs/ui/ProgramsRoot";
import { getTorRouter } from "../../src/Server/ServerHelpers";
import { Settings } from "../../src/Settings/Settings";
import { TTheme } from "../../src/Themes/ui/Theme";
import { CreateProgramWork } from "../../src/Work/CreateProgramWork";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { Replacer, Reviver } from "../../src/utils/GenericReviver";
import { fixDoImportIssue, getNS, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function withTheme(node: React.ReactElement): React.ReactElement {
  return React.createElement(TTheme, null, node);
}

interface SerializedEnvelope {
  ctor: string;
  data: Record<string, unknown>;
}

function serializePlayerData(overrides: Record<string, unknown>): string {
  const base = JSON.parse(JSON.stringify(Player, Replacer)) as SerializedEnvelope;
  return JSON.stringify({
    ctor: base.ctor,
    data: {
      ...base.data,
      ...overrides,
    },
  });
}

function findProgramCard(container: HTMLElement, programName: string): HTMLElement {
  const headings = Array.from(container.querySelectorAll("h6"));
  const heading = headings.find((el) => el.textContent?.includes(programName));
  if (!heading || !heading.parentElement) {
    throw new Error(`Could not find program card for ${programName}`);
  }
  return heading.parentElement;
}

describe("Wave Q12-C — Augmentation Overlap/Dedup, CreateProgramWork *-INC Cleanup, and BN15 TRP Factions", () => {
  let host: HTMLDivElement;
  let savedSettings: typeof Settings | null = null;

  beforeAll(() => {
    savedSettings = structuredClone(Settings);
    initGameEnvironment();
    if (typeof window.matchMedia !== "function") {
      Object.defineProperty(window, "matchMedia", {
        writable: true,
        value: () => ({
          matches: false,
          media: "",
          onchange: null,
          addListener: () => {},
          removeListener: () => {},
          addEventListener: () => {},
          removeEventListener: () => {},
          dispatchEvent: () => false,
        }),
      });
    }
  });

  beforeEach(() => {
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    Settings.SuppressLoadPopups = true;
    setupBasicTestingEnvironment();
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    Player.currentWork = null;
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  describe("Q12-AP-1: Installed/queued augmentation overlap & duplicate repeatable sanitization", () => {
    test("Q12-AP-1a: PlayerObject.jsonReviver deduplicates installed repeatable augs and cross-validates queuedAugmentations", () => {
      const revived = JSON.parse(
        serializePlayerData({
          augmentations: [
            { name: AugmentationName.BitWire, level: 1 },
            { name: AugmentationName.NeuroFluxGovernor, level: 2 },
            { name: AugmentationName.WiredReflexes, level: 1 },
            { name: AugmentationName.NeuroFluxGovernor, level: 5 },
            { name: AugmentationName.TheThread, level: 1 },
            { name: AugmentationName.TheThread, level: 3 },
            { name: AugmentationName.NeuroFluxGovernor, level: 4 },
          ],
          queuedAugmentations: [
            { name: AugmentationName.BitWire, level: 1 },
            { name: AugmentationName.NeuroFluxGovernor, level: 3 },
            { name: AugmentationName.NeuroFluxGovernor, level: 5 },
            { name: AugmentationName.NeuroFluxGovernor, level: 6 },
            { name: AugmentationName.NeuroFluxGovernor, level: 6 },
            { name: AugmentationName.NeuroFluxGovernor, level: 4 },
            { name: AugmentationName.NeuroFluxGovernor, level: 7 },
            { name: AugmentationName.BionicArms, level: 1 },
            { name: AugmentationName.BionicArms, level: 1 },
            { name: AugmentationName.TheThread, level: 2 },
            { name: AugmentationName.TheThread, level: 4 },
          ],
        }),
        Reviver,
      ) as PlayerObject;

      // Installed augs: deduplicated keeping max valid level at first-occurrence order
      expect(revived.augmentations).toStrictEqual([
        { name: AugmentationName.BitWire, level: 1 },
        { name: AugmentationName.NeuroFluxGovernor, level: 5 },
        { name: AugmentationName.WiredReflexes, level: 1 },
        { name: AugmentationName.TheThread, level: 3 },
      ]);

      // Queued augs: already-installed non-repeatables and <= running-level repeatables dropped
      expect(revived.queuedAugmentations).toStrictEqual([
        { name: AugmentationName.NeuroFluxGovernor, level: 6 },
        { name: AugmentationName.NeuroFluxGovernor, level: 7 },
        { name: AugmentationName.BionicArms, level: 1 },
        { name: AugmentationName.TheThread, level: 4 },
      ]);

      // Valid ascending save roundtrips unchanged
      const validRevived = JSON.parse(
        serializePlayerData({
          augmentations: [
            { name: AugmentationName.BitWire, level: 1 },
            { name: AugmentationName.NeuroFluxGovernor, level: 5 },
          ],
          queuedAugmentations: [
            { name: AugmentationName.NeuroFluxGovernor, level: 6 },
            { name: AugmentationName.NeuroFluxGovernor, level: 7 },
            { name: AugmentationName.BionicArms, level: 1 },
          ],
        }),
        Reviver,
      ) as PlayerObject;
      expect(validRevived.augmentations).toStrictEqual([
        { name: AugmentationName.BitWire, level: 1 },
        { name: AugmentationName.NeuroFluxGovernor, level: 5 },
      ]);
      expect(validRevived.queuedAugmentations).toStrictEqual([
        { name: AugmentationName.NeuroFluxGovernor, level: 6 },
        { name: AugmentationName.NeuroFluxGovernor, level: 7 },
        { name: AugmentationName.BionicArms, level: 1 },
      ]);
    });

    test("Q12-AP-1b: installAugmentations, reapplyAllAugmentations, PlayerMultipliers, and PurchasedAugmentations survive overlaps and missing augs", () => {
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        const nfg5 = new PlayerOwnedAugmentation(AugmentationName.NeuroFluxGovernor);
        nfg5.level = 5;
        const nfg2 = new PlayerOwnedAugmentation(AugmentationName.NeuroFluxGovernor);
        nfg2.level = 2;
        const nfg4 = new PlayerOwnedAugmentation(AugmentationName.NeuroFluxGovernor);
        nfg4.level = 4;
        const nfg6 = new PlayerOwnedAugmentation(AugmentationName.NeuroFluxGovernor);
        nfg6.level = 6;
        const nfg5Queued = new PlayerOwnedAugmentation(AugmentationName.NeuroFluxGovernor);
        nfg5Queued.level = 5;

        Player.augmentations = [
          new PlayerOwnedAugmentation(AugmentationName.BitWire),
          nfg5,
          nfg2,
          new PlayerOwnedAugmentation("BogusInstalledAug" as AugmentationName),
        ];
        Player.queuedAugmentations = [
          new PlayerOwnedAugmentation(AugmentationName.BitWire),
          nfg4,
          nfg6,
          nfg5Queued,
          new PlayerOwnedAugmentation(AugmentationName.BionicArms),
          new PlayerOwnedAugmentation(AugmentationName.BionicArms),
          new PlayerOwnedAugmentation("BogusQueuedAug" as AugmentationName),
        ];

        // 1. PlayerMultipliers renders cleanly without throwing
        expect(() => {
          act(() => {
            ReactDOM.render(withTheme(React.createElement(PlayerMultipliers)), host);
          });
        }).not.toThrow();

        // 2. PurchasedAugmentations renders cleanly, skipping missing/already-installed/downlevel entries
        act(() => {
          ReactDOM.unmountComponentAtNode(host);
        });
        expect(() => {
          act(() => {
            ReactDOM.render(withTheme(React.createElement(PurchasedAugmentations)), host);
          });
        }).not.toThrow();
        expect(host.textContent).toContain(`${AugmentationName.NeuroFluxGovernor} - Level 6`);
        expect(host.textContent).toContain(AugmentationName.BionicArms);
        expect(host.textContent).not.toContain(AugmentationName.BitWire);
        expect(host.textContent).not.toContain("BogusQueuedAug");

        // 3. reapplyAllAugmentations skips missing augs and does not double-count duplicate NFG
        const cleanMults = defaultMultipliers();
        updateMultipliers(cleanMults, new PlayerOwnedAugmentation(AugmentationName.BitWire), 0);
        updateMultipliers(cleanMults, nfg5, 0);
        expect(() => Player.reapplyAllAugmentations()).not.toThrow();
        expect(Player.mults.hacking).toBeCloseTo(cleanMults.hacking, 10);

        // 4. installAugmentations completes cleanly, deduplicates NFG to a single level-6 entry, and getAugLevel matches
        expect(installAugmentations()).toBe(true);
        expect(Player.queuedAugmentations).toStrictEqual([]);
        expect(Player.augmentations.some((a) => a.name === AugmentationName.BionicArms)).toBe(true);
        const installedNfgs = Player.augmentations.filter((a) => a.name === AugmentationName.NeuroFluxGovernor);
        expect(installedNfgs).toStrictEqual([
          expect.objectContaining({ name: AugmentationName.NeuroFluxGovernor, level: 6 }),
        ]);
        expect(getAugLevel(Augmentations[AugmentationName.NeuroFluxGovernor])).toBe(6);

        // 5. Ascending duplicate [NFG(2), NFG(5)] + queued NFG(6): applies only 5->6 delta, collapses to single NFG(6)
        setupBasicTestingEnvironment();
        const ascNfg2 = new PlayerOwnedAugmentation(AugmentationName.NeuroFluxGovernor);
        ascNfg2.level = 2;
        const ascNfg5 = new PlayerOwnedAugmentation(AugmentationName.NeuroFluxGovernor);
        ascNfg5.level = 5;
        const ascNfg6 = new PlayerOwnedAugmentation(AugmentationName.NeuroFluxGovernor);
        ascNfg6.level = 6;
        Player.augmentations = [ascNfg2, ascNfg5];
        Player.queuedAugmentations = [ascNfg6];
        expect(getAugLevel(Augmentations[AugmentationName.NeuroFluxGovernor])).toBe(6);
        expect(installAugmentations()).toBe(true);
        const ascInstalledNfgs = Player.augmentations.filter((a) => a.name === AugmentationName.NeuroFluxGovernor);
        expect(ascInstalledNfgs).toHaveLength(1);
        expect(ascInstalledNfgs[0].level).toBe(6);
        expect(getAugLevel(Augmentations[AugmentationName.NeuroFluxGovernor])).toBe(6);
        const expectedNfg6Mults = defaultMultipliers();
        updateMultipliers(expectedNfg6Mults, ascNfg6, 0);
        expect(Player.mults.hacking).toBeCloseTo(expectedNfg6Mults.hacking, 10);

        // 6. Corrupt in-memory installed levels (NaN / fractional 2.5) never poison PlayerMultipliers, PurchasedAugmentations, getAugLevel, or installAugmentations
        setupBasicTestingEnvironment();
        const nanNfg = new PlayerOwnedAugmentation(AugmentationName.NeuroFluxGovernor);
        nanNfg.level = Number.NaN;
        const fracNfg = new PlayerOwnedAugmentation(AugmentationName.NeuroFluxGovernor);
        fracNfg.level = 2.5;
        const queuedNfg1 = new PlayerOwnedAugmentation(AugmentationName.NeuroFluxGovernor);
        queuedNfg1.level = 1;
        const freshNfg5 = new PlayerOwnedAugmentation(AugmentationName.NeuroFluxGovernor);
        freshNfg5.level = 5;
        const freshNfg2 = new PlayerOwnedAugmentation(AugmentationName.NeuroFluxGovernor);
        freshNfg2.level = 2;
        Player.augmentations = [freshNfg5, freshNfg2, nanNfg];
        Player.queuedAugmentations = [];
        expect(getAugLevel(Augmentations[AugmentationName.NeuroFluxGovernor])).toBe(5);

        Player.augmentations = [nanNfg, fracNfg];
        Player.queuedAugmentations = [queuedNfg1];

        expect(getAugLevel(Augmentations[AugmentationName.NeuroFluxGovernor])).toBe(1);
        act(() => {
          ReactDOM.unmountComponentAtNode(host);
        });
        expect(() => {
          act(() => {
            ReactDOM.render(withTheme(React.createElement(PlayerMultipliers)), host);
          });
        }).not.toThrow();
        act(() => {
          ReactDOM.unmountComponentAtNode(host);
        });
        expect(() => {
          act(() => {
            ReactDOM.render(withTheme(React.createElement(PurchasedAugmentations)), host);
          });
        }).not.toThrow();
        expect(host.textContent).toContain(`${AugmentationName.NeuroFluxGovernor} - Level 1`);
        expect(installAugmentations()).toBe(true);
        const healedNfgs = Player.augmentations.filter((a) => a.name === AugmentationName.NeuroFluxGovernor);
        expect(healedNfgs).toHaveLength(1);
        expect(healedNfgs[0].level).toBe(1);

        // 7. updateMultipliers internal invariant throw remains intact
        expect(() => updateMultipliers(defaultMultipliers(), nfg4, 5)).toThrow(/downlevel\/relevel/);
      } finally {
        errSpy.mockRestore();
      }
    });
  });

  describe("Q12-AP-2: CreateProgramWork backwards splice/continue and stale *-INC cleanup", () => {
    test("Q12-AP-2a: CreateProgramWork ignores malformed *-INC, resumes highest valid percent, and removes all valid *-INC files", () => {
      const home = Player.getHomeComputer();
      home.programs = [
        asProgramFilePath(CompletedProgramName.nuke),
        "BruteSSH.exe-bad-extra-INC" as ProgramFilePath,
        "BruteSSH.exe-150.00%-INC" as ProgramFilePath,
        asProgramFilePath("BruteSSH.exe-20.00%-INC"),
        asProgramFilePath("BruteSSH.exe-75.00%-INC"),
        asProgramFilePath("BruteSSH.exe-40.00%-INC"),
      ];

      const work = new CreateProgramWork({
        programName: CompletedProgramName.bruteSsh,
        singularity: true,
      });

      expect(work.unitCompleted).toBeCloseTo(0.75 * work.unitNeeded(), 8);
      expect(home.programs).not.toContain("BruteSSH.exe-20.00%-INC");
      expect(home.programs).not.toContain("BruteSSH.exe-75.00%-INC");
      expect(home.programs).not.toContain("BruteSSH.exe-40.00%-INC");
      expect(home.programs).toContain(CompletedProgramName.nuke);
    });

    test("Q12-AP-2b: program completion and darkweb/Singularity purchases remove all stale *-INC files, and ProgramsRoot hides stale completion", () => {
      Player.money = 1e12;
      Player.skills.hacking = 500;
      getTorRouter();
      const ns = getNS();
      const home = Player.getHomeComputer();

      // 1. CreateProgramWork.finish(false) removes ALL stale BruteSSH.exe-*-INC files
      home.programs = [
        asProgramFilePath(CompletedProgramName.nuke),
        asProgramFilePath("BruteSSH.exe-15.00%-INC"),
        asProgramFilePath("BruteSSH.exe-65.00%-INC"),
      ];
      const work = new CreateProgramWork({ programName: CompletedProgramName.bruteSsh, singularity: true });
      // Simulate another stale *-INC existing at completion time
      home.programs.push(asProgramFilePath("BruteSSH.exe-10.00%-INC"), asProgramFilePath("BruteSSH.exe-80.00%-INC"));
      work.finish(false, true);
      expect(home.programs).toContain(CompletedProgramName.bruteSsh);
      expect(home.programs.some((p) => p.startsWith("BruteSSH.exe-") && p.endsWith("%-INC"))).toBe(false);

      // 2. Singularity purchaseProgram removes ALL stale FTPCrack.exe-*-INC files
      home.programs.push(asProgramFilePath("FTPCrack.exe-12.00%-INC"), asProgramFilePath("FTPCrack.exe-48.00%-INC"));
      expect(ns.singularity.purchaseProgram(CompletedProgramName.ftpCrack)).toBe(true);
      expect(home.programs).toContain(CompletedProgramName.ftpCrack);
      expect(home.programs.some((p) => p.startsWith("FTPCrack.exe-") && p.endsWith("%-INC"))).toBe(false);

      // 3. Terminal buyDarkwebItem removes ALL stale relaySMTP.exe-*-INC files
      home.programs.push(asProgramFilePath("relaySMTP.exe-22.00%-INC"), asProgramFilePath("relaySMTP.exe-77.00%-INC"));
      buyDarkwebItem(CompletedProgramName.relaySmtp);
      expect(home.programs).toContain(CompletedProgramName.relaySmtp);
      expect(home.programs.some((p) => p.startsWith("relaySMTP.exe-") && p.endsWith("%-INC"))).toBe(false);

      // 4. ProgramsRoot hides Current completion for owned programs and avoids duplicate completion when actively working
      home.programs = [
        asProgramFilePath(CompletedProgramName.nuke),
        asProgramFilePath(CompletedProgramName.bruteSsh),
        asProgramFilePath("BruteSSH.exe-50.00%-INC"),
        asProgramFilePath("FTPCrack.exe-25.00%-INC"),
        "relaySMTP.exe-bad-extra-INC" as ProgramFilePath,
        asProgramFilePath("relaySMTP.exe-30.00%-INC"),
        asProgramFilePath("relaySMTP.exe-60.00%-INC"),
      ];
      const activeFtpWork = new CreateProgramWork({ programName: CompletedProgramName.ftpCrack, singularity: false });
      // Inject a stale FTPCrack *-INC while actively working to ensure no duplicate "Current completion:" line
      home.programs.push(asProgramFilePath("FTPCrack.exe-10.00%-INC"));
      activeFtpWork.unitCompleted = activeFtpWork.unitNeeded() * 0.5;
      Player.currentWork = activeFtpWork;

      act(() => {
        ReactDOM.render(withTheme(React.createElement(ProgramsRoot)), host);
      });

      const bruteCard = findProgramCard(host, CompletedProgramName.bruteSsh);
      expect(bruteCard.textContent).not.toContain("Current completion:");

      const ftpCard = findProgramCard(host, CompletedProgramName.ftpCrack);
      const ftpMatches = (ftpCard.textContent ?? "").match(/Current completion:/g) ?? [];
      expect(ftpMatches).toHaveLength(1);
      expect(ftpCard.textContent).toContain("50.00%");

      const relayCard = findProgramCard(host, CompletedProgramName.relaySmtp);
      expect(relayCard.textContent).toContain("Current completion: 60%");
      expect(relayCard.textContent).toContain("Resume program");
    });
  });

  describe("Q12-AP-3: BN15 getAugmentationFactions('The Red Pill') excludes Daedalus", () => {
    test("excludes Daedalus for The Red Pill in BN15 while preserving Daedalus outside BN15 and for other augs", () => {
      const ns = getNS();

      // Outside BN15 (BN1): The Red Pill is offered by Daedalus
      Player.bitNodeN = 1;
      expect(ns.singularity.getAugmentationFactions(AugmentationName.TheRedPill)).toStrictEqual([FactionName.Daedalus]);

      // In BN15: The Red Pill is NOT offered by Daedalus (matching getAugmentationsFromFaction)
      Player.bitNodeN = 15;
      expect(ns.singularity.getAugmentationFactions(AugmentationName.TheRedPill)).toStrictEqual([]);
      expect(ns.singularity.getAugmentationsFromFaction(FactionName.Daedalus)).not.toContain(
        AugmentationName.TheRedPill,
      );

      // Other Daedalus augmentations still report Daedalus in BN15
      expect(ns.singularity.getAugmentationFactions(AugmentationName.ENMAnalyzeEngine)).toContain(FactionName.Daedalus);
    });
  });
});
