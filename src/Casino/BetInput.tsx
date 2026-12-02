import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import React, { useState } from "react";
import { Player } from "@player";
import { Settings } from "../Settings/Settings";
import { formatMoney } from "../ui/formatNumber";
import { computeQuickBetAmount, parseCasinoBetInput } from "./casinoGuidance";

export interface BetInputProps {
  initialBet: number;
  maxBet: number;
  gameInProgress: boolean;
  setBet: (bet: number) => void;
  validBetCallback?: () => void;
  invalidBetCallback?: () => void;
}

const QUICK_BET_PRESETS: readonly { label: string; fraction: number }[] = [
  { label: "Min", fraction: 0 },
  { label: "10%", fraction: 0.1 },
  { label: "50%", fraction: 0.5 },
  { label: "Max", fraction: 1 },
];

export function BetInput({
  initialBet,
  maxBet,
  gameInProgress,
  setBet,
  validBetCallback,
  invalidBetCallback,
}: BetInputProps): React.ReactElement {
  const [betValue, setBetValue] = useState<string>(initialBet.toString());
  const [parsedBet, setParsedBet] = useState<number>(initialBet);
  const [isValidBet, setIsValidBet] = useState<boolean>(initialBet > 0);
  const [helperText, setHelperText] = useState<string>("");

  const onChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const betInput = event.target.value;
    const parsed = parseCasinoBetInput(betInput, maxBet);
    /**
     * We intentionally do not reject unaffordable bets here. The player's money can change between these checks
     * and when the bet is actually used, and Game.ts handles unaffordable wagers with its dialog check.
     */
    if (!parsed.valid) {
      setBetValue(betInput);
      setParsedBet(0);
      setIsValidBet(false);
      setBet(0);
      setHelperText(parsed.reason === "non_positive" ? "Must bet a positive amount" : "Not a valid number");
      invalidBetCallback?.();
      return;
    }

    // For player convenience, valid values above maxBet clamp directly to maxBet.
    setBetValue(parsed.clamped ? String(parsed.value) : betInput);
    setParsedBet(parsed.value);
    setIsValidBet(true);
    setBet(parsed.value);
    setHelperText("");
    validBetCallback?.();
  };

  const applyQuickBet = (fraction: number): void => {
    if (gameInProgress) {
      return;
    }
    const amount = computeQuickBetAmount(fraction, Player.money, maxBet, 1);
    setBetValue(String(amount));
    setParsedBet(amount);
    setIsValidBet(true);
    setHelperText("");
    setBet(amount);
    validBetCallback?.();
  };

  const cashShortfall =
    isValidBet && parsedBet > 0 && Number.isFinite(Player.money) && parsedBet > Player.money
      ? parsedBet - Player.money
      : 0;

  return (
    <Box sx={{ mt: 2, mb: 1.5 }}>
      <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1 }}>
        <TextField
          sx={{
            width: "220px",
            "& .MuiInputLabel-root.Mui-disabled": {
              WebkitTextFillColor: Settings.theme.disabled,
            },
            "& .MuiInputBase-input.Mui-disabled": {
              WebkitTextFillColor: Settings.theme.disabled,
            },
          }}
          value={betValue}
          label={<>Wager (Max: {formatMoney(maxBet)})</>}
          disabled={gameInProgress}
          onChange={onChange}
          error={helperText !== ""}
          helperText={helperText}
          type="number"
          InputProps={{
            // Without startAdornment, label and placeholder are only shown when TextField is focused
            startAdornment: <></>,
          }}
        />
        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.5 }}>
          {QUICK_BET_PRESETS.map((preset) => (
            <Button
              key={preset.label}
              size="small"
              disabled={gameInProgress}
              onClick={() => applyQuickBet(preset.fraction)}
            >
              {preset.label}
            </Button>
          ))}
        </Box>
      </Box>
      {cashShortfall > 0 && (
        <Typography variant="body2" sx={{ color: "warning.main", mt: 0.5 }}>
          Exceeds current cash — short by {formatMoney(cashShortfall)}
        </Typography>
      )}
    </Box>
  );
}
