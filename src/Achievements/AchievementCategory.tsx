import React from "react";

import { Accordion, AccordionSummary, AccordionDetails, Typography, Box } from "@mui/material";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";

import { Achievement } from "./Achievements";

interface IProps {
  title: string;
  achievements: { achievement: Achievement }[];
  allAchievements?: { achievement: Achievement }[];
  usePadding?: boolean;
  defaultExpanded?: boolean;
}

function steamCount(achievements: { achievement: Achievement }[]): number {
  return achievements.filter((entry) => !entry.achievement.NotInSteam).length;
}

export function AchievementCategory({
  title,
  achievements,
  allAchievements,
  usePadding,
  defaultExpanded,
  children,
}: React.PropsWithChildren<IProps>): JSX.Element {
  return (
    <Accordion defaultExpanded={defaultExpanded ?? !!allAchievements} disableGutters square>
      <AccordionSummary expandIcon={<ExpandMoreIcon color="primary" />}>
        {allAchievements ? (
          <Typography variant="h5" sx={{ my: 1 }}>
            {title} ({achievements.length}/{allAchievements.length}, {steamCount(achievements)}/
            {steamCount(allAchievements)} for Steam)
          </Typography>
        ) : (
          <Typography variant="h5" color="secondary">
            {title} ({achievements.length} remaining, {steamCount(achievements)} for Steam)
          </Typography>
        )}
      </AccordionSummary>
      <AccordionDetails sx={usePadding ? { pt: 2 } : undefined}>
        <Box
          sx={{
            display: "grid",
            gap: 2,
            gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 420px), 1fr))",
          }}
        >
          {children}
        </Box>
      </AccordionDetails>
    </Accordion>
  );
}
