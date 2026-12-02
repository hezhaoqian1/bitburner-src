import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { BladeburnerBlackOpName, BladeburnerContractName, CityName, CrimeType, FactionName } from "@enums";
import { Player } from "@player";
import { Bladeburner } from "../../src/Bladeburner/Bladeburner";
import {
  BLADEBURNER_LOW_POP_THRESHOLD,
  getBladeburnerCityIntel,
  getBladeburnerGuidanceSummary,
  isBladeburnerGuideDismissed,
  resetBladeburnerGuideDismissal,
} from "../../src/Bladeburner/bladeburnerGuidance";
import { numberOfBlackOperations } from "../../src/Bladeburner/data/BlackOperations";
import { BladeburnerConstants } from "../../src/Bladeburner/data/Constants";
import { AllPages } from "../../src/Bladeburner/ui/AllPages";
import { BlackOpPage } from "../../src/Bladeburner/ui/BlackOpPage";
import { BladeburnerRoot } from "../../src/Bladeburner/ui/BladeburnerRoot";
import { Stats } from "../../src/Bladeburner/ui/Stats";
import { SuccessChance } from "../../src/Bladeburner/ui/SuccessChance";
import { TravelModal } from "../../src/Bladeburner/ui/TravelModal";
import { Factions } from "../../src/Faction/Factions";
import { Settings } from "../../src/Settings/Settings";
import { TTheme } from "../../src/Themes/ui/Theme";
import { formatBigNumber, formatPopulation } from "../../src/ui/formatNumber";
import { CrimeWork } from "../../src/Work/CrimeWork";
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

function createDeterministicBladeburner(): Bladeburner {
  const bb = new Bladeburner();
  bb.init();
  bb.city = CityName.Sector12;
  bb.rank = 0;
  bb.skillPoints = 0;
  bb.maxStamina = 100;
  bb.stamina = 100;
  bb.numBlackOpsComplete = 0;
  for (const cityName of Object.values(CityName)) {
    const city = bb.cities[cityName];
    city.pop = 1.2e9;
    city.popEst = 1.2e9;
    city.comms = 40;
    city.chaos = 5;
  }
  Player.bladeburner = bb;
  return bb;
}

describe("Wave U12-B — Bladeburner First-Time Loop Guide, Live Safety Alerts & City Intel TravelModal", () => {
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
    resetBladeburnerGuideDismissal();
    Player.augmentations = [];
    Player.currentWork = null;
    Player.factions = [];
    Player.bladeburner = null;
    Player.city = CityName.Sector12;
    Player.money = 500_000;
    Player.skills.strength = 100;
    Player.skills.defense = 100;
    Player.skills.dexterity = 100;
    Player.skills.agility = 100;
    Player.skills.charisma = 100;
    Player.skills.hacking = 100;
    Player.skills.intelligence = 0;
    Factions[FactionName.Bladeburners].prestigeSourceFile();

    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    resetBladeburnerGuideDismissal();
    Player.currentWork = null;
    Player.bladeburner = null;
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test("U12B-1: bladeburnerGuidance computes exact stamina/chaos/popEst alerts without reading hidden city.pop or spoiling Simulacrum, and builds 6-city intel strictly from popEst", () => {
    const bb = createDeterministicBladeburner();
    const s12 = bb.cities[CityName.Sector12];

    // Baseline healthy state: 0 alerts, not auto-collapsed
    const healthy = getBladeburnerGuidanceSummary(bb, {
      isFactionMember: false,
      isPerformingRegularWork: false,
      hasSimulacrum: false,
      chaosThreshold: BladeburnerConstants.ChaosThreshold,
      lowPopThreshold: BLADEBURNER_LOW_POP_THRESHOLD,
      factionRankReq: BladeburnerConstants.RankNeededForFaction,
      trackingChanceRange: [0.8, 0.8],
      nextBlackOp: { name: BladeburnerBlackOpName.OperationTyphoon, reqdRank: 2500 },
      totalBlackOps: numberOfBlackOperations,
    });
    expect(healthy.staminaLow).toBe(false);
    expect(healthy.staminaPenaltyPct).toBe(0);
    expect(healthy.chaosHigh).toBe(false);
    expect(healthy.popLow).toBe(false);
    expect(healthy.estimateUncertain).toBe(false);
    expect(healthy.factionReadyToJoin).toBe(false);
    expect(healthy.nextBlackOpReady).toBe(false);
    expect(healthy.unspentSkillPoints).toBe(false);
    expect(healthy.regularWorkNote).toBe(false);
    expect(healthy.autoCollapsed).toBe(false);
    expect(healthy.alerts).toHaveLength(0);
    expect(healthy.coreLoopSteps).toHaveLength(4);

    // Anti-spoiler pop check #1: hidden true pop is tiny (1e6), but popEst is healthy (1.2e9) -> MUST NOT trigger popLow!
    s12.pop = 1e6;
    s12.popEst = 1.2e9;
    const hiddenPopIgnored = getBladeburnerGuidanceSummary(bb, {
      isFactionMember: false,
      isPerformingRegularWork: false,
      hasSimulacrum: false,
      chaosThreshold: BladeburnerConstants.ChaosThreshold,
      lowPopThreshold: BLADEBURNER_LOW_POP_THRESHOLD,
      factionRankReq: BladeburnerConstants.RankNeededForFaction,
      trackingChanceRange: [0.8, 0.8],
      nextBlackOp: null,
      totalBlackOps: numberOfBlackOperations,
    });
    expect(hiddenPopIgnored.popLow).toBe(false);

    // Anti-spoiler pop check #2: hidden true pop is high (1.4e9), popEst is low (5e8) -> triggers popLow!
    // Plus stamina=25/100 (50% penalty), chaos=65 (>=50), rank=3000, SP=4, uncertain range, regular work without Simulacrum
    s12.pop = 1.4e9;
    s12.popEst = 5e8;
    s12.chaos = 65;
    bb.stamina = 25;
    bb.rank = 3000;
    bb.skillPoints = 4;

    const fullAlerts = getBladeburnerGuidanceSummary(bb, {
      isFactionMember: false,
      isPerformingRegularWork: true,
      hasSimulacrum: false,
      chaosThreshold: BladeburnerConstants.ChaosThreshold,
      lowPopThreshold: BLADEBURNER_LOW_POP_THRESHOLD,
      factionRankReq: BladeburnerConstants.RankNeededForFaction,
      trackingChanceRange: [0.35, 0.75],
      nextBlackOp: { name: BladeburnerBlackOpName.OperationTyphoon, reqdRank: 2500 },
      totalBlackOps: numberOfBlackOperations,
    });
    expect(fullAlerts.staminaLow).toBe(true);
    expect(fullAlerts.staminaPenaltyPct).toBe(50);
    expect(fullAlerts.chaosHigh).toBe(true);
    expect(fullAlerts.popLow).toBe(true);
    expect(fullAlerts.estimateUncertain).toBe(true);
    expect(fullAlerts.factionReadyToJoin).toBe(true);
    expect(fullAlerts.nextBlackOpReady).toBe(true);
    expect(fullAlerts.unspentSkillPoints).toBe(true);
    expect(fullAlerts.regularWorkNote).toBe(true);
    expect(fullAlerts.autoCollapsed).toBe(true); // rank >= 100

    const combinedMessages = fullAlerts.alerts.map((a) => a.message).join(" ");
    expect(combinedMessages).toContain("-50.0% penalty to Contract, Operation, and BlackOp success rates");
    expect(combinedMessages).not.toContain("success rates & gains");
    expect(combinedMessages).toContain("above 50 scales");
    expect(combinedMessages).toContain("Hyperbolic Regeneration Chamber");
    expect(combinedMessages).toContain("Diplomacy");
    expect(combinedMessages).toContain("Operation Typhoon");
    expect(combinedMessages).not.toContain("Simulacrum");
    expect(combinedMessages).not.toContain("w0r1d_d43m0n");

    // Near-50% stamina (49.9 / 100 and 49.999 / 100) must NEVER render "-0%" or "-0.0%"
    bb.stamina = 49.9;
    const justBelowHalf = getBladeburnerGuidanceSummary(bb, {
      isFactionMember: false,
      isFactionBanned: true,
      isPerformingRegularWork: false,
      hasSimulacrum: false,
      chaosThreshold: BladeburnerConstants.ChaosThreshold,
      lowPopThreshold: BLADEBURNER_LOW_POP_THRESHOLD,
      factionRankReq: BladeburnerConstants.RankNeededForFaction,
      trackingChanceRange: [0.9, 0.9],
      nextBlackOp: null,
      totalBlackOps: numberOfBlackOperations,
    });
    expect(justBelowHalf.staminaLow).toBe(true);
    expect(justBelowHalf.staminaPenaltyPct).toBe(0.2);
    expect(justBelowHalf.factionReadyToJoin).toBe(false); // suppressed when banned
    const justBelowMsg = justBelowHalf.alerts.find((a) => a.id === "stamina-low")?.message ?? "";
    expect(justBelowMsg).toContain("-0.2% penalty");
    expect(justBelowMsg).not.toContain("-0%");

    bb.stamina = 49.999;
    const tinyPenalty = getBladeburnerGuidanceSummary(bb, {
      isFactionMember: false,
      isPerformingRegularWork: false,
      hasSimulacrum: false,
      chaosThreshold: BladeburnerConstants.ChaosThreshold,
      lowPopThreshold: BLADEBURNER_LOW_POP_THRESHOLD,
      factionRankReq: BladeburnerConstants.RankNeededForFaction,
      trackingChanceRange: [0.9, 0.9],
      nextBlackOp: null,
      totalBlackOps: numberOfBlackOperations,
    });
    expect(tinyPenalty.staminaLow).toBe(true);
    const tinyPenaltyMsg = tinyPenalty.alerts.find((a) => a.id === "stamina-low")?.message ?? "";
    expect(tinyPenaltyMsg).toContain("-<0.1% penalty");
    expect(tinyPenaltyMsg).not.toContain("-0%");
    expect(tinyPenaltyMsg).not.toContain("-0.0%");

    // Stamina exactly at 50% clears staminaLow
    bb.stamina = 50;
    bb.rank = 50;
    bb.numBlackOpsComplete = 1;
    const atHalfStamina = getBladeburnerGuidanceSummary(bb, {
      isFactionMember: true,
      isPerformingRegularWork: true,
      hasSimulacrum: true,
      chaosThreshold: BladeburnerConstants.ChaosThreshold,
      lowPopThreshold: BLADEBURNER_LOW_POP_THRESHOLD,
      factionRankReq: BladeburnerConstants.RankNeededForFaction,
      trackingChanceRange: [0.9, 0.9],
      nextBlackOp: null,
      totalBlackOps: numberOfBlackOperations,
    });
    expect(atHalfStamina.staminaLow).toBe(false);
    expect(atHalfStamina.staminaPenaltyPct).toBe(0);
    expect(atHalfStamina.factionReadyToJoin).toBe(false);
    expect(atHalfStamina.regularWorkNote).toBe(false);
    expect(atHalfStamina.autoCollapsed).toBe(true); // numBlackOpsComplete >= 1

    // 6-city intel strictly reads popEst (never true pop)
    bb.cities[CityName.Aevum].pop = 1.5e9;
    bb.cities[CityName.Aevum].popEst = 3.21e8;
    bb.cities[CityName.Aevum].chaos = 72;
    bb.cities[CityName.Aevum].comms = 19;
    const intel = getBladeburnerCityIntel(bb, {
      chaosThreshold: BladeburnerConstants.ChaosThreshold,
      lowPopThreshold: BLADEBURNER_LOW_POP_THRESHOLD,
    });
    expect(intel).toHaveLength(Object.values(CityName).length);
    const aevumIntel = intel.find((entry) => entry.cityName === CityName.Aevum);
    expect(aevumIntel?.popEst).toBe(3.21e8);
    expect(aevumIntel?.comms).toBe(19);
    expect(aevumIntel?.chaos).toBe(72);
    expect(aevumIntel?.isHighChaos).toBe(true);
    expect(aevumIntel?.isLowPop).toBe(true);
  });

  test("U12B-2: BladeburnerRoot clears Overview by 200px, shows live alerts + collapsible 4-step guide, wires 1-click alert CTAs to AllPages, and AllPages surfaces SP & BlackOps Ready cues", () => {
    const bb = createDeterministicBladeburner();
    bb.stamina = 30; // 40% penalty -> critical alert
    bb.skillPoints = 7;
    bb.rank = 30; // < 100 so guide starts expanded, >= 25 so Faction alert triggers
    Player.startWork(new CrimeWork({ crimeType: CrimeType.mug, singularity: false }));

    act(() => {
      ReactDOM.render(withTheme(<BladeburnerRoot />), host);
    });
    expect(hasResponsivePaddingRight(host.firstElementChild, "200px")).toBe(true);
    expect(host.textContent).toContain("Bladeburner Quick-Start & Live Alerts");
    expect(host.textContent).toContain("1. Keep Stamina >= 50%");
    expect(host.textContent).toContain("-40.0% penalty");
    expect(host.textContent).toContain("Rank 25+ reached");
    expect(host.textContent).toContain(`Skills (${formatBigNumber(7)} SP)`);
    expect(host.textContent).not.toContain("BlackOps (Ready!)");
    expect(host.textContent).not.toContain("Simulacrum");

    // Clicking "Open Skills" CTA jumps AllPages cleanly to Skills tab
    const openSkillsBtn = findButtonByText(host, "Open Skills");
    expect(openSkillsBtn).toBeDefined();
    act(() => {
      openSkillsBtn?.click();
    });
    expect(host.textContent).toContain("Blade's Intuition");

    // Clicking "Hide Guide" hides the 4-step beginner loop while keeping critical alerts visible
    const hideBtn = findButtonByText(host, "Hide Guide");
    expect(hideBtn).toBeDefined();
    act(() => {
      hideBtn?.click();
    });
    expect(isBladeburnerGuideDismissed()).toBe(true);
    expect(host.textContent).not.toContain("1. Keep Stamina >= 50%");
    expect(host.textContent).toContain("-40.0% penalty");
    expect(findButtonByText(host, "Show Guide")).toBeDefined();

    // Show Guide restores 4-step loop
    act(() => {
      findButtonByText(host, "Show Guide")?.click();
    });
    expect(host.textContent).toContain("1. Keep Stamina >= 50%");

    // Rank >= 2500 triggers BlackOps (Ready!) tab cue and Open BlackOps CTA
    bb.rank = 2500;
    act(() => {
      ReactDOM.render(withTheme(<BladeburnerRoot />), host);
    });
    expect(host.textContent).toContain("BlackOps (Ready!)");
    const openBlackOpsBtn = findButtonByText(host, "Open BlackOps");
    expect(openBlackOpsBtn).toBeDefined();
    act(() => {
      openBlackOpsBtn?.click();
    });
    expect(host.textContent).toContain(`Completed 0 / ${numberOfBlackOperations} Black Operations`);

    // Standalone AllPages without controlled tab props still manages its own tab state cleanly
    bb.skillPoints = 0;
    bb.rank = 0;
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
      ReactDOM.render(withTheme(<AllPages bladeburner={bb} />), host);
    });
    expect(host.textContent).not.toContain("SP)");
    expect(host.textContent).not.toContain("Ready!");
    const skillsTab = Array.from(host.querySelectorAll<HTMLButtonElement>("button[role='tab']")).find(
      (t) => t.textContent?.trim() === "Skills",
    );
    expect(skillsTab).toBeDefined();
    act(() => {
      skillsTab?.click();
    });
    expect(host.textContent).toContain("Blade's Intuition");
  });

  test("U12B-3: Stats highlights Stamina Penalty & Rank 25 Faction join button, and SuccessChance shows Field Analysis tooltip only when estimate range is uncertain", () => {
    jest.useFakeTimers();
    const bb = createDeterministicBladeburner();
    bb.stamina = 20; // 60% penalty
    bb.rank = 10;

    act(() => {
      ReactDOM.render(withTheme(<Stats bladeburner={bb} />), host);
    });
    expect(host.textContent).toContain("Stamina Penalty: 60.0%");
    const lockedFactionBtn = findButtonByText(host, "Faction");
    expect(lockedFactionBtn?.disabled).toBe(true);

    // Hovering Stamina Penalty shows recovery & 0-stamina guidance tooltip
    const staminaPenaltyEl = Array.from(host.querySelectorAll("p")).find((el) =>
      el.textContent?.includes("Stamina Penalty:"),
    );
    expect(staminaPenaltyEl).toBeDefined();
    act(() => {
      staminaPenaltyEl?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      jest.advanceTimersByTime(500);
    });
    expect(document.body.textContent).toContain(
      "Stamina below 50% penalizes Contract, Operation, and BlackOp success rates",
    );
    expect(document.body.textContent).toContain("Hyperbolic Regeneration Chamber");

    // Rank 25+ unjoined highlights Faction (Join) button with join tooltip
    bb.rank = 25;
    act(() => {
      ReactDOM.render(withTheme(<Stats bladeburner={bb} />), host);
    });
    const joinFactionBtn = findButtonByText(host, "Faction (Join)");
    expect(joinFactionBtn).toBeDefined();
    expect(joinFactionBtn?.disabled).toBe(false);
    act(() => {
      joinFactionBtn?.parentElement?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      jest.advanceTimersByTime(500);
    });
    expect(document.body.textContent).toContain("Rank 25 reached — join the Bladeburners faction!");

    // Banned Bladeburners faction suppresses Faction (Join) highlight
    Factions[FactionName.Bladeburners].isBanned = true;
    act(() => {
      ReactDOM.render(withTheme(<Stats bladeburner={bb} />), host);
    });
    expect(findButtonByText(host, "Faction (Join)")).toBeUndefined();
    expect(findButtonByText(host, "Faction")).toBeDefined();
    Factions[FactionName.Bladeburners].isBanned = false;

    // SuccessChance: uncertain range shows Field Analysis tooltip; exact range omits it
    const tracking = bb.contracts[BladeburnerContractName.Tracking];
    const rangeSpy = jest.spyOn(tracking, "getSuccessRange").mockReturnValue([0.4, 0.8]);
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
      ReactDOM.render(withTheme(<SuccessChance bladeburner={bb} action={tracking} />), host);
    });
    expect(host.textContent).toContain("40.0% ~ 80.0%");
    const chanceSpanUncertain = Array.from(host.querySelectorAll("span")).find((el) =>
      el.textContent?.includes("Estimated success chance:"),
    );
    act(() => {
      chanceSpanUncertain?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      jest.advanceTimersByTime(500);
    });
    expect(document.body.textContent).toContain(
      "Range reflects estimated Synthoid population uncertainty — run Field Analysis (General) to narrow it.",
    );

    act(() => {
      chanceSpanUncertain?.dispatchEvent(new MouseEvent("mouseout", { bubbles: true }));
      jest.advanceTimersByTime(500);
    });
    rangeSpy.mockReturnValue([0.8, 0.8]);
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
      ReactDOM.render(withTheme(<SuccessChance bladeburner={bb} action={tracking} />), host);
    });
    expect(host.textContent).toContain("80.0%");
    expect(host.textContent).not.toContain("~");
    const chanceSpanExact = Array.from(host.querySelectorAll("span")).find((el) =>
      el.textContent?.includes("Estimated success chance:"),
    );
    act(() => {
      chanceSpanExact?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      jest.advanceTimersByTime(500);
    });
    expect(document.body.textContent).not.toContain("estimated Synthoid population uncertainty");
  });

  test("U12B-4: TravelModal displays 6-city intel strictly from popEst (never leaking city.pop) and travels for $0 without changing Player.city", () => {
    const bb = createDeterministicBladeburner();
    bb.city = CityName.Sector12;
    Player.city = CityName.Sector12;
    Player.money = 123_456;

    // Distinct pop vs popEst so we prove ONLY popEst is displayed
    bb.cities[CityName.Volhaven].pop = 1.49e9;
    bb.cities[CityName.Volhaven].popEst = 6.12e8;
    bb.cities[CityName.Volhaven].comms = 88;
    bb.cities[CityName.Volhaven].chaos = 62;

    const onCloseSpy = jest.fn();
    act(() => {
      ReactDOM.render(withTheme(<TravelModal bladeburner={bb} open={true} onClose={onCloseSpy} />), host);
    });

    const modalText = document.body.textContent ?? "";
    expect(modalText).toContain("Bladeburner city travel is free ($0)");
    for (const cityName of Object.values(CityName)) {
      expect(modalText).toContain(cityName);
    }
    expect(modalText).toContain(formatPopulation(6.12e8));
    expect(modalText).not.toContain(formatPopulation(1.49e9));
    expect(modalText).toContain("88");
    expect(modalText).toContain("62.000");

    // Current city row (Sector-12) has disabled "Current" button; Volhaven row has enabled "Travel" button
    const rows = Array.from(document.body.querySelectorAll("tr"));
    const s12Row = rows.find((r) => r.textContent?.includes(CityName.Sector12));
    const volhavenRow = rows.find((r) => r.textContent?.includes(CityName.Volhaven));
    expect(s12Row?.querySelector<HTMLButtonElement>("button")?.disabled).toBe(true);
    expect(s12Row?.querySelector<HTMLButtonElement>("button")?.textContent?.trim()).toBe("Current");

    const volhavenTravelBtn = volhavenRow?.querySelector<HTMLButtonElement>("button");
    expect(volhavenTravelBtn?.disabled).toBe(false);
    expect(volhavenTravelBtn?.textContent?.trim()).toBe("Travel");
    act(() => {
      volhavenTravelBtn?.click();
    });
    expect(bb.city).toBe(CityName.Volhaven);
    expect(Player.city).toBe(CityName.Sector12);
    expect(Player.money).toBe(123_456);
    expect(onCloseSpy).toHaveBeenCalledTimes(1);
  });

  test("U12B-5: BlackOpPage shows progress header and Chaos/Population immunity note without spoiling future BlackOps or w0r1d_d43m0n", () => {
    const bb = createDeterministicBladeburner();
    bb.numBlackOpsComplete = 0;

    act(() => {
      ReactDOM.render(withTheme(<BlackOpPage bladeburner={bb} />), host);
    });

    const text = host.textContent ?? "";
    expect(text).toContain(`Completed 0 / ${numberOfBlackOperations} Black Operations`);
    expect(text).toContain("Black Operations are unaffected by City Chaos and Synthoid Population");
    expect(text).toContain("Augmentations, Team, Stamina, and Rank determine success.");
    expect(text).toContain(BladeburnerBlackOpName.OperationTyphoon);
    expect(text).not.toContain(BladeburnerBlackOpName.OperationZero);
    expect(text).not.toContain(BladeburnerBlackOpName.OperationDaedalus);
    expect(text).not.toContain("w0r1d_d43m0n");
  });
});
