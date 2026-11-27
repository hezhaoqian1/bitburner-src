import { NSProxy } from "../../src/Netscript/APIWrapper";
import { getRamCost, RamCostConstants } from "../../src/Netscript/RamCostGenerator";
import { recentScripts } from "../../src/Netscript/RecentScripts";
import { cancelAllPendingSpawns } from "../../src/Netscript/SafeTimeout";
import { WorkerScript } from "../../src/Netscript/WorkerScript";
import { NetscriptFunctions } from "../../src/NetscriptFunctions";
import { compile, config } from "../../src/NetscriptJSEvaluator";
import { NetscriptPorts } from "../../src/NetscriptPort";
import { prestigeWorkerScripts } from "../../src/NetscriptWorker";
import type { ScriptFilePath } from "../../src/Paths/ScriptFilePath";
import type { ScriptModule, ScriptURL } from "../../src/Script/LoadedModule";
import { RunningScript } from "../../src/Script/RunningScript";
import { Script } from "../../src/Script/Script";
import { GetServerOrThrow } from "../../src/Server/AllServers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Settings } from "../../src/Settings/Settings";
import { roundToTwo } from "../../src/utils/helpers/roundToTwo";
import * as DialogBox from "../../src/ui/React/DialogBox";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

function createDeferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
} {
  let resolveFn: (value: T) => void = () => {};
  let rejectFn: (reason: unknown) => void = () => {};
  const promise = new Promise<T>((res, rej) => {
    resolveFn = res;
    rejectFn = rej;
  });
  return { promise, resolve: resolveFn, reject: rejectFn };
}

function writeAndGetScript(filename: string, code: string): Script {
  const home = GetServerOrThrow(SpecialServers.Home);
  const path = filename as ScriptFilePath;
  home.writeToScriptFile(path, code);
  const script = home.scripts.get(path);
  if (!script) {
    throw new Error(`Script ${filename} missing on home`);
  }
  return script;
}

describe("PR #4C Regression Suite (NetscriptJSEvaluator, Script.invalidateModule, RamCalculations, APIWrapper)", () => {
  let savedSettings: typeof Settings | null = null;
  let originalDoImport: (url: ScriptURL) => Promise<ScriptModule>;

  beforeAll(() => {
    savedSettings = structuredClone(Settings);
    originalDoImport = Reflect.get(config, "doImport") as (url: ScriptURL) => Promise<ScriptModule>;
    initGameEnvironment();
  });

  beforeEach(() => {
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
    config.doImport = originalDoImport;
    prestigeWorkerScripts();
    cancelAllPendingSpawns();
    NetscriptPorts.clear();
    setupBasicTestingEnvironment();
    const home = GetServerOrThrow(SpecialServers.Home);
    home.maxRam = 1024;
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
  });

  afterEach(() => {
    config.doImport = originalDoImport;
    prestigeWorkerScripts();
    cancelAllPendingSpawns();
    NetscriptPorts.clear();
    recentScripts.length = 0;
    jest.restoreAllMocks();
    if (savedSettings) {
      Object.assign(Settings, structuredClone(savedSettings));
    }
  });

  describe("1. NetscriptJSEvaluator (moduleCache Eviction, Concurrent Waiters, Revoke-on-Sync-Throw, Diamond vs Cycles)", () => {
    test("failed doImport evicts poisoned moduleCache entry and invalidates script so retry succeeds", async () => {
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        const home = GetServerOrThrow(SpecialServers.Home);
        const uniqueCode = `export async function main() { return "evict-retry-test-unique-1"; }`;
        const script = writeAndGetScript("evict-retry.js", uniqueCode);

        let attempts = 0;
        const doImportMock = jest.fn((url: ScriptURL): Promise<ScriptModule> => {
          attempts++;
          if (attempts === 1) {
            return Promise.reject(new Error("transient-compile-failure"));
          }
          return originalDoImport(url);
        });
        config.doImport = doImportMock;

        // First compile fails -> must evict poisoned cache entry and clear script.mod
        await expect(compile(script, home.scripts)).rejects.toThrow("transient-compile-failure");
        expect(script.mod).toBeNull();
        expect(doImportMock).toHaveBeenCalledTimes(1);
        expect(errSpy).toHaveBeenCalled();

        // Retry with the exact same code: pre-PR #4C returned the permanently poisoned cached rejection!
        const mod = await compile(script, home.scripts);
        expect(doImportMock).toHaveBeenCalledTimes(2);
        expect(script.mod).not.toBeNull();
        expect(typeof mod.main).toBe("function");
      } finally {
        errSpy.mockRestore();
      }
    });

    test("rejected old in-flight compile does NOT clobber a newer successful edit made while old compile was pending", async () => {
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        const home = GetServerOrThrow(SpecialServers.Home);
        const script = writeAndGetScript("race-edit.js", `export async function main() { return "old-version-v1"; }`);

        const oldDeferred = createDeferred<ScriptModule>();
        let callNum = 0;
        config.doImport = (url: ScriptURL): Promise<ScriptModule> => {
          callNum++;
          if (callNum === 1) {
            return oldDeferred.promise;
          }
          return originalDoImport(url);
        };

        // Kick off old compile (remains pending)
        const oldCompilePromise = compile(script, home.scripts);
        expect(script.mod).not.toBeNull();

        // Edit the script while old compile is still pending and compile the new version
        script.content = `export async function main() { return "new-version-v2"; }`;
        expect(script.mod).toBeNull();
        const newMod = await compile(script, home.scripts);
        const liveLoadedMod = script.mod;
        expect(liveLoadedMod).not.toBeNull();
        expect(typeof newMod.main).toBe("function");

        // Now reject the stale in-flight compile -> must NOT clobber script.mod!
        oldDeferred.reject(new Error("stale-compile-error"));
        await expect(oldCompilePromise).rejects.toThrow("stale-compile-error");
        await Promise.resolve();

        expect(script.mod).toBe(liveLoadedMod);
      } finally {
        errSpy.mockRestore();
      }
    });

    test("two concurrent scripts sharing an in-flight failed compilation BOTH get unpoisoned cleanly", async () => {
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        const home = GetServerOrThrow(SpecialServers.Home);
        const sharedCode = `export async function main() { return "shared-concurrent-failure-tag"; }`;
        const scriptA = writeAndGetScript("concurrent-a.js", sharedCode);
        const scriptB = writeAndGetScript("concurrent-b.js", sharedCode);

        const sharedDeferred = createDeferred<ScriptModule>();
        const doImportMock = jest.fn((): Promise<ScriptModule> => sharedDeferred.promise);
        config.doImport = doImportMock;

        // Both scripts compile identical code concurrently -> scriptB hits moduleCache.get(newCode)
        const promiseA = compile(scriptA, home.scripts);
        const promiseB = compile(scriptB, home.scripts);

        expect(doImportMock).toHaveBeenCalledTimes(1);
        expect(scriptA.mod).not.toBeNull();
        expect(scriptB.mod).toBe(scriptA.mod);

        // Fail the shared compile -> attach handlers to both promises in the same microtask turn
        sharedDeferred.reject(new Error("shared-boom"));
        await Promise.all([
          expect(promiseA).rejects.toThrow("shared-boom"),
          expect(promiseB).rejects.toThrow("shared-boom"),
        ]);
        await Promise.resolve();
        await Promise.resolve();

        // Both scripts MUST be invalidated (pre-PR #4C left scriptB.mod pointing to the rejected module!)
        expect(scriptA.mod).toBeNull();
        expect(scriptB.mod).toBeNull();

        // Retry both with working doImport -> both succeed cleanly
        config.doImport = originalDoImport;
        const [modA, modB] = await Promise.all([compile(scriptA, home.scripts), compile(scriptB, home.scripts)]);
        expect(typeof modA.main).toBe("function");
        expect(typeof modB.main).toBe("function");
        expect(scriptA.mod).not.toBeNull();
        expect(scriptB.mod).not.toBeNull();
      } finally {
        errSpy.mockRestore();
      }
    });

    test("synchronous throw in config.doImport still revokes Blob URL via try/finally and invalidates script", () => {
      const home = GetServerOrThrow(SpecialServers.Home);
      const script = writeAndGetScript("sync-throw.js", `export async function main() { return "sync-throw-tag"; }`);

      const createSpy = jest.spyOn(URL, "createObjectURL");
      const revokeSpy = jest.spyOn(URL, "revokeObjectURL");
      config.doImport = (): Promise<ScriptModule> => {
        throw new Error("sync-import-crash");
      };

      expect(() => compile(script, home.scripts)).toThrow(/Cannot generate module sync-throw\.js/);
      expect(createSpy).toHaveBeenCalledTimes(1);
      const createdUrl: unknown = createSpy.mock.results[0]?.value;
      expect(typeof createdUrl).toBe("string");
      expect(revokeSpy).toHaveBeenCalledTimes(1);
      expect(revokeSpy).toHaveBeenCalledWith(createdUrl);
      expect(script.mod).toBeNull();
    });

    test("diamond imports succeed cleanly while direct and 3-node circular imports throw Circular dependencies detected", async () => {
      const home = GetServerOrThrow(SpecialServers.Home);

      // Diamond DAG: diamond-entry -> diamond-left & diamond-right -> diamond-shared
      writeAndGetScript("diamond-shared.js", `export const BASE = 21;`);
      writeAndGetScript("diamond-left.js", `import { BASE } from "./diamond-shared.js"; export const L = BASE;`);
      writeAndGetScript("diamond-right.js", `import { BASE } from "./diamond-shared.js"; export const R = BASE * 2;`);
      const entry = writeAndGetScript(
        "diamond-entry.js",
        `import { L } from "./diamond-left.js"; import { R } from "./diamond-right.js"; export const TOTAL = L + R; export async function main() { return TOTAL; }`,
      );

      const diamondMod = await compile(entry, home.scripts);
      expect(typeof diamondMod.main).toBe("function");
      expect(entry.mod).not.toBeNull();

      // Direct 2-node cycle: cyc-a <-> cyc-b
      const cycA = writeAndGetScript("cyc-a.js", `import { b } from "./cyc-b.js"; export const a = b + 1;`);
      writeAndGetScript("cyc-b.js", `import { a } from "./cyc-a.js"; export const b = a + 1;`);

      let caughtTwoNode: unknown = null;
      try {
        await compile(cycA, home.scripts);
      } catch (err) {
        caughtTwoNode = err;
      }
      expect(caughtTwoNode).toBeInstanceOf(Error);
      const causeTwo = (caughtTwoNode as Error).cause;
      expect(causeTwo).toBeInstanceOf(Error);
      expect((causeTwo as Error).message).toMatch(/Circular dependencies detected/);
      expect(cycA.mod).toBeNull();

      // 3-node cycle: cyc-1 -> cyc-2 -> cyc-3 -> cyc-1
      const cyc1 = writeAndGetScript("cyc-1.js", `import { v2 } from "./cyc-2.js"; export const v1 = v2;`);
      writeAndGetScript("cyc-2.js", `import { v3 } from "./cyc-3.js"; export const v2 = v3;`);
      writeAndGetScript("cyc-3.js", `import { v1 } from "./cyc-1.js"; export const v3 = v1;`);

      let caughtThreeNode: unknown = null;
      try {
        await compile(cyc1, home.scripts);
      } catch (err) {
        caughtThreeNode = err;
      }
      expect(caughtThreeNode).toBeInstanceOf(Error);
      const causeThree = (caughtThreeNode as Error).cause;
      expect(causeThree).toBeInstanceOf(Error);
      expect((causeThree as Error).message).toMatch(/Circular dependencies detected/);
      expect(cyc1.mod).toBeNull();
    });
  });

  describe("2. Script.invalidateModule (Dependency Isolation, Null-Mod Cleanup & Cycle-Safe Termination)", () => {
    test("clears dependencies and cascades dependents even when mod === null without mutating captured RunningScript snapshot", () => {
      const leaf = new Script("leaf.js" as ScriptFilePath, "export const x = 1;", SpecialServers.Home);
      const parent = new Script("parent.js" as ScriptFilePath, "import { x } from './leaf.js';", SpecialServers.Home);
      const fakeUrl = "blob:fake-leaf-url" as ScriptURL;

      leaf.mod = null;
      parent.mod = null;
      leaf.dependencies.set(fakeUrl, leaf);
      parent.dependencies.set(fakeUrl, leaf);
      leaf.dependents.add(parent);

      // Simulate RunningScript holding a reference to script.dependencies before invalidation
      const runningScript = new RunningScript(leaf, 1.6, []);
      runningScript.dependencies = leaf.dependencies;

      leaf.invalidateModule();

      // Script graph is completely cleared even though mod started as null
      expect(leaf.dependencies.size).toBe(0);
      expect(leaf.dependents.size).toBe(0);
      expect(parent.dependencies.size).toBe(0);

      // Existing RunningScript snapshot was NOT mutated in place
      expect(leaf.dependencies).not.toBe(runningScript.dependencies);
      expect(runningScript.dependencies.size).toBe(1);
      expect(runningScript.dependencies.get(fakeUrl)).toBe(leaf);
    });

    test("terminates safely on cyclic dependents graph without stack overflow", () => {
      const a = new Script("cycle-a.js" as ScriptFilePath, "export const a = 1;", SpecialServers.Home);
      const b = new Script("cycle-b.js" as ScriptFilePath, "export const b = 2;", SpecialServers.Home);
      const urlA = "blob:cycle-a" as ScriptURL;
      const urlB = "blob:cycle-b" as ScriptURL;

      a.dependencies.set(urlA, a);
      b.dependencies.set(urlB, b);
      a.dependents.add(b);
      b.dependents.add(a);

      expect(() => a.invalidateModule()).not.toThrow();
      expect(a.dependents.size).toBe(0);
      expect(b.dependents.size).toBe(0);
      expect(a.dependencies.size).toBe(0);
      expect(b.dependencies.size).toBe(0);
      expect(a.mod).toBeNull();
      expect(b.mod).toBeNull();
    });
  });

  describe("3. RamCalculations (Re-Export Forms, Tree-Shaking & Cross-Extension / Dot-Prefix Sibling Isolation)", () => {
    const baseCost = RamCostConstants.Base;
    const getServerCost = getRamCost(["getServer"]);
    const psCost = getRamCost(["ps"]);

    test("export * from './lib.js' propagates RAM cost of re-exported functions", () => {
      const home = GetServerOrThrow(SpecialServers.Home);
      writeAndGetScript("reexp-lib.js", `export function inspect(ns) { return ns.getServer("home"); }`);
      writeAndGetScript("reexp-barrel.js", `export * from "./reexp-lib.js";`);
      const entry = writeAndGetScript(
        "reexp-entry.js",
        `import { inspect } from "./reexp-barrel.js"; export async function main(ns) { inspect(ns); }`,
      );

      expect(entry.getRamUsage(home.scripts)).toBe(roundToTwo(baseCost + getServerCost));
    });

    test("export * as nsLib from './lib.js' accounts for used namespace exports while preserving tree-shaking when unused", () => {
      const home = GetServerOrThrow(SpecialServers.Home);
      writeAndGetScript("nsreexp-lib.js", `export function heavy(ns) { return ns.getServer("home"); }`);
      writeAndGetScript(
        "nsreexp-barrel.js",
        `export * as nsLib from "./nsreexp-lib.js"; export function cheap() { return 42; }`,
      );
      const usedEntry = writeAndGetScript(
        "nsreexp-used.js",
        `import { nsLib } from "./nsreexp-barrel.js"; export async function main(ns) { nsLib.heavy(ns); }`,
      );
      const unusedEntry = writeAndGetScript(
        "nsreexp-unused.js",
        `import { cheap } from "./nsreexp-barrel.js"; export async function main() { return cheap(); }`,
      );

      expect(usedEntry.getRamUsage(home.scripts)).toBe(roundToTwo(baseCost + getServerCost));
      expect(unusedEntry.getRamUsage(home.scripts)).toBe(roundToTwo(baseCost));
    });

    test("export { default as foo } from './lib.js' propagates default export RAM cost", () => {
      const home = GetServerOrThrow(SpecialServers.Home);
      writeAndGetScript("defreexp-lib.js", `export default function (ns) { return ns.getServer("home"); }`);
      writeAndGetScript("defreexp-barrel.js", `export { default as foo } from "./defreexp-lib.js";`);
      const entry = writeAndGetScript(
        "defreexp-entry.js",
        `import { foo } from "./defreexp-barrel.js"; export async function main(ns) { foo(ns); }`,
      );

      expect(entry.getRamUsage(home.scripts)).toBe(roundToTwo(baseCost + getServerCost));
    });

    test("export {} from './sideEffect.js' accounts for top-level side-effect RAM in the re-exported module", () => {
      const home = GetServerOrThrow(SpecialServers.Home);
      writeAndGetScript("side-effect.js", `const runSideEffect = (ns) => ns.getServer("home"); runSideEffect(null);`);
      writeAndGetScript("side-barrel.js", `export {} from "./side-effect.js"; export const marker = 1;`);
      const entry = writeAndGetScript(
        "side-entry.js",
        `import { marker } from "./side-barrel.js"; export async function main() { return marker; }`,
      );

      expect(entry.getRamUsage(home.scripts)).toBe(roundToTwo(baseCost + getServerCost));
    });

    test("import { x } from './lib.js'; export { x }; preserves transitive re-export RAM while tree-shaking unused sibling exports", () => {
      const home = GetServerOrThrow(SpecialServers.Home);
      writeAndGetScript(
        "chain-lib.js",
        `export function x(ns) { return ns.getServer("home"); } export function unusedPs(ns) { return ns.ps("home"); }`,
      );
      writeAndGetScript("chain-mid.js", `import { x } from "./chain-lib.js"; export { x };`);
      const entry = writeAndGetScript(
        "chain-entry.js",
        `import { x } from "./chain-mid.js"; export async function main(ns) { x(ns); }`,
      );

      // Must include getServerCost (x) and NOT include psCost (unusedPs)
      expect(getServerCost).toBeGreaterThan(0);
      expect(psCost).toBeGreaterThan(0);
      expect(entry.getRamUsage(home.scripts)).toBe(roundToTwo(baseCost + getServerCost));
    });

    test("cross-extension (lib.jsx) and dot-prefixed sibling (lib.js.ts) do NOT leak RAM into lib.js or namespace imports of lib.js", () => {
      const home = GetServerOrThrow(SpecialServers.Home);

      const libJs = writeAndGetScript(
        "lib.js",
        `export function safe() { return 1; } export async function main() { return safe(); }`,
      );
      writeAndGetScript("lib.jsx", `export function heavyJsx(ns) { return ns.getServer("home"); }`);
      writeAndGetScript(
        "lib.js.ts",
        `export function heavyDotTs(ns: { getServer: (h: string) => unknown; ps: (h: string) => unknown }) { ns.getServer("home"); ns.ps("home"); }`,
      );
      const nsImporter = writeAndGetScript(
        "lib-caller.js",
        `import * as lib from "./lib.js"; export async function main() { return lib.safe(); }`,
      );

      // Pre-PR #4C: startsWith("lib.js") leaked lib.js.ts into lib.js, and wildcard "lib.js.*" stripped to "lib.js" leaked both lib.jsx and lib.js.ts!
      expect(libJs.getRamUsage(home.scripts)).toBe(roundToTwo(baseCost));
      expect(nsImporter.getRamUsage(home.scripts)).toBe(roundToTwo(baseCost));
    });
  });

  describe("4. APIWrapper (Falsy additionalData & Object.prototype Delegation)", () => {
    function createTestWorker(): WorkerScript {
      const script = writeAndGetScript("api-wrapper-test.js", `export async function main() {}`);
      const rs = new RunningScript(script, 1024, []);
      return new WorkerScript(rs, 1, NetscriptFunctions);
    }

    test("falsy additionalData (0, '', false) is returned directly from memoed and via getOwnPropertyDescriptor", () => {
      const ws = createTestWorker();
      interface SampleApi {
        ping: () => string;
      }
      const proxy = NSProxy<SampleApi>(ws, { ping: () => "pong" }, [], {
        zero: 0,
        empty: "",
        flag: false,
        pid: 0,
      });

      // Access twice to confirm Object.hasOwn(this.memoed, key) returns falsy values directly without falling through
      expect(Reflect.get(proxy, "zero")).toBe(0);
      expect(Reflect.get(proxy, "zero")).toBe(0);
      expect(Reflect.get(proxy, "empty")).toBe("");
      expect(Reflect.get(proxy, "empty")).toBe("");
      expect(Reflect.get(proxy, "flag")).toBe(false);
      expect(Reflect.get(proxy, "flag")).toBe(false);
      expect(Reflect.get(proxy, "pid")).toBe(0);
      expect(proxy.ping()).toBe("pong");

      expect(Object.getOwnPropertyDescriptor(proxy, "zero")?.value).toBe(0);
      expect(Object.getOwnPropertyDescriptor(proxy, "empty")?.value).toBe("");
      expect(Object.getOwnPropertyDescriptor(proxy, "flag")?.value).toBe(false);
      expect(Object.getOwnPropertyDescriptor(proxy, "nonexistent")).toBeUndefined();
    });

    test("Object.prototype delegation (String(ns), toString, valueOf, hasOwnProperty) works on top-level and nested NSProxy", () => {
      const ws = createTestWorker();
      const ns = NetscriptFunctions(ws);

      const asUnknown = (v: object): unknown => v;
      const toStringFn = Reflect.get(ns, "toString") as () => string;
      const valueOfFn = Reflect.get(ns, "valueOf") as () => unknown;
      const hasOwnFn = Reflect.get(ns, "hasOwnProperty") as (prop: PropertyKey) => boolean;

      expect(String(asUnknown(ns))).toBe("[object Object]");
      expect(toStringFn.call(ns)).toBe("[object Object]");
      expect(valueOfFn.call(ns)).toBe(ns);
      expect(Object.prototype.hasOwnProperty.call(ns, "hack")).toBe(true);
      expect(hasOwnFn.call(ns, "hack")).toBe(true);
      expect(hasOwnFn.call(ns, "definitelyNotAnNsMethod")).toBe(false);

      // Nested sub-APIs must also preserve Object.prototype delegation
      const stockToString = Reflect.get(ns.stock, "toString") as () => string;
      const stockValueOf = Reflect.get(ns.stock, "valueOf") as () => unknown;
      const formulasToString = Reflect.get(ns.formulas, "toString") as () => string;
      expect(String(asUnknown(ns.stock))).toBe("[object Object]");
      expect(stockToString.call(ns.stock)).toBe("[object Object]");
      expect(stockValueOf.call(ns.stock)).toBe(ns.stock);
      expect(String(asUnknown(ns.formulas))).toBe("[object Object]");
      expect(formulasToString.call(ns.formulas)).toBe("[object Object]");

      // Proxy immutability remains strictly enforced
      expect(() => Reflect.set(ns, "hack", () => {})).toThrow(TypeError);
    });
  });
});
