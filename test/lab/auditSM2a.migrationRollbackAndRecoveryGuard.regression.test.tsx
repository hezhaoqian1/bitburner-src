import fs from "node:fs";
import path from "node:path";
import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { jest } from "@jest/globals";
import { Player } from "@player";
import * as AugmentationHelpers from "../../src/Augmentation/AugmentationHelpers";
import * as db from "../../src/db";
import * as Electron from "../../src/Electron";
import { Engine } from "../../src/engine";
import {
  getSaveData,
  getSaveWriteBlockedReason,
  isSaveWriteBlocked,
  loadGame,
  saveGame,
  setSaveWriteBlocked,
} from "../../src/SaveObject";
import { AddToAllServers, DeleteServer, GetServer } from "../../src/Server/AllServers";
import { SpecialServers } from "../../src/Server/data/SpecialServers";
import { Server } from "../../src/Server/Server";
import { Settings } from "../../src/Settings/Settings";
import { TTheme } from "../../src/Themes/ui/Theme";
import { GameRoot } from "../../src/ui/GameRoot";
import * as DialogBox from "../../src/ui/React/DialogBox";
import {
  ActivateRecoveryMode,
  deactivateRecoveryMode,
  RecoveryMode,
  RecoveryRoot,
} from "../../src/ui/React/RecoveryRoot";
import { SnackbarEvents } from "../../src/ui/React/Snackbar";
import { type IRouter, Page, Router, setRouter } from "../../src/ui/Router";
import type { CrashReport } from "../../src/utils/ErrorHelper";
import * as FileUtils from "../../src/utils/FileUtils";
import * as SaveDataMigrationUtils from "../../src/utils/SaveDataMigrationUtils";
import { decodeSaveData, encodeJsonSaveString } from "../../src/utils/SaveDataUtils";
import * as V2Modal from "../../src/utils/V2Modal";
import { fixDoImportIssue, initGameEnvironment, setupBasicTestingEnvironment } from "../jest/Utilities";

fixDoImportIssue();

const SAVE_FILES_DIR = path.resolve(__dirname, "../jest/save-files");
const REAL_HISTORICAL_SAVES = ["v2.8.1.gz", "v3.0.0_int_migration_bug.gz", "v3.0.1.gz"] as const;

interface RawSaveEnvelope {
  ctor: string;
  data: Record<string, unknown>;
}

function readFixtureBytes(fixtureName: string): Uint8Array<ArrayBuffer> {
  const buf = fs.readFileSync(path.join(SAVE_FILES_DIR, fixtureName));
  return new Uint8Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
}

async function buildInMemorySaveWithVersion(versionSave: string): Promise<Uint8Array<ArrayBuffer>> {
  const raw = await getSaveData();
  const decoded = await decodeSaveData(raw);
  const parsed = JSON.parse(decoded) as RawSaveEnvelope;
  parsed.data.VersionSave = versionSave;
  const encoded = await encodeJsonSaveString(JSON.stringify(parsed));
  if (!(encoded instanceof Uint8Array)) {
    throw new Error("Expected binary encoded save payload");
  }
  return encoded;
}

function withTheme(node: React.ReactElement): React.ReactElement {
  return React.createElement(TTheme, null, node);
}

function must<T>(value: T | null | undefined, label: string): T {
  if (value === null || value === undefined) {
    throw new Error(`Expected ${label} to be present`);
  }
  return value;
}

function findButtonByText(root: ParentNode, match: string | RegExp): HTMLButtonElement | undefined {
  return Array.from(root.querySelectorAll<HTMLButtonElement>("button")).find((btn) => {
    const text = btn.textContent?.trim() ?? "";
    return typeof match === "string" ? text === match : match.test(text);
  });
}

describe("Wave SM-2A — Save Migration Rollback, Save Write-Block Guard & RecoveryRoot/GameRoot SoftReset Contract", () => {
  let host: HTMLDivElement;
  let originalEngineIsRunning: boolean;
  let originalSuppressLoadPopups: boolean;
  let originalAutosaveInterval: number;
  let originalScrollTo: typeof window.scrollTo;
  let originalRouter: IRouter;

  beforeAll(() => {
    initGameEnvironment();
    if (typeof window.matchMedia !== "function") {
      Object.defineProperty(window, "matchMedia", {
        writable: true,
        value: () => ({
          matches: false,
          media: "",
          onchange: null,
          addListener: () => {},
          removeListener: () => {},
          addEventListener: () => {},
          removeEventListener: () => {},
          dispatchEvent: () => false,
        }),
      });
    }
  });

  beforeEach(() => {
    setupBasicTestingEnvironment();
    originalEngineIsRunning = Engine.isRunning;
    originalSuppressLoadPopups = Settings.SuppressLoadPopups;
    originalAutosaveInterval = Settings.AutosaveInterval;
    originalScrollTo = window.scrollTo;
    originalRouter = Router;
    window.scrollTo = jest.fn();
    Settings.SuppressLoadPopups = true;

    deactivateRecoveryMode();
    setSaveWriteBlocked(null);

    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    host.remove();
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
    Engine.isRunning = originalEngineIsRunning;
    Settings.SuppressLoadPopups = originalSuppressLoadPopups;
    Settings.AutosaveInterval = originalAutosaveInterval;
    window.scrollTo = originalScrollTo;
    setRouter(originalRouter);
    deactivateRecoveryMode();
    setSaveWriteBlocked(null);
  });

  function render(node: React.ReactElement): void {
    act(() => {
      ReactDOM.render(withTheme(node), host);
    });
  }

  test("SM2A-1: real historical .gz saves load cleanly without blocking saveGame()", async () => {
    jest.useFakeTimers();
    const saveSpy = jest.spyOn(db, "save").mockResolvedValue();
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    jest.spyOn(V2Modal, "openV2Modal").mockImplementation(() => {});
    jest.spyOn(SnackbarEvents, "emit").mockImplementation(() => {});
    jest.spyOn(Electron, "pushGameSaved").mockImplementation(() => {});
    jest.spyOn(FileUtils, "downloadContentAsFile").mockImplementation(() => {});

    for (const fixtureName of REAL_HISTORICAL_SAVES) {
      const rawBytes = readFixtureBytes(fixtureName);
      jest.spyOn(db, "load").mockResolvedValue(structuredClone(rawBytes));

      expect(await loadGame(rawBytes)).toBe(true);
      expect(isSaveWriteBlocked()).toBe(false);
      expect(getSaveWriteBlockedReason()).toBeNull();

      saveSpy.mockClear();
      await saveGame(false);
      expect(saveSpy).toHaveBeenCalledTimes(1);
    }
  });

  test("SM2A-2: mid-migration throw on real legacy .gz saves re-throws, blocks saveGame() from overwriting IndexedDB, and recovers on clean load", async () => {
    jest.useFakeTimers();
    const saveSpy = jest.spyOn(db, "save").mockResolvedValue();
    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    jest.spyOn(V2Modal, "openV2Modal").mockImplementation(() => {});
    jest.spyOn(SnackbarEvents, "emit").mockImplementation(() => {});
    jest.spyOn(Electron, "pushGameSaved").mockImplementation(() => {});
    jest.spyOn(FileUtils, "downloadContentAsFile").mockImplementation(() => {});

    for (const fixtureName of ["v2.8.1.gz", "v3.0.0_int_migration_bug.gz"] as const) {
      const rawBytes = readFixtureBytes(fixtureName);
      jest.spyOn(db, "load").mockResolvedValue(structuredClone(rawBytes));
      jest
        .spyOn(SaveDataMigrationUtils, "evaluateVersionCompatibility")
        .mockRejectedValueOnce(new Error("simulated migration crash"));

      await expect(loadGame(rawBytes)).rejects.toThrow("simulated migration crash");

      saveSpy.mockClear();
      warnSpy.mockClear();
      const lastSaveBefore = Player.lastSave;
      await saveGame(false);

      expect(saveSpy).toHaveBeenCalledTimes(0);
      expect(Player.lastSave).toBe(lastSaveBefore);
      expect(isSaveWriteBlocked()).toBe(true);
      expect(getSaveWriteBlockedReason()).toBe("migration-failed");
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("migration-failed"));
      expect(errorSpy).toHaveBeenCalled();

      // Re-loading the untouched pre-migration save cleanly clears the migration write block and restores persistence.
      expect(await loadGame(rawBytes)).toBe(true);
      expect(isSaveWriteBlocked()).toBe(false);
      expect(getSaveWriteBlockedReason()).toBeNull();

      await saveGame(false);
      expect(saveSpy).toHaveBeenCalledTimes(1);
    }

    // Pre-v0.20.0 empty VersionSave branch must also re-throw and block saves on mid-migration failure.
    const pre020Save = await buildInMemorySaveWithVersion("");
    jest.spyOn(db, "load").mockResolvedValue(structuredClone(pre020Save));
    jest
      .spyOn(SaveDataMigrationUtils, "evaluateVersionCompatibility")
      .mockRejectedValueOnce(new Error("simulated pre-0.20 migration crash"));

    await expect(loadGame(pre020Save)).rejects.toThrow("simulated pre-0.20 migration crash");
    saveSpy.mockClear();
    await saveGame(false);
    expect(saveSpy).toHaveBeenCalledTimes(0);
    expect(isSaveWriteBlocked()).toBe(true);
    expect(getSaveWriteBlockedReason()).toBe("migration-failed");
  });

  test("SM2A-3: malformed VersionSave ('null') completes post-migration cleanup while blocking saveGame() from stamping current version over IndexedDB", async () => {
    jest.useFakeTimers();
    const saveSpy = jest.spyOn(db, "save").mockResolvedValue();
    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    jest.spyOn(V2Modal, "openV2Modal").mockImplementation(() => {});
    jest.spyOn(SnackbarEvents, "emit").mockImplementation(() => {});
    jest.spyOn(Electron, "pushGameSaved").mockImplementation(() => {});
    jest.spyOn(FileUtils, "downloadContentAsFile").mockImplementation(() => {});

    const malformedSave = await buildInMemorySaveWithVersion("null");
    jest.spyOn(db, "load").mockResolvedValue(structuredClone(malformedSave));

    expect(await loadGame(malformedSave)).toBe(true);

    const lastSaveBefore = Player.lastSave;
    await saveGame(false);
    expect(saveSpy).toHaveBeenCalledTimes(0);
    expect(Player.lastSave).toBe(lastSaveBefore);
    expect(isSaveWriteBlocked()).toBe(true);
    expect(getSaveWriteBlockedReason()).toBe("migration-failed");
    expect(errorSpy).toHaveBeenCalledWith("Error parsing VersionSave:", expect.any(Error));
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("migration-failed"));
  });

  test("SM2A-4: ActivateRecoveryMode immediately blocks saveGame() before React mounts, and deactivateRecoveryMode restores saving", async () => {
    const saveSpy = jest.spyOn(db, "save").mockResolvedValue();
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
    jest.spyOn(Electron, "pushGameSaved").mockImplementation(() => {});

    ActivateRecoveryMode(new Error("load failed"));
    expect(RecoveryMode).toBe(true);

    const lastSaveBefore = Player.lastSave;
    await saveGame(false);
    expect(saveSpy).toHaveBeenCalledTimes(0);
    expect(Player.lastSave).toBe(lastSaveBefore);
    expect(isSaveWriteBlocked()).toBe(true);
    expect(getSaveWriteBlockedReason()).toBe("recovery");
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("recovery"));

    deactivateRecoveryMode();
    expect(RecoveryMode).toBe(false);
    expect(isSaveWriteBlocked()).toBe(false);
    expect(getSaveWriteBlockedReason()).toBeNull();

    await saveGame(false);
    expect(saveSpy).toHaveBeenCalledTimes(1);
  });

  test("SM2A-5: RecoveryRoot hides Soft Reset when Engine.isRunning is false or 'home' is missing, and Disable Recovery Mode unblocks saveGame()", async () => {
    jest.spyOn(db, "load").mockResolvedValue(undefined);
    const saveSpy = jest.spyOn(db, "save").mockResolvedValue();
    jest.spyOn(FileUtils, "downloadContentAsFile").mockImplementation(() => {});
    jest.spyOn(Electron, "pushGameSaved").mockImplementation(() => {});
    jest.spyOn(console, "warn").mockImplementation(() => {});
    const routerToPageSpy = jest.spyOn(Router, "toPage").mockImplementation(() => {});
    const softResetMock = jest.fn();
    const resetErrorMock = jest.fn();

    // 1. Engine.isRunning === false (even when 'home' exists): hide Soft Reset & Disable Recovery Mode, keep Export/Delete.
    Engine.isRunning = false;
    expect(GetServer(SpecialServers.Home)).toBeInstanceOf(Server);
    render(<RecoveryRoot softReset={softResetMock} />);

    expect(findButtonByText(host, "Soft Reset")).toBeUndefined();
    expect(findButtonByText(host, "Disable Recovery Mode")).toBeUndefined();
    expect(findButtonByText(host, "Export save file")).toBeDefined();
    expect(findButtonByText(host, "Delete Save")).toBeDefined();

    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });

    // 2. Engine.isRunning === true, but 'home' is missing: hide Soft Reset so Prestige.getHomeComputer() can never crash.
    const savedHome = must(GetServer(SpecialServers.Home), "home server");
    Engine.isRunning = true;
    try {
      DeleteServer(SpecialServers.Home);
      expect(GetServer(SpecialServers.Home)).toBeNull();

      render(<RecoveryRoot softReset={softResetMock} />);
      expect(findButtonByText(host, "Soft Reset")).toBeUndefined();
      expect(findButtonByText(host, "Export save file")).toBeDefined();
      expect(findButtonByText(host, "Delete Save")).toBeDefined();

      act(() => {
        ReactDOM.unmountComponentAtNode(host);
      });
    } finally {
      AddToAllServers(savedHome);
    }

    // 3. Engine.isRunning === true AND 'home' exists: render Soft Reset, and clicking Disable Recovery Mode exits RecoveryMode & unblocks saveGame().
    ActivateRecoveryMode(new Error("runtime crash"));
    render(<RecoveryRoot softReset={softResetMock} resetError={resetErrorMock} />);

    expect(findButtonByText(host, "Soft Reset")).toBeDefined();
    const disableBtn = must(findButtonByText(host, "Disable Recovery Mode"), "Disable Recovery Mode button");

    await saveGame(false);
    expect(saveSpy).toHaveBeenCalledTimes(0);

    act(() => {
      disableBtn.click();
    });

    expect(resetErrorMock).toHaveBeenCalledTimes(1);
    expect(routerToPageSpy).toHaveBeenCalledWith(Page.Terminal);
    expect(RecoveryMode).toBe(false);
    expect(isSaveWriteBlocked()).toBe(false);

    await saveGame(false);
    expect(saveSpy).toHaveBeenCalledTimes(1);

    // 4. ErrorBoundary crashReport path (RecoveryMode === false): blocks saveGame() while mounted and cleans up on unmount.
    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    saveSpy.mockClear();
    const crashReport: CrashReport = {
      title: "Boundary Crash",
      body: "Crash body",
      metadata: {
        error: { name: "Error", message: "boom", stack: "Error: boom\n  at test:1:1" },
        page: Page.Terminal,
      },
    };
    render(<RecoveryRoot softReset={softResetMock} crashReport={crashReport} />);
    await saveGame(false);
    expect(saveSpy).toHaveBeenCalledTimes(0);
    expect(isSaveWriteBlocked()).toBe(true);

    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });
    expect(isSaveWriteBlocked()).toBe(false);
  });

  test("SM2A-6: GameRoot softReset() exits RecoveryMode and unblocks saveGame() before installAugmentations(true)", () => {
    jest.spyOn(db, "load").mockResolvedValue(undefined);
    jest.spyOn(FileUtils, "downloadContentAsFile").mockImplementation(() => {});
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});

    let recoveryModeDuringInstall = true;
    let saveBlockedDuringInstall = true;
    const installSpy = jest.spyOn(AugmentationHelpers, "installAugmentations").mockImplementation(() => {
      recoveryModeDuringInstall = RecoveryMode;
      saveBlockedDuringInstall = isSaveWriteBlocked();
      return true;
    });

    Engine.isRunning = true;
    ActivateRecoveryMode(new Error("runtime error"));
    render(<GameRoot />);

    const softResetBtn = must(findButtonByText(host, "Soft Reset"), "Soft Reset button in GameRoot Recovery page");
    act(() => {
      softResetBtn.click();
    });

    const confirmBtn = must(findButtonByText(document.body, "Confirm"), "Soft Reset Confirm button");
    act(() => {
      confirmBtn.click();
    });

    expect(installSpy).toHaveBeenCalledWith(true);
    expect(recoveryModeDuringInstall).toBe(false);
    expect(saveBlockedDuringInstall).toBe(false);
    expect(RecoveryMode).toBe(false);
    expect(isSaveWriteBlocked()).toBe(false);
  });

  test("SM2A-7: ActivateRecoveryMode, deactivateRecoveryMode, Disable Recovery Mode, and Soft Reset never clobber an active 'migration-failed' write block", async () => {
    jest.spyOn(db, "load").mockResolvedValue(undefined);
    const saveSpy = jest.spyOn(db, "save").mockResolvedValue();
    jest.spyOn(FileUtils, "downloadContentAsFile").mockImplementation(() => {});
    jest.spyOn(DialogBox, "dialogBoxCreate").mockImplementation(() => {});
    jest.spyOn(Electron, "pushGameSaved").mockImplementation(() => {});
    jest.spyOn(console, "warn").mockImplementation(() => {});
    const routerToPageSpy = jest.spyOn(Router, "toPage").mockImplementation(() => {});
    const installSpy = jest.spyOn(AugmentationHelpers, "installAugmentations").mockReturnValue(true);

    // 1. ActivateRecoveryMode + deactivateRecoveryMode must preserve "migration-failed"
    setSaveWriteBlocked("migration-failed");
    ActivateRecoveryMode(new Error("secondary crash"));
    expect(RecoveryMode).toBe(true);
    expect(getSaveWriteBlockedReason()).toBe("migration-failed");

    deactivateRecoveryMode();
    expect(RecoveryMode).toBe(false);
    expect(isSaveWriteBlocked()).toBe(true);
    expect(getSaveWriteBlockedReason()).toBe("migration-failed");
    await saveGame(false);
    expect(saveSpy).toHaveBeenCalledTimes(0);

    // 2. Clicking "Disable Recovery Mode" in RecoveryRoot must preserve "migration-failed"
    Engine.isRunning = true;
    ActivateRecoveryMode(new Error("secondary crash"));
    render(<RecoveryRoot softReset={() => {}} />);
    const disableBtn = must(findButtonByText(host, "Disable Recovery Mode"), "Disable Recovery Mode button");
    act(() => {
      disableBtn.click();
    });
    expect(routerToPageSpy).toHaveBeenCalledWith(Page.Terminal);
    expect(RecoveryMode).toBe(false);
    expect(getSaveWriteBlockedReason()).toBe("migration-failed");
    await saveGame(false);
    expect(saveSpy).toHaveBeenCalledTimes(0);

    act(() => {
      ReactDOM.unmountComponentAtNode(host);
    });

    // 3. Clicking "Soft Reset" in GameRoot must also preserve "migration-failed"
    routerToPageSpy.mockRestore();
    ActivateRecoveryMode(new Error("secondary crash"));
    render(<GameRoot />);
    const softResetBtn = must(findButtonByText(host, "Soft Reset"), "Soft Reset button");
    act(() => {
      softResetBtn.click();
    });
    const confirmBtn = must(findButtonByText(document.body, "Confirm"), "Soft Reset Confirm button");
    act(() => {
      confirmBtn.click();
    });
    expect(installSpy).toHaveBeenCalledWith(true);
    expect(RecoveryMode).toBe(false);
    expect(isSaveWriteBlocked()).toBe(true);
    expect(getSaveWriteBlockedReason()).toBe("migration-failed");
    await saveGame(false);
    expect(saveSpy).toHaveBeenCalledTimes(0);
  });
});
