import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import type { editor, Position } from "monaco-editor";

import { CompletedProgramName, LiteratureName, MessageFilename } from "@enums";
import { Player } from "@player";
import { clearDarknet, initDarkwebServer, populateDarknet } from "../../src/DarkNet/api/DarknetEngineApi";
import { freezeServer } from "../../src/DarkNet/api/DarknetNetscriptApi";
import * as LiteratureHelpers from "../../src/Literature/LiteratureHelpers";
import * as MessageHelpers from "../../src/Message/MessageHelpers";
import { root } from "../../src/Paths/Directory";
import type { ScriptFilePath } from "../../src/Paths/ScriptFilePath";
import { EditorEvents } from "../../src/ScriptEditor/EditorData";
import { OpenScript } from "../../src/ScriptEditor/ui/OpenScript";
import { getServerCode, isUnsavedFile, saveScript } from "../../src/ScriptEditor/ui/utils";
import { DeleteServer, GetAllServers, GetReachableServer, GetServer } from "../../src/Server/AllServers";
import { DarknetServer } from "../../src/Server/DarknetServer";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Settings } from "../../src/Settings/Settings";
import { Terminal } from "../../src/Terminal";
import { ls } from "../../src/Terminal/commands/ls";
import { Output, RawOutput } from "../../src/Terminal/OutputTypes";
import { TTheme } from "../../src/Themes/ui/Theme";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function getNonDarkwebDarknetServer(): DarknetServer {
  for (const s of GetAllServers(true)) {
    if (
      s instanceof DarknetServer &&
      s.hostname !== SpecialServers.DarkWeb &&
      !s.isStationary &&
      s.maxRam > 0 &&
      s.serversOnNetwork.length > 0 &&
      GetReachableServer(s.hostname) === s
    ) {
      return s;
    }
  }
  throw new Error("Expected at least one reachable non-darkweb online DarknetServer");
}

function createOpenScript(hostname: string, filename: ScriptFilePath, code: string): OpenScript {
  return new OpenScript(
    filename,
    code,
    hostname,
    { lineNumber: 1, column: 1 } as Position,
    {} as editor.ITextModel,
    false,
  );
}

function getTerminalOutputs(): Output[] {
  return Terminal.outputHistory.filter((item): item is Output => item instanceof Output);
}

function getTerminalRawNodes(): React.ReactNode[] {
  return Terminal.outputHistory.filter((item): item is RawOutput => item instanceof RawOutput).map((item) => item.raw);
}

function findSpanByText(container: HTMLElement, text: string): HTMLElement {
  const match = Array.from(container.querySelectorAll<HTMLElement>("span")).find(
    (el) => el.textContent === text && el.childElementCount === 0,
  );
  if (!match) {
    throw new Error(`Expected clickable span with text '${text}'`);
  }
  return match;
}

describe("Wave DN-2 — DarkNet Script Editor saveScript/getServerCode & Terminal ls Message Link Guards", () => {
  const originalTimestampsFormat = Settings.TimestampsFormat;
  const originalSaveGameOnFileSave = Settings.SaveGameOnFileSave;
  let host: HTMLDivElement | null = null;

  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    setupBasicTestingEnvironment();
    clearDarknet();
    Settings.TimestampsFormat = "";
    Settings.SaveGameOnFileSave = false;
    Terminal.action = null;
    Terminal.setcwd(root);
    Terminal.clear();
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    if (host) {
      act(() => {
        if (host) {
          ReactDOM.unmountComponentAtNode(host);
        }
      });
      host.remove();
      host = null;
    }
    Settings.TimestampsFormat = originalTimestampsFormat;
    Settings.SaveGameOnFileSave = originalSaveGameOnFileSave;
    Terminal.action = null;
    Terminal.setcwd(root);
    Terminal.clear();
    clearDarknet();
    jest.restoreAllMocks();
  });

  function renderRawNodes(nodes: React.ReactNode[]): HTMLDivElement {
    if (!host) throw new Error("Missing test DOM host");
    const target = host;
    act(() => {
      ReactDOM.render(
        React.createElement(
          TTheme,
          null,
          React.createElement(
            "div",
            null,
            ...nodes.map((node, i) => React.createElement(React.Fragment, { key: i }, node)),
          ),
        ),
        target,
      );
    });
    return target;
  }

  test("P1-1a: saveScript blocks frozen and unauthenticated non-darkweb DarknetServer while preserving authed DarkNet, n00dles, and darkweb", () => {
    const home = Player.getHomeComputer();
    home.pushProgram(CompletedProgramName.darkscape);
    initDarkwebServer();
    populateDarknet();

    const dnet = getNonDarkwebDarknetServer();
    const savedRam = dnet.maxRam;
    const scriptPath = "dnet-edit.js" as ScriptFilePath;
    dnet.writeToContentFile(scriptPath, "original-dnet-code");

    const dialogSpy = jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    jest.spyOn(SnackbarEvents, "emit").mockImplementation(() => {});
    const editorSpy = jest.fn();
    const unsubEditor = EditorEvents.subscribe(editorSpy);

    try {
      const openScript = createOpenScript(dnet.hostname, scriptPath, "tampered-code");

      // 1. Unauthenticated non-darkweb DarknetServer -> saveScript returns false, shows dialog, no write, no EditorEvents
      dnet.hasAdminRights = false;
      expect(saveScript(openScript)).toBe(false);
      expect(dnet.getContentFile(scriptPath)?.content).toBe("original-dnet-code");
      expect(dialogSpy).toHaveBeenCalledWith(`Darknet server '${dnet.hostname}' requires authentication first.`);
      expect(editorSpy).not.toHaveBeenCalled();

      // 2. Frozen (maxRam === 0) authenticated non-darkweb DarknetServer -> saveScript returns false, shows dialog, no write
      dialogSpy.mockClear();
      dnet.hasAdminRights = true;
      freezeServer(dnet);
      expect(saveScript(openScript)).toBe(false);
      expect(dnet.getContentFile(scriptPath)?.content).toBe("original-dnet-code");
      expect(dialogSpy).toHaveBeenCalledWith(`Darknet server '${dnet.hostname}' is frozen or offline.`);
      expect(editorSpy).not.toHaveBeenCalled();

      // 3. Non-existent server -> returns false and shows dialog
      dialogSpy.mockClear();
      expect(saveScript(createOpenScript("non-existent-host", scriptPath, "x"))).toBe(false);
      expect(dialogSpy).toHaveBeenCalledWith("Server non-existent-host does not exist.");
      expect(editorSpy).not.toHaveBeenCalled();

      // 4. Authenticated online non-darkweb DarknetServer -> returns true and writes content
      dialogSpy.mockClear();
      dnet.maxRam = savedRam;
      dnet.hasAdminRights = true;
      expect(saveScript(openScript)).toBe(true);
      expect(dnet.getContentFile(scriptPath)?.content).toBe("tampered-code");
      expect(dialogSpy).not.toHaveBeenCalled();
      expect(editorSpy).toHaveBeenCalledWith(dnet.hostname, scriptPath);

      // 5. Normal unrooted non-DarkNet server (n00dles) & SpecialServers.DarkWeb still save cleanly
      const n00dles = GetServer("n00dles");
      const darkweb = GetServer(SpecialServers.DarkWeb);
      if (!n00dles || !darkweb) throw new Error("Expected n00dles and darkweb");
      n00dles.hasAdminRights = false;
      expect(saveScript(createOpenScript("n00dles", scriptPath, "n00dles-code"))).toBe(true);
      expect(n00dles.getContentFile(scriptPath)?.content).toBe("n00dles-code");

      expect(saveScript(createOpenScript(SpecialServers.DarkWeb, scriptPath, "darkweb-code"))).toBe(true);
      expect(darkweb.getContentFile(scriptPath)?.content).toBe("darkweb-code");
    } finally {
      unsubEditor();
    }
  });

  test("P1-1b: getServerCode returns null for frozen/unauthenticated non-darkweb DarknetServer and returns code for valid targets", () => {
    const home = Player.getHomeComputer();
    home.pushProgram(CompletedProgramName.darkscape);
    initDarkwebServer();
    populateDarknet();

    const dnet = getNonDarkwebDarknetServer();
    const savedRam = dnet.maxRam;
    const scriptPath = "dnet-secret.js" as ScriptFilePath;
    dnet.writeToContentFile(scriptPath, "secret-dnet-code");
    const openScript = createOpenScript(dnet.hostname, scriptPath, "secret-dnet-code");

    // 1. Unauthenticated non-darkweb DarknetServer -> getServerCode returns null
    dnet.hasAdminRights = false;
    expect(getServerCode([openScript], 0)).toBeNull();
    expect(isUnsavedFile([openScript], 0)).toBe(true);

    // 2. Frozen non-darkweb DarknetServer -> getServerCode returns null
    dnet.hasAdminRights = true;
    freezeServer(dnet);
    expect(getServerCode([openScript], 0)).toBeNull();
    expect(isUnsavedFile([openScript], 0)).toBe(true);

    // 3. Authenticated online DarknetServer -> returns exact code
    dnet.maxRam = savedRam;
    dnet.hasAdminRights = true;
    expect(getServerCode([openScript], 0)).toBe("secret-dnet-code");
    expect(isUnsavedFile([openScript], 0)).toBe(false);

    // 4. Normal unrooted non-DarkNet server (n00dles) & darkweb -> return exact code
    const n00dles = GetServer("n00dles");
    const darkweb = GetServer(SpecialServers.DarkWeb);
    if (!n00dles || !darkweb) throw new Error("Expected n00dles and darkweb");
    n00dles.hasAdminRights = false;
    n00dles.writeToContentFile(scriptPath, "n00dles-read");
    expect(getServerCode([createOpenScript("n00dles", scriptPath, "n00dles-read")], 0)).toBe("n00dles-read");

    darkweb.writeToContentFile(scriptPath, "darkweb-read");
    expect(getServerCode([createOpenScript(SpecialServers.DarkWeb, scriptPath, "darkweb-read")], 0)).toBe(
      "darkweb-read",
    );
  });

  test("P1-2: Terminal ls ClickableMessageLink guards DarkNet auth/freeze, file deletion, and stale server while preserving valid targets", () => {
    const home = Player.getHomeComputer();
    home.pushProgram(CompletedProgramName.darkscape);
    initDarkwebServer();
    populateDarknet();

    const showLitSpy = jest.spyOn(LiteratureHelpers, "showLiterature").mockImplementation(() => {});
    const showMsgSpy = jest.spyOn(MessageHelpers, "showMessage").mockImplementation(() => {});

    const dnet = getNonDarkwebDarknetServer();
    const savedRam = dnet.maxRam;
    const litFile = LiteratureName.HackersStartingHandbook;
    const msgFile = MessageFilename.CyberSecTest;
    dnet.messages.push(litFile, msgFile);
    dnet.hasAdminRights = true;
    dnet.isConnectedTo = true;

    Terminal.clear();
    ls([], dnet);
    const rendered = renderRawNodes(getTerminalRawNodes());
    const litLink = findSpanByText(rendered, litFile);
    const msgLink = findSpanByText(rendered, msgFile);

    // (a) Unauthenticated non-darkweb DarknetServer: both .lit and .msg links blocked with Terminal.error
    dnet.hasAdminRights = false;
    Terminal.clear();
    act(() => {
      litLink.click();
      msgLink.click();
    });
    expect(showLitSpy).not.toHaveBeenCalled();
    expect(showMsgSpy).not.toHaveBeenCalled();
    expect(
      getTerminalOutputs().filter((o) => o.color === "error" && /admin rights|authenticate/i.test(o.text)),
    ).toHaveLength(2);

    // (b) Frozen non-darkweb DarknetServer (maxRam === 0): both .lit and .msg links blocked with Terminal.error
    dnet.hasAdminRights = true;
    freezeServer(dnet);
    Terminal.clear();
    act(() => {
      litLink.click();
      msgLink.click();
    });
    expect(showLitSpy).not.toHaveBeenCalled();
    expect(showMsgSpy).not.toHaveBeenCalled();
    expect(getTerminalOutputs().filter((o) => o.color === "error" && /frozen|offline/i.test(o.text))).toHaveLength(2);

    // (c) Authenticated online DarknetServer, but files removed from server.messages: blocked with Terminal.error
    dnet.maxRam = savedRam;
    dnet.hasAdminRights = true;
    dnet.messages = [];
    Terminal.clear();
    act(() => {
      litLink.click();
      msgLink.click();
    });
    expect(showLitSpy).not.toHaveBeenCalled();
    expect(showMsgSpy).not.toHaveBeenCalled();
    expect(getTerminalOutputs().filter((o) => o.color === "error" && /File not found/i.test(o.text))).toHaveLength(2);

    // (e) Authenticated online DarknetServer with files present: opens normally!
    dnet.messages.push(litFile, msgFile);
    Terminal.clear();
    act(() => {
      litLink.click();
      msgLink.click();
    });
    expect(showLitSpy).toHaveBeenCalledWith(litFile);
    expect(showMsgSpy).toHaveBeenCalledWith(msgFile);
    expect(getTerminalOutputs().some((o) => o.color === "error")).toBe(false);

    // (d) Stale/detached server (DeleteServer while isConnectedTo === true): blocked with Terminal.error
    showLitSpy.mockClear();
    showMsgSpy.mockClear();
    DeleteServer(dnet.hostname);
    Terminal.clear();
    act(() => {
      litLink.click();
      msgLink.click();
    });
    expect(showLitSpy).not.toHaveBeenCalled();
    expect(showMsgSpy).not.toHaveBeenCalled();
    expect(getTerminalOutputs().filter((o) => o.color === "error" && /no longer active/i.test(o.text))).toHaveLength(2);

    // (f) Normal unrooted server (n00dles) & darkweb still open .lit and .msg links normally
    const n00dles = GetServer("n00dles");
    const darkweb = GetServer(SpecialServers.DarkWeb);
    if (!n00dles || !darkweb) throw new Error("Expected n00dles and darkweb");

    for (const targetServer of [n00dles, darkweb]) {
      if (targetServer === n00dles) {
        targetServer.hasAdminRights = false;
      }
      targetServer.isConnectedTo = true;
      if (!targetServer.messages.includes(litFile)) targetServer.messages.push(litFile);
      if (!targetServer.messages.includes(msgFile)) targetServer.messages.push(msgFile);

      showLitSpy.mockClear();
      showMsgSpy.mockClear();
      Terminal.clear();
      ls([], targetServer);
      const targetDom = renderRawNodes(getTerminalRawNodes());
      const targetLit = findSpanByText(targetDom, litFile);
      const targetMsg = findSpanByText(targetDom, msgFile);

      Terminal.clear();
      act(() => {
        targetLit.click();
        targetMsg.click();
      });
      expect(showLitSpy).toHaveBeenCalledWith(litFile);
      expect(showMsgSpy).toHaveBeenCalledWith(msgFile);
      expect(getTerminalOutputs().some((o) => o.color === "error")).toBe(false);
    }
  });
});
