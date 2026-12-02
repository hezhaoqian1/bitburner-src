import React, { Profiler } from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { CityName, CorpEmployeeJob, FactionName, IndustryType } from "@enums";
import { Player } from "@player";
import { createDivision, sellMaterial } from "../../src/Corporation/Actions";
import { Corporation } from "../../src/Corporation/Corporation";
import * as CorpGuidance from "../../src/Corporation/corpGuidance";
import { resetIndustryResearchTrees } from "../../src/Corporation/data/IndustryData";
import { CorporationRoot } from "../../src/Corporation/ui/CorporationRoot";
import { GameCycleEvents } from "../../src/GameCycleEvents";
import { resetGangs } from "../../src/Gang/AllGangs";
import { GangMemberUpgrades } from "../../src/Gang/GangMemberUpgrades";
import * as GangGuidance from "../../src/Gang/gangGuidance";
import { GangRoot } from "../../src/Gang/ui/GangRoot";
import { TTheme } from "../../src/Themes/ui/Theme";
import * as RecordUtils from "../../src/Types/Record";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function withTheme(node: React.ReactElement): React.ReactElement {
  return React.createElement(TTheme, null, node);
}

function findTabByText(root: ParentNode, label: string): HTMLButtonElement | undefined {
  return Array.from(root.querySelectorAll<HTMLButtonElement>("[role='tab']")).find(
    (btn) => btn.textContent?.trim() === label,
  );
}

function findButtonByText(root: ParentNode, label: string): HTMLButtonElement | undefined {
  return Array.from(root.querySelectorAll<HTMLButtonElement>("button")).find(
    (btn) => btn.textContent?.trim() === label,
  );
}

describe("Wave Q-Audit-3B: Gang & Corporation High-Frequency UI Re-Render Performance", () => {
  let host: HTMLDivElement;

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
    resetGangs();
    GangGuidance.resetGangGuideDismissal();
    resetIndustryResearchTrees();
    CorpGuidance.resetCorpGuideDismissal();
    Player.sourceFiles.set(2, 3);
    Player.sourceFiles.set(3, 3);
    Player.gang = null;
    Player.corporation = null;
    Player.money = 1e9;
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    resetGangs();
    GangGuidance.resetGangGuideDismissal();
    resetIndustryResearchTrees();
    CorpGuidance.resetCorpGuideDismissal();
    Player.gang = null;
    Player.corporation = null;
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test("Bug 4A: GangRoot skips idle 5Hz full-tree re-renders and EquipmentsSubpage avoids 5-category scans while keeping live updates instant", () => {
    Player.startGang(FactionName.SlumSnakes, false);
    const gang = Player.gang;
    if (!gang) {
      throw new Error("Expected combat gang");
    }
    gang.respect = 1e12;
    for (let i = 0; i < 12; ++i) {
      gang.recruitMember(`member-${i}`);
    }
    // Moderate respect (~3x discount) so Baseball Bat costs ~$315k >> $20 while Player.money ticks +$1
    gang.respect = 1e7;
    Player.money = 0;

    let gangRootCommits = 0;
    const onGangRender = (): void => {
      gangRootCommits += 1;
    };

    const guidanceSpy = jest.spyOn(GangGuidance, "computeGangGuidance");
    const keysSpy = jest.spyOn(RecordUtils, "getRecordKeys");

    act(() => {
      ReactDOM.render(
        withTheme(
          <Profiler id="gang-root" onRender={onGangRender}>
            <GangRoot />
          </Profiler>,
        ),
        host,
      );
    });

    // Switch to the Equipment tab with 12 members
    const equipmentTab = findTabByText(host, "Equipment");
    if (!equipmentTab) {
      throw new Error("Expected Equipment tab");
    }
    keysSpy.mockClear();
    act(() => {
      equipmentTab.click();
    });

    // EquipmentsSubpage must NOT scan all 32 GangMemberUpgrades x 5 categories x 12 members (60 getRecordKeys calls)
    const upgradeKeyCallsOnEquipmentRender = keysSpy.mock.calls.filter(([arg]) => arg === GangMemberUpgrades).length;
    expect(upgradeKeyCallsOnEquipmentRender).toBe(0);

    // Reset counters before emitting 20 idle 5Hz GameCycleEvents ticks (stepping storedCycles 0..9 + tiny Player.money +$1)
    gangRootCommits = 0;
    guidanceSpy.mockClear();

    for (let i = 0; i < 20; ++i) {
      act(() => {
        gang.storedCycles = i % 10;
        Player.money += 1;
        GameCycleEvents.emit();
      });
    }

    expect(gangRootCommits).toBe(0);
    expect(guidanceSpy).not.toHaveBeenCalled();

    // Crossing the bonus-time threshold (25 -> 26 cycles) triggers a live re-render immediately
    gang.storedCycles = 25;
    act(() => {
      GameCycleEvents.emit();
    });
    expect(gangRootCommits).toBe(0);

    gang.storedCycles = 26;
    act(() => {
      GameCycleEvents.emit();
    });
    expect(gangRootCommits).toBe(1);
    gang.storedCycles = 0;
    act(() => {
      GameCycleEvents.emit();
    });
    gangRootCommits = 0;
    guidanceSpy.mockClear();

    // Real gang state change (e.g. 2s gang tick updating respect) updates immediately on next cycle
    gang.respect += 5000;
    act(() => {
      GameCycleEvents.emit();
    });
    expect(gangRootCommits).toBe(1);
    expect(guidanceSpy).toHaveBeenCalledTimes(1);

    // Per-member earnedRespect change updates immediately even if total gang.respect is unchanged
    gang.members[0].earnedRespect += 50;
    act(() => {
      GameCycleEvents.emit();
    });
    expect(gangRootCommits).toBe(2);

    // Crossing an upgrade affordability threshold updates Equipment buttons immediately
    const baseballBat = GangMemberUpgrades["Baseball Bat"];
    const batCost = gang.getUpgradeCost(baseballBat);
    const findFirstBatButton = (): HTMLButtonElement | undefined =>
      Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find((btn) =>
        btn.textContent?.includes("Baseball Bat"),
      );

    expect(findFirstBatButton()?.disabled).toBe(true);

    Player.money = batCost + 100;
    act(() => {
      GameCycleEvents.emit();
    });
    const enabledBatBtn = findFirstBatButton();
    expect(enabledBatBtn?.disabled).toBe(false);

    // Clicking the upgrade button purchases immediately and renders it under Purchased Upgrades
    act(() => {
      enabledBatBtn?.click();
    });
    expect(gang.members[0].upgrades).toContain("Baseball Bat");
  });

  test("Bug 4B: CorporationRoot skips idle 5Hz full-tree re-renders and gates closed modals while CorpStateProgressBar still animates smoothly", () => {
    const corp = new Corporation({ name: "PerfCorp", seedFunded: true });
    corp.funds = 500e9;
    corp.revenue = 1000;
    corp.expenses = 200;
    createDivision(corp, IndustryType.Agriculture, "Agri");
    const agri = corp.divisions.get("Agri");
    if (!agri) {
      throw new Error("Expected Agri division");
    }
    const warehouse = agri.warehouses[CityName.Sector12];
    if (!warehouse) {
      throw new Error("Expected Sector-12 warehouse");
    }
    warehouse.size = 500;
    Player.corporation = corp;

    let corpRootCommits = 0;
    const onCorpRender = (): void => {
      corpRootCommits += 1;
    };

    const checklistSpy = jest.spyOn(CorpGuidance, "getCorporationOnboardingChecklist");
    const diagSpy = jest.spyOn(CorpGuidance, "getDivisionDiagnostics");
    const offerSpy = jest.spyOn(corp, "getInvestmentOffer");

    act(() => {
      ReactDOM.render(
        withTheme(
          <Profiler id="corp-root" onRender={onCorpRender}>
            <CorporationRoot />
          </Profiler>,
        ),
        host,
      );
    });

    // Closed FindInvestorsModal must NOT mount or evaluate getInvestmentOffer while closed
    expect(offerSpy).not.toHaveBeenCalled();

    // 1. Overview tab: 20 separate 5Hz GameCycleEvents ticks (storedCycles cycling 1..9 in normal play) trigger 0 full-tree re-renders
    corpRootCommits = 0;
    checklistSpy.mockClear();

    for (let i = 1; i <= 20; ++i) {
      act(() => {
        corp.storedCycles = i % 10;
        GameCycleEvents.emit();
      });
    }

    expect(corpRootCommits).toBe(0);
    expect(checklistSpy).not.toHaveBeenCalled();
    expect(offerSpy).not.toHaveBeenCalled();

    // Real Corp state change (funds/revenue) re-renders immediately on next cycle
    corp.funds += 10e9;
    act(() => {
      GameCycleEvents.emit();
    });
    expect(corpRootCommits).toBe(1);
    expect(offerSpy).not.toHaveBeenCalled();

    // Netscript-style employeeNextJobs and sellMaterial updates refresh Overview SetupGuideBanner immediately
    const office = agri.offices[CityName.Sector12];
    if (!office) {
      throw new Error("Expected Sector-12 office");
    }
    office.hireRandomEmployee(CorpEmployeeJob.Unassigned);
    office.autoAssignJob(CorpEmployeeJob.Operations, 1);
    act(() => {
      GameCycleEvents.emit();
    });
    expect(corpRootCommits).toBe(2);
    expect(host.textContent).toContain("Corporation Setup Guide (3/5)");

    sellMaterial(warehouse.materials.Plants, "MAX", "MP");
    act(() => {
      GameCycleEvents.emit();
    });
    expect(corpRootCommits).toBe(3);
    expect(host.textContent).toContain("Corporation Setup Guide (4/5)");

    // Closed modal mounts cleanly on demand when button is clicked
    const findInvestorsBtn = findButtonByText(host, "Find Investors");
    expect(findInvestorsBtn).toBeDefined();
    act(() => {
      findInvestorsBtn?.click();
    });
    expect(offerSpy).toHaveBeenCalled();
    expect(document.body.textContent).toContain("Find Investors");

    // Close modal before switching tabs
    act(() => {
      const rejectOrClose = Array.from(document.body.querySelectorAll<HTMLButtonElement>("button")).find(
        (b) => b.textContent?.trim() === "Reject Offer" || b.textContent?.trim() === "Close",
      );
      rejectOrClose?.click();
    });

    // 2. Division Warehouse tab: idle ticks animate CorpStateProgressBar smoothly while DivisionWarehouse triggers 0 full re-renders
    const agriTab = findTabByText(host, "Agri");
    if (!agriTab) {
      throw new Error("Expected Agri tab");
    }
    corp.storedCycles = 0;
    act(() => {
      agriTab.click();
    });

    const initialBarText = host.textContent ?? "";
    expect(initialBarText).toContain("[|-----------------]");

    diagSpy.mockClear();
    for (let i = 1; i <= 9; ++i) {
      act(() => {
        corp.storedCycles = i;
        GameCycleEvents.emit();
      });
    }

    // Progress bar updated live to full bar without re-rendering DivisionWarehouse!
    expect(host.textContent).toContain("[||||||||||||||||||]");
    expect(diagSpy).not.toHaveBeenCalled();

    // Real Corp state transition re-renders DivisionWarehouse immediately
    const prevStateBefore = corp.state.prevName;
    corp.state.incrementState();
    corp.storedCycles = 0;
    act(() => {
      GameCycleEvents.emit();
    });
    expect(corp.state.prevName).not.toBe(prevStateBefore);
    expect(diagSpy).toHaveBeenCalledTimes(1);

    // Netscript-style office.teaPending mutation on Division tab triggers immediate refresh
    diagSpy.mockClear();
    office.teaPending = true;
    act(() => {
      GameCycleEvents.emit();
    });
    expect(diagSpy).toHaveBeenCalledTimes(1);

    // 3. Open BuybackSharesModal updates live affordability when Player.money rises while modal is open
    corp.public = true;
    corp.sharePrice = 100;
    corp.issuedShares = 1000;
    Player.money = 0;
    const overviewTab = findTabByText(host, "PerfCorp");
    if (!overviewTab) {
      throw new Error("Expected Overview tab");
    }
    act(() => {
      overviewTab.click();
    });
    const buybackBtn = findButtonByText(host, "Buyback shares");
    if (!buybackBtn) {
      throw new Error("Expected Buyback shares button");
    }
    act(() => {
      buybackBtn.click();
    });
    const shareInput = document.body.querySelector<HTMLInputElement>("input[placeholder='Shares to buyback']");
    if (!shareInput) {
      throw new Error("Expected Shares to buyback input");
    }
    act(() => {
      const descriptor = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value");
      descriptor?.set?.call(shareInput, "10");
      shareInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const findBuySharesButton = (): HTMLButtonElement | undefined =>
      Array.from(document.body.querySelectorAll<HTMLButtonElement>("button")).find((b) =>
        b.textContent?.includes("Buy shares"),
      );
    expect(findBuySharesButton()?.disabled).toBe(true);

    Player.money = 1e9;
    act(() => {
      GameCycleEvents.emit();
    });
    expect(findBuySharesButton()?.disabled).toBe(false);
  });
});
