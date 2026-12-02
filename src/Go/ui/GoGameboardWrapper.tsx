import type { BoardState } from "../Types";

import React, { useEffect, useState } from "react";
import { Box, Button, Paper, Tooltip, Typography } from "@mui/material";

import { GoColor, GoOpponent, GoPlayType, GoValidity, ToastVariant } from "@enums";
import { Go, GoEvents } from "../Go";
import { SnackbarEvents } from "../../ui/React/Snackbar";
import { getNewBoardState, getStateCopy, makeMove, passTurn, updateCaptures } from "../boardState/boardState";
import { bitverseArt, weiArt } from "../boardState/asciiArt";
import { getScore, resetWinstreak } from "../boardAnalysis/scoring";
import {
  boardFromBoardString,
  clearAllPointHighlights,
  evaluateIfMoveIsValid,
  getAllValidMoves,
} from "../boardAnalysis/boardAnalysis";
import { useRerender } from "../../ui/React/hooks";
import { OptionSwitch } from "../../ui/React/OptionSwitch";
import { boardStyles } from "../boardState/goStyles";
import { Settings } from "../../Settings/Settings";
import { GoScoreModal } from "./GoScoreModal";
import { GoGameboard } from "./GoGameboard";
import { GoSubnetSearch } from "./GoSubnetSearch";
import { CorruptibleText } from "../../ui/React/CorruptibleText";
import { handleNextTurn, resetGoPromises } from "../boardAnalysis/goAI";
import { GoScoreExplanation } from "./GoScoreExplanation";
import { exceptionAlert } from "../../utils/helpers/exceptionAlert";
import {
  computeGoGuidance,
  GoGuidanceEvents,
  isGoGuideHidden,
  setGoGuideDismissed,
  type GoAlertSeverity,
} from "../goGuidance";
import { getRecordValues } from "../../Types/Record";

interface GoGameboardWrapperProps {
  showInstructions: () => void;
}

// FUTURE: bonus time?

/*
// FUTURE: add AI cheating.
* unlikely unless player cheats first
* more common on some factions
* play two moves that don't capture
 */

export function GoGameboardWrapper({ showInstructions }: GoGameboardWrapperProps): React.ReactElement {
  const rerender = useRerender();
  useEffect(() => {
    const unsubGo = GoEvents.subscribe(rerender);
    const unsubGuide = GoGuidanceEvents.subscribe(rerender);
    return () => {
      unsubGo();
      unsubGuide();
    };
  }, [rerender]);

  const boardState = Go.currentGame;
  // Destructure boardState to allow useMemo to trigger correctly
  const traditional = Settings.GoTraditionalStyle;
  const [showPriorMove, setShowPriorMove] = useState(false);
  const [scoreOpen, setScoreOpen] = useState(false);
  const [scoreExplanationOpen, setScoreExplanationOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);

  const { classes } = boardStyles({});
  const boardSize = boardState.board[0].length;
  const currentPlayer = boardState.previousPlayer === GoColor.white ? GoColor.black : GoColor.white;
  const waitingOnAI = boardState.previousPlayer === GoColor.black && boardState.ai !== GoOpponent.none;
  const score = getScore(boardState);

  // Disable showing prior move if there are no prior moves (if a new game is started while looking at a prior move)
  useEffect(() => {
    if (boardState.previousBoards.length === 0) {
      setShowPriorMove(false);
    }
  }, [boardState.previousBoards.length]);

  // Do not implement useCallback for this function without ensuring GoGameboard still rerenders for every move
  // Currently this function changing is what triggers a GoGameboard rerender, which is needed
  function clickHandler(x: number, y: number) {
    if (showPriorMove) {
      SnackbarEvents.emit(
        `Currently showing a past board state. Please disable "Show previous move" to continue.`,
        ToastVariant.WARNING,
        2000,
      );
      return;
    }

    // Lock the board when it isn't the player's turn
    const gameOver = boardState.previousPlayer === null;
    const notYourTurn = boardState.previousPlayer === GoColor.black && Go.currentGame.ai !== GoOpponent.none;
    if (notYourTurn) {
      SnackbarEvents.emit(`It is not your turn to play.`, ToastVariant.WARNING, 2000);
      return;
    }
    if (gameOver) {
      SnackbarEvents.emit(`The game is complete, please reset to continue.`, ToastVariant.WARNING, 2000);
      return;
    }

    const validity = evaluateIfMoveIsValid(boardState, x, y, currentPlayer);
    if (validity != GoValidity.valid) {
      SnackbarEvents.emit(`Invalid move: ${validity}`, ToastVariant.ERROR, 2000);
      return;
    }

    const didUpdateBoard = makeMove(boardState, x, y, currentPlayer);
    if (didUpdateBoard) {
      takeAiTurn(boardState).catch((error) => exceptionAlert(error));
    }
  }

  function passPlayerTurn() {
    if (boardState.previousPlayer === null) {
      setScoreOpen(true);
      return;
    }
    passTurn(boardState, boardState.previousPlayer === GoColor.black ? GoColor.white : GoColor.black);
    takeAiTurn(boardState).catch((error) => exceptionAlert(error));
  }

  async function takeAiTurn(boardState: BoardState) {
    const move = await handleNextTurn(boardState, false);

    if (move.type === GoPlayType.pass) {
      SnackbarEvents.emit(`The opponent passes their turn; It is now your turn to move.`, ToastVariant.WARNING, 4000);
      return;
    }

    if (boardState.previousPlayer === null) {
      setScoreOpen(true);
    }
  }

  function newSubnet() {
    setScoreOpen(false);
    setSearchOpen(true);
  }

  function resetState(newBoardSize = boardSize, newOpponent = Go.currentGame.ai) {
    setScoreOpen(false);
    setSearchOpen(false);
    setShowPriorMove(false);
    if (boardState.previousPlayer !== null && boardState.previousBoards.length) {
      resetWinstreak(boardState.ai, false);
    }

    Go.currentGame = getNewBoardState(newBoardSize, newOpponent, true);
    resetGoPromises();
    clearAllPointHighlights(Go.currentGame);
  }

  function getPriorMove() {
    if (!boardState.previousBoards.length) return boardState;
    const priorState = getStateCopy(boardState);
    priorState.previousPlayer = boardState.previousPlayer === GoColor.black ? GoColor.white : GoColor.black;
    priorState.board = boardFromBoardString(boardState.previousBoards[0]);
    updateCaptures(priorState.board, priorState.previousPlayer);
    return priorState;
  }

  function showPreviousMove(newValue: boolean) {
    // Only show prior move if there is previous moves to show
    setShowPriorMove(!!boardState.previousBoards.length && newValue);
  }

  function setTraditional(newValue: boolean) {
    Settings.GoTraditionalStyle = newValue;
    rerender();
  }

  const ongoingNoAiGame = boardState.ai === GoOpponent.none && boardState.previousPlayer;
  const manualTurnAvailable = ongoingNoAiGame || boardState.previousPlayer === GoColor.white;
  const endGameAvailable = manualTurnAvailable && boardState.passCount;
  const hasLegalMove = manualTurnAvailable ? getAllValidMoves(boardState, currentPlayer).length > 0 : true;
  const noLegalMoves = manualTurnAvailable && !hasLegalMove;
  const totalWins = getRecordValues(Go.stats).reduce(
    (sum, stats) => sum + (Number.isFinite(stats.wins) && stats.wins > 0 ? stats.wins : 0),
    0,
  );
  const guidance = computeGoGuidance({
    opponent: boardState.ai,
    boardSize,
    komi: score[GoColor.white].komi,
    blackScore: score[GoColor.black],
    whiteScore: score[GoColor.white],
    previousPlayer: boardState.previousPlayer,
    passCount: boardState.passCount,
    gameOver: boardState.previousPlayer === null,
    hasLegalMove,
    aiThinking: waitingOnAI,
    totalWins,
    storedCycles: Go.storedCycles,
  });
  const guideHidden = isGoGuideHidden(guidance.autoCollapsed);
  const visibleAlerts = guideHidden ? guidance.alerts.filter((a) => a.critical) : guidance.alerts;

  const scoreBoxText = boardState.previousBoards.length
    ? `Score: Black: ${score[GoColor.black].sum} White: ${score[GoColor.white].sum}`
    : "Place a router to begin!";

  const getPassButtonLabel = () => {
    const playerString = boardState.ai === GoOpponent.none ? ` (${currentPlayer})` : "";
    if (endGameAvailable) {
      return `End Game${playerString}`;
    }
    if (boardState.previousPlayer === null) {
      return "View Final Score";
    }
    if (waitingOnAI) {
      return "Waiting for opponent";
    }
    return `Pass Turn${playerString}`;
  };

  const passButtonTooltip = (() => {
    if (boardState.previousPlayer === null) {
      return "Open the final score and Node Power summary for this completed subnet.";
    }
    if (waitingOnAI) {
      return "Waiting for the opponent to finish their move.";
    }
    if (endGameAvailable) {
      return "The prior turn was a pass. Passing again ends and scores this subnet (two consecutive passes finish the match).";
    }
    if (noLegalMoves) {
      return "No legal moves remain on this board. Pass your turn to move toward final scoring.";
    }
    return "Skip placing a router this turn. Two consecutive passes end and score the subnet.";
  })();

  const alertColor = (severity: GoAlertSeverity): string => {
    switch (severity) {
      case "error":
        return "error.main";
      case "warning":
        return "warning.main";
      case "success":
        return "success.main";
      default:
        return "info.main";
    }
  };

  return (
    <>
      <GoSubnetSearch
        open={searchOpen}
        search={resetState}
        cancel={() => setSearchOpen(false)}
        showInstructions={showInstructions}
      />
      <GoScoreModal
        open={scoreOpen}
        onClose={() => setScoreOpen(false)}
        newSubnet={() => newSubnet()}
        finalScore={score}
        opponent={Go.currentGame.ai}
        showScoreExplanation={() => setScoreExplanationOpen(true)}
      />
      <GoScoreExplanation onClose={() => setScoreExplanationOpen(false)} open={scoreExplanationOpen} />
      <Paper sx={{ p: 1.5, mb: 1.5 }}>
        <Box sx={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 1 }}>
          <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", columnGap: 1.5, rowGap: 0.25 }}>
            <Typography variant="subtitle1" color="primary" sx={{ fontWeight: 600 }}>
              IPvGO Quick-Start
            </Typography>
            <Typography variant="body2" color="secondary">
              {guidance.summaryLine}
            </Typography>
          </Box>
          <Button size="small" onClick={() => setGoGuideDismissed(!guideHidden)}>
            {guideHidden ? "Show Guide" : "Hide Guide"}
          </Button>
        </Box>
        {visibleAlerts.length > 0 && (
          <Box sx={{ display: "flex", flexDirection: "column", gap: 0.5, mt: 0.75 }}>
            {visibleAlerts.map((alert) => (
              <Typography key={alert.id} variant="body2" sx={{ color: alertColor(alert.severity), fontWeight: 600 }}>
                {alert.text}
              </Typography>
            ))}
          </Box>
        )}
        {!guideHidden && (
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" },
              gap: 1,
              mt: 1,
            }}
          >
            {guidance.coreLoopSteps.map((step) => (
              <Box key={step.title}>
                <Typography variant="body2" color="primary" sx={{ fontWeight: 600 }}>
                  {step.title}
                </Typography>
                <Typography variant="body2" color="secondary">
                  {step.detail}
                </Typography>
              </Box>
            ))}
          </Box>
        )}
      </Paper>
      <Box sx={{ maxWidth: "100%", overflowX: "auto" }}>
        <div className={classes.boardFrame}>
          {traditional ? (
            ""
          ) : (
            <div className={`${classes.background} ${boardSize === 19 ? classes.bitverseBackground : ""}`}>
              {boardSize === 19 ? bitverseArt : weiArt}
            </div>
          )}
          <Box className={`${classes.inlineFlexBox} ${classes.opponentTitle}`}>
            <br />
            <Typography variant={"h6"} className={classes.opponentLabel}>
              {Go.currentGame.ai !== GoOpponent.none ? "Subnet owner: " : ""}{" "}
              {Go.currentGame.ai === GoOpponent.w0r1d_d43m0n ? (
                <CorruptibleText content={Go.currentGame.ai} spoiler={false} />
              ) : (
                Go.currentGame.ai
              )}
            </Typography>
            <br />
          </Box>
          <div className={`${classes.gameboardWrapper} ${showPriorMove ? classes.translucent : ""}`}>
            <GoGameboard
              boardState={showPriorMove ? getPriorMove() : boardState}
              traditional={traditional}
              clickHandler={clickHandler}
              hover={!showPriorMove}
            />
          </div>
          <Box className={classes.inlineFlexBox}>
            <Button onClick={() => setSearchOpen(true)} className={classes.resetBoard}>
              Find New Subnet
            </Button>
            <Typography className={classes.scoreBox}>{scoreBoxText}</Typography>
            <Tooltip title={<Typography>{passButtonTooltip}</Typography>}>
              <span>
                <Button
                  disabled={waitingOnAI}
                  onClick={passPlayerTurn}
                  className={endGameAvailable || noLegalMoves ? classes.buttonHighlight : classes.resetBoard}
                >
                  {getPassButtonLabel()}
                </Button>
              </span>
            </Tooltip>
          </Box>
          <div className={classes.opponentLabel}>
            <Box className={classes.inlineFlexBox}>
              <br />
              <OptionSwitch
                checked={traditional}
                onChange={(newValue) => setTraditional(newValue)}
                text="Traditional Go look"
                tooltip={<>Show stones and grid as if it was a standard Go board</>}
              />
              <OptionSwitch
                checked={showPriorMove}
                disabled={!boardState.previousBoards.length}
                onChange={(newValue) => showPreviousMove(newValue)}
                text="Show previous move"
                tooltip={<>Show the board as it was before the last move</>}
              />
            </Box>
          </div>
        </div>
      </Box>
    </>
  );
}
