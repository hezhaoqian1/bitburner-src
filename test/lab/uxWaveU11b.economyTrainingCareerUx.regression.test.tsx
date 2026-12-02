import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import {
  CityName,
  CompanyName,
  CompletedProgramName,
  FactionDiscovery,
  FactionName,
  GymType,
  JobName,
  LocationName,
  UniversityClassType,
} from "@enums";
import { Player } from "@player";
import { Companies } from "../../src/Company/Companies";
import { CompanyPositions } from "../../src/Company/CompanyPositions";
import { QuitJobModal } from "../../src/Company/ui/QuitJobModal";
import { CONSTANTS } from "../../src/Constants";
import { Factions } from "../../src/Faction/Factions";
import { joinFaction } from "../../src/Faction/FactionHelpers";
import { HacknetNode } from "../../src/Hacknet/HacknetNode";
import { HacknetServer } from "../../src/Hacknet/HacknetServer";
import { HacknetNodeElem } from "../../src/Hacknet/ui/HacknetNodeElem";
import { HacknetServerElem } from "../../src/Hacknet/ui/HacknetServerElem";
import { Locations } from "../../src/Locations/Locations";
import { CompanyLocation } from "../../src/Locations/ui/CompanyLocation";
import { GenericLocation } from "../../src/Locations/ui/GenericLocation";
import { GymLocation } from "../../src/Locations/ui/GymLocation";
import { JobRoot } from "../../src/Locations/ui/JobRoot";
import { UniversityLocation } from "../../src/Locations/ui/UniversityLocation";
import { asProgramFilePath } from "../../src/Paths/ProgramFilePath";
import { ProgramsRoot } from "../../src/Programs/ui/ProgramsRoot";
import { GetServer } from "../../src/Server/AllServers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Server } from "../../src/Server/Server";
import { Settings } from "../../src/Settings/Settings";
import { TTheme } from "../../src/Themes/ui/Theme";
import { formatExp, formatMoney } from "../../src/ui/formatNumber";
import { Page, Router } from "../../src/ui/Router";
import { WorkInProgressRoot } from "../../src/ui/WorkInProgressRoot";
import { CompanyWork } from "../../src/Work/CompanyWork";
import { calculateClassEarnings } from "../../src/Work/Formulas";
import { newWorkStats } from "../../src/Work/WorkStats";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

const CYCLES_PER_SEC = 1000 / CONSTANTS.MilliPerCycle;

function withTheme(node: React.ReactElement): React.ReactElement {
  return React.createElement(TTheme, null, node);
}

function findButtonByText(root: ParentNode, text: string): HTMLButtonElement | undefined {
  return Array.from(root.querySelectorAll("button")).find((btn) => btn.textContent?.trim() === text);
}

function getEmotionCssText(): string {
  const chunks: string[] = [];
  for (const styleEl of Array.from(document.head.querySelectorAll("style"))) {
    if (styleEl.textContent) {
      chunks.push(styleEl.textContent);
    }
    if (styleEl.sheet) {
      for (const rule of Array.from(styleEl.sheet.cssRules)) {
        chunks.push(rule.cssText);
      }
    }
  }
  return chunks.join("\n");
}

function hasResponsivePaddingRight(el: Element | null, expectedPx: string): boolean {
  if (!el) return false;
  const classes = Array.from(el.classList).filter((c) => c.startsWith("css-"));
  const cssText = getEmotionCssText();
  return classes.some((cls) => {
    const escapedCls = cls.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(`\\.${escapedCls}[^{]*\\{[^}]*padding-right:\\s*${expectedPx}`);
    return pattern.test(cssText);
  });
}

describe("Wave U11-B — Mid-Game Economy (Hacknet & Programs), Training (University & Gym) & Megacorp Career Clarity", () => {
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
    setupBasicTestingEnvironment();
    Player.city = CityName.Sector12;
    Player.location = LocationName.Sector12RothmanUniversity;
    Player.money = 1000;
    Player.skills.hacking = 10;
    Player.skills.strength = 10;
    Player.skills.defense = 10;
    Player.skills.dexterity = 10;
    Player.skills.agility = 10;
    Player.skills.charisma = 10;
    Player.skills.intelligence = 0;
    Player.jobs = {};
    Player.currentWork = null;
    Player.factions = [];
    Player.factionInvitations = [];
    Player.factionRumors.clear();
    Player.augmentations = [];
    Player.queuedAugmentations = [];
    for (const faction of Object.values(Factions)) {
      faction.prestigeSourceFile();
      faction.discovery = FactionDiscovery.unknown;
    }
    for (const company of Object.values(Companies)) {
      company.playerReputation = 0;
      company.setFavor(0);
    }
    const home = Player.getHomeComputer();
    home.programs = [asProgramFilePath(CompletedProgramName.nuke)];
    home.serversOnNetwork = home.serversOnNetwork.filter((s) => s !== SpecialServers.DarkWeb);

    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    Player.currentWork = null;
    jest.useRealTimers();
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    jest.restoreAllMocks();
  });

  test("U11B-1: HacknetNodeElem & HacknetServerElem preview disabled +1 upgrade instead of +0 - $0.00 in MAX mode, disable unaffordable upgrades, and allow affordable purchases", () => {
    jest.useFakeTimers();

    // 1. HacknetNodeElem in MAX mode with $0 -> all 3 buttons disabled with +1 preview (never "+0")
    const node = new HacknetNode("hacknet-node-0", 1);
    const rerenderSpy = jest.fn();
    Player.money = 0;

    act(() => {
      ReactDOM.render(
        withTheme(React.createElement(HacknetNodeElem, { node, purchaseMultiplier: "MAX", rerender: rerenderSpy })),
        host,
      );
    });
    const nodeButtonsZero = Array.from(host.querySelectorAll("button"));
    expect(nodeButtonsZero).toHaveLength(3);
    for (const btn of nodeButtonsZero) {
      expect(btn.disabled).toBe(true);
      expect(btn.textContent).toContain("+1");
      expect(btn.textContent).not.toContain("+0");
      expect(btn.textContent).not.toContain("$0.00");
    }

    // Hovering disabled Level button wrapper shows "Not enough money (need ...)" tooltip
    const levelWrapper = nodeButtonsZero[0]?.parentElement;
    expect(levelWrapper?.tagName).toBe("SPAN");
    act(() => {
      levelWrapper?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      jest.advanceTimersByTime(500);
    });
    expect(document.body.textContent).toContain("Not enough money (need ");

    // x10 mode with insufficient cash ($100) -> disabled; with sufficient cash ($1m) -> enabled and upgrades cleanly
    Player.money = 100;
    act(() => {
      ReactDOM.render(
        withTheme(React.createElement(HacknetNodeElem, { node, purchaseMultiplier: 10, rerender: rerenderSpy })),
        host,
      );
    });
    expect(host.querySelectorAll("button")[0]?.disabled).toBe(true);

    Player.money = 1e6;
    act(() => {
      ReactDOM.render(
        withTheme(React.createElement(HacknetNodeElem, { node, purchaseMultiplier: 1, rerender: rerenderSpy })),
        host,
      );
    });
    const levelBtnAffordable = host.querySelectorAll("button")[0];
    expect(levelBtnAffordable?.disabled).toBe(false);
    act(() => {
      levelBtnAffordable?.click();
    });
    expect(node.level).toBe(2);
    expect(rerenderSpy).toHaveBeenCalledTimes(1);

    // 2. HacknetNodeElem with negative debt (-500) and NaN money in MAX mode: always disabled +1 preview, zero NaN tooltip
    Player.money = -500;
    act(() => {
      ReactDOM.render(
        withTheme(React.createElement(HacknetNodeElem, { node, purchaseMultiplier: "MAX", rerender: rerenderSpy })),
        host,
      );
    });
    const nodeButtonsDebt = Array.from(host.querySelectorAll("button"));
    expect(nodeButtonsDebt).toHaveLength(3);
    for (const btn of nodeButtonsDebt) {
      expect(btn.disabled).toBe(true);
      expect(btn.textContent).toContain("+1");
      expect(btn.textContent).not.toContain("+0");
    }
    act(() => {
      nodeButtonsDebt[0]?.parentElement?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      jest.advanceTimersByTime(500);
    });
    expect(document.body.textContent).toContain("Not enough money (need ");
    act(() => {
      nodeButtonsDebt[0]?.parentElement?.dispatchEvent(new MouseEvent("mouseout", { bubbles: true }));
      jest.advanceTimersByTime(500);
    });

    Player.money = Number.NaN;
    act(() => {
      ReactDOM.render(
        withTheme(React.createElement(HacknetNodeElem, { node, purchaseMultiplier: "MAX", rerender: rerenderSpy })),
        host,
      );
    });
    const nodeButtonsNan = Array.from(host.querySelectorAll("button"));
    expect(nodeButtonsNan).toHaveLength(3);
    for (const btn of nodeButtonsNan) {
      expect(btn.disabled).toBe(true);
      expect(btn.textContent).toContain("+1");
      expect(btn.textContent).not.toContain("+0");
      expect(btn.textContent).not.toContain("+100");
    }
    act(() => {
      nodeButtonsNan[0]?.parentElement?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      jest.advanceTimersByTime(500);
    });
    expect(document.body.textContent).toContain("Not enough money");
    expect(document.body.textContent).not.toContain("NaN");

    // 3. HacknetServerElem in MAX mode with $0 -> all 4 buttons disabled with +1 preview (never "+0")
    const server = new HacknetServer({ hostname: "hacknet-server-0" });
    Player.money = 0;
    rerenderSpy.mockClear();
    act(() => {
      ReactDOM.render(
        withTheme(
          React.createElement(HacknetServerElem, { node: server, purchaseMultiplier: "MAX", rerender: rerenderSpy }),
        ),
        host,
      );
    });
    const serverButtonsZero = Array.from(host.querySelectorAll("button"));
    expect(serverButtonsZero).toHaveLength(4);
    for (const btn of serverButtonsZero) {
      expect(btn.disabled).toBe(true);
      expect(btn.textContent).toContain("+1");
      expect(btn.textContent).not.toContain("+0");
      expect(btn.textContent).not.toContain("$0.00");
    }

    // Affordable HacknetServerElem level upgrade works cleanly
    Player.money = 1e9;
    act(() => {
      ReactDOM.render(
        withTheme(
          React.createElement(HacknetServerElem, { node: server, purchaseMultiplier: 1, rerender: rerenderSpy }),
        ),
        host,
      );
    });
    const serverLevelBtn = host.querySelectorAll("button")[0];
    expect(serverLevelBtn?.disabled).toBe(false);
    act(() => {
      serverLevelBtn?.click();
    });
    expect(server.level).toBe(2);
    expect(rerenderSpy).toHaveBeenCalledTimes(1);
  });

  test("U11B-2: ProgramsRoot shows Dark Web prices without leaking DarkScape, disables unaffordable Buy with deficit tooltip, and purchases directly when TOR is owned", () => {
    jest.useFakeTimers();
    Player.skills.hacking = 10; // relaySMTP.exe (250) is locked for coding
    Player.money = 100e3;

    // 1. Pre-TOR: shows Dark Web prices (including locked relaySMTP.exe), no Buy button, zero DarkScape leak
    act(() => {
      ReactDOM.render(withTheme(React.createElement(ProgramsRoot)), host);
    });
    const preTorText = host.textContent ?? "";
    expect(preTorText).toContain("Dark Web:");
    expect(preTorText).toContain(formatMoney(5e6));
    expect(preTorText).toContain("(instant, no Hacking req)");
    expect(preTorText).not.toContain("DarkScape");
    expect(findButtonByText(host, `Buy (${formatMoney(500e3)})`)).toBeUndefined();

    // 2. Post-TOR with $100k: Buy ($500.000k) button is disabled with deficit tooltip
    Player.getHomeComputer().serversOnNetwork.push(SpecialServers.DarkWeb);
    act(() => {
      ReactDOM.render(withTheme(React.createElement(ProgramsRoot)), host);
    });
    const bruteBuyDisabled = findButtonByText(host, `Buy (${formatMoney(500e3)})`);
    expect(bruteBuyDisabled).toBeDefined();
    expect(bruteBuyDisabled?.disabled).toBe(true);
    act(() => {
      bruteBuyDisabled?.parentElement?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      jest.advanceTimersByTime(500);
    });
    expect(document.body.textContent).toContain(`Need ${formatMoney(400e3)} more`);

    // 3. Post-TOR with $10m: direct Buy on Hacking-locked relaySMTP.exe purchases it cleanly
    Player.money = 10e6;
    act(() => {
      ReactDOM.render(withTheme(React.createElement(ProgramsRoot)), host);
    });
    const relayBuyBtn = findButtonByText(host, `Buy (${formatMoney(5e6)})`);
    expect(relayBuyBtn).toBeDefined();
    expect(relayBuyBtn?.disabled).toBe(false);
    act(() => {
      relayBuyBtn?.click();
    });
    expect(Player.hasProgram(CompletedProgramName.relaySmtp)).toBe(true);
    expect(Player.money).toBe(5e6);
  });

  test("U11B-3: UniversityLocation & GymLocation display accurate live EXP/sec, 0% multitasking note, 10% backdoor discount badge, clean cost formatting, and 200px Overview clearance", () => {
    const rothman = Locations[LocationName.Sector12RothmanUniversity];
    const rothmanServer = GetServer("rothman-uni");
    if (!(rothmanServer instanceof Server)) throw new Error("Expected rothman-uni server");
    rothmanServer.backdoorInstalled = false;

    const expectedCsExp =
      calculateClassEarnings(Player, UniversityClassType.computerScience, rothman.name).hackExp * CYCLES_PER_SEC;
    const expectedDsExp =
      calculateClassEarnings(Player, UniversityClassType.dataStructures, rothman.name).hackExp * CYCLES_PER_SEC;

    act(() => {
      ReactDOM.render(withTheme(React.createElement(UniversityLocation, { loc: rothman })), host);
    });
    expect(hasResponsivePaddingRight(host.firstElementChild, "200px")).toBe(true);
    expect(host.textContent).toContain("0% multitasking penalty");
    expect(host.textContent).toContain(`+${formatExp(expectedCsExp)} hack exp/sec`);
    expect(host.textContent).toContain(`+${formatExp(expectedDsExp)} hack exp/sec`);
    expect(host.textContent).not.toContain("$-");
    expect(host.textContent).not.toContain("10% backdoor cost discount active");
    // Each course button wraps its text + <Money /> in a single inline <span> (prevents flex-column split)
    for (const btn of Array.from(host.querySelectorAll("button"))) {
      const nonRippleChildren = Array.from(btn.children).filter(
        (child) => !child.classList.contains("MuiTouchRipple-root"),
      );
      expect(nonRippleChildren).toHaveLength(1);
      expect(nonRippleChildren[0]?.tagName).toBe("SPAN");
    }

    // Backdooring rothman-uni shows green 10% backdoor discount note
    rothmanServer.backdoorInstalled = true;
    act(() => {
      ReactDOM.render(withTheme(React.createElement(UniversityLocation, { loc: rothman })), host);
    });
    expect(host.textContent).toContain("10% backdoor cost discount active");

    // GymLocation (Powerhouse Gym)
    const powerhouse = Locations[LocationName.Sector12PowerhouseGym];
    const powerhouseServer = GetServer("powerhouse-fitness");
    if (!(powerhouseServer instanceof Server)) throw new Error("Expected powerhouse-fitness server");
    powerhouseServer.backdoorInstalled = false;

    const expectedStrExp = calculateClassEarnings(Player, GymType.strength, powerhouse.name).strExp * CYCLES_PER_SEC;

    act(() => {
      ReactDOM.render(withTheme(React.createElement(GymLocation, { loc: powerhouse })), host);
    });
    expect(hasResponsivePaddingRight(host.firstElementChild, "200px")).toBe(true);
    expect(host.textContent).toContain("0% multitasking penalty");
    expect(host.textContent).toContain(`+${formatExp(expectedStrExp)} str exp/sec`);
    expect(host.textContent).not.toContain("$-");
    expect(host.textContent).not.toContain("10% backdoor cost discount active");
    for (const btn of Array.from(host.querySelectorAll("button"))) {
      const nonRippleChildren = Array.from(btn.children).filter(
        (child) => !child.classList.contains("MuiTouchRipple-root"),
      );
      expect(nonRippleChildren).toHaveLength(1);
      expect(nonRippleChildren[0]?.tagName).toBe("SPAN");
    }

    powerhouseServer.backdoorInstalled = true;
    act(() => {
      ReactDOM.render(withTheme(React.createElement(GymLocation, { loc: powerhouse })), host);
    });
    expect(host.textContent).toContain("10% backdoor cost discount active");
  });

  test("U11B-4: CompanyLocation, JobRoot, QuitJobModal & WorkInProgressRoot show Megacorp faction targets (400k vs 300k backdoor), avoid render-phase location mutation, and show promotion/faction ETAs", () => {
    const routerToPageSpy = jest.spyOn(Router, "toPage").mockImplementation(() => {});
    const routerPageSpy = jest.spyOn(Router, "page").mockReturnValue(Page.Job);

    // 1. JobRoot unemployed empty state with Go to City CTA
    act(() => {
      ReactDOM.render(withTheme(React.createElement(JobRoot)), host);
    });
    expect(hasResponsivePaddingRight(host.firstElementChild, "200px")).toBe(true);
    expect(host.textContent).toContain("No active jobs");
    expect(host.textContent).toContain("Joe's Guns");
    expect(host.textContent).toContain("Megacorps");
    const cityBtn = findButtonByText(host, "Go to City");
    expect(cityBtn).toBeDefined();
    act(() => {
      cityBtn?.click();
    });
    expect(routerToPageSpy).toHaveBeenCalledWith(Page.City);

    // 2. CompanyLocation (Four Sigma, employed): 400k base -> 300k with server backdoor -> Member once joined
    const fourSigma = Companies[CompanyName.FourSigma];
    const fourSigmaServer = GetServer("4sigma");
    if (!(fourSigmaServer instanceof Server)) throw new Error("Expected 4sigma server");
    fourSigmaServer.backdoorInstalled = false;
    Player.jobs[CompanyName.FourSigma] = JobName.software0;
    fourSigma.playerReputation = 100e3;
    Player.location = LocationName.Sector12RothmanUniversity;

    // Embedded in JobRoot (Router.page() === Page.Job): MUST NOT mutate Player.location during render or effect!
    act(() => {
      ReactDOM.render(withTheme(React.createElement(JobRoot)), host);
    });
    expect(Player.location).toBe(LocationName.Sector12RothmanUniversity);
    expect(host.textContent).toContain("Faction invitation at 400.000k rep (300.000k with server backdoor)");
    expect(host.textContent).toContain("300.000k remaining");

    // Backdoor 4sigma -> 25% discount active (300.000k target)
    fourSigmaServer.backdoorInstalled = true;
    act(() => {
      ReactDOM.render(withTheme(React.createElement(CompanyLocation, { companyName: CompanyName.FourSigma })), host);
    });
    expect(host.textContent).toContain("25% backdoor reputation discount active");
    expect(host.textContent).toContain("Faction invitation at 300.000k rep (25% backdoor discount active)");
    expect(host.textContent).toContain("200.000k remaining");

    // Direct visit (Router.page() === Page.Location) syncs Player.location cleanly via useEffect
    routerPageSpy.mockReturnValue(Page.Location);
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
      ReactDOM.render(withTheme(React.createElement(CompanyLocation, { companyName: CompanyName.FourSigma })), host);
    });
    expect(Player.location).toBe(LocationName.Sector12FourSigma);

    // Meet 300k rep -> invitation pending; join faction -> Member of Four Sigma
    fourSigma.playerReputation = 300e3;
    act(() => {
      ReactDOM.render(withTheme(React.createElement(CompanyLocation, { companyName: CompanyName.FourSigma })), host);
    });
    expect(host.textContent).toContain("Reputation requirement met — invitation pending!");

    joinFaction(Factions[FactionName.FourSigma]);
    act(() => {
      ReactDOM.render(withTheme(React.createElement(CompanyLocation, { companyName: CompanyName.FourSigma })), host);
    });
    expect(host.textContent).toContain("Member of Four Sigma");

    // 3. QuitJobModal has Cancel button & rep/favor preservation note
    const onCloseSpy = jest.fn();
    const onQuitSpy = jest.fn();
    act(() => {
      ReactDOM.render(
        withTheme(
          React.createElement(QuitJobModal, {
            open: true,
            onClose: onCloseSpy,
            onQuit: onQuitSpy,
            companyName: CompanyName.FourSigma,
            company: fourSigma,
          }),
        ),
        host,
      );
    });
    expect(document.body.textContent).toContain("company reputation and Company Favor are preserved");
    const cancelBtn = findButtonByText(document.body, "Cancel");
    expect(cancelBtn).toBeDefined();
    act(() => {
      cancelBtn?.click();
    });
    expect(onCloseSpy).toHaveBeenCalledTimes(1);
    expect(onQuitSpy).not.toHaveBeenCalled();
    expect(Player.jobs[CompanyName.FourSigma]).toBe(JobName.software0);

    // 4. WorkInProgressRoot during CompanyWork shows Next promotion ETA + Megacorp faction ETA, and Promotion ready!
    Factions[FactionName.FourSigma].prestigeSourceFile();
    Player.factions = [];
    fourSigma.playerReputation = 1000;
    Player.skills.hacking = 300;
    Player.skills.charisma = 300;
    Player.startWork(new CompanyWork({ companyName: CompanyName.FourSigma, singularity: false }));
    Player.startFocusing();

    act(() => {
      ReactDOM.render(withTheme(React.createElement(WorkInProgressRoot)), host);
    });
    const wipUnqualified = host.textContent ?? "";
    expect(wipUnqualified).toContain("Next promotion: Junior Software Engineer");
    expect(wipUnqualified).toContain("rep left");
    expect(wipUnqualified).toContain("Faction invitation at 300.000k rep (25% backdoor discount)");

    // Qualify for next promotion -> Promotion ready!
    const juniorReq = CompanyPositions[JobName.software1].requiredSkills(fourSigma.jobStatReqOffset);
    Player.skills.hacking = juniorReq.hacking;
    Player.skills.charisma = juniorReq.charisma;
    fourSigma.playerReputation = CompanyPositions[JobName.software1].requiredReputation;
    act(() => {
      ReactDOM.render(withTheme(React.createElement(WorkInProgressRoot)), host);
    });
    expect(host.textContent).toContain("Promotion ready! Visit Company / Jobs to claim Junior Software Engineer.");
  });

  test("U11B-5: GenericLocation h4 clears Overview when standalone (200px) and collapses cleanly inside JobRoot, Fulcrum handles dual servers + alreadyInvited, and WorkInProgressRoot handles 0 repRate & NaN skills", () => {
    jest.spyOn(Router, "page").mockReturnValue(Page.Job);

    // 1. GenericLocation h4 has pr: 200px when showBackButton=true, and NOT 200px when showBackButton=false
    const rothman = Locations[LocationName.Sector12RothmanUniversity];
    act(() => {
      ReactDOM.render(
        withTheme(React.createElement(GenericLocation, { location: rothman, showBackButton: true })),
        host,
      );
    });
    const standaloneH4 = host.querySelector("h4");
    expect(standaloneH4).not.toBeNull();
    expect(hasResponsivePaddingRight(standaloneH4, "200px")).toBe(true);

    act(() => {
      ReactDOM.render(
        withTheme(React.createElement(GenericLocation, { location: rothman, showBackButton: false })),
        host,
      );
    });
    const embeddedH4 = host.querySelector("h4");
    expect(embeddedH4).not.toBeNull();
    expect(hasResponsivePaddingRight(embeddedH4, "200px")).toBe(false);

    // 2. Embedded CompanyLocation inside JobRoot has pr: 0 (no 180px horizontal overflow inside multi-job grid)
    Player.jobs[CompanyName.FourSigma] = JobName.software0;
    Player.jobs[CompanyName.JoesGuns] = JobName.employee;
    act(() => {
      ReactDOM.render(withTheme(React.createElement(JobRoot)), host);
    });
    const jobH4 = host.querySelector("h4");
    expect(jobH4).not.toBeNull();
    expect(hasResponsivePaddingRight(jobH4, "200px")).toBe(false);
    const embeddedCompanyBox = jobH4?.nextElementSibling ?? null;
    expect(embeddedCompanyBox).not.toBeNull();
    expect(hasResponsivePaddingRight(embeddedCompanyBox, "180px")).toBe(false);

    // 3. FulcrumTechnologies: fulcrumtech backdoor enables 300k rep discount, while un-backdoored fulcrumassets warns about hidden server; alreadyInvited overrides pending
    const fulcrum = Companies[CompanyName.FulcrumTechnologies];
    const fulcrumTechServer = GetServer("fulcrumtech");
    const fulcrumAssetsServer = GetServer(SpecialServers.FulcrumSecretTechnologies);
    if (!(fulcrumTechServer instanceof Server) || !(fulcrumAssetsServer instanceof Server)) {
      throw new Error("Expected fulcrumtech and fulcrumassets servers");
    }
    fulcrumTechServer.backdoorInstalled = true;
    fulcrumAssetsServer.backdoorInstalled = false;
    Player.jobs[CompanyName.FulcrumTechnologies] = JobName.software0;
    fulcrum.playerReputation = 300e3;
    Factions[FactionName.FulcrumSecretTechnologies].prestigeSourceFile();

    act(() => {
      ReactDOM.render(
        withTheme(React.createElement(CompanyLocation, { companyName: CompanyName.FulcrumTechnologies })),
        host,
      );
    });
    expect(host.textContent).toContain("25% backdoor reputation discount active");
    expect(host.textContent).toContain("Faction invitation at 300.000k rep (25% backdoor discount active)");
    expect(host.textContent).toContain("also requires backdooring Fulcrum's hidden company server.");

    // WorkInProgressRoot reflects the same Fulcrum hidden-server warning
    Player.startWork(new CompanyWork({ companyName: CompanyName.FulcrumTechnologies, singularity: false }));
    Player.startFocusing();
    act(() => {
      ReactDOM.render(withTheme(React.createElement(WorkInProgressRoot)), host);
    });
    expect(host.textContent).toContain("also requires backdooring Fulcrum's hidden server.");

    // Backdooring fulcrumassets clears the hidden-server warning -> invitation pending
    fulcrumAssetsServer.backdoorInstalled = true;
    act(() => {
      ReactDOM.render(
        withTheme(React.createElement(CompanyLocation, { companyName: CompanyName.FulcrumTechnologies })),
        host,
      );
    });
    expect(host.textContent).toContain("Reputation requirement met — invitation pending!");

    // alreadyInvited && !isMember shows distinct received message on both CompanyLocation & WorkInProgressRoot
    Factions[FactionName.FulcrumSecretTechnologies].alreadyInvited = true;
    act(() => {
      ReactDOM.render(
        withTheme(React.createElement(CompanyLocation, { companyName: CompanyName.FulcrumTechnologies })),
        host,
      );
    });
    expect(host.textContent).toContain("Faction invitation received — check Factions to join!");
    expect(host.textContent).not.toContain("invitation pending!");

    act(() => {
      ReactDOM.render(withTheme(React.createElement(WorkInProgressRoot)), host);
    });
    expect(host.textContent).toContain("Faction invitation received — check Factions to join!");

    // 4. WorkInProgressRoot with repRatePerSec === 0 & NaN player skill -> zero Infinity/NaN ETA, NaN skill still reported unmet
    Factions[FactionName.FulcrumSecretTechnologies].alreadyInvited = false;
    fulcrum.playerReputation = 1000;
    Player.skills.hacking = Number.NaN;
    Player.skills.charisma = 300;
    const zeroRateWork = new CompanyWork({ companyName: CompanyName.FulcrumTechnologies, singularity: false });
    jest.spyOn(zeroRateWork, "getGainRates").mockReturnValue(newWorkStats({ reputation: 0, money: 0 }));
    Player.startWork(zeroRateWork);
    Player.startFocusing();

    act(() => {
      ReactDOM.render(withTheme(React.createElement(WorkInProgressRoot)), host);
    });
    const zeroRateText = host.textContent ?? "";
    expect(zeroRateText).toContain("Next promotion: Junior Software Engineer");
    expect(zeroRateText).toContain("Hacking");
    expect(zeroRateText).not.toContain("Infinity");
    expect(zeroRateText).not.toContain("NaN");
  });
});
