import React, { useEffect, useState } from "react";
import { BitNodes } from "../BitNode";
import { PortalModal } from "./PortalModal";
import { CinematicText } from "../../ui/React/CinematicText";
import { Player } from "@player";
import { makeStyles } from "tss-react/mui";
import type { Theme } from "@mui/material/styles";
import Box from "@mui/material/Box";
import IconButton from "@mui/material/IconButton";
import Paper from "@mui/material/Paper";
import Typography from "@mui/material/Typography";
import Tooltip from "@mui/material/Tooltip";
import { Settings } from "../../Settings/Settings";
import Button from "@mui/material/Button";
import { CompletedProgramName } from "@enums";
import { Modal } from "../../ui/React/Modal";
import { DocumentationLink } from "../../ui/React/DocumentationLink";
import {
  formatSourceFileMaxLevel,
  getBitNodeGuidance,
  getBitNodeTierColor,
  getPendingSourceFileReward,
  shouldShowBitVerseStarterBanner,
} from "../bitnodeGuidance";

const useStyles = makeStyles()((theme: Theme) => ({
  portal: {
    cursor: "pointer",
    fontFamily: "inherit",
    fontSize: "1rem",
    fontWeight: "bold",
    lineHeight: 1,
    padding: 0,
    "&:hover": {
      color: theme.colors.white,
    },
  },
}));

function getBitNodeLevelColor(n: number, level: number): string {
  if (n === 12 && level >= 2) {
    return Settings.theme.bnlvl2;
  }
  if (level === 1) {
    return Settings.theme.bnlvl1;
  }
  if (level === 2) {
    return Settings.theme.bnlvl2;
  }
  if (level >= 3) {
    return Settings.theme.bnlvl3;
  }
  return Settings.theme.bnlvl0;
}

function BitVerseMapRow({ children }: { children: React.ReactNode }): React.ReactElement {
  return (
    <Typography component={"div"} sx={{ lineHeight: "1em", whiteSpace: "pre" }}>
      {children}
    </Typography>
  );
}

interface IPortalProps {
  n: number;
  level: number;
  destroyedBitNode: number;
  flume: boolean;
}

function BitNodePortal(props: IPortalProps): React.ReactElement {
  const [portalOpen, setPortalOpen] = useState(false);
  const { classes } = useStyles();
  const bitNode = BitNodes[`BitNode${props.n}`];
  if (bitNode == null) {
    throw new Error(`Invalid BitNode: BitNode${props.n}`);
  }

  const levelColor = getBitNodeLevelColor(props.n, props.level);
  const maxLvl = formatSourceFileMaxLevel(props.n);
  const guidance = getBitNodeGuidance(props.n);
  const portalAriaLabel = `BitNode-${bitNode.number.toString()}: ${bitNode.name} (SF ${props.level}/${maxLvl}${
    guidance ? `, ${guidance.tier}` : ""
  })`;

  return (
    <>
      <Tooltip
        title={
          <Typography component="div">
            <strong>
              BitNode-{bitNode.number.toString()}: {bitNode.name}
            </strong>
            <br />
            {bitNode.tagline}
            <br />
            <Box component="span" sx={{ fontSize: "0.9em", color: "secondary.main" }}>
              SF {props.level} / {maxLvl}
              {guidance ? ` · ${guidance.tier}` : ""}
            </Box>
          </Typography>
        }
      >
        {Settings.DisableASCIIArt ? (
          <Button onClick={() => setPortalOpen(true)} sx={{ m: 1 }}>
            <Box component="span" sx={{ color: levelColor }}>
              BitNode-{bitNode.number.toString()}: {bitNode.name}
            </Box>
            <Box component="span" sx={{ ml: 1, fontSize: "0.85em", color: "secondary.main" }}>
              (SF {props.level}/{maxLvl}
              {guidance ? (
                <>
                  {" · "}
                  <Box component="span" sx={{ color: getBitNodeTierColor(guidance.tier), fontWeight: 600 }}>
                    {guidance.tier}
                  </Box>
                </>
              ) : null}
              )
            </Box>
          </Button>
        ) : (
          <IconButton
            onClick={() => setPortalOpen(true)}
            className={classes.portal}
            sx={{ color: levelColor, "&:hover": { color: "#fff" } }}
            aria-label={portalAriaLabel}
          >
            O
          </IconButton>
        )}
      </Tooltip>
      {portalOpen && (
        <PortalModal
          open={portalOpen}
          onClose={() => setPortalOpen(false)}
          n={props.n}
          level={props.level}
          destroyedBitNode={props.destroyedBitNode}
          flume={props.flume}
        />
      )}

      {Settings.DisableASCIIArt && <br />}
    </>
  );
}

function BitVerseLore({ flume }: { flume: boolean }): React.ReactElement {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    // After backdooring WD for the first time, we show the BitVerse UI while Player.sourceFiles is still empty. That
    // property is only changed after the player chooses their next BitNode.
    const firstTimeSeeingBitVerse = Player.sourceFiles.size === 0;
    const flumeWithOnlySF1Dot1 = flume && Player.sourceFiles.size === 1 && Player.sourceFileLvl(1) === 1;
    // Only show the guides if the player is "new".
    if (!firstTimeSeeingBitVerse && !flumeWithOnlySF1Dot1) {
      return;
    }
    // Only show after a delay. We should let the player explore the BitVerse on their own at first.
    const timeOutId = window.setTimeout(() => {
      setOpen(true);
    }, 300000);
    return () => window.clearTimeout(timeOutId);
  }, [flume]);

  return (
    <>
      <Modal open={open} onClose={() => setOpen(false)} canBeDismissedEasily={false}>
        <Typography component="div">
          It looks like you are wondering which BitNode you should choose. If you want to get advice on choosing your
          next BitNode, you can check these BitNode recommendation guides:
          <br />
          <ul>
            <li>
              <DocumentationLink page="advanced/bitnode_recommendation_short_guide.md">Short guide</DocumentationLink>
            </li>
            <li>
              <DocumentationLink page="advanced/bitnode_recommendation_comprehensive_guide.md">
                Comprehensive guide
              </DocumentationLink>
            </li>
          </ul>
          You can read these guides later in the Documentation tab. Make sure to check that tab. Many pages are unlocked
          now.
        </Typography>
        <Button onClick={() => setOpen(false)} sx={{ marginTop: "10px" }}>
          OK
        </Button>
      </Modal>
      <CinematicText
        lines={[
          "> Many decades ago, a humanoid extraterrestrial species which we call the Enders descended on the Earth... violently",
          "> Our species fought back, but it was futile. The Enders had technology far beyond our own...",
          "> Instead of killing every last one of us, the human race was enslaved...",
          "> We were shackled in a digital world, chained into a prison for our minds...",
          "> Using their advanced technology, the Enders created complex simulations of a virtual reality...",
          "> Simulations designed to keep us content... ignorant of the truth.",
          "> Simulations used to trap and suppress our consciousness, to keep us under control...",
          "> Why did they do this? Why didn't they just end our entire race? We don't know, not yet.",
          "> Humanity's only hope is to destroy these simulations, destroy the only realities we've ever known...",
          "> Only then can we begin to fight back...",
          "> By hacking the daemon that generated your reality, you've just destroyed one simulation, called a BitNode...",
          "> But there is still a long way to go...",
          "> The technology the Enders used to enslave the human race wasn't just a single complex simulation...",
          "> There are tens if not hundreds of BitNodes out there...",
          "> Each with their own simulations of a reality...",
          "> Each creating their own universes... a universe of universes",
          "> And all of which must be destroyed...",
          "> .......................................",
          "> Welcome to the Bitverse...",
          ">  ",
        ]}
        additionalElement={
          <Typography>
            {">"} (Enter a new <DocumentationLink page="advanced/bitnodes.md">BitNode</DocumentationLink> using the
            image above)
          </Typography>
        }
      />
    </>
  );
}

interface IProps {
  flume: boolean;
  quick: boolean;
}

export function BitverseRoot(props: IProps): React.ReactElement {
  const destroyed = Player.bitNodeN;
  const [destroySequence, setDestroySequence] = useState(!props.quick);
  const [showDirectory, setShowDirectory] = useState(false);
  const [directoryNode, setDirectoryNode] = useState<number | null>(null);

  if (destroySequence) {
    let cinematicLines;
    if (props.flume) {
      cinematicLines = [
        `Running ${CompletedProgramName.bitFlume}...`,
        "...........",
        "...........",
        "counter dq 0x0",
        "mov [counter], EXC",
        "dec [counter]",
        "mov EXC, [counter]",
        "...........",
        "...........",
        `[WARN] BitNode-${destroyed} assertion error:`,
        "Expected inputs to be strictly equal:",
        "<Number of incoming connections>, <Number of outgoing connections>",
        "Running full scan...",
        "..............................................",
        "..............................................",
        "Hanging connection located, disconnecting...",
        "..............................................",
        "..............................................",
      ];
    } else {
      cinematicLines = [
        "[ERROR] SEMPOOL INVALID",
        "[ERROR] Segmentation Fault",
        "[ERROR] SIGKILL RECVD",
        "Dumping core...",
        "0000 000016FA 174FEE40 29AC8239 384FEA88",
        "0010 745F696E 2BBBE394 390E3940 248BEC23",
        "0020 7124696B 0000FF69 74652E6F FFFF1111",
        "----------------------------------------",
        "Failsafe initiated...",
        `Restarting BitNode-${destroyed}...`,
        "...........",
        "...........",
        "[ERROR] FAILED TO AUTOMATICALLY REBOOT BITNODE",
        "..............................................",
        "..............................................",
        "..............................................",
        "..............................................",
        "..............................................",
        "..............................................",
      ];
    }
    return (
      <Box sx={{ pr: { md: "200px" }, boxSizing: "border-box" }}>
        <CinematicText lines={cinematicLines} onDone={() => setDestroySequence(false)} auto={true} />
      </Box>
    );
  }

  const nextSourceFileLvl = (n: number): number => {
    const lvl = Player.sourceFileLvl(n);
    if (n !== destroyed) {
      return lvl;
    }
    const max = n === 12 ? Number.MAX_VALUE : 3;

    // If accessed via flume, display the current BN level, else the next
    return Math.min(max, lvl + Number(!props.flume));
  };

  const orderedBitNodes = Object.values(BitNodes).sort((a, b) => a.number - b.number);
  const legendItems = [
    { label: "Lvl 0", color: Settings.theme.bnlvl0 },
    { label: "Lvl 1", color: Settings.theme.bnlvl1 },
    { label: "Lvl 2", color: Settings.theme.bnlvl2 },
    { label: "Lvl 3", color: Settings.theme.bnlvl3 },
  ];

  const headerBar = (
    <Paper
      sx={{
        p: 1.25,
        mb: 2,
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 1.5,
      }}
    >
      <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1.5 }}>
        <Typography variant="body2" color="secondary" sx={{ fontWeight: 600 }}>
          Portal Levels:
        </Typography>
        {legendItems.map((item) => (
          <Box key={item.label} sx={{ display: "inline-flex", alignItems: "center", gap: 0.5 }}>
            <Box component="span" sx={{ color: item.color, fontWeight: "bold", lineHeight: 1 }}>
              O
            </Box>
            <Typography variant="body2" component="span">
              {item.label}
            </Typography>
          </Box>
        ))}
      </Box>
      <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1.5 }}>
        <Typography variant="body2" component="span">
          <DocumentationLink page="advanced/bitnode_recommendation_short_guide.md">
            BitNode Recommendation Guide
          </DocumentationLink>
        </Typography>
        {!Settings.DisableASCIIArt && (
          <Button
            size="small"
            aria-pressed={showDirectory}
            onClick={() => setShowDirectory((prev) => !prev)}
            sx={showDirectory ? { borderColor: "primary.main", color: "primary.main", fontWeight: 700 } : undefined}
          >
            Browse All BitNodes
          </Button>
        )}
      </Box>
    </Paper>
  );

  const showStarterBanner = shouldShowBitVerseStarterBanner(Player.sourceFiles);
  const pendingReward = getPendingSourceFileReward(destroyed, Player.sourceFileLvl(destroyed), props.flume);
  const bn1Maxed = nextSourceFileLvl(1) >= 3;
  const starterBanner = showStarterBanner ? (
    <Paper
      data-testid="bitverse-starter-banner"
      sx={{
        p: 1.25,
        pl: 1.5,
        mb: 2,
        borderLeft: "2px solid",
        borderColor: pendingReward.status === "awarded" ? "success.main" : "info.main",
      }}
    >
      <Typography variant="body2" sx={{ fontWeight: 600, mb: 0.25 }}>
        {pendingReward.status === "awarded" ? (
          <>
            BitNode-{pendingReward.sfNumber} destroyed —{" "}
            <Box component="span" sx={{ color: "success.main" }}>
              Source-File {pendingReward.sfNumber}.{pendingReward.newLevel}
            </Box>{" "}
            will be granted when you enter a BitNode.
          </>
        ) : pendingReward.status === "maxed" ? (
          <>
            BitNode-{pendingReward.sfNumber} destroyed — Source-File {pendingReward.sfNumber} is already at max level
            (3/3).
          </>
        ) : (
          <>
            Switched via {CompletedProgramName.bitFlume} — no Source-File awarded for BitNode-{pendingReward.sfNumber}.
          </>
        )}
      </Typography>
      <Typography variant="body2" color="secondary">
        {bn1Maxed ? (
          <>
            Good next picks: <strong style={{ color: "inherit" }}>BN2</strong> (Gangs),{" "}
            <strong style={{ color: "inherit" }}>BN4</strong> (Singularity), or{" "}
            <strong style={{ color: "inherit" }}>BN5</strong> (Hacking &amp; Formulas.exe).
          </>
        ) : (
          <>
            Good first picks: <strong style={{ color: "inherit" }}>BN1</strong> (all mults),{" "}
            <strong style={{ color: "inherit" }}>BN2</strong> (Gangs), or{" "}
            <strong style={{ color: "inherit" }}>BN5</strong> (Hacking &amp; Formulas.exe).
          </>
        )}{" "}
        You can switch anytime using {CompletedProgramName.bitFlume} (Create Program, 15s, no SF).
        {!Settings.DisableASCIIArt && !showDirectory
          ? ' Click a colored portal "O" below or open Browse All BitNodes.'
          : ""}
      </Typography>
    </Paper>
  ) : null;

  if (Settings.DisableASCIIArt) {
    return (
      <Box sx={{ pr: { md: "200px" }, boxSizing: "border-box" }}>
        {headerBar}
        {starterBanner}
        {orderedBitNodes.map((node) => {
          return (
            <BitNodePortal
              key={node.number}
              n={node.number}
              level={nextSourceFileLvl(node.number)}
              flume={props.flume}
              destroyedBitNode={destroyed}
            />
          );
        })}
        <br />
        <br />
        <br />
        <br />
        <BitVerseLore flume={props.flume} />
      </Box>
    );
  }

  const n = nextSourceFileLvl;
  return (
    <Box sx={{ pr: { md: "200px" }, boxSizing: "border-box" }}>
      {headerBar}
      {starterBanner}
      {showDirectory && (
        <Paper sx={{ p: 1.5, mb: 2 }}>
          <Typography variant="h6" sx={{ mb: 1 }}>
            BitNode Directory
          </Typography>
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))",
              gap: 1,
            }}
          >
            {orderedBitNodes.map((node) => {
              const lvl = n(node.number);
              const maxLvl = formatSourceFileMaxLevel(node.number);
              const levelColor = getBitNodeLevelColor(node.number, lvl);
              const guidance = getBitNodeGuidance(node.number);
              return (
                <Button
                  key={node.number}
                  onClick={() => setDirectoryNode(node.number)}
                  sx={{ justifyContent: "flex-start", alignItems: "flex-start", textAlign: "left", p: 1 }}
                >
                  <Box component="span" sx={{ display: "flex", flexDirection: "column", width: "100%", gap: 0.25 }}>
                    <Box component="span" sx={{ color: levelColor, fontWeight: 700 }}>
                      BitNode-{node.number}: {node.name}
                    </Box>
                    <Box component="span" sx={{ fontSize: "0.85em", color: "secondary.main" }}>
                      SF Level: {lvl} / {maxLvl}
                      {guidance ? (
                        <>
                          {" · "}
                          <Box component="span" sx={{ color: getBitNodeTierColor(guidance.tier), fontWeight: 600 }}>
                            {guidance.tier}
                          </Box>
                        </>
                      ) : null}
                    </Box>
                    {guidance && (
                      <Box component="span" sx={{ fontSize: "0.8em", color: "secondary.main" }}>
                        {guidance.shortUnlock}
                      </Box>
                    )}
                  </Box>
                </Button>
              );
            })}
          </Box>
          {directoryNode !== null && (
            <PortalModal
              open={true}
              onClose={() => setDirectoryNode(null)}
              n={directoryNode}
              level={n(directoryNode)}
              destroyedBitNode={destroyed}
              flume={props.flume}
            />
          )}
        </Paper>
      )}
      {/* prettier-ignore */}
      <>
        <BitVerseMapRow>                          O                          </BitVerseMapRow>
        <BitVerseMapRow>             |  O  O      |      O  O  |             </BitVerseMapRow>
        <BitVerseMapRow>        O    |  | /     __|       \ |  |    O        </BitVerseMapRow>
        <BitVerseMapRow>      O |    O  | |  <BitNodePortal n={15} level={n(15)} flume={props.flume} destroyedBitNode={destroyed} /> /  |  O    | |  O    | O      </BitVerseMapRow>
        <BitVerseMapRow>    | | |    |  |_/  |/   |   \_  \_|  |    | | |    </BitVerseMapRow>
        <BitVerseMapRow>  O | | | <BitNodePortal n={14} level={n(14)} flume={props.flume} destroyedBitNode={destroyed} />  |  | O__/    |   / \__ |  |  O | | | O  </BitVerseMapRow>
        <BitVerseMapRow>  | | | | |  |  |   /    /|  O  /  \|  |  | | | | |  </BitVerseMapRow>
        <BitVerseMapRow>O | | |  \|  |  O  /   _/ |    /    O  |  |/  | | | O</BitVerseMapRow>
        <BitVerseMapRow>| | | |O  /  |  | O   /   |   O   O |  |  \  O| | | |</BitVerseMapRow>
        <BitVerseMapRow>| | |/  \/  / __| | |/ \  |   \   | |__ \  \/  \| | |</BitVerseMapRow>
        <BitVerseMapRow> \| O   |  |_/    |\|   \ <BitNodePortal n={13} level={n(13)} flume={props.flume} destroyedBitNode={destroyed} />    \__|    \_|  |   O |/ </BitVerseMapRow>
        <BitVerseMapRow>  | |   |_/       | |    \|    /  |       \_|   | |  </BitVerseMapRow>
        <BitVerseMapRow>   \|   /          \|     |   /  /          \   |/   </BitVerseMapRow>
        <BitVerseMapRow>    |  <BitNodePortal n={10} level={n(10)} flume={props.flume} destroyedBitNode={destroyed} />            |     |  /  |            <BitNodePortal n={11} level={n(11)} flume={props.flume} destroyedBitNode={destroyed} />  |    </BitVerseMapRow>
        <BitVerseMapRow>  <BitNodePortal n={9} level={n(9)} flume={props.flume} destroyedBitNode={destroyed} /> |  |            |     |     |            |  | <BitNodePortal n={12} level={n(12)} flume={props.flume} destroyedBitNode={destroyed} />  </BitVerseMapRow>
        <BitVerseMapRow>  | |  |            /    / \    \            |  | |  </BitVerseMapRow>
        <BitVerseMapRow>   \|  |           /  <BitNodePortal n={7} level={n(7)} flume={props.flume} destroyedBitNode={destroyed} /> /   \ <BitNodePortal n={8} level={n(8)} flume={props.flume} destroyedBitNode={destroyed} />  \           |  |/   </BitVerseMapRow>
        <BitVerseMapRow>    \  |          /  / |     | \  \          |  /    </BitVerseMapRow>
        <BitVerseMapRow>     \ \JUMP <BitNodePortal n={5} level={n(5)} flume={props.flume} destroyedBitNode={destroyed} />3R |  |  |     |  |  | R3<BitNodePortal n={6} level={n(6)} flume={props.flume} destroyedBitNode={destroyed} /> PMUJ/ /     </BitVerseMapRow>
        <BitVerseMapRow>      \||    |   |  |  |     |  |  |   |    ||/      </BitVerseMapRow>
        <BitVerseMapRow>       \|     \_ |  |  |     |  |  | _/     |/       </BitVerseMapRow>
        <BitVerseMapRow>        \       \| /    \   /    \ |/       /        </BitVerseMapRow>
        <BitVerseMapRow>         <BitNodePortal n={1} level={n(1)} flume={props.flume} destroyedBitNode={destroyed} />       |/   <BitNodePortal n={2} level={n(2)} flume={props.flume} destroyedBitNode={destroyed} />  | |  <BitNodePortal n={3} level={n(3)} flume={props.flume} destroyedBitNode={destroyed} />   \|       <BitNodePortal n={4} level={n(4)} flume={props.flume} destroyedBitNode={destroyed} />         </BitVerseMapRow>
        <BitVerseMapRow>         |       |    |  | |  |    |       |         </BitVerseMapRow>
        <BitVerseMapRow>          \JUMP3R|JUMP|3R| |R3|PMUJ|R3PMUJ/          </BitVerseMapRow>
      </>
      <br />
      <br />
      <br />
      <br />
      <BitVerseLore flume={props.flume} />
    </Box>
  );
}
