import React from "react";
import ReactDOM from "react-dom";
import { act, Simulate } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import type { editor, Position } from "monaco-editor";
import { AugmentationName, FactionName } from "@enums";
import { type BitNodeBooleanOptions } from "@nsdefs";
import { Player } from "@player";
import { PlayerOwnedAugmentation } from "../../src/Augmentation/PlayerOwnedAugmentation";
import { AugmentationsRoot } from "../../src/Augmentation/ui/AugmentationsRoot";
import { InstalledAugmentations } from "../../src/Augmentation/ui/InstalledAugmentations";
import { initBitNodeMultipliers } from "../../src/BitNode/BitNode";
import { BitNodeAdvancedOptions } from "../../src/BitNode/ui/BitNodeAdvancedOptions";
import { Bladeburner } from "../../src/Bladeburner/Bladeburner";
import { Stats as BladeburnerStats } from "../../src/Bladeburner/ui/Stats";
import { Factions } from "../../src/Faction/Factions";
import { joinFaction } from "../../src/Faction/FactionHelpers";
import { AugmentationsPage } from "../../src/Faction/ui/AugmentationsPage";
import { resetGangs } from "../../src/Gang/AllGangs";
import { Context } from "../../src/Gang/ui/Context";
import { EquipmentsSubpage } from "../../src/Gang/ui/EquipmentsSubpage";
import { GangMemberList } from "../../src/Gang/ui/GangMemberList";
import { GameCycleEvents } from "../../src/GameCycleEvents";
import { resolveScriptFilePath } from "../../src/Paths/ScriptFilePath";
import { OpenScript } from "../../src/ScriptEditor/ui/OpenScript";
import { Tabs } from "../../src/ScriptEditor/ui/Tabs";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { OwnedAugmentationsOrderSetting } from "../../src/Settings/SettingEnums";
import { Settings } from "../../src/Settings/Settings";
import { InfoAndPurchases } from "../../src/StockMarket/ui/InfoAndPurchases";
import { TTheme } from "../../src/Themes/ui/Theme";
import { JSONMap } from "../../src/Types/Jsonable";
import { ActiveScriptsPage } from "../../src/ui/ActiveScripts/ActiveScriptsPage";
import { SoftResetButton } from "../../src/ui/React/SoftResetButton";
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

function elementHasCssRule(el: Element | null, pattern: RegExp): boolean {
  if (!el) return false;
  const classes = Array.from(el.classList).filter((c) => c.startsWith("css-"));
  const cssText = getEmotionCssText();
  return classes.some((cls) => {
    const escaped = cls.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const blockMatch = cssText.match(new RegExp(`\\.${escaped}[^{]*\\{[^}]*\\}`, "g"));
    return Boolean(blockMatch?.some((block) => pattern.test(block)));
  });
}

describe("Wave U28-B — Strict U25-U28 Retrospective Audit Fixes (H1-H3, M1-M4, L1-L3)", () => {
  let host: HTMLDivElement;
  let origAugOrder: OwnedAugmentationsOrderSetting;

  beforeAll(() => {
    initGameEnvironment();
    if (typeof Element.prototype.scrollIntoView !== "function") {
      Element.prototype.scrollIntoView = () => {};
    }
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
    origAugOrder = Settings.OwnedAugmentationsOrder;
    Settings.OwnedAugmentationsOrder = OwnedAugmentationsOrderSetting.AcquisitionTime;
    Player.bitNodeN = 1;
    Player.sourceFiles.clear();
    Player.bitNodeOptions.sourceFileOverrides.clear();
    Player.augmentations = [];
    Player.queuedAugmentations = [];
    Player.gang = null;
    Player.money = 1e9;
    Factions[FactionName.Bladeburners].isMember = false;
    Factions[FactionName.Bladeburners].isBanned = false;
    initBitNodeMultipliers();

    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    resetGangs();
    Settings.OwnedAugmentationsOrder = origAugOrder;
    Player.sourceFiles.clear();
    Player.bitNodeOptions.sourceFileOverrides.clear();
    Player.gang = null;
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  function render(node: React.ReactElement): void {
    act(() => {
      ReactDOM.render(withTheme(node), host);
    });
  }

  test("U28B-H1: ScriptEditor Tabs suppresses Search Open Scripts tooltip when expanded (no line-1 overlap) and supports Escape to clear/collapse", () => {
    jest.useFakeTimers();
    const scriptPath = must(resolveScriptFilePath("n00dles.js"), "n00dles.js path");
    Player.getHomeComputer().writeToContentFile(scriptPath, "export async function main() {}");
    const openScript = new OpenScript(
      scriptPath,
      "export async function main() {}",
      SpecialServers.Home,
      { lineNumber: 1, column: 1 } as Position,
      {} as editor.ITextModel,
      false,
    );

    render(
      <Tabs
        scripts={[openScript]}
        currentScript={openScript}
        onTabClick={() => {}}
        onTabClose={() => {}}
        onTabUpdate={() => {}}
      />,
    );

    // Expand search input
    act(() => {
      must(host.querySelector<HTMLButtonElement>('button[aria-label="Search open scripts"]'), "Search button").click();
    });
    const input = must(
      host.querySelector<HTMLInputElement>('input[placeholder="Filter tabs..."]'),
      "Tabs filter input",
    );

    // Hovering/focusing expanded search MUST NOT open "Search Open Scripts" tooltip over Monaco line 1
    act(() => {
      input.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      input.dispatchEvent(new FocusEvent("focus", { bubbles: true }));
      jest.advanceTimersByTime(600);
    });
    const tooltips = Array.from(document.body.querySelectorAll('[role="tooltip"]')).map((el) => el.textContent ?? "");
    expect(tooltips.some((t) => t.includes("Search Open Scripts"))).toBe(false);

    // Escape clears non-empty filter first, then second Escape collapses search bar
    act(() => {
      input.value = "n00dles";
      Simulate.change(input);
    });
    expect(input.value).toBe("n00dles");
    act(() => {
      Simulate.keyDown(input, { key: "Escape" });
    });
    expect(input.value).toBe("");
    expect(host.querySelector('input[placeholder="Filter tabs..."]')).not.toBeNull();

    act(() => {
      Simulate.keyDown(input, { key: "Escape" });
    });
    expect(host.querySelector('input[placeholder="Filter tabs..."]')).toBeNull();
  });

  test("U28B-H2: GangMemberList and EquipmentsSubpage widen filter input (>=280px on sm+) and use compact inline Clear button", () => {
    Player.sourceFiles.set(2, 3);
    Player.startGang(FactionName.SlumSnakes, false);
    const gang = must(Player.gang, "Player gang");
    gang.recruitMember("Alpha");

    for (const [label, el] of [
      ["GangMemberList", <GangMemberList key="list" />],
      ["EquipmentsSubpage", <EquipmentsSubpage key="eq" />],
    ] as const) {
      render(<Context.Gang.Provider value={gang}>{el}</Context.Gang.Provider>);
      const input = must(
        host.querySelector<HTMLInputElement>('input[placeholder="Filter by member name"]'),
        `${label} filter input`,
      );
      const tfRoot = must(input.closest(".MuiTextField-root"), `${label} TextField root`);
      expect(elementHasCssRule(tfRoot, /min-width:\s*280px/)).toBe(true);

      act(() => {
        input.value = "Alpha";
        Simulate.change(input);
      });
      const clearBtn = must(findButtonByText(host, "Clear"), `${label} inline Clear`);
      expect(elementHasCssRule(clearBtn, /min-width:\s*auto/)).toBe(true);
    }
  });

  test("U28B-H3: Inline Clear buttons across all 5 filter views keep tabIndex=-1, preserve focus on mouseDown, and inputs clear on Escape", () => {
    Player.sourceFiles.set(2, 3);
    Player.startGang(FactionName.SlumSnakes, false);
    const gang = must(Player.gang, "Player gang");
    gang.recruitMember("Alpha");
    const cyberSec = Factions[FactionName.CyberSec];
    joinFaction(cyberSec);
    Player.augmentations = [new PlayerOwnedAugmentation(AugmentationName.BitWire)];

    const cases: { name: string; node: React.ReactElement; placeholder: string }[] = [
      {
        name: "AugmentationsPage",
        node: <AugmentationsPage faction={cyberSec} />,
        placeholder: "Filter augmentations",
      },
      {
        name: "ActiveScriptsPage",
        node: <ActiveScriptsPage />,
        placeholder: "Filter by server, script, or args...",
      },
      {
        name: "InstalledAugmentations",
        node: <InstalledAugmentations />,
        placeholder: "Filter installed augmentations",
      },
      {
        name: "GangMemberList",
        node: (
          <Context.Gang.Provider value={gang}>
            <GangMemberList />
          </Context.Gang.Provider>
        ),
        placeholder: "Filter by member name",
      },
      {
        name: "EquipmentsSubpage",
        node: (
          <Context.Gang.Provider value={gang}>
            <EquipmentsSubpage />
          </Context.Gang.Provider>
        ),
        placeholder: "Filter by member name",
      },
    ];

    for (const c of cases) {
      render(c.node);
      const input = must(host.querySelector<HTMLInputElement>(`input[placeholder="${c.placeholder}"]`), c.name);
      act(() => {
        input.value = "Bit";
        Simulate.change(input);
      });
      const clearBtn = must(findButtonByText(host, "Clear"), `${c.name} Clear`);
      expect(clearBtn.tabIndex).toBe(-1);

      const mdEvt = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
      act(() => {
        clearBtn.dispatchEvent(mdEvt);
      });
      expect(mdEvt.defaultPrevented).toBe(true);

      act(() => {
        Simulate.keyDown(input, { key: "Escape" });
      });
      expect(input.value).toBe("");
    }
  });

  test("U28B-M1L1: InstalledAugmentations uses responsive minmax left column without truncation and re-renders when OwnedAugmentationsOrder changes externally", () => {
    Player.augmentations = [
      new PlayerOwnedAugmentation(AugmentationName.SynapticEnhancement),
      new PlayerOwnedAugmentation(AugmentationName.BitWire),
    ];

    render(<AugmentationsRoot exportGameFn={() => {}} installAugmentationsFn={() => {}} />);

    // M1: Responsive minmax(290px, 1fr) 3fr grid and left column min-width: 0
    const css = getEmotionCssText();
    expect(css).toMatch(/minmax\(290px,\s*1fr\)\s+3fr/);
    const filterInput = must(
      host.querySelector<HTMLInputElement>('input[placeholder="Filter installed augmentations"]'),
      "Installed augs input",
    );
    const leftPane = filterInput.closest(".MuiTextField-root")?.parentElement ?? null;
    expect(elementHasCssRule(leftPane, /min-width:\s*0/)).toBe(true);

    // L1: External change to Settings.OwnedAugmentationsOrder updates InstalledAugmentations on next cycle even when augmentations list is unchanged
    const alphaBtn = must(findButtonByText(host, "Sort Alphabetically"), "Sort Alphabetically button");
    expect(alphaBtn.getAttribute("aria-pressed")).toBe("false");

    Settings.OwnedAugmentationsOrder = OwnedAugmentationsOrderSetting.Alphabetically;
    act(() => {
      GameCycleEvents.emit();
    });
    expect(
      must(findButtonByText(host, "Sort Alphabetically"), "Sort Alphabetically after sync").getAttribute(
        "aria-pressed",
      ),
    ).toBe("true");
  });

  test("U28B-M2: Bladeburner Stats prevents wordBreak break-all from splitting Faction (Join) mid-word", () => {
    const bb = new Bladeburner();
    bb.rank = 25;
    render(<BladeburnerStats bladeburner={bb} />);
    const joinBtn = must(findButtonByText(host, "Faction (Join)"), "Faction (Join) button");
    expect(elementHasCssRule(joinBtn, /word-break:\s*normal/)).toBe(true);
    expect(elementHasCssRule(joinBtn, /white-space:\s*nowrap/)).toBe(true);
  });

  test("U28B-M3: StockMarket InfoAndPurchases clarifies SF-8 retention when player owns SF-8 but overrode it to active level 0", () => {
    Player.sourceFiles.set(8, 1);
    Player.bitNodeOptions.sourceFileOverrides.set(8, 0);
    render(<InfoAndPurchases rerender={() => {}} />);

    const txt = host.textContent ?? "";
    expect(txt).not.toContain("Changing BitNodes resets WSE/TIX/4S access as well.");
    expect(txt).toContain(
      "Changing BitNodes resets 4S Market Data access; WSE Account & TIX API are kept whenever SF-8 is active.",
    );
  });

  test("U28B-M4L2L3: SoftResetButton accurately lists kept starting Augmentation / SF-5 programs (zero spoilers on fresh BN1), and BitNodeAdvancedOptions uses flex wrap container", () => {
    // 1. Fresh BN1: still ONLY NUKE.exe (no spoilers!)
    render(<SoftResetButton onTriggered={() => {}} />);
    act(() => {
      must(findButtonByText(host, "Soft Reset"), "Soft Reset button (fresh)").click();
    });
    const freshTxt = document.body.textContent ?? "";
    expect(freshTxt).toContain("NUKE.exe");
    expect(freshTxt).not.toContain("BruteSSH.exe");
    expect(freshTxt).not.toContain("Formulas.exe");

    // 2. Installed CashRoot Starter Kit + active SF-5 -> lists BruteSSH.exe and Formulas.exe among kept programs
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    Player.augmentations = [new PlayerOwnedAugmentation(AugmentationName.CashRoot)];
    Player.sourceFiles.set(5, 1);
    render(<SoftResetButton onTriggered={() => {}} />);
    act(() => {
      must(findButtonByText(host, "Soft Reset"), "Soft Reset button (SF5+CashRoot)").click();
    });
    const vetTxt = document.body.textContent ?? "";
    expect(vetTxt).toContain("NUKE.exe");
    expect(vetTxt).toContain("BruteSSH.exe");
    expect(vetTxt).toContain("Formulas.exe");

    // 3. L2: BitNodeAdvancedOptions SF override control bar uses flex-wrap container instead of unspaced div
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    const defaultBoolOpts: BitNodeBooleanOptions = {
      restrictHomePCUpgrade: false,
      disableGang: false,
      disableCorporation: false,
      disableBladeburner: false,
      disable4SData: false,
      disableHacknetServer: false,
      disableSleeveExpAndAugmentation: false,
    };
    render(
      <BitNodeAdvancedOptions
        targetBitNode={1}
        currentSourceFiles={new Map([[1, 1]])}
        sourceFileOverrides={new JSONMap()}
        intelligenceOverride={undefined}
        bitNodeBooleanOptions={defaultBoolOpts}
        callbacks={{
          setSfOverrides: () => {},
          setSfActiveLevel: () => {},
          setIntelligenceOverride: () => {},
          setBooleanOption: () => {},
        }}
      />,
    );
    act(() => {
      must(host.querySelector<HTMLElement>("[aria-expanded]"), "Advanced options toggle").click();
    });
    const addBtn = must(findButtonByText(host, "Add"), "SF override Add button");
    expect(elementHasCssRule(addBtn.parentElement, /display:\s*flex/)).toBe(true);
    expect(elementHasCssRule(addBtn.parentElement, /flex-wrap:\s*wrap/)).toBe(true);
  });
});
