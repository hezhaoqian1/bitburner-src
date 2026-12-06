import type { BaseServer } from "../Server/BaseServer";
import { calculateRamUsage, type RamUsageEntry } from "./RamCalculations";
import type { LoadedModule, ScriptURL } from "./LoadedModule";
import { makeSerializable } from "../utils/GenericReviver";
import { Generic_fromJSON, type IReviverValue, isReviverObject } from "../utils/JSONReviver";
import { roundToTwo } from "../utils/helpers/roundToTwo";
import { RamCostConstants } from "../Netscript/RamCostGenerator";
import type { ScriptFilePath } from "../Paths/ScriptFilePath";
import { ContentFile } from "../Paths/ContentFile";
import { FileMetadata } from "../Paths/FileMetadata";

/** A script file as a file on a server.
 * For the execution of a script, see RunningScript and WorkerScript */
export class Script extends ContentFile {
  code: string;
  filename: ScriptFilePath;
  server: string;

  // Ram calculation, only exists after first poll of ram cost after updating
  ramUsage: number | null = null;
  ramUsageEntries: RamUsageEntry[] = [];
  ramCalculationError: string | null = null;

  // Runtime data that only exists when the script has been initiated. Cleared when script or a dependency script is updated.
  mod: LoadedModule | null = null;
  /** Scripts that directly import this one. Stored so we can invalidate these dependent scripts when this one is invalidated. */
  dependents = new Set<Script>();
  /**
   * Scripts that we directly or indirectly import, including ourselves.
   * Stored only so RunningScript can use it, to translate urls in error messages.
   * Because RunningScript uses the reference directly (to reduce object copies), it must be immutable.
   */
  dependencies = new Map<ScriptURL, Script>();

  get content() {
    if (!(this.metadata instanceof FileMetadata)) {
      this.metadata = new FileMetadata();
    }
    this.metadata.read();
    return this.code;
  }
  set content(newCode: string) {
    if (!(this.metadata instanceof FileMetadata)) {
      this.metadata = new FileMetadata();
    }
    this.metadata.edit();
    if (this.code === newCode) return;
    this.code = newCode;
    this.invalidateModule();
  }

  constructor(filename = "default.js" as ScriptFilePath, code = "", server = "") {
    super();
    this.filename = filename;
    this.code = code;
    this.server = server; // hostname of server this script is on
  }

  /** Invalidates the current script module and related data, e.g. when modifying the file. */
  invalidateModule(): void {
    // Always clear ram usage
    this.ramUsage = null;
    this.ramUsageEntries.length = 0;
    this.ramCalculationError = null;
    this.mod = null;
    // Clear dependency graph links even if mod was already null (e.g., after a failed compile).
    // Replace dependencies instead of mutating so existing RunningScripts keep an immutable copy.
    if (this.dependencies.size > 0) {
      this.dependencies = new Map();
    }
    if (this.dependents.size === 0) return;
    // Snapshot and clear dependents before recursing to guarantee cycle-safe termination.
    const dependents = Array.from(this.dependents);
    this.dependents.clear();
    for (const dependent of dependents) dependent.invalidateModule();
  }

  /** Gets the ram usage, while also attempting to update it if it's currently null */
  getRamUsage(otherScripts: Map<ScriptFilePath, Script>): number | null {
    if (this.ramUsage) return this.ramUsage;
    this.updateRamUsage(otherScripts);
    return this.ramUsage;
  }

  /**
   * Calculates and updates the script's RAM usage based on its code
   * @param {Script[]} otherScripts - Other scripts on the server. Used to process imports
   */
  updateRamUsage(otherScripts: Map<ScriptFilePath, Script>): void {
    const ramCalc = calculateRamUsage(this.code, this.filename, this.server, otherScripts);
    if (ramCalc.cost && ramCalc.cost >= RamCostConstants.Base) {
      this.ramUsage = roundToTwo(ramCalc.cost);
      this.ramUsageEntries = ramCalc.entries;
      this.ramCalculationError = null;
      return;
    }

    this.ramUsage = null;
    this.ramCalculationError = ramCalc.errorMessage ?? null;
  }

  /** Remove script from server. Fails if the provided server isn't the server for this script. */
  deleteFromServer(server: BaseServer): boolean {
    if (this.server !== server.hostname || server.isRunning(this.filename)) return false;
    this.invalidateModule();
    server.scripts.delete(this.filename);
    return true;
  }

  static jsonReviver(value: IReviverValue): Script {
    if (!isReviverObject(value.data)) {
      return null as unknown as Script;
    }
    const script = Generic_fromJSON(Script, value.data, Script.includedKeys);
    if (typeof script.code !== "string") {
      script.code = "";
    }
    if (typeof script.filename !== "string") {
      script.filename = "" as ScriptFilePath;
    }
    if (typeof script.server !== "string") {
      script.server = "";
    }
    if (!(script.metadata instanceof FileMetadata)) {
      script.metadata = new FileMetadata();
    }
    return script;
  }

  /** The keys that are relevant in a save file */
  static includedKeys = ["code", "filename", "server", "metadata"] as const;
}

makeSerializable("Script", Script);
