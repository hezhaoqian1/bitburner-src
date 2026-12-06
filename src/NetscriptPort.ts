import { Settings } from "./Settings/Settings";
import type { NetscriptPort } from "@nsdefs";
import type { PositiveInteger } from "./types";
import { deprecationWarning, formatDeprecationSource } from "./utils/DeprecationHelper";
import type { WorkerScript } from "./Netscript/WorkerScript";
import { ScriptDeath } from "./Netscript/ScriptDeath";

type Resolver = () => void;
interface WorkerPortWaiter {
  readonly promise: Promise<void>;
  readonly resolve: () => void;
  readonly unregister: () => void;
}
const emptyPortData = "NULL PORT DATA";
const DEFAULT_MAX_PORT_CAPACITY = 50;
/** The object property is for typechecking and is not present at runtime */
export type PortNumber = PositiveInteger & { __PortNumber: true };

export const NetscriptPorts = new Map<PortNumber, Port>();

function isObjectLike(value: unknown): value is object {
  return (typeof value === "object" && value !== null) || typeof value === "function";
}

function isSymbol(value: unknown): value is symbol {
  return typeof value === "symbol";
}

function getMaxPortCapacity(): number {
  const raw = Settings.MaxPortCapacity;
  if (typeof raw !== "number" || Number.isNaN(raw)) {
    return DEFAULT_MAX_PORT_CAPACITY;
  }
  if (raw <= 0) {
    return 0;
  }
  if (!Number.isFinite(raw)) {
    return Infinity;
  }
  return Math.floor(raw);
}

function clonePortData(data: unknown): unknown {
  if (isObjectLike(data) || isSymbol(data)) {
    try {
      return structuredClone(data);
    } catch (ex) {
      throw new Error("You can't send Functions, Promises, NS, or other unserializable data through ports!", {
        cause: ex,
      });
    }
  }
  return data;
}

/** Gets the numbered port, initializing it if it doesn't already exist.
 * Only using for functions that write data/resolvers. Use NetscriptPorts.get(n) for read-only lookups. */
export function getPort(n: PortNumber) {
  let port = NetscriptPorts.get(n);
  if (port) return port;
  port = new Port();
  NetscriptPorts.set(n, port);
  return port;
}

export class Port {
  data: unknown[] = [];
  resolver: Resolver | null = null;
  promise: Promise<void> | null = null;
  private workerWaiters: Map<WorkerScript, WorkerPortWaiter> | null = null;

  hasWaiters(): boolean {
    return this.resolver !== null || (this.workerWaiters !== null && this.workerWaiters.size > 0);
  }

  add(data: unknown): void {
    const value = clonePortData(data);
    this.pushCloned(value);
  }

  pushCloned(value: unknown): void {
    this.data.push(value);
    this.resolveWaiter();
  }

  getWorkerWaiter(ws: WorkerScript): WorkerPortWaiter | undefined {
    return this.workerWaiters?.get(ws);
  }

  setWorkerWaiter(ws: WorkerScript, waiter: WorkerPortWaiter): void {
    if (!this.workerWaiters) {
      this.workerWaiters = new Map();
    }
    this.workerWaiters.set(ws, waiter);
  }

  removeWorkerWaiter(ws: WorkerScript, waiter: WorkerPortWaiter): void {
    if (this.workerWaiters?.get(ws) === waiter) {
      this.workerWaiters.delete(ws);
    }
  }

  resolveWaiter(): void {
    const directResolve = this.resolver;
    this.resolver = null;
    this.promise = null;

    const waiters = this.workerWaiters && this.workerWaiters.size > 0 ? Array.from(this.workerWaiters.values()) : null;
    this.workerWaiters?.clear();

    if (directResolve) {
      directResolve();
    }
    if (waiters) {
      for (let i = 0; i < waiters.length; ++i) {
        waiters[i].unregister();
        waiters[i].resolve();
      }
    }
  }
}

export class PortHandle implements NetscriptPort {
  n: PortNumber;
  readonly #ws: WorkerScript | undefined;

  constructor(n: PortNumber, ws?: WorkerScript) {
    this.n = n;
    this.#ws = ws;
  }

  write(value: unknown): unknown {
    // Clone/validate before creating a port entry so unserializable values never leak empty ports
    // or disturb existing waiters.
    const cloned = clonePortData(value);
    const cap = getMaxPortCapacity();

    if (cap <= 0) {
      const existing = NetscriptPorts.get(this.n);
      if (existing) {
        const overflow = existing.data.length > 0 ? existing.data.shift() : cloned;
        existing.data.length = 0;
        existing.resolveWaiter();
        if (!existing.data.length && !existing.hasWaiters()) {
          NetscriptPorts.delete(this.n);
        }
        return overflow;
      }
      return cloned;
    }

    const port = getPort(this.n);
    port.pushCloned(cloned);
    if (port.data.length > cap) {
      const overflow = port.data.shift();
      if (port.data.length > cap) {
        port.data.splice(0, port.data.length - cap);
      }
      return overflow;
    }
    return null;
  }

  tryWrite(value: unknown): boolean {
    const cap = getMaxPortCapacity();
    if (cap <= 0) return false;
    const existing = NetscriptPorts.get(this.n);
    if (existing && existing.data.length >= cap) return false;
    // Clone/validate before creating a port entry so unserializable values never leak empty ports.
    const cloned = clonePortData(value);
    const port = existing ?? getPort(this.n);
    port.pushCloned(cloned);
    return true;
  }

  read(): unknown {
    const port = NetscriptPorts.get(this.n);
    if (!port || !port.data.length) return emptyPortData;
    const returnVal: unknown = port.data.shift();
    if (!port.data.length && !port.hasWaiters()) NetscriptPorts.delete(this.n);
    return returnVal;
  }

  peek(): unknown {
    const port = NetscriptPorts.get(this.n);
    if (!port || !port.data.length) return emptyPortData;
    // Needed to avoid exposing internal objects.
    return isObjectLike(port.data[0]) ? structuredClone(port.data[0]) : port.data[0];
  }

  nextWrite(): Promise<void> {
    const ws = this.#ws;
    if (!ws) {
      const port = getPort(this.n);
      if (!port.promise) port.promise = new Promise<void>((res) => (port.resolver = res));
      return port.promise;
    }
    if (ws.stopFlag || ws.exiting) {
      return Promise.reject(new ScriptDeath(ws));
    }
    const portNumber = this.n;
    const port = getPort(portNumber);
    const existing = port.getWorkerWaiter(ws);
    if (existing) {
      return existing.promise;
    }
    let resolvePromise!: () => void;
    let rejectPromise!: (reason?: unknown) => void;
    const promise = new Promise<void>((resolve, reject) => {
      resolvePromise = resolve;
      rejectPromise = reject;
    });
    let settled = false;
    const cancelOnKill = (): void => {
      if (settled) return;
      settled = true;
      port.removeWorkerWaiter(ws, waiter);
      if (!port.data.length && !port.hasWaiters() && NetscriptPorts.get(portNumber) === port) {
        NetscriptPorts.delete(portNumber);
      }
      rejectPromise(new ScriptDeath(ws));
    };
    const waiter: WorkerPortWaiter = {
      promise,
      resolve: () => {
        if (settled) return;
        settled = true;
        resolvePromise();
      },
      unregister: () => {
        ws.activeTimers?.delete(cancelOnKill);
      },
    };
    port.setWorkerWaiter(ws, waiter);
    if (!ws.activeTimers) {
      ws.activeTimers = new Set();
    }
    ws.activeTimers.add(cancelOnKill);
    return promise;
  }

  full(): boolean {
    deprecationWarning("portHandle.full", "Use portHandle.isFull instead.", {
      source: formatDeprecationSource(this.#ws),
      isProperty: false,
    });
    return this.isFull();
  }

  isFull(): boolean {
    const cap = getMaxPortCapacity();
    if (cap <= 0) return true;
    const port = NetscriptPorts.get(this.n);
    if (!port) return false;
    return port.data.length >= cap;
  }

  empty(): boolean {
    deprecationWarning("portHandle.empty", "Use portHandle.isEmpty instead.", {
      source: formatDeprecationSource(this.#ws),
      isProperty: false,
    });
    return this.isEmpty();
  }

  isEmpty(): boolean {
    const port = NetscriptPorts.get(this.n);
    if (!port) return true;
    return port.data.length === 0;
  }

  clear(): void {
    const port = NetscriptPorts.get(this.n);
    if (!port) return;
    port.data.length = 0;
    if (!port.hasWaiters()) NetscriptPorts.delete(this.n);
  }
}
