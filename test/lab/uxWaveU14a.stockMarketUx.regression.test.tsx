import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { OrderType, PositionType } from "@enums";
import { Player } from "@player";
import { Settings } from "../../src/Settings/Settings";
import { StockMarketConstants } from "../../src/StockMarket/data/Constants";
import { Order } from "../../src/StockMarket/Order";
import { Stock } from "../../src/StockMarket/Stock";
import {
  deleteStockMarket,
  initStockMarket,
  placeOrder,
  StockMarket,
  SymbolToStockMap,
} from "../../src/StockMarket/StockMarket";
import { getSellTransactionGain } from "../../src/StockMarket/StockMarketHelpers";
import {
  computeStockMarketGuidance,
  computeStockPositionSummary,
  getTradeCommissionWarning,
  isStockGuideDismissed,
  resetStockGuideDismissal,
} from "../../src/StockMarket/stockGuidance";
import { InfoAndPurchases } from "../../src/StockMarket/ui/InfoAndPurchases";
import { PlaceOrderModal } from "../../src/StockMarket/ui/PlaceOrderModal";
import { StockMarketRoot } from "../../src/StockMarket/ui/StockMarketRoot";
import { StockTicker } from "../../src/StockMarket/ui/StockTicker";
import { StockTickerHeaderText } from "../../src/StockMarket/ui/StockTickerHeaderText";
import { StockTickerOrderList } from "../../src/StockMarket/ui/StockTickerOrderList";
import { StockTickerPositionText } from "../../src/StockMarket/ui/StockTickerPositionText";
import { StockTickers } from "../../src/StockMarket/ui/StockTickers";
import { TTheme } from "../../src/Themes/ui/Theme";
import { formatMoney } from "../../src/ui/formatNumber";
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

function getStockOrThrow(symbol: string): Stock {
  const stock = SymbolToStockMap[symbol];
  if (!(stock instanceof Stock)) {
    throw new Error(`Expected stock '${symbol}'`);
  }
  return stock;
}

describe("Wave U14-A — Stock Market First-Time Onboarding, Commission/Spread Safety, Portfolio Summary, Search/Filter & Order UX", () => {
  let host: HTMLDivElement;
  let origSuppressTixPopup: boolean;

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
    origSuppressTixPopup = Settings.SuppressTIXPopup;
    Settings.SuppressTIXPopup = true;
    resetStockGuideDismissal();
    deleteStockMarket();
    initStockMarket();
    Player.sourceFiles.clear();
    Player.bitNodeOptions.sourceFileOverrides.clear();
    Player.bitNodeN = 1;
    Player.bitNodeOptions.disable4SData = false;
    Player.hasWseAccount = true;
    Player.hasTixApiAccess = false;
    Player.has4SData = false;
    Player.has4SDataTixApi = false;
    Player.money = 5e8;
    host = document.createElement("div");
    document.body.appendChild(host);
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    Settings.SuppressTIXPopup = origSuppressTixPopup;
    resetStockGuideDismissal();
    deleteStockMarket();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test("U14A-1: stockGuidance matches getSellTransactionGain 1:1 on Long & Short legs, flags tiny positions & commission warnings, handles NaN/Infinity, auto-collapses, and enforces zero spoilers", () => {
    const ecp = getStockOrThrow("ECP");
    ecp.changePrice(1000);
    ecp.spreadPerc = 1; // ask = 1010, bid = 990
    ecp.playerShares = 1000;
    ecp.playerAvgPx = 900; // costBasis = 900k, bid gross = 990k, netLiq = 890k
    ecp.playerShortShares = 500;
    ecp.playerAvgShortPx = 1200; // costBasis = 600k, short gross = 600k + (1200-1010)*500 = 695k, netLiq = 595k

    const summary = computeStockPositionSummary(ecp);
    const engineLongGain = getSellTransactionGain(ecp, 1000, PositionType.Long);
    const engineShortGain = getSellTransactionGain(ecp, 500, PositionType.Short);
    expect(engineLongGain).not.toBeNull();
    expect(engineShortGain).not.toBeNull();
    expect(summary.openLegs).toBe(2);
    expect(summary.longNetLiquidation).toBeCloseTo(engineLongGain as number, 6);
    expect(summary.shortNetLiquidation).toBeCloseTo(engineShortGain as number, 6);
    expect(summary.totalNetLiquidation).toBeCloseTo((engineLongGain as number) + (engineShortGain as number), 6);
    expect(summary.totalCostBasis).toBe(1_500_000);
    expect(summary.hasTinyLeg).toBe(false);

    // Trade commission warnings (loss < $100k, exact $100k break-even, high fee >5%, normal <=5%)
    const lossWarn = getTradeCommissionWarning(50, 1000, true); // $50k gross < $100k commission
    expect(lossWarn?.severity).toBe("error");
    expect(lossWarn?.netProceeds).toBe(-50_000);
    expect(lossWarn?.message).toContain("Net cash loss");

    const breakEvenWarn = getTradeCommissionWarning(100, 1000, true); // $100k gross === $100k commission
    expect(breakEvenWarn?.severity).toBe("error");
    expect(breakEvenWarn?.netProceeds).toBe(0);
    expect(breakEvenWarn?.message).toContain("$0 net proceeds");
    expect(breakEvenWarn?.message).not.toContain("Net cash loss");

    const highFeeWarn = getTradeCommissionWarning(1000, 1000, false); // $1M gross -> 10% commission > 5%
    expect(highFeeWarn?.severity).toBe("warning");
    expect(highFeeWarn?.message).toContain("10.0%");
    expect(getTradeCommissionWarning(5000, 1000, false)).toBeNull(); // $5M gross -> 2% <= 5%
    expect(getTradeCommissionWarning(Number.NaN, 1000, true)).toBeNull();
    expect(getTradeCommissionWarning(0, 1000, true)).toBeNull();

    // Stock with BOTH tiny Long + tiny Short legs counts as 2 tiny open legs!
    const mgcp = getStockOrThrow("MGCP");
    mgcp.changePrice(1000);
    mgcp.spreadPerc = 0;
    mgcp.playerShares = 50; // $50k <= $100k
    mgcp.playerAvgPx = 1000;
    mgcp.playerShortShares = 50; // $50k <= $100k
    mgcp.playerAvgShortPx = 1000;
    expect(computeStockPositionSummary(mgcp).tinyLegs).toBe(2);

    const bn1Guidance = computeStockMarketGuidance([ecp, mgcp], StockMarket.Orders, {
      hasWseAccount: true,
      hasTixApiAccess: false,
      has4SData: false,
      has4SDataTixApi: false,
      disable4SData: false,
      canShort: false,
      canPlaceOrders: false,
      playerMoney: 500_000,
    });
    expect(bn1Guidance.heldPositionsCount).toBe(2);
    expect(bn1Guidance.tinyPositionsCount).toBe(2);
    const tinyAlert = bn1Guidance.alerts.find((a) => a.id === "tiny-positions");
    expect(tinyAlert?.critical).toBe(true);
    expect(tinyAlert?.severity).toBe("error");
    expect(tinyAlert?.message).toContain("2 open position legs are worth $100k or less");
    expect(tinyAlert?.message).toContain("yield $0 or lose cash");
    expect(bn1Guidance.autoCollapsed).toBe(false);

    // Strict zero-spoiler audit in BN1 (!canShort, !canPlaceOrders)
    const bn1Copy = [
      ...bn1Guidance.alerts.map((a) => a.message),
      ...bn1Guidance.coreLoopSteps.map((s) => `${s.title} ${s.detail}`),
    ].join("\n");
    for (const forbidden of [
      "BitNode",
      "Source-File",
      "BN8",
      "SF8",
      "Intelligence",
      "Darknet",
      "Sleeve",
      "Corporation",
      "Bladeburner",
      "Short",
      "Limit",
      "Stop",
    ]) {
      expect(bn1Copy).not.toContain(forbidden);
    }

    // With canShort & canPlaceOrders unlocked, step 3 mentions Shorting and Limit/Stop
    const bn8Guidance = computeStockMarketGuidance([ecp], StockMarket.Orders, {
      hasWseAccount: true,
      hasTixApiAccess: true,
      has4SData: true,
      has4SDataTixApi: true,
      disable4SData: false,
      canShort: true,
      canPlaceOrders: true,
      playerMoney: 1e12,
    });
    expect(bn8Guidance.autoCollapsed).toBe(true);
    expect(bn8Guidance.coreLoopSteps[2]?.detail).toContain("Shorting");
    expect(bn8Guidance.coreLoopSteps[2]?.detail).toContain("Limit and Stop");

    // NaN / Infinity resilience
    ecp.playerShares = Number.NaN;
    ecp.playerAvgPx = Number.POSITIVE_INFINITY;
    const corrupt = computeStockMarketGuidance([ecp], null, {
      hasWseAccount: true,
      hasTixApiAccess: false,
      has4SData: false,
      has4SDataTixApi: false,
      disable4SData: false,
      canShort: false,
      canPlaceOrders: false,
      playerMoney: Number.NaN,
    });
    expect(JSON.stringify(corrupt)).not.toContain("NaN");
  });

  test("U14A-2: StockMarketRoot preserves pr:180px, shows Portfolio Summary & preserves it + critical alerts when Hide Guide is clicked; InfoAndPurchases shows deficit tooltips while keeping U6b copy", () => {
    jest.useFakeTimers();
    const ecp = getStockOrThrow("ECP");
    ecp.changePrice(1000);
    ecp.spreadPerc = 0;
    ecp.playerShares = 50; // tiny position ($50k <= $100k -> critical alert!)
    ecp.playerAvgPx = 1000;

    act(() => {
      ReactDOM.render(withTheme(<StockMarketRoot stockMarket={StockMarket} />), host);
    });
    expect(hasResponsivePaddingRight(host.firstElementChild, "180px")).toBe(true);
    expect(host.textContent).toContain("Stock Market Quick-Start & Portfolio Summary");
    expect(host.textContent).toContain("Cost Basis:");
    expect(host.textContent).toContain("Net Liquidation");
    expect(host.textContent).toContain("Net P&L:");
    expect(host.textContent).toContain("1. Mind Spread & $100k Commission");
    expect(host.textContent).toContain("selling now would yield $0 or lose cash after the $100k commission fee!");

    // Hide Guide collapses 4-step guide while preserving Portfolio Summary AND critical tiny-position alert
    const hideBtn = findButtonByText(host, "Hide Guide");
    expect(hideBtn).toBeDefined();
    act(() => {
      hideBtn?.click();
    });
    expect(isStockGuideDismissed()).toBe(true);
    expect(host.textContent).not.toContain("1. Mind Spread & $100k Commission");
    expect(host.textContent).toContain("Cost Basis:");
    expect(host.textContent).toContain("selling now would yield $0 or lose cash after the $100k commission fee!");

    // Show Guide restores 4-step guide
    act(() => {
      findButtonByText(host, "Show Guide")?.click();
    });
    expect(host.textContent).toContain("1. Mind Spread & $100k Commission");

    // Synchronous top Portfolio Summary refresh on Buy & Cancel Order (WITHOUT emitting GameCycleEvents!)
    Player.sourceFiles.set(8, 3);
    ecp.playerShares = 0;
    ecp.playerAvgPx = 0;
    expect(placeOrder(ecp, 10, 500, OrderType.LimitBuy, PositionType.Long)).toBe(true);
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
      ReactDOM.render(withTheme(<StockMarketRoot stockMarket={StockMarket} />), host);
    });
    expect(host.textContent).toContain("0 held · 1 active order");

    const ecpRow = Array.from(host.querySelectorAll<HTMLElement>("div[role='button']")).find((el) =>
      el.textContent?.includes("ECorp"),
    );
    expect(ecpRow).toBeDefined();
    act(() => {
      ecpRow?.click();
    });
    const rootQtyInput = host.querySelector<HTMLInputElement>("input[placeholder='Quantity (Shares)']");
    expect(rootQtyInput).not.toBeNull();
    if (rootQtyInput) {
      act(() => {
        setNativeInputValue(rootQtyInput, "500");
      });
    }
    act(() => {
      findButtonByText(host, "Buy")?.click();
    });
    expect(host.textContent).toContain("1 held · 1 active order");

    act(() => {
      findButtonByText(host, "Cancel Order")?.click();
    });
    expect(host.textContent).toContain("1 held · 0 active orders");
    expect(host.textContent).toContain("Active Orders: 0");

    // InfoAndPurchases: deficit tooltip preserves "You do not have enough money" prefix & U6b copy
    Player.hasWseAccount = false;
    Player.money = 50e6;
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
      ReactDOM.render(withTheme(<InfoAndPurchases rerender={() => {}} />), host);
    });
    expect(host.textContent).toContain("Commission Fees:");
    expect(host.textContent).toContain("Tip: Commission is");
    expect(host.textContent).toContain("Without 4S Market Data");
    expect(host.textContent).toContain("WARNING: When you reset");

    const wseBtn = Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find((b) =>
      b.textContent?.startsWith("Buy WSE Account"),
    );
    expect(wseBtn).toBeDefined();
    expect(wseBtn?.disabled).toBe(true);
    expect(wseBtn?.parentElement?.tagName).toBe("SPAN");
    act(() => {
      wseBtn?.parentElement?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      jest.advanceTimersByTime(500);
    });
    expect(document.body.textContent).toContain(
      `You do not have enough money (Need ${formatMoney(StockMarketConstants.WseAccountCost - 50e6)} more)`,
    );
  });

  test("U14A-3: StockTickers & StockTickersConfig filter case-insensitively by symbol/name, ignore trailing commas, clear cleanly, and render Portfolio count & empty-state CTAs", () => {
    act(() => {
      ReactDOM.render(withTheme(<StockTickers stockMarket={StockMarket} />), host);
    });
    const totalStocks = host.querySelectorAll("div[role='button']").length;
    expect(totalStocks).toBeGreaterThan(10);
    expect(host.textContent).toContain(`Showing ${totalStocks} / ${totalStocks} stocks`);
    expect(host.textContent).toContain("Switch to 'Portfolio' Mode (0)");

    const filterInput = host.querySelector<HTMLInputElement>(
      "input[placeholder='Filter by symbol or name (e.g. ecp, mega)']",
    );
    expect(filterInput).not.toBeNull();
    if (!filterInput) throw new Error("Expected filter input");

    // Trailing comma alone (",") must NOT hide stocks
    act(() => {
      setNativeInputValue(filterInput, " , , ");
    });
    expect(host.querySelectorAll("div[role='button']")).toHaveLength(totalStocks);

    // Case-insensitive symbol + company name + trailing comma ("ecp, megacorp,") matches ECorp & MegaCorp
    act(() => {
      setNativeInputValue(filterInput, "ecp, megacorp,");
    });
    const matchedButtons = Array.from(host.querySelectorAll("div[role='button']"));
    expect(matchedButtons.length).toBe(2);
    expect(host.textContent).toContain("ECorp");
    expect(host.textContent).toContain("MegaCorp");
    expect(host.textContent).toContain(`Showing 2 / ${totalStocks} stocks`);

    // Partial company-name substring ("mega") matches both MegaCorp and Omega Software
    act(() => {
      setNativeInputValue(filterInput, "mega");
    });
    expect(host.textContent).toContain("MegaCorp");
    expect(host.textContent).toContain("Omega Software");

    // Unmatched filter shows empty state + Clear Filter button
    act(() => {
      setNativeInputValue(filterInput, "zzz-no-match");
    });
    expect(host.querySelectorAll("div[role='button']")).toHaveLength(0);
    expect(host.textContent).toContain('No stocks match "zzz-no-match".');
    const clearFilterBtn = findButtonByText(host, "Clear Filter");
    expect(clearFilterBtn).toBeDefined();
    act(() => {
      clearFilterBtn?.click();
    });
    expect(filterInput.value).toBe("");
    expect(host.querySelectorAll("div[role='button']")).toHaveLength(totalStocks);

    // Portfolio mode with 0 holdings shows empty state + CTA back to All Stocks
    const portfolioBtn = findButtonByText(host, "Switch to 'Portfolio' Mode (0)");
    expect(portfolioBtn).toBeDefined();
    act(() => {
      portfolioBtn?.click();
    });
    expect(host.textContent).toContain("You do not have any open positions or active orders yet.");
    const backToAllBtn = Array.from(host.querySelectorAll<HTMLButtonElement>("button")).filter(
      (b) => b.textContent?.trim() === "Switch to 'All Stocks' Mode",
    )[1];
    expect(backToAllBtn).toBeDefined();
    act(() => {
      backToAllBtn?.click();
    });
    expect(host.querySelectorAll("div[role='button']")).toHaveLength(totalStocks);
  });

  test("U14A-4: StockTicker, HeaderText & PositionText show header badges, Spread %, Net if sold now, negative-gain sell warnings (no $-), commission warnings, and Market-only disabled Buy MAX / Sell ALL", () => {
    jest.useFakeTimers();
    Player.sourceFiles.set(8, 3);
    const ecp = getStockOrThrow("ECP");
    ecp.changePrice(1000);
    ecp.spreadPerc = 0.5; // bid = 995, ask = 1005
    ecp.playerShares = 5; // tiny position ($4,975 gross -> -$95,025 net!)
    ecp.playerAvgPx = 1000;
    const order = new Order("ECP", 10, 900, OrderType.LimitBuy, PositionType.Long);

    // 1. HeaderText owned + order badges (explicitly labeled as net-after-fee)
    act(() => {
      ReactDOM.render(withTheme(<StockTickerHeaderText stock={ecp} orderCount={1} />), host);
    });
    expect(host.textContent).toContain("Long: 5");
    expect(host.textContent).toContain("net)");
    expect(host.textContent).toContain("1 order");

    // 2. PositionText Spread %, Profit, and reconciled Net if sold now (net P&L + net loss warning & zero $-)
    act(() => {
      ReactDOM.render(withTheme(<StockTickerPositionText stock={ecp} />), host);
    });
    expect(host.textContent).toContain("Spread: ±0.50%");
    expect(host.textContent).toContain("Net if sold now:");
    expect(host.textContent).toContain("net, after $100.000k fee)");
    expect(host.textContent).toContain("(net loss after commission!)");
    expect(host.textContent).not.toContain("$-");

    // Exact $100k break-even liquidation in PositionText shows ($0 net after commission!) instead of net loss
    ecp.spreadPerc = 0;
    ecp.playerShares = 100; // $100k gross -> $0 net liquidation
    act(() => {
      ReactDOM.render(withTheme(<StockTickerPositionText stock={ecp} />), host);
    });
    expect(host.textContent).toContain("($0 net after commission!)");
    expect(host.textContent).not.toContain("(net loss after commission!)");

    // Restore tiny 5-share position for StockTicker checks
    ecp.spreadPerc = 0.5;
    ecp.playerShares = 5;

    // 3. Expanded StockTicker: invalid "100abc", net-loss sell warning, high-commission buy warning, Buy MAX & Sell ALL disabled on Limit Order
    act(() => {
      ReactDOM.render(withTheme(<StockTicker stock={ecp} orders={[order]} rerenderAllTickers={() => {}} />), host);
    });
    const expandBtn = host.querySelector<HTMLElement>("div[role='button']");
    act(() => {
      expandBtn?.click();
    });

    const qtyInput = host.querySelector<HTMLInputElement>("input[placeholder='Quantity (Shares)']");
    expect(qtyInput).not.toBeNull();
    if (!qtyInput) throw new Error("Expected quantity input");

    // Invalid partial-number garbage rejected cleanly
    act(() => {
      setNativeInputValue(qtyInput, "100abc");
    });
    expect(host.textContent).toContain("Enter a valid positive number of shares.");

    // Tiny qty (5) triggers BOTH Buy high-commission warning AND Sell NET LOSS warning (no $-!)
    act(() => {
      setNativeInputValue(qtyInput, "5");
    });
    expect(host.textContent).toContain("High commission impact:");
    expect(host.textContent).toContain("NET LOSS of");
    expect(host.textContent).not.toContain("$-");

    // Hover Sell button tooltip -> explicit NET LOSS (never "gain of $-")
    const sellBtn = findButtonByText(host, "Sell");
    expect(sellBtn).toBeDefined();
    act(() => {
      sellBtn?.parentElement?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      jest.advanceTimersByTime(500);
    });
    expect(document.body.textContent).toContain("will result in a NET LOSS of");
    expect(document.body.textContent).not.toContain("$-");

    // Exact $100k break-even sale (sellGain === 0) NEVER prints "NET LOSS of $0.000"
    ecp.spreadPerc = 0;
    ecp.playerShares = 100; // 100 * $1000 - $100k = $0
    act(() => {
      ReactDOM.render(withTheme(<StockTicker stock={ecp} orders={[order]} rerenderAllTickers={() => {}} />), host);
      setNativeInputValue(qtyInput, "100");
    });
    expect(host.textContent).toContain("commission fee eats the entire sale!");
    expect(host.textContent).not.toContain("NET LOSS of $0.000");

    // Typing qty > maxShares / remainingCapacity displays share limit warning instead of silently-capped Buy preview
    act(() => {
      setNativeInputValue(qtyInput, String(ecp.maxShares + 1000));
    });
    expect(host.textContent).toContain("Exceeds share limit");
    expect(host.textContent).not.toContain("Buy preview");

    // Hover Buy button tooltip -> shows share limit warning
    const buyBtn = findButtonByText(host, "Buy");
    act(() => {
      buyBtn?.parentElement?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      jest.advanceTimersByTime(500);
    });
    expect(document.body.textContent).toContain("Exceeds share limit");

    // Switch to Limit Order -> Buy MAX and Sell ALL become disabled with "Only available for Market orders" tooltip
    const selects = Array.from(host.querySelectorAll<HTMLElement>("[role='combobox']"));
    expect(selects.length).toBeGreaterThanOrEqual(2);
    act(() => {
      selects[1].dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    });
    const limitOption = Array.from(document.body.querySelectorAll<HTMLElement>("li[role='option']")).find(
      (li) => li.textContent?.trim() === "Limit Order",
    );
    act(() => {
      limitOption?.click();
    });

    const buyMaxBtn = findButtonByText(host, "Buy MAX");
    const sellAllBtn = findButtonByText(host, "Sell ALL");
    expect(buyMaxBtn?.disabled).toBe(true);
    expect(sellAllBtn?.disabled).toBe(true);
    expect(buyMaxBtn?.parentElement?.tagName).toBe("SPAN");
    expect(sellAllBtn?.parentElement?.tagName).toBe("SPAN");
    act(() => {
      buyMaxBtn?.parentElement?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      jest.advanceTimersByTime(500);
    });
    expect(document.body.textContent).toContain("Only available for Market orders");
  });

  test("U14A-5: PlaceOrderModal displays current price & trigger condition, validates price live, supports Enter & Cancel; StockTickerOrderList shows Active Orders (N) and calls onCancel immediately", () => {
    const placeSpy = jest.fn();
    const onCloseSpy = jest.fn();

    act(() => {
      ReactDOM.render(
        withTheme(
          <PlaceOrderModal
            open={true}
            onClose={onCloseSpy}
            text="Enter the price for your Limit Order"
            placeText="Place Buy Limit Order"
            place={placeSpy}
            currentPrice={1250}
            triggerDescription="Triggers when stock price falls to or below your target price (<= target)."
          />,
        ),
        host,
      );
    });

    expect(document.body.textContent).toContain("Current Price:");
    expect(document.body.textContent).toContain("<= target");

    const priceInput = document.body.querySelector<HTMLInputElement>("input[placeholder='price']");
    const placeBtn = findButtonByText(document.body, "Place Buy Limit Order");
    const cancelBtn = findButtonByText(document.body, "Cancel");
    expect(priceInput).not.toBeNull();
    expect(placeBtn?.disabled).toBe(true);
    expect(cancelBtn).toBeDefined();

    // Non-positive price shows inline error and keeps submit disabled
    if (priceInput) {
      act(() => {
        setNativeInputValue(priceInput, "-50");
      });
    }
    expect(document.body.textContent).toContain("Price must be a positive number.");
    expect(findButtonByText(document.body, "Place Buy Limit Order")?.disabled).toBe(true);

    // Valid price enables submit and submits on Enter key
    if (priceInput) {
      act(() => {
        setNativeInputValue(priceInput, "950");
      });
    }
    expect(findButtonByText(document.body, "Place Buy Limit Order")?.disabled).toBe(false);
    act(() => {
      priceInput?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    expect(placeSpy).toHaveBeenCalledWith(950);
    expect(onCloseSpy).toHaveBeenCalledTimes(1);

    // Cancel button closes cleanly
    onCloseSpy.mockClear();
    act(() => {
      findButtonByText(document.body, "Cancel")?.click();
    });
    expect(onCloseSpy).toHaveBeenCalledTimes(1);

    // StockTickerOrderList header + immediate onCancel refresh
    Player.sourceFiles.set(8, 3);
    const ecp = getStockOrThrow("ECP");
    ecp.changePrice(1000);
    expect(placeOrder(ecp, 20, 800, OrderType.LimitBuy, PositionType.Long)).toBe(true);
    expect(StockMarket.Orders.ECP).toHaveLength(1);
    const rerenderSpy = jest.fn();

    act(() => {
      ReactDOM.unmountComponentAtNode(host);
      ReactDOM.render(
        withTheme(
          <StockTickerOrderList orders={StockMarket.Orders.ECP} stock={ecp} rerenderAllTickers={rerenderSpy} />,
        ),
        host,
      );
    });
    expect(host.textContent).toContain("Active Orders (1):");
    const cancelOrderBtn = findButtonByText(host, "Cancel Order");
    expect(cancelOrderBtn).toBeDefined();
    act(() => {
      cancelOrderBtn?.click();
    });
    expect(StockMarket.Orders.ECP).toHaveLength(0);
    expect(rerenderSpy).toHaveBeenCalledTimes(1);
  });
});
