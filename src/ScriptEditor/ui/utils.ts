import { GetServer } from "../../Server/AllServers";
import type { BaseServer } from "../../Server/BaseServer";
import { DarknetServer } from "../../Server/DarknetServer";
import { editor, Uri } from "monaco-editor";
import { OpenScript } from "./OpenScript";
import { getFileType, FileType } from "../../utils/ScriptTransformer";
import { throwIfReachable } from "../../utils/helpers/throwIfReachable";
import { dialogBoxCreate } from "../../ui/React/DialogBox";
import { SpecialServers } from "../../Server/data/SpecialServers";
import { SnackbarEvents } from "../../ui/React/Snackbar";
import { ToastVariant } from "../../Enums";
import { EditorEvents } from "../EditorData";
import { Settings } from "../../Settings/Settings";
import { saveGame } from "../../SaveObject";
import { exceptionAlert } from "../../utils/helpers/exceptionAlert";

/**
 * Validates that a target server exists and, for non-darkweb Darknet servers,
 * is online (`maxRam > 0`) and authenticated (`hasAdminRights`) before reading or writing files in the Script Editor.
 */
export function getEditorServerAccessError(server: BaseServer | null, hostname: string): string | null {
  if (server === null) {
    return `Server ${hostname} does not exist.`;
  }
  if (server instanceof DarknetServer && server.hostname !== SpecialServers.DarkWeb) {
    if (!(server.maxRam > 0)) {
      return `Darknet server '${server.hostname}' is frozen or offline.`;
    }
    if (!server.hasAdminRights) {
      return `Darknet server '${server.hostname}' requires authentication first.`;
    }
  }
  return null;
}

export function getServerCode(scripts: OpenScript[], index: number): string | null {
  const openScript = scripts[index];
  const server = GetServer(openScript.hostname);
  if (server === null || getEditorServerAccessError(server, openScript.hostname) !== null) {
    return null;
  }
  const data = server.getContentFile(openScript.path)?.content ?? null;
  return data;
}

export function isUnsavedFile(scripts: OpenScript[], index: number): boolean {
  const openScript = scripts[index];
  const serverData = getServerCode(scripts, index);
  if (serverData === null) {
    return true;
  }
  return serverData !== openScript.code;
}

export function reorder(list: unknown[], startIndex: number, endIndex: number): void {
  const [removed] = list.splice(startIndex, 1);
  list.splice(endIndex, 0, removed);
}

export function makeModel(hostname: string, filename: string, code: string): editor.ITextModel {
  const uri = Uri.from({
    scheme: "memory",
    path: `${hostname}/${filename}`,
  });
  // If there is a model with this URI and it's not disposed, return it.
  const model = editor.getModel(uri);
  if (model && !model.isDisposed()) {
    return model;
  }
  let language;
  const fileType = getFileType(filename);
  switch (fileType) {
    case FileType.PLAINTEXT:
      language = "plaintext";
      break;
    case FileType.JSON:
      language = "json";
      break;
    case FileType.JS:
    case FileType.JSX:
      language = "javascript";
      break;
    case FileType.TS:
    case FileType.TSX:
      language = "typescript";
      break;
    case FileType.NS1:
      language = "javascript";
      break;
    case FileType.CSS:
      language = "css";
      break;
    default:
      throwIfReachable(fileType);
  }
  return editor.createModel(code, language, uri);
}

export function getTabId(hostname: string, filePath: string): string {
  return `${hostname}:/${filePath}`;
}

export function saveScript(scriptToSave: OpenScript): boolean {
  const server = GetServer(scriptToSave.hostname);
  const accessError = getEditorServerAccessError(server, scriptToSave.hostname);
  if (accessError !== null || server === null) {
    dialogBoxCreate(accessError ?? `Server ${scriptToSave.hostname} does not exist.`);
    return false;
  }
  // Show a warning message if the file is on a non-home server.
  if (scriptToSave.hostname !== SpecialServers.Home) {
    SnackbarEvents.emit("You saved a file on a non-home server!", ToastVariant.WARNING, 3000);
  }
  // This server helper already handles overwriting, etc.
  server.writeToContentFile(scriptToSave.path, scriptToSave.code);

  EditorEvents.emit(scriptToSave.hostname, scriptToSave.path);

  if (Settings.SaveGameOnFileSave) {
    saveGame().catch((error) => exceptionAlert(error));
  }
  return true;
}
