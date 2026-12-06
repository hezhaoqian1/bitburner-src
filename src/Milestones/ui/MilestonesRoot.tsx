import { Milestones } from "../Milestones";
import { Milestone } from "../Milestone";
import * as React from "react";

import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Container from "@mui/material/Container";
import Paper from "@mui/material/Paper";
import Typography from "@mui/material/Typography";

import { AugmentationName, CityName, CompletedProgramName, FactionDiscovery, FactionName } from "@enums";
import { Player } from "@player";
import { Factions } from "../../Faction/Factions";
import { GetServer } from "../../Server/AllServers";
import { Server } from "../../Server/Server";
import { formatFavor } from "../../ui/formatNumber";
import { useCycleRerender } from "../../ui/React/hooks";
import { Page, Router } from "../../ui/Router";
import { getSavedFavorCount, hasPostResetProgress } from "../postResetRecovery";
import { PostResetRecoveryBanner } from "./PostResetRecoveryBanner";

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

const PORT_OPENER_PROGRAMS: readonly CompletedProgramName[] = [
  CompletedProgramName.bruteSsh,
  CompletedProgramName.ftpCrack,
  CompletedProgramName.relaySmtp,
  CompletedProgramName.httpWorm,
  CompletedProgramName.sqlInject,
];

const CITY_TECH_VENDOR_NAME: Partial<Record<CityName, string>> = {
  [CityName.Sector12]: "Alpha Enterprises",
  [CityName.Aevum]: "NetLink Technologies",
  [CityName.Volhaven]: "CompuTek",
  [CityName.Ishima]: "Omega Software",
};

const CITY_UNIVERSITY_NAME: Partial<Record<CityName, string>> = {
  [CityName.Sector12]: "Rothman University",
  [CityName.Aevum]: "Summit University",
  [CityName.Volhaven]: "ZB Institute of Technology",
};

function renderEarlyCsecGuidance(index: number): React.ReactNode {
  if (index !== 0 && index !== 1) return null;
  const csec = GetServer("CSEC");
  if (!(csec instanceof Server)) return null;

  if (index === 0) {
    const openPorts = csec.openPortCount ?? 0;
    const reqPorts = csec.numOpenPortsRequired ?? 1;
    const ownedOpeners = PORT_OPENER_PROGRAMS.filter((prog) => Player.hasProgram(prog));
    const firstOwnedOpener = ownedOpeners[0] ?? null;

    let message: React.ReactNode;
    let actions: React.ReactNode;
    if (openPorts < reqPorts && firstOwnedOpener === null) {
      const hasTor = Player.hasTorRouter();
      const localVendor = CITY_TECH_VENDOR_NAME[Player.city] ?? null;
      message = (
        <>
          CSEC ports:{" "}
          <b>
            {openPorts}/{reqPorts}
          </b>
          . Needs <code>BruteSSH.exe</code> — craft it in <b>Create Program</b> (Hacking 50)
          {hasTor ? (
            <>
              , or enter <code>buy BruteSSH.exe</code> ($500k) in Terminal.
            </>
          ) : localVendor !== null ? (
            <>
              , or buy a <b>$200k TOR router</b> (<b>City &rarr; {localVendor}</b>) and enter{" "}
              <code>buy BruteSSH.exe</code> ($500k) in Terminal.
            </>
          ) : (
            <>
              , or travel to <b>Sector-12</b> / <b>Aevum</b> / <b>Volhaven</b> / <b>Ishima</b> for a Tech Vendor{" "}
              <b>$200k TOR router</b> and enter <code>buy BruteSSH.exe</code> ($500k) in Terminal.
            </>
          )}
        </>
      );
      actions = (
        <>
          <Button size="small" onClick={() => Router.toPage(Page.CreateProgram)}>
            Create Program
          </Button>
          {hasTor ? (
            <Button size="small" onClick={() => Router.toPage(Page.Terminal)}>
              Go to Terminal
            </Button>
          ) : localVendor !== null ? (
            <Button size="small" onClick={() => Router.toPage(Page.City)}>
              Go to City
            </Button>
          ) : (
            <Button size="small" onClick={() => Router.toPage(Page.Travel)}>
              Go to Travel
            </Button>
          )}
        </>
      );
    } else if (openPorts < reqPorts && firstOwnedOpener !== null) {
      message = (
        <>
          CSEC ports:{" "}
          <b>
            {openPorts}/{reqPorts}
          </b>
          . Find <code>CSEC</code> with <code>scan-analyze 2</code> in Terminal, connect to it, enter{" "}
          <code>run {firstOwnedOpener}</code>
          {reqPorts > 1 ? " (plus enough port openers)" : ""}, then <code>run NUKE.exe</code>.
        </>
      );
      actions = (
        <Button size="small" onClick={() => Router.toPage(Page.Terminal)}>
          Go to Terminal
        </Button>
      );
    } else {
      message = (
        <>
          CSEC ports:{" "}
          <b>
            {openPorts}/{reqPorts}
          </b>{" "}
          (ready). Find <code>CSEC</code> with <code>scan-analyze 2</code>, connect to it, and enter{" "}
          <code>run NUKE.exe</code> in Terminal.
        </>
      );
      actions = (
        <Button size="small" onClick={() => Router.toPage(Page.Terminal)}>
          Go to Terminal
        </Button>
      );
    }

    return (
      <Box sx={{ ml: 2.5, mt: 0.75, mb: 1.25, pl: 1.5, borderLeft: "2px solid", borderColor: "secondary.main" }}>
        <Typography variant="body2" color="secondary" sx={{ maxWidth: "75ch" }}>
          {message}
        </Typography>
        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, mt: 0.75 }}>{actions}</Box>
      </Box>
    );
  }

  // Never advise running `backdoor` before CSEC has root access (e.g. post-reset / late-game saves).
  if (!csec.hasAdminRights) return null;

  const playerHack = Math.floor(Number.isFinite(Player.skills.hacking) ? Player.skills.hacking : 1);
  const reqHack =
    typeof csec.requiredHackingSkill === "number" && Number.isFinite(csec.requiredHackingSkill)
      ? csec.requiredHackingSkill
      : 1;
  const ready = playerHack >= reqHack;
  const localUniversity = CITY_UNIVERSITY_NAME[Player.city] ?? null;

  return (
    <Box sx={{ ml: 2.5, mt: 0.75, mb: 1.25, pl: 1.5, borderLeft: "2px solid", borderColor: "secondary.main" }}>
      <Typography variant="body2" color="secondary" sx={{ maxWidth: "75ch" }}>
        Hacking:{" "}
        <b>
          {playerHack} / {reqHack}
        </b>
        {ready ? (
          <>
            {" "}
            <Box component="span" sx={{ color: "success.main", fontWeight: 700 }}>
              (Ready!)
            </Box>{" "}
            Connect to <code>CSEC</code> (find the path with <code>scan-analyze 2</code>) and enter{" "}
            <code>backdoor</code> in Terminal.
          </>
        ) : localUniversity !== null ? (
          <>
            . Train free Computer Science at <b>City &rarr; {localUniversity}</b> or run scripts to level up, then
            connect to <code>CSEC</code> and enter <code>backdoor</code> in Terminal.
          </>
        ) : (
          <>
            . Run scripts to level up (or travel to <b>Sector-12</b> / <b>Aevum</b> / <b>Volhaven</b> for a free
            University CS course), then connect to <code>CSEC</code> and enter <code>backdoor</code> in Terminal.
          </>
        )}
      </Typography>
      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, mt: 0.75 }}>
        {!ready &&
          (localUniversity !== null ? (
            <Button size="small" onClick={() => Router.toPage(Page.City)}>
              Go to City
            </Button>
          ) : (
            <Button size="small" onClick={() => Router.toPage(Page.Travel)}>
              Go to Travel
            </Button>
          ))}
        <Button size="small" onClick={() => Router.toPage(Page.Terminal)}>
          Go to Terminal
        </Button>
      </Box>
    </Box>
  );
}

export function MilestonesRoot(): JSX.Element {
  useCycleRerender();

  const n = highestMilestone(Milestones);
  const showFlightHeading = Player.hasProgram(CompletedProgramName.flight) || n >= 9;
  const milestones = Milestones.map((milestone: Milestone, i: number) => {
    if (i <= n + 1) {
      const fulfilled = milestone.fulfilled();
      const title = milestone.title();
      const msgMatch = !fulfilled ? title.match(MSG_FILE_PATTERN) : null;
      return (
        <React.Fragment key={i}>
          <Typography>
            [{fulfilled ? "x" : " "}] {title}
            {msgMatch && (
              <Box component="span" sx={{ color: "secondary.main", ml: 1, fontSize: "0.9em" }}>
                (run &quot;cat {msgMatch[1]}&quot; in Terminal)
              </Box>
            )}
          </Typography>
          {!fulfilled && i === n + 1 && renderEarlyCsecGuidance(i)}
        </React.Fragment>
      );
    }
    return null;
  });

  const installedAugCount = Player.augmentations.length;
  const factionsWithFavorCount = getSavedFavorCount();
  const showPostResetProgress = hasPostResetProgress();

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
          {showFlightHeading ? "Completing fl1ght.exe" : "Progression Milestones"}
        </Typography>
        {milestones}

        {showPostResetProgress && (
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

            <PostResetRecoveryBanner variant="milestones" />
          </>
        )}
      </Box>
    </Container>
  );
}
