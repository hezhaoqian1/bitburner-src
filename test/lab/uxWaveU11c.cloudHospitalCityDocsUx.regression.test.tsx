import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { CityName, CompanyName, JobName, LocationName } from "@enums";
import { Player } from "@player";
import { AchievementsRoot } from "../../src/Achievements/AchievementsRoot";
import { currentNodeMults } from "../../src/BitNode/BitNodeMultipliers";
import { CONSTANTS } from "../../src/Constants";
import { DocumentationRoot } from "../../src/Documentation/ui/DocumentationRoot";
import { Locations } from "../../src/Locations/Locations";
import { LocationCity } from "../../src/Locations/ui/City";
import { HospitalLocation } from "../../src/Locations/ui/HospitalLocation";
import { PurchaseServerModal } from "../../src/Locations/ui/PurchaseServerModal";
import { TechVendorLocation } from "../../src/Locations/ui/TechVendorLocation";
import { AddToAllServers, GetServer } from "../../src/Server/AllServers";
import { Server } from "../../src/Server/Server";
import {
  getCloudServerLimit,
  getCloudServerMaxRam,
  getCloudServerUpgradeCost,
  purchaseServer,
} from "../../src/Server/ServerPurchases";
import { Settings } from "../../src/Settings/Settings";
import { TTheme } from "../../src/Themes/ui/Theme";
import { formatMoney, formatRam } from "../../src/ui/formatNumber";
import { Page, Router } from "../../src/ui/Router";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

jest.mock("../../src/ui/MD/MD", () => ({
  MD: () => null,
}));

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

describe("Wave U11-C — Cloud Server Fleet Management & Live Validation, Hospital/City Polish & Docs/Achievements Hygiene", () => {
  let host: HTMLDivElement;
  let savedSettings: typeof Settings | null = null;
  let savedNodeMults: typeof currentNodeMults | null = null;

  beforeAll(() => {
    savedSettings = structuredClone(Settings);
    savedNodeMults = structuredClone(currentNodeMults);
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
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    if (savedNodeMults) {
      Object.assign(currentNodeMults, structuredClone(savedNodeMults));
    }
    setupBasicTestingEnvironment();
    Player.city = CityName.Sector12;
    Player.money = 1e9;
    Player.jobs = {};
    Player.hp.max = 10;
    Player.hp.current = 10;
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    if (savedNodeMults) {
      Object.assign(currentNodeMults, structuredClone(savedNodeMults));
    }
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test("U11C-1: TechVendorLocation renders owned Cloud Server fleet with in-place RAM upgrade, vendor-limit / max-RAM / custom-RAM guards, deficit tooltips, and BitNode 0-limit / low-cap messages", () => {
    jest.useFakeTimers();
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    const alphaLoc = Locations[LocationName.Sector12AlphaEnterprises]; // 2GB..1024GB
    const fulcrumLoc = Locations[LocationName.AevumFulcrumTechnologies]; // 256GB..1TB+

    // 1. With 0 owned servers, fleet panel is hidden
    act(() => {
      ReactDOM.render(withTheme(<TechVendorLocation loc={alphaLoc} />), host);
    });
    expect(hasResponsivePaddingRight(host.firstElementChild, "180px")).toBe(true);
    expect(host.textContent).not.toContain("Your Cloud Servers (");

    // 2. Purchase servers: 4GB (upgradeable), vendorMaxRam (at Alpha vendor limit), maxCloudRam (Max RAM), custom 3GB (non-power-of-two)
    Player.money = 1e15;
    purchaseServer("pserv-0", 4);
    purchaseServer("pserv-big", alphaLoc.techVendorMaxRam);
    const maxSrv = new Server({
      hostname: "pserv-max",
      maxRam: getCloudServerMaxRam(),
      purchasedByPlayer: true,
      adminRights: true,
    });
    AddToAllServers(maxSrv);
    Player.purchasedServers.push(maxSrv.hostname);
    const customSrv = new Server({ hostname: "pserv-custom", maxRam: 3, purchasedByPlayer: true, adminRights: true });
    AddToAllServers(customSrv);
    Player.purchasedServers.push(customSrv.hostname);

    const upgradeCost8 = getCloudServerUpgradeCost("pserv-0", 8);

    // Unaffordable state: Upgrade -> 8.00GB button is disabled with exact deficit tooltip
    Player.money = 1000;
    act(() => {
      ReactDOM.render(withTheme(<TechVendorLocation loc={alphaLoc} />), host);
    });
    expect(host.textContent).toContain(`Your Cloud Servers (4 / ${getCloudServerLimit()}`);
    expect(host.textContent).toContain("Upgrading in-place only pays the RAM cost difference");
    expect(host.textContent).toContain("pserv-0");
    expect(host.textContent).toContain("pserv-big");
    expect(host.textContent).toContain(`At vendor limit (${formatRam(alphaLoc.techVendorMaxRam)})`);
    expect(host.textContent).toContain("Max RAM");
    expect(host.textContent).toContain("Custom RAM");

    const upgradeBtnDisabled = Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find((b) =>
      b.textContent?.includes("Upgrade -> 8.00GB"),
    );
    expect(upgradeBtnDisabled).toBeDefined();
    expect(upgradeBtnDisabled?.disabled).toBe(true);
    act(() => {
      upgradeBtnDisabled?.parentElement?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      jest.advanceTimersByTime(500);
    });
    expect(document.body.textContent).toContain(`Not enough money (need ${formatMoney(upgradeCost8 - 1000)} more)`);

    // Affordable state: clicking Upgrade -> 8.00GB upgrades pserv-0 in-place and deducts exact diff cost
    Player.money = upgradeCost8 + 50_000;
    act(() => {
      ReactDOM.render(withTheme(<TechVendorLocation loc={alphaLoc} />), host);
    });
    const upgradeBtnEnabled = Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find((b) =>
      b.textContent?.includes("Upgrade -> 8.00GB"),
    );
    expect(upgradeBtnEnabled?.disabled).toBe(false);
    act(() => {
      upgradeBtnEnabled?.click();
    });
    expect(GetServer("pserv-0")?.maxRam).toBe(8);
    expect(Player.money).toBeCloseTo(50_000, 4);

    // 3. BitNode 0-limit guard
    currentNodeMults.CloudServerLimit = 0;
    act(() => {
      ReactDOM.render(withTheme(<TechVendorLocation loc={alphaLoc} />), host);
    });
    expect(host.textContent).toContain("Cloud servers are disabled in this BitNode.");

    // 4. BitNode low-cap guard (maxCloudRam = 64GB < Fulcrum min 256GB)
    currentNodeMults.CloudServerLimit = 1;
    currentNodeMults.CloudServerMaxRam = 64 / 1048576;
    act(() => {
      ReactDOM.render(withTheme(<TechVendorLocation loc={fulcrumLoc} />), host);
    });
    expect(host.textContent).toContain(`This BitNode caps Cloud Servers at ${formatRam(64)}`);
  });

  test("U11C-2: PurchaseServerModal validates IP addresses, reserved hacknet prefixes, collision auto-numbering & -199 exhaustion, deficit hints, and 1-click pserv-N suggestion + Cancel", () => {
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    const onCloseSpy = jest.fn();
    Player.money = 1e9;
    purchaseServer("pserv-0", 4);

    act(() => {
      ReactDOM.render(withTheme(<PurchaseServerModal open={true} onClose={onCloseSpy} ram={4} cost={220_000} />), host);
    });

    const getInput = (): HTMLInputElement => {
      const el = document.body.querySelector<HTMLInputElement>("input[type='text']");
      if (!el) throw new Error("Expected hostname input");
      return el;
    };
    const getBuyBtn = (): HTMLButtonElement => {
      const btn = findButtonByText(document.body, "Buy");
      if (!btn) throw new Error("Expected Buy button");
      return btn;
    };

    // Initial state: empty hostname, Buy disabled, suggests first unused pserv-1
    expect(getInput().value).toBe("");
    expect(getBuyBtn().disabled).toBe(true);
    const suggestBtn = findButtonByText(document.body, "Use pserv-1");
    expect(suggestBtn).toBeDefined();

    // 1. IP address -> blocking error & Buy disabled + Enter ignored
    act(() => {
      setNativeInputValue(getInput(), "10.0.0.1");
    });
    expect(document.body.textContent).toContain("'10.0.0.1' is an IP address — enter a hostname instead.");
    expect(getBuyBtn().disabled).toBe(true);
    act(() => {
      getInput().dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", bubbles: true }));
    });
    expect(onCloseSpy).not.toHaveBeenCalled();

    // 2. Reserved prefix (hacknet-node- / hacknet-server-) -> blocking error & Buy disabled
    act(() => {
      setNativeInputValue(getInput(), "hacknet-node-0");
    });
    expect(document.body.textContent).toContain("uses a reserved prefix ('hacknet-node-' / 'hacknet-server-')");
    expect(getBuyBtn().disabled).toBe(true);

    act(() => {
      setNativeInputValue(getInput(), "hacknet-server-1");
    });
    expect(document.body.textContent).toContain("uses a reserved prefix");
    expect(getBuyBtn().disabled).toBe(true);

    // 3. Collision warning -> predicts exact safelyCreateUniqueServer resolution ('home-0') while keeping Buy enabled
    act(() => {
      setNativeInputValue(getInput(), "home");
    });
    expect(document.body.textContent).toContain("Hostname 'home' is already in use — will be created as 'home-0'.");
    expect(getBuyBtn().disabled).toBe(false);

    // 4. Exhausted -0..-199 variants -> blocking error & Buy disabled
    AddToAllServers(new Server({ hostname: "dup", maxRam: 4, purchasedByPlayer: true, adminRights: true }));
    for (let i = 0; i < 200; ++i) {
      AddToAllServers(new Server({ hostname: `dup-${i}`, maxRam: 4, purchasedByPlayer: true, adminRights: true }));
    }
    act(() => {
      setNativeInputValue(getInput(), "dup");
    });
    expect(document.body.textContent).toContain(
      "All auto-numbered variants up to -199 are already in use — choose a different name.",
    );
    expect(getBuyBtn().disabled).toBe(true);

    // 5. Deficit hint when unaffordable
    Player.money = 20_000;
    act(() => {
      setNativeInputValue(getInput(), "pserv-fresh");
    });
    expect(getBuyBtn().disabled).toBe(true);
    expect(document.body.textContent).toContain(`Not enough money (need ${formatMoney(200_000)} more)`);

    // 6. Clearing input reveals "Use pserv-1", clicking populates input, and Cancel closes modal
    Player.money = 1e9;
    act(() => {
      setNativeInputValue(getInput(), "");
    });
    const useSuggestBtn = findButtonByText(document.body, "Use pserv-1");
    expect(useSuggestBtn).toBeDefined();
    act(() => {
      useSuggestBtn?.click();
    });
    expect(getInput().value).toBe("pserv-1");
    expect(getBuyBtn().disabled).toBe(false);

    const cancelBtn = findButtonByText(document.body, "Cancel");
    expect(cancelBtn).toBeDefined();
    act(() => {
      cancelBtn?.click();
    });
    expect(onCloseSpy).toHaveBeenCalledTimes(1);
  });

  test("U11C-3: HospitalLocation shows Current HP, pricing formula, disables button at full HP, shows Free in debt, clamps negative HP cost, and preserves e.isTrusted guard", () => {
    // 1. Full HP -> disabled button ("Already at full health") & 200px Overview clearance
    Player.hp.max = 10;
    Player.hp.current = 10;
    Player.money = 1e6;
    act(() => {
      ReactDOM.render(withTheme(<HospitalLocation />), host);
    });
    expect(hasResponsivePaddingRight(host.firstElementChild, "200px")).toBe(true);
    expect(host.textContent).toContain("Current HP: 10 / 10");
    expect(host.textContent).toContain(`Treatment costs ${formatMoney(CONSTANTS.HospitalCostPerHp)} per missing HP`);
    const fullBtn = host.querySelector<HTMLButtonElement>("button");
    expect(fullBtn?.disabled).toBe(true);
    expect(fullBtn?.textContent).toContain("Already at full health");

    // 2. Injured with negative HP (-5) -> display HP clamped to 0 and cost capped at 10% of money (exact match with getHealed)
    Player.hp.current = -5;
    Player.money = 500_000; // 10% = $50k, 10 missing HP * $100k = $1m -> capped at $50k
    act(() => {
      ReactDOM.render(withTheme(<HospitalLocation />), host);
    });
    expect(host.textContent).toContain("Current HP: 0 / 10");
    const injuredBtn = host.querySelector<HTMLButtonElement>("button");
    expect(injuredBtn?.disabled).toBe(false);
    expect(injuredBtn?.textContent).toContain(formatMoney(50_000));

    // Synthetic (untrusted) click MUST NOT heal or charge player (preserves e.isTrusted guard)
    act(() => {
      injuredBtn?.click();
    });
    expect(Player.hp.current).toBe(-5);
    expect(Player.money).toBe(500_000);

    // 3. Injured while in debt -> shows Free
    Player.hp.current = 4;
    Player.money = -250;
    act(() => {
      ReactDOM.render(withTheme(<HospitalLocation />), host);
    });
    expect(host.textContent).toContain("Current HP: 4 / 10");
    expect(host.querySelector<HTMLButtonElement>("button")?.textContent).toContain("Get treatment for wounds - Free");
  });

  test("U11C-4: LocationCity adds 200px Overview clearance, H4 header + Travel Agency CTA, Tech Vendor RAM range in List mode, and [Employed] markers while preserving legend & aria-label", () => {
    jest.useFakeTimers();
    const routerSpy = jest.spyOn(Router, "toPage").mockImplementation(() => {});
    Player.city = CityName.Sector12;
    Player.jobs[CompanyName.FourSigma] = JobName.software0;

    // 1. ASCII mode: pr: 200px, H4 city heading, Travel Agency CTA, legend & [Employed] tooltip
    Settings.DisableASCIIArt = false;
    act(() => {
      ReactDOM.render(withTheme(<LocationCity />), host);
    });
    expect(hasResponsivePaddingRight(host.firstElementChild, "200px")).toBe(true);
    expect(host.querySelector("h4")?.textContent).toBe(CityName.Sector12);
    expect(host.querySelector('[data-testid="city-map-legend"]')).not.toBeNull();

    const travelBtn = findButtonByText(host, "Travel Agency");
    expect(travelBtn).toBeDefined();
    act(() => {
      travelBtn?.click();
    });
    expect(routerSpy).toHaveBeenCalledWith(Page.Travel);

    const fourSigmaMarker = host.querySelector(`[aria-label="${LocationName.Sector12FourSigma}"]`);
    expect(fourSigmaMarker).not.toBeNull();
    act(() => {
      fourSigmaMarker?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      jest.advanceTimersByTime(500);
    });
    expect(document.body.textContent).toContain("Four Sigma — Company (Jobs) [Employed]");

    // 2. List mode: shows Tech Vendor RAM range inline, [Employed] marker, and zero <br> soup
    Settings.DisableASCIIArt = true;
    act(() => {
      ReactDOM.render(withTheme(<LocationCity />), host);
    });
    const alphaLoc = Locations[LocationName.Sector12AlphaEnterprises];
    expect(host.textContent).toContain(
      `(${formatRam(alphaLoc.techVendorMinRam)}–${formatRam(alphaLoc.techVendorMaxRam)})`,
    );
    expect(host.textContent).toContain("Four Sigma — Company (Jobs) [Employed]");
    expect(host.querySelectorAll("br")).toHaveLength(0);
  });

  test("U11C-5: DocumentationRoot clears scroll timeout on unmount & adds 200px Overview padding, and AchievementsRoot clears Overview by 200px with responsive category grid", () => {
    jest.useFakeTimers();
    const scrollSpy = jest.spyOn(window, "scrollTo").mockImplementation(() => {});

    // 1. DocumentationRoot: toolbar & content both have pr: 200px, and unmounting cancels pending scrollTo timer
    act(() => {
      ReactDOM.render(withTheme(<DocumentationRoot />), host);
    });
    const docChildren = Array.from(host.children);
    expect(docChildren.length).toBeGreaterThanOrEqual(2);
    expect(hasResponsivePaddingRight(docChildren[0] ?? null, "200px")).toBe(true);
    expect(hasResponsivePaddingRight(docChildren[1] ?? null, "200px")).toBe(true);

    // Unmount before timer fires -> scrollTo MUST NOT be called!
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    act(() => {
      jest.runAllTimers();
    });
    expect(scrollSpy).not.toHaveBeenCalled();

    // 2. AchievementsRoot clears Overview by 200px and renders responsive AchievementCategory grid
    act(() => {
      ReactDOM.render(withTheme(<AchievementsRoot />), host);
    });
    expect(hasResponsivePaddingRight(host.firstElementChild, "200px")).toBe(true);
    expect(getEmotionCssText()).toContain("minmax(min(100%, 620px), 620px)");
  });
});
