import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { TTheme } from "../../src/Themes/ui/Theme";
import { Player } from "@player";
import { CodingContractName, CompanyName, FactionName, LocationName } from "@enums";
import { CodingContract } from "../../src/CodingContract/Contract";
import { CodingContractEventEmitter } from "../../src/CodingContract/CodingContractEventEmitter";
import { CodingContractModal } from "../../src/ui/React/CodingContractModal";
import { CompanyLocation } from "../../src/Locations/ui/CompanyLocation";
import { Locations } from "../../src/Locations/Locations";
import { Infiltration } from "../../src/Infiltration/Infiltration";
import { Intro } from "../../src/Infiltration/ui/Intro";
import { Victory } from "../../src/Infiltration/ui/Victory";
import { VictoryModel } from "../../src/Infiltration/model/VictoryModel";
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

describe("Wave U8-B — Coding Contracts & Infiltration Onboarding Clarity", () => {
  let host: HTMLDivElement;
  let activeInfiltrations: Infiltration[];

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
    Player.sourceFiles.clear();
    Player.bitNodeOptions.sourceFileOverrides.clear();
    Player.factions = [];
    Player.money = 1e6;
    Player.hp.max = 10;
    Player.hp.current = 10;
    Player.infiltration = null;
    activeInfiltrations = [];
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    for (const infil of activeInfiltrations) {
      infil.cancel();
    }
    activeInfiltrations = [];
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  function createInfiltration(locName: LocationName): Infiltration {
    const infil = new Infiltration(Locations[locName]);
    activeInfiltrations.push(infil);
    return infil;
  }

  test("U8B-1: CodingContractModal shows zero-penalty, rewards, JSON/NS tip & explicit click Solve note", () => {
    const onClose = jest.fn();
    const onAttempt = jest.fn();
    const contract = new CodingContract("test-u8b.cct", CodingContractName.FindLargestPrimeFactor);

    act(() => {
      ReactDOM.render(withTheme(<CodingContractModal />), host);
    });
    act(() => {
      CodingContractEventEmitter.emit({
        type: "run",
        data: { codingContract: contract, onClose, onAttempt },
      });
    });

    const modalText = document.body.textContent ?? "";
    expect(modalText).toContain("Solving awards Cash, Faction Reputation, or Company Reputation.");
    expect(modalText).toContain("Running out of tries only removes this contract file (no money or HP penalty)");
    expect(modalText).toContain("invalid formatting does not consume a try.");
    expect(modalText).toContain("If your solution is an empty string, leave the text box empty and click Solve.");
    expect(modalText).toContain("Tip: For array answers use JSON syntax");
    expect(modalText).toContain("ns.codingcontract.attempt()");

    // Blank Enter must still NOT submit an empty attempt
    const input = document.body.querySelector<HTMLInputElement>('input[placeholder="Enter Solution here"]');
    expect(input).not.toBeNull();
    act(() => {
      input?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    expect(onAttempt).not.toHaveBeenCalled();

    // Clicking Solve submits the empty-string answer intentionally
    const solveBtn = Array.from(document.body.querySelectorAll<HTMLButtonElement>("button")).find(
      (b) => b.textContent?.trim() === "Solve",
    );
    expect(solveBtn).toBeDefined();
    act(() => {
      solveBtn?.click();
    });
    expect(onAttempt).toHaveBeenCalledTimes(1);
    expect(onAttempt).toHaveBeenCalledWith("");
  });

  test("U8B-2: CompanyLocation keeps Infiltrate Company clickable with pre-entry briefing tooltip", () => {
    jest.useFakeTimers();

    act(() => {
      ReactDOM.render(withTheme(<CompanyLocation companyName={CompanyName.JoesGuns} />), host);
    });

    const infilBtn = Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find(
      (b) => b.textContent?.trim() === "Infiltrate Company",
    );
    expect(infilBtn).toBeDefined();
    expect(infilBtn?.disabled).toBe(false);

    act(() => {
      infilBtn?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      jest.advanceTimersByTime(500);
    });

    const tooltips = Array.from(document.body.querySelectorAll('[role="tooltip"]')).map((el) => el.textContent ?? "");
    const infilTooltip = tooltips.find((t) => t.includes("Real-time keyboard minigame gauntlet"));
    expect(infilTooltip).toBeDefined();
    expect(infilTooltip).toContain("(5 floors)");
    expect(infilTooltip).toContain("Opens a safe briefing screen first");
    expect(infilTooltip).toContain("Cash or Faction Reputation for any joined faction");
  });

  test("U8B-3: Infiltration Intro explains 0-HP cost, faction rep choice, market demand & Combat/Charisma", () => {
    const infil = createInfiltration(LocationName.Sector12JoesGuns);

    // 1. Non-SoA BN1 player: all clarity notes visible, Shadows of Anarchy stays hidden
    act(() => {
      ReactDOM.render(withTheme(<Intro state={infil} />), host);
    });

    expect(hasResponsivePaddingRight(host.firstElementChild, "180px")).toBe(true);
    const text = host.textContent ?? "";
    expect(text).toContain(
      "Reaching 0 HP sends you to the Hospital (costs up to 10% of current cash, max $100k per HP lost).",
    );
    expect(text).toContain("Cancelling voluntarily deals no extra damage or cash penalty.");
    expect(text).toContain("Reputation (choose any joined faction that offers work on victory):");
    expect(text).toContain("(temporarily drops after each successful infiltration and recovers over time)");
    expect(text).toContain(
      "Difficulty is lowered by Combat stats (Str/Def/Dex/Agi) and Charisma (train at a Gym or University), not Hacking; higher Defense also increases your max HP.",
    );
    expect(text).not.toContain("SoA reputation:");
    expect(text).not.toContain("WKSharmonizer");
    expect(text).not.toContain("BitNode");

    // 2. When member of Shadows of Anarchy, SoA reputation line still renders
    Player.factions.push(FactionName.ShadowsOfAnarchy);
    act(() => {
      ReactDOM.render(withTheme(<Intro state={infil} />), host);
    });
    expect(host.textContent).toContain("SoA reputation:");
  });

  test("U8B-4: Infiltration Victory guides players with 0 work factions while keeping cash sale working", () => {
    jest.useFakeTimers();
    const infil = createInfiltration(LocationName.Sector12JoesGuns);
    infil.gameStartTimestamp = Date.now() - 10_000;
    const cancelSpy = jest.spyOn(infil, "cancel");
    const stage = new VictoryModel();
    Player.money = 1000;
    Player.factions = [];

    act(() => {
      ReactDOM.render(withTheme(<Victory state={infil} stage={stage} />), host);
    });

    expect(host.textContent).toContain("Join a faction first to trade intel for reputation, or sell for cash below.");

    const tradeBtn = Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find((b) =>
      b.textContent?.includes("Trade for"),
    );
    expect(tradeBtn).toBeDefined();
    expect(tradeBtn?.disabled).toBe(true);

    // Hovering disabled Trade button wrapper shows explanation tooltip
    const tradeWrapper = tradeBtn?.parentElement;
    act(() => {
      tradeWrapper?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      jest.advanceTimersByTime(500);
    });
    const tooltips = Array.from(document.body.querySelectorAll('[role="tooltip"]')).map((el) => el.textContent ?? "");
    const hasNoFactionTooltip = tooltips.some((t) =>
      t.includes("Join a faction that offers work first to trade intel for reputation."),
    );
    expect(hasNoFactionTooltip).toBe(true);

    // Cash sale still works and preserves Wave Q8-C double-click guard
    const sellBtn = Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find((b) =>
      b.textContent?.includes("Sell for"),
    );
    expect(sellBtn).toBeDefined();
    expect(sellBtn?.disabled).toBe(false);
    act(() => {
      sellBtn?.click();
      sellBtn?.click();
    });
    expect(cancelSpy).toHaveBeenCalledTimes(1);
    expect(Player.money).toBeGreaterThan(1000);

    // When player belongs to a work-offering faction, no-faction hint is hidden
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    Player.factions = [FactionName.CyberSec];
    const infil2 = createInfiltration(LocationName.Sector12JoesGuns);
    infil2.gameStartTimestamp = Date.now() - 10_000;
    act(() => {
      ReactDOM.render(withTheme(<Victory state={infil2} stage={stage} />), host);
    });
    expect(host.textContent).not.toContain("Join a faction first to trade intel for reputation");
  });
});
