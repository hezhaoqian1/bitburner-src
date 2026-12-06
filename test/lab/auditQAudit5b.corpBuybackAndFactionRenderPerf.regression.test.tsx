import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { FactionName, FactionWorkType } from "@enums";
import { Player } from "@player";
import { Corporation } from "../../src/Corporation/Corporation";
import { resetIndustryResearchTrees } from "../../src/Corporation/data/IndustryData";
import { Context } from "../../src/Corporation/ui/Context";
import { BuybackSharesModal } from "../../src/Corporation/ui/modals/BuybackSharesModal";
import { joinFaction } from "../../src/Faction/FactionHelpers";
import { Factions } from "../../src/Faction/Factions";
import { favorNeededToDonate } from "../../src/Faction/formulas/donation";
import { addRepToFavor } from "../../src/Faction/formulas/favor";
import * as DonateOptionModule from "../../src/Faction/ui/DonateOption";
import * as FactionRootModule from "../../src/Faction/ui/FactionRoot";
import * as FactionInfoModule from "../../src/Faction/ui/Info";
import { GameCycleEvents } from "../../src/GameCycleEvents";
import { Sleeve } from "../../src/PersonObjects/Sleeve/Sleeve";
import { getSleeveCost } from "../../src/PersonObjects/Sleeve/SleeveCovenantPurchases";
import { CovenantPurchasesRoot } from "../../src/PersonObjects/Sleeve/ui/CovenantPurchasesRoot";
import { TTheme } from "../../src/Themes/ui/Theme";
import { formatFavor, formatReputation, formatShares, formatSleeveMemory } from "../../src/ui/formatNumber";
import { FactionWork } from "../../src/Work/FactionWork";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function withTheme(node: React.ReactElement): React.ReactElement {
  return <TTheme>{node}</TTheme>;
}

function setNativeInputValue(input: HTMLInputElement, value: string): void {
  const descriptor = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value");
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function createPublicTestCorp(): Corporation {
  const corp = new Corporation({ name: "Perf5bCorp", seedFunded: false });
  corp.funds = 1e20;
  corp.public = true;
  corp.numShares = 5e8;
  corp.issuedShares = 5e8;
  corp.totalShares = 1e9;
  corp.sharePrice = 100;
  corp.valuation = 1e11;
  Player.corporation = corp;
  return corp;
}

function emitCycles(count: number): void {
  for (let i = 0; i < count; ++i) {
    act(() => {
      GameCycleEvents.emit();
    });
  }
}

describe("Wave Q-Audit-5B — BuybackSharesModal & FactionRoot/Info 5Hz/10Hz Render Perf", () => {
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
    Player.corporation = null;
    Player.currentWork = null;
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    Player.corporation = null;
    Player.currentWork = null;
    jest.restoreAllMocks();
  });

  describe("1. BuybackSharesModal — closed skip, memoized calculateShareBuyback, and signature-gated 5Hz updates", () => {
    test("closed modal does not subscribe to GameCycleEvents, causes 0 rerenders and 0 calculateShareBuyback calls across 10 ticks", () => {
      const corp = createPublicTestCorp();
      const buybackSpy = jest.spyOn(corp, "calculateShareBuyback");
      const subscribeSpy = jest.spyOn(GameCycleEvents, "subscribe");
      let renderCount = 0;
      const onRender: React.ProfilerOnRenderCallback = () => {
        renderCount++;
      };

      act(() => {
        ReactDOM.render(
          withTheme(
            <Context.Corporation.Provider value={corp}>
              <React.Profiler id="buyback-closed" onRender={onRender}>
                <BuybackSharesModal open={false} onClose={() => {}} rerender={() => {}} />
              </React.Profiler>
            </Context.Corporation.Provider>,
          ),
          host,
        );
      });

      expect(subscribeSpy).not.toHaveBeenCalled();
      expect(buybackSpy).not.toHaveBeenCalled();
      renderCount = 0;

      emitCycles(10);
      expect(renderCount).toBe(0);
      expect(buybackSpy).not.toHaveBeenCalled();
    });

    test("open modal memoizes calculateShareBuyback (1 call total across 10 unchanged 5Hz ticks) and skips redundant rerenders", () => {
      const corp = createPublicTestCorp();
      Player.money = 1e15;
      const buybackSpy = jest.spyOn(corp, "calculateShareBuyback");
      let renderCount = 0;
      const onRender: React.ProfilerOnRenderCallback = () => {
        renderCount++;
      };

      act(() => {
        ReactDOM.render(
          withTheme(
            <Context.Corporation.Provider value={corp}>
              <React.Profiler id="buyback-open" onRender={onRender}>
                <BuybackSharesModal open={true} onClose={() => {}} rerender={() => {}} />
              </React.Profiler>
            </Context.Corporation.Provider>,
          ),
          host,
        );
      });

      const input = document.body.querySelector<HTMLInputElement>("input[placeholder='Shares to buyback']");
      if (!input) throw new Error("Expected Shares to buyback input");

      // Invalid/oversized inputs still skip calculateShareBuyback (Q11-C invariant)
      for (const bad of ["1e14", "-100", "6e8", "1.5"]) {
        act(() => {
          setNativeInputValue(input, bad);
        });
      }
      expect(buybackSpy).not.toHaveBeenCalled();

      // Enter valid share amount: computes exactly once
      act(() => {
        setNativeInputValue(input, "10000");
      });
      expect(buybackSpy).toHaveBeenCalledTimes(1);
      expect(buybackSpy).toHaveBeenCalledWith(10000);

      // 10 unchanged 5Hz ticks (including Player.money shifting while still well above cost):
      // 0 extra rerenders and still 1 total calculateShareBuyback call!
      renderCount = 0;
      for (let i = 0; i < 10; ++i) {
        Player.money = 1e15 + i * 1e6;
        act(() => {
          GameCycleEvents.emit();
        });
      }
      expect(renderCount).toBe(0);
      expect(buybackSpy).toHaveBeenCalledTimes(1);
    });

    test("open modal reacts immediately to canAfford flip (without recomputing cost), sharePrice/issuedShares/input changes", () => {
      const corp = createPublicTestCorp();
      corp.issuedShares = 1000;
      corp.sharePrice = 100;
      Player.money = 0;
      const buybackSpy = jest.spyOn(corp, "calculateShareBuyback");

      const findBuyButton = (): HTMLButtonElement | undefined =>
        Array.from(document.body.querySelectorAll<HTMLButtonElement>("button")).find((btn) =>
          btn.textContent?.includes("Buy shares"),
        );

      act(() => {
        ReactDOM.render(
          withTheme(
            <Context.Corporation.Provider value={corp}>
              <BuybackSharesModal open={true} onClose={() => {}} rerender={() => {}} />
            </Context.Corporation.Provider>,
          ),
          host,
        );
      });

      const input = document.body.querySelector<HTMLInputElement>("input[placeholder='Shares to buyback']");
      if (!input) throw new Error("Expected Shares to buyback input");

      // Valid unaffordable input
      act(() => {
        setNativeInputValue(input, "500");
      });
      expect(buybackSpy).toHaveBeenCalledTimes(1);
      expect(findBuyButton()?.disabled).toBe(true);
      expect(document.body.textContent).toContain("You cannot afford that many shares.");

      // Cross Player.money across cost -> button immediately enables, memoized cost NOT recomputed
      Player.money = 1e9;
      emitCycles(1);
      expect(findBuyButton()?.disabled).toBe(false);
      expect(document.body.textContent).toContain("stock price will settle at");
      expect(buybackSpy).toHaveBeenCalledTimes(1);

      // Change corp.sharePrice -> immediately rerenders and recomputes once
      corp.sharePrice = 250;
      emitCycles(1);
      expect(buybackSpy).toHaveBeenCalledTimes(2);
      expect(document.body.textContent).toContain("$250.00");

      // Drop corp.issuedShares below entered shares -> immediately disables without recomputing
      corp.issuedShares = 100;
      emitCycles(1);
      expect(findBuyButton()?.disabled).toBe(true);
      expect(document.body.textContent).toContain("Not enough shares are available for buyback.");
      expect(document.body.textContent).toContain(formatShares(100));
      expect(buybackSpy).toHaveBeenCalledTimes(2);

      // Raise corp.issuedShares back above entered shares -> immediately re-enables and computes ONCE (not twice!)
      corp.issuedShares = 2000;
      emitCycles(1);
      expect(findBuyButton()?.disabled).toBe(false);
      expect(document.body.textContent).toContain(formatShares(2000));
      expect(buybackSpy).toHaveBeenCalledTimes(3);

      // Edit share input directly -> immediately recomputes once
      act(() => {
        setNativeInputValue(input, "750");
      });
      expect(buybackSpy).toHaveBeenCalledTimes(4);
      expect(buybackSpy).toHaveBeenLastCalledWith(750);
    });
  });

  describe("2. FactionRoot & Info — eliminate duplicate 10Hz subscription and gate unchanged 5Hz ticks", () => {
    test("registers only 1 GameCycleEvents subscription and performs 0 redundant FactionRoot/Info renders across 10 unchanged ticks", () => {
      const cybersec = Factions[FactionName.CyberSec];
      joinFaction(cybersec);
      cybersec.setFavor(25);
      cybersec.playerReputation = 1_000;

      const subscribeSpy = jest.spyOn(GameCycleEvents, "subscribe");
      const rootSpy = jest.spyOn(FactionRootModule, "FactionRoot");
      const infoSpy = jest.spyOn(FactionInfoModule, "Info");
      let rootCommitCount = 0;
      const onRootRender: React.ProfilerOnRenderCallback = () => {
        rootCommitCount++;
      };

      act(() => {
        ReactDOM.render(
          withTheme(
            <React.Profiler id="faction-root-idle" onRender={onRootRender}>
              <FactionRootModule.FactionRoot faction={cybersec} />
            </React.Profiler>,
          ),
          host,
        );
      });

      // Exactly 1 GameCycleEvents subscription (FactionRoot only; Info must NOT self-subscribe!)
      // and 1 function render each for FactionRoot and Info (MUI Tooltip may add child mount commits).
      expect(subscribeSpy).toHaveBeenCalledTimes(1);
      expect(rootSpy).toHaveBeenCalledTimes(1);
      expect(infoSpy).toHaveBeenCalledTimes(1);

      rootCommitCount = 0;
      rootSpy.mockClear();
      infoSpy.mockClear();

      // 10 unchanged 5Hz ticks -> 0 Profiler commits, 0 FactionRoot renders, and 0 Info renders
      emitCycles(10);
      expect(rootCommitCount).toBe(0);
      expect(rootSpy).not.toHaveBeenCalled();
      expect(infoSpy).not.toHaveBeenCalled();
    });

    test("updates DOM immediately on rep threshold, favor/donate unlock, projected favor gain, and active faction work (1 Info render per change, never 2x)", () => {
      const cybersec = Factions[FactionName.CyberSec];
      joinFaction(cybersec);
      cybersec.setFavor(20);
      cybersec.playerReputation = 100;

      const rootSpy = jest.spyOn(FactionRootModule, "FactionRoot");
      const infoSpy = jest.spyOn(FactionInfoModule, "Info");
      let rootCommitCount = 0;
      const onRootRender: React.ProfilerOnRenderCallback = () => {
        rootCommitCount++;
      };

      act(() => {
        ReactDOM.render(
          withTheme(
            <React.Profiler id="faction-root-live" onRender={onRootRender}>
              <FactionRootModule.FactionRoot faction={cybersec} />
            </React.Profiler>,
          ),
          host,
        );
      });

      expect(host.textContent).toContain(formatReputation(100));
      expect(host.textContent).toContain("Unlock donations at");

      // 1. Reputation & projected favor gain crossing formatted threshold
      rootCommitCount = 0;
      rootSpy.mockClear();
      infoSpy.mockClear();
      cybersec.playerReputation = 25_000;
      emitCycles(1);
      const expectedProjected = addRepToFavor(20, 25_000);
      const expectedGain = expectedProjected - 20;
      expect(rootCommitCount).toBe(1);
      expect(rootSpy).toHaveBeenCalledTimes(1);
      expect(infoSpy).toHaveBeenCalledTimes(1);
      expect(host.textContent).toContain(formatReputation(25_000));
      expect(host.textContent).toContain(
        `-> ${formatFavor(expectedProjected)} after install (+${formatFavor(expectedGain)})`,
      );

      // 2. Favor crossing donate unlock threshold (MUI NumberInput mount may add a nested commit,
      //    so assert exact 1x FactionRoot + 1x Info render rather than 2x cycle render)
      rootCommitCount = 0;
      rootSpy.mockClear();
      infoSpy.mockClear();
      const donateReq = favorNeededToDonate();
      cybersec.setFavor(donateReq);
      emitCycles(1);
      expect(rootCommitCount).toBeGreaterThanOrEqual(1);
      expect(rootSpy).toHaveBeenCalledTimes(1);
      expect(infoSpy).toHaveBeenCalledTimes(1);
      expect(host.querySelector("input[placeholder='Donation amount']")).not.toBeNull();
      expect(host.textContent).toContain(`+${formatFavor(donateReq)}% rep gain`);

      // 3. Player.currentWork switching into and out of faction work
      rootCommitCount = 0;
      rootSpy.mockClear();
      infoSpy.mockClear();
      Player.startWork(
        new FactionWork({
          singularity: false,
          faction: FactionName.CyberSec,
          factionWorkType: FactionWorkType.hacking,
        }),
      );
      emitCycles(1);
      expect(rootCommitCount).toBe(1);
      expect(rootSpy).toHaveBeenCalledTimes(1);
      expect(infoSpy).toHaveBeenCalledTimes(1);

      // Steady active work across 5 unchanged ticks causes 0 extra renders
      rootCommitCount = 0;
      rootSpy.mockClear();
      infoSpy.mockClear();
      emitCycles(5);
      expect(rootCommitCount).toBe(0);
      expect(rootSpy).not.toHaveBeenCalled();
      expect(infoSpy).not.toHaveBeenCalled();

      // Leaving faction work triggers single refresh
      Player.currentWork = null;
      emitCycles(1);
      expect(rootCommitCount).toBe(1);
      expect(rootSpy).toHaveBeenCalledTimes(1);
      expect(infoSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe("3. DonateOption — scoped affordability subscription only when enabled with positive finite amount", () => {
    test("registers 0 subscriptions when disabled or empty/invalid, skips idle ticks, and flips on Player.money threshold crossings", () => {
      const cybersec = Factions[FactionName.CyberSec];
      joinFaction(cybersec);
      const donateReq = favorNeededToDonate();
      cybersec.setFavor(donateReq);
      Player.money = 500;

      const subscribeSpy = jest.spyOn(GameCycleEvents, "subscribe");
      const donateSpy = jest.spyOn(DonateOptionModule, "DonateOption");
      let donateCommits = 0;
      const onDonateRender: React.ProfilerOnRenderCallback = () => {
        donateCommits++;
      };

      const renderDonate = (disabled: boolean): void => {
        act(() => {
          ReactDOM.render(
            withTheme(
              <React.Profiler id="donate-option" onRender={onDonateRender}>
                <DonateOptionModule.DonateOption
                  faction={cybersec}
                  favorToDonate={donateReq}
                  disabled={disabled}
                  rerender={() => {}}
                />
              </React.Profiler>,
            ),
            host,
          );
        });
      };

      // 1. Disabled -> 0 subscriptions
      renderDonate(true);
      expect(subscribeSpy).not.toHaveBeenCalled();

      // 2. Enabled with empty input (NaN) -> still 0 subscriptions
      renderDonate(false);
      expect(subscribeSpy).not.toHaveBeenCalled();

      const input = host.querySelector<HTMLInputElement>("input[placeholder='Donation amount']");
      if (!input) throw new Error("Expected Donation amount input");
      const findDonateBtn = (): HTMLButtonElement | undefined =>
        Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find((btn) => btn.textContent === "Donate");

      // Invalid/non-positive values -> still 0 subscriptions
      for (const bad of ["0", "-100", "abc"]) {
        act(() => {
          setNativeInputValue(input, bad);
        });
      }
      expect(subscribeSpy).not.toHaveBeenCalled();

      // 3. Enter positive finite unaffordable amount -> exactly 1 scoped subscription
      act(() => {
        setNativeInputValue(input, "1000000");
      });
      expect(subscribeSpy).toHaveBeenCalledTimes(1);
      expect(host.textContent).toContain("Insufficient funds");
      expect(findDonateBtn()?.disabled).toBe(true);

      // Same-side Player.money fluctuations (< 1_000_000) across 10 ticks -> 0 extra renders
      donateCommits = 0;
      for (let i = 0; i < 10; ++i) {
        Player.money = 500 + i * 1000;
        emitCycles(1);
      }
      expect(donateCommits).toBe(0);

      // 4. Player.money rises >= donateAmt -> flips immediately to enabled (+X rep) with 1 DonateOption render
      donateSpy.mockClear();
      Player.money = 2_000_000;
      emitCycles(1);
      expect(donateSpy).toHaveBeenCalledTimes(1);
      expect(host.textContent).not.toContain("Insufficient funds");
      expect(host.textContent).toContain("This donation will grant +");
      expect(findDonateBtn()?.disabled).toBe(false);

      // Same-side fluctuations (>= 1_000_000) across 5 ticks -> 0 extra renders
      donateCommits = 0;
      donateSpy.mockClear();
      for (let i = 0; i < 5; ++i) {
        Player.money = 2_000_000 + i * 500_000;
        emitCycles(1);
      }
      expect(donateCommits).toBe(0);
      expect(donateSpy).not.toHaveBeenCalled();

      // 5. Player.money drops back < donateAmt -> flips immediately back to Insufficient funds (disabled) with 1 render
      Player.money = 999_999;
      emitCycles(1);
      expect(donateSpy).toHaveBeenCalledTimes(1);
      expect(host.textContent).toContain("Insufficient funds");
      expect(findDonateBtn()?.disabled).toBe(true);

      // 6. Clearing input unsubscribes -> subsequent threshold flip triggers 0 renders
      act(() => {
        setNativeInputValue(input, "");
      });
      donateCommits = 0;
      Player.money = 5_000_000;
      emitCycles(3);
      expect(donateCommits).toBe(0);
    });
  });

  describe("4. CovenantPurchasesRoot & CovenantSleeveMemoryUpgrade — open-only signature-gated 5Hz updates", () => {
    test("closed modal registers 0 subscriptions; open modal skips idle ticks and reacts to money thresholds & sleeve.memory changes", () => {
      Player.bitNodeN = 10;
      const covenant = Factions[FactionName.TheCovenant];
      joinFaction(covenant);
      const sleeve0 = new Sleeve();
      sleeve0.memory = 10;
      Player.sleeves = [sleeve0];
      Player.sleevesFromCovenant = 0;
      Player.money = 0;

      const subscribeSpy = jest.spyOn(GameCycleEvents, "subscribe");
      let modalCommits = 0;
      const onModalRender: React.ProfilerOnRenderCallback = () => {
        modalCommits++;
      };

      const renderModal = (open: boolean): void => {
        act(() => {
          ReactDOM.render(
            withTheme(
              <React.Profiler id="covenant-purchases" onRender={onModalRender}>
                <CovenantPurchasesRoot open={open} onClose={() => {}} />
              </React.Profiler>,
            ),
            host,
          );
        });
      };

      // 1. Closed modal -> 0 subscriptions and 0 renders across 10 ticks
      renderModal(false);
      expect(subscribeSpy).not.toHaveBeenCalled();
      modalCommits = 0;
      emitCycles(10);
      expect(modalCommits).toBe(0);

      // 2. Open modal -> subscribes, renders both sleeve purchase & memory upgrade disabled at money=0
      renderModal(true);
      expect(subscribeSpy.mock.calls.length).toBeGreaterThanOrEqual(1);

      const findPurchaseSleeveBtn = (): HTMLButtonElement | undefined =>
        Array.from(document.body.querySelectorAll<HTMLButtonElement>("button")).find((btn) =>
          btn.textContent?.startsWith("Purchase -"),
        );
      const findUpgradeMemBtn = (): HTMLButtonElement | undefined =>
        Array.from(document.body.querySelectorAll<HTMLButtonElement>("button")).find((btn) =>
          btn.textContent?.includes("Purchase 1 memory"),
        );

      expect(findPurchaseSleeveBtn()?.disabled).toBe(true);
      expect(findUpgradeMemBtn()?.disabled).toBe(true);

      // Idle 5Hz ticks (including small Player.money below both costs) -> 0 commits
      modalCommits = 0;
      for (let i = 0; i < 10; ++i) {
        Player.money = i * 1e6;
        emitCycles(1);
      }
      expect(modalCommits).toBe(0);

      // 3. Player.money crosses sleeve memory upgrade cost (~1.2e12) but stays below new sleeve cost (10e12)
      const memCost = sleeve0.getMemoryUpgradeCost(1);
      const sleeveCost = getSleeveCost(0);
      expect(memCost).toBeLessThan(sleeveCost);
      Player.money = memCost;
      emitCycles(1);
      expect(findUpgradeMemBtn()?.disabled).toBe(false);
      expect(findPurchaseSleeveBtn()?.disabled).toBe(true);

      // 4. Player.money crosses new sleeve cost -> sleeve purchase button immediately enables
      Player.money = sleeveCost;
      emitCycles(1);
      expect(findPurchaseSleeveBtn()?.disabled).toBe(false);

      // 5. sleeve.memory mutated externally (e.g., Netscript) -> displayed memory updates immediately
      sleeve0.memory = 42;
      emitCycles(1);
      expect(document.body.textContent).toContain(`current: ${formatSleeveMemory(42)}`);

      // Idle ticks after mutation -> 0 commits
      modalCommits = 0;
      emitCycles(5);
      expect(modalCommits).toBe(0);

      // 6. Closing modal cleans up all subscriptions -> subsequent threshold changes cause 0 commits
      renderModal(false);
      modalCommits = 0;
      Player.money = 0;
      sleeve0.memory = 55;
      emitCycles(5);
      expect(modalCommits).toBe(0);
    });
  });
});
