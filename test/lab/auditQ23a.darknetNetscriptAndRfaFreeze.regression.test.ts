import { CompletedProgramName } from "@enums";
import { Player } from "@player";
import {
  clearDarknet,
  hasDarknetAccess,
  initDarkwebServer,
  populateDarknet,
} from "../../src/DarkNet/api/DarknetEngineApi";
import { freezeServer } from "../../src/DarkNet/api/DarknetNetscriptApi";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import type { ScriptFilePath } from "../../src/Paths/ScriptFilePath";
import type { TextFilePath } from "../../src/Paths/TextFilePath";
import {
  RFAErrorResponse,
  RFARequest,
  RFASuccessResponse,
  type FileData,
  type FileLocation,
  type FileServer,
  type RFAResponse,
} from "../../src/RemoteFileAPI/MessageDefinitions";
import { RFARequestHandler } from "../../src/RemoteFileAPI/MessageHandlers";
import { GetAllServers, GetReachableServer, GetServerOrThrow } from "../../src/Server/AllServers";
import { DarknetServer } from "../../src/Server/DarknetServer";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import {
  fixDoImportIssue,
  getWorkerScriptAndNS,
  initGameEnvironment,
  setupBasicTestingEnvironment,
} from "../jest/Utilities";

fixDoImportIssue();

function setupDarknetWorld(): { darkweb: DarknetServer; dnet: DarknetServer } {
  const home = Player.getHomeComputer();
  home.pushProgram(CompletedProgramName.darkscape);
  initDarkwebServer();
  populateDarknet();

  const darkweb = GetServerOrThrow(SpecialServers.DarkWeb);
  if (!(darkweb instanceof DarknetServer)) {
    throw new Error("Expected darkweb to be a DarknetServer");
  }

  for (const s of GetAllServers(true)) {
    if (
      s instanceof DarknetServer &&
      s.hostname !== SpecialServers.DarkWeb &&
      !s.isStationary &&
      s.maxRam > 0 &&
      s.serversOnNetwork.length > 0 &&
      GetReachableServer(s.hostname) === s
    ) {
      return { darkweb, dnet: s };
    }
  }
  throw new Error("Expected at least one reachable non-darkweb online DarknetServer");
}

function invokeRfaSync(method: string, params: FileData | FileLocation | FileServer, id = 1): RFAResponse {
  const handler = RFARequestHandler[method];
  if (!handler) {
    throw new Error(`Unknown RFA method: ${method}`);
  }
  const response = handler(new RFARequest({ id, method, params }));
  if (response instanceof Promise) {
    throw new Error(`Expected synchronous response from RFA method ${method}`);
  }
  return response;
}

function expectRfaError(response: RFAResponse, expectedMessage: string): void {
  expect(response).toBeInstanceOf(RFAErrorResponse);
  if (response instanceof RFAErrorResponse) {
    expect(response.error).toBe(expectedMessage);
  }
}

describe("Wave Q23-A: Darknet Frozen-Server Netscript Guards & RemoteFileAPI Access Parity", () => {
  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    jest.useRealTimers();
    prestigeWorkerScripts();
    workerScripts.clear();
    cancelAllPendingSpawns();
    setupBasicTestingEnvironment();
    clearDarknet();
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    Player.currentServer = SpecialServers.Home;
    clearDarknet();
    prestigeWorkerScripts();
    workerScripts.clear();
    cancelAllPendingSpawns();
    jest.restoreAllMocks();
  });

  test("Q23-1: ns.scp, ns.rm, and ns.mv reject frozen non-darkweb Darknet servers while allowing online authenticated Darknet servers, darkweb, and zero-RAM normal servers", async () => {
    const { darkweb, dnet } = setupDarknetWorld();
    const { ws, ns } = getWorkerScriptAndNS(SpecialServers.Home);
    const home = Player.getHomeComputer();

    // Authenticate and establish a Netscript session with dnet
    dnet.hasAdminRights = true;
    const sessionRes = ns.dnet.connectToSession(dnet.hostname, dnet.password);
    expect(sessionRes.success).toBe(true);

    // Online authenticated Darknet server: scp, mv, scp-back, rm all succeed
    const payloadPath = "payload.js" as ScriptFilePath;
    const renamedPath = "renamed.js" as ScriptFilePath;
    const keepPath = "keep.js" as ScriptFilePath;
    const movedPath = "moved.js" as ScriptFilePath;
    const secretPath = "secret.txt" as TextFilePath;
    const notesPath = "notes.txt" as TextFilePath;

    home.writeToContentFile(payloadPath, "export async function main() {}");
    home.writeToContentFile(notesPath, "hello");

    expect(ns.scp(payloadPath, dnet.hostname, SpecialServers.Home)).toBe(true);
    expect(dnet.scripts.has(payloadPath)).toBe(true);

    ns.mv(dnet.hostname, payloadPath, renamedPath);
    expect(dnet.scripts.has(payloadPath)).toBe(false);
    expect(dnet.scripts.has(renamedPath)).toBe(true);

    expect(ns.scp(renamedPath, SpecialServers.Home, dnet.hostname)).toBe(true);
    expect(home.scripts.has(renamedPath)).toBe(true);

    expect(ns.rm(renamedPath, dnet.hostname)).toBe(true);
    expect(dnet.scripts.has(renamedPath)).toBe(false);

    // Pre-seed files on dnet before freezing
    dnet.writeToContentFile(keepPath, "export async function main() { return 1; }");
    dnet.writeToContentFile(secretPath, "classified");

    // Freeze dnet (maxRam = 0, isStationary = true); admin rights + session remain active
    freezeServer(dnet);
    expect(dnet.maxRam).toBe(0);
    expect(dnet.hasAdminRights).toBe(true);

    // 1. ns.scp to frozen Darknet destination MUST fail without writing
    ws.scriptRef.clearLog();
    expect(ns.scp(notesPath, dnet.hostname, SpecialServers.Home)).toBe(false);
    expect(dnet.textFiles.has(notesPath)).toBe(false);
    expect(
      ws.scriptRef.logs.some((line) =>
        String(line).includes(`scp failed: Darknet server '${dnet.hostname}' is frozen or offline.`),
      ),
    ).toBe(true);

    // 2. ns.scp from frozen Darknet source MUST fail without reading/copying
    ws.scriptRef.clearLog();
    expect(ns.scp(secretPath, SpecialServers.Home, dnet.hostname)).toBe(false);
    expect(home.textFiles.has(secretPath)).toBe(false);
    expect(
      ws.scriptRef.logs.some((line) =>
        String(line).includes(`scp failed: Darknet server '${dnet.hostname}' is frozen or offline.`),
      ),
    ).toBe(true);

    // 3. ns.rm on frozen Darknet server MUST fail without deleting
    ws.scriptRef.clearLog();
    expect(ns.rm(keepPath, dnet.hostname)).toBe(false);
    expect(dnet.scripts.has(keepPath)).toBe(true);
    expect(
      ws.scriptRef.logs.some((line) =>
        String(line).includes(`rm failed: Darknet server '${dnet.hostname}' is frozen or offline.`),
      ),
    ).toBe(true);

    // 4. ns.mv on frozen Darknet server MUST bail out without moving
    ws.scriptRef.clearLog();
    ns.mv(dnet.hostname, keepPath, movedPath);
    expect(dnet.scripts.has(keepPath)).toBe(true);
    expect(dnet.scripts.has(movedPath)).toBe(false);
    expect(
      ws.scriptRef.logs.some((line) =>
        String(line).includes(`mv failed: Darknet server '${dnet.hostname}' is frozen or offline.`),
      ),
    ).toBe(true);

    // 5. ns.wget still rejects frozen Darknet server cleanly before any network call
    ws.scriptRef.clearLog();
    expect(await ns.wget("https://example.invalid/test.txt", "fetched.txt", dnet.hostname)).toBe(false);
    expect(
      ws.scriptRef.logs.some((line) =>
        String(line).includes(`wget failed: Darknet server '${dnet.hostname}' is frozen or offline.`),
      ),
    ).toBe(true);

    // 6. SpecialServers.DarkWeb remains exempt even with maxRam = 0
    darkweb.maxRam = 0;
    expect(ns.scp(notesPath, SpecialServers.DarkWeb, SpecialServers.Home)).toBe(true);
    expect(darkweb.textFiles.has(notesPath)).toBe(true);
    ns.mv(SpecialServers.DarkWeb, notesPath, "darkweb-notes.txt");
    expect(darkweb.textFiles.has("darkweb-notes.txt" as TextFilePath)).toBe(true);
    expect(ns.rm("darkweb-notes.txt", SpecialServers.DarkWeb)).toBe(true);
    expect(darkweb.textFiles.has("darkweb-notes.txt" as TextFilePath)).toBe(false);

    // 7. Non-Darknet zero-RAM server remains fully usable
    const normalServer = GetServerOrThrow("n00dles");
    normalServer.maxRam = 0;
    expect(ns.scp(notesPath, normalServer.hostname, SpecialServers.Home)).toBe(true);
    expect(normalServer.textFiles.has(notesPath)).toBe(true);
    ns.mv(normalServer.hostname, notesPath, "normal-notes.txt");
    expect(normalServer.textFiles.has("normal-notes.txt" as TextFilePath)).toBe(true);
    expect(ns.rm("normal-notes.txt", normalServer.hostname)).toBe(true);
    expect(normalServer.textFiles.has("normal-notes.txt" as TextFilePath)).toBe(false);
  });

  test("Q23-2: RFARequestHandler enforces Darknet access (zero-spoiler), admin rights, and freeze guards across all file and server endpoints", () => {
    const { dnet } = setupDarknetWorld();
    const home = Player.getHomeComputer();

    const scriptPath = "probe.js" as ScriptFilePath;
    const scriptContent = "export async function main(ns) { ns.tprint('hi'); }";
    const textPath = "intel.txt" as TextFilePath;
    const newPath = "injected.txt" as TextFilePath;

    dnet.writeToContentFile(scriptPath, scriptContent);
    dnet.writeToContentFile(textPath, "top-secret");

    const invokeAllEndpoints = (serverId: string): RFAResponse[] => [
      invokeRfaSync("pushFile", { server: serverId, filename: newPath, content: "pwned" }, 1),
      invokeRfaSync("getFile", { server: serverId, filename: textPath }, 2),
      invokeRfaSync("getFileMetadata", { server: serverId, filename: textPath }, 3),
      invokeRfaSync("deleteFile", { server: serverId, filename: textPath }, 4),
      invokeRfaSync("calculateRam", { server: serverId, filename: scriptPath }, 5),
      invokeRfaSync("getFileNames", { server: serverId }, 6),
      invokeRfaSync("getAllFiles", { server: serverId }, 7),
      invokeRfaSync("getAllFileMetadata", { server: serverId }, 8),
    ];

    // Phase A: Pre-Darknet (no darkscape program, no SF15, BN1) -> ZERO spoiler even if hasAdminRights is true
    home.programs = home.programs.filter((p) => p !== CompletedProgramName.darkscape);
    Player.bitNodeN = 1;
    Player.sourceFiles.clear();
    expect(hasDarknetAccess()).toBe(false);
    dnet.hasAdminRights = true;

    for (const res of invokeAllEndpoints(dnet.hostname)) {
      expectRfaError(res, `Invalid hostname: ${dnet.hostname}`);
    }
    // Querying by IP pre-Darknet must NOT leak dnet.hostname
    expectRfaError(invokeRfaSync("getFileNames", { server: dnet.ip }, 9), `Invalid hostname: ${dnet.ip}`);
    expectRfaError(
      invokeRfaSync("getFile", { server: dnet.ip, filename: textPath }, 10),
      `Invalid hostname: ${dnet.ip}`,
    );
    expect(dnet.textFiles.has(newPath)).toBe(false);
    expect(dnet.textFiles.has(textPath)).toBe(true);

    // SpecialServers.DarkWeb and home remain allowed pre-Darknet
    expect(
      invokeRfaSync("pushFile", { server: SpecialServers.DarkWeb, filename: "dw.txt", content: "ok" }, 11),
    ).toBeInstanceOf(RFASuccessResponse);
    expect(invokeRfaSync("getFile", { server: SpecialServers.DarkWeb, filename: "dw.txt" }, 12)).toBeInstanceOf(
      RFASuccessResponse,
    );
    expect(invokeRfaSync("deleteFile", { server: SpecialServers.DarkWeb, filename: "dw.txt" }, 13)).toBeInstanceOf(
      RFASuccessResponse,
    );
    expect(
      invokeRfaSync("pushFile", { server: SpecialServers.Home, filename: "home.txt", content: "ok" }, 14),
    ).toBeInstanceOf(RFASuccessResponse);
    expect(invokeRfaSync("deleteFile", { server: SpecialServers.Home, filename: "home.txt" }, 15)).toBeInstanceOf(
      RFASuccessResponse,
    );

    // Phase B: Darknet unlocked, but unauthenticated (hasAdminRights = false)
    home.pushProgram(CompletedProgramName.darkscape);
    expect(hasDarknetAccess()).toBe(true);
    dnet.hasAdminRights = false;

    for (const res of invokeAllEndpoints(dnet.hostname)) {
      expectRfaError(res, `Darknet server '${dnet.hostname}' requires admin rights. Authenticate with it first.`);
    }
    expect(dnet.textFiles.has(newPath)).toBe(false);
    expect(dnet.textFiles.has(textPath)).toBe(true);

    // Phase C: Darknet unlocked + authenticated + online (maxRam > 0) -> ALL endpoints succeed
    dnet.hasAdminRights = true;
    expect(dnet.maxRam).toBeGreaterThan(0);

    expect(
      invokeRfaSync("pushFile", { server: dnet.hostname, filename: newPath, content: "legit" }, 20),
    ).toBeInstanceOf(RFASuccessResponse);
    const getRes = invokeRfaSync("getFile", { server: dnet.hostname, filename: newPath }, 21);
    expect(getRes).toBeInstanceOf(RFASuccessResponse);
    if (getRes instanceof RFASuccessResponse) {
      expect(getRes.result).toBe("legit");
    }
    expect(invokeRfaSync("getFileMetadata", { server: dnet.hostname, filename: newPath }, 22)).toBeInstanceOf(
      RFASuccessResponse,
    );
    expect(invokeRfaSync("calculateRam", { server: dnet.hostname, filename: scriptPath }, 23)).toBeInstanceOf(
      RFASuccessResponse,
    );
    expect(invokeRfaSync("getFileNames", { server: dnet.hostname }, 24)).toBeInstanceOf(RFASuccessResponse);
    expect(invokeRfaSync("getAllFiles", { server: dnet.hostname }, 25)).toBeInstanceOf(RFASuccessResponse);
    expect(invokeRfaSync("getAllFileMetadata", { server: dnet.hostname }, 26)).toBeInstanceOf(RFASuccessResponse);
    expect(invokeRfaSync("deleteFile", { server: dnet.hostname, filename: newPath }, 27)).toBeInstanceOf(
      RFASuccessResponse,
    );
    expect(dnet.textFiles.has(newPath)).toBe(false);

    // Phase D: Darknet unlocked + authenticated + FROZEN (maxRam = 0) -> ALL endpoints rejected
    freezeServer(dnet);
    expect(dnet.maxRam).toBe(0);
    expect(dnet.hasAdminRights).toBe(true);

    for (const res of invokeAllEndpoints(dnet.hostname)) {
      expectRfaError(res, `Darknet server '${dnet.hostname}' is frozen or offline.`);
    }
    expect(dnet.textFiles.has(newPath)).toBe(false);
    expect(dnet.textFiles.has(textPath)).toBe(true);
    expect(dnet.scripts.has(scriptPath)).toBe(true);
  });
});
