import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import {
  AugmentationName,
  CityName,
  CompanyName,
  CompletedProgramName,
  CrimeType,
  FactionName,
  FactionWorkType,
  GymType,
  JobField,
  JobName,
  LocationName,
  UniversityClassType,
} from "@enums";
import { Player } from "@player";
import { PlayerOwnedAugmentation } from "../../src/Augmentation/PlayerOwnedAugmentation";
import { BitNodeMultipliers, replaceCurrentNodeMults } from "../../src/BitNode/BitNodeMultipliers";
import { CONSTANTS } from "../../src/Constants";
import { Companies } from "../../src/Company/Companies";
import { CompanyPositions } from "../../src/Company/CompanyPositions";
import { getNextOfferedCompanyPosition } from "../../src/Company/GetNextCompanyPosition";
import { getMultiplierFromCharisma } from "../../src/DarkNet/api/DarknetEngineApi";
import { joinFaction } from "../../src/Faction/FactionHelpers";
import { Factions } from "../../src/Faction/Factions";
import { CompanyLocation } from "../../src/Locations/ui/CompanyLocation";
import { Sleeve } from "../../src/PersonObjects/Sleeve/Sleeve";
import { Settings } from "../../src/Settings/Settings";
import { TTheme } from "../../src/Themes/ui/Theme";
import { CompanyWork } from "../../src/Work/CompanyWork";
import { calculateCompanyWorkStats } from "../../src/Work/Formulas";
import { GameRoot } from "../../src/ui/GameRoot";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { Page, pendingRouterActions, Router, setRouter, type IRouter } from "../../src/ui/Router";
import { fixDoImportIssue, getNS, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function withTheme(node: React.ReactElement): React.ReactElement {
  return React.createElement(TTheme, null, node);
}

function grantHighStats(): void {
  Player.exp.hacking = 1e100;
  Player.exp.strength = 1e100;
  Player.exp.defense = 1e100;
  Player.exp.dexterity = 1e100;
  Player.exp.agility = 1e100;
  Player.exp.charisma = 1e100;
  Player.updateSkillLevels();
}

describe("Wave Q12-A — Singularity Focus Sync, SF15.2 Company Rep Mult, and Non-Entry/Gap Business Promotions", () => {
  let host: HTMLDivElement;
  let savedSettings: typeof Settings | null = null;
  let savedRouter: IRouter;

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
    if (typeof window.scrollTo !== "function") {
      Object.defineProperty(window, "scrollTo", {
        writable: true,
        value: () => {},
      });
    }
  });

  beforeEach(() => {
    savedRouter = Router;
    pendingRouterActions.length = 0;
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    replaceCurrentNodeMults(new BitNodeMultipliers());
    setupBasicTestingEnvironment();
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    jest.spyOn(window, "scrollTo").mockImplementation(() => {});
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    setRouter(savedRouter);
    pendingRouterActions.length = 0;
    Player.currentWork = null;
    Player.stopFocusing();
    replaceCurrentNodeMults(new BitNodeMultipliers());
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  describe("Q12-SW-1: setFocus(false), focus=false work starters, and GameRoot SuppressLoadPopups focus sync", () => {
    test("Q12-SW-1a: ns.singularity.setFocus(false) clears Player.focus immediately and is idempotent", () => {
      grantHighStats();
      const ns = getNS();
      const toPageSpy = jest.spyOn(Router, "toPage").mockImplementation(() => {});

      expect(ns.singularity.applyToCompany(CompanyName.MegaCorp, JobField.software)).toBe(JobName.software0);
      expect(ns.singularity.workForCompany(CompanyName.MegaCorp, true)).toBe(true);
      expect(Player.focus).toBe(true);
      expect(ns.singularity.isFocused()).toBe(true);

      toPageSpy.mockClear();
      expect(ns.singularity.setFocus(false)).toBe(true);
      expect(Player.focus).toBe(false);
      expect(ns.singularity.isFocused()).toBe(false);
      expect(toPageSpy).toHaveBeenCalledWith(Page.Terminal);

      // Second setFocus(false) must return false since Player is already unfocused
      toPageSpy.mockClear();
      expect(ns.singularity.setFocus(false)).toBe(false);
      expect(Player.focus).toBe(false);
      expect(toPageSpy).not.toHaveBeenCalled();

      // Re-focusing restores focus and returns true, second call returns false
      expect(ns.singularity.setFocus(true)).toBe(true);
      expect(Player.focus).toBe(true);
      expect(ns.singularity.isFocused()).toBe(true);
      expect(toPageSpy).toHaveBeenCalledWith(Page.Work);
      expect(ns.singularity.setFocus(true)).toBe(false);
    });

    test("Q12-SW-1b: all Singularity and Grafting work starters with focus=false clear Player.focus immediately", () => {
      grantHighStats();
      Player.sourceFiles.set(10, 3);
      Player.money = 1e15;
      joinFaction(Factions[FactionName.Sector12]);
      const ns = getNS();
      const toPageSpy = jest.spyOn(Router, "toPage").mockImplementation(() => {});

      expect(ns.singularity.applyToCompany(CompanyName.MegaCorp, JobField.software)).toBe(JobName.software0);

      const startFocusedBaseline = (): void => {
        expect(ns.singularity.workForCompany(CompanyName.MegaCorp, true)).toBe(true);
        expect(Player.focus).toBe(true);
        toPageSpy.mockClear();
      };

      // 1. universityCourse(..., false)
      Player.city = CityName.Sector12;
      startFocusedBaseline();
      expect(
        ns.singularity.universityCourse(
          LocationName.Sector12RothmanUniversity,
          UniversityClassType.computerScience,
          false,
        ),
      ).toBe(true);
      expect(Player.focus).toBe(false);
      expect(ns.singularity.isFocused()).toBe(false);
      expect(toPageSpy).toHaveBeenCalledWith(Page.Terminal);

      // 2. gymWorkout(..., false)
      startFocusedBaseline();
      expect(ns.singularity.gymWorkout(LocationName.Sector12PowerhouseGym, GymType.strength, false)).toBe(true);
      expect(Player.focus).toBe(false);
      expect(ns.singularity.isFocused()).toBe(false);
      expect(toPageSpy).toHaveBeenCalledWith(Page.Terminal);

      // 3. workForCompany(..., false)
      startFocusedBaseline();
      expect(ns.singularity.workForCompany(CompanyName.MegaCorp, false)).toBe(true);
      expect(Player.focus).toBe(false);
      expect(ns.singularity.isFocused()).toBe(false);
      expect(toPageSpy).toHaveBeenCalledWith(Page.Terminal);

      // 4. workForFaction (hacking, field, security) with focus=false
      for (const workType of [FactionWorkType.hacking, FactionWorkType.field, FactionWorkType.security]) {
        startFocusedBaseline();
        expect(ns.singularity.workForFaction(FactionName.Sector12, workType, false)).toBe(true);
        expect(Player.focus).toBe(false);
        expect(ns.singularity.isFocused()).toBe(false);
        expect(toPageSpy).toHaveBeenCalledWith(Page.Terminal);
      }

      // 5. grafting.graftAugmentation(..., false)
      Player.city = CityName.NewTokyo;
      startFocusedBaseline();
      expect(ns.grafting.graftAugmentation(AugmentationName.BitWire, false)).toBe(true);
      expect(Player.focus).toBe(false);
      expect(ns.singularity.isFocused()).toBe(false);
      expect(toPageSpy).toHaveBeenCalledWith(Page.Terminal);

      // 6. createProgram(..., false) — including stale focus=true with currentWork=null
      Player.currentWork = null;
      Player.startFocusing();
      toPageSpy.mockClear();
      expect(ns.singularity.createProgram(CompletedProgramName.bruteSsh, false)).toBe(true);
      expect(Player.focus).toBe(false);
      expect(ns.singularity.isFocused()).toBe(false);
      expect(toPageSpy).toHaveBeenCalledWith(Page.Terminal);

      // 7. commitCrime(..., false) — including stale focus=true with currentWork=null
      Player.currentWork = null;
      Player.startFocusing();
      toPageSpy.mockClear();
      expect(ns.singularity.commitCrime(CrimeType.shoplift, false)).toBeGreaterThan(0);
      expect(Player.focus).toBe(false);
      expect(ns.singularity.isFocused()).toBe(false);
      expect(toPageSpy).toHaveBeenCalledWith(Page.Terminal);

      // When already unfocused, starting with focus=false must keep focus=false and NOT route to Terminal
      toPageSpy.mockClear();
      expect(ns.singularity.workForCompany(CompanyName.MegaCorp, false)).toBe(true);
      expect(Player.focus).toBe(false);
      expect(toPageSpy).not.toHaveBeenCalled();

      // Failure paths with focus=false while focused must preserve Player.focus === true
      startFocusedBaseline();
      Player.city = CityName.Aevum;
      expect(
        ns.singularity.universityCourse(
          LocationName.Sector12RothmanUniversity,
          UniversityClassType.computerScience,
          false,
        ),
      ).toBe(false);
      expect(Player.focus).toBe(true);
      expect(ns.singularity.workForFaction(FactionName.Daedalus, FactionWorkType.hacking, false)).toBe(false);
      expect(Player.focus).toBe(true);
      expect(toPageSpy).not.toHaveBeenCalled();

      // Neuroreceptor Management Implant keeps focusPenalty() === 1 even when unfocused
      expect(ns.singularity.setFocus(false)).toBe(true);
      expect(Player.focus).toBe(false);
      expect(Player.focusPenalty()).toBe(CONSTANTS.BaseFocusBonus);
      Player.augmentations.push(new PlayerOwnedAugmentation(AugmentationName.NeuroreceptorManager));
      expect(Player.focusPenalty()).toBe(1);
    });

    test("Q12-SW-1c: GameRoot stops focusing on SuppressLoadPopups Terminal start and handles same-tick focus->unfocus", () => {
      grantHighStats();
      const ns = getNS();
      expect(ns.singularity.applyToCompany(CompanyName.MegaCorp, JobField.software)).toBe(JobName.software0);

      // 1. Mount GameRoot with active work + Player.focus=true + SuppressLoadPopups=true
      Settings.SuppressLoadPopups = true;
      Player.startWork(new CompanyWork({ singularity: false, companyName: CompanyName.MegaCorp }));
      Player.startFocusing();

      act(() => {
        ReactDOM.render(withTheme(React.createElement(GameRoot)), host);
      });

      expect(Router.page()).toBe(Page.Terminal);
      expect(Player.focus).toBe(false);

      // 2. Real browser same-tick race: start focused work then immediately unfocus before React commits Page.Work
      act(() => {
        expect(ns.singularity.workForCompany(CompanyName.MegaCorp, true)).toBe(true);
        expect(ns.singularity.setFocus(false)).toBe(true);
      });

      expect(Router.page()).toBe(Page.Terminal);
      expect(Player.focus).toBe(false);
      expect(ns.singularity.isFocused()).toBe(false);

      // 3. Contrast: with SuppressLoadPopups=false, GameRoot mounts on Page.Work and keeps Player.focus=true
      act(() => {
        ReactDOM.unmountComponentAtNode(host);
      });
      Settings.SuppressLoadPopups = false;
      Player.startWork(new CompanyWork({ singularity: false, companyName: CompanyName.MegaCorp }));
      Player.startFocusing();

      act(() => {
        ReactDOM.render(withTheme(React.createElement(GameRoot)), host);
      });

      expect(Router.page()).toBe(Page.Work);
      expect(Player.focus).toBe(true);
    });
  });

  describe("Q12-SW-2: calculateCompanyWorkStats applies SF15 Level 2 charisma multiplier to company reputation", () => {
    test("SF15 >= 2 multiplies both salary and company reputation by getMultiplierFromCharisma(1.5) for Player and Sleeve", () => {
      Player.sourceFiles.clear();
      Player.bitNodeOptions.sourceFileOverrides.clear();
      Player.skills.hacking = 500;
      Player.skills.charisma = 5000;
      Player.skills.strength = 200;
      Player.skills.defense = 200;
      Player.skills.dexterity = 200;
      Player.skills.agility = 200;
      Player.skills.intelligence = 0;

      const company = Companies[CompanyName.ECorp];
      const position = CompanyPositions[JobName.software0];
      const favor = 50;

      const expectedMult = getMultiplierFromCharisma(1.5);
      expect(expectedMult).toBeGreaterThan(1.4);

      // Baseline: no SF15
      const baseline = calculateCompanyWorkStats(Player, company, position, favor);
      expect(baseline.money).toBeGreaterThan(0);
      expect(baseline.reputation).toBeGreaterThan(0);

      // SF15 Level 1: must NOT apply Level 2 bonus (bit-identical to baseline)
      Player.sourceFiles.set(15, 1);
      const lvl1 = calculateCompanyWorkStats(Player, company, position, favor);
      expect(lvl1.money).toBe(baseline.money);
      expect(lvl1.reputation).toBe(baseline.reputation);

      // SF15 Level 2: MUST multiply BOTH salary AND reputation by getMultiplierFromCharisma(1.5)
      Player.sourceFiles.set(15, 2);
      const lvl2 = calculateCompanyWorkStats(Player, company, position, favor);
      expect(lvl2.money).toBeCloseTo(baseline.money * expectedMult, 8);
      expect(lvl2.reputation).toBeCloseTo(baseline.reputation * expectedMult, 8);

      // SF15 Level 3: still applies Level 2 bonus
      Player.sourceFiles.set(15, 3);
      const lvl3 = calculateCompanyWorkStats(Player, company, position, favor);
      expect(lvl3.money).toBeCloseTo(baseline.money * expectedMult, 8);
      expect(lvl3.reputation).toBeCloseTo(baseline.reputation * expectedMult, 8);

      // Sleeve worker also receives SF15.2 company reputation multiplier
      const sleeve = new Sleeve();
      sleeve.skills.hacking = 500;
      sleeve.skills.charisma = 500;
      Player.sourceFiles.delete(15);
      const sleeveBaseline = calculateCompanyWorkStats(sleeve, company, position, favor);
      Player.sourceFiles.set(15, 2);
      const sleeveLvl2 = calculateCompanyWorkStats(sleeve, company, position, favor);
      expect(sleeveLvl2.money).toBeCloseTo(sleeveBaseline.money * expectedMult, 8);
      expect(sleeveLvl2.reputation).toBeCloseTo(sleeveBaseline.reputation * expectedMult, 8);
    });
  });

  describe("Q12-SW-3: Business/CEO jobs at 6 non-entry companies & business3 -> business5 gap promotion", () => {
    test("Q12-SW-3a: applyToCompany and applyForJob reach CEO at DefComm/HeliosLabs and promote business3->business5 at AeroCorp/Omnia/Solaris/DeltaOne", () => {
      grantHighStats();
      const ns = getNS();

      // 1. CEO-only business companies: DefComm, Helios Labs
      for (const companyName of [CompanyName.DefComm, CompanyName.HeliosLabs]) {
        const company = Companies[companyName];
        company.playerReputation = 0;
        expect(ns.singularity.applyToCompany(companyName, JobField.business)).toBeNull();

        company.playerReputation = 5e6;
        expect(ns.singularity.applyToCompany(companyName, JobField.business)).toBe(JobName.business5);
        expect(Player.jobs[companyName]).toBe(JobName.business5);

        // Already CEO -> returns null
        expect(ns.singularity.applyToCompany(companyName, JobField.business)).toBeNull();
      }

      // 2. business3 + business5 (no business0..2, no business4) companies
      const gapCompanies: readonly CompanyName[] = [
        CompanyName.AeroCorp,
        CompanyName.OmniaCybersystems,
        CompanyName.SolarisSpaceSystems,
        CompanyName.DeltaOne,
      ];
      for (const companyName of gapCompanies) {
        const company = Companies[companyName];

        // Qualified for Operations Manager (business3) only -> hired as Operations Manager
        company.playerReputation = 200e3;
        expect(ns.singularity.applyToCompany(companyName, JobField.business)).toBe(JobName.business3);
        expect(Player.jobs[companyName]).toBe(JobName.business3);

        // Re-applying while unqualified for CEO reports unmet CEO promotion requirements (NOT "highest position available")
        const unmetRes = Player.applyForJob(company, CompanyPositions[JobName.business3]);
        expect(unmetRes.success).toBe(false);
        expect(unmetRes.message).toContain("do not qualify for a promotion");
        expect(unmetRes.message).not.toContain("highest Business position available");

        // Once qualified for CEO (business5), applying promotes business3 -> business5 skipping unoffered business4
        company.playerReputation = 5e6;
        expect(ns.singularity.applyToCompany(companyName, JobField.business)).toBe(JobName.business5);
        expect(Player.jobs[companyName]).toBe(JobName.business5);

        // Already CEO -> returns null
        expect(ns.singularity.applyToCompany(companyName, JobField.business)).toBeNull();
      }

      // 3. Direct hire straight to CEO on AeroCorp when already qualified from scratch
      ns.singularity.quitJob(CompanyName.AeroCorp);
      Companies[CompanyName.AeroCorp].playerReputation = 5e6;
      expect(ns.singularity.applyToCompany(CompanyName.AeroCorp, JobField.business)).toBe(JobName.business5);

      // 4. Regression check: companies that genuinely cap at business3 (Rho Construction) still report highest available
      const rho = Companies[CompanyName.RhoConstruction];
      rho.playerReputation = 1e10;
      expect(ns.singularity.applyToCompany(CompanyName.RhoConstruction, JobField.business)).toBe(JobName.business3);
      const rhoReapply = Player.applyForJob(rho, CompanyPositions[JobName.business3]);
      expect(rhoReapply.success).toBe(false);
      expect(rhoReapply.message).toContain("highest Business position available");

      // 5. Invalid field returns null cleanly
      expect(ns.singularity.applyToCompany(CompanyName.MegaCorp, JobField.agent)).toBeNull();

      // 6. getNextOfferedCompanyPosition skips unoffered gaps and terminates cleanly on hypothetical cycles
      const aero = Companies[CompanyName.AeroCorp];
      expect(getNextOfferedCompanyPosition(aero, CompanyPositions[JobName.business3])).toBe(
        CompanyPositions[JobName.business5],
      );
      expect(getNextOfferedCompanyPosition(rho, CompanyPositions[JobName.business3])).toBeNull();

      const business4 = CompanyPositions[JobName.business4];
      const origNext = business4.nextPosition;
      try {
        // Construct a synthetic cycle through unoffered business4 -> business3 -> business4 on a company lacking both
        const food = Companies[CompanyName.FoodNStuff];
        business4.nextPosition = JobName.business3;
        expect(getNextOfferedCompanyPosition(food, CompanyPositions[JobName.business3])).toBeNull();
      } finally {
        business4.nextPosition = origNext;
      }
    });

    test("Q12-SW-3b: CompanyLocation & JobListings show business3 -> business5 promotion banner and Promote button at AeroCorp", () => {
      grantHighStats();
      const aero = Companies[CompanyName.AeroCorp];

      // 1. Employed as Operations Manager (business3), NOT yet qualified for CEO (business5)
      Player.jobs[CompanyName.AeroCorp] = JobName.business3;
      aero.playerReputation = 200e3;

      act(() => {
        ReactDOM.render(withTheme(React.createElement(CompanyLocation, { companyName: CompanyName.AeroCorp })), host);
      });

      expect(host.textContent).toContain("Next promotion (Chief Executive Officer) needs:");
      expect(host.textContent).not.toContain("Promotion ready:");
      const unmetButtons = Array.from(host.querySelectorAll("button")).map((b) => b.textContent ?? "");
      expect(unmetButtons).toContain("Next promotion: Chief Executive Officer");

      // 2. Raise rep to qualify for CEO (business5) -> banner & button switch to Promote, clicking promotes to CEO
      act(() => {
        ReactDOM.unmountComponentAtNode(host);
      });
      aero.playerReputation = 5e6;

      act(() => {
        ReactDOM.render(withTheme(React.createElement(CompanyLocation, { companyName: CompanyName.AeroCorp })), host);
      });

      expect(host.textContent).toContain(
        "Promotion ready: Chief Executive Officer — click Promote below (promotions are not automatic).",
      );
      const promoteBtn = Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find(
        (b) => b.textContent === "Promote to Chief Executive Officer",
      );
      expect(promoteBtn).toBeDefined();

      act(() => {
        promoteBtn?.click();
      });
      expect(Player.jobs[CompanyName.AeroCorp]).toBe(JobName.business5);

      // 3. Unemployed at AeroCorp while qualified for BOTH business3 and business5 -> only CEO button shown (not redundant business3)
      act(() => {
        ReactDOM.unmountComponentAtNode(host);
      });
      Player.quitJob(CompanyName.AeroCorp, true);
      aero.playerReputation = 5e6;

      act(() => {
        ReactDOM.render(withTheme(React.createElement(CompanyLocation, { companyName: CompanyName.AeroCorp })), host);
      });

      const unemployedButtons = Array.from(host.querySelectorAll("button")).map((b) => b.textContent ?? "");
      expect(unemployedButtons).toContain(CompanyPositions[JobName.business5].applyText);
      expect(unemployedButtons).not.toContain(CompanyPositions[JobName.business3].applyText);
    });

    test("Q12-SW-3c: getCompanyPositionInfo.nextPosition and Player.getNextCompanyPosition report only offered positions", () => {
      grantHighStats();
      const ns = getNS();

      // 1. AeroCorp business3 -> business5 -> null (walking nextPosition never throws on unoffered business4)
      const aeroOps = ns.singularity.getCompanyPositionInfo(CompanyName.AeroCorp, JobName.business3);
      expect(aeroOps.nextPosition).toBe(JobName.business5);
      if (aeroOps.nextPosition === null) {
        throw new Error("Expected AeroCorp Operations Manager nextPosition to be CEO");
      }
      const aeroCeo = ns.singularity.getCompanyPositionInfo(CompanyName.AeroCorp, aeroOps.nextPosition);
      expect(aeroCeo.nextPosition).toBeNull();

      // 2. WatchdogSecurity software5 & RhoConstruction business3 cap cleanly at null
      expect(
        ns.singularity.getCompanyPositionInfo(CompanyName.WatchdogSecurity, JobName.software5).nextPosition,
      ).toBeNull();
      expect(
        ns.singularity.getCompanyPositionInfo(CompanyName.RhoConstruction, JobName.business3).nextPosition,
      ).toBeNull();

      // 3. Contiguous track preserved: MegaCorp software0 -> software1
      expect(ns.singularity.getCompanyPositionInfo(CompanyName.MegaCorp, JobName.software0).nextPosition).toBe(
        JobName.software1,
      );

      // 4. Player.getNextCompanyPosition never returns an unoffered entryPosType
      const defComm = Companies[CompanyName.DefComm];
      defComm.playerReputation = 5e6;
      expect(Player.getNextCompanyPosition(defComm, CompanyPositions[JobName.business0])).toBe(
        CompanyPositions[JobName.business5],
      );
      expect(
        Player.getNextCompanyPosition(Companies[CompanyName.MegaCorp], CompanyPositions[JobName.agent0]),
      ).toBeNull();
    });
  });
});
