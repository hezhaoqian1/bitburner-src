import React, { useEffect } from "react";

import { Box, Paper, Typography, Button } from "@mui/material";
import { ITutorialEvents } from "./ITutorialEvents";
import { CopyableText } from "../React/CopyableText";

import ListItem from "@mui/material/ListItem";
import EqualizerIcon from "@mui/icons-material/Equalizer";
import LastPageIcon from "@mui/icons-material/LastPage";
import HelpIcon from "@mui/icons-material/Help";
import AccountTreeIcon from "@mui/icons-material/AccountTree";
import StorageIcon from "@mui/icons-material/Storage";
import LocationCityIcon from "@mui/icons-material/LocationCity";

import { ToastVariant } from "@enums";
import { Player } from "@player";
import {
  iTutorialPrevStep,
  iTutorialNextStep,
  ITutorial,
  iTutorialSteps,
  iTutorialEnd,
} from "../../InteractiveTutorial";
import { calculateNodeCost } from "../../Hacknet/formulas/HacknetNodes";
import { resolveScriptFilePath } from "../../Paths/ScriptFilePath";
import { getDefaultNewScriptTemplate } from "../../ScriptEditor/ui/scriptEditorHelpers";
import { SpecialServers } from "../../Server/data/SpecialServers";
import { Settings } from "../../Settings/Settings";
import { useRerender } from "../React/hooks";
import { DocumentationLink } from "../React/DocumentationLink";
import { defaultNsApiPage } from "../React/Documentation";
import { SnackbarEvents } from "../React/Snackbar";
import { Page, Router } from "../Router";

function getRequiredPageForTutorialStep(step: iTutorialSteps): Page | null {
  switch (step) {
    case iTutorialSteps.TerminalHelp:
    case iTutorialSteps.TerminalLs:
    case iTutorialSteps.TerminalScan:
    case iTutorialSteps.TerminalScanAnalyze:
    case iTutorialSteps.TerminalScanAnalyze2:
    case iTutorialSteps.TerminalConnect:
    case iTutorialSteps.TerminalAnalyze:
    case iTutorialSteps.TerminalNuke:
    case iTutorialSteps.TerminalManualHack:
    case iTutorialSteps.TerminalHackWeakenGrowMechanics:
    case iTutorialSteps.TerminalHome:
    case iTutorialSteps.TerminalNano:
    case iTutorialSteps.TerminalFree:
    case iTutorialSteps.TerminalRun:
    case iTutorialSteps.TerminalTail:
      return Page.Terminal;
    case iTutorialSteps.ScriptEditorEditAndSave:
      return Page.ScriptEditor;
    case iTutorialSteps.HacknetNodesIntroduction:
      return Page.Hacknet;
    default:
      return null;
  }
}

interface IContent {
  content: React.ReactElement;
  canNext: boolean;
}

function TerminalText({ children }: { children: React.ReactNode }): React.ReactElement {
  return (
    <Typography sx={{ borderBottom: (theme) => `1px solid ${theme.palette.primary.main}` }}>{children}</Typography>
  );
}

export function InteractiveTutorialRoot(): React.ReactElement {
  const rerender = useRerender();

  const tutorialScriptName = `n00dles.js`;

  const contents: Record<string, IContent | undefined> = {
    [iTutorialSteps.Start as number]: {
      content: (
        <>
          <Typography>
            Welcome to Bitburner, a cyberpunk-themed incremental RPG! The game takes place in a dark, dystopian
            future... The year is 2077...
            <br />
            <br />
            This tutorial will show you the basics of the game. You may skip the tutorial at any time.
            <br />
            <br />
            You can replay this tutorial by going to the Options tab and pressing "Reset tutorial".
            <br />
            <br />
            You can also collapse this panel to temporarily hide this tutorial.
          </Typography>
        </>
      ),
      canNext: true,
    },
    [iTutorialSteps.GoToCharacterStatsPage as number]: {
      content: (
        <>
          <Typography>Let's start by heading to the Stats page. Click</Typography>
          <ListItem component="div">
            <EqualizerIcon color={"error"} />
            <Typography color={"error"}>Stats</Typography>
          </ListItem>
          <Typography>on the main navigation menu (left-hand side of the screen)</Typography>
        </>
      ),
      canNext: false,
    },
    [iTutorialSteps.CharacterStatsDescription as number]: {
      content: (
        <>
          <ListItem component="div">
            <EqualizerIcon color={"primary"} />
            <Typography color={"primary"}>Stats</Typography>
          </ListItem>
          <Typography>
            shows a lot of important information about your progress, such as your skills, money, and bonuses.
          </Typography>
        </>
      ),
      canNext: true,
    },
    [iTutorialSteps.CharacterGoToTerminalPage as number]: {
      content: (
        <>
          <Typography>Let's head to your computer's terminal by clicking</Typography>
          <ListItem component="div">
            <LastPageIcon color={"error"} />
            <Typography color={"error"}>Terminal</Typography>
          </ListItem>
          <Typography>on the main navigation menu.</Typography>
        </>
      ),
      canNext: false,
    },
    [iTutorialSteps.TerminalIntro as number]: {
      content: (
        <>
          <ListItem component="div">
            <LastPageIcon color={"primary"} />
            <Typography color={"primary"}>Terminal</Typography>
          </ListItem>
          <Typography>
            is used to interface with your home computer as well as all of the other machines around the world.
          </Typography>
        </>
      ),
      canNext: true,
    },
    [iTutorialSteps.TerminalHelp as number]: {
      content: (
        <>
          <Typography>Let's try it out. Start by entering</Typography>
          <TerminalText>{"[home /]> help"}</TerminalText>
          <Typography>(Don't forget to press Enter after typing the command)</Typography>
        </>
      ),
      canNext: false,
    },
    [iTutorialSteps.TerminalLs as number]: {
      content: (
        <>
          <TerminalText>{"[home /]> help"}</TerminalText>
          <Typography>
            displays a list of all available Terminal commands, how to use them, and a description of what they do.{" "}
            <br />
            <br />
            Let's try another command. Enter
          </Typography>

          <TerminalText>{"[home /]> ls"}</TerminalText>
          <Typography>
            <br />( "ls" is short for "list" )
          </Typography>
        </>
      ),
      canNext: false,
    },
    [iTutorialSteps.TerminalScan as number]: {
      content: (
        <>
          <TerminalText>{"[home /]> ls"}</TerminalText>
          <Typography>
            {" "}
            is a basic command that lists the files on the computer. Right now, it shows that you have a program called{" "}
            NUKE.exe on your computer. We'll get to what this does later. <br />
            <br />
            Using your home computer's terminal, you can connect to other machines throughout the world. Let's do that
            now by first entering
          </Typography>
          <TerminalText>{"[home /]> scan"}</TerminalText>
        </>
      ),
      canNext: false,
    },
    [iTutorialSteps.TerminalScanAnalyze as number]: {
      content: (
        <>
          <TerminalText>{"[home /]> scan"}</TerminalText>
          <Typography>
            shows all available network connections. In other words, it displays a list of all servers that can be
            connected to from your current machine. A server is identified by its hostname. <br />
            <br />
            That's great and all, but there's so many servers. Which one should you go to?{" "}
          </Typography>

          <TerminalText>{"[home /]> scan-analyze"}</TerminalText>
          <Typography>gives some more detailed information about servers on the network. Try it now!</Typography>
        </>
      ),
      canNext: false,
    },
    [iTutorialSteps.TerminalScanAnalyze2 as number]: {
      content: (
        <>
          <TerminalText>{"[home /]> scan-analyze"}</TerminalText>
          <Typography>
            shows more detailed information about each server that you can connect to (servers that are a distance of
            one node away). <br />
            <br /> It is also possible to run scan-analyze with a higher depth. Let's try a depth of two with the
            following command:{" "}
          </Typography>

          <TerminalText>{"[home /]> scan-analyze 2"}</TerminalText>
        </>
      ),
      canNext: false,
    },
    [iTutorialSteps.TerminalConnect as number]: {
      content: (
        <>
          <Typography>
            Now you can see information about all servers that are up to two nodes away, as well as figure out how to
            navigate to those servers through the network. You can only connect to a server that is one node away. To
            connect to a machine, use
          </Typography>
          <TerminalText>{"[home /]> connect hostname"}</TerminalText>

          <Typography>From the results of </Typography>
          <TerminalText>{"[home /]> scan-analyze 2"}</TerminalText>

          <Typography>
            {" "}
            we can see that the n00dles server is only one node away. Let's connect to it now using:
          </Typography>

          <TerminalText>{"[home /]> connect n00dles"}</TerminalText>
        </>
      ),
      canNext: false,
    },
    [iTutorialSteps.TerminalAnalyze as number]: {
      content: (
        <>
          <Typography>
            You are now connected to another machine! What can you do now? You can hack it!
            <br />
            <br /> In the year 2077, currency has become digital and decentralized. People and corporations store their
            money on servers and computers. Using your hacking abilities, you can hack servers to steal money and gain
            experience. <br />
            <br />
            Before you try to hack a server, you should run diagnostics using{" "}
          </Typography>
          <TerminalText>{"[n00dles /]> analyze"}</TerminalText>
        </>
      ),
      canNext: false,
    },
    [iTutorialSteps.TerminalNuke as number]: {
      content: (
        <>
          <Typography>When </Typography>
          <TerminalText>{"[n00dles /]> analyze"}</TerminalText>

          <Typography>
            finishes running it will show useful information about hacking the server. <br />
            <br /> For this server, the required hacking skill is only 1, which means you can hack it right now.
            However, in order to hack a server you must first gain root access. The NUKE.exe program that we saw earlier
            on your home computer is a virus that will grant you root access to a machine if there are enough open
            ports.
          </Typography>
          <TerminalText>{"[n00dles /]> analyze"}</TerminalText>

          <Typography>
            {" "}
            shows that there do not need to be any open ports on this machine for the NUKE virus to work, so go ahead
            and run the virus using{" "}
          </Typography>
          <TerminalText>{"[n00dles /]> run NUKE.exe"}</TerminalText>

          <Typography></Typography>
        </>
      ),
      canNext: false,
    },
    [iTutorialSteps.TerminalManualHack as number]: {
      content: (
        <>
          <Typography>You now have root access! You can hack the server using </Typography>
          <TerminalText>{"[n00dles /]> hack"}</TerminalText>

          <Typography> Try doing that now.</Typography>
        </>
      ),
      canNext: true,
    },
    [iTutorialSteps.TerminalHackWeakenGrowMechanics as number]: {
      content: (
        <Typography component="div">
          You are now attempting to hack the server. Performing a hack takes time and only has a certain percentage
          chance of success. This time and success chance is determined by a variety of factors, including your hacking
          skill and the server's security level.
          <br />
          <br />
          If your attempt to hack the server is successful, you will steal a certain percentage of the server's total
          money. This percentage is affected by your hacking skill and the server's security level.
          <br />
          <br />
          The amount of money on a server is not limitless. So, if you constantly hack a server and deplete its money,
          then you will encounter diminishing returns in your hacking. You will need to use{" "}
          <TerminalText>{"[n00dles /]> grow"}</TerminalText>
          which tricks the company into adding money to their server and{" "}
          <TerminalText>{"[n00dles /]> weaken"}</TerminalText>
          which increases the speed of hack and grow.
        </Typography>
      ),
      canNext: true,
    },
    [iTutorialSteps.TerminalHome as number]: {
      content: (
        <>
          <Typography>From any server you can get back home using</Typography>
          <TerminalText>{"[n00dles /]> home"}</TerminalText>

          <Typography>Let's head home before creating our first script!</Typography>
        </>
      ),
      canNext: false,
    },
    [iTutorialSteps.TerminalNano as number]: {
      content: (
        <>
          <Typography>
            Hacking is the core mechanic of the game and is necessary for progressing. However, you don't want to be
            hacking manually the entire time. You can automate your hacking by writing scripts!
            <br />
            <br />
            To create a new script or edit an existing one, you can use{" "}
          </Typography>
          <TerminalText>{"[home /]> nano"}</TerminalText>

          <Typography>
            Scripts must end with a script extension (.js, .jsx, .ts, .tsx). Let's make a script now by entering
          </Typography>
          <TerminalText>{`[home /]> nano ${tutorialScriptName}`}</TerminalText>
        </>
      ),
      canNext: false,
    },
    [iTutorialSteps.ScriptEditorEditAndSave as number]: {
      content: (
        <>
          <Typography>
            This is the script editor. Click the code box below to copy it, then click the editor on the left, select
            all (Ctrl+A), and paste (Ctrl+V). (You can drag or collapse this Tutorial header anytime.)
          </Typography>
          <br />
          <Typography
            component="div"
            sx={{
              whiteSpace: "pre",
              overflowX: "auto",
              backgroundColor: "background.paper",
              p: 1,
              border: "1px solid",
              borderColor: "primary.main",
              borderRadius: 1,
            }}
          >
            {
              <CopyableText
                value={`/** @param {NS} ns */
export async function main(ns) {
  while (true) {
    await ns.hack("n00dles");
  }
}`}
              />
            }
          </Typography>
          <br />
          <Typography>
            This script will continuously hack the n00dles server. Use the search bar or{" "}
            <DocumentationLink page={defaultNsApiPage}>NS API documentation</DocumentationLink> link at the bottom to
            look up any NS API.
            <br />
            <br />
            To save your script and return to the Terminal, click the <b>Save</b> button at the bottom (or press
            Ctrl+S).
          </Typography>
        </>
      ),
      canNext: false,
    },
    [iTutorialSteps.TerminalFree as number]: {
      content: (
        <>
          <Typography>
            Now we'll run the script. Scripts require a certain amount of RAM to run, and can be run on any machine
            which you have root access to. Different servers have different amounts of RAM. You can also purchase more
            RAM for your home server.
            <br />
            <br />
            To check how much RAM is available on this machine, enter
          </Typography>
          <TerminalText>{"[home /]> free"}</TerminalText>
        </>
      ),
      canNext: false,
    },
    [iTutorialSteps.TerminalRun as number]: {
      content: (
        <>
          <Typography>
            We have 8GB of free RAM on this machine, which is enough to run our script. Let's run our script using
          </Typography>
          <TerminalText>{`[home /]> run ${tutorialScriptName}`}</TerminalText>
        </>
      ),
      canNext: false,
    },
    [iTutorialSteps.TerminalGoToActiveScriptsPage as number]: {
      content: (
        <>
          <Typography>
            Your script is now running! It will continuously run in the background and will automatically stop if the
            code ever completes (the {tutorialScriptName} will never complete because it runs an infinite loop). <br />
            <br />
            These scripts can passively earn you income and hacking experience. Your scripts will also earn money and
            experience while you are offline, although at a slightly slower rate. <br />
            <br />
            Let's check out some statistics for our running scripts by clicking{" "}
          </Typography>
          <ListItem component="div">
            <StorageIcon color={"error"} />
            <Typography color={"error"}>Active Scripts</Typography>
          </ListItem>
        </>
      ),
      canNext: false,
    },
    [iTutorialSteps.ActiveScriptsDescription as number]: {
      content: (
        <>
          <Typography>
            This page displays information about all of your scripts that are running across every server. You can use
            this to gauge how well your scripts are doing.
            <br />
            <br />
            Click on Home to see the scripts running on it.
            <br />
            <br />
            Then click on n00dles.js to see the scripts information.
            <br />
            <br />
            Let's go back to
          </Typography>
          <ListItem component="div">
            <LastPageIcon color={"error"} />
            <Typography color={"error"}>Terminal</Typography>
          </ListItem>
        </>
      ),
      canNext: false,
    },
    [iTutorialSteps.TerminalTail as number]: {
      content: (
        <>
          <Typography>
            One last thing about scripts, each active script contains logs that detail what it's doing. We can check
            these logs using the tail command. Do that now for the script we just ran by typing{" "}
          </Typography>
          <TerminalText>{`[home /]> tail ${tutorialScriptName}`}</TerminalText>
        </>
      ),
      canNext: false,
    },
    [iTutorialSteps.TerminalTailOutcome as number]: {
      content: (
        <>
          <Typography>
            The log for this script won't show much right now (it might show nothing at all) because it just started
            running...but check back again in a few minutes! (You can drag, minimize, or close the log window anytime
            using the buttons in its top-right corner.) <br />
            <br />
            Tip: As you get more RAM, pass -t to run multiple threads (e.g., run {tutorialScriptName} -t 4) to multiply
            its effect. Once you finish the tutorial, a starter handbook will be added to 'home' — read it with "cat
            hackers-starting-handbook.lit".
            <br />
            <br />
            This covers the basics of hacking. To learn more about writing scripts, select
          </Typography>
          <ListItem component="div">
            <HelpIcon color={"primary"} />
            <Typography color={"primary"}>Documentation</Typography>
          </ListItem>
          <Typography>
            in the main navigation menu to look at the documentation.
            <br />
            <br />
            For now, let's move on to something else!
          </Typography>
        </>
      ),
      canNext: true,
    },
    [iTutorialSteps.GoToHacknetNodesPage as number]: {
      content: (
        <>
          <Typography>
            Hacking is not the only way to earn money. One other way to passively earn money is by purchasing and
            upgrading Hacknet Nodes. Let's go to
          </Typography>
          <ListItem component="div">
            <AccountTreeIcon color={"error"} />
            <Typography color={"error"}>Hacknet</Typography>
          </ListItem>
          <Typography>through the main navigation menu now.</Typography>
        </>
      ),
      canNext: false,
    },
    [iTutorialSteps.HacknetNodesIntroduction as number]: {
      content: (
        <>
          <Typography>
            Here you can purchase new Hacknet Nodes and upgrade your existing ones. Let's purchase a new one now.
          </Typography>
          {Player.hacknetNodes.length === 0 &&
            !Player.canAfford(calculateNodeCost(1, Player.mults.hacknet_node_purchase_cost)) && (
              <Typography variant="body2" sx={{ color: "warning.main", mt: 1 }}>
                Not enough money to afford a Hacknet Node yet? Wait briefly for n00dles.js to earn $1.000k, or click{" "}
                <b>Next</b> to continue and buy one later.
              </Typography>
            )}
        </>
      ),
      canNext: true,
    },
    [iTutorialSteps.HacknetNodesGoToWorldPage as number]: {
      content: (
        <>
          <Typography>
            {Player.hacknetNodes.length > 0
              ? "You just purchased a Hacknet Node! This Hacknet Node will passively earn you money over time, both online and offline. When you get enough money, you can upgrade your newly-purchased Hacknet Node below."
              : "Hacknet Nodes passively earn you money over time, both online and offline. Whenever you have enough money, you can return to the Hacknet page to purchase and upgrade them."}
            <br />
            <br />
            Let's go to
          </Typography>
          <ListItem component="div">
            <LocationCityIcon color={"error"} />
            <Typography color={"error"}>City</Typography>
          </ListItem>
        </>
      ),
      canNext: false,
    },
    [iTutorialSteps.WorldDescription as number]: {
      content: (
        <>
          <Typography>
            This page shows the locations in your current city — hover over any marker or check the Map Legend below to
            see what each symbol means. Visit a Tech Vendor (marked V, such as Alpha Enterprises in Sector-12) to buy
            Cloud Servers, a TOR router, or 'home' RAM upgrades.
            <br />
            <br />
            Lastly, click on
          </Typography>
          <ListItem component="div">
            <HelpIcon color={"error"} />
            <Typography color={"error"}>Documentation</Typography>
          </ListItem>
        </>
      ),
      canNext: false,
    },
    [iTutorialSteps.DocumentationInfo as number]: {
      content: (
        <Typography component="div">
          This page contains a lot of different documentation about the game's contents and mechanics. I know it's a
          lot, but I highly suggest you read (or at least skim) through this before you start playing. Some pages are
          inaccessible at the start and will be unlocked later.
          <br />
          <br />
          If you click a link in these pages while holding Ctrl key (Control key on Mac keyboard), it will be opened in
          a new tab. If you play the Steam version, that link will be opened in your default browser.
          <br />
          <br />
          You should at least check these pages:
          <ul>
            <li>
              The <DocumentationLink page="help/getting_started.md">Beginner's guide</DocumentationLink> contains the
              guide for new players, navigating you through most of the early game.
            </li>
            <li>
              The <DocumentationLink page={defaultNsApiPage}>NS API documentation</DocumentationLink> contains reference
              materials for all NS APIs.
            </li>
            <li>
              The <DocumentationLink page="help/faq.md">FAQ</DocumentationLink> contains questions often asked by
              beginners of the game.
            </li>
          </ul>
          <Typography sx={{ fontWeight: 700, mt: 1 }}>
            This documentation page is the best place to get up-to-date information, especially when you get stuck. If
            you have a question and cannot find the answer here, please ask us on Discord.
          </Typography>
          <Typography sx={{ color: "warning.main", mt: 0.75 }}>
            The documentation at readthedocs is outdated and unmaintained. Do not use them!
          </Typography>
          <Typography sx={{ fontWeight: 700, color: "primary.main", mt: 1 }}>
            What to do next (first 15 minutes):
          </Typography>
          <ul style={{ marginTop: 4, marginBottom: 8 }}>
            <li>
              Upgrade <code>n00dles.js</code> with <code>ns.weaken()</code> &amp; <code>ns.grow()</code> (read{" "}
              <code>cat hackers-starting-handbook.lit</code>).
            </li>
            <li>
              Open <b>Milestones</b> in the sidebar for your first target (<code>CSEC</code>).
            </li>
            <li>
              Train free CS at <b>City &rarr; Rothman University</b>; unlock port openers via <b>Create Program</b> or a{" "}
              <b>$200k TOR router</b> (<b>City &rarr; Alpha Enterprises</b>).
            </li>
          </ul>
          That's the end of the tutorial. Hope you enjoy the game!
        </Typography>
      ),
      canNext: true,
    },
    [iTutorialSteps.End as number]: {
      content: <Typography></Typography>,
      canNext: true,
    },
  };

  useEffect(() => {
    return ITutorialEvents.subscribe(rerender);
  }, [rerender]);

  const step = ITutorial.currStep;
  const content = contents[step];
  if (content === undefined) {
    throw new Error(`Invalid step in the tutorial: ${step}`);
  }
  const currentPage = Router.page();
  const requiredPage = getRequiredPageForTutorialStep(step);
  const showPageDriftRecovery =
    ITutorial.isRunning && currentPage !== Page.LoadingScreen && requiredPage !== null && currentPage !== requiredPage;

  const openTutorialScript = (): void => {
    const scriptPath = resolveScriptFilePath(tutorialScriptName);
    if (!scriptPath) return;
    const existing = Player.getHomeComputer().scripts.get(scriptPath);
    const initialContent = existing ? existing.content : getDefaultNewScriptTemplate(scriptPath);
    Router.toPage(Page.ScriptEditor, {
      files: new Map([[scriptPath, initialContent]]),
      options: { vim: Settings.MonacoDefaultToVim, hostname: SpecialServers.Home },
    });
  };

  const handleRecoverPage = (): void => {
    if (requiredPage === Page.ScriptEditor) {
      openTutorialScript();
    } else if (requiredPage === Page.Terminal) {
      Router.toPage(Page.Terminal);
    } else if (requiredPage === Page.Hacknet) {
      Router.toPage(Page.Hacknet);
    }
  };

  const recoverButtonLabel =
    requiredPage === Page.ScriptEditor
      ? `Open ${tutorialScriptName} in Script Editor`
      : requiredPage === Page.Terminal
      ? "Go to Terminal"
      : requiredPage === Page.Hacknet
      ? "Go to Hacknet"
      : "";

  const handleFinishTutorial = (goToTerminal: boolean): void => {
    const isFinalStep = step === iTutorialSteps.DocumentationInfo;
    iTutorialEnd();
    if (isFinalStep) {
      SnackbarEvents.emit(
        "Added hackers-starting-handbook.lit to 'home' — check Milestones next.",
        ToastVariant.SUCCESS,
        4500,
      );
    }
    if (goToTerminal) {
      Router.toPage(Page.Terminal);
    }
  };

  const isCompactStep = step === iTutorialSteps.ScriptEditorEditAndSave || step === iTutorialSteps.WorldDescription;
  const canAdvance = content.canNext || Boolean(ITutorial.stepIsDone[step]);
  return (
    <Paper
      square
      data-testid="tutorial-panel"
      data-layout={isCompactStep ? "compact" : "standard"}
      sx={{
        maxWidth: isCompactStep ? "min(460px, 42vw)" : "min(680px, 58vw)",
        maxHeight: "calc(100vh - 64px)",
        overflowY: "auto",
        p: 2,
      }}
    >
      {step < iTutorialSteps.End && (
        <Typography variant="caption" color="secondary" sx={{ display: "block", mb: 1 }}>
          Step {step + 1} / {iTutorialSteps.End}
        </Typography>
      )}
      {showPageDriftRecovery && recoverButtonLabel && (
        <Box
          sx={{
            mb: 1.5,
            p: 1.25,
            border: "1px solid",
            borderColor: "warning.main",
            borderRadius: 1,
          }}
        >
          <Typography variant="body2" sx={{ color: "warning.main", mb: 1 }}>
            This step takes place in <b>{requiredPage}</b>.
          </Typography>
          <Button size="small" color="warning" onClick={handleRecoverPage}>
            {recoverButtonLabel}
          </Button>
        </Box>
      )}
      {content.content}
      {step !== iTutorialSteps.DocumentationInfo && !canAdvance && (
        <Typography variant="body2" color="secondary" sx={{ mt: 1.5 }}>
          Complete the instruction above to advance.
        </Typography>
      )}
      <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1, mt: 2 }}>
        {step !== iTutorialSteps.DocumentationInfo && (
          <>
            {step !== iTutorialSteps.Start && (
              <Button onClick={iTutorialPrevStep} aria-label="previous">
                Previous
              </Button>
            )}
            {canAdvance && (
              <Button onClick={iTutorialNextStep} aria-label="next">
                Next
              </Button>
            )}
          </>
        )}
        <Button onClick={() => handleFinishTutorial(false)}>
          {step !== iTutorialSteps.DocumentationInfo ? "Exit Tutorial" : "Finish Tutorial"}
        </Button>
        {step === iTutorialSteps.DocumentationInfo && (
          <Button onClick={() => handleFinishTutorial(true)}>Finish &amp; Go to Terminal</Button>
        )}
      </Box>
    </Paper>
  );
}
