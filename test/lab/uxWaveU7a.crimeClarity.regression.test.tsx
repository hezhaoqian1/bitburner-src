import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { createTheme, ThemeProvider } from "@mui/material/styles";
import type {} from "../../src/Themes/ui/Theme";

import { AugmentationName, CrimeType } from "@enums";
import { Player } from "@player";
import { Crimes } from "../../src/Crime/Crimes";
import { getCrimeDisplaySummary, SlumsLocation } from "../../src/Locations/ui/SlumsLocation";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { Settings } from "../../src/Settings/Settings";
import { CharacterOverview } from "../../src/ui/React/CharacterOverview";
import { WorkInProgressRoot } from "../../src/ui/WorkInProgressRoot";
import { CrimeWork } from "../../src/Work/CrimeWork";
import { calculateCrimeWorkStats } from "../../src/Work/Formulas";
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
      success: {
        light: Settings.theme.successlight,
        main: Settings.theme.success,
        dark: Settings.theme.successdark,
      },
    },
  });
}

describe("Wave U7-A: Crime / Slums Clarity & Crime Multitasking Accuracy", () => {
  let host: HTMLDivElement;

  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    prestigeWorkerScripts();
    cancelAllPendingSpawns();
    setupBasicTestingEnvironment();
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    prestigeWorkerScripts();
    cancelAllPendingSpawns();
    jest.restoreAllMocks();
  });

  function renderComponent(element: React.ReactElement): void {
    act(() => {
      ReactDOM.render(<ThemeProvider theme={buildTestTheme()}>{element}</ThemeProvider>, host);
    });
  }

  test("getCrimeDisplaySummary matches engine formulas 1:1, guards NaN, and hides Intelligence EXP at Int 0", () => {
    const shoplift = Crimes[CrimeType.shoplift];
    const summary = getCrimeDisplaySummary(shoplift, Player);
    const expectedChance = shoplift.successRate(Player);
    const expectedGains = calculateCrimeWorkStats(Player, shoplift);

    expect(summary.chance).toBeCloseTo(expectedChance, 10);
    expect(summary.money).toBeCloseTo(expectedGains.money, 10);
    expect(summary.expectedMoneyPerSec).toBeCloseTo((expectedChance * expectedGains.money) / (shoplift.time / 1000), 8);
    expect(summary.keyStats).toEqual(["Dex", "Agi"]);
    expect(summary.expParts.some((p) => p.startsWith("Int "))).toBe(false);

    // When Intelligence is unlocked (> 0), Int EXP is shown for crimes that grant it
    Player.skills.intelligence = 10;
    const heist = Crimes[CrimeType.heist];
    const heistSummary = getCrimeDisplaySummary(heist, Player);
    expect(heistSummary.expParts.some((p) => p.startsWith("Int "))).toBe(true);

    // Guard against NaN multipliers
    const prevCrimeMult = Player.mults.crime_success;
    const prevMoneyMult = Player.mults.crime_money;
    Player.mults.crime_success = Number.NaN;
    Player.mults.crime_money = Number.NaN;
    const nanSummary = getCrimeDisplaySummary(shoplift, Player);
    expect(nanSummary.chance).toBe(0);
    expect(nanSummary.money).toBe(0);
    expect(nanSummary.expectedMoneyPerSec).toBe(0);
    Player.mults.crime_success = prevCrimeMult;
    Player.mults.crime_money = prevMoneyMult;
  });

  test("SlumsLocation explains crime rules, lists inline time/payout/expected $/sec/stats, and highlights the best $/sec crime", () => {
    renderComponent(<SlumsLocation />);
    const text = host.textContent ?? "";

    expect(text).toContain("Crimes repeat automatically until you stop them");
    expect(text).toContain("25% of stat EXP");
    expect(text).toContain("Gym (G)");
    expect(text).toContain("Shoplift (");
    expect(text).toContain("chance of success)");
    expect(text).toContain("Dex/Agi");
    expect(text).toContain("(Best $/sec)");

    // Only one crime is highlighted as (Best $/sec)
    expect(text.match(/\(Best \$\/sec\)/g)?.length).toBe(1);
  });

  test("WorkInProgressRoot and CharacterOverview accurately explain Crime multitasking (100% speed & money, 80% EXP & karma) and exempt Neuroreceptor", () => {
    Player.startWork(new CrimeWork({ crimeType: CrimeType.shoplift, singularity: false }));
    Player.startFocusing();

    renderComponent(<WorkInProgressRoot />);
    const workText = host.textContent ?? "";
    expect(workText).toContain("Time:");
    expect(workText).toContain("Expected:");
    expect(workText).toContain("25% stat EXP on failure");
    expect(workText).toContain("keeps crime speed and money at 100%");
    expect(workText).toContain("stat EXP and karma gain run at 80% (20% penalty)");

    // Unfocused overview shows 80% EXP (unfocused), NOT 80% speed (unfocused)
    Player.stopFocusing();
    renderComponent(<CharacterOverview parentOpen={true} save={() => {}} killScripts={() => {}} />);
    const overviewText = host.textContent ?? "";
    expect(overviewText).toContain("80% EXP (unfocused)");
    expect(overviewText).not.toContain("80% speed (unfocused)");

    // With Neuroreceptor Management Implant installed, penalty disappears
    Player.augmentations.push({ name: AugmentationName.NeuroreceptorManager, level: 1 });
    Player.startFocusing();
    renderComponent(<WorkInProgressRoot />);
    expect(host.textContent).toContain("100% speed (no multitasking penalty)");

    Player.stopFocusing();
    renderComponent(<CharacterOverview parentOpen={true} save={() => {}} killScripts={() => {}} />);
    expect(host.textContent).not.toContain("80% EXP (unfocused)");
  });
});
