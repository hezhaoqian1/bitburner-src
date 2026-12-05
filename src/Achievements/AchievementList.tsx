import React, { useMemo, useState } from "react";

import { Box, Button, TextField, Typography } from "@mui/material";

import { AchievementCategory } from "./AchievementCategory";
import { AchievementEntry } from "./AchievementEntry";
import { Achievement, PlayerAchievement } from "./Achievements";
import { Settings } from "../Settings/Settings";
import { getFiltersFromHex } from "../ThirdParty/colorUtils";
import { CorruptibleText } from "../ui/React/CorruptibleText";
import { pluralize } from "../utils/I18nUtils";

interface IProps {
  achievements: Achievement[];
  playerAchievements: PlayerAchievement[];
}

interface AchievementEntryData {
  achievement: Achievement;
  unlockedOn: number | undefined;
  isUnlocked: boolean;
}

export function AchievementList({ achievements, playerAchievements }: IProps): JSX.Element {
  const [searchQuery, setSearchQuery] = useState("");
  const [steamOnly, setSteamOnly] = useState(false);

  // Need to transform the primary/secondary colors into css filters to change the color of the SVG.
  const primaryTheme = Settings.theme.primary;
  const secondaryTheme = Settings.theme.secondary;
  const cssPrimary = useMemo(() => getFiltersFromHex(primaryTheme), [primaryTheme]);
  const cssSecondary = useMemo(() => getFiltersFromHex(secondaryTheme), [secondaryTheme]);

  const unlockedById = new Map<string, number>();
  for (const playerAchievement of playerAchievements) {
    if (playerAchievement.unlockedOn !== undefined) {
      unlockedById.set(playerAchievement.ID, playerAchievement.unlockedOn);
    }
  }

  const data: AchievementEntryData[] = achievements
    .map((achievement) => {
      const isUnlocked = unlockedById.has(achievement.ID);
      return {
        achievement,
        unlockedOn: isUnlocked ? unlockedById.get(achievement.ID) : undefined,
        isUnlocked,
      };
    })
    .sort((a, b) => {
      const aTime = a.unlockedOn !== undefined && Number.isFinite(a.unlockedOn) ? a.unlockedOn : 0;
      const bTime = b.unlockedOn !== undefined && Number.isFinite(b.unlockedOn) ? b.unlockedOn : 0;
      return bTime - aTime;
    });

  const unlocked: AchievementEntryData[] = [];
  const secret: AchievementEntryData[] = [];
  const unavailable: AchievementEntryData[] = [];
  const locked: AchievementEntryData[] = [];

  const excludedFromLockedIds = new Set<string>();
  for (const entry of data) {
    if (entry.isUnlocked) {
      unlocked.push(entry);
      excludedFromLockedIds.add(entry.achievement.ID);
    } else if (entry.achievement.Secret) {
      secret.push(entry);
      excludedFromLockedIds.add(entry.achievement.ID);
    } else if (entry.achievement.Visible && !entry.achievement.Visible()) {
      unavailable.push(entry);
      excludedFromLockedIds.add(entry.achievement.ID);
    }
  }
  for (const entry of data) {
    if (!excludedFromLockedIds.has(entry.achievement.ID)) {
      locked.push(entry);
    }
  }

  const trimmedQuery = searchQuery.trim();
  const normalizedQuery = trimmedQuery.toLowerCase();
  const hasTextSearch = normalizedQuery.length > 0;

  // STRICT ZERO-SPOILER FILTER: text search ONLY inspects visible (unlocked/locked) achievements.
  const matchesVisibleFilter = (entry: AchievementEntryData): boolean => {
    if (steamOnly && entry.achievement.NotInSteam) {
      return false;
    }
    if (!hasTextSearch) {
      return true;
    }
    return (
      (entry.achievement.Name ?? "").toLowerCase().includes(normalizedQuery) ||
      (entry.achievement.Description ?? "").toLowerCase().includes(normalizedQuery)
    );
  };

  const visibleUnlocked = unlocked.filter(matchesVisibleFilter);
  const visibleLocked = locked.filter(matchesVisibleFilter);
  const visibleUnavailable = steamOnly ? unavailable.filter((entry) => !entry.achievement.NotInSteam) : unavailable;
  const visibleSecret = steamOnly ? secret.filter((entry) => !entry.achievement.NotInSteam) : secret;
  const allCategoryPool = steamOnly ? data.filter((entry) => !entry.achievement.NotInSteam) : data;
  const totalVisibleMatches = visibleUnlocked.length + visibleLocked.length;
  const isFiltered = hasTextSearch || steamOnly;

  return (
    <Box sx={{ my: 2 }}>
      <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1, mb: 1.5 }}>
        <TextField
          size="small"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search achievements by name or description..."
          inputProps={{ "aria-label": "Search achievements" }}
          sx={{ flex: "1 1 260px", maxWidth: "480px" }}
        />
        {searchQuery.length > 0 && (
          <Button size="small" onClick={() => setSearchQuery("")}>
            Clear
          </Button>
        )}
        <Button
          size="small"
          variant="outlined"
          aria-pressed={steamOnly}
          onClick={() => setSteamOnly((prev) => !prev)}
          sx={
            steamOnly
              ? {
                  borderColor: "primary.main",
                  color: "primary.main",
                  fontWeight: 700,
                  whiteSpace: "nowrap",
                }
              : {
                  borderColor: "secondary.main",
                  color: "secondary.main",
                  whiteSpace: "nowrap",
                }
          }
        >
          Steam only
        </Button>
      </Box>

      {isFiltered && (
        <Typography variant="body2" color="secondary" sx={{ mb: 1.5 }}>
          Showing {pluralize(totalVisibleMatches, "matching achievement")}
          {steamOnly ? " (Steam only)" : ""}
          {hasTextSearch ? ` for "${trimmedQuery}"` : ""}.
        </Typography>
      )}

      {visibleUnlocked.length > 0 && (
        <AchievementCategory
          title="Acquired"
          achievements={visibleUnlocked}
          allAchievements={allCategoryPool}
          usePadding={true}
        >
          {visibleUnlocked.map((item) => (
            <AchievementEntry
              key={`unlocked_${item.achievement.ID}`}
              achievement={item.achievement}
              unlockedOn={item.unlockedOn}
              cssFiltersUnlocked={cssPrimary}
              cssFiltersLocked={cssSecondary}
            />
          ))}
        </AchievementCategory>
      )}
      {visibleLocked.length > 0 && (
        <AchievementCategory
          key={hasTextSearch ? "locked-search" : "locked"}
          title="Locked"
          achievements={visibleLocked}
          usePadding={true}
          defaultExpanded={hasTextSearch}
        >
          {visibleLocked.map((item) => (
            <AchievementEntry
              key={`locked_${item.achievement.ID}`}
              achievement={item.achievement}
              cssFiltersUnlocked={cssPrimary}
              cssFiltersLocked={cssSecondary}
            />
          ))}
        </AchievementCategory>
      )}
      {isFiltered && visibleUnlocked.length === 0 && visibleLocked.length === 0 && (
        <Box sx={{ my: 2, display: "flex", alignItems: "center", flexWrap: "wrap", gap: 1 }}>
          <Typography color="secondary">
            {hasTextSearch
              ? `No visible achievements match "${trimmedQuery}".`
              : "No visible Steam achievements found."}
          </Typography>
          <Button
            size="small"
            onClick={() => {
              setSearchQuery("");
              setSteamOnly(false);
            }}
          >
            Reset filters
          </Button>
        </Box>
      )}
      {!hasTextSearch && visibleUnavailable.length > 0 && (
        <AchievementCategory title="Unavailable" achievements={visibleUnavailable}>
          <Typography sx={{ mt: 1 }}>
            {pluralize(visibleUnavailable.length, "additional achievement")} hidden behind content you don't have access
            to.
          </Typography>
        </AchievementCategory>
      )}
      {!hasTextSearch && visibleSecret.length > 0 && (
        <AchievementCategory title="Secret" achievements={visibleSecret}>
          <Typography color="secondary" sx={{ mt: 1 }}>
            {visibleSecret.map((item) => (
              <span key={`secret_${item.achievement.ID}`}>
                <CorruptibleText content={item.achievement.ID} spoiler={true}></CorruptibleText>
                <br />
              </span>
            ))}
          </Typography>
        </AchievementCategory>
      )}
    </Box>
  );
}
