import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { createTheme, ThemeProvider } from "@mui/material/styles";
import type {} from "../../src/Themes/ui/Theme";

import { AugmentationName, ClassType, CompanyName, FactionName, FactionWorkType, JobName, LocationName } from "@enums";
import { Player } from "@player";
import { Companies } from "../../src/Company/Companies";
import { Factions } from "../../src/Faction/Factions";
import { getFactionAugmentationProgress, joinFaction } from "../../src/Faction/FactionHelpers";
import { FactionRoot } from "../../src/Faction/ui/FactionRoot";
import { FactionsRoot } from "../../src/Faction/ui/FactionsRoot";
import { ShareOption } from "../../src/Faction/ui/ShareOption";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { clearPendingUIShareJobs } from "../../src/NetworkShare/Share";
import { Settings } from "../../src/Settings/Settings";
import { CharacterOverview } from "../../src/ui/React/CharacterOverview";
import { WorkInProgressRoot } from "../../src/ui/WorkInProgressRoot";
import { ClassWork } from "../../src/Work/ClassWork";
import { CompanyWork } from "../../src/Work/CompanyWork";
import { FactionWork } from "../../src/Work/FactionWork";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function buildTestTheme() {
  return createTheme({
    colors: {
      hp: Settings.theme.hp,
      money: Settings.theme.money,
      hack: Settings.theme.hack,
      combat: Settings.theme.combat,
      cha: Settings.theme.cha,
      int: Settings.theme.int,
      rep: Settings.theme.rep,
      backgroundprimary: Settings.theme.backgroundprimary,
      backgroundsecondary: Settings.theme.backgroundsecondary,
      button: Settings.theme.button,
      successlight: Settings.theme.successlight,
      success: Settings.theme.success,
      successdark: Settings.theme.successdark,
      white: Settings.theme.white,
      black: Settings.theme.black,
      maplocation: Settings.theme.maplocation,
      disabled: Settings.theme.disabled,
      primary: Settings.theme.primary,
      secondary: Settings.theme.secondary,
      well: Settings.theme.well,
    },
    palette: {
      primary: {
        light: Settings.theme.primarylight,
        main: Settings.theme.primary,
        dark: Settings.theme.primarydark,
      },
      secondary: {
        light: Settings.theme.secondarylight,
        main: Settings.theme.secondary,
        dark: Settings.theme.secondarydark,
      },
      error: {
        light: Settings.theme.errorlight,
        main: Settings.theme.error,
        dark: Settings.theme.errordark,
      },
      warning: {
        light: Settings.theme.warninglight,
        main: Settings.theme.warning,
        dark: Settings.theme.warningdark,
      },
      info: {
        light: Settings.theme.infolight,
        main: Settings.theme.info,
        dark: Settings.theme.infodark,
      },
    },
  });
}

describe("Wave U6-A: First Faction Rep Grinding, Multitasking Focus Penalty, and Share RAM Clarity", () => {
  let host: HTMLDivElement;

  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    prestigeWorkerScripts();
    cancelAllPendingSpawns();
    clearPendingUIShareJobs();
    setupBasicTestingEnvironment();
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    clearPendingUIShareJobs();
    prestigeWorkerScripts();
    cancelAllPendingSpawns();
    jest.restoreAllMocks();
  });

  function renderComponent(element: React.ReactElement): void {
    act(() => {
      ReactDOM.render(<ThemeProvider theme={buildTestTheme()}>{element}</ThemeProvider>, host);
    });
  }

  test("WorkInProgressRoot and CharacterOverview explain the 20% multitasking penalty for penalized work and exempt part-time jobs, classes, and Neuroreceptor", () => {
    // 1. Full-time company work -> penalized (80% speed / 20% penalty)
    Player.jobs[CompanyName.JoesGuns] = JobName.employee;
    Player.startWork(new CompanyWork({ companyName: CompanyName.JoesGuns, singularity: false }));
    Player.startFocusing();

    renderComponent(<WorkInProgressRoot />);
    expect(host.textContent).toContain("80% speed (20% penalty)");
    expect(host.textContent).toContain("Click Focus in the top-right Overview panel");

    // Unfocused overview shows 80% speed indicator
    Player.stopFocusing();
    renderComponent(<CharacterOverview parentOpen={true} save={() => {}} killScripts={() => {}} />);
    expect(host.textContent).toContain("80% speed (unfocused)");

    // 2. Part-time company work -> no multitasking penalty
    Player.jobs[CompanyName.JoesGuns] = JobName.employeePT;
    Player.startWork(new CompanyWork({ companyName: CompanyName.JoesGuns, singularity: false }));
    Player.startFocusing();
    renderComponent(<WorkInProgressRoot />);
    expect(host.textContent).toContain("100% speed (no multitasking penalty)");

    Player.stopFocusing();
    renderComponent(<CharacterOverview parentOpen={true} save={() => {}} killScripts={() => {}} />);
    expect(host.textContent).not.toContain("80% speed (unfocused)");

    // 3. University class -> no multitasking penalty
    Player.startWork(
      new ClassWork({
        classType: ClassType.computerScience,
        location: LocationName.Sector12RothmanUniversity,
        singularity: false,
      }),
    );
    Player.startFocusing();
    renderComponent(<WorkInProgressRoot />);
    expect(host.textContent).toContain("100% speed (no multitasking penalty)");

    // 4. Neuroreceptor Management Implant -> removes penalty on faction work
    const cybersec = Factions[FactionName.CyberSec];
    joinFaction(cybersec);
    Player.augmentations.push({ name: AugmentationName.NeuroreceptorManager, level: 1 });
    Player.startWork(
      new FactionWork({
        faction: FactionName.CyberSec,
        factionWorkType: FactionWorkType.hacking,
        singularity: false,
      }),
    );
    Player.startFocusing();
    renderComponent(<WorkInProgressRoot />);
    expect(host.textContent).toContain("100% speed (no multitasking penalty)");
  });

  test("FactionRoot and WorkInProgressRoot display live rep/sec comparisons, best work highlight, and next Augmentation rep target", () => {
    const sector12 = Factions[FactionName.Sector12];
    joinFaction(sector12);
    Player.exp.hacking = 50_000;
    Player.updateSkillLevels();
    sector12.playerReputation = 100;

    const progressBefore = getFactionAugmentationProgress(sector12);
    expect(progressBefore.status).toBe("locked");

    // Sector-12 offers Hacking, Field, and Security -> Hacking should be best at high Hack / 1 combat
    renderComponent(<FactionRoot faction={sector12} />);
    expect(host.textContent).toContain("Est.");
    expect(host.textContent).toContain("(focused)");
    expect(host.textContent).toContain("(Best for your current stats)");
    expect(host.textContent).toContain("Next locked Augmentation:");
    if (progressBefore.status === "locked") {
      expect(host.textContent).toContain(progressBefore.name);
    }

    // Active FactionWork shows next Augmentation target + ETA on WorkInProgressRoot
    Player.startWork(
      new FactionWork({
        faction: FactionName.Sector12,
        factionWorkType: FactionWorkType.hacking,
        singularity: false,
      }),
    );
    Player.startFocusing();
    renderComponent(<WorkInProgressRoot />);
    expect(host.textContent).toContain("Next Augmentation:");
    if (progressBefore.status === "locked") {
      expect(host.textContent).toContain(progressBefore.name);
    }

    // When reputation exceeds all unique augs, show all-unlocked status
    sector12.playerReputation = 1e9;
    const progressUnlocked = getFactionAugmentationProgress(sector12);
    expect(progressUnlocked.status).toBe("all_unlocked");
    renderComponent(<WorkInProgressRoot />);
    expect(host.textContent).toContain("unlocked — ready to purchase!");

    // NaN reputation must NOT falsely report all_unlocked; +Infinity still reports all_unlocked
    sector12.playerReputation = Number.NaN;
    const progressNaN = getFactionAugmentationProgress(sector12);
    expect(progressNaN.status).toBe("locked");
    if (progressNaN.status === "locked") {
      expect(progressNaN.repRemaining).toBe(progressNaN.repReq);
    }

    sector12.playerReputation = Number.POSITIVE_INFINITY;
    expect(getFactionAugmentationProgress(sector12).status).toBe("all_unlocked");
  });

  test("ShareOption formats readable bonus percentages, disables Share below 4 GB, and supports Max button", () => {
    const rerender = jest.fn();
    renderComponent(<ShareOption rerender={rerender} />);

    expect(host.textContent).toContain("boost active faction work reputation gain");
    expect(host.textContent).toContain("x1.00 (+0.0%)");

    const buttons = Array.from(host.querySelectorAll("button"));
    const maxBtn = buttons.find((b) => b.textContent?.startsWith("Max ("));
    const shareBtn = buttons.find((b) => b.textContent === "Share");
    expect(maxBtn).toBeDefined();
    expect(shareBtn).toBeDefined();
    expect(shareBtn?.disabled).toBe(true);

    // Clicking Max populates 8 GB on fresh home and enables Share
    act(() => {
      maxBtn?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    const shareBtnAfter = Array.from(host.querySelectorAll("button")).find((b) => b.textContent === "Share");
    expect(shareBtnAfter?.disabled).toBe(false);
    expect(host.textContent).toContain("8.00GB");

    // FactionsRoot renders cleanly with joined faction
    const cybersec = Factions[FactionName.CyberSec];
    joinFaction(cybersec);
    expect(() => renderComponent(<FactionsRoot />)).not.toThrow();
    expect(Companies[CompanyName.JoesGuns]).toBeDefined();
  });
});
