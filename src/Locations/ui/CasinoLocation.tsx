import React, { useState } from "react";
import Button from "@mui/material/Button";
import Paper from "@mui/material/Paper";
import Typography from "@mui/material/Typography";
import { Box } from "@mui/material";
import { Player } from "@player";
import { Blackjack, DECK_COUNT } from "../../Casino/Blackjack";
import { CoinFlip } from "../../Casino/CoinFlip";
import { Roulette } from "../../Casino/Roulette";
import { SlotMachine } from "../../Casino/SlotMachine";
import { getCasinoCapStatus } from "../../Casino/casinoGuidance";
import { Money } from "../../ui/React/Money";
import { useCycleRerender } from "../../ui/React/hooks";
import { formatMoney } from "../../ui/formatNumber";

enum GameType {
  None = "none",
  Coin = "coin",
  Slots = "slots",
  Roulette = "roulette",
  Blackjack = "blackjack",
}

export function CasinoLocation(): React.ReactElement {
  useCycleRerender();
  const [game, setGame] = useState(GameType.None);
  const capStatus = getCasinoCapStatus(Player.getCasinoWinnings());

  function updateGame(nextGame: GameType): void {
    setGame(nextGame);
  }

  return (
    <Box sx={{ pr: { md: "200px" }, boxSizing: "border-box" }}>
      <Paper sx={{ p: 1.5, mb: 1.5 }}>
        <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", columnGap: 2.5, rowGap: 0.5 }}>
          <Typography variant="body2">
            <b>Cash:</b> <Money money={Player.money} />
          </Typography>
          <Typography variant="body2">
            <b>Net Casino Winnings:</b> <Money money={capStatus.winnings} /> / {formatMoney(capStatus.limit)} cap
          </Typography>
          {!capStatus.isBanned && (
            <Typography variant="body2" color="secondary">
              Remaining headroom: <Money money={capStatus.remaining} /> (resets on Augmentation install)
            </Typography>
          )}
        </Box>
        {capStatus.isBanned && (
          <Typography variant="body2" sx={{ color: "error.main", fontWeight: 600, mt: 0.75 }}>
            Casino winnings cap exceeded (&gt; {formatMoney(capStatus.limit)}) — you have been kicked out until your
            next Augmentation reset.
          </Typography>
        )}
      </Paper>

      {game === GameType.None && (
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: { xs: "1fr", sm: "minmax(15rem, max-content) minmax(0, 1fr)" },
            columnGap: 2,
            rowGap: 0.75,
            alignItems: "center",
            maxWidth: "100%",
          }}
        >
          <Button onClick={() => updateGame(GameType.Coin)} sx={{ justifyContent: "flex-start" }}>
            Play coin flip
          </Button>
          <Typography variant="body2" color="secondary">
            Max bet: {formatMoney(10e3)} &middot; Pays 1:1
          </Typography>

          <Button onClick={() => updateGame(GameType.Slots)} sx={{ justifyContent: "flex-start" }}>
            Play slots
          </Button>
          <Typography variant="body2" color="secondary">
            Max bet: {formatMoney(1e6)} &middot; 9 paylines, up to 1,000×
          </Typography>

          <Button onClick={() => updateGame(GameType.Roulette)} sx={{ justifyContent: "flex-start" }}>
            Play roulette
          </Button>
          <Typography variant="body2" color="secondary">
            Max bet: {formatMoney(10e6)} &middot; Single 36:1, Dozen 2:1, Even-money 1:1
          </Typography>

          <Button onClick={() => updateGame(GameType.Blackjack)} sx={{ justifyContent: "flex-start" }}>
            Play blackjack ({DECK_COUNT} decks)
          </Button>
          <Typography variant="body2" color="secondary">
            Max bet: {formatMoney(100e6)} &middot; Blackjack pays 3:2
          </Typography>
        </Box>
      )}
      {game !== GameType.None && (
        <Box sx={{ maxWidth: "100%" }}>
          <Button onClick={() => updateGame(GameType.None)} sx={{ mb: 1 }}>
            Stop playing
          </Button>
          {game === GameType.Coin && <CoinFlip />}
          {game === GameType.Slots && <SlotMachine />}
          {game === GameType.Roulette && <Roulette />}
          {game === GameType.Blackjack && <Blackjack />}
        </Box>
      )}
    </Box>
  );
}
