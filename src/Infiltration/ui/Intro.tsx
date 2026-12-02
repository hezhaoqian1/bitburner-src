import { Box, Button, Container, Paper, Tooltip, Typography } from "@mui/material";
import React, { useCallback } from "react";
import { Settings } from "../../Settings/Settings";
import { formatHp, formatMoney, formatNumberNoSuffix, formatPercent, formatReputation } from "../../ui/formatNumber";
import { Player } from "@player";
import type { Infiltration } from "../Infiltration";
import { calculateDamageAfterFailingInfiltration } from "../utils";
import {
  calculateInfiltratorsRepReward,
  calculateSellInformationCashReward,
  calculateTradeInformationRepReward,
} from "../formulas/victory";
import { Factions } from "../../Faction/Factions";
import { FactionName } from "../../Faction/Enums";
import { calculateMarketDemandMultiplier, calculateReward, MaxDifficultyForInfiltration } from "../formulas/game";
import { useRerender } from "../../ui/React/hooks";

interface IProps {
  state: Infiltration;
}

function arrowPart(color: string, length: number): JSX.Element {
  let arrow = "";
  if (length <= 0) length = 0;
  else if (length > 13) length = 13;
  else {
    length--;
    arrow = ">";
  }
  return (
    <span style={{ color: color }}>
      {"=".repeat(length)}
      {arrow}
      {" ".repeat(13 - arrow.length - length)}
    </span>
  );
}

function coloredArrow(difficulty: number): JSX.Element {
  const cappedDifficulty = Math.min(difficulty, MaxDifficultyForInfiltration);
  if (cappedDifficulty === 0) {
    return (
      <span style={{ color: Settings.theme.success }}>
        {">"}
        {" ".repeat(51)}
      </span>
    );
  } else {
    return (
      <>
        {arrowPart(Settings.theme.success, cappedDifficulty * 13)}
        {arrowPart(Settings.theme.warning, (cappedDifficulty - 1) * 13)}
        {arrowPart(Settings.theme.warning, (cappedDifficulty - 2) * 13)}
        {arrowPart(Settings.theme.error, (cappedDifficulty - 3) * 26)}
      </>
    );
  }
}

export function Intro({ state }: IProps): React.ReactElement {
  // We need to rerender ourselves based on things that change that aren't
  // reflected in Infiltration itself.
  useRerender(1000);

  const timestampNow = Date.now();

  const reward = calculateReward(state.startingSecurityLevel);
  const repGain = calculateTradeInformationRepReward(reward, state.maxLevel, state.startingSecurityLevel, timestampNow);
  const moneyGain = calculateSellInformationCashReward(
    reward,
    state.maxLevel,
    state.startingSecurityLevel,
    timestampNow,
  );
  const soaRepGain = calculateInfiltratorsRepReward(
    Factions[FactionName.ShadowsOfAnarchy],
    state.maxLevel,
    state.startingSecurityLevel,
    timestampNow,
  );
  const marketRateMultiplier = calculateMarketDemandMultiplier(timestampNow, false);
  const damagePerFail = calculateDamageAfterFailingInfiltration(state.startingSecurityLevel);
  const safeCurrentHp = Number.isFinite(Player.hp.current) ? Math.max(0, Player.hp.current) : 0;
  const survivableMistakes =
    Number.isFinite(damagePerFail) && damagePerFail > 0
      ? Math.max(0, Math.ceil(safeCurrentHp / damagePerFail) - 1)
      : null;
  const isTooSecure = state.startingDifficulty >= MaxDifficultyForInfiltration;

  const start = useCallback(() => state.startInfiltration(), [state]);
  const cancel = useCallback(() => state.cancel(), [state]);

  let warningMessage;
  if (state.startingDifficulty >= MaxDifficultyForInfiltration) {
    warningMessage = (
      <Typography color={Settings.theme.error} textAlign="center">
        This location is too secure for your current abilities. You cannot infiltrate it.
      </Typography>
    );
  } else if (state.startingDifficulty >= 1.5) {
    warningMessage = (
      <Typography
        color={state.startingDifficulty > 2 ? Settings.theme.error : Settings.theme.warning}
        textAlign="center"
      >
        This location is too heavily guarded for your current stats. You should train more or find an easier location.
      </Typography>
    );
  }

  return (
    <Container sx={{ alignItems: "center", pr: { md: "180px" } }}>
      <Paper sx={{ p: 1, mb: 1, display: "grid", justifyItems: "center" }}>
        <Typography variant="h4">
          Infiltrating <b>{state.location.name}</b>
        </Typography>

        <Typography variant="h6">
          <b>HP: {`${formatHp(Player.hp.current)} / ${formatHp(Player.hp.max)}`}</b>
        </Typography>
        <Typography variant="h6">
          <b>Lose {formatHp(damagePerFail)} HP for each failure</b>
        </Typography>
        {survivableMistakes !== null && (
          <Typography
            variant="body2"
            color={survivableMistakes === 0 ? undefined : "secondary"}
            textAlign="center"
            sx={survivableMistakes === 0 ? { color: "warning.main", fontWeight: 600, mb: 0.5 } : { mb: 0.5 }}
          >
            {survivableMistakes === 0
              ? "You can survive 0 mistakes before hospitalization — any failure will hospitalize you!"
              : `You can survive ${survivableMistakes} ${
                  survivableMistakes === 1 ? "mistake" : "mistakes"
                } before hospitalization.`}
          </Typography>
        )}
        <Typography variant="body2" color="secondary" textAlign="center" sx={{ maxWidth: "68ch", mb: 0.5 }}>
          Reaching 0 HP sends you to the Hospital (costs up to 10% of current cash, max $100k per HP lost). Cancelling
          voluntarily deals no extra damage or cash penalty.
        </Typography>

        <Typography variant="h6">
          <b>Maximum clearance level: </b>
          {state.maxLevel}
        </Typography>

        <br />
        <Typography variant="h6">
          <b>Reward: </b>
        </Typography>
        <Typography component="div">
          <ul style={{ marginTop: 0 }}>
            <li>Reputation (choose any joined faction that offers work on victory): {formatReputation(repGain)}</li>
            <li>Money: {formatMoney(moneyGain)}</li>
            {Player.factions.includes(FactionName.ShadowsOfAnarchy) && (
              <li>SoA reputation: {formatReputation(soaRepGain)}</li>
            )}
            <li>
              Market demand:{" "}
              {marketRateMultiplier >= 0
                ? formatPercent(marketRateMultiplier, Math.abs(marketRateMultiplier - 1) > 1e-9 ? 3 : 0)
                : `0% (${formatPercent(marketRateMultiplier)})`}{" "}
              (temporarily drops after each successful infiltration and recovers over time)
            </li>
          </ul>
        </Typography>

        <Typography
          variant="h6"
          sx={{
            color:
              state.startingDifficulty > 2
                ? Settings.theme.error
                : state.startingDifficulty > 1
                ? Settings.theme.warning
                : Settings.theme.primary,
            display: "flex",
            alignItems: "center",
          }}
        >
          <b>Difficulty:&nbsp;</b>
          {formatNumberNoSuffix(state.startingDifficulty * (100 / MaxDifficultyForInfiltration))} / 100
        </Typography>
        <Typography sx={{ lineHeight: "1em", whiteSpace: "pre" }}>
          [{coloredArrow(state.startingDifficulty)}]
        </Typography>
        <Typography
          sx={{ lineHeight: "1em", whiteSpace: "pre" }}
        >{`▲            ▲            ▲            ▲           ▲`}</Typography>
        <Typography
          sx={{ lineHeight: "1em", whiteSpace: "pre" }}
        >{`  Trivial       Normal        Hard        Brutal    Impossible`}</Typography>
        <Typography variant="body2" color="secondary" textAlign="center" sx={{ mt: 1, maxWidth: "68ch" }}>
          Difficulty is lowered by Combat stats (Str/Def/Dex/Agi) and Charisma (train at a Gym or University), not
          Hacking; higher Defense also increases your max HP.
        </Typography>

        {warningMessage && (
          <>
            <br />
            {warningMessage}
          </>
        )}
      </Paper>

      <Paper sx={{ p: 1, display: "grid", justifyItems: "center" }}>
        <Typography sx={{ width: "75%", textAlign: "center" }}>
          <b>Infiltration</b> is a series of short minigames that get progressively harder. You take damage for failing
          them. Reaching the maximum level rewards you with intel that you can trade for money or reputation.
          <br />
          <br />
          <b>Gameplay:</b>
        </Typography>
        <ul>
          <Typography>
            <li>
              The minigames you play are randomly selected.
              <br />
              It might take you a few tries to get used to them.
            </li>
            <li>No game requires use of the mouse.</li>
            <li>
              <b>Spacebar</b> is the default action/confirm button.
            </li>
            <li>
              The <b>arrow keys</b> and <b>WASD</b> can be used interchangeably.
            </li>
            <li>Sometimes the rest of the keyboard is used.</li>
          </Typography>
        </ul>

        <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", width: "100%" }}>
          <Tooltip
            title={
              isTooSecure ? (
                <Typography>
                  This location is too secure for your current abilities. Train Combat stats (Str/Def/Dex/Agi) and
                  Charisma or choose an easier location.
                </Typography>
              ) : (
                ""
              )
            }
          >
            <span style={{ display: "flex" }}>
              <Button fullWidth onClick={start} disabled={isTooSecure}>
                Start
              </Button>
            </span>
          </Tooltip>
          <Button onClick={cancel}>Cancel</Button>
        </Box>
      </Paper>
    </Container>
  );
}
