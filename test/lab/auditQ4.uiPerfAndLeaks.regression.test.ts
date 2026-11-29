import React from "react";
import ReactDOM from "react-dom";
import { act, Simulate } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { TTheme } from "../../src/Themes/ui/Theme";
import { Player } from "@player";
import { GameCycleEvents } from "../../src/GameCycleEvents";
import { initStockMarket, StockMarket } from "../../src/StockMarket/StockMarket";
import { StockMarketConstants } from "../../src/StockMarket/data/Constants";
import { StockMarketRoot } from "../../src/StockMarket/ui/StockMarketRoot";
import { PriceHistoryChart } from "../../src/StockMarket/ui/PriceHistoryChart";
import { Stock } from "../../src/StockMarket/Stock";
import { ServerDetailsModal } from "../../src/DarkNet/ui/ServerDetailsModal";
import { BBCabinetRoot } from "../../src/Arcade/ui/BBCabinet";
import { Overview } from "../../src/ui/React/Overview";
import { ShareOption } from "../../src/Faction/ui/ShareOption";
import { calculateCurrentShareBonus, pendingUIShareJobIds, ShareBonusTime } from "../../src/NetworkShare/Share";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { resetDarknetFlags, setDarknetFlag } from "../../src/DarkNet/DarknetFeatureFlags";
import { addStockPromotion } from "../../src/DarkNet/api/DarknetStateApi";
import { getDarkscapeNavigator } from "../../src/DarkNet/effects/effects";
import { prestigeDarknetState } from "../../src/DarkNet/models/DarknetStateStore";
import * as darknetNetworkUtils from "../../src/DarkNet/utils/darknetNetworkUtils";
import { getDarknetServerOrThrow } from "../../src/DarkNet/utils/darknetServerUtils";
import {
  fixDoImportIssue,
  getFirstDarknetServerAdjacentToDarkWeb,
  initGameEnvironment,
  setupBasicTestingEnvironment,
} from "../jest/Utilities";
import { prestigeAugmentation } from "../../src/Prestige";
import { Page, Router } from "../../src/ui/Router";

fixDoImportIssue();

function withTheme(node: React.ReactElement): React.ReactElement {
  return React.createElement(TTheme, null, node);
}

describe("Audit Wave Q4 — High-Frequency UI Re-render Frame-Drop & Listener/Timer Leaks", () => {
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
    resetDarknetFlags();
    setupBasicTestingEnvironment();
    prestigeDarknetState(true);
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    resetDarknetFlags();
    clearDarknet();
    prestigeDarknetState(true);
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test("Q4-1: StockMarketRoot skips idle 5Hz GameCycleEvents re-renders and PriceHistoryChart does not add a duplicate 5Hz subscription", () => {
    Player.hasWseAccount = true;
    Player.hasTixApiAccess = true;
    Player.has4SData = true;
    Player.has4SDataTixApi = true;
    Player.money = 1e12;
    initStockMarket();

    const firstStock = Object.values(StockMarket).find((v): v is Stock => v instanceof Stock);
    if (!firstStock) {
      throw new Error("Expected initialized StockMarket stocks");
    }

    let stockRootRenders = 0;
    act(() => {
      ReactDOM.render(
        withTheme(
          React.createElement(
            React.Profiler,
            {
              id: "stock-root",
              onRender: () => {
                stockRootRenders++;
              },
            },
            React.createElement(StockMarketRoot, { stockMarket: StockMarket }),
          ),
        ),
        host,
      );
    });
    const baselineRootRenders = stockRootRenders;
    expect(baselineRootRenders).toBeGreaterThanOrEqual(1);

    // Emit 20 separate 5Hz GameCycleEvents frames (including passive Player.money drift that doesn't change upgrade affordability)
    for (let i = 0; i < 20; i++) {
      act(() => {
        Player.money += 100;
        GameCycleEvents.emit();
      });
    }
    expect(stockRootRenders).toBe(baselineRootRenders);

    // When StockMarket.lastUpdate / price changes (actual market tick), StockMarketRoot MUST re-render once
    act(() => {
      StockMarket.lastUpdate += 4000;
      firstStock.price += 5;
      GameCycleEvents.emit();
    });
    expect(stockRootRenders).toBe(baselineRootRenders + 1);

    // PriceHistoryChart must NOT subscribe to GameCycleEvents independently
    const chartHost = document.createElement("div");
    document.body.appendChild(chartHost);
    let chartRenders = 0;
    try {
      act(() => {
        ReactDOM.render(
          withTheme(
            React.createElement(
              React.Profiler,
              {
                id: "price-chart",
                onRender: () => {
                  chartRenders++;
                },
              },
              React.createElement(PriceHistoryChart, { stock: firstStock }),
            ),
          ),
          chartHost,
        );
      });
      const baselineChartRenders = chartRenders;
      expect(baselineChartRenders).toBeGreaterThanOrEqual(1);

      act(() => {
        for (let i = 0; i < 10; i++) {
          GameCycleEvents.emit();
        }
      });
      expect(chartRenders).toBe(baselineChartRenders);
    } finally {
      act(() => {
        ReactDOM.unmountComponentAtNode(chartHost);
      });
      chartHost.remove();
    }
  });

  test("Q4-1b: StockMarketRoot re-renders immediately on Darknet volatility boost, otlkMag/lastPrice changes, and commission affordability threshold", () => {
    Player.hasWseAccount = true;
    Player.hasTixApiAccess = true;
    Player.has4SData = true;
    Player.has4SDataTixApi = true;
    Player.money = StockMarketConstants.StockMarketCommission - 10;
    initStockMarket();

    const firstStock = Object.values(StockMarket).find((v): v is Stock => v instanceof Stock);
    if (!firstStock) {
      throw new Error("Expected initialized StockMarket stocks");
    }
    firstStock.b = true;
    firstStock.otlkMag = 5;
    firstStock.lastPrice = firstStock.price;

    let renders = 0;
    act(() => {
      ReactDOM.render(
        withTheme(
          React.createElement(
            React.Profiler,
            {
              id: "stock-root-freshness",
              onRender: () => {
                renders++;
              },
            },
            React.createElement(StockMarketRoot, { stockMarket: StockMarket }),
          ),
        ),
        host,
      );
    });
    let expectedRenders = renders;

    // 1. Darknet promoteStock increases 4S displayed volatility without changing StockMarket.lastUpdate or stock.mv
    act(() => {
      addStockPromotion(firstStock.symbol, 1000);
      GameCycleEvents.emit();
    });
    expect(renders).toBe(expectedRenders + 1);
    expectedRenders = renders;

    // 2. Forecast magnitude (otlkMag) change without flipping stock.b must re-render
    act(() => {
      firstStock.otlkMag = 35;
      GameCycleEvents.emit();
    });
    expect(renders).toBe(expectedRenders + 1);
    expectedRenders = renders;

    // 3. lastPrice delta change (price color green/secondary/red) without changing stock.price must re-render
    act(() => {
      firstStock.lastPrice = firstStock.price + 10;
      GameCycleEvents.emit();
    });
    expect(renders).toBe(expectedRenders + 1);
    expectedRenders = renders;

    // 4. Crossing StockMarketCommission ($100k) when all 4 upgrades are already owned must re-render commission affordability color
    act(() => {
      Player.money = StockMarketConstants.StockMarketCommission + 10;
      GameCycleEvents.emit();
    });
    expect(renders).toBe(expectedRenders + 1);
  });

  test("Q4-2: ServerDetailsModal does not re-render on 5Hz ticks when closed and uses single-BFS status computation when multiple relay flags are enabled", () => {
    getDarkscapeNavigator();
    const r1 = getDarknetServerOrThrow(getFirstDarknetServerAdjacentToDarkWeb());
    r1.hasAdminRights = true;
    r1.hasStasisLink = true;
    r1.blockedRam = 4;

    setDarknetFlag("darknetSignalRelay", true);
    setDarknetFlag("darknetRelayPhishingBoost", true);
    setDarknetFlag("darknetRelayRamReallocBoost", true);
    setDarknetFlag("darknetRelayStockPromoBoost", true);
    setDarknetFlag("darknetRelayStasisAccel", true);
    setDarknetFlag("darknetRelayHeartbleedBoost", true);
    setDarknetFlag("darknetRelayStormShield", true);
    setDarknetFlag("darknetRelayLabyrinthBoost", true);

    let modalRenders = 0;
    const buildMapSpy = jest.spyOn(darknetNetworkUtils, "buildDarknetTopologyNodeMap");
    const statusSpy = jest.spyOn(darknetNetworkUtils, "computeDarknetRelayStatus");

    // 1. Mounted with open={false}: 10 idle 5Hz GameCycleEvents must cause 0 re-renders & 0 topology scans
    act(() => {
      ReactDOM.render(
        withTheme(
          React.createElement(
            React.Profiler,
            {
              id: "server-modal",
              onRender: () => {
                modalRenders++;
              },
            },
            React.createElement(ServerDetailsModal, { open: false, onClose: () => {}, server: r1, classes: {} }),
          ),
        ),
        host,
      );
    });
    const baselineModalRenders = modalRenders;
    expect(buildMapSpy).toHaveBeenCalledTimes(0);

    act(() => {
      for (let i = 0; i < 10; i++) {
        GameCycleEvents.emit();
      }
    });
    expect(modalRenders).toBe(baselineModalRenders);
    expect(buildMapSpy).toHaveBeenCalledTimes(0);

    // 2. When opened with multiple relay flags ON, computeDarknetRelayStatus performs a single unified BFS
    act(() => {
      ReactDOM.render(
        withTheme(
          React.createElement(
            React.Profiler,
            {
              id: "server-modal",
              onRender: () => {
                modalRenders++;
              },
            },
            React.createElement(ServerDetailsModal, { open: true, onClose: () => {}, server: r1, classes: {} }),
          ),
        ),
        host,
      );
    });
    expect(statusSpy).toHaveBeenCalledTimes(1);
    expect(buildMapSpy).toHaveBeenCalledTimes(1);
  });

  test("Q4-3: BBCabinetRoot attaches its window message listener once and removes it cleanly on unmount", () => {
    const addSpy = jest.spyOn(window, "addEventListener");
    const removeSpy = jest.spyOn(window, "removeEventListener");

    act(() => {
      ReactDOM.render(React.createElement(BBCabinetRoot), host);
    });
    const addedAfterMount = addSpy.mock.calls.filter(([type]) => type === "message").length;
    expect(addedAfterMount).toBe(1);

    act(() => {
      ReactDOM.render(React.createElement(BBCabinetRoot), host);
    });
    const addedAfterRerender = addSpy.mock.calls.filter(([type]) => type === "message").length;
    expect(addedAfterRerender).toBe(1);

    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    const removedAfterUnmount = removeSpy.mock.calls.filter(([type]) => type === "message").length;
    expect(removedAfterUnmount).toBe(1);
  });

  test("Q4-4: Overview cancels debounced fakeDrag timer on unmount so synthetic mouse events never fire post-unmount", () => {
    jest.useFakeTimers();
    jest.spyOn(Router, "page").mockReturnValue(Page.Terminal);
    const clearTimeoutSpy = jest.spyOn(globalThis, "clearTimeout");
    const docDispatchSpy = jest.spyOn(document, "dispatchEvent");

    const overviewProps: Parameters<typeof Overview>[0] = {
      mode: "overview",
      children: () => React.createElement("div", null, "body"),
    };
    act(() => {
      ReactDOM.render(withTheme(React.createElement(Overview, overviewProps)), host);
    });

    clearTimeoutSpy.mockClear();
    act(() => {
      window.dispatchEvent(new Event("resize"));
      ReactDOM.unmountComponentAtNode(host);
    });
    // Unmount must explicitly cancel the pending lodash debounced fakeDrag timer via clearTimeout
    expect(clearTimeoutSpy).toHaveBeenCalled();

    docDispatchSpy.mockClear();
    act(() => {
      jest.advanceTimersByTime(250);
    });
    const mouseMoves = docDispatchSpy.mock.calls.filter(([ev]) => ev.type === "mousemove");
    expect(mouseMoves).toHaveLength(0);
  });

  test("Q4-5: ShareOption does not double-subscribe to 5Hz ticks, removes completed jobIds, and cancels pending timers on prestige", () => {
    jest.useFakeTimers();
    pendingUIShareJobIds.length = 0;

    const parentRerender = jest.fn();
    let shareRenders = 0;

    act(() => {
      ReactDOM.render(
        withTheme(
          React.createElement(
            React.Profiler,
            {
              id: "share-option",
              onRender: () => {
                shareRenders++;
              },
            },
            React.createElement(ShareOption, { rerender: parentRerender }),
          ),
        ),
        host,
      );
    });
    const baselineShareRenders = shareRenders;
    expect(baselineShareRenders).toBeGreaterThanOrEqual(1);

    act(() => {
      for (let i = 0; i < 10; i++) {
        GameCycleEvents.emit();
      }
    });
    expect(shareRenders).toBe(baselineShareRenders);

    const input = host.querySelector("input");
    const shareBtn = Array.from(host.querySelectorAll("button")).find((b) => /share/i.test(b.textContent ?? ""));
    if (!input || !shareBtn) {
      throw new Error("Expected RAM input and Share button in ShareOption");
    }

    act(() => {
      input.value = "4";
      Simulate.change(input);
    });
    act(() => {
      shareBtn.click();
    });
    expect(pendingUIShareJobIds).toHaveLength(1);
    expect(calculateCurrentShareBonus()).toBeGreaterThan(1);

    act(() => {
      jest.advanceTimersByTime(ShareBonusTime + 50);
    });
    expect(pendingUIShareJobIds).toHaveLength(0);
    expect(calculateCurrentShareBonus()).toBe(1);

    parentRerender.mockClear();
    act(() => {
      shareBtn.click();
    });
    expect(pendingUIShareJobIds).toHaveLength(1);
    parentRerender.mockClear();

    act(() => {
      ReactDOM.unmountComponentAtNode(host);
      prestigeAugmentation();
    });
    expect(pendingUIShareJobIds).toHaveLength(0);
    expect(calculateCurrentShareBonus()).toBe(1);

    act(() => {
      jest.advanceTimersByTime(ShareBonusTime + 50);
    });
    expect(parentRerender).not.toHaveBeenCalled();
  });
});
