import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { FactionDiscovery, LiteratureName, MessageFilename } from "@enums";
import { Player } from "@player";
import { Factions } from "../../src/Faction/Factions";
import { showLiterature } from "../../src/Literature/LiteratureHelpers";
import { checkForMessagesToSend, showMessage } from "../../src/Message/MessageHelpers";
import { GetServer } from "../../src/Server/AllServers";
import { Server } from "../../src/Server/Server";
import { Settings } from "../../src/Settings/Settings";
import { TTheme } from "../../src/Themes/ui/Theme";
import { AlertEvents } from "../../src/ui/React/AlertManager";
import { Router } from "../../src/ui/Router";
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

function renderNodeToText(node: string | JSX.Element): string {
  const box = document.createElement("div");
  act(() => {
    ReactDOM.render(withTheme(typeof node === "string" ? React.createElement("span", null, node) : node), box);
  });
  const text = box.textContent ?? "";
  act(() => {
    ReactDOM.unmountComponentAtNode(box);
  });
  return text;
}

describe("Wave U22-A — Messages (j0.msg / csec-test.msg) & Literature Onboarding UX", () => {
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
    Settings.SuppressMessages = false;
    Player.bitNodeN = 1;
    Player.sourceFiles.clear();
    Player.bitNodeOptions.sourceFileOverrides.clear();
    Player.factions = [];
    Player.factionInvitations = [];
    Player.factionRumors.clear();
    for (const faction of Object.values(Factions)) {
      faction.prestigeSourceFile();
      faction.discovery = FactionDiscovery.unknown;
    }
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test("U22A-1: j0.msg, j1.msg & csec-test.msg teach cat re-read, run fl1ght.exe, conditional backdoor tip, and only announce newly discovered faction rumors", () => {
    jest.spyOn(Router, "hidingMessages").mockReturnValue(false);
    const alerts: Array<string | JSX.Element> = [];
    const unsub = AlertEvents.subscribe((content) => alerts.push(content));

    try {
      const home = Player.getHomeComputer();
      home.messages = [];

      // 1. Hack 25 -> j0.msg: preserves legacy prefix, teaches cat j0.msg & run fl1ght.exe, no rumor text
      Player.skills.hacking = 25;
      checkForMessagesToSend();
      expect(alerts).toHaveLength(1);
      const j0Text = renderNodeToText(alerts[0]);
      expect(j0Text).toContain("This message was saved as j0.msg onto your home computer.");
      expect(j0Text).toContain("cat j0.msg");
      expect(j0Text).toContain("run fl1ght.exe");
      expect(j0Text).toContain("Milestones");
      expect(j0Text).not.toMatch(/rumor/i);

      // 2. Hack 40 -> j1.msg: unlocks NEW CyberSec rumor -> announces rumor once
      Player.skills.hacking = 40;
      checkForMessagesToSend();
      expect(alerts).toHaveLength(2);
      const j1Text = renderNodeToText(alerts[1]);
      expect(j1Text).toContain("cat j1.msg");
      expect(j1Text).toMatch(/new faction rumor/i);
      expect(j1Text).toContain("Factions");

      // 3. Hack 50 -> csec-test.msg (CSEC not backdoored yet, rumor already recorded from j1.msg):
      // teaches cat csec-test.msg + Milestones/scan-analyze/backdoor tip, NO duplicate rumor notice!
      const csec = must(GetServer("CSEC"), "CSEC");
      if (!(csec instanceof Server)) throw new Error("Expected normal Server");
      csec.backdoorInstalled = false;
      Player.skills.hacking = 50;
      checkForMessagesToSend();
      expect(alerts).toHaveLength(3);
      const csecText = renderNodeToText(alerts[2]);
      expect(csecText).toContain("cat csec-test.msg");
      expect(csecText).toContain("Milestones");
      expect(csecText).toContain("scan-analyze");
      expect(csecText).not.toMatch(/new faction rumor/i);

      // 4. Re-reading csec-test.msg on a save where CSEC is ALREADY backdoored omits stale backdoor tip!
      csec.backdoorInstalled = true;
      showMessage(MessageFilename.CyberSecTest);
      expect(alerts).toHaveLength(4);
      const rereadText = renderNodeToText(alerts[3]);
      expect(rereadText).toContain("cat csec-test.msg");
      expect(rereadText).not.toContain("scan-analyze");
      expect(rereadText).not.toMatch(/new faction rumor/i);
    } finally {
      unsub();
    }
  });

  test("U22A-2: showLiterature shows server-accurate cat footer, announces newly unlocked rumors once without spoiler names, and handbook covers -t & 2.40GB starter template", () => {
    const alerts: Array<string | JSX.Element> = [];
    const unsub = AlertEvents.subscribe((content) => alerts.push(content));

    try {
      // 1. hackers-starting-handbook.lit: teaches -t & 2.40GB starter template, qualifies Sector-12, zero rumor noise
      showLiterature(LiteratureName.HackersStartingHandbook);
      expect(alerts).toHaveLength(1);
      const handbookText = renderNodeToText(alerts[0]);
      expect(handbookText).toContain("cat hackers-starting-handbook.lit");
      expect(handbookText).toContain("-t");
      expect(handbookText).toContain("2.40GB");
      expect(handbookText).toContain("Sector-12");
      expect(handbookText).not.toContain("saved onto your home computer");
      expect(handbookText).not.toMatch(/rumor/i);

      // 2. First read of HistoryOfSynthoids (grants 2 rumors): announces exact count without listing faction names in the footer
      showLiterature(LiteratureName.HistoryOfSynthoids);
      expect(alerts).toHaveLength(2);
      const firstLitText = renderNodeToText(alerts[1]);
      expect(firstLitText).toContain(`cat ${LiteratureName.HistoryOfSynthoids}`);
      expect(firstLitText).toContain(
        "2 new faction rumors recorded — open Factions in the sidebar to view rumored factions.",
      );

      // 3. Second read (old save / re-read where rumors already exist): ZERO duplicate rumor notice!
      showLiterature(LiteratureName.HistoryOfSynthoids);
      expect(alerts).toHaveLength(3);
      const secondLitText = renderNodeToText(alerts[2]);
      expect(secondLitText).not.toMatch(/new faction rumor/i);
    } finally {
      unsub();
    }
  });
});
