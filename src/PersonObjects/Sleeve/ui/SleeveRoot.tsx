import React, { useEffect, useState } from "react";

import { Box, Typography, Button, Container, Paper } from "@mui/material";

import { Player } from "@player";

import { SleeveElem } from "./SleeveElem";
import { FAQModal } from "./FAQModal";
import { useCycleRerender } from "../../../ui/React/hooks";
import { Settings } from "../../../Settings/Settings";
import {
  computeSleeveGuidance,
  isSleeveGuideHidden,
  setSleeveGuideDismissed,
  SleeveGuidanceEvents,
  type SleeveAlert,
} from "../sleeveGuidance";

function alertColor(severity: SleeveAlert["severity"]): string {
  switch (severity) {
    case "error":
      return "error.main";
    case "warning":
      return "warning.main";
    case "success":
      return "success.main";
    case "info":
      return "info.main";
  }
}

export function SleeveRoot(): React.ReactElement {
  const [FAQOpen, setFAQOpen] = useState(false);
  const rerender = useCycleRerender();

  useEffect(() => SleeveGuidanceEvents.subscribe(rerender), [rerender]);

  const guidance = computeSleeveGuidance(Player.sleeves, {
    disableSleeveExpAndAugmentation: Boolean(Player.bitNodeOptions.disableSleeveExpAndAugmentation),
  });
  const guideHidden = isSleeveGuideHidden(guidance.autoCollapsed);
  const visibleAlerts = guideHidden ? guidance.alerts.filter((alert) => alert.critical) : guidance.alerts;

  return (
    <Box sx={{ pr: { md: "200px" }, boxSizing: "border-box" }}>
      <Container disableGutters maxWidth="md" sx={{ mx: 0 }}>
        <Typography variant="h4">Sleeves</Typography>
        <Typography>
          Duplicate Sleeves are MK-V Synthoids (synthetic androids) into which your consciousness has been copied. In
          other words, these Synthoids contain a perfect duplicate of your mind.
          <br />
          <br />
          Sleeves can be used to perform different tasks simultaneously.
          <br />
          <br />
        </Typography>
        {Player.bitNodeOptions.disableSleeveExpAndAugmentation && (
          <Typography color={Settings.theme.warning}>
            You enabled the "Disable Sleeves' experience and augmentation" option. Your sleeves will not gain
            experience, and they won't be able to install augmentations.
            <br />
            <br />
          </Typography>
        )}
      </Container>

      <Button onClick={() => setFAQOpen(true)}>FAQ</Button>

      <Paper sx={{ p: 1.5, mt: 1.5, mb: 1.5 }}>
        <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 1 }}>
          <Box sx={{ display: "flex", alignItems: "baseline", flexWrap: "wrap", gap: 1 }}>
            <Typography variant="h6" color="primary">
              Sleeves Quick-Start &amp; Fleet Alerts
            </Typography>
            <Typography variant="body2" color="secondary">
              {guidance.totalSleeves > 0
                ? `${guidance.totalSleeves} sleeve${guidance.totalSleeves === 1 ? "" : "s"} · ${
                    guidance.idleCount
                  } idle · ${guidance.shockedCount} shocked`
                : "No Sleeves owned yet."}
            </Typography>
          </Box>
          <Button size="small" onClick={() => setSleeveGuideDismissed(!guideHidden)}>
            {guideHidden ? "Show Guide" : "Hide Guide"}
          </Button>
        </Box>

        {visibleAlerts.length > 0 && (
          <Box sx={{ mt: 1, display: "flex", flexDirection: "column", gap: 0.5 }}>
            {visibleAlerts.map((alert) => (
              <Typography key={alert.id} variant="body2" sx={{ color: alertColor(alert.severity) }}>
                • {alert.message}
              </Typography>
            ))}
          </Box>
        )}

        {!guideHidden && (
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: { xs: "1fr", md: "repeat(2, 1fr)" },
              gap: 1,
              mt: 1.25,
            }}
          >
            {guidance.coreLoopSteps.map((step) => (
              <Box key={step.id} sx={{ p: 1, border: "1px solid", borderColor: "divider" }}>
                <Typography variant="body2" color="primary" sx={{ fontWeight: 600 }}>
                  {step.title}
                </Typography>
                <Typography variant="body2" color="secondary">
                  {step.detail}
                </Typography>
              </Box>
            ))}
          </Box>
        )}
      </Paper>

      <Box display="grid" sx={{ gridTemplateColumns: { xs: "1fr", lg: "repeat(2, 1fr)" }, gap: 1.5, mt: 1 }}>
        {Player.sleeves.map((sleeve, i) => (
          <SleeveElem key={i} index={i} rerender={rerender} sleeve={sleeve} />
        ))}
      </Box>
      <FAQModal open={FAQOpen} onClose={() => setFAQOpen(false)} />
    </Box>
  );
}
