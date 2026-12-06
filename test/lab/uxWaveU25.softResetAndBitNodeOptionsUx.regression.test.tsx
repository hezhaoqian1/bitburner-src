import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { AugmentationName, LocationName } from "@enums";
import { type BitNodeBooleanOptions } from "@nsdefs";
import { Player } from "@player";
import { PlayerOwnedAugmentation } from "../../src/Augmentation/PlayerOwnedAugmentation";
import { BitNodeAdvancedOptions } from "../../src/BitNode/ui/BitNodeAdvancedOptions";
import { initBitNodeMultipliers } from "../../src/BitNode/BitNode";
import { Locations } from "../../src/Locations/Locations";
import { SpecialLocation } from "../../src/Locations/ui/SpecialLocation";
import { AddToAllServers, DeleteServer, GetServer } from "../../src/Server/AllServers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Server } from "../../src/Server/Server";
import { TTheme } from "../../src/Themes/ui/Theme";
import { JSONMap } from "../../src/Types/Jsonable";
import { SoftResetButton } from "../../src/ui/React/SoftResetButton";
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

describe("Wave U25 — Mid-Game Soft Reset, BitNode Advanced Options Spoiler Fixes & SpecialLocation Clarity", () => {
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
    Player.augmentations = [];
    Player.queuedAugmentations = [];
    Player.factions = [];
    Player.bladeburner = null;
    Player.skills.intelligence = 0;
    Player.skills.strength = 1;
    Player.skills.defense = 1;
    Player.skills.dexterity = 1;
    Player.skills.agility = 1;
    initBitNodeMultipliers();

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

  function render(node: React.ReactElement): void {
    act(() => {
      ReactDOM.render(withTheme(node), host);
    });
  }

  test("U25-1: SoftResetButton removes BN1-only Bladeburner/Grafting spoiler, puts calm Keep-first above Resets, clarifies staying in current BitNode, and shows live queued augmentation count", () => {
    // 1. Post-BN1 save with ONLY SF-1.1, 1 installed aug, 0 queued augs -> must NOT leak Bladeburner or Grafting!
    Player.sourceFiles.set(1, 1);
    Player.augmentations = [new PlayerOwnedAugmentation(AugmentationName.BitWire)];
    Player.queuedAugmentations = [];

    render(<SoftResetButton onTriggered={() => {}} />);
    act(() => {
      must(findButtonByText(host, "Soft Reset"), "Soft Reset button").click();
    });

    const modalText1 = document.body.textContent ?? "";
    expect(modalText1).toContain("Soft Reset will:");
    expect(modalText1).not.toContain("Bladeburner");
    expect(modalText1).not.toContain("Grafting");
    expect(modalText1).toContain("You will keep (permanent):");
    expect(modalText1).toContain("Resets for the new run:");
    expect(modalText1.indexOf("You will keep (permanent):")).toBeLessThan(
      modalText1.indexOf("Resets for the new run:"),
    );
    expect(modalText1).toContain("BitNode-1");
    expect(modalText1).toContain("No Augmentations are queued");
    expect(modalText1).toContain("NUKE.exe");

    // 2. With 2 queued augmentations and SF-10 (Grafting unlocked) -> shows queued count & Grafting (still no Bladeburner)
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    Player.sourceFiles.set(10, 1);
    Player.queuedAugmentations = [
      new PlayerOwnedAugmentation(AugmentationName.CranialSignalProcessorsG1),
      new PlayerOwnedAugmentation(AugmentationName.Neuralstimulator),
    ];
    render(<SoftResetButton onTriggered={() => {}} />);
    act(() => {
      must(findButtonByText(host, "Soft Reset"), "Soft Reset button (queued)").click();
    });
    const modalText2 = document.body.textContent ?? "";
    expect(modalText2).toContain("2 purchased Augmentations");
    expect(modalText2).toContain("Grafting");
    expect(modalText2).not.toContain("Bladeburner");
  });

  test("U25-2: BitNodeAdvancedOptions hides unowned mechanic spoiler switches, shows active option count when collapsed, displays SF names, and warns when overrides drop all owned SFs to 0", () => {
    const defaultBoolOpts: BitNodeBooleanOptions = {
      restrictHomePCUpgrade: false,
      disableGang: false,
      disableCorporation: false,
      disableBladeburner: false,
      disable4SData: false,
      disableHacknetServer: false,
      disableSleeveExpAndAugmentation: false,
    };

    const Harness = ({
      targetBn,
      ownedSfs,
    }: {
      targetBn: number;
      ownedSfs: Map<number, number>;
    }): React.ReactElement => {
      const [sfOverrides, setSfOverrides] = React.useState<JSONMap<number, number>>(new JSONMap());
      const [intOverride, setIntOverride] = React.useState<number | undefined>(undefined);
      const [boolOpts, setBoolOpts] = React.useState<BitNodeBooleanOptions>(defaultBoolOpts);
      return (
        <BitNodeAdvancedOptions
          targetBitNode={targetBn}
          currentSourceFiles={ownedSfs}
          sourceFileOverrides={sfOverrides}
          intelligenceOverride={intOverride}
          bitNodeBooleanOptions={boolOpts}
          callbacks={{
            setSfOverrides,
            setSfActiveLevel: (sf, lvl) => {
              setSfOverrides((old) => {
                const next = new JSONMap(old);
                next.set(sf, lvl);
                return next;
              });
            },
            setIntelligenceOverride: setIntOverride,
            setBooleanOption: (key, val) => setBoolOpts((old) => ({ ...old, [key]: val })),
          }}
        />
      );
    };

    // 1. First-time BN1 victory (only SF-1.1) inspecting BN1 -> 5 unowned mechanics hidden, SF name shown, active badge & all-SF-0 warning work
    render(<Harness targetBn={1} ownedSfs={new Map([[1, 1]])} />);
    const advToggle = must(host.querySelector<HTMLElement>("[aria-expanded]"), "Advanced options toggle");
    expect(advToggle.textContent).not.toMatch(/active/i);

    act(() => {
      advToggle.click();
    });
    const textBn1 = host.textContent ?? "";
    expect(textBn1).toContain("Restrict max RAM and core of Home PC");
    expect(textBn1).toContain("Disable 4S Market Data");
    expect(textBn1).not.toContain("Disable Gang");
    expect(textBn1).not.toContain("Disable Corporation");
    expect(textBn1).not.toContain("Disable Bladeburner");
    expect(textBn1).not.toContain("Disable Hacknet Server");
    expect(textBn1).not.toContain("Disable Sleeves");

    // Add SF-1 override -> shows Source-File name ("Source Genesis") and toggling to 0 triggers active count + all-SF-0 b1t_flum3 warning
    act(() => {
      must(findButtonByText(host, "Add"), "Add SF override button").click();
    });
    expect(host.textContent).toContain("Source Genesis");
    expect(host.querySelector('[data-testid="adv-options-all-sf-zero-warning"]')).toBeNull();

    const zeroBtn = must(findButtonByText(host, "0"), "SF-1 level 0 button");
    act(() => {
      zeroBtn.click();
    });
    const warn = must(
      host.querySelector('[data-testid="adv-options-all-sf-zero-warning"]'),
      "All-SF-0 b1t_flum3 warning",
    );
    expect(warn.textContent).toContain("b1t_flum3.exe");
    expect(advToggle.textContent).toContain("1 active");

    // Collapse -> active count remains visible on header!
    act(() => {
      advToggle.click();
    });
    expect(advToggle.getAttribute("aria-expanded")).toBe("false");
    expect(advToggle.textContent).toContain("1 active");

    // 2. Entering BN2 reveals Disable Gang without spoiling Corporation/Bladeburner/Hacknet Server/Sleeves
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    render(<Harness targetBn={2} ownedSfs={new Map([[1, 1]])} />);
    act(() => {
      must(host.querySelector<HTMLElement>("[aria-expanded]"), "Advanced options toggle (BN2)").click();
    });
    expect(host.textContent).toContain("Disable Gang");
    expect(host.textContent).not.toContain("Disable Corporation");
    expect(host.textContent).not.toContain("Disable Bladeburner");
  });

  test("U25-3: SpecialLocation adds actionable CotMG blocked hint (clarifying Soft Reset keeps installed augs) and live NSA Bladeburner combat stat progress", () => {
    // 1. CotMG blocked by 1 installed non-NFG aug in BN13 (no active SFs -> no b1t_flum3 spoiler)
    Player.bitNodeN = 13;
    Player.augmentations = [new PlayerOwnedAugmentation(AugmentationName.BitWire)];
    render(<SpecialLocation loc={Locations[LocationName.ChongqingChurchOfTheMachineGod]} />);
    expect(host.textContent).toContain("Begone you filth!");
    const cotmgHint = must(host.querySelector('[data-testid="cotmg-blocked-hint"]'), "CotMG blocked hint");
    expect(cotmgHint.textContent).toContain("1 installed");
    expect(cotmgHint.textContent).toMatch(/Soft Reset keeps installed Augmentations/i);
    expect(cotmgHint.textContent).not.toContain("b1t_flum3.exe");

    // With SF-1.1 active (knowAboutBitverse() === true) + 1 queued non-NFG aug -> mentions queued count and b1t_flum3.exe
    Player.sourceFiles.set(1, 1);
    Player.queuedAugmentations = [new PlayerOwnedAugmentation(AugmentationName.Neuralstimulator)];
    render(<SpecialLocation loc={Locations[LocationName.ChongqingChurchOfTheMachineGod]} />);
    const cotmgHint2 = must(host.querySelector('[data-testid="cotmg-blocked-hint"]'), "CotMG blocked hint (SF1)");
    expect(cotmgHint2.textContent).toContain("1 installed");
    expect(cotmgHint2.textContent).toContain("1 queued");
    expect(cotmgHint2.textContent).toContain("b1t_flum3.exe");

    // 2. NSA Bladeburner: preserves exact U17B-3 text and shows live missing stats -> ready state
    Player.bitNodeN = 6;
    Player.sourceFiles.set(6, 1);
    Player.bladeburner = null;
    Player.skills.strength = 40;
    Player.skills.defense = 80;
    Player.skills.dexterity = 105;
    Player.skills.agility = 120;
    render(<SpecialLocation loc={Locations[LocationName.Sector12NSA]} />);
    expect(host.textContent).toContain("Requires 100 in all combat stats (Strength, Defense, Dexterity, Agility).");
    const nsaProgress = must(host.querySelector('[data-testid="nsa-combat-progress"]'), "NSA combat progress");
    expect(nsaProgress.textContent).toContain("Strength 40/100");
    expect(nsaProgress.textContent).toContain("Defense 80/100");
    expect(nsaProgress.textContent).not.toContain("Dexterity");

    Player.skills.strength = 100;
    Player.skills.defense = 100;
    render(<SpecialLocation loc={Locations[LocationName.Sector12NSA]} />);
    expect(must(host.querySelector('[data-testid="nsa-combat-progress"]'), "NSA ready").textContent).toContain(
      "Combat stats ready",
    );
  });

  test("U25-4: SoftResetButton does not throw in Recovery Mode when AllServers lacks 'home'", () => {
    const savedHome = GetServer(SpecialServers.Home);
    const onTriggered = jest.fn();

    try {
      DeleteServer(SpecialServers.Home);
      expect(GetServer(SpecialServers.Home)).toBeNull();

      render(<SoftResetButton color="warning" onTriggered={onTriggered} />);
      act(() => {
        must(findButtonByText(host, "Soft Reset"), "Soft Reset button in Recovery Mode").click();
      });

      const modalText = document.body.textContent ?? "";
      expect(modalText).toContain("Soft Reset will:");
      expect(modalText).toContain("NUKE.exe");
      expect(modalText).not.toContain("b1t_flum3.exe");

      act(() => {
        must(findButtonByText(document.body, "Confirm"), "Confirm Soft Reset button").click();
      });
      expect(onTriggered).toHaveBeenCalledTimes(1);
    } finally {
      if (savedHome instanceof Server && GetServer(SpecialServers.Home) === null) {
        AddToAllServers(savedHome);
      }
    }
  });
});
