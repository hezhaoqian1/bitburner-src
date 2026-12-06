import React, { useEffect, useState } from "react";

import { Box, Paper, Typography, Button, Collapse } from "@mui/material";
import { ITutorialEvents } from "./ITutorialEvents";
import { CopyableText } from "../React/CopyableText";

import ListItem from "@mui/material/ListItem";
import EqualizerIcon from "@mui/icons-material/Equalizer";
import LastPageIcon from "@mui/icons-material/LastPage";
import HelpIcon from "@mui/icons-material/Help";
import AccountTreeIcon from "@mui/icons-material/AccountTree";
import StorageIcon from "@mui/icons-material/Storage";
import LocationCityIcon from "@mui/icons-material/LocationCity";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";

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
  details?: React.ReactElement;
  detailsLabel?: string;
  canNext: boolean;
}

function TerminalText({ children }: { children: React.ReactNode }): React.ReactElement {
  return (
    <Typography
      data-testid="tutorial-command"
      sx={{ borderBottom: (theme) => `1px solid ${theme.palette.primary.main}` }}
    >
      {children}
    </Typography>
  );
}

export function InteractiveTutorialRoot(): React.ReactElement {
  const rerender = useRerender();
  const [openDetailsStep, setOpenDetailsStep] = useState<iTutorialSteps | null>(null);

  const tutorialScriptName = `n00dles.js`;

  const contents: Record<string, IContent | undefined> = {
    [iTutorialSteps.Start as number]: {
      content: (
        <Typography>
          Welcome to Bitburner — a cyberpunk incremental programming RPG. This short tutorial teaches you how to scan
          servers, hack them, and automate your first script.
        </Typography>
      ),
      details: (
        <Typography variant="body2">
          You can skip this tutorial at any time, collapse the header to temporarily hide it, or replay it later from{" "}
          <b>Options &rarr; Reset tutorial</b>.
        </Typography>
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
          <Typography>
            <code>help</code> lists all Terminal commands. Next, list the files on your home computer (short for
            "list"):
          </Typography>
          <TerminalText>{"[home /]> ls"}</TerminalText>
        </>
      ),
      canNext: false,
    },
    [iTutorialSteps.TerminalScan as number]: {
      content: (
        <>
          <Typography>
            <code>ls</code> lists files on the current machine (like <code>NUKE.exe</code>, which we'll use shortly).
            <br />
            <br />
            Now find nearby servers on the network:
          </Typography>
          <TerminalText>{"[home /]> scan"}</TerminalText>
        </>
      ),
      canNext: false,
    },
    [iTutorialSteps.TerminalScanAnalyze as number]: {
      content: (
        <>
          <Typography>
            <code>scan</code> lists directly connected servers by hostname. For more detail on each server, run:
          </Typography>
          <TerminalText>{"[home /]> scan-analyze"}</TerminalText>
        </>
      ),
      canNext: false,
    },
    [iTutorialSteps.TerminalScanAnalyze2 as number]: {
      content: (
        <>
          <Typography>Pass a depth number to look further into the network. Try depth 2:</Typography>
          <TerminalText>{"[home /]> scan-analyze 2"}</TerminalText>
        </>
      ),
      canNext: false,
    },
    [iTutorialSteps.TerminalConnect as number]: {
      content: (
        <>
          <Typography>
            You can connect to any server one hop away using <code>connect &lt;hostname&gt;</code>. Connect to{" "}
            <code>n00dles</code> now:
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
            You're connected to <code>n00dles</code>! Before hacking a server to steal money and gain experience, check
            its diagnostics:
          </Typography>
          <TerminalText>{"[n00dles /]> analyze"}</TerminalText>
        </>
      ),
      details: (
        <Typography variant="body2">
          In 2077, currency is digital and decentralized — people and corporations store money on networked servers that
          you can hack for cash and experience.
        </Typography>
      ),
      canNext: false,
    },
    [iTutorialSteps.TerminalNuke as number]: {
      content: (
        <>
          <Typography>
            Hacking requires <b>root access</b>. <code>n00dles</code> needs hacking level 1 and 0 open ports, so gain
            root access now:
          </Typography>
          <TerminalText>{"[n00dles /]> run NUKE.exe"}</TerminalText>
        </>
      ),
      details: (
        <Typography variant="body2">
          <code>analyze</code> shows a server's required hacking level and required open ports. <code>NUKE.exe</code>{" "}
          grants root access once enough ports are open.
        </Typography>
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
        <Typography>
          Hacking takes time and steals a share of the server's money (faster and more reliable with higher hacking
          skill and lower security). When money runs low or security rises, use <code>grow</code> to add money and{" "}
          <code>weaken</code> to lower security.
        </Typography>
      ),
      details: (
        <Typography variant="body2">
          A server's money isn't limitless: repeatedly hacking it causes diminishing returns until you restore its funds
          with <code>grow</code>. Lowering security with <code>weaken</code> improves both hack chance and speed for
          hack/grow.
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
            Instead of hacking manually, you can automate it with scripts. Create your first script with{" "}
            <code>nano</code>:
          </Typography>
          <TerminalText>{`[home /]> nano ${tutorialScriptName}`}</TerminalText>
        </>
      ),
      details: (
        <Typography variant="body2">
          <code>nano &lt;file&gt;</code> creates a new script or edits an existing one. Script filenames must end with{" "}
          <code>.js</code>, <code>.jsx</code>, <code>.ts</code>, or <code>.tsx</code>.
        </Typography>
      ),
      canNext: false,
    },
    [iTutorialSteps.ScriptEditorEditAndSave as number]: {
      content: (
        <>
          <Typography>
            Click the code box to copy it, then click the editor on the left, select all (<b>Ctrl+A</b>), and paste (
            <b>Ctrl+V</b>):
          </Typography>
          <Typography
            component="div"
            sx={{
              whiteSpace: "pre",
              overflowX: "auto",
              backgroundColor: "background.paper",
              p: 1,
              my: 1,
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
          <Typography>
            Click <b>Save</b> at the bottom (or press <b>Ctrl+S</b>) to save and return to Terminal.
          </Typography>
        </>
      ),
      details: (
        <Typography variant="body2">
          This script loops forever to hack <code>n00dles</code>. Use the{" "}
          <DocumentationLink page={defaultNsApiPage}>NS API documentation</DocumentationLink> to look up functions, and
          drag or collapse the Tutorial header anytime to make room.
        </Typography>
      ),
      canNext: false,
    },
    [iTutorialSteps.TerminalFree as number]: {
      content: (
        <>
          <Typography>Scripts need RAM to run. Check how much RAM is available on your home computer:</Typography>
          <TerminalText>{"[home /]> free"}</TerminalText>
        </>
      ),
      details: (
        <Typography variant="body2">
          You can run scripts on any server where you have root access, and buy more RAM for your home server later.
        </Typography>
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
            Your script is now running in the background, earning money and hacking XP (even while offline). View your
            running scripts by clicking
          </Typography>
          <ListItem component="div">
            <StorageIcon color={"error"} />
            <Typography color={"error"}>Active Scripts</Typography>
          </ListItem>
        </>
      ),
      details: (
        <Typography variant="body2">
          Scripts stop automatically when their code finishes, so <code>{tutorialScriptName}</code> keeps running
          indefinitely because of its <code>while (true)</code> loop. Offline scripts still earn money and XP at a
          slightly slower rate.
        </Typography>
      ),
      canNext: false,
    },
    [iTutorialSteps.ActiveScriptsDescription as number]: {
      content: (
        <>
          <Typography>
            Click <b>home</b>, then <code>{tutorialScriptName}</code> to inspect its stats. When you're ready, head back
            to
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
          <Typography>Every running script keeps a live log. Open the log window for your script:</Typography>
          <TerminalText>{`[home /]> tail ${tutorialScriptName}`}</TerminalText>
        </>
      ),
      canNext: false,
    },
    [iTutorialSteps.TerminalTailOutcome as number]: {
      content: (
        <Typography>
          The log may be empty at first — check back in a few minutes! (You can drag, minimize, or close the log window
          using its top-right buttons.)
          <br />
          <br />
          That covers hacking basics. Explore{" "}
          <HelpIcon color="primary" fontSize="small" sx={{ verticalAlign: "text-bottom" }} /> <b>Documentation</b>{" "}
          anytime for deeper scripting guides — let's check out another income source next!
        </Typography>
      ),
      detailsLabel: "More tips",
      details: (
        <Typography variant="body2">
          As you gain more RAM, pass <code>-t</code> to run multiple threads (e.g.,{" "}
          <code>run {tutorialScriptName} -t 4</code>) to multiply its effect. Finishing the tutorial also adds{" "}
          <code>hackers-starting-handbook.lit</code> to <code>home</code> (read it with{" "}
          <code>cat hackers-starting-handbook.lit</code>).
        </Typography>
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
              ? "You just purchased a Hacknet Node! It passively earns money online and offline, and you can upgrade it below."
              : "Hacknet Nodes passively earn you money online and offline — come back anytime you can afford one."}
            <br />
            <br />
            Next, let's visit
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
          This page holds up-to-date guides and references (more sections unlock as you progress). Start with:
          <ul style={{ marginTop: 4, marginBottom: 8 }}>
            <li>
              <DocumentationLink page="help/getting_started.md">Beginner's guide</DocumentationLink> — early-game
              walkthrough
            </li>
            <li>
              <DocumentationLink page={defaultNsApiPage}>NS API documentation</DocumentationLink> — all scripting
              functions
            </li>
            <li>
              <DocumentationLink page="help/faq.md">FAQ</DocumentationLink> — common beginner questions
            </li>
          </ul>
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
          That's the end of the tutorial. Have fun!
        </Typography>
      ),
      detailsLabel: "More tips",
      details: (
        <Typography component="div" variant="body2">
          Hold <b>Ctrl</b> (<b>Control</b> on Mac) while clicking a doc link to open it in a new tab (or default browser
          on Steam). Still stuck? Ask on Discord.
          <Typography variant="body2" sx={{ color: "warning.main", mt: 0.75 }}>
            Avoid readthedocs — it is outdated and unmaintained.
          </Typography>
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
  const detailsOpen = openDetailsStep === step;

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
  const detailsLabel = content.detailsLabel ?? "More details";
  const hideDetailsLabel = detailsLabel === "More tips" ? "Hide tips" : "Hide details";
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
      {content.details && (
        <Box key={step} sx={{ mt: 1 }}>
          <Button
            variant="text"
            size="small"
            color="secondary"
            data-testid="tutorial-details-toggle"
            aria-expanded={detailsOpen}
            endIcon={detailsOpen ? <ExpandLessIcon /> : <ExpandMoreIcon />}
            onClick={() => setOpenDetailsStep((prev) => (prev === step ? null : step))}
            sx={{ px: 0.5, textTransform: "none" }}
          >
            {detailsOpen ? hideDetailsLabel : detailsLabel}
          </Button>
          <Collapse in={detailsOpen} unmountOnExit>
            <Box
              sx={{
                mt: 0.75,
                pl: 1.5,
                borderLeft: "2px solid",
                borderColor: "secondary.main",
              }}
            >
              {content.details}
            </Box>
          </Collapse>
        </Box>
      )}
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
