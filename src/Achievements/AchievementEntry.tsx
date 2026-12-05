import React from "react";

import { Box, Typography } from "@mui/material";
import LinkOffIcon from "@mui/icons-material/LinkOff";

import { Achievement } from "./Achievements";
import { Settings } from "../Settings/Settings";
import { AchievementIcon } from "./AchievementIcon";

interface IProps {
  achievement: Achievement;
  unlockedOn?: number;
  cssFiltersUnlocked: string;
  cssFiltersLocked: string;
}

export function AchievementEntry({
  achievement,
  unlockedOn,
  cssFiltersUnlocked,
  cssFiltersLocked,
}: IProps): JSX.Element {
  if (!achievement) return <></>;
  const isUnlocked = unlockedOn !== undefined;

  const mainColor = isUnlocked ? Settings.theme.primary : Settings.theme.secondarylight;
  const captionColor = isUnlocked ? Settings.theme.primarydark : Settings.theme.secondary;

  let achievedOn: string | null = null;
  if (unlockedOn !== undefined && Number.isFinite(unlockedOn)) {
    const date = new Date(unlockedOn);
    if (!Number.isNaN(date.getTime())) {
      achievedOn = date.toLocaleString();
    }
  }

  return (
    <Box
      sx={{
        border: `1px solid ${Settings.theme.well}`,
        height: "100%",
        boxSizing: "border-box",
      }}
    >
      <Box
        sx={{
          display: "flex",
          flexDirection: "row",
          flexWrap: "nowrap",
          alignItems: "center",
        }}
      >
        <Box sx={{ flexShrink: 0, display: "flex" }}>
          <AchievementIcon
            achievement={achievement}
            unlocked={isUnlocked}
            size="72px"
            colorFilters={isUnlocked ? cssFiltersUnlocked : cssFiltersLocked}
          />
        </Box>
        <Box
          sx={{
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            px: 1,
            py: 0.5,
            flex: 1,
            minWidth: 0,
          }}
        >
          <Typography variant="h6" sx={{ color: mainColor }}>
            {achievement.Name}
          </Typography>
          <Typography variant="body2" sx={{ color: mainColor }}>
            {achievement.Description}
          </Typography>
          {isUnlocked && (
            <Typography variant="caption" sx={{ fontSize: "12px", color: captionColor }}>
              {achievedOn ? `Acquired on ${achievedOn}` : "Acquired"}
            </Typography>
          )}
          {achievement.NotInSteam && (
            <Box /* This box is used to vertically center the taller LinkOffIcon with the Typography */
              sx={{
                display: "flex",
                flexDirection: "row",
                flexWrap: "wrap",
                alignItems: "center",
              }}
            >
              <LinkOffIcon sx={{ fontSize: "20px", color: captionColor, marginRight: 1 }} />
              <Typography variant="caption" sx={{ fontSize: "12px", color: captionColor }}>
                No equivalent Steam achievement
              </Typography>
            </Box>
          )}
        </Box>
      </Box>
    </Box>
  );
}
