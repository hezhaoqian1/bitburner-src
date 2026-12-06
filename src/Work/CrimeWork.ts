import { Player } from "@player";
import { CrimeType } from "@enums";
import { type IReviverValue, Generic_fromJSON } from "../utils/JSONReviver";
import { makeSerializable } from "../utils/GenericReviver";
import { Crime } from "../Crime/Crime";
import { CONSTANTS } from "../Constants";
import { determineCrimeSuccess } from "../Crime/CrimeHelpers";
import { Crimes } from "../Crime/Crimes";
import { dialogBoxCreate } from "../ui/React/DialogBox";
import {
  MAX_WORK_CYCLES,
  MAX_WORK_MS,
  PlayerBaseWork,
  WorkType,
  sanitizeNonNegativeWorkNumber,
  sanitizePlayerBaseWork,
} from "./Work";
import { scaleWorkStats, WorkStats } from "./WorkStats";
import { calculateCrimeWorkStats } from "./Formulas";
import { getEnumHelper } from "../utils/EnumHelper";
import { isObject } from "../utils/TypeAssertion";
import { invalidWork } from "./InvalidWork";

interface CrimeWorkParams {
  crimeType: CrimeType;
  singularity: boolean;
}

const MAX_CRIME_LOOP_ITERATIONS = 1_296_000;

export const isCrimeWork = (w: PlayerBaseWork | null): w is CrimeWork => w !== null && w.type === WorkType.CRIME;

export class CrimeWork extends PlayerBaseWork {
  crimeType: CrimeType;
  unitCompleted: number;

  constructor(params?: CrimeWorkParams) {
    super(WorkType.CRIME, params?.singularity ?? true);
    this.crimeType = params?.crimeType ?? CrimeType.shoplift;
    this.unitCompleted = 0;
  }

  getCrime(): Crime {
    return Crimes[this.crimeType];
  }

  process(cycles = 1): boolean {
    if (!Number.isFinite(cycles) || cycles <= 0) {
      return false;
    }
    /**
     * Crime work is processed in a loop. If the number of cycles is too large, the loop blocks the game engine for too
     * long. 12960000 is the number of cycles in 30 days (5 * 3600 * 24 * 30). On a very old machine, the loop takes
     * ~800-1000 ms to process the "shoplift" crime which is the fastest crime (faster crime = more iteration).
     */
    cycles = Math.min(cycles, MAX_WORK_CYCLES);
    const time = Object.values(Crimes).find((c) => c.type === this.crimeType)?.time ?? 0;
    if (!Number.isFinite(time) || time <= 0) {
      return false;
    }
    if (!Number.isFinite(this.unitCompleted) || this.unitCompleted < 0) {
      this.unitCompleted = 0;
    }
    this.cyclesWorked += cycles;
    this.unitCompleted += CONSTANTS.MilliPerCycle * cycles;
    if (!Number.isFinite(this.unitCompleted)) {
      this.unitCompleted = 0;
      return false;
    }
    const maxIterations = Math.min(MAX_CRIME_LOOP_ITERATIONS, Math.max(1, Math.ceil((MAX_WORK_MS + time) / time)));
    let iterations = 0;
    while (this.unitCompleted >= time && iterations < maxIterations) {
      const prevUnitCompleted = this.unitCompleted;
      this.commit();
      const nextUnitCompleted = prevUnitCompleted - time;
      iterations++;
      if (!Number.isFinite(nextUnitCompleted) || nextUnitCompleted >= prevUnitCompleted) {
        this.unitCompleted = 0;
        break;
      }
      this.unitCompleted = nextUnitCompleted;
    }
    if (this.unitCompleted >= time) {
      const remainder = this.unitCompleted % time;
      this.unitCompleted = Number.isFinite(remainder) && remainder >= 0 ? remainder : 0;
    }
    return false;
  }

  earnings(): WorkStats {
    return calculateCrimeWorkStats(Player, this.getCrime());
  }

  commit(): void {
    const crime = this.getCrime();
    if (crime == null) {
      dialogBoxCreate(
        `ERR: Unrecognized crime type (${this.crimeType}). This is probably a bug please contact the developer`,
      );
      return;
    }
    const focusBonus = Player.focusPenalty();
    // exp times 2 because were trying to maintain the same numbers as before the conversion
    // Technically the definition of Crimes should have the success numbers and failure should divide by 4
    let gains = scaleWorkStats(this.earnings(), focusBonus, false);
    let karma = crime.karma;
    const success = determineCrimeSuccess(crime.type);
    if (success) {
      Player.gainMoney(gains.money, "crime");
      Player.numPeopleKilled += crime.kills;
      Player.gainIntelligenceExp(gains.intExp);
    } else {
      gains = scaleWorkStats(gains, 0.25);
      karma /= 4;
    }
    Player.gainHackingExp(gains.hackExp);
    Player.gainStrengthExp(gains.strExp);
    Player.gainDefenseExp(gains.defExp);
    Player.gainDexterityExp(gains.dexExp);
    Player.gainAgilityExp(gains.agiExp);
    Player.gainCharismaExp(gains.chaExp);
    Player.karma -= karma * focusBonus;
    this.resolveNextCompletion();
  }

  APICopy() {
    return {
      type: WorkType.CRIME as const,
      cyclesWorked: this.cyclesWorked,
      crimeType: this.crimeType,
      nextCompletion: this.nextCompletion,
    };
  }

  /** Custom load handling */
  static jsonReviver(value: IReviverValue): CrimeWork {
    if (!isObject(value.data)) return invalidWork();
    const crimeWork = Generic_fromJSON(CrimeWork, value.data, CrimeWork.includedKeys);
    crimeWork.crimeType = getEnumHelper("CrimeType").getMember(crimeWork.crimeType, { alwaysMatch: true });
    sanitizePlayerBaseWork(crimeWork, WorkType.CRIME, true);
    crimeWork.unitCompleted = sanitizeNonNegativeWorkNumber(crimeWork.unitCompleted, MAX_WORK_MS);
    return crimeWork;
  }

  static includedKeys = makeSerializable("CrimeWork", CrimeWork);
}
