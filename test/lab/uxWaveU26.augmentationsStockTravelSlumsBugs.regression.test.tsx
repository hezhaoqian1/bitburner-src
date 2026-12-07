import React from "react";
import ReactDOM from "react-dom";
import { act, Simulate } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { AugmentationName, CityName } from "@enums";
import { Player } from "@player";
import { PlayerOwnedAugmentation } from "../../src/Augmentation/PlayerOwnedAugmentation";
import { InstalledAugmentations } from "../../src/Augmentation/ui/InstalledAugmentations";
import { SlumsLocation } from "../../src/Locations/ui/SlumsLocation";
import { TravelAgencyRoot } from "../../src/Locations/ui/TravelAgencyRoot";
import { TravelConfirmationModal } from "../../src/Locations/ui/TravelConfirmationModal";
import { Settings } from "../../src/Settings/Settings";
import { InfoAndPurchases } from "../../src/StockMarket/ui/InfoAndPurchases";
import { TTheme } from "../../src/Themes/ui/Theme";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function withTheme(node: React.ReactElement): React.ReactElement {
  return React.createElement(TTheme, null, node);
}

function must<T>(value: T | null | undefined, label: string): T {
  if (value === null || value === undefined) {
    throw new Error(`Expected ${label} to be present`);
  }
  return value;
}

function findButtonByText(root: ParentNode, match: string | RegExp): HTMLButtonElement | undefined {
  return Array.from(root.querySelectorAll<HTMLButtonElement>("button")).find((btn) => {
    const text = btn.textContent?.trim() ?? "";
    return typeof match === "string" ? text === match : match.test(text);
  });
}

describe("Wave U26 — InstalledAugmentations Filter/TheThread Bugs, Stock Market SF-8 Accuracy & Travel/Slums DOM-Theme Fixes", () => {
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
    Player.bitNodeN = 1;
    Player.city = CityName.Sector12;
    Player.money = 1e9;
    Player.sourceFiles.clear();
    Player.bitNodeOptions.sourceFileOverrides.clear();
    Player.augmentations = [];
    Player.queuedAugmentations = [];
    Player.hasWseAccount = false;
    Player.hasTixApiAccess = false;
    Player.has4SData = false;
    Player.has4SDataTixApi = false;

    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    Settings.DisableASCIIArt = origDisableAscii;
    jest.restoreAllMocks();
  });

  function render(node: React.ReactElement): void {
    act(() => {
      ReactDOM.render(withTheme(node), host);
    });
  }

  test("U26-1: InstalledAugmentations hides stale detail pane on 0 filter matches, offers Clear empty state & match count, and displays TheThread Roman numeral level", () => {
    const threadAug = new PlayerOwnedAugmentation(AugmentationName.TheThread);
    threadAug.level = 3;
    Player.augmentations = [new PlayerOwnedAugmentation(AugmentationName.BitWire), threadAug];

    render(<InstalledAugmentations />);
    expect(host.textContent).toContain(`${AugmentationName.TheThread} III`);

    const filterInput = must(
      host.querySelector<HTMLInputElement>('input[placeholder="Filter installed augmentations"]'),
      "Filter input",
    );

    // Filter to 0 matches -> MUST NOT keep rendering stale BitWire detail in right pane; MUST show empty state + Clear button
    act(() => {
      filterInput.value = "zzznomatch";
      Simulate.change(filterInput);
    });
    expect(host.textContent).toContain('No installed augmentations match "zzznomatch"');
    expect(host.textContent).not.toContain("BitWire");
    const clearBtn = must(findButtonByText(host, "Clear"), "Clear filter button");

    // Clicking Clear restores both augmentations cleanly
    act(() => {
      clearBtn.click();
    });
    expect(filterInput.value).toBe("");
    expect(host.textContent).toContain("BitWire");
    expect(host.textContent).toContain(`${AugmentationName.TheThread} III`);

    // Partial match shows filtered count caption
    act(() => {
      filterInput.value = "BitWire";
      Simulate.change(filterInput);
    });
    expect(host.textContent).toContain("Showing 1 of 2");
  });

  test("U26-2: StockMarket InfoAndPurchases gives SF-8 accurate BitNode reset copy, recognizes all-overridden SF saves, and fixes 'Lets you' tooltip grammar", () => {
    // 1. Active SF-8.1 -> WSE & TIX API are permanent across BitNodes, only 4S Market Data resets!
    Player.sourceFiles.set(8, 1);
    render(<InfoAndPurchases rerender={() => {}} />);
    expect(host.textContent).toContain(
      "Changing BitNodes resets 4S Market Data access, while SF-8 keeps WSE Account & TIX API.",
    );
    expect(host.textContent).not.toContain("Changing BitNodes resets WSE/TIX/4S access as well.");

    // 2. Owned SF-1.2 overridden to 0 (no active SFs) -> still shows BitNode reset note (and WSE/TIX/4S reset since SF-8 is not active)
    Player.sourceFiles.clear();
    Player.sourceFiles.set(1, 2);
    Player.bitNodeOptions.sourceFileOverrides.set(1, 0);
    render(<InfoAndPurchases rerender={() => {}} />);
    expect(host.textContent).toContain("Changing BitNodes resets WSE/TIX/4S access as well.");

    // 3. Owned SF-8 overridden to 0 -> clarifies WSE & TIX API are kept whenever SF-8 is active in the next BitNode
    Player.sourceFiles.clear();
    Player.sourceFiles.set(8, 1);
    Player.bitNodeOptions.sourceFileOverrides.set(8, 0);
    render(<InfoAndPurchases rerender={() => {}} />);
    expect(host.textContent).toContain(
      "Changing BitNodes resets 4S Market Data access; WSE Account & TIX API are kept whenever SF-8 is active.",
    );
  });

  test("U26-3: TravelAgencyRoot (DisableASCIIArt) and TravelConfirmationModal render valid HTML with zero <button><p> nesting", () => {
    Settings.DisableASCIIArt = true;
    render(<TravelAgencyRoot />);
    expect(host.textContent).toContain("Travel to Aevum");
    expect(host.querySelector("button p")).toBeNull();

    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    render(<TravelConfirmationModal city={CityName.Aevum} travel={() => {}} open={true} onClose={() => {}} />);
    expect(document.body.textContent).toContain("Travel");
    expect(document.body.querySelector("button p")).toBeNull();
  });

  test("U26-4: SlumsLocation crime sort buttons avoid variant='contained' and expose accurate aria-pressed state", () => {
    render(<SlumsLocation />);

    const defaultBtn = must(findButtonByText(host, "Default"), "Default sort button");
    const moneyBtn = must(findButtonByText(host, "Best $/sec"), "Best $/sec sort button");

    expect(defaultBtn.classList.contains("MuiButton-contained")).toBe(false);
    expect(defaultBtn.getAttribute("aria-pressed")).toBe("true");
    expect(moneyBtn.getAttribute("aria-pressed")).toBe("false");

    act(() => {
      moneyBtn.click();
    });
    expect(moneyBtn.classList.contains("MuiButton-contained")).toBe(false);
    expect(moneyBtn.getAttribute("aria-pressed")).toBe("true");
    expect(defaultBtn.getAttribute("aria-pressed")).toBe("false");
  });
});
