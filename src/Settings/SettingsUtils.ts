import type { Result } from "@nsdefs";
import { toggleSuppressErrorModals } from "../ErrorHandling/ErrorState";
import {
  assertAndSanitizeEditorTheme,
  assertAndSanitizeKeyBindings,
  assertAndSanitizeMainTheme,
  assertAndSanitizeStyles,
} from "../JsonSchema/JSONSchemaAssertion";
import { mergePlayerDefinedKeyBindings, resetCurrentKeyBindings } from "../utils/KeyBindingUtils";
import { assertObject, isObject } from "../utils/TypeAssertion";
import { createDefaultSettings, Settings } from "./Settings";
import { Reviver } from "../utils/GenericReviver";

const BLOCKED_SETTINGS_KEYS = new Set<string>(["__proto__", "constructor", "prototype"]);
const NESTED_SETTINGS_KEYS = new Set<string>([
  "overview",
  "theme",
  "EditorTheme",
  "styles",
  "KeyBindings",
  "MonacoStickyScroll",
  "MonacoMinimap",
]);

function copySafeOwnProperties(target: Record<string, unknown>, source: Record<string, unknown>): void {
  for (const key of Object.keys(source)) {
    if (BLOCKED_SETTINGS_KEYS.has(key)) {
      continue;
    }
    target[key] = source[key];
  }
}

function deepMergeSafePlainObjects(target: Record<string, unknown>, source: Record<string, unknown>): void {
  for (const key of Object.keys(source)) {
    if (BLOCKED_SETTINGS_KEYS.has(key)) {
      continue;
    }
    const incomingVal = source[key];
    const targetVal = Object.hasOwn(target, key) ? target[key] : undefined;
    if (isObject(targetVal) && isObject(incomingVal)) {
      deepMergeSafePlainObjects(targetVal, incomingVal);
    } else if (isObject(incomingVal)) {
      const cloned: Record<string, unknown> = {};
      deepMergeSafePlainObjects(cloned, incomingVal);
      target[key] = cloned;
    } else {
      target[key] = incomingVal;
    }
  }
}

function replaceRecordInPlace(target: Record<string, unknown>, defaults: Record<string, unknown>): void {
  for (const key of Object.keys(target)) {
    if (!Object.hasOwn(defaults, key)) {
      Reflect.deleteProperty(target, key);
    }
  }
  copySafeOwnProperties(target, defaults);
}

/**
 * This function won't be able to catch **all** invalid hostnames. In order to validate a hostname properly, we need to
 * import a good validation library or write one by ourselves. Considering that we only need to catch common mistakes,
 * it's not worth the effort.
 *
 * Some invalid hostnames that we don't catch:
 * - Invalid/missing TLD: "abc".
 * - Use space character: "a a.com"
 * - Use non-http schemes in the hostname: "ftp://a.com"
 * - etc.
 */
export function isValidConnectionHostname(hostname: string): Result {
  // Return a user-friendly error message.
  if (typeof hostname !== "string" || hostname === "") {
    return {
      success: false,
      message: "Hostname cannot be empty",
    };
  }
  /**
   * We expect a hostname, but the player may mistakenly put other unexpected things. We will try to catch common mistakes:
   * - Specify a scheme: http or https.
   * - Specify a port.
   * - Specify a pathname or search params.
   */
  try {
    // Check scheme.
    if (hostname.startsWith("http://") || hostname.startsWith("https://")) {
      return {
        success: false,
        message: "Do not specify scheme (e.g., http, https)",
      };
    }
    // Parse to a URL with a default scheme.
    const url = new URL(`http://${hostname}`);
    // Check port, pathname, and search params.
    if (url.port !== "" || url.pathname !== "/" || url.search !== "") {
      return {
        success: false,
        message: "Do not specify port, pathname, or search parameters",
      };
    }
  } catch (error) {
    console.error(error);
    return {
      success: false,
      message: `Invalid hostname: ${hostname}`,
    };
  }
  return { success: true };
}

/**
 * Checks whether the input is a valid RFA port configuration value.
 *
 * Port 0 is normally invalid, but it is used to disable RFA, so this function treats 0 as valid.
 */
export function isValidRFAConnectionPortSetting(port: number): Result {
  // 0 is not a valid port, but it is a valid configuration value that disables RFA.
  if (!Number.isFinite(port) || port < 0 || port > 65535) {
    return { success: false, message: "Invalid port" };
  }
  return { success: true };
}

/**
 * Checks whether the input is a valid RFA port before starting a new connection.
 */
export function isValidConnectionPort(port: number): boolean {
  return isValidRFAConnectionPortSetting(port).success && port !== 0;
}

export function resetSettings(): void {
  const defaults = createDefaultSettings();
  const settingsRecord = Settings as unknown as Record<string, unknown>;
  const defaultsRecord = defaults as unknown as Record<string, unknown>;
  for (const key of Object.keys(settingsRecord)) {
    if (!Object.hasOwn(defaultsRecord, key)) {
      Reflect.deleteProperty(settingsRecord, key);
    }
  }
  for (const key of Object.keys(defaultsRecord)) {
    if (key === "overview" || key === "theme" || key === "EditorTheme" || key === "styles" || key === "KeyBindings") {
      continue;
    }
    settingsRecord[key] = defaultsRecord[key];
  }
  replaceRecordInPlace(Settings.overview as unknown as Record<string, unknown>, defaults.overview);
  replaceRecordInPlace(
    Settings.theme as unknown as Record<string, unknown>,
    defaults.theme as unknown as Record<string, unknown>,
  );
  replaceRecordInPlace(
    Settings.EditorTheme as unknown as Record<string, unknown>,
    defaults.EditorTheme as unknown as Record<string, unknown>,
  );
  replaceRecordInPlace(
    Settings.styles as unknown as Record<string, unknown>,
    defaults.styles as unknown as Record<string, unknown>,
  );
  replaceRecordInPlace(
    Settings.KeyBindings as unknown as Record<string, unknown>,
    defaults.KeyBindings as unknown as Record<string, unknown>,
  );
  resetCurrentKeyBindings();
  toggleSuppressErrorModals(Settings.SuppressErrorModals, true);
}

export function loadSettings(saveString: string) {
  const save: unknown = JSON.parse(saveString, Reviver);
  assertObject(save);
  resetSettings();

  const defaults = createDefaultSettings();
  const settingsRecord = Settings as unknown as Record<string, unknown>;
  const defaultsRecord = defaults as unknown as Record<string, unknown>;

  if (isObject(save.overview)) {
    if (typeof save.overview.x === "number" && Number.isFinite(save.overview.x)) {
      Settings.overview.x = save.overview.x === 0 ? 0 : save.overview.x;
    }
    if (typeof save.overview.y === "number" && Number.isFinite(save.overview.y)) {
      Settings.overview.y = save.overview.y === 0 ? 0 : save.overview.y;
    }
    if (typeof save.overview.opened === "boolean") {
      Settings.overview.opened = save.overview.opened;
    }
  }
  try {
    // Sanitize theme data. Invalid theme data may crash the game or make it stuck in the loading page.
    assertAndSanitizeMainTheme(save.theme);
    copySafeOwnProperties(
      Settings.theme as unknown as Record<string, unknown>,
      save.theme as unknown as Record<string, unknown>,
    );
  } catch (error) {
    console.error(error);
  }
  try {
    // Sanitize editor theme data. Invalid editor theme data may crash the game when the player opens the script editor.
    assertAndSanitizeEditorTheme(save.EditorTheme);
    deepMergeSafePlainObjects(
      Settings.EditorTheme as unknown as Record<string, unknown>,
      save.EditorTheme as unknown as Record<string, unknown>,
    );
  } catch (error) {
    console.error(error);
  }
  try {
    // Sanitize styles.
    assertAndSanitizeStyles(save.styles);
    copySafeOwnProperties(
      Settings.styles as unknown as Record<string, unknown>,
      save.styles as unknown as Record<string, unknown>,
    );
  } catch (error) {
    console.error(error);
  }
  /**
   * KeyBindings data does not exist in old save files. Technically, this check is unnecessary. If KeyBindings is
   * undefined, assertAndSanitizeKeyBindings will throw an error, and that error will be caught here. However, it
   * means that there will be an error logged in the console every time the player loads an old save file, and this
   * logged error is kind of a "false positive" one.
   */
  if (save.KeyBindings !== undefined) {
    try {
      // Sanitize key bindings.
      assertAndSanitizeKeyBindings(save.KeyBindings);
      copySafeOwnProperties(
        Settings.KeyBindings as unknown as Record<string, unknown>,
        save.KeyBindings as unknown as Record<string, unknown>,
      );
    } catch (error) {
      console.error(error);
    }
  }
  if (isObject(save.MonacoStickyScroll) && typeof save.MonacoStickyScroll.enabled === "boolean") {
    Settings.MonacoStickyScroll = { enabled: save.MonacoStickyScroll.enabled };
  }
  if (isObject(save.MonacoMinimap) && typeof save.MonacoMinimap.enabled === "boolean") {
    Settings.MonacoMinimap = { enabled: save.MonacoMinimap.enabled };
  }
  for (const key of Object.keys(defaultsRecord)) {
    if (NESTED_SETTINGS_KEYS.has(key) || BLOCKED_SETTINGS_KEYS.has(key) || !Object.hasOwn(save, key)) {
      continue;
    }
    const defaultVal = defaultsRecord[key];
    const incomingVal = save[key];
    if (typeof defaultVal === "boolean") {
      if (typeof incomingVal === "boolean") {
        settingsRecord[key] = incomingVal;
      }
    } else if (typeof defaultVal === "string") {
      if (typeof incomingVal === "string") {
        settingsRecord[key] = incomingVal;
      }
    } else if (typeof defaultVal === "number") {
      if (typeof incomingVal === "number" && Number.isFinite(incomingVal)) {
        settingsRecord[key] = incomingVal === 0 ? 0 : incomingVal;
      }
    }
  }
  /**
   * Validate Locale, fractionalDigits, AutosaveInterval, and numeric capacity/UI bounds so corrupt saves
   * cannot throw Intl.NumberFormat RangeErrors or trigger 5Hz autosave storms.
   */
  if (Settings.Locale.trim().length === 0) {
    Settings.Locale = defaults.Locale;
  } else {
    try {
      new Intl.NumberFormat([Settings.Locale, "en"]);
    } catch {
      Settings.Locale = defaults.Locale;
    }
  }
  if (!Number.isInteger(Settings.fractionalDigits) || Settings.fractionalDigits < 0 || Settings.fractionalDigits > 20) {
    Settings.fractionalDigits = defaults.fractionalDigits;
  }
  if (Settings.AutosaveInterval < 0) {
    Settings.AutosaveInterval = defaults.AutosaveInterval;
  }
  if (!Number.isInteger(Settings.MaxRecentScriptsCapacity) || Settings.MaxRecentScriptsCapacity < 0) {
    Settings.MaxRecentScriptsCapacity = defaults.MaxRecentScriptsCapacity;
  }
  if (Settings.MaxLogCapacity < 0) {
    Settings.MaxLogCapacity = defaults.MaxLogCapacity;
  }
  if (Settings.MaxPortCapacity < 1) {
    Settings.MaxPortCapacity = defaults.MaxPortCapacity;
  }
  if (Settings.MaxTerminalCapacity < 1) {
    Settings.MaxTerminalCapacity = defaults.MaxTerminalCapacity;
  }
  if (!Number.isInteger(Settings.ActiveScriptsServerPageSize) || Settings.ActiveScriptsServerPageSize < 1) {
    Settings.ActiveScriptsServerPageSize = defaults.ActiveScriptsServerPageSize;
  }
  if (!Number.isInteger(Settings.ActiveScriptsScriptPageSize) || Settings.ActiveScriptsScriptPageSize < 1) {
    Settings.ActiveScriptsScriptPageSize = defaults.ActiveScriptsScriptPageSize;
  }
  if (Settings.TailRenderInterval < 100) {
    Settings.TailRenderInterval = defaults.TailRenderInterval;
  }
  if (Settings.MonacoFontSize < 1) {
    Settings.MonacoFontSize = defaults.MonacoFontSize;
  }
  if (!Number.isInteger(Settings.MonacoTabSize) || Settings.MonacoTabSize < 1) {
    Settings.MonacoTabSize = defaults.MonacoTabSize;
  }
  if (Settings.RemoteFileApiReconnectionDelay < 0) {
    Settings.RemoteFileApiReconnectionDelay = defaults.RemoteFileApiReconnectionDelay;
  }
  /**
   * The hostname and port of RFA have not been validated properly, so the save data may contain invalid data. In that
   * case, we set them to the default value.
   */
  if (!isValidConnectionHostname(Settings.RemoteFileApiAddress).success) {
    Settings.RemoteFileApiAddress = "localhost";
  }
  if (!isValidRFAConnectionPortSetting(Settings.RemoteFileApiPort).success) {
    Settings.RemoteFileApiPort = 0;
  }

  // Merge Settings.KeyBindings with DefaultKeyBindings.
  mergePlayerDefinedKeyBindings(Settings.KeyBindings);

  // Set up initial state for error modal suppression
  toggleSuppressErrorModals(Settings.SuppressErrorModals, true);

  // Disable this feature for existing save files.
  if (!Object.hasOwn(save, "MonacoAutoSaveOnFocusChange") || save.MonacoAutoSaveOnFocusChange === undefined) {
    Settings.MonacoAutoSaveOnFocusChange = false;
  }
}
