import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { AugmentationName, CityName, FactionName, FactionWorkType, LocationName, UniversityClassType } from "@enums";
import { Player } from "@player";
import { CONSTANTS } from "../../src/Constants";
import { joinFaction } from "../../src/Faction/FactionHelpers";
import { Factions } from "../../src/Faction/Factions";
import { Sleeve } from "../../src/PersonObjects/Sleeve/Sleeve";
import {
  computeSleeveGuidance,
  isSleeveGuideDismissed,
  resetSleeveGuideDismissal,
  shouldAutoCollapseSleeveGuide,
} from "../../src/PersonObjects/Sleeve/sleeveGuidance";
import { SleeveElem } from "../../src/PersonObjects/Sleeve/ui/SleeveElem";
import { SleeveRoot } from "../../src/PersonObjects/Sleeve/ui/SleeveRoot";
import { StatsElement } from "../../src/PersonObjects/Sleeve/ui/StatsElement";
import { TaskSelector } from "../../src/PersonObjects/Sleeve/ui/TaskSelector";
import { TravelModal } from "../../src/PersonObjects/Sleeve/ui/TravelModal";
import { SleeveWorkType } from "../../src/PersonObjects/Sleeve/Work/Work";
import { Settings } from "../../src/Settings/Settings";
import { TTheme } from "../../src/Themes/ui/Theme";
import { formatMoney } from "../../src/ui/formatNumber";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function withTheme(node: React.ReactElement): React.ReactElement {
  return React.createElement(TTheme, null, node);
}

function findButtonByText(root: ParentNode, text: string): HTMLButtonElement | undefined {
  return Array.from(root.querySelectorAll<HTMLButtonElement>("button")).find((btn) => btn.textContent?.trim() === text);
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

function normalizeCssColor(color: string): string {
  const probe = document.createElement("span");
  probe.style.color = color;
  return probe.style.color;
}

describe("Wave U13-B — Sleeves First-Time Shock/Sync Guide, Quick Actions, TaskSelector Render-Phase Fix & Overview Clearance", () => {
  let host: HTMLDivElement;
  let origDisableAscii: boolean;
  let origDisableSleeveExp: boolean;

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
    origDisableAscii = Settings.DisableASCIIArt;
    origDisableSleeveExp = Boolean(Player.bitNodeOptions.disableSleeveExpAndAugmentation);
    resetSleeveGuideDismissal();
    Player.bitNodeOptions.disableSleeveExpAndAugmentation = false;
    Player.bladeburner = null;
    Player.sleeves = [];
    Player.money = 1e9;
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    Settings.DisableASCIIArt = origDisableAscii;
    Player.bitNodeOptions.disableSleeveExpAndAugmentation = origDisableSleeveExp;
    Player.sleeves = [];
    resetSleeveGuideDismissal();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test("U13B-1: sleeveGuidance flags idle-shocked, active-shocked, idle-ready, unsynced, respects disableSleeveExpAndAugmentation, stays NaN/Infinity-safe, auto-collapses, and contains zero spoilers", () => {
    // 1. Empty fleet
    const empty = computeSleeveGuidance([], { disableSleeveExpAndAugmentation: false });
    expect(empty.totalSleeves).toBe(0);
    expect(empty.alerts).toHaveLength(0);
    expect(empty.autoCollapsed).toBe(false);

    // 2. Mixed fleet: idle+shocked, active+shocked, idle+0-shock+unsynced
    const sIdleShocked = new Sleeve();
    sIdleShocked.shock = 80;
    sIdleShocked.sync = 20;
    sIdleShocked.stopWork();

    const sActiveShocked = new Sleeve();
    sActiveShocked.shock = 40;
    sActiveShocked.sync = 50;
    sActiveShocked.shockRecovery();

    const sIdleReady = new Sleeve();
    sIdleReady.shock = 0;
    sIdleReady.sync = 30;
    sIdleReady.stopWork();

    const findSpy = jest.spyOn(sIdleReady, "findPurchasableAugs");
    const mixed = computeSleeveGuidance([sIdleShocked, sActiveShocked, sIdleReady], {
      disableSleeveExpAndAugmentation: false,
    });
    expect(findSpy).not.toHaveBeenCalled();
    expect(mixed.idleCount).toBe(2);
    expect(mixed.shockedCount).toBe(2);
    expect(mixed.idleShockedCount).toBe(1);
    expect(mixed.augReadyCount).toBe(1);
    expect(mixed.autoCollapsed).toBe(false);

    const idleShockedAlert = mixed.alerts.find((a) => a.id === "idle-shocked");
    expect(idleShockedAlert?.critical).toBe(true);
    expect(idleShockedAlert?.message).toContain("do NOT passively recover Shock");

    const activeShockedAlert = mixed.alerts.find((a) => a.id === "shocked-active");
    expect(activeShockedAlert?.message).toContain("EXP & Reputation gain (not Money)");
    expect(activeShockedAlert?.message).toContain("blocks Sleeve Augmentations until 0");

    const idleReadyAlert = mixed.alerts.find((a) => a.id === "idle-ready");
    expect(idleReadyAlert?.critical).toBe(true);
    expect(idleReadyAlert?.message).toContain("Synchronize");

    // 3. Zero-shock active sleeve with sync < 100 -> unsynced alert
    const sUnsynced = new Sleeve();
    sUnsynced.shock = 0;
    sUnsynced.sync = 45;
    sUnsynced.synchronize();
    const unsynced = computeSleeveGuidance([sUnsynced], { disableSleeveExpAndAugmentation: false });
    expect(unsynced.alerts.some((a) => a.id === "unsynced")).toBe(true);
    expect(unsynced.autoCollapsed).toBe(false);

    // 4. disableSleeveExpAndAugmentation adjusts copy & suppresses EXP-only unsynced alert
    const disabledExp = computeSleeveGuidance([sActiveShocked], { disableSleeveExpAndAugmentation: true });
    expect(disabledExp.augReadyCount).toBe(0);
    expect(disabledExp.alerts.find((a) => a.id === "shocked-active")?.message).not.toContain("Sleeve Augmentations");
    expect(disabledExp.coreLoopSteps[3]?.detail).toContain("disabled");

    const disabledUnsynced = computeSleeveGuidance([sUnsynced], { disableSleeveExpAndAugmentation: true });
    expect(disabledUnsynced.alerts.some((a) => a.id === "unsynced")).toBe(false);

    // 5. NaN / Infinity resilience
    const sCorrupt = new Sleeve();
    sCorrupt.shock = Number.NaN;
    sCorrupt.sync = Number.POSITIVE_INFINITY;
    sCorrupt.stopWork();
    const corruptSummary = computeSleeveGuidance([sCorrupt], { disableSleeveExpAndAugmentation: false });
    expect(corruptSummary.autoCollapsed).toBe(false);
    expect(JSON.stringify(corruptSummary)).not.toContain("NaN");

    // 6. Auto-collapse when all sleeves have shock <= 0 and sync >= 100
    const sMaxed = new Sleeve();
    sMaxed.shock = 0;
    sMaxed.sync = 100;
    expect(shouldAutoCollapseSleeveGuide([sMaxed])).toBe(true);

    // 7. Strict anti-spoiler check across all alerts & core loop steps
    const allCopy = [
      ...mixed.alerts.map((a) => a.message),
      ...unsynced.alerts.map((a) => a.message),
      ...mixed.coreLoopSteps.map((s) => `${s.title} ${s.detail}`),
    ].join("\n");
    for (const forbidden of [
      "Intelligence",
      "Bladeburner",
      "The Covenant",
      "Covenant",
      "Stanek",
      "ZOE",
      "BitNode",
      "SF10",
      "Source-File",
    ]) {
      expect(allCopy).not.toContain(forbidden);
    }
    expect(allCopy).not.toMatch(/Shock\s+(cuts|reduces)\s+Money/i);
  });

  test("U13B-2: SleeveRoot clears Overview by 200px, shows spoiler-free Quick-Start & Fleet Alerts with Hide/Show preserving critical alerts, and handles 0 sleeves", () => {
    // 1. Empty fleet renders gracefully
    Player.sleeves = [];
    act(() => {
      ReactDOM.render(withTheme(<SleeveRoot />), host);
    });
    expect(hasResponsivePaddingRight(host.firstElementChild, "200px")).toBe(true);
    expect(host.textContent).toContain("Sleeves Quick-Start & Fleet Alerts");
    expect(host.textContent).toContain("No Sleeves owned yet.");

    // 2. Populated fleet with critical Idle+Shock alert & Hide/Show Guide
    const sleeve0 = new Sleeve();
    sleeve0.shock = 90;
    sleeve0.sync = 10;
    sleeve0.stopWork();
    Player.sleeves = [sleeve0];

    act(() => {
      ReactDOM.render(withTheme(<SleeveRoot />), host);
    });
    const fullText = host.textContent ?? "";
    expect(fullText).toContain("1. Clear Shock First");
    expect(fullText).toContain("do NOT passively recover Shock");
    for (const forbidden of [
      "Intelligence",
      "Bladeburner",
      "The Covenant",
      "Stanek",
      "ZOE",
      "BitNode",
      "Source-File",
    ]) {
      expect(fullText).not.toContain(forbidden);
    }

    // Hide Guide collapses 4-step loop while preserving critical Idle+Shock alert
    const hideBtn = findButtonByText(host, "Hide Guide");
    expect(hideBtn).toBeDefined();
    act(() => {
      hideBtn?.click();
    });
    expect(isSleeveGuideDismissed()).toBe(true);
    expect(host.textContent).not.toContain("1. Clear Shock First");
    expect(host.textContent).toContain("do NOT passively recover Shock");

    // Show Guide restores 4-step loop
    act(() => {
      findButtonByText(host, "Show Guide")?.click();
    });
    expect(host.textContent).toContain("1. Clear Shock First");
  });

  test("U13B-3: StatsElement color-codes Shock/Sync with engine-accurate tooltips & Intelligence guard; SleeveElem offers 1-click Shock Recovery / Synchronize, Travel deficit tooltip, and Manage Augmentations count without scanning findPurchasableAugs", () => {
    jest.useFakeTimers();

    // 1. StatsElement color states, tooltips, and Intelligence guard
    const sleeve = new Sleeve();
    sleeve.shock = 80;
    sleeve.sync = 20;
    sleeve.skills.intelligence = 0;

    act(() => {
      ReactDOM.render(withTheme(<StatsElement sleeve={sleeve} />), host);
    });
    expect(host.textContent).not.toContain("Intelligence");

    const getRowLabelSpan = (label: string): HTMLElement => {
      const el = Array.from(host.querySelectorAll<HTMLElement>("span")).find((s) => s.textContent?.trim() === label);
      if (!el) throw new Error(`Expected label span '${label}'`);
      return el;
    };

    const shockP80 = getRowLabelSpan("Shock").closest("p");
    const syncP20 = getRowLabelSpan("Sync").closest("p");
    expect(shockP80?.style.color).toBe(normalizeCssColor(Settings.theme.error));
    expect(syncP20?.style.color).toBe(normalizeCssColor(Settings.theme.warning));

    // Hover Shock, Sync, and Memory tooltips
    act(() => {
      getRowLabelSpan("Shock").dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      jest.advanceTimersByTime(500);
    });
    expect(document.body.textContent).toContain("Money gain is not reduced");
    expect(document.body.textContent).toContain("Idle sleeves do NOT passively recover Shock");

    act(() => {
      getRowLabelSpan("Shock").dispatchEvent(new MouseEvent("mouseout", { bubbles: true }));
      getRowLabelSpan("Memory").dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      jest.advanceTimersByTime(500);
    });
    expect(document.body.textContent).toContain("Minimum starting Sync when Sleeves reset.");

    // Mid Shock (>0 <=50) -> warning; Zero Shock -> success; Sync 100 -> success; Intelligence > 0 shown
    sleeve.shock = 25;
    sleeve.sync = 75;
    act(() => {
      ReactDOM.render(withTheme(<StatsElement sleeve={sleeve} />), host);
    });
    expect(getRowLabelSpan("Shock").closest("p")?.style.color).toBe(normalizeCssColor(Settings.theme.warning));
    expect(getRowLabelSpan("Sync").closest("p")?.style.color).toBe(normalizeCssColor(Settings.theme.primary));

    sleeve.shock = 0;
    sleeve.sync = 100;
    sleeve.skills.intelligence = 5;
    act(() => {
      ReactDOM.render(withTheme(<StatsElement sleeve={sleeve} />), host);
    });
    expect(getRowLabelSpan("Shock").closest("p")?.style.color).toBe(normalizeCssColor(Settings.theme.success));
    expect(getRowLabelSpan("Sync").closest("p")?.style.color).toBe(normalizeCssColor(Settings.theme.success));
    expect(host.textContent).toContain("Intelligence");

    // 2. SleeveElem quick Shock Recovery, quick Synchronize, Travel deficit tooltip, Augs Ready + installed count
    const elemSleeve = new Sleeve();
    elemSleeve.shock = 60;
    elemSleeve.sync = 40;
    elemSleeve.stopWork();
    Player.sleeves = [elemSleeve];
    Player.money = 50_000;
    const findSpy = jest.spyOn(elemSleeve, "findPurchasableAugs");
    const rerenderSpy = jest.fn();

    act(() => {
      ReactDOM.unmountComponentAtNode(host);
      ReactDOM.render(withTheme(<SleeveElem index={0} sleeve={elemSleeve} rerender={rerenderSpy} />), host);
    });

    expect(findSpy).not.toHaveBeenCalled();
    expect(host.textContent).toContain("Sleeve #1");
    expect(host.textContent).toContain("Idle");

    // Disabled Travel button wrapped in <span> inside Tooltip with exact deficit
    const travelBtn = findButtonByText(host, "Travel");
    expect(travelBtn).toBeDefined();
    expect(travelBtn?.disabled).toBe(true);
    expect(travelBtn?.parentElement?.tagName).toBe("SPAN");
    act(() => {
      travelBtn?.parentElement?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      jest.advanceTimersByTime(500);
    });
    expect(document.body.textContent).toContain(
      `Need ${formatMoney(CONSTANTS.TravelCost - 50_000)} more (${formatMoney(CONSTANTS.TravelCost)} required)`,
    );

    // NaN Player.money never renders $NaN in Travel tooltip
    Player.money = Number.NaN;
    act(() => {
      ReactDOM.render(withTheme(<SleeveElem index={0} sleeve={elemSleeve} rerender={rerenderSpy} />), host);
    });
    expect(document.body.textContent).not.toContain("$NaN");
    Player.money = 1e9;

    // 1-click Shock Recovery switches work cleanly
    const recoveryBtn = findButtonByText(host, "Shock Recovery");
    expect(recoveryBtn).toBeDefined();
    act(() => {
      recoveryBtn?.click();
    });
    expect(elemSleeve.currentWork?.type).toBe(SleeveWorkType.RECOVERY);
    expect(rerenderSpy).toHaveBeenCalledTimes(1);

    // 0 Shock + Sync < 100 + installed augs -> shows Augs Ready, Manage Augmentations (2 installed), & 1-click Synchronize
    elemSleeve.shock = 0;
    elemSleeve.sync = 40;
    elemSleeve.stopWork();
    elemSleeve.augmentations = [
      { name: AugmentationName.BitWire, level: 1 },
      { name: AugmentationName.CranialSignalProcessorsG1, level: 1 },
    ];
    act(() => {
      ReactDOM.render(withTheme(<SleeveElem index={0} sleeve={elemSleeve} rerender={rerenderSpy} />), host);
    });
    expect(findSpy).not.toHaveBeenCalled();
    expect(host.textContent).toContain("Augs Ready");
    expect(findButtonByText(host, "Manage Augmentations (2 installed)")).toBeDefined();

    const syncBtn = findButtonByText(host, "Synchronize");
    expect(syncBtn).toBeDefined();
    act(() => {
      syncBtn?.click();
    });
    expect(elemSleeve.currentWork?.type).toBe(SleeveWorkType.SYNCHRO);
    expect(rerenderSpy).toHaveBeenCalledTimes(2);
  });

  test("U13B-4: TaskSelector handles shrinking options (travel to Ishima, taken last faction, faction switch) with zero render-phase setState errors or out-of-range Select warnings", () => {
    const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const consoleWarnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});

    const s0 = new Sleeve();
    s0.city = CityName.Sector12;
    s0.shock = 0;
    s0.sync = 100;
    s0.stopWork();

    const s1 = new Sleeve();
    s1.city = CityName.Sector12;
    s1.shock = 0;
    s1.sync = 100;
    s1.stopWork();
    Player.sleeves = [s0, s1];

    // Harness managing controlled abc state just like SleeveElem
    let latestABC: [string, string, string] = ["Idle", "------", "------"];
    function Harness({
      sleeve,
      initialABC,
    }: {
      sleeve: Sleeve;
      initialABC: [string, string, string];
    }): React.ReactElement {
      const [abc, setABC] = React.useState<[string, string, string]>(initialABC);
      latestABC = abc;
      return <TaskSelector sleeve={sleeve} abc={abc} setABC={setABC} />;
    }

    // 1. Travel to Ishima while "Take University Course" is selected -> smoothly falls back to Idle via useEffect
    act(() => {
      ReactDOM.render(
        withTheme(
          <Harness
            sleeve={s0}
            initialABC={[
              "Take University Course",
              UniversityClassType.computerScience,
              LocationName.Sector12RothmanUniversity,
            ]}
          />,
        ),
        host,
      );
    });
    expect(latestABC[0]).toBe("Take University Course");

    s0.city = CityName.Ishima;
    act(() => {
      ReactDOM.render(
        withTheme(
          <Harness
            sleeve={s0}
            initialABC={[
              "Take University Course",
              UniversityClassType.computerScience,
              LocationName.Sector12RothmanUniversity,
            ]}
          />,
        ),
        host,
      );
    });
    expect(latestABC).toEqual(["Idle", "------", "------"]);

    // 2. Last faction taken by another sleeve -> falls back to Idle cleanly
    joinFaction(Factions[FactionName.CyberSec]);
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
      ReactDOM.render(
        withTheme(<Harness sleeve={s0} initialABC={["Work for Faction", FactionName.CyberSec, "Hacking Contracts"]} />),
        host,
      );
    });
    expect(latestABC).toEqual(["Work for Faction", FactionName.CyberSec, "Hacking Contracts"]);

    s1.workForFaction(FactionName.CyberSec, FactionWorkType.hacking);
    act(() => {
      ReactDOM.render(
        withTheme(<Harness sleeve={s0} initialABC={["Work for Faction", FactionName.CyberSec, "Hacking Contracts"]} />),
        host,
      );
    });
    expect(latestABC).toEqual(["Idle", "------", "------"]);

    // 3. First faction taken while another faction (Slum Snakes, Field/Security only) remains -> revalidates BOTH s1 & s2 atomically
    s1.stopWork();
    joinFaction(Factions[FactionName.SlumSnakes]);
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
      ReactDOM.render(
        withTheme(<Harness sleeve={s0} initialABC={["Work for Faction", FactionName.CyberSec, "Hacking Contracts"]} />),
        host,
      );
    });
    s1.workForFaction(FactionName.CyberSec, FactionWorkType.hacking);
    act(() => {
      ReactDOM.render(
        withTheme(<Harness sleeve={s0} initialABC={["Work for Faction", FactionName.CyberSec, "Hacking Contracts"]} />),
        host,
      );
    });
    expect(latestABC[0]).toBe("Work for Faction");
    expect(latestABC[1]).toBe(FactionName.SlumSnakes);
    expect(["Field Work", "Security Work"]).toContain(latestABC[2]);

    const badLogs = [...consoleErrorSpy.mock.calls, ...consoleWarnSpy.mock.calls].filter((call) => {
      const msg = String(call[0]);
      return (
        msg.includes("Cannot update a component") ||
        msg.includes("Too many re-renders") ||
        msg.includes("out-of-range value")
      );
    });
    expect(badLogs).toHaveLength(0);
  });

  test("U13B-5: TravelModal displays Gym/University city note and disables current city as '(Current)' in DisableASCIIArt mode", () => {
    Settings.DisableASCIIArt = true;
    const sleeve = new Sleeve();
    sleeve.city = CityName.Sector12;
    Player.money = 1e9;
    const onCloseSpy = jest.fn();
    const rerenderSpy = jest.fn();

    act(() => {
      ReactDOM.render(
        withTheme(<TravelModal open={true} onClose={onCloseSpy} sleeve={sleeve} rerender={rerenderSpy} />),
        host,
      );
    });

    const modalText = document.body.textContent ?? "";
    expect(modalText).toContain("Gyms & Universities are located in Sector-12, Aevum, and Volhaven.");

    const currentCityBtn = findButtonByText(document.body, `${CityName.Sector12} (Current)`);
    expect(currentCityBtn).toBeDefined();
    expect(currentCityBtn?.disabled).toBe(true);
    expect(currentCityBtn?.parentElement?.tagName).toBe("SPAN");

    const volhavenBtn = findButtonByText(document.body, CityName.Volhaven);
    expect(volhavenBtn).toBeDefined();
    expect(volhavenBtn?.disabled).toBe(false);

    act(() => {
      volhavenBtn?.click();
    });
    expect(sleeve.city).toBe(CityName.Volhaven);
    expect(rerenderSpy).toHaveBeenCalledTimes(1);
    expect(onCloseSpy).toHaveBeenCalledTimes(1);
  });
});
