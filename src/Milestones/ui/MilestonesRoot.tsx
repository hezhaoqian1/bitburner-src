import { Milestones } from "../Milestones";
import { Milestone } from "../Milestone";
import * as React from "react";

import Box from "@mui/material/Box";
import Container from "@mui/material/Container";
import Paper from "@mui/material/Paper";
import Typography from "@mui/material/Typography";

import { AugmentationName, FactionDiscovery, FactionName } from "@enums";
import { Player } from "@player";
import { Factions } from "../../Faction/Factions";
import { favorNeededToDonate } from "../../Faction/formulas/donation";
import { formatFavor } from "../../ui/formatNumber";
import { useCycleRerender } from "../../ui/React/hooks";

const MSG_FILE_PATTERN = /\b([a-z0-9_-]+\.msg)\b/i;

const HackingProgressionFactions: readonly FactionName[] = [
  FactionName.CyberSec,
  FactionName.NiteSec,
  FactionName.TheBlackHand,
  FactionName.BitRunners,
];

function highestMilestone(milestones: Milestone[]): number {
  let n = -1;
  for (let i = 0; i < milestones.length; i++) {
    if (milestones[i].fulfilled()) n = i;
  }

  return n;
}

export function MilestonesRoot(): JSX.Element {
  useCycleRerender();

  const n = highestMilestone(Milestones);
  const milestones = Milestones.map((milestone: Milestone, i: number) => {
    if (i <= n + 1) {
      const fulfilled = milestone.fulfilled();
      const title = milestone.title();
      const msgMatch = !fulfilled ? title.match(MSG_FILE_PATTERN) : null;
      return (
        <Typography key={i}>
          [{fulfilled ? "x" : " "}] {title}
          {msgMatch && (
            <Box component="span" sx={{ color: "secondary.main", ml: 1, fontSize: "0.9em" }}>
              (run &quot;cat {msgMatch[1]}&quot; in Terminal)
            </Box>
          )}
        </Typography>
      );
    }
    return null;
  });

  const installedAugCount = Player.augmentations.length;
  const factionsWithFavorCount = Object.values(Factions).filter((f) => f.favor > 0).length;
  const hasPostResetProgress = installedAugCount > 0 || factionsWithFavorCount > 0;
  const favorToDonate = favorNeededToDonate();

  const reachedHackingFactions = HackingProgressionFactions.map((factionName) => {
    const faction = Factions[factionName];
    const nonNfgAugs = faction.augmentations.filter((aug) => aug !== AugmentationName.NeuroFluxGovernor);
    const ownedCount = nonNfgAugs.filter((augName) =>
      Player.augmentations.some((owned) => owned.name === augName),
    ).length;
    // Only display a faction once the player has actually encountered it (never leak unreached factions via shared augs like BitWire)
    const reached =
      faction.favor > 0 || faction.isMember || faction.alreadyInvited || faction.discovery === FactionDiscovery.known;
    return { faction, ownedCount, totalCount: nonNfgAugs.length, reached };
  }).filter((entry) => entry.reached);

  return (
    <Container disableGutters maxWidth="lg" sx={{ mx: 0, pr: { md: "180px" } }}>
      <Typography variant="h4">Milestones</Typography>
      <Box mx={2}>
        <Typography>
          Milestones don&apos;t reward you for completing them. They are here to guide you if you&apos;re lost. Per-run
          server and faction milestones reset when you install Augmentations, while your installed Augmentations and
          Faction Favor carry over permanently.
        </Typography>
        <br />

        <Typography variant="h6" color="primary">
          Completing fl1ght.exe
        </Typography>
        {milestones}

        {hasPostResetProgress && (
          <>
            <Paper sx={{ p: 1.5, my: 2 }}>
              <Typography variant="h6" color="primary" sx={{ mb: 0.5 }}>
                Permanent Progress (Kept Across Resets)
              </Typography>
              <Typography>
                Installed Augmentations: <b>{installedAugCount}</b> (active multipliers shown on the Stats page)
              </Typography>
              {factionsWithFavorCount > 0 && (
                <Typography>
                  Factions with saved Favor: <b>{factionsWithFavorCount}</b> (view details &amp; re-join requirements on
                  the Factions page)
                </Typography>
              )}
              {reachedHackingFactions.length > 0 && (
                <Box sx={{ mt: 1 }}>
                  {reachedHackingFactions.map(({ faction, ownedCount, totalCount }) => {
                    const completeTag = totalCount > 0 && ownedCount >= totalCount ? " — Complete" : "";
                    const favorTag = faction.favor > 0 ? ` (Saved Favor: ${formatFavor(faction.favor)})` : "";
                    return (
                      <Typography key={faction.name} variant="body2" color="secondary">
                        - {faction.name}: {ownedCount} / {totalCount} Augmentations installed{completeTag}
                        {favorTag}
                      </Typography>
                    );
                  })}
                </Box>
              )}
            </Paper>

            <Paper sx={{ p: 1.5, my: 2 }}>
              <Typography variant="h6" color="primary" sx={{ mb: 0.5 }}>
                New Run Quick Start
              </Typography>
              <Typography variant="body2">
                1. <b>Restart your scripts on home:</b> Open Terminal and type <b>ls</b> — your scripts and home
                RAM/cores are preserved (just stopped on reset). Re-run your starter script against <b>n00dles</b>.
              </Typography>
              <Typography variant="body2" sx={{ mt: 0.5 }}>
                2. <b>Rebuild Hacking from Level 1 fast:</b> Run hacking scripts on <b>n00dles</b> or study{" "}
                <b>Computer Science</b> for free at <b>City -&gt; Rothman University</b>.
              </Typography>
              <Typography variant="body2" sx={{ mt: 0.5 }}>
                3. <b>Re-unlock port openers &amp; faction servers:</b> Buy the <b>TOR router</b> (
                <b>City -&gt; V Tech Vendor</b>, $200k) and use <b>buy -l</b> or <b>Create Program</b> to re-root and{" "}
                <b>backdoor</b> target servers faster with your permanent multipliers.
              </Typography>
              <Typography variant="body2" sx={{ mt: 0.5 }}>
                4. <b>Leverage your saved Favor:</b> Check the <b>Factions</b> page to track your permanent Favor (+1%
                reputation gain per Favor
                {Number.isFinite(favorToDonate) && favorToDonate > 0
                  ? `; reaching ${favorToDonate} Favor unlocks cash donations`
                  : ""}
                ).
              </Typography>
            </Paper>
          </>
        )}
      </Box>
    </Container>
  );
}
