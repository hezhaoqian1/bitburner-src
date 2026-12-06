import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { AugmentationName, FactionDiscovery, FactionName, ToastVariant } from "@enums";
import { Player } from "@player";
import { PlayerOwnedAugmentation } from "../../src/Augmentation/PlayerOwnedAugmentation";
import { Factions } from "../../src/Faction/Factions";
import { FactionInvitationEvents, FactionInvitationManager } from "../../src/Faction/ui/FactionInvitationManager";
import { TTheme } from "../../src/Themes/ui/Theme";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function withTheme(node: React.ReactElement): React.ReactElement {
  return React.createElement(TTheme, null, node);
}

describe("Wave U22-B — First Faction Invitation Clarity & Zero-Noise Old-Save UX", () => {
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
    Player.bitNodeN = 1;
    Player.sourceFiles.clear();
    Player.bitNodeOptions.sourceFileOverrides.clear();
    Player.factions = [];
    Player.factionInvitations = [];
    Player.factionRumors.clear();
    Player.augmentations = [];
    Player.queuedAugmentations = [];
    for (const faction of Object.values(Factions)) {
      faction.prestigeSourceFile();
      faction.discovery = FactionDiscovery.unknown;
    }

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

  function render(): void {
    act(() => {
      ReactDOM.render(withTheme(<FactionInvitationManager hidden={false} />), host);
    });
  }

  test("U22B-1: Fresh Run #1 invitation explains Reputation/Augmentations and reassures that 'Decide later' keeps the invite pending on Factions", () => {
    const csec = Factions[FactionName.CyberSec];
    csec.alreadyInvited = true;
    Player.factionInvitations = [FactionName.CyberSec];

    render();
    act(() => {
      FactionInvitationEvents.emit({ type: "New", factionName: FactionName.CyberSec });
    });

    const text = document.body.textContent ?? "";
    expect(text).toContain("CyberSec");
    expect(text).toContain("work for Reputation to unlock permanent Augmentations");
    expect(text).toContain("'Decide later' keeps this invitation pending on the Factions page");
    // Must stay spoiler-free
    expect(text).not.toContain("BitNode");
    expect(text).not.toContain("Bladeburner");
    expect(text).not.toContain("Corporation");

    // Verify untrusted click still blocked (preserves isTrusted security invariant)
    const joinBtn = Array.from(document.body.querySelectorAll<HTMLButtonElement>("button")).find(
      (btn) => btn.textContent?.trim() === "Join",
    );
    expect(joinBtn).toBeDefined();
    const toasts: Array<{ msg: string; variant: ToastVariant }> = [];
    const unsub = SnackbarEvents.subscribe((msg, variant) => {
      toasts.push({ msg: typeof msg === "string" ? msg : "", variant });
    });
    try {
      act(() => {
        joinBtn?.click();
      });
      expect(csec.isMember).toBe(false);
      expect(toasts).toHaveLength(0);
    } finally {
      unsub();
    }
  });

  test("U22B-2: Veteran / post-reset / second-faction save omits first-timer intro while preserving 'Decide later' reassurance", () => {
    const s12 = Factions[FactionName.Sector12];
    s12.alreadyInvited = true;
    Player.factionInvitations = [FactionName.Sector12];

    // Already owns an augmentation (post-reset / old save)
    Player.augmentations = [new PlayerOwnedAugmentation(AugmentationName.BitWire)];
    render();
    act(() => {
      FactionInvitationEvents.emit({ type: "New", factionName: FactionName.Sector12 });
    });

    const postResetText = document.body.textContent ?? "";
    expect(postResetText).not.toContain("work for Reputation to unlock permanent Augmentations");
    expect(postResetText).toContain("'Decide later' keeps this invitation pending on the Factions page");

    act(() => {
      FactionInvitationEvents.emit({ type: "ClearAll" });
    });

    // Already joined a faction on Run #1 -> also hides first-timer intro
    Player.augmentations = [];
    Player.factions = [FactionName.CyberSec];
    render();
    act(() => {
      FactionInvitationEvents.emit({ type: "New", factionName: FactionName.Sector12 });
    });
    expect(document.body.textContent ?? "").not.toContain("work for Reputation to unlock permanent Augmentations");

    act(() => {
      FactionInvitationEvents.emit({ type: "ClearAll" });
    });

    // BN2+ veteran save (fresh BitNode with 0 factions/augs/favor) -> also hides first-timer intro
    Player.factions = [];
    Player.bitNodeN = 2;
    Player.sourceFiles.set(1, 1);
    render();
    act(() => {
      FactionInvitationEvents.emit({ type: "New", factionName: FactionName.Sector12 });
    });
    expect(document.body.textContent ?? "").not.toContain("work for Reputation to unlock permanent Augmentations");
  });
});
