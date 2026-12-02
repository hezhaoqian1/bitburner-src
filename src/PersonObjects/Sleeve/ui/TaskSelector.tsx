import type { Sleeve } from "../Sleeve";

import React, { useEffect } from "react";
import { MenuItem, Select, SelectChangeEvent } from "@mui/material";

import { Player } from "@player";
import {
  BladeburnerActionType,
  BladeburnerContractName,
  BladeburnerGeneralActionName,
  CityName,
  FactionName,
  LocationName,
  SpecialBladeburnerActionTypeForSleeve,
  UniversityClassType,
} from "@enums";
import { Crimes } from "../../../Crime/Crimes";
import { Factions } from "../../../Faction/Factions";
import { getEnumHelper } from "../../../utils/EnumHelper";
import { SleeveWorkType } from "../Work/Work";
import { getRecordKeys } from "../../../Types/Record";

const universitySelectorOptions = Object.values(UniversityClassType);

const gymSelectorOptions: string[] = ["Train Strength", "Train Defense", "Train Dexterity", "Train Agility"];

const bladeburnerSelectorOptions: string[] = [
  BladeburnerGeneralActionName.Training,
  BladeburnerGeneralActionName.FieldAnalysis,
  BladeburnerGeneralActionName.Recruitment,
  BladeburnerGeneralActionName.Diplomacy,
  BladeburnerGeneralActionName.HyperbolicRegen,
  SpecialBladeburnerActionTypeForSleeve.InfiltrateSynthoids,
  SpecialBladeburnerActionTypeForSleeve.SupportMainSleeve,
  SpecialBladeburnerActionTypeForSleeve.TakeOnContracts,
];

interface IProps {
  sleeve: Sleeve;
  abc: [string, string, string];
  setABC: (abc: [string, string, string]) => void;
}

interface ITaskDetails {
  first: string[];
  second: (s1: string) => string[];
}

function possibleJobs(sleeve: Sleeve): string[] {
  // Array of all companies that other sleeves are working at
  const forbiddenCompanies: string[] = [];
  for (const otherSleeve of Player.sleeves) {
    if (sleeve === otherSleeve) {
      continue;
    }
    if (otherSleeve.currentWork?.type === SleeveWorkType.COMPANY) {
      forbiddenCompanies.push(otherSleeve.currentWork.companyName);
    }
  }
  const allJobs: string[] = Object.keys(Player.jobs);

  return allJobs.filter((company) => !forbiddenCompanies.includes(company));
}

function possibleFactions(sleeve: Sleeve): string[] {
  // Array of all factions that other sleeves are working for
  const forbiddenFactions = [FactionName.Bladeburners as string, FactionName.ShadowsOfAnarchy as string];
  if (Player.gang) {
    forbiddenFactions.push(Player.gang.facName);
  }
  for (const otherSleeve of Player.sleeves) {
    if (sleeve === otherSleeve) {
      continue;
    }
    if (otherSleeve.currentWork?.type === SleeveWorkType.FACTION) {
      forbiddenFactions.push(otherSleeve.currentWork.factionName);
    }
  }

  const factions = [];
  for (const fac of Player.factions) {
    if (!forbiddenFactions.includes(fac)) {
      factions.push(fac);
    }
  }

  return factions.filter((faction) => {
    const factionObj = Factions[faction];
    if (!factionObj) return false;
    const facInfo = factionObj.getInfo();
    return facInfo.offerHackingWork || facInfo.offerFieldWork || facInfo.offerSecurityWork;
  });
}

function possibleContracts(sleeve: Sleeve): BladeburnerContractName[] | ["------"] {
  const bb = Player.bladeburner;
  if (bb === null) {
    return ["------"];
  }
  let contracts = Object.values(BladeburnerContractName);
  for (const otherSleeve of Player.sleeves) {
    if (sleeve === otherSleeve) {
      continue;
    }
    if (
      otherSleeve.currentWork?.type === SleeveWorkType.BLADEBURNER &&
      otherSleeve.currentWork.actionId.type === BladeburnerActionType.Contract
    ) {
      const w = otherSleeve.currentWork;
      contracts = contracts.filter((x) => x != w.actionId.name);
    }
  }
  return contracts.length !== 0 ? contracts : ["------"];
}

const tasks: {
  [key: string]: undefined | ((sleeve: Sleeve) => ITaskDetails);
  ["Idle"]: (sleeve: Sleeve) => ITaskDetails;
  ["Work for Company"]: (sleeve: Sleeve) => ITaskDetails;
  ["Work for Faction"]: (sleeve: Sleeve) => ITaskDetails;
  ["Commit Crime"]: (sleeve: Sleeve) => ITaskDetails;
  ["Take University Course"]: (sleeve: Sleeve) => ITaskDetails;
  ["Workout at Gym"]: (sleeve: Sleeve) => ITaskDetails;
  ["Perform Bladeburner Actions"]: (sleeve: Sleeve) => ITaskDetails;
  ["Shock Recovery"]: (sleeve: Sleeve) => ITaskDetails;
  ["Synchronize"]: (sleeve: Sleeve) => ITaskDetails;
} = {
  Idle: (): ITaskDetails => {
    return { first: ["------"], second: () => ["------"] };
  },
  "Work for Company": (sleeve: Sleeve): ITaskDetails => {
    let jobs = possibleJobs(sleeve);

    if (jobs.length === 0) jobs = ["------"];
    return { first: jobs, second: () => ["------"] };
  },
  "Work for Faction": (sleeve: Sleeve): ITaskDetails => {
    let factions = possibleFactions(sleeve);
    if (factions.length === 0) factions = ["------"];

    return {
      first: factions,
      second: (s1) => {
        if (!getEnumHelper("FactionName").isMember(s1)) return ["------"];
        const faction = Factions[s1];
        const facInfo = faction.getInfo();
        const options: string[] = [];
        if (facInfo.offerHackingWork) {
          options.push("Hacking Contracts");
        }
        if (facInfo.offerFieldWork) {
          options.push("Field Work");
        }
        if (facInfo.offerSecurityWork) {
          options.push("Security Work");
        }
        return options;
      },
    };
  },
  "Commit Crime": (): ITaskDetails => {
    return { first: Object.keys(Crimes), second: () => ["------"] };
  },
  "Take University Course": (sleeve: Sleeve): ITaskDetails => {
    let universities: string[] = [];
    switch (sleeve.city) {
      case CityName.Aevum:
        universities = [LocationName.AevumSummitUniversity];
        break;
      case CityName.Sector12:
        universities = [LocationName.Sector12RothmanUniversity];
        break;
      case CityName.Volhaven:
        universities = [LocationName.VolhavenZBInstituteOfTechnology];
        break;
      default:
        universities = ["No university available in city!"];
        break;
    }

    return { first: universitySelectorOptions, second: () => universities };
  },
  "Workout at Gym": (sleeve: Sleeve): ITaskDetails => {
    let gyms: string[] = [];
    switch (sleeve.city) {
      case CityName.Aevum:
        gyms = [LocationName.AevumCrushFitnessGym, LocationName.AevumSnapFitnessGym];
        break;
      case CityName.Sector12:
        gyms = [LocationName.Sector12IronGym, LocationName.Sector12PowerhouseGym];
        break;
      case CityName.Volhaven:
        gyms = [LocationName.VolhavenMilleniumFitnessGym];
        break;
      default:
        gyms = ["No gym available in city!"];
        break;
    }

    return { first: gymSelectorOptions, second: () => gyms };
  },
  "Perform Bladeburner Actions": (sleeve: Sleeve): ITaskDetails => {
    const contracts = possibleContracts(sleeve);
    const isContractsUnavailable = contracts.length === 1 && contracts[0] === "------";
    const availableOptions = isContractsUnavailable
      ? bladeburnerSelectorOptions.filter((opt) => opt !== SpecialBladeburnerActionTypeForSleeve.TakeOnContracts)
      : bladeburnerSelectorOptions;

    return {
      first: availableOptions,
      second: (s1: string) => {
        if (s1 === SpecialBladeburnerActionTypeForSleeve.TakeOnContracts) {
          return possibleContracts(sleeve);
        } else {
          return ["------"];
        }
      },
    };
  },
  "Shock Recovery": (): ITaskDetails => {
    return { first: ["------"], second: () => ["------"] };
  },
  Synchronize: (): ITaskDetails => {
    return { first: ["------"], second: () => ["------"] };
  },
};

const canDo = {
  Idle: () => true,
  "Work for Company": (sleeve: Sleeve) => possibleJobs(sleeve).length > 0,
  "Work for Faction": (sleeve: Sleeve) => possibleFactions(sleeve).length > 0,
  "Commit Crime": () => true,
  "Take University Course": (sleeve: Sleeve) =>
    [CityName.Aevum, CityName.Sector12, CityName.Volhaven].includes(sleeve.city),
  "Workout at Gym": (sleeve: Sleeve) => [CityName.Aevum, CityName.Sector12, CityName.Volhaven].includes(sleeve.city),
  "Perform Bladeburner Actions": () => !!Player.bladeburner,
  "Shock Recovery": (sleeve: Sleeve) => sleeve.shock > 0,
  Synchronize: (sleeve: Sleeve) => sleeve.sync < 100,
} as const;

export function TaskSelector(props: IProps): React.ReactElement {
  const { sleeve, abc, setABC } = props;
  const [rawS0, rawS1, rawS2] = abc;

  const validActions = getRecordKeys(canDo).filter((taskType) => canDo[taskType](sleeve));

  const safeS0 =
    validActions.some((taskType) => taskType === rawS0) && tasks[rawS0] !== undefined
      ? rawS0
      : validActions[0] ?? "Idle";

  const detailsF = tasks[safeS0] ?? tasks.Idle;
  const details = detailsF(sleeve);
  const detailsFirst = details.first.length > 0 ? details.first : ["------"];
  const safeS1 = detailsFirst.includes(rawS1) ? rawS1 : detailsFirst[0];

  const rawDetails2 = details.second(safeS1);
  const details2 = rawDetails2.length > 0 ? rawDetails2 : ["------"];
  const safeS2 = details2.includes(rawS2) ? rawS2 : details2[0];

  const needsSync = safeS0 !== rawS0 || safeS1 !== rawS1 || safeS2 !== rawS2;
  useEffect(() => {
    if (needsSync) {
      setABC([safeS0, safeS1, safeS2]);
    }
  }, [needsSync, safeS0, safeS1, safeS2, setABC]);

  function onS0Change(event: SelectChangeEvent): void {
    const n = event.target.value;
    const nextDetailsF = tasks[n];
    if (nextDetailsF === undefined) {
      throw new Error(`No function for task '${n}'`);
    }
    const nextDetails = nextDetailsF(sleeve);
    const nextFirstOptions = nextDetails.first.length > 0 ? nextDetails.first : ["------"];
    const nextS1 = nextFirstOptions[0];
    const nextSecondOptions = nextDetails.second(nextS1);
    const nextS2 = nextSecondOptions.length > 0 ? nextSecondOptions[0] : "------";
    setABC([n, nextS1, nextS2]);
  }

  function onS1Change(event: SelectChangeEvent): void {
    const nextS1 = event.target.value;
    const nextSecondOptions = details.second(nextS1);
    const safeSecondOptions = nextSecondOptions.length > 0 ? nextSecondOptions : ["------"];
    const nextS2 = safeSecondOptions.includes(safeS2) ? safeS2 : safeSecondOptions[0];
    setABC([safeS0, nextS1, nextS2]);
  }

  function onS2Change(event: SelectChangeEvent): void {
    setABC([safeS0, safeS1, event.target.value]);
  }

  return (
    <>
      <Select onChange={onS0Change} value={safeS0} sx={{ width: "100%" }}>
        {validActions.map((task) => (
          <MenuItem key={task} value={task}>
            {task}
          </MenuItem>
        ))}
      </Select>
      {!(detailsFirst.length === 1 && detailsFirst[0] === "------") && (
        <>
          <Select onChange={onS1Change} value={safeS1} sx={{ width: "100%" }}>
            {detailsFirst.map((detail) => (
              <MenuItem key={detail} value={detail}>
                {detail}
              </MenuItem>
            ))}
          </Select>
        </>
      )}
      {!(details2.length === 1 && details2[0] === "------") && (
        <>
          <Select onChange={onS2Change} value={safeS2} sx={{ width: "100%" }}>
            {details2.map((detail) => (
              <MenuItem key={detail} value={detail}>
                {detail}
              </MenuItem>
            ))}
          </Select>
        </>
      )}
    </>
  );
}
