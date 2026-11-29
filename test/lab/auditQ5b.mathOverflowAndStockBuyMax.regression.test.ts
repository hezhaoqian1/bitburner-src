import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { IndustryType } from "@enums";
import { Player } from "@player";
import { Corporation } from "../../src/Corporation/Corporation";
import { Division } from "../../src/Corporation/Division";
import { resetIndustryResearchTrees } from "../../src/Corporation/data/IndustryData";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { getDarkscapeNavigator } from "../../src/DarkNet/effects/effects";
import { prestigeDarknetState } from "../../src/DarkNet/models/DarknetStateStore";
import { getDarknetServerOrThrow } from "../../src/DarkNet/utils/darknetServerUtils";
import { initStockMarket, StockMarket } from "../../src/StockMarket/StockMarket";
import { Stock } from "../../src/StockMarket/Stock";
import { StockTicker } from "../../src/StockMarket/ui/StockTicker";
import { TTheme } from "../../src/Themes/ui/Theme";
import * as DialogBox from "../../src/ui/React/DialogBox";
import {
  fixDoImportIssue,
  getFirstDarknetServerAdjacentToDarkWeb,
  getWorkerScriptAndNS,
  initGameEnvironment,
  setupBasicTestingEnvironment,
} from "../jest/Utilities";

fixDoImportIssue();

function withTheme(node: React.ReactElement): React.ReactElement {
  return React.createElement(TTheme, null, node);
}

function advanceCorpToNextStart(corp: Corporation): void {
  for (let i = 0; i < 10; i++) {
    corp.storedCycles = 1000;
    const next = corp.getNextState();
    corp.process();
    if (next === "START") {
      return;
    }
  }
}

describe("Audit Wave Q5B — Corporation Overflow, Darknet/Person Infinity Exp & Stock Buy Max", () => {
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
    resetIndustryResearchTrees();
    prestigeDarknetState(true);
  });

  afterEach(() => {
    clearDarknet();
    prestigeDarknetState(true);
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test("Q5B-1a: Corporation.gainFunds and START cycle saturate instead of overflowing funds to Infinity and resetting to $150b", () => {
    const dialogSpy = jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    const corp = new Corporation({ name: "OverflowCorp" });
    corp.funds = 1e308;
    const div = new Division({ name: "Div1", industry: IndustryType.Agriculture, corp });
    div.thisCycleRevenue = Number.MAX_VALUE;
    corp.divisions.set(div.name, div);

    // Cycle 1 START: adds cycleRevenue (= Number.MAX_VALUE) to funds (= 1e308)
    advanceCorpToNextStart(corp);
    expect(Number.isFinite(corp.funds)).toBe(true);
    expect(corp.funds).toBeGreaterThan(1e307);

    // Cycle 2 START: must NOT detect Infinity funds and wipe treasury down to $150b
    advanceCorpToNextStart(corp);
    expect(Number.isFinite(corp.funds)).toBe(true);
    expect(corp.funds).toBeGreaterThan(1e307);
    expect(dialogSpy).not.toHaveBeenCalled();
  });

  test("Q5B-1b: Multi-division 1e308 revenue/expenses and Division thisCycleExpenses saturate without Infinity - Infinity = NaN", () => {
    const dialogSpy = jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    const corp = new Corporation({ name: "MultiDivCorp" });
    corp.funds = 1e12;
    corp.dividendRate = 0.1;

    const div1 = new Division({ name: "DivA", industry: IndustryType.Agriculture, corp });
    const div2 = new Division({ name: "DivB", industry: IndustryType.Agriculture, corp });
    div1.thisCycleRevenue = Number.MAX_VALUE;
    div1.thisCycleExpenses = Number.MAX_VALUE;
    div2.thisCycleRevenue = Number.MAX_VALUE;
    div2.thisCycleExpenses = Number.MAX_VALUE;

    // Also test direct Division expense saturation during processMaterials
    jest.spyOn(div1, "processMaterials").mockReturnValue([Number.MAX_VALUE, Number.MAX_VALUE]);
    jest.spyOn(div1, "processProducts").mockReturnValue([0, 0]);
    jest.spyOn(div2, "processMaterials").mockReturnValue([Number.MAX_VALUE, Number.MAX_VALUE]);
    jest.spyOn(div2, "processProducts").mockReturnValue([0, 0]);

    corp.divisions.set(div1.name, div1);
    corp.divisions.set(div2.name, div2);

    // First push past START into PURCHASE/PRODUCTION/EXPORT/SALE so Division accumulates huge expenses, then START
    advanceCorpToNextStart(corp);
    expect(Number.isFinite(corp.revenue)).toBe(true);
    expect(Number.isFinite(corp.expenses)).toBe(true);
    expect(Number.isFinite(corp.funds)).toBe(true);
    expect(Number.isFinite(corp.getCycleDividends())).toBe(true);

    // Run another full cycle where processMaterials adds MAX_VALUE expenses onto existing expenses
    advanceCorpToNextStart(corp);
    expect(Number.isFinite(div1.lastCycleExpenses)).toBe(true);
    expect(Number.isFinite(corp.revenue)).toBe(true);
    expect(Number.isFinite(corp.expenses)).toBe(true);
    expect(Number.isFinite(corp.funds)).toBe(true);
    expect(Number.isFinite(corp.getCycleDividends())).toBe(true);
    expect(dialogSpy).not.toHaveBeenCalled();
  });

  test("Q5B-2a: Darknet handleRamBlockRemoved and promoteStock clamp extreme XP instead of passing Infinity to Player.gainCharismaExp", async () => {
    jest.useFakeTimers();
    getDarkscapeNavigator();
    const target = getDarknetServerOrThrow(getFirstDarknetServerAdjacentToDarkWeb());
    target.hasAdminRights = true;
    target.blockedRam = 4;
    target.difficulty = 8000; // 1.1 ** 8001 overflows to Infinity

    const { ns } = getWorkerScriptAndNS(target.hostname);
    const initialChaExp = Player.exp.charisma;

    const ramPromise = ns.dnet.memoryReallocation(target.hostname);
    jest.advanceTimersByTime(120_000);
    const ramResult = await ramPromise;
    expect(ramResult.success).toBe(true);
    expect(Number.isFinite(Player.exp.charisma)).toBe(true);
    expect(Number.isFinite(Player.skills.charisma)).toBe(true);
    expect(ramResult.message).not.toContain("∞");
    expect(ramResult.message).not.toContain("Infinity");

    // Now test promoteStock with huge charisma_exp multiplier causing chaXp overflow
    Player.hasWseAccount = true;
    Player.hasTixApiAccess = true;
    Player.mults.charisma_exp = 1e308;
    initStockMarket();

    const promoPromise = ns.dnet.promoteStock("ECP");
    jest.advanceTimersByTime(120_000);
    const promoResult = await promoPromise;
    expect(promoResult.success).toBe(true);
    expect(Number.isFinite(Player.exp.charisma)).toBe(true);
    expect(Number.isFinite(Player.skills.charisma)).toBe(true);
    expect(Player.exp.charisma).toBeGreaterThanOrEqual(initialChaExp);
  });

  test("Q5B-2b: Person.gain*Exp rejects Infinity and clamps overflow, and gainDefenseExp/updateSkillLevels guard hp.max === 0", () => {
    const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const beforeCha = Player.exp.charisma;
    const beforeHack = Player.exp.hacking;
    const beforeStr = Player.exp.strength;
    const beforeDef = Player.exp.defense;
    const beforeDex = Player.exp.dexterity;
    const beforeAgi = Player.exp.agility;

    Player.gainCharismaExp(Infinity);
    Player.gainHackingExp(Infinity);
    Player.gainStrengthExp(Infinity);
    Player.gainDefenseExp(Infinity);
    Player.gainDexterityExp(Infinity);
    Player.gainAgilityExp(Infinity);
    Player.gainIntelligenceExp(Infinity);

    expect(Player.exp.charisma).toBe(beforeCha);
    expect(Player.exp.hacking).toBe(beforeHack);
    expect(Player.exp.strength).toBe(beforeStr);
    expect(Player.exp.defense).toBe(beforeDef);
    expect(Player.exp.dexterity).toBe(beforeDex);
    expect(Player.exp.agility).toBe(beforeAgi);
    expect(Number.isFinite(Player.skills.charisma)).toBe(true);

    // Addition overflow clamping
    Player.exp.charisma = Number.MAX_VALUE;
    Player.gainCharismaExp(Number.MAX_VALUE);
    expect(Number.isFinite(Player.exp.charisma)).toBe(true);
    expect(Number.isFinite(Player.skills.charisma)).toBe(true);

    // 0 / 0 HP ratio guard when hp.max === 0
    Player.hp.max = 0;
    Player.hp.current = 0;
    Player.gainDefenseExp(10);
    expect(Number.isFinite(Player.hp.current)).toBe(true);
    expect(Player.hp.current).toBeGreaterThanOrEqual(0);

    Player.hp.max = 0;
    Player.hp.current = 0;
    Player.updateSkillLevels();
    expect(Number.isFinite(Player.hp.current)).toBe(true);
    expect(errSpy).toHaveBeenCalled();
  });

  test("Q5B-3: StockTicker Buy Max uses Math.floor on fractional legacy shares instead of Math.round over-buying", () => {
    Player.hasWseAccount = true;
    Player.hasTixApiAccess = true;
    Player.money = 1e12;
    initStockMarket();
    const dialogSpy = jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});

    const stock = Object.values(StockMarket).find((v): v is Stock => v instanceof Stock);
    if (!stock) {
      throw new Error("Expected initialized stock");
    }
    stock.playerShares = stock.maxShares - 2.6; // remaining 2.6 -> floor is 2, round would be 3 (over maxShares -> error dialog!)
    stock.playerShortShares = 0;
    const expectedAfterFirstBuy = stock.maxShares - 0.6;

    const host = document.createElement("div");
    document.body.appendChild(host);
    try {
      act(() => {
        ReactDOM.render(
          withTheme(
            React.createElement(StockTicker, {
              stock,
              orders: [],
              rerenderAllTickers: () => {},
            }),
          ),
          host,
        );
      });

      const expandBtn = host.querySelector("[role='button']");
      if (!(expandBtn instanceof HTMLElement)) {
        throw new Error("Expected StockTicker header expand button");
      }
      act(() => {
        expandBtn.click();
      });

      const buyMaxBtn = Array.from(host.querySelectorAll("button")).find((btn) =>
        /buy max/i.test(btn.textContent ?? ""),
      );
      if (!buyMaxBtn) {
        throw new Error("Expected Buy Max button in StockTicker");
      }

      act(() => {
        buyMaxBtn.click();
      });

      const errorCalls = dialogSpy.mock.calls.filter(
        ([msg]) => typeof msg === "string" && msg.includes("cannot purchase"),
      );
      expect(errorCalls).toHaveLength(0);
      expect(stock.playerShares).toBeCloseTo(expectedAfterFirstBuy, 6);

      // Click Buy Max again with 0.6 remaining -> floor is 0 (no error dialog, no over-buy!)
      dialogSpy.mockClear();
      act(() => {
        buyMaxBtn.click();
      });
      expect(dialogSpy).not.toHaveBeenCalled();
      expect(stock.playerShares).toBeCloseTo(expectedAfterFirstBuy, 6);
    } finally {
      act(() => {
        ReactDOM.unmountComponentAtNode(host);
      });
      host.remove();
    }
  });
});
