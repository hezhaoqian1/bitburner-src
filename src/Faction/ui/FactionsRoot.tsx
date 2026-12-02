import React, { useEffect, useState } from "react";
import { Explore, Info, LastPage, LocalPolice, NewReleases, Report, SportsMma } from "@mui/icons-material";
import { Box, Button, Container, Paper, Tooltip, Typography, useTheme } from "@mui/material";

import { Player } from "@player";
import { AugmentationName, FactionName, FactionDiscovery } from "@enums";

import { Augmentations } from "../../Augmentation/Augmentations";
import { getAugCost } from "../../Augmentation/AugmentationHelpers";
import { Settings } from "../../Settings/Settings";
import { formatFavor, formatReputation } from "../../ui/formatNumber";
import { Page, Router } from "../../ui/Router";
import { useCycleRerender } from "../../ui/React/hooks";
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

const JoinChecklist = (props: { faction: Faction }): React.ReactElement => {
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
};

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
  /** Rerender function to force the entire FactionsRoot to rerender */
  rerender: () => void;
}
const FactionElement = (props: FactionElementProps): React.ReactElement => {
  const facInfo = props.faction.getInfo();
  const revealed = isFactionInfoRevealed(props.faction);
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

  const hasSavedFavorOnly =
    !props.faction.isMember &&
    !props.faction.alreadyInvited &&
    Number.isFinite(props.faction.favor) &&
    props.faction.favor > 0;
  const showRightMetrics = props.faction.isMember || hasSavedFavorOnly;
  const favorToDonate = favorNeededToDonate();
  const canDonate =
    !props.faction.isBanned &&
    facInfo.offersWork() &&
    !Player.hasGangWith(props.faction.name) &&
    Number.isFinite(favorToDonate) &&
    favorToDonate >= 0 &&
    props.faction.favor >= favorToDonate;
  const isWorkingHere = isFactionWork(Player.currentWork) && Player.currentWork.factionName === props.faction.name;

  const isUnjoinedKnown = !props.faction.isMember && !props.faction.alreadyInvited && revealed;
  const joinProgress =
    isUnjoinedKnown && !props.faction.isBanned ? getFactionJoinProgress(facInfo.inviteReqs, Player) : null;

  let inviteRivalryNode: React.ReactNode = null;
  if (!props.faction.isMember && props.faction.alreadyInvited) {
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
      const knownEnemies = facInfo.enemies.filter((enemy) => {
        const enemyFac = Factions[enemy];
        return enemyFac != null && isFactionInfoRevealed(enemyFac);
      });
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

  const showChecklistCue = revealed && !props.faction.isMember && !props.faction.isBanned;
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
        {props.faction.isMember ? (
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
        ) : props.faction.alreadyInvited ? (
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
                    <JoinChecklist faction={props.faction} />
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
              {Player.hasGangWith(props.faction.name) && (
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
                      {!props.faction.isMember && (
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
                {!Player.hasGangWith(props.faction.name) && (
                  <Box component="span" sx={{ display: "inline-flex", alignItems: "center" }}>
                    <WorkTypesOffered faction={props.faction} />
                  </Box>
                )}
                <Typography variant="body2" sx={{ display: "inline-flex", whiteSpace: "normal" }}>
                  {!props.faction.isMember && props.faction.alreadyInvited ? inviteAugsLabel : augsLeftLabel}
                </Typography>
                {!(!props.faction.isMember && props.faction.alreadyInvited) &&
                  guidance &&
                  guidance.exclusiveCount > 0 && (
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
            (props.faction.isBanned ? (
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

      {props.faction.isMember && (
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
            {formatFavor(props.faction.favor)} favor
          </Typography>
          <Typography sx={{ color: Settings.theme.rep, whiteSpace: "nowrap" }}>
            {formatReputation(props.faction.playerReputation)} rep
          </Typography>
          {canDonate && (
            <Typography variant="body2" sx={{ color: "success.main", whiteSpace: "nowrap" }}>
              Donations unlocked
            </Typography>
          )}
          {isWorkingHere && (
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
            {formatFavor(props.faction.favor)} favor
          </Typography>
          {props.faction.isBanned ? (
            <Typography variant="body2" sx={{ color: Settings.theme.disabled, whiteSpace: "nowrap" }}>
              Unavailable this run
            </Typography>
          ) : canDonate ? (
            <Typography variant="body2" sx={{ color: "warning.main", whiteSpace: "nowrap" }}>
              Donations unlocked
            </Typography>
          ) : facInfo.offersWork() ? (
            <Typography variant="body2" color="secondary" sx={{ whiteSpace: "nowrap" }}>
              +{formatFavor(props.faction.favor)}% rep gain
            </Typography>
          ) : null}
        </Box>
      )}
    </Paper>
  );
};

export function FactionsRoot(): React.ReactElement {
  const theme = useTheme();
  const rerender = useCycleRerender();
  const [focusFilter, setFocusFilter] = useState<FactionFocusFilter>("all");

  useEffect(() => {
    Player.factionInvitations.forEach((factionName) => {
      InvitationsSeen.add(factionName);
    });
  }, []);

  const ownedOrQueuedAugs = new Set<AugmentationName>();
  for (const aug of Player.augmentations) {
    ownedOrQueuedAugs.add(aug.name);
  }
  for (const aug of Player.queuedAugmentations) {
    ownedOrQueuedAugs.add(aug.name);
  }

  const guidanceByFaction = new Map<FactionName, FactionAugmentationGuidance>();
  const getGuidanceForFaction = (faction: Faction): FactionAugmentationGuidance | null => {
    if (!isFactionInfoRevealed(faction)) {
      return null;
    }
    const cached = guidanceByFaction.get(faction.name);
    if (cached) {
      return cached;
    }
    const computed = getFactionAugmentationGuidance({
      factionName: faction.name,
      availableAugs: getFactionAugmentationsFiltered(faction),
      augmentations: Augmentations,
      getRepCost: (aug) => getAugCost(aug).repCost,
      ownedOrQueuedAugs,
    });
    guidanceByFaction.set(faction.name, computed);
    return computed;
  };

  // Display joined factions in the standard order
  const joinedFactions = Object.values(Factions).filter((faction) => faction.isMember);
  // Display invitations and rumors in the order they were received
  const invitedFactions = Player.factionInvitations.map((facName) => Factions[facName]).filter((faction) => !!faction);
  const invitedSet = new Set<FactionName>(Player.factionInvitations);
  // Display previously joined factions that hold permanent Favor so players can track Favor & re-join criteria after resets
  const savedFavorFactions = Object.values(Factions)
    .filter(
      (faction) =>
        Number.isFinite(faction.favor) &&
        faction.favor > 0 &&
        !faction.isMember &&
        !faction.alreadyInvited &&
        !invitedSet.has(faction.name),
    )
    .sort((a, b) => b.favor - a.favor || a.name.localeCompare(b.name));
  // Display known unjoined zero-favor factions separately from unrevealed rumors
  const knownFactions = Object.values(Factions)
    .filter(
      (faction) =>
        !faction.isMember &&
        !faction.alreadyInvited &&
        !invitedSet.has(faction.name) &&
        !(Number.isFinite(faction.favor) && faction.favor > 0) &&
        faction.discovery === FactionDiscovery.known,
    )
    .sort((a, b) => a.name.localeCompare(b.name));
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
            <Box>
              {filteredInvitedFactions.map((faction) => (
                <FactionElement
                  key={faction.name}
                  faction={faction}
                  guidance={getGuidanceForFaction(faction)}
                  rerender={rerender}
                />
              ))}
            </Box>
          </span>
        )}

        {hasJoinedColumn && (
          <span className="factions-joined">
            {showGangCard && gangFaction && (
              <>
                <Typography variant="h5" color="primary">
                  Your Gang
                </Typography>
                <Box>
                  <FactionElement
                    key={gangFaction.name}
                    faction={gangFaction}
                    guidance={getGuidanceForFaction(gangFaction)}
                    rerender={rerender}
                  />
                </Box>
              </>
            )}
            {(focusFilter === "all" || filteredNonGangJoined.length > 0) && (
              <>
                <Typography variant="h5" color="primary">
                  Your Factions
                </Typography>
                <Box>
                  {filteredNonGangJoined.length > 0 ? (
                    filteredNonGangJoined.map((faction) => (
                      <FactionElement
                        key={faction.name}
                        faction={faction}
                        guidance={getGuidanceForFaction(faction)}
                        rerender={rerender}
                      />
                    ))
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
            {filteredSavedFavorFactions.map((faction) => (
              <FactionElement
                key={faction.name}
                faction={faction}
                guidance={getGuidanceForFaction(faction)}
                rerender={rerender}
              />
            ))}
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
            {filteredKnownFactions.map((faction) => (
              <FactionElement
                key={faction.name}
                faction={faction}
                guidance={getGuidanceForFaction(faction)}
                rerender={rerender}
              />
            ))}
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
              {visibleRumoredFactions.map((faction) => (
                <FactionElement key={faction.name} faction={faction} guidance={null} rerender={rerender} />
              ))}
            </Box>
          </>
        )}
      </Box>
    </Container>
  );
}
