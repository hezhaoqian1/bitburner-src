import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { TTheme } from "../../src/Themes/ui/Theme";
import { Player } from "@player";
import { AugmentationName, FactionName } from "@enums";
import { Factions } from "../../src/Faction/Factions";
import { Augmentations } from "../../src/Augmentation/Augmentations";
import { AugmentationsPage } from "../../src/Faction/ui/AugmentationsPage";
import { PurchaseAugmentationModal } from "../../src/Augmentation/ui/PurchaseAugmentationModal";
import { AugmentationsRoot } from "../../src/Augmentation/ui/AugmentationsRoot";
import { netscriptCanGrow, netscriptCanHack, netscriptCanWeaken } from "../../src/Hacking/netscriptCanHack";
import { Server } from "../../src/Server/Server";
import { commonEditor } from "../../src/Terminal/commands/common/editor";
import { Page, Router } from "../../src/ui/Router";
import { resolveScriptFilePath } from "../../src/Paths/ScriptFilePath";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";
import { jest } from "@jest/globals";

fixDoImportIssue();

function withTheme(node: React.ReactElement): React.ReactElement {
  return React.createElement(TTheme, null, node);
}

describe("Wave U4 — Augmentation Pricing/Install Clarity & Beginner Script Hints", () => {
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
    Player.money = 1e9;
    Player.queuedAugmentations = [];
    Player.augmentations = [];
    Player.sourceFiles.clear();
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    jest.restoreAllMocks();
  });

  test("U4-1a: AugmentationsPage shows exact live per-aug multiplier (+90%), buy-most-expensive-first tip, and queued install shortcut", () => {
    const cybersec = Factions[FactionName.CyberSec];
    Player.factions.push(FactionName.CyberSec);
    cybersec.playerReputation = 10000;

    act(() => {
      ReactDOM.render(withTheme(React.createElement(AugmentationsPage, { faction: cybersec })), host);
    });

    // Dynamic BN1/no-SF11 rate: x1.90 (+90%) + buy-most-expensive-first guidance + install reminder
    expect(host.textContent).toContain("x1.90");
    expect(host.textContent).toContain("+90%");
    expect(host.textContent).toContain("most expensive");
    expect(host.textContent).toContain("Queued to install: 0");

    // With SF11 level 3 (mult = 1.9 * 0.93 = 1.767 -> +77%), rate updates dynamically (not hardcoded!)
    Player.sourceFiles.set(11, 3);
    Player.queuedAugmentations = [{ name: AugmentationName.BitWire, level: 1 }];
    act(() => {
      ReactDOM.render(withTheme(React.createElement(AugmentationsPage, { faction: cybersec })), host);
    });
    expect(host.textContent).toContain("x1.77");
    expect(host.textContent).toContain("+77%");
    expect(host.textContent).toContain("Queued to install: 1");

    // Clicking the shortcut navigates straight to Page.Augmentations
    const routerSpy = jest.spyOn(Router, "toPage").mockImplementation(() => {});
    const installLinkBtn = Array.from(host.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Review & Install (1)"),
    );
    expect(installLinkBtn).toBeDefined();
    act(() => {
      installLinkBtn?.click();
    });
    expect(routerSpy).toHaveBeenCalledWith(Page.Augmentations);
  });

  test("U4-1b: PurchaseAugmentationModal explains queue-until-install and price escalation for standard augs (exempting SoA)", () => {
    const cybersec = Factions[FactionName.CyberSec];
    const bitwire = Augmentations[AugmentationName.BitWire];

    act(() => {
      ReactDOM.render(
        withTheme(
          React.createElement(PurchaseAugmentationModal, {
            open: true,
            onClose: () => {},
            faction: cybersec,
            aug: bitwire,
          }),
        ),
        host,
      );
    });

    const modalText = document.body.querySelector(".MuiModal-root")?.textContent ?? "";
    expect(modalText).toContain("Augmentations page");
    expect(modalText).toContain("+90%");

    // SoA augmentations do NOT use the generic +90% queue escalation
    const soa = Factions[FactionName.ShadowsOfAnarchy];
    const soaAug = Augmentations[AugmentationName.BeautyOfAphrodite];
    act(() => {
      ReactDOM.render(
        withTheme(
          React.createElement(PurchaseAugmentationModal, {
            open: true,
            onClose: () => {},
            faction: soa,
            aug: soaAug,
          }),
        ),
        host,
      );
    });
    const soaModalText = document.body.querySelector(".MuiModal-root")?.textContent ?? "";
    expect(soaModalText).toContain("Augmentations page");
    expect(soaModalText).not.toContain("+90%");
  });

  test("U4-2: AugmentationsRoot reassures players about core prestige loop, permanent Favor, and kept home scripts/RAM", () => {
    Player.queuedAugmentations = [{ name: AugmentationName.BitWire, level: 1 }];
    act(() => {
      ReactDOM.render(
        withTheme(
          React.createElement(AugmentationsRoot, {
            exportGameFn: () => {},
            installAugmentationsFn: () => {},
          }),
        ),
        host,
      );
    });

    // Reassuring inline guidance visible right above Install Augmentations button
    expect(host.textContent).toContain("permanent Favor");
    expect(host.textContent).toContain("home");

    // Open Install Augmentations confirmation modal and verify reassuring kept-items copy
    const installBtn = Array.from(host.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Install Augmentations"),
    );
    expect(installBtn).toBeDefined();
    act(() => {
      installBtn?.click();
    });

    const confirmText = document.body.querySelector(".MuiModal-root")?.textContent ?? "";
    expect(confirmText).toContain("All installed Augmentations");
    expect(confirmText).toContain("Faction Favor");
    expect(confirmText).toContain("core progression loop");
  });

  test("U4-3a: netscriptCanHack/Grow/Weaken keep legacy prefixes and hint ns.nuke(host) + exact hacking levels", () => {
    const srv = new Server({
      hostname: "foodnstuff",
      numOpenPortsRequired: 0,
      requiredHackingSkill: 10,
      adminRights: false,
    });

    const hackNoRoot = netscriptCanHack(srv);
    expect(hackNoRoot.res).toBe(false);
    expect(hackNoRoot.msg).toContain("Cannot hack foodnstuff server because you do not have root access");
    expect(hackNoRoot.msg).toContain('ns.nuke("foodnstuff")');

    const growNoRoot = netscriptCanGrow(srv);
    expect(growNoRoot.res).toBe(false);
    expect(growNoRoot.msg).toContain('ns.nuke("foodnstuff")');

    const weakenNoRoot = netscriptCanWeaken(srv);
    expect(weakenNoRoot.res).toBe(false);
    expect(weakenNoRoot.msg).toContain('ns.nuke("foodnstuff")');

    // With root access but low hacking skill -> prints both current and required hacking levels
    srv.hasAdminRights = true;
    Player.skills.hacking = 3;
    const lowSkill = netscriptCanHack(srv);
    expect(lowSkill.res).toBe(false);
    expect(lowSkill.msg).toContain("Cannot hack foodnstuff server because your hacking skill");
    expect(lowSkill.msg).toContain("3");
    expect(lowSkill.msg).toContain("10");
  });

  test("U4-3b: New script template via commonEditor includes ns.tprint vs ns.print tip while keeping exact 1.60GB base RAM", () => {
    const home = Player.getHomeComputer();
    let capturedContent = "";
    const routerSpy = jest.spyOn(Router, "toPage").mockImplementation((page, ctx) => {
      if (page === Page.ScriptEditor && ctx && "files" in ctx && ctx.files instanceof Map) {
        const firstVal = ctx.files.values().next().value;
        if (typeof firstVal === "string") {
          capturedContent = firstVal;
        }
      }
    });

    commonEditor("nano", { args: ["starter-u4.js"], server: home, vim: false });
    expect(routerSpy).toHaveBeenCalled();
    expect(capturedContent).toContain("ns.tprint()");
    expect(capturedContent).toContain("ns.print()");

    // Verify comment adds 0.00GB extra RAM (exact 1.60GB baseCost)
    const path = resolveScriptFilePath("starter-u4.js");
    if (!path) throw new Error("Failed to resolve script path");
    home.writeToScriptFile(path, capturedContent);
    const script = home.scripts.get(path);
    expect(script?.getRamUsage(home.scripts)).toBe(1.6);
  });
});
