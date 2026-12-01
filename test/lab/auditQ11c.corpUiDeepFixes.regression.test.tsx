import React, { useState } from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { CityName, CorpEmployeeJob, IndustryType } from "@enums";
import { Player } from "@player";
import { TTheme } from "../../src/Themes/ui/Theme";
import { createDivision, purchaseOffice } from "../../src/Corporation/Actions";
import { Corporation } from "../../src/Corporation/Corporation";
import { resetIndustryResearchTrees } from "../../src/Corporation/data/IndustryData";
import { calculateOfficeSizeUpgradeCost } from "../../src/Corporation/helpers";
import { OfficeSpace } from "../../src/Corporation/OfficeSpace";
import { CityTabs } from "../../src/Corporation/ui/CityTabs";
import { Context } from "../../src/Corporation/ui/Context";
import { DivisionOffice } from "../../src/Corporation/ui/DivisionOffice";
import { MainPanel } from "../../src/Corporation/ui/MainPanel";
import { BuybackSharesModal } from "../../src/Corporation/ui/modals/BuybackSharesModal";
import { SellDivisionModal } from "../../src/Corporation/ui/modals/SellDivisionModal";
import { SellSharesModal } from "../../src/Corporation/ui/modals/SellSharesModal";
import { UpgradeOfficeSizeModal } from "../../src/Corporation/ui/modals/UpgradeOfficeSizeModal";
import type { PositiveInteger } from "../../src/types";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function withTheme(node: React.ReactElement): React.ReactElement {
  return <TTheme>{node}</TTheme>;
}

function setNativeInputValue(input: HTMLInputElement, value: string): void {
  const descriptor = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value");
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function createPublicTestCorp(): Corporation {
  const corp = new Corporation({ name: "Q11cCorp", seedFunded: false });
  corp.funds = 1e20;
  corp.public = true;
  corp.numShares = 5e8;
  corp.issuedShares = 5e8;
  corp.totalShares = 1e9;
  corp.sharePrice = 100;
  Player.corporation = corp;
  return corp;
}

describe("Audit Wave Q11-C — Corporation UI Deep Fixes (CORP-4, CORP-5, CORP-6 UI, CORP-7b)", () => {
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
    resetIndustryResearchTrees();
    Player.corporation = null;
    Player.money = 1e15;
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    resetIndustryResearchTrees();
    Player.corporation = null;
    jest.restoreAllMocks();
  });

  test("CORP-4a: SellSharesModal validates before calculateShareSale and skips it when closed or on invalid/oversized shares", () => {
    const corp = createPublicTestCorp();
    const saleSpy = jest.spyOn(corp, "calculateShareSale");

    // 1. Closed modal must NOT call calculateShareSale
    act(() => {
      ReactDOM.render(
        withTheme(
          <Context.Corporation.Provider value={corp}>
            <SellSharesModal open={false} onClose={() => {}} rerender={() => {}} />
          </Context.Corporation.Provider>,
        ),
        host,
      );
    });
    expect(saleSpy).not.toHaveBeenCalled();

    // 2. Open modal with empty/NaN input must NOT call calculateShareSale
    act(() => {
      ReactDOM.render(
        withTheme(
          <Context.Corporation.Provider value={corp}>
            <SellSharesModal open={true} onClose={() => {}} rerender={() => {}} />
          </Context.Corporation.Provider>,
        ),
        host,
      );
    });
    expect(saleSpy).not.toHaveBeenCalled();

    const input = document.body.querySelector<HTMLInputElement>("input[placeholder='Shares to sell']");
    if (!input) throw new Error("Expected SellSharesModal input");

    // 3. Invalid / oversized inputs must NOT invoke calculateShareSale at all (0 iterations)
    for (const invalidInput of ["1e14", "-1e13", "1.5", "5e8"]) {
      act(() => {
        setNativeInputValue(input, invalidInput);
      });
    }
    expect(saleSpy).not.toHaveBeenCalled();

    // 4. Valid input invokes calculateShareSale once and shows preview
    act(() => {
      setNativeInputValue(input, "1000");
    });
    expect(saleSpy).toHaveBeenCalledTimes(1);
    expect(saleSpy).toHaveBeenCalledWith(1000);
    expect(document.body.textContent).toContain("You will receive");
  });

  test("CORP-4b: BuybackSharesModal skips calculateShareBuyback on closed/invalid/oversized inputs and calls it once when valid", () => {
    const corp = createPublicTestCorp();
    const buybackSpy = jest.spyOn(corp, "calculateShareBuyback");

    // 1. Closed modal must NOT call calculateShareBuyback
    act(() => {
      ReactDOM.render(
        withTheme(
          <Context.Corporation.Provider value={corp}>
            <BuybackSharesModal open={false} onClose={() => {}} rerender={() => {}} />
          </Context.Corporation.Provider>,
        ),
        host,
      );
    });
    expect(buybackSpy).not.toHaveBeenCalled();

    // 2. Open modal with initial NaN input must NOT call calculateShareBuyback
    act(() => {
      ReactDOM.render(
        withTheme(
          <Context.Corporation.Provider value={corp}>
            <BuybackSharesModal open={true} onClose={() => {}} rerender={() => {}} />
          </Context.Corporation.Provider>,
        ),
        host,
      );
    });
    expect(buybackSpy).not.toHaveBeenCalled();

    const input = document.body.querySelector<HTMLInputElement>("input[placeholder='Shares to buyback']");
    if (!input) throw new Error("Expected BuybackSharesModal input");

    // 3. Oversized / negative / > issuedShares inputs must NEVER call calculateShareBuyback
    for (const invalidInput of ["1e14", "-1e13", "6e8", "2.5"]) {
      act(() => {
        setNativeInputValue(input, invalidInput);
      });
    }
    expect(buybackSpy).not.toHaveBeenCalled();

    // 4. Valid unaffordable input calls calculateShareBuyback ONCE and still displays cost + unaffordable reason
    Player.money = 0;
    act(() => {
      setNativeInputValue(input, "1000");
    });
    expect(buybackSpy).toHaveBeenCalledTimes(1);
    expect(buybackSpy).toHaveBeenCalledWith(1000);
    expect(document.body.textContent).toContain("You cannot afford that many shares.");
    expect(document.body.textContent).toContain("Buy shares");

    // 5. Valid affordable input calls calculateShareBuyback ONCE and displays settle price preview
    buybackSpy.mockClear();
    Player.money = 1e15;
    act(() => {
      setNativeInputValue(input, "2000");
    });
    expect(buybackSpy).toHaveBeenCalledTimes(1);
    expect(buybackSpy).toHaveBeenCalledWith(2000);
    expect(document.body.textContent).toContain("stock price will settle at");
  });

  test("CORP-5a: SellDivisionModal stays mounted safely across selling 1 of 2 divisions and reopening, and handles 0->1 divisions", () => {
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});

    const corp = createPublicTestCorp();
    createDivision(corp, IndustryType.Agriculture, "Agri");
    createDivision(corp, IndustryType.Tobacco, "Tobacco");

    function Wrapper(): React.ReactElement {
      const [open, setOpen] = useState(false);
      return (
        <Context.Corporation.Provider value={corp}>
          <button data-testid="open-sell-div" onClick={() => setOpen(true)}>
            Open
          </button>
          <SellDivisionModal open={open} onClose={() => setOpen(false)} />
        </Context.Corporation.Provider>
      );
    }

    act(() => {
      ReactDOM.render(withTheme(<Wrapper />), host);
    });

    const getOpenBtn = (): HTMLButtonElement => {
      const btn = host.querySelector<HTMLButtonElement>("button[data-testid='open-sell-div']");
      if (!btn) throw new Error("Expected open button");
      return btn;
    };

    const getSellBtn = (): HTMLButtonElement => {
      const btn = Array.from(document.body.querySelectorAll<HTMLButtonElement>("button")).find((b) =>
        b.textContent?.includes("Sell division"),
      );
      if (!btn) throw new Error("Expected Sell division button");
      return btn;
    };

    // Open and sell 1st division ("Agri")
    act(() => {
      getOpenBtn().click();
    });
    expect(document.body.textContent).toContain("Division Agri has:");
    act(() => {
      getSellBtn().click();
    });
    expect(corp.divisions.has("Agri")).toBe(false);
    expect(corp.divisions.has("Tobacco")).toBe(true);

    // Reopen modal: MUST switch to activeDivision "Tobacco" without MUI out-of-range warnings and sell cleanly without throwing
    act(() => {
      getOpenBtn().click();
    });
    expect(document.body.textContent).toContain("Division Tobacco has:");
    expect(() => {
      act(() => {
        getSellBtn().click();
      });
    }).not.toThrow();
    expect(corp.divisions.size).toBe(0);

    const muiOutOfRangeWarns = warnSpy.mock.calls.filter((call) => String(call[0]).includes("out-of-range"));
    expect(muiOutOfRangeWarns).toHaveLength(0);

    // Mounting with 0 divisions and later adding 1 division must not crash when opened
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    act(() => {
      ReactDOM.render(withTheme(<Wrapper />), host);
    });
    createDivision(corp, IndustryType.Software, "SoftDiv");
    expect(() => {
      act(() => {
        getOpenBtn().click();
      });
    }).not.toThrow();
    expect(document.body.textContent).toContain("Division SoftDiv has:");

    // Selling a division and recreating another division with the EXACT same name must display the NEW live division's stats/price
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    corp.divisions.clear();
    createDivision(corp, IndustryType.Agriculture, "Agri");
    act(() => {
      ReactDOM.render(withTheme(<Wrapper />), host);
    });
    act(() => {
      getOpenBtn().click();
    });
    expect(document.body.textContent).toContain("Division Agri has:");
    expect(document.body.textContent).toContain("Cities:1");
    act(() => {
      getSellBtn().click();
    });
    expect(corp.divisions.has("Agri")).toBe(false);

    // Recreate "Agri" with a second office in Aevum so live Cities = 2 and recoupable value differs
    createDivision(corp, IndustryType.Agriculture, "Agri");
    const recreatedAgri = corp.divisions.get("Agri");
    if (!recreatedAgri) throw new Error("Expected recreated Agri");
    purchaseOffice(corp, recreatedAgri, CityName.Aevum);

    act(() => {
      getOpenBtn().click();
    });
    expect(document.body.textContent).toContain("Division Agri has:");
    expect(document.body.textContent).toContain("Cities:2");
    expect(document.body.textContent).toContain("$22.000b");
  });

  test("CORP-5b: CityTabs and MainPanel derive effectiveCity cleanly without render-time setState or stale Expand tabs", () => {
    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const corp = createPublicTestCorp();

    // 1. Division without Sector-12 office (only Aevum) must render Aevum cleanly without render-time setState warning or infinite loop
    createDivision(corp, IndustryType.Agriculture, "NoSector12");
    const noS12Div = corp.divisions.get("NoSector12");
    if (!noS12Div) throw new Error("Expected NoSector12");
    purchaseOffice(corp, noS12Div, CityName.Aevum);
    const aevumOffice = noS12Div.offices[CityName.Aevum];
    if (!aevumOffice) throw new Error("Expected Aevum office");
    noS12Div.offices = { [CityName.Aevum]: aevumOffice };

    expect(() => {
      act(() => {
        ReactDOM.render(
          withTheme(
            <Context.Corporation.Provider value={corp}>
              <Context.Division.Provider value={noS12Div}>
                <CityTabs city={CityName.Sector12} rerender={() => {}} />
              </Context.Division.Provider>
            </Context.Corporation.Provider>,
          ),
          host,
        );
      });
    }).not.toThrow();

    expect(host.textContent).toContain(CityName.Aevum);
    expect(host.textContent).toContain("Office Space");
    const renderSetStateErrors = errorSpy.mock.calls.filter(
      (call) =>
        String(call[0]).includes("Cannot update a component") ||
        String(call[0]).includes("Too many re-renders") ||
        String(call[0]).includes("value provided to the Tabs component is invalid"),
    );
    expect(renderSetStateErrors).toHaveLength(0);

    // 2. MainPanel switching from DivA on "Expand" tab to DivB (all 6 cities, canExpand === false) resets tab cleanly
    errorSpy.mockClear();
    createDivision(corp, IndustryType.Agriculture, "DivA");
    createDivision(corp, IndustryType.Tobacco, "DivB");
    const divB = corp.divisions.get("DivB");
    if (!divB) throw new Error("Expected DivB");
    for (const c of Object.values(CityName)) {
      if (!divB.offices[c]) {
        purchaseOffice(corp, divB, c);
      }
    }

    act(() => {
      ReactDOM.render(
        withTheme(
          <Context.Corporation.Provider value={corp}>
            <MainPanel divisionName="DivA" rerender={() => {}} />
          </Context.Corporation.Provider>,
        ),
        host,
      );
    });

    const expandTab = Array.from(host.querySelectorAll<HTMLButtonElement>("button[role='tab']")).find((t) =>
      t.textContent?.includes("Expand"),
    );
    if (!expandTab) throw new Error("Expected Expand tab on DivA");
    act(() => {
      expandTab.click();
    });
    expect(host.textContent).toContain("expand into a new city");

    // Switch MainPanel to DivB (which has all 6 cities and no Expand tab)
    act(() => {
      ReactDOM.render(
        withTheme(
          <Context.Corporation.Provider value={corp}>
            <MainPanel divisionName="DivB" rerender={() => {}} />
          </Context.Corporation.Provider>,
        ),
        host,
      );
    });
    expect(host.textContent).toContain("Office Space");
    expect(host.textContent).not.toContain("expand into a new city");

    // 3. Standalone CityTabs initialized at "Expand" on a full 6-city division falls back cleanly to Sector-12
    act(() => {
      ReactDOM.render(
        withTheme(
          <Context.Corporation.Provider value={corp}>
            <Context.Division.Provider value={divB}>
              <CityTabs city="Expand" rerender={() => {}} />
            </Context.Division.Provider>
          </Context.Corporation.Provider>,
        ),
        host,
      );
    });
    expect(host.textContent).toContain("Office Space");
    expect(host.textContent).not.toContain("expand into a new city");

    // 4. Explicit undefined PartialRecord entry in division.offices must NOT crash reading office.city
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    noS12Div.offices = { [CityName.Sector12]: undefined, [CityName.Aevum]: aevumOffice };
    expect(() => {
      act(() => {
        ReactDOM.render(
          withTheme(
            <Context.Corporation.Provider value={corp}>
              <Context.Division.Provider value={noS12Div}>
                <CityTabs city={CityName.Sector12} rerender={() => {}} />
              </Context.Division.Provider>
            </Context.Corporation.Provider>,
          ),
          host,
        );
      });
    }).not.toThrow();
    expect(host.textContent).toContain(CityName.Aevum);
    expect(host.textContent).toContain("Office Space");

    // 5. Empty offices object ({}) falls back cleanly to "Expand" tab without crash or invalid Tabs value
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    createDivision(corp, IndustryType.Agriculture, "EmptyOffices");
    const emptyDiv = corp.divisions.get("EmptyOffices");
    if (!emptyDiv) throw new Error("Expected EmptyOffices");
    emptyDiv.offices = {};
    expect(() => {
      act(() => {
        ReactDOM.render(
          withTheme(
            <Context.Corporation.Provider value={corp}>
              <Context.Division.Provider value={emptyDiv}>
                <CityTabs city={CityName.Sector12} rerender={() => {}} />
              </Context.Division.Provider>
            </Context.Corporation.Provider>,
          ),
          host,
        );
      });
    }).not.toThrow();
    expect(host.textContent).toContain("expand into a new city");

    const invalidTabErrors = errorSpy.mock.calls.filter((call) =>
      String(call[0]).includes("value provided to the Tabs component is invalid"),
    );
    expect(invalidTabErrors).toHaveLength(0);
  });

  test("CORP-6 UI: DivisionOffice unassignEmployee reads live employeeNextJobs and never passes negative targets on rapid clicks", () => {
    const corp = createPublicTestCorp();
    createDivision(corp, IndustryType.Agriculture, "Agri");
    const div = corp.divisions.get("Agri");
    if (!div) throw new Error("Expected Agri");
    const office = div.offices[CityName.Sector12];
    if (!office) throw new Error("Expected Sector-12 office");

    office.hireRandomEmployee(CorpEmployeeJob.Operations);
    expect(office.employeeNextJobs[CorpEmployeeJob.Operations]).toBe(1);
    expect(office.employeeNextJobs[CorpEmployeeJob.Unassigned]).toBe(0);

    const assignSpy = jest.spyOn(office, "autoAssignJob");

    // Render with a no-op rerender to simulate rapid clicks before React re-renders
    act(() => {
      ReactDOM.render(
        withTheme(
          <Context.Corporation.Provider value={corp}>
            <Context.Division.Provider value={div}>
              <DivisionOffice office={office} rerender={() => {}} />
            </Context.Division.Provider>
          </Context.Corporation.Provider>,
        ),
        host,
      );
    });

    const opsRow = Array.from(host.querySelectorAll("tr")).find((row) => row.textContent?.includes("Operations"));
    if (!opsRow) throw new Error("Expected Operations table row");
    const buttons = opsRow.querySelectorAll<HTMLButtonElement>("button");
    const unassignBtn = buttons[1];
    if (!unassignBtn) throw new Error("Expected unassign IconButton");

    // Fire 3 rapid clicks before re-render
    act(() => {
      unassignBtn.click();
      unassignBtn.click();
      unassignBtn.click();
    });

    expect(assignSpy).toHaveBeenCalledTimes(1);
    expect(assignSpy).toHaveBeenCalledWith(CorpEmployeeJob.Operations, 0);
    expect(office.employeeNextJobs[CorpEmployeeJob.Operations]).toBe(0);
    expect(office.employeeNextJobs[CorpEmployeeJob.Unassigned]).toBe(1);
  });

  test("CORP-7b: UpgradeOfficeSizeModal enables +150 button at office.size >= 150 and pairs +Max button with exact cost at size = 9", () => {
    const corp = createPublicTestCorp();

    // 1. At office.size = 150 with ample funds, +150 button MUST appear and be enabled
    const bigOffice = new OfficeSpace({ city: CityName.Sector12, size: 150 });
    corp.funds = 1e30;
    const onCloseBig = jest.fn();

    act(() => {
      ReactDOM.render(
        withTheme(
          <Context.Corporation.Provider value={corp}>
            <UpgradeOfficeSizeModal open={true} onClose={onCloseBig} office={bigOffice} rerender={() => {}} />
          </Context.Corporation.Provider>,
        ),
        host,
      );
    });

    const findButtonByLabel = (label: string): HTMLButtonElement | undefined =>
      Array.from(document.body.querySelectorAll<HTMLButtonElement>("button")).find(
        (b) => b.textContent?.trim() === label,
      );

    const plus150Btn = findButtonByLabel("+150");
    expect(plus150Btn).toBeDefined();
    expect(plus150Btn?.disabled).toBe(false);
    act(() => {
      plus150Btn?.click();
    });
    expect(bigOffice.size).toBe(300);
    expect(onCloseBig).toHaveBeenCalledTimes(1);

    // 2. At office.size = 9 with exact funds for +9 (and < cost of +12), +9 button MUST be enabled with exact +9 cost
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    const smallOffice = new OfficeSpace({ city: CityName.Sector12, size: 9 });
    const cost9 = calculateOfficeSizeUpgradeCost(9, 9 as PositiveInteger);
    const cost12 = calculateOfficeSizeUpgradeCost(9, 12 as PositiveInteger);
    expect(cost9).toBeLessThan(cost12);
    corp.funds = cost9;
    const onCloseSmall = jest.fn();

    act(() => {
      ReactDOM.render(
        withTheme(
          <Context.Corporation.Provider value={corp}>
            <UpgradeOfficeSizeModal open={true} onClose={onCloseSmall} office={smallOffice} rerender={() => {}} />
          </Context.Corporation.Provider>,
        ),
        host,
      );
    });

    const plus9Btn = findButtonByLabel("+9");
    expect(plus9Btn).toBeDefined();
    expect(plus9Btn?.disabled).toBe(false);
    act(() => {
      plus9Btn?.click();
    });
    expect(smallOffice.size).toBe(18);
    expect(corp.funds).toBeCloseTo(0, 4);
    expect(onCloseSmall).toHaveBeenCalledTimes(1);
  });
});
