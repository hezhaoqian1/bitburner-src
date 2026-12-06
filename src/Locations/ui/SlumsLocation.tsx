/**
 * React Subcomponent for displaying a location's UI, when that location is a slum
 *
 * This subcomponent renders all of the buttons for committing crimes
 */
import React, { useState } from "react";
import Button from "@mui/material/Button";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { Box } from "@mui/material";

import { CrimeType } from "@enums";
import { Player } from "@player";
import type { Person as IPerson } from "@nsdefs";
import { Crime } from "../../Crime/Crime";
import { Crimes } from "../../Crime/Crimes";
import { calculateCrimeWorkStats } from "../../Work/Formulas";
import { formatExp, formatMoney, formatNumber, formatPercent } from "../../ui/formatNumber";
import { Page, Router } from "../../ui/Router";
import { useRerender } from "../../ui/React/hooks";
import { convertTimeMsToTimeElapsedString } from "../../utils/StringHelperFunctions";

export interface CrimeDisplaySummary {
  crime: Crime;
  chance: number;
  money: number;
  timeMs: number;
  expectedMoneyPerSec: number;
  keyStats: string[];
  expParts: string[];
}

function formatCompactDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "0s";
  const totalSec = Math.round(ms / 1000);
  if (totalSec < 60) return `${totalSec}s`;
  const mins = Math.floor(totalSec / 60);
  const remSec = totalSec % 60;
  return remSec > 0 ? `${mins}m ${remSec}s` : `${mins}m`;
}

export function getCrimeKeyStats(crime: Crime): string[] {
  const stats: string[] = [];
  if (crime.hacking_success_weight > 0) stats.push("Hack");
  if (crime.strength_success_weight > 0) stats.push("Str");
  if (crime.defense_success_weight > 0) stats.push("Def");
  if (crime.dexterity_success_weight > 0) stats.push("Dex");
  if (crime.agility_success_weight > 0) stats.push("Agi");
  if (crime.charisma_success_weight > 0) stats.push("Cha");
  return stats;
}

export function getCrimeDisplaySummary(crime: Crime, person: IPerson = Player): CrimeDisplaySummary {
  const rawChance = crime.successRate(person);
  const chance = Number.isFinite(rawChance) ? Math.max(0, Math.min(1, rawChance)) : 0;
  const gains = calculateCrimeWorkStats(person, crime);
  const money = Number.isFinite(gains.money) && gains.money > 0 ? gains.money : 0;
  const timeMs = Number.isFinite(crime.time) && crime.time > 0 ? crime.time : 0;
  const rawExpected = timeMs > 0 ? (chance * money) / (timeMs / 1000) : 0;
  const expectedMoneyPerSec = Number.isFinite(rawExpected) && rawExpected > 0 ? rawExpected : 0;

  const expParts: string[] = [];
  if (Number.isFinite(gains.hackExp) && gains.hackExp > 0) expParts.push(`Hack +${formatExp(gains.hackExp)}`);
  if (Number.isFinite(gains.strExp) && gains.strExp > 0) expParts.push(`Str +${formatExp(gains.strExp)}`);
  if (Number.isFinite(gains.defExp) && gains.defExp > 0) expParts.push(`Def +${formatExp(gains.defExp)}`);
  if (Number.isFinite(gains.dexExp) && gains.dexExp > 0) expParts.push(`Dex +${formatExp(gains.dexExp)}`);
  if (Number.isFinite(gains.agiExp) && gains.agiExp > 0) expParts.push(`Agi +${formatExp(gains.agiExp)}`);
  if (Number.isFinite(gains.chaExp) && gains.chaExp > 0) expParts.push(`Cha +${formatExp(gains.chaExp)}`);
  if (person.skills.intelligence > 0 && Number.isFinite(gains.intExp) && gains.intExp > 0) {
    expParts.push(`Int +${formatExp(gains.intExp)}`);
  }

  return {
    crime,
    chance,
    money,
    timeMs,
    expectedMoneyPerSec,
    keyStats: getCrimeKeyStats(crime),
    expParts,
  };
}

type CrimeSortMode = "default" | "money" | "chance" | "karma";

function getExpectedKarmaPerSec(summary: CrimeDisplaySummary): number {
  if (summary.timeMs <= 0 || !Number.isFinite(summary.crime.karma) || summary.crime.karma <= 0) {
    return 0;
  }
  // Matches CrimeWork.ts:104-120: 100% karma on success, 25% karma on failure
  const expectedKarma = (summary.chance + (1 - summary.chance) * 0.25) * summary.crime.karma;
  const rate = expectedKarma / (summary.timeMs / 1000);
  return Number.isFinite(rate) && rate > 0 ? rate : 0;
}

export function SlumsLocation(): React.ReactElement {
  useRerender(1000);
  const [sortMode, setSortMode] = useState<CrimeSortMode>("default");
  const summaries = Object.values(Crimes).map((crime) => getCrimeDisplaySummary(crime, Player));

  let bestCrimeType: CrimeType | null = null;
  let bestExpectedMoneyPerSec = 0;
  for (const s of summaries) {
    if (s.expectedMoneyPerSec > bestExpectedMoneyPerSec) {
      bestExpectedMoneyPerSec = s.expectedMoneyPerSec;
      bestCrimeType = s.crime.type;
    }
  }

  const displayedSummaries =
    sortMode === "default"
      ? summaries
      : [...summaries].sort((a, b) => {
          if (sortMode === "money") {
            return b.expectedMoneyPerSec - a.expectedMoneyPerSec;
          }
          if (sortMode === "chance") {
            return b.chance - a.chance;
          }
          return getExpectedKarmaPerSec(b) - getExpectedKarmaPerSec(a);
        });

  const safeKarma = Number.isFinite(Player.karma) ? Player.karma : 0;
  const safeKills = Number.isFinite(Player.numPeopleKilled) ? Player.numPeopleKilled : 0;

  function doCrime(e: React.MouseEvent<HTMLElement>, crime: Crime) {
    if (!e.isTrusted) return;
    crime.commit();
    Router.toPage(Page.Work);
    Player.focus = true;
  }

  return (
    <Box sx={{ pr: { md: "180px" }, boxSizing: "border-box" }}>
      <Typography variant="body2" color="secondary" sx={{ mt: 1, mb: 0.5, maxWidth: "75ch" }}>
        Crimes repeat automatically until you stop them. Failed attempts pay $0 (no jail or HP loss) and still grant 25%
        of stat EXP — great for early combat training.
      </Typography>
      <Typography variant="body2" color="secondary" sx={{ mb: 1, maxWidth: "75ch" }}>
        Train Str/Def/Dex/Agi at a Gym (G) or Charisma/Hacking at a University (U) to raise success chances.
      </Typography>
      <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1.5, mb: 1.25 }}>
        <Typography variant="body2" color="secondary">
          Current Karma: {formatNumber(safeKarma, 2)} &middot; People Killed: {safeKills}
        </Typography>
        <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 0.5 }}>
          <Typography variant="body2" color="secondary" sx={{ mr: 0.5 }}>
            Sort:
          </Typography>
          {(
            [
              { mode: "default", label: "Default" },
              { mode: "money", label: "Best $/sec" },
              { mode: "chance", label: "Highest Chance" },
              { mode: "karma", label: "Most Karma/sec" },
            ] as const
          ).map((opt) => (
            <Button
              key={opt.mode}
              size="small"
              aria-pressed={sortMode === opt.mode}
              sx={
                sortMode === opt.mode
                  ? { borderColor: "primary.main", color: "primary.main", fontWeight: 700 }
                  : undefined
              }
              onClick={() => setSortMode(opt.mode)}
            >
              {opt.label}
            </Button>
          ))}
        </Box>
      </Box>
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "1fr", sm: "minmax(18rem, 24rem) minmax(0, 1fr)" },
          columnGap: 2,
          rowGap: 0.5,
          alignItems: "center",
          maxWidth: "100%",
        }}
      >
        {displayedSummaries.map((summary) => {
          const { crime, chance, money, timeMs, expectedMoneyPerSec, keyStats, expParts } = summary;
          const isBestMoney = bestCrimeType === crime.type;
          const tooltipTitle = (
            <Box sx={{ maxWidth: "46ch" }}>
              <Typography variant="body2">{crime.tooltipText}</Typography>
              <Typography variant="body2" sx={{ mt: 0.5 }}>
                Time: {convertTimeMsToTimeElapsedString(timeMs)} | Payout (on success): {formatMoney(money)} | Expected:{" "}
                {formatMoney(expectedMoneyPerSec)}/sec
              </Typography>
              {keyStats.length > 0 && <Typography variant="body2">Key stats: {keyStats.join(", ")}</Typography>}
              {expParts.length > 0 && (
                <Typography variant="body2">Stat EXP (on success; 25% on fail): {expParts.join(", ")}</Typography>
              )}
              <Typography variant="body2">
                Karma: -{formatNumber(crime.karma, 2)} (25% on fail)
                {crime.kills > 0 ? ` | Kills: +${crime.kills} (on success)` : ""}
              </Typography>
            </Box>
          );

          return (
            <React.Fragment key={crime.workName}>
              <Tooltip title={tooltipTitle}>
                <Button onClick={(e) => doCrime(e, crime)} sx={{ justifyContent: "flex-start" }}>
                  {crime.type} ({formatPercent(chance)} chance of success)
                </Button>
              </Tooltip>
              <Typography variant="body2" color="secondary" sx={{ whiteSpace: "normal", overflowWrap: "anywhere" }}>
                {formatCompactDuration(timeMs)} &middot; {formatMoney(money)} &middot; ~
                {formatMoney(expectedMoneyPerSec)}/s
                {keyStats.length > 0 ? ` · ${keyStats.join("/")}` : ""}
                {isBestMoney && (
                  <Box component="span" sx={{ color: "success.main", ml: 1 }}>
                    (Best $/sec)
                  </Box>
                )}
              </Typography>
            </React.Fragment>
          );
        })}
      </Box>
    </Box>
  );
}
