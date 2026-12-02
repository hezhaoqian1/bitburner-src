import { CodingContractName } from "@enums";
import { hammingCode } from "../../src/CodingContract/contracts/HammingCode";
import { proper2ColoringOfAGraph } from "../../src/CodingContract/contracts/Proper2ColoringOfAGraph";
import { IndexedDBVersionError, load, save } from "../../src/db";

interface MockIDBRequest {
  result: unknown;
  error: DOMException | Error | null;
  onsuccess: ((this: IDBRequest<unknown>) => void) | null;
  onerror: ((this: IDBRequest<unknown>) => void) | null;
  onblocked: ((this: IDBRequest<unknown>) => void) | null;
  onupgradeneeded: ((this: IDBRequest<unknown>) => void) | null;
}

interface MockTransaction {
  error: Error | null;
  onerror: (() => void) | null;
  onabort: (() => void) | null;
  oncomplete: (() => void) | null;
  objectStore: () => {
    get: () => MockIDBRequest;
    put: () => MockIDBRequest;
  };
}

interface MockDatabase {
  onversionchange: (() => void) | null;
  close?: () => void;
  transaction: () => MockTransaction;
}

describe("Wave Q21-A: HammingCode Safe-Integer/Bit-Length Encoding, Proper2Coloring Edge Dedupe & IndexedDB Handle Lifecycle", () => {
  let originalIndexedDBDescriptor: PropertyDescriptor | undefined;

  beforeEach(() => {
    originalIndexedDBDescriptor = Object.getOwnPropertyDescriptor(window, "indexedDB");
  });

  afterEach(() => {
    jest.restoreAllMocks();
    if (originalIndexedDBDescriptor) {
      Object.defineProperty(window, "indexedDB", originalIndexedDBDescriptor);
    } else {
      Reflect.deleteProperty(window, "indexedDB");
    }
  });

  test("Q21-A1: HammingCode generators stay within Number.MAX_SAFE_INTEGER and encode/decode cleanly across all bit positions", () => {
    const intToBin = hammingCode[CodingContractName.HammingCodesIntegerToEncodedBinary];
    const binToInt = hammingCode[CodingContractName.HammingCodesEncodedBinaryToInteger];

    // 1. Extreme Math.random near 1.0 previously generated 2^57 (> Number.MAX_SAFE_INTEGER)
    const randSpy = jest.spyOn(Math, "random").mockReturnValue(0.999999999);
    const maxGeneratedInt = intToBin.generate();
    expect(Number.isSafeInteger(maxGeneratedInt)).toBe(true);
    expect(maxGeneratedInt).toBeGreaterThanOrEqual(16);
    expect(maxGeneratedInt).toBeLessThanOrEqual(Number.MAX_SAFE_INTEGER);
    const encodedMax = intToBin.getAnswer(maxGeneratedInt);
    expect(binToInt.getAnswer(encodedMax)).toBe(maxGeneratedInt);

    // 2. EncodedBinaryToInteger with _alteredBit = 0 and extreme y previously encoded 2^57 as 64 zeros (decoding to 0)
    randSpy.mockReset();
    randSpy.mockReturnValueOnce(0).mockReturnValueOnce(0.999999999).mockReturnValueOnce(0.999999999);
    const maxEncodedStr = binToInt.generate();
    expect(maxEncodedStr).toMatch(/^[01]+$/);
    const decodedMax = binToInt.getAnswer(maxEncodedStr);
    expect(Number.isSafeInteger(decodedMax)).toBe(true);
    expect(decodedMax).toBeGreaterThanOrEqual(16);
    expect(decodedMax).toBeLessThanOrEqual(Number.MAX_SAFE_INTEGER);

    // Every single-bit flip on the encoded MAX_SAFE_INTEGER block must still decode to the exact same integer
    for (let idx = 0; idx < maxEncodedStr.length; idx++) {
      const flipped =
        maxEncodedStr.slice(0, idx) + (maxEncodedStr[idx] === "0" ? "1" : "0") + maxEncodedStr.slice(idx + 1);
      expect(binToInt.getAnswer(flipped)).toBe(decodedMax);
    }

    randSpy.mockRestore();

    // 3. Sampling 200 unmocked generations must ALWAYS yield safe integers and round-trip cleanly
    for (let i = 0; i < 200; i++) {
      const value = intToBin.generate();
      expect(Number.isSafeInteger(value)).toBe(true);
      expect(value).toBeLessThanOrEqual(Number.MAX_SAFE_INTEGER);
      expect(binToInt.getAnswer(intToBin.getAnswer(value))).toBe(value);

      const encoded = binToInt.generate();
      const decoded = binToInt.getAnswer(encoded);
      expect(Number.isSafeInteger(decoded)).toBe(true);
      expect(decoded).toBeGreaterThanOrEqual(2);
      expect(decoded).toBeLessThanOrEqual(Number.MAX_SAFE_INTEGER);
    }
  });

  test("Q21-A2: Proper2ColoringOfAGraph.generate never inserts duplicate edges when random extra edge collides with a bipartite edge", () => {
    const coloringContract = proper2ColoringOfAGraph[CodingContractName.Proper2ColoringOfAGraph];

    // Deterministic RNG sequence:
    // n = floor(0 * 5) + 3 = 3, m = floor(0 * 5) + 3 = 3 (6 vertices)
    // All 9 bipartite edge rolls return 0.9 > 0.5 -> spawns all 9 edges [0..2] x [3..5]
    // Extra edge picks a = floor(0 * 6) = 0, b = floor(0.5 * 6) = 3 -> [0, 3] (already exists!)
    const rngSequence = [0, 0, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0, 0.5];
    let callIdx = 0;
    const randSpy = jest.spyOn(Math, "random").mockImplementation(() => {
      const val = callIdx < rngSequence.length ? rngSequence[callIdx] : 0.5;
      callIdx++;
      return val;
    });

    const [numVertices, edges] = coloringContract.generate();
    randSpy.mockRestore();

    expect(numVertices).toBe(6);
    const uniqueEdgeKeys = new Set(edges.map(([u, v]) => `${Math.min(u, v)}-${Math.max(u, v)}`));
    expect(uniqueEdgeKeys.size).toBe(edges.length);
    expect(edges.length).toBe(9);

    // 100 unmocked random graphs must also have 0 duplicate edges and 0 self-loops
    for (let i = 0; i < 100; i++) {
      const [, randomEdges] = coloringContract.generate();
      const keys = new Set<string>();
      for (const [u, v] of randomEdges) {
        expect(u).not.toBe(v);
        const key = `${Math.min(u, v)}-${Math.max(u, v)}`;
        expect(keys.has(key)).toBe(false);
        keys.add(key);
      }
    }
  });

  test("Q21-A3: db.ts returns cleanly on missing indexedDB/VersionError, attaches onversionchange, and closes db handles on every load/save path", async () => {
    // 1. Missing window.indexedDB must reject cleanly and return immediately without reading window.indexedDB a second time
    let indexedDbReads = 0;
    Object.defineProperty(window, "indexedDB", {
      configurable: true,
      get: () => {
        indexedDbReads++;
        return undefined;
      },
    });
    await expect(load()).rejects.toThrow("This browser does not support IndexedDB");
    expect(indexedDbReads).toBe(1);

    // 2. VersionError rejects with IndexedDBVersionError cleanly
    Object.defineProperty(window, "indexedDB", {
      configurable: true,
      value: {
        open: () => {
          const req: MockIDBRequest = {
            result: null,
            error: Object.assign(new Error("stored version is higher"), { name: "VersionError" }),
            onsuccess: null,
            onerror: null,
            onblocked: null,
            onupgradeneeded: null,
          };
          queueMicrotask(() => {
            req.onerror?.call(req as unknown as IDBRequest<unknown>);
          });
          return req;
        },
      },
    });
    await expect(load()).rejects.toBeInstanceOf(IndexedDBVersionError);

    // Helper to install a mock IndexedDB returning controllable MockDatabase / MockTransaction
    const installMockDb = (
      mode:
        | "load-ok"
        | "load-invalid"
        | "load-error"
        | "load-abort"
        | "save-ok"
        | "save-error"
        | "save-throw"
        | "no-close",
    ): { closeSpy: jest.Mock<undefined, []>; getOpenedDb: () => MockDatabase | null } => {
      const closeSpy = jest.fn<undefined, []>(() => undefined);
      let openedDb: MockDatabase | null = null;

      Object.defineProperty(window, "indexedDB", {
        configurable: true,
        value: {
          open: () => {
            const getReq: MockIDBRequest = {
              result: mode === "load-invalid" ? { invalid: true } : "valid-save-payload",
              error: null,
              onsuccess: null,
              onerror: null,
              onblocked: null,
              onupgradeneeded: null,
            };
            const tx: MockTransaction = {
              error: new Error("tx failure"),
              onerror: null,
              onabort: null,
              oncomplete: null,
              objectStore: () => ({
                get: () => {
                  queueMicrotask(() => {
                    if (mode === "load-ok" || mode === "load-invalid" || mode === "no-close") {
                      getReq.onsuccess?.call(getReq as unknown as IDBRequest<unknown>);
                      tx.oncomplete?.();
                    } else if (mode === "load-error") {
                      tx.onerror?.();
                    } else if (mode === "load-abort") {
                      tx.onabort?.();
                    }
                  });
                  return getReq;
                },
                put: () => {
                  queueMicrotask(() => {
                    if (mode === "save-ok" || mode === "no-close") {
                      tx.oncomplete?.();
                    } else if (mode === "save-error") {
                      tx.onerror?.();
                    }
                  });
                  return getReq;
                },
              }),
            };
            const mockDb: MockDatabase = {
              onversionchange: null,
              ...(mode === "no-close" ? {} : { close: closeSpy }),
              transaction: () => {
                if (mode === "save-throw") {
                  throw new Error("sync transaction error");
                }
                return tx;
              },
            };
            openedDb = mockDb;

            const openReq: MockIDBRequest = {
              result: mockDb,
              error: null,
              onsuccess: null,
              onerror: null,
              onblocked: null,
              onupgradeneeded: null,
            };
            queueMicrotask(() => {
              openReq.onsuccess?.call(openReq as unknown as IDBRequest<unknown>);
            });
            return openReq;
          },
        },
      });
      return { closeSpy, getOpenedDb: () => openedDb };
    };

    // 3. load() success attaches onversionchange and closes handle exactly once (even when both onsuccess & oncomplete fire)
    const loadOk = installMockDb("load-ok");
    await expect(load()).resolves.toBe("valid-save-payload");
    expect(loadOk.closeSpy).toHaveBeenCalledTimes(1);
    const opened = loadOk.getOpenedDb();
    expect(typeof opened?.onversionchange).toBe("function");
    opened?.onversionchange?.();
    expect(loadOk.closeSpy).toHaveBeenCalledTimes(2);

    // 4. load() invalid data, error, and abort all close handle cleanly
    const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      const loadInvalid = installMockDb("load-invalid");
      await expect(load()).rejects.toThrow("Save data exists, but its type is invalid.");
      expect(loadInvalid.closeSpy).toHaveBeenCalledTimes(1);
    } finally {
      errSpy.mockRestore();
    }

    const loadErr = installMockDb("load-error");
    await expect(load()).rejects.toThrow("tx failure");
    expect(loadErr.closeSpy).toHaveBeenCalledTimes(1);

    const loadAbort = installMockDb("load-abort");
    await expect(load()).rejects.toThrow("tx failure");
    expect(loadAbort.closeSpy).toHaveBeenCalledTimes(1);

    // 5. save() success, transaction error, and synchronous transaction throw all close handle cleanly
    const saveOk = installMockDb("save-ok");
    await expect(save("valid-save-payload")).resolves.toBeUndefined();
    expect(saveOk.closeSpy).toHaveBeenCalledTimes(1);

    const saveErr = installMockDb("save-error");
    await expect(save("valid-save-payload")).rejects.toThrow("tx failure");
    expect(saveErr.closeSpy).toHaveBeenCalledTimes(1);

    const saveThrow = installMockDb("save-throw");
    await expect(save("valid-save-payload")).rejects.toThrow("sync transaction error");
    expect(saveThrow.closeSpy).toHaveBeenCalledTimes(1);

    // 6. Lightweight mock without a close() method remains 100% compatible (db.close?.())
    installMockDb("no-close");
    await expect(load()).resolves.toBe("valid-save-payload");
    await expect(save("valid-save-payload")).resolves.toBeUndefined();
  });
});
