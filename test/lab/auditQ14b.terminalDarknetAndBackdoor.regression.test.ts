import { CompletedProgramName } from "@enums";
import { Player } from "@player";
import { clearDarknet, initDarkwebServer, populateDarknet } from "../../src/DarkNet/api/DarknetEngineApi";
import { freezeServer } from "../../src/DarkNet/api/DarknetNetscriptApi";
import { DarknetEvents } from "../../src/DarkNet/models/DarknetStateStore";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import { root } from "../../src/Paths/Directory";
import type { TextFilePath } from "../../src/Paths/TextFilePath";
import {
  AddToAllServers,
  connectServers,
  createUniqueRandomIp,
  DeleteServer,
  GetAllServers,
  GetReachableServer,
  GetServer,
} from "../../src/Server/AllServers";
import { DarknetServer } from "../../src/Server/DarknetServer";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Server } from "../../src/Server/Server";
import { Settings } from "../../src/Settings/Settings";
import { Terminal } from "../../src/Terminal";
import { backdoor } from "../../src/Terminal/commands/backdoor";
import { cp } from "../../src/Terminal/commands/cp";
import { mv } from "../../src/Terminal/commands/mv";
import { nano } from "../../src/Terminal/commands/nano";
import { rm } from "../../src/Terminal/commands/rm";
import { vim } from "../../src/Terminal/commands/vim";
import { Output } from "../../src/Terminal/OutputTypes";
import { PromptEvent } from "../../src/ui/React/PromptManager";
import { Router } from "../../src/ui/Router";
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

function getTerminalOutputs(): Output[] {
  return Terminal.outputHistory.filter((item): item is Output => item instanceof Output);
}

describe("Wave Q14-B: Terminal Darknet auth/freeze guards for rm/mv/cp/editor and stale-server backdoor protection", () => {
  const originalTimestampsFormat = Settings.TimestampsFormat;

  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    jest.useRealTimers();
    prestigeWorkerScripts();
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
    jest.clearAllTimers();
    jest.useRealTimers();
    Settings.TimestampsFormat = originalTimestampsFormat;
    Terminal.action = null;
    Terminal.contractOpen = false;
    Terminal.prestige();
    Terminal.setcwd(root);
    clearDarknet();
    prestigeWorkerScripts();
    cancelAllPendingSpawns();
    jest.restoreAllMocks();
  });

  test("Q14-4a: Terminal rm, mv, cp, nano, and vim block unauthenticated and frozen Darknet servers while allowing valid targets", () => {
    const home = Player.getHomeComputer();
    home.pushProgram(CompletedProgramName.darkscape);
    initDarkwebServer();
    populateDarknet();

    const dnet = getNonDarkwebDarknetServer();
    dnet.writeToContentFile("a.txt" as TextFilePath, "alpha");
    dnet.writeToContentFile("b.txt" as TextFilePath, "beta");

    const toPageSpy = jest.spyOn(Router, "toPage").mockImplementation(() => undefined);
    const promptSpy = jest.fn();
    const unsubPrompt = PromptEvent.subscribe(promptSpy);

    try {
      // 1. Unauthenticated online Darknet server: all 5 commands must be rejected with zero side effects
      dnet.hasAdminRights = false;

      Terminal.clear();
      rm(["-f", "a.txt"], dnet);
      expect(dnet.getContentFile("a.txt" as TextFilePath)?.content).toBe("alpha");
      expect(getTerminalOutputs().some((o) => o.color === "error" && o.text.includes("requires authentication"))).toBe(
        true,
      );

      Terminal.clear();
      rm(["a.txt", "b.txt"], dnet);
      expect(promptSpy).not.toHaveBeenCalled();
      expect(dnet.getContentFile("a.txt" as TextFilePath)?.content).toBe("alpha");

      Terminal.clear();
      mv(["a.txt", "moved.txt"], dnet);
      expect(dnet.getContentFile("a.txt" as TextFilePath)?.content).toBe("alpha");
      expect(dnet.getContentFile("moved.txt" as TextFilePath)).toBeNull();
      expect(getTerminalOutputs().some((o) => o.color === "error" && o.text.includes("requires authentication"))).toBe(
        true,
      );

      Terminal.clear();
      cp(["a.txt", "copied.txt"], dnet);
      expect(dnet.getContentFile("copied.txt" as TextFilePath)).toBeNull();
      expect(getTerminalOutputs().some((o) => o.color === "error" && o.text.includes("requires authentication"))).toBe(
        true,
      );

      Terminal.clear();
      nano(["a.txt"], dnet);
      expect(toPageSpy).not.toHaveBeenCalled();
      expect(getTerminalOutputs().some((o) => o.color === "error" && o.text.includes("requires authentication"))).toBe(
        true,
      );

      Terminal.clear();
      vim(["a.txt"], dnet);
      expect(toPageSpy).not.toHaveBeenCalled();
      expect(getTerminalOutputs().some((o) => o.color === "error" && o.text.includes("requires authentication"))).toBe(
        true,
      );

      // 2. Frozen (maxRam <= 0) authenticated Darknet server: all 5 commands must be rejected with zero side effects
      dnet.hasAdminRights = true;
      const savedRam = dnet.maxRam;
      freezeServer(dnet);

      for (const action of [
        () => rm(["-f", "a.txt"], dnet),
        () => rm(["a.txt", "b.txt"], dnet),
        () => mv(["a.txt", "moved.txt"], dnet),
        () => cp(["a.txt", "copied.txt"], dnet),
        () => nano(["a.txt"], dnet),
        () => vim(["a.txt"], dnet),
      ]) {
        Terminal.clear();
        action();
        expect(getTerminalOutputs().some((o) => o.color === "error" && o.text.includes("frozen or offline"))).toBe(
          true,
        );
      }
      expect(promptSpy).not.toHaveBeenCalled();
      expect(toPageSpy).not.toHaveBeenCalled();
      expect(dnet.getContentFile("a.txt" as TextFilePath)?.content).toBe("alpha");
      expect(dnet.getContentFile("moved.txt" as TextFilePath)).toBeNull();
      expect(dnet.getContentFile("copied.txt" as TextFilePath)).toBeNull();

      // 3. Authenticated online Darknet server: cp, mv, nano, vim, and rm all succeed cleanly
      dnet.maxRam = savedRam;
      dnet.isStationary = false;
      dnet.hasAdminRights = true;

      cp(["a.txt", "copied.txt"], dnet);
      expect(dnet.getContentFile("copied.txt" as TextFilePath)?.content).toBe("alpha");

      mv(["copied.txt", "moved.txt"], dnet);
      expect(dnet.getContentFile("copied.txt" as TextFilePath)).toBeNull();
      expect(dnet.getContentFile("moved.txt" as TextFilePath)?.content).toBe("alpha");

      nano(["moved.txt"], dnet);
      vim(["moved.txt"], dnet);
      expect(toPageSpy).toHaveBeenCalledTimes(2);

      rm(["-f", "moved.txt"], dnet);
      expect(dnet.getContentFile("moved.txt" as TextFilePath)).toBeNull();

      // 4. SpecialServers.DarkWeb and home remain usable
      const darkweb = GetServer(SpecialServers.DarkWeb);
      expect(darkweb).not.toBeNull();
      if (darkweb) {
        darkweb.writeToContentFile("dw.txt" as TextFilePath, "hub");
        cp(["dw.txt", "dw-copy.txt"], darkweb);
        expect(darkweb.getContentFile("dw-copy.txt" as TextFilePath)?.content).toBe("hub");
        mv(["dw-copy.txt", "dw-moved.txt"], darkweb);
        expect(darkweb.getContentFile("dw-moved.txt" as TextFilePath)?.content).toBe("hub");
        rm(["-f", "dw-moved.txt"], darkweb);
        expect(darkweb.getContentFile("dw-moved.txt" as TextFilePath)).toBeNull();
      }
    } finally {
      unsubPrompt();
    }
  });

  test("Q14-4b: Terminal rm re-validates live server and Darknet auth/freeze when async PromptEvent confirmation resolves", () => {
    const home = Player.getHomeComputer();
    home.pushProgram(CompletedProgramName.darkscape);
    initDarkwebServer();
    populateDarknet();

    const capturedPrompts: Array<(value: string | boolean) => void> = [];
    const unsubPrompt = PromptEvent.subscribe((event) => {
      capturedPrompts.push(event.resolve);
    });
    const popPrompt = (): ((value: string | boolean) => void) => {
      const fn = capturedPrompts.pop();
      if (!fn) {
        throw new Error("Expected rm to emit a PromptEvent confirmation callback");
      }
      return fn;
    };

    try {
      const dnet = getNonDarkwebDarknetServer();
      const savedRam = dnet.maxRam;
      dnet.hasAdminRights = true;
      dnet.writeToContentFile("f1.txt" as TextFilePath, "one");
      dnet.writeToContentFile("f2.txt" as TextFilePath, "two");

      // 1. Darknet server freezes while confirmation modal is open -> confirming must abort deletion
      capturedPrompts.length = 0;
      Terminal.clear();
      rm(["f1.txt", "f2.txt"], dnet);
      const confirmFrozen = popPrompt();
      freezeServer(dnet);
      confirmFrozen(true);
      expect(dnet.getContentFile("f1.txt" as TextFilePath)?.content).toBe("one");
      expect(dnet.getContentFile("f2.txt" as TextFilePath)?.content).toBe("two");
      expect(getTerminalOutputs().some((o) => o.color === "error" && o.text.includes("frozen or offline"))).toBe(true);

      // 2. Darknet server loses admin rights while confirmation modal is open -> confirming must abort deletion
      dnet.maxRam = savedRam;
      dnet.isStationary = false;
      dnet.hasAdminRights = true;
      capturedPrompts.length = 0;
      Terminal.clear();
      rm(["f1.txt", "f2.txt"], dnet);
      const confirmDeauthed = popPrompt();
      dnet.hasAdminRights = false;
      confirmDeauthed(true);
      expect(dnet.getContentFile("f1.txt" as TextFilePath)?.content).toBe("one");
      expect(dnet.getContentFile("f2.txt" as TextFilePath)?.content).toBe("two");
      expect(getTerminalOutputs().some((o) => o.color === "error" && o.text.includes("requires authentication"))).toBe(
        true,
      );

      // 3. Server deleted/replaced while confirmation modal is open -> confirming must not mutate old or replacement server
      const oldN00dles = GetServer("n00dles");
      if (!oldN00dles) throw new Error("Missing n00dles");
      oldN00dles.writeToContentFile("n1.txt" as TextFilePath, "old1");
      oldN00dles.writeToContentFile("n2.txt" as TextFilePath, "old2");

      capturedPrompts.length = 0;
      Terminal.clear();
      rm(["n1.txt", "n2.txt"], oldN00dles);
      const confirmSwapped = popPrompt();

      DeleteServer("n00dles");
      const replacementN00dles = new Server({
        hostname: "n00dles",
        ip: createUniqueRandomIp(),
        organizationName: "Noodle Bar",
        adminRights: true,
        maxRam: 4,
      });
      replacementN00dles.writeToContentFile("n1.txt" as TextFilePath, "new1");
      AddToAllServers(replacementN00dles);
      connectServers(home, replacementN00dles);

      confirmSwapped(true);
      expect(oldN00dles.getContentFile("n1.txt" as TextFilePath)?.content).toBe("old1");
      expect(oldN00dles.getContentFile("n2.txt" as TextFilePath)?.content).toBe("old2");
      expect(replacementN00dles.getContentFile("n1.txt" as TextFilePath)?.content).toBe("new1");
      expect(getTerminalOutputs().some((o) => o.color === "error" && o.text.includes("no longer active"))).toBe(true);

      // 4. Valid confirmation on live home server deletes selected files cleanly
      home.writeToContentFile("ok1.txt" as TextFilePath, "a");
      home.writeToContentFile("ok2.txt" as TextFilePath, "b");
      capturedPrompts.length = 0;
      Terminal.clear();
      rm(["ok1.txt", "ok2.txt"], home);
      const confirmValid = popPrompt();
      confirmValid(true);
      expect(home.getContentFile("ok1.txt" as TextFilePath)).toBeNull();
      expect(home.getContentFile("ok2.txt" as TextFilePath)).toBeNull();
    } finally {
      unsubPrompt();
    }
  });

  test("Q14-5: Terminal backdoor blocks frozen Darknet servers pre-action and rejects stale/de-authed/frozen targets post-timedAction", async () => {
    const home = Player.getHomeComputer();
    home.pushProgram(CompletedProgramName.darkscape);
    initDarkwebServer();
    populateDarknet();

    Player.exp.hacking = 1e9;
    Player.updateSkillLevels();

    const toPageSpy = jest.spyOn(Router, "toPage").mockImplementation(() => undefined);
    const darknetEventSpy = jest.fn();
    const unsubDarknet = DarknetEvents.subscribe(darknetEventSpy);

    try {
      const dnet = getNonDarkwebDarknetServer();
      const savedRam = dnet.maxRam;
      dnet.hasAdminRights = true;
      dnet.backdoorInstalled = false;
      dnet.requiredHackingSkill = 1;

      // 1. Pre-action frozen authenticated Darknet server must be rejected without creating a TerminalAction
      freezeServer(dnet);
      Terminal.clear();
      const frozenPreAction = backdoor([], dnet);
      expect(frozenPreAction).toBeUndefined();
      expect(dnet.backdoorInstalled).toBe(false);
      expect(getTerminalOutputs().some((o) => o.color === "error" && o.text.includes("frozen or offline"))).toBe(true);

      // 2. Darknet server freezes while timedAction is in flight -> no backdoor mutation, no DarknetEvents emit
      dnet.maxRam = savedRam;
      dnet.isStationary = false;
      dnet.hasAdminRights = true;
      dnet.backdoorInstalled = false;

      jest.useFakeTimers();
      Terminal.clear();
      const freezeDuringAction = backdoor([], dnet);
      expect(freezeDuringAction).toBeDefined();
      freezeServer(dnet);
      darknetEventSpy.mockClear();
      jest.runAllTimers();
      await freezeDuringAction?.finished;
      jest.useRealTimers();

      expect(dnet.backdoorInstalled).toBe(false);
      expect(darknetEventSpy).not.toHaveBeenCalled();
      expect(getTerminalOutputs().some((o) => o.color === "error" && o.text.includes("frozen or offline"))).toBe(true);

      // 3. Darknet server loses admin rights while timedAction is in flight -> no backdoor mutation, no emit
      dnet.maxRam = savedRam;
      dnet.isStationary = false;
      dnet.hasAdminRights = true;
      dnet.backdoorInstalled = false;

      jest.useFakeTimers();
      Terminal.clear();
      darknetEventSpy.mockClear();
      const deauthDuringAction = backdoor([], dnet);
      expect(deauthDuringAction).toBeDefined();
      dnet.hasAdminRights = false;
      jest.runAllTimers();
      await deauthDuringAction?.finished;
      jest.useRealTimers();

      expect(dnet.backdoorInstalled).toBe(false);
      expect(darknetEventSpy).not.toHaveBeenCalled();
      expect(getTerminalOutputs().some((o) => o.color === "error")).toBe(true);

      // 4. Normal server deleted/replaced while timedAction is in flight -> neither old nor replacement is backdoored
      const oldN00dles = GetServer("n00dles");
      if (!(oldN00dles instanceof Server)) throw new Error("Expected n00dles to be a Server");
      oldN00dles.hasAdminRights = true;
      oldN00dles.backdoorInstalled = false;
      oldN00dles.requiredHackingSkill = 1;

      jest.useFakeTimers();
      Terminal.clear();
      const swapDuringAction = backdoor([], oldN00dles);
      expect(swapDuringAction).toBeDefined();

      DeleteServer("n00dles");
      const replacementN00dles = new Server({
        hostname: "n00dles",
        ip: createUniqueRandomIp(),
        organizationName: "Noodle Bar",
        adminRights: true,
        maxRam: 4,
        requiredHackingSkill: 1,
      });
      AddToAllServers(replacementN00dles);
      connectServers(home, replacementN00dles);

      jest.runAllTimers();
      await swapDuringAction?.finished;
      jest.useRealTimers();

      expect(oldN00dles.backdoorInstalled).toBe(false);
      expect(replacementN00dles.backdoorInstalled).toBe(false);
      expect(getTerminalOutputs().some((o) => o.color === "error" && o.text.includes("no longer active"))).toBe(true);

      // 5. WorldDaemon losing root access in-flight must NOT route to Page.BitVerse or set backdoorInstalled
      const wd = GetServer(SpecialServers.WorldDaemon);
      if (wd instanceof Server) {
        wd.hasAdminRights = true;
        wd.backdoorInstalled = false;
        wd.requiredHackingSkill = 1;
        toPageSpy.mockClear();

        jest.useFakeTimers();
        const wdAction = backdoor([], wd);
        expect(wdAction).toBeDefined();
        wd.hasAdminRights = false;
        jest.runAllTimers();
        await wdAction?.finished;
        jest.useRealTimers();

        expect(wd.backdoorInstalled).toBe(false);
        expect(toPageSpy).not.toHaveBeenCalled();
      }

      // 6. Valid authenticated online Darknet server and normal rooted server succeed cleanly
      dnet.maxRam = savedRam;
      dnet.isStationary = false;
      dnet.hasAdminRights = true;
      dnet.backdoorInstalled = false;

      jest.useFakeTimers();
      darknetEventSpy.mockClear();
      Terminal.clear();
      const validDnetAction = backdoor([], dnet);
      expect(validDnetAction).toBeDefined();
      jest.runAllTimers();
      await validDnetAction?.finished;
      jest.useRealTimers();

      expect(dnet.backdoorInstalled).toBe(true);
      expect(darknetEventSpy).toHaveBeenCalledTimes(1);
      expect(getTerminalOutputs().some((o) => o.text.includes(`Backdoor on '${dnet.hostname}' successful!`))).toBe(
        true,
      );

      jest.useFakeTimers();
      Terminal.clear();
      const validNormalAction = backdoor([], replacementN00dles);
      expect(validNormalAction).toBeDefined();
      jest.runAllTimers();
      await validNormalAction?.finished;
      jest.useRealTimers();

      expect(replacementN00dles.backdoorInstalled).toBe(true);
      expect(getTerminalOutputs().some((o) => o.text.includes("Backdoor on 'n00dles' successful!"))).toBe(true);
    } finally {
      unsubDarknet();
    }
  });
});
