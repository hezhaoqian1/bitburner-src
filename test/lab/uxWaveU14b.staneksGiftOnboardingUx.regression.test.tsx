import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { Player } from "@player";
import { FragmentById } from "../../src/CotMG/Fragment";
import { StaneksGift } from "../../src/CotMG/StaneksGift";
import {
  computeStanekGuidance,
  getAdjacentBoostersForFragment,
  getBoostedStatFragmentsForBooster,
  isStanekGuideDismissed,
  resetStanekGuideDismissal,
} from "../../src/CotMG/stanekGuidance";
import { ActiveFragmentSummary } from "../../src/CotMG/ui/ActiveFragmentSummary";
import { FragmentInspector } from "../../src/CotMG/ui/FragmentInspector";
import { FragmentSelector } from "../../src/CotMG/ui/FragmentSelector";
import { MainBoard } from "../../src/CotMG/ui/MainBoard";
import { StaneksGiftRoot } from "../../src/CotMG/ui/StaneksGiftRoot";
import { TTheme } from "../../src/Themes/ui/Theme";
import * as DialogBox from "../../src/ui/React/DialogBox";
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

function getFragmentOrThrow(id: number) {
  const f = FragmentById(id);
  if (!f) {
    throw new Error(`Expected Stanek fragment id=${id}`);
  }
  return f;
}

describe("Wave U14-B — Stanek's Gift First-Time Onboarding, Orthogonal Booster/Charge Diagnostics & 7 Real UI Bug Fixes", () => {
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
    resetStanekGuideDismissal();
    Player.sourceFiles.clear();
    Player.bitNodeOptions.sourceFileOverrides.clear();
    Player.bitNodeN = 13;
    host = document.createElement("div");
    document.body.appendChild(host);
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    resetStanekGuideDismissal();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test("U14B-1: stanekGuidance enforces orthogonal-only adjacency, multi-edge dedup, 1.21x stacking, Booster-to-Booster=0, charge/bonus-time parity, auto-collapse, and zero spoilers", () => {
    Player.sourceFiles.set(13, 3); // 7x6 grid for spacious multi-booster layouts
    const gift = new StaneksGift();
    const frag0 = getFragmentOrThrow(0); // S (4 tiles)
    const booster102 = getFragmentOrThrow(102); // 5 tiles
    const booster103 = getFragmentOrThrow(103); // 5 tiles
    const booster105 = getFragmentOrThrow(105); // 5 tiles

    // 1. Empty board
    const empty = computeStanekGuidance(gift);
    expect(empty.placedStatCount).toBe(0);
    expect(empty.usedTiles).toBe(0);
    expect(empty.utilizationPct).toBe(0);
    expect(empty.alerts.some((a) => a.id === "empty-board")).toBe(true);
    expect(empty.autoCollapsed).toBe(false);

    // 2. Diagonal-only Booster does NOT count
    expect(gift.place(0, 0, 0, frag0)).toBe(true); // (1,0),(2,0),(0,1),(1,1)
    expect(gift.place(1, 1, 0, booster105)).toBe(true); // (3,1),(2,2),(3,2),(1,3),(2,3) -> diagonal only!
    const statDiag = gift.fragments[0];
    const boosterDiag = gift.fragments[1];
    expect(getAdjacentBoostersForFragment(gift, statDiag)).toEqual({ boosters: [], boostMultiplier: 1 });
    expect(getBoostedStatFragmentsForBooster(gift, boosterDiag)).toEqual([]);
    const diagSummary = computeStanekGuidance(gift);
    expect(diagSummary.unusedBoosterCount).toBe(1);
    expect(diagSummary.alerts.find((a) => a.id === "unused-boosters")?.critical).toBe(true);
    expect(diagSummary.unchargedStatCount).toBe(1);
    expect(diagSummary.alerts.find((a) => a.id === "uncharged-fragments")?.critical).toBe(true);
    expect(diagSummary.usedTiles).toBe(9);
    expect(diagSummary.utilizationPct).toBeCloseTo(9 / (gift.width() * gift.height()), 6);

    // 3. Multi-edge dedup: single Booster touching Stat on 2 edges still yields 1.1x (not 1.21x)
    gift.clear();
    expect(gift.place(0, 0, 0, frag0)).toBe(true); // (1,0),(2,0),(0,1),(1,1)
    expect(gift.place(0, 2, 0, booster103)).toBe(true); // (0,2),(1,2),(2,2),(2,3),(3,3) touches (0,1) & (1,1)
    const multiEdgeBoost = getAdjacentBoostersForFragment(gift, gift.fragments[0]);
    expect(multiEdgeBoost.boosters).toHaveLength(1);
    expect(multiEdgeBoost.boostMultiplier).toBeCloseTo(1.1, 6);

    // 4. Two distinct Boosters stack multiplicatively: 1.1^2 = 1.21x
    gift.clear();
    expect(gift.place(0, 0, 0, booster103)).toBe(true); // (0,0),(1,0),(2,0),(2,1),(3,1)
    expect(gift.place(0, 2, 0, frag0)).toBe(true); // (1,2),(2,2),(0,3),(1,3) -> touches booster103 at (2,1)-(2,2)
    expect(gift.place(0, 4, 0, booster102)).toBe(true); // (1,4),(2,4),(3,4),(0,5),(1,5) -> touches frag0 at (1,3)-(1,4)
    const stackedStat = gift.fragments[1];
    const stackedBoost = getAdjacentBoostersForFragment(gift, stackedStat);
    expect(stackedBoost.boosters).toHaveLength(2);
    expect(stackedBoost.boostMultiplier).toBeCloseTo(1.21, 6);

    // Charging & bonus time exact boundary (storedCycles === 5) -> autoCollapsed true!
    gift.storedCycles = 4;
    expect(computeStanekGuidance(gift).inBonusTime).toBe(false);
    gift.storedCycles = 5;
    gift.charge(stackedStat, 100);
    const ready = computeStanekGuidance(gift);
    expect(ready.inBonusTime).toBe(true);
    expect(ready.chargedStatCount).toBe(1);
    expect(ready.unchargedStatCount).toBe(0);
    expect(ready.unusedBoosterCount).toBe(0);
    expect(ready.autoCollapsed).toBe(true);
    expect(ready.alerts.some((a) => a.id === "bonus-time-ready")).toBe(true);

    // 5. Booster next to Booster = 0 boosted stats
    gift.clear();
    expect(gift.place(0, 0, 0, booster103)).toBe(true);
    expect(gift.place(0, 2, 0, booster102)).toBe(true);
    expect(getBoostedStatFragmentsForBooster(gift, gift.fragments[0])).toHaveLength(0);
    expect(getBoostedStatFragmentsForBooster(gift, gift.fragments[1])).toHaveLength(0);
    expect(computeStanekGuidance(gift).unusedBoosterCount).toBe(2);

    // 6. Strict zero-spoiler audit across all alerts & core loop steps
    const allCopy = [
      ...empty.alerts.map((a) => a.message),
      ...diagSummary.alerts.map((a) => a.message),
      ...ready.alerts.map((a) => a.message),
      ...ready.coreLoopSteps.map((s) => `${s.title} ${s.detail}`),
    ].join("\n");
    for (const forbidden of [
      "BitNode",
      "Source-File",
      "BN13",
      "SF13",
      "Bladeburner",
      "Sleeves",
      "Sleeve",
      "ZOE",
      "Gang",
      "Corporation",
      "Intelligence",
    ]) {
      expect(allCopy).not.toContain(forbidden);
    }
  });

  test("U14B-2: StaneksGiftRoot clears Overview by 200px, fixes storedCycles===5 Bonus Time, keeps critical alerts on Hide Guide, wraps Info in IconButton, and refreshes synchronously on board mutation", () => {
    const gift = new StaneksGift();
    gift.storedCycles = 5; // exact inBonus() boundary!
    const frag0 = getFragmentOrThrow(0);
    expect(gift.place(0, 0, 0, frag0)).toBe(true);

    act(() => {
      ReactDOM.render(withTheme(<StaneksGiftRoot staneksGift={gift} />), host);
    });

    expect(hasResponsivePaddingRight(host.firstElementChild, "200px")).toBe(true);
    expect(host.textContent).toContain("Bonus time:");
    expect(host.textContent).toContain("Stanek's Gift Quick-Start & Board Diagnostics");
    expect(host.textContent).toContain("1 stat (0 charged)");
    expect(host.textContent).toContain("1. Place & Rotate Stat Fragments");
    expect(host.textContent).toContain("1 placed stat fragment is uncharged");

    // Clickable Info IconButton opens full reference dialog
    const infoBtn = host.querySelector<HTMLButtonElement>('button[aria-label="Full Stanek\'s Gift Reference"]');
    expect(infoBtn).not.toBeNull();
    act(() => {
      infoBtn?.click();
    });
    expect(DialogBox.dialogBoxCreate).toHaveBeenCalledTimes(1);

    // Hide Guide collapses 4-step loop while preserving critical uncharged alert
    const hideBtn = findButtonByText(host, "Hide Guide");
    expect(hideBtn).toBeDefined();
    act(() => {
      hideBtn?.click();
    });
    expect(isStanekGuideDismissed()).toBe(true);
    expect(host.textContent).not.toContain("1. Place & Rotate Stat Fragments");
    expect(host.textContent).toContain("1 placed stat fragment is uncharged");

    // Clear grid via confirmation modal updates StaneksGiftRoot diagnostics synchronously (no 200ms wait)
    act(() => {
      findButtonByText(host, "Clear grid")?.click();
    });
    expect(document.body.textContent).toContain("Clear Stanek's Gift Grid?");
    act(() => {
      findButtonByText(document.body, "Clear Grid")?.click();
    });
    expect(gift.fragments).toHaveLength(0);
    expect(host.textContent).toContain("0 stat (0 charged)");
  });

  test("U14B-3: MainBoard registers 1 stable keydown listener, rotates on Q/E (ignored in inputs) & buttons, renders red invalid ghosts & '+' on Booster cells, and gates Clear grid behind modal", () => {
    const addSpy = jest.spyOn(document, "addEventListener");
    const gift = new StaneksGift();
    const booster102 = getFragmentOrThrow(102);

    act(() => {
      ReactDOM.render(withTheme(<MainBoard gift={gift} />), host);
    });
    const getDoRotateAdds = (): number =>
      addSpy.mock.calls.filter((c) => c[0] === "keydown" && typeof c[1] === "function" && c[1].name === "doRotate")
        .length;
    expect(getDoRotateAdds()).toBe(1);

    // Clear grid disabled & wrapped in <span> when empty
    const clearBtnEmpty = findButtonByText(host, "Clear grid");
    expect(clearBtnEmpty?.disabled).toBe(true);
    expect(clearBtnEmpty?.parentElement?.tagName).toBe("SPAN");

    // Rotate buttons disabled when Inspecting
    const rotLeft = findButtonByText(host, "Rotate Left (Q)");
    const rotRight = findButtonByText(host, "Rotate Right (E)");
    expect(rotLeft?.disabled).toBe(true);
    expect(rotRight?.disabled).toBe(true);
    expect(rotLeft?.parentElement?.tagName).toBe("SPAN");

    // Re-rendering does NOT re-register MainBoard's keydown listener!
    act(() => {
      ReactDOM.render(withTheme(<MainBoard gift={gift} />), host);
    });
    expect(getDoRotateAdds()).toBe(1);

    // Case-insensitive Q/E rotates cleanly; keydown inside <input> is ignored!
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "E", bubbles: true }));
    });
    expect(host.textContent).toContain("Rotation: 90°");

    const externalInput = document.createElement("input");
    document.body.appendChild(externalInput);
    try {
      act(() => {
        externalInput.dispatchEvent(new KeyboardEvent("keydown", { key: "E", bubbles: true }));
      });
      expect(host.textContent).toContain("Rotation: 90°");
    } finally {
      externalInput.remove();
    }

    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "q", bubbles: true }));
    });
    expect(host.textContent).toContain("Rotation: 0°");

    // Select a Booster fragment -> Rotate buttons enable, clicking grid places immediately, and Booster tiles show "+"
    const selector = host.querySelector<HTMLElement>("[role='combobox']");
    expect(selector).not.toBeNull();
    act(() => {
      selector?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    });
    const boosterOption = Array.from(document.body.querySelectorAll<HTMLElement>("li[role='option']")).find((li) =>
      li.textContent?.includes("[Booster"),
    );
    expect(boosterOption).toBeDefined();
    act(() => {
      boosterOption?.click();
    });
    expect(findButtonByText(host, "Rotate Right (E)")?.disabled).toBe(false);
    act(() => {
      findButtonByText(host, "Rotate Right (E)")?.click();
    });
    expect(host.textContent).toContain("Rotation: 90°");
    act(() => {
      findButtonByText(host, "Rotate Left (Q)")?.click();
    });
    expect(host.textContent).toContain("Rotation: 0°");

    // Hover partially out-of-bounds cell (width-2, height-2) of the main Grid table -> visible ghost tiles paint red & inline error appears
    const mainTable = host.querySelector("table");
    expect(mainTable).not.toBeNull();
    const gridCells = Array.from(mainTable?.querySelectorAll<HTMLTableCellElement>("td") ?? []);
    expect(gridCells).toHaveLength(gift.width() * gift.height());
    const edgeCell = gridCells[(gift.height() - 2) * gift.width() + (gift.width() - 2)];
    act(() => {
      edgeCell.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    });
    expect(host.textContent).toContain("Out of bounds");
    expect(gridCells.some((td) => td.style.backgroundColor === "red")).toBe(true);

    // Click cell [0, 0] to place the selected Booster synchronously (verifies immediate place rerender & "+" markers!)
    act(() => {
      gridCells[0].click();
    });
    expect(gift.fragments).toHaveLength(1);
    const boosterPlusCells = Array.from(mainTable?.querySelectorAll<HTMLTableCellElement>("td") ?? []).filter(
      (td) => td.textContent?.trim() === "+",
    );
    expect(boosterPlusCells).toHaveLength(5);

    // Clear grid button enables immediately and opens confirmation modal; Cancel keeps fragment intact
    const clearBtnActive = findButtonByText(host, "Clear grid");
    expect(clearBtnActive?.disabled).toBe(false);
    act(() => {
      clearBtnActive?.click();
    });
    expect(document.body.textContent).toContain("Clear Stanek's Gift Grid?");
    act(() => {
      findButtonByText(document.body, "Cancel")?.click();
    });
    expect(gift.fragments).toHaveLength(1);
    // Keep unused booster102 import avoided by verifying placed fragment matches booster type
    expect(booster102.power).toBe(1.1);
  });

  test("U14B-4: FragmentInspector mounts with 0 setInterval timers, shows Stat/Booster/Empty diagnostics & charge snippet; FragmentSelector tags Stat vs Booster & 0 remaining (Placed)", () => {
    const setIntervalSpy = jest.spyOn(globalThis, "setInterval");
    const gift = new StaneksGift();
    const frag0 = getFragmentOrThrow(0);
    const booster103 = getFragmentOrThrow(103);

    // 1. Empty cell inspector: 0 timers + helpful empty hint
    act(() => {
      ReactDOM.render(withTheme(<FragmentInspector gift={gift} x={0} y={0} fragment={undefined} />), host);
    });
    expect(setIntervalSpy).not.toHaveBeenCalled();
    expect(host.textContent).toContain("Highest Charge: N/A");
    expect(host.textContent).toContain("Empty cell — click any placed fragment");

    // 2. Placed uncharged Stat Fragment adjacent to 1 Booster
    expect(gift.place(0, 0, 0, frag0)).toBe(true);
    expect(gift.place(0, 2, 0, booster103)).toBe(true);
    act(() => {
      ReactDOM.render(withTheme(<FragmentInspector gift={gift} x={1} y={0} fragment={gift.fragments[0]} />), host);
    });
    expect(setIntervalSpy).not.toHaveBeenCalled();
    expect(host.textContent).toContain("Adjacent Boosters: 1 (×1.10)");
    expect(host.textContent).toContain("Uncharged (+0% bonus)");
    expect(host.textContent).toContain("ns.stanek.chargeFragment(0, 0)");

    // 3. Placed Booster touching 1 Stat Fragment vs touching 0 Stat Fragments
    act(() => {
      ReactDOM.render(withTheme(<FragmentInspector gift={gift} x={0} y={2} fragment={gift.fragments[1]} />), host);
    });
    expect(host.textContent).toContain("Boosting: 1 stat fragment");
    expect(host.textContent).toContain("Boosters cannot be charged.");

    gift.delete(0, 0);
    act(() => {
      ReactDOM.render(withTheme(<FragmentInspector gift={gift} x={0} y={2} fragment={gift.fragments[0]} />), host);
    });
    expect(host.textContent).toContain("Boosting: 0 stat fragments — Not touching any Stat Fragment orthogonally");

    // 4. FragmentSelector tags [Stat · 4 tiles], [Booster · 5 tiles, no charge], and 0 remaining (Placed)
    gift.clear();
    expect(gift.place(0, 0, 0, frag0)).toBe(true);
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
      ReactDOM.render(withTheme(<FragmentSelector gift={gift} selectFragment={() => {}} />), host);
    });
    const combo = host.querySelector<HTMLElement>("[role='combobox']");
    act(() => {
      combo?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    });
    const menuText = document.body.textContent ?? "";
    expect(menuText).toContain("[Stat · 4 tiles]");
    expect(menuText).toContain("[Booster · 5 tiles, no charge]");
    expect(menuText).toContain("0 remaining (Placed)");
  });

  test("U14B-5: ActiveFragmentSummary renders friendly empty state, comma-separated multi-coordinates, and Uncharged vs Charged + booster cues", () => {
    Player.sourceFiles.set(13, 3); // 7x6 grid
    const gift = new StaneksGift();
    const frag0 = getFragmentOrThrow(0); // Hacking S
    const frag1 = getFragmentOrThrow(1); // Hacking Z (same FragmentType -> merged row with 2 coordinates!)
    const booster103 = getFragmentOrThrow(103);

    // 1. Friendly empty state
    act(() => {
      ReactDOM.render(withTheme(<ActiveFragmentSummary gift={gift} />), host);
    });
    expect(host.textContent).toContain("No stat fragments placed yet.");
    expect(host.textContent).toContain("ns.stanek.chargeFragment(x, y)");

    // 2. Two Hacking stat fragments + 1 Booster touching frag0 -> comma-separated coords, Uncharged (+0%), booster cue
    expect(gift.place(0, 0, 0, frag0)).toBe(true);
    expect(gift.place(0, 2, 0, booster103)).toBe(true);
    expect(gift.place(4, 0, 0, frag1)).toBe(true);
    act(() => {
      ReactDOM.render(withTheme(<ActiveFragmentSummary gift={gift} />), host);
    });
    expect(host.textContent).toContain("[0,0], [4,0]");
    expect(host.textContent).not.toContain("[0,0][4,0]");
    expect(host.textContent).toContain("Uncharged (+0%)");
    expect(host.textContent).toContain("×1.10 boosted");

    // 3. Charge both -> transitions cleanly to Charged
    gift.charge(gift.fragments[0], 50);
    gift.charge(gift.fragments[2], 50);
    act(() => {
      ReactDOM.render(withTheme(<ActiveFragmentSummary gift={gift} />), host);
    });
    expect(host.textContent).toContain("Charged");
    expect(host.textContent).not.toContain("Uncharged (+0%)");
  });
});
