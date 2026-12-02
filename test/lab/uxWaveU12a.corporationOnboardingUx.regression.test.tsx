import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { CityName, CorpEmployeeJob, CorpUnlockName, IndustryType } from "@enums";
import { Player } from "@player";
import { createDivision, makeProduct, sellMaterial, sellProduct } from "../../src/Corporation/Actions";
import {
  getCorporationOnboardingChecklist,
  getDivisionDiagnostics,
  isCorpGuideDismissed,
  resetCorpGuideDismissal,
} from "../../src/Corporation/corpGuidance";
import { Corporation } from "../../src/Corporation/Corporation";
import { IndustriesData, resetIndustryResearchTrees } from "../../src/Corporation/data/IndustryData";
import { Context } from "../../src/Corporation/ui/Context";
import { CorporationRoot } from "../../src/Corporation/ui/CorporationRoot";
import { DivisionOffice } from "../../src/Corporation/ui/DivisionOffice";
import { DivisionWarehouse } from "../../src/Corporation/ui/DivisionWarehouse";
import { MaterialElem } from "../../src/Corporation/ui/MaterialElem";
import { NewDivisionTab } from "../../src/Corporation/ui/NewDivisionTab";
import { FindInvestorsModal } from "../../src/Corporation/ui/modals/FindInvestorsModal";
import { GoPublicModal } from "../../src/Corporation/ui/modals/GoPublicModal";
import { SellMaterialModal } from "../../src/Corporation/ui/modals/SellMaterialModal";
import { TTheme } from "../../src/Themes/ui/Theme";
import { formatMoney } from "../../src/ui/formatNumber";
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

function createFreshCorp(funds = 150e9): Corporation {
  const corp = new Corporation({ name: "U12aCorp", seedFunded: true });
  corp.funds = funds;
  corp.revenue = 0;
  corp.expenses = 0;
  corp.fundingRound = 0;
  corp.public = false;
  Player.corporation = corp;
  return corp;
}

describe("Wave U12-A — Corporation First-Time Guided Setup, Live Diagnostics & Sell/Investor Clarity", () => {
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
    resetCorpGuideDismissal();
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
    resetCorpGuideDismissal();
    Player.corporation = null;
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test("U12A-1: corpGuidance checklist progresses 0/5 -> 5/5 (rejecting $0 discard, supporting product divisions, auto-collapsing on public/round>=2) and getDivisionDiagnostics flags live stalls", () => {
    const corp = createFreshCorp(500e9);

    // 0/5 on brand-new corp
    const step0 = getCorporationOnboardingChecklist(corp, IndustriesData);
    expect(step0.completedCount).toBe(0);
    expect(step0.totalCount).toBe(5);
    expect(step0.autoCollapsed).toBe(false);
    expect(step0.nextStep?.id).toBe("create-division");

    // 1/5 after creating Agriculture division
    createDivision(corp, IndustryType.Agriculture, "Agri");
    const agri = corp.divisions.get("Agri");
    if (!agri) throw new Error("Expected Agri division");
    const office = agri.offices[CityName.Sector12];
    const warehouse = agri.warehouses[CityName.Sector12];
    if (!office || !warehouse) throw new Error("Expected Sector-12 office & warehouse");

    const step1 = getCorporationOnboardingChecklist(corp, IndustriesData);
    expect(step1.completedCount).toBe(1);
    expect(step1.nextStep?.id).toBe("hire-assign");

    // Unassigned employee does NOT complete step 2; assigning to Operations DOES
    office.hireRandomEmployee(CorpEmployeeJob.Unassigned);
    office.avgEnergy = 75;
    office.avgMorale = 75;
    expect(getCorporationOnboardingChecklist(corp, IndustriesData).completedCount).toBe(1);

    office.autoAssignJob(CorpEmployeeJob.Operations, 1);
    const step2 = getCorporationOnboardingChecklist(corp, IndustriesData);
    expect(step2.completedCount).toBe(2);
    expect(step2.nextStep?.id).toBe("set-sell-orders");

    // Selling Plants at $0 (discard) MUST NOT complete step 3 and MUST be flagged in discardingOutputs
    sellMaterial(warehouse.materials.Plants, "MAX", "0");
    expect(getCorporationOnboardingChecklist(corp, IndustriesData).completedCount).toBe(2);

    const diagDiscard = getDivisionDiagnostics(corp, agri, CityName.Sector12, IndustriesData);
    expect(diagDiscard.discardingOutputs).toEqual(["Plants"]);
    expect(diagDiscard.missingSellOutputs).toEqual(["Food"]);
    expect(diagDiscard.lowEnergy).toBe(true);
    expect(diagDiscard.lowMorale).toBe(true);

    // Setting Plants to MAX @ MP completes step 3
    sellMaterial(warehouse.materials.Plants, "MAX", "MP");
    const step3 = getCorporationOnboardingChecklist(corp, IndustriesData);
    expect(step3.completedCount).toBe(3);
    expect(step3.nextStep?.id).toBe("smart-supply-morale");

    // Unlocking Smart Supply completes step 4 and flags smartSupplyUnlockedButOff when disabled in warehouse
    corp.unlocks.add(CorpUnlockName.SmartSupply);
    warehouse.smartSupplyEnabled = false;
    warehouse.size = 100;
    warehouse.sizeUsed = 100;
    office.hireRandomEmployee(CorpEmployeeJob.Unassigned);

    const diagFull = getDivisionDiagnostics(corp, agri, CityName.Sector12, IndustriesData);
    expect(diagFull.warehouseFull).toBe(true);
    expect(diagFull.smartSupplyUnlockedButOff).toBe(true);
    expect(diagFull.unassignedCount).toBe(1);

    const step4 = getCorporationOnboardingChecklist(corp, IndustriesData);
    expect(step4.completedCount).toBe(4);
    expect(step4.nextStep?.id).toBe("positive-profit");

    // Positive net profit completes 5/5
    corp.revenue = 1000;
    corp.expenses = 400;
    const step5 = getCorporationOnboardingChecklist(corp, IndustriesData);
    expect(step5.completedCount).toBe(5);
    expect(step5.nextStep).toBeNull();
    expect(step5.autoCollapsed).toBe(false);

    // Auto-collapse triggers at fundingRound >= 2 or public === true
    corp.fundingRound = 2;
    expect(getCorporationOnboardingChecklist(corp, IndustriesData).autoCollapsed).toBe(true);
    corp.fundingRound = 0;
    corp.public = true;
    expect(getCorporationOnboardingChecklist(corp, IndustriesData).autoCollapsed).toBe(true);

    // Product-only recommended starter (Restaurant) can also satisfy step 3 via product sell order
    const restCorp = createFreshCorp(500e9);
    createDivision(restCorp, IndustryType.Restaurant, "Bistro");
    const bistro = restCorp.divisions.get("Bistro");
    if (!bistro) throw new Error("Expected Bistro");
    makeProduct(restCorp, bistro, CityName.Sector12, "Burger", 1e9, 1e9);
    const burger = bistro.products.get("Burger");
    if (!burger) throw new Error("Expected Burger product");
    expect(getCorporationOnboardingChecklist(restCorp, IndustriesData).steps[2]?.done).toBe(false);
    sellProduct(burger, CityName.Sector12, "MAX", "MP", false);
    expect(getCorporationOnboardingChecklist(restCorp, IndustriesData).steps[2]?.done).toBe(true);
  });

  test("U12A-2: CorporationRoot clears Overview by 200px, Overview Setup Guide navigates to NewDivisionTab via 1-click CTA, and Hide/Show + auto-collapse work cleanly", () => {
    const corp = createFreshCorp(150e9);

    act(() => {
      ReactDOM.render(withTheme(<CorporationRoot />), host);
    });
    expect(hasResponsivePaddingRight(host.firstElementChild, "200px")).toBe(true);
    expect(host.textContent).toContain("Corporation Setup Guide (0/5)");
    expect(host.textContent).toContain("Create your first division");
    expect(host.textContent).not.toContain("Shady Accounting");
    expect(host.textContent).not.toContain("Government Partnership");

    // Hide Guide collapses banner; Show Guide restores it
    const hideBtn = findButtonByText(host, "Hide Guide");
    expect(hideBtn).toBeDefined();
    act(() => {
      hideBtn?.click();
    });
    expect(isCorpGuideDismissed()).toBe(true);
    expect(host.textContent).not.toContain("Corporation Setup Guide (0/5)");
    const showBtn = findButtonByText(host, "Show Guide (0/5)");
    expect(showBtn).toBeDefined();
    act(() => {
      showBtn?.click();
    });
    expect(isCorpGuideDismissed()).toBe(false);
    expect(host.textContent).toContain("Corporation Setup Guide (0/5)");

    // 1-click Create First Division CTA switches directly to NewDivisionTab
    const createFirstBtn = findButtonByText(host, "Create First Division");
    expect(createFirstBtn).toBeDefined();
    act(() => {
      createFirstBtn?.click();
    });
    expect(host.textContent).toContain("Create a new division to expand into a new industry:");

    // Auto-collapse on public corp (when user has not manually overridden)
    resetCorpGuideDismissal();
    corp.public = true;
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
      ReactDOM.render(withTheme(<CorporationRoot />), host);
    });
    expect(host.textContent).toContain("Show Guide");
    expect(host.textContent).not.toContain("Hide Guide");
  });

  test("U12A-3: NewDivisionTab marks (Recommended) starter industries, validates empty/Overview/duplicate names and insufficient funds, and creates valid divisions", () => {
    const corp = createFreshCorp(150e9);
    createDivision(corp, IndustryType.Agriculture, "ExistingDiv");
    const setDivisionNameSpy = jest.fn();

    act(() => {
      ReactDOM.render(
        withTheme(
          <Context.Corporation.Provider value={corp}>
            <NewDivisionTab setDivisionName={setDivisionNameSpy} />
          </Context.Corporation.Provider>,
        ),
        host,
      );
    });

    // Default selected industry is Agriculture (first alphabetically) and marked (Recommended)
    expect(host.textContent).toContain("Agriculture (Recommended)");

    const input = host.querySelector<HTMLInputElement>("input[type='text']");
    if (!input) throw new Error("Expected division name input");
    const expandBtn = findButtonByText(host, "Expand");
    if (!expandBtn) throw new Error("Expected Expand button");

    // Empty / whitespace name disables Expand
    expect(expandBtn.disabled).toBe(true);
    act(() => {
      setNativeInputValue(input, "   ");
    });
    expect(expandBtn.disabled).toBe(true);

    // Forbidden "Overview" name displays error & disables Expand
    act(() => {
      setNativeInputValue(input, "Overview");
    });
    expect(expandBtn.disabled).toBe(true);
    expect(host.textContent).toContain("Division name cannot be 'Overview'.");

    // Duplicate division name displays error & disables Expand
    act(() => {
      setNativeInputValue(input, "ExistingDiv");
    });
    expect(expandBtn.disabled).toBe(true);
    expect(host.textContent).toContain("A division named 'ExistingDiv' already exists.");

    // Insufficient funds displays exact deficit hint & disables Expand
    corp.funds = 10e9; // Agriculture costs 40b -> 30b deficit
    act(() => {
      setNativeInputValue(input, "FreshFarm");
    });
    expect(expandBtn.disabled).toBe(true);
    expect(host.textContent).toContain(`Need ${formatMoney(30e9)} more in Corp funds`);

    // NaN funds also disables Expand cleanly without rendering "NaN"
    corp.funds = Number.NaN;
    act(() => {
      ReactDOM.render(
        withTheme(
          <Context.Corporation.Provider value={corp}>
            <NewDivisionTab setDivisionName={setDivisionNameSpy} />
          </Context.Corporation.Provider>,
        ),
        host,
      );
    });
    expect(expandBtn.disabled).toBe(true);
    expect(host.textContent).toContain("Insufficient corporation funds");
    expect(host.textContent).not.toContain("NaN");

    // Sufficient funds + valid name enables Expand and creates division cleanly
    corp.funds = 100e9;
    act(() => {
      ReactDOM.render(
        withTheme(
          <Context.Corporation.Provider value={corp}>
            <NewDivisionTab setDivisionName={setDivisionNameSpy} />
          </Context.Corporation.Provider>,
        ),
        host,
      );
    });
    expect(expandBtn.disabled).toBe(false);
    act(() => {
      expandBtn.click();
    });
    expect(corp.divisions.has("FreshFarm")).toBe(true);
    expect(setDivisionNameSpy).toHaveBeenCalledWith("FreshFarm");
  });

  test("U12A-4: MaterialElem renders live sell price & $0 discard warning, SellMaterialModal provides Set MAX / MP & Stop Selling presets + live discard warning, and DivisionWarehouse displays live diagnostic banners", () => {
    jest.useFakeTimers();
    const corp = createFreshCorp(500e9);
    corp.unlocks.add(CorpUnlockName.SmartSupply);
    createDivision(corp, IndustryType.Agriculture, "Agri");
    const agri = corp.divisions.get("Agri");
    if (!agri) throw new Error("Expected Agri");
    const warehouse = agri.warehouses[CityName.Sector12];
    if (!warehouse) throw new Error("Expected warehouse");
    warehouse.smartSupplyEnabled = false;
    warehouse.size = 100;
    warehouse.sizeUsed = 100;

    // 1. DivisionWarehouse shows full warehouse, Smart Supply off, and missing sell order banners
    act(() => {
      ReactDOM.render(
        withTheme(
          <Context.Corporation.Provider value={corp}>
            <Context.Division.Provider value={agri}>
              <DivisionWarehouse
                corp={corp}
                division={agri}
                warehouse={warehouse}
                currentCity={CityName.Sector12}
                rerender={() => {}}
              />
            </Context.Division.Provider>
          </Context.Corporation.Provider>,
        ),
        host,
      );
    });
    expect(host.textContent).toContain("Warehouse is full! Production is stalled");
    expect(host.textContent).toContain("Smart Supply is unlocked but disabled in this city");
    expect(host.textContent).toContain("No Sell order set for: Plants, Food");

    // 2. MaterialElem shows Sell (0) initially, then Sell (0.000/MAX @ $0) with discard tooltip when discarding, then Sell (0.000/MAX @ MP)
    const plants = warehouse.materials.Plants;
    sellMaterial(plants, "MAX", "0");
    act(() => {
      ReactDOM.render(
        withTheme(
          <Context.Corporation.Provider value={corp}>
            <Context.Division.Provider value={agri}>
              <MaterialElem
                warehouse={warehouse}
                city={CityName.Sector12}
                mat={plants}
                rerender={() => {}}
                isOutputMaterial={true}
              />
            </Context.Division.Provider>
          </Context.Corporation.Provider>,
        ),
        host,
      );
    });
    const discardBtn = Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find((b) =>
      b.textContent?.includes("Sell ("),
    );
    expect(discardBtn?.textContent).toContain("Sell (0.000/MAX @ $0)");
    act(() => {
      discardBtn?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      jest.advanceTimersByTime(500);
    });
    expect(document.body.textContent).toContain("Selling at $0 discards this material for free");

    // Set to MAX @ MP -> fixed dead-JSX bug now renders @ MP directly on the button
    sellMaterial(plants, "MAX", "MP");
    act(() => {
      ReactDOM.render(
        withTheme(
          <Context.Corporation.Provider value={corp}>
            <Context.Division.Provider value={agri}>
              <MaterialElem
                warehouse={warehouse}
                city={CityName.Sector12}
                mat={plants}
                rerender={() => {}}
                isOutputMaterial={true}
              />
            </Context.Division.Provider>
          </Context.Corporation.Provider>,
        ),
        host,
      );
    });
    const mpBtn = Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find((b) =>
      b.textContent?.includes("Sell ("),
    );
    expect(mpBtn?.textContent).toContain("Sell (0.000/MAX @ MP)");

    // Empty price string vs negative price are distinguished on MaterialElem
    plants.desiredSellAmount = "MAX";
    plants.desiredSellPrice = "";
    act(() => {
      ReactDOM.render(
        withTheme(
          <Context.Corporation.Provider value={corp}>
            <Context.Division.Provider value={agri}>
              <MaterialElem
                warehouse={warehouse}
                city={CityName.Sector12}
                mat={plants}
                rerender={() => {}}
                isOutputMaterial={true}
              />
            </Context.Division.Provider>
          </Context.Corporation.Provider>,
        ),
        host,
      );
    });
    expect(host.textContent).toContain("Sell (0.000/MAX @ no price)");

    plants.desiredSellPrice = -5;
    act(() => {
      ReactDOM.render(
        withTheme(
          <Context.Corporation.Provider value={corp}>
            <Context.Division.Provider value={agri}>
              <MaterialElem
                warehouse={warehouse}
                city={CityName.Sector12}
                mat={plants}
                rerender={() => {}}
                isOutputMaterial={true}
              />
            </Context.Division.Provider>
          </Context.Corporation.Provider>,
        ),
        host,
      );
    });
    expect(host.textContent).toContain("Sell (0.000/MAX @ invalid price)");

    // 3. SellMaterialModal: fresh empty price vs $0 discard warning, Market-TA toggle, and presets (Set MAX / MP & Stop Selling (0))
    const onCloseSpy = jest.fn();
    const rerenderSpy = jest.fn();
    plants.desiredSellAmount = 0;
    plants.desiredSellPrice = "";
    plants.marketTa1 = false;
    plants.marketTa2 = false;
    agri.researched.add("Market-TA.I");
    act(() => {
      ReactDOM.render(
        withTheme(
          <SellMaterialModal open={true} onClose={onCloseSpy} mat={plants} div={agri} rerender={rerenderSpy} />,
        ),
        host,
      );
    });
    const amtInput = document.body.querySelector<HTMLInputElement>("input[placeholder='Sell amount']");
    const priceInput = document.body.querySelector<HTMLInputElement>("input[placeholder='Sell price']");
    if (!amtInput || !priceInput) throw new Error("Expected SellMaterialModal inputs");

    // Fresh material (desiredSellPrice === "") with amount "MAX" shows empty-price guidance and NOT $0 discard warning
    act(() => {
      setNativeInputValue(amtInput, "MAX");
    });
    expect(document.body.textContent).toContain(
      "Enter a sell price (e.g. 'MP' for Market Price) — empty price cannot be saved.",
    );
    expect(document.body.textContent).not.toContain("Warning: Price is 0");

    // Typing price "0" switches cleanly to $0 discard warning
    act(() => {
      setNativeInputValue(priceInput, "0");
    });
    expect(document.body.textContent).toContain("Warning: Price is 0 — this will discard the material for $0 revenue.");
    expect(document.body.textContent).not.toContain("empty price cannot be saved");

    // Toggling Market-TA.I while open immediately overrides pricing and clears the discard warning
    const ta1Checkbox = document.body.querySelector<HTMLInputElement>("input[type='checkbox']");
    expect(ta1Checkbox).not.toBeNull();
    act(() => {
      ta1Checkbox?.click();
    });
    expect(plants.marketTa1).toBe(true);
    expect(document.body.textContent).not.toContain("Warning: Price is 0");
    act(() => {
      ta1Checkbox?.click();
    });
    expect(plants.marketTa1).toBe(false);
    expect(document.body.textContent).toContain("Warning: Price is 0 — this will discard the material for $0 revenue.");
    rerenderSpy.mockClear();

    // Clicking "Set MAX / MP" clears discard warning and sets inputs to MAX / MP
    const setMaxMpBtn = findButtonByText(document.body, "Set MAX / MP");
    expect(setMaxMpBtn).toBeDefined();
    act(() => {
      setMaxMpBtn?.click();
    });
    expect(amtInput.value).toBe("MAX");
    expect(priceInput.value).toBe("MP");
    expect(document.body.textContent).not.toContain("Warning: Price is 0");

    // Clicking Confirm persists MAX / MP to Material and calls rerender + onClose
    const confirmBtn = findButtonByText(document.body, "Confirm");
    expect(confirmBtn).toBeDefined();
    act(() => {
      confirmBtn?.click();
    });
    expect(plants.desiredSellAmount).toBe("MAX");
    expect(plants.desiredSellPrice).toBe("MP");
    expect(rerenderSpy).toHaveBeenCalledTimes(1);
    expect(onCloseSpy).toHaveBeenCalledTimes(1);

    // Reopening syncs inputs and "Stop Selling (0)" sets 0 / 0 cleanly
    onCloseSpy.mockClear();
    act(() => {
      ReactDOM.render(withTheme(<SellMaterialModal open={false} onClose={onCloseSpy} mat={plants} div={agri} />), host);
      ReactDOM.render(withTheme(<SellMaterialModal open={true} onClose={onCloseSpy} mat={plants} div={agri} />), host);
    });
    const reopenedAmt = document.body.querySelector<HTMLInputElement>("input[placeholder='Sell amount']");
    const reopenedPrice = document.body.querySelector<HTMLInputElement>("input[placeholder='Sell price']");
    expect(reopenedAmt?.value).toBe("MAX");
    expect(reopenedPrice?.value).toBe("MP");

    const stopSellingBtn = findButtonByText(document.body, "Stop Selling (0)");
    expect(stopSellingBtn).toBeDefined();
    act(() => {
      stopSellingBtn?.click();
    });
    expect(reopenedAmt?.value).toBe("0");
    expect(reopenedPrice?.value).toBe("0");
    expect(document.body.textContent).not.toContain("Warning: Price is 0");
  });

  test("U12A-5: DivisionOffice preserves auditQ11c button order while showing max morale/energy & tooltips, FindInvestorsModal shows Funding Round + profit warning, and GoPublicModal warns of forfeited rounds", () => {
    jest.useFakeTimers();
    const corp = createFreshCorp(500e9);
    createDivision(corp, IndustryType.Agriculture, "Agri");
    const agri = corp.divisions.get("Agri");
    if (!agri) throw new Error("Expected Agri");
    const office = agri.offices[CityName.Sector12];
    if (!office) throw new Error("Expected office");

    office.hireRandomEmployee(CorpEmployeeJob.Operations);
    office.hireRandomEmployee(CorpEmployeeJob.Unassigned);
    office.avgEnergy = 72;
    office.avgMorale = 68;

    // 1. DivisionOffice shows avg / max morale & energy, tooltips, and keeps Operations unassign button at index 1
    act(() => {
      ReactDOM.render(
        withTheme(
          <Context.Corporation.Provider value={corp}>
            <Context.Division.Provider value={agri}>
              <DivisionOffice office={office} rerender={() => {}} />
            </Context.Division.Provider>
          </Context.Corporation.Provider>,
        ),
        host,
      );
    });
    expect(host.textContent).toContain("68.000 / 100.000");
    expect(host.textContent).toContain("72.000 / 100.000");

    const opsRow = Array.from(host.querySelectorAll("tr")).find((row) => row.textContent?.includes("Operations"));
    expect(opsRow).toBeDefined();
    const opsButtons = opsRow?.querySelectorAll<HTMLButtonElement>("button");
    expect(opsButtons?.length).toBe(2);
    expect(opsButtons?.[1]?.disabled).toBe(false);

    const unassignedLabel = Array.from(host.querySelectorAll("p")).find((el) =>
      el.textContent?.includes("Unassigned Employees:"),
    );
    expect(unassignedLabel).toBeDefined();
    act(() => {
      unassignedLabel?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      jest.advanceTimersByTime(500);
    });
    expect(document.body.textContent).toContain(
      "Assign employees to Operations, Engineer, Business, Management, or R&D",
    );

    // 2. FindInvestorsModal shows Funding Round 1 of 4 & non-profitable warning; hides warning once profitable
    corp.fundingRound = 0;
    corp.revenue = 100;
    corp.expenses = 500;
    act(() => {
      ReactDOM.render(
        withTheme(
          <Context.Corporation.Provider value={corp}>
            <FindInvestorsModal open={true} onClose={() => {}} rerender={() => {}} />
          </Context.Corporation.Provider>,
        ),
        host,
      );
    });
    expect(document.body.textContent).toContain("Funding Round 1 of 4");
    expect(document.body.textContent).toContain("Your corporation is not profitable yet");

    corp.fundingRound = 2;
    corp.revenue = 5000;
    corp.expenses = 1000;
    act(() => {
      ReactDOM.render(
        withTheme(
          <Context.Corporation.Provider value={corp}>
            <FindInvestorsModal open={true} onClose={() => {}} rerender={() => {}} />
          </Context.Corporation.Provider>,
        ),
        host,
      );
    });
    expect(document.body.textContent).toContain("Funding Round 3 of 4");
    expect(document.body.textContent).not.toContain("Your corporation is not profitable yet");

    // Exhausted funding rounds (round === 4) and public corps show clean fallback without Accept or bogus Round 4 header
    corp.fundingRound = 4;
    corp.revenue = 0;
    corp.expenses = 500;
    act(() => {
      ReactDOM.render(
        withTheme(
          <Context.Corporation.Provider value={corp}>
            <FindInvestorsModal open={true} onClose={() => {}} rerender={() => {}} />
          </Context.Corporation.Provider>,
        ),
        host,
      );
    });
    expect(document.body.textContent).toContain("No further private funding rounds are available.");
    expect(document.body.textContent).not.toContain("Funding Round");
    expect(document.body.textContent).not.toContain("Your corporation is not profitable yet");
    expect(findButtonByText(document.body, "Accept")).toBeUndefined();
    expect(findButtonByText(document.body, "Close")).toBeDefined();

    corp.fundingRound = 1;
    corp.public = true;
    act(() => {
      ReactDOM.render(
        withTheme(
          <Context.Corporation.Provider value={corp}>
            <FindInvestorsModal open={true} onClose={() => {}} rerender={() => {}} />
          </Context.Corporation.Provider>,
        ),
        host,
      );
    });
    expect(document.body.textContent).toContain("No further private funding rounds are available.");
    expect(findButtonByText(document.body, "Accept")).toBeUndefined();
    corp.public = false;

    // 3. GoPublicModal warns about remaining private investor rounds, and hides warning when 0 rounds remain
    corp.fundingRound = 1;
    act(() => {
      ReactDOM.render(
        withTheme(
          <Context.Corporation.Provider value={corp}>
            <GoPublicModal open={true} onClose={() => {}} rerender={() => {}} />
          </Context.Corporation.Provider>,
        ),
        host,
      );
    });
    expect(document.body.textContent).toContain(
      "Going public permanently forfeits 3 remaining private investor round(s).",
    );

    corp.fundingRound = 4;
    act(() => {
      ReactDOM.render(
        withTheme(
          <Context.Corporation.Provider value={corp}>
            <GoPublicModal open={true} onClose={() => {}} rerender={() => {}} />
          </Context.Corporation.Provider>,
        ),
        host,
      );
    });
    expect(document.body.textContent).not.toContain("permanently forfeits");
  });
});
