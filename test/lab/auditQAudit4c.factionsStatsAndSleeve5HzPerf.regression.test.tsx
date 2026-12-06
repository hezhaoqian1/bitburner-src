import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";

import { CityName, FactionDiscovery, FactionName } from "@enums";
import { Player } from "@player";
import { BitNodeMultipliers, replaceCurrentNodeMults } from "../../src/BitNode/BitNodeMultipliers";
import { joinFaction } from "../../src/Faction/FactionHelpers";
import { Factions } from "../../src/Faction/Factions";
import { FactionsRoot, InvitationsSeen } from "../../src/Faction/ui/FactionsRoot";
import { GameCycleEvents } from "../../src/GameCycleEvents";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { Sleeve } from "../../src/PersonObjects/Sleeve/Sleeve";
import { resetSleeveGuideDismissal } from "../../src/PersonObjects/Sleeve/sleeveGuidance";
import { SleeveRoot } from "../../src/PersonObjects/Sleeve/ui/SleeveRoot";
import { Settings } from "../../src/Settings/Settings";
import { TTheme } from "../../src/Themes/ui/Theme";
import { CharacterStats } from "../../src/ui/CharacterStats";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function withTheme(node: React.ReactElement): React.ReactElement {
  return <TTheme>{node}</TTheme>;
}

describe("Wave Q-Audit-4C: FactionsRoot, CharacterStats & SleeveRoot 5Hz Signature-Gated Performance", () => {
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
    jest.useRealTimers();
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    host = document.createElement("div");
    document.body.appendChild(host);
    prestigeWorkerScripts();
    workerScripts.clear();
    cancelAllPendingSpawns();
    setupBasicTestingEnvironment();
    replaceCurrentNodeMults(new BitNodeMultipliers());
    Player.factions = [];
    Player.factionInvitations = [];
    Player.factionRumors.clear();
    Player.augmentations = [];
    Player.queuedAugmentations = [];
    Player.sleeves = [];
    InvitationsSeen.clear();
    resetSleeveGuideDismissal();
    for (const faction of Object.values(Factions)) {
      faction.prestigeSourceFile();
      faction.discovery = FactionDiscovery.unknown;
    }
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    jest.clearAllTimers();
    jest.useRealTimers();
    Player.sleeves = [];
    InvitationsSeen.clear();
    resetSleeveGuideDismissal();
    for (const faction of Object.values(Factions)) {
      faction.prestigeSourceFile();
      faction.discovery = FactionDiscovery.unknown;
    }
    replaceCurrentNodeMults(new BitNodeMultipliers());
    prestigeWorkerScripts();
    workerScripts.clear();
    cancelAllPendingSpawns();
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    jest.restoreAllMocks();
  });

  test("F-5: FactionsRoot skips 5Hz re-renders on between-threshold Player.money ticks and updates immediately on money-threshold or rep changes", () => {
    joinFaction(Factions[FactionName.CyberSec]);
    Factions[FactionName.CyberSec].playerReputation = 500;
    Factions[FactionName.Sector12].discovery = FactionDiscovery.known;
    Factions[FactionName.TianDiHui].discovery = FactionDiscovery.known;
    Factions[FactionName.Aevum].discovery = FactionDiscovery.known;
    Player.city = CityName.Sector12;
    Player.money = 100_000; // Below all faction money thresholds ($500k+)

    let commits = 0;
    const onRender: React.ProfilerOnRenderCallback = () => {
      commits += 1;
    };

    act(() => {
      ReactDOM.render(
        withTheme(
          <React.Profiler id="factions-root" onRender={onRender}>
            <FactionsRoot />
          </React.Profiler>,
        ),
        host,
      );
    });
    expect(commits).toBeGreaterThanOrEqual(1);
    expect(host.textContent).toContain("Sector-12");
    expect(host.textContent).toContain("Have $15.000m");

    // 1. 10 ticks of passive income (+1 $/tick) between money thresholds MUST cause 0 wasted re-renders
    commits = 0;
    for (let i = 0; i < 10; i++) {
      Player.money += 1;
      act(() => {
        GameCycleEvents.emit();
      });
    }
    expect(commits).toBe(0);

    // 2. Crossing Sector-12's $15m money threshold re-renders immediately and updates join progress
    Player.money = 21_000_000;
    act(() => {
      GameCycleEvents.emit();
    });
    expect(commits).toBeGreaterThanOrEqual(1);
    expect(host.textContent).toContain("Join requirements met — invitation pending!");

    // 3. Mutating live faction reputation re-renders immediately
    commits = 0;
    Factions[FactionName.CyberSec].playerReputation = 1500;
    act(() => {
      GameCycleEvents.emit();
    });
    expect(commits).toBeGreaterThanOrEqual(1);
    expect(host.textContent).toContain("1.500k rep");

    // 4. Subsequent passive income ticks strictly between $20m and $30m thresholds return to 0 re-renders
    commits = 0;
    for (let i = 0; i < 5; i++) {
      Player.money += 100;
      act(() => {
        GameCycleEvents.emit();
      });
    }
    expect(commits).toBe(0);
  });

  test("F-6a: CharacterStats skips sub-second 5Hz playtime ticks and updates immediately on whole-second, skill, karma, or open MoneyModal changes", () => {
    Player.playtimeSinceLastAug = 10_000;
    Player.playtimeSinceLastBitnode = 10_000;
    Player.totalPlaytime = 10_000;
    Player.money = 1_000;
    Player.karma = -5;
    Player.skills.hacking = 10;

    let commits = 0;
    const onRender: React.ProfilerOnRenderCallback = () => {
      commits += 1;
    };

    act(() => {
      ReactDOM.render(
        withTheme(
          <React.Profiler id="character-stats" onRender={onRender}>
            <CharacterStats />
          </React.Profiler>,
        ),
        host,
      );
    });
    expect(commits).toBeGreaterThanOrEqual(1);
    expect(host.textContent).toContain("10 seconds");

    // 1. 4 sub-second 200ms ticks within the same whole second (10.2s..10.8s) MUST cause 0 wasted re-renders
    commits = 0;
    for (let i = 0; i < 4; i++) {
      Player.playtimeSinceLastAug += 200;
      Player.playtimeSinceLastBitnode += 200;
      Player.totalPlaytime += 200;
      act(() => {
        GameCycleEvents.emit();
      });
    }
    expect(commits).toBe(0);

    // 2. Crossing into the next whole second (11_000ms) re-renders immediately
    Player.playtimeSinceLastAug += 200;
    Player.playtimeSinceLastBitnode += 200;
    Player.totalPlaytime += 200;
    act(() => {
      GameCycleEvents.emit();
    });
    expect(commits).toBeGreaterThanOrEqual(1);
    expect(host.textContent).toContain("11 seconds");

    // 3. Live skill & karma mutations re-render immediately
    commits = 0;
    Player.skills.hacking = 25;
    act(() => {
      GameCycleEvents.emit();
    });
    expect(commits).toBeGreaterThanOrEqual(1);

    commits = 0;
    Player.karma = -12.5;
    act(() => {
      GameCycleEvents.emit();
    });
    expect(commits).toBeGreaterThanOrEqual(1);
    expect(host.textContent).toContain("-12.500");

    // 4. Open Money Sources modal stays live when Player.moneySourceA mutates even if Player.money is unchanged
    const moneyBtn = host.querySelector<HTMLButtonElement>('button[aria-label="View money sources breakdown"]');
    expect(moneyBtn).not.toBeNull();
    act(() => {
      moneyBtn?.click();
    });

    commits = 0;
    Player.moneySourceA.hacking += 5_000;
    Player.moneySourceA.total += 5_000;
    act(() => {
      GameCycleEvents.emit();
    });
    expect(commits).toBeGreaterThanOrEqual(1);
    expect(document.body.textContent).toContain("Hacking:");
  });

  test("F-6b: SleeveRoot skips idle 5Hz ticks between 1Hz Sleeve.process() updates and updates immediately on shock, sync, task, or bonus-time threshold changes", () => {
    const sleeve0 = new Sleeve();
    sleeve0.stopWork();
    sleeve0.shock = 50;
    sleeve0.sync = 40;
    sleeve0.storedCycles = 0;
    const sleeve1 = new Sleeve();
    sleeve1.stopWork();
    sleeve1.shock = 0;
    sleeve1.sync = 100;
    sleeve1.storedCycles = 0;
    Player.sleeves = [sleeve0, sleeve1];
    Player.money = 1_000_000;

    let commits = 0;
    const onRender: React.ProfilerOnRenderCallback = () => {
      commits += 1;
    };

    act(() => {
      ReactDOM.render(
        withTheme(
          <React.Profiler id="sleeve-root" onRender={onRender}>
            <SleeveRoot />
          </React.Profiler>,
        ),
        host,
      );
    });
    expect(commits).toBeGreaterThanOrEqual(1);
    expect(host.textContent).toContain("Sleeve #1");
    expect(host.textContent).toContain("currently idle");

    // 1. 4 idle 200ms ticks (storedCycles 1..4 below bonus-time display threshold > 10, passive money > TravelCost) -> 0 re-renders
    commits = 0;
    for (let i = 1; i <= 4; i++) {
      sleeve0.storedCycles = i;
      Player.money += 1;
      act(() => {
        GameCycleEvents.emit();
      });
    }
    expect(commits).toBe(0);

    // 2. Live shock mutation re-renders immediately
    sleeve0.shock = 45;
    act(() => {
      GameCycleEvents.emit();
    });
    expect(commits).toBeGreaterThanOrEqual(1);
    expect(host.textContent).toContain("45.00");

    // 3. Live sync mutation re-renders immediately
    commits = 0;
    sleeve0.sync = 55;
    act(() => {
      GameCycleEvents.emit();
    });
    expect(commits).toBeGreaterThanOrEqual(1);
    expect(host.textContent).toContain("55.00");

    // 4. Live task assignment re-renders immediately
    commits = 0;
    sleeve0.shockRecovery();
    act(() => {
      GameCycleEvents.emit();
    });
    expect(commits).toBeGreaterThanOrEqual(1);
    expect(host.textContent).toContain("focus on shock recovery");

    // 5. Crossing storedCycles > 10 and > 50 bonus-time display thresholds re-renders immediately, then settles to 0 on idle ticks
    commits = 0;
    sleeve0.storedCycles = 50;
    act(() => {
      GameCycleEvents.emit();
    });
    expect(commits).toBeGreaterThanOrEqual(1);
    expect(host.textContent).not.toContain("(boosted by bonus time)");

    commits = 0;
    sleeve0.storedCycles = 51;
    act(() => {
      GameCycleEvents.emit();
    });
    expect(commits).toBeGreaterThanOrEqual(1);
    expect(host.textContent).toContain("(boosted by bonus time)");

    commits = 0;
    for (let i = 0; i < 4; i++) {
      act(() => {
        GameCycleEvents.emit();
      });
    }
    expect(commits).toBe(0);
  });
});
