import React from "react";
import { Box, Button, Paper, Typography } from "@mui/material";

import { Player } from "@player";
import { getRecordKeys } from "../../Types/Record";
import { useCycleRerender } from "../../ui/React/hooks";
import { Page, Router } from "../../ui/Router";
import { Locations } from "../Locations";
import { GenericLocation } from "./GenericLocation";
import { exceptionAlert } from "../../utils/helpers/exceptionAlert";

export function JobRoot(): React.ReactElement {
  useCycleRerender();

  const jobs = getRecordKeys(Player.jobs).map((companyName) => {
    const location = Locations[companyName];
    if (location == null) {
      exceptionAlert(new Error(`Player.jobs contains invalid data. companyName: ${companyName}.`), true);
      return <></>;
    }
    return (
      <Box key={companyName} sx={{ marginBottom: "20px", minWidth: 0 }}>
        <GenericLocation location={location} showBackButton={false} />
      </Box>
    );
  });

  if (jobs.length === 0) {
    return (
      <Box sx={{ p: 2, pr: { md: "200px" } }}>
        <Box sx={{ maxWidth: "60ch" }}>
          <Typography variant="h5" color="primary" sx={{ mb: 1 }}>
            No active jobs
          </Typography>
          <Paper sx={{ p: 1.5 }}>
            <Typography variant="body2" color="secondary" sx={{ mb: 1.25 }}>
              Visit a company in the City to apply for a job. Starter companies like Joe&apos;s Guns and FoodNStuff have
              no skill requirements, while Megacorps unlock higher salaries, promotions, and corporation factions once
              your stats grow.
            </Typography>
            <Button onClick={() => Router.toPage(Page.City)}>Go to City</Button>
          </Paper>
        </Box>
      </Box>
    );
  }

  return (
    <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, 30em)", gap: 2, pr: { md: "200px" } }}>
      {jobs}
    </Box>
  );
}
