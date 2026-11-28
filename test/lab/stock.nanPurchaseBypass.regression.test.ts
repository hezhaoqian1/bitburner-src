/**
 * StockMarket Bug #3.5 Regression Suite — `NaN` / Corrupt `Player.money` & Cost Affordability Bypass.
 *
 * Verifies that:
 *   1. `Player.money = NaN` cannot bypass affordability checks in `ns.stock.purchaseWseAccount`,
 *      `ns.stock.purchaseTixApi`, `ns.stock.purchase4SMarketData`, or
 *      `ns.stock.purchase4SMarketDataTixApi` (no free unlocks, no `initStockMarket()`,
 *      no `Player.loseMoney()` / `moneySource` mutation).
 *   2. Negative / `-Infinity` `Player.money` is rejected across all 4 purchase APIs, including when
 *      a 4S BitNode cost multiplier is `0`.
 *   3. Corrupted non-finite or negative cost multipliers (`NaN`, `-1`, `-Infinity`, `Infinity`)
 *      cannot unlock 4S Market Data / 4S TIX API or grant money via `loseMoney(-cost)`.
 *   4. `ns.stock.buyStock`, `ns.stock.buyShort`, and `ns.stock.placeOrder` / `processOrders`
 *      reject `Player.money = NaN`, negative, `-Infinity`, and non-number corrupt money
 *      (`"1e20"`, `undefined`, `null`) without altering shares or `moneySource`.
 *   5. `<InfoAndPurchases />` UI purchase buttons enforce the exact same affordability invariants
 *      for `NaN`/non-number money and corrupted cost multipliers without `console.error` spam or
 *      passing non-finite/negative costs into `Player.canAfford`.
 *   6. Valid vanilla purchases (exact cost, `cost - 1`, BitNode multipliers, `0` cost with
 *      non-negative money, `Player.money = Infinity` with finite costs, already-owned idempotency,
 *      and prerequisite/BitNode-option checks) preserve 100% vanilla behavior.
 */

import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { createTheme, ThemeProvider } from "@mui/material/styles";
import type {} from "../../src/Themes/ui/Theme";

import { OrderType, PositionType } from "@enums";
import { Player } from "@player";
import { initBitNodeMultipliers } from "../../src/BitNode/BitNode";
import { currentNodeMults } from "../../src/BitNode/BitNodeMultipliers";
import { Settings } from "../../src/Settings/Settings";
import { processOrders } from "../../src/StockMarket/OrderProcessing";
import {
  StockMarket,
  SymbolToStockMap,
  deleteStockMarket,
  initStockMarket,
  isStockMarketInitialized,
} from "../../src/StockMarket/StockMarket";
import {
  getStockMarket4SDataCost,
  getStockMarket4STixApiCost,
  getStockMarketTixApiCost,
  getStockMarketWseCost,
} from "../../src/StockMarket/StockMarketCosts";
import { StockMarketConstants } from "../../src/StockMarket/data/Constants";
import { InfoAndPurchases } from "../../src/StockMarket/ui/InfoAndPurchases";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { getNS, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

function buildTestTheme() {
  return createTheme({
    colors: {
      hp: Settings.theme.hp,
      money: Settings.theme.money,
      hack: Settings.theme.hack,
      combat: Settings.theme.combat,
      cha: Settings.theme.cha,
      int: Settings.theme.int,
      rep: Settings.theme.rep,
      backgroundprimary: Settings.theme.backgroundprimary,
      backgroundsecondary: Settings.theme.backgroundsecondary,
      button: Settings.theme.button,
      successlight: Settings.theme.successlight,
      success: Settings.theme.success,
      successdark: Settings.theme.successdark,
      white: Settings.theme.white,
      black: Settings.theme.black,
      maplocation: Settings.theme.maplocation,
      disabled: Settings.theme.disabled,
      primary: Settings.theme.primary,
      secondary: Settings.theme.secondary,
      well: Settings.theme.well,
    },
    palette: {
      primary: {
        light: Settings.theme.primarylight,
        main: Settings.theme.primary,
        dark: Settings.theme.primarydark,
      },
      error: {
        light: Settings.theme.errorlight,
        main: Settings.theme.error,
        dark: Settings.theme.errordark,
      },
      warning: {
        light: Settings.theme.warninglight,
        main: Settings.theme.warning,
        dark: Settings.theme.warningdark,
      },
      info: {
        light: Settings.theme.infolight,
        main: Settings.theme.info,
        dark: Settings.theme.infodark,
      },
    },
  });
}

function findButtonByText(root: HTMLElement, textFragment: string): HTMLButtonElement {
  const buttons = Array.from(root.querySelectorAll("button"));
  const found = buttons.find((btn) => (btn.textContent ?? "").includes(textFragment));
  if (!found) {
    throw new Error(`Expected button containing "${textFragment}" to be rendered`);
  }
  return found;
}

describe("StockMarket Bug #3.5 — NaN Player.money & Corrupt Cost Purchase Bypass Regression Suite", () => {
  let savedSettings: typeof Settings | null = null;
  let container: HTMLDivElement | null = null;
  let testTheme: ReturnType<typeof buildTestTheme> | null = null;

  beforeAll(() => {
    savedSettings = structuredClone(Settings);
    initGameEnvironment();
    testTheme = buildTestTheme();
  });

  beforeEach(() => {
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    setupBasicTestingEnvironment();
    initBitNodeMultipliers();
    deleteStockMarket();
    Player.hasWseAccount = false;
    Player.hasTixApiAccess = false;
    Player.has4SData = false;
    Player.has4SDataTixApi = false;
    Player.bitNodeOptions.disable4SData = false;
    Settings.SuppressTIXPopup = true;
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
  });

  afterEach(() => {
    if (container) {
      act(() => {
        if (container) {
          ReactDOM.unmountComponentAtNode(container);
        }
      });
      container.remove();
      container = null;
    }
    deleteStockMarket();
    initBitNodeMultipliers();
    Player.bitNodeN = 1;
    Player.hasWseAccount = false;
    Player.hasTixApiAccess = false;
    Player.has4SData = false;
    Player.has4SDataTixApi = false;
    Player.bitNodeOptions.disable4SData = false;
    Player.money = 1000;
    Player.moneySourceA.reset();
    Player.moneySourceB.reset();
    jest.restoreAllMocks();
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
  });

  describe("1. NaN Player.money must NOT bypass ns.stock.purchase* affordability checks", () => {
    test("purchaseWseAccount rejects Player.money = NaN without unlocking, initializing market, or recording loss", () => {
      const ns = getNS();
      const loseMoneySpy = jest.spyOn(Player, "loseMoney");
      Player.money = Number.NaN;

      expect(ns.stock.purchaseWseAccount()).toBe(false);
      expect(Player.hasWseAccount).toBe(false);
      expect(isStockMarketInitialized()).toBe(false);
      expect(Number.isNaN(Player.money)).toBe(true);
      expect(loseMoneySpy).not.toHaveBeenCalled();
      expect(Player.moneySourceA.stock).toBe(0);
      expect(Player.moneySourceB.stock).toBe(0);
    });

    test("purchaseTixApi rejects Player.money = NaN without unlocking, initializing market, or recording loss", () => {
      const ns = getNS();
      const loseMoneySpy = jest.spyOn(Player, "loseMoney");
      Player.money = Number.NaN;

      expect(ns.stock.purchaseTixApi()).toBe(false);
      expect(Player.hasTixApiAccess).toBe(false);
      expect(isStockMarketInitialized()).toBe(false);
      expect(Number.isNaN(Player.money)).toBe(true);
      expect(loseMoneySpy).not.toHaveBeenCalled();
      expect(Player.moneySourceA.stock).toBe(0);
      expect(Player.moneySourceB.stock).toBe(0);
    });

    test("purchase4SMarketData rejects Player.money = NaN without unlocking or recording loss", () => {
      const ns = getNS();
      const loseMoneySpy = jest.spyOn(Player, "loseMoney");
      Player.hasWseAccount = true;
      Player.money = Number.NaN;

      expect(ns.stock.purchase4SMarketData()).toBe(false);
      expect(Player.has4SData).toBe(false);
      expect(Number.isNaN(Player.money)).toBe(true);
      expect(loseMoneySpy).not.toHaveBeenCalled();
      expect(Player.moneySourceA.stock).toBe(0);
      expect(Player.moneySourceB.stock).toBe(0);
    });

    test("purchase4SMarketDataTixApi rejects Player.money = NaN without unlocking or recording loss", () => {
      const ns = getNS();
      const loseMoneySpy = jest.spyOn(Player, "loseMoney");
      Player.hasTixApiAccess = true;
      Player.money = Number.NaN;

      expect(ns.stock.purchase4SMarketDataTixApi()).toBe(false);
      expect(Player.has4SDataTixApi).toBe(false);
      expect(Number.isNaN(Player.money)).toBe(true);
      expect(loseMoneySpy).not.toHaveBeenCalled();
      expect(Player.moneySourceA.stock).toBe(0);
      expect(Player.moneySourceB.stock).toBe(0);
    });
  });

  describe("2. Negative & -Infinity Player.money and zero-cost multiplier boundaries", () => {
    test.each([-1, -1e12, -Infinity])("all 4 ns.stock.purchase* APIs reject Player.money = %p", (badMoney: number) => {
      const ns = getNS();
      const loseMoneySpy = jest.spyOn(Player, "loseMoney");
      Player.money = badMoney;

      expect(ns.stock.purchaseWseAccount()).toBe(false);
      expect(Player.hasWseAccount).toBe(false);
      expect(isStockMarketInitialized()).toBe(false);

      expect(ns.stock.purchaseTixApi()).toBe(false);
      expect(Player.hasTixApiAccess).toBe(false);
      expect(isStockMarketInitialized()).toBe(false);

      Player.hasWseAccount = true;
      expect(ns.stock.purchase4SMarketData()).toBe(false);
      expect(Player.has4SData).toBe(false);

      Player.hasTixApiAccess = true;
      expect(ns.stock.purchase4SMarketDataTixApi()).toBe(false);
      expect(Player.has4SDataTixApi).toBe(false);

      expect(loseMoneySpy).not.toHaveBeenCalled();
      expect(Player.money).toBe(badMoney);
      expect(Player.moneySourceA.stock).toBe(0);
      expect(Player.moneySourceB.stock).toBe(0);
    });

    test("when a 4S cost multiplier is 0, NaN and negative money are still rejected while 0 money succeeds", () => {
      const ns = getNS();
      currentNodeMults.FourSigmaMarketDataCost = 0;
      currentNodeMults.FourSigmaMarketDataApiCost = 0;
      Player.hasWseAccount = true;
      Player.hasTixApiAccess = true;

      for (const badMoney of [Number.NaN, -1, -Infinity]) {
        Player.money = badMoney;
        expect(ns.stock.purchase4SMarketData()).toBe(false);
        expect(Player.has4SData).toBe(false);
        expect(ns.stock.purchase4SMarketDataTixApi()).toBe(false);
        expect(Player.has4SDataTixApi).toBe(false);
      }

      Player.money = 0;
      expect(ns.stock.purchase4SMarketData()).toBe(true);
      expect(Player.has4SData).toBe(true);
      expect(ns.stock.purchase4SMarketDataTixApi()).toBe(true);
      expect(Player.has4SDataTixApi).toBe(true);
      expect(Player.money).toBe(0);
    });
  });

  describe("3. Corrupted non-finite or negative cost multipliers must be rejected", () => {
    test.each([Number.NaN, -1, -Infinity, Infinity])(
      "purchase4SMarketData rejects FourSigmaMarketDataCost = %p with both finite and Infinity Player.money",
      (badMult: number) => {
        const ns = getNS();
        const loseMoneySpy = jest.spyOn(Player, "loseMoney");
        Player.hasWseAccount = true;
        currentNodeMults.FourSigmaMarketDataCost = badMult;

        for (const money of [0, 1e15, Infinity]) {
          Player.money = money;
          expect(ns.stock.purchase4SMarketData()).toBe(false);
          expect(Player.has4SData).toBe(false);
          expect(Player.money).toBe(money);
        }

        expect(loseMoneySpy).not.toHaveBeenCalled();
        expect(Player.moneySourceA.stock).toBe(0);
        expect(Player.moneySourceB.stock).toBe(0);
      },
    );

    test.each([Number.NaN, -1, -Infinity, Infinity])(
      "purchase4SMarketDataTixApi rejects FourSigmaMarketDataApiCost = %p with both finite and Infinity Player.money",
      (badMult: number) => {
        const ns = getNS();
        const loseMoneySpy = jest.spyOn(Player, "loseMoney");
        Player.hasTixApiAccess = true;
        currentNodeMults.FourSigmaMarketDataApiCost = badMult;

        for (const money of [0, 1e15, Infinity]) {
          Player.money = money;
          expect(ns.stock.purchase4SMarketDataTixApi()).toBe(false);
          expect(Player.has4SDataTixApi).toBe(false);
          expect(Player.money).toBe(money);
        }

        expect(loseMoneySpy).not.toHaveBeenCalled();
        expect(Player.moneySourceA.stock).toBe(0);
        expect(Player.moneySourceB.stock).toBe(0);
      },
    );
  });

  describe("4. Netscript share purchase & order execution paths (buyStock / buyShort / placeOrder) with NaN / corrupt money", () => {
    test.each([Number.NaN, -1, -1e9, -Infinity])(
      "ns.stock.buyStock and ns.stock.buyShort return 0 and mutate nothing when Player.money = %p",
      (badMoney: number) => {
        const ns = getNS();
        const loseMoneySpy = jest.spyOn(Player, "loseMoney");
        Player.hasWseAccount = true;
        Player.hasTixApiAccess = true;
        Player.bitNodeN = 8;
        initStockMarket();
        const ecp = SymbolToStockMap["ECP"];
        ecp.changePrice(500);

        Player.money = badMoney;

        expect(ns.stock.buyStock("ECP", 10)).toBe(0);
        expect(ns.stock.buyShort("ECP", 10)).toBe(0);
        expect(ecp.playerShares).toBe(0);
        expect(ecp.playerAvgPx).toBe(0);
        expect(ecp.playerShortShares).toBe(0);
        expect(ecp.playerAvgShortPx).toBe(0);
        expect(loseMoneySpy).not.toHaveBeenCalled();
        expect(Player.moneySourceA.stock).toBe(0);
        expect(Player.moneySourceB.stock).toBe(0);
      },
    );

    test.each<unknown>(["1e20", undefined, null])(
      "all 4 purchase APIs, buyStock, and buyShort reject non-number corrupt Player.money (%p)",
      (corruptMoney: unknown) => {
        const ns = getNS();
        const loseMoneySpy = jest.spyOn(Player, "loseMoney");
        Player.bitNodeN = 8;
        Reflect.set(Player, "money", corruptMoney);

        expect(ns.stock.purchaseWseAccount()).toBe(false);
        expect(Player.hasWseAccount).toBe(false);
        expect(isStockMarketInitialized()).toBe(false);

        expect(ns.stock.purchaseTixApi()).toBe(false);
        expect(Player.hasTixApiAccess).toBe(false);
        expect(isStockMarketInitialized()).toBe(false);

        Player.hasWseAccount = true;
        expect(ns.stock.purchase4SMarketData()).toBe(false);
        expect(Player.has4SData).toBe(false);

        Player.hasTixApiAccess = true;
        expect(ns.stock.purchase4SMarketDataTixApi()).toBe(false);
        expect(Player.has4SDataTixApi).toBe(false);

        initStockMarket();
        const ecp = SymbolToStockMap["ECP"];
        ecp.changePrice(500);

        expect(ns.stock.buyStock("ECP", 10)).toBe(0);
        expect(ns.stock.buyShort("ECP", 10)).toBe(0);
        expect(ecp.playerShares).toBe(0);
        expect(ecp.playerShortShares).toBe(0);
        expect(loseMoneySpy).not.toHaveBeenCalled();
        expect(Player.moneySourceA.stock).toBe(0);
        expect(Player.moneySourceB.stock).toBe(0);
      },
    );

    test.each<unknown>([Number.NaN, -Infinity, "1e20"])(
      "ns.stock.placeOrder and processOrders do not fill buy orders when Player.money is %p",
      (badMoney: unknown) => {
        const ns = getNS();
        const loseMoneySpy = jest.spyOn(Player, "loseMoney");
        Player.hasWseAccount = true;
        Player.hasTixApiAccess = true;
        Player.bitNodeN = 8;
        initStockMarket();
        const ecp = SymbolToStockMap["ECP"];
        ecp.changePrice(500);
        Reflect.set(Player, "money", badMoney);

        // Immediately triggered LimitBuy (Long @ 600 >= 500, Short @ 400 <= 500)
        // and StopBuy (Long @ 400 <= 500, Short @ 600 >= 500)
        expect(ns.stock.placeOrder("ECP", 10, 600, OrderType.LimitBuy, PositionType.Long)).toBe(true);
        expect(ns.stock.placeOrder("ECP", 10, 400, OrderType.LimitBuy, PositionType.Short)).toBe(true);
        expect(ns.stock.placeOrder("ECP", 10, 400, OrderType.StopBuy, PositionType.Long)).toBe(true);
        expect(ns.stock.placeOrder("ECP", 10, 600, OrderType.StopBuy, PositionType.Short)).toBe(true);

        // Re-process on a subsequent tick as well
        const refs = { stockMarket: StockMarket, symbolToStockMap: SymbolToStockMap };
        processOrders(ecp, OrderType.LimitBuy, PositionType.Long, refs);
        processOrders(ecp, OrderType.LimitBuy, PositionType.Short, refs);
        processOrders(ecp, OrderType.StopBuy, PositionType.Long, refs);
        processOrders(ecp, OrderType.StopBuy, PositionType.Short, refs);

        expect(StockMarket.Orders["ECP"]).toHaveLength(4);
        expect(ecp.playerShares).toBe(0);
        expect(ecp.playerAvgPx).toBe(0);
        expect(ecp.playerShortShares).toBe(0);
        expect(ecp.playerAvgShortPx).toBe(0);
        expect(loseMoneySpy).not.toHaveBeenCalled();
        expect(Player.moneySourceA.stock).toBe(0);
        expect(Player.moneySourceB.stock).toBe(0);
      },
    );
  });

  describe("5. StockMarket UI (<InfoAndPurchases />) purchase button affordability parity", () => {
    function renderInfoAndPurchases(rerender: () => void): HTMLDivElement {
      if (!testTheme) {
        throw new Error("Test theme not initialized");
      }
      const theme = testTheme;
      if (container) {
        act(() => {
          if (container) {
            ReactDOM.unmountComponentAtNode(container);
          }
        });
        container.remove();
      }
      container = document.createElement("div");
      document.body.appendChild(container);
      const target = container;
      act(() => {
        ReactDOM.render(
          React.createElement(ThemeProvider, { theme }, React.createElement(InfoAndPurchases, { rerender })),
          target,
        );
      });
      return target;
    }

    test("UI disables and blocks all 4 purchase buttons when Player.money = NaN", () => {
      const consoleErrorSpy = jest.spyOn(console, "error");
      const rerender = jest.fn();
      const loseMoneySpy = jest.spyOn(Player, "loseMoney");
      Player.money = Number.NaN;

      // WSE + TIX unowned
      const root1 = renderInfoAndPurchases(rerender);
      const wseBtn = findButtonByText(root1, "Buy WSE Account");
      const tixBtn = findButtonByText(root1, "Buy Trade Information eXchange (TIX) API Access");
      expect(wseBtn.disabled).toBe(true);
      expect(tixBtn.disabled).toBe(true);
      for (const btn of [wseBtn, tixBtn]) {
        const costSpan = Array.from(btn.querySelectorAll("span")).find((el) => (el.textContent ?? "").includes("$"));
        expect(costSpan).toBeDefined();
        expect(costSpan?.className ?? "").not.toContain("-money");
      }
      act(() => {
        wseBtn.click();
        tixBtn.click();
      });
      expect(Player.hasWseAccount).toBe(false);
      expect(Player.hasTixApiAccess).toBe(false);
      expect(isStockMarketInitialized()).toBe(false);

      // Unlock prerequisites, test 4S UI + 4S TIX buttons under NaN money
      Player.hasWseAccount = true;
      Player.hasTixApiAccess = true;
      const root2 = renderInfoAndPurchases(rerender);
      const fourSBtn = findButtonByText(root2, "Buy 4S Market Data Access");
      const fourSTixBtn = findButtonByText(root2, "Buy 4S Market Data TIX API Access");
      expect(fourSBtn.disabled).toBe(true);
      expect(fourSTixBtn.disabled).toBe(true);
      act(() => {
        fourSBtn.click();
        fourSTixBtn.click();
      });
      expect(Player.has4SData).toBe(false);
      expect(Player.has4SDataTixApi).toBe(false);
      expect(rerender).not.toHaveBeenCalled();
      expect(loseMoneySpy).not.toHaveBeenCalled();
      expect(consoleErrorSpy).not.toHaveBeenCalled();
    });

    test.each([Number.NaN, -1, -Infinity, Infinity])(
      "UI disables and blocks 4S purchase buttons without console.error or raw Player.canAfford(corruptCost) when cost multiplier is %p",
      (badMult: number) => {
        const consoleErrorSpy = jest.spyOn(console, "error");
        const canAffordSpy = jest.spyOn(Player, "canAfford");
        const rerender = jest.fn();
        const loseMoneySpy = jest.spyOn(Player, "loseMoney");
        Player.hasWseAccount = true;
        Player.hasTixApiAccess = true;
        currentNodeMults.FourSigmaMarketDataCost = badMult;
        currentNodeMults.FourSigmaMarketDataApiCost = badMult;

        for (const money of [1e15, Infinity]) {
          Player.money = money;
          const root = renderInfoAndPurchases(rerender);
          const fourSBtn = findButtonByText(root, "Buy 4S Market Data Access");
          const fourSTixBtn = findButtonByText(root, "Buy 4S Market Data TIX API Access");
          expect(fourSBtn.disabled).toBe(true);
          expect(fourSTixBtn.disabled).toBe(true);
          for (const btn of [fourSBtn, fourSTixBtn]) {
            const costSpan = Array.from(btn.querySelectorAll("span")).find((el) =>
              (el.textContent ?? "").includes("$"),
            );
            expect(costSpan).toBeDefined();
            expect(costSpan?.className ?? "").not.toContain("-money");
          }
          act(() => {
            fourSBtn.click();
            fourSTixBtn.click();
          });
          expect(Player.has4SData).toBe(false);
          expect(Player.has4SDataTixApi).toBe(false);
          expect(Player.money).toBe(money);
        }

        // Player.canAfford must never be invoked with a non-finite or negative cost
        for (const [calledCost] of canAffordSpy.mock.calls) {
          expect(Number.isFinite(calledCost) && calledCost >= 0).toBe(true);
        }
        expect(consoleErrorSpy).not.toHaveBeenCalled();
        expect(rerender).not.toHaveBeenCalled();
        expect(loseMoneySpy).not.toHaveBeenCalled();
      },
    );

    test("UI disables and blocks all 4 purchase buttons when Player.money is non-number corrupt string", () => {
      const consoleErrorSpy = jest.spyOn(console, "error");
      const rerender = jest.fn();
      const loseMoneySpy = jest.spyOn(Player, "loseMoney");
      Reflect.set(Player, "money", "1e20");

      const root1 = renderInfoAndPurchases(rerender);
      const wseBtn = findButtonByText(root1, "Buy WSE Account");
      const tixBtn = findButtonByText(root1, "Buy Trade Information eXchange (TIX) API Access");
      expect(wseBtn.disabled).toBe(true);
      expect(tixBtn.disabled).toBe(true);
      for (const btn of [wseBtn, tixBtn]) {
        const costSpan = Array.from(btn.querySelectorAll("span")).find((el) => (el.textContent ?? "").includes("$"));
        expect(costSpan).toBeDefined();
        expect(costSpan?.className ?? "").not.toContain("-money");
      }
      act(() => {
        wseBtn.click();
        tixBtn.click();
      });
      expect(Player.hasWseAccount).toBe(false);
      expect(Player.hasTixApiAccess).toBe(false);
      expect(isStockMarketInitialized()).toBe(false);

      Player.hasWseAccount = true;
      Player.hasTixApiAccess = true;
      const root2 = renderInfoAndPurchases(rerender);
      const fourSBtn = findButtonByText(root2, "Buy 4S Market Data Access");
      const fourSTixBtn = findButtonByText(root2, "Buy 4S Market Data TIX API Access");
      expect(fourSBtn.disabled).toBe(true);
      expect(fourSTixBtn.disabled).toBe(true);
      act(() => {
        fourSBtn.click();
        fourSTixBtn.click();
      });
      expect(Player.has4SData).toBe(false);
      expect(Player.has4SDataTixApi).toBe(false);
      expect(rerender).not.toHaveBeenCalled();
      expect(loseMoneySpy).not.toHaveBeenCalled();
      expect(consoleErrorSpy).not.toHaveBeenCalled();
    });

    test("UI click handlers still reject stale-rendered clicks if Player.money becomes NaN or cost mult corrupts before click", () => {
      const rerender = jest.fn();
      const loseMoneySpy = jest.spyOn(Player, "loseMoney");

      // Render WSE + TIX enabled with valid money, then corrupt Player.money to NaN before click
      Player.money = 1e15;
      const root1 = renderInfoAndPurchases(rerender);
      const wseBtn = findButtonByText(root1, "Buy WSE Account");
      const tixBtn = findButtonByText(root1, "Buy Trade Information eXchange (TIX) API Access");
      expect(wseBtn.disabled).toBe(false);
      expect(tixBtn.disabled).toBe(false);
      const wseCostSpan = Array.from(wseBtn.querySelectorAll("span")).find((el) =>
        (el.textContent ?? "").includes("$"),
      );
      expect(wseCostSpan?.className ?? "").toContain("-money");

      Player.money = Number.NaN;
      act(() => {
        wseBtn.click();
        tixBtn.click();
      });
      expect(Player.hasWseAccount).toBe(false);
      expect(Player.hasTixApiAccess).toBe(false);
      expect(isStockMarketInitialized()).toBe(false);

      // Render 4S + 4S TIX enabled with valid money, then corrupt cost mult to -1 / NaN / Infinity before click
      Player.hasWseAccount = true;
      Player.hasTixApiAccess = true;
      for (const badMult of [-1, Number.NaN, -Infinity, Infinity]) {
        currentNodeMults.FourSigmaMarketDataCost = 1;
        currentNodeMults.FourSigmaMarketDataApiCost = 1;
        Player.money = Infinity;
        const root2 = renderInfoAndPurchases(rerender);
        const fourSBtn = findButtonByText(root2, "Buy 4S Market Data Access");
        const fourSTixBtn = findButtonByText(root2, "Buy 4S Market Data TIX API Access");
        expect(fourSBtn.disabled).toBe(false);
        expect(fourSTixBtn.disabled).toBe(false);

        currentNodeMults.FourSigmaMarketDataCost = badMult;
        currentNodeMults.FourSigmaMarketDataApiCost = badMult;
        act(() => {
          fourSBtn.click();
          fourSTixBtn.click();
        });
        expect(Player.has4SData).toBe(false);
        expect(Player.has4SDataTixApi).toBe(false);
        expect(Player.money).toBe(Infinity);
      }

      expect(rerender).not.toHaveBeenCalled();
      expect(loseMoneySpy).not.toHaveBeenCalled();
    });

    test("UI enables and executes all 4 purchase buttons with valid sufficient money", () => {
      const rerender = jest.fn();
      const totalExpectedCost =
        StockMarketConstants.WseAccountCost +
        StockMarketConstants.TixApiCost +
        getStockMarket4SDataCost() +
        getStockMarket4STixApiCost();
      Player.money = totalExpectedCost;

      const root1 = renderInfoAndPurchases(rerender);
      const wseBtn = findButtonByText(root1, "Buy WSE Account");
      const tixBtn = findButtonByText(root1, "Buy Trade Information eXchange (TIX) API Access");
      expect(wseBtn.disabled).toBe(false);
      expect(tixBtn.disabled).toBe(false);
      const wseCostSpan = Array.from(wseBtn.querySelectorAll("span")).find((el) =>
        (el.textContent ?? "").includes("$"),
      );
      expect(wseCostSpan?.className ?? "").toContain("-money");
      act(() => {
        wseBtn.click();
        tixBtn.click();
      });
      expect(Player.hasWseAccount).toBe(true);
      expect(Player.hasTixApiAccess).toBe(true);
      expect(isStockMarketInitialized()).toBe(true);

      const root2 = renderInfoAndPurchases(rerender);
      const fourSBtn = findButtonByText(root2, "Buy 4S Market Data Access");
      const fourSTixBtn = findButtonByText(root2, "Buy 4S Market Data TIX API Access");
      expect(fourSBtn.disabled).toBe(false);
      expect(fourSTixBtn.disabled).toBe(false);
      act(() => {
        fourSBtn.click();
        fourSTixBtn.click();
      });
      expect(Player.has4SData).toBe(true);
      expect(Player.has4SDataTixApi).toBe(true);
      expect(Player.money).toBe(0);
      expect(rerender).toHaveBeenCalledTimes(4);
    });
  });

  describe("6. Vanilla behavior preservation (exact boundaries, BitNode mults, Infinity money, idempotency)", () => {
    test("exact cost - 1 fails and exact cost succeeds across all 4 ns.stock.purchase* APIs with BitNode multipliers", () => {
      const ns = getNS();
      currentNodeMults.FourSigmaMarketDataCost = 5;
      currentNodeMults.FourSigmaMarketDataApiCost = 4;

      // WSE Account
      const wseCost = getStockMarketWseCost();
      Player.money = wseCost - 1;
      expect(ns.stock.purchaseWseAccount()).toBe(false);
      expect(Player.hasWseAccount).toBe(false);
      expect(isStockMarketInitialized()).toBe(false);
      expect(Player.money).toBe(wseCost - 1);

      Player.money = wseCost;
      expect(ns.stock.purchaseWseAccount()).toBe(true);
      expect(Player.hasWseAccount).toBe(true);
      expect(isStockMarketInitialized()).toBe(true);
      expect(Player.money).toBe(0);

      // TIX API
      const tixCost = getStockMarketTixApiCost();
      Player.money = tixCost - 1;
      expect(ns.stock.purchaseTixApi()).toBe(false);
      expect(Player.hasTixApiAccess).toBe(false);
      expect(Player.money).toBe(tixCost - 1);

      Player.money = tixCost;
      expect(ns.stock.purchaseTixApi()).toBe(true);
      expect(Player.hasTixApiAccess).toBe(true);
      expect(Player.money).toBe(0);

      // 4S Market Data (with 5x BitNode multiplier)
      const fourSCost = getStockMarket4SDataCost();
      expect(fourSCost).toBe(StockMarketConstants.MarketData4SCost * 5);
      Player.money = fourSCost - 1;
      expect(ns.stock.purchase4SMarketData()).toBe(false);
      expect(Player.has4SData).toBe(false);
      expect(Player.money).toBe(fourSCost - 1);

      Player.money = fourSCost;
      expect(ns.stock.purchase4SMarketData()).toBe(true);
      expect(Player.has4SData).toBe(true);
      expect(Player.money).toBe(0);

      // 4S Market Data TIX API (with 4x BitNode multiplier)
      const fourSTixCost = getStockMarket4STixApiCost();
      expect(fourSTixCost).toBe(StockMarketConstants.MarketDataTixApi4SCost * 4);
      Player.money = fourSTixCost - 1;
      expect(ns.stock.purchase4SMarketDataTixApi()).toBe(false);
      expect(Player.has4SDataTixApi).toBe(false);
      expect(Player.money).toBe(fourSTixCost - 1);

      Player.money = fourSTixCost;
      expect(ns.stock.purchase4SMarketDataTixApi()).toBe(true);
      expect(Player.has4SDataTixApi).toBe(true);
      expect(Player.money).toBe(0);

      const expectedTotalSpent = -(wseCost + tixCost + fourSCost + fourSTixCost);
      expect(Player.moneySourceA.stock).toBe(expectedTotalSpent);
      expect(Player.moneySourceB.stock).toBe(expectedTotalSpent);
      expect(StockMarket["ECorp"]).toBeDefined();
    });

    test("already-owned purchases remain idempotent and return true without charging even if Player.money is 0 or NaN", () => {
      const ns = getNS();
      const loseMoneySpy = jest.spyOn(Player, "loseMoney");
      Player.hasWseAccount = true;
      Player.hasTixApiAccess = true;
      Player.has4SData = true;
      Player.has4SDataTixApi = true;

      for (const money of [0, Number.NaN]) {
        Player.money = money;
        expect(ns.stock.purchaseWseAccount()).toBe(true);
        expect(ns.stock.purchaseTixApi()).toBe(true);
        expect(ns.stock.purchase4SMarketData()).toBe(true);
        expect(ns.stock.purchase4SMarketDataTixApi()).toBe(true);
      }

      expect(loseMoneySpy).not.toHaveBeenCalled();
    });

    test("Player.money = Infinity succeeds for all 4 finite-cost purchases and preserves Infinity", () => {
      const ns = getNS();
      Player.money = Infinity;

      expect(ns.stock.purchaseWseAccount()).toBe(true);
      expect(ns.stock.purchaseTixApi()).toBe(true);
      expect(ns.stock.purchase4SMarketData()).toBe(true);
      expect(ns.stock.purchase4SMarketDataTixApi()).toBe(true);
      expect(Player.hasWseAccount).toBe(true);
      expect(Player.hasTixApiAccess).toBe(true);
      expect(Player.has4SData).toBe(true);
      expect(Player.has4SDataTixApi).toBe(true);
      expect(Player.money).toBe(Infinity);
    });

    test("prerequisites and disable4SData guards remain intact even when Player.money = NaN", () => {
      const ns = getNS();
      Player.money = Number.NaN;

      // Missing WSE returns false on purchase4SMarketData
      expect(ns.stock.purchase4SMarketData()).toBe(false);
      // Missing TIX throws on purchase4SMarketDataTixApi
      expect(() => ns.stock.purchase4SMarketDataTixApi()).toThrow("You don't have TIX API Access");

      // disable4SData blocks even with valid finite money
      Player.hasWseAccount = true;
      Player.hasTixApiAccess = true;
      Player.bitNodeOptions.disable4SData = true;
      Player.money = 1e15;
      expect(ns.stock.purchase4SMarketData()).toBe(false);
      expect(ns.stock.purchase4SMarketDataTixApi()).toBe(false);
      expect(Player.has4SData).toBe(false);
      expect(Player.has4SDataTixApi).toBe(false);
      expect(Player.money).toBe(1e15);
    });
  });
});
