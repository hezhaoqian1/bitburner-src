import { Terminal } from "../Terminal";

export interface DeprecationWarningOptions {
  source?: string;
  isProperty?: boolean;
}

export interface DeprecationSourceWorker {
  name?: unknown;
  hostname?: unknown;
  pid?: unknown;
}

const deprecatedWarningsGiven = new Set<string>();

export function resetDeprecationWarnings(): void {
  deprecatedWarningsGiven.clear();
}

export function formatDeprecationSource(workerScript: DeprecationSourceWorker | undefined): string | undefined {
  if (!workerScript) return undefined;
  const name = typeof workerScript.name === "string" && workerScript.name.length > 0 ? workerScript.name : undefined;
  const hostname =
    typeof workerScript.hostname === "string" && workerScript.hostname.length > 0 ? workerScript.hostname : undefined;
  if (!name || !hostname) return undefined;
  const pid = typeof workerScript.pid === "number" && Number.isFinite(workerScript.pid) ? workerScript.pid : undefined;
  return pid !== undefined ? `${name}@${hostname} (PID ${pid})` : `${name}@${hostname}`;
}

export function setDeprecatedProperties(
  obj: object,
  properties: Record<string, { identifier: string; message: string; value: unknown }>,
  source?: string,
): void {
  for (const [name, info] of Object.entries(properties)) {
    Object.defineProperty(obj, name, {
      get: () => {
        deprecationWarning(info.identifier, info.message, { source, isProperty: true });
        return info.value;
      },
      set: (value: unknown) => (info.value = value),
      enumerable: true,
    });
  }
}

export function deprecationWarning(identifier: string, message: string, options?: DeprecationWarningOptions): void {
  const trimmedSource = options?.source?.trim();
  const normalizedSource = trimmedSource && trimmedSource.length > 0 ? trimmedSource : undefined;
  // Strip trailing PID so relaunched batcher scripts (same script@host) don't spam Terminal or grow the Set unboundedly.
  const dedupeSource = normalizedSource ? normalizedSource.replace(/ \(PID \d+\)$/, "") : undefined;
  const dedupeKey = dedupeSource ? `${identifier}\0${dedupeSource}` : identifier;
  if (!deprecatedWarningsGiven.has(dedupeKey)) {
    deprecatedWarningsGiven.add(dedupeKey);
    const itemKind =
      options?.isProperty === true ? "property" : options?.isProperty === false ? "function" : "function or property";
    const sourceSuffix = normalizedSource ? ` (called by ${normalizedSource})` : "";
    Terminal.warn(`Accessed deprecated ${itemKind}: ${identifier}${sourceSuffix}`);
    Terminal.warn(`This is no longer supported usage and will be removed in a later version.`);
    Terminal.warn(message);
    if (options?.isProperty === true) {
      Terminal.info(`This message can also appear for object properties when the object's values are iterated.`);
    }
    Terminal.info(
      normalizedSource
        ? `This message will only be shown once per game session for each deprecated item accessed by a given script.`
        : `This message will only be shown once per game session for each deprecated item accessed.`,
    );
  }
}
