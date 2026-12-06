import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { TTheme } from "../../src/Themes/ui/Theme";
import { Player } from "@player";
import { CityName, LocationName, LocationType } from "@enums";
import { Cities } from "../../src/Locations/Cities";
import { Locations } from "../../src/Locations/Locations";
import { LocationCity } from "../../src/Locations/ui/City";
import { TechVendorLocation } from "../../src/Locations/ui/TechVendorLocation";
import { PurchaseServerModal } from "../../src/Locations/ui/PurchaseServerModal";
import { getCloudServerLimit, purchaseServer } from "../../src/Server/ServerPurchases";
import { GetServer } from "../../src/Server/AllServers";
import { Settings } from "../../src/Settings/Settings";
import { AlertEvents } from "../../src/ui/React/AlertManager";
import { ITutorial, iTutorialSteps } from "../../src/InteractiveTutorial";
import { InteractiveTutorialRoot } from "../../src/ui/InteractiveTutorial/InteractiveTutorialRoot";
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

describe("Wave U1 — New-Player Onboarding & First-Server UX Polish", () => {
  let host: HTMLDivElement;
  let origDisableAscii: boolean;
  let origTutorialStep: iTutorialSteps;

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
    origTutorialStep = ITutorial.currStep;
    Settings.DisableASCIIArt = false;
    Player.city = CityName.Sector12;
    Player.money = 1e7;
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    Settings.DisableASCIIArt = origDisableAscii;
    ITutorial.currStep = origTutorialStep;
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test("U1-1a: City ASCII map uses distinct V for TechVendor and T for TravelAgency across all cities with hover tooltips", () => {
    jest.useFakeTimers();

    for (const cityName of Object.values(CityName)) {
      Player.city = cityName;
      act(() => {
        ReactDOM.render(withTheme(React.createElement(LocationCity)), host);
      });

      const travelEl = host.querySelector(`[aria-label="${LocationName.TravelAgency}"]`);
      expect(travelEl).not.toBeNull();
      expect(travelEl?.textContent).toBe("T");

      for (const locName of Cities[cityName].locations) {
        const loc = Locations[locName];
        if (!loc || !loc.types.includes(LocationType.TechVendor)) continue;
        const vendorEl = host.querySelector(`[aria-label="${loc.name}"]`);
        expect(vendorEl).not.toBeNull();
        expect(vendorEl?.textContent).toBe("V");
      }
    }

    // Verify hover tooltip on Alpha Enterprises (Sector-12) explains Tech Vendor & RAM range without clobbering aria-label
    Player.city = CityName.Sector12;
    act(() => {
      ReactDOM.render(withTheme(React.createElement(LocationCity)), host);
    });

    const alphaEl = host.querySelector(`[aria-label="${LocationName.Sector12AlphaEnterprises}"]`);
    expect(alphaEl).not.toBeNull();
    act(() => {
      alphaEl?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      jest.advanceTimersByTime(500);
    });

    const tooltipEl = document.body.querySelector('[role="tooltip"]');
    expect(tooltipEl).not.toBeNull();
    expect(tooltipEl?.textContent).toContain("Alpha Enterprises");
    expect(tooltipEl?.textContent).toContain("Tech Vendor");
    expect(tooltipEl?.textContent).toContain("Cloud Servers");
    expect(tooltipEl?.textContent).toContain("TOR");
  });

  test("U1-1b: City map renders a dynamic Map Legend distinguishing V (Tech Vendor) and T (Travel Agency)", () => {
    // Sector-12 has TechVendor (V) and TravelAgency (T), but no Casino (¢)
    Player.city = CityName.Sector12;
    act(() => {
      ReactDOM.render(withTheme(React.createElement(LocationCity)), host);
    });
    const sector12Legend = host.querySelector('[data-testid="city-map-legend"]');
    expect(sector12Legend).not.toBeNull();
    expect(sector12Legend?.textContent).toContain("Map Legend");
    expect(sector12Legend?.textContent).toContain("V");
    expect(sector12Legend?.textContent).toContain("Tech Vendor");
    expect(sector12Legend?.textContent).toContain("T");
    expect(sector12Legend?.textContent).toContain("Travel Agency");
    expect(sector12Legend?.textContent).not.toContain("Casino");

    // Aevum has TechVendor (V), TravelAgency (T), and Casino (¢)
    Player.city = CityName.Aevum;
    act(() => {
      ReactDOM.render(withTheme(React.createElement(LocationCity)), host);
    });
    const aevumLegend = host.querySelector('[data-testid="city-map-legend"]');
    expect(aevumLegend?.textContent).toContain("Tech Vendor");
    expect(aevumLegend?.textContent).toContain("Travel Agency");
    expect(aevumLegend?.textContent).toContain("Casino");

    // Chongqing has TravelAgency (T) but no TechVendor (V)
    Player.city = CityName.Chongqing;
    act(() => {
      ReactDOM.render(withTheme(React.createElement(LocationCity)), host);
    });
    const chongqingLegend = host.querySelector('[data-testid="city-map-legend"]');
    expect(chongqingLegend?.textContent).toContain("Travel Agency");
    expect(chongqingLegend?.textContent).not.toContain("Tech Vendor");
  });

  test("U1-1c: ListCity (DisableASCIIArt) annotates Tech Vendor entries with Servers / RAM / TOR", () => {
    Settings.DisableASCIIArt = true;
    Player.city = CityName.Sector12;
    act(() => {
      ReactDOM.render(withTheme(React.createElement(LocationCity)), host);
    });

    const buttons = Array.from(host.querySelectorAll("button"));
    const alphaBtn = buttons.find((btn) => btn.textContent?.includes(LocationName.Sector12AlphaEnterprises));
    expect(alphaBtn).toBeDefined();
    expect(alphaBtn?.textContent).toContain("Tech Vendor");
    expect(alphaBtn?.textContent).toContain("Servers");
  });

  test("U1-1d: ASCIICity does not throw when a map slot references an undefined location", () => {
    const sector12 = Cities[CityName.Sector12];
    const originalFirst = sector12.locations[0];
    try {
      // Simulate an out-of-range / unmapped location entry without throwing
      sector12.locations[0] = "__nonexistent_location__" as LocationName;
      expect(() => {
        act(() => {
          ReactDOM.render(withTheme(React.createElement(LocationCity)), host);
        });
      }).not.toThrow();
      expect(host.textContent).toContain("*");
    } finally {
      sector12.locations[0] = originalFirst;
    }
  });

  test("U1-2: TechVendorLocation displays quota, Cloud Server vs Hacknet explanation, and 2GB vs 4GB+ RAM tip only for low-RAM vendors", () => {
    const alphaLoc = Locations[LocationName.Sector12AlphaEnterprises];
    const limit = getCloudServerLimit();

    act(() => {
      ReactDOM.render(withTheme(React.createElement(TechVendorLocation, { loc: alphaLoc })), host);
    });

    expect(host.textContent).toContain(`Cloud Servers (0 / ${limit})`);
    expect(host.textContent).toContain("Hacknet");
    expect(host.textContent).toContain("2.00GB");
    expect(host.textContent).toContain("4.00GB+");

    // High-RAM vendor (Fulcrum Technologies: 256GB–1TB) should show quota/info without cluttering with 2.00GB starter tip
    const fulcrumLoc = Locations[LocationName.AevumFulcrumTechnologies];
    act(() => {
      ReactDOM.render(withTheme(React.createElement(TechVendorLocation, { loc: fulcrumLoc })), host);
    });

    expect(host.textContent).toContain(`Cloud Servers (0 / ${limit})`);
    expect(host.textContent).not.toContain("A 2.00GB server only fits minimal scripts");
  });

  test("U1-3a: PurchaseServerModal strips whitespace visibly, blocks Enter when empty or unaffordable, and resets hostname on reopen", () => {
    const onClose = jest.fn();
    Player.money = 1e6;

    act(() => {
      ReactDOM.render(
        withTheme(React.createElement(PurchaseServerModal, { open: true, onClose, ram: 4, cost: 220000 })),
        host,
      );
    });

    const getInput = (): HTMLInputElement => {
      const el = document.body.querySelector<HTMLInputElement>('input[type="text"]');
      if (!el) throw new Error("Expected hostname text input inside PurchaseServerModal");
      return el;
    };

    // 1. Controlled whitespace stripping is reflected visibly in the input's DOM value
    act(() => {
      setNativeInputValue(getInput(), "my server ");
    });
    expect(getInput().value).toBe("myserver");

    // 2. Pressing Enter when hostname is empty must NOT purchase or close modal
    act(() => {
      setNativeInputValue(getInput(), "");
    });
    act(() => {
      getInput().dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", bubbles: true }));
    });
    expect(onClose).not.toHaveBeenCalled();
    expect(Player.purchasedServers).toHaveLength(0);

    // 3. Pressing Enter when player cannot afford must NOT purchase or close modal
    Player.money = 100;
    act(() => {
      setNativeInputValue(getInput(), "too-poor");
    });
    act(() => {
      getInput().dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", bubbles: true }));
    });
    expect(onClose).not.toHaveBeenCalled();
    expect(Player.purchasedServers).toHaveLength(0);

    // 4. Closing and reopening modal resets stale hostname input to ""
    act(() => {
      ReactDOM.render(
        withTheme(React.createElement(PurchaseServerModal, { open: false, onClose, ram: 4, cost: 220000 })),
        host,
      );
    });
    act(() => {
      ReactDOM.render(
        withTheme(React.createElement(PurchaseServerModal, { open: true, onClose, ram: 4, cost: 220000 })),
        host,
      );
    });
    expect(getInput().value).toBe("");

    // 5. Valid hostname + sufficient funds + Enter purchases server and closes modal
    Player.money = 1e6;
    act(() => {
      setNativeInputValue(getInput(), "pserv-first");
    });
    act(() => {
      getInput().dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", bubbles: true }));
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(Player.purchasedServers).toContain("pserv-first");
    expect(GetServer("pserv-first")?.maxRam).toBe(4);
  });

  test("U1-3b: purchaseServer dialog keeps legacy prefix and guides next-step scp/connect/run using actual hostname", () => {
    const emitted: (string | JSX.Element)[] = [];
    const unsub = AlertEvents.subscribe((content) => {
      emitted.push(content);
    });

    try {
      Player.money = 1e7;
      purchaseServer("pserv-0", 4);
      purchaseServer("pserv-0", 4); // deduplicated to pserv-1
    } finally {
      unsub();
    }

    expect(emitted).toHaveLength(2);

    const renderAlertText = (node: string | JSX.Element): string => {
      const box = document.createElement("div");
      act(() => {
        ReactDOM.render(withTheme(typeof node === "string" ? React.createElement("span", null, node) : node), box);
      });
      const text = box.textContent ?? "";
      act(() => {
        ReactDOM.unmountComponentAtNode(box);
      });
      return text;
    };

    const firstMsg = renderAlertText(emitted[0]);
    expect(firstMsg).toContain("Cloud server successfully purchased with hostname pserv-0");
    expect(firstMsg).toContain("scp <script.js> pserv-0");
    expect(firstMsg).toContain("connect pserv-0");
    expect(firstMsg).toContain("run <script.js>");

    const secondMsg = renderAlertText(emitted[1]);
    expect(secondMsg).toContain("Cloud server successfully purchased with hostname pserv-1");
    expect(secondMsg).toContain("scp <script.js> pserv-1");
    expect(secondMsg).toContain("connect pserv-1");
  });

  test("U1-4: InteractiveTutorialRoot points new players to Tech Vendors (V) on WorldDescription and threads/handbook on TerminalTailOutcome", () => {
    // Save-schema stability: tutorial enum indices must remain unchanged
    expect(iTutorialSteps.TerminalTailOutcome).toBe(23);
    expect(iTutorialSteps.WorldDescription).toBe(27);
    expect(iTutorialSteps.End).toBe(29);

    ITutorial.currStep = iTutorialSteps.WorldDescription;
    act(() => {
      ReactDOM.render(withTheme(React.createElement(InteractiveTutorialRoot)), host);
    });
    expect(host.textContent).toContain("Map Legend");
    expect(host.textContent).toContain("Tech Vendor");
    expect(host.textContent).toContain("Alpha Enterprises");
    expect(host.textContent).toContain("Cloud Servers");
    expect(host.textContent).toContain("TOR");

    ITutorial.currStep = iTutorialSteps.TerminalTailOutcome;
    act(() => {
      ReactDOM.render(withTheme(React.createElement(InteractiveTutorialRoot)), host);
    });
    const moreTipsBtn = host.querySelector<HTMLButtonElement>('button[data-testid="tutorial-details-toggle"]');
    expect(moreTipsBtn).not.toBeNull();
    act(() => {
      moreTipsBtn?.click();
    });
    expect(host.textContent).toContain("-t");
    expect(host.textContent).toMatch(/finish(ing)? the tutorial/i);
    expect(host.textContent).toContain("cat hackers-starting-handbook.lit");
  });
});
