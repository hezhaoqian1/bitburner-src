import React, { useEffect, useRef, useState } from "react";

import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Paper from "@mui/material/Paper";
import Typography from "@mui/material/Typography";
import { Player } from "@player";
import { Money } from "../ui/React/Money";
import { BetInput } from "./BetInput";
import { hasEnoughMoney, reachedLimit, win } from "./Game";
import { WHRNG } from "./RNG";
import { trusted } from "./utils";

// statically shuffled array of symbols.
const symbols = [
  "D",
  "C",
  "$",
  "?",
  "♥",
  "A",
  "C",
  "B",
  "C",
  "E",
  "B",
  "E",
  "C",
  "*",
  "D",
  "♥",
  "B",
  "A",
  "A",
  "A",
  "C",
  "A",
  "D",
  "B",
  "E",
  "?",
  "D",
  "*",
  "@",
  "♥",
  "B",
  "E",
  "?",
];

function getPayout(s: string, n: number): number {
  switch (s) {
    case "$":
      return [20, 200, 1000][n];
    case "@":
      return [8, 80, 400][n];
    case "♥":
    case "?":
      return [6, 20, 150][n];
    case "D":
    case "E":
      return [1, 8, 30][n];
    default:
      return [1, 5, 20][n];
  }
}

const payLines = [
  // lines
  [
    [0, 0],
    [0, 1],
    [0, 2],
    [0, 3],
    [0, 4],
  ],
  [
    [1, 0],
    [1, 1],
    [1, 2],
    [1, 3],
    [1, 4],
  ],
  [
    [2, 0],
    [2, 1],
    [2, 2],
    [2, 3],
    [2, 4],
  ],

  // Vs
  [
    [2, 0],
    [1, 1],
    [0, 2],
    [1, 3],
    [2, 4],
  ],
  [
    [0, 0],
    [1, 1],
    [2, 2],
    [1, 3],
    [0, 4],
  ],

  // rest
  [
    [0, 0],
    [1, 1],
    [1, 2],
    [1, 3],
    [0, 4],
  ],
  [
    [2, 0],
    [1, 1],
    [1, 2],
    [1, 3],
    [2, 4],
  ],
  [
    [1, 0],
    [0, 1],
    [0, 2],
    [0, 3],
    [1, 4],
  ],
  [
    [1, 0],
    [2, 1],
    [2, 2],
    [2, 3],
    [1, 4],
  ],
];

const initialBet = 1000;
const maxBet = 1e6;

export function SlotMachine(): React.ReactElement {
  const [rng] = useState(() => new WHRNG(Player.totalPlaytime));
  const [index, setIndex] = useState<number[]>([0, 0, 0, 0, 0]);
  const [locks, setLocks] = useState<number[]>([0, 0, 0, 0, 0]);
  const [investment, setInvestment] = useState(initialBet);
  const [wagerInvalid, setWagerInvalid] = useState(false);
  const [canPlay, setCanPlay] = useState(true);
  const [status, setStatus] = useState<string | JSX.Element>("waiting");
  const lockTimeoutRef = useRef<number | null>(null);
  const playingRef = useRef(false);
  const activeBetRef = useRef(0);
  const stepRef = useRef<() => void>(() => {});

  useEffect(() => {
    return () => {
      playingRef.current = false;
      if (lockTimeoutRef.current !== null) {
        window.clearTimeout(lockTimeoutRef.current);
        lockTimeoutRef.current = null;
      }
    };
  }, []);

  function step(): void {
    let stoppedOne = false;
    const copy = index.slice();
    for (let i = 0; i < copy.length; i++) {
      if (copy[i] === locks[i] && !stoppedOne) continue;
      copy[i] = copy[i] - 1 >= 0 ? copy[i] - 1 : symbols.length - 1;
      stoppedOne = true;
    }

    if (!stoppedOne) {
      if (playingRef.current && locks.every((l) => l >= 0) && copy.every((e, i) => e === locks[i])) {
        checkWinnings(getTable(copy, symbols));
      }
      return;
    }
    setIndex(copy);

    if (copy.every((e, i) => e === locks[i])) {
      checkWinnings(getTable(copy, symbols));
    }
  }

  stepRef.current = step;

  useEffect(() => {
    if (canPlay) return;
    const i = window.setInterval(() => stepRef.current(), 50);
    return () => window.clearInterval(i);
  }, [canPlay]);

  function getTable(index: number[], symbols: string[]): string[][] {
    return [
      [
        symbols[(index[0] + symbols.length - 1) % symbols.length],
        symbols[(index[1] + symbols.length - 1) % symbols.length],
        symbols[(index[2] + symbols.length - 1) % symbols.length],
        symbols[(index[3] + symbols.length - 1) % symbols.length],
        symbols[(index[4] + symbols.length - 1) % symbols.length],
      ],
      [symbols[index[0]], symbols[index[1]], symbols[index[2]], symbols[index[3]], symbols[index[4]]],
      [
        symbols[(index[0] + 1) % symbols.length],
        symbols[(index[1] + 1) % symbols.length],
        symbols[(index[2] + 1) % symbols.length],
        symbols[(index[3] + 1) % symbols.length],
        symbols[(index[4] + 1) % symbols.length],
      ],
    ];
  }

  function play(): void {
    if (
      playingRef.current ||
      !canPlay ||
      wagerInvalid ||
      !Number.isFinite(investment) ||
      investment <= 0 ||
      reachedLimit() ||
      !hasEnoughMoney(investment)
    ) {
      return;
    }
    playingRef.current = true;
    activeBetRef.current = investment;
    setStatus("playing");
    win(-investment);
    unlock();
    if (lockTimeoutRef.current !== null) {
      window.clearTimeout(lockTimeoutRef.current);
    }
    lockTimeoutRef.current = window.setTimeout(() => {
      lockTimeoutRef.current = null;
      lock();
    }, rng.random() * 2000 + 1000);
  }

  function lock(): void {
    setLocks([
      Math.floor(rng.random() * symbols.length),
      Math.floor(rng.random() * symbols.length),
      Math.floor(rng.random() * symbols.length),
      Math.floor(rng.random() * symbols.length),
      Math.floor(rng.random() * symbols.length),
    ]);
  }

  function checkWinnings(t: string[][]): void {
    if (!playingRef.current) return;
    playingRef.current = false;

    const getPaylineData = function (payline: number[][]): string[] {
      const data = [];
      for (const point of payline) {
        data.push(t[point[0]][point[1]]);
      }
      return data;
    };

    const countSequence = function (data: string[]): number {
      let count = 1;
      for (let i = 1; i < data.length; i++) {
        if (data[i] !== data[i - 1]) break;
        count++;
      }

      return count;
    };

    const bet = activeBetRef.current;
    let totalPayout = 0;
    for (const payline of payLines) {
      const data = getPaylineData(payline);
      const count = countSequence(data);
      if (count < 3) continue;
      const payout = getPayout(data[0], count - 3);
      totalPayout += bet * payout;
    }

    if (totalPayout > 0) {
      win(totalPayout);
    }

    const gains = totalPayout - bet;
    setStatus(
      gains > 0 ? (
        <>
          gained <Money money={gains} />
        </>
      ) : gains === 0 ? (
        <>
          broke even (<Money money={0} />)
        </>
      ) : (
        <>
          lost <Money money={Math.abs(gains)} />
        </>
      ),
    );
    setCanPlay(true);
  }

  function unlock(): void {
    setLocks([-1, -1, -1, -1, -1]);
    setCanPlay(false);
  }

  const t = getTable(index, symbols);
  // prettier-ignore
  return (
      <>
<Typography sx={{ lineHeight: "1em", whiteSpace: "pre" }}>+———————————————————————+</Typography>
<Typography sx={{ lineHeight: "1em", whiteSpace: "pre" }}>| | {t[0][0]} | {t[0][1]} | {t[0][2]} | {t[0][3]} | {t[0][4]} | |</Typography>
<Typography sx={{ lineHeight: "1em", whiteSpace: "pre" }}>| |   |   |   |   |   | |</Typography>
<Typography sx={{ lineHeight: "1em", whiteSpace: "pre" }}>| | {symbols[index[0]]} | {symbols[index[1]]} | {symbols[index[2]]} | {symbols[index[3]]} | {symbols[index[4]]} | |</Typography>
<Typography sx={{ lineHeight: "1em", whiteSpace: "pre" }}>| |   |   |   |   |   | |</Typography>
<Typography sx={{ lineHeight: "1em", whiteSpace: "pre" }}>| | {symbols[(index[0]+1)%symbols.length]} | {symbols[(index[1]+1)%symbols.length]} | {symbols[(index[2]+1)%symbols.length]} | {symbols[(index[3]+1)%symbols.length]} | {symbols[(index[4]+1)%symbols.length]} | |</Typography>
<Typography sx={{ lineHeight: "1em", whiteSpace: "pre" }}>+———————————————————————+</Typography>
        <BetInput
          initialBet={initialBet}
          maxBet={maxBet}
          gameInProgress={!canPlay}
          setBet={(bet) => {
            setInvestment(bet);
          }}
          validBetCallback={() => setWagerInvalid(false)}
          invalidBetCallback={() => setWagerInvalid(true)}
        />
        <div>
          <Button onClick={trusted(play)} disabled={!canPlay || wagerInvalid}>
            Spin!
          </Button>
        </div>

        <Typography variant="h4">{status}</Typography>
        <Paper sx={{ p: 1.5, my: 1.5, maxWidth: "460px" }}>
          <Typography variant="subtitle2" color="primary" sx={{ fontWeight: 600, mb: 0.5 }}>
            Payout Multipliers (3 / 4 / 5 in a row across 9 paylines)
          </Typography>
          <Box sx={{ display: "grid", gridTemplateColumns: "auto 1fr", columnGap: 2, rowGap: 0.25 }}>
            <Typography variant="body2"><b>$</b></Typography>
            <Typography variant="body2" color="secondary">20× / 200× / 1,000×</Typography>
            <Typography variant="body2"><b>@</b></Typography>
            <Typography variant="body2" color="secondary">8× / 80× / 400×</Typography>
            <Typography variant="body2"><b>♥, ?</b></Typography>
            <Typography variant="body2" color="secondary">6× / 20× / 150×</Typography>
            <Typography variant="body2"><b>D, E</b></Typography>
            <Typography variant="body2" color="secondary">1× / 8× / 30×</Typography>
            <Typography variant="body2"><b>A, B, C, *</b></Typography>
            <Typography variant="body2" color="secondary">1× / 5× / 20×</Typography>
          </Box>
        </Paper>
        <Typography>Pay lines</Typography>

<Typography sx={{ lineHeight: "1em", whiteSpace: "pre" }}>-----   ·····   ·····</Typography>
<Typography sx={{ lineHeight: "1em", whiteSpace: "pre" }}>·····   -----   ·····</Typography>
<Typography sx={{ lineHeight: "1em", whiteSpace: "pre" }}>·····   ·····   -----</Typography>
<br />

<Typography sx={{ lineHeight: "1em", whiteSpace: "pre" }}>··^··   \···/   \···/</Typography>
<Typography sx={{ lineHeight: "1em", whiteSpace: "pre" }}>·/·\·   ·\·/·   ·---·</Typography>
<Typography sx={{ lineHeight: "1em", whiteSpace: "pre" }}>/···\   ··v··   ·····</Typography>
<br />

<Typography sx={{ lineHeight: "1em", whiteSpace: "pre" }}>·····   ·---·   ·····</Typography>
<Typography sx={{ lineHeight: "1em", whiteSpace: "pre" }}>·---·   /···\   \···/</Typography>
<Typography sx={{ lineHeight: "1em", whiteSpace: "pre" }}>/···\   ·····   ·---·</Typography>
        </>
    );
}

// https://felgo.com/doc/how-to-make-a-slot-game-tutorial/
