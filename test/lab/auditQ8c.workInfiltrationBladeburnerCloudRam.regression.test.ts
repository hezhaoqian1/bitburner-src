import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { TTheme } from "../../src/Themes/ui/Theme";
import { Player } from "@player";
import {
  AugmentationName,
  BladeburnerActionType,
  BladeburnerContractName,
  CompanyName,
  CompletedProgramName,
  FactionName,
  FactionWorkType,
} from "@enums";
import { currentNodeMults } from "../../src/BitNode/BitNodeMultipliers";
import { WorkInProgressRoot } from "../../src/ui/WorkInProgressRoot";
import { CreateProgramWork } from "../../src/Work/CreateProgramWork";
import { GraftingWork } from "../../src/Work/GraftingWork";
import { FactionWork } from "../../src/Work/FactionWork";
import { CompanyWork } from "../../src/Work/CompanyWork";
import { BribeGame } from "../../src/Infiltration/ui/BribeGame";
import type { BribeModel } from "../../src/Infiltration/model/BribeModel";
import type { Infiltration } from "../../src/Infiltration/Infiltration";
import { Victory } from "../../src/Infiltration/ui/Victory";
import type { VictoryModel } from "../../src/Infiltration/model/VictoryModel";
import { BlinkingCursor } from "../../src/Infiltration/ui/BlinkingCursor";
import { Settings } from "../../src/Settings/Settings";
import { PlayerOwnedAugmentation } from "../../src/Augmentation/PlayerOwnedAugmentation";
import { Factions } from "../../src/Faction/Factions";
import { Companies } from "../../src/Company/Companies";
import { Bladeburner } from "../../src/Bladeburner/Bladeburner";
import { Sleeve } from "../../src/PersonObjects/Sleeve/Sleeve";
import {
  getCloudServerCost,
  getCloudServerMaxRam,
  getCloudServerUpgradeCost,
  purchaseServer,
} from "../../src/Server/ServerPurchases";
import { GetServer } from "../../src/Server/AllServers";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function withTheme(node: React.ReactElement): React.ReactElement {
  return React.createElement(TTheme, null, node);
}

describe("Wave Q8-C — WorkInProgress NaN/Null, Infiltration Bribe/Victory/Cursor, Bladeburner Sleeve Stats & Cloud RAM Math", () => {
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
    Player.money = 1e12;
    Player.augmentations = [];
    Player.factions = [];
    Player.currentWork = null;
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    Player.currentWork = null;
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test("Q8-4: WorkInProgressRoot avoids Infinity/NaN on zero unitRate and safely handles missing faction/company without crashing", () => {
    // 1. CreateProgramWork with unitRate = 0 -> must NOT render Infinity or NaN
    const createWork = new CreateProgramWork({
      singularity: false,
      programName: CompletedProgramName.bruteSsh,
      unitCompleted: 10,
    });
    createWork.unitRate = 0;
    Player.currentWork = createWork;
    act(() => {
      ReactDOM.render(withTheme(React.createElement(WorkInProgressRoot)), host);
    });
    expect(host.textContent).not.toContain("Infinity");
    expect(host.textContent).not.toContain("NaN");
    expect(host.textContent).toContain("% done");

    // 2. GraftingWork with unitRate = 0 -> must NOT render Infinity or NaN
    const graftWork = new GraftingWork({
      singularity: false,
      augmentation: AugmentationName.BitWire,
      unitCompleted: 5,
    });
    graftWork.unitRate = 0;
    Player.currentWork = graftWork;
    act(() => {
      ReactDOM.render(withTheme(React.createElement(WorkInProgressRoot)), host);
    });
    expect(host.textContent).not.toContain("Infinity");
    expect(host.textContent).not.toContain("NaN");

    // 3. FactionWork with missing faction -> must render fallback safely without TypeError
    const brokenFactionWork = new FactionWork({
      singularity: false,
      faction: "NonExistentFaction" as FactionName,
      factionWorkType: FactionWorkType.hacking,
    });
    Player.currentWork = brokenFactionWork;
    expect(() => {
      act(() => {
        ReactDOM.render(withTheme(React.createElement(WorkInProgressRoot)), host);
      });
    }).not.toThrow();
    expect(host.textContent).toContain("Back to Factions");

    // 4. CompanyWork with missing company -> must render fallback safely without TypeError (fixed inverted if(comp))
    const brokenCompanyWork = new CompanyWork({
      singularity: false,
      companyName: "NonExistentCompany" as CompanyName,
    });
    Player.currentWork = brokenCompanyWork;
    expect(() => {
      act(() => {
        ReactDOM.render(withTheme(React.createElement(WorkInProgressRoot)), host);
      });
    }).not.toThrow();
    expect(host.textContent).toContain("Back to Terminal");
    expect(Companies[CompanyName.MegaCorp]).toBeDefined();
  });

  test("Q8-5a: BribeGame with BeautyOfAphrodite computes exact shortest circular wrap direction for all (index, correctIndex)", () => {
    Player.augmentations = [new PlayerOwnedAugmentation(AugmentationName.BeautyOfAphrodite)];
    const dummyState = {} as Infiltration;

    for (const n of [4, 5, 7]) {
      const choices = Array.from({ length: n }, (_, i) => `Option ${i}`);
      for (let correctIndex = 0; correctIndex < n; correctIndex++) {
        for (let index = 0; index < n; index++) {
          const stage = { choices, index, correctIndex } as unknown as BribeModel;
          act(() => {
            ReactDOM.render(withTheme(React.createElement(BribeGame, { state: dummyState, stage })), host);
          });
          const headings = Array.from(host.querySelectorAll("h5"));
          expect(headings.length).toBe(3); // up arrow, choice, down arrow
          const upColor = getComputedStyle(headings[0]).color;
          const downColor = getComputedStyle(headings[2]).color;

          // Exact shortest circular distance
          const upSteps = (correctIndex - index + n) % n;
          const downSteps = (index - correctIndex + n) % n;

          if (index === correctIndex) {
            expect(upColor).toBe(downColor);
          } else if (upSteps < downSteps) {
            // Up is strictly closer -> up must be enabled (primary) and down disabled
            expect(upColor).not.toBe(downColor);
            expect(headings[0].getAttribute("style") ?? upColor).toBeTruthy();
            // Compare against a known primary-colored reference vs disabled
            const probe = document.createElement("div");
            probe.style.color = Settings.theme.primary;
            document.body.appendChild(probe);
            const expectedPrimary = getComputedStyle(probe).color;
            probe.remove();
            expect(upColor).toBe(expectedPrimary);
          } else if (downSteps < upSteps) {
            const probe = document.createElement("div");
            probe.style.color = Settings.theme.primary;
            document.body.appendChild(probe);
            const expectedPrimary = getComputedStyle(probe).color;
            probe.remove();
            expect(downColor).toBe(expectedPrimary);
            expect(upColor).not.toBe(expectedPrimary);
          } else {
            // Exact tie on even circular list -> both arrows highlighted
            expect(upColor).toBe(downColor);
          }
        }
      }
    }
  });

  test("Q8-5b: Victory prevents double-click reward duplication and BlinkingCursor creates setInterval only once", () => {
    // 1. Victory double-click guard
    const cancelSpy = jest.fn();
    const fakeState = {
      startingSecurityLevel: 5,
      maxLevel: 5,
      gameStartTimestamp: Date.now() - 10_000,
      cancel: cancelSpy,
    } as unknown as Infiltration;
    const fakeStage = {} as VictoryModel;

    Player.money = 1000;
    Player.factions.push(FactionName.ShadowsOfAnarchy);
    const soa = Factions[FactionName.ShadowsOfAnarchy];
    const startSoaRep = soa.playerReputation;

    act(() => {
      ReactDOM.render(withTheme(React.createElement(Victory, { state: fakeState, stage: fakeStage })), host);
    });

    const sellBtn = Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find((b) =>
      b.textContent?.includes("Sell for"),
    );
    if (!sellBtn) throw new Error("Expected Sell button on Victory screen");

    // Fire 2 rapid clicks before unmount
    act(() => {
      sellBtn.click();
      sellBtn.click();
    });

    expect(cancelSpy).toHaveBeenCalledTimes(1);
    const moneyAfterFirst = Player.money;
    const soaAfterFirst = soa.playerReputation;
    expect(moneyAfterFirst).toBeGreaterThan(1000);
    expect(soaAfterFirst).toBeGreaterThan(startSoaRep);

    // Clicking Quit afterward also does nothing
    const quitBtn = Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find(
      (b) => b.textContent?.trim() === "Quit",
    );
    act(() => {
      quitBtn?.click();
    });
    expect(cancelSpy).toHaveBeenCalledTimes(1);
    expect(Player.money).toBe(moneyAfterFirst);
    expect(soa.playerReputation).toBe(soaAfterFirst);

    // 2. BlinkingCursor creates setInterval ONCE across 5 blink toggles
    jest.useFakeTimers();
    const setIntervalSpy = jest.spyOn(globalThis, "setInterval");
    act(() => {
      ReactDOM.render(React.createElement(BlinkingCursor), host);
    });
    expect(setIntervalSpy).toHaveBeenCalledTimes(1);
    act(() => {
      jest.advanceTimersByTime(5500);
    });
    expect(setIntervalSpy).toHaveBeenCalledTimes(1);
  });

  test("Q8-8: Bladeburner Sleeve contract failure increases sleeve shock without incrementing Player numHosp or moneyLost", () => {
    const bb = new Bladeburner();
    Player.bladeburner = bb;
    const sleeve = new Sleeve();
    sleeve.hp.current = 1;
    sleeve.hp.max = 10;
    sleeve.shock = 0;

    const contract = bb.getActionObject({
      type: BladeburnerActionType.Contract,
      name: BladeburnerContractName.BountyHunter,
    });
    contract.count = 5;
    // Force failure deterministically
    jest.spyOn(contract, "attempt").mockReturnValue(false);

    bb.completeAction(
      sleeve,
      { type: BladeburnerActionType.Contract, name: BladeburnerContractName.BountyHunter },
      false,
    );

    // Sleeve took lethal damage -> shock increased, NOT Player hospitalization/moneyLost!
    expect(sleeve.shock).toBeGreaterThan(0);
    expect(bb.numHosp).toBe(0);
    expect(bb.moneyLost).toBe(0);

    // Contrast: Player taking lethal damage DOES increment numHosp and moneyLost
    Player.hp.current = 1;
    Player.hp.max = 10;
    bb.completeAction(
      Player,
      { type: BladeburnerActionType.Contract, name: BladeburnerContractName.BountyHunter },
      true,
    );
    expect(bb.numHosp).toBe(1);
    expect(bb.moneyLost).toBeGreaterThan(0);
  });

  test("Q8-9: getCloudServerMaxRam avoids 1<<-1 and 32-bit overflow, and getCloudServerUpgradeCost returns Infinity instead of NaN", () => {
    const origMaxRamMult = currentNodeMults.CloudServerMaxRam;
    try {
      // 1. Default BN1 mult (1.0) -> exact 1048576 (2^20)
      currentNodeMults.CloudServerMaxRam = 1;
      expect(getCloudServerMaxRam()).toBe(1048576);

      // 2. Zero / negative / NaN mult -> clean 0 (previously 1 << -1 === -2147483648!)
      currentNodeMults.CloudServerMaxRam = 0;
      expect(getCloudServerMaxRam()).toBe(0);
      currentNodeMults.CloudServerMaxRam = -2;
      expect(getCloudServerMaxRam()).toBe(0);
      currentNodeMults.CloudServerMaxRam = Number.NaN;
      expect(getCloudServerMaxRam()).toBe(0);

      // 3. Large mult producing 2^31 -> positive 2147483648 (previously signed 32-bit overflow -2147483648!)
      currentNodeMults.CloudServerMaxRam = 2048;
      expect(getCloudServerMaxRam()).toBe(2 ** 31);

      // 3b. IEEE-754 log2 rounding boundaries (2^49 - 1, 2^53 - 1) must NEVER exceed ram, and MAX_VALUE stays finite!
      for (const k of [49, 50, 51, 52, 53]) {
        const targetRam = 2 ** k - 1;
        currentNodeMults.CloudServerMaxRam = targetRam / 1048576;
        const result = getCloudServerMaxRam();
        expect(result).toBeLessThanOrEqual(targetRam);
        expect(result).toBe(2 ** (k - 1));
      }
      currentNodeMults.CloudServerMaxRam = Number.MAX_VALUE / 1048576;
      const hugeResult = getCloudServerMaxRam();
      expect(Number.isFinite(hugeResult)).toBe(true);
      expect(hugeResult).toBe(2 ** 1023);

      // 4. getCloudServerUpgradeCost when both current & target exceed maxRam -> Infinity, NEVER NaN!
      currentNodeMults.CloudServerMaxRam = 1;
      purchaseServer("q8-cloud", 8);
      const srv = GetServer("q8-cloud");
      if (!srv) throw new Error("Expected q8-cloud server");
      currentNodeMults.CloudServerMaxRam = 0;
      expect(getCloudServerCost(16)).toBe(Infinity);
      expect(getCloudServerCost(8)).toBe(Infinity);
      const upgradeCost = getCloudServerUpgradeCost("q8-cloud", 16);
      expect(Number.isNaN(upgradeCost)).toBe(false);
      expect(upgradeCost).toBe(Infinity);
    } finally {
      currentNodeMults.CloudServerMaxRam = origMaxRamMult;
    }
  });
});
