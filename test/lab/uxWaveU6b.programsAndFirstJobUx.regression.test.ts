import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { TTheme } from "../../src/Themes/ui/Theme";
import { Player } from "@player";
import { CityName, CompanyName, CompletedProgramName, JobName, LocationName } from "@enums";
import { ProgramsRoot } from "../../src/Programs/ui/ProgramsRoot";
import { CreateProgramWork } from "../../src/Work/CreateProgramWork";
import { buyDarkwebItem } from "../../src/DarkWeb/DarkWeb";
import { LocationCity } from "../../src/Locations/ui/City";
import { CompanyLocation } from "../../src/Locations/ui/CompanyLocation";
import { Companies } from "../../src/Company/Companies";
import { CompanyPositions } from "../../src/Company/CompanyPositions";
import { Terminal } from "../../src/Terminal";
import { AlertEvents } from "../../src/ui/React/AlertManager";
import { Settings } from "../../src/Settings/Settings";
import { asProgramFilePath } from "../../src/Paths/ProgramFilePath";
import { purchaseTorRouter } from "../../src/Locations/ui/TorButton";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function withTheme(node: React.ReactElement): React.ReactElement {
  return React.createElement(TTheme, null, node);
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

function renderAlertText(node: string | JSX.Element): string {
  const box = document.createElement("div");
  act(() => {
    ReactDOM.render(withTheme(typeof node === "string" ? React.createElement("span", null, node) : node), box);
  });
  const text = box.textContent ?? "";
  act(() => {
    ReactDOM.unmountComponentAtNode(box);
  });
  return text;
}

function getLastTerminalText(): string {
  const last = Terminal.outputHistory[Terminal.outputHistory.length - 1];
  if (!last) return "";
  if ("text" in last) return last.text;
  return "";
}

function findProgramCard(container: HTMLElement, programName: string): HTMLElement {
  const headings = Array.from(container.querySelectorAll("h6"));
  const heading = headings.find((el) => el.textContent?.includes(programName));
  if (!heading || !heading.parentElement) {
    throw new Error(`Could not find program card for ${programName}`);
  }
  return heading.parentElement;
}

describe("Wave U6-B — Programs Clarity & First Company Job UX", () => {
  let host: HTMLDivElement;
  let origDisableAscii: boolean;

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
    Terminal.clear();
    origDisableAscii = Settings.DisableASCIIArt;
    Settings.DisableASCIIArt = false;
    Player.city = CityName.Sector12;
    Player.skills.hacking = 1;
    Player.skills.strength = 1;
    Player.skills.defense = 1;
    Player.skills.dexterity = 1;
    Player.skills.agility = 1;
    Player.skills.charisma = 1;
    Player.skills.intelligence = 0;
    Player.money = 1e9;
    Player.jobs = {};
    Player.currentWork = null;
    for (const company of Object.values(Companies)) {
      company.playerReputation = 0;
      company.setFavor(0);
    }
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    Settings.DisableASCIIArt = origDisableAscii;
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test("U6B-1: ProgramsRoot adds Overview pr padding, TOR-aware tip, focused time estimates, and Resume program label", () => {
    // Hacking 50 unlocks AutoLink.exe (25) and BruteSSH.exe (50), leaves SQLInject.exe (750) locked
    Player.skills.hacking = 50;
    Player.skills.intelligence = 0;
    const home = Player.getHomeComputer();
    home.programs = [asProgramFilePath(CompletedProgramName.nuke)];

    act(() => {
      ReactDOM.render(withTheme(React.createElement(ProgramsRoot)), host);
    });

    // 1. pr: { md: "180px" } compiled into Emotion CSS so floating <Overview> never clips the 3rd column
    expect(hasResponsivePaddingRight(host.firstElementChild, "180px")).toBe(true);

    // 2. Non-TOR guidance tip
    expect(host.textContent).toContain("Higher Hacking speeds up coding");
    expect(host.textContent).toContain("*-INC");
    expect(host.textContent).toContain("Or buy a TOR router ($200k at a Tech Vendor 'V' in City)");
    expect(host.textContent).toContain("'buy -l'");
    expect(host.textContent).not.toContain("Since you own a TOR router");

    // 3. Fresh unlocked BruteSSH.exe (level 50, time 10 min) at Hack 50 -> skillMult=1 -> ~10 minutes 0 seconds
    const bruteCardFresh = findProgramCard(host, CompletedProgramName.bruteSsh);
    expect(bruteCardFresh.textContent).toContain("Create program");
    expect(bruteCardFresh.textContent).not.toContain("Resume program");
    expect(bruteCardFresh.textContent).toContain("Est. time (focused):");
    expect(bruteCardFresh.textContent).toContain("~10 minutes 0 seconds");

    // 4. Owned (NUKE.exe) and locked (SQLInject.exe) cards must NOT show Est. time (focused)
    const nukeCard = findProgramCard(host, CompletedProgramName.nuke);
    expect(nukeCard.textContent).not.toContain("Est. time (focused):");
    const sqlCard = findProgramCard(host, CompletedProgramName.sqlInject);
    expect(sqlCard.textContent).not.toContain("Est. time (focused):");

    // 5. Higher Hacking speeds up estimate: Hack 300 on BruteSSH (req 50) -> rawMult=6 -> skillMult=2 -> ~5 minutes 0 seconds
    Player.skills.hacking = 300;
    act(() => {
      ReactDOM.render(withTheme(React.createElement(ProgramsRoot)), host);
    });
    const bruteCardFast = findProgramCard(host, CompletedProgramName.bruteSsh);
    expect(bruteCardFast.textContent).toContain("~5 minutes 0 seconds");

    // 6. Paused *-INC file switches button to "Resume program" and halves remaining estimate at Hack 50
    Player.skills.hacking = 50;
    home.pushProgram(asProgramFilePath(`${CompletedProgramName.bruteSsh}-50.00%-INC`));
    purchaseTorRouter();
    act(() => {
      ReactDOM.render(withTheme(React.createElement(ProgramsRoot)), host);
    });

    // TOR-owned guidance tip replaces non-TOR variant
    expect(host.textContent).toContain("Since you own a TOR router");
    expect(host.textContent).not.toContain("Or buy a TOR router");

    const bruteCardPaused = findProgramCard(host, CompletedProgramName.bruteSsh);
    expect(bruteCardPaused.textContent).toContain("Resume program");
    expect(bruteCardPaused.textContent).not.toContain("Create program");
    expect(bruteCardPaused.textContent).toContain("~5 minutes 0 seconds");

    // AutoLink.exe (fresh, no *-INC) still displays "Create program"
    const autoLinkCard = findProgramCard(host, CompletedProgramName.autoLink);
    expect(autoLinkCard.textContent).toContain("Create program");
    expect(autoLinkCard.textContent).not.toContain("Resume program");

    // 7. Actively working on BruteSSH.exe keeps "Resume focus" and computes live remaining estimate (25% left -> 2m 30s)
    const activeWork = new CreateProgramWork({ singularity: false, programName: CompletedProgramName.bruteSsh });
    activeWork.unitCompleted = activeWork.unitNeeded() * 0.75;
    Player.currentWork = activeWork;
    act(() => {
      ReactDOM.render(withTheme(React.createElement(ProgramsRoot)), host);
    });
    const bruteCardActive = findProgramCard(host, CompletedProgramName.bruteSsh);
    expect(bruteCardActive.textContent).toContain("Resume focus");
    expect(bruteCardActive.textContent).toContain("~2 minutes 30 seconds");

    // 8. Unlocked via Intelligence/2 with hacking < create.level -> skillMult < 1 (matches CreateProgramWork.ts 1:1!)
    Player.currentWork = null;
    home.programs = [asProgramFilePath(CompletedProgramName.nuke)];
    Player.skills.hacking = 1;
    Player.skills.intelligence = 100;
    act(() => {
      ReactDOM.render(withTheme(React.createElement(ProgramsRoot)), host);
    });
    const bruteCardLowHackInt = findProgramCard(host, CompletedProgramName.bruteSsh);
    expect(bruteCardLowHackInt.textContent).toContain("Est. time (focused):");
    expect(bruteCardLowHackInt.textContent).toContain("~12 minutes");
    expect(bruteCardLowHackInt.textContent).not.toContain("~10 minutes 0 seconds");
  });

  test("U6B-2: CreateProgramWork.finish(false) and buyDarkwebItem append usage hints only for port openers", () => {
    const portOpeners: ReadonlyArray<readonly [CompletedProgramName, string]> = [
      [CompletedProgramName.bruteSsh, "brutessh"],
      [CompletedProgramName.ftpCrack, "ftpcrack"],
      [CompletedProgramName.relaySmtp, "relaysmtp"],
      [CompletedProgramName.httpWorm, "httpworm"],
      [CompletedProgramName.sqlInject, "sqlinject"],
    ];

    const emittedAlerts: (string | JSX.Element)[] = [];
    const unsub = AlertEvents.subscribe((content) => {
      emittedAlerts.push(content);
    });

    try {
      // 1. CreateProgramWork.finish(false) for each port opener
      for (const [programName, nsMethod] of portOpeners) {
        emittedAlerts.length = 0;
        const work = new CreateProgramWork({ singularity: false, programName });
        work.finish(false);
        expect(emittedAlerts).toHaveLength(1);
        const msg = renderAlertText(emittedAlerts[0]);
        expect(msg).toContain(`You've finished creating ${programName}!`);
        expect(msg).toContain("The new program can be found on your home computer.");
        expect(msg).toContain(`connect <target>`);
        expect(msg).toContain(`run '${programName}'`);
        expect(msg).toContain("NUKE.exe");
        expect(msg).toContain(`ns.${nsMethod}(target)`);
        expect(msg).toContain("no scp needed");
      }

      // 2. CreateProgramWork.finish(false) for non-port-opener (AutoLink.exe) keeps clean message
      emittedAlerts.length = 0;
      const autoLinkWork = new CreateProgramWork({
        singularity: false,
        programName: CompletedProgramName.autoLink,
      });
      autoLinkWork.finish(false);
      expect(emittedAlerts).toHaveLength(1);
      const autoLinkDialog = renderAlertText(emittedAlerts[0]);
      expect(autoLinkDialog).toContain("You've finished creating AutoLink.exe!");
      expect(autoLinkDialog).toContain("The new program can be found on your home computer.");
      expect(autoLinkDialog).not.toContain("NUKE.exe");
      expect(autoLinkDialog).not.toContain("no scp needed");
    } finally {
      unsub();
    }

    // 3. buyDarkwebItem for port openers vs non-port-opener
    const home = Player.getHomeComputer();
    home.programs = [asProgramFilePath(CompletedProgramName.nuke)];
    Player.money = 1e12;
    purchaseTorRouter();

    for (const [programName, nsMethod] of portOpeners) {
      Terminal.clear();
      buyDarkwebItem(programName);
      const out = getLastTerminalText();
      expect(out).toContain(
        `You have purchased the ${programName} program. The new program can be found on your home computer.`,
      );
      expect(out).toContain("connect <target>");
      expect(out).toContain(`run '${programName}'`);
      expect(out).toContain("NUKE.exe");
      expect(out).toContain(`ns.${nsMethod}(target)`);
      expect(out).toContain("no scp needed");
    }

    Terminal.clear();
    buyDarkwebItem(CompletedProgramName.autoLink);
    const autoLinkOut = getLastTerminalText();
    expect(autoLinkOut).toBe(
      "You have purchased the AutoLink.exe program. The new program can be found on your home computer.",
    );
    expect(autoLinkOut).not.toContain("NUKE.exe");
    expect(autoLinkOut).not.toContain("no scp needed");
  });

  test("U6B-3: City map legend and hover tooltip clarify Company as Jobs / Infiltration", () => {
    jest.useFakeTimers();
    Player.city = CityName.Sector12;

    act(() => {
      ReactDOM.render(withTheme(React.createElement(LocationCity)), host);
    });

    const legend = host.querySelector('[data-testid="city-map-legend"]');
    expect(legend).not.toBeNull();
    expect(legend?.textContent).toContain("Company (Jobs / Infiltration)");

    const fourSigmaEl = host.querySelector(`[aria-label="${LocationName.Sector12FourSigma}"]`);
    expect(fourSigmaEl).not.toBeNull();
    act(() => {
      fourSigmaEl?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      jest.advanceTimersByTime(500);
    });

    const tooltipEl = document.body.querySelector('[role="tooltip"]');
    expect(tooltipEl).not.toBeNull();
    expect(tooltipEl?.textContent).toBe("Four Sigma — Company (Jobs)");
  });

  test("U6B-4: CompanyLocation adds Overview pr padding and shows locked-company inline hint only when unqualified for all roles", () => {
    // Four Sigma at Hack 1: player qualifies for 0 positions -> inline hint shown
    act(() => {
      ReactDOM.render(withTheme(React.createElement(CompanyLocation, { companyName: CompanyName.FourSigma })), host);
    });

    expect(hasResponsivePaddingRight(host.firstElementChild, "180px")).toBe(true);
    expect(host.textContent).toContain("You don't meet the stat requirements for any role at Four Sigma yet.");
    expect(host.textContent).toContain("Hover a job below to see its requirements");
    expect(host.textContent).toContain("Joe's Guns / FoodNStuff");

    // Joe's Guns at Hack 1: player qualifies for Employee -> locked-company hint must NOT show
    act(() => {
      ReactDOM.render(withTheme(React.createElement(CompanyLocation, { companyName: CompanyName.JoesGuns })), host);
    });
    expect(host.textContent).not.toContain("You don't meet the stat requirements for any role");
  });

  test("U6B-5: Employed CompanyLocation & JobListings clarify rep/favor, unmet promotion requirements, and Promote button", () => {
    // 1. Company WITHOUT relatedFaction (Alpha Enterprises), employed as Software Intern, NOT qualified for Junior Software Engineer
    const alpha = Companies[CompanyName.AlphaEnterprises];
    expect(alpha.relatedFaction).toBeUndefined();
    Player.jobs[CompanyName.AlphaEnterprises] = JobName.software0;
    Player.skills.hacking = 100;
    Player.skills.charisma = 100;
    alpha.playerReputation = 0;

    act(() => {
      ReactDOM.render(
        withTheme(React.createElement(CompanyLocation, { companyName: CompanyName.AlphaEnterprises })),
        host,
      );
    });

    expect(host.textContent).toContain(
      "Reputation unlocks promotions (apply again once qualified) and becomes permanent Company Favor after resets.",
    );
    expect(host.textContent).not.toContain("faction invitation");
    expect(host.textContent).toContain("Next promotion (Junior Software Engineer) needs:");
    expect(host.textContent).not.toContain("Promotion ready:");

    const alphaButtons = Array.from(host.querySelectorAll("button")).map((b) => b.textContent ?? "");
    expect(alphaButtons).toContain("Next promotion: Junior Software Engineer");
    // Unrelated track button keeps its normal applyText
    expect(alphaButtons).toContain(CompanyPositions[JobName.business0].applyText);

    // 2. Company WITH relatedFaction (Four Sigma), employed as Software Intern, qualified for Junior Software Engineer ONLY
    const fourSigma = Companies[CompanyName.FourSigma];
    expect(fourSigma.relatedFaction).toBeDefined();
    Player.jobs[CompanyName.FourSigma] = JobName.software0;
    const juniorReqSkills = CompanyPositions[JobName.software1].requiredSkills(fourSigma.jobStatReqOffset);
    Player.skills.hacking = juniorReqSkills.hacking;
    Player.skills.charisma = juniorReqSkills.charisma;
    fourSigma.playerReputation = CompanyPositions[JobName.software1].requiredReputation;

    act(() => {
      ReactDOM.render(withTheme(React.createElement(CompanyLocation, { companyName: CompanyName.FourSigma })), host);
    });

    expect(host.textContent).toContain(
      "Reputation unlocks promotions (apply again once qualified) and becomes permanent Company Favor after resets.",
    );
    expect(host.textContent).toContain("High reputation here can also earn a faction invitation.");
    expect(host.textContent).toContain(
      "Promotion ready: Junior Software Engineer — click Promote below (promotions are not automatic).",
    );

    const fourSigmaButtons = Array.from(host.querySelectorAll("button")).map((b) => b.textContent ?? "");
    expect(fourSigmaButtons).toContain("Promote to Junior Software Engineer");

    // 3. Skip-tier qualification (qualified for Senior Software Engineer while holding Software Intern):
    // banner and JobListings button stay 100% consistent
    const seniorReqSkills = CompanyPositions[JobName.software2].requiredSkills(fourSigma.jobStatReqOffset);
    Player.skills.hacking = seniorReqSkills.hacking;
    Player.skills.charisma = seniorReqSkills.charisma;
    fourSigma.playerReputation = CompanyPositions[JobName.software2].requiredReputation;

    act(() => {
      ReactDOM.render(withTheme(React.createElement(CompanyLocation, { companyName: CompanyName.FourSigma })), host);
    });

    expect(host.textContent).toContain(
      "Promotion ready: Senior Software Engineer — click Promote below (promotions are not automatic).",
    );
    const skipTierButtons = Array.from(host.querySelectorAll("button")).map((b) => b.textContent ?? "");
    expect(skipTierButtons).toContain("Promote to Senior Software Engineer");
  });
});
