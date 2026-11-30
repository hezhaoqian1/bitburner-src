import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { TTheme } from "../../src/Themes/ui/Theme";
import { Player } from "@player";
import { CityName, CorpEmployeeJob, CorpUnlockName, IndustryType } from "@enums";
import { GameCycleEvents } from "../../src/GameCycleEvents";
import {
  bulkPurchase,
  buyBackShares,
  createDivision,
  exportMaterial,
  issueNewShares,
  makeProduct,
  removeDivision,
  sellShares,
  throwParty,
  upgradeWarehouseCost,
} from "../../src/Corporation/Actions";
import { Corporation } from "../../src/Corporation/Corporation";
import * as corpConstants from "../../src/Corporation/data/Constants";
import {
  buybackSharesFailureReason,
  sellSharesFailureReason,
  weightedAverageFinite,
} from "../../src/Corporation/helpers";
import { CorporationRoot } from "../../src/Corporation/ui/CorporationRoot";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { fixDoImportIssue, getNS, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function withTheme(node: React.ReactElement): React.ReactElement {
  return React.createElement(TTheme, null, node);
}

describe("Audit Wave Q7-A — Corporation Share Cap (Q7-1), Input/OOM (Q7-2), Overflow (Q7-3) & UI Crash (Q7-4)", () => {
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
    Player.sourceFiles.set(3, 3);
    Player.money = 1e15;
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    Player.corporation = null;
    jest.restoreAllMocks();
  });

  test("Q7-1a: sellShares and buyBackShares cap aligns with calculateShareSale 1e13 limit and never zeroes sharePrice or grants free shares", () => {
    const corp = new Corporation({ name: "CapCorp" });
    corp.public = true;
    corp.totalShares = 1e15;
    corp.numShares = 5e14;
    corp.issuedShares = 5e14;
    corp.sharePrice = 100;
    corp.valuation = 1e17;
    Player.corporation = corp;

    const moneyBefore = Player.money;

    // 2e13 shares (> 1e13 engine limit, <= old buggy 1e14 cap) must be rejected cleanly on BOTH buyback and sell
    expect(buybackSharesFailureReason(corp, 2e13)).not.toBe("");
    expect(() => buyBackShares(corp, 2e13)).toThrow(/Cannot buy more than/);
    expect(corp.numShares).toBe(5e14);
    expect(corp.issuedShares).toBe(5e14);
    expect(corp.sharePrice).toBe(100);
    expect(Player.money).toBe(moneyBefore);

    expect(sellSharesFailureReason(corp, 2e13)).not.toBe("");
    expect(() => sellShares(corp, 2e13)).toThrow(/Cannot sell more than/);
    expect(corp.numShares).toBe(5e14);
    expect(corp.issuedShares).toBe(5e14);
    expect(corp.sharePrice).toBe(100);
    expect(Player.money).toBe(moneyBefore);

    // Exact 1e13 boundary with partial shareSalesUntilPriceUpdate (< 1e6) must succeed without returning [0, 0, 0]
    corp.shareSalesUntilPriceUpdate = 500_000;
    expect(sellSharesFailureReason(corp, 1e13)).toBe("");
    const [profit, newPrice] = corp.calculateShareSale(1e13);
    expect(profit).toBeGreaterThan(0);
    expect(Number.isFinite(profit)).toBe(true);
    expect(newPrice).toBeGreaterThan(0);
  });

  test("Q7-1b: issueNewShares clamps overflowing equity proceeds to finite MAX_VALUE instead of silently dropping funds", () => {
    const corp = new Corporation({ name: "OverflowIPO" });
    corp.public = true;
    corp.totalShares = 1e12;
    corp.numShares = 1e12;
    corp.issuedShares = 0;
    corp.sharePrice = Number.MAX_VALUE / 2;
    corp.valuation = Number.MAX_VALUE;
    corp.funds = 1e9;
    Player.corporation = corp;

    const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const [profit, issued] = issueNewShares(corp, 1e10);
    expect(issued).toBe(1e10);
    expect(Number.isFinite(profit)).toBe(true);
    expect(profit).toBe(Number.MAX_VALUE);
    expect(corp.funds).toBe(Number.MAX_VALUE);
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });

  test("Q7-2: upgradeWarehouseCost avoids RangeError/OOM, throwParty rejects non-finite/non-positive, and makeProduct rejects whitespace/tag-only names", () => {
    const corp = new Corporation({ name: "InputCorp" });
    corp.funds = 1e15;
    corp.unlocks.add(CorpUnlockName.WarehouseAPI);
    corp.unlocks.add(CorpUnlockName.OfficeAPI);
    Player.corporation = corp;

    createDivision(corp, IndustryType.Tobacco, "Tob");
    const div = corp.divisions.get("Tob");
    if (!div) throw new Error("Expected division Tob");

    // 1. upgradeWarehouseCost: exact parity for small amt & 0, and O(1) non-crashing for huge amt
    expect(upgradeWarehouseCost(0, 0)).toBe(0);
    let expected5 = 0;
    for (let i = 0; i < 5; i++) {
      expected5 += corpConstants.warehouseSizeUpgradeCostBase * Math.pow(1.07, 1 + i);
    }
    expect(upgradeWarehouseCost(0, 5)).toBe(expected5);
    expect(() => upgradeWarehouseCost(0, 5e9)).not.toThrow();
    expect(upgradeWarehouseCost(0, 5e9)).toBe(Infinity);

    // Netscript warehouse APIs must reject fractional amounts with positiveInteger error (not JS RangeError)
    const ns = getNS(SpecialServers.Home);
    let caught: unknown = null;
    try {
      ns.corporation.getUpgradeWarehouseCost("Tob", CityName.Sector12, 1.5);
    } catch (err) {
      caught = err;
    }
    expect(caught).not.toBeNull();
    expect(caught).not.toBeInstanceOf(RangeError);

    let caughtUpgrade: unknown = null;
    try {
      ns.corporation.upgradeWarehouse("Tob", CityName.Sector12, 1.5);
    } catch (err) {
      caughtUpgrade = err;
    }
    expect(caughtUpgrade).not.toBeNull();
    expect(caughtUpgrade).not.toBeInstanceOf(RangeError);

    // 2. throwParty rejects Infinity / NaN / <= 0 without corrupting partyMult or funds
    const office = div.offices[CityName.Sector12];
    if (!office) throw new Error("Expected Sector-12 office");
    office.hireRandomEmployee(CorpEmployeeJob.Operations);
    corp.funds = Number.MAX_VALUE;
    expect(throwParty(corp, office, Infinity)).toBe(0);
    expect(throwParty(corp, office, Number.NaN)).toBe(0);
    expect(throwParty(corp, office, -1e6)).toBe(0);
    expect(office.partyMult).toBe(1);

    // 3. makeProduct rejects whitespace / HTML-tag-only names that sanitize to ""
    corp.funds = 1e15;
    expect(() => makeProduct(corp, div, CityName.Sector12, "   ", 0, 0)).toThrow(/must specify a name/i);
    expect(() => makeProduct(corp, div, CityName.Sector12, "<><>", 0, 0)).toThrow(/must specify a name/i);
    expect(div.products.size).toBe(0);
  });

  test("Q7-3: Material export and bulkPurchase weighted averages stay finite without Infinity/NaN overflow", () => {
    const corp = new Corporation({ name: "OverflowCorp" });
    corp.funds = 1e300;
    corp.unlocks.add(CorpUnlockName.Export);
    Player.corporation = corp;

    createDivision(corp, IndustryType.Agriculture, "Agri");
    createDivision(corp, IndustryType.Chemical, "Chem");
    const agri = corp.divisions.get("Agri");
    const chem = corp.divisions.get("Chem");
    if (!agri || !chem) throw new Error("Expected Agri and Chem divisions");

    const srcWh = agri.warehouses[CityName.Sector12];
    const dstWh = chem.warehouses[CityName.Sector12];
    if (!srcWh || !dstWh) throw new Error("Expected Sector-12 warehouses");

    srcWh.size = 1e250;
    dstWh.size = 1e250;
    const srcMat = srcWh.materials.Plants;
    const dstMat = dstWh.materials.Plants;

    // 1. Export weighted quality & averagePrice with 1e200 stored * 1e200 quality must not overflow to Infinity/NaN
    srcMat.stored = 1e200;
    srcMat.quality = 1e200;
    srcMat.averagePrice = 1e200;
    dstMat.stored = 1e200;
    dstMat.quality = 1e200;
    dstMat.averagePrice = 1e200;
    dstMat.marketPrice = 1e200;

    exportMaterial(chem, CityName.Sector12, srcMat, "1e198");
    // Advance corp state to EXPORT
    while (corp.state.nextName !== "EXPORT") {
      corp.state.incrementState();
    }
    agri.processMaterials(1, corp);

    expect(Number.isFinite(dstMat.quality)).toBe(true);
    expect(Number.isFinite(dstMat.averagePrice)).toBe(true);
    expect(dstMat.quality).toBeGreaterThan(0);
    expect(dstMat.averagePrice).toBeGreaterThan(0);

    // 2. bulkPurchase weighted averagePrice with huge existing stored * averagePrice must not overflow to Infinity/NaN
    const hw = srcWh.materials.Hardware;
    hw.stored = 1e200;
    hw.averagePrice = 1e200;
    hw.marketPrice = 100;
    srcWh.sizeUsed = 0;
    bulkPurchase(corp, agri, srcWh, hw, 1e100);
    expect(Number.isFinite(hw.averagePrice)).toBe(true);
    expect(hw.averagePrice).toBeGreaterThan(0);

    // 3. Fractional and subnormal weights near MAX_VALUE / -MAX_VALUE must stay finite (never round up to +-Infinity)
    for (const [w1, w2] of [
      [0.1, 0.5],
      [0.1, 0.49],
      [0.11, 0.123],
      [0.11, 0.4],
      [1.1e-307, 1.21e-307],
    ]) {
      const posAvg = weightedAverageFinite(Number.MAX_VALUE, w1, Number.MAX_VALUE, w2);
      expect(Number.isFinite(posAvg)).toBe(true);
      expect(posAvg).toBeGreaterThan(Number.MAX_VALUE * 0.999999999999);

      const negAvg = weightedAverageFinite(-Number.MAX_VALUE, w1, -Number.MAX_VALUE, w2);
      expect(Number.isFinite(negAvg)).toBe(true);
      expect(negAvg).toBeLessThan(-Number.MAX_VALUE * 0.999999999999);
    }
  });

  test("Q7-4: CorporationRoot falls back to Overview cleanly instead of crashing when active division is sold", () => {
    const corp = new Corporation({ name: "UiCorp" });
    corp.funds = 1e15;
    Player.corporation = corp;
    createDivision(corp, IndustryType.Tobacco, "Tobacco");

    act(() => {
      ReactDOM.render(withTheme(React.createElement(CorporationRoot)), host);
    });

    // Click the "Tobacco" tab to open <MainPanel divisionName="Tobacco" />
    const tobaccoTab = Array.from(host.querySelectorAll("[role='tab']")).find(
      (el) => el.textContent?.trim() === "Tobacco",
    ) as HTMLElement | undefined;
    expect(tobaccoTab).toBeDefined();
    act(() => {
      tobaccoTab?.click();
    });

    // Now sell the division via script/action while the user is viewing its tab, then tick GameCycleEvents
    removeDivision(corp, "Tobacco");
    expect(() => {
      act(() => {
        GameCycleEvents.emit();
      });
    }).not.toThrow();

    // UI must have fallen back to Overview cleanly
    expect(host.textContent).toContain("UiCorp");
  });
});
