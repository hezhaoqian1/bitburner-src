import React, { useEffect, useRef, useState } from "react";

import { hasEnoughMoney, reachedLimit, win } from "./Game";
import { BadRNG } from "./RNG";
import { trusted } from "./utils";

import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import { Money } from "../ui/React/Money";
import { BetInput } from "./BetInput";

const initialBet = 1000;
const maxBet = 10e3;

enum CoinFlipResult {
  Head = "Head",
  Tail = "Tail",
}

interface CoinFlipOutcome {
  letter: CoinFlipResult;
  correct: boolean;
  wager: number;
}

export function CoinFlip(): React.ReactElement {
  const [investment, setInvestment] = useState(initialBet);
  const [wagerInvalid, setWagerInvalid] = useState(false);
  const [outcome, setOutcome] = useState<CoinFlipOutcome | null>(null);
  const [sessionNet, setSessionNet] = useState(0);
  const [playLock, setPlayLock] = useState(false);
  const unlockTimeoutRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (unlockTimeoutRef.current !== null) {
        window.clearTimeout(unlockTimeoutRef.current);
        unlockTimeoutRef.current = null;
      }
    };
  }, []);

  function play(guess: CoinFlipResult): void {
    if (
      playLock ||
      wagerInvalid ||
      !Number.isFinite(investment) ||
      investment <= 0 ||
      reachedLimit() ||
      !hasEnoughMoney(investment)
    ) {
      return;
    }
    const wager = investment;
    const v = BadRNG.random();
    const letter = v < 0.5 ? CoinFlipResult.Head : CoinFlipResult.Tail;
    const correct = guess === letter;

    setOutcome({ letter, correct, wager });
    setSessionNet((prev) => prev + (correct ? wager : -wager));
    setPlayLock(true);

    if (unlockTimeoutRef.current !== null) {
      window.clearTimeout(unlockTimeoutRef.current);
    }
    unlockTimeoutRef.current = window.setTimeout(() => {
      unlockTimeoutRef.current = null;
      setPlayLock(false);
    }, 250);
    if (correct) {
      win(wager);
    } else {
      win(-wager);
    }
  }

  return (
    <>
      <Box>
        <BetInput
          initialBet={initialBet}
          maxBet={maxBet}
          gameInProgress={playLock}
          setBet={(bet) => {
            setInvestment(bet);
          }}
          validBetCallback={() => setWagerInvalid(false)}
          invalidBetCallback={() => setWagerInvalid(true)}
        />
        <Typography variant="body2" color="secondary" sx={{ mb: 1 }}>
          Session net: <Money money={sessionNet} />
        </Typography>
        {wagerInvalid && (
          <Typography variant="body2" sx={{ color: "error.main", mb: 0.75 }}>
            Enter a valid positive wager to flip.
          </Typography>
        )}
        <Box sx={{ display: "flex", gap: 1, mb: 1 }}>
          <Button onClick={trusted(() => play(CoinFlipResult.Head))} disabled={playLock}>
            Head!
          </Button>
          <Button onClick={trusted(() => play(CoinFlipResult.Tail))} disabled={playLock}>
            Tail!
          </Button>
        </Box>
      </Box>
      {outcome !== null && (
        <Box>
          <div>
            <Typography component="span">Result: </Typography>
            <Typography
              component="span"
              sx={{ lineHeight: "1em", fontWeight: 600 }}
              color={outcome.correct ? "primary" : "error"}
            >
              {outcome.letter}
            </Typography>
          </div>
          <Typography variant="h4" sx={{ color: outcome.correct ? "success.main" : "error.main" }}>
            {outcome.correct ? "Win! +" : "Lose! -"}
            <Money money={outcome.wager} />
          </Typography>
        </Box>
      )}
    </>
  );
}
