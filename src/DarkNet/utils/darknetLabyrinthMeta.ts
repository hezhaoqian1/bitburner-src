import { AugmentationName } from "@enums";
import { Player } from "@player";
import { getBitNodeMultipliers } from "../../BitNode/BitNode";
import type { DarknetServer } from "../../Server/DarknetServer";
import { SpecialServers } from "../../Server/data/SpecialServers";
import { getFriendlyType, TypeAssertionError } from "../../utils/TypeAssertion";
import { hasFullDarknetAccess } from "./darknetAuthUtils";
import { getDarknetServer } from "./darknetServerUtils";

export const LAB_CACHE_NAME = "the_great_work";

type LabDetails = {
  name: string;
  depth: number;
  cha: number;
  mazeWidth: number;
  mazeHeight: number;
  manual: boolean;
  offsetStartAndEnd: boolean;
};

export const labData: Record<string, LabDetails> = {
  [SpecialServers.NormalLab]: {
    name: SpecialServers.NormalLab,
    depth: 7,
    cha: 300,
    mazeWidth: 20,
    mazeHeight: 14,
    manual: true,
    offsetStartAndEnd: false,
  },
  [SpecialServers.CruelLab]: {
    name: SpecialServers.CruelLab,
    depth: 12,
    cha: 600,
    mazeWidth: 30,
    mazeHeight: 20,
    manual: true,
    offsetStartAndEnd: false,
  },
  [SpecialServers.MercilessLab]: {
    name: SpecialServers.MercilessLab,
    depth: 19,
    cha: 1500,
    mazeWidth: 40,
    mazeHeight: 26,
    manual: false,
    offsetStartAndEnd: false,
  },
  [SpecialServers.UberLab]: {
    name: SpecialServers.UberLab,
    depth: 23,
    cha: 2500,
    mazeWidth: 60,
    mazeHeight: 40,
    manual: false,
    offsetStartAndEnd: true,
  },
  [SpecialServers.EternalLab]: {
    name: SpecialServers.EternalLab,
    depth: 29,
    cha: 3000,
    mazeWidth: 60,
    mazeHeight: 40,
    manual: false,
    offsetStartAndEnd: true,
  },
  [SpecialServers.EndlessLab]: {
    name: SpecialServers.EndlessLab,
    depth: 31,
    cha: 3500,
    mazeWidth: 60,
    mazeHeight: 40,
    manual: false,
    offsetStartAndEnd: true,
  },
  [SpecialServers.FinalLab]: {
    name: SpecialServers.FinalLab,
    depth: 36,
    cha: 4000,
    mazeWidth: 60,
    mazeHeight: 40,
    manual: false,
    offsetStartAndEnd: true,
  },
  [SpecialServers.BonusLab]: {
    name: SpecialServers.BonusLab,
    depth: 36,
    cha: 4000,
    mazeWidth: 60,
    mazeHeight: 40,
    manual: false,
    offsetStartAndEnd: true,
  },
} as const;

export const getLabyrinthServerNames = () => {
  const labHostnames: string[] = Object.keys(labData);
  return labHostnames;
};

export const getLabyrinthChaRequirement = (name: string) => {
  return labData[name]?.cha ?? 0;
};

export const getNetDepth = () => {
  const labDetails = getLabyrinthDetails();
  return labDetails.depth ?? 10;
};

export const isLabyrinthServer = (hostName: string) => {
  const labHostnames: string[] = getLabyrinthServerNames();
  return labHostnames.includes(hostName);
};

export function isSpecialStationaryDarknetServer(server: Pick<DarknetServer, "hostname">): boolean {
  return server.hostname === SpecialServers.DarkWeb || isLabyrinthServer(server.hostname);
}

export const getLabAugReward = (): AugmentationName => {
  const allowTRP = getBitNodeMultipliers(Player.bitNodeN, 1).DarknetLabyrinthRewardsTheRedPill;
  const augmentOrder = [
    AugmentationName.TheBrokenWings,
    AugmentationName.TheBoots,
    AugmentationName.TheHammer,
    AugmentationName.TheStaff,
    AugmentationName.TheLaw,
    AugmentationName.TheSword,
  ];
  const nextAug = augmentOrder.find((aug) => !hasAugment(aug));

  if (!nextAug && (hasAugment(AugmentationName.TheRedPill) || !allowTRP)) {
    return AugmentationName.TheThread;
  }

  // On BN15, the fourth lab has the Red Pill
  if (Player.bitNodeN === 15 && nextAug === AugmentationName.TheLaw && !hasAugment(AugmentationName.TheRedPill)) {
    return AugmentationName.TheRedPill;
  }

  // On BNs that allow TRP in Lab, the sixth lab has the red pill
  if (!nextAug && allowTRP) {
    return AugmentationName.TheRedPill;
  }

  return nextAug ?? AugmentationName.TheThread;
};

const hasAugment = (aug: AugmentationName) => !!Player.augmentations.find((a) => a.name === aug);

const getCurrentLabName = () => {
  const allowTRP = getBitNodeMultipliers(Player.bitNodeN, 1).DarknetLabyrinthRewardsTheRedPill;

  if (!hasAugment(AugmentationName.TheBrokenWings)) {
    return SpecialServers.NormalLab;
  }
  if (!hasAugment(AugmentationName.TheBoots)) {
    return SpecialServers.CruelLab;
  }
  if (!hasAugment(AugmentationName.TheHammer)) {
    return SpecialServers.MercilessLab;
  }
  if (!hasAugment(AugmentationName.TheStaff)) {
    return SpecialServers.UberLab;
  }
  if (Player.bitNodeN === 15) {
    if (!hasAugment(AugmentationName.TheRedPill)) {
      return SpecialServers.EternalLab;
    }
    if (!hasAugment(AugmentationName.TheLaw)) {
      return SpecialServers.EndlessLab;
    }
    if (!hasAugment(AugmentationName.TheSword)) {
      return SpecialServers.FinalLab;
    }
    return SpecialServers.BonusLab;
  }

  if (!hasAugment(AugmentationName.TheLaw)) {
    return SpecialServers.EternalLab;
  }
  if (!hasAugment(AugmentationName.TheSword)) {
    return SpecialServers.EndlessLab;
  }
  if (allowTRP && !hasAugment(AugmentationName.TheRedPill)) {
    return SpecialServers.FinalLab;
  }

  return SpecialServers.BonusLab;
};

export const getLabyrinthDetails = (): {
  lab: DarknetServer | null;
  depth: number;
  manual: boolean;
  mazeWidth: number;
  mazeHeight: number;
  cha: number;
  name: string;
  offsetStartAndEnd: boolean;
} => {
  // Lab not unlocked yet
  if (!hasFullDarknetAccess()) {
    return {
      cha: 300,
      mazeHeight: 10,
      mazeWidth: 10,
      name: "",
      lab: null,
      depth: 5,
      manual: false,
      offsetStartAndEnd: false,
    };
  }

  const labName = getCurrentLabName();
  const labDetails = labData[labName];

  return {
    lab: getDarknetServer(labName),
    depth: labDetails.depth,
    manual: labDetails.manual,
    mazeWidth: labDetails.mazeWidth,
    mazeHeight: labDetails.mazeHeight,
    cha: labDetails.cha,
    name: labDetails.name,
    offsetStartAndEnd: labDetails.offsetStartAndEnd,
  };
};

export type LocationStatus = {
  east: boolean;
  south: boolean;
  north: boolean;
  west: boolean;
  coords: number[];
};

export function isLocationStatus(v: unknown): v is LocationStatus {
  return (
    v != null &&
    typeof v === "object" &&
    "east" in v &&
    "south" in v &&
    "north" in v &&
    "west" in v &&
    "coords" in v &&
    Array.isArray(v.coords) &&
    v.coords.every((coord) => Number.isInteger(coord))
  );
}

export function assertLocationStatus(v: unknown): asserts v is LocationStatus {
  const type = getFriendlyType(v);
  if (!isLocationStatus(v)) {
    console.error("The value is not a string. Value:", v);
    throw new TypeAssertionError(`The value is not a LocationStatus. Its type is ${type}.`, type);
  }
}
