import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { FactionName, GangTaskNameEnum } from "@enums";
import { Player } from "@player";
import { AllGangs, resetGangs } from "../../src/Gang/AllGangs";
import {
  computeGangGuidance,
  getMemberAnyStatMaxAscensionGain,
  getMemberMaxAscensionGain,
  getTerritoryReadiness,
  isGangGuideDismissed,
  resetGangGuideDismissal,
  shouldAutoCollapseGangGuide,
} from "../../src/Gang/gangGuidance";
import { GangMemberUpgrades } from "../../src/Gang/GangMemberUpgrades";
import { AscensionModal } from "../../src/Gang/ui/AscensionModal";
import { Context } from "../../src/Gang/ui/Context";
import { EquipmentsSubpage } from "../../src/Gang/ui/EquipmentsSubpage";
import { GangMemberCardContent } from "../../src/Gang/ui/GangMemberCardContent";
import { GangRoot } from "../../src/Gang/ui/GangRoot";
import { GangStats } from "../../src/Gang/ui/GangStats";
import { RecruitModal } from "../../src/Gang/ui/RecruitModal";
import { TaskSelector } from "../../src/Gang/ui/TaskSelector";
import { TerritorySubpage } from "../../src/Gang/ui/TerritorySubpage";
import { TTheme } from "../../src/Themes/ui/Theme";
import { formatMoney, formatMultiplier, formatRespect } from "../../src/ui/formatNumber";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function withTheme(node: React.ReactElement): React.ReactElement {
  return React.createElement(TTheme, null, node);
}

function setNativeInputValue(input: HTMLInputElement, value: string): void {
  const descriptor = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value");
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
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

describe("Wave U13-A — Gang First-Time Loop Guide, Safety Alerts, Real Render/Timer/Input Bug Fixes & Overview Clearance", () => {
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
    resetGangGuideDismissal();
    Player.sourceFiles.set(2, 3);
    Player.gang = null;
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
    resetGangGuideDismissal();
    Player.gang = null;
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test("U13A-1: gangGuidance avoids false Wanted alerts at wanted=1, recommends Ethical Hacking vs Vigilante Justice when wanted>1, detects recruits/unassigned/ascension/risky clashes, handles NaN/Infinity, and auto-collapses", () => {
    // 1. Fresh Combat Gang (respect=1, wanted=1 -> -50% penalty): MUST NOT emit Wanted alert!
    Player.startGang(FactionName.SlumSnakes, false);
    const combatGang = Player.gang;
    if (!combatGang) throw new Error("Expected combat gang");

    const freshSummary = computeGangGuidance(combatGang, AllGangs);
    expect(freshSummary.highWanted).toBe(false);
    expect(freshSummary.alerts.some((a) => a.id === "high-wanted")).toBe(false);
    expect(freshSummary.recruitsAvailable).toBe(3);
    expect(freshSummary.alerts.some((a) => a.id === "recruits-available")).toBe(true);
    expect(freshSummary.autoCollapsed).toBe(false);

    // 2. High wanted (wanted > 1) -> Combat Gang names Vigilante Justice; unassigned & trivial vs strong Ascension
    combatGang.respect = 100;
    combatGang.wanted = 50; // penalty = 33.3%
    combatGang.recruitMember("alpha");
    combatGang.recruitMember("beta");
    combatGang.recruitMember("gamma");
    const mAlpha = combatGang.members[0];
    const mBeta = combatGang.members[1];
    mAlpha.task = GangTaskNameEnum.TrainCombat;
    mBeta.task = GangTaskNameEnum.Unassigned;
    combatGang.members[2].task = GangTaskNameEnum.TrainCombat;

    // Trivial XP -> < 1.5x gain (should NOT trigger strong ascension alert)
    mAlpha.str_exp = 50;
    expect(getMemberMaxAscensionGain(mAlpha, false)).toBeLessThan(1.5);

    // Large XP -> >= 1.5x gain (triggers strong ascension alert)
    mBeta.str_exp = 100_000;
    expect(getMemberMaxAscensionGain(mBeta, false)).toBeGreaterThanOrEqual(1.5);

    // Risky Territory Warfare ON with power < 2
    combatGang.territoryWarfareEngaged = true;
    const combatAlerts = computeGangGuidance(combatGang, AllGangs);
    expect(combatAlerts.highWanted).toBe(true);
    expect(combatAlerts.territory.isRisky).toBe(true);
    expect(combatAlerts.unassignedCount).toBe(1);
    expect(combatAlerts.strongAscensionCount).toBe(1);
    expect(combatAlerts.alerts.length).toBeLessThanOrEqual(4);
    expect(combatAlerts.alerts[0]?.id).toBe("territory-risky");
    const wantedAlertCombat = combatAlerts.alerts.find((a) => a.id === "high-wanted");
    expect(wantedAlertCombat?.message).toContain(GangTaskNameEnum.VigilanteJustice);

    // 3. Hacking Gang high wanted -> names Ethical Hacking
    Player.startGang(FactionName.NiteSec, true);
    const hackGang = Player.gang;
    if (!hackGang) throw new Error("Expected hacking gang");
    hackGang.respect = 100;
    hackGang.wanted = 40;
    const hackAlerts = computeGangGuidance(hackGang, AllGangs);
    expect(hackAlerts.highWanted).toBe(true);
    expect(hackAlerts.alerts.find((a) => a.id === "high-wanted")?.message).toContain(GangTaskNameEnum.EthicalHacking);

    // 4. NaN / Infinity resilience & auto-collapse at 6+ members or >=50% territory
    hackGang.wanted = Number.NaN;
    hackGang.wantedGainRate = Number.POSITIVE_INFINITY;
    expect(() => computeGangGuidance(hackGang, AllGangs)).not.toThrow();

    hackGang.respect = 1e6;
    for (let i = 0; i < 6; i++) {
      hackGang.recruitMember(`h-${i}`);
    }
    expect(shouldAutoCollapseGangGuide(hackGang)).toBe(true);

    // Territory >= 50% also triggers auto-collapse with < 6 members
    Player.startGang(FactionName.SlumSnakes, false);
    const domGang = Player.gang;
    if (!domGang) throw new Error("Expected dom gang");
    AllGangs[FactionName.SlumSnakes].territory = 0.55;
    expect(shouldAutoCollapseGangGuide(domGang)).toBe(true);

    // 5. getTerritoryReadiness: activeRivals === 0 is NOT risky even with low power & clashes ON;
    //    negative/NaN rival power matches AllGangs.getClashWinChance (0.5); core loop copy notes 0% clash chance
    domGang.territoryWarfareEngaged = true;
    AllGangs[FactionName.SlumSnakes].power = 1;
    const noRivals = getTerritoryReadiness(domGang, {
      [FactionName.SlumSnakes]: { power: 1, territory: 1 },
      [FactionName.Tetrads]: { power: 100, territory: 0 },
    });
    expect(noRivals.activeRivals).toBe(0);
    expect(noRivals.isRisky).toBe(false);

    AllGangs[FactionName.SlumSnakes].power = 25;
    const corruptRivals = getTerritoryReadiness(domGang, {
      [FactionName.SlumSnakes]: { power: 25, territory: 0.5 },
      [FactionName.Tetrads]: { power: -50, territory: 0.25 },
      [FactionName.NiteSec]: { power: Number.NaN, territory: 0.25 },
    });
    expect(corruptRivals.activeRivals).toBe(2);
    expect(corruptRivals.minWinChance).toBe(0.5);
    expect(corruptRivals.maxWinChance).toBe(0.5);
    expect(corruptRivals.isRisky).toBe(false);
    expect(freshSummary.coreLoopSteps[3]?.detail).toContain("while Clash Chance is 0% (Clashes OFF)");
  });

  test("U13A-2: GangRoot clears Overview by 200px, shows spoiler-free Quick-Start & Live Alerts with Hide/Show & tab CTA, and GangStats keeps wanted=1 neutral vs wanted>1 warning", () => {
    jest.useFakeTimers();
    Player.startGang(FactionName.SlumSnakes, false);
    const gang = Player.gang;
    if (!gang) throw new Error("Expected gang");
    gang.territoryWarfareEngaged = true; // triggers critical Territory alert with Open Territory CTA

    act(() => {
      ReactDOM.render(withTheme(<GangRoot />), host);
    });
    expect(hasResponsivePaddingRight(host.firstElementChild, "200px")).toBe(true);
    const rootText = host.textContent ?? "";
    expect(rootText).toContain("Gang Quick-Start & Live Alerts");
    expect(rootText).toContain("1. Recruit & Assign Tasks");
    expect(rootText).toContain("Territory Clashes are ON");
    // Anti-spoiler check
    expect(rootText).not.toContain("BitNode");
    expect(rootText).not.toContain("Source-File");
    expect(rootText).not.toContain("Karma");
    expect(rootText).not.toContain("Sleeve");
    expect(rootText).not.toContain("Bladeburner");
    expect(rootText).not.toContain("Corporation");

    // Hide Guide collapses 4-step loop while preserving critical alert
    const hideBtn = findButtonByText(host, "Hide Guide");
    expect(hideBtn).toBeDefined();
    act(() => {
      hideBtn?.click();
    });
    expect(isGangGuideDismissed()).toBe(true);
    expect(host.textContent).not.toContain("1. Recruit & Assign Tasks");
    expect(host.textContent).toContain("Territory Clashes are ON");

    // Clicking "Open Territory" CTA switches to Territory tab
    const openTerritoryBtn = findButtonByText(host, "Open Territory");
    expect(openTerritoryBtn).toBeDefined();
    act(() => {
      openTerritoryBtn?.click();
    });
    expect(host.textContent).toContain("Engage in Territory Clashes");

    // Show Guide restores 4-step loop
    act(() => {
      findButtonByText(host, "Show Guide")?.click();
    });
    expect(host.textContent).toContain("1. Recruit & Assign Tasks");

    // GangStats: wanted=1 tooltip mentions Vigilante Justice cleanly; wanted>1 with high penalty updates color
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
      ReactDOM.render(
        withTheme(
          <Context.Gang.Provider value={gang}>
            <GangStats />
          </Context.Gang.Provider>,
        ),
        host,
      );
    });
    const penaltyElFresh = Array.from(host.querySelectorAll("p")).find((p) =>
      p.textContent?.includes("Wanted Level Penalty:"),
    );
    expect(penaltyElFresh).toBeDefined();
    const freshClassName = penaltyElFresh?.className ?? "";

    act(() => {
      penaltyElFresh?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      jest.advanceTimersByTime(500);
    });
    expect(document.body.textContent).toContain(GangTaskNameEnum.VigilanteJustice);

    // Raise wanted > 1 -> warning/error color style class changes compared to wanted === 1
    gang.respect = 100;
    gang.wanted = 100;
    act(() => {
      ReactDOM.render(
        withTheme(
          <Context.Gang.Provider value={gang}>
            <GangStats />
          </Context.Gang.Provider>,
        ),
        host,
      );
    });
    const penaltyElHigh = Array.from(host.querySelectorAll("p")).find((p) =>
      p.textContent?.includes("Wanted Level Penalty:"),
    );
    expect(penaltyElHigh?.className).not.toBe(freshClassName);
  });

  test("U13A-3: GangMemberCardContent previews Ascend multiplier gain and mounts AscensionModal lazily (0 idle timers), and AscensionModal shows post-ascend Respect/Wanted preview & large-loss warning", () => {
    Player.startGang(FactionName.SlumSnakes, false);
    const gang = Player.gang;
    if (!gang) throw new Error("Expected gang");
    gang.recruitMember("ace");
    const member = gang.members[0];
    member.str_exp = 100_000;
    member.earnedRespect = 400;
    gang.respect = 1000;
    gang.wanted = 50;

    const expectedGain = getMemberMaxAscensionGain(member, false);
    expect(expectedGain).toBeGreaterThanOrEqual(1.5);

    const setIntervalSpy = jest.spyOn(globalThis, "setInterval");
    const clearIntervalSpy = jest.spyOn(globalThis, "clearInterval");

    // Closed card MUST NOT create AscensionModal's 1000ms interval timer
    act(() => {
      ReactDOM.render(
        withTheme(
          <Context.Gang.Provider value={gang}>
            <GangMemberCardContent member={member} />
          </Context.Gang.Provider>,
        ),
        host,
      );
    });
    const expectedBtnLabel = `Ascend (up to ×${formatMultiplier(expectedGain)})`;
    const ascendBtn = findButtonByText(host, expectedBtnLabel);
    expect(ascendBtn).toBeDefined();
    expect(setIntervalSpy).not.toHaveBeenCalled();

    // Opening AscensionModal shows post-ascend Respect (600), post-ascend Wanted Penalty, >=25% Respect warning & Aug persistence note
    act(() => {
      ascendBtn?.click();
    });
    expect(setIntervalSpy.mock.calls.filter((c) => c[1] === 1000)).toHaveLength(1);
    const modalText = document.body.textContent ?? "";
    expect(modalText).toContain("Gang Augmentations persist");
    expect(modalText).toContain(`post-ascend Respect: ${formatRespect(600)}`);
    expect(modalText).toContain("post-ascend Wanted Penalty: -7.69%");
    expect(modalText).toContain("Warning: Ascending this member removes a large share of your Gang's Respect");

    // Closing unmounts AscensionModal cleanly and clears its interval timer
    const cancelBtn = findButtonByText(document.body, "Cancel");
    expect(cancelBtn).toBeDefined();
    act(() => {
      cancelBtn?.click();
    });
    expect(clearIntervalSpy.mock.calls.length).toBeGreaterThanOrEqual(1);
    expect(document.body.textContent).not.toContain("Gang Augmentations persist");

    // Direct AscensionModal render with small earnedRespect (<25%) omits large-loss warning
    member.earnedRespect = 100;
    act(() => {
      ReactDOM.render(
        withTheme(
          <Context.Gang.Provider value={gang}>
            <AscensionModal open={true} onClose={() => {}} member={member} onAscend={() => {}} />
          </Context.Gang.Provider>,
        ),
        host,
      );
    });
    expect(document.body.textContent).not.toContain("removes a large share of your Gang's Respect");

    // Round-2 BLOCKING #1a: wanted === 1 with respect=1000 & earnedRespect=999 MUST show -50.00% post-ascend penalty & warning
    gang.wanted = 1;
    gang.respect = 1000;
    member.earnedRespect = 999;
    act(() => {
      ReactDOM.render(
        withTheme(
          <Context.Gang.Provider value={gang}>
            <AscensionModal open={true} onClose={() => {}} member={member} onAscend={() => {}} />
          </Context.Gang.Provider>,
        ),
        host,
      );
    });
    expect(document.body.textContent).toContain("post-ascend Wanted Penalty: -50.00%");
    expect(document.body.textContent).toContain("removes a large share of your Gang's Respect");

    // Round-2 BLOCKING #1b: respect === 1 with earnedRespect=0.5 (floor clamped -> 0 actual loss) emits NO false warning or penalty delta
    gang.wanted = 1;
    gang.respect = 1;
    member.earnedRespect = 0.5;
    act(() => {
      ReactDOM.render(
        withTheme(
          <Context.Gang.Provider value={gang}>
            <AscensionModal open={true} onClose={() => {}} member={member} onAscend={() => {}} />
          </Context.Gang.Provider>,
        ),
        host,
      );
    });
    expect(document.body.textContent).not.toContain("post-ascend Wanted Penalty:");
    expect(document.body.textContent).not.toContain("removes a large share of your Gang's Respect");

    // Round-2 BLOCKING #2a: ~1.001 ascension gain omits "(up to ×1.00)" and renders plain "Ascend"
    gang.recruitMember("tiny");
    const tinyMember = gang.members[1];
    tinyMember.str_asc_points = 10_000;
    tinyMember.str_exp = 1020; // ratio = sqrt(10020/10000) ≈ 1.001
    expect(tinyMember.canAscend()).toBe(true);
    expect(getMemberAnyStatMaxAscensionGain(tinyMember)).toBeGreaterThan(1);
    expect(getMemberAnyStatMaxAscensionGain(tinyMember)).toBeLessThan(1.005);
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
      ReactDOM.render(
        withTheme(
          <Context.Gang.Provider value={gang}>
            <GangMemberCardContent member={tinyMember} />
          </Context.Gang.Provider>,
        ),
        host,
      );
    });
    expect(findButtonByText(host, "Ascend")).toBeDefined();
    expect(host.textContent).not.toContain("×1.00");

    // Round-2 BLOCKING #2b: Hacking gang member with def=2.80x & hack=1.02x shows "Ascend (up to ×2.80)" matching modal
    Player.startGang(FactionName.NiteSec, true);
    const hackGang = Player.gang;
    if (!hackGang) throw new Error("Expected hacking gang");
    hackGang.recruitMember("hybrid");
    const hybrid = hackGang.members[0];
    hybrid.hack_asc_points = 2000;
    hybrid.hack_exp = 1081; // hack gain ≈ 1.02x
    hybrid.def_asc_points = 2000;
    hybrid.def_exp = 14_680; // def gain = sqrt(15680/2000) = 2.80x
    expect(getMemberMaxAscensionGain(hybrid, true)).toBeLessThan(1.5);
    expect(getMemberAnyStatMaxAscensionGain(hybrid)).toBeCloseTo(2.8, 2);
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
      ReactDOM.render(
        withTheme(
          <Context.Gang.Provider value={hackGang}>
            <GangMemberCardContent member={hybrid} />
          </Context.Gang.Provider>,
        ),
        host,
      );
    });
    expect(findButtonByText(host, "Ascend (up to ×2.80)")).toBeDefined();
  });

  test("U13A-4: RecruitModal binds controlled value, trims whitespace, blocks duplicates & offers Use member-N + Cancel; TaskSelector updates cleanly with 0 render-phase setState warnings", () => {
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    Player.startGang(FactionName.SlumSnakes, false);
    const gang = Player.gang;
    if (!gang) throw new Error("Expected gang");
    gang.recruitMember("member-0");

    const onCloseSpy = jest.fn();
    const onRecruitSpy = jest.fn();

    act(() => {
      ReactDOM.render(
        withTheme(
          <Context.Gang.Provider value={gang}>
            <RecruitModal open={true} onClose={onCloseSpy} onRecruit={onRecruitSpy} />
          </Context.Gang.Provider>,
        ),
        host,
      );
    });

    const getInput = (): HTMLInputElement => {
      const el = document.body.querySelector<HTMLInputElement>("input[type='text']");
      if (!el) throw new Error("Expected RecruitModal input");
      return el;
    };
    const getRecruitBtn = (): HTMLButtonElement => {
      const btn = findButtonByText(document.body, "Recruit");
      if (!btn) throw new Error("Expected Recruit button");
      return btn;
    };

    // Empty name disables Recruit and suggests first unused member-1
    expect(getInput().value).toBe("");
    expect(getRecruitBtn().disabled).toBe(true);
    const suggestBtn = findButtonByText(document.body, "Use member-1");
    expect(suggestBtn).toBeDefined();

    // Whitespace-only disables Recruit
    act(() => {
      setNativeInputValue(getInput(), "   ");
    });
    expect(getRecruitBtn().disabled).toBe(true);

    // Duplicate name shows live error, disables Recruit, and blocks Enter
    act(() => {
      setNativeInputValue(getInput(), "  member-0  ");
    });
    expect(document.body.textContent).toContain("A gang member named 'member-0' already exists.");
    expect(getRecruitBtn().disabled).toBe(true);
    act(() => {
      getInput().dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", bubbles: true }));
    });
    expect(gang.members).toHaveLength(1);

    // Clicking "Use member-1" after clearing populates controlled input; recruiting trims & visibly clears value to ""
    act(() => {
      setNativeInputValue(getInput(), "");
    });
    act(() => {
      findButtonByText(document.body, "Use member-1")?.click();
    });
    expect(getInput().value).toBe("member-1");

    act(() => {
      setNativeInputValue(getInput(), "  nova  ");
    });
    expect(getRecruitBtn().disabled).toBe(false);
    act(() => {
      getRecruitBtn().click();
    });
    expect(gang.members.some((m) => m.name === "nova")).toBe(true);
    expect(getInput().value).toBe("");
    expect(onRecruitSpy).toHaveBeenCalledTimes(1);
    expect(onCloseSpy).toHaveBeenCalledTimes(1);

    // Cancel closes cleanly
    onCloseSpy.mockClear();
    act(() => {
      findButtonByText(document.body, "Cancel")?.click();
    });
    expect(onCloseSpy).toHaveBeenCalledTimes(1);

    // When recruitment slots are exhausted (3 free members filled at respect=1), hide "Use member-N"
    gang.recruitMember("third");
    act(() => {
      ReactDOM.render(
        withTheme(
          <Context.Gang.Provider value={gang}>
            <RecruitModal open={true} onClose={onCloseSpy} onRecruit={onRecruitSpy} />
          </Context.Gang.Provider>,
        ),
        host,
      );
    });
    expect(document.body.textContent).not.toContain("Use member-");

    // TaskSelector: external task change re-renders cleanly with ZERO render-phase setState warnings
    const member0 = gang.members[0];
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
      ReactDOM.render(
        withTheme(
          <Context.Gang.Provider value={gang}>
            <TaskSelector member={member0} onTaskChange={() => {}} />
          </Context.Gang.Provider>,
        ),
        host,
      );
    });
    member0.assignToTask(GangTaskNameEnum.MugPeople);
    act(() => {
      ReactDOM.render(
        withTheme(
          <Context.Gang.Provider value={gang}>
            <TaskSelector member={member0} onTaskChange={() => {}} />
          </Context.Gang.Provider>,
        ),
        host,
      );
    });
    expect(host.textContent).toContain(GangTaskNameEnum.MugPeople);
    const setStateErrors = consoleErrorSpy.mock.calls.filter(
      (call) =>
        String(call[0]).includes("Cannot update a component") || String(call[0]).includes("Too many re-renders"),
    );
    expect(setStateErrors).toHaveLength(0);
  });

  test("U13A-5: EquipmentsSubpage clarifies Aug persistence & shows unaffordable deficit tooltip, and TerritorySubpage shows active-rival odds, safe power-building note, and risky clashes warning", () => {
    jest.useFakeTimers();
    Player.startGang(FactionName.SlumSnakes, false);
    const gang = Player.gang;
    if (!gang) throw new Error("Expected gang");
    gang.recruitMember("tank");

    // 1. EquipmentsSubpage: Aug persistence note + unaffordable upgrade deficit tooltip
    const baseballBat = GangMemberUpgrades["Baseball Bat"];
    const batCost = gang.getUpgradeCost(baseballBat);
    Player.money = 100_000;

    act(() => {
      ReactDOM.render(
        withTheme(
          <Context.Gang.Provider value={gang}>
            <EquipmentsSubpage />
          </Context.Gang.Provider>,
        ),
        host,
      );
    });
    expect(host.textContent).toContain(
      "Non-Augmentation Equipment is lost on Ascension; Gang Augmentations persist across Ascension.",
    );
    const batBtn = Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find((b) =>
      b.textContent?.includes("Baseball Bat"),
    );
    expect(batBtn).toBeDefined();
    expect(batBtn?.disabled).toBe(true);
    expect(batBtn?.parentElement?.tagName).toBe("SPAN");
    act(() => {
      batBtn?.parentElement?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      jest.advanceTimersByTime(500);
    });
    expect(document.body.textContent).toContain(`Need ${formatMoney(batCost - 100_000)} more`);

    // 2. TerritorySubpage: active rivals + clash win chance range + safe 0%-death power note + risky clash warning
    AllGangs[FactionName.SlumSnakes].power = 10;
    AllGangs[FactionName.Tetrads].power = 30; // 25% win chance
    AllGangs[FactionName.NiteSec].power = 10; // 50% win chance
    AllGangs[FactionName.TheBlackHand].territory = 0; // eliminated rival -> 5 active rivals left
    gang.territoryWarfareEngaged = true;

    act(() => {
      ReactDOM.unmountComponentAtNode(host);
      ReactDOM.render(
        withTheme(
          <Context.Gang.Provider value={gang}>
            <TerritorySubpage />
          </Context.Gang.Provider>,
        ),
        host,
      );
    });
    const terrText = host.textContent ?? "";
    expect(terrText).toContain("Active rivals: 5");
    expect(terrText).toContain("Clash win chance: 25.0%");
    expect(terrText).toContain("Warning: Territory Clashes are ON");
    expect(terrText).toContain(
      "Assigning members to Territory Warfare with Clashes OFF (at 0% clash chance) builds Power at 0% death risk",
    );
    expect(terrText).toContain("-1% per tick");

    // Equal min/max clash win chance renders a single percentage (no "50.0% – 50.0%")
    resetGangs();
    AllGangs[FactionName.SlumSnakes].power = 10;
    for (const gangName of Object.keys(AllGangs)) {
      if (gangName !== FactionName.SlumSnakes) {
        AllGangs[gangName].power = 10;
      }
    }
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
      ReactDOM.render(
        withTheme(
          <Context.Gang.Provider value={gang}>
            <TerritorySubpage />
          </Context.Gang.Provider>,
        ),
        host,
      );
    });
    const equalTerrText = host.textContent ?? "";
    expect(equalTerrText).toContain("Clash win chance: 50.0%");
    expect(equalTerrText).not.toContain("50.0% – 50.0%");
  });
});
