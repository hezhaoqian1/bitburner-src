import React, { useEffect, useMemo, useRef, useState } from "react";
import { Explore, Info, LastPage, LocalPolice, NewReleases, Report, SportsMma } from "@mui/icons-material";
import { Box, Button, Container, Paper, Tooltip, Typography, useTheme } from "@mui/material";

import { Player } from "@player";
import { AugmentationName, FactionName, FactionDiscovery } from "@enums";
import type { PlayerRequirement } from "@nsdefs";

import { Augmentations } from "../../Augmentation/Augmentations";
import { getAugCost } from "../../Augmentation/AugmentationHelpers";
import { currentNodeMults } from "../../BitNode/BitNodeMultipliers";
import { Companies } from "../../Company/Companies";
import { GameCycleEvents } from "../../GameCycleEvents";
import { HacknetServer } from "../../Hacknet/HacknetServer";
import { calculateCurrentShareBonus } from "../../NetworkShare/Share";
import { GetAllServers, GetServer } from "../../Server/AllServers";
import { SpecialServers } from "../../Server/data/SpecialServers";
import { Server } from "../../Server/Server";
import { Settings } from "../../Settings/Settings";
import { formatFavor, formatReputation } from "../../ui/formatNumber";
import { Page, Router } from "../../ui/Router";
import { useRerender } from "../../ui/React/hooks";
import { CorruptibleText } from "../../ui/React/CorruptibleText";
import { Requirement } from "../../ui/Components/Requirement";
import { isFactionWork } from "../../Work/FactionWork";

import { Faction } from "../Faction";
import {
  formatRepRange,
  getFactionAugmentationGuidance,
  getFactionJoinProgress,
  isFactionInfoRevealed,
  matchesFactionFocusFilter,
  type FactionAugmentationGuidance,
  type FactionFocusFilter,
  type FactionJoinProgress,
} from "../factionGuidance";
import { getFactionAugmentationsFiltered, joinFaction } from "../FactionHelpers";
import { Factions } from "../Factions";
import { favorNeededToDonate } from "../formulas/donation";
import { ShareOption } from "./ShareOption";

export const InvitationsSeen = new Set<FactionName>();

const fontSize = "small";
const marginRight = 0.5;

const FOCUS_FILTER_OPTIONS: readonly { key: FactionFocusFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "unowned", label: "Has unowned augs" },
  { key: "hacking", label: "Hacking" },
  { key: "combat", label: "Combat" },
  { key: "charisma-rep", label: "Charisma & Rep" },
  { key: "other", label: "Other" },
];

const WorkTypesOffered = (props: { faction: Faction }): React.ReactElement => {
  const info = props.faction.getInfo();

  return (
    <>
      {info.offerFieldWork && (
        <Tooltip title="This Faction offers field work">
          <Explore sx={{ color: Settings.theme.info, mr: marginRight }} fontSize={fontSize} />
        </Tooltip>
      )}
      {info.offerHackingWork && (
        <Tooltip title="This Faction offers hacking work">
          <LastPage sx={{ color: Settings.theme.hack, mr: marginRight }} fontSize={fontSize} />
        </Tooltip>
      )}
      {info.offerSecurityWork && (
        <Tooltip title="This Faction offers security work">
          <LocalPolice sx={{ color: Settings.theme.combat, mr: marginRight }} fontSize={fontSize} />
        </Tooltip>
      )}
    </>
  );
};

interface JoinChecklistProps {
  faction: Faction;
  checklistSignature: string;
}

const JoinChecklist = React.memo(function JoinChecklist(props: JoinChecklistProps): React.ReactElement {
  const info = props.faction.getInfo();
  return (
    <>
      {[...info.inviteReqs].map((condition, i) => {
        let fulfilled = false;
        try {
          fulfilled = Boolean(condition.isSatisfied(Player));
        } catch {
          fulfilled = false;
        }
        return <Requirement key={i} fulfilled={fulfilled} value={condition.toString()} />;
      })}
    </>
  );
});

function buildOwnedAugsSignature(): string {
  let sig = "";
  for (let i = 0; i < Player.augmentations.length; ++i) {
    const aug = Player.augmentations[i];
    sig += `${aug.name}:${aug.level};`;
  }
  sig += "|";
  for (let i = 0; i < Player.queuedAugmentations.length; ++i) {
    const aug = Player.queuedAugmentations[i];
    sig += `${aug.name}:${aug.level};`;
  }
  return sig;
}

interface FactionRequirementThresholdSets {
  money: Set<number>;
  karma: Set<number>;
  bladeburnerRank: Set<number>;
  companyRep: Map<string, Set<number>>;
}

interface FactionRequirementThresholds {
  money: readonly number[];
  karma: readonly number[];
  bladeburnerRank: readonly number[];
  companyRep: readonly (readonly [string, readonly number[]])[];
}

function collectThresholdsFromRequirement(req: PlayerRequirement, out: FactionRequirementThresholdSets): void {
  switch (req.type) {
    case "money":
      if (Number.isFinite(req.money)) {
        out.money.add(req.money);
      }
      return;
    case "karma":
      if (Number.isFinite(req.karma)) {
        out.karma.add(req.karma);
      }
      return;
    case "bladeburnerRank":
      if (Number.isFinite(req.bladeburnerRank)) {
        out.bladeburnerRank.add(req.bladeburnerRank);
      }
      return;
    case "companyReputation":
      if (Number.isFinite(req.reputation)) {
        let companySet = out.companyRep.get(req.company);
        if (!companySet) {
          companySet = new Set<number>();
          out.companyRep.set(req.company, companySet);
        }
        companySet.add(req.reputation);
      }
      return;
    case "not":
      collectThresholdsFromRequirement(req.condition, out);
      return;
    case "someCondition":
    case "everyCondition":
      for (const child of req.conditions) {
        collectThresholdsFromRequirement(child, out);
      }
      return;
  }
}

let cachedReqThresholdsBackdoorKey: string | null = null;
let cachedFactionReqThresholds: FactionRequirementThresholds | null = null;
function getFactionRequirementThresholds(backdoorSig: string): FactionRequirementThresholds {
  if (cachedFactionReqThresholds !== null && cachedReqThresholdsBackdoorKey === backdoorSig) {
    return cachedFactionReqThresholds;
  }
  const sets: FactionRequirementThresholdSets = {
    money: new Set<number>(),
    karma: new Set<number>(),
    bladeburnerRank: new Set<number>(),
    companyRep: new Map<string, Set<number>>(),
  };
  for (const faction of Object.values(Factions)) {
    for (const condition of faction.getInfo().inviteReqs) {
      try {
        collectThresholdsFromRequirement(condition.toJSON(), sets);
      } catch {
        // Ignore conditions whose toJSON is unavailable in partial environments
      }
    }
  }
  const result: FactionRequirementThresholds = {
    money: Array.from(sets.money).sort((a, b) => a - b),
    karma: Array.from(sets.karma).sort((a, b) => a - b),
    bladeburnerRank: Array.from(sets.bladeburnerRank).sort((a, b) => a - b),
    companyRep: Array.from(sets.companyRep.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([company, repSet]) => [company, Array.from(repSet).sort((a, b) => a - b)] as const),
  };
  if (
    result.money.length > 0 ||
    result.karma.length > 0 ||
    result.bladeburnerRank.length > 0 ||
    result.companyRep.length > 0
  ) {
    cachedReqThresholdsBackdoorKey = backdoorSig;
    cachedFactionReqThresholds = result;
  }
  return result;
}

function buildAscendingThresholdBits(value: number, thresholds: readonly number[], atMost = false): string {
  let sig = Number.isNaN(value) ? "N:" : "";
  for (let i = 0; i < thresholds.length; ++i) {
    const satisfied = atMost ? value <= thresholds[i] : value >= thresholds[i];
    sig += satisfied ? "1" : "0";
  }
  return sig;
}

function buildJoinConditionsPlayerSignature(ownedSig: string): string {
  let jobsSig = "";
  for (const [company, title] of Object.entries(Player.jobs)) {
    jobsSig += `${company}:${title};`;
  }

  let sfSig = "";
  for (const [n, lvl] of Player.sourceFiles) {
    sfSig += `${n}:${lvl};`;
  }
  sfSig += "/";
  for (const [n, lvl] of Player.bitNodeOptions.sourceFileOverrides) {
    sfSig += `${n}:${lvl};`;
  }

  let hacknetRam = 0;
  let hacknetCores = 0;
  let hacknetLevels = 0;
  for (let i = 0; i < Player.hacknetNodes.length; ++i) {
    const node = Player.hacknetNodes[i];
    if (typeof node === "string") {
      const server = GetServer(node);
      if (server instanceof HacknetServer) {
        hacknetRam += server.maxRam;
        hacknetCores += server.cores;
        hacknetLevels += server.level;
      }
    } else {
      hacknetRam += node.ram;
      hacknetCores += node.cores;
      hacknetLevels += node.level;
    }
  }

  let backdoorSig = "";
  for (const server of GetAllServers()) {
    if (server.backdoorInstalled) {
      backdoorSig += `${server.hostname};`;
    }
  }

  const reqThresholds = getFactionRequirementThresholds(backdoorSig);
  const moneySig = buildAscendingThresholdBits(Player.money, reqThresholds.money);
  const karmaSig = buildAscendingThresholdBits(Player.karma, reqThresholds.karma, true);
  const bbRank = Player.bladeburner?.rank ?? 0;
  const bbRankSig = buildAscendingThresholdBits(bbRank, reqThresholds.bladeburnerRank);

  let companyRepSig = "";
  for (let i = 0; i < reqThresholds.companyRep.length; ++i) {
    const [companyName, thresholds] = reqThresholds.companyRep[i];
    const companyObj = Object.hasOwn(Companies, companyName)
      ? Companies[companyName as keyof typeof Companies]
      : undefined;
    const rep = companyObj?.playerReputation ?? 0;
    companyRepSig += `${companyName}:${buildAscendingThresholdBits(rep, thresholds)};`;
  }

  const home = GetServer(SpecialServers.Home);
  const messagesSig = home instanceof Server ? home.messages.join("\0") : "";
  const skills = Player.skills;

  return [
    moneySig,
    Player.city,
    karmaSig,
    Player.numPeopleKilled,
    Player.bitNodeN,
    currentNodeMults.DaedalusAugsRequirement,
    Player.factions.join("\0"),
    Player.factionInvitations.join("\0"),
    bbRankSig,
    skills.hacking,
    skills.strength,
    skills.defense,
    skills.dexterity,
    skills.agility,
    skills.charisma,
    skills.intelligence,
    ownedSig,
    jobsSig,
    sfSig,
    Player.hacknetNodes.length,
    hacknetRam,
    hacknetCores,
    hacknetLevels,
    companyRepSig,
    backdoorSig,
    messagesSig,
  ].join("|");
}

function getStylesForFactionName(faction: Faction, showChecklistCue: boolean): React.CSSProperties {
  return {
    display: "inline-block",
    maxWidth: "100%",
    minWidth: 0,
    overflow: "hidden",
    whiteSpace: "nowrap",
    textOverflow: "ellipsis",
    color: faction.isBanned ? Settings.theme.disabled : "inherit",
    textDecorationLine: faction.isBanned ? "line-through" : "none",
    ...(showChecklistCue && {
      cursor: "help",
      borderBottom: `1px dotted ${Settings.theme.secondary}`,
    }),
  };
}

interface FactionElementProps {
  faction: Faction;
  guidance: FactionAugmentationGuidance | null;
  joinProgress: FactionJoinProgress | null;
  isMember: boolean;
  alreadyInvited: boolean;
  isBanned: boolean;
  discovery: FactionDiscovery;
  favor: number;
  playerReputation: number;
  favorToDonate: number;
  hasGang: boolean;
  isWorkingHere: boolean;
  knownEnemiesKey: string;
  checklistSignature: string;
  /** Rerender function to force the entire FactionsRoot to rerender */
  rerender: () => void;
}
const FactionElement = React.memo(function FactionElement(props: FactionElementProps): React.ReactElement {
  const facInfo = props.faction.getInfo();
  const revealed = isFactionInfoRevealed({
    isMember: props.isMember,
    alreadyInvited: props.alreadyInvited,
    discovery: props.discovery,
    favor: props.favor,
  });
  const guidance = revealed ? props.guidance : null;
  const augsLeft = guidance?.unownedCount ?? 0;
  const augsLeftLabel =
    augsLeft === 0 ? "All unique Augmentations owned" : `${augsLeft} Augmentation${augsLeft === 1 ? "" : "s"} left`;
  const inviteAugsLabel =
    augsLeft === 0
      ? "All unique Augmentations owned"
      : `${augsLeft} unowned ${augsLeft === 1 ? "aug" : "augs"}${
          guidance && guidance.exclusiveCount > 0 ? ` (${guidance.exclusiveCount} exclusive)` : ""
        }`;
  const repRange =
    guidance && guidance.unownedCount > 0 ? formatRepRange(guidance.minRep, guidance.maxRep, formatReputation) : null;

  const hasSavedFavorOnly = !props.isMember && !props.alreadyInvited && Number.isFinite(props.favor) && props.favor > 0;
  const showRightMetrics = props.isMember || hasSavedFavorOnly;
  const canDonate =
    !props.isBanned &&
    facInfo.offersWork() &&
    !props.hasGang &&
    Number.isFinite(props.favorToDonate) &&
    props.favorToDonate >= 0 &&
    props.favor >= props.favorToDonate;

  const isUnjoinedKnown = !props.isMember && !props.alreadyInvited && revealed;
  const joinProgress = isUnjoinedKnown && !props.isBanned ? props.joinProgress : null;

  let inviteRivalryNode: React.ReactNode = null;
  if (!props.isMember && props.alreadyInvited) {
    if (facInfo.enemies.length === 0) {
      inviteRivalryNode = (
        <Typography
          variant="body2"
          sx={{ color: "success.main", mt: 0.25, whiteSpace: "normal", overflowWrap: "break-word" }}
        >
          Safe to join (no rivals)
        </Typography>
      );
    } else {
      const knownEnemies = props.knownEnemiesKey ? props.knownEnemiesKey.split("\0") : [];
      const unknownCount = facInfo.enemies.length - knownEnemies.length;
      const lockoutText =
        knownEnemies.length > 0
          ? `Locks out: ${knownEnemies.join(", ")}${
              unknownCount > 0 ? ` (+${unknownCount} other rival ${unknownCount === 1 ? "faction" : "factions"})` : ""
            }`
          : `Locks out ${facInfo.enemies.length} rival ${
              facInfo.enemies.length === 1 ? "faction" : "factions"
            } this run`;
      inviteRivalryNode = (
        <Typography
          variant="body2"
          sx={{ color: "warning.main", mt: 0.25, whiteSpace: "normal", overflowWrap: "break-word" }}
        >
          {lockoutText}
        </Typography>
      );
    }
  }

  function openFaction(faction: Faction): void {
    Router.toPage(Page.Faction, { faction });
  }

  function openFactionAugPage(faction: Faction): void {
    Router.toPage(Page.FactionAugmentations, { faction });
  }

  function acceptInvitation(event: React.MouseEvent<HTMLButtonElement>, factionName: FactionName): void {
    if (!event.isTrusted || !Factions[factionName].alreadyInvited || Factions[factionName].isBanned) {
      return;
    }
    joinFaction(Factions[factionName]);
    props.rerender();
  }

  const showChecklistCue = revealed && !props.isMember && !props.isBanned;
  const visibleMissing = joinProgress ? joinProgress.missingLabels.slice(0, 2) : [];
  const extraMissingCount = joinProgress ? Math.max(0, joinProgress.missingLabels.length - visibleMissing.length) : 0;
  const missingSummary = visibleMissing.join(", ") + (extraMissingCount > 0 ? ` (+${extraMissingCount} more)` : "");

  return (
    <Paper
      sx={{
        display: "grid",
        p: 1,
        columnGap: 1.5,
        alignItems: "center",
        overflow: "hidden",
        gridTemplateColumns: "minmax(0, 1fr)" + (showRightMetrics ? " auto" : ""),
      }}
    >
      <Box display="flex" sx={{ alignItems: "center", minWidth: 0 }}>
        {props.isMember ? (
          <Box
            display="grid"
            sx={{
              mr: 1,
              gridTemplateColumns: "1fr 1fr",
              minWidth: "fit-content",
              flexShrink: 0,
              gap: 0.5,
              "& .MuiButton-root": { height: "48px" },
            }}
          >
            <Button onClick={() => openFaction(props.faction)}>Details</Button>
            <Button onClick={() => openFactionAugPage(props.faction)}>Augments</Button>
          </Box>
        ) : props.alreadyInvited ? (
          <Button
            sx={{ height: "48px", mr: 1, flexShrink: 0 }}
            onClick={(e) => acceptInvitation(e, props.faction.name)}
          >
            Join!
          </Button>
        ) : null}

        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography
            variant="h6"
            sx={{
              display: "flex",
              alignItems: "center",
              minWidth: 0,
            }}
          >
            {revealed ? (
              <Tooltip
                title={
                  <>
                    <Typography sx={{ textAlign: "center" }}>{props.faction.name}</Typography>
                    <JoinChecklist faction={props.faction} checklistSignature={props.checklistSignature} />
                  </>
                }
              >
                <span style={getStylesForFactionName(props.faction, showChecklistCue)}>{props.faction.name}</span>
              </Tooltip>
            ) : (
              <Tooltip title={"Rumored Faction"}>
                <span style={getStylesForFactionName(props.faction, false)}>
                  <CorruptibleText content={props.faction.name} spoiler={false} />
                </span>
              </Tooltip>
            )}

            <span style={{ display: "inline-flex", alignItems: "center", flexShrink: 0 }}>
              {props.hasGang && (
                <Tooltip title="You have a gang with this Faction">
                  <SportsMma sx={{ color: Settings.theme.hp, ml: 1 }} />
                </Tooltip>
              )}

              {facInfo.special && (
                <Tooltip title="This is a special Faction">
                  <NewReleases sx={{ ml: 1, color: Settings.theme.money, transform: "rotate(180deg)" }} />
                </Tooltip>
              )}

              {facInfo.enemies.length > 0 && (
                <Tooltip
                  title={
                    <Typography component="div">
                      This Faction is enemies with:
                      <ul>
                        {facInfo.enemies.map((enemy) => (
                          <li key={enemy}>{enemy}</li>
                        ))}
                      </ul>
                      {!props.isMember && (
                        <>
                          Joining this Faction will prevent you from joining its
                          <br />
                          enemies until you next install augmentations.
                        </>
                      )}
                    </Typography>
                  }
                >
                  <Report sx={{ ml: 1, color: Settings.theme.error }} />
                </Tooltip>
              )}
            </span>
          </Typography>

          {revealed ? (
            <>
              <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", columnGap: 1, rowGap: 0.25 }}>
                {!props.hasGang && (
                  <Box component="span" sx={{ display: "inline-flex", alignItems: "center" }}>
                    <WorkTypesOffered faction={props.faction} />
                  </Box>
                )}
                <Typography variant="body2" sx={{ display: "inline-flex", whiteSpace: "normal" }}>
                  {!props.isMember && props.alreadyInvited ? inviteAugsLabel : augsLeftLabel}
                </Typography>
                {!(!props.isMember && props.alreadyInvited) && guidance && guidance.exclusiveCount > 0 && (
                  <Typography variant="body2" sx={{ color: "info.main", whiteSpace: "nowrap" }}>
                    ({guidance.exclusiveCount} exclusive)
                  </Typography>
                )}
              </Box>
              {guidance && guidance.focusTags.length > 0 && (
                <Typography
                  variant="body2"
                  color="secondary"
                  sx={{ whiteSpace: "normal", overflowWrap: "break-word", mt: 0.25 }}
                >
                  Focus: {guidance.focusTags.join(" · ")}
                </Typography>
              )}
              {repRange !== null && (
                <Typography
                  variant="body2"
                  color="secondary"
                  sx={{ whiteSpace: "normal", overflowWrap: "break-word", mt: 0.25 }}
                >
                  Rep needed: {repRange}
                </Typography>
              )}
            </>
          ) : (
            <Typography variant="body2" component="div" sx={{ overflowWrap: "break-word" }}>
              <i>{props.faction.getInfo().rumorText}</i>
            </Typography>
          )}

          {inviteRivalryNode}

          {isUnjoinedKnown &&
            (props.isBanned ? (
              <Typography variant="body2" sx={{ color: "warning.main", mt: 0.25, overflowWrap: "break-word" }}>
                {facInfo.enemies.length > 0 ? "Locked out this run (rival joined)" : "Unavailable this run"}
              </Typography>
            ) : joinProgress && joinProgress.totalCount > 0 ? (
              joinProgress.allMet ? (
                <Typography variant="body2" sx={{ color: "success.main", mt: 0.25, overflowWrap: "break-word" }}>
                  Join requirements met — invitation pending!
                </Typography>
              ) : (
                <Typography
                  variant="body2"
                  color="secondary"
                  sx={{ mt: 0.25, whiteSpace: "normal", overflowWrap: "break-word" }}
                >
                  Join ({joinProgress.metCount}/{joinProgress.totalCount} met) · Missing: {missingSummary}
                </Typography>
              )
            ) : null)}
        </Box>
      </Box>

      {props.isMember && (
        <Box
          display="grid"
          sx={{
            alignItems: "center",
            justifyItems: "end",
            textAlign: "right",
            gridAutoFlow: "row",
            flexShrink: 0,
            minWidth: 145,
          }}
        >
          <Typography sx={{ color: Settings.theme.rep, whiteSpace: "nowrap" }}>
            {formatFavor(props.favor)} favor
          </Typography>
          <Typography sx={{ color: Settings.theme.rep, whiteSpace: "nowrap" }}>
            {formatReputation(props.playerReputation)} rep
          </Typography>
          {canDonate && (
            <Typography variant="body2" sx={{ color: "success.main", whiteSpace: "nowrap" }}>
              Donations unlocked
            </Typography>
          )}
          {props.isWorkingHere && (
            <Typography variant="body2" sx={{ color: "info.main", whiteSpace: "nowrap" }}>
              Working
            </Typography>
          )}
        </Box>
      )}
      {hasSavedFavorOnly && (
        <Box
          display="grid"
          sx={{
            alignItems: "center",
            justifyItems: "end",
            textAlign: "right",
            gridAutoFlow: "row",
            flexShrink: 0,
            minWidth: 145,
          }}
        >
          <Typography sx={{ color: Settings.theme.rep, whiteSpace: "nowrap" }}>
            {formatFavor(props.favor)} favor
          </Typography>
          {props.isBanned ? (
            <Typography variant="body2" sx={{ color: Settings.theme.disabled, whiteSpace: "nowrap" }}>
              Unavailable this run
            </Typography>
          ) : canDonate ? (
            <Typography variant="body2" sx={{ color: "warning.main", whiteSpace: "nowrap" }}>
              Donations unlocked
            </Typography>
          ) : facInfo.offersWork() ? (
            <Typography variant="body2" color="secondary" sx={{ whiteSpace: "nowrap" }}>
              +{formatFavor(props.favor)}% rep gain
            </Typography>
          ) : null}
        </Box>
      )}
    </Paper>
  );
});

interface FactionsRootSnapshot {
  allFactions: Faction[];
  guidanceSignature: string;
  playerJoinSig: string;
  joinProgressSignature: string;
  factionListsSig: string;
  favorToDonate: number;
  activeFactionWorkName: FactionName | null;
  rootSig: string;
}

function computeFactionsRootSnapshot(): FactionsRootSnapshot {
  const allFactions = Object.values(Factions);
  const ownedAugsSig = buildOwnedAugsSignature();
  const favorToDonate = favorNeededToDonate();
  const invitedSet = new Set<FactionName>(Player.factionInvitations);
  const savedFavorCandidates: Faction[] = [];
  let revealedSig = "";
  let unjoinedKnownSig = "";
  let factionListsSig = `${Player.factionInvitations.join("\0")}|`;
  let factionStatesSig = "";

  for (let i = 0; i < allFactions.length; ++i) {
    const f = allFactions[i];
    if (isFactionInfoRevealed(f)) {
      revealedSig += `${f.name}:${f.augmentations.length};`;
      if (!f.isMember && !f.alreadyInvited && !f.isBanned) {
        unjoinedKnownSig += `${f.name};`;
      }
    }
    const isMemberBit = f.isMember ? 1 : 0;
    const invitedBit = f.alreadyInvited ? 1 : 0;
    const bannedBit = f.isBanned ? 1 : 0;
    const hasGangBit = Player.hasGangWith(f.name) ? 1 : 0;
    const hasPositiveFavor = Number.isFinite(f.favor) && f.favor > 0;
    const canDonateFavor =
      Number.isFinite(favorToDonate) && favorToDonate >= 0 && Number.isFinite(f.favor) && f.favor >= favorToDonate;
    const positiveFavorBit = hasPositiveFavor ? 1 : 0;
    const canDonateBit = canDonateFavor ? 1 : 0;
    factionListsSig += `${isMemberBit}:${invitedBit}:${f.discovery}:${positiveFavorBit};`;
    factionStatesSig += `${isMemberBit}:${invitedBit}:${bannedBit}:${
      f.discovery
    }:${positiveFavorBit}:${canDonateBit}:${formatFavor(f.favor)}:${formatReputation(
      f.playerReputation,
    )}:${hasGangBit};`;
    if (hasPositiveFavor && !f.isMember && !f.alreadyInvited && !invitedSet.has(f.name)) {
      savedFavorCandidates.push(f);
    }
  }

  if (savedFavorCandidates.length > 1) {
    savedFavorCandidates.sort((a, b) => b.favor - a.favor || a.name.localeCompare(b.name));
  }
  const savedFavorOrderSig = savedFavorCandidates.map((f) => f.name).join("\0");
  factionListsSig += `#${savedFavorOrderSig}`;

  const guidanceSignature = `${ownedAugsSig}|${Player.bitNodeN}|${Player.activeSourceFileLvl(
    Player.bitNodeN,
  )}|${Player.getGangName()}|${currentNodeMults.AugmentationRepCost}|${currentNodeMults.GangUniqueAugs}|${revealedSig}`;
  const playerJoinSig = buildJoinConditionsPlayerSignature(ownedAugsSig);
  const joinProgressSignature = `${unjoinedKnownSig}#${playerJoinSig}`;
  const activeFactionWorkName = isFactionWork(Player.currentWork) ? Player.currentWork.factionName : null;
  const home = GetServer(SpecialServers.Home);
  const shareSig =
    home instanceof Server
      ? `${home.maxRam}:${home.ramUsed}:${home.cpuCores}:${calculateCurrentShareBonus()}`
      : `0:0:1:${calculateCurrentShareBonus()}`;
  const rumorsSig = [...Player.factionRumors].join("\0");
  const formatSettingsSig = `${Settings.disableSuffixes ? 1 : 0}:${Settings.useEngineeringNotation ? 1 : 0}:${
    Settings.fractionalDigits
  }:${Settings.CurrencySymbol}:${Settings.CurrencySymbolAfterValue ? 1 : 0}`;
  const rootSig = `${guidanceSignature}|${joinProgressSignature}|${favorToDonate}|${
    activeFactionWorkName ?? ""
  }|${rumorsSig}|${InvitationsSeen.size}|${
    Player.inGang() ? Player.getGangName() : ""
  }|${savedFavorOrderSig}|${factionStatesSig}|${shareSig}|${formatSettingsSig}`;

  return {
    allFactions,
    guidanceSignature,
    playerJoinSig,
    joinProgressSignature,
    factionListsSig,
    favorToDonate,
    activeFactionWorkName,
    rootSig,
  };
}

export function FactionsRoot(): React.ReactElement {
  const theme = useTheme();
  const rerender = useRerender();
  const [focusFilter, setFocusFilter] = useState<FactionFocusFilter>("all");

  useEffect(() => {
    Player.factionInvitations.forEach((factionName) => {
      InvitationsSeen.add(factionName);
    });
  }, []);

  const snapshot = computeFactionsRootSnapshot();
  const {
    allFactions,
    guidanceSignature,
    playerJoinSig,
    joinProgressSignature,
    factionListsSig,
    favorToDonate,
    activeFactionWorkName,
    rootSig,
  } = snapshot;

  const lastSigRef = useRef<string>(rootSig);
  lastSigRef.current = rootSig;

  useEffect(() => {
    return GameCycleEvents.subscribe(() => {
      const nextSig = computeFactionsRootSnapshot().rootSig;
      if (nextSig !== lastSigRef.current) {
        lastSigRef.current = nextSig;
        rerender();
      }
    });
  }, [rerender]);

  const guidanceByFaction = useMemo(() => {
    const map = new Map<FactionName, FactionAugmentationGuidance>();
    if (!guidanceSignature) {
      return map;
    }
    const ownedOrQueuedAugs = new Set<AugmentationName>();
    for (const aug of Player.augmentations) {
      ownedOrQueuedAugs.add(aug.name);
    }
    for (const aug of Player.queuedAugmentations) {
      ownedOrQueuedAugs.add(aug.name);
    }
    for (const faction of Object.values(Factions)) {
      if (!isFactionInfoRevealed(faction)) {
        continue;
      }
      map.set(
        faction.name,
        getFactionAugmentationGuidance({
          factionName: faction.name,
          availableAugs: getFactionAugmentationsFiltered(faction),
          augmentations: Augmentations,
          getRepCost: (aug) => getAugCost(aug).repCost,
          ownedOrQueuedAugs,
        }),
      );
    }
    return map;
  }, [guidanceSignature]);

  const joinProgressByFaction = useMemo(() => {
    const map = new Map<FactionName, FactionJoinProgress>();
    if (!joinProgressSignature) {
      return map;
    }
    for (const faction of Object.values(Factions)) {
      if (faction.isMember || faction.alreadyInvited || faction.isBanned || !isFactionInfoRevealed(faction)) {
        continue;
      }
      map.set(faction.name, getFactionJoinProgress(faction.getInfo().inviteReqs, Player));
    }
    return map;
  }, [joinProgressSignature]);

  const getGuidanceForFaction = (faction: Faction): FactionAugmentationGuidance | null =>
    guidanceByFaction.get(faction.name) ?? null;

  const renderFactionCard = (faction: Faction, withGuidance: boolean): React.ReactElement => {
    let knownEnemiesKey = "";
    if (!faction.isMember && faction.alreadyInvited) {
      const enemies = faction.getInfo().enemies;
      if (enemies.length > 0) {
        const revealedEnemies: string[] = [];
        for (let i = 0; i < enemies.length; ++i) {
          const enemy = enemies[i];
          const enemyFac = Factions[enemy];
          if (enemyFac != null && isFactionInfoRevealed(enemyFac)) {
            revealedEnemies.push(enemy);
          }
        }
        knownEnemiesKey = revealedEnemies.join("\0");
      }
    }
    return (
      <FactionElement
        key={faction.name}
        faction={faction}
        guidance={withGuidance ? getGuidanceForFaction(faction) : null}
        joinProgress={joinProgressByFaction.get(faction.name) ?? null}
        isMember={faction.isMember}
        alreadyInvited={faction.alreadyInvited}
        isBanned={faction.isBanned}
        discovery={faction.discovery}
        favor={faction.favor}
        playerReputation={faction.playerReputation}
        favorToDonate={favorToDonate}
        hasGang={Player.hasGangWith(faction.name)}
        isWorkingHere={activeFactionWorkName === faction.name}
        knownEnemiesKey={knownEnemiesKey}
        checklistSignature={playerJoinSig}
        rerender={rerender}
      />
    );
  };

  // Display joined factions in the standard order
  const joinedFactions = allFactions.filter((faction) => faction.isMember);
  // Display invitations and rumors in the order they were received
  const invitedFactions = Player.factionInvitations.map((facName) => Factions[facName]).filter((faction) => !!faction);
  const invitedSet = new Set<FactionName>(Player.factionInvitations);
  // Display previously joined factions that hold permanent Favor so players can track Favor & re-join criteria after resets
  const savedFavorFactions = useMemo(() => {
    if (factionListsSig.length === 0) return [];
    const currentInvited = new Set<FactionName>(Player.factionInvitations);
    return Object.values(Factions)
      .filter(
        (faction) =>
          Number.isFinite(faction.favor) &&
          faction.favor > 0 &&
          !faction.isMember &&
          !faction.alreadyInvited &&
          !currentInvited.has(faction.name),
      )
      .sort((a, b) => b.favor - a.favor || a.name.localeCompare(b.name));
  }, [factionListsSig]);
  // Display known unjoined zero-favor factions separately from unrevealed rumors
  const knownFactions = useMemo(() => {
    if (factionListsSig.length === 0) return [];
    const currentInvited = new Set<FactionName>(Player.factionInvitations);
    return Object.values(Factions)
      .filter(
        (faction) =>
          !faction.isMember &&
          !faction.alreadyInvited &&
          !currentInvited.has(faction.name) &&
          !(Number.isFinite(faction.favor) && faction.favor > 0) &&
          faction.discovery === FactionDiscovery.known,
      )
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [factionListsSig]);
  const rumoredFactions = [...Player.factionRumors]
    .map((facName) => Factions[facName])
    .filter(
      (faction) =>
        !!faction &&
        !faction.isMember &&
        !faction.alreadyInvited &&
        !invitedSet.has(faction.name) &&
        !(Number.isFinite(faction.favor) && faction.favor > 0) &&
        faction.discovery !== FactionDiscovery.known,
    );

  const totalRevealedCount =
    joinedFactions.length + invitedFactions.length + savedFavorFactions.length + knownFactions.length;
  const showFilterBar = totalRevealedCount >= 3 || focusFilter !== "all";

  const matchesActiveFilter = (faction: Faction): boolean => {
    if (focusFilter === "all") {
      return true;
    }
    const guidance = getGuidanceForFaction(faction);
    return guidance !== null && matchesFactionFocusFilter(guidance, focusFilter);
  };

  const filteredInvitedFactions = invitedFactions.filter(matchesActiveFilter);
  const filteredJoinedFactions = joinedFactions.filter(matchesActiveFilter);
  const filteredSavedFavorFactions = savedFavorFactions.filter(matchesActiveFilter);
  const filteredKnownFactions = knownFactions.filter(matchesActiveFilter);
  const visibleRumoredFactions = focusFilter === "all" ? rumoredFactions : [];

  const gangFaction = Player.inGang() ? Player.getGangFaction() : null;
  const showGangCard = gangFaction !== null && matchesActiveFilter(gangFaction);
  const filteredNonGangJoined = filteredJoinedFactions.filter((faction) => Player.getGangName() !== faction.name);
  const hasJoinedColumn = showGangCard || focusFilter === "all" || filteredNonGangJoined.length > 0;

  const hasAnyFilteredMatch =
    focusFilter === "all" ||
    filteredInvitedFactions.length > 0 ||
    filteredNonGangJoined.length > 0 ||
    showGangCard ||
    filteredSavedFavorFactions.length > 0 ||
    filteredKnownFactions.length > 0;

  return (
    <Container disableGutters maxWidth="lg" sx={{ mx: 0, mb: 10, pr: { md: "200px" } }}>
      <Typography variant="h4">
        Factions
        <Tooltip
          title={
            <Typography>
              Throughout the game you may receive invitations from factions. There are many different factions, and each
              faction has different criteria for determining its potential members. Joining a faction and furthering its
              cause is crucial to progressing in the game and unlocking endgame content.
            </Typography>
          }
        >
          <Info sx={{ ml: 1, mb: 0 }} color="info" />
        </Tooltip>
      </Typography>

      {showFilterBar && (
        <Box
          role="group"
          aria-label="Filter factions by focus"
          sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 0.75, my: 1.25 }}
        >
          <Typography variant="body2" color="secondary" sx={{ mr: 0.5 }}>
            Filter:
          </Typography>
          {FOCUS_FILTER_OPTIONS.map((opt) => {
            const active = focusFilter === opt.key;
            return (
              <Button
                key={opt.key}
                size="small"
                aria-pressed={active}
                onClick={() => setFocusFilter(opt.key)}
                sx={
                  active
                    ? {
                        borderColor: Settings.theme.primary,
                        backgroundColor: Settings.theme.welllight,
                        fontWeight: "bold",
                      }
                    : undefined
                }
              >
                {opt.label}
              </Button>
            );
          })}
        </Box>
      )}

      {!hasAnyFilteredMatch && (
        <Paper sx={{ p: 1.5, my: 1.5 }}>
          <Typography color="secondary">No factions match this filter.</Typography>
          <Button size="small" sx={{ mt: 1 }} onClick={() => setFocusFilter("all")}>
            Reset filter
          </Button>
        </Paper>
      )}

      <Box
        display="grid"
        sx={{
          gap: 1,
          gridTemplateColumns:
            filteredInvitedFactions.length > 0 && hasJoinedColumn ? "minmax(0, 1fr) minmax(0, 2fr)" : "minmax(0, 1fr)",
          [theme.breakpoints.down("lg")]: {
            gridTemplateColumns: "minmax(0, 1fr)",
            "& > span:nth-of-type(1)": { order: 1 },
          },
          gridTemplateRows: "minmax(0, 1fr)",
          "& > span": {
            minWidth: 0,
          },
          "& > span > .MuiBox-root": {
            display: "grid",
            gridAutoRows: "minmax(70px, auto)",
            gap: 1,
          },
        }}
      >
        {filteredInvitedFactions.length > 0 && (
          <span className="factions-invites">
            <Typography variant="h5" color="primary">
              Faction Invitations
            </Typography>
            <Box>{filteredInvitedFactions.map((faction) => renderFactionCard(faction, true))}</Box>
          </span>
        )}

        {hasJoinedColumn && (
          <span className="factions-joined">
            {showGangCard && gangFaction && (
              <>
                <Typography variant="h5" color="primary">
                  Your Gang
                </Typography>
                <Box>{renderFactionCard(gangFaction, true)}</Box>
              </>
            )}
            {(focusFilter === "all" || filteredNonGangJoined.length > 0) && (
              <>
                <Typography variant="h5" color="primary">
                  Your Factions
                </Typography>
                <Box>
                  {filteredNonGangJoined.length > 0 ? (
                    filteredNonGangJoined.map((faction) => renderFactionCard(faction, true))
                  ) : (
                    <Typography>You have not yet joined any Factions.</Typography>
                  )}
                </Box>
              </>
            )}
          </span>
        )}
      </Box>
      {filteredSavedFavorFactions.length > 0 && (
        <Box className="factions-saved-favor" sx={{ mt: 2 }}>
          <Typography variant="h5" color="primary">
            Saved Favor (Previously Joined)
          </Typography>
          <Typography variant="body2" color="secondary" sx={{ mb: 1 }}>
            Your earned Favor carries over across resets (+1% reputation gain per Favor). Hover a faction name to see
            its re-join requirements.
          </Typography>
          <Box sx={{ display: "grid", gap: 1, gridAutoRows: "minmax(70px, auto)" }}>
            {filteredSavedFavorFactions.map((faction) => renderFactionCard(faction, true))}
          </Box>
        </Box>
      )}
      {filteredKnownFactions.length > 0 && (
        <Box className="factions-known" sx={{ mt: 2 }}>
          <Typography variant="h5" color="primary">
            Known Factions
          </Typography>
          <Typography variant="body2" color="secondary" sx={{ mb: 1 }}>
            Factions you have previously encountered. Hover a faction name for its full join checklist.
          </Typography>
          <Box sx={{ display: "grid", gap: 1, gridAutoRows: "minmax(70px, auto)" }}>
            {filteredKnownFactions.map((faction) => renderFactionCard(faction, true))}
          </Box>
        </Box>
      )}
      <Box sx={{ my: "15px" }}>
        <Typography variant="h5" color="primary">
          Share RAM
        </Typography>
        <ShareOption rerender={rerender} />
      </Box>
      <Box className="factions-rumors">
        {visibleRumoredFactions.length > 0 && (
          <>
            <Typography variant="h5" color="primary">
              Rumors
            </Typography>
            <Box style={{ display: "grid", gap: 1, gridAutoRows: "minmax(70px, auto)" }}>
              {visibleRumoredFactions.map((faction) => renderFactionCard(faction, false))}
            </Box>
          </>
        )}
      </Box>
    </Container>
  );
}
