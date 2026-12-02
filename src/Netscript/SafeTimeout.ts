/**
 * Safe timeout scheduling that avoids the 32-bit signed integer delay overflow
 * (where delays > 2,147,483,647 ms wrap and fire immediately in browsers/Node).
 * Also tracks pending delayed `ns.spawn` timers so prestige / killAllScripts can cancel them.
 */
export const MAX_TIMEOUT_MS = 2_147_483_647;
export const MAX_TIMEOUT_CHUNKS = 1000;
export const FOREVER_TIMEOUT_MS = MAX_TIMEOUT_MS * MAX_TIMEOUT_CHUNKS;

export interface SafeTimeoutHandle {
  /** Cancels the pending timeout (idempotent). */
  cancel: () => void;
  /** Current underlying setTimeout handle, or null when finished/cancelled/infinite. */
  getTimeoutId: () => number | null;
}

export function scheduleSafeTimeout(
  callback: () => void,
  delayMs: number,
  onTimeoutIdChange?: (id: number | null) => void,
): SafeTimeoutHandle {
  let cancelled = false;
  let currentId: number | null = null;

  const setCurrentId = (id: number | null): void => {
    currentId = id;
    onTimeoutIdChange?.(id);
  };

  const cancel = (): void => {
    if (cancelled) return;
    cancelled = true;
    if (currentId !== null) {
      window.clearTimeout(currentId);
      setCurrentId(null);
    }
  };

  // Infinity or finite delays >= FOREVER_TIMEOUT_MS (~68 years) represent sleeping forever until
  // killed/cancelled. Never schedule a repeating timer, which would waste wakeups and hang
  // fake-timer runners like jest.runAllTimers().
  if (delayMs >= FOREVER_TIMEOUT_MS) {
    return {
      cancel,
      getTimeoutId: () => currentId,
    };
  }

  let remaining = Number.isNaN(delayMs) || delayMs <= 0 ? 0 : delayMs;

  const scheduleNext = (): void => {
    if (cancelled) return;
    if (remaining <= MAX_TIMEOUT_MS) {
      const id = window.setTimeout(() => {
        if (cancelled) return;
        setCurrentId(null);
        cancelled = true;
        callback();
      }, remaining);
      setCurrentId(id);
      return;
    }

    remaining -= MAX_TIMEOUT_MS;
    const id = window.setTimeout(() => {
      if (cancelled) return;
      setCurrentId(null);
      scheduleNext();
    }, MAX_TIMEOUT_MS);
    setCurrentId(id);
  };

  scheduleNext();

  return {
    cancel,
    getTimeoutId: () => currentId,
  };
}

/** Module-level registry of delayed ns.spawn timers (cancel -> hostname) so prestige/killAllScripts/killServerScripts can cancel them. */
const pendingSpawnCancels = new Map<() => void, string>();

export function registerPendingSpawn(cancel: () => void, hostname: string): void {
  pendingSpawnCancels.set(cancel, hostname);
}

export function unregisterPendingSpawn(cancel: () => void): void {
  pendingSpawnCancels.delete(cancel);
}

export function renamePendingSpawnsServer(oldHostname: string, newHostname: string): void {
  if (oldHostname === newHostname) {
    return;
  }
  for (const [cancel, host] of pendingSpawnCancels) {
    if (host === oldHostname) {
      pendingSpawnCancels.set(cancel, newHostname);
    }
  }
}

export function cancelPendingSpawnsForServer(hostname: string): void {
  const matchingCancels: (() => void)[] = [];
  for (const [cancel, host] of pendingSpawnCancels) {
    if (host === hostname) {
      matchingCancels.push(cancel);
    }
  }
  for (const cancel of matchingCancels) {
    pendingSpawnCancels.delete(cancel);
    cancel();
  }
}

export function cancelAllPendingSpawns(): void {
  const cancels = Array.from(pendingSpawnCancels.keys());
  pendingSpawnCancels.clear();
  for (const cancel of cancels) {
    cancel();
  }
}
