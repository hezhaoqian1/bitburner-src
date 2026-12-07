import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { TTheme } from "../../src/Themes/ui/Theme";
import { Player } from "@player";
import { CityName, LocationName } from "@enums";
import { Locations } from "../../src/Locations/Locations";
import { LocationCity } from "../../src/Locations/ui/City";
import { TechVendorLocation } from "../../src/Locations/ui/TechVendorLocation";
import { InfoAndPurchases } from "../../src/StockMarket/ui/InfoAndPurchases";
import { StockMarketRoot } from "../../src/StockMarket/ui/StockMarketRoot";
import { StockTickerPositionText } from "../../src/StockMarket/ui/StockTickerPositionText";
import { initStockMarket, StockMarket, SymbolToStockMap } from "../../src/StockMarket/StockMarket";
import { Settings } from "../../src/Settings/Settings";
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

describe("Wave U7-B — Home RAM/Cores Upgrades, Stock Market Basics & City Map Labels", () => {
  let host: HTMLDivElement;
  let origDisableAscii: boolean;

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
    Settings.DisableASCIIArt = false;
    Player.city = CityName.Sector12;
    Player.money = 1e6;
    Player.hasWseAccount = false;
    Player.hasTixApiAccess = false;
    Player.has4SData = false;
    Player.has4SDataTixApi = false;
    Player.bitNodeOptions.disable4SData = false;
    Player.bitNodeOptions.restrictHomePCUpgrade = false;
    Player.sourceFiles.clear();
    Player.bitNodeOptions.sourceFileOverrides.clear();
    const home = Player.getHomeComputer();
    home.maxRam = 8;
    home.cpuCores = 1;
    Player.purchasedServers = [];
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    Settings.DisableASCIIArt = origDisableAscii;
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test("U7B-1: TechVendorLocation shows spending priority, Cloud Server reset, home specs & cores guide", () => {
    const alphaLoc = Locations[LocationName.Sector12AlphaEnterprises];
    const home = Player.getHomeComputer();

    // 1. Default 1 core -> +0.00% bonus
    act(() => {
      ReactDOM.render(withTheme(<TechVendorLocation loc={alphaLoc} />), host);
    });

    expect(hasResponsivePaddingRight(host.firstElementChild, "180px")).toBe(true);
    expect(host.textContent).toContain(
      "Upgrade guide: TOR router ($200k) -> 'home' RAM (kept across Augmentation resets) -> Cloud Servers (wiped on Augmentation resets); 'home' CPU Cores ($7.5b+) are a late-game upgrade.",
    );
    expect(host.textContent).toContain("Cloud servers are wiped when you install Augmentations");
    expect(host.textContent).toContain("Home Computer & Dark Web Access");
    expect(host.textContent).toContain(
      "Current 'home': 8.00GB RAM | 1 / 8 CPU Cores (+0.00% grow/weaken/share bonus on 'home').",
    );
    expect(host.textContent).toContain(
      "Kept across Augmentation installs. More 'home' RAM lets you run heavier scripts and more threads on one permanent server.",
    );
    expect(host.textContent).toContain("Each extra core adds +6.25% to grow(), weaken(), and share() running ON");
    expect(host.textContent).toContain("does not boost hack() or other servers");

    const buttonTexts = Array.from(host.querySelectorAll("button")).map((b) => b.textContent ?? "");
    expect(buttonTexts.some((t) => t.startsWith("Purchase TOR router"))).toBe(true);
    expect(buttonTexts.some((t) => t.startsWith("Upgrade 'home' RAM"))).toBe(true);
    expect(buttonTexts.some((t) => t.startsWith("Upgrade 'home' cores"))).toBe(true);

    // 2. 2 cores -> +6.25% bonus
    home.cpuCores = 2;
    act(() => {
      ReactDOM.render(withTheme(<TechVendorLocation loc={alphaLoc} />), host);
    });
    expect(host.textContent).toContain("2 / 8 CPU Cores (+6.25% grow/weaken/share bonus on 'home').");

    // 3. 8 cores -> +43.75% bonus
    home.cpuCores = 8;
    act(() => {
      ReactDOM.render(withTheme(<TechVendorLocation loc={alphaLoc} />), host);
    });
    expect(host.textContent).toContain("8 / 8 CPU Cores (+43.75% grow/weaken/share bonus on 'home').");
  });

  test("U7B-2: InfoAndPurchases & StockMarketRoot show commission tip, ordered 4S buttons & BitNode gate", () => {
    const rerender = jest.fn();

    // 1. StockMarketRoot compiles pr: { md: "180px" } so Overview never clips content
    act(() => {
      ReactDOM.render(withTheme(<StockMarketRoot stockMarket={StockMarket} />), host);
    });
    expect(hasResponsivePaddingRight(host.firstElementChild, "180px")).toBe(true);

    // 2. InfoAndPurchases without 4S Data and without Source Files (BN1 spoiler-free)
    Player.sourceFiles.clear();
    Player.bitNodeOptions.sourceFileOverrides.clear();
    act(() => {
      ReactDOM.render(withTheme(<InfoAndPurchases rerender={rerender} />), host);
    });

    expect(host.textContent).toContain("Commission is $100.000k on every buy AND every sell ($200.000k round-trip)");
    expect(host.textContent).toContain("Avoid tiny trades");
    expect(host.textContent).toContain(
      "Without 4S Market Data, the WSE Account only shows prices (no Forecast or Volatility).",
    );
    expect(host.textContent).toContain("4S Market Data UI ($1.000b)");
    expect(host.textContent).toContain("4S TIX API is only needed for automated trading scripts.");
    expect(host.textContent).not.toContain("Changing BitNodes resets WSE/TIX/4S access as well.");

    // Exact button labels preserved AND 4S UI Access appears before 4S TIX API Access
    const buttons = Array.from(host.querySelectorAll("button")).map((b) => b.textContent ?? "");
    const wseIdx = buttons.findIndex((t) => t.startsWith("Buy WSE Account"));
    const tixIdx = buttons.findIndex((t) => t.startsWith("Buy Trade Information eXchange (TIX) API Access"));
    const fourSDataIdx = buttons.findIndex((t) => t.startsWith("Buy 4S Market Data Access"));
    const fourSTixIdx = buttons.findIndex((t) => t.startsWith("Buy 4S Market Data TIX API Access"));
    expect(wseIdx).toBeGreaterThanOrEqual(0);
    expect(tixIdx).toBeGreaterThanOrEqual(0);
    expect(fourSDataIdx).toBeGreaterThanOrEqual(0);
    expect(fourSTixIdx).toBeGreaterThanOrEqual(0);
    expect(fourSDataIdx).toBeLessThan(fourSTixIdx);

    // 3. When Player.has4SData = true, blind-trading tip is hidden
    Player.has4SData = true;
    act(() => {
      ReactDOM.render(withTheme(<InfoAndPurchases rerender={rerender} />), host);
    });
    expect(host.textContent).not.toContain("Without 4S Market Data, the WSE Account only shows prices");

    // 4. When Player has an active Source File, BitNode reset note appears
    Player.sourceFiles.set(1, 1);
    act(() => {
      ReactDOM.render(withTheme(<InfoAndPurchases rerender={rerender} />), host);
    });
    expect(host.textContent).toContain("Changing BitNodes resets WSE/TIX/4S access as well.");
  });

  test("U7B-3: StockTickerPositionText renders Ask/Bid tooltips while preserving free-share guards", () => {
    jest.useFakeTimers();
    initStockMarket();
    const ecp = SymbolToStockMap.ECP;
    if (!ecp) {
      throw new Error("Expected ECP stock to exist after initStockMarket()");
    }
    ecp.changePrice(1000);
    // Free shares granted by Darknet cache: playerShares > 0 with playerAvgPx = 0
    ecp.playerShares = 12;
    ecp.playerAvgPx = 0;
    ecp.playerShortShares = 12;
    ecp.playerAvgShortPx = 0;

    act(() => {
      ReactDOM.render(withTheme(<StockTickerPositionText stock={ecp} />), host);
    });

    const text = host.textContent ?? "";
    expect(text).toContain("Ask Price:");
    expect(text).toContain("Bid Price:");
    expect(text).not.toContain("NaN");
    expect(text).not.toContain("∞");

    // Verify Ask Price hover tooltip
    const paragraphs = Array.from(host.querySelectorAll("p"));
    const askEl = paragraphs.find((p) => p.textContent?.startsWith("Ask Price:"));
    expect(askEl).toBeDefined();
    act(() => {
      askEl?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      jest.advanceTimersByTime(500);
    });
    const askTooltips = Array.from(document.body.querySelectorAll('[role="tooltip"]')).map(
      (el) => el.textContent ?? "",
    );
    expect(askTooltips.some((t) => t.includes("Price paid to buy Long shares"))).toBe(true);

    act(() => {
      askEl?.dispatchEvent(new MouseEvent("mouseout", { bubbles: true }));
      jest.advanceTimersByTime(1000);
    });

    // Verify Bid Price hover tooltip
    const bidEl = paragraphs.find((p) => p.textContent?.startsWith("Bid Price:"));
    expect(bidEl).toBeDefined();
    act(() => {
      bidEl?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      jest.advanceTimersByTime(500);
    });
    const bidTooltips = Array.from(document.body.querySelectorAll('[role="tooltip"]')).map(
      (el) => el.textContent ?? "",
    );
    expect(bidTooltips.some((t) => t.includes("Price received when selling Long shares"))).toBe(true);

    // Corrupted Infinity / NaN cost basis with 0 shares must still render cleanly
    ecp.playerShares = 0;
    ecp.playerAvgPx = Infinity;
    ecp.playerShortShares = 0;
    ecp.playerAvgShortPx = Number.NaN;
    act(() => {
      ReactDOM.render(withTheme(<StockTickerPositionText stock={ecp} />), host);
    });
    expect(host.textContent).not.toContain("NaN");
    expect(host.textContent).not.toContain("∞");
  });

  test("U7B-4: LocationCity shows Slums/Stock Market legend & tooltips and annotates ListCity types", () => {
    jest.useFakeTimers();
    Player.city = CityName.Sector12;
    Settings.DisableASCIIArt = false;

    // 1. ASCII Map Legend & hover tooltips
    act(() => {
      ReactDOM.render(withTheme(<LocationCity />), host);
    });

    const legend = host.querySelector('[data-testid="city-map-legend"]');
    expect(legend).not.toBeNull();
    expect(legend?.textContent).toContain("Slums (Crimes)");
    expect(legend?.textContent).toContain("Stock Market ($200m+)");

    const slumsEl = host.querySelector(`[aria-label="${LocationName.Slums}"]`);
    expect(slumsEl).not.toBeNull();
    act(() => {
      slumsEl?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      jest.advanceTimersByTime(500);
    });
    const slumsTooltips = Array.from(document.body.querySelectorAll('[role="tooltip"]')).map(
      (el) => el.textContent ?? "",
    );
    expect(slumsTooltips).toContain("The Slums — The Slums (Crimes: early cash & combat EXP)");

    act(() => {
      slumsEl?.dispatchEvent(new MouseEvent("mouseout", { bubbles: true }));
      jest.advanceTimersByTime(1000);
    });

    const wseEl = host.querySelector(`[aria-label="${LocationName.WorldStockExchange}"]`);
    expect(wseEl).not.toBeNull();
    act(() => {
      wseEl?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      jest.advanceTimersByTime(500);
    });
    const wseTooltips = Array.from(document.body.querySelectorAll('[role="tooltip"]')).map(
      (el) => el.textContent ?? "",
    );
    expect(wseTooltips).toContain("World Stock Exchange — Stock Market ($200m WSE Account)");

    // 2. ListCity (DisableASCIIArt = true) in Sector-12 preserves Tech Vendor label and annotates other types
    Settings.DisableASCIIArt = true;
    act(() => {
      ReactDOM.render(withTheme(<LocationCity />), host);
    });

    const sector12Buttons = Array.from(host.querySelectorAll("button")).map((b) => b.textContent ?? "");
    expect(sector12Buttons).toContain(`${LocationName.Sector12AlphaEnterprises} — Tech Vendor (Servers / RAM / TOR)`);
    expect(sector12Buttons).toContain(`${LocationName.Sector12FourSigma} — Company (Jobs)`);
    expect(sector12Buttons).toContain(`${LocationName.Slums} — Slums (Crimes)`);
    expect(sector12Buttons).toContain(`${LocationName.WorldStockExchange} — Stock Market ($200m+)`);
    expect(sector12Buttons).toContain(`${LocationName.Sector12PowerhouseGym} — Gym (Train stats)`);
    expect(sector12Buttons).toContain(`${LocationName.Sector12RothmanUniversity} — University (Study)`);
    expect(sector12Buttons).toContain(`${LocationName.TravelAgency} — Travel Agency`);
    expect(sector12Buttons).toContain(`${LocationName.Hospital} — Hospital (Heal)`);

    // 3. ListCity in Aevum annotates Casino
    Player.city = CityName.Aevum;
    act(() => {
      ReactDOM.render(withTheme(<LocationCity />), host);
    });
    const aevumButtons = Array.from(host.querySelectorAll("button")).map((b) => b.textContent ?? "");
    expect(aevumButtons).toContain(`${LocationName.AevumCasino} — Casino`);
  });
});
