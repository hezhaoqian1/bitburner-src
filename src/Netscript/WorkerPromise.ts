import { ScriptDeath } from "./ScriptDeath";
import type { WorkerScript } from "./WorkerScript";

/**
 * Allocates the cancellable wrapper in its own frame so `initialWorker` is never captured
 * in the lexical closure context of `source.then(...)` callbacks; clearing `workerRef`,
 * `onKillRef`, `resolveRef`, and `rejectRef` on kill/settle makes a dead worker immediately
 * GC-eligible even if `source` stays pending indefinitely.
 */
function wrapPendingWorkerPromise<T>(initialWorker: WorkerScript, source: Promise<T>): Promise<T> {
  let settled = false;
  let workerRef: WorkerScript | undefined = initialWorker;
  let onKillRef: (() => void) | null = null;
  let resolveRef: ((value: T) => void) | null = null;
  let rejectRef: ((reason: unknown) => void) | null = null;

  const cleanup = (): void => {
    if (workerRef && onKillRef) {
      workerRef.activeTimers?.delete(onKillRef);
    }
    workerRef = undefined;
    onKillRef = null;
    resolveRef = null;
    rejectRef = null;
  };

  const promise = new Promise<T>((resolve, reject) => {
    resolveRef = resolve;
    rejectRef = reject;
  });

  const cancelOnKill = (): void => {
    if (settled) return;
    settled = true;
    const deadWorker = workerRef;
    const rejectFn = rejectRef;
    cleanup();
    if (deadWorker && rejectFn) {
      rejectFn(new ScriptDeath(deadWorker));
    }
  };

  onKillRef = cancelOnKill;
  if (!initialWorker.activeTimers) {
    initialWorker.activeTimers = new Set();
  }
  initialWorker.activeTimers.add(cancelOnKill);

  source.then(
    (value) => {
      if (settled) return;
      settled = true;
      const resolveFn = resolveRef;
      cleanup();
      resolveFn?.(value);
    },
    (err: unknown) => {
      if (settled) return;
      settled = true;
      const rejectFn = rejectRef;
      cleanup();
      rejectFn?.(err);
    },
  );

  return promise;
}

/**
 * Wraps a shared/global Promise so that force-killing `ws` immediately rejects
 * the returned promise with `ScriptDeath(ws)` and removes the cancel hook on settle,
 * matching `NetscriptPort.nextWrite` and `ns.prompt` force-kill semantics (PR #5C).
 */
export function cancellableWorkerPromise<T>(ws: WorkerScript | undefined, source: Promise<T>): Promise<T> {
  if (!ws) {
    return source;
  }
  if (ws.stopFlag || ws.exiting) {
    return Promise.reject(new ScriptDeath(ws));
  }
  return wrapPendingWorkerPromise(ws, source);
}

class LazyCancellableWorkerPromise<T> extends Promise<T> {
  static get [Symbol.species](): PromiseConstructor {
    return Promise;
  }

  #ws: WorkerScript | undefined;
  #source: Promise<T> | undefined;
  #bound: Promise<T> | undefined;

  constructor(ws: WorkerScript | undefined, source: Promise<T>) {
    super(() => undefined);
    this.#ws = ws;
    this.#source = source;
  }

  #bind(): Promise<T> {
    if (this.#bound === undefined) {
      const ws = this.#ws;
      const source = this.#source;
      this.#ws = undefined;
      this.#source = undefined;
      if (source === undefined) {
        throw new Error("LazyCancellableWorkerPromise missing source");
      }
      this.#bound = cancellableWorkerPromise(ws, source);
    }
    return this.#bound;
  }

  override then<TResult1 = T, TResult2 = never>(
    onfulfilled?: ((value: T) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return this.#bind().then(onfulfilled, onrejected);
  }

  override catch<TResult = never>(
    onrejected?: ((reason: unknown) => TResult | PromiseLike<TResult>) | null,
  ): Promise<T | TResult> {
    return this.#bind().catch(onrejected);
  }

  override finally(onfinally?: (() => void) | null): Promise<T> {
    return this.#bind().finally(onfinally);
  }
}

/**
 * Returns a `Promise<T>` that does not register on `ws.activeTimers` or reject on script death
 * until a consumer actually subscribes via `await`/`.then`/`.catch`/`.finally`.
 * Safe to inspect, log (`ns.tprint`/`ns.print`), `JSON.stringify`, or spread (`{ ...work }`)
 * without leaking `activeTimers` or emitting unhandled `ScriptDeath` rejections.
 */
export function lazyCancellableWorkerPromise<T>(ws: WorkerScript | undefined, source: Promise<T>): Promise<T> {
  if (!ws) {
    return source;
  }
  return new LazyCancellableWorkerPromise(ws, source);
}
