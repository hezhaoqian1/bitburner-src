import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { AugmentationName, FactionDiscovery, FactionName, FactionWorkType } from "@enums";
import { Player } from "@player";
import { PlayerOwnedAugmentation } from "../../src/Augmentation/PlayerOwnedAugmentation";
import { BitNodeMultipliers, currentNodeMults, replaceCurrentNodeMults } from "../../src/BitNode/BitNodeMultipliers";
import { Factions } from "../../src/Faction/Factions";
import {
  getFactionAugmentationProgress,
  getFactionAugmentationsFiltered,
  inviteToFaction,
  joinFaction,
} from "../../src/Faction/FactionHelpers";
import { donationForRep, repFromDonation } from "../../src/Faction/formulas/donation";
import { addRepToFavor, favorToRep } from "../../src/Faction/formulas/favor";
import { DonateOption } from "../../src/Faction/ui/DonateOption";
import { FactionInvitationEvents, FactionInvitationManager } from "../../src/Faction/ui/FactionInvitationManager";
import { FactionRoot } from "../../src/Faction/ui/FactionRoot";
import { FactionsRoot } from "../../src/Faction/ui/FactionsRoot";
import { MilestonesRoot } from "../../src/Milestones/ui/MilestonesRoot";
import { GetServer } from "../../src/Server/AllServers";
import { Server } from "../../src/Server/Server";
import { Settings } from "../../src/Settings/Settings";
import { TTheme } from "../../src/Themes/ui/Theme";
import { FactionWork } from "../../src/Work/FactionWork";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { formatFavor, formatReputation } from "../../src/ui/formatNumber";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function withTheme(node: React.ReactElement): React.ReactElement {
  return React.createElement(TTheme, null, node);
}

function setInputValue(input: HTMLInputElement, value: string): void {
  const descriptor = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value");
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("Wave U9-A1 — Factions, Donations, Favor Math, Invitations & Milestones UX", () => {
  let host: HTMLDivElement;
  let savedSettings: typeof Settings | null = null;

  beforeAll(() => {
    savedSettings = structuredClone(Settings);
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
    Settings.SuppressLoadPopups = true;
    Settings.SuppressFactionInvites = false;
    replaceCurrentNodeMults(new BitNodeMultipliers());
    setupBasicTestingEnvironment();
    Player.currentWork = null;
    Player.factions = [];
    Player.factionInvitations = [];
    Player.factionRumors.clear();
    Player.augmentations = [];
    Player.queuedAugmentations = [];
    for (const faction of Object.values(Factions)) {
      faction.prestigeSourceFile();
      faction.discovery = FactionDiscovery.unknown;
    }
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    Player.currentWork = null;
    replaceCurrentNodeMults(new BitNodeMultipliers());
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    jest.restoreAllMocks();
  });

  test("DonateOption pre-unlock shows exact rep needed, ready-to-unlock callout, and BN12 overflow / BN8 safety", () => {
    const sector12 = Factions[FactionName.Sector12];
    joinFaction(sector12);
    sector12.setFavor(50);
    sector12.playerReputation = 10_000;

    const expectedProjected = addRepToFavor(50, 10_000);
    const expectedRepNeeded = Math.max(0, favorToRep(150) - (favorToRep(50) + 10_000));

    act(() => {
      ReactDOM.render(
        withTheme(
          React.createElement(DonateOption, {
            faction: sector12,
            disabled: true,
            favorToDonate: 150,
            rerender: () => {},
          }),
        ),
        host,
      );
    });

    expect(host.textContent).toContain(`Current: ${formatFavor(50)} / ${formatFavor(150)} favor`);
    expect(host.textContent).toContain(`After install: ${formatFavor(expectedProjected)} favor`);
    expect(host.textContent).toContain(
      `Need ~${formatReputation(expectedRepNeeded)} more rep this run to unlock donations on install.`,
    );

    // When projected favor reaches >= 150, show success callout instead of rep needed
    sector12.playerReputation = favorToRep(150);
    act(() => {
      ReactDOM.render(
        withTheme(
          React.createElement(DonateOption, {
            faction: sector12,
            disabled: true,
            favorToDonate: 150,
            rerender: () => {},
          }),
        ),
        host,
      );
    });

    expect(host.textContent).toContain(
      `Installing Augmentations now will reach >= ${formatFavor(150)} favor and unlock donations next run.`,
    );
    expect(host.textContent).not.toContain("Need ~");

    // Non-finite threshold (e.g. Infinity) never prints Infinity or NaN
    act(() => {
      ReactDOM.render(
        withTheme(
          React.createElement(DonateOption, {
            faction: sector12,
            disabled: true,
            favorToDonate: Infinity,
            rerender: () => {},
          }),
        ),
        host,
      );
    });
    expect(host.textContent).not.toContain("Infinity");
    expect(host.textContent).not.toContain("NaN");

    // BN8 (favorToDonate === 0) unlocks donations cleanly at 0 favor
    sector12.setFavor(0);
    sector12.playerReputation = 0;
    Player.money = 1e9;
    act(() => {
      ReactDOM.render(
        withTheme(
          React.createElement(DonateOption, {
            faction: sector12,
            disabled: false,
            favorToDonate: 0,
            rerender: () => {},
          }),
        ),
        host,
      );
    });
    expect(host.querySelector<HTMLInputElement>('input[placeholder="Donation amount"]')).not.toBeNull();
  });

  test("DonateOption post-unlock previews rep, fills next locked aug cost, guards 0 rep gain mult, shows insufficient funds, and clears on donate", () => {
    const cybersec = Factions[FactionName.CyberSec];
    joinFaction(cybersec);
    cybersec.setFavor(150);
    cybersec.playerReputation = 0;
    Player.money = 1e12;
    const rerenderSpy = jest.fn();

    const progress = getFactionAugmentationProgress(cybersec);
    expect(progress.status).toBe("locked");
    if (progress.status !== "locked") {
      throw new Error("Expected CyberSec to have a locked aug at 0 rep");
    }
    const expectedFillCost = Math.ceil(donationForRep(progress.repRemaining, Player));

    act(() => {
      ReactDOM.render(
        withTheme(
          React.createElement(DonateOption, {
            faction: cybersec,
            disabled: false,
            favorToDonate: 150,
            rerender: rerenderSpy,
          }),
        ),
        host,
      );
    });

    // Next locked aug helper + Fill button populates input and shows live rep preview
    expect(host.textContent).toContain(`Next locked Augmentation (${progress.name})`);
    const fillBtn = Array.from(host.querySelectorAll("button")).find((b) => b.textContent === "Fill");
    expect(fillBtn).toBeDefined();
    expect(fillBtn?.disabled).toBe(false);

    act(() => {
      fillBtn?.click();
    });

    const input = host.querySelector<HTMLInputElement>('input[placeholder="Donation amount"]');
    expect(input?.value).toBe(String(expectedFillCost));
    const expectedPreviewRep = repFromDonation(expectedFillCost, Player);
    expect(host.textContent).toContain(`This donation will grant +${formatReputation(expectedPreviewRep)} rep`);

    // Clicking Donate executes donation, updates rep/money, and clears input
    const donateBtn = Array.from(host.querySelectorAll("button")).find((b) => b.textContent === "Donate");
    expect(donateBtn?.disabled).toBe(false);
    act(() => {
      donateBtn?.click();
    });
    expect(cybersec.playerReputation).toBeCloseTo(expectedPreviewRep, 5);
    expect(rerenderSpy).toHaveBeenCalledTimes(1);
    expect(input?.value).toBe("");

    // Insufficient funds shows error and disables Donate button
    Player.money = 100;
    act(() => {
      if (input) setInputValue(input, "5000000");
    });
    expect(host.textContent).toContain("Insufficient funds");
    const donateBtnInsufficient = Array.from(host.querySelectorAll("button")).find((b) => b.textContent === "Donate");
    expect(donateBtnInsufficient?.disabled).toBe(true);

    // FactionWorkRepGain === 0 disables Donate button and warns clearly instead of silent no-op
    Player.money = 1e12;
    currentNodeMults.FactionWorkRepGain = 0;
    act(() => {
      ReactDOM.render(
        withTheme(
          React.createElement(DonateOption, {
            faction: cybersec,
            disabled: false,
            favorToDonate: 150,
            rerender: rerenderSpy,
          }),
        ),
        host,
      );
    });
    expect(host.textContent).toContain("grant 0 reputation");
    const donateBtnZeroMult = Array.from(host.querySelectorAll("button")).find((b) => b.textContent === "Donate");
    expect(donateBtnZeroMult?.disabled).toBe(true);
  });

  test("FactionRoot surfaces inline favor bonus & post-install projected favor cleanly (including NaN safety)", () => {
    const cybersec = Factions[FactionName.CyberSec];
    joinFaction(cybersec);
    cybersec.setFavor(25);
    cybersec.playerReputation = 12_500;

    const projected = addRepToFavor(25, 12_500);
    const delta = projected - 25;

    act(() => {
      ReactDOM.render(withTheme(React.createElement(FactionRoot, { faction: cybersec })), host);
    });

    expect(host.textContent).toContain(`+${formatFavor(25)}% rep gain`);
    expect(host.textContent).toContain(`-> ${formatFavor(projected)} after install (+${formatFavor(delta)})`);

    // NaN reputation does not produce NaN text
    cybersec.playerReputation = Number.NaN;
    act(() => {
      ReactDOM.render(withTheme(React.createElement(FactionRoot, { faction: cybersec })), host);
    });
    expect(host.textContent).not.toContain("NaN after install");
  });

  test("FactionsRoot excludes NFG from unique aug count, fixes singular grammar, and displays Donations unlocked + Working on joined cards", () => {
    const cybersec = Factions[FactionName.CyberSec];
    joinFaction(cybersec);
    cybersec.setFavor(160);
    cybersec.playerReputation = 5000;

    // Own all CyberSec unique augs EXCEPT 1 (leaving 1 unique aug + NFG)
    const uniqueCsecAugs = getFactionAugmentationsFiltered(cybersec).filter(
      (a) => a !== AugmentationName.NeuroFluxGovernor,
    );
    expect(uniqueCsecAugs.length).toBeGreaterThanOrEqual(2);
    for (const augName of uniqueCsecAugs.slice(1)) {
      Player.augmentations.push(new PlayerOwnedAugmentation(augName));
    }

    Player.startWork(
      new FactionWork({
        faction: FactionName.CyberSec,
        factionWorkType: FactionWorkType.hacking,
        singularity: false,
      }),
    );

    act(() => {
      ReactDOM.render(withTheme(React.createElement(FactionsRoot)), host);
    });

    const joinedSection = host.querySelector(".factions-joined");
    expect(joinedSection?.textContent).toContain("1 Augmentation left");
    expect(joinedSection?.textContent).not.toContain("1 Augmentations left");
    expect(joinedSection?.textContent).not.toContain("2 Augmentations left");
    expect(joinedSection?.textContent).toContain("Donations unlocked");
    expect(joinedSection?.textContent).toContain("Working");

    // Own the final unique aug too -> "All unique Augmentations owned" (NFG excluded!)
    Player.augmentations.push(new PlayerOwnedAugmentation(uniqueCsecAugs[0]));
    act(() => {
      ReactDOM.render(withTheme(React.createElement(FactionsRoot)), host);
    });
    expect(host.querySelector(".factions-joined")?.textContent).toContain("All unique Augmentations owned");
  });

  test("FactionInvitationManager shows Invitation 1 of N, decision context, zero spoilers for unknown enemies, and preserves isTrusted", () => {
    const sector12 = Factions[FactionName.Sector12];
    const aevum = Factions[FactionName.Aevum];
    const chongqing = Factions[FactionName.Chongqing];
    const volhaven = Factions[FactionName.Volhaven];

    sector12.setFavor(42.5);
    // Mark Chongqing as KNOWN (enemy of Sector-12), leave Volhaven UNKNOWN (also enemy of Sector-12)
    chongqing.discovery = FactionDiscovery.known;
    volhaven.discovery = FactionDiscovery.unknown;

    act(() => {
      ReactDOM.render(withTheme(React.createElement(FactionInvitationManager, { hidden: false })), host);
    });

    act(() => {
      inviteToFaction(sector12);
      inviteToFaction(aevum);
    });

    const modal = document.body.querySelector(".MuiModal-root");
    expect(modal).not.toBeNull();
    const modalText = modal?.textContent ?? "";

    const expectedS12Augs = getFactionAugmentationsFiltered(sector12).filter(
      (a) => a !== AugmentationName.NeuroFluxGovernor,
    ).length;
    const expectedChongqingAugs = getFactionAugmentationsFiltered(chongqing).filter(
      (a) => a !== AugmentationName.NeuroFluxGovernor,
    ).length;

    expect(modalText).toContain("Invitation 1 of 2");
    expect(modalText).toContain(`Unowned Augmentations: ${expectedS12Augs}`);
    expect(modalText).toContain(`Saved Favor: ${formatFavor(42.5)} (+${formatFavor(42.5)}% rep gain)`);
    expect(modalText).toContain("Work types: Hacking, Field, Security");

    // Known enemy Chongqing displays unowned aug count with clean space; unknown enemy Volhaven does NOT leak its unowned aug count
    expect(modalText).toContain(`Chongqing (${expectedChongqingAugs} unowned augs)`);
    expect(modalText).toContain("Volhaven");
    expect(modalText).not.toMatch(/Volhaven\s*\(\d+\s+unowned/);

    // Untrusted synthetic Join click is blocked by event.isTrusted guard
    const joinBtn = Array.from(modal?.querySelectorAll("button") ?? []).find((b) => b.textContent === "Join");
    expect(joinBtn).toBeDefined();
    act(() => {
      joinBtn?.click();
    });
    expect(sector12.isMember).toBe(false);

    // "Decide later" advances to Invitation 2 of 2 (Aevum)
    const laterBtn = Array.from(modal?.querySelectorAll("button") ?? []).find((b) => b.textContent === "Decide later");
    expect(laterBtn).toBeDefined();
    act(() => {
      laterBtn?.click();
    });
    const secondModalText = document.body.querySelector(".MuiModal-root")?.textContent ?? "";
    expect(secondModalText).toContain("Invitation 2 of 2");
    expect(secondModalText).toContain("Aevum");

    // Clean up invitation queue
    act(() => {
      FactionInvitationEvents.emit({ type: "ClearAll" });
    });
  });

  test("FactionInvitationManager tracks modal batch counter strictly from popup queue (deferred invites & Join transitions)", () => {
    const cybersec = Factions[FactionName.CyberSec];
    const nitesec = Factions[FactionName.NiteSec];
    const sector12 = Factions[FactionName.Sector12];

    // Helper to trigger trusted React onClick on a button inside JSDOM
    function triggerTrustedClick(button: HTMLButtonElement): void {
      const reactPropsKey = Object.keys(button).find((key) => key.startsWith("__reactProps$"));
      if (!reactPropsKey) {
        throw new Error("Expected React props on button");
      }
      const propsRecord = Reflect.get(button, reactPropsKey) as {
        onClick?: (event: React.MouseEvent<HTMLButtonElement>) => void;
      };
      if (typeof propsRecord.onClick !== "function") {
        throw new Error("Expected onClick handler on button");
      }
      propsRecord.onClick({ isTrusted: true } as React.MouseEvent<HTMLButtonElement>);
    }

    act(() => {
      ReactDOM.render(withTheme(React.createElement(FactionInvitationManager, { hidden: false })), host);
    });

    // Case 1: 1 previously deferred invite already sits in Player.factionInvitations, then 1 new invite modal arrives
    Player.factionInvitations.push(FactionName.Aevum);
    Factions[FactionName.Aevum].alreadyInvited = true;

    act(() => {
      inviteToFaction(cybersec);
    });

    const singleModalText = document.body.querySelector(".MuiModal-root")?.textContent ?? "";
    expect(singleModalText).toContain("CyberSec");
    expect(singleModalText).not.toContain("Invitation ");

    // Dismiss CyberSec ("Decide later") so queue resets to empty (MUI Fade sets backdrop opacity: 0 while closing)
    const dismissBtn = Array.from(document.body.querySelectorAll(".MuiModal-root button")).find(
      (b) => b.textContent === "Decide later",
    );
    act(() => {
      (dismissBtn as HTMLButtonElement | undefined)?.click();
    });
    const backdropStyle = document.body.querySelector(".MuiModal-root .MuiBackdrop-root")?.getAttribute("style") ?? "";
    expect(backdropStyle).toContain("opacity: 0");

    // Case 2: 2 simultaneously emitted non-enemy invites -> "Invitation 1 of 2", then trusted Join advances to "Invitation 2 of 2"
    act(() => {
      inviteToFaction(sector12);
      inviteToFaction(nitesec);
    });

    const batchFirstText = document.body.querySelector(".MuiModal-root")?.textContent ?? "";
    expect(batchFirstText).toContain("Invitation 1 of 2");
    expect(batchFirstText).toContain("Sector-12");

    const joinFirstBtn = Array.from(document.body.querySelectorAll(".MuiModal-root button")).find(
      (b) => b.textContent === "Join",
    ) as HTMLButtonElement | undefined;
    expect(joinFirstBtn).toBeDefined();
    act(() => {
      if (joinFirstBtn) triggerTrustedClick(joinFirstBtn);
    });

    expect(sector12.isMember).toBe(true);
    const batchSecondText = document.body.querySelector(".MuiModal-root")?.textContent ?? "";
    expect(batchSecondText).toContain("Invitation 2 of 2");
    expect(batchSecondText).toContain("NiteSec");

    act(() => {
      FactionInvitationEvents.emit({ type: "ClearAll" });
    });
  });

  test("MilestonesRoot displays cat .msg hint on uncompleted .msg milestones without spoiling faction names", () => {
    const csecServer = GetServer("CSEC");
    if (!(csecServer instanceof Server)) {
      throw new Error("Expected CSEC server");
    }
    csecServer.hasAdminRights = true;
    csecServer.backdoorInstalled = true;

    act(() => {
      ReactDOM.render(withTheme(React.createElement(MilestonesRoot)), host);
    });

    expect(host.textContent).toContain("Join the faction hinted at in csec-test.msg");
    expect(host.textContent).toContain('(run "cat csec-test.msg" in Terminal)');
    expect(host.textContent).not.toContain("CyberSec");

    // Once CyberSec is joined, the csec-test.msg hint disappears
    joinFaction(Factions[FactionName.CyberSec]);
    act(() => {
      ReactDOM.render(withTheme(React.createElement(MilestonesRoot)), host);
    });
    expect(host.textContent).not.toContain('(run "cat csec-test.msg" in Terminal)');
  });
});
