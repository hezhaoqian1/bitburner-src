import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";

import { CompletedProgramName } from "@enums";
import { Player } from "@player";
import { clearDarknet, initDarkwebServer, populateDarknet } from "../../src/DarkNet/api/DarknetEngineApi";
import { freezeServer } from "../../src/DarkNet/api/DarknetNetscriptApi";
import { deleteDarknetServer } from "../../src/DarkNet/controllers/NetworkMovement";
import { DarknetEvents, DarknetState } from "../../src/DarkNet/models/DarknetStateStore";
import { PasswordPrompt } from "../../src/DarkNet/ui/PasswordPrompt";
import { ServerDetailsModal } from "../../src/DarkNet/ui/ServerDetailsModal";
import { getDarknetServer } from "../../src/DarkNet/utils/darknetServerUtils";
import { GameCycleEvents } from "../../src/GameCycleEvents";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { root } from "../../src/Paths/Directory";
import type { ScriptFilePath } from "../../src/Paths/ScriptFilePath";
import type { TextFilePath } from "../../src/Paths/TextFilePath";
import { GetAllServers, GetReachableServer, GetServerOrThrow } from "../../src/Server/AllServers";
import { DarknetServer } from "../../src/Server/DarknetServer";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Settings } from "../../src/Settings/Settings";
import { Terminal } from "../../src/Terminal";
import { ls } from "../../src/Terminal/commands/ls";
import { TTheme } from "../../src/Themes/ui/Theme";
import { Page, Router } from "../../src/ui/Router";
import * as UtilityModule from "../../src/utils/Utility";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function withTheme(element: React.ReactElement): React.ReactElement {
  return <TTheme>{element}</TTheme>;
}

function getMovableOnlineDarknetServers(count: number): DarknetServer[] {
  const home = Player.getHomeComputer();
  home.pushProgram(CompletedProgramName.darkscape);
  initDarkwebServer();
  populateDarknet();

  const result: DarknetServer[] = [];
  for (const s of GetAllServers(true)) {
    if (
      s instanceof DarknetServer &&
      s.hostname !== SpecialServers.DarkWeb &&
      !s.isStationary &&
      s.maxRam > 0 &&
      s.serversOnNetwork.length > 0 &&
      GetReachableServer(s.hostname) === s
    ) {
      result.push(s);
      if (result.length >= count) {
        return result;
      }
    }
  }
  throw new Error(`Expected at least ${count} movable online Darknet servers, found ${result.length}`);
}

describe("Wave Q24-Darknet-3: Forced-Deletion Modal/Prompt Cleanup & Terminal ls Link Security", () => {
  const originalTimestampsFormat = Settings.TimestampsFormat;
  let host: HTMLDivElement;

  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    jest.useRealTimers();
    host = document.createElement("div");
    document.body.appendChild(host);
    prestigeWorkerScripts();
    workerScripts.clear();
    cancelAllPendingSpawns();
    setupBasicTestingEnvironment();
    clearDarknet();
    Settings.TimestampsFormat = "";
    Terminal.action = null;
    Terminal.contractOpen = false;
    Terminal.prestige();
    Terminal.setcwd(root);
    Terminal.clear();
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    DarknetState.mutationLock?.();
    DarknetState.openServer = null;
    jest.clearAllTimers();
    jest.useRealTimers();
    Settings.TimestampsFormat = originalTimestampsFormat;
    Terminal.action = null;
    Terminal.contractOpen = false;
    Terminal.prestige();
    Terminal.setcwd(root);
    Player.currentServer = SpecialServers.Home;
    clearDarknet();
    prestigeWorkerScripts();
    workerScripts.clear();
    cancelAllPendingSpawns();
    jest.restoreAllMocks();
  });

  test("Q24-D3a: deleteDarknetServer clears openServer, ServerDetailsModal auto-closes without recreating zombie serverState, and PasswordPrompt aborts auth on deleted servers", async () => {
    const [dnet1, dnet2, dnet3] = getMovableOnlineDarknetServers(3);

    // 1. Forced deletion clears DarknetState.openServer (unblocking canvas zoom)
    DarknetState.openServer = dnet1;
    deleteDarknetServer(dnet1, true);
    expect(DarknetState.openServer).toBeNull();
    expect(getDarknetServer(dnet1.hostname)).toBeNull();
    expect(DarknetState.serverState.has(dnet1.hostname)).toBe(false);

    // 2. ServerDetailsModal open when server is forcibly deleted: GameCycleEvents / DarknetEvents close it without recreating serverState
    const onCloseModal = jest.fn();
    dnet2.hasAdminRights = true;
    act(() => {
      ReactDOM.render(
        withTheme(<ServerDetailsModal open={true} onClose={onCloseModal} server={dnet2} classes={{}} />),
        host,
      );
    });
    expect(DarknetState.serverState.has(dnet2.hostname)).toBe(true);
    expect(onCloseModal).not.toHaveBeenCalled();

    deleteDarknetServer(dnet2, true);
    expect(DarknetState.serverState.has(dnet2.hostname)).toBe(false);

    act(() => {
      GameCycleEvents.emit();
    });
    expect(onCloseModal).toHaveBeenCalledTimes(1);
    expect(DarknetState.serverState.has(dnet2.hostname)).toBe(false);

    onCloseModal.mockClear();
    act(() => {
      DarknetEvents.emit();
    });
    expect(onCloseModal).toHaveBeenCalledTimes(1);
    expect(DarknetState.serverState.has(dnet2.hostname)).toBe(false);

    // Re-rendering ServerDetailsModal open={true} for an already-deleted server must not recreate zombie serverState
    onCloseModal.mockClear();
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
      ReactDOM.render(
        withTheme(<ServerDetailsModal open={true} onClose={onCloseModal} server={dnet2} classes={{}} />),
        host,
      );
    });
    expect(DarknetState.serverState.has(dnet2.hostname)).toBe(false);
    expect(onCloseModal).toHaveBeenCalledTimes(1);

    // 3. In-flight PasswordPrompt.attemptPassword aborts cleanly if server is deleted mid-sleep
    let resolveSleep: (() => void) | null = null;
    const sleepSpy = jest.spyOn(UtilityModule, "sleep").mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveSleep = resolve;
        }),
    );
    const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});

    dnet3.hasAdminRights = false;
    dnet3.password = "secret123";
    const onClosePrompt = jest.fn();

    act(() => {
      ReactDOM.unmountComponentAtNode(host);
      ReactDOM.render(withTheme(<PasswordPrompt server={dnet3} onClose={onClosePrompt} />), host);
    });

    const input = host.querySelector<HTMLInputElement>('input[type="text"]');
    expect(input).not.toBeNull();
    const submitBtn = Array.from(host.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("Submit Password"),
    );
    expect(submitBtn).toBeDefined();

    if (input) {
      act(() => {
        Reflect.set(HTMLInputElement.prototype, "value", "secret123", input);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    }

    act(() => {
      submitBtn?.click();
    });
    expect(sleepSpy).toHaveBeenCalledTimes(1);
    expect(resolveSleep).not.toBeNull();

    // Delete server while auth sleep is in flight
    deleteDarknetServer(dnet3, true);
    expect(DarknetState.serverState.has(dnet3.hostname)).toBe(false);
    const chaExpBefore = Player.exp.charisma;

    await act(async () => {
      resolveSleep?.();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(dnet3.hasAdminRights).toBe(false);
    expect(Player.exp.charisma).toBe(chaExpBefore);
    expect(DarknetState.serverState.has(dnet3.hostname)).toBe(false);
    expect(onClosePrompt).toHaveBeenCalledTimes(1);
    expect(consoleErrorSpy).not.toHaveBeenCalled();

    // Submitting again when server is already deleted closes immediately without starting sleep
    onClosePrompt.mockClear();
    sleepSpy.mockClear();
    act(() => {
      submitBtn?.click();
    });
    expect(sleepSpy).not.toHaveBeenCalled();
    expect(onClosePrompt).toHaveBeenCalledTimes(1);
    expect(dnet3.hasAdminRights).toBe(false);
  });

  test("Q24-D3b: Terminal ls clickable content links enforce live-server, Darknet auth, frozen-server, and file-existence guards", () => {
    const [dnet] = getMovableOnlineDarknetServers(1);
    const darkweb = GetServerOrThrow(SpecialServers.DarkWeb);
    const home = Player.getHomeComputer();

    const scriptPath = "secret.js" as ScriptFilePath;
    const textPath = "notes.txt" as TextFilePath;
    dnet.writeToContentFile(scriptPath, "export async function main() { return 42; }");
    dnet.writeToContentFile(textPath, "classified-intel");
    dnet.hasAdminRights = true;

    const toPageSpy = jest.spyOn(Router, "toPage").mockImplementation(() => {});
    const errorSpy = jest.spyOn(Terminal, "error").mockImplementation(() => {});
    const printRawSpy = jest.spyOn(Terminal, "printRaw").mockImplementation(() => {});

    const renderLsAndGetLink = (
      targetServer: typeof dnet | typeof darkweb | typeof home,
      label: string,
    ): HTMLElement => {
      printRawSpy.mockClear();
      ls([], targetServer);
      expect(printRawSpy).toHaveBeenCalled();
      const renderedElements = printRawSpy.mock.calls.map(([el], idx) => (
        <React.Fragment key={idx}>{el}</React.Fragment>
      ));
      act(() => {
        ReactDOM.render(withTheme(<div>{renderedElements}</div>), host);
      });
      const link = Array.from(host.querySelectorAll("span")).find(
        (el) => el.children.length === 0 && el.textContent === label,
      );
      if (!link) {
        throw new Error(`Expected clickable ls link for '${label}'`);
      }
      return link;
    };

    // 1. Online authenticated Darknet server: clicking link opens ScriptEditor with exact content
    const dnetScriptLink = renderLsAndGetLink(dnet, scriptPath);
    act(() => {
      dnetScriptLink.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(errorSpy).not.toHaveBeenCalled();
    expect(toPageSpy).toHaveBeenCalledTimes(1);
    expect(toPageSpy).toHaveBeenCalledWith(
      Page.ScriptEditor,
      expect.objectContaining({
        options: expect.objectContaining({ hostname: dnet.hostname }) as unknown,
      }),
    );

    // 2. Unauthenticated Darknet server: clicking link is rejected and does NOT open ScriptEditor
    toPageSpy.mockClear();
    errorSpy.mockClear();
    dnet.hasAdminRights = false;
    act(() => {
      dnetScriptLink.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(toPageSpy).not.toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("requires admin rights"));

    // 3. Frozen authenticated Darknet server: clicking link is rejected and does NOT open ScriptEditor
    toPageSpy.mockClear();
    errorSpy.mockClear();
    const origMaxRam = dnet.maxRam;
    dnet.hasAdminRights = true;
    freezeServer(dnet);
    expect(dnet.maxRam).toBe(0);
    act(() => {
      dnetScriptLink.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(toPageSpy).not.toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("frozen or offline"));

    // 4. Deleted file on live authenticated Darknet server: clicking stale link errors instead of opening empty editor
    dnet.maxRam = origMaxRam;
    dnet.isStationary = false;
    const dnetNotesLink = renderLsAndGetLink(dnet, textPath);
    expect(dnet.removeFile(textPath).res).toBe(true);
    toPageSpy.mockClear();
    errorSpy.mockClear();
    act(() => {
      dnetNotesLink.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(toPageSpy).not.toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("File not found"));

    // 5. Deleted server: clicking stale link errors and does NOT open ScriptEditor
    const staleLink = renderLsAndGetLink(dnet, scriptPath);
    deleteDarknetServer(dnet, true);
    toPageSpy.mockClear();
    errorSpy.mockClear();
    act(() => {
      staleLink.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(toPageSpy).not.toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("no longer active"));

    // 6. SpecialServers.DarkWeb (even with maxRam = 0) and home remain fully clickable
    darkweb.maxRam = 0;
    darkweb.writeToContentFile(textPath, "darkweb-ok");
    const dwLink = renderLsAndGetLink(darkweb, textPath);
    toPageSpy.mockClear();
    errorSpy.mockClear();
    act(() => {
      dwLink.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(errorSpy).not.toHaveBeenCalled();
    expect(toPageSpy).toHaveBeenCalledTimes(1);

    home.writeToContentFile(scriptPath, "export async function main() {}");
    const homeLink = renderLsAndGetLink(home, scriptPath);
    toPageSpy.mockClear();
    errorSpy.mockClear();
    act(() => {
      homeLink.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(errorSpy).not.toHaveBeenCalled();
    expect(toPageSpy).toHaveBeenCalledTimes(1);
  });
});
