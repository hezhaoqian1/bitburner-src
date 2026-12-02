import type { Server as IServer } from "@nsdefs";
import type { CompletedProgramName, LiteratureName, MessageFilename } from "@enums";
import type { IPAddress, ServerName } from "../Types/strings";
import type { FilePath } from "../Paths/FilePath";
import type { FileMetadata } from "../Paths/FileMetadata";

import { CodingContract } from "../CodingContract/Contract";
import type { RunningScript } from "../Script/RunningScript";
import { Script } from "../Script/Script";
import { TextFile } from "../TextFile";
import { IReturnStatus } from "../types";

import { ScriptFilePath, resolveScriptFilePath, hasScriptExtension } from "../Paths/ScriptFilePath";
import { Directory, resolveDirectory } from "../Paths/Directory";
import { TextFilePath, resolveTextFilePath, hasTextExtension } from "../Paths/TextFilePath";
import { Generic_toJSON, type IReviverValue } from "../utils/JSONReviver";
import { matchScriptPathExact, scriptKey } from "../utils/helpers/scriptKey";

import { createRandomIp } from "../utils/IPAddress";
import { JSONMap } from "../Types/Jsonable";
import { ContentFile, ContentFilePath } from "../Paths/ContentFile";
import { ProgramFilePath, hasProgramExtension } from "../Paths/ProgramFilePath";
import { getKeyList } from "../utils/helpers/getKeyList";
import lodash from "lodash";
import { Settings } from "../Settings/Settings";

import type { ScriptKey } from "../utils/helpers/scriptKey";
import { assertObject } from "../utils/TypeAssertion";
import { clampNumber } from "../utils/helpers/clampNumber";
import { roundToTwo } from "../utils/helpers/roundToTwo";

export interface BaseServerConstructorParams {
  adminRights?: boolean;
  hostname: string;
  ip?: IPAddress;
  isConnectedTo?: boolean;
  maxRam?: number;
  organizationName?: string;
}

interface writeResult {
  overwritten: boolean;
}

const EXCLUDED_SERVER_KEYS = ["runningScriptMap", "savedScripts", "ramUsed", "isHacknetServer"] as const;
const FORBIDDEN_REVIVER_KEYS = new Set<string>(["__proto__", "constructor", "prototype", ...EXCLUDED_SERVER_KEYS]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isRunningScriptInstance(value: unknown): value is RunningScript {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  if (proto === null || proto === Object.prototype) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.jsonReplacer === "function" &&
    typeof candidate.getDefaultTitle === "function" &&
    typeof candidate.recordHack === "function" &&
    typeof candidate.filename === "string" &&
    typeof candidate.server === "string" &&
    Array.isArray(candidate.args) &&
    candidate.dataMap instanceof Map &&
    candidate.dependencies instanceof Map &&
    typeof candidate.ramUsage === "number" &&
    Number.isFinite(candidate.ramUsage) &&
    candidate.ramUsage > 0 &&
    typeof candidate.threads === "number" &&
    Number.isInteger(candidate.threads) &&
    candidate.threads >= 1 &&
    typeof candidate.onlineRunningTime === "number" &&
    Number.isFinite(candidate.onlineRunningTime) &&
    candidate.onlineRunningTime > 0 &&
    typeof candidate.offlineRunningTime === "number" &&
    Number.isFinite(candidate.offlineRunningTime) &&
    candidate.offlineRunningTime >= 0 &&
    typeof candidate.temporary === "boolean"
  );
}

function isValidCodingContract(value: unknown): value is CodingContract {
  return (
    value instanceof CodingContract &&
    typeof value.fn === "string" &&
    value.fn.length > 0 &&
    typeof value.type === "string" &&
    value.type.length > 0
  );
}

function sanitizeArray<T>(raw: unknown, isValid: (item: unknown) => item is T): T[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  let allValid = true;
  for (let i = 0; i < raw.length; ++i) {
    if (!(i in raw) || !isValid(raw[i])) {
      allValid = false;
      break;
    }
  }
  if (allValid) {
    return raw as T[];
  }
  const sanitized: T[] = [];
  for (let i = 0; i < raw.length; ++i) {
    if (i in raw) {
      const item: unknown = raw[i];
      if (isValid(item)) {
        sanitized.push(item);
      }
    }
  }
  return sanitized;
}

function sanitizeScriptsMap(raw: unknown, serverHostname: string): JSONMap<ScriptFilePath, Script> {
  if (!(raw instanceof Map)) {
    return new JSONMap<ScriptFilePath, Script>();
  }
  const entriesMap: Map<unknown, unknown> = raw;
  let allValid = raw instanceof JSONMap;
  for (const [k, v] of entriesMap) {
    if (typeof k !== "string" || !(v instanceof Script)) {
      allValid = false;
      continue;
    }
    if (typeof v.filename !== "string" || v.filename.length === 0) {
      v.filename = k as ScriptFilePath;
    }
    if (typeof v.code !== "string") {
      v.code = "";
    }
    if (typeof v.server !== "string" || v.server.length === 0) {
      v.server = serverHostname;
    }
  }
  if (allValid) {
    return entriesMap as JSONMap<ScriptFilePath, Script>;
  }
  const sanitized = new JSONMap<ScriptFilePath, Script>();
  for (const [k, v] of entriesMap) {
    if (typeof k === "string" && v instanceof Script) {
      sanitized.set(k as ScriptFilePath, v);
    }
  }
  return sanitized;
}

function sanitizeTextFilesMap(raw: unknown): JSONMap<TextFilePath, TextFile> {
  if (!(raw instanceof Map)) {
    return new JSONMap<TextFilePath, TextFile>();
  }
  const entriesMap: Map<unknown, unknown> = raw;
  let allValid = raw instanceof JSONMap;
  for (const [k, v] of entriesMap) {
    if (typeof k !== "string" || !(v instanceof TextFile)) {
      allValid = false;
      continue;
    }
    if (typeof v.filename !== "string" || v.filename.length === 0) {
      v.filename = k as TextFilePath;
    }
    if (typeof v.text !== "string") {
      v.text = "";
    }
  }
  if (allValid) {
    return entriesMap as JSONMap<TextFilePath, TextFile>;
  }
  const sanitized = new JSONMap<TextFilePath, TextFile>();
  for (const [k, v] of entriesMap) {
    if (typeof k === "string" && v instanceof TextFile) {
      sanitized.set(k as TextFilePath, v);
    }
  }
  return sanitized;
}

function ensureUniqueLegacyFilePath<T extends ScriptFilePath | TextFilePath>(
  existingMap: Map<T, unknown>,
  candidatePath: T,
): T {
  if (!existingMap.has(candidatePath)) {
    return candidatePath;
  }
  const lastSlash = candidatePath.lastIndexOf("/");
  const dotIdx = candidatePath.lastIndexOf(".");
  const hasExt = dotIdx > lastSlash;
  const base = hasExt ? candidatePath.slice(0, dotIdx) : candidatePath;
  const ext = hasExt ? candidatePath.slice(dotIdx) : "";
  let suffix = 1;
  let uniquePath = `${base}-${suffix}${ext}` as T;
  while (existingMap.has(uniquePath)) {
    suffix += 1;
    uniquePath = `${base}-${suffix}${ext}` as T;
  }
  return uniquePath;
}

function migrateLegacyScripts(
  rawScripts: unknown,
  newDirectory: Directory,
  serverHostname: string,
): { scripts: JSONMap<ScriptFilePath, Script>; invalidScriptCount: number } {
  const oldScripts: unknown[] = Array.isArray(rawScripts)
    ? rawScripts
    : rawScripts instanceof Map
    ? [...(rawScripts as Map<unknown, unknown>).values()]
    : [];
  const scripts = new JSONMap<ScriptFilePath, Script>();
  let invalidScriptCount = 0;
  // In case somehow there are previously valid filenames that can't be sanitized, they will go in a new directory with a note.
  for (const entry of oldScripts) {
    if (!(entry instanceof Script)) {
      continue;
    }
    if (typeof entry.code !== "string") {
      entry.code = "";
    }
    if (typeof entry.server !== "string" || entry.server.length === 0) {
      entry.server = serverHostname;
    }
    const rawFilename = typeof entry.filename === "string" ? entry.filename : "";
    let candidateFilename = rawFilename;
    // We're about to do type validation on the filename anyway.
    if (candidateFilename.endsWith(".ns")) {
      candidateFilename = candidateFilename + ".js";
    }
    let newFilePath = resolveScriptFilePath(candidateFilename);
    if (!newFilePath) {
      do {
        newFilePath = `${newDirectory}script${++invalidScriptCount}.js` as ScriptFilePath;
      } while (scripts.has(newFilePath));
      entry.content = `// Original path: ${candidateFilename}. Path was no longer valid\n` + entry.content;
    } else {
      newFilePath = ensureUniqueLegacyFilePath(scripts, newFilePath);
    }
    entry.filename = newFilePath;
    scripts.set(newFilePath, entry);
  }
  return { scripts, invalidScriptCount };
}

function serializeFileMetadata(metadata: FileMetadata | null | undefined): IReviverValue | null | undefined {
  if (metadata == null) {
    return metadata;
  }
  return {
    ctor: "FileMetadata",
    data: {
      atime: metadata.atime,
      mtime: metadata.mtime,
      btime: metadata.btime,
    },
  };
}

/** Abstract Base Class for any Server object */
export abstract class BaseServer implements IServer {
  // Coding Contract files on this server
  contracts: CodingContract[] = [];

  // How many CPU cores this server has.
  cpuCores = 1;

  // Flag indicating whether the FTP port is open
  ftpPortOpen = false;

  // Flag indicating whether player has admin/root access to this server
  hasAdminRights = false;

  // Hostname. Must be unique
  hostname: ServerName = "";

  // Flag indicating whether HTTP Port is open
  httpPortOpen = false;

  // IP Address. Must be unique
  ip = "1.1.1.1" as IPAddress;

  // Flag indicating whether player is currently connected to this server
  isConnectedTo = false;

  // RAM (GB) available on this server
  maxRam = 0;

  // Message files AND Literature files on this Server
  messages: (MessageFilename | LiteratureName)[] = [];

  // Name of company/faction/etc. that this server belongs to.
  // Optional, not applicable to all Servers (e.g., pserver, hacknet server, and dnet server)
  organizationName = "";

  // Programs on this servers. Contains only the names of the programs
  // CompletedProgramNames are all typechecked as valid paths in Program constructor
  programs: (ProgramFilePath | CompletedProgramName)[] = [];

  // RAM (GB) used. i.e. unavailable RAM
  ramUsed = 0;

  // RunningScript files on this server. Keyed first by name/args, then by PID.
  runningScriptMap = new Map<ScriptKey, Map<number, RunningScript>>();

  // RunningScript files loaded from the savegame. Only stored here temporarily,
  // this field is undef while the game is running.
  savedScripts: RunningScript[] | undefined = undefined;

  // Script files on this Server
  scripts = new JSONMap<ScriptFilePath, Script>();

  // Contains the hostnames of all servers that are immediately
  // reachable from this one
  serversOnNetwork: string[] = [];

  // Flag indicating whether SMTP Port is open
  smtpPortOpen = false;

  // Flag indicating whether SQL Port is open
  sqlPortOpen = false;

  // Flag indicating whether the SSH Port is open
  sshPortOpen = false;

  // Text files on this server
  textFiles = new JSONMap<TextFilePath, TextFile>();

  // Flag indicating whether this is a server owned by the player (e.g., home, cloud servers, hacknet servers)
  purchasedByPlayer = false;

  // Optional, listed just so they can be accessed on a BaseServer. These will be undefined for HacknetServers.
  backdoorInstalled?: boolean;
  baseDifficulty?: number;
  hackDifficulty?: number;
  minDifficulty?: number;
  moneyAvailable?: number;
  moneyMax?: number;
  numOpenPortsRequired?: number;
  openPortCount?: number;
  requiredHackingSkill?: number;
  serverGrowth?: number;
  isHacknetServer?: boolean;

  constructor(params: BaseServerConstructorParams = { hostname: "", ip: createRandomIp() }) {
    this.ip = params.ip ? params.ip : createRandomIp();

    this.hostname = params.hostname ?? "";
    this.organizationName = params.organizationName != null ? params.organizationName : "";
    this.isConnectedTo = params.isConnectedTo != null ? params.isConnectedTo : false;

    //Access information
    this.hasAdminRights = params.adminRights != null ? params.adminRights : false;
  }

  addContract(contract: CodingContract): void {
    this.contracts.push(contract);
  }

  getContract(contractName: string): CodingContract | null {
    for (const contract of this.contracts) {
      if (contract.fn === contractName) {
        return contract;
      }
    }
    return null;
  }

  /** Get a TextFile or Script depending on the input path type. */
  getContentFile(path: ContentFilePath): ContentFile | null {
    return (hasTextExtension(path) ? this.textFiles.get(path) : this.scripts.get(path)) ?? null;
  }

  /** Returns boolean indicating whether the given script is running on this server */
  isRunning(path: ScriptFilePath): boolean {
    const pattern = matchScriptPathExact(lodash.escapeRegExp(path));
    for (const k of this.runningScriptMap.keys()) {
      if (pattern.test(k)) {
        return true;
      }
    }

    return false;
  }

  removeContract(contract: CodingContract | string): void {
    const index = this.contracts.findIndex((c) => c.fn === (typeof contract === "string" ? contract : contract.fn));
    if (index > -1) this.contracts.splice(index, 1);
  }

  /**
   * Remove a file from the server
   * @param path Name of file to be deleted
   * @returns {IReturnStatus} Return status object indicating whether or not file was deleted
   */
  removeFile(path: FilePath): IReturnStatus {
    if (hasTextExtension(path)) {
      const textFile = this.textFiles.get(path);
      if (!textFile) return { res: false, msg: `Text file ${path} not found.` };
      this.textFiles.delete(path);
      return { res: true };
    }
    if (hasScriptExtension(path)) {
      const script = this.scripts.get(path);
      if (!script) return { res: false, msg: `Script ${path} not found.` };
      if (this.isRunning(path)) return { res: false, msg: "Cannot delete a script that is currently running!" };
      script.invalidateModule();
      this.scripts.delete(path);
      return { res: true };
    }
    if (hasProgramExtension(path)) {
      const programIndex = this.programs.findIndex((program) => program === path);
      if (programIndex === -1) return { res: false, msg: `Program ${path} does not exist` };
      this.programs.splice(programIndex, 1);
      return { res: true };
    }
    if (path.endsWith(".lit")) {
      const litIndex = this.messages.findIndex((lit) => lit === path);
      if (litIndex === -1) return { res: false, msg: `Literature file ${path} does not exist` };
      this.messages.splice(litIndex, 1);
      return { res: true };
    }
    if (path.endsWith(".cct")) {
      const contractIndex = this.contracts.findIndex((contracts) => contracts.fn === path);
      if (contractIndex === -1) return { res: false, msg: `Contract file ${path} does not exist` };
      this.contracts.splice(contractIndex, 1);
      return { res: true };
    }

    return { res: false, msg: `Unhandled file extension on file path ${path}` };
  }

  /**
   * Called when a script is run on this server.
   * All this function does is add a RunningScript object to the
   * `runningScripts` array. It does NOT check whether the script actually can
   * be run.
   */
  runScript(script: RunningScript): void {
    const key = scriptKey(script.filename, script.args);
    let byPid = this.runningScriptMap.get(key);
    if (!byPid) {
      byPid = new Map();
      this.runningScriptMap.set(key, byPid);
    }
    byPid.set(script.pid, script);
  }

  setMaxRam(ram: number): void {
    this.maxRam = ram;
  }

  updateRamUsed(ram: number): void {
    this.ramUsed = roundToTwo(clampNumber(ram, 0, this.maxRam));
  }

  pushProgram(program: ProgramFilePath | CompletedProgramName): void {
    // Remove all partially created program files when acquiring a completed program
    if (!program.endsWith("%-INC")) {
      const partialPrefix = `${program}-`;
      for (let i = this.programs.length - 1; i >= 0; --i) {
        const existing = this.programs[i];
        if (existing.startsWith(partialPrefix) && existing.endsWith("%-INC")) {
          this.programs.splice(i, 1);
        }
      }
    }
    if (this.programs.includes(program)) return;

    this.programs.push(program);
  }

  /**
   * Write to a script file
   * Overwrites existing files. Creates new files if the script does not exist.
   */
  writeToScriptFile(filename: ScriptFilePath, code: string): writeResult {
    // Check if the script already exists, and overwrite it if it does
    const script = this.scripts.get(filename);
    if (script) {
      // content setter handles module invalidation
      script.content = code;
      return { overwritten: true };
    }

    // Otherwise, create a new script
    const newScript = new Script(filename, code, this.hostname);
    this.scripts.set(filename, newScript);
    return { overwritten: false };
  }

  // Write to a text file
  // Overwrites existing files. Creates new files if the text file does not exist
  writeToTextFile(textPath: TextFilePath, txt: string): writeResult {
    // Check if the text file already exists, and overwrite if it does
    const existingFile = this.textFiles.get(textPath);
    // overWrite if already exists
    if (existingFile) {
      existingFile.content = txt;
      return { overwritten: true };
    }

    // Otherwise create a new text file
    const newFile = new TextFile(textPath, txt);
    this.textFiles.set(textPath, newFile);
    return { overwritten: false };
  }

  /** Write to a Script or TextFile */
  writeToContentFile(path: ContentFilePath, content: string): writeResult {
    if (hasTextExtension(path)) return this.writeToTextFile(path, content);
    return this.writeToScriptFile(path, content);
  }

  abstract jsonReplacer(excludeRunningScripts?: boolean): IReviverValue;

  // Serialize the current object to a JSON save state
  // Called by subclasses, not stringify.
  toJSONBase(
    ctorName: string,
    keys: readonly string[],
    excludeRunningScripts = Settings.ExcludeRunningScriptsFromSave,
  ): IReviverValue {
    // Pre-serialize all nested JsonableClass containers (contracts, scripts, textFiles,
    // runningScripts) so saveAllServers() can call JSON.stringify without a custom Replacer.
    const result = Generic_toJSON(ctorName, this, keys);
    assertObject(result.data);

    if (this.contracts.length === 0) {
      result.data.contracts = [];
    } else {
      const contracts: IReviverValue[] = [];
      for (let i = 0; i < this.contracts.length; ++i) {
        contracts.push({ ctor: "CodingContract", data: { ...this.contracts[i] } });
      }
      result.data.contracts = contracts;
    }

    if (this.scripts.size === 0) {
      result.data.scripts = { ctor: "JSONMap", data: [] };
    } else {
      const scriptEntries: [ScriptFilePath, IReviverValue][] = [];
      for (const [path, script] of this.scripts) {
        scriptEntries.push([
          path,
          {
            ctor: "Script",
            data: {
              code: script.code,
              filename: script.filename,
              server: script.server,
              metadata: serializeFileMetadata(script.metadata),
            },
          },
        ]);
      }
      result.data.scripts = { ctor: "JSONMap", data: scriptEntries };
    }

    if (this.textFiles.size === 0) {
      result.data.textFiles = { ctor: "JSONMap", data: [] };
    } else {
      const textFileEntries: [TextFilePath, IReviverValue][] = [];
      for (const [path, textFile] of this.textFiles) {
        textFileEntries.push([
          path,
          {
            ctor: "TextFile",
            data: {
              ...textFile,
              metadata: serializeFileMetadata(textFile.metadata),
            },
          },
        ]);
      }
      result.data.textFiles = { ctor: "JSONMap", data: textFileEntries };
    }

    // RunningScripts are stored as a simple array, both for backward compatibility,
    // compactness, and ease of filtering them here.
    if (excludeRunningScripts) {
      result.data.runningScripts = [];
      return result;
    }

    const rsArray: IReviverValue[] = [];
    for (const byPid of this.runningScriptMap.values()) {
      for (const rs of byPid.values()) {
        if (!rs.temporary) {
          rsArray.push(rs.jsonReplacer());
        }
      }
    }
    result.data.runningScripts = rsArray;
    return result;
  }

  // Initializes a Server Object from a JSON save state
  // Called by subclasses, not Reviver.
  static fromJSONBase<T extends BaseServer>(value: IReviverValue, ctor: new () => T, keys: readonly string[]): T {
    assertObject(value.data);
    const data = value.data;
    const server = new ctor();
    const defaultMaxRam = server.maxRam;
    const defaultIp = server.ip;
    const target = server as unknown as Record<string, unknown>;
    for (const key of keys) {
      if (FORBIDDEN_REVIVER_KEYS.has(key) || !Object.hasOwn(server, key) || !Object.hasOwn(data, key)) {
        continue;
      }
      const defaultVal = target[key];
      if (typeof defaultVal === "function") {
        continue;
      }
      const val = data[key];
      if (val === undefined) {
        continue;
      }
      if (typeof defaultVal === "boolean") {
        if (typeof val === "boolean") {
          target[key] = val;
        }
      } else if (typeof defaultVal === "string") {
        if (typeof val === "string") {
          target[key] = val;
        }
      } else if (typeof defaultVal === "number") {
        if (typeof val === "number" && Number.isFinite(val)) {
          target[key] = val;
        }
      } else {
        target[key] = val;
      }
    }

    if (!server.ip) {
      server.ip = defaultIp;
    }
    if (server.maxRam < 0) {
      server.maxRam = defaultMaxRam;
    }
    if (server.cpuCores < 1) {
      server.cpuCores = 1;
    }
    if (!(server.runningScriptMap instanceof Map)) {
      server.runningScriptMap = new Map();
    }

    if (Object.hasOwn(data, "runningScripts") && Array.isArray(data.runningScripts)) {
      server.savedScripts = data.runningScripts.filter(isRunningScriptInstance);
    }

    server.contracts = sanitizeArray(server.contracts, isValidCodingContract);
    server.programs = sanitizeArray(
      server.programs,
      (p: unknown): p is ProgramFilePath | CompletedProgramName => typeof p === "string",
    );
    server.serversOnNetwork = sanitizeArray(
      server.serversOnNetwork,
      (s: unknown): s is string => typeof s === "string",
    );

    // Remove duplicate .lit and .msg files, preserve pre-v0.56.1 Message objects as filenames, and drop invalid entries.
    const rawMessages: unknown = server.messages;
    if (!Array.isArray(rawMessages)) {
      server.messages = [];
    } else {
      const seenMessages = new Set<string>();
      const sanitizedMessages: (MessageFilename | LiteratureName)[] = [];
      let hasDuplicates = false;
      let hasInvalid = false;
      let hasLegacyMessageObject = false;
      for (let i = 0; i < rawMessages.length; ++i) {
        if (!(i in rawMessages)) {
          hasInvalid = true;
          continue;
        }
        const entry: unknown = rawMessages[i];
        let messageFilename: string | null = null;
        if (typeof entry === "string") {
          messageFilename = entry;
        } else if (
          isPlainObject(entry) &&
          Object.hasOwn(entry, "filename") &&
          typeof entry.filename === "string" &&
          entry.filename.length > 0
        ) {
          messageFilename = entry.filename;
          hasLegacyMessageObject = true;
        }
        if (messageFilename === null) {
          hasInvalid = true;
          continue;
        }
        if (seenMessages.has(messageFilename)) {
          hasDuplicates = true;
          continue;
        }
        seenMessages.add(messageFilename);
        sanitizedMessages.push(messageFilename as MessageFilename | LiteratureName);
      }
      if (hasDuplicates) {
        console.warn("Found duplicate messages in ", server.messages);
      }
      if (hasDuplicates || hasInvalid || hasLegacyMessageObject) {
        server.messages = sanitizedMessages;
      }
    }

    // If textFiles is not an array, we've already done the 2.3 migration to textFiles and scripts as maps + path changes.
    const rawTextFiles: unknown = server.textFiles;
    if (!Array.isArray(rawTextFiles)) {
      server.textFiles = sanitizeTextFilesMap(rawTextFiles);
      if (Array.isArray(server.scripts)) {
        const newDirectory = resolveDirectory("v2.3FileChanges/") as Directory;
        const { scripts, invalidScriptCount } = migrateLegacyScripts(server.scripts, newDirectory, server.hostname);
        server.scripts = scripts;
        if (invalidScriptCount) {
          server.savedScripts = [];
        }
      } else {
        server.scripts = sanitizeScriptsMap(server.scripts, server.hostname);
      }
      return server;
    }

    // Migrate to using maps for scripts and textfiles. This is done here, directly at load, instead of the
    // usual upgrade logic, for two reasons:
    // 1) Our utility functions depend on it, so the upgrade logic itself needs the data to be in maps, even the logic
    //    written earlier than 2.3!
    // 2) If the upgrade logic throws, and then you soft-reset at the recovery screen (or maybe don't even see the
    //    recovery screen), you can end up with a "migrated" save that still has arrays.
    const newDirectory = resolveDirectory("v2.3FileChanges/") as Directory;
    // There was a brief dev window where Server.scripts was already a map but the filepath changes weren't in yet.
    // Thus, we can't skip this logic just because it's already a map.
    const { scripts, invalidScriptCount } = migrateLegacyScripts(server.scripts, newDirectory, server.hostname);
    server.scripts = scripts;
    let invalidTextCount = 0;

    server.textFiles = new JSONMap();
    for (const entry of rawTextFiles) {
      if (!(entry instanceof TextFile)) {
        continue;
      }
      const textFile = entry as TextFile & { fn?: unknown };
      if (typeof textFile.text !== "string") {
        textFile.text = "";
      }
      const rawOldName =
        typeof textFile.fn === "string" ? textFile.fn : typeof textFile.filename === "string" ? textFile.filename : "";
      delete textFile.fn;

      let newFilePath = resolveTextFilePath(rawOldName);
      if (!newFilePath) {
        do {
          newFilePath = `${newDirectory}text${++invalidTextCount}.txt` as TextFilePath;
        } while (server.textFiles.has(newFilePath));
        textFile.content = `// Original path: ${rawOldName}. Path was no longer valid\n` + textFile.content;
      } else {
        newFilePath = ensureUniqueLegacyFilePath(server.textFiles, newFilePath);
      }
      textFile.filename = newFilePath;
      server.textFiles.set(newFilePath, textFile);
    }
    if (invalidScriptCount || invalidTextCount) {
      // If we had to migrate names, don't run scripts for this server.
      server.savedScripts = [];
    }
    return server;
  }

  // Customize a prune list for a subclass.
  static getIncludedKeys<T extends BaseServer>(ctor: new () => T): readonly string[] {
    return getKeyList(ctor, { removedKeys: EXCLUDED_SERVER_KEYS });
  }
}
