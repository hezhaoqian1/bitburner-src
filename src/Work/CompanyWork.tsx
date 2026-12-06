import React from "react";
import { type IReviverValue, Generic_fromJSON } from "../utils/JSONReviver";
import { makeSerializable } from "../utils/GenericReviver";
import { Player } from "@player";
import { PlayerBaseWork, WorkType, sanitizePlayerBaseWork } from "./Work";
import { influenceStockThroughCompanyWork } from "../StockMarket/PlayerInfluencing";
import { CompanyName, JobName } from "@enums";
import { calculateCompanyWorkStats } from "./Formulas";
import { Companies } from "../Company/Companies";
import { applyWorkStats, scaleWorkStats, WorkStats } from "./WorkStats";
import { Company } from "../Company/Company";
import { dialogBoxCreate } from "../ui/React/DialogBox";
import { Reputation } from "../ui/React/Reputation";
import { CompanyPositions } from "../Company/CompanyPositions";
import { isMember } from "../utils/EnumHelper";
import { isObject } from "../utils/TypeAssertion";
import { invalidWork } from "./InvalidWork";

interface CompanyWorkParams {
  companyName: CompanyName;
  singularity: boolean;
}

export const isCompanyWork = (w: PlayerBaseWork | null): w is CompanyWork => w !== null && w.type === WorkType.COMPANY;

export class CompanyWork extends PlayerBaseWork {
  companyName: CompanyName;
  constructor(params?: CompanyWorkParams) {
    super(WorkType.COMPANY, params?.singularity ?? false);
    this.companyName = params?.companyName ?? CompanyName.NoodleBar;
  }

  getCompany(): Company {
    return Companies[this.companyName];
  }

  getGainRates(job: JobName): WorkStats {
    const focusBonus = CompanyPositions[job].isPartTime ? 1 : Player.focusPenalty();
    const company = this.getCompany();
    return scaleWorkStats(calculateCompanyWorkStats(Player, company, CompanyPositions[job], company.favor), focusBonus);
  }

  process(cycles: number): boolean {
    if (!Number.isFinite(cycles) || cycles <= 0) {
      return false;
    }
    if (!Number.isFinite(this.cyclesWorked) || this.cyclesWorked < 0) {
      this.cyclesWorked = 0;
    }
    this.cyclesWorked = Math.min(Number.MAX_SAFE_INTEGER, this.cyclesWorked + cycles);
    const company = this.getCompany();
    const job = Player.jobs[this.companyName];
    if (!job) return true;
    const gains = this.getGainRates(job);
    applyWorkStats(Player, gains, cycles, "work");
    if (!Number.isFinite(company.playerReputation)) {
      company.playerReputation = 0;
    }
    const repGain = gains.reputation * cycles;
    if (!Number.isNaN(repGain) && repGain > 0) {
      company.playerReputation = Math.min(
        Number.MAX_VALUE,
        company.playerReputation + Math.min(Number.MAX_VALUE, repGain),
      );
    }
    influenceStockThroughCompanyWork(company, gains.reputation, cycles);
    return false;
  }
  finish(__cancelled: boolean, suppressDialog?: boolean): void {
    if (!this.singularity && !suppressDialog) {
      dialogBoxCreate(
        <>
          You finished working for {this.companyName}
          <br />
          You have <Reputation reputation={this.getCompany().playerReputation} /> reputation with them.
        </>,
      );
    }
    this.resolveNextCompletion();
  }

  APICopy() {
    return {
      type: WorkType.COMPANY as const,
      cyclesWorked: this.cyclesWorked,
      companyName: this.companyName,
      nextCompletion: this.nextCompletion,
    };
  }

  /** Custom load handling */
  static jsonReviver(value: IReviverValue): CompanyWork {
    if (!isObject(value.data)) return invalidWork();
    const work = Generic_fromJSON(CompanyWork, value.data, CompanyWork.includedKeys);
    if (!isMember("CompanyName", work.companyName)) return invalidWork();
    sanitizePlayerBaseWork(work, WorkType.COMPANY, false);
    return work;
  }

  static includedKeys = makeSerializable("CompanyWork", CompanyWork);
}
