import { Player } from "@player";
import { clearDarknet } from "../../src/DarkNet/controllers/NetworkGenerator";
import { getDarkscapeNavigator } from "../../src/DarkNet/effects/effects";
import { prestigeDarknetState } from "../../src/DarkNet/models/DarknetStateStore";
import { getRamCost, RamCostConstants } from "../../src/Netscript/RamCostGenerator";
import { workerScripts } from "../../src/Netscript/WorkerScripts";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import type { ScriptFilePath } from "../../src/Paths/ScriptFilePath";
import { calculateRamUsage } from "../../src/Script/RamCalculations";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { fixDoImportIssue, getNS, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function invokeRemovedDnetMethod(container: object, methodName: string, ...args: unknown[]): string {
  const lookup = container as Record<string, unknown>;
  const fn = lookup[methodName];
  expect(typeof fn).toBe("function");
  let didThrow = false;
  let thrown: unknown = null;
  try {
    (fn as (...params: unknown[]) => unknown)(...args);
  } catch (error) {
    didThrow = true;
    thrown = error;
  }
  expect(didThrow).toBe(true);
  expect(thrown).not.toBeInstanceOf(TypeError);
  expect(typeof thrown).toBe("string");
  return thrown as string;
}

describe("Wave M2-B — Darknet Removed API Clarity (ns.dnet.getServerAuthDetails)", () => {
  beforeAll(() => {
    initGameEnvironment();
  });

  beforeEach(() => {
    setupBasicTestingEnvironment();
    prestigeWorkerScripts();
    workerScripts.clear();
    Player.sourceFiles.set(15, 1);
    getDarkscapeNavigator();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    prestigeWorkerScripts();
    workerScripts.clear();
    clearDarknet();
    prestigeDarknetState(true);
  });

  test("ns.dnet.getServerAuthDetails throws actionable REMOVED FUNCTION error naming 3.0.1 and ns.dnet.getServerDetails()", () => {
    const ns = getNS(SpecialServers.Home);
    const messageWithHost = invokeRemovedDnetMethod(ns.dnet, "getServerAuthDetails", SpecialServers.DarkWeb);
    expect(messageWithHost).toContain("REMOVED FUNCTION");
    expect(messageWithHost).toContain("Function removed in 3.0.1.");
    expect(messageWithHost).toContain("Please use ns.dnet.getServerDetails() instead.");

    const messageNoArgs = invokeRemovedDnetMethod(ns.dnet, "getServerAuthDetails");
    expect(messageNoArgs).toContain("REMOVED FUNCTION");
    expect(messageNoArgs).toContain("Function removed in 3.0.1.");
    expect(messageNoArgs).toContain("ns.dnet.getServerDetails()");
  });

  test("ns.dnet.getServerAuthDetails is non-enumerable and incurs zero RAM cost (stays at base 1.6GB)", () => {
    const ns = getNS(SpecialServers.Home);
    expect(Object.keys(ns.dnet)).not.toContain("getServerAuthDetails");
    const descriptor = Object.getOwnPropertyDescriptor(ns.dnet, "getServerAuthDetails");
    expect(descriptor).toBeDefined();
    expect(descriptor?.enumerable).toBe(false);

    expect(getRamCost(["dnet", "getServerAuthDetails"], false)).toBe(0);

    const legacyScript = `
      export async function main(ns) {
        return ns.dnet.getServerAuthDetails("darkweb");
      }
    `;
    const ramResult = calculateRamUsage(
      legacyScript,
      "legacy-dnet-auth.js" as ScriptFilePath,
      SpecialServers.Home,
      new Map(),
    );
    expect(ramResult.errorMessage).toBeUndefined();
    expect(ramResult.cost).toBe(RamCostConstants.Base);
    expect(ramResult.cost).toBe(1.6);
  });

  test("live ns.dnet.getServerDetails remains unaffected and callable", () => {
    const ns = getNS(SpecialServers.Home);
    expect(Object.keys(ns.dnet)).toContain("getServerDetails");
    const details = ns.dnet.getServerDetails(SpecialServers.DarkWeb);
    expect(details.isOnline).toBe(true);
    expect(details.isStationary).toBe(true);
    expect(Number.isFinite(details.depth)).toBe(true);
    expect(typeof details.hasSession).toBe("boolean");
  });
});
