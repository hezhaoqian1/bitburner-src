import React from "react";
import ReactDOM from "react-dom";
import { act, Simulate } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { Player } from "@player";
import { BitverseRoot } from "../../src/BitNode/ui/BitverseRoot";
import { PortalModal } from "../../src/BitNode/ui/PortalModal";
import { BitFlumeEvent, BitFlumeModal } from "../../src/BitNode/ui/BitFlumeModal";
import { Settings } from "../../src/Settings/Settings";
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

describe("Wave U23 — First Time Choosing a BitNode / BitVerse Guidance & Override Accuracy", () => {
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
    Player.sourceFiles.clear();
    Player.bitNodeOptions.sourceFileOverrides.clear();
    Player.skills.intelligence = 0;
    Player.exp.intelligence = 0;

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

  test("U23-1: BitverseRoot shows single restrained starter banner (<=2 owned SF levels), hides for veterans (>=3), annotates directory cards & DisableASCIIArt buttons without Intelligence spoiler or <button><p>", () => {
    // 1. First-time BN1 clear (Player.sourceFiles is still empty before picking next BitNode)
    render(<BitverseRoot flume={false} quick={true} />);
    const banners = host.querySelectorAll('[data-testid="bitverse-starter-banner"]');
    expect(banners).toHaveLength(1);
    const bannerText = banners[0].textContent ?? "";
    expect(bannerText).toContain("Source-File 1.1");
    expect(bannerText).toContain("BN1");
    expect(bannerText).toContain("BN2");
    expect(bannerText).toContain("BN5");
    expect(bannerText).toContain("b1t_flum3.exe");
    expect(bannerText).not.toMatch(/\bIntelligence\b/i);

    // Portal aria-labels expose SF level & recommendation tier in ASCII mode
    const bn1Portal = must(host.querySelector<HTMLButtonElement>('button[aria-label*="BitNode-1:"]'), "BN1 portal");
    expect(bn1Portal.getAttribute("aria-label")).toContain("SF 1/3");
    expect(bn1Portal.getAttribute("aria-label")).toContain("Starter pick");

    // 2. BitNode Directory cards show recommendation tiers & concise blurbs without Intelligence spoiler
    const browseBtn = must(findButtonByText(host, "Browse All BitNodes"), "Browse All BitNodes");
    act(() => {
      browseBtn.click();
    });
    const bn1Card = must(findButtonByText(host, /BitNode-1:/), "BN1 card");
    expect(bn1Card.textContent).toContain("Starter pick");
    const bn2Card = must(findButtonByText(host, /BitNode-2:/), "BN2 card");
    expect(bn2Card.textContent).toContain("Starter pick");
    const bn5Card = must(findButtonByText(host, /BitNode-5:/), "BN5 card");
    expect(bn5Card.textContent).toContain("Starter pick");
    expect(bn5Card.textContent).toContain("Formulas.exe");
    // BN5 card title contains "Artificial Intelligence", so verify the unlock blurb itself does not repeat/spoil the Intelligence stat
    expect(bn5Card.textContent?.replace("Artificial Intelligence", "")).not.toMatch(/\bIntelligence\b/i);
    const bn8Card = must(findButtonByText(host, /BitNode-8:/), "BN8 card");
    expect(bn8Card.textContent).toContain("Save for later");
    const bn11Card = must(findButtonByText(host, /BitNode-11:/), "BN11 card");
    expect(bn11Card.textContent).toContain("Save for later");
    const bn12Card = must(findButtonByText(host, /BitNode-12:/), "BN12 card");
    expect(bn12Card.textContent).toContain("Save for later");
    expect(bn12Card.textContent).toContain("∞");
    expect(host.querySelector("button p")).toBeNull();

    // 3. DisableASCIIArt buttons include SF X/max and tier with zero <p> inside <button>
    Settings.DisableASCIIArt = true;
    render(<BitverseRoot flume={false} quick={true} />);
    const asciiBn8 = must(findButtonByText(host, /BitNode-8:/), "DisableASCIIArt BN8 button");
    expect(asciiBn8.textContent).toContain("SF 0/3");
    expect(asciiBn8.textContent).toContain("Save for later");
    expect(host.querySelector("button p")).toBeNull();
    Settings.DisableASCIIArt = false;

    // 4. Flume wording when switching with SF1.1 (1 <= 2 -> still early player)
    Player.sourceFiles.set(1, 1);
    render(<BitverseRoot flume={true} quick={true} />);
    const flumeBanner = must(host.querySelector('[data-testid="bitverse-starter-banner"]'), "early flume banner");
    expect(flumeBanner.textContent).toMatch(/no Source-File awarded/i);

    // 5. Veteran save (total owned SF levels >= 3) -> starter banner completely hidden
    Player.sourceFiles.set(1, 3);
    render(<BitverseRoot flume={false} quick={true} />);
    expect(host.querySelectorAll('[data-testid="bitverse-starter-banner"]')).toHaveLength(0);
  });

  test("U23-2: PortalModal displays <= 2 calm guidance blocks, surfaces BN8/BN9 key highlights, keep-first vs reset with live starting home RAM (pending SF & SF-1 override), 3/3 max warning, and gates Intelligence spoiler", () => {
    // 1. First-time BN1 clear inspecting BN8 (pending SF-1.1 -> 32GB starting home RAM, 0 Intelligence spoiler)
    render(<PortalModal open={true} onClose={() => {}} n={8} level={0} destroyedBitNode={1} flume={false} />);
    expect(document.body.querySelectorAll('[data-testid="portal-modal-guidance"]').length).toBeLessThanOrEqual(2);
    expect(document.body.querySelectorAll('[data-testid="portal-modal-guidance"]').length).toBe(2);

    const bn8Text = document.body.textContent ?? "";
    expect(bn8Text).toContain("Save for later");
    expect(bn8Text).toContain("Script hack $: $0");
    expect(bn8Text).toContain("You will keep (permanent):");
    expect(bn8Text).toContain("Resets on entering BitNode-8:");
    expect(bn8Text.indexOf("You will keep (permanent):")).toBeLessThan(
      bn8Text.indexOf("Resets on entering BitNode-8:"),
    );
    expect(bn8Text).toContain("Source-File 1.1");
    expect(bn8Text).toContain("32GB");
    expect(bn8Text).not.toMatch(/\bIntelligence\b/i);

    // Toggle SF-1 override 1 -> 0 inside Advanced options -> starting home RAM updates live 32GB -> 8GB
    const advBtn = must(
      Array.from(document.body.querySelectorAll<HTMLElement>('[role="button"], button')).find((el) =>
        /advanced options/i.test(el.textContent ?? ""),
      ),
      "Advanced options toggle",
    );
    act(() => {
      advBtn.click();
    });
    const addOverrideBtn = must(findButtonByText(document.body, "Add"), "Add SF override button");
    act(() => {
      addOverrideBtn.click();
    });
    const zeroButtons = Array.from(document.body.querySelectorAll<HTMLButtonElement>("button")).filter(
      (btn) => btn.textContent?.trim() === "0",
    );
    expect(zeroButtons.length).toBeGreaterThan(0);
    act(() => {
      zeroButtons[zeroButtons.length - 1].click();
    });
    expect(document.body.textContent).toContain("8GB");

    // 2. Pending SF-9.2 grant -> 128GB starting home RAM & BN9 cloud server disabled highlight
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    Player.sourceFiles.set(9, 1);
    render(<PortalModal open={true} onClose={() => {}} n={9} level={2} destroyedBitNode={9} flume={false} />);
    const bn9Text = document.body.textContent ?? "";
    expect(bn9Text).toContain("Cloud servers: disabled");
    expect(bn9Text).toContain("128GB");

    // 3. Maxed 3/3 warning shown for non-BN12, NOT for BN12; Intelligence shown ONLY when intelligence > 0
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    Player.skills.intelligence = 5;
    Player.sourceFiles.set(1, 3);
    render(<PortalModal open={true} onClose={() => {}} n={1} level={3} destroyedBitNode={2} flume={true} />);
    const maxedText = document.body.textContent ?? "";
    expect(maxedText).toMatch(/max level.*3\/3/i);
    expect(maxedText).toMatch(/no Source-File awarded/i);
    expect(maxedText).toContain("Intelligence");

    // 4. BN12 at level 50: NO 3/3 max warning, and overriding SF-12 active level 50 -> 0 updates BitNodeMultiplierDescription live
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    Player.sourceFiles.clear();
    Player.sourceFiles.set(12, 50);
    render(<PortalModal open={true} onClose={() => {}} n={12} level={50} destroyedBitNode={12} flume={true} />);
    expect(document.body.textContent).not.toMatch(/max level.*3\/3/i);

    const multsToggle = must(
      Array.from(document.body.querySelectorAll<HTMLElement>('[role="button"], button')).find((el) =>
        el.textContent?.includes("Bitnode Multipliers"),
      ),
      "Bitnode Multipliers toggle",
    );
    act(() => {
      multsToggle.click();
    });
    // Without override: active SF-12 is 50 -> level 51 -> 1 / 1.02^51 = 36.424%
    expect(document.body.textContent).toContain("36.424%");

    const advBtn12 = must(
      Array.from(document.body.querySelectorAll<HTMLElement>('[role="button"], button')).find((el) =>
        /advanced options/i.test(el.textContent ?? ""),
      ),
      "Advanced options toggle (BN12)",
    );
    act(() => {
      advBtn12.click();
    });
    const addBtn12 = must(findButtonByText(document.body, "Add"), "Add SF-12 override");
    act(() => {
      addBtn12.click();
    });
    const sf12Input = must(document.body.querySelector<HTMLInputElement>("table input"), "SF-12 override input");
    act(() => {
      sf12Input.value = "0";
      Simulate.change(sf12Input);
    });
    // With SF-12 active level overridden to 0 -> initBitNodeMultipliers uses 0 + 1 = 1 -> 1 / 1.02 = 98.039% and 1.02x aug cost
    expect(document.body.textContent).toContain("98.039%");
    expect(document.body.textContent).toContain("1.02x aug cost");
    // Enter button still shows target earned level BN12.51
    expect(document.body.querySelector('button[aria-label="enter-bitnode-12"]')?.textContent).toContain(
      "Enter BN12.51",
    );
  });

  test("U23-3: BitFlumeModal preserves legacy warning, adds calm keep-vs-reset summary with no-SF notice, and gates Intelligence strictly on intelligence > 0", () => {
    Player.bitNodeN = 4;
    Player.skills.intelligence = 0;
    render(<BitFlumeModal />);
    act(() => {
      BitFlumeEvent.emit();
    });

    const textNoInt = document.body.textContent ?? "";
    expect(textNoInt).toContain("WARNING: USING THIS PROGRAM WILL CAUSE YOU TO LOSE ALL OF YOUR PROGRESS");
    const keepBox = must(document.body.querySelector('[data-testid="bitflume-keep-summary"]'), "BitFlume keep summary");
    expect(keepBox.textContent).toContain("scripts on 'home'");
    expect(keepBox.textContent).toContain("Source-Files");
    expect(keepBox.textContent).toContain("BitNode-4");
    expect(keepBox.textContent).toMatch(/no Source-File/i);
    expect(keepBox.textContent).not.toMatch(/\bIntelligence\b/i);

    // Re-open with Intelligence > 0 -> mentions Intelligence
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    Player.skills.intelligence = 12;
    render(<BitFlumeModal />);
    act(() => {
      BitFlumeEvent.emit();
    });
    const keepBoxInt = must(
      document.body.querySelector('[data-testid="bitflume-keep-summary"]'),
      "BitFlume keep summary (with Intelligence)",
    );
    expect(keepBoxInt.textContent).toContain("Intelligence");
  });
});
