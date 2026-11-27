/**
 * Wave D (Commit #22 `62fe9a7`) Regression Suite:
 * `NetscriptJSEvaluator` Bounded LRU `parseCache` & Cache-Invalidation Invariants.
 *
 * Verifies every critical Wave D invariant against real production modules:
 *   1. Identical-code dedup across 30+ servers (`.js` standalone & `.js` with per-server imports).
 *   2. `.ts`/`.tsx` transform dedup + per-server `sourceURL` & inline `sourceMap` preservation
 *      + `.ts` vs `.tsx` `fileType` cache-key isolation.
 *   3. Editing `script.code` (`script.content = ...`) immediately invalidates & misses `parseCache`.
 *   4. Editing an imported dependency cascades invalidation to dependents while reusing
 *      the dependent's cached parse entry and re-linking the new dependency blob URL.
 *   5. Same-server multi-directory relative imports (`/dirA/main.js` & `/dirB/main.js`
 *      with identical code) resolve independently with zero cross-contamination.
 *   6. Errors (empty code, invalid extension, Acorn syntax error, SWC `.ts` transform error,
 *      empty transform output, missing import) are NEVER cached and always report accurate
 *      current `filename`/`server`; fixing the error succeeds cleanly.
 *   7. Circular dependency detection & `seenStack`/`seenFilenames` unwinding remain exact
 *      when `parseCache` is warm, and subsequent valid compiles succeed cleanly.
 *   8. Bounded LRU (`MAX_PARSE_CACHE_SIZE = 512`): >512 unique scripts compile cleanly,
 *      touching an old entry promotes its LRU recency, true LRU entry evicts and re-parses cleanly.
 */

import * as acorn from "acorn";
import { compile, config } from "../../src/NetscriptJSEvaluator";
import type { ScriptFilePath } from "../../src/Paths/ScriptFilePath";
import type { ScriptModule, ScriptURL } from "../../src/Script/LoadedModule";
import { Script } from "../../src/Script/Script";
import * as ScriptTransformer from "../../src/utils/ScriptTransformer";
import { fixDoImportIssue } from "../jest/Utilities";

fixDoImportIssue();

const DATA_JS_PREFIX = "data:text/javascript,";
const INLINE_SOURCEMAP_PREFIX = "//# sourceMappingURL=data:application/json;charset=utf-8;base64,";

function decodeDataJsUrl(url: string): string {
  if (!url.startsWith(DATA_JS_PREFIX)) {
    throw new Error(`Expected data:text/javascript URL, got: ${url.slice(0, 64)}`);
  }
  return decodeURIComponent(url.slice(DATA_JS_PREFIX.length));
}

function makeScriptMap(server: string, files: Readonly<Record<string, string>>): Map<ScriptFilePath, Script> {
  const map = new Map<ScriptFilePath, Script>();
  for (const [name, code] of Object.entries(files)) {
    const filePath = name as ScriptFilePath;
    map.set(filePath, new Script(filePath, code, server));
  }
  return map;
}

function getScriptOrThrow(scripts: Map<ScriptFilePath, Script>, name: string): Script {
  const sc = scripts.get(name as ScriptFilePath);
  if (!sc) {
    throw new Error(`Script ${name} not found in server script map`);
  }
  return sc;
}

function getErrorCauseMessage(err: unknown): string {
  if (!(err instanceof Error)) {
    return String(err);
  }
  const cause: unknown = Reflect.get(err, "cause");
  if (cause instanceof Error) {
    return cause.message;
  }
  return cause !== undefined ? String(cause) : err.message;
}

function runMainAsPromise(mod: ScriptModule): Promise<unknown> {
  const mainFn: unknown = mod.main;
  if (typeof mainFn !== "function") {
    throw new Error("Compiled module does not export a main() function");
  }
  return Promise.resolve((mainFn as () => unknown)());
}

describe("Wave D — NetscriptJSEvaluator Bounded LRU parseCache & Invalidation Regressions", () => {
  let originalDoImport: (url: ScriptURL) => Promise<ScriptModule>;
  let originalCreateObjectURL: typeof URL.createObjectURL;
  let originalRevokeObjectURL: typeof URL.revokeObjectURL;

  beforeAll(() => {
    originalDoImport = Reflect.get(config, "doImport") as (url: ScriptURL) => Promise<ScriptModule>;
    originalCreateObjectURL = Reflect.get(URL, "createObjectURL");
    originalRevokeObjectURL = Reflect.get(URL, "revokeObjectURL");
  });

  beforeEach(() => {
    config.doImport = originalDoImport;
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  });

  afterEach(() => {
    config.doImport = originalDoImport;
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
    jest.restoreAllMocks();
  });

  test("1a. Identical standalone .js across 35 servers parses & walks AST exactly once and shares LoadedModule", async () => {
    const parseSpy = jest.spyOn(acorn.Parser, "parse");
    const doImportSpy = jest.fn((url: ScriptURL) => originalDoImport(url));
    config.doImport = doImportSpy;

    const sharedCode = [
      "// waveD-test-1a-unique-standalone-js",
      "const FACTOR = 7;",
      "export async function main() { return FACTOR * 6; }",
    ].join("\n");

    const compiledScripts: Script[] = [];
    const results: unknown[] = [];
    for (let i = 0; i < 35; i++) {
      const server = `pserv-${String(i).padStart(2, "0")}`;
      const scripts = makeScriptMap(server, { "batch/hack.js": sharedCode });
      const script = getScriptOrThrow(scripts, "batch/hack.js");
      expect(script.mod).toBeNull();
      const mod = await compile(script, scripts);
      compiledScripts.push(script);
      results.push(await runMainAsPromise(mod));
    }

    expect(parseSpy).toHaveBeenCalledTimes(1);
    expect(doImportSpy).toHaveBeenCalledTimes(1);

    const firstMod = compiledScripts[0].mod;
    expect(firstMod).not.toBeNull();
    for (let i = 0; i < compiledScripts.length; i++) {
      const sc = compiledScripts[i];
      expect(sc.mod).toBe(firstMod);
      if (firstMod) {
        expect(sc.dependencies.get(firstMod.url)).toBe(sc);
      }
      expect(results[i]).toBe(42);
    }
  });

  test("1b. Identical .js with per-server differing imports parses main.js once while creating distinct per-server modules", async () => {
    const parseSpy = jest.spyOn(acorn.Parser, "parse");
    const doImportSpy = jest.fn((url: ScriptURL) => originalDoImport(url));
    config.doImport = doImportSpy;

    const mainCode = [
      "// waveD-test-1b-unique-importer-js",
      `import { SERVER_ID } from "./cfg.js";`,
      `export async function main() { return "host:" + SERVER_ID; }`,
    ].join("\n");

    const serverCount = 30;
    const seenMainUrls = new Set<ScriptURL>();
    for (let i = 0; i < serverCount; i++) {
      const server = `farm-${String(i).padStart(2, "0")}`;
      const scripts = makeScriptMap(server, {
        "main.js": mainCode,
        "cfg.js": `// waveD-test-1b-cfg-${i}\nexport const SERVER_ID = "${server}";`,
      });
      const mainScript = getScriptOrThrow(scripts, "main.js");
      const mod = await compile(mainScript, scripts);
      expect(await runMainAsPromise(mod)).toBe(`host:${server}`);
      expect(mainScript.mod).not.toBeNull();
      if (mainScript.mod) {
        seenMainUrls.add(mainScript.mod.url);
      }
    }

    // 1 parse for main.js (reused across all 30 servers) + 30 parses for 30 unique cfg.js files = 31 (NOT 60!)
    expect(parseSpy).toHaveBeenCalledTimes(1 + serverCount);
    // 30 distinct cfg.js blobs + 30 distinct rewritten main.js blobs = 60 distinct imports
    expect(seenMainUrls.size).toBe(serverCount);
    expect(doImportSpy).toHaveBeenCalledTimes(serverCount * 2);
  });

  test("2. .ts/.tsx transform dedup preserves distinct per-server rewritten blobs, sourceURL, inline sourceMap, and fileType isolation", async () => {
    const transformSpy = jest.spyOn(ScriptTransformer, "transformScript");
    const createdBlobCodeByUrl = new Map<string, string>();
    URL.createObjectURL = (blob: Blob | MediaSource): string => {
      const url = originalCreateObjectURL(blob);
      createdBlobCodeByUrl.set(url, decodeDataJsUrl(url));
      return url;
    };

    const tsMainCode = [
      "// waveD-test-2-unique-ts-main",
      `import { tag } from "./lib.js";`,
      `export const greeting: string = "hello:" + tag;`,
      `export async function main(): Promise<string> { return greeting; }`,
    ].join("\n");

    const scriptsAlpha = makeScriptMap("srv-alpha", {
      "main.ts": tsMainCode,
      "lib.js": `// waveD-test-2-lib-alpha\nexport const tag = "alpha-payload";`,
    });
    const scriptsBeta = makeScriptMap("srv-beta", {
      "main.ts": tsMainCode,
      "lib.js": `// waveD-test-2-lib-beta\nexport const tag = "beta-payload";`,
    });

    const mainAlpha = getScriptOrThrow(scriptsAlpha, "main.ts");
    const libAlpha = getScriptOrThrow(scriptsAlpha, "lib.js");
    const mainBeta = getScriptOrThrow(scriptsBeta, "main.ts");
    const libBeta = getScriptOrThrow(scriptsBeta, "lib.js");

    const modAlpha = await compile(mainAlpha, scriptsAlpha);
    const modBeta = await compile(mainBeta, scriptsBeta);

    // SWC transformScript ran ONCE for main.ts (srv-beta hit parseCache!)
    expect(transformSpy).toHaveBeenCalledTimes(1);

    // Both execute with their respective server's lib.js
    expect(await runMainAsPromise(modAlpha)).toBe("hello:alpha-payload");
    expect(await runMainAsPromise(modBeta)).toBe("hello:beta-payload");

    expect(mainAlpha.mod).not.toBeNull();
    expect(mainBeta.mod).not.toBeNull();
    expect(libAlpha.mod).not.toBeNull();
    expect(libBeta.mod).not.toBeNull();
    if (!mainAlpha.mod || !mainBeta.mod || !libAlpha.mod || !libBeta.mod) {
      throw new Error("Expected compiled LoadedModule instances");
    }

    // Distinct LoadedModules & Blob URLs because rewritten dependency URLs differ
    expect(mainAlpha.mod).not.toBe(mainBeta.mod);
    expect(mainAlpha.mod.url).not.toBe(mainBeta.mod.url);

    const alphaBlob = createdBlobCodeByUrl.get(mainAlpha.mod.url);
    const betaBlob = createdBlobCodeByUrl.get(mainBeta.mod.url);
    expect(alphaBlob).toBeDefined();
    expect(betaBlob).toBeDefined();
    if (!alphaBlob || !betaBlob) {
      throw new Error("Captured blob source missing");
    }

    // Verify exact rewritten dependency URLs
    expect(alphaBlob).toContain(libAlpha.mod.url);
    expect(alphaBlob).not.toContain(libBeta.mod.url);
    expect(betaBlob).toContain(libBeta.mod.url);
    expect(betaBlob).not.toContain(libAlpha.mod.url);

    // Verify per-server //# sourceURL and decoded inline sourceMappingURL
    const assertSourceUrlAndMap = (blobText: string, expectedSourceUrl: string): void => {
      expect(blobText).toContain(`\n//# sourceURL=${expectedSourceUrl}`);
      const smIdx = blobText.indexOf(INLINE_SOURCEMAP_PREFIX);
      expect(smIdx).toBeGreaterThan(-1);
      const b64 = blobText.slice(smIdx + INLINE_SOURCEMAP_PREFIX.length).trim();
      const parsedMap: unknown = JSON.parse(Buffer.from(b64, "base64").toString("utf8"));
      expect(typeof parsedMap).toBe("object");
      expect(parsedMap).not.toBeNull();
      const sources: unknown = Reflect.get(parsedMap as object, "sources");
      const sourceRoot: unknown = Reflect.get(parsedMap as object, "sourceRoot");
      expect(sources).toEqual([expectedSourceUrl]);
      expect(sourceRoot).toBe("/");
    };

    assertSourceUrlAndMap(alphaBlob, "srv-alpha/main.ts");
    assertSourceUrlAndMap(betaBlob, "srv-beta/main.ts");

    // Verify `${fileType}\0${script.code}` key separation: identical code compiled as .tsx MUST NOT hit .ts entry
    const scriptsGamma = makeScriptMap("srv-gamma", {
      "main.tsx": tsMainCode,
      "lib.js": `// waveD-test-2-lib-gamma\nexport const tag = "gamma-payload";`,
    });
    const mainGamma = getScriptOrThrow(scriptsGamma, "main.tsx");
    const modGamma = await compile(mainGamma, scriptsGamma);
    expect(transformSpy).toHaveBeenCalledTimes(2);
    expect(await runMainAsPromise(modGamma)).toBe("hello:gamma-payload");
  });

  test("3. Editing script.content immediately invalidates script.mod and misses parseCache without serving stale code", async () => {
    const transformSpy = jest.spyOn(ScriptTransformer, "transformScript");
    const codeV1 = `// waveD-test-3-edit-v1\nexport async function main(): Promise<string> { return "ver-1"; }`;
    const codeV2 = `// waveD-test-3-edit-v2\nexport async function main(): Promise<string> { return "ver-2"; }`;

    const scripts = makeScriptMap("srv-edit", { "app.ts": codeV1 });
    const app = getScriptOrThrow(scripts, "app.ts");

    const mod1 = await compile(app, scripts);
    expect(transformSpy).toHaveBeenCalledTimes(1);
    expect(await runMainAsPromise(mod1)).toBe("ver-1");
    const firstMod = app.mod;
    expect(firstMod).not.toBeNull();

    // Mutate content -> immediately clears script.mod and misses parseCache on recompile
    app.content = codeV2;
    expect(app.mod).toBeNull();

    const mod2 = await compile(app, scripts);
    expect(transformSpy).toHaveBeenCalledTimes(2);
    expect(app.mod).not.toBe(firstMod);
    expect(await runMainAsPromise(mod2)).toBe("ver-2");

    // Reverting content back to v1 invalidates v2 and cleanly hits cached v1 parse without re-transforming
    app.content = codeV1;
    expect(app.mod).toBeNull();
    const mod3 = await compile(app, scripts);
    expect(transformSpy).toHaveBeenCalledTimes(2);
    expect(await runMainAsPromise(mod3)).toBe("ver-1");
  });

  test("4. Editing imported ./lib.js cascades invalidation to main.ts while reusing main.ts parseCache entry", async () => {
    const transformSpy = jest.spyOn(ScriptTransformer, "transformScript");
    const parseSpy = jest.spyOn(acorn.Parser, "parse");

    const scripts = makeScriptMap("srv-cascade", {
      "main.ts": [
        "// waveD-test-4-cascade-main",
        `import { val } from "./lib.js";`,
        `export async function main(): Promise<number> { return val * 10; }`,
      ].join("\n"),
      "lib.js": `// waveD-test-4-lib-v1\nexport const val = 11;`,
    });

    const mainScript = getScriptOrThrow(scripts, "main.ts");
    const libScript = getScriptOrThrow(scripts, "lib.js");

    const mod1 = await compile(mainScript, scripts);
    expect(await runMainAsPromise(mod1)).toBe(110);
    expect(transformSpy).toHaveBeenCalledTimes(1);
    expect(parseSpy).toHaveBeenCalledTimes(2);
    const prevMainMod = mainScript.mod;
    const prevLibMod = libScript.mod;
    expect(prevMainMod).not.toBeNull();
    expect(prevLibMod).not.toBeNull();
    expect(libScript.dependents.has(mainScript)).toBe(true);

    // Edit ONLY lib.js — must cascade invalidation to main.ts
    libScript.content = `// waveD-test-4-lib-v2\nexport const val = 23;`;
    expect(libScript.mod).toBeNull();
    expect(mainScript.mod).toBeNull();

    // Recompile main.ts: main.ts MUST NOT re-run SWC or Acorn (parseCache hit!), ONLY edited lib.js parses
    const mod2 = await compile(mainScript, scripts);
    expect(transformSpy).toHaveBeenCalledTimes(1);
    expect(parseSpy).toHaveBeenCalledTimes(3);
    expect(mainScript.mod).not.toBe(prevMainMod);
    expect(libScript.mod).not.toBe(prevLibMod);
    if (libScript.mod) {
      expect(mainScript.dependencies.get(libScript.mod.url)).toBe(libScript);
    }
    expect(await runMainAsPromise(mod2)).toBe(230);
  });

  test("5. Same-server multi-directory relative imports (/dirA/main.js & /dirB/main.js) resolve independently", async () => {
    const parseSpy = jest.spyOn(acorn.Parser, "parse");

    const identicalEntryCode = [
      "// waveD-test-5-multidir-identical-main",
      `import { v } from "./helper.js";`,
      `export { v as reExportedV } from "./helper.js";`,
      `export async function main() { return v; }`,
    ].join("\n");

    const scripts = makeScriptMap("srv-multidir", {
      "dirA/main.js": identicalEntryCode,
      "dirA/helper.js": `// waveD-test-5-helper-A\nexport const v = "dirA-value";`,
      "dirB/main.js": identicalEntryCode,
      "dirB/helper.js": `// waveD-test-5-helper-B\nexport const v = "dirB-value";`,
    });

    const mainA = getScriptOrThrow(scripts, "dirA/main.js");
    const helperA = getScriptOrThrow(scripts, "dirA/helper.js");
    const mainB = getScriptOrThrow(scripts, "dirB/main.js");

    const modA = await compile(mainA, scripts);
    const modB = await compile(mainB, scripts);

    // Identical main.js parsed ONCE + 2 distinct helpers = 3 parses total
    expect(parseSpy).toHaveBeenCalledTimes(3);
    expect(mainA.mod).not.toBe(mainB.mod);
    expect(await runMainAsPromise(modA)).toBe("dirA-value");
    expect(await runMainAsPromise(modB)).toBe("dirB-value");
    expect(Reflect.get(modA, "reExportedV")).toBe("dirA-value");
    expect(Reflect.get(modB, "reExportedV")).toBe("dirB-value");

    // Mutating dirA/helper.js invalidates ONLY dirA/main.js — dirB/main.js remains untouched
    const stableModB = mainB.mod;
    helperA.content = `// waveD-test-5-helper-A-v2\nexport const v = "dirA-updated";`;
    expect(mainA.mod).toBeNull();
    expect(mainB.mod).toBe(stableModB);

    const modA2 = await compile(mainA, scripts);
    expect(await runMainAsPromise(modA2)).toBe("dirA-updated");
    expect(await runMainAsPromise(modB)).toBe("dirB-value");
  });

  describe("6. Errors are NEVER cached and report exact current filename/server", () => {
    test("empty code and unsupported extensions throw with per-server details and recover when fixed", async () => {
      const mapA = makeScriptMap("srv-empty-A", { "emptyA.js": "" });
      const mapB = makeScriptMap("srv-empty-B", { "emptyB.js": "" });
      const emptyA = getScriptOrThrow(mapA, "emptyA.js");
      const emptyB = getScriptOrThrow(mapB, "emptyB.js");

      let errA: unknown;
      try {
        await compile(emptyA, mapA);
      } catch (e) {
        errA = e;
      }
      expect(errA).toBeInstanceOf(Error);
      expect(getErrorCauseMessage(errA)).toContain("emptyA.js");
      expect(getErrorCauseMessage(errA)).toContain("srv-empty-A");
      expect(emptyA.mod).toBeNull();

      let errB: unknown;
      try {
        await compile(emptyB, mapB);
      } catch (e) {
        errB = e;
      }
      expect(errB).toBeInstanceOf(Error);
      expect(getErrorCauseMessage(errB)).toContain("emptyB.js");
      expect(getErrorCauseMessage(errB)).toContain("srv-empty-B");

      // Fix emptyA -> compiles cleanly
      emptyA.content = `// waveD-test-6-fixed-empty\nexport async function main() { return "fixed-empty"; }`;
      const fixedMod = await compile(emptyA, mapA);
      expect(await runMainAsPromise(fixedMod)).toBe("fixed-empty");

      // Unsupported extensions (.txt and .script)
      const badTxt = new Script("notes.txt" as ScriptFilePath, "export async function main() {}", "srv-ext-1");
      const badNs1 = new Script("legacy.script" as ScriptFilePath, "tprint('hi');", "srv-ext-2");

      let txtErr: unknown;
      try {
        await compile(badTxt, new Map([[badTxt.filename, badTxt]]));
      } catch (e) {
        txtErr = e;
      }
      expect(getErrorCauseMessage(txtErr)).toContain("Invalid file type");
      expect(getErrorCauseMessage(txtErr)).toContain("notes.txt");
      expect(getErrorCauseMessage(txtErr)).toContain("srv-ext-1");

      let ns1Err: unknown;
      try {
        await compile(badNs1, new Map([[badNs1.filename, badNs1]]));
      } catch (e) {
        ns1Err = e;
      }
      expect(getErrorCauseMessage(ns1Err)).toContain("Invalid file type");
      expect(getErrorCauseMessage(ns1Err)).toContain("legacy.script");
      expect(getErrorCauseMessage(ns1Err)).toContain("srv-ext-2");
    });

    test("Acorn syntax errors and SWC .ts transform errors are never cached and recover on fix", async () => {
      const parseSpy = jest.spyOn(acorn.Parser, "parse");
      const transformSpy = jest.spyOn(ScriptTransformer, "transformScript");

      // Acorn syntax error on two different servers with identical broken JS
      const brokenJs = `// waveD-test-6-broken-js\nexport async function main( { return 1; }`;
      const mapSynA = makeScriptMap("srv-syn-A", { "badA.js": brokenJs });
      const mapSynB = makeScriptMap("srv-syn-B", { "badB.js": brokenJs });
      const badA = getScriptOrThrow(mapSynA, "badA.js");
      const badB = getScriptOrThrow(mapSynB, "badB.js");

      expect(() => compile(badA, mapSynA)).toThrow("Cannot generate module badA.js");
      expect(() => compile(badB, mapSynB)).toThrow("Cannot generate module badB.js");
      expect(parseSpy).toHaveBeenCalledTimes(2);
      expect(badA.mod).toBeNull();
      expect(badB.mod).toBeNull();

      // Fix badA -> succeeds
      badA.content = `// waveD-test-6-fixed-js\nexport async function main() { return "syntax-fixed"; }`;
      expect(await runMainAsPromise(await compile(badA, mapSynA))).toBe("syntax-fixed");

      // SWC .ts transform error on two different servers with identical broken TS
      const brokenTs = `// waveD-test-6-broken-ts\nexport const broken: = ;`;
      const mapTsA = makeScriptMap("srv-ts-A", { "badTsA.ts": brokenTs });
      const mapTsB = makeScriptMap("srv-ts-B", { "badTsB.ts": brokenTs });
      const badTsA = getScriptOrThrow(mapTsA, "badTsA.ts");
      const badTsB = getScriptOrThrow(mapTsB, "badTsB.ts");

      expect(() => compile(badTsA, mapTsA)).toThrow("Cannot generate module badTsA.ts");
      expect(() => compile(badTsB, mapTsB)).toThrow("Cannot generate module badTsB.ts");
      expect(transformSpy).toHaveBeenCalledTimes(2);
      expect(badTsA.mod).toBeNull();
      expect(badTsB.mod).toBeNull();

      // Fix badTsA -> succeeds
      badTsA.content = `// waveD-test-6-fixed-ts\nexport async function main(): Promise<string> { return "ts-fixed"; }`;
      expect(await runMainAsPromise(await compile(badTsA, mapTsA))).toBe("ts-fixed");

      // Empty scriptCode returned by transformScript throws with current filename/server and is not cached
      transformSpy.mockReturnValueOnce({ scriptCode: "", sourceMap: undefined });
      const emptyTransCode = `// waveD-test-6-empty-transform\nexport type OnlyType = number;`;
      const mapEmptyT1 = makeScriptMap("srv-et-1", { "types1.ts": emptyTransCode });
      const mapEmptyT2 = makeScriptMap("srv-et-2", { "types2.ts": emptyTransCode });
      let etErr1: unknown;
      try {
        await compile(getScriptOrThrow(mapEmptyT1, "types1.ts"), mapEmptyT1);
      } catch (e) {
        etErr1 = e;
      }
      expect(getErrorCauseMessage(etErr1)).toContain("Cannot transform script");
      expect(getErrorCauseMessage(etErr1)).toContain("types1.ts");
      expect(getErrorCauseMessage(etErr1)).toContain("srv-et-1");

      transformSpy.mockReturnValueOnce({ scriptCode: "", sourceMap: undefined });
      let etErr2: unknown;
      try {
        await compile(getScriptOrThrow(mapEmptyT2, "types2.ts"), mapEmptyT2);
      } catch (e) {
        etErr2 = e;
      }
      expect(getErrorCauseMessage(etErr2)).toContain("types2.ts");
      expect(getErrorCauseMessage(etErr2)).toContain("srv-et-2");
    });

    test("missing import error throws per-server and succeeds cleanly once missing dependency is added", async () => {
      const parseSpy = jest.spyOn(acorn.Parser, "parse");
      const importerCode = [
        "// waveD-test-6-missing-dep-importer",
        `import { secret } from "./missing.js";`,
        `export async function main() { return secret; }`,
      ].join("\n");

      const mapA = makeScriptMap("srv-miss-A", { "entryA.js": importerCode });
      const mapB = makeScriptMap("srv-miss-B", { "entryB.js": importerCode });
      const entryA = getScriptOrThrow(mapA, "entryA.js");
      const entryB = getScriptOrThrow(mapB, "entryB.js");

      let errA: unknown;
      try {
        await compile(entryA, mapA);
      } catch (e) {
        errA = e;
      }
      expect(getErrorCauseMessage(errA)).toContain('Module not found: "./missing.js"');
      expect(getErrorCauseMessage(errA)).toContain('Base module: "entryA.js"');
      expect(entryA.mod).toBeNull();

      // Identical code on srv-miss-B still throws with srv-miss-B's base module name
      let errB: unknown;
      try {
        await compile(entryB, mapB);
      } catch (e) {
        errB = e;
      }
      expect(getErrorCauseMessage(errB)).toContain('Base module: "entryB.js"');
      expect(entryB.mod).toBeNull();

      // Add missing.js on srv-miss-A -> compiles cleanly while reusing entryA's cached parse
      const missingPath = "missing.js" as ScriptFilePath;
      mapA.set(
        missingPath,
        new Script(missingPath, `// waveD-test-6-added\nexport const secret = "found-it";`, "srv-miss-A"),
      );
      const modA = await compile(entryA, mapA);
      expect(await runMainAsPromise(modA)).toBe("found-it");
      // 1 parse for importerCode + 1 parse for newly added missing.js = 2 total
      expect(parseSpy).toHaveBeenCalledTimes(2);
    });
  });

  test("7. Circular dependency detection & seenStack/seenFilenames unwinding work identically with warm parseCache", async () => {
    const parseSpy = jest.spyOn(acorn.Parser, "parse");

    const scripts = makeScriptMap("srv-cycle", {
      "cycle/a.js": [
        "// waveD-test-7-cycle-a",
        `import { b } from "./b.js";`,
        `export const a = 1;`,
        `export async function main() { return a + b; }`,
      ].join("\n"),
      "cycle/b.js": ["// waveD-test-7-cycle-b", `import { a } from "./a.js";`, `export const b = a + 40;`].join("\n"),
      "cycle/self.js": [
        "// waveD-test-7-self-cycle",
        `import { s as selfVal } from "./self.js";`,
        `export const s = 1;`,
        `export async function main() { return selfVal; }`,
      ].join("\n"),
    });

    const scriptA = getScriptOrThrow(scripts, "cycle/a.js");
    const scriptB = getScriptOrThrow(scripts, "cycle/b.js");
    const scriptSelf = getScriptOrThrow(scripts, "cycle/self.js");

    // 1st attempt (cold parseCache): detects cycle
    let firstCycleErr: unknown;
    try {
      await compile(scriptA, scripts);
    } catch (e) {
      firstCycleErr = e;
    }
    expect(getErrorCauseMessage(firstCycleErr)).toContain("Circular dependencies detected");
    expect(scriptA.mod).toBeNull();
    expect(scriptB.mod).toBeNull();
    expect(parseSpy).toHaveBeenCalledTimes(2);

    // 2nd attempt (warm parseCache): zero re-parses yet STILL detects cycle cleanly
    let secondCycleErr: unknown;
    try {
      await compile(scriptA, scripts);
    } catch (e) {
      secondCycleErr = e;
    }
    expect(getErrorCauseMessage(secondCycleErr)).toContain("Circular dependencies detected");
    expect(scriptA.mod).toBeNull();
    expect(scriptB.mod).toBeNull();
    expect(parseSpy).toHaveBeenCalledTimes(2);

    // Direct self-import cycle (cold + warm parseCache)
    let selfErr1: unknown;
    try {
      await compile(scriptSelf, scripts);
    } catch (e) {
      selfErr1 = e;
    }
    expect(getErrorCauseMessage(selfErr1)).toContain("Circular dependencies detected");
    expect(parseSpy).toHaveBeenCalledTimes(3);

    let selfErr2: unknown;
    try {
      await compile(scriptSelf, scripts);
    } catch (e) {
      selfErr2 = e;
    }
    expect(getErrorCauseMessage(selfErr2)).toContain("Circular dependencies detected");
    expect(parseSpy).toHaveBeenCalledTimes(3);

    // Break the cycle in b.js -> seenStack/seenFilenames unwound cleanly so compile succeeds immediately
    scriptB.content = `// waveD-test-7-cycle-b-fixed\nexport const b = 41;`;
    const fixedMod = await compile(scriptA, scripts);
    expect(await runMainAsPromise(fixedMod)).toBe(42);
  });

  test("8. Bounded LRU parseCache (MAX_PARSE_CACHE_SIZE = 512): promotes recency on hit and evicts true LRU entry cleanly", async () => {
    const transformSpy = jest.spyOn(ScriptTransformer, "transformScript");
    // Stub doImport to avoid leaking 520+ live ES module instances into V8 while exercising
    // 100% real compile() -> generateLoadedModule() -> getParsedScript() -> SWC + Acorn + LRU.
    config.doImport = (): Promise<ScriptModule> => Promise.resolve({ main: () => Promise.resolve(undefined) });

    const CACHE_CAPACITY = 512;
    const codeFor = (idx: number): string =>
      `export const id_${idx}: number = ${idx}; export async function main(): Promise<void> {}`;

    const compileFreshTs = async (server: string, idx: number): Promise<void> => {
      const filePath = `lru-${idx}.ts` as ScriptFilePath;
      const sc = new Script(filePath, codeFor(idx), server);
      await compile(sc, new Map([[filePath, sc]]));
      expect(sc.mod).not.toBeNull();
    };

    // Step 1: Fill all 512 slots deterministically with lru-0 (oldest) .. lru-511 (newest).
    for (let i = 0; i < CACHE_CAPACITY; i++) {
      await compileFreshTs("srv-lru-fill", i);
    }
    expect(transformSpy).toHaveBeenCalledTimes(CACHE_CAPACITY);

    // Step 2: Touch lru-0 via a fresh Script object (script.mod === null) -> MUST hit parseCache
    // and promote lru-0 to MRU, making lru-1 the true LRU (oldest) entry.
    await compileFreshTs("srv-lru-touch", 0);
    expect(transformSpy).toHaveBeenCalledTimes(CACHE_CAPACITY);

    // Step 3: Insert 513th unique script (lru-512) -> evicts the true LRU entry (lru-1), NOT lru-0!
    await compileFreshTs("srv-lru-overflow", CACHE_CAPACITY);
    expect(transformSpy).toHaveBeenCalledTimes(CACHE_CAPACITY + 1);

    // Step 4a: Re-access lru-0 on a fresh Script -> MUST still be a parseCache HIT (zero new transforms!)
    await compileFreshTs("srv-lru-verify-hot", 0);
    expect(transformSpy).toHaveBeenCalledTimes(CACHE_CAPACITY + 1);

    // Step 4b: Re-access lru-1 on a fresh Script -> MUST be a parseCache MISS (evicted & cleanly re-transformed!)
    await compileFreshTs("srv-lru-verify-evicted", 1);
    expect(transformSpy).toHaveBeenCalledTimes(CACHE_CAPACITY + 2);

    // Step 5: Compile additional unique scripts beyond 520 total -> all succeed cleanly under capacity cap
    for (let i = CACHE_CAPACITY + 1; i <= 520; i++) {
      await compileFreshTs("srv-lru-tail", i);
    }
    expect(transformSpy).toHaveBeenCalledTimes(CACHE_CAPACITY + 2 + (520 - CACHE_CAPACITY));
  });
});
