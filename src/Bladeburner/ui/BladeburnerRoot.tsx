import React, { useEffect, useState } from "react";
import { Stats } from "./Stats";
import { Console } from "./Console";
import { AllPages } from "./AllPages";

import { AugmentationName, BladeburnerContractName, FactionName } from "@enums";
import { Player } from "@player";
import { Box, Button, Paper, Typography } from "@mui/material";
import { Factions } from "../../Faction/Factions";
import { useCycleRerender } from "../../ui/React/hooks";
import { BladeburnerConstants } from "../data/Constants";
import { numberOfBlackOperations } from "../data/BlackOperations";
import {
  BLADEBURNER_LOW_POP_THRESHOLD,
  BLADEBURNER_TAB,
  BladeburnerGuidanceEvents,
  type BladeburnerAlert,
  type BladeburnerTabIndex,
  getBladeburnerGuidanceSummary,
  isBladeburnerGuideHidden,
  setBladeburnerGuideDismissed,
} from "../bladeburnerGuidance";

function getAlertColor(severity: BladeburnerAlert["severity"]): string {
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

export function BladeburnerRoot(): React.ReactElement {
  useCycleRerender();
  const [activeTab, setActiveTab] = useState<BladeburnerTabIndex>(BLADEBURNER_TAB.General);
  const [, setGuideRevision] = useState(0);

  useEffect(() => {
    return BladeburnerGuidanceEvents.subscribe(() => setGuideRevision((v) => v + 1));
  }, []);

  const bladeburner = Player.bladeburner;
  if (!bladeburner) return <></>;

  const rawNextBlackOp =
    bladeburner.numBlackOpsComplete >= 0 && bladeburner.numBlackOpsComplete < bladeburner.blackOperationArray.length
      ? bladeburner.blackOperationArray[bladeburner.numBlackOpsComplete]
      : null;
  const nextBlackOp = rawNextBlackOp ? { name: rawNextBlackOp.name, reqdRank: rawNextBlackOp.reqdRank } : null;

  const trackingContract = bladeburner.contracts[BladeburnerContractName.Tracking];
  const trackingChanceRange = trackingContract ? trackingContract.getSuccessRange(bladeburner, Player) : null;

  const summary = getBladeburnerGuidanceSummary(bladeburner, {
    isFactionMember: Factions[FactionName.Bladeburners].isMember,
    isFactionBanned: Factions[FactionName.Bladeburners].isBanned,
    isPerformingRegularWork: Player.currentWork !== null,
    hasSimulacrum: Player.hasAugmentation(AugmentationName.BladesSimulacrum, true),
    chaosThreshold: BladeburnerConstants.ChaosThreshold,
    lowPopThreshold: BLADEBURNER_LOW_POP_THRESHOLD,
    factionRankReq: BladeburnerConstants.RankNeededForFaction,
    trackingChanceRange,
    nextBlackOp,
    totalBlackOps: numberOfBlackOperations,
  });

  const guideHidden = isBladeburnerGuideHidden(summary.autoCollapsed);
  const visibleAlerts = guideHidden ? summary.alerts.filter((alert) => alert.critical) : summary.alerts;

  return (
    <Box display="flex" flexDirection="column" sx={{ pr: { md: "200px" }, boxSizing: "border-box" }}>
      <Box sx={{ display: "grid", gridTemplateColumns: "4fr 8fr", p: 1 }}>
        <Stats bladeburner={bladeburner} />
        <Console bladeburner={bladeburner} />
      </Box>

      <Paper sx={{ mx: 1, mb: 1, p: 1.5 }}>
        <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 1 }}>
          <Typography variant="h6" color="primary">
            {guideHidden
              ? visibleAlerts.length > 0
                ? "Bladeburner Live Alerts"
                : "Bladeburner Guide"
              : "Bladeburner Quick-Start & Live Alerts"}
          </Typography>
          <Button size="small" onClick={() => setBladeburnerGuideDismissed(!guideHidden)}>
            {guideHidden ? "Show Guide" : "Hide Guide"}
          </Button>
        </Box>

        {visibleAlerts.length > 0 && (
          <Box sx={{ mt: 0.75, display: "grid", gap: 0.5 }}>
            {visibleAlerts.map((alert) => (
              <Box
                key={alert.id}
                sx={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 1.5,
                }}
              >
                <Typography variant="body2" sx={{ color: getAlertColor(alert.severity), flex: 1, minWidth: 0 }}>
                  {alert.message}
                </Typography>
                {alert.actionTab !== undefined && alert.actionLabel && (
                  <Button
                    size="small"
                    sx={{ flexShrink: 0, whiteSpace: "nowrap" }}
                    onClick={() => setActiveTab(alert.actionTab ?? BLADEBURNER_TAB.General)}
                  >
                    Open {alert.actionLabel}
                  </Button>
                )}
              </Box>
            ))}
          </Box>
        )}

        {!guideHidden && (
          <Box sx={{ mt: 1, display: "grid", gap: 0.5 }}>
            {summary.coreLoopSteps.map((step) => (
              <Typography key={step.id} variant="body2" color="primary">
                <b>{step.title}</b>{" "}
                <Box component="span" sx={{ color: "secondary.main" }}>
                  — {step.detail}
                </Box>
              </Typography>
            ))}
          </Box>
        )}
      </Paper>

      <AllPages bladeburner={bladeburner} tab={activeTab} onTabChange={setActiveTab} />
    </Box>
  );
}
