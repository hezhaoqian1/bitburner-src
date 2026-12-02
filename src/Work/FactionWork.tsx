import type { Faction } from "../Faction/Faction";

import React from "react";
import { PlayerBaseWork, WorkType, sanitizePlayerBaseWork } from "./Work";
import { type IReviverValue, Generic_fromJSON } from "../utils/JSONReviver";
import { makeSerializable } from "../utils/GenericReviver";
import { Player } from "@player";
import { FactionName, FactionWorkType } from "@enums";
import { Factions } from "../Faction/Factions";
import { applyWorkStats, scaleWorkStats, WorkStats } from "./WorkStats";
import { dialogBoxCreate } from "../ui/React/DialogBox";
import { Reputation } from "../ui/React/Reputation";
import { calculateFactionExp, calculateFactionRep } from "./Formulas";
import { getEnumHelper } from "../utils/EnumHelper";
import { isObject } from "../utils/TypeAssertion";
import { invalidWork } from "./InvalidWork";

interface FactionWorkParams {
  singularity: boolean;
  factionWorkType: FactionWorkType;
  faction: FactionName;
}

export const isFactionWork = (w: PlayerBaseWork | null): w is FactionWork => w !== null && w.type === WorkType.FACTION;

export class FactionWork extends PlayerBaseWork {
  factionWorkType: FactionWorkType;
  factionName: FactionName;

  constructor(params?: FactionWorkParams) {
    super(WorkType.FACTION, params?.singularity ?? true);
    this.factionWorkType = params?.factionWorkType ?? FactionWorkType.hacking;
    this.factionName = params?.faction ?? FactionName.Sector12;
  }

  getFaction(): Faction {
    return Factions[this.factionName];
  }

  getReputationRate(): number {
    const focusBonus = Player.focusPenalty();
    return calculateFactionRep(Player, this.factionWorkType, this.getFaction().favor) * focusBonus;
  }

  getExpRates(): WorkStats {
    const focusBonus = Player.focusPenalty();
    const rate = calculateFactionExp(Player, this.factionWorkType);
    return scaleWorkStats(rate, focusBonus, false);
  }

  process(cycles: number): boolean {
    if (this.factionName === Player.gang?.facName) {
      if (Player.currentWork === this) {
        Player.finishWork(true, true);
      }
      return false;
    }
    if (!Number.isFinite(cycles) || cycles <= 0) {
      return false;
    }
    if (!Number.isFinite(this.cyclesWorked) || this.cyclesWorked < 0) {
      this.cyclesWorked = 0;
    }
    this.cyclesWorked = Math.min(Number.MAX_SAFE_INTEGER, this.cyclesWorked + cycles);
    const faction = this.getFaction();
    if (!Number.isFinite(faction.playerReputation)) {
      faction.playerReputation = 0;
    }
    const repGain = this.getReputationRate() * cycles;
    if (!Number.isNaN(repGain) && repGain > 0) {
      faction.playerReputation = Math.min(
        Number.MAX_VALUE,
        faction.playerReputation + Math.min(Number.MAX_VALUE, repGain),
      );
    }

    const rate = this.getExpRates();
    applyWorkStats(Player, rate, cycles, "class");

    return false;
  }

  finish(__cancelled: boolean, suppressDialog?: boolean): void {
    if (!this.singularity && !suppressDialog) {
      dialogBoxCreate(
        <>
          You worked for {this.getFaction().name}.
          <br />
          They now have a total of <Reputation reputation={this.getFaction().playerReputation} /> reputation.
        </>,
      );
    }
    this.resolveNextCompletion();
  }

  APICopy() {
    return {
      type: WorkType.FACTION as const,
      cyclesWorked: this.cyclesWorked,
      factionWorkType: this.factionWorkType,
      factionName: this.factionName,
      nextCompletion: this.nextCompletion,
    };
  }

  /** Custom load handling */
  static jsonReviver(value: IReviverValue): FactionWork {
    if (!isObject(value.data)) {
      return invalidWork();
    }
    const resolvedFaction = getEnumHelper("FactionName").getMember(value.data.factionName, { fuzzy: true });
    if (!resolvedFaction || !Object.hasOwn(Factions, resolvedFaction)) {
      return invalidWork();
    }
    const factionInfo = Factions[resolvedFaction].getInfo();
    if (!factionInfo.offersWork()) {
      return invalidWork();
    }
    const factionWork = Generic_fromJSON(FactionWork, value.data, FactionWork.includedKeys);
    factionWork.factionName = resolvedFaction;
    const resolvedWorkType = getEnumHelper("FactionWorkType").getMember(factionWork.factionWorkType, { fuzzy: true });
    const isOffered =
      (resolvedWorkType === FactionWorkType.hacking && factionInfo.offerHackingWork) ||
      (resolvedWorkType === FactionWorkType.field && factionInfo.offerFieldWork) ||
      (resolvedWorkType === FactionWorkType.security && factionInfo.offerSecurityWork);
    if (resolvedWorkType && isOffered) {
      factionWork.factionWorkType = resolvedWorkType;
    } else if (factionInfo.offerHackingWork) {
      factionWork.factionWorkType = FactionWorkType.hacking;
    } else if (factionInfo.offerFieldWork) {
      factionWork.factionWorkType = FactionWorkType.field;
    } else {
      factionWork.factionWorkType = FactionWorkType.security;
    }
    sanitizePlayerBaseWork(factionWork, WorkType.FACTION, true);
    return factionWork;
  }

  static includedKeys = makeSerializable("FactionWork", FactionWork);
}
