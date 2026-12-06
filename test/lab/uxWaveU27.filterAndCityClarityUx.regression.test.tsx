import React from "react";
import ReactDOM from "react-dom";
import { act, Simulate } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import {
  AugmentationName,
  CityName,
  CompanyName,
  CompletedProgramName,
  FactionName,
  JobName,
  LocationName,
  ToastVariant,
} from "@enums";
import { Player } from "@player";
import { PlayerOwnedAugmentation } from "../../src/Augmentation/PlayerOwnedAugmentation";
import { AugmentationsRoot } from "../../src/Augmentation/ui/AugmentationsRoot";
import { InstalledAugmentations } from "../../src/Augmentation/ui/InstalledAugmentations";
import { initBitNodeMultipliers } from "../../src/BitNode/BitNode";
import { initElectron } from "../../src/Electron";
import { Factions } from "../../src/Faction/Factions";
import { getFactionAugmentationsFiltered, joinFaction } from "../../src/Faction/FactionHelpers";
import { AugmentationsPage } from "../../src/Faction/ui/AugmentationsPage";
import { FactionsRoot } from "../../src/Faction/ui/FactionsRoot";
import { ShareOption } from "../../src/Faction/ui/ShareOption";
import { AutoexecInput } from "../../src/GameOptions/ui/AutoexecInput";
import { ITutorial, iTutorialSteps } from "../../src/InteractiveTutorial";
import { Locations } from "../../src/Locations/Locations";
import { LocationCity } from "../../src/Locations/ui/City";
import { TechVendorLocation } from "../../src/Locations/ui/TechVendorLocation";
import { generateNextPid } from "../../src/Netscript/Pid";
import { WorkerScript } from "../../src/Netscript/WorkerScript";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { NetscriptFunctions } from "../../src/NetscriptFunctions";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { resolveScriptFilePath } from "../../src/Paths/ScriptFilePath";
import { RunningScript } from "../../src/Script/RunningScript";
import { NoOpenScripts } from "../../src/ScriptEditor/ui/NoOpenScripts";
import { AddToAllServers, DeleteServer, GetServer } from "../../src/Server/AllServers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Server } from "../../src/Server/Server";
import { Settings } from "../../src/Settings/Settings";
import { TTheme } from "../../src/Themes/ui/Theme";
import { ActiveScriptsPage } from "../../src/ui/ActiveScripts/ActiveScriptsPage";
import { CharacterStats } from "../../src/ui/CharacterStats";
import { InteractiveTutorialRoot } from "../../src/ui/InteractiveTutorial/InteractiveTutorialRoot";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function withTheme(node: React.ReactElement): React.ReactElement {
  return React.createElement(TTheme, null, node);
}

function must<T>(value: T | null | undefined, label: string): T {
  if (value === null || value === undefined) {
    throw new Error(`Expected ${label} to be present`);
  }
  return value;
}

function findButtonByText(root: ParentNode, match: string | RegExp): HTMLButtonElement | undefined {
  return Array.from(root.querySelectorAll<HTMLButtonElement>("button")).find((btn) => {
    const text = btn.textContent?.trim() ?? "";
    return typeof match === "string" ? text === match : match.test(text);
  });
}

describe("Wave U27 — Filter Whitespace/Clear/Empty States & City Map/List WSE/Hospital/Special Clarity", () => {
  let host: HTMLDivElement;
  let origDisableAscii: boolean;
  let origAutoexecScript: string;

  beforeAll(() => {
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
    setupBasicTestingEnvironment();
    prestigeWorkerScripts();
    origDisableAscii = Settings.DisableASCIIArt;
    origAutoexecScript = Settings.AutoexecScript;
    Settings.DisableASCIIArt = false;
    Settings.AutoexecScript = "";
    Player.bitNodeN = 1;
    Player.city = CityName.Sector12;
    Player.jobs = {};
    Player.money = 1e9;
    Player.hasWseAccount = false;
    Player.sourceFiles.clear();
    Player.bitNodeOptions.sourceFileOverrides.clear();
    Player.augmentations = [];
    Player.queuedAugmentations = [];
    Player.factions = [];
    Player.factionInvitations = [];
    initBitNodeMultipliers();
    ITutorial.isRunning = false;

    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    prestigeWorkerScripts();
    Settings.DisableASCIIArt = origDisableAscii;
    Settings.AutoexecScript = origAutoexecScript;
    ITutorial.isRunning = false;
    ITutorial.currStep = iTutorialSteps.Start;
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  function render(node: React.ReactElement): void {
    act(() => {
      ReactDOM.render(withTheme(node), host);
    });
  }

  test("U27-1: AugmentationsPage trims filter whitespace, shows match count & inline Clear button, and renders an actionable empty-filter state instead of blank dead space", () => {
    const cyberSec = Factions[FactionName.CyberSec];
    joinFaction(cyberSec);
    const totalAugs = getFactionAugmentationsFiltered(cyberSec).length;

    render(<AugmentationsPage faction={cyberSec} />);
    const input = must(
      host.querySelector<HTMLInputElement>('input[placeholder="Filter augmentations"]'),
      "Faction augmentations filter input",
    );

    // 1. Padded whitespace query still matches BitWire, displays count, and exposes inline Clear
    act(() => {
      input.value = "  BitWire  ";
      Simulate.change(input);
    });
    expect(host.textContent).toContain(AugmentationName.BitWire);
    expect(host.textContent).toContain(`Showing 1 of ${totalAugs}`);
    const inlineClear = must(findButtonByText(host, "Clear"), "Inline Clear button");

    // 2. Non-matching padded query renders explicit empty state with trimmed query & Clear filter button
    act(() => {
      input.value = "  zzznomatch  ";
      Simulate.change(input);
    });
    expect(host.textContent).toContain(`Showing 0 of ${totalAugs}`);
    expect(host.textContent).toContain('No augmentations match "zzznomatch".');
    const clearFilterBtn = must(findButtonByText(host, "Clear filter"), "Empty-state Clear filter button");

    act(() => {
      clearFilterBtn.click();
    });
    expect(input.value).toBe("");
    expect(host.textContent).not.toContain('No augmentations match "zzznomatch".');
    expect(host.textContent).toContain(AugmentationName.BitWire);

    // Clicking inline Clear also resets filter cleanly
    act(() => {
      input.value = "BitWire";
      Simulate.change(input);
    });
    act(() => {
      must(findButtonByText(host, "Clear"), "Inline Clear button (re-shown)").click();
    });
    expect(input.value).toBe("");
    expect(inlineClear).toBeDefined();
  });

  test("U27-2: ActiveScriptsPage trims filter whitespace across servers & expanded scripts, ignores whitespace-only queries, and offers an inline Clear button", () => {
    const home = Player.getHomeComputer();
    home.maxRam = 64;
    const path = must(resolveScriptFilePath("n00dles.js"), "n00dles.js path");
    home.writeToContentFile(path, "export async function main(ns) { await ns.sleep(60000); }");
    const scriptObj = must(home.scripts.get(path), "n00dles script");
    const rs = new RunningScript(scriptObj, 1, ["target"]);
    const pid = generateNextPid();
    rs.pid = pid;
    const ws = new WorkerScript(rs, pid, NetscriptFunctions);
    workerScripts.set(pid, ws);
    home.runScript(rs);

    render(<ActiveScriptsPage />);
    const input = must(
      host.querySelector<HTMLInputElement>('input[placeholder="Filter by server, script, or args..."]'),
      "ActiveScripts filter input",
    );

    // 1. Padded filename query still matches 'home' AND shows the script when expanded, with inline Clear button
    act(() => {
      input.value = "  n00dles.js  ";
      Simulate.change(input);
    });
    expect(host.textContent).not.toContain("No active scripts match");
    const accHeader = must(host.querySelector<HTMLElement>("ul [aria-expanded]"), "Home ServerAccordion header");
    act(() => {
      accHeader.click();
    });
    expect(host.textContent).toContain("n00dles.js");
    const inlineClear = must(findButtonByText(host, "Clear"), "ActiveScripts inline Clear button");

    // 2. Whitespace-only filter does not claim 0 matches, and inline Clear resets it
    act(() => {
      input.value = "   ";
      Simulate.change(input);
    });
    expect(host.textContent).not.toContain("No active scripts match");
    expect(host.querySelector("ul [aria-expanded]")).not.toBeNull();
    act(() => {
      inlineClear.click();
    });
    expect(input.value).toBe("");
  });

  test("U27-3: LocationCity reflects owned WSE Account in ASCII tooltip & List mode and annotates Hospital (Heal) & Special locations in List mode", () => {
    jest.useFakeTimers();

    // 1. ASCII tooltip reflects Player.hasWseAccount === true
    Player.city = CityName.Sector12;
    Player.hasWseAccount = true;
    Settings.DisableASCIIArt = false;
    render(<LocationCity />);
    const wseMarker = must(host.querySelector(`[aria-label="${LocationName.WorldStockExchange}"]`), "WSE ASCII marker");
    act(() => {
      wseMarker.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      jest.advanceTimersByTime(500);
    });
    const tooltipText = document.body.querySelector('[role="tooltip"]')?.textContent ?? "";
    expect(tooltipText).toContain("WSE Account active");
    expect(tooltipText).not.toContain("$200m");
    const legendText = host.querySelector('[data-testid="city-map-legend"]')?.textContent ?? "";
    expect(legendText).toContain("Stock Market (WSE active)");
    expect(legendText).not.toContain("$200m+");

    // 2. List mode (DisableASCIIArt = true) in Sector-12: WSE active, Hospital (Heal), City Hall Special, NSA Company/Special
    Settings.DisableASCIIArt = true;
    render(<LocationCity />);
    const wseBtn = must(findButtonByText(host, new RegExp(LocationName.WorldStockExchange)), "List mode WSE button");
    expect(wseBtn.textContent).toContain("WSE Account active");
    expect(wseBtn.textContent).not.toContain("$200m+");

    const hospitalBtn = must(findButtonByText(host, /Hospital/), "List mode Hospital button");
    expect(hospitalBtn.textContent).toContain("Hospital (Heal)");

    const cityHallBtn = must(
      findButtonByText(host, new RegExp(LocationName.Sector12CityHall)),
      "List mode City Hall button",
    );
    expect(cityHallBtn.textContent).toContain("— Special");

    const nsaBtn = must(findButtonByText(host, new RegExp(LocationName.Sector12NSA)), "List mode NSA button");
    expect(nsaBtn.textContent).toContain("— Company / Special");

    // 3. List mode in New Tokyo: VitaLife (Company + Special) reflects Company / Special + [Employed]
    Player.city = CityName.NewTokyo;
    Player.jobs[CompanyName.VitaLife] = JobName.software0;
    render(<LocationCity />);
    const vitaLifeBtn = must(
      findButtonByText(host, new RegExp(LocationName.NewTokyoVitaLife)),
      "List mode VitaLife button",
    );
    expect(vitaLifeBtn.textContent).toContain("Company / Special [Employed]");
  });

  test("U27-4: InstalledAugmentations provides inline Clear button while matches exist and displays trimmed query in 0-match empty state", () => {
    Player.augmentations = [new PlayerOwnedAugmentation(AugmentationName.BitWire)];
    render(<InstalledAugmentations />);

    const input = must(
      host.querySelector<HTMLInputElement>('input[placeholder="Filter installed augmentations"]'),
      "Installed augs filter input",
    );

    // 1. Matching query exposes inline Clear button immediately
    act(() => {
      input.value = "Bit";
      Simulate.change(input);
    });
    expect(host.textContent).toContain("Showing 1 of 1");
    const inlineClear = must(findButtonByText(host, "Clear"), "InstalledAugmentations inline Clear button");

    // 2. Padded non-matching query displays trimmed text in empty state
    act(() => {
      input.value = "  zzznomatch  ";
      Simulate.change(input);
    });
    expect(host.textContent).toContain('No installed augmentations match "zzznomatch".');

    act(() => {
      inlineClear.click();
    });
    expect(input.value).toBe("");
  });

  test("U27-5: Electron triggerScriptsExport, CharacterStats, AugmentationsRoot (incl. Install modal), and FactionsRoot do not throw when AllServers lacks 'home'", () => {
    const savedHome = GetServer(SpecialServers.Home);
    const origUaDesc = Object.getOwnPropertyDescriptor(window.navigator, "userAgent");
    const origAppNotifier = window.appNotifier;
    const origAppSaveFns = window.appSaveFns;
    const origAchievements = document.achievements;
    const snackSpy = jest.spyOn(SnackbarEvents, "emit").mockImplementation(() => {});

    try {
      Object.defineProperty(window.navigator, "userAgent", {
        configurable: true,
        value: "Mozilla/5.0 Electron/29.0.0",
      });
      initElectron();

      Player.sourceFiles.set(1, 1);
      Player.queuedAugmentations = [new PlayerOwnedAugmentation(AugmentationName.BitWire)];
      Player.money = 1e9;

      DeleteServer(SpecialServers.Home);
      expect(GetServer(SpecialServers.Home)).toBeNull();

      // 1. Electron triggerScriptsExport emits error toast instead of throwing, and boolean queries return false
      expect(Player.hasProgram(CompletedProgramName.darkscape)).toBe(false);
      expect(Player.hasTorRouter()).toBe(false);
      expect(() => window.appSaveFns.triggerScriptsExport()).not.toThrow();
      expect(snackSpy).toHaveBeenCalledWith(expect.stringMatching(/home server/i), ToastVariant.ERROR, 2000);

      // 2. CharacterStats renders cleanly with SF-1 (knowsBitverse === true)
      expect(() => render(<CharacterStats />)).not.toThrow();
      expect(host.textContent).toContain("BitNode 1");

      // 3. AugmentationsRoot renders and opens Install modal cleanly
      expect(() =>
        render(<AugmentationsRoot exportGameFn={() => {}} installAugmentationsFn={() => {}} />),
      ).not.toThrow();
      const installBtn = must(findButtonByText(host, /Install Augmentations/i), "Install Augmentations button");
      expect(() => {
        act(() => {
          installBtn.click();
        });
      }).not.toThrow();
      expect(document.body.textContent).toContain("You will keep");

      // 4. FactionsRoot renders cleanly
      expect(() => render(<FactionsRoot />)).not.toThrow();
      expect(host.textContent).toContain("Factions");
    } finally {
      window.appNotifier = origAppNotifier;
      window.appSaveFns = origAppSaveFns;
      document.achievements = origAchievements;
      if (origUaDesc) {
        Object.defineProperty(window.navigator, "userAgent", origUaDesc);
      } else {
        delete (window.navigator as { userAgent?: string }).userAgent;
      }
      if (savedHome instanceof Server && GetServer(SpecialServers.Home) === null) {
        AddToAllServers(savedHome);
      }
    }
  });

  test("U27-6: AutoexecInput, NoOpenScripts, InteractiveTutorialRoot (incl. Finish), TechVendorLocation (incl. idle cloud server & Ram/Cores/Tor), and ShareOption do not throw when AllServers lacks 'home'", () => {
    const savedHome = GetServer(SpecialServers.Home);
    const snackSpy = jest.spyOn(SnackbarEvents, "emit").mockImplementation(() => {});
    const idleSrv = new Server({
      hostname: "pserv-u27-idle",
      maxRam: 8,
      purchasedByPlayer: true,
      adminRights: true,
    });

    try {
      Settings.AutoexecScript = "n00dles.js";
      ITutorial.isRunning = true;
      ITutorial.currStep = iTutorialSteps.DocumentationInfo;
      AddToAllServers(idleSrv);
      Player.purchasedServers.push(idleSrv.hostname);

      DeleteServer(SpecialServers.Home);
      expect(GetServer(SpecialServers.Home)).toBeNull();

      // 1. AutoexecInput renders cleanly with configured script
      expect(() => render(<AutoexecInput tooltip={<>Help</>} label="Autoexec" />)).not.toThrow();
      expect(host.querySelector("input")?.value).toBe("n00dles.js");

      // 2. NoOpenScripts renders cleanly
      expect(() => render(<NoOpenScripts onOpenFile={() => {}} />)).not.toThrow();

      // 3. InteractiveTutorialRoot renders AND Finish Tutorial (calling iTutorialEnd) does not throw or falsely claim handbook written to 'home'
      expect(() => render(<InteractiveTutorialRoot />)).not.toThrow();
      const finishBtn = must(findButtonByText(host, /Finish/i), "Finish Tutorial button");
      expect(() => {
        act(() => {
          finishBtn.click();
        });
      }).not.toThrow();
      expect(snackSpy).toHaveBeenCalledWith("Tutorial complete.", ToastVariant.SUCCESS, 4500);

      // 4. TechVendorLocation (with idle cloud server + RamButton/CoresButton/TorButton) renders cleanly
      expect(() => render(<TechVendorLocation loc={Locations[LocationName.Sector12AlphaEnterprises]} />)).not.toThrow();
      expect(host.textContent).toContain("Home server is currently unavailable.");

      // 5. ShareOption renders cleanly
      expect(() => render(<ShareOption rerender={() => {}} />)).not.toThrow();
    } finally {
      DeleteServer(idleSrv.hostname);
      Player.purchasedServers = Player.purchasedServers.filter((h) => h !== idleSrv.hostname);
      if (savedHome instanceof Server && GetServer(SpecialServers.Home) === null) {
        AddToAllServers(savedHome);
      }
    }
  });
});
