import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { AugmentationName, CompletedProgramName, FactionDiscovery, FactionName } from "@enums";
import { Player } from "@player";
import { PlayerOwnedAugmentation } from "../../src/Augmentation/PlayerOwnedAugmentation";
import { AugmentationsRoot } from "../../src/Augmentation/ui/AugmentationsRoot";
import { InstalledAugmentations } from "../../src/Augmentation/ui/InstalledAugmentations";
import { PlayerMultipliers } from "../../src/Augmentation/ui/PlayerMultipliers";
import { PurchasedAugmentations } from "../../src/Augmentation/ui/PurchasedAugmentations";
import { BitNodeMultipliers, currentNodeMults, replaceCurrentNodeMults } from "../../src/BitNode/BitNodeMultipliers";
import { Factions } from "../../src/Faction/Factions";
import { joinFaction } from "../../src/Faction/FactionHelpers";
import { addRepToFavor, favorToRep } from "../../src/Faction/formulas/favor";
import { asProgramFilePath } from "../../src/Paths/ProgramFilePath";
import { OwnedAugmentationsOrderSetting } from "../../src/Settings/SettingEnums";
import { Settings } from "../../src/Settings/Settings";
import { TTheme } from "../../src/Themes/ui/Theme";
import { CharacterStats } from "../../src/ui/CharacterStats";
import { formatFavor, formatMoney } from "../../src/ui/formatNumber";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function withTheme(node: React.ReactElement): React.ReactElement {
  return React.createElement(TTheme, null, node);
}

describe("Wave U9-A3 — Install Flow Overhaul, Favor Preview, Multipliers Diff & Stats Darknet/Layout UX", () => {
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
    Settings.SuppressBuyAugmentationConfirmation = false;
    replaceCurrentNodeMults(new BitNodeMultipliers());
    setupBasicTestingEnvironment();
    Player.bitNodeN = 1;
    Player.sourceFiles.clear();
    Player.factions = [];
    Player.augmentations = [];
    Player.queuedAugmentations = [];
    Player.money = 1e9;
    Player.getHomeComputer().programs = [asProgramFilePath(CompletedProgramName.nuke)];
    for (const faction of Object.values(Factions)) {
      faction.prestigeSourceFile();
      faction.discovery = FactionDiscovery.unknown;
    }
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    replaceCurrentNodeMults(new BitNodeMultipliers());
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    jest.restoreAllMocks();
  });

  test("AugmentationsRoot install modal renders Cancel, queued aug summary (collapsed NFG + capping), Favor preview with Donations unlocked!, and NFG unspent-cash reminder", () => {
    const sector12 = Factions[FactionName.Sector12];
    const cybersec = Factions[FactionName.CyberSec];
    joinFaction(sector12);
    joinFaction(cybersec);

    // Sector-12 crosses 150 favor on install (unlocks Donations!)
    sector12.setFavor(110);
    const s12Rep = favorToRep(155) - favorToRep(110);
    sector12.playerReputation = s12Rep;
    const s12Projected = addRepToFavor(110, s12Rep);

    // CyberSec gains favor below threshold
    cybersec.setFavor(10);
    cybersec.playerReputation = 15_000;

    // Queue 5 unique augs + 2 NFG levels (total 7 purchases, 6 summary entries -> tests NFG collapse + (+1 more) cap)
    const nfg1 = new PlayerOwnedAugmentation(AugmentationName.NeuroFluxGovernor);
    nfg1.level = 1;
    const nfg2 = new PlayerOwnedAugmentation(AugmentationName.NeuroFluxGovernor);
    nfg2.level = 2;
    Player.queuedAugmentations = [
      new PlayerOwnedAugmentation(AugmentationName.BitWire),
      new PlayerOwnedAugmentation(AugmentationName.SynapticEnhancement),
      new PlayerOwnedAugmentation(AugmentationName.Neurotrainer1),
      new PlayerOwnedAugmentation(AugmentationName.WiredReflexes),
      new PlayerOwnedAugmentation(AugmentationName.CashRoot),
      nfg1,
      nfg2,
    ];
    Player.money = 5e8;

    const installSpy = jest.fn();
    const exportSpy = jest.fn();

    act(() => {
      ReactDOM.render(
        withTheme(
          React.createElement(AugmentationsRoot, {
            exportGameFn: exportSpy,
            installAugmentationsFn: installSpy,
          }),
        ),
        host,
      );
    });

    // Open Install Confirmation modal
    const installBtn = Array.from(host.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Install Augmentations"),
    );
    expect(installBtn).toBeDefined();
    expect(installBtn?.disabled).toBe(false);
    act(() => {
      installBtn?.click();
    });

    const modal = document.body.querySelector(".MuiModal-root");
    expect(modal).not.toBeNull();
    const modalText = modal?.textContent ?? "";

    // Queued summary shows count (7), first 5 unique names, and (+1 more)
    expect(modalText).toContain("Installing 7 Augmentations:");
    expect(modalText).toContain(AugmentationName.BitWire);
    expect(modalText).toContain("(+1 more)");

    // Favor preview shows Sector-12 crossing 150 -> Donations unlocked!
    expect(modalText).toContain("Faction Favor gained on install:");
    expect(modalText).toContain(
      `Sector-12: ${formatFavor(110)} -> ${formatFavor(s12Projected)} (+${formatFavor(s12Projected - 110)})`,
    );
    expect(modalText).toContain("— Donations unlocked!");
    expect(modalText).toContain("CyberSec:");

    // Unspent cash NFG reminder recommends Level 3 from Sector-12 (highest rep)
    expect(modalText).toContain(
      `Tip: You still have ${formatMoney(
        5e8,
      )} unspent — you can buy NeuroFlux Governor - Level 3 from Sector-12 before cash resets.`,
    );

    // Explicit Cancel button closes modal without invoking installAugmentationsFn
    const cancelBtn = Array.from(modal?.querySelectorAll("button") ?? []).find((b) => b.textContent === "Cancel");
    expect(cancelBtn).toBeDefined();
    act(() => {
      cancelBtn?.click();
    });
    expect(installSpy).not.toHaveBeenCalled();
    const backdropStyle = document.body.querySelector(".MuiModal-root .MuiBackdrop-root")?.getAttribute("style") ?? "";
    expect(backdropStyle).toContain("opacity: 0");
  });

  test("AugmentationsRoot collapses repeated NFG levels in modal summary and replaces disabled Install tooltip with actionable guidance", () => {
    // 1. Repeated NFG levels collapse as "NeuroFlux Governor (+2 levels)" when visible in first 5 items
    const nfg1 = new PlayerOwnedAugmentation(AugmentationName.NeuroFluxGovernor);
    nfg1.level = 1;
    const nfg2 = new PlayerOwnedAugmentation(AugmentationName.NeuroFluxGovernor);
    nfg2.level = 2;
    Player.queuedAugmentations = [new PlayerOwnedAugmentation(AugmentationName.BitWire), nfg1, nfg2];

    act(() => {
      ReactDOM.render(
        withTheme(
          React.createElement(AugmentationsRoot, {
            exportGameFn: () => {},
            installAugmentationsFn: () => {},
          }),
        ),
        host,
      );
    });

    const installBtn = Array.from(host.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Install Augmentations"),
    );
    act(() => {
      installBtn?.click();
    });
    const modalText = document.body.querySelector(".MuiModal-root")?.textContent ?? "";
    expect(modalText).toContain("Installing 3 Augmentations:");
    expect(modalText).toContain("NeuroFlux Governor (+2 levels)");

    // 2. With 0 queued augmentations, disabled Install button has actionable tooltip (not 'I never asked for this')
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    Player.queuedAugmentations = [];
    act(() => {
      ReactDOM.render(
        withTheme(
          React.createElement(AugmentationsRoot, {
            exportGameFn: () => {},
            installAugmentationsFn: () => {},
          }),
        ),
        host,
      );
    });

    const disabledInstallBtn = Array.from(host.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Install Augmentations"),
    );
    expect(disabledInstallBtn?.disabled).toBe(true);
    const tooltipTarget = disabledInstallBtn?.parentElement;
    expect(tooltipTarget?.tagName).toBe("SPAN");

    // Hovering tooltip wrapper opens MUI Tooltip with actionable Soft Reset guidance
    jest.useFakeTimers();
    try {
      act(() => {
        tooltipTarget?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
        jest.advanceTimersByTime(500);
      });
      const tooltipText = document.body.querySelector('[role="tooltip"]')?.textContent ?? "";
      expect(tooltipText).toContain("Purchase Augmentations from a Faction first to enable installing");
      expect(tooltipText).toContain("Options -> Soft Reset");
      expect(tooltipText).not.toContain("I never asked for this");
    } finally {
      jest.useRealTimers();
    }
  });

  test("PurchasedAugmentations uses a single scroll container and displays (+N queued) for repeated NFG levels", () => {
    const nfg1 = new PlayerOwnedAugmentation(AugmentationName.NeuroFluxGovernor);
    nfg1.level = 1;
    const nfg2 = new PlayerOwnedAugmentation(AugmentationName.NeuroFluxGovernor);
    nfg2.level = 2;
    const nfg3 = new PlayerOwnedAugmentation(AugmentationName.NeuroFluxGovernor);
    nfg3.level = 3;
    Player.queuedAugmentations = [new PlayerOwnedAugmentation(AugmentationName.BitWire), nfg1, nfg2, nfg3];

    act(() => {
      ReactDOM.render(withTheme(React.createElement(PurchasedAugmentations)), host);
    });

    expect(host.textContent).toContain("NeuroFlux Governor - Level 3 (+3 queued)");
    expect(host.textContent).toContain(AugmentationName.BitWire);

    // Ensure no nested overflowY: scroll containers (single Paper overflowY: auto)
    const paper = host.querySelector(".MuiPaper-root");
    const list = host.querySelector("ul.MuiList-root");
    expect(paper).not.toBeNull();
    expect(list).not.toBeNull();
    if (paper && list) {
      expect(window.getComputedStyle(paper).overflowY).toBe("auto");
      expect(window.getComputedStyle(list).overflowY).not.toBe("scroll");
    }
  });

  test("PlayerMultipliers filters Changed only (N), gates Darknet Money behind hasDarknetAccess(), uses rep theme color, and applies ServerGrowthRate to Grow Power", () => {
    // Use distinct rep vs combat theme colors to prove Reputation Gain rows read Settings.theme.rep (not combat)
    Settings.theme.rep = "#22aacc";
    Settings.theme.combat = "#cc4422";

    // With 0 queued augs -> "Changed only (0)" button is disabled
    Player.queuedAugmentations = [];
    act(() => {
      ReactDOM.render(withTheme(React.createElement(PlayerMultipliers)), host);
    });
    const zeroToggleBtn = Array.from(host.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Changed only (0)"),
    );
    expect(zeroToggleBtn).toBeDefined();
    expect(zeroToggleBtn?.disabled).toBe(true);

    // Queue BitWire (boosts Hacking Level only -> 1 changed multiplier)
    Player.queuedAugmentations = [new PlayerOwnedAugmentation(AugmentationName.BitWire)];
    // BN1 without darkscape.exe -> hasDarknetAccess() === false
    Player.bitNodeN = 1;
    Player.sourceFiles.clear();

    act(() => {
      ReactDOM.render(withTheme(React.createElement(PlayerMultipliers)), host);
    });

    // Default: Show All mode (all multipliers visible, Darknet Money hidden in BN1)
    expect(host.textContent).toContain("Hacking Level");
    expect(host.textContent).toContain("Strength Level");
    expect(host.textContent).not.toContain("Darknet Money");

    // Company & Faction Reputation Gain use Settings.theme.rep (not combat)
    const allTypographies = Array.from(host.querySelectorAll("p"));
    const factionRepLabel = allTypographies.find((el) => el.textContent === "Faction Reputation Gain");
    const companyRepLabel = allTypographies.find((el) => el.textContent === "Company Reputation Gain");
    expect(factionRepLabel).toBeDefined();
    expect(companyRepLabel).toBeDefined();
    const probe = document.createElement("span");
    probe.style.color = Settings.theme.rep;
    const expectedRepColor = probe.style.color;
    probe.style.color = Settings.theme.combat;
    const combatColor = probe.style.color;
    expect(expectedRepColor).not.toBe(combatColor);
    if (factionRepLabel && companyRepLabel) {
      expect(window.getComputedStyle(factionRepLabel).color).toBe(expectedRepColor);
      expect(window.getComputedStyle(companyRepLabel).color).toBe(expectedRepColor);
    }

    // Click "Changed only (1)" -> isolates strictly Hacking Level, hides Strength Level
    const toggleBtn = Array.from(host.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Changed only (1)"),
    );
    expect(toggleBtn).toBeDefined();
    expect(toggleBtn?.disabled).toBe(false);
    act(() => {
      toggleBtn?.click();
    });

    expect(host.textContent).toContain("Hacking Level");
    expect(host.textContent).not.toContain("Strength Level");
    expect(host.textContent).not.toContain("Salary");
    const showAllBtn = Array.from(host.querySelectorAll("button")).find((b) => b.textContent === "Show all");
    expect(showAllBtn?.getAttribute("aria-pressed")).toBe("true");

    // Click "Show all" -> restores all rows
    act(() => {
      showAllBtn?.click();
    });
    expect(host.textContent).toContain("Strength Level");

    // Grant darkscape.exe + SF5 + ServerGrowthRate = 2 -> Darknet Money appears and Grow Power shows 200.00% effective mult
    Player.getHomeComputer().programs.push(asProgramFilePath(CompletedProgramName.darkscape));
    Player.sourceFiles.set(5, 1);
    currentNodeMults.ServerGrowthRate = 2;

    act(() => {
      ReactDOM.render(withTheme(React.createElement(PlayerMultipliers)), host);
    });
    expect(host.textContent).toContain("Darknet Money");
    const growPowerItem = Array.from(host.querySelectorAll("li")).find((li) => li.textContent?.includes("Grow Power"));
    expect(growPowerItem?.textContent).toContain("100.00%");
    expect(growPowerItem?.textContent).toContain("200.00%");
  });

  test("InstalledAugmentations shows total count (N), fixes NFG-only empty state, highlights active sort, and sets search placeholder", () => {
    // 1. 0 installed augs
    Player.augmentations = [];
    Settings.OwnedAugmentationsOrder = OwnedAugmentationsOrderSetting.AcquisitionTime;

    act(() => {
      ReactDOM.render(withTheme(React.createElement(InstalledAugmentations)), host);
    });

    expect(host.textContent).toContain("Installed Augmentations (0)");
    expect(host.textContent).toContain("No Augmentations have been installed yet");

    const alphaBtn = Array.from(host.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Sort Alphabetically"),
    );
    const acqBtn = Array.from(host.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Sort by Time of Acquisition"),
    );
    expect(acqBtn?.getAttribute("aria-pressed")).toBe("true");
    expect(alphaBtn?.getAttribute("aria-pressed")).toBe("false");

    // 2. NFG-only installed -> count is (1), shows NFG-only note instead of "No Augmentations have been installed yet"
    const nfg = new PlayerOwnedAugmentation(AugmentationName.NeuroFluxGovernor);
    nfg.level = 3;
    Player.augmentations = [nfg];

    act(() => {
      ReactDOM.render(withTheme(React.createElement(InstalledAugmentations)), host);
    });

    expect(host.textContent).toContain("Installed Augmentations (1)");
    expect(host.textContent).toContain("Only NeuroFlux Governor is currently installed.");
    expect(host.textContent).not.toContain("No Augmentations have been installed yet");

    // 3. Unique augs + NFG installed -> count is (3), filter has placeholder, clicking Sort Alphabetically updates active button & order
    Player.augmentations = [
      new PlayerOwnedAugmentation(AugmentationName.WiredReflexes),
      new PlayerOwnedAugmentation(AugmentationName.BitWire),
      nfg,
    ];

    act(() => {
      ReactDOM.render(withTheme(React.createElement(InstalledAugmentations)), host);
    });

    expect(host.textContent).toContain("Installed Augmentations (3)");
    const filterInput = host.querySelector<HTMLInputElement>('input[placeholder="Filter installed augmentations"]');
    expect(filterInput).not.toBeNull();

    const alphaBtn2 = Array.from(host.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Sort Alphabetically"),
    );
    act(() => {
      alphaBtn2?.click();
    });
    expect(alphaBtn2?.getAttribute("aria-pressed")).toBe("true");
    const listItems = Array.from(host.querySelectorAll('[role="button"]')).map((el) => el.textContent ?? "");
    expect(listItems[0]).toBe(AugmentationName.BitWire);
    expect(listItems[1]).toBe(AugmentationName.WiredReflexes);
  });

  test("CharacterStats gates Darknet Money behind hasDarknetAccess() (hidden in BN1 without Darkscape, shown with Darkscape or BN15)", () => {
    // BN1 without darkscape.exe
    Player.bitNodeN = 1;
    Player.sourceFiles.clear();

    act(() => {
      ReactDOM.render(withTheme(React.createElement(CharacterStats)), host);
    });
    expect(host.textContent).not.toContain("Darknet Money");

    // With darkscape.exe -> Darknet Money appears
    Player.getHomeComputer().programs.push(asProgramFilePath(CompletedProgramName.darkscape));
    act(() => {
      ReactDOM.render(withTheme(React.createElement(CharacterStats)), host);
    });
    expect(host.textContent).toContain("Darknet Money");

    // Without darkscape.exe, but in BN15 -> Darknet Money appears
    Player.getHomeComputer().programs = [asProgramFilePath(CompletedProgramName.nuke)];
    Player.bitNodeN = 15;
    act(() => {
      ReactDOM.render(withTheme(React.createElement(CharacterStats)), host);
    });
    expect(host.textContent).toContain("Darknet Money");
  });
});
