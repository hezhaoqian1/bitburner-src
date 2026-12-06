import { dialogBoxCreate } from "../ui/React/DialogBox";
import { makeSerializable } from "../utils/GenericReviver";
import { Generic_fromJSON, type IReviverValue } from "../utils/JSONReviver";
import { isMember } from "../utils/EnumHelper";
import { isObject } from "../utils/TypeAssertion";
import { CompletedProgramName } from "@enums";
import { CONSTANTS } from "../Constants";
import { Player } from "@player";
import { Programs } from "../Programs/Programs";
import { PlayerBaseWork, WorkType, sanitizeNonNegativeWorkNumber, sanitizePlayerBaseWork } from "./Work";
import { invalidWork } from "./InvalidWork";
import { Program } from "../Programs/Program";
import { calculateIntelligenceBonus } from "../PersonObjects/formulas/intelligence";
import { asProgramFilePath } from "../Paths/ProgramFilePath";

export const isCreateProgramWork = (w: PlayerBaseWork | null): w is CreateProgramWork =>
  w !== null && w.type === WorkType.CREATE_PROGRAM;

const PORT_OPENER_NS_METHOD: Partial<Record<CompletedProgramName, string>> = {
  [CompletedProgramName.bruteSsh]: "brutessh",
  [CompletedProgramName.ftpCrack]: "ftpcrack",
  [CompletedProgramName.relaySmtp]: "relaysmtp",
  [CompletedProgramName.httpWorm]: "httpworm",
  [CompletedProgramName.sqlInject]: "sqlinject",
};

interface CreateProgramWorkParams {
  programName: CompletedProgramName;
  singularity: boolean;
}

export class CreateProgramWork extends PlayerBaseWork {
  programName: CompletedProgramName;
  // amount of effective work completed on the program (time boosted by skills).
  unitCompleted: number;
  unitRate: number;
  constructor(params?: CreateProgramWorkParams) {
    super(WorkType.CREATE_PROGRAM, params?.singularity ?? true);
    this.unitCompleted = 0;
    this.unitRate = 0;
    this.programName = params?.programName ?? CompletedProgramName.bruteSsh;

    if (params) {
      const programs = Player.getHomeComputer().programs;
      const prefix = `${this.programName}-`;
      let maxPercComplete = -1;
      for (let i = programs.length - 1; i >= 0; --i) {
        const programFile = programs[i];
        if (programFile.startsWith(prefix) && programFile.endsWith("%-INC")) {
          const res = programFile.split("-");
          if (res.length !== 3) {
            continue;
          }
          const percComplete = Number(res[1].slice(0, -1));
          if (!Number.isFinite(percComplete) || percComplete < 0 || percComplete >= 100) {
            continue;
          }
          if (percComplete > maxPercComplete) {
            maxPercComplete = percComplete;
          }
          programs.splice(i, 1);
        }
      }
      if (maxPercComplete >= 0) {
        this.unitCompleted = (maxPercComplete / 100) * this.unitNeeded();
      }
    }
  }

  unitNeeded(): number {
    return this.getProgram()?.create?.time ?? 0;
  }

  getProgram(): Program {
    return Programs[this.programName];
  }

  process(cycles: number): boolean {
    if (!Number.isFinite(cycles) || cycles <= 0) {
      return false;
    }
    if (!Number.isFinite(this.cyclesWorked) || this.cyclesWorked < 0) {
      this.cyclesWorked = 0;
    }
    if (!Number.isFinite(this.unitCompleted) || this.unitCompleted < 0) {
      this.unitCompleted = 0;
    }
    const focusBonus = Player.focusPenalty();
    //Higher hacking skill will allow you to create programs faster
    const rawReqLvl = this.getProgram()?.create?.level;
    const reqLvl = typeof rawReqLvl === "number" && Number.isFinite(rawReqLvl) && rawReqLvl > 0 ? rawReqLvl : 1;
    let skillMult = (Player.skills.hacking / reqLvl) * calculateIntelligenceBonus(Player.skills.intelligence, 3); //This should always be greater than 1;
    skillMult = 1 + (skillMult - 1) / 5; //The divider constant can be adjusted as necessary
    if (!Number.isFinite(skillMult) || skillMult < 0) {
      skillMult = 1;
    }
    skillMult *= focusBonus;
    //Skill multiplier directly applied to "time worked"
    const rawRate = CONSTANTS.MilliPerCycle * skillMult;
    this.unitRate = Number.isFinite(rawRate) && rawRate > 0 ? rawRate : 0;
    const needed = this.unitNeeded();
    let effectiveCycles = cycles;
    if (this.unitRate > 0 && Number.isFinite(needed)) {
      const remainingUnits = Math.max(0, needed - this.unitCompleted);
      const cyclesToComplete = Math.ceil(remainingUnits / this.unitRate);
      if (Number.isFinite(cyclesToComplete)) {
        effectiveCycles = Math.min(cycles, cyclesToComplete);
        // Handle 1-ULP IEEE-754 underflow when player had spare offline cycles:
        if (effectiveCycles < cycles && this.unitCompleted + this.unitRate * effectiveCycles < needed) {
          effectiveCycles += 1;
        }
      }
    }
    this.cyclesWorked = Math.min(Number.MAX_SAFE_INTEGER, this.cyclesWorked + effectiveCycles);
    const addedUnits = this.unitRate * effectiveCycles;
    if (Number.isFinite(addedUnits) && addedUnits > 0) {
      this.unitCompleted = Math.min(Number.MAX_VALUE, this.unitCompleted + addedUnits);
    } else if (!Number.isFinite(addedUnits) && this.unitRate > 0) {
      this.unitCompleted = Number.MAX_VALUE;
    }

    if (this.unitCompleted >= needed) {
      return true;
    }
    return false;
  }
  finish(cancelled: boolean, suppressDialog?: boolean): void {
    const programName = asProgramFilePath(this.programName);
    if (!cancelled) {
      //Complete case
      Player.gainIntelligenceExp(
        (CONSTANTS.IntelligenceProgramBaseExpGain * this.cyclesWorked * CONSTANTS.MilliPerCycle) / 1000,
      );
      if (!this.singularity && !suppressDialog) {
        const lines = [
          `You've finished creating ${programName}!`,
          "The new program can be found on your home computer.",
        ];
        const portOpenerMethod = PORT_OPENER_NS_METHOD[this.programName];
        if (portOpenerMethod) {
          lines.push(
            `To use it: 'connect <target>', run '${programName}', then 'NUKE.exe' (or call ns.${portOpenerMethod}(target) in scripts — keep it on 'home', no scp needed).`,
          );
        }
        dialogBoxCreate(lines.join("\n"));
      }

      Player.getHomeComputer().pushProgram(programName);
    } else if (!Player.getHomeComputer().programs.includes(programName)) {
      //Incomplete case
      const needed = this.unitNeeded();
      const rawPerc = Number.isFinite(needed) && needed > 0 ? (100 * this.unitCompleted) / needed : 0;
      const clampedPerc = Number.isFinite(rawPerc) ? Math.min(Math.max(rawPerc, 0), 99.99) : 0;
      const perc = clampedPerc.toFixed(2);
      const incompleteName = asProgramFilePath(programName + "-" + perc + "%-INC");
      Player.getHomeComputer().pushProgram(incompleteName);
    }
    this.resolveNextCompletion();
  }

  APICopy() {
    return {
      type: WorkType.CREATE_PROGRAM as const,
      cyclesWorked: this.cyclesWorked,
      programName: this.programName,
      nextCompletion: this.nextCompletion,
    };
  }

  /** Custom load handling */
  static jsonReviver(value: IReviverValue): CreateProgramWork {
    if (!isObject(value.data)) return invalidWork();
    const work = Generic_fromJSON(CreateProgramWork, value.data, CreateProgramWork.includedKeys);
    if (!isMember("CompletedProgramName", work.programName) || Programs[work.programName]?.create === null) {
      return invalidWork();
    }
    sanitizePlayerBaseWork(work, WorkType.CREATE_PROGRAM, true);
    work.unitCompleted = sanitizeNonNegativeWorkNumber(work.unitCompleted);
    work.unitRate = sanitizeNonNegativeWorkNumber(work.unitRate);
    return work;
  }

  static includedKeys = makeSerializable("CreateProgramWork", CreateProgramWork);
}
