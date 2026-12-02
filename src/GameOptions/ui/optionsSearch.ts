import type { OptionsTabName } from "./GameOptionsRoot";

export interface OptionsSearchEntry {
  id: string;
  label: string;
  tab: OptionsTabName;
  keywords: readonly string[];
  requiresBladeburner?: boolean;
}

export const OPTIONS_SEARCH_CATALOG: readonly OptionsSearchEntry[] = [
  // System
  {
    id: "autoexec",
    label: "Autoexec Script + Args",
    tab: "System",
    keywords: ["startup", "script", "boot", "launch", "home"],
  },
  {
    id: "autosave-interval",
    label: "Autosave interval (s)",
    tab: "System",
    keywords: ["save", "backup", "interval", "seconds", "disable"],
  },
  {
    id: "tail-render-interval",
    label: "Tail render interval (ms)",
    tab: "System",
    keywords: ["tail", "logs", "performance", "fps", "render"],
  },
  {
    id: "terminal-capacity",
    label: "Terminal capacity",
    tab: "System",
    keywords: ["terminal", "scrollback", "lines", "memory"],
  },
  {
    id: "log-size",
    label: "Netscript log size",
    tab: "System",
    keywords: ["logs", "script", "capacity", "memory"],
  },
  {
    id: "port-size",
    label: "Netscript port size",
    tab: "System",
    keywords: ["port", "queue", "write", "memory"],
  },
  {
    id: "recent-scripts",
    label: "Recently killed scripts size",
    tab: "System",
    keywords: ["killed", "recent", "scripts", "history"],
  },
  {
    id: "save-on-file-save",
    label: "Save game on file save",
    tab: "System",
    keywords: ["editor", "save", "backup"],
  },
  {
    id: "exclude-running-scripts",
    label: "Exclude Running Scripts from Save",
    tab: "System",
    keywords: ["save", "lag", "running", "scripts", "size"],
  },
  {
    id: "backup-reminder",
    label: "Enable save data backup reminder",
    tab: "System",
    keywords: ["backup", "export", "reminder", "save"],
  },
  // Gameplay
  {
    id: "suppress-messages",
    label: "Suppress story messages",
    tab: "Gameplay",
    keywords: ["popup", "msg", "story", "quiet"],
  },
  {
    id: "suppress-faction-invites",
    label: "Suppress faction invites",
    tab: "Gameplay",
    keywords: ["popup", "faction", "invite"],
  },
  {
    id: "suppress-travel",
    label: "Suppress travel confirmations",
    tab: "Gameplay",
    keywords: ["travel", "city", "confirm", "popup"],
  },
  {
    id: "suppress-aug-confirm",
    label: "Suppress augmentations confirmation",
    tab: "Gameplay",
    keywords: ["augmentation", "buy", "confirm", "popup"],
  },
  {
    id: "suppress-tix",
    label: "Suppress TIX messages",
    tab: "Gameplay",
    keywords: ["stock", "market", "tix", "popup"],
  },
  {
    id: "suppress-error-modals",
    label: "Suppress error modals",
    tab: "Gameplay",
    keywords: ["errors", "script", "modal", "popup"],
  },
  {
    id: "suppress-load-popups",
    label: "Suppress pop-ups on game start",
    tab: "Gameplay",
    keywords: ["offline", "startup", "load", "popup"],
  },
  {
    id: "suppress-bladeburner-popup",
    label: "Suppress bladeburner popup",
    tab: "Gameplay",
    keywords: ["bladeburner", "popup", "interrupt"],
    requiresBladeburner: true,
  },
  // Interface
  {
    id: "disable-ascii",
    label: "Disable ASCII art",
    tab: "Interface",
    keywords: ["ascii", "city", "map", "list", "accessibility"],
  },
  {
    id: "disable-text-effects",
    label: "Disable text effects",
    tab: "Interface",
    keywords: ["corrupt", "effects", "readability", "font"],
  },
  {
    id: "disable-overview-bars",
    label: "Disable Overview Progress Bars",
    tab: "Interface",
    keywords: ["overview", "progress", "bars", "hud"],
  },
  {
    id: "timestamp-format",
    label: "Timestamp format",
    tab: "Interface",
    keywords: ["time", "clock", "terminal", "log", "date"],
  },
  // Numeric Display
  {
    id: "engineering-notation",
    label: "Use engineering notation",
    tab: "Numeric Display",
    keywords: ["scientific", "exponential", "numbers", "notation"],
  },
  {
    id: "exponential-form",
    label: "Use exponential form instead of suffixed form",
    tab: "Numeric Display",
    keywords: ["suffix", "scientific", "numbers", "format"],
  },
  {
    id: "thousands-separator",
    label: "Hide thousands separator",
    tab: "Numeric Display",
    keywords: ["comma", "numbers", "format"],
  },
  {
    id: "fractional-digits",
    label: "Fractional Digits",
    tab: "Numeric Display",
    keywords: ["decimal", "precision", "digits", "numbers"],
  },
  {
    id: "gib-vs-gb",
    label: "Use GiB instead of GB",
    tab: "Numeric Display",
    keywords: ["ram", "memory", "iec", "gib", "gb"],
  },
  {
    id: "locale",
    label: "Locale",
    tab: "Numeric Display",
    keywords: ["language", "region", "number", "format"],
  },
  {
    id: "currency-symbol",
    label: "Currency Symbol",
    tab: "Numeric Display",
    keywords: ["money", "dollar", "euro", "symbol", "prefix", "suffix"],
  },
  // Misc
  {
    id: "disable-hotkeys",
    label: "Disable hotkeys",
    tab: "Misc",
    keywords: ["keyboard", "shortcuts", "hotkeys"],
  },
  {
    id: "bash-hotkeys",
    label: "Enable bash hotkeys",
    tab: "Misc",
    keywords: ["terminal", "bash", "ctrl", "shortcuts"],
  },
  {
    id: "history-search",
    label: "Enable terminal history search with arrow keys",
    tab: "Misc",
    keywords: ["terminal", "arrow", "history", "search"],
  },
  {
    id: "vim-default",
    label: "Enable Vim as default editor",
    tab: "Misc",
    keywords: ["vim", "nano", "monaco", "editor"],
  },
  {
    id: "steam-achievements",
    label: "Sync Steam achievements",
    tab: "Misc",
    keywords: ["steam", "cloud", "achievements"],
  },
  // Remote API
  {
    id: "remote-api-connect",
    label: "Remote API Hostname, Port & Reconnection",
    tab: "Remote API",
    keywords: ["rfa", "vscode", "external", "editor", "websocket", "wss", "localhost", "12525", "port"],
  },
  // Key Binding
  {
    id: "key-bindings",
    label: "Customize & Reset Key Bindings",
    tab: "Key Binding",
    keywords: ["shortcuts", "hotkeys", "keys", "rebind", "alt", "ctrl"],
  },
];

export function searchOptionsCatalog(query: string, opts: { hasBladeburner: boolean }): OptionsSearchEntry[] {
  const tokens = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((token) => token.length > 0);
  if (tokens.length === 0) {
    return [];
  }

  return OPTIONS_SEARCH_CATALOG.filter((entry) => {
    if (entry.requiresBladeburner && !opts.hasBladeburner) {
      return false;
    }
    const haystack = `${entry.label} ${entry.tab} ${entry.keywords.join(" ")}`.toLowerCase();
    return tokens.every((token) => haystack.includes(token));
  });
}
