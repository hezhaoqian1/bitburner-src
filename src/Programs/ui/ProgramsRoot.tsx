import React, { useEffect } from "react";
import { Box, Typography, Button, Container, Paper, Tooltip } from "@mui/material";
import { Check, Lock, Create } from "@mui/icons-material";

import { Player } from "@player";
import { CompletedProgramName } from "@enums";
import { Page, Router } from "../../ui/Router";
import { Settings } from "../../Settings/Settings";

import { Programs } from "../Programs";
import { CreateProgramWork, isCreateProgramWork } from "../../Work/CreateProgramWork";
import { useCycleRerender } from "../../ui/React/hooks";
import { Factions } from "../../Faction/Factions";
import { calculateIntelligenceBonus } from "../../PersonObjects/formulas/intelligence";
import { convertTimeMsToTimeElapsedString } from "../../utils/StringHelperFunctions";

export const ProgramsSeen = new Set<string>();

export function ProgramsRoot(): React.ReactElement {
  useCycleRerender();

  const programs = [...Object.values(Programs)]
    .filter((prog) => {
      const create = prog.create;
      if (create === null) return false;
      if (prog.name === CompletedProgramName.bitFlume) {
        return create.req();
      }
      return true;
    })
    .sort((a, b) => {
      if (Player.hasProgram(a.name)) return 1;
      if (Player.hasProgram(b.name)) return -1;
      return (a.create?.level ?? 0) - (b.create?.level ?? 0);
    });

  useEffect(() => {
    programs.forEach((p) => {
      ProgramsSeen.add(p.name);
    });
  });

  const getHackingLevelRemaining = (lvl: number): number => {
    return Math.ceil(Math.max(lvl - (Player.skills.hacking + Player.skills.intelligence / 2), 0));
  };

  const getProgCompletion = (name: string): number => {
    const prefix = `${name}-`;
    let maxCompletion = -1;
    for (const programFile of Player.getHomeComputer().programs) {
      if (!programFile.startsWith(prefix) || !programFile.endsWith("%-INC")) {
        continue;
      }
      const res = programFile.split("-");
      if (res.length !== 3) {
        continue;
      }
      const percComplete = Number(res[1].slice(0, -1));
      if (!Number.isFinite(percComplete) || percComplete < 0 || percComplete >= 100) {
        continue;
      }
      if (percComplete > maxCompletion) {
        maxCompletion = percComplete;
      }
    }
    return maxCompletion;
  };

  const hasPostResetProgress =
    Player.augmentations.length > 0 || Object.values(Factions).some((f) => Number.isFinite(f.favor) && f.favor > 0);

  return (
    <Container disableGutters maxWidth="lg" sx={{ mx: 0, mb: 10, pr: { md: "180px" } }}>
      <Typography variant="h4">Create program</Typography>
      <Typography>
        This page displays any programs that you are able to create. Writing the code for a program takes time, which
        can vary based on how complex the program is. If you are working on creating a program you can cancel at any
        time. Your progress will be saved and you can continue later.
      </Typography>
      <Typography color="secondary" sx={{ mt: 1 }}>
        {Player.hasTorRouter()
          ? "Tip: Higher Hacking speeds up coding, and paused progress is saved on 'home' (*-INC). Since you own a TOR router, you can also buy programs instantly in Terminal with 'buy -l'."
          : "Tip: Higher Hacking speeds up coding, and paused progress is saved on 'home' (*-INC). Or buy a TOR router ($200k at a Tech Vendor 'V' in City) to buy programs instantly in Terminal with 'buy -l'."}
      </Typography>
      {hasPostResetProgress && !Player.hasProgram(CompletedProgramName.bruteSsh) && !Player.hasTorRouter() && (
        <Typography color="secondary" sx={{ mt: 0.75 }}>
          Programs (besides NUKE.exe and augmentation-granted tools) reset when you install Augmentations — your
          permanent Hacking multipliers rebuild levels faster, or buy a TOR router ($200k at Tech Vendor &apos;V&apos;
          in City) for &apos;buy -l&apos;.
        </Typography>
      )}

      <Box sx={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", my: 1 }}>
        {programs.map((program) => {
          const create = program.create;
          if (create === null) return <></>;
          const curCompletion = getProgCompletion(program.name);
          const hackingLevelRemaining = getHackingLevelRemaining(create.level);
          const isWorkingOnThis =
            isCreateProgramWork(Player.currentWork) && Player.currentWork.programName === program.name;
          const isUnlockedUnowned = !Player.hasProgram(program.name) && create.req();
          let estMs = 0;
          if (isUnlockedUnowned) {
            const reqLvl = Math.max(1, Number.isFinite(create.level) ? create.level : 1);
            const rawMult =
              (Player.skills.hacking / reqLvl) * calculateIntelligenceBonus(Player.skills.intelligence, 3);
            const rawSkillMult = 1 + (rawMult - 1) / 5;
            const skillMult = Number.isFinite(rawSkillMult) && rawSkillMult > 0 ? rawSkillMult : 1;
            let remainingUnits: number;
            if (isWorkingOnThis && isCreateProgramWork(Player.currentWork)) {
              remainingUnits = Math.max(0, Player.currentWork.unitNeeded() - Player.currentWork.unitCompleted);
            } else if (curCompletion !== -1) {
              remainingUnits = create.time * (1 - curCompletion / 100);
            } else {
              remainingUnits = create.time;
            }
            estMs = remainingUnits / skillMult;
          }

          return (
            <Box
              component={Paper}
              sx={{ p: 1, opacity: Player.hasProgram(program.name) ? 0.75 : 1 }}
              key={program.name}
            >
              <>
                <Typography variant="h6" sx={{ display: "flex", alignItems: "center", flexWrap: "wrap" }}>
                  {(Player.hasProgram(program.name) && <Check sx={{ mr: 1 }} />) ||
                    (create.req() && <Create sx={{ mr: 1 }} />) || <Lock sx={{ mr: 1 }} />}
                  {program.name}
                </Typography>
                {isUnlockedUnowned &&
                  (isWorkingOnThis ? (
                    //Button if the program is currently being worked on
                    <Button
                      sx={{ my: 1, width: "100%" }}
                      onClick={(event) => {
                        if (!event.isTrusted) return;
                        Player.startFocusing();
                        Router.toPage(Page.Work);
                      }}
                    >
                      Resume focus
                    </Button>
                  ) : (
                    //Button if the program is not currently worked on
                    <Button
                      sx={{ my: 1, width: "100%" }}
                      onClick={(event) => {
                        if (!event.isTrusted) return;
                        if (isCreateProgramWork(Player.currentWork)) {
                          Player.finishWork(true);
                        }
                        Player.startWork(new CreateProgramWork({ singularity: false, programName: program.name }));
                        Player.startFocusing();
                        Router.toPage(Page.Work);
                      }}
                    >
                      {curCompletion !== -1 ? "Resume program" : "Create program"}
                    </Button>
                  ))}
                {Player.hasProgram(program.name) || hackingLevelRemaining === 0 || (
                  <Tooltip title={<>Unlocks after you gain {hackingLevelRemaining} more hacking levels</>}>
                    <Typography color={Settings.theme.hack}>
                      <b>Unlocks at hacking level:</b> {Player.skills.hacking + hackingLevelRemaining}
                    </Typography>
                  </Tooltip>
                )}
                {!Player.hasProgram(program.name) && !isWorkingOnThis && curCompletion !== -1 && (
                  <Typography color={Settings.theme.infolight}>
                    <b>Current completion:</b> {curCompletion}%
                  </Typography>
                )}
                {/*Displays the current completion of the program currently being created*/}
                {isWorkingOnThis && isCreateProgramWork(Player.currentWork) && (
                  <Typography color={Settings.theme.infolight}>
                    <b>Current completion:</b>{" "}
                    {((100 * Player.currentWork.unitCompleted) / Player.currentWork.unitNeeded()).toFixed(2)}%
                  </Typography>
                )}
                {isUnlockedUnowned && Number.isFinite(estMs) && estMs > 0 && (
                  <Typography color="secondary">
                    <b>Est. time (focused):</b> ~{convertTimeMsToTimeElapsedString(estMs)}
                  </Typography>
                )}
                <Typography>{create.tooltip}</Typography>
              </>
            </Box>
          );
        })}
      </Box>
    </Container>
  );
}
