import { compile, config } from "../../src/NetscriptJSEvaluator";
import type { ScriptFilePath } from "../../src/Paths/ScriptFilePath";
import type { ScriptModule, ScriptURL } from "../../src/Script/LoadedModule";
import { Script } from "../../src/Script/Script";
import { fixDoImportIssue } from "../jest/Utilities";

fixDoImportIssue();

const DATA_JS_PREFIX = "data:text/javascript,";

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

describe("Wave Q23-C — NetscriptJSEvaluator External HTTP(S) Imports (Q23-5) & Transitive Dependencies (Q23-6)", () => {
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

  test("Q23-5: skips local lookup and preserves https:// and http:// imports/re-exports verbatim while rewriting local imports and rejecting missing/non-http(s) specifiers", async () => {
    const capturedBlobs = new Map<string, string>();
    URL.createObjectURL = (blob: Blob | MediaSource): string => {
      const url = originalCreateObjectURL(blob);
      capturedBlobs.set(url, decodeDataJsUrl(url));
      return url;
    };
    config.doImport = (): Promise<ScriptModule> => Promise.resolve({ main: () => Promise.resolve("stub-ok") });

    const scripts = makeScriptMap("srv-q23-5", {
      "main.js": [
        "// q23-5-external-and-local-imports",
        `import { y } from "./helper.js";`,
        `import { x } from "https://example.com/mod.js";`,
        `import "http://example.com/lib.js";`,
        `export { z } from "https://example.com/reexport.js";`,
        `export * from "http://example.com/star.js";`,
        `import { w } from "./after.js";`,
        `export async function main() { return [x, y, w]; }`,
      ].join("\n"),
      "helper.js": `// q23-5-helper\nexport const y = 10;`,
      "after.js": `// q23-5-after\nexport const w = 20;`,
    });

    const mainScript = getScriptOrThrow(scripts, "main.js");
    const helperScript = getScriptOrThrow(scripts, "helper.js");
    const afterScript = getScriptOrThrow(scripts, "after.js");

    await expect(compile(mainScript, scripts)).resolves.toBeDefined();
    expect(mainScript.mod).not.toBeNull();
    expect(helperScript.mod).not.toBeNull();
    expect(afterScript.mod).not.toBeNull();
    if (!mainScript.mod || !helperScript.mod || !afterScript.mod) {
      throw new Error("Expected compiled LoadedModules");
    }

    const mainBlob = capturedBlobs.get(mainScript.mod.url) ?? "";
    expect(mainBlob).toContain(`import { x } from "https://example.com/mod.js";`);
    expect(mainBlob).toContain(`import "http://example.com/lib.js";`);
    expect(mainBlob).toContain(`export { z } from "https://example.com/reexport.js";`);
    expect(mainBlob).toContain(`export * from "http://example.com/star.js";`);
    expect(mainBlob).toContain(`import { y } from "${helperScript.mod.url}";`);
    expect(mainBlob).toContain(`import { w } from "${afterScript.mod.url}";`);
    expect(mainBlob).not.toContain(`"./helper.js"`);
    expect(mainBlob).not.toContain(`"./after.js"`);

    expect(mainScript.dependencies.get(helperScript.mod.url)).toBe(helperScript);
    expect(mainScript.dependencies.get(afterScript.mod.url)).toBe(afterScript);
    expect(mainScript.dependencies.get(mainScript.mod.url)).toBe(mainScript);
    expect(mainScript.dependencies.size).toStrictEqual(3);

    // Missing local import and non-http(s) URL schemes must still fail cleanly
    for (const [name, specifier] of [
      ["missing-local.js", "./missing.js"],
      ["file-scheme.js", "file:///etc/passwd"],
      ["data-scheme.js", "data:text/javascript,export const v = 1;"],
      ["blob-scheme.js", "blob:https://example.com/abc"],
    ] as const) {
      const badMap = makeScriptMap("srv-q23-5-bad", {
        [name]: `// q23-5-bad-${name}\nimport "${specifier}";\nexport async function main() {}`,
      });
      const badScript = getScriptOrThrow(badMap, name);
      expect(() => compile(badScript, badMap)).toThrow(`Cannot generate module ${name}`);
      expect(badScript.mod).toBeNull();
    }
  });

  test("Q23-6: pre-cached B -> C propagates transitive dependency C to A without mutating B.dependencies", async () => {
    const scripts = makeScriptMap("srv-q23-6-precached", {
      "a.js": [
        "// q23-6-precached-a",
        `import { b } from "./b.js";`,
        `export async function main() { return b + 1; }`,
      ].join("\n"),
      "b.js": ["// q23-6-precached-b", `import { c } from "./c.js";`, `export const b = c * 2;`].join("\n"),
      "c.js": ["// q23-6-precached-c-v1", `export const c = 20;`].join("\n"),
    });

    const scriptA = getScriptOrThrow(scripts, "a.js");
    const scriptB = getScriptOrThrow(scripts, "b.js");
    const scriptC = getScriptOrThrow(scripts, "c.js");

    // Pre-compile B -> C FIRST so A hits the `if (script.mod)` early return in generateLoadedModule
    await compile(scriptB, scripts);
    expect(scriptB.mod).not.toBeNull();
    expect(scriptC.mod).not.toBeNull();
    const bDepsBefore = scriptB.dependencies;
    const bDepsEntriesBefore = [...bDepsBefore.entries()];

    const modA = await compile(scriptA, scripts);
    expect(await runMainAsPromise(modA)).toStrictEqual(41);
    expect(scriptA.mod).not.toBeNull();
    if (!scriptA.mod || !scriptB.mod || !scriptC.mod) {
      throw new Error("Expected compiled modules for A, B, and C");
    }

    // A must inherit transitive dependency C as well as B and itself
    expect(scriptA.dependencies.get(scriptA.mod.url)).toBe(scriptA);
    expect(scriptA.dependencies.get(scriptB.mod.url)).toBe(scriptB);
    expect(scriptA.dependencies.get(scriptC.mod.url)).toBe(scriptC);
    expect(scriptA.dependencies.size).toStrictEqual(3);

    // Pre-compiled B.dependencies reference and entries remain untouched for running scripts
    expect(scriptB.dependencies).toBe(bDepsBefore);
    expect([...scriptB.dependencies.entries()]).toStrictEqual(bDepsEntriesBefore);

    // Editing C cascades invalidation all the way up to B and A, and recompiling A picks up the new value & URL
    const oldCUrl = scriptC.mod.url;
    scriptC.content = `// q23-6-precached-c-v2\nexport const c = 50;`;
    expect(scriptC.mod).toBeNull();
    expect(scriptB.mod).toBeNull();
    expect(scriptA.mod).toBeNull();

    const modA2 = await compile(scriptA, scripts);
    expect(await runMainAsPromise(modA2)).toStrictEqual(101);
    expect(scriptC.mod).not.toBeNull();
    if (scriptC.mod) {
      expect(scriptC.mod.url).not.toStrictEqual(oldCUrl);
      expect(scriptA.dependencies.get(scriptC.mod.url)).toBe(scriptC);
    }
  });

  test("Q23-6: 4-hop chain (including editing A with warm B->C->D), diamond deduplication, and 3-node cycle safety", async () => {
    // 1. 4-hop chain A -> B -> C -> D
    const chain = makeScriptMap("srv-q23-6-chain", {
      "a.js": [
        "// q23-6-chain-a-v1",
        `import { b } from "./b.js";`,
        `export async function main() { return b + 1; }`,
      ].join("\n"),
      "b.js": ["// q23-6-chain-b", `import { c } from "./c.js";`, `export const b = c + 10;`].join("\n"),
      "c.js": ["// q23-6-chain-c", `import { d } from "./d.js";`, `export const c = d + 100;`].join("\n"),
      "d.js": ["// q23-6-chain-d-v1", `export const d = 1000;`].join("\n"),
    });
    const cA = getScriptOrThrow(chain, "a.js");
    const cB = getScriptOrThrow(chain, "b.js");
    const cC = getScriptOrThrow(chain, "c.js");
    const cD = getScriptOrThrow(chain, "d.js");

    expect(await runMainAsPromise(await compile(cA, chain))).toStrictEqual(1111);
    expect(cA.dependencies.size).toStrictEqual(4);

    // Edit ONLY A while B -> C -> D remain cached -> recompiling A must keep ALL transitive deps B, C, D!
    cA.content = [
      "// q23-6-chain-a-v2",
      `import { b } from "./b.js";`,
      `export async function main() { return b + 2; }`,
    ].join("\n");
    expect(cB.mod).not.toBeNull();
    expect(cC.mod).not.toBeNull();
    expect(cD.mod).not.toBeNull();

    expect(await runMainAsPromise(await compile(cA, chain))).toStrictEqual(1112);
    if (!cA.mod || !cB.mod || !cC.mod || !cD.mod) {
      throw new Error("Expected compiled 4-hop chain modules");
    }
    expect(cA.dependencies.get(cA.mod.url)).toBe(cA);
    expect(cA.dependencies.get(cB.mod.url)).toBe(cB);
    expect(cA.dependencies.get(cC.mod.url)).toBe(cC);
    expect(cA.dependencies.get(cD.mod.url)).toBe(cD);
    expect(cA.dependencies.size).toStrictEqual(4);

    // Editing leaf D invalidates C, B, and A and recompiles cleanly
    cD.content = `// q23-6-chain-d-v2\nexport const d = 2000;`;
    expect(cD.mod).toBeNull();
    expect(cC.mod).toBeNull();
    expect(cB.mod).toBeNull();
    expect(cA.mod).toBeNull();
    expect(await runMainAsPromise(await compile(cA, chain))).toStrictEqual(2112);
    expect(cA.dependencies.size).toStrictEqual(4);

    // 2. Diamond A -> B, A -> C, B -> D, C -> D (pre-compile B & C first to hit cached branches)
    const diamond = makeScriptMap("srv-q23-6-diamond", {
      "a.js": [
        "// q23-6-diamond-a",
        `import { b } from "./b.js";`,
        `import { c } from "./c.js";`,
        `export async function main() { return b + c; }`,
      ].join("\n"),
      "b.js": ["// q23-6-diamond-b", `import { d } from "./d.js";`, `export const b = d + 1;`].join("\n"),
      "c.js": ["// q23-6-diamond-c", `import { d } from "./d.js";`, `export const c = d + 2;`].join("\n"),
      "d.js": ["// q23-6-diamond-d-v1", `export const d = 5;`].join("\n"),
    });
    const dA = getScriptOrThrow(diamond, "a.js");
    const dB = getScriptOrThrow(diamond, "b.js");
    const dC = getScriptOrThrow(diamond, "c.js");
    const dD = getScriptOrThrow(diamond, "d.js");

    await compile(dB, diamond);
    await compile(dC, diamond);
    expect(await runMainAsPromise(await compile(dA, diamond))).toStrictEqual(13);
    if (!dA.mod || !dB.mod || !dC.mod || !dD.mod) {
      throw new Error("Expected compiled diamond modules");
    }
    expect(dA.dependencies.size).toStrictEqual(4);
    expect(dA.dependencies.get(dD.mod.url)).toBe(dD);
    expect(dB.dependencies.get(dD.mod.url)).toBe(dD);
    expect(dC.dependencies.get(dD.mod.url)).toBe(dD);

    dD.content = `// q23-6-diamond-d-v2\nexport const d = 10;`;
    expect(dA.mod).toBeNull();
    expect(dB.mod).toBeNull();
    expect(dC.mod).toBeNull();
    expect(await runMainAsPromise(await compile(dA, diamond))).toStrictEqual(23);

    // 3. 3-node cycle A -> B -> C -> A terminates cleanly without infinite recursion or stack overflow
    const cycle = makeScriptMap("srv-q23-6-cycle", {
      "a.js": [
        "// q23-6-cycle-a",
        `import { b } from "./b.js";`,
        `export const a = 1;`,
        `export async function main() { return b; }`,
      ].join("\n"),
      "b.js": ["// q23-6-cycle-b", `import { c } from "./c.js";`, `export const b = c;`].join("\n"),
      "c.js": ["// q23-6-cycle-c", `import { a } from "./a.js";`, `export const c = a;`].join("\n"),
    });
    const cyA = getScriptOrThrow(cycle, "a.js");
    const cyB = getScriptOrThrow(cycle, "b.js");
    const cyC = getScriptOrThrow(cycle, "c.js");

    let cycleErr: unknown;
    try {
      await compile(cyA, cycle);
    } catch (err) {
      cycleErr = err;
    }
    expect(getErrorCauseMessage(cycleErr)).toContain("Circular dependencies detected");
    expect(cyA.mod).toBeNull();
    expect(cyB.mod).toBeNull();
    expect(cyC.mod).toBeNull();
  });
});
