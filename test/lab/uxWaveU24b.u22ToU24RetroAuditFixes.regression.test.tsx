import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { CompletedProgramName, FactionDiscovery, FactionName, LiteratureName, MessageFilename } from "@enums";
import { Player } from "@player";
import { AugmentationsRoot } from "../../src/Augmentation/ui/AugmentationsRoot";
import { initBitNodeMultipliers } from "../../src/BitNode/BitNode";
import { BitverseRoot } from "../../src/BitNode/ui/BitverseRoot";
import { PortalModal } from "../../src/BitNode/ui/PortalModal";
import { Factions } from "../../src/Faction/Factions";
import { joinFaction } from "../../src/Faction/FactionHelpers";
import { showLiterature } from "../../src/Literature/LiteratureHelpers";
import { checkForMessagesToSend, showMessage } from "../../src/Message/MessageHelpers";
import { prestigeSourceFile } from "../../src/Prestige";
import { GetServer } from "../../src/Server/AllServers";
import { Server } from "../../src/Server/Server";
import { Settings } from "../../src/Settings/Settings";
import { SidebarRoot } from "../../src/Sidebar/ui/SidebarRoot";
import { getActiveBitNodeOptionLabels, getSourceFileActiveSummary } from "../../src/SourceFile/sourceFileEffects";
import { Terminal } from "../../src/Terminal";
import { TTheme } from "../../src/Themes/ui/Theme";
import { CharacterStats } from "../../src/ui/CharacterStats";
import { AlertEvents } from "../../src/ui/React/AlertManager";
import { Page, Router } from "../../src/ui/Router";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function withTheme(node: React.ReactElement): React.ReactElement {
  return React.createElement(TTheme, null, node);
}

function renderAlertText(payload: string | React.ReactElement): string {
  if (typeof payload === "string") return payload;
  const div = document.createElement("div");
  ReactDOM.render(withTheme(payload), div);
  const text = div.textContent ?? "";
  ReactDOM.unmountComponentAtNode(div);
  return text;
}

function getTerminalText(): string {
  return Terminal.outputHistory
    .map((entry) => {
      const val: unknown = entry.text;
      return typeof val === "string" ? val : "";
    })
    .join("\n");
}

describe("Wave U24-B — U22/U23/U24 Retrospective Audit Fixes (1 HIGH + 4 MEDIUM + 4 LOW)", () => {
  let host: HTMLDivElement;
  let savedTerminalHistory: typeof Terminal.outputHistory = [];
  let origSuppressMessages: boolean;
  let origSuppressLoadPopups: boolean;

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
    savedTerminalHistory = Terminal.outputHistory.slice();
    origSuppressMessages = Settings.SuppressMessages;
    origSuppressLoadPopups = Settings.SuppressLoadPopups;
    Settings.SuppressMessages = false;
    Settings.SuppressLoadPopups = true;
    setupBasicTestingEnvironment();
    Player.bitNodeN = 1;
    Player.sourceFiles.clear();
    Player.exploits = [];
    Player.augmentations = [];
    Player.queuedAugmentations = [];
    Player.factions = [];
    Player.factionInvitations = [];
    Player.factionRumors.clear();
    Player.bitNodeOptions.sourceFileOverrides.clear();
    Player.bitNodeOptions.intelligenceOverride = undefined;
    Player.bitNodeOptions.restrictHomePCUpgrade = false;
    Player.bitNodeOptions.disableGang = false;
    Player.bitNodeOptions.disableCorporation = false;
    Player.bitNodeOptions.disableBladeburner = false;
    Player.bitNodeOptions.disable4SData = false;
    Player.bitNodeOptions.disableHacknetServer = false;
    Player.bitNodeOptions.disableSleeveExpAndAugmentation = false;
    for (const faction of Object.values(Factions)) {
      faction.prestigeSourceFile();
      faction.discovery = FactionDiscovery.unknown;
    }
    initBitNodeMultipliers();
    Terminal.clear();

    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    Terminal.outputHistory = savedTerminalHistory.slice();
    Settings.SuppressMessages = origSuppressMessages;
    Settings.SuppressLoadPopups = origSuppressLoadPopups;
    jest.restoreAllMocks();
  });

  function render(node: React.ReactElement): void {
    act(() => {
      ReactDOM.render(withTheme(node), host);
    });
  }

  test("AUDIT-H1: All-overridden SFs=0 suppresses uncraftable Craft b1t_flum3.exe tip, shows Run when owned, and keeps Augmentations visible in SidebarRoot", () => {
    jest.useFakeTimers();
    try {
      // 1. Owned SF-1.2 all overridden to 0 (knowAboutBitverse() === false) -> NO "Craft b1t_flum3.exe" in Stats or Prestige; Sidebar still exposes Augmentations
      Player.sourceFiles.set(1, 2);
      Player.bitNodeOptions.sourceFileOverrides.set(1, 0);

      render(<CharacterStats />);
      expect(host.textContent).not.toContain("Craft b1t_flum3.exe");

      act(() => {
        ReactDOM.unmountComponentAtNode(host);
      });
      render(<SidebarRoot page={Page.Stats} />);
      expect(host.textContent).toContain("Augmentations");

      prestigeSourceFile(true);
      expect(getTerminalText()).not.toContain("Craft 'b1t_flum3.exe'");

      // 2. Active SF-1.1 with b1t_flum3.exe already on home -> says "Run b1t_flum3.exe", NOT "Craft"
      Player.bitNodeOptions.sourceFileOverrides.clear();
      Player.sourceFiles.set(1, 1);
      Player.getHomeComputer().pushProgram(CompletedProgramName.bitFlume);
      act(() => {
        ReactDOM.unmountComponentAtNode(host);
      });
      render(<CharacterStats />);
      expect(host.textContent).toContain("Run b1t_flum3.exe");
      expect(host.textContent).not.toContain("Craft b1t_flum3.exe");

      prestigeSourceFile(true);
      expect(getTerminalText()).toContain("Run 'b1t_flum3.exe'");
      expect(getTerminalText()).not.toContain("Craft 'b1t_flum3.exe'");
    } finally {
      jest.useRealTimers();
    }
  });

  test("AUDIT-M2: BitverseRoot does not recommend BN1 right after maxing SF-1 to 3/3", () => {
    Player.bitNodeN = 1;
    Player.sourceFiles.set(1, 2); // destroying BN1.3 -> pending SF-1.3 (nextSourceFileLvl(1) === 3)
    render(<BitverseRoot flume={false} quick={true} />);

    const banner = host.querySelector('[data-testid="bitverse-starter-banner"]');
    expect(banner).not.toBeNull();
    const text = banner?.textContent ?? "";
    expect(text).toContain("Source-File 1.3");
    expect(text).not.toMatch(/Good (first|next) picks:.*\bBN1\b/);
    expect(text).toContain("BN2");
    expect(text).toContain("BN4");
    expect(text).toContain("BN5");
  });

  test("AUDIT-M3 & M4 & L6 & L8: BN8 0-script entry prints Stock Market guidance (not hack n00dles), restrictHomePCUpgrade mentions 1 core, SF-1 drops unowned SF-9 ref, PortalModal aligns reset list", () => {
    jest.useFakeTimers();
    try {
      // M3: BN8 0-script entry
      Player.bitNodeN = 8;
      Player.sourceFiles.set(1, 1);
      Player.getHomeComputer().scripts.clear();
      prestigeSourceFile(false);
      const term = getTerminalText();
      expect(term).toContain("$250m");
      expect(term).toContain("Stock Market");
      expect(term).not.toContain("hack 'n00dles'");

      // M4: restrictHomePCUpgrade mentions 128GB RAM & 1 core
      const labels = getActiveBitNodeOptionLabels({
        restrictHomePCUpgrade: true,
        disableGang: false,
        disableCorporation: false,
        disableBladeburner: false,
        disable4SData: false,
        disableHacknetServer: false,
        disableSleeveExpAndAugmentation: false,
        intelligenceOverride: undefined,
      });
      expect(labels).toContain("Home PC capped at 128GB RAM / 1 core");

      // L8: SF-1 summary does not reference unowned SF-9
      const sf1Summary = getSourceFileActiveSummary(1, 1, 1, {
        bitNodeN: 1,
        bitNodeOptions: Player.bitNodeOptions,
        nodeMults: { GangSoftcap: 1, CorporationSoftcap: 1, BladeburnerRank: 1 },
      });
      expect(sf1Summary.activeLines.join(" ")).not.toContain("SF-9");

      // L6: PortalModal reset list aligns with U22-C (servers & programs besides NUKE.exe)
      render(<PortalModal open={true} onClose={() => {}} n={2} level={0} destroyedBitNode={1} flume={false} />);
      expect(document.body.textContent).toContain("besides NUKE.exe");
      expect(document.body.textContent).toMatch(/servers/i);
    } finally {
      jest.useRealTimers();
    }
  });

  test("AUDIT-M5 & L7 & L9: Already-known factions suppress false rumor footer in .msg/.lit, CyberSec members skip stale csec-test backdoor tip, and AugmentationsRoot aligns Go to Factions with knowAboutBitverse", () => {
    jest.spyOn(Router, "hidingMessages").mockReturnValue(false);
    const alerts: string[] = [];
    const unsub = AlertEvents.subscribe((payload) => {
      alerts.push(renderAlertText(payload));
    });

    try {
      // M5: HistoryOfSynthoids unlocks OmniTekIncorporated & Bladeburners — mark BOTH already known from an earlier run
      Factions[FactionName.OmniTekIncorporated].discovery = FactionDiscovery.known;
      Factions[FactionName.Bladeburners].discovery = FactionDiscovery.known;
      showLiterature(LiteratureName.HistoryOfSynthoids);
      expect(alerts).toHaveLength(1);
      expect(alerts[0]).toContain("cat history-of-synthoids.lit");
      expect(alerts[0]).not.toMatch(/faction rumor/i);

      // M5: j1.msg unlocks CyberSec rumor — mark CyberSec already known from an earlier run
      Factions[FactionName.CyberSec].discovery = FactionDiscovery.known;
      Player.skills.hacking = 45;
      Player.getHomeComputer().messages.push(MessageFilename.Jumper0);
      checkForMessagesToSend();
      expect(alerts).toHaveLength(2);
      expect(alerts[1]).toContain("cat j1.msg");
      expect(alerts[1]).not.toMatch(/faction rumor/i);

      // L9: Already joined CyberSec (e.g. post-reset / existing member) -> csec-test.msg skips newbie backdoor tip
      const csec = GetServer("CSEC");
      if (csec instanceof Server) {
        csec.backdoorInstalled = false;
      }
      joinFaction(Factions[FactionName.CyberSec]);
      showMessage(MessageFilename.CyberSecTest);
      expect(alerts).toHaveLength(3);
      expect(alerts[2]).toContain("cat csec-test.msg");
      expect(alerts[2]).not.toContain("scan-analyze");

      // L7: AugmentationsRoot empty queue offers Go to Factions when knowAboutBitverse() is true (aligned with SidebarRoot)
      Player.factions = [];
      Player.factionInvitations = [];
      Player.factionRumors.clear();
      for (const faction of Object.values(Factions)) {
        faction.prestigeSourceFile();
      }
      Player.sourceFiles.set(1, 1);
      render(<AugmentationsRoot exportGameFn={() => {}} installAugmentationsFn={() => {}} />);
      expect(host.textContent).toContain("Go to Factions");
    } finally {
      unsub();
    }
  });
});
